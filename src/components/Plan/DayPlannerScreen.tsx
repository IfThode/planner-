'use client';

/**
 * DayPlannerScreen — self-contained adapter for PlanScreen.
 * Loads sections from DB internally so it can be used as a standalone tab.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { db } from '@/lib/db';
import type { Section, Task } from '@/types';
import { PlanScreen } from './PlanScreen';
import { AutoPlanReviewModal } from '@/components/Modals/AutoPlanReviewModal';
import { TaskFormModal } from '@/components/Modals/TaskFormModal';

interface Props {
  currentDate: string;
  onChangeDate: (date: string) => void;
  isPhone: boolean;
}

export function DayPlannerScreen({ currentDate, onChangeDate, isPhone }: Props) {
  const [sections, setSections] = useState<Section[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [autoPlanData, setAutoPlanData] = useState<{
    prevDate: string;
    tasks: Task[];
  } | null>(null);

  useEffect(() => {
    db.sections.orderBy('order').toArray().then(setSections);
  }, []);

  const handleOpenAutoPlan = useCallback((prevDate: string, tasks: Task[]) => {
    setAutoPlanData({ prevDate, tasks });
  }, []);

  const handleOpenTaskModal = useCallback((task?: Task | null) => {
    setEditingTask(task ?? null);
    setIsTaskModalOpen(true);
  }, []);

  const handleCloseTaskModal = useCallback(() => {
    setIsTaskModalOpen(false);
    setEditingTask(null);
  }, []);

  const handleAutoPlanClose = useCallback(() => setAutoPlanData(null), []);

  return (
    <>
      <PlanScreen
        currentDate={currentDate}
        onChangeDate={onChangeDate}
        sections={sections}
        onOpenTaskModal={handleOpenTaskModal}
        onPreviewImage={(url) => setPreviewUrl(url)}
        onOpenAutoPlan={handleOpenAutoPlan}
        isPhone={isPhone}
      />

      {isTaskModalOpen && (
        <TaskFormModal
          isOpen={isTaskModalOpen}
          onClose={handleCloseTaskModal}
          currentDate={currentDate}
          sections={sections}
          existingTask={editingTask}
          onPreviewImage={(url) => setPreviewUrl(url)}
          isPhone={isPhone}
        />
      )}

      {/* Image Preview */}
      {previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          className="v-modal-backdrop"
          onClick={() => setPreviewUrl(null)}
          style={{ zIndex: 90, cursor: 'zoom-out' }}
        >
          <div
            className="v-modal-dialog sage-media-frame"
            onClick={e => e.stopPropagation()}
            style={{
              padding: 'var(--space-2)',
              cursor: 'default',
            }}
          >
            <img
              src={previewUrl}
              alt="Preview"
              style={{
                maxWidth: 'min(90vw, 900px)',
                maxHeight: '85dvh',
                borderRadius: 'var(--radius-md)',
                display: 'block',
              }}
            />
          </div>
        </div>
      )}

      {/* Auto-Plan Review */}
      {autoPlanData && (
        <AutoPlanReviewModal
          isOpen
          previousDate={autoPlanData.prevDate}
          targetDate={currentDate}
          candidateTasks={autoPlanData.tasks}
          sections={sections}
          onTasksImported={handleAutoPlanClose}
          onClose={handleAutoPlanClose}
        />
      )}
    </>
  );
}