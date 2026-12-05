import { supabase } from '../supabase';
import { AuditLogger } from './auditLogger';
import {
  AcademicYearScope,
  getAcademicYearActivatedAt,
  invalidateSchoolAcademicCaches,
} from './academicYearScope';

export interface StaffYearRenewalState {
  renewedStaffIds: Set<string>;
  nonRenewedStaffIds: Set<string>;
}

export interface EvaluatedStaffPayroll {
  eligibleForPayroll: boolean;
  awaitingReconduction: boolean;
  reason: 'active_permanent' | 'active_courses' | 'renewed_non_permanent' | 'new_hire' | 'awaiting_courses' | 'awaiting_renewal' | 'non_renewed' | 'inactive_status';
  isPermanent: boolean;
  isTeachingRole: boolean;
  hadOtherYearCourses: boolean;
  hasTargetCourses: boolean;
  assignmentsCount: number;
  weeklyHours: number;
  baseSalary: number;
  teachingSalary: number;
  totalSalary: number;
}

const TEACHING_ROLE_KEYWORDS = [
  'prof',
  'enseignant',
  'teacher',
  'formateur',
  'instituteur',
  'institutrice',
  'maître',
  'maitre',
  'chargé de cours',
  'charge de cours',
  'intervenant',
  'moniteur',
  'répétiteur',
  'repetiteur',
  'animateur',
  'conférencier',
  'conferencier',
  'instructeur',
];

export function isPrimaryTeachingRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase().trim();
  return TEACHING_ROLE_KEYWORDS.some((kw) => normalized.includes(kw));
}

export function isContractPermanent(member: { contract_type?: string | null }): boolean {
  return String(member?.contract_type || '').toLowerCase() === 'permanent';
}

export function getContractDisplayInfo(member: { contract_type?: string | null; pay_type?: string | null }) {
  const permanent = isContractPermanent(member);
  const isHourly = String(member?.pay_type || '').toLowerCase() === 'horaire';
  if (permanent) {
    return {
      isPermanent: true,
      shortLabel: 'Permanent',
      fullLabel: `Permanent (${isHourly ? 'Horaire' : 'Fixe'})`,
      badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    };
  }
  return {
    isPermanent: false,
    shortLabel: isHourly ? 'Non-Permanent • Vacataire' : 'Non-Permanent • CDD',
    fullLabel: isHourly ? 'Non-Permanent (Vacataire / Horaire)' : 'Non-Permanent (Contractuel / Fixe)',
    badgeClass: isHourly
      ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
      : 'bg-violet-50 text-violet-800 border border-violet-200/80',
  };
}

function getLocalRenewalStorageKey(schoolId: string, targetYearId: string): string {
  return `edunova_staff_renewals_${schoolId}_${targetYearId}`;
}

export function loadLocalStaffYearRenewals(schoolId?: string | null, targetYearId?: string | null): StaffYearRenewalState {
  const renewedStaffIds = new Set<string>();
  const nonRenewedStaffIds = new Set<string>();
  if (!schoolId || !targetYearId || typeof window === 'undefined') {
    return { renewedStaffIds, nonRenewedStaffIds };
  }
  try {
    const raw = window.localStorage.getItem(getLocalRenewalStorageKey(schoolId, targetYearId));
    if (raw) {
      const parsed = JSON.parse(raw);
      (parsed?.renewedStaffIds || []).forEach((id: string) => renewedStaffIds.add(id));
      (parsed?.nonRenewedStaffIds || []).forEach((id: string) => nonRenewedStaffIds.add(id));
    }
  } catch {
    // Ignore storage errors
  }
  return { renewedStaffIds, nonRenewedStaffIds };
}

export async function fetchStaffYearRenewalState(
  schoolId: string,
  targetYearId: string,
  schoolGlobalSettings?: any
): Promise<StaffYearRenewalState> {
  const renewedStaffIds = new Set<string>();
  const nonRenewedStaffIds = new Set<string>();

  if (!schoolId || !targetYearId) {
    return { renewedStaffIds, nonRenewedStaffIds };
  }

  // 1. Seed from local cache
  const local = loadLocalStaffYearRenewals(schoolId, targetYearId);
  local.renewedStaffIds.forEach((id) => renewedStaffIds.add(id));
  local.nonRenewedStaffIds.forEach((id) => nonRenewedStaffIds.add(id));

  // 2. Apply school global_settings snapshot if provided
  const settingsMap = schoolGlobalSettings?.staff_year_renewals?.[targetYearId];
  if (settingsMap) {
    if (Array.isArray(settingsMap.renewedStaffIds)) {
      settingsMap.renewedStaffIds.forEach((id: string) => {
        renewedStaffIds.add(id);
        nonRenewedStaffIds.delete(id);
      });
    }
    if (Array.isArray(settingsMap.nonRenewedStaffIds)) {
      settingsMap.nonRenewedStaffIds.forEach((id: string) => {
        nonRenewedStaffIds.add(id);
        renewedStaffIds.delete(id);
      });
    }
  }

  // 3. Apply authoritative chronological audit_logs events (works for all admin/director/accountant roles)
  try {
    const { data: logs } = await supabase
      .from('audit_logs')
      .select('details, created_at')
      .eq('school_id', schoolId)
      .eq('entity_type', 'staff_reconduction')
      .eq('action', 'STAFF_YEAR_RECONDUCTION')
      .order('created_at', { ascending: true })
      .limit(100);

    (logs || []).forEach((log: any) => {
      const d = log.details || {};
      if (d.target_year_id !== targetYearId) return;

      if (Array.isArray(d.renewed_staff_ids)) {
        d.renewed_staff_ids.forEach((id: string) => {
          renewedStaffIds.add(id);
          nonRenewedStaffIds.delete(id);
        });
      }
      if (Array.isArray(d.non_renewed_staff_ids)) {
        d.non_renewed_staff_ids.forEach((id: string) => {
          nonRenewedStaffIds.add(id);
          renewedStaffIds.delete(id);
        });
      }
    });
  } catch (err) {
    console.warn('Notice loading staff reconduction state from audit logs:', err);
  }

  return { renewedStaffIds, nonRenewedStaffIds };
}

export async function persistStaffYearRenewalState(params: {
  schoolId: string;
  userId: string;
  targetYearId: string;
  targetYearLabel: string;
  sourceYearId?: string;
  sourceYearLabel?: string;
  renewedStaffIds: string[];
  nonRenewedStaffIds: string[];
  assignmentsCreated?: number;
  deactivatedStaffIds?: string[];
  existingGlobalSettings?: any;
}) {
  const {
    schoolId,
    userId,
    targetYearId,
    targetYearLabel,
    sourceYearId,
    sourceYearLabel,
    renewedStaffIds,
    nonRenewedStaffIds,
    assignmentsCreated = 0,
    deactivatedStaffIds = [],
    existingGlobalSettings,
  } = params;

  // 1. Save locally immediately
  try {
    const prevLocal = loadLocalStaffYearRenewals(schoolId, targetYearId);
    renewedStaffIds.forEach((id) => {
      prevLocal.renewedStaffIds.add(id);
      prevLocal.nonRenewedStaffIds.delete(id);
    });
    nonRenewedStaffIds.forEach((id) => {
      prevLocal.nonRenewedStaffIds.add(id);
      prevLocal.renewedStaffIds.delete(id);
    });
    window.localStorage.setItem(
      getLocalRenewalStorageKey(schoolId, targetYearId),
      JSON.stringify({
        renewedStaffIds: Array.from(prevLocal.renewedStaffIds),
        nonRenewedStaffIds: Array.from(prevLocal.nonRenewedStaffIds),
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage errors
  }

  // 2. Log authoritative audit trail event
  await AuditLogger.log({
    school_id: schoolId,
    user_id: userId,
    action: 'STAFF_YEAR_RECONDUCTION',
    entity_type: 'staff_reconduction',
    entity_id: targetYearId,
    details: {
      target_year_id: targetYearId,
      target_year_label: targetYearLabel,
      source_year_id: sourceYearId || null,
      source_year_label: sourceYearLabel || null,
      renewed_staff_ids: renewedStaffIds,
      non_renewed_staff_ids: nonRenewedStaffIds,
      deactivated_staff_ids: deactivatedStaffIds,
      assignments_created: assignmentsCreated,
      updated_at: new Date().toISOString(),
    },
  });

  // 3. Best-effort sync to schools.global_settings.staff_year_renewals (works for Super Admin / allowed roles)
  try {
    let currentSettings = existingGlobalSettings;
    if (!currentSettings) {
      const { data: sch } = await supabase
        .from('schools')
        .select('global_settings')
        .eq('id', schoolId)
        .maybeSingle();
      currentSettings = sch?.global_settings || {};
    }
    const existingForYear = currentSettings?.staff_year_renewals?.[targetYearId] || {};
    const mergedRenewed = new Set<string>(existingForYear.renewedStaffIds || []);
    const mergedNonRenewed = new Set<string>(existingForYear.nonRenewedStaffIds || []);

    renewedStaffIds.forEach((id) => {
      mergedRenewed.add(id);
      mergedNonRenewed.delete(id);
    });
    nonRenewedStaffIds.forEach((id) => {
      mergedNonRenewed.add(id);
      mergedRenewed.delete(id);
    });

    const nextSettings = {
      ...(currentSettings || {}),
      staff_year_renewals: {
        ...(currentSettings?.staff_year_renewals || {}),
        [targetYearId]: {
          renewedStaffIds: Array.from(mergedRenewed),
          nonRenewedStaffIds: Array.from(mergedNonRenewed),
          updatedAt: new Date().toISOString(),
        },
      },
    };

    await supabase.from('schools').update({ global_settings: nextSettings }).eq('id', schoolId);
  } catch {
    // Silent fallback — audit_logs & local cache already persisted
  }

  invalidateSchoolAcademicCaches(schoolId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('edunova_academic_year_updated', {
        detail: { schoolId, activeYearId: targetYearId, reconduction: true },
      })
    );
  }
}

function isStaffCreatedForOrAfterTargetYear(
  staffCreatedAt: string | null | undefined,
  schoolId: string | null | undefined,
  targetYear: any,
  yearScope: AcademicYearScope
): boolean {
  if (!staffCreatedAt) return false;
  const createdMs = new Date(staffCreatedAt).getTime();
  if (isNaN(createdMs)) return false;

  const activatedAtMs = getAcademicYearActivatedAt(schoolId, targetYear?.id);
  const targetCreatedMs = yearScope.targetCreatedAtMs;
  const prevEndMs = yearScope.previousYearEndDate
    ? new Date(`${yearScope.previousYearEndDate}T23:59:59`).getTime()
    : null;

  // Consider hired in/for target year if created after target year record or activation, or after previous year ended
  const referenceCandidates = [activatedAtMs, targetCreatedMs, prevEndMs].filter(
    (v): v is number => typeof v === 'number' && !isNaN(v)
  );
  if (referenceCandidates.length === 0) return false;

  // Use the earliest valid creation/boundary reference for this year so hires during PREPARATION also count
  const boundaryMs = targetCreatedMs || activatedAtMs || prevEndMs!;
  return createdMs >= boundaryMs;
}

export function evaluateStaffForAcademicYear(params: {
  member: any;
  memberTargetAssignments: any[];
  hadOtherYearCourses: boolean;
  targetYear: any;
  yearScope: AcademicYearScope;
  renewalState: StaffYearRenewalState;
  staffIdsWithTargetSlips?: Set<string>;
  schoolId?: string | null;
}): EvaluatedStaffPayroll {
  const {
    member,
    memberTargetAssignments,
    hadOtherYearCourses,
    targetYear,
    yearScope,
    renewalState,
    staffIdsWithTargetSlips,
    schoolId,
  } = params;

  const isPermanent = isContractPermanent(member);
  const isTeachingRole = isPrimaryTeachingRole(member?.role);
  const hasTargetCourses = memberTargetAssignments.length > 0;
  const weeklyHours = memberTargetAssignments.reduce(
    (sum, a) => sum + Number(a.duration_hours || 0),
    0
  );

  const val = Number(member?.amount) || 0;
  const fixedSalary = member?.pay_type === 'Fixe' ? val : 0;
  const teachingSalary = memberTargetAssignments.reduce((sum, a) => {
    const rate = Number(a.hourly_rate) || (member?.pay_type === 'Horaire' ? val : 0);
    return sum + Number(a.duration_hours || 0) * rate * 4;
  }, 0);

  if (member?.status && member.status !== 'Actif') {
    return {
      eligibleForPayroll: false,
      awaitingReconduction: false,
      reason: 'inactive_status',
      isPermanent,
      isTeachingRole,
      hadOtherYearCourses,
      hasTargetCourses,
      assignmentsCount: memberTargetAssignments.length,
      weeklyHours,
      baseSalary: fixedSalary,
      teachingSalary,
      totalSalary: 0,
    };
  }

  const isExplicitlyNonRenewed = renewalState.nonRenewedStaffIds.has(member.id);
  const isExplicitlyRenewed = renewalState.renewedStaffIds.has(member.id);
  const hasSlipInTargetYear = Boolean(staffIdsWithTargetSlips?.has(member.id));
  const isRolledOverYear = !yearScope.isInitialOrSoleYear;

  // Explicit non-renewal for target year (unless already given courses or paid slip in target year)
  if (isRolledOverYear && isExplicitlyNonRenewed && !hasTargetCourses && !hasSlipInTargetYear) {
    return {
      eligibleForPayroll: false,
      awaitingReconduction: true,
      reason: 'non_renewed',
      isPermanent,
      isTeachingRole,
      hadOtherYearCourses,
      hasTargetCourses,
      assignmentsCount: 0,
      weeklyHours: 0,
      baseSalary: fixedSalary,
      teachingSalary: 0,
      totalSalary: 0,
    };
  }

  // Non-permanent employees (Vacationnaires / CDD / Temporaires) in a rolled-over year:
  // Require target-year courses, explicit reconduction, payroll slip, or creation in/for the target year.
  if (!isPermanent && isRolledOverYear) {
    const hiredForTarget = isStaffCreatedForOrAfterTargetYear(
      member?.created_at,
      schoolId,
      targetYear,
      yearScope
    );

    if (!hasTargetCourses && !isExplicitlyRenewed && !hasSlipInTargetYear && !hiredForTarget) {
      return {
        eligibleForPayroll: false,
        awaitingReconduction: true,
        reason: 'awaiting_renewal',
        isPermanent,
        isTeachingRole,
        hadOtherYearCourses,
        hasTargetCourses,
        assignmentsCount: 0,
        weeklyHours: 0,
        baseSalary: fixedSalary,
        teachingSalary: 0,
        totalSalary: 0,
      };
    }

    if (member?.pay_type === 'Horaire' && !hasTargetCourses) {
      return {
        eligibleForPayroll: false,
        awaitingReconduction: hadOtherYearCourses,
        reason: 'awaiting_courses',
        isPermanent,
        isTeachingRole,
        hadOtherYearCourses,
        hasTargetCourses,
        assignmentsCount: 0,
        weeklyHours: 0,
        baseSalary: 0,
        teachingSalary: 0,
        totalSalary: 0,
      };
    }

    const total = fixedSalary + teachingSalary;
    return {
      eligibleForPayroll: total > 0 || isExplicitlyRenewed || hasTargetCourses,
      awaitingReconduction: false,
      reason: hasTargetCourses ? 'active_courses' : isExplicitlyRenewed ? 'renewed_non_permanent' : 'new_hire',
      isPermanent,
      isTeachingRole,
      hadOtherYearCourses,
      hasTargetCourses,
      assignmentsCount: memberTargetAssignments.length,
      weeklyHours,
      baseSalary: fixedSalary,
      teachingSalary,
      totalSalary: total,
    };
  }

  // Teachers (by role OR hourly pay OR taught courses in previous years without non-teaching permanent fixed admin duty)
  const treatsAsTeacherNeedingCourses =
    isTeachingRole || member?.pay_type === 'Horaire' || (hadOtherYearCourses && !isPermanent);

  if (treatsAsTeacherNeedingCourses && !hasTargetCourses) {
    return {
      eligibleForPayroll: false,
      awaitingReconduction: hadOtherYearCourses || isTeachingRole,
      reason: 'awaiting_courses',
      isPermanent,
      isTeachingRole,
      hadOtherYearCourses,
      hasTargetCourses,
      assignmentsCount: 0,
      weeklyHours: 0,
      baseSalary: fixedSalary,
      teachingSalary: 0,
      totalSalary: 0,
    };
  }

  const total = fixedSalary + teachingSalary;
  return {
    eligibleForPayroll: total > 0 || hasTargetCourses || isPermanent,
    awaitingReconduction: false,
    reason: hasTargetCourses ? 'active_courses' : 'active_permanent',
    isPermanent,
    isTeachingRole,
    hadOtherYearCourses,
    hasTargetCourses,
    assignmentsCount: memberTargetAssignments.length,
    weeklyHours,
    baseSalary: fixedSalary,
    teachingSalary,
    totalSalary: total,
  };
}

export const STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL = `DO $recond_fix$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'staff_assignments'
      AND NOT t.tgisinternal
      AND (
        t.tgname = 'trg_check_staff_assignment_overlap_by_year'
        OR pg_get_functiondef(p.oid) ILIKE '%déjà un cours prévu%'
        OR pg_get_functiondef(p.oid) ILIKE '%Cet enseignant%'
        OR (
          pg_get_functiondef(p.oid) ILIKE '%staff_id%'
          AND (
            pg_get_functiondef(p.oid) ILIKE '%créneau%'
            OR pg_get_functiondef(p.oid) ILIKE '%overlap%'
            OR pg_get_functiondef(p.oid) ILIKE '%chevauche%'
          )
        )
      )
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.staff_assignments', r.tgname);
  END LOOP;

  EXECUTE $ddl$
    CREATE OR REPLACE FUNCTION public.check_staff_assignment_overlap_by_year()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      IF NEW.staff_id IS NOT NULL
         AND NEW.day_of_week IS NOT NULL
         AND NEW.start_time IS NOT NULL
         AND NEW.end_time IS NOT NULL
         AND EXISTS (
           SELECT 1
           FROM public.staff_assignments sa
           WHERE sa.staff_id = NEW.staff_id
             AND LOWER(TRIM(COALESCE(sa.day_of_week, ''))) = LOWER(TRIM(COALESCE(NEW.day_of_week, '')))
             AND sa.id IS DISTINCT FROM NEW.id
             AND sa.academic_year_id IS NOT DISTINCT FROM NEW.academic_year_id
             AND sa.start_time IS NOT NULL
             AND sa.end_time IS NOT NULL
             AND (NEW.start_time < sa.end_time AND sa.start_time < NEW.end_time)
         ) THEN
        RAISE EXCEPTION 'Cet enseignant a déjà un cours prévu sur ce créneau horaire.' USING ERRCODE = 'P0001';
      END IF;
      RETURN NEW;
    END;
    $fn$;
  $ddl$;

  EXECUTE $ddl$
    CREATE TRIGGER trg_check_staff_assignment_overlap_by_year
    BEFORE INSERT OR UPDATE ON public.staff_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.check_staff_assignment_overlap_by_year();
  $ddl$;
END
$recond_fix$;`;

export function isTeacherScheduleOverlapDbError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
  if (code === 'P0001') {
    return msg.includes('déjà un cours') || msg.includes('créneau') || msg.includes('enseignant') || msg.includes('overlap');
  }
  return msg.includes('déjà un cours prévu') || (msg.includes('créneau') && msg.includes('enseignant'));
}

export async function tryScopeStaffAssignmentsTriggerToAcademicYear(): Promise<{
  repaired: boolean;
  method?: string;
  error?: string;
}> {
  const attempts: Array<{ fn: string; params: Record<string, string> }> = [
    { fn: 'exec_ddl', params: { ddl_query: STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL } },
    { fn: 'exec_sql', params: { sql_query: STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL } },
    { fn: 'exec_sql', params: { sql_string: STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL } },
  ];

  let lastError = '';
  for (const attempt of attempts) {
    try {
      const { data, error } = await supabase.rpc(attempt.fn, attempt.params);
      if (error) {
        lastError = error.message || String(error);
        continue;
      }
      if (data && (data.error || data.status === 'error')) {
        lastError = data.error || data.message || 'Erreur SQL interne';
        continue;
      }
      return { repaired: true, method: attempt.fn };
    } catch (e: any) {
      lastError = e?.message || String(e);
    }
  }

  return { repaired: false, error: lastError };
}

