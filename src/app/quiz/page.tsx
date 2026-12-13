'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  XCircle,
  Award,
  RotateCcw,
  ArrowLeft,
  ChevronRight,
  AlertCircle,
  Loader2,
  BookMarked,
  FileText,
  Sparkles,
  KeyRound,
  RefreshCw,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { apiFetch } from '@/lib/api/apiClient';
import type {
  QuizQuestionCategory,
  QuizQuestionFormat,
  QuizQuestionItem,
  PreviousStudyUnitConnection,
} from '@/lib/books/types';
import {
  QUIZ_DIFFICULTY_LABELS,
  QUIZ_FORMAT_LABELS,
  groupQuestionsByCategory,
  isChoiceQuestion,
  normalizeQuizCategory,
  normalizeQuizDifficulty,
  normalizeQuizFormat,
} from '@/lib/books/questionStrategy';

interface QuizBook {
  id: string;
  title: string;
  author: string;
}

interface QuizAssignment {
  id: string;
  dayNumber: number;
  startPdfPage: number;
  endPdfPage: number;
  scheduledDate: string;
  concepts?: Array<{ title: string; concept?: string }>;
}

interface SubmissionResultItem {
  questionId: string;
  question: string;
  category?: QuizQuestionCategory;
  format?: QuizQuestionFormat;
  difficulty?: 'easy' | 'medium' | 'hard';
  conceptTested?: string;
  isWritten?: boolean;
  options: string[];
  selectedOptionIndex: number;
  correctOptionIndex: number;
  isCorrect: boolean;
  userResponse?: string;
  sampleAnswer?: string;
  authorPrinciple?: string;
  interpretation?: string;
  explanation: string;
  sourcePdfPages: number[];
}

interface SubmissionResult {
  score: number;
  totalQuestions: number;
  correctCount: number;
  objectiveTotal?: number;
  writtenTotal?: number;
  writtenCompletedCount?: number;
  passed: boolean;
  results: SubmissionResultItem[];
}

function QuizContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assignmentId = searchParams.get('assignmentId') || searchParams.get('quiz') || '';
  const sessionId = searchParams.get('sessionId') || '';

  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [book, setBook] = useState<QuizBook | null>(null);
  const [assignment, setAssignment] = useState<QuizAssignment | null>(null);
  const [previousConnection, setPreviousConnection] = useState<PreviousStudyUnitConnection | null>(null);
  const [questions, setQuestions] = useState<QuizQuestionItem[]>([]);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number | string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const storageKey = assignmentId ? `np_quiz_${assignmentId}` : sessionId ? `np_quiz_sess_${sessionId}` : '';

  const applyLoadedPayload = (data: {
    book: QuizBook;
    assignment: QuizAssignment;
    previousUnitConnection?: PreviousStudyUnitConnection | null;
    questions?: QuizQuestionItem[];
  }) => {
    setBook(data.book);
    setAssignment(data.assignment);
    setPreviousConnection(data.previousUnitConnection || null);
    setQuestions(data.questions || []);
  };

  useEffect(() => {
    if (!assignmentId && !sessionId) {
      setError('No assignment or quiz ID provided in the link. Please check your Telegram message or reading plan.');
      setLoading(false);
      return;
    }

    let isCancelled = false;

    async function loadQuiz() {
      setLoading(true);
      setError(null);
      try {
        const query = assignmentId ? `assignmentId=${encodeURIComponent(assignmentId)}` : `sessionId=${encodeURIComponent(sessionId)}`;
        const res = await apiFetch(`/api/quiz?${query}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Failed to load quiz (HTTP ${res.status})`);
        }
        const data = await res.json();
        if (isCancelled) return;

        applyLoadedPayload(data);

        if (storageKey && typeof window !== 'undefined') {
          try {
            const savedState = localStorage.getItem(storageKey);
            if (savedState) {
              const parsed = JSON.parse(savedState);
              if (parsed.answers) setSelectedAnswers(parsed.answers);
              if (parsed.submissionResult) {
                setSubmissionResult(parsed.submissionResult);
                setSubmitted(true);
              }
            }
          } catch {}
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          setError(err instanceof Error ? err.message : 'Could not load quiz questions.');
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    loadQuiz();

    return () => {
      isCancelled = true;
    };
  }, [assignmentId, sessionId, storageKey]);

  useEffect(() => {
    if (storageKey && typeof window !== 'undefined' && !loading && questions.length > 0) {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            answers: selectedAnswers,
            submissionResult,
            submitted,
            updatedAt: Date.now(),
          })
        );
      } catch {}
    }
  }, [selectedAnswers, submitted, submissionResult, storageKey, loading, questions.length]);

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    if (submitted) return;
    setSelectedAnswers(prev => ({
      ...prev,
      [questionId]: optionIndex,
    }));
  };

  const handleWrittenChange = (questionId: string, value: string) => {
    if (submitted) return;
    setSelectedAnswers(prev => ({
      ...prev,
      [questionId]: value,
    }));
  };

  const isQuestionAnswered = (q: QuizQuestionItem) => {
    const val = selectedAnswers[q.id];
    if (isChoiceQuestion(q)) return typeof val === 'number';
    return typeof val === 'string' && val.trim().length > 0;
  };

  const answeredCount = questions.filter(isQuestionAnswered).length;
  const totalCount = questions.length;
  const progressPercent = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;

  const handleSubmit = async () => {
    if (questions.length === 0 || submitting) return;

    if (answeredCount < totalCount) {
      const confirmSubmit = window.confirm(
        `You have answered ${answeredCount} of ${totalCount} questions. Submit and reveal the Answer Key anyway?`
      );
      if (!confirmSubmit) return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignmentId: assignment?.id || assignmentId,
          answers: selectedAnswers,
        }),
      });

      if (!res.ok) {
        throw new Error('Failed to submit quiz.');
      }

      const result: SubmissionResult = await res.json();
      setSubmissionResult(result);
      setSubmitted(true);

      if (result.score >= 80) {
        try {
          confetti({
            particleCount: 100,
            spread: 70,
            origin: { y: 0.6 },
          });
        } catch {}
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error submitting quiz answers.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerateQuestions = async () => {
    if ((!assignment?.id && !assignmentId) || regenerating) return;
    if (answeredCount > 0 && !submitted) {
      const ok = window.confirm('Generate a fresh 8-dimension question set? Current unsaved answers will be cleared.');
      if (!ok) return;
    }
    setRegenerating(true);
    try {
      const idToLoad = assignment?.id || assignmentId;
      const res = await apiFetch(`/api/quiz?assignmentId=${encodeURIComponent(idToLoad)}&regenerate=1`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to regenerate quiz questions.');
      }
      const data = await res.json();
      setSelectedAnswers({});
      setSubmitted(false);
      setSubmissionResult(null);
      if (storageKey && typeof window !== 'undefined') {
        try { localStorage.removeItem(storageKey); } catch {}
      }
      applyLoadedPayload(data);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Could not regenerate questions.');
    } finally {
      setRegenerating(false);
    }
  };

  const handleRetake = () => {
    const confirmRetake = window.confirm('Are you sure you want to retake this quiz? Your previous answers will be cleared.');
    if (!confirmRetake) return;

    setSelectedAnswers({});
    setSubmitted(false);
    setSubmissionResult(null);
    if (storageKey && typeof window !== 'undefined') {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleExitQuiz = () => {
    const requestedReturn = searchParams.get('returnTo');
    const safeReturn = requestedReturn?.startsWith('/') && !requestedReturn.startsWith('//')
      ? requestedReturn
      : '/?tab=books';
    router.replace(safeReturn);
  };

  if (loading) {
    return (
      <div className="quiz-page min-h-screen px-4 py-8" role="status" aria-label="Preparing Question Set">
        <div className="max-w-3xl mx-auto" style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <div className="ui-skeleton" style={{ height: 76 }} />
          <div className="ui-skeleton" style={{ height: 112 }} />
          <div className="ui-skeleton" style={{ height: 112 }} />
          <div className="ui-skeleton" style={{ height: 112 }} />
        </div>
      </div>
    );
  }

  if (error || !book || !assignment || questions.length === 0) {
    return (
      <div className="quiz-page min-h-screen flex flex-col items-center justify-center p-6">
        <div className="v-card quiz-card max-w-md w-full p-6 text-center">
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 'var(--radius-pill)',
              background: 'var(--danger-muted)',
              border: '1px solid var(--danger-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto var(--space-4)',
            }}
          >
            <AlertCircle className="w-7 h-7" color="var(--danger)" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold mb-2">Quiz Unavailable</h2>
          <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>
            {error || 'No practice questions are available for this section yet.'}
          </p>
          <div className="flex flex-col gap-3">
            <button onClick={() => window.location.reload()} className="v-pill-btn v-pill-btn-primary w-full">
              Try Reloading
            </button>
            <button type="button" onClick={handleExitQuiz} className="v-pill-btn w-full">
              Back to Book Planner
            </button>
          </div>
        </div>
      </div>
    );
  }

  const categoryGroups = groupQuestionsByCategory(questions);
  const resultByQuestionId = new Map((submissionResult?.results || []).map(r => [r.questionId, r]));

  return (
    <div className="quiz-page ui-page-enter min-h-screen" style={{ paddingBottom: 'calc(var(--space-16) + var(--safe-bottom))' }}>
      {/* Top Header */}
      <header className="quiz-header px-4 py-3" style={{ paddingTop: 'calc(var(--space-3) + var(--safe-top))' }}>
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 flex-wrap">
          <button type="button" onClick={handleExitQuiz} className="v-pill-btn">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Sam&apos;Space</span>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="quiz-badge v-status-badge">Day {assignment.dayNumber} Practice</span>
            <span className="quiz-badge v-status-badge">PDF pp. {assignment.startPdfPage}–{assignment.endPdfPage}</span>
            <button
              type="button"
              onClick={handleRegenerateQuestions}
              disabled={regenerating || submitting}
              className="v-pill-btn"
              title="Generate a fresh question set"
            >
              <RefreshCw className={`w-4 h-4 ${regenerating ? 'ui-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">{regenerating ? 'Generating…' : 'Refresh Set'}</span>
            </button>
            <button
              type="button"
              onClick={handleExitQuiz}
              className="v-circle-btn"
              title="Close Quiz (X)"
              aria-label="Close Quiz"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-3xl mx-auto px-4 pt-6">
        {/* Book & Assignment Overview Card */}
        <div className="v-card quiz-reading-card p-5 mb-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold mb-1" style={{ color: 'var(--accent)' }}>
                <BookMarked className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Self-Improvement Reading Comprehension</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span>{assignment.scheduledDate}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight leading-snug">
                {book.title}
              </h1>
              {book.author && (
                <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>by {book.author}</p>
              )}
            </div>
          </div>

          {assignment.concepts && assignment.concepts.length > 0 && (
            <div className="mt-4 pt-4 flex flex-wrap gap-2" style={{ borderTop: '1px solid var(--border)' }}>
              <span className="text-xs font-semibold self-center mr-1" style={{ color: 'var(--text-muted)' }}>Focus Areas:</span>
              {assignment.concepts.map((c, i) => (
                <span key={i} className="quiz-badge v-status-badge">{c.title}</span>
              ))}
            </div>
          )}

          {previousConnection?.previousTitle && (
            <div className="mt-3 pt-3 text-xs" style={{ borderTop: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Prior Lesson Context:</span>{' '}
              {previousConnection.previousTitle}
            </div>
          )}
        </div>

        {/* Score Hero Banner */}
        {submitted && submissionResult && (
          <div className="v-card quiz-reading-card ui-page-enter p-6 mb-8 text-center">
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 'var(--radius-pill)',
                background: 'var(--accent-muted)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto var(--space-3)',
              }}
            >
              <Award className="w-8 h-8" color="var(--accent)" aria-hidden="true" />
            </div>

            <div className="text-4xl sm:text-5xl font-black tracking-tight mb-1" style={{ color: 'var(--accent)' }}>
              {submissionResult.score}%
            </div>
            <p className="text-sm font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
              {(submissionResult.objectiveTotal ?? 0) > 0
                ? `${submissionResult.correctCount} of ${submissionResult.objectiveTotal} Choice Questions Correct`
                : `${submissionResult.writtenCompletedCount ?? 0} of ${submissionResult.totalQuestions} Prompts Completed`}
              {(submissionResult.writtenTotal ?? 0) > 0 && (submissionResult.objectiveTotal ?? 0) > 0
                ? ` · ${submissionResult.writtenCompletedCount ?? 0}/${submissionResult.writtenTotal} Written Responses Submitted`
                : ''}
            </p>

            <div className="quiz-badge v-status-badge mb-4">
              {submissionResult.score >= 80
                ? 'Strong Mastery — Review the Separate Answer Key Below'
                : submissionResult.score >= 60
                ? 'Solid Progress — Compare Your Responses Against the Answer Key'
                : 'Revisit the Key Principles in the Separate Answer Key Below'}
            </div>

            <div className="flex items-center justify-center gap-3 mt-2 flex-wrap">
              <a href="#separate-answer-key" className="v-pill-btn" style={{ textDecoration: 'none' }}>
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>Jump to Answer Key</span>
              </a>
              <button onClick={handleRetake} className="v-pill-btn">
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Retake</span>
              </button>
              <Link href="/" className="v-pill-btn v-pill-btn-primary" style={{ textDecoration: 'none' }}>
                <span>Done</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {/* Progress Tracker (GPU-only scaleX) */}
        {!submitted && (
          <div className="v-card quiz-reading-card p-4 mb-6">
            <div className="flex items-center justify-between text-xs font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
              <span>Progress Across {categoryGroups.length} Categories · Answer Key Hidden Until Finished</span>
              <span>
                {answeredCount} of {totalCount} Answered ({progressPercent}%)
              </span>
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
          </div>
        )}

        {/* Questions Organized by Category */}
        <div className="space-y-8">
          {categoryGroups.map(({ meta, items }) => (
            <section key={meta.id} aria-labelledby={`cat-${meta.id}`} className="space-y-4">
              <div className="flex items-baseline justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--border)' }}>
                <div>
                  <h2 id={`cat-${meta.id}`} className="text-base font-bold">
                    {meta.order}. {meta.label}
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{meta.description}</p>
                </div>
                <span className="quiz-badge v-status-badge shrink-0">
                  {items.length} {items.length === 1 ? 'Question' : 'Questions'}
                </span>
              </div>

              <div className="space-y-5 ui-stagger-list">
                {items.map(({ question: q, displayNumber }) => {
                  const isAnswered = isQuestionAnswered(q);
                  const currentVal = selectedAnswers[q.id];
                  const choiceBacked = isChoiceQuestion(q);
                  const formatKey = normalizeQuizFormat(q.format, choiceBacked);
                  const diffKey = normalizeQuizDifficulty(q.difficulty, displayNumber - 1);
                  const resultItem = resultByQuestionId.get(q.id);

                  return (
                    <div
                      key={q.id}
                      className="v-card quiz-card p-5 sm:p-6"
                      style={{
                        borderColor:
                          submitted && !resultItem?.isWritten && resultItem?.isCorrect
                            ? 'var(--success-border)'
                            : isAnswered
                            ? 'var(--accent-border)'
                            : 'transparent',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="quiz-badge v-status-badge" style={{ fontWeight: 700 }}>Q{displayNumber}</span>
                          <span className="quiz-badge v-status-badge">{QUIZ_DIFFICULTY_LABELS[diffKey]}</span>
                          <span className="quiz-badge v-status-badge">{QUIZ_FORMAT_LABELS[formatKey]}</span>
                        </div>

                        {q.sourcePdfPages && q.sourcePdfPages.length > 0 && (
                          <span className="quiz-badge v-status-badge">
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>PDF p. {q.sourcePdfPages.join(', ')}</span>
                          </span>
                        )}
                      </div>

                      <h3 className="text-base sm:text-lg font-semibold mb-4 leading-relaxed">
                        {q.question}
                      </h3>

                      {choiceBacked ? (
                        <div className="space-y-2.5">
                          {q.options.map((opt, optIndex) => {
                            const isSelected = currentVal === optIndex;
                            const letter = String.fromCharCode(65 + optIndex);
                            const revealedCorrectIdx = submitted ? resultItem?.correctOptionIndex : undefined;
                            const isCorrectChoice = submitted && revealedCorrectIdx === optIndex;

                            let stateClass = '';
                            if (submitted) {
                              if (isCorrectChoice) stateClass = 'is-correct';
                              else if (isSelected) stateClass = 'is-wrong';
                            } else if (isSelected) {
                              stateClass = 'is-selected';
                            }

                            return (
                              <button
                                key={optIndex}
                                type="button"
                                disabled={submitted}
                                onClick={() => handleSelectOption(q.id, optIndex)}
                                className={`quiz-option v-card--interactive ${stateClass}`}
                                style={{ minHeight: 'var(--tap-min)' }}
                              >
                                <span className="quiz-option__letter">{letter}</span>
                                <span className="text-sm font-medium leading-snug grow self-center">{opt}</span>
                                {submitted && isCorrectChoice && (
                                  <CheckCircle2 className="w-5 h-5 shrink-0 self-center" color="var(--success)" aria-hidden="true" />
                                )}
                                {submitted && isSelected && !isCorrectChoice && (
                                  <XCircle className="w-5 h-5 shrink-0 self-center" color="var(--danger)" aria-hidden="true" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div>
                          <label htmlFor={`written-${q.id}`} className="sr-only">
                            Your written response for question {displayNumber}
                          </label>
                          <textarea
                            id={`written-${q.id}`}
                            rows={4}
                            disabled={submitted}
                            value={typeof currentVal === 'string' ? currentVal : ''}
                            onChange={(e) => handleWrittenChange(q.id, e.target.value)}
                            placeholder="Write your reasoning, reflection, or decision based strictly on the reading..."
                            className="v-input w-full resize-y min-h-[104px]"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Separate Answer Key & Explanations */}
        {submitted && submissionResult && (
          <section
            id="separate-answer-key"
            aria-label="Separate Answer Key and Explanations"
            className="mt-10 pt-8 space-y-6"
            style={{ borderTop: '1px solid var(--border)' }}
          >
            <div className="v-card quiz-reading-card p-5">
              <div className="flex items-center gap-2 text-base font-bold mb-1" style={{ color: 'var(--accent)' }}>
                <KeyRound className="w-5 h-5" aria-hidden="true" />
                <h2>Separate Answer Key &amp; Explanations</h2>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Each entry separates the author&apos;s text-grounded principles from coaching interpretations and includes exact source page citations.
              </p>
            </div>

            {categoryGroups.map(({ meta, items }) => (
              <div key={`key-${meta.id}`} className="space-y-4 ui-stagger-list">
                <h3 className="text-sm font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                  {meta.order}. {meta.label}
                </h3>

                {items.map(({ question: q, displayNumber }) => {
                  const resItem = resultByQuestionId.get(q.id);
                  if (!resItem) return null;
                  const diffKey = normalizeQuizDifficulty(resItem.difficulty || q.difficulty, displayNumber - 1);
                  const formatKey = normalizeQuizFormat(resItem.format || q.format, resItem.options.length > 0);
                  const catKey = normalizeQuizCategory(resItem.category || q.category, displayNumber - 1);
                  const correctLetter =
                    !resItem.isWritten && resItem.correctOptionIndex >= 0
                      ? `${String.fromCharCode(65 + resItem.correctOptionIndex)}: ${resItem.options[resItem.correctOptionIndex]}`
                      : null;

                  return (
                    <div key={`answer-key-${q.id}`} className="v-card quiz-reading-card p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold">Q{displayNumber} Answer Key</span>
                          <span className="quiz-badge v-status-badge">
                            {QUIZ_DIFFICULTY_LABELS[diffKey]} · {QUIZ_FORMAT_LABELS[formatKey]}
                          </span>
                          <span style={{ color: 'var(--text-muted)' }}>({QUIZ_CATEGORIES_LABEL(catKey)})</span>
                        </div>
                        {resItem.sourcePdfPages.length > 0 && (
                          <span className="quiz-badge v-status-badge">PDF p. {resItem.sourcePdfPages.join(', ')}</span>
                        )}
                      </div>

                      {correctLetter ? (
                        <div
                          className="text-sm p-3"
                          style={{
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--success-muted)',
                            border: '1px solid var(--success-border)',
                          }}
                        >
                          <span className="font-semibold">Correct Answer: </span>
                          <span>Option {correctLetter}</span>
                        </div>
                      ) : (
                        <>
                          {resItem.userResponse && (
                            <div className="text-xs p-3" style={{ borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Your Response: </span>
                              <span>{resItem.userResponse}</span>
                            </div>
                          )}
                          {resItem.sampleAnswer && (
                            <div
                              className="text-sm p-3"
                              style={{
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--success-muted)',
                                border: '1px solid var(--success-border)',
                              }}
                            >
                              <span className="font-semibold">Model Answer Key: </span>
                              <span>{resItem.sampleAnswer}</span>
                            </div>
                          )}
                        </>
                      )}

                      {resItem.authorPrinciple && (
                        <div className="text-xs p-3" style={{ borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Author&apos;s Principle (From Reading): </span>
                          <span>{resItem.authorPrinciple}</span>
                        </div>
                      )}

                      {resItem.interpretation && (
                        <div className="text-xs p-3" style={{ borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Interpretation &amp; Application: </span>
                          <span>{resItem.interpretation}</span>
                        </div>
                      )}

                      <div className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        <span className="font-semibold inline-flex items-center gap-1.5 mr-1" style={{ color: 'var(--accent)' }}>
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Explanation:
                        </span>
                        {resItem.explanation}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        )}

        {/* Submit Action Bar */}
        {!submitted && (
          <div
            className="v-card quiz-card sticky bottom-4 mt-8 p-4 flex items-center justify-between gap-4 flex-wrap"
            style={{
              boxShadow: 'var(--shadow-lg)',
              paddingBottom: 'calc(var(--space-4) + var(--safe-bottom))',
            }}
          >
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{answeredCount}</span> of {totalCount} completed · Answer key unlocks on submit
            </div>

            <button onClick={handleSubmit} disabled={submitting} className="v-pill-btn v-pill-btn-primary">
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 ui-spin" aria-hidden="true" />
                  <span>Submitting…</span>
                </>
              ) : (
                <>
                  <span>Submit &amp; Reveal Answer Key</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function QUIZ_CATEGORIES_LABEL(category: QuizQuestionCategory): string {
  switch (category) {
    case 'knowledge_recall': return 'Knowledge & Recall';
    case 'conceptual_understanding': return 'Conceptual Understanding';
    case 'root_cause_analysis': return 'Root Cause & Analysis';
    case 'personal_reflection': return 'Personal Reflection';
    case 'practical_application': return 'Practical Application';
    case 'situational_scenarios': return 'Situational Scenarios';
    case 'critical_thinking': return 'Critical Thinking';
    case 'integration': return 'Integration';
  }
}

export default function DedicatedQuizPage() {
  return (
    <Suspense
      fallback={
        <div className="quiz-page min-h-screen px-4 py-8" role="status" aria-label="Loading quiz interface">
          <div className="max-w-3xl mx-auto" style={{ display: 'grid', gap: 'var(--space-4)' }}>
            <div className="ui-skeleton" style={{ height: 76 }} />
            <div className="ui-skeleton" style={{ height: 112 }} />
          </div>
        </div>
      }
    >
      <QuizContent />
    </Suspense>
  );
}