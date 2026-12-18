import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini client for subtitle translation and video/audio processing
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_CAPTION_HOSTS = ['.youtube.com', 'youtube.com', '.google.com', 'google.com'];

type TranslationTone = 'natural' | 'concise' | 'literal';
type ProcessingMode = 'auto' | 'captions' | 'audio';

interface CuePayload {
  id: string;
  originalText: string;
  startMs?: number;
  endMs?: number;
}

interface RawCaptionCue {
  startMs: number;
  endMs: number;
  originalText: string;
}

interface GlossaryRuleInput {
  sourceTerm: string;
  targetTerm: string;
}

interface TranslateRequestBody {
  cues?: CuePayload[];
  sourceLang?: string;
  targetLang?: string;
  tone?: TranslationTone;
  glossary?: GlossaryRuleInput[];
}

interface YouTubeProcessRequestBody {
  url?: string;
  targetLang?: string;
  tone?: TranslationTone;
  mode?: ProcessingMode;
  glossary?: GlossaryRuleInput[];
}

interface TranscribeAudioRequestBody {
  audioBase64?: string;
  mimeType?: string;
  targetLang?: string;
  tone?: TranslationTone;
  glossary?: GlossaryRuleInput[];
}

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
}

function extractYouTubeId(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (YOUTUBE_ID_REGEX.test(value)) return value;
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return YOUTUBE_ID_REGEX.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && YOUTUBE_ID_REGEX.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v');
      if (markerIdx >= 0 && parts[markerIdx + 1] && YOUTUBE_ID_REGEX.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function isAllowedCaptionUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_CAPTION_HOSTS.some((allowed) =>
      allowed.startsWith('.') ? host.endsWith(allowed) : host === allowed
    );
  } catch {
    return false;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeGlossary(glossary?: GlossaryRuleInput[]): string[] {
  if (!Array.isArray(glossary)) return [];
  return glossary
    .filter(
      (g) =>
        g &&
        typeof g.sourceTerm === 'string' &&
        typeof g.targetTerm === 'string' &&
        g.sourceTerm.trim() &&
        g.targetTerm.trim()
    )
    .slice(0, 100)
    .map((g) => `"${g.sourceTerm.trim()}" => "${g.targetTerm.trim()}"`);
}

function getToneInstruction(tone: TranslationTone): string {
  if (tone === 'concise') {
    return 'Keep each subtitle concise and punchy for comfortable on-screen reading speed while preserving exact meaning.';
  }
  if (tone === 'literal') {
    return 'Translate faithfully and closely to the original phrasing and sentence structure.';
  }
  return 'Translate naturally into clear, idiomatic subtitle phrasing that feels native on screen.';
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message: 'API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Unable to authenticate with the translation service. Check your API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'Requested translation model was not found.',
    };
  }
  return {
    status: 502,
    message: raw.length > 240 ? 'Upstream service returned an error. Please retry.' : raw,
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isTransient =
        msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('network');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
    }
  }
  throw lastError;
}

async function fetchVideoTitle(videoId: string): Promise<string> {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return '';
    const data = (await res.json()) as { title?: string };
    return typeof data.title === 'string' ? data.title.trim() : '';
  } catch {
    return '';
  }
}

function parseJson3Captions(raw: string): RawCaptionCue[] {
  try {
    const data = JSON.parse(raw) as {
      events?: Array<{
        tStartMs?: number;
        dDurationMs?: number;
        segs?: Array<{ utf8?: string }>;
      }>;
    };
    if (!Array.isArray(data.events)) return [];

    const cues: RawCaptionCue[] = [];
    for (const ev of data.events) {
      if (!Array.isArray(ev.segs) || typeof ev.tStartMs !== 'number') continue;
      const text = decodeHtmlEntities(ev.segs.map((s) => s.utf8 ?? '').join(''));
      if (!text) continue;
      const startMs = Math.max(0, Math.round(ev.tStartMs));
      const dur = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs : 2800;
      cues.push({ startMs, endMs: startMs + Math.round(dur), originalText: text });
    }
    return normalizeCaptionTiming(cues);
  } catch {
    return [];
  }
}

function parseXmlCaptions(raw: string): RawCaptionCue[] {
  const cues: RawCaptionCue[] = [];
  const regex = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const startMs = Math.round(parseFloat(match[1]) * 1000);
    const durMs = Math.round((parseFloat(match[2] || '2.8') || 2.8) * 1000);
    const text = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ''));
    if (!text) continue;
    cues.push({ startMs, endMs: startMs + Math.max(800, durMs), originalText: text });
  }
  return normalizeCaptionTiming(cues);
}

// Clean up overlapping ASR segments and merge tiny 1-2 word fragments for readability
function normalizeCaptionTiming(rawCues: RawCaptionCue[]): RawCaptionCue[] {
  if (rawCues.length === 0) return [];
  const sorted = [...rawCues].sort((a, b) => a.startMs - b.startMs);

  // Merge overly short consecutive fragments into comfortable subtitle lines
  const merged: RawCaptionCue[] = [];
  for (const cue of sorted) {
    const prev = merged[merged.length - 1];
    const shouldMerge =
      prev &&
      cue.startMs - prev.endMs < 700 &&
      prev.originalText.length < 48 &&
      prev.originalText.length + cue.originalText.length < 95 &&
      prev.endMs - prev.startMs < 4800 &&
      !/[.!?。！？]$/.test(prev.originalText);

    if (shouldMerge) {
      prev.originalText = `${prev.originalText} ${cue.originalText}`.replace(/\s+/g, ' ').trim();
      prev.endMs = Math.max(prev.endMs, cue.endMs);
    } else {
      merged.push({ ...cue });
    }
  }

  // Clamp overlaps so subtitles transition cleanly
  for (let i = 0; i < merged.length - 1; i++) {
    if (merged[i].endMs > merged[i + 1].startMs) {
      merged[i].endMs = Math.max(merged[i].startMs + 600, merged[i + 1].startMs - 40);
    }
  }
  return merged;
}

function selectBestTrack(tracks: CaptionTrack[], targetLangName?: string): CaptionTrack | null {
  if (tracks.length === 0) return null;

  // Prefer human-written (non-asr) original tracks first
  const manual = tracks.filter((t) => t.kind !== 'asr' && t.baseUrl);
  const asr = tracks.filter((t) => t.kind === 'asr' && t.baseUrl);

  const targetHint = (targetLangName || '').toLowerCase().slice(0, 2);
  // If manual track matches target or English is present, still prefer manual first (source might already be target, which we still handle smoothly)
  if (manual.length > 0) {
    const nonTarget = manual.find((t) => t.languageCode && !t.languageCode.toLowerCase().startsWith(targetHint));
    return nonTarget || manual[0];
  }
  if (asr.length > 0) {
    const nonTarget = asr.find((t) => t.languageCode && !t.languageCode.toLowerCase().startsWith(targetHint));
    return nonTarget || asr[0];
  }
  return null;
}

function extractTrackName(track: CaptionTrack): string {
  if (track.name?.simpleText) return track.name.simpleText.replace(/\s*\(auto-generated\)/i, '').trim();
  if (Array.isArray(track.name?.runs) && track.name.runs[0]?.text) {
    return track.name.runs[0].text.replace(/\s*\(auto-generated\)/i, '').trim();
  }
  return track.languageCode || 'Unknown';
}

async function fetchOriginalYouTubeCaptions(
  videoId: string,
  targetLangName?: string
): Promise<{
  title: string;
  source: 'captions' | 'captions-asr';
  sourceLang: string;
  cues: RawCaptionCue[];
} | null> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const commonHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  let html = '';
  try {
    const res = await fetch(watchUrl, { headers: commonHeaders, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    html = await res.text();
  } catch {
    return null;
  }

  let title = '';
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  if (titleMatch) {
    title = decodeHtmlEntities(titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, ''));
  }

  let captionTracks: CaptionTrack[] = [];

  // Attempt 1: Innertube ANDROID player endpoint (most reliable for captionTracks)
  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  if (apiKeyMatch?.[1]) {
    try {
      const playerRes = await fetch(
        `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKeyMatch[1])}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'ANDROID',
                clientVersion: '20.10.38',
              },
            },
            videoId,
          }),
          signal: AbortSignal.timeout(9000),
        }
      );
      if (playerRes.ok) {
        const playerJson = (await playerRes.json()) as {
          videoDetails?: { title?: string };
          captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
        };
        if (playerJson.videoDetails?.title && !title) {
          title = playerJson.videoDetails.title;
        }
        const tracks = playerJson.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(tracks) && tracks.length > 0) {
          captionTracks = tracks;
        }
      }
    } catch {
      // Fall through to embedded watch-page JSON
    }
  }

  // Attempt 2: Embedded captionTracks inside watch page HTML
  if (captionTracks.length === 0) {
    const marker = '"captionTracks":';
    const startIdx = html.indexOf(marker);
    if (startIdx !== -1) {
      const arrStart = html.indexOf('[', startIdx + marker.length);
      if (arrStart !== -1) {
        let depth = 0;
        let inStr = false;
        let escaped = false;
        let endIdx = -1;
        for (let i = arrStart; i < html.length && i < arrStart + 50000; i++) {
          const ch = html[i];
          if (escaped) {
            escaped = false;
            continue;
          }
          if (ch === '\\') {
            escaped = true;
            continue;
          }
          if (ch === '"') {
            inStr = !inStr;
            continue;
          }
          if (!inStr) {
            if (ch === '[') depth++;
            else if (ch === ']') {
              depth--;
              if (depth === 0) {
                endIdx = i;
                break;
              }
            }
          }
        }
        if (endIdx !== -1) {
          try {
            const parsed = JSON.parse(html.slice(arrStart, endIdx + 1)) as CaptionTrack[];
            if (Array.isArray(parsed)) captionTracks = parsed;
          } catch {
            // Ignore parse error
          }
        }
      }
    }
  }

  const chosen = selectBestTrack(captionTracks, targetLangName);
  if (!chosen?.baseUrl || !isAllowedCaptionUrl(chosen.baseUrl)) {
    return null;
  }

  const json3Url = chosen.baseUrl.includes('fmt=')
    ? chosen.baseUrl.replace(/fmt=[^&]+/, 'fmt=json3')
    : `${chosen.baseUrl}&fmt=json3`;

  let cues: RawCaptionCue[] = [];
  try {
    const trackRes = await fetch(json3Url, { signal: AbortSignal.timeout(9000) });
    if (trackRes.ok) {
      const body = await trackRes.text();
      if (body.trim().startsWith('{')) {
        cues = parseJson3Captions(body);
      } else {
        cues = parseXmlCaptions(body);
      }
    }
  } catch {
    return null;
  }

  if (cues.length === 0) {
    try {
      const fallbackRes = await fetch(chosen.baseUrl, { signal: AbortSignal.timeout(9000) });
      if (fallbackRes.ok) {
        cues = parseXmlCaptions(await fallbackRes.text());
      }
    } catch {
      return null;
    }
  }

  if (cues.length === 0) return null;

  return {
    title,
    source: chosen.kind === 'asr' ? 'captions-asr' : 'captions',
    sourceLang: extractTrackName(chosen),
    cues,
  };
}

async function translateCueBatch(
  cues: Array<{ id: string; originalText: string }>,
  sourceLang: string,
  targetLang: string,
  tone: TranslationTone,
  glossary: GlossaryRuleInput[]
): Promise<{
  detectedSourceLang: string;
  translations: Array<{ id: string; translatedText: string }>;
}> {
  const glossaryLines = sanitizeGlossary(glossary);
  const glossaryBlock =
    glossaryLines.length > 0
      ? `\nApply these required glossary translations consistently:\n${glossaryLines.join('\n')}`
      : '';

  const sourceDirective =
    sourceLang && sourceLang !== 'auto'
      ? `Source language: ${sourceLang}.`
      : 'Detect the source language automatically.';

  const systemInstruction = [
    'You are an expert YouTube subtitle translator.',
    sourceDirective,
    `Target language: ${targetLang}.`,
    getToneInstruction(tone),
    'Preserve every cue "id" exactly and return one translated item per input cue, in the exact same order.',
    'Do not merge cues, omit cues, or add commentary. Keep bracketed sound cues like [Music] concise and localized.',
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: JSON.stringify({ cues }),
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detectedSourceLang: { type: 'string' },
            translations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  translatedText: { type: 'string' },
                },
                required: ['id', 'translatedText'],
              },
            },
          },
          required: ['detectedSourceLang', 'translations'],
        },
      },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) throw new Error('Translation service returned an empty response.');

  const parsed = JSON.parse(rawText) as {
    detectedSourceLang?: string;
    translations?: Array<{ id: string; translatedText: string }>;
  };

  if (!Array.isArray(parsed.translations)) {
    throw new Error('Unexpected translation response format.');
  }

  return {
    detectedSourceLang: parsed.detectedSourceLang || sourceLang || 'Auto',
    translations: parsed.translations,
  };
}

async function processYouTubeAudioWithGemini(
  videoId: string,
  targetLang: string,
  tone: TranslationTone,
  glossary: GlossaryRuleInput[]
): Promise<{
  detectedSourceLang: string;
  cues: Array<{ id: string; index: number; startMs: number; endMs: number; originalText: string; translatedText: string }>;
}> {
  const glossaryLines = sanitizeGlossary(glossary);
  const glossaryBlock =
    glossaryLines.length > 0
      ? `\nApply these required glossary translations consistently:\n${glossaryLines.join('\n')}`
      : '';

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const systemInstruction = [
    'You listen closely to the spoken audio of the provided YouTube video and create accurately timestamped subtitles.',
    `For every spoken phrase or sentence, provide: startSec (float seconds from 0), endSec (float seconds), originalText (verbatim transcript in the spoken language), and translatedText (translated into ${targetLang}).`,
    getToneInstruction(tone),
    'Break long monologues into natural 2-to-6 second subtitle lines suitable for overlaying on video.',
    'Do not hallucinate speech during music-only or silent stretches.',
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: [
        { type: 'video', uri: canonicalUrl },
        {
          type: 'text',
          text: `Listen to this video's audio, transcribe the spoken dialogue with accurate start/end timestamps in seconds, and translate every subtitle line into ${targetLang}.`,
        },
      ],
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            detectedSourceLang: { type: 'string' },
            cues: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  startSec: { type: 'number' },
                  endSec: { type: 'number' },
                  originalText: { type: 'string' },
                  translatedText: { type: 'string' },
                },
                required: ['startSec', 'endSec', 'originalText', 'translatedText'],
              },
            },
          },
          required: ['detectedSourceLang', 'cues'],
        },
      },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Could not extract speech from this video.');
  }

  const parsed = JSON.parse(rawText) as {
    detectedSourceLang?: string;
    cues?: Array<{
      startSec: number;
      endSec: number;
      originalText: string;
      translatedText: string;
    }>;
  };

  if (!Array.isArray(parsed.cues) || parsed.cues.length === 0) {
    throw new Error('No spoken dialogue was detected in this video.');
  }

  const cues = parsed.cues.map((c, idx) => {
    const startMs = Math.max(0, Math.round((Number(c.startSec) || 0) * 1000));
    const endMs = Math.max(startMs + 800, Math.round((Number(c.endSec) || startMs / 1000 + 2.5) * 1000));
    return {
      id: `yt-${videoId}-${idx}-${Date.now()}`,
      index: idx + 1,
      startMs,
      endMs,
      originalText: String(c.originalText ?? '').trim(),
      translatedText: String(c.translatedText ?? '').trim(),
    };
  });

  return {
    detectedSourceLang: parsed.detectedSourceLang || 'Detected',
    cues,
  };
}

const app = express();
app.use(express.json({ limit: '16mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post(
  '/api/youtube-process',
  async (req: Request<unknown, unknown, YouTubeProcessRequestBody>, res: Response) => {
    const {
      url = '',
      targetLang = 'English',
      tone = 'natural',
      mode = 'auto',
      glossary = [],
    } = req.body ?? {};

    const videoId = extractYouTubeId(url);
    if (!videoId) {
      res.status(400).json({ error: 'Enter a valid public YouTube video link.' });
      return;
    }
    if (typeof targetLang !== 'string' || !targetLang.trim()) {
      res.status(400).json({ error: 'Select a target language.' });
      return;
    }

    try {
      const oembedTitlePromise = fetchVideoTitle(videoId);

      // Step 1: Prefer original YouTube captions when mode allows
      if (mode === 'auto' || mode === 'captions') {
        const captionResult = await fetchOriginalYouTubeCaptions(videoId, targetLang);
        if (captionResult && captionResult.cues.length > 0) {
          const idPrefix = `cap-${videoId}-${Date.now()}`;
          const preparedCues = captionResult.cues.slice(0, 350).map((c, idx) => ({
            id: `${idPrefix}-${idx}`,
            index: idx + 1,
            startMs: c.startMs,
            endMs: c.endMs,
            originalText: c.originalText,
            translatedText: '',
          }));

          // Translate in clean sequential batches to keep responses fast & accurate
          const CHUNK = 45;
          let detectedSourceLang = captionResult.sourceLang;
          for (let start = 0; start < preparedCues.length; start += CHUNK) {
            const slice = preparedCues.slice(start, start + CHUNK);
            const batchResult = await translateCueBatch(
              slice.map((c) => ({ id: c.id, originalText: c.originalText })),
              captionResult.sourceLang,
              targetLang.trim(),
              tone,
              glossary
            );
            if (batchResult.detectedSourceLang && start === 0) {
              detectedSourceLang = batchResult.detectedSourceLang;
            }
            const lookup = new Map(batchResult.translations.map((t) => [t.id, t.translatedText]));
            for (let i = start; i < start + slice.length; i++) {
              const t = lookup.get(preparedCues[i].id);
              if (typeof t === 'string') preparedCues[i].translatedText = t;
            }
          }

          const oembedTitle = await oembedTitlePromise;
          res.json({
            videoId,
            title: oembedTitle || captionResult.title || `YouTube Video (${videoId})`,
            source: captionResult.source,
            detectedSourceLang,
            cues: preparedCues,
          });
          return;
        }

        if (mode === 'captions') {
          res.status(404).json({
            error:
              'No original subtitles were found on this YouTube video. Switch mode to "Auto" or "Process audio" to transcribe the video sound directly.',
          });
          return;
        }
      }

      // Step 2: Process audio/speech directly from the public YouTube video via Gemini
      const audioResult = await processYouTubeAudioWithGemini(
        videoId,
        targetLang.trim(),
        tone,
        glossary
      );
      const oembedTitle = await oembedTitlePromise;

      res.json({
        videoId,
        title: oembedTitle || `YouTube Video (${videoId})`,
        source: 'audio-ai',
        detectedSourceLang: audioResult.detectedSourceLang,
        cues: audioResult.cues,
      });
    } catch (err) {
      console.error('[api/youtube-process] error:', err);
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.post(
  '/api/transcribe-audio',
  async (req: Request<unknown, unknown, TranscribeAudioRequestBody>, res: Response) => {
    const {
      audioBase64,
      mimeType = 'audio/mp3',
      targetLang = 'English',
      tone = 'natural',
      glossary = [],
    } = req.body ?? {};

    if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
      res.status(400).json({ error: 'Provide an audio or video file to transcribe.' });
      return;
    }

    const glossaryLines = sanitizeGlossary(glossary);
    const glossaryBlock =
      glossaryLines.length > 0
        ? `\nApply these required glossary translations consistently:\n${glossaryLines.join('\n')}`
        : '';

    try {
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: [
            'Listen to the uploaded audio and produce accurately timestamped subtitles.',
            `Provide startSec, endSec, originalText (in the original spoken language), and translatedText (in ${targetLang}).`,
            getToneInstruction(tone),
            'Split speech into clean 2-to-6 second lines suitable for on-screen video captions.',
            glossaryBlock,
          ]
            .filter(Boolean)
            .join('\n'),
          input: [
            {
              type: 'audio',
              mime_type: mimeType.startsWith('video/') ? 'audio/mp4' : mimeType,
              data: audioBase64,
            },
            {
              type: 'text',
              text: `Transcribe this audio with timestamps and translate each subtitle line into ${targetLang}.`,
            },
          ],
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                detectedSourceLang: { type: 'string' },
                cues: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      startSec: { type: 'number' },
                      endSec: { type: 'number' },
                      originalText: { type: 'string' },
                      translatedText: { type: 'string' },
                    },
                    required: ['startSec', 'endSec', 'originalText', 'translatedText'],
                  },
                },
              },
              required: ['detectedSourceLang', 'cues'],
            },
          },
          store: false,
        })
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Audio processing returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        detectedSourceLang?: string;
        cues?: Array<{
          startSec: number;
          endSec: number;
          originalText: string;
          translatedText: string;
        }>;
      };

      if (!Array.isArray(parsed.cues) || parsed.cues.length === 0) {
        res.status(400).json({ error: 'No speech detected in the uploaded file.' });
        return;
      }

      const cues = parsed.cues.map((c, idx) => {
        const startMs = Math.max(0, Math.round((Number(c.startSec) || 0) * 1000));
        const endMs = Math.max(
          startMs + 800,
          Math.round((Number(c.endSec) || startMs / 1000 + 2.5) * 1000)
        );
        return {
          id: `aud-${Date.now()}-${idx}`,
          index: idx + 1,
          startMs,
          endMs,
          originalText: String(c.originalText ?? '').trim(),
          translatedText: String(c.translatedText ?? '').trim(),
        };
      });

      res.json({
        source: 'uploaded-audio',
        detectedSourceLang: parsed.detectedSourceLang || 'Detected',
        cues,
      });
    } catch (err) {
      console.error('[api/transcribe-audio] error:', err);
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.post(
  '/api/translate',
  async (req: Request<unknown, unknown, TranslateRequestBody>, res: Response) => {
    const { cues, sourceLang = 'auto', targetLang, tone = 'natural', glossary = [] } = req.body ?? {};

    if (!Array.isArray(cues) || cues.length === 0) {
      res.status(400).json({ error: 'Provide at least one subtitle cue to translate.' });
      return;
    }
    if (cues.length > 150) {
      res.status(400).json({ error: 'Please send at most 150 cues per batch.' });
      return;
    }
    if (typeof targetLang !== 'string' || !targetLang.trim()) {
      res.status(400).json({ error: 'Please select a target language.' });
      return;
    }

    const sanitizedCues = cues.map((cue) => ({
      id: String(cue.id ?? ''),
      originalText: String(cue.originalText ?? '').trim().slice(0, 1500),
    }));

    if (sanitizedCues.some((c) => !c.id)) {
      res.status(400).json({ error: 'Every subtitle cue must include an id.' });
      return;
    }

    try {
      const result = await translateCueBatch(
        sanitizedCues,
        sourceLang,
        targetLang.trim(),
        tone,
        glossary
      );
      res.json(result);
    } catch (err) {
      console.error('[api/translate] error:', err);
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MloSub server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
