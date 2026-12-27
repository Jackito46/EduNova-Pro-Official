import React, { useState, useMemo, useEffect } from 'react';
import { supabase } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import { 
  Search, 
  Printer, 
  FileText, 
  ChevronDown, 
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X, 
  History, 
  User, 
  Layers,
  CheckCircle2,
  Calendar,
  Eye,
  AlertCircle,
  XCircle,
  RefreshCcw,
  ShieldCheck,
  Receipt,
  SearchCheck,
  Clock,
  Sparkles,
  Banknote,
  Smartphone,
  Landmark,
  Wallet,
  Copy,
  Check,
  Globe,
  Zap,
  QrCode,
  MoveHorizontal,
  Maximize2,
  Minimize2,
  SlidersHorizontal
} from 'lucide-react';
import { generateReceiptQRCode } from '../utils/receiptVerification';
import { toast } from 'sonner';
import { UserProfile } from '../types';
import { formatStudentName } from '../utils/formatters';
import { DailyCashClosureModal } from './DailyCashClosureModal';
import { ModernRegistrySkeleton, FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { ThermalReceiptModal, ThermalReceiptData } from './ThermalReceiptModal';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { SelectPill, SelectOption } from './SelectPill';
import { DatePickerPill } from './DatePickerPill';
import { getAcademicYearScope } from '../utils/academicYearScope';
import { resolveEffectiveCampusId, shouldIncludeUntaggedCampusRows } from '../utils/campusScope';
import { parseCancellationInfo } from '../services/cancellationWorkflowService';
import { isWalletDeposit } from '../src/utils/payment';

const EXCLUDED_ENROLLMENT_STATUSES = new Set([
  'ANNULE',
  'ANNULÉ',
  'CANCELLED',
  'REJECTED',
  'REJETE',
  'REJETÉ'
]);

type ReceiptStatusCode = 'VALIDATED' | 'WALLET_CREDIT' | 'PENDING' | 'CANCEL_PENDING' | 'CANCELLED' | 'REJECTED';

interface ReceiptStatusMeta {
  code: ReceiptStatusCode;
  label: string;
  shortLabel: string;
  isCountedInTotal: boolean;
  isWalletCredit?: boolean;
  badgeClass: string;
  tooltip: string;
}

const getReceiptStatusMeta = (p: any): ReceiptStatusMeta => {
  const rawStatus = String(p?.status || '').trim().toUpperCase();
  const rawMethod = String(p?.original_payment_method || p?.payment_method || '').trim().toUpperCase();
  const rawMoncash = String(p?.moncash_status || '').trim().toUpperCase();
  const cancelInfo = parseCancellationInfo(p);

  if (
    cancelInfo.isCancelled ||
    rawStatus === 'ANNULE' ||
    rawStatus === 'ANNULÉ' ||
    rawStatus === 'CANCELLED'
  ) {
    return {
      code: 'CANCELLED',
      label: 'Annulé',
      shortLabel: 'Annulé',
      isCountedInTotal: false,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: 'Reçu annulé — exclu des recettes effectives'
    };
  }

  if (
    rawMethod.includes('REJETÉ') ||
    rawMethod.includes('REJETE') ||
    rawStatus === 'REJETE' ||
    rawStatus === 'REJETÉ' ||
    rawStatus === 'REJECTED' ||
    rawStatus === 'FAILED' ||
    rawMoncash === 'FAILED'
  ) {
    return {
      code: 'REJECTED',
      label: 'Rejeté',
      shortLabel: 'Rejeté',
      isCountedInTotal: false,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: 'Paiement rejeté — exclu des recettes effectives'
    };
  }

  if (cancelInfo.isPending) {
    return {
      code: 'CANCEL_PENDING',
      label: 'Annul. à valider',
      shortLabel: 'Annul. dem.',
      isCountedInTotal: false,
      badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
      tooltip: "Demande d'annulation en attente — exclu des recettes validées"
    };
  }

  if (
    rawMethod.includes('EN ATTENTE') ||
    rawStatus === 'EN_ATTENTE' ||
    rawStatus === 'PENDING' ||
    rawMoncash === 'PENDING'
  ) {
    return {
      code: 'PENDING',
      label: 'En attente',
      shortLabel: 'Attente',
      isCountedInTotal: false,
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      tooltip: 'Paiement en attente de validation — exclu des recettes validées'
    };
  }

  if (isWalletDeposit(p)) {
    return {
      code: 'WALLET_CREDIT',
      label: 'Avoir Portefeuille',
      shortLabel: 'Avoir',
      isCountedInTotal: false,
      isWalletCredit: true,
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      tooltip: 'Crédit / Avoir portefeuille — reçu interne non inclus dans les Recettes Effectives afin d’éviter tout double comptage lors de sa consommation'
    };
  }

  return {
    code: 'VALIDATED',
    label: 'Validé',
    shortLabel: 'Validé',
    isCountedInTotal: true,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    tooltip: 'Paiement validé et comptabilisé dans les Recettes Effectives'
  };
};

type SessionDateAuditCode = 'BEFORE_CREATION' | 'PRE_SESSION' | 'POST_SESSION' | 'IN_SESSION' | 'NO_SESSION';

interface SessionDateAuditMeta {
  code: SessionDateAuditCode;
  label: string;
  badgeClass: string;
  tooltip: string;
}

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

const formatLocalDateFR = (val: any): string => {
  const d = toLocalDayStart(val);
  return d ? d.toLocaleDateString('fr-FR') : '';
};

const getSessionDateAudit = (paymentCreatedAt: any, targetYearObj: any): SessionDateAuditMeta => {
  if (!targetYearObj) {
    return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  }
  const pDay = toLocalDayStart(paymentCreatedAt);
  if (!pDay) {
    return { code: 'NO_SESSION', label: '', badgeClass: '', tooltip: '' };
  }
  const createdDay = toLocalDayStart(targetYearObj.created_at);
  const startDay = toLocalDayStart(targetYearObj.start_date);
  const endDay = toLocalDayStart(targetYearObj.end_date);

  if (createdDay && pDay.getTime() < createdDay.getTime()) {
    return {
      code: 'BEFORE_CREATION',
      label: 'Antérieur création',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      tooltip: `Date du reçu antérieure à la création de la session ${targetYearObj.label || ''} (${formatLocalDateFR(targetYearObj.created_at)}) — vérifiez l'affectation de session`
    };
  }
  if (startDay && pDay.getTime() < startDay.getTime()) {
    return {
      code: 'PRE_SESSION',
      label: 'Pré-rentrée',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      tooltip: `Paiement anticipé reçu après la création (${createdDay ? formatLocalDateFR(targetYearObj.created_at) : '—'}) et avant le début des cours (${formatLocalDateFR(targetYearObj.start_date)})`
    };
  }
  if (endDay && pDay.getTime() > endDay.getTime()) {
    return {
      code: 'POST_SESSION',
      label: 'Après clôture',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      tooltip: `Paiement enregistré après la fin officielle de la session ${targetYearObj.label || ''} (${formatLocalDateFR(targetYearObj.end_date)})`
    };
  }
  return {
    code: 'IN_SESSION',
    label: '',
    badgeClass: '',
    tooltip: `Date conforme à la session ${targetYearObj.label || ''}`
  };
};

interface ReceiptTotals {
  foreignUSD: number;
  localHTG: number;
  totalEquivHTG: number;
  grossEquivHTG: number;
  excludedEquivHTG: number;
  walletCreditEquivHTG: number;
  validCount: number;
  excludedCount: number;
  walletCreditCount: number;
  pendingCount: number;
  cancelPendingCount: number;
  cancelledCount: number;
  rejectedCount: number;
  nonRevenueCount: number;
  nonRevenueEquivHTG: number;
  beforeCreationCount: number;
  preSessionCount: number;
  otherSessionCount: number;
}

const computeReceiptTotals = (list: any[]): ReceiptTotals => {
  let foreignUSD = 0;
  let localHTG = 0;
  let totalEquivHTG = 0;
  let grossEquivHTG = 0;
  let excludedEquivHTG = 0;
  let walletCreditEquivHTG = 0;
  let validCount = 0;
  let excludedCount = 0;
  let walletCreditCount = 0;
  let pendingCount = 0;
  let cancelPendingCount = 0;
  let cancelledCount = 0;
  let rejectedCount = 0;
  let beforeCreationCount = 0;
  let preSessionCount = 0;
  let otherSessionCount = 0;

  list.forEach((p) => {
    const statusMeta: ReceiptStatusMeta = p.receipt_status || getReceiptStatusMeta(p);
    const equivHTG = Number(p.equiv_amount_htg ?? p.amount_htg_equivalent ?? p.amount ?? 0);
    grossEquivHTG += equivHTG;

    if (p.session_date_audit?.code === 'BEFORE_CREATION') beforeCreationCount += 1;
    if (p.session_date_audit?.code === 'PRE_SESSION') preSessionCount += 1;
    if (p.is_other_session) otherSessionCount += 1;

    if (!statusMeta.isCountedInTotal) {
      if (statusMeta.code === 'WALLET_CREDIT') {
        walletCreditCount += 1;
        walletCreditEquivHTG += equivHTG;
      } else {
        excludedCount += 1;
        excludedEquivHTG += equivHTG;
        if (statusMeta.code === 'CANCELLED') cancelledCount += 1;
        else if (statusMeta.code === 'REJECTED') rejectedCount += 1;
        else if (statusMeta.code === 'CANCEL_PENDING') cancelPendingCount += 1;
        else pendingCount += 1;
      }
      return;
    }

    validCount += 1;
    totalEquivHTG += equivHTG;
    if (p.currency === 'USD' || p.is_foreign_currency) {
      foreignUSD += Number(p.paid_amount ?? p.amount ?? 0);
    } else {
      localHTG += Number(p.paid_amount ?? p.amount ?? 0);
    }
  });

  return {
    foreignUSD,
    localHTG,
    totalEquivHTG,
    grossEquivHTG,
    excludedEquivHTG,
    walletCreditEquivHTG,
    validCount,
    excludedCount,
    walletCreditCount,
    pendingCount,
    cancelPendingCount,
    cancelledCount,
    rejectedCount,
    nonRevenueCount: excludedCount + walletCreditCount,
    nonRevenueEquivHTG: excludedEquivHTG + walletCreditEquivHTG,
    beforeCreationCount,
    preSessionCount,
    otherSessionCount
  };
};

const formatExcludedBreakdown = (t: ReceiptTotals): string => {
  const parts: string[] = [];
  if (t.cancelledCount > 0) parts.push(`${t.cancelledCount} annulé${t.cancelledCount > 1 ? 's' : ''}`);
  if (t.rejectedCount > 0) parts.push(`${t.rejectedCount} rejeté${t.rejectedCount > 1 ? 's' : ''}`);
  if (t.cancelPendingCount > 0) parts.push(`${t.cancelPendingCount} annul. dem.`);
  if (t.pendingCount > 0) parts.push(`${t.pendingCount} en attente`);
  if (t.walletCreditCount > 0) parts.push(`${t.walletCreditCount} avoir${t.walletCreditCount > 1 ? 's' : ''} (${t.walletCreditEquivHTG.toLocaleString('fr-FR')} HTG)`);
  return parts.join(' • ');
};

const renderReceiptStatusIcon = (code: ReceiptStatusCode) => {
  if (code === 'CANCELLED' || code === 'REJECTED') {
    return <XCircle size={13} className="text-rose-500 shrink-0" />;
  }
  if (code === 'CANCEL_PENDING') {
    return <AlertCircle size={13} className="text-orange-500 shrink-0" />;
  }
  if (code === 'PENDING') {
    return <Clock size={13} className="text-amber-500 shrink-0" />;
  }
  if (code === 'WALLET_CREDIT') {
    return <Wallet size={13} className="text-indigo-500 shrink-0" />;
  }
  return <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />;
};

const ReceiptManagementView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { school, terminology, currentCampusId, campuses, activeAcademicYear, selectedAcademicYearId } = useSchool();
  const effectiveSchoolId = user?.school_id || school?.id;
  const effectiveCampusId = useMemo(
    () => resolveEffectiveCampusId(user, currentCampusId, campuses),
    [user, currentCampusId, campuses]
  );
  const includeUntaggedCampus = useMemo(
    () => shouldIncludeUntaggedCampusRows(effectiveCampusId, campuses),
    [effectiveCampusId, campuses]
  );
  const [schoolDetails, setSchoolDetails] = useState<any>(null);
  const [cashierName, setCashierName] = useState<string>('');

  const activeCampusName = useMemo(() => {
    if (!campuses || campuses.length === 0) return 'Siège Principal';
    if (campuses.length === 1) return campuses[0].name;
    if (!effectiveCampusId) return 'Tous les campus';
    const found = campuses.find(c => c.id === effectiveCampusId);
    return found ? found.name : 'Tous les campus';
  }, [effectiveCampusId, campuses]);

  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState('');
  const [rcpAutoMode, setRcpAutoMode] = useState<boolean>(false);
  const [rcpSuffix, setRcpSuffix] = useState<string>('');
  const [deepSearch, setDeepSearch] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedClass, setSelectedClass] = useState('all');
  const [dateFilter, setDateFilter] = useState("Toutes les dates");
  
  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const [customDate, setCustomDate] = useState<string>(todayStr);
  const [activeView, setActiveView] = useState<'journal' | 'generator'>('journal');
  const [isClosureModalOpen, setIsClosureModalOpen] = useState(false);

  // Pagination pour le tableau du Journal des Reçus
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(15);
  
  // Ascenseurs et navigation responsive (écrans 13"-15" pouces avec sidebar ouverte)
  const tableContainerRef = React.useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);
  const [isScrollable, setIsScrollable] = useState<boolean>(false);
  const [isScrollHeightMode, setIsScrollHeightMode] = useState<boolean>(false);

  const checkScroll = () => {
    const el = tableContainerRef.current;
    if (!el) return;
    const hasOverflow = el.scrollWidth > el.clientWidth + 5;
    setIsScrollable(hasOverflow);
    setCanScrollLeft(el.scrollLeft > 15);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 15);
  };

  const scrollTable = (direction: 'left' | 'right') => {
    const el = tableContainerRef.current;
    if (!el) return;
    const delta = direction === 'left' ? -350 : 350;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };
  
  // Options de filtrage de dates harmonisées (SelectPill)
  const dateFilterOptions: SelectOption[] = useMemo(() => [
    { value: "Aujourd'hui", label: "Aujourd'hui", description: "Transactions du jour" },
    { value: 'Cette semaine', label: 'Cette semaine', description: "Depuis début de semaine" },
    { value: 'Ce mois', label: 'Ce mois', description: "Mois civil en cours" },
    { value: 'Date précise', label: 'Date précise', description: "Sélectionner au calendrier" },
    { value: 'Toutes les dates', label: 'Toutes les dates', description: "Historique complet" },
  ], []);

  // States du Générateur
  const [genYear, setGenYear] = useState('');
  const [genClass, setGenClass] = useState('');
  const [selectedGenStudent, setSelectedGenStudent] = useState<any | null>(null);

  const [printPreview, setPrintPreview] = useState<any | null>(null);

  const thermalReceiptData = useMemo<ThermalReceiptData | null>(() => {
    if (!printPreview) return null;
    const paidAmt = Number(printPreview.paid_amount ?? printPreview.amount ?? 0);
    const equivHTG = printPreview.equiv_amount_htg || (printPreview.exchange_rate_applied ? Math.round(paidAmt * printPreview.exchange_rate_applied) : undefined);
    
    return {
      id: printPreview.id,
      reference: printPreview.ref || printPreview.reference_number,
      receipt_number: printPreview.ref || printPreview.receipt_number || (printPreview.id ? `RCP-${printPreview.id.substring(0, 8).toUpperCase()}` : undefined),
      created_at: printPreview.created_at || printPreview.date,
      date: printPreview.date,
      studentName: printPreview.studentName || printPreview.student_name || terminology.student,
      studentCode: printPreview.matricule || printPreview.student_code,
      studentClass: printPreview.classe || printPreview.class_name,
      parentName: printPreview.parent_name,
      parentPhone: printPreview.parent_phone,
      amount: paidAmt,
      currency: printPreview.currency || 'HTG',
      feeType: printPreview.nature || printPreview.fee_type || terminology.tuition,
      feeTypeLabel: printPreview.nature || printPreview.fee_type || terminology.tuition,
      paymentMethod: String(printPreview.original_payment_method || printPreview.payment_method || 'Cash').replace(' (EN ATTENTE)', '').replace(' (REJETÉ)', ''),
      cashierName: printPreview.cashier_name || cashierName || 'Comptabilité',
      campusName: printPreview.campus_name || (activeCampusName && activeCampusName !== 'Tous les campus' ? activeCampusName : undefined),
      notes: printPreview.description,
      status: (() => {
        const meta: ReceiptStatusMeta = printPreview.receipt_status || getReceiptStatusMeta(printPreview);
        if (meta.code === 'CANCELLED') return 'ANNULE';
        if (meta.code === 'REJECTED') return 'REJETE';
        if (meta.code === 'PENDING') return 'EN_ATTENTE';
        return printPreview.status;
      })(),
      exchangeRateApplied: printPreview.exchange_rate_applied || schoolDetails?.exchange_rate,
      convertedAmountHTG: equivHTG,
      originalAmountUSD: (printPreview.planned_usd_bareme && printPreview.planned_usd_bareme >= 1) ? printPreview.planned_usd_bareme : (printPreview.currency === 'USD' ? paidAmt : undefined)
    };
  }, [printPreview, cashierName, schoolDetails, activeCampusName, terminology.student, terminology.tuition]);

  useEffect(() => {
    const fetchContext = async () => {
      if (!effectiveSchoolId) return;
      try {
        setLoading(true);
        const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', user.id).single();
        if (profile) setCashierName(profile.full_name || '');

        const { data: schoolData } = await supabase.from('schools').select('name, address, phone, logo_url, exchange_rate').eq('id', effectiveSchoolId).maybeSingle();
        
        const cachedLogo = localStorage.getItem(`school_logo_${effectiveSchoolId}`);
        const cachedName = localStorage.getItem(`school_name_${effectiveSchoolId}`);

        if (schoolData) {
          setSchoolDetails({
            ...schoolData,
            logo_url: schoolData.logo_url || cachedLogo
          });
          // Sync cache
          if (schoolData.logo_url) localStorage.setItem(`school_logo_${effectiveSchoolId}`, schoolData.logo_url);
          if (schoolData.name) localStorage.setItem(`school_name_${effectiveSchoolId}`, schoolData.name);
        } else if (cachedLogo || cachedName) {
          setSchoolDetails({
            name: cachedName || 'Institution Scolaire',
            logo_url: cachedLogo,
            address: '',
            phone: ''
          });
        }

        const { data: yearsData } = await supabase.from('academic_years').select('*').eq('school_id', effectiveSchoolId).order('label', { ascending: false });
        if (yearsData) {
          setAcademicYears(yearsData);
          const preferredId = selectedAcademicYearId || activeAcademicYear?.id;
          const preferred = preferredId ? yearsData.find(y => y.id === preferredId) : null;
          const active = preferred || yearsData.find(y => y.status === 'ACTIVE') || yearsData[0];
          if (active) {
            setSelectedYear(prev => (prev && yearsData.some(y => y.id === prev) ? prev : active.id));
            setGenYear(prev => (prev && yearsData.some(y => y.id === prev) ? prev : active.id));
          }
        }

        const isCampusFiltered = Boolean(campuses && campuses.length > 1 && effectiveCampusId);

        let classesQuery = supabase.from('classes').select('*').eq('school_id', effectiveSchoolId).order('name');
        let studentsQuery = supabase
          .from('students')
          .select('id, first_name, last_name, class_id, reference_number, phone, parent_phone, campus_id')
          .eq('school_id', effectiveSchoolId);

        if (isCampusFiltered) {
          if (includeUntaggedCampus) {
            classesQuery = classesQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
            studentsQuery = studentsQuery.or(`campus_id.eq.${effectiveCampusId},campus_id.is.null`);
          } else {
            classesQuery = classesQuery.eq('campus_id', effectiveCampusId);
            studentsQuery = studentsQuery.eq('campus_id', effectiveCampusId);
          }
        }

        // Exécution en parallèle de toutes les requêtes du module des reçus
        const [
          { data: classesData },
          { data: studentsData, error: stErr },
          { data: enrollmentsData, error: enrErr },
          { data: paymentsData, error: payErr },
          { data: suppliesData, error: supErr }
        ] = await Promise.all([
          classesQuery,
          studentsQuery,
          supabase
            .from('enrollments')
            .select('student_id, class_id, academic_year_id, status')
            .eq('school_id', effectiveSchoolId),
          supabase.from('payments').select(`
            *,
            campaign:ad_hoc_campaigns(id, name, amount, currency, academic_year_id),
            student:students(id, first_name, last_name, reference_number, class_id, campus_id, class:classes(id, name))
          `).eq('school_id', effectiveSchoolId).order('created_at', { ascending: false }),
          supabase.from('school_supplies').select(`
            *,
            student:students(id, first_name, last_name, reference_number, class_id, campus_id, class:classes(id, name))
          `).eq('school_id', effectiveSchoolId).order('created_at', { ascending: false })
        ]);

        if (classesData) {
          setClasses(classesData);
          setGenClass(prev => (prev && classesData.some(c => c.id === prev) ? prev : (classesData[0]?.id || '')));
          setSelectedClass(prev => (prev === 'all' || classesData.some(c => c.id === prev) ? prev : 'all'));
        }

        if (stErr) console.warn(`Avertissement chargement ${terminology.students.toLowerCase()}:`, stErr);
        if (studentsData) setStudents(studentsData);

        if (enrErr) console.warn('Avertissement chargement inscriptions:', enrErr);
        if (enrollmentsData) setEnrollments(enrollmentsData);

        if (payErr) console.warn('Avertissement chargement paiements:', payErr);
        if (supErr) console.warn('Avertissement chargement fournitures:', supErr);

        const groupedHistorySupplies = new Map<string, any>();
        (suppliesData || []).forEach((s: any) => {
          const txId = s.transaction_id || s.id;
          if (groupedHistorySupplies.has(txId)) {
            const existing = groupedHistorySupplies.get(txId);
            existing.total_amount = Number(existing.total_amount || 0) + Number(s.total_amount || 0);
            existing.amount_htg_equivalent = Number(existing.amount_htg_equivalent || 0) + Number(s.amount_htg_equivalent || s.total_amount || 0);
            if (!existing.student && s.student) existing.student = s.student;
            if (s.description) {
              existing.items_list = existing.items_list || [existing.description];
              existing.items_list.push(s.description);
            }
          } else {
            groupedHistorySupplies.set(txId, {
              ...s,
              items_list: [s.description || 'Article de fourniture']
            });
          }
        });

        const suppliesPayments = Array.from(groupedHistorySupplies.values()).map((s: any) => {
          const isUSD = s.currency === 'USD';
          const totalAmt = Number(s.total_amount || 0);
          const equivHTG = Number(s.amount_htg_equivalent || (isUSD && s.exchange_rate_applied ? totalAmt * s.exchange_rate_applied : totalAmt));
          return {
            ...s,
            id: s.transaction_id || s.id,
            source: 'school_supplies',
            amount: isUSD ? totalAmt : equivHTG,
            paid_amount: isUSD ? totalAmt : equivHTG,
            original_amount: totalAmt,
            amount_htg_equivalent: equivHTG,
            currency: s.currency || 'HTG',
            is_foreign_currency: isUSD,
            exchange_rate_applied: s.exchange_rate_applied || 1,
            original_payment_method: s.payment_method || 'Cash',
            payment_method: s.payment_method || 'Cash',
            nature: 'Fournitures',
            description: s.items_list ? s.items_list.join(', ') : (s.description || 'Fournitures'),
            receipt_number: s.receipt_number || (s.transaction_id ? (s.transaction_id.startsWith('POS-') ? s.transaction_id : `FOU-${s.transaction_id.substring(0, 8).toUpperCase()}`) : `FOU-${s.id.substring(0, 8).toUpperCase()}`),
          };
        });

        const allPayments = [...(paymentsData || []), ...suppliesPayments];
        const scopedPayments = isCampusFiltered
          ? allPayments.filter((p: any) => {
              const txCampusId = p.campus_id || p.student?.campus_id || null;
              if (txCampusId) return txCampusId === effectiveCampusId;
              return includeUntaggedCampus;
            })
          : allPayments;
        setPayments(scopedPayments);
        setSelectedGenStudent(null);

      } catch (e) {
        console.error('Erreur chargement contexte', e);
      } finally {
        setLoading(false);
      }
    };
    fetchContext();
  }, [user, effectiveSchoolId, effectiveCampusId, includeUntaggedCampus, campuses?.length, selectedAcademicYearId, activeAcademicYear?.id, terminology.students]);

  const getMethodBadge = (method?: string, isWalletCredit?: boolean) => {
    const cleanRaw = String(method || 'Cash')
      .replace(/\s*\(EN ATTENTE\)/gi, '')
      .replace(/\s*\(REJET[ÉE]\)/gi, '')
      .trim();
    const m = cleanRaw.toUpperCase();

    let badge: React.ReactNode;
    if (m.includes('MONCASH')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
          <Smartphone size={10} />
          MonCash
        </span>
      );
    } else if (m.includes('NATCASH')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-orange-50 text-orange-700 border border-orange-200 whitespace-nowrap">
          <Smartphone size={10} />
          NatCash
        </span>
      );
    } else if (m.includes('BANQUE') || m.includes('VIREMENT') || m.includes('TRANSFERT') || m.includes('DEPOSIT') || m.includes('DÉPÔT')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
          <Landmark size={10} />
          Virement
        </span>
      );
    } else if (m.includes('CHÈQUE') || m.includes('CHEQUE')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200 whitespace-nowrap">
          <FileText size={10} />
          Chèque
        </span>
      );
    } else if (m.includes('CARTE') || m.includes('CARD') || m.includes('STRIPE')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-cyan-50 text-cyan-700 border border-cyan-200 whitespace-nowrap">
          <Zap size={10} />
          Carte
        </span>
      );
    } else if (m.includes('PORTEFEUILLE') || m.includes('WALLET')) {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
          <Wallet size={10} />
          Portefeuille
        </span>
      );
    } else if (m.includes('CASH') || m.includes('ESPÈCE') || m.includes('ESPECE') || m === '') {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
          <Banknote size={10} />
          Cash
        </span>
      );
    } else {
      badge = (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
          <Banknote size={10} />
          {cleanRaw}
        </span>
      );
    }

    if (isWalletCredit && !m.includes('PORTEFEUILLE') && !m.includes('WALLET')) {
      return (
        <div className="inline-flex items-center gap-1 whitespace-nowrap">
          {badge}
          <span
            title="Converti ou crédité en avoir portefeuille (non comptabilisé comme recette directe)"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-indigo-50 text-indigo-700 border border-indigo-200"
          >
            → Avoir
          </span>
        </div>
      );
    }

    return badge;
  };

  const normalizeReceiptPayment = (p: any, studentObj?: any, studentClassName?: string, targetYearObj?: any) => {
    const isUSD = p.currency === 'USD';
    const rawAmount = Number(p.amount || 0);
    const rawOriginal = Number(p.original_amount || p.amount || 0);
    const rawEquivHTG = Number(p.amount_htg_equivalent || 0);
    const rawEquivUSD = Number(p.amount_usd_equivalent || 0);

    let appliedRate = p.exchange_rate_applied ? Number(p.exchange_rate_applied) : (schoolDetails?.exchange_rate ? Number(schoolDetails.exchange_rate) : 145);

    let paidAmount = rawAmount;
    let equivHTG = rawEquivHTG;
    let equivUSD = rawEquivUSD;

    if (isUSD) {
      paidAmount = rawOriginal > 0 && rawOriginal !== rawEquivHTG ? rawOriginal : rawAmount;
      if (equivHTG <= 0 && appliedRate > 0) {
        equivHTG = Math.round(paidAmount * appliedRate);
      } else if (equivHTG <= 0) {
        equivHTG = paidAmount;
      }
      equivUSD = paidAmount;
    } else {
      paidAmount = rawAmount > 0 ? rawAmount : rawOriginal;
      equivHTG = paidAmount;
      if (equivUSD <= 0 && appliedRate > 0) {
        equivUSD = Math.round((paidAmount / appliedRate) * 100) / 100;
      }
    }

    // Détection rigoureuse du barème fixé en USD (uniquement si le frais a été nativement configuré en USD)
    // Ne jamais confondre amount_usd_equivalent (simple conversion comptable) avec un barème exigible en USD.
    let plannedUSD = 0;
    if (p.campaign && p.campaign.currency === 'USD') {
      plannedUSD = Number(p.campaign.amount || 0);
    } else if (p.description && (p.description.includes('Barème:') || p.description.includes('Bareme:'))) {
      const match = p.description.match(/Bar[èe]me:\s*\$?(\d+(?:\.\d+)?)\s*USD/i);
      if (match && match[1] && Number(match[1]) >= 1) {
        plannedUSD = Number(match[1]);
      }
    } else if (p.fee_type === 'DIVERS' && p.is_usd_native) {
      plannedUSD = Number(p.original_amount || p.amount || 0);
    }

    const effectiveStudent = studentObj || p.student || students.find((s: any) => s.id === (p.student_id || p.student?.id));
    const effectiveClass = studentClassName || effectiveStudent?.class?.name || (classes.find(c => c.id === effectiveStudent?.class_id)?.name) || (classes.find(c => c.id === p.class_id)?.name) || p.classe || p.className || 'N/A';
    const effectiveStudentName = effectiveStudent 
      ? formatStudentName(effectiveStudent.last_name, effectiveStudent.first_name).fullName 
      : (p.studentName || p.student_name || `${terminology.student} inconnu`);

    const createdDate = p.created_at ? new Date(p.created_at) : new Date();

    const idPrefix = (p.id || '').substring(0, 8).toUpperCase();
    const formattedRef = p.receipt_number
      ? (p.receipt_number.toUpperCase().startsWith('RCP-') || p.receipt_number.toUpperCase().startsWith('FOU-') || p.receipt_number.toUpperCase().startsWith('POS-')
          ? p.receipt_number.toUpperCase() 
          : `RCP-${p.receipt_number.toUpperCase()}`)
      : (p.source === 'school_supplies' ? `FOU-${idPrefix}` : `RCP-${idPrefix}`);

    const studentCampus = campuses?.find((c: any) => c.id === (p.campus_id || effectiveStudent?.campus_id));

    return {
      ...p,
      ref: formattedRef,
      receipt_code: idPrefix,
      student: effectiveStudent,
      student_id: p.student_id || effectiveStudent?.id,
      studentName: effectiveStudentName,
      classe: effectiveClass,
      matricule: effectiveStudent?.reference_number || p.reference_number || p.student?.reference_number || null,
      campus_name: studentCampus?.name || null,
      date: createdDate.toLocaleDateString('fr-FR'),
      time: createdDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      nature: p.nature || (p.campaign?.name 
        ? `Campagne: ${p.campaign.name}` 
        : p.ad_hoc_campaign_id 
        ? 'Frais de Campagne' 
        : (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité'))) 
        ? terminology.tuition 
        : ((p.fee_type === 'INSCRIPTION' || p.nature === 'INSCRIPTION' || p.nature === "Frais d'inscription") 
          ? 'Inscription' 
          : (p.source === 'school_supplies' ? 'Fournitures' : (p.nature || p.type || p.fee_type || 'Frais Divers')))),
      paid_amount: paidAmount,
      amount: paidAmount,
      original_amount: isUSD ? paidAmount : (plannedUSD > 0 ? plannedUSD : paidAmount),
      equiv_amount_htg: equivHTG,
      equiv_amount_usd: equivUSD,
      currency: p.currency || 'HTG',
      is_foreign_currency: isUSD,
      exchange_rate_applied: appliedRate,
      planned_usd_bareme: plannedUSD,
      original_payment_method: p.original_payment_method || p.payment_method || 'Cash',
      payment_method: p.payment_method || 'Cash',
      receipt_status: getReceiptStatusMeta(p),
      is_wallet_credit: isWalletDeposit(p),
      academic_year_id: (() => {
        const pCampYr = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
        return pCampYr || p.academic_year_id || null;
      })(),
      academic_year_label: (() => {
        const pCampYr = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
        const yrId = pCampYr || p.academic_year_id || null;
        if (!yrId) return 'Non définie';
        return academicYears.find(y => y.id === yrId)?.label || 'Session';
      })(),
      is_other_session: (() => {
        const pCampYr = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
        const yrId = pCampYr || p.academic_year_id || null;
        return Boolean(targetYearObj?.id && yrId && yrId !== targetYearObj.id);
      })(),
      session_date_audit: (() => {
        const pCampYr = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
        const yrId = pCampYr || p.academic_year_id || null;
        const effectiveYr = yrId ? (academicYears.find(y => y.id === yrId) || targetYearObj) : targetYearObj;
        return getSessionDateAudit(p.created_at, effectiveYr);
      })()
    };
  };

  // Terme de recherche effectif (selon mode Auto-RCP ou texte libre)
  const activeSearchQuery = useMemo(() => {
    if (rcpAutoMode) {
      return rcpSuffix.trim() ? `RCP-${rcpSuffix.trim().toUpperCase()}` : '';
    }
    return searchTerm.trim();
  }, [rcpAutoMode, rcpSuffix, searchTerm]);

  // Détection si la requête cible spécifiquement un reçu ou si recherche approfondie
  const cleanSearchCode = useMemo(() => {
    return activeSearchQuery.replace(/^(rcp|rec|fou|pos)[\s-_]*/i, '').trim().toLowerCase();
  }, [activeSearchQuery]);

  const isReceiptLookup = useMemo(() => {
    if (!activeSearchQuery) return false;
    const lower = activeSearchQuery.toLowerCase();
    return rcpAutoMode || lower.startsWith('rcp') || lower.startsWith('fou') || lower.startsWith('pos') || (cleanSearchCode.length >= 3 && /^[0-9a-fA-F\-]+$/.test(cleanSearchCode));
  }, [activeSearchQuery, rcpAutoMode, cleanSearchCode]);

  const isDeepSearchEffective = useMemo(() => {
    return deepSearch || (isReceiptLookup && cleanSearchCode.length >= 3);
  }, [deepSearch, isReceiptLookup, cleanSearchCode]);

  // Isolation académique et résolution stricte des inscriptions par session
  const selectedYearObj = useMemo(
    () => academicYears.find(y => y.id === selectedYear) || null,
    [academicYears, selectedYear]
  );
  const selectedYearScope = useMemo(
    () => getAcademicYearScope(academicYears, selectedYearObj),
    [academicYears, selectedYearObj]
  );
  const genYearObj = useMemo(
    () => academicYears.find(y => y.id === genYear) || null,
    [academicYears, genYear]
  );
  const genYearScope = useMemo(
    () => getAcademicYearScope(academicYears, genYearObj),
    [academicYears, genYearObj]
  );

  const classesById = useMemo(() => {
    const map = new Map<string, any>();
    classes.forEach(c => map.set(c.id, c));
    return map;
  }, [classes]);

  const activeEnrollmentClassByYear = useMemo(() => {
    const map = new Map<string, Map<string, string>>();
    enrollments.forEach(e => {
      if (!e?.academic_year_id || !e?.student_id || !e?.class_id) return;
      const status = String(e.status || '').toUpperCase().trim();
      if (EXCLUDED_ENROLLMENT_STATUSES.has(status)) return;
      if (!map.has(e.academic_year_id)) {
        map.set(e.academic_year_id, new Map());
      }
      map.get(e.academic_year_id)!.set(e.student_id, e.class_id);
    });
    return map;
  }, [enrollments]);

  const hasEnrollmentsForYear = useMemo(() => {
    const set = new Set<string>();
    enrollments.forEach(e => {
      if (e?.academic_year_id) set.add(e.academic_year_id);
    });
    return set;
  }, [enrollments]);

  const resolveStudentClassIdForYear = (student: any, payment: any, yearId: string, allowLegacyFallback: boolean): string | null => {
    const studentId = payment?.student_id || student?.id;
    if (yearId && yearId !== 'all' && studentId) {
      const yearMap = activeEnrollmentClassByYear.get(yearId);
      if (yearMap?.has(studentId)) return yearMap.get(studentId) || null;
    }
    if (payment?.class_id) return payment.class_id;
    if (allowLegacyFallback && student?.class_id) return student.class_id;
    if (!yearId || yearId === 'all') return student?.class_id || null;
    return null;
  };

  // Filtrage archives globales
  const filteredPayments = useMemo(() => {
    const rawQuery = activeSearchQuery;
    const cleanCode = cleanSearchCode;
    const fullTerm = rawQuery.toLowerCase();
    const allowLegacyForSelected = !selectedYear || selectedYear === 'all' || selectedYearScope.allowUntaggedLegacy;

    return payments.filter(p => {
      const student = p.student || students.find(s => s.id === p.student_id);
      const studentName = student ? formatStudentName(student.last_name, student.first_name).fullName : (p.studentName || 'Inconnu');
      const effectiveClassId = resolveStudentClassIdForYear(student, p, selectedYear, allowLegacyForSelected);
      const studentClass = (effectiveClassId ? classesById.get(effectiveClassId)?.name : null) || student?.class?.name || p.classe || 'N/A';

      // Clés de correspondance pour reçus
      const idPrefix = (p.id || '').substring(0, 8).toLowerCase();
      const fullId = (p.id || '').toLowerCase();
      const studentId = (p.student_id || student?.id || '').toLowerCase();
      const pRef = (p.ref || `rcp-${idPrefix}`).toLowerCase();
      const pReceiptNum = (p.receipt_number || '').toLowerCase();
      const pReference = (p.reference_number || '').toLowerCase();
      const pTxId = (p.transaction_id || '').toLowerCase();
      const studentFullName = studentName.toLowerCase();

      const matchesSearch = !rawQuery ? true : (
        studentId.includes(fullTerm) ||
        studentId.includes(cleanCode) ||
        pRef.includes(fullTerm) ||
        pRef.includes(cleanCode) ||
        idPrefix.includes(cleanCode) ||
        fullId.includes(cleanCode) ||
        fullId.includes(fullTerm) ||
        pReceiptNum.includes(fullTerm) ||
        pReceiptNum.includes(cleanCode) ||
        pReference.includes(fullTerm) ||
        pReference.includes(cleanCode) ||
        pTxId.includes(cleanCode) ||
        studentFullName.includes(fullTerm) ||
        (student?.reference_number || '').toLowerCase().includes(fullTerm) ||
        (student?.phone || '').includes(rawQuery) ||
        (student?.parent_phone || '').includes(rawQuery) ||
        studentClass.toLowerCase().includes(fullTerm)
      );

      if (!matchesSearch) return false;

      // Si recherche approfondie active ou recherche ciblée (ID précis, ID apprenant, N° reçu), on ignore les restrictions de date et de session
      const isTargetedSearch = isDeepSearchEffective || (rawQuery.length >= 6 && (studentId.includes(fullTerm) || fullId.includes(fullTerm) || studentFullName.includes(fullTerm)));
      if (isTargetedSearch) return true;

      // Filtres standard avec isolation stricte de la session
      const pCampaignYearId = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
      const pYearId = pCampaignYearId || p.academic_year_id || null;
      const matchesYear = !selectedYear || selectedYear === 'all'
        ? true
        : (pYearId ? pYearId === selectedYear : selectedYearScope.allowUntaggedLegacy);
      const matchesClass = selectedClass === 'all' || effectiveClassId === selectedClass || p.class_id === selectedClass;

      let matchesDate = true;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      const paymentDateMidnight = new Date(p.created_at);
      paymentDateMidnight.setHours(0, 0, 0, 0);

      if (dateFilter === "Aujourd'hui") {
        matchesDate = paymentDateMidnight.getTime() === today.getTime();
      } else if (dateFilter === 'Cette semaine') {
        const firstDay = new Date(today);
        const dayOfWeek = today.getDay();
        const diff = today.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
        firstDay.setDate(diff);
        firstDay.setHours(0, 0, 0, 0);
        matchesDate = paymentDateMidnight >= firstDay && paymentDateMidnight <= new Date();
      } else if (dateFilter === 'Ce mois') {
        matchesDate = paymentDateMidnight.getMonth() === today.getMonth() && paymentDateMidnight.getFullYear() === today.getFullYear();
      } else if (dateFilter === 'Date précise') {
        if (customDate) {
          const [cYear, cMonth, cDay] = customDate.split('-').map(Number);
          const targetDate = new Date(cYear, cMonth - 1, cDay);
          targetDate.setHours(0, 0, 0, 0);
          matchesDate = paymentDateMidnight.getTime() === targetDate.getTime();
        }
      }

      return matchesYear && matchesClass && matchesDate;
    }).map(p => {
      const student = p.student || students.find(s => s.id === p.student_id);
      const effectiveClassId = resolveStudentClassIdForYear(student, p, selectedYear, allowLegacyForSelected);
      const studentClass = (effectiveClassId ? classesById.get(effectiveClassId)?.name : null) || student?.class?.name || p.classe || 'N/A';
      return normalizeReceiptPayment(p, student, studentClass, selectedYearObj);
    });
  }, [payments, selectedYear, selectedYearObj, selectedYearScope, selectedClass, activeSearchQuery, cleanSearchCode, isDeepSearchEffective, dateFilter, customDate, students, classes, classesById, activeEnrollmentClassByYear, academicYears]);

  // Totaux comptables rigoureux et unifiés sur les paiements filtrés
  const receiptsFilteredTotals = useMemo(
    () => computeReceiptTotals(filteredPayments),
    [filteredPayments]
  );

  // Réinitialiser la page courante à 1 dès qu'un critère de filtre ou recherche change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedYear, selectedClass, dateFilter, customDate]);

  // Nombre total de pages pour la pagination du journal
  const totalPages = useMemo(() => {
    if (itemsPerPage >= 9999) return 1;
    return Math.max(1, Math.ceil(filteredPayments.length / itemsPerPage));
  }, [filteredPayments.length, itemsPerPage]);

  // Ajustement si la page courante dépasse le nombre total de pages
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  // Découpage des paiements pour la page courante
  const paginatedPayments = useMemo(() => {
    if (itemsPerPage >= 9999) return filteredPayments;
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredPayments.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredPayments, currentPage, itemsPerPage]);

  // Actualisation dynamique de l'état de l'ascenseur responsive (ResizeObserver + window resize)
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
  }, [itemsPerPage, currentPage, isScrollHeightMode, filteredPayments.length]);

  // Sous-total de la page affichée (règle unifiée)
  const receiptsPageSubtotals = useMemo(
    () => computeReceiptTotals(paginatedPayments),
    [paginatedPayments]
  );

  // Étudiants effectivement inscrits dans la classe ET la session sélectionnées dans le générateur
  const availableStudentsForGen = useMemo(() => {
    if (!genClass) return [];
    const genYearHasEnrollments = Boolean(genYear && hasEnrollmentsForYear.has(genYear));
    const genYearEnrollmentMap = genYear ? activeEnrollmentClassByYear.get(genYear) : undefined;
    const allowLegacyClassFallback = !genYear || (genYearScope.isInitialOrSoleYear && !genYearHasEnrollments);

    const seen = new Set<string>();
    return students
      .filter(s => {
        if (!s?.id || seen.has(s.id)) return false;
        let matches = false;
        if (genYear && genYear !== 'all' && genYearEnrollmentMap && !allowLegacyClassFallback) {
          matches = genYearEnrollmentMap.get(s.id) === genClass;
        } else if (genYear && genYear !== 'all' && genYearEnrollmentMap?.has(s.id)) {
          matches = genYearEnrollmentMap.get(s.id) === genClass;
        } else if (allowLegacyClassFallback) {
          matches = s.class_id === genClass;
        }
        if (matches) {
          seen.add(s.id);
          return true;
        }
        return false;
      })
      .map(s => {
        const formatted = formatStudentName(s.last_name, s.first_name);
        return {
          ...s,
          name: formatted.fullName,
          resolvedClassId: genClass
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [students, genClass, genYear, genYearScope, hasEnrollmentsForYear, activeEnrollmentClassByYear]);

  // Options pour le SelectPill de sélection d'apprenant
  const studentGenOptions: SelectOption[] = useMemo(() => {
    const className = classesById.get(genClass)?.name || undefined;
    return availableStudentsForGen.map(s => ({
      value: s.id,
      label: s.name,
      badge: s.reference_number || `ID: ${s.id.substring(0, 8)}`,
      description: className
    }));
  }, [availableStudentsForGen, classesById, genClass]);

  // Historique des paiements de l'apprenant sélectionné dans le générateur (strictement scoped par session)
  const studentPaymentsHistory = useMemo(() => {
    if (!selectedGenStudent) return [];
    const allowLegacyForGen = !genYear || genYear === 'all' || genYearScope.allowUntaggedLegacy;
    const resolvedClassName = classesById.get(genClass)?.name || classesById.get(selectedGenStudent.class_id)?.name || selectedGenStudent.class?.name || 'N/A';

    return payments
      .filter(p => {
        if (p.student_id !== selectedGenStudent.id) return false;
        if (!genYear || genYear === 'all') return true;
        const pCampaignYearId = Array.isArray(p.campaign) ? p.campaign[0]?.academic_year_id : p.campaign?.academic_year_id;
        const pYearId = pCampaignYearId || p.academic_year_id || null;
        return pYearId ? pYearId === genYear : allowLegacyForGen;
      })
      .map(p => normalizeReceiptPayment(p, selectedGenStudent, resolvedClassName, genYearObj))
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  }, [payments, selectedGenStudent, genYear, genYearObj, genYearScope, genClass, classesById, academicYears]);

  // Totaux des versements de l'élève sélectionné (règle unifiée)
  const studentHistoryTotals = useMemo(
    () => computeReceiptTotals(studentPaymentsHistory),
    [studentPaymentsHistory]
  );

  const handleOpenPreview = (payment: any) => {
    setPrintPreview(payment);
  };

  const executePrint = () => {
    window.print();
  };

  return (
    <>
      <div className={`w-full max-w-7xl 2xl:max-w-[1600px] 3xl:max-w-none mx-auto space-y-3.5 sm:space-y-4 animate-in fade-in duration-300 pb-10 ${printPreview ? 'print:hidden' : 'print:p-0'}`}>
        
        {/* NAVIGATION HAUTE COMPACTE */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden bg-white px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl shadow-xs border border-slate-200/80">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-indigo-600 font-bold text-[10px] uppercase tracking-widest">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" />
            <span>Facturation</span>
            <span className="text-slate-300">•</span>
            <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md border border-indigo-100 font-extrabold truncate max-w-[220px]">
              {activeCampusName}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">Gestion des Reçus</h2>
            <p className="text-slate-500 font-medium text-xs hidden sm:inline">Archives, traçabilité et émissions certifiées.</p>
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/60 w-full lg:w-auto shrink-0">
          <button 
            onClick={() => setActiveView('journal')}
            className={`flex-1 lg:flex-none px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${activeView === 'journal' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/60' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'}`}
          >
            <History size={14} />
            <span>Registre Global</span>
          </button>
          <button 
            onClick={() => { setActiveView('generator'); setSelectedGenStudent(null); }}
            className={`flex-1 lg:flex-none px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${activeView === 'generator' ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/60' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'}`}
          >
            <Printer size={14} />
            <span>Émettre Reçu</span>
          </button>
          <button 
            onClick={() => setIsClosureModalOpen(true)}
            className="flex-1 lg:flex-none px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white shadow-xs active:scale-98 border border-slate-700 cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck size={14} className="text-emerald-400" />
            <span>Clôture Caisse</span>
          </button>
        </div>
      </div>

      {activeView === 'journal' ? (
        <>
          {/* FILTRES ARCHIVES GLOBALES */}
          <div className="bg-white p-3 sm:p-3.5 rounded-2xl shadow-2xs border border-slate-200/80 print:hidden relative z-20 overflow-visible">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 items-end">
              {/* 1. Session */}
              <div className="space-y-1 min-w-0">
                <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <Calendar size={13} className="text-indigo-600 shrink-0" />
                  <span>{terminology.academicYear}</span>
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={selectedYear}
                  onSelectYear={(yearId) => setSelectedYear(yearId)}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  portal={true}
                  className="w-full"
                />
              </div>

              {/* 2. Filtre Classe / Option */}
              <div className="space-y-1 min-w-0">
                <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <Layers size={13} className="text-indigo-600 shrink-0" />
                  <span>Filtre {terminology.option}</span>
                </label>
                <ClassSelectorPill
                  classes={classes}
                  selectedClassId={selectedClass}
                  onSelectClass={(classId) => setSelectedClass(classId)}
                  allowAll={true}
                  allLabel={`Toutes les ${terminology.classes.toLowerCase()}`}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  portal={true}
                  className="w-full"
                  title={`Filtrer par ${terminology.class.toLowerCase()}`}
                />
              </div>

              {/* 3. Période & DateTime (Harmonisé DatePickerPill / SelectPill) */}
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                    <Clock size={13} className="text-indigo-600 shrink-0" />
                    <span>Période</span>
                  </label>
                  {dateFilter === 'Date précise' && customDate !== todayStr && (
                    <button
                      type="button"
                      onClick={() => setCustomDate(todayStr)}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer shrink-0"
                    >
                      Aujourd'hui
                    </button>
                  )}
                </div>
                {dateFilter === 'Date précise' ? (
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1 min-w-0">
                      <DatePickerPill
                        selectedDate={customDate}
                        onSelectDate={(newDate) => setCustomDate(newDate)}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        showShortcuts={false}
                        showQuickArrows={true}
                        showTodayBadge={true}
                        className="w-full"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDateFilter("Aujourd'hui")}
                      className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition-colors shrink-0 cursor-pointer"
                      title="Revenir aux filtres rapides"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <SelectPill
                    options={dateFilterOptions}
                    value={dateFilter}
                    onChange={(val) => setDateFilter(val)}
                    variant="field"
                    size="sm"
                    colorScheme="indigo"
                    icon={Calendar}
                    className="w-full"
                  />
                )}
              </div>

              {/* 4. Recherche Rapide avec Mode Auto RCP- & Recherche Approfondie */}
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                    <Search size={13} className="text-indigo-600 shrink-0" />
                    <span>Recherche</span>
                  </label>
                  <div className="flex items-center gap-1">
                    {/* Bascule Mode Auto-RCP */}
                    <button
                      type="button"
                      onClick={() => {
                        const next = !rcpAutoMode;
                        setRcpAutoMode(next);
                        if (next) {
                          const clean = searchTerm.replace(/^(rcp|rec|fou)[\s-_]*/i, '').replace(/[^a-zA-Z0-9]/g, '').trim().toUpperCase();
                          setRcpSuffix(clean);
                        } else {
                          if (rcpSuffix) setSearchTerm(rcpSuffix);
                        }
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black tracking-tight flex items-center gap-1 transition-all cursor-pointer border ${
                        rcpAutoMode 
                          ? 'bg-indigo-600 text-white border-indigo-700 shadow-2xs' 
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200/80 hover:bg-indigo-100'
                      }`}
                      title="Saisie assistée automatique avec préfixe RCP-"
                    >
                      <Receipt size={10} />
                      <span>{rcpAutoMode ? 'Mode Auto RCP- ✓' : 'Auto RCP-'}</span>
                    </button>

                    {/* Bascule Recherche Approfondie */}
                    <button
                      type="button"
                      onClick={() => setDeepSearch(!deepSearch)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black tracking-tight flex items-center gap-1 transition-all cursor-pointer border ${
                        deepSearch 
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
                      }`}
                      title="Recherche sur tout le système (ignore les filtres de date et session)"
                    >
                      <Globe size={10} />
                      <span>Approfondie</span>
                    </button>
                  </div>
                </div>

                {rcpAutoMode ? (
                  <div className="relative flex items-center">
                    <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1 bg-indigo-600 text-white font-mono font-black text-xs px-2.5 py-1 rounded-lg shadow-2xs select-none">
                      <Receipt size={12} />
                      <span>RCP-</span>
                    </div>
                    <input 
                      type="text" 
                      placeholder="EC1F67F2..."
                      className="w-full pl-22 pr-8 py-2 bg-indigo-50/40 border-2 border-indigo-500 rounded-xl text-xs font-mono font-black text-slate-900 placeholder-slate-400 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 transition-all min-h-[38px] tracking-wider uppercase"
                      value={rcpSuffix}
                      autoFocus
                      onChange={(e) => {
                        const raw = e.target.value;
                        const cleaned = raw.replace(/^(rcp|rec|fou)[\s-_]*/i, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12);
                        setRcpSuffix(cleaned);
                      }}
                    />
                    {rcpSuffix && (
                      <button
                        type="button"
                        onClick={() => setRcpSuffix('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-md hover:bg-slate-200/50 cursor-pointer"
                        title="Effacer"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={15} />
                    <input 
                      type="text" 
                      placeholder={`${terminology.student}, ${terminology.class.toLowerCase()} ou N° reçu...`}
                      className="w-full pl-10 pr-20 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 transition-all min-h-[38px]"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {searchTerm ? (
                        <button
                          type="button"
                          onClick={() => setSearchTerm('')}
                          className="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-200/50 cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRcpAutoMode(true)}
                          className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-mono font-bold text-[10px] rounded border border-indigo-200 transition-colors cursor-pointer"
                          title="Basculer vers la saisie automatique avec préfixe RCP-"
                        >
                          + RCP-
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* BANNIÈRE CONTEXTUELLE DE RECHERCHE APPROFONDIE */}
            {isDeepSearchEffective && (
              <div className="mt-3.5 px-4 py-2.5 bg-gradient-to-r from-indigo-50 via-blue-50 to-indigo-50 border border-indigo-200/80 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-indigo-950 animate-in fade-in shadow-2xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="p-1.5 rounded-lg bg-indigo-600 text-white shrink-0 shadow-2xs">
                    <Globe size={13} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-black text-xs text-indigo-900 leading-tight">
                      Recherche Approfondie Active {isReceiptLookup ? `• N° Reçu ciblé : ${activeSearchQuery}` : '• Système Global'}
                    </p>
                    <p className="text-[10.5px] text-indigo-700 font-medium truncate">
                      Recherche étendue sur l'historique complet (toutes les dates et sessions déverrouillées).
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                  <span className="font-mono font-black text-xs px-2.5 py-0.5 bg-white text-indigo-800 rounded-lg border border-indigo-200 shadow-2xs">
                    {filteredPayments.length} reçu{filteredPayments.length > 1 ? 's' : ''} trouvé{filteredPayments.length > 1 ? 's' : ''}
                  </span>
                  {deepSearch && (
                    <button
                      type="button"
                      onClick={() => setDeepSearch(false)}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                    >
                      Désactiver
                    </button>
                  )}
                </div>
              </div>
            )}
            {/* BANDEAU COMPACT DE CONTRÔLE CHRONOLOGIQUE DE LA SESSION */}
            {selectedYearObj && (
              <div className="mt-2.5 px-3 py-1.5 bg-slate-50 border border-slate-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                    <Calendar size={11} className="text-indigo-500 shrink-0" />
                    <span>Session {selectedYearObj.label}</span>
                  </span>
                  {selectedYearObj.created_at && (
                    <span>
                      Créée le <strong className="text-slate-800 tabular-nums">{formatLocalDateFR(selectedYearObj.created_at)}</strong>
                    </span>
                  )}
                  {(selectedYearObj.start_date || selectedYearObj.end_date) && (
                    <span>
                      Cours : <strong className="text-slate-800 tabular-nums">{formatLocalDateFR(selectedYearObj.start_date) || '—'}</strong> → <strong className="text-slate-800 tabular-nums">{formatLocalDateFR(selectedYearObj.end_date) || '—'}</strong>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {receiptsFilteredTotals.preSessionCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 font-bold whitespace-nowrap">
                      {receiptsFilteredTotals.preSessionCount} pré-rentrée
                    </span>
                  )}
                  {receiptsFilteredTotals.beforeCreationCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-bold whitespace-nowrap">
                      {receiptsFilteredTotals.beforeCreationCount} antérieur{receiptsFilteredTotals.beforeCreationCount > 1 ? 's' : ''} à création
                    </span>
                  )}
                  {receiptsFilteredTotals.otherSessionCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-300 font-bold whitespace-nowrap">
                      {receiptsFilteredTotals.otherSessionCount} d'autre{receiptsFilteredTotals.otherSessionCount > 1 ? 's' : ''} session{receiptsFilteredTotals.otherSessionCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {receiptsFilteredTotals.walletCreditCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold whitespace-nowrap">
                      {receiptsFilteredTotals.walletCreditCount} avoir{receiptsFilteredTotals.walletCreditCount > 1 ? 's' : ''} ({receiptsFilteredTotals.walletCreditEquivHTG.toLocaleString('fr-FR')} HTG)
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* TABLEAU REGISTRE GLOBAL */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/10 rounded-xl border border-white/10 shrink-0">
                  <History size={17} className="text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold tracking-tight leading-tight">Registre Historique</h3>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    {filteredPayments.length} transaction{filteredPayments.length > 1 ? 's' : ''}
                    {receiptsFilteredTotals.nonRevenueCount > 0 && (
                      <span className="ml-1.5 text-amber-300">
                        • {receiptsFilteredTotals.validCount} recette{receiptsFilteredTotals.validCount > 1 ? 's' : ''} ({formatExcludedBreakdown(receiptsFilteredTotals)})
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 print:hidden w-full md:w-auto justify-between md:justify-end">
                <div className="bg-white/5 px-3.5 py-1.5 rounded-xl border border-white/10 text-right">
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                    {receiptsFilteredTotals.nonRevenueCount > 0 ? 'Recettes Effectives' : 'Collecte Totale'}
                  </p>
                  <div className="font-mono text-right tabular-nums">
                    {receiptsFilteredTotals.foreignUSD > 0 && receiptsFilteredTotals.localHTG === 0 ? (
                      <>
                        <p className="text-sm sm:text-lg font-black text-teal-300 whitespace-nowrap leading-tight">
                          {receiptsFilteredTotals.foreignUSD.toLocaleString('fr-FR')} <span className="text-[11px] font-bold">USD</span>
                        </p>
                        <p className="text-[10px] text-emerald-300 font-extrabold whitespace-nowrap mt-0.5">
                          Total Équivalent : {receiptsFilteredTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG
                        </p>
                      </>
                    ) : receiptsFilteredTotals.foreignUSD > 0 ? (
                      <>
                        <p className="text-sm sm:text-lg font-black text-emerald-300 whitespace-nowrap leading-tight">
                          {receiptsFilteredTotals.totalEquivHTG.toLocaleString('fr-FR')} <span className="text-[11px] font-bold">HTG (Eq)</span>
                        </p>
                        <p className="text-[10px] text-teal-200 font-bold whitespace-nowrap mt-0.5">
                          Dont : {receiptsFilteredTotals.localHTG.toLocaleString('fr-FR')} HTG + {receiptsFilteredTotals.foreignUSD.toLocaleString('fr-FR')} USD
                        </p>
                      </>
                    ) : (
                      <p className="text-sm sm:text-lg font-black text-emerald-400 whitespace-nowrap leading-tight">
                        {receiptsFilteredTotals.localHTG.toLocaleString('fr-FR')} <span className="text-[11px] font-bold">HTG</span>
                      </p>
                    )}
                    {receiptsFilteredTotals.nonRevenueCount > 0 && (
                      <p className="text-[9.5px] text-amber-300 font-bold whitespace-nowrap mt-0.5" title={`Total brut toutes lignes confondues : ${receiptsFilteredTotals.grossEquivHTG.toLocaleString('fr-FR')} HTG`}>
                        Hors recettes : {formatExcludedBreakdown(receiptsFilteredTotals)}
                      </p>
                    )}
                  </div>
                </div>
                <button 
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs tracking-tight transition-all shadow-md shadow-indigo-500/20 active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <Printer size={14} />
                  <span>Imprimer</span>
                </button>
              </div>
            </div>
            {/* BARRE COMPACTE DE NAVIGATION DU TABLEAU */}
            <div className="px-3 sm:px-4 py-1.5 bg-slate-800/95 text-slate-300 border-b border-slate-700/80 flex items-center justify-between gap-2 text-[11px] print:hidden">
              <div className="flex items-center gap-2 min-w-0">
                {isScrollable ? (
                  <span className="inline-flex items-center gap-1.5 text-indigo-300 font-bold whitespace-nowrap">
                    <MoveHorizontal size={12} className="shrink-0" />
                    <span className="truncate">Faites défiler pour voir toutes les colonnes</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold whitespace-nowrap">
                    <Check size={12} className="shrink-0" />
                    <span>Toutes les colonnes visibles</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsScrollHeightMode(!isScrollHeightMode)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold text-[10.5px] transition-all cursor-pointer border whitespace-nowrap ${
                    isScrollHeightMode || itemsPerPage >= 9999
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/10'
                  }`}
                  title={isScrollHeightMode ? 'Revenir à la hauteur normale par page' : 'Activer la vue déroulante avec en-tête figé'}
                >
                  {isScrollHeightMode || itemsPerPage >= 9999 ? <Minimize2 size={11} className="shrink-0" /> : <Maximize2 size={11} className="shrink-0" />}
                  <span>{isScrollHeightMode || itemsPerPage >= 9999 ? 'Hauteur auto' : 'Défilant'}</span>
                </button>

                {isScrollable && (
                  <div className="flex items-center gap-0.5 bg-white/10 p-0.5 rounded-md border border-white/10 shrink-0">
                    <button
                      type="button"
                      onClick={() => scrollTable('left')}
                      disabled={!canScrollLeft}
                      className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler vers la gauche"
                    >
                      <ChevronLeft size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollTable('right')}
                      disabled={!canScrollRight}
                      className="p-0.5 rounded text-slate-300 hover:text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="Défiler vers la droite"
                    >
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div 
              ref={tableContainerRef}
              onScroll={checkScroll}
              className={`w-full overflow-x-auto ${isScrollable ? 'table-scrollbar' : 'custom-scrollbar'} print:overflow-visible transition-all overscroll-x-contain touch-pan-x ${
                isScrollHeightMode || itemsPerPage >= 9999 
                  ? 'max-h-[58vh] sm:max-h-[68vh] lg:max-h-[70vh] 2xl:max-h-[750px] overflow-y-auto relative overscroll-contain' 
                  : ''
              }`}
            >
              <table className="w-full text-left border-collapse min-w-[780px] xl:min-w-0">
                <thead className={isScrollHeightMode || itemsPerPage >= 9999 ? 'sticky top-0 z-20 shadow-2xs' : ''}>
                  <tr className="bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200">
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 min-w-[160px]">{terminology.student} & {terminology.class}</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 whitespace-nowrap">Référence</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 whitespace-nowrap">Nature</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 whitespace-nowrap">Mode</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap">Montant</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 text-center whitespace-nowrap">Statut</th>
                    <th className="bg-slate-100 px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap print:hidden">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-8">
                        <FluidLoadingState message="Chargement des reçus..." subtext="Synchronisation en cours" />
                        <SkeletonTable rows={5} />
                      </td>
                    </tr>
                  ) : paginatedPayments.map((p) => {
                    const statusMeta: ReceiptStatusMeta = p.receipt_status || getReceiptStatusMeta(p);
                    const isWalletCredit = statusMeta.code === 'WALLET_CREDIT';
                    const isStruck = !statusMeta.isCountedInTotal && !isWalletCredit;
                    const dateAudit: SessionDateAuditMeta | undefined = p.session_date_audit;
                    return (
                    <tr key={p.id} className={`group transition-colors ${isStruck ? 'bg-slate-50/70 opacity-80 hover:bg-slate-100/70' : isWalletCredit ? 'bg-indigo-50/25 hover:bg-indigo-50/50' : p.is_other_session ? 'bg-amber-50/35 hover:bg-amber-50/60' : 'hover:bg-slate-50/80'}`}>
                      <td className="px-2.5 sm:px-3 py-2.5 whitespace-nowrap align-middle">
                        <div className="leading-tight space-y-0.5">
                          <span className="font-bold text-slate-900 text-xs block whitespace-nowrap tabular-nums">{p.date}</span>
                          <span className="text-[10px] text-slate-400 font-mono font-bold block whitespace-nowrap">{p.time}</span>
                          {dateAudit?.label && (
                            <span
                              title={dateAudit.tooltip}
                              className={`inline-flex items-center px-1.5 py-0 rounded text-[8.5px] font-black uppercase tracking-tight border whitespace-nowrap ${dateAudit.badgeClass}`}
                            >
                              {dateAudit.label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-xs shrink-0 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                            {p.studentName ? p.studentName.charAt(0).toUpperCase() : '?'}
                          </div>
                          <div className="min-w-0 max-w-[180px] lg:max-w-[220px] truncate">
                            <p className="font-bold text-slate-900 text-xs truncate leading-tight" title={p.studentName}>{p.studentName}</p>
                            <div className="flex items-center gap-1 min-w-0">
                              <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-tight truncate" title={p.classe}>{p.classe}</p>
                              {(p.is_other_session || selectedYear === 'all') && p.academic_year_label && (
                                <span
                                  title={p.is_other_session ? `Ce reçu appartient à la session ${p.academic_year_label} (différente de la session filtrée)` : `Session ${p.academic_year_label}`}
                                  className={`shrink-0 px-1 py-0 rounded text-[8.5px] font-black border whitespace-nowrap ${
                                    p.is_other_session
                                      ? 'bg-amber-100 text-amber-800 border-amber-300'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {p.academic_year_label}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-1">
                          <span className="inline-block bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded-md font-mono text-[10.5px] font-black border border-slate-200/80 whitespace-nowrap">
                            {p.ref || `RCP-${p.id?.substring(0, 8).toUpperCase()}`}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const textToCopy = p.ref || `RCP-${p.id?.substring(0, 8).toUpperCase()}`;
                              navigator.clipboard?.writeText(textToCopy);
                              setCopiedId(p.id);
                              toast.success(`N° Reçu ${textToCopy} copié !`);
                              setTimeout(() => setCopiedId(null), 2000);
                            }}
                            className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors cursor-pointer"
                            title="Copier le N° de reçu"
                          >
                            {copiedId === p.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                          </button>
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 whitespace-nowrap align-middle">
                        <span className={`inline-block text-[10px] font-bold uppercase tracking-tight px-1.5 py-0.5 rounded-md border whitespace-nowrap ${
                          isWalletCredit
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : 'text-slate-700 bg-slate-100 border-slate-200/70'
                        }`}>
                          {p.nature}
                        </span>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 whitespace-nowrap align-middle">
                        {getMethodBadge(p.payment_method, isWalletCredit)}
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap align-middle tabular-nums">
                        {p.currency === 'USD' || p.is_foreign_currency ? (
                          <div className="space-y-0.5" title={!statusMeta.isCountedInTotal ? statusMeta.tooltip : undefined}>
                            <div className="flex items-center justify-end gap-1">
                              <span className="px-1 py-0.5 rounded bg-teal-100/80 text-teal-900 text-[9px] font-black border border-teal-300/70">
                                USD
                              </span>
                              <span className={`text-xs font-black font-mono ${isStruck ? 'line-through text-slate-400' : isWalletCredit ? 'text-indigo-700' : 'text-teal-900'}`}>
                                {(p.paid_amount ?? p.amount)?.toLocaleString('fr-FR')}
                              </span>
                            </div>
                            <span className={`text-[10px] font-bold block font-mono ${isStruck ? 'line-through text-slate-400' : 'text-slate-500'}`}>
                              Eq: {p.equiv_amount_htg?.toLocaleString('fr-FR')} HTG
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-0.5" title={!statusMeta.isCountedInTotal ? statusMeta.tooltip : undefined}>
                            <div className="flex items-center justify-end gap-1">
                              <span className={`px-1 py-0.5 rounded text-[9px] font-black border ${isWalletCredit ? 'bg-indigo-100/80 text-indigo-900 border-indigo-300/70' : 'bg-emerald-100/80 text-emerald-900 border-emerald-300/70'}`}>
                                HTG
                              </span>
                              <span className={`text-xs font-black font-mono ${isStruck ? 'line-through text-slate-400' : isWalletCredit ? 'text-indigo-700' : 'text-emerald-900'}`}>
                                {(p.paid_amount ?? p.amount)?.toLocaleString('fr-FR')}
                              </span>
                            </div>
                            {p.planned_usd_bareme > 0 && (
                              <span className="text-[10px] text-amber-700 font-bold block font-mono">
                                Barème: ${p.planned_usd_bareme}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span
                          title={statusMeta.tooltip}
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-tight whitespace-nowrap border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.shortLabel}
                        </span>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 text-right whitespace-nowrap align-middle print:hidden">
                        <button 
                          onClick={() => handleOpenPreview(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold rounded-lg text-[10.5px] tracking-tight shadow-2xs transition-all cursor-pointer whitespace-nowrap"
                          title="Réimprimer ce reçu"
                        >
                          <Printer size={12} />
                          <span className="hidden sm:inline">Reçu</span>
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                  
                  {!loading && filteredPayments.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-14 text-center">
                        <div className="max-w-md mx-auto space-y-3 px-4">
                          <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                            <Receipt size={24} />
                          </div>
                          <div>
                            <p className="font-bold text-slate-800 text-sm">Aucun reçu trouvé pour ces critères</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {activeSearchQuery 
                                ? `Aucune transaction ne correspond à "${activeSearchQuery}" dans les dates ou classes sélectionnées.` 
                                : 'Aucune transaction enregistrée pour les filtres actuels.'}
                            </p>
                          </div>
                          {!isDeepSearchEffective && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeepSearch(true);
                                setDateFilter('Toutes les dates');
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                            >
                              <Globe size={14} />
                              <span>Lancer la Recherche Approfondie (Toutes les dates & sessions)</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>

                {/* PIED DE TABLEAU COMPTABLE RIGOUREUX */}
                {!loading && filteredPayments.length > 0 && (
                  <tfoot className={isScrollHeightMode || itemsPerPage >= 9999 ? 'sticky bottom-0 z-20 shadow-md' : ''}>
                    {/* Ligne 1 : Sous-total validé de la page affichée */}
                    <tr className="bg-slate-100 border-t-2 border-slate-200 text-slate-700 font-extrabold text-xs">
                      <td colSpan={5} className="bg-slate-100 px-4 py-3 text-right">
                        <span className="text-[11px] uppercase tracking-wider text-slate-500 font-black">
                          {itemsPerPage >= 9999 
                            ? `Recettes Effectives Liste Complète (${receiptsPageSubtotals.validCount}/${paginatedPayments.length}) :`
                            : `Sous-total Recettes Page ${currentPage} (${receiptsPageSubtotals.validCount}/${paginatedPayments.length}) :`}
                        </span>
                        {receiptsPageSubtotals.nonRevenueCount > 0 && (
                          <span className="block text-[10px] text-amber-700 font-bold mt-0.5">
                            Hors recettes ({formatExcludedBreakdown(receiptsPageSubtotals)}) • Total brut : {receiptsPageSubtotals.grossEquivHTG.toLocaleString('fr-FR')} HTG
                          </span>
                        )}
                      </td>
                      <td className="bg-slate-100 px-4 py-3 text-right whitespace-nowrap font-mono font-black text-xs">
                        {receiptsPageSubtotals.foreignUSD > 0 && receiptsPageSubtotals.localHTG === 0 ? (
                          <>
                            <span className="text-teal-800 text-xs font-black">{receiptsPageSubtotals.foreignUSD.toLocaleString('fr-FR')} USD</span>
                            <span className="block text-[10px] text-slate-500 font-bold">
                              Eq: {receiptsPageSubtotals.totalEquivHTG.toLocaleString('fr-FR')} HTG
                            </span>
                          </>
                        ) : receiptsPageSubtotals.foreignUSD > 0 ? (
                          <>
                            <span className="text-emerald-800 text-xs font-black">{receiptsPageSubtotals.totalEquivHTG.toLocaleString('fr-FR')} HTG (Eq)</span>
                            <span className="block text-[10px] text-teal-800 font-bold">
                              {receiptsPageSubtotals.localHTG.toLocaleString('fr-FR')} HTG + {receiptsPageSubtotals.foreignUSD.toLocaleString('fr-FR')} USD
                            </span>
                          </>
                        ) : (
                          <span className="text-emerald-800 text-xs font-black">{receiptsPageSubtotals.localHTG.toLocaleString('fr-FR')} HTG</span>
                        )}
                      </td>
                      <td colSpan={2} className="bg-slate-100 px-4 py-3"></td>
                    </tr>

                    {/* Ligne 2 : Total validé de la sélection / période filtrée */}
                    <tr className="bg-slate-950 text-white font-extrabold text-xs border-t border-indigo-900/60">
                      <td colSpan={5} className="bg-slate-950 px-4 py-3.5 text-right">
                        <span className="text-[11px] uppercase tracking-wider text-indigo-300 font-black">
                          Total Recettes Effectives ({receiptsFilteredTotals.validCount}/{filteredPayments.length} reçu{filteredPayments.length > 1 ? 's' : ''}) :
                        </span>
                        {receiptsFilteredTotals.nonRevenueCount > 0 && (
                          <span className="block text-[10px] text-amber-300 font-bold mt-0.5">
                            Hors recettes ({formatExcludedBreakdown(receiptsFilteredTotals)}) • Total brut : {receiptsFilteredTotals.grossEquivHTG.toLocaleString('fr-FR')} HTG
                          </span>
                        )}
                      </td>
                      <td className="bg-slate-950 px-4 py-3.5 text-right whitespace-nowrap font-mono font-black text-xs text-white">
                        {receiptsFilteredTotals.foreignUSD > 0 && receiptsFilteredTotals.localHTG === 0 ? (
                          <>
                            <span className="text-teal-300 text-sm font-black">{receiptsFilteredTotals.foreignUSD.toLocaleString('fr-FR')} USD</span>
                            <span className="block text-[11px] text-emerald-300 font-extrabold">
                              Total Équivalent : {receiptsFilteredTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG
                            </span>
                          </>
                        ) : receiptsFilteredTotals.foreignUSD > 0 ? (
                          <>
                            <span className="text-emerald-300 text-sm font-black">{receiptsFilteredTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG</span>
                            <span className="block text-[11px] text-teal-200 font-bold">
                              Dont : {receiptsFilteredTotals.localHTG.toLocaleString('fr-FR')} HTG + {receiptsFilteredTotals.foreignUSD.toLocaleString('fr-FR')} USD
                            </span>
                          </>
                        ) : (
                          <span className="text-emerald-300 text-sm font-black">{receiptsFilteredTotals.localHTG.toLocaleString('fr-FR')} HTG</span>
                        )}
                      </td>
                      <td colSpan={2} className="bg-slate-950 px-4 py-3.5"></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* BARRE DE PAGINATION MODERNE ET ERGONOMIQUE */}
            {!loading && filteredPayments.length > 0 && (
              <div className="px-4 sm:px-6 py-3 sm:py-3.5 bg-slate-50/80 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs print:hidden">
                <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 w-full sm:w-auto text-slate-600 font-medium">
                  <span>
                    {itemsPerPage >= 9999 ? (
                      <>
                        Affichage des <span className="font-bold text-slate-900">{filteredPayments.length}</span> reçu{filteredPayments.length > 1 ? 's' : ''}
                        <span className="ml-2 text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded text-[11px] border border-indigo-100">
                          (Liste complète défilable avec ascenseur)
                        </span>
                      </>
                    ) : (
                      <>
                        Affichage de <span className="font-bold text-slate-900">{filteredPayments.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1}</span> à <span className="font-bold text-slate-900">{Math.min(currentPage * itemsPerPage, filteredPayments.length)}</span> sur <span className="font-bold text-slate-900">{filteredPayments.length}</span> reçu{filteredPayments.length > 1 ? 's' : ''}
                      </>
                    )}
                  </span>

                  {/* Sélecteur de pagination par page */}
                  <div className="flex items-center gap-1.5 pl-2 sm:border-l sm:border-slate-200">
                    <span className="text-slate-500 text-[11px]">Afficher :</span>
                    <select
                      value={itemsPerPage}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setItemsPerPage(val);
                        setCurrentPage(1);
                        if (val >= 9999) {
                          setIsScrollHeightMode(true);
                        }
                      }}
                      className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer shadow-2xs transition-colors"
                    >
                      <option value={10}>10 / page</option>
                      <option value={15}>15 / page</option>
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                      <option value={100}>100 / page</option>
                      <option value={200}>200 / page</option>
                      <option value={99999}>Tous (Liste complète avec ascenseur)</option>
                    </select>
                  </div>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    {/* Première page */}
                    <button
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                      title="Première page"
                    >
                      <ChevronsLeft size={15} />
                    </button>

                    {/* Page précédente */}
                    <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                      title="Page précédente"
                    >
                      <ChevronLeft size={15} />
                    </button>

                    {/* Numéros de page avec fenêtre dynamique */}
                    <div className="flex items-center gap-1 mx-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter(page => {
                          if (totalPages <= 7) return true;
                          if (page === 1 || page === totalPages) return true;
                          return Math.abs(page - currentPage) <= 1;
                        })
                        .reduce<(number | string)[]>((acc, page, index, arr) => {
                          if (index > 0 && (page as number) - (arr[index - 1] as number) > 1) {
                            acc.push('...');
                          }
                          acc.push(page);
                          return acc;
                        }, [])
                        .map((item, idx) => {
                          if (typeof item === 'string') {
                            return (
                              <span key={`ellipsis-${idx}`} className="px-1 text-xs font-bold text-slate-400">
                                ...
                              </span>
                            );
                          }
                          return (
                            <button
                              key={item}
                              onClick={() => setCurrentPage(item as number)}
                              className={`min-w-[28px] h-7 px-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                currentPage === item
                                  ? 'bg-indigo-600 text-white shadow-2xs font-black'
                                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 shadow-2xs'
                              }`}
                            >
                              {item}
                            </button>
                          );
                        })}
                    </div>

                    {/* Page suivante */}
                    <button
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                      title="Page suivante"
                    >
                      <ChevronRight size={15} />
                    </button>

                    {/* Dernière page */}
                    <button
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                      title="Dernière page"
                    >
                      <ChevronsRight size={15} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        /* ASSISTANT D'ÉMISSION COMPACT & FLUIDE */
        <div className="max-w-6xl mx-auto animate-in fade-in duration-300 print:hidden space-y-3.5 sm:space-y-4">
          
          {/* BARRE DE SÉLECTION */}
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 p-3 sm:p-4 flex flex-col md:flex-row items-stretch md:items-end gap-2.5 sm:gap-3">
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 w-full">
              {/* 1. Session */}
              <div className="space-y-1 min-w-0">
                <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <Calendar size={13} className="text-indigo-600 shrink-0" />
                  <span>1. {terminology.academicYear}</span>
                </label>
                <AcademicSessionPill
                  academicYears={academicYears}
                  selectedYearId={genYear}
                  onSelectYear={(yearId) => {
                    setGenYear(yearId);
                    setSelectedGenStudent(null);
                  }}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  className="w-full"
                />
              </div>

              {/* 2. Classe / Option */}
              <div className="space-y-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                    <Layers size={13} className="text-indigo-600 shrink-0" />
                    <span>2. {terminology.option}</span>
                  </label>
                  {genClass && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${
                      availableStudentsForGen.length > 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      {availableStudentsForGen.length} inscrit{availableStudentsForGen.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <ClassSelectorPill
                  classes={classes}
                  selectedClassId={genClass}
                  onSelectClass={(classId) => {
                    setGenClass(classId);
                    setSelectedGenStudent(null);
                  }}
                  allowAll={false}
                  emptyLabel={`Sélectionner une ${terminology.class.toLowerCase()}`}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  className="w-full"
                  title={`Sélectionner une ${terminology.class.toLowerCase()}`}
                />
              </div>

              {/* 3. Choisir Apprenant */}
              <div className="space-y-1 min-w-0 sm:col-span-2 lg:col-span-1">
                <label className="text-[10.5px] font-bold text-slate-600 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <User size={13} className="text-indigo-600 shrink-0" />
                  <span>3. {terminology.student}</span>
                </label>
                <SelectPill
                  options={studentGenOptions}
                  value={selectedGenStudent?.id || ''}
                  onChange={(val) => {
                    const student = availableStudentsForGen.find(s => s.id === val);
                    setSelectedGenStudent(student || null);
                  }}
                  placeholder={
                    availableStudentsForGen.length === 0
                      ? `Aucun(e) ${terminology.student.toLowerCase()} inscrit(e) sur cette session`
                      : `Choisir un(e) ${terminology.student.toLowerCase()}...`
                  }
                  searchPlaceholder={`Rechercher un(e) ${terminology.student.toLowerCase()}...`}
                  searchable={true}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  icon={User}
                  className="w-full"
                  disabled={availableStudentsForGen.length === 0}
                />
              </div>
            </div>
            {selectedGenStudent && (
              <button 
                onClick={() => setSelectedGenStudent(null)}
                className="p-2 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-xl transition-all active:scale-95 border border-rose-200/70 shrink-0 cursor-pointer self-end"
                title="Effacer la sélection"
              >
                <RefreshCcw size={15} />
              </button>
            )}
          </div>

          {/* TABLEAU DES PAIEMENTS DE L'APPRENANT (COMPACT & LISIBLE) */}
          {selectedGenStudent ? (
            <div className="space-y-3.5 animate-in fade-in duration-300">
              
              {/* Profil rapide */}
              <div className="bg-slate-900 p-4 sm:p-5 rounded-2xl text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-4 border-b-emerald-500">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 bg-white/10 rounded-xl flex items-center justify-center font-bold text-xl sm:text-2xl border border-white/10 shrink-0">
                    {selectedGenStudent.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg sm:text-xl font-bold tracking-tight leading-tight truncate">{selectedGenStudent.name}</h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider bg-white/5 px-2 py-0.5 rounded-md border border-white/10 flex items-center gap-1">
                        <ShieldCheck size={11} className="text-emerald-400" />
                        {selectedGenStudent.reference_number || `ID: ${selectedGenStudent.id.substring(0, 8)}`}
                      </span>
                      <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                        {classesById.get(genClass)?.name || 'N/A'}
                      </span>
                      {genYearObj?.label && (
                        <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-md">
                          {genYearObj.label}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="bg-white/5 px-4 py-2.5 rounded-xl border border-white/10 text-left sm:text-right font-mono tabular-nums shrink-0">
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                    {studentHistoryTotals.nonRevenueCount > 0 ? 'Recettes Validées' : 'Total Encaissé'}
                  </p>
                  {studentHistoryTotals.foreignUSD > 0 && studentHistoryTotals.localHTG === 0 ? (
                    <>
                      <p className="text-xl sm:text-2xl font-black text-teal-300 tracking-tight whitespace-nowrap">
                        {studentHistoryTotals.foreignUSD.toLocaleString('fr-FR')} <span className="text-xs font-bold">USD</span>
                      </p>
                      <p className="text-[10.5px] text-emerald-300 font-extrabold whitespace-nowrap">
                        Eq: {studentHistoryTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG
                      </p>
                    </>
                  ) : studentHistoryTotals.foreignUSD > 0 ? (
                    <>
                      <p className="text-xl sm:text-2xl font-black text-emerald-300 tracking-tight whitespace-nowrap">
                        {studentHistoryTotals.totalEquivHTG.toLocaleString('fr-FR')} <span className="text-xs font-bold">HTG (Eq)</span>
                      </p>
                      <p className="text-[10.5px] text-teal-200 font-bold whitespace-nowrap">
                        {studentHistoryTotals.localHTG.toLocaleString('fr-FR')} HTG + {studentHistoryTotals.foreignUSD.toLocaleString('fr-FR')} USD
                      </p>
                    </>
                  ) : (
                    <p className="text-xl sm:text-2xl font-black text-emerald-400 tracking-tight whitespace-nowrap">
                      {studentHistoryTotals.localHTG.toLocaleString('fr-FR')} <span className="text-xs font-bold">HTG</span>
                    </p>
                  )}
                  {studentHistoryTotals.nonRevenueCount > 0 && (
                    <p className="text-[10px] text-amber-300 font-bold whitespace-nowrap mt-0.5">
                      Hors recettes : {formatExcludedBreakdown(studentHistoryTotals)} • Brut : {studentHistoryTotals.grossEquivHTG.toLocaleString('fr-FR')} HTG
                    </p>
                  )}
                </div>
              </div>

              {/* TABLEAU DE LISTE PAIEMENT */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 bg-slate-100 text-slate-600 rounded-lg flex items-center justify-center shrink-0">
                      <Clock size={16} />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 tracking-tight leading-tight">Historique des versements</h4>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        {studentPaymentsHistory.length} transaction{studentPaymentsHistory.length > 1 ? 's' : ''} sur cette session
                        {studentHistoryTotals.nonRevenueCount > 0 && (
                          <span className="ml-1.5 text-amber-600">
                            • {studentHistoryTotals.validCount} recette{studentHistoryTotals.validCount > 1 ? 's' : ''} ({formatExcludedBreakdown(studentHistoryTotals)})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {genYearObj && (genYearObj.created_at || genYearObj.start_date) && (
                    <span className="text-[10px] text-slate-500 font-semibold bg-slate-50 border border-slate-200/80 px-2 py-1 rounded-lg tabular-nums">
                      Session créée le {formatLocalDateFR(genYearObj.created_at) || '—'}
                      {genYearObj.start_date ? ` • Cours : ${formatLocalDateFR(genYearObj.start_date)}` : ''}
                    </span>
                  )}
                </div>

                {studentPaymentsHistory.length > 0 ? (
                  <div className="w-full overflow-x-auto table-scrollbar touch-pan-x overscroll-x-contain">
                    <table className="w-full text-left border-collapse min-w-[740px]">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider border-b border-slate-200/80">
                          <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Date</th>
                          <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Référence</th>
                          <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Nature</th>
                          <th className="px-3 sm:px-4 py-2.5 whitespace-nowrap">Mode</th>
                          <th className="px-3 sm:px-4 py-2.5 text-center whitespace-nowrap">Statut</th>
                          <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">Montant</th>
                          <th className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {studentPaymentsHistory.map((p) => {
                          const statusMeta: ReceiptStatusMeta = p.receipt_status || getReceiptStatusMeta(p);
                          const isWalletCredit = statusMeta.code === 'WALLET_CREDIT';
                          const isStruck = !statusMeta.isCountedInTotal && !isWalletCredit;
                          const dateAudit: SessionDateAuditMeta | undefined = p.session_date_audit;
                          return (
                          <tr key={p.id} className={`group transition-colors ${isStruck ? 'bg-slate-50/70 opacity-80 hover:bg-slate-100/70' : isWalletCredit ? 'bg-indigo-50/25 hover:bg-indigo-50/50' : 'hover:bg-slate-50/80'}`}>
                            <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap align-middle">
                              <div className="leading-tight space-y-0.5">
                                <p className="font-bold text-slate-900 text-xs whitespace-nowrap tabular-nums">{p.date}</p>
                                <p className="text-[10px] text-slate-400 font-mono font-bold whitespace-nowrap">{p.time}</p>
                                {dateAudit?.label && (
                                  <span
                                    title={dateAudit.tooltip}
                                    className={`inline-flex items-center px-1.5 py-0 rounded text-[8.5px] font-black uppercase tracking-tight border whitespace-nowrap ${dateAudit.badgeClass}`}
                                  >
                                    {dateAudit.label}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap align-middle">
                              <span className="inline-block bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold border border-slate-200/80 whitespace-nowrap">
                                {p.ref || `RCP-${p.id?.substring(0, 8).toUpperCase()}`}
                              </span>
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap align-middle">
                              <div className="flex items-center gap-1.5" title={statusMeta.tooltip}>
                                {renderReceiptStatusIcon(statusMeta.code)}
                                <span className={`inline-block text-[10px] font-bold uppercase tracking-tight px-2 py-0.5 rounded-md border whitespace-nowrap ${
                                  isWalletCredit
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                    : 'text-slate-700 bg-slate-100 border-slate-200/70'
                                }`}>
                                  {p.nature}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 whitespace-nowrap align-middle">
                              {getMethodBadge(p.payment_method, isWalletCredit)}
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 text-center whitespace-nowrap align-middle">
                              <span
                                title={statusMeta.tooltip}
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase tracking-tight whitespace-nowrap border ${statusMeta.badgeClass}`}
                              >
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap align-middle tabular-nums">
                              {p.currency === 'USD' || p.is_foreign_currency ? (
                                <div className="space-y-0.5" title={!statusMeta.isCountedInTotal ? statusMeta.tooltip : undefined}>
                                  <div className="flex items-center justify-end gap-1">
                                    <span className="px-1 py-0.5 rounded bg-teal-100/80 text-teal-900 text-[9px] font-black border border-teal-300/70">
                                      USD
                                    </span>
                                    <span className={`text-xs font-black font-mono ${isStruck ? 'line-through text-slate-400' : isWalletCredit ? 'text-indigo-700' : 'text-teal-900'}`}>
                                      {(p.paid_amount ?? p.original_amount)?.toLocaleString('fr-FR')} USD
                                    </span>
                                  </div>
                                  <span className={`text-[10px] font-bold block font-mono ${isStruck ? 'line-through text-slate-400' : 'text-slate-500'}`}>
                                    Eq: {p.equiv_amount_htg?.toLocaleString('fr-FR')} HTG {p.exchange_rate_applied ? `(@${p.exchange_rate_applied})` : ''}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center justify-end gap-1" title={!statusMeta.isCountedInTotal ? statusMeta.tooltip : undefined}>
                                  <span className={`px-1 py-0.5 rounded text-[9px] font-black border ${isWalletCredit ? 'bg-indigo-100/80 text-indigo-900 border-indigo-300/70' : 'bg-emerald-100/80 text-emerald-900 border-emerald-300/70'}`}>
                                    HTG
                                  </span>
                                  <span className={`text-xs font-black font-mono ${isStruck ? 'line-through text-slate-400' : isWalletCredit ? 'text-indigo-700' : 'text-emerald-900'}`}>
                                    {(p.paid_amount ?? p.amount)?.toLocaleString('fr-FR')} HTG
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap align-middle">
                              <button 
                                onClick={() => handleOpenPreview(p)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold rounded-lg text-[10.5px] tracking-tight shadow-2xs transition-all cursor-pointer whitespace-nowrap"
                              >
                                <Printer size={12} />
                                <span>Imprimer</span>
                              </button>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-900 text-white font-extrabold text-xs border-t border-slate-800 tabular-nums">
                          <td colSpan={5} className="px-3 sm:px-4 py-2.5 text-right">
                            <span className="text-[10.5px] uppercase tracking-wider text-slate-400 font-black">
                              {studentHistoryTotals.nonRevenueCount > 0
                                ? `Recettes Validées pour ${selectedGenStudent.name} (${studentHistoryTotals.validCount}/${studentPaymentsHistory.length}) :`
                                : `Total Reçu pour ${selectedGenStudent.name} :`}
                            </span>
                            {studentHistoryTotals.nonRevenueCount > 0 && (
                              <span className="block text-[10px] text-amber-300 font-bold mt-0.5">
                                Hors recettes ({formatExcludedBreakdown(studentHistoryTotals)}) • Total brut : {studentHistoryTotals.grossEquivHTG.toLocaleString('fr-FR')} HTG
                              </span>
                            )}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap font-mono font-black text-xs text-white">
                            {studentHistoryTotals.foreignUSD > 0 && studentHistoryTotals.localHTG === 0 ? (
                              <>
                                <span className="text-teal-300 text-xs font-black">{studentHistoryTotals.foreignUSD.toLocaleString('fr-FR')} USD</span>
                                <span className="block text-[10px] text-emerald-300 font-extrabold">
                                  Eq: {studentHistoryTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG
                                </span>
                              </>
                            ) : studentHistoryTotals.foreignUSD > 0 ? (
                              <>
                                <span className="text-emerald-300 text-xs font-black">{studentHistoryTotals.totalEquivHTG.toLocaleString('fr-FR')} HTG</span>
                                <span className="block text-[10px] text-teal-200 font-bold">
                                  Dont : {studentHistoryTotals.localHTG.toLocaleString('fr-FR')} HTG + {studentHistoryTotals.foreignUSD.toLocaleString('fr-FR')} USD
                                </span>
                              </>
                            ) : (
                              <span className="text-emerald-300 text-xs font-black">{studentHistoryTotals.localHTG.toLocaleString('fr-FR')} HTG</span>
                            )}
                          </td>
                          <td className="px-3 sm:px-4 py-2.5"></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 sm:p-10 text-center space-y-3">
                    <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto border border-slate-100">
                      <AlertCircle size={22} className="text-slate-300" />
                    </div>
                    <div>
                      <p className="text-slate-900 font-bold text-sm">Aucune transaction trouvée</p>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        Vérifiez la session ({genYearObj?.label || 'active'}) ou assurez-vous que le paiement a été validé.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50/70 px-6 py-10 sm:py-12 rounded-2xl border border-dashed border-slate-300 text-center space-y-3 max-w-2xl mx-auto">
              <div className="w-12 h-12 bg-white rounded-xl flex items-center justify-center mx-auto shadow-2xs border border-slate-200/80">
                <SearchCheck size={24} className="text-indigo-500" />
              </div>
              <div className="space-y-1">
                <p className="text-slate-900 font-bold text-base tracking-tight">Prêt à l'émission</p>
                <p className="text-slate-500 font-medium text-xs max-w-md mx-auto leading-relaxed">
                  Sélectionnez un(e) {terminology.student.toLowerCase()} inscrit(e) dans sa {terminology.class.toLowerCase()} pour la session choisie afin d'afficher et réimprimer ses reçus officiels.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
      </div>

      {/* MODAL DE RÉIMPRESSION THERMIQUE CERTIFIÉE AVEC SUPPORT DU DOUBLE FORMAT POS 58MM & 80MM */}
      <ThermalReceiptModal
        isOpen={!!printPreview}
        onClose={() => setPrintPreview(null)}
        receiptData={thermalReceiptData}
        schoolDetails={schoolDetails}
      />

      <DailyCashClosureModal
        isOpen={isClosureModalOpen}
        onClose={() => setIsClosureModalOpen(false)}
        user={user}
      />
    </>
  );
};

export default ReceiptManagementView;
