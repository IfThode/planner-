'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  FastForward,
  Loader2,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/apiClient';
import { notifyFeedback } from '@/lib/utils/actionFeedback';
import type { BookAssignmentRecord, BookRecord } from '@/lib/books/types';
import {
  calculateDeliveryCountdown,
  describeScheduleRemaining,
  resolveBookScheduleSummary,
  type BookScheduleStatusInfo,
  type DeliveryCountdown,
} from '@/lib/date/bookDeliverySchedule';

interface LiveBookDeliveryCountdownProps {
  books: BookRecord[];
  assignmentsByBook: Record<string, BookAssignmentRecord[]>;
  onAssignmentsUpdated: (bookId: string, assignments: BookAssignmentRecord[]) => void;
  onBookUpdated: (book: BookRecord) => void;
  onSendNow?: (assignment: BookAssignmentRecord, book: BookRecord) => Promise<void>;
  onOpenBookAnalytics?: (book: BookRecord) => void;
}

interface SingleBookDeliveryCardProps {
  book: BookRecord;
  assignments: BookAssignmentRecord[];
  nowMs: number;
  soundEnabled: boolean;
  onAssignmentsUpdated: (bookId: string, assignments: BookAssignmentRecord[]) => void;
  onBookUpdated: (book: BookRecord) => void;
  onSendNow?: (assignment: BookAssignmentRecord, book: BookRecord) => Promise<void>;
  onOpenBookAnalytics?: (book: BookRecord) => void;
  showFeedback: (noticeMsg: string, errorMsg?: string) => void;
}

function SingleBookDeliveryCard({
  book,
  assignments,
  nowMs,
  soundEnabled,
  onAssignmentsUpdated,
  onBookUpdated,
  onSendNow,
  onOpenBookAnalytics,
  showFeedback,
}: SingleBookDeliveryCardProps) {
  const [isEditingSchedule, setIsEditingSchedule] = useState(false);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [skippingDelivery, setSkippingDelivery] = useState(false);
  const [cancellingDelivery, setCancellingDelivery] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);

  const alarmedRef = useRef(false);

  const scheduleInfo = useMemo<BookScheduleStatusInfo>(() => {
    return resolveBookScheduleSummary(book, assignments, nowMs);
  }, [book, assignments, nowMs]);

  const nextDelivery = scheduleInfo.nextDelivery;

  const countdown = useMemo<DeliveryCountdown | null>(() => {
    if (!nextDelivery) return null;
    return calculateDeliveryCountdown(nextDelivery.scheduledAt, nowMs);
  }, [nextDelivery, nowMs]);

  const playSoftChime = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {}
  }, [soundEnabled]);

  useEffect(() => {
    if (countdown?.isZero && !alarmedRef.current) {
      alarmedRef.current = true;
      playSoftChime();
    } else if (countdown && !countdown.isZero) {
      alarmedRef.current = false;
    }
  }, [countdown?.isZero, playSoftChime]);

  useEffect(() => {
    if (nextDelivery && !isEditingSchedule) {
      setEditDate(nextDelivery.scheduledDate);
      setEditTime(nextDelivery.postingTime);
    }
  }, [nextDelivery, isEditingSchedule]);

  const liveEditPreview = useMemo(() => {
    if (!isEditingSchedule || !editTime) return null;
    return describeScheduleRemaining(
      editTime,
      editDate || undefined,
      nextDelivery?.timezone || book.timezone,
      nowMs
    );
  }, [isEditingSchedule, editTime, editDate, nextDelivery?.timezone, book.timezone, nowMs]);

  const handleSendNow = async () => {
    if (!nextDelivery || sendingNow) return;
    setSendingNow(true);
    try {
      if (onSendNow && nextDelivery.assignment) {
        await onSendNow(nextDelivery.assignment, book);
      } else if (nextDelivery.assignmentId) {
        const response = await apiFetch(
          `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(nextDelivery.assignmentId)}/publish`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sendNow: true, override: true }),
          }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to dispatch section now.');

        if (data.book) onBookUpdated(data.book);
        if (data.assignment) {
          onAssignmentsUpdated(
            book.id,
            assignments.map(a => (a.id === data.assignment.id ? data.assignment : a))
          );
        }
      }
      showFeedback(`🚀 Successfully delivered "${book.title}" to Telegram!`);
    } catch (err: any) {
      showFeedback('', err.message || 'Immediate delivery failed.');
    } finally {
      setSendingNow(false);
    }
  };

  const handleSaveReschedule = async () => {
    if (!nextDelivery?.assignmentId || savingSchedule) return;
    setSavingSchedule(true);
    try {
      const response = await apiFetch(
        `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(nextDelivery.assignmentId)}/schedule`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'reschedule',
            date: editDate,
            time: editTime,
          }),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to reschedule delivery.');

      if (data.assignment) {
        onAssignmentsUpdated(
          book.id,
          assignments.map(a => (a.id === data.assignment.id ? data.assignment : a))
        );
      }
      setIsEditingSchedule(false);
      showFeedback(`Updated delivery time for "${book.title}" to ${editDate} at ${editTime}!`);
    } catch (err: any) {
      showFeedback('', err.message || 'Could not reschedule delivery.');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSkipNext = async () => {
    if (!nextDelivery?.assignmentId || skippingDelivery) return;
    setSkippingDelivery(true);
    try {
      const response = await apiFetch(
        `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(nextDelivery.assignmentId)}/schedule`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'skip' }),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to skip next delivery.');

      if (data.assignment) {
        onAssignmentsUpdated(
          book.id,
          assignments.map(a => (a.id === data.assignment.id ? data.assignment : a))
        );
      }
      showFeedback(`Skipped delivery for today for "${book.title}". Advanced section to ${data.assignment?.scheduledDate}.`);
    } catch (err: any) {
      showFeedback('', err.message || 'Could not skip delivery.');
    } finally {
      setSkippingDelivery(false);
    }
  };

  const handleCancelDelivery = async () => {
    if (!nextDelivery?.assignmentId || cancellingDelivery) return;
    if (!window.confirm(`Cancel scheduled Telegram delivery for "${book.title}"? The section will return to draft.`)) return;
    setCancellingDelivery(true);
    try {
      const response = await apiFetch(
        `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(nextDelivery.assignmentId)}/schedule`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'cancel' }),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to cancel scheduled delivery.');

      if (data.assignment) {
        onAssignmentsUpdated(
          book.id,
          assignments.map(a => (a.id === data.assignment.id ? data.assignment : a))
        );
      }
      showFeedback(`Cancelled scheduled delivery for "${book.title}".`);
    } catch (err: any) {
      showFeedback('', err.message || 'Could not cancel delivery.');
    } finally {
      setCancellingDelivery(false);
    }
  };

  if (!nextDelivery || !countdown) {
    const isCompleted = scheduleInfo.status === 'completed';
    return (
      <div
        className="v-card"
        style={{
          padding: 'var(--space-4)',
          display: 'grid',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: isCompleted ? 'var(--success-muted)' : 'var(--surface-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isCompleted ? 'var(--success)' : 'var(--accent)',
                flexShrink: 0,
              }}
            >
              {isCompleted ? <CheckCircle2 size={18} aria-hidden="true" /> : <BookOpen size={18} aria-hidden="true" />}
            </div>
            <div>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                {book.title}
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: 400, color: 'var(--text-muted)', marginLeft: 'var(--space-2)' }}>
                  by {book.author || 'Unknown'}
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: isCompleted ? 'var(--success)' : 'var(--text-muted)', marginTop: 2 }}>
                {scheduleInfo.statusText}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span
              className="v-status-badge"
              style={
                isCompleted
                  ? { background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }
                  : undefined
              }
            >
              {isCompleted ? 'Completed' : 'No Schedule'}
            </span>

            {onOpenBookAnalytics && (
              <button type="button" className="v-pill-btn" onClick={() => onOpenBookAnalytics(book)}>
                Open in BA →
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isUrgent = !countdown.isZero && countdown.days === 0 && countdown.hours === 0 && countdown.minutes < 15;
  const isSubMinute = !countdown.isZero && countdown.days === 0 && countdown.hours === 0 && countdown.minutes === 0;

  const statusConfig = {
    scheduled: {
      label: countdown.isZero ? (countdown.isOverdue ? 'Overdue' : 'Due Now') : 'Scheduled',
      bg: 'var(--accent-muted)',
      color: 'var(--accent)',
      border: 'var(--accent-border)',
    },
    ready: {
      label: countdown.isZero ? (countdown.isOverdue ? 'Overdue' : 'Due Now') : 'Ready',
      bg: 'var(--accent-muted)',
      color: 'var(--accent)',
      border: 'var(--accent-border)',
    },
    generating: {
      label: 'Generating Notes…',
      bg: 'var(--accent-muted)',
      color: 'var(--accent)',
      border: 'var(--accent-border)',
    },
    sending: {
      label: 'Sending Now…',
      bg: 'var(--accent-muted)',
      color: 'var(--accent)',
      border: 'var(--accent)',
    },
    sent: {
      label: 'Sent to Telegram',
      bg: 'var(--success-muted)',
      color: 'var(--success)',
      border: 'var(--success-border)',
    },
    failed: {
      label: nextDelivery.deliveryUncertain
        ? 'Needs Verification'
        : nextDelivery.nextRetryAt
          ? `Retry ${Math.min(5, (nextDelivery.retryCount || 1))}/5 Pending`
          : 'Delivery Failed',
      bg: 'var(--danger-muted)',
      color: 'var(--danger)',
      border: 'var(--danger-border)',
    },
    cancelled: {
      label: 'Cancelled',
      bg: 'var(--surface-2)',
      color: 'var(--text-muted)',
      border: 'var(--border)',
    },
    overdue: {
      label: 'Overdue · Awaiting Dispatch',
      bg: 'var(--warning-muted)',
      color: 'var(--warning)',
      border: 'var(--warning-border)',
    },
    draft: {
      label: 'Draft · Not Queued',
      bg: 'var(--surface-2)',
      color: 'var(--text-muted)',
      border: 'var(--border)',
    },
  }[nextDelivery.status];

  return (
    <article
      className="v-card"
      style={{
        padding: 'var(--space-4)',
        border: `1px solid ${isSubMinute ? 'var(--accent)' : isUrgent ? 'var(--accent-border)' : 'transparent'}`,
        display: 'grid',
        gap: 'var(--space-4)',
        position: 'relative',
        overflow: 'hidden',
      }}
      aria-label={`Scheduled delivery countdown for ${book.title}`}
    >
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 'var(--radius-md)',
              background: 'var(--accent-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent)',
              flexShrink: 0,
            }}
          >
            <AlarmClock size={18} className={isSubMinute ? 'ui-spin' : undefined} aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 'var(--leading-tight)' }}>
              {book.title}
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
              by {book.author || 'Unknown'} · Timezone: {nextDelivery.timezone}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <span
            className="v-status-badge"
            style={{
              background: statusConfig.bg,
              color: statusConfig.color,
              borderColor: statusConfig.border,
              fontWeight: 600,
            }}
          >
            {nextDelivery.status === 'sending' || nextDelivery.status === 'generating' ? (
              <Loader2 size={13} className="ui-spin" aria-hidden="true" />
            ) : nextDelivery.status === 'sent' ? (
              <CheckCircle2 size={13} aria-hidden="true" />
            ) : nextDelivery.status === 'failed' ? (
              <AlertTriangle size={13} aria-hidden="true" />
            ) : (
              <Clock size={13} aria-hidden="true" />
            )}
            <span>{statusConfig.label}</span>
          </span>

          {onOpenBookAnalytics && (
            <button type="button" className="v-pill-btn" onClick={() => onOpenBookAnalytics(book)}>
              Open in BA →
            </button>
          )}
        </div>
      </div>

      {/* Digital Countdown Block */}
      <div
        style={{
          background: 'var(--surface-2)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 'var(--space-4)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {countdown.days > 0 && (
            <>
              <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-1)' }}>
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 'var(--text-2xl)',
                    fontWeight: 700,
                    lineHeight: 1,
                    padding: 'var(--space-2) var(--space-3)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface)',
                    color: 'var(--text-primary)',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  {countdown.digits.days}
                </span>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Days
                </span>
              </div>
              <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 16 }}>:</span>
            </>
          )}

          <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-1)' }}>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-2xl)',
                fontWeight: 700,
                lineHeight: 1,
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface)',
                color: 'var(--text-primary)',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              {countdown.digits.hours}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Hours
            </span>
          </div>

          <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 16 }}>:</span>

          <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-1)' }}>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-2xl)',
                fontWeight: 700,
                lineHeight: 1,
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface)',
                color: 'var(--text-primary)',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              {countdown.digits.minutes}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Minutes
            </span>
          </div>

          <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 16 }}>:</span>

          <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--space-1)' }}>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-2xl)',
                fontWeight: 700,
                lineHeight: 1,
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                background: isSubMinute ? 'var(--accent-muted)' : 'var(--surface)',
                color: isSubMinute ? 'var(--accent)' : 'var(--text-primary)',
                border: isSubMinute ? '1px solid var(--accent-border)' : '1px solid transparent',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              {countdown.digits.seconds}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: isSubMinute ? 'var(--accent)' : 'var(--text-muted)', textTransform: 'uppercase' }}>
              Seconds
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 220 }}>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
            {countdown.humanRemaining}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
            Next delivery:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {nextDelivery.scheduledDate} at {nextDelivery.formattedTime12h}
            </strong>
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
            Habesha Clock: {nextDelivery.ethiopianTimeStr}
          </div>
        </div>
      </div>

      {/* Next Section & Concept */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap', fontSize: 'var(--text-xs)' }}>
        <span style={{ color: 'var(--text-muted)' }}>Next section:</span>
        <strong style={{ color: 'var(--text-primary)' }}>
          {nextDelivery.dayNumber ? `Day ${nextDelivery.dayNumber}` : ''}
          {nextDelivery.sectionNumber ? ` · Part ${nextDelivery.sectionNumber}` : ''}{' '}
          (pp. {nextDelivery.startPdfPage}–{nextDelivery.endPdfPage})
        </strong>
        <span style={{ color: 'var(--text-secondary)' }}>— {nextDelivery.conceptTitle}</span>
      </div>

      {nextDelivery.status === 'failed' && (nextDelivery.lastError || nextDelivery.nextRetryAt) && (
        <div
          role="alert"
          style={{
            fontSize: 'var(--text-xs)',
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--danger-muted)',
            border: '1px solid var(--danger-border)',
            color: 'var(--danger)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
          }}
        >
          <span>{nextDelivery.lastError || 'Telegram delivery failed.'}</span>
          {nextDelivery.nextRetryAt && !nextDelivery.deliveryUncertain && (
            <span style={{ fontWeight: 600 }}>
              Next auto-retry: {new Date(nextDelivery.nextRetryAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {/* Interactive Controls Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          borderTop: '1px solid var(--border)',
          paddingTop: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="v-pill-btn v-pill-btn-accent"
            disabled={sendingNow}
            onClick={() => void handleSendNow()}
          >
            {sendingNow ? (
              <>
                <Loader2 size={15} className="ui-spin" aria-hidden="true" />
                <span>Sending…</span>
              </>
            ) : (
              <>
                <Send size={15} aria-hidden="true" />
                <span>Send Now</span>
              </>
            )}
          </button>

          {nextDelivery.assignmentId && (
            <button type="button" className="v-pill-btn" onClick={() => setIsEditingSchedule(c => !c)}>
              <Edit3 size={15} aria-hidden="true" />
              <span>{isEditingSchedule ? 'Close Editor' : 'Reschedule'}</span>
            </button>
          )}

          {nextDelivery.assignmentId && (
            <button
              type="button"
              className="v-pill-btn"
              disabled={skippingDelivery}
              onClick={() => void handleSkipNext()}
              title="Postpone this section by 1 day"
            >
              {skippingDelivery ? <Loader2 size={15} className="ui-spin" aria-hidden="true" /> : <FastForward size={15} aria-hidden="true" />}
              <span>Skip (+1 Day)</span>
            </button>
          )}

          {nextDelivery.assignmentId && (
            <button
              type="button"
              className="v-pill-btn v-pill-btn-danger"
              disabled={cancellingDelivery}
              onClick={() => void handleCancelDelivery()}
              title="Cancel this scheduled delivery and return section to draft"
            >
              {cancellingDelivery ? <Loader2 size={15} className="ui-spin" aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
              <span>Cancel</span>
            </button>
          )}
        </div>

        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          {nextDelivery.timezone}
        </span>
      </div>

      {/* Inline Reschedule Drawer */}
      {isEditingSchedule && nextDelivery.assignmentId && (
        <div
          style={{
            padding: 'var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--surface-2)',
            display: 'grid',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
            <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>
              Reschedule Delivery for &ldquo;{book.title}&rdquo;
            </strong>
            <button
              type="button"
              className="v-circle-btn"
              onClick={() => setIsEditingSchedule(false)}
              aria-label="Close reschedule editor"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-3)' }}>
            <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'grid', gap: 'var(--space-1)', fontWeight: 500 }}>
              Delivery Date:
              <input type="date" value={editDate} onChange={e => setEditDate(e.target.value)} className="v-input" />
            </label>

            <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'grid', gap: 'var(--space-1)', fontWeight: 500 }}>
              Posting Time ({nextDelivery.timezone}):
              <input type="time" value={editTime} onChange={e => setEditTime(e.target.value)} className="v-input" />
            </label>
          </div>

          {liveEditPreview && (
            <div
              style={{
                fontSize: 'var(--text-xs)',
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--accent-muted)',
                border: '1px solid var(--accent-border)',
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
              }}
            >
              <Clock size={14} color="var(--accent)" aria-hidden="true" />
              <span>
                <strong>Remaining duration: </strong>
                {liveEditPreview.remainingText}
              </span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <button type="button" className="v-pill-btn" onClick={() => setIsEditingSchedule(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="v-pill-btn v-pill-btn-accent"
              disabled={savingSchedule || !editDate || !editTime}
              onClick={() => void handleSaveReschedule()}
            >
              {savingSchedule ? 'Saving…' : 'Save New Schedule'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export function LiveBookDeliveryCountdown({
  books,
  assignmentsByBook,
  onAssignmentsUpdated,
  onBookUpdated,
  onSendNow,
  onOpenBookAnalytics,
}: LiveBookDeliveryCountdownProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [actionNotice, setActionNotice] = useState<string>('');
  const [actionError, setActionError] = useState<string>('');

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const interval = setInterval(tick, 1000);

    const onResume = () => setNowMs(Date.now());
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, []);

  const showFeedback = useCallback((noticeMsg: string, errorMsg?: string) => {
    if (noticeMsg) {
      setActionNotice(noticeMsg);
      notifyFeedback('success', noticeMsg);
      setTimeout(() => setActionNotice(''), 6000);
    }
    if (errorMsg) {
      setActionError(errorMsg);
      notifyFeedback('error', errorMsg);
      setTimeout(() => setActionError(''), 7000);
    }
  }, []);

  if (books.length === 0) {
    return (
      <div
        className="v-card"
        style={{
          padding: 'var(--space-4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 'var(--radius-md)',
              background: 'var(--accent-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent)',
              flexShrink: 0,
            }}
          >
            <AlarmClock size={20} aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '0.05em' }}>
              SCHEDULED BOOK DELIVERIES
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
              No books saved yet. Upload a PDF below to schedule automated Telegram lessons.
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <AlarmClock size={18} color="var(--accent)" aria-hidden="true" />
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--text-primary)' }}>
            SCHEDULED BOOK DELIVERIES ({books.length} {books.length === 1 ? 'Book' : 'Books'})
          </span>
        </div>

        <button
          type="button"
          className="v-circle-btn"
          onClick={() => setSoundEnabled(s => !s)}
          title={soundEnabled ? 'Alarm chime enabled (click to mute)' : 'Alarm chime muted (click to enable)'}
          aria-label={soundEnabled ? 'Mute alarm chime' : 'Enable alarm chime'}
        >
          {soundEnabled ? <Volume2 size={16} color="var(--accent)" aria-hidden="true" /> : <VolumeX size={16} color="var(--text-muted)" aria-hidden="true" />}
        </button>
      </div>

      {actionNotice && (
        <div
          role="status"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--success-muted)',
            border: '1px solid var(--success-border)',
            color: 'var(--success)',
            fontSize: 'var(--text-xs)',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
          }}
        >
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice('')} className="v-circle-btn" aria-label="Dismiss notice">
            <X size={16} aria-hidden="true" />
          </button>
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
            fontSize: 'var(--text-xs)',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
          }}
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="v-circle-btn" aria-label="Dismiss error">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="ui-stagger-list" style={{ display: 'grid', gap: 'var(--space-3)' }}>
        {books.map(book => (
          <SingleBookDeliveryCard
            key={book.id}
            book={book}
            assignments={assignmentsByBook[book.id] || []}
            nowMs={nowMs}
            soundEnabled={soundEnabled}
            onAssignmentsUpdated={onAssignmentsUpdated}
            onBookUpdated={onBookUpdated}
            onSendNow={onSendNow}
            onOpenBookAnalytics={onOpenBookAnalytics}
            showFeedback={showFeedback}
          />
        ))}
      </div>
    </section>
  );
}