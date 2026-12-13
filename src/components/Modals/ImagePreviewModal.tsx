'use client';

import React from 'react';
import { X } from 'lucide-react';

interface ImagePreviewModalProps {
  imageUrl: string | null;
  title: string;
  onClose: () => void;
}

export function ImagePreviewModal({ imageUrl, title, onClose }: ImagePreviewModalProps) {
  if (!imageUrl) return null;

  return (
    <div
      className="v-modal-backdrop"
      style={{ zIndex: 70 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${title}`}
    >
      <div
        className="g-card v-card v-modal-dialog sage-media-frame"
        style={{
          maxWidth: '90vw',
          maxHeight: 'calc(100dvh - var(--space-8) - var(--safe-top) - var(--safe-bottom))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
          padding: 'var(--space-2)',
          background: 'var(--sage-bg)',
        }}
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="g-icon-btn"
          style={{ position: 'absolute', top: 'var(--space-3)', right: 'var(--space-3)', zIndex: 10 }}
          aria-label="Close image preview"
        >
          <X size={15} />
        </button>

        <img
          src={imageUrl}
          alt={title}
          style={{ maxHeight: 'min(78dvh, calc(100dvh - var(--space-16) - var(--safe-top) - var(--safe-bottom)))', width: 'auto', objectFit: 'contain', margin: '0 auto', borderRadius: 'var(--radius-md)' }}
        />

        <div style={{ padding: 'var(--space-2) var(--space-4)', marginTop: 'var(--space-2)', borderRadius: 'var(--radius-md)', background: 'var(--sage-surface)', border: '1px solid var(--sage-border)', textAlign: 'center' }}>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--sage-text)' }}>{title}</p>
        </div>
      </div>
    </div>
  );
}
