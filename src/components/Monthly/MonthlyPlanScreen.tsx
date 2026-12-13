'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { withActionFeedback } from '@/lib/utils/actionFeedback';
import {
  CalendarDays, Plus, Trash2, Save,
  BookOpen, Video, History, Check,
  Edit2, X
} from 'lucide-react';
import type { MonthlyPlan, MonthlyGoalItem, WeeklyPlan, Task } from '@/types';
import { formatEthiopianMonthRange } from '@/lib/date/ethiopianCalendar';

interface MonthlyPlanScreenProps {
  currentDate: string;
  isPhone: boolean;
}

function getMonthString(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function formatMonthLabel(monthStr: string): string {
  try {
    const [y, m] = monthStr.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, 1));
    return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
  } catch {
    return monthStr;
  }
}

function formatGregorianMonthLabel(monthStr: string): string {
  const [year, month] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function EditablePriorityCard({
  title,
  icon,
  accentColor,
  value,
  onChange,
  onSaveDirect,
  placeholder,
  addPlaceholder,
}: {
  title: string;
  icon: React.ReactNode;
  accentColor: string;
  value: string;
  onChange: (v: string) => void;
  onSaveDirect: () => void;
  placeholder: string;
  addPlaceholder: string;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editItemText, setEditItemText] = useState('');

  const items = useMemo(() => {
    return value ? value.split('\n').map(s => s.trim()).filter(Boolean) : [];
  }, [value]);

  const handleAdd = () => {
    if (!newItem.trim()) return;
    const next = [...items, newItem.trim()];
    onChange(next.join('\n'));
    setNewItem('');
  };

  const handleStartEdit = (idx: number, currentText: string) => {
    setEditingIndex(idx);
    setEditItemText(currentText);
  };

  const handleSaveEdit = (idx: number) => {
    if (!editItemText.trim()) return;
    const next = [...items];
    next[idx] = editItemText.trim();
    onChange(next.join('\n'));
    setEditingIndex(null);
  };

  const handleDelete = (idx: number, itemText: string) => {
    const confirmed = window.confirm(`Are you sure you want to delete this priority item?\n\n"${itemText}"`);
    if (!confirmed) return;
    const next = items.filter((_, i) => i !== idx);
    onChange(next.join('\n'));
  };

  return (
    <div
      className="v-card"
      style={{
        padding: 'var(--space-4)',
        border: `1px solid ${isEditing ? 'var(--accent-border)' : 'transparent'}`,
        background: 'var(--surface-2)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-3)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
        <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          {icon} <span>{title}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (isEditing) {
              onSaveDirect();
            }
            setIsEditing(prev => !prev);
          }}
          className={`v-pill-btn${isEditing ? ' v-pill-btn-primary' : ''}`}
          title={isEditing ? 'Save and close edit mode' : 'Edit priorities'}
        >
          {isEditing ? <Check size={14} aria-hidden="true" /> : <Edit2 size={14} aria-hidden="true" />}
          <span>{isEditing ? 'Done' : 'Edit'}</span>
        </button>
      </div>

      {isEditing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <input
              type="text"
              value={newItem}
              onChange={e => setNewItem(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAdd(); } }}
              placeholder={addPlaceholder}
              className="v-input font-system"
              style={{ flex: 1 }}
            />
            <button type="button" onClick={handleAdd} className="v-pill-btn v-pill-btn-primary">
              <Plus size={15} aria-hidden="true" /> Add
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {items.map((item, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                  padding: 'var(--space-2) var(--space-3)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--surface)',
                }}
              >
                {editingIndex === idx ? (
                  <>
                    <input
                      type="text"
                      autoFocus
                      value={editItemText}
                      onChange={e => setEditItemText(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleSaveEdit(idx); if (e.key === 'Escape') setEditingIndex(null); }}
                      className="v-input font-system"
                      style={{ flex: 1 }}
                    />
                    <button type="button" onClick={() => handleSaveEdit(idx)} className="v-circle-btn" aria-label="Save item" title="Save item">
                      <Check size={16} color="var(--success)" aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => setEditingIndex(null)} className="v-circle-btn" aria-label="Cancel" title="Cancel">
                      <X size={16} aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <>
                    <span style={{ width: 6, height: 6, borderRadius: 'var(--radius-pill)', background: accentColor, flexShrink: 0 }} />
                    <span className="font-system" style={{ fontSize: 'var(--text-sm)', flex: 1, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                      {item}
                    </span>
                    <button type="button" onClick={() => handleStartEdit(idx, item)} className="v-circle-btn" aria-label="Edit priority" title="Edit this priority">
                      <Edit2 size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(idx, item)}
                      className="v-circle-btn"
                      style={{ color: 'var(--danger)' }}
                      aria-label="Delete priority"
                      title="Delete this priority (requires confirmation)"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', minHeight: 48 }}>
          {items.length === 0 ? (
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontStyle: 'italic', padding: 'var(--space-2) 0' }}>
              {placeholder} (Click <strong>Edit</strong> to add items)
            </div>
          ) : (
            items.map((item, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 'var(--space-2)',
                  padding: 'var(--space-2) var(--space-3)',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--surface)',
                }}
              >
                <span style={{ width: 6, height: 6, borderRadius: 'var(--radius-pill)', background: accentColor, marginTop: 8, flexShrink: 0 }} />
                <span className="font-system" style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)', wordBreak: 'break-word' }}>
                  {item}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function MonthlyPlanScreen({ currentDate, isPhone }: MonthlyPlanScreenProps) {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getMonthString(currentDate));

  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [academicPriorities, setAcademicPriorities] = useState('');
  const [editingTargets, setEditingTargets] = useState('');
  const [commitments, setCommitments] = useState('');
  const [goals, setGoals] = useState<MonthlyGoalItem[]>([]);
  const [newGoalInput, setNewGoalInput] = useState('');

  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [allMonthlyPlans, setAllMonthlyPlans] = useState<MonthlyPlan[]>([]);
  const [monthWeeklyPlans, setMonthWeeklyPlans] = useState<WeeklyPlan[]>([]);
  const [monthTasks, setMonthTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const completionPercentage = useMemo(() => {
    if (goals.length === 0) return 0;
    const completed = goals.filter(g => g.completed).length;
    return Math.round((completed / goals.length) * 100);
  }, [goals]);

  const loadMonthData = async () => {
    setIsLoading(true);
    const existing = await db.monthlyPlans.get(selectedMonth);
    if (existing && !existing.deleted) {
      setTitle(existing.title || '');
      setPrompt(existing.prompt || '');
      setAcademicPriorities(existing.academicPriorities || '');
      setEditingTargets(existing.editingTargets || '');
      setCommitments(existing.commitments || '');
      setGoals(Array.isArray(existing.goals) ? existing.goals : []);
    } else {
      setTitle(`${formatMonthLabel(selectedMonth)} Master Plan`);
      setPrompt('');
      setAcademicPriorities('');
      setEditingTargets('');
      setCommitments('');
      setGoals([]);
    }

    const all = await db.monthlyPlans.filter(m => !m.deleted).toArray();
    all.sort((a, b) => b.month.localeCompare(a.month));
    setAllMonthlyPlans(all);

    const weekly = await db.weeklyPlans
      .filter(w => w.monthId === selectedMonth && !w.deleted)
      .toArray();
    setMonthWeeklyPlans(weekly);

    const tasks = await db.tasks
      .filter(t => t.date.startsWith(selectedMonth) && !t.deleted)
      .toArray();
    setMonthTasks(tasks);
    setIsLoading(false);
  };

  useEffect(() => {
    loadMonthData();
  }, [selectedMonth]);

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1 + delta, 1));
    const nextStr = date.toISOString().slice(0, 7);
    setSelectedMonth(nextStr);
  };

  const handleAddGoal = () => {
    if (!newGoalInput.trim()) return;
    const item: MonthlyGoalItem = {
      id: crypto.randomUUID(),
      text: newGoalInput.trim(),
      completed: false,
    };
    setGoals(prev => [...prev, item]);
    setNewGoalInput('');
  };

  const handleToggleGoal = (id: string) => {
    setGoals(prev => prev.map(g => g.id === id ? { ...g, completed: !g.completed } : g));
  };

  const handleDeleteGoal = (id: string, text?: string) => {
    if (text && !window.confirm(`Delete milestone "${text}"?`)) return;
    setGoals(prev => prev.filter(g => g.id !== id));
  };

  const handleSaveMonthlyPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    const now = Date.now();

    const plan: MonthlyPlan = {
      id: selectedMonth,
      month: selectedMonth,
      title: title.trim() || `${formatMonthLabel(selectedMonth)} Plan`,
      prompt: prompt.trim(),
      academicPriorities: academicPriorities.trim(),
      editingTargets: editingTargets.trim(),
      commitments: commitments.trim(),
      goals,
      completionPercentage,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      deleted: false,
      synced: 0,
    };

    await db.monthlyPlans.put(plan);
    syncEngine.notifyLocalMutation();

    setSubmitting(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    loadMonthData();
  };

  const handleSaveDirect = async (overrideAcad?: string, overrideEdit?: string) => {
    const acad = overrideAcad !== undefined ? overrideAcad : academicPriorities;
    const edit = overrideEdit !== undefined ? overrideEdit : editingTargets;
    const now = Date.now();
    const plan: MonthlyPlan = {
      id: selectedMonth,
      month: selectedMonth,
      title: title.trim() || `${formatMonthLabel(selectedMonth)} Plan`,
      prompt: prompt.trim(),
      academicPriorities: acad.trim(),
      editingTargets: edit.trim(),
      commitments: commitments.trim(),
      goals,
      completionPercentage,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      deleted: false,
      synced: 0,
    };
    await db.monthlyPlans.put(plan);
    syncEngine.notifyLocalMutation();
  };

  const completedTasksCount = monthTasks.filter(t => t.isCompleted).length;

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading monthly plan" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>
          <div className="ui-skeleton" style={{ width: 44, height: 44, borderRadius: 'var(--radius-pill)' }} />
          <div className="ui-skeleton" style={{ flex: 1, height: 44 }} />
          <div className="ui-skeleton" style={{ width: 44, height: 44, borderRadius: 'var(--radius-pill)' }} />
        </div>
        <div className="ui-skeleton" style={{ height: 96 }} />
        <div className="ui-skeleton" style={{ height: 140 }} />
        <div className="ui-skeleton" style={{ height: 96 }} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', paddingBottom: 'var(--safe-bottom)' }}>
      {/* ── 1. Month Navigator Bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="v-circle-btn"
          style={{ flexShrink: 0 }}
          aria-label="Previous month"
        >
          ‹
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700, letterSpacing: '0.04em', lineHeight: 'var(--leading-tight)' }}>
            MONTHLY PLAN
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--accent)', fontWeight: 600, marginTop: 2 }}>
            {formatEthiopianMonthRange(selectedMonth)}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
            Gregorian month data: {formatGregorianMonthLabel(selectedMonth)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="v-circle-btn"
          style={{ flexShrink: 0 }}
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      {/* ── 2. Monthly Metrics Progress Bar ── */}
      <div className="v-card" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <CalendarDays size={16} color="var(--accent)" aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Monthly Deliverables Completion
            </span>
          </div>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: completionPercentage === 100 ? 'var(--success)' : 'var(--accent)' }}>
            {completionPercentage}%
          </span>
        </div>

        <div className="v-budget-bar">
          <div
            className="v-budget-bar-fill"
            style={{
              width: '100%',
              transform: `scaleX(${Math.max(0, Math.min(1, completionPercentage / 100))})`,
              background: completionPercentage === 100 ? 'var(--success)' : 'var(--accent)',
            }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          <span>Goals: <strong>{goals.filter(g => g.completed).length} / {goals.length}</strong></span>
          <span>Connected Weeks: <strong>{monthWeeklyPlans.length}</strong></span>
          <span>Tasks Executed: <strong>{completedTasksCount} / {monthTasks.length}</strong></span>
        </div>
      </div>

      {/* ── 3. Monthly Planning Form ── */}
      <form onSubmit={event => { void withActionFeedback('Saving monthly plan', () => handleSaveMonthlyPlan(event), event.currentTarget); }}>
        <div className="v-card" style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div>
            <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 'var(--space-2)' }}>
              PLAN TITLE
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. October 2026 Academic & Deep Work Master Plan"
              className="v-input"
              style={{ fontWeight: 600 }}
            />
          </div>

          <div>
            <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: 'var(--space-2)' }}>
              DETAILED MONTHLY PLANNING PROMPT &amp; VISION
            </label>
            <textarea
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              rows={5}
              placeholder="Define high-level targets for this month:
• Overarching goals and academic themes.
• Key deliverables and personal growth commitments.
• Major milestones to achieve before month's end..."
              className="v-input font-system"
              style={{ resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: isPhone ? '1fr' : 'repeat(2, 1fr)', gap: 'var(--space-4)' }}>
            <EditablePriorityCard
              title="Academic Priorities & Coursework (AASTU)"
              icon={<BookOpen size={15} color="var(--accent)" aria-hidden="true" />}
              accentColor="var(--accent)"
              value={academicPriorities}
              onChange={val => {
                setAcademicPriorities(val);
                handleSaveDirect(val, editingTargets);
              }}
              onSaveDirect={() => handleSaveDirect(academicPriorities, editingTargets)}
              placeholder="No academic priorities added yet."
              addPlaceholder="Add academic priority (e.g. Embedded Systems Project)..."
            />

            <EditablePriorityCard
              title="Video-Editing & Deep-Work Deliverables"
              icon={<Video size={15} color="var(--accent)" aria-hidden="true" />}
              accentColor="var(--accent)"
              value={editingTargets}
              onChange={val => {
                setEditingTargets(val);
                handleSaveDirect(academicPriorities, val);
              }}
              onSaveDirect={() => handleSaveDirect(academicPriorities, editingTargets)}
              placeholder="No video-editing deliverables added yet."
              addPlaceholder="Add deliverable (e.g. Export 4K Documentary Cut)..."
            />
          </div>

          <div>
            <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: 'var(--space-2)' }}>
              Personal Commitments &amp; Fixed Deadlines
            </label>
            <textarea
              value={commitments}
              onChange={e => setCommitments(e.target.value)}
              rows={2}
              placeholder="Critical submission dates, events, health/fitness commitments..."
              className="v-input font-system"
              style={{ resize: 'vertical' }}
            />
          </div>

          <div>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em', marginBottom: 'var(--space-3)' }}>
              KEY MONTHLY DELIVERABLES CHECKLIST
            </div>

            <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
              <input
                type="text"
                value={newGoalInput}
                onChange={e => setNewGoalInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddGoal(); } }}
                placeholder="Add a milestone (e.g. Complete AASTU Embedded Systems Project)..."
                className="v-input"
                style={{ flex: 1 }}
              />
              <button
                type="button"
                onClick={handleAddGoal}
                disabled={!newGoalInput.trim()}
                className="v-pill-btn v-pill-btn-primary"
              >
                <Plus size={16} aria-hidden="true" /> Add Goal
              </button>
            </div>

            <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {goals.map(g => (
                <div
                  key={g.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                    minHeight: 'var(--tap-min)',
                    padding: 'var(--space-2) var(--space-3)',
                    borderRadius: 'var(--radius-md)',
                    background: g.completed ? 'var(--accent-muted)' : 'var(--surface-2)',
                    border: `1px solid ${g.completed ? 'var(--accent-border)' : 'transparent'}`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleGoal(g.id)}
                    aria-label={g.completed ? `Mark ${g.text} incomplete` : `Mark ${g.text} complete`}
                    style={{
                      width: 'var(--tap-min)', height: 'var(--tap-min)',
                      borderRadius: 'var(--radius-sm)',
                      border: `2px solid ${g.completed ? 'var(--accent)' : 'var(--border-strong)'}`,
                      background: g.completed ? 'var(--accent)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {g.completed && <Check size={14} color="var(--accent-contrast)" strokeWidth={3} aria-hidden="true" />}
                  </button>
                  <span
                    style={{
                      flex: 1,
                      fontSize: 'var(--text-sm)',
                      fontWeight: 500,
                      color: g.completed ? 'var(--text-muted)' : 'var(--text-primary)',
                      textDecoration: g.completed ? 'line-through' : 'none',
                    }}
                  >
                    {g.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteGoal(g.id, g.text)}
                    className="v-circle-btn"
                    style={{ color: 'var(--danger)' }}
                    aria-label="Delete goal milestone"
                    title="Delete goal milestone"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" disabled={submitting} className="v-pill-btn v-pill-btn-primary">
            {submitting ? '⏳ Saving Monthly Plan…' : saved ? '✅ Monthly Plan Saved!' : <><Save size={16} aria-hidden="true" /> Save Monthly Plan</>}
          </button>
        </div>
      </form>

      {/* ── 4. Saved Monthly History ── */}
      {allMonthlyPlans.length > 0 && (
        <div className="v-card" style={{ padding: 'var(--space-6)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
            <History size={16} color="var(--text-muted)" aria-hidden="true" />
            <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
              SAVED MONTHLY HISTORY
            </span>
          </div>
          <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {allMonthlyPlans.map(m => {
              const isSelected = m.month === selectedMonth;
              return (
                <div
                  key={m.id}
                  onClick={() => setSelectedMonth(m.month)}
                  className="v-card--interactive"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 'var(--space-2)',
                    minHeight: 'var(--tap-min)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    background: isSelected ? 'var(--accent-muted)' : 'var(--surface-2)',
                    border: `1px solid ${isSelected ? 'var(--accent-border)' : 'transparent'}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                    <CalendarDays size={16} color={isSelected ? 'var(--accent)' : 'var(--text-muted)'} aria-hidden="true" />
                    <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {formatMonthLabel(m.month)}
                    </span>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      {m.title}
                    </span>
                  </div>
                  <span className="v-status-badge" style={{ color: 'var(--text-primary)' }}>
                    {m.completionPercentage}% complete
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}