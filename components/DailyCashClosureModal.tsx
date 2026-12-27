import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  X, 
  CheckCircle2, 
  Lock, 
  Unlock, 
  Printer, 
  Calendar, 
  RefreshCcw, 
  ShieldCheck, 
  DollarSign, 
  TrendingUp, 
  TrendingDown, 
  Receipt, 
  FileText, 
  Clock, 
  AlertTriangle,
  User,
  ChevronRight,
  Filter,
  Search,
  Check,
  Building2,
  RotateCcw,
  FileEdit,
  ShieldAlert,
  History,
  Eye,
  Info,
  BadgeCheck,
  AlertCircle,
  Download,
  FileSpreadsheet,
  Sparkles
} from 'lucide-react';
import { toast } from 'sonner';
import { UserProfile, UserRole } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import { 
  CashClosureRecord, 
  getCashClosureReport, 
  saveOrValidateCashClosure, 
  computeDailyTransactions,
  fetchClosureHistory,
  getCashClosureBadgeInfo,
  CashClosureBadgeType
} from '../services/cashClosureService';
import { AuditLogger } from '../utils/auditLogger';
import { getLocalTodayString } from '../utils/dateUtils';
import { canAccessAllCampuses, resolveEffectiveCampusId } from '../utils/campusScope';

const formatDateFR = (isoDate?: string | null): string => {
  if (!isoDate) return '--';
  const match = String(isoDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const d = new Date(isoDate);
  return isNaN(d.getTime()) ? String(isoDate) : d.toLocaleDateString('fr-FR');
};

const fmtNum = (n: number | undefined | null, decimals = 0): string =>
  Number(n || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });

interface DailyCashClosureModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  initialDate?: string;
  onClosureUpdated?: () => void;
}

export const DailyCashClosureModal: React.FC<DailyCashClosureModalProps> = ({
  isOpen,
  onClose,
  user,
  initialDate,
  onClosureUpdated
}) => {
  const { school, currentCampusId, terminology, campuses, isModuleEnabled } = useSchool();
  const effectiveSchoolId = user?.school_id || school?.id;
  const schoolDisplayName = school?.name || 'Établissement';
  const canSwitchCampus = useMemo(() => canAccessAllCampuses(user, campuses), [user, campuses]);

  const [selectedDate, setSelectedDate] = useState<string>(initialDate || getLocalTodayString());
  const [selectedCampusId, setSelectedCampusId] = useState<string | null>(() =>
    resolveEffectiveCampusId(user, currentCampusId, campuses)
  );
  const [report, setReport] = useState<CashClosureRecord | null>(null);
  const [rawTransactions, setRawTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isValidating, setIsValidating] = useState<boolean>(false);
  const [showUnlockConfirm, setShowUnlockConfirm] = useState<boolean>(false);
  const [reopenReason, setReopenReason] = useState<string>('');
  const [confirmKeyword, setConfirmKeyword] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'summary' | 'journal' | 'history'>('summary');
  
  // Printing & Export state
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState<boolean>(false);
  const [includeTransactionsInPrint, setIncludeTransactionsInPrint] = useState<boolean>(true);

  // Historical closures list state
  const [historyClosures, setHistoryClosures] = useState<CashClosureRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | CashClosureBadgeType>('ALL');
  const [historySearch, setHistorySearch] = useState<string>('');

  // Keep campus strictly synced with user/context scope when modal opens
  useEffect(() => {
    setSelectedCampusId(resolveEffectiveCampusId(user, currentCampusId, campuses));
  }, [user, currentCampusId, campuses]);

  const isAdmin = user.role === UserRole.SUPER_ADMIN || 
                  user.role === UserRole.SCHOOL_ADMIN || 
                  user.role === UserRole.DIRECTOR || 
                  user.is_super_admin;

  const hasMultipleCampuses = Boolean(campuses && campuses.length > 1);
  const showSuppliesRow = useMemo(
    () =>
      isModuleEnabled('inventory') ||
      (report?.breakdown?.fournitures_htg || 0) > 0 ||
      (report?.breakdown?.fournitures_usd || 0) > 0,
    [isModuleEnabled, report?.breakdown?.fournitures_htg, report?.breakdown?.fournitures_usd]
  );

  const formattedSelectedDate = useMemo(() => formatDateFR(selectedDate), [selectedDate]);

  const activeCampusName = useMemo(() => {
    if (!hasMultipleCampuses) {
      return campuses && campuses.length === 1 ? campuses[0].name : null;
    }
    if (!selectedCampusId || selectedCampusId === 'GLOBAL') return 'Tous les campus';
    const found = campuses?.find(c => c.id === selectedCampusId);
    return found ? found.name : 'Campus sélectionné';
  }, [selectedCampusId, campuses, hasMultipleCampuses]);

  const loadReport = useCallback(async () => {
    if (!effectiveSchoolId) return;
    setLoading(true);
    const computeOpts = {
      studentLabel: terminology.student,
      tuitionLabel: terminology.tuition
    };
    try {
      const rep = await getCashClosureReport(effectiveSchoolId, selectedCampusId, selectedDate, computeOpts);
      setReport(rep);
      setNotes(rep.notes || '');

      // Compute transactions detail
      const computed = await computeDailyTransactions(effectiveSchoolId, selectedCampusId, selectedDate, computeOpts);
      setRawTransactions(computed.transactions || []);
    } catch (e) {
      console.error("Erreur chargement rapport de clôture:", e);
      toast.error("Erreur lors de la préparation du rapport de clôture.");
    } finally {
      setLoading(false);
    }
  }, [effectiveSchoolId, selectedCampusId, selectedDate, terminology.student, terminology.tuition]);

  const loadHistory = useCallback(async () => {
    if (!effectiveSchoolId) return;
    setHistoryLoading(true);
    try {
      const historyList = await fetchClosureHistory(effectiveSchoolId, selectedCampusId);
      setHistoryClosures(historyList);
    } catch (err) {
      console.error("Erreur chargement historique clôtures:", err);
    } finally {
      setHistoryLoading(false);
    }
  }, [effectiveSchoolId, selectedCampusId]);

  useEffect(() => {
    if (isOpen) {
      loadReport();
      loadHistory();
    }
  }, [isOpen, loadReport, loadHistory]);

  const currentBadgeInfo = useMemo(() => {
    return getCashClosureBadgeInfo(report);
  }, [report]);

  const handleValidateClosure = async () => {
    if (!report || !effectiveSchoolId) return;
    setIsValidating(true);
    try {
      const isPostReopen = Boolean(report.is_reopened || (report.reopen_count && report.reopen_count > 0) || report.reopen_reason);
      const auditTrail = report.audit_trail ? [...report.audit_trail] : [];
      
      auditTrail.push({
        action: isPostReopen ? 'MODIFIED' : 'VALIDATED',
        user_id: user.id,
        user_name: user.full_name || 'Administrateur',
        timestamp: new Date().toISOString(),
        notes: notes || undefined
      });

      const updatedReport: CashClosureRecord = {
        ...report,
        status: 'VALIDATED',
        notes: notes,
        validated_by: user.id,
        validated_by_name: user.full_name || 'Administrateur',
        validated_at: new Date().toISOString(),
        created_by: report.created_by || user.id,
        created_by_name: report.created_by_name || user.full_name || 'Caissier',
        created_at: report.created_at || new Date().toISOString(),
        is_reopened: false, // successfully re-closed
        is_modified: isPostReopen, // mark modified if it had been reopened
        audit_trail: auditTrail
      };

      const result = await saveOrValidateCashClosure(updatedReport);
      if (result.success) {
        setReport(updatedReport);

        // Audit Logger
        await AuditLogger.log({
          school_id: effectiveSchoolId,
          user_id: user.id,
          action: isPostReopen ? 'UPDATE' : 'CREATE',
          entity_type: 'payment',
          entity_id: `CASH_CLOSURE_${selectedDate}`,
          details: {
            action_type: isPostReopen ? 'CASH_CLOSURE_MODIFIED' : 'CASH_CLOSURE_VALIDATED',
            closure_date: selectedDate,
            campus_id: selectedCampusId,
            net_total_htg: report.net_total_htg,
            net_total_usd: report.net_total_usd,
            is_modified: isPostReopen,
            validated_by: user.full_name
          }
        });

        toast.success(
          isPostReopen 
            ? `Clôture modifiée du ${formattedSelectedDate} re-validée avec succès (Trace d'audit enregistrée).`
            : `Clôture de caisse originale du ${formattedSelectedDate} validée et verrouillée avec succès !`
        );
        if (onClosureUpdated) onClosureUpdated();
        await loadHistory();
      } else {
        toast.error(result.error || "Erreur lors de la validation.");
      }
    } catch (e: any) {
      console.error("Erreur validation clôture:", e);
      toast.error("Erreur lors de la validation de la clôture.");
    } finally {
      setIsValidating(false);
    }
  };

  const handleReopenClosure = async () => {
    if (!report || !isAdmin || !effectiveSchoolId) return;

    const trimmedReason = reopenReason.trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      toast.error("Veuillez saisir un motif explicatif d'au moins 5 caractères pour la réouverture de caisse.");
      return;
    }

    if (confirmKeyword.trim().toUpperCase() !== 'CONFIRMER') {
      toast.error("Saisie incorrecte : veuillez taper exactement le mot 'CONFIRMER' en majuscules.");
      return;
    }

    setIsValidating(true);
    try {
      const nowStr = new Date().toISOString();
      const auditTrail = report.audit_trail ? [...report.audit_trail] : [];
      
      auditTrail.push({
        action: 'REOPENED',
        user_id: user.id,
        user_name: user.full_name || 'Administrateur',
        timestamp: nowStr,
        reason: trimmedReason
      });

      const updatedNotes = notes 
        ? `${notes}\n[RÉOUVERTURE le ${new Date().toLocaleDateString('fr-FR')} par ${user.full_name || 'Admin'}]: ${trimmedReason}`
        : `[RÉOUVERTURE le ${new Date().toLocaleDateString('fr-FR')} par ${user.full_name || 'Admin'}]: ${trimmedReason}`;

      const updatedReport: CashClosureRecord = {
        ...report,
        status: 'OPEN',
        validated_by: undefined,
        validated_by_name: undefined,
        validated_at: undefined,
        is_reopened: true,
        reopen_count: (report.reopen_count || 0) + 1,
        reopen_reason: trimmedReason,
        reopened_by: user.id,
        reopened_by_name: user.full_name || 'Administrateur',
        reopened_at: nowStr,
        notes: updatedNotes,
        audit_trail: auditTrail
      };

      const res = await saveOrValidateCashClosure(updatedReport);
      if (res.success) {
        setReport(updatedReport);
        setNotes(updatedNotes);
        setShowUnlockConfirm(false);
        setReopenReason('');
        setConfirmKeyword('');

        // Audit Logger
        await AuditLogger.log({
          school_id: effectiveSchoolId,
          user_id: user.id,
          action: 'UPDATE',
          entity_type: 'payment',
          entity_id: `CASH_CLOSURE_${selectedDate}`,
          details: {
            action_type: 'CASH_CLOSURE_REOPENED',
            closure_date: selectedDate,
            campus_id: selectedCampusId,
            reason: trimmedReason,
            reopened_by: user.full_name,
            timestamp: nowStr
          }
        });

        toast.success(`Caisse du ${formattedSelectedDate} réouverte avec succès. Le motif a été consigné dans l'audit.`);
        if (onClosureUpdated) onClosureUpdated();
        await loadReport();
        await loadHistory();
      } else {
        toast.error(res.error || "Erreur lors de la réouverture.");
      }
    } catch (e) {
      console.error("Erreur réouverture:", e);
      toast.error("Erreur lors de la réouverture de la caisse.");
    } finally {
      setIsValidating(false);
    }
  };

  const handlePrintReport = () => {
    setIsPrintPreviewOpen(true);
  };

  const handleDirectPrint = () => {
    window.focus();
    setTimeout(() => {
      window.print();
    }, 100);
  };

  const handleExportCSV = () => {
    if (!rawTransactions || rawTransactions.length === 0) {
      toast.error("Aucune transaction enregistrée pour cette journée.");
      return;
    }

    const headers = [
      'Date de Caisse',
      'Heure',
      "Type d'Opération",
      'Référence / Reçu',
      `Tiers / ${terminology.student}`,
      'Nature / Motif',
      'Mode de Règlement',
      'Montant',
      'Devise'
    ];

    const rows = rawTransactions.map(t => [
      `"${formattedSelectedDate}"`,
      `"${t.time || ''}"`,
      `"${t.type || ''}"`,
      `"${t.reference || ''}"`,
      `"${(t.student_name || '').replace(/"/g, '""')}"`,
      `"${(t.nature || '').replace(/"/g, '""')}"`,
      `"${t.payment_method || ''}"`,
      `"${t.amount || 0}"`,
      `"${t.currency || 'HTG'}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `PV_Cloture_Caisse_${selectedDate}_${schoolDisplayName.replace(/\s+/g, '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('Journal de caisse exporté au format CSV avec succès !');
  };

  const filteredTransactions = useMemo(() => {
    if (!searchTerm) return rawTransactions;
    const term = searchTerm.toLowerCase();
    return rawTransactions.filter(t => 
      (t.student_name && t.student_name.toLowerCase().includes(term)) ||
      (t.nature && t.nature.toLowerCase().includes(term)) ||
      (t.reference && t.reference.toLowerCase().includes(term)) ||
      (t.payment_method && t.payment_method.toLowerCase().includes(term))
    );
  }, [rawTransactions, searchTerm]);

  // Filtered historical closures
  const filteredHistory = useMemo(() => {
    return historyClosures.filter(c => {
      const badgeInfo = getCashClosureBadgeInfo(c);
      if (historyFilter !== 'ALL' && badgeInfo.type !== historyFilter) {
        return false;
      }
      if (!historySearch.trim()) return true;
      const q = historySearch.toLowerCase();
      return (
        c.closure_date.includes(q) ||
        (c.validated_by_name && c.validated_by_name.toLowerCase().includes(q)) ||
        (c.reopened_by_name && c.reopened_by_name.toLowerCase().includes(q)) ||
        (c.reopen_reason && c.reopen_reason.toLowerCase().includes(q)) ||
        (c.notes && c.notes.toLowerCase().includes(q))
      );
    });
  }, [historyClosures, historyFilter, historySearch]);

  const selectHistoryDate = (dateStr: string, campusId?: string | null) => {
    setSelectedDate(dateStr);
    if (campusId !== undefined) {
      setSelectedCampusId(campusId);
    }
    setActiveTab('summary');
  };

  const renderPVContent = (isPrintOnly: boolean) => {
    const totalRecettesHTG = report?.total_collections_htg || 0;
    const totalRecettesUSD = report?.total_collections_usd || 0;
    const totalDepensesHTG = report?.total_expenses_htg || 0;
    const totalDepensesUSD = report?.total_expenses_usd || 0;
    const soldeNetHTG = report?.net_total_htg || 0;
    const soldeNetUSD = report?.net_total_usd || 0;

    const b = report?.breakdown;
    const scolariteHTG = b?.scolarite_htg || 0;
    const scolariteUSD = b?.scolarite_usd || 0;
    const inscriptionHTG = b?.inscription_htg || 0;
    const inscriptionUSD = b?.inscription_usd || 0;
    const fournituresHTG = b?.fournitures_htg || 0;
    const fournituresUSD = b?.fournitures_usd || 0;
    const autresHTG = b?.autres_htg || 0;
    const autresUSD = b?.autres_usd || 0;

    // Case-insensitive aggregation by payment method
    let cashHTG = 0, cashUSD = 0, moncashHTG = 0, bankHTG = 0, checkHTG = 0;
    Object.entries(b?.by_method || {}).forEach(([rawKey, val]) => {
      const key = rawKey.toUpperCase();
      if (key.includes('CASH') && !key.includes('MONCASH') && !key.includes('NATCASH')) {
        cashHTG += val.htg || 0;
        cashUSD += val.usd || 0;
      } else if (key.includes('ESP')) {
        cashHTG += val.htg || 0;
        cashUSD += val.usd || 0;
      } else if (key.includes('MONCASH') || key.includes('NATCASH') || key.includes('MOBILE')) {
        moncashHTG += val.htg || 0;
      } else if (key.includes('BANK') || key.includes('VIREMENT') || key.includes('BANQUE')) {
        bankHTG += val.htg || 0;
      } else {
        checkHTG += val.htg || 0;
      }
    });

    return (
      <div className={`space-y-6 text-slate-900 bg-white leading-normal ${isPrintOnly ? 'text-[11px]' : 'text-xs'}`}>
        {/* Entête Institutionnelle */}
        <div className="border-b-2 border-slate-900 pb-4 text-center space-y-1">
          <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-slate-950">
            {schoolDisplayName}
          </h1>
          {(school?.address || school?.phone || school?.email) && (
            <p className="text-xs text-slate-600 font-medium">
              {[
                school?.address,
                school?.phone ? `Tél : ${school.phone}` : null,
                school?.email ? `Email : ${school.email}` : null
              ].filter(Boolean).join(' • ')}
            </p>
          )}
          {hasMultipleCampuses && activeCampusName && (
            <div className="inline-block mt-1 px-3 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800">
              Campus : {activeCampusName}
            </div>
          )}
        </div>

        {/* Titre & Bloc d'Authentification */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-300 rounded-lg">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase tracking-wide text-slate-900 flex items-center gap-2">
              <span>PROCÈS-VERBAL DE CLÔTURE JOURNALIÈRE DE CAISSE</span>
            </h2>
            <div className="text-xs text-slate-600 font-semibold mt-0.5">
              Journée comptable : <strong className="text-slate-900">{new Date(selectedDate + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</strong>
            </div>
          </div>
          <div className="text-left sm:text-right text-xs space-y-0.5">
            <div className="font-mono text-[11px] text-slate-500">
              Réf : <strong>{report?.id ? `PV-${report.id.substring(0, 8).toUpperCase()}` : `PV-${selectedDate.replace(/-/g, '')}`}</strong>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase border border-slate-400 bg-white">
              <span>{currentBadgeInfo.label}</span>
            </div>
            <div className="text-[10px] text-slate-500">
              Édité le : {new Date().toLocaleString('fr-FR')}
            </div>
          </div>
        </div>

        {/* Tableaux Récapitulatifs Financiers (Recettes & Décaissements) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Tableau Recettes */}
          <div className="border border-slate-300 rounded-lg overflow-hidden">
            <div className="bg-emerald-700 text-white font-black text-xs px-3 py-1.5 uppercase tracking-wider flex items-center justify-between">
              <span>I. Recettes Encaissées (Crédits)</span>
              <span>Montant</span>
            </div>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="p-2 text-slate-700">{terminology.tuition}</td>
                  <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                    {fmtNum(Math.round(scolariteHTG))} HTG
                    {scolariteUSD > 0 && <span className="block text-[10px] text-slate-500">+${fmtNum(scolariteUSD, 2)} USD</span>}
                  </td>
                </tr>
                <tr>
                  <td className="p-2 text-slate-700">Inscriptions & Réinscriptions</td>
                  <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                    {fmtNum(Math.round(inscriptionHTG))} HTG
                    {inscriptionUSD > 0 && <span className="block text-[10px] text-slate-500">+${fmtNum(inscriptionUSD, 2)} USD</span>}
                  </td>
                </tr>
                {showSuppliesRow && (
                  <tr>
                    <td className="p-2 text-slate-700">Boutique & Fournitures</td>
                    <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                      {fmtNum(Math.round(fournituresHTG))} HTG
                      {fournituresUSD > 0 && <span className="block text-[10px] text-slate-500">+${fmtNum(fournituresUSD, 2)} USD</span>}
                    </td>
                  </tr>
                )}
                <tr>
                  <td className="p-2 text-slate-700">Autres Recettes Diverses</td>
                  <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                    {fmtNum(Math.round(autresHTG))} HTG
                    {autresUSD > 0 && <span className="block text-[10px] text-slate-500">+${fmtNum(autresUSD, 2)} USD</span>}
                  </td>
                </tr>
              </tbody>
              <tfoot className="bg-emerald-50 border-t-2 border-emerald-600 font-black text-emerald-950">
                <tr>
                  <td className="p-2 uppercase text-[11px]">Total Recettes (A)</td>
                  <td className="p-2 text-right text-xs tabular-nums">
                    {fmtNum(Math.round(totalRecettesHTG))} HTG
                    {totalRecettesUSD > 0 && <span className="block text-[10px]">(${fmtNum(totalRecettesUSD, 2)} USD)</span>}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Tableau Décaissements */}
          <div className="border border-slate-300 rounded-lg overflow-hidden">
            <div className="bg-rose-700 text-white font-black text-xs px-3 py-1.5 uppercase tracking-wider flex items-center justify-between">
              <span>II. Décaissements Effectués (Débits)</span>
              <span>Montant</span>
            </div>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="p-2 text-slate-700">Dépenses de Fonctionnement & Achats</td>
                  <td className="p-2 text-right font-bold text-slate-900 tabular-nums">
                    {fmtNum(Math.round(totalDepensesHTG))} HTG
                    {totalDepensesUSD > 0 && <span className="block text-[10px] text-slate-500">-${fmtNum(totalDepensesUSD, 2)} USD</span>}
                  </td>
                </tr>
                <tr>
                  <td className="p-2 text-slate-700">Salaires & Rémunérations Personnel</td>
                  <td className="p-2 text-right font-bold text-slate-900">
                    Inclus dans journal
                  </td>
                </tr>
                <tr>
                  <td className="p-2 text-slate-400 italic">Autres déductions directes</td>
                  <td className="p-2 text-right font-medium text-slate-400 tabular-nums">0 HTG</td>
                </tr>
                <tr>
                  <td className="p-2 text-slate-400 italic">Pertes / Écarts constatés</td>
                  <td className="p-2 text-right font-medium text-slate-400 tabular-nums">0 HTG</td>
                </tr>
              </tbody>
              <tfoot className="bg-rose-50 border-t-2 border-rose-600 font-black text-rose-950">
                <tr>
                  <td className="p-2 uppercase text-[11px]">Total Décaissements (B)</td>
                  <td className="p-2 text-right text-xs tabular-nums">
                    {fmtNum(Math.round(totalDepensesHTG))} HTG
                    {totalDepensesUSD > 0 && <span className="block text-[10px]">(-${fmtNum(totalDepensesUSD, 2)} USD)</span>}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Bilan Net Final de Caisse */}
        <div className="border-2 border-slate-900 bg-slate-900 text-white rounded-lg p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-black uppercase tracking-wider text-slate-300">
              III. SOLDE NET DE CAISSE DE LA JOURNÉE (A - B)
            </div>
            <div className="text-[10px] text-slate-400">
              Total Recettes encaissées diminué du total des décaissements
            </div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-base sm:text-xl font-black text-emerald-400">
              {fmtNum(Math.round(soldeNetHTG))} HTG
            </div>
            {soldeNetUSD !== 0 && (
              <div className="text-xs font-bold text-slate-300">
                {soldeNetUSD > 0 ? `+ $${fmtNum(soldeNetUSD, 2)} USD` : `- $${fmtNum(Math.abs(soldeNetUSD), 2)} USD`}
              </div>
            )}
          </div>
        </div>

        {/* Ventilation des Modes de Règlement */}
        <div className="border border-slate-300 rounded-lg p-3 bg-slate-50 space-y-2">
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-800 border-b border-slate-200 pb-1">
            IV. Répartition des Recettes par Mode de Paiement
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-[10px] text-slate-500 font-bold block">Espèces (Cash)</span>
              <strong className="text-slate-900">{fmtNum(Math.round(cashHTG))} HTG</strong>
              {cashUSD > 0 && <span className="text-[10px] text-slate-600 block">+${fmtNum(cashUSD, 2)} USD</span>}
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-[10px] text-slate-500 font-bold block">MonCash / Natcash</span>
              <strong className="text-slate-900">{fmtNum(Math.round(moncashHTG))} HTG</strong>
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-[10px] text-slate-500 font-bold block">Virements Bancaires</span>
              <strong className="text-slate-900">{fmtNum(Math.round(bankHTG))} HTG</strong>
            </div>
            <div className="bg-white p-2 rounded border border-slate-200">
              <span className="text-[10px] text-slate-500 font-bold block">Chèques / Autres</span>
              <strong className="text-slate-900">{fmtNum(Math.round(checkHTG))} HTG</strong>
            </div>
          </div>
        </div>

        {/* Journal Détaillé des Transactions (Si activé) */}
        {includeTransactionsInPrint && rawTransactions.length > 0 && (
          <div className="border border-slate-300 rounded-lg overflow-hidden space-y-0">
            <div className="bg-slate-800 text-white font-black text-xs px-3 py-1.5 uppercase tracking-wider flex items-center justify-between">
              <span>V. Journal des Opérations du Jour ({rawTransactions.length} transaction{rawTransactions.length > 1 ? 's' : ''})</span>
              <span>Détails</span>
            </div>
            <table className="w-full text-[10px] leading-tight">
              <thead className="bg-slate-100 border-b border-slate-300 font-bold text-slate-800">
                <tr>
                  <th className="p-1.5 text-left">N° / Heure</th>
                  <th className="p-1.5 text-left">Réf. / Reçu</th>
                  <th className="p-1.5 text-left">Type</th>
                  <th className="p-1.5 text-left">Tiers / {terminology.student}</th>
                  <th className="p-1.5 text-left">Nature / Motif</th>
                  <th className="p-1.5 text-center">Mode</th>
                  <th className="p-1.5 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rawTransactions.map((tx, idx) => {
                  const isOutflow = tx.type === 'DECAISSEMENT';
                  return (
                    <tr key={tx.id || idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}>
                      <td className="p-1.5 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                        #{idx + 1} {tx.time ? `(${tx.time})` : ''}
                      </td>
                      <td className="p-1.5 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {tx.reference || '--'}
                      </td>
                      <td className="p-1.5 font-bold whitespace-nowrap">
                        {isOutflow ? (
                          <span className="text-rose-700">- DÉPENSE</span>
                        ) : (
                          <span className="text-emerald-700">+ {tx.type === 'FOURNITURE' ? 'ÉCONOMAT' : 'RECETTE'}</span>
                        )}
                      </td>
                      <td className="p-1.5 font-medium text-slate-900 max-w-[140px] truncate">
                        {tx.student_name || 'Divers'}
                      </td>
                      <td className="p-1.5 text-slate-700 max-w-[160px] truncate">
                        {tx.nature || '--'}
                      </td>
                      <td className="p-1.5 text-center text-slate-600 uppercase font-semibold">
                        {tx.payment_method || 'CASH'}
                      </td>
                      <td className={`p-1.5 text-right font-black whitespace-nowrap tabular-nums ${isOutflow ? 'text-rose-700' : 'text-emerald-800'}`}>
                        {isOutflow ? '-' : '+'}{fmtNum(Math.round(tx.amount || 0))} {tx.currency || 'HTG'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Observations & Traçabilité */}
        <div className="border border-slate-300 rounded-lg p-3 space-y-1.5 bg-slate-50/80">
          <div className="text-[11px] font-black uppercase text-slate-800">
            VI. Observations & Certifications Administratives
          </div>
          <p className="text-slate-700 text-xs italic">
            {notes || report?.notes || "Aucune divergence ni irrégularité constatée lors du dépouillement physique des espèces de la caisse."}
          </p>
          {report?.reopen_reason && (
            <div className="mt-2 p-2 bg-amber-50 border border-amber-300 rounded text-[11px] text-amber-900">
              <strong>Audit de Réouverture de Caisse :</strong> {report.reopen_reason} (Par : {report.reopened_by_name || 'Admin'} le {report.reopened_at ? new Date(report.reopened_at).toLocaleString('fr-FR') : '--'})
            </div>
          )}
        </div>

        {/* Zone Officielle de Signatures et Approbations Tripartites */}
        <div className="pt-2">
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-800 mb-2 text-center">
            VII. Visas & Signatures Règlementaires
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            
            {/* Volet 1: Caissier */}
            <div className="border border-slate-400 rounded-lg p-2.5 flex flex-col justify-between min-h-[105px] bg-white">
              <div className="border-b border-slate-300 pb-1">
                <span className="text-[11px] font-black uppercase text-slate-800 block">Le/La Caissier(ère)</span>
                <span className="text-[9px] text-slate-500 font-medium">Comptage & Dépôt physique</span>
              </div>
              <div className="text-[10px] text-slate-400 italic my-auto">
                Nom & Signature :
              </div>
              <div className="text-[10px] font-bold text-slate-700 border-t border-slate-200 pt-1">
                {report?.created_by_name || user?.full_name || 'Service Caisse'}
              </div>
            </div>

            {/* Volet 2: Économe / Comptable */}
            <div className="border border-slate-400 rounded-lg p-2.5 flex flex-col justify-between min-h-[105px] bg-white">
              <div className="border-b border-slate-300 pb-1">
                <span className="text-[11px] font-black uppercase text-slate-800 block">L'Économe / Comptable</span>
                <span className="text-[9px] text-slate-500 font-medium">Contrôle & Rapprochement</span>
              </div>
              <div className="text-[10px] text-slate-400 italic my-auto">
                Visa & Date :
              </div>
              <div className="text-[10px] font-bold text-slate-700 border-t border-slate-200 pt-1">
                {report?.validated_by_name || 'Comptabilité Générale'}
              </div>
            </div>

            {/* Volet 3: Direction Générale */}
            <div className="border border-slate-400 rounded-lg p-2.5 flex flex-col justify-between min-h-[105px] bg-white">
              <div className="border-b border-slate-300 pb-1">
                <span className="text-[11px] font-black uppercase text-slate-800 block">La Direction Générale</span>
                <span className="text-[9px] text-slate-500 font-medium">Approbation & Sceau Officiel</span>
              </div>
              <div className="text-[10px] text-slate-400 italic my-auto">
                Cachet de l'Établissement :
              </div>
              <div className="text-[10px] font-bold text-slate-700 border-t border-slate-200 pt-1">
                {schoolDisplayName}
              </div>
            </div>

          </div>
        </div>
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-1.5 sm:p-3 overflow-y-auto print:hidden">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[94vh] flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          
          {/* Modal Header — sleek compact single row */}
          <div className="bg-slate-900 text-white px-3.5 py-2.5 sm:px-5 sm:py-3 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 shrink-0 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`p-1.5 rounded-lg shrink-0 ${
                currentBadgeInfo.type === 'ORIGINAL'
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                  : currentBadgeInfo.type === 'MODIFIED'
                  ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                  : currentBadgeInfo.type === 'REOPENED'
                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : 'bg-slate-700/60 text-slate-300 border border-slate-600'
              }`}>
                {currentBadgeInfo.type === 'ORIGINAL' && <ShieldCheck size={17} />}
                {currentBadgeInfo.type === 'MODIFIED' && <FileEdit size={17} />}
                {currentBadgeInfo.type === 'REOPENED' && <RotateCcw size={17} />}
                {currentBadgeInfo.type === 'PENDING' && <Clock size={17} />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-black tracking-tight text-white leading-tight truncate">
                    Rapport de Clôture de Caisse
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider inline-flex items-center gap-1 border shrink-0 ${
                      currentBadgeInfo.type === 'ORIGINAL'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : currentBadgeInfo.type === 'MODIFIED'
                        ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                        : currentBadgeInfo.type === 'REOPENED'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-slate-700/80 text-slate-300 border-slate-600'
                    }`}
                    title={currentBadgeInfo.sublabel}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${currentBadgeInfo.dotClass}`} />
                    <span>{currentBadgeInfo.label}</span>
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-400 font-medium flex flex-wrap items-center gap-1.5 truncate">
                  <span className="truncate">{schoolDisplayName}</span>
                  {hasMultipleCampuses && activeCampusName && (
                    <>
                      <span>•</span>
                      <span className="text-emerald-400 font-bold">{activeCampusName}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <button
                type="button"
                onClick={handleExportCSV}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 hover:text-emerald-300 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 border border-slate-700 cursor-pointer whitespace-nowrap"
                title="Exporter le journal au format CSV"
              >
                <FileSpreadsheet size={13} />
                <span className="hidden sm:inline">CSV</span>
              </button>
              <button
                type="button"
                onClick={handlePrintReport}
                className="px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 border border-indigo-500/50 cursor-pointer whitespace-nowrap"
                title="Aperçu et impression du PV officiel (A4)"
              >
                <Printer size={13} />
                <span>Imprimer PV</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
                title="Fermer"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Controls Bar — compact single row */}
          <div className="bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                <Calendar size={13} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                <input
                  type="date"
                  value={selectedDate}
                  max={getLocalTodayString()}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-transparent text-xs font-black text-slate-900 dark:text-white border-none outline-none focus:ring-0 cursor-pointer"
                />
              </div>

              {hasMultipleCampuses && (
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                  <Building2 size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  {!canSwitchCampus ? (
                    <span className="text-xs font-black text-slate-900 dark:text-white">
                      {activeCampusName || 'Campus'}
                    </span>
                  ) : (
                    <select
                      value={selectedCampusId || 'GLOBAL'}
                      onChange={(e) => setSelectedCampusId(e.target.value === 'GLOBAL' ? null : e.target.value)}
                      className="bg-transparent text-xs font-black text-slate-900 dark:text-white border-none outline-none focus:ring-0 cursor-pointer pr-1"
                    >
                      <option value="GLOBAL">Tous les campus</option>
                      {campuses && campuses.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => { loadReport(); loadHistory(); }}
                disabled={loading}
                className="p-1.5 text-slate-600 hover:bg-slate-200/80 dark:text-slate-400 dark:hover:bg-slate-700 rounded-lg transition-all cursor-pointer"
                title="Actualiser"
              >
                <RefreshCcw size={13} className={loading ? 'animate-spin text-indigo-600' : ''} />
              </button>
            </div>

            {/* Segmented Tabs */}
            <div className="flex items-center gap-0.5 bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${activeTab === 'summary' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}`}
              >
                Synthèse
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('journal')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${activeTab === 'journal' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}`}
              >
                Journal ({filteredTransactions.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${activeTab === 'history' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'}`}
              >
                <History size={11} className="text-indigo-500 shrink-0" />
                <span>Historique ({historyClosures.length})</span>
              </button>
            </div>
          </div>

          {/* Content Body */}
          <div className="p-3 sm:p-4 overflow-y-auto flex-1 space-y-2.5 bg-slate-50/40 dark:bg-slate-950/20">
            {loading && activeTab !== 'history' ? (
              <div className="py-10 text-center space-y-2">
                <div className="w-7 h-7 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Chargement du bilan du {formattedSelectedDate}...
                </p>
              </div>
            ) : !report && activeTab !== 'history' ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Aucune donnée disponible pour le {formattedSelectedDate}.
              </div>
            ) : activeTab === 'summary' ? (
              <>
                {/* Slim 1-line status banner (no redundant badge duplicating header) */}
                {report?.status === 'VALIDATED' ? (
                  <div className={`px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                    currentBadgeInfo.type === 'MODIFIED'
                      ? 'bg-purple-50/80 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/50 text-purple-900 dark:text-purple-100'
                      : 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-100'
                  }`}>
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      {currentBadgeInfo.type === 'MODIFIED' ? <FileEdit size={14} className="shrink-0" /> : <ShieldCheck size={14} className="shrink-0" />}
                      <span className="font-bold truncate">
                        {currentBadgeInfo.type === 'MODIFIED' ? 'Clôture modifiée & re-validée' : 'Caisse clôturée & certifiée'}
                      </span>
                      <span className="text-[11px] opacity-80 hidden sm:inline">
                        • {report.validated_by_name || 'Admin'} ({report.validated_at ? new Date(report.validated_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '--'})
                        {report.reopen_count && report.reopen_count > 0 ? ` • ${report.reopen_count} réouv.` : ''}
                      </span>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setShowUnlockConfirm(true)}
                        disabled={isValidating}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-amber-50 hover:border-amber-300 text-amber-800 dark:text-amber-300 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <RotateCcw size={12} />
                        <span>Réouvrir</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={`px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                    currentBadgeInfo.type === 'REOPENED'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}>
                    <div className="flex items-center gap-2 min-w-0">
                      {currentBadgeInfo.type === 'REOPENED'
                        ? <RotateCcw size={13} className="text-amber-600 shrink-0" />
                        : <AlertTriangle size={13} className="text-slate-500 shrink-0" />}
                      <span className="font-bold">
                        {currentBadgeInfo.type === 'REOPENED'
                          ? `Réouverte (${formattedSelectedDate})`
                          : `Non clôturée — ${formattedSelectedDate}`}
                      </span>
                      <span className="text-[11px] opacity-75 truncate">
                        {currentBadgeInfo.type === 'REOPENED' && report?.reopen_reason
                          ? `• ${report.reopen_reason}`
                          : '• Calcul en temps réel (non verrouillée)'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Modern Compact KPI Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 border-l-4 border-l-emerald-500 px-3 py-2.5 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total Encaissements
                      </div>
                      <div className="text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums leading-tight mt-0.5">
                        {fmtNum(Math.round(report?.total_collections_htg || 0))} <span className="text-[11px] font-bold text-slate-500">HTG</span>
                      </div>
                      {(report?.total_collections_usd || 0) > 0 && (
                        <div className="text-[10.5px] font-bold text-emerald-600 tabular-nums">+ ${fmtNum(report?.total_collections_usd, 2)} USD</div>
                      )}
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {terminology.tuition} • Inscr.{showSuppliesRow ? ' • Économat' : ''}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 shrink-0">
                      <TrendingUp size={16} />
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 border-l-4 border-l-rose-500 px-3 py-2.5 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total Décaissements
                      </div>
                      <div className="text-lg sm:text-xl font-black text-rose-700 dark:text-rose-400 tabular-nums leading-tight mt-0.5">
                        {fmtNum(Math.round(report?.total_expenses_htg || 0))} <span className="text-[11px] font-bold text-slate-500">HTG</span>
                      </div>
                      {(report?.total_expenses_usd || 0) > 0 && (
                        <div className="text-[10.5px] font-bold text-rose-600 tabular-nums">+ ${fmtNum(report?.total_expenses_usd, 2)} USD</div>
                      )}
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        Charges • Achats • Salaires
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 shrink-0">
                      <TrendingDown size={16} />
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 border-l-4 border-l-indigo-600 px-3 py-2.5 flex items-center justify-between gap-2 shadow-2xs">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Solde Net de Caisse
                      </div>
                      <div className="text-lg sm:text-xl font-black text-indigo-700 dark:text-indigo-400 tabular-nums leading-tight mt-0.5">
                        {fmtNum(Math.round(report?.net_total_htg || 0))} <span className="text-[11px] font-bold text-slate-500">HTG</span>
                      </div>
                      {(report?.net_total_usd || 0) !== 0 && (
                        <div className="text-[10.5px] font-bold text-indigo-600 tabular-nums">
                          {(report?.net_total_usd || 0) > 0 ? '+' : '-'}${fmtNum(Math.abs(report?.net_total_usd || 0), 2)} USD
                        </div>
                      )}
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {report?.transaction_count || 0} opération{(report?.transaction_count || 0) > 1 ? 's' : ''}
                      </div>
                    </div>
                    <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
                      <Receipt size={16} />
                    </div>
                  </div>
                </div>

                {/* Compact Breakdown Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
                    <div className="px-3 py-2 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Ventilation des Recettes
                      </h3>
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase">Encaissements</span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums">
                      <div className="flex justify-between items-center px-3 py-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{terminology.tuition}</span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmtNum(Math.round(report?.breakdown.scolarite_htg || 0))} HTG
                          {(report?.breakdown.scolarite_usd || 0) > 0 ? ` / $${fmtNum(report?.breakdown.scolarite_usd, 2)}` : ''}
                        </span>
                      </div>
                      <div className="flex justify-between items-center px-3 py-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Inscription & Réinscription</span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmtNum(Math.round(report?.breakdown.inscription_htg || 0))} HTG
                          {(report?.breakdown.inscription_usd || 0) > 0 ? ` / $${fmtNum(report?.breakdown.inscription_usd, 2)}` : ''}
                        </span>
                      </div>
                      {showSuppliesRow && (
                        <div className="flex justify-between items-center px-3 py-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">Boutique & Fournitures</span>
                          <span className="font-black text-slate-900 dark:text-white">
                            {fmtNum(Math.round(report?.breakdown.fournitures_htg || 0))} HTG
                            {(report?.breakdown.fournitures_usd || 0) > 0 ? ` / $${fmtNum(report?.breakdown.fournitures_usd, 2)}` : ''}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center px-3 py-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Divers & Campagnes</span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmtNum(Math.round(report?.breakdown.autres_htg || 0))} HTG
                          {(report?.breakdown.autres_usd || 0) > 0 ? ` / $${fmtNum(report?.breakdown.autres_usd, 2)}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs flex flex-col">
                    <div className="px-3 py-2 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Modes de Paiement
                      </h3>
                      <span className="text-[10px] font-bold text-slate-400">
                        {Object.keys(report?.breakdown.by_method || {}).length} actif{Object.keys(report?.breakdown.by_method || {}).length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums flex-1">
                      {Object.keys(report?.breakdown.by_method || {}).length === 0 ? (
                        <p className="text-slate-400 italic text-center py-6">Aucune transaction</p>
                      ) : (
                        Object.entries(report?.breakdown.by_method || {}).map(([method, val]) => (
                          <div key={method} className="flex justify-between items-center px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-800 dark:text-slate-200">{method}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold">
                                {val.count} op.
                              </span>
                            </div>
                            <span className="font-black text-slate-900 dark:text-white">
                              {fmtNum(Math.round(val.htg))} HTG
                              {val.usd > 0 ? ` / $${fmtNum(val.usd, 2)}` : ''}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Compact Notes & Admin Validation Bar */}
                <div className="bg-slate-900 text-white p-3 rounded-xl border border-slate-800 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-300 shrink-0 sm:w-28">
                      Observations
                    </label>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      disabled={report?.status === 'VALIDATED' && !isAdmin}
                      placeholder="Écarts, comptage des billets ou remarques..."
                      rows={1}
                      className="flex-1 bg-slate-800/80 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                    <span className="text-[11px] text-slate-400">
                      {report?.status === 'VALIDATED' ? (
                        <span className="text-emerald-400 font-medium">✓ Journée certifiée & verrouillée.</span>
                      ) : (
                        <>Clôture du <strong className="text-white">{formattedSelectedDate}</strong></>
                      )}
                    </span>

                    {isAdmin && report?.status === 'VALIDATED' && (
                      <button
                        type="button"
                        onClick={() => setShowUnlockConfirm(true)}
                        disabled={isValidating}
                        className="w-full sm:w-auto px-3 py-1.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 font-black text-[11px] uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw size={13} />
                        <span>Réouvrir la Caisse</span>
                      </button>
                    )}

                    {isAdmin && report?.status !== 'VALIDATED' && (
                      <button
                        type="button"
                        onClick={handleValidateClosure}
                        disabled={isValidating}
                        className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-black text-[11px] uppercase tracking-wider rounded-lg transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {isValidating ? (
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Lock size={13} />
                        )}
                        <span>
                          {report?.is_reopened || (report?.reopen_count && report?.reopen_count > 0)
                            ? 'Re-Valider (Modifiée)'
                            : 'Valider & Verrouiller'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : activeTab === 'journal' ? (
              /* Journal Tab — compact dense view */
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                  <div className="w-full sm:flex-1 flex items-center gap-2 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <Search size={13} className="text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={`Rechercher ${terminology.student.toLowerCase()}, nature, réf. RCP-...`}
                      className="bg-transparent border-none text-xs w-full text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 justify-end shrink-0">
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 text-emerald-600 dark:text-emerald-400 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet size={12} />
                      <span>CSV ({filteredTransactions.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintReport}
                      className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Printer size={12} />
                      <span>Imprimer</span>
                    </button>
                  </div>
                </div>

                {filteredTransactions.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 text-xs italic bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                    Aucune transaction pour le {formattedSelectedDate}.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                    <table className="w-full text-left border-collapse text-xs min-w-[540px]">
                      <thead>
                        <tr className="bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 text-[10px]">
                          <th className="px-2.5 py-2">Heure</th>
                          <th className="px-2.5 py-2">Type</th>
                          <th className="px-2.5 py-2">Intitulé / {terminology.student}</th>
                          <th className="px-2.5 py-2">Mode</th>
                          <th className="px-2.5 py-2 text-right">Montant</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredTransactions.map((tx, idx) => (
                          <tr key={tx.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-2.5 py-2 font-semibold text-slate-500 whitespace-nowrap tabular-nums">{tx.time}</td>
                            <td className="px-2.5 py-2 font-bold whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded-full text-[9.5px] ${
                                tx.type === 'DECAISSEMENT'
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                  : tx.type === 'FOURNITURE'
                                  ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-800'
                                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                              }`}>
                                {tx.type}
                              </span>
                            </td>
                            <td className="px-2.5 py-2">
                              <div className="font-bold text-slate-900 dark:text-slate-100 leading-tight">{tx.student_name}</div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500">
                                <span>{tx.nature}</span>
                                <span className="font-mono font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                  {tx.reference}
                                </span>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">{tx.payment_method}</td>
                            <td className={`px-2.5 py-2 text-right font-black whitespace-nowrap tabular-nums ${tx.type === 'DECAISSEMENT' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {tx.type === 'DECAISSEMENT' ? '-' : '+'}{fmtNum(Math.round(tx.amount))} {tx.currency}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {/* Compact Journal Summary Footer */}
                    {(() => {
                      const inHTG = filteredTransactions.filter(t => t.type !== 'DECAISSEMENT' && t.currency !== 'USD').reduce((s, t) => s + (Number(t.amount) || 0), 0);
                      const outHTG = filteredTransactions.filter(t => t.type === 'DECAISSEMENT' && t.currency !== 'USD').reduce((s, t) => s + (Number(t.amount) || 0), 0);
                      return (
                        <div className="px-3 py-2 bg-slate-900 text-white text-[11px] flex flex-wrap items-center justify-between gap-2 tabular-nums">
                          <span className="text-slate-300 font-medium">
                            {filteredTransactions.length} opération{filteredTransactions.length > 1 ? 's' : ''}
                          </span>
                          <div className="flex flex-wrap items-center gap-3 font-bold">
                            <span className="text-emerald-400">+{fmtNum(Math.round(inHTG))} HTG</span>
                            {outHTG > 0 && <span className="text-rose-400">-{fmtNum(Math.round(outHTG))} HTG</span>}
                            <span className="text-white border-l border-slate-700 pl-3">
                              Net : {fmtNum(Math.round(inHTG - outHTG))} HTG
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            ) : (
              /* History Tab — slim inline legend + single-row filter bar */
              <div className="space-y-2.5">
                {/* Ultra-compact 1-line Legend Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 text-[10.5px]">
                  <span className="flex items-center gap-1.5 font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider shrink-0">
                    <ShieldCheck size={13} className="text-indigo-600 dark:text-indigo-400" />
                    Traçabilité
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 font-semibold"
                      title="Certifiée à la première clôture sans réouverture"
                    >
                      <ShieldCheck size={11} /> Originale (initiale)
                    </span>
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 font-semibold"
                      title="Déverrouillée pour correction en cours"
                    >
                      <RotateCcw size={11} /> Réouverte (en cours)
                    </span>
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800/50 font-semibold"
                      title="Re-verrouillée après réouverture et régularisations"
                    >
                      <FileEdit size={11} /> Modifiée (re-validée)
                    </span>
                  </div>
                </div>

                {/* Single-row Search & Filter Chips (never wraps orphan on desktop) */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200/90 dark:border-slate-800">
                  <div className="relative flex-1 md:max-w-xs">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Date, responsable, motif..."
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-center gap-1 flex-nowrap overflow-x-auto pb-0.5 md:pb-0">
                    <button
                      type="button"
                      onClick={() => setHistoryFilter('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        historyFilter === 'ALL'
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      Toutes ({historyClosures.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryFilter('ORIGINAL')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        historyFilter === 'ORIGINAL'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40'
                      }`}
                    >
                      <ShieldCheck size={11} />
                      Originales ({historyClosures.filter(c => getCashClosureBadgeInfo(c).type === 'ORIGINAL').length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryFilter('REOPENED')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        historyFilter === 'REOPENED'
                          ? 'bg-amber-600 text-white shadow-2xs'
                          : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40'
                      }`}
                    >
                      <RotateCcw size={11} />
                      Réouvertes ({historyClosures.filter(c => getCashClosureBadgeInfo(c).type === 'REOPENED').length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryFilter('MODIFIED')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        historyFilter === 'MODIFIED'
                          ? 'bg-purple-600 text-white shadow-2xs'
                          : 'bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800/40'
                      }`}
                    >
                      <FileEdit size={11} />
                      Modifiées ({historyClosures.filter(c => getCashClosureBadgeInfo(c).type === 'MODIFIED').length})
                    </button>
                  </div>
                </div>

                {/* Closures Table */}
                {historyLoading ? (
                  <div className="py-10 text-center space-y-2">
                    <RefreshCcw size={20} className="animate-spin text-indigo-600 mx-auto" />
                    <p className="text-xs text-slate-500">Chargement de l'historique...</p>
                  </div>
                ) : filteredHistory.length === 0 ? (
                  <div className="py-7 text-center text-slate-400 text-xs italic bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                    Aucune clôture enregistrée pour ces critères.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs">
                    <table className="w-full text-left border-collapse text-xs min-w-[660px]">
                      <thead>
                        <tr className="bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 text-[10px]">
                          <th className="px-2.5 py-2">Date</th>
                          {hasMultipleCampuses && <th className="px-2.5 py-2">Site</th>}
                          <th className="px-2.5 py-2">Statut</th>
                          <th className="px-2.5 py-2 text-right">Recettes</th>
                          <th className="px-2.5 py-2 text-right">Dépenses</th>
                          <th className="px-2.5 py-2 text-right">Solde Net</th>
                          <th className="px-2.5 py-2">Audit</th>
                          <th className="px-2.5 py-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredHistory.map((c, idx) => {
                          const bInfo = getCashClosureBadgeInfo(c);
                          const isCurrentActive = c.closure_date === selectedDate;

                          return (
                            <tr
                              key={c.id || `${c.closure_date}_${c.campus_id || 'ALL'}_${idx}`}
                              className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                                isCurrentActive ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                              }`}
                            >
                              <td className="px-2.5 py-2 font-black text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                <div className="flex items-center gap-1.5">
                                  <Calendar size={12} className="text-indigo-500 shrink-0" />
                                  <span>{formatDateFR(c.closure_date)}</span>
                                </div>
                              </td>
                              {hasMultipleCampuses && (
                                <td className="px-2.5 py-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                  {c.campus_id ? campuses?.find(cp => cp.id === c.campus_id)?.name || 'Annexe' : 'Tous'}
                                </td>
                              )}
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${bInfo.bgClass} ${bInfo.textClass} ${bInfo.borderClass}`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${bInfo.dotClass}`} />
                                  {bInfo.label}
                                </span>
                                {c.reopen_reason && (
                                  <div className="text-[10px] text-amber-700 dark:text-amber-300 italic max-w-[180px] truncate mt-0.5" title={c.reopen_reason}>
                                    {c.reopen_reason}
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                <div>+{fmtNum(Math.round(c.total_collections_htg))} HTG</div>
                                {c.total_collections_usd > 0 && (
                                  <div className="text-[10px]">+${fmtNum(c.total_collections_usd, 2)}</div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-right font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                                <div>-{fmtNum(Math.round(c.total_expenses_htg))} HTG</div>
                                {c.total_expenses_usd > 0 && (
                                  <div className="text-[10px]">-${fmtNum(c.total_expenses_usd, 2)}</div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-right font-black whitespace-nowrap tabular-nums">
                                <span className={c.net_total_htg >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600'}>
                                  {fmtNum(Math.round(c.net_total_htg))} HTG
                                </span>
                              </td>
                              <td className="px-2.5 py-2 text-[10.5px] text-slate-500 whitespace-nowrap">
                                <div className="font-semibold text-slate-700 dark:text-slate-300">{c.validated_by_name || c.created_by_name || 'Admin'}</div>
                                <div className="text-[9.5px] text-slate-400 tabular-nums">
                                  {c.validated_at ? new Date(c.validated_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '--'}
                                </div>
                              </td>
                              <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => selectHistoryDate(c.closure_date, c.campus_id)}
                                    className={`px-2 py-1 rounded-lg font-bold text-[10.5px] flex items-center gap-1 transition-all cursor-pointer ${
                                      isCurrentActive
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                    }`}
                                  >
                                    <Eye size={11} />
                                    <span>{isCurrentActive ? 'Actif' : 'Ouvrir'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      selectHistoryDate(c.closure_date, c.campus_id);
                                      setTimeout(() => setIsPrintPreviewOpen(true), 150);
                                    }}
                                    className="p-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-all cursor-pointer"
                                    title="Imprimer le PV"
                                  >
                                    <Printer size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Reinforced Confirmation Modal Dialog for Cash Closure Reopening */}
          {showUnlockConfirm && (
            <div
              id="reopen-cash-closure-confirmation-modal"
              className="fixed inset-0 z-[10005] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto animate-in fade-in duration-200"
            >
              <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full border border-amber-400/80 dark:border-amber-500/40 overflow-hidden flex flex-col my-auto animate-in zoom-in-95 duration-200">
                
                {/* Header */}
                <div className="bg-gradient-to-r from-amber-500 to-orange-600 text-white px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                      <ShieldAlert size={18} className="text-white" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-black tracking-tight text-white truncate">
                        Réouvrir la Clôture
                      </h3>
                      <p className="text-[10.5px] text-amber-100 truncate">
                        {formattedSelectedDate} • {activeCampusName || schoolDisplayName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowUnlockConfirm(false);
                      setReopenReason('');
                      setConfirmKeyword('');
                    }}
                    className="p-1 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-all cursor-pointer"
                  >
                    <X size={17} />
                  </button>
                </div>

                {/* Body */}
                <div className="p-4 space-y-3 overflow-y-auto max-h-[75vh]">
                  <div className="px-3 py-2 bg-amber-50/80 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-900/50 flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-600 dark:text-slate-400 font-semibold">Solde net actuel</span>
                    <span className="font-black text-amber-950 dark:text-amber-200">
                      {fmtNum(Math.round(report?.net_total_htg || 0))} HTG
                      {(report?.net_total_usd || 0) > 0 ? ` + $${fmtNum(report?.net_total_usd, 2)}` : ''}
                    </span>
                  </div>

                  <div className="flex items-start gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px]">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Action tracée sous <strong className="text-amber-700 dark:text-amber-300">« Caisse Réouverte »</strong> au nom de <strong>{user.full_name || 'Admin'}</strong>.
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10.5px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        1. Motif <span className="text-rose-500">*</span>
                      </label>
                      <span className={`text-[10px] font-bold ${reopenReason.trim().length >= 5 ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {reopenReason.trim().length >= 5 ? '✓ OK' : `${reopenReason.trim().length}/5 car.`}
                      </span>
                    </div>
                    <textarea
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      placeholder="Ex: Reçu omis, double saisie..."
                      rows={2}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none text-slate-900 dark:text-white resize-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[10.5px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                        2. Tapez « CONFIRMER » <span className="text-rose-500">*</span>
                      </label>
                      {confirmKeyword.trim().toUpperCase() === 'CONFIRMER' && (
                        <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-0.5">
                          <CheckCircle2 size={11} /> Validé
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={confirmKeyword}
                        onChange={(e) => setConfirmKeyword(e.target.value.toUpperCase())}
                        placeholder="CONFIRMER"
                        className={`w-full px-3 py-2 text-xs uppercase font-mono font-bold tracking-widest bg-slate-50 dark:bg-slate-800 rounded-lg border focus:outline-none transition-all ${
                          confirmKeyword.trim().toUpperCase() === 'CONFIRMER'
                            ? 'border-emerald-500 ring-2 ring-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-amber-500 text-slate-900 dark:text-white'
                        }`}
                      />
                      {confirmKeyword.trim().toUpperCase() === 'CONFIRMER' && (
                        <Check size={16} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-emerald-600" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setShowUnlockConfirm(false);
                      setReopenReason('');
                      setConfirmKeyword('');
                    }}
                    disabled={isValidating}
                    className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleReopenClosure}
                    disabled={isValidating || reopenReason.trim().length < 5 || confirmKeyword.trim().toUpperCase() !== 'CONFIRMER'}
                    className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    {isValidating ? (
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <RotateCcw size={13} />
                    )}
                    <span>Déverrouiller</span>
                  </button>
                </div>

            </div>
          </div>
        )}

      </div>
    </div>

      {/* ========================================================================= */}
      {/* PRINT PREVIEW MODAL (ON-SCREEN INTERACTIVE PREVIEW BEFORE PRINTING)       */}
      {/* ========================================================================= */}
      {isPrintPreviewOpen && (
        <div className="fixed inset-0 z-[10010] bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center p-2 sm:p-4 overflow-y-auto print:hidden animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-700 w-full max-w-5xl rounded-2xl shadow-2xl flex flex-col max-h-[95vh] overflow-hidden">
            
            {/* Preview Modal Header */}
            <div className="p-3.5 sm:p-4 bg-slate-950 border-b border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-white shrink-0">
              <div className="flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 sm:p-2.5 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 shrink-0">
                    <Printer size={18} className="sm:w-5 sm:h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-black tracking-tight flex items-center gap-2 flex-wrap">
                      <span className="truncate">Aperçu Avant Impression • Procès-Verbal</span>
                      <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 uppercase shrink-0">
                        Format A4
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 truncate">
                      Journée du {formattedSelectedDate} • {schoolDisplayName}
                    </p>
                  </div>
                </div>

                {/* Mobile Close Button */}
                <button
                  type="button"
                  onClick={() => setIsPrintPreviewOpen(false)}
                  className="xl:hidden p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-all cursor-pointer shrink-0"
                  title="Fermer l'aperçu"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Action Controls Responsive Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 w-full xl:w-auto shrink-0 justify-end">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-300 bg-slate-800/80 px-3 py-2 rounded-xl border border-slate-700 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={includeTransactionsInPrint}
                    onChange={(e) => setIncludeTransactionsInPrint(e.target.checked)}
                    className="w-3.5 h-3.5 text-indigo-600 rounded bg-slate-900 border-slate-700 focus:ring-0 cursor-pointer"
                  />
                  <span>Journal détaillé ({rawTransactions.length} tx)</span>
                </label>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleExportCSV}
                    className="flex-1 sm:flex-none px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-emerald-400 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 border border-slate-700 cursor-pointer shadow-2xs whitespace-nowrap"
                    title="Télécharger les données en CSV"
                  >
                    <FileSpreadsheet size={15} />
                    <span>CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDirectPrint}
                    className="flex-1 sm:flex-none px-4 py-2 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 active:scale-98 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-900/40 cursor-pointer whitespace-nowrap"
                  >
                    <Printer size={15} />
                    <span>Imprimer Direct (A4)</span>
                  </button>

                  {/* Desktop Close Button */}
                  <button
                    type="button"
                    onClick={() => setIsPrintPreviewOpen(false)}
                    className="hidden xl:inline-flex p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                    title="Fermer l'aperçu"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
            </div>

            {/* Preview Sheet Container with Paper Style */}
            <div className="p-4 sm:p-6 overflow-y-auto bg-slate-950/60 flex justify-center flex-1">
              <div className="bg-white text-black w-full max-w-[210mm] p-6 sm:p-8 rounded-lg shadow-2xl space-y-6 text-slate-900 font-sans text-xs border border-slate-200">
                {/* On-screen A4 Paper Layout Preview */}
                {renderPVContent(false)}
              </div>
            </div>

            {/* Preview Modal Footer */}
            <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
              <span className="flex items-center gap-1.5">
                <Info size={14} className="text-indigo-400" />
                Document officiel conforme aux normes d'audit et de gestion comptable.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPrintPreviewOpen(false)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg font-bold cursor-pointer"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={handleDirectPrint}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-black flex items-center gap-1.5 cursor-pointer shadow-md shadow-indigo-900/30"
                >
                  <Printer size={13} />
                  <span>Imprimer (A4)</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DEDICATED PRINTABLE DOCUMENT (RENDERED ONLY DURING BROWSER WINDOW.PRINT)  */}
      {/* ========================================================================= */}
      <div id="cash-closure-printable-sheet" className="hidden print:block p-4 bg-white text-black font-sans">
        {renderPVContent(true)}
      </div>
    </>
  );
};
