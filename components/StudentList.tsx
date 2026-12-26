import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  Search, Edit2, Trash2, Sparkles, User, Users, 
  Search as SearchIcon, Printer, ChevronLeft, ChevronRight,
  X, Loader2, RefreshCw, AlertCircle, UserPlus, GraduationCap,
  Layers, CheckCircle2, Eye, Ban, Info, FileCheck, FileCheck2,
  Clock, XCircle, FileWarning, Filter, FileText
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase, clearNetworkFailureWindow, isEffectivelyOffline } from '../supabase';
import { geminiService } from '../services/geminiService';
import { UserProfile, SchoolLevel, UserRole } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import Modal from './Modal';
import { AuditLogger } from '../utils/auditLogger';
import { formatStudentName } from '../utils/formatters';
import { ConnectionRetryFallback as RetryableError } from './ConnectionRetryFallback';
import { getStudentAgeStatus } from '../utils/academicPath';
import { ModernRegistrySkeleton, SkeletonTable, FluidLoadingState } from './SkeletonLoader';
import StudentDocumentStatusModal from './StudentDocumentStatusModal';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ClassSelectorPill } from './ClassSelectorPill';
import { 
  getDocumentDefinitionsForSchoolType, 
  normalizeStudentDocuments, 
  calculateDocumentsCompleteness 
} from '../utils/documentRequirements';
import { loadEncryptedRefCache, saveEncryptedRefCache } from '../services/offlineEncryptedStore';
import { isTransientNetworkError } from '../services/offlineSyncEngine';
import { prefetchRouteChunk } from '../utils/routePrefetch';
import { computeFeeCategoryBalance } from '../utils/financeCalculations';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import { getAcademicYearScope, getStudentYearDiscount, sortAcademicYearsChronologically } from '../utils/academicYearScope';

interface StudentSolvencyInfo {
  computed: boolean;
  status: 'UP_TO_DATE' | 'DUE' | 'PENDING_PLAN' | 'UNKNOWN';
  totalDue: number;
  totalPaid: number;
  remainingBalance: number;
  hasOrphanCampaign: boolean;
  targetYearId: string | null;
}

const isEnrollmentCancelled = (e: any): boolean => {
  const st = String(e?.status || '').toUpperCase();
  return st === 'ANNULE' || st === 'ANNULÉ' || st === 'CANCELLED';
};

const isAdmissionPaymentRow = (p: any): boolean => {
  const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
  return (
    s.includes('inscri') ||
    s.includes('admiss') ||
    s.includes('reinscri') ||
    s.includes('réinscri') ||
    s.includes('entree') ||
    s.includes('entrée')
  );
};

const isMiscPaymentRow = (p: any): boolean => {
  const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
  return s.includes('divers') || s.includes('misc');
};

const isSupplyPaymentRow = (p: any): boolean => {
  const ft = String(p.fee_type || '').toUpperCase();
  return ft === 'FOURNITURE' || ft === 'SUPPLIES';
};

const isPaymentInYearWindow = (p: any, startStr?: string | null, endStr?: string | null): boolean => {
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

const isCampaignPaymentRow = (p: any, campaignsForYear: any[]): boolean => {
  const ft = String(p.fee_type || '').toUpperCase();
  const typeUpper = String(p.type || '').toUpperCase();
  const text = `${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
  if (ft === 'CREDIT_PORTEFEUILLE' || typeUpper === 'CREDIT_PORTEFEUILLE' || text.includes('portefeuille')) return false;
  const campRel = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
  if (p.ad_hoc_campaign_id || p.campaign_id || campRel?.id) return true;
  if (ft === 'AD_HOC' || ft === 'CAMPAGNE' || ft === 'CAMPAIGN') return true;
  if (text.includes('campagne') || text.includes('adhoc') || text.includes('ad-hoc')) return true;
  return (campaignsForYear || []).some((fee: any) => {
    const camp = Array.isArray(fee.campaign) ? fee.campaign[0] : fee.campaign;
    const cName = String(fee.name || camp?.name || '').trim().toLowerCase();
    const cType = String(camp?.type || '').trim().toLowerCase();
    if (!cName) return false;
    return (
      text.includes(cName) ||
      (cName.includes('assurance') && text.includes('assurance')) ||
      (cType && cType !== 'autre' && text.includes(cType))
    );
  });
};

const getPaymentHTGValue = (p: any, fallbackRate: number): number => {
  const htgEq = Number(p.amount_htg_equivalent || 0);
  if (htgEq > 0) return htgEq;
  const raw = Number(p.rawAmount ?? p.amount ?? 0);
  if (String(p.currency || 'HTG').toUpperCase() === 'USD') {
    if (raw > 2000) return raw;
    const pRate = Number(p.exchange_rate_applied || 0) || fallbackRate;
    return Math.round(raw * pRate);
  }
  return raw;
};

const isAdminPendingOrInactiveStatus = (status?: string | null, enrollmentStatus?: string | null): boolean => {
  const s = String(status || '').trim();
  const su = s.toUpperCase();
  const esu = String(enrollmentStatus || '').trim().toUpperCase();
  return (
    su === 'PENDING_VALIDATION' ||
    su === 'EN_ATTENTE' ||
    s === 'En attente' ||
    esu === 'PENDING_VALIDATION' ||
    esu === 'WAITING_PAYMENT' ||
    s === 'Rejeté' ||
    su === 'REJETE' ||
    s === 'Inactif' ||
    su === 'INACTIF'
  );
};

const StudentList: React.FC<{ user: UserProfile }> = ({ user }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { terminology, school, currentCampusId, campuses } = useSchool();
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCycle, setActiveCycle] = useState<string>('ALL');
  const [selectedClassId, setSelectedClassId] = useState('all');
  const [students, setStudents] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [isRefreshingInBackground, setIsRefreshingInBackground] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineData, setIsOfflineData] = useState(false);
  const hasHydratedCacheRef = useRef(false);
  const studentsCountRef = useRef(0);
  studentsCountRef.current = students.length;
  
  const [aiReport, setAiReport] = useState<{id: string, text: string} | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  const [deleteCandidate, setDeleteCandidate] = useState<any | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [quickViewStudent, setQuickViewStudent] = useState<any | null>(null);
  const [quickViewIndex, setQuickViewIndex] = useState(-1);

  const [closeCandidate, setCloseCandidate] = useState<any | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeReason, setCloseReason] = useState('');

  // Document state and filters
  const [docFilter, setDocFilter] = useState<'ALL' | 'COMPLETE' | 'INCOMPLETE' | 'REJECTED' | 'DEBT'>('ALL');
  const [docModalStudent, setDocModalStudent] = useState<any | null>(null);
  const [showDocModal, setShowDocModal] = useState(false);

  // Préchargement discret de la fiche élève dès l'ouverture du registre
  useEffect(() => {
    prefetchRouteChunk('/eleves/detail');
  }, []);

  const withQueryTimeout = useCallback(<T,>(promise: PromiseLike<T>, ms = 7000): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([
      Promise.resolve(promise),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }, []);

  const applyYearsAndClasses = useCallback((rawYears: any[] | null, rawClasses: any[] | null) => {
    let finalYears = rawYears || [];
    if (finalYears.length === 0) {
      finalYears = [
        { id: 'ay-2025-2026', label: '2025-2026', status: 'ACTIVE', is_active: true },
        { id: 'ay-2024-2025', label: '2024-2025', status: 'PAST', is_active: false },
      ];
    }
    const filtered = finalYears.filter((y) => y.status === 'ACTIVE' || y.status === 'FUTURE' || y.is_active);
    const activeYears = filtered.length > 0 ? filtered : finalYears;
    setAcademicYears(activeYears);

    const locationState = location.state as { academicYearId?: string; filterYearId?: string } | null;
    const incomingYearId = locationState?.academicYearId || locationState?.filterYearId;
    const targetYear = incomingYearId
      ? activeYears.find((y) => y.id === incomingYearId) ||
        activeYears.find((y) => y.status === 'ACTIVE' || y.is_active) ||
        activeYears[0]
      : activeYears.find((y) => y.status === 'ACTIVE' || y.is_active) || activeYears[0];
    if (targetYear) setSelectedYearId((prev) => (prev === 'all' ? targetYear.id : prev));

    const scopedClasses = (rawClasses || []).filter(
      (c: any) => !currentCampusId || c.campus_id === currentCampusId || !c.campus_id
    );
    setClasses(scopedClasses);
    return { activeYears, targetYearId: targetYear?.id || 'all' };
  }, [currentCampusId, location.state]);

  const enrichAndSetStudents = useCallback((
    rawStudents: any[],
    rawEnrollments: any[],
    overrideYearId?: string,
    overrideYears?: any[],
    overrideClasses?: any[],
    financeData?: {
      feePlans: any[];
      payments: any[];
      adHocFees: any[];
      exchangeRate: number;
    } | null
  ) => {
    const activeYearId = overrideYearId ?? selectedYearId;
    const yearsList = overrideYears ?? academicYears;
    const classesList = overrideClasses ?? classes;
    const isYearFiltered = Boolean(activeYearId && activeYearId !== 'all');

    const classesById = new Map<string, any>();
    (classesList || []).forEach((c: any) => {
      if (c?.id) classesById.set(c.id, c);
    });

    const yearsById = new Map<string, any>();
    (yearsList || []).forEach((y: any) => {
      if (y?.id) yearsById.set(y.id, y);
    });

    const sortedYears = sortAcademicYearsChronologically(yearsList || []);
    const activeDefaultYear =
      sortedYears.find((y: any) => y.status === 'ACTIVE' || y.is_active) ||
      sortedYears[sortedYears.length - 1] ||
      null;

    let filteredStudents = rawStudents || [];
    if (currentCampusId) {
      filteredStudents = filteredStudents.filter((s: any) => !s.campus_id || s.campus_id === currentCampusId);
    }

    // Dédoublonner les inscriptions actives par (student_id, academic_year_id) en conservant la plus récente
    const enrollmentsByStudent = new Map<string, Map<string, any>>();
    const yearEnrolledIds = new Set<string>();

    (rawEnrollments || []).forEach((e: any) => {
      if (!e?.student_id || !e?.academic_year_id || isEnrollmentCancelled(e)) return;
      let studentYearMap = enrollmentsByStudent.get(e.student_id);
      if (!studentYearMap) {
        studentYearMap = new Map<string, any>();
        enrollmentsByStudent.set(e.student_id, studentYearMap);
      }
      const existing = studentYearMap.get(e.academic_year_id);
      if (!existing) {
        studentYearMap.set(e.academic_year_id, e);
      } else {
        const prevTs = new Date(existing.created_at || 0).getTime();
        const currTs = new Date(e.created_at || 0).getTime();
        if (currTs >= prevTs) {
          studentYearMap.set(e.academic_year_id, e);
        }
      }
      if (isYearFiltered && e.academic_year_id === activeYearId) {
        yearEnrolledIds.add(e.student_id);
      }
    });

    if (isYearFiltered && (rawEnrollments || []).length > 0) {
      filteredStudents = filteredStudents.filter((s: any) => yearEnrolledIds.has(s.id));
    }

    // Indexer les données financières par élève pour un calcul O(N) instantané
    const paymentsByStudent = new Map<string, any[]>();
    const adHocByStudent = new Map<string, any[]>();
    const feePlans = financeData?.feePlans || [];
    const currentExchangeRate =
      financeData?.exchangeRate && financeData.exchangeRate > 1 ? financeData.exchangeRate : 132.5;

    if (financeData) {
      (financeData.payments || []).forEach((p: any) => {
        if (!p?.student_id) return;
        const list = paymentsByStudent.get(p.student_id) || [];
        list.push(p);
        paymentsByStudent.set(p.student_id, list);
      });
      (financeData.adHocFees || []).forEach((f: any) => {
        if (!f?.student_id) return;
        const list = adHocByStudent.get(f.student_id) || [];
        list.push(f);
        adHocByStudent.set(f.student_id, list);
      });
    }

    const currentSelectedYear = yearsById.get(activeYearId);
    const isFutureSession = currentSelectedYear?.status === 'FUTURE';

    const enrichedStudents = filteredStudents.map((s) => {
      const studentYearMap = enrollmentsByStudent.get(s.id) || new Map<string, any>();
      const studentEnrollmentsList = Array.from(studentYearMap.values()).sort((a, b) => {
        const yA = yearsById.get(a.academic_year_id);
        const yB = yearsById.get(b.academic_year_id);
        const mA = String(yA?.label || '').match(/(\d{4})/);
        const mB = String(yB?.label || '').match(/(\d{4})/);
        const nA = mA ? parseInt(mA[1], 10) : 0;
        const nB = mB ? parseInt(mB[1], 10) : 0;
        if (nA !== nB && nA > 0 && nB > 0) return nA - nB;
        return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
      });

      const targetEnrollment = isYearFiltered
        ? studentYearMap.get(activeYearId) || null
        : (activeDefaultYear ? studentYearMap.get(activeDefaultYear.id) : null) ||
          studentEnrollmentsList[studentEnrollmentsList.length - 1] ||
          null;

      const targetYearId = targetEnrollment?.academic_year_id || (isYearFiltered ? activeYearId : activeDefaultYear?.id || null);

      const historyCount = studentYearMap.size;
      const isReturning = isYearFiltered
        ? historyCount > 1 && studentYearMap.has(activeYearId)
        : historyCount > 1;

      // Résolution prioritaire de la classe depuis l'inscription de la session active/sélectionnée
      const rawEnrClass = targetEnrollment
        ? (Array.isArray(targetEnrollment.class) ? targetEnrollment.class[0] : targetEnrollment.class)
        : null;
      const enrollmentClass =
        rawEnrClass ||
        (targetEnrollment?.class_id ? classesById.get(targetEnrollment.class_id) || null : null);
      const baseClass = Array.isArray(s.class) ? s.class[0] : s.class;
      const effectiveClass = enrollmentClass || baseClass || null;
      const effectiveClassId = enrollmentClass?.id || targetEnrollment?.class_id || s.class_id || null;
      const classMismatch = Boolean(
        enrollmentClass?.id && baseClass?.id && enrollmentClass.id !== baseClass.id
      );

      let age = null;
      let ageStatus = 'NORMAL';
      if (s.dob) {
        const birthDate = new Date(s.dob);
        const refDate = new Date(new Date().getFullYear(), 8, 1);
        age = refDate.getFullYear() - birthDate.getFullYear();
        const m = refDate.getMonth() - birthDate.getMonth();
        if (m < 0 || (m === 0 && refDate.getDate() < birthDate.getDate())) {
          age--;
        }
        if (effectiveClass) {
          ageStatus = getStudentAgeStatus(age, effectiveClass.name, effectiveClass.level);
        }
      }

      const targetStatus = targetEnrollment?.status || s.status || 'ACTIVE';
      const normalizedDocs = normalizeStudentDocuments(
        s.submitted_documents,
        school?.school_type,
        school?.global_settings
      );
      const completeness = calculateDocumentsCompleteness(
        normalizedDocs,
        school?.school_type,
        school?.global_settings
      );

      let displayEnrollmentType = isReturning ? 'Réinscrit' : 'Inscrit';
      if (isFutureSession) {
        displayEnrollmentType = isReturning ? 'Réinscrit (Pré-ins)' : 'Pré-inscrit';
      }

      // Calcul temps réel de la solvabilité financière sur la session cible
      let solvency: StudentSolvencyInfo = {
        computed: false,
        status: 'UNKNOWN',
        totalDue: 0,
        totalPaid: 0,
        remainingBalance: 0,
        hasOrphanCampaign: false,
        targetYearId,
      };

      if (financeData && targetYearId) {
        const targetYearObj = yearsById.get(targetYearId) || null;
        const plan =
          feePlans.find((p: any) => p.class_id === effectiveClassId && p.academic_year_id === targetYearId) ||
          feePlans.find((p: any) => p.class_id === effectiveClassId && !p.academic_year_id) ||
          null;

        const chronoIdx = studentEnrollmentsList.findIndex((e) => e.academic_year_id === targetYearId);
        const isReenrollForYear = chronoIdx > 0;

        const yearStart = targetYearObj?.start_date ? String(targetYearObj.start_date).substring(0, 10) : null;
        const yearEnd = targetYearObj?.end_date ? String(targetYearObj.end_date).substring(0, 10) : null;

        const validStudentPayments = (paymentsByStudent.get(s.id) || []).filter((p: any) => {
          if (!isPaymentCompleted(p)) return false;
          if (isWalletDeposit(p)) return false;
          if (isSupplyPaymentRow(p)) return false;
          const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
          const effectivePayYearId = pCamp?.academic_year_id || p.academic_year_id || null;
          if (effectivePayYearId) return effectivePayYearId === targetYearId;
          return isPaymentInYearWindow(p, yearStart, yearEnd);
        });

        // Campagnes dédoublonnées pour cette session
        const activeCampaignMap = new Map<string, any>();
        (adHocByStudent.get(s.id) || []).forEach((fee: any) => {
          const camp = Array.isArray(fee.campaign) ? fee.campaign[0] : fee.campaign;
          if (!camp || (camp.academic_year_id && camp.academic_year_id !== targetYearId)) return;
          const cid = String(camp.id || fee.campaign_id || fee.id);
          if (!activeCampaignMap.has(cid)) {
            activeCampaignMap.set(cid, {
              ...camp,
              custom_amount: fee.custom_amount,
              fee_id: fee.id,
            });
          }
        });
        const activeCampaigns = Array.from(activeCampaignMap.values());

        const campaignPayments = validStudentPayments.filter((p) => isCampaignPaymentRow(p, activeCampaigns));
        const admissionPayments = validStudentPayments.filter((p) => !isCampaignPaymentRow(p, activeCampaigns) && isAdmissionPaymentRow(p));
        const miscPayments = validStudentPayments.filter((p) => !isCampaignPaymentRow(p, activeCampaigns) && !isAdmissionPaymentRow(p) && isMiscPaymentRow(p));
        const tuitionPayments = validStudentPayments.filter((p) => !isCampaignPaymentRow(p, activeCampaigns) && !isAdmissionPaymentRow(p) && !isMiscPaymentRow(p));

        const inscriptionHTG = plan ? (isReenrollForYear ? Number(plan.reenrollment_fee || 0) : Number(plan.inscription_fee || 0)) : 0;
        const inscriptionUSD = plan ? (isReenrollForYear ? Number(plan.reenrollment_fee_usd || 0) : Number(plan.inscription_fee_usd || 0)) : 0;
        const miscHTG = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
        const miscUSD = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;

        const yearScope = getAcademicYearScope(yearsList || [], targetYearObj);
        const totalDiscount = getStudentYearDiscount({
          student: s,
          enrollment: targetEnrollment,
          yearScope,
          targetYearId,
          schoolGlobalSettings: school?.global_settings,
        }).amount;

        const baseTuitionHTG = plan
          ? Number((s.is_foreign && plan.foreign_tuition_fee ? plan.foreign_tuition_fee : plan.tuition_fee) || 0)
          : 0;
        const tuitionAddition = Number(targetEnrollment?.tuition_addition || 0);
        const tuitionHTG = baseTuitionHTG + tuitionAddition;
        const tuitionUSD = plan ? Number(plan.tuition_fee_usd || 0) : 0;

        const admBal = computeFeeCategoryBalance(inscriptionHTG, inscriptionUSD, admissionPayments, currentExchangeRate);
        const miscBal = computeFeeCategoryBalance(miscHTG, miscUSD, miscPayments, currentExchangeRate);
        const tuitionBal = computeFeeCategoryBalance(tuitionHTG, tuitionUSD, tuitionPayments, currentExchangeRate, totalDiscount);

        let campDueHTG = 0;
        let campPaidHTG = 0;
        let campRemainingHTG = 0;
        const matchedCampPayIds = new Set<string>();

        activeCampaigns.forEach((camp: any) => {
          const cAmt = camp.custom_amount !== null && camp.custom_amount !== undefined
            ? Number(camp.custom_amount)
            : Number(camp.amount || 0);
          const cCurr = String(camp.currency || 'HTG').toUpperCase();
          const pHTG = cCurr === 'USD' ? 0 : cAmt;
          const pUSD = cCurr === 'USD' ? cAmt : 0;
          const cName = String(camp.name || '').trim().toLowerCase();
          const cPayments = campaignPayments.filter((p: any) => {
            const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
            if (camp.id && (p.ad_hoc_campaign_id === camp.id || p.campaign_id === camp.id || pCamp?.id === camp.id)) return true;
            const text = `${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
            return Boolean(cName && (text.includes(cName) || (cName.includes('assurance') && text.includes('assurance'))));
          });
          cPayments.forEach((p: any) => {
            if (p.id) matchedCampPayIds.add(String(p.id));
          });
          const cBal = computeFeeCategoryBalance(pHTG, pUSD, cPayments, currentExchangeRate);
          campDueHTG += cBal.effectiveDueHTG;
          campPaidHTG += cBal.paidHTGEquiv;
          campRemainingHTG += cBal.remainingHTGEquiv;
        });

        const orphanCampPayments = campaignPayments.filter((p: any) => !p.id || !matchedCampPayIds.has(String(p.id)));
        const orphanCampPaid = orphanCampPayments.reduce((sum: number, p: any) => sum + getPaymentHTGValue(p, currentExchangeRate), 0);
        const hasOrphanCampaign = orphanCampPayments.length > 0 && orphanCampPaid > 0;
        if (hasOrphanCampaign) {
          campPaidHTG += orphanCampPaid;
          campDueHTG += orphanCampPaid;
        }

        const totalDue = Math.round(
          admBal.effectiveDueHTG + miscBal.effectiveDueHTG + tuitionBal.effectiveDueHTG + campDueHTG
        );
        const totalPaid = Math.round(
          admBal.paidHTGEquiv + miscBal.paidHTGEquiv + tuitionBal.paidHTGEquiv + campPaidHTG
        );
        const rawCatRemaining =
          admBal.remainingHTGEquiv + miscBal.remainingHTGEquiv + tuitionBal.remainingHTGEquiv + campRemainingHTG;
        const netDiff = totalDue - totalPaid;
        const remainingBalance =
          netDiff <= 50 || rawCatRemaining <= 50
            ? 0
            : Math.min(Math.round(rawCatRemaining), Math.max(0, Math.round(netDiff)));

        const hasPlanOrObligation = Boolean(plan) || totalDue > 0 || totalPaid > 0;
        solvency = {
          computed: true,
          status: !hasPlanOrObligation ? 'PENDING_PLAN' : remainingBalance > 0 ? 'DUE' : 'UP_TO_DATE',
          totalDue,
          totalPaid,
          remainingBalance,
          hasOrphanCampaign,
          targetYearId,
        };
      }

      return {
        ...s,
        class_id: effectiveClassId,
        class: effectiveClass,
        baseClass,
        classMismatch,
        age,
        ageStatus,
        enrollmentType: displayEnrollmentType,
        enrollmentStatus: targetStatus,
        normalizedDocs,
        completeness,
        solvency,
      };
    });

    setStudents(enrichedStudents);
    return enrichedStudents.length;
  }, [selectedYearId, academicYears, classes, currentCampusId, school?.school_type, school?.global_settings]);

  const hydrateFromEncryptedCache = useCallback(async (forceOfflineFlag = false) => {
    if (!user?.school_id) return false;
    const schoolId = user.school_id;
    const [cachedYears, cachedClasses, cachedStudents, cachedEnrollments] = await Promise.all([
      loadEncryptedRefCache<any[]>(`ref_${schoolId}_academic_years`, user.id, schoolId),
      loadEncryptedRefCache<any[]>(`ref_${schoolId}_classes`, user.id, schoolId),
      loadEncryptedRefCache<any[]>(`ref_${schoolId}_students`, user.id, schoolId),
      loadEncryptedRefCache<any[]>(`ref_${schoolId}_enrollments`, user.id, schoolId),
    ]);

    const { activeYears, targetYearId } = applyYearsAndClasses(
      cachedYears?.data || null,
      cachedClasses?.data || null
    );

    const hasStudentsCache = Boolean(cachedStudents?.data && cachedStudents.data.length > 0);
    if (hasStudentsCache || forceOfflineFlag) {
      enrichAndSetStudents(
        cachedStudents?.data || [],
        cachedEnrollments?.data || [],
        selectedYearId !== 'all' ? selectedYearId : targetYearId,
        activeYears,
        cachedClasses?.data || [],
        null
      );
      hasHydratedCacheRef.current = true;
      setIsOfflineData(true);
      setLoading(false);
    }
    return hasStudentsCache;
  }, [user.id, user.school_id, applyYearsAndClasses, enrichAndSetStudents, selectedYearId]);

  const fetchInitialData = useCallback(async () => {
    if (!user?.school_id) return;
    if (studentsCountRef.current === 0 && !hasHydratedCacheRef.current) {
      setLoading(true);
    } else {
      setIsRefreshingInBackground(true);
    }
    setError(null);
    const schoolId = user.school_id;

    if (isEffectivelyOffline()) {
      await hydrateFromEncryptedCache(true);
      setIsRefreshingInBackground(false);
      setLoading(false);
      return;
    }

    try {
      let ayQuery = supabase.from('academic_years').select('*');
      ayQuery = ayQuery.or(`school_id.eq.${schoolId},school_id.is.null`);

      let classQuery = supabase.from('classes').select('*');
      classQuery = classQuery.or(`school_id.eq.${schoolId},school_id.is.null`);
      if (currentCampusId) {
        classQuery = classQuery.eq('campus_id', currentCampusId);
      }

      const [ayRes, clsRes] = await Promise.all([
        withQueryTimeout(ayQuery.order('label', { ascending: false }), 6500),
        withQueryTimeout(classQuery.order('name'), 6500),
      ]);

      const { data: years, error: ayErr } = ayRes;
      const { data: classData, error: clsErr } = clsRes;

      if ((ayErr && isTransientNetworkError(ayErr)) || (clsErr && isTransientNetworkError(clsErr))) {
        await hydrateFromEncryptedCache(true);
        return;
      }

      if (years && years.length > 0) {
        void saveEncryptedRefCache(`ref_${schoolId}_academic_years`, years, user.id, schoolId);
      }
      if (classData && !currentCampusId) {
        void saveEncryptedRefCache(`ref_${schoolId}_classes`, classData, user.id, schoolId);
      }
      applyYearsAndClasses(years, classData);
      setIsOfflineData(false);
    } catch (err: any) {
      console.warn('Notice loading initial student list filters:', err);
      await hydrateFromEncryptedCache(true);
    } finally {
      setIsRefreshingInBackground(false);
    }
  }, [user.id, user.school_id, currentCampusId, hydrateFromEncryptedCache, applyYearsAndClasses, withQueryTimeout]);

  const fetchStudents = useCallback(async () => {
    if (!user?.school_id) return;
    if (studentsCountRef.current === 0 && !hasHydratedCacheRef.current) {
      setLoading(true);
    } else {
      setIsRefreshingInBackground(true);
    }
    const schoolId = user.school_id;
    const isYearFiltered = Boolean(selectedYearId && selectedYearId !== 'all');

    if (isEffectivelyOffline()) {
      await hydrateFromEncryptedCache(true);
      setLoading(false);
      setIsRefreshingInBackground(false);
      return;
    }

    try {
      let studentIdsForYear: string[] | null = null;

      if (isYearFiltered) {
        const enrollQuery = supabase
          .from('enrollments')
          .select('student_id, academic_year_id, status, class_id')
          .eq('academic_year_id', selectedYearId)
          .or(`school_id.eq.${schoolId},school_id.is.null`);

        const { data: enrollData, error: enrollErr } = await withQueryTimeout(enrollQuery, 6500);
        if (enrollErr && isTransientNetworkError(enrollErr)) {
          throw enrollErr;
        }
        if (enrollData && enrollData.length > 0) {
          studentIdsForYear = enrollData.map((e: any) => e.student_id).filter(Boolean);
        } else {
          studentIdsForYear = [];
        }
      }

      if (isYearFiltered && studentIdsForYear && studentIdsForYear.length === 0) {
        setStudents([]);
        setIsOfflineData(false);
        return;
      }

      let stQuery = supabase
        .from('students')
        .select('*, class:classes(id, name, level)')
        .or(`school_id.eq.${schoolId},school_id.is.null`)
        .order('last_name');

      if (currentCampusId) {
        stQuery = stQuery.eq('campus_id', currentCampusId);
      }

      if (studentIdsForYear && studentIdsForYear.length > 0) {
        stQuery = stQuery.in('id', studentIdsForYear);
      }

      let { data: studentsData, error: studentError } = await withQueryTimeout(stQuery, 7500);

      if (studentError && isTransientNetworkError(studentError)) {
        throw studentError;
      }

      if (studentError || !studentsData) {
        if (isYearFiltered && studentIdsForYear && studentIdsForYear.length === 0) {
          studentsData = [];
        } else {
          const { data: fallbackStudents, error: fbErr } = await withQueryTimeout(
            supabase
              .from('students')
              .select('*, class:classes(id, name, level)')
              .order('last_name'),
            7500
          );
          if (fbErr && isTransientNetworkError(fbErr)) throw fbErr;
          studentsData = fallbackStudents || [];
        }
      }

      if (studentsData && studentsData.length > 0) {
        const enrollQuery = supabase
          .from('enrollments')
          .select('*, class:classes(id, name, level)')
          .or(`school_id.eq.${schoolId},school_id.is.null`);

        const [enrollRes, plansRes, paymentsRes, adHocRes, rateRes] = await Promise.all([
          withQueryTimeout(enrollQuery, 6500),
          withQueryTimeout(supabase.from('fee_plans').select('*').eq('school_id', schoolId), 6500),
          withQueryTimeout(
            supabase.from('payments').select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)').eq('school_id', schoolId),
            7500
          ),
          withQueryTimeout(
            supabase.from('student_ad_hoc_fees').select('*, campaign:ad_hoc_campaigns!campaign_id(*)').eq('school_id', schoolId),
            6500
          ),
          withQueryTimeout(
            supabase.from('exchange_rates').select('rate_usd_to_htg').eq('school_id', schoolId).order('effective_date', { ascending: false }).limit(1),
            6000
          ),
        ]);

        let allEnrollments = enrollRes.data;
        if (enrollRes.error) {
          const { data: fbEnroll } = await withQueryTimeout(
            supabase.from('enrollments').select('*').or(`school_id.eq.${schoolId},school_id.is.null`),
            6500
          );
          allEnrollments = fbEnroll || [];
        }

        let allPayments = paymentsRes.data;
        if (paymentsRes.error) {
          const { data: fbPay } = await withQueryTimeout(
            supabase.from('payments').select('*').eq('school_id', schoolId),
            7000
          );
          allPayments = fbPay || null;
        }

        let allAdHocFees = adHocRes.data;
        if (adHocRes.error) {
          const { data: fbAdHoc } = await withQueryTimeout(
            supabase.from('student_ad_hoc_fees').select('*').eq('school_id', schoolId),
            6500
          );
          allAdHocFees = fbAdHoc || [];
        }

        const exchangeRate = Number(rateRes.data?.[0]?.rate_usd_to_htg || 132.5);
        const financeData =
          !plansRes.error && allPayments !== null
            ? {
                feePlans: plansRes.data || [],
                payments: allPayments || [],
                adHocFees: allAdHocFees || [],
                exchangeRate: Number.isFinite(exchangeRate) && exchangeRate > 1 ? exchangeRate : 132.5,
              }
            : null;

        if (!isYearFiltered && !currentCampusId) {
          void saveEncryptedRefCache(`ref_${schoolId}_students`, studentsData, user.id, schoolId);
        }
        if (allEnrollments && allEnrollments.length > 0) {
          void saveEncryptedRefCache(`ref_${schoolId}_enrollments`, allEnrollments, user.id, schoolId);
        }

        enrichAndSetStudents(studentsData, allEnrollments || [], undefined, undefined, undefined, financeData);
        setIsOfflineData(false);
      } else {
        setStudents([]);
        setIsOfflineData(false);
      }
    } catch (err: any) {
      console.warn('Notice fetching students (fallback cache):', err);
      await hydrateFromEncryptedCache(true);
    } finally {
      setLoading(false);
      setIsRefreshingInBackground(false);
    }
  }, [user?.id, user?.school_id, selectedYearId, currentCampusId, hydrateFromEncryptedCache, enrichAndSetStudents, withQueryTimeout]);

  const handleRetryAll = useCallback(() => {
    clearNetworkFailureWindow();
    void fetchInitialData();
    void fetchStudents();
  }, [fetchInitialData, fetchStudents]);

  const handleUseOfflineCacheOnly = useCallback(async () => {
    await hydrateFromEncryptedCache(true);
    setLoading(false);
    setIsRefreshingInBackground(false);
  }, [hydrateFromEncryptedCache]);

  // Cache-first instant hydration (<50ms) before network refresh
  useEffect(() => {
    let active = true;
    (async () => {
      if (!active) return;
      await hydrateFromEncryptedCache(isEffectivelyOffline());
      if (active) {
        void fetchInitialData();
      }
    })();
    return () => { active = false; };
  }, [user.school_id, currentCampusId]);

  useEffect(() => {
    fetchStudents();
  }, [fetchStudents]);

  useEffect(() => {
    const onGlobalRetry = (e: Event) => {
      e.preventDefault();
      handleRetryAll();
    };
    window.addEventListener('edunova_retry_active_view', onGlobalRetry);
    return () => window.removeEventListener('edunova_retry_active_view', onGlobalRetry);
  }, [handleRetryAll]);

  useEffect(() => {
    const locationState = location.state as { academicYearId?: string; filterYearId?: string } | null;
    const incomingYearId = locationState?.academicYearId || locationState?.filterYearId;
    if (incomingYearId && incomingYearId !== selectedYearId) {
      setSelectedYearId(incomingYearId);
    }
  }, [location.state, selectedYearId]);

  const handleDelete = async () => {
    if (!deleteCandidate) return;
    const isAuthorized = user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR;
    if (!isAuthorized) {
      toast.error("Vous n'avez pas l'autorisation d'effectuer cette suppression.");
      return;
    }
    setIsDeleting(true);
    try {
      const { error: delError } = await supabase
        .from('students')
        .delete()
        .eq('id', deleteCandidate.id);
      
      if (delError) throw delError;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'student',
        entity_id: deleteCandidate.id,
        details: { name: formatStudentName(deleteCandidate.last_name, deleteCandidate.first_name).fullName, class_id: deleteCandidate.class_id }
      });

      setStudents(prev => prev.filter(s => s.id !== deleteCandidate.id));
      setDeleteCandidate(null);
      toast.success(`${terminology.student} supprimé avec succès.`);
    } catch (err: any) {
      toast.error("Erreur de suppression : " + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCloseDossier = async () => {
    if (!closeCandidate) return;
    const isAuthorized = user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR;
    if (!isAuthorized) {
      toast.error("Vous n'avez pas l'autorisation de fermer ce dossier.");
      return;
    }
    setIsClosing(true);
    try {
      const { error: updateError } = await supabase
        .from('students')
        .update({ 
          status: 'Inactif',
          notes: (closeCandidate.notes || '') + `\n[Dossier Clos le ${new Date().toLocaleDateString()} par ${user.full_name}. Raison: ${closeReason}]`
        })
        .eq('id', closeCandidate.id);
      
      if (updateError) throw updateError;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'student',
        entity_id: closeCandidate.id,
        details: { type: 'close_dossier', reason: closeReason }
      });

      setStudents(prev => prev.map(s => s.id === closeCandidate.id ? { ...s, status: 'Inactif' } : s));
      toast.success("Dossier clos avec succès.");
      setShowCloseModal(false);
      setCloseCandidate(null);
      setCloseReason('');
    } catch (err: any) {
      toast.error("Erreur lors de la fermeture du dossier : " + err.message);
    } finally {
      setIsClosing(false);
    }
  };

  const filteredStudents = useMemo(() => {
    return students.filter(s => {
      const matchesSearch = `${formatStudentName(s.last_name, s.first_name).fullName} ${s.id}`.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCycle = activeCycle === 'ALL' || s.class?.level === activeCycle;
      const matchesClass = selectedClassId === 'all' || s.class_id === selectedClassId;
      
      let matchesDoc = true;
      if (docFilter === 'COMPLETE') {
        matchesDoc = !!s.completeness?.isComplete;
      } else if (docFilter === 'INCOMPLETE') {
        matchesDoc = !s.completeness?.isComplete && !s.completeness?.hasRejection;
      } else if (docFilter === 'REJECTED') {
        matchesDoc = !!s.completeness?.hasRejection;
      } else if (docFilter === 'DEBT') {
        matchesDoc = Boolean(s.solvency?.computed && s.solvency?.remainingBalance > 0 && !isAdminPendingOrInactiveStatus(s.status, s.enrollmentStatus));
      }

      return matchesSearch && matchesCycle && matchesClass && matchesDoc;
    });
  }, [searchTerm, activeCycle, selectedClassId, docFilter, students]);

  const classesForCycle = useMemo(() => {
    let baseClasses = classes;
    if (activeCycle !== 'ALL') {
      baseClasses = classes.filter(c => c.level === activeCycle);
    }
    
    // Filtering to show only disciplines that have students enrolled in them
    const classIdsWithStudents = new Set(students.map(s => s.class_id));
    return baseClasses.filter(c => classIdsWithStudents.has(c.id));
  }, [activeCycle, classes, students]);

  const stats = useMemo(() => {
    const total = students.length;
    const boys = students.filter(s => s.gender === 'Masculin').length;
    const girls = students.filter(s => s.gender === 'Féminin').length;
    const completeDocs = students.filter(s => s.completeness?.isComplete).length;
    const incompleteDocs = students.filter(s => !s.completeness?.isComplete && !s.completeness?.hasRejection).length;
    const rejectedDocs = students.filter(s => s.completeness?.hasRejection).length;
    const debtors = students.filter(s => s.solvency?.computed && s.solvency?.remainingBalance > 0 && !isAdminPendingOrInactiveStatus(s.status, s.enrollmentStatus)).length;
    return { total, boys, girls, completeDocs, incompleteDocs, rejectedDocs, debtors };
  }, [students]);

  const currentStudents = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredStudents.slice(start, start + itemsPerPage);
  }, [filteredStudents, currentPage]);

  const handleNextQuickView = () => {
    if (quickViewIndex < filteredStudents.length - 1) {
      const nextIndex = quickViewIndex + 1;
      setQuickViewIndex(nextIndex);
      setQuickViewStudent(filteredStudents[nextIndex]);
    }
  };

  const handlePrevQuickView = () => {
    if (quickViewIndex > 0) {
      const prevIndex = quickViewIndex - 1;
      setQuickViewIndex(prevIndex);
      setQuickViewStudent(filteredStudents[prevIndex]);
    }
  };

  const totalPages = Math.ceil(filteredStudents.length / itemsPerPage) || 1;

  if (error) {
    return (
      <div className="p-8">
        <RetryableError 
          message={error} 
          onRetry={() => {
            fetchInitialData();
            fetchStudents();
          }} 
        />
      </div>
    );
  }

  if (error && students.length === 0) {
    return (
      <div className="flex h-[60vh] items-center justify-center p-6">
        <RetryableError 
          message={error} 
          onRetry={() => { fetchInitialData(); fetchStudents(); }}
          className="max-w-md w-full"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-24 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white p-6 rounded-3xl shadow-xs border border-slate-100/90">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-600 text-white rounded-2xl flex items-center justify-center shadow-xs shrink-0">
            <Users size={24} />
          </div>
          <div>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">Registre des {terminology.students}</h2>
            <div className="flex items-center gap-2 sm:gap-2.5 mt-1.5 flex-wrap">
              <button 
                type="button"
                onClick={() => { setDocFilter('ALL'); setCurrentPage(1); }}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  docFilter === 'ALL' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Users size={13} /> {stats.total} Total
              </button>

              {/* Le bouton Dossiers Incomplets ne s'affiche UNIQUEMENT s'il y a des dossiers nécessitant une régularisation */}
              {stats.incompleteDocs > 0 && (
                <button 
                  type="button"
                  onClick={() => { setDocFilter(docFilter === 'INCOMPLETE' ? 'ALL' : 'INCOMPLETE'); setCurrentPage(1); }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    docFilter === 'INCOMPLETE' ? 'bg-amber-500 text-white shadow-xs' : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200/80'
                  }`}
                  title={`Filtrer uniquement les ${terminology.students.toLowerCase()} avec pièces justificatives manquantes`}
                >
                  <Clock size={13} /> {stats.incompleteDocs} Dossiers Incomplets
                </button>
              )}

              {stats.rejectedDocs > 0 && (
                <button 
                  type="button"
                  onClick={() => { setDocFilter(docFilter === 'REJECTED' ? 'ALL' : 'REJECTED'); setCurrentPage(1); }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    docFilter === 'REJECTED' ? 'bg-rose-600 text-white shadow-xs' : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/80'
                  }`}
                  title="Filtrer les dossiers ayant des pièces rejetées"
                >
                  <XCircle size={13} /> {stats.rejectedDocs} Rejetée(s)
                </button>
              )}

              {stats.debtors > 0 && (
                <button 
                  type="button"
                  onClick={() => { setDocFilter(docFilter === 'DEBT' ? 'ALL' : 'DEBT'); setCurrentPage(1); }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    docFilter === 'DEBT' ? 'bg-amber-600 text-white shadow-xs' : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80'
                  }`}
                  title="Filtrer les dossiers avec solde financier restant dû sur la session active"
                >
                  <AlertCircle size={13} /> {stats.debtors} Solde dû
                </button>
              )}
            </div>
          </div>
        </div>
        {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.SECRETARY) && (
          <button 
            onClick={() => navigate('/eleves/ajouter')} 
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2.5 rounded-2xl shadow-xs transition-all flex items-center gap-2 text-xs shrink-0 self-stretch sm:self-auto justify-center cursor-pointer"
          >
            <UserPlus size={16} /> {terminology.enrollment} Administrative
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl flex items-center gap-3">
          <AlertCircle size={24} className="text-red-500" />
          <div>
            <h3 className="font-semibold">Erreur de communication avec la base de données</h3>
            <p className="text-sm">{error}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 relative z-30">
        {/* Onglets Cycles / Formations */}
        <div className="flex border-b border-slate-100 overflow-x-auto custom-scrollbar bg-slate-50/40 rounded-t-3xl">
          {(school?.school_type === 'UNIVERSITY' ? [
            { id: 'ALL', label: 'Toutes les disciplines', icon: Layers },
            { id: 'DIPLOME', label: 'Diplôme', icon: GraduationCap },
            { id: 'LICENCE', label: 'Licence', icon: GraduationCap },
            { id: 'MASTER', label: 'Master', icon: GraduationCap }
          ] : school?.school_type === 'PROFESSIONAL' ? [
            { id: 'ALL', label: 'Toutes les formations', icon: Layers },
            { id: 'CERTIFICAT', label: 'Certificat', icon: GraduationCap },
            { id: 'DIPLOME', label: 'Diplôme', icon: GraduationCap }
          ] : [
            { id: 'ALL', label: `Toutes les ${terminology.class.toLowerCase()}s`, icon: Layers },
            { id: 'MATERNELLE', label: 'Maternelle', icon: GraduationCap },
            { id: 'FONDAMENTALE', label: 'Fondamentale', icon: GraduationCap },
            { id: 'SECONDAIRE', label: 'Secondaire', icon: GraduationCap }
          ]).map(cycle => (
            <button 
              key={cycle.id}
              onClick={() => { setActiveCycle(cycle.id); setSelectedClassId('all'); setCurrentPage(1); }}
              className={`flex items-center gap-2 px-5 py-3.5 text-xs font-bold transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                activeCycle === cycle.id 
                  ? 'border-blue-600 text-blue-600 bg-white shadow-2xs' 
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60'
              }`}
            >
              <cycle.icon size={15} />
              {cycle.label}
            </button>
          ))}
        </div>

        {/* Barre de Recherche & Outils Principaux (Adaptative pour 14 pouces, PC, Tablettes & Mobiles) */}
        <div className="p-4 sm:p-5 space-y-3.5 bg-white">
          {/* Rangée 1 : Recherche spacieuse + Bouton Pré-inscriptions + Rafraîchissement */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="flex-1 min-w-[240px] relative">
              <SearchIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
              <input 
                type="text" 
                placeholder={`Rechercher un ${terminology.student.toLowerCase()} par nom, prénom ou matricule...`} 
                className="w-full pl-10 pr-10 py-2.5 bg-slate-50/60 hover:bg-slate-50 focus:bg-white border border-slate-200/80 rounded-2xl text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none transition-all shadow-2xs"
                value={searchTerm}
                onChange={(e) => {setSearchTerm(e.target.value); setCurrentPage(1);}}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-200/60 transition-colors"
                  title="Effacer la recherche"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0 flex-wrap sm:flex-nowrap">
              {isRefreshingInBackground && (
                <span className="px-3 py-1.5 rounded-2xl text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin text-indigo-600" />
                  <span>Actualisation...</span>
                </span>
              )}
              {isOfflineData && (
                <span
                  className="px-3 py-1.5 rounded-2xl text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1.5"
                  title="Registre affiché depuis votre coffre chiffré local (AES-256)"
                >
                  <AlertCircle size={13} className="text-amber-600" />
                  <span>Cache hors-ligne actif</span>
                </span>
              )}
              {academicYears.some(y => y.status === 'FUTURE') && (
                <button 
                  onClick={() => {
                    const future = academicYears.find(y => y.status === 'FUTURE');
                    const active = academicYears.find(y => y.status === 'ACTIVE' || y.is_active);
                    if (selectedYearId === future?.id) {
                      if (active) setSelectedYearId(active.id);
                      else setSelectedYearId('all');
                    } else if (future) {
                      setSelectedYearId(future.id);
                    }
                    setCurrentPage(1);
                  }}
                  className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 whitespace-nowrap shadow-2xs cursor-pointer ${
                    academicYears.find(y => y.id === selectedYearId)?.status === 'FUTURE'
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20 ring-2 ring-indigo-300'
                      : 'bg-indigo-50/80 border border-indigo-200/70 text-indigo-700 hover:bg-indigo-100/80'
                  }`}
                  title="Filtrer ou basculer sur les dossiers de pré-inscriptions"
                >
                  <Sparkles size={14} className={academicYears.find(y => y.id === selectedYearId)?.status === 'FUTURE' ? 'text-amber-300 animate-pulse' : 'text-indigo-600'} />
                  <span>Pré-inscriptions ({academicYears.find(y => y.status === 'FUTURE')?.label})</span>
                </button>
              )}

              <button 
                onClick={handleRetryAll} 
                className="p-2.5 bg-slate-50 hover:bg-blue-50 text-slate-500 hover:text-blue-600 rounded-2xl transition-colors border border-slate-200/80 shrink-0 shadow-2xs cursor-pointer" 
                title="Rafraîchir les données"
              >
                <RefreshCw size={16} className={loading || isRefreshingInBackground ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {/* Rangée 2 : Filtres Session & Classe / Option + Compteur et Réinitialisation */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Sélecteur de Session Interactif et Fluide */}
              <AcademicSessionPill 
                academicYears={academicYears}
                selectedYearId={selectedYearId}
                onSelectYear={(yearId) => {
                  setSelectedYearId(yearId);
                  setCurrentPage(1);
                }}
                allowAll={true}
                allLabel="Toutes les sessions"
                size="sm"
                colorScheme="indigo"
                dropdownAlign="left"
              />

              {/* Sélecteur de Classe / Option Interactif et Fluide */}
              <ClassSelectorPill 
                classes={classesForCycle}
                selectedClassId={selectedClassId}
                onSelectClass={(classId) => {
                  setSelectedClassId(classId);
                  setCurrentPage(1);
                }}
                activeCycle={activeCycle}
                labelPrefix={`${terminology.option} :`}
                allLabel={`Toutes (${activeCycle === 'ALL' ? 'Total' : activeCycle})`}
                size="sm"
                colorScheme="blue"
                dropdownAlign="left"
              />

              {/* Bouton Réinitialiser si un filtre est actif */}
              {(searchTerm || selectedClassId !== 'all' || docFilter !== 'ALL' || activeCycle !== 'ALL' || (academicYears.find(y => y.status === 'ACTIVE') && selectedYearId !== academicYears.find(y => y.status === 'ACTIVE')?.id)) && (
                <button 
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setActiveCycle('ALL');
                    setSelectedClassId('all');
                    setDocFilter('ALL');
                    const active = academicYears.find(y => y.status === 'ACTIVE' || y.is_active);
                    if (active) setSelectedYearId(active.id);
                    setCurrentPage(1);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-2xl border border-rose-200/70 transition-all cursor-pointer shadow-2xs"
                  title="Réinitialiser tous les filtres"
                >
                  <X size={12} />
                  <span>Réinitialiser</span>
                </button>
              )}
            </div>

            {/* Compteur d'affichage */}
            <div className="text-[11px] font-bold text-slate-400 ml-auto">
              <span className="text-slate-700">{filteredStudents.length}</span> sur {students.length} {terminology.students.toLowerCase()}
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-xs border border-slate-100/90 overflow-hidden min-h-[500px]">
        {loading && students.length === 0 ? (
          <div className="py-8">
            <FluidLoadingState 
              message={`Chargement du Registre des ${terminology.students}...`} 
              subtext="Récupération fluide des dossiers académiques et inscriptions..." 
              onRetry={handleRetryAll}
              onUseOfflineCache={() => { void handleUseOfflineCacheOnly(); }}
            />
            <SkeletonTable rows={6} />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left min-w-[750px]">
            <thead>
              <tr className="bg-slate-900 text-white text-xs font-black uppercase tracking-wider border-b border-slate-800">
                <th scope="col" className="px-6 py-4">NOM & PRÉNOM</th>
                <th scope="col" className="px-6 py-4">Type</th>
                <th scope="col" className="px-6 py-4">{terminology.option} & Niveau</th>
                <th scope="col" className="px-6 py-4">Solvabilité</th>
                <th scope="col" className="px-6 py-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && students.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8">
                    <SkeletonTable rows={5} />
                  </td>
                </tr>
              ) : currentStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-24 text-center space-y-4">
                    <div className="w-16 h-16 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto text-slate-400 border border-slate-100">
                      <Search size={30} />
                    </div>
                    <div>
                      <p className="text-slate-600 font-bold text-sm">
                        {isOfflineData && students.length === 0
                          ? `Aucune donnée ${terminology.student.toLowerCase()} en cache local pour ce poste (mode hors-ligne).`
                          : searchTerm 
                          ? `Aucun ${terminology.student.toLowerCase()} trouvé pour "${searchTerm}"`
                          : docFilter === 'INCOMPLETE'
                          ? `Aucun ${terminology.student.toLowerCase()} avec pièces manquantes trouvé`
                          : docFilter === 'REJECTED'
                          ? `Aucun dossier avec pièces rejetées trouvé`
                          : docFilter === 'DEBT'
                          ? `Aucun ${terminology.student.toLowerCase()} avec solde dû pour cette session`
                          : academicYears.find(y => y.id === selectedYearId)?.status === 'FUTURE'
                          ? `Aucun ${terminology.student.toLowerCase()} pré-inscrit pour cette session en préparation.`
                          : `Aucun ${terminology.student.toLowerCase()} inscrit pour la session sélectionnée.`}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 mt-3">
                        {isOfflineData && students.length === 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={handleRetryAll}
                              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
                            >
                              Réessayer la synchronisation
                            </button>
                            {(() => {
                              try {
                                const raw = localStorage.getItem('edunova_user_profile');
                                const u = raw ? JSON.parse(raw) : null;
                                const role = String(u?.role || '').toUpperCase();
                                const allowed = Boolean(u?.is_super_admin || role === 'SUPER_ADMIN' || role === 'SCHOOL_ADMIN');
                                if (!allowed) return null;
                              } catch { return null; }
                              return (
                                <button
                                  type="button"
                                  onClick={() => navigate('/offline')}
                                  className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold rounded-xl border border-amber-200 transition-all cursor-pointer"
                                >
                                  Ouvrir le Coffre Hors-ligne
                                </button>
                              );
                            })()}
                          </>
                        ) : (
                          <>
                            <button 
                              onClick={() => {setSearchTerm(''); setActiveCycle('ALL'); setSelectedClassId('all'); setDocFilter('ALL'); setSelectedYearId('all');}} 
                              className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200/60 transition-all cursor-pointer shadow-2xs"
                            >
                              Afficher toutes les sessions
                            </button>
                            {(searchTerm || selectedClassId !== 'all' || docFilter !== 'ALL' || activeCycle !== 'ALL') && (
                              <button 
                                onClick={() => {setSearchTerm(''); setActiveCycle('ALL'); setSelectedClassId('all'); setDocFilter('ALL');}} 
                                className="text-slate-500 hover:text-slate-700 text-xs font-bold hover:underline transition-all cursor-pointer"
                              >
                                Réinitialiser les filtres
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ) : currentStudents.map((student) => (
                <tr key={student.id} className="group hover:bg-slate-50/70 transition-colors duration-200">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3.5">
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-xs shrink-0 shadow-2xs ${student.gender === 'Masculin' ? 'bg-blue-50 text-blue-700 border border-blue-100' : 'bg-rose-50 text-rose-700 border border-rose-100'}`}>
                        {student.last_name?.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <button 
                          onClick={() => navigate(`/eleves/detail/${student.id}`)}
                          className="font-bold text-slate-900 text-sm truncate block hover:text-blue-600 transition-colors text-left cursor-pointer"
                        >
                          {formatStudentName(student.last_name, student.first_name).fullName}
                        </button>
                        <span className="text-[11px] font-medium text-slate-400 mt-0.5 block">Matricule: {student.reference_number || student.id.substring(0, 8)}</span>
                        
                        {/* Mention affichée uniquement en cas de rejet d'une pièce ou lorsque le filtre Dossiers Incomplets est activé */}
                        {student.completeness?.hasRejection ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDocModalStudent(student);
                              setShowDocModal(true);
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-200/80 hover:bg-rose-100 transition-colors mt-1 cursor-pointer"
                            title="Pièce justificative rejetée. Cliquez pour voir et corriger."
                          >
                            <XCircle size={11} className="text-rose-600" />
                            <span>{student.completeness.rejectedCount} pièce(s) rejetée(s)</span>
                          </button>
                        ) : (docFilter === 'INCOMPLETE' && !student.completeness?.isComplete) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDocModalStudent(student);
                              setShowDocModal(true);
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200/80 hover:bg-amber-100 transition-colors mt-1 cursor-pointer"
                            title="Dossier incomplet. Cliquez pour mettre à jour les pièces."
                          >
                            <Clock size={11} className="text-amber-600" />
                            <span>Dossier incomplet ({student.completeness?.validatedCount || 0}/{student.completeness?.total || 0})</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col gap-1">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-xl text-[10px] font-bold tracking-wider border ${
                        student.enrollmentType === 'Pré-inscrit'
                          ? 'bg-sky-50 text-sky-700 border-sky-200'
                          : student.enrollmentType === 'Inscrit' 
                          ? 'bg-blue-50 text-blue-700 border-blue-200' 
                          : student.enrollmentType === 'Réinscrit (Pré-ins)'
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : 'bg-purple-50 text-purple-700 border-purple-200'
                      }`}>
                        {student.enrollmentType}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900">{student.class?.name || 'Non assigné'}</span>
                        {student.classMismatch && student.baseClass?.name && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-bold border border-slate-200/80"
                            title={`Classe issue de l'inscription active (${student.class?.name}). La fiche de base indique encore : ${student.baseClass.name}.`}
                          >
                            Fiche: {student.baseClass.name}
                          </span>
                        )}
                        {terminology.student !== 'Élève' && student.ageStatus === 'LATE' && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 text-[9px] font-bold uppercase tracking-tight" title={`${terminology.student} en retard pour son âge`}>Retardataire</span>
                        )}
                        {terminology.student !== 'Élève' && student.ageStatus === 'CRITICAL' && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold uppercase tracking-tight" title="Âge critique pour cette option">Hors Plage</span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-slate-400">{student.class?.level} {terminology.student !== 'Élève' && student.age !== null && `• ${student.age} ans`}</p>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {(student.status === 'PENDING_VALIDATION' || student.status === 'En attente' || student.status === 'EN_ATTENTE' || student.enrollmentStatus === 'PENDING_VALIDATION') ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        Attente Validation
                      </span>
                    ) : student.enrollmentStatus === 'WAITING_PAYMENT' ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        Attente Paiement
                      </span>
                    ) : (student.status === 'Rejeté' || student.status === 'REJETE') ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        Rejeté
                      </span>
                    ) : (student.status === 'Inactif' || student.status === 'INACTIF') ? (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                        Inactif
                      </span>
                    ) : student.solvency?.computed ? (
                      student.solvency.status === 'DUE' ? (
                        <button
                          type="button"
                          onClick={() => {
                            const yr = student.solvency?.targetYearId || (selectedYearId !== 'all' ? selectedYearId : '');
                            navigate(`/economat/releves?studentId=${student.id}&tab=generator${yr ? `&academicYearId=${yr}` : ''}`);
                          }}
                          className="inline-flex flex-col items-start px-2.5 py-1 rounded-xl text-left bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/80 transition-colors cursor-pointer"
                          title={`Total dû : ${student.solvency.totalDue.toLocaleString()} HTG • Encaissé : ${student.solvency.totalPaid.toLocaleString()} HTG. Cliquer pour ouvrir le relevé.`}
                        >
                          <span className="text-[11px] font-black leading-tight whitespace-nowrap">
                            {student.solvency.remainingBalance.toLocaleString()} G dû
                          </span>
                          {student.solvency.hasOrphanCampaign && (
                            <span className="text-[9px] font-bold text-amber-700 leading-tight">
                              + paiement hors session
                            </span>
                          )}
                        </button>
                      ) : student.solvency.status === 'PENDING_PLAN' ? (
                        <span
                          className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-50 text-slate-500 border border-slate-200"
                          title="Aucun plan tarifaire configuré pour cette classe sur la session."
                        >
                          Barème N/D
                        </span>
                      ) : (
                        <div className="flex flex-col items-start gap-0.5">
                          <span
                            className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                            title={`Solde soldé (${student.solvency.totalPaid.toLocaleString()} HTG encaissés)`}
                          >
                            À jour
                          </span>
                          {student.solvency.hasOrphanCampaign && (
                            <span className="text-[9px] font-bold text-amber-700 pl-1">
                              Paiement hors session
                            </span>
                          )}
                        </div>
                      )
                    ) : (
                      <span
                        className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-50 text-slate-500 border border-slate-200"
                        title="Solde financier non calculé (mode hors-ligne ou barème indisponible)."
                      >
                        —
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-center gap-1.5">
                      <button 
                        onClick={() => {
                          const index = filteredStudents.findIndex(s => s.id === student.id);
                          setQuickViewIndex(index);
                          setQuickViewStudent(student);
                        }}
                        className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer"
                        title="Aperçu rapide"
                      >
                        <Search size={16} />
                      </button>
                      <button 
                        onClick={() => navigate(`/eleves/detail/${student.id}`)}
                        className="p-2 text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
                        title="Consulter le dossier"
                        aria-label={`Consulter ${formatStudentName(student.last_name, student.first_name).fullName}`}
                      >
                        <Eye size={16} />
                      </button>
                      <button 
                        onClick={() => {
                          const yr = student.solvency?.targetYearId || (selectedYearId !== 'all' ? selectedYearId : '');
                          navigate(`/economat/releves?studentId=${student.id}&tab=generator${yr ? `&academicYearId=${yr}` : ''}`);
                        }}
                        className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer"
                        title="Relevé de Compte & Audit Financier"
                        aria-label={`Relevé de Compte de ${formatStudentName(student.last_name, student.first_name).fullName}`}
                      >
                        <FileText size={16} />
                      </button>
                      {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && (
                        <>
                          <button 
                            onClick={() => {
                              setCloseCandidate(student);
                              setShowCloseModal(true);
                            }}
                            className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                            title="Fermer le dossier"
                          >
                            <Ban size={16} />
                          </button>
                          <button 
                            onClick={() => setDeleteCandidate(student)}
                            className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                            title="Supprimer"
                            aria-label={`Supprimer ${formatStudentName(student.last_name, student.first_name).fullName}`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-4 bg-slate-50/60 border-t border-slate-100 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p className="text-xs font-bold text-slate-400">Page <span className="text-slate-700">{currentPage}</span> sur <span className="text-slate-700">{totalPages}</span></p>
          <div className="flex items-center gap-2">
            <button disabled={currentPage === 1} onClick={() => setCurrentPage(prev => prev - 1)} className="p-2 bg-white border border-slate-200 rounded-xl text-slate-500 hover:text-slate-900 disabled:opacity-40 transition-colors shadow-2xs cursor-pointer">
              <ChevronLeft size={16} />
            </button>
            <div className="flex items-center gap-1">
              {[...Array(Math.min(totalPages, 5))].map((_, i) => {
                let pageNum = i + 1;
                if (totalPages > 5 && currentPage > 3) {
                  pageNum = currentPage - 2 + i;
                  if (pageNum > totalPages) pageNum = totalPages - (4 - i);
                }
                
                return (
                  <button 
                    key={i} 
                    onClick={() => setCurrentPage(pageNum)} 
                    className={`w-8 h-8 rounded-xl text-xs font-bold transition-all cursor-pointer ${currentPage === pageNum ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-200/60 bg-transparent'}`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>
            <button disabled={currentPage === totalPages || totalPages === 0} onClick={() => setCurrentPage(prev => prev + 1)} className="p-2 bg-white border border-slate-200 rounded-xl text-slate-500 hover:text-slate-900 disabled:opacity-40 transition-colors shadow-2xs cursor-pointer">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
          </>
        )}
      </div>

      <Modal 
        isOpen={!!deleteCandidate}
        onClose={() => setDeleteCandidate(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
        type="danger"
        title="Radiation Administrative"
        message={`Confirmez-vous la radiation définitive de ${formatStudentName(deleteCandidate?.last_name, deleteCandidate?.first_name).fullName} du ${terminology.register} ?`}
        confirmLabel="Confirmer Radiation"
      />

      <Modal
        isOpen={showCloseModal}
        onClose={() => {
          setShowCloseModal(false);
          setCloseCandidate(null);
        }}
        onConfirm={handleCloseDossier}
        isLoading={isClosing}
        type="danger"
        title="Fermeture de Dossier"
        confirmLabel="Confirmer la Fermeture"
        cancelLabel="Annuler"
      >
        <div className="space-y-4">
          <div className="p-4 bg-rose-50 rounded-xl border border-rose-200 flex items-start gap-3">
            <AlertCircle className="text-rose-600 shrink-0" size={20} />
            <p className="text-sm text-rose-800 font-medium leading-relaxed">
              Vous êtes sur le point de clore le dossier de <strong>{formatStudentName(closeCandidate?.last_name, closeCandidate?.first_name).fullName}</strong>. 
              L'{terminology.student.toLowerCase()} passera au statut <strong>Inactif</strong>.
            </p>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-widest ml-1">Motif de la fermeture</label>
            <textarea 
              required
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:border-rose-500 focus:ring-0 transition-all min-h-[100px]"
              placeholder="Ex: Transfert, Abandon, Fin de cursus..."
              value={closeReason}
              onChange={(e) => setCloseReason(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Quick View Modal */}
      <Modal
        isOpen={!!quickViewStudent}
        onClose={() => {
          setQuickViewStudent(null);
          setQuickViewIndex(-1);
        }}
        containerClassName="max-w-4xl rounded-[2rem]"
        title={`Aperçu Rapide de l'${terminology.student}`}
        hideDefaultActions
      >
        {quickViewStudent && (
          <div className="space-y-6">
            <div className="flex items-center justify-between bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 bg-indigo-100 rounded-2xl flex items-center justify-center text-indigo-600 border-2 border-white shadow-sm">
                  <User size={32} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 leading-none">
                    {formatStudentName(quickViewStudent.last_name, quickViewStudent.first_name).fullName}
                  </h3>
                  <p className="text-xs font-bold text-slate-500 mt-1 uppercase tracking-widest">
                    ID: {quickViewStudent.id} • {quickViewStudent.class?.name || 'Non assigné'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  disabled={quickViewIndex <= 0}
                  onClick={handlePrevQuickView}
                  className="p-2 bg-white border border-slate-200 rounded-xl text-slate-600 hover:text-indigo-600 disabled:opacity-30 transition-all shadow-sm"
                >
                  <ChevronLeft size={20} />
                </button>
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">
                  {quickViewIndex + 1} / {filteredStudents.length}
                </span>
                <button 
                  disabled={quickViewIndex >= filteredStudents.length - 1}
                  onClick={handleNextQuickView}
                  className="p-2 bg-white border border-slate-200 rounded-xl text-slate-600 hover:text-indigo-600 disabled:opacity-30 transition-all shadow-sm"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm space-y-3">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <Info size={12} className="text-indigo-500" /> Informations Personnelles
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Genre</p>
                      <p className="text-xs font-bold text-slate-700">{quickViewStudent.gender}</p>
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Date de Naissance</p>
                      <p className="text-xs font-bold text-slate-700">{quickViewStudent.dob ? new Date(quickViewStudent.dob).toLocaleDateString('fr-FR') : 'Non renseignée'}</p>
                    </div>
                    {terminology.student !== 'Élève' && (
                      <div>
                        <p className="text-[9px] font-bold text-slate-400 uppercase">Âge estimé</p>
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold text-indigo-600">{quickViewStudent.age !== null ? `${quickViewStudent.age} ans` : 'N/A'}</p>
                          {quickViewStudent.ageStatus === 'LATE' && (
                            <span className="px-1 py-0.5 rounded bg-amber-100 text-amber-700 text-[8px] font-bold uppercase">Retardataire</span>
                          )}
                          {quickViewStudent.ageStatus === 'CRITICAL' && (
                            <span className="px-1 py-0.5 rounded bg-rose-100 text-rose-700 text-[8px] font-bold uppercase">Hors Plage</span>
                          )}
                        </div>
                      </div>
                    )}
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Lieu de Naissance</p>
                      <p className="text-xs font-bold text-slate-700">{quickViewStudent.birth_place || 'Non renseigné'}</p>
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Nationalité</p>
                      <p className="text-xs font-bold text-slate-700">{quickViewStudent.nationality || 'Haïtienne'}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm space-y-3">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <Users size={12} className="text-emerald-500" /> Responsables Légaux
                  </h4>
                  <div className="space-y-2">
                    {quickViewStudent.father_name && (
                      <div className="flex justify-between items-center py-1 border-b border-slate-50">
                        <span className="text-[10px] font-bold text-slate-500">Père</span>
                        <span className="text-xs font-bold text-slate-700">{quickViewStudent.father_name}</span>
                      </div>
                    )}
                    {quickViewStudent.mother_name && (
                      <div className="flex justify-between items-center py-1 border-b border-slate-50">
                        <span className="text-[10px] font-bold text-slate-500">Mère</span>
                        <span className="text-xs font-bold text-slate-700">{quickViewStudent.mother_name}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center py-1">
                      <span className="text-[10px] font-bold text-slate-500">Téléphone</span>
                      <span className="text-xs font-bold text-indigo-600">{quickViewStudent.emergency_phone || 'Non renseigné'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="bg-slate-900 p-4 rounded-xl shadow-lg space-y-3 text-white">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <GraduationCap size={12} className="text-blue-400" /> Statut {terminology.academicYear.includes('Académique') ? 'Académique' : 'Scolaire'}
                  </h4>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-300">{terminology.option} Active</span>
                    <span className="text-sm font-black text-white text-right">
                      {quickViewStudent.class?.name || 'Non assigné'}
                      {quickViewStudent.classMismatch && quickViewStudent.baseClass?.name && (
                        <span className="block text-[10px] font-medium text-amber-300">
                          Fiche de base : {quickViewStudent.baseClass.name}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-300">Niveau</span>
                    <span className="text-xs font-bold text-blue-400 uppercase tracking-widest">{quickViewStudent.class?.level}</span>
                  </div>
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-300">Statut Dossier</span>
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-tighter ${
                      quickViewStudent.status === 'Actif' || quickViewStudent.status === 'ACTIF' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                    }`}>
                      {quickViewStudent.status}
                    </span>
                  </div>
                  {quickViewStudent.solvency?.computed && (
                    <div className="pt-2 border-t border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-300">Solvabilité Session</span>
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-tighter ${
                          quickViewStudent.solvency.status === 'DUE'
                            ? 'bg-rose-500/20 text-rose-300'
                            : quickViewStudent.solvency.status === 'UP_TO_DATE'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-700 text-slate-300'
                        }`}>
                          {quickViewStudent.solvency.status === 'DUE'
                            ? `${quickViewStudent.solvency.remainingBalance.toLocaleString()} HTG dû`
                            : quickViewStudent.solvency.status === 'UP_TO_DATE'
                            ? 'À jour'
                            : 'Barème N/D'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Dû : {quickViewStudent.solvency.totalDue.toLocaleString()} G</span>
                        <span>Encaissé : {quickViewStudent.solvency.totalPaid.toLocaleString()} G</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-4 w-full">
                  <button 
                    onClick={() => {
                      setQuickViewStudent(null);
                      navigate(`/eleves/detail/${quickViewStudent.id}`);
                    }}
                    className="flex-grow py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black text-[10px] uppercase tracking-widest transition-all shadow-lg shadow-indigo-500/10 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                  >
                    <Eye size={14} /> Voir Dossier Complet
                  </button>

                  <button 
                    onClick={() => {
                      const yr = quickViewStudent.solvency?.targetYearId || (selectedYearId !== 'all' ? selectedYearId : '');
                      setQuickViewStudent(null);
                      navigate(`/economat/releves?studentId=${quickViewStudent.id}&tab=generator${yr ? `&academicYearId=${yr}` : ''}`);
                    }}
                    className="py-3 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
                    title="Relevé de Compte & Audit Financier"
                  >
                    <FileText size={14} /> Relevé
                  </button>
                  
                  {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && quickViewStudent.status !== 'Inactif' && (
                    <button 
                      onClick={() => {
                        setQuickViewStudent(null);
                        setCloseCandidate(quickViewStudent);
                        setShowCloseModal(true);
                      }}
                      className="px-4 py-3 bg-rose-50 text-rose-600 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-rose-100 transition-all border border-rose-200 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                      title="Archiver administrativement ce dossier"
                    >
                      <Ban size={14} /> Clore Dossier
                    </button>
                  )}

                  <button 
                    type="button"
                    onClick={() => {
                      setQuickViewStudent(null);
                      setQuickViewIndex(-1);
                    }}
                    className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all border border-slate-200 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
                  >
                    <X size={14} /> Fermer l'Aperçu
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Document Status Update Modal */}
      {docModalStudent && (
        <StudentDocumentStatusModal
          isOpen={showDocModal}
          onClose={() => {
            setShowDocModal(false);
            setDocModalStudent(null);
          }}
          student={docModalStudent}
          schoolType={school?.school_type}
          currentUser={user}
          onSuccess={(updatedDocs, updatedStatus) => {
            setStudents(prev => prev.map(s => {
              if (s.id === docModalStudent.id) {
                const normalizedDocs = normalizeStudentDocuments(updatedDocs, school?.school_type, school?.global_settings);
                const completeness = calculateDocumentsCompleteness(normalizedDocs, school?.school_type, school?.global_settings);
                return {
                  ...s,
                  submitted_documents: updatedDocs,
                  ...(updatedStatus ? { status: updatedStatus } : {}),
                  normalizedDocs,
                  completeness
                };
              }
              return s;
            }));
            setShowDocModal(false);
            setDocModalStudent(null);
          }}
        />
      )}
    </div>
  );
};

export default StudentList;