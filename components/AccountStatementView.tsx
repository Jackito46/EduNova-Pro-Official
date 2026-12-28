import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { supabase, isValidUuid } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import { 
  Search, 
  Printer, 
  FileText, 
  ChevronDown, 
  X, 
  History, 
  User, 
  Layers,
  CheckCircle2,
  Calendar,
  Eye,
  AlertCircle,
  RefreshCcw,
  ShieldCheck,
  SearchCheck,
  Clock,
  TrendingUp,
  TrendingDown,
  DollarSign,
  FileDown,
  Info,
  Building2,
  Globe,
  Download,
  ArrowRight,
  ArrowLeft,
  Filter,
  Sparkles,
  PieChart,
  Wallet,
  ArrowRightLeft,
  Coins,
  Smartphone,
  MoveHorizontal,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  Check
} from 'lucide-react';
import { UserProfile, UserRole } from '../types';
import { toast } from 'sonner';
import { formatStudentName } from '../utils/formatters';
import { PrintPreviewModal } from './PrintPreviewModal';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { SelectPill, SelectOption } from './SelectPill';
import { DatePickerPill } from './DatePickerPill';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { useSecurity } from './SecurityGuard';
import { addSecurityWatermark } from '../utils/pdfWatermark';
import { fixOklchForCanvas } from '../utils/pdfFix';
import { computeFeeCategoryBalance, getFormattedFeeRowDetails } from '../utils/financeCalculations';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import { getAcademicYearScope, getStudentYearDiscount, sortAcademicYearsChronologically } from '../utils/academicYearScope';
import { parseCancellationInfo } from '../services/cancellationWorkflowService';
import { canAccessAllCampuses, resolveEffectiveCampusId } from '../utils/campusScope';
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';

const fmtNum = (val: number | string | null | undefined, maxDecimals = 0): string => {
  const num = Number(val || 0);
  if (Number.isNaN(num)) return '0';
  return num.toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
};

const formatReceiptRef = (p: any): string => {
  const raw = String(p?.receipt_number || p?.transaction_reference || '').trim();
  if (raw) return raw.toUpperCase();
  const id = String(p?.id || '');
  if (id.startsWith('wtx-')) return id.replace('wtx-', '').toUpperCase();
  return id ? `RCP-${id.substring(0, 8).toUpperCase()}` : 'RCP-N/A';
};

const isSupplyPayment = (p: any): boolean => {
  if (!p) return false;
  const ft = String(p.fee_type || '').toUpperCase().trim();
  const pt = String(p.payment_type || p.type || '').toUpperCase().trim();
  return (
    ft === 'FOURNITURE' ||
    ft === 'SUPPLIES' ||
    ft === 'BOUTIQUE' ||
    ft === 'POS_SALE' ||
    pt === 'POS_SALE' ||
    pt === 'FOURNITURE'
  );
};

interface StatementStatusMeta {
  code: 'VALIDATED' | 'WALLET_CREDIT' | 'PENDING' | 'CANCEL_PENDING' | 'CANCELLED' | 'REJECTED' | 'SUPPLY';
  label: string;
  isExcluded: boolean;
  isWalletCredit?: boolean;
  badgeClass: string;
  tooltip: string;
}

const getStatementStatusMeta = (p: any): StatementStatusMeta => {
  const rawStatus = String(p?.status || '').trim().toUpperCase();
  const rawMethod = String(p?.original_payment_method || p?.payment_method || '').trim().toUpperCase();
  const rawMoncash = String(p?.moncash_status || '').trim().toUpperCase();
  const cancelInfo = parseCancellationInfo(p);

  if (
    cancelInfo.isCancelled ||
    rawStatus === 'ANNULE' ||
    rawStatus === 'ANNULÉ' ||
    rawStatus === 'CANCELLED' ||
    rawStatus === 'CANCELED'
  ) {
    return {
      code: 'CANCELLED',
      label: 'Annulé',
      isExcluded: true,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: 'Reçu annulé — exclu du total encaissé',
    };
  }

  if (
    rawMethod.includes('REJETÉ') ||
    rawMethod.includes('REJETE') ||
    rawStatus === 'REJETE' ||
    rawStatus === 'REJETÉ' ||
    rawStatus === 'REJECTED' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'ECHOUE' ||
    rawStatus === 'ÉCHOUÉ' ||
    rawMoncash === 'FAILED'
  ) {
    return {
      code: 'REJECTED',
      label: 'Rejeté',
      isExcluded: true,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: 'Paiement rejeté — exclu du total encaissé',
    };
  }

  if (cancelInfo.isPending) {
    return {
      code: 'CANCEL_PENDING',
      label: 'Annul. à valider',
      isExcluded: true,
      badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
      tooltip: "Demande d'annulation en attente — exclu des paiements validés",
    };
  }

  if (
    rawMethod.includes('EN ATTENTE') ||
    rawStatus === 'EN_ATTENTE' ||
    rawStatus === 'PENDING' ||
    rawMoncash === 'PENDING' ||
    !isPaymentCompleted(p)
  ) {
    return {
      code: 'PENDING',
      label: 'En attente',
      isExcluded: true,
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      tooltip: 'Paiement en attente de validation — exclu du solde',
    };
  }

  if (isWalletDeposit(p)) {
    return {
      code: 'WALLET_CREDIT',
      label: 'Avoir Portef.',
      isExcluded: true,
      isWalletCredit: true,
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      tooltip: "Recharge / avoir portefeuille — non imputé sur les frais tant qu'il n'est pas consommé",
    };
  }

  if (isSupplyPayment(p)) {
    return {
      code: 'SUPPLY',
      label: 'Économat',
      isExcluded: true,
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      tooltip: 'Achat fournitures / économat — hors balance de scolarité',
    };
  }

  return {
    code: 'VALIDATED',
    label: 'Validé',
    isExcluded: false,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    tooltip: 'Paiement validé et comptabilisé dans le relevé',
  };
};

const toLocalDayStart = (val: any): Date | null => {
  if (!val) return null;
  const s = String(val).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

const formatShortDateFR = (val: any): string => {
  const d = toLocalDayStart(val);
  return d ? d.toLocaleDateString('fr-FR') : '—';
};

const getSessionDateAuditBadge = (
  rawDate: any,
  yearObj: any
): { code: 'BEFORE_CREATION' | 'PRE_SESSION' | 'POST_SESSION' | 'IN_SESSION' | 'NO_SESSION'; label: string; badgeClass: string; tooltip: string } => {
  if (!yearObj) return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  const pDay = toLocalDayStart(rawDate);
  if (!pDay) return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  const createdDay = toLocalDayStart(yearObj.created_at);
  const startDay = toLocalDayStart(yearObj.start_date);
  const endDay = toLocalDayStart(yearObj.end_date);

  if (createdDay && pDay.getTime() < createdDay.getTime()) {
    return {
      code: 'BEFORE_CREATION',
      label: 'Antérieur création',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: `Antérieur à la création de la session ${yearObj.label || ''} (${formatShortDateFR(yearObj.created_at)})`,
    };
  }
  if (startDay && pDay.getTime() < startDay.getTime()) {
    return {
      code: 'PRE_SESSION',
      label: 'Pré-rentrée',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      tooltip: `Paiement anticipé avant la rentrée (${formatShortDateFR(yearObj.start_date)})`,
    };
  }
  if (endDay && pDay.getTime() > endDay.getTime()) {
    return {
      code: 'POST_SESSION',
      label: 'Après clôture',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      tooltip: `Postérieur à la fin officielle de la session (${formatShortDateFR(yearObj.end_date)})`,
    };
  }
  return { code: 'IN_SESSION', label: '', badgeClass: '', tooltip: '' };
};

const getFeeRowDetails = (
  nativeHTG: number,
  nativeUSD: number,
  paidHTGEquiv: number,
  exchangeRate: number,
  paymentsList?: any[]
) => {
  if (paymentsList && paymentsList.length > 0) {
    const details = getFormattedFeeRowDetails(nativeHTG, nativeUSD, paymentsList, exchangeRate, 0);
    const rate = exchangeRate || 132.50;
    const rawTotalHTGEquiv = nativeHTG + (nativeUSD * rate);
    return {
      ...details,
      totalHTGEquiv: details.isPaid ? paidHTGEquiv : rawTotalHTGEquiv,
      remainingHTGEquiv: details.isPaid ? 0 : Math.max(0, rawTotalHTGEquiv - paidHTGEquiv)
    };
  }

  const rate = exchangeRate || 132.50;
  const totalHTGEquiv = nativeHTG + (nativeUSD * rate);
  const paidUSD = nativeUSD > 0 ? (paidHTGEquiv / rate) : 0;

  let isSettled = false;
  if (nativeUSD > 0 && nativeHTG === 0) {
    isSettled = paidUSD >= nativeUSD - 0.10 || paidHTGEquiv >= (totalHTGEquiv - 15.0);
  } else {
    isSettled = paidHTGEquiv >= (totalHTGEquiv - 15.0);
  }

  let plannedNative = '';
  let plannedEquiv = '';

  if (nativeUSD > 0 && nativeHTG > 0) {
    plannedNative = `${fmtNum(nativeHTG)} G + $${fmtNum(nativeUSD, 2)} USD`;
    plannedEquiv = `≈ ${fmtNum(Math.round(totalHTGEquiv))} HTG`;
  } else if (nativeUSD > 0) {
    plannedNative = `$${fmtNum(nativeUSD, 2)} USD`;
    plannedEquiv = `≈ ${fmtNum(Math.round(totalHTGEquiv))} HTG`;
  } else {
    plannedNative = `${fmtNum(nativeHTG)} G`;
    plannedEquiv = '';
  }

  const paidNative = `+${fmtNum(Math.round(paidHTGEquiv))} G`;
  const paidEquiv = (nativeUSD > 0 && paidHTGEquiv > 0) ? `(≈ $${paidUSD.toFixed(2)} USD)` : '';

  const remainingHTGEquiv = isSettled ? 0 : Math.max(0, totalHTGEquiv - paidHTGEquiv);
  const remainingUSDEquiv = isSettled ? 0 : remainingHTGEquiv / rate;
  const isPaid = isSettled || remainingHTGEquiv <= 0;

  let remainingNative = '';
  let remainingEquiv = '';

  if (isPaid) {
    remainingNative = 'Réglé';
    remainingEquiv = '';
  } else if (nativeUSD > 0 && nativeHTG === 0) {
    const formattedUSD = remainingUSDEquiv % 1 === 0 ? `$${fmtNum(remainingUSDEquiv)} USD` : `$${remainingUSDEquiv.toFixed(2)} USD`;
    remainingNative = formattedUSD;
    remainingEquiv = `≈ ${fmtNum(Math.round(remainingHTGEquiv))} HTG`;
  } else {
    remainingNative = `${fmtNum(Math.round(remainingHTGEquiv))} HTG`;
    remainingEquiv = nativeUSD > 0 ? `≈ $${remainingUSDEquiv.toFixed(2)} USD` : '';
  }

  return {
    plannedNative,
    plannedEquiv,
    paidNative,
    paidEquiv,
    remainingNative,
    remainingEquiv,
    isPaid,
    totalHTGEquiv,
    remainingHTGEquiv
  };
};

const isPaymentInDateRange = (p: any, startStr: string, endStr: string) => {
  if (!startStr && !endStr) return true;
  const rawDate = p.created_at || p.payment_date || p.date || p.created_date;
  if (!rawDate) return true;
  let pDate = '';
  try {
    const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      pDate = `${y}-${m}-${day}`;
    }
  } catch {
    pDate = typeof rawDate === 'string' ? rawDate.substring(0, 10) : '';
  }
  if (!pDate) return true;
  if (startStr && pDate < startStr) return false;
  if (endStr && pDate > endStr) return false;
  return true;
};

const AccountStatementView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { ipAddress } = useSecurity();
  const { terminology, currentCampusId, campuses } = useSchool();
  const calculationSeqRef = useRef(0);
  const [schoolDetails, setSchoolDetails] = useState<any>(null);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedClass, setSelectedClass] = useState('all');
  const [balanceFilter, setBalanceFilter] = useState<'ALL' | 'DEBTORS' | 'PAID'>('ALL');
  
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const studentIdParam = searchParams.get('studentId') || (location.state as any)?.studentId;
  const tabParam = searchParams.get('tab');
  const yearParam = searchParams.get('academicYearId') || searchParams.get('yearId') || (location.state as any)?.academicYearId;
  
  // Detection du paramètre d'URL pour ouvrir directement le relevé d'un élève ou un onglet spécifique
  const [activeView, setActiveView] = useState<'balances' | 'generator' | 'audit_data'>(() => {
    if (studentIdParam) return 'generator';
    if (tabParam === 'audit_data') return 'audit_data';
    if (tabParam === 'generator') return 'generator';
    return 'balances';
  });

  useEffect(() => {
    if (studentIdParam) {
      setActiveView('generator');
    } else if (tabParam === 'audit_data') {
      setActiveView('audit_data');
    } else if (tabParam === 'generator') {
      setActiveView('generator');
    } else if (tabParam === 'balances') {
      setActiveView('balances');
    }
  }, [tabParam, studentIdParam]);
  
  // Diagnostics de cohérence & isolation par session
  const [auditDiagnosticInfo, setAuditDiagnosticInfo] = useState<{
    totalPaymentsFetched: number;
    totalValidPayments: number;
    totalStudentsProcessed: number;
    matchedPaymentsCount: number;
    unmatchedPaymentsCount: number;
    sessionPaymentsCount: number;
    validTuitionPaymentsCount: number;
    excludedPaymentsCount: number;
    walletDepositsCount: number;
    suppliesPaymentsCount: number;
    otherYearPaymentsCount: number;
    untaggedLegacyCount: number;
    schoolId: string;
    campusFilterApplied: string;
    exchangeRateApplied: number;
    totalHTGCollected: number;
    totalHTGExpected: number;
    calculatedRate: string;
  }>({
    totalPaymentsFetched: 0,
    totalValidPayments: 0,
    totalStudentsProcessed: 0,
    matchedPaymentsCount: 0,
    unmatchedPaymentsCount: 0,
    sessionPaymentsCount: 0,
    validTuitionPaymentsCount: 0,
    excludedPaymentsCount: 0,
    walletDepositsCount: 0,
    suppliesPaymentsCount: 0,
    otherYearPaymentsCount: 0,
    untaggedLegacyCount: 0,
    schoolId: '',
    campusFilterApplied: '',
    exchangeRateApplied: 132.50,
    totalHTGCollected: 0,
    totalHTGExpected: 0,
    calculatedRate: '0.0'
  });
  
  // States du Filtre par Période (Date Début / Date Fin)
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const handleSetDatePreset = (preset: 'today' | 'this_month' | 'this_quarter' | 'this_year' | 'clear') => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    if (preset === 'today') {
      const todayStr = `${year}-${month}-${day}`;
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'this_month') {
      const firstDay = `${year}-${month}-01`;
      const lastDayObj = new Date(year, now.getMonth() + 1, 0);
      const lastDay = `${year}-${month}-${String(lastDayObj.getDate()).padStart(2, '0')}`;
      setStartDate(firstDay);
      setEndDate(lastDay);
    } else if (preset === 'this_quarter') {
      const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
      const firstMonthStr = String(quarterMonth + 1).padStart(2, '0');
      const firstDay = `${year}-${firstMonthStr}-01`;
      const lastMonth = quarterMonth + 3;
      const lastDayObj = new Date(year, lastMonth, 0);
      const lastDayStr = `${year}-${String(lastMonth).padStart(2, '0')}-${String(lastDayObj.getDate()).padStart(2, '0')}`;
      setStartDate(firstDay);
      setEndDate(lastDayStr);
    } else if (preset === 'this_year') {
      setStartDate(`${year}-01-01`);
      setEndDate(`${year}-12-31`);
    } else if (preset === 'clear') {
      setStartDate('');
      setEndDate('');
    }
  };
  
  // States du Générateur
  const [genYear, setGenYear] = useState('');
  const [genClass, setGenClass] = useState('');
  const [selectedGenStudent, setSelectedGenStudent] = useState<any | null>(null);
  const [studentHistory, setStudentHistory] = useState<any[]>([]);
  const [isExporting, setIsExporting] = useState(false);

  const filteredStudentHistory = useMemo(() => {
    return studentHistory.filter(p => isPaymentInDateRange(p, startDate, endDate));
  }, [studentHistory, startDate, endDate]);

  const [printPreview, setPrintPreview] = useState<any | null>(null);

  const [activeTooltip, setActiveTooltip] = useState<{
    id: string;
    isMobile: boolean;
    top: number;
    left: number;
    transaction: any;
  } | null>(null);

  const openTooltip = (e: React.MouseEvent<HTMLElement>, transaction: any) => {
    e.stopPropagation();
    const isMobile = window.innerWidth < 640;
    
    if (isMobile) {
      setActiveTooltip({
        id: transaction.id,
        isMobile: true,
        top: 0,
        left: 0,
        transaction,
      });
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const width = 380;
    const estHeight = 400;
    
    let left = rect.right - width;
    if (left < 16) left = 16;
    if (left + width > window.innerWidth - 16) {
      left = Math.max(16, window.innerWidth - width - 16);
    }

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    let top = 16;

    if (spaceBelow >= estHeight + 16) {
      top = rect.bottom + 8;
    } else if (spaceAbove >= estHeight + 16) {
      top = Math.max(16, rect.top - estHeight - 8);
    } else {
      top = Math.max(16, Math.floor((window.innerHeight - estHeight) / 2));
    }

    setActiveTooltip({
      id: transaction.id,
      isMobile: false,
      top,
      left,
      transaction,
    });
  };

  const [enrolledClassIds, setEnrolledClassIds] = useState<Set<string>>(new Set());
  const [enrolledClassIdsForGen, setEnrolledClassIdsForGen] = useState<Set<string>>(new Set());
  const [enrollmentsForGen, setEnrollmentsForGen] = useState<any[]>([]);

  // Nom dynamique du campus et résolution stricte multi-campus / multi-tenant
  const effectiveCampusId = useMemo(
    () => resolveEffectiveCampusId(user, currentCampusId, campuses),
    [user, currentCampusId, campuses]
  );

  const isSingleCampus = useMemo(() => {
    return !campuses || campuses.length <= 1;
  }, [campuses]);

  const userCanSeeAllCampuses = useMemo(
    () => canAccessAllCampuses(user, campuses),
    [user, campuses]
  );

  const activeCampusName = useMemo(() => {
    if (!campuses || campuses.length <= 1) return "";
    if (!effectiveCampusId) return userCanSeeAllCampuses ? "Tous les campus" : "";
    const found = campuses.find(c => c.id === effectiveCampusId);
    return found ? `Annexe : ${found.name}` : (userCanSeeAllCampuses ? "Tous les campus" : "");
  }, [effectiveCampusId, campuses, userCanSeeAllCampuses]);

  useEffect(() => {
    setSelectedYear('');
    setGenYear('');
    setGenClass('');
    setSelectedClass('all');
    setStudentBalances([]);
    setSelectedGenStudent(null);
  }, [user?.school_id]);

  useEffect(() => {
    setSelectedClass('all');
  }, [effectiveCampusId]);

  useEffect(() => {
    const fetchContext = async () => {
      if (!user?.school_id) return;
      try {
        setLoading(true);

        let classesQuery = supabase.from('classes').select('*').eq('school_id', user.school_id);
        if (effectiveCampusId && isValidUuid(effectiveCampusId) && campuses && campuses.length > 1) {
          classesQuery = classesQuery.eq('campus_id', effectiveCampusId);
        }

        let studentsQuery = supabase.from('students').select('id, reference_number, first_name, last_name, class_id, discount_amount, discount_label, campus_id, wallet_balance_htg').eq('school_id', user.school_id);
        if (effectiveCampusId && isValidUuid(effectiveCampusId) && campuses && campuses.length > 1) {
          studentsQuery = studentsQuery.eq('campus_id', effectiveCampusId);
        }

        const [
          { data: schoolData },
          { data: yearsData },
          { data: classesData },
          { data: studentsData }
        ] = await Promise.all([
          supabase.from('schools').select('*').eq('id', user.school_id).single(),
          supabase.from('academic_years').select('*').eq('school_id', user.school_id).order('label', { ascending: false }),
          classesQuery.order('name'),
          studentsQuery
        ]);

        if (schoolData) setSchoolDetails(schoolData);

        if (yearsData) {
          const sortedYears = sortAcademicYearsChronologically(yearsData);
          setAcademicYears(sortedYears);
          const active = sortedYears.find(y => y.is_active || y.status === 'ACTIVE') || sortedYears[sortedYears.length - 1];
          if (active) {
            setSelectedYear(prev => (prev && sortedYears.some(y => y.id === prev)) ? prev : active.id);
            if (!studentIdParam && !yearParam) {
              setGenYear(prev => (prev && sortedYears.some(y => y.id === prev)) ? prev : active.id);
            }
          }
        }

        if (classesData) {
          setClasses(classesData);
          if (!studentIdParam && classesData.length > 0) {
            setGenClass(prev => prev || classesData[0].id);
          }
        }

        if (studentsData) setStudents(studentsData);

      } catch (e) {
        console.error("Erreur chargement contexte", e);
      } finally {
        setLoading(false);
      }
    };
    fetchContext();
  }, [user?.school_id, effectiveCampusId, campuses?.length]);

  // Calcul des soldes pour la vue "balances"
  const [studentBalances, setStudentBalances] = useState<any[]>([]);
  const [isCalculatingBalances, setIsCalculatingBalances] = useState(false);

  const calculateBalances = useCallback(async () => {
    if (!selectedYear || !user?.school_id) return;
    const currentSeq = ++calculationSeqRef.current;
    setIsCalculatingBalances(true);
    try {
        console.log(`🚀 [AUDIT DÉBOGAGE RECOUVRMENT] Début analyse -- École: ${user.school_id}, Année: ${selectedYear}, Campus: ${currentCampusId || 'GLOBAL'}`);

        // Exécution en parallèle de toutes les requêtes de calcul de solde
        const [
          { data: enrollments },
          { data: allPrevEnrollments },
          { data: plans },
          rawPaymentsRes,
          { data: adHocFees },
          { data: rateRes }
        ] = await Promise.all([
          supabase
            .from('enrollments')
            .select('student_id, class_id, tuition_discount, tuition_addition')
            .eq('school_id', user.school_id)
            .eq('academic_year_id', selectedYear),
          supabase
            .from('enrollments')
            .select('student_id')
            .eq('school_id', user.school_id)
            .neq('academic_year_id', selectedYear),
          supabase
            .from('fee_plans')
            .select('*')
            .eq('school_id', user.school_id)
            .eq('academic_year_id', selectedYear),
          supabase
            .from('payments')
            .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
            .eq('school_id', user.school_id),
          supabase
            .from('student_ad_hoc_fees')
            .select(`
              student_id,
              custom_amount,
              campaign:ad_hoc_campaigns!campaign_id(id, name, amount, currency, status, due_date, type, academic_year_id)
            `)
            .eq('school_id', user.school_id),
          supabase
            .from('exchange_rates')
            .select('rate_usd_to_htg')
            .eq('school_id', user.school_id)
            .order('effective_date', { ascending: false })
            .limit(1)
        ]);

        if (currentSeq !== calculationSeqRef.current) return;

        const enrolledIds = new Set(enrollments?.map(e => e.class_id).filter(Boolean) || []);
        setEnrolledClassIds(enrolledIds);

        const reenrollSet = new Set(allPrevEnrollments?.map(e => e.student_id) || []);

        let payments = rawPaymentsRes.data || [];
        if (rawPaymentsRes.error) {
          console.warn("⚠️ Erreur lors de la récupération des paiements, nouvelle tentative...", rawPaymentsRes.error);
          const retryRes = await supabase.from('payments').select('*').eq('school_id', user.school_id);
          if (retryRes.data) {
            payments = retryRes.data;
          }
        }

        if (currentSeq !== calculationSeqRef.current) return;

        console.log(`🔍 [AUDIT DÉBOGAGE RECOUVRMENT] ${payments.length} paiement(s) chargés au total depuis Supabase pour l'école.`);

        const adHocMap: { [studentId: string]: number } = {};
        adHocFees?.forEach((fee: any) => {
          if (fee.campaign && fee.campaign.academic_year_id === selectedYear) {
            const amount = fee.custom_amount !== null && fee.custom_amount !== undefined ? Number(fee.custom_amount) : Number(fee.campaign.amount || 0);
            adHocMap[fee.student_id] = (adHocMap[fee.student_id] || 0) + amount;
          }
        });

        const exchangeRate = rateRes?.[0]?.rate_usd_to_htg || 132.50;

        const stmtYearScopeForFilter = getAcademicYearScope(
          academicYears,
          academicYears.find(y => y.id === selectedYear) || null
        );
        const hasAnyEnrollmentsInStmt = Boolean((enrollments && enrollments.length > 0) || (allPrevEnrollments && allPrevEnrollments.length > 0));
        const useStrictStmtEnrollments = !stmtYearScopeForFilter.isInitialOrSoleYear || hasAnyEnrollmentsInStmt;

        const studentIdSet = new Set(students.map(s => String(s.id).trim().toLowerCase()));
        let matchedPaymentsCount = 0;
        let unmatchedPaymentsCount = 0;
        let sessionPaymentsCount = 0;
        let validTuitionPaymentsCount = 0;
        let excludedPaymentsCount = 0;
        let walletDepositsCount = 0;
        let suppliesPaymentsCount = 0;
        let otherYearPaymentsCount = 0;
        let untaggedLegacyCount = 0;

        payments.forEach(p => {
          const isMatchedStudent = Boolean(p.student_id && studentIdSet.has(String(p.student_id).trim().toLowerCase()));
          if (isMatchedStudent) {
            matchedPaymentsCount++;
          } else {
            unmatchedPaymentsCount++;
          }
          if (!isMatchedStudent) return;

          const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
          const effYr = pCamp?.academic_year_id || p.academic_year_id || null;
          if (effYr) {
            if (effYr !== selectedYear) {
              otherYearPaymentsCount++;
              return;
            }
          } else if (!stmtYearScopeForFilter.allowUntaggedLegacy) {
            otherYearPaymentsCount++;
            return;
          } else {
            untaggedLegacyCount++;
          }

          if (!isPaymentInDateRange(p, startDate, endDate)) return;

          sessionPaymentsCount++;
          const cancelInfo = parseCancellationInfo(p);
          const completed = isPaymentCompleted(p) && !cancelInfo.isCancelled && !cancelInfo.isPending;
          if (!completed) {
            excludedPaymentsCount++;
          } else if (isWalletDeposit(p)) {
            walletDepositsCount++;
          } else if (isSupplyPayment(p)) {
            suppliesPaymentsCount++;
          } else {
            validTuitionPaymentsCount++;
          }
        });

        const balances = students.map(student => {
          const enrollment = enrollments?.find(e => e.student_id === student.id);
          if (useStrictStmtEnrollments && !enrollment) return null;
          if (!enrollment && selectedClass !== 'all') return null;
          
          const classId = enrollment?.class_id || student.class_id;
          if (selectedClass !== 'all' && classId !== selectedClass) return null;

          const plan = plans?.find(p => p.class_id === classId);
          const isReenroll = reenrollSet.has(student.id);
          
          // Calcul du dû
          const inscriptionHTG = plan ? (isReenroll ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0)) : 0;
          const inscriptionUSD = plan ? (isReenroll ? Number(plan.reenrollment_fee_usd || 0) : Number(plan.inscription_fee_usd || 0)) : 0;
          
          const tuitionHTG = plan ? Number(plan.tuition_fee || 0) : 0;
          const tuitionUSD = plan ? Number(plan.tuition_fee_usd || 0) : 0;
          const tuitionFee = tuitionHTG + (tuitionUSD * exchangeRate);
          const miscHTG = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
          const miscUSD = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;
          const campaignsExpected = adHocMap[student.id] || 0;
          
          const tuitionAddition = Number(enrollment?.tuition_addition || 0);
          const stmtYrObj = academicYears.find(y => y.id === selectedYear) || null;
          const stmtYrScope = getAcademicYearScope(academicYears, stmtYrObj);
          const resolvedStmtDiscount = getStudentYearDiscount({
            student,
            enrollment: enrollment || null,
            yearScope: stmtYrScope,
            targetYearId: selectedYear,
            schoolGlobalSettings: schoolDetails?.global_settings,
          });
          const tuitionDiscount = resolvedStmtDiscount.amount;
          const studentDiscount = 0;

          // Matching des paiements pour cet élève (avec nettoyage des chaînes ID)
          const studentIdClean = String(student.id).trim().toLowerCase();
          const studentPayments = payments.filter(p => {
            if (!p.student_id) return false;
            const pStudentIdClean = String(p.student_id).trim().toLowerCase();
            if (pStudentIdClean !== studentIdClean) return false;

            // Isolation stricte par année académique (priorité à l'année de la campagne si le reçu y est rattaché)
            const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
            const effectivePayYrId = pCamp?.academic_year_id || p.academic_year_id || null;
            if (effectivePayYrId) {
              if (effectivePayYrId !== selectedYear) return false;
            } else if (!stmtYrScope.allowUntaggedLegacy) {
              return false;
            }

            // Exclusion formelle des paiements annulés, demandes d'annulation, rejetés ou en attente
            const cancelInfo = parseCancellationInfo(p);
            if (!isPaymentCompleted(p) || cancelInfo.isCancelled || cancelInfo.isPending) return false;

            // Exclusion formelle des recharges de portefeuille (fonds personnels non amortis) et achats économat
            if (isWalletDeposit(p) || isSupplyPayment(p)) return false;

            // Plage de dates
            return isPaymentInDateRange(p, startDate, endDate);
          });

          // Helper de catégorisation pour calculer le dû réel sans effet de change sur les frais soldés
          const isCampaignPayment = (p: any) => !!p.ad_hoc_campaign_id;
          const isAdmissionPayment = (p: any) => {
            const feeType = (p.fee_type || '').toLowerCase();
            const nature = (p.nature || '').toLowerCase();
            const type = (p.type || '').toLowerCase();
            const desc = (p.description || '').toLowerCase();
            return (
              feeType.includes('inscri') ||
              feeType.includes('admiss') ||
              feeType.includes('reinscri') ||
              feeType.includes('réinscri') ||
              nature.includes('inscri') ||
              nature.includes('admiss') ||
              nature.includes('reinscri') ||
              nature.includes('réinscri') ||
              nature.includes('entree') ||
              nature.includes('entrée') ||
              type.includes('inscri') ||
              type.includes('admiss') ||
              type.includes('reinscri') ||
              type.includes('réinscri') ||
              type.includes('entree') ||
              type.includes('entrée') ||
              desc.includes('inscri') ||
              desc.includes('admiss') ||
              desc.includes('reinscri') ||
              desc.includes('réinscri')
            );
          };
          const isMiscPayment = (p: any) => {
            const feeType = (p.fee_type || '').toLowerCase();
            const nature = (p.nature || '').toLowerCase();
            const type = (p.type || '').toLowerCase();
            const desc = (p.description || '').toLowerCase();
            return (
              feeType.includes('divers') ||
              nature.includes('divers') ||
              type.includes('divers') ||
              desc.includes('divers')
            );
          };

          const admPayments = studentPayments.filter(p => !isCampaignPayment(p) && isAdmissionPayment(p));
          const miscPayments = studentPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && isMiscPayment(p));
          const tuitionPayments = studentPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && !isMiscPayment(p));
          const campaignPayments = studentPayments.filter(p => isCampaignPayment(p));

          const totalDiscount = tuitionDiscount + studentDiscount;

          const admBreakdown = computeFeeCategoryBalance(inscriptionHTG, inscriptionUSD, admPayments, exchangeRate);
          const effectiveAdmissionDue = admBreakdown.effectiveDueHTG;

          const miscBreakdown = computeFeeCategoryBalance(miscHTG, miscUSD, miscPayments, exchangeRate);
          const effectiveMiscDue = miscBreakdown.effectiveDueHTG;

          const tuitionBreakdown = computeFeeCategoryBalance(tuitionHTG, tuitionUSD, tuitionPayments, exchangeRate, totalDiscount);
          const effectiveTuitionDue = tuitionBreakdown.effectiveDueHTG;

          const originalDue = effectiveAdmissionDue + effectiveTuitionDue + effectiveMiscDue + tuitionAddition + campaignsExpected;

          // Calcul du montant payé certifié
          const paid = admBreakdown.paidHTGEquiv + miscBreakdown.paidHTGEquiv + tuitionBreakdown.paidHTGEquiv + campaignPayments.reduce((acc, p) => {
            let amt = Number(p.amount_htg_equivalent);
            if (!amt || isNaN(amt)) {
              amt = Number(p.amount || 0);
              const curr = String(p.currency || 'HTG').toUpperCase();
              if (curr === 'USD') {
                amt = amt * exchangeRate;
              }
            }
            return acc + amt;
          }, 0);

          const totalDue = Math.max(paid, originalDue - totalDiscount);

          return {
            ...student,
            classId,
            className: classes.find(c => c.id === classId)?.name || 'N/A',
            fullName: formatStudentName(student.last_name, student.first_name).fullName,
            originalDue,
            totalDiscount,
            totalDue,
            paid,
            paymentCount: studentPayments.length,
            balance: Math.max(0, totalDue - paid)
          };
        }).filter(Boolean);

        if (currentSeq !== calculationSeqRef.current) return;

        setStudentBalances(balances);

        const sumPaid = balances.reduce((s, b) => s + b.paid, 0);
        const sumDue = balances.reduce((s, b) => s + b.totalDue, 0);
        const rateCalc = sumDue > 0 ? ((sumPaid / sumDue) * 100).toFixed(1) : '100';

        setAuditDiagnosticInfo({
          totalPaymentsFetched: payments.length,
          totalValidPayments: validTuitionPaymentsCount,
          totalStudentsProcessed: balances.length,
          matchedPaymentsCount,
          unmatchedPaymentsCount,
          sessionPaymentsCount,
          validTuitionPaymentsCount,
          excludedPaymentsCount,
          walletDepositsCount,
          suppliesPaymentsCount,
          otherYearPaymentsCount,
          untaggedLegacyCount,
          schoolId: user.school_id,
          campusFilterApplied: effectiveCampusId || 'Vue Globale',
          exchangeRateApplied: exchangeRate,
          totalHTGCollected: sumPaid,
          totalHTGExpected: sumDue,
          calculatedRate: rateCalc
        });

    } catch (e) {
      console.error("❌ Erreur lors du calcul des soldes:", e);
    } finally {
      if (currentSeq === calculationSeqRef.current) {
        setIsCalculatingBalances(false);
      }
    }
  }, [selectedYear, selectedClass, students, user?.school_id, classes, startDate, endDate, effectiveCampusId, academicYears, schoolDetails?.global_settings]);

  useEffect(() => {
    if (activeView === 'balances' || activeView === 'audit_data') {
      calculateBalances();
    }
  }, [activeView, calculateBalances]);

  // Re-calculer l'audit individuel quand la plage de dates change
  useEffect(() => {
    if (selectedGenStudent && activeView === 'generator') {
      loadStudentAudit(selectedGenStudent);
    }
  }, [startDate, endDate]);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 20;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedClass, balanceFilter]);

  const filteredBalances = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return studentBalances.filter(b => {
      if (q) {
        const name = formatStudentName(b.last_name, b.first_name).fullName.toLowerCase();
        const ref = String(b.reference_number || '').toLowerCase();
        const matchesSearch = name.includes(q) || b.id.toLowerCase().includes(q) || ref.includes(q);
        if (!matchesSearch) return false;
      }

      if (balanceFilter === 'DEBTORS') return b.balance > 0;
      if (balanceFilter === 'PAID') return b.balance === 0;

      return true;
    });
  }, [studentBalances, searchTerm, balanceFilter]);

  // Statisiques des soldes
  const totalDueSum = useMemo(() => filteredBalances.reduce((acc, c) => acc + c.totalDue, 0), [filteredBalances]);
  const totalPaidSum = useMemo(() => filteredBalances.reduce((acc, c) => acc + c.paid, 0), [filteredBalances]);
  const totalBalanceSum = useMemo(() => filteredBalances.reduce((acc, c) => acc + c.balance, 0), [filteredBalances]);
  const recoveryRate = useMemo(() => totalDueSum > 0 ? ((totalPaidSum / totalDueSum) * 100).toFixed(1) : '100', [totalDueSum, totalPaidSum]);
  const debtorsCount = useMemo(() => filteredBalances.filter(b => b.balance > 0).length, [filteredBalances]);
  const paidCount = useMemo(() => filteredBalances.filter(b => b.balance === 0).length, [filteredBalances]);

  const totalPages = Math.ceil(filteredBalances.length / itemsPerPage);
  const paginatedBalances = filteredBalances.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  // States pour l'ascenseur horizontal et vertical de la table du Registre des Soldes d'Élèves
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);
  const [isScrollable, setIsScrollable] = useState<boolean>(false);
  const [isScrollHeightMode, setIsScrollHeightMode] = useState<boolean>(false);

  const checkScroll = useCallback(() => {
    const el = tableContainerRef.current;
    if (!el) return;
    const hasOverflow = el.scrollWidth > el.clientWidth + 5;
    setIsScrollable(hasOverflow);
    setCanScrollLeft(el.scrollLeft > 15);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 15);
  }, []);

  const scrollTable = (direction: 'left' | 'right') => {
    const el = tableContainerRef.current;
    if (!el) return;
    const delta = direction === 'left' ? -350 : 350;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  // States pour l'ascenseur horizontal du comparatif Facturé vs Encaissé (audit_data)
  const auditTableContainerRef = useRef<HTMLDivElement>(null);
  const [canAuditScrollLeft, setCanAuditScrollLeft] = useState<boolean>(false);
  const [canAuditScrollRight, setCanAuditScrollRight] = useState<boolean>(false);
  const [isAuditScrollable, setIsAuditScrollable] = useState<boolean>(false);
  const [isAuditScrollHeightMode, setIsAuditScrollHeightMode] = useState<boolean>(false);

  const checkAuditScroll = useCallback(() => {
    const el = auditTableContainerRef.current;
    if (!el) return;
    const hasOverflow = el.scrollWidth > el.clientWidth + 5;
    setIsAuditScrollable(hasOverflow);
    setCanAuditScrollLeft(el.scrollLeft > 15);
    setCanAuditScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 15);
  }, []);

  const scrollAuditTable = (direction: 'left' | 'right') => {
    const el = auditTableContainerRef.current;
    if (!el) return;
    const delta = direction === 'left' ? -350 : 350;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  // Surveillance dynamique du scroll horizontal et redimensionnement pour le Registre des Soldes
  useEffect(() => {
    checkScroll();
    const el = tableContainerRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        checkScroll();
      });
      observer.observe(el);
    }
    const handleResize = () => checkScroll();
    window.addEventListener('resize', handleResize);
    const timeout = setTimeout(checkScroll, 100);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeout);
    };
  }, [checkScroll, currentPage, isScrollHeightMode, filteredBalances.length, activeView]);

  // Surveillance dynamique du scroll horizontal pour le Comparatif Facturé vs Encaissé
  useEffect(() => {
    if (activeView !== 'audit_data') return;
    checkAuditScroll();
    const el = auditTableContainerRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        checkAuditScroll();
      });
      observer.observe(el);
    }
    const handleResize = () => checkAuditScroll();
    window.addEventListener('resize', handleResize);
    const timeout = setTimeout(checkAuditScroll, 100);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeout);
    };
  }, [checkAuditScroll, currentPage, isAuditScrollHeightMode, filteredBalances.length, activeView]);

  useEffect(() => {
    const fetchGenEnrollments = async () => {
      if (!genYear || !user.school_id) return;
      try {
        const { data: enrollments } = await supabase
          .from('enrollments')
          .select('student_id, class_id')
          .eq('school_id', user.school_id)
          .eq('academic_year_id', genYear);
        setEnrollmentsForGen(enrollments || []);
        
        const enrolledIds = new Set(enrollments?.map(e => e.class_id).filter(Boolean) || []);
        setEnrolledClassIdsForGen(enrolledIds);
      } catch (e) {
        console.error("Erreur chargement enrollments pour gen", e);
      }
    };
    fetchGenEnrollments();
  }, [genYear, user.school_id]);

  const classesWithEnrollmentsForBalances = useMemo(() => {
    const filtered = classes.filter(c => enrolledClassIds.has(c.id));
    return filtered.length > 0 ? filtered : classes;
  }, [classes, enrolledClassIds]);

  const classesWithEnrollmentsForGen = useMemo(() => {
    const filtered = classes.filter(c => enrolledClassIdsForGen.has(c.id));
    return filtered.length > 0 ? filtered : classes;
  }, [classes, enrolledClassIdsForGen]);

  useEffect(() => {
    if (classesWithEnrollmentsForGen.length > 0) {
      const exists = classesWithEnrollmentsForGen.some(c => c.id === genClass);
      if (!exists) {
        setGenClass(classesWithEnrollmentsForGen[0].id);
      }
    }
  }, [classesWithEnrollmentsForGen, genClass]);

  // Logique Générateur
  const availableStudentsForGen = useMemo(() => {
    return students
      .filter(s => {
        const enrollment = enrollmentsForGen.find(e => e.student_id === s.id);
        const activeClassId = enrollment ? enrollment.class_id : s.class_id;
        return activeClassId === genClass;
      })
      .map(s => {
        const formatted = formatStudentName(s.last_name, s.first_name);
        return {
          ...s,
          name: formatted.fullName
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, enrollmentsForGen, genClass]);

  const genStudentOptions: SelectOption[] = useMemo(() => {
    const getCode = (s: any) => (s.reference_number ? String(s.reference_number).toUpperCase() : s.id.substring(0, 6).toUpperCase());
    const list = availableStudentsForGen.map(s => ({
      value: s.id,
      label: s.name,
      badge: getCode(s),
      description: s.reference_number ? `Mat. ${s.reference_number}` : `ID: ${s.id.substring(0, 8).toUpperCase()}`
    }));

    if (selectedGenStudent && !list.some(item => item.value === selectedGenStudent.id)) {
      const formatted = formatStudentName(selectedGenStudent.last_name, selectedGenStudent.first_name);
      list.unshift({
        value: selectedGenStudent.id,
        label: formatted.fullName,
        badge: getCode(selectedGenStudent),
        description: selectedGenStudent.reference_number ? `Mat. ${selectedGenStudent.reference_number}` : `ID: ${selectedGenStudent.id.substring(0, 8).toUpperCase()}`
      });
    }

    return list;
  }, [availableStudentsForGen, selectedGenStudent]);

  // Index de l'élève actuellement sélectionné dans le générateur
  const currentGenStudentIndex = useMemo(() => {
    if (!selectedGenStudent) return -1;
    return availableStudentsForGen.findIndex(s => s.id === selectedGenStudent.id);
  }, [selectedGenStudent, availableStudentsForGen]);

  const loadStudentAudit = async (student: any, yearOverride?: string) => {
    const activeYearId = yearOverride || genYear || selectedYear;
    if (!activeYearId || !user?.school_id) return;
    setLoading(true);
    try {
      // Exécution parallèle haute vitesse pour afficher l'audit financier et les paiements de l'élève sans attente
      const [
        { data: enrollment },
        { data: rawPayments },
        { data: rateRes },
        { data: campaignResData }
      ] = await Promise.all([
        supabase
          .from('enrollments')
          .select('*, class:classes(id, name)')
          .eq('school_id', user.school_id)
          .eq('student_id', student.id)
          .eq('academic_year_id', activeYearId)
          .maybeSingle(),
        supabase
          .from('payments')
          .select('*, campaign:ad_hoc_campaigns(id, name, currency, amount, academic_year_id)')
          .eq('school_id', user.school_id)
          .eq('student_id', student.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('exchange_rates')
          .select('rate_usd_to_htg')
          .eq('school_id', user.school_id)
          .order('effective_date', { ascending: false })
          .limit(1),
        supabase
          .from('student_ad_hoc_fees')
          .select(`
            id,
            custom_amount,
            adjustment_reason,
            campaign:ad_hoc_campaigns!campaign_id(id, name, amount, currency, status, due_date, type, academic_year_id)
          `)
          .eq('school_id', user.school_id)
          .eq('student_id', student.id)
      ]);

      const targetClassId = enrollment?.class_id || student.class_id;
      let plan = null;
      if (targetClassId) {
        const { data: planData } = await supabase
          .from('fee_plans')
          .select('*')
          .eq('school_id', user.school_id)
          .eq('class_id', targetClassId)
          .eq('academic_year_id', activeYearId)
          .maybeSingle();
        plan = planData;
      }

      const auditYrObj = academicYears.find(y => y.id === activeYearId) || null;
      const auditYrScope = getAcademicYearScope(academicYears, auditYrObj);

      let payments = [...(rawPayments?.filter((p: any) => {
        const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
        const effYr = pCamp?.academic_year_id || p?.academic_year_id || null;
        if (effYr) return effYr === activeYearId;
        return auditYrScope.allowUntaggedLegacy;
      }) || [])];

      // Synchronisation en direct des dépôts mobiles Tranzak (MonCash & NatCash) pour l'audit et le relevé
      try {
        const studentFullName = `${student.first_name || ''} ${student.last_name || ''}`.trim();
        const syncRes = await fetch('/api/tranzak/sync-student-payments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: student.id,
            schoolId: user.school_id,
            studentName: studentFullName
          })
        });
        if (syncRes.ok) {
          const syncJson = await syncRes.json().catch(() => ({}));
          const remoteTxs = Array.isArray(syncJson?.transactions) ? syncJson.transactions : [];
          for (const tx of remoteTxs) {
            const txRef = tx.reference || tx.metadata?.order_id || tx.transaction_id;
            const txId = tx.transaction_id || tx.id;
            const exists = payments.some((p: any) =>
              p.reference_number === txRef ||
              p.reference_number === txId ||
              p.id === txId ||
              p.id === txRef ||
              p.moncash_order_id === txRef ||
              p.moncash_transaction_id === txId
            );
            if (!exists) {
              const operator = (tx.payment_method || tx.metadata?.operator || 'moncash').toLowerCase().includes('natcash') ? 'NatCash' : 'MonCash';
              payments.push({
                id: txId || txRef,
                created_at: tx.completed_at || tx.created_at || new Date().toISOString(),
                date: tx.completed_at || tx.created_at || new Date().toISOString(),
                amount: Number(tx.amount || 0),
                amount_htg_equivalent: Number(tx.amount || 0),
                currency: tx.currency || 'HTG',
                fee_type: 'CREDIT_PORTEFEUILLE',
                nature: 'Recharge Portefeuille',
                payment_method: operator,
                reference_number: txRef || txId,
                receipt_number: txRef || (txId || '').slice(-8).toUpperCase(),
                moncash_order_id: txRef,
                moncash_transaction_id: txId,
                status: 'VALIDE',
                moncash_status: 'COMPLETED',
                description: `Recharge Portefeuille ${operator} - ${studentFullName} • Tx: ${txId || txRef}`,
                academic_year_id: activeYearId,
                phone: tx.customer?.phone || null
              });
            }
          }
        }
      } catch (e) {
        console.warn('Sync Tranzak in loadStudentAudit warning:', e);
      }

      payments.sort((a, b) => new Date(b.date || b.created_at).getTime() - new Date(a.date || a.created_at).getTime());
      const exchangeRate = rateRes?.[0]?.rate_usd_to_htg || 132.50;
      const campaignData = campaignResData || [];

      const activeCampaignMap = new Map<string, any>();
      campaignData.forEach((fee: any) => {
        if (!fee.campaign || fee.campaign.academic_year_id !== activeYearId) return;
        const cid = String(fee.campaign.id || fee.campaign_id || fee.id);
        if (!activeCampaignMap.has(cid)) {
          activeCampaignMap.set(cid, {
            ...fee.campaign,
            custom_amount: fee.custom_amount,
            adjustment_reason: fee.adjustment_reason,
            fee_id: fee.id
          });
        }
      });
      const activeCampaigns = Array.from(activeCampaignMap.values());

      let campaignsExpected = activeCampaigns.reduce((sum, camp) => {
        const required = camp.custom_amount !== null && camp.custom_amount !== undefined ? Number(camp.custom_amount) : Number(camp.amount);
        return sum + required;
      }, 0);

      const { data: prevEnrollments } = await supabase
        .from('enrollments')
        .select('id')
        .eq('school_id', user.school_id)
        .eq('student_id', student.id)
        .neq('academic_year_id', activeYearId)
        .limit(1);
      const isReenroll = prevEnrollments && prevEnrollments.length > 0;

      const inscriptionHTG = plan ? (isReenroll ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0)) : 0;
      const inscriptionUSD = plan ? (isReenroll ? Number(plan.reenrollment_fee_usd || 0) : Number(plan.inscription_fee_usd || 0)) : 0;
      
      const tuitionHTG = plan ? Number(plan.tuition_fee || 0) : 0;
      const tuitionUSD = plan ? Number(plan.tuition_fee_usd || 0) : 0;

      const miscHTG = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
      const miscUSD = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;

      let campaignsNativeHTG = 0;
      let campaignsNativeUSD = 0;
      activeCampaigns.forEach((camp) => {
        const required = camp.custom_amount !== null && camp.custom_amount !== undefined ? Number(camp.custom_amount) : Number(camp.amount || 0);
        if (camp.currency === 'USD') {
          campaignsNativeUSD += required;
        } else {
          campaignsNativeHTG += required;
        }
      });
      
      const tuitionAddition = Number(enrollment?.tuition_addition || 0);
      const totalDiscount = getStudentYearDiscount({
        student,
        enrollment: enrollment || null,
        yearScope: auditYrScope,
        targetYearId: activeYearId,
        schoolGlobalSettings: schoolDetails?.global_settings,
      }).amount;

      // Categorize payments accurately by nature/type/campaign
      const isCampaignPayment = (p: any) => {
        if (isWalletDeposit(p)) return false;
        const ft = String(p.fee_type || '').toUpperCase();
        if (ft === 'CREDIT_PORTEFEUILLE' || String(p.type || '').toUpperCase() === 'CREDIT_PORTEFEUILLE') return false;
        const text = `${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
        if (text.includes('portefeuille')) return false;
        if (p.ad_hoc_campaign_id || p.campaign_id) return true;
        if (ft === 'AD_HOC' || ft === 'CAMPAGNE' || ft === 'CAMPAIGN') return true;
        if (text.includes('campagne') || text.includes('adhoc') || text.includes('ad-hoc')) return true;
        return activeCampaigns.some((camp: any) => {
          const cName = String(camp.name || '').trim().toLowerCase();
          const cType = String(camp.type || '').trim().toLowerCase();
          return Boolean(
            cName && (
              text.includes(cName) ||
              (cName.includes('assurance') && text.includes('assurance')) ||
              (cType && cType !== 'autre' && text.includes(cType))
            )
          );
        });
      };
      const isAdmissionPayment = (p: any) => {
        const feeType = (p.fee_type || '').toLowerCase();
        const nature = (p.nature || '').toLowerCase();
        const type = (p.type || '').toLowerCase();
        const desc = (p.description || '').toLowerCase();
        return (
          feeType.includes('inscri') ||
          feeType.includes('admiss') ||
          feeType.includes('reinscri') ||
          feeType.includes('réinscri') ||
          nature.includes('inscri') ||
          nature.includes('admiss') ||
          nature.includes('reinscri') ||
          nature.includes('réinscri') ||
          nature.includes('entree') ||
          nature.includes('entrée') ||
          type.includes('inscri') ||
          type.includes('admiss') ||
          type.includes('reinscri') ||
          type.includes('réinscri') ||
          type.includes('entree') ||
          type.includes('entrée') ||
          desc.includes('inscri') ||
          desc.includes('admiss') ||
          desc.includes('reinscri') ||
          desc.includes('réinscri')
        );
      };
      const isMiscPayment = (p: any) => {
        const feeType = (p.fee_type || '').toLowerCase();
        const nature = (p.nature || '').toLowerCase();
        const type = (p.type || '').toLowerCase();
        const desc = (p.description || '').toLowerCase();
        return (
          feeType.includes('divers') ||
          feeType.includes('misc') ||
          nature.includes('divers') ||
          type.includes('divers') ||
          desc.includes('divers')
        );
      };

      const validPayments = payments?.filter(p => {
        const cancelInfo = parseCancellationInfo(p);
        return (
          isPaymentCompleted(p) &&
          !cancelInfo.isCancelled &&
          !cancelInfo.isPending &&
          !isWalletDeposit(p) &&
          !isSupplyPayment(p) &&
          isPaymentInDateRange(p, startDate, endDate)
        );
      }) || [];

      const admissionPayments = validPayments.filter(p => !isCampaignPayment(p) && isAdmissionPayment(p));
      const campaignPayments = validPayments.filter(p => isCampaignPayment(p));
      const miscPayments = validPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && isMiscPayment(p));
      const tuitionPayments = validPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && !isMiscPayment(p));

      const admissionBreakdown = computeFeeCategoryBalance(
        inscriptionHTG,
        inscriptionUSD,
        admissionPayments,
        exchangeRate
      );
      const admissionExpected = admissionBreakdown.effectiveDueHTG;
      const admissionPaid = admissionBreakdown.paidHTGEquiv;

      const miscBreakdown = computeFeeCategoryBalance(
        miscHTG,
        miscUSD,
        miscPayments,
        exchangeRate
      );
      const planMiscFee = miscBreakdown.effectiveDueHTG;
      const miscPaid = miscBreakdown.paidHTGEquiv;

      const tuitionBreakdown = computeFeeCategoryBalance(
        tuitionHTG,
        tuitionUSD,
        tuitionPayments,
        exchangeRate,
        totalDiscount
      );
      const tuitionFee = tuitionBreakdown.effectiveDueHTG;
      const tuitionPaid = tuitionBreakdown.paidHTGEquiv;

      campaignsExpected = 0;
      let campaignsPaid = 0;
      let campaignsRemaining = 0;
      const matchedCampaignPaymentIds = new Set<string>();

      activeCampaigns.forEach((camp: any) => {
        const cAmt = Number(camp.custom_amount !== null && camp.custom_amount !== undefined ? camp.custom_amount : camp.amount || 0);
        const cCurr = String(camp.currency || 'HTG').toUpperCase();
        const pHTG = cCurr === 'USD' ? 0 : cAmt;
        const pUSD = cCurr === 'USD' ? cAmt : 0;
        const cName = String(camp.name || '').trim().toLowerCase();
        const cPayments = campaignPayments.filter((p: any) => {
          if (camp.id && (p.ad_hoc_campaign_id === camp.id || p.campaign_id === camp.id)) return true;
          const text = `${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
          return Boolean(cName && (text.includes(cName) || (cName.includes('assurance') && text.includes('assurance'))));
        });
        cPayments.forEach((p: any) => {
          if (p.id) matchedCampaignPaymentIds.add(String(p.id));
        });
        const cBreakdown = computeFeeCategoryBalance(pHTG, pUSD, cPayments, exchangeRate);
        campaignsExpected += cBreakdown.effectiveDueHTG;
        campaignsPaid += cBreakdown.paidHTGEquiv;
        campaignsRemaining += cBreakdown.remainingHTGEquiv;
      });

      const orphanCampaignPayments = campaignPayments.filter((p: any) => !p.id || !matchedCampaignPaymentIds.has(String(p.id)));
      const orphanCampaignPaid = orphanCampaignPayments.reduce((sum: number, p: any) => {
        const eq = Number(p.amount_htg_equivalent);
        if (eq > 0 && !isNaN(eq)) return sum + eq;
        const raw = Number(p.amount || 0);
        return sum + (String(p.currency || 'HTG').toUpperCase() === 'USD' ? raw * exchangeRate : raw);
      }, 0);
      const hasOrphanCampaignPayments = orphanCampaignPayments.length > 0 && orphanCampaignPaid > 0;
      if (hasOrphanCampaignPayments) {
        campaignsPaid += orphanCampaignPaid;
        campaignsExpected += orphanCampaignPaid;
        campaignsNativeHTG += orphanCampaignPaid;
      }

      const originalDue = admissionExpected + tuitionFee + planMiscFee + tuitionAddition + campaignsExpected;
      const paid = admissionPaid + tuitionPaid + miscPaid + campaignsPaid;
      const rawCatBalance = admissionBreakdown.remainingHTGEquiv + tuitionBreakdown.remainingHTGEquiv + miscBreakdown.remainingHTGEquiv + campaignsRemaining;
      const totalDue = Math.max(paid, originalDue - totalDiscount);
      const netDiff = totalDue - paid;
      const balance = (netDiff <= 50 || rawCatBalance <= 50)
        ? 0
        : Math.min(Math.round(rawCatBalance), Math.max(0, Math.round(netDiff)));

      if (enrollment?.class_id) {
        setGenClass(enrollment.class_id);
      }
      setGenYear(activeYearId);

      setSelectedGenStudent({
        ...student,
        inscriptionFee: admissionExpected,
        tuitionFee,
        miscFee: planMiscFee,
        campaignsFee: campaignsExpected,
        admissionNativeHTG: inscriptionHTG,
        admissionNativeUSD: inscriptionUSD,
        admissionExpected,
        admissionPaid,
        tuitionNativeHTG: tuitionHTG,
        tuitionNativeUSD: tuitionUSD,
        tuitionExpected: tuitionFee,
        tuitionPaid,
        miscNativeHTG: miscHTG,
        miscNativeUSD: miscUSD,
        miscPaid,
        campaignsNativeHTG,
        campaignsNativeUSD,
        campaignsPaid,
        admissionPayments,
        tuitionPayments,
        miscPayments,
        campaignPayments,
        hasCampaigns: activeCampaigns.length > 0,
        hasOrphanCampaignPayments,
        orphanCampaignPaid,
        exchangeRate,
        tuitionAddition,
        tuitionDiscount: totalDiscount,
        studentDiscount: 0,
        totalDiscount,
        totalDue,
        paid,
        balance,
        className: enrollment?.class?.name || classes.find(c => c.id === student.class_id)?.name || 'N/A',
        academicYear: academicYears.find(y => y.id === activeYearId)?.label || activeYearId
      });
      setStudentHistory(payments || []);
    } catch (e) {
      console.error("Erreur audit élève", e);
    } finally {
      setLoading(false);
    }
  };

  // Synchronisation directe lorsqu'un élève est ciblé par URL (?studentId=... ou navigation state)
  const directStudentProcessedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!studentIdParam || !user?.school_id) return;
    const cacheKey = `${studentIdParam}-${yearParam || 'auto'}`;
    if (directStudentProcessedRef.current === cacheKey) return;

    const loadTargetStudentDirectly = async () => {
      try {
        setLoading(true);
        setActiveView('generator');

        // Récupération de la fiche avec isolation stricte multi-tenant (school_id)
        const { data: studentRecord, error: sErr } = await supabase
          .from('students')
          .select('id, reference_number, first_name, last_name, class_id, discount_amount, discount_label, campus_id, wallet_balance_htg')
          .eq('school_id', user.school_id)
          .eq('id', studentIdParam)
          .maybeSingle();

        if (sErr || !studentRecord) {
          console.error("Dossier introuvable pour relevé direct:", sErr);
          toast.error(`Impossible de charger le relevé de ce dossier (${terminology.student.toLowerCase()}).`);
          return;
        }

        if (
          !userCanSeeAllCampuses &&
          user.campus_id &&
          studentRecord.campus_id &&
          studentRecord.campus_id !== user.campus_id
        ) {
          toast.error("Accès refusé : ce dossier appartient à une autre annexe.");
          return;
        }

        // Détection de la classe et de l'année académique ciblée
        let targetYear = yearParam;
        let targetClass = studentRecord.class_id;

        const { data: enrollments } = await supabase
          .from('enrollments')
          .select('*, class:classes(id, name)')
          .eq('school_id', user.school_id)
          .eq('student_id', studentIdParam)
          .order('created_at', { ascending: false });

        if (enrollments && enrollments.length > 0) {
          const match = yearParam ? enrollments.find(e => e.academic_year_id === yearParam) : enrollments[0];
          const chosen = match || enrollments[0];
          targetYear = chosen.academic_year_id;
          if (chosen.class_id) targetClass = chosen.class_id;
        }

        if (!targetYear) {
          const { data: actYear } = await supabase
            .from('academic_years')
            .select('id')
            .eq('school_id', user.school_id)
            .eq('status', 'ACTIVE')
            .maybeSingle();
          targetYear = actYear?.id || academicYears.find(y => y.status === 'ACTIVE')?.id || academicYears[0]?.id || selectedYear || genYear;
        }

        if (targetYear) {
          setGenYear(targetYear);
          setSelectedYear(targetYear);
        }
        if (targetClass) {
          setGenClass(targetClass);
        }

        directStudentProcessedRef.current = cacheKey;
        await loadStudentAudit(studentRecord, targetYear);
      } catch (err) {
        console.error("Erreur lors du chargement direct du relevé:", err);
      } finally {
        setLoading(false);
      }
    };

    loadTargetStudentDirectly();
  }, [studentIdParam, yearParam, user?.school_id]);

  // Défilement fluide vers le relevé dès qu'il est chargé
  const statementCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedGenStudent && (studentIdParam || activeView === 'generator')) {
      setTimeout(() => {
        statementCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }, [selectedGenStudent?.id, studentIdParam, activeView]);

  const navigateAuditStudent = (direction: 'prev' | 'next') => {
    if (currentGenStudentIndex === -1 || availableStudentsForGen.length === 0) return;
    let nextIdx = direction === 'next' ? currentGenStudentIndex + 1 : currentGenStudentIndex - 1;
    if (nextIdx < 0) nextIdx = availableStudentsForGen.length - 1;
    if (nextIdx >= availableStudentsForGen.length) nextIdx = 0;
    const nextStudent = availableStudentsForGen[nextIdx];
    if (nextStudent) {
      loadStudentAudit(nextStudent);
    }
  };

  const exportBalancesToCSV = () => {
    if (loading || filteredBalances.length === 0) {
      toast.error("Aucune donnée disponible à exporter");
      return;
    }
    const classColumnLabel = terminology.option && terminology.option.toLowerCase() !== terminology.class.toLowerCase()
      ? `${terminology.option} / ${terminology.class}`
      : terminology.class;
    const headers = ['Matricule', terminology.student, classColumnLabel, 'Total Dû (HTG)', 'Total Payé (HTG)', 'Solde Dû (HTG)', 'Statut Compte'];
    const rows = filteredBalances.map(b => [
      `"${(b.reference_number || (b.id || '').substring(0, 8).toUpperCase()).replace(/"/g, '""')}"`,
      `"${(b.fullName || '').replace(/"/g, '""')}"`,
      `"${(b.className || '').replace(/"/g, '""')}"`,
      Math.round(b.totalDue ?? 0),
      Math.round(b.paid ?? 0),
      Math.round(b.balance ?? 0),
      (b.balance ?? 0) === 0 ? 'À JOUR (SOLDÉ)' : 'DÉBITEUR'
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(';'), ...rows.map(e => e.join(';'))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Releve_Soldes_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Registre des soldes exporté en CSV');
  };

  const exportToPDF = async () => {
    const targetStudent = selectedGenStudent || printPreview;
    if (!targetStudent) {
      toast.error(`Veuillez sélectionner un(e) ${(terminology.student || 'élève').toLowerCase()} avant d'exporter`);
      return;
    }
    if (loading) {
      toast.error("Veuillez patienter pendant le chargement complet du relevé...");
      return;
    }
    setIsExporting(true);
    let openedTemporarily = false;
    try {
      let element = document.getElementById('releve-compte-print');
      if (!element) {
        setPrintPreview(targetStudent);
        openedTemporarily = true;
        await new Promise(resolve => setTimeout(resolve, 400));
        element = document.getElementById('releve-compte-print');
      }

      if (!element) {
        toast.error("Impossible de préparer le document pour l'export.");
        return;
      }

      // Ensure fonts and assets are ready
      if (document.fonts) {
        await document.fonts.ready;
      }
      await new Promise(resolve => setTimeout(resolve, 200));

      const canvas = await html2canvas(element, { 
        scale: 2, 
        useCORS: true, 
        logging: false,
        imageTimeout: 30000,
        windowWidth: 1200,
        onclone: (clonedDoc) => {
          fixOklchForCanvas(clonedDoc);
        }
      });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      const pageHeight = pdf.internal.pageSize.getHeight();

      let heightLeft = pdfHeight;
      let position = 0;

      pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position -= pageHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
        heightLeft -= pageHeight;
      }

      addSecurityWatermark(pdf, { user, ipAddress });
      const studentNameClean = formatStudentName(targetStudent.last_name, targetStudent.first_name).fullName.replace(/\s+/g, '_') || 'Eleve';
      pdf.save(`Releve_${studentNameClean}.pdf`);
      toast.success("PDF du Relevé de compte téléchargé avec succès");
    } catch (error) {
      console.error("Erreur export PDF:", error);
      toast.error("Erreur lors de l'export PDF");
    } finally {
      if (openedTemporarily) {
        setPrintPreview(null);
      }
      setIsExporting(false);
    }
  };

  if (loading && !isCalculatingBalances) {
    return (
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/80 shadow-sm my-4">
        <FluidLoadingState 
          message="Chargement des relevés de comptes & audits financiers..." 
          subtext={`Analyse des comptes (${terminology.students.toLowerCase()}), échéanciers et versements en cours...`} 
        />
        <SkeletonTable rows={5} />
      </div>
    );
  }

  const activeSessionObjForBalances = academicYears.find(y => y.id === selectedYear) || null;
  const activeSessionObjForGen = academicYears.find(y => y.id === (genYear || selectedYear)) || null;
  const nonRevenueInSession =
    auditDiagnosticInfo.excludedPaymentsCount +
    auditDiagnosticInfo.walletDepositsCount +
    auditDiagnosticInfo.suppliesPaymentsCount;

  return (
    <div className="max-w-7xl mx-auto space-y-3.5 sm:space-y-4 animate-in fade-in duration-300 pb-16 print:p-0">
      
      {/* NAVIGATION & HEADER MULTI-CAMPUS */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden bg-white p-3.5 sm:p-4 rounded-2xl shadow-xs border border-slate-200/80">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-indigo-600 font-extrabold text-[10px] uppercase tracking-[0.18em] flex-wrap">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />
            <span>ÉCONOMAT • AUDIT FINANCIER</span>
            {!isSingleCampus && activeCampusName && (
              <>
                <span className="text-slate-300">•</span>
                <span className="bg-indigo-50 text-indigo-800 px-2 py-0.5 rounded-md border border-indigo-100 font-extrabold inline-flex items-center gap-1">
                  <Globe size={10} className="text-indigo-600 shrink-0" />
                  <span>{activeCampusName}</span>
                </span>
              </>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight leading-tight">
            Relevé de Compte & Audit Financier
          </h2>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 w-full lg:w-auto gap-1 overflow-x-auto no-scrollbar">
          <button 
            onClick={() => setActiveView('balances')}
            className={`flex-1 sm:flex-initial px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${activeView === 'balances' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'}`}
          >
            <History size={14} className="shrink-0" />
            <span>Registre des Soldes</span>
          </button>
          <button 
            onClick={() => setActiveView('audit_data')}
            className={`flex-1 sm:flex-initial px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${activeView === 'audit_data' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'}`}
          >
            <SearchCheck size={14} className="shrink-0" />
            <span>Facturé vs Encaissé</span>
          </button>
          <button 
            onClick={() => { setActiveView('generator'); setSelectedGenStudent(null); }}
            className={`flex-1 sm:flex-initial px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${activeView === 'generator' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'}`}
          >
            <FileText size={14} className="shrink-0" />
            <span>Audit Individuel</span>
          </button>
        </div>
      </div>

      {activeView === 'balances' ? (
        <>
          {/* CARTES DE SYNTHÈSE FINANCIÈRE (COMPACTES) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 print:hidden">
            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider truncate">Engagement Total</span>
                <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
                  <Wallet size={14} />
                </div>
              </div>
              <p className="text-lg sm:text-xl font-black text-slate-900 tracking-tight tabular-nums leading-tight">
                {fmtNum(totalDueSum)} <span className="text-[11px] font-bold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] font-semibold text-slate-400 truncate">Hors fournitures / économat</p>
            </div>

            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider truncate">Total Recouvré</span>
                <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
                  <CheckCircle2 size={14} />
                </div>
              </div>
              <p className="text-lg sm:text-xl font-black text-emerald-600 tracking-tight tabular-nums leading-tight">
                {fmtNum(totalPaidSum)} <span className="text-[11px] font-bold text-slate-400">HTG</span>
              </p>
              <div className="flex items-center gap-2 pt-0.5">
                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${Math.min(100, Number(recoveryRate))}%` }} />
                </div>
                <span className="text-[10px] font-extrabold text-emerald-700 tabular-nums">{recoveryRate}%</span>
              </div>
            </div>

            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider truncate">Solde Restant Dû</span>
                <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg shrink-0">
                  <TrendingDown size={14} />
                </div>
              </div>
              <p className="text-lg sm:text-xl font-black text-rose-600 tracking-tight tabular-nums leading-tight">
                {fmtNum(totalBalanceSum)} <span className="text-[11px] font-bold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] font-bold text-rose-500 truncate">
                {debtorsCount} {debtorsCount > 1 ? terminology.students.toLowerCase() : terminology.student.toLowerCase()} débiteur{debtorsCount > 1 ? 's' : ''}
              </p>
            </div>

            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center justify-between gap-2 text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider truncate">Comptes à Jour</span>
                <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
                  <ShieldCheck size={14} />
                </div>
              </div>
              <p className="text-lg sm:text-xl font-black text-slate-900 tracking-tight tabular-nums leading-tight">
                {paidCount} <span className="text-xs font-bold text-slate-400">/ {filteredBalances.length}</span>
              </p>
              <p className="text-[10px] font-bold text-emerald-600 truncate">Dossiers entièrement soldés</p>
            </div>
          </div>

          {/* BARRE DE FILTRES COMPACTE (2 LIGNES) */}
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-xs border border-slate-200/80 space-y-3 print:hidden">
            {/* Ligne 1 : Session / Classe / Recherche */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Calendar size={11} className="text-indigo-600" /> {terminology.academicYear}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYear}
                  onSelectYear={(yearId) => setSelectedYear(yearId)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Layers size={11} className="text-indigo-600" /> {terminology.option && terminology.option.toLowerCase() !== terminology.class.toLowerCase() ? `${terminology.class} / ${terminology.option}` : terminology.class}
                </label>
                <ClassSelectorPill
                  classes={classesWithEnrollmentsForBalances}
                  selectedClassId={selectedClass}
                  onSelectClass={(id) => setSelectedClass(id)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  allowAll={true}
                  allLabel={`Toutes (${classesWithEnrollmentsForBalances.length})`}
                  labelPrefix={`${terminology.class} :`}
                  className="w-full"
                />
              </div>

              <div className="space-y-1 sm:col-span-2 lg:col-span-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Search size={11} className="text-indigo-600" /> Recherche {terminology.student}
                </label>
                <div className="relative group">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={14} />
                  <input 
                    type="text" 
                    placeholder="Nom ou matricule..."
                    className="w-full pl-9 pr-8 py-2 bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  {searchTerm && (
                    <button onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold p-0.5 cursor-pointer">
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Ligne 2 : Période compacte + Raccourcis + Statut + Export */}
            <div className="pt-2.5 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="grid grid-cols-1 min-[440px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Du</span>
                    <div className="flex-1 min-w-0">
                      <DatePickerPill
                        selectedDate={startDate}
                        onSelectDate={(d) => setStartDate(d)}
                        placeholder="Date début"
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        showQuickArrows={false}
                        showTodayBadge={false}
                        clearable={true}
                        className="w-full"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Au</span>
                    <div className="flex-1 min-w-0">
                      <DatePickerPill
                        selectedDate={endDate}
                        onSelectDate={(d) => setEndDate(d)}
                        placeholder="Date fin"
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        showQuickArrows={false}
                        showTodayBadge={false}
                        clearable={true}
                        dropdownAlign="right"
                        className="w-full"
                      />
                    </div>
                  </div>
                  {(startDate || endDate) && (
                    <button
                      type="button"
                      onClick={() => handleSetDatePreset('clear')}
                      className="justify-self-start p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors cursor-pointer shrink-0"
                      title="Effacer la période"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  <button type="button" onClick={() => handleSetDatePreset('today')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 transition-colors cursor-pointer">Auj.</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_month')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 transition-colors cursor-pointer">Mois</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_quarter')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 transition-colors cursor-pointer">Trim.</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_year')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 transition-colors cursor-pointer">Année</button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  <button
                    onClick={() => setBalanceFilter('ALL')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all shrink-0 cursor-pointer ${balanceFilter === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    Tous ({studentBalances.length})
                  </button>
                  <button
                    onClick={() => setBalanceFilter('DEBTORS')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all shrink-0 flex items-center gap-1 cursor-pointer ${balanceFilter === 'DEBTORS' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 hover:bg-rose-100'}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${balanceFilter === 'DEBTORS' ? 'bg-white' : 'bg-rose-500'}`} />
                    Débiteurs ({studentBalances.filter(b => b.balance > 0).length})
                  </button>
                  <button
                    onClick={() => setBalanceFilter('PAID')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all shrink-0 flex items-center gap-1 cursor-pointer ${balanceFilter === 'PAID' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${balanceFilter === 'PAID' ? 'bg-white' : 'bg-emerald-500'}`} />
                    À Jour ({studentBalances.filter(b => b.balance === 0).length})
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={exportBalancesToCSV}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-[11px] transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Download size={13} />
                    CSV
                  </button>
                  <button 
                    onClick={() => window.print()}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-bold text-[11px] transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer size={13} />
                    Imprimer
                  </button>
                </div>
              </div>
            </div>

            {activeSessionObjForBalances && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-100 text-[10.5px] font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1 text-indigo-700 font-bold">
                  <Calendar size={11} />
                  Session {activeSessionObjForBalances.label}
                </span>
                <span>
                  Du <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForBalances.start_date)}</strong> au <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForBalances.end_date)}</strong>
                </span>
                {activeSessionObjForBalances.created_at && (
                  <span>• Créée le <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForBalances.created_at)}</strong></span>
                )}
                {auditDiagnosticInfo.excludedPaymentsCount > 0 && (
                  <span className="text-amber-700 font-bold">
                    • {auditDiagnosticInfo.excludedPaymentsCount} annulé(s)/en attente exclu(s)
                  </span>
                )}
                {auditDiagnosticInfo.suppliesPaymentsCount > 0 && (
                  <span className="text-sky-700 font-bold">
                    • {auditDiagnosticInfo.suppliesPaymentsCount} économat hors {(terminology.tuition || 'frais').toLowerCase()}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* TABLEAU DES SOLDES */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-slate-900 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-white/10 rounded-lg border border-white/10 shrink-0">
                  <TrendingUp size={16} className="text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold tracking-tight truncate">Registre des Soldes — {terminology.students}</h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                    {filteredBalances.length} {filteredBalances.length > 1 ? terminology.students.toLowerCase() : terminology.student.toLowerCase()} affiché{filteredBalances.length > 1 ? 's' : ''} sur {studentBalances.length}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setIsScrollHeightMode(!isScrollHeightMode)}
                  className={`print:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold text-[10.5px] transition-all cursor-pointer border whitespace-nowrap ${
                    isScrollHeightMode
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/10'
                  }`}
                  title={isScrollHeightMode ? "Hauteur normale par page" : "Vue déroulante avec en-tête figé"}
                >
                  {isScrollHeightMode ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                  <span className="hidden xs:inline">{isScrollHeightMode ? 'Compact' : 'Défilant'}</span>
                </button>
                <div className="text-right">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block leading-none">Solde Total Filtré</span>
                  <span className="text-base font-black text-rose-400 tabular-nums">{fmtNum(totalBalanceSum)} HTG</span>
                </div>
              </div>
            </div>

            {isScrollable && (
              <div className="px-3 sm:px-4 py-1.5 bg-slate-800 text-slate-300 border-b border-slate-700/80 flex items-center justify-between gap-2 text-[10.5px] print:hidden">
                <span className="inline-flex items-center gap-1.5 text-indigo-300 font-bold whitespace-nowrap">
                  <MoveHorizontal size={12} className="text-indigo-400 shrink-0" />
                  Faites défiler pour voir toutes les colonnes
                </span>
                <div className="flex items-center gap-0.5 bg-white/10 p-0.5 rounded-md border border-white/10 shrink-0">
                  <button type="button" onClick={() => scrollTable('left')} disabled={!canScrollLeft} className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 cursor-pointer"><ChevronLeft size={13} /></button>
                  <button type="button" onClick={() => scrollTable('right')} disabled={!canScrollRight} className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 cursor-pointer"><ChevronRight size={13} /></button>
                </div>
              </div>
            )}
            
            <div 
              ref={tableContainerRef}
              onScroll={checkScroll}
              className={`w-full overflow-x-auto ${isScrollable ? 'table-scrollbar' : 'custom-scrollbar'} print:overflow-visible transition-all overscroll-x-contain touch-pan-x ${
                isScrollHeightMode 
                  ? 'max-h-[58vh] sm:max-h-[65vh] overflow-y-auto relative overscroll-contain' 
                  : ''
              }`}
            >
              {isCalculatingBalances ? (
                <div className="p-14 text-center space-y-2.5">
                  <RefreshCcw className="animate-spin text-indigo-600 mx-auto" size={28} />
                  <p className="text-slate-500 font-bold text-xs uppercase tracking-widest">Calcul des soldes en cours...</p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead className={isScrollHeightMode ? 'sticky top-0 z-20 shadow-2xs' : ''}>
                    <tr className="bg-slate-50 text-slate-500 text-[10px] font-black uppercase tracking-wider border-b border-slate-200/80">
                      <th className="px-4 py-2.5 whitespace-nowrap">{terminology.student}</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">{terminology.option || terminology.class}</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Progression</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Dû Total</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Total Payé</th>
                      <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Solde Dû</th>
                      <th className="px-3.5 py-2.5 text-center whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedBalances.map((b) => {
                      const paidPct = b.totalDue > 0 ? Math.min(100, Math.round((b.paid / b.totalDue) * 100)) : 100;
                      const matLabel = b.reference_number ? String(b.reference_number).toUpperCase() : `ID: ${b.id.substring(0, 6).toUpperCase()}`;

                      return (
                        <tr key={b.id} className="group hover:bg-indigo-50/30 transition-colors">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-700 font-black text-[11px] shrink-0 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                                {b.last_name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 text-xs sm:text-[13px] truncate leading-tight">{b.fullName}</p>
                                <p className="text-[10px] font-mono text-slate-400 font-bold leading-tight mt-0.5">{matLabel}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span 
                              title={b.className}
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 border border-slate-200/90 text-slate-800 rounded-lg font-bold text-[11px] max-w-[160px] truncate"
                            >
                              <span className="truncate">{b.className}</span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <div className="flex flex-col items-center gap-0.5 min-w-[90px] max-w-[120px] mx-auto">
                              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div 
                                  className={`h-full rounded-full ${paidPct === 100 ? 'bg-emerald-500' : paidPct > 50 ? 'bg-indigo-500' : 'bg-rose-500'}`}
                                  style={{ width: `${paidPct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-bold text-slate-500 tabular-nums">{paidPct}%</span>
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold text-slate-700 text-xs whitespace-nowrap tabular-nums">
                            {fmtNum(b.totalDue)} G
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold text-emerald-600 text-xs whitespace-nowrap tabular-nums">
                            {fmtNum(b.paid)} G
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <span className={`inline-block px-2.5 py-0.5 rounded-lg font-black text-[11px] tabular-nums ${
                              b.balance > 0 
                                ? 'bg-rose-50 text-rose-600 border border-rose-200/70' 
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                            }`}>
                              {b.balance > 0 ? `${fmtNum(b.balance)} G` : 'SOLDÉ'}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                            <button 
                              onClick={() => {
                                setActiveView('generator');
                                if (b.classId) setGenClass(b.classId);
                                if (selectedYear) setGenYear(selectedYear);
                                loadStudentAudit(b, selectedYear);
                                setTimeout(() => {
                                  statementCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }, 150);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-200 text-slate-700 font-bold rounded-lg text-[11px] hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                            >
                              <Eye size={12} />
                              Audit
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredBalances.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-12 text-center text-slate-400 italic font-medium text-xs">
                          Aucun(e) {terminology.student.toLowerCase()} correspondant aux critères de filtre.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
            
            {totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 bg-slate-50/50 print:hidden">
                <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                  <span className="font-bold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span>–<span className="font-bold text-slate-900">{Math.min(currentPage * itemsPerPage, filteredBalances.length)}</span> sur <span className="font-bold text-slate-900">{filteredBalances.length}</span>
                </p>
                <div className="flex gap-1 overflow-x-auto max-w-full">
                  {Array.from({ length: totalPages }).map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setCurrentPage(idx + 1)}
                      className={`w-7 h-7 flex items-center justify-center rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        currentPage === idx + 1
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      ) : activeView === 'audit_data' ? (
        /* VUE AUDIT DES DONNÉES FACTURÉ VS ENCAISSÉ */
        <div className="space-y-3.5 sm:space-y-4 animate-in fade-in duration-300">
          
          {/* BANDEAU DIAGNOSTIC COMPACT & COHÉRENT PAR SESSION */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-xs border border-indigo-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-100 shrink-0">
                  <SearchCheck size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-sm tracking-tight text-slate-900">Comparatif Facturé vs Encaissé</h3>
                    <span className="px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Session isolée
                    </span>
                  </div>
                  <p className="text-slate-500 text-[11px] font-medium truncate">
                    Encaissements validés hors économat et recharges portefeuille.
                  </p>
                </div>
              </div>
              
              <button
                onClick={() => {
                  toast.info("Actualisation des données en cours...");
                  calculateBalances();
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 shrink-0"
              >
                <RefreshCcw size={12} className={isCalculatingBalances ? "animate-spin" : ""} />
                Actualiser
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2.5 border-t border-slate-100 text-xs">
              <div className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                <span className="text-[9.5px] text-slate-500 uppercase font-bold tracking-wider block">Reçus Session</span>
                <p className="text-indigo-900 font-black text-sm tabular-nums">{auditDiagnosticInfo.sessionPaymentsCount}</p>
              </div>
              <div className="bg-emerald-50/50 px-3 py-2 rounded-xl border border-emerald-200/70">
                <span className="text-[9.5px] text-emerald-700 uppercase font-bold tracking-wider block">Validés ({terminology.tuition})</span>
                <p className="text-emerald-800 font-black text-sm tabular-nums">{auditDiagnosticInfo.validTuitionPaymentsCount}</p>
              </div>
              <div className="bg-amber-50/50 px-3 py-2 rounded-xl border border-amber-200/70">
                <span className="text-[9.5px] text-amber-700 uppercase font-bold tracking-wider block">Hors Balance</span>
                <p className="text-amber-800 font-black text-sm tabular-nums" title={`${auditDiagnosticInfo.excludedPaymentsCount} annulé/attente • ${auditDiagnosticInfo.walletDepositsCount} avoir • ${auditDiagnosticInfo.suppliesPaymentsCount} économat`}>
                  {nonRevenueInSession}
                </p>
              </div>
              <div className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
                <span className="text-[9.5px] text-slate-500 uppercase font-bold tracking-wider block">Taux Officiel</span>
                <p className="text-slate-900 font-black text-sm tabular-nums">1 USD = {auditDiagnosticInfo.exchangeRateApplied} G</p>
              </div>
              <div className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80 col-span-2 sm:col-span-1">
                <span className="text-[9.5px] text-slate-500 uppercase font-bold tracking-wider block">Effectif</span>
                <p className="text-slate-900 font-black text-sm tabular-nums">{auditDiagnosticInfo.totalStudentsProcessed} {terminology.students.toLowerCase()}</p>
              </div>
            </div>
          </div>

          {/* CARTES DE SYNTHÈSE AUDIT */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block truncate">Total Facturé Net</span>
              <p className="text-lg sm:text-xl font-black text-slate-900 tracking-tight tabular-nums">{fmtNum(totalDueSum)} <span className="text-[11px] text-slate-400 font-bold">HTG</span></p>
              <p className="text-[10px] text-slate-500 font-semibold truncate">Engagements nets de bourses</p>
            </div>
            
            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block truncate">Total Encaissé</span>
              <p className="text-lg sm:text-xl font-black text-emerald-700 tracking-tight tabular-nums">{fmtNum(totalPaidSum)} <span className="text-[11px] text-slate-400 font-bold">HTG</span></p>
              <p className="text-[10px] text-emerald-700 font-bold truncate">Comptes ({terminology.students.toLowerCase()})</p>
            </div>

            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block truncate">Écart à Recouvrer</span>
              <p className="text-lg sm:text-xl font-black text-rose-700 tracking-tight tabular-nums">{fmtNum(totalBalanceSum)} <span className="text-[11px] text-slate-400 font-bold">HTG</span></p>
              <p className="text-[10px] text-rose-600 font-bold truncate">
                {debtorsCount} {debtorsCount > 1 ? terminology.students.toLowerCase() : terminology.student.toLowerCase()} en retard
              </p>
            </div>

            <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider block truncate">Recouvrement</span>
              <p className="text-lg sm:text-xl font-black text-indigo-700 tracking-tight tabular-nums">{recoveryRate}%</p>
              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-1">
                <div className="bg-indigo-600 h-full rounded-full transition-all" style={{ width: `${Math.min(100, Number(recoveryRate))}%` }} />
              </div>
            </div>
          </div>

          {/* BARRE DE FILTRES COMPACTE (INCLUANT ANNÉE + CLASSES INSCRITES) */}
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Calendar size={11} className="text-indigo-600" /> {terminology.academicYear}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYear}
                  onSelectYear={(yearId) => setSelectedYear(yearId)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Layers size={11} className="text-indigo-600" /> {terminology.option && terminology.option.toLowerCase() !== terminology.class.toLowerCase() ? `${terminology.class} / ${terminology.option}` : terminology.class}
                </label>
                <ClassSelectorPill
                  classes={classesWithEnrollmentsForBalances}
                  selectedClassId={selectedClass}
                  onSelectClass={(id) => setSelectedClass(id)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  allowAll={true}
                  allLabel={`Toutes (${classesWithEnrollmentsForBalances.length})`}
                  labelPrefix={`${terminology.class} :`}
                  className="w-full"
                />
              </div>

              <div className="space-y-1 sm:col-span-2 lg:col-span-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Search size={11} className="text-indigo-600" /> Recherche {terminology.student}
                </label>
                <div className="relative group">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={14} />
                  <input
                    type="text"
                    placeholder={`Nom ou matricule (${terminology.student.toLowerCase()})...`}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-8 py-2 bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all"
                  />
                  {searchTerm && (
                    <button onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer">
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-1 min-[440px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Du</span>
                  <div className="flex-1 min-w-0">
                    <DatePickerPill
                      selectedDate={startDate}
                      onSelectDate={(d) => setStartDate(d)}
                      placeholder="Date début"
                      variant="field"
                      size="sm"
                      colorScheme="indigo"
                      showQuickArrows={false}
                      showTodayBadge={false}
                      clearable={true}
                      className="w-full"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Au</span>
                  <div className="flex-1 min-w-0">
                    <DatePickerPill
                      selectedDate={endDate}
                      onSelectDate={(d) => setEndDate(d)}
                      placeholder="Date fin"
                      variant="field"
                      size="sm"
                      colorScheme="indigo"
                      showQuickArrows={false}
                      showTodayBadge={false}
                      clearable={true}
                      dropdownAlign="right"
                      className="w-full"
                    />
                  </div>
                </div>
                {(startDate || endDate) && (
                  <button type="button" onClick={() => handleSetDatePreset('clear')} className="justify-self-start p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer shrink-0" title="Effacer la période">
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                <button type="button" onClick={() => handleSetDatePreset('today')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Auj.</button>
                <button type="button" onClick={() => handleSetDatePreset('this_month')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Mois</button>
                <button type="button" onClick={() => handleSetDatePreset('this_quarter')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Trim.</button>
                <button type="button" onClick={() => handleSetDatePreset('this_year')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Année</button>
              </div>
            </div>
          </div>

          {/* TABLEAU COMPARATIF DÉTAILLÉ */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white">
              <div>
                <h4 className="font-bold text-sm tracking-tight">Audit : Facturé vs Encaissé par {terminology.student}</h4>
                <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">
                  {filteredBalances.length} {filteredBalances.length > 1 ? terminology.students.toLowerCase() : terminology.student.toLowerCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAuditScrollHeightMode(!isAuditScrollHeightMode)}
                className={`print:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold text-[10.5px] transition-all cursor-pointer border whitespace-nowrap ${
                  isAuditScrollHeightMode ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/10'
                }`}
              >
                {isAuditScrollHeightMode ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                <span>{isAuditScrollHeightMode ? 'Compact' : 'Défilant'}</span>
              </button>
            </div>

            {isAuditScrollable && (
              <div className="px-3 sm:px-4 py-1.5 bg-slate-800 text-slate-300 border-b border-slate-700/80 flex items-center justify-between gap-2 text-[10.5px] print:hidden">
                <span className="inline-flex items-center gap-1.5 text-indigo-300 font-bold whitespace-nowrap">
                  <MoveHorizontal size={12} className="text-indigo-400 shrink-0" />
                  Faites défiler pour voir toutes les colonnes
                </span>
                <div className="flex items-center gap-0.5 bg-white/10 p-0.5 rounded-md border border-white/10 shrink-0">
                  <button type="button" onClick={() => scrollAuditTable('left')} disabled={!canAuditScrollLeft} className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 cursor-pointer"><ChevronLeft size={13} /></button>
                  <button type="button" onClick={() => scrollAuditTable('right')} disabled={!canAuditScrollRight} className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 cursor-pointer"><ChevronRight size={13} /></button>
                </div>
              </div>
            )}

            <div 
              ref={auditTableContainerRef}
              onScroll={checkAuditScroll}
              className={`w-full overflow-x-auto ${isAuditScrollable ? 'table-scrollbar' : 'custom-scrollbar'} print:overflow-visible transition-all overscroll-x-contain touch-pan-x ${
                isAuditScrollHeightMode 
                  ? 'max-h-[58vh] sm:max-h-[65vh] overflow-y-auto relative overscroll-contain' 
                  : ''
              }`}
            >
              <table className="w-full text-left text-xs border-collapse min-w-[960px]">
                <thead className={isAuditScrollHeightMode ? 'sticky top-0 z-20 shadow-2xs' : ''}>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-black uppercase text-[10px] tracking-wider">
                    <th className="px-4 py-2.5 whitespace-nowrap">{terminology.student} / Matricule</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">{terminology.option || terminology.class}</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Facturé (HTG)</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Réductions</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Net Dû</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Encaissé</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Solde Dû</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">Taux</th>
                    <th className="px-2.5 py-2.5 text-center whitespace-nowrap">Statut</th>
                    <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBalances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400 italic font-medium">
                        Aucun(e) {terminology.student.toLowerCase()} ne correspond aux critères.
                      </td>
                    </tr>
                  ) : (
                    paginatedBalances.map((b) => {
                      const studentRate = b.totalDue > 0 ? Math.min(100, (b.paid / b.totalDue) * 100) : 100;
                      const isFullyPaid = b.balance <= 0;
                      const isPartial = b.paid > 0 && b.balance > 0;
                      const matLabel = b.reference_number ? String(b.reference_number).toUpperCase() : `ID: ${b.id.substring(0, 8).toUpperCase()}`;
                      
                      return (
                        <tr key={b.id} className="hover:bg-indigo-50/30 transition-colors">
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900 text-xs sm:text-[13px] leading-tight">{b.fullName}</div>
                            <div className="text-[10px] text-slate-400 font-mono font-bold mt-0.5">{matLabel}</div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span title={b.className} className="inline-flex items-center px-2 py-0.5 bg-slate-100 border border-slate-200 font-bold text-slate-800 rounded-lg text-[11px] max-w-[150px] truncate">
                              {b.className}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtNum(b.originalDue || 0)} G
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-rose-600 whitespace-nowrap tabular-nums">
                            {b.totalDiscount > 0 ? `-${fmtNum(b.totalDiscount)} G` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-black text-slate-900 whitespace-nowrap tabular-nums">
                            {fmtNum(b.totalDue)} G
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                            <div className="font-black text-emerald-700">{fmtNum(b.paid)} G</div>
                            <div className="text-[9.5px] text-slate-400 font-semibold">{b.paymentCount || 0} vers.</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-black text-rose-700 whitespace-nowrap tabular-nums">
                            {fmtNum(b.balance)} G
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap tabular-nums">
                            <span className={`font-mono text-[11px] font-black ${isFullyPaid ? 'text-emerald-700' : isPartial ? 'text-amber-700' : 'text-rose-700'}`}>
                              {studentRate.toFixed(0)}%
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 text-center whitespace-nowrap">
                            {isFullyPaid ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Soldé
                              </span>
                            ) : isPartial ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                Partiel
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-rose-50 text-rose-700 border border-rose-200">
                                Impayé
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <button
                              onClick={() => {
                                setActiveView('generator');
                                if (b.classId) setGenClass(b.classId);
                                if (selectedYear) setGenYear(selectedYear);
                                loadStudentAudit(b, selectedYear);
                                setTimeout(() => {
                                  statementCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }, 150);
                              }}
                              className="px-2.5 py-1 bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-600 hover:text-white rounded-lg text-[11px] font-bold transition-all inline-flex items-center gap-1 cursor-pointer active:scale-95 whitespace-nowrap"
                            >
                              <FileText size={12} />
                              Audit
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between bg-slate-50/80">
                <span className="text-[11px] text-slate-600 font-bold">Page {currentPage} / {totalPages}</span>
                <div className="flex gap-1">
                  {Array.from({ length: totalPages }).map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setCurrentPage(idx + 1)}
                      className={`w-7 h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${currentPage === idx + 1 ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'}`}
                    >
                      {idx + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* GÉNÉRATEUR D'AUDIT INDIVIDUEL */
        <div className="max-w-7xl mx-auto animate-in fade-in duration-300 print:hidden space-y-3.5 sm:space-y-4">
          
          {/* BARRE DE SÉLECTION COMPACTE */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 p-3.5 sm:p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Calendar size={11} className="text-indigo-600" /> 1. {terminology.academicYear}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={genYear}
                  onSelectYear={(yearId) => setGenYear(yearId)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Layers size={11} className="text-indigo-600" /> 2. {terminology.class}
                </label>
                <ClassSelectorPill
                  classes={classesWithEnrollmentsForGen}
                  selectedClassId={genClass}
                  onSelectClass={(id) => { setGenClass(id); setSelectedGenStudent(null); }}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  allowAll={false}
                  labelPrefix={`${terminology.class} :`}
                  className="w-full"
                />
              </div>

              <div className="space-y-1 sm:col-span-2 lg:col-span-1">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <User size={11} className="text-indigo-600" /> 3. {terminology.student} ({availableStudentsForGen.length})
                </label>
                <SelectPill
                  options={genStudentOptions}
                  value={selectedGenStudent?.id || ''}
                  onChange={(id) => {
                    const student = availableStudentsForGen.find(s => s.id === id);
                    if (student) loadStudentAudit(student);
                  }}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  searchable={true}
                  placeholder={`-- Choisir (${terminology.student.toLowerCase()}) --`}
                  icon={User}
                  className="w-full"
                />
              </div>
            </div>

            <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="grid grid-cols-1 min-[440px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                  <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Du</span>
                    <div className="flex-1 min-w-0">
                      <DatePickerPill
                        selectedDate={startDate}
                        onSelectDate={(d) => setStartDate(d)}
                        placeholder="Date début"
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        showQuickArrows={false}
                        showTodayBadge={false}
                        clearable={true}
                        className="w-full"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 sm:w-[224px]">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider shrink-0 w-5">Au</span>
                    <div className="flex-1 min-w-0">
                      <DatePickerPill
                        selectedDate={endDate}
                        onSelectDate={(d) => setEndDate(d)}
                        placeholder="Date fin"
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        showQuickArrows={false}
                        showTodayBadge={false}
                        clearable={true}
                        dropdownAlign="right"
                        className="w-full"
                      />
                    </div>
                  </div>
                  {(startDate || endDate) && (
                    <button type="button" onClick={() => handleSetDatePreset('clear')} className="justify-self-start p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer shrink-0" title="Réinitialiser la période">
                      <X size={13} />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button type="button" onClick={() => handleSetDatePreset('today')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Auj.</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_month')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Mois</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_quarter')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Trim.</button>
                  <button type="button" onClick={() => handleSetDatePreset('this_year')} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 border border-slate-200 cursor-pointer">Année</button>
                </div>
              </div>

              {selectedGenStudent && availableStudentsForGen.length > 1 && (
                <div className="flex items-center justify-between lg:justify-end gap-2">
                  <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                    <strong className="text-slate-900">{currentGenStudentIndex + 1}</strong> / {availableStudentsForGen.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => navigateAuditStudent('prev')}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-[11px] flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <ArrowLeft size={12} /> Préc.
                    </button>
                    <button
                      onClick={() => navigateAuditStudent('next')}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-[11px] flex items-center gap-1 transition-all cursor-pointer"
                    >
                      Suiv. <ArrowRight size={12} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {activeSessionObjForGen && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-100 text-[10.5px] font-semibold text-slate-500">
                <span className="inline-flex items-center gap-1 text-indigo-700 font-bold">
                  <Calendar size={11} />
                  Session {activeSessionObjForGen.label}
                </span>
                <span>
                  Du <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForGen.start_date)}</strong> au <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForGen.end_date)}</strong>
                </span>
                {activeSessionObjForGen.created_at && (
                  <span>• Créée le <strong className="text-slate-700">{formatShortDateFR(activeSessionObjForGen.created_at)}</strong></span>
                )}
              </div>
            )}
          </div>

          {/* AUDIT DÉTAILLÉ */}
          {selectedGenStudent ? (
            <div className="space-y-3.5 sm:space-y-4 animate-in fade-in duration-300">
              
              {/* Entête Fiche */}
              <div ref={statementCardRef} className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 bg-indigo-600 text-white rounded-xl flex items-center justify-center font-black text-base shadow-xs shrink-0">
                    {selectedGenStudent.last_name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight truncate">
                      {formatStudentName(selectedGenStudent.last_name, selectedGenStudent.first_name).fullName}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-slate-500 mt-0.5">
                      <span className="bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 text-slate-700">
                        {terminology.class} : {selectedGenStudent.className}
                      </span>
                      <span className="font-mono text-slate-400">
                        {selectedGenStudent.reference_number ? `Mat. ${selectedGenStudent.reference_number}` : `ID: ${selectedGenStudent.id.substring(0, 8).toUpperCase()}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  <button
                    type="button"
                    onClick={() => navigate(`/eleves/detail/${selectedGenStudent.id}`)}
                    className="flex-1 md:flex-none px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all border border-slate-200 flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft size={14} />
                    Dossier
                  </button>
                  <button 
                    onClick={exportToPDF}
                    disabled={isExporting || loading}
                    className="flex-1 md:flex-none px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {isExporting ? <RefreshCcw size={14} className="animate-spin" /> : <FileDown size={14} />}
                    PDF
                  </button>
                  <button 
                    onClick={() => setPrintPreview(selectedGenStudent)}
                    className="flex-1 md:flex-none px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                  >
                    <Printer size={14} />
                    Imprimer
                  </button>
                </div>
              </div>

              {/* Portefeuille Détaillé & Multi-Devises */}
              <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl shrink-0">
                      <Wallet size={16} />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm tracking-tight">Ventilation des Frais & Multi-Devises</h4>
                      <p className="text-[11px] font-medium text-slate-500">Exigibles, versements et soldes par catégorie</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedGenStudent.exchangeRate && (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg border border-slate-200 tabular-nums">
                        1 USD = {selectedGenStudent.exchangeRate} HTG
                      </span>
                    )}
                    <div className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1.5 tabular-nums ${selectedGenStudent.balance > 0 ? 'bg-rose-50 text-rose-600 border border-rose-200/70' : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'}`}>
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      {selectedGenStudent.balance > 0 ? `Solde : ${fmtNum(selectedGenStudent.balance)} HTG` : 'Dossier Soldé'}
                    </div>
                  </div>
                </div>

                {/* Grid cards per fee category */}
                {(() => {
                  const showCamp = Boolean(
                    selectedGenStudent.hasCampaigns || 
                    (selectedGenStudent.campaignsPaid || 0) > 0 || 
                    (selectedGenStudent.campaignsFee || 0) > 0 || 
                    (selectedGenStudent.campaignsNativeHTG || 0) > 0 || 
                    (selectedGenStudent.campaignsNativeUSD || 0) > 0 ||
                    (selectedGenStudent.campaignPayments && selectedGenStudent.campaignPayments.length > 0)
                  );
                  const showMisc = Boolean(
                    (selectedGenStudent.miscFee || 0) > 0 || 
                    (selectedGenStudent.miscPaid || 0) > 0 || 
                    (selectedGenStudent.miscNativeHTG || 0) > 0 || 
                    (selectedGenStudent.miscNativeUSD || 0) > 0 ||
                    (selectedGenStudent.miscPayments && selectedGenStudent.miscPayments.length > 0)
                  );
                  let colsClass = 'md:grid-cols-2';
                  if (showCamp && showMisc) colsClass = 'md:grid-cols-4';
                  else if (showCamp || showMisc) colsClass = 'md:grid-cols-3';

                  return (
                    <div className={`grid grid-cols-1 ${colsClass} gap-4`}>
                      {/* 1. Admission / Inscription */}
                      {(() => {
                        const details = getFeeRowDetails(
                          selectedGenStudent.admissionNativeHTG || 0,
                          selectedGenStudent.admissionNativeUSD || 0,
                          selectedGenStudent.admissionPaid || 0,
                          selectedGenStudent.exchangeRate || 132.50,
                          selectedGenStudent.admissionPayments
                        );
                        return (
                          <div className="bg-slate-50/70 rounded-2xl p-5 border border-slate-200/70 space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                              <span className="text-xs font-black uppercase text-slate-700 tracking-wider">Admission / Inscription</span>
                              <span className="text-[10px] bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded-lg font-black">FIXE</span>
                            </div>
                            <div className="space-y-2 text-xs">
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Frais Exigés :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-slate-900 block">{details.plannedNative}</span>
                                  {details.plannedEquiv && <span className="text-[10px] text-slate-400 font-mono block">{details.plannedEquiv}</span>}
                                </div>
                              </div>
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Montant Versé :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-emerald-600 block">{details.paidNative}</span>
                                  {details.paidEquiv && <span className="text-[10px] text-emerald-500 font-mono block">{details.paidEquiv}</span>}
                                </div>
                              </div>
                              <div className="border-t border-slate-200/60 pt-2 flex justify-between items-start">
                                <span className="font-bold text-slate-700">Reste à payer :</span>
                                <div className="text-right">
                                  <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                    {details.remainingNative}
                                  </span>
                                  {!details.isPaid && details.remainingEquiv && (
                                    <span className="text-[10px] font-semibold text-rose-400 font-mono block">{details.remainingEquiv}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* 2. Scolarité (Tuition) */}
                      {(() => {
                        const details = getFeeRowDetails(
                          selectedGenStudent.tuitionNativeHTG || 0,
                          selectedGenStudent.tuitionNativeUSD || 0,
                          selectedGenStudent.tuitionPaid || 0,
                          selectedGenStudent.exchangeRate || 132.50,
                          selectedGenStudent.tuitionPayments
                        );
                        return (
                          <div className="bg-slate-50/70 rounded-2xl p-5 border border-slate-200/70 space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                              <span className="text-xs font-black uppercase text-slate-700 tracking-wider">Frais {terminology.tuition}</span>
                              <span className="text-[10px] bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-lg font-black">CONTRAT</span>
                            </div>
                            <div className="space-y-2 text-xs">
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Frais Ajustés :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-slate-900 block">{details.plannedNative}</span>
                                  {details.plannedEquiv && <span className="text-[10px] text-slate-400 font-mono block">{details.plannedEquiv}</span>}
                                </div>
                              </div>
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Montant Versé :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-emerald-600 block">{details.paidNative}</span>
                                  {details.paidEquiv && <span className="text-[10px] text-emerald-500 font-mono block">{details.paidEquiv}</span>}
                                </div>
                              </div>
                              <div className="border-t border-slate-200/60 pt-2 flex justify-between items-start">
                                <span className="font-bold text-slate-700">Reste à payer :</span>
                                <div className="text-right">
                                  <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                    {details.remainingNative}
                                  </span>
                                  {!details.isPaid && details.remainingEquiv && (
                                    <span className="text-[10px] font-semibold text-rose-400 font-mono block">{details.remainingEquiv}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* 3. Campagnes Ad-hoc */}
                      {showCamp && (() => {
                        const details = getFeeRowDetails(
                          selectedGenStudent.campaignsNativeHTG || 0,
                          selectedGenStudent.campaignsNativeUSD || 0,
                          selectedGenStudent.campaignsPaid || 0,
                          selectedGenStudent.exchangeRate || 132.50,
                          selectedGenStudent.campaignPayments
                        );
                        return (
                          <div className="bg-slate-50/70 rounded-2xl p-5 border border-slate-200/70 space-y-3">
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-2">
                              <span className="text-xs font-black uppercase text-slate-700 tracking-wider">Campagnes & Activités</span>
                              <span className={`text-[10px] px-2 py-0.5 rounded-lg font-black ${selectedGenStudent.hasOrphanCampaignPayments ? 'bg-amber-100 text-amber-800 border border-amber-200' : 'bg-amber-100 text-amber-700'}`}>
                                {selectedGenStudent.hasOrphanCampaignPayments ? 'HORS SESSION' : 'SPÉCIAL'}
                              </span>
                            </div>
                            {selectedGenStudent.hasOrphanCampaignPayments && (
                              <p className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5 font-medium leading-snug">
                                Versement non rattaché à une campagne active sur cette session (campagne supprimée ou d’une autre année).
                              </p>
                            )}
                            <div className="space-y-2 text-xs">
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Frais Exigés :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-slate-900 block">{details.plannedNative}</span>
                                  {details.plannedEquiv && <span className="text-[10px] text-slate-400 font-mono block">{details.plannedEquiv}</span>}
                                </div>
                              </div>
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Montant Versé :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-emerald-600 block">{details.paidNative}</span>
                                  {details.paidEquiv && <span className="text-[10px] text-emerald-500 font-mono block">{details.paidEquiv}</span>}
                                </div>
                              </div>
                              <div className="border-t border-slate-200/60 pt-2 flex justify-between items-start">
                                <span className="font-bold text-slate-700">Reste à payer :</span>
                                <div className="text-right">
                                  <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                    {details.remainingNative}
                                  </span>
                                  {!details.isPaid && details.remainingEquiv && (
                                    <span className="text-[10px] font-semibold text-rose-400 font-mono block">{details.remainingEquiv}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* 4. Frais Divers Obligatoires */}
                      {showMisc && (() => {
                        const details = getFeeRowDetails(
                          selectedGenStudent.miscNativeHTG || 0,
                          selectedGenStudent.miscNativeUSD || 0,
                          selectedGenStudent.miscPaid || 0,
                          selectedGenStudent.exchangeRate || 132.50,
                          selectedGenStudent.miscPayments
                        );
                        return (
                          <div className="bg-slate-50/70 rounded-2xl p-5 border border-slate-200/70 space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-200/60 pb-2">
                              <span className="text-xs font-black uppercase text-slate-700 tracking-wider">Frais Divers Obligatoires</span>
                              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-lg font-black">ANNUEL</span>
                            </div>
                            <div className="space-y-2 text-xs">
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Frais Planifiés :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-slate-900 block">{details.plannedNative}</span>
                                  {details.plannedEquiv && <span className="text-[10px] text-slate-400 font-mono block">{details.plannedEquiv}</span>}
                                </div>
                              </div>
                              <div className="flex justify-between items-start text-slate-500 font-medium">
                                <span>Montant Versé :</span>
                                <div className="text-right">
                                  <span className="font-extrabold text-emerald-600 block">{details.paidNative}</span>
                                  {details.paidEquiv && <span className="text-[10px] text-emerald-500 font-mono block">{details.paidEquiv}</span>}
                                </div>
                              </div>
                              <div className="border-t border-slate-200/60 pt-2 flex justify-between items-start">
                                <span className="font-bold text-slate-700">Reste à payer :</span>
                                <div className="text-right">
                                  <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                    {details.remainingNative}
                                  </span>
                                  {!details.isPaid && details.remainingEquiv && (
                                    <span className="text-[10px] font-semibold text-rose-400 font-mono block">{details.remainingEquiv}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
              </div>

              {/* Résumé Financier KPIs (compacts) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <div className="bg-slate-900 p-3.5 sm:p-4 rounded-2xl text-white shadow-xs border-b-2 border-b-indigo-500 space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Engagement Total Dû</p>
                    <TrendingUp size={15} className="text-indigo-400" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black tracking-tight tabular-nums">{fmtNum(selectedGenStudent.totalDue)} <span className="text-xs font-semibold text-slate-300">HTG</span></h3>
                  <p className="text-[10px] text-slate-400 font-medium">{terminology.tuition} + Inscription + Campagnes − Bourses</p>
                </div>

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-xs border border-slate-200/80 border-b-2 border-b-emerald-500 space-y-1">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Total Encaissé</p>
                    <CheckCircle2 size={15} className="text-emerald-500" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight tabular-nums">{fmtNum(selectedGenStudent.paid)} <span className="text-xs font-semibold text-slate-400">HTG</span></h3>
                  <p className="text-[10px] text-emerald-600 font-bold uppercase tracking-tight tabular-nums">
                    Recouvrement : {selectedGenStudent.totalDue > 0 ? ((selectedGenStudent.paid / selectedGenStudent.totalDue) * 100).toFixed(1) : 100}%
                  </p>
                </div>

                <div className={`p-3.5 sm:p-4 rounded-2xl shadow-xs border border-slate-200/80 border-b-2 space-y-1 ${selectedGenStudent.balance > 0 ? 'border-b-rose-500 bg-rose-50/30' : 'border-b-emerald-500 bg-emerald-50/30'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Solde Restant</p>
                    <AlertCircle size={15} className={selectedGenStudent.balance > 0 ? 'text-rose-500' : 'text-emerald-500'} />
                  </div>
                  <h3 className={`text-xl sm:text-2xl font-black tracking-tight tabular-nums ${selectedGenStudent.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {fmtNum(selectedGenStudent.balance)} <span className="text-xs font-semibold">HTG</span>
                  </h3>
                  <p className={`text-[10px] font-bold uppercase tracking-tight ${selectedGenStudent.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {selectedGenStudent.balance > 0 ? 'Compte Débiteur' : 'Dossier Soldé'}
                  </p>
                </div>
              </div>

              {/* Historique des Versements (avec statuts, exclusions et contrôle chronologique) */}
              {(() => {
                const histSummary = filteredStudentHistory.reduce((acc, p) => {
                  const meta = getStatementStatusMeta(p);
                  const isUSD = p.currency === 'USD';
                  const rate = Number(p.exchange_rate_applied || selectedGenStudent.exchangeRate || schoolDetails?.exchange_rate || 132.5);
                  const valHTG = Number(p.amount_htg_equivalent || (isUSD ? Number(p.amount || 0) * rate : Number(p.amount || 0)));
                  if (meta.isExcluded) {
                    acc.excludedCount += 1;
                    acc.excludedHTG += valHTG;
                  } else {
                    acc.validCount += 1;
                    acc.validHTG += valHTG;
                  }
                  return acc;
                }, { validCount: 0, validHTG: 0, excludedCount: 0, excludedHTG: 0 });

                return (
                  <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-white">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-white/10 text-emerald-400 rounded-lg flex items-center justify-center shrink-0">
                          <Clock size={15} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold tracking-tight">Historique des Versements & Transactions</h4>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex flex-wrap items-center gap-1.5">
                            <span>{filteredStudentHistory.length} transaction(s) • {histSummary.validCount} validée(s)</span>
                            {histSummary.excludedCount > 0 && (
                              <span className="text-amber-300">({histSummary.excludedCount} hors total)</span>
                            )}
                            {(startDate || endDate) && (
                              <span className="bg-white/10 text-indigo-200 px-1.5 py-0.5 rounded text-[9.5px]">
                                {startDate ? `Du ${startDate}` : ''} {endDate ? `Au ${endDate}` : ''}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider block leading-none">Total Validé</span>
                        <span className="text-sm font-black text-emerald-400">{fmtNum(histSummary.validHTG)} HTG</span>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[820px] text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-500 text-[10px] font-black uppercase tracking-wider border-b border-slate-200/80">
                            <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                            <th className="px-3 py-2.5 whitespace-nowrap">Référence</th>
                            <th className="px-3 py-2.5 whitespace-nowrap">Nature</th>
                            <th className="px-3 py-2.5 whitespace-nowrap">Mode</th>
                            <th className="px-3 py-2.5 text-right whitespace-nowrap">Montant</th>
                            <th className="px-3 py-2.5 text-center whitespace-nowrap">Taux</th>
                            <th className="px-3 py-2.5 text-center whitespace-nowrap">Statut</th>
                            <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Total HTG</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredStudentHistory.map((p) => {
                            const statusMeta = getStatementStatusMeta(p);
                            const dateAudit = getSessionDateAuditBadge(p.date || p.created_at, activeSessionObjForGen);
                            const isWallet = isWalletDeposit(p);
                            const isUSD = p.currency === 'USD';
                            const paidAmount = Number(p.amount || 0);
                            const appliedRate = Number(p.exchange_rate_applied || selectedGenStudent.exchangeRate || schoolDetails?.exchange_rate || 132.5);
                            const baseHTG = Number(p.amount_htg_equivalent || (isUSD ? paidAmount * appliedRate : paidAmount));
                            const isStruck = statusMeta.code === 'CANCELLED' || statusMeta.code === 'REJECTED' || statusMeta.code === 'CANCEL_PENDING';

                            return (
                              <tr
                                key={p.id}
                                className={`group transition-colors ${
                                  isStruck
                                    ? 'bg-rose-50/20 opacity-60'
                                    : isWallet
                                    ? 'bg-indigo-50/20 hover:bg-indigo-50/40'
                                    : 'hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <div className="flex flex-col gap-0.5">
                                    <span className="font-bold text-slate-900 text-xs tabular-nums">
                                      {new Date(p.date || p.created_at).toLocaleDateString('fr-FR')}
                                    </span>
                                    {dateAudit.label && (
                                      <span
                                        title={dateAudit.tooltip}
                                        className={`inline-block w-fit text-[9px] font-bold px-1.5 py-0.2 rounded border ${dateAudit.badgeClass}`}
                                      >
                                        {dateAudit.label}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={`px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold border inline-block ${
                                    isWallet ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200'
                                  } ${isStruck ? 'line-through' : ''}`}>
                                    {formatReceiptRef(p)}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${
                                    isWallet
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : isSupplyPayment(p)
                                      ? 'bg-sky-50 text-sky-800 border-sky-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200/70'
                                  }`}>
                                    {isWallet && <Wallet size={11} className="shrink-0" />}
                                    {isWallet
                                      ? 'Recharge Portefeuille'
                                      : p.campaign?.name
                                      ? `Campagne : ${p.campaign.name}`
                                      : p.ad_hoc_campaign_id
                                      ? 'Frais de Campagne'
                                      : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité')))
                                      ? terminology.tuition
                                      : ((p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription")
                                      ? 'Inscription'
                                      : (p.nature || p.type || p.fee_type || 'Frais Divers'))}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className="text-[10.5px] font-bold text-slate-600 uppercase">{p.payment_method || 'Cash'}</span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap tabular-nums">
                                  {isUSD ? (
                                    <span className={`text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[11px] ${isStruck ? 'line-through' : ''}`}>
                                      ${fmtNum(paidAmount, 2)} USD
                                    </span>
                                  ) : (
                                    <span className={`text-slate-800 text-xs ${isStruck ? 'line-through' : ''}`}>
                                      {fmtNum(paidAmount)} HTG
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                  {isUSD ? (
                                    <span className="font-mono text-[10.5px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded tabular-nums">
                                      {appliedRate} G/$
                                    </span>
                                  ) : (
                                    <span className="text-[10.5px] font-semibold text-slate-400">1:1</span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                  <span
                                    title={statusMeta.tooltip}
                                    className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-tight ${statusMeta.badgeClass}`}
                                  >
                                    {statusMeta.label}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                                  <div className="flex items-center justify-end gap-1">
                                    <span className={`text-xs font-black ${
                                      isStruck
                                        ? 'text-slate-400 line-through'
                                        : isWallet
                                        ? 'text-blue-700'
                                        : 'text-slate-900'
                                    }`}>
                                      {isWallet ? `+${fmtNum(paidAmount)} G` : `${fmtNum(baseHTG)} G`}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        if (activeTooltip?.id === p.id) setActiveTooltip(null);
                                        else openTooltip(e, p);
                                      }}
                                      className={`p-1 rounded-full transition-colors cursor-pointer ${
                                        activeTooltip?.id === p.id ? 'text-indigo-600 bg-indigo-100' : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50'
                                      }`}
                                      title="Détail du versement"
                                    >
                                      <Info size={13} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {filteredStudentHistory.length === 0 && (
                            <tr>
                              <td colSpan={8} className="p-10 text-center text-slate-400 italic font-medium text-xs">
                                Aucun versement enregistré pour cet {terminology.student.toLowerCase()} sur cette sélection.
                              </td>
                            </tr>
                          )}
                        </tbody>
                        {filteredStudentHistory.length > 0 && (
                          <tfoot>
                            <tr className="bg-slate-900 text-white text-xs">
                              <td colSpan={6} className="px-3.5 py-2.5">
                                <div className="flex flex-wrap items-center gap-2 font-bold">
                                  <span className="uppercase tracking-wider text-[10px] text-slate-300">
                                    Total validé ({histSummary.validCount}/{filteredStudentHistory.length})
                                  </span>
                                  {histSummary.excludedCount > 0 && (
                                    <span className="text-[10.5px] font-semibold text-amber-300 tabular-nums">
                                      • Hors total ({histSummary.excludedCount}) : {fmtNum(histSummary.excludedHTG)} HTG
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td colSpan={2} className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-400 text-sm tabular-nums whitespace-nowrap">
                                {fmtNum(histSummary.validHTG)} HTG
                              </td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* DÉTAIL & TRAÇABILITÉ DES RECHARGES PORTEFEUILLE */}
              {(() => {
                const walletHistory = filteredStudentHistory.filter(isWalletDeposit);
                if (walletHistory.length === 0) return null;
                const validWalletHistory = walletHistory.filter(p => {
                  const ci = parseCancellationInfo(p);
                  return isPaymentCompleted(p) && !ci.isCancelled && !ci.isPending;
                });
                const totalWalletCredited = validWalletHistory.reduce((sum, p) => sum + Number(p.amount || 0), 0);
                const studentLabelLower = (terminology.student || 'élève').toLowerCase();
                const tuitionLabelLower = (terminology.tuition || 'frais').toLowerCase();

                return (
                  <div className="bg-gradient-to-br from-blue-50/70 via-white to-blue-50/30 rounded-2xl p-4 sm:p-5 border border-blue-200/90 shadow-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-blue-100 pb-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                          <Wallet size={18} />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-black text-xs sm:text-sm uppercase tracking-wider text-slate-900">
                              Dépôts Portefeuille — {terminology.student}
                            </h4>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                              {validWalletHistory.length}/{walletHistory.length} validé(s)
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                            Fonds d'avance enregistrés hors {tuitionLabelLower}.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 self-start sm:self-auto">
                        <div className="bg-white px-3 py-1.5 rounded-xl border border-blue-200 shadow-2xs">
                          <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Total Rechargé</span>
                          <span className="font-mono text-xs sm:text-sm font-black text-blue-700 tabular-nums">+{fmtNum(totalWalletCredited)} HTG</span>
                        </div>
                        <div className="bg-blue-600 text-white px-3 py-1.5 rounded-xl shadow-xs">
                          <span className="text-[9px] text-blue-100 font-bold uppercase tracking-wider block">Solde Actuel</span>
                          <span className="font-mono text-xs sm:text-sm font-black tabular-nums">{fmtNum(selectedGenStudent.wallet_balance_htg ?? totalWalletCredited)} HTG</span>
                        </div>
                      </div>
                    </div>

                    <ResponsiveTableWrapper minWidth="min-w-[640px]" className="border-blue-100 bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-blue-50/60 border-b border-blue-100 text-[10px] font-black uppercase text-blue-900 tracking-wider">
                            <th className="py-2 px-3">Date & Heure</th>
                            <th className="py-2 px-3">Réf. Reçu</th>
                            <th className="py-2 px-3">Canal</th>
                            <th className="py-2 px-3 text-right">Montant</th>
                            <th className="py-2 px-3 text-center">Statut</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-blue-50">
                          {walletHistory.map((p, idx) => {
                            const statusMeta = getStatementStatusMeta(p);
                            const isExcluded = statusMeta.code !== 'WALLET_CREDIT';
                            const dateStr = p.created_at || p.date ? new Date(p.created_at || p.date).toLocaleString('fr-FR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            }) : 'Date certifiée';

                            return (
                              <tr key={p.id || idx} className={`transition-colors ${isExcluded ? 'bg-slate-50/70 opacity-65' : 'hover:bg-blue-50/30'}`}>
                                <td className="py-2 px-3 font-bold text-slate-800 whitespace-nowrap tabular-nums">
                                  <div className="flex items-center gap-1.5">
                                    <Calendar size={12} className="text-blue-500 shrink-0" />
                                    <span>{dateStr}</span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px] font-bold text-blue-800 whitespace-nowrap">
                                  <span className="bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                    {formatReceiptRef(p)}
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-medium text-slate-700 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold text-[10px] border border-slate-200">
                                    <Smartphone size={11} className="text-blue-600" />
                                    {p.payment_method || 'MonCash'}
                                  </span>
                                </td>
                                <td className={`py-2 px-3 text-right font-mono font-black whitespace-nowrap tabular-nums ${isExcluded ? 'line-through text-slate-400' : 'text-blue-700'}`}>
                                  +{fmtNum(Number(p.amount || 0))} HTG
                                </td>
                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  {isExcluded ? (
                                    <span className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${statusMeta.badgeClass}`}>
                                      {statusMeta.label}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                                      <ShieldCheck size={11} className="text-blue-600" />
                                      <span>RÉSERVE {terminology.student?.toUpperCase() || 'ÉLÈVE'}</span>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </ResponsiveTableWrapper>

                    <p className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5">
                      <Info size={12} className="text-blue-600 shrink-0" />
                      <span>
                        Réserve financière ({studentLabelLower}) non déduite des engagements tant qu'aucune affectation n'est enregistrée au guichet.
                      </span>
                    </p>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="bg-slate-50/60 p-16 rounded-[3rem] border-2 border-dashed border-slate-200 text-center space-y-4 max-w-2xl mx-auto">
              <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center mx-auto shadow-xs border border-slate-200 text-indigo-600">
                <SearchCheck size={32} />
              </div>
              <div className="space-y-1">
                <p className="text-slate-900 font-black text-lg tracking-tight">Audit Financier Individuel</p>
                <p className="text-slate-500 font-medium text-xs leading-relaxed max-w-md mx-auto">
                  Sélectionnez une année académique, une classe et un(e) {terminology.student.toLowerCase()} pour consulter son état financier certifié et générer son relevé officiel.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL RELEVÉ OFFICIEL POUR IMPRESSION */}
      <PrintPreviewModal
        isOpen={!!printPreview}
        onClose={() => setPrintPreview(null)}
        title="Relevé de Compte Officiel"
        subtitle={`Audit Certifié • ${schoolDetails?.name || 'Établissement'}`}
        onPrint={() => window.print()}
        onExportPDF={exportToPDF}
        isExporting={isExporting}
      >
        {printPreview && (
          <div id="releve-compte-print" className="max-w-3xl mx-auto shadow-2xl print:shadow-none print:m-0 print:w-full p-10 border-0 rounded-[2rem] bg-white relative overflow-hidden text-left">
                {/* Decoration background */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-slate-50 rounded-full -mr-32 -mt-32 pointer-events-none opacity-50" />
                
                {/* Header */}
                <div className="relative flex justify-between items-start mb-10">
                  <div className="flex gap-5 items-center">
                    {schoolDetails?.logo_url ? (
                      <div className="w-20 h-20 bg-white rounded-2xl shadow-sm border border-slate-100 p-2 flex items-center justify-center overflow-hidden">
                        <img 
                          src={schoolDetails.logo_url} 
                          alt="Logo" 
                          className="max-w-full max-h-full object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    ) : (
                      <div className="w-20 h-20 bg-white rounded-2xl shadow-sm border border-slate-100 p-2 flex items-center justify-center overflow-hidden">
                        <img 
                          src="/logo.png" 
                          alt="Logo" 
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                    )}
                    <div>
                      <h1 className="text-xl font-bold text-slate-900 uppercase tracking-wide leading-normal mb-2">{schoolDetails?.name}</h1>
                      <div className="space-y-0.5">
                        <p className="text-[9.5px] font-medium text-slate-600 uppercase tracking-wide flex items-center gap-1.5 leading-snug">
                          <FileText size={11} className="text-slate-400" /> {schoolDetails?.address}
                        </p>
                        <p className="text-[9.5px] font-medium text-slate-600 uppercase tracking-wide flex items-center gap-1.5 leading-snug">
                          <RefreshCcw size={11} className="text-slate-400" /> {schoolDetails?.phone} {schoolDetails?.email && `| ${schoolDetails.email}`}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="inline-block px-3.5 py-1.5 bg-white border-2 border-slate-900 text-slate-900 rounded-lg text-[10px] font-extrabold uppercase tracking-[0.2em] mb-2 shadow-2xs">
                      RELEVÉ DE COMPTE
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">Date d'émission</p>
                      <p className="text-xs font-bold text-slate-900 leading-snug">{new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
                      {(startDate || endDate) && (
                        <p className="text-[9px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded mt-1 inline-block">
                          Période : {startDate ? `Du ${startDate}` : ''} {endDate ? `Au ${endDate}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Student Info Card */}
                <div className="grid grid-cols-2 gap-6 mb-8">
                  <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200/80 relative">
                    <p className="text-[9px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">Informations {terminology.student}</p>
                    <div className="relative z-10 space-y-1">
                      <p className="text-xl font-bold text-slate-900 uppercase tracking-normal leading-normal">
                        {formatStudentName(printPreview.last_name, printPreview.first_name).fullName}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[9px] font-bold text-slate-600 uppercase tracking-wider">MATRICULE</span>
                        <p className="text-xs font-bold text-slate-800 font-mono">
                          {printPreview.reference_number ? String(printPreview.reference_number).toUpperCase() : printPreview.id.substring(0, 8).toUpperCase()}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200/80 relative">
                    <p className="text-[9px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">Détails Académiques</p>
                    <div className="grid grid-cols-2 gap-3 relative z-10">
                      <div>
                        <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">{terminology.class}</p>
                        <p className="text-sm font-bold text-slate-900 leading-normal">{printPreview.className}</p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">{terminology.academicYear}</p>
                        <p className="text-sm font-bold text-slate-900 leading-normal">{printPreview.academicYear}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Financial Summary Table */}
                <div className="mb-8 overflow-hidden rounded-2xl border border-slate-200 shadow-xs">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 border-b-2 border-slate-900">
                        <th className="py-3 px-4 text-left text-[9px] font-extrabold uppercase tracking-[0.15em]">Désignation des Frais</th>
                        <th className="py-3 px-4 text-center text-[9px] font-extrabold uppercase tracking-[0.15em]">Montant Exigé</th>
                        <th className="py-3 px-4 text-right text-[9px] font-extrabold uppercase tracking-[0.15em]">Encaissé</th>
                        <th className="py-3 px-4 text-right text-[9px] font-extrabold uppercase tracking-[0.15em]">Reste à Payer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {/* 1. Admission / Inscription */}
                      {(() => {
                        const details = getFeeRowDetails(
                          printPreview.admissionNativeHTG || 0,
                          printPreview.admissionNativeUSD || 0,
                          printPreview.admissionPaid || 0,
                          printPreview.exchangeRate || 132.50
                        );
                        return (
                          <tr>
                            <td className="py-3 px-4 font-bold text-slate-800">
                              Frais d'Inscription / Réinscription
                            </td>
                            <td className="py-3 px-4 text-center font-mono">
                              <span className="font-bold text-slate-900 block">{details.plannedNative}</span>
                              {details.plannedEquiv && <span className="text-[9px] text-slate-400 block">{details.plannedEquiv}</span>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                              {details.paidNative}
                            </td>
                            <td className="py-3 px-4 text-right font-mono">
                              <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                {details.remainingNative}
                              </span>
                              {!details.isPaid && details.remainingEquiv && (
                                <span className="text-[9px] text-slate-400 block">{details.remainingEquiv}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })()}

                      {/* 2. Scolarité (Tuition) */}
                      {(() => {
                        const details = getFeeRowDetails(
                          printPreview.tuitionNativeHTG || 0,
                          printPreview.tuitionNativeUSD || 0,
                          printPreview.tuitionPaid || 0,
                          printPreview.exchangeRate || 132.50
                        );
                        return (
                          <tr>
                            <td className="py-3 px-4 font-bold text-slate-800">
                              {terminology.tuition}
                            </td>
                            <td className="py-3 px-4 text-center font-mono">
                              <span className="font-bold text-slate-900 block">{details.plannedNative}</span>
                              {details.plannedEquiv && <span className="text-[9px] text-slate-400 block">{details.plannedEquiv}</span>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                              {details.paidNative}
                            </td>
                            <td className="py-3 px-4 text-right font-mono">
                              <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                {details.remainingNative}
                              </span>
                              {!details.isPaid && details.remainingEquiv && (
                                <span className="text-[9px] text-slate-400 block">{details.remainingEquiv}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })()}

                      {/* 3. Frais Divers Obligatoires */}
                      {(printPreview.miscFee > 0 || printPreview.miscPaid > 0) && (() => {
                        const details = getFeeRowDetails(
                          printPreview.miscNativeHTG || 0,
                          printPreview.miscNativeUSD || 0,
                          printPreview.miscPaid || 0,
                          printPreview.exchangeRate || 132.50
                        );
                        return (
                          <tr>
                            <td className="py-3 px-4 font-bold text-slate-800">
                              Frais Divers Obligatoires
                            </td>
                            <td className="py-3 px-4 text-center font-mono">
                              <span className="font-bold text-slate-900 block">{details.plannedNative}</span>
                              {details.plannedEquiv && <span className="text-[9px] text-slate-400 block">{details.plannedEquiv}</span>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                              {details.paidNative}
                            </td>
                            <td className="py-3 px-4 text-right font-mono">
                              <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                {details.remainingNative}
                              </span>
                              {!details.isPaid && details.remainingEquiv && (
                                <span className="text-[9px] text-slate-400 block">{details.remainingEquiv}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })()}

                      {/* 4. Campagnes Ad-hoc */}
                      {(printPreview.campaignsFee > 0 || printPreview.campaignsPaid > 0) && (() => {
                        const details = getFeeRowDetails(
                          printPreview.campaignsNativeHTG || 0,
                          printPreview.campaignsNativeUSD || 0,
                          printPreview.campaignsPaid || 0,
                          printPreview.exchangeRate || 132.50
                        );
                        return (
                          <tr>
                            <td className="py-3 px-4 font-bold text-slate-800">
                              Frais d'Événements & Campagnes Spéciales
                            </td>
                            <td className="py-3 px-4 text-center font-mono">
                              <span className="font-bold text-slate-900 block">{details.plannedNative}</span>
                              {details.plannedEquiv && <span className="text-[9px] text-slate-400 block">{details.plannedEquiv}</span>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                              {details.paidNative}
                            </td>
                            <td className="py-3 px-4 text-right font-mono">
                              <span className={`font-black ${details.isPaid ? 'text-emerald-600' : 'text-rose-600'} block`}>
                                {details.remainingNative}
                              </span>
                              {!details.isPaid && details.remainingEquiv && (
                                <span className="text-[9px] text-slate-400 block">{details.remainingEquiv}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })()}

                      {/* 5. Adjustments & Bourses */}
                      {printPreview.tuitionAddition > 0 && (
                        <tr>
                          <td className="py-3 px-4 font-bold text-slate-800">Ajustements Complémentaires</td>
                          <td className="py-3 px-4 text-center font-mono font-bold text-indigo-600 tabular-nums">+{fmtNum(printPreview.tuitionAddition)} HTG</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-400">-</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-indigo-600 tabular-nums">+{fmtNum(printPreview.tuitionAddition)} HTG</td>
                        </tr>
                      )}
                      {printPreview.totalDiscount > 0 && (
                        <tr className="bg-rose-50/40">
                          <td className="py-3 px-4 font-bold italic text-rose-700">Réductions & Bourses Accordées</td>
                          <td className="py-3 px-4 text-center font-mono font-bold text-rose-700 tabular-nums">-{fmtNum(printPreview.totalDiscount)} HTG</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-400">-</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-rose-700 tabular-nums">-{fmtNum(printPreview.totalDiscount)} HTG</td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100/90 text-slate-900 border-t-2 border-b-2 border-slate-900">
                        <td colSpan={2} className="py-3 px-4 text-xs font-extrabold uppercase tracking-[0.15em] text-slate-900">Bilan Financier Global Session</td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-bold text-emerald-700 tabular-nums">
                          +{fmtNum(printPreview.paid)} HTG
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-sm font-black tracking-tight text-slate-950 tabular-nums">
                          {fmtNum(printPreview.totalDue - printPreview.paid)} HTG
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Payments History */}
                <div className="mb-8">
                  <div className="flex items-center gap-2 mb-4">
                    <History size={14} className="text-emerald-600" />
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em]">Historique des Versements Effectués</p>
                  </div>
                  <div className="rounded-2xl border border-slate-100 overflow-x-auto text-xs">
                    <table className="w-full min-w-[620px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50/50">
                          <th className="py-2.5 px-3 text-left text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Date</th>
                          <th className="py-2.5 px-3 text-left text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Référence</th>
                          <th className="py-2.5 px-3 text-left text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Nature</th>
                          <th className="py-2.5 px-3 text-right text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Montant Payé</th>
                          <th className="py-2.5 px-3 text-center text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Taux Appliqué</th>
                          <th className="py-2.5 px-3 text-right text-[9px] font-bold text-slate-400 uppercase tracking-widest whitespace-nowrap">Total (HTG)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {(() => {
                          const feeHistory = studentHistory.filter(p => {
                            const cancelInfo = parseCancellationInfo(p);
                            return (
                              !isWalletDeposit(p) &&
                              !isSupplyPayment(p) &&
                              isPaymentCompleted(p) &&
                              !cancelInfo.isCancelled &&
                              !cancelInfo.isPending &&
                              isPaymentInDateRange(p, startDate, endDate)
                            );
                          });
                          if (feeHistory.length === 0) {
                            return (
                              <tr>
                                <td colSpan={6} className="py-8 text-center text-xs italic text-slate-400">Aucun versement ({terminology.tuition.toLowerCase()}) enregistré pour cette période.</td>
                              </tr>
                            );
                          }
                          return feeHistory.map((p) => {
                            const isUSD = p.currency === 'USD';
                            const paidAmount = Number(p.amount || 0);
                            const appliedRate = Number(p.exchange_rate_applied || printPreview.exchangeRate || schoolDetails?.exchange_rate || 132.5);
                            const baseHTG = Number(p.amount_htg_equivalent || (isUSD ? paidAmount * appliedRate : paidAmount));

                            const isCamp = Boolean(
                              p.ad_hoc_campaign_id || 
                              p.fee_type === 'AD_HOC' || 
                              p.campaign?.id || 
                              (p.nature && (p.nature.toLowerCase().includes('campagne') || p.nature.toLowerCase().includes('assurance'))) ||
                              (p.type && (p.type.toLowerCase().includes('campagne') || p.type.toLowerCase().includes('assurance')))
                            );
                            const isTuitionFee = !isCamp && (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité')));
                            const isAdmissionFee = !isCamp && (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription");
                            const isMiscFee = !isCamp && (p.fee_type === 'DIVERS' || p.nature?.toLowerCase().includes('divers'));
                            const isTuitionPlannedInUSD = Boolean(isTuitionFee && ((selectedGenStudent?.tuitionNativeUSD || 0) > 0 || (selectedGenStudent?.plan?.tuition_fee_usd || 0) > 0));
                            const isAdmissionPlannedInUSD = Boolean(isAdmissionFee && ((selectedGenStudent?.admissionNativeUSD || 0) > 0 || (selectedGenStudent?.plan?.inscription_fee_usd || 0) > 0));
                            const isMiscPlannedInUSD = Boolean(isMiscFee && (selectedGenStudent?.miscNativeUSD || 0) > 0);
                            const isCampaignPlannedInUSD = Boolean(isCamp && p.campaign?.currency === 'USD');
                            const isFeePlannedInUSD = isTuitionPlannedInUSD || isAdmissionPlannedInUSD || isMiscPlannedInUSD || isCampaignPlannedInUSD;

                            return (
                              <tr key={p.id} className="hover:bg-slate-50/30 transition-colors">
                                <td className="py-2 px-3 font-bold text-slate-600 whitespace-nowrap tabular-nums">{new Date(p.date || p.created_at).toLocaleDateString('fr-FR')}</td>
                                <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{formatReceiptRef(p)}</td>
                                <td className="py-2 px-3 font-bold text-slate-700 whitespace-nowrap">
                                  {p.campaign?.name 
                                    ? `Campagne : ${p.campaign.name}` 
                                    : p.ad_hoc_campaign_id 
                                    ? 'Frais de Campagne' 
                                    : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité'))) 
                                    ? terminology.tuition 
                                    : ((p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") 
                                    ? 'Inscription' 
                                    : (p.nature || p.type || p.fee_type || 'Frais Divers'))}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap tabular-nums">
                                  {isUSD ? (
                                    <div>
                                      <span>${fmtNum(paidAmount, 2)} USD</span>
                                      <div className="text-[9px] text-amber-800 font-normal">× {appliedRate} G</div>
                                    </div>
                                  ) : (
                                    <span>{fmtNum(paidAmount)} HTG</span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  {isUSD ? (
                                    <span className="inline-flex items-center gap-1 font-mono font-bold text-[10px] text-amber-950 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded">
                                      <ShieldCheck size={11} className="text-amber-700 shrink-0" />
                                      1 USD = {appliedRate} HTG
                                    </span>
                                  ) : isFeePlannedInUSD ? (
                                    <span className="inline-flex items-center gap-1 font-mono font-bold text-[10px] text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded whitespace-nowrap">
                                      1 USD = {appliedRate} HTG (Barème)
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
                                      Direct HTG
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap tabular-nums">
                                  {fmtNum(baseHTG)} HTG
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Approvisionnements Portefeuille dans le Relevé Imprimé */}
                {(() => {
                  const walletHistory = studentHistory.filter(p => {
                    const cancelInfo = parseCancellationInfo(p);
                    return (
                      isWalletDeposit(p) &&
                      isPaymentCompleted(p) &&
                      !cancelInfo.isCancelled &&
                      !cancelInfo.isPending &&
                      isPaymentInDateRange(p, startDate, endDate)
                    );
                  });
                  if (walletHistory.length === 0) return null;
                  const totalWallet = walletHistory.reduce((s, p) => s + Number(p.amount || 0), 0);
                  const currentWallet = selectedGenStudent?.wallet_balance_htg ?? totalWallet;

                  return (
                    <div className="mb-8">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Wallet size={14} className="text-blue-600" />
                          <p className="text-[9px] font-black text-blue-900 uppercase tracking-[0.2em]">
                            Approvisionnements du Portefeuille {terminology.student} (Fonds d'Avance & Dépôts Mobiles)
                          </p>
                        </div>
                        <div className="text-[9px] font-bold text-slate-500">
                          Solde Disponible au Guichet : <span className="font-mono font-black text-blue-700 tabular-nums">{fmtNum(currentWallet)} HTG</span>
                        </div>
                      </div>
                      <div className="rounded-2xl border border-blue-100 overflow-x-auto text-xs bg-blue-50/20">
                        <table className="w-full min-w-[620px] border-collapse">
                          <thead>
                            <tr className="bg-blue-50/70 border-b border-blue-100">
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Date & Heure</th>
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Réf. Reçu</th>
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Canal Opérateur</th>
                              <th className="py-2 px-3 text-right text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Montant Crédité</th>
                              <th className="py-2 px-3 text-center text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Statut</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-blue-100/60 bg-white">
                            {walletHistory.map(p => {
                              const dateStr = p.created_at || p.date ? new Date(p.created_at || p.date).toLocaleString('fr-FR', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              }) : 'Date certifiée';
                              const refStr = formatReceiptRef(p);
                              const method = p.payment_method?.includes('MONCASH') || p.payment_method?.toLowerCase().includes('moncash') 
                                ? 'MonCash (Digicel)' 
                                : p.payment_method?.includes('NATCASH') || p.payment_method?.toLowerCase().includes('natcash')
                                ? 'NatCash (Natcom)'
                                : (p.payment_method || 'Portefeuille Électronique');
                              const amount = Number(p.amount || 0);

                              return (
                                <tr key={p.id}>
                                  <td className="py-2 px-3 font-semibold text-slate-700 whitespace-nowrap tabular-nums">{dateStr}</td>
                                  <td className="py-2 px-3 font-mono font-bold text-blue-800 whitespace-nowrap">{refStr}</td>
                                  <td className="py-2 px-3 font-medium text-slate-600 whitespace-nowrap">{method}</td>
                                  <td className="py-2 px-3 text-right font-mono font-black text-blue-700 whitespace-nowrap tabular-nums">+{fmtNum(amount)} HTG</td>
                                  <td className="py-2 px-3 text-center whitespace-nowrap">
                                    <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                      DISPONIBLE AU GUICHET
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-blue-50/50 border-t border-blue-200 text-[10px] font-bold text-blue-900">
                              <td colSpan={3} className="py-2 px-3 uppercase tracking-wider">Total Approvisionné sur la Période :</td>
                              <td className="py-2 px-3 text-right font-mono font-black text-blue-800 tabular-nums">+{fmtNum(totalWallet)} HTG</td>
                              <td className="py-2 px-3 text-center text-slate-500 font-medium">Réserve disponible pour futurs frais</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                      <p className="text-[8.5px] italic text-slate-400 mt-1.5">
                        * Les dépôts portefeuille sont des provisions d'avance non imputées aux dettes. Ils restent utilisables au guichet pour régler {(terminology.tuition || 'frais').toLowerCase()} ou campagnes.
                      </p>
                    </div>
                  );
                })()}

                {/* Final Balance Card & Signature */}
                <div className="grid grid-cols-2 gap-8 pt-8 border-t-2 border-slate-900">
                  <div className="space-y-4">
                    <div className="p-5 rounded-2xl border-2 border-slate-900 bg-white text-slate-900 shadow-2xs">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-1 mb-2">
                        <p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-600">Solde Restant Dû</p>
                        {printPreview.totalDue - printPreview.paid <= 0 ? (
                          <span className="text-[8.5px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded uppercase tracking-wider">
                            Soldé
                          </span>
                        ) : (
                          <span className="text-[8.5px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded uppercase tracking-wider">
                            À régulariser
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline gap-2 pt-1">
                        <p className={`text-2xl font-black font-mono tracking-tight tabular-nums ${printPreview.totalDue - printPreview.paid > 0 ? 'text-slate-950' : 'text-emerald-700'}`}>
                          {fmtNum(printPreview.totalDue - printPreview.paid)}
                        </p>
                        <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">HTG</span>
                      </div>
                    </div>
                    
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                      <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1 flex items-center gap-1.5">
                        <Info size={12} className="text-indigo-500" /> Notes
                      </p>
                      <ul className="text-[9px] text-slate-500 space-y-0.5 list-disc pl-3 font-medium">
                        <li>Veuillez conserver ce relevé pour vos archives personnelles.</li>
                        <li>En cas de contestation, contactez le service comptabilité sous 48h.</li>
                      </ul>
                    </div>
                  </div>

                  <div className="flex flex-col justify-end items-end text-right pr-4">
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em] mb-12">Signature & Sceau de la Direction</p>
                    <div className="w-48 border-b-2 border-slate-900 mb-1" />
                    <p className="text-xs font-black text-slate-900 uppercase tracking-tighter">{schoolDetails?.director_name || 'La Direction'}</p>
                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Document Vérifié par Système Audit</p>
                  </div>
                </div>

                <div className="mt-8 pt-4 border-t border-slate-100 text-center">
                  <p className="text-[8px] font-bold text-slate-300 uppercase tracking-[0.3em]">
                    Ce document est généré électroniquement et est certifié conforme par l'établissement.
                  </p>
                </div>
              </div>
        )}
      </PrintPreviewModal>

      {/* Infobulle Fixe Haute Précision (Anti-coupure / Immune aux overflows de tableaux) */}
      {activeTooltip && (
        <div 
          className="fixed inset-0 z-[1200] flex items-center justify-center sm:block p-3 sm:p-0 bg-slate-900/30 backdrop-blur-[1px]"
          onClick={() => setActiveTooltip(null)}
        >
          <div 
            className={`bg-slate-950 text-white rounded-2xl shadow-2xl p-5 border border-slate-700 animate-in fade-in zoom-in-95 duration-150 overflow-y-auto max-h-[88vh] text-left whitespace-normal select-text ${
              activeTooltip.isMobile
                ? 'w-full max-w-sm'
                : 'w-[390px] max-w-[calc(100vw-32px)] fixed z-[1201]'
            }`}
            style={!activeTooltip.isMobile ? {
              top: `${activeTooltip.top}px`,
              left: `${activeTooltip.left}px`,
            } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const p = activeTooltip.transaction;
              const isUSD = p.currency === 'USD';
              const paidAmount = Number(p.amount || 0);
              const appliedRate = Number(p.exchange_rate_applied || auditDiagnosticInfo.exchangeRateApplied || schoolDetails?.exchange_rate || 140);
              const currentRate = Number(auditDiagnosticInfo.exchangeRateApplied || schoolDetails?.exchange_rate || 140);
              const baseHTG = Number(p.amount_htg_equivalent || (isUSD ? paidAmount * appliedRate : paidAmount));
              const rateDiff = currentRate - appliedRate;
              const hasRateVariance = isUSD && Math.abs(rateDiff) > 0.01;

              return (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <ArrowRightLeft size={14} className="text-amber-400 shrink-0" /> Décompte & Taux Historique
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800 font-bold">
                        {formatReceiptRef(p)}
                      </span>
                      <button 
                        type="button" 
                        onClick={() => setActiveTooltip(null)}
                        className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                        title="Fermer"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">Montant versé :</span>
                      <span className="font-mono font-bold text-emerald-400 tabular-nums">
                        {isUSD ? `$${fmtNum(paidAmount, 2)} USD` : `${fmtNum(paidAmount)} HTG`}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">{isUSD ? 'Taux appliqué (historique scellé) :' : 'Taux de conversion :'}</span>
                      <span className="font-mono font-bold text-amber-300">
                        {isUSD ? (
                          `1 USD = ${appliedRate} HTG`
                        ) : (
                          <span className="text-slate-400 font-sans text-xs">Sans objet (Monnaie locale Gourdes)</span>
                        )}
                      </span>
                    </div>

                    {isUSD && (
                      <>
                        <div className="flex justify-between items-center text-slate-300 text-[11px]">
                          <span className="text-slate-400">Taux système actuel :</span>
                          <span className="font-mono text-slate-200">
                            1 USD = {currentRate} HTG
                          </span>
                        </div>

                        {/* Bloc Traçabilité & Audit Financier */}
                        <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-[11px] text-amber-200/90 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-amber-300">
                            <ShieldCheck size={14} className="text-amber-400" />
                            <span>Audit Financier : Taux Scellé Garanti</span>
                          </div>
                          <p className="text-[10px] text-slate-300">
                            Transaction originale encaissée en devise étrangère (${fmtNum(paidAmount, 2)} USD). Le taux de change de 1 USD = {appliedRate} HTG a été irréversiblement scellé le jour du paiement. Contre-valeur garantie : {fmtNum(baseHTG)} HTG.
                          </p>
                        </div>
                      </>
                    )}

                    {hasRateVariance && (
                      <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                        <div className="flex justify-between text-slate-400">
                          <span>Évolution du taux :</span>
                          <span className={`font-mono font-bold ${rateDiff > 0 ? 'text-amber-400' : 'text-cyan-400'}`}>
                            {rateDiff > 0 ? `+${rateDiff.toFixed(2)}` : rateDiff.toFixed(2)} HTG/USD
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 italic">
                          Le calcul reste assis sur la base historique scellée, protégeant le solde contre toute dérive comptable.
                        </p>
                      </div>
                    )}

                    <div className="flex justify-between items-center text-slate-300 pt-1.5 border-t border-slate-800">
                      <span className="text-slate-400 font-bold">Valeur en monnaie de référence :</span>
                      <span className="font-mono font-black text-white tabular-nums">
                        {fmtNum(baseHTG)} HTG
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">Statut & Mode :</span>
                      <span className="font-semibold text-slate-200">
                        {getStatementStatusMeta(p).label} • {p.payment_method || 'Cash'}
                      </span>
                    </div>

                    <div className="text-[10px] text-slate-400 pt-2 border-t border-slate-800 flex justify-between items-center">
                      <span>Date & Heure :</span>
                      <span className="font-mono text-slate-300">{new Date(p.created_at).toLocaleString('fr-FR')}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* STYLES D'IMPRESSION */}
      <style>{`
        @media print {
          @page { size: a4; margin: 0; }
          body * { visibility: hidden; }
          .print\\:hidden { display: none !important; }
          .print\\:shadow-none { box-shadow: none !important; }
          .print\\:m-0 { margin: 0 !important; }
          .print\\:w-full { width: 100% !important; }
          .print\\:border-0 { border: 0 !important; }
          
          #releve-compte-print, #releve-compte-print * {
            visibility: visible !important;
          }
          #releve-compte-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 15mm !important;
            border: none !important;
            box-shadow: none !important;
            background: white !important;
          }
          
          .bg-slate-900 { background-color: #0f172a !important; color: white !important; }
          .text-white { color: white !important; }
          .bg-slate-50 { background-color: #f8fafc !important; }
          .border-slate-100 { border-color: #f1f5f9 !important; }
        }
      `}</style>
    </div>
  );
};

export default AccountStatementView;
