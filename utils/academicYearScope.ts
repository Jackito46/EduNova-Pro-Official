export interface AcademicYearScope {
  allowUntaggedLegacy: boolean;
  earliestYearId: string | null;
  isInitialOrSoleYear: boolean;
  hasMultipleYears: boolean;
  hasClosedYears: boolean;
  attendanceStartDate: string | null;
  attendanceEndDate: string | null;
  previousYearEndDate: string | null;
  targetCreatedAtMs: number | null;
  targetUpdatedAtMs: number | null;
  previousYearUpdatedAtMs: number | null;
  nextCreatedAtMs: number | null;
  nextYearStartDate: string | null;
}

const CLOSED_STATUSES = new Set(['PAST', 'CLOTUREE', 'ARCHIVED', 'CLOSED']);

function toIsoDate(val: any): string | null {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (isNaN(parsed.getTime())) return null;
  return parsed.toISOString().split('T')[0];
}

function toTimestampMs(val: any): number | null {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return isNaN(ms) ? null : ms;
}

function extractLabelStartYear(label: any): number | null {
  const match = String(label || '').match(/(\d{4})/);
  return match ? parseInt(match[1], 10) : null;
}

function getStatusChronologyRank(status: any, isActive?: boolean): number {
  const s = String(status || '').toUpperCase();
  if (CLOSED_STATUSES.has(s)) return 0;
  if (s === 'ACTIVE' || isActive) return 1;
  return 2;
}

export function sortAcademicYearsChronologically<T extends { start_date?: string | null; label?: string | null; status?: string | null; is_active?: boolean; created_at?: string | null }>(allYears: T[] = []): T[] {
  return [...(allYears || [])].sort((a, b) => {
    const aHasStart = Boolean(a.start_date);
    const bHasStart = Boolean(b.start_date);
    if (aHasStart && bHasStart) {
      const aStart = new Date(a.start_date as string).getTime();
      const bStart = new Date(b.start_date as string).getTime();
      if (!isNaN(aStart) && !isNaN(bStart) && aStart !== bStart) return aStart - bStart;
    }

    const aLabelYear = extractLabelStartYear(a.label);
    const bLabelYear = extractLabelStartYear(b.label);
    if (aLabelYear !== null && bLabelYear !== null && aLabelYear !== bLabelYear) {
      return aLabelYear - bLabelYear;
    }

    const aRank = getStatusChronologyRank(a.status, a.is_active);
    const bRank = getStatusChronologyRank(b.status, b.is_active);
    if (aRank !== bRank) return aRank - bRank;

    const aCreated = new Date(a.created_at || 0).getTime();
    const bCreated = new Date(b.created_at || 0).getTime();
    if (aCreated !== bCreated) return aCreated - bCreated;

    return String(a.label || '').localeCompare(String(b.label || ''));
  });
}

/**
 * Computes strict isolation boundaries for a target academic year across a school's year history.
 * Ensures rolled-over / newly activated years never inherit untagged legacy payments, fee plans,
 * enrollments, supplies, expenses, teacher assignments, or staff attendance from closed years,
 * while preserving backward compatibility for legacy single-year schools.
 */
export function getAcademicYearScope(allYears: any[] = [], targetYear: any): AcademicYearScope {
  if (!targetYear) {
    return {
      allowUntaggedLegacy: false,
      earliestYearId: null,
      isInitialOrSoleYear: false,
      hasMultipleYears: false,
      hasClosedYears: false,
      attendanceStartDate: null,
      attendanceEndDate: null,
      previousYearEndDate: null,
      targetCreatedAtMs: null,
      targetUpdatedAtMs: null,
      previousYearUpdatedAtMs: null,
      nextCreatedAtMs: null,
      nextYearStartDate: null,
    };
  }

  const sortedChronological = sortAcademicYearsChronologically(allYears);

  const earliestYear = sortedChronological[0] || null;
  const targetIndex = sortedChronological.findIndex((y) => y.id === targetYear.id);
  const previousYear = targetIndex > 0 ? sortedChronological[targetIndex - 1] : null;
  const nextYear =
    targetIndex >= 0 && targetIndex < sortedChronological.length - 1
      ? sortedChronological[targetIndex + 1]
      : null;

  const hasMultipleYears = (allYears || []).length > 1;
  const hasClosedYears = (allYears || []).some(
    (y) => y.id !== targetYear.id && CLOSED_STATUSES.has(String(y.status || '').toUpperCase())
  );

  const isInitialOrSoleYear = !hasMultipleYears || targetYear.id === earliestYear?.id;
  const allowUntaggedLegacy = isInitialOrSoleYear;

  const previousYearEndDate = toIsoDate(previousYear?.end_date);
  let attendanceStartDate = toIsoDate(targetYear.start_date);
  let attendanceEndDate = toIsoDate(targetYear.end_date);

  if (!attendanceStartDate && previousYear) {
    attendanceStartDate = previousYearEndDate || toIsoDate(targetYear.created_at);
  }
  if (!attendanceEndDate && nextYear) {
    attendanceEndDate = toIsoDate(nextYear.start_date);
  }

  const prevCreatedMs = toTimestampMs(previousYear?.created_at);
  const prevUpdatedMs = toTimestampMs(previousYear?.updated_at);
  const previousYearUpdatedAtMs =
    previousYear &&
    CLOSED_STATUSES.has(String(previousYear.status || '').toUpperCase()) &&
    prevUpdatedMs !== null &&
    prevUpdatedMs <= Date.now() + 60_000 &&
    (prevCreatedMs === null || prevUpdatedMs > prevCreatedMs + 60_000)
      ? prevUpdatedMs
      : null;

  return {
    allowUntaggedLegacy,
    earliestYearId: earliestYear?.id || null,
    isInitialOrSoleYear,
    hasMultipleYears,
    hasClosedYears,
    attendanceStartDate,
    attendanceEndDate,
    previousYearEndDate,
    targetCreatedAtMs: toTimestampMs(targetYear.created_at),
    targetUpdatedAtMs: toTimestampMs(targetYear.updated_at),
    previousYearUpdatedAtMs,
    nextCreatedAtMs: toTimestampMs(nextYear?.created_at),
    nextYearStartDate: toIsoDate(nextYear?.start_date),
  };
}

export interface ResolvedYearDiscount {
  amount: number;
  label: string | null;
  regime: 'standard' | 'complete' | null;
  isLegacyStudentField: boolean;
}

/**
 * Resolves a student's scholarship/discount strictly for the target academic year.
 * - On the initial/sole academic year (e.g. first year before rollover), legacy
 *   students.discount_amount / students.discount_label remain supported alongside
 *   enrollments.tuition_discount.
 * - On any subsequent/new academic year (e.g. 2026-2027 after rolling over from 2025-2026),
 *   legacy students.discount_amount is NEVER inherited; only the target year's
 *   enrollment discount (enrollments.tuition_discount) and optional per-year label metadata
 *   apply.
 */
export function getStudentYearDiscount(params: {
  student?: { id?: string | null; discount_amount?: number | null; discount_label?: string | null } | null;
  enrollment?: { academic_year_id?: string | null; tuition_discount?: number | null; discount_label?: string | null } | null;
  yearScope: Pick<AcademicYearScope, 'isInitialOrSoleYear'>;
  targetYearId?: string | null;
  schoolGlobalSettings?: any;
}): ResolvedYearDiscount {
  const { student, enrollment, yearScope, targetYearId, schoolGlobalSettings } = params;
  const enrAmount = Number(enrollment?.tuition_discount || 0);
  const effectiveYearId = targetYearId || enrollment?.academic_year_id || null;
  const metaEntry =
    effectiveYearId && student?.id
      ? schoolGlobalSettings?.year_discounts?.[effectiveYearId]?.[student.id] || null
      : null;

  if (yearScope.isInitialOrSoleYear) {
    const legacyAmount = Number(student?.discount_amount || 0);
    const total = enrAmount + legacyAmount;
    const label =
      enrollment?.discount_label ||
      metaEntry?.label ||
      (total > 0 ? student?.discount_label || null : null);
    const regime = metaEntry?.regime === 'complete' || metaEntry?.regime === 'standard'
      ? metaEntry.regime
      : null;
    return {
      amount: total,
      label,
      regime,
      isLegacyStudentField: legacyAmount > 0 && enrAmount === 0,
    };
  }

  const label =
    enrollment?.discount_label ||
    metaEntry?.label ||
    (enrAmount > 0 ? 'Bourse / Réévaluation' : null);
  const regime = metaEntry?.regime === 'complete' || metaEntry?.regime === 'standard'
    ? metaEntry.regime
    : null;

  return {
    amount: enrAmount,
    label,
    regime,
    isLegacyStudentField: false,
  };
}

/**
 * Safely persists per-year scholarship label/regime metadata in schools.global_settings.year_discounts
 * without touching students.discount_amount (so previous academic years stay untouched).
 */
export async function saveYearDiscountMetadata(
  supabaseClient: any,
  params: {
    schoolId: string;
    yearId: string;
    entries: Array<{
      studentId: string;
      amount: number;
      label: string | null;
      regime?: 'standard' | 'complete' | null;
    }>;
  }
): Promise<boolean> {
  const { schoolId, yearId, entries } = params;
  if (!supabaseClient || !schoolId || !yearId || !entries.length) return false;
  try {
    const { data: schoolRow, error: readErr } = await supabaseClient
      .from('schools')
      .select('global_settings')
      .eq('id', schoolId)
      .maybeSingle();
    if (readErr) return false;

    const currentSettings =
      schoolRow?.global_settings && typeof schoolRow.global_settings === 'object'
        ? { ...schoolRow.global_settings }
        : {};
    const allYearDiscounts =
      currentSettings.year_discounts && typeof currentSettings.year_discounts === 'object'
        ? { ...currentSettings.year_discounts }
        : {};
    const yearMap =
      allYearDiscounts[yearId] && typeof allYearDiscounts[yearId] === 'object'
        ? { ...allYearDiscounts[yearId] }
        : {};

    const nowIso = new Date().toISOString();
    entries.forEach((entry) => {
      if (!entry.studentId) return;
      if (Number(entry.amount || 0) > 0) {
        yearMap[entry.studentId] = {
          amount: Number(entry.amount),
          label: entry.label || 'Bourse / Réévaluation',
          regime: entry.regime || 'standard',
          updated_at: nowIso,
        };
      } else {
        delete yearMap[entry.studentId];
      }
    });

    allYearDiscounts[yearId] = yearMap;
    currentSettings.year_discounts = allYearDiscounts;

    const { error: updateErr } = await supabaseClient
      .from('schools')
      .update({ global_settings: currentSettings })
      .eq('id', schoolId);
    return !updateErr;
  } catch {
    return false;
  }
}

/**
 * Checks whether a payroll period (month/year) falls within the given academic year window.
 */
export function isPayrollPeriodInAcademicYear(
  period: { month?: number; year?: number } | null | undefined,
  targetYear: any,
  scope: AcademicYearScope
): boolean {
  if (!scope.hasMultipleYears) return true;
  if (!period?.year || !period?.month) return scope.isInitialOrSoleYear;

  const periodDate = new Date(Number(period.year), Number(period.month) - 1, 15);

  if (targetYear?.start_date) {
    const start = new Date(targetYear.start_date);
    if (!isNaN(start.getTime())) {
      const startMonth = new Date(start.getFullYear(), start.getMonth(), 1);
      if (periodDate < startMonth) return false;
    }
  }
  if (targetYear?.end_date) {
    const end = new Date(targetYear.end_date);
    if (!isNaN(end.getTime())) {
      const endMonth = new Date(end.getFullYear(), end.getMonth() + 1, 0);
      if (periodDate > endMonth) return false;
    }
  }

  if (targetYear?.start_date || targetYear?.end_date) {
    return true;
  }

  // Fallback: infer from label e.g. "2026-2027" (Sept firstYear -> Aug secondYear)
  const labelMatch = String(targetYear?.label || '').match(/(\d{4})\s*[-/]\s*(\d{4})/);
  if (labelMatch) {
    const y1 = parseInt(labelMatch[1], 10);
    const y2 = parseInt(labelMatch[2], 10);
    const m = Number(period.month);
    const y = Number(period.year);
    return (y === y1 && m >= 8) || (y === y2 && m <= 8);
  }

  return scope.isInitialOrSoleYear;
}

/**
 * Attributes a paid payroll slip accurately to an academic year.
 * Uses explicit academic_year_id first; for legacy untagged slips, verifies both the
 * period calendar window AND that the slip was not paid/created before the target year
 * even existed/activated (avoiding late-year prior-session payroll leaking into a newly
 * transitioned academic year).
 */
export function isPayrollSlipInAcademicYear(
  slip: {
    academic_year_id?: string | null;
    payment_date?: string | null;
    created_at?: string | null;
    period?: { month?: number; year?: number; created_at?: string | null; academic_year_id?: string | null } | any;
  } | null | undefined,
  targetYear: any,
  scope: AcademicYearScope,
  schoolId?: string | null,
  options?: {
    schoolGlobalSettings?: any;
    hasAnyTaggedSlips?: boolean;
  }
): boolean {
  if (!slip || !targetYear) return false;
  if (slip.academic_year_id) {
    return slip.academic_year_id === targetYear.id;
  }
  const periodObj = Array.isArray(slip.period) ? slip.period[0] : slip.period;
  if (periodObj?.academic_year_id) {
    return periodObj.academic_year_id === targetYear.id;
  }
  if (!scope.hasMultipleYears) return true;

  const targetStatus = String(targetYear.status || '').toUpperCase();
  if (!scope.isInitialOrSoleYear && ['FUTURE', 'VIERGE'].includes(targetStatus)) {
    return false;
  }

  if (!scope.isInitialOrSoleYear && options?.hasAnyTaggedSlips) {
    return false;
  }

  const rawPaymentDate = slip.payment_date ? String(slip.payment_date).trim() : '';
  const paymentDateMs = toTimestampMs(slip.payment_date);
  const createdAtMs = toTimestampMs(slip.created_at);
  const periodCreatedAtMs = toTimestampMs(periodObj?.created_at);
  const slipDateMs =
    rawPaymentDate.length === 10 && paymentDateMs !== null && createdAtMs !== null
      ? Math.max(paymentDateMs, createdAtMs)
      : (paymentDateMs ?? createdAtMs ?? periodCreatedAtMs);

  const GRACE_MS = 5 * 60_000; // 5 minutes clock skew tolerance

  const localActivatedAtMs = getAcademicYearActivatedAt(schoolId, targetYear.id);
  const settingsActivatedAtMs = toTimestampMs(
    options?.schoolGlobalSettings?.academic_year_activations?.[targetYear.id]
  );

  if (!scope.isInitialOrSoleYear) {
    const creationBoundaryMs = Math.max(
      scope.targetCreatedAtMs || 0,
      localActivatedAtMs || 0,
      settingsActivatedAtMs || 0,
      scope.previousYearUpdatedAtMs || 0
    );
    if (creationBoundaryMs > 0 && slipDateMs !== null && slipDateMs < creationBoundaryMs - GRACE_MS) {
      return false;
    }
    if (scope.hasClosedYears && creationBoundaryMs === 0 && slipDateMs !== null && scope.targetUpdatedAtMs) {
      if (slipDateMs < scope.targetUpdatedAtMs - GRACE_MS) {
        return false;
      }
    }
    return isPayrollPeriodInAcademicYear(periodObj, targetYear, scope);
  }

  // Initial / earlier academic year:
  // If the school kept running into late months before creating/activating the next year,
  // slips paid prior to the next year's creation/closure boundary belong to this earlier year.
  if (scope.nextCreatedAtMs && slipDateMs !== null) {
    if (slipDateMs < scope.nextCreatedAtMs - GRACE_MS) {
      if (!scope.targetCreatedAtMs || slipDateMs >= scope.targetCreatedAtMs - GRACE_MS) {
        return true;
      }
    }
  }

  return isPayrollPeriodInAcademicYear(periodObj, targetYear, scope);
}

export function markAcademicYearActivated(schoolId?: string | null, yearId?: string | null) {
  if (!schoolId || !yearId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`edunova_year_activated_at_${schoolId}_${yearId}`, String(Date.now()));
  } catch {
    // Ignore storage quota / security errors
  }
}

export function getAcademicYearActivatedAt(schoolId?: string | null, yearId?: string | null): number | null {
  if (!schoolId || !yearId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`edunova_year_activated_at_${schoolId}_${yearId}`);
    if (!raw) return null;
    const parsed = Number(raw);
    return isNaN(parsed) ? null : parsed;
  } catch {
    return null;
  }
}

/**
 * Purges cached dashboard/finance entries for a school after academic year transitions
 * or financial mutations (payments, cancellations, expenses, supplies, payroll).
 */
export function invalidateSchoolAcademicCaches(schoolId?: string | null) {
  if (!schoolId || typeof window === 'undefined') return;
  try {
    const storages: Storage[] = [window.localStorage, window.sessionStorage];
    for (const storage of storages) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k) continue;
        if (
          k.includes(schoolId) &&
          (k.startsWith('edunova_dash_cache') ||
            k.startsWith('edunova_finance_cache') ||
            k.startsWith('edunova_cached_years_') ||
            k.startsWith('edunova_cached_active_year_'))
        ) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => storage.removeItem(k));
    }
  } catch {
    // Ignore storage quota / security errors
  }
}

/**
 * Invalidates financial/dashboard caches for a school and notifies any active listeners
 * so Dashboard and Direction de l'Économat refresh immediately without stale figures.
 */
export function emitFinanceDataUpdated(schoolId?: string | null) {
  invalidateSchoolAcademicCaches(schoolId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('edunova_finance_updated', { detail: { schoolId } }));
  }
}

export interface CrossSessionTransactionItem {
  id: string;
  student_id: string | null;
  studentName?: string;
  amountHTG: number;
  originalAmount: number;
  currency: string;
  created_at: string;
  sourceYearId: string | null;
  sourceYearLabel?: string;
  feeLabel?: string;
  isSupply?: boolean;
}

export interface OtherSessionNotice {
  count: number;
  totalHTG: number;
  primaryYearId: string;
  primaryYearLabel: string;
  primaryYearStatus?: string | null;
  isPastArrearsSettlement?: boolean;
  currentYearId: string;
  currentYearLabel: string;
  transactions: CrossSessionTransactionItem[];
}

export function isAcademicYearBefore(
  sourceYear?: { status?: string | null; label?: string | null; name?: string | null; start_date?: string | null } | null,
  currentYear?: { status?: string | null; label?: string | null; name?: string | null; start_date?: string | null } | null
): boolean {
  if (!sourceYear) return false;
  if (String(sourceYear.status || '').toUpperCase() === 'PAST') return true;
  if (String(sourceYear.status || '').toUpperCase() === 'FUTURE') return false;
  const sMatch = String(sourceYear.label || sourceYear.name || '').match(/(\d{4})/);
  const cMatch = String(currentYear?.label || currentYear?.name || '').match(/(\d{4})/);
  if (sMatch && cMatch) {
    const sNum = parseInt(sMatch[1], 10);
    const cNum = parseInt(cMatch[1], 10);
    if (sNum !== cNum) return sNum < cNum;
  }
  if (sourceYear.start_date && currentYear?.start_date) {
    return new Date(sourceYear.start_date).getTime() < new Date(currentYear.start_date).getTime();
  }
  return false;
}

export async function reassignRecentTransactionsToYear(
  supabaseClient: any,
  params: {
    schoolId: string;
    targetYearId: string;
    transactions: CrossSessionTransactionItem[];
    autoEnrollMissing?: boolean;
  }
): Promise<{ updatedPayments: number; updatedSupplies: number; createdEnrollments: number }> {
  const { schoolId, targetYearId, transactions, autoEnrollMissing = false } = params;
  if (!supabaseClient || !schoolId || !targetYearId || !transactions || transactions.length === 0) {
    return { updatedPayments: 0, updatedSupplies: 0, createdEnrollments: 0 };
  }

  const paymentIds = Array.from(new Set(transactions.filter(t => !t.isSupply).map(t => t.id).filter(Boolean)));
  const supplyIds = Array.from(new Set(transactions.filter(t => t.isSupply).map(t => t.id).filter(Boolean)));
  const studentIds = Array.from(new Set(transactions.map(t => t.student_id).filter(Boolean) as string[]));

  let updatedPayments = 0;
  let updatedSupplies = 0;
  let createdEnrollments = 0;

  if (paymentIds.length > 0) {
    const { error: payErr } = await supabaseClient
      .from('payments')
      .update({ academic_year_id: targetYearId })
      .eq('school_id', schoolId)
      .in('id', paymentIds);
    if (payErr) throw payErr;
    updatedPayments = paymentIds.length;
  }

  if (supplyIds.length > 0) {
    const { error: supErr } = await supabaseClient
      .from('school_supplies')
      .update({ academic_year_id: targetYearId })
      .eq('school_id', schoolId)
      .in('id', supplyIds);
    if (supErr) throw supErr;
    updatedSupplies = supplyIds.length;
  }

  if (autoEnrollMissing && studentIds.length > 0) {
    const [{ data: existingEnrollments }, { data: studentRows }] = await Promise.all([
      supabaseClient
        .from('enrollments')
        .select('student_id, academic_year_id, class_id')
        .eq('school_id', schoolId)
        .in('student_id', studentIds),
      supabaseClient
        .from('students')
        .select('id, class_id')
        .eq('school_id', schoolId)
        .in('id', studentIds)
    ]);

    const enrolledInTarget = new Set<string>();
    const fallbackClassByStudent = new Map<string, string>();
    (existingEnrollments || []).forEach((e: any) => {
      if (e.academic_year_id === targetYearId) enrolledInTarget.add(e.student_id);
      if (e.class_id && !fallbackClassByStudent.has(e.student_id)) {
        fallbackClassByStudent.set(e.student_id, e.class_id);
      }
    });
    (studentRows || []).forEach((s: any) => {
      if (s.class_id) fallbackClassByStudent.set(s.id, s.class_id);
    });

    const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    const missingPayloads = studentIds
      .filter(sid => !enrolledInTarget.has(sid))
      .map(sid => ({
        school_id: schoolId,
        student_id: sid,
        class_id: fallbackClassByStudent.get(sid) || null,
        academic_year_id: targetYearId,
        enrollment_date: todayIso,
        status: 'ACTIVE'
      }));

    if (missingPayloads.length > 0) {
      const { error: enrollErr } = await supabaseClient.from('enrollments').insert(missingPayloads);
      if (!enrollErr) {
        createdEnrollments = missingPayloads.length;
      }
    }
  }

  emitFinanceDataUpdated(schoolId);
  return { updatedPayments, updatedSupplies, createdEnrollments };
}
