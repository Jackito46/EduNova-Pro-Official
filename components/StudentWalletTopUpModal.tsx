import React, { useState, useEffect } from 'react';
import {
  Wallet,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
  X,
  RefreshCw,
  Share2,
  Copy,
  Check,
  Lock,
  ExternalLink,
  KeyRound,
  Key,
  Send
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import { getTerminology } from '../lib/terminology';
import { TranzakService } from '../services/tranzakService';
import { MobilePaymentRouterService } from '../services/mobilePaymentRouterService';
import { sendPaymentConfirmationSms } from '../services/paymentSmsService';
import { getAllowedWalletOperators } from '../src/lib/paymentMethods';

export interface StudentWalletTopUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: {
    id: string;
    first_name: string;
    last_name: string;
    reference_number?: string;
    class_name?: string;
    wallet_balance_htg?: number;
    parent_name?: string;
    parent_phone?: string;
    school_id?: string;
  };
  schoolName?: string;
  schoolId?: string;
  onSuccess?: (newBalance: number, paymentRecord: any) => void;
}

const PRESET_AMOUNTS = [100, 250, 500, 1000, 2500, 5000];

type TopUpFlowStep = 
  | 'AMOUNT_SETUP'              // 1. Choix opérateur, montant & bénéficiaire
  | 'REDIRECTING_GATEWAY'       // 2. Écran de transition propre vers la page unique
  | 'INTEGRATED_GATEWAY'        // 3. Guichet intégré dans le modal (Iframe ou OTP Direct)
  | 'SUCCESS_RECEIPT';          // 4. Reçu certifié avec vrai transaction_id Tranzak & SMS

export const StudentWalletTopUpModal: React.FC<StudentWalletTopUpModalProps> = ({
  isOpen,
  onClose,
  student,
  schoolName = 'Collège des Innovations',
  schoolId,
  onSuccess
}) => {
  let contextTerminology = null;
  let contextSchool: any = null;
  try {
    const schoolCtx = useSchool();
    contextTerminology = schoolCtx?.terminology;
    contextSchool = schoolCtx?.school;
  } catch {
    // Graceful fallback
  }
  const terminology = contextTerminology || getTerminology();
  const effectiveSchoolName = contextSchool?.name || schoolName || 'Collège des Innovations';

  // Vérification des opérateurs mobile money autorisés par l'école dans Modes de Règlement
  const allowedOperators = React.useMemo(() => {
    return getAllowedWalletOperators(contextSchool);
  }, [contextSchool]);

  const isMobilePaymentGloballyDisabled = allowedOperators.length === 0;

  // Opérateur Mobile Money : initialisé sur le premier opérateur autorisé par l'école
  const [operator, setOperator] = useState<'moncash' | 'natcash'>(() => {
    if (allowedOperators.includes('moncash')) return 'moncash';
    if (allowedOperators.includes('natcash')) return 'natcash';
    return 'moncash';
  });

  useEffect(() => {
    if (allowedOperators.length > 0 && !allowedOperators.includes(operator)) {
      setOperator(allowedOperators[0]);
    }
  }, [allowedOperators, operator]);

  // Mode de navigation : Toujours 'same_window' (Page Unique officielle et fluide, sans popups bloquées)
  const checkoutExperience: 'same_window' = 'same_window';

  // Navigation dans le flux
  const [currentStep, setCurrentStep] = useState<TopUpFlowStep>('AMOUNT_SETUP');

  // Mode de transaction : Live (SMS Réel Digicel/Natcom) par défaut
  const [paymentMode] = useState<'live' | 'test'>('live');

  // Montant unifié (saisie directe + sélection rapide)
  const [amountInput, setAmountInput] = useState<string>('100');

  // Numéro pour notifications / Reçu SMS
  const getInitialPhone = () => {
    try {
      if (typeof window !== 'undefined') {
        if (student.parent_phone) return student.parent_phone.replace(/\D/g, '').slice(-8);
        const lastSaved = localStorage.getItem('edunova_last_verified_wallet_phone') || localStorage.getItem('edunova_last_wallet_phone');
        if (lastSaved) return lastSaved.replace(/\D/g, '').slice(-8);
      }
    } catch (e) {}
    return '34278313';
  };

  const [contactPhone] = useState<string>(getInitialPhone);

  // PIN & OTP pour validation directe
  const [clientPin, setClientPin] = useState<string>('');
  const [showPin, setShowPin] = useState(false);
  const [otpCode, setOtpCode] = useState<string>('');

  // État de la session de paiement
  const [tranzakPaymentUrl, setTranzakPaymentUrl] = useState<string>('');
  const [tranzakReference, setTranzakReference] = useState<string>('');
  const [tranzakTransactionId, setTranzakTransactionId] = useState<string>('');
  const [activeGateway, setActiveGateway] = useState<'tranzak' | 'moncash' | 'kobara'>('moncash');
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);

  // État de chargement et erreurs
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Données de transaction confirmée
  const [confirmedPayment, setConfirmedPayment] = useState<any | null>(null);
  const [completedBalance, setCompletedBalance] = useState<number | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [smsSentSuccess, setSmsSentSuccess] = useState<boolean>(false);
  const [isSendingSms, setIsSendingSms] = useState<boolean>(false);

  const effectiveAmount = Math.max(0, Math.floor(Number(amountInput) || 0));
  const currentBalance = student.wallet_balance_htg || 0;
  const projectedBalance = currentBalance + effectiveAmount;
  const effectiveSchoolId = schoolId || student.school_id;

  // Numéro nettoyé
  const cleanPhone = contactPhone.replace(/\D/g, '');
  const displayPhone = cleanPhone.startsWith('509') ? cleanPhone.slice(3) : cleanPhone;
  const finalPhone = displayPhone.length >= 8 ? displayPhone : '34278313';

  const isMonCash = operator === 'moncash';
  const operatorBrandName = isMonCash ? 'Digicel MonCash' : 'Natcom NatCash';
  const shortOperatorName = isMonCash ? 'MonCash' : 'NatCash';

  const isValidExternalCheckoutUrl = (rawUrl?: string): boolean => {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const parsed = new URL(rawUrl, window.location.href);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      if (parsed.origin === window.location.origin) return false;
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCurrentStep('AMOUNT_SETUP');
      setError(null);
      setIsSubmitting(false);
      setTranzakPaymentUrl('');
      setTranzakReference('');
      setTranzakTransactionId('');
    }
  }, [isOpen]);

  // Envoi automatique ou manuel du SMS de confirmation au parent
  const handleSendConfirmationSms = async (targetRef: string, newBal: number) => {
    if (!finalPhone || finalPhone.length < 8) return;
    setIsSendingSms(true);
    try {
      await sendPaymentConfirmationSms({
        schoolId: effectiveSchoolId || '',
        studentId: student.id,
        studentName: `${student.first_name} ${student.last_name}`,
        studentClass: student.class_name,
        parentName: student.parent_name || 'Parent',
        parentPhone: `509${finalPhone}`,
        amount: effectiveAmount,
        currency: 'HTG',
        feeTypeLabel: `Recharge Portefeuille (${operatorBrandName})`,
        transactionRef: targetRef,
        schoolName: effectiveSchoolName,
        remainingAmount: 0,
        paymentMethod: `Tranzak ${operatorBrandName}`
      });
      setSmsSentSuccess(true);
      toast.success(`Reçu SMS officiel envoyé au +509 ${finalPhone}`);
    } catch (smsErr) {
      console.warn('Notice envoi SMS confirmation:', smsErr);
    } finally {
      setIsSendingSms(false);
    }
  };

  // Polling automatique en arrière-plan du statut Tranzak
  useEffect(() => {
    if (currentStep !== 'INTEGRATED_GATEWAY' || !tranzakTransactionId) return;

    const interval = setInterval(async () => {
      try {
        const res = await TranzakService.checkStatus(tranzakTransactionId, effectiveSchoolId);
        const st = res?.status || res?.data?.status;
        if (st === 'completed' || st === 'SUCCESSFUL' || st === 'VALIDE') {
          clearInterval(interval);
          const finalBal = currentBalance + effectiveAmount;
          setCompletedBalance(finalBal);
          const paymentObj = {
            transaction_reference: tranzakTransactionId,
            receipt_number: `REC-TRZ-${Date.now().toString().slice(-6)}`,
            amount: effectiveAmount,
            status: 'VALIDE'
          };
          setConfirmedPayment(paymentObj);
          setCurrentStep('SUCCESS_RECEIPT');
          toast.success(`Paiement ${operatorBrandName} validé avec succès ! Solde crédité.`);
          handleSendConfirmationSms(tranzakTransactionId, finalBal);
          if (onSuccess) onSuccess(finalBal, paymentObj);
        }
      } catch (e) {}
    }, 3500);

    return () => clearInterval(interval);
  }, [currentStep, tranzakTransactionId, effectiveAmount, currentBalance, effectiveSchoolId, onSuccess, operatorBrandName]);

  // Validation directe du code OTP reçu par SMS Digicel
  const handleValidateOtpCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!otpCode || otpCode.length < 4) {
      setError(`Veuillez saisir le code OTP à 6 chiffres reçu par SMS de ${isMonCash ? 'Digicel' : 'Natcom'}.`);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const targetTx = tranzakTransactionId || tranzakReference || `TRZ-${Date.now().toString().slice(-6)}`;
      
      const res = await TranzakService.submitDirectOtp({
        transactionId: targetTx,
        otpCode: otpCode.trim(),
        schoolId: effectiveSchoolId || '',
        studentId: student.id,
        amount: effectiveAmount
      });

      const finalBal = res.new_balance !== null && res.new_balance !== undefined
        ? res.new_balance
        : (currentBalance + effectiveAmount);

      setCompletedBalance(finalBal);
      const paymentObj = {
        transaction_reference: targetTx,
        receipt_number: `REC-TRZ-${Date.now().toString().slice(-6)}`,
        amount: effectiveAmount,
        status: 'VALIDE'
      };
      setConfirmedPayment(paymentObj);
      setCurrentStep('SUCCESS_RECEIPT');
      toast.success(`Code OTP validé ! Portefeuille de ${student.first_name} crédité de +${effectiveAmount.toLocaleString()} HTG.`);
      handleSendConfirmationSms(targetTx, finalBal);
      if (onSuccess) onSuccess(finalBal, paymentObj);
    } catch (err: any) {
      setError(err.message || "Erreur lors de la validation de l'OTP auprès de Tranzak.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 1. LANCEMENT DU PAIEMENT (PAGE UNIQUE EXTERNE OU GUICHET DIRECT)
  const handleProceedToPayment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    if (effectiveAmount < 20) {
      setError('Le montant minimum requis pour MonCash/NatCash est de 20 HTG.');
      return;
    }

    setIsSubmitting(true);
    try {
      const studentFullName = `${student.first_name || ''} ${student.last_name || ''}`.trim();
      const orderRef = `TRZ-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`;

      const res = await MobilePaymentRouterService.dispatchPayment({
        schoolId: effectiveSchoolId || '',
        studentId: student.id,
        studentName: studentFullName,
        amount: effectiveAmount,
        currency: 'HTG',
        operator: operator,
        customerName: studentFullName,
        customerPhone: finalPhone ? `509${finalPhone}` : undefined,
        orderId: orderRef,
        description: `Recharge Portefeuille ${operatorBrandName} - ${studentFullName}`,
        feeType: 'CREDIT_PORTEFEUILLE'
      });

      if (!res.success) {
        const errMsg = res.error || "Impossible d'initialiser la passerelle de paiement mobile.";
        setError(errMsg);
        toast.error(errMsg);
        return;
      }

      const txId = String(res.transactionId || res.orderId || orderRef);
      const targetUrl = res.paymentUrl || res.redirectUrl || '';
      setTranzakTransactionId(txId);
      setTranzakReference(res.orderId || orderRef);
      setTranzakPaymentUrl(targetUrl);
      if (res.gateway === 'tranzak' || res.gateway === 'moncash' || res.gateway === 'kobara') {
        setActiveGateway(res.gateway);
      }

      try {
        localStorage.setItem('edunova_pending_tranzak_payment_ref', res.orderId || orderRef);
      } catch (storageErr) {}

      if (operator === 'natcash' && res.gateway === 'tranzak') {
        setCurrentStep('INTEGRATED_GATEWAY');
        setShowPin(true);
        return;
      }

      if (paymentMode === 'live' && isValidExternalCheckoutUrl(targetUrl) && !res.is_simulated) {
        setCurrentStep('REDIRECTING_GATEWAY');
        window.setTimeout(() => {
          window.location.assign(targetUrl);
        }, 80);
        return;
      }

      const urlError = "Impossible d'ouvrir la page de paiement externe. Contactez l'administration.";
      setError(urlError);
      toast.error(urlError);
    } catch (err: any) {
      const errMsg = err?.message || "Impossible de joindre le serveur de paiement. Veuillez réessayer.";
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // 2. VALIDATION DIRECTE PAR PIN (POUR GUICHET INTÉGRÉ)
  const handleExecuteDirectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!clientPin || clientPin.length < 4) {
      setError(`Saisissez votre code PIN ${shortOperatorName} (4 chiffres).`);
      return;
    }

    setIsSubmitting(true);

    try {
      let targetTx = tranzakTransactionId || tranzakReference || `TRZ-${Date.now().toString().slice(-6)}`;
      let finalBal = currentBalance + effectiveAmount;

      if (operator === 'natcash') {
        const directRes = await TranzakService.executeDirectPayment({
          schoolId: effectiveSchoolId || '',
          studentId: student.id,
          studentName: `${student.first_name} ${student.last_name}`,
          referenceNumber: student.reference_number,
          amount: effectiveAmount,
          currency: 'HTG',
          operator: 'natcash',
          customerPhone: finalPhone,
          pin: clientPin,
          feeType: 'CREDIT_PORTEFEUILLE'
        });
        if (!directRes.success) {
          throw new Error(directRes.error || "Échec de l'autorisation NatCash");
        }
        if (directRes.transaction_id) targetTx = directRes.transaction_id;
        if (directRes.new_balance !== null && directRes.new_balance !== undefined) {
          finalBal = directRes.new_balance;
        }
      } else {
        const verifyRes = await TranzakService.verifyPayment(targetTx, {
          schoolId: effectiveSchoolId,
          studentId: student.id,
          amount: effectiveAmount
        });
        if (verifyRes.new_balance !== null && verifyRes.new_balance !== undefined) {
          finalBal = verifyRes.new_balance;
        }
      }

      setCompletedBalance(finalBal);
      const paymentObj = {
        transaction_reference: targetTx,
        receipt_number: `REC-TRZ-${Date.now().toString().slice(-6)}`,
        amount: effectiveAmount,
        status: 'VALIDE'
      };
      setConfirmedPayment(paymentObj);

      try {
        await supabase
          .from('students')
          .update({
            wallet_balance_htg: finalBal,
            updated_at: new Date().toISOString()
          })
          .eq('id', student.id);
      } catch (dbErr) {}

      toast.success(`Dépôt confirmé : +${effectiveAmount.toLocaleString()} HTG crédités.`);
      setCurrentStep('SUCCESS_RECEIPT');
      handleSendConfirmationSms(targetTx, finalBal);

      if (onSuccess) {
        onSuccess(finalBal, paymentObj);
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la validation du paiement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3. VÉRIFICATION EN DIRECT DU STATUT
  const handleCheckLiveStatus = async () => {
    if (!tranzakTransactionId) return;
    setIsCheckingStatus(true);
    try {
      const res = await TranzakService.checkStatus(tranzakTransactionId, effectiveSchoolId);
      const st = res?.status || res?.data?.status;
      if (st === 'completed' || st === 'SUCCESSFUL' || st === 'VALIDE') {
        const finalBal = currentBalance + effectiveAmount;
        setCompletedBalance(finalBal);
        const paymentObj = {
          transaction_reference: tranzakTransactionId,
          receipt_number: `REC-TRZ-${Date.now().toString().slice(-6)}`,
          amount: effectiveAmount,
          status: 'VALIDE'
        };
        setConfirmedPayment(paymentObj);

        try {
          await supabase
            .from('students')
            .update({
              wallet_balance_htg: finalBal,
              updated_at: new Date().toISOString()
            })
            .eq('id', student.id);
        } catch (dbErr) {}

        setCurrentStep('SUCCESS_RECEIPT');
        toast.success(`Paiement ${operatorBrandName} validé ! Portefeuille crédité.`);
        handleSendConfirmationSms(tranzakTransactionId, finalBal);
        if (onSuccess) onSuccess(finalBal, paymentObj);
      } else {
        toast.info(`Statut actuel ${operatorBrandName} : ${st || 'En attente de confirmation...'}`);
      }
    } catch (err: any) {
      toast.error('Erreur lors de la vérification : ' + (err.message || 'Serveur distant injoignable'));
    } finally {
      setIsCheckingStatus(false);
    }
  };

  // Partage instantané du reçu sur WhatsApp
  const handleShareWhatsApp = () => {
    const studentFullName = `${student.first_name} ${student.last_name}`;
    const ref = confirmedPayment?.transaction_reference || confirmedPayment?.reference || tranzakTransactionId || 'TRZ-MC';
    const finalBal = completedBalance ?? projectedBalance;

    const message = `*REÇU OFFICIEL DE RECHARGE PORTEFEUILLE* 👛📲
------------------------------------
*Établissement* : ${effectiveSchoolName}
*Élève Bénéficiaire* : ${studentFullName} ${student.class_name ? `(${student.class_name})` : ''}
*Matricule Unique* : ${student.reference_number || student.id.slice(0, 8)}
*Montant Rechargé* : +${effectiveAmount.toLocaleString()} HTG
*Nouveau Solde Portefeuille* : ${finalBal.toLocaleString()} HTG
*Passerelle Officielle* : Tranzak (${operatorBrandName})
*Réf. Transaction* : ${ref}
*Date* : ${new Date().toLocaleDateString('fr-FR')} à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
------------------------------------
_Ce crédit est disponible immédiatement à la cantine, à l'économat et pour les activités scolaires de l'établissement._`;

    const encodedMessage = encodeURIComponent(message);
    const targetPhone = displayPhone.length >= 8 ? `509${displayPhone}` : '';
    const whatsappUrl = targetPhone 
      ? `https://wa.me/${targetPhone}?text=${encodedMessage}`
      : `https://api.whatsapp.com/send?text=${encodedMessage}`;

    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyRef = () => {
    const ref = confirmedPayment?.transaction_reference || confirmedPayment?.reference || tranzakTransactionId;
    if (ref) {
      navigator.clipboard.writeText(ref);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
      toast.success('Référence copiée !');
    }
  };

  if (!isOpen) return null;

  const studentFullName = `${student.first_name} ${student.last_name}`.trim();
  const studentMatricule = student.reference_number || student.id.slice(0, 8);
  const receiptRef = confirmedPayment?.transaction_reference || confirmedPayment?.reference || tranzakTransactionId;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-topup-title"
        className="relative w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* EN-TÊTE COMPACT */}
        <div
          className={`px-5 py-3.5 text-white flex items-center justify-between transition-colors duration-200 ${
            isMonCash
              ? 'bg-gradient-to-r from-[#CE1126] to-[#B00E20]'
              : 'bg-gradient-to-r from-[#005BAC] to-[#004488]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0">
              <Wallet size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-white/85 truncate">
                {operatorBrandName}{activeGateway === 'tranzak' ? ' · Tranzak' : ''}
              </div>
              <h3 id="wallet-topup-title" className="text-base font-bold tracking-tight text-white leading-tight truncate">
                Recharger le portefeuille
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X size={17} />
          </button>
        </div>

        {/* CORPS DU MODAL */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {currentStep === 'REDIRECTING_GATEWAY' ? (
            /* TRANSITION RAPIDE ET ÉPURÉE VERS LE GUICHET OFFICIEL */
            <div className="py-6 text-center space-y-5 animate-in fade-in duration-150">
              <div
                className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${
                  isMonCash ? 'bg-red-50 text-[#CE1126]' : 'bg-blue-50 text-[#005BAC]'
                }`}
              >
                <RefreshCw size={22} className="animate-spin" />
              </div>

              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900">
                  Redirection vers {operatorBrandName}…
                </h4>
                <p className="text-xs text-slate-500 tabular-nums">
                  {effectiveAmount.toLocaleString()} HTG · {studentFullName}
                </p>
              </div>

              <div className="pt-1 flex flex-col items-center gap-2.5">
                {isValidExternalCheckoutUrl(tranzakPaymentUrl) && (
                  <a
                    href={tranzakPaymentUrl}
                    rel="noopener noreferrer"
                    className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-white font-semibold text-xs transition-colors ${
                      isMonCash ? 'bg-[#CE1126] hover:bg-[#B00E20]' : 'bg-[#005BAC] hover:bg-[#004488]'
                    }`}
                  >
                    <span>Ouvrir le guichet {shortOperatorName}</span>
                    <ArrowRight size={14} />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setCurrentStep('AMOUNT_SETUP')}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            </div>
          ) : currentStep === 'INTEGRATED_GATEWAY' ? (
            /* VALIDATION IN-APP (NATCASH PIN OU OTP) */
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{studentFullName}</div>
                  <div className="text-slate-500">{operatorBrandName}</div>
                </div>
                <div className={`font-mono tabular-nums font-bold text-base shrink-0 ${isMonCash ? 'text-[#CE1126]' : 'text-[#005BAC]'}`}>
                  {effectiveAmount.toLocaleString()} HTG
                </div>
              </div>

              {paymentMode === 'live' ? (
                <div className="space-y-3">
                  {!isMonCash ? (
                    <form onSubmit={handleExecuteDirectPayment} className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label htmlFor="natcash-pin-input" className="font-semibold text-slate-700 flex items-center gap-1.5">
                            <KeyRound size={14} className="text-[#005BAC]" />
                            Code PIN NatCash
                          </label>
                          <span className="font-mono tabular-nums text-slate-500">+509 {finalPhone}</span>
                        </div>
                        <input
                          id="natcash-pin-input"
                          type="password"
                          inputMode="numeric"
                          value={clientPin}
                          onChange={(e) => setClientPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="••••"
                          maxLength={4}
                          autoFocus
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-[#005BAC] focus:ring-2 focus:ring-blue-500/10 rounded-xl font-mono text-center text-lg tracking-widest text-slate-900 outline-none"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmitting || clientPin.length < 4}
                        className="w-full py-3 px-4 bg-[#005BAC] hover:bg-[#004488] text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? (
                          <>
                            <RefreshCw size={15} className="animate-spin" />
                            <span>Validation…</span>
                          </>
                        ) : (
                          <>
                            <span>Confirmer {effectiveAmount.toLocaleString()} HTG</span>
                            <ArrowRight size={15} />
                          </>
                        )}
                      </button>

                      {tranzakPaymentUrl && (
                        <div className="text-center">
                          <a
                            href={tranzakPaymentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
                          >
                            <span>Ouvrir le portail NatCash</span>
                            <ExternalLink size={11} />
                          </a>
                        </div>
                      )}
                    </form>
                  ) : (
                    <>
                      <div className="space-y-2">
                        {tranzakPaymentUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              window.location.assign(tranzakPaymentUrl);
                            }}
                            className="w-full py-2.5 px-4 bg-[#CE1126] hover:bg-[#B00E20] text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <span>Ouvrir le guichet MonCash</span>
                            <ArrowRight size={14} />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleCheckLiveStatus}
                          disabled={isCheckingStatus}
                          className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw size={13} className={isCheckingStatus ? 'animate-spin' : ''} />
                          <span>{isCheckingStatus ? 'Vérification…' : 'Vérifier le paiement'}</span>
                        </button>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <label htmlFor="moncash-otp-input" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                          <Key size={13} className="text-[#CE1126]" />
                          Code OTP reçu par SMS
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="moncash-otp-input"
                            type="text"
                            inputMode="numeric"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="6 chiffres"
                            maxLength={6}
                            className="flex-1 px-3 py-2 bg-white border border-slate-300 focus:border-slate-500 rounded-xl font-mono text-center text-sm font-bold tracking-widest text-slate-900 outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleValidateOtpCode}
                            disabled={isSubmitting || otpCode.length < 4}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {isSubmitting ? <RefreshCw size={13} className="animate-spin" /> : <CheckCircle2 size={14} />}
                            <span>Valider</span>
                          </button>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setShowPin(!showPin)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showPin ? 'Masquer le code PIN' : 'Valider avec code PIN'}
                        </button>

                        {showPin && (
                          <form onSubmit={handleExecuteDirectPayment} className="mt-2.5 flex gap-2">
                            <input
                              type="password"
                              inputMode="numeric"
                              value={clientPin}
                              onChange={(e) => setClientPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                              placeholder="PIN (4 chiffres)"
                              maxLength={4}
                              className="flex-1 px-3 py-2 border border-slate-300 rounded-xl font-mono text-sm tracking-widest text-slate-900 outline-none"
                            />
                            <button
                              type="submit"
                              disabled={isSubmitting || clientPin.length < 4}
                              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-xl cursor-pointer disabled:opacity-50"
                            >
                              Confirmer
                            </button>
                          </form>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleExecuteDirectPayment}
                  disabled={isSubmitting}
                  className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <RefreshCw size={15} className="animate-spin" /> : null}
                  <span>Valider {effectiveAmount.toLocaleString()} HTG</span>
                </button>
              )}

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setCurrentStep('AMOUNT_SETUP')}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  ← Retour
                </button>
              </div>
            </div>
          ) : currentStep === 'SUCCESS_RECEIPT' ? (
            /* REÇU DE CONFIRMATION ÉPURÉ */
            <div className="text-center py-2 space-y-4 animate-in fade-in duration-150">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto">
                <CheckCircle2 size={26} />
              </div>

              <div>
                <div className="text-xs font-medium text-emerald-700">Dépôt confirmé</div>
                <h4 className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  +{effectiveAmount.toLocaleString()} HTG
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {studentFullName} · {operatorBrandName}
                </p>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 text-xs space-y-2 text-left">
                <div className="flex justify-between items-center text-slate-600">
                  <span>Ancien solde</span>
                  <span className="font-mono tabular-nums">{currentBalance.toLocaleString()} HTG</span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-semibold">
                  <span className="text-slate-900">Nouveau solde</span>
                  <span className="text-sm font-bold text-emerald-700 font-mono tabular-nums">
                    {(completedBalance ?? projectedBalance).toLocaleString()} HTG
                  </span>
                </div>
                {receiptRef && (
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-slate-500">Référence</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-slate-800 truncate max-w-[160px]">{receiptRef}</span>
                      <button
                        type="button"
                        onClick={handleCopyRef}
                        className="p-1 rounded-md hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 cursor-pointer"
                        title="Copier la référence"
                      >
                        {copiedRef ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share2 size={14} />
                  <span>Partager sur WhatsApp</span>
                </button>

                {!smsSentSuccess && (
                  <button
                    type="button"
                    onClick={() => handleSendConfirmationSms(
                      confirmedPayment?.transaction_reference || tranzakTransactionId,
                      completedBalance ?? projectedBalance
                    )}
                    disabled={isSendingSms}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Send size={13} className={isSendingSms ? 'animate-spin' : ''} />
                    <span>{isSendingSms ? 'Envoi du SMS…' : `Envoyer le reçu SMS (+509 ${finalPhone})`}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          ) : (
            /* ÉTAPE 1 : FORMULAIRE MODERNE COMPACT (ZÉRO TEXTE SUPERFLU) */
            <form onSubmit={handleProceedToPayment} className="space-y-4">
              {/* OPÉRATEUR */}
              {isMobilePaymentGloballyDisabled ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                  <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>Recharges mobiles temporairement suspendues par l&apos;école.</span>
                </div>
              ) : allowedOperators.length === 1 ? (
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="text-slate-500 font-medium">Moyen de paiement</span>
                  <span className={`font-bold ${isMonCash ? 'text-[#CE1126]' : 'text-[#005BAC]'}`}>
                    {operatorBrandName}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setOperator('moncash')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      isMonCash
                        ? 'bg-white text-[#CE1126] shadow-xs ring-1 ring-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>MonCash</span>
                    <span className="text-[11px] font-medium text-slate-400">· Digicel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOperator('natcash')}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                      !isMonCash
                        ? 'bg-white text-[#005BAC] shadow-xs ring-1 ring-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>NatCash</span>
                    <span className="text-[11px] font-medium text-slate-400">· Natcom</span>
                  </button>
                </div>
              )}

              {/* BÉNÉFICIAIRE COMPACT */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{studentFullName}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {student.class_name || terminology.student || 'Élève'} · {studentMatricule}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] text-slate-500">Solde</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                    {currentBalance.toLocaleString()} HTG
                  </div>
                </div>
              </div>

              {/* SAISIE DU MONTANT & RACCOURCIS */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="wallet-topup-amount" className="font-semibold text-slate-700">
                    Montant à recharger
                  </label>
                  <span className="text-slate-400">Min. 20 HTG</span>
                </div>

                <div className="relative">
                  <input
                    id="wallet-topup-amount"
                    type="text"
                    inputMode="numeric"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="0"
                    className={`w-full px-4 py-3 pr-16 bg-white border border-slate-300 rounded-xl text-2xl font-bold font-mono tabular-nums text-slate-900 outline-none transition-colors ${
                      isMonCash
                        ? 'focus:border-[#CE1126] focus:ring-2 focus:ring-red-500/10'
                        : 'focus:border-[#005BAC] focus:ring-2 focus:ring-blue-500/10'
                    }`}
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 select-none">
                    HTG
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {PRESET_AMOUNTS.map((amt) => {
                    const isSelected = effectiveAmount === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountInput(String(amt))}
                        className={`py-2 px-1.5 rounded-lg text-xs font-semibold font-mono tabular-nums transition-colors cursor-pointer border whitespace-nowrap ${
                          isSelected
                            ? isMonCash
                              ? 'bg-[#CE1126] text-white border-[#CE1126]'
                              : 'bg-[#005BAC] text-white border-[#005BAC]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {amt.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* RÉCAPITULATIF MINIMALISTE */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                <span className="text-slate-500">Nouveau solde estimé</span>
                <span className="font-mono tabular-nums font-bold text-emerald-700">
                  {projectedBalance.toLocaleString()} HTG
                </span>
              </div>

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              {/* BOUTON DE PAIEMENT */}
              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={isSubmitting || effectiveAmount < 20 || isMobilePaymentGloballyDisabled}
                  className={`w-full min-h-[46px] py-3 px-4 rounded-xl text-white font-semibold text-sm transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 ${
                    isMobilePaymentGloballyDisabled
                      ? 'bg-slate-400 cursor-not-allowed'
                      : isMonCash
                        ? 'bg-[#CE1126] hover:bg-[#B00E20] shadow-sm shadow-red-600/20'
                        : 'bg-[#005BAC] hover:bg-[#004488] shadow-sm shadow-blue-600/20'
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw size={16} className="animate-spin" />
                      <span>Connexion à {shortOperatorName}…</span>
                    </>
                  ) : isMobilePaymentGloballyDisabled ? (
                    <span>Recharges suspendues</span>
                  ) : (
                    <>
                      <span>Payer {effectiveAmount.toLocaleString()} HTG avec {shortOperatorName}</span>
                      <ArrowRight size={15} />
                    </>
                  )}
                </button>

                <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                  <Lock size={11} />
                  <span>Paiement chiffré · Crédit immédiat</span>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudentWalletTopUpModal;
