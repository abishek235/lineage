import { validateBackup, type BackupPhoto, type FamilyRecord, type LineageBackup } from "@/lib/family/backup";
import { loadFamilyBackup, saveFamilyRecord } from "@/lib/family/family.functions";
import { base64ToBlob, blobToBase64, getPhotoBlob, putPhotoBlob } from "@/lib/family/photos";
import { useFamilyStore } from "@/lib/family/store";

/**
 * JSON backup and restore.
 *
 * A signed-in backup is built on the server from the shared record, so it
 * contains every photo, whichever device added it. Signed out, the backup is
 * built from this device (record plus cached image bytes).
 *
 * A restore replaces the record and saves it to the shared tree when signed in;
 * the local copy is written first so the tree paints at once.
 */

export interface RestoreResult {
  ok: true;
  /** True when the restored record also reached the shared tree. */
  saved: boolean;
}

async function localBackup(): Promise<LineageBackup> {
  const state = useFamilyStore.getState();
  const photos: BackupPhoto[] = [];
  for (const photo of state.photos) {
    const blob = await getPhotoBlob(photo.id).catch(() => undefined);
    photos.push({ ...photo, data: blob ? await blobToBase64(blob) : undefined });
  }
  return {
    kind: "lineage-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    people: state.people,
    contacts: state.contacts,
    links: state.links,
    unions: state.unions,
    events: state.events,
    honorees: state.honorees,
    photos,
  };
}

export async function buildBackup(): Promise<LineageBackup> {
  try {
    return await loadFamilyBackup();
  } catch {
    return localBackup();
  }
}

export function downloadBackup(backup: LineageBackup): void {
  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `lineage-${backup.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function readBackupFile(file: File): Promise<{ ok: true; backup: LineageBackup } | { ok: false; error: string }> {
  if (file.size > 64 * 1024 * 1024) return { ok: false, error: "That backup is larger than 64 MB." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: "That file is not a Lineage backup." };
  }
  return validateBackup(parsed);
}

export async function applyBackup(backup: LineageBackup): Promise<RestoreResult> {
  const record: FamilyRecord = {
    people: backup.people,
    contacts: backup.contacts,
    links: backup.links,
    unions: backup.unions,
    events: backup.events,
    honorees: backup.honorees,
    photos: backup.photos.map(({ data: _data, ...photo }) => photo),
  };

  useFamilyStore.getState().replaceRecord(record);

  for (const photo of backup.photos) {
    if (!photo.data) continue;
    try {
      await putPhotoBlob(photo.id, base64ToBlob(photo.data));
    } catch {
      // The cache is optional; the account copy carries the photo.
    }
  }

  try {
    const result = await saveFamilyRecord({
      data: {
        record: {
          people: record.people,
          contacts: record.contacts,
          links: record.links,
          unions: record.unions,
          events: record.events,
          honorees: record.honorees,
        },
        photos: backup.photos.map((photo) => ({ ...photo })),
      },
    });
    return { ok: true, saved: result.ok };
  } catch {
    return { ok: true, saved: false };
  }
}
