import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mimeToExtension, normalizeMimeType } from './studioSecurity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_UPLOAD_ROOT = path.join(__dirname, 'uploads', 'studio');
const MEDIA_KEY_PREFIX = 'cg_studio_media_v1:';

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

function getBlobToken() {
  return String(process.env.BLOB_READ_WRITE_TOKEN || '').trim() || null;
}

export function getStudioStorageCapabilities() {
  if (getBlobToken()) {
    return {
      mode: 'vercel-blob',
      persistent: true,
      label: 'Vercel Blob Persistent Object Storage',
    };
  }
  if (getKvConfig()) {
    return {
      mode: 'vercel-kv',
      persistent: true,
      label: 'Upstash Redis / Vercel KV Media Store',
    };
  }
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    return {
      mode: 'ephemeral-tmp',
      persistent: false,
      label: 'Ephemeral /tmp fallback (configure BLOB_READ_WRITE_TOKEN or Vercel KV for production)',
    };
  }
  return {
    mode: 'local-fs',
    persistent: true,
    label: 'Local Project Media Directory (server/uploads/studio)',
  };
}

export function createStudioMediaStorage({
  localRoot = process.env.STUDIO_MEDIA_DIR ||
    (process.env.VERCEL || process.env.VERCEL_ENV
      ? '/tmp/catalog-genius-studio-media'
      : DEFAULT_LOCAL_UPLOAD_ROOT),
} = {}) {
  const memoryFallback = new Map();

  async function saveImage({ kind = 'reference', buffer, mimeType, fileName }) {
    const cleanMime = normalizeMimeType(mimeType);
    const ext = mimeToExtension(cleanMime);
    const folder = kind === 'generated' ? 'generated' : 'refs';
    const mediaId = `${kind === 'generated' ? 'gen' : 'ref'}-${crypto.randomUUID()}`;
    const safeFile = `${mediaId}.${ext}`;
    const relativePath = `${folder}/${safeFile}`;

    // 1. Prefer Vercel Blob if BLOB_READ_WRITE_TOKEN is configured
    const blobToken = getBlobToken();
    if (blobToken) {
      const blobPath = `catalog-genius-studio/${relativePath}`;
      const putRes = await fetch(`https://blob.vercel-storage.com/${blobPath}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${blobToken}`,
          'Content-Type': cleanMime,
          'x-add-random-suffix': '0',
          'x-content-type': cleanMime,
        },
        body: buffer,
      });
      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        throw new Error(`Vercel Blob upload failed (${putRes.status}): ${errText.slice(0, 140)}`);
      }
      const payload = await putRes.json();
      return {
        mediaId,
        storageMode: 'vercel-blob',
        storagePath: payload.url || blobPath,
        publicUrl: `/api/studio/media/${encodeURIComponent(mediaId)}`,
        externalUrl: payload.url || null,
        mimeType: cleanMime,
        byteSize: buffer.length,
        originalFileName: fileName || safeFile,
      };
    }

    // 2. Next prefer Upstash Redis / Vercel KV (per-image key so main catalog JSON stays compact)
    const kv = getKvConfig();
    if (kv) {
      const record = JSON.stringify({
        mediaId,
        mimeType: cleanMime,
        base64: buffer.toString('base64'),
        createdAt: new Date().toISOString(),
      });
      const kvRes = await fetch(kv.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['SET', `${MEDIA_KEY_PREFIX}${mediaId}`, record]),
      });
      if (!kvRes.ok) {
        throw new Error(`Vercel KV media storage failed (${kvRes.status})`);
      }
      return {
        mediaId,
        storageMode: 'vercel-kv',
        storagePath: `${MEDIA_KEY_PREFIX}${mediaId}`,
        publicUrl: `/api/studio/media/${encodeURIComponent(mediaId)}`,
        externalUrl: null,
        mimeType: cleanMime,
        byteSize: buffer.length,
        originalFileName: fileName || safeFile,
      };
    }

    // 3. Local filesystem (or in-memory if FS is read-only)
    if (localRoot === ':memory:') {
      memoryFallback.set(mediaId, { buffer, mimeType: cleanMime });
      return {
        mediaId,
        storageMode: 'memory',
        storagePath: `memory://${relativePath}`,
        publicUrl: `/api/studio/media/${encodeURIComponent(mediaId)}`,
        externalUrl: null,
        mimeType: cleanMime,
        byteSize: buffer.length,
        originalFileName: fileName || safeFile,
      };
    }

    const fullDir = path.join(localRoot, folder);
    const fullPath = path.join(fullDir, safeFile);
    await fs.mkdir(fullDir, { recursive: true });
    await fs.writeFile(fullPath, buffer);

    const caps = getStudioStorageCapabilities();
    return {
      mediaId,
      storageMode: caps.mode,
      storagePath: relativePath,
      publicUrl: `/api/studio/media/${encodeURIComponent(mediaId)}`,
      externalUrl: null,
      mimeType: cleanMime,
      byteSize: buffer.length,
      originalFileName: fileName || safeFile,
    };
  }

  async function readImage({ mediaId, storagePath, mimeType }) {
    if (memoryFallback.has(mediaId)) {
      return memoryFallback.get(mediaId);
    }

    if (typeof storagePath === 'string' && /^https?:\/\//i.test(storagePath)) {
      const res = await fetch(storagePath);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return {
        buffer: Buffer.from(arr),
        mimeType: res.headers.get('content-type') || mimeType || 'image/png',
      };
    }

    const kv = getKvConfig();
    if (kv && typeof storagePath === 'string' && storagePath.startsWith(MEDIA_KEY_PREFIX)) {
      const res = await fetch(`${kv.url}/get/${encodeURIComponent(storagePath)}`, {
        headers: { Authorization: `Bearer ${kv.token}` },
      });
      if (!res.ok) return null;
      const payload = await res.json();
      if (!payload || typeof payload.result !== 'string') return null;
      const parsed = JSON.parse(payload.result);
      return {
        buffer: Buffer.from(parsed.base64, 'base64'),
        mimeType: parsed.mimeType || mimeType || 'image/png',
      };
    }

    if (localRoot !== ':memory:' && typeof storagePath === 'string') {
      const resolved = path.resolve(localRoot, storagePath);
      const baseResolved = path.resolve(localRoot);
      if (!resolved.startsWith(baseResolved)) {
        return null;
      }
      try {
        const buffer = await fs.readFile(resolved);
        return { buffer, mimeType: mimeType || 'image/png' };
      } catch {
        return null;
      }
    }

    return null;
  }

  async function deleteImage({ mediaId, storagePath }) {
    memoryFallback.delete(mediaId);
    const kv = getKvConfig();
    if (kv && typeof storagePath === 'string' && storagePath.startsWith(MEDIA_KEY_PREFIX)) {
      await fetch(kv.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['DEL', storagePath]),
      }).catch(() => {});
      return;
    }

    if (localRoot !== ':memory:' && typeof storagePath === 'string' && !storagePath.startsWith('http')) {
      const resolved = path.resolve(localRoot, storagePath);
      const baseResolved = path.resolve(localRoot);
      if (resolved.startsWith(baseResolved)) {
        await fs.unlink(resolved).catch(() => {});
      }
    }
  }

  return {
    saveImage,
    readImage,
    deleteImage,
    getCapabilities: getStudioStorageCapabilities,
  };
}
