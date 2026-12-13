'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react';
import type { ActionFeedbackEventDetail } from '@/lib/utils/actionFeedback';

export function ActionFeedbackHost() {
  const [notice, setNotice] = useState<ActionFeedbackEventDetail | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const onFeedback = (event: Event) => {
      const detail = (event as CustomEvent<ActionFeedbackEventDetail>).detail;
      if (!detail) return;
      if (timer) window.clearTimeout(timer);
      setNotice(detail);
      if (detail.status !== 'pending') {
        timer = window.setTimeout(
          () => setNotice(current => (current?.id === detail.id ? null : current)),
          detail.status === 'error' ? 5000 : 2200
        );
      }
    };
    window.addEventListener('samsspace:action-feedback', onFeedback);
    return () => {
      window.removeEventListener('samsspace:action-feedback', onFeedback);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!notice) return null;
  const pending = notice.status === 'pending';
  const error = notice.status === 'error';
  const variantClass = error
    ? 'ui-toast--error'
    : pending
    ? 'ui-toast--pending'
    : 'ui-toast--success';

  return (
    <div
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      className={`ui-toast ${variantClass}`}
    >
      {pending ? (
        <LoaderCircle size={18} className="ui-spin" color="var(--accent)" style={{ flexShrink: 0 }} aria-hidden="true" />
      ) : error ? (
        <AlertCircle size={18} color="var(--danger)" style={{ flexShrink: 0 }} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={18} color="var(--success)" style={{ flexShrink: 0 }} aria-hidden="true" />
      )}
      <span style={{ overflowWrap: 'anywhere' }}>{notice.message}</span>
    </div>
  );
}