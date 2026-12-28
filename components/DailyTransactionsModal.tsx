import React, { useState, useMemo, useEffect } from 'react';
import { X, Receipt, Search, ExternalLink, Calendar, Lock } from 'lucide-react';
import { DailyCashDrawerSummary } from '../utils/academicYearScope';
import { formatLocalDate } from '../utils/formatters';

interface DailyTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  summary: DailyCashDrawerSummary | null;
  activeYearLabel?: string;
  studentLabel?: string;
  onNavigateStudent?: (studentId: string) => void;
  onOpenClosureModal?: () => void;
}

export const DailyTransactionsModal: React.FC<DailyTransactionsModalProps> = ({
  isOpen,
  onClose,
  summary,
  activeYearLabel,
  studentLabel = 'Élève',
  onNavigateStudent,
  onOpenClosureModal
}) => {
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setSelectedYearFilter('ALL');
      setSearchQuery('');
    }
  }, [isOpen]);

  const filteredTransactions = useMemo(() => {
    if (!summary) return [];
    const q = searchQuery.trim().toLowerCase();
    return summary.transactions.filter((tx) => {
      const txYearKey = tx.academicYearId || 'untagged';
      if (selectedYearFilter !== 'ALL' && txYearKey !== selectedYearFilter) return false;
      if (!q) return true;
      return (
        tx.studentName.toLowerCase().includes(q) ||
        tx.receiptRef.toLowerCase().includes(q) ||
        tx.feeLabel.toLowerCase().includes(q) ||
        tx.paymentMethod.toLowerCase().includes(q) ||
        tx.academicYearLabel.toLowerCase().includes(q)
      );
    });
  }, [summary, selectedYearFilter, searchQuery]);

  if (!isOpen || !summary) return null;

  const filteredHTG = filteredTransactions
    .filter((tx) => tx.currency !== 'USD')
    .reduce((acc, tx) => acc + tx.originalAmount, 0);
  const filteredUSD = filteredTransactions
    .filter((tx) => tx.currency === 'USD')
    .reduce((acc, tx) => acc + tx.originalAmount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] flex flex-col bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-amber-50/70 via-white to-emerald-50/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100/80 text-amber-700 border border-amber-200/70 flex items-center justify-center shrink-0">
              <Receipt size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                  Caisse du Jour
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold whitespace-nowrap">
                  <Calendar size={10} />
                  {formatLocalDate(summary.dateKey)}
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                Toutes les transactions encaissées aujourd'hui, toutes sessions confondues
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary strip */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50/80 border-b border-slate-100 shrink-0 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div className="bg-white rounded-2xl border border-slate-200/70 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Transactions</p>
            <p className="text-lg font-black text-slate-900 tabular-nums leading-tight mt-0.5">
              {filteredTransactions.length}
            </p>
            {summary.otherSessionCount > 0 && activeYearLabel && (
              <p className="text-[10px] font-semibold text-indigo-600 truncate mt-0.5">
                dont {summary.otherSessionCount} hors {activeYearLabel}
              </p>
            )}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/70 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Encaissé HTG</p>
            <p className="text-lg font-black text-emerald-700 font-mono tabular-nums leading-tight mt-0.5 truncate">
              {Math.round(selectedYearFilter === 'ALL' && !searchQuery ? summary.totalHTG : filteredHTG).toLocaleString('fr-FR')} G
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-slate-200/70 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Encaissé USD</p>
            <p className="text-lg font-black text-blue-700 font-mono tabular-nums leading-tight mt-0.5 truncate">
              ${(selectedYearFilter === 'ALL' && !searchQuery ? summary.totalUSD : filteredUSD).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
            </p>
          </div>
        </div>

        {/* Filters */}
        {(summary.sessionBreakdown.length > 1 || summary.transactions.length > 4) && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            {summary.sessionBreakdown.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedYearFilter('ALL')}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                    selectedYearFilter === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Toutes ({summary.count})
                </button>
                {summary.sessionBreakdown.map((sb) => (
                  <button
                    key={sb.yearId}
                    type="button"
                    onClick={() => setSelectedYearFilter(sb.yearId)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      selectedYearFilter === sb.yearId
                        ? sb.isOtherSession
                          ? 'bg-indigo-600 text-white'
                          : 'bg-emerald-600 text-white'
                        : sb.isOtherSession
                          ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {sb.label} ({sb.count})
                  </button>
                ))}
              </div>
            )}
            {summary.transactions.length > 4 && (
              <div className="relative flex-1 sm:max-w-xs">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Rechercher ${studentLabel.toLowerCase()}, reçu...`}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                />
              </div>
            )}
          </div>
        )}

        {/* Transactions List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-2">
          {filteredTransactions.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-bold text-slate-500">Aucune transaction trouvée pour ce filtre.</p>
              <p className="text-xs text-slate-400 mt-1">Les encaissements du jour apparaissent ici automatiquement.</p>
            </div>
          ) : (
            filteredTransactions.map((tx) => {
              const timeStr = new Date(tx.created_at).toLocaleTimeString('fr-FR', {
                hour: '2-digit',
                minute: '2-digit'
              });
              return (
                <div
                  key={tx.key}
                  className={`p-3 rounded-2xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    tx.isOtherSession
                      ? 'bg-indigo-50/40 border-indigo-200/70 hover:bg-indigo-50/70'
                      : 'bg-white border-slate-200/80 hover:bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tx.student_id && onNavigateStudent ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateStudent(tx.student_id as string);
                          }}
                          className="inline-flex items-center gap-1 text-xs sm:text-sm font-black text-slate-900 hover:text-indigo-700 cursor-pointer truncate max-w-full"
                        >
                          <span className="truncate">{tx.studentName}</span>
                          <ExternalLink size={11} className="shrink-0 opacity-60" />
                        </button>
                      ) : (
                        <span className="text-xs sm:text-sm font-black text-slate-900 truncate">
                          {tx.studentName}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black whitespace-nowrap ${
                          tx.isOtherSession
                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-200/70'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                        }`}
                      >
                        {tx.academicYearLabel}
                      </span>
                      {tx.isWallet && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black whitespace-nowrap bg-purple-50 text-purple-700 border border-purple-200/80">
                          Avoir Portef.
                        </span>
                      )}
                      {tx.isWalletSettlement && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold whitespace-nowrap bg-amber-50 text-amber-700 border border-amber-200/80">
                          Débit Portef. (hors caisse)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="font-mono font-bold text-slate-700">{tx.receiptRef}</span>
                      <span>•</span>
                      <span>{timeStr}</span>
                      <span>•</span>
                      <span className="font-semibold text-slate-600">{tx.feeLabel}</span>
                      <span>•</span>
                      <span>{tx.paymentMethod}</span>
                    </div>
                  </div>
                  <div className="sm:text-right shrink-0 flex sm:flex-col items-baseline sm:items-end justify-between gap-1 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    {tx.currency === 'USD' ? (
                      <>
                        <span className={`text-sm font-black font-mono whitespace-nowrap ${tx.isWalletSettlement ? 'text-slate-400 line-through' : 'text-blue-700'}`}>
                          ${tx.originalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                        </span>
                        <span className="text-[10.5px] font-mono text-slate-500 whitespace-nowrap">
                          ≈ {Math.round(tx.amountHTG).toLocaleString('fr-FR')} HTG
                        </span>
                      </>
                    ) : (
                      <span className={`text-sm font-black font-mono whitespace-nowrap ${tx.isWalletSettlement ? 'text-slate-400 line-through' : tx.isWallet ? 'text-purple-700' : 'text-emerald-700'}`}>
                        {Math.round(tx.originalAmount).toLocaleString('fr-FR')} HTG
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/70 shrink-0 flex items-center justify-between gap-2">
          <p className="text-[10.5px] text-slate-500 truncate">
            Recettes annuelles isolées par session • Caisse du jour consolidée
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenClosureModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenClosureModal();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Lock size={12} />
                <span>Clôture</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
