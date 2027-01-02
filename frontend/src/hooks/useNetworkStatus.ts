'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchSystemHealthApi } from '@/services/prepressApi';

export interface NetworkStatusState {
  isOnline: boolean;
  desktopMode: boolean;
  appVersion: string;
  aiBgModelReady: boolean | null;
  refreshHealth: () => Promise<void>;
}

/**
 * Tracks browser/desktop internet connectivity and whether the local AI Remove-BG
 * ONNX model (u2net.onnx) is already cached for full offline operation.
 */
export function useNetworkStatus(): NetworkStatusState {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [desktopMode, setDesktopMode] = useState<boolean>(false);
  const [appVersion, setAppVersion] = useState<string>('1.1.0');
  const [aiBgModelReady, setAiBgModelReady] = useState<boolean | null>(null);

  const refreshHealth = useCallback(async () => {
    try {
      const health = await fetchSystemHealthApi();
      setDesktopMode(Boolean(health.desktop_mode));
      if (typeof health.version === 'string' && health.version.trim().length > 0) {
        setAppVersion(health.version.trim());
      }
      if (typeof health.ai_bg_model_ready === 'boolean') {
        setAiBgModelReady(health.ai_bg_model_ready);
      }
    } catch {
      // Backend might still be initializing
    }
  }, []);

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      setIsOnline(navigator.onLine);
    }

    const handleOnline = () => {
      setIsOnline(true);
      void refreshHealth();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    void refreshHealth();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshHealth]);

  return { isOnline, desktopMode, appVersion, aiBgModelReady, refreshHealth };
}
