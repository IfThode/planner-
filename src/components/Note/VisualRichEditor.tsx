'use client';

import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  Bold as BoldIcon,
  Underline as UnderlineIcon,
  Strikethrough as StrikethroughIcon,
  RotateCcw
} from 'lucide-react';
import { WritingColorControls } from '@/components/Common/WritingColorControls';
import {
  STANDARD_WRITING_COLORS,
  STANDARD_HIGHLIGHT_COLORS,
  normalizeColorToHex,
} from '@/lib/utils/colors';

interface VisualRichEditorProps {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  minHeight?: number | string;
  className?: string;
  disabled?: boolean;
}

export function VisualRichEditor({
  id,
  value,
  onChange,
  placeholder = 'Write here...',
  minHeight = 240,
  className = '',
  disabled = false,
}: VisualRichEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [selectedColor, setSelectedColor] = useState<string>('inherit');
  const [selectedHighlight, setSelectedHighlight] = useState<string>('transparent');
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!editorRef.current) return;
    if (document.activeElement !== editorRef.current) {
      if (editorRef.current.innerHTML !== (value || '')) {
        editorRef.current.innerHTML = value || '';
      }
    }
  }, [value]);

  const syncSelectionFormatting = useCallback(() => {
    const editor = editorRef.current;
    if (!editor || typeof window === 'undefined' || typeof document === 'undefined') return;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const insideEditor =
      document.activeElement === editor || Boolean(anchor && editor.contains(anchor));
    if (!insideEditor) return;

    try {
      const rawFore = normalizeColorToHex(document.queryCommandValue('foreColor'));
      const matchedColor = STANDARD_WRITING_COLORS.find(
        c => normalizeColorToHex(c.hex) === rawFore
      );
      setSelectedColor(matchedColor ? matchedColor.hex : 'inherit');

      const rawHilite = normalizeColorToHex(
        document.queryCommandValue('hiliteColor') || document.queryCommandValue('backColor')
      );
      const matchedHighlight = STANDARD_HIGHLIGHT_COLORS.find(
        h => normalizeColorToHex(h.hex) === rawHilite
      );
      setSelectedHighlight(matchedHighlight ? matchedHighlight.hex : 'transparent');
    } catch {
      // Headless or restricted DOMs may throw on queryCommandValue
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleSelectionChange = () => syncSelectionFormatting();
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [syncSelectionFormatting]);

  const notifyChange = () => {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    const cleaned =
      html === '<br>' || html === '<p><br></p>' || html === '<div><br></div>' ? '' : html;
    if (cleaned !== (value || '')) {
      onChange(cleaned);
    }
  };

  const handleInput = () => {
    notifyChange();
    syncSelectionFormatting();
  };

  const runExecCommand = (command: string, arg?: string) => {
    if (disabled) return false;
    if (editorRef.current && document.activeElement !== editorRef.current) {
      editorRef.current.focus();
    }
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // Ignore styleWithCSS unsupported error
    }
    return document.execCommand(command, false, arg);
  };

  const applyFormat = (command: string, arg?: string) => {
    if (disabled) return;
    runExecCommand(command, arg);
    notifyChange();
  };

  const applyTextColor = (color: string | 'inherit') => {
    if (disabled) return;
    setSelectedColor(color);
    if (color === 'inherit') {
      const fallbackColor = editorRef.current
        ? getComputedStyle(editorRef.current).color || '#182019'
        : '#182019';
      runExecCommand('foreColor', fallbackColor);
    } else {
      runExecCommand('foreColor', color);
    }
    notifyChange();
  };

  const applyHighlight = (color: string | 'transparent') => {
    if (disabled) return;
    setSelectedHighlight(color);
    if (color === 'transparent') {
      runExecCommand('hiliteColor', 'transparent');
      runExecCommand('backColor', 'transparent');
    } else {
      const ok = runExecCommand('hiliteColor', color);
      if (!ok) {
        runExecCommand('backColor', color);
      }
    }
    notifyChange();
  };

  const clearFormatting = () => {
    if (disabled) return;
    runExecCommand('removeFormat');
    setSelectedColor('inherit');
    setSelectedHighlight('transparent');
    notifyChange();
  };

  const isEmpty = !value || value === '<br>' || value === '<p><br></p>' || value === '<div><br></div>';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
        position: 'relative',
        opacity: disabled ? 0.65 : 1,
        pointerEvents: disabled ? 'none' : undefined,
      }}
    >
      {/* ── Visual Formatting Toolbar ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          padding: 'var(--space-2) var(--space-3)',
          background: 'var(--surface-2)',
          borderTopLeftRadius: 'var(--radius-md)',
          borderTopRightRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          borderBottom: 'none',
          flexWrap: 'wrap',
          position: 'relative',
          zIndex: 10,
        }}
      >
        <span
          style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.04em',
            marginRight: 'var(--space-1)',
          }}
        >
          FORMAT:
        </span>

        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); applyFormat('bold'); }}
          className="v-circle-btn"
          title="Bold (Select text & click)"
          aria-label="Bold"
        >
          <BoldIcon size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); applyFormat('underline'); }}
          className="v-circle-btn"
          title="Underline (Select text & click)"
          aria-label="Underline"
        >
          <UnderlineIcon size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); applyFormat('strikeThrough'); }}
          className="v-circle-btn"
          title="Strikethrough (Select text & click)"
          aria-label="Strikethrough"
        >
          <StrikethroughIcon size={16} aria-hidden="true" />
        </button>

        <div style={{ width: 1, height: 20, background: 'var(--border)', margin: '0 var(--space-1)' }} />

        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); clearFormatting(); }}
          className="v-circle-btn"
          title="Clear formatting on selection"
          aria-label="Clear formatting"
        >
          <RotateCcw size={15} aria-hidden="true" />
        </button>

        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', marginLeft: 'auto' }}>
          Select text to format
        </span>

        <div style={{ flexBasis: '100%', width: '100%' }}>
          <WritingColorControls
            selectedColor={selectedColor}
            onSelectColor={applyTextColor}
            selectedHighlight={selectedHighlight}
            onSelectHighlight={applyHighlight}
            showReset
            showHighlights
            preserveFocus
          />
        </div>
      </div>

      {/* ── ContentEditable Editor Area ── */}
      <div style={{ position: 'relative' }}>
        <div
          id={id}
          ref={editorRef}
          contentEditable={!disabled}
          aria-disabled={disabled}
          suppressContentEditableWarning={true}
          onInput={handleInput}
          onKeyUp={syncSelectionFormatting}
          onMouseUp={syncSelectionFormatting}
          onFocus={() => {
            setIsFocused(true);
            syncSelectionFormatting();
          }}
          onBlur={() => {
            setIsFocused(false);
            notifyChange();
          }}
          className={`rich-text-editor font-system ${className}`}
          style={{
            minHeight,
            padding: 'var(--space-4)',
            background: 'var(--surface)',
            border: `1px solid ${isFocused ? 'var(--accent)' : 'var(--border)'}`,
            borderBottomLeftRadius: 'var(--radius-md)',
            borderBottomRightRadius: 'var(--radius-md)',
            outline: isFocused ? '2px solid var(--accent-muted)' : 'none',
            outlineOffset: -1,
            color: 'var(--text-primary)',
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--text-base)',
            lineHeight: 'var(--leading-body)',
            wordBreak: 'break-word',
            whiteSpace: 'pre-wrap',
            cursor: 'text',
          }}
        />

        {isEmpty && !isFocused && (
          <div
            onClick={() => {
              editorRef.current?.focus();
            }}
            style={{
              position: 'absolute',
              top: 'var(--space-4)',
              left: 'var(--space-4)',
              right: 'var(--space-4)',
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-sans)',
              fontSize: 'var(--text-base)',
              lineHeight: 'var(--leading-body)',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          >
            {placeholder}
          </div>
        )}
      </div>
    </div>
  );
}