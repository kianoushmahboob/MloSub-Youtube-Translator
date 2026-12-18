import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { LANGUAGES } from '../lib/constants';
import type { GlossaryEntry } from '../types';

interface GlossaryViewProps {
  entries: GlossaryEntry[];
  isDriveConnected: boolean;
  isLoading: boolean;
  isSaving: boolean;
  onAddEntry: (sourceTerm: string, targetTerm: string, targetLang: string) => void;
  onRequestDeleteEntry: (entry: GlossaryEntry) => void;
}

export function GlossaryView({
  entries,
  isDriveConnected,
  isLoading,
  isSaving,
  onAddEntry,
  onRequestDeleteEntry,
}: GlossaryViewProps) {
  const [sourceTerm, setSourceTerm] = useState('');
  const [targetTerm, setTargetTerm] = useState('');
  const [targetLang, setTargetLang] = useState('All');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const s = sourceTerm.trim();
    const t = targetTerm.trim();
    if (!s || !t) return;
    onAddEntry(s, t, targetLang);
    setSourceTerm('');
    setTargetTerm('');
  };

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          Translation Glossary
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          {isDriveConnected
            ? 'Lock in preferred translations for names and terms. Synced to your browser and Google Drive.'
            : 'Lock in preferred translations for names and terms. Saved locally in this browser.'}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="grid gap-3 rounded-lg border border-[#1E293B] bg-[#111827] p-4 sm:grid-cols-[1fr_1fr_170px_auto] sm:items-end"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#CBD5E1]">Original term</span>
          <input
            type="text"
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
            placeholder="e.g. microrred solar"
            className="h-9 rounded-md border border-[#1E293B] bg-[#0B1120] px-3 text-sm text-[#F8FAFC] placeholder-[#64748B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#CBD5E1]">Preferred translation</span>
          <input
            type="text"
            value={targetTerm}
            onChange={(e) => setTargetTerm(e.target.value)}
            placeholder="e.g. solar microgrid"
            className="h-9 rounded-md border border-[#1E293B] bg-[#0B1120] px-3 text-sm text-[#F8FAFC] placeholder-[#64748B] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#CBD5E1]">Language scope</span>
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="h-9 rounded-md border border-[#1E293B] bg-[#0B1120] px-2.5 text-sm text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3B82F6] cursor-pointer"
          >
            <option value="All">All languages</option>
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.name}>
                {lang.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          disabled={isSaving || !sourceTerm.trim() || !targetTerm.trim()}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#2563EB] px-4 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? 'Saving...' : 'Add rule'}</span>
        </button>
      </form>

      {isLoading && entries.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] p-6 animate-pulse space-y-3">
          <div className="h-4 w-full rounded bg-[#1E293B]" />
          <div className="h-4 w-5/6 rounded bg-[#162033]" />
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-16 text-center">
          <p className="text-sm font-medium text-[#F8FAFC]">No glossary rules yet</p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Add brand names, speaker nicknames, or specialized terms above to keep translations consistent across videos.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#1E293B] bg-[#111827]">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="border-b border-[#1E293B] text-xs font-medium text-[#94A3B8]">
              <tr>
                <th className="px-4 py-3">Original term</th>
                <th className="px-4 py-3">Preferred translation</th>
                <th className="px-4 py-3">Scope</th>
                <th className="w-14 px-4 py-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {entries.map((entry) => (
                <tr key={entry.id} className="transition-colors hover:bg-[#151D2E]">
                  <td className="px-4 py-3 font-medium text-[#F8FAFC]">{entry.sourceTerm}</td>
                  <td className="px-4 py-3 text-[#CBD5E1]">{entry.targetTerm}</td>
                  <td className="px-4 py-3 text-xs text-[#94A3B8]">{entry.targetLang}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => onRequestDeleteEntry(entry)}
                      aria-label={`Delete glossary rule ${entry.sourceTerm}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded text-[#94A3B8] hover:bg-[#DC2626]/15 hover:text-[#EF4444] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
