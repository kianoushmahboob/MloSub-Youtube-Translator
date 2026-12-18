import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Edit3,
  FileAudio,
  Loader2,
  PanelRightClose,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { findLanguageByName, SAMPLE_TRANSCRIPTS } from '../lib/constants';
import {
  buildSRT,
  buildTXT,
  buildVTT,
  downloadTextFile,
  formatShortTime,
  parseTranscript,
  sanitizeFilename,
} from '../lib/subtitles';
import type { SubtitleCue, TranslationTone } from '../types';

interface TranscriptPaneProps {
  paneTab: 'subtitles' | 'fallback';
  onChangePaneTab: (tab: 'subtitles' | 'fallback') => void;
  title: string;
  targetLang: string;
  tone: TranslationTone;
  onChangeTone: (value: TranslationTone) => void;
  sourceText: string;
  onChangeSourceText: (value: string) => void;
  glossaryCount: number;
  cues: SubtitleCue[];
  activeCueId: string | null;
  isProcessing: boolean;
  hasUnsavedChanges?: boolean;
  isSavingDrive?: boolean;
  error: string | null;
  onClearError: () => void;
  onCollapsePanel: () => void;
  onSaveToDrive?: () => void;
  onTranslateManual: () => void;
  onRetranslateCues: () => void;
  onUploadAudioFile: (file: File) => void;
  onSelectSample: (sampleId: string) => void;
  onSeekCue: (cue: SubtitleCue) => void;
  onUpdateCueTranslation: (cueId: string, translatedText: string) => void;
  onNotify: (message: string) => void;
}

export function TranscriptPane({
  paneTab,
  onChangePaneTab,
  title,
  targetLang,
  tone,
  onChangeTone,
  sourceText,
  onChangeSourceText,
  glossaryCount,
  cues,
  activeCueId,
  isProcessing,
  hasUnsavedChanges = false,
  isSavingDrive = false,
  error,
  onClearError,
  onCollapsePanel,
  onSaveToDrive,
  onTranslateManual,
  onRetranslateCues,
  onUploadAudioFile,
  onSelectSample,
  onSeekCue,
  onUpdateCueTranslation,
  onNotify,
}: TranscriptPaneProps) {
  const captionFileRef = useRef<HTMLInputElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const targetDir = findLanguageByName(targetLang).dir ?? 'ltr';
  const parsedPreview = useMemo(() => parseTranscript(sourceText), [sourceText]);

  const filteredCues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return cues;
    return cues.filter(
      (cue) =>
        cue.originalText.toLowerCase().includes(q) ||
        cue.translatedText.toLowerCase().includes(q)
    );
  }, [cues, searchQuery]);

  useEffect(() => {
    if (!exportOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportOpen]);

  useEffect(() => {
    if (paneTab !== 'subtitles' || !activeCueId || editingCueId) return;
    activeRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeCueId, paneTab, editingCueId]);

  const handleCaptionFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const content = await file.text();
      onChangeSourceText(content);
      onNotify(`Loaded ${file.name}`);
    } catch {
      onNotify('Could not read caption file.');
    }
  };

  const handleCopyAll = async () => {
    if (cues.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildTXT(cues, 'translated'));
      setCopied(true);
      onNotify('Copied translated subtitles');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Clipboard access blocked.');
    }
  };

  const handleExport = (format: 'srt' | 'vtt' | 'txt', mode: 'translated' | 'bilingual') => {
    const base = sanitizeFilename(title || 'mlosub-subtitles');
    if (format === 'srt') {
      downloadTextFile(`${base}.srt`, buildSRT(cues, mode), 'application/x-subrip;charset=utf-8');
    } else if (format === 'vtt') {
      downloadTextFile(`${base}.vtt`, buildVTT(cues, mode), 'text/vtt;charset=utf-8');
    } else {
      downloadTextFile(`${base}.txt`, buildTXT(cues, mode), 'text/plain;charset=utf-8');
    }
    setExportOpen(false);
    onNotify(`Downloaded ${base}.${format}`);
  };

  const startEdit = (cue: SubtitleCue) => {
    setEditingCueId(cue.id);
    setDraftText(cue.translatedText || cue.originalText);
  };

  const saveEdit = (cueId: string) => {
    onUpdateCueTranslation(cueId, draftText.trim());
    setEditingCueId(null);
    setDraftText('');
  };

  return (
    <section
      className="flex w-full min-w-0 flex-col rounded-lg border border-[#1E293B] bg-[#111827] max-h-[540px] lg:h-[calc(100vh-9.5rem)] lg:max-h-none lg:min-h-[500px]"
      aria-label="Translated subtitle list and manual upload options"
    >
      {/* Row 1: Tabs + Collapse button (never overflows!) */}
      <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] px-3 py-2.5">
        <div
          className="inline-flex min-w-0 items-center gap-0.5 rounded-md border border-[#1E293B] bg-[#0B1120] p-0.5"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={paneTab === 'subtitles'}
            onClick={() => onChangePaneTab('subtitles')}
            className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              paneTab === 'subtitles'
                ? 'bg-[#1E293B] text-white'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Subtitles{cues.length > 0 ? ` (${cues.length})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={paneTab === 'fallback'}
            onClick={() => onChangePaneTab('fallback')}
            className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              paneTab === 'fallback'
                ? 'bg-[#1E293B] text-white'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Paste / Upload
          </button>
        </div>

        <button
          type="button"
          onClick={onCollapsePanel}
          aria-label="Hide subtitles panel to expand video"
          title="Expand video (hide panel)"
          className="hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#1E293B] bg-[#0B1120] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white cursor-pointer"
        >
          <PanelRightClose className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          role="alert"
          className="mx-3 mt-3 flex items-start justify-between gap-2 rounded-md border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-2 text-xs text-red-200"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onClearError}
            aria-label="Dismiss error"
            className="text-red-200 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* SUBTITLES TAB */}
      {paneTab === 'subtitles' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {hasUnsavedChanges && onSaveToDrive && cues.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-[#2563EB]/30 bg-[#2563EB]/10 px-3 py-2 text-xs">
              <span className="text-[#BFDBFE]">Unsaved changes</span>
              <button
                type="button"
                disabled={isSavingDrive}
                onClick={onSaveToDrive}
                className="rounded bg-[#2563EB] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#3B82F6] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {isSavingDrive ? 'Saving...' : 'Update in Drive'}
              </button>
            </div>
          )}

          {/* Row 2: Dedicated Search + Re-translate + Copy + Export toolbar (zero overflow!) */}
          {cues.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#1E293B] px-3 py-2">
              <div className="relative min-w-[140px] flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search captions"
                  className="h-8 w-full rounded-md border border-[#1E293B] bg-[#0B1120] pl-8 pr-7 text-xs text-[#F8FAFC] placeholder-[#64748B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0" ref={exportMenuRef}>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={onRetranslateCues}
                  title={`Re-translate to ${targetLang}`}
                  aria-label={`Re-translate to ${targetLang}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1E293B] bg-[#0B1120] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isProcessing ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyAll}
                  title="Copy translated subtitles"
                  aria-label="Copy translated subtitles"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1E293B] bg-[#0B1120] text-[#CBD5E1] transition-colors hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setExportOpen((prev) => !prev)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B1120] px-2.5 text-xs font-medium text-[#F8FAFC] transition-colors hover:bg-[#1E293B] whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
                    <span>Export</span>
                  </button>

                  {exportOpen && (
                    <div className="absolute right-0 top-9 z-40 w-44 rounded-md border border-[#1E293B] bg-[#0B1120] p-1 shadow-xl">
                      <button
                        type="button"
                        onClick={() => handleExport('srt', 'translated')}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                      >
                        <span>Translated SRT</span>
                        <span className="font-mono text-[11px] text-[#94A3B8]">.srt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport('srt', 'bilingual')}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                      >
                        <span>Bilingual SRT</span>
                        <span className="font-mono text-[11px] text-[#94A3B8]">.srt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport('vtt', 'translated')}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                      >
                        <span>WebVTT</span>
                        <span className="font-mono text-[11px] text-[#94A3B8]">.vtt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport('txt', 'bilingual')}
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
          )}

          {/* Cue List */}
          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[#1E293B]">
            {isProcessing && cues.length === 0 ? (
              <div className="divide-y divide-[#1E293B]">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="flex items-start gap-3 px-4 py-3.5 animate-pulse">
                    <div className="h-4 w-11 rounded bg-[#1E293B]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-4/5 rounded bg-[#1E293B]" />
                      <div className="h-4 w-11/12 rounded bg-[#162033]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : cues.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-medium text-[#F8FAFC]">No subtitles yet</p>
                <p className="mt-1 max-w-xs text-xs text-[#94A3B8]">
                  Paste a YouTube link above. MloSub checks original captions first and processes video audio if needed.
                </p>
                <button
                  type="button"
                  onClick={() => onChangePaneTab('fallback')}
                  className="mt-4 rounded-md border border-[#1E293B] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                >
                  Or paste / upload a file
                </button>
              </div>
            ) : filteredCues.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-[#94A3B8]">
                No lines match “{searchQuery}”.
              </div>
            ) : (
              filteredCues.map((cue) => {
                const isActive = cue.id === activeCueId;
                const isEditing = cue.id === editingCueId;

                return (
                  <div
                    key={cue.id}
                    ref={isActive ? activeRowRef : null}
                    onClick={() => {
                      if (!isEditing) onSeekCue(cue);
                    }}
                    className={`group flex items-start gap-2.5 px-3 py-2.5 transition-colors cursor-pointer ${
                      isActive ? 'bg-[#162033]' : 'hover:bg-[#151D2E]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-11 shrink-0 font-mono text-xs tabular-nums ${
                        isActive ? 'text-[#60A5FA]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {formatShortTime(cue.startMs)}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="break-words text-xs leading-snug text-[#94A3B8]">{cue.originalText}</p>
                      {isEditing ? (
                        <div className="space-y-2 pt-1" onClick={(e) => e.stopPropagation()}>
                          <textarea
                            dir={targetDir}
                            value={draftText}
                            onChange={(e) => setDraftText(e.target.value)}
                            rows={2}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveEdit(cue.id);
                              if (e.key === 'Escape') setEditingCueId(null);
                            }}
                            className="w-full resize-none rounded-md border border-[#3B82F6] bg-[#0B1120] p-2 text-sm text-[#F8FAFC] focus:outline-none"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveEdit(cue.id)}
                              className="rounded bg-[#2563EB] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#3B82F6] cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCueId(null)}
                              className="rounded border border-[#1E293B] px-2.5 py-1 text-xs text-[#CBD5E1] hover:bg-[#1E293B] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p
                          dir={targetDir}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            startEdit(cue);
                          }}
                          className={`break-words text-sm leading-snug ${
                            cue.translatedText ? 'text-[#F8FAFC]' : 'text-[#64748B] italic'
                          }`}
                        >
                          {cue.translatedText || 'Translating...'}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startEdit(cue);
                      }}
                      aria-label="Edit translation"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#94A3B8] opacity-60 transition-colors hover:bg-[#1E293B] hover:text-white hover:opacity-100 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* PASTE / UPLOAD FALLBACK TAB */
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3.5">
          <div className="rounded-md border border-[#1E293B] bg-[#0B1120] p-3">
            <p className="text-xs font-medium text-[#F8FAFC]">Upload local audio or video</p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Use this for private or restricted videos (up to 10 MB). We transcribe speech and translate with timestamps.
            </p>
            <input
              ref={audioFileRef}
              type="file"
              accept="audio/*,video/mp4,video/webm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadAudioFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => audioFileRef.current?.click()}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B] disabled:opacity-40 cursor-pointer"
            >
              <FileAudio className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>Select audio / video file</span>
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#CBD5E1]">Or paste captions / transcript</span>
              <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
                {parsedPreview.cues.length > 0 && (
                  <span className="font-mono tabular-nums">{parsedPreview.cues.length} lines</span>
                )}
                <input
                  ref={captionFileRef}
                  type="file"
                  accept=".srt,.vtt,.txt"
                  onChange={(e) => {
                    void handleCaptionFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => captionFileRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[#93C5FD] hover:text-white cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upload SRT/VTT</span>
                </button>
              </div>
            </div>

            <textarea
              value={sourceText}
              onChange={(e) => onChangeSourceText(e.target.value)}
              placeholder="Paste timestamped YouTube transcript, .srt, .vtt, or plain text..."
              className="min-h-[140px] flex-1 resize-none rounded-md border border-[#1E293B] bg-[#0B1120] p-3 font-mono text-xs leading-relaxed text-[#F8FAFC] placeholder-[#64748B] focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
            />

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
              <span>Sample:</span>
              {SAMPLE_TRANSCRIPTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectSample(s.id)}
                  className="text-[#CBD5E1] underline decoration-[#334155] underline-offset-2 hover:text-white cursor-pointer"
                >
                  {s.sourceLang} → {s.defaultTarget}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B] pt-3">
            <select
              value={tone}
              onChange={(e) => onChangeTone(e.target.value as TranslationTone)}
              aria-label="Translation style"
              className="h-8 rounded-md border border-[#1E293B] bg-[#0B1120] px-2 text-xs text-[#CBD5E1] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer"
            >
              <option value="natural">Natural style</option>
              <option value="concise">Concise captions</option>
              <option value="literal">Literal phrasing</option>
            </select>

            <button
              type="button"
              onClick={onTranslateManual}
              disabled={isProcessing || parsedPreview.cues.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Translating...</span>
                </>
              ) : (
                <span>Translate text</span>
              )}
            </button>
          </div>
          {glossaryCount > 0 && (
            <p className="text-[11px] text-[#94A3B8]">
              {glossaryCount} glossary {glossaryCount === 1 ? 'rule' : 'rules'} active for {targetLang}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
