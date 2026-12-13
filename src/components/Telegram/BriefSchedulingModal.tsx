'use client';

import React, { useState, useEffect } from 'react';
import {
  X, Clock, Send, CheckCircle2, AlertTriangle, RefreshCw,
  ChevronDown, ChevronUp, Edit3, SkipForward, FileText, Shield
} from 'lucide-react';
import { apiFetch } from '@/lib/api/apiClient';
import { SafeRichText } from '@/components/Common/SafeRichText';
import type { BriefStatusInfo, BriefType } from '@/lib/server/scheduler/briefs';

interface BriefSchedulingModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPhone?: boolean;
}

export function BriefSchedulingModal({
  isOpen,
  onClose,
  isPhone = false,
}: BriefSchedulingModalProps) {
  const [loading, setLoading] = useState(true);
  const [statusInfo, setStatusInfo] = useState<BriefStatusInfo | null>(null);
  const [channelInfo, setChannelInfo] = useState<any>(null);
  const [previews, setPreviews] = useState<{ morning: string; evening: string }>({ morning: '', evening: '' });

  const [sendingType, setSendingType] = useState<BriefType | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');

  const [editingType, setEditingType] = useState<BriefType | null>(null);
  const [editTime, setEditTime] = useState<string>('');
  const [editNote, setEditNote] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [showPreview, setShowPreview] = useState<'morning' | 'evening' | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      setActionError('');
      const briefRes = await apiFetch('/api/telegram/briefs');
      const data = await briefRes.json();
      if (!briefRes.ok) throw new Error(data.error || 'Failed to load brief schedule status.');
      setStatusInfo(data.status);
      setChannelInfo(data.channel);
      if (data.previews) setPreviews(data.previews);
    } catch (err: any) {
      setActionError(err.message || 'Could not fetch brief schedule.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  const handleSendNow = async (briefType: BriefType) => {
    setSendingType(briefType);
    setActionSuccess('');
    setActionError('');
    try {
      const res = await apiFetch('/api/telegram/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_now', briefType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send brief now.');
      setActionSuccess(`🚀 ${briefType === 'morning' ? 'Morning Brief' : 'Evening Review'} delivered to Telegram channel ${data.channel}!`);
      await loadData();
    } catch (err: any) {
      setActionError(err.message || 'Send Now failed.');
    } finally {
      setSendingType(null);
    }
  };

  const handleToggleEnable = async (enabled: boolean) => {
    try {
      const res = await apiFetch('/api/telegram/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_config', enabled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update enable status.');
      setStatusInfo(data.status);
      setActionSuccess(`Automatic scheduling is now ${enabled ? 'Enabled' : 'Disabled'}.`);
    } catch (err: any) {
      setActionError(err.message || 'Failed to update schedule.');
    }
  };

  const handleSkipNext = async (briefType: BriefType) => {
    try {
      const res = await apiFetch('/api/telegram/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'override', briefType, skipNext: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to skip brief.');
      setStatusInfo(data.status);
      setActionSuccess(`Upcoming ${briefType} brief has been skipped for today.`);
    } catch (err: any) {
      setActionError(err.message || 'Failed to skip.');
    }
  };

  const handleUnskip = async (briefType: BriefType) => {
    try {
      const res = await apiFetch('/api/telegram/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'override', briefType, unskip: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to restore brief.');
      setStatusInfo(data.status);
      setActionSuccess(`Restored upcoming ${briefType} brief delivery.`);
    } catch (err: any) {
      setActionError(err.message || 'Failed to restore.');
    }
  };

  const handleSaveOverride = async (briefType: BriefType) => {
    setSavingEdit(true);
    try {
      const body: any = { action: 'override', briefType };
      if (editTime) body.overrideTime = editTime;
      if (editNote) body.temporaryContent = editNote;

      const res = await apiFetch('/api/telegram/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save override.');
      setStatusInfo(data.status);
      setEditingType(null);
      setEditTime('');
      setEditNote('');
      setActionSuccess(`Saved override for upcoming ${briefType} brief.`);
    } catch (err: any) {
      setActionError(err.message || 'Failed to save override.');
    } finally {
      setSavingEdit(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="v-modal-backdrop"
      style={{ zIndex: 100 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="v-modal-dialog"
        style={{
          width: '100%',
          maxWidth: 680,
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            padding: 'var(--space-4) var(--space-6)',
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-muted)',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              <Clock size={20} aria-hidden="true" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700, lineHeight: 'var(--leading-tight)' }}>
                Automatic Brief Scheduling
              </h2>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                Morning &amp; Evening Telegram Briefings · East Africa Time (EAT) &amp; Habesha Clock
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="v-circle-btn"
            aria-label="Close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {actionSuccess && (
            <div
              role="status"
              style={{
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--success-muted)',
                border: '1px solid var(--success-border)',
                color: 'var(--success)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
              }}
            >
              <CheckCircle2 size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              style={{
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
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
              <span>{actionError}</span>
            </div>
          )}

          {loading && !statusInfo && (
            <div role="status" aria-label="Loading schedule" style={{ display: 'grid', gap: 'var(--space-3)' }}>
              <div className="ui-skeleton" style={{ height: 72 }} />
              <div className="ui-skeleton" style={{ height: 140 }} />
              <div className="ui-skeleton" style={{ height: 140 }} />
            </div>
          )}

          {/* Clock & Calendar Status Pill */}
          {statusInfo && (
            <div
              style={{
                padding: 'var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-2)',
                display: 'grid',
                gridTemplateColumns: isPhone ? '1fr' : '1fr 1fr',
                gap: 'var(--space-3)',
                fontSize: 'var(--text-xs)',
              }}
            >
              <div>
                <div style={{ color: 'var(--text-muted)', fontWeight: 600 }}>🌍 INTERNATIONAL TIME</div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', marginTop: 2 }}>
                  {statusInfo.currentLocalTime} · {statusInfo.currentLocalDate}
                </div>
                <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                  Timezone: <strong>{statusInfo.currentTimezone}</strong> (UTC+3)
                </div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)', fontWeight: 600 }}>🇪🇹 TRADITIONAL ETHIOPIAN CLOCK</div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--accent)', marginTop: 2 }}>
                  {statusInfo.currentHabeshaTime}
                </div>
                <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                  Ge&apos;ez Calendar: <strong>{statusInfo.currentHabeshaDate}</strong>
                </div>
              </div>
            </div>
          )}

          {/* Master Enable / Telegram Channel Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 'var(--space-3)',
              padding: 'var(--space-3) var(--space-4)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--surface-2)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 'var(--radius-pill)',
                  background: channelInfo?.canPost ? 'var(--success)' : 'var(--text-muted)',
                  flexShrink: 0,
                }}
              />
              <span style={{ fontSize: 'var(--text-xs)' }}>
                Channel: <strong>{channelInfo?.channel?.title || '@SamSpac'}</strong> · Bot: <strong>@{channelInfo?.bot?.username || 'SamISpace_bot'}</strong>
              </span>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minHeight: 'var(--tap-min)', fontSize: 'var(--text-xs)', fontWeight: 600, cursor: 'pointer' }}>
              <span>Auto Delivery</span>
              <input
                type="checkbox"
                checked={statusInfo?.config.enabled ?? true}
                onChange={e => handleToggleEnable(e.target.checked)}
                style={{ width: 'var(--tap-min)', height: 'var(--tap-min)', accentColor: 'var(--accent)', cursor: 'pointer' }}
              />
            </label>
          </div>

          {/* Morning Brief Card */}
          <div
            className="v-card"
            style={{
              padding: 'var(--space-4)',
              background: 'var(--surface-2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span style={{ fontSize: 'var(--text-lg)' }} aria-hidden="true">🌅</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>Morning Brief</div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Daily deep work priorities, scheduled focus slots, reading goals &amp; focus budget
                  </div>
                </div>
              </div>
              <span
                className="v-status-badge"
                style={
                  statusInfo?.morning.isDeliveredToday
                    ? { background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                    : undefined
                }
              >
                {statusInfo?.morning.isDeliveredToday
                  ? 'Delivered Today'
                  : statusInfo?.morning.isSkippedToday
                  ? 'Skipped for Today'
                  : 'Scheduled'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(3, 1fr)', gap: 'var(--space-2)', fontSize: 'var(--text-xs)' }}>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Default Time:</span>
                <div style={{ fontWeight: 600 }}>{statusInfo?.morning.configuredTime || '08:00'} EAT</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Habesha Clock:</span>
                <div style={{ fontWeight: 600, color: 'var(--accent)' }}>{statusInfo?.morning.habeshaTime || 'ጠዋት 2:00'}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Next Delivery:</span>
                <div style={{ fontWeight: 600 }}>{statusInfo?.morning.nextScheduledHabesha || 'Tomorrow 08:00'}</div>
              </div>
            </div>

            {/* Morning Actions */}
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', paddingTop: 'var(--space-2)', borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                disabled={sendingType === 'morning'}
                onClick={() => handleSendNow('morning')}
                className="v-pill-btn v-pill-btn-primary"
              >
                <Send size={14} aria-hidden="true" />
                <span>{sendingType === 'morning' ? 'Dispatching…' : 'Send Now'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingType(editingType === 'morning' ? null : 'morning');
                  setEditTime(statusInfo?.morning.effectiveTime || '08:00');
                  setEditNote(statusInfo?.config.temporaryMorningContent || '');
                }}
                className="v-pill-btn"
              >
                <Edit3 size={14} aria-hidden="true" />
                <span>Edit Next / Note</span>
              </button>

              {statusInfo?.morning.isSkippedToday ? (
                <button type="button" onClick={() => handleUnskip('morning')} className="v-pill-btn">
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Unskip Today</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={statusInfo?.morning.isDeliveredToday}
                  onClick={() => handleSkipNext('morning')}
                  className="v-pill-btn"
                >
                  <SkipForward size={14} aria-hidden="true" />
                  <span>Skip Next</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPreview(showPreview === 'morning' ? null : 'morning')}
                className="v-pill-btn"
                style={{ marginLeft: 'auto' }}
              >
                <FileText size={14} aria-hidden="true" />
                <span>Preview</span>
              </button>
            </div>

            {editingType === 'morning' && (
              <div style={{ marginTop: 'var(--space-2)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Temporary Override for Next Morning Brief</div>
                <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Next Time:</label>
                  <input
                    type="time"
                    value={editTime}
                    onChange={e => setEditTime(e.target.value)}
                    className="v-input"
                    style={{ width: 'auto' }}
                  />
                </div>
                <textarea
                  value={editNote}
                  onChange={e => setEditNote(e.target.value)}
                  placeholder="Attach a temporary custom note to tomorrow's brief..."
                  rows={2}
                  className="v-input"
                  style={{ resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setEditingType(null)} className="v-pill-btn">Cancel</button>
                  <button type="button" disabled={savingEdit} onClick={() => handleSaveOverride('morning')} className="v-pill-btn v-pill-btn-primary">
                    {savingEdit ? 'Saving…' : 'Save Override'}
                  </button>
                </div>
              </div>
            )}

            {showPreview === 'morning' && previews.morning && (
              <div style={{ marginTop: 'var(--space-2)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 'var(--text-xs)', lineHeight: 'var(--leading-body)', whiteSpace: 'pre-wrap', maxHeight: 200, overflowY: 'auto' }}>
                <SafeRichText text={previews.morning} />
              </div>
            )}
          </div>

          {/* Evening Review Card */}
          <div
            className="v-card"
            style={{
              padding: 'var(--space-4)',
              background: 'var(--surface-2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span style={{ fontSize: 'var(--text-lg)' }} aria-hidden="true">🌙</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>Evening Review</div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Task completion rates, rollover of incomplete tasks &amp; psychological debrief
                  </div>
                </div>
              </div>
              <span
                className="v-status-badge"
                style={
                  statusInfo?.evening.isDeliveredToday
                    ? { background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                    : undefined
                }
              >
                {statusInfo?.evening.isDeliveredToday
                  ? 'Delivered Today'
                  : statusInfo?.evening.isSkippedToday
                  ? 'Skipped for Today'
                  : 'Scheduled'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(3, 1fr)', gap: 'var(--space-2)', fontSize: 'var(--text-xs)' }}>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Default Time:</span>
                <div style={{ fontWeight: 600 }}>{statusInfo?.evening.configuredTime || '20:00'} EAT (8:00 PM)</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Habesha Clock:</span>
                <div style={{ fontWeight: 600, color: 'var(--accent)' }}>{statusInfo?.evening.habeshaTime || 'ማታ 2:00'}</div>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)' }}>Next Delivery:</span>
                <div style={{ fontWeight: 600 }}>{statusInfo?.evening.nextScheduledHabesha || 'Tonight 20:00'}</div>
              </div>
            </div>

            {/* Evening Actions */}
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', paddingTop: 'var(--space-2)', borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                disabled={sendingType === 'evening'}
                onClick={() => handleSendNow('evening')}
                className="v-pill-btn v-pill-btn-primary"
              >
                <Send size={14} aria-hidden="true" />
                <span>{sendingType === 'evening' ? 'Dispatching…' : 'Send Now'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingType(editingType === 'evening' ? null : 'evening');
                  setEditTime(statusInfo?.evening.effectiveTime || '20:00');
                  setEditNote(statusInfo?.config.temporaryEveningContent || '');
                }}
                className="v-pill-btn"
              >
                <Edit3 size={14} aria-hidden="true" />
                <span>Edit Next / Note</span>
              </button>

              {statusInfo?.evening.isSkippedToday ? (
                <button type="button" onClick={() => handleUnskip('evening')} className="v-pill-btn">
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Unskip Today</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={statusInfo?.evening.isDeliveredToday}
                  onClick={() => handleSkipNext('evening')}
                  className="v-pill-btn"
                >
                  <SkipForward size={14} aria-hidden="true" />
                  <span>Skip Next</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPreview(showPreview === 'evening' ? null : 'evening')}
                className="v-pill-btn"
                style={{ marginLeft: 'auto' }}
              >
                <FileText size={14} aria-hidden="true" />
                <span>Preview</span>
              </button>
            </div>

            {editingType === 'evening' && (
              <div style={{ marginTop: 'var(--space-2)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Temporary Override for Next Evening Review</div>
                <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Next Time:</label>
                  <input
                    type="time"
                    value={editTime}
                    onChange={e => setEditTime(e.target.value)}
                    className="v-input"
                    style={{ width: 'auto' }}
                  />
                </div>
                <textarea
                  value={editNote}
                  onChange={e => setEditNote(e.target.value)}
                  placeholder="Attach a temporary custom note to tonight's review..."
                  rows={2}
                  className="v-input"
                  style={{ resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setEditingType(null)} className="v-pill-btn">Cancel</button>
                  <button type="button" disabled={savingEdit} onClick={() => handleSaveOverride('evening')} className="v-pill-btn v-pill-btn-primary">
                    {savingEdit ? 'Saving…' : 'Save Override'}
                  </button>
                </div>
              </div>
            )}

            {showPreview === 'evening' && previews.evening && (
              <div style={{ marginTop: 'var(--space-2)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 'var(--text-xs)', lineHeight: 'var(--leading-body)', whiteSpace: 'pre-wrap', maxHeight: 200, overflowY: 'auto' }}>
                <SafeRichText text={previews.evening} />
              </div>
            )}
          </div>

          {/* Delivery History Toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowHistory(v => !v)}
              className="v-pill-btn"
              style={{ width: '100%', justifyContent: 'space-between' }}
            >
              <span>Recent Delivery History ({statusInfo?.recentDeliveries.length || 0})</span>
              {showHistory ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            </button>

            {showHistory && (
              <div className="ui-stagger-list" style={{ marginTop: 'var(--space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {statusInfo?.recentDeliveries && statusInfo.recentDeliveries.length > 0 ? (
                  statusInfo.recentDeliveries.map(d => (
                    <div
                      key={d.id}
                      style={{
                        padding: 'var(--space-3)',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--surface-2)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 'var(--space-2)',
                        fontSize: 'var(--text-xs)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                        <span aria-hidden="true">{d.briefType === 'morning' ? '🌅' : '🌙'}</span>
                        <div>
                          <div style={{ fontWeight: 600 }}>
                            {d.briefType === 'morning' ? 'Morning Brief' : 'Evening Review'} · {d.targetDate}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {d.isManualSend ? 'Manual Send Now' : 'Automatic Schedule'}
                            {d.telegramMessageIds.length > 0 && ` · Msg ID: ${d.telegramMessageIds.join(', ')}`}
                          </div>
                        </div>
                      </div>
                      <span
                        className="v-status-badge"
                        style={
                          d.status === 'completed'
                            ? { background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                            : undefined
                        }
                      >
                        {d.status}
                      </span>
                    </div>
                  ))
                ) : (
                  <div style={{ padding: 'var(--space-3)', textAlign: 'center', color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
                    No delivery history recorded yet.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            padding: 'var(--space-4) var(--space-6)',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-2)',
          }}
        >
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Shield size={14} color="var(--accent)" aria-hidden="true" />
            <span>Persistent Node-Cron Scheduler Active (Runs even with browser closed)</span>
          </div>
          <button type="button" onClick={onClose} className="v-pill-btn">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}