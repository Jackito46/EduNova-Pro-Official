import { supabase, isValidUuid } from '../supabase';
import { UserProfile } from '../types';
import { displayIdentifier, normalizeIdentifier } from './authHelpers';

const normalizeText = (val: string) =>
  (val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * Resolves the exact student record belonging to the authenticated STUDENT user.
 * Strict priority order prevents homonym collisions (e.g. two "BAPTISTE Djenny" in 7e AF vs 8e AF):
 *  1. Exact student_id (from profile or auth session user_metadata)
 *  2. Exact web identifier match on students.parent_email (rawEmail / short pseudo / normalized @edunova.ht)
 *     - If multiple siblings share parent_email, ties are broken by full name among ONLY those matches.
 *  3. Name fallback (both "First Last" and "Last First", accent-insensitive) ONLY if 1 & 2 yield nothing.
 */
export async function resolveAuthenticatedStudent(
  user: UserProfile,
  activeYearId?: string | null,
  schoolIdOverride?: string | null,
  targetYearStatus?: string | null
): Promise<any | null> {
  if (!user) return null;

  const schoolId = schoolIdOverride || user.school_id || null;
  let studentIdFromUser: string | undefined = (user as any)?.student_id;

  // Fallback: read student_id directly from Supabase auth session metadata if not yet hydrated on profile
  if (!studentIdFromUser) {
    try {
      const { data: sessionRes } = await supabase.auth.getSession();
      const metaStudentId = sessionRes?.session?.user?.user_metadata?.student_id;
      if (metaStudentId && isValidUuid(String(metaStudentId))) {
        studentIdFromUser = String(metaStudentId);
      }
    } catch {
      // Ignore auth session read errors
    }
  }

  let resolved: any = null;

  // PRIORITY 1: Exact student UUID from account metadata
  if (studentIdFromUser && isValidUuid(studentIdFromUser)) {
    let q = supabase
      .from('students')
      .select('*, class:classes(id, name, level)')
      .eq('id', studentIdFromUser);
    if (schoolId) {
      q = q.eq('school_id', schoolId);
    }
    const { data, error } = await q.maybeSingle();
    if (!error && data) {
      resolved = data;
    }
  }

  // PRIORITY 2: Exact web login identifier on students.parent_email (NEVER mixed with name in .or)
  const rawEmail = (user.email || '').trim().toLowerCase();
  const shortId = displayIdentifier(rawEmail).toLowerCase();
  const normId = normalizeIdentifier(rawEmail).toLowerCase();
  const identifierCandidates = Array.from(new Set([rawEmail, shortId, normId].filter(Boolean)));

  if (!resolved && identifierCandidates.length > 0) {
    const emailOr = identifierCandidates.map(v => `parent_email.ilike."${v}"`).join(',');
    let q = supabase
      .from('students')
      .select('*, class:classes(id, name, level)')
      .or(emailOr)
      .order('created_at', { ascending: false });
    if (schoolId) {
      q = q.eq('school_id', schoolId);
    }
    const { data: emailMatches, error } = await q;

    if (!error && emailMatches && emailMatches.length > 0) {
      if (emailMatches.length === 1) {
        resolved = emailMatches[0];
      } else {
        // Tie-break among ONLY the parent_email-matched students using full_name
        const normFullName = normalizeText(user.full_name || '');
        const byName = emailMatches.find((s: any) => {
          const fl = normalizeText(`${s.first_name || ''} ${s.last_name || ''}`);
          const lf = normalizeText(`${s.last_name || ''} ${s.first_name || ''}`);
          return normFullName.length > 0 && (fl === normFullName || lf === normFullName);
        });
        resolved = byName || emailMatches[0];
      }
    }
  }

  // PRIORITY 3: Name fallback ONLY when neither student_id nor parent_email matched
  if (!resolved && user.full_name) {
    const nameParts = user.full_name.trim().split(/\s+/).filter(Boolean);
    const firstPart = nameParts[0] || '';
    const restParts = nameParts.slice(1).join(' ');

    if (firstPart && restParts) {
      const nameOr = [
        `and(first_name.ilike."${firstPart}%",last_name.ilike."%${restParts}%")`,
        `and(last_name.ilike."${firstPart}%",first_name.ilike."%${restParts}%")`
      ].join(',');

      let q = supabase
        .from('students')
        .select('*, class:classes(id, name, level)')
        .or(nameOr)
        .order('created_at', { ascending: false });
      if (schoolId) {
        q = q.eq('school_id', schoolId);
      }
      const { data: nameMatches } = await q;
      if (nameMatches && nameMatches.length > 0) {
        // Prefer rows without a conflicting parent_email if multiple homonyms match by name
        const withoutOtherEmail = nameMatches.find(
          (s: any) => !s.parent_email || identifierCandidates.includes(String(s.parent_email).trim().toLowerCase())
        );
        resolved = withoutOtherEmail || nameMatches[0];
      }
    }

    // Accent-insensitive JS fallback within school
    if (!resolved && schoolId) {
      const { data: schoolStudents } = await supabase
        .from('students')
        .select('*, class:classes(id, name, level)')
        .eq('school_id', schoolId);

      const normFullName = normalizeText(user.full_name || '');
      const candidates = (schoolStudents || []).filter((s: any) => {
        const fl = normalizeText(`${s.first_name || ''} ${s.last_name || ''}`);
        const lf = normalizeText(`${s.last_name || ''} ${s.first_name || ''}`);
        return normFullName.length > 0 && (fl === normFullName || lf === normFullName);
      });
      if (candidates.length > 0) {
        const withoutOtherEmail = candidates.find(
          (s: any) => !s.parent_email || identifierCandidates.includes(String(s.parent_email).trim().toLowerCase())
        );
        resolved = withoutOtherEmail || candidates[0];
      }
    }
  }

  // Sync class for target academic year via enrollments if available
  if (resolved && activeYearId) {
    try {
      let enrollQuery = supabase
        .from('enrollments')
        .select('id, academic_year_id, class_id, status, tuition_discount, tuition_addition, class:classes(id, name, level)')
        .eq('student_id', resolved.id)
        .eq('academic_year_id', activeYearId);
      if (schoolId) {
        enrollQuery = enrollQuery.eq('school_id', schoolId);
      }
      const { data: enrollment } = await enrollQuery
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (enrollment?.class_id) {
        const enrolledClass = Array.isArray(enrollment.class)
          ? enrollment.class[0]
          : enrollment.class;
        resolved = {
          ...resolved,
          primary_class_id: resolved.class_id,
          primary_class: resolved.class,
          class_id: enrollment.class_id,
          class: enrolledClass || resolved.class,
          currentEnrollment: enrollment,
          isEnrolledInTargetYear: true,
          enrollmentStatusForTargetYear: enrollment.status || 'VALIDEE'
        };
      } else {
        const upperStatus = String(targetYearStatus || '').toUpperCase();
        const isNonActiveSession = upperStatus === 'FUTURE' || upperStatus === 'ARCHIVED' || upperStatus === 'CLOTUREE';
        resolved = {
          ...resolved,
          primary_class_id: resolved.class_id,
          primary_class: resolved.class,
          class_id: isNonActiveSession ? null : resolved.class_id,
          class: isNonActiveSession ? null : resolved.class,
          currentEnrollment: null,
          isEnrolledInTargetYear: !isNonActiveSession,
          enrollmentStatusForTargetYear: isNonActiveSession ? 'NOT_ENROLLED' : 'FALLBACK_ACTIVE'
        };
      }
    } catch {
      // Non-fatal enrollment sync fallback
    }
  }

  return resolved;
}
