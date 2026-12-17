-- The family record and its photos, kept per account.
--
-- One row per account in `family_record` holds the record itself (people,
-- contacts, links, unions, events, honorees). Photos live in `family_photo`,
-- one row per photo, with the image bytes in the `data` column, so a photo is
-- available to every device that signs in to the account.
--
-- `user_id` is TEXT (not UUID) and has NO foreign key to "user": with sign-in
-- turned off the app uses the fixed id 'dev-user', which has no row in "user".
-- Every query is scoped by the signed-in user id in the server code.
--
-- A photo belongs to exactly one of a person, a partnership, or an occasion.
-- The 2 MB cap per photo is enforced here as well as in the server code
-- (2097152 bytes = 2 * 1024 * 1024).

create table if not exists family_record (
  user_id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists family_photo (
  id text primary key,
  user_id text not null,
  person_id text,
  union_id text,
  event_id text,
  caption text,
  is_primary boolean not null default false,
  content_type text not null default 'image/jpeg',
  byte_size integer not null,
  data bytea not null,
  created_at timestamptz not null default now(),
  constraint family_photo_one_owner check (
    (case when person_id is null then 0 else 1 end) +
    (case when union_id is null then 0 else 1 end) +
    (case when event_id is null then 0 else 1 end) = 1
  ),
  constraint family_photo_max_size check (byte_size between 1 and 2097152)
);

create index if not exists family_photo_user_idx on family_photo (user_id);
