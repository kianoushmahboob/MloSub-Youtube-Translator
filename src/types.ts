export type SubtitleMode = 'translated' | 'bilingual' | 'original';
export type SubtitleScale = 'sm' | 'md' | 'lg';
export type TranslationTone = 'natural' | 'concise' | 'literal';
export type ProcessingMode = 'auto' | 'captions' | 'audio';
export type SubtitleSource = 'captions' | 'captions-asr' | 'audio-ai' | 'uploaded-audio' | 'manual';
export type AppView = 'studio' | 'library' | 'glossary';

export interface SubtitleCue {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  originalText: string;
  translatedText: string;
}

export interface TranslationSession {
  id: string;
  title: string;
  youtubeUrl: string;
  youtubeId: string | null;
  sourceText: string;
  sourceLang: string;
  detectedSourceLang?: string;
  targetLang: string;
  tone: TranslationTone;
  subtitleSource?: SubtitleSource;
  cues: SubtitleCue[];
  createdAt: number;
  updatedAt: number;
  driveFileId?: string;
}

export interface GlossaryEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  targetLang: string;
  createdAt: number;
}

export interface UserPreferences {
  defaultTargetLang: string;
  subtitleMode: SubtitleMode;
  subtitleScale: SubtitleScale;
  playbackRate: number;
  processingMode: ProcessingMode;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  dir?: 'ltr' | 'rtl';
}

export interface SampleTranscript {
  id: string;
  title: string;
  sourceLang: string;
  defaultTarget: string;
  rawText: string;
}
