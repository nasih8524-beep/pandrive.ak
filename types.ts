export type MediaKind = "image" | "video" | "audio" | "file";

export type FilterKind = "all" | MediaKind;

export interface MediaFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
}

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  ext: string;
  size: number;
  duration: string;
  dimensions: string;
  thumbDataUrl: string | null;
  folderId: string | null;
  createdAt: number;
  url?: string;
}

export interface LegacyMediaItem extends MediaItem {
  blob: Blob;
}

export interface ToastMessage {
  id: string;
  message: string;
  variant: "success" | "error";
}
