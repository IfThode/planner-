'use client';

/**
 * Reusable loading skeleton — shown while a screen is hydrating or fetching data.
 * Uses the transform-only .ui-skeleton shimmer from src/styles/design-tokens.css.
 */

import React from 'react';

interface SkeletonProps {
  /** Width (CSS value or number of px). Defaults to '100%'. */
  w?: string | number;
  /** Height in px. Defaults to 16. */
  h?: number;
  /** Border-radius. Defaults to 8. */
  r?: number;
  /** Additional inline styles. */
  style?: React.CSSProperties;
}

function Bone({ w = '100%', h = 16, r = 8, style }: SkeletonProps) {
  return (
    <div
      className="ui-skeleton"
      style={{
        width: typeof w === 'number' ? w : w,
        height: h,
        borderRadius: r,
        flexShrink: 0,
        ...style,
      }}
      aria-hidden="true"
    />
  );
}

interface ScreenSkeletonProps {
  rows?: number;
  showHeader?: boolean;
}

export function ScreenSkeleton({ rows = 4, showHeader = true }: ScreenSkeletonProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }} aria-label="Loading…" role="status">
      {showHeader && (
        <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <Bone w={36} h={36} r={999} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <Bone w="45%" h={14} r={6} />
            <Bone w="30%" h={10} r={6} />
          </div>
        </div>
      )}

      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="v-card"
          style={{
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center' }}>
            <Bone w={20} h={20} r={6} />
            <Bone w={`${55 + ((i * 17) % 35)}%`} h={14} r={6} />
            <Bone w={40} h={14} r={6} style={{ marginLeft: 'auto' }} />
          </div>
          {i % 2 === 0 && <Bone w={`${40 + ((i * 11) % 25)}%`} h={10} r={6} />}
        </div>
      ))}
    </div>
  );
}

/** Compact single-line skeleton bar for inline use */
export function InlineSkeleton({ w = '100%', h = 12 }: { w?: string | number; h?: number }) {
  return <Bone w={w} h={h} r={6} />;
}