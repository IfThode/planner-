'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import {
  CalendarRange, AlertCircle, Sparkles, Clock, Save,
  Target, ShieldAlert, History, Check, Trash2
} from 'lucide-react';
import type { WeeklyPlan, Task, TimeLog, MonthlyPlan } from '@/types';
import { countWords, getWeekBounds } from '@/lib/plan/weeklyPlanUtils';
import { apiFetch } from '@/lib/api/apiClient';
import { formatEthiopianDateRange } from '@/lib/date/ethiopianCalendar';

interface WeeklyPlanScreenProps {
  currentDate: string;
  isPhone: boolean;
}

const getCurrentTimestamp = () => Date.now();

export function WeeklyPlanScreen({ currentDate, isPhone }: WeeklyPlanScreenProps) {
  const [selectedDate, setSelectedDate] = useState<string>(currentDate);
  const weekInfo = useMemo(() => getWeekBounds(selectedDate), [selectedDate]);

  const [prompt, setPrompt] = useState('');
  const [goals, setGoals] = useState('');
  const [aastuCommitments, setAastuCommitments] = useState('');
  const [deepWorkTargets, setDeepWorkTargets] = useState('');
  const [constraints, setConstraints] = useState('');
  const [outcomes, setOutcomes] = useState('');
  const [aiReport, setAiReport] = useState<string | null>(null);

  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [validationError, setValidationError] = useState('');

  const [allWeeklyPlans, setAllWeeklyPlans] = useState<WeeklyPlan[]>([]);
  const [deletingWeekId, setDeletingWeekId] = useState<string | null>(null);
  const [weekTasks, setWeekTasks] = useState<Task[]>([]);
  const [weekTimeLogs, setTimeLogs] = useState<TimeLog[]>([]);
  const [monthlyPlan, setMonthlyPlan] = useState<MonthlyPlan | null>(null);

  const [isLoading, setIsLoading] = React.useState(true);

  const wordCount = useMemo(() => countWords(prompt), [prompt]);
  const wordsNeeded = Math.max(0, 100 - wordCount);
  const isWordCountValid = wordCount >= 100;

  const loadWeekData = async () => {
    setIsLoading(true);
    const existing = await db.weeklyPlans.get(weekInfo.weekId);
    if (existing && !existing.deleted) {
      setPrompt(existing.prompt || '');
      setGoals(existing.goals || '');
      setAastuCommitments(existing.aastuCommitments || '');
      setDeepWorkTargets(existing.deepWorkTargets || '');
      setConstraints(existing.constraints || '');
      setOutcomes(existing.outcomes || '');
      setAiReport(existing.aiWeeklyReport || null);
    } else {
      setPrompt('');
      setGoals('');
      setAastuCommitments('');
      setDeepWorkTargets('');
      setConstraints('');
      setOutcomes('');
      setAiReport(null);
    }

    const all = await db.weeklyPlans.filter(w => !w.deleted).toArray();
    all.sort((a, b) => b.startDate.localeCompare(a.startDate));
    setAllWeeklyPlans(all);

    const tasks = await db.tasks
      .filter(t => t.date >= weekInfo.startDate && t.date <= weekInfo.endDate && !t.deleted)
      .toArray();
    setWeekTasks(tasks);

    const logs = await db.timeLogs
      .filter(l => l.date >= weekInfo.startDate && l.date <= weekInfo.endDate && !l.deleted)
      .toArray();
    setTimeLogs(logs);

    const mPlan = await db.monthlyPlans.get(weekInfo.monthId);
    setMonthlyPlan(mPlan || null);
    setIsLoading(false);
  };

  useEffect(() => {
    loadWeekData();
  }, [weekInfo.weekId]);

  const shiftWeek = (deltaWeeks: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    date.setUTCDate(date.getUTCDate() + deltaWeeks * 7);
    setSelectedDate(date.toISOString().split('T')[0]);
  };

  const handleSaveWeeklyPlan = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isWordCountValid) {
      setValidationError(`The weekly planning prompt must contain at least 100 words (${wordsNeeded} more required). Please provide a thorough breakdown of your goals, AASTU academic deadlines, and deep-work targets.`);
      return;
    }

    setValidationError('');
    setSubmitting(true);
    const now = Date.now();

    const plan: WeeklyPlan = {
      id: weekInfo.weekId,
      startDate: weekInfo.startDate,
      endDate: weekInfo.endDate,
      monthId: weekInfo.monthId,
      prompt: prompt.trim(),
      wordCount,
      goals: goals.trim(),
      aastuCommitments: aastuCommitments.trim(),
      deepWorkTargets: deepWorkTargets.trim(),
      constraints: constraints.trim(),
      outcomes: outcomes.trim(),
      aiWeeklyReport: aiReport,
      status: 'active',
      completionPercentage: weekTasks.length > 0
        ? Math.round((weekTasks.filter(t => t.isCompleted).length / weekTasks.length) * 100)
        : 0,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      synced: 0,
    };

    await db.weeklyPlans.put(plan);
    syncEngine.notifyLocalMutation();

    setSubmitting(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    loadWeekData();
  };

  const handleGenerateReport = async () => {
    setGeneratingReport(true);
    try {
      const activePlan = await db.weeklyPlans.get(weekInfo.weekId);
      if (!activePlan) {
        setValidationError('Please save your weekly plan before generating a progress report.');
        setGeneratingReport(false);
        return;
      }

      const res = await apiFetch('/api/ai/weekly-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weeklyPlan: activePlan,
          tasks: weekTasks,
          timeLogs: weekTimeLogs,
        }),
      });

      if (!res.ok) {
        throw new Error('Failed to generate report');
      }

      const data = await res.json();
      setAiReport(data.report);

      await db.weeklyPlans.update(weekInfo.weekId, {
        aiWeeklyReport: data.report,
        updatedAt: Date.now(),
        synced: 0,
      });
      syncEngine.notifyLocalMutation();
    } catch (err: any) {
      setValidationError('Could not generate weekly report: ' + (err.message || 'Unknown error'));
      throw err;
    } finally {
      setGeneratingReport(false);
    }
  };

  const handleDeleteWeeklyPlan = async (plan: WeeklyPlan) => {
    const range = formatEthiopianDateRange(plan.startDate, plan.endDate);
    if (!window.confirm(`Delete the weekly prompt for ${range}? This cannot be undone.`)) return;

    const deletedAt = getCurrentTimestamp();
    setDeletingWeekId(plan.id);
    try {
      const storedPlan = await db.weeklyPlans.get(plan.id);
      if (!storedPlan) return;

      await db.weeklyPlans.put({
        ...storedPlan,
        deleted: true,
        updatedAt: deletedAt,
        synced: 0,
      });
      syncEngine.notifyLocalMutation();
      await syncEngine.triggerSync();
      await loadWeekData();
    } catch (error) {
      setValidationError(error instanceof Error ? `Could not delete weekly prompt: ${error.message}` : 'Could not delete weekly prompt.');
    } finally {
      setDeletingWeekId(null);
    }
  };

  const completedTasksCount = weekTasks.filter(t => t.isCompleted).length;
  const completionPct = weekTasks.length > 0 ? Math.round((completedTasksCount / weekTasks.length) * 100) : 0;
  const totalMinutesLogged = weekTimeLogs.reduce((acc, l) => acc + (l.minutes || 0), 0);
  const totalHoursLogged = Math.round((totalMinutesLogged / 60) * 10) / 10;

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading weekly plan" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>
          <div className="ui-skeleton" style={{ width: 44, height: 44, borderRadius: 'var(--radius-pill)' }} />
          <div className="ui-skeleton" style={{ flex: 1, height: 44 }} />
          <div className="ui-skeleton" style={{ width: 44, height: 44, borderRadius: 'var(--radius-pill)' }} />
        </div>
        <div className="ui-skeleton" style={{ height: 84 }} />
        <div className="ui-skeleton" style={{ height: 140 }} />
        <div className="ui-skeleton" style={{ height: 84 }} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', paddingBottom: 'var(--safe-bottom)' }}>
      {/* ── 1. Week Navigator Bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <button type="button" onClick={() => shiftWeek(-1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Previous week">
          ‹
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700, letterSpacing: '0.04em', lineHeight: 'var(--leading-tight)' }}>
            WEEKLY PLAN
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--accent)', fontWeight: 600, marginTop: 2 }}>
            {formatEthiopianDateRange(weekInfo.startDate, weekInfo.endDate)}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
            {weekInfo.weekLabel} Gregorian
          </div>
        </div>
        <button type="button" onClick={() => shiftWeek(1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Next week">
          ›
        </button>
      </div>

      {/* ── 2. Parent Monthly Plan Banner ── */}
      {monthlyPlan && (
        <div
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--accent-muted)',
            borderColor: 'var(--accent-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Target size={16} color="var(--accent)" aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
              Guided by Monthly Plan: <strong style={{ color: 'var(--text-primary)' }}>{monthlyPlan.title}</strong>
            </span>
          </div>
          {monthlyPlan.academicPriorities && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
              Academic focus: {monthlyPlan.academicPriorities.slice(0, 30)}…
            </span>
          )}
        </div>
      )}

      {/* ── 3. Weekly Execution Metrics Strip ── */}
      <div
        className="v-card"
        style={{
          padding: 'var(--space-4)',
          display: 'grid',
          gridTemplateColumns: isPhone ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)',
          gap: 'var(--space-3)',
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600 }}>SCHEDULED TASKS</div>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--text-primary)', marginTop: 'var(--space-1)' }}>
            {weekTasks.length}
          </div>
        </div>
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600 }}>COMPLETED</div>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--text-primary)', marginTop: 'var(--space-1)' }}>
            {completedTasksCount} <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>({completionPct}%)</span>
          </div>
        </div>
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600 }}>FOCUS HOURS</div>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--accent)', marginTop: 'var(--space-1)' }}>
            {totalHoursLogged}h
          </div>
        </div>
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600 }}>STATUS</div>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: isWordCountValid ? 'var(--success)' : 'var(--warning)', marginTop: 'var(--space-1)' }}>
            {isWordCountValid ? '✅ Plan Defined' : '⚠️ Prompt Incomplete'}
          </div>
        </div>
      </div>

      {/* ── 4. Detailed Weekly Planning Form ── */}
      <form onSubmit={event => { void withActionFeedback('Saving weekly plan', () => handleSaveWeeklyPlan(event), event.currentTarget); }}>
        <div className="v-card" style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <CalendarRange size={18} color="var(--accent)" aria-hidden="true" />
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                Detailed Planning Prompt (100+ Words Required)
              </span>
            </div>

            <div
              className="v-status-badge"
              style={{
                padding: 'var(--space-1) var(--space-3)',
                fontWeight: 600,
                borderColor: isWordCountValid ? 'var(--success-border)' : 'var(--warning-border)',
                background: isWordCountValid ? 'var(--success-muted)' : 'var(--warning-muted)',
                color: isWordCountValid ? 'var(--success)' : 'var(--warning)',
              }}
            >
              {isWordCountValid ? <Check size={14} aria-hidden="true" /> : <Clock size={14} aria-hidden="true" />}
              <span>
                {wordCount} / 100 words {wordsNeeded > 0 ? `(${wordsNeeded} needed)` : '✓ Ready'}
              </span>
            </div>
          </div>

          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', margin: 0, lineHeight: 'var(--leading-body)' }}>
            This prompt is exclusively for defining weekly high-level outcomes and constraints. It acts as the primary guiding context for daily AI scheduling.
          </p>

          <textarea
            value={prompt}
            onChange={e => {
              setPrompt(e.target.value);
              if (validationError && countWords(e.target.value) >= 100) setValidationError('');
            }}
            rows={7}
            placeholder="Describe your week in detail:
• Main goals and expected outcomes for the week.
• AASTU classes, lab assignments, homework, and submission deadlines.
• Deep-work and video-editing targets (milestones, exports, render schedules).
• Important priorities, fixed constraints, energy levels.
• Total available focus time and non-negotiables before the week ends..."
            className="v-input font-system"
            style={{
              resize: 'vertical',
              borderColor: !isWordCountValid && prompt.length > 0 ? 'var(--warning)' : undefined,
            }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(2, 1fr)', gap: 'var(--space-4)' }}>
            <div>
              <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
                <Target size={14} color="var(--accent)" aria-hidden="true" /> Main Goals &amp; High Priorities
              </label>
              <textarea
                value={goals}
                onChange={e => setGoals(e.target.value)}
                rows={4}
                placeholder="Top essential milestones and focus outcomes for this week..."
                className="v-input font-system"
                style={{ resize: 'vertical' }}
              />
            </div>

            <div>
              <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
                <ShieldAlert size={14} color="var(--accent)" aria-hidden="true" /> Constraints &amp; Expected Outcomes
              </label>
              <textarea
                value={outcomes}
                onChange={e => setOutcomes(e.target.value)}
                rows={4}
                placeholder="What MUST be accomplished before Sunday night? Hard constraints & deadlines..."
                className="v-input font-system"
                style={{ resize: 'vertical' }}
              />
            </div>
          </div>

          {validationError && (
            <div
              role="alert"
              style={{
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--danger-muted)',
                border: '1px solid var(--danger-border)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-2)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                color: 'var(--danger)',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
            <button
              type="submit"
              disabled={submitting || !isWordCountValid}
              className="v-pill-btn v-pill-btn-primary"
              style={{ flex: 1 }}
            >
              {submitting ? (
                <>⏳ Saving Plan…</>
              ) : saved ? (
                <>✅ Weekly Plan Saved!</>
              ) : (
                <><Save size={16} aria-hidden="true" /> Save Weekly Plan ({weekInfo.weekLabel})</>
              )}
            </button>

            <button
              type="button"
              onClick={event => { void withActionFeedback('Generating weekly report', handleGenerateReport, event.currentTarget); }}
              disabled={generatingReport || !prompt.trim()}
              className="v-pill-btn"
              title="Generate AI Weekly Progress Report"
            >
              <Sparkles size={16} color="var(--accent)" aria-hidden="true" />
              <span>{generatingReport ? 'Analyzing Week…' : 'Generate Progress Report'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* ── 5. AI Weekly Progress Report ── */}
      {aiReport && (
        <div className="v-card" style={{ padding: 'var(--space-6)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
            <Sparkles size={18} color="var(--accent)" aria-hidden="true" />
            <span className="font-bloody" style={{ fontSize: 'var(--text-base)', fontWeight: 700 }}>
              AI Weekly Progress Report
            </span>
          </div>
          <div
            className="font-system"
            style={{
              fontSize: 'var(--text-sm)',
              lineHeight: 1.65,
              color: 'var(--text-secondary)',
              whiteSpace: 'pre-wrap',
            }}
          >
            {aiReport}
          </div>
        </div>
      )}

      {/* ── 6. Previous Weeks History ── */}
      {allWeeklyPlans.length > 0 && (
        <div className="v-card" style={{ padding: 'var(--space-6)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
            <History size={16} color="var(--text-muted)" aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
              SAVED WEEKLY HISTORY
            </span>
          </div>
          <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {allWeeklyPlans.map(w => {
              const isSelected = w.id === weekInfo.weekId;
              return (
                <div
                  key={w.id}
                  onClick={() => setSelectedDate(w.startDate)}
                  className="v-card--interactive"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 'var(--space-3)',
                    minHeight: 'var(--tap-min)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    background: isSelected ? 'var(--accent-muted)' : 'var(--surface-2)',
                    border: `1px solid ${isSelected ? 'var(--accent-border)' : 'transparent'}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    <CalendarRange size={15} color={isSelected ? 'var(--accent)' : 'var(--text-muted)'} aria-hidden="true" />
                    <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {formatEthiopianDateRange(w.startDate, w.endDate)}
                    </span>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      ({w.startDate} → {w.endDate}) · {w.wordCount} words
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                    <span className="v-status-badge" style={{ color: 'var(--text-primary)' }}>
                      {w.completionPercentage !== undefined ? `${w.completionPercentage}% completed` : 'Saved'}
                    </span>
                    <button
                      type="button"
                      onClick={event => {
                        event.stopPropagation();
                        void handleDeleteWeeklyPlan(w);
                      }}
                      disabled={deletingWeekId === w.id}
                      aria-label={`Delete weekly prompt for ${w.startDate} to ${w.endDate}`}
                      className="v-pill-btn v-pill-btn-danger"
                      style={{ cursor: deletingWeekId === w.id ? 'wait' : 'pointer' }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>{deletingWeekId === w.id ? 'Deleting…' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}