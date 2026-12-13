'use client';

import { useCallback, useEffect, useState } from 'react';
import Script from 'next/script';
import { AlertTriangle, LoaderCircle, RotateCcw, Sparkles } from 'lucide-react';
import { AIChatPanel } from '@/components/Chat/AIChatPanel';
import { getApiUrl, storeSessionToken, WEB_CLIENT_HEADER, WEB_CLIENT_KEY } from '@/lib/api/apiClient';

interface TelegramWebApp {
  initData: string;
  colorScheme: 'light' | 'dark';
  viewportHeight?: number;
  viewportStableHeight?: number;
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
  onEvent?: (eventType: string, handler: () => void) => void;
  offEvent?: (eventType: string, handler: () => void) => void;
  close?: () => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

type AuthState =
  | { status: 'loading' }
  | { status: 'ready'; theme: 'light' | 'dark' }
  | { status: 'error'; message: string };

function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="telegram-mini-app-gate">
      <div className="telegram-mini-app-card ui-page-enter" role="status" aria-live="polite">
        <span className="telegram-mini-app-mark" aria-hidden="true"><Sparkles size={20} /></span>
        <LoaderCircle className="ui-spin" size={20} color="var(--accent)" aria-hidden="true" />
        <div className="telegram-mini-app-title">Sam’s AI</div>
        <div className="telegram-mini-app-copy">{label}</div>
      </div>
    </div>
  );
}

export function TelegramMiniAppClient() {
  const [sdkReady, setSdkReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [authState, setAuthState] = useState<AuthState>({ status: 'loading' });

  const authenticate = useCallback(async () => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) {
      setAuthState({
        status: 'error',
        message: 'Open Sam’s AI from the Planner bot in Telegram to start a secure session.',
      });
      return;
    }

    try {
      webApp.ready();
      webApp.expand();
      webApp.disableVerticalSwipes?.();
    } catch {
      // Older Telegram clients may not implement every viewport control.
    }

    if (!webApp.initData) {
      setAuthState({
        status: 'error',
        message: 'Telegram did not provide launch data. Close this page and reopen it from the Planner bot.',
      });
      return;
    }

    setAuthState({ status: 'loading' });
    try {
      const authUrl = getApiUrl('/api/telegram/mini-app/auth');
      const isCrossOrigin = new URL(authUrl, window.location.href).origin !== window.location.origin;
      const response = await fetch(authUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [WEB_CLIENT_HEADER]: WEB_CLIENT_KEY,
        },
        credentials: isCrossOrigin ? 'omit' : 'include',
        cache: 'no-store',
        body: JSON.stringify({ initData: webApp.initData }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || typeof result.token !== 'string') {
        throw new Error(result?.error || 'Telegram authentication failed. Please reopen the Mini App.');
      }

      try {
        storeSessionToken(result.token);
      } catch {
        // The secure same-origin cookie remains available when WebView storage is restricted.
      }
      setAuthState({ status: 'ready', theme: 'light' });
    } catch (error) {
      setAuthState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not authenticate this Telegram session.',
      });
    }
  }, []);

  useEffect(() => {
    if (!sdkReady) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void authenticate();
    });
    return () => {
      cancelled = true;
    };
  }, [sdkReady, attempt, authenticate]);

  useEffect(() => {
    if (!sdkReady) return;
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    const previousViewportHeight = document.documentElement.style.getPropertyValue('--tg-viewport-height');

    const applyTelegramViewport = () => {
      const height = webApp.viewportHeight || webApp.viewportStableHeight;
      if (height) document.documentElement.style.setProperty('--tg-viewport-height', `${height}px`);
    };

    applyTelegramViewport();
    webApp.onEvent?.('viewportChanged', applyTelegramViewport);
    return () => {
      webApp.offEvent?.('viewportChanged', applyTelegramViewport);
      if (previousViewportHeight) document.documentElement.style.setProperty('--tg-viewport-height', previousViewportHeight);
      else document.documentElement.style.removeProperty('--tg-viewport-height');
    };
  }, [sdkReady]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, []);

  return (
    <>
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="afterInteractive"
        onReady={() => setSdkReady(true)}
      />
      <main className="telegram-mini-app-root">
        {authState.status === 'loading' && <LoadingScreen label="Connecting to Telegram…" />}
        {authState.status === 'error' && (
          <div className="telegram-mini-app-gate">
            <div className="telegram-mini-app-card ui-page-enter" role="alert">
              <span className="telegram-mini-app-mark telegram-mini-app-mark--error" aria-hidden="true">
                <AlertTriangle size={20} />
              </span>
              <div className="telegram-mini-app-title">Could not open Sam’s AI</div>
              <div className="telegram-mini-app-copy">{authState.message}</div>
              <button
                type="button"
                className="telegram-mini-app-retry"
                onClick={() => setAttempt(value => value + 1)}
              >
                <RotateCcw size={16} aria-hidden="true" /> Try again
              </button>
            </div>
          </div>
        )}
        {authState.status === 'ready' && (
          <AIChatPanel
            isOpen
            onClose={() => window.Telegram?.WebApp?.close?.()}
            currentDate={new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' })}
            isPhone
          />
        )}
      </main>
      <style jsx global>{`
        .telegram-mini-app-root {
          position: fixed;
          inset: 0;
          min-height: var(--tg-viewport-height, 100dvh);
          background: var(--bg);
          color: var(--text-primary);
        }
        .telegram-mini-app-gate {
          width: 100%;
          height: var(--tg-viewport-height, 100dvh);
          display: flex;
          align-items: center;
          justify-content: center;
          padding:
            max(var(--space-6), var(--safe-top))
            max(var(--space-4), var(--safe-right))
            max(var(--space-6), var(--safe-bottom))
            max(var(--space-4), var(--safe-left));
          box-sizing: border-box;
          background: var(--bg);
          color: var(--text-primary);
          font-family: var(--font-sans);
        }
        .telegram-mini-app-card {
          width: min(100%, 360px);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--space-3);
          padding: var(--space-6);
          border-radius: var(--radius-lg);
          background: var(--surface);
          text-align: center;
          box-shadow: var(--shadow-lg);
        }
        .telegram-mini-app-mark {
          width: 48px;
          height: 48px;
          display: grid;
          place-items: center;
          color: var(--accent);
          background: var(--accent-muted);
          border: 1px solid var(--accent-border);
          border-radius: var(--radius-md);
        }
        .telegram-mini-app-mark--error {
          color: var(--danger);
          background: var(--danger-muted);
          border-color: var(--danger-border);
        }
        .telegram-mini-app-title {
          font-weight: 700;
          font-size: var(--text-lg);
          line-height: var(--leading-tight);
          color: var(--text-primary);
        }
        .telegram-mini-app-copy {
          color: var(--text-secondary);
          font-size: var(--text-sm);
          line-height: var(--leading-body);
          overflow-wrap: anywhere;
        }
        .telegram-mini-app-retry {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: var(--space-2);
          min-height: var(--tap-min);
          margin-top: var(--space-2);
          padding: 10px 20px;
          color: var(--accent-contrast);
          background: var(--accent);
          border: 1px solid var(--accent);
          border-radius: var(--radius-md);
          font: inherit;
          font-size: var(--text-sm);
          font-weight: 600;
          cursor: pointer;
          touch-action: manipulation;
          transition:
            transform var(--dur-press) var(--ease-out),
            opacity var(--dur-micro) var(--ease-out);
        }
        .telegram-mini-app-retry:hover {
          background: var(--accent-hover);
          border-color: var(--accent-hover);
        }
        .telegram-mini-app-retry:active {
          transform: scale(0.97);
        }
        @media (prefers-reduced-motion: reduce) {
          .telegram-mini-app-retry {
            transition-duration: 0.01ms !important;
            transform: none !important;
          }
        }
      `}</style>
    </>
  );
}
