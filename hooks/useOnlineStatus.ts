import { useState, useEffect, useCallback, useRef } from 'react';
import { checkSupabaseConnection, isBrowserStrictlyOffline, isLocalDeploymentMode } from '../supabase';

interface NetworkInfoLike extends EventTarget {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

function readNavigatorSlowSignal(): { isConstrained: boolean; downlinkMbps: number | null; effectiveType: string | null } {
  if (typeof navigator === 'undefined') {
    return { isConstrained: false, downlinkMbps: null, effectiveType: null };
  }
  const conn = (navigator as unknown as { connection?: NetworkInfoLike }).connection;
  if (!conn) {
    return { isConstrained: false, downlinkMbps: null, effectiveType: null };
  }
  const effectiveType = conn.effectiveType || null;
  const downlinkMbps = typeof conn.downlink === 'number' && conn.downlink > 0 ? conn.downlink : null;
  const rtt = typeof conn.rtt === 'number' ? conn.rtt : 0;
  // Ne pas déclencher de faux positif sur un Wi-Fi / 4G normal (ex: 12 Mbps avec RTT Chrome estimé à 450-800ms)
  const isConstrained = Boolean(
    conn.saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    (effectiveType === '3g' && rtt > 900) ||
    (downlinkMbps !== null && downlinkMbps < 1.5) ||
    rtt > 1200
  );
  return { isConstrained, downlinkMbps, effectiveType };
}

export const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(
    isLocalDeploymentMode() ? true : (typeof navigator !== 'undefined' ? navigator.onLine : true)
  );
  const [navSignal, setNavSignal] = useState(() => readNavigatorSlowSignal());
  const [latencySlow, setLatencySlow] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const inFlightRef = useRef(false);
  const consecutiveSlowChecksRef = useRef(0);

  const checkActualConnection = useCallback(async () => {
    if (inFlightRef.current) return;
    setNavSignal(readNavigatorSlowSignal());

    // En mode Cloud uniquement, un navigateur hors-ligne signifie aucune connexion.
    // En mode Local / LAN, on ping toujours réellement le serveur Docker local (/local-supabase).
    if (isBrowserStrictlyOffline()) {
      setIsOnline(false);
      setLatencySlow(false);
      consecutiveSlowChecksRef.current = 0;
      setLatency(null);
      setLastChecked(new Date());
      return;
    }

    inFlightRef.current = true;
    setIsChecking(true);
    try {
      const start = Date.now();
      const connected = await checkSupabaseConnection();
      const duration = Date.now() - start;
      const now = new Date();

      setIsOnline(connected);
      setLastChecked(now);

      if (connected) {
        setLatency(duration);
        // Tolérance internationale (Cloud) : un premier handshake TLS de 2-3.5s sur 12 Mbps est normal.
        // On signale un signal lent uniquement si latence > 4.5s ou 2 mesures consécutives > 3.5s.
        if (duration > 4500) {
          consecutiveSlowChecksRef.current += 1;
          setLatencySlow(true);
        } else if (duration > 3500) {
          consecutiveSlowChecksRef.current += 1;
          setLatencySlow(consecutiveSlowChecksRef.current >= 2);
        } else {
          consecutiveSlowChecksRef.current = 0;
          setLatencySlow(false);
        }
        setLatencyHistory(prev => {
          const updated = [...prev, duration];
          if (updated.length > 20) updated.shift();
          return updated;
        });
      } else {
        setLatency(null);
        setLatencySlow(false);
        consecutiveSlowChecksRef.current = 0;
      }
    } finally {
      inFlightRef.current = false;
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setNavSignal(readNavigatorSlowSignal());
      void checkActualConnection();
    };
    const handleOffline = () => {
      // En Mode Serveur Local / LAN, couper le Wi-Fi / Internet ne coupe pas localhost ni le LAN :
      // on vérifie réellement la joignabilité du serveur local au lieu de basculer en alerte Hors-ligne.
      if (isLocalDeploymentMode()) {
        void checkActualConnection();
        return;
      }
      setIsOnline(false);
      setLatencySlow(false);
      consecutiveSlowChecksRef.current = 0;
      setLatency(null);
      setLastChecked(new Date());
    };
    const handleLiveNetworkEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ online: boolean; latencyMs?: number; reason?: string }>)?.detail;
      if (!detail) return;
      setLastChecked(new Date());
      if (detail.online) {
        setIsOnline(true);
        if (detail.reason === 'slow-timeout') {
          consecutiveSlowChecksRef.current += 1;
          setLatencySlow(true);
        } else if (typeof detail.latencyMs === 'number') {
          setLatency(detail.latencyMs);
          if (detail.latencyMs > 4500) {
            consecutiveSlowChecksRef.current += 1;
            setLatencySlow(true);
          } else if (detail.latencyMs <= 3200) {
            consecutiveSlowChecksRef.current = 0;
            setLatencySlow(false);
          }
        }
      } else {
        setIsOnline(false);
        setLatencySlow(true);
      }
    };

    const conn = typeof navigator !== 'undefined'
      ? (navigator as unknown as { connection?: NetworkInfoLike }).connection
      : undefined;
    const handleConnectionChange = () => {
      setNavSignal(readNavigatorSlowSignal());
    };
    conn?.addEventListener?.('change', handleConnectionChange);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('edunova_network_status', handleLiveNetworkEvent);

    // Différer le ping initial de 2.5s afin d'éviter la congestion TLS du chargement initial de la page
    const initialPingTimer = setTimeout(() => {
      void checkActualConnection();
    }, 2500);

    // Periodic check every 45 seconds when tab is visible
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void checkActualConnection();
      }
    }, 45000);

    return () => {
      clearTimeout(initialPingTimer);
      conn?.removeEventListener?.('change', handleConnectionChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('edunova_network_status', handleLiveNetworkEvent);
      clearInterval(interval);
    };
  }, [checkActualConnection]);

  const isSlow = isOnline && (latencySlow || (!isLocalDeploymentMode() && navSignal.isConstrained));

  return {
    isOnline,
    isSlow,
    latency,
    latencyHistory,
    lastChecked,
    isChecking,
    downlinkMbps: navSignal.downlinkMbps,
    effectiveType: navSignal.effectiveType,
    refreshStatus: checkActualConnection,
  };
};
