'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { db, mergeDayUpdate } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import { getPreviousDayData } from '@/lib/plan/autoPlan';
import { useTimer } from '@/lib/timer/useTimer';
import {
  Calendar, Clock, Sparkles, Star, ChevronLeft, ChevronRight,
  Edit2, Trash2, CheckSquare, Square, Plus, Coffee, Utensils,
  Phone, ShoppingBag, ListTodo, Play, Pause, X, ChevronUp, ChevronDown,
  Tag as TagIcon, AlertTriangle
} from 'lucide-react';
import type { Task, Section, Day, DaySheetData, PriorityLevel } from '@/types';
import { detectScheduleConflicts } from '@/lib/plan/scheduleConflict';
import { ScheduleConflictModal } from '@/components/Modals/ScheduleConflictModal';
import { pickDefaultSection } from '@/lib/tasks/taskFormUtils';

interface PlanScreenProps {
  currentDate: string;
  onChangeDate: (date: string) => void;
  sections: Section[];
  onOpenTaskModal: (task?: Task | null) => void;
  onPreviewImage: (url: string, title: string) => void;
  onOpenAutoPlan: (previousDate: string, candidateTasks: Task[]) => void;
  isPhone: boolean;
}

const SCHEDULE_HOURS = [
  '6:00 AM', '7:00 AM', '8:00 AM', '9:00 AM', '10:00 AM', '11:00 AM',
  '12:00 PM', '1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM',
  '6:00 PM', '7:00 PM', '8:00 PM', '9:00 PM', '10:00 PM'
];

const QUICK_TIMES = [15, 30, 45, 60, 120];

export function PlanScreen({
  currentDate,
  onChangeDate,
  sections,
  onOpenTaskModal,
  onOpenAutoPlan,
  isPhone,
}: PlanScreenProps) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [, setDayRecord] = useState<Day | null>(null);
  const [freeHours, setFreeHours] = useState<number>(8);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sheetData, setSheetData] = useState<DaySheetData>({
    notes: '',
    schedule: {},
    breakfast: '',
    lunch: '',
    dinner: '',
    snacks: '',
    waterGlasses: 0,
    exercise: '',
  });

  const { activeTimer, isTimerRunning, startTimer, pauseTimer, resumeTimer } = useTimer();

  const isTypingRef = useRef(false);
  const typingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const dbSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (dbSaveTimeoutRef.current) clearTimeout(dbSaveTimeoutRef.current);
    };
  }, []);

  const [newTodoTitle, setNewTodoTitle] = useState('');
  const [newTodoTime, setNewTodoTime] = useState<number>(30);
  const [newTodoPriority, setNewTodoPriority] = useState<PriorityLevel>('Medium');

  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalTime, setNewGoalTime] = useState<number>(45);
  const [newGoalPriority, setNewGoalPriority] = useState<PriorityLevel>('High');

  const [newCallTitle, setNewCallTitle] = useState('');
  const [newCallTime] = useState<number>(15);

  const [newErrandTitle, setNewErrandTitle] = useState('');
  const [newErrandTime] = useState<number>(30);

  const [prevUnfinished, setPrevUnfinished] = useState<Task[]>([]);
  const [prevDate, setPrevDate] = useState<string>('');
  const [yesterdayReflection, setYesterdayReflection] = useState<string | null>(null);
  const [showConflictModal, setShowConflictModal] = useState(false);

  const loadData = async () => {
    if (isTypingRef.current) return;

    const t = await db.tasks.filter(t => t.date === currentDate && !t.deleted).toArray();
    t.sort((a, b) => a.order - b.order);
    const d = await db.days.get(currentDate);
    const prevData = await getPreviousDayData(currentDate);

    setTasks(t);
    setDayRecord(d || null);
    setFreeHours(d?.freeHours ?? 8);
    setYesterdayReflection(prevData.previousReviewChange);
    setPrevUnfinished(prevData.unfinishedTasks);
    setPrevDate(prevData.previousDate);

    if (d?.sheetData && !isTypingRef.current) {
      setSheetData({
        notes: d.sheetData.notes || '',
        schedule: d.sheetData.schedule || {},
        breakfast: d.sheetData.breakfast || '',
        lunch: d.sheetData.lunch || '',
        dinner: d.sheetData.dinner || '',
        snacks: d.sheetData.snacks || '',
        waterGlasses: d.sheetData.waterGlasses || 0,
        exercise: d.sheetData.exercise || '',
      });
    }
  };

  useEffect(() => {
    loadData();
    const iv = setInterval(() => {
      if (!isTypingRef.current) loadData();
    }, 3000);
    const unsubRemote = syncEngine.subscribeRemoteChanges(() => {
      if (!isTypingRef.current) loadData();
    });
    return () => {
      clearInterval(iv);
      unsubRemote();
    };
  }, [currentDate]);

  const handleUserTyping = () => {
    isTypingRef.current = true;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
    }, 2000);
  };

  const saveSheetData = (partial: Partial<DaySheetData>) => {
    handleUserTyping();
    const now = Date.now();
    const patchWithTs: Partial<DaySheetData> = {
      ...partial,
      ...(partial.notes !== undefined ? { notesUpdatedAt: now } : {}),
    };
    const updated: DaySheetData = { ...sheetData, ...patchWithTs };
    setSheetData(updated);

    if (dbSaveTimeoutRef.current) clearTimeout(dbSaveTimeoutRef.current);
    dbSaveTimeoutRef.current = setTimeout(async () => {
      await mergeDayUpdate(currentDate, existing => ({
        freeHours: existing.freeHours ?? freeHours,
        sheetData: patchWithTs,
        updatedAt: Date.now(),
      }));
      syncEngine.notifyLocalMutation();
    }, 350);
  };

  const handleUpdateScheduleHour = (hour: string, text: string) => {
    const sched = { ...(sheetData.schedule || {}), [hour]: text };
    saveSheetData({ schedule: sched });
  };

  const handleClearScheduleHour = (hour: string) => {
    const sched = { ...(sheetData.schedule || {}) };
    delete sched[hour];
    saveSheetData({ schedule: sched });
  };

  const handleToggleWater = (glassIndex: number) => {
    const newCount = sheetData.waterGlasses === glassIndex ? glassIndex - 1 : glassIndex;
    saveSheetData({ waterGlasses: Math.max(0, newCount) });
  };

  const handleUpdateTaskTime = async (taskId: string, minutes: number) => {
    await db.tasks.update(taskId, {
      estimatedMinutes: minutes,
      updatedAt: Date.now(),
      synced: 0,
    });
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, estimatedMinutes: minutes } : t));
    syncEngine.notifyLocalMutation();
  };

  const handleUpdateTaskPriority = async (taskId: string, priority: PriorityLevel) => {
    await db.tasks.update(taskId, {
      priority,
      updatedAt: Date.now(),
      synced: 0,
    });
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, priority } : t));
    syncEngine.notifyLocalMutation();
  };

  const handleToggleTask = async (task: Task) => {
    const nextCompleted = !task.isCompleted;
    await db.tasks.update(task.id, {
      isCompleted: nextCompleted,
      completedAt: nextCompleted ? Date.now() : null,
      updatedAt: Date.now(),
      synced: 0,
    });
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, isCompleted: nextCompleted } : t));
    syncEngine.notifyLocalMutation();
  };

  const handleDeleteTask = async (taskId: string) => {
    await db.tasks.update(taskId, {
      deleted: true,
      updatedAt: Date.now(),
      synced: 0,
    });
    setTasks(prev => prev.filter(t => t.id !== taskId));
    syncEngine.notifyLocalMutation();
  };

  const handleMoveTask = async (taskId: string, direction: 'up' | 'down') => {
    const list = [...tasks];
    const idx = list.findIndex(t => t.id === taskId);
    if (idx < 0) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === list.length - 1) return;

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;

    const now = Date.now();
    const updated = list.map((item, i) => ({ ...item, order: i, updatedAt: now, synced: 0 }));
    setTasks(updated);

    await db.transaction('rw', db.tasks, async () => {
      for (const item of updated) {
        await db.tasks.update(item.id, { order: item.order, updatedAt: item.updatedAt, synced: 0 });
      }
    });
    syncEngine.notifyLocalMutation();
  };

  const handleUpdateFreeHours = async (val: number) => {
    const hours = Math.max(1, Math.min(24, Math.round(val * 10) / 10));
    setFreeHours(hours);
    await mergeDayUpdate(currentDate, () => ({ freeHours: hours }));
    syncEngine.notifyLocalMutation();
  };

  const createQuickTask = async (
    title: string,
    estimatedMinutes: number,
    priority: PriorityLevel,
    opts: { mustDo?: boolean; tags?: string[]; icon?: string }
  ) => {
    if (!title.trim()) return;

    if (opts.mustDo) {
      const existingMustDos = tasks.filter(t => t.mustDo && !t.deleted);
      if (existingMustDos.length >= 3) {
        alert('Max 3 Must-Do goals allowed per day. Focus on your top 3 non-negotiables.');
        return;
      }
    }

    const now = Date.now();
    const defaultSec = pickDefaultSection(sections)?.id || 'default-sec-1';

    const newTask: Task = {
      id: crypto.randomUUID(),
      date: currentDate,
      sectionId: defaultSec,
      title: title.trim(),
      description: '',
      strategy: '',
      doneMeans: 'Finished as planned',
      estimatedMinutes,
      priority,
      mustDo: !!opts.mustDo,
      tags: opts.tags || [],
      icon: opts.icon || (opts.mustDo ? '⭐' : opts.tags?.includes('call') ? '📞' : opts.tags?.includes('errand') ? '🏃' : '📌'),
      textColor: '',
      isCompleted: false,
      completedAt: null,
      order: tasks.length,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      isSample: false,
      synced: 0,
    };

    await db.tasks.put(newTask);
    setTasks(prev => [...prev, newTask]);
    syncEngine.notifyLocalMutation();
  };

  const shiftDate = (days: number) => {
    const [y, m, d] = currentDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    date.setUTCDate(date.getUTCDate() + days);
    onChangeDate(date.toISOString().split('T')[0]);
  };

  const dayOfWeekName = useMemo(() => {
    try {
      const [y, m, d] = currentDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
    } catch {
      return 'TODAY';
    }
  }, [currentDate]);

  const todayStr = useMemo(() => new Date().toLocaleDateString('en-CA'), []);
  const isToday = currentDate === todayStr;

  const filteredTasks = useMemo(() => {
    if (!selectedTag) return tasks;
    return tasks.filter(t => t.tags?.includes(selectedTag));
  }, [tasks, selectedTag]);

  const goalTasks = useMemo(() => filteredTasks.filter(t => t.mustDo), [filteredTasks]);
  const callTasks = useMemo(() => filteredTasks.filter(t => !t.mustDo && (t.tags?.includes('call') || t.title.toLowerCase().includes('call'))), [filteredTasks]);
  const errandTasks = useMemo(() => filteredTasks.filter(t => !t.mustDo && (t.tags?.includes('errand') || t.title.toLowerCase().includes('errand') || t.title.toLowerCase().includes('buy'))), [filteredTasks]);
  const todoTasks = useMemo(() => filteredTasks.filter(t => !t.mustDo && !callTasks.includes(t) && !errandTasks.includes(t)), [filteredTasks, callTasks, errandTasks]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    tasks.forEach(t => t.tags?.forEach(tag => set.add(tag)));
    return Array.from(set);
  }, [tasks]);

  const totalEstimatedMins = useMemo(() => tasks.reduce((s, t) => s + (t.estimatedMinutes || 0), 0), [tasks]);
  const totalPlannedHrs = Math.round((totalEstimatedMins / 60) * 10) / 10;
  const isOverBudget = totalPlannedHrs > freeHours;
  const conflictAnalysis = useMemo(() => detectScheduleConflicts(tasks, freeHours), [tasks, freeHours]);

  const boxHeaderStyle: React.CSSProperties = {
    background: 'var(--surface-2)',
    color: 'var(--text-primary)',
    padding: 'var(--space-2) var(--space-3)',
    fontSize: 'var(--text-xs)',
    fontWeight: 700,
    letterSpacing: '0.1em',
    textAlign: 'center',
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 'var(--space-2)',
  };

  const renderTaskItem = (t: Task) => {
    const sec = sections.find(s => s.id === t.sectionId);
    const isThisTimerActive = activeTimer?.taskId === t.id;

    return (
      <div
        key={t.id}
        style={{
          background: 'var(--surface-2)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-3)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              onClick={event => { void withActionFeedback('Reordering task', () => handleMoveTask(t.id, 'up'), event.currentTarget); }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, lineHeight: 1 }}
              title="Move Up"
              aria-label="Move task up"
            >
              <ChevronUp size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={event => { void withActionFeedback('Reordering task', () => handleMoveTask(t.id, 'down'), event.currentTarget); }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2, lineHeight: 1 }}
              title="Move Down"
              aria-label="Move task down"
            >
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={event => { void withActionFeedback(t.isCompleted ? 'Updating task' : 'Completing task', () => handleToggleTask(t), event.currentTarget); }}
            style={{
              background: 'none',
              border: 'none',
              padding: 'var(--space-1)',
              cursor: 'pointer',
              color: t.isCompleted ? 'var(--accent)' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0,
            }}
            aria-label={t.isCompleted ? 'Mark incomplete' : 'Mark complete'}
          >
            {t.isCompleted ? <CheckSquare size={18} aria-hidden="true" /> : <Square size={18} aria-hidden="true" />}
          </button>

          <span
            onClick={() => onOpenTaskModal(t)}
            style={{
              flex: 1,
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: t.isCompleted ? 'var(--text-muted)' : (t.textColor && t.textColor.toLowerCase() !== '#ffffff' && t.textColor.toLowerCase() !== '#000000' ? t.textColor : 'var(--text-primary)'),
              textDecoration: t.isCompleted ? 'line-through' : 'none',
              cursor: 'pointer',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={t.title}
          >
            {t.icon && <span style={{ marginRight: 4 }}>{t.icon}</span>}
            {t.title}
          </span>

          {(t.strategy || t.doneMeans) && (
            <span
              onClick={() => onOpenTaskModal(t)}
              className="v-status-badge"
              style={{ cursor: 'pointer', background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)', flexShrink: 0 }}
              title="Has Strategy / Done criteria"
            >
              🎯 Plan
            </span>
          )}

          {sec && (
            <span className="v-status-badge" style={{ flexShrink: 0 }}>
              {sec.icon} {sec.name}
            </span>
          )}

          {conflictAnalysis.conflictingTaskIds.has(t.id) && (
            <span
              onClick={() => setShowConflictModal(true)}
              className="v-status-badge"
              style={{
                background: 'var(--warning-muted)',
                borderColor: 'var(--warning-border)',
                color: 'var(--warning)',
                cursor: 'pointer',
                fontWeight: 600,
                flexShrink: 0,
              }}
              title="Time overlap detected with another scheduled task. Click to resolve."
            >
              <AlertTriangle size={12} aria-hidden="true" />
              Overlap
            </span>
          )}

          {isToday && (
            <button
              type="button"
              onClick={() => {
                if (isThisTimerActive) {
                  if (isTimerRunning) pauseTimer();
                  else resumeTimer();
                } else {
                  startTimer(t.id, t.title, sec?.color);
                }
              }}
              className={`v-circle-btn${isThisTimerActive ? ' v-pill-btn-primary' : ''}`}
              style={{ minWidth: 'var(--tap-min)', minHeight: 'var(--tap-min)' }}
              title={isThisTimerActive ? (isTimerRunning ? 'Pause timer' : 'Resume timer') : 'Start timer'}
              aria-label={isThisTimerActive ? (isTimerRunning ? 'Pause timer' : 'Resume timer') : 'Start timer'}
            >
              {isThisTimerActive && isTimerRunning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            </button>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => onOpenTaskModal(t)}
              className="v-circle-btn"
              style={{ minWidth: 'var(--tap-min)', minHeight: 'var(--tap-min)' }}
              title="Edit Task Strategy"
              aria-label="Edit task"
            >
              <Edit2 size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={event => { void withActionFeedback('Deleting task', () => handleDeleteTask(t.id), event.currentTarget); }}
              className="v-circle-btn"
              style={{ minWidth: 'var(--tap-min)', minHeight: 'var(--tap-min)', color: 'var(--danger)' }}
              title="Delete Task"
              aria-label="Delete task"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Bottom inline time & priority selectors */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-2)',
            paddingTop: 'var(--space-2)',
            borderTop: '1px solid var(--border)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
            <Clock size={12} color="var(--text-muted)" aria-hidden="true" />
            {QUICK_TIMES.map(mins => {
              const isSelected = t.estimatedMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={event => { void withActionFeedback('Updating task time', () => handleUpdateTaskTime(t.id, mins), event.currentTarget); }}
                  style={{
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    padding: '4px 8px',
                    minHeight: 'var(--tap-min)',
                    borderRadius: 'var(--radius-sm)',
                    border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: isSelected ? 'var(--accent)' : 'var(--surface)',
                    color: isSelected ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                  title={`Set duration to ${mins}m`}
                >
                  {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
            {(['High', 'Medium', 'Low'] as PriorityLevel[]).map(lvl => {
              const label = lvl === 'High' ? 'Hard' : lvl;
              const isSelected = t.priority === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={event => { void withActionFeedback('Updating task priority', () => handleUpdateTaskPriority(t.id, lvl), event.currentTarget); }}
                  style={{
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    padding: '4px 8px',
                    minHeight: 'var(--tap-min)',
                    borderRadius: 'var(--radius-sm)',
                    border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: isSelected ? (lvl === 'High' ? 'var(--accent)' : 'var(--accent-muted)') : 'var(--surface)',
                    color: isSelected ? (lvl === 'High' ? 'var(--accent-contrast)' : 'var(--accent)') : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                  title={`Set difficulty to ${label}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', paddingBottom: 'var(--safe-bottom)' }}>
      {/* ── 1. PLANNER SHEET HEADER ── */}
      <div
        style={{
          borderBottom: '2px solid var(--border-strong)',
          paddingBottom: 'var(--space-3)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 'var(--space-4)',
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.1em', color: 'var(--text-muted)', marginBottom: 'var(--space-2)' }}>
            DATE
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <button type="button" onClick={() => shiftDate(-1)} className="v-circle-btn" aria-label="Previous Day">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>

            <div className="v-input" style={{ width: 'auto', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <Calendar size={15} color="var(--text-muted)" aria-hidden="true" />
              <input
                type="date"
                value={currentDate}
                onChange={e => onChangeDate(e.target.value)}
                aria-label="Select planner date"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <button type="button" onClick={() => shiftDate(1)} className="v-circle-btn" aria-label="Next Day">
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <h2
            style={{
              fontSize: isPhone ? 'var(--text-2xl)' : 'var(--text-3xl)',
              fontWeight: 700,
              letterSpacing: '0.04em',
              margin: 0,
              lineHeight: 'var(--leading-tight)',
              color: 'var(--text-primary)',
              textTransform: 'uppercase',
            }}
          >
            {dayOfWeekName}
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--text-xs)', color: isOverBudget ? 'var(--danger)' : 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              Planned: <strong>{totalPlannedHrs}h</strong>
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-pill)', padding: '2px var(--space-2)' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Budget:</span>
              <button
                type="button"
                onClick={event => { void withActionFeedback('Updating available hours', () => handleUpdateFreeHours(freeHours - 0.5), event.currentTarget); }}
                style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', minWidth: 'var(--tap-min)', minHeight: 'var(--tap-min)', fontWeight: 700 }}
                title="Decrease budget by 0.5h"
                aria-label="Decrease budget"
              >
                -
              </button>
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                {freeHours}h
              </span>
              <button
                type="button"
                onClick={event => { void withActionFeedback('Updating available hours', () => handleUpdateFreeHours(freeHours + 0.5), event.currentTarget); }}
                style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', minWidth: 'var(--tap-min)', minHeight: 'var(--tap-min)', fontWeight: 700 }}
                title="Increase budget by 0.5h"
                aria-label="Increase budget"
              >
                +
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <div className="v-budget-bar" style={{ width: 140, height: 6 }}>
              <div
                className="v-budget-bar-fill"
                style={{
                  width: '100%',
                  transform: `scaleX(${Math.min(1, totalPlannedHrs / (freeHours || 1))})`,
                  background: isOverBudget ? 'var(--danger)' : 'var(--accent)',
                }}
              />
            </div>
            {isOverBudget && (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--danger)', fontWeight: 700 }}>
                ⚠ OVER
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Schedule Conflicts Banner */}
      {conflictAnalysis.hasConflicts && (
        <div
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--warning-muted)',
            borderColor: 'var(--warning-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <AlertTriangle size={18} color="var(--warning)" style={{ flexShrink: 0 }} aria-hidden="true" />
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-primary)' }}>
              <strong>
                {conflictAnalysis.timeCollisions.length > 0
                  ? `${conflictAnalysis.timeCollisions.length} Time Overlap${conflictAnalysis.timeCollisions.length > 1 ? 's' : ''}`
                  : ''}
              </strong>
              {conflictAnalysis.timeCollisions.length > 0 && conflictAnalysis.isOverBudget ? ' · ' : ''}
              <strong>
                {conflictAnalysis.isOverBudget
                  ? `${Math.round(conflictAnalysis.budgetOverflowMinutes / 6) / 10}h Over Focus Budget`
                  : ''}
              </strong>
              <span style={{ color: 'var(--text-secondary)', marginLeft: 'var(--space-2)' }}>
                Schedule collisions detected on today&apos;s timeline.
              </span>
            </div>
          </div>
          <button type="button" onClick={() => setShowConflictModal(true)} className="v-pill-btn v-pill-btn-primary">
            <Sparkles size={14} aria-hidden="true" />
            <span>Auto-Resolve Conflicts with AI</span>
          </button>
        </div>
      )}

      {/* Unfinished Tasks Rollover Banner */}
      {prevUnfinished.length > 0 && (
        <div
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--accent-muted)',
            borderColor: 'var(--accent-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Clock size={16} color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
              You have <strong style={{ color: 'var(--text-primary)' }}>{prevUnfinished.length}</strong> unfinished tasks from {prevDate}.
            </div>
          </div>
          <button type="button" onClick={() => onOpenAutoPlan(prevDate, prevUnfinished)} className="v-pill-btn v-pill-btn-primary">
            Review &amp; Rollover →
          </button>
        </div>
      )}

      {/* Yesterday's Change Reflection Banner */}
      {yesterdayReflection && (
        <div
          className="v-card"
          style={{
            padding: 'var(--space-3) var(--space-4)',
            background: 'var(--surface-2)',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-3)',
          }}
        >
          <Sparkles size={16} color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>One Change Promised Yesterday:</strong> {yesterdayReflection}
          </div>
        </div>
      )}

      {/* Tag Filter Bar */}
      {allTags.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', overflowX: 'auto', paddingBottom: 'var(--space-1)' }}>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <TagIcon size={12} aria-hidden="true" /> Filter:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTag(null)}
            className={`v-pill-btn${!selectedTag ? ' v-pill-btn-primary' : ''}`}
            style={{ fontSize: 'var(--text-xs)' }}
          >
            All ({tasks.length})
          </button>
          {allTags.map(tag => {
            const count = tasks.filter(t => t.tags?.includes(tag)).length;
            const isSel = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(isSel ? null : tag)}
                className={`v-pill-btn${isSel ? ' v-pill-btn-primary' : ''}`}
                style={{ fontSize: 'var(--text-xs)' }}
              >
                #{tag} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* ── 2. THREE-COLUMN DAILY PLANNER SHEET GRID ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isPhone ? '1fr' : '1.1fr 1.3fr 1fr',
          gap: 'var(--space-4)',
          alignItems: 'start',
        }}
      >
        {/* COLUMN 1: NOTES & TODAY'S SCHEDULE */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>NOTES</div>
            <div style={{ padding: 'var(--space-3) var(--space-4)', background: 'var(--surface)' }}>
              <textarea
                value={sheetData.notes || ''}
                onChange={e => saveSheetData({ notes: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="Write reminders, priorities, focus rules..."
                rows={5}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: 'var(--text-sm)',
                  lineHeight: '24px',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  backgroundImage: 'repeating-linear-gradient(transparent, transparent 23px, var(--border) 23px, var(--border) 24px)',
                }}
              />
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>TODAY&apos;S SCHEDULE</div>
            <div style={{ padding: 'var(--space-2) var(--space-3)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              {SCHEDULE_HOURS.map(hour => {
                const val = (sheetData.schedule && sheetData.schedule[hour]) || '';
                return (
                  <div
                    key={hour}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)',
                      borderBottom: '1px solid var(--border)',
                      minHeight: 'var(--tap-min)',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-muted)',
                        width: 66,
                        flexShrink: 0,
                        textAlign: 'right',
                      }}
                    >
                      {hour}
                    </span>
                    <input
                      type="text"
                      value={val}
                      onChange={e => handleUpdateScheduleHour(hour, e.target.value)}
                      onFocus={handleUserTyping}
                      placeholder="—"
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-primary)',
                        fontSize: 'var(--text-sm)',
                        padding: 'var(--space-1)',
                      }}
                    />
                    {val && (
                      <button
                        type="button"
                        onClick={() => handleClearScheduleHour(hour)}
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 'var(--space-1)' }}
                        title="Clear slot"
                        aria-label={`Clear ${hour}`}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* COLUMN 2: GOALS, CALLS, ERRANDS, TO DO */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <Star size={14} style={{ color: 'var(--accent)', fill: 'var(--accent)' }} aria-hidden="true" />
              <span>GOALS (TOP 3)</span>
            </div>

            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {goalTasks.length === 0 ? (
                <div style={{ padding: 'var(--space-2) 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center' }}>
                  No top goals set for today (max 3)
                </div>
              ) : (
                <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {goalTasks.map(t => renderTaskItem(t))}
                </div>
              )}

              {goalTasks.length < 3 && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    void withActionFeedback('Adding goal', async () => {
                      await createQuickTask(newGoalTitle, newGoalTime, newGoalPriority, { mustDo: true });
                      setNewGoalTitle('');
                    }, e.currentTarget);
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--space-2)',
                    marginTop: 'var(--space-1)',
                    borderTop: '1px dashed var(--border-strong)',
                    paddingTop: 'var(--space-2)',
                  }}
                >
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <input
                      type="text"
                      value={newGoalTitle}
                      onChange={e => setNewGoalTitle(e.target.value)}
                      onFocus={handleUserTyping}
                      placeholder="+ Add Must-Do Goal..."
                      className="v-input"
                      style={{ flex: 1 }}
                    />
                    <button type="submit" disabled={!newGoalTitle.trim()} className="v-pill-btn v-pill-btn-primary">
                      Add
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
                      {QUICK_TIMES.slice(0, 4).map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setNewGoalTime(m)}
                          style={{
                            fontSize: 'var(--text-xs)',
                            padding: '4px 8px',
                            borderRadius: 'var(--radius-sm)',
                            border: newGoalTime === m ? '1px solid var(--accent)' : '1px solid var(--border)',
                            background: newGoalTime === m ? 'var(--accent)' : 'var(--surface-2)',
                            color: newGoalTime === m ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          {m}m
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
                      {(['High', 'Medium', 'Low'] as PriorityLevel[]).map(lvl => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setNewGoalPriority(lvl)}
                          style={{
                            fontSize: 'var(--text-xs)',
                            padding: '4px 8px',
                            borderRadius: 'var(--radius-sm)',
                            border: newGoalPriority === lvl ? '1px solid var(--accent)' : '1px solid var(--border)',
                            background: newGoalPriority === lvl ? 'var(--accent)' : 'var(--surface-2)',
                            color: newGoalPriority === lvl ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          {lvl === 'High' ? 'Hard' : lvl}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <Phone size={14} aria-hidden="true" />
              <span>NEED TO CALL</span>
            </div>

            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {callTasks.map(t => renderTaskItem(t))}

              <form
                onSubmit={e => {
                  e.preventDefault();
                  void withActionFeedback('Adding call', async () => {
                    await createQuickTask(newCallTitle, newCallTime, 'Medium', { tags: ['call'], icon: '📞' });
                    setNewCallTitle('');
                  }, e.currentTarget);
                }}
                style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-1)', borderTop: '1px dashed var(--border-strong)', paddingTop: 'var(--space-2)' }}
              >
                <input
                  type="text"
                  value={newCallTitle}
                  onChange={e => setNewCallTitle(e.target.value)}
                  onFocus={handleUserTyping}
                  placeholder="+ Add person to call..."
                  className="v-input"
                  style={{ flex: 1 }}
                />
                <button type="submit" disabled={!newCallTitle.trim()} className="v-circle-btn" aria-label="Add call">
                  <Plus size={16} aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <ShoppingBag size={14} aria-hidden="true" />
              <span>ERRANDS TO RUN</span>
            </div>

            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {errandTasks.map(t => renderTaskItem(t))}

              <form
                onSubmit={e => {
                  e.preventDefault();
                  void withActionFeedback('Adding errand', async () => {
                    await createQuickTask(newErrandTitle, newErrandTime, 'Medium', { tags: ['errand'], icon: '🏃' });
                    setNewErrandTitle('');
                  }, e.currentTarget);
                }}
                style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-1)', borderTop: '1px dashed var(--border-strong)', paddingTop: 'var(--space-2)' }}
              >
                <input
                  type="text"
                  value={newErrandTitle}
                  onChange={e => setNewErrandTitle(e.target.value)}
                  onFocus={handleUserTyping}
                  placeholder="+ Add errand to run..."
                  className="v-input"
                  style={{ flex: 1 }}
                />
                <button type="submit" disabled={!newErrandTitle.trim()} className="v-circle-btn" aria-label="Add errand">
                  <Plus size={16} aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <ListTodo size={14} aria-hidden="true" />
              <span>TO DO</span>
            </div>

            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {todoTasks.length === 0 ? (
                <div style={{ padding: 'var(--space-3) 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontStyle: 'italic', textAlign: 'center' }}>
                  No tasks on to-do list. Add below or configure details.
                </div>
              ) : (
                <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {todoTasks.map(t => renderTaskItem(t))}
                </div>
              )}

              <form
                onSubmit={e => {
                  e.preventDefault();
                  void withActionFeedback('Adding task', async () => {
                    await createQuickTask(newTodoTitle, newTodoTime, newTodoPriority, {});
                    setNewTodoTitle('');
                  }, e.currentTarget);
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-2)',
                  marginTop: 'var(--space-1)',
                  borderTop: '1px dashed var(--border-strong)',
                  paddingTop: 'var(--space-3)',
                }}
              >
                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <input
                    type="text"
                    value={newTodoTitle}
                    onChange={e => setNewTodoTitle(e.target.value)}
                    onFocus={handleUserTyping}
                    placeholder="+ Add new task to daily to-do..."
                    className="v-input"
                    style={{ flex: 1 }}
                  />
                  <button type="submit" disabled={!newTodoTitle.trim()} className="v-pill-btn v-pill-btn-primary">
                    Add
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Time:</span>
                    {QUICK_TIMES.map(m => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setNewTodoTime(m)}
                        style={{
                          fontSize: 'var(--text-xs)',
                          fontWeight: 600,
                          padding: '4px 8px',
                          borderRadius: 'var(--radius-sm)',
                          border: newTodoTime === m ? '1px solid var(--accent)' : '1px solid var(--border)',
                          background: newTodoTime === m ? 'var(--accent)' : 'var(--surface-2)',
                          color: newTodoTime === m ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        {m >= 60 ? `${m / 60}h` : `${m}m`}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Difficulty:</span>
                    {(['High', 'Medium', 'Low'] as PriorityLevel[]).map(lvl => {
                      const label = lvl === 'High' ? 'Hard' : lvl;
                      const isSelected = newTodoPriority === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setNewTodoPriority(lvl)}
                          style={{
                            fontSize: 'var(--text-xs)',
                            fontWeight: 600,
                            padding: '4px 8px',
                            borderRadius: 'var(--radius-sm)',
                            border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                            background: isSelected ? (lvl === 'High' ? 'var(--accent)' : 'var(--accent-muted)') : 'var(--surface-2)',
                            color: isSelected ? (lvl === 'High' ? 'var(--accent-contrast)' : 'var(--accent)') : 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>

        {/* COLUMN 3: MEALS, WATER & EXERCISE */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <Coffee size={14} aria-hidden="true" />
              <span>BREAKFAST</span>
            </div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)' }}>
              <input
                type="text"
                value={sheetData.breakfast || ''}
                onChange={e => saveSheetData({ breakfast: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="e.g. Eggs, toast & avocado"
                className="v-input"
                style={{ border: 'none', padding: 0, minHeight: 'var(--tap-min)' }}
              />
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>
              <Utensils size={14} aria-hidden="true" />
              <span>LUNCH</span>
            </div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)' }}>
              <input
                type="text"
                value={sheetData.lunch || ''}
                onChange={e => saveSheetData({ lunch: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="e.g. Chicken bowl & salad"
                className="v-input"
                style={{ border: 'none', padding: 0, minHeight: 'var(--tap-min)' }}
              />
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>DINNER</div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)' }}>
              <input
                type="text"
                value={sheetData.dinner || ''}
                onChange={e => saveSheetData({ dinner: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="e.g. Grilled salmon & rice"
                className="v-input"
                style={{ border: 'none', padding: 0, minHeight: 'var(--tap-min)' }}
              />
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>SNACKS</div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)' }}>
              <input
                type="text"
                value={sheetData.snacks || ''}
                onChange={e => saveSheetData({ snacks: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="e.g. Protein shake, fruit"
                className="v-input"
                style={{ border: 'none', padding: 0, minHeight: 'var(--tap-min)' }}
              />
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>WATER ({sheetData.waterGlasses || 0}/10)</div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)', display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 'var(--space-2)' }}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(num => {
                const isFilled = (sheetData.waterGlasses || 0) >= num;
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleToggleWater(num)}
                    style={{
                      height: 44,
                      clipPath: 'polygon(10% 0%, 90% 0%, 80% 100%, 20% 100%)',
                      borderRadius: '2px 2px 4px 4px',
                      border: `1.5px solid ${isFilled ? 'var(--accent)' : 'var(--border-strong)'}`,
                      background: isFilled ? 'var(--accent)' : 'var(--surface-2)',
                      color: isFilled ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'transform var(--dur-press) var(--ease-out)',
                    }}
                    title={`Glass ${num} - click to toggle`}
                    aria-label={`Water glass ${num}`}
                    aria-pressed={isFilled}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="v-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={boxHeaderStyle}>EXERCISE</div>
            <div style={{ padding: 'var(--space-3)', background: 'var(--surface)' }}>
              <textarea
                value={sheetData.exercise || ''}
                onChange={e => saveSheetData({ exercise: e.target.value })}
                onFocus={handleUserTyping}
                placeholder="e.g. 45 min strength training or 5k run"
                rows={2}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontSize: 'var(--text-sm)',
                  resize: 'vertical',
                  fontFamily: 'inherit',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <ScheduleConflictModal
        isOpen={showConflictModal}
        onClose={() => setShowConflictModal(false)}
        tasks={tasks}
        freeHours={freeHours}
        onApplied={updated => setTasks(updated)}
      />
    </div>
  );
}