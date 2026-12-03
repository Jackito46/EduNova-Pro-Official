import { useState, useEffect } from 'react';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import { resolveAuthenticatedStudent } from '../utils/studentResolver';
import { useSchool } from '../contexts/SchoolContext';

export const useStudent = (user: UserProfile) => {
  const { selectedAcademicYear, activeAcademicYear, academicYears } = useSchool();
  const [studentData, setStudentData] = useState<any>(null);
  const [activeYear, setActiveYear] = useState<any>(selectedAcademicYear || activeAcademicYear || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      if (!user) return;
      if (user.role !== 'STUDENT') {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        let yearsList = academicYears;
        if (!yearsList || yearsList.length === 0) {
          const { data: allYears } = await supabase
            .from('academic_years')
            .select('*')
            .eq('school_id', user.school_id)
            .order('created_at', { ascending: false });
          yearsList = allYears || [];
        }

        const yearData =
          (selectedAcademicYear && yearsList.find(y => y.id === selectedAcademicYear.id)) ||
          selectedAcademicYear ||
          yearsList.find(y => y.is_active || y.status === 'ACTIVE') ||
          activeAcademicYear ||
          yearsList[0] ||
          null;

        if (!cancelled) {
          setActiveYear(yearData);
        }

        const data = await resolveAuthenticatedStudent(
          user,
          yearData?.id || null,
          user.school_id,
          yearData?.status || (yearData?.is_active ? 'ACTIVE' : null)
        );
        if (!cancelled) {
          setStudentData(data);
        }
      } catch (err: any) {
        console.error("Error fetching data:", err);
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [user, selectedAcademicYear?.id, activeAcademicYear?.id, academicYears.length]);

  return { studentData, activeYear, loading, error };
};

