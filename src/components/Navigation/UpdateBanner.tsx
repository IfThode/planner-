'use client';

import React, { useState, useEffect } from 'react';
import { onServiceWorkerUpdate } from '@/lib/pwa/registerSw';
import { RefreshCw, X } from 'lucide-react';

export function UpdateBanner() {
  const [showUpdate, setShowUpdate] = useState(false);
  const [reloadFn, setReloadFn] = useState<(() => void) | null>(null);

  useEffect(() => {
    onServiceWorkerUpdate((reload) => {
      setReloadFn(() => reload);
      setShowUpdate(true);
    });
  }, []);

  if (!showUpdate) return null;

  return (
    <div
      role="alert"
      className="ui-page-enter"
      style={{
        background: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        boxShadow: 'var(--shadow-sm)',
        padding: 'calc(var(--space-2) + var(--safe-top)) var(--space-4) var(--space-2)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 'var(--space-3)',
        position: 'sticky',
        top: 0,
        zIndex: 50,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          fontSize: 'var(--text-sm)',
          color: 'var(--text-primary)',
          fontWeight: 500,
        }}
      >
        <RefreshCw size={16} color="var(--accent)" className="ui-spin" style={{ flexShrink: 0 }} aria-hidden="true" />
        <span>New version of Sam&apos;Space is ready — reload to update.</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => { if (reloadFn) reloadFn(); else window.location.reload(); }}
          className="g-btn g-btn-primary"
        >
          Reload
        </button>
        <button
          type="button"
          onClick={() => setShowUpdate(false)}
          className="g-icon-btn"
          aria-label="Dismiss"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}