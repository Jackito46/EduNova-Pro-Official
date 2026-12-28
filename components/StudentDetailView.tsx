import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  User, Mail, Phone, MapPin, Calendar, Hash, 
  ShieldCheck, ArrowLeft, ArrowRight, X, Loader2,
  FileText, CreditCard, GraduationCap, AlertCircle,
  History, Ban, CheckCircle2, ChevronLeft, ChevronRight,
  Printer, Download, Trash2, Edit2, Info, RefreshCw, Rocket, Copy, MessageCircle,
  FileCheck2, Clock, XCircle, Smartphone, Wallet, Eye, EyeOff, KeyRound, Sparkles,
  TrendingUp, Receipt, PlusCircle, Check, Building2
} from 'lucide-react';
import { supabase, supabaseUrl, supabaseAnonKey, withTimeout, isNetworkOrTimeoutError } from '../supabase';
import { loadEncryptedRefCache } from '../services/offlineEncryptedStore';
import { createClient } from '@supabase/supabase-js';

const secondarySupabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'student-access-creation-key',
  }
});
import { UserProfile, UserRole, DocumentStatus } from '../types';
import { formatStudentName, parseLocalDate, formatLocalDate, formatLocalDateTime } from '../utils/formatters';
import { normalizeIdentifier, displayIdentifier } from '../utils/authHelpers';
import { toast } from 'sonner';
import Modal from './Modal';
import { AuditLogger } from '../utils/auditLogger';
import { ConnectionRetryFallback as RetryableError } from './ConnectionRetryFallback';
import { getStudentAgeStatus } from '../utils/academicPath';
import { useSchool } from '../contexts/SchoolContext';
import StudentDocumentStatusModal from './StudentDocumentStatusModal';
import StudentSolvencySummary, { SolvencyData } from './StudentSolvencySummary';
import { isWalletPaymentActive, isMonCashPaymentActive } from '../lib/paymentMethods';
import { isReenrollmentPayment, hasEarlierEnrollmentForYear } from '../utils/enrollmentFeeCalculator';
import { 
  getDocumentDefinitionsForSchoolType, 
  normalizeStudentDocuments,
  calculateDocumentsCompleteness 
} from '../utils/documentRequirements';
import { isPaymentCompleted, isWalletDeposit } from '../src/utils/payment';
import { computeCertifiedStudentArrears, SessionArrearsDetail } from '../utils/studentDebtAudit';
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';
import { StudentDossierSkeleton } from './SkeletonLoader';
import { emitFinanceDataUpdated } from '../utils/academicYearScope';
import { shouldIncludeUntaggedCampusRows, isValidCampusUuid } from '../utils/campusScope';

const StudentDetailView: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    terminology,
    school,
    activeAcademicYear,
    campuses,
    currentCampusId,
    canAccessAllCampuses,
    isModuleEnabled
  } = useSchool();
  const hasMultiCampus = Boolean(school?.has_multi_campus && Array.isArray(campuses) && campuses.length > 1);
  const isLockedToCampus = Boolean(user.campus_id && !canAccessAllCampuses);
  const isDisciplineEnabled = isModuleEnabled('discipline');
  const canManageDiscipline = [
    UserRole.SUPER_ADMIN,
    UserRole.SCHOOL_ADMIN,
    UserRole.DIRECTOR,
    UserRole.SUPERVISOR,
    UserRole.SECRETARY
  ].includes(user.role) || Boolean(user.is_super_admin);
  const canTransferCampaignSurplus = [
    UserRole.SUPER_ADMIN,
    UserRole.SCHOOL_ADMIN,
    UserRole.DIRECTOR,
    UserRole.ACCOUNTANT
  ].includes(user.role) || Boolean(user.is_super_admin);
  const [surplusTransferTarget, setSurplusTransferTarget] = useState<{
    campaign: any;
    surplus: number;
    requiredAmount: number;
    totalPaid: number;
    sourcePayment: any;
    isExactMatch: boolean;
  } | null>(null);
  const [isTransferringSurplus, setIsTransferringSurplus] = useState(false);
  const [surplusCancelTarget, setSurplusCancelTarget] = useState<{
    campaign: any;
    surplus: number;
    requiredAmount: number;
    totalPaid: number;
    sourcePayment: any;
    isExactMatch: boolean;
  } | null>(null);
  const [cancelSurplusReason, setCancelSurplusReason] = useState('');
  const [isCancellingSurplus, setIsCancellingSurplus] = useState(false);
  const [relinkingPaymentId, setRelinkingPaymentId] = useState<string | null>(null);
  
  const [student, setStudent] = useState<any | null>(null);
  const [studentDebt, setStudentDebt] = useState<number>(0);
  const [arrearsSessions, setArrearsSessions] = useState<SessionArrearsDetail[]>([]);
  const [solvencyInfo, setSolvencyInfo] = useState<SolvencyData | null>(null);
  const [enrollments, setEnrollments] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [disciplinaryRecords, setDisciplinaryRecords] = useState<any[]>([]);
  const [adHocCampaigns, setAdHocCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Navigation states
  const [allStudentIds, setAllStudentIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  
  // Action states
  const [isClosingDossier, setIsClosingDossier] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [grandLivreFilter, setGrandLivreFilter] = useState<'all' | 'fees' | 'wallet'>('all');
  const [grandLivrePage, setGrandLivrePage] = useState<number>(1);
  const [grandLivrePageSize, setGrandLivrePageSize] = useState<number>(8);

  // Documents status modal state
  const [showDocsModal, setShowDocsModal] = useState(false);
  
  // Access generation states
  const [showAccessModal, setShowAccessModal] = useState(false);
  const [isGeneratingAccess, setIsGeneratingAccess] = useState(false);
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [showAccessPassword, setShowAccessPassword] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const fetchStudentData = useCallback(async (studentId: string) => {
    setLoading(true);
    setError(null);
    try {
      void computeCertifiedStudentArrears({ studentId, schoolId: user.school_id })
        .then((res) => {
          setStudentDebt(res?.totalArrears ?? 0);
          setArrearsSessions(Array.isArray((res as any)?.sessions) ? (res as any).sessions : []);
        })
        .catch(() => {
          // Fallback silencieux si audit lent : l'affichage principal reste intact
        });

      // Chargement parallèle du noyau de la fiche élève avec garde-fou anti-blocage réseau et isolation multi-tenant
      const [
        studentRes,
        { data: enrollData },
        { data: payData, error: payErr },
        { data: supplyData },
        discRes,
        { data: rawCampaignData }
      ] = await withTimeout(
        Promise.all([
          supabase
            .from('students')
            .select('*, class:classes(*)')
            .eq('id', studentId)
            .eq('school_id', user.school_id)
            .maybeSingle()
            .then((r) => r, (err) => ({ data: null, error: err })),
          supabase
            .from('enrollments')
            .select('*, academic_year:academic_years(*), class:classes(*)')
            .eq('student_id', studentId)
            .eq('school_id', user.school_id)
            .order('created_at', { ascending: false }),
          supabase
            .from('payments')
            .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
            .eq('student_id', studentId)
            .eq('school_id', user.school_id)
            .order('created_at', { ascending: false }),
          supabase
            .from('school_supplies')
            .select('*, item:supply_catalog(name)')
            .eq('student_id', studentId)
            .eq('school_id', user.school_id)
            .gt('paid_amount', 0),
          supabase
            .from('disciplinary_records')
            .select('*, academic_year:academic_years(id, label)')
            .eq('student_id', studentId)
            .eq('school_id', user.school_id)
            .order('incident_date', { ascending: false })
            .then(async (res) => {
              if (!res.error) return res;
              return supabase
                .from('disciplinary_records')
                .select('*')
                .eq('student_id', studentId)
                .eq('school_id', user.school_id)
                .order('incident_date', { ascending: false });
            }),
          supabase
            .from('student_ad_hoc_fees')
            .select(`
              id,
              custom_amount,
              adjustment_reason,
              campaign:ad_hoc_campaigns!campaign_id(id, name, amount, currency, status, due_date, type, academic_year_id, academic_year:academic_year_id(label))
            `)
            .eq('student_id', studentId)
            .eq('school_id', user.school_id)
        ]),
        18000,
        'Connexion lente lors de l’ouverture de la fiche.'
      );

      const discData = discRes?.data || [];
      if (discRes?.error) {
        console.warn("Erreur chargement discipline:", discRes.error);
      }

      const studentData: any = studentRes?.data || null;
      if (!studentData && studentRes?.error) {
        throw studentRes.error;
      }

      if (!studentData) {
        throw new Error("Dossier introuvable.");
      }

      // Contrôle strict d'isolement par annexe (multi-campus)
      if (Array.isArray(campuses) && campuses.length > 0 && isLockedToCampus && user.campus_id) {
        const resolvedStudentCampus =
          studentData.campus_id ||
          studentData.class?.campus_id ||
          (enrollData || []).find((e: any) => e?.class?.campus_id)?.class?.campus_id ||
          null;
        const allowedByCampus = resolvedStudentCampus
          ? resolvedStudentCampus === user.campus_id
          : shouldIncludeUntaggedCampusRows(user.campus_id, campuses);
        if (!allowedByCampus) {
          throw new Error("Accès refusé : ce dossier est rattaché à une autre annexe de l'établissement.");
        }
      }

      setStudent(studentData);

      if (payErr) {
        console.error("Erreur chargement des versements:", payErr);
      }

      const rawEnrollments = enrollData || [];
      setEnrollments(rawEnrollments);

      const rawPayments = payData || [];
        
      // 3.5 Fournitures scolaires (déjà préchargées en parallèle)
      const normalizedPayments: any[] = [
        ...rawPayments.map((p: any) => {
          let tLabel = p.nature || p.type || p.fee_type || 'Frais Divers';
          let isReenrollTx = false;
          if (p.campaign?.name) {
            tLabel = `Campagne: ${p.campaign.name}`;
          } else if (p.ad_hoc_campaign_id) {
            tLabel = (p.nature && p.nature.toLowerCase().includes('campagne')) 
              ? p.nature 
              : `Campagne (${p.nature || 'Ad-Hoc'})`;
          } else if (p.fee_type === 'SCOLARITE' || (!p.fee_type && (!p.nature || p.nature === 'SCOLARITE' || p.nature === 'Scolarité'))) {
            tLabel = terminology.tuition || 'Scolarité';
          } else if (
            p.fee_type === 'INSCRIPTION' ||
            p.nature === 'INSCRIPTION' ||
            p.nature === "Frais d'inscription" ||
            /r[eé]inscrip/i.test(String(p.nature || p.type || ''))
          ) {
            isReenrollTx = isReenrollmentPayment(
              p,
              hasEarlierEnrollmentForYear(p.student_id || studentId, p.academic_year_id, rawEnrollments)
            );
            tLabel = isReenrollTx ? 'Réinscription' : (terminology.enrollment || 'Inscription');
          }
          const isUSD = p.currency === 'USD';
          const rawAmt = Number(p.amount || 0);
          const htgEq = Number(p.amount_htg_equivalent || 0);
          const pRate = Number(p.exchange_rate_applied || 0) || Number(school?.exchange_rate || 135);
          const finalHTG = htgEq > 0 ? htgEq : (isUSD ? (rawAmt > 2000 ? rawAmt : rawAmt * pRate) : rawAmt);
          const finalUSD = isUSD ? (rawAmt > 2000 ? rawAmt / pRate : rawAmt) : (p.amount_usd_equivalent ? Number(p.amount_usd_equivalent) : 0);

          return {
            id: p.id,
            student_id: p.student_id || studentId,
            date: p.date || p.payment_date || p.created_at,
            created_at: p.created_at || null,
            label: tLabel,
            amount: finalHTG,
            rawAmount: isUSD ? (rawAmt > 2000 ? rawAmt / pRate : rawAmt) : rawAmt,
            amount_htg_equivalent: finalHTG,
            amount_usd_equivalent: finalUSD,
            currency: p.currency || 'HTG',
            exchange_rate_applied: pRate,
            status: p.status || 'VALIDE',
            ad_hoc_campaign_id: p.ad_hoc_campaign_id || (p.campaign?.id) || null,
            campaign_id: p.campaign_id || p.ad_hoc_campaign_id || (p.campaign?.id) || null,
            campaign: p.campaign,
            receipt_number: p.receipt_number || p.reference_number || null,
            reference_number: p.reference_number || p.receipt_number || null,
            payment_method: p.payment_method || p.method || 'Cash',
            nature: p.nature || tLabel,
            fee_type: p.fee_type || 'AUTRE',
            is_reenrollment: isReenrollTx,
            academic_year_id: p.academic_year_id || null,
            campus_id: p.campus_id || null
          };
        }),
        ...(supplyData || []).map((s: any) => ({
          id: s.id,
          date: s.sale_date || s.created_at,
          label: `Achat Fourniture: ${s.item?.name || s.description || 'Article'}`,
          amount: Number(s.amount_htg_equivalent || s.paid_amount || 0),
          rawAmount: Number(s.paid_amount || 0),
          currency: 'HTG',
          exchange_rate_applied: 0,
          status: 'VALIDE',
          ad_hoc_campaign_id: null,
          campaign_id: null,
          campaign: null,
          receipt_number: s.receipt_number || null,
          reference_number: s.reference_number || null,
          payment_method: s.payment_method || 'Cash',
          nature: 'Fourniture Scolaire',
          fee_type: 'FOURNITURE'
        }))
      ];
      
      normalizedPayments.sort((a, b) => (parseLocalDate(b.created_at || b.date)?.getTime() || 0) - (parseLocalDate(a.created_at || a.date)?.getTime() || 0));
      setPayments(normalizedPayments);

      // Synchronisation non-bloquante des dépôts mobiles Tranzak (MonCash & NatCash) en arrière-plan
      if (typeof navigator === 'undefined' || navigator.onLine) {
        const studentFullName = `${studentData.first_name || ''} ${studentData.last_name || ''}`.trim();
        void (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4500);
          try {
            const token = (await supabase.auth.getSession()).data.session?.access_token;
            const syncRes = await fetch('/api/tranzak/sync-student-payments', {
              method: 'POST',
              signal: controller.signal,
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
              },
              body: JSON.stringify({
                studentId,
                schoolId: user.school_id,
                studentName: studentFullName
              })
            });
            if (!syncRes.ok) return;
            const syncJson = await syncRes.json().catch(() => ({}));
            const remoteTxs = Array.isArray(syncJson?.all_transactions)
              ? syncJson.all_transactions
              : (Array.isArray(syncJson?.transactions) ? syncJson.transactions : []);

            const extraPayments: any[] = [];
            for (const tx of remoteTxs) {
              const txRef = tx.reference || tx.metadata?.order_id || tx.transaction_id;
              const txId = tx.transaction_id || tx.id;
              const exists = normalizedPayments.some((p: any) =>
                p.reference_number === txRef ||
                p.reference_number === txId ||
                p.id === txId ||
                p.id === txRef ||
                p.moncash_order_id === txRef ||
                p.moncash_transaction_id === txId
              );
              if (!exists) {
                const operator = (tx.payment_method || tx.metadata?.operator || 'moncash').toLowerCase().includes('natcash') ? 'NatCash' : 'MonCash';
                extraPayments.push({
                  id: txId || txRef,
                  date: tx.completed_at || tx.created_at || new Date().toISOString(),
                  label: `Recharge Portefeuille ${operator}`,
                  amount: Number(tx.amount || 0),
                  rawAmount: Number(tx.amount || 0),
                  currency: tx.currency || 'HTG',
                  exchange_rate_applied: 0,
                  status: 'VALIDE',
                  ad_hoc_campaign_id: null,
                  campaign_id: null,
                  campaign: null,
                  receipt_number: txRef || (txId || '').slice(-8).toUpperCase(),
                  reference_number: txRef || txId,
                  payment_method: operator,
                  nature: 'Recharge Portefeuille',
                  fee_type: 'CREDIT_PORTEFEUILLE',
                  notes: tx.description || `Dépôt Portefeuille ${operator}`,
                  phone: tx.customer?.phone || null
                });
              }
            }
            if (extraPayments.length > 0) {
              setPayments((prev) => {
                const merged = [...prev, ...extraPayments];
                merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                return merged;
              });
            }
            if (typeof syncJson?.new_balance === 'number' && syncJson.new_balance >= 0) {
              setStudent((prev: any) => prev ? { ...prev, wallet_balance_htg: syncJson.new_balance } : prev);
            }
          } catch {
            // Ignorer silencieusement si Tranzak est lent ou hors-ligne
          } finally {
            clearTimeout(timer);
          }
        })();
      }

      // 4. Disciplinary Records & 5. Ad-Hoc Campaigns (déjà préchargés)
      setDisciplinaryRecords(discData || []);

      try {
        const mappedCampaigns = (rawCampaignData || []).map((fee: any) => {
          if (!fee.campaign) return null;
          return {
            ...fee.campaign,
            custom_amount: fee.custom_amount,
            adjustment_reason: fee.adjustment_reason,
            fee_id: fee.id
          };
        }).filter(Boolean);

        setAdHocCampaigns(mappedCampaigns);
      } catch (err) {
        console.warn("Failed to fetch ad hoc campaigns linking", err);
      }

    } catch (err: any) {
      if (isNetworkOrTimeoutError(err)) {
        console.warn("Détails élève : bascule sur le cache local suite à une lenteur réseau.", err?.message || err);
        try {
          const [stCache, enrCache, payCache] = await Promise.all([
            loadEncryptedRefCache<any[]>(`ref_${user.school_id}_students`, user.id, user.school_id),
            loadEncryptedRefCache<any[]>(`ref_${user.school_id}_enrollments`, user.id, user.school_id),
            loadEncryptedRefCache<any[]>(`ref_${user.school_id}_student_payments_${studentId}`, user.id, user.school_id)
          ]);
          const cachedStudent = (stCache?.data || []).find((s: any) => s.id === studentId);
          if (cachedStudent) {
            setStudent(cachedStudent);
            setEnrollments((enrCache?.data || []).filter((e: any) => e.student_id === studentId));
            setPayments(payCache?.data || []);
            toast.info("Réseau lent : dossier affiché depuis le cache local.");
            return;
          }
        } catch {
          // Ignorer si cache indisponible
        }
        setError("Connexion lente : impossible de charger la fiche élève pour le moment. Veuillez réessayer.");
      } else {
        console.error("Error fetching student details:", err);
        setError(err.message || "Erreur lors du chargement du dossier.");
      }
    } finally {
      setLoading(false);
    }
  }, [user.school_id, user.id, user.campus_id, campuses, isLockedToCampus]);

  const fetchNavigationList = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('students')
        .select('id, campus_id, class:classes(campus_id)')
        .eq('school_id', user.school_id)
        .order('last_name');
      
      if (data) {
        const effectiveNavCampusId = isLockedToCampus && user.campus_id
          ? user.campus_id
          : (hasMultiCampus && currentCampusId && isValidCampusUuid(currentCampusId) ? currentCampusId : null);

        const scopedList = effectiveNavCampusId
          ? data.filter((s: any) => {
              const sCampusId = s?.campus_id || s?.class?.campus_id || null;
              if (sCampusId) return sCampusId === effectiveNavCampusId;
              return shouldIncludeUntaggedCampusRows(effectiveNavCampusId, campuses);
            })
          : data;

        const ids = scopedList.map((s: any) => s.id);
        setAllStudentIds(ids);
        if (id) {
          setCurrentIndex(ids.indexOf(id));
        }
      }
    } catch (err) {
      console.error("Error fetching navigation list:", err);
    }
  }, [user.school_id, user.campus_id, id, isLockedToCampus, hasMultiCampus, currentCampusId, campuses]);

  useEffect(() => {
    if (id) {
      fetchStudentData(id);
    }
    fetchNavigationList();
  }, [id, fetchStudentData, fetchNavigationList]);

  // Real-time synchronization for student details and balances in administrative profile view
  useEffect(() => {
    if (!id || !user?.school_id) return;

    const channelName = `admin_student_detail_${id}`;
    const detailSub = supabase.channel(channelName)
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'payments', 
        filter: `student_id=eq.${id}` 
      }, () => {
        fetchStudentData(id);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'student_ad_hoc_fees', 
        filter: `student_id=eq.${id}` 
      }, () => {
        fetchStudentData(id);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'enrollments',
        filter: `student_id=eq.${id}`
      }, () => {
        fetchStudentData(id);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'students',
        filter: `id=eq.${id}`
      }, () => {
        fetchStudentData(id);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'disciplinary_records',
        filter: `student_id=eq.${id}`
      }, () => {
        fetchStudentData(id);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(detailSub);
    };
  }, [id, user?.school_id, fetchStudentData]);

  // Terminologie dynamique selon le type d'établissement (Classique, Professionnelle, Universitaire)
  const schoolType = school?.school_type;
  const studentLower = terminology.student?.toLowerCase() || 'élève';
  const studentDemonstrative = /^[aeiouyéèêëàâîïôûù]/i.test(studentLower) ? `cet ${studentLower}` : `ce ${studentLower}`;
  const disciplineTitle =
    schoolType === 'UNIVERSITY'
      ? 'Discipline & Déontologie'
      : schoolType === 'PROFESSIONAL'
        ? 'Discipline & Climat Académique'
        : 'Discipline';

  const studentCampusId = useMemo(() => {
    if (!student) return null;
    return (
      student.campus_id ||
      student.class?.campus_id ||
      enrollments.find((e: any) => e?.class?.campus_id)?.class?.campus_id ||
      null
    );
  }, [student, enrollments]);

  const studentCampusName = useMemo(() => {
    if (!studentCampusId || !Array.isArray(campuses)) return null;
    return campuses.find((c) => c.id === studentCampusId)?.name || null;
  }, [studentCampusId, campuses]);

  const enrollmentYearLabels = useMemo(() => {
    const map = new Map<string, string>();
    enrollments.forEach((e: any) => {
      if (e?.academic_year_id && e?.academic_year?.label) {
        map.set(e.academic_year_id, e.academic_year.label);
      }
    });
    return map;
  }, [enrollments]);

  const activeDisciplinaryRecords = useMemo(() => {
    return disciplinaryRecords.filter((rec: any) => String(rec?.status || '').toUpperCase() !== 'ANNULÉ');
  }, [disciplinaryRecords]);

  const getIncidentTypeMeta = (rawType?: string | null) => {
    const t = String(rawType || 'AUTRE').toUpperCase();
    switch (t) {
      case 'CONDUITE':
        return { label: 'Conduite', cls: 'bg-purple-50 text-purple-700 border-purple-200/80' };
      case 'RETARD':
        return { label: 'Retard', cls: 'bg-amber-50 text-amber-700 border-amber-200/80' };
      case 'ABSENCE_NON_JUSTIFIEE':
        return { label: 'Absence', cls: 'bg-rose-50 text-rose-700 border-rose-200/80' };
      case 'TRAVAIL_NON_FAIT':
        return { label: 'Travail', cls: 'bg-blue-50 text-blue-700 border-blue-200/80' };
      case 'FRAUDE':
        return { label: 'Fraude', cls: 'bg-red-100 text-red-800 border-red-300/80' };
      case 'VIOLENCE':
        return { label: 'Gravité', cls: 'bg-rose-600 text-white border-rose-600' };
      default:
        return { label: rawType && rawType !== 'AUTRE' ? String(rawType) : 'Autre', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  const getIncidentStatusMeta = (rawStatus?: string | null) => {
    const s = String(rawStatus || 'SIGNALÉ').toUpperCase();
    switch (s) {
      case 'SIGNALÉ':
        return { label: 'Signalé', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
      case 'EN_COURS':
        return { label: 'En cours', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
      case 'CLOS':
        return { label: 'Clos', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'ANNULÉ':
        return { label: 'Annulé', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
      default:
        return { label: rawStatus || 'Signalé', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    }
  };

  const formatSanctionLabel = (rec: any): string | null => {
    const raw = String(rec?.sanction_type || rec?.sanction || '').trim();
    if (!raw || raw.toUpperCase() === 'AUCUNE') return null;
    const prettyMap: Record<string, string> = {
      AVERTISSEMENT: 'Avertissement',
      BLAME: 'Blâme',
      RETENUE: 'Retenue',
      EXCLUSION_TEMPORAIRE: 'Exclusion temporaire',
      EXCLUSION_DEFINITIVE: 'Exclusion définitive'
    };
    const label = prettyMap[raw.toUpperCase()] || raw.replace(/_/g, ' ');
    const days = Number(rec?.sanction_duration || 0);
    return days > 0 ? `${label} (${days} j)` : label;
  };

  const feesLabel =
    schoolType === 'UNIVERSITY'
      ? 'Frais Académiques'
      : schoolType === 'PROFESSIONAL'
        ? 'Frais de Formation'
        : 'Frais Scolaires';
  const getPaymentDisplayLabel = useCallback((p: any): string => {
    if (p.campaign?.name) return `Campagne : ${p.campaign.name}`;
    if (p.ad_hoc_campaign_id) {
      return p.nature && String(p.nature).toLowerCase().includes('campagne')
        ? p.nature
        : `Campagne (${p.nature || 'Ad-Hoc'})`;
    }
    const ft = String(p.fee_type || '').toUpperCase();
    const natRaw = String(p.nature || '').trim();
    const natUp = natRaw.toUpperCase();
    if (
      ft === 'SCOLARITE' ||
      (!ft && (!natRaw || natUp === 'SCOLARITE' || natUp === 'SCOLARITÉ')) ||
      p.label === 'Frais Académiques'
    ) {
      return terminology.tuition || 'Scolarité';
    }
    if (
      ft === 'INSCRIPTION' ||
      natUp === 'INSCRIPTION' ||
      natRaw.toLowerCase() === "frais d'inscription" ||
      /r[eé]inscrip/i.test(natRaw) ||
      p.label === 'Inscription' ||
      p.label === 'Réinscription'
    ) {
      return isReenrollmentPayment(p) ? 'Réinscription' : (terminology.enrollment || 'Inscription');
    }
    return p.label || p.nature || 'Frais Divers';
  }, [terminology.tuition, terminology.enrollment]);

  // Calculs financiers synthétiques pour la mise en avant immédiate (Solde, Paiements, Solvabilité)
  // Les paiements de frais principaux excluent rigoureusement les recharges de portefeuille
  const validFeePayments = useMemo(() => {
    return (payments || []).filter(p => isPaymentCompleted(p) && !isWalletDeposit(p));
  }, [payments]);

  const walletDeposits = useMemo(() => {
    return (payments || []).filter(p => isPaymentCompleted(p) && isWalletDeposit(p));
  }, [payments]);

  // Débits réels du portefeuille : règlements de frais scolaires effectués par le mode Portefeuille
  const walletDebits = useMemo(() => {
    return (payments || []).filter(p => isPaymentCompleted(p) && (
      p.payment_method === 'Portefeuille' || 
      (p.payment_method && String(p.payment_method).toLowerCase().includes('portefeuille')) ||
      (p.method && String(p.method).toLowerCase().includes('portefeuille'))
    ));
  }, [payments]);

  const totalWalletCreditsHTG = useMemo(() => {
    return walletDeposits.reduce((acc: number, p: any) => acc + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
  }, [walletDeposits]);

  const totalWalletDebitsHTG = useMemo(() => {
    return walletDebits.reduce((acc: number, p: any) => acc + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
  }, [walletDebits]);

  // Solde certifié en temps réel : Crédits (Recharges) - Débits (Règlements réglés par portefeuille)
  const certifiedWalletBalanceHTG = useMemo(() => {
    if (walletDeposits.length > 0 || walletDebits.length > 0) {
      return Math.max(0, totalWalletCreditsHTG - totalWalletDebitsHTG);
    }
    return Number(student?.wallet_balance_htg || 0);
  }, [walletDeposits, walletDebits, totalWalletCreditsHTG, totalWalletDebitsHTG, student?.wallet_balance_htg]);

  // Auto-réconciliation du solde persistant si écart détecté avec l'historique comptable
  useEffect(() => {
    if (student?.id && (walletDeposits.length > 0 || walletDebits.length > 0)) {
      if (Number(student.wallet_balance_htg) !== certifiedWalletBalanceHTG) {
        supabase.from('students').update({ wallet_balance_htg: certifiedWalletBalanceHTG }).eq('id', student.id).then();
        setStudent((prev: any) => prev ? { ...prev, wallet_balance_htg: certifiedWalletBalanceHTG } : prev);
      }
    }
  }, [student?.id, certifiedWalletBalanceHTG, walletDeposits.length, walletDebits.length]);

  const totalPaidHTG = useMemo(() => {
    return validFeePayments.reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
  }, [validFeePayments]);

  const lastPayment = useMemo(() => {
    return validFeePayments.length > 0 ? validFeePayments[0] : null;
  }, [validFeePayments]);

  const displayedPayments = useMemo(() => {
    if (grandLivreFilter === 'fees') return validFeePayments;
    if (grandLivreFilter === 'wallet') return walletDeposits;
    return payments;
  }, [grandLivreFilter, validFeePayments, walletDeposits, payments]);

  useEffect(() => {
    setGrandLivrePage(1);
  }, [grandLivreFilter, grandLivrePageSize, id]);

  const totalGrandLivrePages = Math.max(1, Math.ceil(displayedPayments.length / grandLivrePageSize));
  const safeGrandLivrePage = Math.min(grandLivrePage, totalGrandLivrePages);
  const grandLivreStartIdx = (safeGrandLivrePage - 1) * grandLivrePageSize;
  const grandLivreEndIdx = Math.min(grandLivreStartIdx + grandLivrePageSize, displayedPayments.length);
  const paginatedPayments = useMemo(
    () => displayedPayments.slice(grandLivreStartIdx, grandLivreEndIdx),
    [displayedPayments, grandLivreStartIdx, grandLivreEndIdx]
  );

  const unpaidArrearsSession = useMemo(() => {
    return arrearsSessions.find(s => Number(s.remainingDebtHTG || 0) > 0) || null;
  }, [arrearsSessions]);

  const activeOrLatestEnrollment = useMemo(() => {
    if (!enrollments || enrollments.length === 0) return null;
    return (
      enrollments.find((e: any) => e.academic_year?.status === 'ACTIVE' || e.academic_year?.is_active) ||
      enrollments.find((e: any) => e.academic_year?.status !== 'FUTURE') ||
      enrollments[0]
    );
  }, [enrollments]);

  const preferredPaymentYearId = useMemo(() => {
    return (
      unpaidArrearsSession?.academicYearId ||
      activeOrLatestEnrollment?.academic_year_id ||
      activeOrLatestEnrollment?.academic_year?.id ||
      enrollments[0]?.academic_year_id ||
      enrollments[0]?.academic_year?.id ||
      student?.academic_year_id ||
      ''
    );
  }, [unpaidArrearsSession, activeOrLatestEnrollment, enrollments, student?.academic_year_id]);

  const preferredStatementYearId = useMemo(() => {
    return (
      unpaidArrearsSession?.academicYearId ||
      activeOrLatestEnrollment?.academic_year_id ||
      enrollments[0]?.academic_year_id ||
      student?.academic_year_id ||
      ''
    );
  }, [unpaidArrearsSession, activeOrLatestEnrollment, enrollments, student?.academic_year_id]);

  const isDossierSolde = studentDebt <= 0;

  const handleSolvencyLoaded = useCallback((solv: SolvencyData) => {
    setSolvencyInfo(solv);
    if (arrearsSessions.length === 0) {
      setStudentDebt(solv.remainingBalance);
    }
  }, [arrearsSessions.length]);

  const handleNext = () => {
    if (currentIndex < allStudentIds.length - 1) {
      const nextId = allStudentIds[currentIndex + 1];
      navigate(`/eleves/detail/${nextId}`);
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      const prevId = allStudentIds[currentIndex - 1];
      navigate(`/eleves/detail/${prevId}`);
    }
  };

  const handleCloseDossier = async () => {
    if (!student) return;
    setIsClosingDossier(true);
    try {
      const { error: updateError } = await supabase
        .from('students')
        .update({ 
          status: 'Inactif',
          notes: (student.notes || '') + `\n[Dossier Clos le ${new Date().toLocaleDateString()} par ${user.full_name}. Raison: ${closeReason}]`
        })
        .eq('id', student.id);
      
      if (updateError) throw updateError;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'student',
        entity_id: student.id,
        details: { type: 'close_dossier', reason: closeReason }
      });

      toast.success("Dossier clos avec succès.");
      setStudent({ ...student, status: 'Inactif' });
      setShowCloseModal(false);
    } catch (err: any) {
      toast.error("Erreur lors de la fermeture du dossier : " + err.message);
    } finally {
      setIsClosingDossier(false);
    }
  };

  const handleGenerateAccess = async () => {
    if (!student) return;
    const rawIdentifier = (accessEmail || '').trim();
    if (!rawIdentifier) {
      setAccessError("L'identifiant (pseudo) ou l'email est requis.");
      return;
    }

    if (!accessPassword || accessPassword.length < 6) {
      setAccessError("Le mot de passe temporaire doit comporter au moins 6 caractères.");
      return;
    }

    const isEmail = rawIdentifier.includes('@');
    if (!isEmail) {
      const cleanPseudo = rawIdentifier.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (cleanPseudo.length < 2) {
        setAccessError("Le pseudo doit contenir au moins 2 caractères valides (lettres, chiffres, tirets, points).");
        return;
      }
    }

    const normalizedEmail = normalizeIdentifier(rawIdentifier);
    const friendlyIdentifier = displayIdentifier(normalizedEmail);

    setIsGeneratingAccess(true);
    setAccessError(null);

    try {
      const { data, error } = await secondarySupabase.auth.signUp({
        email: normalizedEmail,
        password: accessPassword,
        options: {
          data: {
            full_name: formatStudentName(student.last_name, student.first_name).fullName,
            role: UserRole.STUDENT,
            school_id: user.school_id,
            student_id: student.id,
            username: friendlyIdentifier,
          }
        }
      });

      if (error) {
        if (error.message?.includes('already registered') || error.message?.includes('User already registered')) {
          throw new Error(`L'identifiant ou email "${friendlyIdentifier}" est déjà utilisé par un autre compte.`);
        }
        throw error;
      }
      
      const newUserId = data.user?.id;
      if (!newUserId || (data.user?.identities && data.user.identities.length === 0)) {
        throw new Error(`L'identifiant ou email "${friendlyIdentifier}" est déjà utilisé par un autre compte.`);
      }

      // Link student_id and force password reset on the profile
      await supabase
        .from('profiles')
        .update({ 
          force_password_change: true,
          role: UserRole.STUDENT,
          school_id: user.school_id
        })
        .eq('id', newUserId);
        
      // Ensure student object holds the normalized access email
      await supabase
        .from('students')
        .update({ parent_email: normalizedEmail })
        .eq('id', student.id)
        .eq('school_id', user.school_id);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'user',
        entity_id: student.id,
        details: {
          student_id: student.id,
          identifier: rawIdentifier,
          normalized_email: normalizedEmail,
          role: UserRole.STUDENT
        }
      });

      toast.success(`Accès Web généré avec succès pour ${friendlyIdentifier} !`);
      
      // Update local state if needed
      setStudent({ ...student, parent_email: normalizedEmail });
      
      setShowAccessModal(false);
    } catch (err: any) {
      setAccessError(err.message || "Erreur lors de la création du compte.");
    } finally {
      setIsGeneratingAccess(false);
    }
  };

  if (loading) {
    return (
      <StudentDossierSkeleton
        title={`Ouverture de la fiche ${terminology.student.toLowerCase()}...`}
        onRetry={() => id && fetchStudentData(id)}
      />
    );
  }

  if (error || !student) {
    return (
      <div className="max-w-4xl mx-auto p-6 flex flex-col items-center justify-center min-h-[60vh]">
        <RetryableError 
          message={error || "Dossier introuvable"} 
          onRetry={() => id && fetchStudentData(id)} 
        />
        <button 
          onClick={() => navigate('/eleves')} 
          className="mt-6 text-sm font-bold text-slate-400 hover:text-indigo-600 transition-colors uppercase tracking-widest"
        >
          Retour au Registre
        </button>
      </div>
    );
  }

  const fullName = formatStudentName(student.last_name, student.first_name).fullName;

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-500 pb-24 px-4 sm:px-6 lg:px-8">
      {/* Header & Navigation */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden flex flex-col">
        {/* Row 1: Identity & Nav-Pagination */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 sm:p-6">
          <div className="flex items-center gap-3 sm:gap-4 w-full md:w-auto">
            <button 
              onClick={() => navigate('/eleves')} 
              className="p-2 -ml-2 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-all flex items-center gap-2 shrink-0" 
              title="Retour au Registre"
            >
              <ArrowLeft size={22} />
              <span className="hidden sm:inline text-xs font-bold uppercase tracking-widest text-gray-500">Retour</span>
            </button>
            <div className={`w-11 h-11 sm:w-14 sm:h-14 shrink-0 rounded-2xl flex items-center justify-center font-bold text-base sm:text-xl shadow-xs ${student.gender === 'Masculin' ? 'bg-blue-600 text-white' : 'bg-rose-600 text-white'}`}>
              {student.last_name.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h2 className="text-lg sm:text-2xl font-bold text-gray-900 truncate leading-tight">{fullName}</h2>
                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest border shrink-0 ${
                  student.status === 'Actif' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 
                  student.status === 'Reliquat' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                  'bg-rose-50 text-rose-700 border-rose-200'
                }`}>
                  {student.status}
                </span>
              </div>
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap text-slate-500 text-xs font-semibold">
                  <span className="text-[10px] sm:text-xs font-black uppercase text-slate-400 tracking-wider">ID {terminology.student} :</span>
                  <div className="flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-lg px-2 py-0.5 max-w-full overflow-hidden">
                    <span className="font-mono text-slate-800 font-bold select-all truncate text-[10px] sm:text-xs tracking-tight" title={student.id}>
                      {student.id}
                    </span>
                    <button 
                      type="button" 
                      onClick={() => {
                        navigator.clipboard.writeText(student.id);
                        toast.success("ID copié !");
                      }}
                      className="text-slate-400 hover:text-indigo-600 p-0.5 rounded transition-colors cursor-pointer shrink-0"
                      title="Copier l'ID"
                    >
                      <Copy size={11} />
                    </button>
                  </div>
                </div>
                <div className="flex items-center flex-wrap gap-2 text-slate-500 text-xs font-semibold">
                  <span className="text-[10px] sm:text-xs font-black uppercase text-slate-400 tracking-wider">{terminology.class} :</span>
                  <span className="text-indigo-600 font-black uppercase tracking-wider bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-lg text-[10px] sm:text-xs">
                    {student.class?.name || 'Non assignée'}
                  </span>
                  {hasMultiCampus && studentCampusName && (
                    <span className="inline-flex items-center gap-1 text-slate-700 font-bold bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-lg text-[10px] sm:text-xs">
                      <Building2 size={11} className="text-indigo-500 shrink-0" />
                      <span className="truncate max-w-[160px] sm:max-w-[220px]">{studentCampusName}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Record Navigation (1/53) */}
          <div className="flex items-center justify-between w-full md:w-auto bg-slate-100/70 p-1 rounded-xl border border-slate-200 shrink-0 self-stretch md:self-auto">
            <button 
              disabled={currentIndex <= 0} 
              onClick={handlePrev}
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-lg disabled:opacity-30 transition-all cursor-pointer"
              title="Précédent"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="px-4 text-[10px] sm:text-xs font-black uppercase tracking-widest text-slate-600 whitespace-nowrap font-mono">
              {currentIndex + 1} / {allStudentIds.length}
            </span>
            <button 
              disabled={currentIndex >= allStudentIds.length - 1} 
              onClick={handleNext}
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-lg disabled:opacity-30 transition-all cursor-pointer"
              title="Suivant"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* Row 2: Secondary Operational Action Bar */}
        <div className="bg-slate-50/80 py-2 px-3 sm:px-6 border-t border-slate-100 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-2.5 w-full">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-bold shrink-0">
            <ShieldCheck size={15} className="text-indigo-600 shrink-0" />
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">Actions Dossier</span>
          </div>

          {/* Action Buttons with responsive wrapping and proper sizing */}
          <div className="flex items-center gap-2 w-full xl:w-auto flex-wrap justify-start xl:justify-end">
            <button 
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
              title="Imprimer le dossier"
            >
              <Printer size={13} className="text-slate-500 shrink-0" />
              <span>Imprimer</span>
            </button>
            {/* Bouton direct d'accès instantané au Relevé de Compte & Audit Financier */}
            <button 
              type="button"
              onClick={() => {
                const targetYear = preferredStatementYearId;
                navigate(`/economat/releves?studentId=${student.id}&tab=generator${targetYear ? `&academicYearId=${targetYear}` : ''}`, {
                  state: {
                    studentId: student.id,
                    academicYearId: targetYear
                  }
                });
              }}
              className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
              title="Ouvrir le Relevé de Compte certifié"
            >
              <FileText size={13} className="text-white shrink-0" />
              <span>Relevé Financier</span>
            </button>
            {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR || user.role === UserRole.SECRETARY) && (
              <>
                <button 
                  type="button"
                  onClick={() => setShowDocsModal(true)}
                  className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
                  title="Changer le statut des pièces"
                >
                  <FileCheck2 size={13} className="text-indigo-600 shrink-0" />
                  <span>Statut Pièces</span>
                </button>
                <button 
                  type="button"
                  onClick={() => navigate(`/eleves/reinscrire/${student.id}`)}
                  className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
                  title="Réinscrire"
                >
                  <RefreshCw size={13} className="text-emerald-600 shrink-0" />
                  <span>Réinscrire</span>
                </button>
                <button 
                  type="button"
                  onClick={() => navigate(`/eleves/modifier/${student.id}`)}
                  className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
                  title="Modifier les informations"
                >
                  <Edit2 size={13} className="text-amber-600 shrink-0" />
                  <span>Modifier</span>
                </button>
              </>
            )}
            {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && (
              <button 
                type="button"
                onClick={() => {
                  const existingContact = student.email || student.parent_email || "";
                  const initialIdentifier = existingContact.endsWith('@edunova.ht')
                    ? displayIdentifier(existingContact)
                    : existingContact;
                  setAccessEmail(initialIdentifier);
                  setAccessPassword(Math.random().toString(36).slice(-8) + "A1!");
                  setShowAccessPassword(false);
                  setAccessError(null);
                  setShowAccessModal(true);
                }}
                className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0" 
                title="Accès Web"
              >
                <User size={13} className="text-indigo-600 shrink-0" />
                <span>Accès Web</span>
              </button>
            )}
            {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && student.status !== 'Inactif' && (
              <button 
                type="button"
                onClick={() => setShowCloseModal(true)}
                className="px-3 py-1.5 sm:px-3 sm:py-1.5 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-xl transition-all flex items-center gap-1.5 h-8 cursor-pointer shadow-xs font-bold text-[11px] sm:text-xs active:scale-[0.98] shrink-0"
                title="Clore le dossier"
              >
                <Ban size={13} className="text-rose-600 shrink-0" />
                <span>Fermer Dossier</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 💳 TABLEAU DE BORD FINANCIER EXÉCUTIF : SOLDE CRITIQUE & DERNIERS VERSEMENTS */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center border border-indigo-400/30 shrink-0">
              <CreditCard size={17} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-slate-100">
                  Situation Financière & Solvabilité
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest ${
                  isDossierSolde 
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' 
                    : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                }`}>
                  {isDossierSolde ? 'Soldé / En Règle' : 'Arriérés Détectés'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">
                Scolarité, frais d'admission, frais divers et campagnes parascolaires
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => document.getElementById('grand-livre-paiements')?.scrollIntoView({ behavior: 'smooth' })}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
              title={`Consulter le grand livre (${validFeePayments.length} ${feesLabel.toLowerCase()}${walletDeposits.length > 0 ? ` + ${walletDeposits.length} dépôt(s) portefeuille` : ''})`}
            >
              <Receipt size={14} />
              <span>Grand Livre ({payments.length} flux)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targetYear = preferredPaymentYearId;
                navigate(`/economat/frais?studentId=${student.id}&studentName=${encodeURIComponent(fullName)}${targetYear ? `&academicYearId=${targetYear}` : ''}`, {
                  state: {
                    studentId: student.id,
                    studentName: fullName,
                    academicYearId: targetYear
                  }
                });
              }}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
              title={
                unpaidArrearsSession
                  ? `Régler l'arriéré de la session ${unpaidArrearsSession.academicYearLabel} (${unpaidArrearsSession.remainingDebtHTG.toLocaleString()} HTG)`
                  : `Enregistrer un nouveau paiement pour cet(te) ${terminology.student?.toLowerCase() || 'élève'}`
              }
            >
              <PlusCircle size={14} />
              <span>{unpaidArrearsSession ? `Régler ${unpaidArrearsSession.academicYearLabel}` : 'Nouveau Règlement'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targetYear = preferredStatementYearId;
                navigate(`/economat/releves?studentId=${student.id}&tab=generator${targetYear ? `&academicYearId=${targetYear}` : ''}`);
              }}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <FileText size={14} />
              <span>Relevé Officiel</span>
            </button>
          </div>
        </div>

        {/* 4 KPIs Financiers Majeurs */}
        <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-slate-50/60">
          {/* KPI 1 : Solde Restant Dû */}
          <div className={`p-4 rounded-xl border transition-all ${
            isDossierSolde 
              ? 'bg-emerald-50/70 border-emerald-200' 
              : 'bg-rose-50/70 border-rose-200'
          }`}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">Solde Restant Dû</span>
              {isDossierSolde ? (
                <CheckCircle2 size={16} className="text-emerald-600" />
              ) : (
                <AlertCircle size={16} className="text-rose-600" />
              )}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className={`text-2xl font-black font-mono tracking-tight ${
                isDossierSolde ? 'text-emerald-700' : 'text-rose-700'
              }`}>
                {studentDebt.toLocaleString()}
              </span>
              <span className={`text-xs font-bold ${isDossierSolde ? 'text-emerald-600' : 'text-rose-600'}`}>HTG</span>
            </div>
            <div className="mt-2 text-[10px] font-bold flex items-center justify-between">
              <span className={isDossierSolde ? 'text-emerald-700' : 'text-rose-700'}>
                {isDossierSolde ? '✅ Compte 100% Soldé' : '⚠️ Reliquat à régulariser'}
              </span>
              {solvencyInfo && (
                <span className="text-[9px] text-slate-500 font-normal">
                  {isDossierSolde 
                    ? `0 arriéré • ${solvencyInfo.academicYearLabel}` 
                    : `${Math.min(99.9, solvencyInfo.coveragePercentage)}% réglé (${solvencyInfo.academicYearLabel})`}
                </span>
              )}
            </div>
          </div>

          {/* KPI 2 : Dernier Paiement Enregistré */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">Dernier Règlement</span>
              <Receipt size={16} className="text-indigo-600" />
            </div>
            {lastPayment ? (
              <>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                    +{lastPayment.amount.toLocaleString()}
                  </span>
                  <span className="text-xs font-bold text-slate-600">HTG</span>
                  {lastPayment.currency === 'USD' && (
                    <span className="text-[10px] font-mono text-amber-800 font-bold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 ml-1">
                      ${lastPayment.rawAmount} USD
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] font-bold text-slate-600">
                  <span className="font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 truncate max-w-[125px]" title={lastPayment.receipt_number || 'Reçu'}>
                    {lastPayment.receipt_number || 'Reçu scellé'}
                  </span>
                  <span className="text-slate-400">
                    {formatLocalDate(lastPayment.date)} • {lastPayment.payment_method}
                  </span>
                </div>
              </>
            ) : (
              <div className="py-2 text-xs text-slate-400 italic">Aucun versement enregistré</div>
            )}
          </div>

          {/* KPI 3 : Total Encaissé (Toutes Sessions) */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">Total Versé (Cumulé)</span>
              <TrendingUp size={16} className="text-emerald-600" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black font-mono text-emerald-700 tracking-tight">
                {totalPaidHTG.toLocaleString()}
              </span>
              <span className="text-xs font-bold text-emerald-600">HTG</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] font-bold text-slate-500">
              <span title={walletDeposits.length > 0 ? `${validFeePayments.length} ${feesLabel.toLowerCase()} + ${walletDeposits.length} dépôt(s) portefeuille = ${payments.length} flux au Grand Livre` : `${validFeePayments.length} reçu(s) de ${feesLabel.toLowerCase()}`}>
                {validFeePayments.length} frais{walletDeposits.length > 0 ? ` • +${walletDeposits.length} portefeuille` : ''}
              </span>
              <span className="text-emerald-700 font-mono">Toutes sessions</span>
            </div>
          </div>

          {/* KPI 4 : Portefeuille Électronique */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">Portefeuille {terminology.student}</span>
              <Wallet size={16} className="text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-xl font-black font-mono text-slate-900 tracking-tight">
                  {certifiedWalletBalanceHTG.toLocaleString()}
                </span>
                <span className="text-[10px] font-bold text-slate-500 ml-1">HTG</span>
              </div>
              <div className="text-right">
                <span className="text-base font-bold font-mono text-indigo-700">
                  ${student.wallet_balance_usd || 0}
                </span>
                <span className="text-[10px] font-bold text-indigo-500 ml-1">USD</span>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] font-bold text-slate-500">
              <span className="text-emerald-700 flex items-center gap-1">
                <ShieldCheck size={11} className="text-emerald-600" />
                Solde vérifié
              </span>
              <span className="text-slate-400 font-mono">Économat</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Info Panels */}
        <div className="lg:col-span-8 space-y-6">
          {/* Identity & Contact */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center gap-3">
              <User className="text-blue-600" size={20} />
              <h3 className="font-bold text-gray-900 text-sm uppercase tracking-wider">Identité & Coordonnées</h3>
            </div>
            <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center"><Calendar size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Date de Naissance</p>
                    <p className="text-sm font-bold text-gray-900">{student.dob ? formatLocalDate(student.dob, { day: 'numeric', month: 'long', year: 'numeric' }, 'Non renseignée') : 'Non renseignée'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center"><MapPin size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Lieu de Naissance</p>
                    <p className="text-sm font-bold text-gray-900">{student.pob || 'Non renseigné'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center"><Hash size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">NIF / Matricule</p>
                    <p className="text-sm font-bold text-gray-900">{student.nif || 'Non renseigné'}</p>
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center"><MapPin size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Adresse Domicile</p>
                    <p className="text-sm font-bold text-gray-900">{student.address || 'Non renseignée'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center"><ShieldCheck size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Âge Estimé & Statut</p>
                    <div className="flex items-center gap-2">
                       <p className="text-sm font-bold text-gray-900">
                         {(() => {
                           if (!student.dob) return 'N/A';
                           const birthDate = new Date(student.dob);
                           const refDate = new Date(new Date().getFullYear(), 8, 1);
                           let age = refDate.getFullYear() - birthDate.getFullYear();
                           const m = refDate.getMonth() - birthDate.getMonth();
                           if (m < 0 || (m === 0 && refDate.getDate() < birthDate.getDate())) age--;
                           
                           const status = student.class ? getStudentAgeStatus(age, student.class.name, student.class.level) : 'NORMAL';
                           
                           return (
                             <span className="flex items-center gap-2">
                               {age} ans
                               {status === 'LATE' && (
                                 <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-[9px] font-black uppercase tracking-tight">Retardataire</span>
                               )}
                               {status === 'CRITICAL' && (
                                 <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black uppercase tracking-tight">Hors Plage</span>
                               )}
                             </span>
                           );
                         })()}
                       </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center"><ShieldCheck size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Sexe</p>
                    <p className="text-sm font-bold text-gray-900">{student.gender}</p>
                  </div>
                </div>

                {student.phone && (
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center"><Phone size={18} /></div>
                    <div>
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Téléphone Personnel</p>
                      <p className="text-sm font-bold text-gray-900">{student.phone}</p>
                    </div>
                  </div>
                )}
                
                {student.email && (
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center"><Mail size={18} /></div>
                    <div>
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Email Personnel</p>
                      <p className="text-sm font-bold text-gray-900">{student.email}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Parent Info */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center gap-3">
              <ShieldCheck className="text-indigo-600" size={20} />
              <h3 className="font-bold text-gray-900 text-sm uppercase tracking-wider">
                {['LICENCE', 'MASTER', 'DOCTORAT', 'CERTIFICAT', 'DIPLOME'].includes(student.class?.level || '') 
                  ? "Personne de Référence / Contact d'Urgence" 
                  : "Responsable Légal"}
              </h3>
            </div>
            <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center"><User size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      {['LICENCE', 'MASTER', 'DOCTORAT', 'CERTIFICAT', 'DIPLOME'].includes(student.class?.level || '') 
                        ? "Nom de la personne" 
                        : "Nom du Parent / Tuteur"}
                    </p>
                    <p className="text-sm font-bold text-gray-900">{student.parent_name || 'Non renseigné'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center"><Info size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      {['LICENCE', 'MASTER', 'DOCTORAT', 'CERTIFICAT', 'DIPLOME'].includes(student.class?.level || '') 
                        ? `Lien avec l'${terminology.student.toLowerCase()}` 
                        : "Lien de Parenté"}
                    </p>
                    <p className="text-sm font-bold text-gray-900">{student.parent_relation || 'Non renseigné'}</p>
                  </div>
                </div>
              </div>
              <div className="space-y-4">
                <div className="flex items-center justify-between p-2.5 bg-emerald-50/60 rounded-2xl border border-emerald-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-emerald-100 text-emerald-700 rounded-xl flex items-center justify-center shrink-0"><Phone size={18} /></div>
                    <div>
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Téléphone</p>
                      <p className="text-sm font-bold text-gray-900">{student.parent_phone || 'Non renseigné'}</p>
                    </div>
                  </div>
                  {student.parent_phone && (
                    <a
                      href={`https://wa.me/${student.parent_phone.replace(/\D/g, '').length === 8 ? '509' + student.parent_phone.replace(/\D/g, '') : student.parent_phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Bonjour ${student.parent_name || 'Parent'},\nConcernant l'${terminology.student?.toLowerCase() || 'élève'} ${formatStudentName(student.last_name, student.first_name).fullName} (${terminology.class || 'Classe'}: ${student.class?.name || ''}) à ${school?.name || 'EduNova Pro'}...`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm hover:shadow transition-all shrink-0 active:scale-95"
                      title="Envoyer un message WhatsApp direct"
                    >
                      <MessageCircle size={14} /> WhatsApp
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-3 p-2.5">
                  <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center shrink-0"><Mail size={18} /></div>
                  <div>
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Email / Identifiant Web</p>
                    {student.parent_email ? (
                      student.parent_email.endsWith('@edunova.ht') ? (
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="font-mono text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md text-xs font-bold">
                            {displayIdentifier(student.parent_email)}
                          </span>
                          <span className="text-[10px] text-slate-400 font-medium">(Pseudo Web)</span>
                        </div>
                      ) : (
                        <p className="text-sm font-bold text-gray-900">{student.parent_email}</p>
                      )
                    ) : (
                      <p className="text-sm font-bold text-gray-400 italic">Non renseigné</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section: Pièces Justificatives */}
          {(() => {
            const defs = getDocumentDefinitionsForSchoolType(school?.school_type, school?.global_settings);
            const normalizedDocs = normalizeStudentDocuments(student.submitted_documents, school?.school_type, school?.global_settings);
            const completeness = calculateDocumentsCompleteness(normalizedDocs, school?.school_type, school?.global_settings);
            const canEditDocs = [UserRole.SUPER_ADMIN, UserRole.SCHOOL_ADMIN, UserRole.DIRECTOR, UserRole.SECRETARY].includes(user.role);
            const schoolTypeLabel = school?.school_type === 'UNIVERSITY' ? 'Universitaire' : school?.school_type === 'PROFESSIONAL' ? 'Professionnel' : 'Classique';

            return (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-4 sm:px-5 py-3 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
                      <FileCheck2 size={16} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-black text-slate-900 text-xs sm:text-[13px] uppercase tracking-wider truncate">
                        Pièces Justificatives
                      </h3>
                      <p className="text-[10.5px] text-slate-500 font-medium leading-tight">
                        {schoolTypeLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
                      completeness.isComplete ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      completeness.hasRejection ? 'bg-rose-50 text-rose-700 border-rose-200' :
                      'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      {completeness.isComplete ? <CheckCircle2 size={12} className="text-emerald-600" /> :
                       completeness.hasRejection ? <XCircle size={12} className="text-rose-600" /> :
                       <Clock size={12} className="text-amber-600" />}
                      <span>{completeness.validatedCount}/{completeness.total} validée{completeness.validatedCount > 1 ? 's' : ''}</span>
                      {completeness.rejectedCount > 0 && <span>• {completeness.rejectedCount} rejetée{completeness.rejectedCount > 1 ? 's' : ''}</span>}
                    </span>

                    {canEditDocs && (
                      <button
                        type="button"
                        onClick={() => setShowDocsModal(true)}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                        title="Mettre à jour les pièces justificatives"
                      >
                        <Edit2 size={12} />
                        <span>Gérer</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className={`p-4 grid grid-cols-1 sm:grid-cols-2 ${defs.length >= 3 ? 'lg:grid-cols-3' : ''} gap-2.5`}>
                  {defs.map((def) => {
                    const doc = normalizedDocs[def.id] || { name: def.name, status: 'EN_ATTENTE' as DocumentStatus, notes: '', updated_at: undefined, updated_by: undefined };
                    const isValide = doc.status === 'VALIDE';
                    const isRejete = doc.status === 'REJETE';

                    return (
                      <div
                        key={def.id}
                        title={def.description || def.name}
                        onClick={() => {
                          if (canEditDocs) setShowDocsModal(true);
                        }}
                        className={`p-3 rounded-xl border border-l-[3px] transition-all flex flex-col justify-between gap-2 ${
                          canEditDocs ? 'cursor-pointer hover:shadow-xs' : ''
                        } ${
                          isValide ? 'bg-emerald-50/25 border-emerald-200/80 border-l-emerald-500 hover:bg-emerald-50/50' :
                          isRejete ? 'bg-rose-50/25 border-rose-200/80 border-l-rose-500 hover:bg-rose-50/50' :
                          'bg-slate-50/60 border-slate-200/80 border-l-amber-400 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                            {def.name}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 border whitespace-nowrap ${
                            isValide ? 'bg-emerald-100/80 text-emerald-800 border-emerald-200' :
                            isRejete ? 'bg-rose-100/80 text-rose-800 border-rose-200' :
                            'bg-amber-100/80 text-amber-800 border-amber-200'
                          }`}>
                            {isValide ? <CheckCircle2 size={10} /> :
                             isRejete ? <XCircle size={10} /> :
                             <Clock size={10} />}
                            {isValide ? 'Validé' : isRejete ? 'Rejeté' : 'Attente'}
                          </span>
                        </div>

                        {doc.notes && (
                          <div className={`px-2 py-1 rounded-md text-[10.5px] font-medium border truncate ${
                            isRejete ? 'bg-rose-100/60 border-rose-200 text-rose-900' : 'bg-white border-slate-200 text-slate-600'
                          }`} title={doc.notes}>
                            {doc.notes}
                          </div>
                        )}

                        {doc.updated_at && (
                          <div className="text-[10px] text-slate-400 font-medium truncate">
                            {formatLocalDate(doc.updated_at)}{doc.updated_by ? ` • ${doc.updated_by}` : ''}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Academic History */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center gap-3">
              <GraduationCap className="text-amber-600" size={20} />
              <h3 className="font-bold text-gray-900 text-sm uppercase tracking-wider">Parcours Académique</h3>
            </div>
            <ResponsiveTableWrapper minWidth="min-w-[620px]" className="border-0 rounded-none">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50/50 text-[10px] font-black text-gray-400 uppercase tracking-widest border-b border-gray-100">
                    <th className="px-6 py-3 whitespace-nowrap">Session</th>
                    <th className="px-6 py-3 whitespace-nowrap">{terminology.class}</th>
                    <th className="px-6 py-3 whitespace-nowrap">Niveau</th>
                    <th className="px-6 py-3 whitespace-nowrap">Statut Financier</th>
                    <th className="px-6 py-3 whitespace-nowrap">Date d'Inscription</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {enrollments.map((env) => (
                    <tr key={env.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={`px-2 py-1 rounded-lg text-[10px] font-bold ${env.academic_year?.is_active ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                          {env.academic_year?.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm font-bold text-gray-900 whitespace-nowrap">{env.class?.name}</td>
                      <td className="px-6 py-4 text-xs font-medium text-gray-500 whitespace-nowrap">{env.class?.level}</td>
                      <td className="px-6 py-4">
                        {(env.tuition_discount > 0 || env.tuition_addition > 0) ? (
                          <div className="flex flex-col gap-1">
                            {env.tuition_discount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full whitespace-nowrap w-fit">
                                Réduction: -{env.tuition_discount.toLocaleString()} G
                              </span>
                            )}
                            {env.tuition_addition > 0 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full whitespace-nowrap w-fit">
                                Majoration: +{env.tuition_addition.toLocaleString()} G
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400 italic">Standard</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-xs text-gray-400 whitespace-nowrap">{formatLocalDate(env.created_at)}</td>
                    </tr>
                  ))}
                  {enrollments.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-gray-400 text-xs italic">Aucun historique d'inscription trouvé</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </ResponsiveTableWrapper>
          </div>
          {/* Ad-Hoc Campaigns / Campagnes & Événements (Format compact moderne sans défilement horizontal) */}
          {adHocCampaigns.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                    <Rocket size={16} />
                  </div>
                  <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider truncate">
                    Campagnes & Événements
                  </h3>
                </div>
                <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 font-mono whitespace-nowrap shrink-0">
                  {adHocCampaigns.length} campagne{adHocCampaigns.length > 1 ? 's' : ''}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {adHocCampaigns.map((camp, idx) => {
                  const campPayments = payments.filter((p: any) => {
                    if (!isPaymentCompleted(p) || isWalletDeposit(p)) return false;
                    if (p.ad_hoc_campaign_id && (p.ad_hoc_campaign_id === camp.id || p.ad_hoc_campaign_id === camp.fee_id)) return true;
                    if (p.campaign_id && (p.campaign_id === camp.id || p.campaign_id === camp.fee_id)) return true;
                    if (p.campaign?.id === camp.id) return true;
                    const pLabel = (p.label || p.nature || p.type || p.description || '').toLowerCase();
                    const cName = (camp.name || '').toLowerCase();
                    return cName && (pLabel.includes(cName) || (cName.includes('assurance') && pLabel.includes('assurance')));
                  });
                  const totalPaidForCamp = campPayments.reduce((sum: number, p: any) => sum + Number(p.amount), 0);
                  const requiredCampAmount = camp.custom_amount !== null && camp.custom_amount !== undefined ? Number(camp.custom_amount) : Number(camp.amount);
                  const rawCampBalance = requiredCampAmount - totalPaidForCamp;
                  const campBalance = Math.max(rawCampBalance, 0);
                  const campSurplus = rawCampBalance < -0.01 ? Math.abs(rawCampBalance) : 0;
                  const isCampSolde = campBalance === 0;

                  const sortedByNewest = [...campPayments].sort(
                    (a: any, b: any) => (parseLocalDate(b.created_at || b.date)?.getTime() || 0) - (parseLocalDate(a.created_at || a.date)?.getTime() || 0)
                  );
                  const exactMatchPayment = sortedByNewest.find(
                    (p: any) => Math.abs(Number(p.amount || 0) - campSurplus) <= 0.01
                  );
                  const sourcePayment = exactMatchPayment || sortedByNewest.find((p: any) => Number(p.amount || 0) >= campSurplus) || sortedByNewest[0];
                  const isExactMatch = Boolean(sourcePayment && Math.abs(Number(sourcePayment.amount || 0) - campSurplus) <= 0.01);

                  return (
                    <div key={camp.id || idx} className="p-4 hover:bg-slate-50/50 transition-colors space-y-2.5">
                      {/* Ligne 1 : Titre, métadonnées & statut */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-bold text-slate-900 text-sm tracking-tight">{camp.name}</span>
                          {camp.type && (
                            <span className="text-[9.5px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 uppercase tracking-wide px-1.5 py-0.5 rounded whitespace-nowrap">
                              {camp.type}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-100 whitespace-nowrap">
                            {camp.academic_year?.label || 'Session Active'}
                          </span>
                          {camp.due_date && (
                            <span className="text-[11px] font-medium text-slate-500 inline-flex items-center gap-1 whitespace-nowrap">
                              <Calendar size={11} className="text-slate-400 shrink-0" />
                              Éch. {formatLocalDate(camp.due_date)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider border whitespace-nowrap ${
                            camp.status === 'COMPLETED' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                            camp.status === 'PROGRESS' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                            'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {camp.status === 'PROGRESS' ? 'En Cours' : camp.status === 'COMPLETED' ? 'Clôturée' : 'Brouillon'}
                          </span>

                          {campSurplus > 0 ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                              Surplus +{Math.round(campSurplus).toLocaleString('fr-FR')} {camp.currency}
                            </span>
                          ) : isCampSolde ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                              <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                              Soldé
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full font-mono whitespace-nowrap">
                              {campBalance.toLocaleString()} {camp.currency} dû
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Ligne 2 : Résumé chiffré compact + actions surplus éventuelles */}
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 border border-slate-200/70 rounded-xl px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Barème</span>
                            <span className="font-mono font-black text-slate-800">
                              {requiredCampAmount.toLocaleString()} {camp.currency}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Réglé</span>
                            <span className="font-mono font-black text-emerald-700">
                              {totalPaidForCamp > 0 ? `+${totalPaidForCamp.toLocaleString()} ${camp.currency}` : `0 ${camp.currency}`}
                            </span>
                            {campPayments.length > 0 && (
                              <span className="text-[10px] text-slate-400 font-medium">
                                ({campPayments.length} vers.)
                              </span>
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Solde</span>
                            <span className={`font-mono font-black ${isCampSolde ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {campBalance.toLocaleString()} {camp.currency}
                            </span>
                          </span>
                        </div>

                        {campSurplus > 0 && canTransferCampaignSurplus && sourcePayment && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSurplusTransferTarget({
                                campaign: camp,
                                surplus: campSurplus,
                                requiredAmount: requiredCampAmount,
                                totalPaid: totalPaidForCamp,
                                sourcePayment,
                                isExactMatch
                              })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                              title={`Convertir ce surplus en crédit portefeuille pour l'${studentLower}`}
                            >
                              <Wallet size={11} />
                              <span>Transférer au portefeuille</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCancelSurplusReason(`Remboursement / annulation du trop-perçu sur ${camp.name}`);
                                setSurplusCancelTarget({
                                  campaign: camp,
                                  surplus: campSurplus,
                                  requiredAmount: requiredCampAmount,
                                  totalPaid: totalPaidForCamp,
                                  sourcePayment,
                                  isExactMatch
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[10.5px] font-bold transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                              title="Annuler ce surplus avec motif (sans supprimer la trace d'audit)"
                            >
                              <Ban size={11} />
                              <span>Annuler</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Ligne 3 : Reçus scellés en puces horizontales compactes */}
                      {campPayments.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {campPayments.map((p: any, pIdx: number) => {
                            const pDate = p.date ? formatLocalDate(p.date, undefined, 'Scellé') : 'Scellé';
                            const missingCampaignLink = Boolean(camp.id && p.ad_hoc_campaign_id !== camp.id);
                            const wrongYearLink = Boolean(camp.academic_year_id && p.academic_year_id !== camp.academic_year_id);
                            const isMislinked = missingCampaignLink || wrongYearLink;
                            return (
                              <div
                                key={p.id || pIdx}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-medium transition-colors border whitespace-nowrap ${
                                  isMislinked
                                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                                    : 'bg-white hover:bg-indigo-50/60 border-slate-200 text-slate-700'
                                }`}
                                title={
                                  isMislinked
                                    ? `Rattachement incomplet : ${wrongYearLink ? 'session différente' : ''}${wrongYearLink && missingCampaignLink ? ' • ' : ''}${missingCampaignLink ? 'ID campagne manquant' : ''}`
                                    : `${pDate} • ${p.payment_method || 'Cash'}`
                                }
                              >
                                <span className="font-mono font-bold text-indigo-700">
                                  {p.receipt_number || p.reference_number || `Reçu #${p.id.slice(0, 8)}`}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="text-slate-500">{pDate}</span>
                                <span className="text-slate-300">•</span>
                                <span className="text-slate-500 font-semibold">{p.payment_method || 'Cash'}</span>
                                <span className="text-slate-300">•</span>
                                <span className="font-bold font-mono text-emerald-700">
                                  +{Number(p.amount).toLocaleString()} {p.currency || 'HTG'}
                                </span>
                                {isMislinked && (
                                  <>
                                    <span className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[8.5px] font-black uppercase tracking-tight">
                                      {wrongYearLink ? 'Hors session' : 'Non lié'}
                                    </span>
                                    {canTransferCampaignSurplus && p.id && (
                                      <button
                                        type="button"
                                        disabled={relinkingPaymentId === p.id}
                                        onClick={async () => {
                                          if (!user?.school_id) return;
                                          setRelinkingPaymentId(p.id);
                                          try {
                                            const updatePayload: Record<string, any> = {};
                                            if (camp.id) updatePayload.ad_hoc_campaign_id = camp.id;
                                            if (camp.academic_year_id) updatePayload.academic_year_id = camp.academic_year_id;
                                            const { error: relErr } = await supabase
                                              .from('payments')
                                              .update(updatePayload)
                                              .eq('id', p.id)
                                              .eq('school_id', user.school_id);
                                            if (relErr) throw relErr;
                                            AuditLogger.log({
                                              school_id: user.school_id,
                                              user_id: user.id,
                                              action: 'UPDATE',
                                              entity_type: 'payment',
                                              entity_id: p.id,
                                              details: {
                                                type: 'relink_campaign_payment',
                                                student_id: student?.id,
                                                campaign_id: camp.id,
                                                campaign_name: camp.name,
                                                previous_academic_year_id: p.academic_year_id || null,
                                                new_academic_year_id: camp.academic_year_id || null,
                                                previous_ad_hoc_campaign_id: p.ad_hoc_campaign_id || null
                                              }
                                            });
                                            emitFinanceDataUpdated(user.school_id);
                                            toast.success(`Reçu rattaché à ${camp.name}${camp.academic_year?.label ? ` (${camp.academic_year.label})` : ''}.`);
                                            if (id) await fetchStudentData(id);
                                          } catch (e: any) {
                                            console.error('Erreur rattachement reçu campagne:', e);
                                            toast.error(e?.message || 'Impossible de rattacher ce reçu.');
                                          } finally {
                                            setRelinkingPaymentId(null);
                                          }
                                        }}
                                        className="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[8.5px] font-bold cursor-pointer transition-colors"
                                      >
                                        {relinkingPaymentId === p.id ? '...' : 'Rattacher'}
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400 italic">Aucun versement enregistré pour cette campagne.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 💳 MODULE DE TRAÇABILITÉ DES DÉPÔTS PORTEFEUILLE */}
          {walletDeposits.length > 0 && (
            <div className="bg-gradient-to-br from-blue-50/70 via-white to-blue-50/40 rounded-2xl p-4 sm:p-5 shadow-sm border border-blue-200/90 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                    <Wallet size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-black text-xs sm:text-sm uppercase tracking-wider text-slate-900">
                        Portefeuille {terminology.student}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap">
                        {walletDeposits.length} dépôt{walletDeposits.length > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-blue-200 shadow-2xs self-start sm:self-auto whitespace-nowrap shrink-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 whitespace-nowrap">Solde dispo :</span>
                  <span className="font-mono text-sm sm:text-base font-black text-blue-700 whitespace-nowrap tabular-nums">
                    {certifiedWalletBalanceHTG.toLocaleString()}&nbsp;HTG
                  </span>
                </div>
              </div>

              {/* Cartes compactes sur mobile */}
              <div className="md:hidden space-y-2">
                {walletDeposits.map((tx: any, idx: number) => {
                  const fullRef = String(tx.receipt_number || tx.reference_number || tx.id || '—');
                  const shortRef = fullRef.length > 18 ? `#${fullRef.slice(0, 8)}` : fullRef;
                  const displayDate = tx.created_at
                    ? formatLocalDateTime(tx.created_at, '—')
                    : tx.date
                      ? formatLocalDateTime(tx.date, '—')
                      : '—';
                  return (
                    <div key={tx.id || idx} className="bg-white rounded-xl border border-blue-100 p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[10.5px] font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200" title={fullRef}>
                            {shortRef}
                          </span>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200">
                            {tx.payment_method || 'Cash'}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-slate-500 font-medium">{displayDate}</p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <p className="font-mono text-xs font-black text-blue-700 whitespace-nowrap">
                          +{Number(tx.amount || 0).toLocaleString()}&nbsp;HTG
                        </p>
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 whitespace-nowrap">
                          <ShieldCheck size={10} /> Disponible
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tableau adaptatif sur tablette et desktop */}
              <ResponsiveTableWrapper minWidth="min-w-[540px]" className="hidden md:block border-blue-200/80">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-blue-50/70 border-b border-blue-100 text-[10px] font-black uppercase text-blue-900 tracking-wider">
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Référence</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Canal</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Montant</th>
                      <th className="py-2.5 px-3.5 text-center whitespace-nowrap">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50">
                    {walletDeposits.map((tx: any, idx: number) => {
                      const displayDate = tx.created_at
                        ? formatLocalDateTime(tx.created_at, '—')
                        : tx.date
                          ? formatLocalDateTime(tx.date, '—')
                          : '—';
                      const fullRef = String(tx.receipt_number || tx.reference_number || tx.id || '—');
                      const shortRef = fullRef.length > 20 ? `#${fullRef.slice(0, 8)}…${fullRef.slice(-4)}` : fullRef;

                      return (
                        <tr key={tx.id || idx} className="hover:bg-blue-50/40 transition-colors">
                          <td className="py-2.5 px-3.5 font-semibold text-slate-800 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <Calendar size={13} className="text-blue-500 shrink-0" />
                              <span>{displayDate}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 font-mono text-[11px] font-bold text-blue-800 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                if (fullRef && fullRef !== '—') {
                                  navigator.clipboard.writeText(fullRef).then(() => toast.success('Référence copiée !')).catch(() => {});
                                }
                              }}
                              className="inline-flex items-center gap-1 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded border border-blue-200 transition-colors cursor-pointer"
                              title={`Copier : ${fullRef}`}
                            >
                              <span>{shortRef}</span>
                              <Copy size={10} className="text-blue-500 shrink-0" />
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5 font-medium text-slate-700 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-bold text-[10px] border border-slate-200">
                              <Smartphone size={11} className="text-blue-600 shrink-0" />
                              {tx.payment_method || 'Cash'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-black text-blue-700 whitespace-nowrap tabular-nums">
                            +{Number(tx.amount || 0).toLocaleString()}&nbsp;HTG
                          </td>
                          <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200 whitespace-nowrap">
                              <ShieldCheck size={11} className="text-blue-600 shrink-0" />
                              <span>Disponible</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ResponsiveTableWrapper>

              <p className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5">
                <Info size={12} className="text-blue-500 shrink-0" />
                <span>Réserve mobilisable au guichet.</span>
              </p>
            </div>
          )}

          {/* 📜 GRAND LIVRE & HISTORIQUE DÉTAILLÉ DES RÈGLEMENTS */}
          <div id="grand-livre-paiements" className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center border border-indigo-400/30 shrink-0">
                  <Receipt size={18} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-sm uppercase tracking-wider text-slate-100">
                      Grand Livre & Règlements de l'{terminology.student}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                      {payments.length} flux enregistré(s)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Traçabilité comptable certifiée de chaque encaissement (HTG & Devises)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetYear = preferredPaymentYearId;
                    navigate(`/economat/frais?studentId=${student.id}&studentName=${encodeURIComponent(fullName)}${targetYear ? `&academicYearId=${targetYear}` : ''}`, {
                      state: {
                        studentId: student.id,
                        studentName: fullName,
                        academicYearId: targetYear
                      }
                    });
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                  title={
                    unpaidArrearsSession
                      ? `Régler l'arriéré de la session ${unpaidArrearsSession.academicYearLabel} (${unpaidArrearsSession.remainingDebtHTG.toLocaleString()} HTG)`
                      : 'Encaisser un nouveau versement'
                  }
                >
                  <PlusCircle size={13} />
                  <span>{unpaidArrearsSession ? `Régler ${unpaidArrearsSession.academicYearLabel}` : 'Nouveau Règlement'}</span>
                </button>
              </div>
            </div>

            {/* Filter bar for Grand Livre */}
            <div className="px-5 py-2.5 bg-slate-100/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setGrandLivreFilter('all')}
                  className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    grandLivreFilter === 'all'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 hover:bg-slate-200/80 border border-slate-200'
                  }`}
                >
                  Tous les flux ({payments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGrandLivreFilter('fees')}
                  className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    grandLivreFilter === 'fees'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-white text-emerald-700 hover:bg-emerald-50 border border-emerald-200'
                  }`}
                >
                  {feesLabel} ({validFeePayments.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGrandLivreFilter('wallet')}
                  className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    grandLivreFilter === 'wallet'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-blue-700 hover:bg-blue-50 border border-blue-200'
                  }`}
                >
                  Dépôts Portefeuille ({walletDeposits.length})
                </button>
              </div>

              {walletDeposits.length > 0 && (
                <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full flex items-center gap-1 whitespace-nowrap">
                  <Wallet size={12} />
                  Portefeuille : {certifiedWalletBalanceHTG.toLocaleString()} HTG
                </span>
              )}
            </div>

            {/* Liste responsive : cartes compactes sur mobile, tableau sur tablette/desktop */}
            {displayedPayments.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs italic">
                Aucun flux n'a été trouvé pour le filtre sélectionné.
              </div>
            ) : (
              <>
                {/* Vue mobile (< md) : cartes empilées fluides */}
                <div className="md:hidden divide-y divide-slate-100">
                  {paginatedPayments.map((p: any, idx: number) => {
                    const isWallet = isWalletDeposit(p);
                    const displayDate = p.date ? formatLocalDate(p.date, undefined, 'Date scellée') : 'Date scellée';
                    const isUSD = p.currency === 'USD';
                    const appliedRate = Number(p.exchange_rate_applied || 0);
                    const paymentTitle = getPaymentDisplayLabel(p);

                    return (
                      <div
                        key={p.id || idx}
                        className={`p-3.5 space-y-2 transition-colors ${isWallet ? 'bg-blue-50/25' : 'bg-white'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`font-mono font-bold px-2 py-0.5 rounded text-[10px] border whitespace-nowrap ${isWallet ? 'text-blue-700 bg-blue-50 border-blue-200' : 'text-indigo-700 bg-indigo-50 border-indigo-100'}`}>
                              {p.receipt_number || p.reference_number || `Reçu #${p.id.slice(0, 8)}`}
                            </span>
                            <span className="text-[10.5px] text-slate-400 whitespace-nowrap">{displayDate}</span>
                          </div>
                          {isWallet ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 whitespace-nowrap shrink-0">
                              <Wallet size={10} className="text-blue-600 shrink-0" />
                              Portefeuille
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap shrink-0">
                              <CheckCircle2 size={10} className="text-emerald-600 shrink-0" />
                              {p.status || 'VALIDE'}
                            </span>
                          )}
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className={`font-bold text-xs leading-snug ${isWallet ? 'text-blue-900' : 'text-slate-800'}`}>
                              {isWallet ? `Recharge Portefeuille ${terminology.student}` : paymentTitle}
                            </div>
                            <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                              {isWallet
                                ? `Réserve personnelle • Hors ${feesLabel.toLowerCase()}`
                                : p.fee_type === 'SCOLARITE'
                                  ? terminology.tuition
                                  : p.fee_type === 'INSCRIPTION'
                                    ? (isReenrollmentPayment(p) ? 'Réinscription' : terminology.enrollment)
                                    : p.fee_type}
                            </div>
                          </div>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap shrink-0 ${isWallet ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200/70'}`}>
                            {p.payment_method || 'Cash'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                          <span className="font-mono font-bold text-slate-700 text-[11px] whitespace-nowrap">
                            {isUSD ? `$${p.rawAmount?.toLocaleString()} USD` : `${Number(p.amount || 0).toLocaleString()} HTG`}
                            {isUSD && appliedRate > 0 && (
                              <span className="text-[9.5px] font-normal text-slate-400 ml-1">(@ {appliedRate})</span>
                            )}
                          </span>
                          <span className={`font-mono font-black text-[11px] px-2 py-0.5 rounded border whitespace-nowrap ${isWallet ? 'text-blue-700 bg-blue-50 border-blue-200' : 'text-emerald-700 bg-emerald-50 border-emerald-100'}`}>
                            +{Number(p.amount || 0).toLocaleString()} HTG
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Vue tablette & desktop (>= md) : tableau compact */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/90 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                        <th className="py-2.5 px-3.5 whitespace-nowrap">Réf. / Date</th>
                        <th className="py-2.5 px-3.5 whitespace-nowrap">Rubrique & Nature</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Mode</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Encaissé</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Équivalent</th>
                        <th className="py-2.5 px-3.5 text-center whitespace-nowrap">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedPayments.map((p: any, idx: number) => {
                        const isWallet = isWalletDeposit(p);
                        const displayDate = p.date ? formatLocalDate(p.date, undefined, 'Date scellée') : 'Date scellée';
                        const isUSD = p.currency === 'USD';
                        const appliedRate = Number(p.exchange_rate_applied || 0);
                        const paymentTitle = getPaymentDisplayLabel(p);

                        return (
                          <tr key={p.id || idx} className={`transition-colors ${isWallet ? 'bg-blue-50/25 hover:bg-blue-50/50' : 'hover:bg-slate-50/60'}`}>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <div className="flex flex-col gap-0.5">
                                <span className={`font-mono font-bold px-2 py-0.5 rounded text-[10.5px] w-fit border whitespace-nowrap ${isWallet ? 'text-blue-700 bg-blue-50 border-blue-200' : 'text-indigo-700 bg-indigo-50 border-indigo-100'}`}>
                                  {p.receipt_number || p.reference_number || `Reçu #${p.id.slice(0, 8)}`}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {displayDate}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3.5 min-w-[170px]">
                              {isWallet ? (
                                <div>
                                  <div className="font-bold text-blue-900 text-xs flex items-center gap-1.5">
                                    <Wallet size={13} className="text-blue-600 shrink-0" />
                                    <span>Recharge Portefeuille {terminology.student}</span>
                                  </div>
                                  <span className="text-[9.5px] text-blue-600/90 font-medium block">
                                    Réserve personnelle • Hors {feesLabel.toLowerCase()}
                                  </span>
                                </div>
                              ) : (
                                <div>
                                  <div className="font-bold text-slate-800 text-xs leading-snug">
                                    {paymentTitle}
                                  </div>
                                  {p.fee_type && (
                                    <span className="text-[9.5px] uppercase tracking-wider text-slate-400 font-semibold">
                                      {p.fee_type === 'SCOLARITE' ? terminology.tuition : p.fee_type === 'INSCRIPTION' ? (isReenrollmentPayment(p) ? 'Réinscription' : terminology.enrollment) : p.fee_type}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold border whitespace-nowrap ${isWallet ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200/70'}`}>
                                {p.payment_method || 'Cash'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {isUSD ? (
                                <div className="flex flex-col items-end">
                                  <span className="font-mono font-black text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-xs whitespace-nowrap">
                                    ${p.rawAmount?.toLocaleString()} USD
                                  </span>
                                  {appliedRate > 0 && (
                                    <span className="text-[9px] font-mono text-slate-400 mt-0.5">
                                      @ 1 USD = {appliedRate} HTG
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="font-mono font-black text-slate-800 text-xs whitespace-nowrap">
                                  {Number(p.amount || 0).toLocaleString()} HTG
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {isWallet ? (
                                <span className="font-mono font-black text-blue-700 text-[11px] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded inline-block whitespace-nowrap" title={`Fonds disponibles sur le portefeuille de l'${studentLower}. Ce montant n'est pas imputé sur les ${feesLabel.toLowerCase()}.`}>
                                  +{Number(p.amount || 0).toLocaleString()} HTG
                                </span>
                              ) : (
                                <span className="font-mono font-black text-emerald-700 text-[11px] bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded inline-block whitespace-nowrap">
                                  +{Number(p.amount || 0).toLocaleString()} HTG
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 text-center whitespace-nowrap">
                              {isWallet ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200 whitespace-nowrap">
                                  <Wallet size={11} className="text-blue-600 shrink-0" />
                                  <span>Portefeuille</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap">
                                  <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                                  <span>{p.status || 'VALIDE'}</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Barre de pagination responsive */}
                <div className="px-3.5 sm:px-5 py-2.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center justify-between sm:justify-start gap-3">
                    <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
                      <span className="font-bold text-slate-800">{grandLivreStartIdx + 1}–{grandLivreEndIdx}</span> sur{' '}
                      <span className="font-bold text-slate-800">{displayedPayments.length}</span> flux
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 font-medium whitespace-nowrap">
                      <span>Afficher</span>
                      <select
                        value={grandLivrePageSize}
                        onChange={(e) => setGrandLivrePageSize(Number(e.target.value))}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
                        aria-label={`Nombre de transactions par page pour ${terminology.student}`}
                      >
                        <option value={5}>5</option>
                        <option value={8}>8</option>
                        <option value={15}>15</option>
                        <option value={25}>25</option>
                      </select>
                    </label>
                  </div>

                  {totalGrandLivrePages > 1 && (
                    <div className="flex items-center justify-center sm:justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setGrandLivrePage(p => Math.max(1, p - 1))}
                        disabled={safeGrandLivrePage <= 1}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center gap-1 text-[11px] font-bold"
                        aria-label="Page précédente"
                      >
                        <ChevronLeft size={14} />
                        <span className="hidden sm:inline">Préc.</span>
                      </button>

                      {/* Numéros de page sur tablette/desktop */}
                      <div className="hidden sm:flex items-center gap-1">
                        {Array.from({ length: totalGrandLivrePages }, (_, i) => i + 1)
                          .filter(pg => pg === 1 || pg === totalGrandLivrePages || Math.abs(pg - safeGrandLivrePage) <= 1)
                          .reduce<(number | 'ellipsis')[]>((acc, pg, i, arr) => {
                            if (i > 0 && pg - arr[i - 1] > 1) acc.push('ellipsis');
                            acc.push(pg);
                            return acc;
                          }, [])
                          .map((item, idx) =>
                            item === 'ellipsis' ? (
                              <span key={`el-${idx}`} className="px-1.5 text-slate-400 text-[11px] font-bold">…</span>
                            ) : (
                              <button
                                key={item}
                                type="button"
                                onClick={() => setGrandLivrePage(item)}
                                className={`min-w-[28px] h-7 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                  safeGrandLivrePage === item
                                    ? 'bg-slate-900 text-white shadow-xs'
                                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}
                      </div>

                      {/* Indicateur compact sur mobile */}
                      <span className="sm:hidden px-2.5 text-[11px] font-bold text-slate-700 font-mono whitespace-nowrap">
                        {safeGrandLivrePage} / {totalGrandLivrePages}
                      </span>

                      <button
                        type="button"
                        onClick={() => setGrandLivrePage(p => Math.min(totalGrandLivrePages, p + 1))}
                        disabled={safeGrandLivrePage >= totalGrandLivrePages}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer inline-flex items-center gap-1 text-[11px] font-bold"
                        aria-label="Page suivante"
                      >
                        <span className="hidden sm:inline">Suiv.</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Totaux cumulés globaux (toujours calculés sur tout le dossier, jamais la seule page) */}
                <div className="bg-slate-50 border-t-2 border-slate-200 divide-y divide-blue-100/80">
                  <div className="px-3.5 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="uppercase tracking-wider text-[10px] font-black text-slate-500">
                      Total {feesLabel} Encaissés (Cumulé • {validFeePayments.length} reçu(s))
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-black text-sm text-emerald-700 whitespace-nowrap">
                        +{totalPaidHTG.toLocaleString()} HTG
                      </span>
                      <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                        isDossierSolde
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        {isDossierSolde ? 'Soldé à 100%' : 'Partiel'}
                      </span>
                    </div>
                  </div>
                  {Boolean(certifiedWalletBalanceHTG > 0) && (
                    <div className="px-3.5 sm:px-5 py-2.5 bg-blue-50/40 flex flex-wrap items-center justify-between gap-2">
                      <span className="uppercase tracking-wider text-[10px] font-bold text-blue-700">
                        Solde Portefeuille Disponible (Réserve {studentLower})
                      </span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono font-black text-xs text-blue-700 whitespace-nowrap">
                          +{certifiedWalletBalanceHTG.toLocaleString()} HTG
                        </span>
                        <span className="text-[10px] font-bold text-blue-700 whitespace-nowrap">
                          Réserve {terminology.student || 'Élève'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

        </div>

        {/* Right Column: Financial & Disciplinary */}
        <div className="lg:col-span-4 space-y-6">
          {/* Composant de résumé financier 'Solvabilité' temps réel */}
          <StudentSolvencySummary
            studentId={student.id}
            schoolId={user.school_id}
            classId={student.class_id || student.class?.id}
            studentName={fullName}
            academicYearId={preferredPaymentYearId || enrollments[0]?.academic_year_id}
            preloadedPayments={payments}
            preloadedStudent={student}
            preloadedEnrollments={enrollments}
            preloadedCampaigns={adHocCampaigns}
            onSolvencyLoaded={handleSolvencyLoaded}
          />

          {/* Wallet & Historique des Versements */}
          <div className="bg-white rounded-2xl shadow-xs p-5 sm:p-6 border border-slate-200 space-y-5">
            {/* Wallet / Portefeuille credits */}
            {isWalletPaymentActive(school) && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
                      <Wallet size={16} />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        Portefeuille {terminology.student}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-medium">Crédits électroniques</p>
                    </div>
                  </div>

                  <button 
                    type="button"
                    onClick={() => {
                      const targetYear = preferredStatementYearId;
                      navigate(`/economat/releves?studentId=${student.id}&tab=generator${targetYear ? `&academicYearId=${targetYear}` : ''}`, {
                        state: {
                          studentId: student.id,
                          academicYearId: targetYear
                        }
                      });
                    }}
                    className="text-[10px] font-black text-indigo-600 uppercase hover:text-indigo-800 transition-colors flex items-center gap-1 cursor-pointer"
                    title="Consulter le Relevé de Compte & Audit Financier certifié"
                  >
                    <span>Relevé de Compte</span>
                    <ChevronRight size={12} />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-center">
                    <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wider">Solde HTG</p>
                    <p className="text-sm font-black text-emerald-700 font-mono mt-0.5">
                      {certifiedWalletBalanceHTG.toLocaleString()} <span className="text-[10px] font-normal">G</span>
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-center">
                    <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wider">Solde USD</p>
                    <p className="text-sm font-black text-indigo-700 font-mono mt-0.5">
                      {(student.wallet_balance_usd || 0).toLocaleString()} <span className="text-[10px] font-normal">$</span>
                    </p>
                  </div>
                </div>


              </div>
            )}

            {/* Historique des Versements */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                  <History size={12} className="text-slate-400" />
                  <span>Derniers Versements</span>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-slate-400 font-bold">
                    {payments.length} versement(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => document.getElementById('grand-livre-paiements')?.scrollIntoView({ behavior: 'smooth' })}
                    className="text-[9.5px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-0.5 cursor-pointer"
                    title="Voir le Grand Livre exhaustif"
                  >
                    <span>Grand Livre</span>
                    <ChevronRight size={11} />
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                {payments.map(p => {
                  const displayDate = p.date ? formatLocalDate(p.date, undefined, 'Date inconnue') : 'Date inconnue';
                  const isUSD = p.currency === 'USD';
                  const appliedRate = p.exchange_rate_applied;
                  return (
                    <div key={p.id} className="flex items-center justify-between bg-slate-50/70 hover:bg-slate-50 p-2.5 rounded-xl border border-slate-100 transition-colors">
                      <div className="min-w-0 pr-2 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-bold text-slate-800 truncate">{p.label}</p>
                          {p.receipt_number && (
                            <span className="font-mono text-[9.5px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.2 rounded shrink-0">
                              {p.receipt_number}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400">
                          {displayDate} • {p.payment_method || 'Cash'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-black font-mono text-emerald-700">+{p.amount.toLocaleString()} G</p>
                        {isUSD && (
                          <p className="text-[9.5px] font-mono text-slate-500 font-semibold">${p.rawAmount} USD</p>
                        )}
                      </div>
                    </div>
                  );
                })}
                {payments.length === 0 && (
                  <p className="text-xs text-slate-400 italic text-center py-4">Aucun versement enregistré</p>
                )}
              </div>
            </div>
          </div>

          {/* Disciplinary Records (Multi-tenant & annexe scoped) */}
          {(isDisciplineEnabled || disciplinaryRecords.length > 0) && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
              <div className="px-4 sm:px-5 lg:px-6 py-3.5 sm:py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                    <History className="text-rose-600" size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-gray-900 text-xs sm:text-sm uppercase tracking-wider truncate">
                        {disciplineTitle}
                      </h3>
                      {disciplinaryRecords.length > 0 && (
                        <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-black border shrink-0 ${
                          activeDisciplinaryRecords.length > 0
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {activeDisciplinaryRecords.length} actif{activeDisciplinaryRecords.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    {hasMultiCampus && studentCampusName && (
                      <p className="text-[10px] text-slate-500 font-semibold flex items-center gap-1 mt-0.5 truncate">
                        <Building2 size={10} className="text-indigo-500 shrink-0" />
                        <span className="truncate">{studentCampusName}</span>
                      </p>
                    )}
                  </div>
                </div>
                {isDisciplineEnabled && canManageDiscipline && (
                  <button
                    type="button"
                    onClick={() => navigate('/discipline')}
                    className="text-[10px] font-black text-indigo-600 hover:text-indigo-800 uppercase tracking-wider inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                    title={`Ouvrir le registre ${disciplineTitle.toLowerCase()}`}
                  >
                    <span>Registre</span>
                    <ChevronRight size={12} />
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-5 lg:p-6">
                {disciplinaryRecords.length === 0 ? (
                  <div className="text-center py-5 sm:py-6 space-y-2">
                    <CheckCircle2 className="mx-auto text-emerald-500" size={30} />
                    <p className="text-[11px] sm:text-xs font-black text-slate-500 uppercase tracking-widest">
                      Conduite Exemplaire
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-500 leading-relaxed max-w-xs mx-auto">
                      Aucun incident répertorié au dossier de {studentDemonstrative}.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-96 overflow-y-auto pr-0.5 custom-scrollbar">
                    {disciplinaryRecords.map((rec: any) => {
                      const typeMeta = getIncidentTypeMeta(rec.incident_type || rec.type);
                      const statusMeta = getIncidentStatusMeta(rec.status);
                      const sanctionLabel = formatSanctionLabel(rec);
                      const sessionLabel = rec.academic_year?.label || enrollmentYearLabels.get(rec.academic_year_id) || null;
                      const isCancelled = String(rec.status || '').toUpperCase() === 'ANNULÉ';
                      return (
                        <div
                          key={rec.id}
                          className={`p-3.5 sm:p-4 rounded-xl border space-y-2 transition-colors ${
                            isCancelled
                              ? 'bg-slate-50/80 border-slate-200 opacity-75'
                              : 'bg-rose-50/60 border-rose-100'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              <span className={`px-2 py-0.5 rounded-md border text-[9.5px] font-black uppercase tracking-wider ${typeMeta.cls}`}>
                                {typeMeta.label}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-bold ${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                              {sessionLabel && (
                                <span className="px-1.5 py-0.5 rounded-md bg-white/80 border border-slate-200 text-[9.5px] font-mono font-bold text-slate-600">
                                  {sessionLabel}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono font-bold text-slate-500 shrink-0">
                              {formatLocalDate(rec.incident_date, undefined, 'Date inconnue')}
                            </span>
                          </div>
                          {rec.description && (
                            <p className={`text-xs font-semibold leading-relaxed break-words ${isCancelled ? 'text-slate-600 line-through' : 'text-rose-950'}`}>
                              {rec.description}
                            </p>
                          )}
                          {sanctionLabel && (
                            <div className="pt-2 border-t border-rose-200/60">
                              <p className="text-[10px] font-black text-rose-800 uppercase tracking-wider break-words">
                                Sanction : <span className="font-bold normal-case tracking-normal text-rose-900">{sanctionLabel}</span>
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Notes & Observations (Multi-tenant & annexe scoped) */}
          <div className="bg-amber-50/90 rounded-2xl border border-amber-200/90 p-4 sm:p-5 lg:p-6 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-amber-800 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-200/80 flex items-center justify-center shrink-0">
                  <FileText size={15} />
                </div>
                <h3 className="font-bold text-xs sm:text-sm uppercase tracking-wider truncate">Observations</h3>
              </div>
              {hasMultiCampus && studentCampusName && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/75 border border-amber-200 text-[9.5px] font-bold text-amber-800 shrink-0 max-w-full">
                  <Building2 size={10} className="shrink-0" />
                  <span className="truncate max-w-[140px]">{studentCampusName}</span>
                </span>
              )}
            </div>
            <p className={`text-xs sm:text-[13px] font-medium text-amber-900 leading-relaxed break-words whitespace-pre-line ${student.notes ? '' : 'italic text-amber-800/90'}`}>
              {student.notes || `Aucune observation particulière n'a été consignée pour ${studentDemonstrative}.`}
            </p>
          </div>
        </div>
      </div>

      {/* Close Dossier Modal */}
      <Modal
        isOpen={showCloseModal}
        onClose={() => setShowCloseModal(false)}
        onConfirm={handleCloseDossier}
        isLoading={isClosingDossier}
        type="danger"
        title="Fermeture de Dossier"
        confirmLabel="Confirmer la Fermeture"
        cancelLabel="Annuler"
      >
        <div className="space-y-4">
          <div className="p-4 bg-rose-50 rounded-xl border border-rose-200 flex items-start gap-3">
            <AlertCircle className="text-rose-600 shrink-0" size={20} />
            <p className="text-sm text-rose-800 font-medium leading-relaxed">
              Vous êtes sur le point de clore le dossier de <strong>{fullName}</strong>. 
              L'{terminology.student.toLowerCase()} passera au statut <strong>Inactif</strong> et ne figurera plus dans les listes de classe actives.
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

      {/* Generate Access Modal */}
      <Modal
        isOpen={showAccessModal}
        onClose={() => setShowAccessModal(false)}
        onConfirm={handleGenerateAccess}
        isLoading={isGeneratingAccess}
        title="Générer un Accès Web"
        type="info"
        confirmLabel="Générer l'accès"
        cancelLabel="Annuler"
      >
        <div className="space-y-4">
          <div className="p-4 bg-indigo-50/80 rounded-2xl border border-indigo-200/80 flex items-start gap-3">
             <User className="text-indigo-600 shrink-0 mt-0.5" size={20} />
             <div className="text-xs text-indigo-900 leading-relaxed font-medium">
               Vous allez créer un compte pour permettre à <strong className="font-bold text-indigo-950">{fullName}</strong> (ou ses parents) de se connecter à la plateforme.
             </div>
          </div>

          {accessError && (
             <div className="p-3.5 bg-rose-50 text-rose-700 text-xs font-bold rounded-xl border border-rose-200 flex items-start gap-2.5">
               <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
               <div className="flex-1">{accessError}</div>
             </div>
          )}

          <div className="space-y-4 pt-1">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                  Identifiant / Pseudo ou Email
                </label>
                {accessEmail && !accessEmail.includes('@') && (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-md">
                    Mode Pseudo
                  </span>
                )}
              </div>
              <input
                required
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/10 transition-all shadow-xs"
                placeholder="Ex: HYPOPCARL ou parent@gmail.com"
                value={accessEmail}
                onChange={(e) => setAccessEmail(e.target.value)}
              />
              {accessEmail && !accessEmail.includes('@') ? (
                <div className="mt-2 p-2.5 bg-indigo-50/80 border border-indigo-100 rounded-xl text-[11px] text-indigo-950 flex items-start gap-2">
                  <Info size={14} className="text-indigo-600 shrink-0 mt-0.5" />
                  <div>
                    <span>Connexion simplifiée : le parent ou l'{terminology.student?.toLowerCase() || 'élève'} pourra se connecter avec son pseudo <strong>{accessEmail.trim().toUpperCase()}</strong> (identifiant système : <code className="text-indigo-700 font-mono font-bold">{normalizeIdentifier(accessEmail)}</code>).</span>
                  </div>
                </div>
              ) : accessEmail && accessEmail.includes('@') ? (
                <p className="text-[11px] text-slate-500 mt-1.5 px-1 font-medium">
                  Cette adresse email sera utilisée comme identifiant de connexion et pour la transmission des avis.
                </p>
              ) : (
                <div className="flex items-center justify-between mt-1.5 px-1 text-[11px] text-slate-500 font-medium">
                  <span>Saisissez un pseudo (ex: HYPOPCARL) ou un email valide.</span>
                  {student?.first_name && (
                    <button
                      type="button"
                      onClick={() => {
                        const cleanFirst = (student.first_name || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
                        const cleanLast = (student.last_name || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
                        const suggested = cleanFirst && cleanLast ? `${cleanFirst}.${cleanLast}` : cleanFirst || 'eleve';
                        setAccessEmail(suggested.toUpperCase());
                      }}
                      className="text-indigo-600 hover:text-indigo-800 font-bold hover:underline cursor-pointer"
                    >
                      Suggérer un pseudo
                    </button>
                  )}
                </div>
              )}
            </div>
            
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                  Mot de passe temporaire
                </label>
                <button
                  type="button"
                  onClick={() => setAccessPassword(Math.random().toString(36).slice(-8) + "A1!")}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RefreshCw size={12} />
                  <span>Régénérer</span>
                </button>
              </div>
              <div className="relative">
                <input
                  required
                  type={showAccessPassword ? "text" : "password"}
                  className="w-full pl-4 pr-11 py-3 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-900 font-mono outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-500/10 transition-all shadow-xs tracking-wider"
                  value={accessPassword}
                  onChange={(e) => setAccessPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowAccessPassword(!showAccessPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                  tabIndex={-1}
                >
                  {showAccessPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 mt-1.5 px-1 font-medium italic">
                Un changement de mot de passe sera exigé lors de la première connexion.
              </p>
            </div>
          </div>
        </div>
      </Modal>

      {/* Document Status Update Modal */}
      {student && (
        <StudentDocumentStatusModal
          isOpen={showDocsModal}
          onClose={() => setShowDocsModal(false)}
          student={student}
          schoolType={school?.school_type}
          currentUser={user}
          onSuccess={(updatedDocs, updatedStatus) => {
            setStudent((prev: any) => ({
              ...prev,
              submitted_documents: updatedDocs,
              ...(updatedStatus ? { status: updatedStatus } : {})
            }));
            if (id) {
              fetchStudentData(id);
            }
          }}
        />
      )}


      {/* Campaign Surplus -> Wallet Transfer Modal */}
      {surplusTransferTarget && (
        <Modal
          isOpen={true}
          onClose={() => !isTransferringSurplus && setSurplusTransferTarget(null)}
          title="Transférer le surplus au portefeuille"
          type="info"
          confirmLabel={isTransferringSurplus ? 'Transfert...' : `Transférer ${Math.round(surplusTransferTarget.surplus).toLocaleString('fr-FR')} ${surplusTransferTarget.campaign.currency}`}
          cancelLabel="Annuler"
          isLoading={isTransferringSurplus}
          onConfirm={async () => {
            if (!user?.school_id || !student?.id || !surplusTransferTarget) return;
            setIsTransferringSurplus(true);
            const { campaign: camp, surplus, sourcePayment, isExactMatch } = surplusTransferTarget;
            const targetYearId = activeAcademicYear?.id || sourcePayment.academic_year_id || camp.academic_year_id || null;
            const creditLabel = `Crédit Portefeuille (Surplus campagne)`;
            try {
              if (isExactMatch) {
                const { error: updErr } = await supabase
                  .from('payments')
                  .update({
                    fee_type: 'CREDIT_PORTEFEUILLE',
                    type: 'CREDIT_PORTEFEUILLE',
                    nature: creditLabel,
                    ad_hoc_campaign_id: null,
                    ...(targetYearId ? { academic_year_id: targetYearId } : {})
                  })
                  .eq('id', sourcePayment.id)
                  .eq('school_id', user.school_id);
                if (updErr) throw updErr;
              } else {
                const srcAmt = Number(sourcePayment.amount || 0);
                const keepAmt = Math.max(0, Math.round((srcAmt - surplus) * 100) / 100);
                const baseRef = sourcePayment.receipt_number || sourcePayment.reference_number || `RCP-${String(sourcePayment.id).slice(0, 8).toUpperCase()}`;
                const { error: updErr } = await supabase
                  .from('payments')
                  .update({
                    amount: keepAmt,
                    amount_htg_equivalent: keepAmt
                  })
                  .eq('id', sourcePayment.id)
                  .eq('school_id', user.school_id);
                if (updErr) throw updErr;

                const { error: insErr } = await supabase
                  .from('payments')
                  .insert([{
                    school_id: user.school_id,
                    campus_id: sourcePayment.campus_id || student.campus_id || null,
                    student_id: student.id,
                    academic_year_id: targetYearId,
                    amount: surplus,
                    amount_htg_equivalent: surplus,
                    currency: camp.currency || 'HTG',
                    exchange_rate_applied: Number(sourcePayment.exchange_rate_applied || school?.exchange_rate || 132.5),
                    payment_method: sourcePayment.payment_method || 'Cash',
                    fee_type: 'CREDIT_PORTEFEUILLE',
                    type: 'CREDIT_PORTEFEUILLE',
                    nature: creditLabel,
                    ad_hoc_campaign_id: null,
                    reference_number: `${baseRef}-SURPLUS`,
                    status: 'VALIDE'
                  }]);
                if (insErr) throw insErr;
              }

              AuditLogger.log({
                school_id: user.school_id,
                user_id: user.id,
                action: 'UPDATE',
                entity_type: 'payment',
                entity_id: sourcePayment.id,
                details: {
                  type: 'transfer_campaign_surplus_to_wallet',
                  student_id: student.id,
                  campaign_id: camp.id,
                  campaign_name: camp.name,
                  amount: surplus,
                  currency: camp.currency || 'HTG',
                  mode: isExactMatch ? 'reclassify' : 'split',
                  target_academic_year_id: targetYearId
                }
              });

              emitFinanceDataUpdated(user.school_id);
              toast.success(`Surplus de ${Math.round(surplus).toLocaleString('fr-FR')} ${camp.currency} transféré au portefeuille de l'élève.`);
              setSurplusTransferTarget(null);
              if (id) {
                await fetchStudentData(id);
              }
            } catch (err: any) {
              console.error('Erreur transfert surplus vers portefeuille:', err);
              toast.error(err?.message || "Impossible de transférer ce surplus vers le portefeuille.");
            } finally {
              setIsTransferringSurplus(false);
            }
          }}
        >
          <div className="space-y-3 text-left text-xs text-slate-600">
            <p className="leading-relaxed">
              Le trop-perçu sur <strong className="text-slate-900">{surplusTransferTarget.campaign.name}</strong> ({surplusTransferTarget.campaign.academic_year?.label || 'Session précédente'}) sera converti en <strong>crédit portefeuille</strong> disponible sur la session active (<strong className="text-indigo-700">{activeAcademicYear?.label || 'en cours'}</strong>).
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Barème exigé</span>
                <span className="font-mono font-bold text-slate-800">{Math.round(surplusTransferTarget.requiredAmount).toLocaleString('fr-FR')} {surplusTransferTarget.campaign.currency}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total encaissé</span>
                <span className="font-mono font-bold text-emerald-700">{Math.round(surplusTransferTarget.totalPaid).toLocaleString('fr-FR')} {surplusTransferTarget.campaign.currency}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="font-bold text-amber-800">Surplus transféré</span>
                <span className="font-mono font-black text-amber-800">+{Math.round(surplusTransferTarget.surplus).toLocaleString('fr-FR')} {surplusTransferTarget.campaign.currency}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {surplusTransferTarget.isExactMatch
                ? <>Le reçu <strong className="font-mono text-slate-700">{surplusTransferTarget.sourcePayment.receipt_number || surplusTransferTarget.sourcePayment.reference_number || `#${String(surplusTransferTarget.sourcePayment.id).slice(0, 8)}`}</strong> sera reclassé en crédit portefeuille sans double comptage.</>
                : <>Le reçu <strong className="font-mono text-slate-700">{surplusTransferTarget.sourcePayment.receipt_number || surplusTransferTarget.sourcePayment.reference_number || `#${String(surplusTransferTarget.sourcePayment.id).slice(0, 8)}`}</strong> sera ventilé pour isoler exactement ce surplus en crédit portefeuille sans double comptage.</>
              }
            </p>
          </div>
        </Modal>
      )}

      {/* Campaign Surplus Cancellation Modal */}
      {surplusCancelTarget && (
        <Modal
          isOpen={true}
          onClose={() => !isCancellingSurplus && setSurplusCancelTarget(null)}
          title="Annuler le surplus encaissé"
          type="danger"
          confirmLabel={isCancellingSurplus ? 'Annulation...' : `Annuler ${Math.round(surplusCancelTarget.surplus).toLocaleString('fr-FR')} ${surplusCancelTarget.campaign.currency}`}
          confirmDisabled={!cancelSurplusReason.trim()}
          cancelLabel="Fermer"
          isLoading={isCancellingSurplus}
          onConfirm={async () => {
            if (!user?.school_id || !student?.id || !surplusCancelTarget) return;
            const trimmedReason = cancelSurplusReason.trim();
            if (!trimmedReason) return;
            setIsCancellingSurplus(true);
            const { campaign: camp, surplus, sourcePayment, isExactMatch } = surplusCancelTarget;
            try {
              if (isExactMatch) {
                const { error: updErr } = await supabase
                  .from('payments')
                  .update({
                    status: 'ANNULE',
                    cancel_reason: trimmedReason
                  })
                  .eq('id', sourcePayment.id)
                  .eq('school_id', user.school_id);
                if (updErr) throw updErr;
              } else {
                const srcAmt = Number(sourcePayment.amount || 0);
                const keepAmt = Math.max(0, Math.round((srcAmt - surplus) * 100) / 100);
                const baseRef = sourcePayment.receipt_number || sourcePayment.reference_number || `RCP-${String(sourcePayment.id).slice(0, 8).toUpperCase()}`;
                const { error: updErr } = await supabase
                  .from('payments')
                  .update({
                    amount: keepAmt,
                    amount_htg_equivalent: keepAmt
                  })
                  .eq('id', sourcePayment.id)
                  .eq('school_id', user.school_id);
                if (updErr) throw updErr;

                const { error: insErr } = await supabase
                  .from('payments')
                  .insert([{
                    school_id: user.school_id,
                    campus_id: sourcePayment.campus_id || student.campus_id || null,
                    student_id: student.id,
                    academic_year_id: sourcePayment.academic_year_id || camp.academic_year_id || null,
                    amount: surplus,
                    amount_htg_equivalent: surplus,
                    currency: camp.currency || 'HTG',
                    exchange_rate_applied: Number(sourcePayment.exchange_rate_applied || school?.exchange_rate || 132.5),
                    payment_method: sourcePayment.payment_method || 'Cash',
                    fee_type: sourcePayment.fee_type || 'DIVERS',
                    type: sourcePayment.type || camp.name,
                    nature: `${camp.name} (Surplus annulé)`,
                    ad_hoc_campaign_id: camp.id,
                    reference_number: `${baseRef}-ANNULE`,
                    status: 'ANNULE',
                    cancel_reason: trimmedReason
                  }]);
                if (insErr) throw insErr;
              }

              AuditLogger.log({
                school_id: user.school_id,
                user_id: user.id,
                action: 'UPDATE',
                entity_type: 'payment',
                entity_id: sourcePayment.id,
                details: {
                  type: 'cancel_campaign_surplus',
                  student_id: student.id,
                  campaign_id: camp.id,
                  campaign_name: camp.name,
                  amount: surplus,
                  currency: camp.currency || 'HTG',
                  mode: isExactMatch ? 'void_receipt' : 'split_void',
                  reason: trimmedReason
                }
              });

              emitFinanceDataUpdated(user.school_id);
              toast.success(`Surplus de ${Math.round(surplus).toLocaleString('fr-FR')} ${camp.currency} annulé avec traçabilité conservée.`);
              setSurplusCancelTarget(null);
              setCancelSurplusReason('');
              if (id) {
                await fetchStudentData(id);
              }
            } catch (err: any) {
              console.error('Erreur annulation surplus:', err);
              toast.error(err?.message || "Impossible d'annuler ce surplus.");
            } finally {
              setIsCancellingSurplus(false);
            }
          }}
        >
          <div className="space-y-3 text-left text-xs text-slate-600">
            <p className="leading-relaxed">
              Le trop-perçu sur <strong className="text-slate-900">{surplusCancelTarget.campaign.name}</strong> ({surplusCancelTarget.campaign.academic_year?.label || 'Session précédente'}) sera marqué <strong>ANNULÉ</strong> — la ligne restera archivée pour l'audit sans compter dans les recettes ni dans le solde élève.
            </p>
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-600">Reçu concerné</span>
                <span className="font-mono font-bold text-slate-900">
                  {surplusCancelTarget.sourcePayment.receipt_number || surplusCancelTarget.sourcePayment.reference_number || `#${String(surplusCancelTarget.sourcePayment.id).slice(0, 8)}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Montant annulé</span>
                <span className="font-mono font-black text-rose-700">
                  -{Math.round(surplusCancelTarget.surplus).toLocaleString('fr-FR')} {surplusCancelTarget.campaign.currency}
                </span>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Motif d'annulation (obligatoire)
              </label>
              <textarea
                rows={2}
                value={cancelSurplusReason}
                onChange={(e) => setCancelSurplusReason(e.target.value)}
                placeholder="Ex: Doublon de saisie ou remboursement effectué au parent"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none"
              />
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {surplusCancelTarget.isExactMatch
                ? 'Le reçu sera simplement passé au statut ANNULÉ sans aucune suppression physique.'
                : 'Le reçu sera ventilé pour ne marquer ANNULÉ que la fraction correspondant exactement au surplus.'}
            </p>
          </div>
        </Modal>
      )}

    </div>
  );
};

export default StudentDetailView;
