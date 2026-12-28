import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { 
  CreditCard, 
  Save, 
  DollarSign,
  Search,
  CheckCircle2, 
  ArrowRight,
  ShieldCheck,
  Calculator,
  Zap,
  TrendingUp,
  Printer,
  RotateCcw,
  Loader2,
  RefreshCcw,
  ChevronDown,
  AlertCircle,
  ShieldAlert,
  History,
  AlertTriangle,
  PlusCircle,
  Plus,
  CalendarCheck,
  Banknote,
  Tags,
  Sparkles,
  Key,
  Lock,
  Wallet,
  Building2,
  Calendar,
  Phone,
  Send,
  Smartphone,
  FileText,
  X,
  Copy,
  Check,
  Eye,
  QrCode
} from 'lucide-react';
import { StudentDossierAuditModal, SessionAuditDetail } from './StudentDossierAuditModal';
import {
  SolvencyMemoBanner,
  computeSolvencyMemoVisibility,
  withFrenchDefiniteArticle,
  withFrenchDemonstrative,
} from './SolvencyMemoBanner';
import { toast } from 'sonner';
import { formatStudentName } from '../utils/formatters';
import { supabase, clearNetworkFailureWindow, isEffectivelyOffline, isBrowserStrictlyOffline, isLocalDeploymentMode } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import { computeCertifiedStudentArrears } from '../utils/studentDebtAudit';
import { getAcademicYearScope, getStudentYearDiscount } from '../utils/academicYearScope';
import { resolveEffectiveCampusId } from '../utils/campusScope';
import { AuditLogger } from '../utils/auditLogger';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { UserProfile } from '../types';
import { RetryableError } from './RetryableError';
import { MonCashService } from '../services/moncashService';
import { MobilePaymentRouterService, MobileMoneyGateway } from '../services/mobilePaymentRouterService';
import { isRestrictedBankDate, getLocalTodayString } from '../utils/dateUtils';
import { isCashDateLocked } from '../services/cashClosureService';
import { DailyCashClosureModal } from './DailyCashClosureModal';
import { MonCashWaitingModal } from './MonCashWaitingModal';
import { enqueueOfflineReceipt, isTransientNetworkError } from '../services/offlineSyncEngine';
import { loadEncryptedRefCache, saveEncryptedRefCache } from '../services/offlineEncryptedStore';
import { MonCashSummaryModal } from './MonCashSummaryModal';
import { PaymentConfirmationModal } from './PaymentConfirmationModal';
import { MonCashTransactionCard, MonCashTransactionInfo } from './MonCashTransactionCard';
import { generateReceiptQRCode } from '../utils/receiptVerification';
import { tuitionPaymentSchema } from '../utils/validation';
import { AcademicSessionPill } from './AcademicSessionPill';
import { SelectPill, SelectOption } from './SelectPill';
import { DatePickerPill } from './DatePickerPill';
import { 
  getActiveSchoolPaymentMethods, 
  getPaymentMethodConfig, 
  PaymentMethodConfig,
  isWalletPaymentActive
} from '../lib/paymentMethods';
import { computeFeeCategoryBalance } from '../utils/financeCalculations';
import { isPaymentCompleted, cancelMonCashPayment, isWalletDeposit } from '../src/utils/payment';
import {
  PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL,
  isStrictInscriptionOrderDbError,
  tryRepairPaymentOrderTrigger,
} from '../utils/paymentOrderRepair';
import { emitFinanceDataUpdated } from '../utils/academicYearScope';
import { syncStudentBaseClassIfActiveYear } from '../utils/studentClassSync';

const getReceiptFeeText = (
  feeType: string,
  selectedStudent: any,
  exchangeRate: number,
  field: 'due' | 'paid' | 'engagement' | 'reste' | 'solde',
  montantReel?: string,
  currency?: string,
  paymentLogic?: any
) => {
  if (!selectedStudent) return '';

  let nativeUSD = 0;
  if (feeType.startsWith('ADHOC_')) {
    const camp = selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
    if (camp && camp.currency === 'USD') nativeUSD = camp.amount || 0;
  } else if (feeType === 'SCOLARITE') {
    nativeUSD = selectedStudent.scolariteUSD || 0;
  } else if (feeType === 'INSCRIPTION') {
    nativeUSD = selectedStudent.inscriptionUSD || 0;
  } else if (feeType === 'DIVERS') {
    nativeUSD = selectedStudent.miscUSD || 0;
  }

  let valHTG = 0;
  if (field === 'due' || field === 'engagement') {
    valHTG = feeType.startsWith('ADHOC_') ? 
      (selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''))?.amount || 0) : 
      ((feeType === 'SCOLARITE' ? selectedStudent.scolariteDue : feeType === 'INSCRIPTION' ? selectedStudent.inscriptionGross : selectedStudent.miscGross) || 0);
  } else if (field === 'paid') {
    valHTG = feeType.startsWith('ADHOC_') ? 
      (selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''))?.paid || 0) : 
      ((feeType === 'SCOLARITE' ? selectedStudent.scolaritePaid : feeType === 'INSCRIPTION' ? selectedStudent.inscriptionPaid : selectedStudent.miscPaid) || 0);
  } else if (field === 'reste') {
    const resteTotal = paymentLogic?.resteTotal || 0;
    const paidNowHTG = currency === 'USD' ? parseFloat(montantReel || '0') * exchangeRate : parseFloat(montantReel || '0');
    valHTG = Math.max(0, resteTotal - paidNowHTG);
  } else if (field === 'solde') {
    const paidNowHTG = currency === 'USD' ? parseFloat(montantReel || '0') * exchangeRate : parseFloat(montantReel || '0');
    valHTG = Math.max(0, (selectedStudent.totalDue || 0) - (selectedStudent.paid || 0) - paidNowHTG);
  }

  const baseText = `${Math.round(valHTG).toLocaleString()} G`;
  if (nativeUSD > 0 && field !== 'solde') {
    if (field === 'due' || field === 'engagement') {
      const theoHTG = Math.round(nativeUSD * exchangeRate);
      return `$${nativeUSD.toLocaleString()} USD (≈ ${theoHTG.toLocaleString()} G)`;
    }
    if (field === 'paid') {
      let paidUSD = 0;
      if (feeType === 'DIVERS') paidUSD = selectedStudent?.miscPaidUSD || 0;
      else if (feeType === 'SCOLARITE') paidUSD = selectedStudent?.scolaritePaidUSD || 0;
      else if (feeType === 'INSCRIPTION') paidUSD = selectedStudent?.inscriptionPaidUSD || 0;
      
      if (paidUSD > 0) {
        return `$${paidUSD.toFixed(2)} USD (${baseText})`;
      }
      return `${baseText} (≈ $${(valHTG / exchangeRate).toFixed(2)} USD)`;
    }
    if (field === 'reste' && paymentLogic?.resteUSD !== undefined) {
      const paidUSD = currency === 'USD' ? parseFloat(montantReel || '0') : (parseFloat(montantReel || '0') / exchangeRate);
      const remUSD = Math.max(0, paymentLogic.resteUSD - paidUSD);
      return `$${remUSD.toFixed(2)} USD (${baseText})`;
    }
    return `${baseText} (≈ $${(valHTG / exchangeRate).toFixed(2)} USD)`;
  }
  return baseText;
};

const TuitionPaymentForm: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { terminology, currentCampusId, campuses, school, activeAcademicYear, selectedAcademicYearId } = useSchool();
  const location = useLocation();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [studentSearch, setStudentSearch] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [montantReel, setMontantReel] = useState<string>('');
  const [isLocked, setIsLocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [transactionRef, setTransactionRef] = useState('');
  const [sealedReceiptData, setSealedReceiptData] = useState<any | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showPaymentOrderSqlFix, setShowPaymentOrderSqlFix] = useState(false);
  const [copiedPaymentOrderSql, setCopiedPaymentOrderSql] = useState(false);

  // État de polling et attente de confirmation pour MonCash
  const [showMonCashSummary, setShowMonCashSummary] = useState(false);
  const [showMonCashWaiting, setShowMonCashWaiting] = useState(false);
  const [monCashPendingData, setMonCashPendingData] = useState<{
    paymentId?: string;
    orderId: string;
    amount: number;
    currency: string;
    redirectUrl?: string | null;
    studentName: string;
    studentCode?: string;
    studentClass?: string;
    feeTypeLabel: string;
    payerPhone?: string;
    initiatedAt?: string;
  } | null>(null);
  
  // État récapitulatif officiel MonCash (ID unique, date exacte d'initiative, statut de validation côté serveur)
  const [moncashTransactionData, setMoncashTransactionData] = useState<MonCashTransactionInfo | null>(null);
  
  // Numéro de téléphone spécifique pour le prélèvement Mobile Money (MonCash / NatCash)
  const [payerPhoneCustom, setPayerPhoneCustom] = useState<string>('');
  // Modal de confirmation pré-encaissement généralisé pour éviter les erreurs de saisie
  const [showConfirmationModal, setShowConfirmationModal] = useState<boolean>(false);
  const [copiedRef, setCopiedRef] = useState(false);

  // Format thermique du reçu POS : 80mm (Standard POS) ou 58mm (Mobile POS) avec mémorisation
  const [posFormat, setPosFormat] = useState<'80mm' | '58mm'>(() => {
    try {
      const saved = localStorage.getItem('edunova_pos_receipt_format');
      return saved === '58mm' ? '58mm' : '80mm';
    } catch {
      return '80mm';
    }
  });

  const handlePosFormatChange = (fmt: '80mm' | '58mm') => {
    setPosFormat(fmt);
    try {
      localStorage.setItem('edunova_pos_receipt_format', fmt);
      toast.info(`Format de ticket réglé sur ${fmt}`);
    } catch {}
  };

  // Raccourci clavier Entrée pour déclencher instantanément l'impression du reçu
  useEffect(() => {
    if (!showReceipt) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        window.print();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showReceipt]);

  const [activeYear, setActiveYear] = useState<any>(null);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [targetYearId, setTargetYearId] = useState<string>('');
  const userSelectedYearRef = useRef(false);
  const lastInitializedNavKeyRef = useRef<string>('');
  const lastInitializedStudentIdRef = useRef<string>('');
  const dismissedUrlNavKeyRef = useRef<string>('');
  const loadDetailsSeqRef = useRef(0);
  const lastLoadedExchangeRateRef = useRef<number | null>(null);
  const [globalDebt, setGlobalDebt] = useState<number>(0);
  const [loadingDebt, setLoadingDebt] = useState(false);
  const [dossierAuditSessions, setDossierAuditSessions] = useState<SessionAuditDetail[]>([]);
  const [isDossierModalOpen, setIsDossierModalOpen] = useState(false);
  const [allStudentTransactions, setAllStudentTransactions] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [schoolDetails, setSchoolDetails] = useState<any>(null);
  const [cashierName, setCashierName] = useState<string>('');

  // Nouveaux états pour le multi-devises et types de frais
  const [currency, setCurrency] = useState<'HTG' | 'USD'>('HTG');
  const [feeType, setFeeType] = useState<string>('SCOLARITE');
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash');
  const [bankName, setBankName] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [depositDate, setDepositDate] = useState(getLocalTodayString());
  const [currentExchangeRate, setCurrentExchangeRate] = useState<number>(132.50);
  const [refError, setRefError] = useState<string | null>(null);
  const [isCheckingRef, setIsCheckingRef] = useState(false);
  const [activeGateway, setActiveGateway] = useState<MobileMoneyGateway>('tranzak');

  useEffect(() => {
    let isMounted = true;
    const sId = user?.school_id || school?.id;
    if (sId) {
      MobilePaymentRouterService.getActiveGateway(sId)
        .then(gw => {
          if (isMounted) setActiveGateway(gw);
        })
        .catch(() => {});
    }

    // Détection du retour d'annulation de la passerelle Tranzak
    const handleGatewayUrlReturn = async () => {
      try {
        const fullUrl = window.location.href;
        if (fullUrl.includes('payment=cancel')) {
          const matchRef = fullUrl.match(/ref=([^&#]+)/);
          const orderRef = matchRef ? decodeURIComponent(matchRef[1]) : '';
          
          if (orderRef) {
            console.log('[Tranzak Return] Annulation détectée pour référence:', orderRef);
            await cancelMonCashPayment({
              orderId: orderRef,
              supabaseClient: supabase,
              cancelledBy: 'Système Tranzak',
              reason: 'Annulé sur la passerelle Tranzak'
            });
            toast.info("Paiement Tranzak/MonCash annulé. Aucun montant n'a été débité ni affecté au compte.", { duration: 5000 });
          }
          const cleanUrl = fullUrl.replace(/[?&]payment=cancel(&ref=[^&#]*)?/, '').replace(/[?&]ref=[^&#]*/, '');
          window.history.replaceState({}, document.title, cleanUrl);
        }
      } catch (err) {
        console.warn('Notice traitement URL Tranzak:', err);
      }
    };
    handleGatewayUrlReturn();

    return () => { isMounted = false; };
  }, [user?.school_id, school?.id, (school as any)?.global_settings]);

  // État QR Code unique de certification d'authenticité pour le reçu
  const [receiptQrDataUrl, setReceiptQrDataUrl] = useState<string>('');
  const [receiptQrSignature, setReceiptQrSignature] = useState<string>('');
  const [receiptQrUrl, setReceiptQrUrl] = useState<string>('');
  const [showQrVerificationPreview, setShowQrVerificationPreview] = useState<boolean>(false);

  // Génération automatique du QR code unique haute définition pour chaque reçu scellé
  useEffect(() => {
    if (!showReceipt || !selectedStudent) return;
    
    const feeLabel = feeType.startsWith('ADHOC_') 
      ? selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''))?.name || 'Campagne Spéciale'
      : feeType === 'INSCRIPTION' 
      ? (selectedStudent.isReenrollment ? 'Frais de Réinscription' : "Frais d'Inscription") 
      : feeType === 'SCOLARITE' 
      ? `Frais de Scolarité` 
      : feeType === 'DIVERS'
      ? 'Frais Divers Obligatoires'
      : feeType === 'CREDIT_PORTEFEUILLE'
      ? `Recharge Portefeuille ${terminology.student || 'Élève'}`
      : 'Frais Divers';

    generateReceiptQRCode({
      ref: transactionRef || `RCP-${Date.now()}`,
      studentName: selectedStudent.fullName || `${selectedStudent.first_name || ''} ${selectedStudent.last_name || ''}`.trim(),
      studentClass: selectedStudent.classe || selectedStudent.class?.name || '',
      amount: parseFloat(montantReel || '0'),
      currency: currency || 'HTG',
      feeType: feeLabel,
      date: new Date().toLocaleDateString('fr-FR') + ' ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      cashierName: cashierName || 'Comptabilité',
      schoolName: schoolDetails?.name || school?.name || 'Établissement Scolaire',
      exchangeRate: currentExchangeRate,
      schoolId: user?.school_id
    }).then(res => {
      setReceiptQrDataUrl(res.dataUrl);
      setReceiptQrSignature(res.signature);
      setReceiptQrUrl(res.url);
    }).catch(err => {
      console.error('Erreur génération QR code reçu:', err);
    });
  }, [showReceipt, transactionRef, montantReel, currency, feeType, selectedStudent, currentExchangeRate, cashierName, schoolDetails, school, user?.school_id]);

  // Méthodes de paiement dynamiques configurées par l'administration
  const activePaymentMethods = useMemo(() => {
    return getActiveSchoolPaymentMethods(schoolDetails || school);
  }, [schoolDetails, school]);

  const currentMethodConfig = useMemo(() => {
    return getPaymentMethodConfig(paymentMethod, schoolDetails || school);
  }, [paymentMethod, schoolDetails, school]);

  // Synchroniser la méthode par défaut (privilégie Cash/Espèces pour le guichet) si celle sélectionnée est désactivée
  useEffect(() => {
    if (activePaymentMethods.length > 0 && !activePaymentMethods.some(m => m.code === paymentMethod)) {
      const defaultMethod = activePaymentMethods.find(m => m.code === 'Cash' || m.id === 'CASH') || activePaymentMethods[0];
      setPaymentMethod(defaultMethod.code);
    }
  }, [activePaymentMethods, paymentMethod]);

  // Options mémoïsées pour les menus déroulants harmonisés (SelectPill)
  const feeTypeOptions: SelectOption[] = useMemo(() => {
    const isInscriptionReenrollment = Boolean(selectedStudent?.isReenrollment);
    const opts: SelectOption[] = [
      {
        value: 'INSCRIPTION',
        label: isInscriptionReenrollment ? 'Réinscription' : 'Inscription',
        badge: isInscriptionReenrollment ? 'Ancien Élève' : 'Frais Fixes',
        icon: Tags
      },
      {
        value: 'SCOLARITE',
        label: terminology.tuition,
        badge: 'Échéancier',
        icon: Tags
      },
      {
        value: 'DIVERS',
        label: 'Frais Divers',
        badge: (() => {
          const planHasMisc = Boolean(
            selectedStudent?.plan &&
              (Number(selectedStudent.plan.misc_fee_htg || 0) > 0 ||
                Number(selectedStudent.plan.misc_fee_usd || 0) > 0)
          );
          if (!planHasMisc) return 'Hors barème';
          return selectedStudent?.plan?.is_misc_mandatory ? 'Obligatoire' : 'Optionnel';
        })(),
        icon: Tags
      }
    ];

    // NOTE: Le rechargement de portefeuille n'est plus sélectionnable manuellement au guichet
    // pour des raisons de prudence et d'audit; il s'opère automatiquement via les passerelles (MonCash/NatCash/Tranzak).

    if (selectedStudent?.adHocCampaigns && Array.isArray(selectedStudent.adHocCampaigns)) {
      selectedStudent.adHocCampaigns.forEach((c: any) => {
        const campCurrency = c.currency || 'HTG';
        opts.push({
          value: `ADHOC_${c.id}`,
          label: `Campagne : ${c.name}`,
          badge: campCurrency === 'USD'
            ? `$${c.amount?.toLocaleString() || 0} USD`
            : `${c.amount?.toLocaleString() || 0} ${campCurrency}`,
          icon: Sparkles
        });
      });
    }

    return opts;
  }, [selectedStudent, terminology.tuition, schoolDetails, school]);

  const paymentMethodOptions: SelectOption[] = useMemo(() => {
    const isWalletActive = isWalletPaymentActive(schoolDetails || school);
    const bal = currency === 'USD' ? (selectedStudent?.wallet_balance_usd || 0) : (selectedStudent?.wallet_balance_htg || 0);
    const opts: SelectOption[] = activePaymentMethods
      .filter(m => isWalletActive || (m.code !== 'Portefeuille' && m.id !== 'PORTEFEUILLE'))
      .map(m => {
        const isPortefeuille = m.code === 'Portefeuille' || m.id === 'PORTEFEUILLE';
        return {
          value: m.code,
          label: m.name,
          badge: isPortefeuille && selectedStudent ? `${bal.toLocaleString()} ${currency === 'USD' ? '$' : 'G'}` : undefined,
          icon: m.code === 'MonCash' ? Zap : m.code === 'Chèque' || m.code === 'Dépôt Bancaire' ? Building2 : isPortefeuille ? Wallet : CreditCard
        };
      });

    if (isWalletActive && feeType !== 'CREDIT_PORTEFEUILLE' && !opts.some(o => o.value === 'Portefeuille')) {
      opts.push({
        value: 'Portefeuille',
        label: 'Portefeuille / Avoir élève',
        badge: selectedStudent ? `${bal.toLocaleString()} ${currency === 'USD' ? '$' : 'G'}` : undefined,
        icon: Wallet
      });
    }

    return opts;
  }, [activePaymentMethods, feeType, currency, selectedStudent, schoolDetails, school]);

  const hasUSDFees = useMemo(() => {
    if (!selectedStudent || !selectedStudent.plan) return false;
    const hasPlanUSD = (
      Number(selectedStudent.plan.tuition_fee_usd || 0) > 0 ||
      Number(selectedStudent.plan.inscription_fee_usd || 0) > 0 ||
      Number(selectedStudent.plan.reenrollment_fee_usd || 0) > 0 ||
      (selectedStudent.plan.is_misc_mandatory && Number(selectedStudent.plan.misc_fee_usd || 0) > 0)
    );
    const hasAdHocUSD = selectedStudent.adHocCampaigns?.some((c: any) => c.currency === 'USD');
    return hasPlanUSD || hasAdHocUSD;
  }, [selectedStudent]);

  // Détermine la devise native du type de frais actif
  const getActiveFeeTypeCurrency = useCallback((): 'HTG' | 'USD' => {
    if (!selectedStudent) return 'HTG';
    if (feeType.startsWith('ADHOC_')) {
      const campaignId = feeType.replace('ADHOC_', '');
      const campaign = selectedStudent.adHocCampaigns?.find((c: any) => c.id === campaignId);
      return campaign?.currency === 'USD' ? 'USD' : 'HTG';
    } else if (feeType === 'INSCRIPTION') {
      return ((selectedStudent.inscriptionUSD || 0) > 0 && (selectedStudent.inscriptionNativeHTG || 0) === 0) ? 'USD' : 'HTG';
    } else if (feeType === 'DIVERS') {
      return ((selectedStudent.miscUSD || 0) > 0 && (selectedStudent.miscNativeHTG || 0) === 0) ? 'USD' : 'HTG';
    } else if (feeType === 'CREDIT_PORTEFEUILLE') {
      return (hasUSDFees || (selectedStudent.wallet_balance_usd && selectedStudent.wallet_balance_usd > 0)) ? 'USD' : 'HTG';
    } else {
      return ((selectedStudent.scolariteUSD || 0) > 0 && Number(selectedStudent.plan?.tuition_fee || 0) === 0) ? 'USD' : 'HTG';
    }
  }, [selectedStudent, feeType, hasUSDFees]);

  // Indique si le frais actif est originairement fixé en Dollars (USD)
  const isCurrentFeeNativeUSD = useMemo(() => {
    if (!selectedStudent) return false;
    if (feeType === 'CREDIT_PORTEFEUILLE') {
      return Boolean(hasUSDFees || (selectedStudent.wallet_balance_usd && selectedStudent.wallet_balance_usd > 0));
    }
    return getActiveFeeTypeCurrency() === 'USD';
  }, [selectedStudent, feeType, hasUSDFees, getActiveFeeTypeCurrency]);

  // Options de devises disponibles pour l'encaissement
  // RÈGLE MÉTIER : 
  // - Si le frais est en Gourdes (devise principale) : seule la Gourde (HTG) est autorisée.
  // - Si le frais est en Dollars : peut être réglé avec les 2 devises (USD ou HTG au taux de change du jour).
  const currencyOptions: SelectOption[] = useMemo(() => {
    // 1. Frais fixé en Gourdes (HTG) : restriction stricte à la Gourde
    if (!isCurrentFeeNativeUSD && feeType !== 'CREDIT_PORTEFEUILLE') {
      return [
        { 
          value: 'HTG', 
          label: 'Gourdes (HTG)', 
          description: 'Devise Principale',
          icon: Banknote 
        }
      ];
    }

    // 2. Frais fixé en Dollars (USD) ou Portefeuille bidevise
    const methodSupported = currentMethodConfig?.supported_currencies;
    
    // Si la méthode restreint expressément (ex: MonCash = HTG uniquement)
    if (paymentMethod === 'MonCash' || (methodSupported && methodSupported.length === 1 && methodSupported[0] === 'HTG')) {
      return [
        { 
          value: 'HTG', 
          label: 'Gourdes (HTG)', 
          description: isCurrentFeeNativeUSD ? `Converti à ${currentExchangeRate} HTG/$` : 'Devise Principale',
          icon: Banknote 
        }
      ];
    }

    if (methodSupported && methodSupported.length === 1 && methodSupported[0] === 'USD') {
      return [
        { 
          value: 'USD', 
          label: 'Dollars (USD)', 
          description: 'Devise du tarif',
          icon: Banknote 
        }
      ];
    }

    // Proposer les 2 devises prévues pour un frais libellé en dollars :
    return [
      { 
        value: 'USD', 
        label: 'Dollars (USD)', 
        description: 'Devise d\'origine du frais',
        icon: Banknote 
      },
      { 
        value: 'HTG', 
        label: 'Gourdes (HTG)', 
        description: `Converti à ${currentExchangeRate} HTG/$`,
        icon: Banknote 
      }
    ];
  }, [isCurrentFeeNativeUSD, feeType, currentMethodConfig, paymentMethod, currentExchangeRate]);

  const bankOptions: SelectOption[] = useMemo(() => {
    const banks = schoolDetails?.global_settings?.banks;
    if (banks && Array.isArray(banks) && banks.length > 0) {
      return banks.map((b: string) => ({
        value: b,
        label: b,
        icon: Building2
      }));
    }
    return [];
  }, [schoolDetails]);

  // Double-validation pour transactions sensibles du portefeuille (Wallet)
  const [showSuperiorAuthModal, setShowSuperiorAuthModal] = useState(false);
  const [superiorEmail, setSuperiorEmail] = useState('');
  const [superiorPassword, setSuperiorPassword] = useState('');
  const [isValidatingSuperior, setIsValidatingSuperior] = useState(false);
  const [superiorAuthError, setSuperiorAuthError] = useState<string | null>(null);
  const [authorizedSuperiorName, setAuthorizedSuperiorName] = useState<string | null>(null);
  const [isClosureModalOpen, setIsClosureModalOpen] = useState(false);

  const isSuperior = user?.is_super_admin || ['SUPER_ADMIN', 'SCHOOL_ADMIN', 'DIRECTOR'].includes(user?.role);

  const hasUnsavedChanges = (!!selectedStudent || !!montantReel || !!referenceNumber) && !showReceipt;
  useUnsavedChanges(hasUnsavedChanges);

  // Vérification de la référence en temps réel
  const verifyReference = async (ref: string, currentBank: string = '') => {
    const requiresRef = currentMethodConfig?.requires_reference ?? (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire' || paymentMethod === 'MonCash');
    if (!ref || !user?.school_id || !requiresRef) {
      setRefError(null);
      return;
    }
    if (isBrowserStrictlyOffline()) {
      setRefError(null);
      return;
    }
    setIsCheckingRef(true);
    try {
      let paymentsQuery = supabase
        .from('payments')
        .select('id')
        .eq('school_id', user.school_id)
        .eq('reference_number', ref);

      const requiresBank = currentMethodConfig?.requires_bank ?? (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire');
      if (requiresBank && currentBank) {
        paymentsQuery = paymentsQuery.eq('bank_name', currentBank);
      }

      const { data, error } = await paymentsQuery.limit(1);
      
      if (error) {
        console.error("verifyReference error (payments):", error);
      }

      if (data && data.length > 0) {
        setRefError(`Ce numéro de ${paymentMethod === 'Chèque' ? 'chèque' : paymentMethod === 'MonCash' ? 'transaction' : 'bordereau / référence'} existe déjà pour cette banque.`);
      } else {
        let supplyQuery = supabase
          .from('school_supplies')
          .select('id')
          .eq('school_id', user.school_id)
          .eq('reference_number', ref);
          
        if (requiresBank && currentBank) {
          supplyQuery = supplyQuery.eq('bank_name', currentBank);
        }

        const { data: supplyData, error: supplyError } = await supplyQuery.limit(1);
          
        if (supplyError) {
          console.error("verifyReference error (supplies):", supplyError);
        }

        if (supplyData && supplyData.length > 0) {
          setRefError(`Ce numéro de ${paymentMethod === 'Chèque' ? 'chèque' : paymentMethod === 'MonCash' ? 'transaction' : 'bordereau / référence'} existe déjà (Boutique) pour cette banque.`);
        } else {
          setRefError(null);
        }
      }
    } catch (e: any) {
      console.error("verifyReference error:", e);
      if (e?.message && !isTransientNetworkError(e)) {
        toast.error("Verif Error: " + e.message);
      }
    } finally {
      setIsCheckingRef(false);
    }
  };

  // Handle fee type change to enforce currency rules
  const handleFeeTypeChange = (newFeeType: string) => {
    // Rechargement au guichet interdit : les recharges s'effectuent exclusivement en ligne via MonCash / Natcash
    if (newFeeType === 'CREDIT_PORTEFEUILLE' || newFeeType === 'RECHARGE_PORTEFEUILLE') {
      toast.info("Le rechargement de portefeuille s'effectue en ligne via MonCash/Natcash depuis l'Espace Élève/Parent.");
      return;
    }
    setFeeType(newFeeType);
    
    // Automatically set currency based on the fee type's native plan currency
    if (selectedStudent) {
      let isUSD = false;
      if (newFeeType.startsWith('ADHOC_')) {
        const campaignId = newFeeType.replace('ADHOC_', '');
        const campaign = selectedStudent.adHocCampaigns?.find((c: any) => c.id === campaignId);
        isUSD = campaign?.currency === 'USD';
      } else if (newFeeType === 'INSCRIPTION') {
        isUSD = ((selectedStudent.inscriptionUSD || 0) > 0 && (selectedStudent.inscriptionNativeHTG || 0) === 0);
      } else if (newFeeType === 'DIVERS') {
        isUSD = ((selectedStudent.miscUSD || 0) > 0 && (selectedStudent.miscNativeHTG || 0) === 0);
      } else if (newFeeType === 'SCOLARITE') {
        isUSD = ((selectedStudent.scolariteUSD || 0) > 0 && Number(selectedStudent.plan?.tuition_fee || 0) === 0);
      }
      
      // RÈGLE MÉTIER : Si le frais est fixé en Gourdes, seule la Gourde est autorisée
      if (paymentMethod === 'MonCash' || !isUSD) {
        setCurrency('HTG');
      } else {
        setCurrency('USD');
      }
    }
  };

  // Synchronisation stricte de la devise lorsque l'élève, le type de frais ou le mode de paiement changent
  useEffect(() => {
    if (selectedStudent) {
      if (!isCurrentFeeNativeUSD && feeType !== 'CREDIT_PORTEFEUILLE') {
        setCurrency('HTG');
      } else if (paymentMethod === 'MonCash') {
        setCurrency('HTG');
      }
    }
  }, [selectedStudent?.id, feeType, isCurrentFeeNativeUSD, paymentMethod]);

  // Handle payment method change to enforce currency rules
  const handlePaymentMethodChange = (newMethod: string) => {
    setPaymentMethod(newMethod);
    setBankName('');
    setReferenceNumber('');
    setDepositDate(getLocalTodayString());
    const cfg = getPaymentMethodConfig(newMethod, schoolDetails || school);
    if (cfg?.supported_currencies && cfg.supported_currencies.length === 1) {
      setCurrency(cfg.supported_currencies[0]);
    } else if (newMethod === 'MonCash' || (!isCurrentFeeNativeUSD && feeType !== 'CREDIT_PORTEFEUILLE')) {
      setCurrency('HTG'); // MonCash est HTG uniquement, et les frais en Gourdes sont strictement en HTG
    }
  };

  const [contextRetryNonce, setContextRetryNonce] = useState(0);

  // 1. CHARGEMENT DU CONTEXTE UTILISATEUR & SESSION (cache-first + parallèle avec timeout)
  useEffect(() => {
    let active = true;

    const withContextTimeout = <T,>(promise: PromiseLike<T>, ms = 6500): Promise<T> => {
      let timer: ReturnType<typeof setTimeout>;
      return Promise.race([
        Promise.resolve(promise),
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), ms);
        }),
      ]).finally(() => clearTimeout(timer));
    };

    const fetchContext = async () => {
      const applyAcademicYears = (years: any[]) => {
        if (!years || years.length === 0) return;
        setAcademicYears(years);
        const activeYearFound = years.find(y => y.status === 'ACTIVE' || y.is_active) || years[0];
        setActiveYear(activeYearFound);

        if (!userSelectedYearRef.current) {
          const searchParams = new URLSearchParams(location.search);
          const requestedYearId = location.state?.academicYearId || searchParams.get('academicYearId') || searchParams.get('yearId');
          const preferredContextYearId =
            (requestedYearId && years.some(y => y.id === requestedYearId) ? requestedYearId : null) ||
            (selectedAcademicYearId && years.some(y => y.id === selectedAcademicYearId) ? selectedAcademicYearId : null) ||
            activeYearFound?.id ||
            '';
          if (preferredContextYearId) {
            setTargetYearId(prev => prev || preferredContextYearId);
          }
        }
      };

      const applyExchangeRates = (rateData: any[]) => {
        if (!rateData || rateData.length === 0) return;
        const sorted = [...rateData].sort((a, b) => {
          const dateA = new Date(a.effective_date || a.created_at || 0).getTime();
          const dateB = new Date(b.effective_date || b.created_at || 0).getTime();
          if (dateB !== dateA) return dateB - dateA;
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        });
        const nextRate = Number(sorted[0].rate_usd_to_htg || sorted[0].rate || 0);
        if (Number.isFinite(nextRate) && nextRate > 1) {
          setCurrentExchangeRate(nextRate);
        }
      };

      const loadContextOffline = async (): Promise<boolean> => {
        try {
          const cachedSchool = JSON.parse(localStorage.getItem(`edunova_cached_school_${user.school_id}`) || 'null');
          if (cachedSchool) setSchoolDetails(cachedSchool);
          else if (school) setSchoolDetails(school);
        } catch {}

        const [cachedRates, cachedYears] = await Promise.all([
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_exchange_rates`, user.id, user.school_id),
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_academic_years`, user.id, user.school_id),
        ]);
        if (!active) return false;
        if (cachedRates?.data) applyExchangeRates(cachedRates.data);
        if (cachedYears?.data) applyAcademicYears(cachedYears.data);
        return Boolean((cachedYears?.data && cachedYears.data.length > 0) || (cachedRates?.data && cachedRates.data.length > 0));
      };

      try {
        if (!user?.school_id) {
          setLoading(false);
          return;
        }

        setCashierName(user.full_name || '');

        // Hydratation immédiate depuis le cache chiffré local (<50ms)
        const hasCachedContext = await loadContextOffline();
        if (!active) return;
        if (hasCachedContext) {
          setLoading(false);
        } else {
          setLoading(true);
        }

        if (isEffectivelyOffline()) {
          setLoading(false);
          return;
        }

        const [schoolRes, rateRes, yearsRes] = await Promise.all([
          withContextTimeout(
            supabase
              .from('schools')
              .select('name, address, phone, logo_url, global_settings')
              .eq('id', user.school_id)
              .single(),
            6500
          ).catch((e) => ({ data: null, error: e })),
          withContextTimeout(
            supabase
              .from('exchange_rates')
              .select('*')
              .eq('school_id', user.school_id),
            6500
          ).catch((e) => ({ data: null, error: e })),
          withContextTimeout(
            supabase
              .from('academic_years')
              .select('*')
              .eq('school_id', user.school_id)
              .order('label', { ascending: false }),
            6500
          ).catch((e) => ({ data: null, error: e })),
        ]);

        if (!active) return;

        if (schoolRes.data) {
          setSchoolDetails(schoolRes.data);
        }

        if (rateRes.data && rateRes.data.length > 0) {
          applyExchangeRates(rateRes.data);
          void saveEncryptedRefCache(`ref_${user.school_id}_exchange_rates`, rateRes.data, user.id, user.school_id);
        }

        if (yearsRes.data && yearsRes.data.length > 0) {
          applyAcademicYears(yearsRes.data);
          void saveEncryptedRefCache(`ref_${user.school_id}_academic_years`, yearsRes.data, user.id, user.school_id);
        } else if (!hasCachedContext && yearsRes.error && isTransientNetworkError(yearsRes.error)) {
          await loadContextOffline();
        }
      } catch (err) {
        console.error("Context load error:", err);
        await loadContextOffline();
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchContext();

    const handleGlobalRetry = (e: Event) => {
      e.preventDefault();
      clearNetworkFailureWindow();
      setContextRetryNonce((n) => n + 1);
    };
    const handleAcademicYearUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user?.school_id && detail.schoolId !== user.school_id) return;
      userSelectedYearRef.current = false;
      if (detail?.activeYearId) {
        setTargetYearId(detail.activeYearId);
      }
      setContextRetryNonce((n) => n + 1);
    };
    window.addEventListener('edunova_retry_active_view', handleGlobalRetry);
    window.addEventListener('edunova_academic_year_updated', handleAcademicYearUpdated);

    return () => {
      active = false;
      window.removeEventListener('edunova_retry_active_view', handleGlobalRetry);
      window.removeEventListener('edunova_academic_year_updated', handleAcademicYearUpdated);
    };
  }, [user?.id, user?.school_id, contextRetryNonce, activeAcademicYear?.id, selectedAcademicYearId]);

  // 2. MOTEUR DE RECHERCHE ÉTUDIANTS (En ligne RPC + Fallback Hors-ligne Chiffré)
  useEffect(() => {
    const searchOfflineStudents = async () => {
      const cachedStudents = await loadEncryptedRefCache<any[]>(`ref_${user.school_id}_students`, user.id, user.school_id);
      const normalize = (s: string) =>
        (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const q = normalize(studentSearch.trim());
      const activeCampusFilter = resolveEffectiveCampusId(user, currentCampusId, campuses);

      let matches = (cachedStudents?.data || []).filter((s: any) => {
        if (activeCampusFilter && s.campus_id && s.campus_id !== activeCampusFilter) return false;
        const full = normalize(`${s.last_name || ''} ${s.first_name || ''} ${s.first_name || ''} ${s.last_name || ''} ${s.reference_number || ''} ${s.code || ''} ${s.matricule || ''}`);
        return full.includes(q);
      }).slice(0, 15).map((s: any) => {
        const formatted = formatStudentName(s.last_name, s.first_name);
        return {
          ...s,
          last_name: formatted.lastName,
          first_name: formatted.firstName,
          fullName: formatted.fullName,
          class: s.class?.name ? { name: s.class.name } : (s.class_name ? { name: s.class_name } : null),
          class_name: s.class?.name || s.class_name || ''
        };
      });

      setSearchResults(matches);
    };

    const controller = new AbortController();
    let active = true;

    const search = async () => {
      if (studentSearch.length < 2 || !user?.school_id) {
        if (active) setSearchResults([]);
        return;
      }
      if (active) setIsSearching(true);
      try {
        if (isBrowserStrictlyOffline()) {
          await searchOfflineStudents();
          return;
        }

        const { data, error } = await supabase
          .rpc('search_students_accent_insensitive', {
            p_school_id: user.school_id,
            p_query: studentSearch,
            p_limit: 15,
            p_campus_id: resolveEffectiveCampusId(user, currentCampusId, campuses)
          })
          .abortSignal(controller.signal);

        if (!active || controller.signal.aborted) return;

        if (error) {
          if (isTransientNetworkError(error)) {
            console.warn("Recherche élève : réseau lent, bascule sur le cache local.");
            await searchOfflineStudents();
          } else {
            console.error("Search error:", error);
          }
          return;
        }

        // Map RPC results to match expected structure if necessary
        let mappedData = data?.map((s: any) => {
          const formatted = formatStudentName(s.last_name, s.first_name);
          return {
            ...s,
            last_name: formatted.lastName,
            first_name: formatted.firstName,
            fullName: formatted.fullName,
            class: s.class_name ? { name: s.class_name } : null
          };
        });

        const effectiveSearchCampus = resolveEffectiveCampusId(user, currentCampusId, campuses);
        if (effectiveSearchCampus) { mappedData = (mappedData || []).filter((s: any) => s.campus_id === effectiveSearchCampus); }

        if (active) setSearchResults(mappedData || []);
      } catch (err: any) {
        if (!active || controller.signal.aborted || err?.name === 'AbortError') return;
        if (isTransientNetworkError(err)) {
          console.warn("Recherche élève : délai réseau dépassé, utilisation du cache local.");
        } else {
          console.error("Search exception:", err);
        }
        await searchOfflineStudents();
      } finally {
        if (active) setIsSearching(false);
      }
    };
    const timer = setTimeout(search, 300);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [studentSearch, user?.school_id, user?.id, currentCampusId]);

  // 3. AUDIT APPROFONDI DU DOSSIER FINANCIER DE L'ÉLÈVE
  const auditStudentDossierInDepth = useCallback(async (
    studentData: any,
    targetYearId: string,
    currentEnrollment: any,
    priorEnrollments: any[],
    allPayments: any[],
    currentPlan: any,
    currentCampaigns: any[],
    expectedSeq?: number
  ) => {
    setLoadingDebt(true);
    try {
      setAllStudentTransactions(allPayments || []);

      // 1. Session courante / ciblée
      const isEnrolledCurrent = Boolean(currentEnrollment);
      const targetYearObjForPrior =
        academicYears.find(y => y.id === targetYearId) ||
        currentEnrollment?.academic_year ||
        activeYear;
      const parseStartYr = (lbl?: string) => {
        const m = String(lbl || '').match(/(\d{4})/);
        return m ? parseInt(m[1], 10) : 0;
      };
      const parseStartTs = (yr?: any) => {
        if (!yr?.start_date) return 0;
        const t = new Date(yr.start_date).getTime();
        return Number.isFinite(t) ? t : 0;
      };
      const targetStartYr = parseStartYr(targetYearObjForPrior?.label);
      const targetStartTs = parseStartTs(targetYearObjForPrior);
      const strictlyPriorEnrollments = (priorEnrollments || []).filter((e: any) => {
        if (e.academic_year?.status === 'FUTURE') return false;
        if (e.academic_year_id === targetYearId) return false;
        const enrStart = parseStartYr(e.academic_year?.label);
        if (targetStartYr > 0 && enrStart > 0) return enrStart < targetStartYr;
        const enrTs = parseStartTs(e.academic_year);
        if (targetStartTs > 0 && enrTs > 0) return enrTs < targetStartTs;
        return true;
      });
      const currentYearLabel = targetYearObjForPrior?.label || 'Session Active';
      const currentClassName = currentEnrollment?.class?.name || studentData.class?.name || (isEnrolledCurrent ? 'Classe assignée' : 'Non assignée (Régularisation)');
      const currentLevel = currentEnrollment?.class?.level || studentData.class?.level || 'N/A';

      const hasPrior = strictlyPriorEnrollments.length > 0 || Boolean(studentData.has_previous_enrollment);
      
      // Paiements et ventilation pour la session active ciblée
      const isAdmissionPayment = (p: any) => {
        const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
        return s.includes('inscri') || s.includes('admiss') || s.includes('reinscri') || s.includes('réinscri') || s.includes('entree') || s.includes('entrée');
      };
      const isMiscPayment = (p: any) => {
        const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
        return s.includes('divers') || s.includes('misc');
      };

      const isPaymentInYrWin = (p: any, yr?: any) => {
        const startStr = yr?.start_date ? String(yr.start_date).substring(0, 10) : null;
        const endStr = yr?.end_date ? String(yr.end_date).substring(0, 10) : null;
        if (!startStr && !endStr) return false;
        const rawDate = p.created_at || p.payment_date || p.date || p.created_date;
        if (!rawDate) return false;
        const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
        if (isNaN(d.getTime())) return false;
        const pDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (startStr && pDate < startStr) return false;
        if (endStr && pDate > endStr) return false;
        return true;
      };
      const getEffectivePayYearId = (p: any) => {
        const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
        return pCamp?.academic_year_id || p?.academic_year_id || null;
      };

      const curPayments = (allPayments || []).filter((p: any) => {
        const effYr = getEffectivePayYearId(p);
        if (effYr) return effYr === targetYearId;
        if (!hasPrior) return true;
        return isPaymentInYrWin(p, targetYearObjForPrior);
      }).filter((p: any) => {
        const ft = String(p.fee_type || '').toUpperCase();
        return isPaymentCompleted(p) && !isWalletDeposit(p) && ft !== 'FOURNITURE' && ft !== 'SUPPLIES';
      });

      const isCampPay = (p: any, campaignsList: any[] = currentCampaigns || []) => {
        const ft = String(p.fee_type || '').toUpperCase();
        const tp = String(p.type || '').toUpperCase();
        const text = `${p.rubrique || ''} ${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
        if (ft === 'CREDIT_PORTEFEUILLE' || tp === 'CREDIT_PORTEFEUILLE' || text.includes('portefeuille')) return false;
        if (p.ad_hoc_campaign_id || p.campaign_id || p.campaign?.id) return true;
        if (ft === 'AD_HOC' || ft === 'CAMPAGNE' || ft === 'CAMPAIGN') return true;
        if (text.includes('campagne') || text.includes('parascolaire') || text.includes('adhoc') || text.includes('ad-hoc')) return true;
        return (campaignsList || []).some((c: any) => {
          const camp = c.campaign ? (Array.isArray(c.campaign) ? c.campaign[0] : c.campaign) : c;
          const cName = String(camp?.name || c.name || '').trim().toLowerCase();
          const cType = String(camp?.type || '').trim().toLowerCase();
          return Boolean(
            cName && (
              text.includes(cName) ||
              (cName.includes('assurance') && text.includes('assurance')) ||
              (cType && cType !== 'autre' && text.includes(cType))
            )
          );
        });
      };

      const curCampaignPayments = curPayments.filter(p => isCampPay(p));
      const curAdmPayments = curPayments.filter(p => !isCampPay(p) && isAdmissionPayment(p));
      const curMiscPayments = curPayments.filter(p => !isCampPay(p) && !isAdmissionPayment(p) && isMiscPayment(p));
      const curTuitionPayments = curPayments.filter(p => !isCampPay(p) && !isAdmissionPayment(p) && !isMiscPayment(p));

      const curAdmHTG = currentPlan ? (hasPrior ? Number(currentPlan.reenrollment_fee ?? 0) : Number(currentPlan.inscription_fee ?? 0)) : 0;
      const curAdmUSD = currentPlan ? (hasPrior ? Number(currentPlan.reenrollment_fee_usd ?? 0) : Number(currentPlan.inscription_fee_usd ?? 0)) : 0;
      const curMiscHTG = currentPlan && currentPlan.is_misc_mandatory ? Number(currentPlan.misc_fee_htg || 0) : 0;
      const curMiscUSD = currentPlan && currentPlan.is_misc_mandatory ? Number(currentPlan.misc_fee_usd || 0) : 0;
      const curTuitionAddition = Number(currentEnrollment?.tuition_addition || 0);
      const curYearScope = getAcademicYearScope(academicYears, targetYearObjForPrior);
      const curTotalDiscount = getStudentYearDiscount({
        student: studentData,
        enrollment: currentEnrollment,
        yearScope: curYearScope,
        targetYearId,
        schoolGlobalSettings: (school as any)?.global_settings,
      }).amount;
      const curBaseTuitionHTG = currentPlan
        ? Number((studentData.is_foreign && currentPlan.foreign_tuition_fee ? currentPlan.foreign_tuition_fee : currentPlan.tuition_fee) || 0)
        : 0;
      const curTuitionHTG = curBaseTuitionHTG + curTuitionAddition;
      const curTuitionUSD = currentPlan ? Number(currentPlan.tuition_fee_usd || 0) : 0;

      const curAdmBal = computeFeeCategoryBalance(curAdmHTG, curAdmUSD, curAdmPayments, currentExchangeRate);
      const curMiscBal = computeFeeCategoryBalance(curMiscHTG, curMiscUSD, curMiscPayments, currentExchangeRate);
      const curTuitionBal = computeFeeCategoryBalance(curTuitionHTG, curTuitionUSD, curTuitionPayments, currentExchangeRate, curTotalDiscount);

      const curAdHocPaid = curCampaignPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || (p.currency === 'USD' ? p.amount * currentExchangeRate : p.amount) || 0), 0);
      let curAdHocDue = (currentCampaigns || []).reduce((acc: number, c: any) => {
        const amt = Number(c.amount || 0);
        return acc + (c.currency === 'USD' ? amt * currentExchangeRate : amt);
      }, 0);
      if (curAdHocDue === 0 && curAdHocPaid > 0) {
        curAdHocDue = curAdHocPaid;
      }

      const curAdHocRemaining = Math.max(0, curAdHocDue - curAdHocPaid);
      const curSessionTotalDue = curAdmBal.effectiveDueHTG + curMiscBal.effectiveDueHTG + curTuitionBal.effectiveDueHTG + curAdHocDue;
      const curSessionTotalPaid = curAdmBal.paidHTGEquiv + curMiscBal.paidHTGEquiv + curTuitionBal.paidHTGEquiv + curAdHocPaid;
      const curSessionRemaining = curAdmBal.remainingHTGEquiv + curMiscBal.remainingHTGEquiv + curTuitionBal.remainingHTGEquiv + curAdHocRemaining;
      const curNetSessionDiff = curSessionTotalDue - curSessionTotalPaid;
      const curNetRemaining = Math.min(Math.round(curSessionRemaining), Math.max(0, Math.round(curNetSessionDiff)));
      const curEffectiveRemaining = curAdHocRemaining > 0
        ? Math.max(Math.round(curAdHocRemaining), curNetRemaining)
        : curNetRemaining;
      const curSolvent = curEffectiveRemaining <= 50;
      const curTrueRemaining = curSolvent ? 0 : curEffectiveRemaining;

      const currentSessionDetail: SessionAuditDetail = {
        academicYearId: targetYearId,
        academicYearLabel: currentYearLabel,
        className: currentClassName,
        level: currentLevel,
        isCurrentSession: true,
        isFutureSession: targetYearObjForPrior?.status === 'FUTURE',
        isEnrolled: isEnrolledCurrent,
        inscriptionDue: curAdmBal.effectiveDueHTG,
        inscriptionPaid: curAdmBal.paidHTGEquiv,
        inscriptionRemaining: curAdmBal.remainingHTGEquiv,
        inscriptionIsPaid: curAdmBal.isPaid,
        miscDue: curMiscBal.effectiveDueHTG,
        miscPaid: curMiscBal.paidHTGEquiv,
        miscRemaining: curMiscBal.remainingHTGEquiv,
        tuitionDue: curTuitionBal.effectiveDueHTG,
        tuitionPaid: curTuitionBal.paidHTGEquiv,
        tuitionRemaining: curTuitionBal.remainingHTGEquiv,
        adHocDue: curAdHocDue,
        adHocPaid: curAdHocPaid,
        adHocRemaining: Math.max(0, curAdHocDue - curAdHocPaid),
        totalDue: Math.round(curSessionTotalDue),
        totalPaid: Math.round(curSessionTotalPaid),
        remainingDebt: curTrueRemaining,
        isSolvent: curSolvent
      };

      // Règle d'or : Si l'élève n'a AUCUNE inscription antérieure (0 session précédente),
      // il ne peut en aucun cas avoir d'arriérés de sessions antérieures !
      if (!priorEnrollments || priorEnrollments.length === 0) {
        setGlobalDebt(0);
        setDossierAuditSessions([currentSessionDetail]);
        return;
      }

      // 2. Audit rigoureux et exhaustif de chaque session antérieure ou future
      const sessionAudits: SessionAuditDetail[] = [];
      let cumulativePastDebt = 0;
      const targetYearObj = targetYearObjForPrior;

      // Préchargement groupé (Batch) pour éliminer le goulot d'étranglement des requêtes en boucle
      const priorClassIds = priorEnrollments.map((e: any) => e.class_id).filter(Boolean);
      const priorYearIds = priorEnrollments.map((e: any) => e.academic_year_id).filter(Boolean);

      const [batchPlansRes, batchAdHocRes] = await Promise.all([
        (priorClassIds.length > 0 && priorYearIds.length > 0)
          ? supabase
              .from('fee_plans')
              .select('*')
              .eq('school_id', user.school_id)
              .in('class_id', priorClassIds)
              .in('academic_year_id', priorYearIds)
          : Promise.resolve({ data: [] }),
        supabase
          .from('student_ad_hoc_fees')
          .select('campaign_id, custom_amount, campaign:ad_hoc_campaigns(id, name, amount, currency, academic_year_id)')
          .eq('school_id', user.school_id)
          .eq('student_id', studentData.id)
      ]);

      const allPriorPlans = (batchPlansRes as any)?.data || [];
      const pastAdHocFees = (batchAdHocRes as any)?.data || [];

      for (const enr of priorEnrollments) {
        const yearLabel = enr.academic_year?.label || 'Session Antérieure';
        const clsName = enr.class?.name || 'Classe Historique';
        const lvl = enr.class?.level || 'N/A';
        const enrYearStatus = enr.academic_year?.status;

        // Détection formelle d'une session FUTURE (en préparation) ou ultérieure à la session ciblée vs session PASSÉE (archive)
        let isFutureSession = false;
        if (enrYearStatus === 'FUTURE') {
          isFutureSession = true;
        } else {
          const targetStart = parseStartYr(targetYearObj?.label);
          const enrStart = parseStartYr(enr.academic_year?.label);
          if (targetStart > 0 && enrStart > 0) {
            if (enrStart > targetStart) {
              isFutureSession = true;
            }
          } else {
            const targetTs = parseStartTs(targetYearObj);
            const enrTs = parseStartTs(enr.academic_year);
            if (targetTs > 0 && enrTs > targetTs) {
              isFutureSession = true;
            }
          }
        }

        // Plan tarifaire de la session passée récupéré instantanément depuis le cache en mémoire
        const pastPlan: any = allPriorPlans.find((p: any) => p.class_id === enr.class_id && p.academic_year_id === enr.academic_year_id) ||
                             allPriorPlans.find((p: any) => p.class_id === enr.class_id) || null;

        // Paiements passés pour cette session (priorité à l'année de la campagne si le reçu est lié à une campagne)
        const pastPayments = (allPayments || []).filter((p: any) => {
          const effYr = getEffectivePayYearId(p);
          if (effYr) return effYr === enr.academic_year_id;
          return false;
        }).filter((p: any) => {
          const ft = String(p.fee_type || '').toUpperCase();
          return isPaymentCompleted(p) && !isWalletDeposit(p) && ft !== 'FOURNITURE' && ft !== 'SUPPLIES';
        });

        // Frais ad-hoc passés filtrés et dédoublonnés en mémoire
        let pastAdHocDue = 0;
        let pastAdHocPaid = 0;
        let relevantPastAdHocs: any[] = [];
        if (pastAdHocFees && pastAdHocFees.length > 0) {
          const dedupPastMap = new Map<string, any>();
          (pastAdHocFees as any[]).forEach((f: any) => {
            const camp = Array.isArray(f.campaign) ? f.campaign[0] : f.campaign;
            if (camp?.academic_year_id !== enr.academic_year_id) return;
            const cid = String(f.campaign_id || camp?.id || f.id);
            if (!dedupPastMap.has(cid)) dedupPastMap.set(cid, f);
          });
          relevantPastAdHocs = Array.from(dedupPastMap.values());
          for (const f of relevantPastAdHocs) {
            const camp = Array.isArray(f.campaign) ? f.campaign[0] : f.campaign;
            const cAmt = (f.custom_amount !== null && f.custom_amount !== undefined) ? Number(f.custom_amount) : Number(camp?.amount || 0);
            const cCurr = camp?.currency || 'HTG';
            const dueHTG = cCurr === 'USD' ? cAmt * (currentExchangeRate || 135) : cAmt;
            pastAdHocDue += dueHTG;
          }
        }

        const pastAdmHTG = pastPlan ? Number(pastPlan.inscription_fee || pastPlan.reenrollment_fee || 0) : 0;
        const pastAdmUSD = pastPlan ? Number(pastPlan.inscription_fee_usd || pastPlan.reenrollment_fee_usd || 0) : 0;
        const pastMiscHTG = pastPlan && pastPlan.is_misc_mandatory ? Number(pastPlan.misc_fee_htg || 0) : 0;
        const pastMiscUSD = pastPlan && pastPlan.is_misc_mandatory ? Number(pastPlan.misc_fee_usd || 0) : 0;
        const pastTuitionAddition = Number(enr.tuition_addition || 0);
        const pastYrObj = academicYears.find(y => y.id === enr.academic_year_id) || enr.academic_year || null;
        const pastYrScope = getAcademicYearScope(academicYears, pastYrObj);
        const pastTotalDiscount = getStudentYearDiscount({
          student: studentData,
          enrollment: enr,
          yearScope: pastYrScope,
          targetYearId: enr.academic_year_id,
          schoolGlobalSettings: (school as any)?.global_settings,
        }).amount;
        const pastTuitionHTG = pastPlan ? (Number(pastPlan.tuition_fee || 0) + pastTuitionAddition) : pastTuitionAddition;
        const pastTuitionUSD = pastPlan ? Number(pastPlan.tuition_fee_usd || 0) : 0;

        const isAdmissionPayment = (p: any) => {
          const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
          return s.includes('inscri') || s.includes('admiss') || s.includes('reinscri') || s.includes('réinscri') || s.includes('entree') || s.includes('entrée');
        };
        const isMiscPayment = (p: any) => {
          const s = `${p.fee_type || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''}`.toLowerCase();
          return s.includes('divers') || s.includes('misc');
        };

        const pastCampaignPayments = pastPayments.filter(p => isCampPay(p, relevantPastAdHocs));
        const pastAdmPayments = pastPayments.filter(p => !isCampPay(p, relevantPastAdHocs) && isAdmissionPayment(p));
        const pastMiscPayments = pastPayments.filter(p => !isCampPay(p, relevantPastAdHocs) && !isAdmissionPayment(p) && isMiscPayment(p));
        const pastTuitionPayments = pastPayments.filter(p => !isCampPay(p, relevantPastAdHocs) && !isAdmissionPayment(p) && !isMiscPayment(p));

        const pastAdmBal = computeFeeCategoryBalance(pastAdmHTG, pastAdmUSD, pastAdmPayments, currentExchangeRate);
        const pastMiscBal = computeFeeCategoryBalance(pastMiscHTG, pastMiscUSD, pastMiscPayments, currentExchangeRate);
        const pastTuitionBal = computeFeeCategoryBalance(pastTuitionHTG, pastTuitionUSD, pastTuitionPayments, currentExchangeRate, pastTotalDiscount);
        pastAdHocPaid = pastCampaignPayments.reduce((acc, p) => {
          const htgEq = Number(p.amount_htg_equivalent || 0);
          if (htgEq > 0) return acc + htgEq;
          const raw = Number(p.amount || 0);
          return acc + (p.currency === 'USD' && raw <= 2000 ? raw * (Number(p.exchange_rate_applied) || currentExchangeRate || 135) : raw);
        }, 0);

        const sessionTotalDue = pastAdmBal.effectiveDueHTG + pastMiscBal.effectiveDueHTG + pastTuitionBal.effectiveDueHTG + pastAdHocDue;
        const sessionTotalPaid = pastAdmBal.paidHTGEquiv + pastMiscBal.paidHTGEquiv + pastTuitionBal.paidHTGEquiv + pastAdHocPaid;
        const rawCatRemaining = pastAdmBal.remainingHTGEquiv + pastMiscBal.remainingHTGEquiv + pastTuitionBal.remainingHTGEquiv + Math.max(0, pastAdHocDue - pastAdHocPaid);
        const netSessionDiff = sessionTotalDue - sessionTotalPaid;
        const isSolvent = rawCatRemaining <= 50 || netSessionDiff <= 50;
        const trueRemaining = isSolvent ? 0 : Math.min(Math.round(rawCatRemaining), Math.max(0, Math.round(netSessionDiff)));

        // Seules les sessions ANTÉRIEURES (passées) génèrent des arriérés historiques !
        // Une session FUTURE (en préparation) n'est jamais une dette échue / arriérée.
        if (!isFutureSession) {
          cumulativePastDebt += trueRemaining;
        }

        sessionAudits.push({
          academicYearId: enr.academic_year_id,
          academicYearLabel: yearLabel,
          className: clsName,
          level: lvl,
          isCurrentSession: false,
          isFutureSession,
          isEnrolled: true,
          inscriptionDue: pastAdmBal.effectiveDueHTG,
          inscriptionPaid: pastAdmBal.paidHTGEquiv,
          inscriptionRemaining: pastAdmBal.remainingHTGEquiv,
          inscriptionIsPaid: pastAdmBal.isPaid,
          miscDue: pastMiscBal.effectiveDueHTG,
          miscPaid: pastMiscBal.paidHTGEquiv,
          miscRemaining: pastMiscBal.remainingHTGEquiv,
          tuitionDue: pastTuitionBal.effectiveDueHTG,
          tuitionPaid: pastTuitionBal.paidHTGEquiv,
          tuitionRemaining: pastTuitionBal.remainingHTGEquiv,
          adHocDue: pastAdHocDue,
          adHocPaid: pastAdHocPaid,
          adHocRemaining: Math.max(0, pastAdHocDue - pastAdHocPaid),
          totalDue: Math.round(sessionTotalDue),
          totalPaid: Math.round(sessionTotalPaid),
          remainingDebt: trueRemaining,
          isSolvent: enrYearStatus === 'FUTURE' ? true : isSolvent
        });
      }

      if (expectedSeq !== undefined && expectedSeq !== loadDetailsSeqRef.current) return;
      setDossierAuditSessions([currentSessionDetail, ...sessionAudits]);
      setGlobalDebt(cumulativePastDebt);
    } catch (err) {
      console.error("Erreur lors de l'audit approfondi du dossier:", err);
      if (expectedSeq === undefined || expectedSeq === loadDetailsSeqRef.current) {
        setGlobalDebt(0);
      }
    } finally {
      if (expectedSeq === undefined || expectedSeq === loadDetailsSeqRef.current) {
        setLoadingDebt(false);
      }
    }
  }, [user?.school_id, currentExchangeRate, academicYears, activeYear]);

  // Audit global des dettes (Compatibilité & Sécurité Multi-Tenant)
  const auditGlobalSolvency = useCallback(async (studentId: string, excludeYearId?: string) => {
    // Si l'étudiant n'a pas d'autres inscriptions, dette = 0
    if (!selectedStudent?.otherEnrollments || selectedStudent.otherEnrollments.length === 0) {
      setGlobalDebt(0);
      return;
    }
    setLoadingDebt(true);
    try {
      const audit = await computeCertifiedStudentArrears({
        studentId,
        schoolId: user?.school_id,
        excludeYearId,
        exchangeRateFallback: currentExchangeRate
      });
      setGlobalDebt(audit.totalArrears);
    } catch (err) {
      console.error("Erreur Audit Solvabilité:", err);
    } finally {
      setLoadingDebt(false);
    }
  }, [user?.school_id, selectedStudent?.otherEnrollments, currentExchangeRate]);

  const loadStudentDetails = useCallback(async (studentId: string, yearId: string) => {
    if (!yearId) return;
    const currentSeq = ++loadDetailsSeqRef.current;
    lastLoadedExchangeRateRef.current = currentExchangeRate;
    setLoadingDebt(true);
    try {
      const isOfflineNow = isBrowserStrictlyOffline();
      let dbData: any = null;
      let allEnrollmentsData: any[] | null = null;
      let pData: any[] | null = null;
      let campaignsData: any[] | null = null;
      let assignmentsData: any[] | null = null;
      let offlinePlan: any = null;
      let usedOfflineFallback = isOfflineNow;

      if (!isOfflineNow) {
        const [
          { data: dData, error: dErr },
          { data: eData },
          { data: payData, error: pErr },
          { data: cData },
          { data: aData }
        ] = await Promise.all([
          supabase
            .from('students')
            .select('*, class:classes(id, name, level, campus_id)')
            .eq('school_id', user.school_id)
            .eq('id', studentId)
            .single(),
          supabase
            .from('enrollments')
            .select('class_id, academic_year_id, tuition_discount, tuition_addition, class:classes(id, name, level, campus_id), academic_year:academic_years(id, label, status, start_date)')
            .eq('school_id', user.school_id)
            .eq('student_id', studentId),
          supabase
            .from('payments')
            .select('*, campaign:ad_hoc_campaigns(id, name, academic_year_id)')
            .eq('student_id', studentId)
            .order('created_at', { ascending: false }),
          supabase
            .from('ad_hoc_campaigns')
            .select('id, name, amount, currency, campus_id, class_id')
            .eq('school_id', user.school_id)
            .eq('academic_year_id', yearId),
          supabase
            .from('student_ad_hoc_fees')
            .select('campaign_id, custom_amount')
            .eq('school_id', user.school_id)
            .eq('student_id', studentId)
        ]);

        if (dErr && isTransientNetworkError(dErr)) {
          usedOfflineFallback = true;
        } else {
          dbData = dData;
          allEnrollmentsData = eData;
          pData = payData;
          campaignsData = cData;
          assignmentsData = aData;
          if (pErr) {
            console.error("Erreur pErr payments:", pErr);
          }
          if (payData) {
            void saveEncryptedRefCache(`ref_${user.school_id}_student_payments_${studentId}`, payData, user.id, user.school_id);
          }
        }
      }

      if (usedOfflineFallback) {
        const [stCache, enrCache, fpCache, campCache, payCache] = await Promise.all([
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_students`, user.id, user.school_id),
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_enrollments`, user.id, user.school_id),
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_fee_plans`, user.id, user.school_id),
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_ad_hoc_campaigns`, user.id, user.school_id),
          loadEncryptedRefCache<any[]>(`ref_${user.school_id}_student_payments_${studentId}`, user.id, user.school_id),
        ]);
        dbData = (stCache?.data || []).find((s: any) => s.id === studentId) || null;
        allEnrollmentsData = (enrCache?.data || []).filter((e: any) => e.student_id === studentId);
        pData = payCache?.data || [];
        campaignsData = (campCache?.data || []).filter((c: any) => !c.academic_year_id || c.academic_year_id === yearId);
        assignmentsData = [];
        const matchedEnr = allEnrollmentsData.find((e: any) => e.academic_year_id === yearId);
        const effClass = matchedEnr?.class_id || dbData?.class_id;
        if (effClass && fpCache?.data) {
          offlinePlan =
            fpCache.data.find((fp: any) => fp.class_id === effClass && fp.academic_year_id === yearId) ||
            fpCache.data.find((fp: any) => fp.class_id === effClass) ||
            null;
        }
      }

      const data = dbData;
      
      if (data) {
        const formatted = formatStudentName(data.last_name, data.first_name);
        // Résolution immédiate des inscriptions
        let enrollment = null;
        let otherEnrollments: any[] = [];
        let allEnrollments: any[] = [];
        if (allEnrollmentsData && allEnrollmentsData.length > 0) {
          const parseEnrStartYear = (e: any) => {
            const m = String(e?.academic_year?.label || '').match(/(\d{4})/);
            return m ? parseInt(m[1], 10) : 0;
          };
          allEnrollments = [...allEnrollmentsData].sort((a, b) => parseEnrStartYear(a) - parseEnrStartYear(b));
          enrollment = allEnrollments.find((e: any) => e.academic_year_id === yearId) || null;
          otherEnrollments = allEnrollments.filter((e: any) => e.academic_year_id !== yearId);
        }

        const effectiveClassId = enrollment?.class_id || data.class_id;
        const effectiveClassName = enrollment?.class?.name || data.class?.name || `Registre ${terminology.academicYear.includes('Académique') ? 'Académique' : 'Scolaire'}`;
        const effectiveClassLevel = enrollment?.class?.level || data?.class?.level || 'N/A';
        const effectiveCampusId = enrollment?.class?.campus_id || data.campus_id || data?.class?.campus_id || null;

        let campusName = '';
        if (effectiveCampusId) {
          if (usedOfflineFallback) {
            try {
              const cachedCampuses = JSON.parse(localStorage.getItem(`edunova_cached_campuses_${user.school_id}`) || '[]');
              const foundC = cachedCampuses.find((c: any) => c.id === effectiveCampusId);
              if (foundC?.name) campusName = foundC.name;
            } catch {}
          } else {
            try {
              const { data: campusData } = await supabase
                .from('school_campuses')
                .select('name')
                .eq('id', effectiveCampusId)
                .maybeSingle();
              if (campusData) campusName = campusData.name;
            } catch(e) {}
          }
        }

        let plan = offlinePlan;
        if (!usedOfflineFallback && effectiveClassId) {
          try {
            const { data: planData, error: planError } = await supabase
              .from('fee_plans')
              .select('*')
              .eq('school_id', user.school_id)
              .eq('class_id', effectiveClassId)
              .eq('academic_year_id', yearId)
              .maybeSingle();
            
            if (planError && planError.code === '42703') {
              const fallback = await supabase.from('fee_plans')
                .select('*')
                .eq('school_id', user.school_id)
                .eq('class_id', effectiveClassId)
                .maybeSingle();
              plan = fallback.data;
            } else if (planData) {
              plan = planData;
            } else {
              // Si aucun barème pour cette année, fallback sur le dernier barème existant de la classe
              const { data: latestPlan } = await supabase.from('fee_plans')
                .select('*')
                .eq('school_id', user.school_id)
                .eq('class_id', effectiveClassId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
              plan = latestPlan;
            }
          } catch (e) {
            const fpCache = await loadEncryptedRefCache<any[]>(`ref_${user.school_id}_fee_plans`, user.id, user.school_id);
            plan = fpCache?.data?.find((fp: any) => fp.class_id === effectiveClassId) || null;
          }
        }

        let allStudentPayments: any[] = pData || [];

        // Calcul dynamique certifié du solde portefeuille élève (Recharges certifiées - Règlements effectués par portefeuille)
        const walletCredits = (allStudentPayments || []).filter((p: any) => isPaymentCompleted(p) && isWalletDeposit(p));
        const walletDebits = (allStudentPayments || []).filter((p: any) => isPaymentCompleted(p) && (
          p.payment_method === 'Portefeuille' ||
          (p.payment_method && String(p.payment_method).toLowerCase().includes('portefeuille')) ||
          (p.method && String(p.method).toLowerCase().includes('portefeuille'))
        ));
        const totalCredits = walletCredits.reduce((s: number, p: any) => s + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
        const totalDebits = walletDebits.reduce((s: number, p: any) => s + (Number(p.amount_htg_equivalent || p.amount) || 0), 0);
        let certifiedWalletHTG = (walletCredits.length > 0 || walletDebits.length > 0)
          ? Math.max(0, totalCredits - totalDebits)
          : Number(data.wallet_balance_htg || 0);

        // Synchronisation directe avec l'API Tranzak pour garantir la parité instantanée avec le Dossier Élève (uniquement en mode Cloud/En ligne)
        if (!usedOfflineFallback && !isLocalDeploymentMode() && !isBrowserStrictlyOffline()) {
          try {
            const studentFullName = `${data.first_name || ''} ${data.last_name || ''}`.trim();
            const session = (await supabase.auth.getSession()).data?.session;
            const token = session?.access_token;
            const syncRes = await fetch(`/api/tranzak/sync/${studentId}?schoolId=${user.school_id}&studentName=${encodeURIComponent(studentFullName)}`, {
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {})
              }
            });
            if (syncRes.ok) {
              const syncJson = await syncRes.json().catch(() => ({}));
              if (typeof syncJson?.new_balance === 'number') {
                certifiedWalletHTG = syncJson.new_balance;
              }
              if (Array.isArray(syncJson?.payments) && syncJson.payments.length > 0) {
                allStudentPayments = syncJson.payments;
                void saveEncryptedRefCache(`ref_${user.school_id}_student_payments_${studentId}`, allStudentPayments, user.id, user.school_id);
              }
            }
          } catch (syncErr) {
            console.warn('Tranzak sync notice in TuitionPaymentForm:', syncErr);
          }
        }

        if (currentSeq !== loadDetailsSeqRef.current) return;

        data.wallet_balance_htg = certifiedWalletHTG;

        // Mise à jour immédiate des transactions pour afficher la liste sans délai
        setAllStudentTransactions(allStudentPayments);

        const isCampaignPayment = (p: any) => {
          if (isWalletDeposit(p)) return false;
          const ft = String(p.fee_type || '').toUpperCase();
          const tp = String(p.type || '').toUpperCase();
          const text = `${p.rubrique || ''} ${p.nature || ''} ${p.label || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
          if (ft === 'CREDIT_PORTEFEUILLE' || tp === 'CREDIT_PORTEFEUILLE' || text.includes('portefeuille')) return false;
          const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
          if (p.ad_hoc_campaign_id || p.campaign_id || pCamp?.id) return true;
          if (ft === 'AD_HOC' || ft === 'CAMPAGNE' || ft === 'CAMPAIGN') return true;
          if (text.includes('campagne') || text.includes('parascolaire') || text.includes('adhoc') || text.includes('ad-hoc')) return true;
          return (campaignsData || []).some((c: any) => {
            const cName = String(c.name || '').trim().toLowerCase();
            return Boolean(cName && (text.includes(cName) || (cName.includes('assurance') && text.includes('assurance'))));
          });
        };
        const isAdmissionPayment = (p: any) => {
          const feeTypeStr = (p.fee_type || '').toLowerCase();
          const natureStr = (p.nature || '').toLowerCase();
          const typeStr = (p.type || '').toLowerCase();
          const descStr = (p.description || '').toLowerCase();
          return (
            feeTypeStr.includes('inscri') ||
            feeTypeStr.includes('admiss') ||
            feeTypeStr.includes('reinscri') ||
            feeTypeStr.includes('réinscri') ||
            natureStr.includes('inscri') ||
            natureStr.includes('admiss') ||
            natureStr.includes('reinscri') ||
            natureStr.includes('réinscri') ||
            natureStr.includes('entree') ||
            natureStr.includes('entrée') ||
            typeStr.includes('inscri') ||
            typeStr.includes('admiss') ||
            typeStr.includes('reinscri') ||
            typeStr.includes('réinscri') ||
            typeStr.includes('entree') ||
            typeStr.includes('entrée') ||
            descStr.includes('inscri') ||
            descStr.includes('admiss') ||
            descStr.includes('reinscri') ||
            descStr.includes('réinscri') ||
            Number(p.amount) === 3375 ||
            Number(p.amount_htg_equivalent) === 3375
          );
        };
        const isMiscPayment = (p: any) => {
          const feeTypeStr = (p.fee_type || '').toLowerCase();
          const natureStr = (p.nature || '').toLowerCase();
          const typeStr = (p.type || '').toLowerCase();
          const descStr = (p.description || '').toLowerCase();
          return (
            feeTypeStr.includes('divers') ||
            natureStr.includes('divers') ||
            typeStr.includes('divers') ||
            descStr.includes('divers')
          );
        };

        const parseStartYr = (lbl?: string) => {
          const m = String(lbl || '').match(/(\d{4})/);
          return m ? parseInt(m[1], 10) : 0;
        };
        const parseStartTs = (yr?: any) => {
          if (!yr?.start_date) return 0;
          const t = new Date(yr.start_date).getTime();
          return Number.isFinite(t) ? t : 0;
        };
        const targetYearObjForReturning =
          academicYears.find(y => y.id === yearId) ||
          allEnrollments.find((e: any) => e.academic_year_id === yearId)?.academic_year ||
          activeYear;
        const targetStartYr = parseStartYr(targetYearObjForReturning?.label);
        const targetStartTs = parseStartTs(targetYearObjForReturning);
        const strictlyPriorEnrollments = (otherEnrollments || []).filter((e: any) => {
          if (e.academic_year?.status === 'FUTURE') return false;
          if (e.academic_year_id === yearId) return false;
          const enrStart = parseStartYr(e.academic_year?.label);
          if (targetStartYr > 0 && enrStart > 0) return enrStart < targetStartYr;
          const enrTs = parseStartTs(e.academic_year);
          if (targetStartTs > 0 && enrTs > 0) return enrTs < targetStartTs;
          return true;
        });

        // Filtrer les paiements pour cette session académique sans fuite inter-sessions :
        // 1) Si le paiement est explicitement rattaché à yearId: OK
        // 2) Si le paiement est rattaché à une AUTRE session connue (enrollment concurrent ou autre année académique): EXCLURE
        // 3) Si le paiement n'a pas d'academic_year_id: attribuer uniquement si aucune autre session antérieure
        const belongsToKnownOtherYear = (pAcademicYearId?: string | null) => {
          if (!pAcademicYearId || pAcademicYearId === yearId) return false;
          if (otherEnrollments.some(e => e.academic_year_id === pAcademicYearId)) return true;
          if (academicYears.some(y => y.id === pAcademicYearId)) return true;
          return false;
        };

        const getPayEffYearId = (p: any) => {
          const pCamp = Array.isArray(p?.campaign) ? p.campaign[0] : p?.campaign;
          return pCamp?.academic_year_id || p?.academic_year_id || null;
        };

        const currentPayments = allStudentPayments.filter((p: any) => {
          const effYr = getPayEffYearId(p);
          if (effYr === yearId) return true;
          if (belongsToKnownOtherYear(effYr)) return false;

          if (isAdmissionPayment(p)) {
            if (!effYr) return strictlyPriorEnrollments.length === 0 || !!enrollment;
            return Boolean(enrollment);
          }

          if (!effYr) {
            if (strictlyPriorEnrollments.length === 0) return true;
            const startStr = targetYearObjForReturning?.start_date ? String(targetYearObjForReturning.start_date).substring(0, 10) : null;
            const endStr = targetYearObjForReturning?.end_date ? String(targetYearObjForReturning.end_date).substring(0, 10) : null;
            if (startStr || endStr) {
              const rawDate = p.created_at || p.payment_date || p.date || p.created_date;
              const d = rawDate ? new Date(rawDate) : null;
              if (d && !isNaN(d.getTime())) {
                const pDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                if ((!startStr || pDate >= startStr) && (!endStr || pDate <= endStr)) return true;
              }
            }
            return false;
          }

          return Boolean(enrollment);
        });
        
        const validPayments = (currentPayments || []).filter((p: any) => {
          const ft = String(p.fee_type || '').toUpperCase();
          return isPaymentCompleted(p) && !isWalletDeposit(p) && ft !== 'FOURNITURE' && ft !== 'SUPPLIES';
        });

        const admissionPayments = validPayments.filter(p => !isCampaignPayment(p) && isAdmissionPayment(p));
        const campaignPayments = validPayments.filter(p => isCampaignPayment(p));
        const miscPayments = validPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && isMiscPayment(p));
        const tuitionPayments = validPayments.filter(p => !isCampaignPayment(p) && !isAdmissionPayment(p) && !isMiscPayment(p));

        // Vérifier si l'étudiant a des inscriptions chronologiquement antérieures à yearId (Réinscription vs Inscription)
        // Une réinscription dans une session FUTURE n'est pas une inscription antérieure pour une session PASSÉE/ACTIVE.
        const isReturning = Boolean(
          strictlyPriorEnrollments.length > 0 ||
          data.has_previous_enrollment
        );
        const hasPreviousEnrollment = isReturning;
        
        const baseDueHTG = plan ? Number(plan.tuition_fee || 0) : 0;
        const baseDueUSD = plan ? Number(plan.tuition_fee_usd || 0) * currentExchangeRate : 0;
        const baseDue = baseDueHTG + baseDueUSD;

        const miscHTG = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_htg || 0) : 0;
        const miscUSD_val = plan && plan.is_misc_mandatory ? Number(plan.misc_fee_usd || 0) : 0;
        
        // Logique de frais d'entrée (Inscription vs Réinscription)
        const inscriptionHTG_val = plan 
          ? (hasPreviousEnrollment ? Number(plan.reenrollment_fee ?? 0) : Number(plan.inscription_fee ?? 0))
          : 0;
        const inscriptionUSD_val = plan 
          ? (hasPreviousEnrollment ? Number(plan.reenrollment_fee_usd ?? 0) : Number(plan.inscription_fee_usd ?? 0))
          : 0;

        // Calculs multi-devises rigoureux avec respect des règlements antérieurs
        const admissionBreakdown = computeFeeCategoryBalance(
          inscriptionHTG_val,
          inscriptionUSD_val,
          admissionPayments,
          currentExchangeRate
        );

        const miscBreakdown = computeFeeCategoryBalance(
          miscHTG,
          miscUSD_val,
          miscPayments,
          currentExchangeRate
        );

        const tuitionAddition = Number(enrollment?.tuition_addition || 0);
        const feeYearScope = getAcademicYearScope(academicYears, targetYearObjForReturning);
        const resolvedFeeDiscount = getStudentYearDiscount({
          student: data,
          enrollment,
          yearScope: feeYearScope,
          targetYearId: yearId,
          schoolGlobalSettings: (school as any)?.global_settings,
        });
        const totalDiscount = resolvedFeeDiscount.amount;
        
        const tuitionHTG_val = plan ? (data.is_foreign && plan.foreign_tuition_fee ? Number(plan.foreign_tuition_fee) : Number(plan.tuition_fee || 0)) : 0;
        const tuitionUSD_val = plan ? Number(plan.tuition_fee_usd || 0) : 0;
        const scolariteBase = tuitionHTG_val + tuitionAddition + (tuitionUSD_val * currentExchangeRate);
        
        // Distinction entre Option Standard (Scolarité Pure) et Option Complète / Sociale (Scolarité + Frais Divers)
        const isCompleteScholarship = Boolean(
          resolvedFeeDiscount.regime === 'complete' ||
          (resolvedFeeDiscount.label && (
            resolvedFeeDiscount.label.toLowerCase().includes('complète') ||
            resolvedFeeDiscount.label.toLowerCase().includes('sociale') ||
            resolvedFeeDiscount.label.toLowerCase().includes('frais divers')
          ))
        );

        let tuitionDiscountApplied = 0;
        let miscDiscountApplied = 0;

        if (isCompleteScholarship) {
          tuitionDiscountApplied = Math.min(scolariteBase, totalDiscount);
          const remainingDiscount = Math.max(0, totalDiscount - tuitionDiscountApplied);
          miscDiscountApplied = Math.min(miscBreakdown.effectiveDueHTG, remainingDiscount);
        } else {
          tuitionDiscountApplied = Math.min(scolariteBase, totalDiscount);
          miscDiscountApplied = 0;
        }

        const tuitionBreakdown = computeFeeCategoryBalance(
          tuitionHTG_val + tuitionAddition,
          tuitionUSD_val,
          tuitionPayments,
          currentExchangeRate,
          tuitionDiscountApplied
        );

        const grossInscriptionPaid = admissionBreakdown.paidHTGEquiv;
        const grossMiscPaid = miscBreakdown.paidHTGEquiv;
        const grossTuitionPaid = tuitionBreakdown.paidHTGEquiv;
        const grossCampaignsPaid = campaignPayments.reduce((acc, p) => acc + Number(p.amount_htg_equivalent || (p.currency === 'USD' ? p.amount * (p.exchange_rate_applied || currentExchangeRate) : p.amount) || 0), 0);
        
        const currentPaid = grossInscriptionPaid + grossMiscPaid + grossTuitionPaid + grossCampaignsPaid;

        const inscriptionDue = admissionBreakdown.isPaid 
          ? grossInscriptionPaid 
          : admissionBreakdown.effectiveDueHTG;
        const miscDue = miscBreakdown.isPaid 
          ? grossMiscPaid 
          : miscBreakdown.effectiveDueHTG;
        const scolariteDue = tuitionBreakdown.isPaid
          ? grossTuitionPaid
          : tuitionBreakdown.effectiveDueHTG;
          
        const effectiveMiscDue = Math.max(0, miscDue - miscDiscountApplied);
        const effectiveInscriptionDue = inscriptionDue;
        const remainingDiscountAfterCore = 0;
        
        const inscriptionPaid = grossInscriptionPaid;
        const neededMisc = Math.max(0, effectiveMiscDue - grossMiscPaid);
        const miscCoverFromTuition = (plan?.is_misc_mandatory && neededMisc > 0)
          ? Math.min(neededMisc, Math.max(0, grossTuitionPaid - scolariteDue))
          : 0;
        const miscPaid = grossMiscPaid + miscCoverFromTuition;
        const scolaritePaid = grossTuitionPaid - miscCoverFromTuition;
        

        const allCampaigns = campaignsData || [];
        const explicitCampaignCustomAmounts = new Map<string, number | null>();
        if (assignmentsData) {
          assignmentsData.forEach(a => {
            explicitCampaignCustomAmounts.set(a.campaign_id, a.custom_amount);
          });
        }

        let currentRemDiscount = remainingDiscountAfterCore;
        const campaignsList = allCampaigns.map(c => {
          const isExplicit = explicitCampaignCustomAmounts.has(c.id);
          
          // L'affectation doit être explicite (enregistrée dans student_ad_hoc_fees)
          // Le ciblage par campus ou classe sert d'aide à la sélection lors de la planification
          if (!isExplicit) {
            return null;
          }
          
          const customAmount = explicitCampaignCustomAmounts.get(c.id);
          let expectedAmount = (customAmount !== null && customAmount !== undefined) ? Number(customAmount) : Number(c.amount || 0);
          
          let expectedAmountHTG = c.currency === 'USD' ? expectedAmount * currentExchangeRate : expectedAmount;
          
          const campaignDiscountApplied = Math.min(expectedAmountHTG, currentRemDiscount);
          expectedAmountHTG -= campaignDiscountApplied;
          currentRemDiscount -= campaignDiscountApplied;
          
          expectedAmount = c.currency === 'USD' ? expectedAmountHTG / currentExchangeRate : expectedAmountHTG;

          const cNameLower = String(c.name || '').trim().toLowerCase();
          const paidForThis = validPayments
            .filter((p: any) => {
              if (isWalletDeposit(p)) return false;
              const pCamp = Array.isArray(p.campaign) ? p.campaign[0] : p.campaign;
              if (p.ad_hoc_campaign_id === c.id || p.campaign_id === c.id || pCamp?.id === c.id) return true;
              if (p.ad_hoc_campaign_id && p.ad_hoc_campaign_id !== c.id) return false;
              if (p.campaign_id && p.campaign_id !== c.id) return false;
              if (pCamp?.id && pCamp.id !== c.id) return false;
              const pText = `${p.label || ''} ${p.nature || ''} ${p.type || ''} ${p.description || ''} ${p.notes || ''}`.toLowerCase();
              if (pText.includes('portefeuille')) return false;
              return Boolean(cNameLower && (pText.includes(cNameLower) || (cNameLower.includes('assurance') && pText.includes('assurance'))));
            })
            .reduce((acc: number, p: any) => {
              const paymentCurrency = p.currency || 'HTG';
              let rate = (p.exchange_rate_applied && Number(p.exchange_rate_applied) > 1) 
                ? Number(p.exchange_rate_applied) 
                : (currentExchangeRate || 140);

              if (c.currency === 'USD' && paymentCurrency !== 'USD' && expectedAmount > 0) {
                const impliedRate = Number(p.amount || 0) / expectedAmount;
                if (impliedRate >= 50 && impliedRate <= 300 && (!p.exchange_rate_applied || Number(p.exchange_rate_applied) <= 1)) {
                  rate = impliedRate;
                }
              }

              if (c.currency === 'USD') {
                if (paymentCurrency === 'USD') {
                  return acc + Number(p.amount || 0);
                } else {
                  return acc + (Number(p.amount || 0) / rate);
                }
              } else {
                // campaign currency is HTG
                if (paymentCurrency === 'HTG') {
                  return acc + Number(p.amount || 0);
                } else {
                  return acc + Number(p.amount_htg_equivalent || (p.amount * rate) || 0);
                }
              }
            }, 0);
          return {
            ...c,
            amount: expectedAmount, // override standard amount with student-specific custom amount/reduction
            custom_amount: customAmount,
            original_amount: Number(c.amount || 0),
            paid: paidForThis,
            remaining: (paidForThis >= expectedAmount - 0.10) ? 0 : Math.max(0, expectedAmount - paidForThis)
          };
        }).filter(c => c && c.id);

        const campaignsTotalDue = campaignsList.reduce((acc, c) => {
          let cAmountHTG = c.currency === 'USD' ? (c.amount || 0) * currentExchangeRate : (c.amount || 0);
          return acc + cAmountHTG;
        }, 0);

        const calculatedTotalDue = scolariteDue + effectiveInscriptionDue + effectiveMiscDue + campaignsTotalDue;
        const totalDue = Math.max(currentPaid, calculatedTotalDue);

        // Auto-sélection du type de frais en fonction des priorités (Règles strictes avec tolérance résiduelle)
        let autoFeeType = 'SCOLARITE';
        let autoCurrency: 'HTG' | 'USD' = 'HTG';

        if (effectiveInscriptionDue > inscriptionPaid + 50 && !admissionBreakdown.isPaid) {
          autoFeeType = 'INSCRIPTION';
          autoCurrency = (inscriptionUSD_val > 0 && inscriptionHTG_val === 0) ? 'USD' : 'HTG';
        } else if (effectiveMiscDue > miscPaid + 50 && !miscBreakdown.isPaid) {
          autoFeeType = 'DIVERS';
          autoCurrency = (miscUSD_val > 0 && miscHTG === 0) ? 'USD' : 'HTG';
        } else if (tuitionBreakdown.isPaid || scolaritePaid >= scolariteDue) {
          // Si la scolarité est déjà acquittée, vérifier immédiatement s'il existe une campagne ou des frais divers avec arriéré
          const campaignWithArriere = campaignsList.find(c => c && c.remaining > 0);
          if (campaignWithArriere) {
            autoFeeType = `ADHOC_${campaignWithArriere.id}`;
            autoCurrency = campaignWithArriere.currency === 'USD' ? 'USD' : 'HTG';
          } else if (effectiveMiscDue > miscPaid) {
            autoFeeType = 'DIVERS';
            autoCurrency = (miscUSD_val > 0 && miscHTG === 0) ? 'USD' : 'HTG';
          } else {
            autoFeeType = 'SCOLARITE';
            const tuitionUSD = Number(plan?.tuition_fee_usd || 0);
            const tuitionHTG = Number(plan?.tuition_fee || 0);
            autoCurrency = (tuitionUSD > 0 && tuitionHTG === 0) ? 'USD' : 'HTG';
          }
        } else {
          autoFeeType = 'SCOLARITE';
          const tuitionUSD = Number(plan?.tuition_fee_usd || 0);
          const tuitionHTG = Number(plan?.tuition_fee || 0);
          autoCurrency = (tuitionUSD > 0 && tuitionHTG === 0) ? 'USD' : 'HTG';
        }

        if (currentSeq !== loadDetailsSeqRef.current) return;

        setFeeType(autoFeeType);
        if (paymentMethod !== 'MonCash') {
          setCurrency(autoCurrency);
        }

        setSelectedStudent({
          ...data,
          discount_amount: resolvedFeeDiscount.amount,
          discount_label: resolvedFeeDiscount.label,
          wallet_balance_htg: certifiedWalletHTG,
          last_name: formatted.lastName,
          first_name: formatted.firstName,
          fullName: formatted.fullName,
          totalDue,
          totalRemaining: Math.max(0, totalDue - currentPaid),
          paid: currentPaid,
          inscriptionDue: effectiveInscriptionDue,
          inscriptionGross: inscriptionDue,
          inscriptionPaid: inscriptionPaid,
          inscriptionUSD: inscriptionUSD_val,
          inscriptionNativeHTG: inscriptionHTG_val,
          inscriptionNativeUSD: inscriptionUSD_val,
          inscriptionRemainingUSD: admissionBreakdown.remainingUSD,
          inscriptionRemainingHTG: admissionBreakdown.remainingHTG,
          inscriptionRemainingHTGEquiv: admissionBreakdown.remainingHTGEquiv,
          inscriptionIsPaid: admissionBreakdown.isPaid,
          inscriptionPaidUSD: admissionBreakdown.paidUSDVal,
          inscriptionPaidHTG: admissionBreakdown.paidHTGEquiv,
          miscDue: effectiveMiscDue,
          miscGross: miscDue,
          miscPaid: miscPaid,
          miscUSD: miscUSD_val,
          miscNativeHTG: miscHTG,
          miscNativeUSD: miscUSD_val,
          miscRemainingUSD: miscBreakdown.remainingUSD,
          miscRemainingHTG: miscBreakdown.remainingHTG,
          miscRemainingHTGEquiv: miscBreakdown.remainingHTGEquiv,
          miscIsPaid: miscBreakdown.isPaid,
          miscPaidUSD: miscBreakdown.paidUSDVal,
          miscPaidHTG: miscBreakdown.paidHTGEquiv,
          scolariteDue: scolariteDue,
          scolariteGross: baseDue,
          scolaritePaid: scolaritePaid,
          scolariteRemaining: tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingHTGEquiv,
          scolariteRemainingUSD: tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingUSD,
          scolariteRemainingHTG: tuitionBreakdown.isPaid ? 0 : tuitionBreakdown.remainingHTG,
          scolariteIsPaid: tuitionBreakdown.isPaid,
          scolariteUSD: plan ? Number(plan.tuition_fee_usd || 0) : 0,
          classe: effectiveClassName,
          campus_id: effectiveCampusId,
          campus_name: campusName,
          level: effectiveClassLevel,
          hasPlan: !!plan,
          plan: plan,
          adHocCampaigns: campaignsList,
          isNotEnrolledInTargetYear: !enrollment,
          allEnrollments: allEnrollments,
          otherEnrollments: otherEnrollments,
          isReenrollment: isReturning,
          hasPreviousEnrollment: isReturning,
          isReturning: isReturning
        });
        // Phone state handled per Mobile Money flow if needed
        setPayerPhoneCustom(data.parent_phone || data.phone || '');
        setIsLocked(true);
        await auditStudentDossierInDepth(data, yearId, enrollment, otherEnrollments, allStudentPayments, plan, campaignsList, currentSeq);
      }
    } catch (err) {
      console.error("Load details error:", err);
    } finally {
      if (currentSeq === loadDetailsSeqRef.current) {
        setLoadingDebt(false);
      }
    }
  }, [auditStudentDossierInDepth, currentExchangeRate, academicYears, activeYear]);

  // Changement explicite de session académique par le guichetier (ne doit jamais être écrasé par l'URL initiale)
  const handleSelectTargetYear = useCallback((newYr: string) => {
    if (!newYr) return;
    userSelectedYearRef.current = true;
    setTargetYearId(newYr);
    if (selectedStudent?.id) {
      loadStudentDetails(selectedStudent.id, newYr);
    }
  }, [selectedStudent?.id, loadStudentDetails]);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    const queryStudentId = searchParams.get('studentId');
    const queryStudentName = searchParams.get('studentName');
    const queryYearId = searchParams.get('academicYearId') || searchParams.get('yearId');

    const effectiveStudentId = location.state?.studentId || queryStudentId;
    const effectiveStudentName = location.state?.studentName || queryStudentName;
    const explicitRouteYearId = location.state?.academicYearId || queryYearId || '';
    const navSig = `${location.key || ''}::${effectiveStudentId || ''}::${explicitRouteYearId}`;

    if (!effectiveStudentId) return;
    if (dismissedUrlNavKeyRef.current === navSig) return;
    if (userSelectedYearRef.current && lastInitializedStudentIdRef.current === effectiveStudentId) return;
    if (lastInitializedNavKeyRef.current === navSig) return;

    if (effectiveStudentName && !selectedStudent) {
      try {
        setStudentSearch(decodeURIComponent(effectiveStudentName));
      } catch (e) {
        setStudentSearch(effectiveStudentName);
      }
    }

    const resolvedYearId = explicitRouteYearId || targetYearId || activeYear?.id;

    if (resolvedYearId) {
      lastInitializedNavKeyRef.current = navSig;
      lastInitializedStudentIdRef.current = effectiveStudentId;
      userSelectedYearRef.current = Boolean(explicitRouteYearId);
      if (resolvedYearId !== targetYearId) {
        setTargetYearId(resolvedYearId);
      }
      loadStudentDetails(effectiveStudentId, resolvedYearId);
    } else if (!loading) {
      lastInitializedNavKeyRef.current = navSig;
      lastInitializedStudentIdRef.current = effectiveStudentId;
      (async () => {
        try {
          const { data: enrs } = await supabase
            .from('enrollments')
            .select('academic_year_id, academic_year:academic_years(id, label, status, is_active)')
            .eq('student_id', effectiveStudentId)
            .order('created_at', { ascending: false });
          const activeEnr = enrs?.find((e: any) => e.academic_year?.status === 'ACTIVE' || e.academic_year?.is_active);
          const foundYear = activeEnr?.academic_year_id || activeYear?.id || enrs?.[0]?.academic_year_id;
          if (foundYear) {
            userSelectedYearRef.current = false;
            setTargetYearId(foundYear);
            loadStudentDetails(effectiveStudentId, foundYear);
          }
        } catch (e) {
          console.warn("Could not auto-resolve student academic year:", e);
        }
      })();
    }
  }, [location.key, location.state, location.search, activeYear?.id, loading, loadStudentDetails]);

  // Recalcule automatiquement le dossier et les arriérés si le taux de change actif finit de charger ou change
  useEffect(() => {
    if (!selectedStudent?.id || !targetYearId) return;
    if (lastLoadedExchangeRateRef.current === currentExchangeRate) return;
    loadStudentDetails(selectedStudent.id, targetYearId);
  }, [currentExchangeRate, selectedStudent?.id, targetYearId, loadStudentDetails]);

  // Real-time synchronization for selected student details and balances on the administrative form
  useEffect(() => {
    if (!user?.school_id || !selectedStudent?.id || !targetYearId) return;

    const channelName = `admin_tuition_${selectedStudent.id}`;
    const tuitionSub = supabase.channel(channelName)
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'payments', 
        filter: `student_id=eq.${selectedStudent.id}` 
      }, () => {
        loadStudentDetails(selectedStudent.id, targetYearId);
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'student_ad_hoc_fees', 
        filter: `student_id=eq.${selectedStudent.id}` 
      }, () => {
        loadStudentDetails(selectedStudent.id, targetYearId);
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'enrollments',
        filter: `student_id=eq.${selectedStudent.id}`
      }, () => {
        loadStudentDetails(selectedStudent.id, targetYearId);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(tuitionSub);
    };
  }, [user?.school_id, selectedStudent?.id, targetYearId, loadStudentDetails]);

  const handleSelect = async (student: any) => {
    setStudentSearch('');
    lastInitializedStudentIdRef.current = student.id;
    try {
      // Vérifier les inscriptions réelles de l'élève (priorité absolue à ACTIVE, puis non-FUTURE, puis FUTURE)
      const { data: enrollments } = await supabase
        .from('enrollments')
        .select('academic_year_id, academic_year:academic_years(id, label, status, is_active)')
        .eq('school_id', user.school_id)
        .eq('student_id', student.id);

      let targetYear = targetYearId;
      if (enrollments && enrollments.length > 0) {
        const isEnrolledInCurrent = enrollments.some((e: any) => e.academic_year_id === targetYearId);
        if (!isEnrolledInCurrent) {
          const CLOSED_SET = new Set(['PAST', 'CLOTUREE', 'ARCHIVED', 'CLOSED']);
          const currentTargetYearObj = academicYears.find((y: any) => y.id === targetYearId);
          const currentTargetStatus = String(currentTargetYearObj?.status || '').toUpperCase();
          const isCurrentTargetOpen = Boolean(
            currentTargetYearObj &&
            !CLOSED_SET.has(currentTargetStatus) &&
            (currentTargetYearObj.is_active || currentTargetStatus === 'ACTIVE' || currentTargetStatus === 'FUTURE')
          );

          const activeEnrollment = enrollments.find((e: any) => e.academic_year?.status === 'ACTIVE' || e.academic_year?.is_active);
          // Do NOT silently downgrade an ACTIVE or FUTURE session back to a PAST/archived session
          // when a returning student has not yet been re-enrolled in the new session:
          // keep targetYearId so the banner offers 1-click re-enrollment/payment in the active session!
          if (activeEnrollment?.academic_year_id) {
            targetYear = activeEnrollment.academic_year_id;
            userSelectedYearRef.current = true;
            setTargetYearId(activeEnrollment.academic_year_id);
          } else if (!isCurrentTargetOpen || CLOSED_SET.has(currentTargetStatus)) {
            const preferred =
              enrollments.find((e: any) => e.academic_year?.status !== 'FUTURE') ||
              enrollments[0];
            if (preferred?.academic_year_id) {
              targetYear = preferred.academic_year_id;
              userSelectedYearRef.current = true;
              setTargetYearId(preferred.academic_year_id);
            }
          }
        }
      }
      loadStudentDetails(student.id, targetYear);
    } catch (e) {
      loadStudentDetails(student.id, targetYearId);
    }
  };

  const paymentLogic = useMemo(() => {
    if (!selectedStudent) return null;
    
    const isUSD = currency === 'USD';
    const rate = currentExchangeRate || 1;

    if (feeType === 'CREDIT_PORTEFEUILLE') {
      return { resteTotal: Infinity, suggestion: 0, isWalletCredit: true };
    }

    if (feeType === 'INSCRIPTION') {
      const isUSDPlan = (selectedStudent.inscriptionUSD || 0) > 0 && (selectedStudent.inscriptionNativeHTG || 0) === 0;
      const isPaid = Boolean(selectedStudent.inscriptionIsPaid);
      const rawRemUSD = selectedStudent.inscriptionRemainingUSD !== undefined
        ? Number(selectedStudent.inscriptionRemainingUSD || 0)
        : (selectedStudent.inscriptionUSD ? Math.max(0, selectedStudent.inscriptionUSD - (selectedStudent.inscriptionPaidUSD || 0)) : 0);
      const rawRemHTG = isUSDPlan
        ? Math.round(rawRemUSD * rate)
        : (selectedStudent.inscriptionRemainingHTG !== undefined
            ? Number(selectedStudent.inscriptionRemainingHTG || 0)
            : Math.max(0, (selectedStudent.inscriptionDue || 0) - (selectedStudent.inscriptionPaid || 0)));
      
      const isEffectivelySettled = isPaid || (isUSDPlan ? (rawRemUSD <= 0.10 || (rawRemUSD <= 3.00 && (selectedStudent.inscriptionPaidUSD || 0) > 0)) : (rawRemHTG <= 50));
      const remUSD = isEffectivelySettled ? 0 : rawRemUSD;
      const remHTG = isEffectivelySettled ? 0 : rawRemHTG;
      
      const suggestion = isUSD 
        ? (isUSDPlan ? remUSD : (Math.round((remHTG / rate) * 100) / 100))
        : remHTG;

      return { 
        resteTotal: remHTG, 
        resteUSD: remUSD,
        isUSDPlan,
        suggestion 
      };
    }

    if (feeType === 'DIVERS') {
      const isUSDPlan = (selectedStudent.miscUSD || 0) > 0 && (selectedStudent.miscNativeHTG || 0) === 0;
      const isPaid = Boolean(selectedStudent.miscIsPaid);
      const rawRemUSD = selectedStudent.miscRemainingUSD !== undefined
        ? Number(selectedStudent.miscRemainingUSD || 0)
        : (selectedStudent.miscUSD ? Math.max(0, selectedStudent.miscUSD - (selectedStudent.miscPaidUSD || 0)) : 0);
      const rawRemHTG = isUSDPlan
        ? Math.round(rawRemUSD * rate)
        : (selectedStudent.miscRemainingHTG !== undefined
            ? Number(selectedStudent.miscRemainingHTG || 0)
            : Math.max(0, (selectedStudent.miscDue || 0) - (selectedStudent.miscPaid || 0)));
      
      const isEffectivelySettled = isPaid || (isUSDPlan ? (rawRemUSD <= 0.10 || (rawRemUSD <= 3.00 && (selectedStudent.miscPaidUSD || 0) > 0)) : (rawRemHTG <= 50));
      const remUSD = isEffectivelySettled ? 0 : rawRemUSD;
      const remHTG = isEffectivelySettled ? 0 : rawRemHTG;
      
      const suggestion = isUSD 
        ? (isUSDPlan ? remUSD : (Math.round((remHTG / rate) * 100) / 100))
        : remHTG;

      return { 
        resteTotal: remHTG, 
        resteUSD: remUSD,
        isUSDPlan,
        suggestion 
      };
    }
    
    if (feeType.startsWith('ADHOC_')) {
      const campaignId = feeType.replace('ADHOC_', '');
      const campaign = selectedStudent.adHocCampaigns?.find((c: any) => c.id === campaignId);
      if (campaign) {
        const isUSDPlan = campaign.currency === 'USD';
        const resteAdHoc = campaign.remaining;
        const resteAdHocHTG = isUSDPlan ? (resteAdHoc * rate) : resteAdHoc;
        const resteAdHocUSD = isUSDPlan ? resteAdHoc : (resteAdHoc / rate);
        
        let suggestion = resteAdHoc;
        if (isUSDPlan && !isUSD) {
           suggestion = Math.round(resteAdHoc * rate);
        } else if (!isUSDPlan && isUSD) {
           suggestion = (Math.round((resteAdHoc / rate) * 100) / 100);
        }
        
        return { 
          resteTotal: resteAdHocHTG, 
          resteUSD: resteAdHocUSD,
          isUSDPlan,
          suggestion, 
          isAdHoc: true, 
          campaign 
        };
      }
    }

    // SCOLARITE
    const isUSDPlan = (selectedStudent.scolariteUSD || 0) > 0 && Number(selectedStudent.plan?.tuition_fee || 0) === 0;
    const isFullyPaid = selectedStudent.scolariteIsPaid || (selectedStudent.scolariteRemaining !== undefined && selectedStudent.scolariteRemaining <= 0);
    const resteScolariteUSD = isFullyPaid ? 0 : (selectedStudent.scolariteRemainingUSD ?? 0);
    const resteScolariteHTG = isFullyPaid
      ? 0
      : isUSDPlan && resteScolariteUSD > 0
        ? Math.round(resteScolariteUSD * rate)
        : (selectedStudent.scolariteRemainingHTG ?? selectedStudent.scolariteRemaining ?? Math.max(0, selectedStudent.scolariteDue - selectedStudent.scolaritePaid));
    let suggestionHTG = resteScolariteHTG;

    const structure = selectedStudent.plan?.payment_structure;
    let currentStepLabel = "";
    let currentStepIndex = -1;
    let totalSteps = 0;
    let stepDueDate: string | null = null;
    let stepTargetAmount = 0;

    if (structure && structure.length > 0) {
      totalSteps = structure.length;
      let accumulated = 0;
      const paid = selectedStudent.scolaritePaid || 0;
      
      const foundIdx = structure.findIndex((step: any) => {
        accumulated += Number(step.amount || 0);
        return (accumulated - 5) > paid; // Margin for rounding
      });

      if (!isFullyPaid && foundIdx !== -1) {
        currentStepIndex = foundIdx + 1;
        const activeStep = structure[foundIdx];
        currentStepLabel = activeStep.label || `Étape ${currentStepIndex}`;
        stepDueDate = activeStep.due_date || null;
        stepTargetAmount = Number(activeStep.amount || 0);
        
        // Exact remaining amount needed for this specific stage
        suggestionHTG = Math.min(resteScolariteHTG, accumulated - paid);
      } else if (isFullyPaid) {
        currentStepLabel = "Scolarité Réglée en Totalité (Acquittée)";
        currentStepIndex = totalSteps;
        suggestionHTG = 0;
      }
    } else {
      currentStepLabel = isFullyPaid ? "Scolarité Réglée en Totalité (Acquittée)" : "Versement Unique / Solde";
      suggestionHTG = isFullyPaid ? 0 : resteScolariteHTG;
    }

    const suggestion = isUSD 
      ? (isUSDPlan ? resteScolariteUSD : (Math.round((suggestionHTG / rate) * 100) / 100))
      : suggestionHTG;
    return { 
      resteTotal: resteScolariteHTG, 
      resteUSD: resteScolariteUSD,
      isUSDPlan,
      suggestion, 
      structure,
      currentStepLabel,
      currentStepIndex,
      totalSteps,
      stepDueDate,
      stepTargetAmount,
      isFullyPaid
    };
  }, [selectedStudent, feeType, currency, currentExchangeRate]);

  // Auto-populate recommended payment amount when student, feeType or currency changes
  useEffect(() => {
    if (selectedStudent && paymentLogic && paymentLogic.suggestion !== undefined) {
      if (paymentLogic.suggestion > 0) {
        setMontantReel(paymentLogic.suggestion.toString());
      } else {
        setMontantReel('');
      }
    }
  }, [selectedStudent?.id, feeType, currency, paymentLogic?.suggestion]);

  // FONCTION DE REMISE À ZÉRO TOTALE
  const resetAllFields = () => {
    const searchParams = new URLSearchParams(location.search);
    const queryStudentId = searchParams.get('studentId');
    const queryYearId = searchParams.get('academicYearId') || searchParams.get('yearId');
    const effectiveStudentId = location.state?.studentId || queryStudentId;
    const explicitRouteYearId = location.state?.academicYearId || queryYearId || '';
    if (effectiveStudentId) {
      dismissedUrlNavKeyRef.current = `${location.key || ''}::${effectiveStudentId}::${explicitRouteYearId}`;
    }
    userSelectedYearRef.current = false;
    lastInitializedStudentIdRef.current = '';
    loadDetailsSeqRef.current += 1;

    setStudentSearch('');
    setSearchResults([]);
    setSelectedStudent(null);
    setMontantReel('');
    setIsLocked(false);
    setIsSubmitting(false);
    setShowReceipt(false);
    setTransactionRef('');
    setSealedReceiptData(null);
    setGlobalDebt(0);
    setDossierAuditSessions([]);
    setAllStudentTransactions([]);
    setIsDossierModalOpen(false);
    setCurrency('HTG');
    setFeeType('SCOLARITE');
    setPaymentMethod('Cash');
    setPayerPhoneCustom('');
    setShowConfirmationModal(false);
    setMoncashTransactionData(null);

    if (location.search || location.state?.studentId) {
      navigate('/economat/frais', { replace: true, state: null });
    }
  };

  // Soumission de la double-validation par un supérieur
  const handleSuperiorValidationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!superiorEmail || !superiorPassword) {
      setSuperiorAuthError("Veuillez saisir l'email et le mot de passe de validation.");
      return;
    }

    setIsValidatingSuperior(true);
    setSuperiorAuthError(null);

    try {
      const response = await fetch('/api/verify-admin-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: superiorEmail,
          password: superiorPassword,
          school_id: user.school_id
        })
      });

      const resData = await response.json();
      if (!response.ok || !resData.success) {
        throw new Error(resData.error || "La validation par mot de passe a échoué.");
      }

      const superiorProfile = resData.profile;
      toast.success(`Transaction approuvée par ${superiorProfile.full_name}`);
      
      setAuthorizedSuperiorName(superiorProfile.full_name);
      setShowSuperiorAuthModal(false);
      
      // Relancer la soumission avec le nom du supérieur
      handleValidation(undefined, superiorProfile.full_name);
    } catch (err: any) {
      console.error("Superior validation failed:", err);
      setSuperiorAuthError(err.message || "Identifiants de validation incorrects ou privilèges insuffisants.");
    } finally {
      setIsValidatingSuperior(false);
    }
  };

      // 4. VALIDATION ET SCELLAGE DE LA TRANSACTION (SÉCURISÉ CONTRE ERREUR 23514)
    const handleValidation = async (e?: React.FormEvent, superiorOverrideName?: string, bypassSummary: boolean = false) => {
      if (e) e.preventDefault();
      
      if ((!activeYear && !targetYearId) || !user?.school_id) {
        toast.error("Session administrative invalide ou école non reconnue.");
        return;
      }
  
      if (isSubmitting || !selectedStudent || refError) return;

      const activeSuperiorName = authorizedSuperiorName || superiorOverrideName;
      const requiresSuperiorApproval = !isSuperior && (feeType === 'CREDIT_PORTEFEUILLE' || paymentMethod === 'Portefeuille' || paymentMethod === 'Chèque');

      if (requiresSuperiorApproval && !activeSuperiorName) {
        setSuperiorEmail('');
        setSuperiorPassword('');
        setSuperiorAuthError(null);
        setShowSuperiorAuthModal(true);
        return;
      }
  
      if (paymentMethod === 'Dépôt Bancaire' && depositDate) {
        const restriction = isRestrictedBankDate(depositDate);
        if (restriction.restricted) {
          toast.error(`Opération bloquée : ${restriction.reason}.`);
          setIsSubmitting(false);
          return;
        }
      }

      setIsSubmitting(true);
      try {
        const amount = parseFloat(montantReel);
        if (isNaN(amount) || amount <= 0) {
          toast.error("Le montant du règlement doit être strictement supérieur à 0.");
          setIsSubmitting(false);
          return;
        }

        const validationResult = tuitionPaymentSchema.safeParse({
          amount: amount,
          currency: currency,
          paymentMethod: paymentMethod,
          date: depositDate || getLocalTodayString(),
          reference: referenceNumber
        });

        if (!validationResult.success) {
          throw new Error(validationResult.error.issues[0].message);
        }

        // Vérification de verrouillage de la caisse pour la date concernée
        const targetPaymentDate = (paymentMethod === 'Dépôt Bancaire' && depositDate) ? depositDate : getLocalTodayString();
        const lockCheck = await isCashDateLocked(user.school_id, selectedStudent.campus_id || currentCampusId, targetPaymentDate);
        if (lockCheck.isLocked) {
          toast.error(`🔒 Encaissement bloqué : La caisse du ${targetPaymentDate} est déjà clôturée et verrouillée par l'administration.`);
          setIsSubmitting(false);
          return;
        }
        
        // Validation chronologique stricte : Solder tout arriéré d'une session ANTÉRIEURE avant d'encaisser la session cible
        if (feeType !== 'CREDIT_PORTEFEUILLE' && targetYearId && dossierAuditSessions.length > 0) {
          const targetYearObj = academicYears.find((y: any) => y.id === targetYearId) || activeYear;
          const targetMatch = String(targetYearObj?.label || targetYearObj?.name || '').match(/(\d{4})/);
          const targetStartYr = targetMatch ? parseInt(targetMatch[1], 10) : 0;

          const olderDebtSession = dossierAuditSessions.find((s) => {
            if (s.isCurrentSession || s.isFutureSession || s.academicYearId === targetYearId) return false;
            if (Number(s.remainingDebt || 0) <= 50) return false;
            const sMatch = String(s.academicYearLabel || '').match(/(\d{4})/);
            const sStartYr = sMatch ? parseInt(sMatch[1], 10) : 0;
            return targetStartYr > 0 && sStartYr > 0 ? sStartYr < targetStartYr : true;
          });

          if (olderDebtSession) {
            toast.error(
              `Règle stricte : Soldez d'abord l'arriéré de ${olderDebtSession.academicYearLabel} (${Math.round(olderDebtSession.remainingDebt).toLocaleString('fr-FR')} HTG) avant tout encaissement sur ${targetYearObj?.label || 'la session en cours'}.`
            );
            setShowConfirmationModal(false);
            setIsSubmitting(false);
            return;
          }
        }

        // Validation de priorité réglementaire côté client avant toute soumission DB
        if (
          feeType !== 'INSCRIPTION' &&
          feeType !== 'CREDIT_PORTEFEUILLE' &&
          !feeType.startsWith('ADHOC_')
        ) {
          const insDue = Number(selectedStudent.inscriptionDue || 0);
          const insPaid = Number(selectedStudent.inscriptionPaid || 0);
          const insRemUSD = Number(selectedStudent.inscriptionRemainingUSD || 0);
          if (!selectedStudent.inscriptionIsPaid && (insDue > insPaid + 50 || insRemUSD > 0.5)) {
            const labelType = selectedStudent.isReenrollment ? 'réinscription' : "inscription";
            toast.error(`Règle stricte : Les frais d'${labelType} doivent d'abord être soldés avant tout autre paiement.`);
            handleFeeTypeChange('INSCRIPTION');
            setShowConfirmationModal(false);
            setIsSubmitting(false);
            return;
          }
          const miscDueVal = Number(selectedStudent.miscDue || 0);
          const miscPaidVal = Number(selectedStudent.miscPaid || 0);
          const miscRemUSD = Number(selectedStudent.miscRemainingUSD || 0);
          if (
            (feeType === 'SCOLARITE' || feeType === 'FOURNITURE') &&
            selectedStudent.plan?.is_misc_mandatory &&
            !selectedStudent.miscIsPaid &&
            (miscDueVal > miscPaidVal + 50 || miscRemUSD > 0.5)
          ) {
            toast.error("Règle stricte : Les frais divers obligatoires doivent être réglés avant la scolarité.");
            handleFeeTypeChange('DIVERS');
            setShowConfirmationModal(false);
            setIsSubmitting(false);
            return;
          }
        }

        // Validation: Ne pas autoriser un paiement supérieur ou égal lorsque la dette restante est déjà nulle
        if (paymentLogic && feeType !== 'CREDIT_PORTEFEUILLE') {
          if (paymentLogic.isFullyPaid || (paymentLogic.resteTotal <= 0 && (!paymentLogic.resteUSD || paymentLogic.resteUSD <= 0))) {
            toast.error(`Ce motif (${feeTypeOptions.find(o => o.value === feeType)?.label || feeType}) a déjà été entièrement acquitté (Reste : 0). Veuillez sélectionner un autre frais avec arriéré.`);
            setIsSubmitting(false);
            return;
          }

          // RÈGLE MÉTIER : Un frais fixé en Gourdes (devise principale) ne peut pas être encaissé en devises étrangères (USD)
          if (!paymentLogic.isUSDPlan && feeType !== 'CREDIT_PORTEFEUILLE' && currency === 'USD') {
            toast.error("Ce frais est fixé en Gourdes (devise principale). Le paiement en Dollars n'est pas autorisé.");
            setIsSubmitting(false);
            return;
          }

          if (currency === 'USD' && paymentLogic.isUSDPlan) {
            const maxUSD = (paymentLogic.resteUSD !== undefined ? paymentLogic.resteUSD : paymentLogic.resteTotal / currentExchangeRate);
            // Tolérance de 0.50 USD pour absorber les reliquats de conversion de devises
            if (amount > maxUSD + 0.50) {
              toast.error(`Le montant saisi (${amount} USD) dépasse la balance restante due de ce frais ($${maxUSD.toFixed(2)} USD).`);
              setIsSubmitting(false);
              return;
            }
          } else {
            const amountHTG = currency === 'USD' ? Math.round((amount * currentExchangeRate) * 100) / 100 : amount;
            // Tolérance de 50 HTG pour absorber automatiquement les reliquats de conversion
            if (amountHTG > paymentLogic.resteTotal + 50) {
              const maxAllowed = currency === 'USD' ? (paymentLogic.resteTotal / currentExchangeRate).toFixed(2) : paymentLogic.resteTotal.toFixed(2);
              toast.error(`Le montant saisi (${amount} ${currency}) dépasse la balance restante due de ce frais (${maxAllowed} ${currency}).`);
              setIsSubmitting(false);
              return;
            }
          }
        }

        if (paymentMethod === 'Portefeuille') {
          const walletBalance = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
          if (walletBalance <= 0) {
            toast.error(`Le solde du portefeuille de l'${terminology.student?.toLowerCase() || 'élève'} est de 0 ${currency}. Veuillez recharger le portefeuille ou choisir un autre mode de paiement.`);
            setIsSubmitting(false);
            return;
          }
          if (walletBalance < amount) {
            toast.error(`Le solde du portefeuille de l'${terminology.student?.toLowerCase() || 'étudiant'} (${walletBalance.toLocaleString()} ${currency}) est insuffisant pour effectuer ce paiement de ${amount.toLocaleString()} ${currency}.`);
            setIsSubmitting(false);
            return;
          }
        }
  
        if ((paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire' || paymentMethod === 'MonCash') && referenceNumber) {
          let payQuery = supabase
            .from('payments')
            .select('id')
            .eq('school_id', user.school_id)
            .eq('reference_number', referenceNumber);

          if ((paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') && bankName) {
            payQuery = payQuery.eq('bank_name', bankName);
          }

          const { data: existingPayment, error: checkError } = await payQuery.limit(1);
          
          if (checkError) {
             console.warn("Erreur vérification référence:", checkError);
          } else if (existingPayment && existingPayment.length > 0) {
             toast.error(`Ce numéro de ${paymentMethod === 'Chèque' ? 'chèque' : paymentMethod === 'MonCash' ? 'transaction' : 'bordereau'} a déjà été utilisé dans le système pour cette banque.`);
             setIsSubmitting(false);
             return;
          }

          let supQuery = supabase
            .from('school_supplies')
            .select('id')
            .eq('school_id', user.school_id)
            .eq('reference_number', referenceNumber);

          if ((paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') && bankName) {
            supQuery = supQuery.eq('bank_name', bankName);
          }

          const { data: existingSupplies, error: checkSuppliesError } = await supQuery.limit(1);

          if (checkSuppliesError) {
             console.warn("Erreur vérification référence boutique:", checkSuppliesError);
          } else if (existingSupplies && existingSupplies.length > 0) {
             toast.error(`Ce numéro de ${paymentMethod === 'Chèque' ? 'chèque' : paymentMethod === 'MonCash' ? 'transaction' : 'bordereau'} a déjà été utilisé dans la boutique pour cette banque.`);
             setIsSubmitting(false);
             return;
          }
        }

        if ((paymentMethod === 'MonCash' || paymentMethod === 'Natcash') && !referenceNumber?.trim()) {
          toast.error(`Veuillez renseigner le numéro de transaction ou la référence ${paymentMethod} reçu par SMS.`);
          setIsSubmitting(false);
          return;
        }

        // VÉRIFICATION PRÉ-PAIEMENT : Afficher le modal récapitulatif pour TOUS les modes de paiement afin d'éviter les erreurs de saisie
        if (!bypassSummary) {
          setIsSubmitting(false);
          setShowConfirmationModal(true);
          return;
        }

        const isPending = paymentMethod === 'Chèque';
        const finalPaymentMethod = paymentMethod; // On garde la valeur pure
        const moncashOrderId = (paymentMethod === 'MonCash' || paymentMethod === 'Natcash') ? (referenceNumber || `TC-${Date.now()}`) : null;
  
        const isAdHoc = feeType.startsWith('ADHOC_');
        const adHocCampaignId = isAdHoc ? feeType.replace('ADHOC_', '') : null;
        const adHocCampaign = isAdHoc ? selectedStudent.adHocCampaigns?.find((c: any) => c.id === adHocCampaignId) : null;
        
        const isMiscMandatoryInPlan = Boolean(
          selectedStudent?.plan?.is_misc_mandatory &&
          ((selectedStudent?.miscDue || 0) > 0 || (selectedStudent?.miscUSD || 0) > 0)
        );
        const miscLabel = isMiscMandatoryInPlan ? 'Frais Divers Obligatoires' : 'Frais Divers';

        const mappedType = isAdHoc 
          ? (adHocCampaign ? `Campagne: ${adHocCampaign.name}` : 'Frais de Campagne')
          : feeType === 'SCOLARITE' ? terminology.tuition 
          : feeType === 'INSCRIPTION' ? (selectedStudent.isReenrollment ? 'Frais de Réinscription' : "Frais d'Inscription")
          : feeType === 'CREDIT_PORTEFEUILLE' ? `Recharge Portefeuille ${terminology.student || 'Élève'}`
          : miscLabel;

        const isMiscUSD = feeType === 'DIVERS' && (selectedStudent?.miscUSD || 0) > 0;
        const isAdHocUSD = isAdHoc && adHocCampaign?.currency === 'USD';
        const descriptionNote = isMiscUSD 
          ? `${miscLabel} (Barème: $${selectedStudent.miscUSD} USD @${currentExchangeRate} HTG)`
          : isAdHocUSD
          ? `Campagne: ${adHocCampaign.name} (Barème: $${adHocCampaign.amount} USD @${currentExchangeRate} HTG)`
          : mappedType;

        const paymentPayload: any = {
          school_id: user.school_id,
          campus_id: selectedStudent.campus_id || currentCampusId || null,
          student_id: selectedStudent.id,
          amount: amount,
          type: mappedType,
          nature: mappedType,
          description: descriptionNote,
          fee_type: isAdHoc ? 'DIVERS' : feeType,
          ad_hoc_campaign_id: adHocCampaignId,
          currency: currency,
          payment_method: finalPaymentMethod,
          bank_name: (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') ? bankName : null,
          reference_number: (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire' || paymentMethod === 'MonCash' || paymentMethod === 'Natcash') ? (referenceNumber || moncashOrderId) : null,
          deposit_date: paymentMethod === 'Dépôt Bancaire' ? depositDate : null,
          status: isPending ? 'EN_ATTENTE' : 'VALIDE',
          amount_htg_equivalent: currency === 'USD' ? Math.round((amount * currentExchangeRate) * 100) / 100 : amount,
          amount_usd_equivalent: currency === 'USD' ? amount : (currentExchangeRate > 0 ? Math.round((amount / currentExchangeRate) * 100) / 100 : 0),
          exchange_rate_applied: currentExchangeRate || 140,
          moncash_order_id: moncashOrderId,
          moncash_status: (paymentMethod === 'MonCash' || paymentMethod === 'Natcash') ? 'COMPLETED' : null
        };

      if (targetYearId) {
        paymentPayload.academic_year_id = targetYearId;
      }

      const saveOfflineReceiptFallback = async () => {
        const offlineRec = await enqueueOfflineReceipt({
          schoolId: user.school_id,
          userId: user.id,
          studentId: selectedStudent.id,
          studentName: selectedStudent.fullName || `${selectedStudent.first_name || ''} ${selectedStudent.last_name || ''}`.trim(),
          campusId: selectedStudent.campus_id || currentCampusId || null,
          academicYearId: targetYearId || null,
          amount,
          currency: currency === 'USD' ? 'USD' : 'HTG',
          paymentMethod: finalPaymentMethod,
          feeType: isAdHoc ? 'DIVERS' : feeType,
          mappedType,
          description: descriptionNote,
          referenceNumber: paymentPayload.reference_number,
          exchangeRate: currentExchangeRate || 140,
          amountHtgEquivalent: paymentPayload.amount_htg_equivalent,
          amountUsdEquivalent: paymentPayload.amount_usd_equivalent,
          cashierName: cashierName || user?.full_name || 'Comptabilité',
        });

        setTransactionRef(offlineRec.provisionalNumber);
        const studentWalletBefore = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
        setSealedReceiptData({
          receiptNumber: offlineRec.provisionalNumber,
          amount,
          currency,
          feeType,
          feeTypeLabel: `${mappedType} (Provisoire Hors-ligne)`,
          paymentMethod: finalPaymentMethod,
          bankName: (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') ? bankName : null,
          depositDate: (paymentMethod === 'Dépôt Bancaire' && depositDate) ? depositDate : getLocalTodayString(),
          paymentDateTime: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
          cashierName: cashierName || user?.full_name || 'Comptabilité',
          student: {
            id: selectedStudent.id,
            fullName: offlineRec.studentName,
            classe: selectedStudent.classe || selectedStudent.class?.name || 'Non assignée',
            reference_number: selectedStudent.reference_number || null,
            campus_id: selectedStudent.campus_id || currentCampusId,
            campus_name: selectedStudent.campus_name
          },
          financialSnapshot: {
            dueText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'due'),
            paidText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'paid'),
            resteText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'reste', montantReel, currency, paymentLogic),
            soldeText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'solde', montantReel, currency),
            plannedUSD: (feeType === 'DIVERS' ? selectedStudent?.miscUSD : feeType === 'SCOLARITE' ? selectedStudent?.scolariteUSD : feeType === 'INSCRIPTION' ? selectedStudent?.inscriptionUSD : 0) || 0,
            walletBalanceBefore: studentWalletBefore,
            walletBalanceAfter: studentWalletBefore
          },
          exchangeRate: currentExchangeRate,
          moncashTransactionData: null
        });
        setShowReceipt(true);
        toast.success(`Reçu provisoire ${offlineRec.provisionalNumber} chiffré localement. Synchronisation automatique dès le retour d’Internet.`);
      };

      // Mode hors-ligne explicite (Cloud sans Internet) : enregistrement local chiffré immédiat sans attente réseau
      if (isBrowserStrictlyOffline()) {
        await saveOfflineReceiptFallback();
        return;
      }

      console.log("Tentative de scellage transaction...", paymentPayload);
      setApiError(null);
      setShowPaymentOrderSqlFix(false);
      setCopiedPaymentOrderSql(false);

      const isSchemaMismatchError = (err: any): boolean => {
        if (!err) return false;
        const code = String(err.code || '').toUpperCase();
        const msg = String(err.message || '').toLowerCase();
        return (
          code === '42703' ||
          code === 'PGRST204' ||
          msg.includes('schema cache') ||
          (msg.includes('column') && (msg.includes('does not exist') || msg.includes('could not find')))
        );
      };

      const executePaymentInsertWithFallback = async (): Promise<{ record: any; offlineHandled: boolean }> => {
        const { data: initialData, error: initialError } = await supabase.from('payments').insert([paymentPayload]).select();

        if (!initialError && initialData && initialData.length > 0) {
          return { record: initialData[0], offlineHandled: false };
        }

        if (initialError) {
          if (isTransientNetworkError(initialError)) {
            await saveOfflineReceiptFallback();
            return { record: null, offlineHandled: true };
          }
          // Les rejets métier Postgres (ex: P0001 check_payment_order) ou contraintes ne sont PAS des désynchronisations de colonnes
          if (!isSchemaMismatchError(initialError)) {
            throw initialError;
          }

          console.warn("Désynchronisation de schéma détectée sur l'insertion principale. Tentative de fallback...", initialError);

          // Fallback 1: On garde les colonnes usuelles et on supprime les colonnes récentes optionnelles qui peuvent différer
          const fallback1Payload = { ...paymentPayload };
          delete fallback1Payload.ad_hoc_campaign_id;
          delete fallback1Payload.moncash_order_id;
          delete fallback1Payload.moncash_status;
          delete fallback1Payload.amount_htg_equivalent;
          delete fallback1Payload.exchange_rate_applied;

          const { data: fallback1Data, error: fallback1Error } = await supabase.from('payments').insert([fallback1Payload]).select();

          if (!fallback1Error && fallback1Data && fallback1Data.length > 0) {
            return { record: fallback1Data[0], offlineHandled: false };
          }

          if (fallback1Error && !isSchemaMismatchError(fallback1Error)) {
            throw fallback1Error;
          }
          console.warn("Fallback 1 a échoué. Tentative avec payload minimaliste...", fallback1Error);

          // Fallback 2: Payload avec typage strict garanti (fee_type, type, nature obligatoires)
          const minimalPayload: any = {
            school_id: user.school_id,
            student_id: selectedStudent.id,
            amount: amount,
            currency: currency,
            payment_method: finalPaymentMethod,
            fee_type: isAdHoc ? 'DIVERS' : feeType,
            type: mappedType,
            nature: mappedType
          };
          if (paymentPayload.academic_year_id) minimalPayload.academic_year_id = paymentPayload.academic_year_id;
          if (paymentPayload.campus_id) minimalPayload.campus_id = paymentPayload.campus_id;

          const { data: minData, error: minError } = await supabase.from('payments').insert([minimalPayload]).select();

          if (!minError && minData && minData.length > 0) {
            return { record: minData[0], offlineHandled: false };
          } else if (minError) {
            console.error("Erreur critique d'insertion paiement:", minError);
            throw minError;
          } else {
            // Génération d'un id de secours si la table refuse la sélection mais a accepté l'insertion
            return { record: { id: crypto.randomUUID(), ...minimalPayload }, offlineHandled: false };
          }
        }

        return { record: null, offlineHandled: false };
      };

      let paymentRecord: any = null;
      let insertResult: { record: any; offlineHandled: boolean };

      try {
        insertResult = await executePaymentInsertWithFallback();
      } catch (insertErr: any) {
        if (
          isStrictInscriptionOrderDbError(insertErr) &&
          (selectedStudent?.isReenrollment || selectedStudent?.inscriptionIsPaid)
        ) {
          console.warn("Déclencheur SQL check_payment_order obsolète détecté pour élève réinscrit/exonéré — tentative d'auto-réparation...");
          const repairResult = await tryRepairPaymentOrderTrigger();
          if (repairResult.repaired) {
            toast.info('Règle de réinscription synchronisée avec la base de données. Validation du règlement...');
            insertResult = await executePaymentInsertWithFallback();
          } else {
            throw insertErr;
          }
        } else {
          throw insertErr;
        }
      }

      if (insertResult.offlineHandled) {
        return;
      }
      paymentRecord = insertResult.record;

      if (paymentRecord) {
        const data = paymentRecord;
        const isMobilePending = false; // Les règlements Mobile Money au guichet avec référence SMS sont immédiatement certifiés et valides

        // Pour tous les paiements réguliers (Cash, Virement, Dépôt, MonCash certifié, Portefeuille) :
        // Mettre à jour le solde et les statuts immédiatement.
        if (!isMobilePending) {
          if (paymentMethod === 'Portefeuille') {
            const updateField = currency === 'USD' ? 'wallet_balance_usd' : 'wallet_balance_htg';
            const walletBalance = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
            const newBalance = Math.max(0, walletBalance - amount);
            await supabase.from('students').update({ [updateField]: newBalance }).eq('id', selectedStudent.id);
            setSelectedStudent((prev: any) => prev ? { ...prev, [updateField]: newBalance } : prev);
          } else if (feeType === 'CREDIT_PORTEFEUILLE') {
            const updateField = currency === 'USD' ? 'wallet_balance_usd' : 'wallet_balance_htg';
            const walletBalance = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
            const newBalance = walletBalance + amount;
            await supabase.from('students').update({ [updateField]: newBalance }).eq('id', selectedStudent.id);
            setSelectedStudent((prev: any) => prev ? { ...prev, [updateField]: newBalance } : prev);
          }

          // AUTO-ENROLLMENT LOGIC: Si l'étudiant n'était pas inscrit, on l'inscrit automatiquement
          if (selectedStudent.isNotEnrolledInTargetYear) {
            try {
              const enrollPayload: any = {
                school_id: user.school_id,
                student_id: selectedStudent.id,
                class_id: selectedStudent.class_id || selectedStudent.class?.id,
                enrollment_date: new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0],
                status: 'ACTIVE'
              };
              if (targetYearId) enrollPayload.academic_year_id = targetYearId;

              const { error: enrollErr } = await supabase.from('enrollments').insert(enrollPayload);
              
              if (enrollErr && enrollErr.code === '42703') {
                const { academic_year_id, ...fallback } = enrollPayload;
                await supabase.from('enrollments').insert(fallback);
              }
              await syncStudentBaseClassIfActiveYear({
                studentId: selectedStudent.id,
                schoolId: user.school_id,
                academicYearId: targetYearId || null,
                classId: enrollPayload.class_id || null,
              });
              console.log(`${terminology.student} auto-inscrit avec succès suite au paiement.`);
            } catch (enrollErr) {
              console.error("Erreur lors de l'auto-inscription:", enrollErr);
            }
          }

          const refCode = referenceNumber ? referenceNumber : `RCP-${data.id.substring(0, 8).toUpperCase()}`;
          setTransactionRef(refCode);

          const studentWalletBefore = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
          const studentWalletAfter = paymentMethod === 'Portefeuille'
            ? Math.max(0, studentWalletBefore - amount)
            : feeType === 'CREDIT_PORTEFEUILLE'
            ? (studentWalletBefore + amount)
            : studentWalletBefore;

          const frozenSealedReceipt = {
            receiptNumber: refCode,
            amount: amount,
            currency: currency,
            feeType: feeType,
            feeTypeLabel: mappedType,
            paymentMethod: finalPaymentMethod,
            bankName: (paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') ? bankName : null,
            depositDate: (paymentMethod === 'Dépôt Bancaire' && depositDate) ? depositDate : getLocalTodayString(),
            paymentDateTime: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute:'2-digit'})}`,
            cashierName: cashierName || user?.full_name || 'Comptabilité',
            student: {
              id: selectedStudent.id,
              fullName: selectedStudent.fullName || `${selectedStudent.first_name || ''} ${selectedStudent.last_name || ''}`.trim(),
              classe: selectedStudent.classe || selectedStudent.class?.name || 'Non assignée',
              reference_number: selectedStudent.reference_number || null,
              campus_id: selectedStudent.campus_id || currentCampusId,
              campus_name: selectedStudent.campus_name
            },
            financialSnapshot: {
              dueText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'due'),
              paidText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'paid'),
              resteText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'reste', montantReel, currency, paymentLogic),
              soldeText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'solde', montantReel, currency),
              plannedUSD: (feeType === 'DIVERS' ? selectedStudent?.miscUSD : feeType === 'SCOLARITE' ? selectedStudent?.scolariteUSD : feeType === 'INSCRIPTION' ? selectedStudent?.inscriptionUSD : 0) || 0,
              walletBalanceBefore: studentWalletBefore,
              walletBalanceAfter: studentWalletAfter
            },
            exchangeRate: currentExchangeRate,
            moncashTransactionData: moncashTransactionData || (finalPaymentMethod === 'MonCash' ? {
              orderId: moncashOrderId,
              transactionId: referenceNumber || undefined,
              serverStatus: 'VALIDE'
            } : null)
          };

          setSealedReceiptData(frozenSealedReceipt);
          
          // SYNC STATUS LOGIC: Update student and enrollment status based on certified multi-currency audit
          try {
            const audit = await computeCertifiedStudentArrears({
              studentId: selectedStudent.id,
              schoolId: user?.school_id,
              exchangeRateFallback: currentExchangeRate
            });
            const debtValue = audit.totalArrears;

            // We only auto-promote students who are currently En Attente, Actif or Reliquat
            // We don't touch Inactif or Radié students automatically
            const statusesToSync = ['Actif', 'Reliquat', 'En attente', 'En Attente', 'WAITING_PAYMENT'];
            
            if (statusesToSync.includes(selectedStudent.status) || !selectedStudent.status) {
              let nextStatus = debtValue > 5 ? 'Reliquat' : 'Actif';
              await supabase.from('students').update({ status: nextStatus }).eq('id', selectedStudent.id);
              
              // If the student is now fully cleared (Actif), enforce enrollment activation
              if (nextStatus === 'Actif') {
                await supabase.from('enrollments')
                  .update({ status: 'ACTIVE' })
                  .eq('student_id', selectedStudent.id)
                  .eq('academic_year_id', targetYearId);
                await syncStudentBaseClassIfActiveYear({
                  studentId: selectedStudent.id,
                  schoolId: user.school_id,
                  academicYearId: targetYearId || null,
                  classId: selectedStudent.class_id || selectedStudent.class?.id || null,
                });
                console.log("Dossier d'inscription activé car l'élève est à jour.");
              }
              
              console.log(`Statut étudiant synchronisé: ${nextStatus} (Dette: ${debtValue})`);
            }
          } catch (syncErr) {
            console.error("Erreur de synchronisation des statuts:", syncErr);
          }
        }
        
        setShowReceipt(true);
        if (paymentMethod === 'MonCash' || paymentMethod === 'Natcash') {
          toast.success(`Paiement ${paymentMethod} validé avec succès ! Reçu officiel émis.`);
        }
        if (selectedStudent?.id && targetYearId) {
          loadStudentDetails(selectedStudent.id, targetYearId);
        }
        emitFinanceDataUpdated(user.school_id);

        AuditLogger.log({
          school_id: user.school_id,
          user_id: (await supabase.auth.getUser()).data.user?.id || '',
          action: 'PAYMENT_PROCESSED',
          entity_type: 'payment',
          entity_id: data.id,
          details: { student_id: selectedStudent.id, amount, currency, feeType, paymentMethod, approved_by_superior: activeSuperiorName || null }
        });
        setAuthorizedSuperiorName(null);
      }
    } catch (err: any) {
      const offlineAmount = parseFloat(montantReel);
      if (isTransientNetworkError(err) && Number.isFinite(offlineAmount) && offlineAmount > 0) {
        try {
          const isAdHocErr = feeType.startsWith('ADHOC_');
          const offlineRec = await enqueueOfflineReceipt({
            schoolId: user.school_id,
            userId: user.id,
            studentId: selectedStudent.id,
            studentName: selectedStudent.fullName || `${selectedStudent.first_name || ''} ${selectedStudent.last_name || ''}`.trim(),
            campusId: selectedStudent.campus_id || currentCampusId || null,
            academicYearId: targetYearId || null,
            amount: offlineAmount,
            currency: currency === 'USD' ? 'USD' : 'HTG',
            paymentMethod,
            feeType: isAdHocErr ? 'DIVERS' : feeType,
            mappedType: feeType,
            description: `Encaissement hors-ligne (${feeType})`,
            referenceNumber: referenceNumber || null,
            exchangeRate: currentExchangeRate || 140,
            amountHtgEquivalent: currency === 'USD' ? Math.round(offlineAmount * (currentExchangeRate || 140) * 100) / 100 : offlineAmount,
            amountUsdEquivalent: currency === 'USD' ? offlineAmount : Math.round((offlineAmount / (currentExchangeRate || 140)) * 100) / 100,
            cashierName: cashierName || user?.full_name || 'Comptabilité',
          });
          setTransactionRef(offlineRec.provisionalNumber);
          setShowReceipt(true);
          toast.success(`Connexion coupée — reçu provisoire ${offlineRec.provisionalNumber} chiffré localement pour synchronisation.`);
          return;
        } catch (offlineErr: any) {
          console.error("Erreur sauvegarde hors-ligne:", offlineErr);
        }
      }
      if (err?.code === 'P0001') {
        const msg = String(err.message || '');
        console.warn("Validation métier base de données (P0001):", msg);
        const isInscriptionTrigger = isStrictInscriptionOrderDbError(err);
        if (isInscriptionTrigger && !selectedStudent?.inscriptionIsPaid) {
          setShowPaymentOrderSqlFix(false);
          handleFeeTypeChange('INSCRIPTION');
          toast.error(msg);
          setApiError(msg);
        } else if (isInscriptionTrigger && (selectedStudent?.isReenrollment || selectedStudent?.inscriptionIsPaid)) {
          const hintMsg = `${msg} Cet élève est déjà réinscrit ou exonéré dans l'application : exécutez le script SQL ci-dessous une seule fois dans le SQL Editor de Supabase pour autoriser les versements directs de réinscription.`;
          setShowPaymentOrderSqlFix(true);
          toast.error(msg);
          setApiError(hintMsg);
        } else {
          setShowPaymentOrderSqlFix(false);
          toast.error(msg);
          setApiError(msg);
        }
      } else {
        setShowPaymentOrderSqlFix(false);
        console.error("Critique Scellage:", err);
        setApiError("ÉCHEC DE SCELLAGE : " + (err.message || "Erreur Cloud."));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showReceipt) {
    return (
      <div className="w-full max-w-5xl mx-auto space-y-5 sm:space-y-6 animate-in fade-in duration-300 pb-16 px-2 sm:px-4">
        {/* BARRE DE REÇU & IMPRESSION FLUIDE (ZERO COUPURE, SANS WHATSAPP) */}
        <div className="sticky top-0 sm:top-2 z-30 bg-white/95 backdrop-blur-md p-3 sm:p-3.5 rounded-2xl shadow-lg shadow-slate-900/5 border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
          {/* Identité de la transaction scellée */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <CheckCircle2 size={20} className="stroke-[2.5]" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight whitespace-nowrap">
                  Transaction scellée
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (transactionRef) {
                      navigator.clipboard.writeText(transactionRef);
                      setCopiedRef(true);
                      toast.success("Référence copiée !");
                      setTimeout(() => setCopiedRef(false), 2000);
                    }
                  }}
                  className="bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 font-mono text-[10px] font-bold px-2 py-0.5 rounded-md border border-slate-200 inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
                  title="Copier la référence"
                >
                  {copiedRef ? <Check size={10} className="text-emerald-600" /> : <Copy size={10} />}
                  <span>#{transactionRef}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-600 mt-0.5">
                <span className="font-bold text-slate-900 whitespace-nowrap">
                  {selectedStudent.fullName}
                </span>
                <span className="text-slate-300">•</span>
                <span className="font-semibold text-indigo-700 whitespace-nowrap">
                  {sealedReceiptData?.studentClass ||
                    selectedStudent?.allEnrollments?.find((e: any) => e.academic_year_id === targetYearId)?.class?.name ||
                    selectedStudent.classe ||
                    'N/A'}
                </span>
                <span className="text-slate-300">•</span>
                <span className="font-mono font-black text-emerald-700 whitespace-nowrap">
                  {(sealedReceiptData?.amount ?? parseFloat(montantReel || '0')).toLocaleString()} {sealedReceiptData?.currency || currency}
                </span>
              </div>
            </div>
          </div>

          {/* Hub d'impression épuré */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => handlePosFormatChange('80mm')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  posFormat === '80mm'
                    ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Format Standard POS 80mm"
              >
                80 mm
              </button>
              <button
                type="button"
                onClick={() => handlePosFormatChange('58mm')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  posFormat === '58mm'
                    ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Format Compact POS 58mm"
              >
                58 mm
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 sm:flex-none px-4 sm:px-5 py-2 bg-slate-900 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-2 active:scale-[0.98] cursor-pointer whitespace-nowrap"
              title={`Imprimer le ticket ${posFormat} (Entrée)`}
            >
              <Printer size={15} className="shrink-0" />
              <span>Imprimer</span>
              <kbd className="hidden sm:inline-flex items-center text-[9.5px] font-mono bg-white/15 px-1.5 py-0.5 rounded border border-white/20">
                ↵
              </kbd>
            </button>

            <button
              type="button"
              onClick={resetAllFields}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 active:scale-[0.98] cursor-pointer whitespace-nowrap"
              title="Nouvel encaissement"
            >
              <PlusCircle size={14} className="text-slate-500 shrink-0" />
              <span>Nouveau</span>
            </button>
          </div>
        </div>

        {/* MODAL DE CONTRÔLE RAPIDE DU QR CODE D'AUTHENTICITÉ */}
        {showQrVerificationPreview && (
          <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:hidden animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden text-slate-900">
              <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-slate-950 p-5 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/30 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                    <QrCode size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white">Vérification QR Code</h3>
                    <p className="text-[11px] text-indigo-200 font-medium">Scellé d'authenticité de la transaction</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowQrVerificationPreview(false)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-6 text-center space-y-4">
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 inline-block shadow-inner mx-auto">
                  {receiptQrDataUrl ? (
                    <img
                      src={receiptQrDataUrl}
                      alt="QR Code"
                      className="w-48 h-48 object-contain mx-auto rounded-lg"
                    />
                  ) : (
                    <div className="w-48 h-48 flex items-center justify-center bg-gray-100">
                      <Loader2 size={32} className="animate-spin text-indigo-600" />
                    </div>
                  )}
                </div>

                <div>
                  <div className="inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-full text-xs font-black">
                    <ShieldCheck size={13} className="text-emerald-600" />
                    <span>Signature : {receiptQrSignature || `EDN-${transactionRef}`}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-2 font-medium">
                    Ce QR code est imprimé en bas du reçu. Tout smartphone ou lecteur de caisse le scanne pour attester instantanément de la validité du paiement.
                  </p>
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (receiptQrUrl) {
                        window.open(receiptQrUrl, '_blank');
                      }
                    }}
                    className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-1.5"
                  >
                    <Eye size={14} />
                    <span>Ouvrir la page de vérification</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQrVerificationPreview(false)}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Partage WhatsApp désactivé volontairement après encaissement */}

        {/* CARD RÉCAPITULATIVE TRANSACTION MONCASH (ID UNIQUE, DATE INITIATIVE, STATUT VALIDATION SERVEUR) */}
        {(moncashTransactionData || paymentMethod === 'MonCash') && (
          <div className="w-full max-w-xl mx-auto print:hidden animate-in fade-in duration-300">
            <MonCashTransactionCard
              data={moncashTransactionData || {
                orderId: referenceNumber || transactionRef || `MC-${Date.now()}`,
                transactionId: referenceNumber || undefined,
                paymentId: transactionRef ? transactionRef.replace('RCP-', '') : undefined,
                initiatedAt: new Date().toISOString(),
                serverStatus: 'VALIDE',
                serverStatusRaw: 'VALIDE',
                amount: parseFloat(montantReel || '0'),
                currency: currency,
                payerPhone: referenceNumber || selectedStudent?.parent_phone || selectedStudent?.phone || '',
                studentName: selectedStudent?.fullName || `${selectedStudent?.first_name || ''} ${selectedStudent?.last_name || ''}`.trim(),
                studentClass: selectedStudent?.classe || selectedStudent?.class?.name,
                feeTypeLabel: feeTypeOptions.find(o => o.value === feeType)?.label || feeType,
                verificationMethod: 'Validation MonCash & Polling Supabase',
                schoolId: user.school_id
              }}
              onStatusUpdated={(newStatus, updatedRecord) => {
                setMoncashTransactionData(prev => prev ? {
                  ...prev,
                  serverStatus: newStatus,
                  serverStatusRaw: updatedRecord?.status || newStatus
                } : null);
              }}
            />
          </div>
        )}

        {/* PODIUM D'APERÇU HAUTE FIDÉLITÉ (80MM / 58MM THERMIQUE) */}
        <div className="w-full bg-slate-100/70 p-3 sm:p-6 md:p-8 rounded-[2rem] border border-slate-200/90 shadow-inner flex flex-col items-center relative print:bg-white print:p-0 print:border-none print:shadow-none print:rounded-none">
          {/* BARRE FLOTTANTE D'ÉTAT D'IMPRESSION */}
          <div className={`w-full ${posFormat === '58mm' ? 'max-w-[58mm]' : 'max-w-[80mm]'} transition-all duration-200 flex items-center justify-between text-[11px] font-bold text-slate-500 mb-3 px-1 print:hidden`}>
            <span className="flex items-center gap-1.5 text-slate-600">
              <Eye size={12} className="text-indigo-600" />
              <span>Aperçu Réel Ticket {posFormat}</span>
            </span>
            <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-slate-200 text-slate-600 font-mono font-semibold">
              {posFormat === '58mm' ? 'Mobile POS (32 col)' : 'Epson POS (48 col)'}
            </span>
          </div>

          {/* TICKET DE CAISSE THERMIQUE 58MM / 80MM */}
          <div
            id="thermal-receipt"
            className={`bg-white ${posFormat === '58mm' ? 'p-3 w-[58mm] max-w-[58mm]' : 'p-4 sm:p-6 w-[80mm] max-w-[80mm]'} transition-all duration-200 mx-auto shadow-2xl shadow-slate-900/10 rounded-2xl border border-slate-200 text-black font-sans leading-tight flex flex-col relative print:shadow-none print:border-none print:m-0 print:rounded-none`}
          >
            {/* LIGNE DE DÉCOUPE SUPÉRIEURE STYLISÉE */}
            <div className="w-full flex justify-between items-center opacity-30 text-[6px] tracking-[0.25em] mb-2 font-mono print:hidden select-none" aria-hidden="true">
              <span>• • • • • • • • • • • • • • • • • • • • • • • • • •</span>
            </div>

            {/* HEADER SCOLAIRE */}
            <div className="w-full text-center border-b-2 border-black pb-2 mb-2.5">
              {schoolDetails?.logo_url && (
                <img
                  src={schoolDetails.logo_url}
                  alt="Logo"
                  className={`${posFormat === '58mm' ? 'h-10' : 'h-14'} mx-auto mb-1.5 object-contain`}
                  referrerPolicy="no-referrer"
                />
              )}
              <h1 className={`${posFormat === '58mm' ? 'text-[11px]' : 'text-[13px]'} font-black uppercase leading-snug tracking-tight text-black`}>
                {schoolDetails?.name || 'ÉTABLISSEMENT SCOLAIRE'}
              </h1>
              {(() => {
                const studentCampus = campuses?.find(c => c.id === (selectedStudent?.campus_id || currentCampusId));
                const campusTitle = studentCampus?.name || schoolDetails?.campus_name;
                return campusTitle ? (
                  <p className={`${posFormat === '58mm' ? 'text-[8px]' : 'text-[9.5px]'} font-black uppercase tracking-wider text-black mt-0.5`}>
                    Annexe / Campus : {campusTitle}
                  </p>
                ) : null;
              })()}
              <div className={`${posFormat === '58mm' ? 'text-[7.5px]' : 'text-[8.5px]'} font-bold text-gray-700 italic mt-0.5 space-y-0.5`}>
                {schoolDetails?.address && <p>{schoolDetails.address}</p>}
                {schoolDetails?.phone && <p>Téls: {schoolDetails.phone}</p>}
              </div>
            </div>

            {/* TITRE DU DOCUMENT AVEC CODE-BARRES */}
            <div className="w-full text-center mb-2.5 py-1.5 bg-gray-100 rounded border border-gray-300 print:bg-gray-100">
              <h2 className={`${posFormat === '58mm' ? 'text-[10px]' : 'text-[12px]'} font-black tracking-widest uppercase`}>REÇU DE CAISSE OFFICIEL</h2>
              <p className={`${posFormat === '58mm' ? 'text-[8px]' : 'text-[9px]'} font-black font-mono mt-0.5`}>#{sealedReceiptData?.receiptNumber || transactionRef}</p>
              {/* Pattern simulation code-barres thermique propre */}
              <div className={`${posFormat === '58mm' ? 'w-24' : 'w-32'} mx-auto my-1 flex justify-center items-center gap-[1.5px] opacity-80 h-3 overflow-hidden select-none`} aria-hidden="true">
                {[1, 2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 3, 2, 1, 2, 1, 3, 1, 2].map((w, idx) => (
                  <span
                    key={idx}
                    className="h-full bg-black block"
                    style={{ width: `${w}px` }}
                  />
                ))}
              </div>
            </div>

            {/* GRID DETAILED INFORMATION (2 COLONNES COMPACTES) */}
            <div className="w-full grid grid-cols-2 gap-2 text-[9px] mb-3 border-b border-black pb-2">
              <div className="space-y-1">
                <div>
                  <p className="text-[7px] uppercase font-black text-gray-500">Date & Heure</p>
                  <p className="font-bold leading-none">{sealedReceiptData?.paymentDateTime || `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute:'2-digit'})}`}</p>
                </div>
                <div>
                  <p className="text-[7px] uppercase font-black text-gray-500">Caissier</p>
                  <p className="font-bold leading-none">{sealedReceiptData?.cashierName || cashierName || 'Comptabilité'}</p>
                </div>
              </div>
              <div className="space-y-1 text-right border-l border-gray-200 pl-2">
                <div>
                  <p className="text-[7px] uppercase font-black text-gray-500">Élève</p>
                  <p className="font-black text-[10px] leading-tight">{sealedReceiptData?.student?.fullName || selectedStudent.fullName}</p>
                  <p className="text-[8px] font-bold text-gray-600 italic">{sealedReceiptData?.student?.classe || selectedStudent.classe || 'Non assignée'}</p>
                  {(sealedReceiptData?.student?.reference_number || selectedStudent.reference_number) && (
                    <p className="text-[7px] font-mono text-gray-500">Mat: {sealedReceiptData?.student?.reference_number || selectedStudent.reference_number}</p>
                  )}
                </div>
              </div>
            </div>

            {/* TYPE DE FRAIS & MODE DE PAIEMENT */}
            <div className="w-full text-[9px] mb-3 space-y-1.5 border-b border-dashed border-gray-400 pb-2">
              <div className="flex justify-between items-start py-0.5">
                <span className="font-bold uppercase text-gray-600 shrink-0">Type de Frais Payé :</span>
                <div className="text-right pl-2">
                  <span className="font-black text-[11px] block text-black uppercase">
                    {sealedReceiptData?.feeTypeLabel || (
                      feeType.startsWith('ADHOC_') 
                        ? selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''))?.name || 'Campagne Spéciale'
                        : feeType === 'INSCRIPTION' 
                        ? (selectedStudent.isReenrollment ? 'Frais de Réinscription' : "Frais d'Inscription") 
                        : feeType === 'SCOLARITE' 
                        ? `Frais de Scolarité (${terminology.tuition})` 
                        : feeType === 'DIVERS'
                        ? 'Frais Divers Obligatoires'
                        : feeType === 'CREDIT_PORTEFEUILLE'
                        ? `Recharge Portefeuille ${terminology.student || 'Élève'}`
                        : 'Frais Divers'
                    )}
                  </span>
                  {/* Mention explicite si barème initialement fixé en USD */}
                  {(() => {
                    let plannedUSD = sealedReceiptData?.financialSnapshot?.plannedUSD || 0;
                    if (!plannedUSD) {
                      if (feeType === 'DIVERS') plannedUSD = selectedStudent?.miscUSD || 0;
                      else if (feeType === 'SCOLARITE') plannedUSD = selectedStudent?.scolariteUSD || 0;
                      else if (feeType === 'INSCRIPTION') plannedUSD = selectedStudent?.inscriptionUSD || 0;
                      else if (feeType.startsWith('ADHOC_')) {
                        const camp = selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
                        if (camp?.currency === 'USD') plannedUSD = camp.amount || 0;
                      }
                    }

                    if (plannedUSD > 0) {
                      return (
                        <span className="inline-block mt-0.5 text-[8px] font-black text-amber-900 bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded">
                          Barème fixé en Dollars : ${plannedUSD} USD
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>
              <div className="flex justify-between items-center py-0.5">
                <span className="font-bold uppercase text-gray-600">Mode de Règlement :</span>
                <span className="font-black text-[10px] text-black">{sealedReceiptData?.paymentMethod || paymentMethod}</span>
              </div>
              {(sealedReceiptData?.paymentMethod === 'MonCash' || paymentMethod === 'MonCash') && (
                <>
                  {(sealedReceiptData?.moncashTransactionData?.transactionId || moncashTransactionData?.transactionId || referenceNumber) && (
                    <div className="flex justify-between items-center py-0.5 text-[8px]">
                      <span className="font-bold uppercase text-gray-500">ID Trans. MonCash:</span>
                      <span className="font-mono font-black">{sealedReceiptData?.moncashTransactionData?.transactionId || moncashTransactionData?.transactionId || referenceNumber}</span>
                    </div>
                  )}
                  {(sealedReceiptData?.moncashTransactionData?.orderId || moncashTransactionData?.orderId) && (
                    <div className="flex justify-between items-center py-0.5 text-[7.5px]">
                      <span className="font-medium uppercase text-gray-500">Réf. Commande:</span>
                      <span className="font-mono font-bold text-gray-700">{sealedReceiptData?.moncashTransactionData?.orderId || moncashTransactionData?.orderId}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center py-0.5 text-[7.5px]">
                    <span className="font-semibold uppercase text-gray-500">Validation:</span>
                    <span className="font-bold text-black uppercase">
                      {sealedReceiptData?.moncashTransactionData?.serverStatus === 'VALIDE' || moncashTransactionData?.serverStatus === 'VALIDE' ? 'CERTIFIÉ DIGICEL EN TEMPS RÉEL' : 'VALIDÉ'}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* DÉTAILS FINANCIERS & SITUATION */}
            <div className="w-full space-y-1 text-[9px] mb-3 bg-gray-50 p-2 rounded border border-gray-200 print:bg-white print:border-black">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-gray-600">Total Dû (Engagement) :</span>
                <span className="font-bold">{sealedReceiptData?.financialSnapshot?.dueText || getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'due')}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-semibold text-gray-600">Déjà Versé :</span>
                <span className="font-bold">{sealedReceiptData?.financialSnapshot?.paidText || getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'paid')}</span>
              </div>
            </div>

            {/* NET PERÇU (BOX DE MISE EN VALEUR CLAIR MONOCHROME) */}
            <div className="w-full border-2 border-black rounded-lg p-2.5 mb-3 text-center bg-gray-50 text-black">
              <p className="text-[8px] font-black uppercase tracking-wider text-gray-700">Net Perçu (Montant Réglé)</p>
              <p className={`${posFormat === '58mm' ? 'text-[14px]' : 'text-[17px]'} font-black tracking-tight leading-none mt-1 text-black font-mono`}>
                {(sealedReceiptData?.amount ?? parseFloat(montantReel || '0')).toLocaleString()} <span className={`${posFormat === '58mm' ? 'text-[9.5px]' : 'text-[11px]'} font-bold`}>{sealedReceiptData?.currency || currency}</span>
              </p>

              {/* BLOC CONVERSION DE TAUX DE CHANGE TRANSPARENT ET EXPLICITE */}
              {(() => {
                const paidAmount = sealedReceiptData?.amount ?? parseFloat(montantReel || '0');
                const isUSD = (sealedReceiptData?.currency || currency) === 'USD';
                const rate = sealedReceiptData?.exchangeRate || currentExchangeRate || 140;
                let plannedUSD = sealedReceiptData?.financialSnapshot?.plannedUSD || 0;
                if (!plannedUSD) {
                  if (feeType === 'DIVERS') plannedUSD = selectedStudent?.miscUSD || 0;
                  else if (feeType === 'SCOLARITE') plannedUSD = selectedStudent?.scolariteUSD || 0;
                  else if (feeType === 'INSCRIPTION') plannedUSD = selectedStudent?.inscriptionUSD || 0;
                  else if (feeType.startsWith('ADHOC_')) {
                    const camp = selectedStudent.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
                    if (camp?.currency === 'USD') plannedUSD = camp.amount || 0;
                  }
                }

                if (isUSD) {
                  const equivHTG = Math.round((paidAmount * rate) * 100) / 100;
                  return (
                    <div className="mt-2 pt-2 border-t border-black/25 text-left space-y-1 bg-white p-2 rounded border border-black/10">
                      <div className="flex justify-between items-center text-[8.5px] font-black text-black">
                        <span className="uppercase text-gray-700">Taux de conversion appliqué :</span>
                        <span className="font-mono bg-black text-white px-1.5 py-0.5 rounded text-[8px] font-black">
                          1 USD = {rate} HTG
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-[8px] font-bold text-gray-800">
                        <span>Montant versé (Devise USD) :</span>
                        <span className="font-mono font-black">${paidAmount.toLocaleString()} USD</span>
                      </div>
                      <div className="flex justify-between items-center text-[8.5px] font-black text-black border-t border-dashed border-gray-300 pt-0.5">
                        <span>Contre-valeur perçue (HTG) :</span>
                        <span className="font-mono">{equivHTG.toLocaleString()} HTG</span>
                      </div>
                    </div>
                  );
                }

                if (!isUSD && plannedUSD > 0 && rate > 0) {
                  const equivUSD = (paidAmount / rate).toFixed(2);
                  return (
                    <div className="mt-2 pt-2 border-t border-black/25 text-left space-y-1 bg-white p-2 rounded border border-black/10">
                      <div className="flex justify-between items-center text-[8.5px] font-black text-black">
                        <span className="uppercase text-gray-700">Taux de conversion appliqué :</span>
                        <span className="font-mono bg-black text-white px-1.5 py-0.5 rounded text-[8px] font-black">
                          1 USD = {rate} HTG
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-[8px] font-bold text-gray-800">
                        <span>Barème fixé en Dollars :</span>
                        <span className="font-mono font-black">${plannedUSD} USD</span>
                      </div>
                      <div className="flex justify-between items-center text-[8px] font-bold text-gray-800">
                        <span>Valeur équivalente couverte :</span>
                        <span className="font-mono font-black">≈ ${equivUSD} USD</span>
                      </div>
                      <div className="flex justify-between items-center text-[8.5px] font-black text-black border-t border-dashed border-gray-300 pt-0.5">
                        <span>Montant effectif encaissé en Gourdes :</span>
                        <span className="font-mono">{paidAmount.toLocaleString()} HTG</span>
                      </div>
                    </div>
                  );
                }

                return null;
              })()}
            </div>

            {/* ENGAGEMENT ET RESTE */}
            <div className="w-full space-y-1 text-[9px] mb-4 border-b border-black pb-2">
              {(sealedReceiptData?.feeType || feeType) === 'CREDIT_PORTEFEUILLE' ? (
                <div className="flex justify-between items-center font-bold">
                  <span>Nouveau Solde Portefeuille :</span>
                  <span>{(sealedReceiptData?.financialSnapshot?.walletBalanceAfter ?? (((currency === 'USD' ? (selectedStudent?.wallet_balance_usd || 0) : (selectedStudent?.wallet_balance_htg || 0)) + parseFloat(montantReel || '0')))).toLocaleString()} {sealedReceiptData?.currency || currency}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between items-center font-bold">
                    <span>Reste sur Motif :</span>
                    <span className="text-[10px] font-black">{sealedReceiptData?.financialSnapshot?.resteText || getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'reste', montantReel, currency, paymentLogic)}</span>
                  </div>
                  <div className="flex justify-between items-center text-[8px] text-gray-600 italic">
                    <span>Solde Global (Session) :</span>
                    <span className="font-bold">{sealedReceiptData?.financialSnapshot?.soldeText || getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'solde', montantReel, currency)}</span>
                  </div>
                  {sealedReceiptData?.financialSnapshot?.walletBalanceAfter !== undefined && (sealedReceiptData?.paymentMethod === 'Portefeuille' || paymentMethod === 'Portefeuille') && (
                    <div className="flex justify-between items-center text-[8px] text-indigo-950 font-bold bg-indigo-50/90 px-1.5 py-0.5 rounded border border-indigo-200 mt-1">
                      <span>Nouveau Solde Portefeuille {terminology.student || 'Élève'} :</span>
                      <span className="font-mono font-black">{sealedReceiptData.financialSnapshot.walletBalanceAfter.toLocaleString()} {sealedReceiptData?.currency || currency}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* BLOC QR CODE UNIQUE D'AUTHENTICITÉ (SCAN RAPIDE SMARTPHONE) */}
            <div className="w-full my-2.5 p-2 bg-gray-50 rounded border border-black/30 text-center flex flex-col items-center justify-center print:bg-white print:border-black">
              <div className="bg-white p-1 rounded border border-black/40 mb-1 inline-block">
                {receiptQrDataUrl ? (
                  <img
                    src={receiptQrDataUrl}
                    alt="QR Code d'Authenticité"
                    className={`${posFormat === '58mm' ? 'w-20 h-20' : 'w-24 h-24 sm:w-28 sm:h-28'} object-contain mx-auto block`}
                  />
                ) : (
                  <div className={`${posFormat === '58mm' ? 'w-20 h-20' : 'w-24 h-24 sm:w-28 sm:h-28'} flex items-center justify-center bg-gray-100`}>
                    <QrCode size={posFormat === '58mm' ? 24 : 30} className="text-gray-400" />
                  </div>
                )}
              </div>
              <p className="text-[7.5px] font-black uppercase tracking-wider text-black">
                Scan Rapide • Vérification d'Authenticité
              </p>
              <p className="text-[7px] font-mono font-bold text-gray-800 mt-0.5">
                Scellé : {receiptQrSignature || `EDN-${transactionRef}`}
              </p>
              <p className="text-[6.5px] text-gray-600 italic mt-0.5">
                Scannez avec la caméra de votre smartphone pour attester la validité
              </p>
            </div>

            {/* SIGNATURE & CACHET NUMÉRIQUE */}
            <div className="w-full text-center space-y-2 mt-2">
              <div className="w-3/4 mx-auto space-y-1 pt-1">
                <div className="h-6 border-b border-black"></div>
                <p className="text-[7px] font-black uppercase tracking-widest text-slate-800">Sign. Caissier : {cashierName || 'Direction'}</p>
              </div>

              <div className="py-1 px-2 border border-black/30 rounded bg-gray-50/70 inline-block mx-auto text-[7.5px] font-bold text-gray-700">
                ✓ Scellé Certifié par le Système • Conservez ce reçu précieux
              </div>
            </div>

            {/* BUFFER MARGE DE COUPE (AUTO-CUTTER EPSON PRINTER) */}
            <div className="w-full pt-3 mt-2 border-t border-dashed border-gray-400 text-center">
              <p className="text-[7px] font-black uppercase tracking-[0.25em] opacity-60 text-gray-500 print:text-black select-none">- - - MARGE DE COUPE POS - - -</p>
              <div className="h-6 print:h-12"></div>
            </div>
          </div>

          {/* RAPPEL FLOTTANT D'IMPRESSION EN BAS DU TICKET */}
          <div className="mt-4 flex items-center gap-3 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-black rounded-xl shadow-lg shadow-slate-900/10 flex items-center gap-2 active:scale-95 transition-all cursor-pointer ring-1 ring-slate-800"
            >
              <Printer size={14} />
              <span>Imprimer le Reçu ({posFormat})</span>
            </button>
          </div>
        </div>

        <style>{`
          @media print {
            body * { visibility: hidden !important; background: white !important; color: black !important; margin: 0 !important; padding: 0 !important; }
            .print\\:hidden { display: none !important; }
            #thermal-receipt { 
              visibility: visible !important;
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: ${posFormat === '58mm' ? '54mm' : '76mm'} !important;
              max-width: ${posFormat === '58mm' ? '54mm' : '76mm'} !important;
              margin: 0 !important;
              padding: ${posFormat === '58mm' ? '1.5mm' : '3mm'} !important;
              display: flex !important;
              flex-direction: column !important;
              box-shadow: none !important;
              border: none !important;
              font-family: 'Courier New', Courier, monospace, sans-serif !important;
              color: black !important;
              background: white !important;
              page-break-after: always !important;
              break-after: page !important;
            }
            #thermal-receipt * { 
              visibility: visible !important; 
              color: black !important;
              border-color: black !important;
            }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            @page { size: ${posFormat === '58mm' ? '58mm auto' : '80mm auto'}; margin: 0; }
          }
        `}</style>
      </div>
    );
  }

  const isInscriptionForced = selectedStudent && !selectedStudent.inscriptionIsPaid && (
    (((selectedStudent.inscriptionDue || 0) > 0) && ((selectedStudent.inscriptionDue || 0) > (selectedStudent.inscriptionPaid || 0) + 450)) || 
    (((selectedStudent.inscriptionUSD || 0) > 0) && ((selectedStudent.inscriptionRemainingUSD || 0) > 3.00))
  );
  const miscRemainingDueHTG = selectedStudent?.miscRemainingHTGEquiv !== undefined
    ? Number(selectedStudent.miscRemainingHTGEquiv || 0)
    : Math.max(0, (selectedStudent?.miscDue || 0) - (selectedStudent?.miscPaid || 0));
  const miscRemainingDueUSD = selectedStudent?.miscRemainingUSD !== undefined
    ? Number(selectedStudent.miscRemainingUSD || 0)
    : (selectedStudent?.miscUSD ? Math.max(0, selectedStudent.miscUSD - (selectedStudent?.miscPaidUSD || 0)) : 0);
  const isMiscSubstantial = !selectedStudent?.miscIsPaid && ((miscRemainingDueHTG > 450) || (miscRemainingDueUSD > 3.00));
  const isMiscForced = selectedStudent && !isInscriptionForced && selectedStudent.plan?.is_misc_mandatory && isMiscSubstantial;
  const isFeeTypeLocked = isInscriptionForced || isMiscForced;

  const currentSessionAudit = selectedStudent
    ? dossierAuditSessions.find((s) => s.isCurrentSession && (!targetYearId || s.academicYearId === targetYearId)) ||
      dossierAuditSessions.find((s) => s.isCurrentSession)
    : undefined;
  const targetAcademicYearObj = academicYears.find((y) => y.id === targetYearId) || activeYear;
  const isCurrentTargetFuture = Boolean(
    currentSessionAudit?.isFutureSession ||
    String(targetAcademicYearObj?.status || '').toUpperCase() === 'FUTURE'
  );
  const rawCurrentSessionRemaining = currentSessionAudit
    ? Number(currentSessionAudit.remainingDebt || 0)
    : Math.max(0, Math.round(Number(selectedStudent?.totalRemaining || 0)));
  const currentSessionNonFutureDebt =
    selectedStudent && !isCurrentTargetFuture
      ? (rawCurrentSessionRemaining <= 50 ? 0 : Math.round(rawCurrentSessionRemaining))
      : 0;
  const solvencyMemoVisibility = computeSolvencyMemoVisibility({
    hasSelectedStudent: Boolean(selectedStudent),
    isLoading: loadingDebt,
    globalDebt,
    currentSessionDebt: currentSessionNonFutureDebt,
    isNotEnrolledInTargetYear: Boolean(selectedStudent?.isNotEnrolledInTargetYear)
  });

  if (apiError && !selectedStudent) {
    return (
      <div className="flex h-[60vh] items-center justify-center p-6">
        <RetryableError 
          message={apiError} 
          onRetry={() => window.location.reload()}
          className="max-w-md w-full"
        />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-3 sm:space-y-3.5 animate-in fade-in duration-300 pb-8">
      {/* Header Institutionnel Moderne & Compact */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-white px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl shadow-xs border border-slate-200/90">
        <div className="flex items-center gap-3">
          <div className="p-2 sm:p-2.5 bg-gradient-to-br from-blue-50 to-indigo-50 text-blue-600 rounded-xl border border-blue-100 shadow-2xs">
            <CreditCard size={20} className="stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">Guichet de Régularisation</h2>
              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70 text-[9px] font-black uppercase tracking-wider">
                Caisse & Perception
              </span>
            </div>
            <p className="text-slate-500 text-[11px] mt-0.5">
              Encaissement ({terminology.tuition}), régularisation tarifaire et audit financier
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          <button
            type="button"
            onClick={() => setIsClosureModalOpen(true)}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 border border-slate-700 active:scale-95 cursor-pointer"
          >
            <ShieldCheck size={14} className="text-emerald-400" />
            <span>Clôture de Caisse</span>
          </button>
          {isLocked && (
            <div className="bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-600" />
              <span className="text-emerald-700 font-bold text-xs tracking-tight">Dossier Certifié</span>
            </div>
          )}
        </div>
      </div>

      {apiError && (
        <div className="bg-rose-50 border border-rose-200 p-3 sm:p-3.5 rounded-xl flex items-start gap-2.5 animate-in slide-in-from-top-2">
          <ShieldAlert className="text-rose-600 mt-0.5 flex-shrink-0" size={18} />
          <div className="flex-1 min-w-0">
            <p className="text-rose-800 font-bold text-xs">Erreur de Transaction</p>
            <p className="text-rose-700 text-xs mt-0.5 leading-relaxed">{apiError}</p>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              {showPaymentOrderSqlFix && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL);
                      setCopiedPaymentOrderSql(true);
                      toast.success("Script SQL copié ! Collez-le et exécutez-le dans Supabase SQL Editor, puis réessayez l'encaissement.");
                      setTimeout(() => setCopiedPaymentOrderSql(false), 3000);
                    } catch {
                      toast.error("Impossible de copier automatiquement. Utilisez sql/fix_check_payment_order_reenrollment.sql.");
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                >
                  {copiedPaymentOrderSql ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copiedPaymentOrderSql ? 'Script SQL copié' : 'Copier le script SQL de correction'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setApiError(null);
                  setShowPaymentOrderSqlFix(false);
                }}
                className="text-rose-600 text-[10.5px] font-bold tracking-tight hover:underline cursor-pointer"
              >
                Ignorer
              </button>
            </div>
          </div>
        </div>
      )}

      {globalDebt > 0 && (
        <div className="bg-rose-50/85 border border-rose-200/90 px-3.5 py-3 sm:px-4 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div className="p-2 bg-white text-rose-600 rounded-xl border border-rose-200 shrink-0">
              <ShieldAlert size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-black text-rose-950 leading-snug">
                  Arriérés antérieurs détectés
                </h3>
                <span className="font-mono tabular-nums font-black text-xs sm:text-sm text-rose-700 shrink-0">
                  · {globalDebt.toLocaleString()} HTG
                </span>
              </div>
              <p className="text-xs text-rose-800/90 mt-0.5 leading-relaxed break-words">
                {withFrenchDefiniteArticle(terminology.student, true)} conserve un reliquat non apuré sur{' '}
                {(() => {
                  const debtSessions = dossierAuditSessions.filter(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0);
                  if (debtSessions.length > 0) {
                    return debtSessions.map(s => `${s.academicYearLabel} (${s.remainingDebt.toLocaleString()} HTG)`).join(' · ');
                  }
                  return `son historique (${terminology.academicYears.toLowerCase()} antérieures)`;
                })()}.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full md:w-auto justify-end shrink-0">
            {(() => {
              const firstDebtSession = dossierAuditSessions.find(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0);
              if (!firstDebtSession?.academicYearId) return null;
              return (
                <button
                  type="button"
                  onClick={() => handleSelectTargetYear(firstDebtSession.academicYearId)}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer text-center leading-tight shadow-2xs"
                >
                  Régler {firstDebtSession.academicYearLabel}
                </button>
              );
            })()}
            <button
              type="button"
              onClick={() => setIsDossierModalOpen(true)}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 bg-white hover:bg-rose-100/70 text-rose-800 border border-rose-300 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer text-center leading-tight transition-colors"
            >
              <FileText size={13} className="shrink-0" />
              <span>Réviser le dossier</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-start">
        <div className="lg:col-span-7 min-w-0 space-y-3 sm:space-y-3.5">
          <div className="bg-white rounded-2xl shadow-xs border border-slate-200/90 p-3.5 sm:p-4.5 space-y-3 sm:space-y-3.5">
            {loading ? (
              <div className="py-8">
                <FluidLoadingState 
                  message="Initialisation du module finance..." 
                  subtext="Synchronisation des dettes et tarifs..." 
                  onRetry={() => {
                    clearNetworkFailureWindow();
                    setContextRetryNonce((n) => n + 1);
                  }}
                  onUseOfflineCache={() => setLoading(false)}
                />
                <SkeletonTable rows={4} />
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                    {isLocked ? <ShieldCheck className="text-emerald-500" size={16} /> : <Search className="text-slate-400" size={16} />}
                    Ciblage du Dossier {terminology.student}
                  </h3>
                  {isLocked && (
                    <button 
                      onClick={resetAllFields} 
                      className="text-xs font-bold text-slate-500 hover:text-rose-600 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <RotateCcw size={12} /> Changer d'{terminology.student.toLowerCase()}
                    </button>
                  )}
                </div>

                {!selectedStudent ? (
              <div className="relative">
                <input 
                  type="text" 
                  placeholder={`Rechercher un ${terminology.student.toLowerCase()} par nom ou matricule...`} 
                  className="w-full px-4 py-2.5 sm:py-3 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-sm outline-none focus:bg-white focus:border-blue-600 focus:ring-4 focus:ring-blue-500/10 transition-all placeholder:text-slate-400 font-medium" 
                  value={studentSearch} 
                  onChange={(e) => setStudentSearch(e.target.value)} 
                />
                {studentSearch.length >= 2 && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[280px] overflow-y-auto animate-in fade-in slide-in-from-top-2 custom-scrollbar">
                    {isSearching ? (
                      <div className="p-6 text-center">
                        <RefreshCcw className="animate-spin text-blue-500 mx-auto mb-2" size={20} />
                        <p className="text-xs text-slate-500">Recherche en cours...</p>
                      </div>
                    ) : searchResults.length > 0 ? (
                      searchResults.map(s => (
                        <button key={s.id} onClick={() => handleSelect(s)} className="w-full flex justify-between items-center px-4 py-3 hover:bg-blue-50/70 border-b border-slate-100 last:border-0 group transition-colors cursor-pointer text-left">
                          <div>
                            <p className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors text-xs sm:text-sm">{s.fullName}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                              <span>{s.class?.name || s.class_name || 'Aucune classe'}</span>
                              <span className="font-mono text-[9.5px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">Matricule: {s.reference_number || s.id?.substring(0, 8) || ''}</span>
                            </p>
                          </div>
                          <ArrowRight size={14} className="text-slate-300 group-hover:text-blue-600 transition-colors" />
                        </button>
                      ))
                    ) : (
                      <div className="px-4 py-6 text-center space-y-1">
                        <p className="text-xs text-slate-500 italic">Aucun {terminology.student.toLowerCase()} trouvé pour "{studentSearch}"</p>
                        <p className="text-[10px] text-slate-400">Vérifiez l'orthographe ou essayez une partie du nom</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl p-3.5 sm:p-4 text-slate-900 shadow-2xs relative overflow-hidden bg-slate-50/70 border border-slate-200/90 animate-in fade-in duration-200">
                <div className="relative z-10 flex items-center gap-3.5">
                    <div className="w-12 h-12 bg-gradient-to-br from-blue-600 to-indigo-700 text-white rounded-xl flex items-center justify-center font-black text-xl shadow-xs ring-2 ring-blue-100 shrink-0">
                      {(selectedStudent.last_name || '?').charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-base sm:text-lg font-black text-slate-900 leading-snug break-words">{selectedStudent.fullName || ''}</h4>
                        <span className="px-1.5 py-0.2 bg-emerald-100/80 text-emerald-800 text-[9.5px] font-black rounded uppercase tracking-wider flex items-center gap-1 border border-emerald-200 shrink-0">
                          <CheckCircle2 size={10} /> Identifié
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-slate-700 bg-white px-1.5 py-0.2 rounded border border-slate-200 text-[11px]">ID: {selectedStudent.id.substring(0,8)}</span>
                        <span>•</span>
                        <span className="font-bold text-slate-800 bg-white px-1.5 py-0.2 rounded border border-slate-200 text-[11px]">{selectedStudent.classe}</span>
                      </p>
                      <div className="flex gap-1.5 mt-2 flex-wrap">
                        {campuses && campuses.length > 1 && selectedStudent.campus_name && (
                          <span className="px-2 py-0.5 bg-indigo-50 border border-indigo-100 text-indigo-700 text-[9.5px] font-bold rounded">📍 Annexe: {selectedStudent.campus_name}</span>
                        )}
                        {selectedStudent.level && selectedStudent.level !== 'N/A' && (
                          <span className="px-2 py-0.5 bg-amber-50 border border-amber-100 text-amber-700 text-[9.5px] font-bold rounded">🎓 Niveau: {selectedStudent.level}</span>
                        )}
                      </div>
                      {selectedStudent.allEnrollments && selectedStudent.allEnrollments.length > 1 && (
                        <div className="mt-2.5 bg-white/90 border border-slate-200/90 rounded-xl px-2.5 py-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 mr-1">
                            {terminology.academicYears} :
                          </span>
                          {selectedStudent.allEnrollments.map((enr: any) => {
                            const yrId = enr.academic_year_id;
                            const isSelected = yrId === targetYearId;
                            const isFutureEnr = enr.academic_year?.status === 'FUTURE';
                            const isActiveEnr = enr.academic_year?.status === 'ACTIVE' || enr.academic_year?.is_active;
                            const auditSession = dossierAuditSessions.find(s => s.academicYearId === yrId);
                            const debtAmt = !isFutureEnr && auditSession ? Number(auditSession.remainingDebt || 0) : 0;

                            return (
                              <button
                                key={yrId}
                                type="button"
                                onClick={() => handleSelectTargetYear(yrId)}
                                className={`max-w-full px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer flex flex-wrap items-center gap-1.5 text-left leading-tight ${
                                  isSelected
                                    ? 'bg-blue-600 text-white border-blue-700 shadow-2xs'
                                    : debtAmt > 0
                                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                                title={`Encaisser sur ${enr.academic_year?.label || 'Session'} (${enr.class?.name || 'Classe'})`}
                              >
                                <span>{enr.academic_year?.label || 'Session'}</span>
                                {enr.class?.name && (
                                  <span className={`text-[9.5px] font-semibold break-words ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                                    • {enr.class.name}
                                  </span>
                                )}
                                {isFutureEnr && (
                                  <span className={`px-1 py-0.2 rounded text-[8.5px] font-black uppercase ${isSelected ? 'bg-blue-500 text-white' : 'bg-amber-100 text-amber-800'}`}>
                                    En prép.
                                  </span>
                                )}
                                {isActiveEnr && (
                                  <span className={`px-1 py-0.2 rounded text-[8.5px] font-black uppercase ${isSelected ? 'bg-blue-500 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                                    Active
                                  </span>
                                )}
                                {debtAmt > 0 && (
                                  <span className={`px-1.5 py-0.2 rounded font-mono tabular-nums text-[9px] font-black ${isSelected ? 'bg-rose-500 text-white' : 'bg-rose-600 text-white'}`}>
                                    {debtAmt.toLocaleString()} G dû
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {selectedStudent.isNotEnrolledInTargetYear && (() => {
                        const preferredOther =
                          selectedStudent.otherEnrollments?.find((e: any) => e.academic_year?.status === 'ACTIVE' || e.academic_year?.is_active) ||
                          selectedStudent.otherEnrollments?.find((e: any) => e.academic_year?.status !== 'FUTURE') ||
                          selectedStudent.otherEnrollments?.[0];

                        return (
                          <div className="mt-2.5 bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2.5 rounded-xl flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shadow-2xs">
                            <div className="flex items-start gap-2 min-w-0">
                              <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                              <div className="flex flex-col min-w-0">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 leading-snug">
                                  {preferredOther ? `${terminology.enrollment} détectée dans une autre période` : `Régularisation · ${terminology.enrollment}`}
                                </span>
                                <span className="text-[11px] text-amber-800 mt-0.5 leading-snug break-words">
                                  {preferredOther ? (
                                    <>{withFrenchDemonstrative(terminology.student, true)} est formellement inscrit(e) pour <strong className="text-amber-950 font-bold">{preferredOther.academic_year?.label || terminology.academicYear}</strong>.</>
                                  ) : (
                                    <>{withFrenchDemonstrative(terminology.student, true)} n'a pas encore d'{terminology.enrollment.toLowerCase()} validée pour cette période. L'encaissement reste ouvert pour régulariser ses frais.</>
                                  )}
                                </span>
                              </div>
                            </div>
                            {preferredOther && (
                              <button
                                type="button"
                                onClick={() => handleSelectTargetYear(preferredOther.academic_year_id)}
                                className="w-full sm:w-auto px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg transition-all shadow-2xs shrink-0 cursor-pointer flex items-center justify-center gap-1.5 text-center leading-tight"
                              >
                                <Sparkles size={12} className="shrink-0" />
                                <span className="break-words">Basculer sur {preferredOther.academic_year?.label}</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="mt-2.5 pt-2.5 border-t border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <SolvencyMemoBanner
                          visible={solvencyMemoVisibility.showCompactMemo}
                          variant="compact"
                          globalDebt={globalDebt}
                          currentSessionDebt={currentSessionNonFutureDebt}
                          sessionLabel={currentSessionAudit?.academicYearLabel || targetAcademicYearObj?.label || terminology.academicYear}
                          studentTerm={terminology.student}
                          academicYearTerm={terminology.academicYear}
                          enrollmentTerm={terminology.enrollment}
                          pastArrearsSessionLabels={dossierAuditSessions
                            .filter(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0)
                            .map(s => s.academicYearLabel)}
                          onOpenDossierAudit={() => setIsDossierModalOpen(true)}
                        />
                        <button
                          type="button"
                          onClick={() => setIsDossierModalOpen(true)}
                          className="w-full sm:w-auto px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-blue-200 sm:ml-auto text-center leading-tight"
                        >
                          <FileText size={12} className="shrink-0" />
                          <span>Réviser tout son dossier en profondeur</span>
                        </button>
                      </div>
                    </div>
                </div>
              </div>
            )}
            </>
          )}
        </div>

          {selectedStudent && !selectedStudent.hasPlan && (
            <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl animate-in fade-in mb-6 flex items-start gap-3">
              <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={18} />
              <div>
                <p className="text-amber-900 text-xs font-bold uppercase tracking-wider">Plan tarifaire introuvable</p>
                <p className="text-amber-800 text-xs mt-1">Aucun plan tarifaire n'a été configuré pour la {terminology.class.toLowerCase()} de {withFrenchDemonstrative(terminology.student)} ({selectedStudent.classe}) sur la période sélectionnée. Veuillez configurer les tarifs dans l'administration.</p>
              </div>
            </div>
          )}

          {selectedStudent && (() => {
            const isAdHoc = feeType.startsWith('ADHOC_');
            const adHocCampaignId = isAdHoc ? feeType.replace('ADHOC_', '') : null;
            const adHocCampaign = isAdHoc ? selectedStudent.adHocCampaigns?.find((c: any) => c.id === adHocCampaignId) : null;
            
            const gross = isAdHoc ? (adHocCampaign?.amount || 0) : feeType === 'INSCRIPTION' ? selectedStudent.inscriptionGross : feeType === 'DIVERS' ? selectedStudent.miscGross : selectedStudent.scolariteGross;
            const net = isAdHoc ? (adHocCampaign?.amount || 0) : feeType === 'INSCRIPTION' ? selectedStudent.inscriptionDue : feeType === 'DIVERS' ? selectedStudent.miscDue : selectedStudent.scolariteDue;
            const feeDiscount = (gross || 0) - (net || 0);

            return (
            <div className="flex flex-col gap-2.5 sm:gap-3 animate-in fade-in duration-300">
              {/* Échéancier Section Compacte */}
              {feeType === 'SCOLARITE' && paymentLogic?.structure && paymentLogic.structure.length > 0 && (
                <div className="bg-indigo-50/40 border border-indigo-100 rounded-2xl p-3 sm:p-4 mb-0.5">
                  <div className="flex items-center gap-1.5 mb-2.5">
                    <TrendingUp size={14} className="text-indigo-600" />
                    <h5 className="text-[10px] font-black uppercase tracking-wider text-indigo-950">Échéancier Réglementaire ({terminology.tuition})</h5>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(() => {
                      let acc = 0;
                      const totalPaid = selectedStudent.scolaritePaid;
                      return paymentLogic.structure.map((step: any, i: number) => {
                        acc += step.amount;
                        const isPaid = (totalPaid + 5) >= acc;
                        const isNext = !isPaid && (totalPaid + 5) >= (acc - step.amount);
                        
                        return (
                          <div key={i} className={`p-2.5 rounded-xl border flex flex-col justify-between transition-all ${isPaid ? 'bg-emerald-100/50 border-emerald-200 opacity-70' : isNext ? 'bg-white border-indigo-400 shadow-2xs ring-2 ring-indigo-500/10' : 'bg-white border-slate-200'}`}>
                            <div className="flex justify-between items-start">
                              <span className={`text-[8.5px] font-black uppercase tracking-tight ${isPaid ? 'text-emerald-700' : isNext ? 'text-indigo-600' : 'text-slate-400'}`}>
                                {step.label}
                              </span>
                              {isPaid && <CheckCircle2 size={11} className="text-emerald-600" />}
                              {isNext && <Sparkles size={11} className="text-indigo-500 animate-pulse" />}
                            </div>
                            <div className="mt-1.5">
                              <p className={`text-xs font-black font-mono ${isPaid ? 'text-emerald-800' : 'text-slate-900'}`}>{step.amount.toLocaleString()} G</p>
                              {step.due_date && <p className="text-[7.5px] font-bold text-slate-400 mt-0.5 italic">Avant le {new Date(step.due_date).toLocaleDateString()}</p>}
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200 relative overflow-hidden flex flex-col justify-between min-h-[140px]">
                   {feeDiscount > 0 && (
                   <div className="absolute top-0 right-0 bg-amber-100 text-amber-900 border-b border-l border-amber-200 px-2.5 py-0.5 rounded-bl-lg text-[9px] font-bold">
                     {selectedStudent.discount_label || 'Réévaluation'} : -{feeDiscount.toLocaleString()} G
                   </div>
                 )}
                 <div>
                   <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                     {feeType === 'CREDIT_PORTEFEUILLE'
                       ? 'Solde Actuel du Portefeuille'
                       : (isAdHoc && adHocCampaign
                         ? `Balance Campagne : ${adHocCampaign.name}`
                         : feeType === 'INSCRIPTION'
                           ? 'Balance Inscription'
                           : feeType === 'DIVERS'
                             ? 'Balance Frais Divers'
                             : `Balance ${terminology.tuition}`)}
                   </p>
                   <h5 className="text-2xl sm:text-3xl font-black text-slate-900 font-mono tracking-tight mt-1">
                     {feeType === 'CREDIT_PORTEFEUILLE'
                       ? `${(currency === 'USD' ? selectedStudent?.wallet_balance_usd : selectedStudent?.wallet_balance_htg)?.toLocaleString() ?? '0'} ${currency}`
                       : paymentLogic?.isUSDPlan
                         ? `$${(paymentLogic?.resteUSD ?? 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD`
                         : `${paymentLogic?.resteTotal?.toLocaleString() ?? '0'} HTG`}
                   </h5>
                   {paymentLogic?.isUSDPlan && feeType !== 'CREDIT_PORTEFEUILLE' && (
                     <p className="text-[11px] font-mono font-bold text-slate-500 mt-0.5 tabular-nums">
                       ≈ {Math.round(paymentLogic?.resteTotal ?? 0).toLocaleString('fr-FR')} HTG
                       <span className="text-[10px] font-semibold text-slate-400 ml-1.5">
                         (1 USD = {currentExchangeRate.toLocaleString('fr-FR')} HTG)
                       </span>
                     </p>
                   )}
                   
                   {/* Détail de la remise spécifique au type de frais */}
                   {feeDiscount > 0 && (
                     <p className="text-[10px] font-bold text-amber-600 mt-1 flex items-center gap-1">
                       <Sparkles size={10} /> Réévaluation : -{feeDiscount.toLocaleString()} G
                     </p>
                   )}
                 </div>
                 
                 {feeType === 'SCOLARITE' && selectedStudent && (
                   <div className="mt-3 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                     <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider leading-snug break-words">
                       Bilan {terminology.academicYear} :
                     </span>
                     <span className={`text-xs font-black font-mono tabular-nums shrink-0 ${selectedStudent.totalRemaining > 0 ? 'text-blue-700' : 'text-emerald-600'}`}>
                       {selectedStudent.totalRemaining.toLocaleString()} HTG
                     </span>
                   </div>
                 )}

                 {globalDebt > 0 && selectedStudent && feeType !== 'CREDIT_PORTEFEUILLE' && (
                   <div className="mt-2 pt-1.5 border-t border-rose-100 flex flex-wrap items-center justify-between gap-2 bg-rose-50/60 -mx-4 sm:-mx-5 px-4 sm:px-5 py-1.5">
                     <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider leading-snug break-words">
                       Total + Arriérés :
                     </span>
                     <span className="text-xs font-black font-mono tabular-nums text-rose-700 shrink-0">
                       {(selectedStudent.totalRemaining + globalDebt).toLocaleString()} HTG
                     </span>
                   </div>
                 )}

                 {selectedStudent && isWalletPaymentActive(schoolDetails || school) && (
                   <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs gap-2">
                     <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1 shrink-0">
                       <Wallet size={12} className="text-emerald-600" /> Portefeuille :
                     </span>
                     <div className="flex items-center gap-2 font-mono tabular-nums font-bold text-[11px] text-slate-700">
                       <span className="bg-slate-100 px-1.5 py-0.5 rounded">{(selectedStudent.wallet_balance_htg || 0).toLocaleString()} G</span>
                       <span className="bg-slate-100 px-1.5 py-0.5 rounded">{(selectedStudent.wallet_balance_usd || 0).toLocaleString()} $</span>
                     </div>
                   </div>
                 )}
              </div>
              <button 
                type="button" 
                onClick={() => setMontantReel(paymentLogic?.suggestion?.toString() || '')} 
                className="bg-gradient-to-br from-emerald-50/90 to-teal-50/40 p-4 sm:p-5 rounded-2xl shadow-xs border border-emerald-200 text-left group hover:border-emerald-400 hover:bg-emerald-100/50 transition-all cursor-pointer flex flex-col justify-between min-h-[140px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-black uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                    Versement Suggéré <Zap size={13} className="text-emerald-600" />
                  </p>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-200/70 group-hover:bg-emerald-300/80 px-2.5 py-0.5 rounded-lg transition-colors whitespace-nowrap">
                    Appliquer
                  </span>
                </div>
                <div className="my-auto py-3">
                  <h5 className="text-2xl sm:text-3xl font-black text-emerald-950 font-mono tabular-nums tracking-tight">
                    {paymentLogic?.suggestion?.toLocaleString(undefined, { maximumFractionDigits: 2 }) ?? '0'} 
                    <span className="text-xs font-bold text-emerald-700 ml-1.5">{currency}</span>
                  </h5>
                  <p className="text-[11px] font-medium text-emerald-800/80 mt-1">
                    {paymentLogic?.suggestion > 0
                      ? `Montant recommandé pour ${targetAcademicYearObj?.label || terminology.academicYear}`
                      : `Aucun versement requis pour cette sélection`}
                  </p>
                </div>
                <div className="pt-2 border-t border-emerald-200/70 flex items-center justify-between text-[10.5px] font-bold text-emerald-800">
                  <span>Pré-remplir le montant</span>
                  <ArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            </div>
            </div>
            );
          })()}
          
          {/* Module de Règle de Conformité Financière : Frais d'inscription */}
          {isInscriptionForced && (
            <div className="bg-rose-50/90 border border-rose-200/90 p-4 rounded-2xl shadow-xs animate-in fade-in slide-in-from-top-2 mb-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 border border-rose-200">
                    <Lock size={16} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider">
                        Priorité
                      </span>
                      <span className="text-xs font-bold text-rose-950">
                        {selectedStudent.isReenrollment ? 'Frais de réinscription non soldés' : 'Frais d’inscription non soldés'}
                      </span>
                      <span className="text-xs font-mono font-black text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-200">
                        {(() => {
                          const isUSDMode = currency === 'USD' || (selectedStudent.inscriptionUSD > 0 && (selectedStudent.inscriptionNativeHTG || 0) === 0);
                          const remUSD = selectedStudent.inscriptionRemainingUSD !== undefined
                            ? selectedStudent.inscriptionRemainingUSD
                            : (selectedStudent.inscriptionUSD ? Math.max(0, selectedStudent.inscriptionUSD - (selectedStudent.inscriptionPaidUSD || 0)) : 0);
                          const remHTG = (selectedStudent.inscriptionUSD > 0 && (selectedStudent.inscriptionNativeHTG || 0) === 0 && remUSD > 0)
                            ? Math.round(remUSD * (currentExchangeRate || 1))
                            : Math.max(0, (selectedStudent.inscriptionDue || 0) - (selectedStudent.inscriptionPaid || 0));

                          if (isUSDMode && remUSD > 0) {
                            return `Reste : $${remUSD.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD (${remHTG.toLocaleString('fr-FR')} HTG)`;
                          }
                          return `Reste : ${remHTG.toLocaleString('fr-FR')} HTG${remUSD > 0 ? ` (≈ $${remUSD.toLocaleString('fr-FR')} USD)` : ''}`;
                        })()}
                      </span>
                    </div>
                    <p className="text-xs text-rose-900/80 mt-1">
                      {selectedStudent.isReenrollment 
                        ? "Le solde de réinscription doit être intégralement réglé avant toute imputation sur la scolarité."
                        : "Le solde d'inscription doit être intégralement réglé avant toute imputation sur la scolarité."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleFeeTypeChange('INSCRIPTION')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-900 hover:text-white bg-white hover:bg-rose-600 border border-rose-300 px-3 py-1.5 rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer ml-auto"
                >
                  <span>Régulariser</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          )}

          {/* Module de Règle de Conformité Financière : Frais divers obligatoires */}
          {isMiscForced && (
            <div className="bg-amber-50/90 border border-amber-200/90 p-4 rounded-2xl shadow-xs animate-in fade-in slide-in-from-top-2 mb-6">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 border border-amber-200">
                    <Lock size={16} className="stroke-[2.5]" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[9px] font-black uppercase tracking-wider">
                        Priorité
                      </span>
                      <span className="text-xs font-bold text-amber-950">
                        Frais divers obligatoires non soldés
                      </span>
                      <span className="text-xs font-mono font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                        {(() => {
                          const isUSDMode = currency === 'USD' || (selectedStudent.miscUSD > 0 && (selectedStudent.miscNativeHTG || 0) === 0);
                          const remUSD = selectedStudent.miscRemainingUSD !== undefined
                            ? selectedStudent.miscRemainingUSD
                            : (selectedStudent.miscUSD ? Math.max(0, selectedStudent.miscUSD - (selectedStudent.miscPaidUSD || 0)) : 0);
                          const remHTG = (selectedStudent.miscUSD > 0 && (selectedStudent.miscNativeHTG || 0) === 0 && remUSD > 0)
                            ? Math.round(remUSD * (currentExchangeRate || 1))
                            : (selectedStudent.miscRemainingHTGEquiv !== undefined
                              ? selectedStudent.miscRemainingHTGEquiv
                              : Math.max(0, (selectedStudent.miscDue || 0) - (selectedStudent.miscPaid || 0)));

                          if (isUSDMode && remUSD > 0) {
                            return `Reste : $${remUSD.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} USD (${remHTG.toLocaleString('fr-FR')} HTG)`;
                          }
                          return `Reste : ${remHTG.toLocaleString('fr-FR')} HTG${remUSD > 0 ? ` (≈ $${remUSD.toLocaleString('fr-FR')} USD)` : ''}`;
                        })()}
                      </span>
                    </div>
                    <p className="text-xs text-amber-900/80 mt-1">
                      Le règlement des frais divers est requis avant tout encaissement sur la scolarité générale.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleFeeTypeChange('DIVERS')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 hover:text-white bg-white hover:bg-amber-600 border border-amber-300 px-3 py-1.5 rounded-xl transition-all shadow-2xs active:scale-95 cursor-pointer ml-auto"
                >
                  <span>Régulariser</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Volet Latéral Formulaire d'Encaissement */}
        <div className="lg:col-span-5 min-w-0">
          <form onSubmit={handleValidation} className="w-full min-w-0 bg-white rounded-2xl shadow-xs border border-slate-200/90 p-3.5 sm:p-4.5 h-full flex flex-col justify-between gap-3 sm:gap-3.5 relative">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 rounded-t-2xl" />
            <div className="space-y-3 sm:space-y-3.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl border border-blue-100 shadow-2xs shrink-0">
                  <Calculator size={18} className="stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">Caisse & Règlement</h3>
                  <p className="text-[10.5px] text-slate-500">Enregistrement et ventilation des recettes</p>
                </div>
              </div>
              
              <div className="space-y-2.5 sm:space-y-3">
                <div className="space-y-1 min-w-0 relative z-30">
                  <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">{terminology.academicYear}</label>
                  <AcademicSessionPill
                    academicYears={academicYears}
                    selectedYearId={targetYearId}
                    onSelectYear={handleSelectTargetYear}
                    variant="field"
                    size="md"
                    colorScheme="blue"
                    className="w-full"
                  />
                </div>

                <div className="space-y-1 min-w-0 relative z-25">
                  <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">Nature des frais</label>
                  <SelectPill
                    options={feeTypeOptions}
                    value={feeType}
                    onChange={(val) => handleFeeTypeChange(val as any)}
                    disabled={isFeeTypeLocked}
                    icon={Tags}
                    variant="field"
                    size="md"
                    colorScheme="blue"
                    placeholder="Sélectionner la nature des frais..."
                    className="w-full"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 relative z-20">
                  <div className="space-y-1 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 leading-tight block" title="Mode de règlement">
                      Mode de règlement
                    </label>
                    <SelectPill
                      options={paymentMethodOptions}
                      value={paymentMethod}
                      onChange={(val) => handlePaymentMethodChange(val)}
                      icon={CreditCard}
                      variant="field"
                      size="md"
                      colorScheme="blue"
                      placeholder="Mode de paiement..."
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 leading-tight block" title="Devise d'encaissement">
                      Devise d'encaissement
                    </label>
                    <SelectPill
                      options={currencyOptions}
                      value={currency}
                      onChange={(val) => {
                        setCurrency(val as any);
                        if (montantReel) setMontantReel('');
                      }}
                      disabled={currencyOptions.length <= 1 || paymentMethod === 'MonCash'}
                      icon={Banknote}
                      variant="field"
                      size="md"
                      colorScheme="blue"
                      className="w-full"
                    />
                  </div>
                </div>

                {/* CHAMP OFFICIEL : SOLDE ACTUEL DU PORTEFEUILLE DE L'ÉLÈVE */}
                {isWalletPaymentActive(schoolDetails || school) && (
                <div className="space-y-1 min-w-0 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5" title={`Solde actuel du portefeuille ${terminology.student.toLowerCase()}`}>
                      <Wallet size={13} className="text-indigo-600" />
                      <span>Solde actuel du portefeuille {terminology.student.toLowerCase()}</span>
                    </label>
                    {selectedStudent && (paymentMethod !== 'Portefeuille') && ((currency === 'USD' ? selectedStudent.wallet_balance_usd : selectedStudent.wallet_balance_htg) || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePaymentMethodChange('Portefeuille')}
                        className="text-[9.5px] font-bold text-indigo-700 hover:text-indigo-900 transition-colors uppercase tracking-wider bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-md cursor-pointer flex items-center gap-1 active:scale-95 shadow-2xs"
                        title="Basculer le mode de règlement sur Portefeuille"
                      >
                        <span>Payer par Portefeuille</span>
                        <ArrowRight size={10} />
                      </button>
                    )}
                  </div>

                  <div className={`p-2.5 sm:p-3 rounded-xl border transition-all flex items-center justify-between gap-2 sm:gap-3 ${
                    !selectedStudent 
                      ? 'bg-slate-50/60 border-slate-200 text-slate-400'
                      : (currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0)) > 0
                      ? 'bg-gradient-to-r from-emerald-50/80 via-teal-50/40 to-slate-50 border-emerald-200/90 text-slate-900 shadow-2xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        !selectedStudent
                          ? 'bg-slate-100 text-slate-400 border-slate-200'
                          : (currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0)) > 0
                          ? 'bg-emerald-100 text-emerald-700 border-emerald-300'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        <Wallet size={16} />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-500 block tracking-tight leading-snug break-words">
                          {selectedStudent ? `Avoir disponible • ${selectedStudent.fullName}` : `Fonds en compte ${terminology.student.toLowerCase()}`}
                        </span>
                        <span className="text-xs font-semibold text-slate-700 block leading-snug break-words">
                          {selectedStudent 
                            ? ((currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0)) > 0 
                                ? (paymentMethod === 'Portefeuille' ? 'Mode Portefeuille sélectionné pour débit' : 'Solde créditeur disponible pour règlement') 
                                : 'Aucun fond en réserve (Solde 0.00)')
                            : 'Sélectionner un élève pour visualiser son solde'}
                        </span>
                      </div>
                    </div>

                    {/* Badges de soldes chiffrés */}
                    <div className="flex items-center gap-1.5 font-mono shrink-0">
                      <div className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg text-xs font-black border flex items-center gap-1 ${
                        (selectedStudent?.wallet_balance_htg || 0) > 0
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        <span>{(selectedStudent?.wallet_balance_htg || 0).toLocaleString()}</span>
                        <span className="text-[10px] font-bold opacity-90">HTG</span>
                      </div>
                      <div className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg text-xs font-black border flex items-center gap-1 ${
                        (selectedStudent?.wallet_balance_usd || 0) > 0
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        <span className="text-[10px] font-bold opacity-90">$</span>
                        <span>{(selectedStudent?.wallet_balance_usd || 0).toLocaleString()}</span>
                        <span className="text-[10px] font-bold opacity-90">USD</span>
                      </div>
                    </div>
                  </div>
                </div>
                )}

                {/* Information claire pour les paiements mobiles */}
                {(paymentMethod === 'MonCash' || paymentMethod === 'Natcash') && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200/90 rounded-xl text-xs flex items-center justify-between gap-2 animate-in fade-in duration-200">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-7 h-7 rounded-lg ${paymentMethod === 'Natcash' ? 'bg-blue-600' : 'bg-red-600'} text-white font-black text-[11px] flex items-center justify-center shrink-0 shadow-2xs`}>
                        {paymentMethod === 'Natcash' ? 'NC' : 'MC'}
                      </div>
                      <div className="min-w-0">
                        <span className="font-bold text-slate-800 text-xs block truncate">
                          Règlement {paymentMethod === 'Natcash' ? 'NatCash' : 'Digicel MonCash'}
                        </span>
                        <span className="text-[10.5px] text-slate-500 block truncate">
                          Enregistrement au guichet • Contrôle référence SMS parent
                        </span>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      Preuve Comptable
                    </span>
                  </div>
                )}

                {/* BLOC INTELLIGENT & INTERACTIF : PORTEFEUILLE / AVOIR ÉLÈVE AU GUICHET */}
                {paymentMethod === 'Portefeuille' && (
                  <div className="p-3.5 sm:p-4 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl border border-indigo-500/30 shadow-md space-y-3 animate-in fade-in zoom-in-95 duration-200">
                    {/* Ligne 1 : En-tête Portefeuille & Solde Actuel */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center border border-indigo-400/30 shrink-0">
                          <Wallet size={16} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-indigo-300 font-bold block">
                            Solde Portefeuille / Avoir
                          </span>
                          <span className="text-xs font-bold text-slate-100 truncate block">
                            {selectedStudent ? selectedStudent.fullName : 'Aucun élève sélectionné'}
                          </span>
                        </div>
                      </div>

                      {/* Solde en gros badge */}
                      {selectedStudent && (() => {
                        const bal = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
                        return (
                          <div className="text-right shrink-0">
                            <span className="text-[9.5px] uppercase tracking-wider text-slate-400 font-semibold block">
                              Disponible
                            </span>
                            <span className={`font-mono font-black text-sm sm:text-base ${bal > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {bal.toLocaleString()} <span className="text-xs font-bold text-slate-300">{currency}</span>
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Rappel multi-devises si l'élève est identifié */}
                    {selectedStudent && (
                      <div className="flex items-center justify-between pt-2 border-t border-indigo-900/50 text-[10.5px]">
                        <span className="text-slate-400">Comptes devises :</span>
                        <div className="flex items-center gap-1.5 font-mono font-bold">
                          <span className={`px-2 py-0.5 rounded text-[10.5px] border ${currency === 'HTG' ? 'bg-indigo-600/50 text-indigo-100 border-indigo-400/60 font-black' : 'bg-slate-800 text-slate-300 border-slate-700/60'}`}>
                            {(selectedStudent.wallet_balance_htg || 0).toLocaleString()} G
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10.5px] border ${currency === 'USD' ? 'bg-indigo-600/50 text-indigo-100 border-indigo-400/60 font-black' : 'bg-slate-800 text-slate-300 border-slate-700/60'}`}>
                            ${(selectedStudent.wallet_balance_usd || 0).toLocaleString()} USD
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Évaluation Dynamique Temps Réel par rapport au montant à percevoir */}
                    {selectedStudent && (() => {
                      const bal = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
                      const entered = parseFloat(montantReel || '0');

                      if (bal <= 0) {
                        return (
                          <div className="bg-rose-500/20 border border-rose-500/40 rounded-xl p-2.5 text-xs text-rose-200 flex items-start gap-2">
                            <AlertCircle size={15} className="text-rose-400 shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <span className="font-bold text-rose-300 block">Solde à 0.00 {currency}</span>
                              <p className="text-[11px] text-rose-200/90 mt-0.5 leading-snug">
                                L'élève ne dispose d'aucun fonds dans son portefeuille. Les renflouements s'effectuent exclusivement en ligne par l'élève ou le parent via MonCash ou Natcash depuis leur Espace Personnel. Veuillez sélectionner <strong>Cash / Espèces</strong> ou <strong>Dépôt Bancaire</strong> pour encaisser ce versement au guichet.
                              </p>
                            </div>
                          </div>
                        );
                      }

                      if (entered > bal) {
                        const diff = entered - bal;
                        return (
                          <div className="bg-amber-500/20 border border-amber-500/40 rounded-xl p-2.5 text-xs text-amber-200 space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-amber-300 block">Solde portefeuille insuffisant</span>
                                <p className="text-[11px] text-amber-200/90 mt-0.5 leading-snug">
                                  Disponible : <strong className="text-white">{bal.toLocaleString()} {currency}</strong> • Montant demandé : <strong className="text-white">{entered.toLocaleString()} {currency}</strong>. Il manque <strong className="text-rose-300 font-mono">{diff.toLocaleString()} {currency}</strong>.
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-amber-500/30 flex-wrap">
                              <span className="text-[10px] text-amber-300 font-medium">Paiement mixte possible :</span>
                              <button
                                type="button"
                                onClick={() => setMontantReel(bal.toString())}
                                className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-lg text-[10.5px] transition-all cursor-pointer shadow-xs active:scale-95 flex items-center gap-1"
                              >
                                <Sparkles size={11} /> Plafonner au max ({bal.toLocaleString()} {currency})
                              </button>
                            </div>
                            <p className="text-[10px] text-amber-200/70 italic">
                              Réglez {bal.toLocaleString()} {currency} par portefeuille, puis saisissez les {diff.toLocaleString()} {currency} restants en Espèces.
                            </p>
                          </div>
                        );
                      }

                      if (entered > 0 && entered <= bal) {
                        const remaining = bal - entered;
                        return (
                          <div className="bg-emerald-500/20 border border-emerald-500/40 rounded-xl p-2.5 text-xs text-emerald-200 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                              <div className="min-w-0">
                                <span className="font-bold text-emerald-300 block text-xs">✓ Solde suffisant • Débit prêt</span>
                                <span className="text-[10.5px] text-emerald-200/90 block truncate">
                                  Nouveau solde après encaissement : <strong className="font-mono text-white">{remaining.toLocaleString()} {currency}</strong>
                                </span>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-600/40 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold shrink-0">
                              - {entered.toLocaleString()} {currency}
                            </span>
                          </div>
                        );
                      }

                      // Saisi vide ou 0
                      return (
                        <div className="bg-slate-800/70 border border-slate-700/70 rounded-xl p-2.5 text-xs text-slate-300 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-300">
                            Déduction automatique sur l'avoir élève ({bal.toLocaleString()} {currency} disponibles).
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const target = Math.min(bal, paymentLogic?.suggestion || bal);
                              if (target > 0) setMontantReel(target.toString());
                            }}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-lg text-[10.5px] transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
                          >
                            Utiliser le solde
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Information de compte pour la méthode active */}
                {currentMethodConfig?.account_info && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-700 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-600 font-medium">
                      {paymentMethod === 'MonCash' ? 'N° Marchand / Compte :' : 'Compte / Destinataire :'}
                    </span>
                    <span className="font-mono bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-950 font-black text-xs">
                      {currentMethodConfig.account_info}
                    </span>
                  </div>
                )}
                {currentMethodConfig?.instructions && paymentMethod !== 'MonCash' && paymentMethod !== 'Natcash' && paymentMethod !== 'Portefeuille' && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-600 leading-relaxed">
                    {currentMethodConfig.instructions}
                  </div>
                )}
                
                {!isSuperior && (feeType === 'CREDIT_PORTEFEUILLE' || paymentMethod === 'Portefeuille' || paymentMethod === 'Chèque') && (
                  <div className="p-3 sm:p-3.5 bg-amber-50/70 border border-amber-200/70 rounded-xl sm:rounded-2xl flex items-start gap-2.5 animate-in fade-in slide-in-from-top-2 duration-300">
                    <ShieldAlert className="text-amber-600 mt-0.5 shrink-0 animate-pulse" size={16} />
                    <div>
                      <h6 className="text-[11px] font-bold text-amber-800 uppercase tracking-tight">Approbation d'un supérieur requise</h6>
                      <p className="text-[10.5px] text-amber-700 mt-0.5 leading-relaxed font-medium">
                        Cette transaction ({feeType === 'CREDIT_PORTEFEUILLE' ? 'Alimentation Portefeuille' : paymentMethod === 'Portefeuille' ? 'Paiement par Portefeuille' : 'Paiement par Chèque'}) nécessite une double-validation par un supérieur lors de l'enregistrement.
                      </p>
                    </div>
                  </div>
                )}
                
                {/* Additional fields for methods requiring bank or reference */}
                {Boolean(currentMethodConfig?.requires_reference || currentMethodConfig?.requires_bank || paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire' || paymentMethod === 'MonCash' || paymentMethod === 'Natcash') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 relative z-15 animate-in fade-in zoom-in-95 duration-200">
                    {Boolean(currentMethodConfig?.requires_bank || paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') && (
                      <div className="space-y-1 min-w-0">
                        <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 truncate block" title="Banque d'encaissement">
                          Banque d'encaissement
                        </label>
                        <SelectPill
                          options={bankOptions}
                          value={bankName}
                          onChange={(val) => {
                            setBankName(val);
                            if (referenceNumber) verifyReference(referenceNumber, val);
                          }}
                          icon={Building2}
                          variant="field"
                          size="md"
                          colorScheme="blue"
                          placeholder={bankOptions.length > 0 ? "Sélectionner une banque..." : "Aucune banque configurée"}
                          searchable={bankOptions.length > 4}
                          className="w-full"
                        />
                      </div>
                    )}

                    {Boolean(currentMethodConfig?.requires_reference || paymentMethod === 'MonCash' || paymentMethod === 'Natcash' || paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire') && (
                      <div className={`space-y-1 min-w-0 ${(paymentMethod === 'MonCash' || paymentMethod === 'Natcash' || paymentMethod === 'Dépôt Bancaire') ? 'sm:col-span-2' : ''}`}>
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 truncate block" title={paymentMethod === 'MonCash' ? 'ID Transaction MonCash' : paymentMethod === 'Natcash' ? 'ID Transaction NatCash' : paymentMethod === 'Chèque' ? 'Numéro du chèque' : 'Numéro du bordereau / transaction / référence'}>
                            {paymentMethod === 'MonCash' ? 'ID Transaction / Référence MonCash' : paymentMethod === 'Natcash' ? 'ID Transaction / Référence NatCash' : paymentMethod === 'Chèque' ? 'N° Chèque' : 'N° Bordereau / Réf.'}
                          </label>
                          <span className="text-[10px] text-slate-500 font-bold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                            {paymentMethod === 'MonCash' || paymentMethod === 'Natcash' ? 'Preuve SMS Reçu' : paymentMethod === 'Chèque' ? 'Obligatoire' : 'Bordereau'}
                          </span>
                        </div>
                        <div className="relative">
                          <input 
                            type="text" 
                            required={paymentMethod === 'MonCash' || paymentMethod === 'Natcash' || paymentMethod === 'Chèque' || paymentMethod === 'Dépôt Bancaire'} 
                            className={`w-full px-3.5 py-2.5 sm:py-3 border ${refError ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20' : 'border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-500/10'} bg-slate-50/70 focus:bg-white text-slate-900 rounded-xl text-xs sm:text-sm outline-none transition-all font-mono font-bold tracking-wide`} 
                            placeholder={paymentMethod === 'MonCash' ? 'Ex: 839201948 ou MC-48920...' : paymentMethod === 'Natcash' ? 'Ex: NC-728194...' : paymentMethod === 'Chèque' ? 'Ex: CHQ-00123' : 'Ex: DEP-94829...'}
                            value={referenceNumber} 
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              setReferenceNumber(val);
                              verifyReference(val, bankName);
                            }} 
                          />
                          {isCheckingRef && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" size={15} />}
                        </div>
                        {refError && <p className="text-[10.5px] text-rose-600 font-medium mt-0.5">{refError}</p>}
                        {(paymentMethod === 'MonCash' || paymentMethod === 'Natcash') && (
                          <p className="text-[10.5px] text-slate-500 mt-1 leading-snug">
                            Saisir le numéro de transaction ou la référence reçu par SMS par le parent suite à son règlement {paymentMethod}.
                          </p>
                        )}
                      </div>
                    )}

                    {(paymentMethod === 'Dépôt Bancaire' || currentMethodConfig?.requires_bank) && (
                      <div className="space-y-1 min-w-0 sm:col-span-2">
                        <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                          Date du versement / dépôt
                        </label>
                        <DatePickerPill
                          selectedDate={depositDate}
                          onSelectDate={(newDate) => {
                            const restriction = isRestrictedBankDate(newDate);
                            if (restriction.restricted) {
                              toast.error(`Opération impossible : ${restriction.reason}.`);
                              return;
                            }
                            setDepositDate(newDate);
                          }}
                          maxDate={getLocalTodayString()}
                          variant="field"
                          size="md"
                          colorScheme="blue"
                          showShortcuts={false}
                          showQuickArrows={false}
                          showTodayBadge={true}
                          title="Date du dépôt bancaire"
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {paymentMethod === 'Chèque' && (
                  <div className="bg-amber-50/80 p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-amber-200 flex items-start gap-2.5 animate-in fade-in duration-300">
                    <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={15} />
                    <p className="text-[11px] sm:text-xs text-amber-900 leading-relaxed">
                      <span className="font-bold block mb-0.5">Validation Requise</span>
                      Ce paiement par Chèque sera enregistré avec le statut <span className="font-bold">EN ATTENTE</span>. Un reçu provisoire sera émis.
                    </p>
                  </div>
                )}

                {paymentMethod === 'MonCash' && moncashTransactionData && (
                  <div className="animate-in fade-in duration-300">
                    <MonCashTransactionCard
                      data={moncashTransactionData}
                      onStatusUpdated={(newStatus, updatedRecord) => {
                        setMoncashTransactionData(prev => prev ? {
                          ...prev,
                          serverStatus: newStatus,
                          serverStatusRaw: updatedRecord?.status || newStatus
                        } : null);
                      }}
                    />
                  </div>
                )}


              </div>

              {/* Detected Active Payment Stage Banner */}
              {selectedStudent && feeType === 'SCOLARITE' && paymentLogic?.currentStepLabel && (
                <div className="bg-emerald-50/90 border border-emerald-200/80 rounded-xl sm:rounded-2xl p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 animate-in fade-in duration-300 shadow-2xs relative z-10">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                      <Sparkles size={18} className="animate-pulse" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-800">
                          Étape Détectée :
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9.5px] font-black tracking-wide">
                          {paymentLogic.currentStepLabel}
                        </span>
                        {paymentLogic.totalSteps > 0 && paymentLogic.currentStepIndex > 0 && (
                          <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-100/80 px-1.5 py-0.5 rounded">
                            Tranche {paymentLogic.currentStepIndex}/{paymentLogic.totalSteps}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] sm:text-xs text-emerald-900 font-semibold mt-0.5">
                        Attendu : <strong className="font-extrabold text-emerald-950 font-mono">{paymentLogic.suggestion?.toLocaleString()} {currency}</strong>
                        {paymentLogic.stepDueDate && (
                          <span className="text-emerald-700/80 text-[10px] ml-1.5 italic">
                            • Échéance: {new Date(paymentLogic.stepDueDate).toLocaleDateString()}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {montantReel !== paymentLogic.suggestion?.toString() && paymentLogic.suggestion > 0 && (
                    <button
                      type="button"
                      onClick={() => setMontantReel(paymentLogic.suggestion.toString())}
                      className="w-full sm:w-auto px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition-all active:scale-95 shrink-0 shadow-xs flex items-center justify-center gap-1 cursor-pointer text-center leading-tight"
                    >
                      <Sparkles size={12} className="shrink-0" />
                      <span>Appliquer {paymentLogic.suggestion.toLocaleString()} {currency}</span>
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-1.5 relative z-10 min-w-0">
                <div className="flex flex-wrap justify-between items-center gap-1.5">
                  <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 leading-tight">
                    Montant à percevoir ({currency})
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {paymentMethod === 'Portefeuille' && selectedStudent && (
                      <button
                        type="button"
                        onClick={() => {
                          const bal = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
                          if (bal > 0) setMontantReel(bal.toString());
                        }}
                        className="text-[9.5px] font-bold text-indigo-700 hover:text-indigo-900 transition-colors uppercase tracking-wider bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-md cursor-pointer shrink-0 shadow-2xs active:scale-95"
                        title={`Appliquer le solde du portefeuille ${terminology.student.toLowerCase()}`}
                      >
                        Solde Portefeuille : {(currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0)).toLocaleString()} {currency}
                      </button>
                    )}
                    {paymentLogic?.suggestion > 0 && (
                      <button 
                        type="button" 
                        onClick={() => setMontantReel(paymentLogic.suggestion.toString())}
                        className="text-[9.5px] font-bold text-blue-600 hover:text-blue-800 transition-colors uppercase tracking-wider bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-md cursor-pointer shrink-0"
                      >
                        Suggérer : {paymentLogic.suggestion.toLocaleString()} {currency}
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative group">
                  <input 
                    type="number" 
                    required 
                    className="w-full px-3.5 py-2.5 sm:py-3 border border-slate-200 bg-slate-50/70 focus:bg-white text-slate-900 rounded-xl text-lg sm:text-xl font-black font-mono outline-none transition-all focus:border-blue-600 focus:ring-4 focus:ring-blue-500/10 disabled:opacity-50 disabled:bg-slate-50" 
                    placeholder="0.00" 
                    value={montantReel} 
                    onChange={(e) => setMontantReel(e.target.value)} 
                    disabled={!selectedStudent || isSubmitting} 
                  />
                  {currency === 'USD' ? <DollarSign className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} /> : <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-black text-base">G</div>}
                </div>
                {montantReel && getActiveFeeTypeCurrency() === 'USD' && (
                  <div className="flex justify-between items-center text-[11px] font-bold text-slate-500 mt-0.5 tabular-nums gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold text-slate-400">
                      Taux : 1 USD = {currentExchangeRate.toLocaleString('fr-FR')} HTG
                    </span>
                    {currency === 'USD' ? (
                      <span>Équivalent : {((Math.round(parseFloat(montantReel) * currentExchangeRate * 100)) / 100).toLocaleString('fr-FR')} HTG</span>
                    ) : (
                      <span>Équivalent : {((Math.round((parseFloat(montantReel) / (currentExchangeRate || 1)) * 100)) / 100).toLocaleString('fr-FR')} USD</span>
                    )}
                  </div>
                )}
              </div>
              
              <SolvencyMemoBanner
                visible={solvencyMemoVisibility.showDetailedMemo}
                variant="detailed"
                globalDebt={globalDebt}
                currentSessionDebt={currentSessionNonFutureDebt}
                sessionLabel={currentSessionAudit?.academicYearLabel || targetAcademicYearObj?.label || (selectedStudent?.isNotEnrolledInTargetYear ? terminology.academicYear : 'active')}
                studentTerm={terminology.student}
                academicYearTerm={terminology.academicYear}
                enrollmentTerm={terminology.enrollment}
                isNotEnrolledInTargetYear={Boolean(selectedStudent?.isNotEnrolledInTargetYear)}
                isReenrollment={Boolean(selectedStudent?.isReenrollment)}
                inscriptionDue={selectedStudent?.inscriptionDue ?? 0}
                pastArrearsSessionLabels={dossierAuditSessions
                  .filter(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0)
                  .map(s => s.academicYearLabel)}
                arrearsSessions={dossierAuditSessions
                  .filter(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0)
                  .map(s => ({
                    academicYearId: s.academicYearId,
                    academicYearLabel: s.academicYearLabel,
                    className: s.className,
                    remainingDebt: s.remainingDebt
                  }))}
                firstArrearsSession={
                  dossierAuditSessions.find(s => !s.isCurrentSession && !s.isFutureSession && s.remainingDebt > 0) || null
                }
                subsequentActiveSession={(() => {
                  const activeYrId = activeYear?.id;
                  if (!activeYrId || activeYrId === targetYearId) return null;
                  const s = dossierAuditSessions.find(
                    (sess) => !sess.isCurrentSession && sess.academicYearId === activeYrId && sess.remainingDebt > 0
                  );
                  if (!s) return null;
                  return {
                    academicYearId: s.academicYearId,
                    academicYearLabel: s.academicYearLabel,
                    className: s.className,
                    remainingDebt: s.remainingDebt
                  };
                })()}
                futureEnrollmentLabel={
                  selectedStudent?.otherEnrollments?.find((e: any) => e.academic_year?.status === 'FUTURE')?.academic_year?.label || null
                }
                onSelectTargetYear={handleSelectTargetYear}
                onOpenDossierAudit={() => setIsDossierModalOpen(true)}
              />

              {loadingDebt && (
                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200">
                  <Loader2 size={14} className="animate-spin text-blue-600" />
                  <span className="text-[11px] font-medium text-slate-500">Audit approfondi du dossier en cours...</span>
                </div>
              )}
            </div>
            
            {(() => {
              const enteredVal = parseFloat(montantReel || '0');
              const studentWalletBal = currency === 'USD' ? (selectedStudent?.wallet_balance_usd || 0) : (selectedStudent?.wallet_balance_htg || 0);
              const isWalletOverdraft = paymentMethod === 'Portefeuille' && selectedStudent && (enteredVal > studentWalletBal);

              return (
                <button 
                  type="submit" 
                  disabled={!selectedStudent || !montantReel || isSubmitting || (!activeYear && !targetYearId) || !!refError || Boolean(isWalletOverdraft)} 
                  className={`w-full py-2.5 sm:py-3 text-white font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-1 sm:mt-2 cursor-pointer active:scale-98 text-xs sm:text-sm ${
                    paymentMethod === 'MonCash'
                      ? 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 shadow-red-600/20'
                      : paymentMethod === 'Portefeuille'
                      ? isWalletOverdraft
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 hover:from-indigo-700 hover:to-purple-700 shadow-indigo-600/20'
                      : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700'
                  }`}
                >
                  {isSubmitting ? (
                    <div className="flex items-center gap-2">
                      <Loader2 className="animate-spin" size={18} />
                      <span>Traitement de l'encaissement...</span>
                    </div>
                  ) : paymentMethod === 'MonCash' ? (
                    <>
                      <Smartphone size={18} /> 
                      <span>Enregistrer le Règlement MonCash ({montantReel ? `${montantReel} ${currency}` : ''})</span>
                    </>
                  ) : paymentMethod === 'Portefeuille' ? (
                    <>
                      <Wallet size={18} /> 
                      <span>
                        {isWalletOverdraft 
                          ? `Solde Insuffisant (${montantReel} ${currency})` 
                          : `Débiter le Portefeuille (${montantReel ? `${montantReel} ${currency}` : ''})`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Save size={18} /> 
                      <span>{selectedStudent?.isNotEnrolledInTargetYear ? "Régulariser l'Inscription" : "Enregistrer l'Encaissement"}</span>
                    </>
                  )}
                </button>
              );
            })()}
          </form>
        </div>
      </div>

      {showSuperiorAuthModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-md w-full p-6 space-y-6 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-amber-100 rounded-2xl flex items-center justify-center text-amber-600 shrink-0">
                <ShieldAlert size={24} />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-gray-900">Approbation du Supérieur Requise</h3>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Cette transaction ({feeType === 'CREDIT_PORTEFEUILLE' ? 'Alimentation Portefeuille' : paymentMethod === 'Portefeuille' ? 'Paiement par Portefeuille' : 'Paiement par Chèque'}) est hautement sensible et nécessite la validation d'un supérieur (Directeur ou Administrateur) à l'écran.
                </p>
              </div>
            </div>

            {superiorAuthError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 text-xs font-semibold">
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
                <span>{superiorAuthError}</span>
              </div>
            )}

            <form onSubmit={handleSuperiorValidationSubmit} className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Email du Supérieur</label>
                <input
                  type="email"
                  required
                  disabled={isValidatingSuperior}
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                  placeholder="superieur@ecole.com"
                  value={superiorEmail}
                  onChange={(e) => setSuperiorEmail(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">Mot de Passe</label>
                <input
                  type="password"
                  required
                  disabled={isValidatingSuperior}
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                  placeholder="••••••••"
                  value={superiorPassword}
                  onChange={(e) => setSuperiorPassword(e.target.value)}
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  disabled={isValidatingSuperior}
                  onClick={() => setShowSuperiorAuthModal(false)}
                  className="flex-1 py-3 border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold rounded-xl transition-all"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isValidatingSuperior}
                  className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded-xl shadow-sm hover:shadow-md transition-all flex items-center justify-center gap-2"
                >
                  {isValidatingSuperior ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Validation...</span>
                    </>
                  ) : (
                    <>
                      <Key size={16} />
                      <span>Approuver</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedStudent && (
        <PaymentConfirmationModal
          isOpen={showConfirmationModal || showMonCashSummary}
          onClose={() => {
            setShowConfirmationModal(false);
            setShowMonCashSummary(false);
          }}
          onConfirm={() => {
            setShowConfirmationModal(false);
            setShowMonCashSummary(false);
            handleValidation(undefined, authorizedSuperiorName || undefined, true);
          }}
          isSubmitting={isSubmitting}
          student={{
            id: selectedStudent.id,
            first_name: selectedStudent.first_name,
            last_name: selectedStudent.last_name,
            fullName: selectedStudent.fullName,
            code: selectedStudent.code,
            reference_number: selectedStudent.reference_number,
            class_name:
              selectedStudent?.allEnrollments?.find((e: any) => e.academic_year_id === targetYearId)?.class?.name ||
              selectedStudent.classe ||
              selectedStudent.class?.name,
            classe:
              selectedStudent?.allEnrollments?.find((e: any) => e.academic_year_id === targetYearId)?.class?.name ||
              selectedStudent.classe,
            photo_url: selectedStudent.photo_url,
            parent_name: selectedStudent.parent_name,
            parent_phone: selectedStudent.parent_phone,
            phone: selectedStudent.phone
          }}
          feeLabel={feeType === 'SCOLARITE' ? terminology.tuition : (feeTypeOptions.find(o => o.value === feeType)?.label || (feeType.startsWith('ADHOC_') ? (selectedStudent?.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''))?.name || 'Frais Ad Hoc') : feeType))}
          feeCategory={feeType === 'SCOLARITE' ? terminology.tuition : feeType === 'INSCRIPTION' ? 'Inscription' : feeType === 'CREDIT_PORTEFEUILLE' ? 'Portefeuille' : 'Frais Scolaires'}
          amount={parseFloat(montantReel) || 0}
          currency={currency}
          amountHTG={currency === 'USD' ? Math.round((parseFloat(montantReel) || 0) * (currentExchangeRate || 140)) : parseFloat(montantReel) || 0}
          amountUSD={(() => {
            const activePlannedUSD = (() => {
              if (feeType === 'SCOLARITE') return Number(selectedStudent?.scolariteUSD || 0);
              if (feeType === 'INSCRIPTION') return Number(selectedStudent?.inscriptionUSD || 0);
              if (feeType === 'DIVERS') return Number(selectedStudent?.miscUSD || 0);
              if (feeType.startsWith('ADHOC_')) {
                const camp = selectedStudent?.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
                return camp?.currency === 'USD' ? Number(camp?.amount || 0) : 0;
              }
              return 0;
            })();
            if (currency === 'USD') return parseFloat(montantReel) || 0;
            if (activePlannedUSD > 0 && currentExchangeRate > 0) {
              return Math.round(((parseFloat(montantReel) || 0) / currentExchangeRate) * 100) / 100;
            }
            return undefined;
          })()}
          isFeePlannedInUSD={(() => {
            if (feeType === 'SCOLARITE') return Number(selectedStudent?.scolariteUSD || 0) > 0;
            if (feeType === 'INSCRIPTION') return Number(selectedStudent?.inscriptionUSD || 0) > 0;
            if (feeType === 'DIVERS') return Number(selectedStudent?.miscUSD || 0) > 0;
            if (feeType.startsWith('ADHOC_')) {
              const camp = selectedStudent?.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
              return camp?.currency === 'USD';
            }
            if (feeType === 'CREDIT_PORTEFEUILLE') return currency === 'USD';
            return false;
          })()}
          plannedUSDAmount={(() => {
            if (feeType === 'SCOLARITE') return Number(selectedStudent?.scolariteUSD || 0);
            if (feeType === 'INSCRIPTION') return Number(selectedStudent?.inscriptionUSD || 0);
            if (feeType === 'DIVERS') return Number(selectedStudent?.miscUSD || 0);
            if (feeType.startsWith('ADHOC_')) {
              const camp = selectedStudent?.adHocCampaigns?.find((c: any) => c.id === feeType.replace('ADHOC_', ''));
              return camp?.currency === 'USD' ? Number(camp?.amount || 0) : 0;
            }
            return 0;
          })()}
          exchangeRate={currentExchangeRate}
          paymentMethod={paymentMethod}
          activeGateway={activeGateway}
          referenceNumber={referenceNumber}
          bankName={bankName}
          depositDate={depositDate}
          payerPhone={payerPhoneCustom || referenceNumber || selectedStudent.parent_phone || selectedStudent.phone}
          onPayerPhoneChange={(newPhone) => setPayerPhoneCustom(newPhone)}
          schoolName={schoolDetails?.name || school?.name}
          academicYearLabel={
            academicYears.find(y => y.id === targetYearId)?.label ||
            academicYears.find(y => y.id === targetYearId)?.name ||
            selectedStudent?.allEnrollments?.find((e: any) => e.academic_year_id === targetYearId)?.academic_year?.label ||
            activeYear?.label ||
            activeYear?.name
          }
          campusName={campuses.find(c => c.id === (selectedStudent.campus_id || currentCampusId))?.name}
          terminology={terminology}
        />
      )}

      {monCashPendingData && (
        <MonCashWaitingModal
          isOpen={showMonCashWaiting}
          onClose={() => setShowMonCashWaiting(false)}
          paymentId={monCashPendingData.paymentId}
          orderId={monCashPendingData.orderId}
          amount={monCashPendingData.amount}
          currency={monCashPendingData.currency}
          studentName={monCashPendingData.studentName}
          studentCode={monCashPendingData.studentCode}
          studentClass={monCashPendingData.studentClass}
          feeTypeLabel={monCashPendingData.feeTypeLabel}
          redirectUrl={monCashPendingData.redirectUrl}
          payerPhone={monCashPendingData.payerPhone}
          schoolId={user.school_id}
          initiatedAt={monCashPendingData.initiatedAt}
          onConfirmed={async (confirmedPayment) => {
            if (confirmedPayment?.id) {
              setTransactionRef(`RCP-${confirmedPayment.id.substring(0, 8).toUpperCase()}`);
            }
            const validatedTime = new Date().toISOString();
            setMoncashTransactionData(prev => {
              if (prev) {
                return {
                  ...prev,
                  paymentId: confirmedPayment?.id || prev.paymentId,
                  transactionId: confirmedPayment?.transaction_reference || confirmedPayment?.reference_number || prev.transactionId,
                  serverStatus: 'VALIDE',
                  serverStatusRaw: confirmedPayment?.status || 'VALIDE',
                  serverValidatedAt: validatedTime
                };
              }
              return {
                orderId: monCashPendingData.orderId,
                transactionId: confirmedPayment?.transaction_reference || confirmedPayment?.reference_number,
                paymentId: confirmedPayment?.id || monCashPendingData.paymentId,
                initiatedAt: new Date().toISOString(),
                serverStatus: 'VALIDE',
                serverStatusRaw: confirmedPayment?.status || 'VALIDE',
                serverValidatedAt: validatedTime,
                amount: monCashPendingData.amount,
                currency: monCashPendingData.currency,
                studentName: monCashPendingData.studentName,
                studentClass: monCashPendingData.studentClass,
                feeTypeLabel: monCashPendingData.feeTypeLabel,
                payerPhone: monCashPendingData.payerPhone,
                schoolId: user.school_id
              };
            });

            // Post-validation: Alimentation portefeuille si applicable
            if (feeType === 'CREDIT_PORTEFEUILLE' && selectedStudent) {
              try {
                const updateField = currency === 'USD' ? 'wallet_balance_usd' : 'wallet_balance_htg';
                const walletBalance = currency === 'USD' ? (selectedStudent.wallet_balance_usd || 0) : (selectedStudent.wallet_balance_htg || 0);
                const newBalance = walletBalance + (parseFloat(montantReel) || monCashPendingData.amount);
                await supabase.from('students').update({ [updateField]: newBalance }).eq('id', selectedStudent.id);
                setSelectedStudent((prev: any) => prev ? { ...prev, [updateField]: newBalance } : prev);
              } catch (wErr) {
                console.warn('Wallet balance sync warning:', wErr);
              }
            }

            const refCode = confirmedPayment?.id ? `RCP-${confirmedPayment.id.substring(0, 8).toUpperCase()}` : transactionRef;
            setTransactionRef(refCode);

            const studentWalletBefore = currency === 'USD' ? (selectedStudent?.wallet_balance_usd || 0) : (selectedStudent?.wallet_balance_htg || 0);
            const studentWalletAfter = feeType === 'CREDIT_PORTEFEUILLE'
              ? (studentWalletBefore + monCashPendingData.amount)
              : studentWalletBefore;

            setSealedReceiptData({
              receiptNumber: refCode,
              amount: monCashPendingData.amount,
              currency: monCashPendingData.currency,
              feeType: feeType,
              feeTypeLabel: monCashPendingData.feeTypeLabel,
              paymentMethod: 'MonCash',
              depositDate: getLocalTodayString(),
              paymentDateTime: `${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute:'2-digit'})}`,
              cashierName: cashierName || user?.full_name || 'Comptabilité',
              student: {
                id: selectedStudent?.id,
                fullName: selectedStudent?.fullName || monCashPendingData.studentName,
                classe: selectedStudent?.classe || monCashPendingData.studentClass || 'Non assignée',
                reference_number: selectedStudent?.reference_number || null,
                campus_id: selectedStudent?.campus_id || currentCampusId,
                campus_name: selectedStudent?.campus_name
              },
              financialSnapshot: {
                dueText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'due'),
                paidText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'paid'),
                resteText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'reste', monCashPendingData.amount.toString(), monCashPendingData.currency, paymentLogic),
                soldeText: getReceiptFeeText(feeType, selectedStudent, currentExchangeRate, 'solde', monCashPendingData.amount.toString(), monCashPendingData.currency),
                plannedUSD: (feeType === 'DIVERS' ? selectedStudent?.miscUSD : feeType === 'SCOLARITE' ? selectedStudent?.scolariteUSD : feeType === 'INSCRIPTION' ? selectedStudent?.inscriptionUSD : 0) || 0,
                walletBalanceBefore: studentWalletBefore,
                walletBalanceAfter: studentWalletAfter
              },
              exchangeRate: currentExchangeRate,
              moncashTransactionData: {
                orderId: monCashPendingData.orderId,
                transactionId: confirmedPayment?.transaction_reference || confirmedPayment?.reference_number,
                serverStatus: 'VALIDE'
              }
            });

            if (selectedStudent?.id && targetYearId) {
              await loadStudentDetails(selectedStudent.id, targetYearId);
            }

            setShowMonCashWaiting(false);
            setShowReceipt(true);
          }}
          onFailed={(errMsg) => {
            console.warn('[MonCash Payment Failed]', errMsg);
          }}
          onCancelled={async (cancelledOrderId) => {
            const effectivePaymentId = monCashPendingData?.paymentId;
            const effectiveOrderId = cancelledOrderId || monCashPendingData?.orderId;
            
            if (effectivePaymentId || effectiveOrderId) {
              try {
                await cancelMonCashPayment({
                  paymentId: effectivePaymentId,
                  orderId: effectiveOrderId,
                  supabaseClient: supabase,
                  cancelledBy: (user as any)?.name || user?.email || 'Guichetier',
                  reason: 'Annulation au guichet'
                });
              } catch (cancelErr) {
                console.warn('[onCancelled Error]', cancelErr);
              }
            }

            setShowMonCashWaiting(false);
            setMonCashPendingData(null);
            setMoncashTransactionData(null);
            setIsSubmitting(false);
            if (selectedStudent?.id && targetYearId) {
              await loadStudentDetails(selectedStudent.id, targetYearId);
            }
            toast.info("Transaction MonCash annulée. Aucun débit n'a été appliqué au compte de l'élève.");
          }}
        />
      )}

      <DailyCashClosureModal
        isOpen={isClosureModalOpen}
        onClose={() => setIsClosureModalOpen(false)}
        user={user}
      />

      <StudentDossierAuditModal
        isOpen={isDossierModalOpen}
        onClose={() => setIsDossierModalOpen(false)}
        student={selectedStudent}
        terminology={terminology}
        activeYear={academicYears.find(y => y.id === targetYearId) || activeYear}
        sessions={dossierAuditSessions}
        transactions={allStudentTransactions}
        currentExchangeRate={currentExchangeRate}
        globalDebt={globalDebt}
        academicYears={academicYears}
        school={school}
        campusName={selectedStudent?.campus_name || campuses?.find(c => c.id === currentCampusId)?.name}
        campuses={campuses}
        onSelectYear={handleSelectTargetYear}
      />
    </div>
  );
};

export default TuitionPaymentForm;