// 서버(동훈)와 화면(민주)의 약속: API 요청·응답 모양, 오류 코드, OTT ID, GA 이벤트 이름.
// 2026-11-25 동훈·민주 협의 결과 기준. 11/26 PRD 1.10(첫 배포 = 공개 버전)에 맞춰
// 감정 읽기(/api/emotion)와 방향을 받는 추천 요청, "19" 배지 칸을 추가했다.
// - 데이터 칸 이름은 snake_case (C6)
// - 이미지는 TMDB 경로(`/abc.jpg`)만 보내고, 화면이 크기에 맞춰 주소 앞부분을 붙임 (C7)
// - 화면 문구는 보내지 않음. 서버는 코드값만, 문장은 AI가 만든 것(말 걸기·추천 이유)만 보냄

// ── 오류 코드 (모든 API 공통) ──────────────────────────────
// 서버는 오류일 때도 항상 JSON `{ ok: false, error }`를 보냄. 화면은 HTTP 상태가 아니라 이 값으로 판단 (D2).
export type ApiError =
  | 'invalid_input'    // 빈 입력·300자 초과 (400)
  | 'rate_limited'     // IP당 분당 20회 초과 (429). 잠깐 쉬면 다시 된다
  | 'daily_cap'        // 오늘 한도를 다 씀 (429): 기기당 하루 추천 10번, 또는 IP당 하루 150번. 성공한 추천만 센다. 다 쓴 사람은 감정 읽기에서도 이 코드로 막는다
  | 'budget_exhausted' // OpenAI 충전금 소진 (503)
  | 'timeout'          // 서버 15초 초과 (504)
  | 'ai_invalid'       // AI 응답 형식 오류, 1회 재시도 후에도 (502)
  | 'no_provider';     // 국내 OTT에 볼 수 있는 곳이 없음 (200)

export type ErrorResponse = { ok: false; error: ApiError };

// ── 기기 키 (12/3) ─────────────────────────────────────────
// 화면이 브라우저마다 한 번 만든 무작위 값(lib/client/device.ts)을 모든 API 요청 머리글에 붙인다. 개인정보는 없다.
// 서버는 감정·추천 호출 제한을 "기기당 하루 추천 10번 + IP당 하루 150번"으로 센다(같은 와이파이의 여러 사람이 한도를 나눠 쓰지 않게).
// 앱인토스에서는 나중에 이 자리에 사용자 식별키(anonKey)를 넣는다.
export const DEVICE_HEADER = "x-feelm-device";
export const DEVICE_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// ── OTT ID (B2: 영어 ID로 주고받음, TMDB 숫자와 바꾸는 표는 서버가 가짐) ──
export type OttId = 'netflix' | 'tving' | 'coupang' | 'disney' | 'wavve' | 'watcha';

// ── 감정·방향 ID (태오 시트 "FEELM 감정·방향 값 목록" 2026-11-25 기준) ──
// 영어 값은 서버·화면·GA가 주고받는 값이라 철자를 시트와 똑같이 유지한다.
// 한글(감정 이름·"지금 마음이 ○○" 문구·방향 칩 문구)은 content/copy.ts에 이 ID를 열쇠로 둔다.
export const EMOTIONS = ['sad', 'tired', 'anxious', 'angry', 'lonely', 'listless', 'excited', 'happy'] as const;
export type EmotionId = (typeof EMOTIONS)[number];
/** 기쁜 쪽 감정인지. 나머지는 모두 속상하거나 힘든 쪽이다 */
export const isJoy = (e: EmotionId) => e === 'happy' || e === 'excited';

// GA direction 값. comfort·thrill은 감정마다 칩 문구가 다르지만 GA에선 하나로 묶고,
// 필요하면 함께 보내는 emotion으로 나눠 본다(서영 확인). AI에도 감정을 같이 넘겨 뜻을 구분한다.
export const DIRECTIONS = ['cry', 'comfort', 'shift', 'stay', 'rest', 'energy', 'laugh', 'thrill', 'vent', 'think'] as const;
export type DirectionId = (typeof DIRECTIONS)[number];

// 감정별 방향 칩(화면에 보이는 순서) + "그냥 골라 주세요"이고 AI 짐작도 없을 때 쓰는 기본 방향
export const EMOTION_DIRECTIONS: Record<EmotionId, { options: DirectionId[]; default: DirectionId }> = {
  sad:      { options: ['cry', 'comfort', 'shift', 'stay'], default: 'comfort' },
  tired:    { options: ['rest', 'energy', 'laugh'],         default: 'rest' },
  anxious:  { options: ['comfort', 'thrill', 'energy'],     default: 'comfort' },
  angry:    { options: ['vent', 'laugh', 'comfort'],        default: 'vent' },
  lonely:   { options: ['comfort', 'cry', 'laugh', 'stay'], default: 'comfort' },
  listless: { options: ['rest', 'energy', 'thrill'],        default: 'rest' },
  excited:  { options: ['stay', 'thrill', 'laugh'],         default: 'stay' },
  happy:    { options: ['thrill', 'laugh', 'think'],        default: 'thrill' },
};

// 감정을 못 읽었을 때(문장에 감정이 없음·시간 초과·AI 오류) 보여 주는 방향 칩. 어느 감정에도 통하는 넷이다(태오 시안 11/30)
export const UNKNOWN_DIRECTIONS: DirectionId[] = ['rest', 'laugh', 'thrill', 'energy'];
// 방향 화면에 보인 칩 목록. 서버가 "함께 보였지만 고르지 않은 칩"을 알 때도 같은 목록을 쓴다
export const directionOptions = (emotion: EmotionId, emotionRead = true): DirectionId[] =>
  emotionRead ? EMOTION_DIRECTIONS[emotion].options : UNKNOWN_DIRECTIONS;

// ── v0 추천 요청: POST /api/recommend ─────────────────────
export type RecommendRequestV0 = {
  text: string;                // 사용자 문장 1~300자. 칩을 눌렀으면 칩 문장 (서버·DB·GA에 저장하지 않음)
  chip_id?: string;            // 예시 칩을 눌러 보냈을 때만 (B1, 예: 'chip_3')
  my_ott: OttId[];             // 빈 배열 = "상관없어요". v0는 받기만 하고 거르지 않음 (A2, 필터는 v1)
  skip_crisis_check?: boolean; // 위기 안내에서 "영화 추천 계속 볼게요"를 누른 뒤 같은 문장으로 다시 보낼 때 (B3)
};

// ── 결과 화면 영화 정보 (C1·C2·C4) ──────────────────────────
export type Movie = {
  id: number;                  // TMDB 영화 ID (GA movie_id)
  title: string;               // 한국어 제목
  original_title: string;
  year: number;                // 개봉 연도
  poster_path: string;         // TMDB 이미지 경로. 포스터 없는 영화는 서버가 미리 뺌
  overview: string;            // 줄거리 (한국어가 없으면 영어 그대로)
  runtime: number | null;      // 분. 모르면 null → 화면이 칸 숨김 (C5)
  rating: number | null;       // TMDB 평점. 평가 수가 적으면 null → 화면이 칸 숨김 (C5)
  vote_count: number;          // 평가한 사람 수
  genres: string[];            // 한국어 장르 이름
  still_paths: string[];       // 스틸컷 TMDB 이미지 경로. 없으면 빈 배열
  // 한줄평 0~3개 (12/3, docs/designs/comments-v1.md). feelm에서 이 영화를 보고 온 사람이 만족도 카드에서 남긴 글.
  // 표정을 섞어 고른다(표정마다 가장 최근 글 하나씩, 모자라면 그다음 최근 글). 보여 주는 순서는 최신순.
  // 빈 배열 = 아직 없음 → 화면이 "첫 한줄평을 남겨 주세요" 안내. 칸 없음(undefined) = DB 키 없음·오류·늦음 → 화면이 칸 전체를 숨김
  comments?: MovieComment[];
  // 보이는 한줄평 전체의 표정별 개수(3줄 밖의 글도 센다). comments가 있으면 항상 같이 온다. 합이 "○명"
  comment_counts?: Record<CommentMood, number>;
};

// ── 한줄평 ────────────────────────────────────────────────
export type CommentMood = 'bad' | 'okay' | 'good'; // 만족도 카드의 표정과 같은 값(아직 안 봤어요는 글을 받지 않음)
export const COMMENT_MIN = 2;
export const COMMENT_MAX = 40;                     // 화면이 폰에서 두 줄까지만 생각해 둔 길이
export const COMMENTS_SHOWN = 3;

export type MovieComment = {
  id: number;                  // 신고할 때 쓴다
  body: string;                // 2~40자
  mood: CommentMood;
};

// POST /api/comments
export type CommentRequest = { movie_id: number; mood: CommentMood; body: string };
// shown = 바로 보임, held = 자동 거르기에 걸려 숨겨 두고 사람이 확인한 뒤 보임
export type CommentSuccess = { ok: true; status: 'shown' | 'held' };
// too_short·too_long = 길이, not_allowed = 링크·연락처, rate_limited = 하루 5개·같은 영화 1개 넘음, unavailable = DB 키 없음·DB 오류
export type CommentError = 'invalid_input' | 'too_short' | 'too_long' | 'not_allowed' | 'rate_limited' | 'unavailable';
export type CommentResponse = CommentSuccess | { ok: false; error: CommentError };

// 신고 사유. 의견이 다른 건 신고가 아니라서 규칙 위반만 고를 수 있다(자유 입력 없음).
// ad는 1번에 바로 숨겨 두고, 나머지는 3번 쌓이면 숨겨 두고 사람이 확인한다 (supabase/v2/003_report_reasons.sql)
export const REPORT_REASONS = ['spoiler', 'abuse', 'ad', 'offtopic'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

// POST /api/comments/report — 몇 번 눌러도 같은 답(이미 신고했는지 알려 주지 않는다)
export type ReportRequest = { comment_id: number; reason: ReportReason };
export type ReportResponse = { ok: true } | { ok: false; error: 'invalid_input' | 'rate_limited' | 'unavailable' };

// 볼 수 있는 곳 (C3: OTT 이름 + 로고 + 보러 가기)
export type Provider = {
  id: OttId;
  name: string;                // OTT 이름 (TMDB 표기)
  logo_path: string;           // TMDB 로고 이미지 경로
  url: string;                 // 보러 가기 주소. 서버가 정해진 OTT 주소 형식 안에서만 만듦
  link_type: 'play' | 'search' | 'detail' | 'tmdb'; // GA ott_click의 link_type
  is_my_ott: boolean;
  paid?: true;                 // 구독으로는 못 보고 따로 결제(구매, 대여)해야 볼 수 있는 곳. 내 OTT로 치지 않는다. 화면에는 따로 표시하지 않는다(12/26 태오)
};

// ── v0 추천 응답 ──────────────────────────────────────────
export type RecommendSuccessV0 = {
  ok: true;
  crisis?: false;
  recommendation_id: string;
  emotion: EmotionId;          // AI가 짐작한 감정 (GA용)
  message: string;             // 말 걸기 (AI 문장)
  movie: Movie & {
    reason: string;            // 추천 이유 (AI 문장)
    providers: Provider[];
  };
  meta: {                      // 서버만 아는 값. 화면이 GA로 그대로 보냄 (E1)
    latency_ms: number;
    cold_start: boolean;
    on_my_ott: boolean;
  };
};

// 위기 표현일 때: 영화 정보 없이 이것만 보냄. 화면은 바로 상담 안내(109) 화면으로 감 (D4 v0)
export type CrisisResponse = { ok: true; crisis: true };

export type RecommendResponseV0 = RecommendSuccessV0 | CrisisResponse | ErrorResponse;

// ══ 첫 배포(공개 버전) API ══════════════════════════════════
// 위 V0 모양은 화면·서버가 아래 모양으로 옮기는 동안만 남겨 둔다(지금 코드가 바로 깨지지 않게).
// 둘 다 옮기면 V0 타입은 작은 PR로 지운다.
//
// 흐름: 한 줄 입력 → ① POST /api/emotion (감정 읽기) → 화면이 방향 칩을 보여줌
//       → 사용자가 칩 선택 → ② POST /api/recommend (방향을 붙여 추천)

// ── ① 감정 읽기 요청: POST /api/emotion ────────────────────
export type EmotionRequest = {
  text: string;                // 사용자 문장 1~300자. 칩을 눌렀으면 칩 문장 (서버·DB·GA에 저장하지 않음)
  chip_id?: string;            // 예시 칩을 눌러 보냈을 때만
  skip_crisis_check?: boolean; // 위기 안내에서 "영화 추천 계속 볼게요"를 누른 뒤 같은 문장으로 다시 보낼 때
};

// ── ① 감정 읽기 응답 ──────────────────────────────────────
export type EmotionSuccess = {
  ok: true;
  crisis?: false;
  // null = 4초 안에 못 읽음(시간 초과·AI 오류). 화면은 "한 번만 골라 줄래?"와 감정 목록 칩을 보여주고,
  // 사용자가 고른 감정으로 방향 칩을 이어서 보여준다 (설계 문서 "시간 예산").
  emotion: EmotionId | null;
  // 웃자고 쓴 글인지 속상한 글인지 가르기 어려울 때만 있는 두 번째 감정(12/26). 언제나 emotion의 반대쪽(isJoy)이다.
  // 이 값이 있으면 화면은 "지금 마음이 ○○"라고 단정하지 않고, 두 감정의 방향 칩을 섞어 보여 준다
  emotion_alt?: EmotionId;
  // AI가 문장에서 짐작한 방향. 항상 EMOTION_DIRECTIONS[emotion].options 안의 값이고, 없으면 null.
  // 화면은 이 칩을 미리 강조한다. 감정 없이 바람만 쓴 문장("가볍게 볼 거예요")이면 emotion은 null이고 이 값만 있을 수 있다(12/12).
  direction_guess: DirectionId | null;
  // 사연에서 마음이 가장 잘 드러나는 대목(밑줄 표시용, 12/26부터. 전에는 감정 낱말). 서버가 문장에 있는지 확인한 것만 보냄. 없으면 빈 배열
  keywords: string[];
  // 이 사연에 어울리는 영화의 결, 어울리는 순서(12/26). 화면이 moodsOf로 고른 방향에 맞는 세 개를 보여 준다. 없으면 방향마다 정해 둔 세 개
  moods?: MoodId[];
};

export type EmotionResponse = EmotionSuccess | CrisisResponse | ErrorResponse;

// ── ② 추천 요청: POST /api/recommend ──────────────────────
// 위기 확인은 ①에서 끝났으므로 ②에서는 다시 하지 않는다.
export type RecommendRequest = {
  text: string;                // ①과 같은 문장 (저장하지 않음)
  chip_id?: string;
  my_ott: OttId[];             // 빈 배열 = "상관없어요". 첫 배포부터 서버가 이 OTT로 거름
  emotion: EmotionId;          // ①의 emotion. ①이 null이면 화면이 자리만 채운 값을 넣고 아래 emotion_read를 false로 보낸다
  // false = 감정을 못 읽었거나(emotion은 자리만 채운 값) 두 감정 사이에서 헷갈렸다(12/26, emotion은 속상한 쪽). 서버는 이때 사용자의 감정을 단정해 말하지 않고 고른 방향에만 답한다.
  // 왜(12/12 태오): "가볍게 볼 거예요" → "그냥 골라 주세요"에 "많이 지치셨겠어요"가 나왔다. 자리 채운 감정(지침)을 AI가 진짜로 읽었다
  emotion_read?: boolean;
  // true = 사용자가 방향 칩을 고르지 않고 "그냥 골라 주세요"를 눌렀다(direction은 화면이 대신 정한 값).
  // 서버는 이때 "○○하고 싶으시군요"처럼 사용자가 그 방향을 바란 것으로 말하지 않고, 대신 골라 봤다는 맥락으로 건넨다(12/12 태오)
  direction_skipped?: boolean;
  // 사용자가 고른 방향. "그냥 골라 주세요"면 화면이 direction_guess ?? EMOTION_DIRECTIONS[emotion].default를 넣어 보냄
  direction: DirectionId;
  // 방향을 고른 뒤 한 번 더 물어 고른 영화의 결(12/23). "알아서 골라 주세요"나 "그냥 골라 주세요"면 칸 자체를 보내지 않는다.
  // 서버는 그 결의 영화를 후보 앞쪽에 세우고, 고르는 AI에게도 알린다. 틀린 값은 버리고 요청은 통과시킨다
  mood?: MoodId;
  // 이 브라우저에서 최근 추천받은 영화(최근 것부터 최대 MAX_SEEN편). 서버가 이 영화들을 빼고 고른다.
  // 화면이 localStorage에 기억해 두었다가 보냄. 로그인이 없어 브라우저 단위. 없거나 빈 배열이면 빼지 않음
  // 12/22: 기록(종이)에 남긴 영화도 보낼 때 이 칸 뒤쪽에 합친다(저장된 목록은 그대로, 합쳐서 최대 MAX_SEEN_SENT편).
  // 순서가 뜻을 가진다: 앞이 최근이다. 빼고 나서 5편을 못 채우면 서버가 맨 뒤(가장 오래된 것)부터 다시 허용한다.
  // 임시 로직의 AI 지시문에는 앞의 20편 제목만 넣는다(토큰이 늘지 않게). 나머지는 번호로만 거른다
  seen?: SeenMovie[];
  // 이 브라우저에서 "이 영화 제외하기"(싫어요)를 누른 영화(최근 것부터 최대 50편, 설계 문서 "싫어요한 영화는 다시 안 뜨게 하기").
  // 서버가 추천 1편과 rejects 모두에서 빼고, AI에게도 후보로 내지 말라고 알린다.
  // seen과 따로 두는 이유: 보관 편수가 다르고(300편/50편), 싫어요로 뺀 수(excluded_count)를 따로 세야 해서.
  // 화면이 seen과 같은 방식으로 localStorage에 기억해 두었다가 보냄. 없거나 빈 배열이면 빼지 않음
  disliked?: SeenMovie[];
  // 같은 문장으로 "다른 영화 추천"을 누르는 동안 화면에 지나간 영화(추천 1편 + rejects, 최근 것부터 최대 100편).
  // 서버가 추천 1편과 rejects 모두에서 뺀다. 저장하지 않고 이번 문장 동안만 들고 있다가 보낸다(새 문장이면 비움).
  // seen과 따로 두는 이유: seen에는 추천 1편만 넣는다. 고민했던 후보까지 빼는 것은 이 문장 동안만이고, 그 뒤에는 passed로 미루기만 한다.
  // 없거나 빈 배열이면 빼지 않음
  shown?: SeenMovie[];
  // 본 뒤 만족도 카드에서 '좋아졌어요'라고 답한 영화(최근 것부터 최대 MAX_LIKED편, 12/3).
  // 서버가 이 영화들과 결(줄거리·분위기 벡터)이 비슷한 영화의 점수를 조금 올린다. 빼지는 않는다. 없거나 빈 배열이면 그대로
  liked?: SeenMovie[];
  // 5편 목록에 나왔지만 추천 1편으로 뽑히지 않은 영화(rejects, 최근 것부터 최대 MAX_PASSED편, 12/22).
  // 서버는 이 영화들을 빼지 않고 뒤로 미룬다: 점수를 깎아 다른 영화가 먼저 후보에 오르게 하고, 후보가 모자라면 그대로 다시 쓴다.
  // 순서가 뜻을 가진다: 앞(최근에 본 것)일수록 많이 깎고 뒤로 갈수록 약해진다. seen에 있는 영화는 화면이 빼고 보낸다(어차피 빠지므로).
  // 화면이 seen과 같은 방식으로 localStorage(feelm:passed)에 기억해 두었다가 보냄. 없거나 빈 배열이면 그대로
  passed?: SeenMovie[];
};

export type SeenMovie = { id: number; title: string }; // id: TMDB 영화 ID(movie.id), title: 한국어 제목(movie.title)
// 12/22: 20편에서 300편으로. 20편이면 며칠 만에 밀려나 같은 영화가 다시 추천됐다. 하루 한도(10번)를 매일 다 써도 한 달 치다
export const MAX_SEEN = 300;
// 요청에 실어 보내는 seen의 최대 편수: 기억해 둔 MAX_SEEN편 + 그 목록에서 이미 밀려난 기록(종이) 속 영화 몫 200편
export const MAX_SEEN_SENT = 500;
export const MAX_PASSED = 200; // 회차마다 4편씩 쌓이므로 50회차 분량
export const MAX_DISLIKED = 50;
export const MAX_LIKED = 10;
export const MAX_SHOWN = 100;

// ── ② 추천 응답 ───────────────────────────────────────────
export type RecommendSuccess = {
  ok: true;
  recommendation_id: string;
  emotion: EmotionId;          // 요청의 emotion 그대로 (GA용)
  direction: DirectionId;      // 요청의 direction 그대로 (GA용)
  message: string;             // 말 걸기 (AI 문장, 고른 방향을 반영)
  movie: Movie & {
    reason: string;            // 추천 이유 (AI 문장)
    providers: Provider[];
    // 한국 등급이 청소년관람불가면 true → 화면이 제목 옆에 "19" 배지. 등급 정보가 없으면 false.
    // TMDB의 adult(성인물)와는 다른 값이다. 성인물은 서버가 후보에서 아예 뺀다.
    adult_only: boolean;
  };
  // 고르는 과정 연출에서 "빠지는 후보"로 지나가는 영화 0~4편 (민주 답변 11/26).
  // 추천작은 서버가 미리 뺀다. 0편이면 화면이 연출을 건너뛴다.
  // 화면 테스트의 가짜 응답이 바로 깨지지 않게 선택 칸(?)으로 둔다. 서버는 항상 배열로 보낸다.
  rejects?: Reject[];
  meta: {                      // 서버만 아는 값. 화면이 GA로 그대로 보냄
    latency_ms: number;
    cold_start: boolean;
    on_my_ott: boolean;
    // 싫어요 목록(disliked) 때문에 뺀 AI 후보 수 → GA recommend_success의 excluded_count (설계 문서 Tracking 표).
    // 화면 테스트의 가짜 응답이 깨지지 않게 선택 칸(?)으로 둔다. 서버는 항상 숫자로 보낸다(없으면 0).
    excluded_count?: number;
    // 이 추천까지 센 뒤 오늘 남은 추천 횟수(12/3). 화면이 3 이하일 때만 "오늘 추천은 ○번 남았어요"를 보여 준다.
    // 위기 확인·가짜 응답 등에서 없을 수 있어 선택 칸(?). 없으면 화면은 아무것도 보여 주지 않는다
    remaining?: number;
  };
};

export type Reject = {
  id: number;                  // TMDB 영화 ID (추천작과 겹치는지 확인용)
  title: string;               // 한국어 제목
  poster_path: string;         // TMDB 이미지 경로 (화면이 주소 앞부분을 붙임, 배경색도 화면이 포스터에서 뽑음)
  reason: string;              // 이번에 뺀 이유 (AI 문장)
  // 결과 화면에서 "이 영화로 볼게요"로 바꿀 때 쓰는 화면 정보 (태오 시안 11/30, 12/2 옮김).
  // reason은 이 영화를 추천한다면 쓸 이유(AI의 pick_reason). 없으면 화면이 바꾸기 버튼을 그리지 않는다(가짜 응답 등)
  movie?: RecommendSuccess['movie'];
};

// 추천에만 있는 결과 'no_more' (200): 이 감정·방향·OTT로 보여 줄 영화를 다 보여 줌.
// seen·shown을 빼기 전에는 후보가 충분했는데 빼고 나니 모자랄 때만 보낸다. 처음부터 후보가 적은 조합은 평소처럼 추천한다.
// shown이 없거나 비어 있으면(그 문장의 첫 추천) seen 때문에 모자라도 no_more를 보내지 않고 평소처럼 추천한다(민주 11/29).
// 12/22: seen만 걸려서 5편(추천 1 + 후보 4)을 못 채우면 서버가 가장 오래된 seen부터 다시 허용한다. shown과 disliked는 다시 허용하지 않는다.
// ApiError(모든 API 공통)에 넣지 않은 이유: 감정 읽기에는 없는 결과이고, 오류 문구 표(content/copy.ts)가 ApiError마다
// 문구를 요구해서 넣으면 이 파일만 바꾸는 PR로는 build가 깨진다. 화면은 오류 화면 대신 "다 보여 드렸어요" 안내를 띄운다
export type RecommendError = ApiError | 'no_more';
export type RecommendResponse = RecommendSuccess | ErrorResponse | { ok: false; error: 'no_more' };

// ── 서버 깨우기: GET /api/warm ────────────────────────────
// ── 영화의 결 (12/23 태오) ──────────────────────────────────
// 방향 칩을 고른 뒤 한 번 더 묻는다: "어떤 결의 영화가 곁에 있으면 좋을까요?"
// 왜: 같은 "쉬고 싶어요"에도 잔잔한 영화를 바라는 사람과 웃음이 나는 영화를 바라는 사람이 섞여 있다(12/23 QA: 지쳤다고 했는데 코미디가 나옴).
//     방향 점수만으로는 둘을 가를 수 없고, 물어봐야만 알 수 있다.
// 값은 영화 데이터(data/local/movies.rag.json)의 moods 칸에 이미 붙어 있는 분위기 말과 하나씩 맞는다(서버 localEngine.ts의 MOOD_TAG).
export const MOODS = ['calm', 'cheerful', 'warm', 'flutter', 'heavy', 'dreamy', 'punchy', 'tense', 'eerie'] as const;
export type MoodId = (typeof MOODS)[number];

// 방향마다 보여 줄 수 있는 결. 앞의 세 개가 기본값이고, 서버가 사연을 읽어 순서를 보내면 이 안에서 어울리는 세 개를 고른다(12/26).
// 12/23에 국내 OTT에 있는 21,443편으로 세어 기본값을 정했고, 12/26에 같은 방법으로 넓혔다: 그 방향 점수 0.6 이상인 영화가 OTT 한 곳에도 남아 있고 느낌이 서로 갈리는 것.
// 웃기는 '유쾌함'이 98%라 가르는 뜻이 없어 뺐다. 영화 데이터를 새로 만들면 다시 세어 본다
export const DIRECTION_MOODS: Record<DirectionId, MoodId[]> = {
  cry:     ['heavy', 'flutter', 'calm', 'warm'],
  comfort: ['warm', 'cheerful', 'flutter', 'calm'],
  shift:   ['cheerful', 'punchy', 'dreamy', 'warm', 'flutter'],
  stay:    ['calm', 'flutter', 'heavy', 'cheerful', 'warm'],
  rest:    ['calm', 'cheerful', 'warm', 'flutter'],
  energy:  ['punchy', 'cheerful', 'calm', 'warm'],
  laugh:   ['flutter', 'warm', 'punchy', 'heavy', 'dreamy'],
  thrill:  ['tense', 'eerie', 'punchy', 'dreamy', 'heavy'],
  vent:    ['punchy', 'tense', 'cheerful', 'dreamy'],
  think:   ['heavy', 'calm', 'tense', 'flutter', 'punchy'],
};
export const MOODS_SHOWN = 3;
/** 화면에 보여 줄 결 세 개. fit = 서버가 읽은 어울리는 순서. 모자라면 기본값으로 채운다 */
export const moodsOf = (direction: DirectionId, fit: MoodId[] = []): MoodId[] => {
  const can = DIRECTION_MOODS[direction];
  return [...new Set([...fit.filter((m) => can.includes(m)), ...can])].slice(0, MOODS_SHOWN);
};

// 첫 화면이 열릴 때 1번 부름. 응답은 기다리지 않아도 됨.
export type WarmResponse = { ok: true };

// ── GA 이벤트 이름 (E2, 설계 문서 Tracking 표 기준. 서영 초안 확정 시 맞춤) ──
export const GA_EVENTS = [
  'ott_select',
  'input_start',
  'chip_click',
  'recommend_request',
  'direction_shown',
  'direction_select',
  'mood_select',       // 방향을 고른 뒤 영화의 결을 고름(12/23). emotion·direction·mood(결 ID, 알아서 골라 주세요면 none)·is_skip
  'emotion_retry',     // 읽은 감정이 틀렸다고 눌러 다른 감정 고르기를 열었다(12/26 전에는 처음 화면으로 돌아갔다)
  'recommend_success',
  'recommend_error',
  'result_view',
  'candidates_expand',
  'ott_click',
  'feedback_like',     // emotion·direction·recommendation_id·movie_id (12/12부터 direction·recommendation_id)
  'feedback_dislike',  // 위와 같다
  'retry_click',       // rec_index·emotion·direction·recommendation_id·movie_id (12/12부터 뒤 세 값)
  'share_click',       // "이 영화 공유하기" 버튼 클릭 (12/23). movie_id. 누구에게 보냈는지는 알 수 없고 보내지 않는다
  'opinion_click',     // "의견 남기기" 버튼 클릭. 같이 보내는 값 없음 (측정 계획서 v0.2 4-6)
  'watched_click',
  // 만족도 카드 이벤트 셋은 12/12부터 그 영화를 추천받았을 때의 recommendation_id·emotion·direction도 보낸다(그 전에 보러 가기를 누른 영화는 값이 없다)
  'review_prompt_shown',
  'review_submit',     // after_mood(bad|okay|good|not_yet)·movie_id
  'review_comment_submit', // 한줄평 남기기. movie_id·after_mood·result(shown|held|rejected). 글 내용은 보내지 않는다
  'comment_report',        // 한줄평 신고. movie_id, reason
  // 기록 탭 (12/21): 얼마나 들어오고 얼마나 머무는지 본다. 쓴 글과 기분 한 줄은 어떤 이벤트에도 넣지 않는다
  'journal_open',      // 기록 탭 진입. first_visit(타자기를 고른 적이 없는 사람)·page_count(남긴 장 수)
  'journal_leave',     // 기록 탭을 나감(탭 이동, 닫기, 화면 숨김). dwell_sec(머문 초)·picked·wrote
  'typewriter_pick',   // 타자기 고르기. typewriter(타자기 ID)·first_pick
  'journal_export',    // 기록을 파일로 내보냄. 같이 보내는 값 없음
  'journal_import',    // 기록 파일을 가져옴. added(새로 생긴 장 수)
  'journal_seen',      // 기록 종이에서 "봤어요"를 눌러 서랍에 넣음. movie_id
  'journal_poster_remove', // 서랍 포스터를 꾹 눌러 위로 밀어 뺌. 같이 보내는 값 없음
  'journal_image',     // 기록 이미지를 내보냄(12/26). 같이 보내는 값: how(share 공유 창, save 저장), from(offer 글을 찍은 뒤의 카드, paper 종이, archive 보관함), sheets(이미지 장 수). 글 내용은 보내지 않는다
  'journal_delete',    // 기록을 지움(12/24). 같이 보내는 값: source(archive, paper, poster), sheets(지운 장 수)
  'journal_poster_write', // 뒤집은 서랍 포스터의 "기록하러 가기"를 누름. 같이 보내는 값 없음
  'journal_find_movie', // 본 영화가 없는 장에서 "영화 추천받기"를 눌러 홈으로 감. 같이 보내는 값 없음
  'journal_write',     // 종이에 글을 찍음. has_movie(그날 추천받은 영화가 있는 장인지)·typewriter(쓴 타자기). 글 내용과 길이는 보내지 않는다
  // 온보딩 (12/21): 세 장면 중 어디까지 보고 어디서 건너뛰는지 본다
  // 12/23부터 저절로 흘러가는 모션으로 바뀌었다: step 1~4는 저절로 넘어가고(보기만 함), 5가 나이대와 성별이다(12/22까지는 4)
  'onboarding_view',   // 장면이 보임. step(1~5)
  'onboarding_chip',   // (12/23부터 보내지 않음. 칩을 직접 누르는 장면이 없어졌다) 장면에서 예시 칩을 누름. step·chip_index(몇 번째 칩인지, 0부터). 칩 문구는 우리가 쓴 것이라 index만 보낸다
  'onboarding_skip',   // 건너뛰기. step(건너뛴 장면)
  'onboarding_done',   // 마지막 장면의 버튼으로 끝냄
  'onboarding_profile', // 마지막 장면에서 나이대와 성별을 고르고 끝냄. age_group(10s~50plus)·gender(female·male·none). 같은 값을 사용자 속성으로도 붙인다
  // 3D 책장 (12/21): 기기별로 얼마나 걸리고 얼마나 실패하는지 본다(지원 기기 기준을 정하는 근거)
  'shelf_load',        // ok(true|false)·ms(기록 탭을 눌러 3D가 보이기까지)·gpu(그래픽 칩 이름, 100자까지)·dpr
  // 타자기와 잠금 (12/21): 어떤 타자기를 살펴보고, 잠긴 타자기 중 무엇을 열고 싶어 하는지 본다(수익 판단의 근거)
  'typewriter_view',   // 타자기를 꺼내 살펴봄. typewriter·locked
  'typewriter_unlock_tap', // 잠긴 타자기의 버튼을 누름. typewriter
  // crisis_shown은 일부러 뺌: 위기 안내는 GA로 보내지 않고 서버가 날짜별 횟수만 센다 (설계 문서 1.10.2)
] as const;
export type GaEvent = (typeof GA_EVENTS)[number];
