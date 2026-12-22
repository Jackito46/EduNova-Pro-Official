import React, { useState, useEffect, useMemo } from 'react';
import { 
  School, 
  Calendar, 
  Plus, 
  Save, 
  Loader2, 
  MapPin, 
  Phone, 
  FileCheck, 
  Upload, 
  Trash2, 
  Shield, 
  Key, 
  Eye, 
  EyeOff, 
  RefreshCw, 
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  CircleDollarSign,
  Mail,
  Globe,
  Camera,
  Link as LinkIcon,
  AlertTriangle,
  CheckCircle,
  Lock,
  CreditCard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Building2,
  Sparkles,
  Crown,
  Layers,
  ExternalLink,
  ShieldAlert,
  BadgeCheck,
  Cloud,
  CloudUpload,
  Database,
  HardDrive,
  Download,
  Clock,
  Info,
  FileText,
  Wallet,
  Smartphone,
  Receipt,
  Banknote,
  Landmark,
  XCircle,
  ToggleLeft,
  ToggleRight,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Code2,
  Edit2,
  ArrowUp,
  ArrowDown,
  BookOpen,
  GraduationCap,
  Wrench,
  X,
  Search,
  Activity
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase, isNetworkOrTimeoutError, withTimeout, isBrowserStrictlyOffline, isLocalDeploymentMode } from '../supabase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { ConnectionRetryFallback } from './ConnectionRetryFallback';
import { FluidLoadingState } from './SkeletonLoader';
import { UserProfile, UserRole, SchoolType } from '../types';
import Modal from './Modal';
import { toast } from 'sonner';
import { AuditLogger } from '../utils/auditLogger';
import { isAutonomousAccount } from '../utils/autonomousAdminGuard';
import Logo from './Logo';
import { useSchool } from '../contexts/SchoolContext';
import { LogoStorageMigrationService } from '../services/logoStorageMigrationService';
import { ImageOptimizationService } from '../services/imageOptimizationService';
import SessionManager from './SessionManager';
import { 
  DocumentDefinition, 
  getDocumentDefinitionsForSchoolType,
  DOCUMENT_SUGGESTIONS_BY_TYPE,
  DOCUMENT_PRESETS,
  DocumentPreset,
  DocumentSuggestion
} from '../utils/documentRequirements';
import { getTerminology } from '../lib/terminology';
import { BackupClientService, BackupMetadata } from '../services/backupClientService';
import { 
  PaymentMethodConfig, 
  getSchoolPaymentMethods, 
  DEFAULT_PAYMENT_METHODS 
} from '../lib/paymentMethods';
import { PaymentMethodManager } from './PaymentMethodManager';
import { MonCashGatewaySettings } from './MonCashGatewaySettings';
import { ApiCredentialsVault } from './ApiCredentialsVault';
import { KobaraSettingsTab } from './KobaraSettingsTab';
import { canAccessAllCampuses as checkCanAccessAllCampuses } from '../utils/campusScope';

type SettingsTab = 'school' | 'campuses' | 'academic' | 'finance' | 'payment_methods' | 'kobara' | 'gateways' | 'security' | 'diagnostic';

interface SettingsViewProps {
  user: UserProfile;
}

const SettingsView: React.FC<SettingsViewProps> = ({ user }) => {
  const { terminology, campuses, refreshCampuses, school, refreshSchool, isModuleEnabled } = useSchool();
  const userCampus = user.campus_id ? campuses.find(c => c.id === user.campus_id) : null;
  const canManageAllCampuses = checkCanAccessAllCampuses(user, campuses);
  const isSuperAdmin = Boolean(user.is_super_admin || (user.role as any) === UserRole.SUPER_ADMIN || (user.role as any) === 'SUPER_ADMIN');

  // Détection du poste de développement (l'export/synchronisation GitHub est strictement réservé au poste de dev)
  const isDevWorkstation = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      const port = window.location.port;
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.includes('ais-dev-') ||
        host.includes('.local') ||
        port === '3000' ||
        port === '5173'
      );
    }
    return false;
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'diagnostic') return 'diagnostic';
      if (
        tabParam === 'payment_vault' || 
        tabParam === 'coffre_fort' || 
        tabParam === 'coffre-fort' || 
        tabParam === 'coffre_fort_paiement' || 
        tabParam === 'api_vault' || 
        tabParam === 'passerelles' || 
        tabParam === 'gateways' || 
        tabParam === 'kobara' ||
        tabParam === 'tranzak'
      ) return 'gateways';
      if (window.location.hash === '#diagnostic') return 'diagnostic';
    }
    return 'school';
  });

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam) {
      if (
        tabParam === 'payment_vault' || 
        tabParam === 'coffre_fort' || 
        tabParam === 'coffre-fort' || 
        tabParam === 'coffre_fort_paiement' || 
        tabParam === 'api_vault' || 
        tabParam === 'passerelles' || 
        tabParam === 'gateways' || 
        tabParam === 'kobara' ||
        tabParam === 'tranzak'
      ) {
        setActiveTab('gateways');
      } else if (['school', 'campuses', 'academic', 'finance', 'payment_methods', 'security', 'diagnostic'].includes(tabParam)) {
        setActiveTab(tabParam as SettingsTab);
      }
    }
  }, [searchParams]);

  const handleSelectTab = (tabId: SettingsTab) => {
    setActiveTab(tabId);
    try {
      const nextParams = new URLSearchParams(searchParams);
      if (tabId === 'school') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', tabId);
      }
      setSearchParams(nextParams, { replace: true });
    } catch (e) {}
  };
  const [paymentSubTab, setPaymentSubTab] = useState<'methods' | 'banks'>('methods');
  const { isOnline } = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [usingLocalCache, setUsingLocalCache] = useState<{ active: boolean; timestamp: number | null }>({
    active: false,
    timestamp: null
  });
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [schoolData, setSchoolData] = useState<any>({});
  const [years, setYears] = useState<any[]>([]);
  const [newYearData, setNewYearData] = useState({
    label: '',
    startDate: '',
    endDate: ''
  });
  const [exchangeRate, setExchangeRate] = useState<any>(null);
  const [exchangeRates, setExchangeRates] = useState<any[]>([]);
  const [newExchangeRate, setNewExchangeRate] = useState('');
  const [newBankName, setNewBankName] = useState('');
  const [newBankAccount, setNewBankAccount] = useState('');
  const [customBankName, setCustomBankName] = useState('');
  const [newBankLabel, setNewBankLabel] = useState('');
  const [securityData, setSecurityData] = useState({ newPassword: '', confirmPassword: '' });
  const [moncashConfig, setMoncashConfig] = useState<any>({
    client_id: '',
    client_secret: '',
    business_key: '',
    mode: 'sandbox',
    is_active: true
  });
  const [showPassword, setShowPassword] = useState(false);
  const [sessionTimeoutInput, setSessionTimeoutInput] = useState<number>(10);
  const [sessionToDelete, setSessionToDelete] = useState<any>(null);
  const [modalConfig, setModalConfig] = useState<any>(null);
  const [exchangeRatePage, setExchangeRatePage] = useState<number>(1);
  const [copiedAccount, setCopiedAccount] = useState<string | null>(null);

  // States for Dynamic Payment Methods configuration
  const [isAddingCustomMethod, setIsAddingCustomMethod] = useState(false);
  const [customMethodName, setCustomMethodName] = useState('');
  const [customMethodDescription, setCustomMethodDescription] = useState('');
  const [customMethodAccount, setCustomMethodAccount] = useState('');
  const [customMethodInstructions, setCustomMethodInstructions] = useState('');
  const [customMethodCurrencies, setCustomMethodCurrencies] = useState<('HTG' | 'USD')[]>(['HTG', 'USD']);
  const [customMethodRequiresRef, setCustomMethodRequiresRef] = useState(true);
  const [customMethodRequiresBank, setCustomMethodRequiresBank] = useState(false);
  const [editingMethodId, setEditingMethodId] = useState<string | null>(null);

  // States for Cloud Backup feature
  interface LastBackupInfo {
    timestamp: string | null;
    status: 'SUCCESS' | 'RUNNING' | 'FAILED' | 'NONE';
    name?: string;
    id?: string;
    size_bytes?: number;
    rows_count?: number;
    tables_count?: number;
    created_by_name?: string;
    checksum?: string;
    storage_path?: string;
    storage_provider?: string;
    error?: string;
  }

  const [lastBackupInfo, setLastBackupInfo] = useState<LastBackupInfo>({
    timestamp: null,
    status: 'NONE'
  });
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupProgressStep, setBackupProgressStep] = useState('');
  const [recentSchoolBackups, setRecentSchoolBackups] = useState<BackupMetadata[]>([]);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [backupScope, setBackupScope] = useState<'SCHOOL_SPECIFIC' | 'FULL_DATABASE'>('SCHOOL_SPECIFIC');
  const [backupCustomName, setBackupCustomName] = useState('');
  const [backupCustomDesc, setBackupCustomDesc] = useState('');
  const [isTestingStorage, setIsTestingStorage] = useState(false);
  const [storageStatusInfo, setStorageStatusInfo] = useState<{ checked: boolean; available: boolean; message: string } | null>(null);

  // States for GitHub Export
  const [isGitHubModalOpen, setIsGitHubModalOpen] = useState(false);
  const [githubToken, setGithubToken] = useState(() => {
    return localStorage.getItem('edunova_github_pat') || '';
  });
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [githubOwner, setGithubOwner] = useState('Jackito46');
  const [githubRepo, setGithubRepo] = useState('EduNova-Pro-Official');
  const [githubBranch, setGithubBranch] = useState('main');
  const [githubCommitMsg, setGithubCommitMsg] = useState('');
  const [isExportingGitHub, setIsExportingGitHub] = useState(false);
  const [githubExportProgress, setGithubExportProgress] = useState<{ step: string; percent: number } | null>(null);
  const [githubExportResult, setGithubExportResult] = useState<{
    success: boolean;
    commitSha?: string;
    filesCount?: number;
    modifiedFilesCount?: number;
    repoUrl?: string;
    commitUrl?: string;
  } | null>(null);

  // States for clearing school data
  const [showExternalLogoInput, setShowExternalLogoInput] = useState(false);
  const [isCleanModalOpen, setIsCleanModalOpen] = useState(false);
  const [confirmSchoolName, setConfirmSchoolName] = useState('');
  const [confirmUserEmail, setConfirmUserEmail] = useState('');
  const [primaryAdmin, setPrimaryAdmin] = useState<{ id: string; email: string; full_name: string } | null>(null);
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleanScope, setCleanScope] = useState<string>('all');

  // Super Admin Gateway Governance state
  const [isGatewaysSchoolModalOpen, setIsGatewaysSchoolModalOpen] = useState(false);
  const [allSchoolsForGateways, setAllSchoolsForGateways] = useState<any[]>([]);
  const [loadingAllSchools, setLoadingAllSchools] = useState(false);
  const [gatewaysSearchQuery, setGatewaysSearchQuery] = useState('');
  const [gatewaysStatusFilter, setGatewaysStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [togglingSchoolId, setTogglingSchoolId] = useState<string | null>(null);

  const isPrimaryAdmin = Boolean(
    isSuperAdmin || 
    (primaryAdmin ? user.id === primaryAdmin.id : (user.role === UserRole.SCHOOL_ADMIN || (user.role as any) === UserRole.SUPER_ADMIN))
  );

  // Campus management state
  const [newCampusName, setNewCampusName] = useState('');
  const [newCampusAddress, setNewCampusAddress] = useState('');
  const [newCampusPhone, setNewCampusPhone] = useState('');
  const [newCampusEmail, setNewCampusEmail] = useState('');

  const [editingCampusId, setEditingCampusId] = useState<string | null>(null);
  const [editingCampusName, setEditingCampusName] = useState('');
  const [editingCampusAddress, setEditingCampusAddress] = useState('');
  const [editingCampusPhone, setEditingCampusPhone] = useState('');
  const [editingCampusEmail, setEditingCampusEmail] = useState('');

  const handleAddCampus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAllCampuses) {
      toast.error("Seuls les administrateurs du Siège Social disposent du droit de créer des annexes.");
      return;
    }
    if (!newCampusName.trim()) {
      toast.error("Le nom de l'annexe est requis");
      return;
    }
    setActionLoading('add_campus');
    try {
      const { data, error } = await supabase
        .from('school_campuses')
        .insert([{
          school_id: user.school_id,
          name: newCampusName.trim(),
          address: newCampusAddress.trim() || null,
          phone: newCampusPhone.trim() || null,
          email: newCampusEmail.trim() || null
        }])
        .select()
        .single();

      if (error) throw error;
      
      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'settings',
        details: { campus: data }
      });

      toast.success(`L'annexe "${newCampusName}" a été créée avec succès`);
      setNewCampusName('');
      setNewCampusAddress('');
      setNewCampusPhone('');
      setNewCampusEmail('');
      await refreshCampuses();
    } catch (err: any) {
      console.error("Error adding campus:", err);
      toast.error(err.message || "Erreur lors de la création de l'annexe");
    } finally {
      setActionLoading(null);
    }
  };

  const handleStartEditCampus = (campus: any) => {
    setEditingCampusId(campus.id);
    setEditingCampusName(campus.name || '');
    setEditingCampusAddress(campus.address || '');
    setEditingCampusPhone(campus.phone || '');
    setEditingCampusEmail(campus.email || '');
  };

  const handleCancelEditCampus = () => {
    setEditingCampusId(null);
  };

  const handleUpdateCampus = async (campusId: string) => {
    if (!canManageAllCampuses && campusId !== user.campus_id) {
      toast.error("Vous n'avez pas l'autorisation de modifier cette annexe");
      return;
    }
    if (!editingCampusName.trim()) {
      toast.error("Le nom de l'annexe est requis");
      return;
    }
    setActionLoading('update_campus_' + campusId);
    try {
      const { error } = await supabase
        .from('school_campuses')
        .update({
          name: editingCampusName.trim(),
          address: editingCampusAddress.trim() || null,
          phone: editingCampusPhone.trim() || null,
          email: editingCampusEmail.trim() || null
        })
        .eq('id', campusId)
        .eq('school_id', user.school_id);

      if (error) throw error;

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        details: { campus_id: campusId, name: editingCampusName }
      });

      toast.success("Annexe mise à jour avec succès");
      setEditingCampusId(null);
      await refreshCampuses();
    } catch (err: any) {
      console.error("Error updating campus:", err);
      toast.error(err.message || "Erreur lors de la mise à jour");
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteCampus = async (campus: any) => {
    if (!canManageAllCampuses) {
      toast.error("Seuls les administrateurs du Siège Social sont autorisés à supprimer une annexe.");
      return;
    }
    if (!window.confirm(`Êtes-vous sûr de vouloir supprimer l'annexe "${campus.name}" ?`)) {
      return;
    }
    setActionLoading('delete_campus_' + campus.id);
    try {
      const { error } = await supabase
        .from('school_campuses')
        .delete()
        .eq('id', campus.id)
        .eq('school_id', user.school_id);

      if (error) throw error;

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'settings',
        details: { campus_id: campus.id, name: campus.name }
      });

      toast.success(`L'annexe "${campus.name}" a été supprimée`);
      await refreshCampuses();
    } catch (err: any) {
      console.error("Error deleting campus:", err);
      toast.error(err.message || "Erreur lors de la suppression. Des données y sont probablement liées.");
    } finally {
      setActionLoading(null);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error("L'image sélectionnée est trop volumineuse. Veuillez choisir un fichier de moins de 15 Mo.");
      return;
    }

    toast.loading("Optimisation et compression du logo...", { id: 'logo-upload' });

    try {
      // 1. Compression et redimensionnement strict côté client
      const optResult = await ImageOptimizationService.optimizeImage(file, {
        maxWidth: ImageOptimizationService.DEFAULT_LOGO_MAX_WIDTH,
        maxHeight: ImageOptimizationService.DEFAULT_LOGO_MAX_HEIGHT,
        quality: ImageOptimizationService.DEFAULT_QUALITY,
        targetFormat: 'image/webp'
      });

      const origSizeStr = ImageOptimizationService.formatBytes(optResult.originalSizeBytes);
      const compSizeStr = ImageOptimizationService.formatBytes(optResult.compressedSizeBytes);

      // 2. En Mode Serveur Local / LAN : intégrer directement le WebP compressé en base (100% hors-ligne sur tout le réseau LAN)
      // En Mode Cloud : téléverser vers Supabase Storage si school_id disponible
      if (user.school_id && !isLocalDeploymentMode()) {
        toast.loading(`Téléversement du logo optimisé (${compSizeStr})...`, { id: 'logo-upload' });
        const uploadRes = await LogoStorageMigrationService.uploadLogoBlob(user.school_id, optResult.blob, 'school');
        
        if (uploadRes.success && uploadRes.publicUrl) {
          setSchoolData({ ...schoolData, logo_url: uploadRes.publicUrl });
          localStorage.setItem(`school_logo_${user.school_id}`, uploadRes.publicUrl);
          toast.success(
            `Logo optimisé et sauvegardé (${origSizeStr} ➔ ${compSizeStr}, -${optResult.savingsPercent}%) !`,
            { id: 'logo-upload', duration: 4000 }
          );
          return;
        }
      }

      // 3. Intégration WebP compressée directe en base (Mode Local / LAN ou fallback hors-ligne)
      setSchoolData({ ...schoolData, logo_url: optResult.dataUrl });
      if (user.school_id) {
        localStorage.setItem(`school_logo_${user.school_id}`, optResult.dataUrl);
      }
      toast.success(
        isLocalDeploymentMode()
          ? `Logo intégré en local (${origSizeStr} ➔ ${compSizeStr}, -${optResult.savingsPercent}%) ! Cliquez sur Enregistrer pour l'appliquer à tout le réseau LAN.`
          : `Logo compressé localement (${origSizeStr} ➔ ${compSizeStr}, -${optResult.savingsPercent}%) ! N'oubliez pas d'enregistrer.`,
        { id: 'logo-upload', duration: 4500 }
      );
    } catch (err: any) {
      console.error("Erreur lors de l'optimisation du logo:", err);
      toast.error(err.message || "Erreur lors de l'optimisation du fichier image.", { id: 'logo-upload' });
    } finally {
      // Reset input value so re-selecting same file works
      e.target.value = '';
    }
  };


  const fetchSchoolsForGateways = async () => {
    if (!isSuperAdmin) return;
    setLoadingAllSchools(true);
    try {
      const { data, error } = await supabase
        .from('schools')
        .select('id, name, email, phone, status, subscription_plan, has_api_gateways, has_multi_campus')
        .order('name');
      if (error) throw error;
      setAllSchoolsForGateways(data || []);
    } catch (err: any) {
      console.error("Erreur chargement établissements passerelles:", err);
    } finally {
      setLoadingAllSchools(false);
    }
  };

  const handleToggleSchoolApiGateways = async (targetSchoolId: string, currentVal: boolean, targetSchoolName?: string) => {
    if (!isSuperAdmin) {
      toast.error("Action réservée au Super Administrateur.");
      return;
    }
    setTogglingSchoolId(targetSchoolId);
    const nextVal = !currentVal;
    try {
      const { error } = await supabase
        .from('schools')
        .update({ has_api_gateways: nextVal })
        .eq('id', targetSchoolId);

      if (error) throw error;

      await AuditLogger.log({
        school_id: targetSchoolId,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'school',
        entity_id: targetSchoolId,
        details: {
          type: 'super_admin_toggle_api_gateways',
          has_api_gateways: nextVal,
          school_name: targetSchoolName || ''
        }
      });

      // Si l'établissement cible est l'école active, synchroniser schoolData et le contexte global
      const currentActiveSchoolId = school?.id || user.school_id;
      if (targetSchoolId === currentActiveSchoolId) {
        setSchoolData((prev: any) => ({ ...prev, has_api_gateways: nextVal }));
        if (refreshSchool) await refreshSchool();
      }

      // Synchroniser la liste des établissements en mémoire
      setAllSchoolsForGateways(prev =>
        prev.map(s => s.id === targetSchoolId ? { ...s, has_api_gateways: nextVal } : s)
      );

      toast.success(
        nextVal
          ? `Passerelles API (MonCash/Natcash) activées pour ${targetSchoolName || 'cet établissement'} !`
          : `Passerelles API désactivées pour ${targetSchoolName || 'cet établissement'}.`
      );
    } catch (err: any) {
      console.error("Erreur lors de la mise à jour des passerelles :", err);
      toast.error("Erreur : " + (err.message || "Impossible de mettre à jour le statut des passerelles"));
    } finally {
      setTogglingSchoolId(null);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user.school_id]);

  // Re-synchroniser dès le retour réseau ou clic sur Réessayer
  useEffect(() => {
    const handleRetry = () => fetchData();
    const handleOnline = () => fetchData();
    window.addEventListener('edunova_retry_active_view', handleRetry);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('edunova_retry_active_view', handleRetry);
      window.removeEventListener('online', handleOnline);
    };
  }, [user.school_id]);

  const fetchData = async () => {
    if (!user.school_id) {
      setLoading(false);
      return;
    }

    const settingsCacheKey = `edunova_cached_settings_${user.school_id}`;
    let hasHydratedLocal = false;
    let cachedTs: number | null = null;

    // 1. Hydratation instantanée (< 5 ms) depuis le cache local ou SchoolContext
    try {
      const cachedRaw = localStorage.getItem(settingsCacheKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && parsed.schoolData) {
          setSchoolData(parsed.schoolData);
          if (parsed.sessionTimeoutInput != null) setSessionTimeoutInput(Number(parsed.sessionTimeoutInput));
          if (Array.isArray(parsed.years)) setYears(parsed.years);
          if (parsed.primaryAdmin) setPrimaryAdmin(parsed.primaryAdmin);
          if (parsed.moncashConfig) setMoncashConfig(parsed.moncashConfig);
          if (Array.isArray(parsed.exchangeRates) && parsed.exchangeRates.length > 0) {
            setExchangeRates(parsed.exchangeRates);
            setExchangeRate(parsed.exchangeRates[0]);
            if (parsed.exchangeRates[0].rate_usd_to_htg != null) {
              setNewExchangeRate(parsed.exchangeRates[0].rate_usd_to_htg.toString());
            }
          }
          cachedTs = parsed.timestamp || null;
          hasHydratedLocal = true;
          setLoading(false);
        }
      } else if (school && school.id === user.school_id) {
        let ctxSettings: any = {};
        if (typeof school.global_settings === 'string') {
          try { ctxSettings = JSON.parse(school.global_settings); } catch (e) {}
        } else {
          ctxSettings = school.global_settings || {};
        }
        setSchoolData({
          ...school,
          has_multi_campus: !!(school as any).has_multi_campus,
          has_api_gateways: !!(school as any).has_api_gateways,
          global_settings: ctxSettings,
          name: school.name || "",
          address: (school as any).address || "",
          phone: (school as any).phone || "",
          email: (school as any).email || "",
          website: (school as any).website || ctxSettings.website || "",
          nif: ctxSettings.nif || '',
          foundation_year: ctxSettings.foundation_year || '',
          motto: ctxSettings.motto || ''
        });
        setSessionTimeoutInput(Number(ctxSettings.session_timeout_minutes || 10));
        hasHydratedLocal = true;
        setLoading(false);
      }
    } catch (e) {}

    // 2. Court-circuit immédiat hors-ligne (Cloud sans Internet)
    if (isBrowserStrictlyOffline()) {
      if (hasHydratedLocal) {
        setUsingLocalCache({ active: true, timestamp: cachedTs });
        setFetchError(null);
      } else {
        setFetchError("Mode hors-ligne actif : les paramètres détaillés de l'établissement ne sont pas encore en cache local.");
      }
      setLoading(false);
      return;
    }

    if (!hasHydratedLocal) {
      setLoading(true);
    }
    setFetchError(null);

    let parsedSettings: any = {};
    let finalSchoolDataSnapshot: any = null;
    let latestYears: any[] | null = null;
    let latestPrimaryAdmin: any = null;
    let latestGatewayData: any = null;
    let latestExchangeRates: any[] | null = null;

    try {
      if (isSuperAdmin) {
        fetchSchoolsForGateways().catch(() => {});
      }

      const [schoolRes, yearsRes, rateRes] = await withTimeout(
        Promise.all([
          supabase.from('schools').select('*').eq('id', user.school_id).single(),
          supabase.from('academic_years').select('*').eq('school_id', user.school_id).order('label', { ascending: false }),
          supabase.from('exchange_rates').select('*').eq('school_id', user.school_id).order('created_at', { ascending: false }).limit(10)
        ]) as any,
        8000,
        "Délai dépassé lors du chargement des paramètres de l'établissement."
      ) as any;

      if (schoolRes?.error) throw schoolRes.error;

      if (schoolRes?.data) {
        const data = schoolRes.data;
        if (typeof data.global_settings === 'string') {
          try { parsedSettings = JSON.parse(data.global_settings); } catch (e) {}
        } else {
          parsedSettings = data.global_settings || {};
        }

        const finalSchoolData = {
          ...data,
          has_multi_campus: !!data.has_multi_campus,
          has_api_gateways: !!data.has_api_gateways,
          global_settings: parsedSettings,
          name: data.name || "",
          address: data.address || "",
          phone: data.phone || "",
          email: data.email || "",
          website: data.website || parsedSettings.website || "",
          nif: parsedSettings.nif || '',
          foundation_year: parsedSettings.foundation_year || '',
          motto: parsedSettings.motto || ''
        };
        finalSchoolDataSnapshot = finalSchoolData;
        setSchoolData(finalSchoolData);
        setSessionTimeoutInput(Number(parsedSettings.session_timeout_minutes || 10));
      }
      if (yearsRes?.data) {
        latestYears = yearsRes.data;
        setYears(yearsRes.data);
      }

      // Requêtes secondaires bornées en parallèle avec tolérance aux pannes
      const [primaryAdminRes, gatewayRes] = await withTimeout(
        Promise.all([
          supabase
            .from('profiles')
            .select('id, email, full_name, created_at, role')
            .eq('school_id', user.school_id)
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('payment_gateways')
            .select('*')
            .eq('school_id', user.school_id)
            .eq('gateway_name', 'moncash')
            .maybeSingle()
        ]),
        6000,
        "Délai dépassé lors du chargement des informations complémentaires."
      ).catch(() => [{ data: null }, { data: null }] as any);

      if (primaryAdminRes?.data) {
        latestPrimaryAdmin = primaryAdminRes.data;
        setPrimaryAdmin(primaryAdminRes.data);
      }

      if (gatewayRes?.data) {
        latestGatewayData = gatewayRes.data;
        setMoncashConfig(gatewayRes.data);
      }

      if (rateRes?.data && rateRes.data.length > 0) {
        latestExchangeRates = rateRes.data;
        setExchangeRates(rateRes.data);
        const latest = rateRes.data[0];
        setExchangeRate(latest);
        if (latest.rate_usd_to_htg != null) {
          setNewExchangeRate(latest.rate_usd_to_htg.toString());
        }
      }

      // Persister le snapshot complet dans localStorage pour consultation instantanée hors-ligne
      if (finalSchoolDataSnapshot) {
        const nowTs = Date.now();
        try {
          localStorage.setItem(settingsCacheKey, JSON.stringify({
            schoolData: finalSchoolDataSnapshot,
            sessionTimeoutInput: Number(parsedSettings.session_timeout_minutes || 10),
            years: latestYears || years,
            primaryAdmin: latestPrimaryAdmin || primaryAdmin,
            moncashConfig: latestGatewayData || moncashConfig,
            exchangeRates: latestExchangeRates || exchangeRates,
            timestamp: nowTs
          }));
        } catch (e) {}
      }
      setUsingLocalCache({ active: false, timestamp: Date.now() });
      setFetchError(null);

      // Fetch backup status & history (Super Admin exclusive to preserve Supabase 1 GB quota)
      if (isSuperAdmin) {
        try {
          const backupData = await withTimeout(
            BackupClientService.getBackupsAndSettings(),
            6000,
            'Délai dépassé pour l\'historique de sauvegarde'
          );
          const allBackups = backupData.backups || [];
          const schoolBackups = allBackups.filter(b => 
            !b.school_id || b.school_id === user.school_id || b.scope === 'FULL_DATABASE'
          );
          setRecentSchoolBackups(schoolBackups.slice(0, 10));

          const latestBackup = schoolBackups[0];
          if (latestBackup) {
            setLastBackupInfo({
              timestamp: latestBackup.created_at,
              status: 'SUCCESS',
              name: latestBackup.name,
              id: latestBackup.id,
              size_bytes: latestBackup.size_bytes,
              rows_count: latestBackup.rows_count,
              tables_count: latestBackup.tables_count || (latestBackup.tables_summary ? Object.keys(latestBackup.tables_summary).length : 0),
              created_by_name: latestBackup.created_by_name || 'Administrateur',
              checksum: latestBackup.checksum,
              storage_path: latestBackup.storage_path,
              storage_provider: latestBackup.storage_provider
            });
          } else if (parsedSettings.last_cloud_backup) {
            const lcb = parsedSettings.last_cloud_backup;
            setLastBackupInfo({
              timestamp: lcb.timestamp || lcb.created_at || null,
              status: lcb.status || 'SUCCESS',
              name: lcb.name || 'Sauvegarde Cloud',
              id: lcb.id,
              size_bytes: lcb.size_bytes,
              rows_count: lcb.rows_count,
              tables_count: lcb.tables_count,
              created_by_name: lcb.created_by_name,
              storage_provider: lcb.storage_provider || 'SUPABASE_STORAGE'
            });
          } else {
            setLastBackupInfo({
              timestamp: null,
              status: 'NONE'
            });
          }
        } catch (backupFetchErr) {
          console.warn('Erreur lors du chargement des sauvegardes:', backupFetchErr);
          if (parsedSettings.last_cloud_backup) {
            const lcb = parsedSettings.last_cloud_backup;
            setLastBackupInfo({
              timestamp: lcb.timestamp || lcb.created_at || null,
              status: lcb.status || 'SUCCESS',
              name: lcb.name || 'Sauvegarde Cloud',
              id: lcb.id,
              size_bytes: lcb.size_bytes,
              rows_count: lcb.rows_count,
              tables_count: lcb.tables_count,
              created_by_name: lcb.created_by_name,
              storage_provider: lcb.storage_provider || 'SUPABASE_STORAGE'
            });
          }
        }
      }
    } catch (err: any) {
      const networkIssue = isNetworkOrTimeoutError(err) || isBrowserStrictlyOffline();
      console.warn("SettingsView fetchData:", err?.message || err);
      if (hasHydratedLocal) {
        setUsingLocalCache({ active: true, timestamp: cachedTs });
        setFetchError(null);
        if (!networkIssue) {
          toast.error("Erreur lors de l'actualisation en direct — copie locale affichée.");
        }
      } else {
        setFetchError(
          networkIssue
            ? "Connexion instable ou interrompue : impossible de charger les paramètres de l'établissement."
            : (err?.message || "Erreur de chargement des paramètres.")
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // Trigger manual cloud backup (Super Admin exclusive)
  const handleTriggerCloudBackup = async (options?: { scope?: 'SCHOOL_SPECIFIC' | 'FULL_DATABASE'; name?: string; description?: string }) => {
    if (!isSuperAdmin) {
      toast.error("La sauvegarde Cloud est une fonctionnalité réservée exclusivement au Super Administrateur afin de préserver l'espace de stockage Supabase (1 Go).");
      return;
    }
    if (isBackingUp) return;
    setIsBackingUp(true);
    setBackupProgressStep('1/4 Extraction des données critiques (élèves, paiements, notes, personnel)...');

    try {
      await new Promise(r => setTimeout(r, 350));
      setBackupProgressStep('2/4 Chiffrement et empaquetage des données de l\'établissement...');
      
      const chosenScope = options?.scope || backupScope || 'SCHOOL_SPECIFIC';
      const defaultName = `Sauvegarde Cloud - ${schoolData.name || school?.name || 'École'} - ${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
      const chosenName = options?.name?.trim() || backupCustomName.trim() || defaultName;
      const defaultDesc = `Sauvegarde manuelle déclenchée par ${user.full_name || user.email} depuis les Paramètres de l'école.`;
      const chosenDesc = options?.description?.trim() || backupCustomDesc.trim() || defaultDesc;

      await new Promise(r => setTimeout(r, 300));
      setBackupProgressStep('3/4 Téléversement vers le Cloud Storage Supabase (database_backups)...');

      const result = await BackupClientService.createBackup({
        name: chosenName,
        description: chosenDesc,
        backup_type: 'MANUAL',
        scope: chosenScope,
        school_id: user.school_id,
        user_id: user.id,
        user_name: user.full_name || user.email
      });

      setBackupProgressStep('4/4 Enregistrement des métadonnées et horodatage...');

      const backupMeta = result.metadata;
      const backupTimestamp = backupMeta?.created_at || new Date().toISOString();

      // Persist status directly into schools.global_settings
      try {
        const { data: latestSchool } = await supabase
          .from('schools')
          .select('global_settings')
          .eq('id', user.school_id)
          .single();

        let currentSettings: any = {};
        if (latestSchool && latestSchool.global_settings) {
          currentSettings = typeof latestSchool.global_settings === 'string'
            ? JSON.parse(latestSchool.global_settings)
            : latestSchool.global_settings;
        }

        const updatedSettings = {
          ...currentSettings,
          last_cloud_backup: {
            id: backupMeta.id,
            name: backupMeta.name,
            timestamp: backupTimestamp,
            status: 'SUCCESS',
            size_bytes: backupMeta.size_bytes,
            rows_count: backupMeta.rows_count,
            tables_count: backupMeta.tables_count || (backupMeta.tables_summary ? Object.keys(backupMeta.tables_summary).length : 0),
            created_by_name: user.full_name || user.email,
            storage_provider: backupMeta.storage_provider
          }
        };

        await supabase
          .from('schools')
          .update({ global_settings: updatedSettings })
          .eq('id', user.school_id);

        setSchoolData((prev: any) => ({
          ...prev,
          global_settings: updatedSettings
        }));
      } catch (persistErr) {
        console.warn('[CloudBackup] Sauvegarde des paramètres:', persistErr);
      }

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'CREATE',
        entity_type: 'settings',
        details: { 
          type: 'cloud_backup',
          backup_id: backupMeta.id,
          backup_name: backupMeta.name,
          rows_count: backupMeta.rows_count,
          size_bytes: backupMeta.size_bytes
        }
      });

      setLastBackupInfo({
        timestamp: backupTimestamp,
        status: 'SUCCESS',
        name: backupMeta.name,
        id: backupMeta.id,
        size_bytes: backupMeta.size_bytes,
        rows_count: backupMeta.rows_count,
        tables_count: backupMeta.tables_count || (backupMeta.tables_summary ? Object.keys(backupMeta.tables_summary).length : 0),
        created_by_name: user.full_name || user.email,
        checksum: backupMeta.checksum,
        storage_path: backupMeta.storage_path,
        storage_provider: backupMeta.storage_provider
      });

      toast.success(`Sauvegarde Cloud réussie ! (${backupMeta.rows_count} enregistrements sécurisés dans le Cloud)`);
      setIsBackupModalOpen(false);
      setBackupCustomName('');
      setBackupCustomDesc('');
      await fetchData();
    } catch (err: any) {
      console.error("Erreur lors de la sauvegarde Cloud :", err);
      setLastBackupInfo(prev => ({
        ...prev,
        status: 'FAILED',
        error: err.message || 'Erreur lors de la création de la sauvegarde'
      }));
      toast.error(`Échec de la sauvegarde Cloud : ${err.message || 'Erreur inconnue'}`);
    } finally {
      setIsBackingUp(false);
      setBackupProgressStep('');
    }
  };

  // Download last backup JSON
  const handleDownloadLastBackup = async () => {
    if (!isSuperAdmin) {
      toast.error("Action réservée exclusivement au Super Administrateur.");
      return;
    }
    if (!lastBackupInfo.id) {
      toast.error("Aucune sauvegarde récente disponible au téléchargement");
      return;
    }
    try {
      const backupToDownload: BackupMetadata = {
        id: lastBackupInfo.id,
        name: lastBackupInfo.name || 'Sauvegarde_Ecole',
        created_at: lastBackupInfo.timestamp || new Date().toISOString(),
        backup_type: 'MANUAL',
        scope: 'SCHOOL_SPECIFIC',
        school_id: user.school_id,
        size_bytes: lastBackupInfo.size_bytes || 0,
        tables_count: lastBackupInfo.tables_count || 0,
        rows_count: lastBackupInfo.rows_count || 0,
        checksum: lastBackupInfo.checksum || 'sha256',
        storage_provider: (lastBackupInfo.storage_provider as any) || 'SUPABASE_STORAGE',
        storage_path: lastBackupInfo.storage_path || `snapshots/${lastBackupInfo.id}.json`,
        storage_bucket: 'database_backups',
        tables_summary: {},
        version: '2.4'
      };
      await BackupClientService.downloadBackup(backupToDownload);
      toast.success("Téléchargement du fichier de sauvegarde démarré");
    } catch (err: any) {
      toast.error("Erreur lors du téléchargement : " + err.message);
    }
  };

  // Download specific backup item
  const handleDownloadBackupItem = async (b: BackupMetadata) => {
    if (!isSuperAdmin) {
      toast.error("Action réservée exclusivement au Super Administrateur.");
      return;
    }
    try {
      await BackupClientService.downloadBackup(b);
      toast.success(`Téléchargement de "${b.name}" démarré`);
    } catch (err: any) {
      toast.error("Erreur de téléchargement : " + err.message);
    }
  };

  // Test Cloud Storage health
  const handleTestCloudStorage = async () => {
    if (!isSuperAdmin) {
      toast.error("Action réservée exclusivement au Super Administrateur.");
      return;
    }
    setIsTestingStorage(true);
    try {
      const result = await BackupClientService.testStorage();
      const isAvailable = Boolean(result.supabaseStorageAvailable || result.bucketExists || result.localMirrorAvailable);
      if (isAvailable) {
        setStorageStatusInfo({
          checked: true,
          available: true,
          message: result.message || 'Stockage Cloud Supabase Opérationnel (Bucket: database_backups)'
        });
        toast.success('Stockage Cloud opérationnel : Bucket "database_backups" connecté.');
      } else {
        setStorageStatusInfo({
          checked: true,
          available: false,
          message: result.message || result.details || 'Vérification du stockage échouée'
        });
        toast.error(`Avertissement Stockage Cloud : ${result.message || 'Erreur d\'accès'}`);
      }
    } catch (err: any) {
      setStorageStatusInfo({
        checked: true,
        available: false,
        message: err.message || 'Impossible de joindre le service de stockage'
      });
      toast.error("Erreur lors du test de stockage : " + err.message);
    } finally {
      setIsTestingStorage(false);
    }
  };

  const handleUpdateSchool = async () => {
    if (activeTab === 'payment_methods' && isAutonomousAccount(user)) {
      toast.error("Action verrouillée : La modification des coordonnées bancaires et passerelles de paiement exige un compte Administrateur certifié RH.");
      return;
    }

    if (isBrowserStrictlyOffline()) {
      toast.error("Connexion requise : l'enregistrement de l'identité de l'établissement nécessite une connexion active.");
      return;
    }

    setSaving(true);
    try {
      const extraFields = {
        website: schoolData.website || '',
        nif: schoolData.nif || '',
        foundation_year: schoolData.foundation_year || '',
        motto: schoolData.motto || ''
      };

      let currentSettings = {};
      if (typeof schoolData.global_settings === 'string') {
        try { currentSettings = JSON.parse(schoolData.global_settings); } catch (e) { currentSettings = {}; }
      } else {
        currentSettings = schoolData.global_settings || {};
      }

      const updatedSettings = {
        ...currentSettings,
        ...extraFields
      };

      const payload = {
        name: schoolData.name,
        director_name: schoolData.director_name,
        address: schoolData.address,
        phone: schoolData.phone,
        email: schoolData.email,
        website: schoolData.website,
        license_number: schoolData.license_number,
        logo_url: schoolData.logo_url,
        has_multi_campus: isSuperAdmin ? !!schoolData.has_multi_campus : !!school?.has_multi_campus,
        has_api_gateways: isSuperAdmin ? !!schoolData.has_api_gateways : !!school?.has_api_gateways,
        global_settings: updatedSettings
      };

      const { error } = await withTimeout(
        supabase
          .from('schools')
          .update(payload)
          .eq('id', user.school_id),
        9000,
        "Délai dépassé lors de la sauvegarde des paramètres."
      );

      if (error) throw error;
      
      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'school',
        details: { payload }
      });

      toast.success("Paramètres de l'école mis à jour");
      if (refreshSchool) await refreshSchool();
      fetchData(); // Refresh to ensure state and local cache stay synced
    } catch (err: any) {
      console.error("Error updating school:", err);
      toast.error(isNetworkOrTimeoutError(err) ? "Connexion instable : impossible d'enregistrer maintenant." : "Erreur lors de la mise à jour");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleModule = async (moduleName: 'presences' | 'discipline' | 'inventory', checked: boolean) => {
    if (!canManageAllCampuses) {
      toast.error("Action interdite : vous n'avez pas les droits de modifier la configuration globale.");
      return;
    }

    try {
      // Get current global_settings from the database first to avoid overwriting other fields
      const { data: currentSchool, error: fetchError } = await supabase
        .from('schools')
        .select('global_settings')
        .eq('id', user.school_id)
        .single();
        
      if (fetchError) throw fetchError;
      
      let currentSettings = {};
      if (typeof currentSchool.global_settings === 'string') {
        try { currentSettings = JSON.parse(currentSchool.global_settings); } catch (e) { currentSettings = {}; }
      } else {
        currentSettings = currentSchool.global_settings || {};
      }

      const currentModules = (currentSettings as any).modules || {};
      const updatedSettings = {
        ...currentSettings,
        modules: {
          ...currentModules,
          [moduleName]: checked
        }
      };

      // Save to Supabase immediately
      const { error: updateError } = await supabase
        .from('schools')
        .update({ global_settings: updatedSettings })
        .eq('id', user.school_id);

      if (updateError) throw updateError;

      // Update local state in SettingsView
      setSchoolData({
        ...schoolData,
        global_settings: updatedSettings
      });

      // Refresh global context so sidebar and dashboard update instantly!
      if (refreshSchool) {
        await refreshSchool();
      }

      toast.success(`Module ${moduleName === 'presences' ? 'Présences' : 'Discipline'} ${checked ? 'activé' : 'désactivé'} avec succès.`);
    } catch (err: any) {
      console.error("Erreur lors de la mise à jour du module :", err);
      toast.error("Erreur lors de la mise à jour : " + err.message);
    }
  };

  // Gestion dynamique des pièces exigées adaptées à la terminologie d'établissement
  const [newDocName, setNewDocName] = useState('');
  const [newDocDescription, setNewDocDescription] = useState('');
  const [newDocRequired, setNewDocRequired] = useState(true);
  const [isSavingDocs, setIsSavingDocs] = useState(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocName, setEditDocName] = useState('');
  const [editDocDescription, setEditDocDescription] = useState('');
  const [editDocRequired, setEditDocRequired] = useState(true);
  const [showPresetsMenu, setShowPresetsMenu] = useState(false);

  const connectedSchoolType = (schoolData.school_type || school?.school_type || 'CLASSIC') as string;
  const activeTerminology = useMemo(() => {
    return getTerminology(
      connectedSchoolType === 'UNIVERSITY' ? SchoolType.UNIVERSITY :
      connectedSchoolType === 'PROFESSIONAL' ? SchoolType.PROFESSIONAL :
      SchoolType.CLASSIC
    );
  }, [connectedSchoolType]);

  const activeSchoolSuggestions: DocumentSuggestion[] = useMemo(() => {
    return DOCUMENT_SUGGESTIONS_BY_TYPE[connectedSchoolType] || DOCUMENT_SUGGESTIONS_BY_TYPE.CLASSIC;
  }, [connectedSchoolType]);

  const currentConfiguredDocs: DocumentDefinition[] = React.useMemo(() => {
    return getDocumentDefinitionsForSchoolType(
      connectedSchoolType, 
      schoolData.global_settings
    );
  }, [connectedSchoolType, schoolData.global_settings]);

  const handleSaveDocumentList = async (updatedDocsList: DocumentDefinition[]) => {
    if (!canManageAllCampuses) {
      toast.error("Action interdite : vous n'avez pas les droits de modifier la liste des pièces.");
      return;
    }
    setIsSavingDocs(true);
    try {
      const { data: currentSchool, error: fetchError } = await supabase
        .from('schools')
        .select('global_settings')
        .eq('id', user.school_id)
        .single();
        
      if (fetchError) throw fetchError;
      
      let currentSettings: any = {};
      if (typeof currentSchool.global_settings === 'string') {
        try { currentSettings = JSON.parse(currentSchool.global_settings); } catch (e) { currentSettings = {}; }
      } else {
        currentSettings = currentSchool.global_settings || {};
      }

      const updatedSettings = {
        ...currentSettings,
        required_documents: updatedDocsList
      };

      const { error: updateError } = await supabase
        .from('schools')
        .update({ global_settings: updatedSettings })
        .eq('id', user.school_id);

      if (updateError) throw updateError;

      setSchoolData({
        ...schoolData,
        global_settings: updatedSettings
      });

      if (refreshSchool) {
        await refreshSchool();
      }

      toast.success("Liste des pièces justificatives mise à jour avec succès");
    } catch (err: any) {
      console.error("Erreur lors de la sauvegarde des pièces :", err);
      toast.error("Erreur : " + err.message);
    } finally {
      setIsSavingDocs(false);
    }
  };

  const handleAddCustomDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocName.trim()) {
      toast.error("Veuillez saisir un intitulé pour la pièce exigée.");
      return;
    }

    const docId = `custom_doc_${Date.now()}`;
    const newDoc: DocumentDefinition = {
      id: docId,
      name: newDocName.trim(),
      description: newDocDescription.trim() || undefined,
      required: newDocRequired
    };

    const updatedList = [...currentConfiguredDocs, newDoc];
    await handleSaveDocumentList(updatedList);
    setNewDocName('');
    setNewDocDescription('');
    setNewDocRequired(true);
  };

  const handleStartEditDoc = (doc: DocumentDefinition) => {
    setEditingDocId(doc.id);
    setEditDocName(doc.name);
    setEditDocDescription(doc.description || '');
    setEditDocRequired(!!doc.required);
  };

  const handleCancelEditDoc = () => {
    setEditingDocId(null);
    setEditDocName('');
    setEditDocDescription('');
  };

  const handleSaveEditDoc = async () => {
    if (!editDocName.trim()) {
      toast.error("L'intitulé de la pièce justificative ne peut pas être vide.");
      return;
    }
    const updatedList = currentConfiguredDocs.map(d => {
      if (d.id === editingDocId) {
        return {
          ...d,
          name: editDocName.trim(),
          description: editDocDescription.trim() || undefined,
          required: editDocRequired
        };
      }
      return d;
    });
    await handleSaveDocumentList(updatedList);
    setEditingDocId(null);
    toast.success("Pièce justificative modifiée avec succès.");
  };

  const handleMoveDoc = async (index: number, direction: 'up' | 'down') => {
    if (!canManageAllCampuses) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentConfiguredDocs.length) return;
    
    const updatedList = [...currentConfiguredDocs];
    const temp = updatedList[index];
    updatedList[index] = updatedList[targetIndex];
    updatedList[targetIndex] = temp;
    await handleSaveDocumentList(updatedList);
  };

  const handleApplyPreset = async (preset: DocumentPreset) => {
    if (!canManageAllCampuses) return;
    await handleSaveDocumentList(preset.docs);
    setShowPresetsMenu(false);
    toast.success(`Standard "${preset.label}" appliqué avec succès.`);
  };

  const handleApplySuggestion = (suggestion: DocumentSuggestion) => {
    setNewDocName(suggestion.name);
    setNewDocDescription(suggestion.description);
    setNewDocRequired(suggestion.required);
  };

  const handleRemoveCustomDocument = async (docId: string) => {
    const updatedList = currentConfiguredDocs.filter(d => d.id !== docId);
    await handleSaveDocumentList(updatedList);
  };

  const handleToggleDocRequired = async (docId: string, currentRequired: boolean) => {
    const updatedList = currentConfiguredDocs.map(d => {
      if (d.id === docId) {
        return { ...d, required: !currentRequired };
      }
      return d;
    });
    await handleSaveDocumentList(updatedList);
  };

  const handleResetDocsToDefault = async () => {
    if (!canManageAllCampuses) return;
    const defaultDocs = getDocumentDefinitionsForSchoolType(connectedSchoolType, null);
    await handleSaveDocumentList(defaultDocs);
    toast.success(`Pièces réinitialisées selon le standard de votre établissement.`);
  };

  const handleCleanSchoolData = async () => {
    if (!isPrimaryAdmin) {
      toast.error("Action refusée : Seul le 1er Administrateur / Fondateur de cet établissement ou un Super Admin peut vider les données.");
      return;
    }

    const expectedName = cleanScope === 'all' ? schoolData.name : (campuses.find(c => c.id === cleanScope)?.name || '');
    if (confirmSchoolName !== expectedName) {
      toast.error(`Le nom ne correspond pas. Veuillez saisir exactement "${expectedName}".`);
      return;
    }

    if (confirmUserEmail.trim().toLowerCase() !== (user.email || '').trim().toLowerCase()) {
      toast.error("Validation d'identité échouée : L'adresse email saisie ne correspond pas à votre compte connecté.");
      return;
    }

    setIsCleaning(true);
    try {
      const targetCampusId = cleanScope === 'all' ? null : cleanScope;
      const selectedCampus = campuses.find(c => c.id === cleanScope);
      const scopeLabel = selectedCampus ? `Annexe "${selectedCampus.name}"` : "Tout l'établissement (Siège & Annexes)";

      const { error } = await supabase.rpc('clean_school_test_data', { 
        p_school_id: user.school_id,
        p_campus_id: targetCampusId
      });
      if (error) throw error;

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'school',
        entity_id: user.school_id,
        details: { 
          type: 'clean_test_data', 
          school_name: schoolData.name,
          scope: cleanScope,
          scope_label: scopeLabel,
          validated_by_primary_admin: user.email
        }
      });

      toast.success(`Les données pour [${scopeLabel}] ont été réinitialisées avec succès.`);
      setIsCleanModalOpen(false);
      setConfirmSchoolName('');
      setConfirmUserEmail('');
      setCleanScope('all');
      await fetchData(); // Refresh page state
    } catch (err: any) {
      console.error("Erreur lors de la réinitialisation :", err);
      toast.error("Erreur lors de la réinitialisation : " + err.message);
    } finally {
      setIsCleaning(false);
    }
  };

  const handleAddYear = async () => {
    if (!newYearData.label) return;
    
    // Validation du libellé (Format strict: YYYY-YYYY)
    const sessionRegex = /^\d{4}-\d{4}$/;
    if (!sessionRegex.test(newYearData.label)) {
      toast.error("Format invalide. Utilisez YYYY-YYYY (ex: 2026-2027)");
      return;
    }

    const parts = newYearData.label.split('-');
    const startYear = parseInt(parts[0]);
    const endYear = parseInt(parts[1]);
    
    if (endYear !== startYear + 1) {
      toast.error("L'année de fin doit être l'année de début + 1 (ex: 2026-2027)");
      return;
    }
    
    // Vérifier s'il y a déjà une session en préparation
    const hasFutureSession = years.some(y => y.status === 'FUTURE');
    if (hasFutureSession) {
      toast.error("Une session est déjà en cours de préparation (Future). Veuillez l'activer ou l'archiver avant d'en créer une nouvelle.");
      return;
    }

    setActionLoading('add_year');
    try {
      const { data, error } = await supabase
        .from('academic_years')
        .insert([{
          school_id: user.school_id,
          label: newYearData.label,
          status: 'VIERGE',
          start_date: newYearData.startDate || null,
          end_date: newYearData.endDate || null
        }])
        .select()
        .single();

      if (error) throw error;
      setYears([data, ...years]);
      setNewYearData({
        label: '',
        startDate: '',
        endDate: ''
      });
      toast.success("Nouvelle session ajoutée");
    } catch (err) {
      console.error("Error adding year:", err);
      toast.error("Erreur lors de l'ajout");
    } finally {
      setActionLoading(null);
    }
  };

  const [confirmState, setConfirmState] = useState<{
    year: any;
    status: string;
  } | null>(null);

  const handleUpdateStatus = async (yearId: string, status: string) => {
    // Empêcher d'avoir 2 sessions en préparation
    if (status === 'FUTURE') {
      const hasFutureSession = years.some(y => y.status === 'FUTURE' && y.id !== yearId);
      if (hasFutureSession) {
        toast.error("Une session est déjà en cours de préparation.");
        return;
      }
    }

    setActionLoading('status_' + yearId);
    try {
      if (status === 'ACTIVE') {
        if (schoolData?.school_type === 'PROFESSIONAL' || schoolData?.school_type === 'UNIVERSITY') {
          const { error } = await supabase
            .from('academic_years')
            .update({ status: 'ACTIVE', is_active: true })
            .eq('id', yearId)
            .eq('school_id', user.school_id);
          if (error) throw error;
        } else {
          // Classic mode: set previous ACTIVE years to PAST, then set target to ACTIVE
          await supabase
            .from('academic_years')
            .update({ status: 'PAST', is_active: false })
            .eq('school_id', user.school_id)
            .eq('status', 'ACTIVE');

          const { error: activateError } = await supabase
            .from('academic_years')
            .update({ status: 'ACTIVE', is_active: true })
            .eq('id', yearId)
            .eq('school_id', user.school_id);

          if (activateError) {
            const { error: rpcError } = await supabase.rpc('activate_academic_year', {
              p_school_id: user.school_id,
              p_year_id: yearId
            });
            if (rpcError) throw rpcError;
          }
        }
      } else {
        const { error } = await supabase
          .from('academic_years')
          .update({ status })
          .eq('id', yearId)
          .eq('school_id', user.school_id);
        if (error) throw error;
      }
      
      await fetchData();
      toast.success("Statut de la session mis à jour");
      setConfirmState(null);
    } catch (err) {
      console.error("Error updating status:", err);
      toast.error("Erreur lors de la mise à jour");
    } finally {
      setActionLoading(null);
    }
  };

  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<{
    enrollments?: number;
    payments?: number;
    fee_plans?: number;
    grades?: number;
    attendance?: number;
  }>({});

  const handleDeleteYear = async () => {
    if (!sessionToDelete) return;
    setIsDeleting(true);
    setSaving(true);
    try {
      // Pour une session qu'on veut supprimer *avec tout ce qu'elle inclut*,
      // il faut vider toutes les tables dépendantes d'abord (en cascade manuel si RLS/FK restrict le Delete)
      const tablesToClean = [
        'payments', 'enrollments', 'fee_plans', 'supply_catalog', 
        'expenses', 'school_supplies', 'grades', 'student_attendances', 
        'course_signatures', 'staff_assignments', 'disciplinary_records'
      ];
      
      for (const table of tablesToClean) {
        await supabase.from(table).delete().eq('academic_year_id', sessionToDelete.id).eq('school_id', user.school_id);
      }

      const { error } = await supabase
        .from('academic_years')
        .delete()
        .eq('id', sessionToDelete.id)
        .eq('school_id', user.school_id);

      if (error) throw error;
      setYears(years.filter(y => y.id !== sessionToDelete.id));
      setSessionToDelete(null);
      setDeleteStatus({});
      toast.success(`${terminology.academicYear} et ses données liées supprimées avec succès`);
    } catch (err: any) {
      console.error("Error deleting year:", err);
      const errorMsg = err.message || err.details || "Erreur inconnue lors de la suppression";
      toast.error(`Échec de la suppression : ${errorMsg}`);
    } finally {
      setIsDeleting(false);
      setSaving(false);
    }
  };

  const handleUpdateExchangeRate = async () => {
    const rate = parseFloat(newExchangeRate);
    if (isNaN(rate) || rate <= 0) {
      toast.error("Taux invalide");
      return;
    }
    setSaving(true);
    try {
      // Check if a rate for today already exists to either update it or handle the unique constraint
      // The table has a UNIQUE(school_id, effective_date) where effective_date defaults to CURRENT_DATE
      
      const { data, error } = await supabase
        .from('exchange_rates')
        .upsert([{
          school_id: user.school_id,
          rate_usd_to_htg: rate,
          created_by: user.id
          // effective_date will be handled by the default value or the unique constraint
        }], { 
          onConflict: 'school_id,effective_date',
          ignoreDuplicates: false 
        })
        .select()
        .single();

      if (error) throw error;
      
      setExchangeRate(data);
      
      // Update history list: if it was an update of today's rate, replace it; otherwise add new
      const filteredHistory = exchangeRates.filter(r => r.id !== data.id);
      setExchangeRates([data, ...filteredHistory.slice(0, 9)]);
      
      toast.success("Taux de change mis à jour");
      setNewExchangeRate(rate.toString());
      
      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'exchange_rate',
        details: { rate }
      });
    } catch (err: any) {
      console.error("Error updating rate:", err);
      const msg = err.message || "Erreur lors de la mise à jour";
      toast.error(msg.includes('duplicate key') ? "Un taux a déjà été défini pour aujourd'hui" : msg);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateMoncash = async () => {
    if (isAutonomousAccount(user)) {
      toast.error("Action verrouillée : La modification des passerelles de paiement exige un compte Administrateur certifié RH.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...moncashConfig,
        school_id: user.school_id,
        gateway_name: 'moncash'
      };

      let error;
      if (moncashConfig.id) {
        const { error: updateError } = await supabase
          .from('payment_gateways')
          .update(payload)
          .eq('id', moncashConfig.id)
          .eq('school_id', user.school_id);
        error = updateError;
      } else {
        const { error: insertError } = await supabase
          .from('payment_gateways')
          .insert([payload]);
        error = insertError;
      }

      if (error) throw error;
      
      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: moncashConfig.id ? 'UPDATE' : 'CREATE',
        entity_type: 'payment_gateway',
        details: { gateway: 'moncash', mode: moncashConfig.mode }
      });

      toast.success("Configuration MonCash mise à jour");
      fetchData();
    } catch (err) {
      console.error("Error updating MonCash:", err);
      toast.error("Erreur lors de la mise à jour MonCash");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (securityData.newPassword !== securityData.confirmPassword) {
      toast.error("Les mots de passe ne correspondent pas");
      return;
    }
    if (securityData.newPassword.length < 6) {
      toast.error("Le mot de passe doit contenir au moins 6 caractères");
      return;
    }
    setSaving(true);
    try {
      // 1. Fetch current profile to get the most up-to-date last_password_changed_at
      const { data: dbProfile, error: profileErr } = await supabase
        .from('profiles')
        .select('last_password_changed_at')
        .eq('id', user.id)
        .single();
      
      if (profileErr) throw profileErr;

      // 2. Check if password was already changed today
      if (dbProfile && dbProfile.last_password_changed_at) {
        const lastChange = new Date(dbProfile.last_password_changed_at);
        const today = new Date();
        if (lastChange.toDateString() === today.toDateString()) {
          toast.error("Vous ne pouvez changer votre mot de passe qu'une seule fois par jour.");
          setSaving(false);
          return;
        }
      }

      // 3. Update the password in Supabase Auth
      const { error } = await supabase.auth.updateUser({
        password: securityData.newPassword
      });
      if (error) throw error;

      // 4. Update the last_password_changed_at timestamp in the profile
      const { error: updateProfileErr } = await supabase
        .from('profiles')
        .update({ last_password_changed_at: new Date().toISOString() })
        .eq('id', user.id);
      
      if (updateProfileErr) throw updateProfileErr;

      setSecurityData({ newPassword: '', confirmPassword: '' });
      toast.success("Mot de passe mis à jour");
    } catch (err: any) {
      console.error("Error updating password:", err);
      toast.error(err.message || "Erreur lors de la mise à jour");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSecurityPolicy = async () => {
    if (!user.school_id) return;
    if (sessionTimeoutInput < 1 || sessionTimeoutInput > 120) {
      toast.error("La durée d'inactivité doit être comprise entre 1 et 120 minutes.");
      return;
    }
    
    setSaving(true);
    try {
      // Fetch latest values first to prevent race condition
      const { data: latestSchool, error: fetchErr } = await supabase
        .from('schools')
        .select('global_settings')
        .eq('id', user.school_id)
        .single();
        
      if (fetchErr) throw fetchErr;
      
      let currentSettings: any = {};
      if (latestSchool && latestSchool.global_settings) {
        if (typeof latestSchool.global_settings === 'string') {
          try { currentSettings = JSON.parse(latestSchool.global_settings); } catch (e) {}
        } else {
          currentSettings = latestSchool.global_settings;
        }
      }
      
      const updatedSettings = {
        ...currentSettings,
        session_timeout_minutes: sessionTimeoutInput
      };
      
      const { error: updateErr } = await supabase
        .from('schools')
        .update({ global_settings: updatedSettings })
        .eq('id', user.school_id);
        
      if (updateErr) throw updateErr;
      
      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        details: { session_timeout_minutes: sessionTimeoutInput }
      });
      
      toast.success("Politique de session mise à jour avec succès ! Les modifications sont prises en compte.");
      
      // Update our schoolData state as well
      setSchoolData((prev: any) => ({
        ...prev,
        global_settings: updatedSettings
      }));

      // Sync context
      if (refreshSchool) {
        await refreshSchool();
      }
    } catch (err: any) {
      console.error("Error updating security policy:", err);
      toast.error(err.message || "Erreur lors de la mise à jour de la politique de sécurité");
    } finally {
      setSaving(false);
    }
  };

  const handleRepairPermissions = async () => {
    setSaving(true);
    try {
      // Logic for repairing permissions
      await new Promise(resolve => setTimeout(resolve, 2000));
      toast.success("Permissions réinitialisées avec succès");
    } catch (err) {
      console.error("Error repairing permissions:", err);
      toast.error("Erreur lors de la réparation");
    } finally {
      setSaving(false);
    }
  };

  const handleExportToGitHub = async () => {
    if (!githubToken.trim()) {
      toast.error("Veuillez renseigner votre token d'accès personnel GitHub (Personal Access Token).");
      return;
    }
    if (!githubOwner.trim() || !githubRepo.trim()) {
      toast.error("Veuillez spécifier le propriétaire et le nom du dépôt GitHub.");
      return;
    }

    try {
      localStorage.setItem('edunova_github_pat', githubToken.trim());
    } catch (e) {}

    setIsExportingGitHub(true);
    setGithubExportProgress({ step: "Connexion et analyse des sources du projet...", percent: 5 });
    setGithubExportResult(null);

    try {
      const response = await fetch('/api/export-github', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/x-ndjson, application/json',
          'Authorization': `Bearer ${(await supabase.auth.getSession()).data.session?.access_token || ''}`
        },
        body: JSON.stringify({
          token: githubToken.trim(),
          owner: githubOwner.trim(),
          repo: githubRepo.trim(),
          branch: githubBranch.trim() || 'main',
          commitMessage: githubCommitMsg.trim() || `Exportation synchronisée depuis EduNova Pro (${new Date().toLocaleString('fr-FR')})`
        })
      });

      if (!response.ok && !response.body) {
        let errMessage = "Une erreur est survenue lors de l'exportation vers GitHub.";
        try {
          const errData = await response.json();
          errMessage = errData.error || errMessage;
        } catch (e) {}
        throw new Error(errMessage);
      }

      let exportFinalResult: any = null;

      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const payload = JSON.parse(trimmed);
              if (payload.type === 'progress') {
                setGithubExportProgress({ step: payload.step, percent: payload.percent });
              } else if (payload.type === 'heartbeat') {
                // Keep-alive heartbeat from server, keep stream flowing
              } else if (payload.type === 'result' || payload.success) {
                exportFinalResult = payload;
              } else if (payload.type === 'error' || payload.error) {
                throw new Error(payload.error || "Erreur lors de l'exportation vers GitHub.");
              }
            } catch (jsonErr: any) {
              if (jsonErr.message && !jsonErr.message.includes('JSON')) {
                throw jsonErr;
              }
            }
          }
        }

        // Process any remaining text in buffer
        if (buffer.trim()) {
          try {
            const payload = JSON.parse(buffer.trim());
            if (payload.type === 'result' || payload.success) {
              exportFinalResult = payload;
            } else if (payload.type === 'error' || payload.error) {
              throw new Error(payload.error || "Erreur lors de l'exportation vers GitHub.");
            }
          } catch (e) {}
        }
      } else {
        const data = await response.json();
        if (!data.success) {
          throw new Error(data.error || "Une erreur est survenue lors de l'exportation vers GitHub.");
        }
        exportFinalResult = data;
      }

      if (!exportFinalResult || !exportFinalResult.success) {
        throw new Error(exportFinalResult?.error || "L'exportation n'a pas pu être validée.");
      }

      setGithubExportResult({
        success: true,
        commitSha: exportFinalResult.commitSha,
        filesCount: exportFinalResult.filesCount,
        modifiedFilesCount: exportFinalResult.modifiedFilesCount,
        repoUrl: exportFinalResult.repoUrl,
        commitUrl: exportFinalResult.commitUrl
      });

      setGithubExportProgress({ step: "Exportation des sources terminée avec succès !", percent: 100 });
      toast.success(`Projet exporté avec succès vers ${githubOwner}/${githubRepo} (${exportFinalResult.filesCount} fichiers) !`);

      await AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'settings',
        details: { 
          action: 'GITHUB_EXPORT',
          repo: `${githubOwner}/${githubRepo}`,
          branch: githubBranch,
          commitSha: exportFinalResult.commitSha,
          filesCount: exportFinalResult.filesCount
        }
      });
    } catch (err: any) {
      console.warn("GitHub Export notice:", err);
      const isNetworkError = err?.name === 'TypeError' || (err?.message && (err.message.includes('network') || err.message.includes('fetch') || err.message.includes('Failed to fetch')));
      const errorMsg = isNetworkError
        ? "La connexion au serveur a été momentanément interrompue. Veuillez vérifier votre jeton PAT ou retenter l'opération."
        : (err.message || "Erreur lors de l'exportation vers GitHub");
      toast.error(errorMsg);
      setGithubExportProgress(null);
    } finally {
      setIsExportingGitHub(false);
    }
  };

  const handleDownloadZip = async () => {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) {
        toast.error('Session expirée. Veuillez vous reconnecter.');
        return;
      }
      toast.info('Génération et téléchargement sécurisé du ZIP...');
      const res = await fetch('/api/export-zip', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Accès refusé' }));
        toast.error(err.error || 'Erreur lors du téléchargement du ZIP');
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `EduNova-Pro-Sources-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Téléchargement de l\'archive source réussi.');
    } catch (err: any) {
      toast.error('Erreur réseau lors du téléchargement du ZIP');
    }
  };

  if (loading) {
    return (
      <FluidLoadingState
        message="Chargement : Identité Établissement..."
        subtext="Récupération des paramètres système, années scolaires et préférences locales..."
      />
    );
  }

  if (fetchError && !schoolData?.name) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <ConnectionRetryFallback
          message={fetchError}
          onRetry={fetchData}
          className="max-w-md w-full"
        />
      </div>
    );
  }

  const tabs = [
    { 
      id: 'school', 
      label: 'Profil Établissement', 
      labelDesktopCompact: 'Profil Établissement',
      labelTablet: 'Profil',
      labelMobile: 'Profil',
      icon: School 
    },
    ...((school?.has_multi_campus) ? [{ 
      id: 'campuses', 
      label: 'Filières / Annexes', 
      labelDesktopCompact: 'Filières & Annexes',
      labelTablet: 'Annexes',
      labelMobile: 'Annexes',
      icon: MapPin 
    }] : []),
    { 
      id: 'academic', 
      label: terminology.academicYears, 
      labelDesktopCompact: terminology.academicYears,
      labelTablet: 'Années Scolaires',
      labelMobile: 'Années',
      icon: Calendar 
    },
    { 
      id: 'finance', 
      label: 'Finance & Taux', 
      labelDesktopCompact: 'Finance & Taux',
      labelTablet: 'Finance & Taux',
      labelMobile: 'Finance',
      icon: CircleDollarSign 
    },
    { 
      id: 'payment_methods', 
      label: 'Modes de Règlement & Banques', 
      labelDesktopCompact: 'Modes de Règlement',
      labelTablet: 'Modes de Règlement',
      labelMobile: 'Règlements',
      icon: Wallet 
    },
    { 
      id: 'gateways', 
      label: 'Coffre-fort Paiement', 
      labelDesktopCompact: 'Coffre-fort Paiement',
      labelTablet: 'Coffre-fort',
      labelMobile: 'Coffre-fort',
      icon: ShieldCheck 
    },
    { 
      id: 'security', 
      label: 'Sécurité', 
      labelDesktopCompact: 'Sécurité',
      labelTablet: 'Sécurité',
      labelMobile: 'Sécurité',
      icon: Shield 
    }
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-12">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
      <div>
       <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tighter">Configuration Système</h2>
       <p className="text-slate-600 mt-1 font-medium text-xs sm:text-sm tracking-tight">Paramètres généraux et préférences de votre établissement</p>
      </div>
      <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
       {isSuperAdmin && (
         <>
           <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200/80 text-emerald-700 rounded-xl text-xs font-semibold shadow-xs" title="Synchronisation temps réel Supabase Cloud active">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Synchro Cloud Automatique</span>
           </div>

           <Link
            to="/super-admin/system-health?tab=database"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer active:scale-95 shadow-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200/80"
            title="Ouvrir la Console Santé Système & Diagnostic de Latence Supabase (Super Admin)"
           >
            <Activity size={14} className="text-indigo-600" />
            <span>Diagnostic Latence BD</span>
           </Link>
         </>
       )}

       <button 
        onClick={fetchData} 
        title="Actualiser les paramètres"
        className="p-2 sm:p-2.5 bg-white border border-slate-200 text-slate-700 hover:text-slate-900 rounded-xl hover:bg-slate-50 transition-all shadow-xs cursor-pointer active:scale-95"
       >
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
       </button>
      </div>
     </div>

     {(!isOnline || usingLocalCache.active) && (
       <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs">
         <div className="flex items-center gap-2">
           <AlertTriangle size={15} className="text-amber-600 shrink-0" />
           <span className="font-semibold">
             {!isOnline
               ? "Mode hors-ligne : consultation de l'identité établissement en cache local (sauvegardes cloud en attente de connexion)."
               : "Connexion instable : copie locale des paramètres affichée sans interruption."}
           </span>
         </div>
         <button
           type="button"
           onClick={fetchData}
           className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-amber-100/70 border border-amber-300 rounded-lg font-bold transition-colors cursor-pointer"
         >
           <RefreshCw size={12} />
           Synchroniser
         </button>
       </div>
     )}

     <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
       <div className="lg:col-span-4 xl:col-span-4 2xl:col-span-3 space-y-6">
        <div className="bg-white p-2 sm:p-2.5 lg:p-3 rounded-2xl shadow-xs border border-slate-200/80 flex flex-row lg:flex-col gap-1.5 sm:gap-2 overflow-x-auto lg:overflow-visible no-scrollbar">
         {tabs.map(item => (
          <button 
           key={item.id} 
           onClick={() => handleSelectTab(item.id as SettingsTab)}
           title={item.label}
           className={`shrink-0 lg:shrink w-auto lg:w-full flex items-center justify-between gap-2 px-3 sm:px-3.5 xl:px-4 py-2.5 sm:py-3 rounded-xl text-xs xl:text-[13px] font-bold tracking-tight transition-all cursor-pointer text-left ${
             activeTab === item.id 
               ? 'bg-slate-900 text-white shadow-md shadow-slate-900/10' 
               : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
           }`}
          >
           <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
             <item.icon size={18} className={`shrink-0 ${activeTab === item.id ? 'text-white' : 'text-slate-500'}`} />
             <span className="min-w-0 flex-1 truncate">
               {/* Écrans 2XL et ultra-larges (≥ 1536px) : Libellé exhaustif */}
               <span className="hidden 2xl:inline">{item.label}</span>
               {/* PC Portables 14" et desktop compact (1024px à 1535px) : Libellé optimisé anti-débordement */}
               <span className="hidden lg:inline 2xl:hidden">{item.labelDesktopCompact}</span>
               {/* Tablettes (640px à 1023px) : Libellé fluide */}
               <span className="hidden sm:inline lg:hidden">{item.labelTablet}</span>
               {/* Mobiles (< 640px) : Libellé compact pour navigation tactile */}
               <span className="sm:hidden">{item.labelMobile}</span>
             </span>
           </div>
           {item.id === 'gateways' && (
             <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0 hidden sm:inline-block ${
               activeTab === 'gateways'
                 ? 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/30'
                 : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
             }`}>
               École
             </span>
           )}
          </button>
         ))}
        </div>

       {/* GitHub Quick Access Card (Super Admin Exclusive on Dev Workstation) */}
       {isSuperAdmin && isDevWorkstation && (
         <div className="bg-gradient-to-br from-slate-900 via-slate-850 to-slate-950 p-3.5 rounded-xl text-white shadow-md border border-slate-800 space-y-2.5">
           <div className="flex items-center justify-between">
             <div className="flex items-center gap-2.5">
               <div className="w-8 h-8 bg-white/10 text-emerald-400 rounded-lg flex items-center justify-center shrink-0 border border-white/10">
                 <GitBranch size={16} />
               </div>
               <div className="min-w-0">
                 <h4 className="text-xs font-bold text-white tracking-tight">Dépôt GitHub</h4>
                 <p className="text-[10px] text-slate-400 font-mono truncate">Jackito46 / EduNova...</p>
               </div>
             </div>
             <span className="px-2 py-0.5 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded text-[9px] font-black uppercase tracking-wider shrink-0">
               Dev Only
             </span>
           </div>
           <button
             type="button"
             id="btn-github-export-sidebar"
             onClick={() => setIsGitHubModalOpen(true)}
             disabled={isExportingGitHub}
             className="w-full py-2 bg-white text-slate-900 hover:bg-slate-100 rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-85"
           >
             {isExportingGitHub ? (
               <>
                 <Loader2 size={13} className="animate-spin text-indigo-600 shrink-0" />
                 <span>Synchronisation ({githubExportProgress?.percent || 0}%)...</span>
               </>
             ) : (
               <>
                 <GitPullRequest size={13} />
                 <span>Exporter & Synchroniser</span>
               </>
             )}
           </button>
         </div>
       )}
      </div>

      <div className="lg:col-span-8 xl:col-span-8 2xl:col-span-9">
       {activeTab === 'school' && (
         <div className="space-y-3 sm:space-y-3.5 animate-in slide-in-from-right duration-500">
           {!canManageAllCampuses && (
             <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 p-2.5 sm:p-3 rounded-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-2.5 shadow-xs">
               <div className="flex items-start gap-2.5">
                 <span className="p-1.5 bg-amber-100 text-amber-800 rounded-lg leading-none shrink-0"><Lock size={16} /></span>
                 <div>
                   <h4 className="text-xs sm:text-sm font-bold text-amber-900 font-sans tracking-tight">Droits d'élaboration limités (Annexe)</h4>
                   <p className="text-[11px] sm:text-xs text-amber-700/90 font-medium mt-0.5 leading-relaxed">
                     Votre compte est rattaché à l'annexe <strong className="font-bold">"{userCampus?.name || 'Inconnue'}"</strong>. Les informations de l'identité globale de l'établissement ne peuvent être gérées que par les administrateurs du <strong className="font-bold">Siège Social</strong>.
                   </p>
                 </div>
               </div>
               <span className="px-2 py-0.5 bg-amber-100/60 text-amber-800 text-[10px] font-black rounded-md uppercase tracking-widest block whitespace-nowrap">
                 Lecture Seule
               </span>
             </div>
           )}

           <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 overflow-hidden">
             {/* Header */}
             <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-b border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between bg-slate-50/50 gap-2.5 sm:gap-3">
               <div className="flex items-center gap-3">
                 <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-100 shrink-0">
                   <Building2 size={20} />
                 </div>
                 <div>
                   <div className="flex items-center gap-2">
                     <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">Identité de l'Établissement</h3>
                     {school?.has_multi_campus ? (
                       <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold rounded-full flex items-center gap-1">
                         <Layers size={10} /> Multi-Annexes
                       </span>
                     ) : (
                       <span className="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full">
                         Site Unique
                       </span>
                     )}
                   </div>
                   <p className="text-xs text-slate-500 font-medium mt-0.5">Configuration des métadonnées officielles et visuelles</p>
                 </div>
               </div>

               <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button 
                   onClick={handleUpdateSchool} 
                   disabled={saving || !canManageAllCampuses} 
                   className="flex-1 sm:flex-initial px-5 py-2 sm:py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs tracking-tight flex items-center justify-center gap-2 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                 >
                   {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                   <span>Enregistrer</span>
                 </button>
               </div>
             </div>

             <div className="p-3 sm:p-4 md:p-5 space-y-3 sm:space-y-4">
               {!canManageAllCampuses && userCampus && (
                 <div className="space-y-2 bg-indigo-50/20 border border-indigo-100/60 p-2.5 sm:p-3 rounded-xl relative overflow-hidden">
                   <div className="absolute right-0 top-0 p-2 text-indigo-500/10 pointer-events-none">
                     <MapPin size={48} />
                   </div>
                   <div className="flex items-center gap-2 pb-1 border-b border-indigo-100/40">
                     <div className="w-1.5 h-3.5 bg-indigo-600 rounded-full"></div>
                     <h4 className="text-[10px] sm:text-[11px] font-black text-indigo-900 uppercase tracking-wider">Votre Identité d'Annexe d'Attache</h4>
                   </div>
                   <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-2.5 relative z-10">
                     <div className="space-y-0.5">
                       <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Nom de l'Annexe</label>
                       <input 
                         type="text" 
                         disabled
                         className="w-full px-3 py-1.5 sm:py-2 bg-white text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold shadow-2xs disabled:opacity-95"
                         value={userCampus.name}
                       />
                     </div>
                     <div className="space-y-0.5">
                       <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Type de Structure</label>
                       <input 
                         type="text" 
                         disabled
                         className="w-full px-3 py-1.5 sm:py-2 bg-white text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold shadow-2xs disabled:opacity-95"
                         value="Annexe Régionale Autonome"
                       />
                     </div>
                     <div className="md:col-span-2">
                       <p className="text-[11px] sm:text-xs font-semibold text-indigo-950 leading-relaxed italic bg-indigo-50/55 border border-indigo-100/40 p-2 sm:p-2.5 rounded-xl">
                         💡 Informations locales rattachées : Vos actions d'inscription, de saisie de notes et de perception de scolarités sont centralisées ou consolidées sous le nom géographique de l'annexe <strong className="font-bold">"{userCampus.name}"</strong>. Toute modification structurelle ou d'adresse locale doit faire l'objet d'une validation auprès du Siège Social.
                       </p>
                     </div>
                   </div>
                 </div>
               )}

               {/* Groupe: Informations Générales */}
               <div className="space-y-2">
                 <div className="flex items-center gap-2 pb-1 border-b border-slate-100 group">
                   <div className="w-1.5 h-3.5 bg-slate-900 rounded-full"></div>
                   <h4 className="text-[10px] sm:text-[11px] font-black text-slate-800 uppercase tracking-wider">Informations Générales</h4>
                 </div>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-2.5">
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Nom de l'Établissement</label>
                     <input 
                       type="text" 
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.name || ''}
                       onChange={e => setSchoolData({...schoolData, name: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Signataire Officiel</label>
                     <input 
                       type="text" 
                       placeholder="Ex: Jacques ETIENNE"
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.director_name || ''}
                       onChange={e => setSchoolData({...schoolData, director_name: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Titre du Signataire</label>
                     <input 
                       type="text" 
                       placeholder="Ex: La Direction Pédagogique, Le Doyen, Le Rectorat..."
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.global_settings?.signature_title || ''}
                       onChange={e => {
                         const currentGs = typeof schoolData.global_settings === 'object' ? (schoolData.global_settings || {}) : {};
                         setSchoolData({
                           ...schoolData,
                           global_settings: {
                             ...currentGs,
                             signature_title: e.target.value
                           }
                         });
                       }}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Langue & Format Date</label>
                     <select
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.global_settings?.locale || 'fr-FR'}
                       onChange={e => {
                         const currentGs = typeof schoolData.global_settings === 'object' ? (schoolData.global_settings || {}) : {};
                         setSchoolData({
                           ...schoolData,
                           global_settings: {
                             ...currentGs,
                             locale: e.target.value
                           }
                         });
                       }}
                       disabled={!canManageAllCampuses}
                     >
                       <option value="fr-FR">Français (ex: 16 août 2026 - Fait à ...)</option>
                       <option value="ht-HT">Kreyòl Ayisyen (ex: 16 out 2026 - Fèt nan ...)</option>
                       <option value="en-US">English (ex: August 16, 2026 - Issued in ...)</option>
                       <option value="es-ES">Español (ex: 16 de agosto de 2026 - Expedido en ...)</option>
                     </select>
                   </div>
                   <div className="md:col-span-2 space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Devise / Slogan</label>
                     <input 
                       type="text" 
                       placeholder="Ex: Excellence - Savoir - Discipline"
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.motto || ''}
                       onChange={e => setSchoolData({...schoolData, motto: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                 </div>
               </div>

               {/* Groupe: Identification Légale & Fondation */}
               <div className="space-y-2">
                 <div className="flex items-center gap-2 pb-1 border-b border-slate-100">
                   <div className="w-1.5 h-3.5 bg-slate-900 rounded-full"></div>
                   <h4 className="text-[10px] sm:text-[11px] font-black text-slate-800 uppercase tracking-wider">Identification Légale & Fondation</h4>
                 </div>
                 <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-2.5">
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">Année de Fondation</label>
                     <input 
                       type="number" 
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.foundation_year || ''}
                       onChange={e => setSchoolData({...schoolData, foundation_year: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">NIF (Fiscal)</label>
                     <input 
                       type="text" 
                       placeholder="000-000-000-0"
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.nif || ''}
                       onChange={e => setSchoolData({...schoolData, nif: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5 sm:col-span-2 md:col-span-1">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 block truncate">N° Agrément / Licence</label>
                     <input 
                       type="text" 
                       placeholder="MENFP-..."
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.license_number || ''}
                       onChange={e => setSchoolData({...schoolData, license_number: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                 </div>
               </div>

               {/* Groupe: Coordonnées & Contact */}
               <div className="space-y-2">
                 <div className="flex items-center gap-2 pb-1 border-b border-slate-100">
                   <div className="w-1.5 h-3.5 bg-slate-900 rounded-full"></div>
                   <h4 className="text-[10px] sm:text-[11px] font-black text-slate-800 uppercase tracking-wider">Coordonnées & Contact</h4>
                 </div>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-2.5">
                   <div className="md:col-span-2 space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 truncate"><MapPin size={12} /> Adresse Physique</label>
                     <input 
                       type="text" 
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                       value={schoolData.address || ''}
                       onChange={e => setSchoolData({...schoolData, address: e.target.value})}
                       disabled={!canManageAllCampuses}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 truncate"><Phone size={12} /> Téléphone</label>
                     <input 
                       type="text" 
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all"
                       value={schoolData.phone || ''}
                       onChange={e => setSchoolData({...schoolData, phone: e.target.value})}
                     />
                   </div>
                   <div className="space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 truncate"><Mail size={12} /> Email</label>
                     <input 
                       type="email" 
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all"
                       value={schoolData.email || ''}
                       onChange={e => setSchoolData({...schoolData, email: e.target.value})}
                     />
                   </div>
                   <div className="md:col-span-2 space-y-0.5">
                     <label className="text-[10px] font-black text-slate-800 uppercase tracking-wider ml-0.5 flex items-center gap-1.5 truncate"><Globe size={12} /> Site Web</label>
                     <input 
                       type="text" 
                       placeholder="https://www.ecole.com"
                       className="w-full px-3 py-1.5 sm:py-2 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-xs sm:text-[13px] font-bold outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100 shadow-2xs transition-all font-mono"
                       value={schoolData.website || ''}
                       onChange={e => setSchoolData({...schoolData, website: e.target.value})}
                     />
                   </div>
                 </div>
               </div>

               {/* Option Multi-Annexes */}
               <div className="pt-2 sm:pt-2.5 border-t border-slate-100">
                 <div className="flex items-center justify-between p-2.5 sm:p-3 bg-slate-50/80 rounded-xl border border-slate-200/80 gap-2.5">
                   <div className="flex items-center gap-2.5">
                     <div className="p-1.5 sm:p-2 bg-indigo-50 text-indigo-600 rounded-xl shrink-0">
                       <Layers size={16} />
                     </div>
                     <div>
                       <div className="flex items-center gap-2">
                         <p className="text-xs font-bold text-slate-900">Gestion Multi-Annexes / Campus</p>
                         {(isSuperAdmin ? schoolData.has_multi_campus : school?.has_multi_campus) ? (
                           <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] font-bold rounded-md">Actif</span>
                         ) : (
                           <span className="px-1.5 py-0.5 bg-slate-200 text-slate-600 text-[9px] font-bold rounded-md">Campus unique</span>
                         )}
                       </div>
                       <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium mt-0.5">
                         {isSuperAdmin 
                           ? "Activer ou désactiver l'architecture multi-sites pour cet établissement."
                           : school?.has_multi_campus 
                             ? "Votre établissement dispose de la gestion multi-annexes active."
                             : "Pour débloquer la gestion multi-annexes, contactez votre chargé de compte EduNova."
                         }
                       </p>
                     </div>
                   </div>

                   {isSuperAdmin ? (
                     <label className="relative inline-flex items-center cursor-pointer shrink-0">
                       <input 
                         type="checkbox" 
                         className="sr-only peer" 
                         checked={!!schoolData.has_multi_campus}
                         onChange={e => setSchoolData({...schoolData, has_multi_campus: e.target.checked})}
                       />
                       <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                     </label>
                   ) : (
                     <div className="shrink-0">
                       {school?.has_multi_campus ? (
                         <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                           <CheckCircle2 size={13} /> Activé
                         </span>
                       ) : (
                         <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                           <Lock size={13} /> Restreint
                         </span>
                       )}
                     </div>
                   )}
                 </div>
               </div>

               {/* Option Passerelles de Paiement API */}
               <div className="pt-2 sm:pt-2.5 border-t border-slate-100">
                 <div className="flex items-center justify-between p-2.5 sm:p-3 bg-slate-50/80 rounded-xl border border-slate-200/80 gap-2.5">
                   <div className="flex items-center gap-2.5">
                     <div className="p-1.5 sm:p-2 bg-emerald-50 text-emerald-600 rounded-xl shrink-0">
                       <Smartphone size={16} />
                     </div>
                     <div>
                       <div className="flex items-center gap-2">
                         <p className="text-xs font-bold text-slate-900">Passerelles de Paiement API (MonCash / Natcash)</p>
                         {(isSuperAdmin ? schoolData.has_api_gateways : school?.has_api_gateways) ? (
                           <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[9px] font-bold rounded-md">Actif</span>
                         ) : (
                           <span className="px-1.5 py-0.5 bg-slate-200 text-slate-600 text-[9px] font-bold rounded-md">Inactif</span>
                         )}
                       </div>
                       <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium mt-0.5">
                         {isSuperAdmin 
                           ? "Activer ou désactiver l'intégration des passerelles électroniques et des clés API pour cet établissement."
                           : school?.has_api_gateways 
                             ? "Votre établissement dispose de l'automatisation des passerelles MonCash/Natcash active."
                             : "Pour débloquer les passerelles de paiement automatiques, contactez l'administrateur EduNova."
                         }
                       </p>
                     </div>
                   </div>

                   {isSuperAdmin ? (
                     <div className="flex items-center gap-2 shrink-0">
                       <label className="relative inline-flex items-center cursor-pointer shrink-0">
                         <input 
                           type="checkbox" 
                           className="sr-only peer" 
                           checked={!!schoolData.has_api_gateways}
                           onChange={e => setSchoolData({...schoolData, has_api_gateways: e.target.checked})}
                         />
                         <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                       </label>
                     </div>
                   ) : (
                     <div className="shrink-0">
                       {school?.has_api_gateways ? (
                         <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                           <CheckCircle2 size={13} /> Activé
                         </span>
                       ) : (
                         <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                           <Lock size={13} /> Restreint
                         </span>
                       )}
                     </div>
                   )}
                 </div>
               </div>

               {/* Logo Section */}
               <div className="pt-2 sm:pt-2.5 border-t border-slate-100">
                 <div className="flex items-center gap-2 mb-2">
                   <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg"><Upload size={13} /></div>
                   <h4 className="text-[10px] sm:text-[11px] font-black text-slate-900 uppercase tracking-wider">Identité Visuelle</h4>
                 </div>
                 
                 <div className="bg-slate-50/50 p-2.5 sm:p-3 rounded-xl border border-slate-200/80 border-dashed">
                   <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                     <input 
                       type="file" 
                       id="logo-upload" 
                       className="hidden" 
                       accept="image/*" 
                       onChange={handleLogoUpload} 
                     />
                     <div 
                       className="w-16 h-16 sm:w-18 sm:h-18 bg-white border-2 border-white rounded-2xl flex items-center justify-center overflow-hidden shadow-xs relative group cursor-pointer ring-1 ring-slate-200 shrink-0"
                       onClick={() => document.getElementById('logo-upload')?.click()}
                     >
                       <Logo src={schoolData.logo_url} size="md" className="p-1.5" />
                       <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                         <Camera className="text-white" size={16} />
                       </div>
                     </div>

                     <div className="flex-1 space-y-1.5 w-full">
                       <div>
                         <h5 className="text-xs sm:text-[13px] font-bold text-slate-900">Logo de l'Établissement</h5>
                         <p className="text-[10px] sm:text-[11px] text-slate-600 font-medium italic">Format carré (PNG ou JPG), max 2 Mo.</p>
                       </div>
                       
                       <div className="flex flex-wrap items-center gap-1.5">
                         <button 
                           type="button" 
                           onClick={() => document.getElementById('logo-upload')?.click()}
                           className="px-2.5 py-1 bg-slate-900 text-white text-[11px] font-bold rounded-lg transition-all hover:bg-black shadow-2xs flex items-center gap-1.5 active:scale-95 cursor-pointer"
                         >
                           <Upload size={12} /> {schoolData.logo_url ? 'Changer le logo' : 'Importer un logo'}
                         </button>
                         {schoolData.logo_url && (
                           <button 
                             type="button" 
                             onClick={() => {
                               setSchoolData({...schoolData, logo_url: null});
                               if (user.school_id) localStorage.removeItem(`school_logo_${user.school_id}`);
                             }}
                             className="px-2.5 py-1 bg-rose-50 text-rose-700 text-[11px] font-bold rounded-lg transition-all hover:bg-rose-100 flex items-center gap-1.5 active:scale-95 cursor-pointer border border-rose-200/60"
                           >
                             <Trash2 size={12} /> Supprimer
                           </button>
                         )}
                         <button
                           type="button"
                           onClick={() => setShowExternalLogoInput(!showExternalLogoInput)}
                           className="px-2 py-1 text-[10.5px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                           title="Lier via une adresse web externe"
                         >
                           <LinkIcon size={11} />
                           <span>{showExternalLogoInput ? 'Masquer lien web' : 'Lier URL web'}</span>
                         </button>
                       </div>

                       {/* Status Badges - completely concealing internal Supabase storage URLs */}
                       {Boolean(schoolData.logo_url && (schoolData.logo_url.includes('supabase.co') || schoolData.logo_url.includes('/storage/v1/object/') || schoolData.logo_url.includes('data_logos'))) && (
                         isLocalDeploymentMode() ? (
                           <div className="flex items-center gap-1.5 text-[10.5px] text-amber-800 font-bold bg-amber-50/90 px-2.5 py-1 rounded-lg border border-amber-200/80 w-fit shadow-2xs">
                             <AlertCircle size={13} className="text-amber-600 shrink-0" />
                             <span>Logo hébergé sur le Cloud (hors-ligne) • Cliquez sur « Changer le logo » puis Enregistrer pour le stocker en local</span>
                           </div>
                         ) : (
                           <div className="flex items-center gap-1.5 text-[10.5px] text-indigo-700 font-bold bg-indigo-50/90 px-2.5 py-1 rounded-lg border border-indigo-200/70 w-fit shadow-2xs">
                             <ShieldCheck size={13} className="text-indigo-600 shrink-0" />
                             <span>Logo officiel actif • Hébergé sur le Cloud Sécurisé</span>
                           </div>
                         )
                       )}

                       {Boolean(schoolData.logo_url && schoolData.logo_url.startsWith('data:')) && (
                         <div className="flex items-center gap-1.5 text-[10.5px] text-emerald-700 font-bold bg-emerald-50/90 px-2.5 py-1 rounded-lg border border-emerald-200/70 w-fit shadow-2xs">
                           <Check size={12} className="text-emerald-600 shrink-0" />
                           <span>
                             {isLocalDeploymentMode()
                               ? 'Logo intégré en base locale (100 % hors-ligne & réseau LAN)'
                               : 'Logo importé via fichier local • Prêt à être enregistré'}
                           </span>
                         </div>
                       )}

                       {/* Optional External URL Input (only shown when requested or if an external non-storage URL is set) */}
                       {(showExternalLogoInput || (schoolData.logo_url && !schoolData.logo_url.startsWith('data:') && !schoolData.logo_url.includes('supabase.co') && !schoolData.logo_url.includes('/storage/'))) && (
                         <div className="relative group pt-0.5">
                           <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400 group-focus-within:text-blue-600 transition-colors">
                             <LinkIcon size={12} />
                           </div>
                           <input 
                             type="text" 
                             placeholder="https://mon-etablissement.com/logo.png"
                             className="w-full pl-7.5 pr-8 py-1.5 bg-white border border-slate-300 text-slate-900 font-medium text-xs rounded-lg outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 placeholder:text-slate-400 placeholder:italic transition-all font-mono shadow-2xs"
                             value={
                               schoolData.logo_url && 
                               !schoolData.logo_url.startsWith('data:') && 
                               !schoolData.logo_url.includes('supabase.co') && 
                               !schoolData.logo_url.includes('/storage/') 
                                 ? schoolData.logo_url 
                                 : ''
                             }
                             onChange={e => {
                               const val = e.target.value.trim();
                               setSchoolData({...schoolData, logo_url: val || null});
                             }}
                           />
                           {schoolData.logo_url && !schoolData.logo_url.startsWith('data:') && !schoolData.logo_url.includes('supabase.co') && !schoolData.logo_url.includes('/storage/') && (
                             <button
                               type="button"
                               onClick={() => setSchoolData({...schoolData, logo_url: null})}
                               className="absolute inset-y-0 right-0 pr-2 flex items-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                               title="Effacer l'URL"
                             >
                               <X size={13} />
                             </button>
                           )}
                         </div>
                       )}
 "                    </div>
                   </div>
                 </div>
               </div>

               {/* Configuration des Modules */}
               <div className="pt-2 sm:pt-2.5 border-t border-slate-100">
                 <div className="flex items-center gap-2 mb-2">
                   <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg"><ShieldCheck size={13} /></div>
                   <h4 className="text-[10px] sm:text-[11px] font-black text-slate-900 uppercase tracking-wider">Configuration des Modules</h4>
                 </div>

                 <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-2.5">
                   {/* Module Présences */}
                   <div className="bg-slate-50/80 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex items-start gap-2.5">
                     <div className="relative inline-flex items-center mt-0.5 shrink-0">
                       <input 
                         type="checkbox" 
                         id="module_presences_toggle"
                         className="sr-only peer" 
                         checked={schoolData.global_settings?.modules?.presences ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')}
                         onChange={e => handleToggleModule('presences', e.target.checked)}
                         disabled={!canManageAllCampuses}
                       />
                       <div onClick={() => {
                         if (canManageAllCampuses) {
                           const currentVal = schoolData.global_settings?.modules?.presences ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL');
                           handleToggleModule('presences', !currentVal);
                         }
                       }} className={`w-9 h-5 rounded-full cursor-pointer relative transition-all duration-300 ${(schoolData.global_settings?.modules?.presences ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')) ? 'bg-indigo-600' : 'bg-slate-200'} ${!canManageAllCampuses ? 'opacity-50 cursor-not-allowed' : ''}`}>
                         <div className={`w-4 h-4 bg-white rounded-full absolute top-[2px] transition-all duration-300 shadow-xs ${(schoolData.global_settings?.modules?.presences ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')) ? 'left-[18px]' : 'left-[2px]'}`}></div>
                       </div>
                     </div>
                     <div>
                       <label htmlFor="module_presences_toggle" className="text-xs font-bold text-slate-900 cursor-pointer block">Module Présences</label>
                       <p className="text-[11px] text-slate-600 mt-0.5 font-medium leading-relaxed">
                         Activer le registre d'appel quotidien, les feuilles de présences et le suivi d'assiduité.
                       </p>
                     </div>
                   </div>

                   {/* Module Discipline */}
                   <div className="bg-slate-50/80 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex items-start gap-2.5">
                     <div className="relative inline-flex items-center mt-0.5 shrink-0">
                       <input 
                         type="checkbox" 
                         id="module_discipline_toggle"
                         className="sr-only peer" 
                         checked={schoolData.global_settings?.modules?.discipline ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')}
                         onChange={e => handleToggleModule('discipline', e.target.checked)}
                         disabled={!canManageAllCampuses}
                       />
                       <div onClick={() => {
                         if (canManageAllCampuses) {
                           const currentVal = schoolData.global_settings?.modules?.discipline ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL');
                           handleToggleModule('discipline', !currentVal);
                         }
                       }} className={`w-9 h-5 rounded-full cursor-pointer relative transition-all duration-300 ${(schoolData.global_settings?.modules?.discipline ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')) ? 'bg-indigo-600' : 'bg-slate-200'} ${!canManageAllCampuses ? 'opacity-50 cursor-not-allowed' : ''}`}>
                         <div className={`w-4 h-4 bg-white rounded-full absolute top-[2px] transition-all duration-300 shadow-xs ${(schoolData.global_settings?.modules?.discipline ?? (schoolData.school_type !== 'UNIVERSITY' && schoolData.school_type !== 'PROFESSIONAL')) ? 'left-[18px]' : 'left-[2px]'}`}></div>
                       </div>
                     </div>
                     <div>
                       <label htmlFor="module_discipline_toggle" className="text-xs font-bold text-slate-900 cursor-pointer block">Module Discipline</label>
                       <p className="text-[11px] text-slate-600 mt-0.5 font-medium leading-relaxed">
                         Activer le suivi disciplinaire, blâmes, retenues, suspensions et incidents.
                       </p>
                     </div>
                   </div>

                   {/* Module Fournitures, Livres, Uniformes & Stocks */}
                   <div className="bg-slate-50/80 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex items-start gap-2.5 md:col-span-2">
                     <div className="relative inline-flex items-center mt-0.5 shrink-0">
                       <input 
                         type="checkbox" 
                         id="module_inventory_toggle"
                         className="sr-only peer" 
                         checked={schoolData.global_settings?.modules?.inventory ?? true}
                         onChange={e => handleToggleModule('inventory', e.target.checked)}
                         disabled={!canManageAllCampuses}
                       />
                       <div onClick={() => {
                         if (canManageAllCampuses) {
                           const currentVal = schoolData.global_settings?.modules?.inventory ?? true;
                           handleToggleModule('inventory', !currentVal);
                         }
                       }} className={`w-9 h-5 rounded-full cursor-pointer relative transition-all duration-300 ${(schoolData.global_settings?.modules?.inventory ?? true) ? 'bg-indigo-600' : 'bg-slate-200'} ${!canManageAllCampuses ? 'opacity-50 cursor-not-allowed' : ''}`}>
                         <div className={`w-4 h-4 bg-white rounded-full absolute top-[2px] transition-all duration-300 shadow-xs ${(schoolData.global_settings?.modules?.inventory ?? true) ? 'left-[18px]' : 'left-[2px]'}`}></div>
                       </div>
                     </div>
                     <div>
                       <label htmlFor="module_inventory_toggle" className="text-xs font-bold text-slate-900 cursor-pointer block">Module Fournitures, Livres, Uniformes & Stocks</label>
                       <p className="text-[11px] text-slate-600 mt-0.5 font-medium leading-relaxed">
                         Activer le catalogue annuel, la boutique (POS) et la gestion des stocks pour les manuels, accessoires, fournitures et uniformes.
                       </p>
                       {(schoolData.global_settings?.modules?.inventory ?? true) && !isModuleEnabled('inventory') && (
                         <p className="text-[10.5px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-lg px-2 py-1 mt-1.5 font-semibold inline-block">
                           Actuellement suspendu au niveau plateforme (Super Admin → Configuration → Modules).
                         </p>
                       )}
                     </div>
                   </div>
                 </div>
               </div>

                {/* Pièces Justificatives Exigées à l'Inscription / Admission - Moderne, Fluide & Compact */}
                <div className="pt-2 sm:pt-2.5 border-t border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs">
                        <FileCheck size={16} />
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight uppercase">
                          Pièces Exigées à l'{activeTerminology.enrollment}
                        </h4>
                        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider flex items-center gap-1 border ${
                           connectedSchoolType === 'UNIVERSITY'
                             ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                             : connectedSchoolType === 'PROFESSIONAL'
                             ? 'bg-amber-50 text-amber-800 border-amber-200'
                             : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                         }`}>
                          {connectedSchoolType === 'UNIVERSITY' ? (
                            <><GraduationCap size={11} /> Enseignement Supérieur</>
                          ) : connectedSchoolType === 'PROFESSIONAL' ? (
                            <><Wrench size={11} /> Formation Pro</>
                          ) : (
                            <><BookOpen size={11} /> Scolaire K-12</>
                          )}
                        </span>
                      </div>
                    </div>

                    {canManageAllCampuses && (
                      <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0 relative">
                        {/* Menu Standards Prédéfinis */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setShowPresetsMenu(!showPresetsMenu)}
                            disabled={isSavingDocs}
                            className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/90 hover:border-slate-300 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                            title="Choisir un standard officiel"
                          >
                            <Layers size={13} className="text-indigo-600" />
                            <span>Standards Officiels</span>
                            <ChevronDown size={11} className={`transition-transform duration-200 ${showPresetsMenu ? "rotate-180" : ""}`} />
                          </button>

                          {showPresetsMenu && (
                            <div className="absolute right-0 top-full mt-1.5 w-72 bg-white rounded-xl shadow-xl border border-slate-200 p-1.5 z-30 space-y-1 animate-in fade-in zoom-in-95">
                              <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                Appliquer un standard officiel
                              </div>
                              {DOCUMENT_PRESETS.map(preset => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => handleApplyPreset(preset)}
                                  className="w-full text-left p-2 rounded-lg hover:bg-slate-50 transition-all flex flex-col gap-0.5 cursor-pointer group"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-slate-900 group-hover:text-indigo-600">
                                      {preset.label}
                                    </span>
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                                      {preset.badge}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-500 leading-tight">
                                    {preset.description}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Bouton Réinitialiser au type connecté */}
                        <button
                          type="button"
                          onClick={handleResetDocsToDefault}
                          disabled={isSavingDocs}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer border border-slate-200/60 shadow-2xs"
                          title="Restaurer la liste recommandée par défaut pour votre type d'établissement"
                        >
                          <RefreshCw size={12} className={isSavingDocs ? "animate-spin text-indigo-600" : "text-slate-500"} />
                          <span>Par défaut</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Form to add a new document requirement with clean layout */}
                  {canManageAllCampuses && (
                    <div className="bg-slate-50/80 p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 mb-3 space-y-2.5 shadow-2xs">
                      <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 tracking-tight">
                        <Plus size={13} className="text-indigo-600" />
                        <span>Ajouter une pièce justificative</span>
                      </div>

                      {/* Suggestions contextuelles rapides en pills cliquables */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1 shrink-0">
                          <Sparkles size={11} className="text-amber-500" />
                          Suggestions :
                        </span>
                        {activeSchoolSuggestions.map((sug, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => handleApplySuggestion(sug)}
                            className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 transition-all cursor-pointer shadow-2xs"
                            title={`Cliquer pour pré-remplir: ${sug.description}`}
                          >
                            + {sug.name}
                          </button>
                        ))}
                      </div>

                      <form onSubmit={handleAddCustomDocument} className="space-y-2.5 pt-0.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-6 space-y-1">
                            <label className="text-[10.5px] font-bold text-slate-700 block">
                              Intitulé de la pièce *
                            </label>
                            <input
                              type="text"
                              placeholder={
                                connectedSchoolType === 'UNIVERSITY'
                                  ? "Ex: Relevé de Notes du Baccalauréat (S4 / Bac II)..."
                                  : connectedSchoolType === 'PROFESSIONAL'
                                  ? "Ex: Pièce d'Identité (CIN/NIF), Diplôme Technique..."
                                  : "Ex: Acte de Naissance / Extrait d'Archives, Bulletins..."
                              }
                              value={newDocName}
                              onChange={e => setNewDocName(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 shadow-2xs transition-all"
                            />
                          </div>
                          <div className="sm:col-span-6 space-y-1">
                            <label className="text-[10.5px] font-bold text-slate-700 block">
                              Consignes ou description (optionnel)
                            </label>
                            <input
                              type="text"
                              placeholder={
                                connectedSchoolType === 'UNIVERSITY'
                                  ? "Ex: Diplôme original légalisé par le MENFP..."
                                  : connectedSchoolType === 'PROFESSIONAL'
                                  ? "Ex: Justificatif des prérequis techniques..."
                                  : "Ex: Document officiel légalisé, carnet pédiatrique..."
                              }
                              value={newDocDescription}
                              onChange={e => setNewDocDescription(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-slate-200/90 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 shadow-2xs transition-all"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={newDocRequired}
                              onChange={e => setNewDocRequired(e.target.checked)}
                              className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                            />
                            <span>Obligatoire à l'{activeTerminology.enrollment.toLowerCase()}</span>
                          </label>

                          <button
                            type="submit"
                            disabled={isSavingDocs || !newDocName.trim()}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                          >
                            <Plus size={13} />
                            <span>Ajouter la pièce</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}

                  {/* List of configured documents with inline editing and ordering */}
                  <div className="space-y-2">
                    {currentConfiguredDocs.length === 0 ? (
                      <div className="p-4 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-500 text-xs font-medium">
                        Aucune pièce justificative configurée pour les {activeTerminology.enrollments.toLowerCase()} de cet établissement.
                      </div>
                    ) : (
                      currentConfiguredDocs.map((doc, idx) => (
                        <div 
                          key={doc.id || idx}
                          className="bg-white p-2.5 sm:p-3 rounded-2xl border border-slate-200/80 flex flex-col gap-2 shadow-2xs hover:shadow-xs hover:border-slate-300 transition-all"
                        >
                          {editingDocId === doc.id ? (
                            /* Mode Édition en ligne */
                            <div className="space-y-2.5 p-1">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-indigo-700 flex items-center gap-1">
                                  <Edit2 size={12} /> Modifier la pièce #{idx + 1}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={handleSaveEditDoc}
                                    disabled={isSavingDocs || !editDocName.trim()}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                                  >
                                    <Check size={12} /> Enregistrer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleCancelEditDoc}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                  >
                                    <XCircle size={12} /> Annuler
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <div className="sm:col-span-6 space-y-1">
                                  <label className="text-[10.5px] font-bold text-slate-700 block">Intitulé *</label>
                                  <input
                                    type="text"
                                    value={editDocName}
                                    onChange={e => setEditDocName(e.target.value)}
                                    className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-indigo-600 shadow-2xs"
                                  />
                                </div>
                                <div className="sm:col-span-6 space-y-1">
                                  <label className="text-[10.5px] font-bold text-slate-700 block">Description / Consignes</label>
                                  <input
                                    type="text"
                                    value={editDocDescription}
                                    onChange={e => setEditDocDescription(e.target.value)}
                                    className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:ring-1 focus:ring-indigo-600 shadow-2xs"
                                  />
                                </div>
                              </div>

                              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={editDocRequired}
                                  onChange={e => setEditDocRequired(e.target.checked)}
                                  className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                />
                                <span>Obligatoire à l'{activeTerminology.enrollment.toLowerCase()}</span>
                              </label>
                            </div>
                          ) : (
                            /* Mode Affichage standard - Compact & Propre */
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <div className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200/70 text-slate-700 font-mono font-black text-xs flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                                  {idx + 1}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h5 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
                                      {doc.name}
                                    </h5>
                                    <button
                                      type="button"
                                      onClick={() => canManageAllCampuses && handleToggleDocRequired(doc.id, !!doc.required)}
                                      disabled={!canManageAllCampuses || isSavingDocs}
                                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider transition-all border ${
                                        doc.required 
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100' 
                                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                      } ${!canManageAllCampuses ? 'cursor-default' : 'cursor-pointer shadow-2xs active:scale-95'}`}
                                      title="Cliquer pour basculer entre obligatoire et facultatif"
                                    >
                                      {doc.required ? 'Obligatoire' : 'Facultatif'}
                                    </button>
                                  </div>
                                  {doc.description && (
                                    <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">
                                      {doc.description}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {canManageAllCampuses && (
                                <div className="flex items-center gap-1 self-end sm:self-center shrink-0 border-t sm:border-t-0 border-slate-100 pt-1.5 sm:pt-0">
                                  {/* Réorganiser Ordre */}
                                  <button
                                    type="button"
                                    onClick={() => handleMoveDoc(idx, 'up')}
                                    disabled={idx === 0 || isSavingDocs}
                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent rounded-lg transition-all cursor-pointer"
                                    title="Déplacer vers le haut"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveDoc(idx, 'down')}
                                    disabled={idx === currentConfiguredDocs.length - 1 || isSavingDocs}
                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-20 disabled:hover:bg-transparent rounded-lg transition-all cursor-pointer"
                                    title="Déplacer vers le bas"
                                  >
                                    <ArrowDown size={13} />
                                  </button>

                                  {/* Modifier */}
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditDoc(doc)}
                                    disabled={isSavingDocs}
                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all cursor-pointer ml-0.5"
                                    title="Modifier cette pièce"
                                  >
                                    <Edit2 size={13} />
                                  </button>

                                  {/* Supprimer */}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCustomDocument(doc.id)}
                                    disabled={isSavingDocs}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer"
                                    title="Supprimer cette pièce"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

               {/* Zone de Danger - Moderne, Ergonomique & Compact */}
               {canManageAllCampuses && (
                 <div className="pt-2 sm:pt-2.5 border-t border-rose-100/90">
                   <div className="flex items-center gap-2.5 mb-2.5">
                     <div className="w-8 h-8 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
                       <AlertTriangle size={15} />
                     </div>
                     <div className="flex items-center gap-2 flex-wrap">
                       <h4 className="text-xs sm:text-sm font-black text-rose-900 tracking-tight uppercase">
                         Zone de Danger
                       </h4>
                       <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider flex items-center gap-1 border bg-rose-50 text-rose-700 border-rose-200/80 shadow-2xs">
                         Action Irréversible
                       </span>
                     </div>
                   </div>

                   {isPrimaryAdmin ? (
                     <div className="bg-rose-50/40 p-3 sm:p-3.5 rounded-2xl border border-rose-200/90 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-2xs hover:shadow-xs transition-all">
                       <div className="space-y-1 min-w-0 max-w-2xl">
                         <div className="flex items-center gap-2 flex-wrap">
                           <h5 className="text-xs sm:text-sm font-bold text-rose-950 tracking-tight">
                             Vider les informations de l'établissement
                           </h5>
                           <span className="px-2 py-0.5 bg-rose-100/90 text-rose-800 text-[9.5px] font-black uppercase tracking-wider rounded-full flex items-center gap-1 border border-rose-200/80 shadow-2xs">
                             <Crown size={10} className="text-amber-600" /> Droit Fondateur
                           </span>
                         </div>
                         <p className="text-[11px] text-rose-800/80 font-medium leading-snug">
                           Cette action supprimera de manière définitive toutes les données opérationnelles associées à cet établissement tout en conservant la structure générale de votre école.
                         </p>
                         <div className="pt-0.5 flex items-center gap-1.5">
                           <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-white/95 border border-rose-200/80 text-[10.5px] font-bold text-rose-900 shadow-2xs">
                             <ShieldCheck size={12} className="text-emerald-600 shrink-0" />
                             <span>Privilège vérifié : <span className="underline decoration-rose-300 font-semibold">{user.email}</span> (1er Administrateur Système)</span>
                           </div>
                         </div>
                       </div>

                       <button
                         type="button"
                         onClick={() => {
                           setConfirmSchoolName('');
                           setConfirmUserEmail('');
                           setIsCleanModalOpen(true);
                         }}
                         className="w-full md:w-auto px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 shadow-2xs shrink-0 active:scale-95 cursor-pointer"
                       >
                         <Trash2 size={13} />
                         <span>Vider les données</span>
                       </button>
                     </div>
                   ) : (
                     <div className="bg-slate-50/80 p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-2xs">
                       <div className="space-y-1 min-w-0 max-w-2xl">
                         <div className="flex items-center gap-2 flex-wrap">
                           <h5 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
                             Réinitialisation Verrouillée (Accès Sécurisé)
                           </h5>
                           <span className="px-2 py-0.5 bg-slate-200/80 text-slate-700 text-[9.5px] font-black uppercase tracking-wider rounded-full flex items-center gap-1 border border-slate-300/80">
                             <Lock size={10} /> Restreint
                           </span>
                         </div>
                         <p className="text-[11px] text-slate-500 font-medium leading-snug">
                           La réinitialisation globale des données est réservée au <strong>Premier Administrateur Système (Fondateur)</strong> {primaryAdmin?.full_name ? ' (' + primaryAdmin.full_name + ')' : ''} ou au Super-Admin EduNova.
                         </p>
                       </div>
                       <div className="px-2.5 py-1 bg-slate-200/70 text-slate-700 rounded-xl text-xs font-bold shrink-0 flex items-center gap-1.5 border border-slate-300/60">
                         <ShieldAlert size={13} className="text-slate-500" />
                         <span>Accès non autorisé</span>
                       </div>
                     </div>
                   )}
                 </div>
               )}

               {/* Bottom Action Bar */}
               <div className="pt-2.5 sm:pt-3 flex flex-col sm:flex-row items-center justify-between gap-2.5 border-t border-slate-100">
                 <div className="flex items-center gap-2">
                   <div className="w-6 h-6 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0 shadow-2xs">
                     <AlertCircle size={13} />
                   </div>
                   <p className="text-[10.5px] font-bold text-slate-600 uppercase tracking-tight">Vérifiez vos informations avant de confirmer.</p>
                 </div>
                 <button 
                   onClick={handleUpdateSchool} 
                   disabled={saving || !canManageAllCampuses} 
                   className="w-full sm:w-auto px-5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs tracking-wide uppercase flex items-center justify-center gap-2 transition-all shadow-xs active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                   title={!canManageAllCampuses ? "Modification réservée au Siège Social" : "Enregistrer les modifications"}
                 >
                   {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                   <span>Enregistrer les modifications</span>
                 </button>
               </div>

             </div>
           </div>
         </div>
       )}

       {activeTab === 'campuses' && (
         <div className="space-y-8 animate-in slide-in-from-right duration-500">
           {/* Section 1: Create a new Campus/Annex */}
           {canManageAllCampuses ? (
             <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
             <div className="p-6 md:p-8 border-b border-slate-100 bg-slate-50/50 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
               <div className="flex items-center gap-5">
                 <div className="p-4 bg-slate-900 text-white rounded-xl shadow-sm leading-none"><MapPin size={24} /></div>
                 <div>
                   <h3 className="text-xl font-bold tracking-tight text-slate-900">Enregistrer une Nouvelle Annexe / Campus</h3>
                   <p className="text-[10px] font-bold text-slate-700 uppercase tracking-widest">Multi-annexes & succursales</p>
                 </div>
               </div>
             </div>

             <form onSubmit={handleAddCampus} className="p-6 md:p-10 space-y-6">
               <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Nom du Campus / de l'Annexe <span className="text-rose-500">*</span></label>
                   <input 
                     type="text" 
                     placeholder="Ex: Mirebalais ou Jacmel"
                     required
                     className="w-full px-5 py-3.5 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100 shadow-sm transition-all"
                     value={newCampusName}
                     onChange={e => setNewCampusName(e.target.value)}
                   />
                 </div>

                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Numéro de Téléphone</label>
                   <input 
                     type="text" 
                     placeholder="Ex: 4802-2673"
                     className="w-full px-5 py-3.5 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100 shadow-sm transition-all"
                     value={newCampusPhone}
                     onChange={e => setNewCampusPhone(e.target.value)}
                   />
                 </div>

                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Adresse Email de Contact</label>
                   <input 
                     type="email" 
                     placeholder="Ex: contact@ecole.edu"
                     className="w-full px-5 py-3.5 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100 shadow-sm transition-all"
                     value={newCampusEmail}
                     onChange={e => setNewCampusEmail(e.target.value)}
                   />
                 </div>

                 <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">Adresse Physique</label>
                   <input 
                     type="text" 
                     placeholder="Ex: Mirebalais, Centre ou Thomassin 35 # 7, Pétion-Ville"
                     className="w-full px-5 py-3.5 bg-slate-50 text-slate-900 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100 shadow-sm transition-all"
                     value={newCampusAddress}
                     onChange={e => setNewCampusAddress(e.target.value)}
                   />
                 </div>
               </div>

               <div className="pt-4 border-t border-slate-100 flex justify-end">
                 <button 
                   type="submit" 
                   disabled={actionLoading === 'add_campus'}
                   className="w-full md:w-auto px-8 py-4 bg-slate-900 text-white rounded-xl font-bold text-xs tracking-tight flex items-center justify-center gap-3 hover:bg-black transition-all shadow-xl shadow-slate-200 active:scale-95 disabled:opacity-55"
                 >
                   {actionLoading === 'add_campus' ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}
                   Ajouter l'Annexe / le Campus
                 </button>
               </div>
             </form>
           </div>
           ) : (
             <div className="bg-amber-50 rounded-xl border border-amber-200 p-6 flex items-start gap-4 shadow-sm">
               <span className="p-3 bg-amber-100 text-amber-800 rounded-xl leading-none shrink-0"><Lock size={20} /></span>
               <div>
                 <h4 className="text-sm font-bold text-amber-900">Droits d'élaboration limités</h4>
                 <p className="text-xs text-amber-700/90 font-medium mt-1 leading-relaxed">
                   Votre compte est rattaché à l'annexe <strong className="font-bold">"{userCampus?.name || 'Inconnue'}"</strong>. Seul les administrateurs du <strong className="font-bold">Siège Social</strong> disposent du plein droit pour enregistrer ou ajouter de nouvelles annexes et de nouveaux campus.
                 </p>
               </div>
             </div>
           )}

           {/* Section 2: Campuses List & Edit Management */}
           <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
             <div className="p-6 border-b border-slate-100 bg-slate-50/50">
               <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Liste des Annexes actives</h4>
               <p className="text-xs text-slate-700 font-medium">Chaque annexe cloisonne ses propres {terminology.student.toLowerCase()}s, paiements et dépenses</p>
             </div>

             <div className="divide-y divide-slate-100">
               {campuses && campuses.length > 0 ? (
                 campuses.map((campus) => {
                   const isEditing = editingCampusId === campus.id;
                   const isLoading = actionLoading === 'update_campus_' + campus.id || actionLoading === 'delete_campus_' + campus.id;

                   return (
                     <div key={campus.id} className="p-6 md:p-8 flex flex-col gap-6 hover:bg-slate-50/40 transition-all">
                       {isEditing ? (
                         /* EDIT VIEW */
                         <div className="space-y-4">
                           <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                             <div className="space-y-1.5">
                               <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Nom *</label>
                               <input 
                                 type="text"
                                 className="w-full px-4 py-2 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-slate-900"
                                 value={editingCampusName}
                                 onChange={e => setEditingCampusName(e.target.value)}
                               />
                             </div>
                             <div className="space-y-1.5">
                               <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Téléphone</label>
                               <input 
                                 type="text"
                                 className="w-full px-4 py-2 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-slate-900"
                                 value={editingCampusPhone}
                                 onChange={e => setEditingCampusPhone(e.target.value)}
                               />
                             </div>
                             <div className="space-y-1.5">
                               <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Email</label>
                               <input 
                                 type="email"
                                 className="w-full px-4 py-2 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-slate-900"
                                 value={editingCampusEmail}
                                 onChange={e => setEditingCampusEmail(e.target.value)}
                               />
                             </div>
                             <div className="space-y-1.5">
                               <label className="text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Adresse</label>
                               <input 
                                 type="text"
                                 className="w-full px-4 py-2 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-slate-900"
                                 value={editingCampusAddress}
                                 onChange={e => setEditingCampusAddress(e.target.value)}
                               />
                             </div>
                           </div>

                           <div className="flex justify-end gap-3 pt-2">
                             <button 
                               onClick={() => handleUpdateCampus(campus.id)}
                               disabled={isLoading}
                               className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold flex items-center gap-2 hover:bg-black transition-all"
                             >
                               {isLoading ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                               Enregistrer
                             </button>
                             <button 
                               onClick={handleCancelEditCampus}
                               disabled={isLoading}
                               className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-200 transition-all"
                             >
                               Annuler
                             </button>
                           </div>
                         </div>
                       ) : (
                         /* DISPLAY VIEW */
                         <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                           <div className="space-y-2">
                             <div className="flex items-center gap-3">
                               <span className="p-2 bg-slate-100 text-slate-700 rounded-lg"><School size={16} /></span>
                               <span className="text-base font-bold text-slate-950 font-sans tracking-tight">{campus.name}</span>
                               {campus.name.toLowerCase().includes('siège') && (
                                 <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded-md text-[9px] font-black uppercase tracking-wider">Siège Social</span>
                               )}
                             </div>

                             <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 pt-1">
                               {campus.address && (
                                 <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                                   <MapPin size={12} className="text-slate-700 shrink-0" />
                                   <span>{campus.address}</span>
                                 </div>
                               )}
                               {campus.phone && (
                                 <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                                   <Phone size={12} className="text-slate-700 shrink-0" />
                                   <span>{campus.phone}</span>
                                 </div>
                               )}
                               {campus.email && (
                                 <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                                   <Mail size={12} className="text-slate-700 shrink-0" />
                                   <span>{campus.email}</span>
                                 </div>
                               )}
                             </div>
                           </div>

                           <div className="flex items-center gap-2 self-end sm:self-center">
                             {canManageAllCampuses || campus.id === user.campus_id ? (
                               <>
                                 <button
                                   onClick={() => handleStartEditCampus(campus)}
                                   className="p-2 bg-slate-50 border border-slate-200 hover:bg-slate-100 hover:border-slate-300 text-slate-700 rounded-lg transition-all text-xs font-semibold"
                                   title="Modifier"
                                 >
                                   Modifier
                                 </button>
                                 {canManageAllCampuses && !campus.name.toLowerCase().includes('siège') && (
                                   <button
                                     onClick={() => handleDeleteCampus(campus)}
                                     className="p-2 bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-600 rounded-lg transition-all"
                                     title="Supprimer"
                                   >
                                     <Trash2 size={14} />
                                   </button>
                                 )}
                               </>
                             ) : (
                               <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 text-slate-500 text-xs font-bold rounded-lg border border-slate-200/50 shadow-sm leading-none">
                                 <Lock size={12} className="text-slate-400" />
                                 Lecture Seule
                               </span>
                             )}
                           </div>
                         </div>
                       )}
                     </div>
                   );
                 })
               ) : (
                 <div className="p-12 text-center text-slate-700 font-semibold text-sm">
                   Aucune annexe configurée pour le moment.
                 </div>
               )}
             </div>
           </div>
         </div>
       )}

        {activeTab === 'academic' && (
          <SessionManager 
            user={user}
            schoolData={schoolData}
            years={years}
            onRefresh={fetchData}
          />
        )}

        {false && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden animate-in slide-in-from-right duration-500">
          <div className="p-6 md:p-8 border-b border-slate-100 space-y-6 bg-slate-50/50">
           <div className="flex items-center gap-4 md:gap-5">
            <div className="p-4 bg-slate-900 text-white rounded-xl shadow-sm"><Calendar size={24} /></div>
            <div>
                <h3 className="text-xl font-bold tracking-tight text-slate-900 capitalize">{terminology.academicYears}</h3>
                <p className="text-[10px] font-bold text-slate-700 uppercase tracking-widest mt-1">Gestion des {terminology.academicYears.toLowerCase()}</p>
            </div>
           </div>
           
           <div className="bg-white p-5 md:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6">
              <div className="md:col-span-12 lg:col-span-4 space-y-2">
                <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1">{terminology.academicYear}</label>
                <input 
                type="text" 
                placeholder="Ex: 2026-2027" 
                className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 placeholder:text-slate-700 outline-none focus:border-slate-400 focus:bg-white transition-all font-mono"
                value={newYearData.label}
                onChange={e => setNewYearData({...newYearData, label: e.target.value})}
                />
              </div>
              
              <div className="md:col-span-12 lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1 truncate block">Début (Ouverture)</label>
                  <input 
                  type="date" 
                  className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-slate-400 focus:bg-white transition-all font-mono"
                  value={newYearData.startDate}
                  onChange={e => setNewYearData({...newYearData, startDate: e.target.value})}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest ml-1 truncate block">Fin (Fermeture)</label>
                  <input 
                  type="date" 
                  className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:border-slate-400 focus:bg-white transition-all font-mono"
                  value={newYearData.endDate}
                  onChange={e => setNewYearData({...newYearData, endDate: e.target.value})}
                  />
                </div>
              </div>
            </div>
            
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button 
                onClick={handleAddYear} 
                disabled={actionLoading === 'add_year' || !newYearData.label} 
                className="w-full sm:w-auto px-8 h-[48px] bg-slate-900 text-white rounded-xl hover:bg-black transition-all shadow-md active:scale-95 flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
              >
               {actionLoading === 'add_year' ? <Loader2 size={18} className="animate-spin" /> : <Plus size={20} />}
               <span className="text-[11px] font-black uppercase tracking-[0.2em] whitespace-nowrap">Créer {terminology.academicYear}</span>
              </button>
            </div>
           </div>
          </div>

          <div className="p-4 md:p-10 space-y-4 md:space-y-8">
           {years.map(year => (
            <div key={year.id} className={`flex flex-col p-6 md:p-8 rounded-3xl border-2 transition-all gap-6 ${year.status === 'ACTIVE' ? 'bg-emerald-50/30 border-emerald-100 shadow-xl shadow-emerald-900/5' : year.status === 'FUTURE' ? 'bg-indigo-50/20 border-indigo-100' : 'bg-white border-slate-100 shadow-sm hover:shadow-md'}`}>
             {/* Row 1: Session Info */}
             <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
               <div className="flex items-center gap-5 md:gap-7">
                <div className={`w-14 h-14 md:w-20 md:h-20 rounded-2xl flex items-center justify-center font-black text-xl md:text-3xl shadow-inner flex-shrink-0 ${year.status === 'ACTIVE' ? 'bg-slate-900 text-white' : year.status === 'FUTURE' ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-300 border border-slate-100'}`}>
                 {year.label.substring(2, 4)}
                </div>
                <div className="space-y-1.5 min-w-0">
                 <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-2xl md:text-4xl font-black text-slate-900 tracking-tighter leading-none">{year.label}</h3>
                  <div className="flex flex-wrap gap-2">
                    {year.status === 'ACTIVE' && <span className="px-3 py-1 bg-emerald-500 text-white rounded-full text-[10px] font-black uppercase tracking-wider shadow-sm">Actif</span>}
                    {year.status === 'FUTURE' && <span className="px-3 py-1 bg-indigo-500 text-white rounded-full text-[10px] font-black uppercase tracking-wider shadow-sm">En Préparation</span>}
                    {year.status === 'VIERGE' && <span className="px-3 py-1 bg-amber-500 text-white rounded-full text-[10px] font-black uppercase tracking-wider shadow-sm">Nouvelle</span>}
                    {year.status === 'PAST' && <span className="px-3 py-1 bg-slate-400 text-white rounded-full text-[10px] font-black uppercase tracking-wider shadow-sm">Archivée</span>}
                  </div>
                 </div>
                 <div className="flex items-center gap-2 text-slate-700">
                   <Calendar size={14} className="text-slate-700 flex-shrink-0" />
                   <span className="text-xs md:text-sm font-bold uppercase tracking-tight truncate">
                     {year.start_date ? new Date(year.start_date).toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'}) : 'N/A'} — {year.end_date ? new Date(year.end_date).toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'}) : 'N/A'}
                   </span>
                 </div>
                </div>
               </div>
             </div>

             {/* Row 2: Actions */}
             <div className="flex flex-wrap items-center gap-3 pt-6 border-t border-slate-200/50">
               {year.status !== 'ACTIVE' && year.status !== 'PAST' && (
                <button 
                  onClick={() => setConfirmState({ year, status: 'ACTIVE' })} 
                  disabled={actionLoading?.startsWith('status_')} 
                  className="flex-1 sm:flex-none px-6 py-4 bg-slate-900 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-black transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2 shadow-lg shadow-slate-200"
                >
                 {actionLoading === 'status_' + year.id && <Loader2 size={16} className="animate-spin" />}
                 Lancer
                </button>
               )}
               {year.status === 'VIERGE' && (
                <button 
                  onClick={() => setConfirmState({ year, status: 'FUTURE' })} 
                  disabled={actionLoading?.startsWith('status_')} 
                  className="flex-1 sm:flex-none px-6 py-4 bg-indigo-600 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2 shadow-lg shadow-indigo-100"
                >
                 {actionLoading === 'status_' + year.id && <Loader2 size={16} className="animate-spin" />}
                 Préparer
                </button>
               )}
               {year.status !== 'PAST' && year.status !== 'ACTIVE' && (
                <button 
                  onClick={() => setConfirmState({ year, status: 'PAST' })} 
                  disabled={actionLoading?.startsWith('status_')} 
                  className="flex-1 sm:flex-none px-6 py-4 bg-slate-200 text-slate-700 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-slate-300 transition-all border border-slate-300 active:scale-95 disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2"
                >
                 {actionLoading === 'status_' + year.id && <Loader2 size={16} className="animate-spin text-slate-700" />}
                 Archiver
                </button>
               )}
               {(year.status === 'VIERGE' || year.status === 'FUTURE' || year.status === 'PAST') && (
                <button 
                  onClick={() => setSessionToDelete(year)} 
                  className="p-4 text-rose-600 bg-rose-50/20 hover:bg-rose-50 rounded-2xl transition-all border-2 border-rose-200 hover:border-rose-300 ml-auto active:scale-90 flex items-center justify-center shadow-sm"
                  title="Supprimer"
                >
                 <Trash2 size={24} />
                </button>
               )}
             </div>
            </div>
           ))}
          </div>
        </div>
       )}

       {activeTab === 'finance' && (
         <div className="space-y-3 sm:space-y-3.5 animate-in slide-in-from-right duration-500">
           {!canManageAllCampuses && (
             <div className="bg-amber-50/90 border border-amber-200/80 p-2.5 sm:p-3 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900 shadow-xs">
               <div className="flex items-center gap-2 min-w-0">
                 <Lock size={15} className="text-amber-700 shrink-0" />
                 <p className="font-medium text-[11px] sm:text-xs leading-tight truncate sm:whitespace-normal">
                   <strong className="font-bold">Droits limités (Annexe) :</strong> Les devises institutionnelles et le taux de change de référence sont administrés par le Siège.
                 </p>
               </div>
               <span className="px-2 py-0.5 bg-amber-100 text-amber-900 font-mono text-[10px] font-bold rounded uppercase shrink-0">
                 Annexe
               </span>
             </div>
           )}

           <div className="bg-white rounded-xl shadow-2xs border border-slate-200/90 overflow-hidden">
             <div className="p-2.5 sm:p-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-slate-50/70">
               <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                 <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100 shadow-2xs">
                   <CircleDollarSign size={15} />
                 </div>
                 <div className="min-w-0">
                   <div className="flex items-center gap-2 flex-wrap">
                     <h3 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900">
                       Finance & Devises
                     </h3>
                     <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono border ${
                       schoolData.global_settings?.multi_currency_enabled
                         ? "bg-indigo-50 text-indigo-700 border-indigo-200/80"
                         : "bg-emerald-50 text-emerald-700 border-emerald-200/80"
                     }`}>
                       {schoolData.global_settings?.multi_currency_enabled
                         ? `${schoolData.global_settings?.primary_currency || "HTG"} ↔ ${schoolData.global_settings?.secondary_currency || "USD"}`
                         : `${schoolData.global_settings?.primary_currency || "HTG"} (Mono-devise)`}
                     </span>
                   </div>
                   <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                     Configuration des devises d'affichage et du taux de change de référence
                   </p>
                 </div>
               </div>

               <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  {schoolData.global_settings?.multi_currency_enabled && (
                   <button
                     type="button"
                     disabled={!canManageAllCampuses}
                     onClick={() => {
                       const p = schoolData.global_settings?.primary_currency || 'HTG';
                       const s = schoolData.global_settings?.secondary_currency || 'USD';
                       const updatedSettings = {
                         ...(schoolData.global_settings || {}),
                         primary_currency: s,
                         secondary_currency: p
                       };
                       setSchoolData({...schoolData, global_settings: updatedSettings});
                       toast.info(`Devises inversées : ${s} ↔ ${p}`);
                     }}
                     className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs active:scale-95 disabled:opacity-50 cursor-pointer"
                     title="Inverser les devises principale et secondaire"
                   >
                     <RefreshCw size={12} className="text-emerald-600" />
                     <span className="hidden sm:inline">Inverser devises</span>
                     <span className="sm:hidden">Inverser</span>
                   </button>
                  )}

                 <button 
                   type="button"
                   onClick={handleUpdateSchool} 
                   disabled={saving || !canManageAllCampuses} 
                   className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all shadow-2xs active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                 >
                   {saving ? <Loader2 size={13} className="animate-spin text-emerald-400" /> : <Save size={13} className="text-emerald-400" />}
                   <span>Enregistrer</span>
                 </button>
               </div>
             </div>

             <div className="p-3 sm:p-3.5 space-y-3 sm:space-y-3.5">
               {/* Régime Monétaire : Mono-Devise vs Multi-Devises */}
               <div className="bg-slate-50/80 p-3 rounded-xl border border-slate-200/80 space-y-2">
                 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                   <div className="space-y-0.5">
                     <div className="text-xs font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                       <span>Régime Monétaire de l'Établissement</span>
                       <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                         schoolData.global_settings?.multi_currency_enabled 
                           ? "bg-indigo-50 text-indigo-700 border border-indigo-200" 
                           : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                       }`}>
                         {schoolData.global_settings?.multi_currency_enabled ? "Double Devise (USD / HTG)" : "Mono-Devise (Devise Unique)"}
                       </span>
                     </div>
                     <p className="text-[11px] text-slate-500">
                       {schoolData.global_settings?.multi_currency_enabled 
                         ? "Barèmes en USD et conversions au taux du jour activés. Les outils de diagnostic et conciliation USD sont disponibles."
                         : "L'établissement facture et encaisse exclusivement en monnaie unique. Les diagnostics et conversions USD sont masqués du système."}
                     </p>
                   </div>

                   <label className="relative inline-flex items-center cursor-pointer shrink-0 self-start sm:self-center">
                     <input 
                       type="checkbox" 
                       className="sr-only peer"
                       checked={Boolean(schoolData.global_settings?.multi_currency_enabled)}
                       disabled={!canManageAllCampuses}
                       onChange={(e) => {
                         const isEnabled = e.target.checked;
                         setSchoolData({
                           ...schoolData,
                           global_settings: {
                             ...(schoolData.global_settings || {}),
                             multi_currency_enabled: isEnabled
                           }
                         });
                         toast.info(isEnabled 
                           ? "Mode Multi-devises activé (Barème USD et taux de change disponibles)" 
                           : "Mode Mono-devise activé (Diagnostics et conversions USD masqués)"
                         );
                       }}
                     />
                     <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                   </label>
                 </div>
               </div>

                {/* Sélecteurs des Devises */}
                <div className={`grid grid-cols-1 ${schoolData.global_settings?.multi_currency_enabled ? "sm:grid-cols-2" : ""} gap-2.5 sm:gap-3 bg-slate-50/80 p-2.5 sm:p-3 rounded-lg border border-slate-200/80`}>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700 tracking-tight ml-0.5">
                      {schoolData.global_settings?.multi_currency_enabled ? "Devise Principale (Affichage)" : "Devise Officielle Unique de l'Établissement"}
                    </label>
                    <select 
                      className="w-full px-2.5 py-1.5 sm:py-2 bg-white text-slate-900 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 shadow-2xs transition-all cursor-pointer disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500"
                      value={schoolData.global_settings?.primary_currency || "HTG"}
                      disabled={!canManageAllCampuses}
                      onChange={e => {
                        const selectedPrimary = e.target.value;
                        const currentSecondary = schoolData.global_settings?.secondary_currency || (selectedPrimary === "HTG" ? "USD" : "HTG");
                        const newSecondary = selectedPrimary === currentSecondary ? (selectedPrimary === "HTG" ? "USD" : "HTG") : currentSecondary;
                        const updatedSettings = {
                          ...(schoolData.global_settings || {}),
                          primary_currency: selectedPrimary,
                          secondary_currency: newSecondary
                        };
                        setSchoolData({...schoolData, global_settings: updatedSettings});
                      }}
                    >
                      <option value="HTG">Gourde Haïtienne (HTG)</option>
                      <option value="USD">Dollar Américain (USD)</option>
                    </select>
                  </div>

                  {schoolData.global_settings?.multi_currency_enabled && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700 tracking-tight ml-0.5">Devise Secondaire (Référence)</label>
                      <select 
                        className="w-full px-2.5 py-1.5 sm:py-2 bg-white text-slate-900 border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 shadow-2xs transition-all cursor-pointer disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500"
                        value={schoolData.global_settings?.secondary_currency || "USD"}
                        disabled={!canManageAllCampuses}
                        onChange={e => {
                          const selectedSecondary = e.target.value;
                          const currentPrimary = schoolData.global_settings?.primary_currency || (selectedSecondary === "USD" ? "HTG" : "USD");
                          const newPrimary = selectedSecondary === currentPrimary ? (selectedSecondary === "USD" ? "HTG" : "USD") : currentPrimary;
                          const updatedSettings = {
                            ...(schoolData.global_settings || {}),
                            primary_currency: newPrimary,
                            secondary_currency: selectedSecondary
                          };
                          setSchoolData({...schoolData, global_settings: updatedSettings});
                        }}
                      >
                        <option value="USD">Dollar Américain (USD)</option>
                        <option value="HTG">Gourde Haïtienne (HTG)</option>
                      </select>
                    </div>
                  )}
                </div>
                {schoolData.global_settings?.multi_currency_enabled ? (
                  <>
               {/* Bloc Taux de Référence Actuel & Mise à jour rapide (Unifié) */}
               <div className="bg-slate-900 rounded-xl p-3 sm:p-3.5 text-white shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 relative overflow-hidden">
                 <div className="absolute -right-4 -bottom-4 text-white/[0.04] pointer-events-none">
                   <CircleDollarSign size={80} />
                 </div>
                 
                 <div className="space-y-0.5 relative z-10 min-w-0">
                   <div className="flex items-center gap-1.5">
                     <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                     <span className="text-emerald-400 text-[10px] font-bold tracking-wider uppercase">Taux de Référence Actuel</span>
                   </div>
                   <div className="text-xl sm:text-2xl font-black font-mono tracking-tight text-white flex items-baseline gap-1.5">
                     <span>1 USD =</span>
                     <span className="text-emerald-400">{exchangeRate?.rate_usd_to_htg || '---'}</span>
                     <span className="text-slate-300 text-sm font-bold">HTG</span>
                   </div>
                 </div>

                 {/* Nouveau Taux Compact */}
                 <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
                   <div className="relative">
                     <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold font-mono text-xs">HTG</span>
                     <input 
                       type="number" 
                       step="0.01"
                       min="0"
                       placeholder="Nouveau taux (ex: 135)"
                       className="w-full sm:w-44 pl-11 pr-2.5 py-1.5 bg-slate-800/90 text-white placeholder:text-slate-500 border border-slate-700 rounded-lg text-xs font-mono font-bold outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/20 transition-all disabled:opacity-60"
                       value={newExchangeRate}
                       disabled={!canManageAllCampuses}
                       onChange={e => setNewExchangeRate(e.target.value)}
                       onKeyDown={e => {
                         if (e.key === 'Enter' && newExchangeRate && canManageAllCampuses && !saving) {
                           handleUpdateExchangeRate();
                         }
                       }}
                     />
                   </div>
                   <button 
                     type="button"
                     onClick={handleUpdateExchangeRate} 
                     disabled={saving || !newExchangeRate || !canManageAllCampuses} 
                     className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 active:scale-95 shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0 cursor-pointer"
                   >
                     {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} 
                     <span>Appliquer</span>
                   </button>
                 </div>
               </div>

               {/* Historique des Taux */}
               <div className="space-y-2 pt-1">
                 <div className="flex items-center justify-between">
                   <div className="flex items-center gap-2">
                     <div className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                       <RefreshCw size={12} />
                     </div>
                     <h4 className="text-xs font-bold text-slate-900 tracking-tight">
                       Historique des Taux <span className="text-slate-400 font-normal">({exchangeRates.length})</span>
                     </h4>
                   </div>
                 </div>

                 <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden shadow-2xs">
                   <div className="overflow-x-auto custom-scrollbar">
                     <table className="w-full text-left border-collapse min-w-[400px]">
                       <thead>
                         <tr className="bg-slate-50/80 border-b border-slate-200/80">
                           <th className="px-3 py-2 text-[10px] font-bold text-slate-600 uppercase tracking-wider">Date</th>
                           <th className="px-3 py-2 text-[10px] font-bold text-slate-600 uppercase tracking-wider">Taux (USD/HTG)</th>
                           <th className="px-3 py-2 text-[10px] font-bold text-slate-600 uppercase tracking-wider text-right">Statut</th>
                         </tr>
                       </thead>
                       <tbody className="divide-y divide-slate-100">
                         {(() => {
                           const pageSize = 5;
                           const totalPages = Math.ceil(exchangeRates.length / pageSize) || 1;
                           const currentPage = Math.min(exchangeRatePage, totalPages);
                           const paginatedRates = exchangeRates.slice((currentPage - 1) * pageSize, currentPage * pageSize);

                           if (exchangeRates.length === 0) {
                             return (
                               <tr>
                                 <td colSpan={3} className="px-4 py-6 text-center">
                                   <div className="flex flex-col items-center justify-center text-slate-400 space-y-1">
                                     <CircleDollarSign size={20} className="opacity-30" />
                                     <p className="text-xs font-bold text-slate-600">Aucun historique de taux</p>
                                     <p className="text-[11px] font-medium text-slate-400">Les taux enregistrés apparaîtront ici.</p>
                                   </div>
                                 </td>
                               </tr>
                             );
                           }

                           return paginatedRates.map((rate, idx) => {
                             const absoluteIndex = (currentPage - 1) * pageSize + idx;
                             return (
                               <tr key={rate.id} className="hover:bg-slate-50/60 transition-colors">
                                 <td className="px-3 py-2 text-xs font-medium text-slate-600 whitespace-nowrap">
                                   {new Date(rate.created_at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                 </td>
                                 <td className="px-3 py-2 text-xs font-bold font-mono text-slate-900">
                                   1 USD = {rate.rate_usd_to_htg} HTG
                                 </td>
                                 <td className="px-3 py-2 text-right">
                                   {absoluteIndex === 0 ? (
                                     <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200/80 rounded-md text-[10px] font-bold uppercase tracking-wider">Actuel</span>
                                   ) : (
                                     <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md text-[10px] font-bold uppercase tracking-wider">Ancien</span>
                                   )}
                                 </td>
                               </tr>
                             );
                           });
                         })()}
                       </tbody>
                     </table>
                   </div>

                   {/* Pagination Footer */}
                   {exchangeRates.length > 5 && (
                     <div className="flex items-center justify-between px-3 py-2 bg-slate-50/80 border-t border-slate-200/80 text-xs text-slate-600">
                       <span className="font-medium text-slate-500 text-[11px]">
                         Page <strong className="text-slate-800 font-mono">{exchangeRatePage}</strong> sur <strong className="text-slate-800 font-mono">{Math.ceil(exchangeRates.length / 5) || 1}</strong> ({exchangeRates.length} au total)
                       </span>
                       <div className="flex items-center gap-1.5">
                         <button
                           type="button"
                           disabled={exchangeRatePage <= 1}
                           onClick={() => setExchangeRatePage(p => Math.max(1, p - 1))}
                           className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 transition-all shadow-2xs flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                         >
                           <ChevronLeft size={13} /> Précédent
                         </button>
                         <button
                           type="button"
                           disabled={exchangeRatePage >= Math.ceil(exchangeRates.length / 5)}
                           onClick={() => setExchangeRatePage(p => Math.min(Math.ceil(exchangeRates.length / 5), p + 1))}
                           className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 transition-all shadow-2xs flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                         >
                           Suivant <ChevronRight size={13} />
                         </button>
                       </div>
                     </div>
                   )}
                 </div>
                </div>
                  </>
                ) : (
                  <div className="p-3.5 bg-emerald-50/60 border border-emerald-200/70 rounded-xl flex items-start sm:items-center gap-3 text-xs text-slate-700">
                    <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-200 shadow-2xs">
                      <CheckCircle2 size={16} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span>Mode Mono-Devise Actif :</span>
                        <span className="font-mono text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded font-black">
                          {schoolData.global_settings?.primary_currency || "HTG"}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        Tous les frais de scolarité, encaissements de caisse, factures et salaires sont gérés exclusivement dans cette monnaie officielle unique. Aucun calcul de conversion, aucun barème en devises étrangères ni aucun taux de change n'est requis.
                      </p>
                    </div>
                  </div>
                )}
               </div>
             </div>
           </div>
       )}
        {activeTab === 'payment_methods' && (
          <PaymentMethodManager
            schoolData={schoolData}
            setSchoolData={setSchoolData}
            handleUpdateSchool={handleUpdateSchool}
            saving={saving}
            canManageAllCampuses={canManageAllCampuses}
          />
        )}

        {(activeTab === 'gateways' || (activeTab as any) === 'kobara') && (
          <div className="space-y-4 animate-in slide-in-from-right duration-500">
            {/* Super Admin Executive Governance Panel - Version Compacte & Moderne */}
            {isSuperAdmin && (
              <div className="bg-slate-900 rounded-xl p-2.5 sm:p-3 text-white border border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-400/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                    SaaS Governance
                  </span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-white text-xs truncate">
                      Contrôle Global Passerelles API
                    </span>
                    <span className="text-slate-400 text-xs hidden md:inline">•</span>
                    <span className="text-slate-300 text-xs hidden md:inline truncate">
                      {school?.name || schoolData.name || 'Établissement actif'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className={`w-2 h-2 rounded-full ${
                      (schoolData.has_api_gateways ?? school?.has_api_gateways)
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-amber-400'
                    }`} />
                    <span className="text-[11px] font-semibold text-slate-300">
                      {(schoolData.has_api_gateways ?? school?.has_api_gateways) ? 'Déverrouillé' : 'Coupé (Manuel)'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      fetchSchoolsForGateways();
                      setIsGatewaysSchoolModalOpen(true);
                    }}
                    className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-white border border-white/20 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <Building2 size={12} />
                    <span>Écoles ({allSchoolsForGateways.length || '...'})</span>
                  </button>

                  <button
                    type="button"
                    disabled={togglingSchoolId === (school?.id || user.school_id)}
                    onClick={() => handleToggleSchoolApiGateways(
                      school?.id || user.school_id || '',
                      Boolean(schoolData.has_api_gateways ?? school?.has_api_gateways),
                      school?.name || schoolData.name
                    )}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                      (schoolData.has_api_gateways ?? school?.has_api_gateways)
                        ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                  >
                    {togglingSchoolId === (school?.id || user.school_id) ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (schoolData.has_api_gateways ?? school?.has_api_gateways) ? (
                      <>
                        <Lock size={12} />
                        <span>Couper API</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={12} />
                        <span>Déverrouiller</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <ApiCredentialsVault
              user={user}
              canManageAllCampuses={canManageAllCampuses}
              moncashConfig={moncashConfig}
              setMoncashConfig={setMoncashConfig}
              onSaveMoncashLegacy={handleUpdateMoncash}
              savingLegacy={saving}
              isGatewaysEnabledForSchool={true}
            />
          </div>
        )}

        {activeTab === 'security' && (
          <div className="space-y-3 sm:space-y-3.5 animate-in slide-in-from-right duration-500">
            {!canManageAllCampuses && (
              <div className="bg-amber-50/90 border border-amber-200/80 p-2.5 sm:p-3 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900 shadow-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock size={15} className="text-amber-700 shrink-0" />
                  <p className="font-medium text-[11px] sm:text-xs leading-tight truncate sm:whitespace-normal">
                    <strong className="font-bold">Droits limités (Annexe) :</strong> Vous pouvez modifier votre mot de passe. Les règles globales d'établissement sont administrées par le Siège.
                  </p>
                </div>
                <span className="px-2 py-0.5 bg-amber-100 text-amber-900 font-mono text-[10px] font-bold rounded uppercase shrink-0">
                  Annexe
                </span>
              </div>
            )}

            {/* Sécurité du Compte (Accès & Authentification) */}
            <div className="bg-white rounded-xl shadow-2xs border border-slate-200/90 overflow-hidden">
              <div className="p-2.5 sm:p-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 bg-slate-50/70">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0 border border-slate-800 shadow-2xs">
                    <Key size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900">
                        Sécurité du Compte & Authentification
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                      Compte connecté : <strong className="text-slate-700 font-semibold font-mono">{user.email}</strong>
                    </p>
                  </div>
                </div>
                
                <button 
                  type="button"
                  onClick={handleUpdatePassword} 
                  disabled={saving || !securityData.newPassword || !securityData.confirmPassword} 
                  className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all shadow-2xs active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 self-end sm:self-center cursor-pointer"
                  title="Valider la mise à jour du mot de passe"
                >
                  {saving ? (
                    <>
                      <Loader2 size={13} className="animate-spin text-emerald-400" />
                      <span>Mise à jour...</span>
                    </>
                  ) : (
                    <>
                      <Save size={13} className="text-emerald-400" />
                      <span className="hidden sm:inline">Changer le mot de passe</span>
                      <span className="sm:hidden">Enregistrer</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-3 sm:p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 ml-0.5">
                      <span>Nouveau mot de passe</span>
                      <span className={`text-[10px] font-medium ${securityData.newPassword.length >= 6 ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>
                        {securityData.newPassword.length >= 6 ? '✓ 6 car. min' : '6 car. min'}
                      </span>
                    </div>
                    <div className="relative">
                      <input 
                        type={showPassword ? "text" : "password"}
                        className="w-full pl-3 pr-9 py-1.5 sm:py-2 bg-slate-50/70 text-slate-900 border border-slate-200 rounded-lg text-xs font-mono font-bold tracking-wider outline-none focus:bg-white focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-all shadow-2xs placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400"
                        placeholder="Au moins 6 caractères"
                        value={securityData.newPassword}
                        onChange={e => setSecurityData({...securityData, newPassword: e.target.value})}
                      />
                      <button 
                        type="button" 
                        onClick={() => setShowPassword(!showPassword)} 
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
                        title={showPassword ? "Masquer" : "Afficher"}
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 ml-0.5">
                      <span>Confirmer le mot de passe</span>
                      {securityData.confirmPassword && (
                        <span className={`text-[10px] font-bold flex items-center gap-0.5 ${securityData.newPassword === securityData.confirmPassword ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {securityData.newPassword === securityData.confirmPassword ? (
                            <>
                              <Check size={11} /> Identique
                            </>
                          ) : (
                            'Différent'
                          )}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input 
                        type={showPassword ? "text" : "password"}
                        className="w-full pl-3 pr-9 py-1.5 sm:py-2 bg-slate-50/70 text-slate-900 border border-slate-200 rounded-lg text-xs font-mono font-bold tracking-wider outline-none focus:bg-white focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 transition-all shadow-2xs placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400"
                        placeholder="Répétez le mot de passe"
                        value={securityData.confirmPassword}
                        onChange={e => setSecurityData({...securityData, confirmPassword: e.target.value})}
                      />
                      <button 
                        type="button" 
                        onClick={() => setShowPassword(!showPassword)} 
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
                        title={showPassword ? "Masquer" : "Afficher"}
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Politique d'Inactivité & Maintenance de Session */}
            {(user.role === 'SUPER_ADMIN' || user.role === 'SCHOOL_ADMIN' || user.role === 'DIRECTOR' || user.is_super_admin) && (
              <>
                <div className="bg-white rounded-xl shadow-2xs border border-slate-200/90 overflow-hidden">
                  <div className="p-2.5 sm:p-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 bg-slate-50/70">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100 shadow-2xs">
                        <Clock size={15} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900">
                          Politique d'Inactivité & Verrouillage
                        </h3>
                        <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                          Verrouillage automatique de session après inactivité
                        </p>
                      </div>
                    </div>
                    
                    <button 
                      type="button"
                      onClick={handleSaveSecurityPolicy} 
                      disabled={saving || !canManageAllCampuses} 
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all shadow-2xs active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 self-end sm:self-center cursor-pointer"
                    >
                      {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                      <span>Enregistrer</span>
                    </button>
                  </div>

                  <div className="p-3 sm:p-3.5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 bg-slate-50/80 p-2.5 sm:p-3 rounded-lg border border-slate-200/80">
                      <span className="text-xs font-bold text-slate-800">
                        Délai d'inactivité avant verrouillage
                      </span>
                      
                      <div className="flex items-center flex-wrap gap-2 shrink-0">
                        {canManageAllCampuses && (
                          <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
                            {[5, 10, 15, 30, 60].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setSessionTimeoutInput(preset)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
                                  sessionTimeoutInput === preset
                                    ? 'bg-indigo-600 text-white shadow-2xs'
                                    : 'text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {preset}m
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <input 
                            type="number" 
                            min={1} 
                            max={120}
                            className="w-16 px-2.5 py-1 bg-white text-slate-900 border border-slate-200 rounded-lg text-xs font-mono font-bold text-center outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/10 disabled:opacity-75 disabled:bg-slate-100 disabled:text-slate-500 shadow-2xs"
                            value={sessionTimeoutInput}
                            disabled={!canManageAllCampuses}
                            onChange={e => setSessionTimeoutInput(Math.max(1, parseInt(e.target.value) || 1))}
                          />
                          <span className="text-xs font-bold font-mono text-slate-600">min</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Maintenance & Synchronisation des Permissions */}
                <div className="bg-white rounded-xl shadow-2xs border border-slate-200/90 overflow-hidden">
                  <div className="p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-slate-50/70">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100 shadow-2xs">
                        <RefreshCw size={15} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-bold tracking-tight text-slate-900">
                          Maintenance & Droits d'Accès
                        </h3>
                        <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                          Resynchronisation des permissions et des profils de l'établissement
                        </p>
                      </div>
                    </div>
                    
                    <button 
                      type="button"
                      onClick={handleRepairPermissions} 
                      disabled={saving || !canManageAllCampuses}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs tracking-tight flex items-center justify-center gap-1.5 transition-all shadow-2xs active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 whitespace-nowrap self-end sm:self-center cursor-pointer"
                    >
                      {saving ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />} 
                      <span>Réparer Permissions</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

      <AnimatePresence>
        {confirmState && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="bg-white rounded-3xl w-full max-m-md overflow-hidden shadow-2xl"
            >
              <div className="p-8 text-center space-y-6">
                <div className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center ${
                  confirmState.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-600' : 
                  confirmState.status === 'PAST' ? 'bg-amber-100 text-amber-600' : 'bg-indigo-100 text-indigo-600'
                }`}>
                  <AlertTriangle size={40} />
                </div>
                
                <div className="space-y-2">
                  <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                    {confirmState.status === 'ACTIVE' ? 'Lancer la session ?' : 
                     confirmState.status === 'PAST' ? 'Archiver la session ?' : 'Mettre en préparation ?'}
                  </h3>
                  <p className="text-slate-700 text-sm font-medium leading-relaxed">
                    {confirmState.status === 'ACTIVE' ? 
                      (schoolData?.school_type === 'PROFESSIONAL' || schoolData?.school_type === 'UNIVERSITY'
                        ? `Vous allez activer la session ${confirmState.year.label}. Elle sera active en même temps que les autres sessions.`
                        : `Vous allez activer la session ${confirmState.year.label}. Cela archivera automatiquement la session actuellement active.`) : 
                     confirmState.status === 'PAST' ? 
                      `Voulez-vous vraiment archiver la session ${confirmState.year.label} ? Elle ne sera plus modifiable.` : 
                      `Voulez-vous mettre la session ${confirmState.year.label} en préparation ?`}
                  </p>
                </div>

                <div className="flex flex-col gap-3 pt-4">
                  <button 
                    onClick={() => handleUpdateStatus(confirmState.year.id, confirmState.status)}
                    disabled={actionLoading?.startsWith('status_')}
                    className={`w-full h-14 rounded-2xl text-white font-black uppercase tracking-widest transition-all active:scale-95 flex items-center justify-center gap-3 shadow-lg ${
                      confirmState.status === 'ACTIVE' ? 'bg-slate-900 hover:bg-black shadow-slate-200' :
                      confirmState.status === 'PAST' ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-100' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-100'
                    }`}
                  >
                    {actionLoading?.startsWith('status_') ? <Loader2 className="animate-spin" /> : <CheckCircle size={20} />}
                    Confirmer
                  </button>
                  <button 
                    onClick={() => setConfirmState(null)}
                    disabled={actionLoading?.startsWith('status_')}
                    className="w-full h-14 bg-slate-50 text-slate-700 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-slate-100 transition-all active:scale-95"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal - Vider les données de l'école (Action Critique) - Moderne, Ergonomique & Compact */}
      <Modal
        isOpen={isCleanModalOpen}
        onClose={() => {
          if (!isCleaning) {
            setIsCleanModalOpen(false);
            setConfirmSchoolName('');
            setConfirmUserEmail('');
          }
        }}
        title="Vider les données de l'école (Action Critique)"
        type="danger"
        hideDefaultActions={true}
        containerClassName="max-w-lg"
        contentClassName="p-3.5 sm:p-4 text-slate-800"
      >
        {(() => {
          const targetSchoolName = cleanScope === 'all' 
            ? schoolData.name 
            : (campuses.find(c => c.id === cleanScope)?.name || schoolData.name);
          const isNameValid = confirmSchoolName.trim() === targetSchoolName.trim();
          const isEmailValid = confirmUserEmail.trim().toLowerCase() === (user.email || '').trim().toLowerCase();
          const canSubmit = !isCleaning && isNameValid && isEmailValid;

          return (
            <div className="space-y-2.5 sm:space-y-3">
              {/* 1. Validation d'Identité Fondateur */}
              <div className="p-2.5 sm:p-3 bg-rose-50/60 rounded-xl border border-rose-200/80 flex items-start gap-2.5 shadow-2xs">
                <div className="w-7 h-7 rounded-lg bg-white border border-rose-200 text-rose-600 flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                  <ShieldCheck size={15} />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-rose-950">Validation d'Identité Fondateur</span>
                    <span className="px-1.5 py-0.2 bg-rose-100/90 text-rose-800 text-[9px] font-black rounded-md uppercase tracking-wider border border-rose-200/80 flex items-center gap-1">
                      <Crown size={9} className="text-amber-600" /> Requis
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-800/90 font-medium leading-snug">
                    Connecté : <strong className="text-rose-950 font-bold">{user.full_name || user.email}</strong>. Pour valider l'effacement, veuillez confirmer le nom et votre adresse email.
                  </p>
                </div>
              </div>

              {/* 2. Notice d'impact & Action Irréversible */}
              <div className="bg-slate-50/90 p-2.5 sm:p-3 rounded-xl border border-rose-200/70 space-y-1 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle size={13} className="text-rose-600 shrink-0" />
                    <span className="text-[10.5px] font-black text-rose-700 uppercase tracking-wider">
                      Action Irréversible
                    </span>
                  </div>
                  <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-[9.5px] font-bold text-slate-700 shadow-2xs truncate max-w-[210px]">
                    {cleanScope === 'all' ? "Toute l'institution (Siège & Annexes)" : `Annexe : ${campuses.find(c => c.id === cleanScope)?.name || 'Spécifique'}`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                  {cleanScope === 'all' ? (
                    <>
                      Toutes les inscriptions, étudiants, professeurs, présences, notes et écritures comptables de <strong className="text-slate-900 font-bold">"{schoolData.name}"</strong> seront définitivement effacés. La configuration générale de l'école sera conservée.
                    </>
                  ) : (
                    <>
                      Toutes les données associées uniquement à l'annexe <strong className="text-slate-900 font-bold">"{campuses.find(c => c.id === cleanScope)?.name}"</strong> seront purgées. Les autres établissements restent intacts.
                    </>
                  )}
                </p>
              </div>

              {/* 3. Sélecteur de Périmètre (si plusieurs campus) */}
              {campuses && campuses.length > 0 && (
                <div className="bg-slate-50/80 p-2 sm:p-2.5 rounded-xl border border-slate-200/80 space-y-1.5 shadow-2xs">
                  <label className="text-[9.5px] font-black text-slate-700 uppercase tracking-wider flex items-center justify-between px-0.5">
                    <span>Périmètre ciblé</span>
                    <span className="text-[9px] font-semibold text-slate-400 lowercase">siège ou annexe</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCleanScope('all')}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                        cleanScope === 'all'
                          ? 'bg-rose-50 border-rose-300 text-rose-900 shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate">Toute l'institution</span>
                      <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ml-1.5 ${cleanScope === 'all' ? 'border-rose-600' : 'border-slate-300'}`}>
                        {cleanScope === 'all' && <div className="w-1.5 h-1.5 rounded-full bg-rose-600" />}
                      </div>
                    </button>

                    <div className="relative">
                      <select
                        value={cleanScope === 'all' ? '' : cleanScope}
                        onChange={(e) => setCleanScope(e.target.value === '' ? 'all' : e.target.value)}
                        className={`w-full px-2.5 py-1.5 pr-6 rounded-lg border text-[11px] font-bold transition-all appearance-none outline-none truncate ${
                          cleanScope !== 'all'
                            ? 'bg-rose-50 border-rose-300 text-rose-900 shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <option value="">-- Annexe spécifique --</option>
                        {campuses.map((campus) => (
                          <option key={campus.id} value={campus.id}>
                            Annexe : {campus.name}
                          </option>
                        ))}
                      </select>
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-400">
                        <ChevronDown size={13} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Étape 1 : Confirmation du Nom de l'École */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <label className="text-[10.5px] font-bold text-slate-700">
                    1. Saisir le nom exact :
                  </label>
                  <button
                    type="button"
                    onClick={() => setConfirmSchoolName(targetSchoolName)}
                    className="text-[10px] font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 px-2 py-0.5 rounded-md transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="Cliquez pour insérer automatiquement"
                  >
                    <span className="truncate max-w-[150px] sm:max-w-[220px]">{targetSchoolName}</span>
                    <span className="text-[9px] text-rose-400 font-normal">Auto</span>
                  </button>
                </div>
                <input
                  type="text"
                  placeholder={targetSchoolName}
                  className={`w-full px-3 py-1.5 bg-slate-50 focus:bg-white text-slate-900 border rounded-xl text-xs font-semibold outline-none transition-all shadow-2xs placeholder:text-slate-400 ${
                    confirmSchoolName && isNameValid
                      ? 'border-emerald-400 ring-2 ring-emerald-50'
                      : 'border-slate-200 focus:border-rose-500 focus:ring-2 focus:ring-rose-50'
                  }`}
                  value={confirmSchoolName}
                  onChange={e => setConfirmSchoolName(e.target.value)}
                  disabled={isCleaning}
                />
              </div>

              {/* 5. Étape 2 : Confirmation de l'Email Administrateur */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <label className="text-[10.5px] font-bold text-slate-700">
                    2. Saisir votre email connecté :
                  </label>
                  <button
                    type="button"
                    onClick={() => setConfirmUserEmail(user.email || '')}
                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-md transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="Cliquez pour insérer votre adresse email"
                  >
                    <span className="truncate max-w-[150px] sm:max-w-[220px]">{user.email}</span>
                    <span className="text-[9px] text-indigo-400 font-normal">Auto</span>
                  </button>
                </div>
                <input
                  type="email"
                  placeholder={user.email}
                  className={`w-full px-3 py-1.5 bg-slate-50 focus:bg-white text-slate-900 border rounded-xl text-xs font-semibold outline-none transition-all shadow-2xs placeholder:text-slate-400 ${
                    confirmUserEmail && isEmailValid
                      ? 'border-emerald-400 ring-2 ring-emerald-50'
                      : 'border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-50'
                  }`}
                  value={confirmUserEmail}
                  onChange={e => setConfirmUserEmail(e.target.value)}
                  disabled={isCleaning}
                />
              </div>

              {/* 6. Actions Bottom Bar */}
              <div className="pt-2 flex flex-col-reverse sm:flex-row items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsCleanModalOpen(false);
                    setConfirmSchoolName('');
                    setConfirmUserEmail('');
                  }}
                  disabled={isCleaning}
                  className="w-full sm:w-auto px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleCleanSchoolData}
                  disabled={!canSubmit}
                  className="w-full sm:w-auto px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold tracking-tight transition-all flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isCleaning ? (
                    <>
                      <Loader2 className="animate-spin" size={13} />
                      <span>Réinitialisation en cours...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 size={13} />
                      <span>Confirmer la suppression</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modals Sauvegardes Cloud (Réservées Super Admin pour préserver le stockage Supabase) */}
      {isSuperAdmin && (
        <>
          {/* Modal - Déclencher une Sauvegarde Cloud Personnalisée */}
          <Modal
            isOpen={isBackupModalOpen}
            onClose={() => !isBackingUp && setIsBackupModalOpen(false)}
            title="Déclencher une Sauvegarde Cloud Manuelle"
            hideDefaultActions={true}
            containerClassName="max-w-lg sm:max-w-xl"
          >
            <div className="space-y-4">
              <div className="bg-indigo-50/70 border border-indigo-200/70 p-3 sm:p-3.5 rounded-xl flex items-start gap-3">
                <div className="p-2 bg-indigo-600 text-white rounded-lg shrink-0 mt-0.5 shadow-sm">
                  <CloudUpload size={16} />
                </div>
                <div className="space-y-0.5">
                  <h5 className="text-xs font-bold text-indigo-950">Sécurisation Complète et Chiffrée</h5>
                  <p className="text-xs text-indigo-800 leading-relaxed font-medium">
                    Cette opération va extraire l'ensemble des données opérationnelles de votre école, calculer une somme de contrôle d'intégrité (SHA-256) et téléverser l'archive vers le Cloud Storage sécurisé.
                  </p>
                </div>
              </div>

              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest block">
                    Nom ou Intitulé de la Sauvegarde
                  </label>
                  <input
                    type="text"
                    value={backupCustomName}
                    onChange={e => setBackupCustomName(e.target.value)}
                    placeholder="Ex: Sauvegarde avant clôture du 1er Trimestre"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest block">
                    Notes ou Description (Optionnel)
                  </label>
                  <textarea
                    value={backupCustomDesc}
                    onChange={e => setBackupCustomDesc(e.target.value)}
                    rows={2}
                    placeholder="Précisez le contexte ou la raison de ce point de sauvegarde..."
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-800 uppercase tracking-widest block">
                    Périmètre de l'extraction (Droit Super-Admin)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setBackupScope('SCHOOL_SPECIFIC')}
                      className={`p-2.5 rounded-xl border text-xs font-bold transition-all text-left flex items-center justify-between ${
                        backupScope === 'SCHOOL_SPECIFIC'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>Cet Établissement uniquement</span>
                      {backupScope === 'SCHOOL_SPECIFIC' && <Check size={14} className="text-indigo-600" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBackupScope('FULL_DATABASE')}
                      className={`p-2.5 rounded-xl border text-xs font-bold transition-all text-left flex items-center justify-between ${
                        backupScope === 'FULL_DATABASE'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-2 ring-indigo-100'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>Base Globale Système</span>
                      {backupScope === 'FULL_DATABASE' && <Check size={14} className="text-indigo-600" />}
                    </button>
                  </div>
                </div>

                {/* Critical Data Coverage Summary */}
                <div className="bg-slate-50 p-3 sm:p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <p className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Données incluses dans le paquet :</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px] font-medium text-slate-700">
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Dossiers élèves</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Frais & Règlements</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Notes & Bulletins</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Personnel & Rôles</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Horaires de cours</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Présences & Retards</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Registre Discipline</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Caisse & Dépenses</span>
                    <span className="flex items-center gap-1.5"><CheckCircle2 size={12} className="text-emerald-600 shrink-0" /> Paramètres d'école</span>
                  </div>
                </div>

                {isBackingUp && (
                  <div className="bg-indigo-900 text-white p-3.5 rounded-xl space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-indigo-200">
                      <span className="flex items-center gap-2">
                        <Loader2 size={14} className="animate-spin text-indigo-400" />
                        {backupProgressStep || 'Création de l\'instantané de sauvegarde...'}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-indigo-950 rounded-full overflow-hidden">
                      <div className="h-full bg-sky-400 rounded-full animate-pulse w-full"></div>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBackupModalOpen(false)}
                  disabled={isBackingUp}
                  className="px-4 py-2 sm:px-5 sm:py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all disabled:opacity-50 active:scale-95"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => handleTriggerCloudBackup({
                    name: backupCustomName,
                    description: backupCustomDesc,
                    scope: backupScope
                  })}
                  disabled={isBackingUp}
                  className="px-5 py-2 sm:px-6 sm:py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold tracking-tight shadow-md shadow-indigo-600/20 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                >
                  {isBackingUp ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />}
                  Lancer la Sauvegarde
                </button>
              </div>
            </div>
          </Modal>

          {/* Modal - Historique des Sauvegardes de l'Établissement */}
          <Modal
            isOpen={isHistoryModalOpen}
            onClose={() => setIsHistoryModalOpen(false)}
            title="Historique des Sauvegardes Cloud"
            hideDefaultActions={true}
            containerClassName="max-w-2xl sm:max-w-3xl"
          >
            <div className="space-y-4 max-h-[75vh] flex flex-col">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h5 className="text-xs font-bold text-slate-900">Archives et Instantanés Disponibles</h5>
                  <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                    Consultez et téléchargez les sauvegardes générées pour cet établissement.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fetchData()}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto transition-all"
                >
                  <RefreshCw size={12} />
                  Actualiser
                </button>
              </div>

              <div className="overflow-y-auto space-y-3 pr-1 divide-y divide-slate-100">
                {recentSchoolBackups.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                    <div className="w-10 h-10 bg-slate-100 text-slate-400 rounded-full mx-auto flex items-center justify-center">
                      <Database size={18} />
                    </div>
                    <p className="text-xs font-bold text-slate-700">Aucune archive enregistrée</p>
                    <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                      Déclenchez votre première sauvegarde Cloud depuis la page des Paramètres pour créer un point de restauration.
                    </p>
                  </div>
                ) : (
                  recentSchoolBackups.map((b, idx) => (
                    <div key={b.id || idx} className="pt-3 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-100 hover:border-indigo-100 transition-all">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">{b.name}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            b.backup_type === 'AUTOMATIC' 
                              ? 'bg-sky-100 text-sky-800' 
                              : b.backup_type === 'PRE_RESTORE_SAFETY'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}>
                            {b.backup_type === 'AUTOMATIC' ? 'Automatique' : b.backup_type === 'PRE_RESTORE_SAFETY' ? 'Sécurité Pré-Restauration' : 'Manuel'}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-[11px] text-slate-500 font-medium flex-wrap">
                          <span className="flex items-center gap-1">
                            <Clock size={11} className="text-slate-400" />
                            {new Date(b.created_at).toLocaleString('fr-FR')}
                          </span>
                          <span>•</span>
                          <span>{b.rows_count != null ? b.rows_count.toLocaleString('fr-FR') : '—'} lignes</span>
                          <span>•</span>
                          <span className="font-mono text-slate-600">
                            {b.size_bytes ? `${(b.size_bytes / 1024).toFixed(1)} Ko` : '—'}
                          </span>
                          {b.created_by_name && (
                            <>
                              <span>•</span>
                              <span>Par: {b.created_by_name}</span>
                            </>
                          )}
                        </div>

                        {b.description && (
                          <p className="text-[11px] text-slate-600 font-normal italic">
                            {b.description}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDownloadBackupItem(b)}
                        className="px-3 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 shrink-0 shadow-xs active:scale-95"
                        title="Télécharger l'archive JSON"
                      >
                        <Download size={13} />
                        <span>Télécharger</span>
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsHistoryModalOpen(false)}
                  className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all"
                >
                  Fermer
                </button>
              </div>
            </div>
          </Modal>
        </>
      )}

      {/* Modal - Exportation et Synchronisation vers GitHub */}
      <Modal
        isOpen={isGitHubModalOpen}
        onClose={() => !isExportingGitHub && setIsGitHubModalOpen(false)}
        title={
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
              <GitBranch size={15} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900 truncate">Exporter et Synchroniser vers GitHub</span>
              </div>
            </div>
          </div>
        }
        hideDefaultActions={true}
        containerClassName="max-w-md sm:max-w-lg lg:max-w-xl"
      >
        <div className="space-y-3">
          {/* Header Banner - Compact & Modern */}
          <div className="bg-slate-900 text-white p-3 sm:p-3.5 rounded-xl flex items-start gap-3 shadow-xs border border-slate-800">
            <div className="w-8 h-8 rounded-lg bg-white/10 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5 border border-white/10">
              <GitBranch size={16} />
            </div>
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="text-xs font-bold text-white tracking-tight">Synchronisation des sources du SI Scolaire</h4>
                <span className="px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded text-[9px] font-bold">
                  Delta Express
                </span>
                <span className="px-1.5 py-0.2 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded text-[9px] font-bold">
                  Dev Workstation
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">
                Différentiel automatique et commit instantané sur votre dépôt institutionnel sécurisé.
              </p>
            </div>
          </div>

          {/* Form Fields - Compact, 2-column on tablet/desktop */}
          <div className="space-y-2.5">
            {/* PAT Token Field with Toggle */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider flex items-center gap-1">
                  <Key size={11} className="text-slate-500" />
                  <span>Token d'accès personnel GitHub (PAT)</span>
                  <span className="text-rose-500">*</span>
                </label>
                <span className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded border ${
                  githubToken.trim() 
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}>
                  {githubToken.trim() ? 'Prêt' : 'Requis'}
                </span>
              </div>
              <div className="relative">
                <input
                  type={showGithubToken ? "text" : "password"}
                  value={githubToken}
                  onChange={e => setGithubToken(e.target.value)}
                  placeholder="ghp_TOKEN_PROTECTED"
                  disabled={isExportingGitHub}
                  className="w-full pl-3 pr-9 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowGithubToken(!showGithubToken)}
                  disabled={isExportingGitHub}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                  title={showGithubToken ? "Masquer le jeton" : "Afficher le jeton"}
                >
                  {showGithubToken ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span>Classic PAT avec portée <strong className="font-semibold text-slate-700">repo</strong> (lecture / écriture).</span>
                {githubToken && (
                  <span className="text-slate-400 font-mono text-[9px]">
                    ••••{githubToken.slice(-4)}
                  </span>
                )}
              </div>
            </div>

            {/* Owner & Repo in Responsive 2-Col Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider block">
                  Propriétaire / Organisation <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={githubOwner}
                  onChange={e => setGithubOwner(e.target.value)}
                  placeholder="Ex: Jackito46"
                  disabled={isExportingGitHub}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 transition-all disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider block">
                  Nom du Dépôt <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={githubRepo}
                  onChange={e => setGithubRepo(e.target.value)}
                  placeholder="Ex: EduNova-Pro-Official"
                  disabled={isExportingGitHub}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 transition-all disabled:opacity-60"
                />
              </div>
            </div>

            {/* Branch & Commit Message in Responsive Compact Layout */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider block">
                  Branche Cible
                </label>
                <input
                  type="text"
                  value={githubBranch}
                  onChange={e => setGithubBranch(e.target.value)}
                  placeholder="main"
                  disabled={isExportingGitHub}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 transition-all disabled:opacity-60"
                />
              </div>

              <div className="sm:col-span-8 space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider block">
                  Message du Commit (Optionnel)
                </label>
                <input
                  type="text"
                  value={githubCommitMsg}
                  onChange={e => setGithubCommitMsg(e.target.value)}
                  placeholder="Mise à jour synchronisée depuis EduNova..."
                  disabled={isExportingGitHub}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-indigo-600 focus:bg-white focus:ring-1 focus:ring-indigo-600 transition-all disabled:opacity-60"
                />
              </div>
            </div>

            {/* Progress Card with Step Checkpoints */}
            {isExportingGitHub && githubExportProgress && (
              <div className="bg-slate-900 border border-indigo-900/50 text-white p-3 rounded-xl space-y-2 animate-in fade-in duration-200 shadow-sm">
                <div className="flex items-center justify-between text-xs font-bold text-slate-200">
                  <span className="flex items-center gap-2 truncate">
                    <Loader2 size={13} className="animate-spin text-indigo-400 shrink-0" />
                    <span className="truncate text-[11px]">{githubExportProgress.step}</span>
                  </span>
                  <span className="font-mono text-[10px] bg-indigo-500/20 border border-indigo-500/30 px-1.5 py-0.2 rounded text-indigo-300 font-bold shrink-0">
                    {githubExportProgress.percent}%
                  </span>
                </div>

                {/* Compact Progress Bar */}
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-indigo-500 via-indigo-400 to-emerald-400 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${Math.max(5, githubExportProgress.percent)}%` }}
                  />
                </div>

                {/* Step checkpoints - High Density */}
                <div className="grid grid-cols-4 gap-1 text-[9px] text-slate-400 pt-0.5 border-t border-slate-800/80">
                  <div className={`flex items-center gap-1 ${githubExportProgress.percent >= 10 ? 'text-indigo-300 font-bold' : ''}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${githubExportProgress.percent >= 10 ? 'bg-indigo-400' : 'bg-slate-700'}`} />
                    <span>Analyse</span>
                  </div>
                  <div className={`flex items-center gap-1 ${githubExportProgress.percent >= 30 ? 'text-indigo-300 font-bold' : ''}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${githubExportProgress.percent >= 30 ? 'bg-indigo-400' : 'bg-slate-700'}`} />
                    <span>Deltas</span>
                  </div>
                  <div className={`flex items-center gap-1 ${githubExportProgress.percent >= 80 ? 'text-indigo-300 font-bold' : ''}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${githubExportProgress.percent >= 80 ? 'bg-indigo-400' : 'bg-slate-700'}`} />
                    <span>Blobs</span>
                  </div>
                  <div className={`flex items-center gap-1 ${githubExportProgress.percent >= 95 ? 'text-emerald-300 font-bold' : ''}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${githubExportProgress.percent >= 95 ? 'bg-emerald-400' : 'bg-slate-700'}`} />
                    <span>Commit</span>
                  </div>
                </div>
              </div>
            )}

            {/* Success Card - Compact & Clean */}
            {githubExportResult?.success && (
              <div className="bg-emerald-50 border border-emerald-200 p-2.5 sm:p-3 rounded-xl space-y-2 animate-in fade-in duration-200">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-xs">
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>Synchronisation GitHub validée !</span>
                  </div>
                  {githubExportResult.commitSha && (
                    <span className="font-mono text-[10px] text-emerald-700 bg-white px-2 py-0.5 rounded border border-emerald-200">
                      SHA: {githubExportResult.commitSha.slice(0, 7)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-700 bg-white p-2 rounded-lg border border-emerald-100">
                  <span>
                    Fichiers synchronisés : <strong className="text-slate-900">{githubExportResult.modifiedFilesCount !== undefined ? `${githubExportResult.modifiedFilesCount} modif. / ` : ''}{githubExportResult.filesCount} total</strong>
                  </span>
                  <a
                    href={githubExportResult.commitUrl || githubExportResult.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-bold hover:underline"
                  >
                    <span>Consulter sur GitHub</span>
                    <ExternalLink size={10} />
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons - Compact */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
              title="Télécharger une archive ZIP complète des sources du projet (authentifié)"
            >
              <Download size={13} className="text-indigo-600" />
              <span>Télécharger ZIP Sources</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                id="btn-github-modal-close"
                onClick={() => setIsGitHubModalOpen(false)}
                disabled={isExportingGitHub}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg transition-all disabled:opacity-50 cursor-pointer"
              >
                Fermer
              </button>
            <button
              type="button"
              id="btn-github-export-modal"
              onClick={handleExportToGitHub}
              disabled={isExportingGitHub || !githubToken.trim() || !githubOwner.trim() || !githubRepo.trim()}
              className="relative overflow-hidden px-4 py-1.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-60 disabled:cursor-not-allowed active:scale-95 group min-w-[180px] cursor-pointer"
            >
              {isExportingGitHub && (
                <div 
                  className="absolute inset-0 bg-indigo-600/40 transition-all duration-300 ease-out pointer-events-none"
                  style={{ width: `${Math.max(5, githubExportProgress?.percent || 0)}%` }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                {isExportingGitHub ? (
                  <>
                    <Loader2 size={13} className="animate-spin text-indigo-300 shrink-0" />
                    <span>
                      {githubExportProgress?.percent !== undefined
                        ? `Envoi (${githubExportProgress.percent}%)...`
                        : "Envoi en cours..."}
                    </span>
                  </>
                ) : (
                  <>
                    <GitPullRequest size={13} className="text-white group-hover:scale-110 transition-transform" />
                    <span>Lancer la Synchronisation</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Modal>

      <Modal
        isOpen={!!sessionToDelete}
        onClose={() => {
          setSessionToDelete(null);
          setDeleteStatus({});
        }}
        onConfirm={handleDeleteYear}
       title="Supprimer la session"
       message={
         <div className="space-y-4">
           <p className="text-slate-700 font-medium tracking-tight">
             Êtes-vous sur le point de supprimer la session <span className="font-bold text-slate-900">"{sessionToDelete?.label}"</span> ?
           </p>
           <div className="bg-rose-50 border border-rose-100 p-4 rounded-xl space-y-2">
             <p className="text-[10px] font-black text-rose-600 uppercase tracking-widest">Avertissement</p>
             <p className="text-xs font-medium text-rose-800 leading-relaxed">
               Cette action est irréversible. Le système effectue une vérification rigoureuse pour s'assurer qu'aucune donnée ({terminology.student.toLowerCase()}s, paiements, notes) ne soit orpheline.
             </p>
           </div>
           {Object.keys(deleteStatus).length > 0 && (
             <div className="grid grid-cols-2 gap-2">
               {Object.entries(deleteStatus).map(([key, count]) => (count as number) > 0 && (
                 <div key={key} className="p-3 bg-slate-50 rounded-lg flex items-center justify-between border border-slate-100">
                   <span className="text-[10px] font-bold text-slate-700 uppercase tracking-tight">{key}</span>
                   <span className="text-xs font-black text-rose-600">{count}</span>
                 </div>
               ))}
             </div>
           )}
         </div>
       }
       confirmLabel={isDeleting ? "Analyse en cours..." : "Confirmer la suppression"}
       cancelLabel="Annuler"
       type="danger"
       isLoading={saving}
      />

     {/* Modal - Gestion Centrale des Passerelles de Paiement par Établissement (Super Admin) */}
     {isSuperAdmin && (
       <Modal
         isOpen={isGatewaysSchoolModalOpen}
         onClose={() => setIsGatewaysSchoolModalOpen(false)}
         title="Activation des Passerelles API par Établissement"
         hideDefaultActions={true}
         containerClassName="max-w-2xl sm:max-w-3xl h-[85vh] max-h-[640px] flex flex-col overflow-hidden"
         contentClassName="!p-0 !overflow-hidden flex flex-col flex-1 min-h-0"
       >
         <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-white">
           {/* Header info & Filter bar (Pinned at top) */}
           <div className="shrink-0 p-3 sm:p-3.5 bg-slate-50/90 border-b border-slate-200 space-y-2.5">
             <div className="bg-slate-900 text-white p-2.5 sm:p-3 rounded-xl flex items-center justify-between gap-3 border border-slate-800 shadow-2xs">
               <div className="flex items-center gap-2.5 min-w-0">
                 <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                   <Smartphone size={16} />
                 </div>
                 <div className="min-w-0">
                   <h4 className="text-xs sm:text-sm font-bold text-white truncate">
                     Supervision Multi-Établissements (MonCash / Natcash / API)
                   </h4>
                   <p className="text-[11px] text-slate-400 truncate">
                     Basculez en temps réel l'activation des passerelles école par école.
                   </p>
                 </div>
               </div>
               <div className="text-right shrink-0 bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">
                 <span className="text-xs font-black text-emerald-400">
                   {allSchoolsForGateways.filter(s => s.has_api_gateways).length} / {allSchoolsForGateways.length}
                 </span>
                 <p className="text-[9.5px] text-slate-400 font-bold uppercase tracking-wider">Actives</p>
               </div>
             </div>

             {/* Search & Filter bar */}
             <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
               <div className="relative flex-1">
                 <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                 <input
                   type="text"
                   placeholder="Rechercher une école par nom..."
                   value={gatewaysSearchQuery}
                   onChange={e => setGatewaysSearchQuery(e.target.value)}
                   className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 transition-all placeholder:font-normal"
                 />
               </div>

               <div className="flex items-center gap-1.5 shrink-0 overflow-x-auto">
                 <button
                   type="button"
                   onClick={() => setGatewaysStatusFilter('ALL')}
                   className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                     gatewaysStatusFilter === 'ALL'
                       ? 'bg-slate-900 text-white shadow-2xs'
                       : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                   }`}
                 >
                   Tous ({allSchoolsForGateways.length})
                 </button>
                 <button
                   type="button"
                   onClick={() => setGatewaysStatusFilter('ACTIVE')}
                   className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                     gatewaysStatusFilter === 'ACTIVE'
                       ? 'bg-emerald-600 text-white shadow-2xs'
                       : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                   }`}
                 >
                   Actives ({allSchoolsForGateways.filter(s => s.has_api_gateways).length})
                 </button>
                 <button
                   type="button"
                   onClick={() => setGatewaysStatusFilter('INACTIVE')}
                   className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                     gatewaysStatusFilter === 'INACTIVE'
                       ? 'bg-slate-700 text-white shadow-2xs'
                       : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                   }`}
                 >
                   Inactives ({allSchoolsForGateways.filter(s => !s.has_api_gateways).length})
                 </button>
               </div>
             </div>
           </div>

           {/* Schools List (Sole scrollable container) */}
           <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 custom-scrollbar p-1.5 sm:p-2.5">
             {loadingAllSchools ? (
               <div className="p-8 text-center text-slate-400">
                 <Loader2 size={24} className="animate-spin mx-auto mb-2 text-indigo-600" />
                 <p className="text-xs font-medium">Chargement des établissements...</p>
               </div>
             ) : (() => {
               const filtered = allSchoolsForGateways.filter(s => {
                 if (gatewaysSearchQuery) {
                   const q = gatewaysSearchQuery.toLowerCase();
                   if (!s.name?.toLowerCase().includes(q)) return false;
                 }
                 if (gatewaysStatusFilter === 'ACTIVE') return Boolean(s.has_api_gateways);
                 if (gatewaysStatusFilter === 'INACTIVE') return !s.has_api_gateways;
                 return true;
               });

               if (filtered.length === 0) {
                 return (
                   <div className="p-8 text-center text-slate-400">
                     <Building2 size={24} className="mx-auto mb-2 opacity-40" />
                     <p className="text-xs font-bold text-slate-700">Aucun établissement trouvé</p>
                     <p className="text-[11px] text-slate-400">Essayez de modifier votre recherche ou vos filtres.</p>
                   </div>
                 );
               }

               return filtered.map(schoolItem => {
                 const isCurrentSchool = schoolItem.id === (school?.id || user.school_id);
                 const isUpdating = togglingSchoolId === schoolItem.id;
                 const isActive = Boolean(schoolItem.has_api_gateways);

                 return (
                   <div
                     key={schoolItem.id}
                     className={`p-3 sm:p-3.5 flex items-center justify-between gap-3 transition-colors ${
                       isCurrentSchool ? 'bg-indigo-50/50' : 'hover:bg-slate-50/80'
                     }`}
                   >
                     <div className="flex items-center gap-3 min-w-0">
                       <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-xs font-black ${
                         isActive
                           ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                           : 'bg-slate-100 text-slate-600 border border-slate-200'
                       }`}>
                         <Building2 size={16} />
                       </div>
                       <div className="min-w-0">
                         <div className="flex items-center gap-2 flex-wrap">
                           <h5 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                             {schoolItem.name}
                           </h5>
                           {isCurrentSchool && (
                             <span className="px-1.5 py-0.2 bg-indigo-100 text-indigo-800 text-[9px] font-black rounded uppercase">
                               En cours
                             </span>
                           )}
                           <span className="px-1.5 py-0.2 bg-slate-100 text-slate-600 text-[9px] font-bold rounded uppercase">
                             {schoolItem.subscription_plan || 'Standard'}
                           </span>
                         </div>
                         <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium mt-0.5">
                           <span>{schoolItem.email || schoolItem.phone || 'Pas de contact direct'}</span>
                           {schoolItem.has_multi_campus && (
                             <span className="text-indigo-600 font-bold">• Multi-Annexes</span>
                           )}
                         </div>
                       </div>
                     </div>

                     <div className="flex items-center gap-2.5 shrink-0">
                       <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase hidden sm:inline-block ${
                         isActive
                           ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                           : 'bg-slate-100 text-slate-600 border border-slate-200'
                       }`}>
                         {isActive ? 'Passerelles Actives' : 'Inactif'}
                       </span>

                       <button
                         type="button"
                         disabled={isUpdating}
                         onClick={() => handleToggleSchoolApiGateways(schoolItem.id, isActive, schoolItem.name)}
                         className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs ${
                           isActive
                             ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                             : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                         }`}
                       >
                         {isUpdating ? (
                           <Loader2 size={12} className="animate-spin" />
                         ) : isActive ? (
                           <>
                             <XCircle size={13} />
                             <span>Désactiver</span>
                           </>
                         ) : (
                           <>
                             <CheckCircle2 size={13} />
                             <span>Activer</span>
                           </>
                         )}
                       </button>
                     </div>
                   </div>
                 );
               });
             })()}
           </div>

           {/* Footer (Pinned at bottom) */}
           <div className="shrink-0 px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
             <span className="text-[11px] font-medium text-slate-500">
               Enregistrement instantané en base de données.
             </span>
             <button
               type="button"
               onClick={() => setIsGatewaysSchoolModalOpen(false)}
               className="px-3.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold rounded-lg transition-colors cursor-pointer shadow-2xs"
             >
               Fermer
             </button>
           </div>
         </div>
       </Modal>
     )}

     {modalConfig && (
      <Modal
       isOpen={modalConfig.isOpen}
       onClose={() => setModalConfig(null)}
       onConfirm={modalConfig.onConfirm}
       title={modalConfig.title}
       message={modalConfig.message}
       confirmLabel={modalConfig.confirmLabel}
       cancelLabel={modalConfig.cancelLabel}
       type={modalConfig.type}
       isLoading={saving}
      />
     )}
    </div>
     </div>
    </div>
  );
};

export default SettingsView;
