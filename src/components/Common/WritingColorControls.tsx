'use client';

import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import {
  STANDARD_WRITING_COLORS,
  STANDARD_HIGHLIGHT_COLORS,
  normalizeColorToHex,
  type WritingColorOption,
} from '@/lib/utils/colors';

interface WritingColorControlsProps {
  selectedColor?: string;
  onSelectColor: (hex: string | 'inherit') => void;
  selectedHighlight?: string;
  onSelectHighlight?: (hex: string | 'transparent') => void;
  showReset?: boolean;
  showHighlights?: boolean;
  compact?: boolean;
  preserveFocus?: boolean;
}

function ColorSwatchButton({
  option,
  isSelected,
  onSelect,
  size,
  rounded,
  preserveFocus,
  prefix,
}: {
  option: WritingColorOption;
  isSelected: boolean;
  onSelect: () => void;
  size: number;
  rounded: string | number;
  preserveFocus: boolean;
  prefix: string;
}) {
  return (
    <button
      type="button"
      onMouseDown={e => {
        if (preserveFocus) {
          e.preventDefault();
        }
      }}
      onClick={onSelect}
      aria-label={`${prefix}: ${option.label}`}
      aria-pressed={isSelected}
      title={option.label}
      className={`writing-color-swatch${isSelected ? ' is-selected' : ''}`}
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        borderRadius: rounded,
        backgroundColor: option.hex,
        border: `1.5px solid ${isSelected ? 'var(--text-primary)' : option.borderColor}`,
        color: option.checkColor,
        boxShadow: isSelected
          ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)'
          : 'inset 0 0 0 1px var(--border)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        cursor: 'pointer',
        flexShrink: 0,
        touchAction: 'manipulation',
        transition: 'transform var(--dur-press) var(--ease-out)',
      }}
    >
      {isSelected && <Check size={Math.max(12, Math.round(size * 0.45))} strokeWidth={3} aria-hidden="true" />}
    </button>
  );
}

/**
 * Always-visible, accessible standard color swatches (Red, Orange, Yellow, Green,
 * Blue, Purple, Black, White) and optional highlights for all writing interfaces.
 */
export function WritingColorControls({
  selectedColor = '',
  onSelectColor,
  selectedHighlight = '',
  onSelectHighlight,
  showReset = true,
  showHighlights = true,
  compact = false,
  preserveFocus = true,
}: WritingColorControlsProps) {
  const normalizedSelectedColor = normalizeColorToHex(selectedColor);
  const normalizedSelectedHighlight = normalizeColorToHex(selectedHighlight);
  const swatchSize = compact ? 30 : 34;

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: compact ? 'var(--space-2)' : 'var(--space-3)',
        padding: compact ? 'var(--space-2)' : 'var(--space-2) var(--space-3)',
        borderRadius: 'var(--radius-md)',
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <span
          style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            letterSpacing: '0.03em',
          }}
        >
          Color:
        </span>

        {STANDARD_WRITING_COLORS.map(option => {
          const isSelected = normalizedSelectedColor !== '' && normalizedSelectedColor === normalizeColorToHex(option.hex);
          return (
            <ColorSwatchButton
              key={option.id}
              option={option}
              isSelected={isSelected}
              onSelect={() => onSelectColor(option.hex)}
              size={swatchSize}
              rounded="var(--radius-pill)"
              preserveFocus={preserveFocus}
              prefix="Text color"
            />
          );
        })}

        {showReset && (
          <button
            type="button"
            onMouseDown={e => {
              if (preserveFocus) {
                e.preventDefault();
              }
            }}
            onClick={() => onSelectColor('inherit')}
            aria-label="Reset text color to default"
            aria-pressed={normalizedSelectedColor === '' || selectedColor === 'inherit'}
            title="Default text color"
            className="writing-color-swatch"
            style={{
              minHeight: swatchSize,
              padding: '0 var(--space-3)',
              borderRadius: 'var(--radius-pill)',
              border: '1px solid var(--border-strong)',
              background:
                normalizedSelectedColor === '' || selectedColor === 'inherit'
                  ? 'var(--accent-muted)'
                  : 'var(--surface-2)',
              color:
                normalizedSelectedColor === '' || selectedColor === 'inherit'
                  ? 'var(--accent)'
                  : 'var(--text-primary)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 'var(--space-1)',
              cursor: 'pointer',
              flexShrink: 0,
              touchAction: 'manipulation',
            }}
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Auto</span>
          </button>
        )}
      </div>

      {showHighlights && onSelectHighlight && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            flexWrap: 'wrap',
            paddingLeft: compact ? 0 : 'var(--space-3)',
            borderLeft: compact ? 'none' : '1px solid var(--border)',
          }}
        >
          <span
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              letterSpacing: '0.03em',
            }}
          >
            Highlight:
          </span>

          {STANDARD_HIGHLIGHT_COLORS.map(option => {
            const isSelected =
              normalizedSelectedHighlight !== '' &&
              normalizedSelectedHighlight === normalizeColorToHex(option.hex);
            return (
              <ColorSwatchButton
                key={option.id}
                option={option}
                isSelected={isSelected}
                onSelect={() => onSelectHighlight(option.hex)}
                size={swatchSize - 2}
                rounded="var(--radius-sm)"
                preserveFocus={preserveFocus}
                prefix="Highlight"
              />
            );
          })}

          <button
            type="button"
            onMouseDown={e => {
              if (preserveFocus) {
                e.preventDefault();
              }
            }}
            onClick={() => onSelectHighlight('transparent')}
            aria-label="Clear highlight color"
            title="Clear highlight"
            className="writing-color-swatch"
            style={{
              width: swatchSize - 2,
              height: swatchSize - 2,
              minWidth: swatchSize - 2,
              minHeight: swatchSize - 2,
              borderRadius: 'var(--radius-sm)',
              border: '1.5px dashed var(--border-strong)',
              background: 'var(--surface-2)',
              color: 'var(--text-secondary)',
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
              cursor: 'pointer',
              flexShrink: 0,
              touchAction: 'manipulation',
            }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}