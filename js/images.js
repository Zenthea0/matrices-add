// Images d'agencements : une par paire de dispositions (15) et par agencement A, B, C.
import { db } from './data.js';
import { DISPOSITIONS } from './config.js';
import { unzipSync } from '../vendor/fflate.js';

const CODES = DISPOSITIONS.map(d => d[0]);
export const LAYOUTS = ['A', 'B', 'C'];
export const PAIRS = CODES.flatMap((a, i) => CODES.slice(i).map(b => [a, b]));
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const CACHE = 'agencements-v1';

// « X_Y » et « Y_X » désignent la même image : on range toujours dans le même ordre.
export function imageKey(x, y, layout) {
  const [a, b] = [x, y].sort((p, q) => CODES.indexOf(p) - CODES.indexOf(q));
  return `${a}_${b}_${layout}`;
}

export function parseName(filename) {
  const base = filename.split('/').pop();
  const m = /^([A-Za-z]+)_([A-Za-z]+)_([ABCabc])\.(png|jpe?g|webp)$/.exec(base);
  if (!m) return null;
  const [x, y, layout] = [m[1].toUpperCase(), m[2].toUpperCase(), m[3].toUpperCase()];
  if (!CODES.includes(x) || !CODES.includes(y)) return null;
  return { key: imageKey(x, y, layout), type: TYPES[m[4].toLowerCase()] };
}

export async function listImages() {
  const { data, error } = await db.storage.from('layouts').list('', { limit: 1000 });
  if (error) throw error;
  return new Map(data.map(f => [f.name, f.updated_at || f.created_at || '']));
}

const urls = new Map();
// Chaque image n'est téléchargée qu'une fois par appareil, tant qu'elle n'a pas changé.
export async function imageUrl(key, version) {
  const id = `${key}?v=${encodeURIComponent(version)}`;
  if (urls.has(id)) return urls.get(id);
  const address = new URL(`cache/${id}`, location.href).href;
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* navigation privée */ }
  let blob = await (await cache?.match(address))?.blob();
  if (!blob) {
    const { data, error } = await db.storage.from('layouts').download(key, { cacheNonce: version });
    if (error) throw error;
    blob = data;
    await cache?.put(address, new Response(blob)).catch(() => {});
  }
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}

export async function clearImageCache() {
  try { await caches.delete(CACHE); } catch { /* rien à effacer */ }
}

// Accepte des images et des fichiers zip ; renvoie ce qui a été envoyé, refusé ou en échec.
export async function uploadFiles(files, progress) {
  const found = [], unknown = [], failed = [];
  const addFile = (name, bytes) => {
    const base = name.split('/').pop();
    if (!base || base.startsWith('.') || name.startsWith('__MACOSX/')) return;
    const p = parseName(base);
    if (p) found.push({ name: base, ...p, bytes });
    else unknown.push(base);
  };
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (/\.zip$/i.test(file.name)) {
        for (const [name, content] of Object.entries(unzipSync(bytes))) {
          if (!name.endsWith('/')) addFile(name, content);
        }
      } else addFile(file.name, bytes);
    } catch (e) {
      console.error(e);
      failed.push(file.name);
    }
  }
  let sent = 0;
  for (const [i, img] of found.entries()) {
    progress?.(i + 1, found.length);
    const body = new Blob([img.bytes], { type: img.type });
    const { error } = await db.storage.from('layouts').upload(img.key, body, { upsert: true, contentType: img.type });
    if (error) { console.error(error); failed.push(img.name); } else sent++;
  }
  return { sent, unknown, failed };
}
