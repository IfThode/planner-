'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Lock, Eye, EyeOff, ArrowRight, ShieldCheck, AlertTriangle, WifiOff, CheckCircle2, LoaderCircle } from 'lucide-react';
import { apiFetch, storeSessionToken } from '@/lib/api/apiClient';
import {
  loadOfflinePasswordVerifier,
  syncOfflinePasswordVerifier,
  verifyOfflinePassword,
} from '@/lib/auth/offlineAuth';

interface MasterLockScreenProps {
  onUnlock: (options?: { offline?: boolean }) => void;
}

export function MasterLockScreen({ onUnlock }: MasterLockScreenProps) {
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [offlineReady, setOfflineReady] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const tid = setTimeout(() => inputRef.current?.focus(), 150);
    let cancelled = false;
    void loadOfflinePasswordVerifier().then(verifier => {
      if (!cancelled) setOfflineReady(Boolean(verifier));
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      cancelled = true;
      clearTimeout(tid);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function tryOfflineUnlock(candidate: string, unreachableMessage?: string): Promise<boolean> {
    const result = await verifyOfflinePassword(candidate);
    if (result.ok) {
      onUnlock({ offline: true });
      return true;
    }
    if (result.reason === 'not_configured') {
      setError(
        unreachableMessage ||
          'Offline password is not synced on this device yet. Connect online once and unlock to enable offline login.'
      );
    } else {
      setError('Invalid master password.');
      inputRef.current?.select();
    }
    return false;
  }

  async function handleUnlock(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = password.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError('');
    try {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!online) {
        await tryOfflineUnlock(trimmed);
        return;
      }

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 6000);
      try {
        const res = await apiFetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: trimmed }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.token) {
          storeSessionToken(data.token);
          await syncOfflinePasswordVerifier(trimmed);
          setOfflineReady(true);
          onUnlock({ offline: false });
          return;
        }
        if (res.status >= 500) {
          await tryOfflineUnlock(
            trimmed,
            data?.error || 'Server temporarily unavailable and no offline password is synced on this device.'
          );
          return;
        }
        setError(data?.error || 'Invalid master password.');
        inputRef.current?.select();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        await tryOfflineUnlock(
          trimmed,
          offlineReady ? msg : 'Unable to reach server and offline password is not synced yet. Try again when online.'
        );
      } finally {
        window.clearTimeout(timeoutId);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding:
          'max(var(--space-4), var(--safe-top)) var(--space-4) max(var(--space-4), var(--safe-bottom))',
        background: 'var(--bg)',
      }}
    >
      <div className="vision-room-bg" />

      <div
        className="v-card ui-page-enter"
        style={{
          width: '100%',
          maxWidth: 400,
          padding: 'var(--space-8) var(--space-6)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
          zIndex: 10,
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div style={{ position: 'relative', marginBottom: 'var(--space-6)' }}>
          <div
            style={{
              width: 76,
              height: 76,
              borderRadius: 'var(--radius-pill)',
              overflow: 'hidden',
              padding: 'var(--space-1)',
              background: 'var(--accent-muted)',
              border: '2px solid var(--accent-border)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <img
              src="/icons/icon-192.png"
              alt="Sam'Space"
              style={{ width: '100%', height: '100%', borderRadius: 'var(--radius-pill)', objectFit: 'cover' }}
            />
          </div>
          <div
            style={{
              position: 'absolute',
              bottom: -4,
              right: -4,
              width: 28,
              height: 28,
              borderRadius: 'var(--radius-pill)',
              background: 'var(--accent)',
              border: '2px solid var(--surface)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Lock size={14} color="var(--accent-contrast)" aria-hidden="true" />
          </div>
        </div>

        <h1
          style={{
            fontSize: 'var(--text-2xl)',
            fontWeight: 700,
            lineHeight: 'var(--leading-tight)',
            margin: '0 0 var(--space-2)',
            color: 'var(--text-primary)',
            textAlign: 'center',
          }}
        >
          Sam&rsquo;Space
        </h1>
        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--text-muted)',
            textAlign: 'center',
            margin: '0 0 var(--space-4)',
            maxWidth: '28ch',
            lineHeight: 'var(--leading-body)',
          }}
        >
          Protected workspace · Enter your master password
        </p>

        <div
          className="v-status-badge"
          style={{
            marginBottom: 'var(--space-6)',
            padding: 'var(--space-2) var(--space-3)',
            background: !isOnline ? 'var(--warning-muted)' : 'var(--success-muted)',
            borderColor: !isOnline ? 'var(--warning-border)' : 'var(--success-border)',
            color: !isOnline ? 'var(--warning)' : 'var(--success)',
          }}
        >
          {!isOnline ? (
            <>
              <WifiOff size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                {offlineReady
                  ? 'Offline mode · Synced password unlock ready'
                  : 'Offline mode · Unlock online once to sync password'}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>
                {offlineReady
                  ? 'Offline password synced · 5h saved session'
                  : 'Online unlock will sync offline password'}
              </span>
            </>
          )}
        </div>

        {error && (
          <div
            id="lock-error"
            role="alert"
            style={{
              width: '100%',
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              marginBottom: 'var(--space-4)',
              background: 'var(--danger-muted)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger)',
              fontSize: 'var(--text-sm)',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form
          onSubmit={handleUnlock}
          style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
          aria-label="Unlock form"
        >
          <div style={{ position: 'relative', width: '100%' }}>
            <input
              ref={inputRef}
              type={showPwd ? 'text' : 'password'}
              value={password}
              onChange={e => { setPassword(e.target.value); if (error) setError(''); }}
              placeholder="Master password…"
              className="v-input"
              style={{ paddingRight: 48, minHeight: 48 }}
              disabled={loading}
              autoComplete="current-password"
              aria-label="Master password"
              aria-describedby={error ? 'lock-error' : undefined}
            />
            <button
              type="button"
              onClick={() => setShowPwd(p => !p)}
              style={{
                position: 'absolute',
                right: 2,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 44,
                height: 44,
                background: 'none',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 'var(--radius-sm)',
              }}
              aria-label={showPwd ? 'Hide password' : 'Show password'}
            >
              {showPwd ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={!password.trim() || loading}
            className="v-pill-btn v-pill-btn-primary"
            style={{ width: '100%', minHeight: 48 }}
            aria-busy={loading}
          >
            {loading ? (
              <>
                <LoaderCircle size={16} className="ui-spin" aria-hidden="true" />
                <span>Verifying…</span>
              </>
            ) : (
              <>
                <ShieldCheck size={17} aria-hidden="true" />
                <span>Unlock Workspace</span>
                <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}