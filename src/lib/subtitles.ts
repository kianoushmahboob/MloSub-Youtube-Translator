import type { SubtitleCue } from '../types';

export function extractYouTubeId(url: string): string | null {
  if (!url.trim()) return null;
  const value = url.trim();
  // Direct 11-char ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) {
    return value;
  }
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v');
      if (markerIdx >= 0 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseTimestampToMs(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 2) {
    const minutes = Number(parts[0]) || 0;
    const seconds = Number(parts[1]) || 0;
    return Math.round((minutes * 60 + seconds) * 1000);
  }
  if (parts.length === 3) {
    const hours = Number(parts[0]) || 0;
    const minutes = Number(parts[1]) || 0;
    const seconds = Number(parts[2]) || 0;
    return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
  }
  return 0;
}

function makeId(index: number): string {
  return `cue-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

function cleanVttLine(line: string): string {
  return line.replace(/<[^>]+>/g, '').trim();
}

function parseSrtOrVtt(input: string): SubtitleCue[] {
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\uFEFF/, '');
  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block && !/^WEBVTT/i.test(block) && !/^NOTE\b/i.test(block));

  const cues: SubtitleCue[] = [];
  const timeRangeRegex = /((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeLineIndex = lines.findIndex((line) => timeRangeRegex.test(line));
    if (timeLineIndex === -1) continue;

    const match = lines[timeLineIndex].match(timeRangeRegex);
    if (!match) continue;

    const startMs = parseTimestampToMs(match[1]);
    const endMs = Math.max(startMs + 800, parseTimestampToMs(match[2]));
    const textLines = lines
      .slice(timeLineIndex + 1)
      .map(cleanVttLine)
      .filter(Boolean);

    if (textLines.length === 0) continue;

    cues.push({
      id: makeId(cues.length),
      index: cues.length + 1,
      startMs,
      endMs,
      originalText: textLines.join(' '),
      translatedText: '',
    });
  }

  return cues;
}

function parseTimestampedLines(input: string): SubtitleCue[] {
  const lines = input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const inlineRegex = /^(?:\[|\()?(?:(\d{1,2}:\d{2}(?::\d{2})?))(?:\]|\))?\s*[-–—]?\s*(.+)$/;
  const standaloneTimeRegex = /^(?:\[|\()?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|\))?$/;

  const entries: Array<{ startMs: number; text: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const standalone = lines[i].match(standaloneTimeRegex);
    if (standalone) {
      const textParts: string[] = [];
      let j = i + 1;
      while (j < lines.length && !standaloneTimeRegex.test(lines[j]) && !inlineRegex.test(lines[j])) {
        textParts.push(lines[j]);
        j++;
      }
      if (textParts.length > 0) {
        entries.push({
          startMs: parseTimestampToMs(standalone[1]),
          text: textParts.join(' '),
        });
      }
      i = j - 1;
      continue;
    }

    const inline = lines[i].match(inlineRegex);
    if (inline) {
      entries.push({
        startMs: parseTimestampToMs(inline[1]),
        text: inline[2].trim(),
      });
    } else if (entries.length > 0) {
      entries[entries.length - 1].text += ` ${lines[i]}`;
    }
  }

  if (entries.length === 0) return [];

  return entries.map((entry, idx) => {
    const nextStart = entries[idx + 1]?.startMs;
    const wordCount = entry.text.split(/\s+/).filter(Boolean).length;
    const estimatedDuration = Math.max(2500, Math.min(10000, wordCount * 420 + 1200));
    const endMs =
      typeof nextStart === 'number' && nextStart > entry.startMs
        ? nextStart
        : entry.startMs + estimatedDuration;

    return {
      id: makeId(idx),
      index: idx + 1,
      startMs: entry.startMs,
      endMs,
      originalText: entry.text,
      translatedText: '',
    };
  });
}

function parsePlainText(input: string): SubtitleCue[] {
  const cleaned = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) return [];

  const rawSegments: string[] = [];
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.length <= 160) {
      rawSegments.push(line);
      continue;
    }
    const sentences = line.match(/[^.!?。！？]+[.!?。！？]?/g) ?? [line];
    let buffer = '';
    for (const sentence of sentences) {
      const part = sentence.trim();
      if (!part) continue;
      if (!buffer) {
        buffer = part;
      } else if ((buffer + ' ' + part).length <= 150) {
        buffer += ' ' + part;
      } else {
        rawSegments.push(buffer);
        buffer = part;
      }
    }
    if (buffer) rawSegments.push(buffer);
  }

  let cursorMs = 0;
  return rawSegments.map((text, idx) => {
    const charFactor = Math.max(2800, Math.min(9000, text.length * 70 + 1400));
    const startMs = cursorMs;
    const endMs = cursorMs + charFactor;
    cursorMs = endMs;
    return {
      id: makeId(idx),
      index: idx + 1,
      startMs,
      endMs,
      originalText: text,
      translatedText: '',
    };
  });
}

export function parseTranscript(input: string): {
  format: 'srt-vtt' | 'timestamped' | 'plain' | 'empty';
  cues: SubtitleCue[];
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { format: 'empty', cues: [] };
  }

  if (/-->/.test(trimmed)) {
    const parsed = parseSrtOrVtt(trimmed);
    if (parsed.length > 0) {
      return { format: 'srt-vtt', cues: parsed };
    }
  }

  const timestamped = parseTimestampedLines(trimmed);
  if (timestamped.length > 0) {
    return { format: 'timestamped', cues: timestamped };
  }

  return { format: 'plain', cues: parsePlainText(trimmed) };
}

export function formatShortTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatSrtTime(ms: number, separator: ',' | '.' = ','): string {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const milli = safe % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${separator}${String(milli).padStart(3, '0')}`;
}

export function buildSRT(cues: SubtitleCue[], mode: 'translated' | 'bilingual' | 'original' = 'translated'): string {
  return cues
    .map((cue, idx) => {
      const text =
        mode === 'original'
          ? cue.originalText
          : mode === 'bilingual'
            ? `${cue.translatedText || cue.originalText}\n${cue.originalText}`
            : cue.translatedText || cue.originalText;
      return `${idx + 1}\n${formatSrtTime(cue.startMs, ',')} --> ${formatSrtTime(cue.endMs, ',')}\n${text}`;
    })
    .join('\n\n');
}

export function buildVTT(cues: SubtitleCue[], mode: 'translated' | 'bilingual' | 'original' = 'translated'): string {
  const body = cues
    .map((cue) => {
      const text =
        mode === 'original'
          ? cue.originalText
          : mode === 'bilingual'
            ? `${cue.translatedText || cue.originalText}\n${cue.originalText}`
            : cue.translatedText || cue.originalText;
      return `${formatSrtTime(cue.startMs, '.')} --> ${formatSrtTime(cue.endMs, '.')}\n${text}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

export function buildTXT(cues: SubtitleCue[], mode: 'translated' | 'bilingual' | 'original' = 'bilingual'): string {
  return cues
    .map((cue) => {
      const stamp = `[${formatShortTime(cue.startMs)}]`;
      if (mode === 'original') return `${stamp} ${cue.originalText}`;
      if (mode === 'translated') return `${stamp} ${cue.translatedText || cue.originalText}`;
      return `${stamp} ${cue.originalText}\n       ${cue.translatedText || '—'}`;
    })
    .join('\n\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'mlosub-subtitles'
  );
}
