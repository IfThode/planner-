'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { db, mergeDayUpdate, getActiveTimer, getAIConversations, createAIConversation, updateAIConversationTitle, deleteAIConversation, getAIMessages, saveAIMessage } from '@/lib/db';
import { syncEngine } from '@/lib/sync/syncEngine';
import {
  X, Send, Trash2,
  CheckCircle2, AlertTriangle, RefreshCw,
  Maximize2, Minimize2, Check,
  Menu, Plus, Search, Edit2, Square, Mic, MicOff,
  Volume2, VolumeX, Paperclip, FileText, Camera,
  Play, Pause, LoaderCircle, Sliders, Headphones, Radio, Copy, MoreHorizontal,
  Pin, PinOff, MessageSquare
} from 'lucide-react';
import type { Task, Section, AIConversation, AIMessageItem } from '@/types';
import { apiFetch } from '@/lib/api/apiClient';
import { FormattedMessage } from './FormattedMessage';
import { useExpandableSidebar } from '@/components/Navigation/useExpandableSidebar';
import { formatSelectedTextForComposer } from '@/lib/chat/selectionUtils';
import { CameraCaptureModal } from '@/components/Common/CameraCaptureModal';
import { pickDefaultSection, resolveSectionFromList } from '@/lib/tasks/taskFormUtils';

interface AIChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  currentDate: string;
  isPhone: boolean;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  pendingSelectedText?: { id: number; text: string } | null;
  onConsumeSelectedText?: (id: number) => void;
}

export interface ActionReceipt {
  id: string;
  type: string;
  status: 'success' | 'pending' | 'cancelled' | 'error';
  message: string;
  action: {
    id: string;
    type: string;
    params: any;
    requiresConfirmation?: boolean;
  };
}

export interface AttachedFile {
  name: string;
  type: string;
  size: number;
  textContent?: string;
  dataUrl?: string;
}

function cleanMarkdownForSpeech(text: string): string {
  if (!text) return '';
  return text
    .replace(/```[\s\S]*?```/g, ' [Code snippet omitted] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[-*+]\s+/g, '')
    .replace(/\n+/g, ' ')
    .trim();
}

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  provider?: string;
  actions?: ActionReceipt[];
  attachments?: AttachedFile[];
}

function resolveDateString(dateInput: string | undefined, baseDate: string): string {
  if (!dateInput) return baseDate;
  const lower = dateInput.trim().toLowerCase();
  if (lower === 'today') return baseDate;
  if (lower === 'tomorrow') {
    const [y, m, d] = baseDate.split('-').map(Number);
    const dObj = new Date(Date.UTC(y, m - 1, d + 1));
    return dObj.toISOString().split('T')[0];
  }
  if (lower === 'yesterday') {
    const [y, m, d] = baseDate.split('-').map(Number);
    const dObj = new Date(Date.UTC(y, m - 1, d - 1));
    return dObj.toISOString().split('T')[0];
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(lower)) {
    return lower;
  }
  return baseDate;
}

function findTaskByQuery(query: string, tasks: Task[]): Task | null {
  if (!query) return null;
  const q = query.trim().toLowerCase();
  const byId = tasks.find(t => t.id === query);
  if (byId) return byId;
  const byExactTitle = tasks.find(t => t.title.toLowerCase() === q);
  if (byExactTitle) return byExactTitle;
  const byIncludes = tasks.filter(t => t.title.toLowerCase().includes(q) || q.includes(t.title.toLowerCase()));
  if (byIncludes.length > 0) return byIncludes[0];
  return null;
}

const DEFAULT_GREETING = 'Hi! What is on your mind?';

export function AIChatPanel({
  isOpen,
  onClose,
  currentDate,
  isPhone,
  isMaximized: controlledMaximized,
  onToggleMaximize,
  pendingSelectedText,
  onConsumeSelectedText,
}: AIChatPanelProps) {
  // ── Conversation & History States ──
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null);

  // ── Layout & Sidebar States ──
  const [internalMaximized, setInternalMaximized] = useState(false);
  const isMaximized = controlledMaximized ?? internalMaximized;
  const handleToggleMaximize = useCallback(() => {
    if (onToggleMaximize) onToggleMaximize();
    else setInternalMaximized(prev => !prev);
  }, [onToggleMaximize]);

  const [isSidebarPinned, setIsSidebarPinned] = useState<boolean>(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const chatPanelRootRef = useRef<HTMLDivElement | null>(null);
  const sidebarSearchInputRef = useRef<HTMLInputElement | null>(null);
  const headerActionsRef = useRef<HTMLDetailsElement>(null);

  const toggleChatSidebarPin = useCallback(() => {
    setIsSidebarPinned(prev => !prev);
  }, []);

  const {
    asideRef: chatSidebarRef,
    isExpanded: isDesktopSidebarExpanded,
    isToggledOpen: isDesktopSidebarToggledOpen,
    setIsToggledOpen: setIsDesktopSidebarToggledOpen,
    handlePointerEnter: handleSidebarPointerEnter,
    handlePointerLeave: handleSidebarPointerLeave,
    handleHamburgerPointerDown: handleSidebarHamburgerPointerDown,
    handleHamburgerClick: handleSidebarHamburgerClick,
    handlePinButtonClick: handleSidebarPinButtonClick,
    collapseAfterAction: collapseChatSidebarAfterAction,
  } = useExpandableSidebar({
    isPinned: isSidebarPinned,
    onTogglePin: toggleChatSidebarPin,
    keepExpanded: Boolean(editingConvId || confirmDeleteConvId || isSearchFocused),
  });

  useEffect(() => {
    if (isOpen) {
      setIsSidebarPinned(false);
      setIsDesktopSidebarToggledOpen(false);
      setIsMobileDrawerOpen(false);
    }
  }, [isOpen, setIsDesktopSidebarToggledOpen]);

  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!headerActionsRef.current?.contains(event.target as Node)) {
        if (headerActionsRef.current) headerActionsRef.current.open = false;
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !headerActionsRef.current?.open) return;
      event.preventDefault();
      event.stopPropagation();
      headerActionsRef.current.open = false;
      headerActionsRef.current.querySelector('summary')?.focus();
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, []);

  // ── Chat Messages & Composer ──
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: DEFAULT_GREETING,
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [lifecycleState, setLifecycleState] = useState<
    'idle' | 'submitting' | 'connecting' | 'thinking' | 'using_tool' | 'streaming' | 'completed' | 'failed' | 'cancelled'
  >('idle');
  const [activityLabel, setActivityLabel] = useState<string>('');
  const [activeProviderName, setActiveProviderName] = useState<string>('Google Gemini');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);

  // ── Voice & Audio ──
  const [isDictating, setIsDictating] = useState(false);
  const [isSpeakingMessageId, setIsSpeakingMessageId] = useState<string | null>(null);
  const [isPausedMessageId, setIsPausedMessageId] = useState<string | null>(null);
  const [speechLoadingId, setSpeechLoadingId] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<{ messageId: string; error: string; canFallbackToBrowser: boolean } | null>(null);
  const [speechFallbackNotice, setSpeechFallbackNotice] = useState<{ messageId: string; providerName: string } | null>(null);
  const [selectedVoiceProvider, setSelectedVoiceProvider] = useState<string>('elevenlabs');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('pNInz6obpgDQGcFmaJgB');
  const [voiceSpeed, setVoiceSpeed] = useState<number>(1.0);
  const [voiceConfigData, setVoiceConfigData] = useState<any>(null);
  const [isVoiceSettingsOpen, setIsVoiceSettingsOpen] = useState(false);
  const [autoSpeakResponses] = useState(false);
  const autoSpeakResponsesRef = useRef(false);
  const [isTestingVoice, setIsTestingVoice] = useState(false);

  // ── Hands-Free Continuous Duplex Live Voice Call ──
  const [isLiveCallActive, setIsLiveCallActive] = useState(false);
  const isLiveCallActiveRef = useRef(false);
  const [callStatus, setCallStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const callStatusRef = useRef<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [callSubtitle, setCallSubtitle] = useState('Listening... Speak naturally.');
  const [isCallMuted, setIsCallMuted] = useState(false);
  const isCallMutedRef = useRef(false);
  const callRecognitionRef = useRef<any>(null);
  const callSilenceTimerRef = useRef<any>(null);
  const callTranscriptRef = useRef<string>('');

  useEffect(() => {
    isLiveCallActiveRef.current = isLiveCallActive;
  }, [isLiveCallActive]);

  useEffect(() => {
    callStatusRef.current = callStatus;
  }, [callStatus]);

  useEffect(() => {
    isCallMutedRef.current = isCallMuted;
  }, [isCallMuted]);

  const recognitionRef = useRef<any>(null);
  const chatAudioRef = useRef<HTMLAudioElement | null>(null);
  const chatAudioUrlRef = useRef<string | null>(null);
  const chatAudioAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    autoSpeakResponsesRef.current = autoSpeakResponses;
  }, [autoSpeakResponses]);

  const saveVoiceSettings = useCallback((provider: string, voiceId: string, speed: number) => {
    setSelectedVoiceProvider(provider);
    setSelectedVoiceId(voiceId);
    setVoiceSpeed(speed);
    try {
      localStorage.setItem('np_voice_provider', provider);
      localStorage.setItem('np_voice_id', voiceId);
      localStorage.setItem('np_voice_speed', String(speed));
    } catch {}
  }, []);

  useEffect(() => {
    try {
      const savedProvider = localStorage.getItem('np_voice_provider');
      if (savedProvider) setSelectedVoiceProvider(savedProvider);
      const savedVoice = localStorage.getItem('np_voice_id');
      if (savedVoice) setSelectedVoiceId(savedVoice);
      const savedSpeed = localStorage.getItem('np_voice_speed');
      if (savedSpeed) setVoiceSpeed(Number(savedSpeed) || 1.0);
      try { localStorage.removeItem('np_voice_auto_speak'); } catch {}
    } catch {}

    apiFetch('/api/voice/config')
      .then(res => res.json())
      .then(data => {
        if (data?.ok) {
          setVoiceConfigData(data);
          try {
            const savedProv = localStorage.getItem('np_voice_provider');
            if (!savedProv && data.activeProvider) {
              setSelectedVoiceProvider(data.activeProvider);
            }
            const savedV = localStorage.getItem('np_voice_id');
            if (!savedV && data.activeVoiceId) {
              setSelectedVoiceId(data.activeVoiceId);
            }
          } catch {}
        }
      })
      .catch(() => null);
  }, []);

  // ── Avatar Profile ──
  const [profileAvatar, setProfileAvatar] = useState<string>('/icons/icon-192.png');
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  // ── Refs ──
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedAvatar = localStorage.getItem('np_sams_ai_avatar');
      if (savedAvatar) setProfileAvatar(savedAvatar);
    }
    loadConversations();
  }, []);

  const loadConversations = async () => {
    try {
      const list = await getAIConversations('owner');
      setConversations(list);
      if (list.length > 0 && !activeConversationId) {
        await selectConversation(list[0].id);
      }

      const res = await apiFetch('/api/ai/history?assistant=sams_ai');
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.ok && Array.isArray(data.conversations)) {
          const serverConvs: AIConversation[] = data.conversations;
          const serverMsgs: Record<string, AIMessageItem[]> = data.messages || {};

          for (const c of serverConvs) {
            await db.aiConversations.put(c);
          }
          for (const cId of Object.keys(serverMsgs)) {
            const ms = serverMsgs[cId];
            if (Array.isArray(ms)) {
              for (const m of ms) {
                await db.aiMessages.put(m);
              }
            }
          }

          const localOnly = list.filter(l => !serverConvs.some(s => s.id === l.id));
          if (localOnly.length > 0) {
            const allLocalMsgs: AIMessageItem[] = [];
            for (const loc of localOnly) {
              const ms = await getAIMessages(loc.id);
              allLocalMsgs.push(...ms);
            }
            apiFetch('/api/ai/history', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                assistant: 'sams_ai',
                action: 'sync',
                conversations: localOnly,
                messages: allLocalMsgs,
              }),
            }).catch(() => null);
          }

          const merged = await getAIConversations('owner');
          setConversations(merged);
          if (merged.length > 0) {
            const curId = activeConversationId || merged[0].id;
            const target = merged.find(c => c.id === curId) || merged[0];
            await selectConversation(target.id);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load conversations from Dexie/Server:', e);
    }
  };

  const selectConversation = async (convId: string) => {
    setActiveConversationId(convId);
    if (isPhone) setIsMobileDrawerOpen(false);
    else collapseChatSidebarAfterAction();
    try {
      const dbMsgs = await getAIMessages(convId);
      if (dbMsgs.length > 0) {
        setMessages(dbMsgs.map(m => ({
          id: m.id,
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
          provider: m.provider,
          actions: m.actions,
        })));
      } else {
        setMessages([
          {
            id: 'welcome',
            role: 'assistant',
            content: DEFAULT_GREETING,
            timestamp: Date.now(),
          },
        ]);
      }
    } catch {}
  };

  const handleStartNewChat = async () => {
    setActiveConversationId(null);
    setAttachedFiles([]);
    setInput('');
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: DEFAULT_GREETING,
        timestamp: Date.now(),
      },
    ]);
    if (isPhone) setIsMobileDrawerOpen(false);
    else collapseChatSidebarAfterAction();
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const handleSaveRename = async (convId: string) => {
    if (!editingTitle.trim()) {
      setEditingConvId(null);
      return;
    }
    const updated = await updateAIConversationTitle(convId, editingTitle.trim());
    setConversations(prev => prev.map(c => c.id === convId ? { ...c, title: editingTitle.trim() } : c));
    setEditingConvId(null);
    if (updated) {
      apiFetch('/api/ai/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistant: 'sams_ai',
          action: 'save_conversation',
          conversation: updated,
        }),
      }).catch(() => null);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    await deleteAIConversation(convId);
    setConversations(prev => prev.filter(c => c.id !== convId));
    setConfirmDeleteConvId(null);
    if (activeConversationId === convId) {
      handleStartNewChat();
    }
    apiFetch('/api/ai/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistant: 'sams_ai',
        action: 'delete_conversation',
        conversationId: convId,
      }),
    }).catch(() => null);
  };

  const lastConsumedContextIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen || !pendingSelectedText) return;
    if (lastConsumedContextIdRef.current === pendingSelectedText.id) return;
    lastConsumedContextIdRef.current = pendingSelectedText.id;

    const selected = pendingSelectedText.text;
    setInput(prev => formatSelectedTextForComposer(prev, selected));
    onConsumeSelectedText?.(pendingSelectedText.id);

    const timer = window.setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
      el.scrollTop = el.scrollHeight;
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, pendingSelectedText, onConsumeSelectedText]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || !isOpen) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, Math.max(44, el.scrollHeight))}px`;
  }, [input, isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === 'Escape') {
        if (confirmDeleteConvId) {
          setConfirmDeleteConvId(null);
          return;
        }
        if (editingConvId) {
          setEditingConvId(null);
          return;
        }
        if (isPhone && isMobileDrawerOpen) {
          setIsMobileDrawerOpen(false);
          return;
        }
        if (!isPhone && isDesktopSidebarToggledOpen && !isSidebarPinned) {
          setIsDesktopSidebarToggledOpen(false);
          return;
        }
        if (isPhone || (typeof document !== 'undefined' && chatPanelRootRef.current?.contains(document.activeElement))) {
          onClose();
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleStartNewChat();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPhone, isMobileDrawerOpen, isDesktopSidebarToggledOpen, isSidebarPinned, setIsDesktopSidebarToggledOpen, confirmDeleteConvId, editingConvId, onClose]);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, messages]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (callSilenceTimerRef.current) {
        clearTimeout(callSilenceTimerRef.current);
        callSilenceTimerRef.current = null;
      }
      if (callRecognitionRef.current) {
        try { callRecognitionRef.current.abort(); } catch {}
        callRecognitionRef.current = null;
      }
      if (chatAudioRef.current) {
        chatAudioRef.current.pause();
        chatAudioRef.current.src = '';
        chatAudioRef.current = null;
      }
      if (chatAudioUrlRef.current) {
        URL.revokeObjectURL(chatAudioUrlRef.current);
        chatAudioUrlRef.current = null;
      }
      chatAudioAbortRef.current?.abort();
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
    };
  }, []);

  const gatherFullContext = async () => {
    const monthId = currentDate.slice(0, 7);
    const [todayTasks, allTasks, sections, dayRecord, activeTimer, timeLogsToday, allWeeks, monthlyPlan] = await Promise.all([
      db.tasks.filter(t => t.date === currentDate && !t.deleted).toArray(),
      db.tasks.filter(t => !t.deleted).toArray(),
      db.sections.filter(s => !s.deleted).toArray(),
      db.days.get(currentDate),
      getActiveTimer(),
      db.timeLogs.filter(tl => tl.date === currentDate && !tl.deleted).toArray(),
      db.weeklyPlans.filter(w => !w.deleted).toArray(),
      db.monthlyPlans.get(monthId),
    ]);

    const weeklyPlan = allWeeks.find(w => currentDate >= w.startDate && currentDate <= w.endDate) || null;

    return {
      currentDate,
      focusBudgetHours: dayRecord?.freeHours || 8,
      todayTasks: todayTasks.map(t => {
        const sec = sections.find(s => s.id === t.sectionId);
        return {
          id: t.id,
          title: t.title,
          sectionId: t.sectionId,
          sectionName: sec?.name || 'General',
          isCompleted: t.isCompleted,
          status: t.status,
          startTime: t.startTime,
          endTime: t.endTime,
          scheduledMinutes: t.scheduledMinutes || t.estimatedMinutes || 60,
          estimatedMinutes: t.estimatedMinutes,
          priority: t.priority,
          mustDo: t.mustDo,
          deadline: t.deadline,
          description: t.description,
        };
      }),
      recentTasks: allTasks.slice(-50).map(t => {
        const sec = sections.find(s => s.id === t.sectionId);
        return {
          id: t.id,
          title: t.title,
          date: t.date,
          isCompleted: t.isCompleted,
          sectionName: sec?.name || 'General',
          priority: t.priority,
          deadline: t.deadline,
        };
      }),
      sections: sections.map(s => ({
        id: s.id,
        name: s.name,
        color: s.color,
        dailyTargetMinutes: s.dailyTargetMinutes,
        targetType: s.targetType,
      })),
      dayRecord,
      activeTimer,
      timeLogsToday,
      weeklyPlan: weeklyPlan ? {
        startDate: weeklyPlan.startDate,
        endDate: weeklyPlan.endDate,
        goals: weeklyPlan.goals,
        aastuCommitments: weeklyPlan.aastuCommitments,
        deepWorkTargets: weeklyPlan.deepWorkTargets,
      } : null,
      monthlyPlan: monthlyPlan ? {
        month: monthlyPlan.month,
        title: monthlyPlan.title,
        academicPriorities: monthlyPlan.academicPriorities,
        editingTargets: monthlyPlan.editingTargets,
      } : null,
    };
  };

  const executeLocalAction = async (action: any): Promise<ActionReceipt> => {
    try {
      const [allTasks, sections] = await Promise.all([
        db.tasks.toArray(),
        db.sections.filter(s => !s.deleted).toArray(),
      ]);

      if (action.type === 'create_task') {
        if (action.status === 'failed') {
          return {
            id: action.id,
            type: 'create_task',
            status: 'error',
            message: action.error || 'Server failed to save task to database.',
            action,
          };
        }

        if (action.savedTask) {
          const saved: Task = action.savedTask;
          await db.tasks.put({ ...saved, synced: 1 });
          syncEngine.notifyLocalMutation();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('samsspace:task-created', { detail: saved }));
            window.dispatchEvent(new CustomEvent('nightplanner:task-created', { detail: saved }));
          }
          const matchedSec = sections.find(s => s.id === saved.sectionId);
          return {
            id: action.id,
            type: 'create_task',
            status: 'success',
            message: `Created task "${saved.title}" in ${matchedSec?.name || 'Tasks'} (${saved.date}, ${saved.scheduledMinutes || saved.estimatedMinutes || 60}m)`,
            action,
          };
        }

        const params = action.params || {};
        const targetDate = resolveDateString(params.date, currentDate);
        const sec = resolveSectionFromList(sections, {
          sectionId: params.sectionId,
          section: params.section,
          category: params.category,
          sectionName: params.sectionName,
        }) || pickDefaultSection(sections);

        const duration = Number(params.scheduledMinutes ?? params.estimatedMinutes) || 60;
        const now = Date.now();
        const newTask: Task = {
          id: crypto.randomUUID(),
          date: targetDate,
          sectionId: sec?.id || 'default-sec-1',
          title: params.title || 'New Task',
          description: params.description || '',
          strategy: '',
          doneMeans: '',
          estimatedMinutes: duration,
          scheduledMinutes: duration,
          priority: params.priority || 'Medium',
          mustDo: params.mustDo || false,
          startTime: params.startTime,
          endTime: params.endTime,
          deadline: params.deadline || targetDate,
          tags: [],
          icon: '🎯',
          isCompleted: false,
          completedAt: null,
          order: 99,
          createdAt: now,
          updatedAt: now,
          deleted: false,
          isSample: false,
          synced: 0,
          status: 'not_started',
        };

        await db.tasks.put(newTask);
        syncEngine.notifyLocalMutation();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('samsspace:task-created', { detail: newTask }));
          window.dispatchEvent(new CustomEvent('nightplanner:task-created', { detail: newTask }));
        }

        return {
          id: action.id,
          type: 'create_task',
          status: 'success',
          message: `Created task "${newTask.title}" in ${sec?.name || 'Tasks'} (${targetDate}, ${duration}m)`,
          action,
        };
      }

      if (action.type === 'update_task') {
        if (action.status === 'failed') {
          return {
            id: action.id,
            type: 'update_task',
            status: 'error',
            message: action.error || 'Server failed to update task in database.',
            action,
          };
        }

        if (action.savedTask) {
          const saved: Task = action.savedTask;
          await db.tasks.put({ ...saved, synced: 1 });
          syncEngine.notifyLocalMutation();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('samsspace:task-updated', { detail: saved }));
            window.dispatchEvent(new CustomEvent('nightplanner:task-updated', { detail: saved }));
          }
          return {
            id: action.id,
            type: 'update_task',
            status: 'success',
            message: `Updated task "${saved.title}"`,
            action,
          };
        }

        const params = action.params || {};
        const query = params.taskIdentifier || '';
        const targetTask = findTaskByQuery(query, allTasks.filter(t => !t.deleted));

        if (!targetTask) {
          return {
            id: action.id,
            type: 'update_task',
            status: 'error',
            message: `Could not find task matching "${query}".`,
            action,
          };
        }

        const updates = params.updates || {};
        if (updates.isCompleted !== undefined) {
          targetTask.isCompleted = Boolean(updates.isCompleted);
          targetTask.completedAt = updates.isCompleted ? Date.now() : null;
          targetTask.status = updates.isCompleted ? 'completed' : 'not_started';
        }
        if (updates.title) targetTask.title = updates.title;
        if (updates.date) targetTask.date = resolveDateString(updates.date, currentDate);
        if (updates.deadline) targetTask.deadline = resolveDateString(updates.deadline, currentDate);
        if (updates.priority) targetTask.priority = updates.priority;
        if (updates.startTime) targetTask.startTime = updates.startTime;
        if (updates.endTime) targetTask.endTime = updates.endTime;
        const updatedMinutes = Number(updates.scheduledMinutes ?? updates.estimatedMinutes);
        if (Number.isFinite(updatedMinutes) && updatedMinutes > 0) {
          targetTask.scheduledMinutes = Math.round(updatedMinutes);
          targetTask.estimatedMinutes = Math.round(updatedMinutes);
        }
        if (updates.sectionId || updates.section || updates.category) {
          const s = resolveSectionFromList(sections, {
            sectionId: updates.sectionId,
            section: updates.section,
            category: updates.category,
          });
          if (s) targetTask.sectionId = s.id;
        }

        targetTask.updatedAt = Date.now();
        targetTask.synced = 0;
        await db.tasks.put(targetTask);
        syncEngine.notifyLocalMutation();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('samsspace:task-updated', { detail: targetTask }));
          window.dispatchEvent(new CustomEvent('nightplanner:task-updated', { detail: targetTask }));
        }

        return {
          id: action.id,
          type: 'update_task',
          status: 'success',
          message: `Updated task "${targetTask.title}"`,
          action,
        };
      }

      if (action.type === 'delete_task') {
        if (action.requiresConfirmation) {
          return {
            id: action.id,
            type: 'delete_task',
            status: 'pending',
            message: `Are you sure you want to permanently delete task "${action.params?.taskTitle || action.params?.taskIdentifier}"?`,
            action,
          };
        }

        const query = action.params?.taskIdentifier || action.params?.taskTitle || '';
        const targetTask = findTaskByQuery(query, allTasks.filter(t => !t.deleted));
        if (!targetTask) {
          return {
            id: action.id,
            type: 'delete_task',
            status: 'error',
            message: `Task "${query}" not found to delete.`,
            action,
          };
        }

        targetTask.deleted = true;
        targetTask.updatedAt = Date.now();
        targetTask.synced = 0;
        await db.tasks.put(targetTask);
        syncEngine.notifyLocalMutation();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('samsspace:task-deleted', { detail: targetTask.id }));
          window.dispatchEvent(new CustomEvent('nightplanner:task-deleted', { detail: targetTask.id }));
        }

        return {
          id: action.id,
          type: 'delete_task',
          status: 'success',
          message: `Deleted task "${targetTask.title}"`,
          action,
        };
      }

      if (action.type === 'delete_all_tasks') {
        return {
          id: action.id,
          type: 'delete_all_tasks',
          status: 'pending',
          message: `Are you sure you want to delete ALL tasks scheduled for ${action.params?.date || currentDate}? This cannot be undone.`,
          action,
        };
      }

      if (action.type === 'create_section') {
        const params = action.params || {};
        const newSec: Section = {
          id: `sec-${crypto.randomUUID().slice(0, 8)}`,
          name: params.name || 'New Category',
          color: params.color || 'var(--accent)',
          icon: params.icon || '🎨',
          order: sections.length,
          dailyTargetMinutes: params.dailyTargetMinutes || null,
          targetType: 'at least',
          updatedAt: Date.now(),
          deleted: false,
          isSample: false,
          synced: 0,
        };
        await db.sections.put(newSec);
        syncEngine.notifyLocalMutation();
        return {
          id: action.id,
          type: 'create_section',
          status: 'success',
          message: `Created new category "${newSec.name}"`,
          action,
        };
      }

      if (action.type === 'start_timer' || action.type === 'pause_timer' || action.type === 'stop_timer') {
        if (typeof window !== 'undefined') {
          const timerDetail = {
            action: action.type === 'start_timer' ? 'start' : action.type === 'pause_timer' ? 'pause' : 'stop',
            taskId: action.params?.taskId,
            taskTitle: action.params?.taskTitle,
            minutes: action.params?.minutes || 25,
          };
          window.dispatchEvent(new CustomEvent('samsspace:timer-action', { detail: timerDetail }));
          window.dispatchEvent(new CustomEvent('nightplanner:timer-action', { detail: timerDetail }));
        }
        return {
          id: action.id,
          type: action.type,
          status: 'success',
          message: action.type === 'start_timer'
            ? `Started timer for ${action.params?.minutes || 25} minutes.`
            : action.type === 'pause_timer'
            ? 'Paused active timer.'
            : 'Stopped and saved timer session.',
          action,
        };
      }

      if (action.type === 'navigate') {
        const tab = action.params?.tab || 'todo';
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('samsspace:navigate', { detail: { tab } }));
          window.dispatchEvent(new CustomEvent('nightplanner:navigate', { detail: { tab } }));
        }
        return {
          id: action.id,
          type: 'navigate',
          status: 'success',
          message: `Navigated to ${tab}.`,
          action,
        };
      }

      if (action.type === 'manage_plan') {
        const params = action.params || {};
        if (params.planType === 'day') {
          const date = resolveDateString(params.date, currentDate);
          const day = await mergeDayUpdate(date, existing => ({
            freeHours: params.updates?.freeHours ? Number(params.updates.freeHours) : existing.freeHours,
          }));
          syncEngine.notifyLocalMutation();
          return {
            id: action.id,
            type: 'manage_plan',
            status: 'success',
            message: `Updated focus budget to ${day.freeHours} hours for ${date}`,
            action,
          };
        }
      }

      return {
        id: action.id,
        type: action.type,
        status: 'error',
        message: `Unsupported action type: ${action.type}`,
        action,
      };
    } catch (err: any) {
      return {
        id: action.id,
        type: action.type,
        status: 'error',
        message: `Action execution failed: ${err.message}`,
        action,
      };
    }
  };

  const handleConfirmDelete = async (actionReceipt: ActionReceipt) => {
    try {
      if (actionReceipt.action.type === 'delete_all_tasks') {
        const targetDate = actionReceipt.action.params?.date || currentDate;
        const tasksToDelete = await db.tasks.filter(t => t.date === targetDate && !t.deleted).toArray();
        const now = Date.now();
        for (const t of tasksToDelete) {
          t.deleted = true;
          t.updatedAt = now;
          t.synced = 0;
          await db.tasks.put(t);
        }
        syncEngine.notifyLocalMutation();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('samsspace:tasks-bulk-deleted', { detail: { date: targetDate } }));
          window.dispatchEvent(new CustomEvent('nightplanner:tasks-bulk-deleted', { detail: { date: targetDate } }));
        }
        updateActionReceipt(actionReceipt.id, 'success', `Deleted all ${tasksToDelete.length} tasks scheduled for ${targetDate}.`);
        return;
      }

      const allTasks = await db.tasks.toArray();
      const query = actionReceipt.action.params?.taskIdentifier || actionReceipt.action.params?.taskTitle || '';
      const targetTask = findTaskByQuery(query, allTasks.filter(t => !t.deleted));

      if (!targetTask) {
        updateActionReceipt(actionReceipt.id, 'error', `Could not find task "${query}" to delete.`);
        return;
      }

      targetTask.deleted = true;
      targetTask.updatedAt = Date.now();
      targetTask.synced = 0;
      await db.tasks.put(targetTask);
      syncEngine.notifyLocalMutation();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('samsspace:task-deleted', { detail: targetTask.id }));
        window.dispatchEvent(new CustomEvent('nightplanner:task-deleted', { detail: targetTask.id }));
      }

      updateActionReceipt(actionReceipt.id, 'success', `Deleted task "${targetTask.title}".`);
    } catch (err: any) {
      updateActionReceipt(actionReceipt.id, 'error', `Failed to delete: ${err.message}`);
    }
  };

  const handleCancelDelete = (actionReceipt: ActionReceipt) => {
    const title = actionReceipt.action.params?.taskTitle || actionReceipt.action.params?.taskIdentifier || 'action';
    updateActionReceipt(actionReceipt.id, 'cancelled', `Cancelled deletion of "${title}".`);
  };

  const updateActionReceipt = (actionId: string, status: ActionReceipt['status'], message: string) => {
    setMessages(prev => prev.map(msg => {
      if (!msg.actions) return msg;
      const updatedActions = msg.actions.map(a => a.id === actionId ? { ...a, status, message } : a);
      return { ...msg, actions: updatedActions };
    }));
  };

  const handleSendMessage = async (textToSend?: string, isFromVoiceCall = false) => {
    const content = (textToSend || input).trim();
    if ((!content && attachedFiles.length === 0) || loading) return;

    if (chatAudioRef.current) {
      chatAudioRef.current.pause();
      chatAudioRef.current.src = '';
      chatAudioRef.current = null;
    }
    if (chatAudioUrlRef.current) {
      URL.revokeObjectURL(chatAudioUrlRef.current);
      chatAudioUrlRef.current = null;
    }
    chatAudioAbortRef.current?.abort();
    setIsSpeakingMessageId(null);

    let convId = activeConversationId;
    if (!convId) {
      const generatedTitle = (content || attachedFiles[0]?.name || 'Chat').slice(0, 32);
      const newConv = await createAIConversation(generatedTitle, 'owner');
      convId = newConv.id;
      setActiveConversationId(convId);
      setConversations(prev => [newConv, ...prev]);

      apiFetch('/api/ai/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistant: 'sams_ai',
          action: 'save_conversation',
          conversation: newConv,
        }),
      }).catch(() => null);
    }

    let fullPromptText = content;
    if (attachedFiles.length > 0) {
      const fileHeaders = attachedFiles
        .map(f => `\n--- ATTACHED FILE: ${f.name} (${f.type}, ${Math.round(f.size / 1024)}KB) ---\n${f.textContent || '[Binary Attachment]'}\n--- END OF FILE ---\n`)
        .join('\n');
      fullPromptText = `${fullPromptText}\n\n${fileHeaders}`.trim();
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: content || `[Sent ${attachedFiles.length} attachment(s)]`,
      timestamp: Date.now(),
      attachments: attachedFiles.length > 0 ? [...attachedFiles] : undefined,
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    if (!textToSend) setInput('');
    setAttachedFiles([]);
    setLoading(true);
    setLifecycleState('submitting');
    setActivityLabel('Analyzing workspace data...');

    const userMsgItem: AIMessageItem = {
      id: userMsg.id,
      conversationId: convId,
      role: userMsg.role,
      content: userMsg.content,
      timestamp: userMsg.timestamp,
    };
    await saveAIMessage(userMsgItem);
    apiFetch('/api/ai/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistant: 'sams_ai',
        action: 'save_message',
        message: userMsgItem,
      }),
    }).catch(() => null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const fullContext = await gatherFullContext();
      setLifecycleState('connecting');
      setActivityLabel('Consulting Sam’s AI...');

      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream, application/json' },
        body: JSON.stringify({
          messages: updatedMessages.map((m, idx) => ({
            role: m.role,
            content: idx === updatedMessages.length - 1 ? fullPromptText : m.content,
          })),
          context: fullContext,
          stream: true,
        }),
        signal: controller.signal,
      });

      if (res.headers.get('content-type')?.includes('text/event-stream')) {
        if (!res.ok || !res.body) {
          throw new Error(`AI stream error (${res.status}).`);
        }
        setLifecycleState('thinking');
        setActivityLabel('Thinking...');
        const streamedMsgId = crypto.randomUUID();
        let streamedContent = '';
        let streamedProvider = activeProviderName;
        let finalActions: any[] = [];
        let verifiedFeedback: string | null = null;
        let errorFeedback: string | null = null;

        setMessages(prev => [...prev, {
          id: streamedMsgId,
          role: 'assistant',
          content: '',
          timestamp: Date.now(),
          provider: streamedProvider,
        }]);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let ended = false;

        const processLine = (line: string) => {
          if (!line.startsWith('data:')) return;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') {
            ended = true;
            return;
          }
          try {
            const event = JSON.parse(payload);
            if (event.provider) {
              streamedProvider = event.provider;
              setActiveProviderName(event.provider);
            }
            if (event.type === 'done') {
              if (Array.isArray(event.actions)) finalActions = event.actions;
              if (event.verifiedFeedback) verifiedFeedback = event.verifiedFeedback;
              if (event.errorFeedback) errorFeedback = event.errorFeedback;
            }
            const delta = event.choices?.[0]?.delta?.content;
            if (typeof delta === 'string' && delta) {
              setLifecycleState('streaming');
              streamedContent += delta;
              setMessages(prev => prev.map(m => m.id === streamedMsgId
                ? { ...m, content: streamedContent, provider: streamedProvider }
                : m
              ));
            }
          } catch {}
        };

        while (!ended) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          for (const line of lines) processLine(line);
        }
        buffer += decoder.decode();
        if (buffer.trim()) processLine(buffer);

        if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');

        const actionReceipts: ActionReceipt[] = [];
        if (finalActions.length > 0) {
          setLifecycleState('using_tool');
          setActivityLabel('Executing actions in workspace...');
          for (const act of finalActions) {
            const receipt = await executeLocalAction(act);
            actionReceipts.push(receipt);
          }
        }

        const finalAssistantText = errorFeedback || verifiedFeedback || streamedContent || 'Task completed.';
        const assistantMsg: Message = {
          id: streamedMsgId,
          role: 'assistant',
          content: finalAssistantText,
          timestamp: Date.now(),
          provider: streamedProvider,
          actions: actionReceipts.length > 0 ? actionReceipts : undefined,
        };

        setMessages(prev => prev.map(m => m.id === streamedMsgId ? assistantMsg : m));
        setLifecycleState('completed');

        const assistantMsgItem: AIMessageItem = {
          id: assistantMsg.id,
          conversationId: convId,
          role: assistantMsg.role,
          content: assistantMsg.content,
          timestamp: assistantMsg.timestamp,
          provider: assistantMsg.provider,
          actions: assistantMsg.actions,
        };
        await saveAIMessage(assistantMsgItem);
        apiFetch('/api/ai/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assistant: 'sams_ai',
            action: 'save_message',
            message: assistantMsgItem,
          }),
        }).catch(() => null);

        if (isFromVoiceCall && isLiveCallActiveRef.current && assistantMsg.content.trim()) {
          void handleSpeakMessage(assistantMsg);
        }
      } else {
        const data = await res.json().catch(() => null);

        if (!res.ok) {
          let errDesc = data?.error;
          if (!errDesc) {
            if (res.status === 401) {
              errDesc = 'Please log in with your app password to use Sam’s AI.';
            } else if (res.status === 429) {
              errDesc = 'AI providers are currently rate-limited. Please wait a moment and try again.';
            } else if (res.status === 502) {
              errDesc = 'AI provider service is temporarily unreachable.';
            } else {
              errDesc = `Chat service error (${res.status}).`;
            }
          }
          throw new Error(errDesc);
        }

        if (data?.provider) setActiveProviderName(data.provider);

        const rawActions = data?.actions || [];
        const actionReceipts: ActionReceipt[] = [];

        for (const act of rawActions) {
          const receipt = await executeLocalAction(act);
          actionReceipts.push(receipt);
        }

        const assistantMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: data?.message?.content || 'No response received from Sam’s AI.',
          timestamp: Date.now(),
          provider: data?.provider || 'Sam’s AI',
          actions: actionReceipts.length > 0 ? actionReceipts : undefined,
        };

        setMessages(prev => [...prev, assistantMsg]);
        setLifecycleState('completed');

        const assistantMsgItem: AIMessageItem = {
          id: assistantMsg.id,
          conversationId: convId,
          role: assistantMsg.role,
          content: assistantMsg.content,
          timestamp: assistantMsg.timestamp,
          provider: assistantMsg.provider,
          actions: assistantMsg.actions,
        };
        await saveAIMessage(assistantMsgItem);
        apiFetch('/api/ai/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assistant: 'sams_ai',
            action: 'save_message',
            message: assistantMsgItem,
          }),
        }).catch(() => null);

        if (isFromVoiceCall && isLiveCallActiveRef.current && assistantMsg.content.trim()) {
          void handleSpeakMessage(assistantMsg);
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setLifecycleState('cancelled');
        const stopMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: '⏹️ Generation stopped by user.',
          timestamp: Date.now(),
        };
        setMessages(prev => [...prev, stopMsg]);
        const stopMsgItem: AIMessageItem = {
          id: stopMsg.id,
          conversationId: convId,
          role: stopMsg.role,
          content: stopMsg.content,
          timestamp: stopMsg.timestamp,
        };
        await saveAIMessage(stopMsgItem);
        apiFetch('/api/ai/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assistant: 'sams_ai',
            action: 'save_message',
            message: stopMsgItem,
          }),
        }).catch(() => null);
      } else {
        setLifecycleState('failed');
        const errorMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `⚠️ ${err.message || 'Could not connect to Sam’s AI. Please verify network or API keys.'}`,
          timestamp: Date.now(),
        };
        setMessages(prev => [...prev, errorMsg]);
        if (isLiveCallActiveRef.current) {
          setCallStatus('listening');
          callStatusRef.current = 'listening';
          setCallSubtitle('Could not get response. Listening for your voice...');
          startCallRecognition();
        }
      }
    } finally {
      setLoading(false);
      setActivityLabel('');
      abortControllerRef.current = null;
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  };

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  };

  const handleToggleDictation = () => {
    if (isDictating) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
      setIsDictating(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Speech Recognition is not supported by your current browser. Try Google Chrome or Safari.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsDictating(true);
      };

      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        setInput(prev => (prev ? `${prev} ${transcript}` : transcript));
      };

      recognition.onerror = (e: any) => {
        console.warn('Speech recognition notice:', e.error);
        setIsDictating(false);
        if (e.error === 'not-allowed') {
          alert('Microphone access was denied. Please allow microphone permissions in browser settings.');
        }
      };

      recognition.onend = () => {
        setIsDictating(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      console.warn('Could not initialize speech recognition:', err);
      setIsDictating(false);
    }
  };

  const stopLiveVoiceCall = useCallback(() => {
    isLiveCallActiveRef.current = false;
    setIsLiveCallActive(false);
    setCallStatus('idle');
    callStatusRef.current = 'idle';
    setCallSubtitle('Listening... Speak naturally.');
    callTranscriptRef.current = '';
    if (callSilenceTimerRef.current) {
      clearTimeout(callSilenceTimerRef.current);
      callSilenceTimerRef.current = null;
    }
    if (callRecognitionRef.current) {
      try { callRecognitionRef.current.abort(); } catch {}
      callRecognitionRef.current = null;
    }
    if (chatAudioRef.current) {
      chatAudioRef.current.pause();
      chatAudioRef.current.src = '';
      chatAudioRef.current = null;
    }
    if (chatAudioUrlRef.current) {
      URL.revokeObjectURL(chatAudioUrlRef.current);
      chatAudioUrlRef.current = null;
    }
    chatAudioAbortRef.current?.abort();
    setIsSpeakingMessageId(null);
    setIsPausedMessageId(null);
  }, []);

  const startCallRecognition = useCallback(() => {
    if (!isLiveCallActiveRef.current || isCallMutedRef.current) return;

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setCallSubtitle('Speech recognition is not supported in this browser. Try Chrome or Safari.');
      return;
    }

    try {
      if (callRecognitionRef.current) {
        try { callRecognitionRef.current.abort(); } catch {}
        callRecognitionRef.current = null;
      }

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        if (!isLiveCallActiveRef.current) {
          try { recognition.abort(); } catch {}
          return;
        }
        setCallStatus('listening');
        callStatusRef.current = 'listening';
      };

      recognition.onresult = (event: any) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            final += item[0].transcript;
          } else {
            interim += item[0].transcript;
          }
        }
        const currentText = (final || interim).trim();
        if (currentText) {
          callTranscriptRef.current = currentText;
          setCallSubtitle(currentText);

          if (callSilenceTimerRef.current) clearTimeout(callSilenceTimerRef.current);
          callSilenceTimerRef.current = setTimeout(() => {
            if (!isLiveCallActiveRef.current) return;
            const phrase = callTranscriptRef.current.trim();
            if (phrase) {
              try { recognition.stop(); } catch {}
              setCallStatus('thinking');
              callStatusRef.current = 'thinking';
              setCallSubtitle('Thinking...');
              callTranscriptRef.current = '';
              void handleSendMessage(phrase, true);
            }
          }, 1500);
        }
      };

      recognition.onerror = (e: any) => {
        console.warn('[Live Call] Speech recognition notice:', e.error);
        if (e.error === 'not-allowed') {
          alert('Microphone access was denied. Please allow microphone permissions in browser settings.');
          stopLiveVoiceCall();
        }
      };

      recognition.onend = () => {
        if (isLiveCallActiveRef.current && callStatusRef.current === 'listening' && !isCallMutedRef.current) {
          try { recognition.start(); } catch {}
        }
      };

      callRecognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      console.warn('[Live Call] Could not start speech recognition:', err);
    }
  }, [stopLiveVoiceCall, handleSendMessage]);

  const toggleLiveVoiceCall = useCallback(() => {
    if (isLiveCallActive) {
      stopLiveVoiceCall();
    } else {
      isLiveCallActiveRef.current = true;
      setIsLiveCallActive(true);
      setIsCallMuted(false);
      isCallMutedRef.current = false;
      setCallStatus('listening');
      callStatusRef.current = 'listening';
      setCallSubtitle('Listening... Speak naturally.');
      callTranscriptRef.current = '';
      setTimeout(() => {
        startCallRecognition();
      }, 150);
    }
  }, [isLiveCallActive, stopLiveVoiceCall, startCallRecognition]);

  const interruptCall = useCallback(() => {
    if (chatAudioRef.current) {
      chatAudioRef.current.pause();
      chatAudioRef.current.src = '';
      chatAudioRef.current = null;
    }
    if (chatAudioUrlRef.current) {
      URL.revokeObjectURL(chatAudioUrlRef.current);
      chatAudioUrlRef.current = null;
    }
    chatAudioAbortRef.current?.abort();
    abortControllerRef.current?.abort();
    setIsSpeakingMessageId(null);
    setIsPausedMessageId(null);
    setCallStatus('listening');
    callStatusRef.current = 'listening';
    setCallSubtitle('Interrupted. Listening again...');
    callTranscriptRef.current = '';
    startCallRecognition();
  }, [startCallRecognition]);

  const handleSpeakMessage = async (msg: Message | { id: string; content: string }, forceBrowser = false) => {
    if (isSpeakingMessageId === msg.id) {
      if (isPausedMessageId === msg.id && chatAudioRef.current) {
        chatAudioRef.current.play().catch(() => null);
        setIsPausedMessageId(null);
        return;
      } else if (chatAudioRef.current && !chatAudioRef.current.paused) {
        chatAudioRef.current.pause();
        setIsPausedMessageId(msg.id);
        return;
      }
    }

    if (chatAudioRef.current) {
      chatAudioRef.current.pause();
      chatAudioRef.current.src = '';
      chatAudioRef.current = null;
    }
    if (chatAudioUrlRef.current) {
      URL.revokeObjectURL(chatAudioUrlRef.current);
      chatAudioUrlRef.current = null;
    }
    chatAudioAbortRef.current?.abort();
    chatAudioAbortRef.current = null;
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
    setIsSpeakingMessageId(null);
    setIsPausedMessageId(null);
    setSpeechError(null);
    setSpeechFallbackNotice(null);

    if (forceBrowser) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const clean = cleanMarkdownForSpeech(msg.content);
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = voiceSpeed;
        utterance.onend = () => {
          setIsSpeakingMessageId(null);
          setIsPausedMessageId(null);
          if (isLiveCallActiveRef.current) {
            setCallStatus('listening');
            callStatusRef.current = 'listening';
            setCallSubtitle('Listening... Speak naturally.');
            callTranscriptRef.current = '';
            startCallRecognition();
          }
        };
        utterance.onerror = () => {
          setIsSpeakingMessageId(null);
          setIsPausedMessageId(null);
          if (isLiveCallActiveRef.current) {
            setCallStatus('listening');
            callStatusRef.current = 'listening';
            setCallSubtitle('Listening... Speak naturally.');
            callTranscriptRef.current = '';
            startCallRecognition();
          }
        };
        setIsSpeakingMessageId(msg.id);
        window.speechSynthesis.speak(utterance);
      }
      return;
    }

    const cleanText = cleanMarkdownForSpeech(msg.content);
    if (!cleanText) return;

    if (isLiveCallActiveRef.current) {
      setCallStatus('speaking');
      callStatusRef.current = 'speaking';
      setCallSubtitle('Preparing spoken response...');
    }

    setSpeechLoadingId(msg.id);
    const controller = new AbortController();
    chatAudioAbortRef.current = controller;

    try {
      const response = await apiFetch('/api/voice/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          text: cleanText,
          voiceId: selectedVoiceId,
          provider: selectedVoiceProvider,
          speed: voiceSpeed,
        }),
      });

      if (!response.ok) {
        let errorMsg = 'Neural voice synthesis failed.';
        try {
          const errJson = await response.json();
          errorMsg = errJson.error || errorMsg;
        } catch {
          errorMsg = `Server error ${response.status}: ${response.statusText}`;
        }
        throw new Error(errorMsg);
      }

      const blob = await response.blob();
      if (controller.signal.aborted) return;

      const fallbackTriggered = response.headers.get('X-Voice-Fallback') === 'true';
      const providerName = response.headers.get('X-Voice-Provider') || 'Neural Voice';
      if (fallbackTriggered) {
        setSpeechFallbackNotice({ messageId: msg.id, providerName });
      }

      const url = URL.createObjectURL(blob);
      chatAudioUrlRef.current = url;
      const audio = new Audio(url);
      chatAudioRef.current = audio;
      audio.playbackRate = voiceSpeed;

      audio.onplay = () => {
        setSpeechLoadingId(null);
        setIsSpeakingMessageId(msg.id);
        setIsPausedMessageId(null);
        if (isLiveCallActiveRef.current) {
          setCallStatus('speaking');
          callStatusRef.current = 'speaking';
          setCallSubtitle('Sam’s AI is speaking...');
        }
      };

      audio.onpause = () => {
        if (chatAudioRef.current?.paused && !chatAudioRef.current.ended) {
          setIsPausedMessageId(msg.id);
        }
      };

      audio.onended = () => {
        setIsSpeakingMessageId(null);
        setIsPausedMessageId(null);
        if (chatAudioUrlRef.current) {
          URL.revokeObjectURL(chatAudioUrlRef.current);
          chatAudioUrlRef.current = null;
        }
        chatAudioRef.current = null;
        if (isLiveCallActiveRef.current) {
          setCallStatus('listening');
          callStatusRef.current = 'listening';
          setCallSubtitle('Listening... Speak naturally.');
          callTranscriptRef.current = '';
          startCallRecognition();
        }
      };

      audio.onerror = () => {
        setIsSpeakingMessageId(null);
        setIsPausedMessageId(null);
        setSpeechLoadingId(null);
        setSpeechError({
          messageId: msg.id,
          error: 'Audio playback failed in browser element.',
          canFallbackToBrowser: typeof window !== 'undefined' && 'speechSynthesis' in window,
        });
        if (isLiveCallActiveRef.current) {
          setCallStatus('listening');
          callStatusRef.current = 'listening';
          setCallSubtitle('Voice playback error. Listening again...');
          callTranscriptRef.current = '';
          startCallRecognition();
        }
      };

      await audio.play();
    } catch (err: any) {
      if (controller.signal.aborted) return;
      console.warn('[AIChatPanel] Neural voice synthesis error:', err);
      setSpeechLoadingId(null);
      setIsSpeakingMessageId(null);
      setIsPausedMessageId(null);
      setSpeechError({
        messageId: msg.id,
        error: err?.message || 'Neural voice unavailable.',
        canFallbackToBrowser: typeof window !== 'undefined' && 'speechSynthesis' in window,
      });
      if (isLiveCallActiveRef.current) {
        setCallStatus('listening');
        callStatusRef.current = 'listening';
        setCallSubtitle('Voice error. Listening for your voice...');
        callTranscriptRef.current = '';
        startCallRecognition();
      }
    }
  };

  const testVoiceAudio = () => {
    setIsTestingVoice(true);
    void handleSpeakMessage({
      id: 'sams-ai-voice-test',
      content: 'Hello! This is a preview of your NightPlanner neural voice assistant powered by ElevenLabs.',
    }).finally(() => setIsTestingVoice(false));
  };

  const processAttachedFiles = (files: File[]) => {
    if (files.length === 0) return;

    files.forEach(file => {
      const reader = new FileReader();
      if (file.type.startsWith('image/')) {
        reader.onload = () => {
          setAttachedFiles(prev => [
            ...prev,
            {
              name: file.name,
              type: file.type,
              size: file.size,
              dataUrl: reader.result as string,
            },
          ]);
        };
        reader.readAsDataURL(file);
      } else {
        reader.onload = () => {
          setAttachedFiles(prev => [
            ...prev,
            {
              name: file.name,
              type: file.type,
              size: file.size,
              textContent: reader.result as string,
            },
          ]);
        };
        reader.readAsText(file);
      }
    });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    processAttachedFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachedFiles(prev => prev.filter((_, i) => i !== index));
  };

  if (!isOpen) return null;

  const filteredConversations = conversations.filter(c =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const effectiveMobileDrawerOpen = isPhone && isMobileDrawerOpen;
  const showFullSidebarContent = isPhone || isDesktopSidebarExpanded;

  const renderConversationSidebarBody = () => (
    <>
      <div className="chat-sidebar__actions">
        <button
          type="button"
          onClick={handleStartNewChat}
          className="chat-sidebar__new-btn"
          title="New Chat (Ctrl/Cmd+K)"
          aria-label="New Chat"
        >
          <Plus size={16} aria-hidden="true" />
          <span className="chat-sidebar__new-label">New Chat</span>
          <kbd aria-hidden="true">⌘K</kbd>
        </button>

        {!showFullSidebarContent && (
          <button
            type="button"
            onClick={() => {
              setIsDesktopSidebarToggledOpen(true);
              window.setTimeout(() => sidebarSearchInputRef.current?.focus(), 40);
            }}
            className="chat-sidebar__icon-btn"
            title="Search chats"
            aria-label="Search chats"
          >
            <Search size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {showFullSidebarContent && (
        <div style={{ padding: '0 var(--space-1) var(--space-2)' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={14} style={{ position: 'absolute', left: 12, color: 'var(--text-muted)', pointerEvents: 'none' }} aria-hidden="true" />
            <input
              ref={sidebarSearchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              placeholder="Search chats..."
              aria-label="Search chats"
              className="v-input"
              style={{
                paddingLeft: 34,
                fontSize: 'var(--text-sm)',
              }}
            />
          </div>
        </div>
      )}

      <div className="chat-sidebar__list">
        {showFullSidebarContent && (
          <span className="workspace-nav__label" style={{ marginBottom: 'var(--space-1)' }}>
            Previous Chats ({filteredConversations.length})
          </span>
        )}

        {filteredConversations.length === 0 ? (
          showFullSidebarContent ? (
            <div style={{ padding: 'var(--space-4) var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-muted)', textAlign: 'center' }}>
              No conversations yet. Start a new chat!
            </div>
          ) : null
        ) : (
          filteredConversations.map(conv => {
            const isActive = conv.id === activeConversationId;
            const isEditing = conv.id === editingConvId;

            if (!showFullSidebarContent) {
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => selectConversation(conv.id)}
                  className="workspace-nav__item"
                  aria-current={isActive ? 'page' : undefined}
                  title={conv.title}
                  aria-label={conv.title}
                >
                  <span className="workspace-nav__item-icon" aria-hidden="true">
                    <MessageSquare size={16} />
                  </span>
                </button>
              );
            }

            return (
              <div
                key={conv.id}
                onClick={() => !isEditing && selectConversation(conv.id)}
                className={`chat-sidebar__conv-item${isActive ? ' is-active' : ''}`}
                style={{ minHeight: 'var(--tap-min)' }}
              >
                {isEditing ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', width: '100%' }}>
                    <input
                      type="text"
                      value={editingTitle}
                      onChange={e => setEditingTitle(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleSaveRename(conv.id);
                        if (e.key === 'Escape') setEditingConvId(null);
                      }}
                      autoFocus
                      className="v-input"
                      style={{ flex: 1, fontSize: 'var(--text-xs)', minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-2)' }}
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveRename(conv.id)}
                      style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 'var(--space-1)' }}
                      aria-label="Save title"
                    >
                      <Check size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingConvId(null)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 'var(--space-1)' }}
                      aria-label="Cancel rename"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {conv.title}
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', opacity: isActive ? 1 : 0.8 }}>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setEditingConvId(conv.id);
                          setEditingTitle(conv.title);
                        }}
                        title="Rename chat"
                        aria-label={`Rename ${conv.title}`}
                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 'var(--space-1)' }}
                      >
                        <Edit2 size={13} aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setConfirmDeleteConvId(conv.id);
                        }}
                        title="Delete chat"
                        aria-label={`Delete ${conv.title}`}
                        style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: 'var(--space-1)' }}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {showFullSidebarContent && confirmDeleteConvId && (
        <div
          style={{
            padding: 'var(--space-3)',
            background: 'var(--danger-muted)',
            border: '1px solid var(--danger-border)',
            fontSize: 'var(--text-xs)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ color: 'var(--danger)', fontWeight: 600, marginBottom: 'var(--space-2)' }}>
            Delete this conversation permanently?
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button
              type="button"
              onClick={() => handleDeleteConversation(confirmDeleteConvId)}
              className="v-pill-btn v-pill-btn-danger"
              style={{ flex: 1 }}
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteConvId(null)}
              className="v-pill-btn"
              style={{ flex: 1 }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );

  const panelCard = (
    <div
      ref={chatPanelRootRef}
      className={`v-card ${isPhone ? 'chat-panel-mobile' : 'chat-panel-docked'}${isMaximized ? ' is-maximized' : ''}`}
      style={isPhone ? { height: '100dvh' } : undefined}
      onClick={e => e.stopPropagation()}
      role={isPhone ? undefined : 'region'}
      aria-label={isPhone ? undefined : 'Sam’s AI Assistant'}
    >
      {effectiveMobileDrawerOpen && (
        <div
          className="mobile-nav-backdrop chat-mobile-backdrop"
          onClick={() => setIsMobileDrawerOpen(false)}
          role="presentation"
        >
          <aside
            id="chat-history-drawer"
            className="mobile-nav-drawer chat-mobile-drawer"
            aria-label="Chat history navigation"
            onClick={e => e.stopPropagation()}
          >
            <div className="mobile-nav-drawer__header">
              <span className="mobile-nav-drawer__title">Chats</span>
              <button
                type="button"
                className="v-circle-btn"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Close chat menu"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {renderConversationSidebarBody()}
          </aside>
        </div>
      )}

      {!isPhone && (
        <div
          className={`workspace-sidebar-slot chat-sidebar-slot${isDesktopSidebarExpanded ? ' is-expanded' : ''}${isSidebarPinned ? ' is-pinned' : ''}`}
        >
          <aside
            ref={chatSidebarRef}
            className={`workspace-sidebar chat-sidebar${isDesktopSidebarExpanded ? ' is-expanded' : ''}${isSidebarPinned ? ' is-pinned' : ''}`}
            aria-label="Chat history navigation"
            onPointerEnter={handleSidebarPointerEnter}
            onPointerLeave={handleSidebarPointerLeave}
          >
            <div className="workspace-sidebar__header">
              <button
                type="button"
                className="workspace-sidebar__hamburger"
                onPointerDown={handleSidebarHamburgerPointerDown}
                onClick={handleSidebarHamburgerClick}
                aria-expanded={isDesktopSidebarExpanded}
                aria-label={isDesktopSidebarExpanded ? 'Chat menu expanded' : 'Expand chat menu'}
                title={isSidebarPinned ? 'Menu pinned open' : 'Menu (hover to expand, click on touch)'}
              >
                <Menu size={18} aria-hidden="true" />
                <span className="workspace-sidebar__hamburger-label">Menu</span>
              </button>

              {isDesktopSidebarExpanded && (
                <button
                  type="button"
                  className={`workspace-sidebar__pin${isSidebarPinned ? ' is-pinned' : ''}`}
                  onClick={handleSidebarPinButtonClick}
                  aria-pressed={isSidebarPinned}
                  aria-label={isSidebarPinned ? 'Unpin chat menu' : 'Pin chat menu open'}
                  title={isSidebarPinned ? 'Unpin menu (restore hover-to-expand)' : 'Pin menu permanently'}
                >
                  {isSidebarPinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
                  <span>{isSidebarPinned ? 'Unpin' : 'Pin'}</span>
                </button>
              )}
            </div>

            {showFullSidebarContent && (
              <div className="chat-sidebar__body">
                {renderConversationSidebarBody()}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ── Main Chat Stream Area ── */}
      <div className="chat-stream-area" style={{ flex: '1 1 0%', display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>
        {/* 1. Header */}
        <div className="chat-panel-header" style={{ paddingTop: isPhone ? 'calc(var(--space-3) + var(--safe-top))' : undefined }}>
          <div className="chat-panel-header__identity">
            {isPhone && (
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(prev => !prev)}
                className="v-circle-btn"
                style={{
                  background: effectiveMobileDrawerOpen ? 'var(--accent-muted)' : 'var(--surface)',
                  borderColor: effectiveMobileDrawerOpen ? 'var(--accent)' : 'var(--border)',
                }}
                title={effectiveMobileDrawerOpen ? 'Close chat menu' : 'Open chat menu'}
                aria-label={effectiveMobileDrawerOpen ? 'Close chat menu' : 'Open chat menu'}
                aria-expanded={effectiveMobileDrawerOpen}
                aria-controls="chat-history-drawer"
              >
                {effectiveMobileDrawerOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              </button>
            )}

            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--radius-pill)',
                overflow: 'hidden',
                border: '1.5px solid var(--accent-border)',
                background: 'var(--accent-muted)',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <img
                src={profileAvatar}
                alt="Sam’s AI Profile"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={() => setProfileAvatar('/icons/icon-192.png')}
              />
            </div>

            <div className="chat-panel-header__brand">
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span className="font-bloody chat-panel-header__title" style={{ fontSize: 'var(--text-base)', fontWeight: 700, letterSpacing: '0.02em' }}>
                  Sam’s AI
                </span>
                <span className="v-status-badge" style={{ background: 'var(--accent-muted)', borderColor: 'var(--accent-border)', color: 'var(--accent)', fontWeight: 700 }}>
                  AI
                </span>
              </div>
              <div className="chat-panel-header__subtitle">
                Sam&apos;Space · {activeProviderName}
              </div>
            </div>
          </div>

          <details className="chat-panel-header__actions" ref={headerActionsRef}>
            <summary className="v-circle-btn chat-panel-header__trigger" aria-label="AI panel actions" title="AI panel actions">
              <MoreHorizontal size={18} aria-hidden="true" />
            </summary>
            <div className="chat-panel-header__action-list" role="group" aria-label="AI panel actions">
              <button
                type="button"
                className={`chat-panel-header__action${isLiveCallActive ? ' is-active' : ''}`}
                onClick={() => {
                  if (headerActionsRef.current) headerActionsRef.current.open = false;
                  toggleLiveVoiceCall();
                }}
                aria-pressed={isLiveCallActive}
              >
                <Headphones size={16} aria-hidden="true" />
                <span>{isLiveCallActive ? 'End live voice call' : 'Start live voice call'}</span>
              </button>
              <button
                type="button"
                className={`chat-panel-header__action${isVoiceSettingsOpen ? ' is-active' : ''}`}
                onClick={() => {
                  if (headerActionsRef.current) headerActionsRef.current.open = false;
                  setIsVoiceSettingsOpen(prev => !prev);
                }}
                aria-expanded={isVoiceSettingsOpen}
                aria-controls="voice-settings-drawer"
              >
                <Volume2 size={16} aria-hidden="true" />
                <span>{isVoiceSettingsOpen ? 'Close voice settings' : 'Voice & speech settings'}</span>
              </button>
              <button
                type="button"
                className="chat-panel-header__action"
                onClick={() => {
                  if (headerActionsRef.current) headerActionsRef.current.open = false;
                  handleToggleMaximize();
                }}
              >
                {isMaximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                <span>{isMaximized ? 'Restore window' : 'Maximize window'}</span>
              </button>
              <button
                type="button"
                className="chat-panel-header__action chat-panel-header__action--close"
                onClick={() => {
                  if (headerActionsRef.current) headerActionsRef.current.open = false;
                  stopLiveVoiceCall();
                  onClose();
                }}
              >
                <X size={16} aria-hidden="true" />
                <span>Close Sam’s AI</span>
              </button>
            </div>
          </details>
        </div>

        {/* Voice Settings Drawer */}
        {isVoiceSettingsOpen && (
          <div
            id="voice-settings-drawer"
            style={{
              padding: 'var(--space-3) var(--space-4)',
              background: 'var(--surface-2)',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-3)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                <Sliders size={14} color="var(--accent)" aria-hidden="true" />
                <span>Neural Voice Assistant Settings</span>
              </div>
              <button type="button" onClick={() => setIsVoiceSettingsOpen(false)} className="v-circle-btn" aria-label="Close voice settings" title="Close voice settings">
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-3)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 500 }}>TTS Provider:</label>
                <select
                  value={selectedVoiceProvider}
                  onChange={e => {
                    const newProv = e.target.value;
                    const defaultVoice =
                      newProv === 'elevenlabs'
                        ? (voiceConfigData?.activeVoiceId || 'pNInz6obpgDQGcFmaJgB')
                        : newProv === 'piper'
                        ? 'en_US-lessac-medium'
                        : newProv === 'openai'
                        ? 'coral'
                        : 'en-US';
                    saveVoiceSettings(newProv, defaultVoice, voiceSpeed);
                  }}
                  className="v-input"
                >
                  <option value="elevenlabs">ElevenLabs Neural (Key Rotation &amp; 20+ Models)</option>
                  <option value="piper">Piper Self-Hosted (Offline, Zero Quota)</option>
                  <option value="free_tts">Free Neural Audio (Zero Setup Required)</option>
                  <option value="openai">OpenAI Audio Speech (TTS-1)</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 500 }}>Voice Persona / Model:</label>
                <select
                  value={selectedVoiceId}
                  onChange={e => saveVoiceSettings(selectedVoiceProvider, e.target.value, voiceSpeed)}
                  className="v-input"
                >
                  {(() => {
                    const currentProviderInfo = voiceConfigData?.providers?.find((p: any) => p.id === selectedVoiceProvider);
                    const voices = currentProviderInfo?.voices || [];
                    const hasSelectedInList = voices.some((v: any) => v.id === selectedVoiceId);
                    return (
                      <>
                        {!hasSelectedInList && selectedVoiceId && (
                          <option value={selectedVoiceId}>Custom Voice ({selectedVoiceId.slice(0, 10)}...)</option>
                        )}
                        {voices.map((v: any) => (
                          <option key={v.id} value={v.id}>
                            {v.freeTierReady ? `🌟 ${v.name} (Free API)` : v.requiresPaidPlan ? `💎 ${v.name} (Paid Plan)` : v.name}
                          </option>
                        ))}
                      </>
                    );
                  })()}
                </select>

                {selectedVoiceProvider === 'elevenlabs' && (
                  <div style={{ marginTop: 'var(--space-1)', display: 'flex', gap: 'var(--space-2)' }}>
                    <input
                      type="text"
                      placeholder="Custom Voice ID (e.g. C1npRmjB19a6yNkEucvx)"
                      id="sams-custom-voice-id-input"
                      className="v-input"
                      style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const inputEl = document.getElementById('sams-custom-voice-id-input') as HTMLInputElement;
                        const val = inputEl?.value?.trim();
                        if (val && val.length > 5) {
                          saveVoiceSettings(selectedVoiceProvider, val, voiceSpeed);
                          inputEl.value = '';
                        }
                      }}
                      className="g-btn"
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      Set Voice ID
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <label style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', fontWeight: 500 }}>Speed:</label>
                  <select
                    value={voiceSpeed}
                    onChange={e => saveVoiceSettings(selectedVoiceProvider, selectedVoiceId, Number(e.target.value) || 1.0)}
                    className="v-input"
                    style={{ width: 'auto' }}
                  >
                    <option value={0.8}>0.8x</option>
                    <option value={1.0}>1.0x</option>
                    <option value={1.2}>1.2x</option>
                    <option value={1.5}>1.5x</option>
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }} title="Typed chat never speaks automatically to conserve ElevenLabs quota.">
                  <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 'var(--radius-pill)', background: 'var(--accent)' }} />
                  <span>Typed chat: Silent (Quota protected)</span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                {(isSpeakingMessageId === 'sams-ai-voice-test' || isPausedMessageId === 'sams-ai-voice-test') && (
                  <button
                    type="button"
                    aria-label="Control audio playback"
                    onClick={() => {
                      if (chatAudioRef.current) {
                        if (chatAudioRef.current.paused) {
                          void chatAudioRef.current.play();
                          setIsPausedMessageId(null);
                        } else {
                          chatAudioRef.current.pause();
                          setIsPausedMessageId('sams-ai-voice-test');
                        }
                      }
                    }}
                    className="v-pill-btn"
                  >
                    {isPausedMessageId === 'sams-ai-voice-test' ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                    <span>{isPausedMessageId === 'sams-ai-voice-test' ? 'Resume' : 'Pause'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={testVoiceAudio}
                  aria-label="Test audio playback"
                  disabled={speechLoadingId === 'sams-ai-voice-test' || isTestingVoice}
                  className="v-pill-btn v-pill-btn-primary"
                >
                  {speechLoadingId === 'sams-ai-voice-test' || isTestingVoice ? (
                    <>
                      <LoaderCircle size={14} className="ui-spin" aria-hidden="true" />
                      <span>Generating Audio…</span>
                    </>
                  ) : (
                    <>
                      <Play size={14} aria-hidden="true" />
                      <span>Test Voice Audio</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {(() => {
              const currentProv = voiceConfigData?.providers?.find((p: any) => p.id === selectedVoiceProvider);
              const isConfigured = currentProv?.isConfigured;
              return (
                <div
                  style={{
                    padding: 'var(--space-3)',
                    borderRadius: 'var(--radius-md)',
                    background: isConfigured ? 'var(--success-muted)' : 'var(--warning-muted)',
                    border: `1px solid ${isConfigured ? 'var(--success-border)' : 'var(--warning-border)'}`,
                    fontSize: 'var(--text-xs)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 'var(--space-1)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <strong style={{ color: isConfigured ? 'var(--success)' : 'var(--warning)' }}>
                      {isConfigured ? `✓ ${currentProv?.name || 'Provider'} Active` : `⚠️ ${currentProv?.name || 'Provider'} Not Configured`}
                    </strong>
                    <span style={{ color: 'var(--text-muted)' }}>Server-Side Credential</span>
                  </div>
                  <span style={{ color: 'var(--text-secondary)', lineHeight: 'var(--leading-body)' }}>{currentProv?.freeTierNote}</span>
                  {currentProv?.setupDocs && !isConfigured && (
                    <span style={{ color: 'var(--text-secondary)' }}>{currentProv.setupDocs}</span>
                  )}

                  {currentProv?.id === 'elevenlabs' && currentProv?.keyPool && (
                    <div style={{ marginTop: 'var(--space-2)', paddingTop: 'var(--space-2)', borderTop: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-1)' }}>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                          Key Rotation Pool ({currentProv.keyPool.activeKeys}/{currentProv.keyPool.totalKeys} Active)
                        </span>
                        <span style={{ color: currentProv.keyPool.exhaustedKeys > 0 ? 'var(--warning)' : 'var(--success)' }}>
                          {currentProv.keyPool.exhaustedKeys > 0 ? `${currentProv.keyPool.exhaustedKeys} in cooldown` : 'All keys available'}
                        </span>
                      </div>
                      {Array.isArray(currentProv.keyPool.keys) && currentProv.keyPool.keys.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                          {currentProv.keyPool.keys.map((k: any) => {
                            const isKeyActive = k.status === 'active';
                            const statusColor = isKeyActive ? 'var(--success)' : k.status === 'rate_limited' ? 'var(--warning)' : 'var(--danger)';
                            return (
                              <div
                                key={k.index}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  background: 'var(--surface)',
                                  padding: 'var(--space-1) var(--space-2)',
                                  borderRadius: 'var(--radius-sm)',
                                }}
                              >
                                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-primary)' }}>
                                  Key #{k.index} ({k.maskedKey})
                                </span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                                  {k.characterCount > 0 && <span style={{ color: 'var(--text-muted)' }}>{k.characterCount.toLocaleString()} chars</span>}
                                  <span style={{ color: statusColor, fontWeight: 600 }}>
                                    {isKeyActive
                                      ? 'Active'
                                      : k.status === 'quota_exceeded'
                                      ? `Quota Exhausted${k.cooldownRemainingSeconds ? ` (${k.cooldownRemainingSeconds}s)` : ''}`
                                      : k.status === 'rate_limited'
                                      ? `Rate Limited${k.cooldownRemainingSeconds ? ` (${k.cooldownRemainingSeconds}s)` : ''}`
                                      : k.status === 'invalid'
                                      ? (k.lastError ? `⚠️ ${k.lastError}` : 'Invalid (401)')
                                      : 'Failed'}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Live Hands-Free Duplex Voice Call Overlay */}
        {isLiveCallActive && (
          <div
            style={{
              padding: 'var(--space-4) var(--space-6)',
              background: 'var(--surface-2)',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 'var(--space-3)',
            }}
          >
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 'var(--radius-pill)',
                background: isCallMuted ? 'var(--surface)' : 'var(--accent)',
                border: '2px solid var(--accent-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Radio size={28} color={isCallMuted ? 'var(--text-muted)' : 'var(--accent-contrast)'} aria-hidden="true" />
            </div>

            <div style={{ textAlign: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                <span style={{ width: 8, height: 8, borderRadius: 'var(--radius-pill)', background: isCallMuted ? 'var(--text-muted)' : 'var(--accent)', display: 'inline-block' }} />
                <span>
                  {isCallMuted
                    ? 'Microphone Muted'
                    : callStatus === 'speaking'
                    ? 'Sam’s AI is speaking...'
                    : callStatus === 'thinking'
                    ? 'Thinking...'
                    : 'Listening... (Speak naturally, silence auto-submits)'}
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginTop: 'var(--space-1)', maxWidth: 420, fontStyle: 'italic', wordBreak: 'break-word' }}>
                {callSubtitle || 'Listening...'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  const nextMuted = !isCallMuted;
                  setIsCallMuted(nextMuted);
                  isCallMutedRef.current = nextMuted;
                  if (nextMuted) {
                    try { callRecognitionRef.current?.stop(); } catch {}
                    setCallSubtitle('Microphone muted. Tap Unmute to resume.');
                  } else {
                    setCallSubtitle('Listening... Speak naturally.');
                    startCallRecognition();
                  }
                }}
                className={`v-pill-btn${isCallMuted ? ' v-pill-btn-primary' : ''}`}
              >
                {isCallMuted ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
                <span>{isCallMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              <button type="button" onClick={interruptCall} className="v-pill-btn" title="Interrupt current speech playback and listen immediately">
                <Square size={14} aria-hidden="true" />
                <span>Interrupt</span>
              </button>

              <button type="button" onClick={stopLiveVoiceCall} className="v-pill-btn v-pill-btn-danger" title="Exit hands-free live call">
                <X size={15} aria-hidden="true" />
                <span>End Call</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. Quick Action Chips */}
        <div className="chat-quick-actions">
          <button type="button" onClick={() => handleSendMessage('What tasks do I still have today?')} className="v-pill-btn chat-quick-action">
            🎯 Current Tasks
          </button>
          <button type="button" onClick={() => handleSendMessage('How much time do I have left today?')} className="v-pill-btn chat-quick-action">
            ⏱️ Time Left
          </button>
          <button type="button" onClick={() => handleSendMessage('Summarize my progress this week.')} className="v-pill-btn chat-quick-action">
            📊 Weekly Progress
          </button>
          <button type="button" onClick={() => handleSendMessage('Start the timer for 45 minutes.')} className="v-pill-btn chat-quick-action chat-quick-action--timer">
            ⚡ 45m Timer
          </button>
          <button type="button" onClick={() => handleSendMessage('Explain how offline synchronization works.')} className="v-pill-btn chat-quick-action">
            🔄 Offline Sync
          </button>
        </div>

        {/* 3. Chat Messages Stream */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-4)',
          }}
        >
          {messages.map(msg => (
            <div
              key={msg.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
                gap: 'var(--space-2)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: msg.role === 'user' ? 'var(--text-secondary)' : 'var(--text-primary)', paddingInline: 'var(--space-1)' }}>
                {msg.role === 'user' ? (
                  <span>You</span>
                ) : (
                  <>
                    <div style={{ width: 16, height: 16, borderRadius: 'var(--radius-pill)', overflow: 'hidden', border: '1px solid var(--border-strong)' }}>
                      <img src={profileAvatar} alt="Sam's AI" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                    <span style={{ fontWeight: 600 }}>Sam’s AI</span>
                    {msg.provider && <span style={{ color: 'var(--text-muted)' }}>· {msg.provider}</span>}
                  </>
                )}
              </div>

              <div
                style={{
                  maxWidth: '92%',
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: msg.role === 'user' ? 'var(--radius-md) var(--radius-md) 4px var(--radius-md)' : 'var(--radius-md) var(--radius-md) var(--radius-md) 4px',
                  background: msg.role === 'user' ? 'var(--accent-muted)' : 'var(--surface-2)',
                  border: `1px solid ${msg.role === 'user' ? 'var(--accent-border)' : 'var(--border)'}`,
                  fontSize: 'var(--text-sm)',
                  lineHeight: 'var(--leading-body)',
                  color: 'var(--text-primary)',
                  whiteSpace: msg.role === 'user' ? 'pre-wrap' : 'normal',
                  wordBreak: 'break-word',
                }}
                className="font-system"
              >
                {msg.attachments && msg.attachments.length > 0 && (
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-2)' }}>
                    {msg.attachments.map((att, i) => (
                      <div
                        key={i}
                        className="v-status-badge"
                        style={{ background: 'var(--surface)' }}
                      >
                        {att.dataUrl ? (
                          <img src={att.dataUrl} alt={att.name} style={{ width: 20, height: 20, borderRadius: 4, objectFit: 'cover' }} />
                        ) : (
                          <FileText size={13} aria-hidden="true" />
                        )}
                        <span>{att.name}</span>
                      </div>
                    ))}
                  </div>
                )}

                {msg.role === 'assistant' || msg.role === 'system' ? (
                  <FormattedMessage content={msg.content} />
                ) : (
                  <div>{msg.content}</div>
                )}

                {msg.actions && msg.actions.length > 0 && (
                  <div style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                    {msg.actions.map(receipt => (
                      <div key={receipt.id}>
                        {receipt.status === 'pending' ? (
                          <div
                            style={{
                              padding: 'var(--space-3)',
                              borderRadius: 'var(--radius-md)',
                              background: 'var(--warning-muted)',
                              border: '1px solid var(--warning-border)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 'var(--space-2)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--warning)' }}>
                              <AlertTriangle size={15} aria-hidden="true" />
                              Confirm Action Required
                            </div>
                            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)', lineHeight: 'var(--leading-body)' }}>
                              {receipt.message}
                            </div>
                            <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-1)', flexWrap: 'wrap' }}>
                              <button type="button" onClick={() => handleConfirmDelete(receipt)} className="v-pill-btn v-pill-btn-danger">
                                Confirm &amp; Execute
                              </button>
                              <button type="button" onClick={() => handleCancelDelete(receipt)} className="v-pill-btn">
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : receipt.status === 'success' ? (
                          <div
                            style={{
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--success-muted)',
                              border: '1px solid var(--success-border)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--space-2)',
                              fontSize: 'var(--text-xs)',
                              color: 'var(--success)',
                              fontWeight: 600,
                            }}
                          >
                            <CheckCircle2 size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
                            <span>{receipt.message}</span>
                          </div>
                        ) : receipt.status === 'cancelled' ? (
                          <div
                            style={{
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--surface)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--space-2)',
                              fontSize: 'var(--text-xs)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            <X size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
                            <span>{receipt.message}</span>
                          </div>
                        ) : (
                          <div
                            style={{
                              padding: 'var(--space-2) var(--space-3)',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--danger-muted)',
                              border: '1px solid var(--danger-border)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--space-2)',
                              fontSize: 'var(--text-xs)',
                              color: 'var(--danger)',
                            }}
                          >
                            <AlertTriangle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
                            <span>{receipt.message}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {msg.role === 'assistant' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', paddingLeft: 'var(--space-1)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {speechLoadingId === msg.id ? (
                      <span style={{ color: 'var(--text-primary)', fontSize: 'var(--text-xs)', display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                        <LoaderCircle size={13} className="ui-spin" aria-hidden="true" />
                        <span>Synthesizing audio…</span>
                      </span>
                    ) : isSpeakingMessageId === msg.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                        <button type="button" onClick={() => handleSpeakMessage(msg)} aria-label="Retry neural voice playback" title="Stop voice playback" className="v-pill-btn" style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}>
                          <VolumeX size={13} aria-hidden="true" />
                          <span>Stop</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (chatAudioRef.current) {
                              chatAudioRef.current.pause();
                              setIsPausedMessageId(msg.id);
                            }
                          }}
                          title="Pause voice playback"
                          className="v-pill-btn"
                          style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
                        >
                          <Pause size={13} aria-hidden="true" />
                          <span>Pause</span>
                        </button>
                      </div>
                    ) : isPausedMessageId === msg.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                        <button
                          type="button"
                          onClick={() => {
                            if (chatAudioRef.current) {
                              void chatAudioRef.current.play();
                              setIsPausedMessageId(null);
                            }
                          }}
                          title="Resume voice playback"
                          className="v-pill-btn"
                          style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
                        >
                          <Play size={13} aria-hidden="true" />
                          <span>Resume</span>
                        </button>
                        <button type="button" onClick={() => handleSpeakMessage(msg)} title="Stop voice playback" className="v-pill-btn" style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}>
                          <VolumeX size={13} aria-hidden="true" />
                          <span>Stop</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSpeakMessage(msg)}
                        title="Read aloud with neural voice"
                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 'var(--text-xs)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 var(--space-2)' }}
                      >
                        <Volume2 size={14} aria-hidden="true" />
                        <span>Voice</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard) {
                          navigator.clipboard.writeText(msg.content);
                        }
                      }}
                      title="Copy message text"
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 'var(--text-xs)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 var(--space-2)' }}
                    >
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy</span>
                    </button>

                    {msg.content.startsWith('⚠️') && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const lastUser = [...messages].reverse().find(m => m.role === 'user');
                            if (lastUser) {
                              setMessages(prev => prev.filter(m => m.id !== msg.id && m.id !== lastUser.id));
                              void handleSendMessage(lastUser.content);
                            }
                          }}
                          title="Retry this request"
                          className="v-pill-btn"
                          style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const lastUser = [...messages].reverse().find(m => m.role === 'user');
                            if (lastUser) {
                              setInput(lastUser.content);
                              setMessages(prev => prev.filter(m => m.id !== msg.id && m.id !== lastUser.id));
                            }
                          }}
                          title="Edit original prompt"
                          className="v-pill-btn"
                          style={{ minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
                        >
                          <Edit2 size={13} aria-hidden="true" />
                          <span>Edit prompt</span>
                        </button>
                      </>
                    )}
                  </div>

                  {speechFallbackNotice?.messageId === msg.id && (
                    <div
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--warning)',
                        background: 'var(--warning-muted)',
                        border: '1px solid var(--warning-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: 'var(--space-2) var(--space-3)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 'var(--space-2)',
                      }}
                    >
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>Primary provider unavailable; synthesized using failover {speechFallbackNotice.providerName}.</span>
                    </div>
                  )}

                  {speechError?.messageId === msg.id && (
                    <div
                      role="alert"
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--danger)',
                        background: 'var(--danger-muted)',
                        border: '1px solid var(--danger-border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: 'var(--space-2) var(--space-3)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 'var(--space-2)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                        <AlertTriangle size={14} aria-hidden="true" />
                        <span>{speechError.error}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => handleSpeakMessage(msg)} className="v-pill-btn v-pill-btn-primary" style={{ minHeight: 'var(--tap-min)', fontSize: 'var(--text-xs)' }}>
                          Retry Neural Voice
                        </button>
                        {speechError.canFallbackToBrowser && (
                          <button type="button" onClick={() => handleSpeakMessage(msg, true)} aria-label="Use browser voice playback" className="v-pill-btn" style={{ minHeight: 'var(--tap-min)', fontSize: 'var(--text-xs)' }}>
                            Use Browser Voice
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {loading && lifecycleState !== 'streaming' && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: 'var(--space-2) var(--space-4)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-2)',
                alignSelf: 'flex-start',
                color: 'var(--text-secondary)',
                fontSize: 'var(--text-xs)',
                fontWeight: 500,
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
                <span className="typing-dot" style={{ width: 6, height: 6, borderRadius: 'var(--radius-pill)', background: 'var(--accent)' }} />
                <span className="typing-dot" style={{ width: 6, height: 6, borderRadius: 'var(--radius-pill)', background: 'var(--accent)', animationDelay: '0.2s' }} />
                <span className="typing-dot" style={{ width: 6, height: 6, borderRadius: 'var(--radius-pill)', background: 'var(--accent)', animationDelay: '0.4s' }} />
              </div>
              <span>{activityLabel || 'Thinking...'}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* 4. Attached Files Preview */}
        {attachedFiles.length > 0 && (
          <div style={{ padding: 'var(--space-2) var(--space-4)', background: 'var(--surface-2)', borderTop: '1px solid var(--border)', display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            {attachedFiles.map((file, idx) => (
              <div key={idx} className="v-status-badge" style={{ background: 'var(--surface)' }}>
                {file.dataUrl ? (
                  <img src={file.dataUrl} alt={file.name} style={{ width: 20, height: 20, borderRadius: 4, objectFit: 'cover' }} />
                ) : (
                  <FileText size={13} aria-hidden="true" />
                )}
                <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {file.name}
                </span>
                <button
                  type="button"
                  onClick={() => removeAttachment(idx)}
                  aria-label={`Remove ${file.name}`}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 5. Composer Input Bar (Safe-Area & Keyboard Aware) */}
        <form
          onSubmit={e => {
            e.preventDefault();
            handleSendMessage();
          }}
          style={{
            padding: 'var(--space-3) var(--space-4)',
            paddingBottom: 'calc(var(--space-3) + var(--safe-bottom))',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'flex-end',
            gap: 'var(--space-2)',
            background: 'var(--surface)',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.txt,.md,.json,.csv"
            onChange={handleFileSelect}
            style={{ display: 'none' }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="v-circle-btn"
            style={{ flexShrink: 0 }}
            title="Attach document or image"
            aria-label="Attach file"
          >
            <Paperclip size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setIsCameraOpen(true)}
            className="v-circle-btn"
            style={{ flexShrink: 0 }}
            title="Use Camera"
            aria-label="Use Camera"
          >
            <Camera size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleToggleDictation}
            className={`v-circle-btn${isDictating ? ' v-pill-btn-primary' : ''}`}
            style={{ flexShrink: 0 }}
            title={isDictating ? 'Stop voice dictation' : 'Speak message with voice'}
            aria-label="Voice dictation"
          >
            {isDictating ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage();
              }
            }}
            placeholder={isDictating ? 'Listening to your voice...' : "Ask Sam’s AI or say 'Add 2h study task tomorrow'..."}
            disabled={loading}
            className="v-input font-system"
            style={{
              flex: 1,
              maxHeight: 120,
              resize: 'none',
            }}
          />

          {loading ? (
            <button
              type="button"
              onClick={handleStopGeneration}
              className="v-pill-btn v-pill-btn-primary"
              style={{ flexShrink: 0 }}
              title="Stop generation"
            >
              <Square size={14} fill="currentColor" aria-hidden="true" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() && attachedFiles.length === 0}
              className={`v-circle-btn${input.trim() || attachedFiles.length > 0 ? ' v-pill-btn-primary' : ''}`}
              style={{ flexShrink: 0 }}
              aria-label="Send message (Enter)"
            >
              <Send size={17} aria-hidden="true" />
            </button>
          )}
        </form>
      </div>
    </div>
  );

  return (
    <>
      {isPhone ? (
        <div
          className="chat-panel-mobile-backdrop"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Sam’s AI Assistant"
        >
          {panelCard}
        </div>
      ) : (
        panelCard
      )}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title="Capture Photo for Sam’s AI"
        confirmLabel="Attach Photo"
        onCapture={file => processAttachedFiles([file])}
      />
    </>
  );
}