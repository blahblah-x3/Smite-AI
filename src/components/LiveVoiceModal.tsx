import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  X,
  MessageSquarePlus,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { AcademicSubject } from '../types.ts';

interface LiveVoiceModalProps {
  isOpen: boolean;
  subject: AcademicSubject;
  voicePersona: string;
  onClose: () => void;
  onSaveTranscript?: (transcriptText: string) => void;
}

interface TranscriptLine {
  id: string;
  speaker: 'You' | 'SPARK';
  text: string;
}

function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({
  isOpen,
  subject,
  voicePersona,
  onClose,
  onSaveTranscript,
}) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [pendingUser, setPendingUser] = useState('');
  const [pendingAssistant, setPendingAssistant] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef(false);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camIntervalRef = useRef<number | null>(null);
  const pendingUserRef = useRef('');
  const pendingAssistantRef = useRef('');

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const stopAllAudioPlayback = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const cleanupSession = () => {
    if (camIntervalRef.current !== null) {
      window.clearInterval(camIntervalRef.current);
      camIntervalRef.current = null;
    }
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    stopAllAudioPlayback();
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setIsCameraOn(false);
    setMicLevel(0);
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupSession();
      setStatus('idle');
      setErrorMsg(null);
      return;
    }

    let cancelled = false;

    const startSession = async () => {
      setStatus('connecting');
      setErrorMsg(null);
      setLines([]);
      pendingUserRef.current = '';
      pendingAssistantRef.current = '';
      setPendingUser('');
      setPendingAssistant('');

      try {
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          micStream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = micStream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws/live?voice=${encodeURIComponent(voicePersona)}&subject=${encodeURIComponent(subject)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          if (cancelled) return;
          const msg = JSON.parse(event.data) as {
            type: string;
            data?: string;
            text?: string;
            error?: string;
          };

          if (msg.type === 'ready') {
            setStatus('live');
            const source = inputCtx.createMediaStreamSource(micStream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const channel = e.inputBuffer.getChannelData(0);

              // Measure real RMS level for mic meter
              let sumSq = 0;
              for (let i = 0; i < channel.length; i++) {
                sumSq += channel[i] * channel[i];
              }
              const rms = Math.sqrt(sumSq / channel.length);
              setMicLevel(isMutedRef.current ? 0 : Math.min(1, rms * 6));

              if (isMutedRef.current) return;
              const base64Audio = float32ToBase64Pcm16(channel);
              ws.send(JSON.stringify({ audio: base64Audio }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
          } else if (msg.type === 'audio' && msg.data) {
            const floatSamples = base64Pcm16ToFloat32(msg.data);
            const buffer = outputCtx.createBuffer(1, floatSamples.length, 24000);
            buffer.copyToChannel(new Float32Array(floatSamples), 0);

            const srcNode = outputCtx.createBufferSource();
            srcNode.buffer = buffer;
            srcNode.connect(outputCtx.destination);

            const startAt = Math.max(outputCtx.currentTime, nextStartTimeRef.current);
            srcNode.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;

            activeSourcesRef.current.add(srcNode);
            srcNode.onended = () => {
              activeSourcesRef.current.delete(srcNode);
            };
          } else if (msg.type === 'interrupted') {
            stopAllAudioPlayback();
          } else if (msg.type === 'inputTranscript' && msg.text) {
            pendingUserRef.current += msg.text;
            setPendingUser(pendingUserRef.current);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            pendingAssistantRef.current += msg.text;
            setPendingAssistant(pendingAssistantRef.current);
          } else if (msg.type === 'turnComplete') {
            const committed: TranscriptLine[] = [];
            if (pendingUserRef.current.trim()) {
              committed.push({
                id: `u_${Date.now()}_${Math.random()}`,
                speaker: 'You',
                text: pendingUserRef.current.trim(),
              });
            }
            if (pendingAssistantRef.current.trim()) {
              committed.push({
                id: `a_${Date.now()}_${Math.random()}`,
                speaker: 'SPARK',
                text: pendingAssistantRef.current.trim(),
              });
            }
            if (committed.length > 0) {
              setLines((prev) => [...prev, ...committed]);
            }
            pendingUserRef.current = '';
            pendingAssistantRef.current = '';
            setPendingUser('');
            setPendingAssistant('');
          } else if (msg.type === 'error') {
            setStatus('error');
            setErrorMsg(msg.error || 'Voice connection error.');
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setStatus('error');
            setErrorMsg('WebSocket connection to voice tutor failed.');
          }
        };

        ws.onclose = () => {
          if (!cancelled) {
            setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
          }
        };
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Microphone access is required for live voice tutoring.'
          );
        }
      }
    };

    void startSession();

    return () => {
      cancelled = true;
      cleanupSession();
    };
  }, [isOpen, subject, voicePersona]);

  const toggleCamera = async () => {
    if (isCameraOn) {
      if (camIntervalRef.current !== null) {
        window.clearInterval(camIntervalRef.current);
        camIntervalRef.current = null;
      }
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
      setIsCameraOn(false);
      return;
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      camStreamRef.current = camStream;
      setIsCameraOn(true);

      setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = camStream;
          void videoElRef.current.play();
        }
      }, 50);

      const canvas = document.createElement('canvas');
      camIntervalRef.current = window.setInterval(() => {
        const videoEl = videoElRef.current;
        const ws = wsRef.current;
        if (!videoEl || !ws || ws.readyState !== WebSocket.OPEN || videoEl.videoWidth === 0) return;

        canvas.width = 640;
        canvas.height = Math.round((videoEl.videoHeight / videoEl.videoWidth) * 640) || 480;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
        const base64 = dataUrl.split(',')[1];
        ws.send(JSON.stringify({ video: base64, mimeType: 'image/jpeg' }));
      }, 1200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access camera.');
    }
  };

  const handleSaveToChat = () => {
    const allLines = [
      ...lines,
      ...(pendingUser.trim() ? [{ id: 'pu', speaker: 'You' as const, text: pendingUser.trim() }] : []),
      ...(pendingAssistant.trim()
        ? [{ id: 'pa', speaker: 'SPARK' as const, text: pendingAssistant.trim() }]
        : []),
    ];
    if (allLines.length > 0 && onSaveTranscript) {
      const formatted = allLines.map((l) => `**${l.speaker}:** ${l.text}`).join('\n\n');
      onSaveTranscript(formatted);
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live Voice Study Session"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#0E1422] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Live Voice Tutoring
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {subject} · Voice: {voicePersona} · Real-time audio
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Close live voice session"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stage */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
              <div className="flex-1">{errorMsg}</div>
            </div>
          )}

          {/* Audio / Video Presence */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center rounded-xl border border-slate-800/80 bg-[#0A0F1A] p-4">
            <div className="flex items-center gap-4">
              <div className="relative w-14 h-14 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center shrink-0">
                {status === 'connecting' ? (
                  <Loader2 className="w-6 h-6 text-sky-400 animate-spin" />
                ) : (
                  <Volume2 className="w-6 h-6 text-sky-400" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-100">
                  {status === 'connecting' && 'Connecting to SPARK Live...'}
                  {status === 'live' && (isMuted ? 'Microphone muted' : 'Listening — speak naturally')}
                  {status === 'error' && 'Session paused'}
                  {status === 'idle' && 'Disconnected'}
                </div>
                <div className="mt-2 h-1.5 w-40 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-transform duration-75 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.04, micLevel)})` }}
                  />
                </div>
              </div>
            </div>

            {isCameraOn ? (
              <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-black aspect-video">
                <video
                  ref={videoElRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="text-xs text-slate-400 leading-relaxed">
                Turn on your camera if you want to hold up handwritten equations, diagrams, or textbook pages while talking.
              </div>
            )}
          </div>

          {/* Live Transcript */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0B101B] p-4 min-h-[180px] max-h-[280px] overflow-y-auto space-y-3">
            {lines.length === 0 && !pendingUser && !pendingAssistant ? (
              <p className="text-sm text-slate-500 text-center py-8">
                Ask a question aloud—for example, “Walk me through why the chain rule works” or “Help me check my integration step.”
              </p>
            ) : (
              <>
                {lines.map((line) => (
                  <div key={line.id} className="text-sm leading-relaxed">
                    <span
                      className={`font-semibold mr-2 ${
                        line.speaker === 'You' ? 'text-sky-300' : 'text-emerald-300'
                      }`}
                    >
                      {line.speaker}:
                    </span>
                    <span className="text-slate-200">{line.text}</span>
                  </div>
                ))}
                {pendingUser && (
                  <div className="text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold mr-2 text-sky-300">You:</span>
                    <span>{pendingUser}</span>
                  </div>
                )}
                {pendingAssistant && (
                  <div className="text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold mr-2 text-emerald-300">SPARK:</span>
                    <span>{pendingAssistant}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-t border-slate-800/80 bg-[#0A0F1A]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              disabled={status !== 'live'}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                isMuted
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isMuted ? 'Unmute' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              disabled={status !== 'live'}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 ${
                isCameraOn
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {isCameraOn ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              <span>{isCameraOn ? 'Stop Camera' : 'Share Camera'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onSaveTranscript && (lines.length > 0 || pendingAssistant.trim()) && (
              <button
                type="button"
                onClick={handleSaveToChat}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Save Notes to Chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End Session</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
