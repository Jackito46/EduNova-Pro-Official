import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  DollarSign,
  ShieldCheck,
  AlertTriangle,
  Receipt,
  CheckCircle2,
  Printer,
  Copy,
  Check,
  ArrowLeft,
  ArrowRightLeft,
  Search,
  Calculator,
  FileCheck2,
  RefreshCcw,
  Users,
  Eye,
  Info,
  Building2,
  RotateCcw,
  Lock,
  Settings,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import { formatStudentName } from '../utils/formatters';
import { computeFeeCategoryBalance } from '../utils/financeCalculations';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import {
  getAcademicYearScope,
  getStudentYearDiscount,
  isAcademicYearBefore,
  sortAcademicYearsChronologically,
} from '../utils/academicYearScope';
import {
  canAccessAllCampuses as checkCanAccessAllCampuses,
  isSchoolExecutiveRole,
  resolveEffectiveCampusId,
  shouldIncludeUntaggedCampusRows,
} from '../utils/campusScope';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { SelectPill } from './SelectPill';
import { TablePagination } from './TablePagination';

interface StudentCurrencyDiagnosticViewProps {
  user?: UserProfile;
}

interface ReceiptAuditItem {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  date: string;
  rawDate: string;
  ref: string;
  categoryLabel: string;
  originalCurrency: string;
  originalAmount: number;
  appliedRate: number | null;
  sealedHTG: number;
  currentRateValueHTG: number;
  deltaHTG: number;
  paymentMethod: string;
}

interface StudentDiagnosticRow {
  studentId: string;
  matricule: string;
  fullName: string;
  classId: string;
  className: string;
  isReturning: boolean;
  hasForeignCurrencyFees: boolean;
  plannedHTGRaw: number;
  plannedUSD: number;
  grossPlannedHTG: number;
  discountAppliedHTG: number;
  discountLabel: string;
  additionHTG: number;
  theoreticalDueHTG: number;
  sealedEngagementHTG: number;
  auditDeltaHTG: number;
  paidHTGEquiv: number;
  paidHTGDirect: number;
  paidUSDDirect: number;
  remainingHTGEquiv: number;
  remainingHTGDirect: number;
  remainingUSDDirect: number;
  isFullySettled: boolean;
  auditStatus: 'VARIANCE' | 'SETTLED' | 'OUTSTANDING';
  receipts: ReceiptAuditItem[];
  categories: {
    label: string;
    plannedHTG: number;
    plannedUSD: number;
    theoreticalHTG: number;
    sealedEngagementHTG: number;
    paidHTGEquiv: number;
    remainingHTGEquiv: number;
    isPaid: boolean;
  }[];
}

type DiagnosticTab = 'registry' | 'student' | 'receipts' | 'rules' | 'simulator';
type AuditFilter = 'ALL' | 'VARIANCE' | 'SETTLED' | 'OUTSTANDING';

const roundMoney = (val: number) => Math.round(Number.isFinite(val) ? val : 0);

const isCampaignPayment = (p: any, activeCampaigns: any[]): boolean => {
  const ft = String(p.fee_type || '').toUpperCase();
  const tp = String(p.type || '').toUpperCase();
  const nat = String(p.nature || p.type || p.fee_type || p.description || '').toLowerCase();
  if (ft === 'CREDIT_PORTEFEUILLE' || tp === 'CREDIT_PORTEFEUILLE' || nat.includes('portefeuille')) {
    return false;
  }
  return Boolean(
    p.ad_hoc_campaign_id ||
      p.campaign_id ||
      ft === 'AD_HOC' ||
      ft === 'CAMPAGNE' ||
      ft === 'CAMPAIGN' ||
      String(p.rubrique || '').toLowerCase().includes('campagne') ||
      nat.includes('campagne') ||
      nat.includes('parascolaire') ||
      p.campaign?.id ||
      activeCampaigns.some((c: any) => {
        const campName = String(c.name || '').toLowerCase();
        return Boolean(
          campName &&
            nat &&
            (nat.includes(campName) || (campName.includes('assurance') && nat.includes('assurance')))
        );
      })
  );
};

const isAdmissionPayment = (p: any): boolean => {
  const text = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
  return (
    text.includes('inscri') ||
    text.includes('admiss') ||
    text.includes('reinscri') ||
    text.includes('réinscri') ||
    text.includes('entree') ||
    text.includes('entrée')
  );
};

const isMiscPayment = (p: any): boolean => {
  const text = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
  return text.includes('divers');
};

export const StudentCurrencyDiagnosticView: React.FC<StudentCurrencyDiagnosticViewProps> = ({ user }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    school,
    terminology,
    currentCampusId,
    campuses,
    activeAcademicYear,
    selectedAcademicYear,
  } = useSchool();

  const isMultiCurrencyEnabled = Boolean(school?.global_settings?.multi_currency_enabled);
  const configuredPrimary = school?.global_settings?.primary_currency || 'HTG';
  const configuredSecondary =
    school?.global_settings?.secondary_currency || (configuredPrimary === 'HTG' ? 'USD' : 'HTG');
  const currencyPairLabel = `${configuredPrimary} ↔ ${configuredSecondary}`;
  const isExecutive = isSchoolExecutiveRole(user);

  const hasMultipleCampuses = Array.isArray(campuses) && campuses.length > 1;
  const canSwitchCampus = checkCanAccessAllCampuses(user, campuses);
  const lockedCampusId = !canSwitchCampus ? (user?.campus_id || null) : null;

  const [selectedCampusFilterId, setSelectedCampusFilterId] = useState<string>(
    lockedCampusId || currentCampusId || 'all'
  );

  useEffect(() => {
    if (lockedCampusId) {
      setSelectedCampusFilterId(lockedCampusId);
    } else if (canSwitchCampus) {
      setSelectedCampusFilterId(currentCampusId || 'all');
    }
  }, [lockedCampusId, canSwitchCampus, currentCampusId]);

  const effectiveCampusId = useMemo(
    () => resolveEffectiveCampusId(user, selectedCampusFilterId, campuses),
    [user, selectedCampusFilterId, campuses]
  );

  const allowUntaggedCampus = useMemo(
    () => shouldIncludeUntaggedCampusRows(effectiveCampusId, campuses),
    [effectiveCampusId, campuses]
  );

  const activeCampusLabel = useMemo(() => {
    if (!effectiveCampusId) return hasMultipleCampuses ? 'Tous les Campus' : 'Campus Principal';
    return campuses.find((c) => c.id === effectiveCampusId)?.name || 'Campus Principal';
  }, [effectiveCampusId, hasMultipleCampuses, campuses]);

  const queryStudentId = searchParams.get('student_id') || '';

  const [activeTab, setActiveTab] = useState<DiagnosticTab>(queryStudentId ? 'student' : 'registry');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Raw DB state
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>(
    selectedAcademicYear?.id || activeAcademicYear?.id || ''
  );
  const [classesData, setClassesData] = useState<any[]>([]);
  const [studentsData, setStudentsData] = useState<any[]>([]);
  const [enrollmentsData, setEnrollmentsData] = useState<any[]>([]);
  const [feePlansData, setFeePlansData] = useState<any[]>([]);
  const [paymentsData, setPaymentsData] = useState<any[]>([]);
  const [adHocFeesData, setAdHocFeesData] = useState<any[]>([]);
  const [schoolConfiguredRate, setSchoolConfiguredRate] = useState<number>(
    Number(school?.exchange_rate || 135)
  );
  const [exchangeRate, setExchangeRate] = useState<number>(
    Number(school?.exchange_rate || 135)
  );
  const hasInitializedRateRef = useRef<boolean>(false);
  const reqIdRef = useRef<number>(0);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(queryStudentId);
  const [receiptScope, setReceiptScope] = useState<'SCHOOL' | 'STUDENT'>('SCHOOL');
  const [registryPage, setRegistryPage] = useState<number>(1);
  const [registryPerPage, setRegistryPerPage] = useState<number>(25);
  const [receiptsPage, setReceiptsPage] = useState<number>(1);
  const [receiptsPerPage, setReceiptsPerPage] = useState<number>(25);

  // Interactive FX Simulator State
  const [simUsdTarget, setSimUsdTarget] = useState<number>(200);
  const [simUsdPaid1, setSimUsdPaid1] = useState<number>(80);
  const [simUsdRate1, setSimUsdRate1] = useState<number>(135);

  useEffect(() => {
    const preferredId = selectedAcademicYear?.id || activeAcademicYear?.id || '';
    if (preferredId) setSelectedYearId(preferredId);
  }, [selectedAcademicYear?.id, activeAcademicYear?.id]);

  const loadDiagnosticData = useCallback(
    async (silent = false) => {
      if (!user?.school_id || !isMultiCurrencyEnabled) {
        setLoading(false);
        return;
      }
      const reqId = ++reqIdRef.current;
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        let studentsQuery = supabase
          .from('students')
          .select(
            'id, reference_number, first_name, last_name, status, class_id, campus_id, discount_amount, discount_label, is_foreign'
          )
          .eq('school_id', user.school_id);

        if (effectiveCampusId && !allowUntaggedCampus) {
          studentsQuery = studentsQuery.eq('campus_id', effectiveCampusId);
        } else if (effectiveCampusId && allowUntaggedCampus) {
          studentsQuery = studentsQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
        }

        let paymentsQuery = supabase
          .from('payments')
          .select(
            'id, student_id, amount, amount_htg_equivalent, amount_usd_equivalent, currency, exchange_rate_applied, payment_method, status, moncash_status, fee_type, nature, description, receipt_number, reference_number, transaction_reference, ad_hoc_campaign_id, academic_year_id, campus_id, created_at, payment_date, campaign:ad_hoc_campaigns(id, name, currency, amount)'
          )
          .eq('school_id', user.school_id)
          .order('created_at', { ascending: false });

        if (effectiveCampusId && !allowUntaggedCampus) {
          paymentsQuery = paymentsQuery.eq('campus_id', effectiveCampusId);
        } else if (effectiveCampusId && allowUntaggedCampus) {
          paymentsQuery = paymentsQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
        }

        let classesQuery = supabase
          .from('classes')
          .select('id, name, campus_id')
          .eq('school_id', user.school_id)
          .order('name', { ascending: true });

        if (effectiveCampusId && !allowUntaggedCampus) {
          classesQuery = classesQuery.eq('campus_id', effectiveCampusId);
        } else if (effectiveCampusId && allowUntaggedCampus) {
          classesQuery = classesQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
        }

        const [
          yearsRes,
          classesRes,
          studentsRes,
          enrollmentsRes,
          plansRes,
          paymentsRes,
          adHocRes,
          rateRes,
        ] = await Promise.all([
          supabase
            .from('academic_years')
            .select('id, label, start_date, end_date, status, is_active, created_at')
            .eq('school_id', user.school_id),
          classesQuery,
          studentsQuery,
          supabase
            .from('enrollments')
            .select('student_id, academic_year_id, class_id, tuition_discount, tuition_addition')
            .eq('school_id', user.school_id),
          supabase.from('fee_plans').select('*').eq('school_id', user.school_id),
          paymentsQuery,
          supabase
            .from('student_ad_hoc_fees')
            .select(
              'id, student_id, custom_amount, adjustment_reason, campaign:ad_hoc_campaigns!campaign_id(id, name, amount, currency, academic_year_id)'
            )
            .eq('school_id', user.school_id),
          supabase
            .from('exchange_rates')
            .select('*')
            .eq('school_id', user.school_id)
            .order('effective_date', { ascending: false })
            .limit(1),
        ]);

        if (reqId !== reqIdRef.current) return;

        const sortedYears = sortAcademicYearsChronologically(yearsRes.data || []);
        setAcademicYears(sortedYears);
        setSelectedYearId((prev) => {
          if (prev && sortedYears.some((y: any) => y.id === prev)) return prev;
          const preferred = selectedAcademicYear || activeAcademicYear;
          if (preferred?.id && sortedYears.some((y: any) => y.id === preferred.id)) {
            return preferred.id;
          }
          const active =
            sortedYears.find((y: any) => y.is_active || y.status === 'ACTIVE') ||
            sortedYears[sortedYears.length - 1];
          return active?.id || '';
        });

        setClassesData(classesRes.data || []);
        setStudentsData(studentsRes.data || []);
        setEnrollmentsData(enrollmentsRes.data || []);
        setFeePlansData(plansRes.data || []);
        setPaymentsData(paymentsRes.data || []);
        setAdHocFeesData(adHocRes.data || []);

        const latestRate = Number(
          rateRes.data?.[0]?.rate_usd_to_htg ||
            rateRes.data?.[0]?.rate ||
            school?.exchange_rate ||
            135
        );
        if (latestRate > 0) {
          setSchoolConfiguredRate(latestRate);
          if (!hasInitializedRateRef.current) {
            setExchangeRate(latestRate);
            setSimUsdRate1(Math.max(50, Math.round(latestRate - 5)));
            hasInitializedRateRef.current = true;
          }
        }
      } catch (err) {
        if (reqId !== reqIdRef.current) return;
        console.error('Erreur chargement Diagnostic Barème & Devises:', err);
        toast.error('Impossible de charger les données de diagnostic.');
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      user?.school_id,
      isMultiCurrencyEnabled,
      effectiveCampusId,
      allowUntaggedCampus,
      selectedAcademicYear?.id,
      activeAcademicYear?.id,
      school?.exchange_rate,
    ]
  );

  useEffect(() => {
    loadDiagnosticData(false);
  }, [loadDiagnosticData]);

  useEffect(() => {
    if (queryStudentId) {
      setSelectedStudentId(queryStudentId);
      setActiveTab('student');
    }
  }, [queryStudentId]);

  const effectiveYear = useMemo(() => {
    return (
      academicYears.find((y) => y.id === selectedYearId) ||
      selectedAcademicYear ||
      activeAcademicYear ||
      academicYears.find((y) => y.is_active || y.status === 'ACTIVE') ||
      academicYears[academicYears.length - 1] ||
      null
    );
  }, [academicYears, selectedYearId, selectedAcademicYear, activeAcademicYear]);

  const targetYearId = effectiveYear?.id || '';

  const yearScope = useMemo(
    () => getAcademicYearScope(academicYears, effectiveYear),
    [academicYears, effectiveYear]
  );

  // Strictly scoped fee plans (never leak another session's plans into a fresh year!)
  const activePlansForYear = useMemo(() => {
    if (!targetYearId) return feePlansData;
    return feePlansData.filter((p) => {
      if (p.academic_year_id) return p.academic_year_id === targetYearId;
      return yearScope.allowUntaggedLegacy;
    });
  }, [feePlansData, targetYearId, yearScope.allowUntaggedLegacy]);

  const validSchoolPayments = useMemo(
    () => paymentsData.filter((p) => isPaymentCompleted(p) && !isWalletDeposit(p)),
    [paymentsData]
  );

  const hasForeignCurrencyData = useMemo(() => {
    const planHasUsd = activePlansForYear.some(
      (p) =>
        Number(p.inscription_fee_usd || 0) > 0 ||
        Number(p.reenrollment_fee_usd || 0) > 0 ||
        Number(p.tuition_fee_usd || 0) > 0 ||
        (p.is_misc_mandatory && Number(p.misc_fee_usd || 0) > 0)
    );
    const campaignHasUsd = adHocFeesData.some((f) => {
      const c = Array.isArray(f.campaign) ? f.campaign[0] : f.campaign;
      if (!c) return false;
      if (targetYearId && c.academic_year_id && c.academic_year_id !== targetYearId) return false;
      const amt =
        f.custom_amount !== null && f.custom_amount !== undefined
          ? Number(f.custom_amount)
          : Number(c.amount || 0);
      return c.currency === 'USD' && amt > 0;
    });
    const paymentHasUsd = validSchoolPayments.some((p) => {
      if (targetYearId && p.academic_year_id && p.academic_year_id !== targetYearId) return false;
      return p.currency === 'USD';
    });
    return planHasUsd || campaignHasUsd || paymentHasUsd;
  }, [activePlansForYear, adHocFeesData, validSchoolPayments, targetYearId]);

  const activeRate = exchangeRate > 0 ? exchangeRate : schoolConfiguredRate || 135;

  const ratePresets = useMemo(() => {
    const base = Math.round(schoolConfiguredRate || 135);
    return Array.from(new Set([Math.max(50, base - 5), base, base + 5]));
  }, [schoolConfiguredRate]);

  // Reset pagination & stale class filter when campus/session/filters change
  useEffect(() => {
    if (classFilter !== 'ALL' && !classesData.some((c) => c.id === classFilter)) {
      setClassFilter('ALL');
    }
  }, [classesData, classFilter]);

  useEffect(() => {
    setRegistryPage(1);
    setReceiptsPage(1);
  }, [searchTerm, classFilter, auditFilter, effectiveCampusId, targetYearId, receiptScope]);

  // Consolidated rows (strictly scoped by school, campus, and academic session)
  const studentRows = useMemo<StudentDiagnosticRow[]>(() => {
    if (!studentsData.length || !isMultiCurrencyEnabled) return [];

    const classesMap = new Map<string, string>();
    classesData.forEach((c) => classesMap.set(c.id, c.name));

    const plansMap = new Map<string, any>();
    activePlansForYear.forEach((p) => plansMap.set(p.class_id, p));

    const enrollmentsByStudent = new Map<string, any[]>();
    enrollmentsData.forEach((e) => {
      const list = enrollmentsByStudent.get(e.student_id) || [];
      list.push(e);
      enrollmentsByStudent.set(e.student_id, list);
    });

    const paymentsByStudent = new Map<string, any[]>();
    validSchoolPayments.forEach((p) => {
      if (!p.student_id) return;
      const list = paymentsByStudent.get(p.student_id) || [];
      list.push(p);
      paymentsByStudent.set(p.student_id, list);
    });

    const adHocByStudent = new Map<string, any[]>();
    adHocFeesData.forEach((fee) => {
      const camp = Array.isArray(fee.campaign) ? fee.campaign[0] : fee.campaign;
      if (!camp) return;
      if (targetYearId && camp.academic_year_id && camp.academic_year_id !== targetYearId) return;
      const list = adHocByStudent.get(fee.student_id) || [];
      list.push({ ...camp, custom_amount: fee.custom_amount, adjustment_reason: fee.adjustment_reason });
      adHocByStudent.set(fee.student_id, list);
    });

    const enrolledInTargetIds = new Set(
      enrollmentsData
        .filter((e) => !targetYearId || e.academic_year_id === targetYearId)
        .map((e) => e.student_id)
    );

    // Strictly isolate new sessions: never pull unenrolled students from closed sessions
    const cohortStudents =
      enrolledInTargetIds.size > 0
        ? studentsData.filter((s) => enrolledInTargetIds.has(s.id))
        : yearScope.isInitialOrSoleYear
          ? studentsData.filter((s) => s.status === 'Actif' || s.status === 'ACTIVE' || !s.status)
          : [];

    const rows: StudentDiagnosticRow[] = cohortStudents.map((student) => {
      const stuEnrollments = enrollmentsByStudent.get(student.id) || [];
      const currentEnrollment = targetYearId
        ? stuEnrollments.find((e) => e.academic_year_id === targetYearId) || null
        : stuEnrollments[0] || null;

      // Chronological check: only strictly earlier sessions qualify as Réinscription
      const hasPreviousEnrollment = stuEnrollments.some((e) => {
        if (!e?.academic_year_id || e.academic_year_id === targetYearId) return false;
        const yrObj = academicYears.find((y) => y.id === e.academic_year_id);
        return Boolean(yrObj && effectiveYear && isAcademicYearBefore(yrObj, effectiveYear));
      });

      const effectiveClassId = currentEnrollment?.class_id || student.class_id || '';
      const plan = plansMap.get(effectiveClassId) || null;
      const className =
        classesMap.get(effectiveClassId) ||
        classesMap.get(student.class_id) ||
        plan?.class_name ||
        'Non classé';

      const formatted = formatStudentName(student.last_name, student.first_name);
      const studentActiveCampaigns = adHocByStudent.get(student.id) || [];

      const allStuPayments = paymentsByStudent.get(student.id) || [];
      const yearPayments = allStuPayments.filter((p) => {
        if (!targetYearId) return true;
        if (p.academic_year_id === targetYearId) return true;
        if (!p.academic_year_id) return yearScope.allowUntaggedLegacy && !hasPreviousEnrollment;
        return false;
      });

      const admissionPayments = yearPayments.filter(
        (p) => !isCampaignPayment(p, studentActiveCampaigns) && isAdmissionPayment(p)
      );
      const campaignPayments = yearPayments.filter((p) => isCampaignPayment(p, studentActiveCampaigns));
      const miscPayments = yearPayments.filter(
        (p) => !isCampaignPayment(p, studentActiveCampaigns) && !isAdmissionPayment(p) && isMiscPayment(p)
      );
      const tuitionPayments = yearPayments.filter(
        (p) => !isCampaignPayment(p, studentActiveCampaigns) && !isAdmissionPayment(p) && !isMiscPayment(p)
      );

      const admHTG = plan
        ? hasPreviousEnrollment
          ? Number(plan.reenrollment_fee || 0)
          : Number(plan.inscription_fee || 0)
        : 0;
      const admUSD = plan
        ? hasPreviousEnrollment
          ? Number(plan.reenrollment_fee_usd || 0)
          : Number(plan.inscription_fee_usd || 0)
        : 0;

      const rawPlanTuitionHTG = plan
        ? student.is_foreign && plan.foreign_tuition_fee
          ? Number(plan.foreign_tuition_fee)
          : Number(plan.tuition_fee || 0)
        : 0;
      const tuitionAddition = Number(currentEnrollment?.tuition_addition || 0);
      const tuitionHTG = rawPlanTuitionHTG + tuitionAddition;
      const tuitionUSD = plan ? Number(plan.tuition_fee_usd || 0) : 0;

      const miscHTG = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
      const miscUSD = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;

      let campHTG = 0;
      let campUSD = 0;
      studentActiveCampaigns.forEach((c) => {
        const req =
          c.custom_amount !== null && c.custom_amount !== undefined
            ? Number(c.custom_amount)
            : Number(c.amount || 0);
        if (c.currency === 'USD') campUSD += req;
        else campHTG += req;
      });

      const resolvedDiscount = getStudentYearDiscount({
        student,
        enrollment: currentEnrollment || null,
        yearScope,
        targetYearId,
        schoolGlobalSettings: (school as any)?.global_settings,
      });
      const totalDiscountRaw = resolvedDiscount.amount;
      const discountLabel = resolvedDiscount.label || (totalDiscountRaw > 0 ? 'Bourse / Réduction' : '');
      const labelLower = discountLabel.toLowerCase();
      const isCompleteScholarship = Boolean(
        resolvedDiscount.regime === 'complete' ||
          labelLower.includes('complète') ||
          labelLower.includes('complete') ||
          labelLower.includes('sociale') ||
          labelLower.includes('intégrale')
      );

      const tuitionTheoreticalGross = tuitionHTG + tuitionUSD * activeRate;
      const miscTheoreticalGross = miscHTG + miscUSD * activeRate;

      const tuitionDiscountApplied = Math.min(tuitionTheoreticalGross, totalDiscountRaw);
      let miscDiscountApplied = 0;
      if (isCompleteScholarship && totalDiscountRaw > tuitionDiscountApplied) {
        miscDiscountApplied = Math.min(miscTheoreticalGross, totalDiscountRaw - tuitionDiscountApplied);
      }

      const admBreakdown = computeFeeCategoryBalance(admHTG, admUSD, admissionPayments, activeRate, 0);
      const tuitionBreakdown = computeFeeCategoryBalance(
        tuitionHTG,
        tuitionUSD,
        tuitionPayments,
        activeRate,
        tuitionDiscountApplied
      );
      const miscBreakdown = computeFeeCategoryBalance(
        miscHTG,
        miscUSD,
        miscPayments,
        activeRate,
        miscDiscountApplied
      );
      const campBreakdown = computeFeeCategoryBalance(campHTG, campUSD, campaignPayments, activeRate, 0);

      const plannedHTGRaw = admHTG + rawPlanTuitionHTG + miscHTG + campHTG;
      const plannedUSD = admUSD + tuitionUSD + miscUSD + campUSD;
      const grossPlannedHTG = roundMoney(plannedHTGRaw + plannedUSD * activeRate);

      const admTheoretical = roundMoney(admHTG + admUSD * activeRate);
      const tuitionTheoretical = roundMoney(Math.max(0, tuitionTheoreticalGross - tuitionDiscountApplied));
      const miscTheoretical = roundMoney(Math.max(0, miscTheoreticalGross - miscDiscountApplied));
      const campTheoretical = roundMoney(campHTG + campUSD * activeRate);

      const theoreticalDueHTG = admTheoretical + tuitionTheoretical + miscTheoretical + campTheoretical;

      const sealedEngagementHTG = roundMoney(
        admBreakdown.effectiveDueHTG +
          tuitionBreakdown.effectiveDueHTG +
          miscBreakdown.effectiveDueHTG +
          campBreakdown.effectiveDueHTG
      );

      const paidHTGEquiv = roundMoney(
        admBreakdown.paidHTGEquiv +
          tuitionBreakdown.paidHTGEquiv +
          miscBreakdown.paidHTGEquiv +
          campBreakdown.paidHTGEquiv
      );

      const paidHTGDirect = roundMoney(
        admBreakdown.paidHTGDirect +
          tuitionBreakdown.paidHTGDirect +
          miscBreakdown.paidHTGDirect +
          campBreakdown.paidHTGDirect
      );

      const paidUSDDirect =
        Math.round(
          (admBreakdown.paidUSDDirect +
            tuitionBreakdown.paidUSDDirect +
            miscBreakdown.paidUSDDirect +
            campBreakdown.paidUSDDirect) *
            100
        ) / 100;

      const remainingHTGDirect =
        (admBreakdown.isPaid ? 0 : admBreakdown.remainingHTG) +
        (tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingHTG) +
        (miscBreakdown.isPaid ? 0 : miscBreakdown.remainingHTG) +
        (campBreakdown.isPaid ? 0 : campBreakdown.remainingHTG);

      const remainingUSDDirect =
        Math.round(
          ((admBreakdown.isPaid ? 0 : admBreakdown.remainingUSD) +
            (tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingUSD) +
            (miscBreakdown.isPaid ? 0 : miscBreakdown.remainingUSD) +
            (campBreakdown.isPaid ? 0 : campBreakdown.remainingUSD)) *
            100
        ) / 100;

      const remainingHTGEquiv = roundMoney(
        (admBreakdown.isPaid ? 0 : admBreakdown.remainingHTGEquiv) +
          (tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingHTGEquiv) +
          (miscBreakdown.isPaid ? 0 : miscBreakdown.remainingHTGEquiv) +
          (campBreakdown.isPaid ? 0 : campBreakdown.remainingHTGEquiv)
      );

      const isFullySettled =
        (remainingHTGDirect <= 0 && remainingUSDDirect <= 0) || remainingHTGEquiv <= 50;

      const auditDeltaHTG = theoreticalDueHTG - sealedEngagementHTG;
      const auditStatus: StudentDiagnosticRow['auditStatus'] =
        Math.abs(auditDeltaHTG) > 0 ? 'VARIANCE' : isFullySettled ? 'SETTLED' : 'OUTSTANDING';

      const receipts: ReceiptAuditItem[] = yearPayments.map((p) => {
        const isUsd = p.currency === 'USD';
        const rawAmt = Number(p.amount || 0);
        const sealedHTG = roundMoney(
          Number(p.amount_htg_equivalent || 0) ||
            (isUsd ? rawAmt * Number(p.exchange_rate_applied || activeRate) : rawAmt)
        );
        const appliedRate = isUsd
          ? Number(p.exchange_rate_applied || (rawAmt > 0 ? sealedHTG / rawAmt : activeRate))
          : p.exchange_rate_applied
            ? Number(p.exchange_rate_applied)
            : null;

        const currentRateValueHTG = isUsd ? roundMoney(rawAmt * activeRate) : sealedHTG;
        const deltaHTG = isUsd ? currentRateValueHTG - sealedHTG : 0;

        let categoryLabel = terminology.tuition;
        if (isCampaignPayment(p, studentActiveCampaigns)) {
          categoryLabel = p.campaign?.name ? `Campagne : ${p.campaign.name}` : 'Campagne';
        } else if (isAdmissionPayment(p)) {
          categoryLabel = hasPreviousEnrollment ? 'Réinscription' : 'Inscription';
        } else if (isMiscPayment(p)) {
          categoryLabel = 'Frais Divers';
        }

        const dt = p.payment_date || p.created_at;
        return {
          id: p.id,
          studentId: student.id,
          studentName: formatted.fullName,
          className,
          date: dt ? new Date(dt).toLocaleDateString('fr-FR') : '—',
          rawDate: dt || '',
          ref: p.receipt_number || p.reference_number || p.transaction_reference || p.id.slice(0, 8).toUpperCase(),
          categoryLabel,
          originalCurrency: isUsd ? 'USD' : 'HTG',
          originalAmount: rawAmt,
          appliedRate: appliedRate ? Math.round(appliedRate * 100) / 100 : null,
          sealedHTG,
          currentRateValueHTG,
          deltaHTG,
          paymentMethod: p.payment_method || 'Cash',
        };
      });

      const categories = [
        {
          label: hasPreviousEnrollment ? 'Réinscription' : 'Inscription',
          plannedHTG: admHTG,
          plannedUSD: admUSD,
          theoreticalHTG: admTheoretical,
          sealedEngagementHTG: roundMoney(admBreakdown.effectiveDueHTG),
          paidHTGEquiv: roundMoney(admBreakdown.paidHTGEquiv),
          remainingHTGEquiv: admBreakdown.isPaid ? 0 : roundMoney(admBreakdown.remainingHTGEquiv),
          isPaid: admBreakdown.isPaid,
        },
        {
          label: terminology.tuition,
          plannedHTG: tuitionHTG,
          plannedUSD: tuitionUSD,
          theoreticalHTG: tuitionTheoretical,
          sealedEngagementHTG: roundMoney(tuitionBreakdown.effectiveDueHTG),
          paidHTGEquiv: roundMoney(tuitionBreakdown.paidHTGEquiv),
          remainingHTGEquiv: tuitionBreakdown.isPaid ? 0 : roundMoney(tuitionBreakdown.remainingHTGEquiv),
          isPaid: tuitionBreakdown.isPaid,
        },
        {
          label: 'Frais Divers',
          plannedHTG: miscHTG,
          plannedUSD: miscUSD,
          theoreticalHTG: miscTheoretical,
          sealedEngagementHTG: roundMoney(miscBreakdown.effectiveDueHTG),
          paidHTGEquiv: roundMoney(miscBreakdown.paidHTGEquiv),
          remainingHTGEquiv: miscBreakdown.isPaid ? 0 : roundMoney(miscBreakdown.remainingHTGEquiv),
          isPaid: miscBreakdown.isPaid,
        },
        {
          label: 'Campagnes',
          plannedHTG: campHTG,
          plannedUSD: campUSD,
          theoreticalHTG: campTheoretical,
          sealedEngagementHTG: roundMoney(campBreakdown.effectiveDueHTG),
          paidHTGEquiv: roundMoney(campBreakdown.paidHTGEquiv),
          remainingHTGEquiv: campBreakdown.isPaid ? 0 : roundMoney(campBreakdown.remainingHTGEquiv),
          isPaid: campBreakdown.isPaid,
        },
      ].filter((c) => c.plannedHTG > 0 || c.plannedUSD > 0 || c.sealedEngagementHTG > 0 || c.paidHTGEquiv > 0);

      return {
        studentId: student.id,
        matricule: student.reference_number || student.id.slice(0, 8).toUpperCase(),
        fullName: formatted.fullName,
        classId: effectiveClassId,
        className,
        isReturning: hasPreviousEnrollment,
        hasForeignCurrencyFees: plannedUSD > 0 || yearPayments.some((p) => p.currency === 'USD'),
        plannedHTGRaw,
        plannedUSD,
        grossPlannedHTG,
        discountAppliedHTG: roundMoney(tuitionDiscountApplied + miscDiscountApplied),
        discountLabel,
        additionHTG: roundMoney(tuitionAddition),
        theoreticalDueHTG,
        sealedEngagementHTG,
        auditDeltaHTG,
        paidHTGEquiv,
        paidHTGDirect,
        paidUSDDirect,
        remainingHTGEquiv,
        remainingHTGDirect,
        remainingUSDDirect,
        isFullySettled,
        auditStatus,
        receipts,
        categories,
      };
    });

    rows.sort((a, b) => {
      const varDiff = Math.abs(b.auditDeltaHTG) - Math.abs(a.auditDeltaHTG);
      if (varDiff !== 0) return varDiff;
      return a.fullName.localeCompare(b.fullName, 'fr');
    });

    return rows;
  }, [
    studentsData,
    isMultiCurrencyEnabled,
    classesData,
    activePlansForYear,
    enrollmentsData,
    validSchoolPayments,
    adHocFeesData,
    targetYearId,
    yearScope,
    academicYears,
    effectiveYear,
    activeRate,
    school,
    terminology.tuition,
  ]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return studentRows.filter((row) => {
      if (classFilter !== 'ALL' && row.classId !== classFilter) return false;
      if (auditFilter === 'VARIANCE' && Math.abs(row.auditDeltaHTG) === 0) return false;
      if (auditFilter === 'SETTLED' && !row.isFullySettled) return false;
      if (auditFilter === 'OUTSTANDING' && row.isFullySettled) return false;
      if (q) {
        const hay = `${row.fullName} ${row.matricule} ${row.className}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [studentRows, searchTerm, classFilter, auditFilter]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.theoreticalHTG += r.theoreticalDueHTG;
        acc.sealedEngagementHTG += r.sealedEngagementHTG;
        acc.varianceHTG += r.auditDeltaHTG;
        acc.paidHTG += r.paidHTGEquiv;
        acc.remainingHTG += r.remainingHTGEquiv;
        acc.plannedUSD += r.plannedUSD;
        acc.paidUSD += r.paidUSDDirect;
        if (Math.abs(r.auditDeltaHTG) > 0) acc.varianceCount += 1;
        if (r.isFullySettled) acc.settledCount += 1;
        return acc;
      },
      {
        theoreticalHTG: 0,
        sealedEngagementHTG: 0,
        varianceHTG: 0,
        paidHTG: 0,
        remainingHTG: 0,
        plannedUSD: 0,
        paidUSD: 0,
        varianceCount: 0,
        settledCount: 0,
      }
    );
  }, [filteredRows]);

  const selectedStudent = useMemo<StudentDiagnosticRow | null>(() => {
    if (!studentRows.length) return null;
    if (selectedStudentId) {
      const found = studentRows.find(
        (r) => r.studentId.toLowerCase() === selectedStudentId.toLowerCase()
      );
      if (found) return found;
    }
    return filteredRows[0] || studentRows[0] || null;
  }, [studentRows, filteredRows, selectedStudentId]);

  const handleSelectStudentDrilldown = (studentId: string) => {
    setSelectedStudentId(studentId);
    setActiveTab('student');
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('student_id', studentId);
      return next;
    });
  };

  const displayedReceipts = useMemo(() => {
    if (receiptScope === 'STUDENT' && selectedStudent) {
      return selectedStudent.receipts;
    }
    const all: ReceiptAuditItem[] = [];
    filteredRows.forEach((r) => all.push(...r.receipts));
    all.sort((a, b) => new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime());
    return all;
  }, [receiptScope, selectedStudent, filteredRows]);

  const paginatedRegistryRows = useMemo(() => {
    const start = (registryPage - 1) * registryPerPage;
    return filteredRows.slice(start, start + registryPerPage);
  }, [filteredRows, registryPage, registryPerPage]);

  const paginatedReceipts = useMemo(() => {
    const start = (receiptsPage - 1) * receiptsPerPage;
    return displayedReceipts.slice(start, start + receiptsPerPage);
  }, [displayedReceipts, receiptsPage, receiptsPerPage]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success('Lien copié.');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const simFxDelta = roundMoney(simUsdPaid1 * (activeRate - simUsdRate1));
  const simFxTheoretical = roundMoney(simUsdTarget * activeRate);
  const simFxRemainingUsd = Math.max(0, simUsdTarget - simUsdPaid1);

  const formatSignedHTG = (val: number) => {
    const rounded = roundMoney(val);
    if (rounded === 0) return '0 HTG';
    return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString('fr-FR')} HTG`;
  };

  // GATE: Module unavailable for mono-currency schools (whether HTG-only OR USD-only)
  if (!isMultiCurrencyEnabled) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4 animate-in fade-in duration-200">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-4 text-white flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Lock size={18} className="text-amber-300" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                Mode mono-devise ({configuredPrimary})
              </p>
              <h1 className="text-base sm:text-lg font-black tracking-tight">
                Diagnostic Barème &amp; Devises non actif
              </h1>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              L’établissement <strong>{school?.name || 'actif'}</strong> fonctionne actuellement avec une seule devise officielle (<strong>{configuredPrimary}</strong>). Ce module de contrôle des écarts de change n’est disponible que lorsque le régime <strong>multi-devises (HTG ↔ USD)</strong> est activé.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => navigate('/economat')}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft size={14} /> Retour Économat
              </button>
              {isExecutive && (
                <button
                  type="button"
                  onClick={() => navigate('/settings/ecole')}
                  className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Settings size={14} /> Finance &amp; Devises
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const showOperationalKpis = activeTab === 'registry' || activeTab === 'student' || activeTab === 'receipts';

  return (
    <div className="max-w-7xl mx-auto space-y-3 sm:space-y-3.5 pb-10 px-2 sm:px-3 md:px-0 animate-in fade-in duration-200">
      {/* EN-TÊTE SOMBRE UNIQUE, COMPACT & UNIFIÉ */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl shadow-md border border-slate-800/80 overflow-visible relative z-30 print:hidden">
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/economat')}
              className="w-8 h-8 sm:w-9 sm:h-9 bg-white/10 hover:bg-white/20 transition-colors text-white/90 rounded-xl border border-white/15 flex items-center justify-center shrink-0 cursor-pointer"
              title="Retour à la Direction Économat"
              aria-label="Retour"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap text-indigo-300 font-bold text-[10px] uppercase tracking-wider leading-none">
                <Activity size={12} className="text-cyan-400 shrink-0" />
                <span>Économat</span>
                <span className="text-slate-600">•</span>
                <span className="inline-flex items-center gap-1 bg-indigo-500/20 text-indigo-100 text-[9.5px] px-2 py-0.5 rounded-full border border-indigo-400/30 font-extrabold normal-case tracking-normal">
                  <Building2 size={10} className="shrink-0" />
                  <span className="truncate max-w-[140px]">{activeCampusLabel}</span>
                </span>
                <span className="text-slate-600">•</span>
                <span className="bg-cyan-500/20 text-cyan-200 text-[9.5px] px-2 py-0.5 rounded-full border border-cyan-400/30 font-mono font-bold normal-case tracking-normal">
                  {currencyPairLabel}
                </span>
                {effectiveYear?.label && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-emerald-300 font-extrabold normal-case tracking-normal">
                      {effectiveYear.label}
                    </span>
                  </>
                )}
                {!canSwitchCampus && hasMultipleCampuses && (
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-amber-300 bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 rounded-full normal-case tracking-normal">
                    <Lock size={9} /> Annexe verrouillée
                  </span>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight truncate">
                Diagnostic Barème &amp; Devises
              </h1>
            </div>
          </div>

          {/* CONTRÔLE TAUX DE CHANGE INTÉGRÉ */}
          <div className="bg-white/10 rounded-xl px-2.5 py-1.5 border border-white/15 flex flex-wrap items-center gap-1.5 shrink-0 self-start lg:self-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300 whitespace-nowrap">
              Taux USD :
            </span>
            <div className="flex items-center gap-1">
              {ratePresets.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setExchangeRate(t)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold tabular-nums transition-colors cursor-pointer ${
                    Math.round(exchangeRate) === t
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/5 hover:bg-white/15 text-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 pl-1.5 border-l border-white/15">
              <input
                type="number"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(Number(e.target.value) || schoolConfiguredRate || 135)}
                className="w-16 bg-black/30 border border-white/20 rounded-md px-1.5 py-0.5 text-[11px] font-mono font-bold tabular-nums text-amber-300 text-center outline-none"
                min={50}
                max={500}
                step="0.5"
                aria-label="Taux USD vers HTG"
              />
              <span className="text-[10px] text-slate-300 font-mono">HTG</span>
              {exchangeRate !== schoolConfiguredRate && (
                <button
                  type="button"
                  onClick={() => setExchangeRate(schoolConfiguredRate)}
                  className="p-0.5 text-slate-300 hover:text-white rounded hover:bg-white/10 cursor-pointer"
                  title={`Rétablir taux officiel (${schoolConfiguredRate} HTG)`}
                >
                  <RotateCcw size={12} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* BARRE ONGLETS + SESSION + CAMPUS + ACTIONS */}
        <div className="px-3.5 sm:px-4 py-2 border-t border-white/10 bg-slate-950/30 flex flex-col xl:flex-row xl:items-center justify-between gap-2 rounded-b-2xl">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {[
              { id: 'registry' as DiagnosticTab, label: 'Registre', icon: Users, count: filteredRows.length },
              { id: 'student' as DiagnosticTab, label: 'Dossier Élève', icon: ArrowRightLeft },
              { id: 'receipts' as DiagnosticTab, label: 'Reçus', icon: Receipt, count: displayedReceipts.length },
              { id: 'rules' as DiagnosticTab, label: 'Règles', icon: FileCheck2 },
              { id: 'simulator' as DiagnosticTab, label: 'Simulateur', icon: Calculator },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon size={13.5} className="shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`px-1.5 py-0.2 text-[10px] tabular-nums rounded-md font-bold ${
                        isActive ? 'bg-indigo-100 text-indigo-800' : 'bg-white/15 text-slate-200'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            {academicYears.length > 0 && (
              <AcademicSessionPill
                academicYears={academicYears}
                selectedYearId={targetYearId}
                onSelectYear={(yearId) => setSelectedYearId(yearId)}
                size="xs"
                variant="pill"
                colorScheme="emerald"
                dropdownAlign="right"
              />
            )}

            {hasMultipleCampuses && canSwitchCampus && isExecutive && (
              <SelectPill
                value={selectedCampusFilterId}
                onChange={(val) => {
                  setSelectedCampusFilterId(val);
                  setSelectedStudentId('');
                }}
                options={[
                  { value: 'all', label: 'Tous les Campus', badge: campuses.length.toString() },
                  ...campuses.map((c) => ({ value: c.id, label: c.name })),
                ]}
                icon={Building2}
                variant="pill"
                size="xs"
                colorScheme="indigo"
                dropdownAlign="right"
              />
            )}

            <button
              type="button"
              onClick={() => loadDiagnosticData(true)}
              disabled={loading || refreshing}
              className="w-7 h-7 bg-white/10 hover:bg-white/20 text-white rounded-lg border border-white/15 flex items-center justify-center cursor-pointer disabled:opacity-50"
              title="Actualiser"
            >
              <RefreshCcw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={() => handleCopy(window.location.href, 'link')}
              className="w-7 h-7 bg-white/10 hover:bg-white/20 text-white rounded-lg border border-white/15 flex items-center justify-center cursor-pointer"
              title="Copier le lien"
            >
              {copiedKey === 'link' ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="h-7 px-2.5 bg-white text-slate-900 hover:bg-slate-100 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Printer size={12.5} />
              <span className="hidden sm:inline">Imprimer</span>
            </button>
          </div>
        </div>
      </div>

      {/* NOTE COMPACTE SI AUCUNE OPÉRATION USD SUR CETTE SESSION */}
      {!loading && !hasForeignCurrencyData && (
        <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl px-3 py-1.5 flex items-center gap-2 text-[11px] text-amber-900 print:hidden">
          <Info size={14} className="text-amber-600 shrink-0" />
          <span className="leading-snug">
            Aucun barème ni paiement en <strong>USD</strong> sur la session <strong>{effectiveYear?.label || 'active'}</strong> — tous les montants audités sont actuellement en <strong>HTG</strong>.
          </span>
        </div>
      )}

      {/* EN-TÊTE IMPRESSION */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Direction de l’Économat</p>
        <h1 className="text-xl font-black text-slate-900">
          {school?.name || 'Établissement'} — Diagnostic Barème &amp; Devises
        </h1>
        <p className="text-xs text-slate-600">
          {activeCampusLabel} • Session {effectiveYear?.label || 'Active'} • Taux réf. : 1 USD = {activeRate} HTG
        </p>
      </div>

      {/* 4 KPIS COMPACTS (UNIQUEMENT SUR LES ONGLETS OPÉRATIONNELS) */}
      {showOperationalKpis &&
        (loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="bg-white rounded-xl p-3 border border-slate-200 animate-pulse space-y-1.5">
                <div className="h-2.5 w-24 bg-slate-200 rounded" />
                <div className="h-6 w-28 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="px-3.5 py-2.5 rounded-xl border border-slate-200/80 bg-white shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-bold uppercase text-slate-400 tracking-wider">Barème théorique</span>
                <DollarSign size={14} className="text-blue-600" />
              </div>
              <p className="text-lg sm:text-xl font-black font-mono tabular-nums text-slate-900 mt-0.5 whitespace-nowrap">
                {totals.theoreticalHTG.toLocaleString('fr-FR')}{' '}
                <span className="text-[10px] font-sans font-semibold text-slate-400">HTG</span>
              </p>
              <p className="text-[10px] text-slate-500 truncate tabular-nums">
                {totals.plannedUSD > 0
                  ? `Inclut $${totals.plannedUSD.toLocaleString('fr-FR')} USD @ ${activeRate}`
                  : `${filteredRows.length} dossier(s)`}
              </p>
            </div>

            <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-bold uppercase text-emerald-700 tracking-wider">Engagement scellé</span>
                <ShieldCheck size={14} className="text-emerald-600" />
              </div>
              <p className="text-lg sm:text-xl font-black font-mono tabular-nums text-emerald-950 mt-0.5 whitespace-nowrap">
                {totals.sealedEngagementHTG.toLocaleString('fr-FR')}{' '}
                <span className="text-[10px] font-sans font-semibold text-emerald-700">HTG</span>
              </p>
              <p className="text-[10px] text-emerald-800/80 truncate">Certifié sur reçus</p>
            </div>

            <div
              className={`px-3.5 py-2.5 rounded-xl border shadow-2xs ${
                totals.varianceCount > 0
                  ? 'bg-amber-50/60 border-amber-300'
                  : 'bg-white border-slate-200/80'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[9.5px] font-bold uppercase tracking-wider ${
                    totals.varianceCount > 0 ? 'text-amber-800' : 'text-slate-400'
                  }`}
                >
                  Écart de change
                </span>
                <AlertTriangle
                  size={14}
                  className={totals.varianceCount > 0 ? 'text-amber-700' : 'text-slate-400'}
                />
              </div>
              <p
                className={`text-lg sm:text-xl font-black font-mono tabular-nums mt-0.5 whitespace-nowrap ${
                  totals.varianceCount > 0 ? 'text-amber-900' : 'text-slate-900'
                }`}
              >
                {totals.varianceHTG > 0
                  ? `+${totals.varianceHTG.toLocaleString('fr-FR')}`
                  : totals.varianceHTG.toLocaleString('fr-FR')}{' '}
                <span
                  className={`text-[10px] font-sans font-semibold ${
                    totals.varianceCount > 0 ? 'text-amber-700' : 'text-slate-400'
                  }`}
                >
                  HTG
                </span>
              </p>
              <p className="text-[10px] text-slate-600 truncate tabular-nums">
                {totals.varianceCount} dossier(s) concerné(s)
              </p>
            </div>

            <div className="px-3.5 py-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/40 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-bold uppercase text-indigo-700 tracking-wider">Reste dû</span>
                <CheckCircle2 size={14} className="text-indigo-600" />
              </div>
              <p className="text-lg sm:text-xl font-black font-mono tabular-nums text-indigo-950 mt-0.5 whitespace-nowrap">
                {totals.remainingHTG.toLocaleString('fr-FR')}{' '}
                <span className="text-[10px] font-sans font-semibold text-indigo-700">HTG</span>
              </p>
              <p className="text-[10px] text-slate-600 truncate tabular-nums">
                {totals.settledCount}/{filteredRows.length} soldé(s) · Payé {totals.paidHTG.toLocaleString('fr-FR')}
              </p>
            </div>
          </div>
        ))}

      {/* ONGLET 1 : REGISTRE */}
      {activeTab === 'registry' && (
        <div className="space-y-3">
          <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex flex-wrap items-center gap-2 print:hidden">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Rechercher ${terminology.student.toLowerCase()}, matricule...`}
                className="w-full pl-8 pr-3 h-9 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <ClassSelectorPill
              classes={classesData}
              selectedClassId={classFilter === 'ALL' ? 'all' : classFilter}
              onSelectClass={(id) => setClassFilter(id === 'all' ? 'ALL' : id)}
              allowAll={true}
              allLabel={`Toutes les ${terminology.classes.toLowerCase()}`}
              variant="pill"
              size="sm"
              colorScheme="indigo"
            />

            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value as AuditFilter)}
              className="h-9 text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-slate-700 cursor-pointer outline-none"
              aria-label="Filtrer par statut"
            >
              <option value="ALL">Tous ({studentRows.length})</option>
              <option value="VARIANCE">Écart de change</option>
              <option value="SETTLED">Soldés</option>
              <option value="OUTSTANDING">Reste dû</option>
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Chargement des dossiers...</div>
            ) : filteredRows.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-xs font-bold text-slate-700">Aucun dossier trouvé</p>
                <p className="text-[11px] text-slate-400">
                  {studentRows.length === 0
                    ? `Aucun(e) ${terminology.student.toLowerCase()} inscrit(e) sur ${activeCampusLabel} (${effectiveYear?.label || 'session'}).`
                    : 'Ajustez vos filtres pour afficher les résultats.'}
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-slate-200 text-[10px] uppercase font-bold tracking-wider">
                        <th className="py-2.5 px-3.5 whitespace-nowrap">{terminology.student}</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">{terminology.class}</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Part USD</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Théorique</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Scellé</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Écart</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Encaissé</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Reste</th>
                        <th className="py-2.5 px-3 text-center whitespace-nowrap">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedRegistryRows.map((row) => (
                        <tr
                          key={row.studentId}
                          onClick={() => handleSelectStudentDrilldown(row.studentId)}
                          className="hover:bg-indigo-50/30 transition-colors cursor-pointer"
                        >
                          <td className="py-2 px-3.5">
                            <div className="font-bold text-slate-900">{row.fullName}</div>
                            <div className="text-[10px] font-mono text-slate-400">{row.matricule}</div>
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-700 whitespace-nowrap">
                            {row.className}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {row.plannedUSD > 0 ? `$${row.plannedUSD.toLocaleString('fr-FR')}` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-slate-800 whitespace-nowrap">
                            {row.theoreticalDueHTG.toLocaleString('fr-FR')} G
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-emerald-800 whitespace-nowrap">
                            {row.sealedEngagementHTG.toLocaleString('fr-FR')} G
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              row.auditDeltaHTG > 0
                                ? 'text-amber-700'
                                : row.auditDeltaHTG < 0
                                  ? 'text-blue-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {row.auditDeltaHTG === 0
                              ? '0'
                              : `${row.auditDeltaHTG > 0 ? '+' : ''}${row.auditDeltaHTG.toLocaleString('fr-FR')} G`}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {row.paidHTGEquiv.toLocaleString('fr-FR')} G
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              row.isFullySettled ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {row.isFullySettled ? '0' : `${row.remainingHTGEquiv.toLocaleString('fr-FR')} G`}
                          </td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${
                                row.auditStatus === 'VARIANCE'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : row.auditStatus === 'SETTLED'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              <Eye size={11} />
                              {row.auditStatus === 'VARIANCE'
                                ? 'Écart'
                                : row.auditStatus === 'SETTLED'
                                  ? 'Soldé'
                                  : 'En cours'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="print:hidden">
                  <TablePagination
                    currentPage={registryPage}
                    totalItems={filteredRows.length}
                    itemsPerPage={registryPerPage}
                    onPageChange={setRegistryPage}
                    onItemsPerPageChange={setRegistryPerPage}
                    itemsPerPageOptions={[10, 25, 50, 100]}
                    itemLabel="dossiers"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ONGLET 2 : DOSSIER ÉLÈVE */}
      {activeTab === 'student' && (
        <div className="space-y-3">
          {!selectedStudent ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center text-xs text-slate-500">
              Aucun dossier élève disponible pour {activeCampusLabel} ({effectiveYear?.label || 'session'}).
            </div>
          ) : (
            <>
              <div className="bg-white rounded-xl p-3 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block">
                    Dossier audité
                  </span>
                  <div className="text-sm font-black text-slate-900 truncate">
                    {selectedStudent.fullName}{' '}
                    <span className="font-semibold text-slate-500">({selectedStudent.className})</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={selectedStudent.studentId}
                    onChange={(e) => handleSelectStudentDrilldown(e.target.value)}
                    className="h-9 text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg px-2.5 text-slate-700 cursor-pointer max-w-xs"
                  >
                    {studentRows.map((r) => (
                      <option key={r.studentId} value={r.studentId}>
                        {r.fullName} ({r.className})
                        {Math.abs(r.auditDeltaHTG) > 0 ? ` • ${formatSignedHTG(r.auditDeltaHTG)}` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setActiveTab('registry')}
                    className="h-9 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Registre
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 space-y-2.5 shadow-2xs">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                    <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
                      <DollarSign size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900">
                        Barème théorique (@ {activeRate} HTG/USD)
                      </h3>
                    </div>
                  </div>
                  <div className="space-y-1 text-xs">
                    {selectedStudent.categories.length === 0 ? (
                      <p className="text-slate-400 py-2">Aucun frais planifié.</p>
                    ) : (
                      selectedStudent.categories.map((cat, idx) => (
                        <div key={idx} className="flex justify-between items-center py-1 border-b border-slate-100">
                          <span className="text-slate-600 font-medium">{cat.label}</span>
                          <span className="font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {cat.plannedUSD > 0
                              ? `$${cat.plannedUSD.toLocaleString('fr-FR')} → ${cat.theoreticalHTG.toLocaleString('fr-FR')} HTG`
                              : `${cat.theoreticalHTG.toLocaleString('fr-FR')} HTG`}
                          </span>
                        </div>
                      ))
                    )}
                    {selectedStudent.discountAppliedHTG > 0 && (
                      <div className="flex justify-between items-center py-1 text-indigo-700 text-[11px]">
                        <span>{selectedStudent.discountLabel || 'Remise'}</span>
                        <span className="font-mono font-bold tabular-nums">
                          -{selectedStudent.discountAppliedHTG.toLocaleString('fr-FR')} HTG
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="px-3 py-2.5 bg-slate-900 text-white rounded-lg flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-slate-300">Total théorique</span>
                    <span className="text-lg font-black font-mono tabular-nums">
                      {selectedStudent.theoreticalDueHTG.toLocaleString('fr-FR')} HTG
                    </span>
                  </div>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-emerald-200/80 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
                        <ShieldCheck size={15} />
                      </div>
                      <h3 className="text-xs font-black text-slate-900">Engagement réel scellé</h3>
                    </div>
                    <span className="font-mono text-[10px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded border border-emerald-200">
                      {selectedStudent.receipts.length} reçu(s)
                    </span>
                  </div>
                  <div className="space-y-1 text-xs">
                    {selectedStudent.categories.map((cat, idx) => (
                      <div key={idx} className="flex justify-between items-center py-1 border-b border-slate-100">
                        <span className="text-slate-600 font-medium">{cat.label}</span>
                        <div className="text-right font-mono tabular-nums">
                          <span className="font-bold text-emerald-800">
                            {cat.sealedEngagementHTG.toLocaleString('fr-FR')} HTG
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            Payé {cat.paidHTGEquiv.toLocaleString('fr-FR')} ·{' '}
                            {cat.isPaid ? 'Réglé' : `Reste ${cat.remainingHTGEquiv.toLocaleString('fr-FR')}`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="px-3 py-2.5 bg-emerald-700 text-white rounded-lg flex items-center justify-between">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-emerald-100 block">Total scellé</span>
                      <span className="text-lg font-black font-mono tabular-nums">
                        {selectedStudent.sealedEngagementHTG.toLocaleString('fr-FR')} HTG
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] uppercase font-bold text-emerald-100 block">Écart</span>
                      <span className="text-sm font-black font-mono tabular-nums">
                        {formatSignedHTG(selectedStudent.auditDeltaHTG)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
                  <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                    <Receipt size={14} className="text-indigo-600" /> Reçus certifiés
                  </h3>
                  <span className="text-[11px] font-mono font-bold text-slate-700 tabular-nums">
                    Encaissé : {selectedStudent.paidHTGEquiv.toLocaleString('fr-FR')} HTG
                  </span>
                </div>
                {selectedStudent.receipts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">Aucun paiement validé sur cette session.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-900 text-slate-200 text-[10px] uppercase font-bold tracking-wider">
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Reçu</th>
                          <th className="py-2 px-3">Rubrique</th>
                          <th className="py-2 px-3 text-right">Encaissé</th>
                          <th className="py-2 px-3 text-right">Taux scellé</th>
                          <th className="py-2 px-3 text-right">Scellé</th>
                          <th className="py-2 px-3 text-right">@ {activeRate} HTG</th>
                          <th className="py-2 px-3 text-right">Écart</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedStudent.receipts.map((rec) => (
                          <tr key={rec.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{rec.date}</td>
                            <td className="py-2 px-3">
                              <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200/70">
                                {rec.ref}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <span className="font-semibold text-slate-900">{rec.categoryLabel}</span>
                              <span className="text-[10px] text-slate-400 block">{rec.paymentMethod}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {rec.originalCurrency === 'USD'
                                ? `$${rec.originalAmount.toLocaleString('fr-FR')} USD`
                                : `${rec.originalAmount.toLocaleString('fr-FR')} HTG`}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {rec.appliedRate ? `${rec.appliedRate} HTG` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {rec.sealedHTG.toLocaleString('fr-FR')} HTG
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {rec.currentRateValueHTG.toLocaleString('fr-FR')} HTG
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                rec.deltaHTG > 0
                                  ? 'text-amber-700'
                                  : rec.deltaHTG < 0
                                    ? 'text-blue-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {formatSignedHTG(rec.deltaHTG)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ONGLET 3 : REÇUS SCELLÉS */}
      {activeTab === 'receipts' && (
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <Receipt size={15} className="text-indigo-600" /> Reçus scellés ({displayedReceipts.length})
            </h3>
            <div className="inline-flex bg-white border border-slate-200 rounded-lg p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setReceiptScope('SCHOOL')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  receiptScope === 'SCHOOL' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Établissement
              </button>
              <button
                type="button"
                onClick={() => setReceiptScope('STUDENT')}
                disabled={!selectedStudent}
                className={`px-2.5 py-1 rounded-md cursor-pointer disabled:opacity-40 ${
                  receiptScope === 'STUDENT' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Élève actif
              </button>
            </div>
          </div>

          {displayedReceipts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">Aucun reçu validé pour cette sélection.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-slate-200 text-[10px] uppercase font-bold tracking-wider">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">{terminology.student}</th>
                      <th className="py-2.5 px-3">Reçu</th>
                      <th className="py-2.5 px-3">Rubrique</th>
                      <th className="py-2.5 px-3 text-right">Encaissé</th>
                      <th className="py-2.5 px-3 text-right">Taux</th>
                      <th className="py-2.5 px-3 text-right">Scellé</th>
                      <th className="py-2.5 px-3 text-right">@ {activeRate} HTG</th>
                      <th className="py-2.5 px-3 text-right">Écart</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedReceipts.map((rec) => (
                      <tr
                        key={rec.id}
                        onClick={() => handleSelectStudentDrilldown(rec.studentId)}
                        className="hover:bg-indigo-50/30 cursor-pointer"
                      >
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{rec.date}</td>
                        <td className="py-2 px-3">
                          <span className="font-bold text-slate-900">{rec.studentName}</span>
                          <span className="text-[10px] text-slate-400 block">{rec.className}</span>
                        </td>
                        <td className="py-2 px-3">
                          <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200/70">
                            {rec.ref}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-800">{rec.categoryLabel}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {rec.originalCurrency === 'USD'
                            ? `$${rec.originalAmount.toLocaleString('fr-FR')} USD`
                            : `${rec.originalAmount.toLocaleString('fr-FR')} HTG`}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {rec.appliedRate ? `${rec.appliedRate} HTG` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {rec.sealedHTG.toLocaleString('fr-FR')} HTG
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {rec.currentRateValueHTG.toLocaleString('fr-FR')} HTG
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            rec.deltaHTG > 0
                              ? 'text-amber-700'
                              : rec.deltaHTG < 0
                                ? 'text-blue-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {formatSignedHTG(rec.deltaHTG)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="print:hidden">
                <TablePagination
                  currentPage={receiptsPage}
                  totalItems={displayedReceipts.length}
                  itemsPerPage={receiptsPerPage}
                  onPageChange={setReceiptsPage}
                  onItemsPerPageChange={setReceiptsPerPage}
                  itemsPerPageOptions={[10, 25, 50, 100]}
                  itemLabel="reçus"
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* ONGLET 4 : RÈGLES (ÉPURÉ, SANS KPIS REDONDANTS) */}
      {activeTab === 'rules' && (
        <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 space-y-3 border border-slate-800 shadow-sm">
          <div>
            <h3 className="text-sm font-black text-white">Règles d’arbitrage multi-devises</h3>
            <p className="text-[11px] text-slate-400">
              Référentiel comptable {currencyPairLabel} • Valeur libératoire des reçus
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-white/5 p-3.5 rounded-xl border border-white/10 space-y-1">
              <span className="text-[10px] uppercase font-bold text-indigo-300 block">1. Écarts de change</span>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Un frais en USD réglé par tranches à des taux différents génère un écart si l’année entière est recalculée au taux du jour.
              </p>
            </div>
            <div className="bg-white/5 p-3.5 rounded-xl border border-white/10 space-y-1">
              <span className="text-[10px] uppercase font-bold text-emerald-300 block">2. Primauté du reçu</span>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Chaque reçu scelle définitivement la contre-valeur encaissée. Une rubrique soldée reste définitivement éteinte.
              </p>
            </div>
            <div className="bg-white/5 p-3.5 rounded-xl border border-white/10 space-y-1">
              <span className="text-[10px] uppercase font-bold text-amber-300 block">3. Audit &amp; quitus</span>
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Filtrez les dossiers avec écart dans le Registre avant clôture de session ou délivrance de quitus.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ONGLET 5 : SIMULATEUR (ÉPURÉ, SANS KPIS REDONDANTS) */}
      {activeTab === 'simulator' && (
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
              <Calculator size={15} className="text-indigo-600" />
              Simulateur d’impact de change (USD ↔ HTG)
            </h3>
            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/70">
              Projection sans écriture
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Barème (USD)</label>
              <input
                type="number"
                value={simUsdTarget}
                onChange={(e) => setSimUsdTarget(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 font-mono font-bold tabular-nums text-slate-900"
                min={0}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Acompte (USD)</label>
              <input
                type="number"
                value={simUsdPaid1}
                onChange={(e) => setSimUsdPaid1(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 font-mono font-bold tabular-nums text-slate-900"
                min={0}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Taux acompte (HTG)</label>
              <input
                type="number"
                value={simUsdRate1}
                onChange={(e) => setSimUsdRate1(Math.max(1, Number(e.target.value) || 1))}
                className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 font-mono font-bold tabular-nums text-slate-900"
                min={1}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-500 uppercase">Taux du jour (HTG)</label>
              <input
                type="number"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(Math.max(1, Number(e.target.value) || 1))}
                className="w-full h-9 bg-slate-50 border border-slate-200 rounded-lg px-2.5 font-mono font-bold tabular-nums text-slate-900"
                min={1}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[9.5px] uppercase font-bold text-slate-500 block">Barème au taux du jour</span>
              <span className="text-base font-black font-mono tabular-nums text-slate-900">
                {simFxTheoretical.toLocaleString('fr-FR')} HTG
              </span>
            </div>
            <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200">
              <span className="text-[9.5px] uppercase font-bold text-amber-800 block">Écart sur acompte</span>
              <span className="text-base font-black font-mono tabular-nums text-amber-900">
                {formatSignedHTG(simFxDelta)}
              </span>
            </div>
            <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200">
              <span className="text-[9.5px] uppercase font-bold text-emerald-800 block">Reliquat exigible</span>
              <span className="text-base font-black font-mono tabular-nums text-emerald-900 whitespace-nowrap">
                ${simFxRemainingUsd.toLocaleString('fr-FR')} USD{' '}
                <span className="text-xs font-semibold text-emerald-700">
                  (≈ {roundMoney(simFxRemainingUsd * activeRate).toLocaleString('fr-FR')} HTG)
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentCurrencyDiagnosticView;
