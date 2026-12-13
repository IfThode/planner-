'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { db, mergeDayUpdate } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import { useTimer } from '@/lib/timer/useTimer';
import {
  ListChecks, Check, CheckCircle2, Clock, Play, Pause, Square as StopIcon,
  Plus, Target, X, ExternalLink, Sparkles
} from 'lucide-react';
import type { Task, Section, TimeLog } from '@/types';
import { AIPlanModal } from '@/components/Modals/AIPlanModal';
import { formatEthiopianDate } from '@/lib/date/ethiopianCalendar';
import { getEthiopianClock } from '@/lib/date/ethiopianTime';
import {
  calculateTimeSlotMinutes,
  pickDefaultSection,
  resolveTaskDurationMinutes,
} from '@/lib/tasks/taskFormUtils';

interface TodoListScreenProps {
  currentDate: string;
  onChangeDate: (date: string) => void;
  isPhone: boolean;
  onOpenTaskInCategory: (taskId: string) => void;
  onNavigateToAddTask: () => void;
}

function timeToMinutes(t?: string): number {
  if (!t) return 9999;
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatTime12(t?: string): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function TodoListScreen({
  currentDate,
  onChangeDate,
  isPhone,
  onOpenTaskInCategory,
  onNavigateToAddTask,
}: TodoListScreenProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [, setTimeLogs] = useState<TimeLog[]>([]);
  const [dayFreeHours, setDayFreeHours] = useState<number>(8);
  const [editingBudget, setEditingBudget] = useState(false);
  const editingBudgetRef = useRef(false);
  const [budgetInput, setBudgetInput] = useState('8');
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);

  const [inlineTitle, setInlineTitle] = useState('');
  const [inlineStartTime, setInlineStartTime] = useState('');
  const [inlineEndTime, setInlineEndTime] = useState('');
  const [inlineMinutes, setInlineMinutes] = useState('');
  const [inlineSectionId, setInlineSectionId] = useState('');
  const [showInlineAdd, setShowInlineAdd] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const [editingTimeTaskId, setEditingTimeTaskId] = useState<string | null>(null);
  const [editTaskStartTime, setEditTaskStartTime] = useState('');
  const [editTaskEndTime, setEditTaskEndTime] = useState('');
  const [editTaskDuration, setEditTaskDuration] = useState('');

  const {
    activeTimer,
    formattedCountdown,
    isFocus,
    isTimerRunning,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopTimer,
  } = useTimer();

  const loadData = async () => {
    const undated = await db.tasks.filter(t => (!t.date || t.date === '') && !t.deleted).toArray();
    if (undated.length > 0) {
      await Promise.all(
        undated.map(t =>
          db.tasks.update(t.id, {
            date: t.createdAt ? new Date(t.createdAt).toISOString().split('T')[0] : currentDate,
            updatedAt: Date.now(),
            synced: 0,
          })
        )
      );
    }

    const [tList, sList, lList, dayRecord] = await Promise.all([
      db.tasks.filter(t => t.date === currentDate && !t.deleted).toArray(),
      db.sections.filter(s => !s.deleted).toArray(),
      db.timeLogs.filter(l => l.date === currentDate && !l.deleted).toArray(),
      db.days.get(currentDate),
    ]);

    sList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    setTasks(tList);
    setSections(sList);
    setInlineSectionId(prev => {
      if (prev && sList.some(s => s.id === prev)) return prev;
      return pickDefaultSection(sList)?.id || '';
    });
    setTimeLogs(lList);
    const fh = dayRecord?.freeHours ?? 8;
    setDayFreeHours(fh);
    if (!editingBudgetRef.current) {
      setBudgetInput(String(fh));
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 2500);
    const unsub = syncEngine.subscribe(() => loadData());
    const unsubRemote = syncEngine.subscribeRemoteChanges(() => loadData());
    const handleTaskChange = () => {
      loadData();
    };
    window.addEventListener('samsspace:task-created', handleTaskChange);
    window.addEventListener('samsspace:task-updated', handleTaskChange);
    window.addEventListener('samsspace:task-deleted', handleTaskChange);
    window.addEventListener('samsspace:tasks-bulk-deleted', handleTaskChange);
    window.addEventListener('nightplanner:task-created', handleTaskChange);
    window.addEventListener('nightplanner:task-updated', handleTaskChange);
    window.addEventListener('nightplanner:task-deleted', handleTaskChange);
    window.addEventListener('nightplanner:tasks-bulk-deleted', handleTaskChange);
    return () => {
      clearInterval(interval);
      unsub();
      unsubRemote();
      window.removeEventListener('samsspace:task-created', handleTaskChange);
      window.removeEventListener('samsspace:task-updated', handleTaskChange);
      window.removeEventListener('samsspace:task-deleted', handleTaskChange);
      window.removeEventListener('samsspace:tasks-bulk-deleted', handleTaskChange);
      window.removeEventListener('nightplanner:task-created', handleTaskChange);
      window.removeEventListener('nightplanner:task-updated', handleTaskChange);
      window.removeEventListener('nightplanner:task-deleted', handleTaskChange);
      window.removeEventListener('nightplanner:tasks-bulk-deleted', handleTaskChange);
    };
  }, [currentDate]);

  const sortedTasks = useMemo(() => {
    return [...tasks].sort((a, b) => {
      const timeA = timeToMinutes(a.startTime);
      const timeB = timeToMinutes(b.startTime);
      if (timeA !== timeB) return timeA - timeB;
      return a.order - b.order;
    });
  }, [tasks]);

  const budget = useMemo(() => {
    const allocated = tasks.reduce((acc, t) => {
      if (t.deleted) return acc;
      const mins = t.scheduledMinutes || t.estimatedMinutes || 0;
      return acc + mins;
    }, 0);
    const totalMinutes = dayFreeHours * 60;
    const remaining = totalMinutes - allocated;
    const pct = Math.min(100, (allocated / totalMinutes) * 100);
    return {
      totalHours: dayFreeHours,
      allocatedMinutes: allocated,
      remainingMinutes: remaining,
      percentage: pct,
    };
  }, [tasks, dayFreeHours]);

  const budgetBarColor =
    budget.percentage >= 100
      ? 'var(--danger)'
      : budget.percentage >= 80
      ? 'var(--warning)'
      : 'var(--accent)';

  const taskProgress = useMemo(() => {
    const activeTasks = tasks.filter(t => !t.deleted);
    const total = activeTasks.length;
    const completed = activeTasks.filter(t => t.isCompleted).length;
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
    return {
      total,
      completed,
      percentage,
      remaining: Math.max(0, total - completed),
    };
  }, [tasks]);

  const taskProgressBarColor =
    taskProgress.percentage === 100 ? 'var(--success)' : 'var(--accent)';

  const handleSaveBudget = async () => {
    const hrs = parseFloat(budgetInput);
    if (isNaN(hrs) || hrs <= 0) return;
    await mergeDayUpdate(currentDate, () => ({ freeHours: hrs }));
    setDayFreeHours(hrs);
    setEditingBudget(false);
    editingBudgetRef.current = false;
    syncEngine.notifyLocalMutation();
  };

  const handleToggleTask = async (task: Task) => {
    const nextCompleted = !task.isCompleted;
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, isCompleted: nextCompleted, status: nextCompleted ? 'completed' : 'not_started' } : t));
    await db.tasks.update(task.id, {
      isCompleted: nextCompleted,
      completedAt: nextCompleted ? Date.now() : null,
      status: nextCompleted ? 'completed' : 'not_started',
      updatedAt: Date.now(),
      synced: 0,
    });
    syncEngine.notifyLocalMutation();
  };

  const handleInlineAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineTitle.trim()) return;

    if (inlineStartTime && inlineEndTime && inlineStartTime === inlineEndTime) {
      setInlineError('End time must differ from start time.');
      return;
    }

    const resolvedDuration = resolveTaskDurationMinutes({
      startTime: inlineStartTime,
      endTime: inlineEndTime,
      explicitMinutes: inlineMinutes,
      fallbackMinutes: 0,
    });
    const scheduledMinutes = resolvedDuration > 0 ? resolvedDuration : undefined;

    if (scheduledMinutes && scheduledMinutes > budget.remainingMinutes) {
      setInlineError(`Exceeds remaining focus budget (${Math.round(budget.remainingMinutes)}m available).`);
      return;
    }
    setInlineError('');

    const now = Date.now();
    const chosenSectionId = inlineSectionId || pickDefaultSection(sections)?.id || 'default-sec-1';
    const newTask: Task = {
      id: crypto.randomUUID(),
      date: currentDate,
      sectionId: chosenSectionId,
      title: inlineTitle.trim(),
      description: '',
      strategy: '',
      doneMeans: '',
      estimatedMinutes: scheduledMinutes ?? 25,
      priority: 'Medium',
      mustDo: false,
      tags: [],
      icon: '🎯',
      isCompleted: false,
      completedAt: null,
      order: tasks.length,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      isSample: false,
      synced: 0,
      startTime: inlineStartTime || undefined,
      endTime: inlineEndTime || undefined,
      scheduledMinutes,
      status: 'not_started',
    };

    await db.tasks.put(newTask);
    setTasks(prev => [...prev, newTask]);
    setInlineTitle('');
    setInlineStartTime('');
    setInlineEndTime('');
    setInlineMinutes('');
    setShowInlineAdd(false);
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-created', { detail: newTask }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-created', { detail: newTask }));
    }
  };

  const handleSaveTaskTime = async (taskId: string) => {
    const existingTask = tasks.find(t => t.id === taskId);
    const resolvedMins = resolveTaskDurationMinutes({
      startTime: editTaskStartTime,
      endTime: editTaskEndTime,
      explicitMinutes: editTaskDuration,
      existingMinutes: existingTask?.scheduledMinutes || existingTask?.estimatedMinutes,
      fallbackMinutes: 25,
    });
    await db.tasks.update(taskId, {
      startTime: editTaskStartTime || undefined,
      endTime: editTaskEndTime || undefined,
      scheduledMinutes: resolvedMins,
      estimatedMinutes: resolvedMins,
      updatedAt: Date.now(),
      synced: 0,
    });
    setTasks(prev => prev.map(t => t.id === taskId ? {
      ...t,
      startTime: editTaskStartTime || undefined,
      endTime: editTaskEndTime || undefined,
      scheduledMinutes: resolvedMins,
      estimatedMinutes: resolvedMins,
    } : t));
    setEditingTimeTaskId(null);
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-updated', { detail: { id: taskId } }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-updated', { detail: { id: taskId } }));
    }
  };

  const shiftDate = (days: number) => {
    const [y, m, d] = currentDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    date.setUTCDate(date.getUTCDate() + days);
    onChangeDate(date.toISOString().split('T')[0]);
  };

  const dayName = useMemo(() => {
    try {
      const [y, m, d] = currentDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
    } catch {
      return 'TODAY';
    }
  }, [currentDate]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', paddingBottom: 'var(--safe-bottom)' }}>
      {/* ── 1. Date Navigator ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <button type="button" onClick={() => shiftDate(-1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Previous day">
          ‹
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700, letterSpacing: '0.05em', lineHeight: 'var(--leading-tight)' }}>
            {dayName}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <span>{currentDate}</span>
            <span style={{ opacity: 0.4 }}>•</span>
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
              🇪🇹 {formatEthiopianDate(currentDate)}
            </span>
          </div>
        </div>
        <button type="button" onClick={() => shiftDate(1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Next day">
          ›
        </button>
      </div>

      {/* ── 2. Daily Focus-Time Budget Bar ── */}
      <div className="v-card" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Target size={16} color="var(--accent)" aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Daily Focus Budget
            </span>
          </div>
          {editingBudget ? (
            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
              <input
                type="number"
                value={budgetInput}
                onChange={e => setBudgetInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleSaveBudget();
                  if (e.key === 'Escape') {
                    setEditingBudget(false);
                    editingBudgetRef.current = false;
                    setBudgetInput(String(dayFreeHours));
                  }
                }}
                min="0.1"
                step="0.5"
                placeholder="Hours"
                className="v-input"
                style={{ width: 76, textAlign: 'center', paddingInline: 'var(--space-2)' }}
              />
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>hrs</span>
              <button
                type="button"
                onClick={event => { void withActionFeedback('Saving focus budget', handleSaveBudget, event.currentTarget); }}
                className="v-pill-btn v-pill-btn-primary"
                aria-label="Save budget"
              >
                ✓
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingBudget(false);
                  editingBudgetRef.current = false;
                  setBudgetInput(String(dayFreeHours));
                }}
                className="v-circle-btn"
                aria-label="Cancel budget edit"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingBudget(true);
                editingBudgetRef.current = true;
                setBudgetInput(String(dayFreeHours));
              }}
              className="v-pill-btn"
              style={{ background: 'transparent', borderColor: 'transparent', color: 'var(--accent)', paddingInline: 'var(--space-2)' }}
            >
              Adjust budget
            </button>
          )}
        </div>
        <div className="v-budget-bar">
          <div
            className="v-budget-bar-fill"
            style={{
              width: '100%',
              transform: `scaleX(${Math.max(0, Math.min(1, budget.percentage / 100))})`,
              background: budgetBarColor,
            }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          <span>Total: <strong style={{ color: 'var(--text-secondary)' }}>{budget.totalHours}h</strong></span>
          <span>Allocated: <strong style={{ color: budgetBarColor }}>{Math.round(budget.allocatedMinutes / 60 * 10) / 10}h</strong></span>
          <span>
            Remaining: <strong style={{ color: budget.remainingMinutes <= 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
              {Math.max(0, Math.round(budget.remainingMinutes / 60 * 10) / 10)}h
            </strong>
          </span>
        </div>
      </div>

      {/* ── 2b. Daily Task Completion Progress Bar ── */}
      <div className="v-card" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <CheckCircle2 size={16} color={taskProgressBarColor} aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Daily Task Completion
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: taskProgressBarColor, fontFamily: 'var(--font-mono)' }}>
              {taskProgress.percentage}%
            </span>
            <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-primary)' }}>
              ({taskProgress.completed}/{taskProgress.total} tasks)
            </span>
          </div>
        </div>

        <div
          className="v-budget-bar"
          title={`${taskProgress.completed} of ${taskProgress.total} tasks completed (${taskProgress.percentage}%)`}
        >
          <div
            className="v-budget-bar-fill"
            style={{
              width: '100%',
              transform: `scaleX(${Math.max(0, Math.min(1, taskProgress.percentage / 100))})`,
              background: taskProgressBarColor,
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          <span>Completed: <strong style={{ color: 'var(--text-primary)' }}>{taskProgress.completed}</strong></span>
          <span>Remaining: <strong style={{ color: 'var(--text-secondary)' }}>{taskProgress.remaining}</strong></span>
          <span>Total: <strong style={{ color: 'var(--text-primary)' }}>{taskProgress.total} task{taskProgress.total !== 1 ? 's' : ''}</strong></span>
        </div>
      </div>

      {/* ── 3. Active Pomodoro Banner ── */}
      {activeTimer && (
        <div
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: isFocus ? 'var(--accent-muted)' : 'var(--surface-2)',
            borderColor: isFocus ? 'var(--accent-border)' : 'var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: 'var(--radius-pill)',
                background: isFocus ? 'var(--accent)' : 'var(--warning)',
                flexShrink: 0,
              }}
            />
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {activeTimer.taskTitle}
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                {isFocus ? 'Focus Session (25 min)' : 'Break Time (5 min)'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-lg)', fontWeight: 700, color: isFocus ? 'var(--accent)' : 'var(--text-secondary)' }}>
              {formattedCountdown}
            </span>
            {isTimerRunning ? (
              <button type="button" onClick={pauseTimer} className="v-circle-btn" aria-label="Pause timer">
                <Pause size={16} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" onClick={resumeTimer} className="v-circle-btn" aria-label="Resume timer">
                <Play size={16} aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={stopTimer} className="v-circle-btn" style={{ color: 'var(--danger)' }} aria-label="Stop timer">
              <StopIcon size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ── 4. Checklist Header & Add Buttons ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <ListChecks size={20} color="var(--accent)" aria-hidden="true" />
          <span className="font-bloody" style={{ fontSize: 'var(--text-lg)', fontWeight: 700 }}>
            To-Do Checklist
          </span>
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)' }}>
            ({tasks.filter(t => t.isCompleted).length}/{tasks.length} tasks)
          </span>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setIsAIModalOpen(true)}
            className="v-pill-btn"
            style={{ borderColor: 'var(--accent-border)', color: 'var(--accent)' }}
            title="Generate Day Schedule with AI based on Monthly & Weekly goals"
          >
            <Sparkles size={15} aria-hidden="true" />
            <span>AI Day Plan</span>
          </button>
          <button type="button" onClick={() => setShowInlineAdd(prev => !prev)} className="v-pill-btn">
            <Plus size={15} aria-hidden="true" />
            <span>Quick Add</span>
          </button>
          <button type="button" onClick={onNavigateToAddTask} className="v-pill-btn v-pill-btn-primary">
            Full Form
          </button>
        </div>
      </div>

      {/* Inline Quick Add Form */}
      {showInlineAdd && (
        <form onSubmit={event => { void withActionFeedback('Adding task', () => handleInlineAdd(event), event.currentTarget); }}>
          <div className="v-card" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <input
              type="text"
              placeholder="Task title..."
              value={inlineTitle}
              onChange={e => setInlineTitle(e.target.value)}
              className="v-input"
              autoFocus
            />
            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
              <Clock size={15} color="var(--text-muted)" aria-hidden="true" />
              <input
                type="time"
                value={inlineStartTime}
                onChange={e => {
                  const nextStart = e.target.value;
                  setInlineStartTime(nextStart);
                  const slotMins = calculateTimeSlotMinutes(nextStart, inlineEndTime);
                  if (slotMins > 0) setInlineMinutes(String(slotMins));
                }}
                className="v-input"
                style={{ width: 'auto' }}
              />
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>→</span>
              <input
                type="time"
                value={inlineEndTime}
                onChange={e => {
                  const nextEnd = e.target.value;
                  setInlineEndTime(nextEnd);
                  const slotMins = calculateTimeSlotMinutes(inlineStartTime, nextEnd);
                  if (slotMins > 0) setInlineMinutes(String(slotMins));
                }}
                className="v-input"
                style={{ width: 'auto' }}
              />
              <input
                type="number"
                min="1"
                max="1440"
                value={inlineMinutes}
                onChange={e => setInlineMinutes(e.target.value)}
                placeholder="Min (e.g. 200)"
                aria-label="Duration in minutes"
                className="v-input"
                style={{ width: 130 }}
              />
              <select
                value={inlineSectionId}
                onChange={e => setInlineSectionId(e.target.value)}
                aria-label="Category"
                className="v-input"
                style={{ width: 'auto', minWidth: 150 }}
              >
                {sections.map(s => (
                  <option key={s.id} value={s.id}>{s.icon} {s.name}</option>
                ))}
              </select>
              <div style={{ display: 'flex', gap: 'var(--space-2)', marginLeft: 'auto' }}>
                <button type="submit" className="v-pill-btn v-pill-btn-primary">Add</button>
                <button type="button" onClick={() => setShowInlineAdd(false)} className="v-pill-btn">Cancel</button>
              </div>
            </div>
            {inlineError && (
              <div
                role="alert"
                style={{
                  padding: 'var(--space-2) var(--space-3)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--danger-muted)',
                  border: '1px solid var(--danger-border)',
                  fontSize: 'var(--text-xs)',
                  color: 'var(--danger)',
                  fontWeight: 600,
                }}
              >
                {inlineError}
              </div>
            )}
          </div>
        </form>
      )}

      {/* ── 5. Individual Task Boxes ── */}
      <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {sortedTasks.length === 0 ? (
          <div
            className="v-card"
            style={{
              padding: 'var(--space-12) var(--space-6)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 'var(--space-3)',
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 'var(--radius-pill)',
                background: 'var(--surface-2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ListChecks size={24} color="var(--text-muted)" aria-hidden="true" />
            </div>
            <p style={{ fontSize: 'var(--text-base)', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
              Clear day
            </p>
            <p style={{ fontSize: 'var(--text-sm)', margin: 0, color: 'var(--text-muted)', maxWidth: '30ch', lineHeight: 'var(--leading-body)' }}>
              No tasks for {dayName.toLowerCase()} — use <strong style={{ color: 'var(--text-secondary)' }}>Quick Add</strong> above or open the <strong style={{ color: 'var(--text-secondary)' }}>Full Form</strong>.
            </p>
          </div>
        ) : (
          sortedTasks.map((task) => {
            const sec = sections.find(s => s.id === task.sectionId);
            const isCurrentTimerTask = activeTimer?.taskId === task.id;
            const isEditingTime = editingTimeTaskId === task.id;

            return (
              <div
                key={task.id}
                className="v-card v-card--interactive"
                style={{
                  padding: 'var(--space-4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-3)',
                  background: task.isCompleted
                    ? 'var(--surface-2)'
                    : isCurrentTimerTask
                    ? 'var(--accent-muted)'
                    : 'var(--surface)',
                  borderColor: isCurrentTimerTask ? 'var(--accent-border)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
                  <button
                    type="button"
                    onClick={event => { void withActionFeedback(task.isCompleted ? 'Updating task' : 'Completing task', () => handleToggleTask(task), event.currentTarget); }}
                    style={{
                      width: 'var(--tap-min)', height: 'var(--tap-min)',
                      borderRadius: 'var(--radius-pill)',
                      border: `2px solid ${task.isCompleted ? 'var(--accent)' : 'var(--border-strong)'}`,
                      background: task.isCompleted ? 'var(--accent)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                    aria-label={task.isCompleted ? 'Mark incomplete' : 'Mark complete'}
                  >
                    {task.isCompleted && <Check size={15} color="var(--accent-contrast)" strokeWidth={3} aria-hidden="true" />}
                  </button>

                  <div
                    style={{
                      width: 4,
                      height: 30,
                      borderRadius: 'var(--radius-pill)',
                      background: sec?.color || 'var(--accent)',
                      flexShrink: 0,
                    }}
                  />

                  <div
                    style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                    onClick={() => onOpenTaskInCategory(task.id)}
                    title="Click to view full details in Category section"
                  >
                    <div
                      style={{
                        fontSize: 'var(--text-base)',
                        fontWeight: 600,
                        color: task.isCompleted ? 'var(--text-muted)' : 'var(--text-primary)',
                        textDecoration: task.isCompleted ? 'line-through' : 'none',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--space-2)',
                      }}
                    >
                      <span>{task.title}</span>
                      <ExternalLink size={13} color="var(--text-muted)" style={{ opacity: 0.6, flexShrink: 0 }} aria-hidden="true" />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const dur = task.scheduledMinutes || task.estimatedMinutes || 25;
                      startTimer(task.id, task.title, dur, sec?.color);
                    }}
                    className={`v-pill-btn${isCurrentTimerTask ? ' v-pill-btn-primary' : ''}`}
                    style={{ flexShrink: 0 }}
                    title="Start Pomodoro Focus Timer for this task"
                  >
                    <Clock size={14} aria-hidden="true" />
                    <span>Time</span>
                  </button>
                </div>

                {/* Sub Row: Time Box, Category Badge, Priority */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap', paddingLeft: isPhone ? 0 : 40 }}>
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingTime) {
                        setEditingTimeTaskId(null);
                      } else {
                        setEditingTimeTaskId(task.id);
                        setEditTaskStartTime(task.startTime || '');
                        setEditTaskEndTime(task.endTime || '');
                        setEditTaskDuration(String(task.scheduledMinutes || task.estimatedMinutes || ''));
                      }
                    }}
                    className="v-status-badge"
                    style={{
                      minHeight: 36,
                      paddingInline: 'var(--space-3)',
                      color: task.startTime ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontFamily: 'var(--font-mono)',
                      cursor: 'pointer',
                    }}
                    title="Click to set or adjust scheduled time"
                  >
                    <Clock size={13} color={task.startTime ? 'var(--accent)' : 'var(--text-muted)'} aria-hidden="true" />
                    <span>
                      {task.startTime
                        ? `${formatTime12(task.startTime)}${task.endTime ? ` – ${formatTime12(task.endTime)}` : ''} · 🇪🇹 ${getEthiopianClock(task.startTime).periodNameAm} ${getEthiopianClock(task.startTime).ethiopianClock}`
                        : `${task.scheduledMinutes || task.estimatedMinutes || 25}m focus slot`}
                    </span>
                    {task.startTime && task.scheduledMinutes && (
                      <span style={{ opacity: 0.8 }}>({task.scheduledMinutes}m)</span>
                    )}
                  </button>

                  {sec && (
                    <span className="v-status-badge" style={{ color: 'var(--accent)', background: 'var(--accent-muted)', borderColor: 'var(--accent-border)' }}>
                      <span>{sec.icon}</span>
                      <span>{sec.name}</span>
                    </span>
                  )}

                  {task.priority === 'High' && (
                    <span
                      className="v-status-badge"
                      style={{
                        background: 'var(--danger-muted)',
                        borderColor: 'var(--danger-border)',
                        color: 'var(--danger)',
                        fontWeight: 600,
                      }}
                    >
                      High Priority
                    </span>
                  )}
                </div>

                {/* Inline Quick Time Editor */}
                {isEditingTime && (
                  <div
                    style={{
                      padding: 'var(--space-3)',
                      background: 'var(--surface-2)',
                      borderRadius: 'var(--radius-md)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)',
                      flexWrap: 'wrap',
                      marginLeft: isPhone ? 0 : 40,
                    }}
                  >
                    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Schedule Time:
                    </span>
                    <input
                      type="time"
                      value={editTaskStartTime}
                      onChange={e => {
                        const nextStart = e.target.value;
                        setEditTaskStartTime(nextStart);
                        const slotMins = calculateTimeSlotMinutes(nextStart, editTaskEndTime);
                        if (slotMins > 0) setEditTaskDuration(String(slotMins));
                      }}
                      className="v-input"
                      style={{ width: 'auto' }}
                    />
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>→</span>
                    <input
                      type="time"
                      value={editTaskEndTime}
                      onChange={e => {
                        const nextEnd = e.target.value;
                        setEditTaskEndTime(nextEnd);
                        const slotMins = calculateTimeSlotMinutes(editTaskStartTime, nextEnd);
                        if (slotMins > 0) setEditTaskDuration(String(slotMins));
                      }}
                      className="v-input"
                      style={{ width: 'auto' }}
                    />
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      value={editTaskDuration}
                      onChange={e => setEditTaskDuration(e.target.value)}
                      placeholder="Min"
                      aria-label="Duration in minutes"
                      className="v-input"
                      style={{ width: 92 }}
                    />
                    {editTaskStartTime && (
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--accent)', fontWeight: 600 }}>
                        🇪🇹 {getEthiopianClock(editTaskStartTime).ethiopianTimeStr}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={event => { void withActionFeedback('Saving task time', () => handleSaveTaskTime(task.id), event.currentTarget); }}
                      className="v-pill-btn v-pill-btn-primary"
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingTimeTaskId(null)} className="v-pill-btn">
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <AIPlanModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        targetDate={currentDate}
        focusBudgetHours={dayFreeHours}
        onTasksScheduled={loadData}
      />
    </div>
  );
}