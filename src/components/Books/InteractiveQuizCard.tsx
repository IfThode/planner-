'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  Award,
  Sparkles,
  BookOpen,
  KeyRound,
  Brain,
} from 'lucide-react';
import type { QuizQuestionItem } from '@/lib/books/types';
import {
  QUIZ_DIFFICULTY_LABELS,
  QUIZ_FORMAT_LABELS,
  getQuizCategoryMeta,
  groupQuestionsByCategory,
  isChoiceQuestion,
  normalizeQuizCategory,
  normalizeQuizDifficulty,
  normalizeQuizFormat,
} from '@/lib/books/questionStrategy';

interface InteractiveQuizCardProps {
  questions: QuizQuestionItem[];
  bookTitle: string;
  assignmentTitle: string;
  onFinish?: (score: number, total: number, answers: Record<string, number>) => void;
  onRegenerateQuiz?: () => Promise<void>;
  isRegenerating?: boolean;
}

export function InteractiveQuizCard({
  questions,
  bookTitle,
  assignmentTitle,
  onFinish,
  onRegenerateQuiz,
  isRegenerating = false,
}: InteractiveQuizCardProps) {
  const orderedGroups = useMemo(() => groupQuestionsByCategory(questions), [questions]);
  const orderedQuestions = useMemo(
    () => orderedGroups.flatMap(g => g.items.map(i => i.question)),
    [orderedGroups],
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [responses, setResponses] = useState<Record<string, number | string>>({});
  const [isCompleted, setIsCompleted] = useState(false);

  const currentQuestion = orderedQuestions[currentIndex];
  const totalQuestions = orderedQuestions.length;

  if (!questions || totalQuestions === 0 || !currentQuestion) {
    return (
      <div
        className="v-card"
        style={{
          padding: 'var(--space-6)',
          textAlign: 'center',
          color: 'var(--text-secondary)',
        }}
      >
        <Brain size={36} style={{ margin: '0 auto var(--space-3) auto', color: 'var(--accent)' }} aria-hidden="true" />
        <h4 style={{ margin: '0 0 var(--space-2) 0', fontSize: 'var(--text-base)', color: 'var(--text-primary)' }}>
          No Quiz Questions Available
        </h4>
        <p style={{ margin: '0 0 var(--space-4) 0', fontSize: 'var(--text-sm)' }}>
          Quiz questions for this reading section have not been generated yet or pages were empty.
        </p>
        {onRegenerateQuiz && (
          <button
            type="button"
            className="v-pill-btn v-pill-btn-primary"
            onClick={onRegenerateQuiz}
            disabled={isRegenerating}
          >
            {isRegenerating ? 'Generating Question Set…' : 'Generate Multi-Format Questions'}
          </button>
        )}
      </div>
    );
  }

  const isQuestionAnswered = (q: QuizQuestionItem) => {
    const val = responses[q.id];
    if (isChoiceQuestion(q)) return typeof val === 'number';
    return typeof val === 'string' && val.trim().length > 0;
  };

  const answeredCount = orderedQuestions.filter(isQuestionAnswered).length;
  const objectiveQuestions = orderedQuestions.filter(isChoiceQuestion);
  const correctObjectiveCount = objectiveQuestions.filter(
    q => responses[q.id] === q.correctOptionIndex,
  ).length;
  const writtenCompletedCount = orderedQuestions.filter(
    q => !isChoiceQuestion(q) && isQuestionAnswered(q),
  ).length;
  const scorePercent = objectiveQuestions.length > 0
    ? Math.round((correctObjectiveCount / objectiveQuestions.length) * 100)
    : Math.round((answeredCount / totalQuestions) * 100);

  const handleFinishQuiz = () => {
    setIsCompleted(true);
    const simpleAnswers: Record<string, number> = {};
    objectiveQuestions.forEach(q => {
      const val = responses[q.id];
      if (typeof val === 'number') simpleAnswers[q.id] = val;
    });
    onFinish?.(
      objectiveQuestions.length > 0 ? correctObjectiveCount : writtenCompletedCount,
      objectiveQuestions.length > 0 ? objectiveQuestions.length : totalQuestions,
      simpleAnswers,
    );
  };

  const handleNext = () => {
    if (currentIndex < totalQuestions - 1) {
      setCurrentIndex(prev => prev + 1);
    } else {
      handleFinishQuiz();
    }
  };

  const handlePrevious = () => {
    if (currentIndex > 0) {
      setCurrentIndex(prev => prev - 1);
    }
  };

  const handleRetry = () => {
    setResponses({});
    setCurrentIndex(0);
    setIsCompleted(false);
  };

  // --- Separate Answer Key & Results Screen ---
  if (isCompleted) {
    return (
      <div
        className="v-card ui-page-enter"
        style={{
          padding: 'var(--space-6)',
          display: 'grid',
          gap: 'var(--space-6)',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 'var(--radius-pill)',
              margin: '0 auto var(--space-3) auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--accent-muted)',
              color: 'var(--accent)',
            }}
          >
            <Award size={28} aria-hidden="true" />
          </div>
          <h3 style={{ margin: '0 0 var(--space-2) 0', fontSize: 'var(--text-lg)', color: 'var(--text-primary)' }}>
            Question Set Completed — Answer Key Unlocked
          </h3>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            {bookTitle} · {assignmentTitle}
          </p>
        </div>

        <div
          style={{
            padding: 'var(--space-4)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--surface-2)',
            display: 'flex',
            justifyContent: 'space-around',
            alignItems: 'center',
            textAlign: 'center',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
          }}
        >
          {objectiveQuestions.length > 0 && (
            <div>
              <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--text-primary)' }}>
                {correctObjectiveCount} / {objectiveQuestions.length}
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Choice Accuracy</div>
            </div>
          )}
          <div>
            <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--text-primary)' }}>
              {answeredCount} / {totalQuestions}
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Responses Completed</div>
          </div>
          <div>
            <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--accent)' }}>
              {scorePercent}%
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>Mastery Score</div>
          </div>
        </div>

        <div className="ui-stagger-list" style={{ display: 'grid', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-primary)', fontWeight: 700, fontSize: 'var(--text-base)' }}>
            <KeyRound size={16} color="var(--accent)" aria-hidden="true" />
            <span>Separate Answer Key &amp; Explanations</span>
          </div>

          {orderedGroups.map(({ meta, items }) => (
            <div key={meta.id} style={{ display: 'grid', gap: 'var(--space-3)' }}>
              <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {meta.order}. {meta.label}
              </div>

              {items.map(({ question: q, displayNumber }) => {
                const userVal = responses[q.id];
                const choiceBacked = isChoiceQuestion(q);
                const diffKey = normalizeQuizDifficulty(q.difficulty, displayNumber - 1);
                const formatKey = normalizeQuizFormat(q.format, choiceBacked);
                const isRight = choiceBacked ? userVal === q.correctOptionIndex : Boolean(String(userVal || '').trim());

                return (
                  <div
                    key={q.id}
                    style={{
                      padding: 'var(--space-4)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--surface-2)',
                      display: 'grid',
                      gap: 'var(--space-2)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-primary)' }}>
                          Q{displayNumber}
                        </span>
                        <span className="v-status-badge">
                          {QUIZ_DIFFICULTY_LABELS[diffKey]} · {QUIZ_FORMAT_LABELS[formatKey]}
                        </span>
                      </div>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                        {choiceBacked &&
                          (isRight ? (
                            <CheckCircle2 size={15} color="var(--success)" aria-label="Correct" />
                          ) : (
                            <XCircle size={15} color="var(--danger)" aria-label="Incorrect" />
                          ))}
                        PDF p. {q.sourcePdfPages.join(', ')}
                      </span>
                    </div>

                    <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {q.question}
                    </div>

                    {choiceBacked ? (
                      <div
                        style={{
                          fontSize: 'var(--text-sm)',
                          padding: 'var(--space-2) var(--space-3)',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--success-muted)',
                          border: '1px solid var(--success-border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <strong>Correct Answer: </strong>
                        {String.fromCharCode(65 + q.correctOptionIndex)}: {q.options[q.correctOptionIndex]}
                        {typeof userVal === 'number' && userVal !== q.correctOptionIndex && (
                          <div style={{ marginTop: 'var(--space-1)', color: 'var(--danger)', fontSize: 'var(--text-xs)' }}>
                            Your selection: {String.fromCharCode(65 + userVal)}: {q.options[userVal]}
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        {typeof userVal === 'string' && userVal.trim() && (
                          <div
                            style={{
                              fontSize: 'var(--text-sm)',
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--surface)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <strong style={{ color: 'var(--text-primary)' }}>Your Response: </strong>
                            {userVal}
                          </div>
                        )}
                        {q.sampleAnswer && (
                          <div
                            style={{
                              fontSize: 'var(--text-sm)',
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--success-muted)',
                              border: '1px solid var(--success-border)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <strong>Model Answer: </strong>
                            {q.sampleAnswer}
                          </div>
                        )}
                      </>
                    )}

                    {q.authorPrinciple && (
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>Author&apos;s Principle: </strong>
                        {q.authorPrinciple}
                      </div>
                    )}

                    {q.interpretation && (
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>Interpretation: </strong>
                        {q.interpretation}
                      </div>
                    )}

                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>
                      <strong style={{ color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Sparkles size={13} color="var(--accent)" aria-hidden="true" /> Explanation:{' '}
                      </strong>
                      {q.explanation}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <button type="button" className="v-pill-btn" onClick={handleRetry}>
            <RotateCcw size={15} aria-hidden="true" />
            <span>Retry Question Set</span>
          </button>

          {onRegenerateQuiz && (
            <button
              type="button"
              className="v-pill-btn v-pill-btn-accent"
              onClick={async () => {
                setResponses({});
                setCurrentIndex(0);
                setIsCompleted(false);
                await onRegenerateQuiz();
              }}
              disabled={isRegenerating}
            >
              <BookOpen size={15} aria-hidden="true" />
              <span>{isRegenerating ? 'Regenerating…' : 'Generate Fresh Set'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // --- Active Question Screen ---
  const categoryMeta = getQuizCategoryMeta(normalizeQuizCategory(currentQuestion.category, currentIndex));
  const choiceBacked = isChoiceQuestion(currentQuestion);
  const diffKey = normalizeQuizDifficulty(currentQuestion.difficulty, currentIndex);
  const formatKey = normalizeQuizFormat(currentQuestion.format, choiceBacked);
  const currentResponse = responses[currentQuestion.id];
  const optionLetters = ['A', 'B', 'C', 'D'];

  return (
    <div
      className="v-card"
      style={{
        padding: 'var(--space-6)',
        display: 'grid',
        gap: 'var(--space-4)',
      }}
    >
      {/* Top Metadata Badges */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--text-primary)' }}>
            Question {currentIndex + 1} of {totalQuestions}
          </span>
          <span className="v-status-badge">{categoryMeta.order}. {categoryMeta.label}</span>
          <span className="v-status-badge">{QUIZ_DIFFICULTY_LABELS[diffKey]}</span>
          <span className="v-status-badge">{QUIZ_FORMAT_LABELS[formatKey]}</span>
          {currentQuestion.sourcePdfPages?.length > 0 && (
            <span className="v-status-badge">PDF p. {currentQuestion.sourcePdfPages.join(', ')}</span>
          )}
        </div>

        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
          {answeredCount}/{totalQuestions} answered · Answer key hidden until finish
        </div>
      </div>

      {/* Progress Bar (GPU-only scaleX) */}
      <div className="v-budget-bar">
        <div
          className="v-budget-bar-fill"
          style={{
            width: '100%',
            transform: `scaleX(${(currentIndex + 1) / totalQuestions})`,
            background: 'var(--accent)',
          }}
        />
      </div>

      {/* Question Prompt */}
      <div
        style={{
          fontSize: 'var(--text-base)',
          fontWeight: 600,
          color: 'var(--text-primary)',
          lineHeight: 'var(--leading-body)',
          padding: 'var(--space-1) 0',
        }}
      >
        {currentQuestion.question}
      </div>

      {/* Answer Input */}
      {choiceBacked ? (
        <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
          {currentQuestion.options.map((option, optIdx) => {
            const letter = optionLetters[optIdx] || `#${optIdx + 1}`;
            const isSelected = currentResponse === optIdx;

            return (
              <button
                key={optIdx}
                type="button"
                className="v-card--interactive"
                onClick={() => setResponses(prev => ({ ...prev, [currentQuestion.id]: optIdx }))}
                style={{
                  minHeight: 'var(--tap-min)',
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
                  background: isSelected ? 'var(--accent-muted)' : 'var(--surface)',
                  color: 'var(--text-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-3)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontSize: 'var(--text-sm)',
                  lineHeight: 'var(--leading-body)',
                }}
              >
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 'var(--radius-pill)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 'var(--text-xs)',
                    background: isSelected ? 'var(--accent)' : 'var(--surface-2)',
                    color: isSelected ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                    flexShrink: 0,
                  }}
                >
                  {letter}
                </span>
                <span>{option}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <textarea
          rows={4}
          value={typeof currentResponse === 'string' ? currentResponse : ''}
          onChange={e => setResponses(prev => ({ ...prev, [currentQuestion.id]: e.target.value }))}
          placeholder="Write your response based on the reading..."
          className="v-input font-system"
          style={{
            minHeight: 112,
            resize: 'vertical',
          }}
        />
      )}

      {/* Navigation Controls */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: 'var(--space-1)',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
        }}
      >
        <button
          type="button"
          className="v-pill-btn"
          disabled={currentIndex === 0}
          onClick={handlePrevious}
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span>Previous</span>
        </button>

        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {currentIndex < totalQuestions - 1 && (
            <button type="button" className="v-pill-btn" onClick={handleFinishQuiz}>
              Finish &amp; Reveal Key
            </button>
          )}
          <button type="button" className="v-pill-btn v-pill-btn-accent" onClick={handleNext}>
            <span>{currentIndex === totalQuestions - 1 ? 'Finish & Reveal Answer Key' : 'Next Question'}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}