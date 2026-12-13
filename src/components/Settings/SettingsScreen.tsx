'use client';

import React, { useState, useEffect } from 'react';
import { exportAllDataToJson, importDataFromJson } from '@/lib/data/sampleData';
import { db } from '@/lib/db';
import {
  exportDiaryAsPdf,
  exportNotesAsPdf,
  extractChronologicalDiaryDays,
  extractChronologicalNotesDays,
  printDiaryChronological,
  printNotesChronological,
} from '@/lib/export/notesDiaryExport';
import { syncEngine } from '@/lib/sync/syncEngine';
import {
  Download, Upload, LogOut, Sparkles, Check, Bell, Volume2, Clock, Send,
  Printer, StickyNote, NotebookPen, LoaderCircle
} from 'lucide-react';
import { apiFetch } from '@/lib/api/apiClient';
import {
  getStoredSessionToken,
  hasOfflinePasswordVerifierSync,
  loadOfflinePasswordVerifier,
} from '@/lib/auth/offlineAuth';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import { BriefSchedulingModal } from '../Telegram/BriefSchedulingModal';
import {
  getNotificationStatus,
  requestNotificationPermission,
  sendPomodoroNotification,
  type NotificationStatus
} from '@/lib/notifications/notificationManager';
import { getEthiopianClock } from '@/lib/date/ethiopianTime';

interface SettingsScreenProps {
  onOpenLogin?: () => void;
  onLogout?: () => void;
  isPhone?: boolean;
}

export function SettingsScreen({
  onOpenLogin,
  onLogout,
  isPhone,
}: SettingsScreenProps) {
  const [message, setMessage] = useState('');
  const [importError, setImportError] = useState('');
  const [activeExport, setActiveExport] = useState<
    'notes-pdf' | 'notes-print' | 'diary-pdf' | 'diary-print' | null
  >(null);
  const [exportProgress, setExportProgress] = useState('');
  const [exportError, setExportError] = useState('');
  const [archiveCounts, setArchiveCounts] = useState({
    notesDays: 0,
    diaryDays: 0,
    diaryPhotos: 0,
  });
  const [notifStatus, setNotifStatus] = useState<NotificationStatus>(getNotificationStatus());
  const [isBriefModalOpen, setIsBriefModalOpen] = useState(false);
  const [calendarMode, setCalendarMode] = useState<'ethiopian' | 'gregorian'>('ethiopian');
  const [nowDate, setNowDate] = useState(() => new Date());
  const [offlinePwdReady, setOfflinePwdReady] = useState(() => hasOfflinePasswordVerifierSync());
  const [hasSavedSessionToken, setHasSavedSessionToken] = useState(() => Boolean(getStoredSessionToken()));
  const [verifyingTelegram, setVerifyingTelegram] = useState(false);
  const [telegramVerification, setTelegramVerification] = useState<{
    ok: boolean;
    message: string;
    channelTitle?: string;
    botUsername?: string;
    canPostMessages?: boolean;
  } | null>(null);

  useEffect(() => {
    const saved = (localStorage.getItem('np_calendar_mode') as 'ethiopian' | 'gregorian') || 'ethiopian';
    setCalendarMode(saved);
    setHasSavedSessionToken(Boolean(getStoredSessionToken()));
    void loadOfflinePasswordVerifier().then(verifier => {
      setOfflinePwdReady(Boolean(verifier));
    });

    const refreshArchiveCounts = async () => {
      try {
        const [days, media] = await Promise.all([db.days.toArray(), db.offlineMedia.toArray()]);
        const notesDays = extractChronologicalNotesDays(days);
        const diaryDays = extractChronologicalDiaryDays(days, media);
        const diaryPhotos = diaryDays.reduce((acc, d) => acc + d.photos.length, 0);
        setArchiveCounts({
          notesDays: notesDays.length,
          diaryDays: diaryDays.length,
          diaryPhotos,
        });
      } catch {}
    };

    void refreshArchiveCounts();
    const unsubRemote = syncEngine.subscribeRemoteChanges(() => {
      void refreshArchiveCounts();
    });

    const interval = setInterval(() => setNowDate(new Date()), 1000);
    return () => {
      clearInterval(interval);
      unsubRemote();
    };
  }, []);

  const liveClock = getEthiopianClock(nowDate, 'Africa/Addis_Ababa');
  const todayGreg = nowDate.toLocaleDateString('en-US', {
    timeZone: 'Africa/Addis_Ababa',
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const showMsg = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(''), 3000);
  };

  const handleExport = async (source?: HTMLElement | null) => {
    await withActionFeedback('Exporting backup', async () => {
      try {
        await exportAllDataToJson();
        showMsg('Data exported successfully');
      } catch (error) {
        showMsg('Export failed');
        throw error;
      }
    }, source);
  };

  const runPdfOrPrintExport = async (
    kind: 'notes-pdf' | 'notes-print' | 'diary-pdf' | 'diary-print'
  ) => {
    if (activeExport) return;
    setActiveExport(kind);
    setExportError('');
    setExportProgress('Preparing archive…');
    try {
      if (kind === 'notes-pdf') {
        const res = await exportNotesAsPdf(p => setExportProgress(p.message));
        showMsg(`Downloaded Notes PDF (${res.dayCount} day${res.dayCount === 1 ? '' : 's'}).`);
      } else if (kind === 'notes-print') {
        const res = await printNotesChronological();
        showMsg(`Opened Print view for ${res.dayCount} Notes day${res.dayCount === 1 ? '' : 's'}.`);
      } else if (kind === 'diary-pdf') {
        const res = await exportDiaryAsPdf(p => setExportProgress(p.message));
        showMsg(
          `Downloaded Diary PDF (${res.dayCount} day${res.dayCount === 1 ? '' : 's'}, ${res.photoCount} photo${res.photoCount === 1 ? '' : 's'}).`
        );
      } else {
        const res = await printDiaryChronological(p => setExportProgress(p.message));
        showMsg(
          `Opened Print view for ${res.dayCount} Diary day${res.dayCount === 1 ? '' : 's'} (${res.photoCount} photo${res.photoCount === 1 ? '' : 's'}).`
        );
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setActiveExport(null);
      setExportProgress('');
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const source = e.currentTarget;
    setImportError('');
    await withActionFeedback('Importing backup', async () => {
      try {
        const text = await file.text();
        const result = await importDataFromJson(text);
        syncEngine.notifyLocalMutation();
        showMsg(`Imported ${result.count} records`);
      } catch (err: any) {
        setImportError(err.message || 'Import failed');
        throw err;
      } finally {
        if (source.isConnected) source.value = '';
      }
    }, source);
  };

  const sectionPad = isPhone ? 'var(--space-4)' : 'var(--space-6)';

  return (
    <div
      className="ui-stagger-list"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-6)',
        width: '100%',
        maxWidth: 640,
        paddingBottom: 'var(--safe-bottom)',
      }}
    >
      {message && (
        <div
          role="status"
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--success-muted)',
            borderColor: 'var(--success-border)',
            color: 'var(--success)',
            fontSize: 'var(--text-sm)',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
          }}
        >
          <Check size={16} aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {/* Header */}
      <div className="v-card" style={{ padding: sectionPad }}>
        <h1
          className="font-bloody"
          style={{
            fontSize: isPhone ? 'var(--text-2xl)' : 'var(--text-3xl)',
            margin: 0,
            lineHeight: 'var(--leading-tight)',
            color: 'var(--text-primary)',
          }}
        >
          SETTINGS
        </h1>
        <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
          Visual system, cloud database sync, and data backup
        </p>
      </div>

      {/* ── 1. VISUAL DESIGN SYSTEM ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
          VISUAL DESIGN SYSTEM
        </div>
        <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--text-primary)' }}>
          Adaptive Light &amp; Dark Tokens
        </div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Single-accent design system with neutral elevation surfaces, automatic light/dark palette switching, and 44–48px touch targets across desktop and mobile.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <span className="v-status-badge">
            <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--bg)', border: '1px solid var(--border-strong)' }} aria-hidden="true" />
            Neutral Surfaces
          </span>
          <span className="v-status-badge" style={{ background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--accent)' }} aria-hidden="true" />
            Brand Accent
          </span>
          <span className="v-status-badge" style={{ background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--success)' }} aria-hidden="true" />
            WCAG AA Semantic
          </span>
        </div>
      </div>

      {/* ── 2. POMODORO NOTIFICATIONS ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            POMODORO NOTIFICATIONS
          </div>
          <span
            className="v-status-badge"
            style={
              notifStatus === 'granted'
                ? { background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                : notifStatus === 'denied'
                ? { background: 'var(--danger-muted)', borderColor: 'var(--danger-border)', color: 'var(--danger)' }
                : { background: 'var(--warning-muted)', borderColor: 'var(--warning-border)', color: 'var(--warning)' }
            }
          >
            {notifStatus === 'granted'
              ? 'Active (Online & Offline)'
              : notifStatus === 'denied'
              ? 'Blocked by Browser'
              : 'Permission Needed'}
          </span>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Notifications alert you when 25-minute Pomodoro focus blocks begin, when it is time for a 5-minute break, and when your task goal is completed. Both online and offline devices are supported.
        </p>

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          {notifStatus !== 'granted' && (
            <button
              type="button"
              onClick={event => {
                void withActionFeedback('Enabling notifications', async () => {
                  const res = await requestNotificationPermission();
                  setNotifStatus(res);
                  if (res === 'granted') {
                    showMsg('Notifications enabled successfully!');
                    await sendPomodoroNotification('test', { taskTitle: 'Test Task' });
                  } else if (res === 'denied') {
                    showMsg('Notifications were blocked. Please enable them in your browser site settings.');
                  }
                }, event.currentTarget);
              }}
              className="v-pill-btn v-pill-btn-primary"
            >
              <Bell size={16} aria-hidden="true" />
              <span>Enable Notifications</span>
            </button>
          )}

          <button
            type="button"
            onClick={event => {
              void withActionFeedback('Testing sound and alert', async () => {
                await sendPomodoroNotification('test', { taskTitle: 'Sample Task' });
                showMsg('Played chime & sent test notification!');
              }, event.currentTarget);
            }}
            className="v-pill-btn"
          >
            <Volume2 size={16} aria-hidden="true" />
            <span>Test Sound &amp; Alert</span>
          </button>
        </div>
      </div>

      {/* ── 3. AI PROVIDERS & MODEL CONFIGURATION ── */}
      <AIProviderSettingsSection showMsg={showMsg} isPhone={isPhone} />

      {/* ── 4. TELEGRAM AUTOMATION & DAILY BRIEFS ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            TELEGRAM AUTOMATION &amp; DAILY BRIEFS
          </div>
          <span className="v-status-badge" style={{ background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }}>
            Active (UTC+3 / EAT)
          </span>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Automatically sends your morning daily focus plan (08:00 EAT / ጠዋት 2:00) and evening reflection review (20:00 EAT / ማታ 2:00) directly to your Telegram channel. Supports Ethiopian calendar &amp; Habesha clock displays, manual overrides, content attachments, and schedule skips.
        </p>

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" onClick={() => setIsBriefModalOpen(true)} className="v-pill-btn v-pill-btn-primary">
            <Clock size={15} aria-hidden="true" />
            <span>Manage Daily Brief Schedules &amp; Overrides</span>
          </button>

          <button
            type="button"
            disabled={verifyingTelegram}
            onClick={async () => {
              setVerifyingTelegram(true);
              try {
                const res = await apiFetch('/api/telegram/verify');
                const data = (await res.json()) as {
                  ok?: boolean;
                  canPost?: boolean;
                  canPostMessages?: boolean;
                  diagnostic?: string;
                  message?: string;
                  error?: string;
                  channel?: { title?: string } | null;
                  bot?: { username?: string } | null;
                };
                const canPost = Boolean(data.canPost ?? data.canPostMessages);
                setTelegramVerification({
                  ok: Boolean(res.ok && data.ok && canPost),
                  message: data.diagnostic || data.message || data.error || (res.ok ? 'Telegram channel verified.' : 'Channel verification failed.'),
                  channelTitle: data.channel?.title,
                  botUsername: data.bot?.username ? `@${data.bot.username}` : undefined,
                  canPostMessages: canPost,
                });
              } catch (err) {
                setTelegramVerification({
                  ok: false,
                  message: err instanceof Error ? err.message : 'Unable to verify Telegram channel.',
                });
              } finally {
                setVerifyingTelegram(false);
              }
            }}
            className="v-pill-btn"
          >
            {verifyingTelegram ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
            <span>{verifyingTelegram ? 'Verifying Channel…' : 'Verify Channel Connection'}</span>
          </button>
        </div>

        {telegramVerification && (
          <div
            role={telegramVerification.ok ? 'status' : 'alert'}
            style={{
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              fontSize: 'var(--text-xs)',
              background: telegramVerification.ok ? 'var(--success-muted)' : 'var(--danger-muted)',
              border: `1px solid ${telegramVerification.ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
              color: telegramVerification.ok ? 'var(--success)' : 'var(--danger)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-1)',
            }}
          >
            <div style={{ fontWeight: 700 }}>
              {telegramVerification.ok ? '✓ Channel Ready to Publish' : '⚠ Channel Verification Issue'}
            </div>
            <div style={{ color: 'var(--text-primary)' }}>{telegramVerification.message}</div>
            {(telegramVerification.channelTitle || telegramVerification.botUsername) && (
              <div style={{ color: 'var(--text-muted)' }}>
                {telegramVerification.channelTitle ? `Channel: ${telegramVerification.channelTitle}` : ''}
                {telegramVerification.channelTitle && telegramVerification.botUsername ? ' · ' : ''}
                {telegramVerification.botUsername ? `Bot: ${telegramVerification.botUsername}` : ''}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 5. ETHIOPIAN CALENDAR & TRADITIONAL HABESHA CLOCK ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            ETHIOPIAN CALENDAR &amp; HABESHA CLOCK SYSTEM
          </div>
          <span className="v-status-badge">Africa/Addis_Ababa (UTC+3)</span>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          NightPlanner supports the traditional Ethiopian clock (12-hour cycle starting at 6:00 AM dawn as 12:00 am) and full Ethiopian calendar (all 13 months including Pagume, leap years, and New Year transitions).
        </p>

        <div
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--surface-2)',
            borderRadius: 'var(--radius-md)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)',
          }}
        >
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
            Live Addis Ababa Clock &amp; Dual Calendar
          </div>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
            🕒 {liveClock.internationalTime} ({liveClock.internationalTime12h}) · <span style={{ color: 'var(--accent)' }}>🇪🇹 {liveClock.ethiopianTimeStr}</span>
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            📅 {todayGreg} · <span style={{ color: 'var(--accent)', fontWeight: 600 }}>🇪🇹 {liveClock.ethiopianDateStr} ({liveClock.ethiopianDateAmStr})</span>
          </div>
        </div>

        <div>
          <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 'var(--space-2)' }}>
            Daily Task Grouping &amp; Boundary Mode:
          </label>
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setCalendarMode('ethiopian');
                localStorage.setItem('np_calendar_mode', 'ethiopian');
                showMsg('Ethiopian mode active: daily boundary is 6:00 AM dawn.');
              }}
              className={`v-pill-btn${calendarMode === 'ethiopian' ? ' v-pill-btn-primary' : ''}`}
            >
              <span>🇪🇹 Ethiopian Day Boundary (6:00 AM Dawn)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCalendarMode('gregorian');
                localStorage.setItem('np_calendar_mode', 'gregorian');
                showMsg('Gregorian mode active: daily boundary is 12:00 AM midnight.');
              }}
              className={`v-pill-btn${calendarMode === 'gregorian' ? ' v-pill-btn-primary' : ''}`}
            >
              <span>Standard Gregorian Midnight (12:00 AM)</span>
            </button>
          </div>
          <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
            {calendarMode === 'ethiopian'
              ? 'Tasks scheduled between 12:00 AM and 5:59 AM belong to the traditional Ethiopian day that started at 6:00 AM yesterday. At 6:00 AM, the new day starts.'
              : 'Tasks are grouped by standard midnight-to-midnight international calendar boundaries.'}
          </p>
        </div>
      </div>

      {/* ── 6. ACCOUNT & CLOUD DATABASE SYNC ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
          CLOUD DATABASE SYNC
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Sam&apos;Space stores everything on your device first in IndexedDB, and automatically synchronizes with your Neon Postgres cloud database when online.
        </p>

        <div
          style={{
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--surface-2)',
            fontSize: 'var(--text-xs)',
            color: 'var(--text-secondary)',
            lineHeight: 'var(--leading-body)',
          }}
        >
          <div>
            <strong>Session lock:</strong> Auto-locks after 5 hours idle while keeping your cloud sync session saved.
          </div>
          <div>
            <strong>Saved cloud session:</strong> {hasSavedSessionToken ? 'Saved on this device' : 'Not signed in'} ·{' '}
            <strong>Offline password unlock:</strong> {offlinePwdReady ? 'Synced on this device' : 'Unlock online once to sync'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          {onOpenLogin && (
            <button type="button" onClick={onOpenLogin} className="v-pill-btn v-pill-btn-primary">
              Sign In to Cloud
            </button>
          )}

          {onLogout && (
            <button type="button" onClick={onLogout} className="v-pill-btn v-pill-btn-danger">
              <LogOut size={15} aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 7. BACKUP & RESTORE ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
          DATA BACKUP &amp; RESTORE
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Export all your tasks, strategies, and Pomodoro time logs into a single portable JSON file, or restore them anytime.
        </p>

        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <button type="button" onClick={event => { void handleExport(event.currentTarget); }} className="v-pill-btn">
            <Download size={15} aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          <label className="v-pill-btn" style={{ cursor: 'pointer' }}>
            <Upload size={15} aria-hidden="true" />
            <span>Import JSON</span>
            <input type="file" accept=".json" onChange={handleImport} style={{ display: 'none' }} />
          </label>
        </div>

        {importError && (
          <div
            role="alert"
            style={{
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--danger-muted)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger)',
              fontSize: 'var(--text-xs)',
              fontWeight: 500,
            }}
          >
            {importError}
          </div>
        )}
      </div>

      {/* ── 8. DOWNLOAD NOTES & DIARY ── */}
      <div className="v-card" style={{ padding: sectionPad, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
          DOWNLOAD NOTES &amp; DIARY (PDF &amp; PRINT)
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Download or print your complete Notes and Diary in chronological order by day. Notes and Diary each have their own separate document and space, with all Diary photos included.
        </p>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isPhone ? '1fr' : 'repeat(2, minmax(0, 1fr))',
            gap: 'var(--space-4)',
          }}
        >
          {/* Notes Export Section */}
          <div
            style={{
              padding: 'var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                  <StickyNote size={16} color="var(--accent)" aria-hidden="true" />
                  <span>Notes Section</span>
                </div>
                <span className="v-status-badge">
                  {archiveCounts.notesDays} day{archiveCounts.notesDays === 1 ? '' : 's'}
                </span>
              </div>
              <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                Chronological Quick Notes and Daily Reflections, separate from Diary entries.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => { void runPdfOrPrintExport('notes-pdf'); }}
                disabled={activeExport !== null}
                className="v-pill-btn v-pill-btn-primary"
                style={{ flex: '1 1 auto' }}
              >
                {activeExport === 'notes-pdf' ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                <span>Download Notes PDF</span>
              </button>
              <button
                type="button"
                onClick={() => { void runPdfOrPrintExport('notes-print'); }}
                disabled={activeExport !== null}
                className="v-pill-btn"
              >
                {activeExport === 'notes-print' ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <Printer size={15} aria-hidden="true" />}
                <span>Print</span>
              </button>
            </div>
          </div>

          {/* Diary Export Section */}
          <div
            style={{
              padding: 'var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                  <NotebookPen size={16} color="var(--accent)" aria-hidden="true" />
                  <span>Diary Section</span>
                </div>
                <span className="v-status-badge">
                  {archiveCounts.diaryDays} day{archiveCounts.diaryDays === 1 ? '' : 's'} · {archiveCounts.diaryPhotos} photo{archiveCounts.diaryPhotos === 1 ? '' : 's'}
                </span>
              </div>
              <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                Chronological Diary entries with all attached photos embedded, separate from Notes.
              </p>
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => { void runPdfOrPrintExport('diary-pdf'); }}
                disabled={activeExport !== null}
                className="v-pill-btn v-pill-btn-primary"
                style={{ flex: '1 1 auto' }}
              >
                {activeExport === 'diary-pdf' ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                <span>Download Diary PDF</span>
              </button>
              <button
                type="button"
                onClick={() => { void runPdfOrPrintExport('diary-print'); }}
                disabled={activeExport !== null}
                className="v-pill-btn"
              >
                {activeExport === 'diary-print' ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <Printer size={15} aria-hidden="true" />}
                <span>Print</span>
              </button>
            </div>
          </div>
        </div>

        {activeExport && exportProgress && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--accent-muted)',
              border: '1px solid var(--accent-border)',
              color: 'var(--text-primary)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
            }}
          >
            <LoaderCircle size={15} className="ui-spin" color="var(--accent)" aria-hidden="true" />
            <span>{exportProgress}</span>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            style={{
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--danger-muted)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
            }}
          >
            {exportError}
          </div>
        )}
      </div>

      <BriefSchedulingModal
        isOpen={isBriefModalOpen}
        onClose={() => setIsBriefModalOpen(false)}
        isPhone={isPhone}
      />
    </div>
  );
}

function AIProviderSettingsSection({ showMsg, isPhone }: { showMsg: (msg: string) => void; isPhone?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<any>(null);

  const [activeProvider, setActiveProvider] = useState('auto');
  const [fallbackEnabled, setFallbackEnabled] = useState(true);
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash');
  const [groqModel, setGroqModel] = useState('openai/gpt-oss-20b');

  const loadConfig = async () => {
    try {
      setLoading(true);
      const res = await apiFetch('/api/ai/config');
      if (res.ok) {
        const data = await res.json();
        setConfig(data);
        setActiveProvider(data.activeProviderId || 'auto');
        setFallbackEnabled(Boolean(data.fallbackEnabled));
        const g1 = data.providers?.find((p: any) => p.id === 'gemini-1');
        if (g1) setGeminiModel(g1.model || 'gemini-3.5-flash');
        const grq = data.providers?.find((p: any) => p.id === 'groq-1');
        if (grq) setGroqModel(grq.model || 'openai/gpt-oss-20b');
      }
    } catch {
      // Offline fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const handleSave = async () => {
    try {
      setSaving(true);
      const res = await apiFetch('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activeProviderId: activeProvider,
          fallbackEnabled,
          modelOverrides: {
            'gemini-1': geminiModel,
            'gemini-2': geminiModel,
            'gemini-3': geminiModel,
            'groq-1': groqModel,
            'groq-2': groqModel,
            'groq-3': groqModel,
          },
        }),
      });

      if (res.ok) {
        showMsg('AI provider configuration saved successfully!');
        loadConfig();
      } else {
        showMsg('Failed to save configuration.');
      }
    } catch {
      showMsg('Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="v-card"
      style={{
        padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-4)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
          AI PROVIDERS &amp; MODEL CONFIGURATION
        </div>
        <button
          type="button"
          onClick={loadConfig}
          className="v-circle-btn"
          aria-label="Refresh provider status"
          title="Refresh Provider Status"
        >
          <Sparkles size={16} color="var(--accent)" aria-hidden="true" />
        </button>
      </div>

      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
        Configure Groq Cloud (up to 3 keys) and Google Gemini (up to 3 keys). Keys are stored safely in server environment variables (<code style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>.env.local</code>) and are never exposed to the client.
      </p>

      {loading && !config ? (
        <div style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(2, 1fr)', gap: 'var(--space-3)' }}>
          <div className="ui-skeleton" style={{ height: 72 }} />
          <div className="ui-skeleton" style={{ height: 72 }} />
        </div>
      ) : (
        <div className="ui-stagger-list" style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(2, 1fr)', gap: 'var(--space-3)' }}>
          {config?.providers?.map((p: any) => (
            <div
              key={p.id}
              style={{
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: p.configured ? 'var(--accent-muted)' : 'var(--surface-2)',
                border: `1px solid ${p.configured ? 'var(--accent-border)' : 'transparent'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {p.name}
                </span>
                <span
                  style={{
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    color: p.configured ? 'var(--success)' : 'var(--text-muted)',
                  }}
                >
                  {p.configured ? '● Configured' : '○ Missing Key'}
                </span>
              </div>

              {p.id === 'groq-1' && (
                <div>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'block', marginBottom: 'var(--space-1)' }}>Model:</label>
                  <select value={groqModel} onChange={e => setGroqModel(e.target.value)} className="v-input">
                    <option value="openai/gpt-oss-20b">openai/gpt-oss-20b (Active &amp; Free - Ultra Fast)</option>
                    <option value="openai/gpt-oss-120b">openai/gpt-oss-120b (Frontier 120B Reasoning)</option>
                    <option value="qwen/qwen3.8-27b">qwen/qwen3.8-27b</option>
                    <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile</option>
                    <option value="llama-3.1-8b-instant">llama-3.1-8b-instant</option>
                    <option value="mixtral-8x7b-32768">mixtral-8x7b-32768</option>
                  </select>
                </div>
              )}

              {p.id === 'gemini-1' && (
                <div>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'block', marginBottom: 'var(--space-1)' }}>Model:</label>
                  <select value={geminiModel} onChange={e => setGeminiModel(e.target.value)} className="v-input">
                    <option value="gemini-3.5-flash">gemini-3.5-flash (Fast &amp; Stable)</option>
                    <option value="gemini-3.8-flash">gemini-3.8-flash (Frontier Reasoning)</option>
                    <option value="gemini-flash-latest">gemini-flash-latest (Auto-Updating)</option>
                    <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Ultra-Lightweight)</option>
                    <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                    <option value="gemini-1.5-flash">gemini-1.5-flash (Legacy)</option>
                  </select>
                </div>
              )}

              {p.isRateLimited && (
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--warning)' }}>
                  ⏳ Rate limit cooldown active
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div>
          <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 'var(--space-2)' }}>
            Primary Active Provider
          </label>
          <select value={activeProvider} onChange={e => setActiveProvider(e.target.value)} className="v-input">
            <option value="auto">Auto (Smart Fallback across Groq &amp; Gemini keys)</option>
            <option value="groq-1">Groq Cloud (Key 1 - Ultra Fast)</option>
            <option value="groq-2">Groq Cloud (Key 2)</option>
            <option value="groq-3">Groq Cloud (Key 3)</option>
            <option value="gemini-1">Google Gemini (Key 1)</option>
            <option value="gemini-2">Google Gemini (Key 2)</option>
            <option value="gemini-3">Google Gemini (Key 3)</option>
          </select>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 'var(--tap-min)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={fallbackEnabled}
            onChange={e => setFallbackEnabled(e.target.checked)}
            style={{ width: 'var(--tap-min)', height: 'var(--tap-min)', accentColor: 'var(--accent)', flexShrink: 0 }}
          />
          <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>
            Automatic fallback to another provider if primary is rate-limited or fails
          </span>
        </label>
      </div>

      {config?.totalTokensUsed && (
        <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          <span>Session Tokens: <strong style={{ color: 'var(--text-primary)' }}>{config.totalTokensUsed.total || 0}</strong></span>
          <span>(Prompt: {config.totalTokensUsed.prompt || 0} / Completion: {config.totalTokensUsed.completion || 0})</span>
        </div>
      )}

      <div>
        <button type="button" onClick={handleSave} disabled={saving} className="v-pill-btn v-pill-btn-primary">
          {saving ? 'Saving…' : 'Save AI Settings'}
        </button>
      </div>
    </div>
  );
}