import React, { useState, useMemo, useRef } from 'react';
import { 
  Printer, CheckCircle2, Share2, Copy, Check, 
  Download, MessageSquare, Plus, X, FileText, 
  Receipt, Calendar, Clock, User, CreditCard, 
  ArrowLeft, Sparkles, ShieldCheck, QrCode, 
  Building, ExternalLink, Store, Tag, BadgeCheck, 
  Landmark, Layers, Eye, Smartphone, CheckCheck,
  Scissors, Barcode as BarcodeIcon, DollarSign,
  ChevronRight, RefreshCw, SmartphoneNfc
} from 'lucide-react';
import { toast } from 'sonner';
import { formatStudentName } from '../utils/formatters';
import { useSchool } from '../contexts/SchoolContext';

export interface SaleReceiptItem {
  id?: string;
  catalog_item_id?: string;
  label?: string;
  description?: string;
  unit_price: number;
  quantity: number;
  currency?: string;
  unit_measure?: string;
  is_deferred?: boolean;
  category?: string;
  total_amount?: number;
}

export interface ModernSaleReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNewSale?: () => void;
  transactionRef: string;
  created_at?: string | Date;
  student?: {
    id?: string;
    first_name?: string;
    last_name?: string;
    effectiveClassName?: string;
    class?: { name?: string };
    classes?: { name?: string };
  } | null;
  items: SaleReceiptItem[];
  totalAmount: number;
  currency?: 'HTG' | 'USD';
  paymentMethod?: string;
  bankName?: string;
  referenceNumber?: string;
  cashierName?: string;
  schoolDetails?: {
    name?: string;
    address?: string;
    phone?: string;
    logo_url?: string;
    email?: string;
    slogan?: string;
  } | null;
  academicYearLabel?: string;
  exchangeRate?: number;
  amountReceived?: number;
  changeDue?: number;
}

// Generate realistic SVG Barcode for Epson thermal crisp reproduction
const ThermalBarcodeSVG: React.FC<{ code: string }> = ({ code }) => {
  const cleanCode = (code || 'POS-000000').toUpperCase();
  // Generate consistent bar widths based on code characters
  const bars = useMemo(() => {
    let pattern = [2, 1, 1, 2, 1, 2, 2, 1, 1, 2];
    for (let i = 0; i < cleanCode.length; i++) {
      const charCode = cleanCode.charCodeAt(i);
      pattern.push((charCode % 3) + 1, ((charCode * 2) % 3) + 1, (charCode % 2) + 1);
    }
    pattern.push(2, 1, 1, 2, 1, 2);
    return pattern;
  }, [cleanCode]);

  let currentX = 10;
  return (
    <div className="flex flex-col items-center justify-center my-1.5 w-full">
      <svg className="h-10 w-full max-w-[200px]" viewBox="0 0 220 40" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="40" fill="#ffffff" />
        {bars.map((width, idx) => {
          const isBar = idx % 2 === 0;
          const x = currentX;
          currentX += width * 2.2;
          if (x > 210) return null;
          return isBar ? (
            <rect key={idx} x={x} y="2" width={width * 2} height="32" fill="#000000" />
          ) : null;
        })}
      </svg>
      <span className="font-mono text-[9px] tracking-widest font-black text-black uppercase mt-0.5">
        *{cleanCode}*
      </span>
    </div>
  );
};

export const ModernSaleReceiptModal: React.FC<ModernSaleReceiptModalProps> = ({
  isOpen,
  onClose,
  onNewSale,
  transactionRef,
  created_at = new Date(),
  student,
  items = [],
  totalAmount = 0,
  currency = 'HTG',
  paymentMethod = 'Cash',
  bankName,
  referenceNumber,
  cashierName,
  schoolDetails,
  academicYearLabel,
  exchangeRate,
  amountReceived,
  changeDue
}) => {
  const { terminology } = useSchool();
  // Default directly to 'thermal' as requested for POS thermal receipt focus
  const [activeTab, setActiveTab] = useState<'thermal' | 'card' | 'invoice'>('thermal');
  const [copied, setCopied] = useState(false);

  // Format thermique : 80mm (Standard POS) ou 58mm (Mobile POS) avec synchronisation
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

  const dateObj = useMemo(() => {
    return created_at instanceof Date ? created_at : new Date(created_at);
  }, [created_at]);

  const formattedDate = dateObj.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

  const formattedTime = dateObj.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  });

  const studentName = student 
    ? formatStudentName(student.last_name, student.first_name).fullName 
    : 'Client Passant / Vente Libre';

  const studentClass = student?.effectiveClassName || 
    student?.class?.name || 
    student?.classes?.name || 
    'Vente Directe';

  const totalQuantity = items.reduce((acc, it) => acc + (it.quantity || 1), 0);

  // Generate plain text summary for copying and WhatsApp sharing
  const receiptText = useMemo(() => {
    const schoolName = schoolDetails?.name || 'Institution Scolaire';
    const lines = [
      `🏫 *${schoolName.toUpperCase()}*`,
      `📄 *REÇU DE VENTE & FOURNITURES*`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `🔖 *Ticket N° :* #${transactionRef}`,
      `📅 *Date :* ${formattedDate} à ${formattedTime}`,
      `👤 *Acheteur / ${terminology.student} :* ${studentName}`,
      `🎓 *${terminology.class} :* ${studentClass}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `🛒 *ARTICLES ACHETÉS :*`,
      ...items.map(item => {
        const itemLabel = item.label || item.description || 'Article';
        const qty = item.quantity || 1;
        const measure = item.unit_measure ? ` ${item.unit_measure}` : '';
        const itemTotal = (item.total_amount || (item.unit_price * qty)).toLocaleString();
        const deferredTag = item.is_deferred ? ' ⚠️ (Livraison différée)' : '';
        return `• ${qty}${measure}x ${itemLabel} : ${itemTotal} ${item.currency || currency}${deferredTag}`;
      }),
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `💰 *NET TOTAL PERÇU :* ${totalAmount.toLocaleString()} ${currency}`,
      `💳 *Mode Règlement :* ${paymentMethod}${bankName ? ` (${bankName})` : ''}`,
      `✍️ *Caissier :* ${cashierName || 'Boutique'}`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `_Conservez ce reçu pour toute réclamation. Merci !_`
    ];
    return lines.join('\n');
  }, [schoolDetails, transactionRef, formattedDate, formattedTime, studentName, studentClass, items, totalAmount, currency, paymentMethod, bankName, cashierName, terminology.student, terminology.class]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      setCopied(true);
      toast.success("Reçu copié dans le presse-papier !");
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      toast.error("Impossible de copier le reçu.");
    }
  };

  const handleWhatsApp = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(receiptText)}`;
    window.open(url, '_blank');
  };

  const handleDownloadTxt = () => {
    const element = document.createElement("a");
    const file = new Blob([receiptText], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = `Recu_Vente_${posFormat}_${transactionRef}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    toast.success("Fichier ticket téléchargé !");
  };

  const handlePrint = () => {
    window.print();
  };

  if (!isOpen) return null;

  return (
    <>
      {/* SCREEN MODAL DIALOG */}
      <div className={`fixed inset-0 z-[200] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-1.5 sm:p-3 md:p-4 overflow-y-auto animate-in fade-in duration-150 ${activeTab === 'invoice' ? 'print:static print:inset-auto print:bg-white print:backdrop-blur-none print:p-0 print:block print:overflow-visible' : 'print:hidden'}`}>
        <div className={`bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden w-full max-h-[96dvh] flex flex-col border border-slate-200/90 my-auto transition-all ${activeTab === 'invoice' ? 'max-w-3xl print:max-w-none print:max-h-none print:rounded-none print:border-0 print:shadow-none print:overflow-visible print:block' : 'max-w-2xl'}`}>
          
          {/* COMPACT MODERN DARK HEADER */}
          <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white px-3 sm:px-4 py-2.5 relative overflow-hidden shrink-0 border-b border-slate-800 print:hidden">
            <div className="absolute top-0 right-0 translate-x-10 -translate-y-10 w-36 h-36 bg-emerald-500/15 rounded-full blur-2xl pointer-events-none"></div>

            {/* Row 1: Title, Status, Year & Close */}
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 rounded-xl flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/20">
                  <Printer size={16} className="stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="text-sm sm:text-base font-black text-white tracking-tight leading-none truncate">
                      Fiche de Vente & Reçu
                    </h2>
                    {academicYearLabel && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200 border border-indigo-400/30 leading-none shrink-0">
                        {academicYearLabel}
                      </span>
                    )}
                    <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 leading-none shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                      {activeTab === 'invoice' ? 'Format A4' : `POS ${posFormat}`}
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-slate-400 mt-0.5 leading-none truncate">
                    {formattedDate} • {formattedTime}
                    {cashierName ? ` • ${cashierName}` : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors shrink-0"
                title="Fermer"
                aria-label="Fermer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Row 2: Unified Slim Metadata Strip */}
            <div className="relative z-10 mt-2 grid grid-cols-2 sm:grid-cols-4 bg-white/[0.06] border border-white/10 rounded-xl px-2.5 py-1.5 gap-x-3 gap-y-1 text-[11px]">
              <div className="min-w-0">
                <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wide block leading-tight">Ticket N°</span>
                <span className="font-mono font-black text-emerald-400 truncate block leading-tight">#{transactionRef}</span>
              </div>
              <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-3">
                <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wide block leading-tight">{terminology.student} / Acheteur</span>
                <span className="font-bold text-white truncate block leading-tight">{studentName}</span>
              </div>
              <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-3">
                <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wide block leading-tight">Règlement</span>
                <span className="font-bold text-slate-200 truncate block leading-tight">{paymentMethod}</span>
              </div>
              <div className="min-w-0 sm:border-l sm:border-white/10 sm:pl-3 text-right">
                <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wide block leading-tight">Net Encaissé</span>
                <span className="font-mono font-black text-emerald-300 tabular-nums whitespace-nowrap block leading-tight">
                  {totalAmount.toLocaleString()} {currency}
                </span>
              </div>
            </div>

            {/* Row 3: Single Compact Mode & Share Toolbar */}
            <div className="relative z-10 mt-2 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
                <div className="flex bg-slate-900/90 p-0.5 rounded-lg border border-slate-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('thermal')}
                    className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-black transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      activeTab === 'thermal'
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Smartphone size={12} />
                    <span>Ticket</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('card')}
                    className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-black transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      activeTab === 'card'
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Eye size={12} />
                    <span className="hidden sm:inline">Vue Écran</span>
                    <span className="sm:hidden">Écran</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('invoice')}
                    className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-black transition-all flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      activeTab === 'invoice'
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FileText size={12} />
                    <span className="hidden sm:inline">Facture A4</span>
                    <span className="sm:hidden">A4</span>
                  </button>
                </div>

                {activeTab === 'thermal' && (
                  <div className="flex items-center bg-white/10 p-0.5 rounded-lg border border-white/10 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePosFormatChange('80mm')}
                      className={`px-2 py-1 rounded-md text-[10px] font-black transition-all cursor-pointer whitespace-nowrap ${
                        posFormat === '80mm'
                          ? 'bg-emerald-400 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title="Format Standard POS 80mm"
                    >
                      80mm
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePosFormatChange('58mm')}
                      className={`px-2 py-1 rounded-md text-[10px] font-black transition-all cursor-pointer whitespace-nowrap ${
                        posFormat === '58mm'
                          ? 'bg-emerald-400 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                      title="Format Compact Mobile POS 58mm"
                    >
                      58mm
                    </button>
                  </div>
                )}
              </div>

              {/* Compact Utility Share Buttons */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleWhatsApp}
                  title="Partager sur WhatsApp"
                  className="h-7 px-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 rounded-lg border border-emerald-500/30 transition-all active:scale-95 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  <MessageSquare size={12} />
                  <span className="hidden md:inline">WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  title="Copier le récapitulatif"
                  className="h-7 px-2 bg-white/5 hover:bg-white/15 text-slate-200 rounded-lg border border-white/10 transition-all active:scale-95 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  {copied ? <CheckCheck size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  <span className="hidden md:inline">{copied ? 'Copié' : 'Copier'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  title="Télécharger le ticket TXT"
                  className="h-7 px-2 bg-white/5 hover:bg-white/15 text-slate-200 rounded-lg border border-white/10 transition-all active:scale-95 flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                >
                  <Download size={12} />
                  <span className="hidden md:inline">TXT</span>
                </button>
              </div>
            </div>
          </div>

          {/* TAB 1: THERMAL RECEIPT (SUPPORT DUAL POS 80MM & 58MM) */}
          {activeTab === 'thermal' && (
            <div className="p-2.5 sm:p-4 bg-slate-200/75 overflow-y-auto flex-1 flex flex-col items-center justify-start">
              
              {/* POS THERMAL PAPER SIMULATOR CONTAINER (80MM / 58MM) */}
              <div className={`w-full ${posFormat === '58mm' ? 'max-w-[250px] p-2.5 text-[9.5px]' : 'max-w-[348px] p-3 sm:p-4 text-[10.5px]'} transition-all duration-200 bg-white text-black font-mono leading-tight shadow-xl border border-slate-300/90 rounded-xl relative`}>
                
                {/* Paper Top Jagged/Cutter Marker */}
                <div className="flex items-center justify-between text-[8px] text-slate-600 uppercase font-black tracking-wider pb-1.5 mb-1.5 border-b border-dashed border-slate-400">
                  <span className="flex items-center gap-1">
                    <Scissors size={9} /> Thermique {posFormat}
                  </span>
                  <span>{posFormat === '58mm' ? 'Mobile (32 col)' : 'Epson (48 col)'}</span>
                </div>

                {/* 1. INSTITUTIONAL HEADER */}
                <div className="text-center space-y-0.5 pb-2 border-b-2 border-black">
                  {schoolDetails?.logo_url ? (
                    <img 
                      src={schoolDetails.logo_url} 
                      alt="Logo" 
                      className="h-8 mx-auto mb-1 object-contain grayscale contrast-200" 
                      referrerPolicy="no-referrer" 
                    />
                  ) : (
                    <div className="w-7 h-7 mx-auto bg-black text-white font-black text-xs flex items-center justify-center rounded mb-1">
                      {schoolDetails?.name?.charAt(0) || 'E'}
                    </div>
                  )}

                  <h1 className="font-black text-[12px] tracking-tight uppercase leading-tight text-black">
                    {schoolDetails?.name || 'INSTITUTION SCOLAIRE'}
                  </h1>

                  {schoolDetails?.slogan && (
                    <p className="text-[8.5px] font-sans italic text-slate-700 leading-tight">« {schoolDetails.slogan} »</p>
                  )}

                  {(schoolDetails?.address || schoolDetails?.phone || schoolDetails?.email) && (
                    <div className="text-[8.5px] text-slate-800 font-sans font-medium leading-tight">
                      {schoolDetails?.address && <p>{schoolDetails.address}</p>}
                      {schoolDetails?.phone && <p>Tél: {schoolDetails.phone}</p>}
                      {schoolDetails?.email && <p>Email: {schoolDetails.email}</p>}
                    </div>
                  )}
                </div>

                {/* 2. RECEIPT TITLE & BARCODE BADGE */}
                <div className="my-1.5 py-1 text-center bg-slate-100 border border-black rounded">
                  <p className="font-black text-[11px] tracking-widest uppercase text-black leading-tight">
                    REÇU DE VENTE & FOURNITURES
                  </p>
                  <p className="text-[9.5px] font-bold text-black tracking-wider leading-tight">
                    TICKET N° #{transactionRef}
                  </p>
                </div>

                {/* 3. TRANSACTION CONTEXT METADATA */}
                <div className="grid grid-cols-2 gap-1.5 text-[9px] py-1.5 border-b border-dashed border-black">
                  <div className="space-y-0.5 min-w-0">
                    <div>
                      <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">Date & Heure :</span>
                      <span className="font-black text-black leading-tight">{formattedDate} {formattedTime}</span>
                    </div>
                    <div>
                      <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">Caissier :</span>
                      <span className="font-black text-black truncate block leading-tight">{cashierName || 'Boutique / Économat'}</span>
                    </div>
                    {academicYearLabel && (
                      <div>
                        <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">{terminology.academicYear} :</span>
                        <span className="font-bold text-black leading-tight">{academicYearLabel}</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-0.5 text-right border-l border-dashed border-slate-300 pl-1.5 min-w-0">
                    <div>
                      <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">Acheteur / {terminology.student} :</span>
                      <span className="font-black text-black block truncate leading-tight">{studentName}</span>
                    </div>
                    <div>
                      <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">{terminology.class} :</span>
                      <span className="font-bold text-black block truncate leading-tight">{studentClass}</span>
                    </div>
                    {student?.id && (
                      <div>
                        <span className="text-slate-600 uppercase text-[7.5px] font-bold block leading-tight">Matricule :</span>
                        <span className="font-mono text-black leading-tight">ID-{student.id.substring(0, 8)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. ITEMS TABLE (3 COLUMNS: QTE | ARTICLE | TOTAL) */}
                <div className="my-2">
                  <div className="flex justify-between text-[8.5px] font-black uppercase text-slate-700 border-b border-black pb-1 mb-1">
                    <span className="w-8">Qté</span>
                    <span className="flex-1 px-1">Désignation</span>
                    <span className="text-right">Total</span>
                  </div>

                  <div className="space-y-1.5">
                    {items.map((item, idx) => {
                      const itemLabel = item.label || item.description || 'Article';
                      const qty = item.quantity || 1;
                      const unitP = item.unit_price || 0;
                      const lineTotal = item.total_amount || (unitP * qty);
                      const itemCurr = item.currency || currency;

                      return (
                        <div key={idx} className="border-b border-dotted border-slate-200 pb-1 last:border-0">
                          <div className="flex justify-between items-start">
                            <span className="w-8 font-black text-black text-[10px]">
                              {qty}x
                            </span>
                            <div className="flex-1 px-1">
                              <p className="font-black text-black text-[10.5px] leading-tight">
                                {itemLabel}
                              </p>
                              <p className="text-[8.5px] text-slate-600">
                                PU: {unitP.toLocaleString()} {itemCurr} / {item.unit_measure || 'U'}
                                {item.is_deferred && (
                                  <span className="ml-1 font-bold text-black underline">
                                    [DIFFÉRÉ]
                                  </span>
                                )}
                              </p>
                            </div>
                            <span className="font-black text-black text-[10.5px] text-right shrink-0">
                              {lineTotal.toLocaleString()} {itemCurr}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 5. FINANCIAL TOTALS BLOCK (HEAVY BORDER BOX) */}
                <div className="my-2.5 border-2 border-black rounded-lg p-2 bg-slate-50 space-y-1">
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="font-bold uppercase text-slate-700">Nombre d'articles :</span>
                    <span className="font-black text-black font-mono">{totalQuantity} article(s)</span>
                  </div>
                  
                  <div className="flex justify-between items-center text-[10px]">
                    <span className="font-bold uppercase text-slate-700">Mode de paiement :</span>
                    <span className="font-black text-black">{paymentMethod} {bankName ? `(${bankName})` : ''}</span>
                  </div>

                  {referenceNumber && (
                    <div className="flex justify-between items-center text-[9px] text-slate-600">
                      <span>Réf. Paiement :</span>
                      <span className="font-mono font-bold text-black">{referenceNumber}</span>
                    </div>
                  )}

                  <div className="pt-1.5 mt-1 border-t-2 border-black flex justify-between items-center">
                    <span className="font-black text-xs uppercase tracking-wider text-black">
                      NET TOTAL PERÇU :
                    </span>
                    <span className="font-black text-sm sm:text-base font-mono text-black">
                      {totalAmount.toLocaleString()} {currency}
                    </span>
                  </div>

                  {amountReceived !== undefined && amountReceived > 0 && (
                    <div className="flex justify-between items-center text-[9px] pt-0.5 text-slate-700 border-t border-dotted border-slate-300">
                      <span>Montant Versé :</span>
                      <span className="font-bold text-black">{amountReceived.toLocaleString()} {currency}</span>
                    </div>
                  )}

                  {changeDue !== undefined && changeDue > 0 && (
                    <div className="flex justify-between items-center text-[9px] text-slate-700">
                      <span>Monnaie Rendue :</span>
                      <span className="font-black text-black">{changeDue.toLocaleString()} {currency}</span>
                    </div>
                  )}
                </div>

                {/* 6. SECURITY BARCODE */}
                <ThermalBarcodeSVG code={transactionRef} />

                {/* 7. SIGNATURE & TEAR LINE */}
                <div className="text-center space-y-2 pt-2 border-t border-dashed border-black">
                  <div className="w-3/4 mx-auto pt-4 border-b border-black"></div>
                  <p className="text-[8.5px] uppercase font-black text-black">
                    Signature Caissier : {cashierName || 'Boutique'}
                  </p>
                  
                  <p className="text-[8px] font-sans font-medium text-slate-700 leading-tight italic">
                    Merci pour votre confiance. Veuillez conserver ce reçu officiel pour toute réclamation ou retrait de fournitures.
                  </p>
                </div>

                {/* 8. PAPER CUTTER MARGIN (EPSON AUTO-CUTTER SAFETY ZONE) */}
                <div className="h-4 flex items-center justify-center text-[7px] text-slate-500 uppercase tracking-widest pt-1">
                  - - - - - - - - - - - - - - - - - - - - -
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MODERN CARD VIEW */}
          {activeTab === 'card' && (
            <div className="p-3 sm:p-4 space-y-3 bg-slate-50/80 overflow-y-auto flex-1">
              
              {/* ARTICLES LIST */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-[11px] font-black text-slate-500 uppercase tracking-wider px-1">
                  <span className="flex items-center gap-1.5">
                    <Layers size={13} className="text-indigo-500" />
                    Articles & Fournitures ({totalQuantity})
                  </span>
                  <span>Total Ligne</span>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-xs overflow-hidden">
                  {items.map((item, idx) => {
                    const itemLabel = item.label || item.description || 'Article';
                    const qty = item.quantity || 1;
                    const unitP = item.unit_price || 0;
                    const lineTotal = item.total_amount || (unitP * qty);
                    const itemCurr = item.currency || currency;

                    return (
                      <div key={idx} className="px-3 py-2.5 flex items-center justify-between gap-2.5 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50/80 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-mono text-[11px] font-black border border-slate-200/80 shrink-0 whitespace-nowrap tabular-nums">
                            {qty} {item.unit_measure || 'U'}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-black text-slate-900 leading-snug truncate">{itemLabel}</p>
                              {item.is_deferred && (
                                <span className="px-1.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded text-[9px] font-black tracking-tight inline-flex items-center gap-1 shrink-0">
                                  <Clock size={9} /> Différé
                                </span>
                              )}
                              {item.category && (
                                <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 text-[9px] font-bold rounded shrink-0">
                                  {item.category}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                              PU: {unitP.toLocaleString()} {itemCurr} / {item.unit_measure || 'Pièce'}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-black text-slate-900 text-xs sm:text-sm whitespace-nowrap tabular-nums">
                            {lineTotal.toLocaleString()} <span className="text-[10px] font-bold text-slate-500">{itemCurr}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* COMPACT CONTEXT DETAILS */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="bg-white border border-slate-200/80 rounded-xl px-3 py-2">
                  <span className="text-[9px] font-black uppercase text-slate-400 block">{terminology.class}</span>
                  <span className="font-bold text-slate-800 truncate block">{studentClass}</span>
                </div>
                <div className="bg-white border border-slate-200/80 rounded-xl px-3 py-2">
                  <span className="text-[9px] font-black uppercase text-slate-400 block">Mode de Règlement</span>
                  <span className="font-bold text-slate-800 truncate block">{paymentMethod}{bankName ? ` (${bankName})` : ''}</span>
                </div>
                {referenceNumber ? (
                  <div className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 col-span-2 sm:col-span-1">
                    <span className="text-[9px] font-black uppercase text-slate-400 block">Réf. Paiement</span>
                    <span className="font-mono font-bold text-slate-800 truncate block">{referenceNumber}</span>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 col-span-2 sm:col-span-1">
                    <span className="text-[9px] font-black uppercase text-slate-400 block">Caissier</span>
                    <span className="font-bold text-slate-800 truncate block">{cashierName || 'Boutique / Économat'}</span>
                  </div>
                )}
              </div>

              {/* FINANCIAL SUMMARY / TOTAL NET DISPLAY */}
              <div className="bg-slate-950 text-white px-4 py-3 rounded-2xl border border-slate-800 flex items-center justify-between gap-3 shadow-lg relative overflow-hidden">
                <div className="absolute right-0 top-0 w-28 h-28 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none"></div>
                <div className="relative z-10 min-w-0">
                  <span className="text-[10px] font-black uppercase text-emerald-400 tracking-wider flex items-center gap-1.5">
                    <Sparkles size={12} />
                    Net Total Perçu
                  </span>
                  <p className="text-[11px] text-slate-400 font-bold mt-0.5 truncate">
                    Statut : <span className="text-emerald-400">Acquitté</span>
                    {changeDue !== undefined && changeDue > 0 && ` • Monnaie : ${changeDue.toLocaleString()} ${currency}`}
                  </p>
                </div>
                <div className="text-right relative z-10 shrink-0">
                  <span className="text-xl sm:text-2xl font-black font-mono tracking-tight text-emerald-400 whitespace-nowrap tabular-nums">
                    {totalAmount.toLocaleString()} <span className="text-sm text-white">{currency}</span>
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: FORMAL INVOICE A4 VIEW */}
          {activeTab === 'invoice' && (
            <div className="p-2.5 sm:p-4 bg-slate-100/90 overflow-y-auto flex-1 flex justify-center print:p-0 print:bg-white print:overflow-visible print:block">
              <div
                id="a4-sale-invoice"
                className="bg-white p-4 sm:p-5 w-full max-w-2xl text-slate-900 font-sans text-xs shadow-lg border border-slate-200 rounded-2xl space-y-3 my-auto print:shadow-none print:border-0 print:rounded-none print:max-w-none print:w-full print:p-6"
              >
                {/* Institutional Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 border-b-2 border-slate-900 pb-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {schoolDetails?.logo_url ? (
                      <img
                        src={schoolDetails.logo_url}
                        alt="Logo"
                        className="h-10 w-10 sm:h-11 sm:w-11 object-contain shrink-0"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (!img.dataset.fallbackApplied) {
                            img.dataset.fallbackApplied = '1';
                            img.src = '/logo.webp';
                          }
                        }}
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm shrink-0">
                        {schoolDetails?.name?.charAt(0) || 'E'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-black text-sm uppercase tracking-tight text-slate-950 truncate">
                        {schoolDetails?.name || 'INSTITUTION SCOLAIRE'}
                      </h3>
                      {schoolDetails?.slogan && (
                        <p className="text-[10px] text-slate-500 italic truncate">{schoolDetails.slogan}</p>
                      )}
                      <p className="text-[10px] text-slate-500 truncate">
                        {[schoolDetails?.address, schoolDetails?.phone ? `Tél: ${schoolDetails.phone}` : null, schoolDetails?.email].filter(Boolean).join(' • ') || 'Facture Officielle Économat'}
                      </p>
                    </div>
                  </div>
                  <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-black text-[9.5px] rounded-md border border-emerald-200 uppercase">
                      Payé & Acquitté
                    </span>
                    <p className="text-xs font-mono font-black text-slate-900">Facture #{transactionRef}</p>
                    {academicYearLabel && (
                      <p className="text-[10px] text-slate-500 font-medium">{terminology.academicYear} : {academicYearLabel}</p>
                    )}
                  </div>
                </div>

                {/* Client / Sale Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-200 text-xs">
                  <div className="min-w-0">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Facturé à ({terminology.student} / Acheteur) :</span>
                    <strong className="text-slate-900 text-xs block mt-0.5 truncate">{studentName}</strong>
                    <span className="text-slate-600 block text-[11px] truncate">{terminology.class} : {studentClass}</span>
                    {student?.id && <span className="font-mono text-[10px] text-slate-400">Matricule : {student.id.substring(0, 8)}</span>}
                  </div>
                  <div className="sm:text-right min-w-0">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Détails Règlement :</span>
                    <strong className="text-slate-900 text-xs block mt-0.5 truncate">{paymentMethod} {bankName ? `(${bankName})` : ''}</strong>
                    <span className="text-slate-600 block text-[11px]">Date : {formattedDate} à {formattedTime}</span>
                    <span className="text-slate-500 text-[10px] block truncate">Caissier : {cashierName || 'Boutique / Économat'}</span>
                  </div>
                </div>

                {/* Items Table */}
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse min-w-[380px]">
                    <thead className="bg-slate-100 text-slate-700 font-black text-[10px] uppercase border-b border-slate-200">
                      <tr>
                        <th className="px-2.5 py-2">Désignation</th>
                        <th className="px-2.5 py-2 text-center whitespace-nowrap">Qté</th>
                        <th className="px-2.5 py-2 text-right whitespace-nowrap">P.U.</th>
                        <th className="px-2.5 py-2 text-right whitespace-nowrap">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.map((item, idx) => {
                        const itemLabel = item.label || item.description || 'Article';
                        const qty = item.quantity || 1;
                        const unitP = item.unit_price || 0;
                        const lineTotal = item.total_amount || (unitP * qty);
                        const itemCurr = item.currency || currency;
                        return (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="px-2.5 py-2 font-bold text-slate-900">
                              {itemLabel}
                              {item.is_deferred && (
                                <span className="ml-1.5 text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                  Différé
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-center font-mono text-slate-700 whitespace-nowrap tabular-nums">
                              {qty} {item.unit_measure || 'Pièce'}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono text-slate-700 whitespace-nowrap tabular-nums">
                              {unitP.toLocaleString()} {itemCurr}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap tabular-nums">
                              {lineTotal.toLocaleString()} {itemCurr}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Total Row */}
                <div className="flex justify-end">
                  <div className="w-full sm:w-auto sm:min-w-[260px] bg-slate-900 text-white px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-4">
                    <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">Total Net Perçu :</span>
                    <span className="text-base sm:text-lg font-black font-mono text-white whitespace-nowrap tabular-nums">
                      {totalAmount.toLocaleString()} {currency}
                    </span>
                  </div>
                </div>

                {/* Signatures */}
                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-200 text-center text-[10px]">
                  <div>
                    <p className="font-bold text-slate-600 uppercase mb-5">Le Caissier</p>
                    <p className="font-bold text-slate-900 truncate">{cashierName || terminology.accountant}</p>
                  </div>
                  <div>
                    <p className="font-bold text-slate-600 uppercase mb-5">{terminology.directionSignature}</p>
                    <p className="font-bold text-slate-400 italic">Cachet & Signature</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* COMPACT SINGLE-ROW ACTION BAR */}
          <div className="px-3 sm:px-4 py-2.5 bg-white border-t border-slate-200/90 flex items-center justify-between gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex h-9 px-3 items-center justify-center rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              Fermer
            </button>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
              {onNewSale && (
                <button
                  type="button"
                  onClick={onNewSale}
                  className="h-9 sm:h-10 px-3 sm:px-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 rounded-xl font-black text-xs shadow-sm shadow-emerald-500/20 transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                >
                  <Plus size={15} />
                  <span>Nouvelle Vente</span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePrint}
                className="h-9 sm:h-10 px-3.5 sm:px-5 flex-1 sm:flex-initial bg-slate-950 hover:bg-slate-800 text-white rounded-xl font-black text-xs shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Printer size={15} className="text-emerald-400 shrink-0" />
                <span>
                  {activeTab === 'invoice'
                    ? 'Imprimer Facture A4'
                    : `Imprimer Reçu (${posFormat})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* DEDICATED PRINT TEMPLATE FOR THERMAL POS PRINTERS (58MM & 80MM) */}
      <div 
        id="thermal-pos-receipt" 
        className="hidden print:flex bg-white text-black font-mono leading-tight flex-col border-none shadow-none"
        style={{
          width: posFormat === '58mm' ? '54mm' : '76mm',
          maxWidth: posFormat === '58mm' ? '54mm' : '76mm',
          padding: posFormat === '58mm' ? '1.5mm' : '2mm',
          margin: '0 auto',
          fontSize: posFormat === '58mm' ? '9px' : '11px',
          color: '#000000',
          backgroundColor: '#ffffff'
        }}
      >
        {/* 1. Header */}
        <div className="w-full text-center border-b-2 border-black pb-2 mb-2">
          {schoolDetails?.logo_url && (
            <img 
              src={schoolDetails.logo_url} 
              alt="Logo" 
              className="h-10 mx-auto mb-1 object-contain grayscale contrast-200" 
              referrerPolicy="no-referrer" 
            />
          )}
          <h1 className="text-[13px] font-black uppercase leading-tight mb-0.5">
            {schoolDetails?.name || 'INSTITUTION SCOLAIRE'}
          </h1>
          {schoolDetails?.slogan && (
            <p className="text-[8.5px] font-sans italic opacity-90 mb-0.5">« {schoolDetails.slogan} »</p>
          )}
          <div className="text-[8.5px] font-bold space-y-0 opacity-90 text-black">
            {schoolDetails?.address && <p>{schoolDetails.address}</p>}
            {schoolDetails?.phone && <p>Téls: {schoolDetails.phone}</p>}
          </div>
        </div>

        {/* 2. Document Title */}
        <div className="w-full text-center mb-2 py-1 bg-gray-100 rounded border border-black">
          <h2 className="text-[11.5px] font-black tracking-widest uppercase">REÇU DE VENTE</h2>
          <p className="text-[9px] font-bold opacity-90 mt-0.5">#{transactionRef}</p>
        </div>

        {/* 3. Metadata Grid */}
        <div className="w-full grid grid-cols-2 gap-2 text-[9px] mb-2 border-b border-black pb-1.5">
          <div className="space-y-0.5">
            <div>
              <p className="text-[7.5px] uppercase font-black text-gray-700">Date & Heure</p>
              <p className="font-bold leading-none">{formattedDate} {formattedTime}</p>
            </div>
            <div>
              <p className="text-[7.5px] uppercase font-black text-gray-700">Caissier</p>
              <p className="font-bold leading-none">{cashierName || 'Boutique'}</p>
            </div>
            {academicYearLabel && (
              <div>
                <p className="text-[7.5px] uppercase font-black text-gray-700">{terminology.academicYear}</p>
                <p className="font-bold leading-none">{academicYearLabel}</p>
              </div>
            )}
          </div>
          <div className="space-y-0.5 text-right border-l border-gray-300 pl-1.5">
            <div>
              <p className="text-[7.5px] uppercase font-black text-gray-700">Acheteur / {terminology.student}</p>
              <p className="font-black text-[9.5px] leading-tight">{studentName}</p>
              <p className="text-[8px] font-bold text-gray-700 italic">{studentClass}</p>
            </div>
            {student?.id && (
              <p className="text-[7.5px] font-mono text-gray-600">ID: {student.id.substring(0, 8)}</p>
            )}
          </div>
        </div>

        {/* 4. Articles Breakdown */}
        <div className="w-full mb-2 border-b border-dashed border-black pb-1.5">
          <div className="flex justify-between text-[8px] font-black uppercase text-gray-700 mb-1 border-b border-gray-300 pb-0.5">
            <span className="w-6">Qté</span>
            <span className="flex-1 px-1">Désignation</span>
            <span className="text-right">Total</span>
          </div>
          <div className="space-y-1">
            {items.map((item, idx) => {
              const itemLabel = item.label || item.description || 'Article';
              const qty = item.quantity || 1;
              const unitP = item.unit_price || 0;
              const lineTotal = item.total_amount || (unitP * qty);
              return (
                <div key={idx} className="flex flex-col border-b border-gray-100 pb-0.5 last:border-0">
                  <div className="flex justify-between items-start">
                    <span className="w-6 text-[9px] font-black">{qty}x</span>
                    <span className="flex-1 px-1 text-[9px] font-bold leading-tight truncate">{itemLabel}</span>
                    <span className="text-[9px] font-black shrink-0">{lineTotal.toLocaleString()} <span className="text-[7px]">{item.currency || currency}</span></span>
                  </div>
                  <div className="flex text-[7.5px] font-bold text-gray-600 ml-6 italic">
                    <span>PU: {unitP.toLocaleString()} {item.currency || currency} / {item.unit_measure || 'Pièce'}</span>
                    {item.is_deferred && <span className="ml-1 font-black underline">[DIFFÉRÉ]</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. Totals Box */}
        <div className="w-full border-2 border-black rounded-md p-1.5 mb-2 text-center bg-gray-50 text-black">
          <p className="text-[8px] font-black uppercase tracking-wider text-gray-700">
            Total Net Perçu ({paymentMethod})
          </p>
          <p className="text-[15px] font-black tracking-tight leading-none mt-1 font-mono text-black">
            {totalAmount.toLocaleString()} {currency}
          </p>
          {referenceNumber && (
            <p className="text-[7.5px] font-mono mt-0.5 text-gray-600">Réf: {referenceNumber}</p>
          )}
        </div>

        {/* 6. Barcode representation for Epson Print */}
        <div className="w-full flex justify-center my-1">
          <ThermalBarcodeSVG code={transactionRef} />
        </div>

        {/* 7. Signatures & Footer Note */}
        <div className="w-full text-center space-y-2 mt-1">
          <div className="w-3/4 mx-auto space-y-0.5 pt-1">
            <div className="h-6 border-b border-black"></div>
            <p className="text-[7.5px] font-black uppercase tracking-widest">Sign. Caissier: {cashierName || 'Boutique'}</p>
          </div>
          <p className="text-[7.5px] font-bold italic pt-1 border-t border-black text-center text-gray-800">
            Conservez ce reçu officiel précieusement pour toute réclamation ou retrait.
          </p>
        </div>

        {/* 8. Bottom Feed / Cut Spacing (20mm) */}
        <div className="w-full h-8 text-center text-[7px] text-gray-400 pt-2">
          - - - - - - - - - - - - - - - - - -
        </div>
      </div>

      {/* STYLES D'IMPRESSION DÉDIÉS (THERMIQUE 58MM/80MM OU FACTURE A4) */}
      <style>{`
        @media print {
          ${activeTab === 'invoice' ? `
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            body * {
              visibility: hidden !important;
            }
            #a4-sale-invoice, #a4-sale-invoice * {
              visibility: visible !important;
            }
            #a4-sale-invoice {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              max-width: none !important;
              margin: 0 !important;
              box-shadow: none !important;
              border: none !important;
              background: #ffffff !important;
              color: #000000 !important;
            }
          ` : `
            @page {
              size: ${posFormat === '58mm' ? '58mm auto' : '80mm auto'};
              margin: 0;
            }
            body * {
              visibility: hidden !important;
            }
            #thermal-pos-receipt, #thermal-pos-receipt * {
              visibility: visible !important;
            }
            #thermal-pos-receipt {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: ${posFormat === '58mm' ? '54mm' : '76mm'} !important;
              max-width: ${posFormat === '58mm' ? '54mm' : '76mm'} !important;
              margin: 0 auto !important;
              padding: ${posFormat === '58mm' ? '1.5mm' : '2mm'} !important;
              box-shadow: none !important;
              border: none !important;
              font-family: 'Courier New', Courier, monospace, sans-serif !important;
              color: #000000 !important;
              background-color: #ffffff !important;
              display: flex !important;
              flex-direction: column !important;
              page-break-after: always !important;
              break-after: page !important;
            }
          `}
        }
      `}</style>
    </>
  );
};
