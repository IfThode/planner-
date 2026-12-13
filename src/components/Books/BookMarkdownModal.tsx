'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api/apiClient';
import { FormattedMessage } from '@/components/Chat/FormattedMessage';
import { notifyFeedback } from '@/lib/utils/actionFeedback';
import type { BookRecord } from '@/lib/books/types';

interface MarkdownPageSummary {
  pdfPage: number;
  headings: string[];
  assetPaths: string[];
  warnings: string[];
}

interface BookMarkdownModalProps {
  isOpen: boolean;
  book: BookRecord;
  initialFromPage?: number;
  initialToPage?: number;
  onClose: () => void;
  onBookUpdated?: (updated: BookRecord) => void;
  onAskAi?: (prompt: string) => void;
}

export function BookMarkdownModal({
  isOpen,
  book,
  initialFromPage,
  initialToPage,
  onClose,
  onBookUpdated,
  onAskAi,
}: BookMarkdownModalProps) {
  const [markdown, setMarkdown] = useState('');
  const [renderedMarkdown, setRenderedMarkdown] = useState('');
  const [pages, setPages] = useState<MarkdownPageSummary[]>([]);
  const [assetCount, setAssetCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [reExtracting, setReExtracting] = useState(false);
  const [viewMode, setViewMode] = useState<'reader' | 'source'>('reader');
  const [scope, setScope] = useState<'section' | 'full'>(
    initialFromPage && initialToPage ? 'section' : 'full',
  );
  const [jumpPage, setJumpPage] = useState<number>(initialFromPage || book.startPage);
  const [error, setError] = useState('');

  const loadMarkdown = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const hasRange = scope === 'section' && initialFromPage && initialToPage;
      const query = hasRange
        ? `?from=${encodeURIComponent(String(initialFromPage))}&to=${encodeURIComponent(String(initialToPage))}`
        : '';
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/markdown${query}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Markdown content is not generated yet.');
      }
      setMarkdown(String(data.markdown || ''));
      setRenderedMarkdown(String(data.renderedMarkdown || data.markdown || ''));
      setAssetCount(Array.isArray(data.assetPaths) ? data.assetPaths.length : 0);
      if (Array.isArray(data.pages)) {
        setPages(data.pages);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load extracted Markdown.');
    } finally {
      setLoading(false);
    }
  }, [book.id, initialFromPage, initialToPage, scope]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await loadMarkdown();
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, loadMarkdown]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleReExtract = async () => {
    if (reExtracting) return;
    setReExtracting(true);
    setError('');
    try {
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Markdown extraction failed.');
      }
      if (data.book && onBookUpdated) {
        onBookUpdated(data.book);
      }
      notifyFeedback('success', 'Markdown regenerated via extract_order_pdf.py.');
      await loadMarkdown();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Markdown re-extraction failed.';
      setError(msg);
      notifyFeedback('error', msg);
    } finally {
      setReExtracting(false);
    }
  };

  const handleDownloadMarkdown = async () => {
    try {
      const hasRange = scope === 'section' && initialFromPage && initialToPage;
      const query = hasRange
        ? `?from=${encodeURIComponent(String(initialFromPage))}&to=${encodeURIComponent(String(initialToPage))}&download=true`
        : '?download=true';
      const response = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/markdown${query}`);
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Could not download Markdown file.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeTitle = book.title.replace(/[^A-Za-z0-9._-]+/g, '_');
      a.download = hasRange ? `${safeTitle}_p${initialFromPage}-${initialToPage}.md` : `${safeTitle}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to download .md file.';
      setError(msg);
      notifyFeedback('error', msg);
    }
  };

  const handleJumpPage = (pageNum: number) => {
    setJumpPage(pageNum);
    const el = document.getElementById(`md-page-${pageNum}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const wordCount = useMemo(() => {
    const plain = markdown.replace(/<!--[\s\S]*?-->/g, ' ').trim();
    return plain ? plain.split(/\s+/).length : 0;
  }, [markdown]);

  if (!isOpen) return null;

  const hasSectionScope = Boolean(initialFromPage && initialToPage);
  const rangeLabel =
    scope === 'section' && initialFromPage && initialToPage
      ? `Pages ${initialFromPage}–${initialToPage}`
      : `Pages ${book.startPage}–${book.endPage}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Markdown reader: ${book.title}`}
      className="v-modal-backdrop"
      style={{ zIndex: 1100 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="v-modal-dialog"
        style={{
          width: '100%',
          maxWidth: 960,
          height: 'min(92dvh, 900px)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Seamless Header */}
        <header
          style={{
            padding: 'var(--space-4)',
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-muted)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              <BookOpen size={18} aria-hidden="true" />
            </span>
            <div style={{ minWidth: 0 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'var(--text-base)',
                  fontWeight: 700,
                  lineHeight: 'var(--leading-tight)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {book.title}
              </h2>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
                {book.author ? `${book.author} · ` : ''}
                {rangeLabel}
                {wordCount > 0 ? ` · ~${wordCount.toLocaleString()} words` : ''}
                {assetCount > 0 ? ` · ${assetCount} image${assetCount === 1 ? '' : 's'}` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            {onAskAi && markdown.trim() && (
              <button
                type="button"
                className="v-pill-btn v-pill-btn-primary"
                onClick={() => {
                  onAskAi(
                    `Explain the key concepts briefly and concisely from "${book.title}" (${rangeLabel}):\n\n${markdown.slice(0, 6000)}`,
                  );
                }}
              >
                <Sparkles size={15} aria-hidden="true" />
                <span>Ask AI (Concise Concepts)</span>
              </button>
            )}
            <button
              type="button"
              className="v-pill-btn"
              disabled={!markdown || loading}
              onClick={() => void handleDownloadMarkdown()}
            >
              <Download size={15} aria-hidden="true" />
              <span>.md</span>
            </button>
            <button
              type="button"
              className="v-pill-btn"
              disabled={reExtracting}
              onClick={() => void handleReExtract()}
              title="Re-run extract_order_pdf.py to regenerate Markdown and extracted images"
            >
              {reExtracting ? (
                <Loader2 size={15} className="ui-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              <span>{reExtracting ? 'Extracting…' : 'Re-extract'}</span>
            </button>
            <button
              type="button"
              className="v-circle-btn"
              onClick={onClose}
              aria-label="Close Markdown reader"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Sub-toolbar */}
        <div
          style={{
            padding: 'var(--space-3) var(--space-4)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
            background: 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`v-pill-btn ${viewMode === 'reader' ? 'v-pill-btn-primary' : ''}`}
              onClick={() => setViewMode('reader')}
            >
              <FileText size={15} aria-hidden="true" />
              <span>Markdown View</span>
            </button>
            <button
              type="button"
              className={`v-pill-btn ${viewMode === 'source' ? 'v-pill-btn-primary' : ''}`}
              onClick={() => setViewMode('source')}
            >
              <Code2 size={15} aria-hidden="true" />
              <span>Raw .md</span>
            </button>

            {hasSectionScope && (
              <button
                type="button"
                className="v-pill-btn"
                onClick={() => setScope(prev => (prev === 'section' ? 'full' : 'section'))}
              >
                {scope === 'section' ? 'Show Full Book' : `Filter pp. ${initialFromPage}–${initialToPage}`}
              </button>
            )}
          </div>

          {pages.length > 1 && viewMode === 'reader' && scope === 'full' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', fontWeight: 500 }}>
              <span>Jump to:</span>
              <select
                value={jumpPage}
                onChange={(e) => handleJumpPage(Number(e.target.value))}
                className="v-input"
                style={{ width: 'auto', maxWidth: 240 }}
              >
                {pages.map(p => (
                  <option key={p.pdfPage} value={p.pdfPage}>
                    Page {p.pdfPage}{p.headings?.[0] ? ` — ${p.headings[0].slice(0, 38)}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Document Content */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 'clamp(var(--space-4), 3vw, var(--space-8))',
            lineHeight: 1.6,
            fontSize: 'var(--text-base)',
            background: 'var(--bg)',
          }}
        >
          {loading ? (
            <div
              role="status"
              aria-label="Loading Markdown document"
              style={{ maxWidth: 760, margin: '0 auto', display: 'grid', gap: 'var(--space-3)' }}
            >
              <div className="ui-skeleton" style={{ height: 24, width: '58%' }} />
              <div className="ui-skeleton" style={{ height: 16, width: '92%' }} />
              <div className="ui-skeleton" style={{ height: 16, width: '100%' }} />
              <div className="ui-skeleton" style={{ height: 16, width: '86%' }} />
              <div className="ui-skeleton" style={{ height: 16, width: '68%' }} />
            </div>
          ) : error ? (
            <div style={{ padding: 'var(--space-6) var(--space-3)', display: 'grid', gap: 'var(--space-3)', justifyItems: 'start' }}>
              <p style={{ margin: 0, color: 'var(--danger)', fontSize: 'var(--text-sm)', fontWeight: 500 }}>{error}</p>
              <button
                type="button"
                className="v-pill-btn v-pill-btn-accent"
                disabled={reExtracting}
                onClick={() => void handleReExtract()}
              >
                {reExtracting ? 'Extracting Markdown…' : 'Run Markdown Extraction'}
              </button>
            </div>
          ) : !markdown.trim() ? (
            <div style={{ padding: 'var(--space-8) var(--space-3)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>
              No Markdown content has been extracted yet. Click <strong>Re-extract</strong> above to generate it from the PDF.
            </div>
          ) : viewMode === 'source' ? (
            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-sm)',
                lineHeight: 1.6,
                color: 'var(--text-primary)',
              }}
            >
              {markdown}
            </pre>
          ) : (
            <article
              className="v-card"
              style={{
                maxWidth: 760,
                margin: '0 auto',
                width: '100%',
                padding: 'clamp(var(--space-4), 3vw, var(--space-6))',
              }}
            >
              <FormattedMessage content={renderedMarkdown || markdown} />
            </article>
          )}
        </div>
      </div>
    </div>
  );
}