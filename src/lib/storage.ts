import type { GlossaryEntry, TranslationSession, UserPreferences } from '../types';
import { DEFAULT_PREFERENCES } from './constants';

const SESSIONS_KEY = 'mlosub_sessions_v1';
const LEGACY_SESSIONS_KEY = 'voxsub_sessions_v1';
const GLOSSARY_KEY = 'mlosub_glossary_v1';
const LEGACY_GLOSSARY_KEY = 'voxsub_glossary_v1';
const PREFS_KEY = 'mlosub_prefs_v1';
const LEGACY_PREFS_KEY = 'voxsub_prefs_v1';

export function loadLocalSessions(): TranslationSession[] {
  try {
    const raw =
      localStorage.getItem(SESSIONS_KEY) ?? localStorage.getItem(LEGACY_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSessions(sessions: TranslationSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, 60)));
  } catch {
    // Ignore storage quota issues safely
  }
}

export function loadLocalGlossary(): GlossaryEntry[] {
  try {
    const raw =
      localStorage.getItem(GLOSSARY_KEY) ?? localStorage.getItem(LEGACY_GLOSSARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalGlossary(entries: GlossaryEntry[]): void {
  try {
    localStorage.setItem(GLOSSARY_KEY, JSON.stringify(entries.slice(0, 200)));
  } catch {
    // Ignore storage quota issues safely
  }
}

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY) ?? localStorage.getItem(LEGACY_PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues safely
  }
}
