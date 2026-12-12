export type TutorModelMode = 'fast' | 'balanced' | 'complex' | 'deep';

export type AcademicSubject =
  | 'General'
  | 'Mathematics'
  | 'Physics'
  | 'Chemistry'
  | 'Biology'
  | 'Computer Science'
  | 'Humanities';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  dataUrl: string;
  kind: 'image' | 'video';
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  groundingSources?: GroundingSource[];
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  toolVerification?: {
    expression: string;
    result?: number;
    error?: string;
  };
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  subject: AcademicSubject;
  modelPreference: TutorModelMode;
  createdAt: string;
  updatedAt: string;
}

export interface LessonModule {
  id: string;
  title: string;
  estimatedMinutes: number;
  coreIdea: string;
  example: string;
  tutorPrompt: string;
  checkQuestion: string;
  checkAnswer: string;
  completed?: boolean;
}

export interface LessonPath {
  id: string;
  userId: string;
  title: string;
  subject: AcademicSubject;
  description: string;
  difficulty: string;
  totalModules: number;
  completedModules: number;
  modules: LessonModule[];
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  userId: string;
  email?: string;
  displayName: string;
  preferredModel: TutorModelMode;
  targetGradeLevel: string;
  voicePersona: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
  createdAt: string;
  updatedAt: string;
}
