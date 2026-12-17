-- One shared family record for every account.
--
-- Before this, each account had its own row keyed by user_id. Keep the admin's
-- record (or the oldest one) and move it to the shared key. Old rows are left
-- untouched so no data is lost.

update family_photo
set user_id = 'shared'
where user_id = (
  select user_id from family_record
  where user_id <> 'shared'
  order by
    case when user_id in (select user_id from app_admin) then 0 else 1 end,
    updated_at asc
  limit 1
)
and not exists (select 1 from family_record where user_id = 'shared');

insert into family_record (user_id, data, updated_at)
select 'shared', data, updated_at
from family_record
where user_id <> 'shared'
order by
  case when user_id in (select user_id from app_admin) then 0 else 1 end,
  updated_at asc
limit 1
on conflict (user_id) do nothing;
