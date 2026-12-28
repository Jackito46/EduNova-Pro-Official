
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { 
  Search, 
  Printer, 
  History,
  Calendar, 
  CreditCard, 
  CheckCircle2, 
  Clock, 
  XCircle, 
  FileSpreadsheet,
  DollarSign,
  Wallet,
  RefreshCcw,
  X,
  Check,
  Loader2,
  AlertTriangle,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Receipt,
  Users,
  Tag,
  Banknote,
  Smartphone,
  Landmark,
  Layers,
  Building2,
  Package,
  CalendarClock
} from 'lucide-react';
import { supabase } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import Modal from './Modal';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { UserProfile, UserRole } from '../types';
import { AuditLogger } from '../utils/auditLogger';
import { toast } from 'sonner';
import { formatStudentName } from '../utils/formatters';
import { isCashDateLocked } from '../services/cashClosureService';
import { getLocalTodayString } from '../utils/dateUtils';
import { SelectPill, SelectOption } from './SelectPill';
import { DatePickerPill } from './DatePickerPill';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { getAcademicYearScope, emitFinanceDataUpdated, sortAcademicYearsChronologically } from '../utils/academicYearScope';
import { canAccessAllCampuses, resolveEffectiveCampusId } from '../utils/campusScope';
import { isPaymentCompleted, isWalletDeposit, isWalletPaymentMethod } from '../src/utils/payment';
import { isReenrollmentPayment, hasEarlierEnrollmentForYear } from '../utils/enrollmentFeeCalculator';
import { 
  canUserApproveCancellation, 
  parseCancellationInfo, 
  requestPaymentCancellation, 
  approvePaymentCancellation, 
  rejectPaymentCancellation 
} from '../services/cancellationWorkflowService';

import { useLocation } from 'react-router-dom';

const STATUSES = ['Tous', 'Validé', 'En attente', 'Annulations à valider', 'Annulé'] as const;

const fmtNum = (val: number | string | null | undefined, maxDecimals = 0): string => {
  const num = Number(val || 0);
  if (Number.isNaN(num)) return '0';
  return num.toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
};

const formatReceiptRef = (p: any, fallbackPrefix = 'RCP'): string => {
  const raw = String(p?.receipt_number || p?.transaction_reference || '').trim();
  if (raw) return raw.toUpperCase();
  const id = String(p?.transaction_id || p?.id || '');
  if (id.startsWith('wtx-')) return id.replace('wtx-', '').toUpperCase();
  return id ? `${fallbackPrefix}-${id.substring(0, 8).toUpperCase()}` : `${fallbackPrefix}-N/A`;
};

const isSupplyPayment = (p: any): boolean => {
  if (!p) return false;
  const ft = String(p.fee_type || '').toUpperCase().trim();
  const pt = String(p.payment_type || p.type || '').toUpperCase().trim();
  const nat = String(p.nature || '').toUpperCase().trim();
  return (
    ft === 'FOURNITURE' ||
    ft === 'SUPPLIES' ||
    ft === 'BOUTIQUE' ||
    ft === 'POS_SALE' ||
    pt === 'POS_SALE' ||
    pt === 'FOURNITURE' ||
    nat === 'FOURNITURE' ||
    nat === 'FOURNITURES'
  );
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

const withDeElision = (label: string): string => {
  const clean = (label || 'élève').trim().toLowerCase();
  return /^[aeiouhyéèêëàâîïôùû]/i.test(clean) ? `de l'${clean}` : `du ${clean}`;
};

const withLeLaElision = (label: string): string => {
  const clean = (label || 'élève').trim().toLowerCase();
  return /^[aeiouhyéèêëàâîïôùû]/i.test(clean) ? `l'${clean}` : `le/la ${clean}`;
};


const PaymentHistoryList: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { terminology, currentCampusId, campuses, activeAcademicYear, school } = useSchool();
  const location = useLocation();

  // Isolation stricte multi-campus / multi-tenant
  const allowAllCampuses = useMemo(() => canAccessAllCampuses(user, campuses), [user, campuses]);
  const effectiveCampusId = useMemo(
    () => resolveEffectiveCampusId(user, currentCampusId, campuses),
    [user, currentCampusId, campuses]
  );
  const activeCampusName = useMemo(() => {
    if (!effectiveCampusId) return 'Tous les Campus';
    return campuses.find((c) => c.id === effectiveCampusId)?.name || 'Annexe Active';
  }, [effectiveCampusId, campuses]);
  const showCampusColumn = useMemo(
    () => allowAllCampuses && !effectiveCampusId && campuses.length > 1,
    [allowAllCampuses, effectiveCampusId, campuses.length]
  );

  // Terminologie dynamique de l'établissement connecté
  const studentLabel = terminology.student || 'Élève';
  const studentLower = studentLabel.toLowerCase();
  const classLabel = terminology.class || 'Classe';
  const classesLabel = terminology.classes || 'Classes';
  const tuitionLabel = terminology.tuition || 'Scolarité';
  const academicYearLabel = terminology.academicYear || 'Année scolaire';
  const schoolDisplayName = school?.name || "l'établissement";

  const [searchTerm, setSearchTerm] = useState('');
  const [methodFilter, setMethodFilter] = useState('Tous');
  const [statusFilter, setStatusFilter] = useState(location.state?.filterStatus || 'Tous');
  const [dateFilter, setDateFilter] = useState('Toutes les dates');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>(activeAcademicYear?.id || 'all');
  const [classes, setClasses] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);

  const fetchPaymentsRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (activeAcademicYear?.id && selectedYear === 'all') {
      setSelectedYear(activeAcademicYear.id);
    }
  }, [activeAcademicYear?.id]);

  // Réinitialiser le filtre classe lors d'un changement d'école ou d'annexe
  useEffect(() => {
    setSelectedClass('all');
  }, [user?.school_id, effectiveCampusId]);

  useEffect(() => {
    const handleYearUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user?.school_id && detail.schoolId !== user.school_id) return;
      if (detail?.activeYearId) {
        setSelectedYear(detail.activeYearId);
      }
      fetchPaymentsRef.current();
    };
    const handleFinanceUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user?.school_id && detail.schoolId !== user.school_id) return;
      fetchPaymentsRef.current();
    };
    window.addEventListener('edunova_academic_year_updated', handleYearUpdate);
    window.addEventListener('edunova_finance_data_updated', handleFinanceUpdate);
    return () => {
      window.removeEventListener('edunova_academic_year_updated', handleYearUpdate);
      window.removeEventListener('edunova_finance_data_updated', handleFinanceUpdate);
    };
  }, [user?.school_id]);

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [customDate, setCustomDate] = useState<string>(todayStr);

  const handleSetDatePreset = (preset: 'today' | 'this_week' | 'this_month' | 'this_quarter' | 'this_year' | 'clear') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();

    if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
      setDateFilter("Aujourd'hui");
    } else if (preset === 'this_week') {
      const dayOfWeek = now.getDay();
      const diff = d - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
      const firstDay = new Date(y, m, diff);
      const lastDay = new Date(y, m, diff + 6);
      const startStr = `${firstDay.getFullYear()}-${String(firstDay.getMonth() + 1).padStart(2, '0')}-${String(firstDay.getDate()).padStart(2, '0')}`;
      const endStr = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`;
      setStartDate(startStr);
      setEndDate(endStr);
      setDateFilter('Cette semaine');
    } else if (preset === 'this_month') {
      const startStr = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(y, m + 1, 0).getDate();
      const endStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      setStartDate(startStr);
      setEndDate(endStr);
      setDateFilter('Ce mois');
    } else if (preset === 'this_quarter') {
      const qStartMonth = Math.floor(m / 3) * 3;
      const startStr = `${y}-${String(qStartMonth + 1).padStart(2, '0')}-01`;
      const lastDayOfQ = new Date(y, qStartMonth + 3, 0).getDate();
      const endStr = `${y}-${String(qStartMonth + 3).padStart(2, '0')}-${String(lastDayOfQ).padStart(2, '0')}`;
      setStartDate(startStr);
      setEndDate(endStr);
      setDateFilter('Toutes les dates');
    } else if (preset === 'this_year') {
      const startStr = `${y}-01-01`;
      const endStr = `${y}-12-31`;
      setStartDate(startStr);
      setEndDate(endStr);
      setDateFilter('Toutes les dates');
    } else if (preset === 'clear') {
      setStartDate('');
      setEndDate('');
      setDateFilter('Toutes les dates');
    }
  };

  const dateFilterOptions: SelectOption[] = useMemo(() => [
    { value: "Aujourd'hui", label: "Aujourd'hui", description: "Transactions du jour" },
    { value: 'Cette semaine', label: 'Cette semaine', description: "Depuis début de semaine" },
    { value: 'Ce mois', label: 'Ce mois', description: "Mois civil en cours" },
    { value: 'Date précise', label: 'Date précise', description: "Sélectionner au calendrier" },
    { value: 'Toutes les dates', label: 'Toutes les dates', description: "Historique complet" },
  ], []);

  const methodFilterOptions: SelectOption[] = useMemo(() => [
    { value: 'Tous', label: 'Toutes les méthodes', description: 'Tous modes de paiement' },
    { value: 'Dépôt Bancaire', label: 'Dépôt Bancaire', badge: 'Banque' },
    { value: 'Cash', label: 'Cash / Espèces', badge: 'Caisse' },
    { value: 'MonCash', label: 'MonCash', badge: 'Mobile' },
    { value: 'Chèque', label: 'Chèque', badge: 'Banque' },
  ], []);

  useEffect(() => {
    if (location.state?.filterStatus) {
      setStatusFilter(location.state.filterStatus);
      setDateFilter('Toutes les dates');
    }
  }, [location.state]);

  
  const [payments, setPayments] = useState<any[]>([]);
  const [exchangeRate, setExchangeRate] = useState<number>(132.5);
  const [loading, setLoading] = useState(true);
  const [confirmingPayment, setConfirmingPayment] = useState<{id: string, method: string, source: string, dateObj?: Date, campusId?: string | null, isGroupedSupply?: boolean} | null>(null);
  const [rejectingPayment, setRejectingPayment] = useState<{id: string, method: string, source: string, dateObj?: Date, campusId?: string | null, isGroupedSupply?: boolean} | null>(null);
  const [cancellingTransaction, setCancellingTransaction] = useState<{id: string, ref: string, source: string, originalMethod?: string, amount?: number, currency?: string, studentId?: string, dateObj?: Date, campusId?: string | null} | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [refundToWallet, setRefundToWallet] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  // Mode de saisie pour l'annulation : WORKFLOW (agent soumet à Direction) ou IMMEDIATE (Admin/Direction ou Superviseur présent)
  const [cancellationMode, setCancellationMode] = useState<'WORKFLOW' | 'IMMEDIATE'>('WORKFLOW');
  // Modal de révision d'une annulation en attente par la Direction
  const [reviewingCancellation, setReviewingCancellation] = useState<any | null>(null);
  const [adminRejectionReason, setAdminRejectionReason] = useState<string>('');
  const [isRejectingModalOpen, setIsRejectingModalOpen] = useState<boolean>(false);

  const [validatorEmail, setValidatorEmail] = useState('');
  const [validatorPassword, setValidatorPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const openCancelModal = (transaction: { id: string; ref: string; source: string; originalMethod?: string; amount?: number; currency?: string; studentId?: string; dateObj?: Date; campusId?: string | null; }) => {
    const isCapable = canUserApproveCancellation(user);
    setCancellationMode(isCapable ? 'IMMEDIATE' : 'WORKFLOW');
    setValidatorEmail(isCapable ? (user.email || '') : '');
    setValidatorPassword('');
    setShowPassword(false);
    setCancelReason('');
    setRefundToWallet(transaction.originalMethod === "Portefeuille");
    setCancellingTransaction(transaction);
  };

  const fetchPayments = useCallback(async () => {
    if (!user?.school_id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      let paymentsQuery = supabase
        .from('payments')
        .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
        .eq('school_id', user.school_id);

      if (effectiveCampusId) {
        paymentsQuery = paymentsQuery.eq('campus_id', effectiveCampusId);
      }

      let suppliesQuery = supabase
        .from('school_supplies')
        .select('*')
        .eq('school_id', user.school_id);

      if (effectiveCampusId) {
        suppliesQuery = suppliesQuery.eq('campus_id', effectiveCampusId);
      }

      let studentsQuery = supabase
        .from('students')
        .select('id, first_name, last_name, class_id, reference_number, campus_id, phone, parent_phone, parent_name')
        .eq('school_id', user.school_id);

      if (effectiveCampusId) {
        studentsQuery = studentsQuery.eq('campus_id', effectiveCampusId);
      }

      let classesQuery = supabase
        .from('classes')
        .select('id, name, campus_id')
        .eq('school_id', user.school_id);

      if (effectiveCampusId) {
        classesQuery = classesQuery.eq('campus_id', effectiveCampusId);
      }

      const enrollmentsQuery = supabase
        .from('enrollments')
        .select('student_id, class_id, academic_year_id, status')
        .eq('school_id', user.school_id);

      // Exécution parallèle haute vitesse de toutes les requêtes du journal
      const [
        { data: paymentsData, error: paymentsError },
        { data: suppliesData, error: suppliesError },
        { data: studentsData, error: studentsError },
        { data: classesData, error: classesError },
        { data: enrollmentsData, error: enrollmentsError },
        { data: yearsData, error: yearsError },
        { data: rateData }
      ] = await Promise.all([
        paymentsQuery.order('created_at', { ascending: false }),
        suppliesQuery.order('created_at', { ascending: false }),
        studentsQuery,
        classesQuery,
        enrollmentsQuery,
        supabase
          .from('academic_years')
          .select('*')
          .eq('school_id', user.school_id)
          .order('start_date', { ascending: false }),
        supabase
          .from('exchange_rates')
          .select('*')
          .eq('school_id', user.school_id)
          .order('effective_date', { ascending: false })
          .limit(1)
      ]);

      if (paymentsError) {
        console.error("Erreur Supabase paiements:", paymentsError);
        throw paymentsError;
      }
      if (suppliesError) console.error("Erreur Supabase supplies:", suppliesError);
      if (studentsError) console.error("Erreur Supabase students:", studentsError);
      if (classesError) console.error("Erreur Supabase classes:", classesError);
      if (enrollmentsError) console.error("Erreur Supabase enrollments:", enrollmentsError);
      if (yearsError) console.error("Erreur Supabase academic_years:", yearsError);

      const sortedYears = sortAcademicYearsChronologically(yearsData || []);
      setClasses(classesData || []);
      setEnrollments(enrollmentsData || []);
      setAcademicYears(sortedYears);

      const yearsMap = new Map<string, any>();
      sortedYears.forEach((y: any) => yearsMap.set(y.id, y));

      const campusNameMap = new Map<string, string>();
      campuses.forEach((c) => campusNameMap.set(c.id, c.name));

      const classesMap = new Map<string, string>();
      (classesData || []).forEach((c: any) => classesMap.set(c.id, c.name));

      // Correspondance exacte (élève + session) -> classe inscrite dans cette session
      const enrollmentClassByStudentYear = new Map<string, string>();
      const enrollmentsByStudent = new Map<string, any[]>();
      (enrollmentsData || []).forEach((e: any) => {
        if (e?.student_id) {
          const list = enrollmentsByStudent.get(e.student_id);
          if (list) list.push(e);
          else enrollmentsByStudent.set(e.student_id, [e]);
        }
        if (e?.student_id && e?.academic_year_id && e?.class_id) {
          enrollmentClassByStudentYear.set(`${e.student_id}::${e.academic_year_id}`, e.class_id);
        }
      });

      const studentsMap = new Map<string, any>();
      (studentsData || []).forEach((s: any) => {
        studentsMap.set(s.id, {
          name: formatStudentName(s.last_name, s.first_name).fullName || 'Inconnu',
          referenceNumber: s.reference_number || '',
          className: classesMap.get(s.class_id) || 'N/A',
          classId: s.class_id,
          campusId: s.campus_id || null,
          parentPhone: s.parent_phone || s.phone || '',
          parentName: s.parent_name || ''
        });
      });

      const currentRate = rateData?.[0]?.rate_usd_to_htg || rateData?.[0]?.rate || 132.50;
      setExchangeRate(currentRate);

      const resolveClassForTx = (studentId: string, yearId: string | null | undefined, txClassId?: string | null) => {
        const studentInfo = studentsMap.get(studentId);
        // 1. Priorité absolue : inscription exacte pour la session de la transaction
        if (studentId && yearId) {
          const enrolledClassId = enrollmentClassByStudentYear.get(`${studentId}::${yearId}`);
          if (enrolledClassId) {
            return {
              classId: enrolledClassId,
              className: classesMap.get(enrolledClassId) || studentInfo?.className || 'N/A',
              fromEnrollment: true
            };
          }
        }
        // 2. Classe figée sur la transaction si renseignée
        if (txClassId) {
          return {
            classId: txClassId,
            className: classesMap.get(txClassId) || studentInfo?.className || 'N/A',
            fromEnrollment: false
          };
        }
        // 3. Repli : classe actuelle du profil
        return {
          classId: studentInfo?.classId || null,
          className: studentInfo?.className || 'N/A',
          fromEnrollment: false
        };
      };

      const allTransactions: any[] = [];

      (paymentsData || []).forEach((p: any) => {
        const rawMethod = String(p.payment_method || '');
        const rawStatus = String(p.status || '').toUpperCase().trim();
        const isPending =
          rawMethod.toUpperCase().includes('EN ATTENTE') ||
          rawStatus === 'EN_ATTENTE' ||
          rawStatus === 'PENDING' ||
          p.moncash_status === 'PENDING' ||
          (!isPaymentCompleted(p) && rawStatus !== 'ANNULE' && rawStatus !== 'ANNULÉ' && rawStatus !== 'CANCELLED' && rawStatus !== 'CANCELED');
        const baseMethod = rawMethod.replace(' (EN ATTENTE)', '').replace(' (REJETÉ)', '').trim() || (p.moncash_status === 'PENDING' ? 'MonCash' : 'Cash');
        const cancelInfo = parseCancellationInfo(p);

        let status = 'Validé';
        if (rawStatus === 'ANNULE' || rawStatus === 'ANNULÉ' || rawStatus === 'CANCELLED' || rawStatus === 'CANCELED' || cancelInfo.isCancelled) {
          status = 'Annulé';
        } else if (cancelInfo.isPending) {
          status = 'Annulations à valider';
        } else if (isPending) {
          status = 'En attente';
        }

        const studentInfo = studentsMap.get(p.student_id) || {
          name: 'Inconnu',
          referenceNumber: '',
          className: 'N/A',
          classId: null,
          campusId: null,
          parentPhone: '',
          parentName: ''
        };
        const pCampObj: any = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
        const effectiveYearId = pCampObj?.academic_year_id || p.academic_year_id || null;
        const resolvedClass = resolveClassForTx(p.student_id, effectiveYearId, p.class_id);
        const walletTx = isWalletDeposit(p);
        const supplyTx = isSupplyPayment(p);

        let tempAmountHtg = Number(p.amount_htg_equivalent);
        if (!tempAmountHtg || Number.isNaN(tempAmountHtg)) {
          tempAmountHtg = Number(p.amount || 0);
          if (p.currency === 'USD') tempAmountHtg *= currentRate;
        }

        const rawDateValue = p.payment_date || p.created_at;
        const txDateObj = new Date(p.created_at || rawDateValue);
        const yrObj = effectiveYearId ? yearsMap.get(effectiveYearId) : null;

        let natureLabel = 'Frais Divers';
        if (walletTx) {
          natureLabel = 'Recharge Portefeuille';
        } else if (supplyTx) {
          natureLabel = 'Fournitures / Économat';
        } else if (pCampObj?.name) {
          natureLabel = `Campagne : ${pCampObj.name}`;
        } else if (p.ad_hoc_campaign_id) {
          natureLabel = 'Frais de Campagne';
        } else if (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE'))) {
          natureLabel = tuitionLabel;
        } else if (
          p.fee_type === 'INSCRIPTION' ||
          p.nature === 'INSCRIPTION' ||
          p.nature === "Frais d'inscription" ||
          /r[eé]inscrip/i.test(String(p.nature || p.type || ''))
        ) {
          const isReenrollTx = isReenrollmentPayment(
            p,
            hasEarlierEnrollmentForYear(
              p.student_id,
              effectiveYearId,
              enrollmentsByStudent.get(p.student_id) || [],
              yearsMap
            )
          );
          natureLabel = isReenrollTx ? 'Réinscription' : 'Inscription';
        } else {
          natureLabel = p.nature || p.type || p.fee_type || 'Frais Divers';
        }

        const txCampusId = p.campus_id || studentInfo.campusId || null;

        allTransactions.push({
          id: p.id,
          source: 'payments',
          isGroupedSupply: false,
          isWallet: walletTx,
          isSupply: supplyTx,
          ref: formatReceiptRef(p, 'RCP'),
          studentName: studentInfo.name,
          studentRef: studentInfo.referenceNumber,
          studentId: p.student_id,
          classId: resolvedClass.classId,
          className: resolvedClass.className,
          classFromEnrollment: resolvedClass.fromEnrollment,
          campusId: txCampusId,
          campusName: txCampusId ? (campusNameMap.get(txCampusId) || '') : '',
          academic_year_id: effectiveYearId,
          academicYearLabel: yrObj?.label || '',
          nature: natureLabel,
          amount: Number(p.amount || 0),
          amount_htg_equivalent: tempAmountHtg,
          currency: p.currency || 'HTG',
          method: baseMethod,
          studentPhone: studentInfo.parentPhone || '',
          parentName: studentInfo.parentName || '',
          rawDate: rawDateValue,
          dateObj: txDateObj,
          date: txDateObj.toLocaleDateString('fr-FR'),
          time: txDateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          status,
          cancelInfo,
          cancelReason: cancelInfo.reason || p.cancel_reason,
          cancelRequestedByName: cancelInfo.requestedByName,
          cancelRequestedAt: cancelInfo.requestedAt,
          cancellationStatus: p.cancellation_status,
          rawItem: p,
          originalMethod: p.payment_method
        });
      });

      const groupedHistorySupplies = new Map<string, any>();

      (suppliesData || []).forEach((s: any) => {
        const txId = s.transaction_id || s.id;
        if (groupedHistorySupplies.has(txId)) {
          const existing = groupedHistorySupplies.get(txId);
          existing.total_amount = Number(existing.total_amount || 0) + Number(s.total_amount || 0);
          existing.amount_htg_equivalent = Number(existing.amount_htg_equivalent || 0) + Number(s.amount_htg_equivalent || s.total_amount || 0);
          existing._isGrouped = true;
        } else {
          groupedHistorySupplies.set(txId, { ...s, _isGrouped: Boolean(s.transaction_id) });
        }
      });

      Array.from(groupedHistorySupplies.values()).forEach((s: any) => {
        const rawMethod = String(s.payment_method || '');
        const rawStatus = String(s.status || '').toUpperCase().trim();
        const isPending =
          rawMethod.toUpperCase().includes('EN ATTENTE') ||
          rawStatus === 'EN_ATTENTE' ||
          rawStatus === 'PENDING' ||
          s.moncash_status === 'PENDING';
        const baseMethod = rawMethod.replace(' (EN ATTENTE)', '').replace(' (REJETÉ)', '').trim() || (s.moncash_status === 'PENDING' ? 'MonCash' : 'Cash');
        const cancelInfo = parseCancellationInfo(s);

        let status = 'Validé';
        if (rawStatus === 'ANNULE' || rawStatus === 'ANNULÉ' || rawStatus === 'CANCELLED' || rawStatus === 'CANCELED' || cancelInfo.isCancelled) {
          status = 'Annulé';
        } else if (cancelInfo.isPending) {
          status = 'Annulations à valider';
        } else if (isPending) {
          status = 'En attente';
        }

        const studentInfo = studentsMap.get(s.student_id) || {
          name: 'Inconnu',
          referenceNumber: '',
          className: 'N/A',
          classId: null,
          campusId: null,
          parentPhone: '',
          parentName: ''
        };
        const resolvedClass = resolveClassForTx(s.student_id, s.academic_year_id, s.class_id);

        let tempAmountHtg = Number(s.amount_htg_equivalent);
        if (!tempAmountHtg || Number.isNaN(tempAmountHtg)) {
          tempAmountHtg = Number(s.total_amount || 0);
          if (s.currency === 'USD') tempAmountHtg *= currentRate;
        }

        const rawDateValue = s.created_at;
        const txDateObj = new Date(s.created_at);
        const yrObj = s.academic_year_id ? yearsMap.get(s.academic_year_id) : null;
        const txCampusId = s.campus_id || studentInfo.campusId || null;

        allTransactions.push({
          source: 'school_supplies',
          isGroupedSupply: Boolean(s._isGrouped),
          isWallet: false,
          isSupply: true,
          ref: formatReceiptRef(s, 'FOU'),
          studentName: studentInfo.name,
          studentRef: studentInfo.referenceNumber,
          id: s.transaction_id || s.id,
          studentId: s.student_id,
          classId: resolvedClass.classId,
          className: resolvedClass.className,
          classFromEnrollment: resolvedClass.fromEnrollment,
          campusId: txCampusId,
          campusName: txCampusId ? (campusNameMap.get(txCampusId) || '') : '',
          academic_year_id: s.academic_year_id || null,
          academicYearLabel: yrObj?.label || '',
          nature: 'Fournitures / Économat',
          amount: Number(s.total_amount || 0),
          amount_htg_equivalent: tempAmountHtg,
          currency: s.currency || 'HTG',
          method: baseMethod,
          studentPhone: studentInfo.parentPhone || '',
          parentName: studentInfo.parentName || '',
          rawDate: rawDateValue,
          dateObj: txDateObj,
          date: txDateObj.toLocaleDateString('fr-FR'),
          time: txDateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          status,
          cancelInfo,
          cancelReason: cancelInfo.reason || s.cancel_reason,
          cancelRequestedByName: cancelInfo.requestedByName,
          cancelRequestedAt: cancelInfo.requestedAt,
          cancellationStatus: s.cancellation_status,
          rawItem: s,
          originalMethod: s.payment_method
        });
      });

      allTransactions.sort((a, b) => b.dateObj.getTime() - a.dateObj.getTime());
      setPayments(allTransactions);
    } catch (error) {
      console.error("Erreur chargement paiements:", error);
    } finally {
      setLoading(false);
    }
  }, [user?.school_id, effectiveCampusId, campuses, tuitionLabel]);

  fetchPaymentsRef.current = fetchPayments;

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const handleValidatePayment = async () => {
    if (!confirmingPayment || !user?.school_id) return;

    const txDate = confirmingPayment.dateObj ? confirmingPayment.dateObj.toISOString().split('T')[0] : getLocalTodayString();
    const lockCampusId = confirmingPayment.campusId ?? effectiveCampusId ?? user.campus_id ?? null;
    const lockCheck = await isCashDateLocked(user.school_id, lockCampusId, txDate);
    if (lockCheck.isLocked) {
      toast.error(`Validation impossible : la caisse du ${txDate} est déjà clôturée et verrouillée.`);
      return;
    }

    setIsProcessing(true);
    try {
      const isMonCash = confirmingPayment.method.includes('MonCash');
      const validStatus = confirmingPayment.source === 'school_supplies' ? 'PAID' : 'VALIDE';

      const matchCol = confirmingPayment.source === 'school_supplies' && confirmingPayment.isGroupedSupply ? 'transaction_id' : 'id';
      const { error } = await supabase
        .from(confirmingPayment.source)
        .update({
          payment_method: confirmingPayment.method,
          status: validStatus,
          ...(isMonCash ? { moncash_status: 'SUCCESSFUL' } : {})
        })
        .eq('school_id', user.school_id)
        .eq(matchCol, confirmingPayment.id);

      if (error) throw error;

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'payment',
        entity_id: confirmingPayment.id,
        details: {
          action: 'VALIDATION',
          method: confirmingPayment.method,
          source: confirmingPayment.source
        }
      });

      toast.success("Paiement validé avec succès");
      emitFinanceDataUpdated(user.school_id);
      fetchPayments();
      setConfirmingPayment(null);
    } catch (error: any) {
      console.error("Erreur validation paiement:", error);
      toast.error("Erreur lors de la validation");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRejectPayment = async () => {
    if (!rejectingPayment || !user?.school_id) return;

    const txDate = rejectingPayment.dateObj ? rejectingPayment.dateObj.toISOString().split('T')[0] : getLocalTodayString();
    const lockCampusId = rejectingPayment.campusId ?? effectiveCampusId ?? user.campus_id ?? null;
    const lockCheck = await isCashDateLocked(user.school_id, lockCampusId, txDate);
    if (lockCheck.isLocked) {
      toast.error(`Rejet impossible : la caisse du ${txDate} est déjà clôturée et verrouillée.`);
      return;
    }

    setIsProcessing(true);
    try {
      const isMonCash = rejectingPayment.method.includes('MonCash');
      const matchCol = rejectingPayment.source === 'school_supplies' && rejectingPayment.isGroupedSupply ? 'transaction_id' : 'id';
      const { error } = await supabase
        .from(rejectingPayment.source)
        .update({
          status: 'ANNULE',
          cancelled_at: new Date().toISOString(),
          cancelled_by: user.id,
          cancel_reason: 'Rejet de validation',
          ...(isMonCash ? { moncash_status: 'FAILED' } : {})
        })
        .eq('school_id', user.school_id)
        .eq(matchCol, rejectingPayment.id);

      if (error) throw error;

      toast.success("Paiement rejeté");
      emitFinanceDataUpdated(user.school_id);

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'payment',
        entity_id: rejectingPayment.id,
        details: {
          reason: 'Rejet de validation',
          source: rejectingPayment.source
        }
      });

      fetchPayments();
      setRejectingPayment(null);
    } catch (error: any) {
      console.error("Erreur rejet paiement:", error);
      toast.error("Erreur lors du rejet");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancelTransaction = async () => {
    if (!cancellingTransaction || !cancelReason.trim()) return;

    const txDate = cancellingTransaction.dateObj ? cancellingTransaction.dateObj.toISOString().split('T')[0] : getLocalTodayString();
    const lockCampusId = cancellingTransaction.campusId ?? effectiveCampusId ?? user.campus_id ?? null;
    const lockCheck = await isCashDateLocked(user.school_id, lockCampusId, txDate);
    if (lockCheck.isLocked) {
      toast.error(`Annulation impossible : la caisse du ${txDate} est déjà clôturée et verrouillée.`);
      return;
    }

    // MODE 1 : L'agent soumet une demande d'annulation au workflow (Le solde élève reste INTACT)
    if (cancellationMode === 'WORKFLOW') {
      setIsProcessing(true);
      try {
        const res = await requestPaymentCancellation({
          paymentId: cancellingTransaction.id,
          sourceTable: cancellingTransaction.source as any,
          reason: cancelReason,
          user,
          studentId: cancellingTransaction.studentId,
          paymentRef: cancellingTransaction.ref,
          amount: cancellingTransaction.amount,
          currency: cancellingTransaction.currency
        });

        if (!res.success) {
          throw new Error(res.message);
        }

        toast.success(res.message);
        fetchPayments();
        setCancellingTransaction(null);
        setCancelReason('');
        setRefundToWallet(false);
      } catch (err: any) {
        toast.error(err.message || "Erreur lors de la soumission de la demande d'annulation");
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    // MODE 2 : Validation immédiate (Par un Admin/Direction connecté OU avec mot de passe superviseur)
    const isDirectAdmin = canUserApproveCancellation(user);

    if (!isDirectAdmin && (!validatorEmail.trim() || !validatorPassword.trim())) {
      toast.error("Veuillez saisir l'adresse email et le mot de passe de validation du superviseur.");
      return;
    }

    setIsProcessing(true);
    
    try {
      let approverProfile = user;

      // Si l'utilisateur actuel n'est pas Admin/Direction, on vérifie les identifiants du superviseur présent
      if (!isDirectAdmin) {
        const checkRes = await fetch('/api/verify-admin-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            email: validatorEmail,
            password: validatorPassword,
            school_id: user.school_id
          })
        });
        
        const checkData = await checkRes.json();
        if (!checkRes.ok || !checkData.success) {
          throw new Error(checkData.error || "La validation par mot de passe du superviseur a échoué.");
        }
        approverProfile = checkData.profile;
      }

      // Exécution de l'annulation via le service de workflow (Met à jour le statut et le solde élève)
      const res = await approvePaymentCancellation({
        paymentId: cancellingTransaction.id,
        sourceTable: cancellingTransaction.source as any,
        approverUser: approverProfile,
        studentId: cancellingTransaction.studentId,
        amount: cancellingTransaction.amount,
        currency: cancellingTransaction.currency,
        paymentMethod: cancellingTransaction.originalMethod,
        refundToWallet,
        paymentRef: cancellingTransaction.ref,
        existingReason: cancelReason
      });

      if (!res.success) {
        throw new Error(res.message);
      }

      toast.success(res.message);
      emitFinanceDataUpdated(user.school_id);
      
      // Refresh list
      fetchPayments();
      setCancellingTransaction(null);
      setCancelReason('');
      setRefundToWallet(false);
      setValidatorEmail('');
      setValidatorPassword('');
    } catch (error: any) {
      console.error("Erreur annulation transaction:", error);
      toast.error(error.message || "Erreur lors de l'annulation");
    } finally {
      setIsProcessing(false);
    }
  };

  // Validation d'une annulation en attente par un Admin / Directeur
  const handleApprovePendingCancellation = async (tx: any) => {
    if (!canUserApproveCancellation(user)) {
      toast.error("Action non autorisée : Seul un utilisateur de niveau 'Admin' ou 'Direction' peut approuver cette annulation.");
      return;
    }

    setIsProcessing(true);
    try {
      const res = await approvePaymentCancellation({
        paymentId: tx.id,
        sourceTable: tx.source as any,
        approverUser: user,
        studentId: tx.studentId,
        amount: tx.amount,
        currency: tx.currency,
        paymentMethod: tx.originalMethod,
        refundToWallet,
        paymentRef: tx.ref,
        existingReason: tx.cancelReason
      });

      if (!res.success) {
        throw new Error(res.message);
      }

      toast.success(res.message);
      emitFinanceDataUpdated(user.school_id);
      fetchPayments();
      setReviewingCancellation(null);
      setRefundToWallet(false);
    } catch (err: any) {
      toast.error(err.message || "Erreur lors de la validation de l'annulation");
    } finally {
      setIsProcessing(false);
    }
  };

  // Rejet d'une annulation en attente par un Admin / Directeur
  const handleRejectPendingCancellation = async () => {
    if (!reviewingCancellation) return;
    if (!canUserApproveCancellation(user)) {
      toast.error("Action non autorisée : Seul un utilisateur de niveau 'Admin' ou 'Direction' peut rejeter une annulation.");
      return;
    }

    setIsProcessing(true);
    try {
      const res = await rejectPaymentCancellation({
        paymentId: reviewingCancellation.id,
        sourceTable: reviewingCancellation.source as any,
        rejecterUser: user,
        rejectionReason: adminRejectionReason.trim() || 'Demande rejetée par la Direction après examen',
        paymentRef: reviewingCancellation.ref
      });

      if (!res.success) {
        throw new Error(res.message);
      }

      toast.success(res.message);
      emitFinanceDataUpdated(user.school_id);
      fetchPayments();
      setReviewingCancellation(null);
      setIsRejectingModalOpen(false);
      setAdminRejectionReason('');
    } catch (err: any) {
      toast.error(err.message || "Erreur lors du rejet");
    } finally {
      setIsProcessing(false);
    }
  };

  const selectedYearObj = useMemo(
    () => (selectedYear !== 'all' ? academicYears.find((y) => y.id === selectedYear) || null : null),
    [selectedYear, academicYears]
  );

  const selectedYearScope = useMemo(
    () => (selectedYear !== 'all' ? getAcademicYearScope(academicYears, selectedYearObj) : null),
    [selectedYear, academicYears, selectedYearObj]
  );

  const isPaymentInSelectedYear = useCallback(
    (p: any) =>
      selectedYear === 'all' ||
      p.academic_year_id === selectedYear ||
      (Boolean(selectedYearScope?.allowUntaggedLegacy) && !p.academic_year_id),
    [selectedYear, selectedYearScope]
  );

  // Classes filtrées selon le campus actif et les inscriptions/transactions de la session sélectionnée
  const classesForFilter = useMemo(() => {
    const base = effectiveCampusId
      ? classes.filter((c) => !c.campus_id || c.campus_id === effectiveCampusId)
      : classes;

    if (selectedYear === 'all') return base;

    const activeClassIds = new Set<string>();
    enrollments.forEach((e: any) => {
      if (e.academic_year_id === selectedYear && e.class_id) activeClassIds.add(e.class_id);
    });
    payments.forEach((p: any) => {
      if (isPaymentInSelectedYear(p) && p.classId) activeClassIds.add(p.classId);
    });

    if (activeClassIds.size === 0) return base;
    return base.filter((c) => activeClassIds.has(c.id) || c.id === selectedClass);
  }, [classes, enrollments, payments, effectiveCampusId, selectedYear, selectedClass, isPaymentInSelectedYear]);

  // Base filtrée hors statut (pour calculer les compteurs exacts par onglet de statut)
  const scopedWithoutStatus = useMemo(() => {
    return payments.filter((p) => {
      const s = searchTerm.toLowerCase().trim();
      const cleanCode = s.replace(/^(rcp|rec|fou)[\s-_]*/i, '').trim().toLowerCase();
      const isReceiptTarget =
        cleanCode.length >= 3 && (s.startsWith('rcp') || s.startsWith('fou') || /^[0-9a-fA-F-]+$/.test(cleanCode));

      const matchesSearch =
        !s ||
        p.studentName?.toLowerCase().includes(s) ||
        p.studentRef?.toLowerCase().includes(s) ||
        p.ref?.toLowerCase().includes(s) ||
        (cleanCode && p.ref?.toLowerCase().includes(cleanCode)) ||
        (cleanCode && String(p.id || '').toLowerCase().includes(cleanCode)) ||
        String(p.id || '').toLowerCase().includes(s) ||
        p.className?.toLowerCase().includes(s) ||
        p.nature?.toLowerCase().includes(s) ||
        p.campusName?.toLowerCase().includes(s);

      if (!matchesSearch) return false;
      if (isReceiptTarget) return true;

      const matchesMethod = methodFilter === 'Tous' || p.method === methodFilter;
      const matchesClass = selectedClass === 'all' || p.classId === selectedClass;
      const matchesYear = isPaymentInSelectedYear(p);

      let matchesDate = true;
      const pDate = p.dateObj ? new Date(p.dateObj) : null;
      if (pDate && !Number.isNaN(pDate.getTime())) {
        const pYear = pDate.getFullYear();
        const pMonth = String(pDate.getMonth() + 1).padStart(2, '0');
        const pDay = String(pDate.getDate()).padStart(2, '0');
        const paymentDateStr = `${pYear}-${pMonth}-${pDay}`;

        if (startDate || endDate) {
          if (startDate && paymentDateStr < startDate) matchesDate = false;
          if (endDate && paymentDateStr > endDate) matchesDate = false;
        } else if (dateFilter === "Aujourd'hui") {
          matchesDate = paymentDateStr === todayStr;
        } else if (dateFilter === 'Cette semaine') {
          const today = new Date();
          const dayOfWeek = today.getDay();
          const diff = today.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
          const firstDay = new Date(today);
          firstDay.setDate(diff);
          const lastDay = new Date(firstDay);
          lastDay.setDate(lastDay.getDate() + 6);
          const firstDayStr = `${firstDay.getFullYear()}-${String(firstDay.getMonth() + 1).padStart(2, '0')}-${String(firstDay.getDate()).padStart(2, '0')}`;
          const lastDayStr = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`;
          matchesDate = paymentDateStr >= firstDayStr && paymentDateStr <= lastDayStr;
        } else if (dateFilter === 'Ce mois') {
          const today = new Date();
          const y = today.getFullYear();
          const m = String(today.getMonth() + 1).padStart(2, '0');
          matchesDate = paymentDateStr.startsWith(`${y}-${m}`);
        } else if (dateFilter === 'Date précise' && customDate) {
          matchesDate = paymentDateStr === customDate;
        }
      }

      return matchesMethod && matchesClass && matchesYear && matchesDate;
    });
  }, [payments, searchTerm, methodFilter, selectedClass, isPaymentInSelectedYear, dateFilter, customDate, startDate, endDate, todayStr]);

  const filteredPayments = useMemo(() => {
    if (statusFilter === 'Tous') return scopedWithoutStatus;
    return scopedWithoutStatus.filter((p) => p.status === statusFilter);
  }, [scopedWithoutStatus, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      Tous: scopedWithoutStatus.length,
      Validé: 0,
      'En attente': 0,
      'Annulations à valider': 0,
      Annulé: 0,
    };
    scopedWithoutStatus.forEach((p) => {
      if (counts[p.status] !== undefined) counts[p.status] += 1;
    });
    return counts;
  }, [scopedWithoutStatus]);

  // Réconciliation détaillée pour alignement transparent avec Gestion des Reçus & Relevé de Compte
  const reconciliation = useMemo(() => {
    let totalCollected = 0;
    let totalCollectedHTG = 0;
    let totalCollectedUSD = 0;
    let tuitionEquivHTG = 0;
    let supplyEquivHTG = 0;
    let walletEquivHTG = 0;
    let walletUsedEquivHTG = 0;
    let excludedCount = 0;
    let excludedEquivHTG = 0;
    let dateAlertCount = 0;
    let untaggedLegacyCount = 0;
    let otherYearCount = 0;

    filteredPayments.forEach((p) => {
      const equiv = Number(p.amount_htg_equivalent || p.amount || 0);
      const native = Number(p.amount || 0);

      if (selectedYear !== 'all') {
        if (!p.academic_year_id) untaggedLegacyCount += 1;
        else if (p.academic_year_id !== selectedYear) otherYearCount += 1;
      }

      const audit = getSessionDateAuditBadge(p.rawDate, selectedYearObj);
      if (audit.code !== 'IN_SESSION' && audit.code !== 'NO_SESSION') {
        dateAlertCount += 1;
      }

      if (p.status === 'Validé') {
        const isWalletSettlement = !p.isWallet && isWalletPaymentMethod(p.rawItem);
        if (p.isWallet) {
          walletEquivHTG += equiv;
        } else if (p.isSupply) {
          supplyEquivHTG += equiv;
        } else {
          tuitionEquivHTG += equiv;
        }

        if (isWalletSettlement) {
          walletUsedEquivHTG += equiv;
        } else {
          totalCollected += equiv;
          if (p.currency === 'USD') totalCollectedUSD += native;
          else totalCollectedHTG += native;
        }
      } else {
        excludedCount += 1;
        excludedEquivHTG += equiv;
      }
    });

    return {
      totalCollected,
      totalCollectedHTG,
      totalCollectedUSD,
      tuitionEquivHTG,
      supplyEquivHTG,
      walletEquivHTG,
      walletUsedEquivHTG,
      excludedCount,
      excludedEquivHTG,
      dateAlertCount,
      untaggedLegacyCount,
      otherYearCount,
    };
  }, [filteredPayments, selectedYear, selectedYearObj]);

  const { totalCollected, totalCollectedHTG, totalCollectedUSD } = reconciliation;

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 25;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, methodFilter, statusFilter, selectedClass, selectedYear, dateFilter, customDate, startDate, endDate]);

  const totalPages = Math.ceil(filteredPayments.length / itemsPerPage);
  const paginatedPayments = filteredPayments.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const pageSubtotals = useMemo(() => {
    let localHTG = 0;
    let foreignUSD = 0;
    let totalEquivHTG = 0;

    paginatedPayments.forEach((p) => {
      if (p.status === 'Validé') {
        const val = Number(p.amount || 0);
        const equiv = Number(p.amount_htg_equivalent || p.amount || 0);
        if (p.currency === 'USD') foreignUSD += val;
        else localHTG += val;
        totalEquivHTG += equiv;
      }
    });

    return { localHTG, foreignUSD, totalEquivHTG };
  }, [paginatedPayments]);

  const filteredTotals = useMemo(() => {
    let localHTG = 0;
    let foreignUSD = 0;
    let totalEquivHTG = 0;

    filteredPayments.forEach((p) => {
      if (p.status === 'Validé') {
        const val = Number(p.amount || 0);
        const equiv = Number(p.amount_htg_equivalent || p.amount || 0);
        if (p.currency === 'USD') foreignUSD += val;
        else localHTG += val;
        totalEquivHTG += equiv;
      }
    });

    return { localHTG, foreignUSD, totalEquivHTG };
  }, [filteredPayments]);

  const getStatusStyle = (status: string) => {
    switch (status) {
      case 'Validé': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'En attente': return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'Annulations à valider': return 'bg-orange-50 text-orange-800 border-orange-200';
      case 'Annulé': return 'bg-rose-50 text-rose-700 border-rose-200';
      default: return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  const getMethodIcon = (method: string) => {
    const m = (method || '').toUpperCase();
    if (m.includes('CASH') || m.includes('ESPECES')) return <Banknote size={13} className="text-emerald-600 shrink-0" />;
    if (m.includes('MONCASH') || m.includes('NATCASH') || m.includes('MOBILE')) return <Smartphone size={13} className="text-rose-600 shrink-0" />;
    if (m.includes('VIREMENT') || m.includes('BANQUE') || m.includes('DÉPÔT') || m.includes('DEPOT')) return <Landmark size={13} className="text-blue-600 shrink-0" />;
    if (m.includes('PORTEFEUILLE') || m.includes('WALLET')) return <Wallet size={13} className="text-purple-600 shrink-0" />;
    return <CreditCard size={13} className="text-slate-500 shrink-0" />;
  };

  const getMethodBadge = (method: string) => {
    const m = (method || '').toUpperCase();
    if (m.includes('CASH') || m.includes('ESPECES') || m.includes('COMPTANT')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10.5px] font-bold rounded-md border border-emerald-200/70 whitespace-nowrap">
          <Banknote size={12} className="text-emerald-600 shrink-0" /> Cash
        </span>
      );
    }
    if (m.includes('MONCASH') || m.includes('MOBILE') || m.includes('NATCASH')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 text-rose-800 text-[10.5px] font-bold rounded-md border border-rose-200/70 whitespace-nowrap">
          <Smartphone size={12} className="text-rose-600 shrink-0" /> Mobile
        </span>
      );
    }
    if (m.includes('VIREMENT') || m.includes('BANQUE') || m.includes('TRANSFERT') || m.includes('DÉPÔT') || m.includes('DEPOT')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-800 text-[10.5px] font-bold rounded-md border border-blue-200/70 whitespace-nowrap">
          <Landmark size={12} className="text-blue-600 shrink-0" /> Banque
        </span>
      );
    }
    if (m.includes('PORTEFEUILLE') || m.includes('WALLET')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-800 text-[10.5px] font-bold rounded-md border border-purple-200/70 whitespace-nowrap">
          <Wallet size={12} className="text-purple-600 shrink-0" /> Portefeuille
        </span>
      );
    }
    if (m.includes('CHEQUE') || m.includes('CHÈQUE')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-800 text-[10.5px] font-bold rounded-md border border-purple-200/70 whitespace-nowrap">
          <CreditCard size={12} className="text-purple-600 shrink-0" /> Chèque
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 text-[10.5px] font-bold rounded-md border border-slate-200 whitespace-nowrap">
        <DollarSign size={12} className="text-slate-500 shrink-0" /> {method || 'Standard'}
      </span>
    );
  };

  const hasActiveFilters = Boolean(
    startDate ||
    endDate ||
    dateFilter !== 'Toutes les dates' ||
    selectedClass !== 'all' ||
    (selectedYear !== 'all' && selectedYear !== activeAcademicYear?.id) ||
    methodFilter !== 'Tous' ||
    statusFilter !== 'Tous' ||
    searchTerm
  );

  const resetAllFilters = () => {
    setSearchTerm('');
    setMethodFilter('Tous');
    setStatusFilter('Tous');
    setSelectedClass('all');
    setSelectedYear(activeAcademicYear?.id || 'all');
    handleSetDatePreset('clear');
  };

  return (
    <div className="max-w-7xl mx-auto space-y-3 animate-in fade-in duration-300 pb-12">

      {/* EN-TÊTE D'IMPRESSION */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-lg font-black text-slate-900 uppercase">{schoolDisplayName}</h1>
            <p className="text-xs font-bold text-slate-600">Registre &amp; Validations des Encaissements</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Campus : {activeCampusName} • Session : {selectedYearObj?.label || 'Toutes les sessions'}
              {(startDate || endDate) ? ` • Période : ${startDate ? formatShortDateFR(startDate) : '…'} au ${endDate ? formatShortDateFR(endDate) : '…'}` : ''}
            </p>
          </div>
          <div className="text-right text-xs">
            <p className="font-bold text-slate-900">Édité le {new Date().toLocaleDateString('fr-FR')}</p>
            <p className="font-mono font-black text-slate-900 mt-1 tabular-nums">
              Total Validé : {fmtNum(totalCollected)} HTG{totalCollectedUSD > 0 ? ' eq.' : ''}
            </p>
          </div>
        </div>
      </div>

      {/* PANNEAU DE CONTRÔLE COMPACT & UNIFIÉ */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-visible relative z-20 print:hidden">
        {/* Entête sombre compact avec KPI */}
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-t-2xl">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-indigo-300 font-bold text-[10px] uppercase tracking-wider flex-wrap">
              <History size={13} className="text-indigo-400 shrink-0" />
              <span>Comptabilité</span>
              <span className="text-slate-600">•</span>
              <span className="inline-flex items-center gap-1 bg-indigo-500/20 text-indigo-100 text-[10px] px-2 py-0.5 rounded-full border border-indigo-400/30 font-extrabold">
                <Building2 size={10} className="shrink-0" />
                {activeCampusName}
              </span>
              {selectedYearObj && (
                <>
                  <span className="text-slate-600">•</span>
                  <span className="text-emerald-300 font-extrabold">{selectedYearObj.label}</span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight">
              Registre &amp; Validations
            </h2>
          </div>

          <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 self-start sm:self-auto shrink-0">
            <div className="p-2 bg-emerald-500/20 text-emerald-300 rounded-lg border border-emerald-500/30">
              <Wallet size={17} />
            </div>
            <div className="text-right">
              <p className="text-[9.5px] font-black uppercase text-slate-300 tracking-wider leading-none">
                Total Encaissé (Validé)
              </p>
              <p className="text-lg sm:text-xl font-black text-emerald-400 font-mono tracking-tight tabular-nums leading-tight mt-0.5">
                {fmtNum(totalCollected)}{' '}
                <span className="text-[11px] text-emerald-300 font-bold font-sans">
                  HTG{totalCollectedUSD > 0 ? ' eq.' : ''}
                </span>
              </p>
              {totalCollectedUSD > 0 && (
                <p className="text-[10px] font-bold text-teal-200 tabular-nums mt-0.5">
                  {fmtNum(totalCollectedHTG)} HTG + {fmtNum(totalCollectedUSD, 2)} USD
                </p>
              )}
              {(reconciliation.walletEquivHTG > 0 || reconciliation.walletUsedEquivHTG > 0) && (
                <p className="text-[9.5px] font-semibold text-indigo-200 tabular-nums mt-0.5">
                  Frais : {fmtNum(reconciliation.tuitionEquivHTG + reconciliation.supplyEquivHTG)}
                  {reconciliation.walletEquivHTG > 0 ? ` · Portef. : +${fmtNum(reconciliation.walletEquivHTG)}` : ''}
                  {reconciliation.walletUsedEquivHTG > 0 ? ` · Util. : −${fmtNum(reconciliation.walletUsedEquivHTG)}` : ''} HTG
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Barre de Recherche & Filtres compacts */}
        <div className="p-3 sm:p-3.5 bg-slate-50/70 space-y-2.5 rounded-b-2xl overflow-visible">
          {/* Ligne 1 : Recherche + Onglets Statuts avec compteurs */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
            <div className="flex-1 relative group min-w-0">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 group-focus-within:text-indigo-600 transition-colors">
                <Search size={15} />
              </div>
              <input
                type="text"
                placeholder={`Rechercher reçu (RCP-/FOU-), matricule, ${studentLower} ou ${classLabel.toLowerCase()}...`}
                className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200/90 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all shadow-2xs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded-md cursor-pointer"
                  aria-label="Effacer la recherche"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0 custom-scrollbar shrink-0">
              {STATUSES.map((s) => {
                const isActive = statusFilter === s;
                const count = statusCounts[s] ?? 0;
                let activeColor = 'bg-slate-900 text-white border-slate-900';
                if (s === 'Validé') activeColor = 'bg-emerald-600 text-white border-emerald-600';
                if (s === 'En attente') activeColor = 'bg-amber-500 text-white border-amber-500';
                if (s === 'Annulations à valider') activeColor = 'bg-orange-600 text-white border-orange-600';
                if (s === 'Annulé') activeColor = 'bg-rose-600 text-white border-rose-600';

                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                      isActive
                        ? activeColor
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span>{s === 'Tous' ? 'Tous' : s === 'Annulations à valider' ? 'Annul. à valider' : s}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                        isActive
                          ? 'bg-white/25 text-white'
                          : s === 'Annulations à valider' && count > 0
                          ? 'bg-orange-100 text-orange-700 border border-orange-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ligne 2 : Session, Classe, Mode de Paiement */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200/60">
            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                <Calendar size={11} className="text-indigo-600 shrink-0" />
                {academicYearLabel}
              </label>
              <AcademicSessionPill
                academicYears={academicYears}
                selectedYearId={selectedYear}
                onSelectYear={(yearId) => setSelectedYear(yearId)}
                allowAll={true}
                allLabel="Toutes les sessions"
                variant="field"
                size="sm"
                colorScheme="indigo"
                className="w-full"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                <Layers size={11} className="text-indigo-600 shrink-0" />
                {classLabel}
              </label>
              <ClassSelectorPill
                classes={classesForFilter}
                selectedClassId={selectedClass}
                onSelectClass={(classId) => setSelectedClass(classId)}
                allowAll={true}
                allLabel={`Toutes les ${classesLabel.toLowerCase()}`}
                variant="field"
                size="sm"
                colorScheme="indigo"
                className="w-full"
                title={`Filtrer par ${classLabel.toLowerCase()}`}
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                <CreditCard size={11} className="text-indigo-600 shrink-0" />
                Mode de Paiement
              </label>
              <SelectPill
                options={methodFilterOptions}
                value={methodFilter}
                onChange={(val) => setMethodFilter(val)}
                variant="field"
                size="sm"
                colorScheme="indigo"
                icon={CreditCard}
                className="w-full"
              />
            </div>
          </div>

          {/* Ligne 3 : Dates bien lisibles + Raccourcis + Actions */}
          <div className="pt-2 border-t border-slate-200/60 flex flex-col xl:flex-row xl:items-end justify-between gap-2.5 relative z-30">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 xl:flex xl:items-end">
              <div className="space-y-1 min-w-0 sm:min-w-[205px] xl:w-[215px]">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Calendar size={11} className="text-indigo-600 shrink-0" />
                  Du (Date Début)
                </span>
                <DatePickerPill
                  selectedDate={startDate}
                  onSelectDate={(d) => setStartDate(d)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  placeholder="Date début"
                  clearable={true}
                  showTodayBadge={false}
                  showQuickArrows={false}
                  dropdownAlign="left"
                  title="Date de Début"
                  className="w-full"
                />
              </div>

              <div className="space-y-1 min-w-0 sm:min-w-[205px] xl:w-[215px]">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1">
                  <Calendar size={11} className="text-indigo-600 shrink-0" />
                  Au (Date Fin)
                </span>
                <DatePickerPill
                  selectedDate={endDate}
                  onSelectDate={(d) => setEndDate(d)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  placeholder="Date fin"
                  clearable={true}
                  showTodayBadge={false}
                  showQuickArrows={false}
                  dropdownAlign="right"
                  title="Date de Fin"
                  className="w-full"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between xl:justify-end gap-1.5 flex-1">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('today')}
                  className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg transition-all border cursor-pointer ${
                    (startDate === todayStr && endDate === todayStr) || (!startDate && !endDate && dateFilter === "Aujourd'hui")
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border-slate-200'
                  }`}
                >
                  Aujourd'hui
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_week')}
                  className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 cursor-pointer"
                >
                  Semaine
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_month')}
                  className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 cursor-pointer"
                >
                  Mois
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDatePreset('this_year')}
                  className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition-all border border-slate-200 cursor-pointer"
                >
                  Année
                </button>
                {(startDate || endDate || dateFilter !== 'Toutes les dates') && (
                  <button
                    type="button"
                    onClick={() => handleSetDatePreset('clear')}
                    className="px-2 py-1.5 text-[11px] font-bold rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-all cursor-pointer flex items-center gap-1"
                    title="Effacer le filtre de dates"
                  >
                    <X size={11} /> Dates
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                    title="Réinitialiser tous les filtres"
                  >
                    <RefreshCcw size={12} /> Réinit.
                  </button>
                )}
                <button
                  type="button"
                  onClick={fetchPayments}
                  disabled={loading}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Actualiser la liste"
                >
                  <RefreshCcw size={12} className={loading ? 'animate-spin' : ''} />
                  <span className="hidden sm:inline">Actualiser</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                  title="Imprimer le registre"
                >
                  <Printer size={12} />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* BANDEAU DE CHRONOLOGIE DE SESSION & RÉCONCILIATION COMPTE */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-[11px] print:hidden">
        <div className="flex items-center gap-2 flex-wrap text-slate-600">
          <span className="inline-flex items-center gap-1 font-extrabold text-slate-800">
            <CalendarClock size={13} className="text-indigo-600" />
            {selectedYearObj ? selectedYearObj.label : 'Toutes les sessions'}
          </span>
          {selectedYearObj && (
            <>
              <span className="text-slate-300">|</span>
              <span>Créée : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.created_at)}</strong></span>
              <span className="text-slate-300">•</span>
              <span>Début : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.start_date)}</strong></span>
              <span className="text-slate-300">•</span>
              <span>Fin : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.end_date)}</strong></span>
            </>
          )}
          <span className="text-slate-300">|</span>
          <span>Taux : <strong className="font-mono text-slate-800 tabular-nums">1 USD = {fmtNum(exchangeRate, 2)} HTG</strong></span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold tabular-nums">
            {tuitionLabel} &amp; Frais : {fmtNum(reconciliation.tuitionEquivHTG)} HTG
          </span>
          {reconciliation.supplyEquivHTG > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 font-bold tabular-nums inline-flex items-center gap-1">
              <Package size={11} /> Économat : {fmtNum(reconciliation.supplyEquivHTG)} HTG
            </span>
          )}
          {reconciliation.walletEquivHTG > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-800 border border-purple-200 font-bold tabular-nums inline-flex items-center gap-1">
              <Wallet size={11} /> Portef. : +{fmtNum(reconciliation.walletEquivHTG)} HTG
            </span>
          )}
          {reconciliation.walletUsedEquivHTG > 0 && (
            <span
              className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold tabular-nums inline-flex items-center gap-1"
              title="Montant déjà encaissé en recharge portefeuille, utilisé pour solder des frais (exclu du total encaissé pour éviter le double comptage)"
            >
              <Wallet size={11} /> Payé via portef. : −{fmtNum(reconciliation.walletUsedEquivHTG)} HTG
            </span>
          )}
          {reconciliation.excludedCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-bold tabular-nums">
              Hors total ({reconciliation.excludedCount}) : {fmtNum(reconciliation.excludedEquivHTG)} HTG
            </span>
          )}
          {reconciliation.dateAlertCount > 0 && (
            <span
              className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold tabular-nums inline-flex items-center gap-1"
              title="Transactions datées avant création, avant rentrée ou après clôture de la session"
            >
              <AlertTriangle size={11} /> {reconciliation.dateAlertCount} alerte{reconciliation.dateAlertCount > 1 ? 's' : ''} date
            </span>
          )}
          {reconciliation.untaggedLegacyCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 font-bold tabular-nums">
              {reconciliation.untaggedLegacyCount} sans session
            </span>
          )}
          {reconciliation.otherYearCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-bold tabular-nums">
              {reconciliation.otherYearCount} autre session
            </span>
          )}
        </div>
      </div>

      {/* REGISTRE TABLEAU */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden print:shadow-sm print:border-none">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
              <FileSpreadsheet size={16} />
            </div>
            <h3 className="font-bold text-slate-900 text-xs sm:text-sm tracking-tight truncate">
              Journal des recettes détaillées
            </h3>
            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums shrink-0">
              {filteredPayments.length}
            </span>
          </div>
          {effectiveCampusId && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 shrink-0">
              <Building2 size={11} /> {activeCampusName}
            </span>
          )}
        </div>

        {loading ? (
          <div className="py-6">
            <FluidLoadingState
              message="Chargement du registre & des validations..."
              subtext={`Récupération sécurisée des reçus (${activeCampusName})...`}
            />
            <SkeletonTable rows={5} />
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto text-slate-400">
              <Search size={24} />
            </div>
            <div>
              <p className="text-slate-600 font-semibold text-xs sm:text-sm">
                {searchTerm
                  ? `Aucun résultat trouvé pour « ${searchTerm} »`
                  : 'Aucune transaction trouvée pour les critères sélectionnés.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-indigo-600 text-xs font-bold hover:underline mt-2 transition-all cursor-pointer"
                >
                  Réinitialiser tous les filtres
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* VUE MOBILE & TABLETTE (CARTES COMPACTES) */}
            <div className="block lg:hidden divide-y divide-slate-100 print:hidden">
              {paginatedPayments.map((p) => {
                const isExcluded = p.status !== 'Validé';
                const isCancelled = p.status === 'Annulé';
                const dateAudit = getSessionDateAuditBadge(p.rawDate, selectedYearObj);
                const isOtherSession = selectedYear !== 'all' && p.academic_year_id && p.academic_year_id !== selectedYear;

                return (
                  <div
                    key={`mobile-${p.source}-${p.id}`}
                    className={`p-3 space-y-2 hover:bg-slate-50/70 transition-colors ${isExcluded ? 'opacity-70 bg-slate-50/40' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[11px] font-black text-slate-900 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                            {p.ref}
                          </span>
                          <div className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${getStatusStyle(p.status)}`}>
                            {p.status === 'Validé' && <CheckCircle2 size={10} />}
                            {p.status === 'En attente' && <Clock size={10} />}
                            {p.status === 'Annulations à valider' && <Clock size={10} className="animate-pulse text-orange-600" />}
                            {p.status === 'Annulé' && <XCircle size={10} />}
                            {p.status}
                          </div>
                          {dateAudit.code !== 'IN_SESSION' && dateAudit.code !== 'NO_SESSION' && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${dateAudit.badgeClass}`}
                              title={dateAudit.tooltip}
                            >
                              {dateAudit.label}
                            </span>
                          )}
                          {isOtherSession && (
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              {p.academicYearLabel || 'Autre session'}
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-slate-500 flex items-center gap-1 font-medium">
                          <Calendar size={11} className="text-slate-400" />
                          {p.date} • {p.time}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className={`text-sm font-black font-mono tabular-nums ${isCancelled ? 'line-through text-slate-400' : isExcluded ? 'text-slate-500' : 'text-slate-900'}`}>
                          {fmtNum(p.amount, p.currency === 'USD' ? 2 : 0)}{' '}
                          <span className="text-[10px] font-bold font-sans text-slate-500">
                            {p.currency === 'USD' ? 'USD' : 'HTG'}
                          </span>
                        </p>
                        {p.currency === 'USD' && (
                          <p className="text-[9.5px] text-slate-500 font-semibold font-mono tabular-nums">
                            ≈ {fmtNum(p.amount_htg_equivalent || p.amount)} HTG
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50 rounded-lg p-2 space-y-1 text-[11px] border border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 font-medium">{studentLabel} :</span>
                        <span className="font-bold text-slate-900 truncate">
                          {p.studentName}
                          {p.studentRef && <span className="font-mono text-[10px] text-slate-500 ml-1">({p.studentRef})</span>}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 font-medium">{classLabel} :</span>
                        <span className="text-slate-700 font-semibold truncate">{p.className}</span>
                      </div>
                      {showCampusColumn && p.campusName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 font-medium">Campus :</span>
                          <span className="text-indigo-700 font-semibold truncate">{p.campusName}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
                        <span className="font-bold text-indigo-700 truncate">{p.nature}</span>
                        <span className="flex items-center gap-1 text-slate-700 font-semibold shrink-0">
                          {getMethodIcon(p.method)}
                          {p.method}
                        </span>
                      </div>
                      {p.status === 'Annulations à valider' && p.cancelReason && (
                        <div className="pt-1 border-t border-orange-200 text-orange-800 text-[10px] font-medium bg-orange-50/70 p-1.5 rounded">
                          <strong>Demande ({p.cancelRequestedByName || 'Agent'}) :</strong> {p.cancelReason}
                        </div>
                      )}
                      {p.status === 'Annulé' && p.cancelReason && (
                        <div className="pt-1 border-t border-rose-100 text-rose-600 text-[10px] italic">
                          Motif : {p.cancelReason}
                        </div>
                      )}
                    </div>

                    {/* Actions mobile */}
                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      {p.status === 'Annulations à valider' ? (
                        canUserApproveCancellation(user) ? (
                          <div className="flex items-center gap-2 w-full">
                            <button
                              type="button"
                              onClick={() => { setReviewingCancellation(p); setRefundToWallet(p.originalMethod === 'Portefeuille'); }}
                              className="flex-1 py-1.5 bg-orange-600 text-white hover:bg-orange-700 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck size={13} /> Valider l'annulation
                            </button>
                            <button
                              type="button"
                              onClick={() => { setReviewingCancellation(p); setIsRejectingModalOpen(true); }}
                              className="px-2.5 py-1.5 bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-600 rounded-lg text-[11px] font-bold transition-all border border-slate-300 cursor-pointer flex items-center gap-1"
                            >
                              <X size={13} /> Rejeter
                            </button>
                          </div>
                        ) : (
                          <span className="w-full text-center py-1 text-[10.5px] font-bold text-orange-700 bg-orange-50 border border-orange-200 rounded-lg">
                            En attente Direction
                          </span>
                        )
                      ) : p.status === 'En attente' && (user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.ACCOUNTANT || user.is_super_admin) ? (
                        <div className="flex items-center gap-2 w-full">
                          <button
                            type="button"
                            onClick={() => setConfirmingPayment({ id: p.id, method: p.method, source: p.source, dateObj: p.dateObj, campusId: p.campusId, isGroupedSupply: p.isGroupedSupply })}
                            className="flex-1 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Check size={13} /> Valider
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectingPayment({ id: p.id, method: p.method, source: p.source, dateObj: p.dateObj, campusId: p.campusId, isGroupedSupply: p.isGroupedSupply })}
                            className="px-2.5 py-1.5 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg text-[11px] font-bold transition-all border border-rose-200 cursor-pointer"
                            title="Rejeter"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : p.status === 'Validé' && (user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.ACCOUNTANT || user.role === UserRole.SECRETARY || user.is_super_admin) ? (
                        <button
                          type="button"
                          onClick={() => openCancelModal({ id: p.id, ref: p.ref, source: p.source, originalMethod: p.originalMethod, amount: p.amount, currency: p.currency, studentId: p.studentId, dateObj: p.dateObj, campusId: p.campusId })}
                          className="px-2.5 py-1 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 border border-rose-200 cursor-pointer"
                        >
                          <AlertTriangle size={12} /> Annuler
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* VUE TABLEAU DESKTOP & IMPRESSION */}
            <div className="hidden lg:block overflow-x-auto print:block print:overflow-visible scrollbar-thin scrollbar-thumb-slate-200 scrollbar-track-transparent">
              <table className="w-full text-left border-collapse min-w-[980px]">
                <thead>
                  <tr className="bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-950 text-indigo-100 text-[10.5px] font-black uppercase tracking-wider border-b border-indigo-900/60 select-none">
                    <th className="px-2.5 py-2.5 text-center w-10">N°</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1"><Calendar size={12} className="text-indigo-400" /> Date &amp; Heure</span>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1"><Receipt size={12} className="text-indigo-400" /> Réf. Reçu</span>
                    </th>
                    <th className="px-3 py-2.5 min-w-[190px]">
                      <span className="inline-flex items-center gap-1"><Users size={12} className="text-indigo-400" /> {studentLabel}</span>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1"><Layers size={12} className="text-indigo-400" /> {classLabel}</span>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1"><Tag size={12} className="text-indigo-400" /> Type / Nature</span>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1"><CreditCard size={12} className="text-indigo-400" /> Mode</span>
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      <span className="inline-flex items-center justify-end gap-1"><DollarSign size={12} className="text-indigo-400" /> Montant</span>
                    </th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Statut</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs bg-white">
                  {paginatedPayments.map((p, index) => {
                    const isExcluded = p.status !== 'Validé';
                    const isCancelled = p.status === 'Annulé';
                    const dateAudit = getSessionDateAuditBadge(p.rawDate, selectedYearObj);
                    const isOtherSession = selectedYear !== 'all' && p.academic_year_id && p.academic_year_id !== selectedYear;
                    const categoryTag = p.isWallet ? 'Portefeuille' : p.isSupply ? 'Économat' : tuitionLabel;

                    return (
                      <tr
                        key={`${p.source}-${p.id}`}
                        className={`hover:bg-indigo-50/40 transition-colors ${isExcluded ? 'opacity-65 bg-slate-50/40' : ''}`}
                      >
                        <td className="px-2.5 py-2.5 text-center text-[11px] font-bold text-slate-400 font-mono tabular-nums">
                          {(currentPage - 1) * itemsPerPage + index + 1}
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="space-y-0.5">
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200/80 text-slate-700 font-bold text-[11px] tabular-nums">
                              <span>{p.date}</span>
                              <span className="text-[10px] text-slate-400 font-medium font-mono">{p.time}</span>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap">
                              {dateAudit.code !== 'IN_SESSION' && dateAudit.code !== 'NO_SESSION' && (
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${dateAudit.badgeClass}`}
                                  title={dateAudit.tooltip}
                                >
                                  {dateAudit.label}
                                </span>
                              )}
                              {isOtherSession && (
                                <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  {p.academicYearLabel || 'Autre session'}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="font-mono text-[11px] font-black px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800 tracking-tight inline-block">
                            {p.ref}
                          </span>
                          <span className={`text-[9.5px] font-bold block uppercase tracking-wider mt-0.5 ${p.isWallet ? 'text-purple-600' : p.isSupply ? 'text-sky-600' : 'text-slate-400'}`}>
                            {categoryTag}
                          </span>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-100/80 text-indigo-800 font-black text-[10px] flex items-center justify-center shrink-0 border border-indigo-200/50">
                              {p.studentName ? p.studentName.split(' ').map((n: string) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() : 'EL'}
                            </div>
                            <div className="min-w-0">
                              <p className="whitespace-nowrap font-bold text-slate-900 text-xs tracking-tight flex items-center gap-1.5">
                                <span>{p.studentName}</span>
                                {showCampusColumn && p.campusName && (
                                  <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                    {p.campusName}
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-slate-500 font-medium truncate max-w-[210px]">
                                {p.studentRef && <span className="font-mono font-semibold text-slate-600 mr-1.5">{p.studentRef}</span>}
                                {p.parentName ? `${p.parentName} ` : ''}
                                {p.studentPhone ? `(${p.studentPhone})` : ''}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md text-[11px] font-bold border border-slate-200/70">
                            <span className="truncate max-w-[130px]" title={p.className}>{p.className || 'Non assigné'}</span>
                          </span>
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider rounded-md border ${
                              p.isWallet
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : p.isSupply
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-100'
                            }`}
                          >
                            {p.nature}
                          </span>
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">{getMethodBadge(p.method)}</td>

                        <td className="px-3 py-2.5 whitespace-nowrap text-right">
                          {p.currency === 'USD' ? (
                            <div className="space-y-0.5">
                              <span className={`text-xs font-black font-mono tabular-nums ${isCancelled ? 'line-through text-slate-400' : isExcluded ? 'text-slate-500' : 'text-teal-900'}`}>
                                {fmtNum(p.amount, 2)} USD
                              </span>
                              <span className="text-[10px] text-slate-500 font-semibold block font-mono tabular-nums">
                                ≈ {fmtNum(p.amount_htg_equivalent || p.amount)} HTG
                              </span>
                            </div>
                          ) : (
                            <span className={`text-xs font-black font-mono tabular-nums ${isCancelled ? 'line-through text-slate-400' : isExcluded ? 'text-slate-500' : 'text-emerald-900'}`}>
                              {fmtNum(p.amount)} HTG
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap text-center">
                          <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${getStatusStyle(p.status)}`}>
                            {p.status === 'Validé' && <CheckCircle2 size={11} />}
                            {p.status === 'En attente' && <Clock size={11} />}
                            {p.status === 'Annulations à valider' && <Clock size={11} className="animate-pulse text-orange-600" />}
                            {p.status === 'Annulé' && <XCircle size={11} />}
                            {p.status === 'Annulations à valider' ? 'Annul. à valider' : p.status}
                          </div>
                          {p.status === 'Annulations à valider' && p.cancelReason && (
                            <p className="text-[9.5px] text-orange-700 mt-0.5 italic max-w-[140px] mx-auto truncate" title={`Demandé par ${p.cancelRequestedByName || 'un agent'}: ${p.cancelReason}`}>
                              {p.cancelReason}
                            </p>
                          )}
                          {p.status === 'Annulé' && p.cancelReason && (
                            <p className="text-[9.5px] text-rose-500 mt-0.5 italic max-w-[130px] mx-auto truncate" title={p.cancelReason}>
                              {p.cancelReason}
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap text-center">
                          {p.status === 'Annulations à valider' ? (
                            canUserApproveCancellation(user) ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => { setReviewingCancellation(p); setRefundToWallet(p.originalMethod === 'Portefeuille'); }}
                                  className="px-2 py-1 bg-orange-600 hover:bg-orange-700 text-white font-bold text-[10.5px] rounded-md transition-all inline-flex items-center gap-1 cursor-pointer"
                                  title="Examiner et valider l'annulation"
                                >
                                  <ShieldCheck size={12} /> Valider
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setReviewingCancellation(p); setIsRejectingModalOpen(true); }}
                                  className="p-1 bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-600 rounded-md transition-all border border-slate-200 cursor-pointer"
                                  title="Rejeter la demande d'annulation"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] font-bold text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200">
                                Direction
                              </span>
                            )
                          ) : p.status === 'En attente' && (user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.ACCOUNTANT || user.is_super_admin) ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setConfirmingPayment({ id: p.id, method: p.method, source: p.source, dateObj: p.dateObj, campusId: p.campusId, isGroupedSupply: p.isGroupedSupply })}
                                className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white rounded-md text-[10.5px] font-bold transition-all inline-flex items-center gap-1 border border-emerald-200 cursor-pointer"
                                title="Valider la transaction"
                              >
                                <Check size={12} /> Valider
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectingPayment({ id: p.id, method: p.method, source: p.source, dateObj: p.dateObj, campusId: p.campusId, isGroupedSupply: p.isGroupedSupply })}
                                className="p-1 bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white rounded-md transition-all border border-rose-200 cursor-pointer"
                                title="Rejeter la transaction"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : p.status === 'Validé' && (user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.ACCOUNTANT || user.role === UserRole.SECRETARY || user.is_super_admin) ? (
                            <button
                              type="button"
                              onClick={() => openCancelModal({ id: p.id, ref: p.ref, source: p.source, originalMethod: p.originalMethod, amount: p.amount, currency: p.currency, studentId: p.studentId, dateObj: p.dateObj, campusId: p.campusId })}
                              className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold text-[10.5px] rounded-md border border-rose-200/70 transition-all inline-flex items-center gap-1 cursor-pointer"
                              title="Annuler cette transaction"
                            >
                              <AlertTriangle size={11} /> Annuler
                            </button>
                          ) : (
                            <span className="text-slate-300 font-bold text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                <tfoot className="border-t-2 border-slate-200">
                  <tr className="bg-slate-100/90 text-slate-700 font-extrabold text-xs">
                    <td colSpan={7} className="px-3 py-2.5 text-right">
                      <span className="text-[10.5px] uppercase tracking-wider text-slate-500 font-black">
                        Sous-total Page {currentPage} ({paginatedPayments.length} ligne{paginatedPayments.length > 1 ? 's' : ''}) :
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono font-black text-xs tabular-nums">
                      {pageSubtotals.foreignUSD > 0 && pageSubtotals.localHTG === 0 ? (
                        <>
                          <span className="text-teal-800">{fmtNum(pageSubtotals.foreignUSD, 2)} USD</span>
                          <span className="block text-[10px] text-slate-500 font-bold">
                            ≈ {fmtNum(pageSubtotals.totalEquivHTG)} HTG
                          </span>
                        </>
                      ) : pageSubtotals.foreignUSD > 0 ? (
                        <>
                          <span className="text-emerald-800">{fmtNum(pageSubtotals.totalEquivHTG)} HTG eq.</span>
                          <span className="block text-[10px] text-teal-800 font-bold">
                            {fmtNum(pageSubtotals.localHTG)} HTG + {fmtNum(pageSubtotals.foreignUSD, 2)} USD
                          </span>
                        </>
                      ) : (
                        <span className="text-emerald-800">{fmtNum(pageSubtotals.localHTG)} HTG</span>
                      )}
                    </td>
                    <td colSpan={2} className="px-3 py-2.5"></td>
                  </tr>

                  <tr className="bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-950 text-white font-extrabold text-xs border-t border-indigo-900/60">
                    <td colSpan={7} className="px-3 py-3 text-right">
                      <span className="text-[10.5px] uppercase tracking-wider text-indigo-300 font-black">
                        Total Validé Filtré ({filteredPayments.length} transaction{filteredPayments.length > 1 ? 's' : ''}) :
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap font-mono font-black text-xs tabular-nums text-white">
                      {filteredTotals.foreignUSD > 0 && filteredTotals.localHTG === 0 ? (
                        <>
                          <span className="text-teal-300 text-sm">{fmtNum(filteredTotals.foreignUSD, 2)} USD</span>
                          <span className="block text-[10.5px] text-emerald-300 font-bold">
                            ≈ {fmtNum(filteredTotals.totalEquivHTG)} HTG
                          </span>
                        </>
                      ) : filteredTotals.foreignUSD > 0 ? (
                        <>
                          <span className="text-emerald-300 text-sm">{fmtNum(filteredTotals.totalEquivHTG)} HTG eq.</span>
                          <span className="block text-[10.5px] text-teal-200 font-bold">
                            {fmtNum(filteredTotals.localHTG)} HTG + {fmtNum(filteredTotals.foreignUSD, 2)} USD
                          </span>
                        </>
                      ) : (
                        <span className="text-emerald-300 text-sm">{fmtNum(filteredTotals.localHTG)} HTG</span>
                      )}
                    </td>
                    <td colSpan={2} className="px-3 py-3"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-2.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 bg-slate-50/50 print:hidden">
            <p className="text-xs text-slate-500 font-medium tabular-nums">
              Affichage de <span className="font-bold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> à{' '}
              <span className="font-bold text-slate-900">{Math.min(currentPage * itemsPerPage, filteredPayments.length)}</span> sur{' '}
              <span className="font-bold text-slate-900">{filteredPayments.length}</span> résultats
            </p>
            <div className="flex gap-1 flex-wrap justify-center">
              {Array.from({ length: totalPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCurrentPage(idx + 1)}
                  className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                    currentPage === idx + 1
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 bg-white'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* MODAL DE VALIDATION */}
      <Modal
        isOpen={!!confirmingPayment}
        onClose={() => !isProcessing && setConfirmingPayment(null)}
        title="Validation de Paiement"
        hideDefaultActions
      >
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl flex items-start gap-3 text-amber-800">
            <Clock className="shrink-0 mt-0.5" size={18} />
            <div className="text-xs leading-relaxed">
              <p className="font-bold mb-0.5">Confirmation de réception des fonds</p>
              <p className="opacity-90">
                Vous êtes sur le point de valider ce paiement par <strong>{confirmingPayment?.method}</strong>.
                Assurez-vous que les fonds sont bien disponibles sur le compte de {school?.name ? school.name : "l'établissement"}.
              </p>
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setConfirmingPayment(null)}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleValidatePayment}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-xs hover:bg-emerald-700 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isProcessing ? <><Loader2 size={15} className="animate-spin" /> Validation...</> : <><CheckCircle2 size={15} /> Confirmer</>}
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE REJET */}
      <Modal
        isOpen={!!rejectingPayment}
        onClose={() => !isProcessing && setRejectingPayment(null)}
        title="Rejet de Paiement"
        hideDefaultActions
      >
        <div className="space-y-4">
          <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-xl flex items-start gap-3 text-rose-800">
            <XCircle className="shrink-0 mt-0.5" size={18} />
            <div className="text-xs leading-relaxed">
              <p className="font-bold mb-0.5">Annulation de la transaction</p>
              <p className="opacity-90">
                Vous êtes sur le point de rejeter ce paiement par <strong>{rejectingPayment?.method}</strong>.
                Cette action marquera la transaction comme annulée et le montant restera dû par {withLeLaElision(studentLower)}.
              </p>
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setRejectingPayment(null)}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handleRejectPayment}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-rose-600 text-white rounded-xl font-bold text-xs hover:bg-rose-700 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isProcessing ? <><Loader2 size={15} className="animate-spin" /> Rejet...</> : <><XCircle size={15} /> Rejeter</>}
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE SAISIE D'ANNULATION (AGENT OU DIRECTION) */}
      <Modal
        isOpen={!!cancellingTransaction}
        onClose={() => !isProcessing && setCancellingTransaction(null)}
        title={canUserApproveCancellation(user) ? "Annulation de Transaction (Direction)" : "Demande d'Annulation"}
        hideDefaultActions
      >
        <div className="space-y-4">
          {!canUserApproveCancellation(user) ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setCancellationMode('WORKFLOW')}
                  className={`py-1.5 px-2.5 text-[11px] font-black rounded-lg transition-all cursor-pointer ${
                    cancellationMode === 'WORKFLOW'
                      ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  1. Transmettre à la Direction
                </button>
                <button
                  type="button"
                  onClick={() => setCancellationMode('IMMEDIATE')}
                  className={`py-1.5 px-2.5 text-[11px] font-black rounded-lg transition-all cursor-pointer ${
                    cancellationMode === 'IMMEDIATE'
                      ? 'bg-white text-slate-900 shadow-2xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  2. Superviseur sur place
                </button>
              </div>

              {cancellationMode === 'WORKFLOW' ? (
                <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-start gap-2.5 text-amber-900 text-xs">
                  <Clock className="shrink-0 mt-0.5 text-amber-600" size={16} />
                  <p className="leading-relaxed">
                    Votre saisie transmet une demande à la Direction. Le solde {withDeElision(studentLower)} reste <strong>intact</strong> jusqu'à validation.
                  </p>
                </div>
              ) : (
                <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl flex items-start gap-2.5 text-rose-900 text-xs">
                  <Lock className="shrink-0 mt-0.5 text-rose-600" size={16} />
                  <p className="leading-relaxed">
                    Un Administrateur ou membre de la Direction peut saisir ses identifiants pour valider immédiatement sans fermer votre session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-start gap-2.5 text-emerald-900 text-xs">
              <ShieldCheck className="shrink-0 mt-0.5 text-emerald-600" size={18} />
              <p className="leading-relaxed">
                Le solde financier {withDeElision(studentLower)} sera automatiquement recalculé et l'opération archivée dans le journal d'audit.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
              Motif obligatoire de l'annulation *
            </label>
            <textarea
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition-all min-h-[70px]"
              placeholder="Ex: Erreur de saisie, versement en double, chèque sans provision..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              disabled={isProcessing}
            />
          </div>

          {cancellingTransaction?.originalMethod !== 'Portefeuille' && (
            <label className="flex items-center gap-2.5 p-3 border border-slate-200 rounded-xl bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
              <input
                type="checkbox"
                className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500 border-slate-300"
                checked={refundToWallet}
                onChange={(e) => setRefundToWallet(e.target.checked)}
                disabled={isProcessing}
              />
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Wallet size={13} className="text-indigo-600" />
                  Rembourser en avoir sur le portefeuille {withDeElision(studentLower)}
                </span>
                <span className="text-[10.5px] text-slate-500">
                  Crédite automatiquement le portefeuille au lieu d'une sortie de caisse.
                </span>
              </div>
            </label>
          )}

          {!canUserApproveCancellation(user) && cancellationMode === 'IMMEDIATE' && (
            <div className="border-t border-slate-100 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-slate-900 font-bold text-xs">
                  <Lock size={14} className="text-rose-600" />
                  <span>Signature Superviseur</span>
                </div>
                <span className="text-[10px] px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-full font-bold">
                  Sans déconnexion
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <div className="space-y-1">
                  <label className="text-[10.5px] font-semibold text-slate-600">Email du superviseur</label>
                  <input
                    type="email"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:border-rose-500 font-mono"
                    placeholder="directeur@etablissement.pro"
                    value={validatorEmail}
                    onChange={(e) => setValidatorEmail(e.target.value)}
                    disabled={isProcessing}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10.5px] font-semibold text-slate-600">Mot de passe du superviseur</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 outline-none focus:border-rose-500 font-mono pr-10"
                      placeholder="••••••••"
                      value={validatorPassword}
                      onChange={(e) => setValidatorPassword(e.target.value)}
                      disabled={isProcessing}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setCancellingTransaction(null);
                setCancelReason('');
                setRefundToWallet(false);
                setValidatorEmail('');
                setValidatorPassword('');
              }}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold text-xs hover:bg-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
            >
              Fermer
            </button>
            <button
              type="button"
              onClick={handleCancelTransaction}
              disabled={
                isProcessing ||
                !cancelReason.trim() ||
                (!canUserApproveCancellation(user) && cancellationMode === 'IMMEDIATE' && (!validatorEmail.trim() || !validatorPassword.trim()))
              }
              className={`flex-1 px-4 py-2 text-white rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer ${
                !canUserApproveCancellation(user) && cancellationMode === 'WORKFLOW'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {isProcessing ? (
                <><Loader2 size={14} className="animate-spin" /> Traitement...</>
              ) : !canUserApproveCancellation(user) && cancellationMode === 'WORKFLOW' ? (
                <><Clock size={14} /> Transmettre</>
              ) : (
                <><ShieldCheck size={14} /> Valider l'annulation</>
              )}
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE RÉVISION D'UNE DEMANDE D'ANNULATION EN ATTENTE (DIRECTION / ADMIN) */}
      <Modal
        isOpen={!!reviewingCancellation && !isRejectingModalOpen}
        onClose={() => !isProcessing && setReviewingCancellation(null)}
        title="Validation d'Annulation — Direction"
        hideDefaultActions
      >
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl flex items-start gap-2.5 text-amber-900 text-xs">
            <Clock className="shrink-0 mt-0.5 text-orange-600 animate-pulse" size={18} />
            <p className="leading-relaxed">
              Le solde {withDeElision(studentLower)} est actuellement <strong>intact</strong>. Votre décision confirmera l'annulation ou rejettera la demande.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-1.5 text-xs">
            <div className="flex justify-between items-center py-0.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-semibold">Référence :</span>
              <span className="font-mono font-black text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                {reviewingCancellation?.ref}
              </span>
            </div>
            <div className="flex justify-between items-center py-0.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-semibold">{studentLabel} :</span>
              <span className="font-bold text-slate-900">{reviewingCancellation?.studentName}</span>
            </div>
            <div className="flex justify-between items-center py-0.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-semibold">{classLabel} :</span>
              <span className="font-semibold text-slate-700">{reviewingCancellation?.className}</span>
            </div>
            <div className="flex justify-between items-center py-0.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-semibold">Montant :</span>
              <span className="font-mono font-black text-slate-900 text-sm tabular-nums">
                {fmtNum(reviewingCancellation?.amount, reviewingCancellation?.currency === 'USD' ? 2 : 0)} {reviewingCancellation?.currency || 'HTG'}
              </span>
            </div>
            <div className="flex justify-between items-center py-0.5 border-b border-slate-200/60">
              <span className="text-slate-500 font-semibold">Agent :</span>
              <span className="font-bold text-slate-800">
                {reviewingCancellation?.cancelRequestedByName || 'Agent de caisse'}
              </span>
            </div>
            <div className="pt-1">
              <span className="text-slate-500 font-bold block mb-1">Motif :</span>
              <div className="p-2 bg-white border border-amber-200 rounded-lg text-amber-950 font-medium italic text-xs">
                « {reviewingCancellation?.cancelReason || 'Aucun motif renseigné'} »
              </div>
            </div>
          </div>

          {reviewingCancellation?.originalMethod !== 'Portefeuille' && (
            <label className="flex items-center gap-2.5 p-3 border border-slate-200 rounded-xl bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
              <input
                type="checkbox"
                className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500 border-slate-300"
                checked={refundToWallet}
                onChange={(e) => setRefundToWallet(e.target.checked)}
                disabled={isProcessing}
              />
              <div className="flex flex-col">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Wallet size={13} className="text-indigo-600" />
                  Rembourser en avoir sur le portefeuille {withDeElision(studentLower)}
                </span>
                <span className="text-[10.5px] text-slate-500">
                  Crédite le portefeuille au lieu d'une sortie de caisse physique.
                </span>
              </div>
            </label>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => { setReviewingCancellation(null); setRefundToWallet(false); }}
              disabled={isProcessing}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Fermer
            </button>
            <button
              type="button"
              onClick={() => setIsRejectingModalOpen(true)}
              disabled={isProcessing}
              className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-1"
            >
              <X size={14} /> Rejeter
            </button>
            <button
              type="button"
              onClick={() => handleApprovePendingCancellation(reviewingCancellation)}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              {isProcessing ? <><Loader2 size={14} className="animate-spin" /> Validation...</> : <><ShieldCheck size={14} /> Approuver</>}
            </button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE REJET DE LA DEMANDE D'ANNULATION (DIRECTION / ADMIN) */}
      <Modal
        isOpen={isRejectingModalOpen && !!reviewingCancellation}
        onClose={() => !isProcessing && setIsRejectingModalOpen(false)}
        title="Rejet de la demande d'annulation"
        hideDefaultActions
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Indiquez la raison du refus. Le paiement demeurera <strong>VALIDE</strong> et continuera de couvrir les frais ({tuitionLabel.toLowerCase()}) {withDeElision(studentLower)}.
          </p>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
              Motif du rejet par la Direction
            </label>
            <textarea
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition-all min-h-[70px]"
              placeholder="Ex: Reçu déjà remis, versement vérifié sur le relevé bancaire..."
              value={adminRejectionReason}
              onChange={(e) => setAdminRejectionReason(e.target.value)}
              disabled={isProcessing}
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setIsRejectingModalOpen(false)}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Retour
            </button>
            <button
              type="button"
              onClick={handleRejectPendingCancellation}
              disabled={isProcessing}
              className="flex-1 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              {isProcessing ? <><Loader2 size={14} className="animate-spin" /> Rejet...</> : <><X size={14} /> Confirmer le rejet</>}
            </button>
          </div>
        </div>
      </Modal>

      <style>{`
        @media print {
          body {
            background: white;
          }
          .print\\:hidden {
            display: none !important;
          }
          .print\\:block {
            display: block !important;
          }
          .print\\:shadow-sm {
            box-shadow: none !important;
          }
          .print\\:border-none {
            border: none !important;
          }
          .print\\:overflow-visible {
            overflow: visible !important;
          }
          th:last-child, td:last-child {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
};

export default PaymentHistoryList;

