# MloSub Studio

**MloSub Studio** is a subtitle-only YouTube video translator built with React, TypeScript, Express, and Gemini (`@google/genai`). Paste a single public YouTube link to extract original captions or process the video's spoken audio, then watch with synchronized translated subtitles overlaid directly on the player.

The app works **local-first with no account required** (saving sessions, glossary rules, and preferences in browser `localStorage`). Optionally, users can sign in with Google to back up and sync translations to a `MloSub` folder in their own Google Drive.

---

## Features

- **Single-Link YouTube Translation**
  - **Auto**: Checks for original YouTube captions first (manual tracks preferred, then auto-generated/ASR) and automatically falls back to processing spoken audio with Gemini if no captions exist.
  - **Original captions only**: Extracts and translates existing YouTube captions only.
  - **Process video audio**: Transcribes and translates spoken audio directly from the public YouTube video.
- **Fallback Input (`Paste / Upload`)**
  - Paste raw transcripts or `.srt` / `.vtt` subtitle files.
  - Upload local audio or video files (up to 10 MB) for timestamped transcription and translation.
- **Live Subtitle Overlay**
  - Switch between **Translated**, **Bilingual**, and **Original** caption modes.
  - Adjust font scale (`sm` / `md` / `lg`), background style (boxed vs. gradient scrim), playback speed, and timing offset (`±0.5s`).
  - Automatic RTL layout support for languages such as Persian and Arabic.
- **Subtitle-Safe Fullscreen**
  - Dedicated **Fullscreen** button (and `F` shortcut) expands the shared video + subtitle container so translated captions remain visible in fullscreen.
  - Includes a CSS full-viewport fallback (`Esc` to exit) for mobile browsers and sandboxed iframes.
- **Collapsible Subtitles Panel (Wide Video Mode)**
  - On desktop, collapse the side panel beside the player so the video expands across the full grid width, and restore it anytime with **Show Subtitles**.
- **Subtitle Export & Download**
  - Direct **Download .SRT** split button plus format menu in the video stage, transcript toolbar, and Library view.
  - Export formats: `.srt` (translated or bilingual), `.vtt`, and `.txt`.
- **Inline Editing, Glossary & Library**
  - Search and edit translated subtitle cues inline, then re-translate with updated language, tone (`natural`, `concise`, `literal`), or glossary rules.
  - Define custom source-to-target glossary terms applied automatically during translation.
  - Manage saved translations in the **Library** view with search, language filters, rename, delete, download, and optional Google Drive sync.
- **Optional Google Drive Sync**
  - Uses Firebase Auth with the limited `https://www.googleapis.com/auth/drive.file` scope.
  - Keeps OAuth access tokens strictly in memory (never written to `localStorage` or `sessionStorage`).
  - Prompts for confirmation before overwriting, renaming, or deleting files on Google Drive.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, `lucide-react`, Firebase SDK
- **Backend**: Express, `tsx`, `@google/genai` (model: `gemini-helium`, server-side only)
- **Storage**: Browser `localStorage` (default) + optional Google Drive API v3

---

## Prerequisites

- **Node.js** 18+ (Node.js 22+ recommended)
- **npm** (or Bun)
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/)

---

## Installation & Local Setup

1. **Clone the repository**

   ```bash
   git clone https://github.com/kianoushmahboob/MloSub.git
   cd MloSub
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Configure environment variables**

   Copy `.env.example` to `.env` and add your Gemini API key:

   ```bash
   cp .env.example .env
   ```

   Edit `.env`:

   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   APP_URL="http://localhost:3000"
   ```

   > `GEMINI_API_KEY` is used strictly on the server (`server.ts`) and is never exposed to the browser. Never commit `.env` to Git.

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Production Build

```bash
npm run build
NODE_ENV=production npx tsx server.ts
```

> On Node.js versions that support native TypeScript stripping, you can also run `NODE_ENV=production npm start`.

Type-checking only:

```bash
npm run lint
```

---

## Optional: Enabling Google Drive Sync on Your Own Deployment

The app works completely without Google Sign-In. If you want to enable optional Google Drive backup on your own Firebase/Google Cloud project:

1. Enable **Google Drive API** in your Google Cloud Console project.
2. Enable **Google** as a sign-in provider in **Firebase Authentication** and add your deployment domain under **Authorized domains**.
3. Configure an OAuth consent screen with the `https://www.googleapis.com/auth/drive.file` scope.
4. Update `firebase-applet-config.json` with your own Firebase web app configuration.

---

## API Routes

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server health check |
| `POST` | `/api/youtube-process` | Fetches original YouTube captions or processes public video audio via Gemini and returns timestamped translated cues |
| `POST` | `/api/transcribe-audio` | Transcribes and translates an uploaded audio/video file (up to 10 MB) |
| `POST` | `/api/translate` | Batch-translates parsed transcript cues or re-translates existing cues |

---

## Keyboard Shortcuts (Studio View)

| Key | Action |
| --- | --- |
| `Space` | Play / pause video |
| `ArrowLeft` | Jump to previous subtitle cue |
| `ArrowRight` | Jump to next subtitle cue |
| `F` | Toggle fullscreen with subtitles |
| `Esc` | Exit fullscreen |

---

## Project Structure

```text
├── server.ts                  # Express server, Vite dev middleware & Gemini API routes
├── index.html                 # HTML entry point & Google Fonts
├── metadata.json              # App metadata
├── vite.config.ts             # Vite & Tailwind v4 configuration
├── .env.example               # Environment variable template
├── firebase-applet-config.json # Firebase client config (for optional Google Drive sync)
└── src/
    ├── App.tsx                # Main Studio, Library & Glossary orchestration
    ├── index.css              # Tailwind theme tokens & scrollbar styles
    ├── types.ts               # Shared TypeScript interfaces
    ├── components/
    │   ├── TopBar.tsx         # Responsive navigation & optional Google account menu
    │   ├── VideoStage.tsx     # YouTube player, subtitle overlay, fullscreen & SRT download
    │   ├── TranscriptPane.tsx # Subtitle list, inline editor, export toolbar & Paste/Upload tab
    │   ├── LibraryView.tsx    # Saved local & Drive sessions management
    │   ├── GlossaryView.tsx   # Custom translation glossary rules
    │   └── ConfirmDialog.tsx  # Confirmation modal for Drive mutations
    └── lib/
        ├── constants.ts       # Languages (with RTL flags), defaults & sample transcripts
        ├── storage.ts         # localStorage persistence (with legacy key fallback)
        ├── subtitles.ts       # YouTube ID parser, SRT/VTT/TXT builders & download helper
        ├── firebaseAuth.ts    # Firebase Google Sign-In (in-memory token only)
        └── googleDrive.ts     # Google Drive API v3 client for the MloSub folder
```

---

## Troubleshooting

- **`API key is not configured on the server`**: Make sure `GEMINI_API_KEY` is set in `.env` (local) or your hosting provider's environment secrets, then restart the server.
- **`Google Drive API is not enabled`**: Open Google Cloud Console for the configured project, enable **Google Drive API**, wait a minute, and click **Retry** in the Library view.
- **No original subtitles found**: Switch the source selector beside the URL input from **Original captions only** to **Auto** or **Process video audio**.
