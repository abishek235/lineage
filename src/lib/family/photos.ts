import { getBearerToken } from "@/lib/auth/client";
import { MAX_PHOTO_BYTES, MAX_PHOTO_LABEL, MAX_PHOTO_UPLOAD_BYTES } from "@/lib/family/limits";

/**
 * Photo helpers for the browser.
 *
 * The account in the database is now the source of truth; the browser keeps
 * IndexedDB (`lineage-photos`) as a CACHE only, so a photo shows at once after an
 * upload and still paints when the device is offline. Image bytes are served by
 * `/api/family/photo/<id>`.
 */

const DB_NAME = "lineage-photos";
const STORE = "blobs";
const urls = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Put image bytes in the local cache (not the record). */
export async function putPhotoBlob(id: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const previous = urls.get(id);
  if (previous) URL.revokeObjectURL(previous);
  urls.set(id, URL.createObjectURL(blob));
}

/** Read cached image bytes, or `undefined` when this device has none. */
export async function getPhotoBlob(id: string): Promise<Blob | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  const db = await openDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return blob;
}

/** Drop cached image bytes. */
export async function forgetPhotos(ids: string[]): Promise<void> {
  for (const id of ids) {
    const url = urls.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.delete(id);
  }
  if (typeof indexedDB === "undefined" || ids.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // The cache is optional; the account copy is the source of truth.
  }
}

export function cachedPhotoUrl(id: string): string | undefined {
  return urls.get(id);
}

/**
 * Address of a photo on this server. In the live preview the session rides a
 * bearer token, so it is added to the query string (an `<img>` request sends no
 * cookie there).
 */
export function serverPhotoUrl(id: string): string {
  const token = getBearerToken();
  const base = `/api/family/photo/${encodeURIComponent(id)}`;
  return token ? `${base}?t=${encodeURIComponent(token)}` : base;
}

/** A usable image address: the local cache first, then the server. */
export function photoUrl(id: string): Promise<string | undefined> {
  return Promise.resolve(cachedPhotoUrl(id) ?? serverPhotoUrl(id));
}

/** Shrink a chosen file to a JPEG of at most 1280 px on its long side. */
export async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const max = 1280;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Could not prepare that photo.");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("Could not prepare that photo.");
  return blob;
}

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Reasons the chosen file cannot be used, or `null` when it is fine. */
export function photoFileError(file: File): string | null {
  const named = /\.(jpe?g|png|webp)$/i.test(file.name);
  if (file.type && !ALLOWED.has(file.type) && !named) {
    return "Use a JPEG, PNG, or WebP photo.";
  }
  if (!file.type && !named) return "Use a JPEG, PNG, or WebP photo.";
  if (file.size > MAX_PHOTO_UPLOAD_BYTES) return "Use a photo 12 MB or smaller.";
  return null;
}

/** True when the prepared image is over the stored size cap. */
export function tooLargePhoto(blob: Blob): boolean {
  return blob.size > MAX_PHOTO_BYTES;
}

export const PHOTO_SIZE_NOTE = `JPEG, PNG, or WebP, saved up to ${MAX_PHOTO_LABEL}`;

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

export function base64ToBlob(data: string): Blob {
  const body = data.includes(",") ? data.slice(data.indexOf(",") + 1) : data;
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: "image/jpeg" });
}
