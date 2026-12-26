import React, { useState, useEffect } from 'react';
import {
  Download,
  X,
  Share,
  PlusSquare,
  Smartphone,
  Monitor,
  CheckCircle2,
  Sparkles,
  WifiOff,
  Zap,
  Bell,
  Laptop,
  Apple,
  Globe,
  Copy,
  Check,
  ExternalLink,
  Maximize
} from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall';
import Logo from './Logo';

type DeviceKey = 'ios' | 'android' | 'windows' | 'mac' | 'linux';

interface DeviceGuide {
  key: DeviceKey;
  label: string;
  browser: string;
  icon: React.FC<{ size?: number; className?: string }>;
  accent: string;
  steps: React.ReactNode[];
  note?: string;
}

const DEVICE_GUIDES: DeviceGuide[] = [
  {
    key: 'ios',
    label: 'iOS',
    browser: 'Safari',
    icon: Apple,
    accent: 'bg-slate-900 text-white',
    steps: [
      <>Ouvrir dans <strong>Safari</strong> puis toucher <Share size={13} className="inline mx-0.5 text-blue-600 align-text-bottom" /> <strong>Partager</strong></>,
      <>Choisir <PlusSquare size={13} className="inline mx-0.5 text-indigo-600 align-text-bottom" /> <strong>Sur l'écran d'accueil</strong></>,
      <>Appuyer sur <strong>Ajouter</strong></>
    ],
    note: 'Depuis WhatsApp ou Messenger : ouvrir d’abord dans Safari.'
  },
  {
    key: 'android',
    label: 'Android',
    browser: 'Chrome / Edge',
    icon: Smartphone,
    accent: 'bg-emerald-600 text-white',
    steps: [
      <>Toucher le menu <strong>⋮</strong> (ou <strong>☰</strong> sur Samsung)</>,
      <>Sélectionner <strong>Installer l'application</strong></>,
      <>Confirmer l'ajout à l'écran d'accueil</>
    ]
  },
  {
    key: 'windows',
    label: 'Windows',
    browser: 'Chrome / Edge',
    icon: Monitor,
    accent: 'bg-blue-600 text-white',
    steps: [
      <>Chrome : <strong>⋮ → Enregistrer et partager → Installer</strong></>,
      <>Edge : <strong>⋯ → Applications → Installer ce site</strong></>,
      <>Confirmer pour épingler au Bureau / Barre des tâches</>
    ]
  },
  {
    key: 'mac',
    label: 'Mac',
    browser: 'Safari / Chrome',
    icon: Laptop,
    accent: 'bg-indigo-600 text-white',
    steps: [
      <>Safari : <strong>Fichier → Ajouter au Dock…</strong></>,
      <>Chrome / Edge : cliquer sur <strong>Installer ⊕</strong> dans la barre</>,
      <>Lancer depuis le Dock ou Spotlight</>
    ]
  },
  {
    key: 'linux',
    label: 'Linux',
    browser: 'Chrome / ChromeOS',
    icon: Globe,
    accent: 'bg-slate-700 text-white',
    steps: [
      <>ChromeOS : cliquer sur <strong>Installer ⊕</strong> dans la barre</>,
      <>Linux : <strong>⋮ → Installer EduNova Pro</strong></>,
      <>Accessible depuis le lanceur d'applications</>
    ]
  }
];

export const PwaInstallModal: React.FC = () => {
  const {
    isInstalled,
    canPromptDirectly,
    platformName,
    browserName,
    isIOS,
    isAndroid,
    isMac,
    isChromebook,
    isLinux,
    isInIframe,
    openStandaloneTab,
    installPwa,
    closeInstallModal
  } = usePwaInstall();

  const [isOpen, setIsOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<DeviceKey>('windows');
  const [copied, setCopied] = useState(false);

  const detectedKey: DeviceKey = isIOS
    ? 'ios'
    : isAndroid
      ? 'android'
      : isMac
        ? 'mac'
        : isChromebook || isLinux
          ? 'linux'
          : 'windows';

  useEffect(() => {
    setSelectedDevice(detectedKey);
  }, [detectedKey]);

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    const handleClose = () => setIsOpen(false);
    window.addEventListener('open-pwa-install-modal', handleOpen);
    window.addEventListener('close-pwa-install-modal', handleClose);
    return () => {
      window.removeEventListener('open-pwa-install-modal', handleOpen);
      window.removeEventListener('close-pwa-install-modal', handleClose);
    };
  }, []);

  const handleClose = () => {
    setIsOpen(false);
    closeInstallModal();
    try {
      localStorage.setItem('edunova_pwa_dismissed_time', Date.now().toString());
    } catch {}
  };

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      await navigator.clipboard.writeText(url);
    } catch {}
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleInstallClick = async () => {
    if (canPromptDirectly) {
      await installPwa();
    }
    handleClose();
  };

  if (!isOpen) return null;

  const activeGuide = DEVICE_GUIDES.find((g) => g.key === selectedDevice) || DEVICE_GUIDES[2];
  const appUrl = typeof window !== 'undefined' ? window.location.origin : 'https://edunova.app';

  return (
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-modal-title"
    >
      <div
        className="bg-white dark:bg-slate-900 w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-in slide-in-from-bottom-4 duration-250"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-0.5 shadow-sm shrink-0 overflow-hidden">
              <Logo size="sm" className="w-full h-full rounded-[10px]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="pwa-modal-title" className="text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
                  Installer EduNova Pro
                </h2>
                {isInstalled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 shrink-0">
                    <CheckCircle2 size={11} /> Installé
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                {platformName} • {browserName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body (auto adaptive scroll) */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain custom-scrollbar flex-1">
          {isInIframe && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <p className="text-xs font-semibold leading-snug">
                Mode aperçu : ouvrir hors cadre pour installer.
              </p>
              <button
                type="button"
                onClick={openStandaloneTab}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
              >
                <ExternalLink size={12} />
                Ouvrir
              </button>
            </div>
          )}

          {!isInstalled && canPromptDirectly && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-[0.99] text-white font-bold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles size={16} className="text-amber-300" />
              <span>Installer en 1 clic</span>
            </button>
          )}

          {isInstalled && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-emerald-800 text-xs font-semibold">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              <span>Application déjà installée sur cet appareil.</span>
            </div>
          )}

          {/* Device selector */}
          <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {DEVICE_GUIDES.map((guide) => {
              const Icon = guide.icon;
              const isSelected = selectedDevice === guide.key;
              const isDetected = detectedKey === guide.key;
              return (
                <button
                  key={guide.key}
                  type="button"
                  onClick={() => setSelectedDevice(guide.key)}
                  className={`relative py-2 px-1 rounded-lg text-[10.5px] sm:text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200 dark:ring-slate-600'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
                  }`}
                >
                  {isDetected && (
                    <span
                      className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500"
                      title="Appareil détecté"
                    />
                  )}
                  <Icon size={15} />
                  <span className="truncate max-w-full">{guide.label}</span>
                </button>
              );
            })}
          </div>

          {/* Concise steps */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-3.5 sm:p-4 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-700">
              <span className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider">
                {activeGuide.label}
              </span>
              <span className="text-[10.5px] font-bold text-slate-500 bg-white dark:bg-slate-700 px-2 py-0.5 rounded-md border border-slate-200/70 dark:border-slate-600">
                {activeGuide.browser}
              </span>
            </div>

            <ol className="space-y-2">
              {activeGuide.steps.map((step, i) => (
                <li
                  key={i}
                  className="flex items-center gap-2.5 bg-white dark:bg-slate-800 px-3 py-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 leading-snug"
                >
                  <span className={`w-5 h-5 rounded-full text-[10.5px] font-black flex items-center justify-center shrink-0 ${activeGuide.accent}`}>
                    {i + 1}
                  </span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>

            {activeGuide.note && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 px-3 py-2 rounded-xl font-medium">
                {activeGuide.note}
              </p>
            )}
          </div>

          {/* Copy link */}
          <div className="flex items-center justify-between gap-2.5 px-3 py-2 bg-slate-100/80 dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700">
            <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate min-w-0" title={appUrl}>
              {appUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
              }`}
            >
              {copied ? <Check size={12} className="stroke-[3]" /> : <Copy size={12} />}
              <span>{copied ? 'Copié' : 'Copier'}</span>
            </button>
          </div>

          {/* Compact benefits */}
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { icon: Zap, label: 'Rapide', color: 'text-amber-500' },
              { icon: WifiOff, label: 'Hors-ligne', color: 'text-blue-500' },
              { icon: Bell, label: 'Alertes', color: 'text-emerald-500' },
              { icon: Maximize, label: 'Plein écran', color: 'text-indigo-500' }
            ].map(({ icon: Icon, label, color }) => (
              <div
                key={label}
                className="flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl bg-slate-50 border border-slate-200/60"
              >
                <Icon size={14} className={color} />
                <span className="text-[10px] font-bold text-slate-700 text-center leading-tight">{label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            Fermer
          </button>

          {!isInstalled && canPromptDirectly ? (
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
            >
              <Download size={14} />
              <span>Installer</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Check size={14} className="stroke-[3]" />
              <span>OK</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
