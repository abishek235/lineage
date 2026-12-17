/**
 * Photo limits shared by the browser (compression, messages), the server
 * functions (upload check) and the SQL schema (mirrored in
 * migrations/0003_family.sql — keep the byte number in step).
 */

/** Largest photo the database stores, in bytes (2 MB). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Largest file the browser accepts before it is compressed, in bytes. */
export const MAX_PHOTO_UPLOAD_BYTES = 12 * 1024 * 1024;

/** Human text for the cap, used in messages. */
export const MAX_PHOTO_LABEL = "2 MB";
