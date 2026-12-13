'use client';

import React, { useState } from 'react';
import { copyTasksToDate } from '@/lib/plan/autoPlan';
import { Sparkles, X, ArrowRight, Star, CheckSquare } from 'lucide-react';
import type { Task, Section } from '@/types';

interface AutoPlanReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetDate: string;
  previousDate: string;
  candidateTasks: Task[];
  sections: Section[];
  onTasksImported: () => void;
}

export function AutoPlanReviewModal({
  isOpen,
  onClose,
  targetDate,
  previousDate,
  candidateTasks,
  sections,
  onTasksImported,
}: AutoPlanReviewModalProps) {
  const [isImporting, setIsImporting] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => {
    return new Set(candidateTasks.map(t => t.id));
  });

  if (!isOpen) return null;

  const toggleTask = (id: string) => {
    setSelectedTaskIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (isImporting) return;
    const tasksToCopy = candidateTasks.filter(t => selectedTaskIds.has(t.id));
    if (tasksToCopy.length > 0) {
      setIsImporting(true);
      try {
        await copyTasksToDate(tasksToCopy, targetDate);
        onTasksImported();
      } finally {
        setIsImporting(false);
      }
    }
    onClose();
  };

  const getSection = (sectionId: string) => sections.find(s => s.id === sectionId);

  return (
    <div
      className="v-modal-backdrop"
      style={{ zIndex: 60 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="autoplan-title"
    >
      <div
        className="v-modal-dialog"
        style={{
          width: '100%',
          maxWidth: 540,
          display: 'flex',
          flexDirection: 'column',
          padding: 'var(--space-6)',
          position: 'relative',
          gap: 'var(--space-4)',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="g-icon-btn"
          style={{ position: 'absolute', top: 'var(--space-4)', right: 'var(--space-4)' }}
          aria-label="Close dialog"
        >
          <X size={18} aria-hidden="true" />
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', paddingRight: 'var(--space-12)' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 'var(--radius-md)',
              background: 'var(--accent-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Sparkles size={20} color="var(--accent)" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="autoplan-title"
              className="font-bloody"
              style={{ fontSize: 'var(--text-xl)', lineHeight: 'var(--leading-tight)', margin: 0, color: 'var(--text-primary)' }}
            >
              Auto-Plan from Yesterday
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
              <span>{previousDate}</span>
              <ArrowRight size={12} color="var(--accent)" aria-hidden="true" />
              <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{targetDate}</span>
            </div>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
          Select tasks from yesterday to roll over into your plan for <strong>{targetDate}</strong>. You can adjust times, edit strategies, and refine each task.
        </p>

        <div
          className="ui-stagger-list"
          style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', paddingRight: 'var(--space-1)' }}
        >
          {candidateTasks.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 'var(--space-8) var(--space-4)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
              No tasks found from yesterday ({previousDate}).
            </div>
          ) : (
            candidateTasks.map(task => {
              const sec = getSection(task.sectionId);
              const isChecked = selectedTaskIds.has(task.id);
              return (
                <div
                  key={task.id}
                  onClick={() => toggleTask(task.id)}
                  className="g-task-row v-card--interactive"
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    minHeight: 'var(--tap-min)',
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                    cursor: 'pointer',
                    background: isChecked ? 'var(--accent-muted)' : 'var(--surface-2)',
                    border: `1px solid ${isChecked ? 'var(--accent-border)' : 'transparent'}`,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}}
                    aria-label={`Select ${task.title}`}
                    style={{ width: 'var(--tap-min)', height: 'var(--tap-min)', cursor: 'pointer', accentColor: 'var(--accent)', flexShrink: 0 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                      <span aria-hidden="true">{task.icon || sec?.icon || '📌'}</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.title}</span>
                      {task.mustDo && <Star size={12} style={{ fill: 'var(--accent)', color: 'var(--accent)', flexShrink: 0 }} aria-label="Must-do" />}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-1)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{sec?.name || 'Section'}</span>
                      <span>· {task.estimatedMinutes}m est</span>
                      <span>· {task.priority}</span>
                      <span style={{ color: task.isCompleted ? 'var(--success)' : 'var(--warning)' }}>
                        · {task.isCompleted ? 'Completed' : 'Unfinished'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            paddingTop: 'var(--space-4)',
            borderTop: '1px solid var(--border)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (selectedTaskIds.size === candidateTasks.length) {
                setSelectedTaskIds(new Set());
              } else {
                setSelectedTaskIds(new Set(candidateTasks.map(t => t.id)));
              }
            }}
            className="v-pill-btn"
            style={{ background: 'transparent', borderColor: 'transparent', color: 'var(--accent)', paddingInline: 'var(--space-2)' }}
          >
            {selectedTaskIds.size === candidateTasks.length ? 'Deselect All' : 'Select All'}
          </button>

          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button type="button" onClick={onClose} className="g-btn">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={selectedTaskIds.size === 0 || isImporting}
              className="g-btn g-btn-primary"
            >
              <CheckSquare size={15} aria-hidden="true" />
              <span>{isImporting ? 'Importing…' : `Import ${selectedTaskIds.size} Tasks`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}