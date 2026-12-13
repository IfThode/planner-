'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { db } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { useCardTilt } from '@/lib/hooks/useCardTilt';
import styles from './AnalyticsScreen.module.css';
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line,
  XAxis, YAxis, CartesianGrid, Tooltip
} from 'recharts';
import {
  Clock, CheckCircle2, Flame, Target, TrendingUp,
  Maximize2, Minimize2, Calendar, ChevronDown, ChevronUp,
  Trophy, Medal, Award, BarChart3, Layers, ChevronLeft, ChevronRight,
  RotateCcw
} from 'lucide-react';
import {
  getWeekBounds, getDaysInWeek, getAvailableWeeks, type WeekOption
} from '@/lib/plan/weeklyPlanUtils';
import { FullScreenDailyGraphModal } from './FullScreenDailyGraphModal';

export type TimeframeMode = 'days' | 'weeks' | 'months' | 'year' | 'ranking';

interface AnalyticsScreenProps {
  isPhone: boolean;
}

export interface DayBreakdown {
  date: string;
  dayName: string;
  hours: number;
  completedTasks: number;
  totalTasks: number;
  pomodoros: number;
  peakTaskName: string;
  peakTaskMinutes: number;
  taskTitles: { title: string; completed: boolean }[];
}

export interface RankedDay extends DayBreakdown {
  rank: number;
  isTie: boolean;
  hasData: boolean;
}

function MetricTiltCard({
  label,
  value,
  sub,
  icon,
  isPhone,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
  isPhone: boolean;
}) {
  const tilt = useCardTilt(6);
  return (
    <div
      {...tilt}
      className="v-card v-card--interactive ui-tilt-card"
      style={{
        padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        borderLeft: '4px solid var(--accent)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--accent)' }}>
        {icon}
        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
          {label}
        </span>
      </div>
      <div
        className="font-bloody"
        style={{
          fontSize: isPhone ? 'var(--text-xl)' : 'var(--text-2xl)',
          fontWeight: 700,
          color: 'var(--text-primary)',
          lineHeight: 'var(--leading-tight)',
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
        {sub}
      </div>
    </div>
  );
}

const GlassTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-md)',
        padding: 'var(--space-3) var(--space-4)',
        boxShadow: 'var(--shadow-lg)',
        color: 'var(--text-primary)',
        minWidth: 150,
      }}
    >
      <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 'var(--space-2)' }}>
        {label}
      </div>
      {payload.map((p: any, i: number) => (
        <div
          key={i}
          style={{
            fontSize: 'var(--text-sm)',
            fontWeight: 600,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 'var(--space-3)',
            marginTop: 'var(--space-1)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span style={{ width: 8, height: 8, borderRadius: 'var(--radius-pill)', background: p.color }} />
            <span style={{ color: 'var(--text-secondary)' }}>{p.name}:</span>
          </div>
          <span style={{ color: p.color, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}>
            {p.value}
          </span>
        </div>
      ))}
    </div>
  );
};

export function AnalyticsScreen({ isPhone }: AnalyticsScreenProps) {
  const [activeTab, setActiveTab] = useState<TimeframeMode>('days');
  const [isSectionOpen, setIsSectionOpen] = useState<boolean>(true);
  const [isExpandedGraphs, setIsExpandedGraphs] = useState<boolean>(true);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const initialMonday = useMemo(() => getWeekBounds(todayStr).startDate, [todayStr]);
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(initialMonday);
  const [availableWeeks, setAvailableWeeks] = useState<WeekOption[]>([]);
  const [isFullScreenGraph, setIsFullScreenGraph] = useState<boolean>(false);

  const [rankingSubTab, setRankingSubTab] = useState<'weekly' | 'daily'>('weekly');
  const [dailyRankingScope, setDailyRankingScope] = useState<'week' | 'all_time'>('week');
  const [dailyRankingWeekStart, setDailyRankingWeekStart] = useState<string>(initialMonday);

  const [expandedDayId, setExpandedDayId] = useState<string | null>(null);

  const [chartData, setChartData] = useState<any[]>([]);
  const [dailyBreakdowns, setDailyBreakdowns] = useState<DayBreakdown[]>([]);
  const [allTimeTopDays, setAllTimeTopDays] = useState<RankedDay[]>([]);
  const [summary, setSummary] = useState({
    hours: 0,
    tasks: 0,
    pomodoros: 0,
    completion: 0,
    peakHours: 0,
    peakLabel: '',
  });

  const loadAnalyticsData = async () => {
    const allLogs = await db.timeLogs.filter(l => !l.deleted).toArray();
    const allTasks = await db.tasks.filter(t => !t.deleted).toArray();

    const recordedDates = Array.from(
      new Set([...allLogs.map(l => l.date), ...allTasks.map(t => t.date), todayStr])
    ).filter(Boolean);
    const weeks = getAvailableWeeks(recordedDates);
    setAvailableWeeks(weeks);

    const now = new Date();

    const allUniqueDates = Array.from(new Set([...allLogs.map(l => l.date), ...allTasks.map(t => t.date)])).filter(Boolean);
    const historicalDays: DayBreakdown[] = allUniqueDates.map(iso => {
      const dayLogs = allLogs.filter(l => l.date === iso);
      const dayTasks = allTasks.filter(t => t.date === iso);
      const mins = dayLogs.reduce((sum, l) => sum + (l.minutes || 0), 0);
      const hours = Math.round((mins / 60) * 10) / 10;
      const completed = dayTasks.filter(t => t.isCompleted).length;
      const pomodoros = Math.round(mins / 25);

      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dayName = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
      const shortDisplay = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

      let topTaskId = '';
      let topMins = 0;
      const taskMinutesMap: Record<string, number> = {};
      for (const log of dayLogs) {
        taskMinutesMap[log.taskId] = (taskMinutesMap[log.taskId] || 0) + (log.minutes || 0);
      }
      for (const [tId, tMins] of Object.entries(taskMinutesMap)) {
        if (tMins > topMins) {
          topMins = tMins;
          topTaskId = tId;
        }
      }
      const topTask = dayTasks.find(t => t.id === topTaskId);
      const peakTaskName = topTask ? topTask.title : topMins > 0 ? 'Logged Focus' : 'None';

      return {
        date: iso,
        dayName: `${dayName} (${shortDisplay})`,
        hours,
        completedTasks: completed,
        totalTasks: dayTasks.length,
        pomodoros,
        peakTaskName,
        peakTaskMinutes: topMins,
        taskTitles: dayTasks.map(t => ({ title: t.title, completed: t.isCompleted })),
      };
    }).filter(d => d.hours > 0 || d.completedTasks > 0);

    const sortedAllTime = [...historicalDays].sort((a, b) => b.hours - a.hours || b.completedTasks - a.completedTasks).slice(0, 10);
    let allTimeRank = 1;
    const rankedAllTime: RankedDay[] = sortedAllTime.map((day, idx, arr) => {
      if (idx > 0) {
        const prev = arr[idx - 1];
        if (prev.hours !== day.hours || prev.completedTasks !== day.completedTasks) {
          allTimeRank = idx + 1;
        }
      }
      return {
        ...day,
        rank: allTimeRank,
        isTie: idx > 0 && arr[idx - 1].hours === day.hours && arr[idx - 1].completedTasks === day.completedTasks,
        hasData: true,
      };
    });
    setAllTimeTopDays(rankedAllTime);

    const currentWeekStart = activeTab === 'days' ? selectedWeekStart : initialMonday;
    const weekDates = getDaysInWeek(currentWeekStart);

    const weekDaysList: DayBreakdown[] = weekDates.map(iso => {
      const dayLogs = allLogs.filter(l => l.date === iso);
      const dayTasks = allTasks.filter(t => t.date === iso);

      const mins = dayLogs.reduce((sum, l) => sum + (l.minutes || 0), 0);
      const hours = Math.round((mins / 60) * 10) / 10;
      const completed = dayTasks.filter(t => t.isCompleted).length;
      const pomodoros = Math.round(mins / 25);

      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dayName = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
      const shortDisplay = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

      let topTaskId = '';
      let topMins = 0;
      const taskMinutesMap: Record<string, number> = {};
      for (const log of dayLogs) {
        taskMinutesMap[log.taskId] = (taskMinutesMap[log.taskId] || 0) + (log.minutes || 0);
      }
      for (const [tId, tMins] of Object.entries(taskMinutesMap)) {
        if (tMins > topMins) {
          topMins = tMins;
          topTaskId = tId;
        }
      }
      const topTask = dayTasks.find(t => t.id === topTaskId);
      const peakTaskName = topTask ? topTask.title : topMins > 0 ? 'Logged Focus' : 'None';

      return {
        date: iso,
        dayName: `${dayName} (${shortDisplay})`,
        hours,
        completedTasks: completed,
        totalTasks: dayTasks.length,
        pomodoros,
        peakTaskName,
        peakTaskMinutes: topMins,
        taskTitles: dayTasks.map(t => ({ title: t.title, completed: t.isCompleted })),
      };
    });

    const orderedForDisplay = [...weekDaysList].sort((a, b) => b.date.localeCompare(a.date));
    setDailyBreakdowns(orderedForDisplay);

    let points: { label: string; dateKeys: string[] }[] = [];

    if (activeTab === 'days') {
      points = weekDaysList.map(d => {
        const parts = d.dayName.split(' ');
        const dayShort = parts[0]?.slice(0, 3) || 'DAY';
        const dateShort = d.date.slice(5);
        return {
          label: `${dayShort} (${dateShort})`,
          dateKeys: [d.date],
        };
      });
    } else if (activeTab === 'weeks' || activeTab === 'ranking') {
      for (let i = 7; i >= 0; i--) {
        const weekDatesArr: string[] = [];
        const start = new Date(now);
        start.setDate(start.getDate() - (i * 7 + 6));
        for (let day = 0; day < 7; day++) {
          const curr = new Date(start);
          curr.setDate(curr.getDate() + day);
          weekDatesArr.push(curr.toLocaleDateString('en-CA'));
        }
        points.push({ label: `W${8 - i}`, dateKeys: weekDatesArr });
      }
    } else if (activeTab === 'months') {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const monthStr = d.toLocaleDateString('en-US', { month: 'short' });
        const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const daysInMonth: string[] = [];
        const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        for (let day = 1; day <= lastDay; day++) {
          daysInMonth.push(`${prefix}-${String(day).padStart(2, '0')}`);
        }
        points.push({ label: monthStr, dateKeys: daysInMonth });
      }
    } else {
      for (let i = 2; i >= 0; i--) {
        const year = now.getFullYear() - i;
        const yearDays: string[] = [];
        const start = new Date(year, 0, 1);
        const end = new Date(year, 11, 31);
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          yearDays.push(d.toLocaleDateString('en-CA'));
        }
        points.push({ label: `${year}`, dateKeys: yearDays });
      }
    }

    let totalMins = 0;
    let totalCompleted = 0;
    let totalAllTasks = 0;
    let peakH = 0;
    let peakLbl = '';

    const aggregated = points.map(pt => {
      const logs = allLogs.filter(l => pt.dateKeys.includes(l.date));
      const tasks = allTasks.filter(t => pt.dateKeys.includes(t.date));
      const completed = tasks.filter(t => t.isCompleted).length;

      const mins = logs.reduce((acc, l) => acc + (l.minutes || 0), 0);
      const hours = Math.round((mins / 60) * 10) / 10;
      const pomodoros = Math.round(mins / 25);

      totalMins += mins;
      totalCompleted += completed;
      totalAllTasks += tasks.length;

      if (hours > peakH) {
        peakH = hours;
        peakLbl = pt.label;
      }

      return {
        label: pt.label,
        hours,
        tasks: completed,
        totalTasks: tasks.length,
        pomodoros,
      };
    });

    const hoursTotal = Math.round((totalMins / 60) * 10) / 10;
    const completionRate = totalAllTasks > 0 ? Math.round((totalCompleted / totalAllTasks) * 100) : 0;

    setChartData(aggregated);
    setSummary({
      hours: hoursTotal,
      tasks: totalCompleted,
      pomodoros: Math.round(totalMins / 25),
      completion: completionRate,
      peakHours: peakH,
      peakLabel: peakLbl || 'None',
    });
  };

  useEffect(() => {
    loadAnalyticsData();
    const unsubscribe = syncEngine.subscribe(() => {
      loadAnalyticsData();
    });
    return () => unsubscribe();
  }, [activeTab, selectedWeekStart]);

  const handleTabClick = (tab: TimeframeMode | 'daily_ranking') => {
    if (tab === 'daily_ranking') {
      setActiveTab('ranking');
      setRankingSubTab('daily');
      setIsSectionOpen(true);
      return;
    }
    if (tab === 'ranking') {
      if (activeTab === 'ranking' && rankingSubTab === 'weekly') {
        setIsSectionOpen(prev => !prev);
      } else {
        setActiveTab('ranking');
        setRankingSubTab('weekly');
        setIsSectionOpen(true);
      }
      return;
    }
    if (activeTab === tab) {
      setIsSectionOpen(prev => !prev);
    } else {
      setActiveTab(tab);
      setIsSectionOpen(true);
    }
  };

  const weeklyRanking = useMemo(() => {
    const last7 = dailyBreakdowns.slice(0, 7);
    return [...last7].sort((a, b) => b.hours - a.hours || b.completedTasks - a.completedTasks);
  }, [dailyBreakdowns]);

  const [dailyRankingDays, setDailyRankingDays] = useState<RankedDay[]>([]);
  useEffect(() => {
    async function loadDailyRankingWeek() {
      const allLogs = await db.timeLogs.filter(l => !l.deleted).toArray();
      const allTasks = await db.tasks.filter(t => !t.deleted).toArray();

      const weekDates = getDaysInWeek(dailyRankingWeekStart);
      const daysList: DayBreakdown[] = weekDates.map(iso => {
        const dayLogs = allLogs.filter(l => l.date === iso);
        const dayTasks = allTasks.filter(t => t.date === iso);
        const mins = dayLogs.reduce((sum, l) => sum + (l.minutes || 0), 0);
        const hours = Math.round((mins / 60) * 10) / 10;
        const completed = dayTasks.filter(t => t.isCompleted).length;
        const pomodoros = Math.round(mins / 25);

        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        const dayName = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toUpperCase();
        const shortDisplay = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

        let topTaskId = '';
        let topMins = 0;
        const taskMinutesMap: Record<string, number> = {};
        for (const log of dayLogs) {
          taskMinutesMap[log.taskId] = (taskMinutesMap[log.taskId] || 0) + (log.minutes || 0);
        }
        for (const [tId, tMins] of Object.entries(taskMinutesMap)) {
          if (tMins > topMins) {
            topMins = tMins;
            topTaskId = tId;
          }
        }
        const topTask = dayTasks.find(t => t.id === topTaskId);
        const peakTaskName = topTask ? topTask.title : topMins > 0 ? 'Logged Focus' : 'None';

        return {
          date: iso,
          dayName: `${dayName} (${shortDisplay})`,
          hours,
          completedTasks: completed,
          totalTasks: dayTasks.length,
          pomodoros,
          peakTaskName,
          peakTaskMinutes: topMins,
          taskTitles: dayTasks.map(t => ({ title: t.title, completed: t.isCompleted })),
        };
      });

      const sorted = [...daysList].sort((a, b) => b.hours - a.hours || b.completedTasks - a.completedTasks);
      let rank = 1;
      const ranked: RankedDay[] = sorted.map((day, idx, arr) => {
        if (idx > 0) {
          const prev = arr[idx - 1];
          if (prev.hours !== day.hours || prev.completedTasks !== day.completedTasks) {
            rank = idx + 1;
          }
        }
        return {
          ...day,
          rank,
          isTie: idx > 0 && arr[idx - 1].hours === day.hours && arr[idx - 1].completedTasks === day.completedTasks,
          hasData: day.hours > 0 || day.totalTasks > 0,
        };
      });

      setDailyRankingDays(ranked);
    }

    loadDailyRankingWeek();
  }, [dailyRankingWeekStart]);

  const currentWeekIdx = availableWeeks.findIndex(w => w.startDate === selectedWeekStart);
  const canGoPrevWeek = currentWeekIdx < availableWeeks.length - 1;
  const canGoNextWeek = currentWeekIdx > 0;

  const handleShiftWeek = (delta: number) => {
    const nextIdx = currentWeekIdx - delta;
    if (nextIdx >= 0 && nextIdx < availableWeeks.length) {
      setSelectedWeekStart(availableWeeks[nextIdx].startDate);
    }
  };

  const dailyRankIdx = availableWeeks.findIndex(w => w.startDate === dailyRankingWeekStart);
  const canGoPrevDailyRank = dailyRankIdx < availableWeeks.length - 1;
  const canGoNextDailyRank = dailyRankIdx > 0;

  const handleDailyRankingShift = (delta: number) => {
    const nextIdx = dailyRankIdx - delta;
    if (nextIdx >= 0 && nextIdx < availableWeeks.length) {
      setDailyRankingWeekStart(availableWeeks[nextIdx].startDate);
    }
  };

  const cards = [
    {
      label: 'HOURS TAKEN',
      value: `${summary.hours}h`,
      sub: 'Total focused work',
      icon: <Clock size={18} aria-hidden="true" />,
    },
    {
      label: 'TASKS COMPLETED',
      value: summary.tasks,
      sub: `${summary.completion}% completion rate`,
      icon: <CheckCircle2 size={18} aria-hidden="true" />,
    },
    {
      label: 'POMODORO SESSIONS',
      value: `${summary.pomodoros} 🍅`,
      sub: '25m Focus blocks',
      icon: <Flame size={18} aria-hidden="true" />,
    },
    {
      label: 'PEAK FOCUS',
      value: `${summary.peakHours}h`,
      sub: summary.peakLabel ? `On ${summary.peakLabel}` : 'Best period',
      icon: <Target size={18} aria-hidden="true" />,
    },
  ];

  const chartHeightPrimary = isExpandedGraphs ? (isPhone ? 280 : 360) : (isPhone ? 180 : 220);
  const chartHeightSecondary = isExpandedGraphs ? (isPhone ? 240 : 300) : (isPhone ? 160 : 200);

  const selectedWeekObj = availableWeeks.find(w => w.startDate === selectedWeekStart) || availableWeeks[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', width: '100%' }}>
      {/* ── 1. HEADER & CONTROLS ── */}
      <div className={`v-card ${styles.toolbar}`}>
        <div className={styles.toolbarTop}>
          <h1 className={`font-bloody ${styles.toolbarTitle}`}>ANALYTICS</h1>
          <div className={styles.toolbarActions}>
            <button
              type="button"
              onClick={() => setIsFullScreenGraph(true)}
              className={`v-pill-btn v-pill-btn-primary ${styles.iconButton}`}
              aria-label="Open full-screen analytics graph"
              aria-haspopup="dialog"
            >
              <Maximize2 size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setIsExpandedGraphs(prev => !prev)}
              className={`v-pill-btn ${styles.iconButton}`}
              aria-label={isExpandedGraphs ? 'Compress analytics graphs' : 'Expand analytics graphs'}
              aria-pressed={isExpandedGraphs}
            >
              {isExpandedGraphs ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className={styles.viewToolbar} role="group" aria-label="Analytics views">
          <button
            type="button"
            onClick={() => handleTabClick('days')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'days' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Daily analytics"
            aria-pressed={activeTab === 'days' && isSectionOpen}
          ><Calendar size={18} aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => handleTabClick('weeks')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'weeks' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Weekly analytics"
            aria-pressed={activeTab === 'weeks' && isSectionOpen}
          ><Layers size={18} aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => handleTabClick('months')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'months' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Monthly analytics"
            aria-pressed={activeTab === 'months' && isSectionOpen}
          ><BarChart3 size={18} aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => handleTabClick('year')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'year' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Yearly analytics"
            aria-pressed={activeTab === 'year' && isSectionOpen}
          ><Award size={18} aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => handleTabClick('ranking')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'ranking' && rankingSubTab === 'weekly' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Weekly ranking"
            aria-pressed={activeTab === 'ranking' && rankingSubTab === 'weekly' && isSectionOpen}
          ><Trophy size={18} aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => handleTabClick('daily_ranking')}
            className={`v-pill-btn ${styles.viewButton}${activeTab === 'ranking' && rankingSubTab === 'daily' && isSectionOpen ? ' v-pill-btn-primary' : ''}`}
            aria-label="Daily ranking"
            aria-pressed={activeTab === 'ranking' && rankingSubTab === 'daily' && isSectionOpen}
          ><Medal size={18} aria-hidden="true" /></button>
        </div>
      </div>

      {/* ── 2. FOUR SUMMARY METRIC CARDS (3D TILT + TOUCH FALLBACK) ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isPhone ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
          gap: 'var(--space-4)',
        }}
      >
        {cards.map(c => (
          <MetricTiltCard
            key={c.label}
            label={c.label}
            value={c.value}
            sub={c.sub}
            icon={c.icon}
            isPhone={isPhone}
          />
        ))}
      </div>

      {/* ── 3. EXPANDABLE SECTION ── */}
      {isSectionOpen && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
          {activeTab === 'ranking' && (
            <div
              className="v-card"
              style={{
                padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-4)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                  {rankingSubTab === 'weekly' ? (
                    <Trophy size={24} color="var(--accent)" aria-hidden="true" />
                  ) : (
                    <Medal size={24} color="var(--accent)" aria-hidden="true" />
                  )}
                  <div>
                    <h2
                      className="font-bloody"
                      style={{
                        fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)',
                        margin: 0,
                        color: 'var(--text-primary)',
                        lineHeight: 'var(--leading-tight)',
                      }}
                    >
                      {rankingSubTab === 'weekly' ? 'WEEKLY PRODUCTIVITY RANKING' : 'DAILY PRODUCTIVITY RANKING'}
                    </h2>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                      {rankingSubTab === 'weekly'
                        ? 'Leaderboard of your most focused days in the past 7 days'
                        : 'Leaderboard of individual days across weeks with tie-breaking and historical navigation'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-2)', background: 'var(--surface-2)', padding: 'var(--space-1)', borderRadius: 'var(--radius-md)' }}>
                  <button
                    type="button"
                    onClick={() => setRankingSubTab('weekly')}
                    className={`v-pill-btn ${styles.iconButton}${rankingSubTab === 'weekly' ? ' v-pill-btn-primary' : ''}`}
                    aria-label="Weekly ranking"
                    aria-pressed={rankingSubTab === 'weekly'}
                  >
                    <Trophy size={17} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRankingSubTab('daily')}
                    className={`v-pill-btn ${styles.iconButton}${rankingSubTab === 'daily' ? ' v-pill-btn-primary' : ''}`}
                    aria-label="Daily ranking"
                    aria-pressed={rankingSubTab === 'daily'}
                  >
                    <Medal size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {rankingSubTab === 'daily' && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 'var(--space-3)',
                    padding: 'var(--space-3) var(--space-4)',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--surface-2)',
                  }}
                >
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <button
                      type="button"
                      onClick={() => setDailyRankingScope('week')}
                      className={`v-pill-btn ${styles.iconButton}${dailyRankingScope === 'week' ? ' v-pill-btn-primary' : ''}`}
                      aria-label="Selected week"
                      aria-pressed={dailyRankingScope === 'week'}
                    >
                      <Calendar size={17} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDailyRankingScope('all_time')}
                      className={`v-pill-btn ${styles.iconButton}${dailyRankingScope === 'all_time' ? ' v-pill-btn-primary' : ''}`}
                      aria-label="All-time top ten days"
                      aria-pressed={dailyRankingScope === 'all_time'}
                    >
                      <Trophy size={17} aria-hidden="true" />
                    </button>
                  </div>

                  {dailyRankingScope === 'week' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => handleDailyRankingShift(-1)}
                        disabled={!canGoPrevDailyRank}
                        className={`v-pill-btn ${styles.iconButton}`}
                        aria-label="Previous week"
                      >
                        <ChevronLeft size={17} aria-hidden="true" />
                      </button>

                      <select
                        value={dailyRankingWeekStart}
                        onChange={e => setDailyRankingWeekStart(e.target.value)}
                        aria-label="Choose ranking week"
                        className="v-input"
                        style={{ width: 'auto' }}
                      >
                        {availableWeeks.map(w => (
                          <option key={w.startDate} value={w.startDate}>
                            {w.isCurrentWeek ? `⭐ Current: ${w.weekLabel}` : w.weekLabel}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleDailyRankingShift(1)}
                        disabled={!canGoNextDailyRank}
                        className={`v-pill-btn ${styles.iconButton}`}
                        aria-label="Next week"
                      >
                        <ChevronRight size={17} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {rankingSubTab === 'weekly' ? (
                  weeklyRanking.map((day, idx) => {
                    const rankIcons = ['🥇', '🥈', '🥉', '#4', '#5', '#6', '#7'];
                    const isTop3 = idx < 3;
                    const completionPct = day.totalTasks > 0 ? Math.round((day.completedTasks / day.totalTasks) * 100) : 0;

                    return (
                      <div
                        key={day.date}
                        style={{
                          padding: 'var(--space-4)',
                          borderRadius: 'var(--radius-md)',
                          background: isTop3 ? 'var(--accent-muted)' : 'var(--surface-2)',
                          border: `1px solid ${isTop3 ? 'var(--accent-border)' : 'transparent'}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 'var(--space-3)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                          <span style={{ fontSize: 'var(--text-lg)', width: 32, textAlign: 'center', fontWeight: 700 }}>
                            {rankIcons[idx] || `#${idx + 1}`}
                          </span>
                          <div>
                            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                              {day.dayName}
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                              Peak Task: <strong>{day.peakTaskName}</strong> {day.peakTaskMinutes > 0 ? `(${day.peakTaskMinutes}m)` : ''}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                              {day.hours}h
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Hours Taken</div>
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                              {day.completedTasks} / {day.totalTasks} ({completionPct}%)
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Tasks Done</div>
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                              {day.pomodoros} 🍅
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Sessions</div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  (() => {
                    const listToRender = dailyRankingScope === 'week' ? dailyRankingDays : allTimeTopDays;
                    if (listToRender.length === 0 || !listToRender.some(d => d.hours > 0 || d.completedTasks > 0)) {
                      return (
                        <div
                          style={{
                            padding: 'var(--space-6)',
                            textAlign: 'center',
                            color: 'var(--text-muted)',
                            background: 'var(--surface-2)',
                            borderRadius: 'var(--radius-md)',
                          }}
                        >
                          <Calendar size={28} color="var(--accent)" style={{ margin: '0 auto var(--space-2)' }} aria-hidden="true" />
                          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                            No activity recorded to rank for this week
                          </div>
                          <div style={{ fontSize: 'var(--text-xs)', marginTop: 'var(--space-1)' }}>
                            Complete tasks or log focus timer blocks to see daily leaderboard rankings.
                          </div>
                        </div>
                      );
                    }

                    return listToRender.map((day) => {
                      const rankBadge =
                        day.rank === 1 ? '🥇' : day.rank === 2 ? '🥈' : day.rank === 3 ? '🥉' : `#${day.rank}`;
                      const isTop3 = day.rank <= 3;
                      const completionPct = day.totalTasks > 0 ? Math.round((day.completedTasks / day.totalTasks) * 100) : 0;

                      return (
                        <div
                          key={day.date}
                          style={{
                            padding: 'var(--space-4)',
                            borderRadius: 'var(--radius-md)',
                            background: isTop3 ? 'var(--accent-muted)' : 'var(--surface-2)',
                            border: `1px solid ${isTop3 ? 'var(--accent-border)' : 'transparent'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 'var(--space-3)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                            <span style={{ fontSize: 'var(--text-lg)', width: 32, textAlign: 'center', fontWeight: 700 }}>
                              {rankBadge}
                            </span>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                                <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                                  {day.dayName}
                                </span>
                                {day.isTie && <span className="v-status-badge">Tie</span>}
                              </div>
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                                Peak Task: <strong>{day.peakTaskName}</strong> {day.peakTaskMinutes > 0 ? `(${day.peakTaskMinutes}m)` : ''}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                                {day.hours}h
                              </div>
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Focus Time</div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                                {day.completedTasks} / {day.totalTasks} ({completionPct}%)
                              </div>
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Tasks Done</div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              <div style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                                {day.pomodoros} 🍅
                              </div>
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Sessions</div>
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()
                )}
              </div>
            </div>
          )}

          {activeTab === 'days' && (
            <div
              className="v-card"
              style={{
                padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-4)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                <h2
                  className="font-bloody"
                  style={{
                    fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)',
                    margin: 0,
                    color: 'var(--text-primary)',
                    lineHeight: 'var(--leading-tight)',
                  }}
                >
                  DAILY ANALYTICS BREAKDOWN ({selectedWeekObj?.weekLabel || 'Current Week'})
                </h2>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => handleShiftWeek(-1)}
                    disabled={!canGoPrevWeek}
                    className={`v-pill-btn ${styles.iconButton}`}
                    aria-label="Previous week"
                  >
                    <ChevronLeft size={17} aria-hidden="true" />
                  </button>

                  <select
                    value={selectedWeekStart}
                    onChange={e => setSelectedWeekStart(e.target.value)}
                    aria-label="Choose analytics week"
                    className="v-input"
                    style={{ width: 'auto' }}
                  >
                    {availableWeeks.map(w => (
                      <option key={w.startDate} value={w.startDate}>
                        {w.isCurrentWeek ? `⭐ Current: ${w.weekLabel}` : w.weekLabel}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleShiftWeek(1)}
                    disabled={!canGoNextWeek}
                    className={`v-pill-btn ${styles.iconButton}`}
                    aria-label="Next week"
                  >
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>

                  {!selectedWeekObj?.isCurrentWeek && (
                    <button
                      type="button"
                      onClick={() => setSelectedWeekStart(initialMonday)}
                      className={`v-pill-btn ${styles.iconButton}`}
                      style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                      aria-label="Jump to current week"
                    >
                      <RotateCcw size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {dailyBreakdowns.map(day => {
                  const isDayExpanded = expandedDayId === day.date;
                  const completionPct = day.totalTasks > 0 ? Math.round((day.completedTasks / day.totalTasks) * 100) : 0;

                  return (
                    <div
                      key={day.date}
                      style={{
                        borderRadius: 'var(--radius-md)',
                        background: isDayExpanded ? 'var(--accent-muted)' : 'var(--surface-2)',
                        border: `1px solid ${isDayExpanded ? 'var(--accent-border)' : 'transparent'}`,
                        overflow: 'hidden',
                      }}
                    >
                      <button
                        type="button"
                        className={styles.dayToggle}
                        onClick={() => setExpandedDayId(isDayExpanded ? null : day.date)}
                        aria-expanded={isDayExpanded}
                        aria-label={`${day.dayName}: ${day.hours} focus hours, ${day.completedTasks} of ${day.totalTasks} tasks completed, ${day.pomodoros} pomodoro sessions. ${isDayExpanded ? 'Collapse' : 'Expand'} details.`}
                        style={{
                          padding: isPhone ? 'var(--space-3)' : 'var(--space-4)',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {day.dayName}
                          </span>
                          {day.hours > 0 && (
                            <span
                              className="v-status-badge"
                              style={{ background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }}
                            >
                              {day.hours}h focus
                            </span>
                          )}
                        </span>

                        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-primary)', fontWeight: 600 }}>
                            ⏱️ {day.hours}h
                          </span>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            ✓ {day.completedTasks}/{day.totalTasks} ({completionPct}%)
                          </span>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            🍅 {day.pomodoros}
                          </span>
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontWeight: 500 }}>
                            🎯 {day.peakTaskName}
                          </span>

                          <span className={`v-circle-btn ${styles.dayChevron}`} aria-hidden="true">
                            {isDayExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                          </span>
                        </span>
                      </button>

                      {isDayExpanded && (
                        <div
                          id={`analytics-day-${day.date}`}
                          style={{
                            padding: 'var(--space-4)',
                            borderTop: '1px solid var(--border)',
                            display: 'grid',
                            gridTemplateColumns: isPhone ? '1fr' : 'repeat(4, 1fr)',
                            gap: 'var(--space-3)',
                          }}
                        >
                          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)' }}>
                            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)' }}>HOURS TAKEN</div>
                            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 'var(--space-1)', fontFamily: 'var(--font-mono)' }}>
                              {day.hours} hours
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                              Actual focus recorded
                            </div>
                          </div>

                          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)' }}>
                            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)' }}>TASKS COMPLETED</div>
                            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 'var(--space-1)', fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                              {day.completedTasks} of {day.totalTasks}
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                              {completionPct}% completion rate
                            </div>
                          </div>

                          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)' }}>
                            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)' }}>POMODORO SESSIONS</div>
                            <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 'var(--space-1)', fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                              {day.pomodoros} blocks
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                              25m focus + 5m break
                            </div>
                          </div>

                          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)' }}>
                            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)' }}>PEAK FOCUS TASK</div>
                            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, marginTop: 'var(--space-1)', color: 'var(--text-primary)' }}>
                              {day.peakTaskName}
                            </div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                              {day.peakTaskMinutes > 0 ? `${day.peakTaskMinutes}m invested` : 'No task logs'}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chart 1: Focus Hours and Tasks */}
          <div
            className="v-card"
            style={{
              padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-4)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <TrendingUp size={20} color="var(--accent)" aria-hidden="true" />
                <h2
                  className="font-bloody"
                  style={{
                    fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)',
                    margin: 0,
                    color: 'var(--text-primary)',
                    lineHeight: 'var(--leading-tight)',
                  }}
                >
                  FOCUS HOURS TAKEN ({activeTab === 'days' ? `${selectedWeekObj?.weekLabel || 'WEEK'}` : activeTab.toUpperCase()})
                </h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--accent)', fontFamily: 'var(--font-mono)' }}>
                  Total: {summary.hours}h
                </span>
                <button
                  type="button"
                  onClick={() => setIsFullScreenGraph(true)}
                  className="v-circle-btn"
                  aria-label="Open full-screen analytics graph"
                >
                  <Maximize2 size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div style={{ width: '100%', height: chartHeightPrimary }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="focusHoursGlow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.05} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 5" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-muted)', fontSize: 12, fontWeight: 500 }}
                    stroke="var(--border)"
                  />
                  <YAxis
                    yAxisId="hours"
                    tick={{ fill: 'var(--text-muted)', fontSize: 12, fontWeight: 500 }}
                    stroke="var(--border)"
                    unit="h"
                  />
                  <YAxis yAxisId="tasks" orientation="right" hide />
                  <Tooltip content={<GlassTooltip />} />
                  <Bar
                    dataKey="hours"
                    name="Hours Taken"
                    yAxisId="hours"
                    fill="url(#focusHoursGlow)"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={38}
                  />
                  <Line
                    type="monotone"
                    dataKey="tasks"
                    name="Tasks Completed"
                    yAxisId="tasks"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    dot={({ cx = 0, cy = 0 }) => (
                      <path
                        d={`M ${cx} ${cy - 4} L ${cx + 4} ${cy} L ${cx} ${cy + 4} L ${cx - 4} ${cy} Z`}
                        fill="var(--accent)"
                        stroke="var(--surface)"
                        strokeWidth={1.5}
                      />
                    )}
                    activeDot={{ r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Tasks Completed */}
          <div
            className="v-card"
            style={{
              padding: isPhone ? 'var(--space-4)' : 'var(--space-6)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-4)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <CheckCircle2 size={20} color="var(--accent)" aria-hidden="true" />
                <div>
                  <h2
                    className="font-bloody"
                    style={{
                      fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)',
                      margin: 0,
                      color: 'var(--text-primary)',
                      lineHeight: 'var(--leading-tight)',
                    }}
                  >
                    TASKS COMPLETED ({activeTab === 'days' ? `${selectedWeekObj?.weekLabel || 'WEEK'}` : activeTab.toUpperCase()})
                  </h2>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 2 }}>
                    Finished tasks vs planned tasks
                  </div>
                </div>
              </div>
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                Completed: {summary.tasks}
              </span>
            </div>

            <div style={{ width: '100%', height: chartHeightSecondary }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-muted)', fontSize: 12, fontWeight: 500 }}
                    stroke="var(--border)"
                  />
                  <YAxis
                    tick={{ fill: 'var(--text-muted)', fontSize: 12, fontWeight: 500 }}
                    stroke="var(--border)"
                    allowDecimals={false}
                  />
                  <Tooltip content={<GlassTooltip />} />
                  <Bar
                    dataKey="tasks"
                    name="Tasks Completed"
                    fill="var(--accent)"
                    radius={[8, 8, 0, 0]}
                    maxBarSize={44}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      <FullScreenDailyGraphModal
        isOpen={isFullScreenGraph}
        onClose={() => setIsFullScreenGraph(false)}
        selectedWeekStart={selectedWeekStart}
        onSelectWeekStart={(start) => setSelectedWeekStart(start)}
        availableWeeks={availableWeeks}
        chartData={chartData}
        summary={summary}
        isPhone={isPhone}
      />
    </div>
  );
}