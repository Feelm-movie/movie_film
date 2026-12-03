# 한줄평 v1 설계 (2026-12-03, 태오)

유튜브 댓글 AI 요약을 접고, feelm에서 추천받아 실제로 본 사람이 남기는 한줄평으로 "먼저 본 사람들" 칸을 채운다.
(왜: AI 요약은 영화마다 OpenAI 비용이 들고, 남의 플랫폼 댓글보다 우리 서비스에서 보고 온 사람의 말이 더 믿을 만하다)

## 1. 흐름

1. 결과 화면에서 "보러 가기"를 누른다 → 지금처럼 본 영화로 기억한다(`lib/client/watched.ts`).
2. 다음에 첫 화면에 오면 만족도 카드가 뜬다(지금 있는 카드).
3. 표정(별로·그저 그래·좋았어)을 고르면 **감사 문구 대신 한줄평 칸이 펼쳐진다.**
   - "한 줄로 남겨 주세요(선택)" · 40자 · 글자 수 표시
   - 칸 아래 안내: "남긴 글은 이 영화를 추천받은 다른 사람에게 보여요"
   - 버튼: 남기기 / 건너뛰기. 건너뛰면 지금처럼 감사 문구 후 닫힌다.
   - "아직 안 봤어요"를 고르면 칸을 열지 않는다.
4. 결과 화면 "먼저 본 사람들"에 그 영화의 한줄평이 3개까지 보인다. 줄마다 남긴 사람이 고른 표정을 붙인다.
   - 제목 옆에 전체 인원("· 12명"), 그 아래에 표정별 인원(좋아졌어요 8 · 그저 그랬어요 3 · 별로였어요 1)을 둔다. 0명인 표정도 흐리게 자리를 둔다.
   - 3줄은 최신순만 쓰지 않고 표정을 섞는다: 표정마다 가장 최근 글을 먼저 하나씩, 모자라면 그다음 최근 글로 채운 뒤 최신순으로 보여 준다(DB 함수 `comment_summary`).
     (왜: 최근 세 사람이 모두 '별로였어요'면 앞서 좋았다는 사람이 많아도 부정적으로만 보인다)
   - 칸 높이는 3줄에서 멈춘다. 4개 이상이어도 레이아웃은 그대로다.

## 2. 화면 규칙

- **빈 칸을 숨기지 않는다.** 한줄평이 없으면 "아직 남긴 사람이 없어요. 보고 나서 첫 한줄평을 남겨 주세요."를 보여 준다. (왜: 처음엔 모든 영화가 0개라, 숨기면 기능이 있는지도 모른다)
- ⓘ 안내 문구를 바꾼다: "AI가 요약했어요" → "feelm에서 이 영화를 보고 온 사람들이 남긴 글이에요".
- 줄마다 작은 "신고" 버튼(누르는 곳 44px). 누르면 신고 창이 아래에서 올라온다 → 사유를 골라 "신고하기" → "신고했어요" 후 그 줄을 내 화면에서 바로 숨긴다.
  - **의견은 판단하지 않고 규칙 위반만 본다.** 창 위에 "생각이 다른 글은 신고할 수 없어요"를 먼저 알린다. (왜: 사람마다 느낌이 다른데 그걸 신고로 받으면 기준이 없다)
  - 사유는 정해진 4개만 고른다(자유 입력 없음): 결말·반전을 말해요 / 욕설·비하가 있어요 / 광고·연락처가 있어요 / 이 영화와 상관없는 글이에요.
  - 광고·연락처는 1번에, 나머지는 신고 3번에 held. 표에 사유별 횟수(`reports_spoiler` 등)가 남아 태오가 그걸 보고 정한다 (`supabase/v2/003_report_reasons.sql`).
- 문구는 모두 `content/copy.ts`의 `review`·`result` 구역에 둔다.

## 3. 거르기 (자동 → 걸린 것만 사람 확인)

남기기를 누르면 서버가 검사한다.
- **바로 거절**(다시 쓰게 함): 2자 미만·40자 초과, 링크·연락처·메일.
- **숨겨 두기**(`status = held`): 욕설·비하어, 스포일러 낌새(결말·반전·범인·죽는다 등), 같은 기기에서 같은 글 반복. 쓴 사람에게는 "확인한 뒤에 올라가요"라고 솔직하게 알린다.
- **바로 공개**(`status = shown`): 나머지.
- 신고가 3번 쌓이면 자동으로 `held`가 된다.
- `held`는 태오가 Supabase 대시보드 표 편집기에서 보고 `shown` 또는 `hidden`으로 바꾼다. 관리자 화면은 사용자 화면에 만들지 않는다.
- 거르기 규칙은 `lib/server/commentFilter.ts` 한 곳에 두고 테스트를 붙인다(유튜브 수집 스크립트에 쓰던 정규식을 옮겨 온다).

## 4. 도배 막기 (로그인 없음)

- 새 DB의 `request_counts` + `increment_counters()`를 쓴다(서버 복사본이 여러 개여도 함께 센다).
- 버킷 열쇠는 IP를 그대로 쓰지 않고 `sha256(IP + 오늘 날짜 + IP_HASH_SALT)` 앞 16자를 쓴다. 하루 지나면 지운다.
- 한 사람 하루 한줄평 5개, 같은 영화 1개, 신고 하루 20번·같은 글 1번.
- 한줄평 표에는 IP·기기 정보를 **저장하지 않는다.** (왜: 개인정보를 갖지 않으면 지킬 것도 없다)

## 5. DB (`supabase/v2/002_comments.sql`)

```sql
create table movie_comments (
  id bigint generated always as identity primary key,
  tmdb_id bigint not null,
  body text not null check (char_length(body) between 2 and 40),
  mood text not null check (mood in ('bad','okay','good')),
  status text not null default 'shown' check (status in ('shown','held','hidden')),
  held_reason text,            -- 'filter' | 'reports'
  report_count int not null default 0,
  created_at timestamptz not null default now()
);
create index on movie_comments (tmdb_id, created_at desc) where status = 'shown';
-- RLS 켬, anon·authenticated revoke, service_role만 (001과 같음)
-- 신고: report_comment(id) 함수가 report_count + 1, 3 이상이면 held로 바꾼다(한 번에 처리해 동시에 눌러도 안 꼬임)
drop table if exists audience_notes; -- 비어 있는 예전 요약 표
```

## 6. API

| 주소 | 하는 일 | 응답 |
|---|---|---|
| `POST /api/comments` `{movie_id, mood, body}` | 검사 → 저장 | `{status: "shown" \| "held"}`, 거절이면 `{error: "too_short" \| "too_long" \| "not_allowed" \| "rate_limited"}` |
| `POST /api/comments/report` `{comment_id, reason}` | 신고 1 올림(사유는 spoiler·abuse·ad·offtopic) | `{ok: true}` |
| 읽기 | 따로 없음. `/api/recommend`가 영화 정보에 붙여 준다 | |

- `types/api.ts`의 `Movie.audience_notes?: string[]`를 `comments?: { id: number; body: string; mood: "bad" \| "okay" \| "good" }[]`로 바꾼다. 빈 배열이면 화면이 빈 칸 안내를 보여 준다. 칸이 없으면(DB 키 없음·오류) 칸 전체를 숨긴다.
- 읽기는 지금 `audienceNotes.ts`처럼 1.5초 안에 못 받으면 칸 없이 추천을 그대로 낸다.
- 토스 정적 빌드도 같은 API를 부른다(`NEXT_PUBLIC_API_BASE`, CORS는 `proxy.ts`가 이미 POST를 허락함).

## 7. GA

- `review_comment_submit { movie_id, after_mood, result: "shown" | "held" | "rejected" }` — 글 내용은 보내지 않는다.
- `comment_report { movie_id, reason }`
- `types/api.ts`의 GA 이벤트 목록에 두 개를 더한다.

## 8. 지우는 것

- `scripts/audience/collect-notes.mjs`, `scripts/audience/import-notes.mjs`(커밋 전이라 기록에도 없음)
- `.env.example`의 `YOUTUBE_API_KEY`
- `lib/server/audienceNotes.ts` → `lib/server/comments.ts`로 바꿔 쓴다.
- `RECOMMEND_DEMO_NOTES_ONLY`는 남긴다. 예전 팀 DB를 쓰는 rag 엔진 전용이라 지금 엔진(local)에는 영향이 없다.

## 9. 새 키

- `IP_HASH_SALT`(아무 긴 문자열, 서버 전용) → `.env.example`에 이름만 추가. 로컬·Vercel에는 태오가 직접 넣는다.

## 10. 확인할 것

- 거르기 규칙 테스트(욕설·스포·연락처·길이)
- 저장·신고 API 테스트(가짜 Supabase 응답)
- 만족도 카드: 표정 → 칸 펼침 → 남기기/건너뛰기, 360·390·412px, 키보드만으로도 남길 수 있는지
- 결과 화면: 0개(빈 칸 안내)·1개·3개·40자 두 줄
- 운영 빌드(`next start`)로 실제 새 DB에 한 줄 남기고 결과 화면에 뜨는지

## 하지 않는 것 (v1)

- 로그인·닉네임·수정·삭제(자기 글 지우기는 로그인을 붙일 때)
- 좋아요·답글
- 한줄평을 추천 점수에 쓰기(모이면 다음에 생각한다)
