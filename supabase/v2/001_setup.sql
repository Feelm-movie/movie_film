-- feelm 새 DB(태오 Supabase 프로젝트, 2026-12-03) 첫 설정. Supabase 대시보드 → SQL Editor에 통째로 붙여 넣고 한 번 실행한다.
-- 예전 팀 DB(supabase/migrations/)와는 따로다. 예전 영화 프로필·벡터 표는 지금 엔진(로컬 파일)이 쓰지 않아서 옮기지 않는다.
--
-- 담는 것
--   1) audience_notes  : 결과 화면 '관객 반응' 0~3줄 (유튜브 리뷰 댓글을 AI가 미리 요약한 것)
--   2) request_counts  : 날짜별 횟수. 지금은 위기 안내를 보여 준 하루 합계(lib/server/crisisCount.ts)만 쓴다
--
-- 보안: 모든 표에 RLS(행 단위 접근 제한)를 켜고 허용 규칙을 만들지 않는다.
--       그러면 브라우저용 키(publishable/anon)로는 읽기·쓰기가 전부 막히고, 서버의 secret 키만 접근한다.
-- 개인정보·약관: 사용자 문장, IP, 유튜브 댓글 원문은 저장하지 않는다. 댓글은 요약 문장과 개수만 둔다.

-- ── 1) 관객 반응 ─────────────────────────────────────────
create table public.audience_notes (
  tmdb_id       bigint primary key,                -- TMDB 영화 ID (추천 응답의 movie.id와 같다)
  title         text,                              -- 사람이 표를 볼 때 알아보기 쉽게. 서버는 읽지 않는다
  notes         text[] not null default '{}',      -- 0~3줄, 한 줄 40자 안 (화면이 폰에서 두 줄까지만 생각해 둔 길이)
  comment_count int,                               -- 요약에 쓴 댓글 수 (근거가 얼마나 되는지)
  source        text not null default 'youtube_comments', -- 출처. 약관 문제가 생기면 이 값으로 골라 한 번에 지운다
  updated_at    timestamptz not null default now(),
  constraint audience_notes_max_3 check (cardinality(notes) <= 3),
  constraint audience_notes_max_40 check (
    coalesce(char_length(notes[1]), 0) <= 40 and
    coalesce(char_length(notes[2]), 0) <= 40 and
    coalesce(char_length(notes[3]), 0) <= 40
  )
);

alter table public.audience_notes enable row level security;

-- ── 2) 날짜별 횟수 ───────────────────────────────────────
-- 한 줄 = 한 칸의 횟수. 예: crisis:d:2026-12-03 (한국 날짜, 서버 코드가 만든다)
-- 나중에 요청 제한(지금은 서버 메모리)을 옮길 때도 이 표를 쓴다: ip:<해시>:m:…, ip:<해시>:d:…
create table public.request_counts (
  bucket     text primary key,
  count      integer not null default 0,
  expires_at timestamptz            -- 지나면 지워도 되는 줄. null이면 계속 보관(위기 합계 등)
);

create index request_counts_expires_at_idx on public.request_counts (expires_at);

alter table public.request_counts enable row level security;

-- 여러 칸을 한 번에 1씩 올리고 올린 뒤의 값을 돌려준다(예전 팀 DB와 같은 함수).
-- 서버가 여러 개로 떠서 동시에 불러도 숫자가 꼬이지 않게 "없으면 만들고, 있으면 +1"을 한 문장으로 처리한다.
create function public.increment_counters(p_buckets text[], p_expires_at timestamptz[])
returns integer[]
language plpgsql
set search_path = ''
as $$
declare
  result integer[] := '{}';
  new_count integer;
begin
  if coalesce(array_length(p_buckets, 1), 0) <> coalesce(array_length(p_expires_at, 1), 0) then
    raise exception 'p_buckets와 p_expires_at의 길이가 달라요';
  end if;

  for i in 1 .. coalesce(array_length(p_buckets, 1), 0) loop
    insert into public.request_counts as rc (bucket, count, expires_at)
    values (p_buckets[i], 1, p_expires_at[i])
    on conflict (bucket) do update set count = rc.count + 1
    returning rc.count into new_count;
    result := result || new_count;
  end loop;
  return result;
end;
$$;

-- 기한이 지난 칸을 지운다(요청 제한을 옮긴 뒤 하루 한 번 부른다). 지운 줄 수를 돌려준다.
create function public.delete_expired_counters()
returns integer
language sql
set search_path = ''
as $$
  with deleted as (
    delete from public.request_counts where expires_at < now() returning 1
  )
  select count(*)::integer from deleted;
$$;

-- ── 권한: 서버(service_role)만 ───────────────────────────
revoke all on public.audience_notes, public.request_counts from anon, authenticated;
grant select, insert, update, delete on public.audience_notes, public.request_counts to service_role;

revoke execute on function public.increment_counters(text[], timestamptz[]) from public, anon, authenticated;
grant execute on function public.increment_counters(text[], timestamptz[]) to service_role;
revoke execute on function public.delete_expired_counters() from public, anon, authenticated;
grant execute on function public.delete_expired_counters() to service_role;
