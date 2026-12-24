import React, { useState, useEffect, useCallback } from 'react';
import { 
  Key, 
  Lock, 
  Eye, 
  EyeOff, 
  Save, 
  Loader2, 
  Globe, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  Check, 
  ShieldCheck, 
  Zap, 
  Smartphone, 
  HelpCircle, 
  Building2, 
  ExternalLink,
  RefreshCw,
  Coins,
  Shield,
  Layers,
  ArrowRight,
  Wallet,
  Receipt,
  CreditCard,
  ArrowUpRight,
  Clock,
  XCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search
} from 'lucide-react';
import { useSchool } from '../contexts/SchoolContext';
import { UserProfile } from '../types';
import { toast } from 'sonner';
import { supabase } from '../supabase';
import { formatStudentName } from '../utils/formatters';

export interface TranzakGatewaySettingsProps {
  user: UserProfile;
  canManageAllCampuses: boolean;
  isActiveGateway?: boolean;
  isGatewaysEnabledForSchool?: boolean;
  onMakeActiveGateway?: () => void;
}

export const TranzakGatewaySettings: React.FC<TranzakGatewaySettingsProps> = ({
  user,
  canManageAllCampuses,
  isActiveGateway = false,
  isGatewaysEnabledForSchool = true,
  onMakeActiveGateway
}) => {
  const { school, terminology } = useSchool();
  const currentSchoolId = user.school_id || school?.id || '';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showApiKey, setShowApiKey] = useState(true);
  const [showWebhookSecret, setShowWebhookSecret] = useState(true);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [config, setConfig] = useState<{
    api_key: string;
    webhook_secret: string;
    mode: 'live' | 'test';
    is_active: boolean;
    has_key: boolean;
    has_webhook_secret: boolean;
  }>({
    api_key: '',
    webhook_secret: '',
    mode: 'live',
    is_active: true,
    has_key: false,
    has_webhook_secret: false
  });

  const [testResult, setTestResult] = useState<{
    status: 'idle' | 'success' | 'error';
    message: string;
    timestamp?: string;
  } | null>(null);

  // Transactions Tranzak réelles récupérées depuis la passerelle
  const [tranzakPayments, setTranzakPayments] = useState<any[]>([]);
  const [tranzakSummary, setTranzakSummary] = useState<{
    total_count: number;
    successful_count: number;
    failed_count: number;
    pending_count: number;
    total_gross_htg: number;
    total_fees_htg: number;
    total_net_htg: number;
    wallet_deposits_htg: number;
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'REUSSIE' | 'ECHOUEE'>('ALL');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => new Date().toLocaleTimeString('fr-FR'));
  const [secondsUntilNextPoll, setSecondsUntilNextPoll] = useState<number>(30);

  const loadTranzakTransactions = useCallback(async (isSilent = false) => {
    if (!currentSchoolId) return;
    if (!isSilent) setLoadingPayments(true);
    try {
      // 1. Appel en direct de l'API Tranzak pour refléter avec exactitude le portail officiel Tranzak
      const res = await fetch(`/api/tranzak/transactions?school_id=${encodeURIComponent(currentSchoolId)}&mode=${config.mode}`);
      if (res.ok) {
        const apiData = await res.json();
        if (apiData.success && Array.isArray(apiData.transactions)) {
          setTranzakPayments(apiData.transactions);
          if (apiData.summary) {
            setTranzakSummary(apiData.summary);
          }
          setLastSyncTime(new Date().toLocaleTimeString('fr-FR'));
          return;
        }
      }

      // 2. Repli Supabase strictement filtré sur les transactions Tranzak certifiées
      const { data, error } = await supabase
        .from('payments')
        .select('id, amount, amount_htg_equivalent, currency, payment_method, method, reference_number, fee_type, status, date, created_at, description, moncash_order_id, moncash_transaction_id, moncash_status, student_id, student:students(id, first_name, last_name, reference_number)')
        .eq('school_id', currentSchoolId)
        .or('reference_number.ilike.TRZ-%,reference_number.ilike.TZK-%,method.ilike.%(Tranzak)%,moncash_transaction_id.is.not.null')
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data) {
        const mapped = data.map((p: any) => {
          const isVal = p.status === 'VALIDE' || p.moncash_status === 'COMPLETED';
          const gross = Number(p.amount_htg_equivalent || p.amount || 0);
          const fee = 0.90;
          return {
            id: p.moncash_transaction_id || p.id,
            transaction_id: p.moncash_transaction_id || p.reference_number,
            reference: p.reference_number || p.moncash_order_id,
            amount: gross,
            fee: fee,
            net_amount: gross - fee,
            currency: p.currency || 'HTG',
            payment_method: (p.payment_method || 'moncash').toLowerCase().includes('natcash') ? 'natcash' : 'moncash',
            status: isVal ? 'REUSSIE' : 'ECHOUEE',
            raw_status: p.status,
            failure_reason: isVal ? null : 'Transaction refusée ou expirée',
            customer_name: p.student ? `${p.student.last_name} ${p.student.first_name}` : terminology.student,
            customer_phone: '',
            created_at: p.created_at || p.date,
            description: p.description || '',
            is_wallet_deposit: true,
            student_id: p.student_id,
            student_name: p.student ? `${p.student.last_name} ${p.student.first_name}` : null
          };
        });
        setTranzakPayments(mapped);
        setLastSyncTime(new Date().toLocaleTimeString('fr-FR'));
      } else if (error) {
        console.warn('Erreur chargement transactions Tranzak:', error);
      }
    } catch (err) {
      console.warn('Erreur chargement transactions Tranzak:', err);
    } finally {
      if (!isSilent) setLoadingPayments(false);
    }
  }, [currentSchoolId, config.mode]);

  // Polling automatique 30 secondes & Souscription Temps Réel Supabase
  useEffect(() => {
    if (!currentSchoolId) return;

    // Chargement initial
    loadTranzakTransactions(false);

    // 1. Décompte visuel de seconde en seconde (de 30 à 0) pour polling prédictif
    const countdownInterval = setInterval(() => {
      setSecondsUntilNextPoll(prev => {
        if (prev <= 1) {
          loadTranzakTransactions(true);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);

    // 2. Souscription Supabase Realtime pour captation instantanée dès l'arrivée du Webhook Tranzak / SAGACETECH
    const channelName = `tranzak_journal_${currentSchoolId}_${Date.now()}`;
    const realtimeSub = supabase.channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'payments',
          filter: `school_id=eq.${currentSchoolId}`
        },
        () => {
          loadTranzakTransactions(true);
          setSecondsUntilNextPoll(30);
        }
      )
      .subscribe();

    return () => {
      clearInterval(countdownInterval);
      supabase.removeChannel(realtimeSub);
    };
  }, [currentSchoolId, loadTranzakTransactions]);

  // Charger les identifiants existants
  useEffect(() => {
    let isMounted = true;
    async function loadTranzakConfig() {
      if (!currentSchoolId) {
        setLoading(false);
        return;
      }
      try {
        const token = (await supabase.auth.getSession()).data?.session?.access_token;
        const res = await fetch(`/api/settings/api-credentials?school_id=${encodeURIComponent(currentSchoolId)}`, {
          headers: {
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
          }
        });
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data?.credentials?.tranzak) {
            const tz = data.credentials.tranzak;
            setConfig({
              api_key: tz.api_key || '',
              webhook_secret: tz.webhook_secret || '',
              mode: (tz.mode === 'test' ? 'test' : 'live'),
              is_active: tz.is_active ?? true,
              has_key: tz.has_key || Boolean(tz.api_key),
              has_webhook_secret: tz.has_webhook_secret || Boolean(tz.webhook_secret)
            });
          }
        }
      } catch (err) {
        console.warn('Erreur chargement Tranzak:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadTranzakConfig();
    return () => { isMounted = false; };
  }, [currentSchoolId]);

  const handleCopy = (text: string, fieldName: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    toast.success(`${fieldName} copié dans le presse-papier`);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleSave = async () => {
    if (!canManageAllCampuses) {
      toast.error("Seule la direction générale peut modifier les clés de passerelle.");
      return;
    }
    if (!config.api_key && !config.has_key) {
      toast.error("Veuillez renseigner la Clé API Tranzak (tk_live_... ou tk_test_...).");
      return;
    }

    setSaving(true);
    try {
      const token = (await supabase.auth.getSession()).data?.session?.access_token;
      const res = await fetch('/api/settings/api-credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          school_id: currentSchoolId,
          service_name: 'tranzak',
          credentials: {
            api_key: config.api_key,
            webhook_secret: config.webhook_secret,
            mode: config.mode,
            is_active: config.is_active
          },
          environment: config.mode === 'test' ? 'test' : 'production',
          is_active: config.is_active
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        toast.success("Paramètres Tranzak enregistrés et chiffrés avec succès !");
        setConfig(prev => ({
          ...prev,
          has_key: Boolean(prev.api_key) || prev.has_key,
          has_webhook_secret: Boolean(prev.webhook_secret) || prev.has_webhook_secret
        }));
      } else {
        throw new Error(data.error || "Erreur lors de l'enregistrement");
      }
    } catch (err: any) {
      toast.error(err.message || "Impossible d'enregistrer les paramètres Tranzak");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const token = (await supabase.auth.getSession()).data?.session?.access_token;
      const res = await fetch('/api/tranzak/test-connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          school_id: currentSchoolId,
          api_key: config.api_key,
          mode: config.mode
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setTestResult({
          status: 'success',
          message: data.message || `Connexion à Tranzak (${config.mode === 'live' ? 'Live' : 'Test'}) validée avec succès !`,
          timestamp: new Date().toLocaleTimeString()
        });
        toast.success("Passerelle Tranzak opérationnelle !");
      } else {
        setTestResult({
          status: 'error',
          message: data.error || "Échec de validation de la clé API Tranzak.",
          timestamp: new Date().toLocaleTimeString()
        });
        toast.error(data.error || "Clé API Tranzak non reconnue");
      }
    } catch (err: any) {
      setTestResult({
        status: 'error',
        message: err.message || "Erreur de connexion au serveur Tranzak.",
        timestamp: new Date().toLocaleTimeString()
      });
      toast.error("Erreur réseau lors du test Tranzak");
    } finally {
      setTesting(false);
    }
  };

  // Détermination dynamique des URL de production / dev
  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://edunova-pro.tech';
  // Nettoyage pour le champ Domain de Tranzak (sans http:// ni /#/)
  const cleanDomain = rawOrigin.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'edunova-pro.tech';
  const callbackUrl = `${rawOrigin}/api/tranzak/webhook`;
  const returnUrl = `${rawOrigin}/#/fees?payment=success`;
  const cancelUrl = `${rawOrigin}/#/fees?payment=cancel`;

  // Calcul des statistiques des encaissements Tranzak pour l'établissement
  const stats = React.useMemo(() => {
    if (tranzakSummary) {
      return {
        totalHTG: tranzakSummary.total_gross_htg,
        netHTG: tranzakSummary.total_net_htg,
        feesHTG: tranzakSummary.total_fees_htg,
        walletHTG: tranzakSummary.wallet_deposits_htg,
        totalCount: tranzakSummary.total_count,
        validCount: tranzakSummary.successful_count,
        failedCount: tranzakSummary.failed_count,
        pendingCount: tranzakSummary.pending_count || 0,
        successRate: tranzakSummary.total_count > 0 
          ? ((tranzakSummary.successful_count / tranzakSummary.total_count) * 100).toFixed(1) 
          : '0.0'
      };
    }

    let totalHTG = 0;
    let netHTG = 0;
    let feesHTG = 0;
    let walletHTG = 0;
    let validCount = 0;
    let failedCount = 0;

    for (const p of tranzakPayments) {
      const gross = Number(p.amount || p.amount_htg_equivalent || 0);
      const st = String(p.status || '').toUpperCase();
      const isValide = st === 'REUSSIE' || st === 'VALIDE' || st === 'PAID' || st === 'COMPLETED';
      if (isValide) {
        const fee = p.fee !== undefined ? Number(p.fee) : 0.90;
        totalHTG += gross;
        feesHTG += fee;
        netHTG += (gross - fee);
        validCount++;
        if (p.is_wallet_deposit || (p.description || '').toLowerCase().includes('portefeuille')) {
          walletHTG += gross;
        }
      } else {
        failedCount++;
      }
    }

    const totalCount = tranzakPayments.length;
    const successRate = totalCount > 0 ? ((validCount / totalCount) * 100).toFixed(1) : '0.0';

    return { totalHTG, netHTG, feesHTG, walletHTG, totalCount, validCount, failedCount, pendingCount: 0, successRate };
  }, [tranzakPayments, tranzakSummary]);

  // Filtrage des transactions pour l'affichage selon les onglets et la recherche
  const filteredPayments = React.useMemo(() => {
    let list = tranzakPayments;
    if (statusFilter === 'REUSSIE') {
      list = list.filter(p => {
        const st = String(p.status || '').toUpperCase();
        return st === 'REUSSIE' || st === 'VALIDE' || st === 'COMPLETED' || st === 'PAID';
      });
    } else if (statusFilter === 'ECHOUEE') {
      list = list.filter(p => {
        const st = String(p.status || '').toUpperCase();
        return st === 'ECHOUEE' || st === 'FAILED' || st === 'ANNULE' || st === 'EXPIRED';
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(p => {
        const txId = String(p.transaction_id || p.id || '').toLowerCase();
        const ref = String(p.reference || p.reference_number || p.moncash_order_id || '').toLowerCase();
        const name = String(p.customer_name || p.student_name || p.student?.last_name || p.student?.first_name || '').toLowerCase();
        const phone = String(p.customer_phone || p.student?.reference_number || '').toLowerCase();
        const method = String(p.payment_method || '').toLowerCase();
        return txId.includes(q) || ref.includes(q) || name.includes(q) || phone.includes(q) || method.includes(q);
      });
    }
    return list;
  }, [tranzakPayments, statusFilter, searchQuery]);

  const totalItems = filteredPayments.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedPayments = React.useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredPayments.slice(start, start + pageSize);
  }, [filteredPayments, safeCurrentPage, pageSize]);

  if (loading) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-slate-200">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-2" />
        <p className="text-xs text-slate-500 font-medium">Chargement des paramètres Tranzak...</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* BANDEAU STATUT COMPACT */}
      <div className={`px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
        !isGatewaysEnabledForSchool
          ? 'bg-amber-50/80 border-amber-200 text-amber-950'
          : isActiveGateway
          ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
          : 'bg-slate-50 border-slate-200 text-slate-800'
      }`}>
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            !isGatewaysEnabledForSchool
              ? 'bg-amber-500 text-white'
              : isActiveGateway
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-200 text-slate-600'
          }`}>
            {isActiveGateway ? <CheckCircle2 size={15} /> : <Layers size={15} />}
          </div>
          <span className="text-xs sm:text-sm font-bold tracking-tight">Tranzak</span>
          {!isGatewaysEnabledForSchool ? (
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-500 text-white inline-flex items-center gap-1">
              <Lock size={9} /> Suspendu
            </span>
          ) : isActiveGateway ? (
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-600 text-white inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
              En service
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-slate-200 text-slate-700">
              En veille
            </span>
          )}
          <span className="text-[11px] text-slate-500 truncate hidden sm:inline">
            • {school?.name || 'Établissement'}
          </span>
        </div>

        {isGatewaysEnabledForSchool && !isActiveGateway && onMakeActiveGateway && (
          <button
            type="button"
            onClick={onMakeActiveGateway}
            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <CheckCircle2 size={12} />
            <span>Activer</span>
          </button>
        )}
      </div>

      {/* 1. PARAMÈTRES WEBHOOK TRANZAK */}
      <div className="bg-slate-900 text-white rounded-xl p-2.5 sm:p-3 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Layers size={13} />
            </div>
            <h4 className="text-xs font-bold text-white tracking-tight truncate">
              Webhooks Tranzak
            </h4>
          </div>

          <a 
            href="https://dashboard.tranzak.co/customer/developer" 
            target="_blank" 
            rel="noopener noreferrer"
            className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-md text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>Tranzak Developer</span>
            <ExternalLink size={11} />
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 text-xs">
          {/* Domain */}
          <div className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Domain *</span>
                <span className="text-[8px] px-1 bg-amber-500/20 text-amber-300 rounded font-semibold">sans https://</span>
              </div>
              <span className="font-mono text-amber-200 font-bold text-[11px] truncate block">{cleanDomain}</span>
            </div>
            <button 
              type="button" 
              onClick={() => handleCopy(cleanDomain, 'Domaine')}
              className="p-1.5 bg-white/10 hover:bg-white/20 text-slate-200 rounded transition-colors shrink-0 cursor-pointer"
              title="Copier le domaine"
            >
              {copiedField === 'Domaine' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            </button>
          </div>

          {/* Callback URL */}
          <div className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[9px] font-bold text-emerald-400 uppercase tracking-wider block">Callback URL *</span>
              <span className="font-mono text-emerald-300 font-semibold text-[11px] truncate block">{callbackUrl}</span>
            </div>
            <button 
              type="button" 
              onClick={() => handleCopy(callbackUrl, 'Callback URL')}
              className="p-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 rounded transition-colors shrink-0 cursor-pointer"
              title="Copier l'URL de notification"
            >
              {copiedField === 'Callback URL' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            </button>
          </div>

          {/* Website Name */}
          <div className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-1">
            <div className="min-w-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">Website Name *</span>
              <span className="font-mono text-white font-semibold text-[11px] truncate block">EduNova PRO</span>
            </div>
            <button 
              type="button" 
              onClick={() => handleCopy('EduNova PRO', 'Nom du site')}
              className="p-1.5 bg-white/10 hover:bg-white/20 text-slate-200 rounded transition-colors shrink-0 cursor-pointer"
              title="Copier le nom"
            >
              {copiedField === 'Nom du site' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
          <div className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase block">Return URL</span>
              <span className="font-mono text-slate-300 text-[10.5px] truncate block">{returnUrl}</span>
            </div>
            <button 
              type="button" 
              onClick={() => handleCopy(returnUrl, 'Return URL')}
              className="p-1 bg-white/10 hover:bg-white/20 text-slate-300 rounded transition-colors shrink-0 cursor-pointer"
              title="Copier"
            >
              {copiedField === 'Return URL' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
            </button>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[9px] font-bold text-slate-400 uppercase block">Cancel URL</span>
              <span className="font-mono text-slate-300 text-[10.5px] truncate block">{cancelUrl}</span>
            </div>
            <button 
              type="button" 
              onClick={() => handleCopy(cancelUrl, 'Cancel URL')}
              className="p-1 bg-white/10 hover:bg-white/20 text-slate-300 rounded transition-colors shrink-0 cursor-pointer"
              title="Copier"
            >
              {copiedField === 'Cancel URL' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
            </button>
          </div>
        </div>
      </div>

      {/* 2. FORMULAIRE CLÉS API TRANZAK */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
              <Smartphone size={14} />
            </div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
              Clés API Tranzak
            </h4>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setConfig(prev => ({ ...prev, mode: 'live' }))}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  config.mode === 'live' 
                    ? 'bg-emerald-600 text-white shadow-2xs' 
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Production
              </button>
              <button
                type="button"
                onClick={() => setConfig(prev => ({ ...prev, mode: 'test' }))}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  config.mode === 'test' 
                    ? 'bg-amber-600 text-white shadow-2xs' 
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Test
              </button>
            </div>

            <label className="flex items-center gap-1.5 pl-2 border-l border-slate-200 cursor-pointer">
              <span className="text-[11px] font-bold text-slate-700">Actif</span>
              <button
                type="button"
                onClick={() => setConfig(prev => ({ ...prev, is_active: !prev.is_active }))}
                className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
                  config.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform transform ${
                  config.is_active ? 'translate-x-4.5' : 'translate-x-0.5'
                } top-0.5 absolute`} />
              </button>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {/* Tranzak API Key */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-800 flex items-center justify-between gap-1">
              <span>Clé API (X-Api-Key) *</span>
              {config.has_key && (
                <span className="text-[9.5px] text-emerald-800 bg-emerald-50 px-1.5 rounded font-bold flex items-center gap-1 border border-emerald-200">
                  <ShieldCheck size={10} className="text-emerald-600" /> Configurée
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={config.api_key}
                onChange={e => {
                  const val = e.target.value.trim();
                  const detectedMode = val.startsWith('tk_test_') ? 'test' : (val.startsWith('tk_live_') ? 'live' : config.mode);
                  setConfig(prev => ({ ...prev, api_key: val, mode: detectedMode }));
                }}
                placeholder={config.has_key ? '••••••••••••••••••••••••••••••••' : (config.mode === 'live' ? 'tk_live_...' : 'tk_test_...')}
                className="w-full pl-8 pr-8 py-1.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-600 rounded-lg text-xs font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition-all"
              />
              <Key size={13} className="absolute left-2.5 top-2.5 text-slate-400 pointer-events-none" />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 p-1 rounded transition-colors cursor-pointer"
                title={showApiKey ? 'Masquer' : 'Afficher'}
              >
                {showApiKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>

          {/* Webhook Secret */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-800 flex items-center justify-between gap-1">
              <span>Secret Webhook (HMAC-SHA256)</span>
              {config.has_webhook_secret && (
                <span className="text-[9.5px] text-emerald-800 bg-emerald-50 px-1.5 rounded font-bold flex items-center gap-1 border border-emerald-200">
                  <ShieldCheck size={10} className="text-emerald-600" /> Configuré
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type={showWebhookSecret ? 'text' : 'password'}
                value={config.webhook_secret}
                onChange={e => setConfig(prev => ({ ...prev, webhook_secret: e.target.value }))}
                placeholder={config.has_webhook_secret ? '••••••••••••••••••••••••••••••••' : 'whsec_...'}
                className="w-full pl-8 pr-8 py-1.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-600 rounded-lg text-xs font-mono font-bold text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition-all"
              />
              <Lock size={13} className="absolute left-2.5 top-2.5 text-slate-400 pointer-events-none" />
              <button
                type="button"
                onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700 p-1 rounded transition-colors cursor-pointer"
                title={showWebhookSecret ? 'Masquer' : 'Afficher'}
              >
                {showWebhookSecret ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>
        </div>

        {/* Résultat du test */}
        {testResult && (
          <div className={`px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 ${
            testResult.status === 'success' 
              ? 'bg-emerald-50 text-emerald-950 border border-emerald-200' 
              : 'bg-rose-50 text-rose-950 border border-rose-200'
          }`}>
            {testResult.status === 'success' ? (
              <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle size={14} className="text-rose-600 shrink-0" />
            )}
            <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-1">
              <p className="font-bold text-xs text-slate-900">{testResult.message}</p>
              {testResult.timestamp && (
                <span className="text-[10px] text-slate-500 font-mono">{testResult.timestamp}</span>
              )}
            </div>
          </div>
        )}

        {/* Barre d'actions & règles synthétiques */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-medium">
            <Coins size={12} className="text-amber-600 shrink-0" />
            <span>HTG auto · Min. 20 HTG · Reçu temps réel</span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing || (!config.api_key && !config.has_key)}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testing ? <Loader2 size={12} className="animate-spin text-blue-400" /> : <RefreshCw size={12} />}
              <span>Tester</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !canManageAllCampuses}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              <span>Enregistrer</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. JOURNAL DES TRANSACTIONS TRANZAK */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <div className="p-1.5 bg-purple-50 text-purple-700 rounded-lg border border-purple-200 shrink-0">
              <Receipt size={14} />
            </div>
            <h5 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
              Journal Tranzak
            </h5>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>Auto 30s</span>
            </span>
            <span className="text-[10.5px] font-mono text-slate-500 hidden sm:inline">
              {lastSyncTime} ({secondsUntilNextPoll}s)
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setSecondsUntilNextPoll(30);
              loadTranzakTransactions(false);
            }}
            disabled={loadingPayments}
            className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
            title="Rafraîchir les transactions"
          >
            <RefreshCw size={12} className={loadingPayments ? "animate-spin text-purple-600" : "text-slate-500"} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
        </div>

        {/* 4 Cartes KPI compactes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="bg-purple-50/60 p-2.5 rounded-xl border border-purple-200">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-purple-700 block">
              Total perçu
            </span>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="text-lg font-black text-purple-950 font-mono">
                {stats.totalHTG.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] font-bold text-purple-700">HTG</span>
            </div>
            <div className="text-[10px] text-slate-600 mt-0.5 flex flex-wrap items-center gap-1 font-mono">
              <span>Net <strong className="text-emerald-700">{stats.netHTG.toFixed(2)}</strong></span>
              <span className="text-slate-300">·</span>
              <span>Frais <strong className="text-purple-900">{stats.feesHTG.toFixed(2)}</strong></span>
            </div>
          </div>

          <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 block truncate">
              Portefeuilles {terminology.students.toLowerCase()}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="text-lg font-black text-emerald-950 font-mono">
                {stats.walletHTG.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-[11px] font-bold text-emerald-700">HTG</span>
            </div>
            <span className="text-[10px] text-emerald-700 font-medium mt-0.5 block truncate">
              Recharges créditées ({stats.validCount} validée{stats.validCount > 1 ? 's' : ''})
            </span>
          </div>

          <div className="bg-rose-50/60 p-2.5 rounded-xl border border-rose-200">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-rose-700 block">
              Refusées / Expirées
            </span>
            <div className="mt-0.5 flex items-baseline gap-1">
              <span className="text-lg font-black text-rose-950 font-mono">
                {stats.failedCount}
              </span>
              <span className="text-[11px] font-bold text-rose-700">échec{stats.failedCount > 1 ? 's' : ''}</span>
            </div>
            <span className="text-[10px] text-slate-600 mt-0.5 block">
              Réussite : <strong className="text-slate-900">{stats.successRate}%</strong> ({stats.validCount}/{stats.totalCount})
            </span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 block">
              Environnement
            </span>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
              <span>{config.mode === 'live' ? 'Production' : 'Sandbox Test'}</span>
            </div>
            <span className="text-[10px] text-slate-500 mt-0.5 block truncate">
              {school?.name || 'Établissement'}
            </span>
          </div>
        </div>

        {/* Filtres, Recherche et Taille de page */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <span>Toutes</span>
              <span className={`px-1.5 rounded-full text-[10px] font-black ${
                statusFilter === 'ALL' ? 'bg-slate-800 text-slate-200' : 'bg-slate-200 text-slate-700'
              }`}>
                {stats.totalCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('REUSSIE');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'REUSSIE'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
              }`}
            >
              <span>Réussies</span>
              <span className={`px-1.5 rounded-full text-[10px] font-black ${
                statusFilter === 'REUSSIE' ? 'bg-emerald-700 text-white' : 'bg-emerald-200/80 text-emerald-900'
              }`}>
                {stats.validCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStatusFilter('ECHOUEE');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                statusFilter === 'ECHOUEE'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200'
              }`}
            >
              <span>Échouées</span>
              <span className={`px-1.5 rounded-full text-[10px] font-black ${
                statusFilter === 'ECHOUEE' ? 'bg-rose-700 text-white' : 'bg-rose-200/80 text-rose-900'
              }`}>
                {stats.failedCount}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-between sm:justify-end">
            <div className="relative min-w-[150px] max-w-xs flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder={`Réf, ${terminology.student.toLowerCase()}, tél...`}
                className="w-full pl-8 pr-6 py-1 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white placeholder:text-slate-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCurrentPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                  title="Effacer la recherche"
                >
                  ✕
                </button>
              )}
            </div>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-2 py-1 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-1 focus:ring-purple-500 cursor-pointer shrink-0"
              title="Lignes par page"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        {/* Tableau des transactions */}
        {loadingPayments ? (
          <div className="py-6 flex flex-col items-center justify-center text-slate-400 gap-1.5">
            <Loader2 size={18} className="animate-spin text-purple-600" />
            <span className="text-xs">Chargement...</span>
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-slate-500 text-xs">
            <Receipt className="mx-auto text-slate-400 mb-1" size={20} />
            <p className="font-bold text-slate-700">Aucune transaction</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {searchQuery ? 'Aucun résultat pour cette recherche.' : 'Modifiez le filtre pour voir les autres tentatives.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[9.5px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5">Date</th>
                    <th className="py-2 px-2.5">Transaction</th>
                    <th className="py-2 px-2.5">{terminology.student} / Client</th>
                    <th className="py-2 px-2.5">Canal</th>
                    <th className="py-2 px-2.5 text-right">Montant</th>
                    <th className="py-2 px-2.5 text-center">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {paginatedPayments.map((p) => {
                    const studentObj = p.student;
                    const isWallet = p.is_wallet_deposit || 
                      p.fee_type === 'CREDIT_PORTEFEUILLE' || 
                      p.fee_type === 'RECHARGE_PORTEFEUILLE' || 
                      (p.description || p.notes || '').toLowerCase().includes('portefeuille');
                    const pDate = p.created_at || p.date || p.payment_date;
                    const formattedDate = pDate ? new Date(pDate).toLocaleDateString('fr-FR', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit'
                    }) : '-';
                    
                    const txId = p.transaction_id || p.id || 'N/A';
                    const refLabel = p.reference || p.reference_number || p.moncash_order_id || '-';
                    const st = String(p.status || '').toUpperCase();
                    const isSuccess = st === 'REUSSIE' || st === 'VALIDE' || st === 'COMPLETED' || st === 'PAID';
                    const isPending = st === 'EN_ATTENTE' || st === 'PENDING' || st === 'EN_COURS';

                    const clientName = p.customer_name || p.student_name || (
                      studentObj ? formatStudentName(studentObj.last_name, studentObj.first_name).fullName : 'Client'
                    );
                    const clientPhone = p.customer_phone || (studentObj?.reference_number ? `Réf: ${studentObj.reference_number}` : '');

                    const methodLabel = (p.payment_method || '').toLowerCase().includes('natcash') ? 'NatCash' : 'MonCash';

                    return (
                      <tr key={p.id || txId} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2 px-2.5 text-slate-500 whitespace-nowrap text-[10.5px]">
                          {formattedDate}
                        </td>

                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-indigo-700 text-[11px] max-w-[140px] truncate" title={`#${txId}`}>
                            #{txId}
                          </div>
                          <div className="font-mono text-[9.5px] text-slate-400 max-w-[140px] truncate" title={String(refLabel)}>
                            {refLabel}
                          </div>
                        </td>

                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="font-bold text-slate-900 text-[11px] max-w-[150px] truncate" title={clientName}>
                            {clientName}
                          </div>
                          {clientPhone && (
                            <div className="font-mono text-[9.5px] text-slate-500">
                              {clientPhone}
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              methodLabel === 'NatCash'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-rose-50 text-rose-800 border border-rose-200'
                            }`}>
                              <Zap size={9} className="shrink-0" />
                              {methodLabel}
                            </span>
                            {isWallet && (
                              <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200" title="Recharge portefeuille">
                                <Wallet size={9} className="text-emerald-600 shrink-0" />
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2 px-2.5 text-right whitespace-nowrap">
                          {isSuccess ? (
                            <div>
                              <span className="font-mono font-black text-slate-900 text-[11px]">
                                {Number(p.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} HTG
                              </span>
                              <div className="text-[9.5px] text-slate-500 font-mono">
                                Net {Number(p.net_amount || (p.amount - 0.90)).toFixed(2)}
                              </div>
                            </div>
                          ) : (
                            <span className="font-mono font-medium text-slate-400 line-through text-[11px]">
                              {Number(p.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} HTG
                            </span>
                          )}
                        </td>

                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          {isSuccess ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 size={10} className="text-emerald-600" />
                              Réussie
                            </span>
                          ) : isPending ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              <Clock size={10} />
                              En cours
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200" title={p.failure_reason || 'Expirée (15 min)'}>
                              <XCircle size={10} className="text-rose-600" />
                              Échouée
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination compacte */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <div className="text-slate-600 font-medium text-[11px]">
                <span className="font-bold text-slate-900">{totalItems === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1}–{Math.min(safeCurrentPage * pageSize, totalItems)}</span> sur <span className="font-bold text-slate-900 font-mono">{totalItems}</span>
                {searchQuery && <span className="text-purple-600 font-semibold ml-1">(filtré)</span>}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-white text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    title="Première page"
                  >
                    <ChevronsLeft size={13} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                    disabled={safeCurrentPage === 1}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-white text-slate-700 font-semibold transition-colors flex items-center gap-0.5 cursor-pointer disabled:cursor-not-allowed"
                    title="Page précédente"
                  >
                    <ChevronLeft size={13} />
                    <span className="hidden sm:inline text-[11px]">Précédent</span>
                  </button>

                  <div className="flex items-center gap-1 px-1">
                    {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                      .filter(pNum => {
                        // Sliding window : show current, adjacent pages, first and last
                        if (pNum === 1 || pNum === totalPages) return true;
                        return Math.abs(pNum - safeCurrentPage) <= 1;
                      })
                      .map((pNum, idx, arr) => {
                        const prevNum = arr[idx - 1];
                        const showEllipsis = prevNum && pNum - prevNum > 1;
                        return (
                          <React.Fragment key={pNum}>
                            {showEllipsis && <span className="text-slate-400 px-1 text-xs">…</span>}
                            <button
                              type="button"
                              onClick={() => setCurrentPage(pNum)}
                              className={`min-w-[28px] h-7 px-2 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                                safeCurrentPage === pNum
                                  ? 'bg-slate-900 text-white shadow-xs'
                                  : 'bg-white border border-slate-200 hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              {pNum}
                            </button>
                          </React.Fragment>
                        );
                      })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-white text-slate-700 font-semibold transition-colors flex items-center gap-0.5 cursor-pointer disabled:cursor-not-allowed"
                    title="Page suivante"
                  >
                    <span className="hidden sm:inline text-[11px]">Suivant</span>
                    <ChevronRight size={13} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 disabled:hover:bg-white text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    title="Dernière page"
                  >
                    <ChevronsRight size={13} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

