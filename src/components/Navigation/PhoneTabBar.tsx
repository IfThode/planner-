'use client';

import React from 'react';
import {
  ListChecks, BarChart3, Settings, Play, Pause, Square, Plus,
  StickyNote, NotebookPen, Tag, CalendarRange, CalendarDays,
  BookOpen, LayoutDashboard,
} from 'lucide-react';
import { useTimer } from '@/lib/timer/useTimer';

export type TabType =
  | 'todo' | 'plan' | 'weekly' | 'monthly' | 'add_task'
  | 'note' | 'diary' | 'category' | 'books' | 'analytics' | 'settings';

interface PhoneTabBarProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
}

const TABS: { id: TabType; label: string; icon: React.ReactNode }[] = [
  { id: 'todo',      label: 'To-Do',    icon: <ListChecks size={18} /> },
  { id: 'plan',      label: 'Day Plan', icon: <LayoutDashboard size={18} /> },
  { id: 'weekly',    label: 'Weekly',   icon: <CalendarRange size={18} /> },
  { id: 'monthly',   label: 'Monthly',  icon: <CalendarDays size={18} /> },
  { id: 'add_task',  label: 'Add',      icon: <Plus size={18} /> },
  { id: 'note',      label: 'Note',     icon: <StickyNote size={18} /> },
  { id: 'diary',     label: 'Diary',    icon: <NotebookPen size={18} /> },
  { id: 'category',  label: 'Category', icon: <Tag size={18} /> },
  { id: 'books',     label: 'Books',    icon: <BookOpen size={18} /> },
  { id: 'analytics', label: 'Stats',    icon: <BarChart3 size={18} /> },
  { id: 'settings',  label: 'Settings', icon: <Settings size={18} /> },
];

export function PhoneTabBar({ currentTab, onSelectTab }: PhoneTabBarProps) {
  const activeButtonRef = React.useRef<HTMLButtonElement>(null);
  const {
    activeTimer, formattedCountdown, isFocus,
    isTimerRunning, pauseTimer, resumeTimer, stopTimer,
  } = useTimer();

  React.useEffect(() => {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    activeButtonRef.current?.scrollIntoView({ behavior, block: 'nearest', inline: 'nearest' });
  }, [currentTab]);

  return (
    <div className="phone-nav-shell" style={{ paddingBottom: 'var(--safe-bottom)' }}>
      {/* Floating Pomodoro Timer Pill */}
      {activeTimer && (
        <div
          className="v-card phone-nav-timer"
          role="group"
          aria-label={`Pomodoro timer for ${activeTimer.taskTitle}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: 'var(--space-2) var(--space-3)',
            gap: 'var(--space-2)',
            borderRadius: 'var(--radius-pill)',
            boxShadow: 'var(--shadow-md)',
            maxWidth: 'min(92vw, 420px)',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 'var(--radius-pill)',
              flexShrink: 0,
              background: isFocus ? 'var(--accent)' : 'var(--warning)',
            }}
            aria-hidden="true"
          />
          <span
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              color: 'var(--text-primary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 120,
              flexShrink: 1,
            }}
          >
            {activeTimer.taskTitle}
          </span>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--text-sm)',
              fontWeight: 700,
              color: isFocus ? 'var(--accent)' : 'var(--text-secondary)',
              flexShrink: 0,
            }}
            role="timer"
            aria-live="off"
            aria-label={`${isFocus ? 'Focus' : 'Break'} timer, ${formattedCountdown} remaining`}
          >
            {formattedCountdown}
          </span>
          <div style={{ display: 'flex', gap: 'var(--space-1)', flexShrink: 0, marginLeft: 'auto' }}>
            <button
              type="button"
              onClick={isTimerRunning ? pauseTimer : resumeTimer}
              className="v-circle-btn"
              aria-label={isTimerRunning ? 'Pause Pomodoro' : 'Resume Pomodoro'}
            >
              {isTimerRunning ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={stopTimer}
              className="v-circle-btn"
              aria-label="Stop Pomodoro"
            >
              <Square size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Capsule Dock */}
      <nav className="v-dock phone-tab-bar" aria-label="Main navigation">
        {TABS.map(({ id, label, icon }) => {
          const isActive = currentTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className="phone-tab-button"
              style={{ minHeight: 'var(--tap-min)', minWidth: 'var(--tap-min)' }}
              ref={isActive ? activeButtonRef : undefined}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              title={label}
            >
              <span aria-hidden="true">{icon}</span>
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}