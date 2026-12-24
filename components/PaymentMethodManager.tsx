import React, { useState, useEffect, useRef } from 'react';
import {
  Wallet,
  CreditCard,
  Plus,
  Save,
  Loader2,
  Check,
  Copy,
  Trash2,
  Edit2,
  Lock,
  DollarSign,
  Smartphone,
  Landmark,
  Receipt,
  Banknote,
  X,
  SlidersHorizontal,
  ChevronDown,
  Search,
  Eye,
  EyeOff,
  Sparkles,
  HelpCircle,
  Building,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import {
  PaymentMethodConfig,
  getSchoolPaymentMethods,
  DEFAULT_PAYMENT_METHODS,
  isPaymentMethodDisabledInLocalMode
} from '../lib/paymentMethods';
import { useSchool } from '../contexts/SchoolContext';
import { supabase, isLocalDeploymentMode } from '../supabase';

export interface PaymentMethodManagerProps {
  schoolData: any;
  setSchoolData: (data: any) => void;
  handleUpdateSchool?: () => void | Promise<void>;
  saving?: boolean;
  canManageAllCampuses: boolean;
  initialTab?: 'unified' | 'methods' | 'banks';
}

type TabType = 'unified' | 'methods' | 'banks';
type MethodFilter = 'all' | 'active' | 'inactive' | 'mobile' | 'bank' | 'custom';

export const PaymentMethodManager: React.FC<PaymentMethodManagerProps> = ({
  schoolData,
  setSchoolData,
  handleUpdateSchool,
  saving = false,
  canManageAllCampuses,
  initialTab = 'unified'
}) => {
  const { school, refreshSchool, terminology } = useSchool();
  const schoolId = schoolData?.id || school?.id;
  const isMultiCurrency = Boolean(
    schoolData?.global_settings?.multi_currency_enabled ?? school?.global_settings?.multi_currency_enabled
  );
  const primaryCurrency = (schoolData?.global_settings?.primary_currency || school?.global_settings?.primary_currency || 'HTG') as 'HTG' | 'USD';
  const secondaryCurrency = (schoolData?.global_settings?.secondary_currency || school?.global_settings?.secondary_currency || (primaryCurrency === 'HTG' ? 'USD' : 'HTG')) as 'HTG' | 'USD';
  const tenantCurrencies: ('HTG' | 'USD')[] = isMultiCurrency
    ? Array.from(new Set([primaryCurrency, secondaryCurrency]))
    : [primaryCurrency];
  const studentLower = terminology.student.toLowerCase();
  const studentsLower = terminology.students.toLowerCase();
  const getMethodDisplayName = (method: PaymentMethodConfig) => {
    if (method.id === 'WALLET') {
      return `Portefeuille / Avoir ${studentLower}`;
    }
    return method.name;
  };

  // Navigation & Tabs
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Dropdown states
  const [openMethodMenuId, setOpenMethodMenuId] = useState<string | null>(null);
  const [openBankMenuIdx, setOpenBankMenuIdx] = useState<number | null>(null);

  // New Bank Form State
  const [showAddBank, setShowAddBank] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [customBankName, setCustomBankName] = useState('');
  const [newBankAccount, setNewBankAccount] = useState('');
  const [newBankLabel, setNewBankLabel] = useState('');
  const [editingBankIdx, setEditingBankIdx] = useState<number | null>(null);
  const [editBankName, setEditBankName] = useState('');
  const [editBankAccount, setEditBankAccount] = useState('');
  const [editBankLabel, setEditBankLabel] = useState('');

  // Custom Method Modal State
  const [isAddingCustomMethod, setIsAddingCustomMethod] = useState(false);
  const [customMethodName, setCustomMethodName] = useState('');
  const [customMethodDescription, setCustomMethodDescription] = useState('');
  const [customMethodAccount, setCustomMethodAccount] = useState('');
  const [customMethodInstructions, setCustomMethodInstructions] = useState('');
  const [customMethodCurrencies, setCustomMethodCurrencies] = useState<('HTG' | 'USD')[]>(['HTG', 'USD']);
  const [customMethodRequiresRef, setCustomMethodRequiresRef] = useState(true);
  const [customMethodRequiresBank, setCustomMethodRequiresBank] = useState(false);
  const [customMethodIcon, setCustomMethodIcon] = useState<PaymentMethodConfig['icon_name']>('credit-card');

  // In-card configuration state
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);
  const [showInfoDetails, setShowInfoDetails] = useState(false);

  // Copy feedback
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-dropdown-box]')) {
        setOpenMethodMenuId(null);
        setOpenBankMenuIdx(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(text);
    toast.success(`${label} copié !`);
    setTimeout(() => setCopiedText(null), 2000);
  };

  const isLocalMode = isLocalDeploymentMode();
  const methods = getSchoolPaymentMethods(schoolData);
  const banks: string[] = schoolData?.global_settings?.banks || [];

  const activeMethodsCount = methods.filter(
    m => m.enabled && !(isLocalMode && isPaymentMethodDisabledInLocalMode(m))
  ).length;
  const customMethodsCount = methods.filter(m => m.is_custom).length;

  // Persistance immédiate en base de données pour synchroniser le guichet en temps réel
  const persistPaymentMethods = async (updatedMethods: PaymentMethodConfig[]) => {
    if (!schoolId) return;
    try {
      const { data: currentSchool, error: fetchError } = await supabase
        .from('schools')
        .select('global_settings')
        .eq('id', schoolId)
        .single();

      if (fetchError) throw fetchError;

      let currentSettings: any = {};
      if (typeof currentSchool?.global_settings === 'string') {
        try { currentSettings = JSON.parse(currentSchool.global_settings); } catch { currentSettings = {}; }
      } else {
        currentSettings = currentSchool?.global_settings || {};
      }

      const nextSettings = {
        ...currentSettings,
        payment_methods: updatedMethods
      };

      const { error: updateError } = await supabase
        .from('schools')
        .update({ global_settings: nextSettings })
        .eq('id', schoolId);

      if (updateError) throw updateError;

      if (refreshSchool) {
        await refreshSchool();
      }
    } catch (err) {
      console.error('Erreur sauvegarde directe modes de paiement:', err);
      throw err;
    }
  };

  // Toggle method active status
  const toggleMethodActive = async (methodId: string) => {
    if (!canManageAllCampuses) {
      toast.error('Modification réservée au Siège Social');
      return;
    }
    const target = methods.find(m => m.id === methodId);
    if (!target) return;
    if (isLocalMode && isPaymentMethodDisabledInLocalMode(target)) {
      toast.info(`${target.name} nécessite Internet (mode Cloud) et reste désactivé en Mode Local / LAN.`);
      return;
    }

    const updated = methods.map(m => {
      if (m.id === methodId) {
        return { ...m, enabled: !m.enabled };
      }
      return m;
    });

    const activeCount = updated.filter(m => m.enabled).length;
    if (activeCount === 0) {
      toast.error('Au moins un mode de règlement doit rester actif.');
      return;
    }

    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      payment_methods: updated
    };
    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    setOpenMethodMenuId(null);

    const willBeEnabled = !target.enabled;
    const toastId = toast.loading(`${target.name} : mise à jour...`);
    try {
      await persistPaymentMethods(updated);
      toast.success(
        `${target.name} ${willBeEnabled ? 'activé et disponible au Guichet d\'Encaissement !' : 'désactivé du Guichet d\'Encaissement.'}`,
        { id: toastId }
      );
    } catch (e) {
      toast.error(`Erreur lors de la mise à jour de ${target.name}`, { id: toastId });
    }
  };

  // Toggle currency support
  const toggleMethodCurrency = (methodId: string, curr: 'HTG' | 'USD') => {
    if (!canManageAllCampuses) return;
    const target = methods.find(m => m.id === methodId);
    if (!target) return;

    const currs = target.supported_currencies || ['HTG'];
    let nextCurrs: ('HTG' | 'USD')[];

    if (currs.includes(curr)) {
      if (currs.length === 1) {
        toast.error('Au moins une devise doit être acceptée');
        return;
      }
      nextCurrs = currs.filter(c => c !== curr);
    } else {
      nextCurrs = [...currs, curr];
    }

    const updated = methods.map(m => {
      if (m.id === methodId) {
        return { ...m, supported_currencies: nextCurrs };
      }
      return m;
    });

    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      payment_methods: updated
    };
    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    toast.success(`Devise ${curr} mise à jour`);
  };

  // Remove custom method
  const removeCustomMethod = (methodId: string) => {
    if (!canManageAllCampuses) return;
    const updated = methods.filter(m => m.id !== methodId);
    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      payment_methods: updated
    };
    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    toast.success('Méthode personnalisée supprimée.');
    setOpenMethodMenuId(null);
  };

  // Submit custom method
  const handleSaveCustomMethod = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAllCampuses) return;

    const nameTrimmed = customMethodName.trim();
    if (!nameTrimmed) {
      toast.error('Le nom du mode est obligatoire');
      return;
    }

    if (customMethodCurrencies.length === 0) {
      toast.error('Sélectionnez au moins une devise (HTG ou USD)');
      return;
    }

    const newId = `CUSTOM_${Date.now().toString(36).toUpperCase()}`;
    const newConfig: PaymentMethodConfig = {
      id: newId,
      code: nameTrimmed.toUpperCase().replace(/\s+/g, '_').substring(0, 16),
      name: nameTrimmed,
      description: customMethodDescription.trim() || 'Mode personnalisé d’encaissement',
      account_info: customMethodAccount.trim(),
      instructions: customMethodInstructions.trim(),
      enabled: true,
      requires_reference: customMethodRequiresRef,
      requires_bank: customMethodRequiresBank,
      requires_deposit_date: false,
      supported_currencies: customMethodCurrencies,
      icon_name: customMethodIcon,
      is_custom: true
    };

    const updated = [...methods, newConfig];
    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      payment_methods: updated
    };

    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    setIsAddingCustomMethod(false);
    setCustomMethodName('');
    setCustomMethodDescription('');
    setCustomMethodAccount('');
    setCustomMethodInstructions('');
    toast.success(`Mode "${nameTrimmed}" créé avec succès !`);
  };

  // Add Bank
  const handleAddBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAllCampuses) return;

    const resolvedName = newBankName === 'AUTRE' ? customBankName.trim() : newBankName.trim();
    if (!resolvedName) {
      toast.error('Veuillez sélectionner ou saisir le nom de la banque');
      return;
    }

    let combined = resolvedName;
    if (newBankAccount.trim()) {
      combined += ` - ${newBankAccount.trim()}`;
    }
    if (newBankLabel.trim()) {
      combined += ` (${newBankLabel.trim()})`;
    }

    if (banks.includes(combined)) {
      toast.error('Ce compte existe déjà');
      return;
    }

    const updatedBanks = [...banks, combined];
    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      banks: updatedBanks
    };

    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    setNewBankName('');
    setCustomBankName('');
    setNewBankAccount('');
    setNewBankLabel('');
    setShowAddBank(false);
    toast.success(`Compte "${resolvedName}" ajouté.`);
  };

  // Remove Bank
  const handleRemoveBank = (bankStr: string) => {
    if (!canManageAllCampuses) return;
    const updatedBanks = banks.filter(b => b !== bankStr);
    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      banks: updatedBanks
    };
    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    toast.success('Compte bancaire supprimé.');
    setOpenBankMenuIdx(null);
  };

  // Save edit bank
  const handleSaveEditBank = (idx: number) => {
    if (!canManageAllCampuses) return;
    const resolvedName = editBankName.trim();
    if (!resolvedName) {
      toast.error('Le nom de la banque est obligatoire');
      return;
    }

    let combined = resolvedName;
    if (editBankAccount.trim()) {
      combined += ` - ${editBankAccount.trim()}`;
    }
    if (editBankLabel.trim()) {
      combined += ` (${editBankLabel.trim()})`;
    }

    const updatedBanks = [...banks];
    updatedBanks[idx] = combined;

    const updatedSettings = {
      ...(schoolData.global_settings || {}),
      banks: updatedBanks
    };

    setSchoolData({ ...schoolData, global_settings: updatedSettings });
    setEditingBankIdx(null);
    toast.success('Compte bancaire mis à jour.');
  };

  // Parse Bank String
  const parseBank = (bankStr: string) => {
    const parts = bankStr.split(' - ');
    const name = parts[0] || bankStr;
    let account = parts[1] || '';
    let label = '';
    if (account.includes('(')) {
      const lblIndex = account.indexOf('(');
      label = account.substring(lblIndex + 1, account.length - 1);
      account = account.substring(0, lblIndex).trim();
    }
    return { name, account, label, full: bankStr };
  };

  // Filter methods
  const filteredMethods = methods.filter(m => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = m.name.toLowerCase().includes(q);
      const matchDesc = (m.description || '').toLowerCase().includes(q);
      const matchAcc = (m.account_info || '').toLowerCase().includes(q);
      if (!matchName && !matchDesc && !matchAcc) return false;
    }

    const effEnabled = m.enabled && !(isLocalMode && isPaymentMethodDisabledInLocalMode(m));
    if (methodFilter === 'active') return effEnabled;
    if (methodFilter === 'inactive') return !effEnabled;
    if (methodFilter === 'mobile') return m.icon_name === 'smartphone' || m.id.includes('CASH') || m.name.toLowerCase().includes('cash');
    if (methodFilter === 'bank') return m.requires_bank || m.icon_name === 'landmark';
    if (methodFilter === 'custom') return m.is_custom;
    return true;
  });

  const renderMethodIcon = (iconName: PaymentMethodConfig['icon_name'], enabled: boolean) => {
    const props = { size: 16 };
    let iconElement = <Banknote {...props} />;
    if (iconName === 'smartphone') iconElement = <Smartphone {...props} />;
    else if (iconName === 'landmark') iconElement = <Landmark {...props} />;
    else if (iconName === 'receipt') iconElement = <Receipt {...props} />;
    else if (iconName === 'credit-card') iconElement = <CreditCard {...props} />;
    else if (iconName === 'wallet') iconElement = <Wallet {...props} />;
    else if (iconName === 'dollar-sign') iconElement = <DollarSign {...props} />;

    return (
      <div
        className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 transition-all ${
          enabled
            ? 'bg-slate-900 text-emerald-400 shadow-2xs'
            : 'bg-slate-100 text-slate-400'
        }`}
      >
        {iconElement}
      </div>
    );
  };

  return (
    <div className="space-y-2.5 sm:space-y-3 animate-in fade-in duration-300">
      {/* Sub-campus restricted notice */}
      {!canManageAllCampuses && (
        <div className="bg-amber-50/90 border border-amber-200/80 px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2 min-w-0">
            <Lock size={14} className="text-amber-700 shrink-0" />
            <p className="font-medium text-[11px] leading-tight truncate sm:whitespace-normal">
              Modes et comptes bancaires gérés par le Siège Social.
            </p>
          </div>
          <span className="px-1.5 py-0.5 bg-amber-100 text-amber-900 font-mono text-[9.5px] font-bold rounded uppercase shrink-0">
            Annexe
          </span>
        </div>
      )}

      {/* COMPACT UNIFIED HEADER & TABS BAR */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 overflow-hidden">
        {/* Top Header Row */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-100 flex items-center justify-between gap-2.5 bg-slate-50/50 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 sm:p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100 shrink-0">
              <Wallet size={16} />
            </div>
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h3 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                Modes de Règlement &amp; Banques
              </h3>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-mono shrink-0">
                {activeMethodsCount} / {methods.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canManageAllCampuses && (
              <button
                type="button"
                onClick={() => {
                  setIsAddingCustomMethod(true);
                  setCustomMethodName('');
                  setCustomMethodDescription('');
                  setCustomMethodAccount('');
                  setCustomMethodInstructions('');
                  setCustomMethodCurrencies([...tenantCurrencies]);
                  setCustomMethodRequiresRef(true);
                  setCustomMethodRequiresBank(false);
                }}
                className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                title="Créer un mode de paiement personnalisé"
              >
                <Plus size={13} className="text-emerald-600" />
                <span>Nouveau</span>
              </button>
            )}

            {handleUpdateSchool && (
              <button
                type="button"
                onClick={handleUpdateSchool}
                disabled={saving || !canManageAllCampuses}
                className="px-3.5 sm:px-4 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {saving ? (
                  <Loader2 size={13} className="animate-spin text-emerald-400" />
                ) : (
                  <Save size={13} className="text-emerald-400" />
                )}
                <span>Enregistrer</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-3 sm:px-4 py-1.5 sm:py-2 bg-white flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('unified')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                activeTab === 'unified'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal size={12} />
              <span>Tout</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('methods')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                activeTab === 'methods'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Wallet size={12} />
              <span>Modes</span>
              <span className={`px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'methods' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                {activeMethodsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('banks')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                activeTab === 'banks'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <CreditCard size={12} />
              <span>Banques</span>
              <span className={`px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'banks' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                {banks.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold border ${
              isMultiCurrency
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200/70'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
            }`}>
              {isMultiCurrency ? `${primaryCurrency} ↔ ${secondaryCurrency}` : primaryCurrency}
            </span>
            {customMethodsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-200/70">
                +{customMethodsCount} perso
              </span>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 1: MODES DE RÈGLEMENT */}
      {(activeTab === 'unified' || activeTab === 'methods') && (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="px-3 sm:px-4 py-2 flex items-center justify-between border-b border-slate-100 bg-slate-50/50 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wallet size={13} className="text-emerald-600 shrink-0" />
              <h4 className="text-xs font-bold text-slate-800 tracking-tight truncate">
                Modes d'encaissement au guichet
              </h4>
              <button
                type="button"
                onClick={() => setShowInfoDetails(prev => !prev)}
                className={`p-0.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                  showInfoDetails
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                }`}
                title="Règle guichet & paiements en ligne"
                aria-label="Afficher la règle guichet"
              >
                <HelpCircle size={13} />
              </button>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 space-y-2">
            {showInfoDetails && (
              <div className="px-2.5 py-2 bg-blue-50/70 border border-blue-200/60 rounded-lg text-[11px] text-slate-700 space-y-0.5 animate-in fade-in duration-150">
                <p><strong className="text-blue-950">Guichet :</strong> ces modes s'appliquent à la caisse physique de cet établissement.</p>
                <p><strong className="text-blue-950">En ligne ({studentsLower}) :</strong> les recharges autonomes passent par le <em>Coffre-fort Paiement</em>.</p>
              </div>
            )}

            {/* Banner Mode Local / LAN : modes en ligne automatiquement suspendus */}
            {isLocalMode && (
              <div className="px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg flex items-center justify-between gap-2 text-xs text-slate-100 shadow-2xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock size={13} className="text-emerald-400 shrink-0" />
                  <p className="text-[11px] text-slate-200 leading-snug">
                    <strong className="font-bold text-white">Mode Serveur Local / LAN actif :</strong> Les paiements en ligne (<span className="text-amber-300 font-semibold">MonCash, Natcash, Portefeuille en ligne</span>) sont automatiquement désactivés au guichet. Seuls les règlements locaux (Cash, Dépôt Bancaire, Chèque, TPE) sont proposés.
                  </p>
                </div>
                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9.5px] font-black rounded uppercase shrink-0">
                  Local / LAN
                </span>
              </div>
            )}

            {/* Banner if API gateways are disabled by Super Admin */}
            {!isLocalMode && !schoolData?.has_api_gateways && (
              <div className="px-3 py-1.5 bg-amber-50/90 border border-amber-200/90 rounded-lg flex items-center justify-between gap-2 text-xs text-amber-900 shadow-2xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Smartphone size={13} className="text-amber-600 shrink-0" />
                  <p className="text-[11px] text-amber-900 truncate">
                    <strong className="font-bold">Passerelles API Inactives (Super Admin) :</strong> Les règlements saisis fonctionneront en référence manuelle uniquement.
                  </p>
                </div>
                <span className="px-1.5 py-0.2 bg-amber-200/80 text-amber-900 text-[9px] font-black rounded uppercase shrink-0">
                  Manuel
                </span>
              </div>
            )}

            {/* Search and Filters */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Rechercher (MonCash, Espèces, Virement...)"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                {(['all', 'active', 'inactive', 'mobile', 'bank', 'custom'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setMethodFilter(f)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                      methodFilter === f
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {f === 'all' && 'Tous'}
                    {f === 'active' && 'Actifs'}
                    {f === 'inactive' && 'Inactifs'}
                    {f === 'mobile' && 'Mobiles'}
                    {f === 'bank' && 'Banques'}
                    {f === 'custom' && 'Sur-mesure'}
                  </button>
                ))}
              </div>
            </div>

            {/* Grid of Methods — compact responsive grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
              {filteredMethods.map((method: PaymentMethodConfig) => {
                const isMenuOpen = openMethodMenuId === method.id;
                const isEditing = editingMethodId === method.id;
                const isConfiguredMoncash = method.id === 'MONCASH';
                const isBlockedInLocal = isLocalMode && isPaymentMethodDisabledInLocalMode(method);
                const effectivelyEnabled = method.enabled && !isBlockedInLocal;
                const displayName = getMethodDisplayName(method);
                const visibleCurrencies = (method.supported_currencies || [primaryCurrency]).filter(c =>
                  tenantCurrencies.includes(c as 'HTG' | 'USD')
                );
                const methodCurrencies = visibleCurrencies.length > 0 ? visibleCurrencies : [primaryCurrency];

                return (
                  <div
                    key={method.id}
                    className={`bg-white rounded-xl border transition-all ${
                      isMenuOpen
                        ? 'z-40 relative shadow-md ring-1 ring-slate-300'
                        : 'z-10 relative'
                    } ${
                      effectivelyEnabled
                        ? 'border-slate-200/90 hover:border-slate-300'
                        : 'border-slate-200 bg-slate-50/40 opacity-75'
                    }`}
                  >
                    <div className="p-2.5 space-y-1.5">
                      {/* Top: Icon + Title + Toggle + Options */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {renderMethodIcon(method.icon_name, effectivelyEnabled)}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 min-w-0">
                              <h5 className="text-xs font-bold text-slate-900 tracking-tight leading-tight truncate" title={displayName}>
                                {displayName}
                              </h5>
                              {method.is_custom && (
                                <span className="px-1 py-0.5 bg-blue-50 text-blue-700 font-mono text-[8.5px] font-bold rounded border border-blue-200/80 uppercase leading-none shrink-0">
                                  Perso
                                </span>
                              )}
                              {isBlockedInLocal && (
                                <span className="px-1 py-0.5 bg-slate-100 text-slate-600 font-mono text-[8.5px] font-bold rounded border border-slate-200 uppercase leading-none shrink-0">
                                  Cloud
                                </span>
                              )}
                              {!isBlockedInLocal && (method.id === 'MONCASH' || method.id === 'NATCASH') && (
                                <span className={`px-1 py-0.5 font-mono text-[8.5px] font-bold rounded border uppercase leading-none shrink-0 ${
                                  schoolData?.has_api_gateways
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}>
                                  {schoolData?.has_api_gateways ? 'API' : 'Manuel'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Quick Toggle & Options Menu */}
                        <div className="flex items-center gap-1 shrink-0" data-dropdown-box>
                          {canManageAllCampuses && (
                            <button
                              type="button"
                              onClick={() => toggleMethodActive(method.id)}
                              disabled={isBlockedInLocal}
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 transition-all border leading-none ${
                                isBlockedInLocal
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                  : effectivelyEnabled
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer'
                                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 cursor-pointer'
                              }`}
                              title={
                                isBlockedInLocal
                                  ? "Indisponible en Mode Local / LAN"
                                  : effectivelyEnabled
                                  ? "Actif (cliquer pour désactiver)"
                                  : "Inactif (cliquer pour activer)"
                              }
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${isBlockedInLocal ? 'bg-slate-300' : effectivelyEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                              <span>{isBlockedInLocal ? 'Hors local' : effectivelyEnabled ? 'Actif' : 'Inactif'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setOpenMethodMenuId(isMenuOpen ? null : method.id)}
                            className={`p-1 rounded-lg border text-xs font-semibold flex items-center gap-0.5 transition-all cursor-pointer ${
                              isMenuOpen
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                            title="Options"
                            aria-label={`Options pour ${displayName}`}
                          >
                            <ChevronDown size={12} className={`transition-transform duration-200 ${isMenuOpen ? 'rotate-180' : ''}`} />
                          </button>

                          <AnimatePresence>
                            {isMenuOpen && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.95, y: 4 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: 4 }}
                                transition={{ duration: 0.12 }}
                                className="absolute right-0 top-full mt-1.5 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-xs font-medium space-y-0.5"
                              >
                                <div className="px-3 py-1 border-b border-slate-100 text-[10px] font-mono font-bold text-slate-400 uppercase truncate">
                                  {displayName}
                                </div>

                                {canManageAllCampuses && (
                                  <button
                                    type="button"
                                    onClick={() => toggleMethodActive(method.id)}
                                    className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center justify-between text-slate-800 font-semibold cursor-pointer"
                                  >
                                    <span className="flex items-center gap-2">
                                      {method.enabled ? <EyeOff size={13} className="text-rose-500" /> : <Eye size={13} className="text-emerald-600" />}
                                      <span>{method.enabled ? 'Désactiver' : 'Activer'}</span>
                                    </span>
                                    <span className={`w-2 h-2 rounded-full ${method.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMethodId(isEditing ? null : method.id);
                                    setOpenMethodMenuId(null);
                                  }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-800 font-semibold cursor-pointer"
                                >
                                  <Edit2 size={13} className="text-blue-600" />
                                  <span>{isEditing ? 'Fermer détails' : 'Modifier infos & consignes'}</span>
                                </button>

                                {method.account_info && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      copyToClipboard(method.account_info || '', 'ID / Compte');
                                      setOpenMethodMenuId(null);
                                    }}
                                    className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-700 cursor-pointer"
                                  >
                                    <Copy size={13} className="text-slate-500" />
                                    <span>Copier N° Compte / ID</span>
                                  </button>
                                )}

                                {canManageAllCampuses && isMultiCurrency && (
                                  <div className="px-3 py-1.5 border-t border-slate-100">
                                    <p className="text-[10px] font-bold text-slate-500 uppercase font-mono mb-1">Devises :</p>
                                    <div className="flex gap-1">
                                      {tenantCurrencies.map(curr => {
                                        const isSupported = (method.supported_currencies || []).includes(curr);
                                        return (
                                          <button
                                            key={curr}
                                            type="button"
                                            onClick={() => toggleMethodCurrency(method.id, curr)}
                                            disabled={isConfiguredMoncash && curr === 'USD'}
                                            className={`flex-1 py-0.5 rounded text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                              isSupported
                                                ? 'bg-slate-900 text-white border-slate-900'
                                                : 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                                            }`}
                                          >
                                            {curr} {isSupported ? '✓' : ''}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {method.is_custom && canManageAllCampuses && (
                                  <div className="pt-1 border-t border-slate-100">
                                    <button
                                      type="button"
                                      onClick={() => removeCustomMethod(method.id)}
                                      className="w-full px-3 py-1.5 text-left hover:bg-rose-50 text-rose-600 font-bold flex items-center gap-2 cursor-pointer"
                                    >
                                      <Trash2 size={13} />
                                      <span>Supprimer</span>
                                    </button>
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* Compact Attributes Row (no duplicate status badge) */}
                      <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-100">
                        {methodCurrencies.map(curr => (
                          <span key={curr} className="px-1.5 py-0.5 bg-slate-100 text-slate-700 font-mono text-[9.5px] font-bold rounded leading-none">
                            {curr}
                          </span>
                        ))}

                        {method.requires_reference && (
                          <span className="px-1.5 py-0.5 bg-indigo-50 text-indigo-700 font-mono text-[9px] font-bold rounded border border-indigo-100/80 uppercase leading-none">
                            Réf
                          </span>
                        )}
                        {method.requires_bank && (
                          <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 font-mono text-[9px] font-bold rounded border border-amber-100/80 uppercase leading-none">
                            Banque
                          </span>
                        )}
                        {!canManageAllCampuses && (
                          <span className={`ml-auto px-1.5 py-0.5 rounded font-mono text-[9px] font-bold uppercase leading-none ${
                            effectivelyEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {effectivelyEnabled ? 'Actif' : 'Inactif'}
                          </span>
                        )}
                      </div>

                      {/* In-Card Config Form */}
                      {isEditing ? (
                        <div className="space-y-2 p-2 bg-slate-50/90 rounded-lg border border-slate-200 animate-in fade-in">
                          {method.description && (
                            <p className="text-[11px] text-slate-500 leading-snug">{method.description}</p>
                          )}
                          <div className="space-y-0.5">
                            <label className="text-[10px] font-bold uppercase text-slate-600 font-mono">
                              Compte / ID Marchand
                            </label>
                            <input
                              type="text"
                              value={method.account_info || ''}
                              onChange={e => {
                                const updated = methods.map(m => {
                                  if (m.id === method.id) return { ...m, account_info: e.target.value };
                                  return m;
                                });
                                setSchoolData({
                                  ...schoolData,
                                  global_settings: { ...(schoolData.global_settings || {}), payment_methods: updated }
                                });
                              }}
                              placeholder="Ex: +509 3844-0000"
                              className="w-full px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800"
                            />
                          </div>

                          <div className="space-y-0.5">
                            <label className="text-[10px] font-bold uppercase text-slate-600 font-mono">
                              Consignes caissiers
                            </label>
                            <textarea
                              rows={2}
                              value={method.instructions || ''}
                              onChange={e => {
                                const updated = methods.map(m => {
                                  if (m.id === method.id) return { ...m, instructions: e.target.value };
                                  return m;
                                });
                                setSchoolData({
                                  ...schoolData,
                                  global_settings: { ...(schoolData.global_settings || {}), payment_methods: updated }
                                });
                              }}
                              placeholder="Ex: Vérifier le SMS officiel..."
                              className="w-full px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 resize-none"
                            />
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingMethodId(null)}
                              className="px-2.5 py-0.5 bg-slate-900 text-white rounded-md text-[11px] font-bold hover:bg-black transition-colors cursor-pointer"
                            >
                              Terminer
                            </button>
                          </div>
                        </div>
                      ) : (
                        method.account_info && (
                          <div className="pt-0.5">
                            <div className="flex items-center justify-between gap-1.5 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/70 text-xs">
                              <div className="min-w-0 truncate">
                                <span className="text-[9px] uppercase font-bold text-slate-500 font-mono mr-1">ID:</span>
                                <span className="font-mono font-bold text-slate-900 text-[11px]">{method.account_info}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(method.account_info || '', 'ID Marchand')}
                                className="p-0.5 text-slate-400 hover:text-slate-800 transition-colors cursor-pointer"
                              >
                                {copiedText === method.account_info ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                              </button>
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: COMPTES BANCAIRES */}
      {(activeTab === 'unified' || activeTab === 'banks') && (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
          <div className="px-3 sm:px-4 py-2 flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50">
            <div className="flex items-center gap-2 min-w-0">
              <CreditCard size={14} className="text-blue-600 shrink-0" />
              <h4 className="text-xs font-bold text-slate-900 tracking-tight truncate">
                Comptes bancaires
              </h4>
            </div>

            {canManageAllCampuses && !showAddBank && (
              <button
                type="button"
                onClick={() => setShowAddBank(true)}
                className="px-2.5 py-1 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus size={12} />
                <span>Ajouter</span>
              </button>
            )}
          </div>

          <div className="p-2.5 sm:p-3 space-y-2.5">
            {/* INLINE BANK ADDITION FORM */}
            {canManageAllCampuses && showAddBank && (
              <div className="bg-slate-50/90 p-3 rounded-lg border border-slate-200/80 space-y-2.5 animate-in slide-in-from-top-2">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-bold text-slate-900 font-mono uppercase tracking-wider flex items-center gap-1.5">
                    <Plus size={13} className="text-emerald-600" /> Ajouter un Compte Bancaire
                  </h5>
                  <button
                    type="button"
                    onClick={() => setShowAddBank(false)}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <form onSubmit={handleAddBank} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">Institution Bancaire *</label>
                      <select
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-semibold border border-slate-200 rounded-lg text-xs outline-none focus:border-slate-800 shadow-2xs cursor-pointer"
                        value={newBankName}
                        onChange={e => {
                          setNewBankName(e.target.value);
                          if (e.target.value !== 'AUTRE') setCustomBankName('');
                        }}
                      >
                        <option value="" disabled>Sélectionner une banque...</option>
                        <option value="UNIBANK">UNIBANK</option>
                        <option value="Sogebank">Sogebank</option>
                        <option value="BNC">BNC (Banque Nationale de Crédit)</option>
                        <option value="BUH">BUH (Banque de l'Union Haïtienne)</option>
                        <option value="Capital Bank">Capital Bank</option>
                        <option value="Banque Populaire Haïtienne">Banque Populaire Haïtienne (BPH)</option>
                        <option value="Citibank">Citibank</option>
                        <option value="AUTRE">Autre banque...</option>
                      </select>
                    </div>

                    {newBankName === 'AUTRE' && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700">Nom de la banque *</label>
                        <input
                          type="text"
                          className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-semibold border border-slate-200 rounded-lg text-xs placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                          placeholder="Nom de la banque"
                          value={customBankName}
                          onChange={e => setCustomBankName(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">Numéro de compte</label>
                      <input
                        type="text"
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-mono font-bold border border-slate-200 rounded-lg text-xs placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                        placeholder="Ex: 102-394-1928"
                        value={newBankAccount}
                        onChange={e => setNewBankAccount(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700">Libellé / Devise</label>
                      <input
                        type="text"
                        className="w-full px-2.5 py-1.5 bg-white text-slate-900 font-semibold border border-slate-200 rounded-lg text-xs placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                        placeholder="Ex: Courant HTG, Épargne USD..."
                        value={newBankLabel}
                        onChange={e => setNewBankLabel(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAddBank(false)}
                      className="px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={!newBankName || (newBankName === 'AUTRE' && !customBankName.trim())}
                      className="px-3 py-1 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                    >
                      <Plus size={13} />
                      <span>Ajouter le compte</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* LIST OF BANK ACCOUNTS */}
            {banks.length === 0 ? (
              <div className="p-4 text-center bg-slate-50/80 rounded-xl border border-dashed border-slate-200">
                <Landmark size={20} className="mx-auto text-slate-400 mb-1" />
                <p className="text-xs font-bold text-slate-600">Aucun compte bancaire configuré</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {banks.map((bankStr, idx) => {
                  const { name, account, label } = parseBank(bankStr);
                  const isMenuOpen = openBankMenuIdx === idx;
                  const isEditing = editingBankIdx === idx;

                  return (
                    <div
                      key={idx}
                      className="bg-white rounded-xl border border-slate-200/80 p-2.5 space-y-1.5 transition-all relative"
                    >
                      {isEditing ? (
                        <div className="space-y-2 animate-in fade-in">
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold uppercase text-slate-700 font-mono">Banque</label>
                            <input
                              type="text"
                              value={editBankName}
                              onChange={e => setEditBankName(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none focus:border-slate-800"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold uppercase text-slate-700 font-mono">N° Compte</label>
                              <input
                                type="text"
                                value={editBankAccount}
                                onChange={e => setEditBankAccount(e.target.value)}
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:border-slate-800"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold uppercase text-slate-700 font-mono">Libellé / Devise</label>
                              <input
                                type="text"
                                value={editBankLabel}
                                onChange={e => setEditBankLabel(e.target.value)}
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none focus:border-slate-800"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingBankIdx(null)}
                              className="px-2.5 py-1 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditBank(idx)}
                              className="px-3 py-1 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-black cursor-pointer shadow-2xs"
                            >
                              Enregistrer
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 border border-blue-100">
                                <Landmark size={14} />
                              </div>
                              <div className="min-w-0">
                                <h6 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{name}</h6>
                                {label && (
                                  <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-100">
                                    {label}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* DROPDOWN ACTIONS FOR BANK ACCOUNT */}
                            <div className="relative shrink-0" data-dropdown-box>
                              <button
                                type="button"
                                onClick={() => setOpenBankMenuIdx(isMenuOpen ? null : idx)}
                                className={`px-2 py-1 rounded-lg border text-xs font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                                  isMenuOpen
                                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                    : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                                }`}
                              >
                                <span>Actions</span>
                                <ChevronDown size={12} className={`transition-transform duration-200 ${isMenuOpen ? 'rotate-180' : ''}`} />
                              </button>

                              <AnimatePresence>
                                {isMenuOpen && (
                                  <motion.div
                                    initial={{ opacity: 0, scale: 0.95, y: 4 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95, y: 4 }}
                                    transition={{ duration: 0.12 }}
                                    className="absolute right-0 top-full mt-1 w-48 bg-white rounded-xl shadow-lg border border-slate-200 py-1 z-40 text-xs font-medium space-y-0.5"
                                  >
                                    {account && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          copyToClipboard(account, 'Numéro de compte');
                                          setOpenBankMenuIdx(null);
                                        }}
                                        className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-800 font-semibold cursor-pointer"
                                      >
                                        <Copy size={13} className="text-slate-500" />
                                        <span>Copier N° Compte</span>
                                      </button>
                                    )}

                                    {canManageAllCampuses && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingBankIdx(idx);
                                          setEditBankName(name);
                                          setEditBankAccount(account);
                                          setEditBankLabel(label);
                                          setOpenBankMenuIdx(null);
                                        }}
                                        className="w-full px-3 py-1.5 text-left hover:bg-slate-50 flex items-center gap-2 text-slate-800 font-semibold cursor-pointer"
                                      >
                                        <Edit2 size={13} className="text-blue-600" />
                                        <span>Modifier détails</span>
                                      </button>
                                    )}

                                    {canManageAllCampuses && (
                                      <div className="pt-1 border-t border-slate-100">
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveBank(bankStr)}
                                          className="w-full px-3 py-1.5 text-left hover:bg-rose-50 text-rose-600 font-bold flex items-center gap-2 cursor-pointer"
                                        >
                                          <Trash2 size={13} />
                                          <span>Supprimer le compte</span>
                                        </button>
                                      </div>
                                    )}
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>

                          {account && (
                            <div className="flex items-center justify-between bg-slate-50 px-2 py-1 rounded-md border border-slate-200/70 text-xs font-mono">
                              <span className="font-bold text-slate-900">{account}</span>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(account, 'Numéro de compte')}
                                className="text-slate-400 hover:text-slate-800 transition-colors cursor-pointer"
                              >
                                {copiedText === account ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NOUVEAU MODE DE RÈGLEMENT */}
      <AnimatePresence>
        {isAddingCustomMethod && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.18 }}
              className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-5 shadow-2xl border border-slate-200 relative my-auto max-h-[92vh] overflow-y-auto custom-scrollbar"
            >
              {/* Close button */}
              <button
                type="button"
                onClick={() => setIsAddingCustomMethod(false)}
                className="absolute right-3 top-3 p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>

              {/* Modal Header */}
              <div className="flex items-center gap-2.5 mb-3.5 pr-6">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-2xs shrink-0">
                  <Wallet size={16} />
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900">Nouveau Mode de Règlement</h4>
                  <p className="text-[11px] text-slate-500 font-medium">Ajouter une méthode personnalisée d'encaissement</p>
                </div>
              </div>

              {/* Modal Form */}
              <form onSubmit={handleSaveCustomMethod} className="space-y-3 text-xs">
                {/* Method Name */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-800">Nom de la méthode *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Western Union, Zelle, Chèque, Cam Transfert"
                    value={customMethodName}
                    onChange={e => setCustomMethodName(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                  />
                </div>

                {/* Description */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-800">Description courte</label>
                  <input
                    type="text"
                    placeholder="Ex: Réception de transferts internationaux ou locaux"
                    value={customMethodDescription}
                    onChange={e => setCustomMethodDescription(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                  />
                </div>

                {/* Account ID & Icon type */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-800">Numéro Marchand / ID Compte</label>
                    <input
                      type="text"
                      placeholder="Ex: email@zelle.com ou +509..."
                      value={customMethodAccount}
                      onChange={e => setCustomMethodAccount(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 shadow-2xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-800">Type d'icône</label>
                    <select
                      value={customMethodIcon}
                      onChange={e => setCustomMethodIcon(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 outline-none focus:border-slate-800 shadow-2xs cursor-pointer"
                    >
                      <option value="credit-card">Carte / Terminal (TPE)</option>
                      <option value="smartphone">Portefeuille Mobile (App/SMS)</option>
                      <option value="landmark">Virement Bancaire</option>
                      <option value="receipt">Bordereau / Reçu</option>
                      <option value="banknote">Espèces / Cash</option>
                      <option value="dollar-sign">Devises / Dollars</option>
                    </select>
                  </div>
                </div>

                {/* Supported Currencies */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-800">Devises acceptées</label>
                  <div className="flex gap-2">
                    {(['HTG', 'USD'] as const).map(curr => {
                      const isSelected = customMethodCurrencies.includes(curr);
                      return (
                        <button
                          key={curr}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              if (customMethodCurrencies.length === 1) {
                                toast.error('Au moins une devise doit être acceptée');
                                return;
                              }
                              setCustomMethodCurrencies(customMethodCurrencies.filter(c => c !== curr));
                            } else {
                              setCustomMethodCurrencies([...customMethodCurrencies, curr]);
                            }
                          }}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {curr} {isSelected ? '✓' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Rules Checkboxes */}
                <div className="space-y-1.5 p-2.5 bg-slate-50/80 rounded-lg border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customMethodRequiresRef}
                      onChange={e => setCustomMethodRequiresRef(e.target.checked)}
                      className="w-3.5 h-3.5 rounded text-slate-900 focus:ring-0 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-800">Exiger un numéro de bordereau / transaction / référence</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customMethodRequiresBank}
                      onChange={e => setCustomMethodRequiresBank(e.target.checked)}
                      className="w-3.5 h-3.5 rounded text-slate-900 focus:ring-0 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-800">Nécessite la sélection d'une banque affiliée</span>
                  </label>
                </div>

                {/* Cashier instructions */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-800">Consignes particulières de caisse</label>
                  <textarea
                    rows={2}
                    placeholder="Instructions affichées au caissier lors de la sélection..."
                    value={customMethodInstructions}
                    onChange={e => setCustomMethodInstructions(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-slate-800 resize-none shadow-2xs"
                  />
                </div>

                {/* Footer Buttons */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsAddingCustomMethod(false)}
                    className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
                  >
                    Enregistrer la Méthode
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
