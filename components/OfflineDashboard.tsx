import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  WifiOff,
  Wifi,
  FileEdit,
  RefreshCw,
  AlertTriangle,
  Database,
  Trash2,
  ArrowRight,
  Lock,
  Unlock,
  KeyRound,
  CloudUpload,
  CheckCircle2,
  Download,
  Upload,
  Zap,
  HardDrive,
  ShieldCheck,
  Receipt,
  BookOpen,
  Server,
  Copy,
  Check,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { UserProfile, UserRole } from '../types';
import { Link } from 'react-router-dom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useAdaptiveLightMode } from '../hooks/useAdaptiveLightMode';
import {
  supabase,
  getDeploymentRuntimeInfo,
  isLocalDeploymentMode,
  setLocalBackendOverride,
  testBackendEndpointConnection,
} from '../supabase';
import { normalizeUserRole } from './RoleGuard';
import {
  ensureOfflineVaultUnlocked,
  ensureStorageQuotaHealth,
  getRefCacheStatus,
  hasOfflineVaultPin,
  isOfflineVaultUnlocked,
  isWebCryptoSecureContextAvailable,
  lockOfflineVault,
  setOfflineVaultPin,
  StorageQuotaHealth,
  unlockOfflineVaultWithPin,
} from '../services/offlineEncryptedStore';
import {
  clearSyncedOfflineHistory,
  exportPendingOperationsBundle,
  flushOfflineSyncQueue,
  getOfflineSyncSummary,
  importPortableOperationsBundle,
  listOfflineQueueEnvelopes,
  OfflineSyncSummary,
  prefetchSchoolReferenceCache,
  resolveGradesConflict,
  subscribeOfflineSyncState,
  SyncQueueEnvelope,
} from '../services/offlineSyncEngine';

interface OfflineDashboardProps {
  user: UserProfile;
}

interface DraftItem {
  key: string;
  type: string;
  id: string;
  timestamp: number;
}

interface LanStatusInfo {
  deploymentMode: 'cloud' | 'lan' | 'standalone';
  lanProxyActive: boolean;
  lanServerLabel: string;
  lanHostname?: string | null;
  lanHostnameUrl?: string | null;
  internalSupabaseConfigured: boolean;
  localSupabaseReachable: boolean | null;
  detectedLanUrls: string[];
  loopbackUrl: string;
  isLoopbackOnly: boolean;
}

const EMPTY_SUMMARY: OfflineSyncSummary = {
  pendingCount: 0,
  receiptCount: 0,
  gradesBatchCount: 0,
  conflictCount: 0,
  failedCount: 0,
  syncedCount: 0,
  isFlushing: false,
  lastSyncedAtMs: null,
};

export const OfflineDashboard: React.FC<OfflineDashboardProps> = ({ user }) => {
  const normalizedRole = normalizeUserRole(user?.role);
  const isSuperAdmin = Boolean(user?.is_super_admin || normalizedRole === UserRole.SUPER_ADMIN);
  const isSchoolAdmin = normalizedRole === UserRole.SCHOOL_ADMIN;
  const canAccessOfflineCenter = isSuperAdmin || isSchoolAdmin;
  const isLocalMode = isLocalDeploymentMode();
  const { isOnline, isSlow, latency } = useOnlineStatus();
  const { profile, isLightMode, manualPref, setManualMode } = useAdaptiveLightMode();
  const [downloadingGuidePdf, setDownloadingGuidePdf] = useState(false);

  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [cacheItems, setCacheItems] = useState<{ name: string; count: number; size: string }[]>([]);

  const [summary, setSummary] = useState<OfflineSyncSummary>(EMPTY_SUMMARY);
  const [envelopes, setEnvelopes] = useState<SyncQueueEnvelope[]>([]);
  const [quotaHealth, setQuotaHealth] = useState<StorageQuotaHealth | null>(null);
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(isOfflineVaultUnlocked());
  const [hasPin, setHasPin] = useState<boolean>(false);
  const [refCacheStatus, setRefCacheStatus] = useState<{ datasets: number; lastUpdatedAtMs: number | null }>({
    datasets: 0,
    lastUpdatedAtMs: null,
  });

  const [isSyncing, setIsSyncing] = useState(false);
  const [isPrefetching, setIsPrefetching] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // PIN management inline UI
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [unlockPinInput, setUnlockPinInput] = useState('');

  // Portable .edunova-sync export/import
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [importPassphrase, setImportPassphrase] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Serveur Local (LAN) & Poste Autonome
  const runtimeInfo = getDeploymentRuntimeInfo();
  const secureContextReady = isWebCryptoSecureContextAvailable();
  const [lanStatus, setLanStatus] = useState<LanStatusInfo | null>(null);
  const [lanUrlInput, setLanUrlInput] = useState<string>(
    runtimeInfo.hasCustomOverride ? runtimeInfo.customServerUrl : ''
  );
  const [lanAnonKeyInput, setLanAnonKeyInput] = useState<string>('');
  const [lanTestState, setLanTestState] = useState<{
    testing: boolean;
    ok?: boolean;
    resolvedUrl?: string;
    latencyMs?: number;
    message?: string;
  }>({ testing: false });
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const formatBytes = (bytes: number, decimals = 2) => {
    if (!+bytes) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
  };

  const refreshAll = useCallback(async () => {
    try {
      const [sum, list, quota, pinSet, refStat] = await Promise.all([
        getOfflineSyncSummary(user.school_id),
        listOfflineQueueEnvelopes(user.school_id),
        ensureStorageQuotaHealth(),
        hasOfflineVaultPin(user.id),
        getRefCacheStatus(user.school_id),
      ]);
      setSummary(sum);
      setEnvelopes(list);
      setQuotaHealth(quota);
      setHasPin(pinSet);
      setRefCacheStatus(refStat);
      setVaultUnlocked(isOfflineVaultUnlocked());
    } catch (err) {
      console.error('Erreur actualisation tableau hors-ligne:', err);
    }
  }, [user.id, user.school_id]);

  useEffect(() => {
    void ensureOfflineVaultUnlocked(user.id, user.school_id).then(() => refreshAll());
    const unsub = subscribeOfflineSyncState(() => {
      void refreshAll();
    }, user.school_id);
    return unsub;
  }, [user.id, user.school_id, refreshAll]);

  useEffect(() => {
    if (!canAccessOfflineCenter) return;
    if (!isSuperAdmin && !isLocalMode) return;
    let active = true;
    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch('/api/lan/status', { cache: 'no-store', headers });
        if (!res.ok) return;
        const data = await res.json();
        if (active && data) {
          setLanStatus(data as LanStatusInfo);
        }
      } catch {
        // Ignore silent status error when offline
      }
    })();
    return () => {
      active = false;
    };
  }, [canAccessOfflineCenter, isSuperAdmin, isLocalMode]);

  useEffect(() => {
    const currentDrafts: DraftItem[] = [];
    const currentCaches: { name: string; count: number; size: string }[] = [];

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      try {
        if (key.startsWith('draft_student_')) {
          const parts = key.split('_');
          const id = parts[2];
          currentDrafts.push({
            key,
            type: 'Inscription Élève',
            id: id === 'new' ? 'Nouvelle' : id,
            timestamp: Date.now(),
          });
        }
        if (key === 'edunova_users_cache') {
          const data = JSON.parse(localStorage.getItem(key) || '[]');
          const size = new Blob([localStorage.getItem(key) || '']).size;
          currentCaches.push({ name: 'Utilisateurs', count: data.length, size: formatBytes(size) });
        }
        if (key === 'edunova_staff_cache') {
          const data = JSON.parse(localStorage.getItem(key) || '[]');
          const size = new Blob([localStorage.getItem(key) || '']).size;
          currentCaches.push({ name: 'Personnel', count: data.length, size: formatBytes(size) });
        }
        if (key.includes('school_logo_')) {
          const size = new Blob([localStorage.getItem(key) || '']).size;
          currentCaches.push({ name: 'Logo École', count: 1, size: formatBytes(size) });
        }
      } catch (e) {
        console.error('Erreur lors de la lecture du cache', e);
      }
    }

    setDrafts(currentDrafts);
    setCacheItems(currentCaches);
  }, []);

  const removeDraft = (key: string) => {
    localStorage.removeItem(key);
    setDrafts((prev) => prev.filter((d) => d.key !== key));
  };

  const handleManualSync = async () => {
    if (!isOnline) {
      toast.warning('Aucune connexion Internet détectée pour le moment.');
      return;
    }
    if (!vaultUnlocked) {
      toast.error('Déverrouillez d’abord votre coffre avec votre code PIN.');
      return;
    }
    setIsSyncing(true);
    try {
      const res = await flushOfflineSyncQueue({ schoolId: user.school_id, forceManual: true });
      await refreshAll();
      if (res.synced > 0) {
        toast.success(`${res.synced} opération(s) synchronisée(s) vers EduNova Cloud.`);
      } else if (res.conflicts > 0) {
        toast.warning(`${res.conflicts} conflit(s) détecté(s) : choisissez quelle version conserver.`);
      } else if (res.remaining === 0) {
        toast.info('Aucune opération en attente.');
      } else {
        toast.warning(`${res.remaining} opération(s) toujours en attente (vérifiez les erreurs ci-dessous).`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la synchronisation.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleManualPrefetch = async () => {
    if (!isOnline) {
      toast.warning('Connectez-vous brièvement à Internet pour télécharger et chiffrer le référentiel local.');
      return;
    }
    if (!vaultUnlocked) {
      toast.error('Déverrouillez d’abord votre coffre avec votre code PIN.');
      return;
    }
    setIsPrefetching(true);
    try {
      const res = await prefetchSchoolReferenceCache(user.school_id, user.id, true);
      await refreshAll();
      toast.success(
        `Référentiel chiffré prêt (${res.cachedDatasets} tables) : ${res.studentCount} élève(s) et ${res.classCount} classe(s) disponibles hors-ligne.`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du préchargement local.');
    } finally {
      setIsPrefetching(false);
    }
  };

  const handleResolveConflict = async (envelopeId: string, decision: 'KEEP_LOCAL' | 'KEEP_SERVER') => {
    if (decision === 'KEEP_LOCAL' && !isOnline) {
      toast.error('Une connexion Internet est requise pour pousser la correction vers le serveur.');
      return;
    }
    setResolvingId(envelopeId);
    try {
      await resolveGradesConflict(envelopeId, decision);
      await refreshAll();
      toast.success(
        decision === 'KEEP_LOCAL'
          ? 'Conflit résolu : votre saisie locale a été appliquée sur le serveur.'
          : 'Conflit résolu : la version serveur a été conservée.'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Impossible de résoudre le conflit.');
    } finally {
      setResolvingId(null);
    }
  };

  const handleClearSynced = async () => {
    const count = await clearSyncedOfflineHistory(user.school_id);
    await refreshAll();
    if (count > 0) {
      toast.success(`${count} opération(s) déjà synchronisée(s) nettoyée(s) du stockage local.`);
    }
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await setOfflineVaultPin(pinInput, user.id, user.school_id);
      setPinInput('');
      setShowPinForm(false);
      await refreshAll();
      toast.success('Code PIN hors-ligne activé pour protéger le coffre AES-256.');
    } catch (err: any) {
      toast.error(err?.message || 'PIN invalide.');
    }
  };

  const handleUnlockWithPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await unlockOfflineVaultWithPin(unlockPinInput, user.id, user.school_id);
    if (!ok) {
      toast.error('Code PIN incorrect.');
      return;
    }
    setUnlockPinInput('');
    await refreshAll();
    toast.success('Coffre local déverrouillé.');
    if (isOnline) {
      void flushOfflineSyncQueue({ schoolId: user.school_id, forceManual: true }).then(() => refreshAll());
    }
  };

  const handleLockVault = () => {
    lockOfflineVault();
    setVaultUnlocked(false);
    toast.info('Coffre hors-ligne verrouillé en mémoire.');
  };

  const handleExportBundle = async () => {
    setIsExporting(true);
    try {
      const bundle = await exportPendingOperationsBundle(user.school_id, exportPassphrase);
      const blob = new Blob([bundle.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = bundle.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportPassphrase('');
      toast.success(`${bundle.count} opération(s) exportée(s) dans ${bundle.filename}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de l’exportation.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (importPassphrase.trim().length < 6) {
      toast.error('Saisissez d’abord la phrase secrète (6+ caractères) avant de sélectionner le fichier.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsImporting(true);
    try {
      const content = await file.text();
      const count = await importPortableOperationsBundle(content, importPassphrase, user.id, user.school_id);
      setImportPassphrase('');
      await refreshAll();
      toast.success(`${count} opération(s) importée(s) dans la file locale.`);
      if (isOnline) {
        const res = await flushOfflineSyncQueue({ schoolId: user.school_id, forceManual: true });
        await refreshAll();
        if (res.synced > 0) {
          toast.success(`${res.synced} opération(s) importée(s) envoyée(s) vers EduNova Cloud.`);
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Fichier ou phrase secrète invalide.');
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCopyLanUrl = async (urlToCopy: string) => {
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedUrl(urlToCopy);
      toast.success('Adresse du serveur copiée dans le presse-papiers.');
      setTimeout(() => setCopiedUrl((curr) => (curr === urlToCopy ? null : curr)), 2000);
    } catch {
      toast.error('Impossible de copier automatiquement. Copiez manuellement l’adresse.');
    }
  };

  const handleTestLanConnection = async () => {
    if (!lanUrlInput.trim()) {
      toast.error('Saisissez d’abord l’adresse IP ou URL du serveur local (ex: 192.168.1.100:3000).');
      return;
    }
    setLanTestState({ testing: true });
    const res = await testBackendEndpointConnection(lanUrlInput, lanAnonKeyInput);
    if (res.ok) {
      setLanTestState({
        testing: false,
        ok: true,
        resolvedUrl: res.resolvedUrl,
        latencyMs: res.latencyMs,
        message: `Connexion établie (${res.latencyMs} ms) → ${res.resolvedUrl}`,
      });
      toast.success(`Serveur local joignable en ${res.latencyMs} ms.`);
    } else {
      setLanTestState({
        testing: false,
        ok: false,
        resolvedUrl: res.resolvedUrl,
        latencyMs: res.latencyMs,
        message: res.error || 'Serveur local injoignable.',
      });
      toast.error(res.error || 'Serveur local injoignable.');
    }
  };

  const handleApplyLanOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lanUrlInput.trim()) {
      toast.error('Indiquez l’adresse du serveur local (ex: http://192.168.1.100:3000).');
      return;
    }
    setLanTestState({ testing: true });
    const res = await testBackendEndpointConnection(lanUrlInput, lanAnonKeyInput);
    if (!res.ok) {
      setLanTestState({
        testing: false,
        ok: false,
        resolvedUrl: res.resolvedUrl,
        latencyMs: res.latencyMs,
        message: res.error || 'Serveur local injoignable.',
      });
      toast.error('Connexion impossible : vérifiez l’adresse IP et le pare-feu (port 3000) avant d’appliquer.');
      return;
    }
    try {
      setLocalBackendOverride({
        enabled: true,
        url: res.resolvedUrl || lanUrlInput,
        anonKey: lanAnonKeyInput,
      });
      toast.success('Poste basculé sur le Serveur Local. Rechargement...');
      setTimeout(() => window.location.reload(), 650);
    } catch (err: any) {
      setLanTestState({ testing: false, ok: false, message: err?.message });
      toast.error(err?.message || 'Erreur lors de l’enregistrement.');
    }
  };

  const handleResetLanOverride = () => {
    if (!isSuperAdmin) return;
    setLocalBackendOverride({ enabled: false });
    toast.success('Configuration par défaut restaurée. Rechargement...');
    setTimeout(() => window.location.reload(), 600);
  };

  const handleDownloadGuidePdf = async () => {
    if (!isSuperAdmin || downloadingGuidePdf) return;
    setDownloadingGuidePdf(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) {
        toast.error('Session expirée. Veuillez vous reconnecter.');
        return;
      }
      const res = await fetch('/api/admin/local-deployment-guide-pdf', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Accès refusé.' }));
        toast.error(err.error || 'Impossible de télécharger le guide PDF.');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Guide_Installation_Client_EduNova_Pro_Local_LAN.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Guide d’installation PDF téléchargé.');
    } catch {
      toast.error('Erreur réseau lors du téléchargement du guide PDF.');
    } finally {
      setDownloadingGuidePdf(false);
    }
  };

  // Masquer tout domaine interne Supabase Cloud (*.supabase.co) pour protéger l'infrastructure
  const maskedGatewayLabel = (() => {
    const raw = (runtimeInfo.activeSupabaseUrl || '').trim();
    if (!raw || raw.includes('.supabase.co') || runtimeInfo.mode === 'cloud') {
      return 'Passerelle EduNova Cloud (TLS chiffré — Protégée)';
    }
    return raw;
  })();

  if (!canAccessOfflineCenter) {
    return (
      <div className="w-full max-w-xl mx-auto py-12 px-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <Lock size={22} />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Accès réservé aux Administrateurs</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Le Centre Hors-ligne et les paramètres réseau local ne sont pas accessibles pour ce profil utilisateur.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-6xl mx-auto space-y-3.5 pb-6">
      {/* Compact Hero Status Bar */}
      <div className="bg-slate-900 rounded-2xl p-3.5 sm:p-4 text-white relative overflow-hidden shadow-md border border-slate-800 space-y-3">
        <div className="absolute -top-4 -right-4 opacity-[0.04] pointer-events-none">
          {isOnline ? <Wifi size={120} /> : <WifiOff size={120} />}
        </div>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                  !isOnline
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                    : isSlow
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {!isOnline ? <WifiOff size={11} /> : isLocalMode ? <Server size={11} /> : <Wifi size={11} />}
                {!isOnline
                  ? (isLocalMode ? 'LAN Injoignable' : 'Hors-ligne')
                  : isSlow
                    ? `Faible (${latency || '?'}ms)`
                    : isLocalMode
                      ? 'Serveur LAN'
                      : 'Cloud Actif'}
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                  vaultUnlocked
                    ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                }`}
              >
                {vaultUnlocked ? <Unlock size={11} /> : <Lock size={11} />}
                {vaultUnlocked ? 'AES-256 Déverrouillé' : 'Coffre Verrouillé'}
              </span>
            </div>

            <h1 className="text-lg sm:text-xl font-black tracking-tight leading-tight">
              {isLocalMode
                ? 'Serveur Local (LAN) & Coffre Chiffré'
                : 'Centre Hors-ligne & Synchronisation Chiffrée'}
            </h1>
            <p className="text-slate-400 text-[11px] sm:text-xs truncate">
              {isLocalMode
                ? 'Fonctionnement autonome Docker LAN · relais AES-256-GCM en cas de coupure.'
                : 'Reçus et notes sécurisés hors-ligne · IndexedDB AES-256-GCM & SHA-256.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualPrefetch}
              disabled={!isOnline || isPrefetching || !vaultUnlocked}
              className="h-8.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-slate-100 text-xs font-bold border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database size={13} className={isPrefetching ? 'animate-spin' : ''} />
              <span>{isPrefetching ? 'Chargement...' : 'Précharger'}</span>
            </button>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={!isOnline || isSyncing || summary.isFlushing || !vaultUnlocked}
              className="h-8.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <CloudUpload size={14} className={isSyncing || summary.isFlushing ? 'animate-pulse' : ''} />
              <span>{isSyncing || summary.isFlushing ? 'Sync...' : 'Synchroniser'}</span>
            </button>

            {summary.syncedCount > 0 && (
              <button
                type="button"
                onClick={handleClearSynced}
                className="h-8.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Trash2 size={13} />
                <span>Purger ({summary.syncedCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact KPI Strip */}
        <div className="relative z-10 pt-3 border-t border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-700/50">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">En attente</div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-base font-black font-mono text-white">{summary.pendingCount}</span>
              <span className="text-[10px] text-slate-400 truncate">
                {summary.receiptCount} reçu(s) · {summary.gradesBatchCount} lot(s)
              </span>
            </div>
          </div>

          <div className="bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-700/50">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Conflits</div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className={`text-base font-black font-mono ${summary.conflictCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {summary.conflictCount}
              </span>
              <span className="text-[10px] text-slate-400 truncate">Arbitrage</span>
            </div>
          </div>

          <div className="bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-700/50">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Synchronisés</div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-base font-black font-mono text-emerald-400">{summary.syncedCount}</span>
              <span className="text-[10px] text-slate-400 truncate">
                {summary.lastSyncedAtMs
                  ? new Date(summary.lastSyncedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : 'Prêt'}
              </span>
            </div>
          </div>

          <div className="bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-700/50">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Stockage</span>
              <HardDrive size={11} />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-xs sm:text-sm font-black font-mono text-white truncate">
                {quotaHealth ? `${quotaHealth.usedMb} / ${quotaHealth.quotaMb} Mo` : 'Calcul...'}
              </span>
              <span className="text-[10px] text-emerald-400 font-semibold shrink-0">
                {quotaHealth?.persisted ? 'Garantie' : 'Standard'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mode Léger & Protection PIN — Balanced 2-Column Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Mode Léger Adaptatif */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Zap size={15} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-900 truncate">Mode Léger</h2>
                <p className="text-[11px] text-slate-500 truncate">
                  Profil : <span className="font-mono font-bold uppercase text-slate-700">{profile}</span>
                  {' · '}
                  {isLightMode ? 'Effets réduits' : 'Complet'}
                </p>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 border ${
              isLightMode ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}>
              {isLightMode ? 'Actif' : 'Standard'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200/70">
            {[
              { id: 'auto' as const, label: 'Auto', sub: '2G / Batterie' },
              { id: 'on' as const, label: 'Léger ON', sub: 'Éco max' },
              { id: 'off' as const, label: 'Standard', sub: 'Complet' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setManualMode(opt.id)}
                className={`px-2.5 py-2 rounded-lg text-left transition-all cursor-pointer border ${
                  manualPref === opt.id
                    ? 'bg-white border-emerald-400 text-emerald-900 shadow-2xs ring-1 ring-emerald-500/20'
                    : 'bg-transparent border-transparent text-slate-600 hover:bg-white/70'
                }`}
              >
                <div className="text-xs font-bold leading-tight">{opt.label}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">{opt.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Sécurité PIN du Coffre Local */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                <KeyRound size={15} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-900 truncate">Protection du Coffre</h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {hasPin ? 'PIN actif · clé effacée au verrouillage' : 'PIN optionnel (poste partagé)'}
                </p>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 border ${
              hasPin ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-slate-50 text-slate-600 border-slate-200'
            }`}>
              {hasPin ? 'Protégé' : 'Auto'}
            </span>
          </div>

          {!vaultUnlocked ? (
            <form onSubmit={handleUnlockWithPin} className="flex items-center gap-2">
              <input
                type="password"
                value={unlockPinInput}
                onChange={(e) => setUnlockPinInput(e.target.value)}
                placeholder="Code PIN (4-12 car.)"
                className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              <button
                type="submit"
                className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Unlock size={13} />
                <span>Déverrouiller</span>
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!showPinForm ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowPinForm(true)}
                    className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <KeyRound size={13} className="text-indigo-600" />
                    <span>{hasPin ? 'Modifier le PIN' : 'Définir un code PIN'}</span>
                  </button>
                  {hasPin && (
                    <button
                      type="button"
                      onClick={handleLockVault}
                      className="h-9 px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Lock size={13} />
                      <span>Verrouiller</span>
                    </button>
                  )}
                </>
              ) : (
                <form onSubmit={handleSetPin} className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Nouveau PIN (4-12 car.)"
                    className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="submit"
                      className="flex-1 sm:flex-none h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Valider
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPinForm(false);
                        setPinInput('');
                      }}
                      className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Serveur Local (LAN) & Poste Autonome */}
      {(isSuperAdmin || isLocalMode) && (
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Server size={15} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-slate-900 truncate">
                Serveur Local (LAN) &amp; Poste Autonome
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                <span className="font-bold text-slate-700">
                  {runtimeInfo.mode === 'standalone'
                    ? 'Poste Autonome'
                    : runtimeInfo.mode === 'lan'
                      ? 'Serveur LAN'
                      : 'EduNova Cloud'}
                </span>
                {' · '}
                {lanStatus?.lanProxyActive ? 'Passerelle locale' : 'Connexion chiffrée'}
                {' · '}
                {secureContextReady ? 'AES-256-GCM' : 'Compatibilité HTTP'}
              </p>
            </div>
          </div>

          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleDownloadGuidePdf}
                disabled={downloadingGuidePdf}
                className="h-8 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Download size={13} />
                <span>{downloadingGuidePdf ? 'PDF...' : 'Guide PDF'}</span>
              </button>

              {runtimeInfo.hasCustomOverride && (
                <button
                  type="button"
                  onClick={handleResetLanOverride}
                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>Par défaut</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className={`grid grid-cols-1 ${isSuperAdmin ? 'lg:grid-cols-12' : ''} gap-3`}>
          {/* Informations d'accès LAN */}
          <div className={`${isSuperAdmin ? 'lg:col-span-5' : ''} p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2.5 flex flex-col justify-center`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-800 truncate">
                {lanStatus?.lanServerLabel || runtimeInfo.lanServerLabel}
              </span>
              {lanStatus?.lanProxyActive && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                    lanStatus.localSupabaseReachable
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {lanStatus.localSupabaseReachable ? 'BD OK' : 'En attente'}
                </span>
              )}
            </div>

            {isSuperAdmin && (
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Passerelle active</div>
                <div className="font-mono text-[11px] font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-2 truncate" title={maskedGatewayLabel}>
                  {maskedGatewayLabel}
                </div>
              </div>
            )}

            {lanStatus && (lanStatus.detectedLanUrls.length > 0 || lanStatus.lanHostnameUrl) && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {lanStatus.isLoopbackOnly ? 'Accès local' : 'Adresses réseau LAN'}
                </div>
                <div className="space-y-1">
                  {!lanStatus.isLoopbackOnly && lanStatus.lanHostnameUrl && (
                    <div className="flex items-center justify-between gap-2 bg-indigo-50/70 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className="text-[9px] font-black uppercase text-indigo-700 shrink-0">LAN</span>
                        <span className="font-mono text-xs font-semibold text-indigo-950 truncate">
                          {lanStatus.lanHostnameUrl}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyLanUrl(lanStatus.lanHostnameUrl!)}
                        className="h-6 px-2 rounded bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedUrl === lanStatus.lanHostnameUrl ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                        <span>{copiedUrl === lanStatus.lanHostnameUrl ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  )}
                  {(lanStatus.isLoopbackOnly ? [lanStatus.loopbackUrl] : lanStatus.detectedLanUrls).map((urlItem) => (
                    <div
                      key={urlItem}
                      className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="font-mono text-xs text-slate-800 tabular-nums truncate">{urlItem}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyLanUrl(urlItem)}
                        className="h-6 px-2 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedUrl === urlItem ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                        <span>{copiedUrl === urlItem ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!secureContextReady && isSuperAdmin && (
              <p className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                HTTP actif : utilisez Caddy HTTPS local pour WebCrypto AES-256 et l’installation PWA.
              </p>
            )}
          </div>

          {/* Formulaire technique de bascule serveur — SUPER_ADMIN */}
          {isSuperAdmin && (
            <form onSubmit={handleApplyLanOverride} className="lg:col-span-7 p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-black text-slate-800">
                  Serveur Local cible (Super Admin)
                </span>
                {lanStatus?.lanProxyActive && !runtimeInfo.hasCustomOverride && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    Déjà actif
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={lanUrlInput}
                  onChange={(e) => setLanUrlInput(e.target.value)}
                  placeholder="http://192.168.1.100:3000"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />

                <input
                  type="password"
                  value={lanAnonKeyInput}
                  onChange={(e) => setLanAnonKeyInput(e.target.value)}
                  placeholder="ANON_KEY locale (optionnel)"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {lanTestState.message && (
                <div
                  className={`text-[11px] font-medium rounded-lg px-2.5 py-1.5 border ${
                    lanTestState.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {lanTestState.message}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleTestLanConnection}
                  disabled={lanTestState.testing}
                  className="h-8.5 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold whitespace-nowrap disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {lanTestState.testing ? 'Test...' : 'Tester'}
                </button>
                <button
                  type="submit"
                  disabled={lanTestState.testing}
                  className="h-8.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold whitespace-nowrap disabled:opacity-50 cursor-pointer transition-colors"
                >
                  Appliquer &amp; Reconnecter
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
      )}

      {/* File d'Attente Chiffrée & Arbitrage de Conflits */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
              <ShieldCheck size={15} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-slate-900 truncate">
                File d&apos;Attente Chiffrée
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                Reçus &amp; notes · AES-256-GCM · ordre FIFO
              </p>
            </div>
          </div>
          <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md text-xs font-black font-mono shrink-0">
            {envelopes.length}
          </span>
        </div>

        {envelopes.length === 0 ? (
          <div className="flex items-center justify-center gap-2.5 py-4 px-3 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 text-center">
            <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
            <p className="text-xs font-semibold text-slate-600">
              {isLocalMode
                ? 'Aucune opération en attente dans le coffre de secours.'
                : 'File synchronisée — les opérations hors-ligne apparaîtront ici.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {envelopes.map((item) => {
              const isReceipt = item.entityType === 'RECEIPT';
              const statusBadge =
                item.status === 'SYNCED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : item.status === 'CONFLICT'
                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                    : item.status === 'FAILED_PERMANENT'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : item.status === 'SYNCING'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200';

              return (
                <div
                  key={item.id}
                  className="p-2.5 sm:p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          isReceipt ? 'bg-teal-50 text-teal-600' : 'bg-blue-50 text-blue-600'
                        }`}
                      >
                        {isReceipt ? <Receipt size={14} /> : <BookOpen size={14} />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate">{item.label}</div>
                        <div className="text-[10px] text-slate-500 font-mono flex flex-wrap items-center gap-1.5">
                          <span>{new Date(item.createdAtMs).toLocaleString('fr-FR')}</span>
                          <span>·</span>
                          <span>Essais: {item.attempts}</span>
                        </div>
                      </div>
                    </div>

                    <span className={`self-start sm:self-center text-[9.5px] font-black px-2 py-0.5 rounded-md border shrink-0 ${statusBadge}`}>
                      {item.status === 'SYNCED'
                        ? 'SYNCHRONISÉ'
                        : item.status === 'CONFLICT'
                          ? 'CONFLIT'
                          : item.status === 'FAILED_PERMANENT'
                            ? 'ERREUR'
                            : item.status === 'SYNCING'
                              ? 'ENVOI...'
                              : 'EN ATTENTE'}
                    </span>
                  </div>

                  {item.lastError && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {item.lastError}
                    </div>
                  )}

                  {item.status === 'CONFLICT' && item.conflictDetails && item.conflictDetails.length > 0 && (
                    <div className="bg-white border border-amber-200 rounded-lg p-2.5 space-y-2">
                      <div className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                        <span>Divergence local / serveur :</span>
                      </div>

                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {item.conflictDetails.map((c, idx) => (
                          <div
                            key={`${c.gradeId}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200"
                          >
                            <span className="font-semibold text-slate-700 truncate">
                              {c.studentName || 'Inscrit'} — {c.subjectName || 'Matière'}
                            </span>
                            <div className="font-mono text-[11px] flex items-center gap-1.5 shrink-0">
                              <span className="text-indigo-700 font-bold">Local: {c.localScore}</span>
                              <span className="text-slate-400">vs</span>
                              <span className="text-emerald-700 font-bold">Serveur: {c.serverScore}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={resolvingId === item.id}
                          onClick={() => handleResolveConflict(item.id, 'KEEP_LOCAL')}
                          className="h-7.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                        >
                          Garder local
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === item.id}
                          onClick={() => handleResolveConflict(item.id, 'KEEP_SERVER')}
                          className="h-7.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold border border-slate-300 disabled:opacity-50 cursor-pointer"
                        >
                          Garder serveur
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Portage d'Urgence (.edunova-sync) — Inline Compact Forms */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <RefreshCw size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-black text-slate-900 truncate">
              Portage d&apos;Urgence (.edunova-sync)
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              Transfert chiffré USB / WhatsApp sans connexion
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              <Download size={13} className="text-indigo-600" />
              <span>Exporter la file</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={exportPassphrase}
                onChange={(e) => setExportPassphrase(e.target.value)}
                placeholder="Phrase secrète (6+ car.)"
                className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={handleExportBundle}
                disabled={isExporting || (summary.pendingCount === 0 && summary.conflictCount === 0)}
                className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Download size={13} />
                <span>{isExporting ? 'Export...' : 'Exporter'}</span>
              </button>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              <Upload size={13} className="text-emerald-600" />
              <span>Importer un transfert</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
                placeholder="Phrase secrète d'export"
                className="flex-1 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept=".edunova-sync,.json"
                onChange={handleImportBundle}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <Upload size={13} />
                <span>{isImporting ? 'Import...' : 'Importer'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Brouillons & Référentiel Chiffré */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                <FileEdit size={15} />
              </div>
              <h2 className="text-sm font-black text-slate-900 truncate">Brouillons</h2>
            </div>
            <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md text-xs font-black font-mono shrink-0">
              {drafts.length}
            </span>
          </div>

          <div className="space-y-1.5">
            {drafts.length > 0 ? (
              drafts.map((draft, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200/70 hover:border-slate-300 transition-colors bg-slate-50/60"
                >
                  <div className="min-w-0 pr-2">
                    <h3 className="font-bold text-slate-800 text-xs truncate">{draft.type}</h3>
                    <p className="text-[10px] text-slate-500 font-mono truncate">ID: {draft.id}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => removeDraft(draft.key)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      title="Supprimer ce brouillon"
                    >
                      <Trash2 size={13} />
                    </button>
                    <Link
                      to={draft.id === 'Nouvelle' ? '/eleves/ajouter' : `/eleves/modifier/${draft.id}`}
                      className="h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors flex items-center gap-1 text-[11px] font-bold"
                    >
                      <span>Reprendre</span>
                      <ArrowRight size={11} />
                    </Link>
                  </div>
                </div>
              ))
            ) : (
              <div className="flex items-center justify-center gap-2 py-4 rounded-xl bg-slate-50/60 border border-dashed border-slate-200 text-slate-500 text-xs font-medium">
                <FileEdit size={15} className="text-slate-300" />
                <span>Aucun brouillon en attente</span>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                <Database size={15} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-900 truncate">Référentiel &amp; Cache</h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {refCacheStatus.datasets} table(s) AES-256
                  {refCacheStatus.lastUpdatedAtMs
                    ? ` · MàJ ${new Date(refCacheStatus.lastUpdatedAtMs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualPrefetch}
              disabled={!isOnline || isPrefetching || !vaultUnlocked}
              className="h-7 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-45 text-indigo-700 text-[11px] font-bold border border-indigo-200 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RefreshCw size={11} className={isPrefetching ? 'animate-spin' : ''} />
              <span>Actualiser</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between p-2.5 rounded-xl border border-indigo-100 bg-indigo-50/40 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck size={14} className="text-indigo-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-800 text-xs truncate">
                    Base Locale (Dossiers, Notes &amp; Barèmes)
                  </h3>
                  <p className="text-[10px] text-slate-500 font-mono truncate">
                    {refCacheStatus.datasets > 0
                      ? `${refCacheStatus.datasets} table(s) dans IndexedDB`
                      : 'Cliquez sur Précharger en étant connecté'}
                  </p>
                </div>
              </div>
              <span
                className={`text-[9.5px] font-black px-2 py-0.5 rounded-md shrink-0 border ${
                  refCacheStatus.datasets > 0
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                {refCacheStatus.datasets > 0 ? 'PRÊT' : 'VIDE'}
              </span>
            </div>

            {cacheItems.length > 0 &&
              cacheItems.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between px-2.5 py-2 rounded-xl border border-slate-100 bg-slate-50/60 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Database size={13} className="text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-700 text-xs truncate">{item.name}</h3>
                      <p className="text-[10px] text-slate-500 font-mono">{item.count} entrée(s)</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-slate-600 bg-white px-2 py-0.5 border border-slate-200 rounded-md shrink-0">
                    {item.size}
                  </span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default OfflineDashboard;
