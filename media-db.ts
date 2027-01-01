import type { LegacyMediaItem, MediaFolder, MediaKind } from "./types";

const DB_NAME = "PENdriveAK_MediaDB";
const DB_VERSION = 2;
const STORE_MEDIA = "mediaItems";
const STORE_FOLDERS = "folders";
const MIGRATED_FLAG_KEY = "pendrive_ak_migrated_v1";

export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx !== -1 ? name.slice(idx + 1).toUpperCase() : "FILE";
}

export function detectMediaType(file: File): MediaKind {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  const ext = getFileExtension(file.name).toLowerCase();
  if (["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "avif"].includes(ext)) return "image";
  if (["mp4", "webm", "mov", "m4v", "mkv", "avi", "ogv"].includes(ext)) return "video";
  if (["mp3", "wav", "ogg", "m4a", "flac", "aac", "opus", "wma"].includes(ext)) return "audio";
  return "file";
}

export function extractImageMeta(file: File): Promise<{ dimensions: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dimensions = `${img.naturalWidth}×${img.naturalHeight}`;
      URL.revokeObjectURL(url);
      resolve({ dimensions });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ dimensions: "" });
    };
    img.src = url;
  });
}

function captureFrame(video: HTMLVideoElement): string | null {
  try {
    const canvas = document.createElement("canvas");
    const w = video.videoWidth || 480;
    const h = video.videoHeight || 270;
    const scale = Math.min(1, 480 / w);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

export function extractVideoMeta(
  file: File
): Promise<{ duration: string; thumbDataUrl: string | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    let done = false;
    const finish = (duration: string, thumbDataUrl: string | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve({ duration, thumbDataUrl });
    };

    const timer = setTimeout(() => finish("", null), 3500);

    video.onloadeddata = () => {
      const dur = formatDuration(video.duration);
      const seekTo = Math.min(1, (video.duration || 0) * 0.15);
      if (seekTo > 0) {
        video.currentTime = seekTo;
      } else {
        clearTimeout(timer);
        finish(dur, captureFrame(video));
      }
    };

    video.onseeked = () => {
      clearTimeout(timer);
      finish(formatDuration(video.duration), captureFrame(video));
    };

    video.onerror = () => {
      clearTimeout(timer);
      finish("", null);
    };

    video.src = url;
  });
}

export function extractAudioMeta(file: File): Promise<{ duration: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement("audio");
    audio.preload = "metadata";

    let done = false;
    const finish = (duration: string) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve({ duration });
    };

    const timer = setTimeout(() => finish(""), 2500);
    audio.onloadedmetadata = () => {
      clearTimeout(timer);
      finish(formatDuration(audio.duration));
    };
    audio.onerror = () => {
      clearTimeout(timer);
      finish("");
    };
    audio.src = url;
  });
}

async function readLegacyIndexedDB(): Promise<{
  folders: MediaFolder[];
  items: LegacyMediaItem[];
}> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return { folders: [], items: [] };
  }

  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: "id" });
      }
    };
    req.onerror = () => resolve({ folders: [], items: [] });
    req.onsuccess = () => {
      const db = req.result;
      try {
        const stores: string[] = [];
        if (db.objectStoreNames.contains(STORE_FOLDERS)) stores.push(STORE_FOLDERS);
        if (db.objectStoreNames.contains(STORE_MEDIA)) stores.push(STORE_MEDIA);
        if (stores.length === 0) {
          db.close();
          resolve({ folders: [], items: [] });
          return;
        }
        const tx = db.transaction(stores, "readonly");
        let folders: MediaFolder[] = [];
        let items: LegacyMediaItem[] = [];

        if (stores.includes(STORE_FOLDERS)) {
          tx.objectStore(STORE_FOLDERS).getAll().onsuccess = (e) => {
            folders = ((e.target as IDBRequest).result as MediaFolder[]) || [];
          };
        }
        if (stores.includes(STORE_MEDIA)) {
          tx.objectStore(STORE_MEDIA).getAll().onsuccess = (e) => {
            items = ((e.target as IDBRequest).result as LegacyMediaItem[]) || [];
          };
        }
        tx.oncomplete = () => {
          db.close();
          resolve({ folders, items });
        };
        tx.onerror = () => {
          db.close();
          resolve({ folders: [], items: [] });
        };
      } catch {
        db.close();
        resolve({ folders: [], items: [] });
      }
    };
  });
}

export async function migrateLegacyIndexedDBToServer(): Promise<number> {
  if (typeof window === "undefined") return 0;
  if (window.localStorage.getItem(MIGRATED_FLAG_KEY) === "1") return 0;

  const { folders, items } = await readLegacyIndexedDB();
  if (folders.length === 0 && items.length === 0) {
    window.localStorage.setItem(MIGRATED_FLAG_KEY, "1");
    return 0;
  }

  let migratedCount = 0;

  for (const folder of folders) {
    try {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(folder),
      });
      if (res.ok) migratedCount++;
    } catch {
      return migratedCount;
    }
  }

  for (const item of items) {
    if (!item.blob) continue;
    try {
      const form = new FormData();
      form.append("file", item.blob, item.name);
      form.append("id", item.id);
      form.append("name", item.name);
      form.append("kind", item.kind);
      form.append("mimeType", item.mimeType || item.blob.type || "application/octet-stream");
      form.append("duration", item.duration || "");
      form.append("dimensions", item.dimensions || "");
      if (item.thumbDataUrl) form.append("thumbDataUrl", item.thumbDataUrl);
      if (item.folderId) form.append("folderId", item.folderId);
      form.append("createdAt", String(item.createdAt || Date.now()));

      const res = await fetch("/api/files", { method: "POST", body: form });
      if (res.ok) migratedCount++;
    } catch {
      return migratedCount;
    }
  }

  window.localStorage.setItem(MIGRATED_FLAG_KEY, "1");
  return migratedCount;
}
