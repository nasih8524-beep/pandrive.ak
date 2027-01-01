import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MediaFolder, MediaItem } from "./types";

interface VaultMetadata {
  folders: MediaFolder[];
  items: StoredMediaItem[];
}

export interface StoredMediaItem extends MediaItem {
  storageName: string;
}

const VAULT_ROOT = process.env.VAULT_DATA_DIR
  ? path.resolve(process.env.VAULT_DATA_DIR)
  : path.join(process.cwd(), "vault-data");
const FILES_DIR = path.join(VAULT_ROOT, "files");
const METADATA_PATH = path.join(VAULT_ROOT, "metadata.json");

let writeQueue: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

async function ensureStorageDirs(): Promise<void> {
  await mkdir(FILES_DIR, { recursive: true });
}

async function readMetadataUnsafe(): Promise<VaultMetadata> {
  await ensureStorageDirs();
  try {
    const raw = await readFile(METADATA_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<VaultMetadata>;
    return {
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return { folders: [], items: [] };
  }
}

async function writeMetadataUnsafe(data: VaultMetadata): Promise<void> {
  await ensureStorageDirs();
  const tempPath = `${METADATA_PATH}.${Date.now()}.tmp`;
  await writeFile(tempPath, JSON.stringify(data, null, 2), "utf8");
  await rename(tempPath, METADATA_PATH);
}

export function getStoredFilePath(storageName: string): string {
  const safeName = path.basename(storageName);
  return path.join(FILES_DIR, safeName);
}

export function toPublicMediaItem(item: StoredMediaItem): MediaItem {
  const { storageName: _storageName, ...rest } = item;
  return {
    ...rest,
    url: `/api/files/${encodeURIComponent(item.id)}`,
  };
}

export async function getVaultData(): Promise<{ folders: MediaFolder[]; items: MediaItem[] }> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    const folders = [...meta.folders].sort((a, b) => a.createdAt - b.createdAt);
    const items = [...meta.items]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(toPublicMediaItem);
    return { folders, items };
  });
}

export async function createFolder(name: string, parentId: string | null): Promise<MediaFolder> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    const folder: MediaFolder = {
      id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      parentId: parentId || null,
      createdAt: Date.now(),
    };
    meta.folders.push(folder);
    await writeMetadataUnsafe(meta);
    return folder;
  });
}

export async function renameFolder(id: string, name: string): Promise<MediaFolder | null> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    const idx = meta.folders.findIndex((f) => f.id === id);
    if (idx === -1) return null;
    meta.folders[idx] = { ...meta.folders[idx], name: name.trim() };
    await writeMetadataUnsafe(meta);
    return meta.folders[idx];
  });
}

export async function deleteFolderRecursive(
  rootId: string
): Promise<{ deletedFolderIds: string[]; deletedItemIds: string[] } | null> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    if (!meta.folders.some((f) => f.id === rootId)) {
      return null;
    }

    const folderIds = new Set<string>([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
      const parent = queue.shift()!;
      for (const f of meta.folders) {
        if (f.parentId === parent && !folderIds.has(f.id)) {
          folderIds.add(f.id);
          queue.push(f.id);
        }
      }
    }

    const itemsToDelete = meta.items.filter(
      (item) => item.folderId !== null && folderIds.has(item.folderId)
    );
    const deletedItemIds = itemsToDelete.map((i) => i.id);

    meta.folders = meta.folders.filter((f) => !folderIds.has(f.id));
    meta.items = meta.items.filter((item) => !deletedItemIds.includes(item.id));
    await writeMetadataUnsafe(meta);

    await Promise.all(
      itemsToDelete.map((item) => unlink(getStoredFilePath(item.storageName)).catch(() => {}))
    );

    return {
      deletedFolderIds: Array.from(folderIds),
      deletedItemIds,
    };
  });
}

export async function saveUploadedFile(params: {
  id: string;
  name: string;
  kind: MediaItem["kind"];
  mimeType: string;
  ext: string;
  size: number;
  duration: string;
  dimensions: string;
  thumbDataUrl: string | null;
  folderId: string | null;
  createdAt: number;
  buffer: Buffer;
}): Promise<MediaItem> {
  const safeExt = params.ext.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "bin";
  const storageName = `${params.id}.${safeExt}`;

  await ensureStorageDirs();
  await writeFile(getStoredFilePath(storageName), params.buffer);

  const stored: StoredMediaItem = {
    id: params.id,
    name: params.name,
    kind: params.kind,
    mimeType: params.mimeType,
    ext: params.ext,
    size: params.size,
    duration: params.duration,
    dimensions: params.dimensions,
    thumbDataUrl: params.thumbDataUrl,
    folderId: params.folderId,
    createdAt: params.createdAt,
    storageName,
  };

  await withLock(async () => {
    const meta = await readMetadataUnsafe();
    const existingIdx = meta.items.findIndex((i) => i.id === params.id);
    if (existingIdx !== -1) {
      meta.items[existingIdx] = stored;
    } else {
      meta.items.unshift(stored);
    }
    await writeMetadataUnsafe(meta);
  });

  return toPublicMediaItem(stored);
}

export async function getStoredItemById(id: string): Promise<StoredMediaItem | null> {
  const meta = await readMetadataUnsafe();
  return meta.items.find((i) => i.id === id) || null;
}

export async function deleteStoredItem(id: string): Promise<boolean> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    const target = meta.items.find((i) => i.id === id);
    if (!target) return false;
    meta.items = meta.items.filter((i) => i.id !== id);
    await writeMetadataUnsafe(meta);
    await unlink(getStoredFilePath(target.storageName)).catch(() => {});
    return true;
  });
}

export async function importLegacyFolder(folder: MediaFolder): Promise<MediaFolder> {
  return withLock(async () => {
    const meta = await readMetadataUnsafe();
    const existing = meta.folders.find((f) => f.id === folder.id);
    if (existing) return existing;
    meta.folders.push(folder);
    await writeMetadataUnsafe(meta);
    return folder;
  });
}
