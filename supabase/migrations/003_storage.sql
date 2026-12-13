-- AKE UKELAR — 003: приватное хранилище фотографий
-- Путь файла: {workspace_id}/{trip_id}/{date|cover}/{uuid}.jpg
-- Доступ только участникам пространства из первого сегмента пути. Ссылки — только подписанные (signed URL).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ake-photos', 'ake-photos', false, 15728640,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.ake_storage_ws(path text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return (string_to_array(path, '/'))[1]::uuid;
exception when others then
  return null;
end $$;

drop policy if exists ake_photos_obj_select on storage.objects;
create policy ake_photos_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'ake-photos' and public.ake_is_member(public.ake_storage_ws(name)));

drop policy if exists ake_photos_obj_insert on storage.objects;
create policy ake_photos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ake-photos' and public.ake_is_member(public.ake_storage_ws(name)));

drop policy if exists ake_photos_obj_update on storage.objects;
create policy ake_photos_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'ake-photos' and public.ake_is_member(public.ake_storage_ws(name)))
  with check (bucket_id = 'ake-photos' and public.ake_is_member(public.ake_storage_ws(name)));

drop policy if exists ake_photos_obj_delete on storage.objects;
create policy ake_photos_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ake-photos' and public.ake_is_member(public.ake_storage_ws(name)));

-- Строка photos должна указывать на файл своего же пространства
create or replace function public.ake_check_photo_path()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.ake_storage_ws(new.storage_path) is distinct from new.workspace_id then
    raise exception 'Путь фото не принадлежит пространству';
  end if;
  return new;
end $$;
drop trigger if exists ake_photos_path_chk on public.ake_photos;
drop trigger if exists ake_photos_zz_path_chk on public.ake_photos;
create trigger ake_photos_zz_path_chk before insert or update on public.ake_photos
  for each row execute function public.ake_check_photo_path();
-- триггеры срабатывают по алфавиту: photos_ws (из 002) проставляет workspace_id раньше, чем ake_photos_zz_path_chk
