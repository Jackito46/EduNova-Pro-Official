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
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';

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
    plannedNative = `${nativeHTG.toLocaleString()} G + $${nativeUSD.toLocaleString()} USD`;
    plannedEquiv = `≈ ${Math.round(totalHTGEquiv).toLocaleString()} HTG`;
  } else if (nativeUSD > 0) {
    plannedNative = `$${nativeUSD.toLocaleString()} USD`;
    plannedEquiv = `≈ ${Math.round(totalHTGEquiv).toLocaleString()} HTG`;
  } else {
    plannedNative = `${nativeHTG.toLocaleString()} G`;
    plannedEquiv = '';
  }

  const paidNative = `+${Math.round(paidHTGEquiv).toLocaleString()} G`;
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
    const formattedUSD = remainingUSDEquiv % 1 === 0 ? `$${remainingUSDEquiv.toLocaleString()} USD` : `$${remainingUSDEquiv.toFixed(2)} USD`;
    remainingNative = formattedUSD;
    remainingEquiv = `≈ ${Math.round(remainingHTGEquiv).toLocaleString()} HTG`;
  } else {
    remainingNative = `${Math.round(remainingHTGEquiv).toLocaleString()} HTG`;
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
  
  // Diagnostics de Débogage
  const [auditDiagnosticInfo, setAuditDiagnosticInfo] = useState<{
    totalPaymentsFetched: number;
    totalValidPayments: number;
    totalStudentsProcessed: number;
    matchedPaymentsCount: number;
    unmatchedPaymentsCount: number;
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

  // Nom dynamique du campus adapté pour les établissements à campus unique (ex: Collège des Innovations)
  const isSingleCampus = useMemo(() => {
    return !campuses || campuses.length <= 1;
  }, [campuses]);

  const activeCampusName = useMemo(() => {
    if (!campuses || campuses.length <= 1) return "";
    if (!currentCampusId || currentCampusId === 'GLOBAL') return "Tous les campus (Vue globale)";
    const found = campuses.find(c => c.id === currentCampusId);
    return found ? `Annexe : ${found.name}` : "Tous les campus (Vue globale)";
  }, [currentCampusId, campuses]);

  useEffect(() => {
    setSelectedYear('');
    setGenYear('');
    setGenClass('');
    setStudentBalances([]);
    setSelectedGenStudent(null);
  }, [user?.school_id]);

  useEffect(() => {
    const fetchContext = async () => {
      if (!user?.school_id) return;
      try {
        setLoading(true);

        let classesQuery = supabase.from('classes').select('*').eq('school_id', user.school_id);
        if (currentCampusId && isValidUuid(currentCampusId) && campuses && campuses.length > 1) {
          classesQuery = classesQuery.eq('campus_id', currentCampusId);
        }

        let studentsQuery = supabase.from('students').select('id, first_name, last_name, class_id, discount_amount, discount_label, campus_id').eq('school_id', user.school_id);
        if (currentCampusId && isValidUuid(currentCampusId) && campuses && campuses.length > 1) {
          studentsQuery = studentsQuery.eq('campus_id', currentCampusId);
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
  }, [user?.school_id, currentCampusId, campuses?.length]);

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

        const studentIdSet = new Set(students.map(s => String(s.id).trim().toLowerCase()));
        let matchedPaymentsCount = 0;
        let unmatchedPaymentsCount = 0;

        payments.forEach(p => {
          if (p.student_id && studentIdSet.has(String(p.student_id).trim().toLowerCase())) {
            matchedPaymentsCount++;
          } else {
            unmatchedPaymentsCount++;
          }
        });

        const stmtYearScopeForFilter = getAcademicYearScope(
          academicYears,
          academicYears.find(y => y.id === selectedYear) || null
        );
        const hasAnyEnrollmentsInStmt = Boolean((enrollments && enrollments.length > 0) || (allPrevEnrollments && allPrevEnrollments.length > 0));
        const useStrictStmtEnrollments = !stmtYearScopeForFilter.isInitialOrSoleYear || hasAnyEnrollmentsInStmt;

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

            // Exclusion formelle des paiements annulés, rejetés ou en attente non aboutis
            if (!isPaymentCompleted(p)) return false;

            // Exclusion formelle des recharges de portefeuille (fonds personnels de l'élève, non amortis)
            if (isWalletDeposit(p)) return false;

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
          totalValidPayments: payments.filter(isPaymentCompleted).length,
          totalStudentsProcessed: balances.length,
          matchedPaymentsCount: matchedPaymentsCount,
          unmatchedPaymentsCount: unmatchedPaymentsCount,
          schoolId: user.school_id,
          campusFilterApplied: currentCampusId || 'Vue Globale',
          exchangeRateApplied: exchangeRate,
          totalHTGCollected: sumPaid,
          totalHTGExpected: sumDue,
          calculatedRate: rateCalc
        });

        console.log(`✅ [AUDIT DÉBOGAGE TERMINÉ] Élèves: ${balances.length}, Paiements: ${payments.length} (${matchedPaymentsCount} associés), Total Encaissé: ${sumPaid.toLocaleString()} HTG, Total Dû: ${sumDue.toLocaleString()} HTG, Taux Recouvrement: ${rateCalc}%`);

    } catch (e) {
      console.error("❌ Erreur lors du calcul des soldes:", e);
    } finally {
      if (currentSeq === calculationSeqRef.current) {
        setIsCalculatingBalances(false);
      }
    }
  }, [selectedYear, selectedClass, students, user?.school_id, classes, startDate, endDate, currentCampusId]);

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
    return studentBalances.filter(b => {
      const name = formatStudentName(b.last_name, b.first_name).fullName.toLowerCase();
      const matchesSearch = name.includes(searchTerm.toLowerCase()) || b.id.toLowerCase().includes(searchTerm.toLowerCase());
      if (!matchesSearch) return false;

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
    const list = availableStudentsForGen.map(s => ({
      value: s.id,
      label: s.name,
      badge: s.id.substring(0, 6).toUpperCase(),
      description: `ID: ${s.id.substring(0, 8)}`
    }));

    if (selectedGenStudent && !list.some(item => item.value === selectedGenStudent.id)) {
      const formatted = formatStudentName(selectedGenStudent.last_name, selectedGenStudent.first_name);
      list.unshift({
        value: selectedGenStudent.id,
        label: formatted.fullName,
        badge: selectedGenStudent.id.substring(0, 6).toUpperCase(),
        description: `ID: ${selectedGenStudent.id.substring(0, 8)}`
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

      let payments = [...(rawPayments?.filter((p: any) => {
        const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
        const effYr = pCamp?.academic_year_id || p?.academic_year_id || null;
        return !effYr || effYr === activeYearId;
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
      const auditYrObj = academicYears.find(y => y.id === activeYearId) || null;
      const auditYrScope = getAcademicYearScope(academicYears, auditYrObj);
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
        const ft = String(p.fee_type || '').toUpperCase();
        return (
          isPaymentCompleted(p) &&
          !isWalletDeposit(p) &&
          ft !== 'FOURNITURE' &&
          ft !== 'SUPPLIES' &&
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

        // Récupération de la fiche élève
        const { data: studentRecord, error: sErr } = await supabase
          .from('students')
          .select('id, first_name, last_name, class_id, discount_amount, discount_label, campus_id')
          .eq('id', studentIdParam)
          .maybeSingle();

        if (sErr || !studentRecord) {
          console.error("Élève introuvable pour relevé direct:", sErr);
          toast.error("Impossible de charger le relevé de cet élève.");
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
    const headers = ['Matricule', 'Nom Complet', 'Classe / Option', 'Total Dû (HTG)', 'Total Payé (HTG)', 'Solde Dû (HTG)', 'Statut Compte'];
    const rows = filteredBalances.map(b => [
      `"${(b.id || '').substring(0, 8)}"`,
      `"${(b.fullName || '').replace(/"/g, '""')}"`,
      `"${(b.className || '').replace(/"/g, '""')}"`,
      b.totalDue ?? 0,
      b.paid ?? 0,
      b.balance ?? 0,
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
      toast.error("Veuillez sélectionner un élève avant d'exporter");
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
      <div className="bg-white rounded-3xl p-8 border border-slate-200/80 shadow-sm my-6">
        <FluidLoadingState 
          message="Chargement des relevés de comptes & audits financiers..." 
          subtext="Analyse approfondie des comptes d'élèves, échéanciers et versements en cours..." 
        />
        <SkeletonTable rows={5} />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-500 pb-20 print:p-0">
      
      {/* NAVIGATION & HEADER MULTI-CAMPUS */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-5 print:hidden bg-white p-4 sm:p-6 rounded-3xl shadow-xs border border-slate-200/80">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-indigo-600 font-extrabold text-[10px] uppercase tracking-[0.2em] flex-wrap">
            <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse shrink-0" />
            <span>ÉCONOMAT • AUDIT FINANCIER</span>
            {!isSingleCampus && activeCampusName && (
              <>
                <span className="text-slate-300">•</span>
                <span className="bg-indigo-50 text-indigo-800 px-2.5 py-0.5 rounded-full border border-indigo-100 font-extrabold flex items-center gap-1.5 shadow-2xs">
                  <Globe size={11} className="text-indigo-600 shrink-0" />
                  <span>{activeCampusName}</span>
                </span>
              </>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl lg:text-3xl font-black text-slate-900 tracking-tight leading-tight">
            Relevé de Compte & Audit Financier
          </h2>
        </div>

        <div className="flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 w-full xl:w-auto flex-wrap sm:flex-nowrap gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
          <button 
            onClick={() => setActiveView('balances')}
            className={`flex-1 sm:flex-initial px-3.5 sm:px-4 md:px-5 py-2.5 rounded-xl text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${activeView === 'balances' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'}`}
          >
            <History size={16} className="shrink-0" />
            <span>Registre des Soldes</span>
          </button>
          <button 
            onClick={() => setActiveView('audit_data')}
            className={`flex-1 sm:flex-initial px-3.5 sm:px-4 md:px-5 py-2.5 rounded-xl text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${activeView === 'audit_data' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'}`}
          >
            <SearchCheck size={16} className="shrink-0" />
            <span>Facturé vs Encaissé</span>
          </button>
          <button 
            onClick={() => { setActiveView('generator'); setSelectedGenStudent(null); }}
            className={`flex-1 sm:flex-initial px-3.5 sm:px-4 md:px-5 py-2.5 rounded-xl text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${activeView === 'generator' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/80 font-black' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'}`}
          >
            <FileText size={16} className="shrink-0" />
            <span>Audit Individuel</span>
          </button>
        </div>
      </div>

      {activeView === 'balances' ? (
        <>
          {/* CARDS DE SYNTÈSE FINANCIÈRE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 print:hidden">
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-2 relative overflow-hidden group">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Engagement Total</span>
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Wallet size={18} />
                </div>
              </div>
              <p className="text-2xl font-black text-slate-900 tracking-tight">
                {totalDueSum.toLocaleString()} <span className="text-xs font-bold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] font-semibold text-slate-400">Sur la sélection courante</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-2 relative overflow-hidden group">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Total Recouvré</span>
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <CheckCircle2 size={18} />
                </div>
              </div>
              <p className="text-2xl font-black text-emerald-600 tracking-tight">
                {totalPaidSum.toLocaleString()} <span className="text-xs font-bold text-slate-400">HTG</span>
              </p>
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, Number(recoveryRate))}%` }} />
                </div>
                <span className="text-[10px] font-extrabold text-emerald-700">{recoveryRate}%</span>
              </div>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-2 relative overflow-hidden group">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Solde Restant Dû</span>
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                  <TrendingDown size={18} />
                </div>
              </div>
              <p className="text-2xl font-black text-rose-600 tracking-tight">
                {totalBalanceSum.toLocaleString()} <span className="text-xs font-bold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] font-bold text-rose-500">{debtorsCount} étudiant(s) débiteur(s)</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-2 relative overflow-hidden group">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Comptes à Jour</span>
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <ShieldCheck size={18} />
                </div>
              </div>
              <p className="text-2xl font-black text-slate-900 tracking-tight">
                {paidCount} <span className="text-xs font-bold text-slate-400">/ {filteredBalances.length}</span>
              </p>
              <p className="text-[10px] font-bold text-emerald-600">Dossiers entièrement soldés</p>
            </div>
          </div>

          {/* BARRE DE FILTRES AVANCÉS */}
          <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200/80 space-y-4 print:hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <Calendar size={12} className="text-indigo-600" /> {terminology.academicYear}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYear}
                  onSelectYear={(yearId) => setSelectedYear(yearId)}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <Layers size={12} className="text-indigo-600" /> Classe / Option
                </label>
                <ClassSelectorPill
                  classes={classesWithEnrollmentsForBalances}
                  selectedClassId={selectedClass}
                  onSelectClass={(id) => setSelectedClass(id)}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                  allowAll={true}
                  allLabel={`Toutes les classes (${classesWithEnrollmentsForBalances.length})`}
                  labelPrefix="Classe :"
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <Search size={12} className="text-indigo-600" /> Recherche {terminology.student}
                </label>
                <div className="relative group">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={16} />
                  <input 
                    type="text" 
                    placeholder="Filtrer par nom ou matricule..."
                    className="w-full pl-11 pr-8 py-3 bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all shadow-2xs"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                  {searchTerm && (
                    <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold p-1">
                      ✕
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* SECTEUR DE PLAGE DE DATES (DÉBUT / FIN) */}
            <div className="pt-3.5 border-t border-slate-200/80 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar size={13} className="text-indigo-600" /> Plage de Dates des Transactions
                </label>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => handleSetDatePreset('clear')}
                    className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer transition-colors px-2 py-0.5 rounded-lg hover:bg-rose-50"
                  >
                    <X size={12} /> Effacer la période
                  </button>
                )}
              </div>

              {/* Grille 2 colonnes spacieuse pour les dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Du (Date Début)
                  </span>
                  <DatePickerPill
                    selectedDate={startDate}
                    onSelectDate={(d) => setStartDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Au (Date Fin)
                  </span>
                  <DatePickerPill
                    selectedDate={endDate}
                    onSelectDate={(d) => setEndDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Sous-ruban Raccourcis Rapides ergonomique */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap pt-2.5 border-t border-slate-200/60">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1 shrink-0">
                  <Clock size={12} className="text-indigo-600" /> Raccourcis :
                </span>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('today')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Aujourd'hui
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_month')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce mois
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_quarter')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce trimestre
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_year')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Cette année
                </button>
              </div>
            </div>

            {/* Sub-toolbar: Quick Filter Pills & Export Buttons */}
            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-1">
                  <Filter size={12} /> Statut :
                </span>
                <button
                  onClick={() => setBalanceFilter('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                    balanceFilter === 'ALL'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Tous ({studentBalances.length})
                </button>
                <button
                  onClick={() => setBalanceFilter('DEBTORS')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
                    balanceFilter === 'DEBTORS'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  Débiteurs ({studentBalances.filter(b => b.balance > 0).length})
                </button>
                <button
                  onClick={() => setBalanceFilter('PAID')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
                    balanceFilter === 'PAID'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  À Jour ({studentBalances.filter(b => b.balance === 0).length})
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={exportBalancesToCSV}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 active:scale-95"
                >
                  <Download size={14} />
                  Excel / CSV
                </button>
                <button 
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-indigo-500/20 flex items-center gap-1.5 active:scale-95"
                >
                  <Printer size={14} />
                  Imprimer Registre
                </button>
              </div>
            </div>
          </div>

          {/* TABLEAU DES SOLDES */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="px-5 sm:px-8 py-4 sm:py-5 bg-slate-900 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/10 rounded-xl border border-white/10 shrink-0">
                  <TrendingUp size={18} className="text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold tracking-tight">Registre des Soldes d'Élèves</h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    {filteredBalances.length} étudiant(s) affiché(s) sur {studentBalances.length} au total
                  </p>
                </div>
              </div>
              <div className="text-left md:text-right w-full md:w-auto flex md:flex-col justify-between items-center md:items-end">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Solde Total Filtré</span>
                <span className="text-lg font-black text-rose-400">{totalBalanceSum.toLocaleString()} HTG</span>
              </div>
            </div>

            {/* BARRE D'ASCENSEUR & NAVIGATION ERGONOMIQUE (ADAPTATIVE SELON LA TAILLE D'ÉCRAN : MOBILE, TABLETTE, LAPTOP, GRAND ÉCRAN) */}
            <div className="px-3 sm:px-6 py-2 sm:py-2.5 bg-slate-800 text-slate-300 border-b border-slate-700/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 text-xs print:hidden">
              <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
                {isScrollable ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-500/20 text-indigo-300 font-bold text-[10.5px] sm:text-[11px] border border-indigo-500/30 whitespace-nowrap animate-in fade-in duration-200">
                      <MoveHorizontal size={13} className="text-indigo-400 shrink-0" />
                      <span>Ascenseur horizontal actif ↔</span>
                    </span>
                    <span className="text-slate-400 text-[10.5px] sm:text-[11px] sm:hidden">
                      (Glissez pour naviguer)
                    </span>
                    <span className="text-slate-400 text-[11px] hidden lg:inline">
                      (Colonnes étendues : défilez avec l'ascenseur ou les flèches sans devoir réduire la barre latérale)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-300 font-bold text-[10.5px] sm:text-[11px] border border-emerald-500/25 whitespace-nowrap animate-in fade-in duration-200">
                      <Check size={13} className="text-emerald-400 shrink-0" />
                      <span>Vue intégrale (Grand écran)</span>
                    </span>
                    <span className="text-slate-400 text-[10.5px] sm:text-[11px] hidden sm:inline">
                      (Toutes les colonnes sont directement visibles sans défilement horizontal)
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2">
                {/* Bascule mode hauteur déroulante avec ascenseur vertical */}
                <button
                  type="button"
                  onClick={() => setIsScrollHeightMode(!isScrollHeightMode)}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[10.5px] sm:text-[11px] transition-all cursor-pointer border flex-1 sm:flex-none whitespace-nowrap ${
                    isScrollHeightMode
                      ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                      : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/10'
                  }`}
                  title={isScrollHeightMode ? "Revenir à la hauteur normale par page" : "Activer la vue déroulante avec ascenseur vertical et en-tête figé"}
                >
                  {isScrollHeightMode ? <Minimize2 size={12} className="shrink-0" /> : <Maximize2 size={12} className="shrink-0" />}
                  <span>{isScrollHeightMode ? 'Ascenseur vertical actif' : 'Mode Déroulant'}</span>
                </button>

                {/* Boutons de défilement horizontal rapide ◄ ► (affichés UNIQUEMENT si l'écran a besoin de défiler) */}
                {isScrollable && (
                  <div className="flex items-center gap-0.5 sm:gap-1 bg-white/10 p-0.5 rounded-lg border border-white/10 shrink-0 animate-in fade-in duration-200">
                    <button
                      type="button"
                      onClick={() => scrollTable('left')}
                      disabled={!canScrollLeft}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler le tableau vers la gauche"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="text-[10px] font-mono px-0.5 sm:px-1 text-slate-400 font-bold select-none">◄ ►</span>
                    <button
                      type="button"
                      onClick={() => scrollTable('right')}
                      disabled={!canScrollRight}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler le tableau vers la droite"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
            
            <div 
              ref={tableContainerRef}
              onScroll={checkScroll}
              className={`w-full overflow-x-auto ${isScrollable ? 'table-scrollbar' : 'custom-scrollbar'} print:overflow-visible transition-all overscroll-x-contain touch-pan-x ${
                isScrollHeightMode 
                  ? 'max-h-[58vh] sm:max-h-[68vh] lg:max-h-[70vh] 2xl:max-h-[750px] overflow-y-auto relative overscroll-contain' 
                  : ''
              }`}
            >
              {isCalculatingBalances ? (
                <div className="p-20 text-center space-y-3">
                  <RefreshCcw className="animate-spin text-indigo-600 mx-auto" size={36} />
                  <p className="text-slate-500 font-bold text-xs uppercase tracking-widest">Calcul rigoureux des soldes en cours...</p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse min-w-[880px]">
                  <thead className={isScrollHeightMode ? 'sticky top-0 z-20 shadow-2xs' : ''}>
                    <tr className="bg-slate-50 text-slate-500 text-[10px] font-black uppercase tracking-widest border-b border-slate-100">
                      <th className="px-6 py-4 whitespace-nowrap">{terminology.student}</th>
                      <th className="px-4 py-4 whitespace-nowrap min-w-[120px] sm:min-w-[140px] md:min-w-[170px]">
                        <div className="flex items-center gap-1.5">
                          <Layers size={13} className="text-indigo-600 shrink-0" />
                          <span>{terminology.option}</span>
                        </div>
                      </th>
                      <th className="px-6 py-4 text-center whitespace-nowrap">Progression</th>
                      <th className="px-6 py-4 text-right whitespace-nowrap">Dû Total</th>
                      <th className="px-6 py-4 text-right whitespace-nowrap">Total Payé</th>
                      <th className="px-6 py-4 text-right whitespace-nowrap">Solde Dû</th>
                      <th className="px-6 py-4 text-center whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedBalances.map((b) => {
                      const paidPct = b.totalDue > 0 ? Math.min(100, Math.round((b.paid / b.totalDue) * 100)) : 100;

                      return (
                        <tr key={b.id} className="group hover:bg-indigo-50/20 transition-colors">
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-700 font-black text-xs shrink-0 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                                {b.last_name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 text-xs sm:text-sm truncate">{b.fullName}</p>
                                <p className="text-[10px] font-extrabold text-slate-400 uppercase tracking-tight flex items-center gap-1.5 mt-0.5">
                                  <span className="font-mono text-slate-400 font-bold">ID: {b.id.substring(0,6)}</span>
                                  <span className="lg:hidden inline-flex items-center gap-0.5 text-[9px] bg-indigo-50 border border-indigo-100/80 text-indigo-700 px-1.5 py-0.5 rounded-md font-bold truncate max-w-[110px]" title={b.className}>
                                    <Layers size={9} className="shrink-0" />
                                    <span className="truncate">{b.className}</span>
                                  </span>
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap">
                            <span 
                              title={b.className}
                              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 bg-slate-100/90 hover:bg-indigo-50 border border-slate-200/90 hover:border-indigo-200 text-slate-800 hover:text-indigo-900 rounded-lg sm:rounded-xl font-bold text-[10px] sm:text-[11px] md:text-xs max-w-[120px] sm:max-w-[160px] md:max-w-none truncate transition-colors shadow-2xs"
                            >
                              <Layers size={12} className="text-indigo-600 shrink-0 hidden xs:inline" />
                              <span className="truncate">{b.className}</span>
                            </span>
                          </td>
                          <td className="px-6 py-4 text-center">
                            <div className="flex flex-col items-center gap-1 min-w-[100px]">
                              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div 
                                  className={`h-full rounded-full ${paidPct === 100 ? 'bg-emerald-500' : paidPct > 50 ? 'bg-indigo-500' : 'bg-rose-500'}`}
                                  style={{ width: `${paidPct}%` }}
                                />
                              </div>
                              <span className="text-[10px] font-bold text-slate-500">{paidPct}% payé</span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right font-bold text-slate-700 text-xs sm:text-sm whitespace-nowrap">
                            {b.totalDue.toLocaleString()} G
                          </td>
                          <td className="px-6 py-4 text-right font-bold text-emerald-600 text-xs sm:text-sm whitespace-nowrap">
                            {b.paid.toLocaleString()} G
                          </td>
                          <td className="px-6 py-4 text-right whitespace-nowrap">
                            <span className={`inline-block px-3 py-1 rounded-xl font-black text-xs ${
                              b.balance > 0 
                                ? 'bg-rose-50 text-rose-600 border border-rose-200/60' 
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                            }`}>
                              {b.balance > 0 ? `${b.balance.toLocaleString()} G` : 'SOLDE'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-center whitespace-nowrap">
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
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs shadow-xs hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                            >
                              <Eye size={14} />
                              Audit Détaillé
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredBalances.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-16 text-center text-slate-400 italic font-medium">
                          Aucun(e) {terminology.student.toLowerCase()} correspondant aux critères de filtre.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
            
            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="px-8 py-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50/50 print:hidden">
                <p className="text-xs text-slate-500 font-medium">
                  Affichage de <span className="font-bold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> à <span className="font-bold text-slate-900">{Math.min(currentPage * itemsPerPage, filteredBalances.length)}</span> sur <span className="font-bold text-slate-900">{filteredBalances.length}</span> résultats
                </p>
                <div className="flex gap-1 overflow-x-auto max-w-full pb-1 sm:pb-0">
                  {Array.from({ length: totalPages }).map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setCurrentPage(idx + 1)}
                      className={`w-8 h-8 flex items-center justify-center rounded-xl text-xs font-bold transition-all ${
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
        <div className="space-y-6 animate-in fade-in duration-300">
          
          {/* BANDEAU DIAGNOSTIC & LOGS DE DÉBOGAGE */}
          <div className="bg-white rounded-[2rem] p-6 shadow-xs border border-indigo-100 space-y-4 bg-gradient-to-br from-white via-indigo-50/20 to-white">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-200/80 shadow-2xs">
                  <SearchCheck size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-base tracking-tight text-slate-900">Comparatif Facturé vs Encaissé</h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Synchronisé
                    </span>
                  </div>
                  <p className="text-slate-600 text-xs font-medium mt-0.5">
                    Analyse en temps réel des encaissements effectifs vs engagements scolaires.
                  </p>
                </div>
              </div>
              
              <button
                onClick={() => {
                  toast.info("Actualisation des données en cours...");
                  calculateBalances();
                }}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-sm shadow-indigo-200 cursor-pointer active:scale-95"
              >
                <RefreshCcw size={14} className={isCalculatingBalances ? "animate-spin" : ""} />
                Actualiser les données
              </button>
            </div>

            {/* SYNTHÈSE DES ENCAISSEMENTS */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1 shadow-2xs">
                <span className="text-[10px] text-slate-600 uppercase font-bold tracking-wider block">Volume des Reçus</span>
                <p className="text-indigo-900 font-black text-sm">{auditDiagnosticInfo.totalPaymentsFetched} reçus</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1 shadow-2xs">
                <span className="text-[10px] text-slate-600 uppercase font-bold tracking-wider block">Paiements Validés</span>
                <p className="text-emerald-800 font-black text-sm">{auditDiagnosticInfo.matchedPaymentsCount} validés</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1 shadow-2xs">
                <span className="text-[10px] text-slate-600 uppercase font-bold tracking-wider block">Taux Officiel</span>
                <p className="text-amber-800 font-black text-sm">1 USD = {auditDiagnosticInfo.exchangeRateApplied} HTG</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1 shadow-2xs">
                <span className="text-[10px] text-slate-600 uppercase font-bold tracking-wider block">Effectif Traité</span>
                <p className="text-cyan-900 font-black text-sm">{auditDiagnosticInfo.totalStudentsProcessed} {terminology.students.toLowerCase()}</p>
              </div>
            </div>
          </div>

          {/* CARDS DE SYNTHÈSE AUDIT */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Total Facturé Net</span>
              <p className="text-2xl font-black text-slate-900 tracking-tight">{totalDueSum.toLocaleString()} <span className="text-xs text-slate-500 font-bold">HTG</span></p>
              <p className="text-[10px] text-slate-600 font-semibold">Bordereaux + Frais divers - Réductions</p>
            </div>
            
            <div className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Total Encaissé Effectif</span>
              <p className="text-2xl font-black text-emerald-700 tracking-tight">{totalPaidSum.toLocaleString()} <span className="text-xs text-slate-500 font-bold">HTG</span></p>
              <p className="text-[10px] text-emerald-700 font-bold">Versé sur les comptes d'élèves</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Écart Restant à Recouvrer</span>
              <p className="text-2xl font-black text-rose-700 tracking-tight">{totalBalanceSum.toLocaleString()} <span className="text-xs text-slate-500 font-bold">HTG</span></p>
              <p className="text-[10px] text-rose-600 font-bold">{debtorsCount} étudiant(s) en retard</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-2">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Taux de Recouvrement Réel</span>
              <p className="text-2xl font-black text-indigo-700 tracking-tight">{recoveryRate}%</p>
              <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden border border-slate-200">
                <div className="bg-indigo-600 h-full rounded-full transition-all" style={{ width: `${Math.min(100, Number(recoveryRate))}%` }} />
              </div>
            </div>
          </div>

          {/* BARRE DE RECHERCHE ET FILTRES (CLASSE & PLAGE DE DATES) */}
          <div className="bg-white p-6 rounded-[2rem] border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="relative flex-1 min-w-[260px] group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 transition-colors" size={16} />
                <input
                  type="text"
                  placeholder="Rechercher par nom, prénom ou matricule d'élève..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-11 pr-4 py-2.5 bg-white text-slate-900 placeholder:text-slate-400 border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all shadow-2xs"
                />
              </div>

              <div className="w-full sm:w-auto min-w-[200px]">
                <ClassSelectorPill
                  classes={classes}
                  selectedClassId={selectedClass}
                  onSelectClass={(id) => setSelectedClass(id)}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                  allowAll={true}
                  allLabel="Toutes les classes"
                  labelPrefix="Classe :"
                  className="w-full sm:w-auto"
                />
              </div>
            </div>

            {/* SECTEUR DE PLAGE DE DATES DANS FACTURÉ VS ENCAISSÉ */}
            <div className="pt-3.5 border-t border-slate-200/80 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar size={13} className="text-indigo-600" /> Plage de Dates des Transactions
                </label>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => handleSetDatePreset('clear')}
                    className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer transition-colors px-2 py-0.5 rounded-lg hover:bg-rose-50"
                  >
                    <X size={12} /> Effacer la période
                  </button>
                )}
              </div>

              {/* Grille 2 colonnes spacieuse pour les dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Du (Date Début)
                  </span>
                  <DatePickerPill 
                    selectedDate={startDate}
                    onSelectDate={(d) => setStartDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Au (Date Fin)
                  </span>
                  <DatePickerPill 
                    selectedDate={endDate}
                    onSelectDate={(d) => setEndDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Sous-ruban Raccourcis Rapides ergonomique */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap pt-2.5 border-t border-slate-200/60">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1 shrink-0">
                  <Clock size={12} className="text-indigo-600" /> Raccourcis :
                </span>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('today')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Aujourd'hui
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_month')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce mois
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_quarter')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce trimestre
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_year')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Cette année
                </button>
              </div>
            </div>
          </div>

          {/* TABLEAU COMPARATIF DÉTAILLÉ PAR ÉLÈVE */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/90 overflow-hidden">
            <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-50/80">
              <div>
                <h4 className="font-black text-slate-900 text-sm tracking-tight">Tableau d'Audit : Facturé vs Encaissé par Élève</h4>
                <p className="text-slate-600 text-xs font-medium mt-0.5">Vérification de chaque compte d'élève avec statut des reçus et du solde dues.</p>
              </div>
              <span className="text-xs font-black text-indigo-800 bg-indigo-50 border border-indigo-200 px-3.5 py-1.5 rounded-full shadow-2xs">
                {filteredBalances.length} élève(s)
              </span>
            </div>

            {/* BARRE D'ASCENSEUR & NAVIGATION ERGONOMIQUE (AUDIT FACTURÉ VS ENCAISSÉ) */}
            <div className="px-3 sm:px-6 py-2 sm:py-2.5 bg-slate-800 text-slate-300 border-b border-slate-700/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 text-xs print:hidden">
              <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
                {isAuditScrollable ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-500/20 text-indigo-300 font-bold text-[10.5px] sm:text-[11px] border border-indigo-500/30 whitespace-nowrap animate-in fade-in duration-200">
                      <MoveHorizontal size={13} className="text-indigo-400 shrink-0" />
                      <span>Ascenseur horizontal actif ↔</span>
                    </span>
                    <span className="text-slate-400 text-[10.5px] sm:text-[11px] sm:hidden">
                      (Glissez pour naviguer)
                    </span>
                    <span className="text-slate-400 text-[11px] hidden lg:inline">
                      (Colonnes étendues : défilez avec l'ascenseur ou les flèches sans devoir réduire la barre latérale)
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-300 font-bold text-[10.5px] sm:text-[11px] border border-emerald-500/25 whitespace-nowrap animate-in fade-in duration-200">
                      <Check size={13} className="text-emerald-400 shrink-0" />
                      <span>Vue intégrale (Grand écran)</span>
                    </span>
                    <span className="text-slate-400 text-[10.5px] sm:text-[11px] hidden sm:inline">
                      (Toutes les colonnes sont directement visibles sans défilement horizontal)
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAuditScrollHeightMode(!isAuditScrollHeightMode)}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[10.5px] sm:text-[11px] transition-all cursor-pointer border flex-1 sm:flex-none whitespace-nowrap ${
                    isAuditScrollHeightMode
                      ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                      : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/10'
                  }`}
                  title={isAuditScrollHeightMode ? "Revenir à la hauteur normale par page" : "Activer la vue déroulante avec ascenseur vertical et en-tête figé"}
                >
                  {isAuditScrollHeightMode ? <Minimize2 size={12} className="shrink-0" /> : <Maximize2 size={12} className="shrink-0" />}
                  <span>{isAuditScrollHeightMode ? 'Ascenseur vertical actif' : 'Mode Déroulant'}</span>
                </button>

                {isAuditScrollable && (
                  <div className="flex items-center gap-0.5 sm:gap-1 bg-white/10 p-0.5 rounded-lg border border-white/10 shrink-0 animate-in fade-in duration-200">
                    <button
                      type="button"
                      onClick={() => scrollAuditTable('left')}
                      disabled={!canAuditScrollLeft}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler le tableau vers la gauche"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="text-[10px] font-mono px-0.5 sm:px-1 text-slate-400 font-bold select-none">◄ ►</span>
                    <button
                      type="button"
                      onClick={() => scrollAuditTable('right')}
                      disabled={!canAuditScrollRight}
                      className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler le tableau vers la droite"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div 
              ref={auditTableContainerRef}
              onScroll={checkAuditScroll}
              className={`w-full overflow-x-auto ${isAuditScrollable ? 'table-scrollbar' : 'custom-scrollbar'} print:overflow-visible transition-all overscroll-x-contain touch-pan-x ${
                isAuditScrollHeightMode 
                  ? 'max-h-[58vh] sm:max-h-[68vh] lg:max-h-[70vh] 2xl:max-h-[750px] overflow-y-auto relative overscroll-contain' 
                  : ''
              }`}
            >
              <table className="w-full text-left text-xs border-collapse min-w-[1080px]">
                <thead className={isAuditScrollHeightMode ? 'sticky top-0 z-20 shadow-2xs' : ''}>
                  <tr className="border-b border-slate-200 bg-slate-100/80 text-slate-700 font-black uppercase text-[10px] tracking-wider">
                    <th className="p-4 pl-6 whitespace-nowrap">Élève / Matricule</th>
                    <th className="p-4 whitespace-nowrap min-w-[120px] sm:min-w-[140px] md:min-w-[170px]">
                      <div className="flex items-center gap-1.5">
                        <Layers size={13} className="text-indigo-600 shrink-0" />
                        <span>{terminology.option || 'Classe'}</span>
                      </div>
                    </th>
                    <th className="p-4 text-right whitespace-nowrap">Total Facturé (HTG)</th>
                    <th className="p-4 text-right whitespace-nowrap">Réductions (HTG)</th>
                    <th className="p-4 text-right whitespace-nowrap">Net Dû (HTG)</th>
                    <th className="p-4 text-right whitespace-nowrap">Total Encaissé (HTG)</th>
                    <th className="p-4 text-right whitespace-nowrap">Solde Dû (HTG)</th>
                    <th className="p-4 text-center whitespace-nowrap">Taux (%)</th>
                    <th className="p-4 text-center whitespace-nowrap">Statut</th>
                    <th className="p-4 text-right pr-6 whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBalances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-500 font-semibold">
                        Aucun élève ne correspond aux critères de recherche.
                      </td>
                    </tr>
                  ) : (
                    paginatedBalances.map((b) => {
                      const studentRate = b.totalDue > 0 ? Math.min(100, (b.paid / b.totalDue) * 100) : 100;
                      const isFullyPaid = b.balance <= 0;
                      const isPartial = b.paid > 0 && b.balance > 0;
                      
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-4 pl-6 whitespace-nowrap">
                            <div className="font-bold text-slate-900 text-xs sm:text-sm">{b.fullName}</div>
                            <div className="text-[10px] text-slate-500 font-mono font-bold flex items-center gap-1.5 mt-0.5">
                              <span>ID: {b.id.substring(0, 8)}</span>
                              <span className="lg:hidden inline-flex items-center gap-0.5 text-[9px] bg-indigo-50 border border-indigo-100/80 text-indigo-700 px-1.5 py-0.5 rounded-md font-bold truncate max-w-[110px]" title={b.className}>
                                <Layers size={9} className="shrink-0" />
                                <span className="truncate">{b.className}</span>
                              </span>
                            </div>
                          </td>
                          <td className="p-4 whitespace-nowrap">
                            <span 
                              title={b.className}
                              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 bg-slate-100/90 hover:bg-indigo-50 border border-slate-200/90 hover:border-indigo-200 font-bold text-slate-800 hover:text-indigo-900 rounded-lg sm:rounded-xl text-[10px] sm:text-[11px] md:text-xs max-w-[120px] sm:max-w-[160px] md:max-w-none truncate transition-colors shadow-2xs"
                            >
                              <Layers size={12} className="text-indigo-600 shrink-0 hidden xs:inline" />
                              <span className="truncate">{b.className}</span>
                            </span>
                          </td>
                          <td className="p-4 text-right font-bold text-slate-700 whitespace-nowrap">
                            {(b.originalDue || 0).toLocaleString()} G
                          </td>
                          <td className="p-4 text-right font-bold text-rose-600 whitespace-nowrap">
                            {b.totalDiscount > 0 ? `-${b.totalDiscount.toLocaleString()} G` : '-'}
                          </td>
                          <td className="p-4 text-right font-black text-slate-900 whitespace-nowrap">
                            {b.totalDue.toLocaleString()} G
                          </td>
                          <td className="p-4 text-right font-black text-emerald-700 whitespace-nowrap">
                            {b.paid.toLocaleString()} G
                            <div className="text-[9px] text-slate-500 font-semibold">{b.paymentCount || 0} versement(s)</div>
                          </td>
                          <td className="p-4 text-right font-black text-rose-700 whitespace-nowrap">
                            {b.balance.toLocaleString()} G
                          </td>
                          <td className="p-4 text-center whitespace-nowrap">
                            <span className={`font-mono text-[11px] font-black ${isFullyPaid ? 'text-emerald-700' : isPartial ? 'text-amber-700' : 'text-rose-700'}`}>
                              {studentRate.toFixed(0)}%
                            </span>
                          </td>
                          <td className="p-4 text-center whitespace-nowrap">
                            {isFullyPaid ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300 whitespace-nowrap">
                                Réglé
                              </span>
                            ) : isPartial ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap">
                                Partiel
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300 whitespace-nowrap">
                                Impayé
                              </span>
                            )}
                          </td>
                          <td className="p-4 text-right pr-6 whitespace-nowrap">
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
                              className="px-3.5 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-600 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ml-auto cursor-pointer shadow-2xs active:scale-95 whitespace-nowrap"
                            >
                              <FileText size={13} />
                              Audit Élève
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* PAGINATION */}
            {totalPages > 1 && (
              <div className="p-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/80">
                <span className="text-xs text-slate-700 font-bold">Page {currentPage} sur {totalPages}</span>
                <div className="flex gap-1.5">
                  {Array.from({ length: totalPages }).map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setCurrentPage(idx + 1)}
                      className={`w-7 h-7 rounded-lg text-xs font-bold transition-all cursor-pointer ${currentPage === idx + 1 ? 'bg-indigo-600 text-white shadow-2xs' : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-100'}`}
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
        <div className="max-w-6xl mx-auto animate-in slide-in-from-bottom-6 duration-500 print:hidden space-y-6">
          
          {/* BARRE DE SÉLECTION D'ÉLÈVE */}
          <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-200/80 p-6 sm:p-8 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <Calendar size={12} className="text-indigo-600" /> 1. {terminology.academicYear}
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={genYear}
                  onSelectYear={(yearId) => setGenYear(yearId)}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <Layers size={12} className="text-indigo-600" /> 2. {terminology.class}
                </label>
                <ClassSelectorPill
                  classes={classesWithEnrollmentsForGen}
                  selectedClassId={genClass}
                  onSelectClass={(id) => { setGenClass(id); setSelectedGenStudent(null); }}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                  allowAll={false}
                  labelPrefix="Classe :"
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider ml-1 flex items-center gap-1.5">
                  <User size={12} className="text-indigo-600" /> 3. Choisir l'élève ({availableStudentsForGen.length})
                </label>
                <SelectPill
                  options={genStudentOptions}
                  value={selectedGenStudent?.id || ''}
                  onChange={(id) => {
                    const student = availableStudentsForGen.find(s => s.id === id);
                    if (student) loadStudentAudit(student);
                  }}
                  variant="field"
                  size="md"
                  colorScheme="indigo"
                  searchable={true}
                  placeholder="-- Choisir un étudiant / élève --"
                  icon={User}
                  className="w-full"
                />
              </div>
            </div>

            {/* SECTEUR DE PLAGE DE DATES DANS L'AUDIT INDIVIDUEL */}
            <div className="pt-3.5 border-t border-slate-200/80 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar size={13} className="text-indigo-600" /> Filtrer l'Audit par Période de Transactions
                </label>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => handleSetDatePreset('clear')}
                    className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer transition-colors px-2 py-0.5 rounded-lg hover:bg-rose-50"
                  >
                    <X size={12} /> Réinitialiser Période
                  </button>
                )}
              </div>

              {/* Grille 2 colonnes spacieuse pour les dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Du (Date Début)
                  </span>
                  <DatePickerPill
                    selectedDate={startDate}
                    onSelectDate={(d) => setStartDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Au (Date Fin)
                  </span>
                  <DatePickerPill
                    selectedDate={endDate}
                    onSelectDate={(d) => setEndDate(d)}
                    variant="field"
                    size="md"
                    colorScheme="indigo"
                    showQuickArrows={false}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Sous-ruban Raccourcis Rapides ergonomique */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap pt-2.5 border-t border-slate-200/60">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1 shrink-0">
                  <Clock size={12} className="text-indigo-600" /> Raccourcis :
                </span>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('today')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Aujourd'hui
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_month')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce mois
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_quarter')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Ce trimestre
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_year')}
                  className="px-3 py-1.5 text-xs font-bold rounded-xl bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 hover:border-indigo-300 shadow-2xs cursor-pointer active:scale-95"
                >
                  Cette année
                </button>
              </div>
            </div>

            {/* Quick Navigation Controls for Class Students */}
            {selectedGenStudent && availableStudentsForGen.length > 1 && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">
                  Élève <span className="font-bold text-slate-900">{currentGenStudentIndex + 1}</span> sur <span className="font-bold text-slate-900">{availableStudentsForGen.length}</span> dans cette classe
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => navigateAuditStudent('prev')}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1 transition-all"
                  >
                    <ArrowLeft size={14} /> Élève Précédent
                  </button>
                  <button
                    onClick={() => navigateAuditStudent('next')}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1 transition-all"
                  >
                    Élève Suivant <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* AUDIT DÉTAILLÉ DE L'ÉLÈVE */}
          {selectedGenStudent ? (
            <div className="space-y-6 animate-in fade-in zoom-in-95 duration-500">
              
              {/* Entête Fiche Élève */}
              <div ref={statementCardRef} className="bg-white p-6 rounded-[2rem] border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 bg-indigo-600 text-white rounded-2xl flex items-center justify-center font-black text-xl shadow-md shadow-indigo-500/20">
                    {selectedGenStudent.last_name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-900 tracking-tight">
                      {formatStudentName(selectedGenStudent.last_name, selectedGenStudent.first_name).fullName}
                    </h3>
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-500 mt-1">
                      <span className="bg-slate-100 px-2.5 py-0.5 rounded-lg border border-slate-200 text-slate-700">
                        Classe : {selectedGenStudent.className}
                      </span>
                      <span>•</span>
                      <span className="font-mono text-slate-400">ID: {selectedGenStudent.id}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full md:w-auto">
                  <button
                    type="button"
                    onClick={() => navigate(`/eleves/detail/${selectedGenStudent.id}`)}
                    className="flex-1 md:flex-none px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-xs tracking-tight transition-all border border-slate-200 flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
                    title="Retourner au dossier complet de l'élève"
                  >
                    <ArrowLeft size={16} />
                    Dossier {terminology.student}
                  </button>
                  <button 
                    onClick={exportToPDF}
                    disabled={isExporting || loading}
                    className="flex-1 md:flex-none px-5 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-bold text-xs tracking-tight transition-all shadow-md shadow-emerald-500/20 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                  >
                    {isExporting ? <RefreshCcw size={16} className="animate-spin" /> : <FileDown size={16} />}
                    Télécharger PDF
                  </button>
                  <button 
                    onClick={() => setPrintPreview(selectedGenStudent)}
                    className="flex-1 md:flex-none px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold text-xs tracking-tight transition-all shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2 active:scale-95"
                  >
                    <Printer size={16} />
                    Imprimer Relevé
                  </button>
                </div>
              </div>

              {/* Portefeuille Détaillé & Multi-Devises */}
              <div className="bg-white border border-slate-200/80 rounded-[2.5rem] shadow-xs p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
                      <Wallet size={22} />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-lg tracking-tight">Portefeuille Détaillé & Multi-Devises</h4>
                      <p className="text-xs font-medium text-slate-500">Répartition analytique des frais exigés, versements et solde par catégorie</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedGenStudent.exchangeRate && (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-600 px-3 py-1.5 rounded-xl border border-slate-200">
                        Taux : 1 USD = {selectedGenStudent.exchangeRate} HTG
                      </span>
                    )}
                    <div className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 ${selectedGenStudent.balance > 0 ? 'bg-rose-50 text-rose-600 border border-rose-200/60' : 'bg-emerald-50 text-emerald-600 border border-emerald-200/60'}`}>
                      <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
                      {selectedGenStudent.balance > 0 ? `Solde Dû: ${selectedGenStudent.balance.toLocaleString()} HTG` : 'Dossier Soldé'}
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

              {/* Résumé Financier KPIs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-slate-900 p-6 rounded-[2rem] text-white shadow-sm border-b-4 border-b-indigo-500 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Engagement Total Dû</p>
                    <TrendingUp size={18} className="text-indigo-400" />
                  </div>
                  <h3 className="text-3xl font-black tracking-tight">{selectedGenStudent.totalDue.toLocaleString()} <span className="text-sm font-medium">HTG</span></h3>
                  <p className="text-[10px] text-slate-400 font-medium">Scolarité + Inscription + Ad-hoc - Bourses</p>
                </div>

                <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200/80 border-b-4 border-b-emerald-500 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Total Encaissé</p>
                    <CheckCircle2 size={18} className="text-emerald-500" />
                  </div>
                  <h3 className="text-3xl font-black text-slate-900 tracking-tight">{selectedGenStudent.paid.toLocaleString()} <span className="text-sm font-medium">HTG</span></h3>
                  <p className="text-[10px] text-emerald-600 font-bold uppercase tracking-tight">
                    Recouvrement : {selectedGenStudent.totalDue > 0 ? ((selectedGenStudent.paid / selectedGenStudent.totalDue) * 100).toFixed(1) : 100}%
                  </p>
                </div>

                <div className={`p-6 rounded-[2rem] shadow-sm border border-slate-200/80 border-b-4 space-y-3 ${selectedGenStudent.balance > 0 ? 'border-b-rose-500 bg-rose-50/20' : 'border-b-emerald-500 bg-emerald-50/20'}`}>
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Solde Restant</p>
                    <AlertCircle size={18} className={selectedGenStudent.balance > 0 ? 'text-rose-500' : 'text-emerald-500'} />
                  </div>
                  <h3 className={`text-3xl font-black tracking-tight ${selectedGenStudent.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {selectedGenStudent.balance.toLocaleString()} <span className="text-sm font-medium">HTG</span>
                  </h3>
                  <p className={`text-[10px] font-bold uppercase tracking-tight ${selectedGenStudent.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {selectedGenStudent.balance > 0 ? 'Compte Débiteur' : 'Dossier Entièrement Soldé'}
                  </p>
                </div>
              </div>

              {/* Historique des Versements */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
                <div className="px-8 py-5 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-slate-100 text-slate-700 rounded-xl flex items-center justify-center">
                       <Clock size={18} />
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-slate-900 tracking-tight">Historique des Versements & Transactions</h4>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                        <span>{filteredStudentHistory.length} transaction(s) affichée(s) sur {studentHistory.length}</span>
                        {(startDate || endDate) && (
                          <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-200 text-[9px] font-black">
                            Période : {startDate ? `Du ${startDate}` : ''} {endDate ? `Au ${endDate}` : ''}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-[10px] font-black uppercase tracking-widest border-b border-slate-100">
                        <th className="px-4 py-3.5 whitespace-nowrap">Date</th>
                        <th className="px-4 py-3.5 whitespace-nowrap">Référence</th>
                        <th className="px-4 py-3.5 whitespace-nowrap">Nature du Paiement</th>
                        <th className="px-4 py-3.5 whitespace-nowrap">Mode</th>
                        <th className="px-4 py-3.5 text-right whitespace-nowrap">Montant Payé</th>
                        <th className="px-4 py-3.5 text-center whitespace-nowrap">Taux Appliqué</th>
                        <th className="px-4 py-3.5 text-right whitespace-nowrap">Valeur de Base (HTG)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudentHistory.map((p) => {
                        const isWallet = isWalletDeposit(p);
                        const isUSD = p.currency === 'USD';
                        const paidAmount = Number(p.amount || 0);
                        const appliedRate = Number(p.exchange_rate_applied || schoolDetails?.exchange_rate || 140);
                        const baseHTG = Number(p.amount_htg_equivalent || (isUSD ? paidAmount * appliedRate : paidAmount));

                        const isCamp = !isWallet && Boolean(
                          p.ad_hoc_campaign_id || 
                          p.fee_type === 'AD_HOC' || 
                          p.campaign?.id || 
                          (p.nature && (p.nature.toLowerCase().includes('campagne') || p.nature.toLowerCase().includes('assurance'))) ||
                          (p.type && (p.type.toLowerCase().includes('campagne') || p.type.toLowerCase().includes('assurance')))
                        );
                        const isTuitionFee = !isWallet && !isCamp && (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité')));
                        const isAdmissionFee = !isWallet && !isCamp && (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription");
                        const isMiscFee = !isWallet && !isCamp && (p.fee_type === 'DIVERS' || p.nature?.toLowerCase().includes('divers'));
                        const isTuitionPlannedInUSD = Boolean(isTuitionFee && ((selectedGenStudent?.scolariteUSD || 0) > 0 || (selectedGenStudent?.plan?.tuition_fee_usd || 0) > 0));
                        const isAdmissionPlannedInUSD = Boolean(isAdmissionFee && ((selectedGenStudent?.inscriptionUSD || 0) > 0 || (selectedGenStudent?.plan?.inscription_fee_usd || 0) > 0));
                        const isMiscPlannedInUSD = Boolean(isMiscFee && (selectedGenStudent?.miscNativeUSD || 0) > 0);
                        const isCampaignPlannedInUSD = Boolean(isCamp && p.campaign?.currency === 'USD');
                        const isFeePlannedInUSD = isTuitionPlannedInUSD || isAdmissionPlannedInUSD || isMiscPlannedInUSD || isCampaignPlannedInUSD;

                        return (
                          <tr key={p.id} className={`group hover:bg-slate-50 transition-colors ${isWallet ? 'bg-blue-50/20' : ''}`}>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <Calendar size={14} className="text-slate-400 shrink-0" />
                                <span className="font-bold text-slate-900 text-xs">{new Date(p.created_at).toLocaleDateString('fr-FR')}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className={`px-2.5 py-1 rounded-lg font-mono text-[10px] font-bold border whitespace-nowrap inline-block ${isWallet ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                                RCP-{p.id.substring(0,8).toUpperCase()}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {isWallet ? (
                                <span className="text-[10px] font-extrabold text-blue-800 uppercase tracking-tight bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 whitespace-nowrap inline-flex items-center gap-1.5">
                                  <Wallet size={12} className="text-blue-600 shrink-0" />
                                  <span>Recharge Portefeuille</span>
                                </span>
                              ) : (
                                <span className="text-[10px] font-extrabold text-slate-700 uppercase tracking-tight bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200/50 whitespace-nowrap inline-block">
                                  {p.campaign?.name 
                                    ? `Campagne: ${p.campaign.name}` 
                                    : p.ad_hoc_campaign_id 
                                    ? 'Frais de Campagne' 
                                    : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité'))) 
                                    ? 'Scolarité' 
                                    : ((p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") 
                                    ? 'Inscription' 
                                    : (p.nature || p.type || p.fee_type || 'Frais Divers'))}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tight whitespace-nowrap inline-block">{p.payment_method || 'Comptant'}</span>
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-bold whitespace-nowrap">
                              {isUSD ? (
                                <div className="flex flex-col items-end">
                                  <span className="text-emerald-900 bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-md text-xs whitespace-nowrap inline-flex items-center gap-1 font-mono font-bold shadow-2xs">
                                    <span className="text-emerald-700 font-bold">$</span>
                                    {paidAmount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD
                                  </span>
                                  <span className="text-[10px] text-amber-800 font-mono font-medium mt-1 flex items-center gap-1 bg-amber-50/90 border border-amber-200 px-1.5 py-0.5 rounded">
                                    <Coins size={10} className="text-amber-600 shrink-0" />
                                    × {appliedRate} G
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-800 text-xs whitespace-nowrap inline-block">
                                  {paidAmount.toLocaleString()} HTG
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-center whitespace-nowrap">
                              {isWallet ? (
                                <div 
                                  className="inline-flex flex-col items-center gap-0.5"
                                  title="Dépôt sur le portefeuille électronique de l'élève (MonCash / NatCash). Fonds personnels conservés pour règlements futurs au guichet. Non amorti sur les dettes scolaires."
                                >
                                  <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-900 border border-blue-200 px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shadow-2xs">
                                    <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                                    <span className="font-mono">Crédit Portefeuille</span>
                                  </span>
                                  <span className="text-[9px] font-semibold text-blue-700 tracking-tight">
                                    Fonds disponibles • Non amorti
                                  </span>
                                </div>
                              ) : isUSD ? (
                                <div className="inline-flex flex-col items-center gap-1 py-0.5">
                                  <div 
                                    className="inline-flex items-center gap-1.5 bg-gradient-to-r from-amber-50 via-amber-100/90 to-amber-50 text-amber-950 border border-amber-300 px-2.5 py-1 rounded-lg text-[11px] font-mono font-black whitespace-nowrap shadow-xs hover:border-amber-400 hover:shadow-sm transition-all cursor-help" 
                                    title={`🏛️ AUDIT FINANCIER & CONVERSION LÉGALE :\n• Devise d'encaissement : USD (Devise étrangère)\n• Montant brut encaissé : $${paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD\n• Taux de change légal scellé : 1 USD = ${appliedRate} HTG\n• Contrevaleur comptable créditée : ${baseHTG.toLocaleString()} HTG\n• Statut : Taux historique figé et certifié, irréversible pour l'audit financier`}
                                  >
                                    <ShieldCheck size={14} className="text-amber-700 shrink-0" />
                                    <span className="text-amber-900 font-bold">1 USD =</span>
                                    <span className="text-amber-950 font-black px-1.5 py-0.2 bg-amber-200/80 rounded border border-amber-300 text-[11.5px]">{appliedRate} HTG</span>
                                  </div>
                                  <div className="inline-flex items-center gap-1 text-[9px] font-black text-amber-800 bg-amber-100/70 border border-amber-200/80 px-2 py-0.5 rounded-full tracking-tight">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 animate-pulse"></span>
                                    <span>Taux scellé • Audit certifié</span>
                                  </div>
                                </div>
                              ) : isFeePlannedInUSD ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span 
                                    className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-900 border border-blue-200 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold whitespace-nowrap shadow-xs" 
                                    title={`Frais sous-jacent planifié en devises (USD), acquitté en Gourdes au barème : 1 USD = ${appliedRate} HTG`}
                                  >
                                    <ArrowRightLeft size={12} className="text-blue-700 shrink-0" />
                                    <span>1 USD = {appliedRate} HTG</span>
                                  </span>
                                  <span className="text-[9px] font-bold text-blue-700 tracking-tight" title={`Amortissement de ≈ $${(paidAmount / (appliedRate || 1)).toFixed(2)} USD sur le barème USD`}>
                                    Amortissement barème : ≈ ${(paidAmount / (appliedRate || 1)).toFixed(2)} USD
                                  </span>
                                </div>
                              ) : (
                                <div 
                                  className="inline-flex flex-col items-center gap-0.5"
                                  title="Frais planifié en Gourdes et réglé directement en monnaie locale (Gourdes). Aucune opération de change appliquée (parité 1:1)."
                                >
                                  <span className="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-900 border border-emerald-200 px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shadow-2xs">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                                    <span className="font-mono">Paiement Direct HTG</span>
                                  </span>
                                  <span className="text-[9px] font-semibold text-emerald-700 tracking-tight">
                                    Sans conversion (Monnaie locale)
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right font-semibold font-mono text-slate-900 whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                                <span className={`text-xs sm:text-sm font-black whitespace-nowrap ${isWallet ? 'text-blue-700 font-mono' : 'text-slate-900'}`}>
                                  {isWallet ? `+${paidAmount.toLocaleString()} G (Portefeuille)` : `${baseHTG.toLocaleString()} G`}
                                </span>

                                {/* Bouton déclencheur infobulle anti-coupure */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    if (activeTooltip?.id === p.id) {
                                      setActiveTooltip(null);
                                    } else {
                                      openTooltip(e, p);
                                    }
                                  }}
                                  className={`p-1 rounded-full transition-colors cursor-pointer ${
                                    activeTooltip?.id === p.id
                                      ? 'text-indigo-600 bg-indigo-100 ring-2 ring-indigo-400'
                                      : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50'
                                  }`}
                                  aria-label="Détail du versement multi-devise"
                                  title="Cliquer pour afficher les détails du change et statut d'acquittement"
                                >
                                  <Info size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {studentHistory.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-16 text-center text-slate-400 italic font-medium">Aucun versement enregistré pour cet étudiant.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 💳 DÉTAIL & TRAÇABILITÉ DES RECHARGES PORTEFEUILLE ÉLÈVE DANS LE RELEVÉ */}
              {(() => {
                const walletHistory = filteredStudentHistory.filter(isWalletDeposit);
                if (walletHistory.length === 0) return null;
                const totalWalletCredited = walletHistory.reduce((sum, p) => sum + Number(p.amount || 0), 0);

                return (
                  <div className="bg-gradient-to-br from-blue-50/70 via-white to-blue-50/30 rounded-2xl p-6 border border-blue-200/90 shadow-xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                          <Wallet size={20} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-black text-sm uppercase tracking-wider text-slate-900">
                              Traçabilité des Dépôts Portefeuille {terminology.student} (Fonds d'Avance)
                            </h4>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                              {walletHistory.length} transaction(s) certifiée(s)
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 font-medium mt-0.5">
                            Approvisionnements mobiles (MonCash / NatCash) enregistrés au crédit du portefeuille de l'{terminology.student?.toLowerCase() || 'élève'}.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 self-start sm:self-auto">
                        <div className="bg-white px-3.5 py-1.5 rounded-xl border border-blue-200 shadow-2xs">
                          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Total Rechargé :</span>
                          <span className="font-mono text-sm font-black text-blue-700">+{totalWalletCredited.toLocaleString()} HTG</span>
                        </div>
                        <div className="bg-blue-600 text-white px-3.5 py-1.5 rounded-xl shadow-xs">
                          <span className="text-[10px] text-blue-100 font-bold uppercase tracking-wider block">Solde Actuel :</span>
                          <span className="font-mono text-sm font-black">{(selectedGenStudent.wallet_balance_htg || totalWalletCredited).toLocaleString()} HTG</span>
                        </div>
                      </div>
                    </div>

                    <ResponsiveTableWrapper minWidth="min-w-[680px]" className="border-blue-100 bg-white">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-blue-50/60 border-b border-blue-100 text-[10px] font-black uppercase text-blue-900 tracking-wider">
                            <th className="py-2.5 px-3.5">Date & Heure</th>
                            <th className="py-2.5 px-3.5">Réf. Transaction / Reçu</th>
                            <th className="py-2.5 px-3.5">Canal de Règlement</th>
                            <th className="py-2.5 px-3.5 text-right">Montant Rechargé</th>
                            <th className="py-2.5 px-3.5 text-center">Statut d'Accréditation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-blue-50">
                          {walletHistory.map((p, idx) => {
                            const dateStr = p.created_at || p.date ? new Date(p.created_at || p.date).toLocaleString('fr-FR', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            }) : 'Date certifiée';

                            return (
                              <tr key={p.id || idx} className="hover:bg-blue-50/30 transition-colors">
                                <td className="py-2.5 px-3.5 font-bold text-slate-800 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <Calendar size={13} className="text-blue-500 shrink-0" />
                                    <span>{dateStr}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3.5 font-mono text-[11px] font-bold text-blue-800 whitespace-nowrap">
                                  <span className="bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                    {p.receipt_number || p.reference_number || `TRZ-${p.id.slice(0, 8)}`}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 font-medium text-slate-700 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold text-[10px] border border-slate-200">
                                    <Smartphone size={11} className="text-blue-600" />
                                    {p.payment_method || 'MonCash'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3.5 text-right font-mono font-black text-blue-700 whitespace-nowrap">
                                  +{Number(p.amount || 0).toLocaleString()} HTG
                                </td>
                                <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                                    <ShieldCheck size={12} className="text-blue-600" />
                                    <span>RÉSERVE {terminology.student?.toUpperCase() || 'ÉLÈVE'} • DISPONIBLE GUICHET</span>
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </ResponsiveTableWrapper>

                    <p className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5">
                      <Info size={13} className="text-blue-600 shrink-0" />
                      <span>
                        Note comptable : Ces dépôts constituent une réserve financière de l'{terminology.student?.toLowerCase() || 'élève'}. Ils ne diminuent pas les engagements scolaires tant qu'aucun débit d'affectation n'est enregistré au guichet.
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
        subtitle="Audit Certifié • EduNova Pro"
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
                        <p className="text-xs font-bold text-slate-800 font-mono">{printPreview.id.substring(0, 8).toUpperCase()}</p>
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
                              Frais de Scolarité ({terminology.tuition})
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
                          <td className="py-3 px-4 text-center font-mono font-bold text-indigo-600">+{printPreview.tuitionAddition.toLocaleString()} HTG</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-400">-</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-indigo-600">+{printPreview.tuitionAddition.toLocaleString()} HTG</td>
                        </tr>
                      )}
                      {printPreview.totalDiscount > 0 && (
                        <tr className="bg-rose-50/40">
                          <td className="py-3 px-4 font-bold italic text-rose-700">Réductions & Bourses Accordées</td>
                          <td className="py-3 px-4 text-center font-mono font-bold text-rose-700">-{printPreview.totalDiscount.toLocaleString()} HTG</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-400">-</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-rose-700">-{printPreview.totalDiscount.toLocaleString()} HTG</td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100/90 text-slate-900 border-t-2 border-b-2 border-slate-900">
                        <td colSpan={2} className="py-3 px-4 text-xs font-extrabold uppercase tracking-[0.15em] text-slate-900">Bilan Financier Global Session</td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-bold text-emerald-700">
                          +{printPreview.paid.toLocaleString()} G
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-sm font-black tracking-tight text-slate-950">
                          {(printPreview.totalDue - printPreview.paid).toLocaleString()} HTG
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
                          const feeHistory = studentHistory.filter(p => !isWalletDeposit(p) && p.status !== 'ANNULE' && !p.payment_method?.includes('REJETÉ') && isPaymentInDateRange(p, startDate, endDate));
                          if (feeHistory.length === 0) {
                            return (
                              <tr>
                                <td colSpan={6} className="py-8 text-center text-xs italic text-slate-400">Aucun versement de scolarité enregistré pour cette période.</td>
                              </tr>
                            );
                          }
                          return feeHistory.map((p) => {
                            const isUSD = p.currency === 'USD';
                            const paidAmount = Number(p.amount || 0);
                            const appliedRate = Number(p.exchange_rate_applied || schoolDetails?.exchange_rate || 140);
                            const baseHTG = Number(p.amount_htg_equivalent || (isUSD ? paidAmount * appliedRate : paidAmount));

                            const isWallet = isWalletDeposit(p);
                            const isCamp = !isWallet && Boolean(
                              p.ad_hoc_campaign_id || 
                              p.fee_type === 'AD_HOC' || 
                              p.campaign?.id || 
                              (p.nature && (p.nature.toLowerCase().includes('campagne') || p.nature.toLowerCase().includes('assurance'))) ||
                              (p.type && (p.type.toLowerCase().includes('campagne') || p.type.toLowerCase().includes('assurance')))
                            );
                            const isTuitionFee = !isWallet && !isCamp && (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité')));
                            const isAdmissionFee = !isWallet && !isCamp && (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription");
                            const isMiscFee = !isWallet && !isCamp && (p.fee_type === 'DIVERS' || p.nature?.toLowerCase().includes('divers'));
                            const isTuitionPlannedInUSD = Boolean(isTuitionFee && ((selectedGenStudent?.scolariteUSD || 0) > 0 || (selectedGenStudent?.plan?.tuition_fee_usd || 0) > 0));
                            const isAdmissionPlannedInUSD = Boolean(isAdmissionFee && ((selectedGenStudent?.inscriptionUSD || 0) > 0 || (selectedGenStudent?.plan?.inscription_fee_usd || 0) > 0));
                            const isMiscPlannedInUSD = Boolean(isMiscFee && (selectedGenStudent?.miscNativeUSD || 0) > 0);
                            const isCampaignPlannedInUSD = Boolean(isCamp && p.campaign?.currency === 'USD');
                            const isFeePlannedInUSD = isTuitionPlannedInUSD || isAdmissionPlannedInUSD || isMiscPlannedInUSD || isCampaignPlannedInUSD;

                            return (
                              <tr key={p.id} className="hover:bg-slate-50/30 transition-colors">
                                <td className="py-2 px-3 font-bold text-slate-600 whitespace-nowrap">{new Date(p.created_at).toLocaleDateString()}</td>
                                <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">RCP-{p.id.substring(0,8).toUpperCase()}</td>
                                <td className="py-2 px-3 font-bold text-slate-700 whitespace-nowrap">
                                  {p.campaign?.name 
                                    ? `Campagne: ${p.campaign.name}` 
                                    : p.ad_hoc_campaign_id 
                                    ? 'Frais de Campagne' 
                                    : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité'))) 
                                    ? 'Scolarité' 
                                    : ((p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") 
                                    ? 'Inscription' 
                                    : (p.nature || p.type || p.fee_type || 'Frais Divers'))}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                                  {isUSD ? (
                                    <div>
                                      <span>${paidAmount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD</span>
                                      <div className="text-[9px] text-amber-800 font-normal">× {appliedRate} G</div>
                                    </div>
                                  ) : (
                                    <span>{paidAmount.toLocaleString()} HTG</span>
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
                                      Direct HTG (Sans conversion)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                                  {baseHTG.toLocaleString()} HTG
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Approvisionnements Portefeuille Élève dans le Relevé Imprimé */}
                {(() => {
                  const walletHistory = studentHistory.filter(p => isWalletDeposit(p) && p.status !== 'ANNULE' && isPaymentInDateRange(p, startDate, endDate));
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
                          Solde Disponible au Guichet : <span className="font-mono font-black text-blue-700">{currentWallet.toLocaleString()} HTG</span>
                        </div>
                      </div>
                      <div className="rounded-2xl border border-blue-100 overflow-x-auto text-xs bg-blue-50/20">
                        <table className="w-full min-w-[620px] border-collapse">
                          <thead>
                            <tr className="bg-blue-50/70 border-b border-blue-100">
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Date & Heure</th>
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Réf. Transaction / Reçu</th>
                              <th className="py-2 px-3 text-left text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Canal Opérateur</th>
                              <th className="py-2 px-3 text-right text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Montant Crédité</th>
                              <th className="py-2 px-3 text-center text-[9px] font-bold text-blue-900 uppercase tracking-widest whitespace-nowrap">Statut d'Accréditation</th>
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
                              const refStr = p.transaction_reference || p.receipt_number || p.reference || (p.id?.startsWith('wtx-') ? p.id.replace('wtx-', '') : p.id ? `RCP-${p.id.substring(0,8).toUpperCase()}` : 'N/A');
                              const method = p.payment_method?.includes('MONCASH') || p.payment_method?.toLowerCase().includes('moncash') 
                                ? 'MonCash (Digicel)' 
                                : p.payment_method?.includes('NATCASH') || p.payment_method?.toLowerCase().includes('natcash')
                                ? 'NatCash (Natcom)'
                                : (p.payment_method || 'Portefeuille Électronique');
                              const amount = Number(p.amount || 0);

                              return (
                                <tr key={p.id}>
                                  <td className="py-2 px-3 font-semibold text-slate-700 whitespace-nowrap">{dateStr}</td>
                                  <td className="py-2 px-3 font-mono font-bold text-blue-800 whitespace-nowrap">{refStr}</td>
                                  <td className="py-2 px-3 font-medium text-slate-600 whitespace-nowrap">{method}</td>
                                  <td className="py-2 px-3 text-right font-mono font-black text-blue-700 whitespace-nowrap">+{amount.toLocaleString()} HTG</td>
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
                              <td className="py-2 px-3 text-right font-mono font-black text-blue-800">+{totalWallet.toLocaleString()} HTG</td>
                              <td className="py-2 px-3 text-center text-slate-500 font-medium">Réserve disponible pour futurs frais</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                      <p className="text-[8.5px] italic text-slate-400 mt-1.5">
                        * Les dépôts portefeuille sont des provisions d'avance non imputées aux dettes scolaires. Ils restent utilisables à tout moment au guichet pour régler les scolarités ou campagnes.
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
                        <p className={`text-2xl font-black font-mono tracking-tight ${printPreview.totalDue - printPreview.paid > 0 ? 'text-slate-950' : 'text-emerald-700'}`}>
                          {(printPreview.totalDue - printPreview.paid).toLocaleString()}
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
                        RCP-{p.id.substring(0,8).toUpperCase()}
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
                      <span className="font-mono font-bold text-emerald-400">
                        {isUSD ? `$${paidAmount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD` : `${paidAmount.toLocaleString()} HTG`}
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
                            Transaction originale encaissée en devise étrangère (${paidAmount} USD). Le taux de change de 1 USD = {appliedRate} HTG a été irréversiblement scellé le jour du paiement. Contre-valeur garantie : {baseHTG.toLocaleString()} HTG.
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
                      <span className="font-mono font-black text-white">
                        {baseHTG.toLocaleString()} HTG
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">Mode de paiement :</span>
                      <span className="font-semibold text-slate-200">
                        {p.status === 'ANNULE' ? 'Annulé' : (p.payment_method || 'Cash')}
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
