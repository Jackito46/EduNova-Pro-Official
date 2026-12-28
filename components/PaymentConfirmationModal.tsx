import React from 'react';
import { 
  ShieldCheck, 
  X, 
  Check, 
  ArrowRight, 
  Building2, 
  Smartphone, 
  Banknote, 
  FileText, 
  Wallet,
  Loader2,
  CreditCard
} from 'lucide-react';
import { formatStudentName } from '../utils/formatters';
import { Terminology, getTerminology } from '../lib/terminology';

export interface PaymentConfirmationStudent {
  id?: string;
  first_name: string;
  last_name: string;
  fullName?: string;
  code?: string;
  reference_number?: string;
  class_name?: string;
  classe?: string;
  photo_url?: string;
  parent_name?: string;
  parent_phone?: string;
  phone?: string;
}

export interface PaymentConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  isSubmitting?: boolean;
  student: PaymentConfirmationStudent;
  feeLabel: string;
  feeCategory?: string;
  amount: number;
  currency: 'HTG' | 'USD' | string;
  amountHTG?: number;
  amountUSD?: number;
  isFeePlannedInUSD?: boolean;
  plannedUSDAmount?: number;
  exchangeRate?: number;
  paymentMethod: string;
  activeGateway?: string;
  referenceNumber?: string;
  bankName?: string;
  depositDate?: string;
  payerPhone?: string;
  onPayerPhoneChange?: (phone: string) => void;
  schoolName?: string;
  academicYearLabel?: string;
  campusName?: string;
  terminology?: Terminology;
}

export const PaymentConfirmationModal: React.FC<PaymentConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  isSubmitting = false,
  student,
  feeLabel,
  amount,
  currency,
  amountHTG,
  amountUSD,
  isFeePlannedInUSD = false,
  plannedUSDAmount = 0,
  exchangeRate = 132.50,
  paymentMethod,
  referenceNumber,
  bankName,
  depositDate,
  schoolName,
  academicYearLabel,
  campusName,
  terminology = getTerminology()
}) => {
  if (!isOpen || !student) return null;

  const formattedName = formatStudentName(student.last_name, student.first_name);
  const studentInitials = `${student.first_name?.[0] || ''}${student.last_name?.[0] || ''}`.toUpperCase() || 'EL';
  const matricule = student.reference_number || student.code || (student.id ? student.id.slice(0, 8) : '');
  const resolvedClass = student.class_name || student.classe || 'Non assignée';
  const studentLower = terminology.student?.toLowerCase() || 'élève';
  const studentPossessive = /^[aeiouyéèêëàâîïôùûh]/i.test(studentLower)
    ? `de l'${studentLower}`
    : `du ${studentLower}`;

  const isMonCash = paymentMethod === 'MonCash';
  const isCash = paymentMethod === 'Cash' || paymentMethod === 'Espèces';
  const isCheque = paymentMethod === 'Chèque';
  const isDeposit = paymentMethod === 'Dépôt Bancaire';
  const isWallet = paymentMethod === 'Portefeuille';

  const isUSD = currency === 'USD';
  const showForeignEquivalent = isUSD || isFeePlannedInUSD || plannedUSDAmount > 0;
  const displayHTG = isUSD 
    ? (amountHTG !== undefined ? amountHTG : Math.round(amount * exchangeRate))
    : amount;
  const displayUSD = isUSD
    ? amount
    : (amountUSD !== undefined ? amountUSD : (exchangeRate > 0 ? Math.round((amount / exchangeRate) * 100) / 100 : 0));

  return (
    <div 
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
        
        {/* En-tête compact */}
        <div className={`px-5 py-3.5 text-white flex items-center justify-between gap-3 ${
          isMonCash 
            ? 'bg-gradient-to-r from-red-700 to-rose-700' 
            : 'bg-slate-900'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              {isMonCash ? <Smartphone size={16} /> : isCash ? <Banknote size={16} /> : isCheque ? <FileText size={16} /> : isDeposit ? <Building2 size={16} /> : isWallet ? <Wallet size={16} /> : <ShieldCheck size={16} />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black tracking-tight truncate leading-tight">
                Confirmer l'encaissement
              </h2>
              <p className="text-[11px] text-white/75 truncate">
                {[schoolName, academicYearLabel].filter(Boolean).join(' • ') || 'Reçu officiel'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            title="Fermer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corps épuré */}
        <div className="p-4 sm:p-5 space-y-3">
          {/* Bénéficiaire */}
          <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200/80 rounded-xl">
            {student.photo_url ? (
              <img
                src={student.photo_url}
                alt={formattedName.fullName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-cover ring-1 ring-slate-200 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                {studentInitials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-black text-slate-900 truncate">
                {formattedName.fullName}
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-600 flex-wrap mt-0.5">
                <span className="font-semibold text-indigo-700">{resolvedClass}</span>
                {matricule && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="font-mono text-slate-500">{matricule}</span>
                  </>
                )}
                {campusName && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500 truncate">{campusName}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Montant & Rubrique */}
          <div className="p-4 bg-indigo-50/60 border border-indigo-200/80 rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-600 truncate">{feeLabel}</span>
              <span className={`px-2 py-0.5 rounded-md font-bold text-[10.5px] border shrink-0 whitespace-nowrap inline-flex items-center gap-1 ${
                isMonCash
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : isCash
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : isCheque
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : isWallet
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-white text-slate-700 border-slate-200'
              }`}>
                <CreditCard size={11} className="shrink-0" />
                {paymentMethod}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-indigo-100/80">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-900/70">
                Total perçu
              </span>
              <div className="text-right">
                <div className="text-2xl font-black text-slate-900 font-mono tracking-tight leading-none whitespace-nowrap tabular-nums">
                  {amount.toLocaleString('fr-FR', isUSD ? { minimumFractionDigits: 0, maximumFractionDigits: 2 } : undefined)} <span className="text-indigo-600 text-lg">{currency}</span>
                </div>
                {showForeignEquivalent && (
                  <span className="text-[10.5px] font-semibold text-slate-500 block mt-1 font-mono tabular-nums">
                    {isUSD
                      ? `≈ ${displayHTG.toLocaleString('fr-FR')} HTG (taux 1 USD = ${exchangeRate} HTG)`
                      : `≈ $${displayUSD.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD${plannedUSDAmount > 0 ? ` • barème $${plannedUSDAmount.toLocaleString('fr-FR')} USD` : ''} (taux ${exchangeRate})`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Détails spécifiques au mode (uniquement si pertinent) */}
          {(isMonCash || isCheque || isDeposit) && (
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-medium">
                  {isMonCash ? 'Réf. MonCash' : isCheque ? 'N° Chèque' : 'N° Bordereau'}
                </span>
                <span className="font-mono font-bold text-slate-900">
                  {referenceNumber || 'Non renseigné'}
                </span>
              </div>
              {bankName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-medium">Banque</span>
                  <span className="font-bold text-slate-800">{bankName}</span>
                </div>
              )}
              {isDeposit && depositDate && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-medium">Date versement</span>
                  <span className="font-bold text-slate-800">{depositDate}</span>
                </div>
              )}
              {isCheque && (
                <p className="text-[10.5px] text-amber-700 font-medium pt-1 border-t border-slate-200/80">
                  Statut « En attente » jusqu'à compensation.
                </p>
              )}
            </div>
          )}

          {/* Note concise */}
          <p className="text-[10.5px] text-slate-500 text-center leading-tight">
            Un reçu scellé avec QR code mettra instantanément à jour le dossier {studentPossessive}.
          </p>
        </div>

        {/* Actions */}
        <div className="bg-slate-50 border-t border-slate-200 px-4 py-3 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 transition-colors cursor-pointer disabled:opacity-50"
          >
            Retour
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className={`px-5 py-2 text-white font-black text-xs sm:text-sm rounded-xl transition-all shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-[0.98] disabled:opacity-50 ${
              isMonCash 
                ? 'bg-rose-600 hover:bg-rose-700' 
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {isSubmitting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>Validation...</span>
              </>
            ) : (
              <>
                <Check size={15} />
                <span>Confirmer</span>
                <ArrowRight size={13} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
