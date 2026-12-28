import React, { useState, useEffect } from 'react';
import { supabase, isLocalDeploymentMode } from '../supabase';
import { useSchool } from '../contexts/SchoolContext';
import { UserProfile, StaffMember, PayrollPeriod, PayrollSlip, SalaryAdvance, UserRole } from '../types';
import { formatStudentName } from '../utils/formatters';
import { FluidLoadingState, SkeletonTable } from './SkeletonLoader';
import { SelectPill, SelectOption } from './SelectPill';
import { Terminology } from '../lib/terminology';
import { PayrollIntegrityAudit } from './PayrollIntegrityAudit';
import { PayrollAuditModal } from './PayrollAuditModal';
import { evaluatePayrollSensitivity } from '../utils/payrollSensitivity';
import { isAutonomousAccount, AUTONOMOUS_RESTRICTION_MESSAGE } from '../utils/autonomousAdminGuard';
import { DoubleRegardSubmitModal } from './DoubleRegardSubmitModal';
import { AuditLogger } from '../utils/auditLogger';
import {
  getAcademicYearScope,
  emitFinanceDataUpdated,
  sortAcademicYearsChronologically,
  isPayrollPeriodInAcademicYear,
  isPayrollSlipInAcademicYear
} from '../utils/academicYearScope';
import { canAccessAllCampuses, shouldIncludeUntaggedCampusRows } from '../utils/campusScope';
import { AcademicSessionPill } from './AcademicSessionPill';
import {
  fetchStaffYearRenewalState,
  evaluateStaffForAcademicYear,
  getContractDisplayInfo,
} from '../utils/staffReconduction';
import { StaffReconductionModal } from './StaffReconductionModal';
import { 
  Wallet, Calendar, CheckCircle, Clock, AlertCircle, 
  FileText, User, Plus, Search, DollarSign, Save, X,
  HandCoins, Check, Ban, Info, RefreshCcw, BarChart3, Trash2,
  Download, Building2, ChevronDown, ChevronUp, Award, Sparkles, Filter, Users, CheckCircle2,
  LayoutGrid, Table, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CreditCard,
  Zap, Landmark, ShieldCheck, AlertTriangle, UserCheck, UserX, CheckSquare, History, ShieldAlert,
  CalendarClock, Printer
} from 'lucide-react';

interface PayrollManagementViewProps {
  user: UserProfile;
}

const MONTHS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
];

const fmtPayrollHTG = (val: number | null | undefined): string =>
  Math.round(Number(val) || 0).toLocaleString('fr-FR');

const toLocalDayStart = (val: any): Date | null => {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
};

const formatShortDateFR = (val: any): string => {
  const d = toLocalDayStart(val);
  return d ? d.toLocaleDateString('fr-FR') : '—';
};

const getPeriodStatusMeta = (status?: string) => {
  if (status === 'DRAFT') {
    return { label: 'Brouillon', className: 'bg-slate-100 text-slate-700 border border-slate-200' };
  }
  if (status === 'VALIDATED') {
    return { label: 'Validée', className: 'bg-blue-50 text-blue-700 border border-blue-200' };
  }
  if (status === 'CLOSED') {
    return { label: 'Clôturée', className: 'bg-emerald-50 text-emerald-700 border border-emerald-200' };
  }
  return { label: status || '—', className: 'bg-slate-100 text-slate-700 border border-slate-200' };
};

interface StaffPayrollRowProps {
  member: StaffMember;
  slip?: PayrollSlip;
  memberAdvances?: SalaryAdvance[];
  onSave: (staffId: string, base: number, bonus: number, deduction: number) => void;
  onDelete?: (slip: PayrollSlip) => void;
  onShowAudit?: (slip: PayrollSlip, member: StaffMember) => void;
  campusName?: string;
  terminology?: Terminology;
  duplicateCount?: number;
}

const StaffPayrollCard: React.FC<StaffPayrollRowProps> = ({ member, slip, memberAdvances, onSave, onDelete, onShowAudit, campusName, terminology, duplicateCount }) => {
  const isPaid = slip?.status === 'PAID';
  const totalAdvanceAmount = (memberAdvances || []).filter(a => 
    !slip || !slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime()
  ).reduce((sum, a) => sum + a.amount, 0);

  const getInitialDeduction = () => {
    if (slip) return slip.deductions;
    const computedBase = member.calculated_base_salary ?? member.amount ?? 0;
    return Math.min(totalAdvanceAmount, computedBase);
  };

  const [base, setBase] = useState(slip?.base_salary ?? member.calculated_base_salary ?? member.amount ?? 0);
  const [bonus, setBonus] = useState(slip?.bonuses ?? 0);
  const [deduction, setDeduction] = useState(getInitialDeduction());
  const net = base + bonus - deduction;

  useEffect(() => {
    setBase(slip?.base_salary ?? member.calculated_base_salary ?? member.amount ?? 0);
    setBonus(slip?.bonuses ?? 0);
    setDeduction(getInitialDeduction());
  }, [slip, member.calculated_base_salary, member.amount, totalAdvanceAmount]);

  const isDisabled = isPaid || slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED';

  const roleLabel = (member.role?.toLowerCase().includes('prof') || member.role?.toLowerCase().includes('enseignant'))
    ? (terminology?.teacher || member.role)
    : member.role;

  return (
    <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="font-bold text-slate-900 text-sm">{formatStudentName(member.last_name, member.first_name).fullName}</h4>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            <span className="px-2 py-0.5 bg-slate-100 text-slate-900 text-xs font-bold rounded-lg border border-slate-200">
              {roleLabel}
            </span>
            {campusName && (
              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-200 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-indigo-500" />
                <span>{campusName}</span>
              </span>
            )}
            {duplicateCount && duplicateCount > 1 && (
              <span className="px-2 py-0.5 bg-rose-50 text-rose-700 text-xs font-black rounded-lg border border-rose-200 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-rose-600" />
                <span>Doublon ({duplicateCount} fiches)</span>
              </span>
            )}
            {(() => {
              const cInfo = getContractDisplayInfo(member);
              return (
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-lg ${cInfo.badgeClass}`}>
                  {cInfo.shortLabel}
                </span>
              );
            })()}
            {member.phone && <span className="text-xs font-semibold text-slate-700">• {member.phone}</span>}
          </div>
        </div>
        <div>
          {isPaid ? (
            <span className="inline-flex items-center gap-1 text-emerald-800 text-xs font-black bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
              <CheckCircle className="w-3.5 h-3.5" /> Payé
            </span>
          ) : slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED' ? (
            <span className="inline-flex items-center gap-1 text-slate-900 text-xs font-black bg-slate-100 border border-slate-300 px-2.5 py-1 rounded-full">
              <Check className="w-3.5 h-3.5" /> Validé
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50/80 p-3 rounded-xl border border-slate-200/80">
        <div>
          <label className="block text-[11px] font-black text-slate-950 uppercase tracking-tight mb-1">
            Salaire Base (HTG)
          </label>
          <div className="relative flex items-center">
            <input 
              type="number" 
              value={base}
              onChange={(e) => setBase(Number(e.target.value))}
              disabled={isDisabled}
              style={{ color: '#020617', WebkitTextFillColor: '#020617' }}
              className="w-full pr-9 pl-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-slate-950 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100 disabled:!text-slate-950 disabled:opacity-100 shadow-2xs text-xs sm:text-sm"
            />
            <span className="absolute right-2 text-[10px] font-black text-slate-900 pointer-events-none">HTG</span>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-black text-emerald-900 uppercase tracking-tight mb-1">
            Primes (HTG)
          </label>
          <div className="relative flex items-center">
            <input 
              type="number" 
              value={bonus}
              onChange={(e) => setBonus(Number(e.target.value))}
              disabled={isDisabled}
              style={{ color: '#065f46', WebkitTextFillColor: '#065f46' }}
              className="w-full pr-9 pl-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-emerald-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-slate-100 disabled:!text-emerald-800 disabled:opacity-100 shadow-2xs text-xs sm:text-sm"
            />
            <span className="absolute right-2 text-[10px] font-black text-emerald-800 pointer-events-none">HTG</span>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-black text-rose-900 uppercase tracking-tight mb-1">
            Déductions (HTG)
          </label>
          <div className="relative flex items-center">
            <input 
              type="number" 
              value={deduction}
              onChange={(e) => setDeduction(Number(e.target.value))}
              disabled={isDisabled || totalAdvanceAmount > 0}
              style={{ color: '#9f1239', WebkitTextFillColor: '#9f1239' }}
              className="w-full pr-9 pl-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-rose-800 bg-white focus:ring-2 focus:ring-rose-500 focus:border-rose-500 disabled:bg-slate-100 disabled:!text-rose-800 disabled:opacity-100 disabled:cursor-not-allowed shadow-2xs text-xs sm:text-sm"
            />
            <span className="absolute right-2 text-[10px] font-black text-rose-800 pointer-events-none">HTG</span>
          </div>
          {totalAdvanceAmount > 0 && !isPaid && slip?.period?.status === 'DRAFT' && (
            <span className="block text-[10px] font-bold px-1.5 py-0.5 mt-1 rounded border bg-amber-50 text-amber-900 border-amber-200">
              Inclut avances: {totalAdvanceAmount.toLocaleString()} HTG
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-slate-100">
        <div>
          <span className="text-[11px] font-black text-slate-800 uppercase tracking-wider block">Net à Payer</span>
          <span className="text-base font-black text-slate-950 tabular-nums">
            {net.toLocaleString()} <span className="text-xs font-black text-slate-900">HTG</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {slip && onShowAudit && (
            <button
              type="button"
              onClick={() => onShowAudit(slip, member)}
              className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl border border-slate-200 hover:border-indigo-200 transition-colors cursor-pointer shadow-2xs"
              title="Historique des modifications de cette fiche"
            >
              <History className="w-4 h-4" />
            </button>
          )}

          {!isDisabled && (
            <div className="flex items-center gap-2">
              {slip && onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(slip)}
                  className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors"
                  title="Supprimer la fiche"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onSave(member.id, base, bonus, deduction)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white hover:bg-blue-700 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{slip ? 'Mettre à jour' : 'Enregistrer'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const StaffPayrollRow: React.FC<StaffPayrollRowProps> = ({ member, slip, memberAdvances, onSave, onDelete, onShowAudit, campusName, terminology, duplicateCount }) => {
  const isPaid = slip?.status === 'PAID';
  
  const totalAdvanceAmount = (memberAdvances || []).filter(a => 
    !slip || !slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime()
  ).reduce((sum, a) => sum + a.amount, 0);

  const getInitialDeduction = () => {
    if (slip) return slip.deductions;
    const computedBase = member.calculated_base_salary ?? member.amount ?? 0;
    return Math.min(totalAdvanceAmount, computedBase);
  };

  // Local state for editing
  const [base, setBase] = useState(slip?.base_salary ?? member.calculated_base_salary ?? member.amount ?? 0);
  const [bonus, setBonus] = useState(slip?.bonuses ?? 0);
  const [deduction, setDeduction] = useState(getInitialDeduction());
  const net = base + bonus - deduction;

  // Sync state when slip changes
  useEffect(() => {
    setBase(slip?.base_salary ?? member.calculated_base_salary ?? member.amount ?? 0);
    setBonus(slip?.bonuses ?? 0);
    setDeduction(getInitialDeduction());
  }, [slip, member.calculated_base_salary, member.amount, totalAdvanceAmount]);

  const roleLabel = (member.role?.toLowerCase().includes('prof') || member.role?.toLowerCase().includes('enseignant'))
    ? (terminology?.teacher || member.role)
    : member.role;

  return (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-900">{formatStudentName(member.last_name, member.first_name).fullName}</span>
          {duplicateCount && duplicateCount > 1 && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
              <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
              Doublon ({duplicateCount})
            </span>
          )}
        </div>
        <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 flex-wrap">
          {campusName && (
            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200/80 flex items-center gap-1">
              <Building2 className="w-2.5 h-2.5 text-indigo-500" />
              <span>{campusName}</span>
            </span>
          )}
          {member.phone && <span>{member.phone}</span>}
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="font-bold text-slate-900">{roleLabel}</div>
        {(() => {
          const cInfo = getContractDisplayInfo(member);
          return (
            <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${cInfo.badgeClass}`}>
              {cInfo.shortLabel}
            </span>
          );
        })()}
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5 justify-end">
          <input 
            type="number" 
            value={base}
            onChange={(e) => setBase(Number(e.target.value))}
            disabled={isPaid || slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED'}
            style={{ color: '#020617', WebkitTextFillColor: '#020617' }}
            className="w-24 sm:w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-slate-950 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100 disabled:!text-slate-950 disabled:opacity-100 shadow-2xs text-xs sm:text-sm transition-all"
          />
          <span className="text-[11px] font-black text-slate-950 shrink-0">HTG</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center gap-1.5 justify-end">
          <input 
            type="number" 
            value={bonus}
            onChange={(e) => setBonus(Number(e.target.value))}
            disabled={isPaid || slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED'}
            style={{ color: '#065f46', WebkitTextFillColor: '#065f46' }}
            className="w-24 sm:w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-emerald-800 bg-white focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-slate-100 disabled:!text-emerald-800 disabled:opacity-100 shadow-2xs text-xs sm:text-sm transition-all"
          />
          <span className="text-[11px] font-black text-emerald-800 shrink-0">HTG</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 justify-end">
            <input 
              type="number" 
              value={deduction}
              onChange={(e) => setDeduction(Number(e.target.value))}
              disabled={isPaid || slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED' || totalAdvanceAmount > 0}
              style={{ color: '#9f1239', WebkitTextFillColor: '#9f1239' }}
              className="w-24 sm:w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-right font-black text-rose-800 bg-white focus:ring-2 focus:ring-rose-500 focus:border-rose-500 disabled:bg-slate-100 disabled:!text-rose-800 disabled:opacity-100 disabled:cursor-not-allowed shadow-2xs text-xs sm:text-sm transition-all"
            />
            <span className="text-[11px] font-black text-rose-800 shrink-0">HTG</span>
          </div>
          {totalAdvanceAmount > 0 && !isPaid && slip?.period?.status === 'DRAFT' && (
            <div className="flex flex-col gap-1 mt-1">
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-200">
                Inclut {memberAdvances?.length === 1 ? 'avance' : 'avances'}: {totalAdvanceAmount.toLocaleString()}
              </span>
            </div>
          )}
        </div>
      </td>
      <td className="px-4 py-3 font-extrabold text-slate-950 text-right tabular-nums text-xs sm:text-sm">
        {net.toLocaleString()} <span className="text-[11px] font-black text-slate-900">HTG</span>
      </td>
      <td className="px-4 py-3 text-right">
        {isPaid ? (
          <div className="flex items-center justify-end gap-1.5">
            {slip && onShowAudit && (
              <button
                type="button"
                onClick={() => onShowAudit(slip, member)}
                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100"
                title="Historique des modifications de cette fiche"
              >
                <History className="w-4 h-4" />
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-emerald-800 text-xs font-bold bg-emerald-50 px-2 py-1 rounded-full border border-emerald-200">
              <CheckCircle className="w-3 h-3" /> Payé
            </span>
          </div>
        ) : slip?.period?.status === 'VALIDATED' || slip?.period?.status === 'CLOSED' ? (
          <div className="flex items-center justify-end gap-1.5">
            {slip && onShowAudit && (
              <button
                type="button"
                onClick={() => onShowAudit(slip, member)}
                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100"
                title="Historique des modifications de cette fiche"
              >
                <History className="w-4 h-4" />
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-slate-800 text-xs font-bold bg-slate-100 px-2 py-1 rounded-full border border-slate-300">
              <Check className="w-3 h-3" /> Validé
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-1.5">
            {slip && onShowAudit && (
              <button
                type="button"
                onClick={() => onShowAudit(slip, member)}
                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100"
                title="Historique des modifications de cette fiche"
              >
                <History className="w-4 h-4" />
              </button>
            )}
            {slip && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(slip)}
                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                title="Supprimer la fiche"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSave(member.id, base, bonus, deduction)}
              className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg text-sm font-bold transition-colors cursor-pointer shadow-2xs"
            >
              <Save className="w-4 h-4" />
              {slip ? 'Mettre à jour' : 'Enregistrer'}
            </button>
          </div>
        )}
      </td>
    </tr>
  );
};

const PayrollManagementView: React.FC<PayrollManagementViewProps> = ({ user }) => {
  const { school, currentCampusId, setCurrentCampusId, campuses, terminology, activeAcademicYear, selectedAcademicYear } = useSchool();
  const hasMultipleCampuses = Boolean((school?.has_multi_campus || (campuses && campuses.length > 1)) && campuses && campuses.length > 0);

  // RBAC : Identification des privilèges
  const isSuperUser = Boolean(
    user.is_super_admin || 
    user.role === UserRole.SUPER_ADMIN || 
    (user.role as any) === 'SUPER_ADMIN'
  );

  // Un administrateur d'annexe est rattaché à une annexe non-principale ET n'a pas les droits globaux/Siège Social
  const isAnnexeAdmin = Boolean(user.campus_id && !canAccessAllCampuses(user, campuses));

  const [selectedCampusFilter, setSelectedCampusFilter] = useState<string>(() => {
    if (isAnnexeAdmin && user.campus_id) return user.campus_id;
    if (currentCampusId && currentCampusId !== 'GLOBAL') return currentCampusId;
    return user.campus_id || 'ALL';
  });

  const effectiveCampusId = isAnnexeAdmin && user.campus_id 
    ? user.campus_id 
    : (!selectedCampusFilter || selectedCampusFilter === 'ALL' || selectedCampusFilter === 'all' || selectedCampusFilter === 'GLOBAL' ? null : selectedCampusFilter);

  const includeUntaggedCampus = shouldIncludeUntaggedCampusRows(effectiveCampusId, campuses);

  const [newPeriodCampusId, setNewPeriodCampusId] = useState<string>(() => {
    if (isAnnexeAdmin && user.campus_id) return user.campus_id;
    return 'ALL';
  });

  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>('all');
  const hasInitializedYearRef = React.useRef(false);

  const getCampusName = (campusId?: string | null, staffMember?: StaffMember | null) => {
    const cId = campusId || staffMember?.campus_id;
    if (!cId) return 'Toutes les Annexes';
    const found = campuses?.find(c => c.id === cId);
    return found ? found.name : 'Annexe';
  };

  const isSlipInCampus = (s: PayrollSlip, campusId: string | null) => {
    if (!campusId) return true;
    if (s.campus_id) return s.campus_id === campusId;
    if (s.staff?.campus_id) return s.staff.campus_id === campusId;
    return includeUntaggedCampus;
  };

  const [activeTab, setActiveTab] = useState<'periods' | 'preparation' | 'arrears' | 'history' | 'advances' | 'reports' | 'audit'>('periods');
  const [loading, setLoading] = useState(true);

  // États pour le modal d'audit ciblé ou global
  const [showPayrollAuditModal, setShowPayrollAuditModal] = useState<boolean>(false);
  const [auditTargetSlip, setAuditTargetSlip] = useState<PayrollSlip | null>(null);
  const [auditTargetStaff, setAuditTargetStaff] = useState<StaffMember | null>(null);

  const handleOpenAuditForSlip = (slip: PayrollSlip, staffMember?: StaffMember | null) => {
    setAuditTargetSlip(slip);
    setAuditTargetStaff(staffMember || staff.find(s => s.id === slip.staff_id) || (slip.staff as StaffMember) || null);
    setShowPayrollAuditModal(true);
  };

  const handleOpenGlobalAudit = () => {
    setAuditTargetSlip(null);
    setAuditTargetStaff(null);
    setShowPayrollAuditModal(true);
  };

  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [allSchoolStaff, setAllSchoolStaff] = useState<StaffMember[]>([]);
  const [isReconductionModalOpen, setIsReconductionModalOpen] = useState(false);
  const [pendingReconductionCount, setPendingReconductionCount] = useState(0);
  const [academicYearsCount, setAcademicYearsCount] = useState(0);
  const [preparationStatusFilter, setPreparationStatusFilter] = useState<'ALL' | 'PREPARED' | 'MISSING' | 'DUPLICATE'>('ALL');
  const [advanceStatusFilter, setAdvanceStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'PAID' | 'DEDUCTED' | 'REJECTED'>('ALL');
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [slips, setSlips] = useState<PayrollSlip[]>([]);
  const [advances, setAdvances] = useState<SalaryAdvance[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedPeriodId, setExpandedPeriodId] = useState<string | null>(null);
  const [periodSearchTerm, setPeriodSearchTerm] = useState<string>('');
  const [toast, setToast] = useState<{message: string, type: 'success'|'error'} | null>(null);

  // Alertes sensibles récentes et écoute des notifications temps réel
  const [recentSensitiveAlerts, setRecentSensitiveAlerts] = useState<any[]>([]);
  const [isAlertsBannerDismissed, setIsAlertsBannerDismissed] = useState<boolean>(false);

  const fetchRecentSensitiveAlerts = async () => {
    if (!user.school_id) return;
    try {
      const { data } = await supabase
        .from('audit_logs')
        .select(`
          id,
          action,
          entity_type,
          entity_id,
          details,
          created_at,
          profiles:user_id(full_name, email, role)
        `)
        .eq('school_id', user.school_id)
        .order('created_at', { ascending: false })
        .limit(100);

      const sensitiveLogs = (data || []).filter((log: any) => {
        const d = log.details || {};
        const isPayroll = d.type?.includes('payroll') || log.entity_type === 'payroll_slip' || log.action?.includes('PAYROLL');
        if (!isPayroll) return false;

        // RBAC : Pour un administrateur d'annexe, filtrer les alertes d'autres annexes
        if (isAnnexeAdmin && user.campus_id) {
          const logCampusId = d.campus_id || log.campus_id;
          if (logCampusId && logCampusId !== user.campus_id) {
            return false;
          }
        }

        return d.is_sensitive === true || log.action === 'PAYROLL_SENSITIVE_UPDATE' || (log.action === 'PAYROLL_DELETE' && d.is_sensitive);
      });
      setRecentSensitiveAlerts(sensitiveLogs);
    } catch (e) {
      console.warn("Erreur chargement alertes sensibles:", e);
    }
  };

  useEffect(() => {
    fetchRecentSensitiveAlerts();

    const handleAlertReceived = () => {
      fetchRecentSensitiveAlerts();
    };

    const handleOpenTargetAudit = (e: any) => {
      const detail = e.detail || {};
      // RBAC : Si l'alerte cible une autre annexe et l'utilisateur est admin d'annexe, ignorer l'ouverture
      if (isAnnexeAdmin && user.campus_id && detail.campusId && detail.campusId !== user.campus_id) {
        return;
      }
      const targetSlip = slips.find(s => s.id === detail.slipId) || null;
      const targetMember = staff.find(s => s.id === detail.staffId) || targetSlip?.staff || null;
      if (targetSlip) {
        handleOpenAuditForSlip(targetSlip, targetMember as StaffMember);
      } else {
        setAuditTargetSlip(null);
        setAuditTargetStaff(targetMember as StaffMember);
        setShowPayrollAuditModal(true);
      }
    };

    window.addEventListener('edunova-sensitive-payroll-alert', handleAlertReceived);
    window.addEventListener('open-target-payroll-audit', handleOpenTargetAudit);

    return () => {
      window.removeEventListener('edunova-sensitive-payroll-alert', handleAlertReceived);
      window.removeEventListener('open-target-payroll-audit', handleOpenTargetAudit);
    };
  }, [user.school_id, slips, staff]);

  // États modernes pour la section Arriérés & Paiements (Vue Tableau & Cartes)
  const [arrearsViewMode, setArrearsViewMode] = useState<'cards' | 'table'>('table');
  const [arrearsRoleFilter, setArrearsRoleFilter] = useState<string>('ALL');
  const [arrearsPeriodFilter, setArrearsPeriodFilter] = useState<string>('ALL');
  const [arrearsSortBy, setArrearsSortBy] = useState<'amount-desc' | 'amount-asc' | 'name-asc'>('amount-desc');
  const [arrearsCurrentPage, setArrearsCurrentPage] = useState<number>(1);
  const [arrearsItemsPerPage, setArrearsItemsPerPage] = useState<number>(10);

  // États modernes pour la section Historique des Paiements
  const [historyCurrentPage, setHistoryCurrentPage] = useState<number>(1);
  const [historyItemsPerPage, setHistoryItemsPerPage] = useState<number>(10);
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<string>('ALL');
  const [historyMethodFilter, setHistoryMethodFilter] = useState<string>('ALL');
  const [historySortBy, setHistorySortBy] = useState<'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'name-asc'>('date-desc');

  // Modal specific states
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState(false);

  const showToast = (message: string, type: 'success'|'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Modals state
  const [showPeriodModal, setShowPeriodModal] = useState(false);
  const [newPeriodMonth, setNewPeriodMonth] = useState(new Date().getMonth() + 1);
  const [newPeriodYear, setNewPeriodYear] = useState(new Date().getFullYear());

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedSlip, setSelectedSlip] = useState<PayrollSlip | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('Espèces');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentBank, setPaymentBank] = useState('');
  const [paymentRefNumber, setPaymentRefNumber] = useState('');
  const [paymentRefError, setPaymentRefError] = useState<string | null>(null);
  const [isCheckingPaymentRef, setIsCheckingPaymentRef] = useState(false);

  const [showAdvancePaymentModal, setShowAdvancePaymentModal] = useState(false);
  const [selectedAdvance, setSelectedAdvance] = useState<SalaryAdvance | null>(null);
  const [advancePaymentMethod, setAdvancePaymentMethod] = useState('Espèces');
  const [advancePaymentNotes, setAdvancePaymentNotes] = useState('');
  const [advancePaymentBank, setAdvancePaymentBank] = useState('');
  const [advancePaymentRefNumber, setAdvancePaymentRefNumber] = useState('');
  const [advancePaymentRefError, setAdvancePaymentRefError] = useState<string | null>(null);
  const [isCheckingAdvanceRef, setIsCheckingAdvanceRef] = useState(false);
  const [globalSettings, setGlobalSettings] = useState<any>(null);


  // Advances state
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceStaffId, setAdvanceStaffId] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState(0);
  const [advanceReason, setAdvanceReason] = useState('');

  const [periodToDelete, setPeriodToDelete] = useState<PayrollPeriod | null>(null);
  const [slipToDelete, setSlipToDelete] = useState<PayrollSlip | null>(null);
  const [expertAdvanceData, setExpertAdvanceData] = useState<{
    staff: StaffMember;
    slip?: PayrollSlip;
    advances: SalaryAdvance[];
  } | null>(null);

  const [doubleRegardModal, setDoubleRegardModal] = useState<{
    isOpen: boolean;
    title: string;
    actionType: any;
    description: string;
    targetEntityType: string;
    targetEntityId?: string | null;
    payload: Record<string, any>;
  }>({
    isOpen: false,
    title: '',
    actionType: 'UPDATE_PAYROLL',
    description: '',
    targetEntityType: 'payroll_slip',
    payload: {}
  });

  const canValidate = ['SUPER_ADMIN', 'SCHOOL_ADMIN', 'DIRECTOR', 'ACCOUNTANT'].includes(user.role);

  // Options harmonisées pour les sélecteurs de style 'pillule' (MonCash masqué en Mode Local / LAN)
  const payrollPaymentMethodOptions: SelectOption[] = React.useMemo(() => {
    const localMode = isLocalDeploymentMode();
    const base: SelectOption[] = [
      { value: 'Espèces', label: 'Cash / Espèces', icon: CreditCard },
      { value: 'Virement', label: 'Dépôt Bancaire / Virement', icon: Building2 },
      { value: 'MonCash', label: 'MonCash (Digicel)', icon: Zap },
      { value: 'Chèque', label: 'Chèque Bancaire', icon: Landmark },
    ];
    return localMode ? base.filter(o => o.value !== 'MonCash') : base;
  }, []);

  const bankOptions: SelectOption[] = React.useMemo(() => {
    if (globalSettings?.banks && Array.isArray(globalSettings.banks) && globalSettings.banks.length > 0) {
      return globalSettings.banks.map((b: string) => ({
        value: b,
        label: b,
        icon: Building2
      }));
    }
    return [
      { value: 'Unibank', label: 'Unibank', icon: Building2 },
      { value: 'Sogebank', label: 'Sogebank', icon: Building2 },
      { value: 'BNC', label: 'BNC', icon: Building2 },
      { value: 'BUH', label: 'BUH', icon: Building2 },
      { value: 'Capital Bank', label: 'Capital Bank', icon: Building2 }
    ];
  }, [globalSettings?.banks]);

  const monthOptions: SelectOption[] = React.useMemo(() => 
    MONTHS.map((m, i) => ({
      value: String(i + 1),
      label: m,
      icon: Calendar
    })),
  []);

  const advanceStaffOptions: SelectOption[] = React.useMemo(() => 
    staff.map(s => ({
      value: s.id,
      label: `${formatStudentName(s.last_name, s.first_name).fullName} (${s.role})`,
      icon: User
    })),
  [staff]);

  const verifyPayrollReference = async (ref: string, isAdvance: boolean = false, currentBank: string = '') => {
    if (!ref || !user?.school_id || ((!isAdvance && paymentMethod !== 'Chèque') || (isAdvance && advancePaymentMethod !== 'Chèque'))) {
      isAdvance ? setAdvancePaymentRefError(null) : setPaymentRefError(null);
      return;
    }
    isAdvance ? setIsCheckingAdvanceRef(true) : setIsCheckingPaymentRef(true);
    
    try {
      const searchPattern = `%${ref}%`;
      // Check payroll slips
      const { data: slipsData } = await supabase
        .from('payroll_slips')
        .select('id, notes')
        .eq('school_id', user.school_id)
        .eq('payment_method', 'Chèque')
        .ilike('notes', searchPattern)
        .limit(1);

      // Check salary advances
      const { data: advanceData } = await supabase
        .from('salary_advances')
        .select('id, notes')
        .eq('school_id', user.school_id)
        .eq('payment_method', 'Chèque')
        .ilike('notes', searchPattern)
        .limit(1);

      // Simple case-insensitive verification
      const isDuplicateSlip = slipsData && slipsData.some(s => s.notes?.toUpperCase().includes(ref.toUpperCase()) && (!currentBank || s.notes?.toUpperCase().includes(currentBank.toUpperCase())));
      const isDuplicateAdvance = advanceData && advanceData.some(s => s.notes?.toUpperCase().includes(ref.toUpperCase()) && (!currentBank || s.notes?.toUpperCase().includes(currentBank.toUpperCase())));

      if (isDuplicateSlip || isDuplicateAdvance) {
        const msg = `Ce numéro de chèque existe déjà ${isDuplicateSlip ? 'pour un paiement de paie' : 'pour une avance'} avec cette banque.`;
        isAdvance ? setAdvancePaymentRefError(msg) : setPaymentRefError(msg);
      } else {
        isAdvance ? setAdvancePaymentRefError(null) : setPaymentRefError(null);
      }
    } catch (e) {
      console.error(e);
    } finally {
      isAdvance ? setIsCheckingAdvanceRef(false) : setIsCheckingPaymentRef(false);
    }
  };


  useEffect(() => {
    if (isAnnexeAdmin && user.campus_id) {
      setSelectedCampusFilter(user.campus_id);
    } else if (!isAnnexeAdmin) {
      if (currentCampusId && currentCampusId !== 'GLOBAL' && currentCampusId !== 'ALL') {
        setSelectedCampusFilter(currentCampusId);
      } else {
        setSelectedCampusFilter('ALL');
      }
    }
  }, [user.campus_id, isAnnexeAdmin, currentCampusId]);

  useEffect(() => {
    // Clear the selected period when switching campuses to avoid displaying a period from another campus
    setSelectedPeriodId('');
    fetchData();
    setSearchTerm('');
    setArrearsCurrentPage(1);
    setHistoryCurrentPage(1);
  }, [user.school_id, effectiveCampusId, selectedYearId]);

  useEffect(() => {
    if (selectedPeriodId) {
      fetchData();
    }
  }, [selectedPeriodId]);

  useEffect(() => {
    const handleYearUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user.school_id && detail.schoolId !== user.school_id) return;
      fetchData();
    };
    window.addEventListener('edunova_academic_year_updated', handleYearUpdated);
    return () => window.removeEventListener('edunova_academic_year_updated', handleYearUpdated);
  }, [user.school_id, effectiveCampusId, selectedAcademicYear?.id, activeAcademicYear?.id]);

  const fetchData = async () => {
    if (!user.school_id) return;
    setLoading(true);
    try {
      const { data: schoolData } = await supabase.from('schools').select('global_settings').eq('id', user.school_id).single();
      if (schoolData) setGlobalSettings(schoolData.global_settings);

      // 1. Fetch Staff (All active staff for whole school or restricted to annexe if annexe admin)
      let staffQuery = supabase
        .from('staff')
        .select('*')
        .eq('school_id', user.school_id)
        .eq('status', 'Actif')
        .order('last_name');

      if (isAnnexeAdmin && user.campus_id) {
        staffQuery = staffQuery.eq('campus_id', user.campus_id);
      }

      const { data: allStaffData, error: staffError } = await staffQuery;
      if (staffError) throw staffError;

      // Fetch academic years with chronological fields
      const { data: years } = await supabase.from('academic_years').select('*').eq('school_id', user.school_id);
      const sortedYears = sortAcademicYearsChronologically(years || []);
      setAcademicYears(sortedYears);
      setAcademicYearsCount(sortedYears.length);

      let effectiveSelectedYearId = selectedYearId;
      if (!hasInitializedYearRef.current) {
        hasInitializedYearRef.current = true;
        const initYear =
          (selectedAcademicYear && sortedYears.find(y => y.id === selectedAcademicYear.id)) ||
          (activeAcademicYear && sortedYears.find(y => y.id === activeAcademicYear.id)) ||
          sortedYears.find(y => y.is_active || y.status === 'ACTIVE') ||
          sortedYears[0];
        if (initYear) {
          effectiveSelectedYearId = initYear.id;
          setSelectedYearId(initYear.id);
        }
      }

      const activeYear =
        (effectiveSelectedYearId !== 'all' ? sortedYears.find(y => y.id === effectiveSelectedYearId) : null) ||
        (selectedAcademicYear && sortedYears.find(y => y.id === selectedAcademicYear.id)) ||
        (activeAcademicYear && sortedYears.find(y => y.id === activeAcademicYear.id)) ||
        sortedYears.find(y => y.is_active || y.status === 'ACTIVE') ||
        sortedYears[0];
      const yearScope = activeYear ? getAcademicYearScope(sortedYears, activeYear) : null;

      // Fetch all assignments for school to detect prior-year teaching roles & isolate target year hours
      const { data: allAssignmentsData } = await supabase
        .from('staff_assignments')
        .select('id, staff_id, duration_hours, hourly_rate, academic_year_id')
        .eq('school_id', user.school_id);

      const renewalState = activeYear
        ? await fetchStaffYearRenewalState(user.school_id, activeYear.id, schoolData?.global_settings || (school as any)?.global_settings)
        : { renewedStaffIds: new Set<string>(), nonRenewedStaffIds: new Set<string>() };

      const targetSlipsStaffRes = activeYear
        ? await supabase.from('payroll_slips').select('staff_id').eq('school_id', user.school_id).eq('academic_year_id', activeYear.id)
        : { data: [] as any[] };

      const allSchoolAssignments = allAssignmentsData || [];
      const activeAssignments = activeYear && yearScope
        ? allSchoolAssignments.filter(a => a.academic_year_id === activeYear.id || (yearScope.allowUntaggedLegacy && !a.academic_year_id))
        : allSchoolAssignments;

      const otherYearAssignedStaffIds = new Set<string>(
        activeYear
          ? allSchoolAssignments
              .filter(a => a.academic_year_id && a.academic_year_id !== activeYear.id)
              .map(a => a.staff_id)
              .filter(Boolean)
          : []
      );

      const staffIdsWithTargetSlips = new Set<string>(
        (targetSlipsStaffRes?.data || []).map((sl: any) => sl.staff_id).filter(Boolean)
      );

      let awaitingCount = 0;
      const allStaffWithCalculatedSalary = (allStaffData || [])
        .filter(member => {
          const memberTargetAssignments = activeAssignments.filter(a => a.staff_id === member.id);
          if (activeYear && yearScope) {
            const evaluated = evaluateStaffForAcademicYear({
              member,
              memberTargetAssignments,
              hadOtherYearCourses: otherYearAssignedStaffIds.has(member.id),
              targetYear: activeYear,
              yearScope,
              renewalState,
              staffIdsWithTargetSlips,
              schoolId: user.school_id,
            });
            if (!evaluated.eligibleForPayroll) {
              if (evaluated.awaitingReconduction) awaitingCount += 1;
              return false;
            }
            return true;
          }
          const isTeacher = member.role?.toLowerCase().includes('prof') || member.role?.toLowerCase().includes('enseignant') || member.role?.toLowerCase().includes('teacher');
          if (isTeacher && memberTargetAssignments.length === 0) return false;
          return true;
        })
        .map(member => {
          const memberAssignments = activeAssignments.filter(a => a.staff_id === member.id);
          const teachingSalary = memberAssignments.reduce((sum, a) => {
            const rate = a.hourly_rate || (member.pay_type === 'Horaire' ? (member.amount || 0) : 0);
            return sum + (a.duration_hours * rate * 4);
          }, 0);
          const fixedSalary = member.pay_type === 'Fixe' ? (member.amount || 0) : 0;
          const calculated_base_salary = fixedSalary + teachingSalary;
          return { ...member, calculated_base_salary };
        });

      setPendingReconductionCount(awaitingCount);

      setAllSchoolStaff(isAnnexeAdmin && user.campus_id
        ? allStaffWithCalculatedSalary.filter(s => s.campus_id === user.campus_id)
        : allStaffWithCalculatedSalary
      );

      const activeCampusId = effectiveCampusId;
      const staffForCurrentView = activeCampusId 
        ? allStaffWithCalculatedSalary.filter(s => s.campus_id === activeCampusId)
        : allStaffWithCalculatedSalary;

      setStaff(staffForCurrentView);

      // 2. Fetch Periods
      let periodsQuery = supabase
        .from('payroll_periods')
        .select('*')
        .eq('school_id', user.school_id);
      
      if (isAnnexeAdmin && user.campus_id) {
        periodsQuery = includeUntaggedCampus
          ? periodsQuery.or(`campus_id.eq.${user.campus_id},campus_id.is.null`)
          : periodsQuery.eq('campus_id', user.campus_id);
      } else if (activeCampusId) {
        periodsQuery = includeUntaggedCampus
          ? periodsQuery.or(`campus_id.is.null,campus_id.eq.${activeCampusId}`)
          : periodsQuery.eq('campus_id', activeCampusId);
      }
      
      const { data: periodsData, error: periodsError } = await periodsQuery
        .order('year', { ascending: false })
        .order('month', { ascending: false });
      
      // If table doesn't exist yet, it will throw an error. We catch it gracefully.
      if (periodsError) {
        if (periodsError.code === '42P01') {
          console.warn("Payroll tables not created yet.");
          setPeriods([]);
          setSlips([]);
          setLoading(false);
          return;
        }
        throw periodsError;
      }
      setPeriods(periodsData || []);
      
      // Automatically select the most recent period if none is selected or if the selected one is not valid for this campus
      if (periodsData && periodsData.length > 0) {
        if (!selectedPeriodId || !periodsData.some(p => p.id === selectedPeriodId)) {
          setSelectedPeriodId(periodsData[0].id);
        }
      } else {
        setSelectedPeriodId('');
      }

      // 3. Fetch Slips (guard empty periodIds & enforce school_id multi-tenant filter)
      const fetchedPeriodIds = (periodsData || []).map(p => p.id).filter(Boolean);
      let slipsResult: any[] = [];
      if (fetchedPeriodIds.length > 0) {
        let slipsQuery = supabase
          .from('payroll_slips')
          .select(`
            *,
            staff:staff(*),
            period:payroll_periods(*),
            paid_by_user:profiles!payroll_slips_paid_by_fkey(*)
          `)
          .eq('school_id', user.school_id)
          .in('period_id', fetchedPeriodIds);

        if (isAnnexeAdmin && user.campus_id) {
          slipsQuery = includeUntaggedCampus
            ? slipsQuery.or(`campus_id.eq.${user.campus_id},campus_id.is.null`)
            : slipsQuery.eq('campus_id', user.campus_id);
        } else if (activeCampusId) {
          slipsQuery = includeUntaggedCampus
            ? slipsQuery.or(`campus_id.is.null,campus_id.eq.${activeCampusId}`)
            : slipsQuery.eq('campus_id', activeCampusId);
        }

        const { data: slipsData, error: slipsError } = await slipsQuery;
        if (slipsError) throw slipsError;

        slipsResult = slipsData || [];
        if (activeCampusId) {
          slipsResult = slipsResult.filter(s =>
            s.campus_id === activeCampusId ||
            (!s.campus_id && (s.staff?.campus_id === activeCampusId || (includeUntaggedCampus && !s.staff?.campus_id)))
          );
        }
      }
      setSlips(slipsResult);

      // 4. Fetch Advances
      let advancesQuery = supabase
        .from('salary_advances')
        .select(`
          *,
          staff:staff(*),
          approved_by_user:profiles!salary_advances_approved_by_fkey(*),
          deduction_period:payroll_periods(*)
        `)
        .eq('school_id', user.school_id)
        .order('created_at', { ascending: false });
      
      if (isAnnexeAdmin && user.campus_id) {
        advancesQuery = includeUntaggedCampus
          ? advancesQuery.or(`campus_id.eq.${user.campus_id},campus_id.is.null`)
          : advancesQuery.eq('campus_id', user.campus_id);
      } else if (activeCampusId) {
        advancesQuery = includeUntaggedCampus
          ? advancesQuery.or(`campus_id.is.null,campus_id.eq.${activeCampusId}`)
          : advancesQuery.eq('campus_id', activeCampusId);
      }

      const { data: advancesData, error: advancesError } = await advancesQuery;
      if (advancesError && advancesError.code !== '42P01') throw advancesError;
      
      let advancesFiltered = advancesData || [];
      if (activeCampusId) {
        advancesFiltered = advancesFiltered.filter(adv =>
          adv.campus_id === activeCampusId ||
          (!adv.campus_id && (adv.staff?.campus_id === activeCampusId || (includeUntaggedCampus && !adv.staff?.campus_id)))
        );
      }
      setAdvances(advancesFiltered);

    } catch (error) {
      console.error("Error fetching payroll data:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user.school_id) return;
    
    setModalLoading(true);
    setModalError(null);
    try {
      const targetCampus = isAnnexeAdmin && user.campus_id 
        ? user.campus_id 
        : (newPeriodCampusId !== 'ALL' ? newPeriodCampusId : (user.campus_id || null));

      const { data, error } = await supabase
        .from('payroll_periods')
        .insert([{
          school_id: user.school_id,
          campus_id: targetCampus,
          month: newPeriodMonth,
          year: newPeriodYear,
          status: 'DRAFT'
        }])
        .select()
        .single();

      if (error) throw error;
      
      setPeriods([data, ...periods]);
      setSelectedPeriodId(data.id);
      emitFinanceDataUpdated(user.school_id);
      setModalSuccess(true);
      
      // We don't close immediately to let the user see the success
      setTimeout(() => {
        setShowPeriodModal(false);
        setModalSuccess(false);
        setActiveTab('preparation');
      }, 1500);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'staff',
        entity_id: data.id,
        details: { 
          type: 'payroll_period',
          period: `${MONTHS[newPeriodMonth - 1]} ${newPeriodYear}`,
          campus_id: targetCampus,
          campus_name: getCampusName(targetCampus)
        }
      });
    } catch (error: any) {
      console.error("Error creating period:", error);
      if (error.code === '23505') {
        setModalError("Une période de paie existe déjà pour ce mois et cette année.");
      } else {
        setModalError(error.message || "Erreur lors de la création de la période.");
      }
    } finally {
      setModalLoading(false);
    }
  };

  const handleUpdatePeriodStatus = async (periodId: string, status: 'DRAFT' | 'VALIDATED' | 'CLOSED') => {
    try {
      const targetPeriod = periods.find(p => p.id === periodId);

      // RBAC : Vérifier si l'admin d'annexe a le droit d'altérer cette période
      if (isAnnexeAdmin && user.campus_id && targetPeriod?.campus_id && targetPeriod.campus_id !== user.campus_id) {
        showToast("Accès refusé : Cette période appartient à une autre annexe.", 'error');
        return;
      }

      const { error } = await supabase
        .from('payroll_periods')
        .update({ status })
        .eq('id', periodId);

      if (error) throw error;
      setPeriods(periods.map(p => p.id === periodId ? { ...p, status } : p));
      showToast(`Période marquée comme ${status === 'VALIDATED' ? 'validée' : status === 'CLOSED' ? 'clôturée' : 'brouillon'}.`);

      // Audit log
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'payroll_period',
        entity_id: periodId,
        details: { 
          type: 'payroll_period',
          action_type: 'PERIOD_STATUS_UPDATED',
          status: status,
          period_id: periodId,
          period_name: targetPeriod ? getPeriodName(targetPeriod) : 'Période',
          admin_name: user.full_name,
          admin_email: user.email,
          admin_role: user.role,
          summary: `Statut de la période ${targetPeriod ? getPeriodName(targetPeriod) : ''} changé en "${status}" par ${user.full_name} (${user.role})`
        }
      });
    } catch (error: any) {
      console.error("Error updating period status:", error);
      showToast("Erreur lors de la mise à jour du statut.", 'error');
    }
  };

  const handleDeletePeriod = async () => {
    if (!periodToDelete) return;
    
    if (isAutonomousAccount(user)) {
      setDoubleRegardModal({
        isOpen: true,
        title: `Suppression de la période de paie : ${getPeriodName(periodToDelete)}`,
        actionType: 'DELETE_PAYROLL_PERIOD',
        description: `Demande de suppression définitive de la période de paie "${getPeriodName(periodToDelete)}" et des fiches associées.\nEn tant qu'opérateur en mode autonome, cette action sensible est soumise au Double Regard pour validation par un Administrateur certifié RH.`,
        targetEntityType: 'payroll_period',
        targetEntityId: periodToDelete.id,
        payload: {
          periodId: periodToDelete.id,
          month: periodToDelete.month,
          year: periodToDelete.year,
          periodName: getPeriodName(periodToDelete)
        }
      });
      setPeriodToDelete(null);
      return;
    }

    const periodId = periodToDelete.id;
    
    setLoading(true);
    try {
      // 1. Reset advances linked to this period for current campus staff
      const activeStaffIds = staff.map(s => s.id);
      let advancesResetQuery = supabase
        .from('salary_advances')
        .update({ 
          status: 'PAID', 
          deduction_period_id: null 
        })
        .eq('deduction_period_id', periodId);
      
      if (effectiveCampusId && activeStaffIds.length > 0) {
        advancesResetQuery = advancesResetQuery.in('staff_id', activeStaffIds);
      }
      const { error: resetError } = await advancesResetQuery;
      if (resetError) throw resetError;

      // 2. Delete slips for the current campus only (or all if no campus selected)
      let slipsDeleteQuery = supabase
        .from('payroll_slips')
        .delete()
        .eq('period_id', periodId);
      
      const targetCampusIdForDelete = isAnnexeAdmin ? user.campus_id : effectiveCampusId;
      if (targetCampusIdForDelete) {
        slipsDeleteQuery = slipsDeleteQuery.eq('campus_id', targetCampusIdForDelete);
      }
      const { error: slipsDeleteError } = await slipsDeleteQuery;
      if (slipsDeleteError) throw slipsDeleteError;

      // 3. Delete period record itself if not shared, or if no campus selected
      let shouldDeletePeriodRecord = true;
      const activeCampusIdForDelete = isAnnexeAdmin ? user.campus_id : effectiveCampusId;
      if (activeCampusIdForDelete && !periodToDelete.campus_id) {
        // If a campus is selected but the period is centralized (has no campus_id), do not delete the period itself
        shouldDeletePeriodRecord = false;
      }

      // RBAC check: an annexe admin cannot delete a period belonging to another annexe
      if (isAnnexeAdmin && user.campus_id && periodToDelete.campus_id && periodToDelete.campus_id !== user.campus_id) {
        shouldDeletePeriodRecord = false;
      }

      if (shouldDeletePeriodRecord) {
        const { error: periodDeleteError } = await supabase
          .from('payroll_periods')
          .delete()
          .eq('id', periodId);

        if (periodDeleteError) throw periodDeleteError;
        setPeriods(periods.filter(p => p.id !== periodId));
        if (selectedPeriodId === periodId) {
          setSelectedPeriodId(null);
        }
      }

      const deletedSlips = slips.filter(s => s.period_id === periodId && (!effectiveCampusId || s.campus_id === effectiveCampusId || s.staff?.campus_id === effectiveCampusId));
      const deletedSlipIds = deletedSlips.map(s => s.id);

      // 4. Update local state
      setSlips(slips.filter(s => !deletedSlipIds.includes(s.id)));
      setAdvances(advances.map(a => (a.deduction_period_id === periodId && (!effectiveCampusId || activeStaffIds.includes(a.staff_id))) ? { ...a, status: 'PAID', deduction_period_id: null } : a));
      
      showToast(shouldDeletePeriodRecord ? "Période et toutes ses traces supprimées avec succès." : "Fiches de paie pour cette période supprimées avec succès.");
      emitFinanceDataUpdated(user.school_id);
      setPeriodToDelete(null);

      // Log the action
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'staff',
        entity_id: periodId,
        details: { 
          type: 'payroll_period',
          period: getPeriodName(periodToDelete),
          slips_count: deletedSlips.length,
          campus_id: effectiveCampusId || null,
          campus_name: getCampusName(effectiveCampusId)
        }
      });

    } catch (error: any) {
      console.error("Error deleting period:", error);
      showToast("Erreur lors de la suppression de la période.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSlip = async () => {
    if (!slipToDelete) return;

    if (isAutonomousAccount(user)) {
      const staffName = slipToDelete.staff ? `${slipToDelete.staff.first_name} ${slipToDelete.staff.last_name}` : 'Salarié inconnu';
      setDoubleRegardModal({
        isOpen: true,
        title: `Suppression de fiche de paie : ${staffName}`,
        actionType: 'DELETE_PAYROLL_SLIP',
        description: `Demande de suppression définitive de la fiche de paie de ${staffName} (Net: ${slipToDelete.net_salary} HTG).\nEn mode autonome, cette action sensible est soumise au Double Regard pour validation par un Administrateur certifié RH.`,
        targetEntityType: 'payroll_slip',
        targetEntityId: slipToDelete.id,
        payload: {
          slipId: slipToDelete.id,
          staffId: slipToDelete.staff_id,
          staffName,
          periodId: slipToDelete.period_id,
          netSalary: slipToDelete.net_salary
        }
      });
      setSlipToDelete(null);
      return;
    }

    // RBAC : Vérifier si l'administrateur d'annexe a les droits sur cette fiche
    if (isAnnexeAdmin && user.campus_id) {
      const slipCampus = slipToDelete.campus_id || slipToDelete.staff?.campus_id;
      if (slipCampus && slipCampus !== user.campus_id) {
        showToast("Accès refusé : Vous ne pouvez pas supprimer une fiche d'une autre annexe.", 'error');
        return;
      }
    }

    setLoading(true);
    try {
      const sensitivity = evaluatePayrollSensitivity({
        isDeletion: true,
        deletedSlip: slipToDelete
      });

      const { error } = await supabase
        .from('payroll_slips')
        .delete()
        .eq('id', slipToDelete.id);

      if (error) throw error;

      setSlips(slips.filter(s => s.id !== slipToDelete.id));
      showToast(
        sensitivity.isSensitive 
          ? "Fiche supprimée — Alerte transmise aux administrateurs." 
          : "Fiche de paie supprimée."
      );
      emitFinanceDataUpdated(user.school_id);
      setSlipToDelete(null);

      // Log the action with full audit & sensitivity context
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'PAYROLL_DELETE',
        entity_type: 'payroll_slip',
        entity_id: slipToDelete.id,
        details: { 
          type: 'payroll_slip',
          action_type: 'PAYROLL_SLIP_DELETED',
          is_sensitive: true,
          severity: sensitivity.severity,
          sensitivity_reasons: sensitivity.reasons,
          summary: sensitivity.summary,
          slip_id: slipToDelete.id,
          staff_id: slipToDelete.staff_id,
          staff_name: `${slipToDelete.staff?.first_name} ${slipToDelete.staff?.last_name}`,
          staff_role: slipToDelete.staff?.role || '',
          previous_values: {
            base_salary: slipToDelete.base_salary,
            bonuses: slipToDelete.bonuses || 0,
            deductions: slipToDelete.deductions || 0,
            net_salary: slipToDelete.net_salary,
            status: slipToDelete.status
          },
          diff: sensitivity.diff,
          admin_name: user.full_name || 'Administrateur',
          admin_email: user.email,
          admin_role: user.role,
          campus_id: slipToDelete.campus_id || slipToDelete.staff?.campus_id || null,
          campus_name: getCampusName(slipToDelete.campus_id || slipToDelete.staff?.campus_id, slipToDelete.staff),
          period_name: slipToDelete.period ? `${MONTHS[slipToDelete.period.month - 1]} ${slipToDelete.period.year}` : 'Inconnue'
        }
      });
    } catch (error: any) {
      console.error("Error deleting slip:", error);
      showToast("Erreur lors de la suppression de la fiche.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSlip = async (staffId: string, base: number, bonus: number, deduction: number) => {
    if (!selectedPeriodId) return;

    const net = base + bonus - deduction;
    const existingSlip = slips.find(s => s.period_id === selectedPeriodId && s.staff_id === staffId);
    const staffMember = staff.find(s => s.id === staffId);
    const targetCampusId = isAnnexeAdmin ? user.campus_id : (staffMember?.campus_id || user.campus_id || effectiveCampusId || null);
    const staffName = staffMember ? `${staffMember.first_name} ${staffMember.last_name}` : 'Salarié inconnu';

    if (isAutonomousAccount(user)) {
      setDoubleRegardModal({
        isOpen: true,
        title: `Modification fiche de paie : ${staffName}`,
        actionType: 'UPDATE_PAYROLL',
        description: `Demande de modification/création de la fiche de paie pour "${staffName}".\n• Salaire de base : ${base} HTG\n• Primes/Bonus : ${bonus} HTG\n• Déductions : ${deduction} HTG\n• Salaire Net calculé : ${net} HTG\nEn tant qu'administrateur en mode autonome, cette modification salariale doit être validée par un Administrateur certifié RH (Double Regard).`,
        targetEntityType: 'payroll_slip',
        targetEntityId: existingSlip?.id || null,
        payload: {
          periodId: selectedPeriodId,
          staffId,
          base,
          bonus,
          deduction,
          net,
          campusId: targetCampusId,
          existingSlipId: existingSlip?.id || null,
          staffName
        }
      });
      return;
    }
    
    // RBAC : Contrôle d'accès sur l'annexe
    if (isAnnexeAdmin && user.campus_id) {
      const slipCampus = existingSlip?.campus_id || staffMember?.campus_id;
      if (slipCampus && slipCampus !== user.campus_id) {
        showToast("Accès refusé : Cette fiche de paie appartient à une autre annexe.", 'error');
        return;
      }
    }

    // Évaluation en amont de la sensibilité de la modification
    const sensitivity = evaluatePayrollSensitivity({
      existingSlip,
      newValues: {
        base_salary: base,
        bonuses: bonus,
        deductions: deduction,
        net_salary: net
      },
      staffName: staffMember ? `${staffMember.first_name} ${staffMember.last_name}` : undefined
    });

    try {
      if (existingSlip) {
        const { data, error } = await supabase
          .from('payroll_slips')
          .update({
            base_salary: base,
            bonuses: bonus,
            deductions: deduction,
            net_salary: net,
            campus_id: existingSlip.campus_id || targetCampusId
          })
          .eq('id', existingSlip.id)
          .select('*, staff:staff(*), period:payroll_periods(*)')
          .single();
        if (error) throw error;
        setSlips(slips.map(s => s.id === existingSlip.id ? data : s));
        
        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: sensitivity.isSensitive ? 'PAYROLL_SENSITIVE_UPDATE' : 'PAYROLL_UPDATE',
          entity_type: 'payroll_slip',
          entity_id: existingSlip.id,
          details: { 
            type: 'payroll_slip',
            action_type: sensitivity.isSensitive ? 'PAYROLL_SENSITIVE_UPDATE' : 'PAYROLL_SLIP_UPDATED',
            slip_id: existingSlip.id,
            staff_id: staffId,
            is_sensitive: sensitivity.isSensitive,
            severity: sensitivity.severity,
            sensitivity_reasons: sensitivity.reasons,
            summary: sensitivity.summary,
            previous_values: {
              base_salary: existingSlip.base_salary,
              bonuses: existingSlip.bonuses || 0,
              deductions: existingSlip.deductions || 0,
              net_salary: existingSlip.net_salary
            },
            new_values: {
              base_salary: base,
              bonuses: bonus,
              deductions: deduction,
              net_salary: net
            },
            diff: sensitivity.diff,
            admin_name: user.full_name || 'Administrateur',
            admin_email: user.email,
            admin_role: user.role,
            net_salary: net,
            staff_name: `${data.staff?.first_name} ${data.staff?.last_name}`,
            staff_role: data.staff?.role || '',
            campus_id: data.campus_id || targetCampusId,
            campus_name: getCampusName(data.campus_id || targetCampusId, data.staff),
            period: data.period ? `${MONTHS[data.period.month - 1]} ${data.period.year}` : 'Inconnue',
            period_name: data.period ? `${MONTHS[data.period.month - 1]} ${data.period.year}` : 'Inconnue'
          }
        });

        if (sensitivity.isSensitive) {
          showToast("Modification sensible enregistrée — Alerte transmise en temps réel aux administrateurs.");
        } else {
          showToast("Fiche de paie enregistrée avec succès !");
        }
      } else {
        const targetYearId = selectedAcademicYear?.id || activeAcademicYear?.id || null;
        const baseSlipPayload: Record<string, any> = {
          school_id: user.school_id,
          campus_id: targetCampusId,
          period_id: selectedPeriodId,
          staff_id: staffId,
          base_salary: base,
          bonuses: bonus,
          deductions: deduction,
          net_salary: net,
          status: 'UNPAID'
        };
        let insertRes = await supabase
          .from('payroll_slips')
          .insert([targetYearId ? { ...baseSlipPayload, academic_year_id: targetYearId } : baseSlipPayload])
          .select('*, staff:staff(*), period:payroll_periods(*)')
          .single();
        if (insertRes.error && targetYearId && (insertRes.error.code === '42703' || insertRes.error.message?.includes('academic_year_id'))) {
          insertRes = await supabase
            .from('payroll_slips')
            .insert([baseSlipPayload])
            .select('*, staff:staff(*), period:payroll_periods(*)')
            .single();
        }
        const { data, error } = insertRes;
        if (error) throw error;
        setSlips([...slips, data]);

        AuditLogger.log({
          school_id: user.school_id,
          user_id: user.id,
          action: sensitivity.isSensitive ? 'PAYROLL_SENSITIVE_UPDATE' : 'PAYROLL_CREATE',
          entity_type: 'payroll_slip',
          entity_id: data.id,
          details: { 
            type: 'payroll_slip',
            action_type: 'PAYROLL_SLIP_CREATED',
            slip_id: data.id,
            staff_id: staffId,
            is_sensitive: sensitivity.isSensitive,
            severity: sensitivity.severity,
            sensitivity_reasons: sensitivity.reasons,
            summary: sensitivity.summary,
            new_values: {
              base_salary: base,
              bonuses: bonus,
              deductions: deduction,
              net_salary: net
            },
            admin_name: user.full_name || 'Administrateur',
            admin_email: user.email,
            admin_role: user.role,
            net_salary: net,
            staff_name: `${data.staff?.first_name} ${data.staff?.last_name}`,
            staff_role: data.staff?.role || '',
            campus_id: targetCampusId,
            campus_name: getCampusName(targetCampusId, data.staff),
            period: data.period ? `${MONTHS[data.period.month - 1]} ${data.period.year}` : 'Inconnue',
            period_name: data.period ? `${MONTHS[data.period.month - 1]} ${data.period.year}` : 'Inconnue'
          }
        });

        if (sensitivity.isSensitive) {
          showToast("Fiche créée — Alerte transmise en temps réel aux administrateurs.");
        } else {
          showToast("Fiche de paie enregistrée avec succès !");
        }
      }
    } catch (error: any) {
      console.error("Error saving slip:", error);
      showToast("Erreur lors de l'enregistrement de la fiche de paie.", 'error');
    }
  };

  const handlePrepareAll = async () => {
    if (!selectedPeriodId) return;

    if (isAutonomousAccount(user)) {
      showToast("Opération verrouillée : La préparation et génération globale des fiches de paie requièrent un compte certifié RH.", 'error');
      return;
    }
    
    setLoading(true);
    try {
      // Use ALL staff for preparation, not just filtered ones, to avoid missing employees
      const staffToPrepare = staff.filter(member => 
        !slips.some(s => s.period_id === selectedPeriodId && s.staff_id === member.id)
      );

      if (staffToPrepare.length === 0) {
        showToast("Tous les employés ont déjà une fiche de paie pour cette période.");
        setLoading(false);
        return;
      }

      const targetYearId = selectedAcademicYear?.id || activeAcademicYear?.id || null;
      const baseSlips = staffToPrepare.map(member => {
        const memberAdvances = advances.filter(a => 
          a.staff_id === member.id && 
          (a.status === 'PAID' || a.status === 'APPROVED') &&
          (!a.deduction_period_id || a.deduction_period_id === selectedPeriodId)
        );
        const base = member.calculated_base_salary ?? member.amount ?? 0;
        const requestedTotalDeduction = memberAdvances.reduce((sum, a) => sum + a.amount, 0);
        
        // Capping automatic deduction
        const totalDeductionAllowed = Math.min(requestedTotalDeduction, base);

        return {
          school_id: user.school_id,
          campus_id: member.campus_id || user.campus_id || effectiveCampusId || null,
          period_id: selectedPeriodId,
          staff_id: member.id,
          base_salary: base,
          bonuses: 0,
          deductions: totalDeductionAllowed,
          net_salary: base - totalDeductionAllowed,
          status: 'UNPAID'
        };
      });

      let batchRes = await supabase
        .from('payroll_slips')
        .insert(targetYearId ? baseSlips.map(s => ({ ...s, academic_year_id: targetYearId })) : baseSlips)
        .select('*, staff:staff(*), period:payroll_periods(*)');
      if (batchRes.error && targetYearId && (batchRes.error.code === '42703' || batchRes.error.message?.includes('academic_year_id'))) {
        batchRes = await supabase
          .from('payroll_slips')
          .insert(baseSlips)
          .select('*, staff:staff(*), period:payroll_periods(*)');
      }
      const { data, error } = batchRes;

      if (error) throw error;
      
      setSlips([...slips, ...(data || [])]);
      showToast(`${data?.length || 0} fiches de paie générées avec succès !`);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'staff',
        details: { 
          type: 'payroll_batch',
          count: data?.length || 0,
          period: data && data.length > 0 && data[0].period ? `${MONTHS[data[0].period.month - 1]} ${data[0].period.year}` : 'Inconnue'
        }
      });
    } catch (error: any) {
      console.error("Error preparing all slips:", error);
      showToast("Erreur lors de la génération des fiches de paie.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePrepareCampus = async (targetCampusId: string | null, targetCampusName: string) => {
    if (!selectedPeriodId) return;

    if (isAutonomousAccount(user)) {
      showToast("Opération verrouillée : La préparation des fiches de paie par annexe requiert un compte certifié RH.", 'error');
      return;
    }

    // RBAC : Un administrateur d'annexe ne peut pas préparer la paie d'une autre annexe
    if (isAnnexeAdmin && user.campus_id && targetCampusId && targetCampusId !== user.campus_id) {
      showToast("Accès restreint : Vous n'avez pas les droits pour préparer la paie d'une autre annexe.", 'error');
      return;
    }

    setLoading(true);
    try {
      const targetStaff = (allSchoolStaff.length > 0 ? allSchoolStaff : staff).filter(member => {
        const isInCampus = targetCampusId ? member.campus_id === targetCampusId : true;
        const alreadyHasSlip = slips.some(s => s.period_id === selectedPeriodId && s.staff_id === member.id);
        return isInCampus && !alreadyHasSlip;
      });

      if (targetStaff.length === 0) {
        showToast(`Tous les employés de ${targetCampusName} ont déjà une fiche pour cette période.`);
        setLoading(false);
        return;
      }

      const targetYearId = selectedAcademicYear?.id || activeAcademicYear?.id || null;
      const baseSlips = targetStaff.map(member => {
        const memberAdvances = advances.filter(a => 
          a.staff_id === member.id && 
          (a.status === 'PAID' || a.status === 'APPROVED') &&
          (!a.deduction_period_id || a.deduction_period_id === selectedPeriodId)
        );
        const base = member.calculated_base_salary ?? member.amount ?? 0;
        const requestedTotalDeduction = memberAdvances.reduce((sum, a) => sum + a.amount, 0);
        const totalDeductionAllowed = Math.min(requestedTotalDeduction, base);

        return {
          school_id: user.school_id,
          campus_id: member.campus_id || targetCampusId || null,
          period_id: selectedPeriodId,
          staff_id: member.id,
          base_salary: base,
          bonuses: 0,
          deductions: totalDeductionAllowed,
          net_salary: base - totalDeductionAllowed,
          status: 'UNPAID'
        };
      });

      let campusBatchRes = await supabase
        .from('payroll_slips')
        .insert(targetYearId ? baseSlips.map(s => ({ ...s, academic_year_id: targetYearId })) : baseSlips)
        .select('*, staff:staff(*), period:payroll_periods(*)');
      if (campusBatchRes.error && targetYearId && (campusBatchRes.error.code === '42703' || campusBatchRes.error.message?.includes('academic_year_id'))) {
        campusBatchRes = await supabase
          .from('payroll_slips')
          .insert(baseSlips)
          .select('*, staff:staff(*), period:payroll_periods(*)');
      }
      const { data, error } = campusBatchRes;

      if (error) throw error;

      setSlips(prev => [...prev, ...(data || [])]);
      showToast(`${data?.length || 0} fiches de paie générées pour ${targetCampusName} !`);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'staff',
        details: { 
          type: 'payroll_batch_campus',
          campus_id: targetCampusId,
          campus_name: targetCampusName,
          count: data?.length || 0
        }
      });
    } catch (error: any) {
      console.error("Error preparing slips for campus:", error);
      showToast("Erreur lors de la préparation des fiches de l'annexe.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePurgeDuplicate = async (slipToPurge: PayrollSlip, staffName: string) => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from('payroll_slips')
        .delete()
        .eq('id', slipToPurge.id);

      if (error) throw error;

      setSlips(prev => prev.filter(s => s.id !== slipToPurge.id));
      showToast(`Doublon de fiche pour ${staffName} supprimé avec succès.`);

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'staff',
        entity_id: slipToPurge.staff_id,
        details: { 
          type: 'payroll_slip_duplicate_purge',
          slip_id: slipToPurge.id,
          staff_name: staffName,
          campus_id: slipToPurge.campus_id || null
        }
      });
    } catch (error: any) {
      console.error("Error purging duplicate slip:", error);
      showToast("Erreur lors de la suppression du doublon.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const processSingleSlipPayment = async (slip: PayrollSlip, method: string, notes: string) => {
    if (isAutonomousAccount(user)) {
      showToast("Opération verrouillée : Le déboursement et règlement de salaires requièrent un compte Administrateur certifié RH.", 'error');
      throw new Error("Opération non autorisée pour un compte autonome sous tutelle.");
    }

    const targetAcademicYearId =
      (slip.period as any)?.academic_year_id ||
      selectedAcademicYear?.id ||
      activeAcademicYear?.id ||
      null;

    const baseUpdatePayload: Record<string, any> = {
      status: 'PAID',
      payment_date: new Date().toISOString(),
      payment_method: method,
      notes: notes,
      paid_by: user.id
    };

    let updatedSlip: any = null;
    let slipError: any = null;
    if (targetAcademicYearId) {
      const resWithYear = await supabase
        .from('payroll_slips')
        .update({ ...baseUpdatePayload, academic_year_id: targetAcademicYearId })
        .eq('id', slip.id)
        .select('*, staff:staff(*), period:payroll_periods(*)')
        .single();
      updatedSlip = resWithYear.data;
      slipError = resWithYear.error;
    }

    if (!targetAcademicYearId || (slipError && (slipError.code === '42703' || slipError.message?.includes('academic_year_id')))) {
      const resFallback = await supabase
        .from('payroll_slips')
        .update(baseUpdatePayload)
        .eq('id', slip.id)
        .select('*, staff:staff(*), period:payroll_periods(*)')
        .single();
      updatedSlip = resFallback.data;
      slipError = resFallback.error;
    }

    if (slipError) throw slipError;
    emitFinanceDataUpdated(user.school_id);

    // Update advances in DB
    const { data: dbAdvances } = await supabase
      .from('salary_advances')
      .select('*, staff:staff(*)')
      .eq('school_id', user.school_id)
      .eq('staff_id', slip.staff_id)
      .in('status', ['PAID', 'APPROVED']);

    // Handle partial advance deduction logic
    const staffAdvancesToDeduct = (dbAdvances || []).filter(a => 
      (!a.deduction_period_id || a.deduction_period_id === slip.period_id) &&
      (!slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime())
    );

    let remainingDeductionToApply = slip.deductions || 0;
    const sortedAdvances = staffAdvancesToDeduct.sort((a, b) => new Date(a.approved_at || a.requested_at).getTime() - new Date(b.approved_at || b.requested_at).getTime());
    
    // We will perform updates in the DB, and let fetchData at the end of batch handle React state, OR use functional update.
    for (const adv of sortedAdvances) {
      if (remainingDeductionToApply >= adv.amount) {
        // Full deduction
        await supabase.from('salary_advances').update({ 
          status: 'DEDUCTED', 
          deduction_period_id: slip.period_id 
        }).eq('id', adv.id);
        
        remainingDeductionToApply -= adv.amount;
      } else if (remainingDeductionToApply > 0) {
        // Partial deduction: split the advance
        await supabase.from('salary_advances').update({ 
          amount: remainingDeductionToApply,
          status: 'DEDUCTED', 
          deduction_period_id: slip.period_id 
        }).eq('id', adv.id);
        
        const remainingAdvanceAmount = adv.amount - remainingDeductionToApply;
        const { data: newAdv } = await supabase.from('salary_advances').insert([{
          school_id: adv.school_id,
          campus_id: adv.campus_id || adv.staff?.campus_id || null,
          staff_id: adv.staff_id,
          amount: remainingAdvanceAmount,
          reason: adv.reason + " (Solde restant)",
          status: adv.status, // Keep it PAID or APPROVED
          requested_at: adv.requested_at,
          approved_at: adv.approved_at,
          paid_at: adv.paid_at,
          approved_by: adv.approved_by,
          payment_method: adv.payment_method
        }]).select('*, staff:staff(*)').single();

        remainingDeductionToApply = 0;
      }
    }

    // Log the action
    AuditLogger.log({
      school_id: user.school_id,
      user_id: user.id,
      action: 'PAYMENT_PROCESSED',
      entity_type: 'staff',
      entity_id: updatedSlip.staff_id,
      details: { 
        amount: updatedSlip.net_salary, 
        currency: 'HTG', 
        staff_name: formatStudentName(updatedSlip.staff?.last_name, updatedSlip.staff?.first_name).fullName,
        period: updatedSlip.period ? `${MONTHS[updatedSlip.period.month - 1]} ${updatedSlip.period.year}` : 'Inconnue',
        campus_id: updatedSlip.campus_id || updatedSlip.staff?.campus_id || null,
        campus_name: getCampusName(updatedSlip.campus_id || updatedSlip.staff?.campus_id, updatedSlip.staff),
        type: 'payroll'
      }
    });

    return updatedSlip;
  };

  const handlePayAllSlips = async (periodId: string) => {
    try {
      setLoading(true);
      let periodSlips = slips.filter(s => s.period_id === periodId && s.status === 'UNPAID');
      
      // RBAC : Filtrer par annexe pour les administrateurs d'annexe
      if (isAnnexeAdmin && user.campus_id) {
        periodSlips = periodSlips.filter(s => isSlipInCampus(s, user.campus_id));
      }

      if (periodSlips.length === 0) {
        showToast("Aucune fiche de paie en attente pour cette période.");
        return;
      }

      let updatedList = [...slips];
      
      for (const slip of periodSlips) {
        const updatedSlip = await processSingleSlipPayment(slip, 'Virement', 'Paiement groupé automatique');
        updatedList = updatedList.map(s => s.id === updatedSlip.id ? updatedSlip : s);
      }
      
      setSlips(updatedList);
      showToast(`${periodSlips.length} salaires payés avec succès !`);
      
      await handleUpdatePeriodStatus(periodId, 'CLOSED');
      emitFinanceDataUpdated(user.school_id);
      fetchData();
    } catch (error: any) {
      console.error("Error paying all slips:", error);
      showToast("Erreur lors du paiement groupé.", 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleProcessPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlip) return;

    // RBAC : Contrôle d'accès sur l'annexe
    if (isAnnexeAdmin && user.campus_id) {
      const slipCampus = selectedSlip.campus_id || selectedSlip.staff?.campus_id;
      if (slipCampus && slipCampus !== user.campus_id) {
        showToast("Accès refusé : Cette fiche appartient à une autre annexe.", 'error');
        return;
      }
    }

    if (paymentMethod === 'Chèque' && paymentRefError) {
      showToast(paymentRefError, 'error');
      return;
    }

    try {
      let finalNotes = paymentNotes;
      if (paymentMethod === 'Chèque') {
        finalNotes = `Chèque N°${paymentRefNumber} - ${paymentBank}`;
      }

      const updatedSlip = await processSingleSlipPayment(selectedSlip, paymentMethod, finalNotes);
      
      const updatedSlips = slips.map(s => s.id === selectedSlip.id ? updatedSlip : s);
      setSlips(updatedSlips);
      setShowPaymentModal(false);
      setSelectedSlip(null);
      setPaymentNotes('');
      setPaymentBank('');
      setPaymentRefNumber('');
      setPaymentRefError(null);
      showToast("Paiement enregistré avec succès !");

      // AUTOMATIC CLOSURE CHECK
      const currentPeriodSlips = updatedSlips.filter(s => s.period_id === selectedPeriodId);
      const allPaid = currentPeriodSlips.length > 0 && currentPeriodSlips.every(s => s.status === 'PAID');
      
      const currentPeriod = periods.find(p => p.id === selectedPeriodId);
      if (allPaid && currentPeriod && currentPeriod.status !== 'CLOSED') {
        await handleUpdatePeriodStatus(selectedPeriodId, 'CLOSED');
      }
      emitFinanceDataUpdated(user.school_id);
      fetchData();
    } catch (error: any) {
      console.error("Error processing payment:", error);
      showToast("Erreur lors du paiement.", 'error');
    }
  };

  const handleRequestAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advanceStaffId || advanceAmount <= 0) return;

    try {
      const targetStaffMember = staff.find(s => s.id === advanceStaffId);
      const advanceCampusId = isAnnexeAdmin ? user.campus_id : (targetStaffMember?.campus_id || null);

      const { data, error } = await supabase
        .from('salary_advances')
        .insert([{
          school_id: user.school_id,
          campus_id: advanceCampusId,
          staff_id: advanceStaffId,
          amount: advanceAmount,
          reason: advanceReason,
          status: 'PENDING',
          requested_at: new Date().toISOString()
        }])
        .select('*, staff:staff(*)')
        .single();

      if (error) throw error;

      setAdvances([data, ...advances]);
      setShowAdvanceModal(false);
      setAdvanceStaffId('');
      setAdvanceAmount(0);
      setAdvanceReason('');
      showToast("Demande d'avance enregistrée !");
    } catch (error: any) {
      console.error("Error requesting advance:", error);
      showToast("Erreur lors de la demande d'avance.", 'error');
    }
  };

  const handleApproveAdvance = async (advanceId: string) => {
    const targetAdvance = advances.find(a => a.id === advanceId);
    const staffName = targetAdvance?.staff ? `${targetAdvance.staff.first_name} ${targetAdvance.staff.last_name}` : 'Salarié inconnu';

    if (isAutonomousAccount(user)) {
      setDoubleRegardModal({
        isOpen: true,
        title: `Approbation d'avance : ${staffName} (${targetAdvance?.amount || 0} HTG)`,
        actionType: 'APPROVE_ADVANCE',
        description: `Demande de validation d'une avance sur salaire de ${targetAdvance?.amount || 0} HTG pour ${staffName}.\n• Motif déclaré : "${targetAdvance?.reason || 'Non précisé'}"\nEn tant qu'opérateur en mode autonome, cette libération de fonds est soumise au Double Regard d'un Administrateur certifié RH.`,
        targetEntityType: 'salary_advance',
        targetEntityId: advanceId,
        payload: {
          advanceId,
          staffId: targetAdvance?.staff_id,
          amount: targetAdvance?.amount,
          reason: targetAdvance?.reason,
          staffName
        }
      });
      return;
    }

    try {
      const targetAdvance = advances.find(a => a.id === advanceId);
      if (isAnnexeAdmin && user.campus_id) {
        const advCampus = targetAdvance?.campus_id || targetAdvance?.staff?.campus_id;
        if (advCampus && advCampus !== user.campus_id) {
          showToast("Accès refusé : Cette avance appartient à une autre annexe.", 'error');
          return;
        }
      }

      const { data, error } = await supabase
        .from('salary_advances')
        .update({
          status: 'APPROVED',
          approved_by: user.id,
          approved_at: new Date().toISOString()
        })
        .eq('id', advanceId)
        .select('*, staff:staff(*), approved_by_user:profiles!salary_advances_approved_by_fkey(*)')
        .single();

      if (error) throw error;

      setAdvances(advances.map(a => a.id === advanceId ? data : a));
      showToast("Avance approuvée !");
    } catch (error: any) {
      console.error("Error approving advance:", error);
      showToast("Erreur lors de l'approbation.", 'error');
    }
  };

  const handleRejectAdvance = async (advanceId: string) => {
    if (isAutonomousAccount(user)) {
      showToast("Opération verrouillée : Le rejet ou arbitrage d'avances requiert un compte Administrateur certifié RH.", 'error');
      return;
    }

    try {
      const targetAdvance = advances.find(a => a.id === advanceId);
      if (isAnnexeAdmin && user.campus_id) {
        const advCampus = targetAdvance?.campus_id || targetAdvance?.staff?.campus_id;
        if (advCampus && advCampus !== user.campus_id) {
          showToast("Accès refusé : Cette avance appartient à une autre annexe.", 'error');
          return;
        }
      }

      const { error } = await supabase
        .from('salary_advances')
        .update({
          status: 'REJECTED'
        })
        .eq('id', advanceId);

      if (error) throw error;

      setAdvances(advances.map(a => a.id === advanceId ? { ...a, status: 'REJECTED' } : a));
      showToast("Avance rejetée.");
    } catch (error: any) {
      console.error("Error rejecting advance:", error);
      showToast("Erreur lors du rejet.", 'error');
    }
  };

  const handleProcessAdvancePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdvance) return;

    if (isAutonomousAccount(user)) {
      showToast("Opération verrouillée : Le déboursement d'avances sur salaire requiert un compte Administrateur certifié RH.", 'error');
      return;
    }

    if (isAnnexeAdmin && user.campus_id) {
      const advCampus = selectedAdvance.campus_id || selectedAdvance.staff?.campus_id;
      if (advCampus && advCampus !== user.campus_id) {
        showToast("Accès refusé : Cette avance appartient à une autre annexe.", 'error');
        return;
      }
    }

    if (advancePaymentMethod === 'Chèque' && advancePaymentRefError) {
      showToast(advancePaymentRefError, 'error');
      return;
    }

    try {
      let finalNotes = advancePaymentNotes;
      if (advancePaymentMethod === 'Chèque') {
        finalNotes = `Chèque N°${advancePaymentRefNumber} - ${advancePaymentBank}`;
      }

      const { data, error } = await supabase
        .from('salary_advances')
        .update({
          status: 'PAID',
          paid_at: new Date().toISOString(),
          payment_method: advancePaymentMethod,
          notes: finalNotes
        })
        .eq('id', selectedAdvance.id)
        .select(`
          *,
          staff:staff(*),
          approved_by_user:profiles!salary_advances_approved_by_fkey(*),
          deduction_period:payroll_periods(*)
        `)
        .single();

      if (error) throw error;

      setAdvances(advances.map(a => a.id === selectedAdvance.id ? data : a));
      setShowAdvancePaymentModal(false);
      setSelectedAdvance(null);
      setAdvancePaymentNotes('');
      setAdvancePaymentBank('');
      setAdvancePaymentRefNumber('');
      setAdvancePaymentRefError(null);
      emitFinanceDataUpdated(user.school_id);
      showToast("Paiement de l'avance enregistré !");

      // Log the action
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'PAYMENT_PROCESSED',
        entity_type: 'staff',
        entity_id: data.staff_id,
        details: { 
          amount: data.amount, 
          currency: 'HTG', 
          staff_name: formatStudentName(data.staff?.last_name, data.staff?.first_name).fullName,
          type: 'salary_advance',
          method: advancePaymentMethod
        }
      });
    } catch (error: any) {
      console.error("Error processing advance payment:", error);
      showToast("Erreur lors du paiement de l'avance.", 'error');
    }
  };

  const getPeriodName = (period: PayrollPeriod) => {
    return `${MONTHS[period.month - 1]} ${period.year}`;
  };

  const academicYearLabel = terminology?.academicYear || 'Session scolaire';

  const selectedYearObj = React.useMemo(
    () => (selectedYearId !== 'all' ? academicYears.find(y => y.id === selectedYearId) || null : null),
    [selectedYearId, academicYears]
  );

  const yearScope = React.useMemo(
    () => (selectedYearObj ? getAcademicYearScope(academicYears, selectedYearObj) : null),
    [academicYears, selectedYearObj]
  );

  const hasAnyTaggedSlips = React.useMemo(
    () => slips.some((s: any) => Boolean(s.academic_year_id || (s.period as any)?.academic_year_id)),
    [slips]
  );

  const scopedPeriods = React.useMemo(() => {
    if (!selectedYearObj || !yearScope) return periods;
    return periods.filter((p: any) => {
      if (p.academic_year_id) return p.academic_year_id === selectedYearObj.id;
      return isPayrollPeriodInAcademicYear(p, selectedYearObj, yearScope);
    });
  }, [periods, selectedYearObj, yearScope]);

  const scopedPeriodIds = React.useMemo(
    () => new Set(scopedPeriods.map(p => p.id)),
    [scopedPeriods]
  );

  const scopedSlips = React.useMemo(() => {
    const campusFiltered = slips.filter(s => isSlipInCampus(s, effectiveCampusId));
    if (!selectedYearObj || !yearScope) return campusFiltered;
    return campusFiltered.filter(s =>
      isPayrollSlipInAcademicYear(s, selectedYearObj, yearScope, user.school_id, {
        schoolGlobalSettings: globalSettings,
        hasAnyTaggedSlips
      })
    );
  }, [slips, effectiveCampusId, selectedYearObj, yearScope, user.school_id, globalSettings, hasAnyTaggedSlips, includeUntaggedCampus]);

  const scopedAdvances = React.useMemo(() => {
    const campusFiltered = advances.filter(a => {
      if (!effectiveCampusId) return true;
      if (a.campus_id) return a.campus_id === effectiveCampusId;
      if (a.staff?.campus_id) return a.staff.campus_id === effectiveCampusId;
      return includeUntaggedCampus;
    });
    if (!selectedYearObj) return campusFiltered;
    const startDay = toLocalDayStart(selectedYearObj.start_date);
    const endDay = toLocalDayStart(selectedYearObj.end_date);
    return campusFiltered.filter(a => {
      if ((a as any).deduction_period_id && scopedPeriodIds.has((a as any).deduction_period_id)) return true;
      const rawDate = a.approved_at || a.requested_at || a.created_at;
      const d = toLocalDayStart(rawDate);
      if (!d) return false;
      if (startDay && d.getTime() < startDay.getTime()) return false;
      if (endDay && d.getTime() > endDay.getTime()) return false;
      return true;
    });
  }, [advances, effectiveCampusId, includeUntaggedCampus, selectedYearObj, scopedPeriodIds]);

  const payrollAuditMetrics = React.useMemo(() => {
    const paidSlips = scopedSlips.filter(s => s.status === 'PAID');
    const unpaidSlips = scopedSlips.filter(s => s.status === 'UNPAID');
    const totalPaid = paidSlips.reduce((sum, s) => sum + (Number(s.net_salary) || 0), 0);
    const totalUnpaid = unpaidSlips.reduce((sum, s) => sum + (Number(s.net_salary) || 0), 0);
    const totalAdvances = scopedAdvances
      .filter(a => ['APPROVED', 'PAID', 'DEDUCTED'].includes(a.status))
      .reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
    const pendingAdvancesCount = scopedAdvances.filter(a => a.status === 'PENDING').length;

    const untaggedSlipsCount = selectedYearObj
      ? scopedSlips.filter((s: any) => !s.academic_year_id && !(s.period as any)?.academic_year_id).length
      : 0;
    const otherYearSlipsCount = selectedYearObj
      ? slips.filter(s => isSlipInCampus(s, effectiveCampusId) && (s as any).academic_year_id && (s as any).academic_year_id !== selectedYearObj.id).length
      : 0;
    const outOfSessionPeriodsCount = selectedYearObj
      ? periods.length - scopedPeriods.length
      : 0;

    return {
      totalPaid,
      totalUnpaid,
      paidCount: paidSlips.length,
      unpaidCount: unpaidSlips.length,
      totalAdvances,
      pendingAdvancesCount,
      untaggedSlipsCount,
      otherYearSlipsCount,
      outOfSessionPeriodsCount
    };
  }, [scopedSlips, scopedAdvances, selectedYearObj, slips, effectiveCampusId, periods.length, scopedPeriods.length]);

  const activeCampusBadgeLabel = hasMultipleCampuses
    ? (isAnnexeAdmin ? getCampusName(user.campus_id) : (effectiveCampusId ? getCampusName(effectiveCampusId) : 'Toutes les Annexes'))
    : (campuses?.[0]?.name || school?.name || 'Établissement');

  const renderPeriodsTab = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2 bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">Périodes de Paie</h2>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black tabular-nums">
            {scopedPeriods.length}
          </span>
          {selectedYearObj && (
            <span className="hidden sm:inline text-[11px] font-semibold text-slate-500">
              • Session {selectedYearObj.label}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowPeriodModal(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs cursor-pointer active:scale-95"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nouvelle Période</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {scopedPeriods.map(period => {
          const periodSlips = scopedSlips.filter(s => s.period_id === period.id);
          const totalToPay = periodSlips.reduce((sum, s) => sum + (Number(s.net_salary) || 0), 0);
          const totalPaid = periodSlips.filter(s => s.status === 'PAID').reduce((sum, s) => sum + (Number(s.net_salary) || 0), 0);
          const progress = totalToPay > 0 ? Math.min(100, (totalPaid / totalToPay) * 100) : 0;
          const statusMeta = getPeriodStatusMeta(period.status);

          return (
            <div key={period.id} className="bg-white rounded-xl shadow-2xs border border-slate-200/90 hover:border-indigo-200 transition-colors p-4 flex flex-col justify-between gap-3">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 leading-tight truncate">{getPeriodName(period)}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                    {hasMultipleCampuses && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        <Building2 className="w-2.5 h-2.5" />
                        {getCampusName(period.campus_id)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPeriodId(period.id);
                      setActiveTab('preparation');
                    }}
                    className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                    title="Préparer la paie"
                  >
                    <FileText className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodToDelete(period)}
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    title="Supprimer la période"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Employés préparés</span>
                  <span className="font-bold text-slate-800 tabular-nums">
                    {periodSlips.length} / {Math.max(periodSlips.length, staff.length)}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Total à payer</span>
                  <span className="font-black text-slate-900 font-mono tabular-nums">{fmtPayrollHTG(totalToPay)} HTG</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Total payé</span>
                  <span className="font-black text-emerald-600 font-mono tabular-nums">{fmtPayrollHTG(totalPaid)} HTG</span>
                </div>

                <div className="pt-1 space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-slate-500 tabular-nums">
                    <span>Progression</span>
                    <span className={progress >= 100 ? 'text-emerald-600' : 'text-slate-700'}>{Math.round(progress)}%</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all duration-300 ${progress >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </div>

              {(period.status === 'DRAFT' || period.status === 'VALIDATED') && canValidate && (
                <div className="pt-2 border-t border-slate-100 flex gap-2">
                  {period.status === 'DRAFT' && periodSlips.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleUpdatePeriodStatus(period.id, 'VALIDATED')}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-[11px] font-bold transition-all border border-indigo-100 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Valider la période
                    </button>
                  )}
                  {period.status === 'VALIDATED' && progress < 100 && (
                    <button
                      type="button"
                      onClick={() => handlePayAllSlips(period.id)}
                      disabled={loading}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-[11px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                      title="Paiement groupé de toutes les fiches en attente"
                    >
                      <DollarSign className="w-3.5 h-3.5" /> {loading ? 'Paiement...' : 'Payer tout en bloc'}
                    </button>
                  )}
                  {period.status === 'VALIDATED' && progress === 100 && (
                    <button
                      type="button"
                      onClick={() => handleUpdatePeriodStatus(period.id, 'CLOSED')}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold transition-all border border-emerald-100 cursor-pointer"
                    >
                      <CheckCircle className="w-3.5 h-3.5" /> Clôturer
                    </button>
                  )}
                  {period.status === 'VALIDATED' && (
                    <button
                      type="button"
                      onClick={() => handleUpdatePeriodStatus(period.id, 'DRAFT')}
                      className="px-2.5 py-1.5 bg-slate-50 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-[11px] font-bold transition-all border border-slate-200 cursor-pointer"
                      title="Déverrouiller (repasser en brouillon)"
                    >
                      <RefreshCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {scopedPeriods.length === 0 && (
          <div className="col-span-full text-center py-10 px-4 bg-white rounded-xl border border-dashed border-slate-300">
            <Calendar className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-700">
              {selectedYearObj
                ? `Aucune période de paie pour la session ${selectedYearObj.label}.`
                : "Aucune période de paie n'a été créée."}
            </p>
            {selectedYearObj && periods.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedYearId('all')}
                className="mt-2.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer"
              >
                Voir toutes les sessions ({periods.length})
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const renderPreparationTab = () => {
    if (!selectedPeriodId) {
      return (
        <div className="text-center py-10 bg-white rounded-2xl shadow-2xs border border-slate-200/80">
          <p className="text-xs sm:text-sm font-bold text-slate-600">Veuillez sélectionner ou créer une période de paie d'abord.</p>
        </div>
      );
    }

    const currentPeriod = scopedPeriods.find(p => p.id === selectedPeriodId) || periods.find(p => p.id === selectedPeriodId);
    const periodSlips = (scopedSlips.some(s => s.period_id === selectedPeriodId) ? scopedSlips : slips).filter(s => s.period_id === selectedPeriodId);
    const isPeriodLocked = currentPeriod?.status === 'VALIDATED' || currentPeriod?.status === 'CLOSED';
    const periodStatusMeta = currentPeriod ? getPeriodStatusMeta(currentPeriod.status) : null;
    const slipCountByStaff: Record<string, number> = {};
    periodSlips.forEach(s => {
      slipCountByStaff[s.staff_id] = (slipCountByStaff[s.staff_id] || 0) + 1;
    });
    const duplicateStaffIds = new Set(
      Object.keys(slipCountByStaff).filter(id => slipCountByStaff[id] > 1)
    );
    const preparedCount = staff.filter(s => (slipCountByStaff[s.id] || 0) > 0).length;
    const missingCount = staff.filter(s => (slipCountByStaff[s.id] || 0) === 0).length;
    const totalPeriodBase = periodSlips.reduce((sum, s) => sum + Number(s.base_salary || 0), 0);
    const totalPeriodBonuses = periodSlips.reduce((sum, s) => sum + Number(s.bonuses || 0), 0);
    const totalPeriodDeductions = periodSlips.reduce((sum, s) => sum + Number(s.deductions || 0), 0);
    const totalPeriodNet = periodSlips.reduce((sum, s) => sum + Number(s.net_salary || 0), 0);

    const filteredStaff = staff.filter(s => {
      const q = searchTerm.toLowerCase();
      const matchesSearch = !q ||
        s.first_name.toLowerCase().includes(q) ||
        s.last_name.toLowerCase().includes(q) ||
        (s.role && s.role.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      const memberSlipCount = slipCountByStaff[s.id] || 0;
      if (preparationStatusFilter === 'PREPARED') return memberSlipCount > 0;
      if (preparationStatusFilter === 'MISSING') return memberSlipCount === 0;
      if (preparationStatusFilter === 'DUPLICATE') return memberSlipCount > 1;
      return true;
    });

    return (
      <div className="space-y-3">
        {/* Compact Period Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Effectifs Préparés</p>
            <p className="text-base sm:text-lg font-black text-slate-900 tabular-nums mt-0.5">
              {preparedCount} <span className="text-xs font-bold text-slate-400">/ {staff.length}</span>
            </p>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Base + Primes</p>
            <p className="text-base sm:text-lg font-black text-slate-900 tabular-nums mt-0.5">
              {fmtPayrollHTG(totalPeriodBase + totalPeriodBonuses)} <span className="text-[10px] font-bold text-slate-400">HTG</span>
            </p>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
            <p className="text-[10px] font-bold text-rose-500 uppercase tracking-wider">Déductions</p>
            <p className="text-base sm:text-lg font-black text-rose-600 tabular-nums mt-0.5">
              {totalPeriodDeductions > 0 ? `-${fmtPayrollHTG(totalPeriodDeductions)}` : '0'} <span className="text-[10px] font-bold text-rose-400">HTG</span>
            </p>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs">
            <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Net Période</p>
            <p className="text-base sm:text-lg font-black text-emerald-700 tabular-nums mt-0.5">
              {fmtPayrollHTG(totalPeriodNet)} <span className="text-[10px] font-bold text-emerald-500">HTG</span>
            </p>
          </div>
        </div>

        {/* Unified Compact Control Bar */}
        <div className="bg-white p-3 rounded-2xl shadow-2xs border border-slate-200/80 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                Préparation : {currentPeriod ? getPeriodName(currentPeriod) : ''}
              </h2>
              {periodStatusMeta && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${periodStatusMeta.className}`}>
                  {periodStatusMeta.label}
                </span>
              )}
              {isPeriodLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  <Info className="w-3 h-3" />
                  Modifications verrouillées
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {academicYearsCount > 1 && (isSuperUser || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && (
                <button
                  type="button"
                  onClick={() => setIsReconductionModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 font-bold text-xs transition-all shadow-2xs active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCcw className="w-3.5 h-3.5" />
                  <span>Reconduire</span>
                  {pendingReconductionCount > 0 && (
                    <span className="px-1.5 py-0.5 bg-white/20 text-white rounded-full text-[10px] font-black leading-none">
                      {pendingReconductionCount}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={handlePrepareAll}
                disabled={loading || !currentPeriod || isPeriodLocked}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 font-bold text-xs transition-all shadow-2xs active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isPeriodLocked ? 'Période Verrouillée' : 'Préparer Tout'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="relative flex-1 min-w-0 lg:max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
              <input
                type="text"
                placeholder="Rechercher un employé, rôle..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-8 py-1.5 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 outline-none transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-800 rounded-md transition-colors cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPreparationStatusFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    preparationStatusFilter === 'ALL'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tous ({staff.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreparationStatusFilter('PREPARED')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    preparationStatusFilter === 'PREPARED'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Avec fiche ({preparedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPreparationStatusFilter('MISSING')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    preparationStatusFilter === 'MISSING'
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sans fiche ({missingCount})
                </button>
                {duplicateStaffIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setPreparationStatusFilter('DUPLICATE')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer ${
                      preparationStatusFilter === 'DUPLICATE'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-rose-700 bg-rose-50 hover:bg-rose-100'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>Doublons ({duplicateStaffIds.size})</span>
                  </button>
                )}
              </div>
              <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap tabular-nums">
                {filteredStaff.length} / {staff.length}
              </span>
            </div>
          </div>
        </div>

        {/* Section d'Audit d'Intégrité des Données & Couverture des Annexes */}
        {currentPeriod && (
          <PayrollIntegrityAudit
            currentPeriod={currentPeriod}
            periodName={getPeriodName(currentPeriod)}
            allSchoolStaff={allSchoolStaff.length > 0 ? allSchoolStaff : staff}
            campuses={campuses || []}
            hasMultipleCampuses={hasMultipleCampuses}
            slips={periodSlips}
            advances={scopedAdvances}
            terminology={terminology}
            loading={loading}
            restrictedCampusId={isAnnexeAdmin ? user.campus_id : null}
            isSuperUser={isSuperUser}
            onPrepareCampus={handlePrepareCampus}
            onPurgeDuplicate={handlePurgeDuplicate}
            onFilterMissingStaff={() => setPreparationStatusFilter('MISSING')}
            onFilterDuplicates={() => setPreparationStatusFilter('DUPLICATE')}
          />
        )}

        <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[760px]">
              <thead className="bg-slate-900 text-white font-black uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-3.5 py-2.5">Employé</th>
                  <th className="px-3.5 py-2.5">Rôle / Contrat</th>
                  <th className="px-3.5 py-2.5 text-right">Base (HTG)</th>
                  <th className="px-3.5 py-2.5 text-right text-emerald-300">Primes (HTG)</th>
                  <th className="px-3.5 py-2.5 text-right text-rose-300">Déductions (HTG)</th>
                  <th className="px-3.5 py-2.5 text-right">Net à Payer (HTG)</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8">
                      <FluidLoadingState 
                        message="Chargement de la gestion de paie & salaires..." 
                        subtext="Calcul des émoluments, retenues, cotisations et bulletins de paie..." 
                      />
                      <SkeletonTable rows={6} />
                    </td>
                  </tr>
                ) : filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-900 font-bold italic">
                      Aucun employé ne correspond aux critères.
                    </td>
                  </tr>
                ) : filteredStaff.map(member => {
                  const slip = slips.find(s => s.period_id === selectedPeriodId && s.staff_id === member.id);
                  const memberAdvances = advances.filter(a => 
                    a.staff_id === member.id && 
                    (a.status === 'APPROVED' || a.status === 'PAID') &&
                    (!a.deduction_period_id || a.deduction_period_id === selectedPeriodId)
                  );
                  // Filter out advances approved AFTER the slip was created (if slip exists)
                  const eligibleAdvances = memberAdvances.filter(a => 
                    !slip || !slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime()
                  );
                  return (
                    <StaffPayrollRow 
                      key={member.id} 
                      member={member} 
                      slip={slip} 
                      memberAdvances={eligibleAdvances}
                      campusName={hasMultipleCampuses ? getCampusName(member.campus_id, member) : undefined}
                      terminology={terminology}
                      duplicateCount={slipCountByStaff[member.id] || 0}
                      onSave={handleSaveSlip} 
                      onDelete={setSlipToDelete}
                      onShowAudit={handleOpenAuditForSlip}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Card View */}
          <div className="md:hidden divide-y divide-slate-100 p-3 sm:p-4 space-y-3 bg-slate-50/50">
            {loading ? (
              <div className="py-8">
                <FluidLoadingState 
                  message="Chargement de la gestion de paie & salaires..." 
                  subtext="Calcul des émoluments, retenues, cotisations et bulletins de paie..." 
                />
                <SkeletonTable rows={4} />
              </div>
            ) : filteredStaff.length === 0 ? (
              <div className="py-8 text-center text-slate-900 font-bold italic bg-white p-6 rounded-2xl border border-slate-200">
                Aucun employé ne correspond aux critères.
              </div>
            ) : filteredStaff.map(member => {
              const slip = slips.find(s => s.period_id === selectedPeriodId && s.staff_id === member.id);
              const memberAdvances = advances.filter(a => 
                a.staff_id === member.id && 
                (a.status === 'APPROVED' || a.status === 'PAID') &&
                (!a.deduction_period_id || a.deduction_period_id === selectedPeriodId)
              );
              const eligibleAdvances = memberAdvances.filter(a => 
                !slip || !slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime()
              );
              return (
                <StaffPayrollCard 
                  key={member.id} 
                  member={member} 
                  slip={slip} 
                  memberAdvances={eligibleAdvances}
                  campusName={hasMultipleCampuses ? getCampusName(member.campus_id, member) : undefined}
                  terminology={terminology}
                  duplicateCount={slipCountByStaff[member.id] || 0}
                  onSave={handleSaveSlip} 
                  onDelete={setSlipToDelete}
                  onShowAudit={handleOpenAuditForSlip}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderArrearsTab = () => {
    // Group unpaid slips by employee (isolated by session & campus)
    const unpaidSlips = scopedSlips.filter(s => s.status === 'UNPAID');
    
    // Global metrics across all unpaid slips
    const totalArrearsGlobal = unpaidSlips.reduce((sum, s) => sum + s.net_salary, 0);
    const totalDeductionsGlobal = unpaidSlips.reduce((sum, s) => sum + (s.deductions || 0), 0);
    const totalSlipsCount = unpaidSlips.length;

    // Distinct periods in unpaid slips for filtering
    const distinctPeriods = Array.from(new Set(unpaidSlips.map(s => s.period_id))).map(periodId => {
      const pObj = periods.find(p => p.id === periodId) || unpaidSlips.find(s => s.period_id === periodId)?.period;
      return {
        id: periodId,
        label: pObj ? getPeriodName(pObj) : 'Période inconnue'
      };
    });

    // Distinct roles in unpaid slips for filtering
    const distinctRoles = Array.from(new Set(unpaidSlips.map(s => s.staff?.role).filter(Boolean))) as string[];

    const arrearsByStaff = unpaidSlips.reduce((acc, slip) => {
      if (!acc[slip.staff_id]) {
        acc[slip.staff_id] = {
          staff: slip.staff,
          totalOwed: 0,
          slips: []
        };
      }
      acc[slip.staff_id].totalOwed += slip.net_salary;
      acc[slip.staff_id].slips.push(slip);
      return acc;
    }, {} as Record<string, { staff: StaffMember | undefined, totalOwed: number, slips: PayrollSlip[] }>);

    let arrearsList = Object.values(arrearsByStaff);

    // Apply filters
    if (searchTerm) {
      const q = searchTerm.toLowerCase().trim();
      arrearsList = arrearsList.filter(arrear => 
        arrear.staff?.first_name.toLowerCase().includes(q) ||
        arrear.staff?.last_name.toLowerCase().includes(q) ||
        arrear.staff?.role?.toLowerCase().includes(q) ||
        arrear.slips.some(s => s.period && getPeriodName(s.period).toLowerCase().includes(q))
      );
    }

    if (arrearsRoleFilter !== 'ALL') {
      arrearsList = arrearsList.filter(arrear => arrear.staff?.role === arrearsRoleFilter);
    }

    if (arrearsPeriodFilter !== 'ALL') {
      arrearsList = arrearsList.filter(arrear => arrear.slips.some(s => s.period_id === arrearsPeriodFilter));
    }

    // Sort
    arrearsList.sort((a, b) => {
      if (arrearsSortBy === 'amount-desc') return b.totalOwed - a.totalOwed;
      if (arrearsSortBy === 'amount-asc') return a.totalOwed - b.totalOwed;
      if (arrearsSortBy === 'name-asc') {
        const nameA = `${a.staff?.last_name || ''} ${a.staff?.first_name || ''}`;
        const nameB = `${b.staff?.last_name || ''} ${b.staff?.first_name || ''}`;
        return nameA.localeCompare(nameB);
      }
      return 0;
    });

    const filteredTotalOwed = arrearsList.reduce((sum, a) => sum + a.totalOwed, 0);
    const totalStaffCount = Object.keys(arrearsByStaff).length;

    // Pagination calculations
    const totalPages = Math.max(1, Math.ceil(arrearsList.length / arrearsItemsPerPage));
    const safeCurrentPage = Math.min(arrearsCurrentPage, totalPages);
    const startIndex = (safeCurrentPage - 1) * arrearsItemsPerPage;
    const paginatedList = arrearsList.slice(startIndex, startIndex + arrearsItemsPerPage);

    return (
      <div className="space-y-3.5 sm:space-y-4 animate-in fade-in duration-300">
        {/* KPI DASHBOARD CARDS - SYNTHÈSE COMPACTE & ÉPURÉE */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* Total Arriérés */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-rose-100 shadow-2xs flex items-center justify-between hover:border-rose-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total des Arriérés Dûs</p>
              <h4 className="text-lg sm:text-xl font-black text-rose-600 mt-0.5 tabular-nums">
                {totalArrearsGlobal.toLocaleString()} <span className="text-xs font-bold text-rose-500">HTG</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">
                Sur {totalSlipsCount} bulletin{totalSlipsCount > 1 ? 's' : ''} impayé{totalSlipsCount > 1 ? 's' : ''}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100/80 flex items-center justify-center text-rose-600 shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
          </div>

          {/* Personnel Concerné */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-indigo-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Personnel Concerné</p>
              <h4 className="text-lg sm:text-xl font-black text-slate-900 mt-0.5 tabular-nums">
                {totalStaffCount} <span className="text-xs font-bold text-slate-500">employé{totalStaffCount > 1 ? 's' : ''}</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">En attente de versement</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100/80 flex items-center justify-center text-indigo-600 shrink-0">
              <Users className="w-5 h-5" />
            </div>
          </div>

          {/* Mois / Périodes en attente */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-amber-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Périodes Non Réglées</p>
              <h4 className="text-lg sm:text-xl font-black text-amber-600 mt-0.5 tabular-nums">
                {distinctPeriods.length} <span className="text-xs font-bold text-amber-600">période{distinctPeriods.length > 1 ? 's' : ''}</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5 truncate max-w-[140px] sm:max-w-[180px]">
                {distinctPeriods.map(p => p.label).slice(0, 2).join(', ')}{distinctPeriods.length > 2 ? '...' : ''}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100/80 flex items-center justify-center text-amber-600 shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
          </div>

          {/* Déductions / Avances récupérées - OPTIMISÉ POUR L'EXPERT PAIE */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-emerald-200 transition-all">
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Déductions Retenues</p>
                <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded-md border border-emerald-200">Expert</span>
              </div>
              <h4 className="text-lg sm:text-xl font-black text-emerald-600 mt-0.5 tabular-nums">
                {totalDeductionsGlobal.toLocaleString()} <span className="text-xs font-bold text-emerald-500">HTG</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">Avances & prêts décomptés</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100/80 flex items-center justify-center text-emerald-600 shrink-0">
              <HandCoins className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* BARRE D'OUTILS MODERNE ADAPTATIVE SUR UNE SEULE LIGNE & ULTRA-RESPONSIVE */}
        <div className="bg-white p-2 sm:p-2.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-2 sm:gap-2.5">
          {/* Groupe Filtres & Recherche : s'adapte sur une seule ligne fluide sans décrochage intempestif */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0 overflow-x-auto no-scrollbar py-0.5">
            {/* Recherche Pill avec largeur contrôlée et flexible */}
            <div className="relative w-full sm:w-44 md:w-48 lg:w-56 xl:w-64 shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Rechercher nom, rôle..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setArrearsCurrentPage(1);
                }}
                className="w-full pl-8 pr-7 py-1.5 sm:py-2 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 rounded-full text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all shadow-2xs"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setArrearsCurrentPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded-full transition-colors cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Filtre par Poste / Rôle avec SelectPill */}
            {distinctRoles.length > 0 && (
              <div className="shrink-0">
                <SelectPill
                  options={[
                    { value: 'ALL', label: `Tous les rôles (${distinctRoles.length})`, icon: Users },
                    ...distinctRoles.map(role => ({ value: role, label: role, icon: Award }))
                  ]}
                  value={arrearsRoleFilter}
                  onChange={(val) => {
                    setArrearsRoleFilter(val);
                    setArrearsCurrentPage(1);
                  }}
                  variant="pill"
                  size="sm"
                  colorScheme="slate"
                  icon={Users}
                  searchable={distinctRoles.length > 6}
                  portal={true}
                />
              </div>
            )}

            {/* Filtre par Période avec SelectPill */}
            {distinctPeriods.length > 1 && (
              <div className="shrink-0">
                <SelectPill
                  options={[
                    { value: 'ALL', label: `Toutes périodes (${distinctPeriods.length})`, icon: Calendar },
                    ...distinctPeriods.map(period => ({ value: period.id, label: period.label, icon: Calendar }))
                  ]}
                  value={arrearsPeriodFilter}
                  onChange={(val) => {
                    setArrearsPeriodFilter(val);
                    setArrearsCurrentPage(1);
                  }}
                  variant="pill"
                  size="sm"
                  colorScheme="slate"
                  icon={Calendar}
                  portal={true}
                />
              </div>
            )}

            {/* Tri avec SelectPill compact */}
            <div className="shrink-0">
              <SelectPill
                options={[
                  { value: 'amount-desc', label: 'Montant dû (Max)', icon: ArrowUpDown },
                  { value: 'amount-asc', label: 'Montant dû (Min)', icon: ArrowUpDown },
                  { value: 'name-asc', label: "Nom (A-Z)", icon: ArrowUpDown },
                ]}
                value={arrearsSortBy}
                onChange={(val) => setArrearsSortBy(val as any)}
                variant="pill"
                size="sm"
                colorScheme="slate"
                icon={ArrowUpDown}
                portal={true}
              />
            </div>
          </div>

          {/* COMMUTATEUR DE VUE & TOTAL SÉLECTIONNÉ */}
          <div className="flex items-center justify-between md:justify-end gap-2 shrink-0 pt-1.5 md:pt-0 border-t md:border-t-0 border-slate-100">
            {filteredTotalOwed > 0 && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-rose-50/80 border border-rose-200/80 rounded-full text-xs font-bold text-rose-700 whitespace-nowrap shrink-0">
                <span className="text-slate-400 font-medium hidden xl:inline">Total sélection :</span>
                <span className="text-slate-400 font-medium xl:hidden">Total :</span>
                <strong className="text-rose-600 tabular-nums">{filteredTotalOwed.toLocaleString()} HTG</strong>
              </div>
            )}

            <div className="flex items-center p-0.5 bg-slate-100/90 border border-slate-200 rounded-full shrink-0">
              <button
                type="button"
                onClick={() => setArrearsViewMode('table')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  arrearsViewMode === 'table'
                    ? 'bg-white text-indigo-600 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher sous forme de tableau"
              >
                <Table size={13} />
                <span>Tableau</span>
              </button>

              <button
                type="button"
                onClick={() => setArrearsViewMode('cards')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  arrearsViewMode === 'cards'
                    ? 'bg-white text-indigo-600 shadow-2xs font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Afficher sous forme de cartes"
              >
                <LayoutGrid size={13} />
                <span>Cartes</span>
              </button>
            </div>
          </div>
        </div>

        {/* CONTENU PRINCIPAL SELON LA VUE SÉLECTIONNÉE */}
        {paginatedList.length === 0 ? (
          /* État vide soigné */
          <div className="text-center py-16 px-4 bg-white rounded-2xl shadow-2xs border border-slate-200/80">
            <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-3.5 border border-emerald-100/80">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">
              {unpaidSlips.length === 0 ? 'Aucun arriéré de salaire' : 'Aucun résultat correspondant'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto mt-1">
              {unpaidSlips.length === 0 
                ? 'Tous les salaires préparés ont été intégralement payés pour cet établissement.'
                : 'Aucun employé avec des arriérés ne correspond aux critères de recherche ou de filtre sélectionnés.'}
            </p>
            {(searchTerm || arrearsRoleFilter !== 'ALL' || arrearsPeriodFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setArrearsRoleFilter('ALL');
                  setArrearsPeriodFilter('ALL');
                }}
                className="mt-4 px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-xl transition-all cursor-pointer inline-flex items-center gap-2"
              >
                <RefreshCcw size={13} />
                Réinitialiser les filtres
              </button>
            )}
          </div>
        ) : arrearsViewMode === 'table' ? (
          /* 1. VUE TABLEAU MODERNE & ÉPURÉE */
          <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-3 sm:px-4">Employé</th>
                    <th className="py-2.5 px-3 sm:px-4">Périodes Impayées</th>
                    <th className="py-2.5 px-3 sm:px-4">
                      <div className="flex items-center gap-1">
                        <span>Déductions & Avances</span>
                        <span className="text-[9px] font-black text-emerald-700 bg-emerald-100/90 px-1 rounded">Expert</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 sm:px-4 text-right">Total Net Dû</th>
                    <th className="py-2.5 px-3 sm:px-4 text-center">Action de Paiement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedList.map((arrear) => {
                    const initials = `${arrear.staff?.first_name?.charAt(0) || ''}${arrear.staff?.last_name?.charAt(0) || ''}`;
                    const formattedName = formatStudentName(arrear.staff?.last_name, arrear.staff?.first_name).fullName;
                    
                    // Calcul des avances totales déduites pour cet employé
                    const totalDeductionsForStaff = arrear.slips.reduce((sum, s) => sum + (s.deductions || 0), 0);

                    return (
                      <tr key={arrear.staff?.id} className="hover:bg-slate-50/70 transition-colors group">
                        {/* Employé */}
                        <td className="py-2.5 px-3 sm:px-4 whitespace-nowrap align-middle">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-700 font-black text-xs flex items-center justify-center shrink-0">
                              {initials}
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 text-xs sm:text-sm group-hover:text-indigo-600 transition-colors">
                                {formattedName}
                              </div>
                              <div className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                                {arrear.staff?.role || 'Personnel'}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Périodes Impayées */}
                        <td className="py-2.5 px-3 sm:px-4 align-middle">
                          <div className="flex flex-wrap gap-1 max-w-xs">
                            {arrear.slips.map((slip) => (
                              <span
                                key={slip.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shadow-2xs"
                              >
                                <Calendar size={10} className="text-amber-600 shrink-0" />
                                <span>{slip.period ? getPeriodName(slip.period) : 'Période'}</span>
                                <span className="font-bold text-amber-950">({slip.net_salary.toLocaleString()} G)</span>
                              </span>
                            ))}
                            {arrear.slips.length > 1 && (
                              <span className="text-[10px] font-bold text-slate-500 self-center">
                                ({arrear.slips.length} mois)
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Déductions & Avances - EXPERT PAIE INTERACTIF */}
                        <td className="py-2.5 px-3 sm:px-4 whitespace-nowrap align-middle">
                          {totalDeductionsForStaff > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setExpertAdvanceData({
                                  staff: arrear.staff,
                                  slip: arrear.slips[0],
                                  advances: advances.filter(a => a.staff_id === arrear.staff.id)
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-black bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200/90 shadow-2xs transition-all cursor-pointer group/adv"
                              title="Audit Expert Paie : Voir détail de l'avance déduite pour cet employé"
                            >
                              <HandCoins size={11} className="text-emerald-600" />
                              <span>- {totalDeductionsForStaff.toLocaleString()} HTG</span>
                              <Sparkles size={10} className="text-amber-500 group-hover/adv:scale-125 transition-transform" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-medium italic">Aucune déduction</span>
                          )}
                        </td>

                        {/* Total Net Dû */}
                        <td className="py-2.5 px-3 sm:px-4 text-right whitespace-nowrap align-middle">
                          <div className="font-black text-xs sm:text-sm text-rose-600 tabular-nums">
                            {arrear.totalOwed.toLocaleString()} <span className="text-[10px] font-bold text-rose-500">HTG</span>
                          </div>
                          {totalDeductionsForStaff > 0 ? (
                            <div className="text-[9px] sm:text-[10px] font-medium text-slate-400">
                              Brut : {(arrear.totalOwed + totalDeductionsForStaff).toLocaleString()} G
                            </div>
                          ) : (
                            <div className="text-[9px] sm:text-[10px] font-medium text-slate-400">
                              {arrear.slips.length === 1 ? '1 versement' : `${arrear.slips.length} versements`}
                            </div>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-2.5 px-3 sm:px-4 text-center whitespace-nowrap align-middle">
                          {canValidate ? (
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              {arrear.slips.map((slip) => (
                                <div key={slip.id} className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSlip(slip);
                                      setShowPaymentModal(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs rounded-lg shadow-2xs hover:shadow transition-all cursor-pointer"
                                    title={`Payer ${slip.period ? getPeriodName(slip.period) : 'la période'}`}
                                  >
                                    <DollarSign size={12} />
                                    <span>Payer {slip.period ? MONTHS[slip.period.month - 1]?.slice(0, 4) : ''}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAuditForSlip(slip, arrear.staff)}
                                    className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100"
                                    title="Historique d'audit des modifications de cette fiche"
                                  >
                                    <History size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <span className="text-xs text-slate-400 italic">Lecture seule</span>
                              {arrear.slips[0] && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAuditForSlip(arrear.slips[0], arrear.staff)}
                                  className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                  title="Historique d'audit des modifications"
                                >
                                  <History size={13} />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* 2. VUE CARTES / LISTE MODERNE & ÉPURÉE */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-3.5">
            {paginatedList.map((arrear) => {
              const initials = `${arrear.staff?.first_name?.charAt(0) || ''}${arrear.staff?.last_name?.charAt(0) || ''}`;
              const formattedName = formatStudentName(arrear.staff?.last_name, arrear.staff?.first_name).fullName;
              const totalDeductionsForStaff = arrear.slips.reduce((sum, s) => sum + (s.deductions || 0), 0);

              return (
                <div 
                  key={arrear.staff?.id} 
                  className="bg-white rounded-xl sm:rounded-2xl shadow-2xs border border-slate-200/80 hover:border-slate-300 hover:shadow-xs transition-all overflow-hidden flex flex-col justify-between"
                >
                  {/* Carte Header */}
                  <div className="p-3 sm:p-3.5 bg-gradient-to-b from-slate-50/80 to-white border-b border-slate-100 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-indigo-50 border border-indigo-100 text-indigo-700 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-2xs">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                          {formattedName}
                        </h4>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="inline-block text-[10px] font-semibold text-slate-600 bg-slate-100/90 px-1.5 py-0.2 rounded">
                            {arrear.staff?.role || 'Personnel'}
                          </span>
                          {totalDeductionsForStaff > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setExpertAdvanceData({
                                  staff: arrear.staff,
                                  slip: arrear.slips[0],
                                  advances: advances.filter(a => a.staff_id === arrear.staff.id)
                                });
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                              title="Audit Avance Déduite (Expert Paie)"
                            >
                              <HandCoins size={10} className="text-emerald-600" />
                              <span>-{totalDeductionsForStaff.toLocaleString()} G</span>
                              <Sparkles size={9} className="text-amber-500" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Total Net Dû</p>
                      <p className="text-sm sm:text-base font-black text-rose-600 tabular-nums">
                        {arrear.totalOwed.toLocaleString()} <span className="text-[10px] font-bold text-rose-500">HTG</span>
                      </p>
                      {totalDeductionsForStaff > 0 && (
                        <p className="text-[9px] font-semibold text-slate-400">
                          Brut : {(arrear.totalOwed + totalDeductionsForStaff).toLocaleString()} G
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Carte Corps : Liste des mois impayés */}
                  <div className="p-3 sm:p-3.5 space-y-2 flex-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      <span>Mois impayés</span>
                      <span>{arrear.slips.length} bulletin{arrear.slips.length > 1 ? 's' : ''}</span>
                    </div>

                    <div className="space-y-1.5">
                      {arrear.slips.map((slip) => {
                        const memberAdvances = advances.filter(a => 
                          a.staff_id === slip.staff_id && 
                          (a.status === 'APPROVED' || a.status === 'PAID')
                        );
                        const currentAdvances = memberAdvances.filter(a => 
                          !slip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(slip.created_at).getTime()
                        );
                        const futureAdvances = memberAdvances.filter(a => 
                          slip.created_at && new Date(a.approved_at || a.requested_at).getTime() > new Date(slip.created_at).getTime()
                        );

                        const totalCurrentAdvanceAmount = currentAdvances.reduce((sum, a) => sum + a.amount, 0);
                        const totalFutureAdvanceAmount = futureAdvances.reduce((sum, a) => sum + a.amount, 0);
                        const hasDiscrepancy = slip.deductions !== totalCurrentAdvanceAmount;

                        return (
                          <div 
                            key={slip.id} 
                            className={`p-2.5 rounded-xl border transition-all ${
                              hasDiscrepancy 
                                ? 'bg-rose-50/70 border-rose-200' 
                                : 'bg-slate-50/80 hover:bg-white border-slate-200/70 hover:border-indigo-200 shadow-2xs'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <Calendar size={12} className="text-slate-400" />
                                  <span className="font-bold text-slate-800 text-xs">
                                    {slip.period ? getPeriodName(slip.period) : 'Période inconnue'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <span className="text-[11px] font-semibold text-slate-600">
                                    Net : <strong className="text-slate-900">{slip.net_salary.toLocaleString()} HTG</strong>
                                  </span>
                                  {slip.deductions > 0 && (
                                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200">
                                      -{slip.deductions.toLocaleString()} G
                                    </span>
                                  )}
                                  {hasDiscrepancy && (
                                    <span className="text-[10px] font-bold text-rose-600 flex items-center gap-0.5 animate-pulse">
                                      <AlertCircle size={9} /> Écart avance
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleOpenAuditForSlip(slip, arrear.staff)}
                                  className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100"
                                  title="Historique des modifications de cette fiche"
                                >
                                  <History size={13} />
                                </button>
                                {canValidate && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSlip(slip);
                                      setShowPaymentModal(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-xs font-bold transition-all shadow-2xs hover:shadow cursor-pointer"
                                  >
                                    <DollarSign size={12} />
                                    <span>Payer</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Informations sur les avances */}
                            {(totalCurrentAdvanceAmount > 0 || totalFutureAdvanceAmount > 0) && (
                              <div className="mt-1.5 pt-1.5 border-t border-slate-200/60 flex flex-wrap gap-1.5">
                                {totalCurrentAdvanceAmount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpertAdvanceData({
                                        staff: arrear.staff,
                                        slip: slip,
                                        advances: memberAdvances
                                      });
                                    }}
                                    className="text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md border border-amber-200 flex items-center gap-1 cursor-pointer"
                                    title="Voir détail de l'avance"
                                  >
                                    <HandCoins size={10} className="text-amber-600" />
                                    <span>Avance déduite : {totalCurrentAdvanceAmount.toLocaleString()} HTG</span>
                                  </button>
                                )}
                                {totalFutureAdvanceAmount > 0 && (
                                  <span className="text-[10px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-md border border-blue-200">
                                    Report : {totalFutureAdvanceAmount.toLocaleString()} HTG
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* BARRE DE PAGINATION MODERNE (COMMUNE AUX 2 VUES) */}
        {arrearsList.length > 0 && (
          <div className="px-3.5 sm:px-5 py-2.5 bg-white rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 w-full sm:w-auto text-slate-600 font-medium">
              <span>
                Affichage de <strong className="text-slate-900">{arrearsList.length === 0 ? 0 : (safeCurrentPage - 1) * arrearsItemsPerPage + 1}</strong> à <strong className="text-slate-900">{Math.min(safeCurrentPage * arrearsItemsPerPage, arrearsList.length)}</strong> sur <strong className="text-slate-900">{arrearsList.length}</strong> employé{arrearsList.length > 1 ? 's' : ''}
              </span>

              {/* Sélecteur de pagination avec SelectPill */}
              <div className="flex items-center gap-1.5 pl-2 sm:border-l sm:border-slate-200">
                <span className="text-slate-500 text-[11px]">Afficher :</span>
                <SelectPill
                  options={[
                    { value: '6', label: '6 / page' },
                    { value: '10', label: '10 / page' },
                    { value: '15', label: '15 / page' },
                    { value: '25', label: '25 / page' },
                    { value: '50', label: '50 / page' },
                  ]}
                  value={arrearsItemsPerPage.toString()}
                  onChange={(val) => {
                    setArrearsItemsPerPage(Number(val));
                    setArrearsCurrentPage(1);
                  }}
                  variant="pill"
                  size="xs"
                  colorScheme="slate"
                  portal={true}
                />
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                {/* Première page */}
                <button
                  type="button"
                  onClick={() => setArrearsCurrentPage(1)}
                  disabled={safeCurrentPage === 1}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                  title="Première page"
                >
                  <ChevronsLeft size={15} />
                </button>

                {/* Page précédente */}
                <button
                  type="button"
                  onClick={() => setArrearsCurrentPage(p => Math.max(1, p - 1))}
                  disabled={safeCurrentPage === 1}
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
                      return Math.abs(page - safeCurrentPage) <= 1;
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
                          type="button"
                          onClick={() => setArrearsCurrentPage(item as number)}
                          className={`min-w-[28px] h-7 px-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            safeCurrentPage === item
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
                  type="button"
                  onClick={() => setArrearsCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={safeCurrentPage === totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                  title="Page suivante"
                >
                  <ChevronRight size={15} />
                </button>

                {/* Dernière page */}
                <button
                  type="button"
                  onClick={() => setArrearsCurrentPage(totalPages)}
                  disabled={safeCurrentPage === totalPages}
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
    );
  };

  const renderHistoryTab = () => {
    // All paid slips in current session & campus
    const allPaidSlips = scopedSlips.filter(s => s.status === 'PAID');
    
    // Global KPI metrics
    const totalPaidGlobal = allPaidSlips.reduce((sum, s) => sum + s.net_salary, 0);
    const totalPaidCount = allPaidSlips.length;
    const averagePayment = totalPaidCount > 0 ? Math.round(totalPaidGlobal / totalPaidCount) : 0;

    // Distinct periods for filter dropdown
    const distinctPeriods = Array.from(new Set(allPaidSlips.map(s => s.period_id))).map(periodId => {
      const pObj = periods.find(p => p.id === periodId) || allPaidSlips.find(s => s.period_id === periodId)?.period;
      return {
        id: periodId,
        label: pObj ? getPeriodName(pObj) : 'Période inconnue'
      };
    });

    // Distinct payment methods for filter dropdown
    const distinctMethods = Array.from(new Set(allPaidSlips.map(s => s.payment_method).filter(Boolean))) as string[];

    // Filtering
    let paidSlips = [...allPaidSlips];

    if (searchTerm) {
      const q = searchTerm.toLowerCase().trim();
      paidSlips = paidSlips.filter(slip => 
        slip.staff?.first_name?.toLowerCase().includes(q) ||
        slip.staff?.last_name?.toLowerCase().includes(q) ||
        slip.staff?.role?.toLowerCase().includes(q) ||
        slip.payment_method?.toLowerCase().includes(q) ||
        slip.notes?.toLowerCase().includes(q) ||
        slip.paid_by_user?.full_name?.toLowerCase().includes(q) ||
        (slip.period && getPeriodName(slip.period).toLowerCase().includes(q))
      );
    }

    if (historyPeriodFilter !== 'ALL') {
      paidSlips = paidSlips.filter(slip => slip.period_id === historyPeriodFilter);
    }

    if (historyMethodFilter !== 'ALL') {
      paidSlips = paidSlips.filter(slip => slip.payment_method === historyMethodFilter);
    }

    // Sorting
    paidSlips.sort((a, b) => {
      if (historySortBy === 'date-desc') {
        return new Date(b.payment_date || 0).getTime() - new Date(a.payment_date || 0).getTime();
      }
      if (historySortBy === 'date-asc') {
        return new Date(a.payment_date || 0).getTime() - new Date(b.payment_date || 0).getTime();
      }
      if (historySortBy === 'amount-desc') {
        return b.net_salary - a.net_salary;
      }
      if (historySortBy === 'amount-asc') {
        return a.net_salary - b.net_salary;
      }
      if (historySortBy === 'name-asc') {
        const nameA = `${a.staff?.last_name || ''} ${a.staff?.first_name || ''}`;
        const nameB = `${b.staff?.last_name || ''} ${b.staff?.first_name || ''}`;
        return nameA.localeCompare(nameB);
      }
      return 0;
    });

    const filteredTotalPaid = paidSlips.reduce((sum, s) => sum + s.net_salary, 0);

    // Pagination calculations
    const totalPages = Math.max(1, Math.ceil(paidSlips.length / historyItemsPerPage));
    const safeCurrentPage = Math.min(historyCurrentPage, totalPages);
    const startIndex = (safeCurrentPage - 1) * historyItemsPerPage;
    const paginatedSlips = paidSlips.slice(startIndex, startIndex + historyItemsPerPage);

    return (
      <div className="space-y-3.5 sm:space-y-4 animate-in fade-in duration-300">
        {/* KPI DASHBOARD CARDS - SYNTHÈSE DES DÉCAISSEMENTS COMPACTE */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* Total Décaissé */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-emerald-100 shadow-2xs flex items-center justify-between hover:border-emerald-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Décaissé (Paies)</p>
              <h4 className="text-lg sm:text-xl font-black text-emerald-600 mt-0.5 tabular-nums">
                {totalPaidGlobal.toLocaleString()} <span className="text-xs font-bold text-emerald-500">HTG</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">
                Sur {totalPaidCount} versement{totalPaidCount > 1 ? 's' : ''} enregistré{totalPaidCount > 1 ? 's' : ''}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100/80 flex items-center justify-center text-emerald-600 shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>

          {/* Nombre de Versements */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-indigo-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Versements Effectués</p>
              <h4 className="text-lg sm:text-xl font-black text-slate-900 mt-0.5 tabular-nums">
                {totalPaidCount} <span className="text-xs font-bold text-slate-500">bulletin{totalPaidCount > 1 ? 's' : ''}</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">Salaires réglés et archivés</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100/80 flex items-center justify-center text-indigo-600 shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          {/* Moyenne par versement */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-blue-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Moyenne par Versement</p>
              <h4 className="text-lg sm:text-xl font-black text-blue-600 mt-0.5 tabular-nums">
                {averagePayment.toLocaleString()} <span className="text-xs font-bold text-blue-500">HTG</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5">Salaire net moyen versé</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100/80 flex items-center justify-center text-blue-600 shrink-0">
              <BarChart3 className="w-5 h-5" />
            </div>
          </div>

          {/* Périodes couvertes */}
          <div className="bg-white p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between hover:border-amber-200 transition-all">
            <div>
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Périodes Couvertes</p>
              <h4 className="text-lg sm:text-xl font-black text-amber-600 mt-0.5 tabular-nums">
                {distinctPeriods.length} <span className="text-xs font-bold text-amber-600">période{distinctPeriods.length > 1 ? 's' : ''}</span>
              </h4>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-medium mt-0.5 truncate max-w-[140px] sm:max-w-[180px]">
                {distinctPeriods.map(p => p.label).slice(0, 2).join(', ')}{distinctPeriods.length > 2 ? '...' : ''}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100/80 flex items-center justify-center text-amber-600 shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* BARRE D'OUTILS MODERNE ADAPTATIVE SUR UNE SEULE LIGNE & ULTRA-RESPONSIVE */}
        <div className="bg-white p-2 sm:p-2.5 rounded-xl sm:rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-2 sm:gap-2.5">
          {/* Groupe Filtres & Recherche : s'adapte sur une seule ligne fluide sans décrochage intempestif */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0 overflow-x-auto no-scrollbar py-0.5">
            {/* Recherche Pill avec largeur contrôlée et flexible */}
            <div className="relative w-full sm:w-44 md:w-48 lg:w-56 xl:w-64 shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Rechercher employé, rôle, mode..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setHistoryCurrentPage(1);
                }}
                className="w-full pl-8 pr-7 py-1.5 sm:py-2 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 rounded-full text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all shadow-2xs"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setHistoryCurrentPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded-full transition-colors cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Filtre par Période avec SelectPill */}
            {distinctPeriods.length > 0 && (
              <div className="shrink-0">
                <SelectPill
                  options={[
                    { value: 'ALL', label: `Toutes périodes (${distinctPeriods.length})`, icon: Calendar },
                    ...distinctPeriods.map(p => ({ value: p.id, label: p.label, icon: Calendar }))
                  ]}
                  value={historyPeriodFilter}
                  onChange={(val) => {
                    setHistoryPeriodFilter(val);
                    setHistoryCurrentPage(1);
                  }}
                  variant="pill"
                  size="sm"
                  colorScheme="slate"
                  icon={Calendar}
                  portal={true}
                />
              </div>
            )}

            {/* Filtre par Méthode de paiement avec SelectPill */}
            {distinctMethods.length > 0 && (
              <div className="shrink-0">
                <SelectPill
                  options={[
                    { value: 'ALL', label: `Tous les modes (${distinctMethods.length})`, icon: CreditCard },
                    ...distinctMethods.map(m => ({ value: m, label: m, icon: CreditCard }))
                  ]}
                  value={historyMethodFilter}
                  onChange={(val) => {
                    setHistoryMethodFilter(val);
                    setHistoryCurrentPage(1);
                  }}
                  variant="pill"
                  size="sm"
                  colorScheme="slate"
                  icon={CreditCard}
                  portal={true}
                />
              </div>
            )}

            {/* Tri avec SelectPill compact */}
            <div className="shrink-0">
              <SelectPill
                options={[
                  { value: 'date-desc', label: 'Date (Plus récent)', icon: ArrowUpDown },
                  { value: 'date-asc', label: 'Date (Plus ancien)', icon: ArrowUpDown },
                  { value: 'amount-desc', label: 'Montant (Plus élevé)', icon: ArrowUpDown },
                  { value: 'amount-asc', label: 'Montant (Plus faible)', icon: ArrowUpDown },
                  { value: 'name-asc', label: "Nom (A-Z)", icon: ArrowUpDown },
                ]}
                value={historySortBy}
                onChange={(val) => setHistorySortBy(val as any)}
                variant="pill"
                size="sm"
                colorScheme="slate"
                icon={ArrowUpDown}
                portal={true}
              />
            </div>
          </div>

          {/* Indicateur de total sélectionné & reset & bouton Audit */}
          <div className="flex items-center justify-between md:justify-end gap-2 shrink-0 pt-1.5 md:pt-0 border-t md:border-t-0 border-slate-100">
            {filteredTotalPaid > 0 && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50/80 border border-emerald-200/80 rounded-full text-xs font-bold text-emerald-800 whitespace-nowrap shrink-0">
                <span className="text-slate-400 font-medium hidden xl:inline">Total payé :</span>
                <span className="text-slate-400 font-medium xl:hidden">Total :</span>
                <strong className="text-emerald-700 tabular-nums">{filteredTotalPaid.toLocaleString()} HTG</strong>
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenGlobalAudit}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/90 rounded-full text-xs font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap"
              title="Consulter l'historique complet d'audit et traçabilité des fiches de paie"
            >
              <History size={13} className="text-indigo-600" />
              <span>Traçabilité & Audit</span>
            </button>

            {(searchTerm || historyPeriodFilter !== 'ALL' || historyMethodFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setHistoryPeriodFilter('ALL');
                  setHistoryMethodFilter('ALL');
                  setHistoryCurrentPage(1);
                }}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-full transition-all cursor-pointer inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                title="Réinitialiser tous les filtres"
              >
                <RefreshCcw size={11} />
                <span className="hidden sm:inline">Effacer</span>
              </button>
            )}
          </div>
        </div>

        {/* TABLEAU DES PAIEMENTS COMPACT & ÉPURÉ */}
        <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-3 sm:px-4">Date & Heure</th>
                  <th className="py-2.5 px-3 sm:px-4">Employé</th>
                  <th className="py-2.5 px-3 sm:px-4">Période</th>
                  <th className="py-2.5 px-3 sm:px-4 text-right">Montant Net Payé</th>
                  <th className="py-2.5 px-3 sm:px-4">Mode de Règlement</th>
                  <th className="py-2.5 px-3 sm:px-4 text-center">Traité par</th>
                  <th className="py-2.5 px-3 sm:px-4 text-center">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedSlips.map((slip) => {
                  const initials = `${slip.staff?.first_name?.charAt(0) || ''}${slip.staff?.last_name?.charAt(0) || ''}`;
                  const formattedName = formatStudentName(slip.staff?.last_name, slip.staff?.first_name).fullName;

                  // Méthode badge color
                  const methodStr = slip.payment_method || 'Espèces';
                  let methodBadgeClass = 'bg-slate-100 text-slate-700 border-slate-200';
                  if (methodStr.toLowerCase().includes('espèce')) {
                    methodBadgeClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                  } else if (methodStr.toLowerCase().includes('chèque')) {
                    methodBadgeClass = 'bg-indigo-50 text-indigo-800 border-indigo-200';
                  } else if (methodStr.toLowerCase().includes('moncash')) {
                    methodBadgeClass = 'bg-rose-50 text-rose-800 border-rose-200';
                  } else if (methodStr.toLowerCase().includes('virement') || methodStr.toLowerCase().includes('transfert')) {
                    methodBadgeClass = 'bg-blue-50 text-blue-800 border-blue-200';
                  }

                  return (
                    <tr key={slip.id} className="hover:bg-slate-50/70 transition-colors group">
                      {/* Date & Heure */}
                      <td className="py-2.5 px-3 sm:px-4 whitespace-nowrap align-middle">
                        <div className="font-bold text-slate-800 flex items-center gap-1.5">
                          <Calendar size={12} className="text-slate-400" />
                          <span>{slip.payment_date ? new Date(slip.payment_date).toLocaleDateString('fr-FR') : '-'}</span>
                        </div>
                        {slip.payment_date && (
                          <div className="text-[10px] text-slate-400 font-medium pl-4.5">
                            {new Date(slip.payment_date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </td>

                      {/* Employé */}
                      <td className="py-2.5 px-3 sm:px-4 whitespace-nowrap align-middle">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-700 font-black text-xs flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">
                              {formattedName}
                            </div>
                            <div className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                              {slip.staff?.role || 'Personnel'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Période */}
                      <td className="py-2.5 px-3 sm:px-4 whitespace-nowrap align-middle">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shadow-2xs">
                          <Calendar size={11} className="text-amber-600 shrink-0" />
                          <span>{slip.period ? getPeriodName(slip.period) : 'Période'}</span>
                        </span>
                      </td>

                      {/* Montant Net Payé */}
                      <td className="py-2.5 px-3 sm:px-4 text-right whitespace-nowrap align-middle">
                        <div className="font-black text-xs sm:text-sm text-emerald-600 tabular-nums">
                          {slip.net_salary.toLocaleString()} <span className="text-[10px] font-bold text-emerald-500">HTG</span>
                        </div>
                        {slip.deductions > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (slip.staff) {
                                setExpertAdvanceData({
                                  staff: slip.staff,
                                  slip: slip,
                                  advances: advances.filter(a => a.staff_id === slip.staff?.id)
                                });
                              }
                            }}
                            className="text-[9px] sm:text-[10px] font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-1.5 py-0.2 rounded border border-emerald-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
                            title="Audit de l'avance déduite pour cette paie"
                          >
                            <HandCoins size={9} />
                            <span>Déduction : -{slip.deductions.toLocaleString()} G</span>
                            <Sparkles size={8} className="text-amber-500" />
                          </button>
                        )}
                      </td>

                      {/* Mode de Règlement & Référence */}
                      <td className="py-2.5 px-3 sm:px-4 align-middle">
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.2 rounded-md text-[10px] sm:text-[11px] font-bold border w-fit shadow-2xs ${methodBadgeClass}`}>
                            <CreditCard size={10} />
                            <span>{methodStr}</span>
                          </span>
                          {slip.notes && (
                            <span className="text-[10px] text-slate-500 font-medium max-w-xs truncate" title={slip.notes}>
                              {slip.notes}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Traité par */}
                      <td className="py-2.5 px-3 sm:px-4 text-center whitespace-nowrap align-middle">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 bg-indigo-50/80 border border-indigo-100 px-2 py-0.5 rounded-lg shadow-2xs">
                          <User size={11} className="text-indigo-500" />
                          <span>{slip.paid_by_user?.full_name || slip.paid_by || 'Système'}</span>
                        </span>
                      </td>

                      {/* Audit */}
                      <td className="py-2.5 px-3 sm:px-4 text-center whitespace-nowrap align-middle">
                        <button
                          type="button"
                          onClick={() => handleOpenAuditForSlip(slip, slip.staff)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-indigo-100 shadow-2xs"
                          title="Historique des modifications de cette fiche"
                        >
                          <History size={14} className="inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {paginatedSlips.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center">
                      <div className="w-10 h-10 bg-slate-100 text-slate-400 rounded-xl flex items-center justify-center mx-auto mb-2">
                        <Clock className="w-5 h-5" />
                      </div>
                      <h4 className="text-sm font-bold text-slate-800">
                        {allPaidSlips.length === 0 ? 'Aucun historique de paiement' : 'Aucun versement correspondant'}
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto mt-0.5">
                        {allPaidSlips.length === 0
                          ? 'Les paiements validés apparaîtront automatiquement dans ce journal d’historique.'
                          : 'Modifiez vos filtres ou termes de recherche pour afficher les enregistrements.'}
                      </p>
                      {(searchTerm || historyPeriodFilter !== 'ALL' || historyMethodFilter !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchTerm('');
                            setHistoryPeriodFilter('ALL');
                            setHistoryMethodFilter('ALL');
                            setHistoryCurrentPage(1);
                          }}
                          className="mt-2.5 px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs rounded-full transition-all cursor-pointer inline-flex items-center gap-1"
                        >
                          <RefreshCcw size={11} />
                          Réinitialiser les filtres
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* BARRE DE PAGINATION MODERNE COMPACTE AVEC SELECTPILL */}
          {paidSlips.length > 0 && (
            <div className="px-3.5 sm:px-5 py-2.5 bg-white border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 w-full sm:w-auto text-slate-600 font-medium">
                <span>
                  Affichage de <strong className="text-slate-900">{paidSlips.length === 0 ? 0 : (safeCurrentPage - 1) * historyItemsPerPage + 1}</strong> à <strong className="text-slate-900">{Math.min(safeCurrentPage * historyItemsPerPage, paidSlips.length)}</strong> sur <strong className="text-slate-900">{paidSlips.length}</strong> versement{paidSlips.length > 1 ? 's' : ''}
                </span>

                {/* Sélecteur de pagination avec SelectPill */}
                <div className="flex items-center gap-1.5 pl-2 sm:border-l sm:border-slate-200">
                  <span className="text-slate-500 text-[11px]">Afficher :</span>
                  <SelectPill
                    options={[
                      { value: '10', label: '10 / page' },
                      { value: '15', label: '15 / page' },
                      { value: '25', label: '25 / page' },
                      { value: '50', label: '50 / page' },
                      { value: '100', label: '100 / page' },
                    ]}
                    value={historyItemsPerPage.toString()}
                    onChange={(val) => {
                      setHistoryItemsPerPage(Number(val));
                      setHistoryCurrentPage(1);
                    }}
                    variant="pill"
                    size="xs"
                    colorScheme="slate"
                    portal={true}
                  />
                </div>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  {/* Première page */}
                  <button
                    type="button"
                    onClick={() => setHistoryCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                    title="Première page"
                  >
                    <ChevronsLeft size={14} />
                  </button>

                  {/* Page précédente */}
                  <button
                    type="button"
                    onClick={() => setHistoryCurrentPage(p => Math.max(1, p - 1))}
                    disabled={safeCurrentPage === 1}
                    className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                    title="Page précédente"
                  >
                    <ChevronLeft size={14} />
                  </button>

                  {/* Numéros de page avec fenêtre dynamique */}
                  <div className="flex items-center gap-1 mx-1">
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter(page => {
                        if (totalPages <= 7) return true;
                        if (page === 1 || page === totalPages) return true;
                        return Math.abs(page - safeCurrentPage) <= 1;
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
                            type="button"
                            onClick={() => setHistoryCurrentPage(item as number)}
                            className={`min-w-[26px] h-6 px-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              safeCurrentPage === item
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
                    type="button"
                    onClick={() => setHistoryCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                    title="Page suivante"
                  >
                    <ChevronRight size={14} />
                  </button>

                  {/* Dernière page */}
                  <button
                    type="button"
                    onClick={() => setHistoryCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer shadow-2xs"
                    title="Dernière page"
                  >
                    <ChevronsRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderAdvancesTab = () => {
    const q = searchTerm.toLowerCase();
    const pendingCount = scopedAdvances.filter(a => a.status === 'PENDING').length;
    const approvedCount = scopedAdvances.filter(a => a.status === 'APPROVED').length;
    const paidCount = scopedAdvances.filter(a => a.status === 'PAID').length;
    const deductedCount = scopedAdvances.filter(a => a.status === 'DEDUCTED').length;
    const rejectedCount = scopedAdvances.filter(a => a.status === 'REJECTED').length;
    const totalAdvancesAmount = scopedAdvances
      .filter(a => a.status === 'APPROVED' || a.status === 'PAID' || a.status === 'DEDUCTED')
      .reduce((sum, a) => sum + Number(a.amount || 0), 0);

    const filteredAdvances = scopedAdvances.filter(a => {
      if (advanceStatusFilter !== 'ALL' && a.status !== advanceStatusFilter) return false;
      if (!q) return true;
      return (
        (a.staff?.first_name || '').toLowerCase().includes(q) ||
        (a.staff?.last_name || '').toLowerCase().includes(q) ||
        (a.staff?.role || '').toLowerCase().includes(q) ||
        (a.reason || '').toLowerCase().includes(q) ||
        (a.payment_method || '').toLowerCase().includes(q)
      );
    });

    const getAdvanceStatusBadge = (status: string) => {
      switch (status) {
        case 'PENDING': return { label: 'En attente', className: 'bg-amber-50 text-amber-800 border-amber-200' };
        case 'APPROVED': return { label: 'Approuvée', className: 'bg-blue-50 text-blue-800 border-blue-200' };
        case 'PAID': return { label: 'Payée (à déduire)', className: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
        case 'DEDUCTED': return { label: 'Déduite', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
        default: return { label: 'Rejetée', className: 'bg-rose-50 text-rose-800 border-rose-200' };
      }
    };

    const advanceFilters: Array<{ key: typeof advanceStatusFilter; label: string; count: number; activeCls: string }> = [
      { key: 'ALL', label: 'Toutes', count: scopedAdvances.length, activeCls: 'bg-slate-900 text-white' },
      { key: 'PENDING', label: 'En attente', count: pendingCount, activeCls: 'bg-amber-500 text-white' },
      { key: 'APPROVED', label: 'Approuvées', count: approvedCount, activeCls: 'bg-blue-600 text-white' },
      { key: 'PAID', label: 'Payées', count: paidCount, activeCls: 'bg-indigo-600 text-white' },
      { key: 'DEDUCTED', label: 'Déduites', count: deductedCount, activeCls: 'bg-emerald-600 text-white' },
      ...(rejectedCount > 0 ? [{ key: 'REJECTED' as const, label: 'Rejetées', count: rejectedCount, activeCls: 'bg-rose-600 text-white' }] : []),
    ];

    return (
      <div className="space-y-3 animate-in fade-in duration-200">
        {/* Compact KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">En attente</p>
              <p className="text-base sm:text-lg font-black text-amber-600 tabular-nums mt-0.5">
                {pendingCount} <span className="text-[11px] font-bold text-amber-500/80">{pendingCount > 1 ? 'dem.' : 'dem.'}</span>
              </p>
            </div>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">À payer</p>
              <p className="text-base sm:text-lg font-black text-blue-600 tabular-nums mt-0.5">
                {approvedCount} <span className="text-[11px] font-bold text-blue-500/80">{approvedCount > 1 ? 'av.' : 'av.'}</span>
              </p>
            </div>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
              <HandCoins className="w-4 h-4" />
            </div>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Déduites</p>
              <p className="text-base sm:text-lg font-black text-emerald-700 tabular-nums mt-0.5">
                {deductedCount} <span className="text-[11px] font-bold text-emerald-500/80">/ {scopedAdvances.length}</span>
              </p>
            </div>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shrink-0">
              <CheckCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Total accordé</p>
              <p className="text-base sm:text-lg font-black text-indigo-700 tabular-nums mt-0.5 truncate">
                {fmtPayrollHTG(totalAdvancesAmount)} <span className="text-[10px] font-bold text-indigo-400">HTG</span>
              </p>
            </div>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Unified Compact Control Bar */}
        <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs space-y-2.5">
          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2">
            <div className="relative flex-1 min-w-0 sm:max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
              <input
                type="text"
                placeholder="Rechercher employé, rôle, motif..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-8 py-1.5 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 outline-none transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              onClick={() => setShowAdvanceModal(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl transition-all shadow-2xs active:scale-95 whitespace-nowrap text-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouvelle Demande
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-xl">
              {advanceFilters.map(f => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setAdvanceStatusFilter(f.key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                    advanceStatusFilter === f.key
                      ? `${f.activeCls} shadow-2xs`
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              ))}
            </div>
            <span className="text-[11px] font-bold text-slate-500 tabular-nums whitespace-nowrap">
              {filteredAdvances.length} / {scopedAdvances.length}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-2xs border border-slate-200/80 overflow-hidden">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white font-black uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-3.5 py-2.5">Date</th>
                  <th className="px-3.5 py-2.5">Employé</th>
                  <th className="px-3.5 py-2.5 text-right">Montant</th>
                  <th className="px-3.5 py-2.5">Motif</th>
                  <th className="px-3.5 py-2.5">Statut</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdvances.map(advance => {
                  const statusMeta = getAdvanceStatusBadge(advance.status);
                  const advCampusName = hasMultipleCampuses ? getCampusName(advance.staff?.campus_id, advance.staff) : null;
                  return (
                    <tr key={advance.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3.5 py-2.5 text-slate-600 font-semibold whitespace-nowrap tabular-nums">
                        {new Date(advance.requested_at).toLocaleDateString('fr-FR')}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-slate-900 leading-tight">
                          {formatStudentName(advance.staff?.last_name, advance.staff?.first_name).fullName}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-slate-500 mt-0.5">
                          <span>{advance.staff?.role || 'Staff'}</span>
                          {advCampusName && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 text-[9.5px] font-bold">
                              <Building2 className="w-2.5 h-2.5" />
                              {advCampusName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-black text-slate-900 whitespace-nowrap tabular-nums">
                        {fmtPayrollHTG(advance.amount)} <span className="text-[10px] font-bold text-slate-400">HTG</span>
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 max-w-xs truncate" title={advance.reason}>
                        {advance.reason || '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black border w-fit whitespace-nowrap ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                          {(advance.approved_by_user && advance.status !== 'PENDING') || advance.payment_method ? (
                            <div className="text-[10px] text-slate-500 whitespace-nowrap">
                              {advance.approved_by_user && advance.status !== 'PENDING' ? `par ${advance.approved_by_user.full_name}` : ''}
                              {(advance.status === 'PAID' || advance.status === 'DEDUCTED') && advance.payment_method ? ` • ${advance.payment_method}` : ''}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        {advance.status === 'PENDING' && canValidate && (
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => handleApproveAdvance(advance.id)}
                              className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors border border-emerald-200 cursor-pointer"
                              title="Approuver"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleRejectAdvance(advance.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors border border-rose-200 cursor-pointer"
                              title="Rejeter"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        {advance.status === 'APPROVED' && canValidate && (
                          <button
                            onClick={() => {
                              setSelectedAdvance(advance);
                              setShowAdvancePaymentModal(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition-colors ml-auto cursor-pointer shadow-2xs"
                          >
                            <DollarSign className="w-3 h-3" />
                            Payer l'avance
                          </button>
                        )}
                        {advance.status === 'PAID' && (
                          <span className="text-[10.5px] text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                            Prêt à déduire
                          </span>
                        )}
                        {advance.status === 'DEDUCTED' && (
                          <span className="text-[10.5px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                            Déduit • {advance.deduction_period ? getPeriodName(advance.deduction_period) : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredAdvances.map(advance => {
              const statusMeta = getAdvanceStatusBadge(advance.status);
              const advCampusName = hasMultipleCampuses ? getCampusName(advance.staff?.campus_id, advance.staff) : null;
              return (
                <div key={advance.id} className="p-3 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-xs truncate">
                        {formatStudentName(advance.staff?.last_name, advance.staff?.first_name).fullName}
                      </div>
                      <div className="text-[10.5px] text-slate-500 flex items-center gap-1 flex-wrap mt-0.5">
                        <span>{advance.staff?.role || 'Staff'}</span>
                        <span>•</span>
                        <span className="tabular-nums">{new Date(advance.requested_at).toLocaleDateString('fr-FR')}</span>
                        {advCampusName && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9.5px] font-bold">
                            {advCampusName}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="flex justify-between items-center bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                    <span className="text-[11px] text-slate-500 truncate mr-2">{advance.reason || '—'}</span>
                    <span className="font-black text-slate-900 text-xs whitespace-nowrap tabular-nums">
                      {fmtPayrollHTG(advance.amount)} HTG
                    </span>
                  </div>

                  {(advance.approved_by_user && advance.status !== 'PENDING') && (
                    <div className="text-[10px] text-slate-500">
                      Validé par {advance.approved_by_user.full_name}
                      {advance.payment_method ? ` • ${advance.payment_method}` : ''}
                    </div>
                  )}

                  {advance.status === 'PENDING' && canValidate && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        onClick={() => handleApproveAdvance(advance.id)}
                        className="flex items-center justify-center gap-1.5 py-1.5 bg-emerald-600 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Approuver
                      </button>
                      <button
                        onClick={() => handleRejectAdvance(advance.id)}
                        className="flex items-center justify-center gap-1.5 py-1.5 bg-rose-600 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" /> Rejeter
                      </button>
                    </div>
                  )}
                  {advance.status === 'APPROVED' && canValidate && (
                    <button
                      onClick={() => {
                        setSelectedAdvance(advance);
                        setShowAdvancePaymentModal(true);
                      }}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-blue-600 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <DollarSign className="w-3.5 h-3.5" /> Payer l'avance
                    </button>
                  )}
                  {advance.status === 'PAID' && (
                    <div className="text-center py-1 bg-indigo-50 text-indigo-700 rounded-lg text-[10px] font-bold border border-indigo-100">
                      Prêt pour déduction salaire
                    </div>
                  )}
                  {advance.status === 'DEDUCTED' && (
                    <div className="text-center py-1 bg-emerald-50 text-emerald-700 rounded-lg text-[10px] font-bold border border-emerald-100">
                      Déduit • {advance.deduction_period ? getPeriodName(advance.deduction_period) : '—'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {filteredAdvances.length === 0 && (
            <div className="px-4 py-10 text-center text-slate-500">
              <div className="flex flex-col items-center gap-2">
                <HandCoins className="w-7 h-7 text-slate-300" />
                <p className="text-xs font-bold">Aucune demande d'avance trouvée.</p>
                {(advanceStatusFilter !== 'ALL' || searchTerm) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdvanceStatusFilter('ALL');
                      setSearchTerm('');
                    }}
                    className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    Réinitialiser les filtres
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderReportsTab = () => {
    // Group slips by period (isolated by session & campus)
    const periodSummary = scopedPeriods.map(p => {
      const periodSlips = scopedSlips.filter(s => s.period_id === p.id);
      const paidSlips = periodSlips.filter(s => s.status === 'PAID');
      const totalNet = periodSlips.reduce((sum, s) => sum + (s.net_salary || 0), 0);
      const totalPaidNet = paidSlips.reduce((sum, s) => sum + (s.net_salary || 0), 0);
      const totalBase = periodSlips.reduce((sum, s) => sum + (s.base_salary || 0), 0);
      const totalBonuses = periodSlips.reduce((sum, s) => sum + (s.bonuses || 0), 0);
      const totalDeductions = periodSlips.reduce((sum, s) => sum + (s.deductions || 0), 0);
      const bonusSlips = periodSlips.filter(s => (s.bonuses || 0) > 0);

      return {
        ...p,
        totalNet,
        totalPaidNet,
        totalBase,
        totalBonuses,
        totalDeductions,
        count: periodSlips.length,
        paidCount: paidSlips.length,
        periodSlips,
        bonusSlips
      };
    });
    const cumulativePaid = periodSummary.reduce((acc, p) => acc + p.totalPaidNet, 0);
    const cumulativePrepared = periodSummary.reduce((acc, p) => acc + p.totalNet, 0);
    const periodsWithPaid = periodSummary.filter(p => p.paidCount > 0).length;

    const activeCampus = effectiveCampusId ? campuses?.find(c => c.id === effectiveCampusId) : null;

    const getStaffCampusName = (member?: StaffMember | null, campusId?: string | null) => {
      const cId = campusId || member?.campus_id;
      if (!cId) return activeCampus ? activeCampus.name : 'Toutes les Annexes (Réseau)';
      const found = campuses?.find(c => c.id === cId);
      return found ? found.name : 'Annexe';
    };

    // All bonus recipients across selected session periods for quick auditing
    const allBonusRecipients = scopedSlips
      .filter(s => (s.bonuses || 0) > 0)
      .map(s => {
        const member = s.staff || staff.find(m => m.id === s.staff_id);
        const period = scopedPeriods.find(p => p.id === s.period_id);
        return {
          slip: s,
          member,
          period,
          campusName: getStaffCampusName(member, s.campus_id)
        };
      });

    const handleExportCSV = () => {
      const headers = ["Période", "Nom Employé", "Fonction", "Campus/Annexe", "Statut Période", "Salaire Base (HTG)", "Prime (HTG)", "Déductions (HTG)", "Total Net Versé (HTG)", "Mode Paiement"];
      const rows: string[][] = [];

      scopedSlips.forEach(s => {
        const member = s.staff || staff.find(m => m.id === s.staff_id);
        const period = scopedPeriods.find(p => p.id === s.period_id);
        const fullName = member ? formatStudentName(member.last_name, member.first_name).fullName : 'Inconnu';
        const campusName = getStaffCampusName(member, s.campus_id);
        const periodName = period ? `${MONTHS[period.month - 1]} ${period.year}` : 'Inconnue';

        rows.push([
          `"${periodName}"`,
          `"${fullName}"`,
          `"${member?.role || 'Staff'}"`,
          `"${campusName}"`,
          `"${s.status || 'PAID'}"`,
          (s.base_salary || 0).toString(),
          (s.bonuses || 0).toString(),
          (s.deductions || 0).toString(),
          (s.net_salary || 0).toString(),
          `"${s.payment_method || 'N/A'}"`
        ]);
      });

      const csvContent = "data:text/csv;charset=utf-8,\uFEFF" 
        + [headers.join(";"), ...rows.map(e => e.join(";"))].join("\n");

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", `rapport_paie_detaille_${school?.name || 'etablissement'}_${new Date().toISOString().slice(0,10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };

    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        {/* Multi-Tenant Scope Banner */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold border border-indigo-100/80 shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-800 text-base">{school?.name || 'Rapports de Paie'}</h3>
                {campuses && campuses.length > 1 && (
                  <span className="text-[11px] font-semibold bg-indigo-50 text-indigo-700 px-2.5 py-0.5 rounded-full border border-indigo-100">
                    {activeCampus ? activeCampus.name : 'Tous les Campus'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium">Analyse consolidée des charges salariales et primes multi-tenant</p>
            </div>
          </div>

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-all shadow-xs active:scale-95"
          >
            <Download className="w-4 h-4" />
            Exporter Rapport Détaillé (CSV)
          </button>
        </div>

        {/* Global Summary Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <div className="bg-white p-3.5 rounded-xl shadow-2xs border border-slate-200/80">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Total Payé (Cumul)</p>
            <p className="text-lg sm:text-xl font-black text-emerald-700 tabular-nums">{fmtPayrollHTG(cumulativePaid)} HTG</p>
            {cumulativePrepared > cumulativePaid && (
              <p className="text-[10px] text-amber-700 font-semibold mt-0.5 tabular-nums">
                Sur {fmtPayrollHTG(cumulativePrepared)} HTG préparés
              </p>
            )}
          </div>
          <div className="bg-white p-3.5 rounded-xl shadow-2xs border border-slate-200/80">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Moyenne Mensuelle</p>
            <p className="text-lg sm:text-xl font-black text-slate-900 tabular-nums">
              {periodsWithPaid > 0 ? fmtPayrollHTG(Math.round(cumulativePaid / periodsWithPaid)) : 0} HTG
            </p>
          </div>
          <div className="bg-white p-3.5 rounded-xl shadow-2xs border border-slate-200/80 relative overflow-hidden">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Total Primes Versées</p>
              <Award className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-lg sm:text-xl font-black text-emerald-600 tabular-nums">
              +{fmtPayrollHTG(periodSummary.reduce((acc, p) => acc + p.totalBonuses, 0))} HTG
            </p>
            <p className="text-[10px] text-emerald-700 font-semibold mt-0.5">
              {allBonusRecipients.length} attribution{allBonusRecipients.length > 1 ? 's' : ''} au total
            </p>
          </div>
          <div className="bg-white p-3.5 rounded-xl shadow-2xs border border-slate-200/80">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Périodes Traitées</p>
            <p className="text-lg sm:text-xl font-black text-indigo-600 tabular-nums">{periodSummary.length}</p>
          </div>
        </div>

        {/* Audit rapide des Primes Accordées */}
        {allBonusRecipients.length > 0 && (
          <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-4 sm:p-5 shadow-xs">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-emerald-900 text-sm">Audit Détaillé des Primes Accordées</h4>
                <p className="text-xs text-emerald-700">Liste directe des employés ayant bénéficié d'une prime</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {allBonusRecipients.map(({ slip, member, period, campusName }, idx) => {
                const name = member ? formatStudentName(member.last_name, member.first_name).fullName : 'Staff';
                return (
                  <div key={idx} className="bg-white p-3.5 rounded-xl border border-emerald-100 shadow-2xs flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-900 text-xs">{name}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <span className="font-semibold text-slate-700">{member?.role || 'Staff'}</span>
                        <span>•</span>
                        <span className="text-indigo-600 font-medium">{campusName}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1 font-medium">
                        Période : {period ? `${MONTHS[period.month - 1]} ${period.year}` : 'N/A'}
                      </div>
                    </div>

                    <div className="text-right shrink-0 ml-2">
                      <span className="inline-flex items-center gap-1 text-xs font-black text-emerald-700 bg-emerald-100/90 px-2.5 py-1 rounded-lg border border-emerald-200">
                        +{(slip.bonuses || 0).toLocaleString()} HTG
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Monthly Recap Table */}
        <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h3 className="font-bold text-slate-800 text-sm">Récapitulatif Mensuel des Dépenses Payroll</h3>
              <p className="text-xs text-slate-500">Cliquez sur une période pour afficher le détail nominatif et les primes attribuées</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-900 text-white text-[10px] font-black uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-2.5">Période</th>
                  <th className="px-4 py-2.5">Employés</th>
                  <th className="px-4 py-2.5 text-right">Salaires de Base</th>
                  <th className="px-4 py-2.5 text-right text-emerald-300">Primes</th>
                  <th className="px-4 py-2.5 text-right text-rose-300">Déductions</th>
                  <th className="px-4 py-2.5 text-right">Net Versé</th>
                  <th className="px-4 py-2.5 text-center">Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodSummary.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400 text-xs font-bold">
                      Aucune donnée de paie disponible pour cette session.
                    </td>
                  </tr>
                ) : (
                  periodSummary.map((p) => {
                    const isExpanded = expandedPeriodId === p.id;
                    const bonusSlips = p.bonusSlips || [];
                    const stMeta = getPeriodStatusMeta(p.status);

                    return (
                      <React.Fragment key={p.id}>
                        <tr 
                          onClick={() => setExpandedPeriodId(isExpanded ? null : p.id)}
                          className={`cursor-pointer transition-colors ${isExpanded ? 'bg-indigo-50/40' : 'hover:bg-slate-50/80'}`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900 text-xs">{MONTHS[p.month - 1]} {p.year}</div>
                            <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-black border ${stMeta.className}`}>
                              {stMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-full text-[10.5px] font-black border border-blue-100 whitespace-nowrap">
                              <Users className="w-3 h-3" />
                              {p.paidCount}/{p.count} payés
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-slate-700 tabular-nums whitespace-nowrap">
                            {fmtPayrollHTG(p.totalBase)} HTG
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                            {p.totalBonuses > 0 ? (
                              <div>
                                <span className="text-emerald-600 font-black">+{fmtPayrollHTG(p.totalBonuses)} HTG</span>
                                <div className="mt-0.5">
                                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full border border-emerald-200">
                                    <Award className="w-2.5 h-2.5" />
                                    {bonusSlips.length} emp.
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 font-normal">0 HTG</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-rose-600 tabular-nums whitespace-nowrap">
                            {p.totalDeductions > 0 ? `-${fmtPayrollHTG(p.totalDeductions)} HTG` : <span className="text-slate-400 font-normal">0 HTG</span>}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-black text-slate-900 tabular-nums whitespace-nowrap">
                            <div>{fmtPayrollHTG(p.totalPaidNet)} HTG</div>
                            {p.totalNet > p.totalPaidNet && (
                              <div className="text-[9.5px] font-semibold text-amber-600">
                                / {fmtPayrollHTG(p.totalNet)} HTG
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4 text-center">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedPeriodId(isExpanded ? null : p.id);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-all"
                            >
                              {isExpanded ? (
                                <>Fermer <ChevronUp className="w-3.5 h-3.5" /></>
                              ) : (
                                <>Voir Liste <ChevronDown className="w-3.5 h-3.5" /></>
                              )}
                            </button>
                          </td>
                        </tr>

                        {/* Expanded Nominative Breakdown Row */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={7} className="p-4 sm:p-6 border-t border-b border-indigo-100">
                              <div className="space-y-4">
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                  <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold shadow-2xs">
                                      <FileText className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <h4 className="font-bold text-slate-900 text-sm">
                                        Détail Nominatif des Paiements & Primes — {MONTHS[p.month - 1]} {p.year}
                                      </h4>
                                      <p className="text-xs text-slate-500 font-medium">
                                        Rôle, campus, salaire de base, prime individuelle et net versé
                                      </p>
                                    </div>
                                  </div>

                                  <div className="relative w-full sm:w-64">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-600" />
                                    <input
                                      type="text"
                                      placeholder="Filtrer par nom ou rôle..."
                                      value={periodSearchTerm}
                                      onChange={(e) => setPeriodSearchTerm(e.target.value)}
                                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-950 placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                  </div>
                                </div>

                                <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-xs">
                                  <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-100/80 text-[10px] font-black text-slate-500 uppercase tracking-wider border-b border-slate-200/80">
                                      <tr>
                                        <th className="px-4 py-3">Employé</th>
                                        <th className="px-4 py-3">Fonction / Rôle</th>
                                        <th className="px-4 py-3">Campus / Annexe</th>
                                        <th className="px-4 py-3 text-right">Salaire Base</th>
                                        <th className="px-4 py-3 text-right">Prime (Bonus)</th>
                                        <th className="px-4 py-3 text-right">Déduction</th>
                                        <th className="px-4 py-3 text-right">Total Net</th>
                                        <th className="px-4 py-3 text-center">Mode Paiement</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {p.periodSlips
                                        .filter(s => {
                                          if (!periodSearchTerm) return true;
                                          const member = s.staff || staff.find(m => m.id === s.staff_id);
                                          const name = member ? `${member.first_name} ${member.last_name}` : '';
                                          const role = member?.role || '';
                                          return name.toLowerCase().includes(periodSearchTerm.toLowerCase()) ||
                                                 role.toLowerCase().includes(periodSearchTerm.toLowerCase());
                                        })
                                        .map(s => {
                                          const member = s.staff || staff.find(m => m.id === s.staff_id);
                                          const fullName = member ? formatStudentName(member.last_name, member.first_name).fullName : 'Employé Inconnu';
                                          const campusName = getStaffCampusName(member, s.campus_id);
                                          const hasBonus = (s.bonuses || 0) > 0;
                                          const hasDeduction = (s.deductions || 0) > 0;

                                          return (
                                            <tr key={s.id} className={hasBonus ? 'bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors' : 'hover:bg-slate-50'}>
                                              <td className="px-4 py-3">
                                                <div className="flex items-center gap-1.5">
                                                  <span className="font-bold text-slate-900">{fullName}</span>
                                                  {hasBonus && (
                                                    <span className="inline-flex items-center gap-0.5 text-[9px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full border border-emerald-200">
                                                      <Award className="w-2.5 h-2.5" /> PRIME
                                                    </span>
                                                  )}
                                                </div>
                                                {member?.phone && (
                                                  <div className="text-[10px] text-slate-400 font-medium mt-0.5">{member.phone}</div>
                                                )}
                                              </td>
                                              <td className="px-4 py-3 font-medium text-slate-700">
                                                {member?.role || 'Personnel'}
                                              </td>
                                              <td className="px-4 py-3">
                                                <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-[10px] font-semibold border border-slate-200">
                                                  {campusName}
                                                </span>
                                              </td>
                                              <td className="px-4 py-3 text-right font-mono font-black text-slate-950">
                                                {(s.base_salary || 0).toLocaleString()} HTG
                                              </td>
                                              <td className="px-4 py-3 text-right font-mono font-bold">
                                                {hasBonus ? (
                                                  <span className="text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg font-black border border-emerald-200 shadow-2xs">
                                                    +{(s.bonuses || 0).toLocaleString()} HTG
                                                  </span>
                                                ) : (
                                                  <span className="text-slate-400 font-normal">0 HTG</span>
                                                )}
                                              </td>
                                              <td className="px-4 py-3 text-right font-mono font-bold">
                                                {hasDeduction ? (
                                                  <span className="text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg font-black border border-rose-100">
                                                    -{(s.deductions || 0).toLocaleString()} HTG
                                                  </span>
                                                ) : (
                                                  <span className="text-slate-400 font-normal">0 HTG</span>
                                                )}
                                              </td>
                                              <td className="px-4 py-3 text-right font-mono font-black text-slate-900 text-sm">
                                                {(s.net_salary || 0).toLocaleString()} HTG
                                              </td>
                                              <td className="px-4 py-3 text-center">
                                                <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-bold">
                                                  {s.payment_method || 'Espèces'}
                                                </span>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5 relative">
      {/* Banner pour compte autonome sous tutelle */}
      {isAutonomousAccount(user) && (
        <div className="bg-amber-50 border border-amber-300 p-3 sm:p-3.5 rounded-2xl flex items-start gap-3 text-amber-950 shadow-2xs">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs">
            <span className="font-black uppercase tracking-wider block text-amber-900 text-[11px]">Mode Consultation Seule — Compte Sous Tutelle RH</span>
            <p className="mt-0.5 text-amber-800 leading-relaxed font-medium">
              Conformément aux 4 piliers de protection et de gouvernance financière, la modification, la validation et le déboursement des salaires et avances sont réservés aux administrateurs titulaires certifiés RH.
            </p>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-4 right-4 z-[100] flex items-center gap-2 px-3.5 py-2.5 rounded-xl shadow-lg text-white text-xs sm:text-sm font-medium animate-in slide-in-from-bottom-5 ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'}`}>
          {toast.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span className="font-medium">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-2 hover:opacity-80 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* PANNEAU DE CONTRÔLE COMPACT & UNIFIÉ (ALIGNÉ SUR REGISTRE & AUDIT DÉPENSES) */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-visible relative z-20 print:hidden">
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-t-2xl">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-indigo-300 font-bold text-[10px] uppercase tracking-wider flex-wrap">
              <Wallet size={13} className="text-indigo-400 shrink-0" />
              <span>Masse Salariale</span>
              <span className="text-slate-600">•</span>
              <span className="inline-flex items-center gap-1 bg-indigo-500/20 text-indigo-100 text-[10px] px-2 py-0.5 rounded-full border border-indigo-400/30 font-extrabold">
                <Building2 size={10} className="shrink-0" />
                {activeCampusBadgeLabel}
              </span>
              {selectedYearObj && (
                <>
                  <span className="text-slate-600">•</span>
                  <span className="text-emerald-300 font-extrabold">{selectedYearObj.label}</span>
                </>
              )}
              {isSuperUser && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black bg-purple-500/20 text-purple-200 border border-purple-400/30">
                  <ShieldCheck className="w-2.5 h-2.5" />
                  Super-Admin
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight">Gestion Payroll</h1>
              <span className="text-[11px] font-semibold text-slate-400 truncate">
                {school?.name || 'Établissement'}
              </span>
            </div>
          </div>

          {/* KPI compacts sur la session & le campus sélectionnés */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
              <div className="text-right">
                <p className="text-[9px] font-black uppercase text-slate-300 tracking-wider leading-none">Payé ({payrollAuditMetrics.paidCount})</p>
                <p className="text-base sm:text-lg font-black text-emerald-400 font-mono tabular-nums leading-tight mt-0.5">
                  {fmtPayrollHTG(payrollAuditMetrics.totalPaid)} <span className="text-[10px] font-sans text-emerald-300">HTG</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
              <div className="text-right">
                <p className="text-[9px] font-black uppercase text-slate-300 tracking-wider leading-none">Arriérés ({payrollAuditMetrics.unpaidCount})</p>
                <p className={`text-base sm:text-lg font-black font-mono tabular-nums leading-tight mt-0.5 ${payrollAuditMetrics.totalUnpaid > 0 ? 'text-amber-300' : 'text-slate-200'}`}>
                  {fmtPayrollHTG(payrollAuditMetrics.totalUnpaid)} <span className="text-[10px] font-sans text-slate-300">HTG</span>
                </p>
              </div>
            </div>
            {payrollAuditMetrics.totalAdvances > 0 && (
              <div className="hidden sm:flex items-center gap-2.5 bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
                <div className="text-right">
                  <p className="text-[9px] font-black uppercase text-slate-300 tracking-wider leading-none">Avances</p>
                  <p className="text-base font-black text-sky-300 font-mono tabular-nums leading-tight mt-0.5">
                    {fmtPayrollHTG(payrollAuditMetrics.totalAdvances)} <span className="text-[10px] font-sans text-sky-200">HTG</span>
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Barre de contrôle : Session, Annexe, Actualiser */}
        <div className="p-3 bg-slate-50/70 rounded-b-2xl overflow-visible">
          <div className={`grid grid-cols-1 ${hasMultipleCampuses ? 'sm:grid-cols-12' : 'sm:grid-cols-12'} gap-2.5 items-end`}>
            <div className={`${hasMultipleCampuses ? 'sm:col-span-5' : 'sm:col-span-8 lg:col-span-6'} space-y-1 min-w-0`}>
              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                <Calendar size={11} className="text-indigo-600 shrink-0" />
                {academicYearLabel}
              </label>
              <AcademicSessionPill
                academicYears={academicYears}
                selectedYearId={selectedYearId}
                onSelectYear={(yearId) => {
                  setSelectedYearId(yearId);
                  setSelectedPeriodId('');
                  setArrearsCurrentPage(1);
                  setHistoryCurrentPage(1);
                }}
                allowAll={true}
                allLabel="Toutes les sessions"
                variant="field"
                size="sm"
                colorScheme="indigo"
                className="w-full"
              />
            </div>

            {hasMultipleCampuses && (
              <div className="sm:col-span-5 space-y-1 min-w-0">
                <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider ml-0.5 flex items-center gap-1 truncate">
                  <Building2 size={11} className="text-indigo-600 shrink-0" />
                  Campus / Annexe
                </label>
                {isAnnexeAdmin ? (
                  <div className="h-9 px-3 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-xs font-bold flex items-center gap-1.5 truncate">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <span className="truncate">{getCampusName(user.campus_id)}</span>
                    <span className="text-[10px] text-indigo-600 font-semibold ml-auto hidden md:inline">Annexe</span>
                  </div>
                ) : (
                  <SelectPill
                    options={[
                      { value: 'ALL', label: 'Toutes les Annexes (Réseau)', icon: Building2 },
                      ...(campuses || []).map(c => ({ value: c.id, label: c.name, icon: Building2 }))
                    ]}
                    value={selectedCampusFilter}
                    onChange={(val) => {
                      setSelectedCampusFilter(val);
                      setCurrentCampusId(val !== 'ALL' ? val : null);
                    }}
                    variant="field"
                    size="sm"
                    colorScheme="indigo"
                    icon={Building2}
                    portal={true}
                    className="w-full"
                  />
                )}
              </div>
            )}

            <div className={`${hasMultipleCampuses ? 'sm:col-span-2' : 'sm:col-span-4 lg:col-span-6'} flex items-center justify-end gap-1.5`}>
              <button
                type="button"
                onClick={fetchData}
                className="h-9 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap w-full sm:w-auto"
                title="Actualiser la paie"
              >
                <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
                <span>Actualiser</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap hidden md:inline-flex"
                title="Imprimer la vue courante"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimer</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* BANDEAU DE CHRONOLOGIE DE SESSION & RÉCONCILIATION */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-[11px] print:hidden">
        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap text-slate-600 min-w-0">
          <span className="inline-flex items-center gap-1 font-extrabold text-slate-800 whitespace-nowrap">
            <CalendarClock size={13} className="text-indigo-600" />
            {selectedYearObj ? selectedYearObj.label : 'Toutes les sessions'}
          </span>
          {selectedYearObj && (
            <>
              <span className="text-slate-300">|</span>
              <span className="whitespace-nowrap">Créée : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.created_at)}</strong></span>
              <span className="text-slate-300">•</span>
              <span className="whitespace-nowrap">Début : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.start_date)}</strong></span>
              <span className="text-slate-300">•</span>
              <span className="whitespace-nowrap">Fin : <strong className="text-slate-800">{formatShortDateFR(selectedYearObj.end_date)}</strong></span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold tabular-nums">
            Payé : {fmtPayrollHTG(payrollAuditMetrics.totalPaid)} HTG
          </span>
          <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold tabular-nums">
            Arriérés : {fmtPayrollHTG(payrollAuditMetrics.totalUnpaid)} HTG
          </span>
          {payrollAuditMetrics.pendingAdvancesCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 font-bold tabular-nums">
              {payrollAuditMetrics.pendingAdvancesCount} avance{payrollAuditMetrics.pendingAdvancesCount > 1 ? 's' : ''} en attente
            </span>
          )}
          {payrollAuditMetrics.untaggedSlipsCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 font-bold tabular-nums">
              {payrollAuditMetrics.untaggedSlipsCount} fiche{payrollAuditMetrics.untaggedSlipsCount > 1 ? 's' : ''} sans session
            </span>
          )}
          {payrollAuditMetrics.otherYearSlipsCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-bold tabular-nums">
              {payrollAuditMetrics.otherYearSlipsCount} autre session
            </span>
          )}
          {payrollAuditMetrics.outOfSessionPeriodsCount > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-bold tabular-nums">
              {payrollAuditMetrics.outOfSessionPeriodsCount} période{payrollAuditMetrics.outOfSessionPeriodsCount > 1 ? 's' : ''} hors session
            </span>
          )}
        </div>
      </div>

      {/* BANNIÈRE D'ALERTE EN TEMPS RÉEL - MODIFICATIONS SENSIBLES */}
      {recentSensitiveAlerts.length > 0 && !isAlertsBannerDismissed && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-50/70 to-rose-500/10 border border-amber-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shadow-2xs animate-in fade-in duration-200">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-black text-amber-950">
                  {recentSensitiveAlerts.length} modification{recentSensitiveAlerts.length > 1 ? 's sensibles récentes' : ' sensible récente'} détectée{recentSensitiveAlerts.length > 1 ? 's' : ''}
                </h4>
                <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase bg-amber-200/80 text-amber-900 border border-amber-300">
                  Alerte Direction
                </span>
              </div>
              <p className="text-[11px] text-amber-900/80 mt-0.5">
                Dernière alerte : {recentSensitiveAlerts[0]?.details?.summary || recentSensitiveAlerts[0]?.details?.staff_name || 'Ajustement de salaire'}
                {recentSensitiveAlerts[0]?.profiles?.full_name ? ` par ${recentSensitiveAlerts[0].profiles.full_name}` : ''}.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Consulter</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAlertsBannerDismissed(true)}
              className="p-1.5 text-amber-700/70 hover:text-amber-900 rounded-lg hover:bg-amber-100/60 transition-all cursor-pointer"
              title="Fermer cette notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* BARRE D'ONGLETS COMPACTE SANS COUPURE (WRAP DESKTOP) */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/80 print:hidden">
        <button
          type="button"
          onClick={() => { setActiveTab('periods'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'periods' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Périodes</span>
          {scopedPeriods.length > 0 && (
            <span className={`text-[10px] font-black px-1.5 rounded-full tabular-nums ${activeTab === 'periods' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200/80 text-slate-700'}`}>
              {scopedPeriods.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('preparation'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'preparation' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Préparation</span>
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('arrears'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'arrears' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          <span>Arriérés &amp; Paiements</span>
          {payrollAuditMetrics.unpaidCount > 0 && (
            <span className="text-[10px] font-black px-1.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 tabular-nums">
              {payrollAuditMetrics.unpaidCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('advances'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'advances' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <HandCoins className="w-3.5 h-3.5" />
          <span>Avances</span>
          {payrollAuditMetrics.pendingAdvancesCount > 0 && (
            <span className="text-[10px] font-black px-1.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 tabular-nums">
              {payrollAuditMetrics.pendingAdvancesCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('history'); setSearchTerm(''); setHistoryCurrentPage(1); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'history' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Historique</span>
          {payrollAuditMetrics.paidCount > 0 && (
            <span className="text-[10px] font-bold px-1.5 rounded-full bg-slate-200/80 text-slate-700 tabular-nums">
              {payrollAuditMetrics.paidCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('reports'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'reports' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Rapports</span>
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('audit'); setSearchTerm(''); }}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap transition-all cursor-pointer ${
            activeTab === 'audit' ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/80' : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Journal d'audit</span>
          {recentSensitiveAlerts.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-500 text-white inline-flex items-center gap-0.5 animate-pulse tabular-nums">
              <ShieldAlert className="w-2.5 h-2.5" />
              <span>{recentSensitiveAlerts.length}</span>
            </span>
          )}
        </button>
      </div>

      <div className="mt-3 sm:mt-4">
        {activeTab === 'periods' && renderPeriodsTab()}
        {activeTab === 'preparation' && renderPreparationTab()}
        {activeTab === 'arrears' && renderArrearsTab()}
        {activeTab === 'advances' && renderAdvancesTab()}
        {activeTab === 'history' && renderHistoryTab()}
        {activeTab === 'reports' && renderReportsTab()}
        {activeTab === 'audit' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <PayrollAuditModal
              embedded={true}
              schoolId={user.school_id}
              currentUser={user}
              allPeriods={periods}
            />
          </div>
        )}
      </div>

      {/* Modal Nouvelle Période Harmonisé & Compact */}
      {showPeriodModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200/90 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-slate-900 tracking-tight leading-tight">
                    Nouvelle Période de Paie
                  </h3>
                  <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500">
                    Ouvrir un nouveau cycle mensuel
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => { setShowPeriodModal(false); setModalError(null); setModalSuccess(false); }} 
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            {modalSuccess ? (
              <div className="p-6 sm:p-8 text-center space-y-3.5 animate-in zoom-in-95 duration-300">
                <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-2 shadow-2xs">
                  <CheckCircle className="w-8 h-8" />
                </div>
                <h4 className="text-lg font-black text-slate-900">Période Créée !</h4>
                <p className="text-xs sm:text-sm text-slate-500">La période de paie a été configurée avec succès. Vous allez être redirigé vers la préparation.</p>
                <button
                  onClick={() => { setShowPeriodModal(false); setModalSuccess(false); setActiveTab('preparation'); }}
                  className="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-xs sm:text-sm hover:bg-emerald-700 transition-all shadow-xs active:scale-98 cursor-pointer"
                >
                  Continuer
                </button>
              </div>
            ) : (
              <form onSubmit={handleCreatePeriod} className="p-3.5 sm:p-4.5 space-y-3 sm:space-y-3.5">
                {modalError && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200/80 rounded-xl flex items-start gap-2 text-rose-600 animate-in fade-in slide-in-from-top-1">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <p className="text-xs font-semibold">{modalError}</p>
                  </div>
                )}
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate">
                      Mois
                    </label>
                    <SelectPill
                      options={monthOptions}
                      value={String(newPeriodMonth)}
                      onChange={(val) => setNewPeriodMonth(Number(val))}
                      icon={Calendar}
                      variant="field"
                      size="sm"
                      colorScheme="blue"
                      placeholder="Mois..."
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate">
                      Année
                    </label>
                    <input
                      type="number"
                      value={newPeriodYear}
                      onChange={(e) => setNewPeriodYear(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs sm:text-sm font-bold text-slate-900 bg-white outline-none transition-all shadow-2xs"
                      required
                      min="2020"
                      max="2050"
                      disabled={modalLoading}
                    />
                  </div>
                </div>

                {hasMultipleCampuses && (
                  <div className="space-y-1 sm:space-y-1.5 min-w-0 pt-1">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate">
                      Annexe / Campus concerné
                    </label>
                    {isAnnexeAdmin ? (
                      <div className="flex items-center gap-2 p-2.5 bg-indigo-50/80 border border-indigo-200/80 rounded-xl text-xs text-indigo-950 font-bold">
                        <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span>{getCampusName(user.campus_id)}</span>
                        <span className="text-[10px] text-indigo-700 ml-auto font-medium">Verrouillé à votre annexe (RBAC)</span>
                      </div>
                    ) : (
                      <SelectPill
                        options={[
                          { value: 'ALL', label: '🌍 Toutes les Annexes (Réseau complet)' },
                          ...(campuses || []).map(c => ({ value: c.id, label: `📍 ${c.name}` }))
                        ]}
                        value={newPeriodCampusId}
                        onChange={(val) => setNewPeriodCampusId(val)}
                        icon={Building2}
                        variant="field"
                        size="sm"
                        colorScheme="indigo"
                        className="w-full"
                      />
                    )}
                  </div>
                )}
                <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex items-center justify-end gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => { setShowPeriodModal(false); setModalError(null); }}
                    className="px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                    disabled={modalLoading}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={modalLoading}
                    className="px-4 py-2 sm:py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-xs hover:shadow flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {modalLoading ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>Créer la période</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Paiement Harmonisé & Compact Responsive */}
      {showPaymentModal && selectedSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200/90 overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Modal Header Compact */}
            <div className="flex justify-between items-center px-4 py-3 sm:px-5 sm:py-3.5 border-b border-emerald-100 bg-gradient-to-r from-emerald-50 via-teal-50/50 to-white">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                  <DollarSign className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-emerald-950 tracking-tight leading-tight">
                    Enregistrer un Paiement
                  </h3>
                  <p className="text-[10px] sm:text-[11px] font-semibold text-emerald-700/80">
                    Règlement du salaire individuel
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleProcessPayment} className="p-3.5 sm:p-4.5 space-y-3 sm:space-y-3.5">
              {/* Carte Employé Compacte */}
              <div className="bg-slate-50/90 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Employé Bénéficiaire</span>
                  {selectedSlip.staff?.role && (
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-200/70 px-2 py-0.5 rounded-md">
                      {selectedSlip.staff.role}
                    </span>
                  )}
                </div>
                <p className="font-black text-sm sm:text-base text-slate-900 mt-0.5 truncate">
                  {formatStudentName(selectedSlip.staff?.last_name, selectedSlip.staff?.first_name).fullName}
                </p>
                <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-200/70">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                    <Calendar size={13} className="text-blue-600 shrink-0" />
                    <span>Période : {selectedSlip.period ? getPeriodName(selectedSlip.period) : 'N/A'}</span>
                  </span>
                  <span className="font-black text-sm sm:text-base text-emerald-600 tabular-nums">
                    {selectedSlip.net_salary.toLocaleString()} <span className="text-xs font-bold text-emerald-500">HTG</span>
                  </span>
                </div>
              </div>

              {/* Avertissements & Alertes Déductions */}
              {(() => {
                const memberAdvances = advances.filter(a => 
                  a.staff_id === selectedSlip.staff_id && 
                  (a.status === 'APPROVED' || a.status === 'PAID')
                );
                
                const currentAdvances = memberAdvances.filter(a => 
                  !selectedSlip.created_at || new Date(a.approved_at || a.requested_at).getTime() <= new Date(selectedSlip.created_at).getTime()
                );
                const futureAdvances = memberAdvances.filter(a => 
                  selectedSlip.created_at && new Date(a.approved_at || a.requested_at).getTime() > new Date(selectedSlip.created_at).getTime()
                );

                const totalCurrentAdvanceAmount = currentAdvances.reduce((sum, a) => sum + a.amount, 0);
                const totalFutureAdvanceAmount = futureAdvances.reduce((sum, a) => sum + a.amount, 0);
                const hasDiscrepancy = selectedSlip.deductions !== totalCurrentAdvanceAmount;
                
                return (
                  <div className="space-y-2">
                    {hasDiscrepancy && (
                      <div className="bg-rose-50 border border-rose-200/80 p-2.5 sm:p-3 rounded-xl flex items-start gap-2.5 animate-in fade-in slide-in-from-top-2 duration-300">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-rose-800">Attention : Écart de déduction</p>
                          <p className="text-[10px] sm:text-[11px] text-rose-700 mt-0.5 leading-snug">
                            Cette fiche déduit {selectedSlip.deductions.toLocaleString()} HTG, mais l'employé a {totalCurrentAdvanceAmount.toLocaleString()} HTG d'avances approuvées avant préparation.
                          </p>
                          <p className="text-[10px] font-bold text-rose-900 mt-1.5 uppercase tracking-wider">
                            Synchronisez la déduction dans l'onglet "Préparation" si nécessaire.
                          </p>
                        </div>
                      </div>
                    )}
                    
                    {totalFutureAdvanceAmount > 0 && (
                      <div className="bg-blue-50 border border-blue-200/80 p-2.5 sm:p-3 rounded-xl flex items-start gap-2.5">
                        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-blue-800">Avance reportée</p>
                          <p className="text-[10px] sm:text-[11px] text-blue-700 mt-0.5 leading-snug">
                            Avance de {totalFutureAdvanceAmount.toLocaleString()} HTG approuvée après la paie (déduite au cycle suivant).
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Méthode de paiement harmonisée avec SelectPill */}
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Méthode de paiement
                </label>
                <SelectPill
                  options={payrollPaymentMethodOptions}
                  value={paymentMethod}
                  onChange={(val) => {
                    setPaymentMethod(val);
                    if (val !== 'Chèque') {
                      setPaymentBank('');
                      setPaymentRefNumber('');
                      setPaymentRefError(null);
                    }
                  }}
                  icon={CreditCard}
                  variant="field"
                  size="md"
                  colorScheme="blue"
                  placeholder="Sélectionner le mode..."
                  className="w-full"
                />
              </div>

              {/* Champs conditionnels Chèque Bancaire */}
              {paymentMethod === 'Chèque' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 pt-0.5">
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate" title="Banque émettrice">
                      Banque émettrice
                    </label>
                    <SelectPill
                      options={bankOptions}
                      value={paymentBank}
                      onChange={(val) => {
                        setPaymentBank(val);
                        if (paymentRefNumber) verifyPayrollReference(paymentRefNumber, false, val);
                      }}
                      icon={Building2}
                      variant="field"
                      size="sm"
                      colorScheme="blue"
                      placeholder="Choisir banque..."
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate" title="Numéro du chèque">
                      Numéro du chèque
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={paymentRefNumber}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPaymentRefNumber(val);
                          verifyPayrollReference(val, false, paymentBank);
                        }}
                        className={`w-full px-3 py-2 border ${paymentRefError ? 'border-rose-500 focus:ring-rose-500' : 'border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'} rounded-xl text-xs sm:text-sm font-bold text-slate-900 bg-white outline-none transition-all shadow-2xs`}
                        required
                        placeholder="Ex: 004589"
                      />
                      {isCheckingPaymentRef && <RefreshCcw className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400 w-3.5 h-3.5" />}
                    </div>
                    {paymentRefError && <p className="text-[10px] font-semibold text-rose-600 mt-0.5">{paymentRefError}</p>}
                  </div>
                </div>
              )}

              {/* Notes / Référence additionnelle */}
              {paymentMethod !== 'Chèque' && (
                <div className="space-y-1 sm:space-y-1.5">
                  <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                    {paymentMethod === 'MonCash' ? 'Référence Transaction MonCash (Optionnel)' : 'Notes / Référence (Optionnel)'}
                  </label>
                  <textarea
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs sm:text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 bg-white shadow-2xs"
                    rows={2}
                    placeholder={paymentMethod === 'MonCash' ? 'Ex: Ref #MC-984210' : 'Informations ou observation sur le règlement...'}
                  />
                </div>
              )}

              {/* Actions de validation compactes */}
              <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex items-center justify-end gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={loading || (paymentMethod === 'Chèque' && (!!paymentRefError || !paymentRefNumber || !paymentBank))}
                  className="px-4 py-2 sm:py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-xs hover:shadow flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>Confirmer le paiement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Demande d'Avance Harmonisé & Compact Responsive */}
      {showAdvanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200/90 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                  <HandCoins className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-slate-900 tracking-tight leading-tight">
                    Nouvelle Demande d'Avance
                  </h3>
                  <p className="text-[10px] sm:text-[11px] font-semibold text-slate-500">
                    Acompte ou prêt sur salaire
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowAdvanceModal(false)} 
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRequestAdvance} className="p-3.5 sm:p-4.5 space-y-3 sm:space-y-3.5">
              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Employé
                </label>
                <SelectPill
                  options={advanceStaffOptions}
                  value={advanceStaffId}
                  onChange={setAdvanceStaffId}
                  icon={User}
                  variant="field"
                  size="md"
                  colorScheme="blue"
                  placeholder="Sélectionner un employé..."
                  searchable={true}
                  className="w-full"
                />
                {advanceStaffId && (() => {
                  const activeAdvances = advances.filter(a => a.staff_id === advanceStaffId && ['PENDING', 'APPROVED', 'PAID'].includes(a.status));
                  if (activeAdvances.length > 0) {
                    const totalRemaining = activeAdvances.reduce((acc, a) => acc + a.amount, 0);
                    return (
                      <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200/80 rounded-xl flex gap-2.5 text-amber-900">
                        <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-amber-950 leading-tight">Avance(s) existante(s)</p>
                          <p className="text-[10px] sm:text-[11px] font-medium text-amber-800 mt-0.5 leading-snug">
                            {activeAdvances.length} avance(s) en cours, reste total à payer : <strong>{totalRemaining.toLocaleString('fr-HT', { style: 'currency', currency: 'HTG' })}</strong>.
                          </p>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>

              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Montant (HTG)
                </label>
                <input
                  type="number"
                  value={advanceAmount || ''}
                  onChange={(e) => setAdvanceAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs sm:text-sm font-bold text-slate-900 bg-white outline-none transition-all shadow-2xs"
                  required
                  min="1"
                  placeholder="Ex: 5000"
                />
              </div>

              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Raison / Motif
                </label>
                <textarea
                  value={advanceReason}
                  onChange={(e) => setAdvanceReason(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs sm:text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 bg-white shadow-2xs"
                  rows={2}
                  placeholder="Ex: Urgence médicale, avance exceptionnelle..."
                  required
                />
              </div>

              <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex items-center justify-end gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowAdvanceModal(false)}
                  className="px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={!advanceStaffId || advanceAmount <= 0}
                  className="px-4 py-2 sm:py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-xs hover:shadow flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <HandCoins className="w-4 h-4" />
                  <span>Enregistrer la demande</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Paiement Avance Harmonisé & Compact Responsive */}
      {showAdvancePaymentModal && selectedAdvance && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200/90 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-4 py-3 sm:px-5 sm:py-3.5 border-b border-blue-100 bg-gradient-to-r from-blue-50 via-indigo-50/50 to-white">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-2xs shrink-0">
                  <DollarSign className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-blue-950 tracking-tight leading-tight">
                    Payer l'Avance de Fonds
                  </h3>
                  <p className="text-[10px] sm:text-[11px] font-semibold text-blue-700/80">
                    Décaissement direct de trésorerie
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setShowAdvancePaymentModal(false)} 
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleProcessAdvancePayment} className="p-3.5 sm:p-4.5 space-y-3 sm:space-y-3.5">
              <div className="bg-slate-50/90 p-3 sm:p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider">Employé Bénéficiaire</span>
                  {selectedAdvance.staff?.role && (
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-200/70 px-2 py-0.5 rounded-md">
                      {selectedAdvance.staff.role}
                    </span>
                  )}
                </div>
                <p className="font-black text-sm sm:text-base text-slate-900 mt-0.5 truncate">
                  {formatStudentName(selectedAdvance.staff?.last_name, selectedAdvance.staff?.first_name).fullName}
                </p>
                <div className="flex justify-between items-center mt-2 pt-2 border-t border-slate-200/70">
                  <span className="text-xs font-bold text-slate-600">Montant décaissé :</span>
                  <span className="font-black text-sm sm:text-base text-blue-600 tabular-nums">
                    {selectedAdvance.amount.toLocaleString()} <span className="text-xs font-bold text-blue-500">HTG</span>
                  </span>
                </div>
              </div>

              <div className="space-y-1 sm:space-y-1.5">
                <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Méthode de paiement
                </label>
                <SelectPill
                  options={payrollPaymentMethodOptions}
                  value={advancePaymentMethod}
                  onChange={(val) => {
                    setAdvancePaymentMethod(val);
                    if (val !== 'Chèque') {
                      setAdvancePaymentBank('');
                      setAdvancePaymentRefNumber('');
                      setAdvancePaymentRefError(null);
                    }
                  }}
                  icon={CreditCard}
                  variant="field"
                  size="md"
                  colorScheme="blue"
                  placeholder="Sélectionner le mode..."
                  className="w-full"
                />
              </div>

              {advancePaymentMethod === 'Chèque' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 pt-0.5">
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate" title="Banque émettrice">
                      Banque émettrice
                    </label>
                    <SelectPill
                      options={bankOptions}
                      value={advancePaymentBank}
                      onChange={(val) => {
                        setAdvancePaymentBank(val);
                        if (advancePaymentRefNumber) verifyPayrollReference(advancePaymentRefNumber, true, val);
                      }}
                      icon={Building2}
                      variant="field"
                      size="sm"
                      colorScheme="blue"
                      placeholder="Choisir banque..."
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block truncate" title="Numéro du chèque">
                      Numéro du chèque
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={advancePaymentRefNumber}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAdvancePaymentRefNumber(val);
                          verifyPayrollReference(val, true, advancePaymentBank);
                        }}
                        className={`w-full px-3 py-2 border ${advancePaymentRefError ? 'border-rose-500 focus:ring-rose-500' : 'border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'} rounded-xl text-xs sm:text-sm font-bold text-slate-900 bg-white outline-none transition-all shadow-2xs`}
                        required
                        placeholder="Ex: 004589"
                      />
                      {isCheckingAdvanceRef && <RefreshCcw className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400 w-3.5 h-3.5" />}
                    </div>
                    {advancePaymentRefError && <p className="text-[10px] font-semibold text-rose-600 mt-0.5">{advancePaymentRefError}</p>}
                  </div>
                </div>
              )}

              {advancePaymentMethod !== 'Chèque' && (
                <div className="space-y-1 sm:space-y-1.5">
                  <label className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-700 block">
                    {advancePaymentMethod === 'MonCash' ? 'ID Transaction MonCash' : 'Notes / Référence (Optionnel)'}
                  </label>
                  <textarea
                    value={advancePaymentNotes}
                    onChange={(e) => setAdvancePaymentNotes(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs sm:text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 bg-white shadow-2xs"
                    rows={2}
                    placeholder="Informations complémentaires..."
                    required={advancePaymentMethod === 'MonCash'}
                  />
                </div>
              )}

              <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex items-center justify-end gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowAdvancePaymentModal(false)}
                  className="px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={advancePaymentMethod === 'Chèque' && (!!advancePaymentRefError || !advancePaymentRefNumber || !advancePaymentBank)}
                  className="px-4 py-2 sm:py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-xs hover:shadow flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>Confirmer le paiement</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Confirmation Modal Period Delete */}
      {periodToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 text-center">
              <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Supprimer la période ?</h3>
              <p className="text-slate-500 mb-6">
                Êtes-vous sûr de vouloir supprimer la période <span className="font-bold text-slate-800">{getPeriodName(periodToDelete)}</span> ? 
                Toutes les fiches de paie seront supprimées. Cette action est irréversible.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setPeriodToDelete(null)}
                  className="flex-1 px-4 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-all"
                  disabled={loading}
                >
                  Annuler
                </button>
                <button
                  onClick={handleDeletePeriod}
                  className="flex-1 px-4 py-3 bg-rose-600 text-white rounded-xl font-bold hover:bg-rose-700 shadow-md transition-all flex items-center justify-center gap-2"
                  disabled={loading}
                >
                  {loading ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Supprimer"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal Slip Delete */}
      {slipToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 text-center">
              <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Ban className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Supprimer la fiche ?</h3>
              <p className="text-slate-500 mb-6">
                Voulez-vous supprimer la fiche de paie de <span className="font-bold text-slate-800">{slipToDelete.staff?.first_name} {slipToDelete.staff?.last_name}</span> pour cette période ?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setSlipToDelete(null)}
                  className="flex-1 px-4 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-all"
                  disabled={loading}
                >
                  Annuler
                </button>
                <button
                  onClick={handleDeleteSlip}
                  className="flex-1 px-4 py-3 bg-rose-600 text-white rounded-xl font-bold hover:bg-rose-700 shadow-md transition-all flex items-center justify-center gap-2"
                  disabled={loading}
                >
                  {loading ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : "Supprimer"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Expert Paie - Audit Avances & Prêts */}
      {expertAdvanceData && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-amber-400">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-base sm:text-lg tracking-tight text-white">
                      Expert Paie — Audit des Avances & Prêts
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-300/30">
                      Audit Salarié
                    </span>
                  </div>
                  <p className="text-xs text-indigo-200 mt-0.5">
                    Consultation des retenues, avances accordées et historique des déductions
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpertAdvanceData(null)}
                className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Content body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Profil Salarié Card */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-indigo-100 text-indigo-700 font-black text-sm flex items-center justify-center shrink-0 border border-indigo-200">
                    {expertAdvanceData.staff.first_name?.charAt(0)}{expertAdvanceData.staff.last_name?.charAt(0)}
                  </div>
                  <div>
                    <h4 className="font-black text-sm sm:text-base text-slate-900">
                      {formatStudentName(expertAdvanceData.staff.last_name, expertAdvanceData.staff.first_name).fullName}
                    </h4>
                    <p className="text-xs font-semibold text-slate-500">
                      Poste : <strong className="text-indigo-600">{expertAdvanceData.staff.role || 'Personnel'}</strong>
                    </p>
                  </div>
                </div>

                {/* Synthèse du bulletin associé */}
                {expertAdvanceData.slip && (
                  <div className="flex items-center gap-3 text-right bg-white px-3 py-2 rounded-xl border border-slate-200/70 shadow-2xs self-stretch sm:self-auto justify-between sm:justify-end">
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Bulletin actuel</p>
                      <p className="text-xs font-bold text-slate-700">
                        Brut: {expertAdvanceData.slip.base_salary.toLocaleString()} G
                      </p>
                    </div>
                    <div className="border-l border-slate-200 pl-3">
                      <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">Avance retenue</p>
                      <p className="text-xs sm:text-sm font-black text-amber-700 tabular-nums">
                        -{expertAdvanceData.slip.deductions.toLocaleString()} HTG
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* KPIs Avances de l'employé */}
              {(() => {
                const advList = expertAdvanceData.advances || [];
                const totalGranted = advList
                  .filter(a => ['APPROVED', 'PAID', 'DEDUCTED'].includes(a.status))
                  .reduce((sum, a) => sum + a.amount, 0);
                const totalPending = advList
                  .filter(a => a.status === 'PENDING')
                  .reduce((sum, a) => sum + a.amount, 0);
                const totalPaidOut = advList
                  .filter(a => ['PAID', 'APPROVED'].includes(a.status))
                  .reduce((sum, a) => sum + a.amount, 0);

                return (
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <div className="bg-blue-50/60 border border-blue-100 rounded-xl p-2.5 sm:p-3 text-center">
                      <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Avances / Prêts Validés</p>
                      <p className="text-sm sm:text-base font-black text-blue-800 mt-0.5 tabular-nums">
                        {totalGranted.toLocaleString()} <span className="text-[10px]">HTG</span>
                      </p>
                      <p className="text-[10px] text-blue-600 font-medium mt-0.5">{advList.filter(a => ['APPROVED', 'PAID', 'DEDUCTED'].includes(a.status)).length} demande(s)</p>
                    </div>

                    <div className="bg-amber-50/60 border border-amber-100 rounded-xl p-2.5 sm:p-3 text-center">
                      <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">En cours / Restant</p>
                      <p className="text-sm sm:text-base font-black text-amber-800 mt-0.5 tabular-nums">
                        {totalPaidOut.toLocaleString()} <span className="text-[10px]">HTG</span>
                      </p>
                      <p className="text-[10px] text-amber-600 font-medium mt-0.5">À déduire sur salaires</p>
                    </div>

                    <div className="bg-purple-50/60 border border-purple-100 rounded-xl p-2.5 sm:p-3 text-center">
                      <p className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">En Attente Validation</p>
                      <p className="text-sm sm:text-base font-black text-purple-800 mt-0.5 tabular-nums">
                        {totalPending.toLocaleString()} <span className="text-[10px]">HTG</span>
                      </p>
                      <p className="text-[10px] text-purple-600 font-medium mt-0.5">{advList.filter(a => a.status === 'PENDING').length} en attente</p>
                    </div>
                  </div>
                );
              })()}

              {/* Tableau détaillé des avances */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <HandCoins size={14} className="text-indigo-600" />
                    Historique des avances & prêts accordés
                  </h5>
                  <span className="text-[11px] font-medium text-slate-500">
                    {(expertAdvanceData.advances || []).length} enregistrement(s)
                  </span>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                          <th className="py-2 px-3">Date Demande</th>
                          <th className="py-2 px-3">Motif</th>
                          <th className="py-2 px-3 text-right">Montant</th>
                          <th className="py-2 px-3 text-center">Statut</th>
                          <th className="py-2 px-3">Règlement / Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(expertAdvanceData.advances || []).map((adv) => {
                          let statusBadge = (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <Clock size={10} /> En attente
                            </span>
                          );
                          if (adv.status === 'APPROVED') {
                            statusBadge = (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <Check size={10} /> Approuvée
                              </span>
                            );
                          } else if (adv.status === 'PAID') {
                            statusBadge = (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle size={10} /> Payée
                              </span>
                            );
                          } else if (adv.status === 'DEDUCTED') {
                            statusBadge = (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                <CheckCircle2 size={10} /> Déduite
                              </span>
                            );
                          } else if (adv.status === 'REJECTED') {
                            statusBadge = (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <Ban size={10} /> Rejetée
                              </span>
                            );
                          }

                          return (
                            <tr key={adv.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-2 px-3 whitespace-nowrap text-slate-700 font-semibold">
                                {adv.requested_at ? new Date(adv.requested_at).toLocaleDateString('fr-FR') : '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-800 font-medium max-w-[180px] truncate" title={adv.reason}>
                                {adv.reason || 'Avance sur salaire'}
                              </td>
                              <td className="py-2 px-3 text-right font-black text-slate-900 tabular-nums">
                                {adv.amount.toLocaleString()} <span className="text-[10px] font-semibold text-slate-400">HTG</span>
                              </td>
                              <td className="py-2 px-3 text-center whitespace-nowrap">
                                {statusBadge}
                              </td>
                              <td className="py-2 px-3 text-slate-500 text-[11px] whitespace-nowrap">
                                {adv.payment_method ? (
                                  <span className="inline-flex items-center gap-1 text-slate-600 font-semibold">
                                    <CreditCard size={11} className="text-slate-400" />
                                    {adv.payment_method}
                                  </span>
                                ) : (
                                  <span>{adv.notes || '-'}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}

                        {(!expertAdvanceData.advances || expertAdvanceData.advances.length === 0) && (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-400 text-xs">
                              Aucune avance enregistrée pour cet employé.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="p-3 sm:p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAdvanceStaffId(expertAdvanceData.staff.id);
                  setAdvanceAmount(0);
                  setAdvanceReason('');
                  setShowAdvanceModal(true);
                }}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Plus size={14} />
                <span>Nouvelle avance pour ce salarié</span>
              </button>

              <button
                type="button"
                onClick={() => setExpertAdvanceData(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal d'audit ciblé (Fiche spécifique ou employé ciblé) */}
      {showPayrollAuditModal && (
        <PayrollAuditModal
          isOpen={showPayrollAuditModal}
          onClose={() => {
            setShowPayrollAuditModal(false);
            setAuditTargetSlip(null);
            setAuditTargetStaff(null);
          }}
          schoolId={user.school_id}
          currentUser={user}
          slip={auditTargetSlip}
          staffMember={auditTargetStaff}
          period={periods.find(p => p.id === auditTargetSlip?.period_id) || auditTargetSlip?.period || null}
          allPeriods={periods}
        />
      )}

      {/* Modal Double Regard pour opérations critiques (Paie) */}
      <DoubleRegardSubmitModal
        isOpen={doubleRegardModal.isOpen}
        onClose={() => setDoubleRegardModal(prev => ({ ...prev, isOpen: false }))}
        user={user}
        title={doubleRegardModal.title}
        actionType={doubleRegardModal.actionType}
        description={doubleRegardModal.description}
        targetEntityType={doubleRegardModal.targetEntityType}
        targetEntityId={doubleRegardModal.targetEntityId}
        payload={doubleRegardModal.payload}
        campusId={isAnnexeAdmin ? user.campus_id : (effectiveCampusId || user.campus_id)}
        onSuccess={() => {
          showToast("Opération soumise avec succès au Double Regard.", 'success');
          fetchData();
        }}
      />

      {isReconductionModalOpen && (
        <StaffReconductionModal
          isOpen={isReconductionModalOpen}
          onClose={() => setIsReconductionModalOpen(false)}
          user={user}
          initialTargetYearId={selectedAcademicYear?.id || activeAcademicYear?.id}
          onSuccess={fetchData}
        />
      )}
    </div>
  );
};

export default PayrollManagementView;
