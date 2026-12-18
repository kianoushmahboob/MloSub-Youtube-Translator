import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Subtitles,
  Youtube,
} from 'lucide-react';
import { findLanguageByName, SUBTITLE_SOURCE_LABELS } from '../lib/constants';
import {
  buildSRT,
  buildTXT,
  buildVTT,
  downloadTextFile,
  formatShortTime,
  sanitizeFilename,
} from '../lib/subtitles';
import type { SubtitleCue, SubtitleMode, SubtitleScale, SubtitleSource } from '../types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

interface VideoStageProps {
  youtubeId: string | null;
  title: string;
  targetLang: string;
  detectedSourceLang?: string;
  subtitleSource?: SubtitleSource;
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  currentTimeMs: number;
  totalDurationMs: number;
  offsetMs: number;
  isPlaying: boolean;
  isProcessing: boolean;
  processingLabel: string;
  isPanelOpen: boolean;
  subtitleMode: SubtitleMode;
  subtitleScale: SubtitleScale;
  playbackRate: number;
  onTogglePanel: () => void;
  onTogglePlay: () => void;
  onPrevCue: () => void;
  onNextCue: () => void;
  onSeekMs: (ms: number) => void;
  onAdjustOffset: (deltaMs: number) => void;
  onChangeSubtitleMode: (mode: SubtitleMode) => void;
  onChangeSubtitleScale: (scale: SubtitleScale) => void;
  onChangePlaybackRate: (rate: number) => void;
  onYouTubeTimeSync: (ms: number, durationMs: number) => void;
  onYouTubePlayState: (playing: boolean) => void;
  onNotify: (message: string) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existing = document.getElementById('yt-iframe-api');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    if (!existing) {
      const script = document.createElement('script');
      script.id = 'yt-iframe-api';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

const SCALE_CLASSES: Record<SubtitleScale, { translated: string; original: string }> = {
  sm: { translated: 'text-xs sm:text-base leading-snug', original: 'text-[11px] sm:text-xs leading-snug' },
  md: { translated: 'text-sm sm:text-xl leading-snug', original: 'text-xs sm:text-sm leading-snug' },
  lg: { translated: 'text-base sm:text-2xl leading-snug', original: 'text-xs sm:text-base leading-snug' },
};

const FULLSCREEN_SCALE_CLASSES: Record<SubtitleScale, { translated: string; original: string }> = {
  sm: { translated: 'text-base sm:text-2xl leading-snug', original: 'text-xs sm:text-base leading-snug' },
  md: { translated: 'text-lg sm:text-3xl leading-snug', original: 'text-sm sm:text-lg leading-snug' },
  lg: { translated: 'text-xl sm:text-4xl leading-snug', original: 'text-base sm:text-xl leading-snug' },
};

export function VideoStage({
  youtubeId,
  title,
  targetLang,
  detectedSourceLang,
  subtitleSource,
  cues,
  activeCue,
  currentTimeMs,
  totalDurationMs,
  offsetMs,
  isPlaying,
  isProcessing,
  processingLabel,
  isPanelOpen,
  subtitleMode,
  subtitleScale,
  playbackRate,
  onTogglePanel,
  onTogglePlay,
  onPrevCue,
  onNextCue,
  onSeekMs,
  onAdjustOffset,
  onChangeSubtitleMode,
  onChangeSubtitleScale,
  onChangePlaybackRate,
  onYouTubeTimeSync,
  onYouTubePlayState,
  onNotify,
}: VideoStageProps) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const playerMountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  const [ytReady, setYtReady] = useState(false);
  const [captionBoxed, setCaptionBoxed] = useState(true);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
  const targetDir = findLanguageByName(targetLang).dir ?? 'ltr';

  // Close download dropdown when clicking outside
  useEffect(() => {
    if (!downloadOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [downloadOpen]);

  // Listen to native fullscreen changes (keeps subtitle overlay visible inside fullscreen container)
  useEffect(() => {
    const handleFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement;
      setIsNativeFullscreen(Boolean(fsEl && fsEl === stageContainerRef.current));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  // Escape exits fallback theater fullscreen
  useEffect(() => {
    if (!isFallbackFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFallbackFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFallbackFullscreen]);

  const handleToggleFullscreen = useCallback(async () => {
    const el = stageContainerRef.current;
    if (!el) return;

    if (isFallbackFullscreen) {
      setIsFallbackFullscreen(false);
      return;
    }

    const fsEl =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement;

    if (fsEl) {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as Document & { webkitExitFullscreen?: () => Promise<void> }).webkitExitFullscreen) {
          await (document as Document & { webkitExitFullscreen?: () => Promise<void> }).webkitExitFullscreen?.();
        }
      } catch {
        setIsNativeFullscreen(false);
      }
      return;
    }

    try {
      const reqFs =
        el.requestFullscreen?.bind(el) ||
        (el as HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> })
          .webkitRequestFullscreen?.bind(el);
      if (reqFs) {
        await reqFs();
        return;
      }
      setIsFallbackFullscreen(true);
    } catch {
      // In embedded iframes or mobile browsers that block native fullscreen, use full-viewport overlay so subtitles ALWAYS stay visible!
      setIsFallbackFullscreen(true);
    }
  }, [isFallbackFullscreen]);

  // Keyboard shortcut 'F' for subtitle-safe fullscreen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'f' || e.key === 'F') {
        if (youtubeId || cues.length > 0) {
          e.preventDefault();
          void handleToggleFullscreen();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cues.length, handleToggleFullscreen, youtubeId]);

  useEffect(() => {
    let cancelled = false;
    setYtReady(false);

    if (!youtubeId) {
      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
      }
      return;
    }

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !playerMountRef.current || !window.YT?.Player) return;

      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
      }

      const mountTarget = document.createElement('div');
      playerMountRef.current.innerHTML = '';
      playerMountRef.current.appendChild(mountTarget);

      playerRef.current = new window.YT.Player(mountTarget, {
        videoId: youtubeId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          cc_load_policy: 0,
          // Hide YouTube's inner iframe fullscreen button so fullscreen always uses our wrapper and keeps translated subtitles visible!
          fs: 0,
        },
        events: {
          onReady: () => {
            if (!cancelled) setYtReady(true);
          },
          onStateChange: (event) => {
            if (cancelled) return;
            if (event.data === 1) {
              onYouTubePlayState(true);
            } else if (event.data === 2 || event.data === 0) {
              onYouTubePlayState(false);
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
      }
    };
  }, [youtubeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ytReady || !playerRef.current) return;
    if (isPlaying) {
      playerRef.current.playVideo();
    } else {
      playerRef.current.pauseVideo();
    }
  }, [isPlaying, ytReady]);

  useEffect(() => {
    if (!ytReady || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate(playbackRate);
    } catch {
      // Ignore if video disallows rate change
    }
  }, [playbackRate, ytReady]);

  useEffect(() => {
    if (!ytReady || !playerRef.current) return;
    const id = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || typeof player.getCurrentTime !== 'function') return;
      const curSec = player.getCurrentTime() || 0;
      const durSec = player.getDuration() || 0;
      onYouTubeTimeSync(Math.round(curSec * 1000), Math.round(durSec * 1000));
    }, 150);
    return () => window.clearInterval(id);
  }, [ytReady, onYouTubeTimeSync]);

  const handleScrub = (ms: number) => {
    onSeekMs(ms);
    if (ytReady && playerRef.current) {
      playerRef.current.seekTo(ms / 1000, true);
    }
  };

  const handlePrevClick = () => {
    const idx = activeCue ? cues.findIndex((c) => c.id === activeCue.id) : 0;
    const prev = cues[Math.max(0, idx - 1)];
    if (prev && ytReady && playerRef.current) {
      playerRef.current.seekTo(prev.startMs / 1000, true);
    }
    onPrevCue();
  };

  const handleNextClick = () => {
    const idx = activeCue ? cues.findIndex((c) => c.id === activeCue.id) : -1;
    const next = cues[Math.min(cues.length - 1, idx + 1)];
    if (next && ytReady && playerRef.current) {
      playerRef.current.seekTo(next.startMs / 1000, true);
    }
    onNextCue();
  };

  const handleDownload = (format: 'srt' | 'vtt' | 'txt', mode: 'translated' | 'bilingual') => {
    if (cues.length === 0) return;
    const base = sanitizeFilename(title || 'mlosub-subtitles');
    if (format === 'srt') {
      downloadTextFile(`${base}.srt`, buildSRT(cues, mode), 'application/x-subrip;charset=utf-8');
    } else if (format === 'vtt') {
      downloadTextFile(`${base}.vtt`, buildVTT(cues, mode), 'text/vtt;charset=utf-8');
    } else {
      downloadTextFile(`${base}.txt`, buildTXT(cues, mode), 'text/plain;charset=utf-8');
    }
    setDownloadOpen(false);
    onNotify(`Downloaded ${base}.${format}`);
  };

  const scaleClass = isFullscreen
    ? FULLSCREEN_SCALE_CLASSES[subtitleScale]
    : SCALE_CLASSES[subtitleScale];
  const hasCues = cues.length > 0;
  const showOriginal =
    activeCue && (subtitleMode === 'original' || subtitleMode === 'bilingual');
  const showTranslated =
    activeCue &&
    (subtitleMode === 'translated' || subtitleMode === 'bilingual') &&
    Boolean(activeCue.translatedText);

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="YouTube video with live subtitle overlay">
      {/* Title, metadata, Download & Show Subtitles Panel */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:items-center">
        <div className="min-w-0 flex-1 basis-[200px]">
          <h1 className="font-display truncate text-base font-semibold text-[#F8FAFC] sm:text-lg">
            {title || 'Ready for a YouTube link'}
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#94A3B8]">
            {subtitleSource && (
              <>
                <span>{SUBTITLE_SOURCE_LABELS[subtitleSource]}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>
              {detectedSourceLang ? `${detectedSourceLang} to ${targetLang}` : `Target: ${targetLang}`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{cues.length} cues</span>
            {totalDurationMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatShortTime(totalDurationMs)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isPanelOpen && (
            <button
              type="button"
              onClick={onTogglePanel}
              className="hidden lg:inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white whitespace-nowrap cursor-pointer"
            >
              <PanelRightOpen className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>Show Subtitles</span>
            </button>
          )}

          {/* Direct Download Subtitle Split Button */}
          <div className="relative flex items-center shrink-0" ref={downloadMenuRef}>
            <button
              type="button"
              disabled={!hasCues}
              onClick={() => handleDownload('srt', 'translated')}
              className="inline-flex h-8 items-center gap-1.5 rounded-l-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>Download .SRT</span>
            </button>
            <button
              type="button"
              disabled={!hasCues}
              onClick={() => setDownloadOpen((prev) => !prev)}
              aria-label="More subtitle download formats"
              className="inline-flex h-8 w-7 items-center justify-center rounded-r-md border border-l-0 border-[#1E293B] bg-[#111827] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {downloadOpen && (
              <div className="absolute right-0 top-9 z-40 w-48 rounded-md border border-[#1E293B] bg-[#0B1120] p-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => handleDownload('srt', 'translated')}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  <span>Translated SRT</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">.srt</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('srt', 'bilingual')}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  <span>Bilingual SRT</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">.srt</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('vtt', 'translated')}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  <span>WebVTT</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">.vtt</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('txt', 'bilingual')}
                  className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  <span>Bilingual Script</span>
                  <span className="font-mono text-[11px] text-[#94A3B8]">.txt</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen-capable Stage Wrapper (keeps translated subtitles ABOVE the video in fullscreen!) */}
      <div
        ref={stageContainerRef}
        className={
          isFallbackFullscreen
            ? 'fixed inset-0 z-50 flex h-screen w-screen items-center justify-center bg-black'
            : isNativeFullscreen
              ? 'relative flex h-screen w-screen items-center justify-center bg-black'
              : `relative w-full overflow-hidden rounded-lg border border-[#1E293B] bg-[#060A14] ${
                  !isPanelOpen ? 'aspect-video max-h-[76vh] mx-auto' : 'aspect-video'
                }`
        }
      >
        {youtubeId ? (
          <div
            ref={playerMountRef}
            className={
              isFullscreen
                ? 'h-full w-full [&>iframe]:h-full [&>iframe]:w-full'
                : 'h-full w-full [&>iframe]:h-full [&>iframe]:w-full'
            }
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center px-5 pb-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#1E293B] bg-[#111827] text-[#94A3B8]">
              <Youtube className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-medium text-[#E2E8F0]">
              Paste a YouTube link above to start
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#94A3B8]">
              MloSub checks original captions first and processes video audio if none exist. Works immediately without signing in.
            </p>
          </div>
        )}

        {/* Top-right Subtitle-Safe Fullscreen Toggle Button */}
        {(youtubeId || hasCues) && !isProcessing && (
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen with subtitles'}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen with subtitles (F)'}
            className={`absolute right-3 top-3 z-30 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/70 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/90 cursor-pointer ${
              isFullscreen ? 'opacity-90' : 'opacity-80 hover:opacity-100'
            }`}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Exit</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Fullscreen</span>
              </>
            )}
          </button>
        )}

        {/* Processing Overlay */}
        {isProcessing && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#060A14]/70 backdrop-blur-[2px] px-4">
            <div className="flex items-center gap-2.5 rounded-md border border-[#1E293B] bg-[#111827] px-4 py-2.5 text-xs font-medium text-[#F8FAFC] shadow-lg text-center">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#3B82F6]" aria-hidden="true" />
              <span>{processingLabel || 'Processing video subtitles...'}</span>
            </div>
          </div>
        )}

        {/* Live Subtitle Overlay (rendered INSIDE fullscreen container so it always stays visible!) */}
        {!isProcessing && (
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center px-3 sm:px-8 ${
              isFullscreen
                ? 'pb-16 sm:pb-20 pt-14'
                : youtubeId
                  ? 'pb-12 sm:pb-14 pt-10'
                  : 'pb-4 sm:pb-6 pt-8'
            } ${
              captionBoxed
                ? ''
                : 'bg-gradient-to-t from-black/85 via-black/45 to-transparent'
            }`}
          >
            {activeCue ? (
              <div
                className={`mx-auto flex max-w-[92%] flex-col items-center gap-1 text-center ${
                  captionBoxed ? 'rounded-md bg-black/85 px-3 py-1.5 sm:px-5 sm:py-2.5 backdrop-blur-[2px]' : ''
                }`}
              >
                {showTranslated && (
                  <p
                    dir={targetDir}
                    className={`font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${scaleClass.translated}`}
                  >
                    {activeCue.translatedText}
                  </p>
                )}
                {showOriginal && (
                  <p
                    className={`${
                      showTranslated ? 'text-slate-300' : 'text-white font-medium'
                    } drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                      showTranslated ? scaleClass.original : scaleClass.translated
                    }`}
                  >
                    {activeCue.originalText}
                  </p>
                )}
                {!showTranslated && !showOriginal && (
                  <p className={`text-slate-100 ${scaleClass.original}`}>
                    {activeCue.originalText}
                  </p>
                )}
              </div>
            ) : !youtubeId ? null : !hasCues ? (
              <div className="flex items-center gap-1.5 rounded bg-black/65 px-3 py-1 text-xs text-slate-300">
                <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Translated captions will appear here</span>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Compact Responsive Control Bar */}
      <div className="flex flex-col gap-3 rounded-lg border border-[#1E293B] bg-[#111827] p-3">
        {/* Scrubber */}
        <div className="flex items-center gap-2.5">
          <span className="w-10 text-right font-mono text-[11px] sm:text-xs text-[#CBD5E1] tabular-nums">
            {formatShortTime(currentTimeMs)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1000, totalDurationMs)}
            step={100}
            value={Math.min(currentTimeMs, Math.max(1000, totalDurationMs))}
            disabled={!hasCues && !youtubeId}
            onChange={(e) => handleScrub(Number(e.target.value))}
            aria-label="Seek video position"
            className="h-1.5 flex-1 min-w-0 cursor-pointer appearance-none rounded-full bg-[#1E293B] accent-[#2563EB] disabled:cursor-not-allowed disabled:opacity-40"
          />
          <span className="w-10 font-mono text-[11px] sm:text-xs text-[#94A3B8] tabular-nums">
            {formatShortTime(totalDurationMs)}
          </span>
        </div>

        {/* Transport row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevClick}
              disabled={!hasCues}
              aria-label="Previous subtitle"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1E293B] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!hasCues && !youtubeId}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleNextClick}
              disabled={!hasCues}
              aria-label="Next subtitle"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1E293B] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <select
              value={playbackRate}
              onChange={(e) => onChangePlaybackRate(Number(e.target.value))}
              aria-label="Playback speed"
              className="h-8 rounded-md border border-[#1E293B] bg-[#0B1120] px-2 font-mono text-xs text-[#CBD5E1] tabular-nums focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer"
            >
              <option value={0.75}>0.75x</option>
              <option value={1}>1.0x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
              <option value={2}>2.0x</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-0.5 rounded-md border border-[#1E293B] bg-[#0B1120] p-0.5"
              role="group"
              aria-label="Subtitle display mode"
            >
              {(
                [
                  { id: 'translated', label: 'Translated' },
                  { id: 'bilingual', label: 'Bilingual' },
                  { id: 'original', label: 'Original' },
                ] as Array<{ id: SubtitleMode; label: string }>
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeSubtitleMode(mode.id)}
                  className={`rounded px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    subtitleMode === mode.id
                      ? 'bg-[#1E293B] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex items-center gap-0.5 rounded-md border border-[#1E293B] bg-[#0B1120] p-0.5"
              role="group"
              aria-label="Caption size"
            >
              {(['sm', 'md', 'lg'] as SubtitleScale[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => onChangeSubtitleScale(size)}
                  className={`rounded px-2 py-1 text-xs font-medium uppercase whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    subtitleScale === size
                      ? 'bg-[#1E293B] text-white'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCaptionBoxed((prev) => !prev)}
              className="h-8 rounded-md border border-[#1E293B] bg-[#0B1120] px-2.5 text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {captionBoxed ? 'Boxed' : 'Scrim'}
            </button>

            <div className="inline-flex h-8 items-center rounded-md border border-[#1E293B] bg-[#0B1120]">
              <button
                type="button"
                onClick={() => onAdjustOffset(-500)}
                aria-label="Show captions 0.5 seconds earlier"
                className="flex h-full w-7 items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <Minus className="h-3 w-3" aria-hidden="true" />
              </button>
              <span className="min-w-[42px] text-center font-mono text-[11px] text-[#CBD5E1] tabular-nums">
                {offsetMs === 0 ? '0.0s' : `${offsetMs > 0 ? '+' : ''}${(offsetMs / 1000).toFixed(1)}s`}
              </span>
              <button
                type="button"
                onClick={() => onAdjustOffset(500)}
                aria-label="Show captions 0.5 seconds later"
                className="flex h-full w-7 items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
