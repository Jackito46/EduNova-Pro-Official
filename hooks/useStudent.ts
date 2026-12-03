import { useState, useEffect } from 'react';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import { resolveAuthenticatedStudent } from '../utils/studentResolver';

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

        const data = await resolveAuthenticatedStudent(user, yearData?.id || null, user.school_id);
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
