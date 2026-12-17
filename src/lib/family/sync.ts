import { useEffect, useSyncExternalStore } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import type { FamilyRecord } from "@/lib/family/backup";
import {
  loadFamilyRecord,
  saveFamilyRecord,
  type PhotoPayload,
} from "@/lib/family/family.functions";
import { blobToBase64, getPhotoBlob } from "@/lib/family/photos";
import { useFamilyStore } from "@/lib/family/store";

/**
 * Keeps the shared family record in the database and the browser in step.
 *
 * The database is the source of truth:
 *   1. On sign-in the shared server record replaces the local copy (the local
 *      copy stays for fast paint).
 *   2. Every local change is saved to the shared record after a short pause.
 *   3. If no shared record exists yet but this browser has one, that record is
 *      uploaded once, and the local copy is kept.
 *
 * Signed out, nothing is sent: the record stays on this device only. The UI says
 * so (`useFamilySaveState`).
 */

export type FamilySaveState = "idle" | "loading" | "saving" | "saved" | "error" | "signed-out";

const STORAGE_KEY = "lineage-family-v1";
const MOVED_KEY = "lineage-family-moved-v1";
const SAVE_DELAY = 700;

let state: FamilySaveState = "idle";
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function setFamilySaveState(next: FamilySaveState): void {
  if (state === next) return;
  state = next;
  emit();
}

export function getFamilySaveState(): FamilySaveState {
  return state;
}

export function subscribeFamilySave(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFamilySaveState(): FamilySaveState {
  return useSyncExternalStore(subscribeFamilySave, getFamilySaveState, () => "idle" as FamilySaveState);
}

/** Photo ids the shared record is known to hold bytes for. */
const storedPhotoIds = new Set<string>();
let applyingRemote = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function localRecord(): FamilyRecord {
  const snapshot = useFamilyStore.getState();
  return {
    people: snapshot.people,
    contacts: snapshot.contacts,
    links: snapshot.links,
    unions: snapshot.unions,
    events: snapshot.events,
    honorees: snapshot.honorees,
    photos: snapshot.photos,
  };
}

function recordBody(record: FamilyRecord) {
  return {
    people: record.people,
    contacts: record.contacts,
    links: record.links,
    unions: record.unions,
    events: record.events,
    honorees: record.honorees,
  };
}

function unauthorized(error: unknown): boolean {
  return error instanceof Error && error.message === "Unauthorized";
}

/**
 * Send the whole record to the shared family record.
 *
 * `allPhotos` re-sends image bytes for every photo (used for the one-time move
 * and for a restored backup). Otherwise bytes go up only for photos the shared
 * record does not hold yet.
 */
export async function pushFamilyRecord(
  options: { allPhotos?: boolean } = {},
): Promise<{ ok: boolean; error?: string }> {
  const snapshot = localRecord();
  const photos: PhotoPayload[] = [];
  for (const photo of snapshot.photos) {
    if (!options.allPhotos && storedPhotoIds.has(photo.id)) {
      photos.push({ ...photo });
      continue;
    }
    const blob = await getPhotoBlob(photo.id).catch(() => undefined);
    photos.push(blob ? { ...photo, data: await blobToBase64(blob) } : { ...photo });
  }

  setFamilySaveState("saving");
  try {
    const result = await saveFamilyRecord({ data: { record: recordBody(snapshot), photos } });
    if (!result.ok) {
      setFamilySaveState("error");
      return { ok: false, error: result.error };
    }
    storedPhotoIds.clear();
    for (const id of result.photoIds ?? []) storedPhotoIds.add(id);
    setFamilySaveState("saved");
    return { ok: true };
  } catch (error) {
    setFamilySaveState(unauthorized(error) ? "signed-out" : "error");
    return { ok: false, error: "Could not save to your account." };
  }
}

/** Queue a save after the current burst of edits settles. */
export function scheduleFamilySave(): void {
  if (applyingRemote) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void pushFamilyRecord();
  }, SAVE_DELAY);
}

function hasBrowserRecord(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { state?: { people?: unknown } };
    return Array.isArray(parsed?.state?.people) && (parsed.state.people as unknown[]).length > 0;
  } catch {
    return false;
  }
}

function movedAlready(userId: string): boolean {
  try {
    return localStorage.getItem(`${MOVED_KEY}:${userId}`) === "1";
  } catch {
    return false;
  }
}

function markMoved(userId: string): void {
  try {
    localStorage.setItem(`${MOVED_KEY}:${userId}`, "1");
  } catch {
    // Private mode: the marker is only an optimisation.
  }
}

/** Wait for zustand's persisted copy, with a short ceiling so we never hang. */
function waitForHydration(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (useFamilyStore.persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const unsubscribe = useFamilyStore.persist.onFinishHydration(() => {
      unsubscribe();
      finish();
    });
    setTimeout(() => {
      unsubscribe();
      finish();
    }, 3000);
  });
}

/** Load the shared record, or move this browser's record up once. */
export async function loadFamilyForUser(userId: string): Promise<void> {
  setFamilySaveState("loading");
  await waitForHydration();

  let snapshot;
  try {
    snapshot = await loadFamilyRecord();
  } catch (error) {
    setFamilySaveState(unauthorized(error) ? "signed-out" : "error");
    return;
  }

  storedPhotoIds.clear();

  if (snapshot.exists) {
    for (const photo of snapshot.record.photos) storedPhotoIds.add(photo.id);
    applyingRemote = true;
    try {
      useFamilyStore.getState().replaceRecord(snapshot.record);
    } finally {
      setTimeout(() => {
        applyingRemote = false;
      }, 0);
    }
    setFamilySaveState("saved");
    return;
  }

  if (hasBrowserRecord() && !movedAlready(userId)) {
    const result = await pushFamilyRecord({ allPhotos: true });
    if (result.ok) markMoved(userId);
    return;
  }

  setFamilySaveState("idle");
}

/**
 * Mount once (root route). Watches the signed-in user: loads the account record,
 * then saves every change.
 */
export function useFamilySync(): void {
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (isPending) return;
    if (!userId) {
      storedPhotoIds.clear();
      setFamilySaveState("signed-out");
      return;
    }
    void loadFamilyForUser(userId);
    const unsubscribe = useFamilyStore.subscribe(() => scheduleFamilySave());
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
    };
  }, [userId, isPending]);
}

/** True when the account already holds this photo's bytes. */
export function isPhotoStored(photoId: string): boolean {
  return storedPhotoIds.has(photoId);
}

/** Mark a photo as stored after the browser uploaded it directly. */
export function markPhotoStored(photoId: string): void {
  storedPhotoIds.add(photoId);
}
