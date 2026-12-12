import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Menu,
  Send,
  Mic,
  Square,
  ImagePlus,
  Camera,
  Globe,
  Volume2,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  Brain,
  Zap,
  Cpu,
  AlertCircle,
  Loader2,
  X,
  PhoneCall,
  Compass,
  Wand2,
  ExternalLink,
  Calculator,
  Lightbulb,
} from 'lucide-react';
import type {
  AcademicSubject,
  ChatAttachment,
  ChatMessage,
  Conversation,
  LessonPath,
  TutorModelMode,
  UserPreferences,
} from './types.ts';
import {
  auth,
  createCloudConversation,
  deleteCloudConversation,
  deleteCloudLessonPath,
  generateSafeId,
  localStore,
  renameCloudConversation,
  saveCloudLessonPath,
  saveCloudMessage,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  subscribeToConversations,
  subscribeToLessonPaths,
  subscribeToMessages,
  syncUserProfile,
  touchCloudConversation,
  updateUserPreferences,
} from './services/firebase.ts';
import {
  checkBackendHealth,
  generateSpeech,
  streamChatResponse,
  transcribeAudio,
} from './services/api.ts';
import { MathMarkdown } from './components/MathMarkdown.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { LiveVoiceModal } from './components/LiveVoiceModal.tsx';
import { VisualStudioModal } from './components/VisualStudioModal.tsx';
import { LessonPathPanel } from './components/LessonPathPanel.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { CameraCaptureModal } from './components/CameraCaptureModal.tsx';

const SUBJECTS: AcademicSubject[] = [
  'General',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'Humanities',
];

const SUGGESTED_PROMPTS: Array<{
  title: string;
  subtitle: string;
  subject: AcademicSubject;
  prompt: string;
}> = [
  {
    title: 'Solve x² − 5x + 6 = 0',
    subtitle: 'Step-by-step factoring & verification',
    subject: 'Mathematics',
    prompt: 'Solve x² − 5x + 6 = 0 and show me how to verify the roots.',
  },
  {
    title: 'Balance H₂ + O₂ → H₂O',
    subtitle: 'Atom counting & stoichiometry check',
    subject: 'Chemistry',
    prompt: 'Balance H₂ + O₂ → H₂O and explain why each coefficient is needed.',
  },
  {
    title: 'What is inertia?',
    subtitle: 'Simple conceptual physics explanation',
    subject: 'Physics',
    prompt: 'What is inertia? Explain simply with an everyday example.',
  },
  {
    title: 'Explain Python range(1, 4)',
    subtitle: 'Loop tracing & output breakdown',
    subject: 'Computer Science',
    prompt: 'What does this Python code do?\n\n```python\nfor i in range(1, 4):\n    print(i)\n```',
  },
];

export default function App() {
  // Auth & Backend health
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  // Preferences
  const [preferredModel, setPreferredModel] = useState<TutorModelMode>('balanced');
  const [targetGradeLevel, setTargetGradeLevel] = useState('High School / University');
  const [voicePersona, setVoicePersona] = useState<'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir'>('Zephyr');

  // Navigation & Layout
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<'chat' | 'lessons'>('chat');
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const [visualStudioOpen, setVisualStudioOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);

  // Data collections
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lessonPaths, setLessonPaths] = useState<LessonPath[]>([]);

  // Composer & Streaming State
  const [activeSubject, setActiveSubject] = useState<AcademicSubject>('General');
  const [useSearch, setUseSearch] = useState(false);
  const [inputText, setInputText] = useState('');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  // Voice Dictation (gemini-3.5-transcribe) & TTS (gemini-3.8-flash-tts)
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Collapse sidebar by default on narrow viewports
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
    checkBackendHealth()
      .then((h) => setGeminiConfigured(h.geminiConfigured))
      .catch(() => setGeminiConfigured(true));
  }, []);

  // Auth subscription
  useEffect(() => {
    const unsub = subscribeToAuth(async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthLoading(false);
      if (firebaseUser) {
        try {
          const prefs = await syncUserProfile(firebaseUser);
          setPreferredModel(prefs.preferredModel || 'balanced');
          setTargetGradeLevel(prefs.targetGradeLevel || 'High School / University');
          setVoicePersona(prefs.voicePersona || 'Zephyr');
          setStorageError(null);
        } catch (err) {
          setStorageError(err instanceof Error ? err.message : 'Failed to sync user profile.');
        }
      } else {
        const localPrefs = localStore.getPreferences();
        if (localPrefs.preferredModel) setPreferredModel(localPrefs.preferredModel);
        if (localPrefs.targetGradeLevel) setTargetGradeLevel(localPrefs.targetGradeLevel);
        if (localPrefs.voicePersona) setVoicePersona(localPrefs.voicePersona);
        const localConvs = localStore.getConversations();
        setConversations(localConvs);
        setLessonPaths(localStore.getLessonPaths());
      }
    });
    return () => unsub();
  }, []);

  // Firestore / Local subscriptions for Conversations & Lesson Paths
  useEffect(() => {
    if (!user) {
      setConversations(localStore.getConversations());
      setLessonPaths(localStore.getLessonPaths());
      return;
    }

    const unsubConvs = subscribeToConversations(
      user.uid,
      (convs) => {
        setConversations(convs);
        setStorageError(null);
      },
      (err) => setStorageError(err.message)
    );

    const unsubPaths = subscribeToLessonPaths(
      user.uid,
      (paths) => {
        setLessonPaths(paths);
        setStorageError(null);
      },
      (err) => setStorageError(err.message)
    );

    return () => {
      unsubConvs();
      unsubPaths();
    };
  }, [user]);

  // Firestore / Local subscription for Messages of active conversation
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }

    const activeConv = conversations.find((c) => c.id === activeConversationId);
    if (activeConv) {
      setActiveSubject(activeConv.subject);
    }

    if (!user) {
      setMessages(localStore.getMessages(activeConversationId));
      return;
    }

    const unsubMsgs = subscribeToMessages(
      activeConversationId,
      user.uid,
      (msgs) => {
        setMessages(msgs);
        setStorageError(null);
      },
      (err) => setStorageError(err.message)
    );

    return () => unsubMsgs();
  }, [activeConversationId, user]);

  // Auto-scroll conversation
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingContent]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [inputText]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setActiveConversationId(null);
      setMessages([]);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : 'Sign-Out failed.');
    }
  };

  const handleUpdatePreferences = async (
    updates: Partial<Pick<UserPreferences, 'preferredModel' | 'targetGradeLevel' | 'voicePersona'>>
  ) => {
    if (updates.preferredModel) setPreferredModel(updates.preferredModel);
    if (updates.targetGradeLevel) setTargetGradeLevel(updates.targetGradeLevel);
    if (updates.voicePersona) setVoicePersona(updates.voicePersona);

    if (user) {
      try {
        await updateUserPreferences(user.uid, updates);
      } catch (err) {
        setStorageError(err instanceof Error ? err.message : 'Failed to save preferences.');
      }
    } else {
      localStore.savePreferences({
        preferredModel: updates.preferredModel ?? preferredModel,
        targetGradeLevel: updates.targetGradeLevel ?? targetGradeLevel,
        voicePersona: updates.voicePersona ?? voicePersona,
      });
    }
  };

  const handleNewChat = () => {
    if (isStreaming) abortControllerRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setStreamingContent('');
    setChatError(null);
    setAttachment(null);
  };

  const handleRenameConversation = async (id: string, newTitle: string) => {
    if (user) {
      await renameCloudConversation(id, newTitle);
    } else {
      const updated = conversations.map((c) =>
        c.id === id ? { ...c, title: newTitle, updatedAt: new Date().toISOString() } : c
      );
      setConversations(updated);
      localStore.saveConversations(updated);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    if (activeConversationId === id) {
      handleNewChat();
    }
    if (user) {
      await deleteCloudConversation(id, user.uid);
    } else {
      const updated = conversations.filter((c) => c.id !== id);
      setConversations(updated);
      localStore.saveConversations(updated);
      localStore.deleteConversationMessages(id);
    }
  };

  const persistMessage = async (convId: string, msg: ChatMessage) => {
    if (user) {
      await saveCloudMessage(msg);
      await touchCloudConversation(convId);
    } else {
      setMessages((prev) => {
        const next = [...prev, msg];
        localStore.saveMessages(convId, next);
        return next;
      });
      setConversations((prev) => {
        const next = prev
          .map((c) => (c.id === convId ? { ...c, updatedAt: new Date().toISOString() } : c))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        localStore.saveConversations(next);
        return next;
      });
    }
  };

  const sendMessage = async (
    overrideText?: string,
    overrideSubject?: AcademicSubject,
    overrideTitle?: string,
    customHistory?: ChatMessage[]
  ) => {
    const textToSend = (overrideText ?? inputText).trim();
    const attached = overrideText ? null : attachment;
    if ((!textToSend && !attached) || isStreaming) return;

    setChatError(null);
    setActiveView('chat');

    const effectiveSubject = overrideSubject ?? activeSubject;
    const ownerId = user?.uid || 'local_learner';
    let convId = activeConversationId;
    const now = new Date().toISOString();

    if (!convId) {
      convId = generateSafeId('conv');
      const derivedTitle =
        overrideTitle ||
        (textToSend || attached?.name || 'Visual Study Question')
          .replace(/[#*`$\n]/g, ' ')
          .trim()
          .slice(0, 56) ||
        'New Study Session';

      const newConv: Conversation = {
        id: convId,
        userId: ownerId,
        title: derivedTitle,
        subject: effectiveSubject,
        modelPreference: preferredModel,
        createdAt: now,
        updatedAt: now,
      };

      if (user) {
        await createCloudConversation(newConv);
      } else {
        const nextConvs = [newConv, ...conversations];
        setConversations(nextConvs);
        localStore.saveConversations(nextConvs);
      }
      setActiveConversationId(convId);
    }

    const baseHistory = customHistory ?? messages;
    const userMsg: ChatMessage = {
      id: generateSafeId('msg'),
      conversationId: convId,
      userId: ownerId,
      role: 'user',
      content: textToSend || (attached ? `Uploaded ${attached.kind}: ${attached.name}` : ''),
      mediaUrl: attached?.dataUrl,
      mediaType: attached?.kind,
      createdAt: new Date().toISOString(),
    };

    if (!overrideText) {
      setInputText('');
      setAttachment(null);
    }

    // Optimistic render for immediate feedback
    if (user) {
      setMessages([...baseHistory, userMsg]);
    }
    await persistMessage(convId, userMsg);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);
    setStreamingContent('');

    let accumulated = '';
    let usedModel = '';
    let toolResult: ChatMessage['toolVerification'] | undefined;
    let groundingSources: ChatMessage['groundingSources'] = [];

    try {
      const historyPayload = [...baseHistory, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      await streamChatResponse({
        messages: historyPayload,
        modelMode: preferredModel,
        subject: effectiveSubject,
        gradeLevel: targetGradeLevel,
        useSearch,
        attachment: attached
          ? {
              mimeType: attached.mimeType,
              data: attached.dataUrl,
              kind: attached.kind,
            }
          : undefined,
        signal: controller.signal,
        onMeta: (m) => {
          usedModel = m;
        },
        onTool: (t) => {
          if (t.name === 'verify_math') {
            toolResult = {
              expression: t.expression,
              result: t.outcome.result,
              error: t.outcome.error,
            };
          }
        },
        onDelta: (chunk) => {
          accumulated += chunk;
          setStreamingContent(accumulated);
        },
        onDone: (sources) => {
          groundingSources = sources;
        },
      });

      const assistantMsg: ChatMessage = {
        id: generateSafeId('msg'),
        conversationId: convId,
        userId: ownerId,
        role: 'assistant',
        content: accumulated || 'I could not generate a response. Please try again.',
        modelUsed: usedModel,
        groundingSources: groundingSources.length ? groundingSources : undefined,
        toolVerification: toolResult,
        createdAt: new Date().toISOString(),
      };

      setStreamingContent('');
      await persistMessage(convId, assistantMsg);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError(err instanceof Error ? err.message : 'Failed to receive tutor response.');
      }
      setStreamingContent('');
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleRegenerate = async (assistantIndex: number) => {
    if (isStreaming || !activeConversationId) return;
    const precedingMessages = messages.slice(0, assistantIndex);
    const lastUserMsg = [...precedingMessages].reverse().find((m) => m.role === 'user');
    if (!lastUserMsg) return;

    // Stream a fresh response based on preceding history without creating duplicate user message
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);
    setChatError(null);
    setStreamingContent('');

    let accumulated = '';
    let usedModel = '';
    let toolResult: ChatMessage['toolVerification'] | undefined;
    let groundingSources: ChatMessage['groundingSources'] = [];

    try {
      await streamChatResponse({
        messages: precedingMessages.map((m) => ({ role: m.role, content: m.content })),
        modelMode: preferredModel,
        subject: activeSubject,
        gradeLevel: targetGradeLevel,
        useSearch,
        signal: controller.signal,
        onMeta: (m) => {
          usedModel = m;
        },
        onTool: (t) => {
          if (t.name === 'verify_math') {
            toolResult = {
              expression: t.expression,
              result: t.outcome.result,
              error: t.outcome.error,
            };
          }
        },
        onDelta: (chunk) => {
          accumulated += chunk;
          setStreamingContent(accumulated);
        },
        onDone: (sources) => {
          groundingSources = sources;
        },
      });

      const assistantMsg: ChatMessage = {
        id: generateSafeId('msg'),
        conversationId: activeConversationId,
        userId: user?.uid || 'local_learner',
        role: 'assistant',
        content: accumulated || 'No response generated.',
        modelUsed: usedModel,
        groundingSources: groundingSources.length ? groundingSources : undefined,
        toolVerification: toolResult,
        createdAt: new Date().toISOString(),
      };
      setStreamingContent('');
      await persistMessage(activeConversationId, assistantMsg);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError(err instanceof Error ? err.message : 'Regeneration failed.');
      }
      setStreamingContent('');
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  // File Upload Handler (Photos & Videos for Gemini 4 Argon understanding)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    if (!isImage && !isVideo) {
      setChatError('Please attach an image (PNG, JPG, WebP) or short video (MP4, WebM).');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setChatError('Please choose a file under 20 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachment({
          name: file.name,
          mimeType: file.type,
          dataUrl: reader.result,
          kind: isVideo ? 'video' : 'image',
        });
        setChatError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  // Voice Dictation (gemini-3.5-transcribe)
  const toggleRecording = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    setChatError(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setChatError('Voice dictation is not supported in this browser environment.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);
      const effectiveMimeType = recorder.mimeType || chosenType || 'audio/webm';
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);
        setChatError('Microphone recording encountered an error. Please try again.');
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: effectiveMimeType });
        if (blob.size === 0) {
          setChatError('No audio was captured. Speak closer to your microphone and try again.');
          return;
        }

        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          const res = await transcribeAudio({ audioBase64: dataUrl, mimeType: effectiveMimeType });
          if (res.text && res.text.trim()) {
            setInputText((prev) => (prev ? `${prev} ${res.text.trim()}` : res.text.trim()));
            textareaRef.current?.focus();
          } else {
            setChatError('No speech was detected in your recording. Please try speaking again.');
          }
        } catch (err) {
          setChatError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
        setChatError(
          'Microphone permission was denied. Please allow microphone access in your browser site settings and try again.'
        );
      } else {
        setChatError(msg || 'Microphone access is required for dictation.');
      }
    }
  };

  // Read Aloud (gemini-3.8-flash-tts)
  const handleToggleSpeak = async (msg: ChatMessage) => {
    if (speakingMessageId === msg.id) {
      ttsAudioRef.current?.pause();
      ttsAudioRef.current = null;
      setSpeakingMessageId(null);
      return;
    }

    ttsAudioRef.current?.pause();
    ttsAudioRef.current = null;
    setSpeakingMessageId(null);
    setTtsLoadingId(msg.id);

    try {
      const { audioBase64, mimeType } = await generateSpeech({
        text: msg.content,
        voice: voicePersona,
      });
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      ttsAudioRef.current = audio;
      setSpeakingMessageId(msg.id);
      audio.onended = () => {
        setSpeakingMessageId(null);
        ttsAudioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Text-to-speech playback failed.');
    } finally {
      setTtsLoadingId(null);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveLessonPath = async (path: LessonPath) => {
    if (user) {
      await saveCloudLessonPath(path);
    } else {
      const exists = lessonPaths.some((p) => p.id === path.id);
      const next = exists
        ? lessonPaths.map((p) => (p.id === path.id ? path : p))
        : [path, ...lessonPaths];
      setLessonPaths(next);
      localStore.saveLessonPaths(next);
    }
  };

  const handleDeleteLessonPath = async (pathId: string) => {
    if (user) {
      await deleteCloudLessonPath(pathId);
    } else {
      const next = lessonPaths.filter((p) => p.id !== pathId);
      setLessonPaths(next);
      localStore.saveLessonPaths(next);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#090D16] text-slate-100">
      {/* Left Navigation Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setChatError(null);
          setStreamingContent('');
        }}
        onNewChat={handleNewChat}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenVisualStudio={() => setVisualStudioOpen(true)}
        onOpenLiveVoice={() => setLiveVoiceOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        user={user ?? auth.currentUser}
        authLoading={authLoading}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {/* Subtle Ambient Midnight Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-radial from-sky-500/[0.06] via-indigo-500/[0.03] to-transparent"
        />

        {/* Top Bar — Strictly clean, NO Get App or Upgrade controls in top-right */}
        <header className="relative z-10 h-14 px-4 flex items-center justify-between border-b border-slate-800/70 bg-[#090D16]/80 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
              aria-label="Toggle sidebar"
            >
              <Menu className="w-4 h-4" />
            </button>

            <span className="font-display text-sm font-medium text-slate-200 truncate">
              {activeView === 'lessons'
                ? 'Personalized Lesson Paths'
                : activeConversation?.title || 'SPARK Tutor'}
            </span>

            {activeView === 'chat' && (
              <select
                value={activeSubject}
                onChange={(e) => setActiveSubject(e.target.value as AcademicSubject)}
                aria-label="Active subject"
                className="hidden sm:block rounded-lg border border-slate-800 bg-[#0E1422] px-2.5 py-1 text-xs text-slate-300 focus:outline-none focus:border-sky-500/70"
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Top-right intentionally kept clear per specification */}
          <div aria-hidden="true" />
        </header>

        {/* System Alerts */}
        {(!geminiConfigured || storageError) && (
          <div className="relative z-10 px-4 pt-3 max-w-4xl mx-auto w-full space-y-2">
            {!geminiConfigured && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-950/50 border border-amber-800/60 text-amber-200 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <span>
                  Gemini API key is not configured. Add <strong>GEMINI_API_KEY</strong> in Settings &gt; Secrets to enable AI tutoring.
                </span>
              </div>
            )}
            {storageError && (
              <div className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-xs">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>Storage notice: {storageError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStorageError(null)}
                  className="text-rose-300 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active View Content */}
        {activeView === 'lessons' ? (
          <main className="relative z-10 flex-1 overflow-y-auto">
            <LessonPathPanel
              paths={lessonPaths}
              activeSubject={activeSubject}
              gradeLevel={targetGradeLevel}
              userId={user?.uid || 'local_learner'}
              onSavePath={handleSaveLessonPath}
              onDeletePath={handleDeleteLessonPath}
              onStartModuleChat={(subj, prompt, title) => {
                setActiveSubject(subj);
                handleNewChat();
                void sendMessage(prompt, subj, title, []);
              }}
            />
          </main>
        ) : (
          <main className="relative z-10 flex-1 flex flex-col min-h-0">
            {/* Scrollable Thread or Welcome Screen */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
              {messages.length === 0 && !isStreaming ? (
                <div className="max-w-3xl mx-auto min-h-full flex flex-col justify-center py-6 space-y-8">
                  <div className="text-center space-y-3">
                    <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-100">
                      {user?.displayName
                        ? `Ready to learn, ${user.displayName.split(' ')[0]}?`
                        : 'What would you like to understand today?'}
                    </h1>
                    <p className="text-sm sm:text-base text-slate-400 max-w-xl mx-auto leading-relaxed">
                      Ask any question, upload a photo of your notes or homework, talk through a problem live, or build a step-by-step lesson path.
                    </p>
                  </div>

                  {/* Quick Mode Launchers */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => setLiveVoiceOpen(true)}
                      className="text-left p-4 rounded-2xl border border-slate-800/80 bg-[#0E1422]/80 hover:border-slate-700 hover:bg-[#121A2C] transition-colors cursor-pointer"
                    >
                      <PhoneCall className="w-5 h-5 text-emerald-400 mb-2.5" />
                      <div className="text-sm font-medium text-slate-100">Live Voice Tutor</div>
                      <div className="text-xs text-slate-400 mt-1">
                        Speak naturally &amp; share camera notes in real time
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveView('lessons')}
                      className="text-left p-4 rounded-2xl border border-slate-800/80 bg-[#0E1422]/80 hover:border-slate-700 hover:bg-[#121A2C] transition-colors cursor-pointer"
                    >
                      <Compass className="w-5 h-5 text-sky-400 mb-2.5" />
                      <div className="text-sm font-medium text-slate-100">Lesson Paths</div>
                      <div className="text-xs text-slate-400 mt-1">
                        Create guided 4-stage study tracks with quick checks
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setVisualStudioOpen(true)}
                      className="text-left p-4 rounded-2xl border border-slate-800/80 bg-[#0E1422]/80 hover:border-slate-700 hover:bg-[#121A2C] transition-colors cursor-pointer"
                    >
                      <Wand2 className="w-5 h-5 text-indigo-400 mb-2.5" />
                      <div className="text-sm font-medium text-slate-100">Visual Studio</div>
                      <div className="text-xs text-slate-400 mt-1">
                        Generate diagrams, edit notes, or animate concepts
                      </div>
                    </button>
                  </div>

                  {/* Suggested Academic Prompts */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-slate-400 px-1">
                      Suggested starting points
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {SUGGESTED_PROMPTS.map((item) => (
                        <button
                          key={item.title}
                          type="button"
                          onClick={() => {
                            setActiveSubject(item.subject);
                            void sendMessage(item.prompt, item.subject);
                          }}
                          className="text-left p-3.5 rounded-xl border border-slate-800/80 bg-[#0B101B] hover:border-slate-700 hover:bg-[#101727] transition-colors cursor-pointer"
                        >
                          <div className="text-sm font-medium text-slate-100">{item.title}</div>
                          <div className="text-xs text-slate-400 mt-1">
                            {item.subject} · {item.subtitle}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto space-y-6 pb-4">
                  {messages.map((msg, idx) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl bg-[#162136] border border-slate-700/60 px-4 py-3 text-slate-100 space-y-2.5">
                          {msg.mediaUrl && (
                            msg.mediaType === 'video' ? (
                              <video
                                src={msg.mediaUrl}
                                controls
                                className="max-h-64 rounded-xl bg-black"
                              />
                            ) : (
                              <img
                                src={msg.mediaUrl}
                                alt="Uploaded visual context"
                                referrerPolicy="no-referrer"
                                className="max-h-64 rounded-xl object-contain bg-black/40"
                              />
                            )
                          )}
                          <div className="text-[15px] leading-relaxed whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        <div className="w-full space-y-2.5">
                          <div className="flex items-center gap-2 text-xs text-slate-400">
                            <span className="font-display font-semibold text-sky-400">SPARK</span>
                            {msg.modelUsed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{msg.modelUsed}</span>
                              </>
                            )}
                          </div>

                          {msg.toolVerification && (
                            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0D1424] border border-slate-800 text-xs text-slate-300 font-mono">
                              <Calculator className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>
                                Verified: {msg.toolVerification.expression} ={' '}
                                {msg.toolVerification.result !== undefined
                                  ? msg.toolVerification.result
                                  : msg.toolVerification.error}
                              </span>
                            </div>
                          )}

                          {msg.mediaUrl && (
                            msg.mediaType === 'video' ? (
                              <video
                                src={msg.mediaUrl}
                                controls
                                className="max-h-80 rounded-xl border border-slate-800 bg-black"
                              />
                            ) : (
                              <img
                                src={msg.mediaUrl}
                                alt="Generated study visual"
                                referrerPolicy="no-referrer"
                                className="max-h-80 rounded-xl border border-slate-800 object-contain bg-black/30"
                              />
                            )
                          )}

                          <div className="text-slate-200">
                            <MathMarkdown content={msg.content} />
                          </div>

                          {msg.groundingSources && msg.groundingSources.length > 0 && (
                            <div className="pt-2 space-y-1.5">
                              <div className="text-xs font-medium text-slate-400">
                                Sources consulted
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {msg.groundingSources.map((src, sIdx) => (
                                  <a
                                    key={sIdx}
                                    href={src.uri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-[#0D1320] hover:border-slate-700 text-xs text-sky-300 transition-colors"
                                  >
                                    <span className="truncate max-w-[200px]">{src.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Message Action Row */}
                          <div className="flex flex-wrap items-center gap-1 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg.id, msg.content)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
                            >
                              {copiedId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleToggleSpeak(msg)}
                              disabled={ttsLoadingId === msg.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {ttsLoadingId === msg.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                              ) : speakingMessageId === msg.id ? (
                                <Square className="w-3.5 h-3.5 text-rose-400" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {ttsLoadingId === msg.id
                                  ? 'Preparing...'
                                  : speakingMessageId === msg.id
                                    ? 'Stop Audio'
                                    : 'Listen'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleRegenerate(idx)}
                              disabled={isStreaming}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer disabled:opacity-40"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Regenerate</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void sendMessage(
                                  'Can you explain that previous step more simply with a concrete everyday analogy?'
                                )
                              }
                              disabled={isStreaming}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer disabled:opacity-40"
                            >
                              <Lightbulb className="w-3.5 h-3.5" />
                              <span>Explain Simpler</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Live Streaming Assistant Response */}
                  {isStreaming && (
                    <div className="w-full space-y-2">
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-display font-semibold text-sky-400">SPARK</span>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                        <span>Thinking...</span>
                      </div>
                      {streamingContent && <MathMarkdown content={streamingContent} />}
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Composer Area */}
            <div className="px-4 sm:px-6 pb-4 pt-2 shrink-0">
              {chatError && (
                <div className="max-w-3xl mx-auto mb-2.5 flex items-center justify-between gap-3 p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-sm">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                    <span>{chatError}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {messages.some((m) => m.role === 'user') && (
                      <button
                        type="button"
                        onClick={() => {
                          const lastUserIdx = [...messages]
                            .reverse()
                            .findIndex((m) => m.role === 'user');
                          if (lastUserIdx !== -1) {
                            const actualIdx = messages.length - 1 - lastUserIdx;
                            void handleRegenerate(actualIdx + 1);
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-rose-900/70 hover:bg-rose-800 text-xs font-medium text-white cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setChatError(null)}
                      className="p-1 rounded-lg text-rose-300 hover:text-white cursor-pointer"
                      aria-label="Dismiss error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
              <div className="max-w-3xl mx-auto rounded-2xl border border-slate-800 bg-[#0E1422] shadow-xl p-3 space-y-2.5">
                {/* Attachment Preview */}
                {attachment && (
                  <div className="flex items-center justify-between gap-3 p-2 rounded-xl bg-[#090D16] border border-slate-800">
                    <div className="flex items-center gap-3 min-w-0">
                      {attachment.kind === 'video' ? (
                        <video
                          src={attachment.dataUrl}
                          className="w-14 h-10 rounded-lg object-cover bg-black shrink-0"
                        />
                      ) : (
                        <img
                          src={attachment.dataUrl}
                          alt={attachment.name}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-200 truncate">
                          {attachment.name}
                        </div>
                        <div className="text-[11px] text-sky-400">
                          Will analyze with Gemini Multimodal
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 cursor-pointer"
                      aria-label="Remove attachment"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Multiline Input */}
                <textarea
                  ref={textareaRef}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    isTranscribing
                      ? 'Transcribing your voice...'
                      : 'Ask a question, paste code, or upload a photo of your homework...'
                  }
                  rows={1}
                  disabled={isStreaming}
                  className="w-full resize-none bg-transparent px-1.5 py-1 text-[15px] text-slate-100 placeholder:text-slate-500 focus:outline-none max-h-44"
                />

                {/* Composer Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,video/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800/80 transition-colors cursor-pointer whitespace-nowrap"
                      title="Upload photo or video"
                    >
                      <ImagePlus className="w-4 h-4 text-sky-400" />
                      <span className="hidden sm:inline">Photo / Video</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCameraModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800/80 transition-colors cursor-pointer whitespace-nowrap"
                      title="Take a photo with camera"
                    >
                      <Camera className="w-4 h-4 text-sky-400" />
                      <span className="hidden md:inline">Camera</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void toggleRecording()}
                      disabled={isTranscribing}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
                        isRecording
                          ? 'bg-rose-600/20 text-rose-300 border border-rose-500/50'
                          : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/80'
                      }`}
                      title="Speak question to transcribe"
                    >
                      {isTranscribing ? (
                        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      ) : isRecording ? (
                        <Square className="w-3.5 h-3.5 text-rose-400" />
                      ) : (
                        <Mic className="w-4 h-4 text-emerald-400" />
                      )}
                      <span className="hidden sm:inline">
                        {isTranscribing ? 'Transcribing...' : isRecording ? 'Stop Mic' : 'Dictate'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUseSearch((s) => !s)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
                        useSearch
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
                      }`}
                      title="Ground answer with Google Search"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Web Search</span>
                    </button>
                  </div>

                  {/* Right Side: Reasoning Mode & Send */}
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5">
                      {[
                        { id: 'fast' as const, label: 'Fast', icon: Zap },
                        { id: 'balanced' as const, label: 'Standard', icon: Sparkles },
                        { id: 'complex' as const, label: 'STEM', icon: Cpu },
                        { id: 'deep' as const, label: 'Deep', icon: Brain },
                      ].map((m) => {
                        const Icon = m.icon;
                        const active = preferredModel === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => void handleUpdatePreferences({ preferredModel: m.id })}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-slate-800 text-sky-300'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                            title={`Switch mode to ${m.label}`}
                          >
                            <Icon className="w-3 h-3" />
                            <span className="hidden md:inline">{m.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={() => abortControllerRef.current?.abort()}
                        className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer"
                        aria-label="Stop generating"
                      >
                        <Square className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void sendMessage()}
                        disabled={!inputText.trim() && !attachment}
                        className="p-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-35 text-white transition-colors cursor-pointer"
                        aria-label="Send message"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </main>
        )}
      </div>

      {/* Modals */}
      <LiveVoiceModal
        isOpen={liveVoiceOpen}
        subject={activeSubject}
        voicePersona={voicePersona}
        onClose={() => setLiveVoiceOpen(false)}
        onSaveTranscript={(transcriptText) => {
          setActiveView('chat');
          void sendMessage(
            `Here is a transcript of our live voice study session—please summarize key takeaways and give me 2 quick practice questions:\n\n${transcriptText}`
          );
        }}
      />

      <VisualStudioModal
        isOpen={visualStudioOpen}
        onClose={() => setVisualStudioOpen(false)}
        onSendToChat={({ url, kind, prompt }) => {
          setActiveView('chat');
          setAttachment({
            name: `spark-studio-${kind}.${kind === 'video' ? 'mp4' : 'png'}`,
            mimeType: kind === 'video' ? 'video/mp4' : 'image/png',
            dataUrl: url,
            kind,
          });
          setInputText(`Walk me through this visual: ${prompt}`);
        }}
      />

      <CameraCaptureModal
        isOpen={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(dataUrl) => {
          setAttachment({
            name: `camera-note-${Date.now()}.jpg`,
            mimeType: 'image/jpeg',
            dataUrl,
            kind: 'image',
          });
        }}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        preferredModel={preferredModel}
        targetGradeLevel={targetGradeLevel}
        voicePersona={voicePersona}
        isCloudSynced={Boolean(user)}
        userEmail={user?.email}
        onUpdatePreferences={(u) => void handleUpdatePreferences(u)}
      />
    </div>
  );
}
