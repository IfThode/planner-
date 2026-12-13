'use client';

import React, { useState } from 'react';
import { Lock, Shield, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { syncEngine } from '@/lib/sync/syncEngine';
import { apiFetch, storeSessionToken } from '@/lib/api/apiClient';
import { recordSessionActivity, syncOfflinePasswordVerifier } from '@/lib/auth/offlineAuth';
import { refreshSocketAuthorization } from '@/lib/sync/socketClient';

interface LoginModalProps {
  isOpen?: boolean;
  onClose: () => void;
}

export function LoginModal({ isOpen = true, onClose }: LoginModalProps) {
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const res = await apiFetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (res.ok) {
        if (data.token) {
          storeSessionToken(data.token);
        }
        recordSessionActivity();
        await syncOfflinePasswordVerifier(password.trim() || password);
        refreshSocketAuthorization();
        void syncEngine.triggerSync();
        onClose();
      } else {
        setError(data.error || `Failed (${res.status})`);
      }
    } catch { setError('Network error — check your connection and try again.'); }
    finally { setLoading(false); }
  };

  return (
    <div className="v-modal-backdrop" style={{ zIndex: 80 }} role="dialog" aria-modal="true" aria-labelledby="login-modal-title">
      <div className="v-modal-dialog" style={{ width: '100%', maxWidth: 380, padding: 'var(--space-6)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-6)' }}>
          <div style={{ width: 44, height: 44, borderRadius: 'var(--radius-md)', background: 'var(--accent-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Shield size={20} color="var(--accent)" aria-hidden="true" />
          </div>
          <div>
            <h2 id="login-modal-title" className="font-bloody" style={{ margin: 0, fontSize: 'var(--text-xl)', color: 'var(--text-primary)', lineHeight: 'var(--leading-tight)' }}>
              Cloud Sync
            </h2>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
              Login to enable sync across devices
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <label htmlFor="cloud-sync-password" className="g-label" style={{ display: 'block', marginBottom: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--text-secondary)' }}>
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="cloud-sync-password"
                type={showPwd ? 'text' : 'password'}
                className="v-input g-input"
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoFocus
                placeholder="Enter your password"
                style={{ paddingRight: 48 }}
              />
              <button
                type="button"
                onClick={() => setShowPwd(!showPwd)}
                aria-label={showPwd ? 'Hide password' : 'Show password'}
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
              >
                {showPwd ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: 'var(--space-3) var(--space-4)',
                background: 'var(--danger-muted)',
                border: '1px solid var(--danger-border)',
                borderRadius: 'var(--radius-md)',
                marginBottom: 'var(--space-4)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                color: 'var(--danger)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
            <button type="button" onClick={onClose} className="g-btn" style={{ flex: 1 }}>
              Cancel
            </button>
            <button type="submit" disabled={loading || !password} className="g-btn g-btn-primary" style={{ flex: 2 }}>
              <Lock size={15} aria-hidden="true" />
              <span>{loading ? 'Signing in…' : 'Sign In'}</span>
            </button>
          </div>
        </form>

        <p style={{ marginTop: 'var(--space-4)', marginBottom: 0, fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textAlign: 'center', lineHeight: 'var(--leading-body)' }}>
          The app works offline without logging in. Login is only needed for cloud sync between devices.
        </p>
      </div>
    </div>
  );
}