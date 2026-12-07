import React from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, FileText, Info, ShieldAlert } from 'lucide-react';

export interface SolvencyMemoVisibilityInput {
  hasSelectedStudent: boolean;
  isLoading: boolean;
  globalDebt: number;
  currentSessionDebt: number;
  isNotEnrolledInTargetYear?: boolean;
}

export interface SolvencyMemoVisibilityState {
  hasHistoricalArrears: boolean;
  hasActiveSessionBalance: boolean;
  isDebtFinalized: boolean;
  showCompactMemo: boolean;
  showDetailedMemo: boolean;
}

export interface ArrearsSessionMemoItem {
  academicYearId: string;
  academicYearLabel: string;
  className?: string;
  remainingDebt: number;
}

export function withFrenchDefiniteArticle(term: string, capitalizeArticle = false): string {
  const clean = (term || 'élève').trim().toLowerCase();
  const startsWithVowelOrH = /^[aeiouyàâäéèêëîïôöùûüœæh]/i.test(clean);
  if (startsWithVowelOrH) {
    return `${capitalizeArticle ? "L'" : "l'"}${clean}`;
  }
  return `${capitalizeArticle ? 'Le ' : 'le '}${clean}`;
}

export function withFrenchDemonstrative(term: string, capitalize = false): string {
  const clean = (term || 'élève').trim().toLowerCase();
  const startsWithVowelOrH = /^[aeiouyàâäéèêëîïôöùûüœæh]/i.test(clean);
  return `${startsWithVowelOrH ? (capitalize ? 'Cet' : 'cet') : (capitalize ? 'Ce' : 'ce')} ${clean}`;
}

/**
 * Détermine la visibilité des mémos de solvabilité et d'audit historique.
 * Masque automatiquement les mémos dès que le reliquat est à zéro et que la dette est finalisée.
 */
export function computeSolvencyMemoVisibility(
  input: SolvencyMemoVisibilityInput
): SolvencyMemoVisibilityState {
  const {
    hasSelectedStudent,
    isLoading,
    globalDebt,
    currentSessionDebt,
    isNotEnrolledInTargetYear = false
  } = input;

  if (!hasSelectedStudent || isLoading) {
    return {
      hasHistoricalArrears: false,
      hasActiveSessionBalance: false,
      isDebtFinalized: false,
      showCompactMemo: false,
      showDetailedMemo: false
    };
  }

  const hasHistoricalArrears = Number(globalDebt || 0) > 0;
  const hasActiveSessionBalance = Number(currentSessionDebt || 0) > 0;
  const isDebtFinalized = !hasHistoricalArrears && !hasActiveSessionBalance;

  return {
    hasHistoricalArrears,
    hasActiveSessionBalance,
    isDebtFinalized,
    showCompactMemo: !isDebtFinalized && (hasHistoricalArrears || hasActiveSessionBalance),
    showDetailedMemo: hasHistoricalArrears || hasActiveSessionBalance || Boolean(isNotEnrolledInTargetYear)
  };
}

export interface SolvencyMemoBannerProps {
  /** Contrôle conditionnel de l'affichage du mémo selon l'état de solvabilité */
  visible: boolean;
  variant: 'compact' | 'detailed';
  globalDebt: number;
  currentSessionDebt: number;
  sessionLabel?: string;
  studentTerm: string;
  academicYearTerm?: string;
  enrollmentTerm?: string;
  isNotEnrolledInTargetYear?: boolean;
  isReenrollment?: boolean;
  inscriptionDue?: number;
  pastArrearsSessionLabels?: string[];
  arrearsSessions?: ArrearsSessionMemoItem[];
  firstArrearsSession?: { academicYearId: string; academicYearLabel: string } | null;
  subsequentActiveSession?: ArrearsSessionMemoItem | null;
  futureEnrollmentLabel?: string | null;
  onSelectTargetYear?: (yearId: string) => void;
  onOpenDossierAudit: () => void;
}

export const SolvencyMemoBanner: React.FC<SolvencyMemoBannerProps> = ({
  visible,
  variant,
  globalDebt,
  currentSessionDebt,
  sessionLabel = 'Session',
  studentTerm,
  academicYearTerm = 'Session',
  enrollmentTerm = 'Inscription',
  isNotEnrolledInTargetYear = false,
  isReenrollment = false,
  inscriptionDue = 0,
  pastArrearsSessionLabels = [],
  arrearsSessions = [],
  firstArrearsSession = null,
  subsequentActiveSession = null,
  futureEnrollmentLabel = null,
  onSelectTargetYear,
  onOpenDossierAudit
}) => {
  if (!visible) {
    return null;
  }

  const hasHistoricalArrears = globalDebt > 0;
  const hasActiveSessionBalance = currentSessionDebt > 0;
  const yearLower = (academicYearTerm || 'session').toLowerCase();
  const studentDefiniteCap = withFrenchDefiniteArticle(studentTerm, true);
  const enrollmentLower = (enrollmentTerm || 'inscription').toLowerCase();

  if (variant === 'compact') {
    if (hasHistoricalArrears) {
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 font-medium min-w-0">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <ShieldAlert size={13} className="text-rose-600 shrink-0" />
            <span>Arriérés antérieurs :</span>
            <strong className="text-rose-700 font-mono tabular-nums font-black">
              {globalDebt.toLocaleString()} HTG
            </strong>
          </span>
          {pastArrearsSessionLabels.length > 0 && (
            <span className="text-[11px] text-slate-500 break-words">
              ({pastArrearsSessionLabels.join(', ')})
            </span>
          )}
        </div>
      );
    }

    if (hasActiveSessionBalance) {
      return (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-600 font-medium min-w-0">
          <AlertTriangle size={13} className="text-amber-600 shrink-0" />
          <span>Solde {sessionLabel} :</span>
          <strong className="text-amber-800 font-mono tabular-nums font-black">
            {currentSessionDebt.toLocaleString()} HTG
          </strong>
        </div>
      );
    }

    return null;
  }

  // Variante détaillée : 100% empilée et adaptative (mobile, tablette, panneau latéral desktop), sans aucune coupure de texte
  if (hasHistoricalArrears) {
    const validArrearsList = arrearsSessions.filter((s) => Number(s.remainingDebt || 0) > 0);
    const totalCombinedDebt = Math.round(globalDebt + (hasActiveSessionBalance ? currentSessionDebt : 0));

    return (
      <div className="w-full min-w-0 bg-rose-50/85 p-3 sm:p-3.5 rounded-2xl border border-rose-200 flex flex-col gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="text-rose-600 shrink-0 mt-0.5" size={16} />
            <span className="text-xs font-black text-rose-950 tracking-tight leading-snug break-words">
              Mémo de dette antérieure
            </span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-white border border-rose-200 text-rose-700 font-mono tabular-nums text-xs font-black shrink-0">
            {globalDebt.toLocaleString()} HTG
          </span>
        </div>

        <p className="text-[11.5px] text-rose-900 font-medium leading-relaxed break-words">
          {studentDefiniteCap} conserve un arriéré réel sur{' '}
          {validArrearsList.length > 1
            ? 'des périodes antérieures'
            : `une ${yearLower} antérieure`}.
          {!validArrearsList.length && pastArrearsSessionLabels.length > 0 && (
            <> ({pastArrearsSessionLabels.join(', ')})</>
          )}
        </p>

        {validArrearsList.length > 0 && (
          <div className="space-y-1.5">
            {validArrearsList.map((s) => (
              <div
                key={s.academicYearId || s.academicYearLabel}
                className="flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-1.5 px-2.5 py-2 bg-white/90 border border-rose-200/80 rounded-xl text-[11px]"
              >
                <div className="min-w-0 leading-snug break-words">
                  <span className="font-bold text-slate-900">{s.academicYearLabel}</span>
                  {s.className && (
                    <span className="text-slate-600 font-medium"> · {s.className}</span>
                  )}
                </div>
                <div className="flex items-center justify-between min-[380px]:justify-end gap-2 shrink-0">
                  <span className="font-mono tabular-nums font-black text-rose-700">
                    {Number(s.remainingDebt).toLocaleString()} HTG
                  </span>
                  {onSelectTargetYear && s.academicYearId && (
                    <button
                      type="button"
                      onClick={() => onSelectTargetYear(s.academicYearId)}
                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-bold rounded-md transition-colors cursor-pointer leading-tight"
                    >
                      Régler
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {hasActiveSessionBalance && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-rose-100/60 border border-rose-200/70 rounded-xl text-[11px]">
            <span className="font-bold text-rose-900 leading-snug break-words">
              Cumul ({sessionLabel} + arriérés)
            </span>
            <span className="font-mono tabular-nums font-black text-rose-950 shrink-0">
              {totalCombinedDebt.toLocaleString()} HTG
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 min-[420px]:flex min-[420px]:flex-wrap items-stretch min-[420px]:items-center gap-2 pt-2.5 border-t border-rose-200/70">
          {firstArrearsSession?.academicYearId && onSelectTargetYear ? (
            <button
              type="button"
              onClick={() => onSelectTargetYear(firstArrearsSession.academicYearId)}
              className="w-full min-[420px]:w-auto min-[420px]:flex-1 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1.5 text-center leading-tight"
            >
              <span className="break-words">Régler {firstArrearsSession.academicYearLabel}</span>
              <ArrowRight size={12} className="shrink-0" />
            </button>
          ) : (
            <span className="text-[11px] font-medium text-rose-700 leading-snug">
              Imputez le versement sur la bonne période
            </span>
          )}
          <button
            type="button"
            onClick={onOpenDossierAudit}
            className="w-full min-[420px]:w-auto min-[420px]:flex-1 px-3 py-2 bg-white hover:bg-rose-100/80 text-rose-800 border border-rose-300 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer text-center leading-tight"
          >
            <FileText size={13} className="shrink-0" />
            <span>Examiner le dossier</span>
          </button>
        </div>
      </div>
    );
  }

  if (isNotEnrolledInTargetYear) {
    return (
      <div className="w-full min-w-0 bg-blue-50/85 p-3 sm:p-3.5 rounded-2xl border border-blue-200 flex flex-col gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <CheckCircle2 className="text-blue-600 shrink-0 mt-0.5" size={16} />
            <span className="text-xs font-black text-blue-950 tracking-tight leading-snug break-words">
              Régularisation · {enrollmentTerm}
            </span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-white border border-blue-200 text-blue-700 font-mono tabular-nums text-xs font-black shrink-0">
            {inscriptionDue === 0 ? 'Exonéré (0 HTG)' : `${inscriptionDue.toLocaleString()} HTG`}
          </span>
        </div>

        <p className="text-[11.5px] text-blue-900 font-medium leading-relaxed break-words">
          Le montant saisi sera imputé directement {isReenrollment ? 'aux frais de réinscription' : `aux frais d'${enrollmentLower}`} pour {sessionLabel}.
        </p>

        <div className="flex flex-col sm:flex-row sm:justify-end pt-2.5 border-t border-blue-200/70">
          <button
            type="button"
            onClick={onOpenDossierAudit}
            className="w-full sm:w-auto px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs text-center leading-tight"
          >
            <FileText size={13} className="shrink-0" />
            <span>Réviser le dossier</span>
          </button>
        </div>
      </div>
    );
  }

  if (hasActiveSessionBalance) {
    return (
      <div className="w-full min-w-0 bg-amber-50/85 p-3 sm:p-3.5 rounded-2xl border border-amber-200 flex flex-col gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={16} />
            <span className="text-xs font-black text-amber-950 tracking-tight leading-snug break-words">
              Reliquat · {sessionLabel}
            </span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-white border border-amber-200 text-amber-800 font-mono tabular-nums text-xs font-black shrink-0">
            {currentSessionDebt.toLocaleString()} HTG
          </span>
        </div>

        <p className="text-[11.5px] text-amber-950/90 font-medium leading-relaxed break-words">
          {studentDefiniteCap} doit encore acquitter{' '}
          <strong className="font-bold font-mono tabular-nums">{currentSessionDebt.toLocaleString()} HTG</strong>{' '}
          pour solder cette {yearLower} ({sessionLabel}).
        </p>

        {subsequentActiveSession && subsequentActiveSession.remainingDebt > 0 && (
          <div className="flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-1.5 bg-white/85 border border-amber-200/80 rounded-xl px-2.5 py-2 text-[11px] text-amber-950">
            <div className="flex items-start gap-1.5 min-w-0 leading-snug">
              <Info size={13} className="text-amber-700 shrink-0 mt-0.5" />
              <span className="break-words">
                Session active en cours : <strong>{subsequentActiveSession.academicYearLabel}</strong> (solde courant :{' '}
                <strong className="font-mono tabular-nums">
                  {subsequentActiveSession.remainingDebt.toLocaleString()} HTG
                </strong>
                ).
              </span>
            </div>
            {onSelectTargetYear && subsequentActiveSession.academicYearId && (
              <button
                type="button"
                onClick={() => onSelectTargetYear(subsequentActiveSession.academicYearId)}
                className="self-end min-[380px]:self-auto shrink-0 px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10.5px] font-bold rounded-lg transition-colors cursor-pointer leading-tight"
              >
                Revenir sur {subsequentActiveSession.academicYearLabel}
              </button>
            )}
          </div>
        )}

        {futureEnrollmentLabel && (
          <p className="text-[11px] text-amber-800 bg-white/75 border border-amber-200/70 rounded-xl px-2.5 py-1.5 leading-snug break-words">
            Pré-inscrit(e) pour {futureEnrollmentLabel} — reliquat requis avant clôture complète.
          </p>
        )}

        <div className="flex flex-col sm:flex-row sm:justify-end pt-2.5 border-t border-amber-200/70">
          <button
            type="button"
            onClick={onOpenDossierAudit}
            className="w-full sm:w-auto px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs text-center leading-tight"
          >
            <FileText size={13} className="shrink-0" />
            <span>Examiner le dossier</span>
          </button>
        </div>
      </div>
    );
  }

  return null;
};
