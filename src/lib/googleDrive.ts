import type { GlossaryEntry, TranslationSession } from '../types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const APP_FOLDER_NAME = 'MloSub';
const LEGACY_FOLDER_NAME = 'VoxSub Studio';
const GLOSSARY_FILENAME = 'mlosub-glossary.json';

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

interface DriveFileMetadata {
  id: string;
  name: string;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
}

interface DriveErrorPayload {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

async function extractDriveErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as DriveErrorPayload;
    const message = payload.error?.message || '';
    const reason = payload.error?.errors?.[0]?.reason || '';
    const lowerMsg = message.toLowerCase();

    if (
      reason === 'accessNotConfigured' ||
      lowerMsg.includes('google drive api has not been used') ||
      lowerMsg.includes('drive api') && lowerMsg.includes('disabled')
    ) {
      return 'Google Drive API is not enabled on the Google Cloud project yet. Enable "Google Drive API" in Google Cloud Console and retry.';
    }
    if (
      reason === 'insufficientPermissions' ||
      reason === 'insufficientFilePermissions' ||
      lowerMsg.includes('insufficient authentication scopes')
    ) {
      return 'Google Drive permission was not granted. Please sign out, sign in again, and allow Google Drive file access.';
    }
    if (message) {
      return `${fallback} (${response.status}: ${message})`;
    }
  } catch {
    // Non-JSON response body
  }
  return `${fallback} (HTTP ${response.status})`;
}

async function driveFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    throw new DriveAuthError();
  }
  return response;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  jsonContent: unknown,
  boundary: string
): string {
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;
  return (
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    '\r\n' +
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(jsonContent) +
    closeDelimiter
  );
}

let cachedFolderId: string | null = null;
let cachedTokenForFolder: string | null = null;

export function clearDriveCache(): void {
  cachedFolderId = null;
  cachedTokenForFolder = null;
}

export async function ensureAppFolder(token: string): Promise<string> {
  if (cachedFolderId && cachedTokenForFolder === token) {
    return cachedFolderId;
  }

  const query = encodeURIComponent(
    `(name = '${APP_FOLDER_NAME}' or name = '${LEGACY_FOLDER_NAME}') and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await driveFetch(
    `${DRIVE_API}/files?q=${query}&fields=files(id,name)&pageSize=10&spaces=drive`,
    token
  );

  if (!searchRes.ok) {
    throw new Error(await extractDriveErrorMessage(searchRes, 'Could not access Google Drive folder.'));
  }

  const data = (await searchRes.json()) as { files?: DriveFileMetadata[] };
  if (data.files && data.files.length > 0) {
    const preferred = data.files.find((f) => f.name === APP_FOLDER_NAME) ?? data.files[0];
    cachedFolderId = preferred.id;
    cachedTokenForFolder = token;
    return cachedFolderId;
  }

  const createRes = await driveFetch(`${DRIVE_API}/files?fields=id,name`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: APP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: { mlosubType: 'root' },
    }),
  });

  if (!createRes.ok) {
    throw new Error(
      await extractDriveErrorMessage(createRes, 'Could not create MloSub folder in Google Drive.')
    );
  }

  const created = (await createRes.json()) as DriveFileMetadata;
  cachedFolderId = created.id;
  cachedTokenForFolder = token;
  return cachedFolderId;
}

function makeDriveSessionFilename(title: string): string {
  const clean = title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return `${clean || 'Translated Video'}.mlosub.json`;
}

export async function listDriveSessions(token: string): Promise<TranslationSession[]> {
  const folderId = await ensureAppFolder(token);
  const query = encodeURIComponent(
    `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`
  );

  const listRes = await driveFetch(
    `${DRIVE_API}/files?q=${query}&orderBy=modifiedTime desc&pageSize=100&spaces=drive&fields=files(id,name,modifiedTime,appProperties)`,
    token
  );

  if (!listRes.ok) {
    throw new Error(
      await extractDriveErrorMessage(listRes, 'Unable to list saved translations from Google Drive.')
    );
  }

  const listData = (await listRes.json()) as { files?: DriveFileMetadata[] };
  const files = (listData.files ?? []).filter(
    (f) =>
      f.appProperties?.mlosubType === 'session' ||
      f.appProperties?.voxsubType === 'session' ||
      f.name.endsWith('.mlosub.json') ||
      f.name.endsWith('.voxsub.json')
  );

  const results = await Promise.all(
    files.map(async (file): Promise<TranslationSession | null> => {
      try {
        const contentRes = await driveFetch(`${DRIVE_API}/files/${file.id}?alt=media`, token);
        if (!contentRes.ok) return null;
        const parsed = (await contentRes.json()) as Partial<TranslationSession>;
        if (!parsed.id || !Array.isArray(parsed.cues)) return null;
        return {
          id: parsed.id,
          title: parsed.title || file.name.replace(/\.(mlosub|voxsub)\.json$/i, ''),
          youtubeUrl: parsed.youtubeUrl || '',
          youtubeId: parsed.youtubeId ?? null,
          sourceText: parsed.sourceText || '',
          sourceLang: parsed.sourceLang || 'auto',
          detectedSourceLang: parsed.detectedSourceLang,
          targetLang: parsed.targetLang || 'English',
          tone: parsed.tone || 'natural',
          subtitleSource: parsed.subtitleSource,
          cues: parsed.cues,
          createdAt: parsed.createdAt || Date.now(),
          updatedAt:
            parsed.updatedAt || (file.modifiedTime ? Date.parse(file.modifiedTime) : Date.now()),
          driveFileId: file.id,
        };
      } catch (err) {
        if (err instanceof DriveAuthError) throw err;
        return null;
      }
    })
  );

  return results
    .filter((item): item is TranslationSession => item !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSessionToDrive(
  token: string,
  session: TranslationSession,
  existingFileId?: string
): Promise<string> {
  const folderId = await ensureAppFolder(token);
  const boundary = `mlosub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload = { ...session };
  delete payload.driveFileId;

  const targetFileId = existingFileId || session.driveFileId;

  if (targetFileId) {
    const body = buildMultipartBody(
      {
        name: makeDriveSessionFilename(session.title),
        appProperties: {
          mlosubType: 'session',
          mlosubId: session.id,
        },
      },
      payload,
      boundary
    );
    const updateRes = await driveFetch(
      `${DRIVE_UPLOAD_API}/files/${targetFileId}?uploadType=multipart&fields=id`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }
    );
    if (!updateRes.ok) {
      throw new Error(
        await extractDriveErrorMessage(updateRes, 'Could not update translation file in Google Drive.')
      );
    }
    const updated = (await updateRes.json()) as { id: string };
    return updated.id;
  }

  const body = buildMultipartBody(
    {
      name: makeDriveSessionFilename(session.title),
      parents: [folderId],
      mimeType: 'application/json',
      appProperties: {
        mlosubType: 'session',
        mlosubId: session.id,
      },
    },
    payload,
    boundary
  );

  const createRes = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );

  if (!createRes.ok) {
    throw new Error(
      await extractDriveErrorMessage(createRes, 'Could not save translation file to Google Drive.')
    );
  }

  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function deleteSessionFromDrive(token: string, fileId: string): Promise<void> {
  const res = await driveFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'DELETE',
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(await extractDriveErrorMessage(res, 'Could not delete file from Google Drive.'));
  }
}

export async function loadGlossaryFromDrive(
  token: string
): Promise<{ fileId: string | null; entries: GlossaryEntry[] }> {
  const folderId = await ensureAppFolder(token);
  const query = encodeURIComponent(
    `'${folderId}' in parents and trashed = false and (name = '${GLOSSARY_FILENAME}' or name = 'voxsub-glossary.json')`
  );

  const listRes = await driveFetch(
    `${DRIVE_API}/files?q=${query}&pageSize=5&spaces=drive&fields=files(id,name)`,
    token
  );
  if (!listRes.ok) {
    throw new Error(
      await extractDriveErrorMessage(listRes, 'Could not read glossary from Google Drive.')
    );
  }

  const listData = (await listRes.json()) as { files?: DriveFileMetadata[] };
  const file = listData.files?.[0];
  if (!file) {
    return { fileId: null, entries: [] };
  }

  const contentRes = await driveFetch(`${DRIVE_API}/files/${file.id}?alt=media`, token);
  if (!contentRes.ok) {
    return { fileId: file.id, entries: [] };
  }
  try {
    const parsed = (await contentRes.json()) as GlossaryEntry[];
    return { fileId: file.id, entries: Array.isArray(parsed) ? parsed : [] };
  } catch {
    return { fileId: file.id, entries: [] };
  }
}

export async function saveGlossaryToDrive(
  token: string,
  entries: GlossaryEntry[],
  existingFileId: string | null
): Promise<string> {
  const folderId = await ensureAppFolder(token);
  const boundary = `mlosub_gloss_${Date.now()}`;

  if (existingFileId) {
    const body = buildMultipartBody(
      {
        name: GLOSSARY_FILENAME,
        appProperties: { mlosubType: 'glossary' },
      },
      entries,
      boundary
    );
    const res = await driveFetch(
      `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }
    );
    if (!res.ok) {
      throw new Error(
        await extractDriveErrorMessage(res, 'Could not update glossary in Google Drive.')
      );
    }
    const updated = (await res.json()) as { id: string };
    return updated.id;
  }

  const body = buildMultipartBody(
    {
      name: GLOSSARY_FILENAME,
      parents: [folderId],
      mimeType: 'application/json',
      appProperties: { mlosubType: 'glossary' },
    },
    entries,
    boundary
  );
  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  if (!res.ok) {
    throw new Error(
      await extractDriveErrorMessage(res, 'Could not save glossary to Google Drive.')
    );
  }
  const created = (await res.json()) as { id: string };
  return created.id;
}

export function getAppFolderUrl(folderId: string | null): string {
  return folderId
    ? `https://drive.google.com/drive/folders/${folderId}`
    : 'https://drive.google.com/drive/my-drive';
}
