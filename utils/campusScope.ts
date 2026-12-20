import { SchoolCampus, UserProfile, UserRole } from '../types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAIN_CAMPUS_KEYWORDS = [
  'siege social',
  'siege principal',
  'siege',
  'annexe principale',
  'campus principal',
  'direction generale',
  'administration centrale',
  'maison mere',
  'headquarters',
  'main campus',
];

function normalizeLabel(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isValidCampusUuid(id: any): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id);
}

export function isMainCampusName(name?: string | null): boolean {
  const normalized = normalizeLabel(name);
  if (!normalized) return false;
  return MAIN_CAMPUS_KEYWORDS.some((kw) => normalized.includes(kw));
}

export function isMainCampus(campus?: (Partial<SchoolCampus> & Record<string, any>) | null): boolean {
  if (!campus) return false;
  if (
    campus.is_main === true ||
    campus.is_primary === true ||
    campus.is_headquarters === true
  ) {
    return true;
  }
  return isMainCampusName(campus.name);
}

export function findMainCampus<T extends Partial<SchoolCampus> & Record<string, any>>(
  campuses?: T[] | null
): T | null {
  if (!Array.isArray(campuses) || campuses.length === 0) return null;
  const flagged = campuses.find(
    (c) => c?.is_main === true || c?.is_primary === true || c?.is_headquarters === true
  );
  if (flagged) return flagged;
  return campuses.find((c) => isMainCampusName(c?.name)) || null;
}

export function sortCampusesMainFirst<T extends SchoolCampus>(campuses?: T[] | null): T[] {
  if (!Array.isArray(campuses)) return [];
  return [...campuses].sort((a, b) => {
    const aMain = isMainCampus(a);
    const bMain = isMainCampus(b);
    if (aMain && !bMain) return -1;
    if (!aMain && bMain) return 1;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

export function isSuperAdminUser(user?: Partial<UserProfile> | null): boolean {
  if (!user) return false;
  return Boolean(
    user.is_super_admin ||
      user.role === UserRole.SUPER_ADMIN ||
      (user.role as any) === 'SUPER_ADMIN'
  );
}

export function isSchoolExecutiveRole(user?: Partial<UserProfile> | null): boolean {
  if (!user) return false;
  const roleStr = String(user.role || '').toUpperCase();
  return (
    isSuperAdminUser(user) ||
    roleStr === UserRole.SCHOOL_ADMIN ||
    roleStr === UserRole.DIRECTOR ||
    roleStr === 'ADMIN' ||
    roleStr === 'DIRECTEUR'
  );
}

export function isUserAssignedToMainCampus(
  user?: Partial<UserProfile> | null,
  campuses?: SchoolCampus[] | null
): boolean {
  if (!user?.campus_id || !Array.isArray(campuses) || campuses.length === 0) return false;
  const mainCampus = findMainCampus(campuses);
  if (!mainCampus) return false;
  return mainCampus.id === user.campus_id;
}

/**
 * Determines whether the user can oversee and switch between all campuses/annexes
 * of their school (e.g. UMDH "Siège Social / Annexe Principale" executive admin
 * supervising Mirebalais, Jacmel, Carrefour, etc.).
 *
 * Non-main annexe admins/staff (assigned to a branch campus) return false and remain
 * strictly locked to their own campus_id.
 */
export function canAccessAllCampuses(
  user?: Partial<UserProfile> | null,
  campuses?: SchoolCampus[] | null
): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  if (!isSchoolExecutiveRole(user)) return false;
  if (!user.campus_id) return true;
  return isUserAssignedToMainCampus(user, campuses);
}

/**
 * Determines whether a user can open the multi-campus supervision dashboard
 * (executives with global/main-campus scope, or a global/main-campus accountant).
 */
export function canSuperviseAllCampuses(
  user?: Partial<UserProfile> | null,
  campuses?: SchoolCampus[] | null
): boolean {
  if (!user) return false;
  if (canAccessAllCampuses(user, campuses)) return true;
  const roleStr = String(user.role || '').toUpperCase();
  if (roleStr === UserRole.ACCOUNTANT || roleStr === 'COMPTABLE') {
    if (!user.campus_id) return true;
    return isUserAssignedToMainCampus(user, campuses);
  }
  return false;
}

/**
 * Sanitizes a raw campus filter value (handles 'GLOBAL', 'ALL', 'all', 'unassigned', etc.)
 * and strictly locks non-global users to their own user.campus_id.
 */
export function resolveEffectiveCampusId(
  user?: Partial<UserProfile> | null,
  selectedCampusId?: string | null,
  campuses?: SchoolCampus[] | null
): string | null {
  if (!user) return null;

  if (user.campus_id && !canAccessAllCampuses(user, campuses)) {
    return isValidCampusUuid(user.campus_id) ? user.campus_id : null;
  }

  if (!selectedCampusId) return null;
  const raw = String(selectedCampusId).trim();
  const upper = raw.toUpperCase();
  if (!raw || upper === 'GLOBAL' || upper === 'ALL' || upper === 'UNASSIGNED') {
    return null;
  }
  if (!isValidCampusUuid(raw)) return null;

  if (Array.isArray(campuses) && campuses.length > 0) {
    return campuses.some((c) => c.id === raw) ? raw : null;
  }
  return raw;
}

/**
 * Legacy rows with campus_id = NULL belong to headquarters / global view only.
 * Non-main annexes must NOT pull untagged headquarters rows into their local figures.
 */
export function shouldIncludeUntaggedCampusRows(
  effectiveCampusId: string | null,
  campuses?: SchoolCampus[] | null
): boolean {
  if (!effectiveCampusId) return true;
  const mainCampus = findMainCampus(campuses);
  return Boolean(mainCampus && mainCampus.id === effectiveCampusId);
}
