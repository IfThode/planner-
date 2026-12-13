'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { db, mergeDayUpdate } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import { deduplicateConflictMarkers } from '@/lib/sync/syncLogic';
import {
  StickyNote, Sparkles, Clock, Save, Check
} from 'lucide-react';
import type { DayReview } from '@/types';
import { VisualRichEditor } from './VisualRichEditor';

interface NoteScreenProps {
  currentDate: string;
  onChangeDate: (date: string) => void;
  isPhone: boolean;
}

export function NoteScreen({ currentDate, onChangeDate, isPhone }: NoteScreenProps) {
  const [quickNote, setQuickNote] = useState('');
  const [activeTab, setActiveTab] = useState<'quick' | 'reflection'>('quick');
  const [review, setReview] = useState<DayReview>({
    worked: '',
    blocked: '',
    change: '',
    obstacles: '',
    happened: '',
    solved: '',
    betterTomorrow: '',
  });

  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const lastLocalEditAtRef = useRef<number>(0);

  useEffect(() => {
    const unsub = syncEngine.subscribe(state => {
      setCountdown(state.secondsUntilSync ?? null);
    });
    return () => unsub();
  }, []);

  const loadData = useCallback(async () => {
    const day = await db.days.get(currentDate);
    if (day) {
      setQuickNote(day.sheetData?.notes ? deduplicateConflictMarkers(day.sheetData.notes) : '');
      setReview({
        worked: day.review?.worked || '',
        blocked: day.review?.blocked || '',
        change: day.review?.change || '',
        obstacles: day.review?.obstacles || '',
        happened: day.review?.happened || '',
        solved: day.review?.solved || '',
        betterTomorrow: day.review?.betterTomorrow || '',
      });
    } else {
      setQuickNote('');
      setReview({
        worked: '',
        blocked: '',
        change: '',
        obstacles: '',
        happened: '',
        solved: '',
        betterTomorrow: '',
      });
    }
  }, [currentDate]);

  useEffect(() => {
    loadData();
    const unsubRemote = syncEngine.subscribeRemoteChanges(() => {
      if (!isSaving && Date.now() - lastLocalEditAtRef.current > 1500) {
        void loadData();
      }
    });
    return () => unsubRemote();
  }, [loadData, isSaving]);

  const saveToDb = async (newNotes: string, newReview: DayReview, triggerSync = false) => {
    if (triggerSync && isSaving) return;
    if (triggerSync) setIsSaving(true);
    lastLocalEditAtRef.current = Date.now();
    try {
      const now = Date.now();
      const cleanedNotes = deduplicateConflictMarkers(newNotes);
      await mergeDayUpdate(currentDate, existing => ({
        sheetData: {
          notes: cleanedNotes,
          notesUpdatedAt: cleanedNotes !== (existing.sheetData?.notes || '')
            ? now
            : (existing.sheetData?.notesUpdatedAt ?? now),
        },
        review: newReview,
        updatedAt: now,
      }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);

      if (triggerSync) {
        await syncEngine.triggerSync();
      } else {
        syncEngine.notifyLocalMutation();
      }
    } finally {
      if (triggerSync) setIsSaving(false);
    }
  };

  const handleQuickNoteChange = (val: string) => {
    setQuickNote(val);
    saveToDb(val, review, false);
  };

  const handleReviewChange = (field: keyof DayReview, val: string) => {
    const next = { ...review, [field]: val };
    setReview(next);
    saveToDb(quickNote, next, false);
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

  const formatCountdown = (sec: number | null) => {
    if (sec === null || sec <= 0) return '0s';
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    if (mins > 0) return `${mins}m ${rem}s`;
    return `${rem}s`;
  };

  return (
    <div className="ui-page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {/* ── Date Navigation & Status Bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <button
          type="button"
          onClick={() => shiftDate(-1)}
          className="v-circle-btn"
          style={{ flexShrink: 0 }}
          aria-label="Previous day"
        >
          ‹
        </button>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <div className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-lg)' : 'var(--text-xl)', fontWeight: 700, letterSpacing: '0.05em', lineHeight: 'var(--leading-tight)' }}>
            {dayName}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
            {currentDate}
          </div>
        </div>
        <button
          type="button"
          onClick={() => shiftDate(1)}
          className="v-circle-btn"
          style={{ flexShrink: 0 }}
          aria-label="Next day"
        >
          ›
        </button>
      </div>

      {/* ── Action Bar with 2-minute Countdown and Tabs ── */}
      <div
        className="v-card"
        style={{
          padding: 'var(--space-4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveTab('quick')}
            className={`v-pill-btn${activeTab === 'quick' ? ' v-pill-btn-primary' : ''}`}
          >
            <StickyNote size={15} aria-hidden="true" />
            <span>Quick Notes</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reflection')}
            className={`v-pill-btn${activeTab === 'reflection' ? ' v-pill-btn-primary' : ''}`}
          >
            <Sparkles size={15} aria-hidden="true" />
            <span>Daily Reflection</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          {countdown !== null && countdown > 0 ? (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: 'var(--space-1)', fontWeight: 500 }}>
              <Clock size={13} aria-hidden="true" /> Unsaved changes ({formatCountdown(countdown)})
            </span>
          ) : saved ? (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 'var(--space-1)', fontWeight: 500 }}>
              <Check size={13} aria-hidden="true" /> Saved
            </span>
          ) : (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Auto-saves 2m after edit</span>
          )}

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void saveToDb(quickNote, review, true)}
            className="v-pill-btn v-pill-btn-primary"
            title="Save immediately without waiting for the 2-minute timer"
          >
            <Save size={14} aria-hidden="true" />
            <span>{isSaving ? 'Saving…' : 'Save Now'}</span>
          </button>
        </div>
      </div>

      {/* ── Tab Content: Quick Notes ── */}
      {activeTab === 'quick' && (
        <div className="v-card" style={{ padding: 'var(--space-6)' }}>
          <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '0.06em', display: 'block', marginBottom: 'var(--space-3)' }}>
            QUICK NOTES &amp; THOUGHTS (VISUAL RICH TEXT)
          </label>
          <VisualRichEditor
            value={quickNote}
            onChange={handleQuickNoteChange}
            placeholder="Jot down anything — ideas, links, brainstorms, reminders... Format words with bold, colors, and highlights visually!"
            minHeight={320}
          />
        </div>
      )}

      {/* ── Tab Content: Daily Reflection Questions ── */}
      {activeTab === 'reflection' && (
        <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="v-card" style={{ padding: 'var(--space-4)' }}>
            <label style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 'var(--space-3)' }}>
              What obstacles did I face today?
            </label>
            <VisualRichEditor
              value={review.obstacles || ''}
              onChange={val => handleReviewChange('obstacles', val)}
              placeholder="Distractions, roadblocks, mental blocks, unforeseen delays..."
              minHeight={100}
            />
          </div>

          <div className="v-card" style={{ padding: 'var(--space-4)' }}>
            <label style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 'var(--space-3)' }}>
              What happened?
            </label>
            <VisualRichEditor
              value={review.happened || ''}
              onChange={val => handleReviewChange('happened', val)}
              placeholder="What took place during the day? Unexpected events, context changes..."
              minHeight={100}
            />
          </div>

          <div className="v-card" style={{ padding: 'var(--space-4)' }}>
            <label style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 'var(--space-3)' }}>
              How did I solve it?
            </label>
            <VisualRichEditor
              value={review.solved || ''}
              onChange={val => handleReviewChange('solved', val)}
              placeholder="What worked? How did you pivot, adapt, or overcome the issues?"
              minHeight={100}
            />
          </div>

          <div className="v-card" style={{ padding: 'var(--space-4)' }}>
            <label style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', display: 'block', marginBottom: 'var(--space-3)' }}>
              What could I do better tomorrow?
            </label>
            <VisualRichEditor
              value={review.betterTomorrow || ''}
              onChange={val => handleReviewChange('betterTomorrow', val)}
              placeholder="What one adjustment will improve tomorrow's focus and outcome?"
              minHeight={100}
            />
          </div>
        </div>
      )}
    </div>
  );
}