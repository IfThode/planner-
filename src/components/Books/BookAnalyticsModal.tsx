'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/apiClient';
import { useCardTilt } from '@/lib/hooks/useCardTilt';
import { FormattedMessage } from '@/components/Chat/FormattedMessage';
import { defaultPostingTimes, type BookAssignmentRecord, type BookPageRecord, type BookRecord, type BookLearningPackage, type QuizQuestionItem } from '@/lib/books/types';
import { describeScheduleRemaining } from '@/lib/date/bookDeliverySchedule';
import { InteractiveQuizCard } from './InteractiveQuizCard';

interface BookAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  book: BookRecord;
  assignments: BookAssignmentRecord[];
  onBookUpdated: (book: BookRecord) => void;
  onAssignmentsUpdated: (assignments: BookAssignmentRecord[]) => void;
  onSendNow?: (assignment: BookAssignmentRecord) => Promise<void>;
  initialTab?: 'overview' | 'pages' | 'schedule' | 'quiz';
  initialQuizAssignmentId?: string;
}

function OverviewKpiCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub: React.ReactNode;
}) {
  const tilt = useCardTilt(6);
  return (
    <div
      {...tilt}
      className="v-card v-card--interactive ui-tilt-card"
      style={{
        padding: 'var(--space-4)',
        background: 'var(--surface-2)',
      }}
    >
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
        {label}
      </div>
      <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--text-primary)', marginTop: 'var(--space-1)', lineHeight: 'var(--leading-tight)' }}>
        {value}
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: 'var(--space-1)' }}>
        {sub}
      </div>
    </div>
  );
}

export function BookAnalyticsModal({
  isOpen,
  onClose,
  book,
  assignments,
  onBookUpdated,
  onAssignmentsUpdated,
  onSendNow,
  initialTab,
  initialQuizAssignmentId,
}: BookAnalyticsModalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'pages' | 'schedule' | 'quiz'>(initialTab || 'overview');
  const [pages, setPages] = useState<BookPageRecord[]>([]);
  const [, setLoadingPages] = useState(false);
  const [docMarkdown, setDocMarkdown] = useState<string>('');
  const [rawMarkdown, setRawMarkdown] = useState<string>('');
  const [docAssetCount, setDocAssetCount] = useState<number>(0);
  const [markdownViewMode, setMarkdownViewMode] = useState<'reader' | 'raw'>('reader');
  const [loadingMarkdown, setLoadingMarkdown] = useState(false);
  const [markdownError, setMarkdownError] = useState('');
  const [jumpPageNum, setJumpPageNum] = useState<number>(book.startPage);

  const planAbortRef = useRef<AbortController | null>(null);

  const [planStartDate, setPlanStartDate] = useState<string>(book.startDate);
  const [planDurationDays, setPlanDurationDays] = useState<number>(book.durationDays || 30);
  const [planTimezone, setPlanTimezone] = useState<string>(book.timezone || 'Africa/Addis_Ababa');
  const [sectionsPerDay, setSectionsPerDay] = useState<number>(book.sectionsPerDay || 1);
  const [postingTimes, setPostingTimes] = useState<string[]>(() => {
    return book.postingTimes && book.postingTimes.length >= (book.sectionsPerDay || 1)
      ? book.postingTimes
      : defaultPostingTimes(book.sectionsPerDay || 1, book.postingTime);
  });
  const [regeneratingPlan, setRegeneratingPlan] = useState(false);
  const [reschedulingWholeBook, setReschedulingWholeBook] = useState(false);

  const [editingAssignmentId, setEditingAssignmentId] = useState<string | null>(null);
  const [assignmentDraft, setAssignmentDraft] = useState<Partial<BookAssignmentRecord>>({});
  const [savingAssignmentId, setSavingAssignmentId] = useState<string | null>(null);
  const [sendingAssignmentId, setSendingAssignmentId] = useState<string | null>(null);

  const [selectedQuizAssignmentId, setSelectedQuizAssignmentId] = useState<string>(() => {
    if (initialQuizAssignmentId) return initialQuizAssignmentId;
    const firstPending = assignments.find(a => a.status !== 'completed');
    return firstPending?.id || assignments[0]?.id || '';
  });

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
    if (initialQuizAssignmentId) setSelectedQuizAssignmentId(initialQuizAssignmentId);
  }, [initialTab, initialQuizAssignmentId]);

  const [quizQuestions, setQuizQuestions] = useState<QuizQuestionItem[]>([]);
  const [learningPackage, setLearningPackage] = useState<BookLearningPackage | null>(null);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [regeneratingQuiz, setRegeneratingQuiz] = useState(false);
  const [regeneratingSummary, setRegeneratingSummary] = useState(false);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const showNotice = (msg: string) => setNotice(msg);
  const showError = (msg: string) => setError(msg);

  const loadLearningPackageForAssignment = useCallback(async (assignmentId: string) => {
    if (!assignmentId) return;
    setLoadingQuiz(true);
    try {
      const res = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(assignmentId)}/learning-package`);
      const data = await res.json();
      if (res.ok && data.learningPackage) {
        setLearningPackage(data.learningPackage);
        setQuizQuestions(data.learningPackage.quiz || []);
      }
    } catch (err: any) {
      console.warn('Could not load learning package:', err);
    } finally {
      setLoadingQuiz(false);
    }
  }, [book.id]);

  useEffect(() => {
    if (activeTab === 'quiz' && selectedQuizAssignmentId) {
      void loadLearningPackageForAssignment(selectedQuizAssignmentId);
    }
  }, [activeTab, selectedQuizAssignmentId, loadLearningPackageForAssignment]);

  const handleRegenerateQuizOnly = async () => {
    if (!selectedQuizAssignmentId) return;
    setRegeneratingQuiz(true);
    try {
      const res = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(selectedQuizAssignmentId)}/learning-package`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ component: 'quiz' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate quiz.');
      if (data.learningPackage) {
        setLearningPackage(data.learningPackage);
        setQuizQuestions(data.learningPackage.quiz || []);
        showNotice('Adaptive quiz regenerated successfully!');
      }
    } catch (err: any) {
      showError(err.message || 'Quiz regeneration failed.');
    } finally {
      setRegeneratingQuiz(false);
    }
  };

  const handleRegenerateSummaryOnly = async () => {
    if (!selectedQuizAssignmentId) return;
    setRegeneratingSummary(true);
    try {
      const res = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(selectedQuizAssignmentId)}/learning-package`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ component: 'summary' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate summary.');
      if (data.learningPackage) {
        setLearningPackage(data.learningPackage);
        showNotice('Section summary regenerated successfully!');
      }
    } catch (err: any) {
      showError(err.message || 'Summary regeneration failed.');
    } finally {
      setRegeneratingSummary(false);
    }
  };

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const loadPages = useCallback(async () => {
    if (!isOpen) return;
    setLoadingPages(true);
    try {
      const response = await apiFetch(
        `/api/books/${encodeURIComponent(book.id)}/pages?summaryOnly=true&from=${book.startPage}&to=${book.endPage}`
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load pages.');
      const loadedPages: BookPageRecord[] = data.pages || [];
      setPages(loadedPages);
    } catch (err) {
      console.error('Error loading pages for BA:', err);
    } finally {
      setLoadingPages(false);
    }
  }, [isOpen, book.id, book.startPage, book.endPage]);

  const loadMarkdownDocument = useCallback(async () => {
    if (!isOpen) return;
    setLoadingMarkdown(true);
    setMarkdownError('');
    try {
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/markdown`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Markdown not generated yet.');
      setRawMarkdown(String(data.markdown || ''));
      setDocMarkdown(String(data.renderedMarkdown || data.markdown || ''));
      setDocAssetCount(Array.isArray(data.assetPaths) ? data.assetPaths.length : 0);
    } catch (err: any) {
      setDocMarkdown('');
      setRawMarkdown('');
      setMarkdownError(err?.message || 'Markdown document unavailable.');
    } finally {
      setLoadingMarkdown(false);
    }
  }, [isOpen, book.id]);

  useEffect(() => {
    if (isOpen) {
      void loadPages();
      void loadMarkdownDocument();
      setPlanStartDate(book.startDate);
      setPlanDurationDays(book.durationDays || 30);
      setPlanTimezone(book.timezone || 'Africa/Addis_Ababa');
      setSectionsPerDay(book.sectionsPerDay || 1);
      setPostingTimes(
        book.postingTimes && book.postingTimes.length >= (book.sectionsPerDay || 1)
          ? book.postingTimes
          : defaultPostingTimes(book.sectionsPerDay || 1, book.postingTime)
      );
    }
  }, [isOpen, book.id, loadPages, loadMarkdownDocument, book.startDate, book.durationDays, book.timezone, book.sectionsPerDay, book.postingTimes, book.postingTime]);

  useEffect(() => {
    return () => {
      planAbortRef.current?.abort();
    };
  }, []);

  const handleSectionsPerDayChange = (count: number) => {
    const val = Math.max(1, Math.min(6, count));
    setSectionsPerDay(val);
    setPostingTimes(defaultPostingTimes(val, book.postingTime));
  };

  const totalSelectedPages = Math.max(1, book.endPage - book.startPage + 1);
  const totalBookPages = book.totalPdfPages || totalSelectedPages;
  const extractedCount = pages.length;

  const completedAssignments = useMemo(() => assignments.filter(a => a.status === 'completed'), [assignments]);
  const approvedAssignments = useMemo(() => assignments.filter(a => a.status === 'approved'), [assignments]);
  const draftAssignments = useMemo(() => assignments.filter(a => a.status === 'draft'), [assignments]);
  const failedAssignments = useMemo(() => assignments.filter(a => a.deliveryStatus === 'failed'), [assignments]);

  const sentPagesCount = useMemo(() => {
    const set = new Set<number>();
    for (const a of completedAssignments) {
      for (let p = a.startPdfPage; p <= a.endPdfPage; p++) set.add(p);
    }
    return set.size;
  }, [completedAssignments]);

  const remainingPagesCount = Math.max(0, book.endPage - (book.currentPage - 1));
  const progressPercent = Math.min(100, Math.round((sentPagesCount / totalSelectedPages) * 100));

  const nextPendingAssignment = useMemo(() => {
    const pending = assignments
      .filter(a => a.status !== 'completed' && a.status !== 'superseded')
      .sort((a, b) => a.startPdfPage - b.startPdfPage);
    return pending[0] || null;
  }, [assignments]);

  const emptyPages = useMemo(() => pages.filter(p => p.method === 'empty'), [pages]);
  const missingPageNumbers = useMemo(() => {
    if (!pages.length) return [];
    const existing = new Set(pages.map(p => p.pdfPage));
    const missing: number[] = [];
    for (let p = book.startPage; p <= book.endPage; p++) {
      if (!existing.has(p)) missing.push(p);
    }
    return missing;
  }, [pages, book.startPage, book.endPage]);

  const handleRescheduleWholeBookFromBA = async () => {
    if (reschedulingWholeBook) return;
    setReschedulingWholeBook(true);
    setError('');
    try {
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate: planStartDate,
          durationDays: planDurationDays,
          timezone: planTimezone,
          sectionsPerDay,
          postingTime: postingTimes[0] || book.postingTime,
          postingTimes,
          rescheduleWholeBook: true,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not reschedule this book.');
      if (data.book) onBookUpdated(data.book);
      if (Array.isArray(data.assignments)) onAssignmentsUpdated(data.assignments);
      showNotice(`Rescheduled whole book from ${planStartDate} (${planDurationDays} days · ${sectionsPerDay} part/day).`);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Could not reschedule whole book.');
    } finally {
      setReschedulingWholeBook(false);
    }
  };

  const handleRegeneratePlan = async () => {
    if (regeneratingPlan) return;
    if (planAbortRef.current) {
      planAbortRef.current.abort();
    }
    const controller = new AbortController();
    planAbortRef.current = controller;
    setRegeneratingPlan(true);
    setError('');
    try {
      const model = localStorage.getItem('np_freellm_selected_model') || 'auto';
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          startDate: planStartDate,
          durationDays: planDurationDays,
          timezone: planTimezone,
          sectionsPerDay,
          postingTimes,
          model,
          preserveCompleted: true,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Plan generation failed.');

      const listRes = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/assignments`, {
        signal: controller.signal,
      });
      const listData = await listRes.json();
      if (listRes.ok && listData.assignments) {
        onAssignmentsUpdated(listData.assignments);
      }
      showNotice(
        `Generated ${data.assignments.length} sections (${sectionsPerDay} per day) for remaining pages. Historical sent readings are preserved!`
      );
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        showNotice('Plan generation cancelled.');
      } else {
        showError(err.message || 'Failed to generate plan.');
      }
    } finally {
      if (planAbortRef.current === controller) {
        planAbortRef.current = null;
        setRegeneratingPlan(false);
      }
    }
  };

  const handleCancelPlanRegeneration = () => {
    if (planAbortRef.current) {
      planAbortRef.current.abort();
      planAbortRef.current = null;
    }
    setRegeneratingPlan(false);
    showNotice('Plan generation cancelled.');
  };

  const handleBeginEditAssignment = (assignment: BookAssignmentRecord) => {
    setEditingAssignmentId(assignment.id);
    setAssignmentDraft({
      scheduledDate: assignment.scheduledDate,
      postingTime: assignment.postingTime || book.postingTime,
      startPdfPage: assignment.startPdfPage,
      endPdfPage: assignment.endPdfPage,
      rationale: assignment.rationale,
      estimatedMinutes: assignment.estimatedMinutes,
      status: assignment.status,
    });
  };

  const handleSaveAssignmentEdit = async (assignmentId: string) => {
    setSavingAssignmentId(assignmentId);
    setError('');
    try {
      const response = await apiFetch(
        `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(assignmentId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(assignmentDraft),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to update section.');

      onAssignmentsUpdated(assignments.map(a => (a.id === assignmentId ? data.assignment : a)));
      setEditingAssignmentId(null);
      showNotice(`Section updated successfully!`);
    } catch (err: any) {
      showError(err.message || 'Failed to update section.');
    } finally {
      setSavingAssignmentId(null);
    }
  };

  const handleSendNowInternal = async (assignment: BookAssignmentRecord) => {
    if (sendingAssignmentId !== null) return;
    setSendingAssignmentId(assignment.id);
    setError('');
    try {
      if (onSendNow) {
        await onSendNow(assignment);
      } else {
        const response = await apiFetch(
          `/api/books/${encodeURIComponent(book.id)}/assignments/${encodeURIComponent(assignment.id)}/publish`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sendNow: true, override: true }),
          }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not send this section.');
        if (data.book) onBookUpdated(data.book);
        onAssignmentsUpdated(assignments.map(a => (a.id === assignment.id ? { ...a, status: 'completed' } : a)));
        showNotice(`Delivered section to Telegram! Pointer advanced automatically.`);
      }
    } catch (err: any) {
      showError(err.message || 'Send to Telegram failed.');
    } finally {
      setSendingAssignmentId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="v-modal-backdrop"
      style={{ zIndex: 90 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ba-modal-title"
    >
      <div
        className="v-modal-dialog"
        style={{
          width: '100%',
          maxWidth: 960,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: 'var(--space-4) var(--space-6)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            background: 'var(--surface-2)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              <BarChart3 size={20} aria-hidden="true" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <h3 id="ba-modal-title" style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {book.title}
                </h3>
                <span className="v-status-badge" style={{ background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }}>
                  BA · Book Analytics
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                Author: {book.author || 'Unknown'} · {book.durationDays} Days Plan · Daily posting at {book.postingTime} ({book.timezone})
              </p>
            </div>
          </div>
          <button type="button" className="v-circle-btn" onClick={onClose} aria-label="Close BA">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div
          className="v-tabs"
          style={{
            display: 'flex',
            overflowX: 'auto',
            background: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
            padding: 'var(--space-2) var(--space-4)',
            gap: 'var(--space-2)',
          }}
        >
          {[
            { id: 'overview', label: 'BA Overview & Analytics', icon: BarChart3 },
            { id: 'pages', label: 'Markdown Document', icon: FileText },
            { id: 'schedule', label: `Reading Plan (${assignments.length})`, icon: Calendar },
            { id: 'quiz', label: 'Learning & Quiz', icon: HelpCircle },
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`v-pill-btn${active ? ' v-pill-btn-primary' : ''}`}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Notice & Error Banners */}
        {notice && (
          <div
            role="status"
            style={{
              padding: 'var(--space-3) var(--space-6)',
              background: 'var(--success-muted)',
              borderBottom: '1px solid var(--success-border)',
              color: 'var(--success)',
              fontSize: 'var(--text-sm)',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="v-circle-btn" aria-label="Dismiss notice">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        {error && (
          <div
            role="alert"
            style={{
              padding: 'var(--space-3) var(--space-6)',
              background: 'var(--danger-muted)',
              borderBottom: '1px solid var(--danger-border)',
              color: 'var(--danger)',
              fontSize: 'var(--text-sm)',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="v-circle-btn" aria-label="Dismiss error">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div style={{ padding: 'var(--space-6)', overflowY: 'auto', flex: 1, display: 'grid', gap: 'var(--space-4)' }}>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div style={{ display: 'grid', gap: 'var(--space-6)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 'var(--space-3)' }}>
                <OverviewKpiCard
                  label="Selected Range"
                  value={`pp. ${book.startPage}–${book.endPage}`}
                  sub={`${totalSelectedPages} pages selected (${totalBookPages} in PDF)`}
                />
                <OverviewKpiCard
                  label="Reading Position"
                  value={`Page ${book.currentPage}`}
                  sub={book.currentPage > book.endPage ? 'All pages read' : `Current pending page: ${book.currentPage}`}
                />
                <OverviewKpiCard
                  label="Pages Sent / Left"
                  value={
                    <>
                      {sentPagesCount}{' '}
                      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)', fontWeight: 400 }}>
                        / {remainingPagesCount} left
                      </span>
                    </>
                  }
                  sub={`${progressPercent}% completed to Telegram`}
                />
                <OverviewKpiCard
                  label="Delivery Status"
                  value={`${completedAssignments.length} Sent`}
                  sub={
                    <>
                      {approvedAssignments.length} scheduled · {draftAssignments.length} draft
                      {failedAssignments.length > 0 && ` · ${failedAssignments.length} failed`}
                    </>
                  }
                />
              </div>

              {/* Progress Bar (GPU-only scaleX) */}
              <div className="v-card" style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-2)', background: 'var(--surface-2)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Overall Reading &amp; Telegram Delivery Progress</span>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{progressPercent}%</span>
                </div>
                <div className="v-budget-bar">
                  <div
                    className="v-budget-bar-fill"
                    style={{
                      width: '100%',
                      transform: `scaleX(${Math.max(0, Math.min(1, progressPercent / 100))})`,
                      background: 'var(--accent)',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                  <span>Start: Page {book.startPage}</span>
                  <span>Currently at: Page {book.currentPage}</span>
                  <span>End: Page {book.endPage}</span>
                </div>
              </div>

              {/* Next Pending Delivery */}
              <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'grid', gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <Clock size={16} color="var(--accent)" aria-hidden="true" />
                    <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>Current &amp; Next Pending Delivery</strong>
                  </div>
                  {nextPendingAssignment ? (
                    <span
                      className="v-status-badge"
                      style={
                        nextPendingAssignment.deliveryStatus === 'failed'
                          ? { background: 'var(--danger-muted)', borderColor: 'var(--danger-border)', color: 'var(--danger)' }
                          : { background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }
                      }
                    >
                      {nextPendingAssignment.deliveryStatus === 'failed'
                        ? 'Failed — Safe to Retry'
                        : nextPendingAssignment.status === 'approved'
                        ? 'Scheduled for Delivery'
                        : 'Draft Pending Review'}
                    </span>
                  ) : (
                    <span className="v-status-badge" style={{ background: 'var(--success-muted)', borderColor: 'var(--success-border)', color: 'var(--success)' }}>
                      All Scheduled Sections Delivered
                    </span>
                  )}
                </div>

                {nextPendingAssignment ? (
                  <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
                    <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', fontSize: 'var(--text-sm)' }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Section: </span>
                        <strong>
                          Day {nextPendingAssignment.dayNumber}
                          {nextPendingAssignment.sectionNumber ? ` · Part ${nextPendingAssignment.sectionNumber}` : ''}
                        </strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Pages: </span>
                        <strong>pp. {nextPendingAssignment.startPdfPage}–{nextPendingAssignment.endPdfPage}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Scheduled: </span>
                        <strong>{nextPendingAssignment.scheduledDate} at {nextPendingAssignment.postingTime || book.postingTime}</strong>
                      </div>
                    </div>

                    {(() => {
                      const desc = describeScheduleRemaining(
                        nextPendingAssignment.postingTime || book.postingTime,
                        nextPendingAssignment.scheduledDate,
                        book.timezone
                      );
                      return (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius-sm)', background: 'var(--surface)', color: 'var(--text-primary)' }}>
                          <Clock size={14} color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
                          <span><strong>Countdown to delivery:</strong> {desc.remainingText}</span>
                        </div>
                      );
                    })()}

                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                      <strong>Concepts: </strong>
                      {nextPendingAssignment.concepts.map(c => c.title).join(', ') || 'Core Reading Section'}
                    </div>

                    {nextPendingAssignment.lastDeliveryError && (
                      <div role="alert" style={{ fontSize: 'var(--text-xs)', color: 'var(--danger)', background: 'var(--danger-muted)', padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--danger-border)' }}>
                        Last Error: {nextPendingAssignment.lastDeliveryError}
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        className="v-pill-btn v-pill-btn-accent"
                        disabled={sendingAssignmentId === nextPendingAssignment.id}
                        onClick={() => void handleSendNowInternal(nextPendingAssignment)}
                      >
                        {sendingAssignmentId === nextPendingAssignment.id ? (
                          <>
                            <Loader2 size={15} className="ui-spin" aria-hidden="true" />
                            <span>Sending to Telegram…</span>
                          </>
                        ) : (
                          <>
                            <Send size={15} aria-hidden="true" />
                            <span>Send Now (Override Time)</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                    Great job! Every section in the current reading plan has been dispatched to Telegram.
                  </p>
                )}
              </div>

              {/* Extraction & Health Audit Card */}
              <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'grid', gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <FileCheck2 size={16} color="var(--accent)" aria-hidden="true" />
                  <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>Extraction &amp; Content Health Audit</strong>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  <div>• Total Extracted: <strong>{extractedCount} / {totalSelectedPages} pages</strong></div>
                  <div>• Empty/Image-Only Pages: <strong>{emptyPages.length === 0 ? 'None (Clean)' : `${emptyPages.length} pages`}</strong></div>
                  <div>• Extracted Images: <strong>{book.extractedAssetCount ?? docAssetCount}</strong></div>
                  <div>• Markdown Status: <strong>{docMarkdown ? 'Ready' : missingPageNumbers.length === 0 ? 'Synced' : 'Pending'}</strong></div>
                </div>

                {Boolean(docMarkdown) && (
                  <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', color: 'var(--text-secondary)', fontSize: 'var(--text-xs)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                    <span>Full structured Markdown document and extracted figures are ready in the <strong>Markdown Document</strong> tab.</span>
                    <button type="button" className="v-pill-btn" onClick={() => setActiveTab('pages')}>
                      Open Markdown Document →
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: MARKDOWN DOCUMENT */}
          {activeTab === 'pages' && (
            <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)', borderBottom: '1px solid var(--border)', paddingBottom: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <button type="button" className={`v-pill-btn ${markdownViewMode === 'reader' ? 'v-pill-btn-accent' : ''}`} onClick={() => setMarkdownViewMode('reader')}>
                    Rendered Markdown
                  </button>
                  <button type="button" className={`v-pill-btn ${markdownViewMode === 'raw' ? 'v-pill-btn-accent' : ''}`} onClick={() => setMarkdownViewMode('raw')}>
                    Raw .md
                  </button>
                  {pages.length > 1 && markdownViewMode === 'reader' && (
                    <select
                      value={jumpPageNum}
                      onChange={(e) => {
                        const p = Number(e.target.value);
                        setJumpPageNum(p);
                        document.getElementById(`md-page-${p}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="v-input"
                      style={{ width: 'auto', maxWidth: 240 }}
                    >
                      {pages.map(p => (
                        <option key={p.pdfPage} value={p.pdfPage}>
                          Jump to Page {p.pdfPage}{p.headings?.[0] ? ` — ${p.headings[0].slice(0, 32)}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button type="button" className="v-pill-btn" disabled={loadingMarkdown} onClick={() => void loadMarkdownDocument()}>
                  <RefreshCw size={15} className={loadingMarkdown ? 'ui-spin' : undefined} aria-hidden="true" />
                  <span>Reload</span>
                </button>
              </div>

              {loadingMarkdown ? (
                <div role="status" aria-label="Loading Markdown document" style={{ display: 'grid', gap: 'var(--space-3)', padding: 'var(--space-4) 0' }}>
                  <div className="ui-skeleton" style={{ height: 24, width: '55%' }} />
                  <div className="ui-skeleton" style={{ height: 16, width: '95%' }} />
                  <div className="ui-skeleton" style={{ height: 16, width: '88%' }} />
                  <div className="ui-skeleton" style={{ height: 16, width: '72%' }} />
                </div>
              ) : markdownError ? (
                <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--danger)', fontSize: 'var(--text-sm)' }}>
                  {markdownError}
                </div>
              ) : !docMarkdown.trim() ? (
                <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
                  No Markdown content generated yet. Run Markdown extraction from the Book Planner first.
                </div>
              ) : markdownViewMode === 'raw' ? (
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', lineHeight: 1.6, color: 'var(--text-primary)' }}>
                  {rawMarkdown}
                </pre>
              ) : (
                <article style={{ lineHeight: 1.65, fontSize: 'var(--text-base)' }}>
                  <FormattedMessage content={docMarkdown} />
                </article>
              )}
            </div>
          )}

          {/* TAB 3: SCHEDULE */}
          {activeTab === 'schedule' && (
            <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
              <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'grid', gap: 'var(--space-4)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <Layers size={16} color="var(--accent)" aria-hidden="true" />
                  <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>Flexible Daily Reading Plan Configuration</strong>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 'var(--space-3)' }}>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'grid', gap: 'var(--space-1)', fontWeight: 500 }}>
                    Plan start date:
                    <input type="date" value={planStartDate} onChange={e => setPlanStartDate(e.target.value)} className="v-input" />
                  </label>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'grid', gap: 'var(--space-1)', fontWeight: 500 }}>
                    Total reading days:
                    <input
                      type="number"
                      min={1}
                      max={1095}
                      value={planDurationDays}
                      onChange={e => setPlanDurationDays(Math.max(1, Math.min(1095, Number(e.target.value) || 1)))}
                      className="v-input"
                    />
                  </label>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'grid', gap: 'var(--space-1)', fontWeight: 500 }}>
                    Timezone:
                    <input value={planTimezone} onChange={e => setPlanTimezone(e.target.value)} className="v-input" />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-4)' }}>
                  <div>
                    <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'block', marginBottom: 'var(--space-2)', fontWeight: 500 }}>
                      Sections per day:
                    </label>
                    <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      {[1, 2, 3, 4].map(num => (
                        <button
                          key={num}
                          type="button"
                          className={`v-pill-btn${sectionsPerDay === num ? ' v-pill-btn-primary' : ''}`}
                          onClick={() => handleSectionsPerDayChange(num)}
                          style={{ flex: 1 }}
                        >
                          {num} {num === 1 ? 'part' : 'parts'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', display: 'block', marginBottom: 'var(--space-2)', fontWeight: 500 }}>
                      Individual Delivery Times:
                    </label>
                    <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      {Array.from({ length: sectionsPerDay }).map((_, idx) => (
                        <input
                          key={idx}
                          type="time"
                          value={postingTimes[idx] || '08:00'}
                          onChange={e => {
                            const next = [...postingTimes];
                            next[idx] = e.target.value;
                            setPostingTimes(next);
                          }}
                          className="v-input"
                          style={{ width: 'auto' }}
                        />
                      ))}
                    </div>
                    <div style={{ marginTop: 'var(--space-2)', display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                      {Array.from({ length: sectionsPerDay }).map((_, idx) => {
                        const time = postingTimes[idx] || '08:00';
                        const desc = describeScheduleRemaining(time, null, book.timezone);
                        return (
                          <span key={idx} className="v-status-badge">
                            Part {idx + 1} ({time}): {desc.remainingText}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    Already delivered sections remain untouched. Only uncompleted pages will be re-partitioned.
                  </span>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="v-pill-btn" disabled={reschedulingWholeBook} onClick={() => void handleRescheduleWholeBookFromBA()}>
                      <Calendar size={15} aria-hidden="true" />
                      <span>{reschedulingWholeBook ? 'Applying Schedule…' : 'Apply Total Schedule'}</span>
                    </button>
                    <button type="button" className="v-pill-btn v-pill-btn-primary" disabled={regeneratingPlan} onClick={() => void handleRegeneratePlan()}>
                      {regeneratingPlan ? <Loader2 size={15} className="ui-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
                      <span>{regeneratingPlan ? 'Generating Plan…' : 'Regenerate Flexible Plan'}</span>
                    </button>
                    {regeneratingPlan && (
                      <button type="button" className="v-pill-btn" onClick={handleCancelPlanRegeneration}>
                        <X size={15} aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="ui-stagger-list" style={{ display: 'grid', gap: 'var(--space-3)' }}>
                {assignments.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
                    No reading sections generated yet. Click &ldquo;Regenerate Flexible Plan&rdquo; above to create one.
                  </div>
                ) : (
                  assignments.map(assignment => {
                    const isDelivered = assignment.status === 'completed';
                    const isEditing = editingAssignmentId === assignment.id;

                    return (
                      <div
                        key={assignment.id}
                        className="v-card"
                        style={{
                          padding: 'var(--space-4)',
                          border: `1px solid ${isDelivered ? 'var(--success-border)' : 'transparent'}`,
                          background: isDelivered ? 'var(--success-muted)' : 'var(--surface-2)',
                          display: 'grid',
                          gap: 'var(--space-3)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>
                              Day {assignment.dayNumber}
                              {assignment.sectionNumber ? ` · Part ${assignment.sectionNumber}` : ''}
                            </strong>
                            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                              ({assignment.scheduledDate} · {assignment.postingTime || book.postingTime})
                            </span>
                            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--accent)', fontWeight: 600 }}>
                              pp. {assignment.startPdfPage}–{assignment.endPdfPage}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                            <span className="v-status-badge">
                              {isDelivered ? 'Delivered' : assignment.status.toUpperCase()}
                            </span>

                            {!isDelivered && !isEditing && (
                              <button type="button" className="v-pill-btn" onClick={() => handleBeginEditAssignment(assignment)}>
                                <Edit3 size={14} aria-hidden="true" /> Edit
                              </button>
                            )}

                            <button
                              type="button"
                              className="v-pill-btn"
                              onClick={() => {
                                setSelectedQuizAssignmentId(assignment.id);
                                setActiveTab('quiz');
                              }}
                              title="Open interactive quiz for this section"
                            >
                              <HelpCircle size={14} aria-hidden="true" /> Quiz
                            </button>

                            <button
                              type="button"
                              className={`v-pill-btn ${isDelivered ? 'v-pill-btn-success' : 'v-pill-btn-accent'}`}
                              disabled={sendingAssignmentId === assignment.id}
                              onClick={() => void handleSendNowInternal(assignment)}
                            >
                              {sendingAssignmentId === assignment.id ? (
                                <Loader2 size={14} className="ui-spin" aria-hidden="true" />
                              ) : isDelivered ? (
                                <CheckCircle2 size={14} aria-hidden="true" />
                              ) : (
                                <Send size={14} aria-hidden="true" />
                              )}
                              <span>{isDelivered ? 'Resend' : 'Send Now'}</span>
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', display: 'grid', gap: 'var(--space-3)' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 'var(--space-2)' }}>
                              <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'grid', gap: 'var(--space-1)' }}>
                                Scheduled Date:
                                <input type="date" value={assignmentDraft.scheduledDate || ''} onChange={e => setAssignmentDraft(c => ({ ...c, scheduledDate: e.target.value }))} className="v-input" />
                              </label>
                              <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'grid', gap: 'var(--space-1)' }}>
                                Posting Time:
                                <input type="time" value={assignmentDraft.postingTime || ''} onChange={e => setAssignmentDraft(c => ({ ...c, postingTime: e.target.value }))} className="v-input" />
                              </label>
                              <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'grid', gap: 'var(--space-1)' }}>
                                Start Page:
                                <input type="number" min={book.startPage} max={book.endPage} value={assignmentDraft.startPdfPage ?? assignment.startPdfPage} onChange={e => setAssignmentDraft(c => ({ ...c, startPdfPage: Number(e.target.value) }))} className="v-input" />
                              </label>
                              <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'grid', gap: 'var(--space-1)' }}>
                                End Page:
                                <input type="number" min={book.startPage} max={book.endPage} value={assignmentDraft.endPdfPage ?? assignment.endPdfPage} onChange={e => setAssignmentDraft(c => ({ ...c, endPdfPage: Number(e.target.value) }))} className="v-input" />
                              </label>
                            </div>

                            {assignmentDraft.postingTime && (
                              <div style={{ fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                                <Clock size={14} color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
                                <span>
                                  <strong>Estimated delivery:</strong>{' '}
                                  {describeScheduleRemaining(assignmentDraft.postingTime, assignmentDraft.scheduledDate || assignment.scheduledDate, book.timezone).remainingText}
                                </span>
                              </div>
                            )}

                            <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' }}>
                              <button type="button" className="v-pill-btn" onClick={() => setEditingAssignmentId(null)}>Cancel</button>
                              <button type="button" className="v-pill-btn v-pill-btn-primary" disabled={savingAssignmentId === assignment.id} onClick={() => void handleSaveAssignmentEdit(assignment.id)}>
                                {savingAssignmentId === assignment.id ? 'Saving…' : 'Save Section'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                            {assignment.concepts.map((c, i) => (
                              <span key={i}>
                                <strong>{c.title}:</strong> {c.concept}{' '}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 4: QUIZ */}
          {activeTab === 'quiz' && (
            <div style={{ display: 'grid', gap: 'var(--space-6)' }}>
              <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <label htmlFor="quiz-assignment-select" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Reading Section:
                  </label>
                  <select
                    id="quiz-assignment-select"
                    value={selectedQuizAssignmentId}
                    onChange={e => setSelectedQuizAssignmentId(e.target.value)}
                    className="v-input"
                    style={{ width: 'auto' }}
                  >
                    {assignments.map(a => (
                      <option key={a.id} value={a.id}>
                        Day {a.dayNumber} (PDF pp. {a.startPdfPage}–{a.endPdfPage}) {a.status === 'completed' ? '✓ Delivered' : `(${a.scheduledDate})`}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <button type="button" className="v-pill-btn" disabled={regeneratingSummary || loadingQuiz} onClick={() => void handleRegenerateSummaryOnly()}>
                    <RefreshCw size={14} className={regeneratingSummary ? 'ui-spin' : undefined} aria-hidden="true" />
                    <span>{regeneratingSummary ? 'Regenerating…' : 'Regenerate Summary'}</span>
                  </button>

                  <button type="button" className="v-pill-btn v-pill-btn-accent" disabled={regeneratingQuiz || loadingQuiz} onClick={() => void handleRegenerateQuizOnly()}>
                    <Sparkles size={14} className={regeneratingQuiz ? 'ui-spin' : undefined} aria-hidden="true" />
                    <span>{regeneratingQuiz ? 'Regenerating…' : 'Regenerate Quiz'}</span>
                  </button>
                </div>
              </div>

              {loadingQuiz ? (
                <div role="status" aria-label="Loading quiz and summary" style={{ display: 'grid', gap: 'var(--space-3)' }}>
                  <div className="ui-skeleton" style={{ height: 110 }} />
                  <div className="ui-skeleton" style={{ height: 180 }} />
                </div>
              ) : (
                <>
                  {learningPackage?.summary && (
                    <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'grid', gap: 'var(--space-3)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-primary)', fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                        <BookOpen size={16} color="var(--accent)" aria-hidden="true" />
                        <span>Section Summary &amp; Conceptual Breakdown</span>
                      </div>
                      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)', lineHeight: 'var(--leading-body)', whiteSpace: 'pre-wrap' }}>
                        {learningPackage.summary}
                      </div>
                      {learningPackage.keyConcepts && learningPackage.keyConcepts.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                          {learningPackage.keyConcepts.map((c, i) => (
                            <span key={i} className="v-status-badge">• {c}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {learningPackage?.realLifeExamples && learningPackage.realLifeExamples.length > 0 && (
                    <div className="v-card" style={{ padding: 'var(--space-4)', background: 'var(--surface-2)', display: 'grid', gap: 'var(--space-3)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-primary)', fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                        <Sparkles size={16} color="var(--accent)" aria-hidden="true" />
                        <span>Real-Life Examples &amp; Verified Sources</span>
                      </div>
                      <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
                        {learningPackage.realLifeExamples.map((ex, i) => (
                          <div key={i} style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--surface)', display: 'grid', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                              <strong style={{ color: 'var(--text-primary)' }}>{ex.title}</strong>
                              {ex.sourceUrl && (
                                <a
                                  href={ex.sourceUrl.startsWith('http') ? ex.sourceUrl : undefined}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ fontSize: 'var(--text-xs)', color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
                                >
                                  <span>{ex.sourceTitle}</span>
                                  {ex.sourceUrl.startsWith('http') && <ExternalLink size={12} aria-hidden="true" />}
                                </a>
                              )}
                            </div>
                            <div style={{ color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>{ex.situation}</div>
                            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                              <strong>Connection: </strong>{ex.connection}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <InteractiveQuizCard
                    questions={quizQuestions}
                    bookTitle={book.title}
                    assignmentTitle={(() => {
                      const cur = assignments.find(a => a.id === selectedQuizAssignmentId);
                      return cur ? `Day ${cur.dayNumber} (PDF pp. ${cur.startPdfPage}–${cur.endPdfPage})` : '';
                    })()}
                    onRegenerateQuiz={handleRegenerateQuizOnly}
                    isRegenerating={regeneratingQuiz}
                  />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}