import type { AcademicSubject, GroundingSource, LessonPath, TutorModelMode } from '../types.ts';

export async function checkBackendHealth(): Promise<{ status: string; geminiConfigured: boolean }> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Backend server is unreachable.');
  return res.json();
}

export interface StreamChatParams {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  modelMode: TutorModelMode;
  subject: AcademicSubject;
  gradeLevel: string;
  useSearch: boolean;
  attachment?: {
    mimeType: string;
    data: string;
    kind: 'image' | 'video';
  };
  signal?: AbortSignal;
  onMeta?: (model: string) => void;
  onTool?: (tool: { name: string; expression: string; outcome: { ok: boolean; result?: number; error?: string } }) => void;
  onDelta: (textChunk: string) => void;
  onDone: (sources: GroundingSource[]) => void;
}

export async function streamChatResponse(params: StreamChatParams): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      messages: params.messages,
      modelMode: params.modelMode,
      subject: params.subject,
      gradeLevel: params.gradeLevel,
      useSearch: params.useSearch,
      attachment: params.attachment,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming response body unavailable.');

  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const dataLine = block
      .split('\n')
      .find((l) => l.startsWith('data: '));
    if (!dataLine) return;

    const jsonStr = dataLine.slice(6);
    const evt = JSON.parse(jsonStr) as {
      type: 'meta' | 'tool' | 'delta' | 'done' | 'error';
      model?: string;
      name?: string;
      expression?: string;
      outcome?: { ok: boolean; result?: number; error?: string };
      text?: string;
      sources?: GroundingSource[];
      error?: string;
    };

    if (evt.type === 'meta' && evt.model) {
      params.onMeta?.(evt.model);
    } else if (evt.type === 'tool' && evt.name && evt.expression && evt.outcome) {
      params.onTool?.({
        name: evt.name,
        expression: evt.expression,
        outcome: evt.outcome,
      });
    } else if (evt.type === 'delta' && evt.text) {
      params.onDelta(evt.text);
    } else if (evt.type === 'done') {
      params.onDone(evt.sources || []);
    } else if (evt.type === 'error') {
      throw new Error(evt.error || 'An error occurred during generation.');
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      processBlock(block);
    }
  }

  if (buffer.trim()) {
    processBlock(buffer.trim());
  }
}

export async function generateSpeech(params: {
  text: string;
  voice?: string;
  style?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to generate speech.');
  return data;
}

export async function transcribeAudio(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<{ text: string }> {
  const res = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to transcribe audio.');
  return data;
}

export async function generateOrEditImage(params: {
  prompt: string;
  sourceImageBase64?: string;
  sourceMimeType?: string;
  mode: 'create' | 'edit' | 'high-res';
  imageSize?: '1K' | '2K' | '4K';
  aspectRatio?: '1:1' | '16:9' | '4:3' | '3:4' | '9:16';
}): Promise<{ imageUrl: string; caption?: string; modelUsed: string }> {
  const res = await fetch('/api/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to generate image.');
  return data;
}

export async function generateEducationalVideo(params: {
  prompt: string;
  imageBase64?: string;
  imageMimeType?: string;
  aspectRatio: '16:9' | '9:16';
  duration?: string;
}): Promise<{ videoUrl: string; mimeType: string; modelUsed: string }> {
  const res = await fetch('/api/videos/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to generate video.');
  return data;
}

export async function generateLessonPath(params: {
  topic: string;
  subject: AcademicSubject;
  gradeLevel: string;
}): Promise<Pick<LessonPath, 'title' | 'description' | 'difficulty' | 'modules'>> {
  const res = await fetch('/api/lessons/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to generate lesson path.');
  return data;
}

export async function checkPracticeAnswer(params: {
  question: string;
  expectedAnswer: string;
  studentAnswer: string;
}): Promise<{ isCorrect: boolean; feedback: string }> {
  const res = await fetch('/api/practice/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to check answer.');
  return data;
}
