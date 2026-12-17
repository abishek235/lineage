import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { validateBackup, type FamilyRecord, type LineageBackup } from "@/lib/family/backup";
import type { Photo } from "@/lib/family/types";

/**
 * Server functions for the shared family record and photos.
 *
 * These are the rest of the app's server endpoints (the same pattern as
 * `mail.functions.ts`): `authMiddleware` requires a signed-in user, and every
 * signed-in account reads and writes the same shared record. Photos are also
 * served by the HTTP route `/api/family/photo/$photoId` (see
 * src/routes/api/family/photo/$photoId.ts).
 *
 * Signed out (with sign-in on) these throw `UnauthorizedError`; callers treat
 * that as "keep the local copy only".
 */

/** What the browser sends for one photo. */
export interface PhotoPayload extends Photo {
  /** Base64 JPEG, only for a photo the account does not store yet. */
  data?: string;
}

export interface FamilySnapshot {
  exists: boolean;
  record: FamilyRecord;
  updatedAt: string;
  photoCount: number;
}

export interface SaveResult {
  ok: boolean;
  error?: string;
  photoIds?: string[];
}

const EMPTY: FamilyRecord = {
  people: [],
  contacts: [],
  links: [],
  unions: [],
  events: [],
  honorees: [],
  photos: [],
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Load the shared family record (or an empty one when none is saved). */
export const loadFamilyRecord = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<FamilySnapshot> => {
    const { readFamilyRecord } = await import("@/lib/family/family.server");
    const found = await readFamilyRecord();
    if (!found) {
      return { exists: false, record: EMPTY, updatedAt: "", photoCount: 0 };
    }
    return {
      exists: true,
      record: found.record,
      updatedAt: found.updatedAt,
      photoCount: found.record.photos.length,
    };
  });

/**
 * Save the whole shared record, with the bytes of any photo not stored yet.
 * The record goes through the same validation as a backup file, so a
 * half-formed record is rejected instead of stored.
 */
export const saveFamilyRecord = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { record: unknown; photos: PhotoPayload[] }) => input)
  .handler(async ({ data }): Promise<SaveResult> => {
    const body = isObject(data?.record) ? data.record : {};
    const incoming = Array.isArray(data?.photos) ? data.photos : [];
    // The photo list rides in the same validation as a backup file, so every
    // photo keeps a real owner and the image data stays under the size cap.
    const checked = validateBackup({
      kind: "lineage-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      ...body,
      photos: incoming,
    });
    if (!checked.ok) return { ok: false, error: checked.error };

    const uploads = checked.backup.photos.filter(
      (photo) => typeof photo.data === "string" && photo.data.length > 0,
    );

    const { writeFamilyRecord } = await import("@/lib/family/family.server");
    const result = await writeFamilyRecord(checked.backup, uploads);
    return { ok: true, photoIds: result.photoIds };
  });

/** The whole shared record as a backup document, with photo data, built on the server. */
export const loadFamilyBackup = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<LineageBackup> => {
    const { exportFamilyBackup } = await import("@/lib/family/family.server");
    return exportFamilyBackup();
  });
