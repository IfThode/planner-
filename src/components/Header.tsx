'use client';

import React from 'react';
import { useSync } from '@/lib/sync/useSync';
import { useTimer } from '@/lib/timer/useTimer';
import {
  WifiOff, RefreshCw, CheckCircle2, Clock, AlertTriangle,
  Lock, Play, Pause, Square, Save, Settings, Menu, X,
} from 'lucide-react';

interface HeaderProps {
  onOpenLogin: () => void;
  isPC: boolean;
  onOpenAIChat?: () => void;
  onLockSession?: () => void;
  onOpenSettings?: () => void;
  showMenuButton?: boolean;
  isMenuOpen?: boolean;
  onToggleMenu?: () => void;
  menuControlsId?: string;
}

/** Format seconds as "1m 30s" or "45s" */
function fmtSeconds(sec?: number) {
  if (!sec || sec <= 0) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

/** Format a timestamp as "HH:MM" */
function fmtTime(ts: number | null) {
  if (!ts) return 'Never';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function SyncBadge({
  sync,
  onOpenLogin,
}: {
  sync: ReturnType<typeof useSync>;
  onOpenLogin: () => void;
}) {
  const isAuthError =
    sync.status === 'auth_required' ||
    (sync.errorMessage &&
      (sync.errorMessage.toLowerCase().includes('login') ||
        sync.errorMessage.toLowerCase().includes('auth')));

  if (isAuthError) {
    return (
      <button
        type="button"
        onClick={onOpenLogin}
        className="v-pill-btn v-pill-btn-accent"
        style={{ fontSize: 'var(--text-xs)' }}
        title="Log in to enable cloud sync"
        aria-label="Log in to sync"
      >
        <Lock size={14} aria-hidden="true" />
        <span>Login to Sync</span>
      </button>
    );
  }

  if (sync.status === 'offline') {
    const queuedLabel = sync.unsyncedCount > 0 ? `Offline · ${sync.unsyncedCount} queued` : 'Offline';
    return (
      <div
        className="v-status-badge"
        style={{ minHeight: 'var(--tap-min)', paddingInline: 'var(--space-3)' }}
        title={
          sync.unsyncedCount > 0
            ? `${sync.unsyncedCount} change${sync.unsyncedCount === 1 ? '' : 's'} saved on this device — will sync automatically when online`
            : "You're offline — data saved locally"
        }
      >
        <WifiOff size={14} aria-hidden="true" />
        <span>{queuedLabel}</span>
      </div>
    );
  }

  if (sync.warningIfStale || sync.errorMessage) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <div
          className="v-status-badge"
          style={{
            minHeight: 'var(--tap-min)',
            paddingInline: 'var(--space-3)',
            background: 'var(--danger-muted)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger)',
          }}
          title={sync.errorMessage || 'Save error — click Retry'}
        >
          <AlertTriangle size={14} aria-hidden="true" />
          <span>Error saving</span>
        </div>
        <button
          type="button"
          onClick={() => sync.triggerSync()}
          className="v-pill-btn v-pill-btn-primary"
          style={{ fontSize: 'var(--text-xs)' }}
          aria-label="Retry sync"
        >
          <Save size={14} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (sync.status === 'syncing') {
    return (
      <div
        className="v-status-badge"
        style={{
          minHeight: 'var(--tap-min)',
          paddingInline: 'var(--space-3)',
          background: 'var(--accent-muted)',
          borderColor: 'var(--accent-border)',
          color: 'var(--accent)',
        }}
        aria-label="Saving…"
      >
        <RefreshCw size={14} className="ui-spin" aria-hidden="true" />
        <span>Saving…</span>
      </div>
    );
  }

  if (sync.status === 'changes_waiting') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <div
          className="v-status-badge"
          style={{
            minHeight: 'var(--tap-min)',
            paddingInline: 'var(--space-3)',
            background: 'var(--warning-muted)',
            borderColor: 'var(--warning-border)',
            color: 'var(--warning)',
          }}
          title={`Auto-saves in ${fmtSeconds(sync.secondsUntilSync)}`}
        >
          <Clock size={14} aria-hidden="true" />
          <span>Unsaved · {fmtSeconds(sync.secondsUntilSync)}</span>
        </div>
        <button
          type="button"
          onClick={() => sync.triggerSync()}
          className="v-pill-btn v-pill-btn-primary"
          style={{ fontSize: 'var(--text-xs)' }}
          title="Save now"
          aria-label="Save now"
        >
          <Save size={14} aria-hidden="true" />
          <span>Save</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="v-status-badge"
      style={{
        minHeight: 'var(--tap-min)',
        paddingInline: 'var(--space-3)',
        background: 'var(--success-muted)',
        borderColor: 'var(--success-border)',
        color: 'var(--success)',
      }}
      title={sync.lastSyncedAt ? `Last saved: ${fmtTime(sync.lastSyncedAt)}` : 'All changes saved'}
    >
      <CheckCircle2 size={14} aria-hidden="true" />
      <span>Saved</span>
    </div>
  );
}

export function Header({
  onOpenLogin, isPC,
  onOpenAIChat, onLockSession, onOpenSettings,
  showMenuButton, isMenuOpen, onToggleMenu, menuControlsId,
}: HeaderProps) {
  const [avatarUrl, setAvatarUrl] = React.useState('/icons/icon-192.png');

  React.useEffect(() => {
    const saved = localStorage.getItem('np_sams_ai_avatar');
    if (saved) setAvatarUrl(saved);
  }, []);

  const sync = useSync();
  const { activeTimer, formattedCountdown, isFocus, isTimerRunning, pauseTimer, resumeTimer, stopTimer } = useTimer();

  return (
    <header className={`app-header ${isPC ? 'is-desktop' : 'is-mobile'}`}>
      {/* ── Logo / AI Chat Trigger ── */}
      <div className="app-header__identity">
        {showMenuButton && onToggleMenu && (
          <button
            type="button"
            onClick={onToggleMenu}
            className={`v-circle-btn header-nav-toggle${isMenuOpen ? ' active' : ''}`}
            aria-expanded={Boolean(isMenuOpen)}
            aria-controls={menuControlsId}
            aria-label={isMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            title={isMenuOpen ? 'Close menu' : 'Navigation menu'}
          >
            {isMenuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenAIChat}
          className="app-brand"
          title="Open Sam's AI"
          aria-label="Open Sam's AI"
        >
          <span className="app-brand__avatar">
            <img
              src={avatarUrl}
              alt=""
              aria-hidden
              onError={() => setAvatarUrl('/icons/icon-192.png')}
            />
          </span>
          <span className="app-brand__copy">
            <span className="app-brand__name">Sam&rsquo;Space</span>
            <span className="app-brand__tagline">Personal workspace</span>
          </span>
        </button>

        {/* ── Active Pomodoro Pill (PC) ── */}
        {isPC && activeTimer && (
          <div className="app-header__timer">
            <span className={`timer-state-dot${isFocus ? '' : ' is-break'}`} aria-hidden="true" />
            <span className="app-header__timer-label">{activeTimer.taskTitle}</span>
            <span
              className="app-header__timer-count"
              role="timer"
              aria-live="off"
              aria-label={`${isFocus ? 'Focus' : 'Break'} timer, ${formattedCountdown} remaining`}
            >
              {formattedCountdown}
            </span>
            <div className="app-header__timer-controls">
              <button
                type="button"
                onClick={isTimerRunning ? pauseTimer : resumeTimer}
                className="v-circle-btn"
                aria-label={isTimerRunning ? 'Pause timer' : 'Resume timer'}
              >
                {isTimerRunning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={stopTimer}
                className="v-circle-btn"
                aria-label="Stop timer"
              >
                <Square size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Right Controls ── */}
      <div className="app-header__controls">
        <SyncBadge sync={sync} onOpenLogin={onOpenLogin} />

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="v-circle-btn"
            aria-label="Settings"
            title="Settings"
          >
            <Settings size={17} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onLockSession ?? onOpenLogin}
          className="v-circle-btn"
          aria-label="Lock session"
          title="Lock"
        >
          <Lock size={17} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}