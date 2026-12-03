import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Movie, OttId, Provider } from "@/types/api";

// TMDB 호출을 모은 파일. AI가 낸 후보가 실제로 있는 영화인지 확인하고, 화면에 줄 정보를 모은다.
// 이미지는 경로(`/abc.jpg`)만 돌려주고, 화면이 크기에 맞춰 주소 앞부분을 붙인다 (types/api.ts C7).

const BASE = "https://api.themoviedb.org/3";
const TIMEOUT_MS = 2000; // 설계 문서 "시간 예산": TMDB 호출은 각 2초
const MIN_VOTES = 50; // 평가한 사람이 이보다 적으면 평점을 숨긴다(화면이 null이면 칸을 숨김)

// Vercel movie_film 프로젝트에는 예전 앱이 넣은 TMDB_ACCESS_TOKEN(v4 토큰)만 있어 그 이름도 받는다(12/2)
const tmdbKey = () => process.env.TMDB_API_KEY || process.env.TMDB_ACCESS_TOKEN || "";
export const tmdbReady = () => Boolean(tmdbKey());

/**
 * TMDB에 물어보지 못했을 때(키 오류·서버 오류·연결 끊김·시간 초과). "그런 영화가 없다"(404)와 구분한다.
 * 구분하지 않으면 TMDB 장애 때 모든 후보가 "없는 영화"로 버려져 화면이 "볼 수 있는 곳이 없어요"라고 잘못 안내했다(11/29 QA).
 */
export class TmdbError extends Error {}

// 키가 v4 읽기 토큰(eyJ…)이면 헤더로, v3 API 키면 주소에 붙여 보낸다.
// 404(그런 영화 없음)만 null이고, 나머지 실패는 TmdbError로 알린다(고르는 쪽이 그 후보만 버리고 장애였는지 기억한다)
async function get<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const key = tmdbKey();
  const bearer = key.startsWith("eyJ");
  const qs = new URLSearchParams({ ...params, ...(bearer ? {} : { api_key: key }) });
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}?${qs}`, {
      headers: bearer ? { authorization: `Bearer ${key}` } : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new TmdbError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new TmdbError(`http ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new TmdbError("body"); // 본문을 읽다 끊기거나 JSON이 아닌 경우
  }
}

// 제목 비교용: 공백·문장부호·대소문자를 무시한다 (설계 문서 3번 비교 규칙)
const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
const yearOf = (date?: string) => (date ? Number(date.slice(0, 4)) : NaN);

type SearchHit = { id: number; title: string; original_title: string; release_date?: string; adult?: boolean };

/**
 * AI가 낸 원제·연도로 TMDB 영화를 찾는다. 같은 제목의 다른 영화를 막으려고
 * 연도 ±1 안에서 원제가 같거나, 원제가 다르면 한국어 제목이 같은 것만 인정한다. 못 찾으면 null.
 */
export async function findMovie(title: string, originalTitle: string, year: number): Promise<number | null> {
  for (const query of [originalTitle, title]) {
    const data = await get<{ results: SearchHit[] }>("/search/movie", { query, language: "ko-KR", include_adult: "false" });
    const hit = data?.results.find(
      (r) =>
        !r.adult &&
        Math.abs(yearOf(r.release_date) - year) <= 1 &&
        (norm(r.original_title) === norm(originalTitle) || norm(r.title) === norm(title)),
    );
    if (hit) return hit.id;
  }
  return null;
}

// TMDB가 주는 OTT 이름을 우리 OTT ID 6개로 바꾼다. 6개가 아닌 곳은 응답에서 뺀다 (개발 가이드).
function ottIdOf(name: string): OttId | null {
  const n = norm(name);
  if (n.includes("netflix")) return "netflix";
  if (n.includes("tving")) return "tving";
  if (n.includes("coupang")) return "coupang";
  if (n.includes("disney")) return "disney";
  if (n.includes("wavve")) return "wavve";
  if (n.includes("watcha")) return "watcha";
  return null;
}

// OTT 검색 주소 형식. 11/24 링크 실험(prototypes/ott-link-test, 동훈 휴대폰 확인)에서 가져왔다.
// 넷플릭스·티빙·웨이브·왓챠는 검색이 열리는 것 확인.
// 디즈니+는 검색 주소가 자체 "페이지 없음" 화면으로 가서(11/26 동훈 확인) 빼고, TMDB의 볼 수 있는 곳 페이지로 보낸다.
// 상세 화면으로 바로 보내려면 위키데이터의 OTT별 작품 ID가 필요해서 공개 뒤로 미룬다.
// 쿠팡플레이는 TMDB에 한국 정보가 없어 쿠팡플레이 작품 페이지 표(coupangOf)로 상세 링크를 만든다. 아래 coupang 검색 주소는 표에 없을 때만 쓰인다.
const SEARCH: Partial<Record<OttId, (q: string) => string>> = {
  netflix: (q) => `https://www.netflix.com/search?q=${q}`,
  tving: (q) => `https://www.tving.com/search?keyword=${q}`,
  wavve: (q) => `https://www.wavve.com/search?searchWord=${q}`,
  watcha: (q) => `https://watcha.com/search?query=${q}`,
  coupang: () => "https://coupangplay.app.link/l57BMr1B8zb", // 앱 첫 화면만 열림 (검색 불가)
};

// 앱의 영화 상세 화면으로 바로 보내는 주소 (PRD "보러 가기" 1순위: 앱이 열려 바로 볼 수 있는 화면).
// OTT별 작품 ID는 위키데이터에서 TMDB 영화 ID로 찾는다. 11/24 링크 실험(prototypes/ott-link-test)과 같은 속성·주소 형식.
// 티빙·디즈니+ 상세는 동훈 휴대폰에서 앱 상세 화면 열림 확인, 넷플릭스 상세는 구독이 없어 미확인.
const DETAIL: Partial<Record<OttId, { prop: string; url: (id: string) => string }>> = {
  netflix: { prop: "P1874", url: (id) => `https://www.netflix.com/title/${id}` },
  disney: { prop: "P13902", url: (id) => `https://www.disneyplus.com/browse/${id}` },
  tving: { prop: "P11960", url: (id) => `https://www.tving.com/contents/${id}` },
};

const WD = "https://www.wikidata.org/w/api.php";
// 위키미디어 규칙: "이름/버전 (연락처)". 연락처가 없으면 "신원 불명"으로 IP당 분당 10회만 허용돼,
// IP를 여러 사이트가 같이 쓰는 Vercel에서는 거의 항상 429로 막혀 상세 링크 대신 검색 링크로 떨어졌다(11/27 실측).
// 연락처(공개 주소)를 넣으면 분당 200회. 개인 이메일 대신 서비스 주소를 연락처로 쓴다.
const WD_HEADERS = { "user-agent": "feelm/1.0 (https://moviefilm-kappa.vercel.app) node-fetch" };
const DETAIL_TIMEOUT_MS = 3000;

/**
 * 고른 영화 1편의 OTT별 상세 주소. 위키데이터에 없거나 3초 안에 답이 없으면 빈 값(검색·TMDB 링크로 남는다).
 * 처음엔 실험 페이지처럼 SPARQL로 조회했는데, 처음 묻는 영화는 20~89초가 걸려 쓸 수 없었다(11/26 실측).
 * 검색 API(TMDB ID로 위키데이터 항목 찾기) → 항목 정보 2단계로 바꿔 0.9~2.5초가 됐다.
 */
export async function detailUrls(tmdbId: number): Promise<Partial<Record<OttId, string>>> {
  const signal = AbortSignal.timeout(DETAIL_TIMEOUT_MS);
  try {
    const search = await (
      await fetch(`${WD}?action=query&list=search&srsearch=haswbstatement:P4947=${tmdbId}&srlimit=1&format=json`, { headers: WD_HEADERS, signal })
    ).json();
    const qid: string | undefined = search?.query?.search?.[0]?.title;
    if (!qid || !/^Q\d+$/.test(qid)) return {};
    const entity = await (
      await fetch(`${WD}?action=wbgetentities&ids=${qid}&props=claims&format=json`, { headers: WD_HEADERS, signal })
    ).json();
    const claims = entity?.entities?.[qid]?.claims ?? {};
    const out: Partial<Record<OttId, string>> = {};
    for (const [ott, d] of Object.entries(DETAIL) as [OttId, { prop: string; url: (id: string) => string }][]) {
      const id: unknown = claims[d.prop]?.[0]?.mainsnak?.datavalue?.value;
      if (typeof id === "string" && id) out[ott] = d.url(encodeURIComponent(id));
    }
    return out;
  } catch {
    return {};
  }
}

type ProviderItem = { provider_name: string; logo_path: string };
type Details = {
  id: number;
  title: string;
  original_title: string;
  release_date?: string;
  overview: string;
  poster_path: string | null;
  runtime: number | null;
  vote_average: number;
  vote_count: number;
  adult: boolean;
  genres: { name: string }[];
  images?: { backdrops: { file_path: string }[] };
  keywords?: { keywords: { name: string }[] };
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
  "watch/providers"?: { results: Record<string, { link?: string; flatrate?: ProviderItem[]; free?: ProviderItem[]; ads?: ProviderItem[] }> };
};

export type MovieInfo = Movie & {
  adult_only: boolean;
  providers: Provider[]; // is_my_ott는 고르는 쪽에서 채운다
  keywords: string[]; // 피할 소재 거르기용 (영어 소문자)
};

// 볼 수 있는 OTT만 가볍게 묻는다(고르기 AI 전에 내 OTT로 후보를 좁히는 데 씀, localEngine.ts).
// 같은 서버가 살아 있는 동안 6시간 기억한다. OTT 목록은 하루 안에 거의 바뀌지 않는다
const OTT_TTL_MS = 6 * 60 * 60 * 1000;
const ottCache = new Map<number, { at: number; otts: OttId[] }>();
// 쿠팡플레이는 TMDB에 한국 정보가 없어서, 쿠팡플레이 공개 작품 페이지를 모아 TMDB 영화와 맞춘 표를 쓴다.
// scripts/collect-coupang.mjs → scripts/match-coupang.mjs → data/local/coupang-matched.json { movies: { tmdbId: { cp: 작품 uuid, expires } } }
// 표에는 구독(SVOD)으로 볼 수 있는 영화만 있다. 대여·구매 전용은 "볼 수 있다"고 하면 틀리므로 넣지 않는다.
// 노출 종료일(expires)이 지난 작품은 내려간 것으로 보고 쓰지 않는다.
// 작품 페이지 주소가 곧 상세 화면이라 검색이 아니라 상세 링크로 보낸다.
let coupangMap: Record<string, { cp: string; expires?: string | null }> | null | undefined;
export function coupangOf(id: number): string | null {
  if (coupangMap === undefined) {
    try {
      coupangMap = (JSON.parse(readFileSync(path.join(process.cwd(), "data/local/coupang-matched.json"), "utf8")) as { movies: Record<string, { cp: string; expires?: string | null }> }).movies;
    } catch {
      coupangMap = null;
    }
  }
  const hit = coupangMap?.[String(id)];
  if (!hit?.cp || (hit.expires && Date.parse(hit.expires) < Date.now())) return null;
  return `https://www.coupangplay.com/content/${hit.cp}`;
}

export async function ottsOf(id: number): Promise<OttId[]> {
  const hit = ottCache.get(id);
  if (hit && Date.now() - hit.at < OTT_TTL_MS) return hit.otts;
  const d = await get<{ results: Record<string, { flatrate?: ProviderItem[]; free?: ProviderItem[]; ads?: ProviderItem[] }> }>(`/movie/${id}/watch/providers`, {});
  const kr = d?.results.KR;
  const otts = [...new Set([...(kr?.flatrate ?? []), ...(kr?.free ?? []), ...(kr?.ads ?? [])].map((p) => ottIdOf(p.provider_name)).filter((o): o is OttId => !!o))];
  if (coupangOf(id) && !otts.includes("coupang")) otts.push("coupang");
  ottCache.set(id, { at: Date.now(), otts });
  return otts;
}

/** 영화 한 편의 화면용 정보. 포스터·줄거리가 없거나 성인물이면 null(후보에서 뺀다) */
export async function movieInfo(id: number): Promise<MovieInfo | null> {
  const d = await get<Details>(`/movie/${id}`, {
    language: "ko-KR",
    append_to_response: "release_dates,watch/providers,keywords,images",
    include_image_language: "null", // 글자 없는 스틸컷
  });
  // 개봉일이 없으면 연도를 알 수 없어 약속(year: number)을 못 지키므로 버린다
  if (!d || d.adult || !d.poster_path || !Number.isFinite(yearOf(d.release_date))) return null;

  // 한국어 줄거리가 없으면 영어 줄거리를 그대로 쓴다 (AI 요약은 공개 뒤)
  let overview = d.overview;
  if (!overview) overview = (await get<{ overview: string }>(`/movie/${id}`, { language: "en-US" }))?.overview ?? "";
  if (!overview) return null;

  // 한국 등급: TMDB 실측(11/26) 값은 "ALL"·"12"·"15"·"19". 청소년관람불가는 "19"(제한상영가 등 다른 표기도 함께 잡는다).
  // 개봉 기록이 여러 개면(재개봉 등) 하나라도 19면 배지를 붙인다. 예: 그랜드 부다페스트 호텔 ["19","15"]
  const kr = d.release_dates?.results.find((r) => r.iso_3166_1 === "KR");
  const certs = kr?.release_dates.map((r) => r.certification).filter(Boolean) ?? [];
  const adultOnly = certs.some((c) => c === "19" || c === "18" || /restricted|청소년|제한/i.test(c));

  // 구독·무료만 내 OTT로 인정 (설계 문서 1.4). 같은 OTT가 두 번 나오면 하나만.
  const kr2 = d["watch/providers"]?.results.KR;
  const providers: Provider[] = [];
  for (const p of [...(kr2?.flatrate ?? []), ...(kr2?.free ?? []), ...(kr2?.ads ?? [])]) {
    const ott = ottIdOf(p.provider_name);
    if (!ott || providers.some((x) => x.id === ott)) continue;
    providers.push({
      id: ott,
      name: p.provider_name,
      logo_path: p.logo_path,
      ...(SEARCH[ott]
        ? { url: SEARCH[ott](encodeURIComponent(d.title)), link_type: "search" as const }
        : { url: kr2?.link ?? `https://www.themoviedb.org/movie/${id}/watch?locale=KR`, link_type: "tmdb" as const }),
      is_my_ott: false,
    });
  }
  const cpUrl = coupangOf(id);
  if (cpUrl && !providers.some((x) => x.id === "coupang")) {
    providers.push({ id: "coupang", name: "Coupang Play", logo_path: "", url: cpUrl, link_type: "detail", is_my_ott: false });
  }

  return {
    id: d.id,
    title: d.title,
    original_title: d.original_title,
    year: yearOf(d.release_date),
    poster_path: d.poster_path,
    overview,
    runtime: d.runtime || null,
    rating: d.vote_count >= MIN_VOTES ? Math.round(d.vote_average * 10) / 10 : null,
    vote_count: d.vote_count,
    genres: d.genres.map((g) => g.name),
    still_paths: (d.images?.backdrops ?? []).slice(0, 3).map((b) => b.file_path),
    adult_only: adultOnly,
    providers,
    keywords: (d.keywords?.keywords ?? []).map((k) => k.name.toLowerCase()),
  };
}
