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
  AlertTriangle,
  Info,
  Search,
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
  CheckCircle2,
  Wallet
} from 'lucide-react';
import { UserProfile, UserRole } from '../types';
import { toast } from 'sonner';
import { useSchool } from '../contexts/SchoolContext';
import { DailyCashClosureModal } from './DailyCashClosureModal';
import { ReevaluationModal, ReevaluatedStudentItem } from './ReevaluationModal';
import { GatewayWebhookSimulatorModal } from './GatewayWebhookSimulatorModal';
import { GatewayDiagnosticModal } from './GatewayDiagnosticModal';
import { ApiVaultService } from '../services/apiVaultService';
import { isPaymentCompleted, isWalletDeposit, isWalletPaymentMethod } from '../src/utils/payment';
import {
  getAcademicYearScope,
  getStudentYearDiscount,
  isPayrollSlipInAcademicYear,
  sortAcademicYearsChronologically,
  OtherSessionNotice,
  DailyCashDrawerSummary,
  buildOtherSessionNotice,
  buildDailyCashDrawerSummary,
  toLocalDateKey,
  reassignRecentTransactionsToYear
} from '../utils/academicYearScope';
import { formatStudentName, formatLocalDate } from '../utils/formatters';
import { AcademicSessionPill } from './AcademicSessionPill';
import { DailyTransactionsModal } from './DailyTransactionsModal';
import Modal from './Modal';

const FinanceHub: React.FC<{ user: UserProfile }> = ({ user }) => {
  const navigate = useNavigate();
  const { terminology, currentCampusId, campuses, school, activeAcademicYear, selectedAcademicYear, academicYears, selectedAcademicYearId, setSelectedAcademicYearId, isModuleEnabled } = useSchool();
  const isInventoryEnabled = isModuleEnabled('inventory');
  const isMultiCurrencyEnabled = Boolean(school?.global_settings?.multi_currency_enabled);
  const targetContextYear = selectedAcademicYear || activeAcademicYear;
  const isMultiCampus = Boolean(campuses && campuses.length > 1);
  const effectiveCampusId = isMultiCampus ? resolveEffectiveCampusId(user, currentCampusId, campuses) : null;
  const activeCampusLabel = isMultiCampus
    ? (effectiveCampusId
        ? campuses?.find((c: any) => c.id === effectiveCampusId)?.name || 'Annexe'
        : 'Toutes les annexes')
    : null;
  const dismissedNoticeStorageKey = `edunova_dismissed_other_session_notice_${user?.school_id || 'default'}_${user?.id || 'anon'}`;
  const [localAcademicYears, setLocalAcademicYears] = useState<any[]>([]);
  const [otherSessionNotice, setOtherSessionNotice] = useState<OtherSessionNotice | null>(null);
  const [dismissedOtherNoticeKey, setDismissedOtherNoticeKey] = useState<string>(() => {
    try {
      return localStorage.getItem(dismissedNoticeStorageKey) || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      setDismissedOtherNoticeKey(localStorage.getItem(dismissedNoticeStorageKey) || '');
    } catch {
      setDismissedOtherNoticeKey('');
    }
  }, [dismissedNoticeStorageKey]);
  const fetchSeqRef = useRef(0);
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false);
  const [selectedReassignKeys, setSelectedReassignKeys] = useState<string[]>([]);
  const [reassignSearchQuery, setReassignSearchQuery] = useState('');
  const [isReassigning, setIsReassigning] = useState(false);
  const [dailyCashSummary, setDailyCashSummary] = useState<DailyCashDrawerSummary | null>(null);
  const [isDailyCashModalOpen, setIsDailyCashModalOpen] = useState(false);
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
  const [totalCollectedWallet, setTotalCollectedWallet] = useState(0);
  const [totalCollectedWalletHTG, setTotalCollectedWalletHTG] = useState(0);
  const [totalCollectedWalletUSD, setTotalCollectedWalletUSD] = useState(0);
  const [totalWalletUsed, setTotalWalletUsed] = useState(0);
  const [totalWalletUsedHTG, setTotalWalletUsedHTG] = useState(0);
  const [totalWalletUsedUSD, setTotalWalletUsedUSD] = useState(0);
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

  const financeCacheKey = `edunova_finance_cache_v4_${user?.school_id || 'default'}_${targetContextYear?.id || 'default'}_${effectiveCampusId || 'all'}`;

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
          if (p.totalCollectedWallet !== undefined) setTotalCollectedWallet(p.totalCollectedWallet);
          if (p.totalCollectedWalletHTG !== undefined) setTotalCollectedWalletHTG(p.totalCollectedWalletHTG);
          if (p.totalCollectedWalletUSD !== undefined) setTotalCollectedWalletUSD(p.totalCollectedWalletUSD);
          if (p.totalWalletUsed !== undefined) setTotalWalletUsed(p.totalWalletUsed);
          if (p.totalWalletUsedHTG !== undefined) setTotalWalletUsedHTG(p.totalWalletUsedHTG);
          if (p.totalWalletUsedUSD !== undefined) setTotalWalletUsedUSD(p.totalWalletUsedUSD);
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
                icon: tx.color?.includes('purple') ? Wallet : tx.color?.includes('indigo') ? GraduationCap : BookOpen
              }))
            );
          }
          if (p.netBalance) setNetBalance(p.netBalance);
          if (p.reevaluatedStudents) setReevaluatedStudents(p.reevaluatedStudents);
          if (p.exchangeRate) setExchangeRate(p.exchangeRate);
          if (p.otherSessionNotice !== undefined) setOtherSessionNotice(p.otherSessionNotice);
          if (p.dailyCashSummary && p.dailyCashSummary.dateKey === toLocalDateKey(new Date().toISOString())) {
            setDailyCashSummary(p.dailyCashSummary);
          } else {
            setDailyCashSummary(null);
          }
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
    const activeCampusId = effectiveCampusId;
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
          const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
          const effYr = pCamp?.academic_year_id || p.academic_year_id || null;
          const inActive = effYr === activeYear.id || (yearScope.allowUntaggedLegacy && !effYr);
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

        computedOtherSessionNotice = buildOtherSessionNotice({
          otherPayments,
          otherSupplies,
          activeYear,
          allYears,
          earliestYearId: yearScope.earliestYearId,
          students,
          enrollments,
          exchangeRate: currentFxRate,
          tuitionLabel: terminology.tuition,
          studentFallbackLabel: terminology.student,
          formatFullName: (lastName, firstName) => formatStudentName(lastName, firstName).fullName
        });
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
      let walletTotal = 0;
      let walletTotalHTG = 0;
      let walletTotalUSD = 0;
      let walletUsedTotal = 0;
      let walletUsedTotalHTG = 0;
      let walletUsedTotalUSD = 0;
      let cashTotalHTG = 0;
      let cashTotalUSD = 0;
        
      // Caisse / Recettes du Jour: ALL completed payments (including wallet deposits as cash-in) & valid supplies emitted TODAY across ALL academic sessions
      const allValidPaymentsAllYears = paymentsRaw.filter((p: any) => isPaymentCompleted(p));
      const allValidSuppliesAllYears = suppliesRaw.filter((s: any) =>
        s.status !== 'ANNULE' &&
        !s.payment_method?.includes('EN ATTENTE') &&
        !s.payment_method?.includes('REJETÉ') &&
        s.moncash_status !== 'PENDING'
      );

      const computedDailyCashSummary = buildDailyCashDrawerSummary({
        allPayments: allValidPaymentsAllYears,
        allSupplies: allValidSuppliesAllYears,
        activeYear,
        allYears,
        students,
        exchangeRate: currentFxRate,
        tuitionLabel: terminology.tuition,
        studentFallbackLabel: terminology.student,
        formatFullName: (lastName, firstName) => formatStudentName(lastName, firstName).fullName,
        todayKey: todayLocalStr
      });
      if (reqSeq === fetchSeqRef.current) {
        setDailyCashSummary(computedDailyCashSummary);
      }

      if (payments) {
        const completedPayments = payments.filter(p => isPaymentCompleted(p));
        const validPayments = completedPayments.filter(p => !isWalletDeposit(p));
        const validWalletDeposits = completedPayments.filter(p => isWalletDeposit(p));
        const walletUsedPayments = validPayments.filter(p => isWalletPaymentMethod(p));

        tuitionTotal = validPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
        tuitionTotalHTG = validPayments.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        tuitionTotalUSD = validPayments.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);

        // Recharges / dépôts portefeuille (vraie entrée de trésorerie, isolée de la scolarité & du taux de recouvrement)
        walletTotal = validWalletDeposits.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
        walletTotalHTG = validWalletDeposits.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        walletTotalUSD = validWalletDeposits.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);

        // Règlements effectués via le solde interne du portefeuille (soldent la scolarité sans nouvelle entrée physique de caisse)
        walletUsedTotal = walletUsedPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || p.amount || 0), 0);
        walletUsedTotalHTG = walletUsedPayments.filter(p => !p.currency || p.currency === 'HTG').reduce((acc, p) => acc + Number(p.amount || 0), 0);
        walletUsedTotalUSD = walletUsedPayments.filter(p => p.currency === 'USD').reduce((acc, p) => acc + Number(p.amount || 0), 0);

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
        setTotalCollectedWallet(walletTotal);
        setTotalCollectedWalletHTG(walletTotalHTG);
        setTotalCollectedWalletUSD(walletTotalUSD);
        setTotalWalletUsed(walletUsedTotal);
        setTotalWalletUsedHTG(walletUsedTotalHTG);
        setTotalWalletUsedUSD(walletUsedTotalUSD);
        setTuitionSubBreakdown({ inscription: subInsc, scolarite: subScol, campaigns: subCamp, divers: subDiv });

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
      }

      // Today's cash drawer metrics across ALL sessions
      todayTotal = computedDailyCashSummary.totalAmountHTGEquivalent;
      todayTotalHTG = computedDailyCashSummary.totalHTG;
      todayTotalUSD = computedDailyCashSummary.totalUSD;
      todayCount = computedDailyCashSummary.count;

      computedDailyCashSummary.transactions.forEach((tx) => {
        const method = tx.paymentMethod || 'Cash';
        const displayMethod = tx.currency === 'USD' ? `${method} ($)` : method;
        if (!tx.isWalletSettlement) {
          const isCash = method === 'Cash' || !method;
          if (isCash) {
            if (tx.currency === 'USD') cashTotalUSD += tx.originalAmount;
            else cashTotalHTG += tx.originalAmount;
          }
          methodBreakdown[displayMethod] = (methodBreakdown[displayMethod] || 0) + tx.amountHTG;
        }

        if (tx.isSupply) {
          breakdown.fournitures += 1;
        } else if (tx.feeLabel === terminology.tuition) {
          breakdown.academique += 1;
        } else if (tx.feeLabel === 'Inscription') {
          breakdown.inscription += 1;
        } else {
          breakdown.autres += 1;
        }

        allRecentTx.push({
          id: tx.id,
          date: new Date(tx.created_at),
          type: tx.isOtherSession ? `${tx.feeLabel} (${tx.academicYearLabel})` : tx.feeLabel,
          studentName: tx.studentName || null,
          isOtherSession: Boolean(tx.isOtherSession),
          amount: tx.amountHTG,
          currencyAmount: tx.originalAmount,
          currency: tx.currency,
          method,
          icon: tx.isWallet ? Wallet : tx.isSupply ? BookOpen : GraduationCap,
          color: tx.isWallet ? 'text-purple-600' : tx.isSupply ? 'text-amber-600' : 'text-indigo-600',
          bg: tx.isWallet ? 'bg-purple-50' : tx.isSupply ? 'bg-amber-50' : 'bg-indigo-50'
        });
      });

      const cashInTotal = tuitionTotal + suppliesTotal + walletTotal - walletUsedTotal;
      const cashInTotalHTG = tuitionTotalHTG + suppliesTotalHTG + walletTotalHTG - walletUsedTotalHTG;
      const cashInTotalUSD = tuitionTotalUSD + suppliesTotalUSD + walletTotalUSD - walletUsedTotalUSD;
      
      setTodayCollection(todayTotal);
      setTodayCollectionHTG(todayTotalHTG);
      setTodayCollectionUSD(todayTotalUSD);
      setTodayTransactions(todayCount);
      setCashOnHandHTG(cashTotalHTG);
      setCashOnHandUSD(cashTotalUSD);
      setTotalCollected(cashInTotal);
      setTotalCollectedHTG(cashInTotalHTG);
      setTotalCollectedUSD(cashInTotalUSD);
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

      const totalIncome = tuitionIncome + suppliesIncome + walletTotal - walletUsedTotal;
      const totalIncomeHTG = tuitionIncomeHTG + suppliesIncomeHTG + walletTotalHTG - walletUsedTotalHTG;
      const totalIncomeUSD = tuitionIncomeUSD + suppliesIncomeUSD + walletTotalUSD - walletUsedTotalUSD;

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
          
          // Critical delays: students who paid 0 (excluding wallet deposits and pending/cancelled payments)
          const studentPayments = payments?.filter(p => 
            p.student_id === s.id &&
            isPaymentCompleted(p) &&
            !isWalletDeposit(p)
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
            totalCollected: cashInTotal,
            totalCollectedHTG: cashInTotalHTG,
            totalCollectedUSD: cashInTotalUSD,
            totalCollectedTuition: tuitionTotal,
            totalCollectedTuitionHTG: tuitionTotalHTG,
            totalCollectedTuitionUSD: tuitionTotalUSD,
            totalCollectedSupplies: suppliesTotal,
            totalCollectedSuppliesHTG: suppliesTotalHTG,
            totalCollectedSuppliesUSD: suppliesTotalUSD,
            totalCollectedWallet: walletTotal,
            totalCollectedWalletHTG: walletTotalHTG,
            totalCollectedWalletUSD: walletTotalUSD,
            totalWalletUsed: walletUsedTotal,
            totalWalletUsedHTG: walletUsedTotalHTG,
            totalWalletUsedUSD: walletUsedTotalUSD,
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
            dailyCashSummary: computedDailyCashSummary,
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
  }, [user?.school_id, effectiveCampusId, financeCacheKey, targetContextYear?.id, campuses, terminology.student, terminology.tuition]);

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
      desc: `Comparatif & recouvrement par ${terminology.student.toLowerCase()}`, 
      icon: SearchCheck, 
      path: '/economat/releves?tab=audit_data', 
      color: 'bg-teal-600', 
      shadow: 'shadow-teal-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Payroll', 
      desc: 'Salaires du personnel', 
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
      desc: 'Rapport quotidien & verrouillage', 
      icon: ShieldCheck, 
      isModal: true,
      color: 'bg-slate-900', 
      shadow: 'shadow-slate-300',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT, UserRole.SECRETARY]
    },
    { 
      title: 'Diagnostic Passerelles & API', 
      desc: 'Test Tranzak, Kobara & MonCash', 
      icon: Radio, 
      isGatewayDiagnosticModal: true,
      color: 'bg-purple-600', 
      shadow: 'shadow-purple-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    },
    { 
      title: 'Audit Financier', 
      desc: 'Historique des modifications', 
      icon: ShieldAlert, 
      path: '/economat/audit', 
      color: 'bg-rose-900', 
      shadow: 'shadow-rose-200',
      allowedRoles: [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT]
    }
  ].filter(action => action.allowedRoles.includes(user.role));

  const canViewSensitiveStats = [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.ACCOUNTANT].includes(user.role);
  const formatHTG = (val: number) => Math.round(Number(val) || 0).toLocaleString('fr-FR');
  const formatUSD = (val: number) => {
    const n = Number(val) || 0;
    return Number.isInteger(n)
      ? n.toLocaleString('fr-FR')
      : n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const activeExpected = isTargetReevaluated ? totalExpected : totalGrossExpected;
  const activeExpectedHTG = isTargetReevaluated ? totalExpectedHTG : totalGrossExpectedHTG;
  const activeExpectedUSD = isTargetReevaluated ? totalExpectedUSD : totalGrossExpectedUSD;
  const activeArrears = activeExpected - totalCollectedTuition;
  const activeCollectionRate = activeExpected > 0 ? (totalCollectedTuition / activeExpected) * 100 : 0;
  const showSuppliesKpi = isInventoryEnabled || totalCollectedSupplies > 0;
  const hasUsdCashflow = netBalance.incomeUSD > 0 || netBalance.expensesUSD > 0 || netBalance.salariesUSD > 0;
  const hasUsdRecovery = activeExpectedUSD > 0 || totalCollectedTuitionUSD > 0 || totalReductionsUSD > 0;
  const maxCashflowBar = Math.max(netBalance.income, netBalance.expenses, netBalance.salaries, 1);

  return (
    <div className="max-w-7xl mx-auto space-y-3.5 sm:space-y-4 lg:space-y-4.5 animate-in fade-in duration-500 pb-8">
      
      {/* HEADER HUB — DIRECTION DE L'ÉCONOMAT (MODERNE & RESPONSIVE) */}
      <header className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/95 text-white border border-slate-800/90 shadow-lg">
        {/* Subtle ambient light (non-distracting) */}
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-indigo-500/12 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-24 h-56 w-56 rounded-full bg-emerald-500/8 blur-3xl" />

        <div className="relative z-10 p-3.5 sm:p-4 lg:p-5 space-y-3 sm:space-y-3.5">
          {/* ZONE 1 : Identité, Titre & Sélecteur de Session */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 sm:gap-3.5">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-center shrink-0">
                <Landmark size={20} className="text-indigo-300 shrink-0" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold tracking-wide text-slate-400">
                  <span className="truncate max-w-[220px] sm:max-w-xs text-slate-300">
                    {school?.name || 'Établissement Connecté'}
                  </span>
                  {activeCampusLabel && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="inline-flex items-center gap-1 text-amber-300/90 truncate max-w-[180px]">
                        <Building2 size={11} className="shrink-0" />
                        <span className="truncate">{activeCampusLabel}</span>
                      </span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>Pilotage financier</span>
                </div>
                <h1 className="text-lg sm:text-xl lg:text-2xl font-extrabold tracking-tight text-white leading-tight break-words">
                  Direction de l'Économat
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-400 leading-snug max-w-2xl">
                  Recouvrement de {terminology.tuition.toLowerCase()}, contrôle de caisse et audit financier.
                </p>
              </div>
            </div>

            {/* Session selector + Compact tabular metrics */}
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-end xl:items-center gap-2 sm:gap-2.5 shrink-0">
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

              {/* Unboxed metric strip with hairline dividers (RBAC-safe) */}
              <div className={`grid ${canViewSensitiveStats ? 'grid-cols-3' : 'grid-cols-2'} sm:flex sm:items-center divide-x divide-white/10 rounded-xl bg-white/[0.04] border border-white/[0.08] px-1 py-1.5 sm:px-1.5`}>
                <div className="px-2 sm:px-3 text-center sm:text-left min-w-0">
                  <div className="text-xs sm:text-[13px] font-bold text-white tabular-nums whitespace-nowrap">
                    {todayTransactions}
                  </div>
                  <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap truncate">
                    Tx du jour
                  </div>
                </div>
                {canViewSensitiveStats && (
                  <div className="px-2 sm:px-3 text-center sm:text-left min-w-0">
                    <div className="text-xs sm:text-[13px] font-bold text-emerald-400 tabular-nums whitespace-nowrap">
                      {activeCollectionRate.toFixed(1)}%
                    </div>
                    <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap truncate">
                      Recouvrement
                    </div>
                  </div>
                )}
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
                className="h-9 sm:h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-purple-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/50"
                title={`Diagnostic en temps réel des passerelles Tranzak, Kobara & MonCash sans impacter les soldes des ${terminology.students.toLowerCase()}`}
              >
                <Radio size={14} className="shrink-0 text-purple-300" />
                <span className="truncate">Passerelles & API</span>
              </button>

              <button
                type="button"
                onClick={() => setIsReevaluationModalOpen(true)}
                className="h-9 sm:h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-indigo-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50"
                title={`Recalculer l'objectif net après déduction des bourses et réductions de ${terminology.tuition}`}
              >
                <Calculator size={14} className="shrink-0 text-indigo-300" />
                <span className="truncate">Réévaluer</span>
              </button>

              {isMultiCurrencyEnabled && (
                <button
                  type="button"
                  onClick={() => navigate('/economat/diagnostic')}
                  className="h-9 sm:h-10 px-3 sm:px-3.5 bg-white/[0.05] hover:bg-white/[0.11] text-slate-200 hover:text-white font-semibold text-xs rounded-xl border border-white/[0.09] hover:border-cyan-400/40 transition-all duration-150 inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50"
                  title="Diagnostic Barème & Devises — Audit consolidé de l'établissement"
                >
                  <Activity size={14} className="shrink-0 text-cyan-300" />
                  <span className="truncate">Barème & Devises</span>
                </button>
              )}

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
                onClick={() => setSelectedAcademicYearId(otherSessionNotice.primaryYearId)}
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
                    localStorage.setItem(dismissedNoticeStorageKey, noticeKey);
                  } catch {}
                }}
                className="inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white/80 rounded-xl transition-colors cursor-pointer"
                title="Masquer cette notification jusqu'à un nouvel événement"
                aria-label="Masquer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        );
      })()}
      {canViewSensitiveStats && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${showSuppliesKpi ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2.5 sm:gap-3`}>
          {/* Card 1: Scolarité */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-xs transition-all duration-200 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">
                {terminology.tuition}
              </span>
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Receipt size={14} />
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={`${formatHTG(totalCollectedTuition)} HTG`}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-slate-400" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight leading-none truncate">
                      {formatHTG(totalCollectedTuition)}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-slate-500 shrink-0 whitespace-nowrap">
                      HTG{(totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) ? ' eq.' : ''}
                    </span>
                  </>
                )}
              </div>

              {!loading && (totalCollectedTuitionUSD > 0 || totalExpectedUSD > 0) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] font-semibold tabular-nums">
                  <span className="text-emerald-700 whitespace-nowrap">{formatHTG(totalCollectedTuitionHTG)} HTG</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-blue-700 whitespace-nowrap">{formatUSD(totalCollectedTuitionUSD)} USD</span>
                </div>
              )}

              {!loading && totalCollectedTuition > 0 && (tuitionSubBreakdown.inscription > 0 || tuitionSubBreakdown.campaigns > 0 || tuitionSubBreakdown.divers > 0) && (() => {
                const tuitionLabelLower = String(terminology.tuition || 'Scolarité').toLowerCase();
                const shortTuition = tuitionLabelLower.includes('académ') ? 'Acad.' : tuitionLabelLower.includes('scolar') ? 'Scol.' : terminology.tuition;
                return (
                  <div
                    className="mt-1.5 pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium text-slate-500 tabular-nums"
                    title={`Inscription: ${formatHTG(tuitionSubBreakdown.inscription)} HTG • ${terminology.tuition}: ${formatHTG(tuitionSubBreakdown.scolarite)} HTG${tuitionSubBreakdown.campaigns > 0 ? ` • Campagnes: ${formatHTG(tuitionSubBreakdown.campaigns)} HTG` : ''}${tuitionSubBreakdown.divers > 0 ? ` • Frais Divers: ${formatHTG(tuitionSubBreakdown.divers)} HTG` : ''}`}
                  >
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      Insc. <strong className="text-slate-700 font-bold">{formatHTG(tuitionSubBreakdown.inscription)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                      {shortTuition} <strong className="text-slate-700 font-bold">{formatHTG(tuitionSubBreakdown.scolarite)}</strong>
                    </span>
                    {tuitionSubBreakdown.campaigns > 0 && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0" />
                        Camp. <strong className="text-slate-700 font-bold">{formatHTG(tuitionSubBreakdown.campaigns)}</strong>
                      </span>
                    )}
                    {tuitionSubBreakdown.divers > 0 && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                        Div. <strong className="text-slate-700 font-bold">{formatHTG(tuitionSubBreakdown.divers)}</strong>
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Card 2: Fournitures (masquée si module désactivé et aucune vente) */}
          {showSuppliesKpi && (
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-xs transition-all duration-200 flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">
                  Fournitures & Ventes
                </span>
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Package size={14} />
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={`${formatHTG(totalCollectedSupplies)} HTG`}>
                  {loading ? (
                    <RefreshCcw className="animate-spin text-slate-400" size={18} />
                  ) : (
                    <>
                      <span className="text-xl sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight leading-none truncate">
                        {formatHTG(totalCollectedSupplies)}
                      </span>
                      <span className="text-[10px] font-sans font-bold text-slate-500 shrink-0 whitespace-nowrap">
                        HTG{(totalCollectedSuppliesUSD > 0 || totalExpectedUSD > 0) ? ' eq.' : ''}
                      </span>
                    </>
                  )}
                </div>

                {!loading && (totalCollectedSuppliesUSD > 0 || totalExpectedUSD > 0) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] font-semibold tabular-nums">
                    <span className="text-emerald-700 whitespace-nowrap">{formatHTG(totalCollectedSuppliesHTG)} HTG</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-blue-700 whitespace-nowrap">{formatUSD(totalCollectedSuppliesUSD)} USD</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Card 3: Recettes Globales */}
          <div className="bg-white p-3.5 rounded-2xl shadow-2xs border border-slate-200/90 hover:shadow-xs transition-all duration-200 flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">
                Recettes Globales
              </span>
              <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <DollarSign size={14} />
              </div>
            </div>

            <div>
              <div
                className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0"
                title={`Frais: ${formatHTG(totalCollectedTuition + totalCollectedSupplies)} HTG${totalCollectedWallet > 0 ? ` + Portefeuille: ${formatHTG(totalCollectedWallet)} HTG` : ''}${totalWalletUsed > 0 ? ` − Payé via portefeuille: ${formatHTG(totalWalletUsed)} HTG` : ''} = ${formatHTG(totalCollected)} HTG`}
              >
                {loading ? (
                  <RefreshCcw className="animate-spin text-slate-400" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight leading-none truncate">
                      {formatHTG(totalCollected)}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-slate-500 shrink-0 whitespace-nowrap">
                      HTG{(totalCollectedUSD > 0 || totalExpectedUSD > 0) ? ' eq.' : ''}
                    </span>
                  </>
                )}
              </div>

              {!loading && (totalCollectedUSD > 0 || totalExpectedUSD > 0) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] font-semibold tabular-nums">
                  <span className="text-emerald-700 whitespace-nowrap">{formatHTG(totalCollectedHTG)} HTG</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-blue-700 whitespace-nowrap">{formatUSD(totalCollectedUSD)} USD</span>
                </div>
              )}

              {!loading && (totalCollectedWallet > 0 || totalWalletUsed > 0) && (
                <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium text-slate-500 tabular-nums">
                  <span className="whitespace-nowrap">
                    Frais <strong className="text-slate-700 font-bold">{formatHTG(totalCollectedTuition + totalCollectedSupplies)}</strong>
                  </span>
                  {totalCollectedWallet > 0 && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-purple-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0" />
                      Portef. <strong className="font-bold">+{formatHTG(totalCollectedWallet)}</strong>
                    </span>
                  )}
                  {totalWalletUsed > 0 && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-amber-700" title="Montant déjà compté en scolarité mais payé avec un crédit portefeuille existant">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                      Util. <strong className="font-bold">−{formatHTG(totalWalletUsed)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Card 4: Recettes du Jour (Toutes sessions confondues) */}
          <button
            type="button"
            onClick={() => setIsDailyCashModalOpen(true)}
            className="text-left bg-gradient-to-br from-emerald-600 to-emerald-700 text-white p-3.5 rounded-2xl shadow-2xs border border-emerald-500 hover:border-emerald-300 transition-all duration-200 flex flex-col justify-between gap-2 relative overflow-hidden cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <div className="flex items-center justify-between gap-2 relative z-10 w-full">
              <span className="text-[11px] font-bold text-emerald-100 uppercase tracking-wider flex items-center gap-1.5 truncate">
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse shrink-0" />
                Recettes du Jour
              </span>
              <div className="w-7 h-7 rounded-lg bg-white/15 text-white flex items-center justify-center shrink-0">
                <TrendingUp size={14} />
              </div>
            </div>

            <div className="relative z-10 w-full">
              <div className="flex items-baseline justify-between gap-1.5 flex-nowrap min-w-0" title={`${formatHTG(todayCollectionHTG)} HTG`}>
                {loading ? (
                  <RefreshCcw className="animate-spin text-white" size={18} />
                ) : (
                  <>
                    <span className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums tracking-tight leading-none truncate">
                      {formatHTG(todayCollectionHTG)}
                    </span>
                    <span className="text-[10px] font-sans font-bold text-emerald-100 shrink-0 whitespace-nowrap">
                      HTG
                    </span>
                  </>
                )}
              </div>

              {!loading && (
                <div className="mt-1.5 pt-1.5 border-t border-white/20 text-[10px] font-semibold text-emerald-100 flex items-center justify-between gap-2 tabular-nums">
                  <span className="font-mono whitespace-nowrap truncate">
                    {todayCollectionUSD > 0 ? `+ ${formatUSD(todayCollectionUSD)} USD` : 'Caisse multi-sessions'}
                  </span>
                  <span className="text-white whitespace-nowrap shrink-0 font-bold">
                    {todayTransactions} tx · Détail →
                  </span>
                </div>
              )}
            </div>
          </button>
        </div>
      )}

      {/* QUICK ACTION GRID (3 rows of 4 on xl desktop, 3 on lg, 2 on sm, 1 on mobile) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-2.5">
        {quickActions.map((action, idx) => (
          <button
            type="button"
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
            className="group p-2.5 sm:p-3 rounded-xl bg-white border border-slate-200/80 text-left shadow-2xs hover:shadow-xs hover:border-slate-300 transition-all active:scale-[0.98] flex items-center gap-2.5 cursor-pointer min-w-0"
          >
            <div className={`w-8 h-8 rounded-lg ${action.color} text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}>
              <action.icon size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-bold text-slate-900 leading-tight truncate">{action.title}</h3>
              <p className="text-[10.5px] font-medium text-slate-500 truncate mt-0.5">{action.desc}</p>
            </div>
            <div className="text-slate-300 group-hover:text-slate-600 transition-colors shrink-0">
              <ArrowUpRight size={14} />
            </div>
          </button>
        ))}
      </div>

      {/* BILAN NET & LIQUIDITÉ RÉELLE */}
      {canViewSensitiveStats && (
        <div className="bg-white p-3 sm:p-4 rounded-2xl shadow-2xs border border-slate-200/80">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 text-indigo-600 font-extrabold text-[10.5px] sm:text-[11px] tracking-wider uppercase min-w-0">
              <TrendingUp size={14} className="shrink-0" />
              <span className="truncate">Flux de trésorerie (Bilan net)</span>
            </div>
            <span className="text-[10px] font-medium text-slate-500 hidden sm:inline whitespace-nowrap">
              Encaissements vs Décaissements
            </span>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch">
            {/* 3 Flux metrics with real proportional bars */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2">
              {/* Recettes */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex flex-col justify-between gap-1.5 min-w-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  Recettes Totales
                </span>
                <p className="text-sm sm:text-base font-black text-emerald-700 font-mono tabular-nums tracking-tight truncate" title={`${formatHTG(netBalance.income)} HTG`}>
                  {Math.round(netBalance.income) > 0 ? '+' : ''}{formatHTG(netBalance.income)} <span className="text-[10px] font-sans font-semibold text-emerald-700/80">HTG</span>
                </p>
                {(totalCollectedWallet > 0 || totalWalletUsed > 0) && (
                  <p className="text-[10px] font-semibold text-purple-700 tabular-nums truncate">
                    {totalWalletUsed > 0
                      ? `Portef. net : ${totalCollectedWallet - totalWalletUsed >= 0 ? '+' : ''}${formatHTG(totalCollectedWallet - totalWalletUsed)} HTG`
                      : `Dont portef. : +${formatHTG(totalCollectedWallet)} HTG`}
                  </p>
                )}
                <div className="h-1.5 w-full bg-emerald-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{ width: `${netBalance.income > 0 ? Math.max(4, (netBalance.income / maxCashflowBar) * 100) : 0}%` }}
                  />
                </div>
              </div>
              
              {/* Dépenses (fix -0 HTG) */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex flex-col justify-between gap-1.5 min-w-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                  Dépenses
                </span>
                <p className="text-sm sm:text-base font-black text-rose-700 font-mono tabular-nums tracking-tight truncate" title={`${formatHTG(netBalance.expenses)} HTG`}>
                  {Math.round(netBalance.expenses) > 0 ? '-' : ''}{formatHTG(netBalance.expenses)} <span className="text-[10px] font-sans font-semibold text-rose-700/80">HTG</span>
                </p>
                <div className="h-1.5 w-full bg-rose-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-rose-500 rounded-full transition-all duration-500"
                    style={{ width: `${netBalance.expenses > 0 ? Math.max(4, (netBalance.expenses / maxCashflowBar) * 100) : 0}%` }}
                  />
                </div>
              </div>
              
              {/* Salaires (fix -0 HTG) */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-slate-100 bg-slate-50/60 flex flex-col justify-between gap-1.5 min-w-0">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                  Salaires Payés
                </span>
                <p className="text-sm sm:text-base font-black text-amber-700 font-mono tabular-nums tracking-tight truncate" title={`${formatHTG(netBalance.salaries)} HTG`}>
                  {Math.round(netBalance.salaries) > 0 ? '-' : ''}{formatHTG(netBalance.salaries)} <span className="text-[10px] font-sans font-semibold text-amber-700/80">HTG</span>
                </p>
                <div className="h-1.5 w-full bg-amber-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all duration-500"
                    style={{ width: `${netBalance.salaries > 0 ? Math.max(4, (netBalance.salaries / maxCashflowBar) * 100) : 0}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Liquidité nette */}
            <div className="lg:col-span-4 min-w-0">
              <div className={`p-2.5 sm:p-3 rounded-xl border ${netBalance.net >= 0 ? 'bg-emerald-50/60 border-emerald-200/80 text-emerald-950' : 'bg-rose-50/50 border-rose-200/80 text-rose-950'} flex flex-col justify-between h-full gap-1`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700 truncate">Liquidité Nette</p>
                  <span className={`text-[9.5px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0 ${netBalance.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {netBalance.net >= 0 ? 'Excédent' : 'Déficit'}
                  </span>
                </div>
                
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p className={`text-base sm:text-lg font-black font-mono tabular-nums tracking-tight ${netBalance.netHTG >= 0 ? 'text-emerald-700' : 'text-rose-700'}`} title={`Solde Gourdes: ${formatHTG(netBalance.netHTG)} HTG`}>
                    {netBalance.netHTG > 0 ? '+' : ''}{formatHTG(netBalance.netHTG)} <span className="text-[10px] font-sans font-bold">HTG</span>
                  </p>
                  {hasUsdCashflow && (
                    <p className={`text-xs font-bold font-mono tabular-nums ${netBalance.netUSD >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {netBalance.netUSD > 0 ? '+' : ''}{formatUSD(netBalance.netUSD)} <span className="text-[9px] font-sans">USD</span>
                    </p>
                  )}
                </div>

                <div className="pt-1 border-t border-slate-200/70 flex items-center justify-between text-[10px] font-medium text-slate-600 tabular-nums">
                  <span>{hasUsdCashflow ? 'Consolidé eq.' : 'Recettes − charges − paie'}</span>
                  <span className={`font-mono font-bold ${netBalance.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {netBalance.net > 0 ? '+' : ''}{formatHTG(netBalance.net)} HTG
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DASHBOARD PREVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className={`bg-white p-3.5 sm:p-4 rounded-2xl shadow-2xs border border-slate-200/80 space-y-3 ${canViewSensitiveStats ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          {canViewSensitiveStats && (
            <>
              {/* Header Recouvrement */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100">
                    <TrendingUp size={14} />
                  </div>
                  <span className="truncate">Recouvrement Institutionnel</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsReevaluationModalOpen(true)}
                  className="flex items-center gap-1.5 text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-xl border border-indigo-200/80 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <Calculator size={13} />
                  <span>Réévaluer</span>
                </button>
              </div>

              {/* Stats Synthèse Recouvrement */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end bg-slate-50/60 p-3 rounded-xl border border-slate-100">
                <div className="sm:col-span-8 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-0.5">
                    <p className="text-[10px] font-bold text-slate-500 tracking-wider uppercase" title={`Objectif ${terminology.tuition}`}>
                      Objectif {terminology.tuition} {isTargetReevaluated ? '(Réévalué)' : '(Brut)'}
                    </p>
                    {isTargetReevaluated && discountedStudents > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                        · {discountedStudents} bourse{discountedStudents > 1 ? 's' : ''} déduite{discountedStudents > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-xl sm:text-2xl font-black text-slate-900 font-mono tabular-nums tracking-tight" title={`${formatHTG(activeExpected)} HTG`}>
                    {loading ? <RefreshCcw className="animate-spin inline-block mt-1" size={16} /> : formatHTG(activeExpected)} <span className="text-xs font-sans font-semibold text-slate-500">HTG{hasUsdRecovery ? ' eq.' : ''}</span>
                  </p>
                  {!loading && hasUsdRecovery && (
                    <div className="flex items-center gap-2 flex-wrap text-[10px] font-semibold text-slate-600 mt-1 tabular-nums">
                      <span>{formatHTG(activeExpectedHTG)} HTG</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-indigo-700">{formatUSD(activeExpectedUSD)} USD</span>
                      {isTargetReevaluated && totalReductionsUSD > 0 && (
                        <span className="text-amber-700">
                          (−{formatUSD(totalReductionsUSD)} USD bourses)
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-4 text-left sm:text-right min-w-0 shrink-0 sm:border-l sm:border-slate-200/70 sm:pl-3">
                  <p className="text-[10px] font-bold text-indigo-600 tracking-wider uppercase">Recouvrement</p>
                  <p className="text-xl sm:text-2xl font-black text-indigo-700 font-mono tabular-nums leading-tight mt-0.5">
                    {activeCollectionRate.toFixed(1)}%
                  </p>
                  {isInventoryEnabled && (
                    <p
                      className="text-[10px] font-semibold text-slate-500 mt-0.5 tabular-nums"
                      title={`Part des ${terminology.students.toLowerCase()} ayant effectué au moins un achat en boutique/fournitures`}
                    >
                      Boutique : <span className="text-amber-700 font-mono font-bold">{economatPenetration.toFixed(1)}%</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Progress Bar & Repères unboxed */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-[11px] font-semibold gap-2 flex-wrap tabular-nums">
                  <span className="text-indigo-700 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />
                    Encaissé : <span className="font-mono font-bold">{formatHTG(totalCollectedTuition)} HTG</span>
                  </span>
                  <span className="text-slate-600 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                    {activeArrears >= 0 ? 'Reste' : 'Excédent'} : <span className="font-mono font-bold">{formatHTG(Math.abs(activeArrears))} HTG</span>
                  </span>
                </div>
                
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/80 p-0.5">
                  <div 
                    className="h-full bg-gradient-to-r from-indigo-500 to-indigo-600 rounded-full transition-all duration-700" 
                    style={{ width: `${activeExpected > 0 ? Math.min(100, (totalCollectedTuition / activeExpected) * 100) : 0}%` }}
                  />
                </div>
              </div>

              {/* Deux cartes métriques alignées sur activeExpected */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="bg-emerald-50/50 rounded-xl p-2.5 sm:p-3 border border-emerald-100/90 overflow-hidden min-w-0 flex flex-col justify-between">
                  <div className="flex items-center gap-1.5 text-emerald-800 mb-1">
                    <CheckCircle size={13} className="shrink-0 text-emerald-600" />
                    <p className="text-[10px] font-bold uppercase tracking-wider truncate">
                      {terminology.tuition} Récoltée
                    </p>
                  </div>
                  <p className="text-base sm:text-lg font-black text-emerald-700 font-mono tabular-nums tracking-tight">
                    {formatHTG(totalCollectedTuition)} <span className="text-[10px] font-sans font-medium text-emerald-800">HTG{hasUsdRecovery ? ' eq.' : ''}</span>
                  </p>
                  {!loading && hasUsdRecovery && (
                    <div className="flex items-center gap-2 mt-1 pt-1 border-t border-emerald-100/70 text-[10px] font-semibold text-emerald-700/80 font-mono tabular-nums">
                      <span>{formatHTG(totalCollectedTuitionHTG)} HTG</span>
                      <span>·</span>
                      <span>{formatUSD(totalCollectedTuitionUSD)} USD</span>
                    </div>
                  )}
                </div>

                <div className="bg-rose-50/50 rounded-xl p-2.5 sm:p-3 border border-rose-100/90 overflow-hidden min-w-0 flex flex-col justify-between">
                  <div className="flex items-center gap-1.5 text-rose-800 mb-1">
                    <AlertCircle size={13} className="shrink-0 text-rose-600" />
                    <p className="text-[10px] font-bold uppercase tracking-wider truncate">
                      {activeArrears >= 0 ? 'Reste à recouvrer' : 'Excédent perçu'}
                    </p>
                  </div>
                  <p className="text-base sm:text-lg font-black text-rose-700 font-mono tabular-nums tracking-tight">
                    {formatHTG(Math.abs(activeArrears))} <span className="text-[10px] font-sans font-medium text-rose-800">HTG{hasUsdRecovery ? ' eq.' : ''}</span>
                  </p>
                  {!loading && hasUsdRecovery && (
                    <div className="flex items-center gap-2 mt-1 pt-1 border-t border-rose-100/70 text-[10px] font-semibold text-rose-700/80 font-mono tabular-nums">
                      <span>{formatHTG(Math.max(0, activeExpectedHTG - totalCollectedTuitionHTG))} HTG</span>
                      <span>·</span>
                      <span>{formatUSD(Math.max(0, activeExpectedUSD - totalCollectedTuitionUSD))} USD</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* RECENT TRANSACTIONS LIST */}
          <div className={canViewSensitiveStats ? 'pt-3 border-t border-slate-100' : ''}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2 min-w-0">
                <ClipboardList size={14} className="text-slate-500 shrink-0" />
                <span className="truncate">Dernières Opérations (Aujourd'hui)</span>
              </h4>
              {canViewSensitiveStats && (
                <button
                  type="button"
                  onClick={() => navigate('/economat/liste')}
                  className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 hover:text-indigo-700 cursor-pointer whitespace-nowrap shrink-0"
                >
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
                    <div key={i} className="flex items-center justify-between p-2 sm:p-2.5 bg-slate-50/60 rounded-xl hover:bg-slate-100/80 border border-slate-100 transition-colors gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${tx.bg || 'bg-indigo-50'} ${tx.color || 'text-indigo-600'} shrink-0`}>
                          <IconComp size={14} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {tx.studentName ? `${tx.studentName} · ${tx.type}` : tx.type}
                          </p>
                          <p className="text-[10px] font-medium text-slate-500 truncate">{formattedTime} · {tx.method}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <p className="text-xs sm:text-sm font-bold text-slate-900 font-mono tabular-nums whitespace-nowrap">
                          +{tx.currency === 'USD' ? formatUSD(tx.currencyAmount || 0) : formatHTG(tx.currencyAmount || tx.amount)} {tx.currency || 'HTG'}
                        </p>
                        {tx.currency === 'USD' && (
                          <p className="text-[9px] text-slate-500 font-medium tabular-nums">({formatHTG(tx.amount)} HTG eq.)</p>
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
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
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
            </div>

            <div className="space-y-1.5">
              {[
                {
                  label: `${terminology.students} sans versement`,
                  count: loading ? '...' : `${criticalDelays} ${criticalDelays > 1 ? 'dossiers' : 'dossier'}`,
                  color: criticalDelays > 0 ? 'text-rose-700' : 'text-emerald-700',
                  bgBadge: criticalDelays > 0 ? 'bg-rose-50 border-rose-200/70' : 'bg-emerald-50 border-emerald-200/70',
                  path: '/economat/suivi'
                },
                {
                  label: 'Réévaluations validées',
                  count: loading ? '...' : `${discountedStudents} ${discountedStudents > 1 ? 'dossiers' : 'dossier'}`,
                  color: 'text-amber-700',
                  bgBadge: 'bg-amber-50 border-amber-200/70',
                  path: '/economat/rapport-reductions'
                },
                {
                  label: 'Paiements en attente',
                  count: loading ? '...' : `${pendingPayments} ${pendingPayments > 1 ? 'opérations' : 'opération'}`,
                  color: pendingPayments > 0 ? 'text-indigo-700' : 'text-slate-600',
                  bgBadge: pendingPayments > 0 ? 'bg-indigo-50 border-indigo-200/70' : 'bg-slate-100 border-slate-200/70',
                  path: '/economat/liste',
                  state: { filterStatus: 'En attente' }
                },
              ].map((item, i) => (
                <button
                  type="button"
                  key={i}
                  onClick={() => navigate(item.path, { state: item.state })}
                  className="w-full flex justify-between items-center px-3 py-2 bg-slate-50/70 border border-slate-200/70 rounded-xl cursor-pointer hover:bg-slate-100/80 transition-all group text-left"
                >
                  <span className="text-xs font-semibold text-slate-700 truncate pr-2">{item.label}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md border tabular-nums whitespace-nowrap ${item.bgBadge} ${item.color}`}>
                      {item.count}
                    </span>
                    <ArrowUpRight size={13} className="text-slate-400 group-hover:text-slate-700 transition-colors" />
                  </div>
                </button>
              ))}
            </div>
          </div>
          
          <button 
            type="button"
            onClick={() => navigate('/economat/suivi')}
            className="w-full mt-1 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            <ArrowRight size={14} />
            <span>Rapport de Solvabilité</span>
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
                await fetchFinanceData(true);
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
        activeYearLabel={targetContextYear?.label}
        studentLabel={terminology.student}
        onNavigateStudent={(studentId) => navigate(`/eleves/${studentId}`)}
        onOpenClosureModal={() => setIsClosureModalOpen(true)}
      />
    </div>
  );
};

export default FinanceHub;