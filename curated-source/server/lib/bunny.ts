/**
 * Bunny Stream video hosting for course lessons.
 *
 *  - The server creates a video slot and signs a short-lived upload permission; the teacher's browser
 *    then uploads the file straight to Bunny (TUS resumable upload), so large videos never pass
 *    through this server.
 *  - Playback uses Bunny's embed player with a signed, expiring token, so a lesson only plays for
 *    students who may watch it (Token Authentication must be on in the library's Security settings).
 *
 * Settings: BUNNY_STREAM_LIBRARY_ID, BUNNY_STREAM_API_KEY, BUNNY_STREAM_TOKEN_KEY.
 */
import crypto from 'node:crypto';
import { config } from '../config';
import { badRequest } from './errors';

const API = 'https://video.bunnycdn.com';
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Outbound HTTP to Bunny; replaced in tests. */
let http: typeof fetch = (...args) => fetch(...args);
export const setBunnyHttp = (fn: typeof fetch | undefined) => {
  http = fn ?? ((...args) => fetch(...args));
};

export const videoEnabled = () => !!(config.bunny.libraryId && config.bunny.apiKey && config.bunny.tokenKey);

async function call(path: string, init: RequestInit = {}) {
  if (!videoEnabled()) throw badRequest('Video uploads are not switched on yet');
  const r = await http(`${API}/library/${config.bunny.libraryId}${path}`, {
    ...init,
    headers: { AccessKey: config.bunny.apiKey, accept: 'application/json', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!r.ok) throw new Error(`Bunny Stream error ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}

/** Creates an empty video and returns what the browser needs to upload the file directly. */
export async function createUpload(title: string) {
  const video = (await call('/videos', { method: 'POST', body: JSON.stringify({ title: title.slice(0, 200) }) })) as { guid: string };
  const expires = Math.floor(Date.now() / 1000) + 6 * 3600;
  return {
    videoId: video.guid,
    upload: {
      endpoint: `${API}/tusupload`,
      headers: {
        AuthorizationSignature: sha256(`${config.bunny.libraryId}${config.bunny.apiKey}${expires}${video.guid}`),
        AuthorizationExpire: String(expires),
        VideoId: video.guid,
        LibraryId: config.bunny.libraryId,
      },
    },
  };
}

/** Bunny's processing state, mapped to ours, with the length once known. */
export async function videoState(videoId: string): Promise<{ status: 'uploading' | 'processing' | 'ready' | 'failed'; durationSeconds: number }> {
  const v = (await call(`/videos/${videoId}`)) as { status: number; length: number };
  // 0 created, 1 uploaded, 2 processing, 3 transcoding, 4 finished, 5 error, 6 upload failed
  const status = v.status === 4 ? 'ready' : v.status >= 5 ? 'failed' : v.status === 0 ? 'uploading' : 'processing';
  return { status, durationSeconds: Math.round(v.length ?? 0) };
}

export async function deleteVideo(videoId: string) {
  if (!videoEnabled()) return;
  await call(`/videos/${videoId}`, { method: 'DELETE' }).catch((err) => console.error('Bunny delete failed', err));
}

/** Signed player address, valid for a few hours. */
export function playerUrl(videoId: string, hours = 4) {
  const expires = Math.floor(Date.now() / 1000) + hours * 3600;
  const token = sha256(`${config.bunny.tokenKey}${videoId}${expires}`);
  return `https://iframe.mediadelivery.net/embed/${config.bunny.libraryId}/${videoId}?token=${token}&expires=${expires}&autoplay=false&preload=true`;
}
