import { getSql } from "@/lib/db";
import type { BackupPhoto, FamilyRecord, LineageBackup } from "@/lib/family/backup";
import { MAX_PHOTO_BYTES } from "@/lib/family/limits";
import type { Person, Photo } from "@/lib/family/types";

/**
 * Database access for the shared family record and its photos (server-only,
 * `.server` suffix keeps this out of the browser bundle).
 *
 * The record lives in `family_record` as one JSON document under the shared
 * key, and each photo is one row in `family_photo` with the image bytes in a
 * `bytea` column. Both tables are in migrations/0003_family.sql. Every signed-in
 * account reads and writes the same shared record; callers must still pass
 * `authMiddleware` so signed-out visitors cannot reach it.
 */

/** Fixed owner key for the one family tree shared by every account. */
const SHARED_FAMILY_ID = "shared";

/** A photo the browser sends up: metadata, plus base64 image data when new. */
export interface PhotoUpload extends Photo {
  /** Base64 JPEG. Absent when the account already stores this photo. */
  data?: string;
}

interface PhotoRow {
  id: string;
  person_id: string | null;
  union_id: string | null;
  event_id: string | null;
  caption: string | null;
  is_primary: boolean;
  created_at: Date | string;
}

const RECORD_KEYS = [
  "people",
  "contacts",
  "links",
  "unions",
  "events",
  "honorees",
] as const;

type RecordBody = Omit<FamilyRecord, "photos">;

/** The six non-photo lists, all empty. */
export function emptyRecordBody(): RecordBody {
  return {
    people: [],
    contacts: [],
    links: [],
    unions: [],
    events: [],
    honorees: [],
  };
}

function isoDay(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** Postgres `timestamptz` from a client ISO string; falls back to now(). */
function timestamp(value: string | undefined): string {
  if (!value) return new Date().toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function fromBase64(value: string): Uint8Array | null {
  try {
    const body = value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;
    const buffer = Buffer.from(body, "base64");
    if (buffer.byteLength === 0) return null;
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

function toBase64(value: Uint8Array | ArrayBuffer | string): string {
  if (typeof value === "string") return value;
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  return Buffer.from(bytes).toString("base64");
}

function toPhoto(row: PhotoRow): Photo {
  return {
    id: row.id,
    personId: row.person_id ?? undefined,
    unionId: row.union_id ?? undefined,
    eventId: row.event_id ?? undefined,
    caption: row.caption ?? undefined,
    isPrimary: row.is_primary === true,
    createdAt: isoDay(row.created_at),
  };
}

/** Read the shared family record, or `null` when it has never been saved. */
export async function readFamilyRecord(): Promise<{ record: FamilyRecord; updatedAt: string } | null> {
  const sql = await getSql();
  const rows = await sql<{ data: unknown; updated_at: Date | string }>`
    select data, updated_at from family_record where user_id = ${SHARED_FAMILY_ID}
  `;
  const row = rows[0];
  if (!row) return null;

  const stored =
    typeof row.data === "string"
      ? (JSON.parse(row.data) as Record<string, unknown>)
      : ((row.data ?? {}) as Record<string, unknown>);

  const body = emptyRecordBody();
  for (const key of RECORD_KEYS) {
    const value = stored[key];
    if (Array.isArray(value)) {
      (body as unknown as Record<string, unknown>)[key] = value;
    }
  }

  const photoRows = await sql<PhotoRow>`
    select id, person_id, union_id, event_id, caption, is_primary, created_at
    from family_photo
    where user_id = ${SHARED_FAMILY_ID}
    order by created_at asc, id asc
  `;

  return {
    record: { ...body, photos: photoRows.map(toPhoto) },
    updatedAt: isoDay(row.updated_at),
  };
}

/**
 * Save the whole shared record, then make the photo rows match it.
 *
 * - Photos the record no longer lists are deleted (bytes included).
 * - Photos already stored only get their metadata updated.
 * - New photos are inserted when the browser sent their bytes; a photo without
 *   bytes and without a row is skipped (its image would be empty).
 *
 * Returns the ids that now have image bytes stored, so the browser can skip
 * re-uploading them next time.
 */
export async function writeFamilyRecord(
  record: FamilyRecord,
  uploads: PhotoUpload[],
): Promise<{ photoIds: string[] }> {
  const sql = await getSql();
  const body: RecordBody = {
    people: record.people,
    contacts: record.contacts,
    links: record.links,
    unions: record.unions,
    events: record.events,
    honorees: record.honorees,
  };
  const data = JSON.stringify(body);

  await sql`
    insert into family_record (user_id, data, updated_at)
    values (${SHARED_FAMILY_ID}, ${data}::jsonb, now())
    on conflict (user_id) do update set data = excluded.data, updated_at = now()
  `;

  const ids = record.photos.map((photo) => photo.id);
  if (ids.length === 0) {
    await sql`delete from family_photo where user_id = ${SHARED_FAMILY_ID}`;
  } else {
    const placeholders = ids.map((_, index) => `$${index + 2}`).join(", ");
    await sql.query(
      `delete from family_photo where user_id = $1 and id not in (${placeholders})`,
      [SHARED_FAMILY_ID, ...ids],
    );
  }

  const existingRows = await sql<{ id: string }>`
    select id from family_photo where user_id = ${SHARED_FAMILY_ID}
  `;
  const stored = new Set(existingRows.map((row) => row.id));

  const pending = new Map<string, string>();
  for (const upload of uploads) {
    if (typeof upload?.data === "string" && upload.data.length > 0) {
      pending.set(upload.id, upload.data);
    }
  }

  for (const photo of record.photos) {
    if (stored.has(photo.id)) {
      await sql`
        update family_photo set
          person_id = ${photo.personId ?? null},
          union_id = ${photo.unionId ?? null},
          event_id = ${photo.eventId ?? null},
          caption = ${photo.caption ?? null},
          is_primary = ${photo.isPrimary}
        where id = ${photo.id} and user_id = ${SHARED_FAMILY_ID}
      `;
      continue;
    }
    const encoded = pending.get(photo.id);
    if (!encoded) continue;
    const bytes = fromBase64(encoded);
    if (!bytes) continue;
    if (bytes.byteLength > MAX_PHOTO_BYTES) continue;
    await sql`
      insert into family_photo
        (id, user_id, person_id, union_id, event_id, caption, is_primary, content_type, byte_size, data, created_at)
      values
        (${photo.id}, ${SHARED_FAMILY_ID}, ${photo.personId ?? null}, ${photo.unionId ?? null},
         ${photo.eventId ?? null}, ${photo.caption ?? null}, ${photo.isPrimary},
         'image/jpeg', ${bytes.byteLength}, ${Buffer.from(bytes)},
         ${timestamp(photo.createdAt)}::timestamptz)
      on conflict (id) do nothing
    `;
    stored.add(photo.id);
  }

  return { photoIds: [...stored] };
}

/** One photo's bytes from the shared record, or `null`. */
export async function readFamilyPhoto(
  photoId: string,
): Promise<{ data: Uint8Array; contentType: string } | null> {
  const sql = await getSql();
  const rows = await sql<{ data: Uint8Array | ArrayBuffer; content_type: string }>`
    select data, content_type from family_photo where id = ${photoId} and user_id = ${SHARED_FAMILY_ID}
  `;
  const row = rows[0];
  if (!row) return null;
  const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
  return { data: new Uint8Array(bytes), contentType: row.content_type || "image/jpeg" };
}

/** The whole shared record as a downloadable backup, photos included as base64. */
export async function exportFamilyBackup(): Promise<LineageBackup> {
  const sql = await getSql();
  const found = await readFamilyRecord();
  const record = found?.record ?? { ...emptyRecordBody(), photos: [] as Photo[] };

  const rows = await sql<{ id: string; data: Uint8Array | ArrayBuffer }>`
    select id, data from family_photo where user_id = ${SHARED_FAMILY_ID}
  `;
  const bytes = new Map(rows.map((row) => [row.id, toBase64(row.data)]));

  const photos: BackupPhoto[] = record.photos.map((photo) => ({
    ...photo,
    data: bytes.get(photo.id),
  }));

  return {
    kind: "lineage-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    people: record.people as Person[],
    contacts: record.contacts,
    links: record.links,
    unions: record.unions,
    events: record.events,
    honorees: record.honorees,
    photos,
  };
}
