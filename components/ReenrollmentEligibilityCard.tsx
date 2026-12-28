import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  GraduationCap,
  Unlock,
  Lock,
  Scale,
  UserCheck
} from 'lucide-react';
import { SelectPill } from './SelectPill';

export type AcademicEvaluationStatus =
  | 'EXCELLENT_ADMIS'
  | 'ADMIS'
  | 'AJOURNE_RATTRAPAGE'
  | 'REDOUBLEMENT_CONSEILLE'
  | 'NOTES_EN_ATTENTE';

export type ReenrollmentMode =
  | 'REGULAR'
  | 'CONDITIONAL_ACADEMIC'
  | 'ADMINISTRATIVE_DISPENSATION'
  | 'BLOCKED';

export interface ReenrollmentEvaluation {
  studentDebt: number;
  isFinancialCleared: boolean;
  gradesCount: number;
  averageGrade: number | null;
  maxScale: number; // 10, 20 or 100
  academicStatus: AcademicEvaluationStatus;
  academicSummary: string;
  recommendedClass?: { name: string; level: string } | null;
  currentClassName?: string | null;
  currentClassLevel?: string | null;
}

export interface AdministrativeDispensation {
  enabled: boolean;
  reason: string;
  category: 'FINANCIAL_ARRANGEMENT' | 'ACADEMIC_PENDING' | 'COUNCIL_REPRIEVE' | 'DIRECTION_DECISION' | 'OTHER';
  author: string;
  notes: string;
}

interface ReenrollmentEligibilityCardProps {
  evaluation: ReenrollmentEvaluation;
  dispensation: AdministrativeDispensation;
  onDispensationChange: (dispensation: AdministrativeDispensation) => void;
  terminology: {
    student: string;
    class: string;
    enrollment: string;
    tuition: string;
  };
}

const PRESET_REASONS: Record<AdministrativeDispensation['category'], string> = {
  FINANCIAL_ARRANGEMENT: "Accord d'échéancier financier validé avec les parents",
  ACADEMIC_PENDING: "Réinscription provisoire — notes en attente de délibération",
  COUNCIL_REPRIEVE: "Repêchage validé par le Conseil de Classe",
  DIRECTION_DECISION: "Dérogation accordée par la Direction",
  OTHER: "Autre motif administratif"
};

export const ReenrollmentEligibilityCard: React.FC<ReenrollmentEligibilityCardProps> = ({
  evaluation,
  dispensation,
  onDispensationChange,
  terminology
}) => {
  const {
    studentDebt,
    isFinancialCleared,
    gradesCount,
    averageGrade,
    maxScale,
    academicStatus,
    recommendedClass,
    currentClassName
  } = evaluation;

  const isAcademicPass = academicStatus === 'EXCELLENT_ADMIS' || academicStatus === 'ADMIS';
  const isAcademicPending = academicStatus === 'NOTES_EN_ATTENTE';
  const isDispensationActive = dispensation.enabled;
  const hasBlockingIssues = (!isFinancialCleared || (!isAcademicPass && !isAcademicPending)) && !isDispensationActive;

  const currentMode: ReenrollmentMode = isDispensationActive
    ? 'ADMINISTRATIVE_DISPENSATION'
    : hasBlockingIssues
      ? 'BLOCKED'
      : isAcademicPending
        ? 'CONDITIONAL_ACADEMIC'
        : 'REGULAR';

  const completedStepsCount =
    ((isFinancialCleared || isDispensationActive) ? 1 : 0) +
    ((isAcademicPass || isAcademicPending || isDispensationActive) ? 1 : 0) +
    (!hasBlockingIssues ? 1 : 0);
  const progressPercentage = Math.round((completedStepsCount / 3) * 100);

  const headerMeta: Record<ReenrollmentMode, { bg: string; iconBg: string; badge: string; label: string; bar: string; pctText: string }> = {
    REGULAR: {
      bg: 'bg-emerald-50/70 border-emerald-200/90',
      iconBg: 'bg-emerald-100 text-emerald-700 border-emerald-200',
      badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      label: 'Éligible d\'office',
      bar: 'bg-emerald-500',
      pctText: 'text-emerald-700'
    },
    CONDITIONAL_ACADEMIC: {
      bg: 'bg-indigo-50/70 border-indigo-200/90',
      iconBg: 'bg-indigo-100 text-indigo-700 border-indigo-200',
      badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
      label: 'Provisoire (Notes)',
      bar: 'bg-indigo-500',
      pctText: 'text-indigo-700'
    },
    ADMINISTRATIVE_DISPENSATION: {
      bg: 'bg-amber-50/80 border-amber-200/90',
      iconBg: 'bg-amber-100 text-amber-800 border-amber-300',
      badge: 'bg-amber-100 text-amber-900 border-amber-300',
      label: 'Dérogation active',
      bar: 'bg-amber-500',
      pctText: 'text-amber-700'
    },
    BLOCKED: {
      bg: 'bg-rose-50/75 border-rose-200/90',
      iconBg: 'bg-rose-100 text-rose-700 border-rose-200',
      badge: 'bg-rose-100 text-rose-800 border-rose-300',
      label: !isFinancialCleared ? 'Arriérés à régler' : 'Décision requise',
      bar: 'bg-amber-500',
      pctText: 'text-rose-700'
    }
  };

  const hm = headerMeta[currentMode];
  const academicBadgeLabel =
    academicStatus === 'EXCELLENT_ADMIS' ? 'Admis (Mention)' :
    academicStatus === 'ADMIS' ? 'Admis' :
    academicStatus === 'NOTES_EN_ATTENTE' ? 'Notes en attente' :
    academicStatus === 'AJOURNE_RATTRAPAGE' ? 'Rattrapage' : 'Redoublement';

  const suggestedTarget = recommendedClass
    ? `${recommendedClass.name}${recommendedClass.level ? ` (${recommendedClass.level})` : ''}`
    : currentClassName || `${terminology.class} supérieure`;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
      {/* Compact Header Banner — Single Truthful Status */}
      <div className={`px-3.5 py-2.5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${hm.bg}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${hm.iconBg}`}>
            {isDispensationActive ? (
              <Unlock size={15} className="stroke-[2.5]" />
            ) : hasBlockingIssues ? (
              <Lock size={15} className="stroke-[2.5]" />
            ) : (
              <ShieldCheck size={15} className="stroke-[2.5]" />
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h3 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight truncate">
              Éligibilité & Prérequis
            </h3>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border whitespace-nowrap ${hm.badge}`}>
              {hm.label}
            </span>
          </div>
        </div>

        {/* Inline Progress Meter */}
        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-[11px] font-black tabular-nums whitespace-nowrap ${hm.pctText}`}>
            {completedStepsCount}/3 • {progressPercentage}%
          </span>
          <div className="w-20 sm:w-24 bg-white/80 border border-slate-200/70 rounded-full h-1.5 overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progressPercentage}%` }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className={`h-full rounded-full ${hm.bar}`}
            />
          </div>
        </div>
      </div>

      {/* Compact 3-Column Criteria Strip */}
      <div className="p-2.5 sm:p-3 grid grid-cols-1 md:grid-cols-3 gap-2">
        {/* 1. Quitus Financier */}
        <div className={`px-3 py-2.5 rounded-xl border flex flex-col justify-between gap-1 ${
          isFinancialCleared
            ? 'bg-emerald-50/40 border-emerald-200/80'
            : isDispensationActive
              ? 'bg-amber-50/40 border-amber-200/80'
              : 'bg-rose-50/45 border-rose-200/80'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-700">
              <Coins size={13} className={isFinancialCleared ? 'text-emerald-600' : isDispensationActive ? 'text-amber-600' : 'text-rose-600'} />
              1. Quitus
            </span>
            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border tabular-nums whitespace-nowrap ${
              isFinancialCleared
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : isDispensationActive
                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                  : 'bg-rose-100 text-rose-800 border-rose-200'
            }`}>
              {isFinancialCleared ? '0 HTG' : `${Math.round(studentDebt).toLocaleString('fr-FR')} HTG`}
            </span>
          </div>
          <p className={`text-[11px] font-semibold leading-snug ${
            isFinancialCleared ? 'text-emerald-800' : isDispensationActive ? 'text-amber-800' : 'text-rose-800'
          }`}>
            {isFinancialCleared
              ? 'Compte à jour.'
              : isDispensationActive
                ? 'Arriéré couvert par dérogation.'
                : 'Régularisation ou dérogation requise.'}
          </p>
        </div>

        {/* 2. Bilan Académique */}
        <div className={`px-3 py-2.5 rounded-xl border flex flex-col justify-between gap-1 ${
          isAcademicPass
            ? 'bg-emerald-50/40 border-emerald-200/80'
            : isAcademicPending
              ? 'bg-indigo-50/40 border-indigo-200/80'
              : isDispensationActive
                ? 'bg-amber-50/40 border-amber-200/80'
                : 'bg-rose-50/40 border-rose-200/80'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-700">
              <GraduationCap size={13} className={isAcademicPass ? 'text-emerald-600' : isAcademicPending ? 'text-indigo-600' : 'text-amber-600'} />
              2. Académique
            </span>
            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border whitespace-nowrap ${
              isAcademicPass
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : isAcademicPending
                  ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                  : 'bg-amber-100 text-amber-800 border-amber-200'
            }`}>
              {academicBadgeLabel}
            </span>
          </div>
          <p className="text-[11px] font-semibold text-slate-700 leading-snug truncate" title={suggestedTarget}>
            {isAcademicPending
              ? `Provisoire ok • → ${suggestedTarget}`
              : gradesCount > 0
                ? `Moy. ${averageGrade?.toFixed(2)}/${maxScale} • → ${suggestedTarget}`
                : `→ ${suggestedTarget}`}
          </p>
        </div>

        {/* 3. Dérogation Direction (Inline Toggle) */}
        <div className={`px-3 py-2.5 rounded-xl border flex flex-col justify-between gap-1 transition-colors ${
          isDispensationActive
            ? 'bg-amber-50/80 border-amber-300 ring-1 ring-amber-400/20'
            : 'bg-slate-50/70 border-slate-200/80'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-800">
              <Scale size={13} className={isDispensationActive ? 'text-amber-600' : 'text-slate-500'} />
              3. Dérogation
            </span>
            <label className="relative inline-flex items-center cursor-pointer shrink-0" aria-label="Activer la dérogation administrative">
              <input
                type="checkbox"
                checked={dispensation.enabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onDispensationChange({
                    ...dispensation,
                    enabled: checked,
                    reason: checked && !dispensation.reason ? PRESET_REASONS[dispensation.category] : dispensation.reason
                  });
                }}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-300 rounded-full peer peer-checked:after:translate-x-4 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-600"></div>
            </label>
          </div>
          <p className="text-[11px] font-semibold text-slate-600 leading-snug">
            {isDispensationActive
              ? 'Accord Direction actif (tracé).'
              : 'Lever un blocage si autorisé.'}
          </p>
        </div>
      </div>

      {/* Expandable Compact Dispensation Form */}
      <AnimatePresence>
        {dispensation.enabled && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden border-t border-amber-200/80 bg-amber-50/60"
          >
            <div className="p-3 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label className="text-[10px] font-black uppercase tracking-wider text-amber-950 block mb-1">
                    Catégorie <span className="text-rose-500">*</span>
                  </label>
                  <SelectPill
                    options={[
                      { value: 'FINANCIAL_ARRANGEMENT', label: 'Accord financier', badge: 'Financier' },
                      { value: 'ACADEMIC_PENDING', label: 'Notes en attente', badge: 'Académique' },
                      { value: 'COUNCIL_REPRIEVE', label: 'Repêchage Conseil', badge: 'Pédagogique' },
                      { value: 'DIRECTION_DECISION', label: 'Décision Direction', badge: 'Direction' },
                      { value: 'OTHER', label: 'Autre motif', badge: 'Divers' }
                    ]}
                    value={dispensation.category}
                    onChange={(val) => {
                      const cat = val as AdministrativeDispensation['category'];
                      onDispensationChange({
                        ...dispensation,
                        category: cat,
                        reason: PRESET_REASONS[cat]
                      });
                    }}
                    variant="field"
                    size="sm"
                    colorScheme="amber"
                    icon={Scale}
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="text-[10px] font-black uppercase tracking-wider text-amber-950 block mb-1">
                    Autorisé par
                  </label>
                  <input
                    type="text"
                    placeholder="Direction / Économe"
                    value={dispensation.author}
                    onChange={(e) => onDispensationChange({ ...dispensation, author: e.target.value })}
                    className="w-full text-xs font-semibold rounded-xl border border-amber-300 px-2.5 py-1.5 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="text-[10px] font-black uppercase tracking-wider text-amber-950 block mb-1">
                    Motif officiel <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Motif de la dérogation..."
                    value={dispensation.reason}
                    onChange={(e) => onDispensationChange({ ...dispensation, reason: e.target.value })}
                    className="w-full text-xs font-medium rounded-xl border border-amber-300 px-2.5 py-1.5 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[10.5px] text-amber-900 font-semibold">
                <UserCheck size={13} className="text-amber-700 shrink-0" />
                <span>Dérogation enregistrée dans le journal d'audit et sur le reçu.</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Non-blocking warning when student has arrears and dispensation is off */}
      {!isFinancialCleared && !isDispensationActive && (
        <div className="px-3 py-1.5 bg-rose-50/80 border-t border-rose-200/70 flex items-center gap-1.5 text-[10.5px] font-bold text-rose-800">
          <AlertTriangle size={12} className="text-rose-600 shrink-0" />
          <span>Activez la dérogation Direction ou régularisez les {Math.round(studentDebt).toLocaleString('fr-FR')} HTG avant de valider.</span>
        </div>
      )}
    </div>
  );
};
