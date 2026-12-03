-- 한줄평 (2026-12-03, docs/designs/comments-v1.md). 001_setup.sql 다음에 SQL Editor에 통째로 붙여 넣고 한 번 실행한다.
-- feelm에서 추천받아 본 사람이 만족도 카드에서 남긴 한 줄을, 결과 화면 '먼저 본 사람들'에 보여 준다.
--
-- 개인정보: 글과 고른 표정만 저장한다. IP·기기 정보·사용자 문장은 저장하지 않는다.
--           도배를 막는 횟수는 request_counts에 IP를 바꾼 값(해시)으로만 세고, 기한이 지나면 지운다.
-- 보안: 001과 같다. RLS를 켜고 허용 규칙을 만들지 않아 서버의 secret 키만 읽고 쓴다.

create table public.movie_comments (
  id           bigint generated always as identity primary key,
  tmdb_id      bigint not null,                    -- TMDB 영화 ID (추천 응답의 movie.id와 같다)
  body         text not null check (char_length(body) between 2 and 40),
  mood         text not null check (mood in ('bad', 'okay', 'good')),
  -- shown = 보임, held = 숨겨 두고 사람이 확인(자동 거르기·신고 3번), hidden = 확인 뒤 숨김
  status       text not null default 'shown' check (status in ('shown', 'held', 'hidden')),
  held_reason  text check (held_reason in ('filter', 'repeat', 'reports')),
  report_count integer not null default 0,
  created_at   timestamptz not null default now()
);

-- 결과 화면이 "이 영화의 보이는 글, 최신순"만 읽는다
create index movie_comments_shown_idx on public.movie_comments (tmdb_id, created_at desc) where status = 'shown';
-- 태오가 표 편집기에서 확인할 글을 빨리 찾게
create index movie_comments_held_idx on public.movie_comments (created_at desc) where status = 'held';

alter table public.movie_comments enable row level security;

-- 신고 1번 올리기. 3번이 되면 그 자리에서 held로 바꾼다(동시에 눌러도 한 문장이라 숫자가 꼬이지 않는다).
-- 바뀐 뒤의 status를 돌려준다. 없는 글이면 null.
create function public.report_comment(p_id bigint)
returns text
language sql
set search_path = ''
as $$
  update public.movie_comments
  set report_count = report_count + 1,
      status = case when status = 'shown' and report_count + 1 >= 3 then 'held' else status end,
      held_reason = case when status = 'shown' and report_count + 1 >= 3 then 'reports' else held_reason end
  where id = p_id
  returning status;
$$;

-- 결과 화면용 요약: 영화마다 보이는 글의 표정별 개수와 보여 줄 3줄.
-- 3줄은 최신순만 쓰지 않고 표정을 섞는다: 표정마다 가장 최근 글을 먼저 하나씩, 모자라면 그다음 최근 글로 채운다.
-- (왜: 최근 세 사람이 모두 '별로였어요'면 앞서 좋았다는 사람이 많아도 부정적으로만 보인다)
-- 돌려주는 줄 순서는 최신순. 글이 없는 영화는 줄이 없다(서버가 0으로 채운다).
create function public.comment_summary(p_ids bigint[])
returns table (tmdb_id bigint, bad integer, okay integer, good integer, picks jsonb)
language sql
stable
set search_path = ''
as $$
  with shown as (
    select c.id, c.tmdb_id, c.body, c.mood, c.created_at,
           row_number() over (partition by c.tmdb_id, c.mood order by c.created_at desc, c.id desc) as mood_rank
    from public.movie_comments c
    where c.tmdb_id = any (p_ids) and c.status = 'shown'
  ),
  ranked as (
    select s.*,
           row_number() over (partition by s.tmdb_id order by s.mood_rank, s.created_at desc, s.id desc) as pick_rank
    from shown s
  )
  select r.tmdb_id,
         (count(*) filter (where r.mood = 'bad'))::integer,
         (count(*) filter (where r.mood = 'okay'))::integer,
         (count(*) filter (where r.mood = 'good'))::integer,
         coalesce(
           jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'mood', r.mood) order by r.created_at desc, r.id desc)
             filter (where r.pick_rank <= 3),
           '[]'::jsonb)
  from ranked r
  group by r.tmdb_id;
$$;

revoke all on public.movie_comments from anon, authenticated;
grant select, insert, update, delete on public.movie_comments to service_role;
revoke execute on function public.report_comment(bigint) from public, anon, authenticated;
grant execute on function public.report_comment(bigint) to service_role;
revoke execute on function public.comment_summary(bigint[]) from public, anon, authenticated;
grant execute on function public.comment_summary(bigint[]) to service_role;

-- 유튜브 요약을 접어서(12/3) 비어 있는 예전 표를 지운다
drop table if exists public.audience_notes;
