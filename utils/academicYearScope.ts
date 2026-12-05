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
  };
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
 * Purges cached dashboard/finance entries for a school after academic year transitions.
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
