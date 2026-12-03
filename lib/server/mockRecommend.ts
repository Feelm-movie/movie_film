import "server-only";
import type { ApiError, MovieComment, OttId, RecommendRequest, RecommendSuccess, RecommendSuccessV0, Reject } from "@/types/api";

// 가짜 응답 단계 전용 파일. 실제 AI·TMDB 연결이 끝나면 이 파일을 지워요.
// 화면이 실제 API 주소로 먼저 연결해 볼 수 있게, 약속(types/api.ts) 모양 그대로 고정된 값을 돌려줘요.
// 이미지 경로는 TMDB에 실제로 있는 경로라 화면에서 이미지가 보여요.

const MOCK_MOVIE: RecommendSuccessV0["movie"] = {
  id: 496243,
  title: "기생충",
  original_title: "기생충",
  year: 2019,
  poster_path: "/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg",
  overview:
    "[가짜 응답] 전원 백수로 살 길 막막하지만 사이는 좋은 기택 가족. 장남 기우가 박 사장네 과외 선생이 되면서 두 가족의 만남이 걷잡을 수 없는 사건으로 번져 간다.",
  runtime: 132,
  rating: 8.5,
  vote_count: 18000,
  genres: ["코미디", "스릴러", "드라마"],
  still_paths: ["/TU9NIjwzjoKPwQHoHshkFcQUCG.jpg", "/ApiBzeaa95TNYliSbQ8pJv4Fje7.jpg"],
  reason: "[가짜 응답] 지친 하루에 몰입해서 다른 생각을 잊게 해 줄 영화예요.",
  providers: [
    {
      id: "netflix",
      name: "Netflix",
      logo_path: "/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg",
      url: "https://www.netflix.com/search?q=%EA%B8%B0%EC%83%9D%EC%B6%A9",
      link_type: "search",
      is_my_ott: false, // 요청의 my_ott에 따라 아래에서 바꿔요
    },
  ],
};

export function mockRecommendV0(
  myOtt: OttId[],
  coldStart: boolean,
  startedAt: number,
): RecommendSuccessV0 {
  const providers = MOCK_MOVIE.providers.map((p) => ({ ...p, is_my_ott: myOtt.includes(p.id) }));
  return {
    ok: true,
    recommendation_id: crypto.randomUUID(),
    emotion: "tired",
    message: "[가짜 응답] 오늘 많이 지쳤구나. 생각을 잠깐 내려놓을 영화를 골라 봤어요.",
    movie: { ...MOCK_MOVIE, providers },
    meta: {
      latency_ms: Date.now() - startedAt,
      cold_start: coldStart,
      on_my_ott: providers.some((p) => p.is_my_ott),
    },
  };
}

// 고르는 과정 연출과 결과 화면 "고민했던 후보"를 키 없이도 볼 수 있게 넣은 예시 후보 3편(민주 요청 4).
// 포스터 경로는 TMDB 이미지 서버에서 실제로 열리는 것을 확인했다(11/27).
const MOCK_REJECTS: Reject[] = [
  { id: 567646, title: "극한직업", poster_path: "/lzzb384pgYyr0GQvu3K2ZW62CEE.jpg", reason: "[가짜 응답] 웃기긴 한데 지금은 웃을 힘이 없어 보여요" },
  { id: 448491, title: "리틀 포레스트", poster_path: "/adoiOpcuBUKeEqfzLqY47VBZN86.jpg", reason: "[가짜 응답] 잔잔해서 오늘은 조금 늘어질 것 같아요" },
  { id: 150540, title: "인사이드 아웃", poster_path: "/rMXHvHzpuYZXrJUhRVJ3TvDSwe5.jpg", reason: "[가짜 응답] 마음을 너무 들여다보게 될 것 같아요" },
];

// 한줄평 예시 3개 (실제 글 아님). 실제 값과 같은 규칙: 2~40자, 표정을 섞어 고른 뒤 최신순. 개수는 좋아졌어요 8 · 그저 그랬어요 3 · 별로였어요 1
const MOCK_COMMENTS: MovieComment[] = [
  { id: 9001, body: "[가짜] 웃다가 어느 순간 숨죽이게 돼요", mood: "good" },
  { id: 9002, body: "[가짜] 중반이 조금 늘어져요", mood: "okay" },
  { id: 9003, body: "[가짜] 기대보다는 무거웠어요", mood: "bad" },
];

// 첫 배포 모양의 가짜 추천. 요청의 감정·방향을 그대로 돌려주고, 영화는 위와 같은 한 편이에요.
// 화면이 "19" 배지를 확인할 수 있게, 문장이 "테스트:adult"면 adult_only를 true로 줘요.
// 한줄평은 기본으로 3개를 주고, 문장이 "테스트:no_notes"면 빈 배열(아직 없음 안내), "테스트:no_db"면 칸을 빼요(칸 숨김).
// 싫어요 목록(disliked)에 있는 예시 후보는 빼고 뺀 수를 excluded_count로 줘요(실제 로직과 같은 규칙, 키 없이 화면 확인용).
export function mockRecommend(req: RecommendRequest, coldStart: boolean, startedAt: number): RecommendSuccess {
  const providers = MOCK_MOVIE.providers.map((p) => ({ ...p, is_my_ott: req.my_ott.includes(p.id) }));
  const dislikedIds = new Set((req.disliked ?? []).map((s) => s.id));
  const rejects = MOCK_REJECTS.filter((r) => !dislikedIds.has(r.id));
  return {
    ok: true,
    recommendation_id: crypto.randomUUID(),
    emotion: req.emotion,
    direction: req.direction,
    message: `[가짜 응답] ${req.emotion} 마음에 ${req.direction} 쪽으로 골라 봤어요.`,
    movie: {
      ...MOCK_MOVIE,
      providers,
      adult_only: req.text.trim() === "테스트:adult",
      ...(req.text.trim() === "테스트:no_db"
        ? {}
        : req.text.trim() === "테스트:no_notes"
          ? { comments: [], comment_counts: { bad: 0, okay: 0, good: 0 } }
          : { comments: MOCK_COMMENTS, comment_counts: { bad: 1, okay: 3, good: 8 } }),
    },
    rejects,
    meta: {
      latency_ms: Date.now() - startedAt,
      cold_start: coldStart,
      on_my_ott: providers.some((p) => p.is_my_ott),
      excluded_count: MOCK_REJECTS.length - rejects.length,
    },
  };
}

// 화면이 오류 화면을 확인할 수 있게, 입력이 "테스트:<오류코드>"면 그 오류를 돌려줘요.
const MOCK_ERRORS: ApiError[] = ["rate_limited", "daily_cap", "budget_exhausted", "timeout", "ai_invalid", "no_provider"];

export function mockErrorFor(text: string): ApiError | null {
  const match = /^테스트:(\w+)$/.exec(text.trim());
  const code = match?.[1] as ApiError | undefined;
  return code && MOCK_ERRORS.includes(code) ? code : null;
}
