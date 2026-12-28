import { isWalletDeposit, isWalletPaymentMethod } from '../src/utils/payment';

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
  receiptRef?: string;
  itemCount?: number;
  supplyIds?: string[];
  isEnrolledInTargetYear?: boolean;
  isSupply?: boolean;
}

export interface OtherSessionNotice {
  count: number;
  totalHTG: number;
  primaryYearId: string;
  primaryYearLabel: string;
  primaryYearStatus?: string | null;
  isPastArrearsSettlement?: boolean;
  isViewingOlderThanSource?: boolean;
  eligibleForTransferCount?: number;
  currentYearId: string;
  currentYearLabel: string;
  transactions: CrossSessionTransactionItem[];
}

export function isAcademicYearBefore(
  sourceYear?: { status?: string | null; label?: string | null; name?: string | null; start_date?: string | null } | null,
  currentYear?: { status?: string | null; label?: string | null; name?: string | null; start_date?: string | null } | null
): boolean {
  if (!sourceYear || !currentYear) return false;

  const sMatch = String(sourceYear.label || sourceYear.name || '').match(/(\d{4})/);
  const cMatch = String(currentYear.label || currentYear.name || '').match(/(\d{4})/);
  if (sMatch && cMatch) {
    const sNum = parseInt(sMatch[1], 10);
    const cNum = parseInt(cMatch[1], 10);
    if (sNum !== cNum) return sNum < cNum;
  }

  if (sourceYear.start_date && currentYear.start_date) {
    const sTime = new Date(sourceYear.start_date).getTime();
    const cTime = new Date(currentYear.start_date).getTime();
    if (!Number.isNaN(sTime) && !Number.isNaN(cTime) && sTime !== cTime) {
      return sTime < cTime;
    }
  }

  const rank = (status?: string | null) => {
    const st = String(status || '').toUpperCase();
    if (st === 'PAST') return 0;
    if (st === 'ACTIVE') return 1;
    if (st === 'FUTURE') return 2;
    return 1;
  };
  const sRank = rank(sourceYear.status);
  const cRank = rank(currentYear.status);
  if (sRank !== cRank) return sRank < cRank;
  return false;
}

export function buildOtherSessionNotice(params: {
  otherPayments: any[];
  otherSupplies: any[];
  activeYear: any;
  allYears: any[];
  earliestYearId?: string | null;
  students: any[];
  enrollments?: any[];
  exchangeRate: number;
  tuitionLabel: string;
  studentFallbackLabel: string;
  formatFullName: (lastName?: string | null, firstName?: string | null) => string;
}): OtherSessionNotice | null {
  const {
    otherPayments,
    otherSupplies,
    activeYear,
    allYears,
    earliestYearId,
    students,
    enrollments = [],
    exchangeRate,
    tuitionLabel,
    studentFallbackLabel,
    formatFullName
  } = params;

  if (!activeYear) return null;

  const studentsById = new Map<string, any>(students.map((st: any) => [st.id, st]));
  const yearsLabelById = new Map<string, string>(
    (allYears || []).map((y: any) => [y.id, y.label || y.name || 'Session précédente'])
  );

  const enrolledInTarget = new Set<string>();
  enrollments.forEach((e: any) => {
    if (e?.academic_year_id === activeYear.id && e?.student_id) {
      enrolledInTarget.add(e.student_id);
    }
  });
  const hasTargetEnrollments = enrolledInTarget.size > 0;

  const transactions: CrossSessionTransactionItem[] = [];
  const byYear: Record<string, { count: number; totalHTG: number; latestTs: number }> = {};

  otherPayments.forEach((p: any) => {
    const pCampObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
    const yId = pCampObj?.academic_year_id || p.academic_year_id || earliestYearId || '';
    if (!yId || yId === activeYear.id) return;

    const amtHtg = Number(
      p.amount_htg_equivalent ||
      (p.currency === 'USD' ? Number(p.amount || 0) * exchangeRate : Number(p.amount || 0))
    );
    const ts = new Date(p.created_at).getTime() || 0;
    if (!byYear[yId]) byYear[yId] = { count: 0, totalHTG: 0, latestTs: 0 };
    byYear[yId].count += 1;
    byYear[yId].totalHTG += amtHtg;
    byYear[yId].latestTs = Math.max(byYear[yId].latestTs, ts);

    const st = p.student_id ? studentsById.get(p.student_id) : null;
    const feeLabel = pCampObj?.name
      ? `Campagne : ${pCampObj.name}`
      : (p.fee_type || p.nature || tuitionLabel);
    const receiptRef = p.receipt_number || `RCP-${String(p.id).slice(0, 8).toUpperCase()}`;

    transactions.push({
      id: p.id,
      student_id: p.student_id || null,
      studentName: st ? formatFullName(st.last_name, st.first_name) : studentFallbackLabel,
      amountHTG: amtHtg,
      originalAmount: Number(p.amount || 0),
      currency: p.currency || 'HTG',
      created_at: p.created_at,
      sourceYearId: yId,
      sourceYearLabel: yearsLabelById.get(yId) || 'Session précédente',
      feeLabel,
      receiptRef,
      isEnrolledInTargetYear: p.student_id && hasTargetEnrollments ? enrolledInTarget.has(p.student_id) : undefined,
      isSupply: false
    });
  });

  // Group supply lines by receipt/transaction_id so banner count === modal count
  // and transferring a boutique order never splits a receipt across two academic years.
  const supplyGroups = new Map<string, {
    key: string;
    primaryId: string;
    yId: string;
    student_id: string | null;
    created_at: string;
    latestTs: number;
    amountHTG: number;
    originalAmount: number;
    currency: string;
    mixedCurrency: boolean;
    receiptRef: string;
    supplyIds: string[];
  }>();

  otherSupplies.forEach((s: any) => {
    const yId = s.academic_year_id || earliestYearId || '';
    if (!yId || yId === activeYear.id) return;

    const groupId = s.transaction_id || s.id;
    const mapKey = `${yId}::${groupId}`;
    const paidHtg = s.payments && s.payments.length > 0
      ? s.payments.reduce((acc: number, sp: any) => acc + Number(sp.amount_htg_equivalent || sp.amount || 0), 0)
      : Number(s.amount_htg_equivalent || (s.currency === 'USD' ? Number(s.total_amount || 0) * exchangeRate : Number(s.total_amount || 0)));
    const origAmt = Number(s.total_amount || paidHtg);
    const cur = s.currency || 'HTG';
    const ts = new Date(s.created_at).getTime() || 0;

    const existing = supplyGroups.get(mapKey);
    if (existing) {
      existing.amountHTG += paidHtg;
      if (existing.currency === cur) {
        existing.originalAmount += origAmt;
      } else {
        existing.mixedCurrency = true;
      }
      if (!existing.supplyIds.includes(s.id)) existing.supplyIds.push(s.id);
      if (ts > existing.latestTs) {
        existing.latestTs = ts;
        existing.created_at = s.created_at;
      }
      if (!existing.student_id && s.student_id) existing.student_id = s.student_id;
    } else {
      const receiptRef = s.receipt_number || (s.transaction_id
        ? `ORD-${String(s.transaction_id).slice(0, 8).toUpperCase()}`
        : `SUP-${String(s.id).slice(0, 8).toUpperCase()}`);
      supplyGroups.set(mapKey, {
        key: mapKey,
        primaryId: groupId,
        yId,
        student_id: s.student_id || null,
        created_at: s.created_at,
        latestTs: ts,
        amountHTG: paidHtg,
        originalAmount: origAmt,
        currency: cur,
        mixedCurrency: false,
        receiptRef,
        supplyIds: [s.id]
      });
    }
  });

  supplyGroups.forEach((grp) => {
    if (!byYear[grp.yId]) byYear[grp.yId] = { count: 0, totalHTG: 0, latestTs: 0 };
    byYear[grp.yId].count += 1;
    byYear[grp.yId].totalHTG += grp.amountHTG;
    byYear[grp.yId].latestTs = Math.max(byYear[grp.yId].latestTs, grp.latestTs);

    const st = grp.student_id ? studentsById.get(grp.student_id) : null;
    const itemCount = grp.supplyIds.length;
    transactions.push({
      id: grp.primaryId,
      student_id: grp.student_id,
      studentName: st ? formatFullName(st.last_name, st.first_name) : studentFallbackLabel,
      amountHTG: grp.amountHTG,
      originalAmount: grp.mixedCurrency ? grp.amountHTG : grp.originalAmount,
      currency: grp.mixedCurrency ? 'HTG' : grp.currency,
      created_at: grp.created_at,
      sourceYearId: grp.yId,
      sourceYearLabel: yearsLabelById.get(grp.yId) || 'Session précédente',
      feeLabel: itemCount > 1 ? `Fournitures (${itemCount} articles)` : 'Fournitures',
      receiptRef: grp.receiptRef,
      itemCount,
      supplyIds: grp.supplyIds,
      isEnrolledInTargetYear: grp.student_id && hasTargetEnrollments ? enrolledInTarget.has(grp.student_id) : undefined,
      isSupply: true
    });
  });

  if (transactions.length === 0) return null;

  transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const sortedOtherYears = Object.entries(byYear).sort((a, b) => b[1].latestTs - a[1].latestTs);
  if (sortedOtherYears.length === 0) return null;

  const [topYearId] = sortedOtherYears[0];
  const topYearObj = allYears?.find((y: any) => y.id === topYearId);
  const grandTotalHTG = transactions.reduce((sum, t) => sum + t.amountHTG, 0);
  const isPastArrearsSettlement = isAcademicYearBefore(topYearObj, activeYear);
  const isViewingOlderThanSource = isAcademicYearBefore(activeYear, topYearObj);
  const eligibleForTransferCount = transactions.filter(t => t.isEnrolledInTargetYear !== false).length;

  return {
    count: transactions.length,
    totalHTG: grandTotalHTG,
    primaryYearId: topYearId,
    primaryYearLabel: topYearObj?.label || topYearObj?.name || 'session précédente',
    primaryYearStatus: topYearObj?.status || null,
    isPastArrearsSettlement,
    isViewingOlderThanSource,
    eligibleForTransferCount,
    currentYearId: activeYear.id,
    currentYearLabel: activeYear.label || activeYear.name || 'session active',
    transactions
  };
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

  // Never move payments belonging to students explicitly not enrolled in the target session
  const safeTransactions = autoEnrollMissing
    ? transactions
    : transactions.filter(t => t.isEnrolledInTargetYear !== false);
  if (safeTransactions.length === 0) {
    return { updatedPayments: 0, updatedSupplies: 0, createdEnrollments: 0 };
  }

  const paymentIds = Array.from(new Set(safeTransactions.filter(t => !t.isSupply).map(t => t.id).filter(Boolean)));
  const supplyIds = Array.from(
    new Set(
      safeTransactions
        .filter(t => t.isSupply)
        .flatMap(t => (t.supplyIds && t.supplyIds.length > 0 ? t.supplyIds : [t.id]))
        .filter(Boolean)
    )
  );
  const studentIds = Array.from(new Set(safeTransactions.map(t => t.student_id).filter(Boolean) as string[]));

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

export interface DailyCashTransactionItem {
  key: string;
  id: string;
  student_id: string | null;
  studentName: string;
  receiptRef: string;
  feeLabel: string;
  paymentMethod: string;
  amountHTG: number;
  originalAmount: number;
  currency: string;
  created_at: string;
  academicYearId: string | null;
  academicYearLabel: string;
  isOtherSession: boolean;
  isSupply: boolean;
  isWallet?: boolean;
  isWalletSettlement?: boolean;
  itemCount?: number;
}

export interface DailyCashDrawerSummary {
  dateKey: string;
  count: number;
  totalAmountHTGEquivalent: number;
  totalHTG: number;
  totalUSD: number;
  walletTotalHTG?: number;
  walletCount?: number;
  walletSettledHTG?: number;
  otherSessionCount: number;
  sessionBreakdown: { yearId: string; label: string; count: number; isOtherSession: boolean }[];
  transactions: DailyCashTransactionItem[];
}

export function toLocalDateKey(value?: string | null): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA');
}

export function buildDailyCashDrawerSummary(params: {
  allPayments: any[];
  allSupplies: any[];
  activeYear: any;
  allYears: any[];
  students: any[];
  exchangeRate: number;
  tuitionLabel: string;
  studentFallbackLabel: string;
  formatFullName: (lastName?: string | null, firstName?: string | null) => string;
  todayKey?: string;
}): DailyCashDrawerSummary {
  const {
    allPayments,
    allSupplies,
    activeYear,
    allYears,
    students,
    exchangeRate,
    tuitionLabel,
    studentFallbackLabel,
    formatFullName,
    todayKey
  } = params;

  const dateKey = todayKey || new Date().toLocaleDateString('en-CA');
  const studentsById = new Map<string, any>((students || []).map((st: any) => [st.id, st]));
  const yearsLabelById = new Map<string, string>(
    (allYears || []).map((y: any) => [y.id, y.label || y.name || 'Session'])
  );

  // Deduplicate payments across active + cross-session queries
  const paymentsById = new Map<string, any>();
  (allPayments || []).forEach((p: any) => {
    if (!p?.id || paymentsById.has(p.id)) return;
    paymentsById.set(p.id, p);
  });

  const transactions: DailyCashTransactionItem[] = [];
  let totalAmountHTGEquivalent = 0;
  let totalHTG = 0;
  let totalUSD = 0;
  let walletTotalHTG = 0;
  let walletCount = 0;
  let walletSettledHTG = 0;

  paymentsById.forEach((p: any) => {
    const pDateKey = toLocalDateKey(p.created_at) || toLocalDateKey(p.payment_date);
    if (pDateKey !== dateKey) return;

    const pCampObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
    const yrId: string | null = pCampObj?.academic_year_id || p.academic_year_id || null;
    const yrLabel = yrId ? (yearsLabelById.get(yrId) || 'Autre session') : 'Non définie';
    const isOtherSession = Boolean(activeYear?.id && yrId && yrId !== activeYear.id);

    const cur = p.currency || 'HTG';
    const origAmt = Number(p.amount || 0);
    let amtHtg = Number(p.amount_htg_equivalent);
    if (!amtHtg || Number.isNaN(amtHtg)) {
      amtHtg = cur === 'USD' ? origAmt * exchangeRate : origAmt;
    }

    const walletDeposit = isWalletDeposit(p);
    const walletSettlement = !walletDeposit && isWalletPaymentMethod(p);

    if (walletSettlement) {
      walletSettledHTG += amtHtg;
    } else {
      totalAmountHTGEquivalent += amtHtg;
      if (cur === 'USD') totalUSD += origAmt;
      else totalHTG += origAmt;
      if (walletDeposit) {
        walletTotalHTG += amtHtg;
        walletCount += 1;
      }
    }

    const st = p.student_id ? studentsById.get(p.student_id) : null;
    const feeLabel = walletDeposit
      ? 'Recharge Portefeuille'
      : pCampObj?.name
        ? `Campagne : ${pCampObj.name}`
        : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE')))
          ? tuitionLabel
          : (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription")
            ? 'Inscription'
            : (p.fee_type || p.nature || 'Frais Divers');

    transactions.push({
      key: `pay-${p.id}`,
      id: p.id,
      student_id: p.student_id || null,
      studentName: st ? formatFullName(st.last_name, st.first_name) : studentFallbackLabel,
      receiptRef: p.receipt_number || `RCP-${String(p.id).slice(0, 8).toUpperCase()}`,
      feeLabel,
      paymentMethod: p.payment_method || 'Cash',
      amountHTG: amtHtg,
      originalAmount: origAmt,
      currency: cur,
      created_at: p.created_at || p.payment_date || new Date().toISOString(),
      academicYearId: yrId,
      academicYearLabel: yrLabel,
      isOtherSession,
      isSupply: false,
      isWallet: walletDeposit,
      isWalletSettlement: walletSettlement
    });
  });

  // Deduplicate supplies by row id, then group by receipt/transaction_id so a cart = 1 tx
  const suppliesById = new Map<string, any>();
  (allSupplies || []).forEach((s: any) => {
    if (!s?.id || suppliesById.has(s.id)) return;
    suppliesById.set(s.id, s);
  });

  const supplyGroups = new Map<string, {
    primaryId: string;
    yrId: string | null;
    student_id: string | null;
    created_at: string;
    latestTs: number;
    amountHTG: number;
    originalAmount: number;
    currency: string;
    mixedCurrency: boolean;
    receiptRef: string;
    paymentMethod: string;
    itemCount: number;
  }>();

  suppliesById.forEach((s: any) => {
    const sDateKey = toLocalDateKey(s.created_at);
    if (sDateKey !== dateKey) return;

    const yrId: string | null = s.academic_year_id || null;
    const groupId = s.transaction_id || s.id;
    const mapKey = `${yrId || 'none'}::${groupId}`;
    const cur = s.currency || 'HTG';

    const hasPayments = Array.isArray(s.payments) && s.payments.length > 0;
    const rowHTG = hasPayments
      ? s.payments.filter((sp: any) => !sp.currency || sp.currency === 'HTG').reduce((acc: number, sp: any) => acc + Number(sp.amount || 0), 0)
      : (cur === 'HTG' ? Number(s.total_amount || 0) : 0);
    const rowUSD = hasPayments
      ? s.payments.filter((sp: any) => sp.currency === 'USD').reduce((acc: number, sp: any) => acc + Number(sp.amount || 0), 0)
      : (cur === 'USD' ? Number(s.total_amount || 0) : 0);
    let rowAmtHtgEq = hasPayments
      ? s.payments.reduce((acc: number, sp: any) => acc + Number(sp.amount_htg_equivalent || (sp.currency === 'USD' ? Number(sp.amount || 0) * exchangeRate : Number(sp.amount || 0))), 0)
      : Number(s.amount_htg_equivalent);
    if (!rowAmtHtgEq || Number.isNaN(rowAmtHtgEq)) {
      rowAmtHtgEq = cur === 'USD' ? Number(s.total_amount || 0) * exchangeRate : Number(s.total_amount || 0);
    }

    totalAmountHTGEquivalent += rowAmtHtgEq;
    totalHTG += rowHTG;
    totalUSD += rowUSD;

    const origAmt = Number(s.total_amount || rowAmtHtgEq);
    const ts = new Date(s.created_at).getTime() || 0;
    const existing = supplyGroups.get(mapKey);
    if (existing) {
      existing.amountHTG += rowAmtHtgEq;
      existing.itemCount += 1;
      if (existing.currency === cur) {
        existing.originalAmount += origAmt;
      } else {
        existing.mixedCurrency = true;
      }
      if (ts > existing.latestTs) {
        existing.latestTs = ts;
        existing.created_at = s.created_at;
      }
      if (!existing.student_id && s.student_id) existing.student_id = s.student_id;
    } else {
      const receiptRef = s.receipt_number || (s.transaction_id
        ? `ORD-${String(s.transaction_id).slice(0, 8).toUpperCase()}`
        : `SUP-${String(s.id).slice(0, 8).toUpperCase()}`);
      supplyGroups.set(mapKey, {
        primaryId: groupId,
        yrId,
        student_id: s.student_id || null,
        created_at: s.created_at,
        latestTs: ts,
        amountHTG: rowAmtHtgEq,
        originalAmount: origAmt,
        currency: cur,
        mixedCurrency: false,
        receiptRef,
        paymentMethod: s.payment_method || 'Cash',
        itemCount: 1
      });
    }
  });

  supplyGroups.forEach((grp) => {
    const st = grp.student_id ? studentsById.get(grp.student_id) : null;
    const yrLabel = grp.yrId ? (yearsLabelById.get(grp.yrId) || 'Autre session') : 'Non définie';
    const isOtherSession = Boolean(activeYear?.id && grp.yrId && grp.yrId !== activeYear.id);
    transactions.push({
      key: `sup-${grp.primaryId}`,
      id: grp.primaryId,
      student_id: grp.student_id,
      studentName: st ? formatFullName(st.last_name, st.first_name) : studentFallbackLabel,
      receiptRef: grp.receiptRef,
      feeLabel: grp.itemCount > 1 ? `Fournitures (${grp.itemCount} articles)` : 'Fournitures',
      paymentMethod: grp.paymentMethod,
      amountHTG: grp.amountHTG,
      originalAmount: grp.mixedCurrency ? grp.amountHTG : grp.originalAmount,
      currency: grp.mixedCurrency ? 'HTG' : grp.currency,
      created_at: grp.created_at,
      academicYearId: grp.yrId,
      academicYearLabel: yrLabel,
      isOtherSession,
      isSupply: true,
      itemCount: grp.itemCount
    });
  });

  transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const sessionMap = new Map<string, { yearId: string; label: string; count: number; isOtherSession: boolean }>();
  transactions.forEach((tx) => {
    const key = tx.academicYearId || 'untagged';
    const existing = sessionMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      sessionMap.set(key, {
        yearId: key,
        label: tx.academicYearLabel,
        count: 1,
        isOtherSession: tx.isOtherSession
      });
    }
  });

  const sessionBreakdown = Array.from(sessionMap.values()).sort((a, b) => {
    if (a.isOtherSession !== b.isOtherSession) return a.isOtherSession ? 1 : -1;
    return b.label.localeCompare(a.label);
  });

  return {
    dateKey,
    count: transactions.length,
    totalAmountHTGEquivalent,
    totalHTG,
    totalUSD,
    walletTotalHTG,
    walletCount,
    walletSettledHTG,
    otherSessionCount: transactions.filter(t => t.isOtherSession).length,
    sessionBreakdown,
    transactions
  };
}
