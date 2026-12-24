-- Supabase > SQL Editor 에 붙여 넣고 Run 하세요. (한 번만 실행)

-- 1) 답사 기록 테이블
create table if not exists public.buildings (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  architect   text,
  firm        text,                                  -- 건축사무소
  origin      text not null default 'kr' check (origin in ('kr','intl')),  -- kr=한국작가, intl=외국작가
  year        text,
  purpose     text,
  address     text,
  region      text,
  lat         double precision,
  lng         double precision,
  visited     date,
  rating      int  default 0 check (rating between 0 and 5),
  info        text,
  feeling     text,
  tags        text[] default '{}',
  photos      jsonb  default '[]'::jsonb,   -- [{ "path": "...", "url": "..." }]
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 2) 누구나 읽기, 로그인한 관리자만 쓰기
alter table public.buildings enable row level security;
drop policy if exists "buildings read"   on public.buildings;
drop policy if exists "buildings insert" on public.buildings;
drop policy if exists "buildings update" on public.buildings;
drop policy if exists "buildings delete" on public.buildings;
create policy "buildings read"   on public.buildings for select using (true);
create policy "buildings insert" on public.buildings for insert to authenticated with check (true);
create policy "buildings update" on public.buildings for update to authenticated using (true) with check (true);
create policy "buildings delete" on public.buildings for delete to authenticated using (true);

-- 2-1) 사이트(API)에서 테이블에 접근할 권한
grant usage on schema public to anon, authenticated;
grant select on public.buildings to anon, authenticated;
grant insert, update, delete on public.buildings to authenticated;

-- 3) 사진 저장소 (공개 버킷)
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do update set public = true;

drop policy if exists "photos read"   on storage.objects;
drop policy if exists "photos insert" on storage.objects;
drop policy if exists "photos update" on storage.objects;
drop policy if exists "photos delete" on storage.objects;
create policy "photos read"   on storage.objects for select using (bucket_id = 'photos');
create policy "photos insert" on storage.objects for insert to authenticated with check (bucket_id = 'photos');
create policy "photos update" on storage.objects for update to authenticated using (bucket_id = 'photos');
create policy "photos delete" on storage.objects for delete to authenticated using (bucket_id = 'photos');

-- 4) API가 새 테이블을 바로 인식하도록 새로고침
-- (이미 테이블을 만든 경우) 건축사무소 칸 추가
alter table public.buildings add column if not exists firm text;

notify pgrst, 'reload schema';
