// Route chunk prefetcher so navigating across primary screens works even if connectivity drops later

const prefetchedPaths = new Set<string>();

const ROUTE_PREFETCHERS: Record<string, () => Promise<unknown>> = {
  '/': () => import('../components/Dashboard'),
  '/dashboard': () => import('../components/Dashboard'),
  '/offline': () => import('../components/OfflineDashboard'),
  '/settings/ecole': () => import('../components/SettingsView'),
  '/settings/utilisateurs': () => import('../components/UserManagementView'),
  '/settings/audit': () => import('../components/AuditLogsView'),
  '/eleves': () => import('../components/StudentList'),
  '/eleves/detail': () => import('../components/StudentDetailView'),
  '/eleves/ajouter': () => import('../components/StudentForm'),
  '/eleves/reinscrire': () => import('../components/StudentForm'),
  '/eleves/validation': () => import('../components/ValidationList'),
  '/classes': () => import('../components/ClassManagement'),
  '/notes': () => import('../components/GradesView'),
  '/presences': () => import('../components/AttendanceView'),
  '/bulletins': () => import('../components/ReportCardsView'),
  '/horaire': () => import('../components/ScheduleView'),
  '/devoirs': () => import('../components/HomeworkManager'),
  '/discipline': () => import('../components/DisciplinaryView'),
  '/personnel': () => import('../components/StaffManagement'),
  '/economat': () => import('../components/FinanceHub'),
  '/economat/frais': () => import('../components/TuitionPaymentForm'),
  '/economat/paiement': () => import('../components/TuitionPaymentForm'),
  '/economat/factures': () => import('../components/ReceiptManagementView'),
  '/economat/releves': () => import('../components/AccountStatementView'),
  '/economat/liste': () => import('../components/PaymentHistoryList'),
  '/economat/depenses': () => import('../components/ExpensesView'),
  '/economat/paie': () => import('../components/PayrollManagementView'),
  '/economat/planification': () => import('../components/FeePlanningView'),
  '/rapports': () => import('../components/ReportsView'),
};

export const prefetchRouteChunk = (rawPath: string) => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const cleanPath = (rawPath || '').split('?')[0];
  if (!cleanPath) return;

  const matchedKey = ROUTE_PREFETCHERS[cleanPath]
    ? cleanPath
    : Object.keys(ROUTE_PREFETCHERS).find((key) => key !== '/' && cleanPath.startsWith(`${key}/`));

  if (!matchedKey || prefetchedPaths.has(matchedKey)) return;
  const loader = ROUTE_PREFETCHERS[matchedKey];
  if (!loader) return;

  prefetchedPaths.add(matchedKey);
  void loader().catch(() => {
    prefetchedPaths.delete(matchedKey);
  });
};

export const scheduleIdleRoutePrefetch = () => {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  const conn = (navigator as any).connection;
  const isSlowOrConstrained = Boolean(
    conn?.saveData ||
    conn?.effectiveType === 'slow-2g' ||
    conn?.effectiveType === '2g' ||
    conn?.effectiveType === '3g' ||
    (typeof conn?.downlink === 'number' && conn.downlink > 0 && conn.downlink < 5) ||
    (typeof conn?.rtt === 'number' && conn.rtt > 350)
  );

  // Sur connexion lente / instable (<= 3.5–4 Mbps), ne pas concurrencer le chargement actif du Tableau de Bord
  if (isSlowOrConstrained) {
    return;
  }

  let canPrefetchOffline = false;
  try {
    const raw = window.localStorage.getItem('edunova_user_profile');
    if (raw) {
      const u = JSON.parse(raw);
      const role = String(u?.role || '').toUpperCase();
      canPrefetchOffline = Boolean(u?.is_super_admin || role === 'SUPER_ADMIN' || role === 'SCHOOL_ADMIN');
    }
  } catch {}

  const priorityRoutes = [
    ...(canPrefetchOffline ? ['/offline'] : []),
    '/eleves',
    '/eleves/detail',
    '/economat/frais',
    '/settings/ecole',
    '/notes',
    '/classes',
  ];

  const runPrefetch = () => {
    priorityRoutes.forEach((p, idx) => {
      setTimeout(() => {
        if (navigator.onLine) prefetchRouteChunk(p);
      }, 3500 + idx * 1200);
    });
  };

  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(runPrefetch, { timeout: 6000 });
  } else {
    setTimeout(runPrefetch, 4500);
  }
};
