import { supabase } from '../supabase';

const isCancelledEnrollment = (status?: string | null): boolean => {
  const s = String(status || '').toUpperCase();
  return s === 'ANNULE' || s === 'ANNULÉ' || s === 'CANCELLED';
};

const isYearCurrentlyActive = (year?: { status?: string | null; is_active?: boolean | null } | null): boolean => {
  if (!year) return false;
  return Boolean(year.is_active) || String(year.status || '').toUpperCase() === 'ACTIVE';
};

/**
 * Synchronise `students.class_id` avec la classe de l'inscription cible
 * UNIQUEMENT lorsque la session académique concernée est la session ACTIVE.
 * Ne touche jamais la fiche de base lors d'une pré-inscription (FUTURE) ou d'un historique (PAST).
 * Ne lève jamais d'exception afin de ne pas bloquer une validation ou un encaissement.
 */
export async function syncStudentBaseClassIfActiveYear(params: {
  studentId?: string | null;
  schoolId?: string | null;
  academicYearId?: string | null;
  classId?: string | null;
  isActiveYear?: boolean;
}): Promise<boolean> {
  const { studentId, schoolId, academicYearId, isActiveYear } = params;
  let { classId } = params;

  if (!studentId || !schoolId) return false;

  try {
    let targetYearId = academicYearId || null;

    if (isActiveYear === false) {
      return false;
    }

    if (isActiveYear !== true) {
      if (targetYearId) {
        const { data: yearRow, error: yrErr } = await supabase
          .from('academic_years')
          .select('id, status, is_active')
          .eq('id', targetYearId)
          .eq('school_id', schoolId)
          .maybeSingle();

        if (yrErr || !isYearCurrentlyActive(yearRow)) {
          return false;
        }
      } else {
        const { data: activeYears, error: ayErr } = await supabase
          .from('academic_years')
          .select('id, status, is_active')
          .eq('school_id', schoolId)
          .or('status.eq.ACTIVE,is_active.eq.true')
          .limit(1);

        if (ayErr || !activeYears || activeYears.length === 0) {
          return false;
        }
        targetYearId = activeYears[0].id;
      }
    }

    if (!classId && targetYearId) {
      const { data: enrRows } = await supabase
        .from('enrollments')
        .select('class_id, status, created_at')
        .eq('school_id', schoolId)
        .eq('student_id', studentId)
        .eq('academic_year_id', targetYearId)
        .order('created_at', { ascending: false });

      const valid = (enrRows || []).find((e: any) => !isCancelledEnrollment(e.status) && e.class_id);
      classId = valid?.class_id || null;
    }

    if (!classId) return false;

    const { error: updErr } = await supabase
      .from('students')
      .update({ class_id: classId })
      .eq('id', studentId)
      .eq('school_id', schoolId);

    if (updErr) {
      console.warn('syncStudentBaseClassIfActiveYear warning:', updErr.message);
      return false;
    }

    return true;
  } catch (err) {
    console.warn('syncStudentBaseClassIfActiveYear skipped:', err);
    return false;
  }
}

/**
 * Aligne en lot `students.class_id` sur la classe d'inscription de la session venant d'être activée.
 * Ne met à jour que les fiches réellement désynchronisées, regroupées par `class_id`.
 */
export async function syncAllStudentsBaseClassForActiveYear(params: {
  schoolId?: string | null;
  academicYearId?: string | null;
}): Promise<{ updatedCount: number }> {
  const { schoolId, academicYearId } = params;
  if (!schoolId || !academicYearId) return { updatedCount: 0 };

  try {
    const [{ data: enrollments, error: enrErr }, { data: students, error: stuErr }] = await Promise.all([
      supabase
        .from('enrollments')
        .select('student_id, class_id, status, created_at')
        .eq('school_id', schoolId)
        .eq('academic_year_id', academicYearId)
        .order('created_at', { ascending: false }),
      supabase
        .from('students')
        .select('id, class_id')
        .eq('school_id', schoolId),
    ]);

    if (enrErr || stuErr || !enrollments || !students) {
      return { updatedCount: 0 };
    }

    // Dernière inscription non annulée par élève
    const targetClassByStudent = new Map<string, string>();
    for (const enr of enrollments) {
      if (!enr?.student_id || !enr?.class_id || isCancelledEnrollment(enr.status)) continue;
      if (!targetClassByStudent.has(enr.student_id)) {
        targetClassByStudent.set(enr.student_id, enr.class_id);
      }
    }

    // Regrouper les élèves à mettre à jour par classe cible
    const studentIdsByClass = new Map<string, string[]>();
    for (const stu of students) {
      const targetClassId = targetClassByStudent.get(stu.id);
      if (targetClassId && stu.class_id !== targetClassId) {
        const list = studentIdsByClass.get(targetClassId) || [];
        list.push(stu.id);
        studentIdsByClass.set(targetClassId, list);
      }
    }

    let updatedCount = 0;
    for (const [classId, ids] of studentIdsByClass.entries()) {
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const { error: batchErr } = await supabase
          .from('students')
          .update({ class_id: classId })
          .eq('school_id', schoolId)
          .in('id', batch);
        if (!batchErr) {
          updatedCount += batch.length;
        }
      }
    }

    return { updatedCount };
  } catch (err) {
    console.warn('syncAllStudentsBaseClassForActiveYear skipped:', err);
    return { updatedCount: 0 };
  }
}
