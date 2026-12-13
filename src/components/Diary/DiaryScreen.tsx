'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ImagePlus,
  LoaderCircle,
  NotebookPen,
  Save,
  Trash2,
} from 'lucide-react';
import { db, mergeDayUpdate, enqueueSyncOperation } from '@/lib/db';
import { getTraditionalDayDate } from '@/lib/date/ethiopianTime';
import { syncEngine } from '@/lib/sync/syncEngine';
import { getStoredSessionToken } from '@/lib/api/apiClient';
import { deduplicateConflictMarkers } from '@/lib/sync/syncLogic';
import { compressImage } from '@/lib/utils/image';
import { CameraCaptureModal } from '@/components/Common/CameraCaptureModal';
import { VisualRichEditor } from '@/components/Note/VisualRichEditor';
import type { Day, DayDiaryEntry, DayDiaryPhoto, OfflineMediaItem } from '@/types';

function stripHtmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

async function fileToCompressedDataUrl(file: File): Promise<string> {
  try {
    return await compressImage(file);
  } catch {
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
  }
}

interface DiaryScreenProps {
  currentDate: string;
  onChangeDate: (date: string) => void;
  isPhone: boolean;
  onOpenLogin: () => void;
}

const MAX_DIARY_PHOTOS = 8;

function emptyEntry(date: string): DayDiaryEntry {
  return { date, text: '', photos: [], createdAt: 0, updatedAt: 0 };
}

function formatDiaryDate(date: string, options: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
}) {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function getDiaryFromDay(day: Day): DayDiaryEntry | null {
  const diary = day.sheetData?.diary;
  const cleanedText = diary?.text ? deduplicateConflictMarkers(diary.text) : '';
  const plainText = stripHtmlTags(cleanedText);
  if (!diary || (!plainText && !diary.photos?.length)) return null;
  return {
    ...diary,
    date: diary.date || day.date,
    text: cleanedText,
    photos: Array.isArray(diary.photos) ? diary.photos : [],
    createdAt: diary.createdAt || day.updatedAt,
    updatedAt: diary.updatedAt || day.updatedAt,
  };
}

export function DiaryScreen({ currentDate, onChangeDate, isPhone, onOpenLogin }: DiaryScreenProps) {
  const [entry, setEntry] = useState<DayDiaryEntry>(() => emptyEntry(currentDate));
  const [recentEntries, setRecentEntries] = useState<Day[]>([]);
  const [localMediaMap, setLocalMediaMap] = useState<Record<string, string>>({});
  const [pendingNotice, setPendingNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const versionRef = useRef(0);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestDraftRef = useRef({ date: currentDate, entry, isDirty });
  const persistEntryRef = useRef<((date: string, draft: DayDiaryEntry, triggerSync: boolean, version: number) => Promise<boolean>) | null>(null);
  latestDraftRef.current = { date: currentDate, entry, isDirty };

  const loadLocalMediaForDate = useCallback(async (date: string) => {
    try {
      const media = await db.offlineMedia.where('targetDate').equals(date).toArray();
      const map: Record<string, string> = {};
      for (const item of media) {
        if (item.uploadedUrl && item.status === 'uploaded') {
          map[item.id] = item.uploadedUrl;
        } else if (item.dataUrl) {
          map[item.id] = item.dataUrl;
        }
      }
      setLocalMediaMap(map);
    } catch {
      setLocalMediaMap({});
    }
  }, []);

  const refreshRecentEntries = useCallback(async () => {
    const days = await db.days.toArray();
    setRecentEntries(
      days
        .filter(day => Boolean(getDiaryFromDay(day)))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 12)
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setIsDirty(false);
    setError('');
    setPendingNotice('');
    versionRef.current += 1;

    Promise.all([db.days.get(currentDate), db.days.toArray(), db.offlineMedia.where('targetDate').equals(currentDate).toArray()])
      .then(([day, days, media]) => {
        if (cancelled) return;
        const savedEntry = day ? getDiaryFromDay(day) : null;
        setEntry(savedEntry || emptyEntry(currentDate));
        setLastSavedAt(savedEntry?.updatedAt || null);
        if (savedEntry && day?.sheetData?.diary?.text && savedEntry.text !== day.sheetData.diary.text) {
          const healAt = Date.now();
          void mergeDayUpdate(currentDate, () => ({
            sheetData: {
              diary: {
                ...savedEntry,
                textUpdatedAt: healAt,
                updatedAt: healAt,
              },
            },
            updatedAt: healAt,
          })).then(() => {
            syncEngine.notifyLocalMutation();
          });
        }
        const map: Record<string, string> = {};
        for (const item of media) {
          map[item.id] = item.uploadedUrl && item.status === 'uploaded' ? item.uploadedUrl : item.dataUrl;
        }
        setLocalMediaMap(map);
        setRecentEntries(
          days
            .filter(item => Boolean(getDiaryFromDay(item)))
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 12)
        );
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this day’s diary entry.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [currentDate]);

  useEffect(() => {
    const unsubRemote = syncEngine.subscribeRemoteChanges(async () => {
      await Promise.all([refreshRecentEntries(), loadLocalMediaForDate(currentDate)]);
      const updatedDay = await db.days.get(currentDate);
      const saved = updatedDay ? getDiaryFromDay(updatedDay) : null;
      if (!latestDraftRef.current.isDirty) {
        setEntry(saved || emptyEntry(currentDate));
        setLastSavedAt(saved?.updatedAt || null);
      } else if (saved) {
        const byOp = new Map(saved.photos.filter(p => p.operationId).map(p => [p.operationId!, p]));
        setEntry(prev => ({
          ...prev,
          photos: prev.photos.map(p => {
            if (p.operationId && byOp.has(p.operationId)) {
              const upgraded = byOp.get(p.operationId)!;
              if (!upgraded.url.startsWith('offline-media://')) {
                return upgraded;
              }
            }
            return p;
          }),
        }));
      }
    });
    return () => unsubRemote();
  }, [currentDate, refreshRecentEntries, loadLocalMediaForDate]);

  const persistEntry = useCallback((date: string, draft: DayDiaryEntry, triggerSync: boolean, version: number): Promise<boolean> => {
    const save = async (): Promise<boolean> => {
      setIsSaving(true);
      try {
        const now = Date.now();
        const existing = await db.days.get(date);
        const existingDiary = existing?.sheetData?.diary;
        const cleanedText = deduplicateConflictMarkers(draft.text || '');
        const textChanged = (existingDiary?.text || '') !== cleanedText;
        const resolvedBaseAt = textChanged
          ? existing?.synced === 0
            ? existingDiary?.textBaseUpdatedAt ?? existingDiary?.textUpdatedAt
            : existingDiary?.textUpdatedAt
          : existingDiary?.textBaseUpdatedAt ?? draft.textBaseUpdatedAt;
        const savedDiary: DayDiaryEntry = {
          ...draft,
          date,
          text: cleanedText,
          textUpdatedAt: textChanged ? now : (existingDiary?.textUpdatedAt || draft.textUpdatedAt || draft.updatedAt || now),
          ...(resolvedBaseAt !== undefined ? { textBaseUpdatedAt: resolvedBaseAt } : {}),
          photos: draft.photos || [],
          deletedPhotoIds: Array.from(
            new Set([...(existingDiary?.deletedPhotoIds || []), ...(draft.deletedPhotoIds || [])])
          ),
          createdAt: draft.createdAt || existingDiary?.createdAt || now,
          updatedAt: now,
        };
        const mergedDay = await mergeDayUpdate(date, () => ({
          sheetData: { diary: savedDiary },
          updatedAt: now,
        }));

        if (date === currentDate && version === versionRef.current) {
          setEntry(previous => ({
            ...previous,
            date,
            text: mergedDay.sheetData?.diary?.text ?? savedDiary.text,
            textUpdatedAt: mergedDay.sheetData?.diary?.textUpdatedAt ?? savedDiary.textUpdatedAt,
            textBaseUpdatedAt: mergedDay.sheetData?.diary?.textBaseUpdatedAt,
            createdAt: savedDiary.createdAt,
            updatedAt: now,
          }));
          setLastSavedAt(now);
          setIsDirty(false);
        }

        if (triggerSync) await syncEngine.triggerSync();
        else syncEngine.notifyLocalMutation();
        await refreshRecentEntries();
        return true;
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : 'Could not save this diary entry.');
        return false;
      } finally {
        setIsSaving(false);
      }
    };

    const queuedSave = saveQueueRef.current.then(save);
    saveQueueRef.current = queuedSave.then(() => undefined, () => undefined);
    return queuedSave;
  }, [currentDate, refreshRecentEntries]);

  persistEntryRef.current = persistEntry;

  useEffect(() => () => {
    const latest = latestDraftRef.current;
    if (!latest.isDirty || !persistEntryRef.current) return;
    void persistEntryRef.current(latest.date, { ...latest.entry, photos: [...latest.entry.photos] }, false, versionRef.current);
  }, []);

  useEffect(() => {
    if (isLoading || !isDirty) return;
    const date = currentDate;
    const draft = { ...entry, photos: [...entry.photos] };
    const version = versionRef.current;
    const timer = setTimeout(() => {
      void persistEntry(date, draft, false, version);
    }, 650);
    return () => clearTimeout(timer);
  }, [currentDate, entry, isDirty, isLoading, persistEntry]);

  const updateEntry = (update: (current: DayDiaryEntry) => DayDiaryEntry) => {
    versionRef.current += 1;
    setIsDirty(true);
    setError('');
    setEntry(current => update(current));
  };

  const changeDate = async (date: string) => {
    if (!date || date === currentDate || isUploading) return;
    if (isDirty) {
      const saved = await persistEntry(currentDate, { ...entry, photos: [...entry.photos] }, false, versionRef.current);
      if (!saved) return;
    }
    onChangeDate(date);
  };

  const shiftDate = (offset: number) => {
    const [year, month, day] = currentDate.split('-').map(Number);
    const shifted = new Date(Date.UTC(year, month - 1, day + offset, 12));
    void changeDate(shifted.toISOString().slice(0, 10));
  };

  const showToday = () => {
    const mode = typeof window === 'undefined' ? null : localStorage.getItem('np_calendar_mode');
    const today = mode === 'gregorian'
      ? new Date().toLocaleDateString('en-CA')
      : getTraditionalDayDate(new Date(), 'Africa/Addis_Ababa');
    void changeDate(today);
  };

  const saveNow = () => {
    if (!isDirty || isLoading) return;
    void persistEntry(currentDate, { ...entry, photos: [...entry.photos] }, true, versionRef.current);
  };

  const uploadPhotos = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    const selectedFiles = Array.from(files);
    if (entry.photos.length + selectedFiles.length > MAX_DIARY_PHOTOS) {
      setError(`Keep up to ${MAX_DIARY_PHOTOS} photos on each day’s entry.`);
      if (photoInputRef.current) photoInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    setError('');
    setPendingNotice('');
    try {
      const stagedPhotos: DayDiaryPhoto[] = [];
      const previewUpdates: Record<string, string> = {};

      for (const file of selectedFiles) {
        if (!file.type.startsWith('image/')) {
          throw new Error(`${file.name} is not an image file.`);
        }

        const dataUrl = await fileToCompressedDataUrl(file);
        const now = Date.now();
        const mediaId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `media-${crypto.randomUUID()}`
            : `media-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const operationId = `diary-photo-${mediaId}`;

        const offlineItem: OfflineMediaItem = {
          id: mediaId,
          operationId,
          targetType: 'diary_photo',
          targetDate: currentDate,
          filename: file.name,
          mimeType: file.type || 'image/jpeg',
          dataUrl,
          fileSize: dataUrl.length,
          status: 'pending',
          attempts: 0,
          createdAt: now,
          updatedAt: now,
        };

        await db.offlineMedia.put(offlineItem);
        previewUpdates[mediaId] = dataUrl;

        stagedPhotos.push({
          id: mediaId,
          operationId,
          url: `offline-media://${mediaId}`,
          filename: file.name,
          uploadedAt: now,
          pending: true,
        });
      }

      setLocalMediaMap(prev => ({ ...prev, ...previewUpdates }));
      const nextDraft: DayDiaryEntry = {
        ...entry,
        date: currentDate,
        photos: [...entry.photos, ...stagedPhotos],
        createdAt: entry.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      versionRef.current += 1;
      setEntry(nextDraft);

      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      const hasSession = typeof window !== 'undefined' && Boolean(getStoredSessionToken());

      await persistEntry(currentDate, nextDraft, isOnline && hasSession, versionRef.current);

      if (!isOnline) {
        setPendingNotice(
          `${stagedPhotos.length} photo${stagedPhotos.length === 1 ? '' : 's'} saved on this device and queued to upload when back online.`
        );
      } else if (!hasSession) {
        setPendingNotice('Saved on this device. Sign in to Cloud Sync when ready to upload queued photos.');
      } else {
        await loadLocalMediaForDate(currentDate);
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Photo staging failed.');
    } finally {
      setIsUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const removePhoto = (photoId: string) => {
    const target = entry.photos.find(photo => photo.id === photoId);
    if (target) {
      if (target.url.startsWith('offline-media://')) {
        const mediaId = target.url.slice('offline-media://'.length);
        void db.offlineMedia.delete(mediaId);
      } else if (target.url.startsWith('http')) {
        void enqueueSyncOperation('file_delete', target.fileId || target.id, {
          photoId: target.id,
          url: target.url,
        });
      }
    }

    updateEntry(current => ({
      ...current,
      photos: current.photos.filter(photo => photo.id !== photoId),
      deletedPhotoIds: Array.from(
        new Set([
          ...(current.deletedPhotoIds || []),
          photoId,
          ...(target?.fileId ? [target.fileId] : []),
        ])
      ),
    }));
  };

  const statusText = isLoading
    ? 'Loading this day’s entry…'
    : isUploading
    ? 'Uploading photos…'
    : isSaving
    ? 'Saving entry…'
    : isDirty
    ? 'Changes will save automatically'
    : lastSavedAt
    ? `Saved on this device at ${new Date(lastSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : 'Your entry is filed under the date shown below';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', paddingBottom: 'var(--safe-bottom)' }}>
      <section className="v-card" style={{ padding: isPhone ? 'var(--space-4)' : 'var(--space-6)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
          <div style={{ width: 44, height: 44, borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-muted)', color: 'var(--accent)', flexShrink: 0 }}>
            <NotebookPen size={20} aria-hidden="true" />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 className="font-bloody" style={{ fontSize: isPhone ? 'var(--text-xl)' : 'var(--text-2xl)', lineHeight: 'var(--leading-tight)', margin: 0 }}>
              Diary
            </h1>
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)', margin: 'var(--space-1) 0 0' }}>
              Keep a dated record of your days.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => shiftDate(-1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Previous day" disabled={isUploading}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <label
            style={{
              flex: 1,
              minWidth: 180,
              minHeight: 'var(--tap-min)',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              padding: 'var(--space-2) var(--space-3)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--surface)',
            }}
          >
            <CalendarDays size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} aria-hidden="true" />
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: 'var(--text-xs)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontWeight: 600 }}>Entry date</span>
              <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formatDiaryDate(currentDate)}</span>
            </span>
            <input
              aria-label="Choose diary date"
              type="date"
              value={currentDate}
              disabled={isUploading}
              onChange={event => void changeDate(event.target.value)}
              style={{ width: isPhone ? 40 : 140, maxWidth: '42%', color: 'var(--text-primary)', background: 'transparent', border: 0, fontSize: 'var(--text-sm)' }}
            />
          </label>
          <button type="button" onClick={() => shiftDate(1)} className="v-circle-btn" style={{ flexShrink: 0 }} aria-label="Next day" disabled={isUploading}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <button type="button" onClick={showToday} className="v-pill-btn" style={{ flexShrink: 0 }} disabled={isUploading}>
            Today
          </button>
        </div>

        <div style={{ borderRadius: 'var(--radius-md)', padding: isPhone ? 'var(--space-4)' : 'var(--space-6)', background: 'var(--surface-2)' }}>
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <div style={{ color: 'var(--accent)', fontSize: 'var(--text-xs)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Writing for
            </div>
            <div style={{ color: 'var(--text-primary)', fontSize: isPhone ? 'var(--text-base)' : 'var(--text-lg)', fontWeight: 700, marginTop: 'var(--space-1)' }}>
              {formatDiaryDate(currentDate)}
            </div>
          </div>

          <label htmlFor="diary-entry-text" style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginBottom: 'var(--space-2)' }}>
            What do you want to remember about this day?
          </label>
          <VisualRichEditor
            id="diary-entry-text"
            value={entry.text}
            disabled={isLoading}
            onChange={val => updateEntry(current => ({ ...current, text: val }))}
            placeholder="Write about what happened, what mattered, or how you felt…"
            minHeight={isPhone ? 220 : 290}
          />

          <div style={{ display: 'flex', alignItems: isPhone ? 'stretch' : 'center', justifyContent: 'space-between', gap: 'var(--space-3)', flexDirection: isPhone ? 'column' : 'row', marginTop: 'var(--space-3)' }}>
            <div style={{ minHeight: 20, display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
              {isSaving || isUploading ? (
                <LoaderCircle size={14} className="ui-spin" aria-hidden="true" />
              ) : lastSavedAt && !isDirty ? (
                <Check size={14} color="var(--success)" aria-hidden="true" />
              ) : (
                <Clock3 size={14} aria-hidden="true" />
              )}
              <span>{statusText}</span>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={event => void uploadPhotos(event.target.files)}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="v-pill-btn"
                onClick={() => photoInputRef.current?.click()}
                disabled={isLoading || isUploading || entry.photos.length >= MAX_DIARY_PHOTOS}
                style={{ flex: isPhone ? '1 1 auto' : undefined }}
              >
                {isUploading ? <LoaderCircle size={15} className="ui-spin" aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
                <span>{isUploading ? 'Uploading…' : 'Add photos'}</span>
              </button>
              <button
                type="button"
                className="v-pill-btn"
                onClick={() => setIsCameraOpen(true)}
                disabled={isLoading || isUploading || entry.photos.length >= MAX_DIARY_PHOTOS}
                style={{ flex: isPhone ? '1 1 auto' : undefined }}
              >
                <Camera size={15} aria-hidden="true" />
                <span>Use Camera</span>
              </button>
              <button
                type="button"
                className="v-pill-btn v-pill-btn-primary"
                onClick={saveNow}
                disabled={!isDirty || isSaving || isLoading}
                style={{ flex: isPhone ? '1 1 auto' : undefined }}
              >
                <Save size={15} aria-hidden="true" />
                <span>Save now</span>
              </button>
            </div>
          </div>

          {pendingNotice && (
            <div
              role="status"
              style={{
                marginTop: 'var(--space-3)',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--accent-border)',
                background: 'var(--accent-muted)',
                color: 'var(--text-primary)',
                fontSize: 'var(--text-xs)',
                lineHeight: 'var(--leading-body)',
              }}
            >
              {pendingNotice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              style={{
                marginTop: 'var(--space-3)',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--danger-border)',
                background: 'var(--danger-muted)',
                color: 'var(--danger)',
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                lineHeight: 'var(--leading-body)',
              }}
            >
              {error}
              {error.toLowerCase().includes('sign in') && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  style={{
                    display: 'block',
                    marginTop: 'var(--space-2)',
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--danger)',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                  }}
                >
                  Open Cloud Sync login
                </button>
              )}
            </div>
          )}

          {entry.photos.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${isPhone ? 2 : 3}, minmax(0, 1fr))`, gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
              {entry.photos.map(photo => {
                const isOfflinePlaceholder = photo.url.startsWith('offline-media://');
                const mediaKey = isOfflinePlaceholder ? photo.url.slice('offline-media://'.length) : '';
                const resolvedSrc = isOfflinePlaceholder ? (localMediaMap[mediaKey] || '') : photo.url;
                const isPendingUpload = Boolean(photo.pending || isOfflinePlaceholder);
                return (
                  <div
                    key={photo.id}
                    className="sage-media-frame"
                    style={{
                      position: 'relative',
                      minWidth: 0,
                      overflow: 'hidden',
                      aspectRatio: '1 / 1',
                      borderRadius: 'var(--radius-md)',
                      padding: 'var(--space-1)',
                      background: 'var(--surface)',
                    }}
                  >
                    {resolvedSrc ? (
                      <a
                        href={resolvedSrc}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${photo.filename}`}
                        style={{ display: 'block', width: '100%', height: '100%', borderRadius: 'var(--radius-sm)', overflow: 'hidden' }}
                      >
                        <img src={resolvedSrc} alt={photo.filename} loading="lazy" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
                      </a>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
                        Queued offline
                      </div>
                    )}
                    {isPendingUpload && (
                      <span
                        className="v-status-badge"
                        style={{ position: 'absolute', top: 'var(--space-2)', left: 'var(--space-2)', background: 'var(--surface)', color: 'var(--warning)' }}
                      >
                        Pending upload
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.id)}
                      className="v-circle-btn"
                      aria-label={`Remove ${photo.filename} from this diary entry`}
                      title="Remove from this entry"
                      style={{ position: 'absolute', top: 'var(--space-2)', right: 'var(--space-2)', color: 'var(--danger)' }}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        padding: 'var(--space-4) var(--space-2) var(--space-2)',
                        color: 'var(--text-on-scrim)',
                        fontSize: 'var(--text-xs)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        background: 'linear-gradient(transparent, var(--scrim-strong))',
                      }}
                    >
                      {photo.filename}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="v-card" style={{ padding: isPhone ? 'var(--space-4)' : 'var(--space-6)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)' }}>Past entries</h2>
            <p style={{ margin: 'var(--space-1) 0 0', color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
              Each note and photo stays attached to its day.
            </p>
          </div>
          <span className="v-status-badge">{recentEntries.length} recent</span>
        </div>
        {recentEntries.length === 0 ? (
          <div style={{ padding: 'var(--space-6) var(--space-4)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-strong)', background: 'var(--surface-2)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>
            Your saved diary days will appear here.
          </div>
        ) : (
          <div className="ui-stagger-list" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            {recentEntries.map(day => {
              const saved = getDiaryFromDay(day);
              if (!saved) return null;
              const active = day.date === currentDate;
              const preview = stripHtmlTags(saved.text).slice(0, 100);
              return (
                <button
                  type="button"
                  key={day.id}
                  className="v-card--interactive"
                  onClick={() => void changeDate(day.date)}
                  disabled={isUploading}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                    width: '100%',
                    minHeight: 'var(--tap-min)',
                    padding: 'var(--space-3) var(--space-4)',
                    textAlign: 'left',
                    borderRadius: 'var(--radius-md)',
                    border: active ? '1px solid var(--accent-border)' : '1px solid transparent',
                    background: active ? 'var(--accent-muted)' : 'var(--surface-2)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <CalendarDays size={18} style={{ color: active ? 'var(--accent)' : 'var(--text-muted)', flexShrink: 0 }} aria-hidden="true" />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                      {formatDiaryDate(day.date, { year: 'numeric', month: 'long', day: 'numeric' })}
                    </span>
                    <span style={{ display: 'block', marginTop: 2, color: 'var(--text-muted)', fontSize: 'var(--text-xs)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {preview || `${saved.photos.length} photo${saved.photos.length === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  {saved.photos.length > 0 && (
                    <span className="v-status-badge" style={{ flexShrink: 0 }}>
                      {saved.photos.length} photo{saved.photos.length === 1 ? '' : 's'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Take Diary Photo"
        confirmLabel="Add to Diary"
        onCapture={file => uploadPhotos([file])}
      />
    </div>
  );
}
