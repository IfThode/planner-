'use client';

import React, { useEffect, useState } from 'react';
import { marked, type Tokens } from 'marked';
import { Check, Copy } from 'lucide-react';
import { apiFetch, getApiUrl } from '@/lib/api/apiClient';

interface FormattedMessageProps {
  content: string;
  className?: string;
}

function normalizeMarkdown(raw: string): string {
  if (!raw) return '';
  let text = raw;

  text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');
  text = text.replace(/\\\*/g, '*');
  text = text.replace(/\*{4,}/g, '**');

  const codeBlockCount = (text.match(/```/g) || []).length;
  if (codeBlockCount % 2 !== 0) {
    text += '\n```';
  }

  const boldCount = (text.match(/\*\*/g) || []).length;
  if (boldCount % 2 !== 0) {
    text += '**';
  }

  return text;
}

function sanitizeHref(href?: string): string {
  if (!href) return '#';
  const raw = href.trim();
  if (raw.startsWith('/api/books/') && !raw.includes('..')) {
    return raw;
  }
  const clean = raw.toLowerCase();
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('mailto:') || clean.startsWith('#')) {
    return raw;
  }
  return '#';
}

function ProtectedBookAssetImage({ src, alt }: { src: string; alt: string }) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    void (async () => {
      try {
        const response = await apiFetch(src);
        if (!response.ok) throw new Error('Image unavailable');
        const blob = await response.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setFailed(false);
        setResolvedSrc(objectUrl);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed || !resolvedSrc) return null;

  return (
    <figure className="sage-media-frame" style={{ margin: 'var(--space-3) 0', padding: 'var(--space-2)', borderRadius: 'var(--radius-md)' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        style={{
          maxWidth: '100%',
          height: 'auto',
          borderRadius: 'var(--radius-sm)',
          display: 'block',
        }}
      />
    </figure>
  );
}

function AuthenticatedMarkdownImage({ src, alt }: { src: string; alt: string }) {
  if (src.startsWith('/api/books/')) {
    return <ProtectedBookAssetImage key={src} src={src} alt={alt} />;
  }
  return (
    <figure className="sage-media-frame" style={{ margin: 'var(--space-3) 0', padding: 'var(--space-2)', borderRadius: 'var(--radius-md)' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        style={{
          maxWidth: '100%',
          height: 'auto',
          borderRadius: 'var(--radius-sm)',
          display: 'block',
        }}
      />
    </figure>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      style={{
        margin: 'var(--space-3) 0',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        border: '1px solid var(--border)',
        background: 'var(--surface-2)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 'var(--space-2) var(--space-3)',
          background: 'var(--surface)',
          borderBottom: '1px solid var(--border)',
          fontSize: 'var(--text-xs)',
          fontFamily: 'var(--font-mono)',
          color: 'var(--text-secondary)',
          fontWeight: 600,
        }}
      >
        <span>{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            minHeight: 'var(--tap-min)',
            background: copied ? 'var(--accent)' : 'var(--accent-muted)',
            border: '1px solid var(--accent-border)',
            color: copied ? 'var(--accent-contrast)' : 'var(--accent)',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 'var(--space-1)',
            padding: 'var(--space-1) var(--space-3)',
            borderRadius: 'var(--radius-sm)',
          }}
          title="Copy code"
        >
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: 'var(--space-3) var(--space-4)',
          overflowX: 'auto',
          fontSize: 'var(--text-sm)',
          lineHeight: 'var(--leading-body)',
          fontFamily: 'var(--font-mono)',
          color: 'var(--text-primary)',
        }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function FormattedMessage({ content, className }: FormattedMessageProps) {
  const normalized = normalizeMarkdown(content);

  const tokens = React.useMemo(() => {
    try {
      return marked.lexer(normalized, { gfm: true, breaks: true });
    } catch {
      return [];
    }
  }, [normalized]);

  const renderInlineToken = (token: Tokens.Generic, key: string | number): React.ReactNode => {
    switch (token.type) {
      case 'strong':
        return (
          <strong key={key} style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
            {token.tokens ? token.tokens.map((sub: any, i: number) => renderInlineToken(sub, i)) : token.text}
          </strong>
        );
      case 'em':
        return (
          <em key={key} style={{ fontStyle: 'italic', color: 'var(--text-primary)' }}>
            {token.tokens ? token.tokens.map((sub: any, i: number) => renderInlineToken(sub, i)) : token.text}
          </em>
        );
      case 'codespan':
        return (
          <code
            key={key}
            style={{
              padding: '2px var(--space-2)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.9em',
              color: 'var(--accent)',
            }}
          >
            {token.text}
          </code>
        );
      case 'link': {
        const safeHref = sanitizeHref(token.href);
        const resolvedHref = safeHref?.startsWith('/api/') ? getApiUrl(safeHref) : safeHref;
        return (
          <a
            key={key}
            href={resolvedHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: 'var(--accent)',
              textDecoration: 'underline',
              textUnderlineOffset: 3,
            }}
          >
            {token.tokens ? token.tokens.map((sub: any, i: number) => renderInlineToken(sub, i)) : token.text}
          </a>
        );
      }
      case 'image': {
        const safeSrc = sanitizeHref(token.href);
        if (safeSrc === '#') return null;
        return (
          <AuthenticatedMarkdownImage
            key={key}
            src={safeSrc}
            alt={token.text || 'Document image'}
          />
        );
      }
      case 'del':
        return (
          <del key={key} style={{ textDecoration: 'line-through', opacity: 0.7 }}>
            {token.tokens ? token.tokens.map((sub: any, i: number) => renderInlineToken(sub, i)) : token.text}
          </del>
        );
      case 'html': {
        const cleanText = token.text ? token.text.replace(/<[^>]*>/g, '') : '';
        return cleanText ? <span key={key}>{cleanText}</span> : null;
      }
      case 'text':
      default:
        return <span key={key}>{token.text}</span>;
    }
  };

  const renderInline = (inlineTokens?: Tokens.Generic[]): React.ReactNode => {
    if (!inlineTokens || inlineTokens.length === 0) return null;
    return inlineTokens.map((t, i) => renderInlineToken(t, i));
  };

  const renderBlockToken = (token: Tokens.Generic, index: number): React.ReactNode => {
    switch (token.type) {
      case 'heading': {
        const level = token.depth || 1;
        const fontSizes: Record<number, string> = {
          1: 'var(--text-lg)',
          2: 'var(--text-base)',
          3: 'var(--text-sm)',
          4: 'var(--text-sm)',
          5: 'var(--text-xs)',
          6: 'var(--text-xs)',
        };
        return (
          <div
            key={index}
            role="heading"
            aria-level={level}
            style={{
              fontSize: fontSizes[level] || 'var(--text-base)',
              fontWeight: 600,
              margin: 'var(--space-3) 0 var(--space-2)',
              color: 'var(--text-primary)',
              lineHeight: 'var(--leading-tight)',
            }}
          >
            {token.tokens ? renderInline(token.tokens) : token.text}
          </div>
        );
      }

      case 'paragraph':
        return (
          <p key={index} style={{ margin: 'var(--space-2) 0', lineHeight: 'var(--leading-body)', color: 'var(--text-primary)' }}>
            {token.tokens ? renderInline(token.tokens) : token.text}
          </p>
        );

      case 'list': {
        const isOrdered = token.ordered;
        const ListTag = isOrdered ? 'ol' : 'ul';
        return (
          <ListTag
            key={index}
            style={{
              margin: 'var(--space-2) 0',
              paddingLeft: isOrdered ? 22 : 18,
              listStyleType: isOrdered ? 'decimal' : 'disc',
              color: 'var(--text-primary)',
            }}
          >
            {token.items?.map((item: any, itemIdx: number) => (
              <li key={itemIdx} style={{ margin: 'var(--space-1) 0', lineHeight: 'var(--leading-body)' }}>
                {item.tokens ? renderInline(item.tokens) : item.text}
              </li>
            ))}
          </ListTag>
        );
      }

      case 'table':
        return (
          <div
            key={index}
            style={{
              width: '100%',
              overflowX: 'auto',
              margin: 'var(--space-3) 0',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--surface)',
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-strong)', background: 'var(--surface-2)' }}>
                  {token.header?.map((cell: any, hIdx: number) => (
                    <th
                      key={hIdx}
                      style={{
                        padding: 'var(--space-2) var(--space-3)',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        textAlign: cell.align || 'left',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {cell.tokens ? renderInline(cell.tokens) : cell.text}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {token.rows?.map((row: any[], rIdx: number) => (
                  <tr
                    key={rIdx}
                    style={{
                      borderBottom: rIdx === token.rows.length - 1 ? 'none' : '1px solid var(--border)',
                      background: rIdx % 2 === 1 ? 'var(--surface-2)' : 'var(--surface)',
                    }}
                  >
                    {row.map((cell: any, cIdx: number) => (
                      <td
                        key={cIdx}
                        style={{
                          padding: 'var(--space-2) var(--space-3)',
                          color: 'var(--text-secondary)',
                          textAlign: cell.align || 'left',
                        }}
                      >
                        {cell.tokens ? renderInline(cell.tokens) : cell.text}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'code':
        return <CodeBlock key={index} code={token.text || ''} lang={token.lang} />;

      case 'blockquote':
        return (
          <blockquote
            key={index}
            style={{
              margin: 'var(--space-2) 0',
              padding: 'var(--space-2) var(--space-4)',
              borderLeft: '3px solid var(--accent)',
              background: 'var(--surface-2)',
              borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
              fontStyle: 'italic',
              color: 'var(--text-secondary)',
            }}
          >
            {token.tokens ? (
              token.tokens.map((sub: any, sIdx: number) => renderBlockToken(sub, sIdx))
            ) : (
              <p style={{ margin: 0 }}>{token.text}</p>
            )}
          </blockquote>
        );

      case 'hr':
        return (
          <hr
            key={index}
            style={{
              border: 'none',
              borderTop: '1px solid var(--border)',
              margin: 'var(--space-3) 0',
            }}
          />
        );

      case 'html': {
        const rawHtml = String(token.text || '').trim();
        const pageCommentMatch = /^<!--\s*page\s+(\d+)\s*-->$/i.exec(rawHtml);
        if (pageCommentMatch) {
          const pageNumber = pageCommentMatch[1];
          return (
            <div
              key={index}
              id={`md-page-${pageNumber}`}
              style={{
                margin: 'var(--space-4) 0 var(--space-2)',
                paddingBottom: 'var(--space-1)',
                borderBottom: '1px solid var(--border)',
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: 'var(--accent)',
              }}
            >
              Page {pageNumber}
            </div>
          );
        }
        const clean = token.text ? token.text.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim() : '';
        return clean ? <p key={index} style={{ margin: 'var(--space-1) 0' }}>{clean}</p> : null;
      }

      case 'space':
        return null;

      default:
        return (
          <div key={index} style={{ margin: 'var(--space-1) 0' }}>
            {token.tokens ? renderInline(token.tokens) : token.text}
          </div>
        );
    }
  };

  if (!tokens || tokens.length === 0) {
    return <span className={className}>{content}</span>;
  }

  return (
    <div className={className} style={{ width: '100%', wordBreak: 'break-word' }}>
      {tokens.map((token, idx) => renderBlockToken(token, idx))}
    </div>
  );
}