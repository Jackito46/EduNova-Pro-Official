import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  TrendingUp, 
  X, 
  Search, 
  ArrowUpDown, 
  Copy, 
  Check, 
  Layers, 
  FileSpreadsheet
} from 'lucide-react';
import { toast } from 'sonner';

export interface ClassRevenueItem {
  name: string;
  montant: number;
}

interface ClassRevenueModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: ClassRevenueItem[];
  totalCollected: number;
  hasUSD?: boolean;
  schoolName?: string;
  terminology?: {
    option?: string;
    options?: string;
    student?: string;
    students?: string;
    tuition?: string;
    [key: string]: any;
  };
}

export const ClassRevenueModal: React.FC<ClassRevenueModalProps> = ({
  isOpen,
  onClose,
  data = [],
  totalCollected = 0,
  hasUSD = false,
  schoolName,
  terminology = {}
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc' | 'alpha'>('desc');
  const [copied, setCopied] = useState(false);

  const optionLabel = terminology.option || 'Classe';
  const optionsLabel = terminology.options || 'Classes';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) {
      setSearchTerm('');
      setSortOrder('desc');
    }
  }, [isOpen]);

  const processedData = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const result = data.filter(item =>
      item.name.toLowerCase().includes(term)
    );

    if (sortOrder === 'desc') {
      result.sort((a, b) => b.montant - a.montant);
    } else if (sortOrder === 'asc') {
      result.sort((a, b) => a.montant - b.montant);
    } else {
      result.sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
    }

    return result;
  }, [data, searchTerm, sortOrder]);

  const metrics = useMemo(() => {
    const totalCount = data.length;
    const contributingCount = data.filter(d => d.montant > 0).length;
    const average = contributingCount > 0 ? Math.round(totalCollected / contributingCount) : 0;
    const topItem = [...data].sort((a, b) => b.montant - a.montant)[0];
    const topPercentage = (totalCollected > 0 && topItem)
      ? ((topItem.montant / totalCollected) * 100).toFixed(1)
      : '0.0';
    const maxMontant = data.length > 0 ? Math.max(...data.map(d => d.montant), 1) : 1;

    return {
      totalCount,
      contributingCount,
      average,
      topItem,
      topPercentage,
      maxMontant
    };
  }, [data, totalCollected]);

  const handleExportCSV = () => {
    if (data.length === 0) {
      toast.error("Aucune donnée à exporter.");
      return;
    }

    const headers = [`"${optionLabel}"`, '"Montant Collecté (HTG)"', '"% du Total"'];
    const rows = processedData.map(item => {
      const pct = totalCollected > 0 ? ((item.montant / totalCollected) * 100).toFixed(1) : '0.0';
      return [`"${item.name}"`, item.montant, `"${pct}%"`].join(',');
    });

    const csvContent = [
      `"Recettes par ${optionLabel} - ${schoolName || 'Établissement'}"`,
      `"Total Général: ${totalCollected.toLocaleString()} HTG${hasUSD ? ' eq.' : ''}"`,
      `"Date: ${new Date().toLocaleDateString('fr-FR')}"`,
      '',
      headers.join(','),
      ...rows
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `recettes_par_${optionLabel.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success("Fichier CSV exporté avec succès.");
  };

  const handleCopySummary = () => {
    if (data.length === 0) return;

    const lines = [
      `Recettes par ${optionLabel} (Global) - ${schoolName || 'Établissement'}`,
      `Total Général: ${totalCollected.toLocaleString()} HTG${hasUSD ? ' eq.' : ''}`,
      `Date: ${new Date().toLocaleDateString('fr-FR')}`,
      '----------------------------------------',
      ...processedData.map((item, idx) => {
        const pct = totalCollected > 0 ? ((item.montant / totalCollected) * 100).toFixed(1) : '0';
        return `${idx + 1}. ${item.name} : ${item.montant.toLocaleString()} HTG (${pct}%)`;
      })
    ];

    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    toast.success("Bilan copié dans le presse-papier !");
    setTimeout(() => setCopied(false), 2500);
  };

  const sortLabel = sortOrder === 'desc' ? 'Décroissant' : sortOrder === 'asc' ? 'Croissant' : 'Nom (A–Z)';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-[3px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200/80 w-full sm:max-w-2xl lg:max-w-[700px] max-h-[92vh] sm:max-h-[86vh] flex flex-col overflow-hidden text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            {/* EN-TÊTE ULTRA-COMPACT */}
            <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-100 bg-white flex items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center shrink-0 border border-emerald-200/60">
                  <TrendingUp size={17} className="stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <h3 className="text-sm sm:text-[15px] font-black text-slate-900 tracking-tight truncate leading-tight">
                      Recettes par {optionLabel}
                    </h3>
                    <span className="text-[11px] font-bold text-emerald-600 shrink-0">Global</span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate leading-snug">
                    {schoolName ? `${schoolName} · ` : ''}Encaissements effectifs ({data.length})
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  title="Exporter en CSV"
                  aria-label="Exporter en CSV"
                  className="h-8 px-2 sm:px-2.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors inline-flex items-center gap-1.5 text-[11px] font-semibold border border-transparent hover:border-emerald-200/60 cursor-pointer"
                >
                  <FileSpreadsheet size={15} />
                  <span className="hidden md:inline">CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  title="Copier le résumé"
                  aria-label="Copier le résumé"
                  className="h-8 px-2 sm:px-2.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors inline-flex items-center gap-1.5 text-[11px] font-semibold border border-transparent hover:border-indigo-200/60 cursor-pointer"
                >
                  {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                  <span className="hidden md:inline">{copied ? 'Copié' : 'Copier'}</span>
                </button>
                <div className="w-px h-4 bg-slate-200 mx-0.5" />
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="Fermer (Échap)"
                  aria-label="Fermer"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* BANDEAU KPI DENSE (1 LIGNE SUR TABLETTE/DESKTOP, 2x2 COMPACT SUR MOBILE) */}
            <div className="px-3.5 sm:px-5 py-2 bg-slate-50/80 border-b border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 shrink-0">
              <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/60 min-w-0">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block leading-none mb-1 truncate">
                  Total Collecté
                </span>
                <span className="text-xs sm:text-[13px] font-black text-emerald-700 tabular-nums block truncate leading-tight">
                  {totalCollected.toLocaleString()} <span className="text-[9.5px] font-semibold text-slate-400">HTG</span>
                </span>
              </div>
              <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/60 min-w-0">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block leading-none mb-1 truncate">
                  {optionsLabel} actives
                </span>
                <span className="text-xs sm:text-[13px] font-black text-slate-800 tabular-nums block truncate leading-tight">
                  {metrics.contributingCount} <span className="text-[10px] font-semibold text-slate-400">/ {metrics.totalCount}</span>
                </span>
              </div>
              <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/60 min-w-0">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block leading-none mb-1 truncate">
                  Moy. / {optionLabel}
                </span>
                <span className="text-xs sm:text-[13px] font-black text-indigo-600 tabular-nums block truncate leading-tight">
                  {metrics.average.toLocaleString()} <span className="text-[9.5px] font-semibold text-slate-400">HTG</span>
                </span>
              </div>
              <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/60 min-w-0">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 block leading-none mb-1 truncate">
                  Leader
                </span>
                <span className="text-xs sm:text-[13px] font-black text-slate-900 truncate block leading-tight" title={metrics.topItem?.name}>
                  {metrics.topItem ? metrics.topItem.name : '—'}{' '}
                  <span className="text-[10px] text-emerald-600 font-bold tabular-nums">({metrics.topPercentage}%)</span>
                </span>
              </div>
            </div>

            {/* BARRE D'OUTILS COMPACTE : RECHERCHE & TRI */}
            <div className="px-3.5 sm:px-5 py-2 bg-white border-b border-slate-100 flex items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={`Filtrer (${optionLabel.toLowerCase()})...`}
                  className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50/90 border border-slate-200/90 rounded-lg placeholder:text-slate-400 text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-medium"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                    aria-label="Effacer la recherche"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : sortOrder === 'asc' ? 'alpha' : 'desc')}
                className="h-8 px-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200/90 font-semibold text-[11px] transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                title={`Ordre de tri actuel : ${sortLabel} — cliquer pour changer`}
              >
                <ArrowUpDown size={12} className="text-slate-400" />
                <span>{sortLabel}</span>
              </button>

              <span className="hidden sm:inline-flex items-center h-8 px-2 rounded-lg bg-slate-100/80 text-[11px] font-bold text-slate-500 tabular-nums shrink-0 whitespace-nowrap">
                {processedData.length}/{data.length}
              </span>
            </div>

            {/* TABLEAU COMPACT À LIGNES FINES & EN-TÊTE FIXE */}
            <div className="flex-1 overflow-y-auto custom-scrollbar min-h-[160px] bg-white">
              {processedData.length === 0 ? (
                <div className="py-10 px-4 text-center text-slate-400 space-y-1.5">
                  <Layers size={26} className="mx-auto text-slate-300 stroke-[1.6]" />
                  <p className="text-xs font-bold text-slate-600">Aucun résultat</p>
                  <p className="text-[11px] text-slate-400">Modifiez votre filtre pour afficher d&apos;autres entrées.</p>
                </div>
              ) : (
                <>
                  {/* En-tête de colonnes fixe (tablette & desktop) */}
                  <div className="hidden sm:grid sm:grid-cols-12 sticky top-0 z-10 bg-slate-50/95 backdrop-blur-sm border-b border-slate-200/70 px-5 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <div className="col-span-1 text-center">#</div>
                    <div className="col-span-4">{optionLabel}</div>
                    <div className="col-span-3 pl-2">Poids relatif</div>
                    <div className="col-span-2 text-right">Montant</div>
                    <div className="col-span-2 text-right">% Total</div>
                  </div>

                  {/* Liste dense séparée par des filets fins */}
                  <div className="divide-y divide-slate-100">
                    {processedData.map((item, idx) => {
                      const pctValue = totalCollected > 0 ? (item.montant / totalCollected) * 100 : 0;
                      const percentage = pctValue.toFixed(1);
                      const relativeWidth = metrics.maxMontant > 0
                        ? Math.min(100, item.montant > 0 ? Math.max(2, (item.montant / metrics.maxMontant) * 100) : 0)
                        : 0;

                      const isTop1 = idx === 0 && sortOrder === 'desc' && item.montant > 0;
                      const isTop2 = idx === 1 && sortOrder === 'desc' && item.montant > 0;
                      const isTop3 = idx === 2 && sortOrder === 'desc' && item.montant > 0;

                      const rankBadge = isTop1
                        ? 'bg-amber-100 text-amber-800 border-amber-300/80'
                        : isTop2
                        ? 'bg-slate-200/90 text-slate-700 border-slate-300/80'
                        : isTop3
                        ? 'bg-orange-100 text-orange-800 border-orange-200/80'
                        : '';

                      const pctBadge = pctValue >= 20
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                        : pctValue >= 5
                        ? 'bg-sky-50 text-sky-700 border-sky-200/70'
                        : 'bg-slate-50 text-slate-600 border-slate-200/70';

                      return (
                        <div
                          key={item.name}
                          className="hover:bg-emerald-50/40 transition-colors px-3.5 sm:px-5 py-2 sm:py-2 flex flex-col sm:grid sm:grid-cols-12 sm:items-center gap-1.5 sm:gap-2"
                        >
                          {/* Rang (desktop/tablette) */}
                          <div className="hidden sm:flex sm:col-span-1 items-center justify-center">
                            {rankBadge ? (
                              <span className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center border ${rankBadge}`}>
                                {idx + 1}
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                {idx + 1}
                              </span>
                            )}
                          </div>

                          {/* Nom + montant mobile sur la même ligne */}
                          <div className="sm:col-span-4 flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`sm:hidden w-5 h-5 rounded-full text-[9.5px] font-black flex items-center justify-center shrink-0 tabular-nums border ${rankBadge || 'bg-slate-100 text-slate-500 border-slate-200/70'}`}>
                                {idx + 1}
                              </span>
                              <span className="font-bold text-slate-800 text-[12.5px] sm:text-[13px] truncate" title={item.name}>
                                {item.name}
                              </span>
                            </div>

                            <div className="sm:hidden flex items-center gap-1.5 shrink-0 tabular-nums">
                              <span className="font-black text-slate-900 text-xs whitespace-nowrap">
                                {item.montant.toLocaleString()} <span className="text-[9.5px] text-slate-400 font-semibold">HTG</span>
                              </span>
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${pctBadge}`}>
                                {percentage}%
                              </span>
                            </div>
                          </div>

                          {/* Barre de progression fluide */}
                          <div className="sm:col-span-3 sm:pl-2 w-full">
                            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  isTop1 ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : item.montant > 0 ? 'bg-emerald-500/85' : 'bg-transparent'
                                }`}
                                style={{ width: `${relativeWidth}%` }}
                              />
                            </div>
                          </div>

                          {/* Montant (desktop/tablette) */}
                          <div className="hidden sm:block sm:col-span-2 text-right tabular-nums whitespace-nowrap">
                            <span className="font-extrabold text-slate-900 text-[12.5px]">
                              {item.montant.toLocaleString()}
                            </span>
                            <span className="text-[9.5px] text-slate-400 font-semibold ml-1">HTG</span>
                          </div>

                          {/* % Total (desktop/tablette) */}
                          <div className="hidden sm:flex sm:col-span-2 items-center justify-end">
                            <span className={`inline-flex items-center justify-center min-w-[48px] px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums border ${pctBadge}`}>
                              {percentage}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* PIED DE PAGE COMPACT SUR UNE SEULE LIGNE */}
            <div className="px-3.5 sm:px-5 py-2.5 bg-slate-50/90 border-t border-slate-200/70 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shrink-0">
              <div className="min-w-0">
                <span className="text-[10px] font-black text-slate-700 uppercase tracking-wider block leading-tight">
                  Total Général Encaissé
                </span>
                <p className="text-[10px] text-slate-400 truncate leading-snug">
                  Versements validés{hasUSD ? ' · Équivalence HTG' : ''}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0 ml-auto">
                <div className="text-right tabular-nums whitespace-nowrap leading-none">
                  <span className="text-base sm:text-[17px] font-black text-emerald-600 tracking-tight">
                    {totalCollected.toLocaleString()}
                  </span>
                  <span className="text-[10.5px] font-bold text-slate-500 ml-1">
                    HTG{hasUSD ? ' eq.' : ''}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors active:scale-95 cursor-pointer shrink-0"
                >
                  Fermer
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
