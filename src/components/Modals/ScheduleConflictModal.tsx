'use client';

import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Sparkles, X, ArrowRight } from 'lucide-react';
import type { Task } from '@/types';
import {
  detectScheduleConflicts,
  autoResolveScheduleConflicts,
  ScheduleConflictAnalysis,
  AutoResolveResult,
} from '@/lib/plan/scheduleConflict';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';

interface ScheduleConflictModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: Task[];
  freeHours?: number;
  onApplied?: (updatedTasks: Task[]) => void;
}

export function ScheduleConflictModal({
  isOpen,
  onClose,
  tasks,
  freeHours = 8,
  onApplied,
}: ScheduleConflictModalProps) {
  const [isApplying, setIsApplying] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);

  if (!isOpen) return null;

  const analysis: ScheduleConflictAnalysis = detectScheduleConflicts(tasks, freeHours);
  const resolveResult: AutoResolveResult = autoResolveScheduleConflicts(tasks, freeHours);

  const handleApplyResolution = async () => {
    setIsApplying(true);
    try {
      for (const t of resolveResult.updatedTasks) {
        await db.tasks.put({ ...t, synced: 0 });
      }
      syncEngine.notifyLocalMutation();
      setAppliedSuccess(true);
      if (onApplied) onApplied(resolveResult.updatedTasks);
      setTimeout(() => {
        setIsApplying(false);
        setAppliedSuccess(false);
        onClose();
      }, 1200);
    } catch (err) {
      console.error('Failed to apply schedule resolution:', err);
      setIsApplying(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-title"
      className="v-modal-backdrop"
      style={{ zIndex: 95 }}
      onClick={onClose}
    >
      <div
        className="v-modal-dialog"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 580,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            background: 'var(--surface-2)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: 'var(--warning-muted)',
                border: '1px solid var(--warning-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--warning)',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <div>
              <h2
                id="conflict-modal-title"
                style={{ fontSize: 'var(--text-base)', fontWeight: 700, margin: 0, color: 'var(--text-primary)', lineHeight: 'var(--leading-tight)' }}
              >
                Schedule Conflict &amp; Overlap Resolver
              </h2>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
                {analysis.timeCollisions.length} time collision(s) · Focus budget: {freeHours}h
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="v-circle-btn"
            aria-label="Close dialog"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Content Body */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-4)',
          }}
        >
          {/* Status Banners */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {analysis.timeCollisions.length > 0 && (
              <div
                style={{
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--warning-muted)',
                  border: '1px solid var(--warning-border)',
                  fontSize: 'var(--text-sm)',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-2)',
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>Time Collisions Detected</span>
                </div>
                {analysis.timeCollisions.map((c, i) => (
                  <div key={i} style={{ paddingLeft: 'var(--space-6)', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                    • <strong>{c.taskTitleA}</strong> overlaps with <strong>{c.taskTitleB}</strong> by {c.overlapMinutes} mins ({c.timeWindow})
                  </div>
                ))}
              </div>
            )}

            {analysis.isOverBudget && (
              <div
                style={{
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--danger-muted)',
                  border: '1px solid var(--danger-border)',
                  fontSize: 'var(--text-sm)',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                }}
              >
                <Clock size={16} color="var(--danger)" style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>
                  Planned tasks (<strong>{Math.round((analysis.totalPlannedMinutes / 60) * 10) / 10}h</strong>) exceed your daily budget (<strong>{freeHours}h</strong>) by {Math.round(analysis.budgetOverflowMinutes / 6) / 10}h.
                </span>
              </div>
            )}
          </div>

          {/* Proposed Auto-Resolution Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
              <Sparkles size={15} color="var(--accent)" aria-hidden="true" />
              <span>Intelligent Sequential Schedule</span>
            </div>

            <div
              className="ui-stagger-list"
              style={{
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-2)',
                padding: 'var(--space-3)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
                maxHeight: 240,
                overflowY: 'auto',
              }}
            >
              {resolveResult.changes.length === 0 ? (
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)', textAlign: 'center', padding: 'var(--space-4) 0' }}>
                  No schedule shifts needed. All tasks are sequentially aligned.
                </div>
              ) : (
                resolveResult.changes.map(ch => (
                  <div
                    key={ch.taskId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: 'var(--space-2) var(--space-3)',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--surface)',
                      boxShadow: 'var(--shadow-sm)',
                      fontSize: 'var(--text-xs)',
                      gap: 'var(--space-3)',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {ch.title}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>
                      <span style={{ color: 'var(--text-muted)', textDecoration: ch.oldStartTime ? 'line-through' : 'none' }}>
                        {ch.oldStartTime ? `${ch.oldStartTime}–${ch.oldEndTime}` : 'Unscheduled'}
                      </span>
                      <ArrowRight size={12} color="var(--text-muted)" aria-hidden="true" />
                      <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                        {ch.newStartTime}–{ch.newEndTime} ({ch.durationMinutes}m)
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            background: 'var(--surface-2)',
          }}
        >
          <button type="button" onClick={onClose} className="v-pill-btn">
            Cancel
          </button>

          <button
            type="button"
            disabled={isApplying || appliedSuccess}
            onClick={handleApplyResolution}
            className="v-pill-btn v-pill-btn-primary"
          >
            {appliedSuccess ? (
              <>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Schedule Conflicts Cleared!</span>
              </>
            ) : isApplying ? (
              <span>Applying Schedule Updates…</span>
            ) : (
              <>
                <Sparkles size={15} aria-hidden="true" />
                <span>Apply &amp; Auto-Resolve All Conflicts</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}