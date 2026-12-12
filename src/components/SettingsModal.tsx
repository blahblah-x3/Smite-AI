import React from 'react';
import { X, ShieldCheck, HardDrive, Cloud } from 'lucide-react';
import type { TutorModelMode } from '../types.ts';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferredModel: TutorModelMode;
  targetGradeLevel: string;
  voicePersona: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
  isCloudSynced: boolean;
  userEmail?: string | null;
  onUpdatePreferences: (updates: {
    preferredModel?: TutorModelMode;
    targetGradeLevel?: string;
    voicePersona?: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
  }) => void;
}

const GRADE_LEVELS = [
  'Middle School',
  'High School',
  'AP / IB / Exam Prep',
  'High School / University',
  'Undergraduate STEM',
  'Self-Paced Adult Learner',
];

const VOICE_OPTIONS: Array<{
  id: 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
  desc: string;
}> = [
  { id: 'Zephyr', desc: 'Calm, articulate study coach' },
  { id: 'Kore', desc: 'Warm, clear academic mentor' },
  { id: 'Puck', desc: 'Energetic, upbeat explainer' },
  { id: 'Charon', desc: 'Measured, lecture-style tone' },
  { id: 'Fenrir', desc: 'Steady, focused problem solver' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  preferredModel,
  targetGradeLevel,
  voicePersona,
  isCloudSynced,
  userEmail,
  onUpdatePreferences,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="SPARK Settings"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0E1422] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Learning Preferences
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Study Level */}
          <div>
            <label
              htmlFor="grade-level-select"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Target Learner Level
            </label>
            <select
              id="grade-level-select"
              value={targetGradeLevel}
              onChange={(e) => onUpdatePreferences({ targetGradeLevel: e.target.value })}
              className="w-full rounded-xl border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500/70"
            >
              {GRADE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          {/* Reasoning Mode */}
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">
              Default Reasoning Depth
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  id: 'fast' as const,
                  label: 'Fast',
                  sub: 'Low-latency quick checks (Flash-Lite)',
                },
                {
                  id: 'balanced' as const,
                  label: 'Balanced',
                  sub: 'Everyday tutoring & search (4 Hydrogen / Flash)',
                },
                {
                  id: 'complex' as const,
                  label: 'Complex & Visual',
                  sub: 'Photo, video & multi-step STEM (4 Hydrogen)',
                },
                {
                  id: 'deep' as const,
                  label: 'Deep Thinking',
                  sub: 'High thinking proofs & derivations (4 Carbon / Thinking)',
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdatePreferences({ preferredModel: m.id })}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    preferredModel === m.id
                      ? 'border-sky-500/70 bg-sky-500/10'
                      : 'border-slate-800 bg-[#090D16] hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-medium text-slate-100">{m.label}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{m.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Voice Persona */}
          <div>
            <label
              htmlFor="voice-persona-select"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Tutor Voice Persona (Read Aloud & Live Voice)
            </label>
            <select
              id="voice-persona-select"
              value={voicePersona}
              onChange={(e) =>
                onUpdatePreferences({
                  voicePersona: e.target.value as 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir',
                })
              }
              className="w-full rounded-xl border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500/70"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id} — {v.desc}
                </option>
              ))}
            </select>
          </div>

          {/* Honest Storage & Privacy Disclosure */}
          <div className="rounded-xl border border-slate-800/80 bg-[#0A0F1A] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
              {isCloudSynced ? (
                <Cloud className="w-4 h-4 text-emerald-400" />
              ) : (
                <HardDrive className="w-4 h-4 text-sky-400" />
              )}
              <span>
                {isCloudSynced
                  ? `Cloud Synced via Firebase (${userEmail || 'Signed in'})`
                  : 'Local Browser Storage (Not Cloud-Synced)'}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {isCloudSynced
                ? 'Your conversations, messages, lesson paths, and preferences are saved securely to your private Firestore workspace and accessible across reloads.'
                : 'You are currently using local browser storage on this device. Sign in with Google in the sidebar to persist conversations and lesson paths to Firestore.'}
            </p>
            <div className="flex items-center gap-2 pt-1 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                Gemini requests are routed server-side; uploaded photos, audio, and videos are processed per request without exposing credentials.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
