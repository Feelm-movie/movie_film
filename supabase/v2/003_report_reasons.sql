-- 한줄평 신고 사유 (2026-12-03, docs/designs/comments-v1.md 2·3번). 002_comments.sql 다음에 SQL Editor에 통째로 붙여 넣고 한 번 실행한다.
-- 신고는 의견이 다른지를 판단하지 않고 규칙을 어겼는지만 본다. 그래서 사유는 정해진 4개 중에서만 고른다(자유 입력 없음).
--   spoiler  = 결말·반전을 말해요          → 3번 쌓이면 숨겨 두고 사람이 확인
--   abuse    = 욕설·비하가 있어요          → 3번 쌓이면 숨겨 두고 사람이 확인
--   ad       = 광고·연락처가 있어요        → 1번에 바로 숨겨 두고 사람이 확인(판단이 갈릴 일이 거의 없다)
--   offtopic = 이 영화와 상관없는 글이에요 → 3번 쌓이면 숨겨 두고 사람이 확인
-- 태오는 표 편집기에서 held 글의 사유별 횟수를 보고 shown 또는 hidden으로 바꾼다.

alter table public.movie_comments
  add column reports_spoiler  integer not null default 0,
  add column reports_abuse    integer not null default 0,
  add column reports_ad       integer not null default 0,
  add column reports_offtopic integer not null default 0;

-- 예전 함수(사유 없음)는 지운다. 서버도 같이 바뀐다
drop function if exists public.report_comment(bigint);

-- 신고 1번 올리기(전체 횟수 + 사유별 횟수). 숨김 조건이 되면 그 자리에서 held로 바꾼다(한 문장이라 동시에 눌러도 숫자가 꼬이지 않는다).
-- 바뀐 뒤의 status를 돌려준다. 없는 글이거나 사유가 이상하면 null.
create function public.report_comment(p_id bigint, p_reason text)
returns text
language sql
set search_path = ''
as $$
  update public.movie_comments
  set report_count     = report_count + 1,
      reports_spoiler  = reports_spoiler  + (p_reason = 'spoiler')::int,
      reports_abuse    = reports_abuse    + (p_reason = 'abuse')::int,
      reports_ad       = reports_ad       + (p_reason = 'ad')::int,
      reports_offtopic = reports_offtopic + (p_reason = 'offtopic')::int,
      status = case when status = 'shown' and (p_reason = 'ad' or report_count + 1 >= 3) then 'held' else status end,
      held_reason = case when status = 'shown' and (p_reason = 'ad' or report_count + 1 >= 3) then 'reports' else held_reason end
  where id = p_id and p_reason in ('spoiler', 'abuse', 'ad', 'offtopic')
  returning status;
$$;

revoke execute on function public.report_comment(bigint, text) from public, anon, authenticated;
grant execute on function public.report_comment(bigint, text) to service_role;
