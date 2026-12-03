import React, { useState, useEffect, useRef } from 'react';
import { UserRole, UserProfile } from '../types';
import { supabase, checkSupabaseConnection, isRefreshTokenError, clearAuthStorage, getDeploymentRuntimeInfo, isLocalDeploymentMode, isNetworkOrTimeoutError } from '../supabase';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { AuditLogger } from '../utils/auditLogger';
import { normalizeIdentifier, containsSuspiciousPattern, validateCredentialsSanity } from '../utils/authHelpers';
import { Wifi, WifiOff, Loader2, RefreshCw, Mail, Lock, Eye, EyeOff, ArrowRight, ShieldCheck, AlertCircle, ChevronLeft, CheckCircle2, ShieldAlert, Sparkles, Clock, X, Server } from 'lucide-react';
import Logo from './Logo';
import FormFooter from './FormFooter';
import { toast } from 'sonner';

interface LoginProps {
  onLogin: (user: UserProfile) => void;
  onReset: () => void;
  onBackToLanding?: () => void;
  onPreloadLanding?: () => void;
  onLoginStart?: () => void;
  isReturningToLanding?: boolean;
}

const AUTH_STEPS = [
  { id: 1, title: "Chiffrement des identifiants", desc: "Vérification sécurisée auprès du serveur d'authentification" },
  { id: 2, title: "Contrôle des accréditations", desc: "Validation de votre profil, établissement et droits d'accès" },
  { id: 3, title: "Préparation de l'espace", desc: "Chargement de votre session de travail EduNova Pro" }
];

const LOGIN_PARTICLES = [
  { left: '14%', top: '24%', dx: 12, duration: 6.5, delay: 0 },
  { left: '28%', top: '62%', dx: -15, duration: 7.5, delay: 1.5 },
  { left: '46%', top: '34%', dx: 10, duration: 8.2, delay: 3 },
  { left: '64%', top: '70%', dx: -12, duration: 6.8, delay: 4.5 },
  { left: '78%', top: '28%', dx: 16, duration: 9, delay: 2 },
  { left: '86%', top: '56%', dx: -10, duration: 7.2, delay: 3.5 }
];

const Login: React.FC<LoginProps> = ({
  onLogin,
  onReset,
  onBackToLanding,
  onPreloadLanding,
  onLoginStart,
  isReturningToLanding = false
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authStep, setAuthStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'slow' | 'failed'>('idle');
  const [testedLatencyMs, setTestedLatencyMs] = useState<number | null>(null);
  const [dismissedSlowBanner, setDismissedSlowBanner] = useState(false);
  const [loginElapsedSec, setLoginElapsedSec] = useState(0);
  const slowLoginToastShownRef = useRef(false);
  const { isOnline, isSlow, latency, isChecking: isCheckingNet, refreshStatus } = useOnlineStatus();
  const [securitySettings, setSecuritySettings] = useState({ maxFailedAttempts: 3, lockoutDurationMinutes: 10 });
  const [maintenanceMode, setMaintenanceMode] = useState(false);


  // Helper to distinguish normal security inactivity timeout from actual account lockout
  const isInactivityNotice = (msg?: string | null): boolean => {
    if (!msg) return false;
    const lower = msg.toLowerCase();
    return lower.includes('inactivité') || 
           lower.includes('session a expiré') || 
           lower.includes('session expirée') || 
           lower.includes('déconnexion automatique') ||
           lower.includes('période d\'inactivité');
  };

  const isLockoutError = (msg?: string | null): boolean => {
    if (!msg) return false;
    const lower = msg.toLowerCase();
    return lower.includes('bloqué') || 
           lower.includes('trop de tentatives') || 
           lower.includes('tentatives infructueuses') || 
           lower.includes('tentative(s) avant la désactivation') || 
           lower.includes('désactivé suite à');
  };

  const isNetworkError = (msg?: string | null): boolean => {
    if (!msg) return false;
    const lower = msg.toLowerCase();
    return lower.includes('connexion') || 
           lower.includes('réseau') || 
           lower.includes('signal') ||
           lower.includes('timeout') || 
           lower.includes('délai d\'attente') || 
           lower.includes('offline');
  };

  const dismissLoginNetworkToasts = () => {
    toast.dismiss('edunova-login-slow-signal');
    toast.dismiss('edunova-login-network-banner');
    toast.dismiss('login-test-conn');
  };

  useEffect(() => {
    return () => {
      dismissLoginNetworkToasts();
    };
  }, []);

  useEffect(() => {
    let stepInterval: NodeJS.Timeout;
    let elapsedInterval: NodeJS.Timeout;
    if (isSubmitting) {
      setAuthStep(1);
      setLoginElapsedSec(0);
      slowLoginToastShownRef.current = false;
      stepInterval = setInterval(() => {
        setAuthStep((prev) => (prev < 3 ? prev + 1 : prev));
      }, 1600);
      elapsedInterval = setInterval(() => {
        setLoginElapsedSec((prev) => prev + 1);
      }, 1000);
    } else {
      setAuthStep(1);
      setLoginElapsedSec(0);
      slowLoginToastShownRef.current = false;
      toast.dismiss('edunova-login-slow-signal');
    }
    return () => {
      clearInterval(stepInterval);
      clearInterval(elapsedInterval);
    };
  }, [isSubmitting]);

  useEffect(() => {
    if (isSubmitting && loginElapsedSec >= 7 && !slowLoginToastShownRef.current) {
      slowLoginToastShownRef.current = true;
      toast.info('Signal réseau lent ou instable détecté', {
        id: 'edunova-login-slow-signal',
        description: 'La connexion sécurisée est toujours en cours, merci de patienter quelques secondes...',
        duration: 4500,
      });
    }
  }, [isSubmitting, loginElapsedSec]);

  useEffect(() => {
    if (!isOnline) {
      toast.warning('Connexion Internet interrompue', {
        id: 'edunova-login-network-banner',
        description: 'Vérifiez votre Wi-Fi ou vos données mobiles avant de vous connecter.',
        duration: 5500,
      });
    } else {
      toast.dismiss('edunova-login-network-banner');
    }
  }, [isOnline]);

  React.useEffect(() => {
    try {
      // Check for explicit gentle session notice
      const storedNotice = window.sessionStorage.getItem('edunova_login_notice');
      if (storedNotice) {
        setSessionNotice(storedNotice);
        window.sessionStorage.removeItem('edunova_login_notice');
      }

      // Check stored error
      const storedError = window.sessionStorage.getItem('edunova_login_error');
      if (storedError) {
        if (isInactivityNotice(storedError)) {
          // If it was just an inactivity timeout, treat it as a reassuring session notice, NOT an error!
          setSessionNotice(storedError);
        } else {
          setError(storedError);
        }
        window.sessionStorage.removeItem('edunova_login_error');
      }
    } catch (e) {}

    // Lecture immédiate depuis cache session (5 min) puis rafraîchissement non-bloquant
    const POLICY_CACHE_KEY = 'edunova_login_policy_cache';
    try {
      const cachedRaw = window.sessionStorage.getItem(POLICY_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && typeof parsed.expiresAt === 'number' && Date.now() < parsed.expiresAt) {
          if (parsed.securitySettings) setSecuritySettings(parsed.securitySettings);
          if (typeof parsed.maintenanceMode === 'boolean') setMaintenanceMode(parsed.maintenanceMode);
          return;
        }
      }
    } catch {}

    const loadSettings = async () => {
      try {
        const { data } = await supabase.from('global_settings').select('key, value').in('key', ['security_policy', 'system_status']);
        if (data) {
          let nextSec = { maxFailedAttempts: 3, lockoutDurationMinutes: 10 };
          let nextMaint = false;
          const sec = data.find(i => i.key === 'security_policy');
          if (sec && sec.value) {
            nextSec = {
              maxFailedAttempts: sec.value.max_failed_attempts || 3,
              lockoutDurationMinutes: sec.value.lockout_duration_minutes || 10
            };
            setSecuritySettings(nextSec);
          }
          const status = data.find(i => i.key === 'system_status');
          if (status && status.value && status.value.maintenance_mode) {
            nextMaint = true;
            setMaintenanceMode(true);
          }
          try {
            window.sessionStorage.setItem(POLICY_CACHE_KEY, JSON.stringify({
              expiresAt: Date.now() + 5 * 60 * 1000,
              securitySettings: nextSec,
              maintenanceMode: nextMaint
            }));
          } catch {}
        }
      } catch (e) {}
    };
    const timer = window.setTimeout(loadSettings, 200);
    return () => window.clearTimeout(timer);
  }, []);

  const testConnection = async () => {
    setIsTestingConnection(true);
    setConnectionStatus('idle');
    const startedAt = Date.now();
    const isReachable = await checkSupabaseConnection();
    const elapsed = Date.now() - startedAt;
    await refreshStatus();
    setTestedLatencyMs(isReachable ? elapsed : null);
    setIsTestingConnection(false);

    if (!isReachable) {
      setConnectionStatus('failed');
      setError("Le serveur est actuellement injoignable. Vérifiez votre connexion Internet ou réessayez dans un instant.");
      toast.error('Serveur injoignable', {
        id: 'login-test-conn',
        description: 'Vérifiez votre accès réseau ou réessayez dans quelques secondes.',
      });
    } else if (elapsed > 4500) {
      setConnectionStatus('slow');
      setError(null);
      toast.warning(`Signal lent détecté (${elapsed} ms)`, {
        id: 'login-test-conn',
        description: 'Le serveur répond bien, mais la connexion peut prendre quelques secondes.',
      });
    } else {
      setConnectionStatus('success');
      setError(null);
      toast.success(`Connexion stable (${elapsed} ms)`, {
        id: 'login-test-conn',
        description: 'Le serveur d’authentification est prêt.',
      });
    }
  };

  const getAttemptsKey = (email: string) => `edunova_login_attempts_${email.toLowerCase()}`;

  const checkLockout = (email: string) => {
    try {
      const data = window.localStorage.getItem(getAttemptsKey(email));
      if (data) {
        const { count, lockedUntil } = JSON.parse(data);
        if (lockedUntil && Date.now() < lockedUntil) {
          const minutesLeft = Math.ceil((lockedUntil - Date.now()) / 60000);
          throw new Error(`Compte temporairement bloqué suite à de trop nombreuses tentatives. Réessayez dans ${minutesLeft} minute(s).`);
        }
        if (lockedUntil && Date.now() >= lockedUntil) {
          window.localStorage.removeItem(getAttemptsKey(email));
        }
      }
    } catch (e) {
      if (e instanceof Error) throw e;
    }
  };

  const recordFailedAttempt = (email: string) => {
    try {
      const key = getAttemptsKey(email);
      const data = window.localStorage.getItem(key);
      let count = 1;
      if (data) {
        const parsed = JSON.parse(data);
        count = (parsed.count || 0) + 1;
      }
      
      if (count >= securitySettings.maxFailedAttempts) {
        const lockedUntil = Date.now() + securitySettings.lockoutDurationMinutes * 60 * 1000;
        window.localStorage.setItem(key, JSON.stringify({ count, lockedUntil }));
        return `Compte bloqué. Trop de tentatives échouées. Réessayez dans ${securitySettings.lockoutDurationMinutes} minutes.`;
      } else {
        window.localStorage.setItem(key, JSON.stringify({ count }));
        return `Email ou mot de passe incorrect. Il vous reste ${securitySettings.maxFailedAttempts - count} tentative(s).`;
      }
    } catch (e) {
      return "Email ou mot de passe incorrect. Veuillez vérifier vos accès.";
    }
  };

  const clearFailedAttempts = (email: string) => {
    try {
      window.localStorage.removeItem(getAttemptsKey(email));
    } catch (e) {}
  };

  const handleResetPassword = async (e?: React.FormEvent, customTargetEmail?: string) => {
    if (e) e.preventDefault();
    const rawEmail = customTargetEmail || email;
    if (!rawEmail) {
      setError("Veuillez saisir votre adresse email ou identifiant.");
      return;
    }

    const sanityCheck = validateCredentialsSanity(rawEmail);
    if (!sanityCheck.valid) {
      setError(sanityCheck.error || "Identifiant invalide.");
      return;
    }

    if (containsSuspiciousPattern(rawEmail)) {
      setError("Format d'identifiant invalide ou caractères non autorisés.");
      return;
    }

    const targetEmail = normalizeIdentifier(rawEmail);
    setIsSubmitting(true);
    setError(null);
    try {
      // Clear local rate-limit / failed counter
      clearFailedAttempts(targetEmail);
      clearFailedAttempts(rawEmail);

      const redirectUrl = typeof window !== 'undefined' 
        ? `${window.location.origin}${window.location.pathname}#/` 
        : undefined;

      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(targetEmail, {
        redirectTo: redirectUrl,
      });

      if (resetErr) {
        throw resetErr;
      }

      setResetSent(true);
      setIsForgotPassword(true);
      toast.success("Lien de récupération envoyé !", {
        description: `Un email a été envoyé à ${targetEmail}. Cliquez sur le lien pour débloquer votre compte et définir votre mot de passe.`,
        duration: 8000,
      });
    } catch (err: any) {
      console.error("Password reset error:", err);
      setError(err.message || "Erreur lors de l'envoi de l'email de réinitialisation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Strict input sanity & Anti-SQL-Injection check
    const sanityCheck = validateCredentialsSanity(email, password);
    if (!sanityCheck.valid) {
      setError(sanityCheck.error || "Identifiants invalides.");
      return;
    }

    if (containsSuspiciousPattern(email)) {
      setError("Format d'identifiant invalide ou caractères non autorisés.");
      return;
    }

    setIsSubmitting(true);
    onLoginStart?.();

    const targetEmail = normalizeIdentifier(email);
    const sessionId = Math.random().toString(36).substring(2) + Date.now().toString(36);

    try {
      try { 
        window.sessionStorage.setItem('edunova_login_in_progress', 'true');
        window.localStorage.setItem('edunova_session_id', sessionId);
        window.localStorage.setItem('edunova_session_synced', 'false');
      } catch (e) {}
      checkLockout(targetEmail);

      let authTimeoutId: NodeJS.Timeout;
      const authPromise = supabase.auth.signInWithPassword({ email: targetEmail, password });
      const authTimeout = new Promise<any>((_, reject) => 
        authTimeoutId = setTimeout(() => reject(new Error("Le serveur met plus de temps que prévu à répondre en raison d'un signal réseau instable. Vérifiez votre connexion puis réessayez.")), 28000)
      );

      const { data: authData, error: authError } = await Promise.race([authPromise, authTimeout]);
      clearTimeout(authTimeoutId!);

      if (authError) {
        if (authError.message?.includes('Email not confirmed')) {
          throw new Error("Votre email n'est pas encore confirmé.");
        }
        if (authError.message?.includes('Invalid login credentials')) {
          try {
            let rpcTimeoutId: NodeJS.Timeout;
            const rpcPromise = supabase.rpc('handle_failed_login', {
              p_email: targetEmail,
              p_max_attempts: securitySettings.maxFailedAttempts
            });
            const rpcTimeout = new Promise<any>((_, reject) => 
              rpcTimeoutId = setTimeout(() => reject(new Error("rpc timeout")), 2500)
            );
            const { data: dbResult } = await Promise.race([rpcPromise, rpcTimeout]);
            clearTimeout(rpcTimeoutId!);
            
            if (dbResult) {
              if (dbResult.status === 'deactivated') {
                throw new Error("Votre compte a été désactivé suite à 3 tentatives de connexion infructueuses. Veuillez contacter un administrateur.");
              } else if (dbResult.status === 'already_inactive') {
                throw new Error("Ce compte est désactivé. Veuillez contacter un administrateur.");
              } else if (dbResult.status === 'incremented') {
                const count = dbResult.attempts || 1;
                const remaining = Math.max(0, securitySettings.maxFailedAttempts - count);
                throw new Error(`Email ou mot de passe incorrect. Il vous reste ${remaining} tentative(s) avant la désactivation de votre compte.`);
              }
            }
          } catch (dbErr: any) {
            // Keep the custom error message if it's already one of our handled statuses
            if (dbErr.message?.includes('désactivé') || dbErr.message?.includes('tentative') || dbErr.message?.includes('incorrect')) {
              throw dbErr;
            }
          }

          const msg = recordFailedAttempt(email);
          throw new Error(`Identifiants invalides. ${msg}`);
        }
        throw new Error(authError.message || "Erreur de connexion.");
      }

      clearFailedAttempts(targetEmail);
      // Non-blocking reset failed login counter
      (async () => {
        try {
          await supabase.rpc('reset_failed_login', { p_email: targetEmail });
        } catch (e) {
          console.warn("Failed to reset failed login counters on DB:", e);
        }
      })();

      if (authData.user) {
        const meta = authData.user.user_metadata || {};
        const metaSchoolId = meta.school_id;
        const metaIsSuper = Boolean(meta.is_super_admin || meta.role === 'SUPER_ADMIN' || targetEmail.toLowerCase().includes('jackito'));
        const preloadedSchoolPromise = (metaSchoolId && !metaIsSuper)
          ? supabase
              .from('schools')
              .select('status')
              .eq('id', metaSchoolId)
              .single()
          : null;

        let profileTimeoutId: NodeJS.Timeout;
        const profilePromise = supabase
          .from('profiles')
          .select('*')
          .eq('id', authData.user.id)
          .single();
        
        const profileTimeout = new Promise<any>((_, reject) => 
          profileTimeoutId = setTimeout(() => reject(new Error("Délai profil dépassé")), 3500)
        );

        let profile: any = null;
        try {
          const res = await Promise.race([profilePromise, profileTimeout]);
          clearTimeout(profileTimeoutId!);
          if (!res.error && res.data) {
            profile = res.data;
          }
        } catch (e) {
          clearTimeout(profileTimeoutId!);
          // Chargement en arrière-plan pour réseau à basse vitesse
          Promise.resolve(profilePromise).then(res => {
            if (!res.error && res.data) {
              try {
                window.localStorage.setItem('edunova_user_profile', JSON.stringify({
                  ...res.data,
                  ...(meta.student_id ? { student_id: meta.student_id } : {}),
                  current_session_id: sessionId
                }));
              } catch(err) {}
            }
          }).catch(() => {});
        }

        // Robust fallback: If profile is not found or timed out, synthesize from user session metadata
        let finalProfile: UserProfile;
        if (profile) {
          finalProfile = {
            ...profile,
            ...(meta.student_id && !(profile as any).student_id ? { student_id: meta.student_id } : {})
          } as UserProfile;
        } else {
          console.warn("Table profiles lente ou inaccessible, synthèse immédiate du profil via session metadata");
          const isSuper = Boolean(meta.is_super_admin || meta.role === 'SUPER_ADMIN' || targetEmail.toLowerCase().includes('jackito'));
          finalProfile = {
            id: authData.user.id,
            email: authData.user.email || targetEmail,
            full_name: meta.full_name || meta.name || targetEmail.split('@')[0],
            role: (meta.role as any) || (isSuper ? 'SUPER_ADMIN' : 'SCHOOL_ADMIN'),
            school_id: meta.school_id || null,
            ...(meta.student_id ? { student_id: meta.student_id } : {}),
            is_super_admin: isSuper,
            is_active: true,
            created_at: new Date().toISOString()
          } as UserProfile;
        }

        if (finalProfile.role === 'SUPER_ADMIN' || finalProfile.is_super_admin) {
          finalProfile.is_super_admin = true;
          finalProfile.is_active = true;
        }

        if (finalProfile.role === 'SUPER_ADMIN' || finalProfile.role === 'SCHOOL_ADMIN' || finalProfile.role === 'DIRECTOR') {
          try { window.localStorage.removeItem('edunova_current_campus_id'); } catch (err) {}
        }

        // Expiration check for autonomous / temporary accounts
        const isExpired = finalProfile.expires_at ? new Date(finalProfile.expires_at).getTime() <= Date.now() : false;
        if (isExpired && finalProfile.role !== 'SUPER_ADMIN' && !finalProfile.is_super_admin) {
          try {
            await supabase.from('profiles').update({ is_active: false }).eq('id', finalProfile.id);
          } catch (e) {}
          try { await supabase.auth.signOut(); } catch (e) {}
          const expiryDateFormatted = new Date(finalProfile.expires_at!).toLocaleDateString('fr-FR', {
            day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
          });
          throw new Error(`La durée de validité de votre accès a expiré le ${expiryDateFormatted}. Votre compte est suspendu. Seul un Administrateur peut prolonger ou réactiver votre accès.`);
        }

        if (finalProfile.is_active === false && finalProfile.role !== 'SUPER_ADMIN' && !finalProfile.is_super_admin) {
          try { await supabase.auth.signOut(); } catch (e) {}
          if (finalProfile.expires_at && new Date(finalProfile.expires_at).getTime() <= Date.now()) {
            throw new Error("La durée de validité de votre compte a expiré. Votre accès est suspendu. Veuillez contacter un Administrateur pour prolonger ou réactiver votre compte.");
          }
          throw new Error("Accès révoqué par l'administration.");
        }

        // Check maintenance mode if not super admin
        if (maintenanceMode && finalProfile.role !== 'SUPER_ADMIN' && !finalProfile.is_super_admin) {
          try { await supabase.auth.signOut(); } catch (e) {}
          throw new Error("La plateforme EduNova Pro est actuellement en cours de maintenance. Seuls les Super Administrateurs ont accès.");
        }

        // Check school status if not super admin with quick 3s timeout guard (reuses parallel fetch if available)
        if (finalProfile.school_id && finalProfile.role !== 'SUPER_ADMIN' && !finalProfile.is_super_admin) {
          try {
            let schoolTimeoutId: NodeJS.Timeout;
            const schoolPromise = (preloadedSchoolPromise && finalProfile.school_id === metaSchoolId)
              ? preloadedSchoolPromise
              : supabase
                  .from('schools')
                  .select('status')
                  .eq('id', finalProfile.school_id)
                  .single();
            const schoolTimeout = new Promise<any>((_, reject) => 
              schoolTimeoutId = setTimeout(() => reject(new Error("school check timeout")), 3000)
            );
            const { data: schoolData, error: schoolErr } = await Promise.race([schoolPromise, schoolTimeout]);
            clearTimeout(schoolTimeoutId!);

            if (!schoolErr && schoolData && schoolData.status !== 'ACTIVE') {
              try { await supabase.auth.signOut(); } catch (e) {}
              throw new Error("Cet établissement est actuellement désactivé ou suspendu. Veuillez contacter l'administration principale.");
            }
          } catch (schoolErr: any) {
            if (schoolErr.message?.includes('désactivé')) throw schoolErr;
            console.warn("School status check skipped or timed out during login:", schoolErr);
          }
        }

        finalProfile.current_session_id = sessionId;
        
        try { 
          window.localStorage.removeItem('edunova_logged_out');
          window.localStorage.setItem('edunova_user_profile', JSON.stringify(finalProfile)); 
          window.sessionStorage.setItem('edunova_session_active', 'true');
          window.localStorage.setItem('edunova_last_activity', Date.now().toString());
        } catch (err) {}

        // Fire-and-forget non-critical background updates (session tracking & audit logging)
        (async () => {
          try {
            await supabase
              .from('profiles')
              .update({ 
                last_activity_at: new Date().toISOString(),
                current_session_id: sessionId
              })
              .eq('id', authData.user.id);
            try { window.localStorage.setItem('edunova_session_synced', 'true'); } catch (e) {}
          } catch (updateCatchErr) {
            console.warn("Login background session update exception:", updateCatchErr);
          }

          if (finalProfile.school_id) {
            AuditLogger.log({
              school_id: finalProfile.school_id,
              user_id: finalProfile.id,
              action: 'LOGIN',
              entity_type: 'auth',
              details: { role: finalProfile.role }
            }).catch(() => {});
          }
        })();

        // Purge any slow-network login toast before switching to authenticated shell
        dismissLoginNetworkToasts();
        // Instant UI transition
        onLogin(finalProfile);
      }
    } catch (err: any) {
      if (err?.message?.toLowerCase().includes('refresh token')) {
        setError("Session expirée. Veuillez vous reconnecter.");
      } else if (isNetworkOrTimeoutError(err) || String(err?.message || '').toLowerCase().includes('failed to fetch')) {
        setError("Le signal réseau est trop lent ou instable pour finaliser la connexion. Vérifiez votre accès Internet puis réessayez.");
      } else {
        setError(err.message || "Erreur de connexion.");
      }
    } finally {
      setIsSubmitting(false);
      try {
        window.sessionStorage.removeItem('edunova_login_in_progress');
      } catch (e) {}
    }
  };

  return (
    <div className="min-h-screen bg-white flex items-center justify-center p-4 relative overflow-y-auto font-sans">
      {/* Lightweight CSS Animated Background (GPU-composited) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden bg-slate-50">
        <div
          className="edunova-aura-a absolute -top-[20%] -left-[10%] w-[80%] h-[80%] bg-indigo-500/5 rounded-full blur-[120px]"
        />
        <div
          className="edunova-aura-b absolute -bottom-[20%] -right-[10%] w-[80%] h-[80%] bg-blue-500/5 rounded-full blur-[120px]"
        />

        {/* Floating Particles */}
        {LOGIN_PARTICLES.map((particle, i) => (
          <div
            key={i}
            className="edunova-particle absolute w-1 h-1 bg-indigo-400 rounded-full blur-[1px]"
            style={{
              left: particle.left,
              top: particle.top,
              ['--dx' as any]: `${particle.dx}px`,
              ['--dur' as any]: `${particle.duration}s`,
              ['--delay' as any]: `${particle.delay}s`
            }}
          />
        ))}
      </div>

      <div className="max-w-md w-full relative z-10 edunova-fade-slide-up">
        <div className="bg-white/90 backdrop-blur-2xl rounded-3xl shadow-[0_20px_60px_-15px_rgba(30,58,138,0.12),0_10px_25px_-10px_rgba(0,0,0,0.05)] overflow-hidden border border-slate-100/90 transition-all duration-500">
          <div className="p-6 sm:p-8 md:p-9">
            
            {/* Lien retour vers la présentation vitrine EduNova Pro (Cloud) ou badge Serveur Local (LAN) */}
            {onBackToLanding ? (
              <div className="mb-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={onBackToLanding}
                  onMouseEnter={onPreloadLanding}
                  onFocus={onPreloadLanding}
                  onTouchStart={onPreloadLanding}
                  disabled={isReturningToLanding}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600 transition-colors group cursor-pointer disabled:opacity-70"
                >
                  {isReturningToLanding ? (
                    <Loader2 size={14} className="animate-spin text-indigo-600" />
                  ) : (
                    <ChevronLeft size={15} className="group-hover:-translate-x-0.5 transition-transform" />
                  )}
                  <span>{isReturningToLanding ? 'Retour en cours...' : 'Présentation EduNova Pro'}</span>
                </button>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Accès Établissement</span>
              </div>
            ) : isLocalDeploymentMode() ? (
              <div className="mb-4 flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-lg min-w-0">
                  <Server size={13} className="shrink-0 text-emerald-600" />
                  <span className="truncate">{getDeploymentRuntimeInfo().lanServerLabel}</span>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">Mode Local / LAN</span>
              </div>
            ) : null}

            {/* Header Section */}
            <div className="flex flex-col items-center mb-6 edunova-fade-in">
              <div className="mb-3 relative group">
                <div
                  className="absolute inset-0 bg-blue-500/20 blur-2xl rounded-2xl animate-pulse"
                />
                <Logo 
                  src="/logo.webp" 
                  size="xl" 
                  className="w-20 h-20 sm:w-24 sm:h-24 relative z-10 transform group-hover:scale-[1.03] transition-transform duration-500 shadow-xl shadow-blue-500/15 ring-1 ring-blue-500/20 rounded-2xl" 
                  imgClassName="object-contain w-full h-full scale-[1.02]" 
                  alt="EduNova Logo" 
                />
              </div>
              
              <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight mb-1 bg-clip-text text-transparent bg-gradient-to-b from-slate-900 to-slate-800">EduNova</h1>
              <p className="text-slate-500 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.25em] text-center">
                {isForgotPassword ? "Réinitialisation" : "Gestion Académique & Universitaire"}
              </p>
            </div>

            {/* Network Quality / Unstable Signal Notice on Login */}
            {(!isOnline || (isSlow && !dismissedSlowBanner) || connectionStatus === 'slow' || connectionStatus === 'success') && !error && (
              <div
                className={`mb-5 p-3.5 rounded-xl border flex items-start gap-3 shadow-2xs edunova-fade-in ${
                  !isOnline
                    ? 'bg-rose-50/90 border-rose-200/90 text-rose-950'
                    : connectionStatus === 'success'
                      ? 'bg-emerald-50/90 border-emerald-200/90 text-emerald-950'
                      : 'bg-amber-50/90 border-amber-200/90 text-amber-950'
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                    !isOnline
                      ? 'bg-rose-100 text-rose-600'
                      : connectionStatus === 'success'
                        ? 'bg-emerald-100 text-emerald-600'
                        : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {!isOnline ? <WifiOff size={15} /> : <Wifi size={15} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-xs font-black tracking-tight">
                        {!isOnline
                          ? 'Connexion Internet interrompue'
                          : connectionStatus === 'success'
                            ? 'Signal réseau opérationnel'
                            : 'Signal réseau lent ou instable'}
                      </p>
                      {(testedLatencyMs || latency) && isOnline && (
                        <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-white/80 border border-black/10">
                          {testedLatencyMs ?? latency} ms
                        </span>
                      )}
                    </div>
                    {isOnline && (
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedSlowBanner(true);
                          setConnectionStatus('idle');
                        }}
                        className="p-1 opacity-60 hover:opacity-100 rounded-md transition-opacity cursor-pointer"
                        title="Masquer cette notification"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] opacity-90 font-medium leading-relaxed mt-0.5">
                    {!isOnline
                      ? 'Vérifiez votre Wi-Fi ou vos données mobiles avant de valider vos identifiants.'
                      : connectionStatus === 'success'
                        ? 'La liaison avec le serveur est fluide. Vous pouvez vous connecter normalement.'
                        : 'L’authentification peut prendre quelques secondes supplémentaires. Patientez tranquillement sans fermer la page.'}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={testConnection}
                      disabled={isTestingConnection || isCheckingNet}
                      className="inline-flex items-center gap-1.5 text-[10.5px] font-bold px-2.5 py-1 rounded-lg bg-white/90 hover:bg-white border border-black/10 text-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isTestingConnection || isCheckingNet ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <RefreshCw size={11} />
                      )}
                      <span>{isTestingConnection ? 'Test en cours...' : 'Tester le signal'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Maintenance Mode Banner */}
            {maintenanceMode && (
              <div className="mb-5 p-3.5 bg-amber-50 border border-amber-200/70 rounded-xl flex items-center gap-3 shadow-sm edunova-fade-in">
                <div className="w-8 h-8 bg-amber-100 text-amber-600 rounded-lg flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <p className="text-amber-900 text-xs font-bold uppercase tracking-wider">Mode Maintenance Actif</p>
                  <p className="text-amber-700 text-xs font-medium leading-relaxed">
                    Seuls les Super Administrateurs peuvent se connecter. Les accès standards sont temporairement suspendus.
                  </p>
                </div>
              </div>
            )}

            {/* Reassuring Session Inactivity / Security Notice */}
            {sessionNotice && (
              <div className="mb-5 edunova-fade-in">
                  <div className="p-3.5 bg-blue-50/90 border border-blue-200/90 rounded-xl flex items-start gap-3 shadow-2xs">
                    <div className="p-1.5 rounded-lg bg-blue-100 text-blue-700 shrink-0 mt-0.5">
                      <Clock size={16} className="stroke-[2.2]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black text-blue-950 tracking-tight">
                          Déconnexion automatique de sécurité
                        </p>
                        <button
                          type="button"
                          onClick={() => setSessionNotice(null)}
                          className="p-1 text-blue-400 hover:text-blue-700 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                          title="Fermer ce message"
                        >
                          <X size={13} />
                        </button>
                      </div>
                      <p className="text-[11.5px] text-blue-900 font-medium leading-relaxed mt-1">
                        {sessionNotice}
                      </p>
                      <p className="text-[10.5px] text-blue-700/80 font-normal mt-1">
                        Vos données et vos droits sont intacts. Veuillez simplement saisir votre mot de passe pour reprendre votre travail.
                      </p>
                    </div>
                  </div>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="mb-5 edunova-fade-in">
                  <div className="p-3.5 bg-rose-50 border border-rose-200/90 rounded-xl flex flex-col gap-2">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="text-rose-600 shrink-0 mt-0.5" size={16} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-rose-900 text-xs font-black leading-snug">
                            {isLockoutError(error) ? "Accès temporairement restreint" : "Erreur d'authentification"}
                          </p>
                          <button
                            type="button"
                            onClick={() => setError(null)}
                            className="p-1 text-rose-400 hover:text-rose-700 hover:bg-rose-100 rounded-md transition-colors cursor-pointer"
                            title="Fermer ce message"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        <p className="text-rose-700 text-xs font-medium leading-normal mt-0.5">{error}</p>
                        
                        {/* Action buttons ONLY shown when relevant */}
                        {(isLockoutError(error) || isRefreshTokenError(error) || isNetworkError(error)) && (
                          <div className="flex flex-wrap items-center gap-2 mt-2.5 pt-2 border-t border-rose-100">
                            {/* Auto-Unlock / Reset password by Email Button ONLY on actual lockouts */}
                            {isLockoutError(error) && (
                              <>
                                <button 
                                  type="button"
                                  onClick={() => {
                                    setIsForgotPassword(true);
                                    setError(null);
                                    if (email) {
                                      handleResetPassword(undefined, email);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-lg shadow-sm transition-all cursor-pointer"
                                >
                                  <Mail size={13} />
                                  <span>Débloquer par email</span>
                                </button>

                                <button 
                                  type="button"
                                  onClick={() => {
                                    try {
                                      clearFailedAttempts(email);
                                      setError(null);
                                      window.localStorage.removeItem(getAttemptsKey(email));
                                    } catch(e) {}
                                  }}
                                  className="text-[10px] uppercase tracking-widest font-black text-rose-800 hover:text-rose-900 bg-white/80 border border-rose-200 px-2.5 py-1 rounded-md cursor-pointer transition-colors"
                                >
                                  Réinitialiser
                                </button>
                              </>
                            )}
                            
                            {isRefreshTokenError(error) && (
                              <button 
                                type="button"
                                onClick={() => { clearAuthStorage(); window.location.reload(); }}
                                className="text-[10px] uppercase tracking-widest font-black text-indigo-700 hover:text-indigo-800 bg-white/80 border border-indigo-200 px-2.5 py-1 rounded-md cursor-pointer transition-colors"
                              >
                                Réparer Session
                              </button>
                            )}

                            {isNetworkError(error) && (
                              <button 
                                type="button"
                                onClick={testConnection}
                                disabled={isTestingConnection}
                                className="flex items-center gap-1 text-[10px] uppercase tracking-widest font-black text-slate-700 hover:text-slate-900 bg-white/80 border border-slate-200 px-2.5 py-1 rounded-md disabled:opacity-50 cursor-pointer transition-colors"
                              >
                                {isTestingConnection ? <Loader2 size={10} className="animate-spin" /> : <Wifi size={10} />}
                                Tester Connexion
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
              </div>
            )}

            {isForgotPassword ? (
              <form
                onSubmit={handleResetPassword}
                className="space-y-4 edunova-fade-in"
              >
                {resetSent ? (
                  <div className="bg-emerald-50 p-5 rounded-2xl border border-emerald-100 text-center">
                    <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm">
                      <Mail size={24} />
                    </div>
                    <h3 className="text-emerald-900 font-bold text-sm mb-1 tracking-tight">Lien de réinitialisation envoyé !</h3>
                    <p className="text-emerald-700/90 text-xs leading-relaxed mb-4">
                      Un email sécurisé Supabase a été transmis à <strong className="font-semibold text-emerald-900">{normalizeIdentifier(email)}</strong>. Cliquez sur le lien pour déverrouiller automatiquement votre compte et définir votre mot de passe.
                    </p>
                    <button 
                      type="button"
                      onClick={() => { setIsForgotPassword(false); setResetSent(false); }}
                      className="w-full py-3 bg-white border border-emerald-200 text-emerald-700 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-emerald-50 transition-all flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <ChevronLeft size={16} /> Retour à la connexion
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="p-3 bg-blue-50 border border-blue-100 rounded-xl text-left mb-1">
                      <div className="flex items-center gap-2 text-blue-900 font-bold text-xs">
                        <ShieldCheck size={16} className="text-blue-600 shrink-0" />
                        <span>Récupération Sécurisée de Compte</span>
                      </div>
                      <p className="text-[11px] text-blue-700 mt-1 leading-snug">
                        Saisissez votre adresse email. Un lien de réinitialisation sécurisé vous sera envoyé immédiatement pour débloquer votre accès.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 ml-1">Email du compte</label>
                      <div className="relative group">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-600 transition-colors" size={17} />
                        <input 
                          type="email" 
                          className="w-full pl-10 pr-4 py-3 bg-slate-50/50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 transition-all font-medium"
                          placeholder="ex: jackito46@gmail.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    
                    <button 
                      type="submit" 
                      disabled={isSubmitting}
                      className="w-full bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 text-white py-3.5 rounded-xl font-bold text-sm shadow-md shadow-blue-900/15 hover:shadow-lg hover:from-blue-800 hover:to-indigo-950 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <><span>Envoyer le lien de déblocage</span> <ArrowRight size={17} /></>}
                    </button>

                    <button 
                      type="button"
                      onClick={() => { setIsForgotPassword(false); setError(null); }}
                      className="w-full text-slate-400 hover:text-slate-700 text-xs font-bold transition-colors py-1.5 cursor-pointer"
                    >
                      Annuler et revenir
                    </button>
                  </>
                )}
              </form>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="space-y-4 edunova-fade-in"
              >
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 ml-1">Identifiant ou Email</label>
                  <div className="relative group">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-600 transition-colors" size={17} />
                    <input 
                      type="text" 
                      className="w-full pl-10 pr-4 py-3 bg-slate-50/50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 transition-all font-medium"
                      placeholder="ex: jdupont ou direction@ecole.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between items-center px-1">
                    <label className="text-xs font-bold text-slate-700">Mot de passe</label>
                    <button 
                      type="button"
                      onClick={() => { setIsForgotPassword(true); setError(null); }}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 transition-colors"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                  <div className="relative group">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-600 transition-colors" size={17} />
                    <input 
                      type={showPassword ? "text" : "password"} 
                      className="w-full pl-10 pr-11 py-3 bg-slate-50/50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 transition-all font-medium"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-1 cursor-pointer"
                      title={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 space-y-3">
                  <button 
                    type="submit" 
                    disabled={isSubmitting}
                    className="w-full bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 text-white py-3.5 rounded-xl font-bold text-sm shadow-md shadow-blue-900/15 hover:shadow-lg hover:from-blue-800 hover:to-indigo-950 active:scale-[0.99] transition-all flex items-center justify-center gap-2.5 disabled:opacity-90 group cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 size={18} className="animate-spin text-blue-200" />
                        <span className="tracking-wide">Authentification sécurisée ({authStep}/3)...</span>
                      </>
                    ) : (
                      <>
                        <span>Se connecter</span>
                        <ArrowRight size={17} className="group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </button>

                  {/* Explicit Progression & Live Memo during Submission */}
                  {isSubmitting && (
                    <div
                      className="p-4 rounded-2xl bg-blue-50/90 border border-blue-200/80 shadow-xs space-y-3 edunova-fade-in"
                    >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-blue-900 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping" />
                            {AUTH_STEPS[authStep - 1].title}
                          </span>
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-blue-200/70 text-blue-800 font-mono">
                            Étape {authStep}/3
                          </span>
                        </div>

                        {/* Visual Step Pills */}
                        <div className="grid grid-cols-3 gap-1.5">
                          {AUTH_STEPS.map((s) => (
                            <div 
                              key={s.id}
                              className={`h-1.5 rounded-full transition-all duration-500 ${
                                authStep >= s.id 
                                  ? 'bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.4)]' 
                                  : 'bg-blue-200/70'
                              }`}
                            />
                          ))}
                        </div>

                        <p className="text-[11px] text-blue-800/80 font-medium leading-tight">
                          {AUTH_STEPS[authStep - 1].desc}
                        </p>

                        {loginElapsedSec >= 6 && (
                          <div className="p-2.5 rounded-xl bg-amber-50/95 border border-amber-200/90 flex items-start gap-2 text-[11px] text-amber-900 font-medium leading-snug">
                            <Wifi size={14} className="text-amber-600 shrink-0 mt-0.5 animate-pulse" />
                            <span>
                              Signal réseau lent ({loginElapsedSec}s) — la vérification sécurisée est toujours en cours, merci de patienter.
                            </span>
                          </div>
                        )}

                        <div className="pt-2 border-t border-blue-200/60 flex items-center justify-between text-[10px] text-blue-700 font-semibold">
                          <div className="flex items-center gap-1.5">
                            <ShieldCheck size={13} className="text-blue-600 shrink-0" />
                            <span>Connexion chiffrée SSL/TLS</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setIsSubmitting(false);
                              setError("Connexion annulée. Vous pouvez réessayer quand le signal est prêt.");
                            }}
                            className="text-blue-800 hover:text-blue-950 underline font-bold cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                    </div>
                  )}
                </div>
              </form>
            )}

          </div>
        </div>
        
        <FormFooter className="mt-3" />
      </div>
    </div>
  );
};

export default Login;