import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Loader2, Link2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { ConfirmDialog } from './components/ConfirmDialog';
import { GlossaryView } from './components/GlossaryView';
import { LibraryView } from './components/LibraryView';
import { TopBar } from './components/TopBar';
import { TranscriptPane } from './components/TranscriptPane';
import { VideoStage } from './components/VideoStage';
import { googleSignIn, initAuth, logout } from './lib/firebaseAuth';
import {
  clearDriveCache,
  deleteSessionFromDrive,
  DriveAuthError,
  ensureAppFolder,
  getAppFolderUrl,
  listDriveSessions,
  loadGlossaryFromDrive,
  saveGlossaryToDrive,
  saveSessionToDrive,
} from './lib/googleDrive';
import { LANGUAGES, SAMPLE_TRANSCRIPTS } from './lib/constants';
import {
  loadLocalGlossary,
  loadLocalSessions,
  loadPreferences,
  saveLocalGlossary,
  saveLocalSessions,
  savePreferences,
} from './lib/storage';
import { extractYouTubeId, parseTranscript } from './lib/subtitles';
import type {
  AppView,
  GlossaryEntry,
  ProcessingMode,
  SubtitleCue,
  SubtitleSource,
  TranslationSession,
  TranslationTone,
  UserPreferences,
} from './types';

function createSessionId(): string {
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const CHUNK_SIZE = 40;
const MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function mergeSessions(
  localList: TranslationSession[],
  driveList: TranslationSession[]
): TranslationSession[] {
  const byId = new Map<string, TranslationSession>();
  for (const s of localList) {
    byId.set(s.id, s);
  }
  for (const d of driveList) {
    byId.set(d.id, d);
  }
  return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  action: () => Promise<void>;
}

export default function App() {
  // Optional Google Account & Drive state (app works fully without signing in!)
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [driveFolderId, setDriveFolderId] = useState<string | null>(null);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [isSavingDrive, setIsSavingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<AppView>('studio');
  const [paneTab, setPaneTab] = useState<'subtitles' | 'fallback'>('subtitles');
  const [isPanelOpen, setIsPanelOpen] = useState(true);

  // Local-first state persisted in browser localStorage
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [sessions, setSessions] = useState<TranslationSession[]>(() => loadLocalSessions());
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => loadLocalGlossary());
  const [glossaryFileId, setGlossaryFileId] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Active working session state
  const [sessionId, setSessionId] = useState<string>(() => createSessionId());
  const [activeDriveFileId, setActiveDriveFileId] = useState<string | undefined>(undefined);
  const [hasUnsavedDriveChanges, setHasUnsavedDriveChanges] = useState(false);
  const [title, setTitle] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [detectedSourceLang, setDetectedSourceLang] = useState<string | undefined>(undefined);
  const [targetLang, setTargetLang] = useState<string>(() => loadPreferences().defaultTargetLang);
  const [tone, setTone] = useState<TranslationTone>('natural');
  const [subtitleSource, setSubtitleSource] = useState<SubtitleSource | undefined>(undefined);
  const [cues, setCues] = useState<SubtitleCue[]>([]);

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [ytDurationMs, setYtDurationMs] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isDriveConnected = Boolean(user && token);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const handleDriveAuthExpired = useCallback(() => {
    clearDriveCache();
    setToken(null);
    setUser(null);
    setDriveFolderId(null);
    setGlossaryFileId(null);
    setDriveError('Your Google Drive session expired. Translations stay saved in this browser — sign in again to resume Drive sync.');
  }, []);

  const loadAllDriveData = useCallback(
    async (accessToken: string) => {
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const folderId = await ensureAppFolder(accessToken);
        setDriveFolderId(folderId);
        const [driveSessions, driveGlossary] = await Promise.all([
          listDriveSessions(accessToken),
          loadGlossaryFromDrive(accessToken),
        ]);
        setSessions((prev) => mergeSessions(prev, driveSessions));
        setGlossaryFileId(driveGlossary.fileId);
        if (driveGlossary.entries.length > 0) {
          setGlossary((prev) => {
            const byKey = new Map<string, GlossaryEntry>();
            for (const item of prev) byKey.set(`${item.sourceTerm.toLowerCase()}::${item.targetLang}`, item);
            for (const item of driveGlossary.entries) byKey.set(`${item.sourceTerm.toLowerCase()}::${item.targetLang}`, item);
            return Array.from(byKey.values());
          });
        }
        notify('Google Drive connected');
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveAuthExpired();
          return;
        }
        const msg = err instanceof Error ? err.message : 'Unable to sync with Google Drive.';
        setDriveError(msg);
        notify('Drive unavailable — saving locally');
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [handleDriveAuthExpired, notify]
  );

  // Restore in-memory auth only if token is still alive (no login gate!)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        void loadAllDriveData(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
      }
    );
    return unsubscribe;
  }, [loadAllDriveData]);

  // Always persist to browser localStorage so the tool works without logging in
  useEffect(() => {
    savePreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    saveLocalSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    saveLocalGlossary(glossary);
  }, [glossary]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setDriveError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      await loadAllDriveData(result.accessToken);
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      const msg =
        err instanceof Error && err.message.includes('popup')
          ? 'Sign-in popup was blocked or closed. Your work remains saved locally.'
          : 'Google sign-in was cancelled. You can keep using MloSub locally.';
      setDriveError(msg);
      notify(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    clearDriveCache();
    setUser(null);
    setToken(null);
    setDriveFolderId(null);
    setGlossaryFileId(null);
    setDriveError(null);
    setHasUnsavedDriveChanges(false);
    notify('Signed out — local browser storage remains active');
  };

  const youtubeId = useMemo(() => extractYouTubeId(youtubeUrl), [youtubeUrl]);

  const totalDurationMs = useMemo(() => {
    const cuesEnd = cues.length > 0 ? cues[cues.length - 1].endMs : 0;
    return Math.max(cuesEnd, ytDurationMs);
  }, [cues, ytDurationMs]);

  const effectiveTimeMs = Math.max(0, currentTimeMs - offsetMs);

  const activeCueIndex = useMemo(() => {
    if (cues.length === 0) return -1;
    return cues.findIndex((c) => effectiveTimeMs >= c.startMs && effectiveTimeMs < c.endMs);
  }, [cues, effectiveTimeMs]);

  const activeCue = activeCueIndex >= 0 ? cues[activeCueIndex] : null;

  const relevantGlossary = useMemo(
    () =>
      glossary.filter(
        (g) => g.targetLang === 'All' || g.targetLang.toLowerCase() === targetLang.toLowerCase()
      ),
    [glossary, targetLang]
  );

  // Save a newly created translation locally, and optionally mirror to Drive if connected
  const persistNewSession = useCallback(
    async (record: TranslationSession) => {
      setSessions((prev) => [record, ...prev.filter((s) => s.id !== record.id)]);
      setHasUnsavedDriveChanges(false);

      if (!token) {
        notify('Saved locally in this browser');
        return;
      }

      setIsSavingDrive(true);
      try {
        const fileId = await saveSessionToDrive(token, record);
        const syncedRecord: TranslationSession = { ...record, driveFileId: fileId };
        setActiveDriveFileId(fileId);
        setSessions((prev) => [syncedRecord, ...prev.filter((s) => s.id !== syncedRecord.id)]);
        notify('Saved locally and to Google Drive');
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleDriveAuthExpired();
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Saved locally, but Google Drive sync failed.';
        setDriveError(msg);
        notify('Saved locally (Drive sync failed)');
      } finally {
        setIsSavingDrive(false);
      }
    },
    [handleDriveAuthExpired, notify, token]
  );

  // Standalone clock when playing without a YouTube embed
  useEffect(() => {
    if (!isPlaying || youtubeId || cues.length === 0) return;

    let lastTick = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      const delta = (now - lastTick) * prefs.playbackRate;
      lastTick = now;
      setCurrentTimeMs((prev) => {
        const next = prev + delta;
        if (next >= totalDurationMs) {
          setIsPlaying(false);
          return totalDurationMs;
        }
        return next;
      });
    }, 80);

    return () => window.clearInterval(interval);
  }, [cues.length, isPlaying, prefs.playbackRate, totalDurationMs, youtubeId]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (cues.length > 0 && currentTimeMs >= totalDurationMs) {
      setCurrentTimeMs(0);
    }
    setIsPlaying(true);
  }, [cues.length, currentTimeMs, isPlaying, totalDurationMs]);

  const handleSeekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(ms, Math.max(totalDurationMs, 1000)));
      setCurrentTimeMs(clamped);
    },
    [totalDurationMs]
  );

  const handleSeekCue = useCallback((cue: SubtitleCue) => {
    setCurrentTimeMs(cue.startMs);
  }, []);

  const handlePrevCue = useCallback(() => {
    if (cues.length === 0) return;
    const baseIdx =
      activeCueIndex >= 0 ? activeCueIndex : cues.findIndex((c) => c.startMs > effectiveTimeMs);
    const prevIdx = baseIdx === -1 ? cues.length - 1 : Math.max(0, baseIdx - 1);
    setCurrentTimeMs(Math.max(0, cues[prevIdx].startMs + offsetMs));
  }, [activeCueIndex, cues, effectiveTimeMs, offsetMs]);

  const handleNextCue = useCallback(() => {
    if (cues.length === 0) return;
    const baseIdx =
      activeCueIndex >= 0
        ? activeCueIndex
        : cues.findIndex((c) => c.startMs > effectiveTimeMs) - 1;
    const nextIdx = Math.min(cues.length - 1, Math.max(0, baseIdx + 1));
    setCurrentTimeMs(Math.max(0, cues[nextIdx].startMs + offsetMs));
  }, [activeCueIndex, cues, effectiveTimeMs, offsetMs]);

  useEffect(() => {
    if (activeView !== 'studio') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && (cues.length > 0 || youtubeId)) {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft' && cues.length > 0) {
        e.preventDefault();
        handlePrevCue();
      } else if (e.key === 'ArrowRight' && cues.length > 0) {
        e.preventDefault();
        handleNextCue();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, cues.length, handleNextCue, handlePrevCue, handleTogglePlay, youtubeId]);

  // Process single YouTube link
  const handleProcessYouTube = async (e?: FormEvent) => {
    e?.preventDefault();
    const id = extractYouTubeId(youtubeUrl);
    if (!id) {
      setError('Paste a valid public YouTube link (e.g. youtube.com/watch?v=... or youtu.be/...).');
      return;
    }

    const newSessId = createSessionId();
    setSessionId(newSessId);
    setActiveDriveFileId(undefined);
    setHasUnsavedDriveChanges(false);
    setError(null);
    setIsPlaying(false);
    setCurrentTimeMs(0);
    setOffsetMs(0);
    setCues([]);
    setPaneTab('subtitles');
    setIsProcessing(true);
    setProcessingLabel(
      prefs.processingMode === 'audio'
        ? 'Processing video audio and translating...'
        : prefs.processingMode === 'captions'
          ? 'Fetching original YouTube captions...'
          : 'Checking captions or processing video audio...'
    );

    try {
      const response = await fetch('/api/youtube-process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: youtubeUrl.trim(),
          targetLang,
          tone,
          mode: prefs.processingMode,
          glossary: relevantGlossary.map((g) => ({
            sourceTerm: g.sourceTerm,
            targetTerm: g.targetTerm,
          })),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        videoId?: string;
        title?: string;
        source?: SubtitleSource;
        detectedSourceLang?: string;
        cues?: SubtitleCue[];
        error?: string;
      };

      if (!response.ok || !Array.isArray(data.cues) || data.cues.length === 0) {
        throw new Error(data.error || 'Could not process subtitles for this YouTube link.');
      }

      const nextTitle = data.title || `YouTube Video (${id})`;
      const now = Date.now();
      setTitle(nextTitle);
      setDetectedSourceLang(data.detectedSourceLang);
      setSubtitleSource(data.source);
      setCues(data.cues);

      await persistNewSession({
        id: newSessId,
        title: nextTitle,
        youtubeUrl: youtubeUrl.trim(),
        youtubeId: id,
        sourceText: '',
        sourceLang: 'auto',
        detectedSourceLang: data.detectedSourceLang,
        targetLang,
        tone,
        subtitleSource: data.source,
        cues: data.cues,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process this video right now.');
    } finally {
      setIsProcessing(false);
      setProcessingLabel('');
    }
  };

  const translateCueList = async (
    inputCues: SubtitleCue[],
    srcLang: string,
    nextSource?: SubtitleSource,
    isRetranslate = false
  ) => {
    setError(null);
    setIsProcessing(true);
    setProcessingLabel(`Translating to ${targetLang}...`);
    setPaneTab('subtitles');
    const working: SubtitleCue[] = inputCues.map((c) => ({ ...c, translatedText: '' }));
    setCues(working);

    let detected = detectedSourceLang;
    try {
      for (let start = 0; start < working.length; start += CHUNK_SIZE) {
        const batch = working.slice(start, start + CHUNK_SIZE);
        const response = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cues: batch.map((c) => ({ id: c.id, originalText: c.originalText })),
            sourceLang: srcLang,
            targetLang,
            tone,
            glossary: relevantGlossary.map((g) => ({
              sourceTerm: g.sourceTerm,
              targetTerm: g.targetTerm,
            })),
          }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          detectedSourceLang?: string;
          translations?: Array<{ id: string; translatedText: string }>;
          error?: string;
        };
        if (!response.ok || !Array.isArray(data.translations)) {
          throw new Error(data.error || 'Translation failed.');
        }
        if (data.detectedSourceLang && start === 0) {
          detected = data.detectedSourceLang;
          setDetectedSourceLang(detected);
        }
        const map = new Map(data.translations.map((t) => [t.id, t.translatedText]));
        for (let i = start; i < Math.min(start + CHUNK_SIZE, working.length); i++) {
          const translated = map.get(working[i].id);
          if (typeof translated === 'string') {
            working[i] = { ...working[i], translatedText: translated };
          }
        }
        setCues([...working]);
      }

      const resolvedSource = nextSource ?? subtitleSource ?? 'manual';
      setSubtitleSource(resolvedSource);

      if (isRetranslate) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  cues: working,
                  targetLang,
                  detectedSourceLang: detected,
                  updatedAt: Date.now(),
                }
              : s
          )
        );
        if (isDriveConnected && activeDriveFileId) {
          setHasUnsavedDriveChanges(true);
          notify(`Re-translated to ${targetLang}. Click "Update in Drive" to overwrite.`);
        } else {
          notify(`Re-translated to ${targetLang}`);
        }
      } else {
        const now = Date.now();
        const newId = createSessionId();
        setSessionId(newId);
        setActiveDriveFileId(undefined);
        const resolvedTitle =
          title.trim() || working[0]?.translatedText.slice(0, 52) || 'Translated text';
        setTitle(resolvedTitle);
        await persistNewSession({
          id: newId,
          title: resolvedTitle,
          youtubeUrl: youtubeUrl.trim(),
          youtubeId: extractYouTubeId(youtubeUrl),
          sourceText,
          sourceLang: srcLang,
          detectedSourceLang: detected,
          targetLang,
          tone,
          subtitleSource: resolvedSource,
          cues: working,
          createdAt: now,
          updatedAt: now,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to translate subtitles.');
    } finally {
      setIsProcessing(false);
      setProcessingLabel('');
    }
  };

  const handleTranslateManual = async () => {
    const parsed = parseTranscript(sourceText);
    if (parsed.cues.length === 0) {
      setError('Paste a transcript or upload an SRT/VTT file first.');
      return;
    }
    setCurrentTimeMs(0);
    setOffsetMs(0);
    await translateCueList(parsed.cues, sourceLang, 'manual', false);
  };

  const handleRetranslateCues = async () => {
    if (cues.length === 0) return;
    await translateCueList(cues, detectedSourceLang || sourceLang, subtitleSource, true);
  };

  const handleUploadAudioFile = async (file: File) => {
    if (file.size > MAX_AUDIO_UPLOAD_BYTES) {
      setError('Audio/video file is too large. Keep uploads under 10 MB.');
      return;
    }

    setError(null);
    setIsPlaying(false);
    setCurrentTimeMs(0);
    setOffsetMs(0);
    setCues([]);
    setPaneTab('subtitles');
    setIsProcessing(true);
    setProcessingLabel('Transcribing uploaded audio...');

    try {
      const audioBase64 = await readFileAsBase64(file);
      const response = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: file.type || 'audio/mp3',
          targetLang,
          tone,
          glossary: relevantGlossary.map((g) => ({
            sourceTerm: g.sourceTerm,
            targetTerm: g.targetTerm,
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        detectedSourceLang?: string;
        cues?: SubtitleCue[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(data.cues) || data.cues.length === 0) {
        throw new Error(data.error || 'Could not transcribe this file.');
      }

      const nextTitle = title.trim() || file.name.replace(/\.[^.]+$/, '');
      const now = Date.now();
      const newId = createSessionId();
      setSessionId(newId);
      setActiveDriveFileId(undefined);
      setTitle(nextTitle);
      setDetectedSourceLang(data.detectedSourceLang);
      setSubtitleSource('uploaded-audio');
      setCues(data.cues);

      await persistNewSession({
        id: newId,
        title: nextTitle,
        youtubeUrl: youtubeUrl.trim(),
        youtubeId: extractYouTubeId(youtubeUrl),
        sourceText: '',
        sourceLang: 'auto',
        detectedSourceLang: data.detectedSourceLang,
        targetLang,
        tone,
        subtitleSource: 'uploaded-audio',
        cues: data.cues,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe uploaded audio.');
    } finally {
      setIsProcessing(false);
      setProcessingLabel('');
    }
  };

  const handleSelectSample = (sampleId: string) => {
    const sample = SAMPLE_TRANSCRIPTS.find((s) => s.id === sampleId);
    if (!sample) return;
    setIsPlaying(false);
    setTitle(sample.title);
    setSourceText(sample.rawText);
    setSourceLang(sample.sourceLang);
    setTargetLang(sample.defaultTarget);
    notify(`Loaded sample: ${sample.title}`);
  };

  const handleNewSession = () => {
    setIsPlaying(false);
    setSessionId(createSessionId());
    setActiveDriveFileId(undefined);
    setHasUnsavedDriveChanges(false);
    setTitle('');
    setYoutubeUrl('');
    setSourceText('');
    setSourceLang('auto');
    setDetectedSourceLang(undefined);
    setSubtitleSource(undefined);
    setTargetLang(prefs.defaultTargetLang);
    setCues([]);
    setCurrentTimeMs(0);
    setYtDurationMs(0);
    setOffsetMs(0);
    setError(null);
    setPaneTab('subtitles');
    setActiveView('studio');
  };

  const handleOpenSession = (session: TranslationSession) => {
    setIsPlaying(false);
    setSessionId(session.id);
    setActiveDriveFileId(session.driveFileId);
    setHasUnsavedDriveChanges(false);
    setTitle(session.title);
    setYoutubeUrl(session.youtubeUrl);
    setSourceText(session.sourceText);
    setSourceLang(session.sourceLang);
    setDetectedSourceLang(session.detectedSourceLang);
    setSubtitleSource(session.subtitleSource);
    setTargetLang(session.targetLang);
    setTone(session.tone);
    setCues(session.cues);
    setCurrentTimeMs(0);
    setYtDurationMs(0);
    setOffsetMs(0);
    setError(null);
    setPaneTab('subtitles');
    setActiveView('studio');
  };

  const handleUpdateCueTranslation = (cueId: string, translatedText: string) => {
    setCues((prev) => {
      const next = prev.map((c) => (c.id === cueId ? { ...c, translatedText } : c));
      setSessions((sPrev) =>
        sPrev.map((s) => (s.id === sessionId ? { ...s, cues: next, updatedAt: Date.now() } : s))
      );
      return next;
    });
    if (isDriveConnected && activeDriveFileId) {
      setHasUnsavedDriveChanges(true);
    }
    notify('Caption updated');
  };

  const handleRequestSaveToDrive = () => {
    if (!token || cues.length === 0 || !activeDriveFileId) return;
    const record: TranslationSession = {
      id: sessionId,
      title: title.trim() || 'Translated video',
      youtubeUrl: youtubeUrl.trim(),
      youtubeId: extractYouTubeId(youtubeUrl),
      sourceText,
      sourceLang,
      detectedSourceLang,
      targetLang,
      tone,
      subtitleSource,
      cues,
      createdAt: sessions.find((s) => s.id === sessionId)?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      driveFileId: activeDriveFileId,
    };

    setPendingConfirm({
      title: 'Update file in Google Drive?',
      description: `This will overwrite "${record.title}" inside your MloSub folder on Google Drive with your edited captions.`,
      confirmLabel: 'Update file',
      action: async () => {
        setIsSavingDrive(true);
        try {
          const updatedId = await saveSessionToDrive(token, record, activeDriveFileId);
          const updatedRecord = { ...record, driveFileId: updatedId };
          setSessions((prev) =>
            prev.map((s) => (s.id === updatedRecord.id ? updatedRecord : s))
          );
          setHasUnsavedDriveChanges(false);
          notify('Updated file in Google Drive');
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleDriveAuthExpired();
            return;
          }
          setDriveError(err instanceof Error ? err.message : 'Failed to update Drive file.');
        } finally {
          setIsSavingDrive(false);
        }
      },
    });
  };

  const handleSaveLocalToDrive = async (session: TranslationSession) => {
    if (!token) return;
    setIsSavingDrive(true);
    try {
      const fileId = await saveSessionToDrive(token, session);
      const updated = { ...session, driveFileId: fileId };
      setSessions((prev) => prev.map((s) => (s.id === session.id ? updated : s)));
      if (session.id === sessionId) setActiveDriveFileId(fileId);
      notify(`Saved "${session.title}" to Google Drive`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleDriveAuthExpired();
        return;
      }
      setDriveError(err instanceof Error ? err.message : 'Could not save to Google Drive.');
    } finally {
      setIsSavingDrive(false);
    }
  };

  const handleRequestRenameSession = (session: TranslationSession, newTitle: string) => {
    if (!token || !session.driveFileId) {
      setSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, title: newTitle, updatedAt: Date.now() } : s))
      );
      if (session.id === sessionId) setTitle(newTitle);
      notify('Session renamed');
      return;
    }

    setPendingConfirm({
      title: 'Rename file in Google Drive?',
      description: `Rename "${session.title}" to "${newTitle}" inside your MloSub folder on Google Drive?`,
      confirmLabel: 'Rename',
      action: async () => {
        try {
          const updated: TranslationSession = {
            ...session,
            title: newTitle,
            updatedAt: Date.now(),
          };
          await saveSessionToDrive(token, updated, session.driveFileId);
          setSessions((prev) => prev.map((s) => (s.id === session.id ? updated : s)));
          if (session.id === sessionId) setTitle(newTitle);
          notify('Renamed in Google Drive');
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleDriveAuthExpired();
            return;
          }
          setDriveError(err instanceof Error ? err.message : 'Could not rename file.');
        }
      },
    });
  };

  const handleRequestDeleteSession = (session: TranslationSession) => {
    if (!token || !session.driveFileId) {
      setSessions((prev) => prev.filter((s) => s.id !== session.id));
      notify('Deleted from this browser');
      return;
    }

    setPendingConfirm({
      title: 'Delete file from Google Drive?',
      description: `Permanently delete "${session.title}" from your MloSub folder on Google Drive and this browser? This cannot be undone.`,
      confirmLabel: 'Delete',
      destructive: true,
      action: async () => {
        try {
          await deleteSessionFromDrive(token, session.driveFileId!);
          setSessions((prev) => prev.filter((s) => s.id !== session.id));
          if (session.id === sessionId) {
            setActiveDriveFileId(undefined);
            setHasUnsavedDriveChanges(false);
          }
          notify('Deleted from Google Drive');
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleDriveAuthExpired();
            return;
          }
          setDriveError(err instanceof Error ? err.message : 'Could not delete file.');
        }
      },
    });
  };

  const handleAddGlossary = async (sourceTerm: string, targetTerm: string, scopeLang: string) => {
    const entry: GlossaryEntry = {
      id: `gloss-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceTerm,
      targetTerm,
      targetLang: scopeLang,
      createdAt: Date.now(),
    };
    const nextEntries = [entry, ...glossary];
    setGlossary(nextEntries);

    if (!token) {
      notify(`Saved "${sourceTerm}" locally`);
      return;
    }

    setIsSavingDrive(true);
    try {
      const nextFileId = await saveGlossaryToDrive(token, nextEntries, glossaryFileId);
      setGlossaryFileId(nextFileId);
      notify(`Saved "${sourceTerm}" to Google Drive`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleDriveAuthExpired();
        return;
      }
      setDriveError(err instanceof Error ? err.message : 'Saved locally, failed to sync glossary.');
    } finally {
      setIsSavingDrive(false);
    }
  };

  const handleRequestDeleteGlossary = (entry: GlossaryEntry) => {
    if (!token || !glossaryFileId) {
      setGlossary((prev) => prev.filter((e) => e.id !== entry.id));
      notify('Removed glossary rule');
      return;
    }

    setPendingConfirm({
      title: 'Remove glossary rule?',
      description: `Remove "${entry.sourceTerm} → ${entry.targetTerm}" and update your glossary file on Google Drive?`,
      confirmLabel: 'Remove',
      destructive: true,
      action: async () => {
        const nextEntries = glossary.filter((e) => e.id !== entry.id);
        setGlossary(nextEntries);
        setIsSavingDrive(true);
        try {
          const nextFileId = await saveGlossaryToDrive(token, nextEntries, glossaryFileId);
          setGlossaryFileId(nextFileId);
          notify('Glossary updated in Google Drive');
        } catch (err) {
          if (err instanceof DriveAuthError) {
            handleDriveAuthExpired();
            return;
          }
          setDriveError(err instanceof Error ? err.message : 'Could not update glossary.');
        } finally {
          setIsSavingDrive(false);
        }
      },
    });
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.action();
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  };

  const handleYouTubeTimeSync = useCallback((ms: number, durationMs: number) => {
    setCurrentTimeMs(ms);
    if (durationMs > 0) setYtDurationMs(durationMs);
  }, []);

  const handleYouTubePlayState = useCallback((playing: boolean) => {
    setIsPlaying(playing);
  }, []);

  const driveFolderUrl = getAppFolderUrl(driveFolderId);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0B1120] text-[#F8FAFC]">
      <TopBar
        activeView={activeView}
        user={user}
        isSigningIn={isSigningIn}
        driveFolderUrl={driveFolderUrl}
        onSelectView={setActiveView}
        onNewSession={handleNewSession}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      {activeView === 'studio' && (
        <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-3.5 px-3 py-3 sm:gap-4 sm:px-6 sm:py-4">
          {/* Primary Single-Link YouTube Bar */}
          <form
            onSubmit={handleProcessYouTube}
            className="flex flex-col gap-2.5 rounded-lg border border-[#1E293B] bg-[#111827] p-2.5 sm:p-3 lg:flex-row lg:items-center"
          >
            <div className="relative flex-1 min-w-0">
              <Link2
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="Paste a YouTube video link (e.g. https://www.youtube.com/watch?v=...)"
                aria-label="YouTube video link"
                className="h-10 w-full min-w-0 rounded-md border border-[#1E293B] bg-[#0B1120] pl-9 pr-3 text-sm text-[#F8FAFC] placeholder-[#64748B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:items-center lg:shrink-0">
              <select
                value={targetLang}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetLang(val);
                  setPrefs((prev) => ({ ...prev, defaultTargetLang: val }));
                }}
                aria-label="Target subtitle language"
                className="h-10 w-full min-w-0 rounded-md border border-[#1E293B] bg-[#0B1120] px-3 text-sm text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer lg:w-auto"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.name}>
                    {lang.name}
                  </option>
                ))}
              </select>

              <select
                value={prefs.processingMode}
                onChange={(e) =>
                  setPrefs((prev) => ({
                    ...prev,
                    processingMode: e.target.value as ProcessingMode,
                  }))
                }
                aria-label="Subtitle source mode"
                className="h-10 w-full min-w-0 rounded-md border border-[#1E293B] bg-[#0B1120] px-3 text-sm text-[#CBD5E1] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer lg:w-auto"
              >
                <option value="auto">Auto (captions or audio)</option>
                <option value="captions">Original captions only</option>
                <option value="audio">Process video audio</option>
              </select>

              <button
                type="submit"
                disabled={isProcessing || !youtubeUrl.trim()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer sm:col-span-2 lg:w-auto"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <span>Translate Video</span>
                )}
              </button>
            </div>
          </form>

          {/* Main 2-column Studio Stage (collapses to full-width theater mode on desktop) */}
          <div
            className={`grid grid-cols-1 gap-4 lg:gap-5 lg:items-start ${
              isPanelOpen
                ? 'lg:grid-cols-[minmax(0,1.45fr)_minmax(360px,0.85fr)]'
                : 'lg:grid-cols-1'
            }`}
          >
            <div className="min-w-0">
              <VideoStage
                youtubeId={youtubeId}
                title={title}
                targetLang={targetLang}
                detectedSourceLang={detectedSourceLang}
                subtitleSource={subtitleSource}
                cues={cues}
                activeCue={activeCue}
                currentTimeMs={currentTimeMs}
                totalDurationMs={totalDurationMs}
                offsetMs={offsetMs}
                isPlaying={isPlaying}
                isProcessing={isProcessing}
                processingLabel={processingLabel}
                subtitleMode={prefs.subtitleMode}
                subtitleScale={prefs.subtitleScale}
                playbackRate={prefs.playbackRate}
                isPanelOpen={isPanelOpen}
                onTogglePanel={() => setIsPanelOpen((prev) => !prev)}
                onTogglePlay={handleTogglePlay}
                onPrevCue={handlePrevCue}
                onNextCue={handleNextCue}
                onSeekMs={handleSeekMs}
                onAdjustOffset={(delta) => setOffsetMs((prev) => prev + delta)}
                onChangeSubtitleMode={(subtitleMode) =>
                  setPrefs((prev) => ({ ...prev, subtitleMode }))
                }
                onChangeSubtitleScale={(subtitleScale) =>
                  setPrefs((prev) => ({ ...prev, subtitleScale }))
                }
                onChangePlaybackRate={(playbackRate) =>
                  setPrefs((prev) => ({ ...prev, playbackRate }))
                }
                onYouTubeTimeSync={handleYouTubeTimeSync}
                onYouTubePlayState={handleYouTubePlayState}
                onNotify={notify}
              />
            </div>

            <div className={isPanelOpen ? 'min-w-0' : 'min-w-0 lg:hidden'}>
              <TranscriptPane
                paneTab={paneTab}
                onChangePaneTab={setPaneTab}
                title={title}
                targetLang={targetLang}
                tone={tone}
                onChangeTone={setTone}
                sourceText={sourceText}
                onChangeSourceText={setSourceText}
                glossaryCount={relevantGlossary.length}
                cues={cues}
                activeCueId={activeCue?.id ?? null}
                isProcessing={isProcessing}
                hasUnsavedChanges={isDriveConnected && hasUnsavedDriveChanges}
                isSavingDrive={isSavingDrive}
                error={error}
                onClearError={() => setError(null)}
                onSaveToDrive={handleRequestSaveToDrive}
                onTranslateManual={() => void handleTranslateManual()}
                onRetranslateCues={() => void handleRetranslateCues()}
                onUploadAudioFile={(file) => void handleUploadAudioFile(file)}
                onSelectSample={handleSelectSample}
                onSeekCue={handleSeekCue}
                onUpdateCueTranslation={handleUpdateCueTranslation}
                onCollapsePanel={() => setIsPanelOpen(false)}
                onNotify={notify}
              />
            </div>
          </div>
        </main>
      )}

      {activeView === 'library' && (
        <main>
          <LibraryView
            sessions={sessions}
            activeSessionId={sessionId}
            isDriveConnected={isDriveConnected}
            isSigningIn={isSigningIn}
            isLoadingDrive={isLoadingDrive}
            driveError={driveError}
            driveFolderUrl={driveFolderUrl}
            onConnectDrive={() => void handleSignIn()}
            onRefreshDrive={() => token && void loadAllDriveData(token)}
            onOpenSession={handleOpenSession}
            onRequestRename={handleRequestRenameSession}
            onRequestDelete={handleRequestDeleteSession}
            onSaveLocalToDrive={(session) => void handleSaveLocalToDrive(session)}
            onStartNew={() => setActiveView('studio')}
            onNotify={notify}
          />
        </main>
      )}

      {activeView === 'glossary' && (
        <main>
          <GlossaryView
            entries={glossary}
            isDriveConnected={isDriveConnected}
            isLoading={isLoadingDrive}
            isSaving={isSavingDrive}
            onAddEntry={(s, t, l) => void handleAddGlossary(s, t, l)}
            onRequestDeleteEntry={handleRequestDeleteGlossary}
          />
        </main>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel ?? 'Confirm'}
        destructive={pendingConfirm?.destructive}
        busy={confirmBusy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => !confirmBusy && setPendingConfirm(null)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-md border border-[#334155] bg-[#162033] px-4 py-2 text-center text-xs font-medium text-[#F8FAFC] shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
