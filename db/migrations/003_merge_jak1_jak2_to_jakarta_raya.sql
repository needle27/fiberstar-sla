-- Merge legacy JAK1/JAK2 into a single Jakarta Raya (JKT) area.
-- Safe to run multiple times. Run after 001/002 on each namespace database (staging first, then production).

begin;

-- 1) Ensure Jakarta Raya area exists for namespaces that still have legacy areas.
insert into areas (namespace, id, code, name, active, created_at, updated_at)
select distinct a.namespace, 'jkt', 'JKT', 'Jakarta Raya', true,
       (extract(epoch from now()) * 1000)::bigint,
       (extract(epoch from now()) * 1000)::bigint
from areas a
where a.id in ('jak1', 'jak2')
on conflict (namespace, id) do update
  set code = excluded.code,
      name = excluded.name,
      active = true,
      updated_at = excluded.updated_at;

-- 2) Remap references from legacy areas to Jakarta Raya.
update incidents
set area_id = 'jkt',
    updated_at = (extract(epoch from now()) * 1000)::bigint
where area_id in ('jak1', 'jak2');

update teams
set area_id = 'jkt',
    updated_at = (extract(epoch from now()) * 1000)::bigint
where area_id in ('jak1', 'jak2');

-- 3) Remap user area_ids (jsonb string array). Any jak1/jak2 becomes jkt (deduped).
update users
set area_ids = (
      select coalesce(jsonb_agg(distinct mapped_id), '[]'::jsonb)
      from (
        select case
          when value #>> '{}' in ('jak1', 'jak2') then 'jkt'
          else value #>> '{}'
        end as mapped_id
        from jsonb_array_elements(coalesce(area_ids, '[]'::jsonb)) as t(value)
      ) s
      where mapped_id is not null and mapped_id <> ''
    ),
    updated_at = (extract(epoch from now()) * 1000)::bigint
where coalesce(area_ids, '[]'::jsonb) ? 'jak1'
   or coalesce(area_ids, '[]'::jsonb) ? 'jak2';

-- 4) Remove legacy area rows (safe after references were remapped).
delete from areas where id in ('jak1', 'jak2');

commit;
