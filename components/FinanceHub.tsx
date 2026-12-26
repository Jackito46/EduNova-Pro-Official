import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, isValidUuid } from '../supabase';
import { resolveEffectiveCampusId, shouldIncludeUntaggedCampusRows } from '../utils/campusScope';
import { 
  PlusCircle, 
  UserSearch, 
  ShieldCheck, 
  ArrowUpRight, 
  ArrowRight,
  TrendingUp,
  CalendarCheck,
  Target,
  ArrowDownRight,
  RefreshCcw,
  Package,
  Receipt,
  DollarSign,
  CreditCard,
  BookOpen,
  GraduationCap,
  ClipboardList,
  History,
  ShieldAlert,
  BarChart3,
  CheckCircle,
  AlertCircle,
  Rocket,
  SearchCheck,
  Calculator,
  X,
  Sliders,
  Radio,
  Building2,
  Activity,
  Landmark,
  Coins,
  CheckCircle2
} from 'lucide-react';
import { UserProfile, UserRole } from '../types';
import { toast } from 'sonner';
import { useSchool } from '../contexts/SchoolContext';
import { DailyCashClosureModal } from './DailyCashClosureModal';
import { ReevaluationModal, ReevaluatedStudentItem } from './ReevaluationModal';
import { GatewayWebhookSimulatorModal } from './GatewayWebhookSimulatorModal';
import { GatewayDiagnosticModal } from './GatewayDiagnosticModal';
import { ApiVaultService } from '../services/apiVaultService';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import {
  getAcademicYearScope,
  getStudentYearDiscount,
  isPayrollSlipInAcademicYear,
  sortAcademicYearsChronologically,
  OtherSessionNotice,
  CrossSessionTransactionItem,
  reassignRecentTransactionsToYear
} from '../utils/academicYearScope';
import { formatStudentName } from '../utils/formatters';
import { AcademicSessionPill } from './AcademicSessionPill';
import Modal from './Modal';

const FinanceHub: React.FC<{ user: UserProfile }> = ({ user }) => {
  const navigate = useNavigate();
  const { terminology, currentCampusId, campuses, school, activeAcademicYear, selectedAcademicYear, academicYears, selectedAcademicYearId, setSelectedAcademicYearId, isModuleEnabled } = useSchool();
  const isInventoryEnabled = isModuleEnabled('inventory');
  const targetContextYear = selectedAcademicYear || activeAcademicYear;
  const [localAcademicYears, setLocalAcademicYears] = useState<any[]>([]);
  const [otherSessionNotice, setOtherSessionNotice] = useState<OtherSessionNotice | null>(null);
  const [dismissedOtherNoticeKey, setDismissedOtherNoticeKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('edunova_dismissed_other_session_notice') || '';
    } catch {
      return '';
    }
  });
  const fetchSeqRef = useRef(0);
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedReassignKeys, setSelectedReassignKeys] = useState<string[]>([]);
  const [isReassigning, setIsReassigning] = useState(false);
  const [isClosureModalOpen, setIsClosureModalOpen] = useState(false);
  const [isWebhookSimulatorOpen, setIsWebhookSimulatorOpen] = useState(false);
  const [isGatewayDiagnosticOpen, setIsGatewayDiagnosticOpen] = useState(false);
  const [exchangeRate, setExchangeRate] = useState<number>(132.50);
  
  const [todayCollection, setTodayCollection] = useState(0);
  const [todayCollectionHTG, setTodayCollectionHTG] = useState(0);
  const [todayCollectionUSD, setTodayCollectionUSD] = useState(0);
  const [totalExpected, setTotalExpected] = useState(0);
  const [totalExpectedHTG, setTotalExpectedHTG] = useState(0);
  const [totalExpectedUSD, setTotalExpectedUSD] = useState(0);
  const [totalGrossExpected, setTotalGrossExpected] = useState(0);
  const [totalGrossExpectedHTG, setTotalGrossExpectedHTG] = useState(0);
  const [totalGrossExpectedUSD, setTotalGrossExpectedUSD] = useState(0);
  const [totalReductions, setTotalReductions] = useState(0);
  const [totalReductionsHTG, setTotalReductionsHTG] = useState(0);
  const [totalReductionsUSD, setTotalReductionsUSD] = useState(0);
  const [reevaluatedStudents, setReevaluatedStudents] = useState<ReevaluatedStudentItem[]>([]);
  const [isReevaluationModalOpen, setIsReevaluationModalOpen] = useState(false);
  const [isTargetReevaluated, setIsTargetReevaluated] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(`edunova_target_reevaluated_${user?.school_id || 'default'}`);
      return saved !== null ? saved === 'true' : true;
    } catch (e) {
      return true;
    }
  });

  const handleToggleTargetReevaluated = () => {
    setIsTargetReevaluated(prev => {
      const next = !prev;
      try {
        localStorage.setItem(`edunova_target_reevaluated_${user?.school_id || 'default'}`, String(next));
      } catch (e) {}
      if (next) {
        toast.info("Objectif réévalué actif : déduction des bourses et remises prise en compte.");
      } else {
        toast.info("Objectif brut théorique actif : assiette 100% sans déduction de bourses.");
      }
      return next;
    });
  };

  const handleConfirmReevaluation = () => {
    setIsTargetReevaluated(true);
    try {
      localStorage.setItem(`edunova_target_reevaluated_${user?.school_id || 'default'}`, 'true');
    } catch (e) {}
    toast.success("Objectif de recouvrement institutionnel validé avec succès !");
  };

  const [totalCollected, setTotalCollected] = useState(0);
  const [totalCollectedHTG, setTotalCollectedHTG] = useState(0);
  const [totalCollectedUSD, setTotalCollectedUSD] = useState(0);
  const [totalCollectedTuition, setTotalCollectedTuition] = useState(0);
  const [totalCollectedTuitionHTG, setTotalCollectedTuitionHTG] = useState(0);
  const [totalCollectedTuitionUSD, setTotalCollectedTuitionUSD] = useState(0);
  const [tuitionSubBreakdown, setTuitionSubBreakdown] = useState({ inscription: 0, scolarite: 0, campaigns: 0, divers: 0 });
  const [totalCollectedSupplies, setTotalCollectedSupplies] = useState(0);
  const [totalCollectedSuppliesHTG, setTotalCollectedSuppliesHTG] = useState(0);
  const [totalCollectedSuppliesUSD, setTotalCollectedSuppliesUSD] = useState(0);
  const [totalArrears, setTotalArrears] = useState(0);
  const [collectionRate, setCollectionRate] = useState(0);
  const [todayTransactions, setTodayTransactions] = useState(0);
  const [cashOnHandHTG, setCashOnHandHTG] = useState(0);
  const [cashOnHandUSD, setCashOnHandUSD] = useState(0);
  const [paymentMethodBreakdown, setPaymentMethodBreakdown] = useState<Record<string, number>>({});
  const [criticalDelays, setCriticalDelays] = useState(0);
  const [discountedStudents, setDiscountedStudents] = useState(0);
  const [pendingPayments, setPendingPayments] = useState(0);
  const [economatPenetration, setEconomatPenetration] = useState(0);
  
  // New state for detailed breakdown
  const [txBreakdown, setTxBreakdown] = useState({ academique: 0, inscription: 0, fournitures: 0, autres: 0 });
  const [recentTransactions, setRecentTransactions] = useState<any[]>([]);
  const [netBalance, setNetBalance] = useState({ 
    income: 0, incomeHTG: 0, incomeUSD: 0, 
    expenses: 0, expensesHTG: 0, expensesUSD: 0, 
    salaries: 0, salariesHTG: 0, salariesUSD: 0, 
    net: 0, netHTG: 0, netUSD: 0 
  });
  
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const financeCacheKey = `edunova_finance_cache_v3_${user?.school_id || 'default'}_${targetContextYear?.id || 'default'}_${currentCampusId || 'all'}`;

  // Hydratation instantanée du cache (< 5ms) strictement isolée par session académique
  useEffect(() => {
    setOtherSessionNotice(null);
    setSelectedReassignKeys([]);
    setIsReassignModalOpen(false);
    try {
      const cached = sessionStorage.getItem(financeCacheKey);
      if (cached) {
        const p = JSON.parse(cached);
        const matchesYear = !targetContextYear?.id || (p.activeYearId && p.activeYearId === targetContextYear.id);
        if (p && matchesYear && (Date.now() - (p.timestamp || 0) < 300000)) { // 5 minutes de validité
          if (p.todayCollection !== undefined) setTodayCollection(p.todayCollection);
          if (p.todayCollectionHTG !== undefined) setTodayCollectionHTG(p.todayCollectionHTG);
          if (p.todayCollectionUSD !== undefined) setTodayCollectionUSD(p.todayCollectionUSD);
          if (p.totalExpected !== undefined) setTotalExpected(p.totalExpected);
          if (p.totalExpectedHTG !== undefined) setTotalExpectedHTG(p.totalExpectedHTG);
          if (p.totalExpectedUSD !== undefined) setTotalExpectedUSD(p.totalExpectedUSD);
          if (p.totalGrossExpected !== undefined) setTotalGrossExpected(p.totalGrossExpected);
          if (p.totalGrossExpectedHTG !== undefined) setTotalGrossExpectedHTG(p.totalGrossExpectedHTG);
          if (p.totalGrossExpectedUSD !== undefined) setTotalGrossExpectedUSD(p.totalGrossExpectedUSD);
          if (p.totalReductions !== undefined) setTotalReductions(p.totalReductions);
          if (p.totalReductionsHTG !== undefined) setTotalReductionsHTG(p.totalReductionsHTG);
          if (p.totalReductionsUSD !== undefined) setTotalReductionsUSD(p.totalReductionsUSD);
          if (p.totalCollected !== undefined) setTotalCollected(p.totalCollected);
          if (p.totalCollectedHTG !== undefined) setTotalCollectedHTG(p.totalCollectedHTG);
          if (p.totalCollectedUSD !== undefined) setTotalCollectedUSD(p.totalCollectedUSD);
          if (p.totalCollectedTuition !== undefined) setTotalCollectedTuition(p.totalCollectedTuition);
          if (p.totalCollectedTuitionHTG !== undefined) setTotalCollectedTuitionHTG(p.totalCollectedTuitionHTG);
          if (p.totalCollectedTuitionUSD !== undefined) setTotalCollectedTuitionUSD(p.totalCollectedTuitionUSD);
          if (p.totalCollectedSupplies !== undefined) setTotalCollectedSupplies(p.totalCollectedSupplies);
          if (p.totalCollectedSuppliesHTG !== undefined) setTotalCollectedSuppliesHTG(p.totalCollectedSuppliesHTG);
          if (p.totalCollectedSuppliesUSD !== undefined) setTotalCollectedSuppliesUSD(p.totalCollectedSuppliesUSD);
          if (p.totalArrears !== undefined) setTotalArrears(p.totalArrears);
          if (p.collectionRate !== undefined) setCollectionRate(p.collectionRate);
          if (p.todayTransactions !== undefined) setTodayTransactions(p.todayTransactions);
          if (p.cashOnHandHTG !== undefined) setCashOnHandHTG(p.cashOnHandHTG);
          if (p.cashOnHandUSD !== undefined) setCashOnHandUSD(p.cashOnHandUSD);
          if (p.paymentMethodBreakdown) setPaymentMethodBreakdown(p.paymentMethodBreakdown);
          if (p.criticalDelays !== undefined) setCriticalDelays(p.criticalDelays);
          if (p.discountedStudents !== undefined) setDiscountedStudents(p.discountedStudents);
          if (p.pendingPayments !== undefined) setPendingPayments(p.pendingPayments);
          if (p.economatPenetration !== undefined) setEconomatPenetration(p.economatPenetration);
          if (p.txBreakdown) setTxBreakdown(p.txBreakdown);
          if (p.recentTransactions && Array.isArray(p.recentTransactions)) {
            setRecentTransactions(
              p.recentTransactions.map((tx: any) => ({
                ...tx,
                date: tx.date ? new Date(tx.date) : new Date(),
                icon: tx.color?.includes('indigo') ? GraduationCap : BookOpen
              }))
            );
          }
          if (p.netBalance) setNetBalance(p.netBalance);
          if (p.reevaluatedStudents) setReevaluatedStudents(p.reevaluatedStudents);
          if (p.exchangeRate) setExchangeRate(p.exchangeRate);
          if (p.otherSessionNotice !== undefined) setOtherSessionNotice(p.otherSessionNotice);
          setLoading(false);
        }
      }
    } catch (e) {}
  }, [financeCacheKey, targetContextYear?.id]);

  // Mobile Money Gateways status & visual badges
  const [simulatorOperator, setSimulatorOperator] = useState<'moncash' | 'natcash'>('moncash');
  const [gatewayStatus, setGatewayStatus] = useState<{
    moncash: { active: boolean; connected: boolean; mode: string; phone?: string; configured: boolean };
    natcash: { active: boolean; connected: boolean; mode: string; phone?: string; configured: boolean };
    unified: { active: boolean; receiver_phone?: string; mode: string; same_number: boolean };
    loading: boolean;
  }>({
    moncash: { active: false, connected: false, mode: 'sandbox', configured: false },
    natcash: { active: false, connected: false, mode: 'test', configured: false },
    unified: { active: false, mode: 'live', same_number: true },
    loading: true
  });

  const fetchGatewayStatus = useCallback(async () => {
    if (!user?.school_id) return;
    try {
      const data = await ApiVaultService.getCredentials(user.school_id);
      if (data && data.credentials) {
        const kobara = data.credentials.kobara || {};
        const moncash = data.credentials.moncash || {};
        const natcash = data.credentials.natcash || {};

        const isKobaraActive = Boolean(kobara.is_active !== false && (kobara.secret_key || kobara.receiver_phone));
        const receiverPhone = kobara.receiver_phone || '';
        const receiverPhoneMonCash = kobara.receiver_phone_moncash || receiverPhone;
        const receiverPhoneNatCash = kobara.receiver_phone_natcash || receiverPhone;

        const isMonCashActive = Boolean(moncash.is_active || (isKobaraActive && (receiverPhoneMonCash || kobara.is_active)));
        const isMonCashConnected = Boolean(
          (moncash.client_id && moncash.client_id.length > 3) || 
          (receiverPhoneMonCash && receiverPhoneMonCash.length >= 8) ||
          (isKobaraActive && kobara.secret_key)
        );

        const isNatCashActive = Boolean(natcash.is_active || (isKobaraActive && (receiverPhoneNatCash || kobara.is_active)));
        const isNatCashConnected = Boolean(
          (natcash.merchant_id && natcash.merchant_id.length > 3) || 
          (receiverPhoneNatCash && receiverPhoneNatCash.length >= 8) ||
          (isKobaraActive && kobara.secret_key)
        );

        setGatewayStatus({
          moncash: {
            active: isMonCashActive,
            connected: isMonCashConnected,
            mode: moncash.mode || kobara.mode || 'sandbox',
            phone: receiverPhoneMonCash || moncash.receiver_phone,
            configured: isMonCashConnected
          },
          natcash: {
            active: isNatCashActive,
            connected: isNatCashConnected,
            mode: natcash.mode || kobara.mode || 'test',
            phone: receiverPhoneNatCash || natcash.receiver_phone,
            configured: isNatCashConnected
          },
          unified: {
            active: isKobaraActive,
            receiver_phone: receiverPhone,
            mode: kobara.mode || 'live',
            same_number: kobara.same_receiver_number !== false
          },
          loading: false
        });
      }
    } catch (err) {
      console.warn('Erreur chargement statut passerelles:', err);
      setGatewayStatus(prev => ({ ...prev, loading: false }));
    }
  }, [user?.school_id]);

  const fetchFinanceData = useCallback(async (isSilent = false) => {
    if (!user?.school_id) return;
    const reqSeq = ++fetchSeqRef.current;
    const isMultiCampus = Boolean(campuses && campuses.length > 1);
    const activeCampusId = isMultiCampus ? resolveEffectiveCampusId(user, currentCampusId, campuses) : null;
    const includeUntaggedCampus = shouldIncludeUntaggedCampusRows(activeCampusId, campuses);
    try {
      if (!isSilent && !sessionStorage.getItem(financeCacheKey)) {
        setLoading(true);
      } else {
        setIsRefreshing(true);
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      // Lancement simultané de TOUTES les requêtes en parallèle (1 seul aller-retour réseau)
      let paymentsQuery = supabase
        .from('payments')
        .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
        .eq('school_id', user.school_id);
      if (activeCampusId && isValidUuid(activeCampusId)) {
        paymentsQuery = paymentsQuery.eq('campus_id', activeCampusId);
      }

      let suppliesQuery = supabase
        .from('school_supplies')
        .select('*, payments:supply_payments(amount, amount_htg_equivalent, currency, payment_date)')
        .eq('school_id', user.school_id);
      if (activeCampusId && isValidUuid(activeCampusId)) {
        suppliesQuery = suppliesQuery.eq('campus_id', activeCampusId);
      }
      
      let expensesQuery = supabase
        .from('expenses')
        .select('id, amount, amount_htg_equivalent, currency, academic_year_id, expense_date, created_at')
        .eq('school_id', user.school_id);
      if (activeCampusId && isValidUuid(activeCampusId)) {
        expensesQuery = includeUntaggedCampus
          ? expensesQuery.or(`campus_id.eq.${activeCampusId},campus_id.is.null`)
          : expensesQuery.eq('campus_id', activeCampusId);
      }

      let payrollQuery = supabase
        .from('payroll_slips')
        .select('id, net_salary, base_salary, status, payment_date, created_at, academic_year_id, staff:staff_id(id, campus_id), period:period_id(id, month, year, created_at)')
        .eq('school_id', user.school_id)
        .eq('status', 'PAID');

      let studentsQuery = supabase
        .from('students')
        .select('id, reference_number, first_name, last_name, gender, status, class_id, campus_id, discount_amount, discount_label, created_at')
        .eq('school_id', user.school_id);
      if (activeCampusId && isValidUuid(activeCampusId)) {
        studentsQuery = studentsQuery.eq('campus_id', activeCampusId);
      }

      const plansQuery = supabase.from('fee_plans').select('*').eq('school_id', user.school_id);
      const enrollmentsQuery = supabase.from('enrollments').select('student_id, academic_year_id, class_id, status, tuition_discount').eq('school_id', user.school_id);
      const classesQuery = supabase.from('classes').select('id, name').eq('school_id', user.school_id);
      const rateQuery = supabase.from('exchange_rates').select('*').eq('school_id', user.school_id).order('effective_date', { ascending: false }).limit(1);
      const activeYearQuery = supabase.from('academic_years').select('*').eq('school_id', user.school_id).order('created_at', { ascending: false });
      const schoolSettingsQuery = supabase.from('schools').select('global_settings').eq('id', user.school_id).maybeSingle();

      const [
        paymentsRes,
        suppliesRes,
        expensesRes,
        payrollRes,
        studentsRes,
        plansRes,
        enrollmentsRes,
        classesRes,
        rateRes,
        activeYearRes,
        schoolSettingsRes
      ] = await Promise.all([
        paymentsQuery,
        suppliesQuery,
        expensesQuery,
        payrollQuery,
        studentsQuery,
        plansQuery,
        enrollmentsQuery,
        classesQuery,
        rateQuery,
        activeYearQuery,
        schoolSettingsQuery
      ]);

      let payrollRows: any[] | null = payrollRes.data;
      if (payrollRes.error && (payrollRes.error.code === '42703' || payrollRes.error.message?.includes('academic_year_id'))) {
        const fallbackPayrollRes = await supabase
          .from('payroll_slips')
          .select('id, net_salary, base_salary, status, payment_date, created_at, staff:staff_id(id, campus_id), period:period_id(id, month, year, created_at)')
          .eq('school_id', user.school_id)
          .eq('status', 'PAID');
        payrollRows = fallbackPayrollRes.data;
      }

      if (reqSeq !== fetchSeqRef.current) return;
      const allYears = activeYearRes.data || [];
      setLocalAcademicYears(allYears);
      const activeYear = (targetContextYear && allYears.find((y: any) => y.id === targetContextYear.id)) ||
                         targetContextYear ||
                         allYears.find((y: any) => y.is_active || y.status === 'ACTIVE') || 
                         allYears[0];
      const yearScope = getAcademicYearScope(allYears, activeYear);

      let paymentsRaw = paymentsRes.data || [];
      if (paymentsRes.error) {
        console.warn('FinanceHub payments fallback query:', paymentsRes.error);
        let fbPayQuery = supabase.from('payments').select('*').eq('school_id', user.school_id);
        if (activeCampusId && isValidUuid(activeCampusId)) {
          fbPayQuery = fbPayQuery.eq('campus_id', activeCampusId);
        }
        const fbPay = await fbPayQuery;
        paymentsRaw = fbPay.data || [];
      }
      const payments = activeYear
        ? paymentsRaw.filter((p: any) => {
            const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
            const effYr = pCamp?.academic_year_id || p.academic_year_id || null;
            return effYr === activeYear.id || (yearScope.allowUntaggedLegacy && !effYr);
          })
        : paymentsRaw;

      const suppliesRaw = suppliesRes.data || [];
      const supplies = activeYear
        ? suppliesRaw.filter((s: any) =>
            s.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !s.academic_year_id)
          )
        : suppliesRaw;

      const expensesRaw = expensesRes.data || [];
      const expensesData = activeYear
        ? expensesRaw.filter((e: any) =>
            e.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !e.academic_year_id)
          )
        : expensesRaw;

      const salaryRaw = payrollRows || [];
      const hasAnyTaggedSlips = salaryRaw.some((s: any) => {
        const periodObj = Array.isArray(s.period) ? s.period[0] : s.period;
        return Boolean(s.academic_year_id || periodObj?.academic_year_id);
      });
      const resolvedGlobalSettings = schoolSettingsRes?.data?.global_settings || (school as any)?.global_settings;
      const salaryData = activeYear
        ? salaryRaw.filter((s: any) =>
            isPayrollSlipInAcademicYear(s, activeYear, yearScope, user.school_id, {
              schoolGlobalSettings: resolvedGlobalSettings,
              hasAnyTaggedSlips
            })
          )
        : salaryRaw;

      const students = studentsRes.data || [];
      const plans = plansRes.data || [];
      const enrollments = enrollmentsRes.data || [];
      const classesData = classesRes.data || [];
      const rateData = rateRes.data || [];
      const currentFxRate = rateData?.[0]?.rate_usd_to_htg || rateData?.[0]?.rate || 132.50;
      const todayLocalStr = new Date(Date.now() - today.getTimezoneOffset() * 60000).toISOString().split('T')[0];

      let computedOtherSessionNotice: OtherSessionNotice | null = null;

      if (activeYear && allYears.length > 1) {
        const recentWindowMs = Date.now() - 14 * 24 * 60 * 60 * 1000;
        const otherPayments = paymentsRaw.filter((p: any) => {
          if (!isPaymentCompleted(p) || isWalletDeposit(p)) return false;
          const inActive = p.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id);
          if (inActive) return false;
          const ts = new Date(p.created_at).getTime();
          return !isNaN(ts) && ts >= recentWindowMs;
        });
        const otherSupplies = suppliesRaw.filter((s: any) => {
          if (s.status === 'ANNULE' || s.payment_method?.includes('EN ATTENTE') || s.payment_method?.includes('REJETÉ') || s.moncash_status === 'PENDING') return false;
          const inActive = s.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !s.academic_year_id);
          if (inActive) return false;
          const ts = new Date(s.created_at).getTime();
          return !isNaN(ts) && ts >= recentWindowMs;
        });

        const uniqueOtherSupplyCount = new Set(otherSupplies.map((s: any) => s.transaction_id || s.id)).size;
        const totalOtherCount = otherPayments.length + uniqueOtherSupplyCount;

        if (totalOtherCount > 0) {
          const studentsById = new Map<string, any>(students.map((st: any) => [st.id, st]));
          const yearsLabelById = new Map<string, string>(
            allYears.map((y: any) => [y.id, y.label || y.name || 'Session précédente'])
          );
          const transactions: CrossSessionTransactionItem[] = [];
          const byYear: Record<string, { count: number; totalHTG: number; latestTs: number }> = {};

          otherPayments.forEach((p: any) => {
            const pCampObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
            const yId = pCampObj?.academic_year_id || p.academic_year_id || yearScope.earliestYearId || '';
            if (!yId || yId === activeYear.id) return;
            if (!byYear[yId]) byYear[yId] = { count: 0, totalHTG: 0, latestTs: 0 };
            const amtHtg = Number(
              p.amount_htg_equivalent ||
              (p.currency === 'USD' ? Number(p.amount || 0) * currentFxRate : Number(p.amount || 0))
            );
            byYear[yId].count += 1;
            byYear[yId].totalHTG += amtHtg;
            byYear[yId].latestTs = Math.max(byYear[yId].latestTs, new Date(p.created_at).getTime() || 0);

            const st = p.student_id ? studentsById.get(p.student_id) : null;
            const campaignObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
            const feeLabel = campaignObj?.name
              ? `Campagne : ${campaignObj.name}`
              : (p.fee_type || p.nature || terminology.tuition);

            transactions.push({
              id: p.id,
              student_id: p.student_id || null,
              studentName: st ? formatStudentName(st.last_name, st.first_name).fullName : 'Élève',
              amountHTG: amtHtg,
              originalAmount: Number(p.amount || 0),
              currency: p.currency || 'HTG',
              created_at: p.created_at,
              sourceYearId: yId,
              sourceYearLabel: yearsLabelById.get(yId) || 'Session précédente',
              feeLabel,
              isSupply: false
            });
          });

          otherSupplies.forEach((s: any) => {
            const yId = s.academic_year_id || yearScope.earliestYearId || '';
            if (!yId || yId === activeYear.id) return;
            if (!byYear[yId]) byYear[yId] = { count: 0, totalHTG: 0, latestTs: 0 };
            byYear[yId].count += 1;
            const paidHtg = s.payments && s.payments.length > 0
              ? s.payments.reduce((acc: number, sp: any) => acc + Number(sp.amount_htg_equivalent || sp.amount || 0), 0)
              : Number(s.amount_htg_equivalent || (s.currency === 'USD' ? Number(s.total_amount || 0) * currentFxRate : Number(s.total_amount || 0)));
            byYear[yId].totalHTG += paidHtg;
            byYear[yId].latestTs = Math.max(byYear[yId].latestTs, new Date(s.created_at).getTime() || 0);

            const st = s.student_id ? studentsById.get(s.student_id) : null;
            transactions.push({
              id: s.id,
              student_id: s.student_id || null,
              studentName: st ? formatStudentName(st.last_name, st.first_name).fullName : 'Élève',
              amountHTG: paidHtg,
              originalAmount: Number(s.total_amount || paidHtg),
              currency: s.currency || 'HTG',
              created_at: s.created_at,
              sourceYearId: yId,
              sourceYearLabel: yearsLabelById.get(yId) || 'Session précédente',
              feeLabel: 'Fournitures',
              isSupply: true
            });
          });

          transactions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

          const sortedOtherYears = Object.entries(byYear).sort((a, b) => b[1].latestTs - a[1].latestTs);
          if (sortedOtherYears.length > 0) {
            const [topYearId] = sortedOtherYears[0];
            const topYearObj = allYears.find((y: any) => y.id === topYearId);
            const grandTotalHTG = transactions.reduce((sum, t) => sum + t.amountHTG, 0);
            const srcStatus = String(topYearObj?.status || '').toUpperCase();
            const srcStart = String(topYearObj?.label || topYearObj?.name || '').match(/(\d{4})/);
            const curStart = String(activeYear.label || activeYear.name || '').match(/(\d{4})/);
            const isPastArrearsSettlement =
              srcStatus === 'PAST' ||
              (srcStatus !== 'FUTURE' && Boolean(srcStart && curStart && parseInt(srcStart[1], 10) < parseInt(curStart[1], 10)));
            computedOtherSessionNotice = {
              count: totalOtherCount,
              totalHTG: grandTotalHTG,
              primaryYearId: topYearId,
              primaryYearLabel: topYearObj?.label || topYearObj?.name || 'session précédente',
              primaryYearStatus: topYearObj?.status || null,
              isPastArrearsSettlement,
              currentYearId: activeYear.id,
              currentYearLabel: activeYear.label || activeYear.name || 'session active',
              transactions
            };
          }
        }
      }
      if (reqSeq !== fetchSeqRef.current) return;
      setOtherSessionNotice(computedOtherSessionNotice);
        
      let allRecentTx: any[] = [];
      let breakdown = { academique: 0, inscription: 0, fournitures: 0, autres: 0 };
      let todayTotal = 0;
      let todayTotalHTG = 0;
      let todayTotalUSD = 0;
      let todayCount = 0;
      let methodBreakdown: Record<string, number> = {};
      let tuitionTotal = 0;
      let tuitionTotalHTG = 0;
      let tuitionTotalUSD = 0;
      let suppliesTotal = 0;
      let suppliesTotalHTG = 0;
      let suppliesTotalUSD = 0;
      let cashTotalHTG = 0;
      let cashTotalUSD = 0;
        
      if (payments) {
        const validPayments = payments.filter(p => 
          isPaymentCompleted(p) &&
          !isWalletDeposit(p)
        );
        
        const todayValidPayments = validPayments.filter(p => {
          const pDate = new Date(p.created_at);
          pDate.setHours(0,0,0,0);
          return pDate.getTime() === today.getTime();
        });

        tuitionTotal = validPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
        tuitionTotalHTG = validPayments.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        tuitionTotalUSD = validPayments.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        
        cashTotalHTG += todayValidPayments.filter(p => (!p.currency || p.currency === 'HTG') && (p.payment_method === 'Cash' || !p.payment_method)).reduce((acc, p) => acc + Number(p.amount || 0), 0);
        cashTotalUSD += todayValidPayments.filter(p => p.currency === 'USD' && (p.payment_method === 'Cash' || !p.payment_method)).reduce((acc, p) => acc + Number(p.amount || 0), 0);
        
        let subInsc = 0;
        let subScol = 0;
        let subCamp = 0;
        let subDiv = 0;
        validPayments.forEach(p => {
          const amtEq = Number(p.amount_htg_equivalent) || (p.currency === 'USD' ? Number(p.amount || 0) * currentFxRate : Number(p.amount || 0));
          const campObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
          const ftUpper = String(p.fee_type || '').toUpperCase();
          const natLower = String(p.nature || p.type || '').toLowerCase();
          const isCamp = Boolean(p.ad_hoc_campaign_id || campObj?.name || ftUpper === 'AD_HOC' || ftUpper === 'CAMPAGNE' || ftUpper === 'CAMPAIGN' || natLower.includes('campagne'));
          const isInsc = !isCamp && (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === 'Inscription' || natLower.includes('inscription') || p.nature === "Frais d'inscription");
          const isDiv = !isCamp && (p.fee_type === 'DIVERS' || p.nature === 'DIVERS' || p.nature === 'Divers' || natLower.includes('divers') || p.nature === 'Frais Divers' || p.nature === 'Fournitures');
          if (isCamp) subCamp += amtEq;
          else if (isInsc) subInsc += amtEq;
          else if (isDiv) subDiv += amtEq;
          else subScol += amtEq;
        });

        setTotalCollectedTuition(tuitionTotal);
        setTotalCollectedTuitionHTG(tuitionTotalHTG);
        setTotalCollectedTuitionUSD(tuitionTotalUSD);
        setTuitionSubBreakdown({ inscription: subInsc, scolarite: subScol, campaigns: subCamp, divers: subDiv });
        
        todayTotal += todayValidPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
        todayTotalHTG += todayValidPayments.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        todayTotalUSD += todayValidPayments.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        todayCount += todayValidPayments.length;
        
        // Categorize today's payments
        todayValidPayments.forEach(p => {
          const method = p.payment_method || 'Cash';
          const displayMethod = p.currency === 'USD' ? `${method} ($)` : method;
          const amount = Number(p.amount_htg_equivalent || p.amount || 0);
          methodBreakdown[displayMethod] = (methodBreakdown[displayMethod] || 0) + amount;

          if (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE'))) breakdown.academique++;
          else if (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") breakdown.inscription++;
          else breakdown.autres++;

          let paymentTypeStr = 'Frais Divers';
          const campaignObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
          if (campaignObj?.name) paymentTypeStr = `Campagne : ${campaignObj.name}`;
          else if (p.ad_hoc_campaign_id) paymentTypeStr = 'Frais de Campagne';
          else if (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE'))) paymentTypeStr = terminology.tuition;
          else if (p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") paymentTypeStr = 'Inscription';
          
          allRecentTx.push({
            id: p.id,
            date: new Date(p.created_at),
            type: paymentTypeStr,
            amount: Number(p.amount_htg_equivalent || p.amount || 0),
            currencyAmount: Number(p.amount || 0),
            currency: p.currency || 'HTG',
            method: p.payment_method || 'Cash',
            icon: GraduationCap,
            color: 'text-indigo-600',
            bg: 'bg-indigo-50'
          });
        });
        
        const pending = payments.filter(p => (p.payment_method?.includes('EN ATTENTE') || p.status === 'EN_ATTENTE' || p.moncash_status === 'PENDING') && p.status !== 'ANNULE').length;
        setPendingPayments(pending);
      }

      if (supplies) {
        const validSupplies = supplies.filter(s => 
          s.status !== 'ANNULE' && 
          !s.payment_method?.includes('EN ATTENTE') &&
          !s.payment_method?.includes('REJETÉ') &&
          s.moncash_status !== 'PENDING'
        );

        suppliesTotal = validSupplies.reduce((sum, s) => {
          const paid = s.payments && s.payments.length > 0
            ? s.payments.reduce((acc: number, p: any) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0)
            : Number(s.amount_htg_equivalent || (s.currency === 'USD' ? Number(s.total_amount || 0) * currentFxRate : Number(s.total_amount || 0)));
          return sum + paid;
        }, 0);
        suppliesTotalHTG = validSupplies.reduce((sum, s) => {
          const paidHTG = s.payments && s.payments.length > 0
            ? s.payments.filter((p: any) => !p.currency || p.currency === 'HTG').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
            : (!s.currency || s.currency === 'HTG' ? Number(s.total_amount || 0) : 0);
          return sum + paidHTG;
        }, 0);
        suppliesTotalUSD = validSupplies.reduce((sum, s) => {
          const paidUSD = s.payments && s.payments.length > 0
            ? s.payments.filter((p: any) => p.currency === 'USD').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
            : (s.currency === 'USD' ? Number(s.total_amount || 0) : 0);
          return sum + paidUSD;
        }, 0);
        
        setTotalCollectedSupplies(suppliesTotal);
        setTotalCollectedSuppliesHTG(suppliesTotalHTG);
        setTotalCollectedSuppliesUSD(suppliesTotalUSD);

        const todaySupplies = validSupplies.filter(s => {
          const sDate = new Date(s.created_at);
          sDate.setHours(0,0,0,0);
          return sDate.getTime() === today.getTime();
        });

        cashTotalHTG += todaySupplies.reduce((sum, s) => {
          const isCash = s.payment_method === 'Cash' || !s.payment_method;
          if (!isCash) return sum;
          const cashAmt = s.payments && s.payments.length > 0
            ? s.payments.filter((p: any) => !p.currency || p.currency === 'HTG').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
            : (!s.currency || s.currency === 'HTG' ? Number(s.total_amount || 0) : 0);
          return sum + cashAmt;
        }, 0);
        cashTotalUSD += todaySupplies.reduce((sum, s) => {
          const isCash = s.payment_method === 'Cash' || !s.payment_method;
          if (!isCash) return sum;
          const cashAmt = s.payments && s.payments.length > 0
            ? s.payments.filter((p: any) => p.currency === 'USD').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
            : (s.currency === 'USD' ? Number(s.total_amount || 0) : 0);
          return sum + cashAmt;
        }, 0);

        todayTotal += todaySupplies.reduce((acc, s) => acc + Number(s.amount_htg_equivalent || (s.currency === 'USD' ? Number(s.total_amount || 0) * currentFxRate : Number(s.total_amount || 0))), 0);
        todayTotalHTG += todaySupplies.reduce((sum, s) => {
          return sum + (s.payments && s.payments.length > 0 ? s.payments.filter((p: any) => p.payment_date === todayLocalStr && (!p.currency || p.currency === 'HTG')).reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0) : (!s.currency || s.currency === 'HTG' ? Number(s.total_amount || 0) : 0));
        }, 0);
        todayTotalUSD += todaySupplies.reduce((sum, s) => {
          return sum + (s.payments && s.payments.length > 0 ? s.payments.filter((p: any) => p.payment_date === todayLocalStr && p.currency === 'USD').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0) : (s.currency === 'USD' ? Number(s.total_amount || 0) : 0));
        }, 0);
        const uniqueSupplyTransactionsToday = new Set(todaySupplies.map(s => s.transaction_id || s.id));
        todayCount += uniqueSupplyTransactionsToday.size;
        breakdown.fournitures += uniqueSupplyTransactionsToday.size;
        
        todaySupplies.forEach(s => {
          const method = s.payment_method || 'Cash';
          const displayMethod = s.currency === 'USD' ? `${method} ($)` : method;
          const amount = Number(s.amount_htg_equivalent || s.total_amount || 0);
          methodBreakdown[displayMethod] = (methodBreakdown[displayMethod] || 0) + amount;

          allRecentTx.push({
            id: s.id,
            date: new Date(s.created_at),
            type: 'Fournitures',
            amount: Number(s.amount_htg_equivalent || s.total_amount || 0),
            currencyAmount: Number(s.total_amount || 0),
            currency: s.currency || 'HTG',
            method: s.payment_method || 'Cash',
            icon: BookOpen,
            color: 'text-amber-600',
            bg: 'bg-amber-50'
          });
        });
      }
      
      setTodayCollection(todayTotal);
      setTodayCollectionHTG(todayTotalHTG);
      setTodayCollectionUSD(todayTotalUSD);
      setTodayTransactions(todayCount);
      setCashOnHandHTG(cashTotalHTG);
      setCashOnHandUSD(cashTotalUSD);
      setTotalCollected(tuitionTotal + suppliesTotal);
      setTotalCollectedHTG(tuitionTotalHTG + suppliesTotalHTG);
      setTotalCollectedUSD(tuitionTotalUSD + suppliesTotalUSD);
      setPaymentMethodBreakdown(methodBreakdown);
      // Calcul du Bilan Net (Uniquement ce qui est réellement encaissé hors recharges portefeuille)
      const tuitionIncome = payments?.filter(p => 
        isPaymentCompleted(p) &&
        !isWalletDeposit(p)
      ).reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0) || 0;
      
      const tuitionIncomeHTG = payments?.filter(p => 
        isPaymentCompleted(p) &&
        !isWalletDeposit(p) &&
        (!p.currency || p.currency === 'HTG')
      ).reduce((acc, p) => acc + Number(p.amount || 0), 0) || 0;

      const tuitionIncomeUSD = payments?.filter(p => 
        isPaymentCompleted(p) &&
        !isWalletDeposit(p) &&
        p.currency === 'USD'
      ).reduce((acc, p) => acc + Number(p.amount || 0), 0) || 0;
      
      const suppliesIncome = supplies?.filter(s => 
        s.status !== 'ANNULE' && 
        !s.payment_method?.includes('EN ATTENTE') && 
        !s.payment_method?.includes('REJETÉ') &&
        s.moncash_status !== 'PENDING'
      ).reduce((sum, s) => {
        const paid = s.payments && s.payments.length > 0
          ? s.payments.reduce((acc: number, p: any) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0)
          : Number(s.amount_htg_equivalent || (s.currency === 'USD' ? Number(s.total_amount || 0) * currentFxRate : Number(s.total_amount || 0)));
        return sum + paid;
      }, 0) || 0;

      const suppliesIncomeHTG = supplies?.filter(s => 
        s.status !== 'ANNULE' && 
        !s.payment_method?.includes('EN ATTENTE') && 
        !s.payment_method?.includes('REJETÉ') &&
        s.moncash_status !== 'PENDING'
      ).reduce((sum, s) => {
        const paid = s.payments && s.payments.length > 0
          ? s.payments.filter((p: any) => !p.currency || p.currency === 'HTG').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
          : (!s.currency || s.currency === 'HTG' ? Number(s.total_amount || 0) : 0);
        return sum + paid;
      }, 0) || 0;

      const suppliesIncomeUSD = supplies?.filter(s => 
        s.status !== 'ANNULE' && 
        !s.payment_method?.includes('EN ATTENTE') && 
        !s.payment_method?.includes('REJETÉ') &&
        s.moncash_status !== 'PENDING'
      ).reduce((sum, s) => {
        const paid = s.payments && s.payments.length > 0
          ? s.payments.filter((p: any) => p.currency === 'USD').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0)
          : (s.currency === 'USD' ? Number(s.total_amount || 0) : 0);
        return sum + paid;
      }, 0) || 0;

      const totalIncome = tuitionIncome + suppliesIncome;
      const totalIncomeHTG = tuitionIncomeHTG + suppliesIncomeHTG;
      const totalIncomeUSD = tuitionIncomeUSD + suppliesIncomeUSD;

      const totalExpenses = expensesData?.reduce((sum, e) => sum + Number(e.amount_htg_equivalent || e.amount || 0), 0) || 0;
      const totalExpensesHTG = expensesData?.filter(e => !e.currency || e.currency === 'HTG').reduce((sum, e) => sum + Number(e.amount || 0), 0) || 0;
      const totalExpensesUSD = expensesData?.filter(e => e.currency === 'USD').reduce((sum, e) => sum + Number(e.amount || 0), 0) || 0;

      const filteredSalaries = activeCampusId && isValidUuid(activeCampusId)
        ? salaryData.filter((s: any) => s.staff?.campus_id === activeCampusId || (includeUntaggedCampus && !s.staff?.campus_id))
        : salaryData;
      const totalSalaries = filteredSalaries.reduce((sum: number, s: any) => sum + Number(s.net_salary || s.base_salary || 0), 0);
      const totalSalariesHTG = totalSalaries;
      const totalSalariesUSD = 0;

      setNetBalance({
        income: totalIncome,
        incomeHTG: totalIncomeHTG,
        incomeUSD: totalIncomeUSD,
        expenses: totalExpenses,
        expensesHTG: totalExpensesHTG,
        expensesUSD: totalExpensesUSD,
        salaries: totalSalaries,
        salariesHTG: totalSalariesHTG,
        salariesUSD: totalSalariesUSD,
        net: totalIncome - totalExpenses - totalSalaries,
        netHTG: totalIncomeHTG - totalExpensesHTG - totalSalariesHTG,
        netUSD: totalIncomeUSD - totalExpensesUSD - totalSalariesUSD
      });

      setTxBreakdown(breakdown);
      
      // Sort recent transactions by date descending and take top 5
      allRecentTx.sort((a, b) => {
        const timeA = a.date instanceof Date ? a.date.getTime() : new Date(a.date).getTime();
        const timeB = b.date instanceof Date ? b.date.getTime() : new Date(b.date).getTime();
        return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
      });
      setRecentTransactions(allRecentTx.slice(0, 5));

      // 3. Calcul du taux de change & classes (déjà récupérés en parallèle)
      const currentExchangeRate = rateData?.[0]?.rate_usd_to_htg || rateData?.[0]?.rate || 132.50;
      setExchangeRate(currentExchangeRate);

      const classesMap = new Map<string, string>();
      classesData?.forEach(c => classesMap.set(c.id, c.name));

      if (students && plans) {
        const plansMap = new Map();
        // Filter plans strictly for the target year and prioritize explicit year plans over untagged legacy ones
        const finalPlans = plans
          .filter((p: any) =>
            p.academic_year_id === activeYear?.id || (yearScope.allowUntaggedLegacy && !p.academic_year_id)
          )
          .sort((a: any, b: any) => {
            const aExact = a.academic_year_id === activeYear?.id ? 1 : 0;
            const bExact = b.academic_year_id === activeYear?.id ? 1 : 0;
            return aExact - bExact;
          });
        finalPlans.forEach((p: any) => plansMap.set(p.class_id, p));

        const chronologicalYears = sortAcademicYearsChronologically(allYears || []);
        const activeYearChronoIdx = activeYear ? chronologicalYears.findIndex((y: any) => y.id === activeYear.id) : -1;
        const priorYearIds = new Set<string>(
          (activeYearChronoIdx > 0 ? chronologicalYears.slice(0, activeYearChronoIdx) : [])
            .map((y: any) => y.id)
            .filter(Boolean)
        );
        const futureYearId = allYears?.find((y: any) => y.status === 'FUTURE' && y.id !== activeYear?.id)?.id;
        const cancelledEnrollmentStatuses = new Set(['ANNULE', 'ANNULÉ', 'CANCELLED']);

        // Group enrollments by student to identify returning students and active class
        const studentEnrollments = new Map<string, string[]>();
        const studentActiveClassMap = new Map<string, string>();
        const studentActiveEnrollmentMap = new Map<string, any>();
        enrollments?.forEach(e => {
          const list = studentEnrollments.get(e.student_id) || [];
          list.push(e.academic_year_id);
          studentEnrollments.set(e.student_id, list);
          if (e.academic_year_id === activeYear?.id) {
            if (e.class_id) studentActiveClassMap.set(e.student_id, e.class_id);
            studentActiveEnrollmentMap.set(e.student_id, e);
          }
        });
        const schoolGlobalSettingsForDiscounts =
          (schoolSettingsRes?.data as any)?.global_settings || (school as any)?.global_settings;
        
        let expected = 0;
        let expectedHTG = 0;
        let expectedUSD = 0;
        let grossExpected = 0;
        let grossExpectedHTG = 0;
        let grossExpectedUSD = 0;
        let reductions = 0;
        let reductionsHTG = 0;
        let reductionsUSD = 0;
        let discountedCount = 0;
        let criticalCount = 0;
        let reevaluatedList: any[] = [];
        
        // Filter students strictly to target academic year (no cross-year fallback when school has multiple years or enrollments)
        const hasAnyEnrollments = (enrollments?.length || 0) > 0;
        const useStrictEnrollments = !yearScope.isInitialOrSoleYear || hasAnyEnrollments;
        const activeStudentIds = new Set(
          enrollments
            ?.filter(e => e.academic_year_id === activeYear?.id && !cancelledEnrollmentStatuses.has(String(e.status || '').toUpperCase()))
            .map(e => e.student_id)
        );
        const activeStudents = useStrictEnrollments
          ? students.filter(s => activeStudentIds.has(s.id))
          : students.filter(s => s.status === 'Actif' || s.status === 'ACTIVE' || !s.status);

        activeStudents.forEach(s => {
          const activeClassId = studentActiveClassMap.get(s.id) || s.class_id;
          const activeEnrollment = studentActiveEnrollmentMap.get(s.id) || null;
          const resolvedDiscount = getStudentYearDiscount({
            student: s,
            enrollment: activeEnrollment,
            yearScope,
            targetYearId: activeYear?.id || null,
            schoolGlobalSettings: schoolGlobalSettingsForDiscounts,
          });
          const plan = plansMap.get(activeClassId) || plansMap.get(s.class_id);
          const studentClassName = classesMap.get(activeClassId) || classesMap.get(s.class_id) || classesMap.get(plan?.class_id) || plan?.class_name || 'Non spécifiée';
          
          let studentExpected = 0;
          if (plan) {
            const enrolls = studentEnrollments.get(s.id) || [];
            // A student is returning if they have enrollments in strictly earlier years (excluding future pre-enrollments)
            const isReturning = priorYearIds.size > 0
              ? enrolls.some(yearId => priorYearIds.has(yearId))
              : enrolls.some(yearId => yearId !== activeYear?.id && yearId !== futureYearId);
            
            const inscriptionHTG = isReturning ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0);
            const inscriptionUSD_raw = isReturning ? Number(plan.reenrollment_fee_usd || 0) : Number(plan.inscription_fee_usd || 0);
            const inscriptionUSD = inscriptionUSD_raw * currentExchangeRate;
            
            const tuitionHTG = Number(plan.tuition_fee || 0);
            const tuitionUSD_raw = Number(plan.tuition_fee_usd || 0);
            const tuitionUSD = tuitionUSD_raw * currentExchangeRate;
            
            const baseAmount = inscriptionHTG + inscriptionUSD + tuitionHTG + tuitionUSD;
            const baseHTG = inscriptionHTG + tuitionHTG;
            const baseUSD_raw = inscriptionUSD_raw + tuitionUSD_raw;
            
            const miscHTG = plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
            const miscUSD_raw = plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;
            const miscUSD = miscUSD_raw * currentExchangeRate;
            const miscAmount = miscHTG + miscUSD;
            
            const studentGross = baseAmount + miscAmount;
            const studentGrossHTG = baseHTG + miscHTG;
            const studentGrossUSD_raw = baseUSD_raw + miscUSD_raw;
            
            const studentDiscount = resolvedDiscount.amount;
            const discountLabel = (resolvedDiscount.label || '').toLowerCase();

            let sReductHTG = 0;
            let sReductUSD = 0;

            if (studentDiscount > 0) {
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

              // Détection d'une couverture intégrale : libellé explicite, 100%, ou montant couvrant scolarité + frais annexes
              const isCompleteScholarship = isExplicitComplete || 
                pct === 100 || 
                (studentGross > 0 && Math.abs(studentDiscount - (tuitionHTG + tuitionUSD + miscAmount)) <= (15 * (currentExchangeRate || 1))) ||
                (studentGrossHTG > 0 && studentGrossUSD_raw === 0 && studentDiscount >= (tuitionHTG + miscHTG));

              // Règle d'or Économat : L'inscription/réinscription est obligatoire pour valider l'admission
              // La bourse s'applique sur la scolarité et les frais annexes, jamais sur l'inscription
              const eligibleHTG = isCompleteScholarship ? (tuitionHTG + miscHTG) : tuitionHTG;
              const eligibleUSD_raw = isCompleteScholarship ? (tuitionUSD_raw + miscUSD_raw) : tuitionUSD_raw;

              if (isCompleteScholarship) {
                // Prise en charge intégrale de la scolarité et des frais annexes dans leurs devises respectives
                sReductHTG = eligibleHTG;
                sReductUSD = eligibleUSD_raw;
              } else if (pct !== null && pct > 0) {
                const ratio = Math.min(100, Math.max(0, pct)) / 100;
                sReductHTG = eligibleHTG * ratio;
                sReductUSD = eligibleUSD_raw * ratio;
              } else {
                // Allocation forfaitaire en Gourdes : imputée sur l'assiette éligible (hors inscription)
                sReductHTG = Math.min(eligibleHTG, studentDiscount);
                const overflowHTG = Math.max(0, studentDiscount - sReductHTG);
                // Le reliquat de réduction en HTG s'impute sur la part USD éligible au taux de change
                if (overflowHTG > 0 && currentExchangeRate > 0 && eligibleUSD_raw > 0) {
                  sReductUSD = Math.min(eligibleUSD_raw, overflowHTG / currentExchangeRate);
                }
              }

              // Sécurité de cohérence avec l'allocation enregistrée en base pour les cas 100% HTG
              if (studentGrossUSD_raw === 0 && studentDiscount > 0 && sReductHTG < studentDiscount && studentDiscount <= eligibleHTG) {
                sReductHTG = studentDiscount;
              }

              // Paiements effectués par cet élève
              const studentPaymentsList = payments?.filter(p => 
                p.student_id === s.id && 
                !p.payment_method?.includes('EN ATTENTE') && 
                !p.payment_method?.includes('REJETÉ') &&
                p.status !== 'ANNULE'
              ) || [];
              const studentPaidHTG = studentPaymentsList.filter((p: any) => !p.currency || p.currency === 'HTG').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
              const studentPaidUSD = studentPaymentsList.filter((p: any) => p.currency === 'USD').reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
              const studentPaidTotalEqHTG = studentPaymentsList.reduce((acc: number, p: any) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
              const inscriptionRequiredEqHTG = inscriptionHTG + (inscriptionUSD_raw * currentExchangeRate);
              const isInscriptionPaid = inscriptionRequiredEqHTG === 0 || studentPaidTotalEqHTG >= inscriptionRequiredEqHTG;

              reevaluatedList.push({
                studentId: s.id,
                matricule: s.reference_number || (s as any).matricule || (s as any).nisu || s.id?.slice(0, 8),
                firstName: s.first_name,
                lastName: s.last_name,
                gender: s.gender,
                regime: (s as any).regime || (s as any).boarding_type || null,
                className: studentClassName,
                discountLabel: resolvedDiscount.label || 'Bourse / Réduction',
                discountAmountHTG: studentDiscount,
                inscriptionHTG,
                inscriptionUSD: inscriptionUSD_raw,
                isReturning,
                tuitionHTG,
                tuitionUSD: tuitionUSD_raw,
                miscHTG,
                miscUSD: miscUSD_raw,
                grossHTG: studentGrossHTG,
                grossUSD: studentGrossUSD_raw,
                reductionHTG: sReductHTG,
                reductionUSD: sReductUSD,
                netHTG: Math.max(0, studentGrossHTG - sReductHTG),
                netUSD: Math.max(0, studentGrossUSD_raw - sReductUSD),
                paidHTG: studentPaidHTG,
                paidUSD: studentPaidUSD,
                isInscriptionPaid,
                isCompleteScholarship: isCompleteScholarship || (sReductHTG >= (tuitionHTG + miscHTG) && sReductUSD >= (tuitionUSD_raw + miscUSD_raw))
              });
            }

            const sReductTotalHTG = sReductHTG + (sReductUSD * currentExchangeRate);
            let finalHTG = Math.max(0, studentGrossHTG - sReductHTG);
            let finalUSD = Math.max(0, studentGrossUSD_raw - sReductUSD);
            studentExpected = Math.max(0, studentGross - sReductTotalHTG);
            
            grossExpected += studentGross;
            grossExpectedHTG += studentGrossHTG;
            grossExpectedUSD += studentGrossUSD_raw;

            reductions += sReductTotalHTG;
            reductionsHTG += sReductHTG;
            reductionsUSD += sReductUSD;

            expected += studentExpected;
            expectedHTG += finalHTG;
            expectedUSD += finalUSD;
          }
          
          if (resolvedDiscount.amount > 0) {
            discountedCount++;
          }
          
          // Critical delays: students who paid 0
          const studentPayments = payments?.filter(p => 
            p.student_id === s.id && 
            !p.payment_method?.includes('EN ATTENTE') && 
            !p.payment_method?.includes('REJETÉ') &&
            p.status !== 'ANNULE'
          ) || [];
          const paid = studentPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
          if (paid === 0 && studentExpected > 0) {
            criticalCount++;
          }
        });
        
        // Taux de pénétration de l'économat (calculé directement sur les fournitures de l'année ciblée)
        const validSupplies = supplies.filter(s => 
          s.status !== 'ANNULE' && 
          !s.payment_method?.includes('EN ATTENTE') && 
          !s.payment_method?.includes('REJETÉ') &&
          s.moncash_status !== 'PENDING'
        );
        const uniqueBuyers = new Set(validSupplies.map(s => s.student_id).filter(Boolean));
        const computedEconomatPenetration = activeStudents.length > 0 ? (uniqueBuyers.size / activeStudents.length) * 100 : 0;
        if (reqSeq !== fetchSeqRef.current) return;
        setEconomatPenetration(computedEconomatPenetration);

        setTotalExpected(expected);
        setTotalExpectedHTG(expectedHTG);
        setTotalExpectedUSD(expectedUSD);
        setTotalGrossExpected(grossExpected);
        setTotalGrossExpectedHTG(grossExpectedHTG);
        setTotalGrossExpectedUSD(grossExpectedUSD);
        setTotalReductions(reductions);
        setTotalReductionsHTG(reductionsHTG);
        setTotalReductionsUSD(reductionsUSD);
        setReevaluatedStudents(reevaluatedList);
        setTotalArrears(expected - tuitionTotal);
        setCollectionRate(expected > 0 ? (tuitionTotal / expected) * 100 : 0);
        setDiscountedStudents(discountedCount);
        setCriticalDelays(criticalCount);

        // Sauvegarde dans le cache sessionStorage pour un affichage instantané lors des visites suivantes
        try {
          sessionStorage.setItem(financeCacheKey, JSON.stringify({
            todayCollection: todayTotal,
            todayCollectionHTG: todayTotalHTG,
            todayCollectionUSD: todayTotalUSD,
            totalExpected: expected,
            totalExpectedHTG: expectedHTG,
            totalExpectedUSD: expectedUSD,
            totalGrossExpected: grossExpected,
            totalGrossExpectedHTG: grossExpectedHTG,
            totalGrossExpectedUSD: grossExpectedUSD,
            totalReductions: reductions,
            totalReductionsHTG: reductionsHTG,
            totalReductionsUSD: reductionsUSD,
            totalCollected: tuitionTotal + suppliesTotal,
            totalCollectedHTG: tuitionTotalHTG + suppliesTotalHTG,
            totalCollectedUSD: tuitionTotalUSD + suppliesTotalUSD,
            totalCollectedTuition: tuitionTotal,
            totalCollectedTuitionHTG: tuitionTotalHTG,
            totalCollectedTuitionUSD: tuitionTotalUSD,
            totalCollectedSupplies: suppliesTotal,
            totalCollectedSuppliesHTG: suppliesTotalHTG,
            totalCollectedSuppliesUSD: suppliesTotalUSD,
            totalArrears: expected - tuitionTotal,
            collectionRate: expected > 0 ? (tuitionTotal / expected) * 100 : 0,
            todayTransactions: todayCount,
            cashOnHandHTG: cashTotalHTG,
            cashOnHandUSD: cashTotalUSD,
            paymentMethodBreakdown: methodBreakdown,
            criticalDelays: criticalCount,
            discountedStudents: discountedCount,
            pendingPayments: payments.filter(p => (p.payment_method?.includes('EN ATTENTE') || p.status === 'EN_ATTENTE' || p.moncash_status === 'PENDING') && p.status !== 'ANNULE').length,
            economatPenetration: computedEconomatPenetration,
            txBreakdown: breakdown,
            recentTransactions: allRecentTx.slice(0, 5),
            netBalance: {
              income: totalIncome,
              incomeHTG: totalIncomeHTG,
              incomeUSD: totalIncomeUSD,
              expenses: totalExpenses,
              expensesHTG: totalExpensesHTG,
              expensesUSD: totalExpensesUSD,
              salaries: totalSalaries,
              salariesHTG: totalSalariesHTG,
              salariesUSD: totalSalariesUSD,
              net: totalIncome - totalExpenses - totalSalaries,
              netHTG: totalIncomeHTG - totalExpensesHTG - totalSalariesHTG,
              netUSD: totalIncomeUSD - totalExpensesUSD - totalSalariesUSD
            },
            reevaluatedStudents: reevaluatedList,
            exchangeRate: currentExchangeRate,
            activeYearId: activeYear.id,
            otherSessionNotice: computedOtherSessionNotice,
            timestamp: Date.now()
          }));
        } catch (e) {}
      }
    } catch (error) {
      if (reqSeq !== fetchSeqRef.current) return;
      console.error("Error fetching finance data:", error);
    } finally {
      if (reqSeq === fetchSeqRef.current) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [user?.school_id, currentCampusId, financeCacheKey, targetContextYear?.id]);

  useEffect(() => {
    fetchFinanceData();
    fetchGatewayStatus();

    if (!user?.school_id) return;

    const handleYearUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && detail.schoolId !== user.school_id) return;
      fetchFinanceData(true);
    };
    const handleFinanceUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && detail.schoolId !== user.school_id) return;
      fetchFinanceData(true);
    };
    window.addEventListener('edunova_academic_year_updated', handleYearUpdated);
    window.addEventListener('edunova_finance_updated', handleFinanceUpdated);

    const paymentsSub = supabase.channel('financehub_payments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `school_id=eq.${user.school_id}` }, () => {
        fetchFinanceData(true);
      })
      .subscribe();

    const suppliesSub = supabase.channel('financehub_supplies')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'school_supplies', filter: `school_id=eq.${user.school_id}` }, () => {
        fetchFinanceData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supply_payments' }, () => {
        fetchFinanceData(true);
      })
      .subscribe();

    const expensesSub = supabase.channel('financehub_expenses')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: `school_id=eq.${user.school_id}` }, () => {
        fetchFinanceData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payroll_slips', filter: `school_id=eq.${user.school_id}` }, () => {
        fetchFinanceData(true);
      })
      .subscribe();

    return () => {
      window.removeEventListener('edunova_academic_year_updated', handleYearUpdated);
      window.removeEventListener('edunova_finance_updated', handleFinanceUpdated);
      supabase.removeChannel(paymentsSub);
      supabase.removeChannel(suppliesSub);
      supabase.removeChannel(expensesSub);
    };
  }, [fetchFinanceData, user?.school_id]);

  const quickActions = [
    { 
      title: 'Encaisser', 
      desc: `${terminology.tuition}, Inscription, Divers`, 
      icon: PlusCircle, 
      path: '/economat/frais', 
      color: 'bg-emerald-600', 
      shadow: 'shadow-emerald-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
    },
    { 
      title: 'Dépenses', 
      desc: 'Sorties de caisse & charges', 
      icon: ArrowDownRight, 
      path: '/economat/depenses', 
      color: 'bg-rose-600', 
      shadow: 'shadow-rose-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Validations', 
      desc: 'Chèques en attente', 
      icon: CalendarCheck, 
      path: '/economat/liste', 
      color: 'bg-indigo-600', 
      shadow: 'shadow-indigo-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Fournitures & Boutique', 
      desc: 'Livres, uniformes, accessoires & stocks', 
      icon: Package, 
      path: '/economat/fournitures', 
      color: 'bg-amber-600', 
      shadow: 'shadow-amber-200',
      allowedRoles: isInventoryEnabled
        ? [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
        : []
    },
    { 
      title: 'Campagnes & Événements', 
      desc: 'Excursions, visites, cérémonies', 
      icon: Rocket, 
      path: '/economat/frais-occasionnels', 
      color: 'bg-indigo-600', 
      shadow: 'shadow-indigo-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
    },
    { 
      title: `Suivi ${terminology.student}`, 
      desc: 'État de solvabilité complet', 
      icon: UserSearch, 
      path: '/economat/suivi', 
      color: 'bg-slate-700', 
      shadow: 'shadow-slate-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
    },
    { 
      title: 'Audit Facturé vs Encaissé', 
      desc: 'Comparatif & Recouvrement par élève', 
      icon: SearchCheck, 
      path: '/economat/releves?tab=audit_data', 
      color: 'bg-teal-600', 
      shadow: 'shadow-teal-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Payroll', 
      desc: 'Paiement du personnel', 
      icon: Target, 
      path: '/economat/paie', 
      color: 'bg-slate-800', 
      shadow: 'shadow-slate-300',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Planification Budgétaire', 
      desc: 'Prévisions vs Réel', 
      icon: BarChart3, 
      path: '/economat/budget', 
      color: 'bg-emerald-600', 
      shadow: 'shadow-emerald-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Clôture Caisse', 
      desc: 'Rapport quotidien & Verrouillage', 
      icon: ShieldCheck, 
      isModal: true,
      color: 'bg-slate-900', 
      shadow: 'shadow-slate-300',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
    },
    { 
      title: 'Diagnostic Passerelles & API', 
      desc: 'Simulation Tranzak, Kobara & MonCash (Zéro impact)', 
      icon: Radio, 
      isGatewayDiagnosticModal: true,
      color: 'bg-purple-600', 
      shadow: 'shadow-purple-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Audit Financier', 
      desc: 'Historique des modifs', 
      icon: ShieldAlert, 
      path: '/economat/audit', 
      color: 'bg-rose-900', 
      shadow: 'shadow-rose-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    }
  ].filter(action => action.allowedRoles.includes(user.role));

  const canViewSensitiveStats = [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT].includes(user.role);

  const activeExpected = isTargetReevaluated ? totalExpected : totalGrossExpected;
  const activeExpectedHTG = isTargetReevaluated ? totalExpectedHTG : totalGrossExpectedHTG;
  const activeExpectedUSD = isTargetReevaluated ? totalExpectedUSD : totalGrossExpectedUSD;
  const activeCollectionRate = activeExpected > 0 ? (totalCollectedTuition / activeExpected) * 100 : 0;

  return (
    <div className="max-w-7xl mx-auto space-y-3.5 sm:space-y-4 lg:space-y-4.5 animate-in fade-in duration-500 pb-8">
      
      {/* HEADER HUB — DIRECTION DE L'ÉCONOMAT (MODERNE & RESPONSIVE) */}
      <header className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/95 text-white border border-slate-800/90 shadow-lg">
        {/* Subtle ambient light (non-distracting) */}
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-indigo-500/12 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-24 h-56 w-56 rounded-full bg-emerald-500/8 blur-3xl" />

        <div className="relative z-10 p-4 sm:p-5 lg:p-6 space-y-4 lg:space-y-5">
          {/* ZONE 1 : Identité, Titre & Sélecteur de Session */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
              <div className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-center shrink-0">
                <Landmark size={22} className="text-indigo-300 shrink-0" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold tracking-wide text-slate-400">
                  <span className="truncate max-w-[220px] sm:max-w-xs text-slate-300">
                    {school?.name || 'Établissement Connecté'}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>Pilotage financier</span>
                </div>
                <h1 className="text-xl sm:text-2xl lg:text-[1.7rem] font-extrabold tracking-tight text-white leading-tight lg:whitespace-nowrap">
                  Direction de l'Économat
                </h1>
                <p className="text-xs sm:text-[13px] text-slate-400 leading-relaxed max-w-2xl">
                  Recouvrement, contrôle de caisse quotidien et audit financier académique.
                </p>
              </div>
            </div>

            {/* Session selector + Compact tabular metrics */}
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-end xl:items-center gap-2.5 sm:gap-3 shrink-0">
              {(localAcademicYears.length > 0 || academicYears.length > 0) && (
                <div className="shrink-0 self-start sm:self-auto lg:self-end xl:self-auto">
                  <AcademicSessionPill
                    academicYears={localAcademicYears.length > 0 ? localAcademicYears : academicYears}
                    selectedYearId={selectedAcademicYearId || targetContextYear?.id || ''}
                    onSelectYear={(yId) => setSelectedAcademicYearId(yId)}
                    size="sm"
                    dropdownAlign="right"
                  />
                </div>
              )}

              {/* Unboxed metric strip with hairline dividers */}
              <div className="grid grid-cols-3 sm:flex sm:items-center divide-x divide-white/10 rounded-xl bg-white/[0.04] border border-white/[0.08] px-1 py-2 sm:py-1.5 sm:px-1.5">
                <div className="px-2 sm:px-3 text-center sm:text-left min-w-0">
                  <div className="text-xs sm:text-[13px] font-bold text-white tabular-nums whitespace-nowrap">
                    {todayTransactions}
                  </div>
                  <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap truncate">
                    Tx du jour
                  </div>
                </div>
                <div className="px-2 sm:px-3 text-center sm:text-left min-w-0">
                  <div className="text-xs sm:text-[13px] font-bold text-emerald-400 tabular-nums whitespace-nowrap">
                    {activeCollectionRate.toFixed(1)}%
                  </div>
                  <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap truncate">
                    Recouvrement
                  </div>
                </div>
                <div className="px-2 sm:px-3 text-center sm:text-left min-w-0">
                  <div className="text-xs sm:text-[13px] font-bold text-amber-300 tabular-nums whitespace-nowrap">
                    {exchangeRate || 132.5} <span className="text-[10px] font-semibold text-amber-200/80">HTG</span>
                  </div>
                  <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap truncate">
                    Taux 1 USD
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ZONE 2 : Barre d'actions hiérarchisée et 100% responsive */}
          <div className="pt-3.5 sm:pt-4 border-t border-white/[0.08] flex flex-col xl:flex-row xl:items-center gap-2.5 sm:gap-3">
            {/* Actions principales (Encaisser + Rafraîchir sur mobile) */}
            <div className="flex items-center gap-2 sm:gap-2.5 w-full xl:w-auto">
              <button
                type="button"
                onClick={() => navigate('/economat/frais')}
                className="flex-1 sm:flex-initial h-11 sm:h-10 px-4 sm:px-5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-[13px] rounded-xl shadow-md shadow-emerald-950/50 transition-all duration-150 inline-flex items-center justify-center gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                title={`Encaisser un versement de ${terminology.tuition} ou autre frais`}
              >
                <PlusCircle size={16} className="shrink-0" strokeWidth={2.3} />
                <span>Encaisser</span>
              </button>

              <button
                type="button"
                onClick={() => setIsClosureModalOpen(true)}
                className="hidden sm:inline-flex h-10 px-3.5 bg-white/[0.07] hover:bg-white/[0.13] text-slate-100 font-semibold text-xs sm:text-[13px] rounded-xl border border-white/[0.12] hover:border-emerald-400/40 transition-all duration-150 items-center justify-center gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
                title="Rapport officiel de clôture et audit de caisse journalière"
              >
                <ShieldCheck size={15} className="shrink-0 text-emerald-400" />
                <span>Clôture caisse</span>
              </button>

              {/* Refresh compact right beside Encaisser on mobile only */}
              <button
                type="button"
                onClick={() => fetchFinanceData(false)}
                disabled={isRefreshing || loading}
                className="sm:hidden h-11 w-11 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 rounded-xl border border-white/[0.1] inline-flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0 disabled:opacity-60"
                title="Rafraîchir les données financières en temps réel"
                aria-label="Rafraîchir"
              >
                <RefreshCcw size={16} className={`shrink-0 ${(isRefreshing || loading) ? 'animate-spin text-indigo-300' : ''}`} />
              </button>
            </div>

            {/* Subtle vertical divider on xl desktop */}
            <div aria-hidden="true" className="hidden xl:block h-6 w-px bg-white/10 shrink-0" />

            {/* Outils secondaires (grille 2×2 symétrique sur mobile, rangée fluide sur tablette/desktop) */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 xl:flex-1 xl:justify-end">
              <button
                type="button"
                onClick={() => setIsClosureModalOpen(true)}
                className="sm:hidden h-10 px-3 bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 font-semibold text-xs rounded-xl border border-white/[0.1] transition-all inline-flex items-center justify-center gap-1.5 active:scale-[0.98] whitespace-nowrap cursor-pointer"
                title="Rapport officiel de clôture et audit de caisse journalière"
              >
                <ShieldCheck size={14} className="shrink-0 text-emerald-400" />
                <span className="truncate">Clôture caisse</span>
              </button>

              <button
                type="button"
                onClick={() => setIsGatewayDiagnosticOpen(true)}
                className="h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-purple-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/50"
                title="Diagnostic en temps réel des clés API Tranzak, Kobara & MonCash sans impacter les soldes des élèves"
              >
                <Radio size={14} className="shrink-0 text-purple-300" />
                <span className="truncate">Passerelles & API</span>
              </button>

              <button
                type="button"
                onClick={() => setIsReevaluationModalOpen(true)}
                className="h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-indigo-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50"
                title={`Recalculer l'objectif net après déduction des bourses et réductions de ${terminology.tuition}`}
              >
                <Calculator size={14} className="shrink-0 text-indigo-300" />
                <span className="truncate">Réévaluer</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/economat/diagnostic')}
                className="h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-cyan-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50"
                title="Diagnostic Barème & Devises — Audit consolidé de l'établissement"
              >
                <Activity size={14} className="shrink-0 text-cyan-300" />
                <span className="truncate">Barème & Devises</span>
              </button>

              <button
                type="button"
                onClick={() => fetchFinanceData(false)}
                disabled={isRefreshing || loading}
                className="hidden sm:inline-flex h-10 w-10 bg-white/[0.05] hover:bg-white/[0.11] text-slate-300 hover:text-white rounded-xl border border-white/[0.09] hover:border-white/20 items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
                title="Rafraîchir les données financières en temps réel"
                aria-label="Rafraîchir"
              >
                <RefreshCcw size={15} className={`shrink-0 ${(isRefreshing || loading) ? 'animate-spin text-indigo-300' : ''}`} />
              </button>
            </div>
          </div>
        </div>
      </header>
      {otherSessionNotice && canViewSensitiveStats && (() => {
        const noticeKey = `${otherSessionNotice.currentYearId}_${otherSessionNotice.primaryYearId}_${otherSessionNotice.count}_${Math.round(otherSessionNotice.totalHTG)}`;
        if (dismissedOtherNoticeKey === noticeKey) return null;
        const isPastArrears = Boolean(otherSessionNotice.isPastArrearsSettlement);
        const verb = otherSessionNotice.count > 1 ? 'concernent' : 'concerne';
        return (
          <div className={`${isPastArrears ? 'bg-slate-50/95 border-slate-200' : 'bg-amber-50/90 border-amber-200'} border rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs`}>
            <div className={`flex items-start sm:items-center gap-2.5 text-xs ${isPastArrears ? 'text-slate-800' : 'text-amber-950'}`}>
              {isPastArrears ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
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
              {!isPastArrears && (
                <button
                  type="button"
                  onClick={() => {
                    const initialKeys = otherSessionNotice.transactions.length === 1
                      ? [`${otherSessionNotice.transactions[0].isSupply ? 'sup' : 'pay'}-${otherSessionNotice.transactions[0].id}`]
                      : [];
                    setSelectedReassignKeys(initialKeys);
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
                onClick={() => setSelectedAcademicYearId(otherSessionNotice.primaryYearId)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-white text-xs font-black rounded-xl transition-colors cursor-pointer shadow-xs ${isPastArrears ? 'bg-slate-800 hover:bg-slate-900' : 'bg-amber-600 hover:bg-amber-700'}`}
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
      {canViewSensitiveStats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* Card 1: Scolarité */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-100 shadow-2xs hover:shadow-xs hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {terminology.tuition}
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Receipt size={15} />
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={totalCollectedTuition.toLocaleString()}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-slate-400" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl xl:text-[1.5rem] font-black text-slate-900 font-mono tracking-tight leading-none truncate">
                      {totalCollectedTuition.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-slate-500 tracking-normal shrink-0 whitespace-nowrap bg-slate-100/80 px-1.5 py-0.5 rounded-md border border-slate-200/50">
                      HTG{(totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) ? " eq." : ""}
                    </span>
                  </>
                )}
              </div>

              {!loading && (totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-slate-100 text-[10px]">
                  <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 font-bold rounded-md border border-emerald-100 whitespace-nowrap">
                    {totalCollectedTuitionHTG.toLocaleString()} HTG
                  </span>
                  <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 font-bold rounded-md border border-blue-100 whitespace-nowrap">
                    {totalCollectedTuitionUSD.toLocaleString()} USD
                  </span>
                </div>
              )}

              {!loading && totalCollectedTuition > 0 && (tuitionSubBreakdown.inscription > 0 || tuitionSubBreakdown.campaigns > 0 || tuitionSubBreakdown.divers > 0) && (() => {
                const tuitionLabelLower = String(terminology.tuition || 'Scolarité').toLowerCase();
                const shortTuition = tuitionLabelLower.includes('académ') ? 'Acad.' : tuitionLabelLower.includes('scolar') ? 'Scol.' : terminology.tuition;
                return (
                  <div
                    className="mt-1.5 pt-1.5 border-t border-slate-100/80 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium text-slate-500 tabular-nums"
                    title={`Inscription: ${tuitionSubBreakdown.inscription.toLocaleString()} G • ${terminology.tuition}: ${tuitionSubBreakdown.scolarite.toLocaleString()} G${tuitionSubBreakdown.campaigns > 0 ? ` • Campagnes: ${tuitionSubBreakdown.campaigns.toLocaleString()} G` : ''}${tuitionSubBreakdown.divers > 0 ? ` • Frais Divers: ${tuitionSubBreakdown.divers.toLocaleString()} G` : ''}`}
                  >
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      Insc. <strong className="text-slate-700 font-bold">{tuitionSubBreakdown.inscription.toLocaleString()}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                      {shortTuition} <strong className="text-slate-700 font-bold">{tuitionSubBreakdown.scolarite.toLocaleString()}</strong>
                    </span>
                    {tuitionSubBreakdown.campaigns > 0 && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0" />
                        Camp. <strong className="text-slate-700 font-bold">{tuitionSubBreakdown.campaigns.toLocaleString()}</strong>
                      </span>
                    )}
                    {tuitionSubBreakdown.divers > 0 && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                        Div. <strong className="text-slate-700 font-bold">{tuitionSubBreakdown.divers.toLocaleString()}</strong>
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Card 2: Fournitures */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-100 shadow-2xs hover:shadow-xs hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Fournitures & Ventes
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Package size={15} />
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={totalCollectedSupplies.toLocaleString()}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-slate-400" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl xl:text-[1.5rem] font-black text-slate-900 font-mono tracking-tight leading-none truncate">
                      {totalCollectedSupplies.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-slate-500 tracking-normal shrink-0 whitespace-nowrap bg-slate-100/80 px-1.5 py-0.5 rounded-md border border-slate-200/50">
                      HTG{(totalCollectedSuppliesUSD > 0 || totalExpectedUSD > 0) ? " eq." : ""}
                    </span>
                  </>
                )}
              </div>

              {!loading && (totalCollectedSuppliesUSD > 0 || totalExpectedUSD > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-slate-100 text-[10px]">
                  <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 font-bold rounded-md border border-emerald-100 whitespace-nowrap">
                    {totalCollectedSuppliesHTG.toLocaleString()} HTG
                  </span>
                  <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 font-bold rounded-md border border-blue-100 whitespace-nowrap">
                    {totalCollectedSuppliesUSD.toLocaleString()} USD
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Recettes Globales */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-2xs border border-slate-200/90 hover:shadow-xs hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Recettes Globales
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <DollarSign size={15} />
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={(totalCollectedTuition + totalCollectedSupplies).toLocaleString()}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-slate-400" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl xl:text-[1.5rem] font-black text-slate-900 font-mono tracking-tight leading-none truncate">
                      {(totalCollectedTuition + totalCollectedSupplies).toLocaleString()}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-slate-500 tracking-normal shrink-0 whitespace-nowrap bg-slate-100/80 px-1.5 py-0.5 rounded-md border border-slate-200/50">
                      HTG{((totalCollectedTuitionUSD + totalCollectedSuppliesUSD) > 0 || totalExpectedUSD > 0) ? " eq." : ""}
                    </span>
                  </>
                )}
              </div>

              {!loading && ((totalCollectedTuitionUSD + totalCollectedSuppliesUSD) > 0 || totalExpectedUSD > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-slate-100 text-[10px]">
                  <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 font-bold rounded-md border border-emerald-100 whitespace-nowrap">
                    {(totalCollectedTuitionHTG + totalCollectedSuppliesHTG).toLocaleString()} HTG
                  </span>
                  <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 font-bold rounded-md border border-blue-100 whitespace-nowrap">
                    {(totalCollectedTuitionUSD + totalCollectedSuppliesUSD).toLocaleString()} USD
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 4: Recettes du Jour */}
          <div className="bg-gradient-to-br from-emerald-600 to-emerald-700 text-white p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-2xs border border-emerald-500 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between space-y-2 relative overflow-hidden">
            <div className="flex items-center justify-between relative z-10">
              <span className="text-[11px] font-bold text-emerald-100 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                Recettes du Jour
              </span>
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-white/10 text-white flex items-center justify-center shrink-0 border border-white/20">
                <TrendingUp size={15} />
              </div>
            </div>

            <div className="relative z-10">
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={todayCollectionHTG.toLocaleString()}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-white" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl xl:text-[1.5rem] font-black text-white font-mono tracking-tight leading-none truncate">
                      {todayCollectionHTG.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-emerald-200 tracking-normal shrink-0 whitespace-nowrap bg-white/10 px-1.5 py-0.5 rounded-md border border-white/20">
                      HTG
                    </span>
                  </>
                )}
              </div>

              {!loading && (
                <div className="mt-2 pt-2 border-t border-white/20 text-[10px] font-bold text-emerald-100">
                  <span className="px-2 py-0.5 bg-white/15 rounded-md border border-white/20 inline-block font-mono whitespace-nowrap truncate max-w-full">
                    + {todayCollectionUSD.toLocaleString()} USD (Jour)
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* QUICK ACTION GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
        {quickActions.map((action, idx) => (
          <button
            key={idx}
            onClick={() => {
              if (action.isModal) {
                setIsClosureModalOpen(true);
              } else if ((action as any).isGatewayDiagnosticModal) {
                setIsGatewayDiagnosticOpen(true);
              } else if ((action as any).isSimulatorModal) {
                setIsWebhookSimulatorOpen(true);
              } else if (action.path) {
                navigate(action.path);
              }
            }}
            className="group p-3 sm:p-3.5 rounded-xl bg-white border border-slate-200/80 text-left shadow-2xs hover:shadow-xs hover:border-slate-300 transition-all active:scale-[0.98] flex items-center gap-3 cursor-pointer"
          >
            <div className={`w-9 h-9 rounded-xl ${action.color} text-white flex items-center justify-center shrink-0 shadow-2xs ${action.shadow} group-hover:scale-105 transition-transform`}>
              <action.icon size={17} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-gray-900 mb-0.5 truncate">{action.title}</h3>
              <p className="text-[11px] font-medium text-gray-500 truncate">{action.desc}</p>
            </div>
            <div className="text-gray-300 group-hover:text-gray-600 transition-colors shrink-0">
              <ArrowUpRight size={15} />
            </div>
          </button>
        ))}
      </div>

      {/* BILAN NET & LIQUIDITÉ RÉELLE */}
      {canViewSensitiveStats && (
        <div className="bg-white p-3 sm:p-4 rounded-2xl shadow-2xs border border-slate-200/80">
          <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-3">
            <div className="flex items-center gap-1.5 text-indigo-600 font-extrabold text-[10px] sm:text-[11px] tracking-wider uppercase">
              <TrendingUp size={14} />
              <span>Analyse du flux de trésorerie (Bilan Net)</span>
            </div>
            <span className="text-[9px] font-bold text-slate-500 bg-slate-100/80 px-2 py-0.5 rounded-md border border-slate-200/60 hidden sm:inline-block">
              Encaissements vs Décaissements
            </span>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3 items-stretch">
            {/* 3 Flux metrics */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5">
              {/* Recettes */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-50 transition-all flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    Recettes Totales
                  </span>
                </div>
                <p className="text-sm sm:text-base font-black text-emerald-600 font-mono tracking-tight" title={`+${netBalance.income.toLocaleString('fr-FR')} HTG`}>
                  +{Math.round(netBalance.income).toLocaleString('fr-FR')} <span className="text-[10px] font-sans font-bold">HTG</span>
                </p>
                <div className="h-1 w-full bg-emerald-100 rounded-full overflow-hidden mt-1.5">
                  <div className="h-full bg-emerald-500 w-full rounded-full" />
                </div>
              </div>
              
              {/* Dépenses */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-50 transition-all flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                    Dépenses
                  </span>
                </div>
                <p className="text-sm sm:text-base font-black text-rose-600 font-mono tracking-tight" title={`-${netBalance.expenses.toLocaleString('fr-FR')} HTG`}>
                  -{Math.round(netBalance.expenses).toLocaleString('fr-FR')} <span className="text-[10px] font-sans font-bold">HTG</span>
                </p>
                <div className="h-1 w-full bg-rose-100 rounded-full overflow-hidden mt-1.5">
                  <div className="h-full bg-rose-500 w-full rounded-full" />
                </div>
              </div>
              
              {/* Salaires */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-50 transition-all flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                    Salaires Payés
                  </span>
                </div>
                <p className="text-sm sm:text-base font-black text-amber-600 font-mono tracking-tight" title={`-${netBalance.salaries.toLocaleString('fr-FR')} HTG`}>
                  -{Math.round(netBalance.salaries).toLocaleString('fr-FR')} <span className="text-[10px] font-sans font-bold">HTG</span>
                </p>
                <div className="h-1 w-full bg-amber-100 rounded-full overflow-hidden mt-1.5">
                  <div className="h-full bg-amber-500 w-full rounded-full" />
                </div>
              </div>
            </div>

            {/* Liquidité nette */}
            <div className="lg:col-span-4 min-w-0">
              <div className={`p-2.5 sm:p-3 rounded-xl border ${netBalance.net >= 0 ? 'bg-emerald-50/50 border-emerald-200/80 text-emerald-950' : 'bg-amber-50/50 border-amber-200/80 text-amber-950'} flex flex-col justify-between h-full shadow-2xs`}>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700">Liquidité Réelle Nette</p>
                  <span className={`px-2 py-0.5 text-[8.5px] font-black rounded-md uppercase tracking-wider ${netBalance.net >= 0 ? 'bg-emerald-200/70 text-emerald-800' : 'bg-amber-200/80 text-amber-900'}`}>
                    {netBalance.net >= 0 ? 'Bénéficiaire' : 'Déficit Cash'}
                  </span>
                </div>
                
                <div className="flex items-baseline justify-between gap-2 my-0.5">
                  <p className={`text-base sm:text-lg font-black font-mono tracking-tight ${netBalance.netHTG >= 0 ? 'text-emerald-700' : 'text-rose-700'}`} title={`Solde Gourdes: ${netBalance.netHTG.toLocaleString('fr-FR')} HTG`}>
                    {netBalance.netHTG.toLocaleString('fr-FR')} <span className="text-[10px] font-sans tracking-normal font-bold">HTG</span>
                  </p>
                  <p className={`text-xs font-bold font-mono ${netBalance.netUSD >= 0 ? 'text-emerald-600' : 'text-rose-600'}`} title={`Solde Dollars: $${netBalance.netUSD.toLocaleString('fr-FR')} USD`}>
                    {netBalance.netUSD > 0 ? '+' : ''}{netBalance.netUSD.toLocaleString('fr-FR')} <span className="text-[9px] font-sans tracking-normal">USD</span>
                  </p>
                </div>

                <div className="pt-1.5 mt-1 border-t border-slate-200/70 flex items-center justify-between text-[9.5px] font-semibold text-slate-600">
                  <span>Solde Consolidé eq. :</span>
                  <span className={`font-mono font-bold ${netBalance.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {netBalance.net > 0 ? '+' : ''}{Math.round(netBalance.net).toLocaleString('fr-FR')} HTG
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DASHBOARD PREVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-3.5 items-start">
        <div className={`bg-white p-3.5 sm:p-4 rounded-2xl shadow-2xs border border-slate-200/80 space-y-3 sm:space-y-3.5 ${canViewSensitiveStats ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          {canViewSensitiveStats && (
            <>
              {/* Header Recouvrement */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100">
                    <TrendingUp size={15} />
                  </div>
                  <span>Recouvrement Institutionnel</span>
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsReevaluationModalOpen(true)}
                    className="flex items-center gap-1.5 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-xl border border-indigo-200/80 transition-all active:scale-95 shadow-2xs cursor-pointer"
                  >
                    <Calculator size={13} />
                    <span>Réévaluer Objectif</span>
                  </button>
                  <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded-full border border-emerald-200/60">Live</span>
                </div>
              </div>

              {/* Stats Synthèse Recouvrement */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-slate-50/50 p-3 rounded-xl border border-slate-100">
                <div className="sm:col-span-8 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                    <p className="text-[9px] sm:text-[10px] font-bold text-slate-500 tracking-wider uppercase" title={`Objectif ${terminology.tuition}`}>
                      Objectif {terminology.tuition} {isTargetReevaluated ? "(Réévalué)" : "(Brut)"}
                    </p>
                    {isTargetReevaluated && (
                      <span className="text-[8.5px] font-bold bg-emerald-100/80 text-emerald-800 px-1.5 py-0.5 rounded-md border border-emerald-200/60">
                        Corrigé par bourses
                      </span>
                    )}
                  </div>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 font-mono tracking-tight" title={activeExpected.toLocaleString('fr-FR')}>
                    {loading ? <RefreshCcw className="animate-spin inline-block mt-1" size={16} /> : Math.round(activeExpected).toLocaleString('fr-FR')} <span className="text-xs font-sans font-medium text-slate-600">HTG{(activeExpectedUSD > 0) ? " eq." : ""}</span>
                  </p>
                  {!loading && (
                    <div className="flex items-center gap-2 flex-wrap text-[9px] font-bold text-slate-600 mt-1">
                      <span className="bg-white px-2 py-0.5 rounded-md border border-slate-200/70 font-mono">
                        {Math.round(activeExpectedHTG).toLocaleString('fr-FR')} HTG
                      </span>
                      <span className="bg-white px-2 py-0.5 rounded-md border border-indigo-200/70 text-indigo-700 font-mono">
                        {Math.round(activeExpectedUSD).toLocaleString('fr-FR')} USD
                      </span>
                      {isTargetReevaluated && totalReductionsUSD > 0 && (
                        <span className="text-amber-700 font-semibold">
                          (-{Math.round(totalReductionsUSD).toLocaleString('fr-FR')} USD bourses)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-4 text-left sm:text-right min-w-0 shrink-0 sm:border-l sm:border-slate-200/70 sm:pl-3">
                  <p className="text-[9px] sm:text-[10px] font-bold text-indigo-600 tracking-wider uppercase" title="Taux de Pénétration">Taux de Pénétration</p>
                  <p className="text-xl sm:text-2xl font-black text-indigo-700 font-mono mt-0.5" title={`${activeCollectionRate.toFixed(1)}%`}>
                    {activeCollectionRate.toFixed(1)}%
                  </p>
                  <div className="flex items-center sm:justify-end gap-1 mt-0.5">
                    <span className="text-[8px] sm:text-[9px] font-bold text-amber-600 tracking-wider uppercase">Économat:</span>
                    <span className="text-[10px] sm:text-xs font-black text-amber-700 font-mono">{economatPenetration.toFixed(1)}%</span>
                  </div>
                </div>
              </div>

              {/* Progress Bar & Repères */}
              <div className="space-y-1.5 pt-0.5">
                <div className="flex justify-between items-center text-[10px] sm:text-[11px] font-bold gap-2 flex-wrap">
                  <span className="text-indigo-700 bg-indigo-50/80 px-2.5 py-0.5 rounded-lg border border-indigo-100 flex items-center gap-1.5" title={`Encaissement: ${Math.round(totalCollectedTuition).toLocaleString('fr-FR')} HTG`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />
                    Encaissement : <span className="font-mono">{Math.round(totalCollectedTuition).toLocaleString('fr-FR')} HTG</span>
                  </span>
                  <span className="text-slate-700 bg-slate-100/80 px-2.5 py-0.5 rounded-lg border border-slate-200/70 flex items-center gap-1.5" title={`Reste: ${Math.max(0, Math.round(activeExpected - totalCollectedTuition)).toLocaleString('fr-FR')} HTG`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                    Reste : <span className="font-mono">{Math.max(0, Math.round(activeExpected - totalCollectedTuition)).toLocaleString('fr-FR')} HTG</span>
                  </span>
                </div>
                
                <div className="h-2.5 sm:h-3 bg-slate-100 rounded-full overflow-hidden border border-slate-200/80 p-0.5">
                  <div 
                    className="h-full bg-gradient-to-r from-indigo-500 to-indigo-600 rounded-full transition-all duration-1000 relative" 
                    style={{ width: `${activeExpected > 0 ? Math.min(100, (totalCollectedTuition / activeExpected) * 100) : 0}%` }}
                  >
                     <div className="absolute inset-0 bg-white/20 animate-[pulse_2s_ease-in-out_infinite] rounded-full" />
                  </div>
                </div>
              </div>

              {/* Deux cartes métriques adaptées */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="bg-emerald-50/50 rounded-xl p-2.5 sm:p-3 border border-emerald-100/90 overflow-hidden min-w-0 flex flex-col justify-between hover:bg-emerald-50/70 transition-all">
                  <div className="flex items-center gap-1.5 text-emerald-800 mb-1">
                    <CheckCircle size={13} className="shrink-0 text-emerald-600" />
                    <p className="text-[9px] font-black uppercase tracking-wider truncate" title={`${terminology.tuition} Récoltée`}>
                      {terminology.tuition} Récoltée
                    </p>
                  </div>
                  <p className="text-base sm:text-lg font-black text-emerald-700 font-mono tracking-tight" title={totalCollectedTuition.toLocaleString('fr-FR')}>
                    {Math.round(totalCollectedTuition).toLocaleString('fr-FR')} <span className="text-[10px] font-sans font-medium text-emerald-800">HTG{(totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) ? " eq." : ""}</span>
                  </p>
                  {!loading && (totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) && (
                    <div className="flex items-center gap-2 mt-1 pt-1 border-t border-emerald-100/70 text-[9px] font-bold text-emerald-700/80 font-mono">
                      <span>{Math.round(totalCollectedTuitionHTG).toLocaleString('fr-FR')} HTG</span>
                      <span>•</span>
                      <span>{Math.round(totalCollectedTuitionUSD).toLocaleString('fr-FR')} USD</span>
                    </div>
                  )}
                </div>

                <div className="bg-rose-50/50 rounded-xl p-2.5 sm:p-3 border border-rose-100/90 overflow-hidden min-w-0 flex flex-col justify-between hover:bg-rose-50/70 transition-all">
                  <div className="flex items-center gap-1.5 text-rose-800 mb-1">
                    <AlertCircle size={13} className="shrink-0 text-rose-600" />
                    <p className="text-[9px] font-black uppercase tracking-wider truncate" title="Reste à recouvrer">
                      Reste à recouvrer
                    </p>
                  </div>
                  <p className="text-base sm:text-lg font-black text-rose-700 font-mono tracking-tight" title={totalArrears.toLocaleString('fr-FR')}>
                    {Math.round(totalArrears).toLocaleString('fr-FR')} <span className="text-[10px] font-sans font-medium text-rose-800">HTG{(activeExpectedUSD > 0) ? " eq." : ""}</span>
                  </p>
                  {!loading && (activeExpectedUSD > 0 || totalCollectedTuitionUSD > 0) && (
                    <div className="flex items-center gap-2 mt-1 pt-1 border-t border-rose-100/70 text-[9px] font-bold text-rose-700/80 font-mono">
                      <span>{Math.max(0, Math.round(activeExpectedHTG - totalCollectedTuitionHTG)).toLocaleString('fr-FR')} HTG</span>
                      <span>•</span>
                      <span>{Math.max(0, Math.round(activeExpectedUSD - totalCollectedTuitionUSD)).toLocaleString('fr-FR')} USD</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* RECENT TRANSACTIONS LIST */}
          <div className={canViewSensitiveStats ? "pt-3 border-t border-slate-100" : ""}>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
                <ClipboardList size={14} className="text-slate-500" />
                <span>Dernières Opérations (Aujourd'hui)</span>
              </h4>
              {canViewSensitiveStats && (
                <button onClick={() => navigate('/economat/liste')} className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 hover:text-indigo-700 cursor-pointer">
                  Tout le registre
                </button>
              )}
            </div>
            
            <div className="space-y-1.5">
              {loading ? (
                <div className="text-center py-4 text-slate-500">
                  <RefreshCcw className="animate-spin inline-block mb-1" size={16} />
                  <p className="text-xs font-medium">Chargement...</p>
                </div>
              ) : recentTransactions.length > 0 ? (
                recentTransactions.map((tx, i) => {
                  const dateObj = tx.date instanceof Date ? tx.date : new Date(tx.date || Date.now());
                  const formattedTime = !isNaN(dateObj.getTime())
                    ? dateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
                    : '--:--';
                  const IconComp = typeof tx.icon === 'function' ? tx.icon : (tx.color?.includes('indigo') ? GraduationCap : BookOpen);

                  return (
                    <div key={i} className="flex items-center justify-between p-2 sm:p-2.5 bg-slate-50/60 rounded-xl hover:bg-slate-100/80 border border-slate-100 transition-colors">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${tx.bg || 'bg-indigo-50'} ${tx.color || 'text-indigo-600'} shrink-0`}>
                          <IconComp size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{tx.type}</p>
                          <p className="text-[10px] font-medium text-slate-500">{formattedTime} • {tx.method}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 font-mono">+{tx.currencyAmount ? Math.round(tx.currencyAmount).toLocaleString('fr-FR') : Math.round(tx.amount).toLocaleString('fr-FR')} {tx.currency || 'HTG'}</p>
                        {tx.currency === 'USD' && (
                          <p className="text-[9px] text-slate-500 font-medium">({Math.round(tx.amount).toLocaleString('fr-FR')} HTG eq.)</p>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-4 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
                  <p className="text-xs font-medium text-slate-500">Aucune transaction aujourd'hui</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {canViewSensitiveStats && (
        <div className="lg:col-span-4 bg-white p-3.5 sm:p-4 rounded-2xl shadow-2xs border border-slate-200/80 space-y-3 relative overflow-hidden flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center font-bold border border-indigo-100/80 shrink-0">
                  <Target size={14} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-tight truncate">
                    Alertes Solvabilité
                  </h3>
                  <p className="text-[10px] text-slate-500 font-medium truncate">Pilotage Direction</p>
                </div>
              </div>
              <div className="w-6 h-6 bg-slate-100 text-slate-500 rounded-lg flex items-center justify-center shrink-0">
                <ClipboardList size={12} />
              </div>
            </div>

            <div className="space-y-2">
              {[
                { label: 'Réévaluations validées', count: `${loading ? '...' : discountedStudents} Dossiers`, color: 'text-amber-700', bgBadge: 'bg-amber-50 border-amber-200/70', path: '/economat/rapport-reductions' },
                { label: 'Paiements en attente', count: `${loading ? '...' : pendingPayments} Sessions`, color: 'text-indigo-700', bgBadge: 'bg-indigo-50 border-indigo-200/70', path: '/economat/liste', state: { filterStatus: 'En attente' } },
              ].map((item, i) => (
                <div 
                  key={i} 
                  onClick={() => navigate(item.path, { state: item.state })}
                  className="flex justify-between items-center px-3 py-2.5 bg-slate-50/70 border border-slate-200/70 rounded-xl cursor-pointer hover:bg-slate-100/80 transition-all group"
                >
                  <p className="text-xs font-semibold text-slate-700 truncate pr-2">{item.label}</p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${item.bgBadge} ${item.color}`}>
                      {item.count}
                    </span>
                    <ArrowUpRight size={13} className="text-slate-400 group-hover:text-slate-700 transition-colors" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          
          <button 
            onClick={() => navigate('/economat/suivi')}
            className="w-full mt-2 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            <ArrowRight size={14} />
            <span>Rapport Complet de Solvabilité</span>
          </button>
        </div>
        )}
      </div>

      {/* MODAL DE RÉÉVALUATION & VENTILATION DE L'OBJECTIF FINANCIER */}
      {isReevaluationModalOpen && (
        <ReevaluationModal
          isOpen={isReevaluationModalOpen}
          onClose={() => setIsReevaluationModalOpen(false)}
          reevaluatedStudents={reevaluatedStudents}
          totalGrossExpectedHTG={totalGrossExpectedHTG}
          totalGrossExpectedUSD={totalGrossExpectedUSD}
          totalReductionsHTG={totalReductionsHTG}
          totalReductionsUSD={totalReductionsUSD}
          totalExpectedHTG={totalExpectedHTG}
          totalExpectedUSD={totalExpectedUSD}
          discountedStudents={discountedStudents}
          isTargetReevaluated={isTargetReevaluated}
          onToggleTargetReevaluated={handleToggleTargetReevaluated}
          onConfirmReevaluation={handleConfirmReevaluation}
          exchangeRate={exchangeRate}
          school={school}
          user={user}
          terminology={terminology}
        />
      )}

      <DailyCashClosureModal
        isOpen={isClosureModalOpen}
        onClose={() => setIsClosureModalOpen(false)}
        user={user}
        onClosureUpdated={fetchFinanceData}
      />

      <GatewayDiagnosticModal
        isOpen={isGatewayDiagnosticOpen}
        onClose={() => setIsGatewayDiagnosticOpen(false)}
        user={user}
        initialGateway="tranzak"
        initialOperator={simulatorOperator}
      />

      {user?.school_id && (
        <GatewayWebhookSimulatorModal
          isOpen={isWebhookSimulatorOpen}
          onClose={() => setIsWebhookSimulatorOpen(false)}
          schoolId={user.school_id}
          initialOperator={simulatorOperator}
          onSimulationSuccess={fetchFinanceData}
        />
      )}

      {otherSessionNotice && (() => {
        const txKey = (tx: typeof otherSessionNotice.transactions[number]) => `${tx.isSupply ? 'sup' : 'pay'}-${tx.id}`;
        const selectedTransactions = otherSessionNotice.transactions.filter(tx => selectedReassignKeys.includes(txKey(tx)));
        const selectedTotalHTG = selectedTransactions.reduce((sum, tx) => sum + tx.amountHTG, 0);
        const allSelected = otherSessionNotice.transactions.length > 0 && selectedTransactions.length === otherSessionNotice.transactions.length;
        return (
          <Modal
            isOpen={isReassignModalOpen}
            onClose={() => !isReassigning && setIsReassignModalOpen(false)}
            title={`Rattacher des encaissements à ${otherSessionNotice.currentYearLabel}`}
            type="info"
            confirmLabel={
              isReassigning
                ? 'Transfert...'
                : selectedTransactions.length > 0
                  ? `Rattacher (${selectedTransactions.length} • ${Math.round(selectedTotalHTG).toLocaleString('fr-FR')} HTG)`
                  : 'Sélectionnez un encaissement'
            }
            confirmDisabled={selectedTransactions.length === 0}
            cancelLabel="Annuler"
            isLoading={isReassigning}
            onConfirm={async () => {
              if (!user?.school_id || !otherSessionNotice || selectedTransactions.length === 0) return;
              setIsReassigning(true);
              try {
                const res = await reassignRecentTransactionsToYear(supabase, {
                  schoolId: user.school_id,
                  targetYearId: otherSessionNotice.currentYearId,
                  transactions: selectedTransactions,
                  autoEnrollMissing: false
                });
                setIsReassignModalOpen(false);
                setSelectedReassignKeys([]);
                toast.success(
                  `${res.updatedPayments + res.updatedSupplies} encaissement(s) rattaché(s) à ${otherSessionNotice.currentYearLabel}.`
                );
                await fetchFinanceData(true);
              } catch (err: any) {
                console.error('Erreur rattachement session:', err);
                toast.error(err?.message || "Impossible de rattacher ces encaissements à la session sélectionnée.");
              } finally {
                setIsReassigning(false);
              }
            }}
          >
            <div className="space-y-3 text-left">
              <p className="text-xs text-slate-600 leading-relaxed">
                Sélectionnez uniquement les encaissements à transférer de <strong className="text-slate-900">{otherSessionNotice.primaryYearLabel}</strong> vers <strong className="text-indigo-700">{otherSessionNotice.currentYearLabel}</strong>. Aucune inscription élève ne sera créée ni modifiée.
              </p>
              {otherSessionNotice.transactions.length > 1 && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                  <span>{selectedTransactions.length} / {otherSessionNotice.transactions.length} sélectionné{selectedTransactions.length > 1 ? 's' : ''}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedReassignKeys(allSelected ? [] : otherSessionNotice.transactions.map(txKey))}
                    className="font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    {allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
                  </button>
                </div>
              )}
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70">
                {otherSessionNotice.transactions.map((tx) => {
                  const key = txKey(tx);
                  const checked = selectedReassignKeys.includes(key);
                  return (
                    <label
                      key={key}
                      className={`px-3 py-2 flex items-center justify-between gap-2.5 text-xs cursor-pointer transition-colors ${checked ? 'bg-indigo-50/80' : 'hover:bg-white'}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedReassignKeys(prev =>
                              prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{tx.studentName || 'Élève'}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {tx.feeLabel} • {new Date(tx.created_at).toLocaleDateString('fr-FR')} • {tx.sourceYearLabel}
                          </p>
                        </div>
                      </div>
                      <span className="font-black font-mono text-emerald-700 shrink-0">
                        {Math.round(tx.amountHTG).toLocaleString('fr-FR')} HTG
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};

export default FinanceHub;