import React, { useState } from 'react';
import confetti from 'canvas-confetti';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Compass,
  Loader2,
  MessageSquare,
  Plus,
  Trash2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { AcademicSubject, LessonPath } from '../types.ts';
import { checkPracticeAnswer, generateLessonPath } from '../services/api.ts';
import { generateSafeId } from '../services/firebase.ts';
import { MathMarkdown } from './MathMarkdown.tsx';

interface LessonPathPanelProps {
  paths: LessonPath[];
  activeSubject: AcademicSubject;
  gradeLevel: string;
  userId: string;
  onSavePath: (path: LessonPath) => Promise<void>;
  onDeletePath: (pathId: string) => Promise<void>;
  onStartModuleChat: (subject: AcademicSubject, prompt: string, title: string) => void;
}

const SUBJECTS: AcademicSubject[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
  'Humanities',
  'General',
];

export const LessonPathPanel: React.FC<LessonPathPanelProps> = ({
  paths,
  activeSubject,
  gradeLevel,
  userId,
  onSavePath,
  onDeletePath,
  onStartModuleChat,
}) => {
  const [topic, setTopic] = useState('');
  const [subject, setSubject] = useState<AcademicSubject>(
    activeSubject === 'General' ? 'Mathematics' : activeSubject
  );
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(paths[0]?.id ?? null);
  const [expandedModuleId, setExpandedModuleId] = useState<string | null>(null);

  // Practice check state per module
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<
    Record<string, { isCorrect: boolean; feedback: string }>
  >({});

  const selectedPath = paths.find((p) => p.id === selectedPathId) ?? paths[0] ?? null;

  const handleCreatePath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || isCreating) return;
    setIsCreating(true);
    setError(null);

    try {
      const generated = await generateLessonPath({
        topic: topic.trim(),
        subject,
        gradeLevel,
      });

      const now = new Date().toISOString();
      const newPath: LessonPath = {
        id: generateSafeId('path'),
        userId,
        title: generated.title,
        subject,
        description: generated.description,
        difficulty: generated.difficulty,
        totalModules: generated.modules.length,
        completedModules: 0,
        modules: generated.modules.map((m, idx) => ({
          ...m,
          id: m.id || `mod_${idx + 1}`,
          completed: false,
        })),
        createdAt: now,
        updatedAt: now,
      };

      await onSavePath(newPath);
      setSelectedPathId(newPath.id);
      setExpandedModuleId(newPath.modules[0]?.id ?? null);
      setTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create lesson path.');
    } finally {
      setIsCreating(false);
    }
  };

  const toggleModuleComplete = async (path: LessonPath, moduleId: string) => {
    const updatedModules = path.modules.map((m) =>
      m.id === moduleId ? { ...m, completed: !m.completed } : m
    );
    const completedCount = updatedModules.filter((m) => m.completed).length;
    const updatedPath: LessonPath = {
      ...path,
      modules: updatedModules,
      completedModules: completedCount,
      updatedAt: new Date().toISOString(),
    };
    await onSavePath(updatedPath);

    if (completedCount === updatedPath.totalModules && updatedPath.totalModules > 0) {
      try {
        confetti({ particleCount: 55, spread: 60, origin: { y: 0.7 } });
      } catch {
        // ignore if canvas-confetti unavailable
      }
    }
  };

  const handleCheckPractice = async (
    moduleId: string,
    question: string,
    expectedAnswer: string
  ) => {
    const studentAnswer = answers[moduleId]?.trim();
    if (!studentAnswer || checkingId) return;

    setCheckingId(moduleId);
    try {
      const res = await checkPracticeAnswer({
        question,
        expectedAnswer,
        studentAnswer,
      });
      setFeedbackMap((prev) => ({ ...prev, [moduleId]: res }));
    } catch (err) {
      setFeedbackMap((prev) => ({
        ...prev,
        [moduleId]: {
          isCorrect: false,
          feedback: err instanceof Error ? err.message : 'Could not check answer right now.',
        },
      }));
    } finally {
      setCheckingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
      {/* Header + Generator */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0E1422] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-100">
              Personalized Lesson Paths
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Build a step-by-step study track tailored to your level, with quick practice checks and tutor guidance.
            </p>
          </div>
          <div className="text-xs text-slate-400">
            Level: <span className="text-slate-200 font-medium">{gradeLevel}</span>
          </div>
        </div>

        <form onSubmit={handleCreatePath} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What do you want to master? (e.g., Stoichiometry, Chain Rule, Recursion)"
              className="w-full rounded-xl border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value as AcademicSubject)}
              className="w-full rounded-xl border border-slate-800 bg-[#090D16] px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-sky-500/70"
            >
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={!topic.trim() || isCreating}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              {isCreating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Building Path...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Create Path</span>
                </>
              )}
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Saved Paths Selector + Detail */}
      {paths.length === 0 ? (
        <div className="rounded-2xl border border-slate-800/70 bg-[#0B101B] p-10 text-center space-y-3">
          <Compass className="w-8 h-8 text-sky-400/80 mx-auto" />
          <h2 className="font-display text-lg font-medium text-slate-200">
            No lesson paths yet
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Enter any concept above—like “Newton’s Second Law”, “Quadratic Equations”, or “Cellular Respiration”—to generate a 4-stage interactive path.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Path List */}
          <div className="lg:col-span-4 space-y-2.5">
            {paths.map((p) => {
              const isActive = selectedPath?.id === p.id;
              const pct = p.totalModules > 0 ? Math.round((p.completedModules / p.totalModules) * 100) : 0;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isActive
                      ? 'border-sky-500/60 bg-[#11192A]'
                      : 'border-slate-800/80 bg-[#0B101B] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPathId(p.id)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="font-medium text-sm text-slate-100 truncate">
                        {p.title}
                      </div>
                      <div className="text-xs text-slate-400 mt-1 flex items-center gap-1.5 tabular-nums">
                        <span>{p.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {p.completedModules}/{p.totalModules} steps
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{pct}%</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeletePath(p.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800/70 transition-colors cursor-pointer"
                      aria-label={`Delete ${p.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="mt-2.5 h-1 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Active Path Modules */}
          {selectedPath && (
            <div className="lg:col-span-8 rounded-2xl border border-slate-800/80 bg-[#0E1422] p-5 space-y-5">
              <div className="border-b border-slate-800/80 pb-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                  <span>{selectedPath.subject}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedPath.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {selectedPath.completedModules} of {selectedPath.totalModules} completed
                  </span>
                </div>
                <h2 className="font-display text-xl font-semibold text-slate-100">
                  {selectedPath.title}
                </h2>
                {selectedPath.description && (
                  <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                    {selectedPath.description}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                {selectedPath.modules.map((mod, idx) => {
                  const isOpen = expandedModuleId === mod.id || (expandedModuleId === null && idx === 0);
                  const fb = feedbackMap[mod.id];
                  return (
                    <div
                      key={mod.id}
                      className="rounded-xl border border-slate-800/90 bg-[#0A0F1A] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => void toggleModuleComplete(selectedPath, mod.id)}
                            className="text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                            aria-label={mod.completed ? 'Mark step incomplete' : 'Mark step complete'}
                          >
                            {mod.completed ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                            ) : (
                              <Circle className="w-5 h-5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedModuleId(isOpen ? '' : mod.id)}
                            className="text-left min-w-0 cursor-pointer"
                          >
                            <div className="text-sm font-medium text-slate-100">
                              {String(idx + 1).padStart(2, '0')}. {mod.title}
                            </div>
                            <div className="text-xs text-slate-400 tabular-nums">
                              ~{mod.estimatedMinutes} min
                            </div>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedModuleId(isOpen ? '' : mod.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={isOpen ? 'Collapse step' : 'Expand step'}
                        >
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-800/70 space-y-4">
                          <div>
                            <div className="text-xs font-medium text-sky-400 mb-1">Core Idea</div>
                            <MathMarkdown content={mod.coreIdea} />
                          </div>

                          <div className="rounded-xl bg-[#0D1320] border border-slate-800/80 p-3.5">
                            <div className="text-xs font-medium text-slate-400 mb-1">
                              Worked Example
                            </div>
                            <MathMarkdown content={mod.example} />
                          </div>

                          {/* Practice Check */}
                          <div className="rounded-xl border border-slate-800 bg-[#0B101B] p-3.5 space-y-2.5">
                            <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                              <span>Quick Check</span>
                            </div>
                            <MathMarkdown content={mod.checkQuestion} />
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={answers[mod.id] || ''}
                                onChange={(e) =>
                                  setAnswers((prev) => ({ ...prev, [mod.id]: e.target.value }))
                                }
                                placeholder="Type your answer..."
                                className="flex-1 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
                              />
                              <button
                                type="button"
                                disabled={!answers[mod.id]?.trim() || checkingId === mod.id}
                                onClick={() =>
                                  void handleCheckPractice(
                                    mod.id,
                                    mod.checkQuestion,
                                    mod.checkAnswer
                                  )
                                }
                                className="px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                {checkingId === mod.id ? 'Checking...' : 'Check Answer'}
                              </button>
                            </div>
                            {fb && (
                              <div
                                className={`p-3 rounded-lg text-xs leading-relaxed border ${
                                  fb.isCorrect
                                    ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                                    : 'bg-amber-950/40 border-amber-800/60 text-amber-200'
                                }`}
                              >
                                <span className="font-semibold mr-1.5">
                                  {fb.isCorrect ? 'Correct:' : 'Let’s refine:'}
                                </span>
                                {fb.feedback}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                onStartModuleChat(
                                  selectedPath.subject,
                                  mod.tutorPrompt,
                                  `${selectedPath.title}: ${mod.title}`
                                )
                              }
                              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>Practice with SPARK Tutor</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void toggleModuleComplete(selectedPath, mod.id)}
                              className="px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {mod.completed ? 'Completed' : 'Mark Complete'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
