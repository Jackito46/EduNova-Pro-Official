import React, { useMemo, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { resolveEffectiveCampusId, shouldIncludeUntaggedCampusRows } from '../utils/campusScope';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  AreaChart, Area, Cell, PieChart, Pie, Legend
} from 'recharts';
import { 
  PenTool,
  BookOpen,
  TrendingUp, 
  Users, 
  CreditCard, 
  Search, 
  User, 
  ChevronRight, 
  Zap, 
  UserPlus, 
  Loader2,
  TrendingDown,
  Sparkles,
  RefreshCcw,
  ShieldCheck,
  School,
  Building2,
  ArrowUpRight,
  Activity,
  Receipt,
  ShoppingCart,
  Calendar,
  Clock,
  GraduationCap,
  Layers,
  Baby,
  Info,
  Coins,
  Wallet,
  BarChart3,
  Settings,
  UserCog,
  ClipboardCheck,
  MessageSquare,
  HandCoins,
  Mail,
  FileSignature,
  FileText,
  ShieldAlert,
  AlertTriangle,
  PackageX,
  PackageCheck,
  Download,
  ChevronDown,
  Check,
  X,
  Smartphone,
  AlertCircle,
  ArrowRight,
  CheckCircle2
} from 'lucide-react';
import { toast } from 'sonner';
import { UserProfile, UserRole } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import { supabase, isValidUuid, isNetworkOrTimeoutError, withTimeout, isBrowserStrictlyOffline } from '../supabase';
import { geminiService } from '../services/geminiService';
import { ConnectionRetryFallback as RetryableError } from './ConnectionRetryFallback';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatStudentName, formatFullName, formatLocalDate } from '../utils/formatters';
import { displayIdentifier, normalizeIdentifier } from '../utils/authHelpers';
import { resolveAuthenticatedStudent } from '../utils/studentResolver';
import { canCurrentUserAccessOfflineVault } from './RoleGuard';
import { NotificationBanner } from './NotificationBanner';
import { AutonomousAdminWarningBanner } from './AutonomousAdminWarningBanner';
import { PayrollSensitiveNotificationListener } from './PayrollSensitiveNotificationListener';
import { AiQuotaAlertBanner } from './AiQuotaAlertBanner';
import { AddressBarInstallHint } from './AddressBarInstallHint';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import { computeFeeCategoryBalance } from '../utils/financeCalculations';
import { computeCertifiedStudentArrears } from '../utils/studentDebtAudit';
import {
  getAcademicYearScope,
  getAcademicYearActivatedAt,
  getStudentYearDiscount,
  sortAcademicYearsChronologically,
  OtherSessionNotice,
  DailyCashDrawerSummary,
  buildOtherSessionNotice,
  buildDailyCashDrawerSummary,
  toLocalDateKey,
  reassignRecentTransactionsToYear
} from '../utils/academicYearScope';
import { DailyTransactionsModal } from './DailyTransactionsModal';
import {
  fetchStaffYearRenewalState,
  evaluateStaffForAcademicYear,
  getContractDisplayInfo,
} from '../utils/staffReconduction';
import { StaffReconductionModal } from './StaffReconductionModal';
import { SecretaryDashboardView } from './SecretaryDashboardView';
import { ParentDashboardView } from './ParentDashboardView';
import { StudentDashboardGrid } from './StudentDashboardGrid';
import { ModernDashboardSkeleton } from './SkeletonLoader';
import { AcademicSessionPill } from './AcademicSessionPill';
import Logo from './Logo';
import { StudentWalletTopUpModal } from './StudentWalletTopUpModal';
import { ClassRevenueModal } from './ClassRevenueModal';
import Modal from './Modal';

const Dashboard: React.FC<{ user: UserProfile }> = ({ user }) => {
  const navigate = useNavigate();
  const { terminology, currentCampusId, campuses, school, activeAcademicYear, academicYears: contextAcademicYears, selectedAcademicYearId, setSelectedAcademicYearId, isModuleEnabled } = useSchool();
  const isPresencesEnabled = isModuleEnabled('attendance');
  const isDisciplineEnabled = isModuleEnabled('discipline');
  const isFinanceEnabled = isModuleEnabled('finance');
  const isExamsEnabled = isModuleEnabled('exams');
  const isInventoryEnabled = isModuleEnabled('inventory');

  const [academicYears, setAcademicYears] = useState<any[]>(() => contextAcademicYears || []);
  const [selectedYearId, setSelectedYearId] = useState<string>(() => selectedAcademicYearId || '');
  const [studentEnrolledYearIds, setStudentEnrolledYearIds] = useState<string[]>([]);
  const [isEnrolledInSelectedSession, setIsEnrolledInSelectedSession] = useState<boolean>(true);
  const [previousSessionArrears, setPreviousSessionArrears] = useState<number>(0);
  const [isSwitchingSession, setIsSwitchingSession] = useState<boolean>(false);
  const academicYearsRef = useRef<any[]>(contextAcademicYears || []);
  const activeAcademicYearRef = useRef(activeAcademicYear);
  activeAcademicYearRef.current = activeAcademicYear;
  const fetchSeqRef = useRef(0);
  const autoResolvedYearIdRef = useRef<string | null>(null);
  const canOpenOfflineVault = canCurrentUserAccessOfflineVault(user);

  const prevActiveAcademicYearIdRef = useRef<string | null>(activeAcademicYear?.id || null);

  useEffect(() => {
    if (contextAcademicYears && contextAcademicYears.length > 0) {
      academicYearsRef.current = contextAcademicYears;
      setAcademicYears(contextAcademicYears);
    }
  }, [contextAcademicYears]);

  useEffect(() => {
    if (activeAcademicYear?.id && prevActiveAcademicYearIdRef.current && prevActiveAcademicYearIdRef.current !== activeAcademicYear.id) {
      prevActiveAcademicYearIdRef.current = activeAcademicYear.id;
      academicYearsRef.current = [];
      autoResolvedYearIdRef.current = null;
      setSelectedYearId(activeAcademicYear.id);
    } else if (activeAcademicYear?.id && !prevActiveAcademicYearIdRef.current) {
      prevActiveAcademicYearIdRef.current = activeAcademicYear.id;
    }
  }, [activeAcademicYear?.id]);

  useEffect(() => {
    if (selectedAcademicYearId && selectedAcademicYearId !== selectedYearId) {
      setOtherSessionNotice(null);
      setSelectedReassignKeys([]);
      setIsReassignModalOpen(false);
      setSelectedYearId(selectedAcademicYearId);
    }
  }, [selectedAcademicYearId, selectedYearId]);

  const handleSelectAcademicYear = useCallback((yearId: string) => {
    autoResolvedYearIdRef.current = null;
    setOtherSessionNotice(null);
    setSelectedReassignKeys([]);
    setIsReassignModalOpen(false);
    setSelectedYearId(yearId);
    setSelectedAcademicYearId(yearId);
  }, [setSelectedAcademicYearId]);
  
  const roleLabels: Record<string, string> = {
    'super_admin': 'Super Administrateur',
    'admin': 'Administrateur',
    'school_admin': 'Administrateur',
    'teacher': terminology.teacher,
    'student': terminology.student,
    'parent': 'Parent',
    'accountant': terminology.accountant,
    'staff': 'Personnel',
    'director': terminology.director,
    'secretary': terminology.secretary,
    'supervisor': terminology.supervisor,
    'librarian': 'Bibliothécaire'
  };

  const [globalSearch, setGlobalSearch] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  
  const [stats, setStats] = useState({
    expected: 0,
    expectedHTG: 0,
    expectedUSD: 0,
    collected: 0,
    collectedHTG: 0,
    collectedUSD: 0,
    collectedTuition: 0,
    collectedTuitionHTG: 0,
    collectedTuitionUSD: 0,
    collectedSupplies: 0,
    collectedSuppliesHTG: 0,
    collectedSuppliesUSD: 0,
    collectedInscription: 0,
    collectedInscriptionHTG: 0,
    collectedInscriptionUSD: 0,
    collectedScolarite: 0,
    collectedScolariteHTG: 0,
    collectedScolariteUSD: 0,
    collectedDivers: 0,
    collectedDiversHTG: 0,
    collectedDiversUSD: 0,
    collectedCampaigns: 0,
    collectedCampaignsHTG: 0,
    collectedCampaignsUSD: 0,
    campaignNames: [] as string[],
    hasMiscFeeInActivePlans: false,
    payroll: 0,
    expenses: 0,
    preInscriptions: 0,
    pendingValidation: 0,
    totalStudents: 0,
    totalClasses: 0,
    totalStaff: 0,
    todayEnrollments: 0,
    todayPaymentsCount: 0,
    todayTotalAmount: 0,
    todayTotalAmountHTG: 0,
    todayTotalAmountUSD: 0,
    economatPenetration: 0
  });

  const [payrollBreakdown, setPayrollBreakdown] = useState<any[]>([]);
  const [pendingReconductionList, setPendingReconductionList] = useState<any[]>([]);
  const [isPayrollModalOpen, setIsPayrollModalOpen] = useState(false);
  const [revenueBreakdown, setRevenueBreakdown] = useState<{
    inscription: any[];
    scolarite: any[];
    campaigns: any[];
    divers: any[];
    supplies: any[];
  }>({ inscription: [], scolarite: [], campaigns: [], divers: [], supplies: [] });
  const [activeRevenueModal, setActiveRevenueModal] = useState<'inscription' | 'scolarite' | 'campaigns' | 'divers' | 'supplies' | null>(null);
  const [isReconductionModalOpen, setIsReconductionModalOpen] = useState(false);
  const [otherSessionNotice, setOtherSessionNotice] = useState<OtherSessionNotice | null>(null);
  const [dismissedOtherNoticeKey, setDismissedOtherNoticeKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('edunova_dismissed_other_session_notice') || '';
    } catch {
      return '';
    }
  });
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedReassignKeys, setSelectedReassignKeys] = useState<string[]>([]);
  const [reassignSearchQuery, setReassignSearchQuery] = useState('');
  const [isReassigning, setIsReassigning] = useState(false);
  const [dailyCashSummary, setDailyCashSummary] = useState<DailyCashDrawerSummary | null>(null);
  const [isDailyCashModalOpen, setIsDailyCashModalOpen] = useState(false);

  const [teacherStats, setTeacherStats] = useState({
    classesCount: 0,
    studentsCount: 0,
    todayHours: 0,
    assignments: [] as any[],
    syllabusSubjects: [] as any[],
    totalEvaluations: 0
  });

  const [studentStats, setStudentStats] = useState({
    className: '',
    attendanceRate: 0,
    attendanceTotal: 0,
    attendancePresent: 0,
    attendanceAbsent: 0,
    attendanceLate: 0,
    attendanceExcused: 0,
    averageGrade: 0,
    averageScale: 20,
    paymentsStatus: 'À jour' as 'À jour' | 'En retard' | 'Inconnu',
    globalDebt: 0,
    totalPaid: 0,
    totalDue: 0,
    admissionExpected: 0,
    admissionPaid: 0,
    admissionBalance: 0,
    tuitionExpected: 0,
    tuitionPaid: 0,
    tuitionBalance: 0,
    miscExpected: 0,
    miscPaid: 0,
    miscBalance: 0,
    campaignsExpected: 0,
    campaignsPaid: 0,
    campaignsBalance: 0,
    discountAmount: 0,
    hasCampaigns: false,
    wallet_balance_htg: 0,
    wallet_balance_usd: 0
  });

  const [parentStats, setParentStats] = useState({
    childrenCount: 0,
    totalPaid: 0,
    totalDue: 0,
    children: [] as any[],
    payments: [] as any[]
  });

  const [currentStudent, setCurrentStudent] = useState<any | null>(null);
  const [studentCourses, setStudentCourses] = useState<any[]>([]);
  const [studentRecentGrades, setStudentRecentGrades] = useState<any[]>([]);
  const [studentSchedule, setStudentSchedule] = useState<any[]>([]);
  const [studentHomeworks, setStudentHomeworks] = useState<any[]>([]);
  const [selectedWalletStudent, setSelectedWalletStudent] = useState<any | null>(null);
  const [showStudentWalletTopUp, setShowStudentWalletTopUp] = useState(false);

  const studentFormattedFullName = useMemo(() => {
    if (user.role !== UserRole.STUDENT) return user.full_name || '';
    const lastName = currentStudent?.last_name || (user as any).last_name || '';
    const firstName = currentStudent?.first_name || (user as any).first_name || '';
    if (lastName || firstName) {
      return formatStudentName(lastName, firstName).fullName;
    }
    return formatFullName(user.full_name || '');
  }, [user, currentStudent]);

  const [lowStockItems, setLowStockItems] = useState<any[]>([]);
  const [dismissStockAlert, setDismissStockAlert] = useState(false);

  const [chartData, setChartData] = useState<any[]>([]);
  const [classChartData, setClassChartData] = useState<any[]>([]);
  const [fullClassRevenue, setFullClassRevenue] = useState<any[]>([]);
  const [showRevenueModal, setShowRevenueModal] = useState(false);
  const [chartViewMode, setChartViewMode] = useState<'donut' | 'bar'>('donut');
  const [activePieIndex, setActivePieIndex] = useState<number | null>(null);
  const [revenueSortType, setRevenueSortType] = useState<'amount' | 'name'>('amount');
  const [revenueSearch, setRevenueSearch] = useState('');

  const processedChartData = useMemo(() => {
    let data = [...classChartData];
    
    // Search filter
    if (revenueSearch.trim()) {
      data = data.filter(item => 
        item.name.toLowerCase().includes(revenueSearch.toLowerCase())
      );
    }
    
    // Sorting
    if (revenueSortType === 'name') {
      data.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      data.sort((a, b) => b.montant - a.montant);
    }
    
    return data;
  }, [classChartData, revenueSearch, revenueSortType]);

  const visibleAcademicYears = useMemo(() => {
    if (user.role !== UserRole.STUDENT) return academicYears;
    const enrolledSet = new Set(studentEnrolledYearIds);
    const filtered = academicYears.filter(
      (y: any) => y.is_active || y.status === 'ACTIVE' || y.status === 'FUTURE' || enrolledSet.has(y.id) || y.id === selectedYearId
    );
    const list = filtered.length > 0 ? filtered : academicYears;
    return [...list].sort((a: any, b: any) => {
      const rank = (s: any) => (s.is_active || s.status === 'ACTIVE' ? 0 : s.status === 'FUTURE' ? 1 : 2);
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return String(b.label || b.name || '').localeCompare(String(a.label || a.name || ''));
    });
  }, [academicYears, user.role, studentEnrolledYearIds, selectedYearId]);
  const [aiInsight, setAiInsight] = useState<string | null>(null);
  const [studentAiGreeting, setStudentAiGreeting] = useState<string | null>(null);
  const [teacherAiGreeting, setTeacherAiGreeting] = useState<string | null>(null);
  const [directorAiGreeting, setDirectorAiGreeting] = useState<string | null>(null);

  const [directorStats, setDirectorStats] = useState({
    presentStaff: 0,
    absentStaff: 0,
    lateStaff: 0,
    attendanceDate: null as string | null,
    recentPayments: [] as any[]
  });

  const { isOnline } = useOnlineStatus();
  const [error, setError] = useState<string | null>(null);
  const [cacheMeta, setCacheMeta] = useState<{ isStale: boolean; updatedAt: number | null }>({
    isStale: false,
    updatedAt: null
  });

  const [sidebarMode, setSidebarMode] = useState<'expanded' | 'collapsed' | 'hover'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('sidebarMode') as any) || 'expanded';
    }
    return 'expanded';
  });
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);

  useEffect(() => {
    const handleSidebarChange = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent && customEvent.detail) {
        setSidebarMode(customEvent.detail);
      }
    };
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
      const currentMode = localStorage.getItem('sidebarMode') as any;
      if (currentMode) setSidebarMode(currentMode);
    };
    window.addEventListener('sidebarModeChanged', handleSidebarChange as any);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('sidebarModeChanged', handleSidebarChange as any);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Détection du défilement pour modifier dynamiquement la couleur de fond et l'élévation de l'en-tête
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const scrollContainer = document.getElementById('main-content-scroll') || document.querySelector('main');

    let rafId: number | null = null;
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const scrollY = scrollContainer ? scrollContainer.scrollTop : 0;
        const windowY = typeof window !== 'undefined' ? (window.scrollY || document.documentElement.scrollTop || 0) : 0;
        setIsScrolled(scrollY > 12 || windowY > 12);
      });
    };

    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    }
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      if (scrollContainer) {
        scrollContainer.removeEventListener('scroll', handleScroll);
      }
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  const isExpandedSidebar = sidebarMode === 'expanded';
  const availableWidth = isExpandedSidebar ? (windowWidth - 300) : (windowWidth - 80);
  const hasLargeSpace = availableWidth >= 1100 || windowWidth < 640;

  const [hideSecurityBanner, setHideSecurityBanner] = useState(() => {
    try {
      return sessionStorage.getItem('edunova_hide_security_banner') === 'true';
    } catch (e) {
      return false;
    }
  });

  const isSensitiveRole = [UserRole.SUPER_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SCHOOL_ADMIN].includes(user.role) || user.is_super_admin;
  const showSecurityBanner = false; // isSensitiveRole && !hideSecurityBanner; // Disabled for now until production

  const handleCloseSecurityBanner = () => {
    setHideSecurityBanner(true);
    try {
      sessionStorage.setItem('edunova_hide_security_banner', 'true');
    } catch (e) {}
  };

  const handleSearch = useCallback(async (query: string) => {
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    try {
      const { data, error } = await supabase.rpc('search_students_accent_insensitive', {
        p_school_id: user.school_id,
        p_query: query,
        p_limit: 15,
        p_campus_id: resolveEffectiveCampusId(user, currentCampusId, campuses)
      });

      if (error) throw error;

      const mappedData = data?.map((s: any) => ({
        ...s,
        class: s.class_name ? { name: s.class_name } : null
      }));
      
      setSearchResults(mappedData || []);
    } catch (err) {
      console.error("Erreur moteur recherche:", err);
    } finally {
      setIsSearching(false);
    }
  }, [user, currentCampusId, campuses]);

  useEffect(() => {
    const timer = setTimeout(() => handleSearch(globalSearch), 300);
    return () => clearTimeout(timer);
  }, [globalSearch, handleSearch]);

  const fetchDashboardStats = useCallback(async (forceRefresh = false) => {
    if (!user.school_id) {
      setLoading(false);
      return;
    }

    if (!forceRefresh && autoResolvedYearIdRef.current && selectedYearId === autoResolvedYearIdRef.current) {
      autoResolvedYearIdRef.current = null;
      return;
    }

    const reqSeq = ++fetchSeqRef.current;

    const isPersonalPortal = user.role === UserRole.STUDENT || user.role === UserRole.PARENT;
    const cachePrefix = 'edunova_dash_cache_v7';
    const cacheUserSuffix = isPersonalPortal ? `_${user.id || user.email || 'user'}` : '';
    const cacheKey = `${cachePrefix}_${user.school_id}_${selectedYearId || 'default'}_${currentCampusId || 'all'}_${user.role}${cacheUserSuffix}`;
    const defaultCacheKey = `${cachePrefix}_${user.school_id}_default_${currentCampusId || 'all'}_${user.role}${cacheUserSuffix}`;
    const legacyCacheKey = `${cachePrefix}_session_${user.school_id}_${selectedYearId || 'default'}_${currentCampusId || 'all'}_${user.role}${cacheUserSuffix}`;

    let hasLoadedFromCache = false;
    let cachedTimestamp: number | null = null;

    const applyCachedPayload = (parsed: any) => {
      if (!parsed || typeof parsed !== 'object') return false;
      // Strict year guard: never hydrate a cached payload belonging to a different session
      if (selectedYearId) {
        if (!parsed.activeYearId || parsed.activeYearId !== selectedYearId) {
          return false;
        }
      }
      let applied = false;
      if (parsed.academicYears && Array.isArray(parsed.academicYears)) {
        setAcademicYears(parsed.academicYears);
      }
      if (parsed.activeYearLabel) {
        setSchoolInfo(prev => ({ ...prev, activeYearName: parsed.activeYearLabel }));
      }
      if (parsed.stats) {
        setStats(parsed.stats);
        applied = true;
      }
      if (Array.isArray(parsed.payrollBreakdown)) {
        setPayrollBreakdown(parsed.payrollBreakdown);
      }
      if (Array.isArray(parsed.pendingReconductionList)) {
        setPendingReconductionList(parsed.pendingReconductionList);
      }
      if (parsed.otherSessionNotice !== undefined) {
        setOtherSessionNotice(parsed.otherSessionNotice || null);
      } else {
        setOtherSessionNotice(null);
      }
      if (parsed.dailyCashSummary && parsed.dailyCashSummary.dateKey === toLocalDateKey(new Date().toISOString())) {
        setDailyCashSummary(parsed.dailyCashSummary);
      } else {
        setDailyCashSummary(null);
      }
      if (parsed.directorStats) {
        setDirectorStats(parsed.directorStats);
        applied = true;
      }
      if (parsed.teacherStats) {
        setTeacherStats(parsed.teacherStats);
        applied = true;
      }
      if (parsed.studentStats) {
        setStudentStats({
          averageScale: 20,
          attendanceTotal: 0,
          attendancePresent: 0,
          attendanceAbsent: 0,
          attendanceLate: 0,
          attendanceExcused: 0,
          ...parsed.studentStats
        });
        applied = true;
      }
      if (parsed.currentStudent) setCurrentStudent(parsed.currentStudent);
      if (Array.isArray(parsed.studentCourses)) setStudentCourses(parsed.studentCourses);
      if (Array.isArray(parsed.studentRecentGrades)) setStudentRecentGrades(parsed.studentRecentGrades);
      if (Array.isArray(parsed.studentSchedule)) setStudentSchedule(parsed.studentSchedule);
      if (Array.isArray(parsed.studentHomeworks)) setStudentHomeworks(parsed.studentHomeworks);
      if (typeof parsed.isEnrolledInSelectedSession === 'boolean') {
        setIsEnrolledInSelectedSession(parsed.isEnrolledInSelectedSession);
      }
      if (typeof parsed.previousSessionArrears === 'number') {
        setPreviousSessionArrears(parsed.previousSessionArrears);
      }
      if (Array.isArray(parsed.studentEnrolledYearIds)) {
        setStudentEnrolledYearIds(parsed.studentEnrolledYearIds);
      }
      if (parsed.parentStats) {
        setParentStats(parsed.parentStats);
        applied = true;
      }
      if (parsed.chartData) setChartData(parsed.chartData);
      if (parsed.classChartData) setClassChartData(parsed.classChartData);
      if (parsed.fullClassRevenue) setFullClassRevenue(parsed.fullClassRevenue);
      return applied;
    };

    // Hydrate immediately from persistent localStorage (<5ms), strictly matching selectedYearId
    try {
      const candidateKeys = selectedYearId
        ? [cacheKey, legacyCacheKey]
        : [cacheKey, defaultCacheKey, legacyCacheKey];
      for (const k of candidateKeys) {
        const cachedStr = localStorage.getItem(k) || sessionStorage.getItem(k);
        if (cachedStr) {
          const parsed = JSON.parse(cachedStr);
          if (applyCachedPayload(parsed)) {
            hasLoadedFromCache = true;
            cachedTimestamp = parsed.timestamp || null;
            setLoading(false);
            setIsSwitchingSession(false);
            break;
          }
        }
      }
    } catch (e) {}

    // Fail fast cleanly when offline (Cloud) so UI never freezes
    if (isBrowserStrictlyOffline()) {
      if (hasLoadedFromCache) {
        setError(null);
        setCacheMeta({ isStale: true, updatedAt: cachedTimestamp });
      } else {
        setError("Mode hors-ligne actif : aucune donnée du tableau de bord n'a encore été mise en cache sur cet appareil.");
      }
      setLoading(false);
      setIsSwitchingSession(false);
      return;
    }

    if (!hasLoadedFromCache) {
      setOtherSessionNotice(null);
      setDirectorStats({
        presentStaff: 0,
        absentStaff: 0,
        lateStaff: 0,
        attendanceDate: null,
        recentPayments: []
      });
      if (user.role === UserRole.STUDENT && currentStudent) {
        setIsSwitchingSession(true);
      } else {
        setLoading(true);
      }
    }
    setError(null);

    try {
      // Étape 1 : Récupérer les années scolaires (ou réutiliser le cache mémoire lors d'un switch rapide)
      let allYears: any[] | null = (!forceRefresh && academicYearsRef.current && academicYearsRef.current.length > 0 && selectedYearId)
        ? academicYearsRef.current
        : null;

      if (!allYears) {
        const { data: fetchedYears, error: yearsError } = await withTimeout(
          supabase
            .from('academic_years')
            .select('*')
            .eq('school_id', user.school_id)
            .order('label', { ascending: false }),
          8000,
          'Délai dépassé lors du chargement des années scolaires.'
        );

        if (yearsError) throw yearsError;
        if (reqSeq !== fetchSeqRef.current) return;
        allYears = fetchedYears || [];
        academicYearsRef.current = allYears;
        setAcademicYears(allYears);
      }

      const currentActiveYear = activeAcademicYearRef.current;
      const activeYear = allYears?.find(y => y.id === selectedYearId) || 
                         (currentActiveYear && allYears?.find(y => y.id === currentActiveYear.id)) ||
                         allYears?.find(y => y.is_active || y.status === 'ACTIVE') || 
                         allYears?.[0];

      if (!activeYear) {
        setLoading(false);
        setIsSwitchingSession(false);
        return;
      }

      if (!selectedYearId && activeYear.id) {
        autoResolvedYearIdRef.current = activeYear.id;
        setSelectedYearId(activeYear.id);
        setSelectedAcademicYearId(activeYear.id);
      } else if (selectedYearId !== activeYear.id) {
        setSelectedYearId(activeYear.id);
        setSelectedAcademicYearId(activeYear.id);
      }

      setSchoolInfo(prev => ({ ...prev, activeYearName: activeYear.label }));
      const isTargetActiveSession = Boolean(activeYear.is_active || activeYear.status === 'ACTIVE');
      const yearScope = getAcademicYearScope(allYears || [], activeYear);

      // Fast-path dédié à l'Espace Élève : évite les 11 requêtes globales établissement (vitesse < 1s)
      if (user.role === UserRole.STUDENT) {
        const targetYearStatus = activeYear.status || (activeYear.is_active ? 'ACTIVE' : null);
        const [{ data: rateData }, studentData] = await withTimeout(
          Promise.all([
            supabase.from('exchange_rates').select('*').eq('school_id', user.school_id).order('effective_date', { ascending: false }).limit(1),
            resolveAuthenticatedStudent(user, activeYear.id, user.school_id || school?.id || null, targetYearStatus)
          ]),
          10000,
          'Délai dépassé lors du chargement de votre dossier élève.'
        );

        const currentExchangeRate = rateData?.[0]?.rate_usd_to_htg || rateData?.[0]?.rate || 132.50;

        if (studentData) {
          setCurrentStudent(studentData);
          const isTargetFutureSession = activeYear.status === 'FUTURE';
          const enrolledInTarget = studentData.isEnrolledInTargetYear !== false;
          setIsEnrolledInSelectedSession(enrolledInTarget);

          const [
            enrollmentsResStudent,
            csRes,
            staffAssignRes,
            gradesPrimaryRes,
            planRes,
            campaignFeesRes,
            paymentsStudentRes,
            auditResult,
            attendanceResStudent,
            homeworkResStudent
          ] = await withTimeout(
            Promise.all([
              supabase.from('enrollments').select('academic_year_id').eq('student_id', studentData.id),
              enrolledInTarget && studentData.class_id
                ? supabase
                    .from('class_subjects')
                    .select('id, class_id, subject_id, coefficient, subject:subjects(id, name, description, category)')
                    .eq('class_id', studentData.class_id)
                : Promise.resolve({ data: [], error: null } as any),
              enrolledInTarget && studentData.class_id
                ? (yearScope.allowUntaggedLegacy
                    ? supabase
                        .from('staff_assignments')
                        .select('id, subject_id, subject_name, day_of_week, start_time, end_time, staff:staff(first_name, last_name), subject:subjects(id, name, description, category)')
                        .eq('class_id', studentData.class_id)
                        .or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
                    : supabase
                        .from('staff_assignments')
                        .select('id, subject_id, subject_name, day_of_week, start_time, end_time, staff:staff(first_name, last_name), subject:subjects(id, name, description, category)')
                        .eq('class_id', studentData.class_id)
                        .eq('academic_year_id', activeYear.id))
                : Promise.resolve({ data: [], error: null } as any),
              enrolledInTarget
                ? (yearScope.allowUntaggedLegacy
                    ? supabase
                        .from('grades')
                        .select('*, subject:subjects(id, name)')
                        .eq('student_id', studentData.id)
                        .or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
                        .order('created_at', { ascending: false })
                    : supabase
                        .from('grades')
                        .select('*, subject:subjects(id, name)')
                        .eq('student_id', studentData.id)
                        .eq('academic_year_id', activeYear.id)
                        .order('created_at', { ascending: false }))
                : Promise.resolve({ data: [], error: null } as any),
              enrolledInTarget && studentData.class_id
                ? supabase
                    .from('fee_plans')
                    .select('*')
                    .eq('class_id', studentData.class_id)
                    .eq('academic_year_id', activeYear.id)
                    .maybeSingle()
                : Promise.resolve({ data: null, error: null } as any),
              enrolledInTarget
                ? supabase
                    .from('student_ad_hoc_fees')
                    .select('id, custom_amount, campaign:ad_hoc_campaigns!campaign_id(id, name, amount, currency, status, academic_year_id)')
                    .eq('student_id', studentData.id)
                : Promise.resolve({ data: [], error: null } as any),
              supabase
                .from('payments')
                .select('*, campaign:ad_hoc_campaigns(id, name)')
                .eq('student_id', studentData.id)
                .neq('status', 'ANNULE')
                .order('created_at', { ascending: false }),
              computeCertifiedStudentArrears({
                studentId: studentData.id,
                schoolId: user.school_id,
                exchangeRateFallback: currentExchangeRate
              }).catch(() => null),
              enrolledInTarget && !isTargetFutureSession
                ? (() => {
                    let q = supabase
                      .from('student_attendances')
                      .select('id, status, date')
                      .eq('student_id', studentData.id)
                      .order('date', { ascending: false })
                      .limit(60);
                    if (!isTargetActiveSession && activeYear.start_date) {
                      q = q.gte('date', String(activeYear.start_date).slice(0, 10));
                    }
                    if (!isTargetActiveSession && activeYear.end_date) {
                      q = q.lte('date', String(activeYear.end_date).slice(0, 10));
                    }
                    return q.then(r => r, () => ({ data: [], error: null } as any));
                  })()
                : Promise.resolve({ data: [], error: null } as any),
              enrolledInTarget && studentData.class_id
                ? supabase
                    .from('homework_assignments')
                    .select('id, title, due_date, due_time, status, submission_type, subject_id, subject:subjects(id, name)')
                    .eq('class_id', studentData.class_id)
                    .neq('status', 'DRAFT')
                    .order('due_date', { ascending: true })
                    .limit(12)
                    .then(r => r, () => ({ data: [], error: null } as any))
                : Promise.resolve({ data: [], error: null } as any)
            ]),
            12000,
            'Délai dépassé lors de la récupération de vos matières, notes et scolarité.'
          );

          const enrollmentsData = enrollmentsResStudent?.data || [];
          const enrolledYearIds = Array.from(new Set(enrollmentsData.map((e: any) => e.academic_year_id).filter(Boolean))) as string[];
          setStudentEnrolledYearIds(enrolledYearIds);
          const assignData = staffAssignRes?.data || [];
          const scheduleBlocks = assignData.filter((a: any) => a.day_of_week && a.start_time);
          setStudentSchedule(scheduleBlocks);

          const rawHomeworks: any[] = (!homeworkResStudent?.error && Array.isArray(homeworkResStudent?.data)) ? homeworkResStudent.data : [];
          setStudentHomeworks(rawHomeworks);

          const attRows: any[] = (!attendanceResStudent?.error && Array.isArray(attendanceResStudent?.data)) ? attendanceResStudent.data : [];
          const attendanceTotal = attRows.length;
          const attendancePresent = attRows.filter((a: any) => a.status === 'PRESENT').length;
          const attendanceLate = attRows.filter((a: any) => a.status === 'LATE').length;
          const attendanceAbsent = attRows.filter((a: any) => a.status === 'ABSENT').length;
          const attendanceExcused = attRows.filter((a: any) => a.status === 'EXCUSED').length;
          const realAttendanceRate = attendanceTotal > 0
            ? Math.round(((attendancePresent + attendanceLate) / attendanceTotal) * 100)
            : 100;
          const classSubjectsList: any[] = (csRes?.data || []).map((cs: any) => {
            const subjObj = Array.isArray(cs.subject) ? cs.subject[0] : cs.subject;
            const assignment = assignData.find((a: any) => a.subject_id === (subjObj?.id || cs.subject_id));
            const staffMember = assignment?.staff;
            return {
              ...cs,
              subject: subjObj,
              staff: staffMember ? (Array.isArray(staffMember) ? staffMember[0] : staffMember) : null
            };
          });

          let rawGrades: any[] = gradesPrimaryRes?.data || [];
          if (gradesPrimaryRes?.error) {
            const { data: fallbackGrades } = await supabase
              .from('grades')
              .select('*, subject:subjects(id, name)')
              .eq('student_id', studentData.id)
              .order('created_at', { ascending: false });
            rawGrades = (fallbackGrades || []).filter((g: any) =>
              g.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !g.academic_year_id)
            );
          }

          const evalsMap: Record<string, any> = {};
          const evalIds = Array.from(new Set(rawGrades.map((g: any) => g.course_evaluation_id).filter(Boolean)));
          if (evalIds.length > 0) {
            try {
              const { data: evalsData } = await supabase
                .from('course_evaluations')
                .select('id, name, total_marks')
                .in('id', evalIds);
              (evalsData || []).forEach((ev: any) => {
                evalsMap[ev.id] = ev;
              });
            } catch {}
          }

          const knownSubjectIds = new Set(
            classSubjectsList.map((cs: any) => cs.subject?.id || cs.subject_id).filter(Boolean)
          );
          assignData.forEach((a: any) => {
            const sObj = Array.isArray(a.subject) ? a.subject[0] : a.subject;
            const sId = a.subject_id || sObj?.id;
            if (sId && sObj && !knownSubjectIds.has(sId)) {
              knownSubjectIds.add(sId);
              const staffMember = a.staff;
              classSubjectsList.push({
                id: `assign-${sId}`,
                class_id: studentData.class_id,
                subject_id: sId,
                coefficient: 1,
                subject: sObj,
                staff: staffMember ? (Array.isArray(staffMember) ? staffMember[0] : staffMember) : null
              });
            }
          });
          rawGrades.forEach((g: any) => {
            const sObj = Array.isArray(g.subject) ? g.subject[0] : g.subject;
            const sId = g.subject_id || sObj?.id;
            if (sId && sObj && !knownSubjectIds.has(sId)) {
              knownSubjectIds.add(sId);
              const assignment = assignData.find((a: any) => a.subject_id === sId);
              const staffMember = assignment?.staff;
              classSubjectsList.push({
                id: `grade-subj-${sId}`,
                class_id: studentData.class_id,
                subject_id: sId,
                coefficient: 1,
                subject: sObj,
                staff: staffMember ? (Array.isArray(staffMember) ? staffMember[0] : staffMember) : null
              });
            }
          });
          setStudentCourses(classSubjectsList);

          const coefBySubjectId = new Map<string, number>();
          classSubjectsList.forEach((cs: any) => {
            const sId = cs.subject?.id || cs.subject_id;
            if (sId) coefBySubjectId.set(sId, Number(cs.coefficient) || 1);
          });
          const isMaxPointsSystem = classSubjectsList.some((cs: any) => Number(cs.coefficient) > 20);
          const maxRawScore = rawGrades.reduce((m: number, g: any) => Math.max(m, Number(g.score) || 0), 0);
          const defaultGradeScale = isMaxPointsSystem
            ? 10
            : (maxRawScore > 20 ? 100 : (rawGrades.length > 0 && maxRawScore <= 10 ? 10 : 20));

          const detailedGrades = rawGrades.map((g: any) => {
            const subjObj = Array.isArray(g.subject) ? g.subject[0] : g.subject;
            const ev = g.course_evaluation_id ? evalsMap[g.course_evaluation_id] : null;
            const coef = coefBySubjectId.get(g.subject_id) || 1;
            const maxScore = (isMaxPointsSystem && coef > 20)
              ? coef
              : (Number(ev?.total_marks) || Number(g.base) || defaultGradeScale);
            return {
              ...g,
              subject: subjObj,
              coefficient: coef,
              max_score: maxScore,
              evaluation_title: ev?.name || g.evaluation_title || (g.term ? `Évaluation · ${g.term}` : 'Évaluation périodique')
            };
          });
          setStudentRecentGrades(detailedGrades);

          const averageScale = isMaxPointsSystem ? 10 : defaultGradeScale;
          let avg = 0;
          if (detailedGrades.length > 0) {
            if (isMaxPointsSystem) {
              const totalScorePts = detailedGrades.reduce((acc: number, g: any) => acc + (Number(g.score) || 0), 0);
              const totalMaxPts = detailedGrades.reduce((acc: number, g: any) => acc + (Number(g.max_score) || 100), 0);
              avg = totalMaxPts > 0 ? (totalScorePts / totalMaxPts) * 10 : 0;
            } else {
              let weightedSum = 0;
              let totalCoef = 0;
              detailedGrades.forEach((g: any) => {
                const coef = Number(g.coefficient) || 1;
                const maxScore = Number(g.max_score) || averageScale;
                const score = Number(g.score) || 0;
                if (maxScore > 0) {
                  weightedSum += (score / maxScore) * averageScale * coef;
                  totalCoef += coef;
                }
              });
              avg = totalCoef > 0 ? weightedSum / totalCoef : 0;
            }
          }

          const planData = planRes?.data;
          const campaignFees = campaignFeesRes?.data || [];
          const activeCampaignFees = campaignFees.filter((f: any) => f.campaign && f.campaign.academic_year_id === activeYear.id);
          const campaignsExpected = activeCampaignFees.reduce((sum: number, fee: any) => {
            const reqAmt = fee.custom_amount !== null && fee.custom_amount !== undefined ? Number(fee.custom_amount) : Number(fee.campaign.amount || 0);
            return sum + reqAmt;
          }, 0);

          const allStudentPayments = paymentsStudentRes?.data || [];
          const validStudentPayments = allStudentPayments.filter((p: any) =>
            !p.payment_method?.toUpperCase().includes('EN ATTENTE') &&
            !p.payment_method?.toUpperCase().includes('REJETÉ') &&
            !isWalletDeposit(p)
          );
          const activePayments = validStudentPayments.filter((p: any) =>
            p.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id)
          );

          const isAdmissionPayment = (p: any) => {
            const feeType = (p.fee_type || '').toLowerCase();
            const nature = (p.nature || '').toLowerCase();
            const type = (p.type || '').toLowerCase();
            const desc = (p.description || '').toLowerCase();
            return (
              feeType.includes('inscri') || feeType.includes('admiss') || feeType.includes('reinscri') || feeType.includes('réinscri') ||
              nature.includes('inscri') || nature.includes('admiss') || nature.includes('reinscri') || nature.includes('réinscri') ||
              nature.includes('entree') || nature.includes('entrée') ||
              type.includes('inscri') || type.includes('admiss') || type.includes('reinscri') || type.includes('réinscri') ||
              type.includes('entree') || type.includes('entrée') ||
              desc.includes('inscri') || desc.includes('admiss') || desc.includes('reinscri') || desc.includes('réinscri')
            );
          };
          const isMiscPayment = (p: any) => {
            const feeType = (p.fee_type || '').toLowerCase();
            const nature = (p.nature || '').toLowerCase();
            const type = (p.type || '').toLowerCase();
            const desc = (p.description || '').toLowerCase();
            return (
              feeType.includes('divers') || feeType.includes('misc') ||
              nature.includes('divers') || nature.includes('misc') ||
              type.includes('divers') || type.includes('misc') ||
              desc.includes('divers') || desc.includes('misc')
            );
          };
          const isCampaignPayment = (p: any) => {
            const ft = String(p.fee_type || '').toUpperCase();
            const typeStr = String(p.type || '').toLowerCase();
            const natStr = String(p.nature || '').toLowerCase();
            if (ft === 'CREDIT_PORTEFEUILLE' || typeStr === 'credit_portefeuille' || natStr.includes('portefeuille')) return false;
            return Boolean(
              p.ad_hoc_campaign_id || p.fee_type === 'AD_HOC' || p.fee_type === 'CAMPAGNE' || p.fee_type === 'CAMPAIGN' ||
              p.campaign_id || p.campaign?.id ||
              natStr.includes('campagne') || natStr.includes('assurance') ||
              typeStr.includes('campagne') || typeStr.includes('assurance')
            );
          };

          const admissionPayments = activePayments.filter((p: any) => !isCampaignPayment(p) && isAdmissionPayment(p));
          const miscPayments = activePayments.filter((p: any) => !isCampaignPayment(p) && !isAdmissionPayment(p) && isMiscPayment(p));
          const tuitionPayments = activePayments.filter((p: any) => !isCampaignPayment(p) && !isAdmissionPayment(p) && !isMiscPayment(p));
          const campaignPayments = activePayments.filter((p: any) => isCampaignPayment(p));

          const hasPriorEnrollments = enrollmentsData.some((e: any) => e.academic_year_id !== activeYear.id);
          const plannedAdmHTG = !enrolledInTarget
            ? 0
            : hasPriorEnrollments
            ? Number(planData?.reenrollment_fee || (planData?.inscription_fee ? 0 : 3375))
            : Number(planData?.inscription_fee || 3375);
          const plannedAdmUSD = !enrolledInTarget
            ? 0
            : hasPriorEnrollments
            ? Number(planData?.reenrollment_fee_usd || 0)
            : Number(planData?.inscription_fee_usd || 0);

          const baseFeeHTG = !enrolledInTarget ? 0 : Number(planData?.tuition_fee || 85000);
          const baseFeeUSD = !enrolledInTarget ? 0 : Number(planData?.tuition_fee_usd || 0);
          const plannedTuitionHTG = !enrolledInTarget
            ? 0
            : (studentData.is_foreign && planData?.foreign_tuition_fee ? Number(planData.foreign_tuition_fee) : baseFeeHTG);
          const plannedTuitionUSD = baseFeeUSD;

          const plannedMiscHTG = (!enrolledInTarget || !planData?.is_misc_mandatory) ? 0 : Number(planData.misc_fee_htg || 0);
          const plannedMiscUSD = (!enrolledInTarget || !planData?.is_misc_mandatory) ? 0 : Number(planData.misc_fee_usd || 0);
          const targetStudentEnrollment = enrollmentsData.find((e: any) => e.academic_year_id === activeYear.id) || null;
          const studentDiscount = !enrolledInTarget
            ? 0
            : getStudentYearDiscount({
                student: studentData,
                enrollment: targetStudentEnrollment,
                yearScope,
                targetYearId: activeYear.id,
                schoolGlobalSettings: (school as any)?.global_settings,
              }).amount;

          const admBreakdown = computeFeeCategoryBalance(plannedAdmHTG, plannedAdmUSD, admissionPayments, currentExchangeRate);
          const tuitionBreakdown = computeFeeCategoryBalance(plannedTuitionHTG, plannedTuitionUSD, tuitionPayments, currentExchangeRate, studentDiscount);
          const miscBreakdown = computeFeeCategoryBalance(plannedMiscHTG, plannedMiscUSD, miscPayments, currentExchangeRate);

          let campTotalExpected = 0;
          let campPaid = 0;
          let campRemaining = 0;
          if (enrolledInTarget && activeCampaignFees.length > 0) {
            activeCampaignFees.forEach((fee: any) => {
              const reqAmt = fee.custom_amount !== null && fee.custom_amount !== undefined ? Number(fee.custom_amount) : Number(fee.campaign?.amount || 0);
              const curr = String(fee.currency || fee.campaign?.currency || 'HTG').toUpperCase();
              const pHTG = curr === 'USD' ? 0 : reqAmt;
              const pUSD = curr === 'USD' ? reqAmt : 0;
              const fId = fee.id || fee.campaign?.id || fee.campaign_id;
              const fName = (fee.name || fee.campaign?.name || '').toLowerCase();

              const cPayments = campaignPayments.filter((p: any) => {
                if (fId && (p.ad_hoc_campaign_id === fId || p.campaign_id === fId)) return true;
                if (p.campaign?.id && fId && p.campaign.id === fId) return true;
                const nat = (p.nature || p.label || p.type || p.description || '').toLowerCase();
                return fName && nat && (nat.includes(fName) || (fName.includes('assurance') && nat.includes('assurance')));
              });
              const cBreakdown = computeFeeCategoryBalance(pHTG, pUSD, cPayments, currentExchangeRate);
              campTotalExpected += cBreakdown.effectiveDueHTG;
              campPaid += cBreakdown.paidHTGEquiv;
              campRemaining += cBreakdown.remainingHTGEquiv;
            });
          } else if (enrolledInTarget && campaignsExpected > 0) {
            campTotalExpected = campaignsExpected;
            const cBreakdown = computeFeeCategoryBalance(campaignsExpected, 0, campaignPayments, currentExchangeRate);
            campPaid = cBreakdown.paidHTGEquiv;
            campRemaining = cBreakdown.remainingHTGEquiv;
          } else if (campaignPayments.length > 0) {
            const cBreakdown = computeFeeCategoryBalance(0, 0, campaignPayments, currentExchangeRate);
            campPaid = cBreakdown.paidHTGEquiv;
          }

          const totalPaid = admBreakdown.paidHTGEquiv + tuitionBreakdown.paidHTGEquiv + miscBreakdown.paidHTGEquiv + campPaid;
          const totalExpected = enrolledInTarget
            ? (admBreakdown.effectiveDueHTG + tuitionBreakdown.effectiveDueHTG + miscBreakdown.effectiveDueHTG + campTotalExpected)
            : 0;
          const globalDebt = enrolledInTarget
            ? (admBreakdown.remainingHTGEquiv + tuitionBreakdown.remainingHTGEquiv + miscBreakdown.remainingHTGEquiv + campRemaining)
            : 0;
          const effectiveGlobalDebt = (isTargetActiveSession && enrolledInTarget && auditResult !== null)
            ? auditResult.totalArrears
            : globalDebt;
          const prevArrears = (!isTargetActiveSession && auditResult?.totalArrears) ? auditResult.totalArrears : 0;
          setPreviousSessionArrears(prevArrears);

          const walletCredits = allStudentPayments.filter((p: any) => isPaymentCompleted(p) && isWalletDeposit(p));
          const walletDebits = allStudentPayments.filter((p: any) => isPaymentCompleted(p) && (
            p.payment_method === 'Portefeuille' ||
            (p.payment_method && String(p.payment_method).toLowerCase().includes('portefeuille')) ||
            (p.method && String(p.method).toLowerCase().includes('portefeuille'))
          ));
          const totalCredits = walletCredits.reduce((s: number, p: any) => s + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
          const totalDebits = walletDebits.reduce((s: number, p: any) => s + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
          const certifiedWalletHTG = (walletCredits.length > 0 || walletDebits.length > 0)
            ? Math.max(0, totalCredits - totalDebits)
            : Number(studentData.wallet_balance_htg || 0);

          const computedClassName = enrolledInTarget
            ? (studentData.class?.name || 'Non assignée')
            : (isTargetFutureSession ? 'Réinscription en attente' : 'Non inscrit(e)');

          const computedStudentStatsFast = {
            className: computedClassName,
            attendanceRate: realAttendanceRate,
            attendanceTotal,
            attendancePresent,
            attendanceAbsent,
            attendanceLate,
            attendanceExcused,
            averageGrade: Number(avg.toFixed(2)),
            averageScale,
            paymentsStatus: effectiveGlobalDebt > 0 ? ('En retard' as const) : ('À jour' as const),
            globalDebt: effectiveGlobalDebt,
            totalPaid,
            totalDue: totalExpected,
            admissionExpected: admBreakdown.effectiveDueHTG,
            admissionPaid: admBreakdown.paidHTGEquiv,
            admissionBalance: admBreakdown.remainingHTGEquiv,
            tuitionExpected: tuitionBreakdown.effectiveDueHTG,
            tuitionPaid: tuitionBreakdown.paidHTGEquiv,
            tuitionBalance: tuitionBreakdown.remainingHTGEquiv,
            miscExpected: miscBreakdown.effectiveDueHTG,
            miscPaid: miscBreakdown.paidHTGEquiv,
            miscBalance: miscBreakdown.remainingHTGEquiv,
            campaignsExpected: campTotalExpected,
            campaignsPaid: campPaid,
            campaignsBalance: campRemaining,
            discountAmount: studentDiscount,
            hasCampaigns: activeCampaignFees.length > 0 || campTotalExpected > 0,
            wallet_balance_htg: certifiedWalletHTG,
            wallet_balance_usd: Number(studentData.wallet_balance_usd || 0)
          };
          if (reqSeq !== fetchSeqRef.current) return;
          setStudentStats(computedStudentStatsFast);

          const nowTs = Date.now();
          const studentPayload = {
            academicYears: allYears || undefined,
            activeYearId: activeYear.id,
            activeYearLabel: activeYear.label,
            studentStats: computedStudentStatsFast,
            currentStudent: studentData,
            studentCourses: classSubjectsList,
            studentRecentGrades: detailedGrades,
            studentSchedule: scheduleBlocks,
            studentHomeworks: rawHomeworks,
            isEnrolledInSelectedSession: enrolledInTarget,
            previousSessionArrears: prevArrears,
            studentEnrolledYearIds: enrolledYearIds,
            timestamp: nowTs
          };
          try {
            const serialized = JSON.stringify(studentPayload);
            const exactYearKey = `${cachePrefix}_${user.school_id}_${activeYear.id}_${currentCampusId || 'all'}_${user.role}${cacheUserSuffix}`;
            localStorage.setItem(exactYearKey, serialized);
            if (!selectedYearId || selectedYearId === activeYear.id) {
              localStorage.setItem(cacheKey, serialized);
              sessionStorage.setItem(legacyCacheKey, serialized);
            }
            if (isTargetActiveSession) {
              localStorage.setItem(defaultCacheKey, serialized);
            }
          } catch {}

          setCacheMeta({ isStale: false, updatedAt: nowTs });
        }

        if (reqSeq !== fetchSeqRef.current) return;
        setError(null);
        return;
      }

      // Étape 2 : Lancement PARALLÈLE des requêtes de données massives (strictement isolées par année académique)
      let studentsQuery = supabase.from('students').select('id, reference_number, first_name, last_name, gender, status, class_id, campus_id, discount_amount, discount_label, created_at').eq('school_id', user.school_id);
      let paymentsQuery = supabase.from('payments').select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)').eq('school_id', user.school_id);
      paymentsQuery = yearScope.allowUntaggedLegacy
        ? paymentsQuery.or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
        : paymentsQuery.eq('academic_year_id', activeYear.id);

      let staffQuery = supabase.from('staff').select('id, first_name, last_name, status, role, campus_id, amount, pay_type, contract_type, weekly_hours, created_at').eq('school_id', user.school_id);

      let expensesQuery = supabase.from('expenses').select('id, amount, amount_htg_equivalent, currency, academic_year_id, campus_id').eq('school_id', user.school_id);
      expensesQuery = yearScope.allowUntaggedLegacy
        ? expensesQuery.or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
        : expensesQuery.eq('academic_year_id', activeYear.id);

      let classesQuery = supabase.from('classes').select('id, name').eq('school_id', user.school_id);

      let assignmentsQuery = supabase.from('staff_assignments').select('id, staff_id, duration_hours, hourly_rate, academic_year_id').eq('school_id', user.school_id);

      let suppliesQuery = supabase.from('school_supplies').select('*, payments:supply_payments(amount, amount_htg_equivalent, currency, payment_date)').eq('school_id', user.school_id);
      suppliesQuery = yearScope.allowUntaggedLegacy
        ? suppliesQuery.or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
        : suppliesQuery.eq('academic_year_id', activeYear.id);

      let plansQuery = supabase.from('fee_plans').select('*').eq('school_id', user.school_id);
      plansQuery = yearScope.allowUntaggedLegacy
        ? plansQuery.or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
        : plansQuery.eq('academic_year_id', activeYear.id);

      let enrollmentsQuery = supabase.from('enrollments').select('student_id, academic_year_id, class_id, status, tuition_discount, created_at').eq('school_id', user.school_id);
      let catalogQuery = supabase.from('supply_catalog').select('id, name, stock_quantity, low_stock_threshold, sell_price, cost_price').eq('school_id', user.school_id);
      
      const isMultiCampus = Boolean(campuses && campuses.length > 1);
      const activeCampusId = isMultiCampus ? resolveEffectiveCampusId(user, currentCampusId, campuses) : null;
      const includeUntaggedCampus = shouldIncludeUntaggedCampusRows(activeCampusId, campuses);
      if (activeCampusId && isValidUuid(activeCampusId)) {
        studentsQuery = studentsQuery.eq('campus_id', activeCampusId);
        paymentsQuery = paymentsQuery.eq('campus_id', activeCampusId);
        staffQuery = includeUntaggedCampus
          ? staffQuery.or(`campus_id.eq.${activeCampusId},campus_id.is.null`)
          : staffQuery.eq('campus_id', activeCampusId);
        expensesQuery = includeUntaggedCampus
          ? expensesQuery.or(`campus_id.eq.${activeCampusId},campus_id.is.null`)
          : expensesQuery.eq('campus_id', activeCampusId);
        classesQuery = classesQuery.eq('campus_id', activeCampusId);
        suppliesQuery = suppliesQuery.eq('campus_id', activeCampusId);
      }

      const canCheckPayrollMeta = [
        UserRole.SUPER_ADMIN,
        UserRole.SCHOOL_ADMIN,
        UserRole.DIRECTOR,
        UserRole.ACCOUNTANT,
      ].includes(user.role) || Boolean(user.is_super_admin);

      const checkOtherSessions = canCheckPayrollMeta && (allYears?.length || 0) > 1;
      const checkCrossYearRecent = (canCheckPayrollMeta || user.role === UserRole.SECRETARY) && (allYears?.length || 0) > 1;
      const recentWindowIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

      let recentOtherPaymentsQuery = checkCrossYearRecent
        ? supabase
            .from('payments')
            .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
            .eq('school_id', user.school_id)
            .gte('created_at', recentWindowIso)
        : null;
      if (recentOtherPaymentsQuery && activeCampusId && isValidUuid(activeCampusId)) {
        recentOtherPaymentsQuery = recentOtherPaymentsQuery.eq('campus_id', activeCampusId);
      }

      let recentOtherSuppliesQuery = checkCrossYearRecent
        ? supabase
            .from('school_supplies')
            .select('*, payments:supply_payments(amount, amount_htg_equivalent, currency)')
            .eq('school_id', user.school_id)
            .gte('created_at', recentWindowIso)
        : null;
      if (recentOtherSuppliesQuery && activeCampusId && isValidUuid(activeCampusId)) {
        recentOtherSuppliesQuery = recentOtherSuppliesQuery.eq('campus_id', activeCampusId);
      }

      let [studentsRes, plansRes, paymentsRes, suppliesRes, staffRes, expensesRes, classesRes, enrollmentsRes, rateRes, assignmentsRes, catalogRes, renewalState, targetSlipsRes, recentOtherPaymentsRes, recentOtherSuppliesRes] = await withTimeout(
        Promise.all([
          studentsQuery,
          plansQuery,
          paymentsQuery,
          suppliesQuery,
          staffQuery,
          expensesQuery,
          classesQuery,
          enrollmentsQuery,
          supabase.from('exchange_rates').select('*').eq('school_id', user.school_id).order('effective_date', { ascending: false }).limit(1),
          assignmentsQuery,
          catalogQuery,
          canCheckPayrollMeta
            ? fetchStaffYearRenewalState(user.school_id, activeYear.id, (school as any)?.global_settings)
            : Promise.resolve({ renewedStaffIds: new Set<string>(), nonRenewedStaffIds: new Set<string>() }),
          canCheckPayrollMeta
            ? supabase.from('payroll_slips').select('staff_id').eq('school_id', user.school_id).eq('academic_year_id', activeYear.id)
            : Promise.resolve({ data: [], error: null } as any),
          recentOtherPaymentsQuery
            ? recentOtherPaymentsQuery.then((r: any) => r, () => ({ data: [], error: null }))
            : Promise.resolve({ data: [], error: null } as any),
          recentOtherSuppliesQuery
            ? recentOtherSuppliesQuery.then((r: any) => r, () => ({ data: [], error: null }))
            : Promise.resolve({ data: [], error: null } as any)
        ]),
        12000,
        'Délai dépassé lors de la synchronisation des indicateurs du tableau de bord.'
      );

      if (reqSeq !== fetchSeqRef.current) return;

      // Detect low stock or out-of-stock items in supply catalog
      const catalogItems = catalogRes.data || [];
      const criticalLowStock = catalogItems.filter((item: any) => {
        const qty = Number(item.stock_quantity ?? 0);
        const threshold = Number(item.low_stock_threshold ?? 5);
        return qty <= threshold;
      });
      setLowStockItems(criticalLowStock);
      
      let fetchedPayments = paymentsRes.data || [];
      if (paymentsRes.error) {
        console.warn("Moteur de secours pour les paiements du tableau de bord:", paymentsRes.error);
        try {
          const fallbackPayments = await withTimeout(
            supabase.from('payments').select('*').eq('school_id', user.school_id),
            8000,
            'Fallback paiements'
          );
          if (fallbackPayments.data) {
            fetchedPayments = fallbackPayments.data.filter(p =>
              p.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id)
            );
          }
        } catch {}
      }

      let fetchedPlans = plansRes.data || [];
      if (plansRes.error) {
        console.warn("Moteur de secours pour les plans de frais du tableau de bord:", plansRes.error);
        try {
          const fallbackPlans = await withTimeout(
            supabase.from('fee_plans').select('*').eq('school_id', user.school_id),
            8000,
            'Fallback plans de frais'
          );
          if (fallbackPlans.data && fallbackPlans.data.length > 0) {
            fetchedPlans = fallbackPlans.data.filter(p =>
              p.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id)
            );
          }
        } catch {}
      }

      const currentExchangeRate = rateRes.data?.[0]?.rate_usd_to_htg || rateRes.data?.[0]?.rate || 132.50;

      // Group enrollments by student to identify returning students
      const studentEnrollments = new Map<string, string[]>();
      enrollmentsRes.data?.forEach(e => {
        const list = studentEnrollments.get(e.student_id) || [];
        list.push(e.academic_year_id);
        studentEnrollments.set(e.student_id, list);
      });

      let preInscriptionsCount = 0;
      const futureYear = allYears?.find(y => y.status === 'FUTURE' && y.id !== activeYear.id);
      if (futureYear && enrollmentsRes.data && studentsRes.data) {
        const campusStudentIds = new Set(studentsRes.data.map(s => s.id));
        const futureEnrollments = enrollmentsRes.data.filter(e => e.academic_year_id === futureYear.id && campusStudentIds.has(e.student_id));
        preInscriptionsCount = futureEnrollments.length;
      }

      // Étape 3 : Calculs optimisés (Utilisation de Map pour O(1) lookup)
      // Prioriser les barèmes explicitement rattachés à l'année active sur les anciens barèmes non tagués
      const plansMap = new Map();
      const sortedPlans = [...fetchedPlans].sort((a, b) => {
        const aExact = a.academic_year_id === activeYear.id ? 1 : 0;
        const bExact = b.academic_year_id === activeYear.id ? 1 : 0;
        return aExact - bExact;
      });
      sortedPlans.forEach(p => plansMap.set(p.class_id, p));
      const hasMiscFeeInActivePlans = Array.from(plansMap.values()).some(
        (p: any) =>
          Number(p?.misc_fee_htg || 0) > 0 ||
          Number(p?.misc_fee_usd || 0) > 0 ||
          Boolean(p?.is_misc_mandatory)
      );

      const chronologicalYears = sortAcademicYearsChronologically(allYears || []);
      const activeYearChronoIdx = chronologicalYears.findIndex((y: any) => y.id === activeYear.id);
      const priorYearIds = new Set<string>(
        (activeYearChronoIdx > 0 ? chronologicalYears.slice(0, activeYearChronoIdx) : [])
          .map((y: any) => y.id)
          .filter(Boolean)
      );
      const cancelledEnrollmentStatuses = new Set(['ANNULE', 'ANNULÉ', 'CANCELLED']);

      // Filter enrollments strictly for target year; only fall back to raw students table in legacy single-year schools with zero enrollments
      const activeYearEnrollments = enrollmentsRes.data?.filter(
        e => e.academic_year_id === activeYear.id && !cancelledEnrollmentStatuses.has(String(e.status || '').toUpperCase())
      ) || [];
      const hasAnyEnrollmentsInSchool = (enrollmentsRes.data?.length || 0) > 0;
      const useStrictEnrollments = !yearScope.isInitialOrSoleYear || hasAnyEnrollmentsInSchool;

      const studentActiveClassMap = new Map();
      const studentActiveEnrollmentMap = new Map<string, any>();
      activeYearEnrollments.forEach(e => {
        if (e.class_id) studentActiveClassMap.set(e.student_id, e.class_id);
        if (e.student_id) studentActiveEnrollmentMap.set(e.student_id, e);
      });
      
      const activeStudentIds = new Set(activeYearEnrollments.map(e => e.student_id));
      const activeStudents = (useStrictEnrollments
        ? studentsRes.data?.filter(s => activeStudentIds.has(s.id))
        : studentsRes.data?.filter(s => s.status === 'Actif' || s.status === 'ACTIVE' || !s.status)) || [];

      // Count students awaiting admission validation (scoped to active year enrollments or new unscoped candidates)
      const pendingStatuses = new Set(['PENDING_VALIDATION', 'En attente', 'EN_ATTENTE', 'PENDING', 'En Attente', 'En attente validation']);
      const pendingValidationCount = useStrictEnrollments
        ? activeStudents.filter((s: any) => pendingStatuses.has(s.status)).length +
          activeYearEnrollments.filter((e: any) => pendingStatuses.has(e.status) && !activeStudents.some(s => s.id === e.student_id)).length
        : (studentsRes.data || []).filter((s: any) => pendingStatuses.has(s.status)).length;

      let totalExpected = 0;
      let totalExpectedHTG = 0;
      let totalExpectedUSD = 0;
      activeStudents.forEach(s => {
        const studentClassId = studentActiveClassMap.get(s.id) || s.class_id;
        const plan = plansMap.get(studentClassId);
        if (plan) {
          // Check if student is returning (has enrollments in strictly earlier years, excluding future pre-enrollments)
          const enrollments = studentEnrollments.get(s.id) || [];
          const isReturning = priorYearIds.size > 0
            ? enrollments.some(yearId => priorYearIds.has(yearId))
            : enrollments.some(yearId => yearId !== activeYear.id && yearId !== futureYear?.id);
          
          const inscriptionHTG = Number(plan.inscription_fee || 0);
          const inscriptionUSD_raw = Number(plan.inscription_fee_usd || 0);
          const inscriptionUSD = inscriptionUSD_raw * currentExchangeRate;
          
          const reenrollmentHTG = Number(plan.reenrollment_fee || 0);
          const reenrollmentUSD_raw = Number(plan.reenrollment_fee_usd || 0);
          const reenrollmentUSD = reenrollmentUSD_raw * currentExchangeRate;
          
          const tuitionHTG = Number(plan.tuition_fee || 0);
          const tuitionUSD_raw = Number(plan.tuition_fee_usd || 0);
          const tuitionUSD = tuitionUSD_raw * currentExchangeRate;

          const applicableFeeHTG = isReturning ? reenrollmentHTG : inscriptionHTG;
          const applicableFeeUSD_raw = isReturning ? reenrollmentUSD_raw : inscriptionUSD_raw;
          const applicableFeeUSD = isReturning ? reenrollmentUSD : inscriptionUSD;
          
          const baseAmount = applicableFeeHTG + applicableFeeUSD + tuitionHTG + tuitionUSD;
          const baseHTG = applicableFeeHTG + tuitionHTG;
          const baseUSD_raw = applicableFeeUSD_raw + tuitionUSD_raw;
          
          const miscHTG = plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
          const miscUSD_raw = plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;
          const miscUSD = miscUSD_raw * currentExchangeRate;
          const miscAmount = miscHTG + miscUSD;
          
          const expectedGross = baseAmount + miscAmount;
          const expectedGrossHTG = baseHTG + miscHTG;
          const expectedGrossUSD = baseUSD_raw + miscUSD_raw;
          
          const resolvedDiscount = getStudentYearDiscount({
            student: s,
            enrollment: studentActiveEnrollmentMap.get(s.id) || null,
            yearScope,
            targetYearId: activeYear.id,
            schoolGlobalSettings: (school as any)?.global_settings,
          });
          const discount = resolvedDiscount.amount;
          const discountLabel = (resolvedDiscount.label || '').toLowerCase();
          
          let studentReductionsHTG = 0;
          let studentReductionsUSD = 0;

          if (discount > 0) {
            const isExplicitComplete = Boolean(
              discountLabel && (
                discountLabel.includes('complète') ||
                discountLabel.includes('complete') ||
                discountLabel.includes('sociale') ||
                discountLabel.includes('frais divers') ||
                discountLabel.includes('intégrale') ||
                discountLabel.includes('totale') ||
                (discountLabel.includes('excellence') && !discountLabel.includes('pure'))
              )
            );

            const matchPct = discountLabel.match(/(\d+)\s*%/);
            let pct: number | null = null;
            if (matchPct) {
              pct = parseFloat(matchPct[1]);
            } else if (isExplicitComplete || discountLabel.includes('excellence')) {
              pct = 100;
            } else if (discountLabel.includes('demi') || discountLabel.includes('collaborateur')) {
              pct = 50;
            }

            // Détection d'une couverture intégrale : libellé explicite, 100%, ou montant couvrant scolarité + frais annexes (hors inscription)
            const isCompleteScholarship = isExplicitComplete || 
              pct === 100 || 
              (expectedGross > 0 && Math.abs(discount - (tuitionHTG + tuitionUSD + miscAmount)) <= (15 * (currentExchangeRate || 1))) ||
              (expectedGrossHTG > 0 && baseUSD_raw + miscUSD_raw === 0 && discount >= (tuitionHTG + miscHTG));

            // Règle d'or Économat : L'inscription/réinscription est obligatoire pour valider l'admission
            // La bourse s'applique sur la scolarité et les frais annexes, jamais sur l'inscription
            const eligibleHTG = isCompleteScholarship ? (tuitionHTG + miscHTG) : tuitionHTG;
            const eligibleUSD_raw = isCompleteScholarship ? (tuitionUSD_raw + miscUSD_raw) : tuitionUSD_raw;

            if (isCompleteScholarship) {
              // Prise en charge intégrale : annulation totale dans les devises respectives (0 HTG et 0 USD dû)
              studentReductionsHTG = eligibleHTG;
              studentReductionsUSD = eligibleUSD_raw;
            } else if (pct !== null && pct > 0) {
              const ratio = Math.min(100, Math.max(0, pct)) / 100;
              studentReductionsHTG = eligibleHTG * ratio;
              studentReductionsUSD = eligibleUSD_raw * ratio;
            } else {
              // Allocation forfaitaire en Gourdes : on impute d'abord sur la part HTG éligible
              studentReductionsHTG = Math.min(eligibleHTG, discount);
              const overflowHTG = Math.max(0, discount - studentReductionsHTG);
              // Le reliquat de réduction en HTG s'impute sur la part USD au taux de change
              if (overflowHTG > 0 && currentExchangeRate > 0 && eligibleUSD_raw > 0) {
                studentReductionsUSD = Math.min(eligibleUSD_raw, overflowHTG / currentExchangeRate);
              }
            }

            // Sécurité de cohérence avec l'allocation enregistrée en base pour les cas 100% HTG
            if (baseUSD_raw + miscUSD_raw === 0 && discount > 0 && studentReductionsHTG < discount && discount <= eligibleHTG) {
              studentReductionsHTG = discount;
            }
          }

          const studentReductTotalHTG = studentReductionsHTG + (studentReductionsUSD * currentExchangeRate);
          let finalHTG = Math.max(0, expectedGrossHTG - studentReductionsHTG);
          let finalUSD = Math.max(0, expectedGrossUSD - studentReductionsUSD);
          
          totalExpected += Math.max(0, expectedGross - studentReductTotalHTG);
          totalExpectedHTG += finalHTG;
          totalExpectedUSD += finalUSD;
        }
      });

      const validPayments = fetchedPayments.filter((p) => {
        if (!isPaymentCompleted(p) || isWalletDeposit(p)) return false;
        const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
        if (pCamp?.academic_year_id && pCamp.academic_year_id !== activeYear.id) return false;
        return true;
      });

      const validSupplies = suppliesRes.data?.filter(s => 
        s.status !== 'ANNULE' && 
        !s.payment_method?.includes('EN ATTENTE') && 
        !s.payment_method?.includes('REJETÉ') &&
        s.moncash_status !== 'PENDING'
      ) || [];

      let computedOtherSessionNotice: OtherSessionNotice | null = null;
      if (checkOtherSessions && activeYear) {
        const otherPayments = (recentOtherPaymentsRes?.data || []).filter((p: any) => {
          if (!isPaymentCompleted(p) || isWalletDeposit(p)) return false;
          const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
          const effYr = pCamp?.academic_year_id || p.academic_year_id || null;
          const inActive = effYr === activeYear.id || (yearScope.allowUntaggedLegacy && !effYr);
          return !inActive;
        });
        const otherSupplies = (recentOtherSuppliesRes?.data || []).filter((s: any) => {
          if (s.status === 'ANNULE' || s.payment_method?.includes('EN ATTENTE') || s.payment_method?.includes('REJETÉ') || s.moncash_status === 'PENDING') return false;
          const inActive = s.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !s.academic_year_id);
          return !inActive;
        });

        computedOtherSessionNotice = buildOtherSessionNotice({
          otherPayments,
          otherSupplies,
          activeYear,
          allYears: allYears || [],
          earliestYearId: yearScope.earliestYearId,
          students: studentsRes.data || [],
          enrollments: enrollmentsRes.data || [],
          exchangeRate: currentExchangeRate,
          tuitionLabel: terminology.tuition,
          studentFallbackLabel: terminology.student,
          formatFullName: (lastName, firstName) => formatStudentName(lastName, firstName).fullName
        });
      }
      if (reqSeq !== fetchSeqRef.current) return;
      setOtherSessionNotice(computedOtherSessionNotice);

      const collectedTuitionHTG = validPayments.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
      const collectedTuitionUSD = validPayments.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);
      
      // Group valid payments by student_id to run student-level breakdown
      const paymentsByStudent = new Map<string, any[]>();
      validPayments.forEach(p => {
        if (!p.student_id) return;
        const list = paymentsByStudent.get(p.student_id) || [];
        list.push(p);
        paymentsByStudent.set(p.student_id, list);
      });

      let collectedInscription = 0;
      let collectedInscriptionHTG = 0;
      let collectedInscriptionUSD = 0;
      let collectedScolarite = 0;
      let collectedScolariteHTG = 0;
      let collectedScolariteUSD = 0;
      let collectedDivers = 0;
      let collectedDiversHTG = 0;
      let collectedDiversUSD = 0;
      let collectedCampaigns = 0;
      let collectedCampaignsHTG = 0;
      let collectedCampaignsUSD = 0;
      let collectedSupplyPaymentsHTGTotal = 0;
      let collectedSupplyPaymentsHTGRaw = 0;
      let collectedSupplyPaymentsUSD = 0;
      const campaignNamesSet = new Set<string>();

      const classNamesById = new Map<string, string>(
        (classesRes.data || []).map((c: any) => [c.id, c.name || terminology.option || 'Classe'])
      );
      const studentsByIdForBreakdown = new Map<string, any>(
        (studentsRes.data || []).map((s: any) => [s.id, s])
      );
      const revenueBuckets: { inscription: any[]; scolarite: any[]; campaigns: any[]; divers: any[]; supplies: any[] } = {
        inscription: [],
        scolarite: [],
        campaigns: [],
        divers: [],
        supplies: [],
      };
      const unknownStudentLabel = `${terminology.student || 'Élève'} inconnu(e)`;

      // Map and sum valid payments directly based on their declared natures & types
      validPayments.forEach(p => {
        const pCurrency = p.currency || 'HTG';
        const rawAmt = Number(p.amount || 0);
        let amt = Number(p.amount_htg_equivalent);
        if (!amt || isNaN(amt)) {
          amt = rawAmt;
          if (pCurrency === 'USD') {
            amt = amt * currentExchangeRate;
          }
        }
        
        const campaignObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
        const rawFeeType = String(p.fee_type || '').toUpperCase();
        const rawNatureLower = String(p.nature || p.type || '').toLowerCase();

        const isCampaign = Boolean(
          p.ad_hoc_campaign_id ||
          campaignObj?.name ||
          rawFeeType === 'AD_HOC' ||
          rawFeeType === 'CAMPAGNE' ||
          rawFeeType === 'CAMPAIGN' ||
          rawNatureLower.includes('campagne')
        );

        const isInscription = !isCampaign && (
          rawFeeType === 'INSCRIPTION' ||
          p.nature === 'INSCRIPTION' ||
          p.nature === 'Inscription' ||
          rawNatureLower.includes('inscription') ||
          p.nature === "Frais d'inscription"
        );

        const isPaymentSupply = !isCampaign && !isInscription && (
          rawFeeType === 'FOURNITURES' ||
          rawNatureLower.includes('fourniture')
        );
                              
        const isDivers = !isCampaign && !isInscription && !isPaymentSupply && (
          rawFeeType === 'DIVERS' ||
          p.nature === 'DIVERS' ||
          p.nature === 'Divers' ||
          rawNatureLower.includes('divers') ||
          p.nature === 'Frais Divers'
        );

        const campaignDisplayName = campaignObj?.name
          ? String(campaignObj.name).trim()
          : (p.nature && rawNatureLower.includes('campagne')
              ? String(p.nature).replace(/^campagne\s*:\s*/i, '').trim()
              : '');

        if (isCampaign && campaignDisplayName) {
          campaignNamesSet.add(campaignDisplayName);
        }

        const st = p.student_id ? studentsByIdForBreakdown.get(p.student_id) : null;
        const resolvedClassId = (p.student_id && studentActiveClassMap.get(p.student_id)) || st?.class_id || p.class_id || null;
        const classPlan = resolvedClassId ? plansMap.get(resolvedClassId) : null;
        const planHasMiscFee = Boolean(
          classPlan && (Number(classPlan.misc_fee_htg || 0) > 0 || Number(classPlan.misc_fee_usd || 0) > 0)
        );
        const resolvedNature = isCampaign
          ? (campaignDisplayName ? `Campagne : ${campaignDisplayName}` : 'Frais de Campagne')
          : (p.nature || p.type || p.fee_type || 'Paiement');

        const isOrphanCampaign = Boolean(
          isCampaign && (
            !p.ad_hoc_campaign_id ||
            !campaignObj?.id ||
            (campaignObj.academic_year_id && campaignObj.academic_year_id !== activeYear.id)
          )
        );
        const detailItem = {
          id: p.id,
          ref: p.id ? `RCP-${String(p.id).slice(0, 8).toUpperCase()}` : '',
          studentId: p.student_id || null,
          studentName: st ? formatStudentName(st.last_name, st.first_name).fullName : unknownStudentLabel,
          referenceNumber: st?.reference_number || '',
          className: (resolvedClassId && classNamesById.get(resolvedClassId)) || 'Non assignée',
          nature: resolvedNature,
          feeType: isCampaign ? 'CAMPAGNE' : isPaymentSupply ? 'FOURNITURES' : (p.fee_type || ''),
          isCampaign,
          isOrphanCampaign,
          isSupply: isPaymentSupply,
          isOutOfPlan: Boolean(isDivers && !planHasMiscFee),
          amountHTG: amt,
          rawAmount: rawAmt,
          currency: pCurrency,
          paymentMethod: p.payment_method || 'Cash',
          createdAt: p.created_at || null,
        };

        if (isCampaign) {
          collectedCampaigns += amt;
          if (pCurrency === 'HTG') collectedCampaignsHTG += rawAmt;
          if (pCurrency === 'USD') collectedCampaignsUSD += rawAmt;
          revenueBuckets.campaigns.push(detailItem);
        } else if (isInscription) {
          collectedInscription += amt;
          if (pCurrency === 'HTG') collectedInscriptionHTG += rawAmt;
          if (pCurrency === 'USD') collectedInscriptionUSD += rawAmt;
          revenueBuckets.inscription.push(detailItem);
        } else if (isPaymentSupply) {
          collectedSupplyPaymentsHTGTotal += amt;
          if (pCurrency === 'HTG') collectedSupplyPaymentsHTGRaw += rawAmt;
          if (pCurrency === 'USD') collectedSupplyPaymentsUSD += rawAmt;
          revenueBuckets.supplies.push(detailItem);
        } else if (isDivers) {
          collectedDivers += amt;
          if (pCurrency === 'HTG') collectedDiversHTG += rawAmt;
          if (pCurrency === 'USD') collectedDiversUSD += rawAmt;
          revenueBuckets.divers.push(detailItem);
        } else {
          collectedScolarite += amt;
          if (pCurrency === 'HTG') collectedScolariteHTG += rawAmt;
          if (pCurrency === 'USD') collectedScolariteUSD += rawAmt;
          revenueBuckets.scolarite.push(detailItem);
        }
      });
      
      const collectedSupplies = collectedSupplyPaymentsHTGTotal + validSupplies.reduce((acc, s: any) => {
        if (s.payments && s.payments.length > 0) {
          return acc + (s.payments.reduce((pSum: number, p: any) => pSum + Number(p.amount_htg_equivalent || p.amount || 0), 0) || 0);
        }
        let amt = Number(s.amount_htg_equivalent || s.total_amount || 0);
        if (!s.amount_htg_equivalent && s.currency === 'USD') amt *= currentExchangeRate;
        return acc + amt;
      }, 0);
      const collectedSuppliesHTG = collectedSupplyPaymentsHTGRaw + validSupplies.reduce((acc, s: any) => {
        if (s.payments && s.payments.length > 0) {
          return acc + (s.payments.filter((p: any) => !p.currency || p.currency === 'HTG').reduce((pSum: number, p: any) => pSum + Number(p.amount || 0), 0) || 0);
        }
        return acc + (!s.currency || s.currency === 'HTG' ? Number(s.total_amount || 0) : 0);
      }, 0);
      const collectedSuppliesUSD = collectedSupplyPaymentsUSD + validSupplies.reduce((acc, s: any) => {
        if (s.payments && s.payments.length > 0) {
          return acc + (s.payments.filter((p: any) => p.currency === 'USD').reduce((pSum: number, p: any) => pSum + Number(p.amount || 0), 0) || 0);
        }
        return acc + (s.currency === 'USD' ? Number(s.total_amount || 0) : 0);
      }, 0);

      validSupplies.forEach((s: any) => {
        const st = s.student_id ? studentsByIdForBreakdown.get(s.student_id) : null;
        const resolvedClassId = (s.student_id && studentActiveClassMap.get(s.student_id)) || st?.class_id || null;
        const amt = s.payments && s.payments.length > 0
          ? s.payments.reduce((pSum: number, p: any) => pSum + Number(p.amount_htg_equivalent || p.amount || 0), 0)
          : (Number(s.amount_htg_equivalent || s.total_amount || 0) * (!s.amount_htg_equivalent && s.currency === 'USD' ? currentExchangeRate : 1));
        revenueBuckets.supplies.push({
          id: s.id,
          ref: s.transaction_id ? `SUP-${String(s.transaction_id).slice(0, 8).toUpperCase()}` : `SUP-${String(s.id).slice(0, 8).toUpperCase()}`,
          studentId: s.student_id || null,
          studentName: st ? formatStudentName(st.last_name, st.first_name).fullName : unknownStudentLabel,
          referenceNumber: st?.reference_number || '',
          className: (resolvedClassId && classNamesById.get(resolvedClassId)) || 'Non assignée',
          nature: s.item_name || 'Fournitures (Économat)',
          feeType: 'FOURNITURES',
          isCampaign: false,
          isSupply: true,
          isOutOfPlan: false,
          amountHTG: amt,
          rawAmount: Number(s.total_amount || amt),
          currency: s.currency || 'HTG',
          paymentMethod: s.payment_method || 'Cash',
          createdAt: s.created_at || null,
        });
      });

      const sortByRecent = (a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      revenueBuckets.inscription.sort(sortByRecent);
      revenueBuckets.scolarite.sort(sortByRecent);
      revenueBuckets.campaigns.sort(sortByRecent);
      revenueBuckets.divers.sort(sortByRecent);
      revenueBuckets.supplies.sort(sortByRecent);
      setRevenueBreakdown(revenueBuckets);
      
      const collectedTuition = validPayments.reduce((acc, p) => {
         let amt = Number(p.amount_htg_equivalent);
         if (!amt || isNaN(amt)) {
           amt = Number(p.amount || 0);
           if (p.currency === 'USD') amt *= currentExchangeRate;
         }
         return acc + amt;
      }, 0);

      const totalCollected = collectedTuition + collectedSupplies - collectedSupplyPaymentsHTGTotal;
      const collectedHTG = collectedTuitionHTG + collectedSuppliesHTG - collectedSupplyPaymentsHTGRaw;
      const collectedUSD = collectedTuitionUSD + collectedSuppliesUSD - collectedSupplyPaymentsUSD;
      const totalExpenses = expensesRes.data?.reduce((acc, e) => acc + Number(e.amount_htg_equivalent || e.amount || 0), 0) || 0;
      
      const allSchoolAssignments = assignmentsRes.data || [];
      const activeAssignments = allSchoolAssignments.filter((a: any) =>
        a.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !a.academic_year_id)
      );
      const activeAssignmentIds = new Set(activeAssignments.map((a: any) => a.id).filter(Boolean));
      const activeAssignedStaffIds = new Set(activeAssignments.map((a: any) => a.staff_id).filter(Boolean));
      const otherYearAssignmentIds = new Set(
        allSchoolAssignments
          .filter((a: any) => a.academic_year_id && a.academic_year_id !== activeYear.id)
          .map((a: any) => a.id)
          .filter(Boolean)
      );
      const otherYearAssignedStaffIds = new Set(
        allSchoolAssignments
          .filter((a: any) => a.academic_year_id && a.academic_year_id !== activeYear.id)
          .map((a: any) => a.staff_id)
          .filter(Boolean)
      );
      const staffIdsWithTargetSlips = new Set<string>(
        (targetSlipsRes?.data || []).map((sl: any) => sl.staff_id).filter(Boolean)
      );

      const breakdownDetails: any[] = [];
      const pendingReconduction: any[] = [];
      const totalPayroll = staffRes.data?.reduce((acc, s) => {
        const memberAssignments = activeAssignments.filter((a: any) => a.staff_id === s.id);
        const evaluated = evaluateStaffForAcademicYear({
          member: s,
          memberTargetAssignments: memberAssignments,
          hadOtherYearCourses: otherYearAssignedStaffIds.has(s.id),
          targetYear: activeYear,
          yearScope,
          renewalState,
          staffIdsWithTargetSlips,
          schoolId: user.school_id,
        });

        if (!evaluated.eligibleForPayroll) {
          if (evaluated.awaitingReconduction) {
            const prevAssignments = allSchoolAssignments.filter(
              (a: any) => a.staff_id === s.id && a.academic_year_id && a.academic_year_id !== activeYear.id
            );
            const val = Number(s.amount) || 0;
            const prevFixed = s.pay_type === 'Fixe' ? val : 0;
            const prevTeaching = prevAssignments.reduce((sum: number, a: any) => {
              const rate = Number(a.hourly_rate) || (s.pay_type === 'Horaire' ? val : 0);
              return sum + Number(a.duration_hours || 0) * rate * 4;
            }, 0);
            pendingReconduction.push({
              id: s.id,
              name: `${s.first_name || ''} ${s.last_name || ''}`.trim(),
              role: s.role || 'Personnel',
              contract_type: s.contract_type,
              pay_type: s.pay_type,
              isPermanent: evaluated.isPermanent,
              reason: evaluated.reason,
              sourceAssignmentsCount: prevAssignments.length,
              previousEstimatedSalary: prevFixed + prevTeaching,
            });
          }
          return acc;
        }

        if (evaluated.totalSalary > 0) {
          breakdownDetails.push({
            id: s.id,
            name: `${s.first_name || ''} ${s.last_name || ''}`.trim(),
            role: s.role || 'Personnel',
            contract_type: s.contract_type,
            pay_type: s.pay_type,
            isPermanent: evaluated.isPermanent,
            baseSalary: evaluated.baseSalary,
            teachingSalary: evaluated.teachingSalary,
            assignmentsCount: evaluated.assignmentsCount,
            weeklyHours: evaluated.weeklyHours,
            total: evaluated.totalSalary,
          });
        }

        return acc + evaluated.totalSalary;
      }, 0) || 0;

      if (reqSeq !== fetchSeqRef.current) return;
      setPayrollBreakdown(breakdownDetails);
      setPendingReconductionList(pendingReconduction);

      const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
      const todayEnrollments = useStrictEnrollments
        ? activeYearEnrollments.filter((e: any) => {
            if (!activeStudentIds.has(e.student_id)) return false;
            const studentObj = studentsRes.data?.find(s => s.id === e.student_id);
            const dateStr = e.created_at || (yearScope.isInitialOrSoleYear ? studentObj?.created_at : null);
            if (!dateStr) return false;
            return toLocalDateKey(dateStr) === todayStr;
          }).length
        : (studentsRes.data?.filter(s => toLocalDateKey(s.created_at) === todayStr).length || 0);

      // Caisse du Jour: ALL completed non-wallet payments & valid supplies emitted TODAY across ALL academic sessions
      const allValidRecentPayments = [
        ...fetchedPayments.filter(p => isPaymentCompleted(p) && !isWalletDeposit(p)),
        ...(recentOtherPaymentsRes?.data || []).filter((p: any) => isPaymentCompleted(p) && !isWalletDeposit(p))
      ];
      const allValidRecentSupplies = [
        ...validSupplies,
        ...(recentOtherSuppliesRes?.data || []).filter((s: any) =>
          s.status !== 'ANNULE' &&
          !s.payment_method?.includes('EN ATTENTE') &&
          !s.payment_method?.includes('REJETÉ') &&
          s.moncash_status !== 'PENDING'
        )
      ];

      const computedDailyCashSummary = buildDailyCashDrawerSummary({
        allPayments: allValidRecentPayments,
        allSupplies: allValidRecentSupplies,
        activeYear,
        allYears: allYears || [],
        students: studentsRes.data || [],
        exchangeRate: currentExchangeRate,
        tuitionLabel: terminology.tuition,
        studentFallbackLabel: terminology.student,
        formatFullName: (lastName, firstName) => formatStudentName(lastName, firstName).fullName,
        todayKey: todayStr
      });
      if (reqSeq === fetchSeqRef.current) {
        setDailyCashSummary(computedDailyCashSummary);
      }

      const todayPaymentsCount = computedDailyCashSummary.count;
      const todayTotalAmount = computedDailyCashSummary.totalAmountHTGEquivalent;
      const todayTotalAmountHTG = computedDailyCashSummary.totalHTG;
      const todayTotalAmountUSD = computedDailyCashSummary.totalUSD;

      const uniqueBuyers = new Set(validSupplies.map(s => s.student_id).filter(Boolean));
      const economatPenetration = activeStudents.length > 0 ? (uniqueBuyers.size / activeStudents.length) * 100 : 0;

      const computedStats = {
        expected: totalExpected,
        expectedHTG: totalExpectedHTG,
        expectedUSD: totalExpectedUSD,
        collected: totalCollected,
        collectedHTG,
        collectedUSD,
        collectedTuition,
        collectedTuitionHTG,
        collectedTuitionUSD,
        collectedSupplies,
        collectedSuppliesHTG,
        collectedSuppliesUSD,
        collectedInscription,
        collectedInscriptionHTG,
        collectedInscriptionUSD,
        collectedScolarite,
        collectedScolariteHTG,
        collectedScolariteUSD,
        collectedDivers,
        collectedDiversHTG,
        collectedDiversUSD,
        collectedCampaigns,
        collectedCampaignsHTG,
        collectedCampaignsUSD,
        campaignNames: Array.from(campaignNamesSet),
        hasMiscFeeInActivePlans,
        payroll: totalPayroll,
        expenses: totalExpenses,
        preInscriptions: preInscriptionsCount,
        pendingValidation: pendingValidationCount,
        totalStudents: useStrictEnrollments ? activeStudents.length : (studentsRes.data?.length || 0),
        totalClasses: classesRes.data?.length || 0,
        totalStaff: staffRes.data?.length || 0,
        todayEnrollments,
        todayPaymentsCount,
        todayTotalAmount,
        todayTotalAmountHTG,
        todayTotalAmountUSD,
        economatPenetration
      };
      if (reqSeq !== fetchSeqRef.current) return;
      setStats(computedStats);

      let computedDirectorStats: any = null;
      let computedTeacherStats: any = null;
      let computedStudentStats: any = null;
      let computedStudentObj: any = null;
      let computedStudentCourses: any[] = [];
      let computedStudentGrades: any[] = [];
      let computedParentStats: any = null;
      let computedClassChartData: any[] = [];
      let computedFullClassRevenue: any[] = [];

      // Role-specific data fetching
      if (user.role === UserRole.TEACHER) {
        const { data: staffData } = await supabase
          .from('staff')
          .select('id')
          .eq('email', user.email)
          .maybeSingle();

        if (staffData) {
          let teacherAssignQuery = supabase
            .from('staff_assignments')
            .select('*')
            .eq('staff_id', staffData.id)
            .eq('school_id', user.school_id);
          teacherAssignQuery = yearScope.allowUntaggedLegacy
            ? teacherAssignQuery.or(`academic_year_id.eq.${activeYear.id},academic_year_id.is.null`)
            : teacherAssignQuery.eq('academic_year_id', activeYear.id);

          const { data: assignments } = await teacherAssignQuery;

          const uniqueClasses = Array.from(new Set(assignments?.map(a => a.class_name) || []));
          
          // Fetch student count for these classes scoped to the target academic year
          let totalStudentsForTeacher = 0;
          if (uniqueClasses.length > 0) {
            const { data: classData } = await supabase
              .from('classes')
              .select('id')
              .in('name', uniqueClasses)
              .eq('school_id', user.school_id);
            
            if (classData && classData.length > 0) {
              const targetClassIdSet = new Set(classData.map(c => c.id));
              if (useStrictEnrollments) {
                totalStudentsForTeacher = activeYearEnrollments.filter(e =>
                  activeStudentIds.has(e.student_id) && targetClassIdSet.has(e.class_id)
                ).length;
              } else {
                const { count } = await supabase
                  .from('students')
                  .select('*', { count: 'exact', head: true })
                  .in('class_id', classData.map(c => c.id));
                totalStudentsForTeacher = count || 0;
              }
            }
          }

          let syllabusSubjects: any[] = [];
          let totalEvaluations = 0;
          if (activeYear) {
            const { data: evals } = await supabase
              .from('course_evaluations')
              .select('id, subject_id, class_id, weight_percentage')
              .eq('teacher_id', staffData.id)
              .eq('academic_year_id', activeYear.id);
            
            if (evals && assignments) {
              totalEvaluations = evals.length;
              const subjectsMap = new Map();
              
              assignments.forEach(a => {
                if (a.subject_id && a.class_id) {
                  const key = `${a.subject_id}-${a.class_id}`;
                  if (!subjectsMap.has(key)) {
                     subjectsMap.set(key, {
                       id: key,
                       subjectName: a.subject_name,
                       className: a.class_name,
                       evaluationsCount: 0,
                       totalWeight: 0
                     });
                  }
                }
              });

              evals.forEach(e => {
                if (e.subject_id && e.class_id) {
                  const key = `${e.subject_id}-${e.class_id}`;
                  if (subjectsMap.has(key)) {
                    const subject = subjectsMap.get(key);
                    subject.evaluationsCount += 1;
                    subject.totalWeight += (Number(e.weight_percentage) || 0);
                  }
                }
              });
              
              syllabusSubjects = Array.from(subjectsMap.values());
            }
          }

          const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
          const currentDay = days[new Date().getDay()];
          
          computedTeacherStats = {
            classesCount: uniqueClasses.length,
            studentsCount: totalStudentsForTeacher,
            todayHours: assignments?.filter(a => a.day_of_week === currentDay).reduce((acc, a) => acc + Number(a.duration_hours), 0) || 0,
            assignments: assignments || [],
            syllabusSubjects,
            totalEvaluations
          };
          if (reqSeq !== fetchSeqRef.current) return;
          setTeacherStats(computedTeacherStats);
        }
      } else if (user.role === UserRole.PARENT) {
        const userSchoolId = user.school_id || school?.id;
        const userEmail = (user.email || '').trim().toLowerCase();
        const usernameOnly = displayIdentifier(userEmail).toLowerCase();
        const edunovaEmail = normalizeIdentifier(userEmail).toLowerCase();
        const studentIdFromUser = (user as any)?.student_id;
        const userPhone = ((user as any)?.phone || '').trim().replace(/\D/g, '');
        
        let childrenQuery = supabase
          .from('students')
          .select('*, class:classes(id, name)');

        if (userSchoolId) {
          childrenQuery = childrenQuery.eq('school_id', userSchoolId);
        }

        const orConditions = [
          `parent_email.ilike.${userEmail}`,
          `parent_email.ilike.${usernameOnly}`,
          `parent_email.ilike.${edunovaEmail}`,
          `email.ilike.${userEmail}`,
          `email.ilike.${edunovaEmail}`
        ];

        if (userPhone && userPhone.length >= 8) {
          const shortPhone = userPhone.slice(-8);
          orConditions.push(`parent_phone.ilike.%${shortPhone}%`);
          orConditions.push(`phone.ilike.%${shortPhone}%`);
        }

        if (studentIdFromUser) {
          orConditions.push(`id.eq.${studentIdFromUser}`);
        }

        const { data: childrenRaw } = await childrenQuery.or(orConditions.join(','));
        let children = childrenRaw || [];

        // Fallback: If no children found by exact OR filter, inspect students of the school
        if (children.length === 0 && userSchoolId) {
          const { data: schoolStudents } = await supabase
            .from('students')
            .select('*, class:classes(id, name)')
            .eq('school_id', userSchoolId);

          if (schoolStudents && schoolStudents.length > 0) {
            children = schoolStudents.filter(s => {
              const pEmail = (s.parent_email || '').trim().toLowerCase();
              const sEmail = (s.email || '').trim().toLowerCase();
              const pPhone = (s.parent_phone || '').trim().replace(/\D/g, '');
              const sPhone = (s.phone || '').trim().replace(/\D/g, '');
              const matchesPhone = Boolean(userPhone && userPhone.length >= 8 && (pPhone.includes(userPhone.slice(-8)) || sPhone.includes(userPhone.slice(-8))));

              return (
                pEmail === userEmail ||
                pEmail === usernameOnly ||
                pEmail === edunovaEmail ||
                displayIdentifier(pEmail).toLowerCase() === usernameOnly ||
                sEmail === userEmail ||
                sEmail === edunovaEmail ||
                matchesPhone
              );
            });
          }
        }

        if (children && children.length > 0) {
          const childrenIds = children.map(c => c.id);

          // Fetch assigned ad-hoc campaigns for children
          const campaignsExpectedByStudent: Record<string, number> = {};
          try {
            const { data: campaignFees } = await supabase
              .from('student_ad_hoc_fees')
              .select('student_id, custom_amount, campaign:ad_hoc_campaigns!campaign_id(id, amount, academic_year_id)')
              .in('student_id', childrenIds);
            
            (campaignFees || []).forEach((fee: any) => {
              if (fee.campaign && (!activeYear?.id || fee.campaign.academic_year_id === activeYear.id)) {
                const amt = fee.custom_amount !== null && fee.custom_amount !== undefined ? Number(fee.custom_amount) : Number(fee.campaign.amount || 0);
                campaignsExpectedByStudent[fee.student_id] = (campaignsExpectedByStudent[fee.student_id] || 0) + amt;
              }
            });
          } catch (cErr) {
            console.warn("Could not load campaign fees for parent dashboard", cErr);
          }
          
          // Fetch all payments for all children of this parent (order by created_at)
          const { data: allChildrenPayments, error: paymentsErr } = await supabase
            .from('payments')
            .select('*, campaign:ad_hoc_campaigns(id, name)')
            .in('student_id', childrenIds)
            .order('created_at', { ascending: false });

          if (paymentsErr) {
            console.error("Erreur chargement paiements enfants parent:", paymentsErr);
          }

          const validPayments = (allChildrenPayments || [])
            .filter(p => (p.status || '').toUpperCase() !== 'ANNULE')
            .map(p => ({
              ...p,
              receipt_number: p.receipt_number || p.reference_number || (p.id ? `REC-${p.id.slice(0, 8).toUpperCase()}` : '')
            }));

          // Enrich payments with child info
          const enrichedPayments = validPayments.map(p => {
            const child = children.find(c => c.id === p.student_id);
            const formattedChildName = child ? formatStudentName(child.last_name, child.first_name).fullName : '';
            return {
              ...p,
              student: child ? {
                ...child,
                fullName: formattedChildName
              } : child
            };
          });

          let totalPaid = 0;
          let totalDue = 0;

          const enrichedChildren = children.map(child => {
            const formatted = formatStudentName(child.last_name, child.first_name);
            const childPayments = validPayments.filter(p => p.student_id === child.id && !isWalletDeposit(p));
            const activeYearPayments = activeYear?.id 
              ? childPayments.filter(p => p.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id))
              : childPayments;

            const childPaid = activeYearPayments.reduce((acc, p) => 
              acc + Number(p.amount_htg_equivalent || p.amount || 0), 0
            );

            const isChildEnrolledInYear = !useStrictEnrollments || activeStudentIds.has(child.id);
            const childClassId = studentActiveClassMap.get(child.id) || (yearScope.isInitialOrSoleYear ? child.class_id : null);
            const plan = isChildEnrolledInYear && childClassId ? plansMap.get(childClassId) : null;
            let expected = 0;
            if (plan && isChildEnrolledInYear) {
              const enrollments = studentEnrollments.get(child.id) || [];
              const isReturning = enrollments.some(yearId => yearId !== activeYear?.id);
              const applicableFee = isReturning ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0);
              const tuitionFee = Number(plan.tuition_fee || 0) + (Number(plan.tuition_fee_usd || 0) * currentExchangeRate);
              const miscFee = plan.is_misc_mandatory ? (Number(plan.misc_fee_htg || 0) + (Number(plan.misc_fee_usd || 0) * currentExchangeRate)) : 0;
              const campaignsFee = campaignsExpectedByStudent[child.id] || 0;

              const childResolvedDiscount = getStudentYearDiscount({
                student: child,
                enrollment: studentActiveEnrollmentMap.get(child.id) || null,
                yearScope,
                targetYearId: activeYear?.id || null,
                schoolGlobalSettings: (school as any)?.global_settings,
              });
              expected = Math.max(0, (applicableFee + tuitionFee + miscFee + campaignsFee) - childResolvedDiscount.amount);
            }

            const due = Math.max(0, expected - childPaid);
            totalPaid += childPaid;
            totalDue += due;

            return {
              ...child,
              last_name: formatted.lastName,
              first_name: formatted.firstName,
              fullName: formatted.fullName,
              paidAmount: childPaid,
              expectedAmount: expected,
              dueAmount: due,
              payments: childPayments
            };
          });

          computedParentStats = {
            childrenCount: enrichedChildren.length,
            totalPaid,
            totalDue,
            children: enrichedChildren,
            payments: enrichedPayments
          };
          if (reqSeq !== fetchSeqRef.current) return;
          setParentStats(computedParentStats);
        } else {
          computedParentStats = {
            childrenCount: 0,
            totalPaid: 0,
            totalDue: 0,
            children: [],
            payments: []
          };
          if (reqSeq !== fetchSeqRef.current) return;
          setParentStats(computedParentStats);
        }
      }

      // Director/Accountant/Secretary specific data (strictly scoped to selected academic year window)
      if (user.role === UserRole.DIRECTOR || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.SUPER_ADMIN || user.is_super_admin || user.role === UserRole.ACCOUNTANT || user.role === UserRole.SECRETARY) {
        const today = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
        let effectiveDate: string | null = null;
        let attendance: any[] = [];

        const isTodayWithinYearScope =
          Boolean(isTargetActiveSession) &&
          (!yearScope.attendanceStartDate || today >= yearScope.attendanceStartDate) &&
          (!yearScope.attendanceEndDate || today <= yearScope.attendanceEndDate);

        let attFetchQuery = supabase
          .from('staff_attendances')
          .select('status, staff_id, date, assignment_id, created_at')
          .eq('school_id', user.school_id);

        if (yearScope.attendanceStartDate) {
          attFetchQuery = attFetchQuery.gte('date', yearScope.attendanceStartDate);
        }
        if (yearScope.attendanceEndDate) {
          attFetchQuery = attFetchQuery.lte('date', yearScope.attendanceEndDate);
        }

        const { data: rawAttRows } = await attFetchQuery
          .order('date', { ascending: false })
          .limit(300);

        const activeCampusStaffIds = currentCampusId && staffRes.data
          ? new Set(staffRes.data.map((s: any) => s.id))
          : null;

        const yearActivatedAtMs = getAcademicYearActivatedAt(user.school_id, activeYear.id);
        const minGeneralCreatedAtMs = Math.max(
          yearScope.targetCreatedAtMs ? (yearScope.targetCreatedAtMs - 5000) : 0,
          yearActivatedAtMs ? (yearActivatedAtMs - 5000) : 0
        );

        const datesWithOtherYearCourseAtt = new Set<string>();
        const datesWithActiveYearCourseAtt = new Set<string>();
        (rawAttRows || []).forEach((att: any) => {
          if (!att?.date || !att?.assignment_id) return;
          if (otherYearAssignmentIds.has(att.assignment_id)) {
            datesWithOtherYearCourseAtt.add(att.date);
          } else if (activeAssignmentIds.has(att.assignment_id)) {
            datesWithActiveYearCourseAtt.add(att.date);
          }
        });

        const scopedAttRows = (rawAttRows || []).filter((att: any) => {
          if (!att?.date) return false;
          if (yearScope.attendanceStartDate && att.date < yearScope.attendanceStartDate) return false;
          if (yearScope.attendanceEndDate && att.date > yearScope.attendanceEndDate) return false;
          if (activeCampusStaffIds && !activeCampusStaffIds.has(att.staff_id)) return false;

          if (att.assignment_id) {
            if (otherYearAssignmentIds.has(att.assignment_id)) return false;
            if (!yearScope.allowUntaggedLegacy && !activeAssignmentIds.has(att.assignment_id)) return false;
            return true;
          }

          // General attendance (assignment_id is null)
          if (!yearScope.isInitialOrSoleYear) {
            // StaffAttendanceView only enables check-ins for staff with assignments in the active year
            if (activeAssignments.length === 0) return false;
            if (!activeAssignedStaffIds.has(att.staff_id)) return false;
            if (minGeneralCreatedAtMs > 0 && att.created_at) {
              const attCreatedMs = new Date(att.created_at).getTime();
              if (!isNaN(attCreatedMs) && attCreatedMs < minGeneralCreatedAtMs) return false;
            }
            if (datesWithOtherYearCourseAtt.has(att.date) && !datesWithActiveYearCourseAtt.has(att.date)) {
              return false;
            }
          }
          return true;
        });

        if (scopedAttRows.length > 0) {
          const todayScoped = isTodayWithinYearScope
            ? scopedAttRows.filter((a: any) => a.date === today)
            : [];
          if (todayScoped.length > 0) {
            effectiveDate = today;
            attendance = todayScoped;
          } else {
            effectiveDate = scopedAttRows[0].date;
            attendance = scopedAttRows.filter((a: any) => a.date === effectiveDate);
          }
        }

        // Merge active + recent cross-year payments/supplies (deduped) so Derniers Paiements reflects real counter activity across all sessions
        const yearsLabelMap = new Map<string, string>((allYears || []).map((y: any) => [y.id, y.label || y.name || 'Session']));
        const dedupedRecentPayments = new Map<string, any>();
        allValidRecentPayments.forEach((p: any) => {
          if (p?.id && !dedupedRecentPayments.has(p.id)) dedupedRecentPayments.set(p.id, p);
        });
        const dedupedRecentSupplies = new Map<string, any>();
        allValidRecentSupplies.forEach((s: any) => {
          if (s?.id && !dedupedRecentSupplies.has(s.id)) dedupedRecentSupplies.set(s.id, s);
        });

        // Group supplies by transaction for recent payments to avoid multiple listings for one cart checkout
        const groupedRecentSupplies = new Map<string, any>();
        dedupedRecentSupplies.forEach(s => {
          const txId = `${s.academic_year_id || 'none'}::${s.transaction_id || s.id}`;
          if (groupedRecentSupplies.has(txId)) {
            const existing = groupedRecentSupplies.get(txId);
            existing.total_amount = Number(existing.total_amount || 0) + Number(s.total_amount || 0);
            existing.amount_htg_equivalent = Number(existing.amount_htg_equivalent || 0) + Number(s.amount_htg_equivalent || s.total_amount || 0);
          } else {
            groupedRecentSupplies.set(txId, { ...s });
          }
        });
        const groupedSuppliesList = Array.from(groupedRecentSupplies.values());

        const recentPayments = [...Array.from(dedupedRecentPayments.values()), ...groupedSuppliesList]
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 5)
          .map(p => {
            const student = studentsRes.data?.find(s => s.id === p.student_id);
            const pCampObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
            const yrId = pCampObj?.academic_year_id || p.academic_year_id || null;
            const isOtherSession = Boolean(activeYear?.id && yrId && yrId !== activeYear.id);
            return {
              ...p,
              amount_to_display: Number(p.amount_htg_equivalent || (p.currency === 'USD' ? Number(p.amount || p.total_amount || 0) * currentExchangeRate : Number(p.amount || p.total_amount || 0))),
              academicYearLabel: yrId ? (yearsLabelMap.get(yrId) || 'Autre session') : '',
              isOtherSession,
              students: student
            };
          });

        computedDirectorStats = {
          presentStaff: attendance.filter(a => a.status === 'Présent').length || 0,
          absentStaff: attendance.filter(a => a.status === 'Absent').length || 0,
          lateStaff: attendance.filter(a => a.status === 'Retard').length || 0,
          attendanceDate: effectiveDate,
          recentPayments: recentPayments
        };
        if (reqSeq !== fetchSeqRef.current) return;
        setDirectorStats(computedDirectorStats);
      }

      // Étape 4 : Préparation des données du graphique (Optimisée)
      const months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];
      const monthlyData = months.map((m, i) => {
        const pRecu = validPayments.filter(p => new Date(p.created_at || new Date()).getMonth() === i)
          .reduce((acc, curr) => acc + Number(curr.amount_htg_equivalent || curr.amount || 0), 0);
        const sRecu = validSupplies.filter(s => new Date(s.created_at || new Date()).getMonth() === i)
          .reduce((acc, curr) => acc + Number(curr.amount_htg_equivalent || curr.total_amount || 0), 0);
        
        return { name: m, recu: pRecu + sRecu, attendu: totalExpected > 0 ? totalExpected / 10 : 0 };
      });
      setChartData(monthlyData);

      // Étape 5 : Préparation des données par classe
      if (user.role === UserRole.DIRECTOR || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.SUPER_ADMIN || user.is_super_admin) {
        const byClass: Record<string, number> = {};
        const classesMapNames = new Map();
        
        // Fetch full classes data to get names
        const { data: fullClassesData } = await supabase
          .from('classes')
          .select('id, name')
          .eq('school_id', user.school_id);
          
        fullClassesData?.forEach(c => classesMapNames.set(c.id, c.name));

        const studentClassMap = new Map();
        // Priority to active enrollment class; only fall back to student.class_id in legacy single-year schools
        enrollmentsRes.data?.filter(e => e.academic_year_id === activeYear.id).forEach(e => studentClassMap.set(e.student_id, e.class_id));
        if (!useStrictEnrollments) {
          studentsRes.data?.forEach(s => {
            if (!studentClassMap.has(s.id)) studentClassMap.set(s.id, s.class_id);
          });
        }

        validPayments.forEach(p => {
          const classId = studentClassMap.get(p.student_id) || (yearScope.isInitialOrSoleYear ? studentsRes.data?.find(s => s.id === p.student_id)?.class_id : null);
          if (classId) {
            const className = classesMapNames.get(classId) || 'Inconnu';
            byClass[className] = (byClass[className] || 0) + Number(p.amount_htg_equivalent || p.amount || 0);
          }
        });

        const classDataArray = Object.entries(byClass)
          .map(([name, amount]) => ({ name, montant: amount }))
          .sort((a, b) => b.montant - a.montant);

        computedFullClassRevenue = classDataArray;
        computedClassChartData = classDataArray.slice(0, 10);
        if (reqSeq !== fetchSeqRef.current) return;
        setFullClassRevenue(computedFullClassRevenue);
        setClassChartData(computedClassChartData); // Top 10 for chart
      }

      if (reqSeq !== fetchSeqRef.current) return;

      // Persist complete fresh payload across ALL roles in localStorage strictly tagged with activeYearId
      const nowTs = Date.now();
      const persistentPayload = {
        academicYears: allYears || undefined,
        activeYearId: activeYear.id,
        activeYearLabel: activeYear.label,
        otherSessionNotice: computedOtherSessionNotice,
        dailyCashSummary: computedDailyCashSummary,
        stats: computedStats,
        payrollBreakdown: breakdownDetails,
        pendingReconductionList: pendingReconduction,
        directorStats: computedDirectorStats,
        teacherStats: computedTeacherStats,
        studentStats: computedStudentStats,
        currentStudent: computedStudentObj,
        studentCourses: computedStudentCourses.length > 0 ? computedStudentCourses : undefined,
        studentRecentGrades: computedStudentGrades.length > 0 ? computedStudentGrades : undefined,
        parentStats: computedParentStats,
        chartData: monthlyData,
        classChartData: computedClassChartData,
        fullClassRevenue: computedFullClassRevenue,
        timestamp: nowTs
      };

      try {
        const serialized = JSON.stringify(persistentPayload);
        const exactYearKey = `${cachePrefix}_${user.school_id}_${activeYear.id}_${currentCampusId || 'all'}_${user.role}${cacheUserSuffix}`;
        localStorage.setItem(exactYearKey, serialized);
        if (!selectedYearId || selectedYearId === activeYear.id) {
          localStorage.setItem(cacheKey, serialized);
          sessionStorage.setItem(legacyCacheKey, serialized);
        }
        if (isTargetActiveSession) {
          localStorage.setItem(defaultCacheKey, serialized);
        }
      } catch (e) {}

      setCacheMeta({ isStale: false, updatedAt: nowTs });
      setError(null);

    } catch (err: any) {
      if (reqSeq !== fetchSeqRef.current) return;
      const networkIssue = isNetworkOrTimeoutError(err) || isBrowserStrictlyOffline();

      if (networkIssue) {
        console.warn("Dashboard Stats: Connexion instable/hors-ligne (bascule sur cache local):", err?.message || err);
        if (hasLoadedFromCache) {
          setCacheMeta({ isStale: true, updatedAt: cachedTimestamp });
          setError(null);
        } else {
          let recovered = false;
          try {
            const fallbackKeys = selectedYearId
              ? [cacheKey, legacyCacheKey]
              : [cacheKey, defaultCacheKey, legacyCacheKey];
            for (const k of fallbackKeys) {
              const cached = localStorage.getItem(k) || sessionStorage.getItem(k);
              if (cached) {
                const parsed = JSON.parse(cached);
                if (applyCachedPayload(parsed)) {
                  setCacheMeta({ isStale: true, updatedAt: parsed.timestamp || null });
                  recovered = true;
                  break;
                }
              }
            }
          } catch (cacheErr) {}

          if (!recovered) {
            setError("Connexion instable ou interrompue : impossible de charger les statistiques du tableau de bord pour le moment.");
          }
        }
      } else {
        console.error("Dashboard Stats Error:", err);
        if (!hasLoadedFromCache) {
          setError(err?.message || "Impossible de charger les statistiques.");
        }
      }
    } finally {
      if (reqSeq === fetchSeqRef.current) {
        setLoading(false);
        setIsSwitchingSession(false);
      }
    }
  }, [user.school_id, user.role, user.email, user.full_name, currentCampusId, selectedYearId, setSelectedAcademicYearId]);

  useEffect(() => {
    fetchDashboardStats();
  }, [fetchDashboardStats]);

  // Listen to explicit retry triggers (from skeletons), academic year rollovers, finance updates, and automatic online recovery
  useEffect(() => {
    const handleRetryView = () => fetchDashboardStats(true);
    const handleOnlineRecover = () => fetchDashboardStats(true);
    const handleFinanceUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user.school_id && detail.schoolId !== user.school_id) return;
      fetchDashboardStats(true);
    };
    const handleAcademicYearUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user.school_id && detail.schoolId !== user.school_id) return;
      academicYearsRef.current = [];
      autoResolvedYearIdRef.current = null;
      if (detail?.activeYearId && detail.activeYearId !== selectedYearId) {
        setSelectedYearId(detail.activeYearId);
      } else {
        fetchDashboardStats(true);
      }
    };
    window.addEventListener('edunova_retry_active_view', handleRetryView);
    window.addEventListener('online', handleOnlineRecover);
    window.addEventListener('edunova_finance_updated', handleFinanceUpdated);
    window.addEventListener('edunova_academic_year_updated', handleAcademicYearUpdated);
    return () => {
      window.removeEventListener('edunova_retry_active_view', handleRetryView);
      window.removeEventListener('online', handleOnlineRecover);
      window.removeEventListener('edunova_finance_updated', handleFinanceUpdated);
      window.removeEventListener('edunova_academic_year_updated', handleAcademicYearUpdated);
    };
  }, [fetchDashboardStats, user.school_id, selectedYearId]);

  // Real-time synchronization for dashboard statistics
  useEffect(() => {
    if (!user?.school_id) return;

    const channelName = `admin_dashboard_${user.school_id}`;
    const dashboardSub = supabase.channel(channelName)
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'payments', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        fetchDashboardStats(true);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'expenses', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        fetchDashboardStats(true);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'school_supplies', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        fetchDashboardStats(true);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'enrollments', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        fetchDashboardStats(true);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'fee_plans', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        fetchDashboardStats(true);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'academic_years', 
        filter: `school_id=eq.${user.school_id}` 
      }, () => {
        academicYearsRef.current = [];
        fetchDashboardStats(true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(dashboardSub);
    };
  }, [user?.school_id, fetchDashboardStats]);

  const [schoolInfo, setSchoolInfo] = useState<{ name: string; logo_url: string | null; director: string; activeYearName?: string }>({
    name: 'Direction Administrative',
    logo_url: null,
    director: '',
    activeYearName: ''
  });

  // Dynamic responsive typography for school/university name strictly on a single line
  const schoolNameTypography = useMemo(() => {
    const rawName = schoolInfo.name || '';
    const len = rawName.length;
    if (len > 45) {
      // Noms extrêmement longs (> 45 car. ex: universités polytechniques, instituts pluri-facultaires)
      return "text-[11px] sm:text-xs md:text-xs lg:text-xs xl:text-[13px] 2xl:text-sm font-black tracking-tight";
    }
    if (len > 25) {
      // Noms modérément longs (25 à 45 car., ex: UNIVERSITÉ MODERNE D'HAÏTI (UMDH))
      return "text-xs sm:text-xs md:text-sm lg:text-sm xl:text-[15px] 2xl:text-base font-black tracking-tight";
    }
    // Noms standards courts (< 25 car.)
    return "text-sm sm:text-base md:text-base lg:text-base xl:text-lg 2xl:text-xl font-black tracking-tight";
  }, [schoolInfo.name]);

  // Synchronisation géométrique au dixième de pixel près (0.1px) entre l'en-tête Sidebar et l'en-tête Dashboard sur Desktop (lg >= 1024px)
  useLayoutEffect(() => {
    const syncHeaderAlignment = () => {
      const sidebarHeader = document.getElementById('sidebar-brand-header');
      const sidebarInner = document.getElementById('sidebar-brand-header-inner');
      const dashHeader = document.getElementById('dashboard-sticky-header');
      const dashInner = document.getElementById('dashboard-sticky-header-inner');

      if (!sidebarHeader || !dashHeader) return;

      // Sur mobile et tablette (< 1024px), pas de hauteur forcée ni de fixation
      if (window.innerWidth < 1024) {
        sidebarHeader.style.height = '';
        dashHeader.style.height = '';
        return;
      }

      const sidebarContentH = sidebarInner ? sidebarInner.getBoundingClientRect().height : 0;
      const dashContentH = dashInner ? dashInner.getBoundingClientRect().height : 0;

      // 20px correspond au padding vertical (py-2.5 = 10px haut + 10px bas) + 1px de border-b en box-border
      const requiredHeight = Math.max(78, sidebarContentH + 21, dashContentH + 21);
      const exactHeightPx = `${Math.round(requiredHeight * 10) / 10}px`;

      if (sidebarHeader.style.height !== exactHeightPx) {
        sidebarHeader.style.height = exactHeightPx;
      }
      if (dashHeader.style.height !== exactHeightPx) {
        dashHeader.style.height = exactHeightPx;
      }
    };

    syncHeaderAlignment();

    const sidebarInner = document.getElementById('sidebar-brand-header-inner');
    const dashInner = document.getElementById('dashboard-sticky-header-inner');

    let rafId: number | null = null;
    const scheduleSync = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncHeaderAlignment();
      });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        scheduleSync();
      });
      if (sidebarInner) ro.observe(sidebarInner);
      if (dashInner) ro.observe(dashInner);
    }

    window.addEventListener('resize', scheduleSync);
    window.addEventListener('sidebarModeChanged', scheduleSync as EventListener);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('sidebarModeChanged', scheduleSync as EventListener);
      const sh = document.getElementById('sidebar-brand-header');
      if (sh) sh.style.height = '';
    };
  }, [loading, schoolInfo.name, schoolInfo.logo_url, sidebarMode, windowWidth, academicYears.length]);

  useEffect(() => {
    const fetchSchoolInfo = async () => {
      if (!user.school_id) return;
      
      // Cache local pour le mode OFFLINE
      const cachedLogo = localStorage.getItem(`school_logo_${user.school_id}`);
      const cachedName = localStorage.getItem(`school_name_${user.school_id}`);
      
      if (cachedLogo || cachedName) {
        setSchoolInfo(prev => ({
          ...prev,
          name: cachedName || prev.name,
          logo_url: cachedLogo
        }));
      }

      try {
        const { data } = await supabase
          .from('schools')
          .select('name, logo_url, director_name')
          .eq('id', user.school_id)
          .maybeSingle();
        if (data) {
          setSchoolInfo(prev => ({
            ...prev,
            name: data.name || 'Direction Administrative',
            logo_url: data.logo_url,
            director: data.director_name || ''
          }));
          // Sync cache
          if (data.logo_url) localStorage.setItem(`school_logo_${user.school_id}`, data.logo_url);
          if (data.name) localStorage.setItem(`school_name_${user.school_id}`, data.name);
        }
      } catch (err) {
        console.error("Dashboard school info error:", err);
      }
    };
    fetchSchoolInfo();
  }, [user.school_id]);

  const generateInsight = async () => {
    setAiInsight("Analyse institutionnelle en cours...");
    // Explicitly structured data for the AI expert
    const contextStats = {
      ...stats,
      todayTotalAmount: stats.todayTotalAmount, // Ensure it's clear
      activeYear: schoolInfo.activeYearName
    };
    const text = await geminiService.analyzeFinancialHealth(contextStats);
    setAiInsight(text);
  };

  const generateStudentGreeting = useCallback(async () => {
    if (user.role !== UserRole.STUDENT) return;
    try {
      const prompt = `En tant qu'assistant EduNova Pro, salue chaleureusement ${terminology.student.toLowerCase()} ${user.full_name}. Donne-lui un court conseil d'étude (1 sentence) basé sur le fait qu'il est en ${terminology.option.toLowerCase()} ${studentStats.className}.`;
      const response = await geminiService.generateText(prompt);
      setStudentAiGreeting(response);
    } catch (err) {
      console.error("AI Greeting Error:", err);
    }
  }, [user.role, user.full_name, studentStats.className]);

  const generateTeacherGreeting = useCallback(async () => {
    if (user.role !== UserRole.TEACHER) return;
    try {
      const prompt = `En tant qu'assistant EduNova Pro, salue chaleureusement ${terminology.teacher.toLowerCase()} ${user.full_name}. Donne-lui un court conseil pédagogique ou un mot d'encouragement (1 sentence) pour sa journée avec ses ${teacherStats.classesCount} ${terminology.options.toLowerCase()}.`;
      const response = await geminiService.generateText(prompt);
      setTeacherAiGreeting(response);
    } catch (err) {
      console.error("AI Greeting Error:", err);
    }
  }, [user.role, user.full_name, teacherStats.classesCount]);

  const generateDirectorGreeting = useCallback(async () => {
    try {
      const prompt = `En tant qu'assistant EduNova Pro, salue chaleureusement le Directeur ${user.full_name}. Donne-lui un court indicateur de performance ou un mot d'encouragement (1 phrase) pour la gestion de son établissement aujourd'hui.`;
      const response = await geminiService.generateText(prompt);
      setDirectorAiGreeting(response);
    } catch (err) {
      console.error("AI Greeting Error:", err);
    }
  }, [user.full_name]);

  // Greetings are disabled as they are no longer rendered on the Dashboard screen
  useEffect(() => {
    // Disabled
  }, []);

  const financeRoles = [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT];
  const canViewFinances = financeRoles.includes(user.role);
  const canAccessShortcuts = Boolean(
    user && 
    user.role !== UserRole.PARENT &&
    (user.role as any) !== 'PARENT' &&
    (user.role as any) !== 'parent' &&
    (
      user.is_super_admin ||
      user.role === UserRole.SUPER_ADMIN ||
      (user.role as any) === 'SUPER_ADMIN' ||
      user.role === UserRole.DIRECTOR ||
      (user.role as any) === 'DIRECTOR' ||
      user.role === UserRole.SCHOOL_ADMIN ||
      (user.role as any) === 'SCHOOL_ADMIN' ||
      (user.role as any) === 'admin'
    )
  );

  if (loading) {
    const isStudentRole = user.role === UserRole.STUDENT;
    const isParentRole = user.role === UserRole.PARENT;
    const isTeacherRole = user.role === UserRole.TEACHER;

    const loadingTitle = isStudentRole
      ? `Préparation de votre Espace ${terminology.student}...`
      : isParentRole
        ? "Préparation de votre Espace Parent..."
        : isTeacherRole
          ? `Préparation de votre Espace ${terminology.teacher}...`
          : "Chargement du Tableau de Bord...";

    const loadingSubtitle = isStudentRole
      ? `Récupération de votre ${terminology.class.toLowerCase()}, de vos ${terminology.subjects.toLowerCase()}, notes, présences et ${terminology.tuition.toLowerCase()}...`
      : isParentRole
        ? "Chargement des dossiers scolaires et relevés de vos enfants..."
        : isTeacherRole
          ? `Chargement de vos ${terminology.classes.toLowerCase()}, ${terminology.subjects.toLowerCase()} et évaluations...`
          : `Synchronisation sécurisée des indicateurs clés, finances et effectifs ${terminology.students.toLowerCase()}...`;

    return (
      <ModernDashboardSkeleton 
        title={loadingTitle}
        subtitle={loadingSubtitle}
        variant={isStudentRole ? 'student' : 'admin'}
        onRetry={() => fetchDashboardStats(true)}
      />
    );
  }

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 p-6">
        <RetryableError 
          message={error} 
          onRetry={() => fetchDashboardStats(true)}
          className="max-w-md w-full"
        />
      </div>
    );
  }


  if (!user.school_id && (user.role === UserRole.SUPER_ADMIN || user.is_super_admin)) {
    return (
      <div className="flex flex-col items-center justify-center h-[80vh] text-slate-500 space-y-6 animate-in fade-in duration-500">
        <div className="p-6 bg-white rounded-full shadow-sm border border-slate-100">
          <ShieldAlert size={64} className="text-indigo-500" />
        </div>
        <div className="text-center max-w-md">
          <h2 className="text-2xl font-bold text-slate-800 mb-2">Bienvenue, Super Administrateur</h2>
          <p className="text-slate-500 mb-6">
            Vous n'êtes actuellement assigné à aucun établissement spécifique. Le tableau de bord analytique nécessite un établissement pour afficher des données.
          </p>
          <button
            onClick={() => navigate('/super-admin')}
            className="inline-flex items-center justify-center px-6 py-3 border border-transparent text-sm font-medium rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm transition-all active:scale-95"
          >
            <ShieldAlert size={18} className="mr-2" />
            Accéder à la Console Super Administrateur
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 pb-12 animate-in fade-in duration-500">
      {/* Revenue Breakdown Modal - Dense, Ergonomique et Responsive */}
      <ClassRevenueModal
        isOpen={showRevenueModal}
        onClose={() => setShowRevenueModal(false)}
        data={fullClassRevenue}
        totalCollected={stats.collected}
        hasUSD={stats.collectedUSD > 0 || stats.expectedUSD > 0}
        schoolName={schoolInfo.name}
        terminology={terminology}
      />

      {/* Auditeur d'alertes paie sensibles en temps réel (invisible, retourne null) */}
      <PayrollSensitiveNotificationListener user={user} />

      {/* Header Section - Relatif sur mobile/tablette pour libérer l'espace visuel, fixé à top: 0 sur desktop (lg:) et aligné au dixième de pixel près avec l'en-tête Sidebar */}
      <header 
        id="dashboard-sticky-header"
        className={`relative lg:sticky lg:top-0 z-30 w-full box-border flex items-center min-h-[78px] transition-all duration-300 ease-in-out pl-16 sm:pl-16 lg:pl-6 2xl:pl-8 pr-4 sm:pr-5 lg:pr-6 2xl:pr-8 py-2.5 border-b ${
          isScrolled 
            ? 'bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-slate-200 shadow-md shadow-slate-200/60 dark:shadow-slate-950/40' 
            : 'bg-slate-100/80 dark:bg-slate-900/70 backdrop-blur-md border-slate-200/80 shadow-none'
        }`}
      >
        <div
          id="dashboard-sticky-header-inner"
          className="w-full max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 lg:gap-3.5 xl:gap-5"
        >
          <div className="flex items-center gap-2.5 sm:gap-3.5 flex-1 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 bg-white rounded-2xl shadow-xs border border-slate-200/90 flex items-center justify-center overflow-hidden shrink-0">
              {schoolInfo.logo_url ? (
                <Logo
                  src={schoolInfo.logo_url}
                  alt={schoolInfo.name || 'Logo'}
                  size="sm"
                  className="w-full h-full rounded-2xl shadow-none ring-0 p-1"
                />
              ) : (
                <School size={22} className="text-slate-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h1 
                className={`${schoolNameTypography} text-slate-900 truncate whitespace-nowrap block transition-all`} 
                title={schoolInfo.name}
              >
                {schoolInfo.name}
              </h1>
              
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                {/* User Identity Pill */}
                <div className="inline-flex items-center gap-1.5 sm:gap-2 bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-xl transition-all shadow-2xs shrink-0">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <span 
                    id="dashboard-user-name-display"
                    className="text-[11px] sm:text-xs font-bold text-slate-800 truncate max-w-[130px] sm:max-w-[220px]"
                    title={user.role === UserRole.STUDENT ? studentFormattedFullName : user.full_name}
                  >
                    {user.role === UserRole.STUDENT ? studentFormattedFullName : user.full_name}
                  </span> 
                  <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {roleLabels[user.role] || user.role.replace(/_/g, ' ')}
                  </span>
                  {user.role === UserRole.STUDENT && studentStats.className && (
                    <span className="hidden sm:inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100">
                      {studentStats.className}
                    </span>
                  )}
                </div>

                {/* Modern Academic Session Dropdown Selector */}
                {visibleAcademicYears.length > 0 && (
                  <AcademicSessionPill
                    academicYears={visibleAcademicYears}
                    selectedYearId={selectedYearId}
                    onSelectYear={handleSelectAcademicYear}
                    size="sm"
                    colorScheme="indigo"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 w-full lg:w-auto shrink-0">
            {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY, UserRole.SUPERVISOR, UserRole.ACCOUNTANT].includes(user.role) && (
              <>
                <div className="relative flex-1 lg:w-40 xl:w-52 2xl:w-64 group shrink-0">
                  <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                    {isSearching ? <Loader2 className="h-4 w-4 text-gray-400 animate-spin" /> : <Search className="h-4 w-4 text-gray-400 group-focus-within:text-blue-500 transition-colors" />}
                  </div>
                  <input 
                    type="text"
                    placeholder={`Rechercher...`}
                    className="block w-full pl-8 pr-2.5 py-2 min-h-[38px] sm:min-h-[40px] text-gray-900 border border-gray-200 rounded-xl leading-5 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs sm:text-sm"
                    value={globalSearch}
                    onChange={(e) => {
                      setGlobalSearch(e.target.value);
                      setShowResults(true);
                    }}
                    onFocus={() => setShowResults(true)}
                  />
                  {showResults && globalSearch.length >= 2 && (
                    <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-lg border border-gray-100 overflow-hidden z-50 max-h-[300px] overflow-y-auto custom-scrollbar">
                      {isSearching ? (
                        <div className="p-8 text-center">
                          <RefreshCcw className="animate-spin text-blue-500 mx-auto mb-2" size={24} />
                          <p className="text-sm text-gray-500">Recherche en cours...</p>
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="p-8 text-center space-y-2">
                          <p className="text-sm text-gray-500 italic">Aucun {terminology.student.toLowerCase()} trouvé pour "{globalSearch}"</p>
                          <p className="text-[10px] text-gray-400">Vérifiez l'orthographe ou essayez une partie du nom</p>
                        </div>
                      ) : (
                        <div className="py-2">
                          {searchResults.map(s => (
                            <button 
                              key={s.id} 
                              onClick={() => { 
                                setShowResults(false); 
                                if (canViewFinances) {
                                  navigate('/economat/suivi', { state: { studentId: s.id, academicYearId: s.academic_year_id } }); 
                                } else {
                                  navigate(`/eleves/detail/${s.id}`);
                                }
                              }} 
                              className="w-full flex items-center justify-between px-4 py-3 min-h-[44px] hover:bg-gray-50 transition-colors text-left group"
                            >
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-sm font-bold text-gray-900 group-hover:text-blue-600 transition-colors">{formatStudentName(s.last_name, s.first_name).fullName}</p>
                                  {s.academic_year_label && (
                                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[9px] font-bold rounded-md border ${
                                      s.academic_year_status === 'ACTIVE' 
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-100' 
                                        : s.academic_year_status === 'FUTURE'
                                        ? 'bg-amber-50 text-amber-700 border-amber-100'
                                        : 'bg-slate-50 text-slate-500 border-slate-200'
                                    }`}>
                                      {s.academic_year_label}
                                      {s.academic_year_type === 'INTENSIVE' ? ' (Intensive)' : s.academic_year_type === 'SPECIAL' ? ' (Spéciale)' : ''}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-gray-500 mt-0.5">{s.class?.name || 'Non assigné'} <span className="ml-2 font-mono text-[10px] text-gray-400">Matricule: {s.reference_number || s.id?.substring(0, 8) || ''}</span></p>
                              </div>
                              <ChevronRight size={18} className="text-gray-400 group-hover:text-blue-600 transition-colors" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Bouton Rafraîchir Moderne & Fluide */}
                <button 
                  onClick={() => fetchDashboardStats(true)}
                  disabled={loading}
                  className="inline-flex items-center justify-center px-2.5 sm:px-3 py-2 min-h-[38px] sm:min-h-[40px] bg-white hover:bg-slate-50 border border-slate-200/90 hover:border-indigo-200 hover:text-indigo-600 text-slate-600 rounded-xl shadow-2xs hover:shadow-lg hover:scale-105 transition-all duration-200 disabled:opacity-50 disabled:hover:scale-100 disabled:hover:shadow-none group shrink-0 active:scale-95 cursor-pointer"
                  title="Rafraîchir les données et statistiques du tableau de bord"
                >
                  <RefreshCcw size={15} className={`stroke-[2.2] transition-transform duration-500 ${loading ? 'animate-spin text-indigo-600' : 'group-hover:rotate-180'}`} />
                  <span className="hidden 2xl:inline-block ml-1.5 text-xs font-bold text-slate-700 group-hover:text-indigo-600">Actualiser</span>
                </button>

                <button 
                  onClick={() => navigate('/eleves/ajouter')}
                  className="inline-flex items-center justify-center px-3 sm:px-3.5 py-2 min-h-[38px] sm:min-h-[40px] border border-transparent text-xs sm:text-sm font-semibold rounded-xl text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-all active:scale-95 whitespace-nowrap shrink-0"
                >
                  <UserPlus size={16} className="mr-1.5" />
                  {terminology.enrollment}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area - Encart max-w-7xl avec espacement standard international optimisé */}
      <div className="max-w-7xl mx-auto px-4 sm:px-5 lg:px-6 2xl:px-8 pt-3 sm:pt-3.5 lg:pt-4 flex flex-col gap-4 sm:gap-5 lg:gap-6">
        {/* System & Notification Banners - Masqué automatiquement sans espace fantôme si aucun bandeau actif */}
        <div className="flex flex-col gap-3 empty:hidden [&:not(:has(>*))]:hidden">
          {(!isOnline || cacheMeta.isStale) && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-amber-50 border border-amber-200/90 text-amber-900 rounded-xl shadow-2xs text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                <span className="font-semibold">
                  {!isOnline
                    ? 'Mode hors-ligne : données locales affichées instantanément sans blocage.'
                    : 'Signal réseau ralenti : affichage des dernières données sauvegardées en attendant la mise à jour.'}
                  {cacheMeta.updatedAt && (
                    <span className="ml-1.5 font-normal text-amber-700">
                      (Sauvegarde : {new Date(cacheMeta.updatedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })})
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fetchDashboardStats(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-amber-100/60 text-amber-900 border border-amber-300/80 rounded-lg font-bold transition-colors cursor-pointer"
                >
                  <RefreshCcw size={12} />
                  Réessayer
                </button>
                {canOpenOfflineVault && (
                  <button
                    type="button"
                    onClick={() => navigate('/offline')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-bold transition-colors cursor-pointer"
                  >
                    Coffre Hors-ligne
                  </button>
                )}
              </div>
            </div>
          )}
          <NotificationBanner userId={user.id} schoolId={user.school_id || ''} />
          <AutonomousAdminWarningBanner user={user} />
          <AiQuotaAlertBanner user={user} />
        </div>

        {/* Security Recommendation Banner */}
        {showSecurityBanner && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6 relative overflow-hidden group"
          >
            <div className="absolute top-0 right-0 p-2">
              <button 
                onClick={handleCloseSecurityBanner}
                className="p-1.5 text-amber-400 hover:text-amber-600 hover:bg-amber-100 rounded-xl transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col md:flex-row items-center gap-6">
              <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center shrink-0 shadow-inner group-hover:scale-110 transition-transform duration-500">
                <ShieldCheck size={32} />
              </div>
              <div className="text-center md:text-left space-y-1">
                <h3 className="text-lg font-black text-amber-900 tracking-tight flex items-center justify-center md:justify-start gap-2">
                  Sécurité Recommandée
                  <span className="px-2 py-0.5 bg-amber-200 text-amber-700 text-[10px] uppercase font-bold rounded-full">Haute Priorité</span>
                </h3>
                <p className="text-amber-700 font-medium text-sm max-w-xl leading-relaxed">
                  En tant qu'utilisateur avec un rôle sensible, nous vous recommandons fortement d'activer l'authentification à double facteur (2FA) pour protéger l'accès à vos données financières et institutionnelles.
                </p>
              </div>
            </div>
            
            <div className="shrink-0 w-full md:w-auto">
              <button 
                onClick={() => navigate('/settings/ecole')}
                className="w-full md:w-auto px-6 py-3 bg-amber-600 text-white rounded-xl font-bold text-sm shadow-lg shadow-amber-600/20 hover:bg-amber-700 hover:shadow-xl transition-all active:scale-95"
              >
                Sécuriser mon compte
              </button>
            </div>

            {/* Decorative elements */}
            <div className="absolute -bottom-6 -right-6 w-24 h-24 bg-amber-200/20 rounded-full blur-2xl pointer-events-none" />
          </motion.div>
        )}

      {otherSessionNotice && canViewFinances && (() => {
        const noticeKey = `${otherSessionNotice.currentYearId}_${otherSessionNotice.primaryYearId}_${otherSessionNotice.count}_${Math.round(otherSessionNotice.totalHTG)}`;
        if (dismissedOtherNoticeKey === noticeKey) return null;
        const isPastArrears = Boolean(otherSessionNotice.isPastArrearsSettlement);
        const isViewingOlder = Boolean(otherSessionNotice.isViewingOlderThanSource);
        const isCalmNotice = isPastArrears || isViewingOlder;
        const eligibleCount = otherSessionNotice.transactions.filter(tx => tx.isEnrolledInTargetYear !== false).length;
        const verb = otherSessionNotice.count > 1 ? 'concernent' : 'concerne';
        return (
          <div className={`${isCalmNotice ? 'bg-slate-50/95 border-slate-200' : 'bg-amber-50/90 border-amber-200'} border rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs`}>
            <div className={`flex items-start sm:items-center gap-2.5 text-xs ${isCalmNotice ? 'text-slate-800' : 'text-amber-950'}`}>
              {isPastArrears ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
              ) : isViewingOlder ? (
                <Info size={16} className="text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <p className="font-medium leading-relaxed">
                {isPastArrears ? (
                  <>
                    <strong className="font-black">
                      {otherSessionNotice.count} règlement{otherSessionNotice.count > 1 ? 's' : ''} d'arriéré{otherSessionNotice.count > 1 ? 's' : ''} ({Math.round(otherSessionNotice.totalHTG).toLocaleString('fr-FR')} HTG)
                    </strong>{' '}
                    comptabilisé{otherSessionNotice.count > 1 ? 's' : ''} sur la session antérieure <strong className="font-black">{otherSessionNotice.primaryYearLabel}</strong> (isolé{otherSessionNotice.count > 1 ? 's' : ''} de {otherSessionNotice.currentYearLabel}).
                  </>
                ) : isViewingOlder ? (
                  <>
                    <strong className="font-black">
                      {otherSessionNotice.count} encaissement{otherSessionNotice.count > 1 ? 's' : ''} récent{otherSessionNotice.count > 1 ? 's' : ''} ({Math.round(otherSessionNotice.totalHTG).toLocaleString('fr-FR')} HTG)
                    </strong>{' '}
                    {otherSessionNotice.count > 1 ? 'appartiennent' : 'appartient'} à la session <strong className="font-black">{otherSessionNotice.primaryYearLabel}</strong> et {otherSessionNotice.count > 1 ? 'restent isolés' : 'reste isolé'} de l'archive <strong className="font-black">{otherSessionNotice.currentYearLabel}</strong>.
                  </>
                ) : (
                  <>
                    <strong className="font-black">
                      {otherSessionNotice.count} encaissement{otherSessionNotice.count > 1 ? 's' : ''} récent{otherSessionNotice.count > 1 ? 's' : ''} ({Math.round(otherSessionNotice.totalHTG).toLocaleString('fr-FR')} HTG)
                    </strong>{' '}
                    {verb} la session <strong className="font-black">{otherSessionNotice.primaryYearLabel}</strong>. La vue actuelle isole uniquement la session <strong className="font-black">{otherSessionNotice.currentYearLabel}</strong>.
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!isPastArrears && !isViewingOlder && eligibleCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const eligibleTxs = otherSessionNotice.transactions.filter(tx => tx.isEnrolledInTargetYear !== false);
                    const initialKeys = eligibleTxs.length === 1
                      ? [`${eligibleTxs[0].isSupply ? 'sup' : 'pay'}-${eligibleTxs[0].id}`]
                      : [];
                    setSelectedReassignKeys(initialKeys);
                    setReassignSearchQuery('');
                    setIsReassignModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition-colors cursor-pointer shadow-xs"
                >
                  <CheckCircle2 size={13} />
                  <span>Rattacher à {otherSessionNotice.currentYearLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectAcademicYear(otherSessionNotice.primaryYearId)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-white text-xs font-black rounded-xl transition-colors cursor-pointer shadow-xs ${isCalmNotice ? 'bg-slate-800 hover:bg-slate-900' : 'bg-amber-600 hover:bg-amber-700'}`}
              >
                <span>Voir {otherSessionNotice.primaryYearLabel}</span>
                <ArrowRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setDismissedOtherNoticeKey(noticeKey);
                  try {
                    sessionStorage.setItem('edunova_dismissed_other_session_notice', noticeKey);
                  } catch {}
                }}
                className="inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white/80 rounded-xl transition-colors cursor-pointer"
                title="Masquer cette notification"
                aria-label="Masquer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Stats Grid */}
      {canViewFinances ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4 xl:gap-3.5 2xl:gap-4.5 min-[1920px]:gap-6">
          {/* Card 1: Recettes Effectives */}
          <div className="bg-white rounded-3xl p-4 sm:p-4.5 xl:p-4 2xl:p-5 min-[1920px]:p-6 shadow-sm border border-slate-100 hover:border-slate-200/80 hover:shadow-md transition-all duration-300 flex flex-col justify-between relative group min-w-0">
            <div className="flex items-center justify-between gap-2 mb-2.5 min-[1920px]:mb-4">
              <div className="flex items-center gap-2 sm:gap-2.5 min-[1920px]:gap-3 min-w-0 flex-1">
                <div className="p-2 sm:p-2.5 min-[1920px]:p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-100/60 shadow-xs shrink-0">
                  <TrendingUp size={18} className="stroke-[2.2] min-[1920px]:w-5 min-[1920px]:h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm 2xl:text-base font-black text-slate-800 tracking-tight leading-tight">Recettes Effectives</h3>
                  <p className="text-[9px] sm:text-[10px] 2xl:text-xs font-semibold text-slate-400 uppercase tracking-wider">Encaissements réels</p>
                </div>
              </div>
              <button 
                onClick={() => setShowRevenueModal(true)}
                className="p-1.5 sm:p-2 min-[1920px]:p-2.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50/70 rounded-xl transition-all border border-transparent hover:border-indigo-100/80 shrink-0 cursor-pointer"
                title="Voir détails par classe"
              >
                <Layers size={15} className="min-[1920px]:w-4.5 min-[1920px]:h-4.5" />
              </button>
            </div>

            <div className="mt-auto pt-0.5">
              <div className="flex items-baseline justify-between gap-1.5 mb-1.5 min-[1920px]:mb-2.5 flex-nowrap min-w-0">
                <p className="text-lg sm:text-xl xl:text-xl 2xl:text-2xl min-[1920px]:text-[1.85rem] font-black text-slate-900 tracking-tight leading-none truncate tabular-nums" title={stats.collected.toLocaleString()}>
                  {stats.collected.toLocaleString()}
                </p>
                <span className="text-[9px] sm:text-[10px] 2xl:text-[11px] min-[1920px]:text-xs font-black text-slate-500 uppercase tracking-wider bg-slate-100/80 px-1.5 py-0.5 min-[1920px]:px-2 min-[1920px]:py-1 rounded-md border border-slate-200/50 shrink-0 whitespace-nowrap">
                  HTG{(stats.collectedUSD > 0 || stats.expectedUSD > 0) ? " eq." : ""}
                </span>
              </div>

              {(stats.collectedUSD > 0 || stats.expectedUSD > 0) && (
                <div className="flex items-center gap-1.5 text-[9.5px] sm:text-[10.5px] min-[1920px]:text-xs font-bold text-slate-400 mb-2 min-[1920px]:mb-3 flex-wrap">
                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-100/50 whitespace-nowrap">
                    {stats.collectedHTG.toLocaleString()} HTG
                  </span>
                  <span className="text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-100/50 whitespace-nowrap">
                    ${stats.collectedUSD.toLocaleString()} USD
                  </span>
                </div>
              )}

              {/* Visual mini breakdown bar */}
              {stats.collected > 0 && (
                <div className="w-full h-1.5 min-[1920px]:h-2 bg-slate-100 rounded-full overflow-hidden flex my-2 min-[1920px]:my-3 shadow-inner">
                  <div 
                    className="bg-emerald-500 h-full transition-all duration-500" 
                    style={{ width: `${Math.min(100, (stats.collectedInscription / stats.collected) * 100)}%` }} 
                    title="Inscription"
                  />
                  <div 
                    className="bg-indigo-500 h-full transition-all duration-500" 
                    style={{ width: `${Math.min(100, (stats.collectedScolarite / stats.collected) * 100)}%` }} 
                    title={terminology.tuition}
                  />
                  {(stats.collectedCampaigns || 0) > 0 && (
                    <div 
                      className="bg-violet-500 h-full transition-all duration-500" 
                      style={{ width: `${Math.min(100, ((stats.collectedCampaigns || 0) / stats.collected) * 100)}%` }} 
                      title={stats.campaignNames?.length === 1 ? `Campagne : ${stats.campaignNames[0]}` : 'Campagnes'}
                    />
                  )}
                  {stats.collectedDivers > 0 && (
                    <div 
                      className="bg-amber-500 h-full transition-all duration-500" 
                      style={{ width: `${Math.min(100, (stats.collectedDivers / stats.collected) * 100)}%` }} 
                      title="Frais Divers"
                    />
                  )}
                  {stats.collectedSupplies > 0 && (
                    <div 
                      className="bg-teal-500 h-full transition-all duration-500" 
                      style={{ width: `${Math.min(100, (stats.collectedSupplies / stats.collected) * 100)}%` }} 
                      title="Fournitures (Économat)"
                    />
                  )}
                </div>
              )}

              <div className="flex flex-col gap-0.5 min-[1920px]:gap-1 pt-1.5 min-[1920px]:pt-2 border-t border-slate-100/80">
                <button
                  type="button"
                  onClick={() => stats.collectedInscription > 0 && setActiveRevenueModal('inscription')}
                  className={`flex justify-between items-baseline gap-1.5 text-xs min-[1920px]:text-sm rounded-lg px-1 -mx-1 py-0.5 transition-colors text-left ${stats.collectedInscription > 0 ? 'hover:bg-emerald-50/70 cursor-pointer' : 'cursor-default'}`}
                  title={stats.collectedInscription > 0 ? "Cliquer pour voir le détail des frais d'inscription" : undefined}
                >
                  <div className="flex items-center gap-1.5 text-slate-500 font-medium whitespace-nowrap shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                    <span className="text-[10.5px] sm:text-xs min-[1920px]:text-sm">Inscription :</span>
                  </div>
                  <div className="text-right flex items-baseline gap-1 justify-end min-w-0">
                    <span className="font-bold text-slate-800 text-[10.5px] sm:text-xs min-[1920px]:text-sm whitespace-nowrap tabular-nums">{stats.collectedInscription.toLocaleString()} G</span>
                    {stats.collectedInscriptionUSD > 0 && (
                      <span className="text-[9px] min-[1920px]:text-xs text-slate-400 font-mono whitespace-nowrap">
                        (${stats.collectedInscriptionUSD.toLocaleString()})
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => stats.collectedScolarite > 0 && setActiveRevenueModal('scolarite')}
                  className={`flex justify-between items-baseline gap-1.5 text-xs min-[1920px]:text-sm rounded-lg px-1 -mx-1 py-0.5 transition-colors text-left min-w-0 ${stats.collectedScolarite > 0 ? 'hover:bg-indigo-50/70 cursor-pointer' : 'cursor-default'}`}
                  title={stats.collectedScolarite > 0 ? `Cliquer pour voir le détail — ${terminology.tuition}` : undefined}
                >
                  <div className="flex items-center gap-1.5 text-slate-500 font-medium min-w-0 flex-1">
                    <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0"></span>
                    <span className="text-[10.5px] sm:text-xs min-[1920px]:text-sm truncate">{terminology.tuition} :</span>
                  </div>
                  <div className="text-right flex items-baseline gap-1 justify-end shrink-0">
                    <span className="font-bold text-slate-800 text-[10.5px] sm:text-xs min-[1920px]:text-sm whitespace-nowrap tabular-nums">{stats.collectedScolarite.toLocaleString()} G</span>
                    {stats.collectedScolariteUSD > 0 && (
                      <span className="text-[9px] min-[1920px]:text-xs text-slate-400 font-mono whitespace-nowrap">
                        (${stats.collectedScolariteUSD.toLocaleString()})
                      </span>
                    )}
                  </div>
                </button>

                {(stats.collectedCampaigns || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveRevenueModal('campaigns')}
                    className="flex justify-between items-baseline gap-1.5 text-xs min-[1920px]:text-sm rounded-lg px-1 -mx-1 py-0.5 transition-colors text-left hover:bg-violet-50/90 cursor-pointer group/camp min-w-0"
                    title={stats.campaignNames?.length === 1 ? `Campagne : ${stats.campaignNames[0]} — Cliquer pour voir le détail` : 'Cliquer pour voir le détail des campagnes'}
                  >
                    <div className="flex items-center gap-1.5 text-slate-500 font-medium min-w-0 flex-1">
                      <span className="w-2 h-2 rounded-full bg-violet-500 shrink-0"></span>
                      <span className="text-[10.5px] sm:text-xs min-[1920px]:text-sm truncate group-hover/camp:text-violet-700 group-hover/camp:underline">
                        {stats.campaignNames?.length === 1 ? `${stats.campaignNames[0]} :` : 'Campagnes :'}
                      </span>
                    </div>
                    <div className="text-right flex items-baseline gap-1 justify-end shrink-0">
                      <span className="font-bold text-slate-800 text-[10.5px] sm:text-xs min-[1920px]:text-sm whitespace-nowrap tabular-nums">
                        {(stats.collectedCampaigns || 0).toLocaleString()} G
                      </span>
                      {(stats.collectedCampaignsUSD || 0) > 0 && (
                        <span className="text-[8.5px] sm:text-[9px] min-[1920px]:text-xs text-slate-400 font-mono whitespace-nowrap">
                          (${stats.collectedCampaignsUSD})
                        </span>
                      )}
                    </div>
                  </button>
                )}

                {(stats.collectedDivers > 0 || stats.hasMiscFeeInActivePlans) && (
                  <button
                    type="button"
                    onClick={() => stats.collectedDivers > 0 && setActiveRevenueModal('divers')}
                    className={`flex justify-between items-baseline gap-1.5 text-xs min-[1920px]:text-sm rounded-lg px-1 -mx-1 py-0.5 transition-colors text-left ${stats.collectedDivers > 0 ? 'hover:bg-amber-50/90 cursor-pointer group/rev' : 'cursor-default'}`}
                    title={stats.collectedDivers > 0 ? `Cliquer pour identifier ${terminology.student.toLowerCase()}, ${terminology.option.toLowerCase()} et origine` : 'Frais Divers configurés dans le Plan Tarifaire de cette session'}
                  >
                    <div className="flex items-center gap-1.5 text-slate-500 font-medium whitespace-nowrap shrink-0">
                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
                      <span className={`text-[10.5px] sm:text-xs min-[1920px]:text-sm ${stats.collectedDivers > 0 ? 'group-hover/rev:text-amber-700 group-hover/rev:underline' : ''}`}>
                        Frais Divers :
                      </span>
                    </div>
                    <div className="text-right flex items-baseline gap-1 justify-end min-w-0">
                      <span className="font-bold text-slate-800 text-[10.5px] sm:text-xs min-[1920px]:text-sm whitespace-nowrap tabular-nums">
                        {stats.collectedDivers.toLocaleString()} G
                      </span>
                      {stats.collectedDiversUSD > 0 && (
                        <span className="text-[8.5px] sm:text-[9px] min-[1920px]:text-xs text-slate-400 font-mono whitespace-nowrap">
                          (${stats.collectedDiversUSD})
                        </span>
                      )}
                    </div>
                  </button>
                )}

                {(stats.collectedSupplies > 0 || ((stats.collectedCampaigns || 0) === 0 && stats.collectedDivers === 0 && !stats.hasMiscFeeInActivePlans)) && (
                  <button
                    type="button"
                    onClick={() => stats.collectedSupplies > 0 && setActiveRevenueModal('supplies')}
                    className={`flex justify-between items-baseline gap-1.5 text-xs min-[1920px]:text-sm rounded-lg px-1 -mx-1 py-0.5 transition-colors text-left ${stats.collectedSupplies > 0 ? 'hover:bg-teal-50/90 cursor-pointer group/sup' : 'cursor-default'}`}
                    title={stats.collectedSupplies > 0 ? 'Cliquer pour voir le détail des fournitures (Économat)' : undefined}
                  >
                    <div className="flex items-center gap-1.5 text-slate-500 font-medium whitespace-nowrap shrink-0">
                      <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0"></span>
                      <span className={`text-[10.5px] sm:text-xs min-[1920px]:text-sm ${stats.collectedSupplies > 0 ? 'group-hover/sup:text-teal-700 group-hover/sup:underline' : ''}`}>
                        Fournitures :
                      </span>
                    </div>
                    <div className="text-right flex items-baseline gap-1 justify-end min-w-0">
                      <span className="font-bold text-slate-800 text-[10.5px] sm:text-xs min-[1920px]:text-sm whitespace-nowrap tabular-nums">
                        {stats.collectedSupplies.toLocaleString()} G
                      </span>
                      {stats.collectedSuppliesUSD > 0 && (
                        <span className="text-[8.5px] sm:text-[9px] min-[1920px]:text-xs text-slate-400 font-mono whitespace-nowrap">
                          (${stats.collectedSuppliesUSD})
                        </span>
                      )}
                    </div>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Revenue Breakdown Drilldown Modal */}
          {activeRevenueModal && (() => {
            const modalMeta = {
              inscription: {
                title: "Détail — Frais d'Inscription",
                total: stats.collectedInscription,
                badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
              },
              scolarite: {
                title: `Détail — ${terminology.tuition}`,
                total: stats.collectedScolarite,
                badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
              },
              campaigns: {
                title: stats.campaignNames?.length === 1
                  ? `Détail — Campagne : ${stats.campaignNames[0]}`
                  : 'Détail — Campagnes & Cotisations',
                total: stats.collectedCampaigns || 0,
                badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
              },
              divers: {
                title: 'Détail — Frais Divers',
                total: stats.collectedDivers,
                badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
              },
              supplies: {
                title: 'Détail — Fournitures (Économat)',
                total: stats.collectedSupplies,
                badgeClass: 'bg-teal-50 text-teal-800 border-teal-200/80',
              },
            }[activeRevenueModal];
            const items = revenueBreakdown[activeRevenueModal] || [];
            const outOfPlanCount = items.filter((it: any) => it.isOutOfPlan).length;

            return (
              <div
                className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-3 sm:p-4"
                onClick={() => setActiveRevenueModal(null)}
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="p-3.5 sm:p-5 border-b border-slate-100 flex items-start sm:items-center justify-between gap-3 shrink-0">
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight break-words">
                        {modalMeta.title}
                      </h3>
                      <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                        Session {schoolInfo.activeYearName || activeAcademicYear?.label || 'en cours'} • {items.length} transaction{items.length > 1 ? 's' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveRevenueModal(null)}
                      className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-colors shrink-0 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {outOfPlanCount > 0 && activeRevenueModal === 'divers' && (
                    <div className="mx-3.5 sm:mx-5 mt-3 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-[11px] font-semibold flex items-start gap-2 shrink-0">
                      <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {outOfPlanCount} paiement{outOfPlanCount > 1 ? 's' : ''} « Frais Divers » enregistré{outOfPlanCount > 1 ? 's' : ''} sur une {(terminology.option || 'classe').toLowerCase()} sans frais divers configuré dans le Plan Tarifaire de cette session.
                      </span>
                    </div>
                  )}

                  <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-2.5">
                    {items.length > 0 ? items.map((item: any) => (
                      <div key={`${item.isSupply ? 'sup' : 'pay'}-${item.id}`} className="p-3.5 bg-slate-50 border border-slate-100 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">{item.studentName}</span>
                            {item.referenceNumber && (
                              <span className="text-[10px] font-mono text-slate-400">{item.referenceNumber}</span>
                            )}
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${modalMeta.badgeClass}`}>
                              {item.className}
                            </span>
                            {item.isOutOfPlan && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                Hors Plan Tarifaire
                              </span>
                            )}
                            {item.isCampaign && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 text-violet-700 border border-violet-200">
                                Campagne
                              </span>
                            )}
                            {item.isOrphanCampaign && (
                              <span
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                                title="Aucune campagne active rattachée sur cette session (campagne supprimée ou d'une autre année académique)"
                              >
                                Hors session / Supprimée
                              </span>
                            )}
                            {item.isSupply && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                                Boutique Économat
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 font-medium">
                            {item.nature} {item.feeType ? `(${item.feeType})` : ''} • {item.paymentMethod}
                            {item.createdAt ? ` • ${new Date(item.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400">{item.ref}</p>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0">
                          <span className="text-sm font-black text-slate-900 tabular-nums whitespace-nowrap">
                            {Number(item.amountHTG || 0).toLocaleString()} G
                          </span>
                          {item.currency === 'USD' && (
                            <span className="text-[10px] font-mono text-blue-600 font-bold">(${item.rawAmount} USD)</span>
                          )}
                          {item.studentId && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetYearId = activeAcademicYear?.id || undefined;
                                setActiveRevenueModal(null);
                                if (item.isOrphanCampaign) {
                                  navigate(`/eleves/${encodeURIComponent(item.studentId)}`);
                                  return;
                                }
                                navigate(
                                  `/economat/releves?studentId=${encodeURIComponent(item.studentId)}&tab=generator${targetYearId ? `&academicYearId=${encodeURIComponent(targetYearId)}` : ''}`,
                                  { state: { studentId: item.studentId, academicYearId: targetYearId } }
                                );
                              }}
                              className="text-[10.5px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                            >
                              {item.isOrphanCampaign ? 'Rattacher sur la fiche →' : 'Voir relevé →'}
                            </button>
                          )}
                        </div>
                      </div>
                    )) : (
                      <p className="text-center text-xs text-slate-400 py-8">
                        Aucune transaction chargée. Rafraîchissez le tableau de bord pour actualiser la liste.
                      </p>
                    )}
                  </div>

                  <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div>
                      <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">Total catégorie</span>
                      <span className="text-base font-black text-slate-900 tabular-nums">{modalMeta.total.toLocaleString()} HTG</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetRoute =
                          activeRevenueModal === 'supplies'
                            ? '/economat/fournitures'
                            : activeRevenueModal === 'campaigns'
                              ? '/economat/frais-occasionnels'
                              : '/economat/liste';
                        setActiveRevenueModal(null);
                        navigate(targetRoute);
                      }}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      {activeRevenueModal === 'supplies'
                        ? 'Ouvrir Boutique & Fournitures'
                        : activeRevenueModal === 'campaigns'
                          ? 'Gérer Campagnes & Cotisations'
                          : 'Ouvrir Registre & Validations'}
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}

          {/* Card 2: Objectif Annuel & Taux de Recouvrement */}
          <div className="bg-white rounded-3xl p-4 sm:p-4.5 xl:p-4 2xl:p-5 min-[1920px]:p-6 shadow-sm border border-slate-100 hover:border-slate-200/80 hover:shadow-md transition-all duration-300 flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-2 mb-2.5 min-[1920px]:mb-4">
              <div className="flex items-center gap-2 sm:gap-2.5 min-[1920px]:gap-3 min-w-0 flex-1">
                <div className="p-2 sm:p-2.5 min-[1920px]:p-3 bg-blue-50 text-blue-600 rounded-2xl border border-blue-100/60 shadow-xs shrink-0">
                  <CreditCard size={18} className="stroke-[2.2] min-[1920px]:w-5 min-[1920px]:h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm 2xl:text-base font-black text-slate-800 tracking-tight leading-tight">Objectif Annuel</h3>
                  <p className="text-[9px] sm:text-[10px] 2xl:text-xs font-semibold text-slate-400 uppercase tracking-wider">Prévisionnel global</p>
                </div>
              </div>
              <span className="text-[9px] sm:text-[10px] 2xl:text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100/60 shrink-0">
                Budget
              </span>
            </div>

            <div className="mt-auto pt-0.5">
              <div className="flex items-baseline justify-between gap-1.5 mb-1.5 min-[1920px]:mb-2.5 flex-nowrap min-w-0">
                <p className="text-lg sm:text-xl xl:text-xl 2xl:text-2xl min-[1920px]:text-[1.85rem] font-black text-slate-900 tracking-tight leading-none truncate tabular-nums" title={stats.expected.toLocaleString()}>
                  {stats.expected.toLocaleString()}
                </p>
                <span className="text-[9px] sm:text-[10px] 2xl:text-[11px] min-[1920px]:text-xs font-black text-slate-500 uppercase tracking-wider bg-slate-100/80 px-1.5 py-0.5 min-[1920px]:px-2 min-[1920px]:py-1 rounded-md border border-slate-200/50 shrink-0 whitespace-nowrap">
                  HTG{(stats.collectedUSD > 0 || stats.expectedUSD > 0) ? " eq." : ""}
                </span>
              </div>

              {(stats.collectedUSD > 0 || stats.expectedUSD > 0) && (
                <div className="flex items-center gap-1.5 text-[9.5px] sm:text-[10.5px] min-[1920px]:text-xs font-bold text-slate-400 mb-2 min-[1920px]:mb-3 flex-wrap">
                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-100/50 whitespace-nowrap">
                    {stats.expectedHTG.toLocaleString()} HTG
                  </span>
                  <span className="text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-100/50 whitespace-nowrap">
                    ${stats.expectedUSD.toLocaleString()} USD
                  </span>
                </div>
              )}

              {/* Recovery Progress Gauge */}
              <div className="space-y-2 min-[1920px]:space-y-3 pt-1.5 min-[1920px]:pt-2.5 border-t border-slate-100/80">
                <div>
                  <div className="flex justify-between items-center text-xs min-[1920px]:text-sm mb-1">
                    <span className="font-semibold text-slate-600 flex items-center gap-1 text-[10.5px] sm:text-xs min-[1920px]:text-sm">
                      <ArrowUpRight size={13} className="text-blue-600 shrink-0 min-[1920px]:w-4 min-[1920px]:h-4" />
                      <span>Taux de Recouvrement</span>
                    </span>
                    <span className="font-black text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10.5px] min-[1920px]:text-xs border border-blue-100/50 shrink-0">
                      {stats.expected > 0 ? ((stats.collectedTuition/stats.expected)*100).toFixed(1) : 0}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-1.5 sm:h-2 min-[1920px]:h-2.5 overflow-hidden shadow-inner">
                    <div 
                      className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 transition-all duration-700"
                      style={{ width: `${Math.min(100, stats.expected > 0 ? (stats.collectedTuition/stats.expected)*100 : 0)}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center text-xs min-[1920px]:text-sm mb-1">
                    <span className="font-semibold text-slate-600 flex items-center gap-1 text-[10.5px] sm:text-xs min-[1920px]:text-sm">
                      <ShoppingCart size={12} className="text-emerald-600 shrink-0 min-[1920px]:w-3.5 min-[1920px]:h-3.5" />
                      <span>Pénétration Économat</span>
                    </span>
                    <span className="font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md text-[9.5px] sm:text-[10.5px] min-[1920px]:text-xs border border-emerald-100/50 shrink-0">
                      {stats.economatPenetration.toFixed(1)}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-1.5 sm:h-2 min-[1920px]:h-2.5 overflow-hidden shadow-inner">
                    <div 
                      className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 transition-all duration-700"
                      style={{ width: `${Math.min(100, stats.economatPenetration)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Charges Mensuelles */}
          <div 
            onClick={() => setIsPayrollModalOpen(true)}
            className="bg-white rounded-3xl p-4 sm:p-4.5 xl:p-4 2xl:p-5 min-[1920px]:p-6 shadow-sm border border-slate-100 hover:border-rose-200/80 hover:shadow-md transition-all duration-300 flex flex-col justify-between cursor-pointer group min-w-0"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5 min-[1920px]:mb-4">
              <div className="flex items-center gap-2 sm:gap-2.5 min-[1920px]:gap-3 min-w-0 flex-1">
                <div className="p-2 sm:p-2.5 min-[1920px]:p-3 bg-rose-50 text-rose-600 rounded-2xl border border-rose-100/60 shadow-xs group-hover:scale-105 transition-transform shrink-0">
                  <TrendingDown size={18} className="stroke-[2.2] min-[1920px]:w-5 min-[1920px]:h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm 2xl:text-base font-black text-slate-800 tracking-tight leading-tight">Charges Salariales</h3>
                  <p className="text-[9px] sm:text-[10px] 2xl:text-xs font-semibold text-slate-400 uppercase tracking-wider">Masse salariale</p>
                </div>
              </div>
              <span className="text-[9px] sm:text-[10px] 2xl:text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-100/60 shrink-0">
                Mensuel
              </span>
            </div>

            <div className="mt-auto pt-0.5">
              <div className="flex items-baseline justify-between gap-1.5 mb-1 flex-nowrap min-w-0">
                <p className="text-lg sm:text-xl xl:text-xl 2xl:text-2xl min-[1920px]:text-[1.85rem] font-black text-slate-900 tracking-tight leading-none truncate tabular-nums" title={`${stats.payroll.toLocaleString()} HTG`}>
                  {stats.payroll.toLocaleString()}
                </p>
                <span className="text-[9px] sm:text-[10px] 2xl:text-[11px] min-[1920px]:text-xs font-black text-slate-500 uppercase tracking-wider bg-slate-100/80 px-1.5 py-0.5 min-[1920px]:px-2 min-[1920px]:py-1 rounded-md border border-slate-200/50 shrink-0 whitespace-nowrap">
                  HTG
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] min-[1920px]:text-xs font-medium text-slate-400 mb-2.5 min-[1920px]:mb-3.5 truncate" title="Charges mensuelles estimées">Charges mensuelles estimées</p>

              <div className="pt-2 min-[1920px]:pt-2.5 border-t border-slate-100/80 flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] min-[1920px]:text-xs font-bold text-rose-600 bg-rose-50 px-2 sm:px-2.5 min-[1920px]:px-3 py-0.5 sm:py-1 rounded-xl border border-rose-100/60 group-hover:bg-rose-100 transition-colors flex items-center gap-1 shrink-0 whitespace-nowrap">
                  Voir détails <ChevronRight size={11} className="group-hover:translate-x-0.5 transition-transform shrink-0 min-[1920px]:w-3.5 min-[1920px]:h-3.5" />
                </span>
                {pendingReconductionList.length > 0 ? (
                  <span className="text-[8.5px] sm:text-[9.5px] min-[1920px]:text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200/70 shrink-0 whitespace-nowrap">
                    {pendingReconductionList.length} à reconduire
                  </span>
                ) : (
                  <span className="text-[8.5px] sm:text-[9.5px] min-[1920px]:text-xs font-bold text-slate-400 uppercase tracking-wider shrink-0 whitespace-nowrap">Payroll actif</span>
                )}
              </div>
            </div>
          </div>

          {/* Payroll Breakdown Modal */}
          {isPayrollModalOpen && (() => {
            const permanentMembers = payrollBreakdown.filter((m) => m.isPermanent);
            const nonPermanentMembers = payrollBreakdown.filter((m) => !m.isPermanent);
            const permanentTotal = permanentMembers.reduce((sum, m) => sum + Number(m.total || 0), 0);
            const nonPermanentTotal = nonPermanentMembers.reduce((sum, m) => sum + Number(m.total || 0), 0);

            return (
              <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setIsPayrollModalOpen(false)}>
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 15 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="p-4 sm:p-6 border-b border-slate-100 flex items-start sm:items-center justify-between bg-gradient-to-r from-rose-500/5 to-rose-600/0 gap-4 shrink-0">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <div className="p-2 sm:p-2.5 bg-rose-50 text-rose-600 rounded-lg sm:rounded-xl shrink-0">
                        <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-800 uppercase tracking-wide leading-tight mb-0.5">Masse Salariale</h3>
                        <p className="text-[10px] sm:text-xs text-slate-500 font-medium leading-snug">
                          Projection mensuelle • Année {schoolInfo.activeYearName || activeAcademicYear?.label || 'en cours'}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setIsPayrollModalOpen(false)}
                      className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-colors shrink-0 -mt-1 sm:mt-0"
                    >
                      <X className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  </div>

                  {/* Permanent vs Non-Permanent Summary */}
                  <div className="px-4 sm:px-6 pt-4 pb-2 grid grid-cols-2 gap-2.5 shrink-0">
                    <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/70">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">Permanents</span>
                        <span className="text-[10px] font-black text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                          {permanentMembers.length}
                        </span>
                      </div>
                      <p className="text-sm font-black text-slate-900 tabular-nums">{permanentTotal.toLocaleString()} HTG</p>
                    </div>
                    <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200/70">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">Non-Permanents</span>
                        <span className="text-[10px] font-black text-amber-800 bg-white px-2 py-0.5 rounded-full border border-amber-200">
                          {nonPermanentMembers.length}
                        </span>
                      </div>
                      <p className="text-sm font-black text-slate-900 tabular-nums">{nonPermanentTotal.toLocaleString()} HTG</p>
                    </div>
                  </div>

                  <div className="p-4 sm:p-6 pt-2 flex-1 overflow-y-auto space-y-3 sm:space-y-4">
                    {payrollBreakdown.length > 0 ? (
                      <div className="space-y-3">
                        {payrollBreakdown.map((member, idx) => {
                          const cInfo = getContractDisplayInfo(member);
                          return (
                            <div key={member.id || idx} className="p-4 bg-slate-50 border border-slate-100 rounded-2xl flex flex-col gap-2.5">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-sm font-bold text-slate-800">{member.name}</p>
                                    <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold ${cInfo.badgeClass}`}>
                                      {cInfo.shortLabel}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">{member.role}</p>
                                </div>
                                <span className="text-sm font-black text-slate-900 whitespace-nowrap tabular-nums">{member.total.toLocaleString()} HTG</span>
                              </div>

                              <div className="border-t border-slate-200/60 pt-2 flex flex-col gap-1 text-[11px] text-slate-500 font-medium">
                                {member.baseSalary > 0 && (
                                  <div className="flex justify-between">
                                    <span>Salaire de base ({member.pay_type}) :</span>
                                    <span className="font-semibold text-slate-700">{member.baseSalary.toLocaleString()} HTG</span>
                                  </div>
                                )}
                                {member.teachingSalary > 0 && (
                                  <>
                                    <div className="flex justify-between gap-2">
                                      <span>
                                        Cours / Enseignement ({member.assignmentsCount} créneau{member.assignmentsCount > 1 ? 'x' : ''}{member.weeklyHours > 0 ? ` • ${member.weeklyHours}h/sem` : ''}) :
                                      </span>
                                      <span className="font-semibold text-slate-700 shrink-0">{member.teachingSalary.toLocaleString()} HTG</span>
                                    </div>
                                    {member.pay_type === 'Fixe' && member.baseSalary > 0 && member.teachingSalary >= member.baseSalary && (
                                      <div className="mt-1 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-[10.5px] font-semibold flex items-start gap-1.5">
                                        <AlertTriangle size={12} className="shrink-0 mt-0.5 text-amber-600" />
                                        <span>
                                          Vérifiez le taux horaire saisi sur les créneaux de cet employé à salaire fixe (risque de cumul avec le salaire mensuel).
                                        </span>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-6 sm:py-8 space-y-2.5">
                        <div className="w-10 h-10 sm:w-12 sm:h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-400">
                          <Users className="w-5 h-5 sm:w-6 sm:h-6" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-700">Aucune charge salariale engagée pour cette session</p>
                          <p className="text-[11px] sm:text-xs text-slate-400 mt-1 px-4">
                            {pendingReconductionList.length > 0
                              ? 'Les enseignants et contractuels de l’année précédente sont en attente de reconduction.'
                              : 'Aucun employé actif avec salaire fixe engagé ou cours assignés pour cette année académique.'}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Pending Reconduction Section */}
                    {pendingReconductionList.length > 0 && (
                      <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-black text-amber-900 uppercase tracking-wide flex items-center gap-1.5">
                              <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                              En attente de reconduction ({pendingReconductionList.length})
                            </p>
                            <p className="text-[11px] text-amber-800/90 mt-0.5">
                              Exclus du budget mensuel tant que leurs cours ou contrats annuels ne sont pas reconduits.
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {pendingReconductionList.slice(0, 8).map((p) => {
                            const cInfo = getContractDisplayInfo(p);
                            return (
                              <div key={p.id} className="flex items-center justify-between gap-2 text-xs bg-white/80 px-2.5 py-1.5 rounded-xl border border-amber-200/60">
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="font-bold text-slate-800 truncate">{p.name}</span>
                                  <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${cInfo.badgeClass}`}>
                                    {p.isPermanent ? 'Permanent' : 'Non-Permanent'}
                                  </span>
                                </div>
                                <span className="text-[10px] font-semibold text-amber-800 shrink-0">
                                  {p.sourceAssignmentsCount > 0
                                    ? `${p.sourceAssignmentsCount} cours à reconduire`
                                    : 'Contrat à renouveler'}
                                </span>
                              </div>
                            );
                          })}
                          {pendingReconductionList.length > 8 && (
                            <p className="text-[11px] font-bold text-amber-800 text-center pt-1">
                              + {pendingReconductionList.length - 8} autre(s) membre(s)
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div>
                      <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">Total estimé ({schoolInfo.activeYearName || 'Session'})</span>
                      <span className="text-base sm:text-lg font-black text-rose-600 tabular-nums">{stats.payroll.toLocaleString()} HTG</span>
                    </div>
                    {canAccessShortcuts && academicYears.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsPayrollModalOpen(false);
                          setIsReconductionModalOpen(true);
                        }}
                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-md shadow-indigo-500/20 transition-all"
                      >
                        <RefreshCcw size={14} />
                        Reconduire Personnel & Cours
                      </button>
                    )}
                  </div>
                </motion.div>
              </div>
            );
          })()}

          {/* Card 4: Paiements & Activité du Jour (Toutes sessions confondues) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setIsDailyCashModalOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsDailyCashModalOpen(true);
              }
            }}
            className="bg-white rounded-3xl p-4 sm:p-4.5 xl:p-4 2xl:p-5 min-[1920px]:p-6 shadow-sm border border-slate-100 hover:border-amber-200 hover:shadow-md transition-all duration-300 flex flex-col justify-between min-w-0 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-amber-400/40"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5 min-[1920px]:mb-4">
              <div className="flex items-center gap-2 sm:gap-2.5 min-[1920px]:gap-3 min-w-0 flex-1">
                <div className="p-2 sm:p-2.5 min-[1920px]:p-3 bg-amber-50 text-amber-600 rounded-2xl border border-amber-100/60 shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                  <Receipt size={18} className="stroke-[2.2] min-[1920px]:w-5 min-[1920px]:h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs sm:text-sm 2xl:text-base font-black text-slate-800 tracking-tight leading-tight">Caisse du Jour</h3>
                  <p className="text-[9px] sm:text-[10px] 2xl:text-xs font-semibold text-slate-400 uppercase tracking-wider">Toutes sessions</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] 2xl:text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-100 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Direct
              </span>
            </div>

            <div className="mt-auto pt-0.5">
              <div className="flex items-baseline justify-between gap-1 mb-0.5 min-[1920px]:mb-1.5 flex-nowrap min-w-0">
                <p className="text-lg sm:text-xl xl:text-xl 2xl:text-2xl min-[1920px]:text-[1.85rem] font-black text-slate-900 tracking-tight leading-none truncate tabular-nums">
                  {stats.todayPaymentsCount}
                </p>
                <span className="text-[10px] sm:text-[11px] min-[1920px]:text-xs font-semibold text-slate-400 whitespace-nowrap">tx{stats.todayPaymentsCount > 1 ? 's' : ''}</span>
              </div>
              <div className="flex items-center justify-between gap-1 mb-2 min-[1920px]:mb-3">
                <p className="text-[9.5px] sm:text-[10px] min-[1920px]:text-xs font-medium text-slate-400 truncate">
                  {dailyCashSummary && dailyCashSummary.otherSessionCount > 0
                    ? `dont ${dailyCashSummary.otherSessionCount} hors ${schoolInfo.activeYearName || activeAcademicYear?.label || 'session'}`
                    : "Aujourd'hui"}
                </p>
              </div>

              <div className="pt-2 min-[1920px]:pt-2.5 border-t border-slate-100/80 flex flex-col gap-1 min-[1920px]:gap-1.5">
                <div className="flex justify-between items-center text-xs min-[1920px]:text-sm">
                  <span className="text-[9px] min-[1920px]:text-xs font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">Montant :</span>
                  <span className="font-black text-emerald-600 truncate text-right text-[11px] sm:text-xs min-[1920px]:text-sm tabular-nums">{stats.todayTotalAmountHTG.toLocaleString()} G</span>
                </div>
                {stats.todayTotalAmountUSD > 0 && (
                  <div className="flex justify-between items-center text-xs min-[1920px]:text-sm">
                    <span className="text-[9px] min-[1920px]:text-xs font-bold text-slate-400 uppercase tracking-wider whitespace-nowrap">USD :</span>
                    <span className="font-black text-blue-600 truncate text-right text-[11px] sm:text-xs min-[1920px]:text-sm tabular-nums">${stats.todayTotalAmountUSD.toLocaleString()}</span>
                  </div>
                )}
                <div className="pt-1 flex items-center justify-between text-[10px] font-black text-amber-700 group-hover:text-amber-800">
                  <span>Voir les transactions</span>
                  <ChevronRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            </div>
          </div>

          {/* Director/Admin Specific Section - Moderne, Fluide, Compact & Responsive */}
          {(user.role === UserRole.DIRECTOR || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.SUPER_ADMIN || user.is_super_admin) && (
            <div className="sm:col-span-2 xl:col-span-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 mt-1">
              {/* Daily Staff Attendance */}
              <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between hover:shadow-sm hover:border-indigo-100 transition-all duration-200">
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center border border-indigo-100/70 shadow-2xs shrink-0">
                        <ClipboardCheck size={17} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight leading-tight truncate">Présence Personnel</h3>
                        <p className="text-[10px] sm:text-[10.5px] font-medium text-slate-400 truncate">Pointage enseignants & employés</p>
                      </div>
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-2 py-0.5 rounded-full shrink-0">
                      {directorStats.attendanceDate === new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
                        ? "Aujourd'hui"
                        : directorStats.attendanceDate
                          ? `Pointage (${new Date(directorStats.attendanceDate + 'T00:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })})`
                          : "Aucun pointage"}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 my-2.5">
                    <div className="text-center p-2 sm:p-2.5 bg-emerald-50/70 border border-emerald-100 rounded-xl group hover:bg-emerald-50 transition-colors">
                      <p className="text-lg sm:text-xl font-black text-emerald-600 font-mono tracking-tight leading-none">{directorStats.presentStaff}</p>
                      <p className="text-[9px] text-emerald-700 font-bold uppercase tracking-wider mt-1">Présents</p>
                    </div>
                    <div className="text-center p-2 sm:p-2.5 bg-rose-50/70 border border-rose-100 rounded-xl group hover:bg-rose-50 transition-colors">
                      <p className="text-lg sm:text-xl font-black text-rose-600 font-mono tracking-tight leading-none">{directorStats.absentStaff}</p>
                      <p className="text-[9px] text-rose-700 font-bold uppercase tracking-wider mt-1">Absents</p>
                    </div>
                    <div className="text-center p-2 sm:p-2.5 bg-amber-50/70 border border-amber-100 rounded-xl group hover:bg-amber-50 transition-colors">
                      <p className="text-lg sm:text-xl font-black text-amber-600 font-mono tracking-tight leading-none">{directorStats.lateStaff}</p>
                      <p className="text-[9px] text-amber-700 font-bold uppercase tracking-wider mt-1">Retards</p>
                    </div>
                  </div>
                </div>

                <Link 
                  to="/personnel/pointage" 
                  className="mt-1 flex items-center justify-center w-full py-1.5 sm:py-2 text-[10.5px] font-black uppercase tracking-wider text-indigo-600 hover:text-indigo-700 bg-indigo-50/60 hover:bg-indigo-100/80 rounded-xl transition-all border border-indigo-100/80 shadow-2xs hover:shadow-xs active:scale-98 gap-1"
                >
                  <span>Détails du pointage</span>
                  <ChevronRight size={13} />
                </Link>
              </div>

              {/* Recent Transactions */}
              <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between hover:shadow-sm hover:border-emerald-100 transition-all duration-200">
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center border border-emerald-100/70 shadow-2xs shrink-0">
                        <Coins size={17} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight leading-tight truncate">Derniers Paiements</h3>
                        <p className="text-[10px] sm:text-[10.5px] font-medium text-slate-400 truncate">Flux d'encaissement direct</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/60 shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      Direct
                    </span>
                  </div>

                  <div className="space-y-1.5 my-2.5">
                    {directorStats.recentPayments.slice(0, 2).map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between p-2 rounded-xl bg-slate-50/80 hover:bg-slate-50 border border-slate-100 transition-colors">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 font-black text-[11px] flex items-center justify-center shrink-0 shadow-2xs">
                            {p.students?.first_name?.[0] || 'E'}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-bold text-xs text-slate-800 truncate leading-tight">
                                {formatStudentName(p.students?.last_name, p.students?.first_name).fullName}
                              </span>
                              {p.isOtherSession && p.academicYearLabel && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/60 shrink-0 whitespace-nowrap">
                                  {p.academicYearLabel}
                                </span>
                              )}
                            </div>
                            <span className="text-[9.5px] text-slate-400 font-mono">
                              {new Date(p.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                            </span>
                          </div>
                        </div>
                        <span className="font-black text-xs text-emerald-600 font-mono shrink-0 ml-2">
                          +{Number(p.amount_to_display).toLocaleString()} <span className="text-[9px] font-normal text-slate-400">G</span>
                        </span>
                      </div>
                    ))}
                    {directorStats.recentPayments.length === 0 && (
                      <p className="text-center py-4 text-slate-400 text-xs italic">Aucun paiement récent enregistré</p>
                    )}
                  </div>
                </div>

                <Link 
                  to="/economat/liste" 
                  className="mt-1 flex items-center justify-center w-full py-1.5 sm:py-2 text-[10.5px] font-black uppercase tracking-wider text-emerald-700 hover:text-emerald-800 bg-emerald-50/60 hover:bg-emerald-100/80 rounded-xl transition-all border border-emerald-100/80 shadow-2xs hover:shadow-xs active:scale-98 gap-1"
                >
                  <span>Voir tout l'historique</span>
                  <ChevronRight size={13} />
                </Link>
              </div>

              {/* Management Shortcuts Bento */}
              <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col justify-between hover:shadow-sm hover:border-blue-100 transition-all duration-200">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center border border-blue-100/70 shadow-2xs shrink-0">
                        <Zap size={17} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight leading-tight truncate">Gestion Stratégique</h3>
                        <p className="text-[10px] sm:text-[10.5px] font-medium text-slate-400 truncate">Navigation rapide aux modules clés</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 my-2">
                    <Link to="/economat" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-blue-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <Coins size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-blue-700">Économat</span>
                    </Link>
                    <Link to="/eleves" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-indigo-50/50 border border-slate-100 hover:border-indigo-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-indigo-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <Users size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-indigo-700">{terminology.students}</span>
                    </Link>
                    <Link to="/communication/email" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-blue-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <Mail size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-blue-700">Contact</span>
                    </Link>
                    <Link to="/notes" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-emerald-50/50 border border-slate-100 hover:border-emerald-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-emerald-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <FileSignature size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-emerald-700">Notes</span>
                    </Link>
                    <Link to="/bulletins" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-amber-50/50 border border-slate-100 hover:border-amber-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-amber-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <FileText size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-amber-700">Bulletins</span>
                    </Link>
                    <Link to="/discipline" className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50/70 hover:bg-rose-50/50 border border-slate-100 hover:border-rose-200 transition-all duration-150 group shadow-2xs active:scale-95">
                      <div className="p-1.5 bg-white rounded-lg shadow-2xs text-rose-600 mb-1 group-hover:scale-105 transition-transform border border-slate-100/60">
                        <ShieldAlert size={14} />
                      </div>
                      <span className="text-[10.5px] font-bold text-slate-700 truncate w-full text-center group-hover:text-rose-700">Discipline</span>
                    </Link>
                  </div>
                </div>

                <div className="mt-1 pt-2 border-t border-slate-100 flex items-center justify-between text-[9.5px] font-semibold text-slate-400">
                  <span>Centre de commande</span>
                  <span className="text-slate-600 font-bold">Administration</span>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : user.role === UserRole.TEACHER ? (
        <div className="space-y-8 animate-in fade-in duration-500">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-blue-100 transition-all duration-300">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Mes {terminology.options}</span>
                <div className="p-2.5 bg-blue-50 rounded-2xl text-blue-600 shadow-xs border border-blue-100/50">
                  <Layers size={18} />
                </div>
              </div>
              <div>
                <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">{teacherStats.classesCount}</p>
                <p className="mt-2 text-xs font-semibold text-slate-400">{terminology.options} assignées ce semestre</p>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-emerald-100 transition-all duration-300">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Heures Aujourd'hui</span>
                <div className="p-2.5 bg-emerald-50 rounded-2xl text-emerald-600 shadow-xs border border-emerald-100/50">
                  <Clock size={18} />
                </div>
              </div>
              <div>
                <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">{teacherStats.todayHours}h</p>
                <p className="mt-2 text-xs font-semibold text-slate-400">Volume horaire prévu du jour</p>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-amber-100 transition-all duration-300 group cursor-pointer" onClick={() => navigate('/horaire')}>
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Calendrier</span>
                <div className="p-2.5 bg-amber-50 rounded-2xl text-amber-600 shadow-xs border border-amber-100/50 group-hover:scale-105 transition-transform">
                  <Calendar size={18} />
                </div>
              </div>
              <div>
                {(() => {
                  const now = new Date();
                  const currentDay = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][now.getDay()];
                  const nextClass = teacherStats.assignments
                    .filter(a => a.day_of_week === currentDay)
                    .sort((a, b) => a.start_time.localeCompare(b.start_time))
                    .find(a => {
                      const [h, m] = a.start_time.split(':').map(Number);
                      const start = new Date(); start.setHours(h, m, 0);
                      return start > now;
                    });
                  
                  if (nextClass) {
                    return (
                      <>
                        <p className="text-sm font-black text-slate-900 tracking-tight">Prochain : {nextClass.start_time.substring(0, 5)}</p>
                        <p className="mt-1 text-xs text-amber-600 font-bold">{nextClass.class_name} • {nextClass.subject_name}</p>
                      </>
                    );
                  }
                  return (
                    <>
                      <p className="text-sm font-black text-slate-900 tracking-tight">Planning de Cours</p>
                      <p className="mt-1 text-xs text-slate-400 font-medium">Aucun cours à venir aujourd'hui</p>
                    </>
                  );
                })()}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">Outils Pédagogiques</h3>
                <p className="text-xs font-medium text-slate-400">Accès directs pour l'évaluation et la gestion de classe</p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              <Link to="/notes" className="p-4 rounded-2xl bg-slate-50/70 border border-slate-100 hover:border-indigo-200 hover:bg-indigo-50/40 transition-all flex flex-col items-center justify-center text-center gap-2.5 group shadow-xs">
                <div className="p-3 bg-white rounded-2xl text-indigo-600 group-hover:scale-110 transition-transform shadow-xs">
                  <FileSignature size={22} />
                </div>
                <span className="text-xs font-bold text-slate-800 group-hover:text-indigo-700">Saisie des Notes</span>
              </Link>

              <Link to="/devoirs" className="p-4 rounded-2xl bg-slate-50/70 border border-slate-100 hover:border-indigo-200 hover:bg-indigo-50/40 transition-all flex flex-col items-center justify-center text-center gap-2.5 group shadow-xs">
                <div className="p-3 bg-white rounded-2xl text-indigo-600 group-hover:scale-110 transition-transform shadow-xs">
                  <BookOpen size={22} />
                </div>
                <span className="text-xs font-bold text-slate-800 group-hover:text-indigo-700">Cahier de Devoirs</span>
              </Link>
              
              {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY, UserRole.SUPERVISOR].includes(user.role) && isPresencesEnabled && (
                  <Link to="/presences" className="p-4 rounded-2xl bg-slate-50/70 border border-slate-100 hover:border-emerald-200 hover:bg-emerald-50/40 transition-all flex flex-col items-center justify-center text-center gap-2.5 group shadow-xs">
                  <div className="p-3 bg-white rounded-2xl text-emerald-600 group-hover:scale-110 transition-transform shadow-xs">
                    <ClipboardCheck size={22} />
                  </div>
                  <span className="text-xs font-bold text-slate-800 group-hover:text-emerald-700">Appel & Présences</span>
                </Link>
              )}

              {isDisciplineEnabled && (
                <Link to="/discipline" className="p-4 rounded-2xl bg-slate-50/70 border border-slate-100 hover:border-orange-200 hover:bg-orange-50/40 transition-all flex flex-col items-center justify-center text-center gap-2.5 group shadow-xs">
                  <div className="p-3 bg-white rounded-2xl text-orange-600 group-hover:scale-110 transition-transform shadow-xs">
                    <ShieldAlert size={22} />
                  </div>
                  <span className="text-xs font-bold text-slate-800 group-hover:text-orange-700">Discipline</span>
                </Link>
              )}
              
              <Link to="/enseignant/pointage" className="p-4 rounded-2xl bg-slate-50/70 border border-slate-100 hover:border-purple-200 hover:bg-purple-50/40 transition-all flex flex-col items-center justify-center text-center gap-2.5 group shadow-xs">
                <div className="p-3 bg-white rounded-2xl text-purple-600 group-hover:scale-110 transition-transform shadow-xs">
                  <Clock size={22} />
                </div>
                <span className="text-xs font-bold text-slate-800 group-hover:text-purple-700">Mon Pointage</span>
              </Link>
            </div>
          </div>

          {/* Syllabus Progress Module */}
          <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6">
            <div className="flex items-center justify-between mb-6">
               <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">Progression du Syllabus</h3>
                  <p className="text-xs text-slate-400 mt-0.5">Planifications et objectifs par classe et matière</p>
               </div>
               <Link to="/enseignant/syllabus?tab=overview" className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-100 flex items-center gap-1 group transition-all">
                 Gérer <ChevronRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
               </Link>
            </div>
            
            {teacherStats.syllabusSubjects.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {teacherStats.syllabusSubjects.map((sub) => {
                   const progress = Math.min(100, sub.totalWeight);
                   const isComplete = sub.totalWeight === 100;
                   const isOver = sub.totalWeight > 100;
                   return (
                     <Link to={`/enseignant/syllabus?class=${sub.class_id}&subject=${sub.subject_id}`} key={sub.id} className="p-4 rounded-2xl border border-slate-100 bg-slate-50/60 hover:bg-white hover:border-indigo-200 hover:shadow-sm transition-all block group">
                        <div className="flex items-start justify-between mb-2.5">
                           <div>
                              <span className="text-xs font-black text-slate-900 line-clamp-1 group-hover:text-indigo-600 transition-colors" title={sub.subjectName}>{sub.subjectName}</span>
                              <span className="inline-block mt-1 text-[9px] font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">{sub.className}</span>
                           </div>
                        </div>
                        <div className="mb-2 flex items-end justify-between">
                           <div className="text-[11px] text-slate-400 font-medium">{sub.evaluationsCount} étape{sub.evaluationsCount > 1 ? 's' : ''}</div>
                           <span className={`text-xs font-black ${isComplete ? 'text-emerald-600' : isOver ? 'text-rose-600' : 'text-indigo-600'}`}>
                             {sub.totalWeight}%
                           </span>
                        </div>
                        <div className="w-full bg-slate-200/70 rounded-full h-2 relative overflow-hidden">
                           <div 
                             className={`absolute top-0 left-0 h-full rounded-full transition-all duration-700 ${isComplete ? 'bg-emerald-500' : isOver ? 'bg-rose-500' : 'bg-indigo-600'}`} 
                             style={{ width: `${progress}%` }}
                           />
                        </div>
                     </Link>
                   );
                })}
              </div>
            ) : (
              <div className="py-8 flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-2xl bg-slate-50/40 text-center px-4">
                <BookOpen className="text-slate-300 mb-2" size={28} />
                <p className="text-xs text-slate-500 font-semibold">Aucun syllabus de matière planifié</p>
                <Link to="/enseignant/syllabus" className="mt-3 text-xs font-bold text-indigo-600 bg-indigo-50 px-3.5 py-1.5 rounded-xl hover:bg-indigo-100 transition-colors">
                  Planifier mes évaluations
                </Link>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6 md:p-8">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-base md:text-lg font-black text-slate-900 tracking-tight">Mon Programme du Jour</h3>
                  <p className="text-xs text-slate-400 mt-0.5">Vos séances programmées pour aujourd'hui</p>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 text-indigo-600 text-[11px] font-black rounded-xl uppercase tracking-wider border border-indigo-100">
                  <div className="w-2 h-2 bg-indigo-500 rounded-full animate-pulse" />
                  {['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][new Date().getDay()]}
                </div>
              </div>
              {teacherStats.assignments.length > 0 ? (
                <div className="space-y-3">
                  {teacherStats.assignments
                    .filter(a => a.day_of_week === ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][new Date().getDay()])
                    .sort((a, b) => a.start_time.localeCompare(b.start_time))
                    .map((a, idx) => {
                      const now = new Date();
                      const [startH, startM] = a.start_time.split(':').map(Number);
                      const [endH, endM] = a.end_time.split(':').map(Number);
                      const startTime = new Date(); startTime.setHours(startH, startM, 0);
                      const endTime = new Date(); endTime.setHours(endH, endM, 0);
                      const isCurrent = now >= startTime && now <= endTime;
                      const isPast = now > endTime;

                      return (
                        <div key={idx} className={`flex items-center p-4 rounded-2xl border transition-all duration-300 ${isCurrent ? 'bg-indigo-50/80 border-indigo-200 ring-2 ring-indigo-500/10 shadow-xs' : isPast ? 'bg-slate-50/40 border-slate-100 opacity-60' : 'bg-white border-slate-100 hover:border-indigo-100 hover:shadow-xs'}`}>
                          <div className="flex flex-col items-center justify-center w-16 py-1.5 bg-white rounded-xl border border-slate-100 shadow-xs">
                            <span className={`text-[11px] font-black ${isCurrent ? 'text-indigo-600' : 'text-slate-500'}`}>{a.start_time.substring(0, 5)}</span>
                            <div className={`w-0.5 h-3 my-0.5 rounded-full ${isCurrent ? 'bg-indigo-500' : 'bg-slate-200'}`} />
                            <span className="text-[10px] font-bold text-slate-400">{a.end_time.substring(0, 5)}</span>
                          </div>
                          <div className="ml-4 flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className={`text-sm font-black tracking-tight truncate ${isCurrent ? 'text-indigo-950' : 'text-slate-900'}`}>{a.subject_name}</p>
                              {isCurrent && (
                                <span className="px-2 py-0.5 bg-indigo-600 text-white text-[8px] font-black rounded-md uppercase tracking-wider animate-pulse shrink-0">En cours</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 text-slate-400">
                              <Users size={12} />
                              <p className="text-xs text-slate-600 font-semibold">{a.class_name}</p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1.5 ml-3">
                            <div className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${isCurrent ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>
                              {a.duration_hours}h
                            </div>
                            {isCurrent && (
                              <Link to="/enseignant/pointage" className="text-[10px] font-black text-indigo-600 hover:underline flex items-center gap-0.5">
                                Signer <ChevronRight size={10} />
                              </Link>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  {teacherStats.assignments.filter(a => a.day_of_week === ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'][new Date().getDay()]).length === 0 && (
                    <div className="py-12 text-center">
                      <div className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto mb-3 border border-slate-100 text-slate-400">
                        <Calendar size={22} />
                      </div>
                      <p className="text-xs font-bold text-slate-700">Aucun cours prévu pour aujourd'hui.</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Profitez de votre journée !</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-12 text-center">
                  <div className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto mb-3 border border-slate-100 text-slate-400">
                    <Activity size={22} />
                  </div>
                  <p className="text-xs font-bold text-slate-500">Aucune affectation trouvée.</p>
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6 md:p-8">
              <h3 className="text-base font-black text-slate-900 mb-6">Actions Rapides</h3>
              <div className="space-y-3">
                <Link to="/enseignant/pointage" className="flex items-center p-3.5 rounded-2xl bg-white border border-slate-100 hover:border-blue-200 hover:bg-blue-50/30 transition-all group shadow-xs">
                  <div className="p-2.5 bg-blue-50 rounded-xl text-blue-600 group-hover:scale-105 transition-transform">
                    <PenTool size={18} />
                  </div>
                  <div className="ml-3.5">
                    <p className="text-xs font-bold text-slate-900">Signer ma Séance</p>
                    <p className="text-[10px] text-slate-400">Cahier de texte & Présences</p>
                  </div>
                  <ChevronRight size={16} className="ml-auto text-slate-300 group-hover:text-blue-500 transition-colors" />
                </Link>
                <Link to="/notes" className="flex items-center p-3.5 rounded-2xl bg-white border border-slate-100 hover:border-emerald-200 hover:bg-emerald-50/30 transition-all group shadow-xs">
                  <div className="p-2.5 bg-emerald-50 rounded-xl text-emerald-600 group-hover:scale-105 transition-transform">
                    <TrendingUp size={18} />
                  </div>
                  <div className="ml-3.5">
                    <p className="text-xs font-bold text-slate-900">Saisie des Notes</p>
                    <p className="text-[10px] text-slate-400">Gérer les évaluations</p>
                  </div>
                  <ChevronRight size={16} className="ml-auto text-slate-300 group-hover:text-emerald-500 transition-colors" />
                </Link>
                <Link to="/horaire" className="flex items-center p-3.5 rounded-2xl bg-white border border-slate-100 hover:border-amber-200 hover:bg-amber-50/30 transition-all group shadow-xs">
                  <div className="p-2.5 bg-amber-50 rounded-xl text-amber-600 group-hover:scale-105 transition-transform">
                    <Calendar size={18} />
                  </div>
                  <div className="ml-3.5">
                    <p className="text-xs font-bold text-slate-900">Mon Horaire</p>
                    <p className="text-[10px] text-slate-400">Planning hebdomadaire</p>
                  </div>
                  <ChevronRight size={16} className="ml-auto text-slate-300 group-hover:text-amber-500 transition-colors" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : user.role === UserRole.STUDENT ? (
        (() => {
          const selectedSessionObj = academicYears.find(y => y.id === selectedYearId) || activeAcademicYear;
          return (
            <StudentDashboardGrid
              user={user}
              student={currentStudent}
              studentStats={studentStats}
              courses={studentCourses}
              grades={studentRecentGrades}
              schedule={studentSchedule}
              homeworks={studentHomeworks}
              onOpenWalletTopUp={() => {
                setSelectedWalletStudent(currentStudent);
                setShowStudentWalletTopUp(true);
              }}
              academicYearLabel={selectedSessionObj?.label || (selectedSessionObj as any)?.name}
              selectedSession={selectedSessionObj}
              activeSession={activeAcademicYear}
              onSelectSession={handleSelectAcademicYear}
              isEnrolledInSelectedSession={isEnrolledInSelectedSession}
              previousSessionArrears={previousSessionArrears}
              isSwitchingSession={isSwitchingSession}
            />
          );
        })()
      ) : user.role === UserRole.PARENT ? (
        <ParentDashboardView 
          user={user}
          school={school}
          terminology={terminology}
          parentStats={parentStats}
          activeAcademicYear={academicYears.find(y => y.id === selectedYearId) || activeAcademicYear}
          onTopUpStudentWallet={(child) => {
            setSelectedWalletStudent(child);
            setShowStudentWalletTopUp(true);
          }}
          onRefresh={fetchDashboardStats}
        />
      ) : user.role === UserRole.SECRETARY ? (
        <SecretaryDashboardView 
          user={user}
          stats={stats}
          directorStats={directorStats}
          terminology={terminology}
          academicYears={academicYears}
        />
      ) : (
        <div className="space-y-8 animate-in fade-in duration-500">
          <div className={`grid grid-cols-1 md:grid-cols-2 ${academicYears.some(y => y.status === 'FUTURE') ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-5`}>
            {/* Card 1: Total Students */}
            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-blue-100 transition-all duration-300">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">{terminology.students} Inscrits</span>
                <div className="p-2.5 bg-blue-50 rounded-2xl text-blue-600 shadow-xs border border-blue-100/50">
                  <Users size={18} />
                </div>
              </div>
              <div>
                <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">
                  {stats.totalStudents}
                </p>
                <p className="mt-2 text-xs font-semibold text-slate-400">Année active</p>
              </div>
            </div>

            {/* Card 2: Today's Enrollments */}
            <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-emerald-100 transition-all duration-300">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Inscriptions du Jour</span>
                <div className="p-2.5 bg-emerald-50 rounded-2xl text-emerald-600 shadow-xs border border-emerald-100/50">
                  <UserPlus size={18} />
                </div>
              </div>
              <div>
                <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">
                  {stats.todayEnrollments}
                </p>
                <p className="mt-2 text-xs font-semibold text-slate-400">Nouveaux dossiers</p>
              </div>
            </div>

            {/* Card 3: Today's Payments (Toutes sessions) */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setIsDailyCashModalOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setIsDailyCashModalOpen(true);
                }
              }}
              className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-amber-200 transition-all duration-300 cursor-pointer"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Paiements du Jour</span>
                <div className="p-2.5 bg-amber-50 rounded-2xl text-amber-600 shadow-xs border border-amber-100/50">
                  <Receipt size={18} />
                </div>
              </div>
              <div>
                <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">
                  {stats.todayPaymentsCount}
                </p>
                <p className="mt-2 text-xs font-semibold text-slate-400">
                  Toutes sessions • Voir le détail
                </p>
              </div>
            </div>

            {/* Card 4: Pre-inscriptions (Affiché uniquement si une session en préparation/future existe) */}
            {academicYears.some(y => y.status === 'FUTURE') && (
              <div className="bg-white rounded-3xl p-6 shadow-xs border border-slate-100/90 flex flex-col justify-between hover:shadow-md hover:border-indigo-100 transition-all duration-300">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-black uppercase tracking-widest text-slate-400">Pré-inscriptions</span>
                  <div className="p-2.5 bg-indigo-50 rounded-2xl text-indigo-600 shadow-xs border border-indigo-100/50">
                    <Sparkles size={18} />
                  </div>
                </div>
                <div>
                  <p className="text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">
                    {stats.preInscriptions}
                  </p>
                  <p className="mt-2 text-xs font-semibold text-slate-400">
                    Session {academicYears.find(y => y.status === 'FUTURE')?.label || 'à venir'}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Quick Actions & Shortcuts - Compact, Fluide & Ergonomique */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
            {/* Quick Actions */}
            <div className={`bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col ${canAccessShortcuts ? 'lg:col-span-1' : 'lg:col-span-3'}`}>
              <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight mb-2.5">Actions Rapides</h3>
              <div className={`space-y-2 ${!canAccessShortcuts ? 'sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:space-y-0 sm:gap-2' : ''}`}>
                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY].includes(user.role) && (
                <Link to="/eleves/ajouter" className="flex items-center p-2.5 rounded-xl hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 transition-all group shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-blue-100/60">
                    <UserPlus size={16} />
                  </div>
                  <div className="ml-2.5 min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate group-hover:text-blue-600">Créer dossier</p>
                    <p className="text-[10px] text-slate-400 truncate">Nouveau {terminology.student.toLowerCase()}</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-blue-500 shrink-0" />
                </Link>
                )}
                
                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY].includes(user.role) && isFinanceEnabled && (
                <Link to="/economat/frais" className="flex items-center p-2.5 rounded-xl hover:bg-emerald-50/50 border border-slate-100 hover:border-emerald-200 transition-all group shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-emerald-100/60">
                    <Receipt size={16} />
                  </div>
                  <div className="ml-2.5 min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate group-hover:text-emerald-600">Nouveau Paiement</p>
                    <p className="text-[10px] text-slate-400 truncate">Encaisser des frais</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-emerald-500 shrink-0" />
                </Link>
                )}

                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY].includes(user.role) && isFinanceEnabled && isInventoryEnabled && (
                <Link to="/economat/fournitures" className="flex items-center p-2.5 rounded-xl hover:bg-purple-50/50 border border-slate-100 hover:border-purple-200 transition-all group shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-purple-100/60">
                    <ShoppingCart size={16} />
                  </div>
                  <div className="ml-2.5 min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate group-hover:text-purple-600">
                      Vente Fournitures
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">Livres, Uniformes & Stocks</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-purple-500 shrink-0" />
                </Link>
                )}

                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY, UserRole.SUPERVISOR].includes(user.role) && isPresencesEnabled && (
                  <Link to="/presences" className="flex items-center p-2.5 rounded-xl hover:bg-amber-50/50 border border-slate-100 hover:border-amber-200 transition-all group shadow-2xs">
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-amber-100/60">
                      <ClipboardCheck size={16} />
                    </div>
                    <div className="ml-2.5 min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 truncate group-hover:text-amber-600">Présences Staff</p>
                      <p className="text-[10px] text-slate-400 truncate">Pointer arrivées</p>
                    </div>
                    <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-amber-500 shrink-0" />
                  </Link>
                )}

                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR].includes(user.role) && (
                <Link to="/communication/email" className="flex items-center p-2.5 rounded-xl hover:bg-indigo-50/50 border border-slate-100 hover:border-indigo-200 transition-all group shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-indigo-100/60">
                    <MessageSquare size={16} />
                  </div>
                  <div className="ml-2.5 min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate group-hover:text-indigo-600">Communication</p>
                    <p className="text-[10px] text-slate-400 truncate">Envoyer message</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-indigo-500 shrink-0" />
                </Link>
                )}

                {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT].includes(user.role) && isFinanceEnabled && (
                <Link to="/economat/paie" className="flex items-center p-2.5 rounded-xl hover:bg-rose-50/50 border border-slate-100 hover:border-rose-200 transition-all group shadow-2xs">
                  <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-105 transition-transform shrink-0 border border-rose-100/60">
                    <HandCoins size={16} />
                  </div>
                  <div className="ml-2.5 min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate group-hover:text-rose-600">Avances Payroll</p>
                    <p className="text-[10px] text-slate-400 truncate">Demandes d'avances</p>
                  </div>
                  <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-rose-500 shrink-0" />
                </Link>
                )}
              </div>
            </div>

            {/* Shortcuts - Uniquement Super Admin, Directeurs et Admin Ecoles */}
            {canAccessShortcuts && (
              <div className="lg:col-span-2 bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 flex flex-col">
                <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight mb-2.5">Raccourcis Utiles</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
                  {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY, UserRole.SUPERVISOR].includes(user.role) && (
                  <Link to="/eleves" className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:border-blue-200 hover:shadow-2xs transition-all flex flex-col items-center justify-center text-center gap-1.5 group active:scale-98">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform shadow-2xs border border-blue-100/60">
                      <Users size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors">{terminology.students}</p>
                      <p className="text-[9.5px] text-slate-400 mt-0.5">Registre complet</p>
                    </div>
                  </Link>
                  )}

                  {[UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY].includes(user.role) && isFinanceEnabled && (
                  <Link to="/economat/suivi" className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:border-indigo-200 hover:shadow-2xs transition-all flex flex-col items-center justify-center text-center gap-1.5 group active:scale-98">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform shadow-2xs border border-indigo-100/60">
                      <Activity size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">Suivi Paiements</p>
                      <p className="text-[9.5px] text-slate-400 mt-0.5">État des comptes</p>
                    </div>
                  </Link>
                  )}

                  <Link to="/horaire" className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:border-amber-200 hover:shadow-2xs transition-all flex flex-col items-center justify-center text-center gap-1.5 group active:scale-98">
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform shadow-2xs border border-amber-100/60">
                      <Calendar size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 group-hover:text-amber-600 transition-colors">Horaire</p>
                      <p className="text-[9.5px] text-slate-400 mt-0.5">Emploi du temps</p>
                    </div>
                  </Link>

                  {isFinanceEnabled && (
                  <Link to="/economat/factures" className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-white hover:border-rose-200 hover:shadow-2xs transition-all flex flex-col items-center justify-center text-center gap-1.5 group active:scale-98">
                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:scale-105 transition-transform shadow-2xs border border-rose-100/60">
                      <Receipt size={16} />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 group-hover:text-rose-600 transition-colors">Factures</p>
                      <p className="text-[9.5px] text-slate-400 mt-0.5">Reçus émis</p>
                    </div>
                  </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {canViewFinances && (
        <>
          {canAccessShortcuts ? (
            /* Raccourcis d'Accès Rapide pour Admins & Directeurs - Compact, Fluide & Responsive */
            <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-5 relative overflow-hidden transition-all duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3 sm:mb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                    Raccourcis d'Accès Rapide
                  </h3>
                  <p className="text-[10.5px] sm:text-xs text-slate-500 font-medium mt-0.5">
                    Actions prioritaires pour la gestion de l'établissement
                  </p>
                </div>
                <div className="bg-indigo-50/80 border border-indigo-100 rounded-xl px-3 py-1.5 flex items-center gap-2.5 w-auto self-start sm:self-auto shadow-2xs">
                  <div className="w-6 h-6 bg-white rounded-lg shadow-2xs shrink-0 text-indigo-600 flex items-center justify-center border border-indigo-100/60">
                    <UserPlus size={13} />
                  </div>
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-wider text-indigo-500 leading-tight">Nouveaux dossiers</p>
                    <p className="text-xs sm:text-sm font-black text-indigo-950 font-mono leading-tight">
                      {stats.todayEnrollments} <span className="text-[9.5px] font-semibold text-indigo-400 lowercase font-sans">aujourd'hui</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-2.5">
                <Link 
                  to="/eleves/ajouter" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-indigo-50/40 hover:bg-indigo-50/80 border border-indigo-100/80 hover:border-indigo-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs border border-indigo-100/60 group-hover:scale-105 transition-transform">
                    <UserPlus size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-indigo-600 transition-colors truncate">
                    {terminology.enrollments}
                  </span>
                </Link>
                
                <Link 
                  to="/economat/frais" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-emerald-50/40 hover:bg-emerald-50/80 border border-emerald-100/80 hover:border-emerald-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-emerald-600 flex items-center justify-center shrink-0 shadow-2xs border border-emerald-100/60 group-hover:scale-105 transition-transform">
                    <Wallet size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-emerald-600 transition-colors truncate">
                    Paiements
                  </span>
                </Link>

                <Link 
                  to="/settings/utilisateurs" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-cyan-50/40 hover:bg-cyan-50/80 border border-cyan-100/80 hover:border-cyan-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-cyan-600 flex items-center justify-center shrink-0 shadow-2xs border border-cyan-100/60 group-hover:scale-105 transition-transform">
                    <UserCog size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-cyan-600 transition-colors truncate">
                    Utilisateurs
                  </span>
                </Link>

                <Link 
                  to="/classes" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-teal-50/40 hover:bg-teal-50/80 border border-teal-100/80 hover:border-teal-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-teal-600 flex items-center justify-center shrink-0 shadow-2xs border border-teal-100/60 group-hover:scale-105 transition-transform">
                    <Layers size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-teal-600 transition-colors truncate">
                    {terminology.options}
                  </span>
                </Link>

                <Link 
                  to="/horaire" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-blue-50/40 hover:bg-blue-50/80 border border-blue-100/80 hover:border-blue-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-blue-600 flex items-center justify-center shrink-0 shadow-2xs border border-blue-100/60 group-hover:scale-105 transition-transform">
                    <Calendar size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-blue-600 transition-colors truncate">
                    Horaires
                  </span>
                </Link>

                <Link 
                  to="/economat/factures" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-purple-50/40 hover:bg-purple-50/80 border border-purple-100/80 hover:border-purple-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-purple-600 flex items-center justify-center shrink-0 shadow-2xs border border-purple-100/60 group-hover:scale-105 transition-transform">
                    <Receipt size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-purple-600 transition-colors truncate">
                    Factures
                  </span>
                </Link>

                <Link 
                  to="/rapports" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-amber-50/40 hover:bg-amber-50/80 border border-amber-100/80 hover:border-amber-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-amber-600 flex items-center justify-center shrink-0 shadow-2xs border border-amber-100/60 group-hover:scale-105 transition-transform">
                    <BarChart3 size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-amber-600 transition-colors truncate">
                    Rapports
                  </span>
                </Link>

                <Link 
                  to="/personnel" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-violet-50/40 hover:bg-violet-50/80 border border-violet-100/80 hover:border-violet-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-violet-600 flex items-center justify-center shrink-0 shadow-2xs border border-violet-100/60 group-hover:scale-105 transition-transform">
                    <Users size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-violet-600 transition-colors truncate">
                    Personnel
                  </span>
                </Link>

                <Link 
                  to="/settings/audit" 
                  className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-rose-50/40 hover:bg-rose-50/80 border border-rose-100/80 hover:border-rose-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-rose-600 flex items-center justify-center shrink-0 shadow-2xs border border-rose-100/60 group-hover:scale-105 transition-transform">
                    <ShieldCheck size={17} />
                  </div>
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-rose-600 transition-colors truncate">
                    Journal Audit
                  </span>
                </Link>

                {(user.role === UserRole.SUPER_ADMIN || user.is_super_admin) ? (
                  <Link 
                    to="/super-admin" 
                    className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-amber-50/40 hover:bg-amber-50/80 border border-amber-100/80 hover:border-amber-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                  >
                    <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-amber-600 flex items-center justify-center shrink-0 shadow-2xs border border-amber-100/60 group-hover:scale-105 transition-transform">
                      <School size={17} />
                    </div>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-amber-600 transition-colors truncate">
                      Gestion Écoles
                    </span>
                  </Link>
                ) : (
                  <Link 
                    to="/settings/ecole" 
                    className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-slate-50/60 hover:bg-slate-100/80 border border-slate-200/70 hover:border-slate-300 hover:shadow-2xs transition-all duration-150 flex flex-row sm:flex-col items-center sm:justify-center text-left sm:text-center gap-2 sm:gap-1.5 group active:scale-98"
                  >
                    <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl text-slate-600 flex items-center justify-center shrink-0 shadow-2xs border border-slate-100 group-hover:scale-105 transition-transform">
                      <Settings size={17} />
                    </div>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-800 group-hover:text-slate-900 transition-colors truncate">
                      Paramètres
                    </span>
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Derniers Encaissements */}
                <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 tracking-tight mb-6">Derniers Encaissements</h3>
                  <div className="space-y-3">
                    {directorStats.recentPayments.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50/40 border border-slate-100/80 hover:bg-white hover:border-slate-200 transition-all shadow-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 shrink-0 border border-emerald-100/50">
                            <ArrowUpRight size={18} />
                          </div>
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-slate-900 block truncate">{formatStudentName(p.students?.last_name, p.students?.first_name).fullName}</span>
                            <span className="text-[10px] font-medium text-slate-400 block">{new Date(p.created_at).toLocaleDateString()} • {new Date(p.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 pl-3">
                          <p className="font-black text-xs text-emerald-600">+{Number(p.amount_htg_equivalent || p.amount).toLocaleString()} G</p>
                          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">{p.payment_method}</p>
                        </div>
                      </div>
                    ))}
                    {directorStats.recentPayments.length === 0 && (
                      <p className="text-center py-8 text-slate-400 text-xs italic font-medium">Aucun encaissement récent</p>
                    )}
                  </div>
                  <Link to="/economat/liste" className="mt-6 flex items-center justify-center w-full py-3 text-xs font-black uppercase tracking-wider text-indigo-600 bg-indigo-50/60 hover:bg-indigo-100/60 rounded-2xl transition-all border border-indigo-100">
                    Voir tout l'historique
                    <ChevronRight size={14} className="ml-1" />
                  </Link>
                </div>

                {/* Résumé Financier */}
                <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 tracking-tight mb-6">Résumé Financier Annuel</h3>
                  <div className="space-y-4">
                    <div className="flex flex-col gap-2 p-4 rounded-2xl bg-slate-50/40 border border-slate-100/80">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600 border border-blue-100/50">
                            <Coins size={18} />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-900">Total Collecté</p>
                            <p className="text-[10px] text-slate-400">Recettes effectives globales</p>
                            <p className="text-[9px] font-medium text-slate-400 mt-0.5">
                              {stats.collectedHTG.toLocaleString()} HTG
                              {(stats.collectedUSD > 0 || stats.expectedUSD > 0) ? ` | ${stats.collectedUSD.toLocaleString()} USD` : ''}
                            </p>
                          </div>
                      </div>
                      <p className="font-black text-sm text-slate-900">{stats.collected.toLocaleString()} <span className="text-[10px] font-normal text-slate-400">HTG{(stats.collectedUSD > 0 || stats.expectedUSD > 0) ? " eq." : ""}</span></p>
                    </div>
                      <div className="flex items-center justify-between pl-13 text-[11px] font-medium text-slate-500">
                         <span>{terminology.tuition}</span>
                         <span className="font-bold text-slate-700">{stats.collectedTuition.toLocaleString()} G</span>
                      </div>
                      <div className="flex items-center justify-between pl-13 text-[11px] font-medium text-slate-500">
                         <span>Fournitures</span>
                         <span className="font-bold text-slate-700">{stats.collectedSupplies.toLocaleString()} G</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between p-4 rounded-2xl bg-rose-50/30 border border-rose-100/60">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 border border-rose-100/50">
                          <TrendingDown size={18} />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">Dépenses Totales</p>
                          <p className="text-[10px] text-slate-400">Charges enregistrées</p>
                        </div>
                      </div>
                      <p className="font-black text-sm text-rose-600">{stats.expenses.toLocaleString()} G</p>
                    </div>
                    <div className="p-4 rounded-2xl bg-slate-900 text-white flex items-center justify-between shadow-xs">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Solde Net d'Exploitation</p>
                        <p className="text-xs font-medium text-slate-300">Recettes - Dépenses</p>
                      </div>
                      <p className={`text-base font-black ${(stats.collected - stats.expenses) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {(stats.collected - stats.expenses).toLocaleString()} G
                      </p>
                    </div>
                  </div>
                  <div className="mt-6 grid grid-cols-2 gap-3">
                    <Link to="/economat/depenses/ajouter" className="flex items-center justify-center gap-2 py-3 bg-slate-900 text-white rounded-2xl text-xs font-bold hover:bg-slate-800 transition-all shadow-xs">
                      <TrendingDown size={14} />
                      Nouvelle Dépense
                    </Link>
                    <Link to="/economat/frais" className="flex items-center justify-center gap-2 py-3 bg-indigo-600 text-white rounded-2xl text-xs font-bold hover:bg-indigo-700 transition-all shadow-xs">
                      <Coins size={14} />
                      Nouvel Encaissement
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          )}

        {/* Montant par Classe Chart - Moderne, Fluide, Compact & Responsive */}
        <div className="mt-5 bg-white rounded-2xl sm:rounded-3xl shadow-xs border border-slate-200/80 p-3.5 sm:p-5 relative overflow-hidden group/chart transition-all duration-300">
          {/* Subtle background ambient blur */}
          <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-50/30 rounded-full -mr-40 -mt-40 blur-3xl pointer-events-none transition-transform duration-1000 group-hover/chart:scale-110"></div>
          
          {/* Header Compact & Fluide */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 sm:mb-4 gap-2.5 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 sm:w-11 sm:h-11 bg-indigo-50 text-indigo-600 rounded-xl sm:rounded-2xl flex items-center justify-center shadow-xs border border-indigo-100/70 shrink-0">
                <BarChart3 size={20} className="sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg md:text-xl font-black text-slate-900 tracking-tight leading-tight">
                    Répartition Financière
                  </h3>
                </div>
                <p className="text-[10.5px] sm:text-xs text-slate-500 font-medium truncate mt-0.5">
                  Analyse des recettes consolidées par {terminology.option?.toLowerCase() || "niveau d'enseignement"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 justify-between sm:justify-end z-10 shrink-0">
              {/* Segmented Control mode de vue */}
              <div className="flex bg-slate-100/90 p-0.5 rounded-xl border border-slate-200/50 shadow-inner text-xs">
                <button
                  onClick={() => setChartViewMode('donut')}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all duration-200 ${
                    chartViewMode === 'donut' 
                      ? 'bg-white text-indigo-600 shadow-2xs' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Vue Donut
                </button>
                <button
                  onClick={() => setChartViewMode('bar')}
                  className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all duration-200 ${
                    chartViewMode === 'bar' 
                      ? 'bg-white text-indigo-600 shadow-2xs' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Vue Barres
                </button>
              </div>
              
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50/80 rounded-xl border border-emerald-100 text-emerald-700">
                <TrendingUp size={13} className="shrink-0 text-emerald-600" />
                <span className="text-[9.5px] font-bold uppercase tracking-wider whitespace-nowrap">Temps Réel</span>
              </div>
            </div>
          </div>
          
          {/* Grille Principale Compacte & Aérée */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-5 items-center relative z-10">
            {/* Colonne Gauche: Graphique Donut / Barres interactif */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center relative min-h-[200px] sm:min-h-[220px]">
              {chartViewMode === 'donut' ? (
                <div className="h-[200px] sm:h-[220px] w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={processedChartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={66}
                        outerRadius={95}
                        paddingAngle={3}
                        dataKey="montant"
                        stroke="#fff"
                        strokeWidth={2}
                        cornerRadius={6}
                        onMouseEnter={(_data, index) => setActivePieIndex(index)}
                        onMouseLeave={() => setActivePieIndex(null)}
                      >
                        {processedChartData.map((_entry, index) => {
                          const colors = ['#4f46e5', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#f43f5e'];
                          const isHovered = activePieIndex === index;
                          const hasActiveHover = activePieIndex !== null;
                          const baseColor = colors[index % colors.length];
                          
                          return (
                            <Cell 
                              key={`cell-${index}`} 
                              fill={baseColor} 
                              opacity={hasActiveHover ? (isHovered ? 1 : 0.45) : 1}
                              stroke={isHovered ? baseColor : '#fff'}
                              strokeWidth={isHovered ? 3 : 1.5}
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip 
                        contentStyle={{ 
                          borderRadius: '14px', 
                          border: '1px solid #e2e8f0', 
                          boxShadow: '0 10px 25px -5px rgba(0,0,0,0.08)', 
                          padding: '8px 12px', 
                          fontWeight: 'bold',
                          fontSize: '12px'
                        }}
                        itemStyle={{ color: '#1e293b', fontWeight: 900 }}
                        formatter={(value: number) => [`${value.toLocaleString()} HTG`, 'Recettes']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  
                  {/* Centre du Donut */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none p-2 text-center">
                    {activePieIndex !== null && processedChartData[activePieIndex] ? (
                      <motion.div 
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.15 }}
                        className="flex flex-col items-center justify-center max-w-[130px]"
                      >
                        <p className="text-[9.5px] font-black text-indigo-600 uppercase tracking-wider truncate w-full">
                          {processedChartData[activePieIndex].name}
                        </p>
                        <p className="text-base sm:text-lg font-black text-slate-900 tracking-tight font-mono leading-tight">
                          {processedChartData[activePieIndex].montant.toLocaleString()}
                        </p>
                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.2 rounded-full mt-0.5">
                          {stats.collected > 0 
                            ? ((processedChartData[activePieIndex].montant / stats.collected) * 100).toFixed(1)
                            : '0.0'}%
                        </span>
                      </motion.div>
                    ) : (
                      <div className="flex flex-col items-center justify-center">
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Total Recettes</p>
                        <p className="text-lg sm:text-xl font-black text-slate-900 tracking-tight font-mono leading-none">
                          {stats.collected.toLocaleString()}
                        </p>
                        <span className="text-[9.5px] font-bold text-indigo-600 uppercase tracking-wider mt-0.5">HTG eq.</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="h-[200px] sm:h-[220px] w-full py-1 pr-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={processedChartData}
                      layout="vertical"
                      margin={{ top: 2, right: 8, left: 0, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id="revenueBarGradient" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.9} />
                          <stop offset="100%" stopColor="#8b5cf6" stopOpacity={1} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis 
                        type="number" 
                        tickLine={false} 
                        axisLine={false} 
                        tick={{ fill: '#64748b', fontSize: 9, fontWeight: 'bold' }} 
                        tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`}
                      />
                      <YAxis 
                        dataKey="name" 
                        type="category" 
                        tickLine={false} 
                        axisLine={false} 
                        tick={{ fill: '#334155', fontSize: 10, fontWeight: 'bold' }} 
                        width={70}
                      />
                      <Tooltip
                        cursor={{ fill: '#f1f5f9', opacity: 0.6, radius: 6 }}
                        contentStyle={{ 
                          borderRadius: '14px', 
                          border: '1px solid #e2e8f0', 
                          boxShadow: '0 10px 25px -5px rgba(0,0,0,0.08)', 
                          padding: '8px 12px', 
                          fontWeight: 'bold',
                          fontSize: '12px'
                        }}
                        itemStyle={{ color: '#1e293b', fontWeight: 900 }}
                        formatter={(value: number) => [`${value.toLocaleString()} HTG`, 'Recettes']}
                      />
                      <Bar 
                        dataKey="montant" 
                        fill="url(#revenueBarGradient)" 
                        radius={[0, 4, 4, 0]}
                        barSize={10}
                        onMouseEnter={(_data, index) => setActivePieIndex(index)}
                        onMouseLeave={() => setActivePieIndex(null)}
                      >
                        {processedChartData.map((_entry, index) => {
                          const isHovered = activePieIndex === index;
                          return (
                            <Cell 
                              key={`bar-cell-${index}`}
                              opacity={activePieIndex !== null ? (isHovered ? 1 : 0.45) : 1}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Colonne Droite: Classement Dense, Ergonomique et Sans Cartes Imbriquées */}
            <div className="lg:col-span-7 flex flex-col justify-center">
              <div className="bg-slate-50/60 p-2.5 sm:p-3 rounded-2xl border border-slate-200/70">
                {/* Barre de recherche et de tri compacte */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="relative flex-1">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder={`Filtrer une ${terminology.option?.toLowerCase() || 'classe'}...`}
                      value={revenueSearch}
                      onChange={(e) => setRevenueSearch(e.target.value)}
                      className="w-full pl-8 pr-7 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-slate-400"
                    />
                    {revenueSearch && (
                      <button
                        onClick={() => setRevenueSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => setRevenueSortType(revenueSortType === 'amount' ? 'name' : 'amount')}
                    className="px-2.5 py-1 text-[11px] font-bold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-all flex items-center gap-1.5 shadow-2xs shrink-0 active:scale-95"
                    title="Basculer le tri"
                  >
                    <span className="text-[9.5px] uppercase tracking-wider text-slate-400">Tri:</span>
                    <span className="text-indigo-600 font-black">{revenueSortType === 'amount' ? 'Montant ↓' : 'Nom (A-Z)'}</span>
                  </button>
                </div>

                {/* Liste des classes avec jauge intégrée fluide (Compact & Ergonomique) */}
                <div className="space-y-1">
                  {processedChartData.slice(0, 6).map((item, idx) => {
                    const colors = ['bg-indigo-600', 'bg-indigo-500', 'bg-purple-600', 'bg-purple-500', 'bg-fuchsia-600', 'bg-rose-500'];
                    const color = colors[idx % colors.length];
                    const percentage = stats.collected > 0 ? ((item.montant / stats.collected) * 100).toFixed(1) : '0.0';
                    const maxItem = classChartData[0]?.montant || 1;
                    const barWidth = `${Math.min(100, Math.max(3, (item.montant / maxItem) * 100))}%`;
                    const isHovered = activePieIndex === idx;

                    return (
                      <div 
                        key={idx} 
                        onMouseEnter={() => setActivePieIndex(idx)}
                        onMouseLeave={() => setActivePieIndex(null)}
                        className={`relative rounded-xl px-2.5 py-1.5 transition-all duration-200 cursor-pointer overflow-hidden border ${
                          isHovered 
                            ? 'bg-white border-indigo-200 shadow-xs translate-x-0.5' 
                            : 'bg-white/80 border-slate-100/90 hover:bg-white'
                        }`}
                      >
                        {/* Jauge d'arrière-plan intégrée compacte et discrète */}
                        <div 
                          className="absolute inset-y-0 left-0 bg-indigo-50/50 rounded-xl transition-all duration-300 pointer-events-none"
                          style={{ width: barWidth }}
                        />

                        {/* Contenu aligné dense */}
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center shrink-0 ${
                              idx === 0 
                                ? 'bg-amber-100 text-amber-800 border border-amber-300' 
                                : idx === 1 
                                ? 'bg-slate-200 text-slate-800 border border-slate-300' 
                                : idx === 2 
                                ? 'bg-orange-100 text-orange-800 border border-orange-200' 
                                : 'bg-slate-100 text-slate-500'
                            }`}>
                              {idx + 1}
                            </span>
                            <div className={`w-2 h-2 rounded-full ${color} shrink-0`} />
                            <span className="text-xs font-bold text-slate-800 truncate" title={item.name}>
                              {item.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-black text-slate-900 font-mono">
                              {item.montant.toLocaleString()} <span className="text-[9.5px] font-normal text-slate-400">HTG</span>
                            </span>
                            <span className="text-[10px] font-bold text-slate-600 bg-white/90 border border-slate-200/80 px-1.5 py-0.2 rounded-md min-w-[42px] text-center shadow-2xs font-mono">
                              {percentage}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  
                  {processedChartData.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-6 text-center text-slate-400">
                      <Info size={20} className="text-slate-300 mb-1" />
                      <p className="text-xs font-bold italic">Aucun résultat pour cette recherche</p>
                    </div>
                  )}
                </div>
                
                {/* Bouton Voir Toutes les Classes */}
                <button 
                  onClick={() => setShowRevenueModal(true)}
                  className="mt-2 w-full py-2 bg-white hover:bg-indigo-50/60 text-slate-700 hover:text-indigo-600 rounded-xl text-[11px] font-black uppercase tracking-wider border border-slate-200/90 transition-all flex items-center justify-center gap-2 shadow-2xs hover:shadow-xs active:scale-98"
                >
                  <Layers size={13} className="text-indigo-500" />
                  Voir toutes les {terminology.options?.toLowerCase() || 'classes'} ({fullClassRevenue.length || classChartData.length} au total)
                </button>
              </div>
            </div>
          </div>
        </div>
        </>
      )}

      {/* Modal de recharge express du portefeuille MonCash */}
      {selectedWalletStudent && (
        <StudentWalletTopUpModal
          isOpen={showStudentWalletTopUp}
          onClose={() => {
            setShowStudentWalletTopUp(false);
            setSelectedWalletStudent(null);
          }}
          student={{
            id: selectedWalletStudent.id,
            first_name: selectedWalletStudent.first_name,
            last_name: selectedWalletStudent.last_name,
            reference_number: selectedWalletStudent.reference_number,
            class_name: selectedWalletStudent.class?.name,
            wallet_balance_htg: selectedWalletStudent.wallet_balance_htg,
            parent_name: selectedWalletStudent.parent_name,
            parent_phone: selectedWalletStudent.parent_phone,
            school_id: selectedWalletStudent.school_id || user.school_id
          }}
          schoolName={school?.name}
          schoolId={selectedWalletStudent.school_id || user.school_id}
          onSuccess={(newBalance) => {
            if (user.role === UserRole.STUDENT) {
              setStudentStats(prev => ({ ...prev, wallet_balance_htg: newBalance }));
              setCurrentStudent((prev: any) => prev ? { ...prev, wallet_balance_htg: newBalance } : prev);
            } else if (user.role === UserRole.PARENT) {
              setParentStats(prev => ({
                ...prev,
                children: prev.children.map(c => c.id === selectedWalletStudent.id ? { ...c, wallet_balance_htg: newBalance } : c)
              }));
            }
          }}
        />
      )}
      {/* Modal de reconduction annuelle du personnel et des cours */}
      {isReconductionModalOpen && (
        <StaffReconductionModal
          isOpen={isReconductionModalOpen}
          onClose={() => setIsReconductionModalOpen(false)}
          user={user}
          initialTargetYearId={selectedYearId || activeAcademicYear?.id}
          onSuccess={() => fetchDashboardStats(true)}
        />
      )}
      {otherSessionNotice && (() => {
        const txKey = (tx: typeof otherSessionNotice.transactions[number]) => `${tx.isSupply ? 'sup' : 'pay'}-${tx.id}`;
        const normalizedQuery = reassignSearchQuery.trim().toLowerCase();
        const filteredTransactions = normalizedQuery
          ? otherSessionNotice.transactions.filter(tx =>
              (tx.studentName || '').toLowerCase().includes(normalizedQuery) ||
              (tx.feeLabel || '').toLowerCase().includes(normalizedQuery) ||
              (tx.receiptRef || '').toLowerCase().includes(normalizedQuery) ||
              (tx.sourceYearLabel || '').toLowerCase().includes(normalizedQuery)
            )
          : otherSessionNotice.transactions;
        const selectedTransactions = otherSessionNotice.transactions.filter(
          tx => tx.isEnrolledInTargetYear !== false && selectedReassignKeys.includes(txKey(tx))
        );
        const selectedTotalHTG = selectedTransactions.reduce((sum, tx) => sum + tx.amountHTG, 0);
        const visibleEligibleKeys = filteredTransactions.filter(tx => tx.isEnrolledInTargetYear !== false).map(txKey);
        const allVisibleSelected = visibleEligibleKeys.length > 0 && visibleEligibleKeys.every(k => selectedReassignKeys.includes(k));
        const isViewingOlder = Boolean(otherSessionNotice.isViewingOlderThanSource);
        return (
          <Modal
            isOpen={isReassignModalOpen}
            onClose={() => !isReassigning && setIsReassignModalOpen(false)}
            title={`Transférer vers ${otherSessionNotice.currentYearLabel}`}
            type={isViewingOlder ? 'warning' : 'info'}
            confirmLabel={
              isReassigning
                ? 'Transfert...'
                : selectedTransactions.length > 0
                  ? `Transférer (${selectedTransactions.length} • ${Math.round(selectedTotalHTG).toLocaleString('fr-FR')} HTG)`
                  : 'Sélectionnez un encaissement'
            }
            confirmDisabled={selectedTransactions.length === 0}
            cancelLabel="Annuler"
            isLoading={isReassigning}
            onConfirm={async () => {
              if (!user?.school_id || !otherSessionNotice || selectedTransactions.length === 0) return;
              setIsReassigning(true);
              try {
                await reassignRecentTransactionsToYear(supabase, {
                  schoolId: user.school_id,
                  targetYearId: otherSessionNotice.currentYearId,
                  transactions: selectedTransactions,
                  autoEnrollMissing: false
                });
                setIsReassignModalOpen(false);
                setSelectedReassignKeys([]);
                setReassignSearchQuery('');
                toast.success(
                  `${selectedTransactions.length} encaissement(s) transféré(s) vers ${otherSessionNotice.currentYearLabel}.`
                );
                await fetchDashboardStats(true);
              } catch (err: any) {
                console.error('Erreur rattachement session:', err);
                toast.error(err?.message || "Impossible de transférer ces encaissements vers la session sélectionnée.");
              } finally {
                setIsReassigning(false);
              }
            }}
          >
            <div className="space-y-3 text-left">
              {isViewingOlder && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] text-amber-950 leading-relaxed flex items-start gap-2">
                  <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Cette liste contient <strong>uniquement</strong> les encaissements enregistrés dans <strong>{otherSessionNotice.primaryYearLabel}</strong>. Les paiements déjà rattachés à <strong>{otherSessionNotice.currentYearLabel}</strong> n'apparaissent pas ici.
                  </span>
                </div>
              )}
              <p className="text-xs text-slate-600 leading-relaxed">
                Cochez uniquement les encaissements mal classés à déplacer de <strong className="text-slate-900">{otherSessionNotice.primaryYearLabel}</strong> vers <strong className="text-indigo-700">{otherSessionNotice.currentYearLabel}</strong>. Seuls les {terminology.students.toLowerCase()} inscrits en {otherSessionNotice.currentYearLabel} peuvent être transférés.
              </p>
              {otherSessionNotice.transactions.length > 4 && (
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={reassignSearchQuery}
                    onChange={(e) => setReassignSearchQuery(e.target.value)}
                    placeholder={`Rechercher ${terminology.student.toLowerCase()}, reçu ou rubrique...`}
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                  />
                </div>
              )}
              {visibleEligibleKeys.length > 1 && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                  <span>{selectedTransactions.length} / {visibleEligibleKeys.length} éligible{visibleEligibleKeys.length > 1 ? 's' : ''} sélectionné{selectedTransactions.length > 1 ? 's' : ''}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (allVisibleSelected) {
                        setSelectedReassignKeys(prev => prev.filter(k => !visibleEligibleKeys.includes(k)));
                      } else {
                        setSelectedReassignKeys(prev => Array.from(new Set([...prev, ...visibleEligibleKeys])));
                      }
                    }}
                    className="font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    {allVisibleSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
                  </button>
                </div>
              )}
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70">
                {filteredTransactions.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-slate-500">
                    Aucun encaissement ne correspond à « {reassignSearchQuery} ».
                  </p>
                ) : filteredTransactions.map((tx) => {
                  const key = txKey(tx);
                  const isBlocked = tx.isEnrolledInTargetYear === false;
                  const checked = !isBlocked && selectedReassignKeys.includes(key);
                  return (
                    <label
                      key={key}
                      className={`px-3 py-2.5 flex items-center justify-between gap-2.5 text-xs transition-colors ${
                        isBlocked
                          ? 'bg-slate-50 opacity-65 cursor-not-allowed'
                          : checked
                            ? 'bg-indigo-50/80 cursor-pointer'
                            : 'hover:bg-white cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isBlocked}
                          onChange={() => {
                            if (isBlocked) return;
                            setSelectedReassignKeys(prev =>
                              prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
                            );
                          }}
                          className="h-4 w-4 mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 disabled:cursor-not-allowed cursor-pointer"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-slate-800 truncate">{tx.studentName || terminology.student}</p>
                            {isBlocked && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold shrink-0">
                                Non inscrit en {otherSessionNotice.currentYearLabel} • bloqué
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {tx.feeLabel}{tx.receiptRef ? ` • ${tx.receiptRef}` : ''} • {formatLocalDate(tx.created_at)} • {tx.sourceYearLabel}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block font-black font-mono text-emerald-700">
                          {Math.round(tx.amountHTG).toLocaleString('fr-FR')} HTG
                        </span>
                        {tx.currency === 'USD' && tx.originalAmount > 0 && (
                          <span className="block text-[10px] font-mono text-slate-500">
                            ${tx.originalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </Modal>
        );
      })()}
      <DailyTransactionsModal
        isOpen={isDailyCashModalOpen}
        onClose={() => setIsDailyCashModalOpen(false)}
        summary={dailyCashSummary}
        activeYearLabel={schoolInfo.activeYearName || activeAcademicYear?.label}
        studentLabel={terminology.student}
        onNavigateStudent={(studentId) => navigate(`/eleves/${studentId}`)}
      />
      </div>
    </div>
  );
};

export default Dashboard;