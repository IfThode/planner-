'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import {
  calculateTimeSlotMinutes,
  resolveTaskDurationMinutes,
} from '@/lib/tasks/taskFormUtils';
import {
  Tag, Plus, Trash2, Edit2, Check, ChevronDown, ChevronUp,
  Clock, Calendar, FileText, Layers, X, Save
} from 'lucide-react';
import type { Task, Section, PriorityLevel, TaskStatus } from '@/types';

interface CategoryScreenProps {
  currentDate: string;
  onChangeDate?: (date: string) => void;
  isPhone: boolean;
  focusTaskId?: string | null;
  onClearFocus?: () => void;
}

const PRIORITY_COLORS: Record<PriorityLevel, string> = {
  Low: 'var(--text-muted)',
  Medium: 'var(--text-secondary)',
  High: 'var(--text-primary)',
};

const STATUS_COLORS: Record<TaskStatus, string> = {
  not_started: 'var(--text-muted)',
  in_progress: 'var(--accent)',
  completed: 'var(--success)',
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  completed: 'Completed',
};

function formatTime12(t?: string): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

interface EditState {
  title: string;
  description: string;
  strategy: string;
  doneMeans: string;
  result: string;
  startTime: string;
  endTime: string;
  scheduledMinutes: string;
  priority: PriorityLevel;
  status: TaskStatus;
  deadline: string;
  actualMinutes: string;
}

function getDefaultEdit(task: Task): EditState {
  const existingDuration = task.scheduledMinutes || task.estimatedMinutes;
  return {
    title: task.title,
    description: task.description || '',
    strategy: task.strategy || '',
    doneMeans: task.doneMeans || '',
    result: task.result || '',
    startTime: task.startTime || '',
    endTime: task.endTime || '',
    scheduledMinutes: existingDuration ? String(existingDuration) : '',
    priority: task.priority,
    status: task.status || 'not_started',
    deadline: task.deadline || '',
    actualMinutes: task.actualMinutes !== undefined ? String(task.actualMinutes) : '',
  };
}

export function CategoryScreen({ currentDate, onChangeDate, isPhone, focusTaskId, onClearFocus }: CategoryScreenProps) {
  const [selectedDate, setSelectedDate] = useState<string>(currentDate);
  const [viewMode, setViewMode] = useState<'day' | 'all'>('day');
  const [sections, setSections] = useState<Section[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(new Set());
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState | null>(null);

  useEffect(() => {
    setSelectedDate(currentDate);
  }, [currentDate]);

  const shiftDate = (days: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    date.setUTCDate(date.getUTCDate() + days);
    const nextDate = date.toISOString().split('T')[0];
    setSelectedDate(nextDate);
    onChangeDate?.(nextDate);
  };

  const setDateExplicit = (newDate: string) => {
    if (!newDate) return;
    setSelectedDate(newDate);
    onChangeDate?.(newDate);
  };

  const dayName = useMemo(() => {
    try {
      const [y, m, d] = selectedDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
    } catch {
      return 'TODAY';
    }
  }, [selectedDate]);

  const todayStr = useMemo(() => new Date().toLocaleDateString('en-CA'), []);
  const isSelectedToday = selectedDate === todayStr;

  const [addingTaskSectionId, setAddingTaskSectionId] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState('30');
  const [newTaskPriority, setNewTaskPriority] = useState<PriorityLevel>('Medium');

  const [showNewSection, setShowNewSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionIcon, setNewSectionIcon] = useState('📁');
  const [newSectionColor, setNewSectionColor] = useState('#3E593B');

  const ICON_OPTIONS = ['📁', '⚡', '📚', '🏃', '🌙', '🎮', '💡', '🔬', '🎨', '🏋️', '💰', '🔧'];
  const COLOR_OPTIONS = ['#3E593B', '#4F6B4B', '#64815F', '#2F472D', '#466642', '#263B24', '#525E53', '#3A463B', '#182019', '#7D9779'];

  const load = async () => {
    const secs = await db.sections.filter(s => !s.deleted).toArray();
    secs.sort((a, b) => a.order - b.order);
    setSections(secs);

    const tasks = await db.tasks.filter(t => !t.deleted).toArray();
    setAllTasks(tasks);
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 3000);
    const unsub = syncEngine.subscribe(() => load());
    return () => { clearInterval(interval); unsub(); };
  }, []);

  useEffect(() => {
    if (!focusTaskId || allTasks.length === 0) return;
    const task = allTasks.find(t => t.id === focusTaskId);
    if (!task) return;
    if (task.date && task.date !== selectedDate) {
      setSelectedDate(task.date);
      onChangeDate?.(task.date);
    }
    setExpandedSections(prev => new Set([...prev, task.sectionId]));
    setExpandedTasks(prev => new Set([...prev, focusTaskId]));
    onClearFocus?.();
  }, [focusTaskId, allTasks, selectedDate, onChangeDate, onClearFocus]);

  const tasksBySection = useMemo(() => {
    const map: Record<string, Task[]> = {};
    for (const sec of sections) {
      map[sec.id] = allTasks
        .filter(t => t.sectionId === sec.id && (viewMode === 'all' || (t.date || currentDate) === selectedDate))
        .sort((a, b) => a.order - b.order);
    }
    return map;
  }, [sections, allTasks, selectedDate, viewMode, currentDate]);

  const toggleSection = (sectionId: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      next.has(sectionId) ? next.delete(sectionId) : next.add(sectionId);
      return next;
    });
  };

  const toggleTask = (taskId: string) => {
    setExpandedTasks(prev => {
      const next = new Set(prev);
      next.has(taskId) ? next.delete(taskId) : next.add(taskId);
      return next;
    });
  };

  const startEditing = (task: Task) => {
    setEditingTaskId(task.id);
    setEditState(getDefaultEdit(task));
  };

  const cancelEditing = () => {
    setEditingTaskId(null);
    setEditState(null);
  };

  const saveTask = async (task: Task) => {
    if (!editState) return;
    const resolvedMins = resolveTaskDurationMinutes({
      startTime: editState.startTime,
      endTime: editState.endTime,
      explicitMinutes: editState.scheduledMinutes,
      existingMinutes: task.scheduledMinutes || task.estimatedMinutes,
      fallbackMinutes: 25,
    });

    await db.tasks.update(task.id, {
      title: editState.title.trim() || task.title,
      description: editState.description,
      strategy: editState.strategy,
      doneMeans: editState.doneMeans,
      result: editState.result,
      startTime: editState.startTime || undefined,
      endTime: editState.endTime || undefined,
      scheduledMinutes: resolvedMins,
      estimatedMinutes: resolvedMins,
      actualMinutes: editState.actualMinutes ? parseInt(editState.actualMinutes, 10) : undefined,
      priority: editState.priority,
      status: editState.status,
      deadline: editState.deadline || undefined,
      updatedAt: Date.now(),
      synced: 0,
    });
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-updated', { detail: task }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-updated', { detail: task }));
    }
    setEditingTaskId(null);
    setEditState(null);
    load();
  };

  const deleteTask = async (taskId: string) => {
    if (!window.confirm('Delete this task? This cannot be undone.')) return;
    setAllTasks(prev => prev.filter(t => t.id !== taskId));
    await db.tasks.update(taskId, { deleted: true, updatedAt: Date.now(), synced: 0 });
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-deleted', { detail: taskId }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-deleted', { detail: taskId }));
    }
    load();
  };

  const toggleComplete = async (task: Task) => {
    const next = !task.isCompleted;
    setAllTasks(prev => prev.map(t => t.id === task.id ? {
      ...t,
      isCompleted: next,
      completedAt: next ? Date.now() : null,
      status: next ? 'completed' : 'not_started',
    } : t));

    await db.tasks.update(task.id, {
      isCompleted: next,
      completedAt: next ? Date.now() : null,
      status: next ? 'completed' : 'not_started',
      updatedAt: Date.now(),
      synced: 0,
    });
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-updated', { detail: { ...task, isCompleted: next } }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-updated', { detail: { ...task, isCompleted: next } }));
    }
  };

  const handleCreateTaskInCategory = async (sectionId: string) => {
    if (!newTaskTitle.trim()) return;
    const now = Date.now();
    const mins = parseInt(newTaskMinutes) || 30;
    const newTask: Task = {
      id: crypto.randomUUID(),
      title: newTaskTitle.trim(),
      description: '',
      strategy: '',
      doneMeans: '',
      sectionId,
      date: selectedDate,
      priority: newTaskPriority,
      status: 'not_started',
      isCompleted: false,
      mustDo: false,
      tags: [],
      icon: '✓',
      estimatedMinutes: mins,
      scheduledMinutes: mins,
      order: (tasksBySection[sectionId] || []).length,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      isSample: false,
      synced: 0,
    };

    setAllTasks(prev => [...prev, newTask]);
    await db.tasks.put(newTask);
    syncEngine.notifyLocalMutation();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('samsspace:task-created', { detail: newTask }));
      window.dispatchEvent(new CustomEvent('nightplanner:task-created', { detail: newTask }));
    }
    setNewTaskTitle('');
    setNewTaskMinutes('30');
    setAddingTaskSectionId(null);
  };

  const addSection = async () => {
    if (!newSectionName.trim()) return;
    const now = Date.now();
    const newSec: Section = {
      id: crypto.randomUUID(),
      name: newSectionName.trim(),
      icon: newSectionIcon,
      color: newSectionColor,
      order: sections.length,
      dailyTargetMinutes: null,
      targetType: 'at least',
      updatedAt: now,
      deleted: false,
      isSample: false,
      synced: 0,
    };
    await db.sections.put(newSec);
    syncEngine.notifyLocalMutation();
    setNewSectionName('');
    setNewSectionIcon('📁');
    setShowNewSection(false);
    load();
  };

  const deleteSection = async (sectionId: string) => {
    if (!confirm('Delete this category? Tasks inside will be deleted too.')) return;
    await db.sections.update(sectionId, { deleted: true, updatedAt: Date.now(), synced: 0 });
    const allSecTasks = allTasks.filter(t => t.sectionId === sectionId);
    await Promise.all(allSecTasks.map(t => db.tasks.update(t.id, { deleted: true, updatedAt: Date.now(), synced: 0 })));
    syncEngine.notifyLocalMutation();
    load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', paddingBottom: 'var(--safe-bottom)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Tag size={20} color="var(--accent)" aria-hidden="true" />
          <span className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700 }}>
            Categories
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowNewSection(prev => !prev)}
          className="v-pill-btn v-pill-btn-primary"
        >
          <Plus size={16} aria-hidden="true" />
          <span>New Category</span>
        </button>
      </div>

      {/* ── Day Navigator Header ── */}
      <div
        className="v-card"
        style={{
          padding: 'var(--space-4)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              className="v-circle-btn"
              aria-label="Previous day"
              title="Previous day"
            >
              ‹
            </button>
            <div>
              <div
                className="font-bloody"
                style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700, letterSpacing: '0.04em', lineHeight: 'var(--leading-tight)' }}
              >
                {dayName}
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                {selectedDate}
              </div>
            </div>
            <button
              type="button"
              onClick={() => shiftDate(1)}
              className="v-circle-btn"
              aria-label="Next day"
              title="Next day"
            >
              ›
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginLeft: 'auto', flexWrap: 'wrap' }}>
            {!isSelectedToday && (
              <button type="button" onClick={() => setDateExplicit(todayStr)} className="v-pill-btn">
                Today
              </button>
            )}
            <input
              type="date"
              value={selectedDate}
              onChange={e => setDateExplicit(e.target.value)}
              className="v-input"
              style={{ width: 'auto' }}
              title="Select specific date"
              aria-label="Select specific date"
            />
            <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--surface-2)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)' }}>
              <button
                type="button"
                onClick={() => setViewMode('day')}
                className={`v-pill-btn${viewMode === 'day' ? ' v-pill-btn-primary' : ''}`}
                style={viewMode === 'day' ? undefined : { background: 'transparent', borderColor: 'transparent' }}
              >
                {dayName} Only
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`v-pill-btn${viewMode === 'all' ? ' v-pill-btn-primary' : ''}`}
                style={viewMode === 'all' ? undefined : { background: 'transparent', borderColor: 'transparent' }}
              >
                All Days
              </button>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Calendar size={14} color="var(--accent)" aria-hidden="true" />
          <span>
            {viewMode === 'day'
              ? `Categories are shared across days, displaying separate tasks for ${dayName} (${selectedDate}).`
              : 'Showing all tasks across all days in each category.'}
          </span>
        </div>
      </div>

      {/* New Category Form */}
      {showNewSection && (
        <div className="v-card" style={{ padding: 'var(--space-6)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.06em', marginBottom: 'var(--space-3)' }}>
            NEW CATEGORY
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <input
              type="text"
              value={newSectionName}
              onChange={e => setNewSectionName(e.target.value)}
              placeholder="Category name"
              className="v-input"
              autoFocus
            />
            <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>ICON</div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  {ICON_OPTIONS.map(icon => (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setNewSectionIcon(icon)}
                      style={{
                        width: 'var(--tap-min)',
                        height: 'var(--tap-min)',
                        fontSize: 'var(--text-lg)',
                        borderRadius: 'var(--radius-sm)',
                        border: newSectionIcon === icon ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: newSectionIcon === icon ? 'var(--accent-muted)' : 'var(--surface-2)',
                        cursor: 'pointer',
                      }}
                    >
                      {icon}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ minWidth: 160 }}>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>COLOR</div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  {COLOR_OPTIONS.map(color => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setNewSectionColor(color)}
                      aria-label={`Select color ${color}`}
                      style={{
                        width: 'var(--tap-min)', height: 'var(--tap-min)',
                        borderRadius: 'var(--radius-pill)',
                        background: color,
                        border: newSectionColor === color ? '3px solid var(--accent)' : '2px solid var(--border)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
              <button
                type="button"
                onClick={event => { void withActionFeedback('Adding category', addSection, event.currentTarget); }}
                className="v-pill-btn v-pill-btn-primary"
                style={{ flex: 1 }}
              >
                <Plus size={16} aria-hidden="true" /> Create Category
              </button>
              <button type="button" onClick={() => setShowNewSection(false)} className="v-pill-btn" style={{ flex: 1 }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sections List */}
      <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {sections.map(sec => {
          const tasks = tasksBySection[sec.id] || [];
          const isOpen = expandedSections.has(sec.id);
          const completedCount = tasks.filter(t => t.isCompleted).length;
          const remainingCount = tasks.length - completedCount;
          const remainingMinutes = tasks
            .filter(t => !t.isCompleted)
            .reduce((sum, t) => sum + (t.scheduledMinutes || t.estimatedMinutes || 0), 0);
          const remHrs = Math.floor(remainingMinutes / 60);
          const remMins = remainingMinutes % 60;

          return (
            <div key={sec.id} className="v-card" style={{ overflow: 'hidden' }}>
              {/* Section Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-3)',
                  padding: 'var(--space-4)',
                  cursor: 'pointer',
                  borderBottom: isOpen && (tasks.length > 0 || addingTaskSectionId === sec.id) ? '1px solid var(--border)' : 'none',
                }}
                onClick={() => toggleSection(sec.id)}
              >
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 'var(--radius-md)',
                    background: sec.color + '25',
                    border: `1px solid ${sec.color}60`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 'var(--text-lg)',
                    flexShrink: 0,
                  }}
                >
                  {sec.icon}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {sec.name}
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span>{completedCount}/{tasks.length} completed</span>
                    <span>•</span>
                    <span>{remainingCount} remaining</span>
                    <span>•</span>
                    <span style={{ color: remainingMinutes > 0 ? 'var(--accent)' : 'var(--text-muted)', fontWeight: 600 }}>
                      {remHrs > 0 ? `${remHrs}h ` : ''}{remMins}m focus left
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setAddingTaskSectionId(sec.id);
                      if (!isOpen) toggleSection(sec.id);
                    }}
                    className="v-pill-btn"
                    title="Add task directly in this category"
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Add Task</span>
                  </button>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); void withActionFeedback('Deleting category', () => deleteSection(sec.id), e.currentTarget); }}
                    className="v-circle-btn"
                    style={{ color: 'var(--danger)' }}
                    aria-label="Delete category"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                  {isOpen ? <ChevronUp size={18} color="var(--text-muted)" aria-hidden="true" /> : <ChevronDown size={18} color="var(--text-muted)" aria-hidden="true" />}
                </div>
              </div>

              {/* Tasks List */}
              {isOpen && (
                <div style={{ padding: tasks.length === 0 && addingTaskSectionId !== sec.id ? 'var(--space-4)' : '0' }}>
                  {addingTaskSectionId === sec.id && (
                    <div
                      style={{
                        padding: 'var(--space-4)',
                        background: 'var(--surface-2)',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--space-3)',
                      }}
                    >
                      <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                        <Plus size={14} aria-hidden="true" /> Add Task to {sec.name}
                      </div>
                      <input
                        type="text"
                        autoFocus
                        value={newTaskTitle}
                        onChange={e => setNewTaskTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleCreateTaskInCategory(sec.id);
                          if (e.key === 'Escape') setAddingTaskSectionId(null);
                        }}
                        placeholder="Task title (e.g. Complete lab assignment)..."
                        className="v-input font-system"
                      />
                      <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Focus time:</span>
                          <input
                            type="number"
                            value={newTaskMinutes}
                            onChange={e => setNewTaskMinutes(e.target.value)}
                            min="5"
                            step="5"
                            placeholder="30"
                            className="v-input"
                            style={{ width: 76, textAlign: 'center' }}
                          />
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>min</span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Priority:</span>
                          <select
                            value={newTaskPriority}
                            onChange={e => setNewTaskPriority(e.target.value as PriorityLevel)}
                            className="v-input"
                            style={{ width: 'auto' }}
                          >
                            <option value="Low">Low</option>
                            <option value="Medium">Medium</option>
                            <option value="High">High</option>
                          </select>
                        </div>

                        <div style={{ display: 'flex', gap: 'var(--space-2)', marginLeft: 'auto' }}>
                          <button
                            type="button"
                            onClick={event => { void withActionFeedback('Adding task', () => handleCreateTaskInCategory(sec.id), event.currentTarget); }}
                            className="v-pill-btn v-pill-btn-primary"
                          >
                            Save Task
                          </button>
                          <button type="button" onClick={() => setAddingTaskSectionId(null)} className="v-pill-btn">
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {tasks.length === 0 && addingTaskSectionId !== sec.id ? (
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)', textAlign: 'center', padding: 'var(--space-6) 0' }}>
                      {viewMode === 'day' ? (
                        <span>
                          No tasks scheduled for <strong>{dayName}</strong> ({selectedDate}) in {sec.name} — click <strong>+ Add Task</strong> above to add one.
                        </span>
                      ) : (
                        <span>No tasks recorded in {sec.name} across any days.</span>
                      )}
                    </div>
                  ) : (
                    <div className="ui-stagger-list">
                      {tasks.map((task, idx) => {
                        const isTaskOpen = expandedTasks.has(task.id);
                        const isEditing = editingTaskId === task.id;

                        return (
                          <div
                            key={task.id}
                            style={{
                              borderBottom: idx < tasks.length - 1 ? '1px solid var(--border)' : 'none',
                            }}
                          >
                            {/* Task Row */}
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 'var(--space-3)',
                                padding: 'var(--space-3) var(--space-4)',
                                minHeight: 'var(--tap-min)',
                                cursor: 'pointer',
                                background: task.isCompleted ? 'var(--surface-2)' : 'transparent',
                              }}
                              onClick={() => !isEditing && toggleTask(task.id)}
                            >
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); void withActionFeedback(task.isCompleted ? 'Updating task' : 'Completing task', () => toggleComplete(task), e.currentTarget); }}
                                style={{
                                  width: 'var(--tap-min)', height: 'var(--tap-min)',
                                  borderRadius: 'var(--radius-sm)',
                                  border: `2px solid ${task.isCompleted ? 'var(--accent)' : 'var(--border-strong)'}`,
                                  background: task.isCompleted ? 'var(--accent)' : 'transparent',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  flexShrink: 0,
                                }}
                                aria-label="Toggle complete"
                              >
                                {task.isCompleted && <Check size={14} color="var(--accent-contrast)" aria-hidden="true" />}
                              </button>

                              <div
                                style={{
                                  width: 4,
                                  height: 22,
                                  borderRadius: 'var(--radius-pill)',
                                  background: sec.color,
                                  flexShrink: 0,
                                }}
                              />

                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div
                                  style={{
                                    fontSize: 'var(--text-sm)',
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
                                  {viewMode === 'all' && (
                                    <span className="v-status-badge" style={{ flexShrink: 0 }}>
                                      📅 {task.date || 'Undated'}
                                    </span>
                                  )}
                                </div>
                                {task.startTime && (
                                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                                    {formatTime12(task.startTime)}
                                    {task.endTime && ` → ${formatTime12(task.endTime)}`}
                                    {task.scheduledMinutes && ` · ${task.scheduledMinutes}m`}
                                  </div>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
                                <span className="v-status-badge" style={{ color: PRIORITY_COLORS[task.priority] }}>
                                  {task.priority}
                                </span>
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); isEditing ? cancelEditing() : startEditing(task); }}
                                  className="v-circle-btn"
                                  aria-label="Edit task"
                                >
                                  {isEditing ? <X size={16} aria-hidden="true" /> : <Edit2 size={15} aria-hidden="true" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); void withActionFeedback('Deleting task', () => deleteTask(task.id), e.currentTarget); }}
                                  className="v-circle-btn"
                                  style={{ color: 'var(--danger)' }}
                                  aria-label="Delete task"
                                >
                                  <Trash2 size={15} aria-hidden="true" />
                                </button>
                                {isTaskOpen ? <ChevronUp size={16} color="var(--text-muted)" aria-hidden="true" /> : <ChevronDown size={16} color="var(--text-muted)" aria-hidden="true" />}
                              </div>
                            </div>

                            {isTaskOpen && (
                              <div style={{ padding: '0 var(--space-4) var(--space-4) var(--space-12)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                                {isEditing && editState ? (
                                  <>
                                    <input
                                      type="text"
                                      value={editState.title}
                                      onChange={e => setEditState(prev => prev ? { ...prev, title: e.target.value } : null)}
                                      className="v-input"
                                      placeholder="Task title"
                                    />
                                    <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                                      <div style={{ flex: 1, minWidth: 110 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>START</label>
                                        <input
                                          type="time"
                                          value={editState.startTime}
                                          onChange={e => {
                                            const nextStart = e.target.value;
                                            setEditState(prev => {
                                              if (!prev) return null;
                                              const slotMins = calculateTimeSlotMinutes(nextStart, prev.endTime);
                                              return {
                                                ...prev,
                                                startTime: nextStart,
                                                scheduledMinutes: slotMins > 0 ? String(slotMins) : prev.scheduledMinutes,
                                              };
                                            });
                                          }}
                                          className="v-input"
                                        />
                                      </div>
                                      <div style={{ flex: 1, minWidth: 110 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>END</label>
                                        <input
                                          type="time"
                                          value={editState.endTime}
                                          onChange={e => {
                                            const nextEnd = e.target.value;
                                            setEditState(prev => {
                                              if (!prev) return null;
                                              const slotMins = calculateTimeSlotMinutes(prev.startTime, nextEnd);
                                              return {
                                                ...prev,
                                                endTime: nextEnd,
                                                scheduledMinutes: slotMins > 0 ? String(slotMins) : prev.scheduledMinutes,
                                              };
                                            });
                                          }}
                                          className="v-input"
                                        />
                                      </div>
                                      <div style={{ flex: 1, minWidth: 110 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>TIME SLOT (min)</label>
                                        <input
                                          type="number"
                                          min="1"
                                          max="1440"
                                          value={editState.scheduledMinutes}
                                          onChange={e => setEditState(prev => prev ? { ...prev, scheduledMinutes: e.target.value } : null)}
                                          placeholder="e.g. 200"
                                          className="v-input"
                                        />
                                      </div>
                                      <div style={{ flex: 1, minWidth: 110 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>PRIORITY</label>
                                        <select value={editState.priority} onChange={e => setEditState(prev => prev ? { ...prev, priority: e.target.value as PriorityLevel } : null)} className="v-input">
                                          <option value="Low">Low</option>
                                          <option value="Medium">Medium</option>
                                          <option value="High">High</option>
                                        </select>
                                      </div>
                                      <div style={{ flex: 1, minWidth: 130 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>STATUS</label>
                                        <select value={editState.status} onChange={e => setEditState(prev => prev ? { ...prev, status: e.target.value as TaskStatus } : null)} className="v-input">
                                          <option value="not_started">Not Started</option>
                                          <option value="in_progress">In Progress</option>
                                          <option value="completed">Completed</option>
                                        </select>
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                                      <div style={{ flex: 1, minWidth: 140 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>DEADLINE</label>
                                        <input type="date" value={editState.deadline} onChange={e => setEditState(prev => prev ? { ...prev, deadline: e.target.value } : null)} className="v-input" />
                                      </div>
                                      <div style={{ flex: 1, minWidth: 110 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>ACTUAL (min)</label>
                                        <input type="number" value={editState.actualMinutes} onChange={e => setEditState(prev => prev ? { ...prev, actualMinutes: e.target.value } : null)} className="v-input" min="0" />
                                      </div>
                                    </div>
                                    <div>
                                      <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>DESCRIPTION</label>
                                      <textarea value={editState.description} onChange={e => setEditState(prev => prev ? { ...prev, description: e.target.value } : null)} className="v-input font-system" rows={2} style={{ resize: 'vertical' }} />
                                    </div>
                                    <div>
                                      <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>STRATEGY</label>
                                      <textarea value={editState.strategy} onChange={e => setEditState(prev => prev ? { ...prev, strategy: e.target.value } : null)} className="v-input font-system" rows={2} style={{ resize: 'vertical' }} />
                                    </div>
                                    <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                                      <div style={{ flex: 1, minWidth: 160 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>DONE MEANS</label>
                                        <input type="text" value={editState.doneMeans} onChange={e => setEditState(prev => prev ? { ...prev, doneMeans: e.target.value } : null)} className="v-input font-system" />
                                      </div>
                                      <div style={{ flex: 1, minWidth: 160 }}>
                                        <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: 'var(--space-1)' }}>RESULT</label>
                                        <input type="text" value={editState.result} onChange={e => setEditState(prev => prev ? { ...prev, result: e.target.value } : null)} className="v-input font-system" />
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
                                      <button
                                        type="button"
                                        onClick={event => { void withActionFeedback('Saving task', () => saveTask(task), event.currentTarget); }}
                                        className="v-pill-btn v-pill-btn-primary"
                                        style={{ flex: 1 }}
                                      >
                                        <Save size={15} aria-hidden="true" /> Save Changes
                                      </button>
                                      <button type="button" onClick={cancelEditing} className="v-pill-btn" style={{ flex: 1 }}>
                                        Cancel
                                      </button>
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    {task.description && (
                                      <div>
                                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 'var(--space-1)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                          <FileText size={12} aria-hidden="true" /> DESCRIPTION
                                        </div>
                                        <p className="font-system" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', margin: 0, lineHeight: 'var(--leading-body)' }}>
                                          {task.description}
                                        </p>
                                      </div>
                                    )}
                                    {task.strategy && (
                                      <div>
                                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 'var(--space-1)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                          <Layers size={12} aria-hidden="true" /> STRATEGY
                                        </div>
                                        <p className="font-system" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', margin: 0, lineHeight: 'var(--leading-body)' }}>
                                          {task.strategy}
                                        </p>
                                      </div>
                                    )}
                                    {task.result && (
                                      <div>
                                        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 'var(--space-1)' }}>RESULT</div>
                                        <p className="font-system" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)', margin: 0 }}>{task.result}</p>
                                      </div>
                                    )}
                                    <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                                      {task.deadline && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                                          <Calendar size={12} aria-hidden="true" />
                                          Deadline: <strong style={{ color: 'var(--text-secondary)' }}>{task.deadline}</strong>
                                        </div>
                                      )}
                                      {task.actualMinutes !== undefined && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                                          <Clock size={12} aria-hidden="true" />
                                          Actual: <strong style={{ color: 'var(--text-secondary)' }}>{task.actualMinutes}min</strong>
                                        </div>
                                      )}
                                      <div className="v-status-badge" style={{ color: STATUS_COLORS[task.status || 'not_started'] }}>
                                        {STATUS_LABELS[task.status || 'not_started']}
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {sections.length === 0 && (
        <div className="v-card" style={{ textAlign: 'center', padding: 'var(--space-12) var(--space-6)', color: 'var(--text-muted)' }}>
          <Tag size={32} style={{ margin: '0 auto var(--space-3)', opacity: 0.45 }} aria-hidden="true" />
          <p style={{ fontSize: 'var(--text-sm)', margin: 0 }}>No categories yet. Create one above to organize your tasks.</p>
        </div>
      )}
    </div>
  );
}