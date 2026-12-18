import type { LanguageOption, SampleTranscript, SubtitleSource, UserPreferences } from '../types';

export const LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'zh', name: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl' },
  { code: 'fa', name: 'Persian', nativeName: 'فارسی', dir: 'rtl' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultTargetLang: 'English',
  subtitleMode: 'translated',
  subtitleScale: 'md',
  playbackRate: 1.0,
  processingMode: 'auto',
};

export const SUBTITLE_SOURCE_LABELS: Record<SubtitleSource, string> = {
  captions: 'Original captions',
  'captions-asr': 'Auto-generated captions',
  'audio-ai': 'Processed from video audio',
  'uploaded-audio': 'Transcribed from uploaded file',
  manual: 'Pasted transcript',
};

export const SAMPLE_TRANSCRIPTS: SampleTranscript[] = [
  {
    id: 'sample-es-tech',
    title: 'How solar microgrids transform mountain towns',
    sourceLang: 'Spanish',
    defaultTarget: 'English',
    rawText: `0:00 Hola a todos y bienvenidos a este nuevo episodio sobre energía limpia.
0:06 Hoy visitamos un pequeño pueblo en los Andes que se volvió autosuficiente el año pasado.
0:14 Antes de instalar la microrred solar, tenían cortes de luz casi todas las noches.
0:22 Ahora cada familia genera electricidad propia y comparte el excedente con la escuela local.
0:31 Lo más sorprendente no es solo la tecnología, sino cómo toda la comunidad aprendió a mantenerla.`,
  },
  {
    id: 'sample-ja-design',
    title: 'Japanese woodworking joinery without nails',
    sourceLang: 'Japanese',
    defaultTarget: 'English',
    rawText: `0:00 みなさんこんにちは。今日は釘を一本も使わない伝統的な木工技術を紹介します。
0:08 この技法は「仕口」と呼ばれ、何百年ものあいだ寺院や住宅で使われてきました。
0:16 木材の乾燥や湿度による変化をあらかじめ計算して、正確に切り込みを入れます。
0:25 実際に組み合わせてみると、驚くほど固く、美しい直線が生まれます。`,
  },
];

export function findLanguageByName(name: string): LanguageOption {
  return (
    LANGUAGES.find((lang) => lang.name.toLowerCase() === name.toLowerCase()) ??
    LANGUAGES[0]
  );
}
