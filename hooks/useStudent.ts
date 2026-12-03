import { useState, useEffect } from 'react';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import { displayIdentifier, normalizeIdentifier } from '../utils/authHelpers';

const normalizeText = (val: string) =>
  (val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export const useStudent = (user: UserProfile) => {
  const [studentData, setStudentData] = useState<any>(null);
  const [activeYear, setActiveYear] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      if (!user) return;
      if (user.role !== 'STUDENT') {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        // Fetch active academic year
        const { data: allYears } = await supabase
          .from('academic_years')
          .select('*')
          .eq('school_id', user.school_id);

        const yearData = allYears?.find(y => y.is_active || y.status === 'ACTIVE') || allYears?.[0] || null;
        setActiveYear(yearData);

        const rawEmail = (user.email || '').trim().toLowerCase();
        const shortId = displayIdentifier(rawEmail).toLowerCase();
        const normId = normalizeIdentifier(rawEmail).toLowerCase();
        const studentIdFromUser = (user as any)?.student_id;

        const nameParts = (user.full_name || '').trim().split(/\s+/).filter(Boolean);
        const firstPart = nameParts[0] || '';
        const restParts = nameParts.slice(1).join(' ');

        const orConditions: string[] = [];
        if (studentIdFromUser) {
          orConditions.push(`id.eq."${studentIdFromUser}"`);
        }
        [rawEmail, shortId, normId]
          .filter(Boolean)
          .forEach(idVal => {
            orConditions.push(`parent_email.ilike."${idVal}"`);
          });

        if (firstPart && restParts) {
          // Match both "First Last" and "Last First"
          orConditions.push(`and(first_name.ilike."${firstPart}%",last_name.ilike."%${restParts}%")`);
          orConditions.push(`and(last_name.ilike."${firstPart}%",first_name.ilike."%${restParts}%")`);
        }

        let studentQuery = supabase
          .from('students')
          .select('*, class:classes(id, name, level)')
          .order('created_at', { ascending: false })
          .limit(1);

        if (user.school_id) {
          studentQuery = studentQuery.eq('school_id', user.school_id);
        }
        if (orConditions.length > 0) {
          studentQuery = studentQuery.or(orConditions.join(','));
        }

        let { data, error: fetchError } = await studentQuery.maybeSingle();

        // Accent-insensitive / swapped-name JS fallback within school
        if (!fetchError && !data && user.school_id) {
          const { data: schoolStudents } = await supabase
            .from('students')
            .select('*, class:classes(id, name, level)')
            .eq('school_id', user.school_id);

          const normFullName = normalizeText(user.full_name || '');
          data = (schoolStudents || []).find((s: any) => {
            if (studentIdFromUser && s.id === studentIdFromUser) return true;
            const pEmail = (s.parent_email || '').trim().toLowerCase();
            if (pEmail && (pEmail === rawEmail || pEmail === shortId || pEmail === normId)) return true;
            const fl = normalizeText(`${s.first_name || ''} ${s.last_name || ''}`);
            const lf = normalizeText(`${s.last_name || ''} ${s.first_name || ''}`);
            return normFullName.length > 0 && (fl === normFullName || lf === normFullName);
          }) || null;
        }

        if (fetchError) throw fetchError;

        // Resolve active enrollment class for current academic year if available
        if (data && yearData?.id) {
          const { data: enrollment } = await supabase
            .from('enrollments')
            .select('class_id, class:classes(id, name, level)')
            .eq('student_id', data.id)
            .eq('academic_year_id', yearData.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (enrollment?.class_id && enrollment.class_id !== data.class_id) {
            const enrolledClass = Array.isArray(enrollment.class) ? enrollment.class[0] : enrollment.class;
            data = {
              ...data,
              class_id: enrollment.class_id,
              class: enrolledClass || data.class
            };
          }
        }

        setStudentData(data);
      } catch (err: any) {
        console.error("Error fetching data:", err);
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [user]);

  return { studentData, activeYear, loading, error };
};
