import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Download,
  Edit3,
  ExternalLink,
  HardDrive,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { LANGUAGES } from '../lib/constants';
import { buildSRT, downloadTextFile, formatShortTime, sanitizeFilename } from '../lib/subtitles';
import type { TranslationSession } from '../types';

interface LibraryViewProps {
  sessions: TranslationSession[];
  activeSessionId: string;
  isDriveConnected: boolean;
  isSigningIn: boolean;
  isLoadingDrive: boolean;
  driveError: string | null;
  driveFolderUrl: string;
  onConnectDrive: () => void;
  onRefreshDrive: () => void;
  onOpenSession: (session: TranslationSession) => void;
  onRequestRename: (session: TranslationSession, newTitle: string) => void;
  onRequestDelete: (session: TranslationSession) => void;
  onSaveLocalToDrive?: (session: TranslationSession) => void;
  onStartNew: () => void;
  onNotify: (message: string) => void;
}

export function LibraryView({
  sessions,
  activeSessionId,
  isDriveConnected,
  isSigningIn,
  isLoadingDrive,
  driveError,
  driveFolderUrl,
  onConnectDrive,
  onRefreshDrive,
  onOpenSession,
  onRequestRename,
  onRequestDelete,
  onSaveLocalToDrive,
  onStartNew,
  onNotify,
}: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const usedLanguages = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      set.add(s.targetLang);
    }
    return Array.from(set).sort();
  }, [sessions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions
      .filter((s) => {
        if (langFilter !== 'All' && s.targetLang !== langFilter) return false;
        if (!q) return true;
        return (
          s.title.toLowerCase().includes(q) ||
          s.targetLang.toLowerCase().includes(q) ||
          (s.detectedSourceLang || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [sessions, search, langFilter]);

  const startRename = (session: TranslationSession) => {
    setEditingId(session.id);
    setDraftTitle(session.title);
  };

  const commitRename = (session: TranslationSession) => {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== session.title) {
      onRequestRename(session, trimmed);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const handleDownloadSessionSrt = (session: TranslationSession) => {
    const base = sanitizeFilename(session.title || 'mlosub-subtitles');
    downloadTextFile(`${base}.srt`, buildSRT(session.cues, 'translated'), 'application/x-subrip;charset=utf-8');
    onNotify(`Downloaded ${base}.srt`);
  };

  const formatDate = (ts: number) =>
    new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(ts));

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-3 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Library
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            {isDriveConnected
              ? 'Showing translations saved on this device and inside your MloSub folder on Google Drive.'
              : 'Saved locally in this browser. Connect Google Drive anytime if you want cloud backup.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDriveConnected ? (
            <>
              <button
                type="button"
                onClick={onRefreshDrive}
                disabled={isLoadingDrive}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingDrive ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Sync Drive</span>
              </button>
              <a
                href={driveFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white whitespace-nowrap"
              >
                <span>Open folder</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </>
          ) : (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={onConnectDrive}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <HardDrive className="h-3.5 w-3.5 text-[#60A5FA]" aria-hidden="true" />
              <span>{isSigningIn ? 'Connecting...' : 'Connect Google Drive (optional)'}</span>
            </button>
          )}
        </div>
      </div>

      {driveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#D97706]/40 bg-[#D97706]/10 px-4 py-3 text-xs text-amber-100"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span>{driveError}</span>
          </div>
          {isDriveConnected && (
            <button
              type="button"
              onClick={onRefreshDrive}
              className="underline text-amber-50 hover:text-white whitespace-nowrap cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved titles or languages"
            className="h-9 w-full rounded-md border border-[#1E293B] bg-[#111827] pl-9 pr-8 text-sm text-[#F8FAFC] placeholder-[#64748B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          aria-label="Filter by target language"
          className="h-9 rounded-md border border-[#1E293B] bg-[#111827] px-3 text-sm text-[#CBD5E1] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer"
        >
          <option value="All">All target languages</option>
          {(usedLanguages.length > 0 ? usedLanguages : LANGUAGES.map((l) => l.name)).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
          {sessions.length} {sessions.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {isLoadingDrive && sessions.length === 0 ? (
        <div className="divide-y divide-[#1E293B] overflow-hidden rounded-lg border border-[#1E293B] bg-[#111827]">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="flex items-center justify-between px-5 py-4 animate-pulse">
              <div className="space-y-2">
                <div className="h-4 w-64 rounded bg-[#1E293B]" />
                <div className="h-3 w-44 rounded bg-[#162033]" />
              </div>
              <div className="h-8 w-20 rounded bg-[#1E293B]" />
            </div>
          ))}
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-20 text-center">
          <p className="text-base font-medium text-[#F8FAFC]">No saved translations yet</p>
          <p className="mt-1 max-w-sm text-sm text-[#94A3B8]">
            Translate your first YouTube video in the Studio and it will automatically be saved on this browser{isDriveConnected ? ' and Google Drive' : ''}.
          </p>
          <button
            type="button"
            onClick={onStartNew}
            className="mt-5 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#3B82F6] cursor-pointer"
          >
            Open Studio
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-14 text-center text-sm text-[#94A3B8]">
          No saved sessions match your current filter.
        </div>
      ) : (
        <div className="divide-y divide-[#1E293B] overflow-hidden rounded-lg border border-[#1E293B] bg-[#111827]">
          {filtered.map((session) => {
            const duration =
              session.cues.length > 0
                ? session.cues[session.cues.length - 1].endMs
                : 0;
            const isCurrent = session.id === activeSessionId;
            const isEditing = session.id === editingId;

            return (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[#151D2E] sm:gap-4 sm:px-5 sm:py-4"
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex items-center gap-2 max-w-md">
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(session);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="h-8 flex-1 rounded border border-[#3B82F6] bg-[#0B1120] px-2.5 text-sm text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitRename(session)}
                        aria-label="Save title"
                        className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#2563EB] text-white hover:bg-[#3B82F6] cursor-pointer"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                        className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#1E293B] text-[#CBD5E1] hover:bg-[#1E293B] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenSession(session)}
                      className="group flex max-w-full min-w-0 items-center gap-2 text-left cursor-pointer"
                    >
                      <span className="truncate font-display text-sm font-semibold text-[#F8FAFC] group-hover:text-[#60A5FA]">
                        {session.title}
                      </span>
                      {isCurrent && (
                        <span className="shrink-0 text-xs text-[#60A5FA] whitespace-nowrap">· Open</span>
                      )}
                    </button>
                  )}

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                    <span>{session.driveFileId ? 'Google Drive' : 'This browser'}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {session.detectedSourceLang || session.sourceLang || 'Auto'} to{' '}
                      {session.targetLang}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{session.cues.length} cues</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatShortTime(duration)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDate(session.updatedAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isDriveConnected && !session.driveFileId && onSaveLocalToDrive && (
                    <button
                      type="button"
                      onClick={() => onSaveLocalToDrive(session)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-[#1E293B] px-2.5 text-xs font-medium text-[#93C5FD] hover:bg-[#1E293B] hover:text-white whitespace-nowrap cursor-pointer"
                    >
                      <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save to Drive</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadSessionSrt(session)}
                    aria-label="Download SRT subtitle"
                    title="Download .SRT"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSession(session)}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-[#1E293B] px-3 text-xs font-medium text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white whitespace-nowrap cursor-pointer"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startRename(session)}
                    aria-label="Rename session"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1E293B] hover:text-white cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestDelete(session)}
                    aria-label="Delete session"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#DC2626]/15 hover:text-[#EF4444] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
