'use client';

import React, { useState, useEffect } from 'react';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import {
  Sparkles, X, Check, AlertTriangle, ShieldCheck,
  ArrowLeft, MessageSquare, RefreshCw
} from 'lucide-react';
import type { Task, Section, AIPlanGenerationResult } from '@/types';
import { apiFetch } from '@/lib/api/apiClient';
import { pickDefaultSection, resolveSectionFromList } from '@/lib/tasks/taskFormUtils';

interface AIPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetDate: string;
  focusBudgetHours: number;
  onTasksScheduled: () => void;
}

interface AdaptiveQuestionItem {
  id: string;
  question: string;
  options: string[];
  defaultAnswer?: string;
  category?: string;
}

function formatTime12(t?: string): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function AIPlanModal({
  isOpen,
  onClose,
  targetDate,
  focusBudgetHours,
  onTasksScheduled,
}: AIPlanModalProps) {
  const [stage, setStage] = useState<'interview' | 'review'>('interview');
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [interviewSummary, setInterviewSummary] = useState('');
  const [questions, setQuestions] = useState<AdaptiveQuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const [generating, setGenerating] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [planResult, setPlanResult] = useState<AIPlanGenerationResult | null>(null);
  const [selectedTaskIndices, setSelectedTaskIndices] = useState<Set<number>>(new Set());
  const [sections, setSections] = useState<Section[]>([]);
  const [error, setError] = useState('');
  const [budgetInput, setBudgetInput] = useState(String(focusBudgetHours || 8));

  useEffect(() => {
    if (isOpen) {
      db.sections.filter(s => !s.deleted).toArray().then(setSections);
      setBudgetInput(String(focusBudgetHours || 8));
      setStage('interview');
      setPlanResult(null);
      setError('');
      loadInterview();
    } else {
      setPlanResult(null);
      setError('');
      setStage('interview');
    }
  }, [isOpen, targetDate]);

  const loadInterview = async () => {
    setInterviewLoading(true);
    setError('');

    try {
      const targetMonthId = targetDate.slice(0, 7);
      const monthlyPlan = await db.monthlyPlans.get(targetMonthId);

      const allWeeks = await db.weeklyPlans.filter(w => !w.deleted).toArray();
      const weeklyPlan = allWeeks.find(w => targetDate >= w.startDate && targetDate <= w.endDate) || null;

      const [y, m, d] = targetDate.split('-').map(Number);
      const prevDateObj = new Date(Date.UTC(y, m - 1, d - 1));
      const prevDateStr = prevDateObj.toISOString().split('T')[0];

      const previousDayTasks = await db.tasks.filter(t => t.date === prevDateStr && !t.deleted).toArray();
      const existingDayTasks = await db.tasks.filter(t => t.date === targetDate && !t.deleted).toArray();
      const secs = await db.sections.filter(s => !s.deleted).toArray();

      const res = await apiFetch('/api/ai/plan-interview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetDate,
          focusBudgetHours: parseFloat(budgetInput) || 8,
          monthlyPlan: monthlyPlan && !monthlyPlan.deleted ? monthlyPlan : null,
          weeklyPlan: weeklyPlan && !weeklyPlan.deleted ? weeklyPlan : null,
          previousDayTasks,
          existingDayTasks,
          sections: secs,
        }),
      });

      if (!res.ok) {
        throw new Error('Could not load smart planning interview.');
      }

      const data = await res.json();
      setInterviewSummary(data.summary || '');
      setQuestions(data.questions || []);

      const initialAnswers: Record<string, string> = {};
      for (const q of data.questions || []) {
        initialAnswers[q.id] = q.defaultAnswer || (q.options && q.options[0]) || '';
      }
      setAnswers(initialAnswers);
    } catch (err: any) {
      console.warn('Smart interview load notice:', err);
      const fallbackQuestions: AdaptiveQuestionItem[] = [
        {
          id: 'q_goal',
          question: 'What is your primary goal and biggest priority for today?',
          options: [
            'Deep work & academic study block',
            'Finish urgent assignments and video deliverables',
            'Balanced steady progress across all categories',
          ],
          defaultAnswer: 'Deep work & academic study block',
        },
        {
          id: 'q_hours',
          question: 'How many hours of focused deep work can you realistically spend today?',
          options: [
            `${budgetInput} hours (planned budget)`,
            '6 hours (moderate sprint)',
            '4 hours (light day)',
          ],
          defaultAnswer: `${budgetInput} hours (planned budget)`,
        },
        {
          id: 'q_obstacle',
          question: 'Are there any unexpected roadblocks or constraints today?',
          options: [
            'Clear day, full uninterrupted focus',
            'Need regular breaks / low energy',
            'Fixed meetings or classes today',
          ],
          defaultAnswer: 'Clear day, full uninterrupted focus',
        },
      ];
      setInterviewSummary(`Reviewed your connected planning context for ${targetDate}.`);
      setQuestions(fallbackQuestions);
      setAnswers({
        q_goal: fallbackQuestions[0].defaultAnswer!,
        q_hours: fallbackQuestions[1].defaultAnswer!,
        q_obstacle: fallbackQuestions[2].defaultAnswer!,
      });
    } finally {
      setInterviewLoading(false);
    }
  };

  const handleGenerate = async (useDefaultAnswers = false) => {
    setGenerating(true);
    setError('');

    try {
      const targetMonthId = targetDate.slice(0, 7);
      const monthlyPlan = await db.monthlyPlans.get(targetMonthId);

      const allWeeks = await db.weeklyPlans.filter(w => !w.deleted).toArray();
      const weeklyPlan = allWeeks.find(w => targetDate >= w.startDate && targetDate <= w.endDate) || null;

      const [y, m, d] = targetDate.split('-').map(Number);
      const prevDateObj = new Date(Date.UTC(y, m - 1, d - 1));
      const prevDateStr = prevDateObj.toISOString().split('T')[0];

      const previousDayTasks = await db.tasks.filter(t => t.date === prevDateStr && !t.deleted).toArray();
      const existingDayTasks = await db.tasks.filter(t => t.date === targetDate && !t.deleted).toArray();
      const secs = await db.sections.filter(s => !s.deleted).toArray();

      const interviewAnswersList = questions.map(q => ({
        question: q.question,
        answer: useDefaultAnswers ? (q.defaultAnswer || q.options[0] || '') : (answers[q.id] || q.defaultAnswer || ''),
      }));

      const res = await apiFetch('/api/ai/generate-day-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetDate,
          focusBudgetHours: parseFloat(budgetInput) || 8,
          monthlyPlan: monthlyPlan && !monthlyPlan.deleted ? monthlyPlan : null,
          weeklyPlan: weeklyPlan && !weeklyPlan.deleted ? weeklyPlan : null,
          previousDayTasks,
          existingDayTasks,
          sections: secs,
          interviewAnswers: interviewAnswersList,
        }),
      });

      if (!res.ok) {
        throw new Error(`Generation failed: ${res.statusText}`);
      }

      const data: AIPlanGenerationResult = await res.json();
      setPlanResult(data);
      setSelectedTaskIndices(new Set(data.proposedTasks.map((_, idx) => idx)));
      setStage('review');
    } catch (err: any) {
      setError(err.message || 'Failed to generate schedule.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleTaskSelection = (idx: number) => {
    setSelectedTaskIndices(prev => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });
  };

  const handleApprove = async () => {
    if (!planResult) return;

    const approvedTasks = planResult.proposedTasks.filter((_, idx) => selectedTaskIndices.has(idx));
    if (approvedTasks.length === 0) {
      setError('Please select at least one task to schedule.');
      return;
    }

    const now = Date.now();
    const fallbackSection = pickDefaultSection(sections);
    const newTasks: Task[] = approvedTasks.map((pt, idx) => {
      const matchedSection = resolveSectionFromList(sections, {
        sectionId: pt.sectionId,
        sectionName: pt.sectionName,
      }) || fallbackSection;
      return {
        id: crypto.randomUUID(),
        date: targetDate,
        sectionId: matchedSection?.id || 'default-sec-1',
        title: pt.title,
        description: pt.description || '',
        strategy: pt.strategy || '',
        doneMeans: '',
        estimatedMinutes: pt.scheduledMinutes,
        priority: pt.priority || 'Medium',
        mustDo: pt.mustDo || false,
        tags: [],
        icon: '🎯',
        isCompleted: false,
        completedAt: null,
        order: idx,
        createdAt: now,
        updatedAt: now,
        deleted: false,
        isSample: false,
        synced: 0,
        startTime: pt.startTime,
        endTime: pt.endTime,
        scheduledMinutes: pt.scheduledMinutes,
        status: 'not_started',
      };
    });

    if (isApproving) return;
    setIsApproving(true);
    try {
      await db.tasks.bulkPut(newTasks);
      syncEngine.notifyLocalMutation();
      onTasksScheduled();
      onClose();
    } finally {
      setIsApproving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="v-modal-backdrop"
      style={{ zIndex: 100 }}
      role="dialog"
      aria-modal="true"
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
        {/* ── Modal Header ── */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface-2)',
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
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-muted)',
                border: '1px solid var(--accent-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={18} color="var(--accent)" aria-hidden="true" />
            </div>
            <div>
              <div className="font-bloody" style={{ fontSize: 'var(--text-lg)', fontWeight: 700, lineHeight: 'var(--leading-tight)' }}>
                {stage === 'interview' ? 'AI Smart Planning Interview' : 'AI Proposed Daily Schedule'}
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                Target Date: <strong style={{ color: 'var(--text-primary)' }}>{targetDate}</strong> · Connected to Monthly &amp; Weekly Goals
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <div className="v-status-badge">
              <span style={{ color: stage === 'interview' ? 'var(--accent)' : 'var(--text-muted)', fontWeight: 600 }}>
                1. Interview
              </span>
              <span style={{ color: 'var(--text-muted)' }}>→</span>
              <span style={{ color: stage === 'review' ? 'var(--accent)' : 'var(--text-muted)', fontWeight: 600 }}>
                2. Review
              </span>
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
        </div>

        {/* ── Scrollable Body ── */}
        <div style={{ padding: 'var(--space-6)', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {/* Skeleton Loader for Generation */}
          {generating && (
            <div role="status" aria-label="Generating schedule" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-4) 0' }}>
              <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--text-primary)' }}>
                Synthesizing Your Goals &amp; Hierarchy Commitments…
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                Applying your interview answers to balance AASTU coursework, video editing deliverables, and focus budget buffers.
              </div>
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
            </div>
          )}

          {/* Skeleton Loader for Interview Preparation */}
          {interviewLoading && !generating && (
            <div role="status" aria-label="Loading interview" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-4) 0' }}>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                Reviewing monthly goals, weekly commitments, and yesterday&apos;s results…
              </div>
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
              <div className="ui-skeleton" style={{ height: 64, width: '100%' }} />
            </div>
          )}

          {/* Error Message */}
          {error && !generating && (
            <div
              role="alert"
              style={{
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--danger-muted)',
                border: '1px solid var(--danger-border)',
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                fontSize: 'var(--text-sm)',
                fontWeight: 500,
                color: 'var(--danger)',
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* STAGE 1: SMART PLANNING INTERVIEW */}
          {stage === 'interview' && !generating && !interviewLoading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {interviewSummary && (
                <div
                  className="v-card"
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    background: 'var(--accent-muted)',
                    borderColor: 'var(--accent-border)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                  }}
                >
                  <MessageSquare size={16} color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                    {interviewSummary}
                  </div>
                </div>
              )}

              <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                  ADAPTIVE PLANNING QUESTIONS ({questions.length})
                </div>

                {questions.map((q, idx) => {
                  const currentAnswer = answers[q.id] || '';

                  return (
                    <div
                      key={q.id}
                      className="v-card"
                      style={{
                        padding: 'var(--space-4)',
                        background: 'var(--surface-2)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--space-3)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
                        <span
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 'var(--radius-pill)',
                            background: 'var(--accent-muted)',
                            color: 'var(--accent)',
                            fontSize: 'var(--text-xs)',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {idx + 1}
                        </span>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 'var(--leading-body)' }}>
                          {q.question}
                        </span>
                      </div>

                      {q.options && q.options.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                          {q.options.map((opt, optIdx) => {
                            const isSelected = currentAnswer === opt;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() => setAnswers(prev => ({ ...prev, [q.id]: opt }))}
                                className={`v-pill-btn${isSelected ? ' v-pill-btn-primary' : ''}`}
                                style={{ fontSize: 'var(--text-xs)' }}
                              >
                                {isSelected && <Check size={13} color="var(--accent-contrast)" aria-hidden="true" />}
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <input
                        type="text"
                        value={currentAnswer}
                        onChange={e => {
                          const val = e.target.value;
                          setAnswers(prev => ({ ...prev, [q.id]: val }));
                        }}
                        placeholder="Type or customize your response..."
                        className="v-input font-system"
                      />
                    </div>
                  );
                })}
              </div>

              <div
                className="v-card"
                style={{
                  padding: 'var(--space-4)',
                  background: 'var(--surface-2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 'var(--space-3)',
                }}
              >
                <div>
                  <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Daily Focus Budget (Hours)
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Total available deep-work and study time for today
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <input
                    type="number"
                    min="1"
                    max="16"
                    step="0.5"
                    value={budgetInput}
                    onChange={e => setBudgetInput(e.target.value)}
                    className="v-input font-system"
                    style={{ width: 76, textAlign: 'center' }}
                  />
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>hrs</span>
                </div>
              </div>
            </div>
          )}

          {/* STAGE 2: REVIEW & CONFIRM PROPOSED SCHEDULE */}
          {stage === 'review' && planResult && !generating && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 'var(--space-2) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--surface-2)',
                  fontSize: 'var(--text-xs)',
                  color: 'var(--text-muted)',
                  flexWrap: 'wrap',
                  gap: 'var(--space-2)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <ShieldCheck size={14} color="var(--accent)" aria-hidden="true" />
                  <span>Provider: <strong style={{ color: 'var(--text-primary)' }}>{planResult.provider}</strong></span>
                  <span>· {planResult.model}</span>
                </div>
                <div>
                  {planResult.tokensUsed?.total && <span>{planResult.tokensUsed.total} tokens · </span>}
                  <span>{planResult.latencyMs}ms</span>
                </div>
              </div>

              <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)' }}>
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--accent)', letterSpacing: '0.04em', marginBottom: 'var(--space-1)' }}>
                  STRATEGIC RATIONALE &amp; INTERVIEW SYNTHESIS
                </div>
                <div className="font-system" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                  {planResult.rationale}
                </div>
              </div>

              {planResult.conflicts && planResult.conflicts.length > 0 && (
                <div
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--warning-muted)',
                    border: '1px solid var(--warning-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--space-1)',
                  }}
                >
                  <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <AlertTriangle size={14} aria-hidden="true" /> POTENTIAL CONFLICTS RESOLVED
                  </div>
                  {planResult.conflicts.map((c, i) => (
                    <div key={i} style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                      • {c}
                    </div>
                  ))}
                </div>
              )}

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
                  <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
                    PROPOSED TASKS ({selectedTaskIndices.size} / {planResult.proposedTasks.length} SELECTED)
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Toggle tasks to include or exclude
                  </span>
                </div>

                <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {planResult.proposedTasks.map((task, idx) => {
                    const isSelected = selectedTaskIndices.has(idx);
                    const sec = sections.find(s => s.id === task.sectionId);

                    return (
                      <div
                        key={idx}
                        onClick={() => toggleTaskSelection(idx)}
                        className="v-card--interactive"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--space-3)',
                          minHeight: 'var(--tap-min)',
                          padding: 'var(--space-3) var(--space-4)',
                          borderRadius: 'var(--radius-md)',
                          background: isSelected ? 'var(--accent-muted)' : 'var(--surface-2)',
                          border: `1px solid ${isSelected ? 'var(--accent-border)' : 'transparent'}`,
                          opacity: isSelected ? 1 : 0.7,
                        }}
                      >
                        <div
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 'var(--radius-pill)',
                            border: `2px solid ${isSelected ? 'var(--accent)' : 'var(--border-strong)'}`,
                            background: isSelected ? 'var(--accent)' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {isSelected && <Check size={14} color="var(--accent-contrast)" strokeWidth={3} aria-hidden="true" />}
                        </div>

                        <div
                          style={{
                            width: 4,
                            height: 32,
                            borderRadius: 'var(--radius-pill)',
                            background: sec?.color || 'var(--accent)',
                            flexShrink: 0,
                          }}
                        />

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                              {task.title}
                            </span>
                            {task.mustDo && <span title="Top Priority Must-Do">⭐</span>}
                          </div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                              {formatTime12(task.startTime)} → {formatTime12(task.endTime)}
                            </span>
                            <span> · {task.scheduledMinutes}m</span>
                            {sec && <span> · {sec.name}</span>}
                          </div>
                        </div>

                        <span className="v-status-badge">
                          {task.priority}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* ── Modal Footer ── */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
          }}
        >
          {stage === 'interview' ? (
            <>
              <button type="button" onClick={onClose} className="v-pill-btn">
                Cancel
              </button>

              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleGenerate(true)}
                  disabled={generating || interviewLoading}
                  className="v-pill-btn"
                  title="Generate plan immediately using default recommended choices"
                >
                  {generating ? 'Planning…' : '⚡ Quick Plan'}
                </button>

                <button
                  type="button"
                  onClick={() => handleGenerate(false)}
                  disabled={generating || interviewLoading}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  <Sparkles size={15} aria-hidden="true" />
                  <span>{generating ? 'Generating Plan…' : 'Generate Goal-Aligned Plan'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStage('interview')}
                disabled={generating || isApproving}
                className="v-pill-btn"
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Adjust Answers</span>
              </button>

              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleGenerate(false)}
                  disabled={generating || isApproving}
                  className="v-pill-btn"
                >
                  <RefreshCw size={15} color="var(--accent)" aria-hidden="true" />
                  <span>{generating ? 'Re-generating…' : 'Re-generate'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={generating || isApproving || !planResult || selectedTaskIndices.size === 0}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  <Check size={15} aria-hidden="true" />
                  <span>{isApproving ? 'Applying Plan…' : `Approve & Apply (${selectedTaskIndices.size})`}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}