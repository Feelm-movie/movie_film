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
// 상세 주소(아래 DETAIL)를 모를 때만 쓴다. 티빙 검색은 로그인하지 않은 사람에게는 첫 화면이 열린다(12/25 확인).
// 쿠팡플레이는 TMDB에 한국 정보가 없어 쿠팡플레이 작품 페이지 표(coupangOf)로 상세 링크를 만든다. 아래 coupang 검색 주소는 표에 없을 때만 쓰인다.
const SEARCH: Partial<Record<OttId, (q: string) => string>> = {
  netflix: (q) => `https://www.netflix.com/search?q=${q}`,
  tving: (q) => `https://www.tving.com/search?keyword=${q}`,
  wavve: (q) => `https://www.wavve.com/search?searchWord=${q}`,
  watcha: (q) => `https://watcha.com/search?query=${q}`,
  coupang: () => "https://coupangplay.app.link/l57BMr1B8zb", // 앱 첫 화면만 열림 (검색 불가)
};

// 앱의 영화 상세 화면으로 바로 보내는 주소 (PRD "보러 가기" 1순위). OTT별 작품 번호는 미리 만들어 둔 표에서 읽는다.
// scripts/collect-ott-links.mjs → scripts/match-ott-links.py → data/local/ott-links.json { links: { tmdbId: { tving: 번호, … } } }
// 전에는 추천할 때마다 위키데이터에 물었다(12/25에 바꿈). 티빙은 추천 영화의 22%만 번호가 있었고, 같은 제목의 다른 영화로 잘못 이어진 것도 있었고
// (2022년 〈중독〉이 2002년 〈중독〉으로), 추천작 1편에만 물어서 "다른 영화로 바꾸기"를 하면 늘 검색 화면으로 갔다.
// 표에는 제목에 더해 감독, 배우, 상영 시간, 연도로 같은 영화임을 확인한 것만 있다. 없으면 검색 주소로 남는다(추천에서 빼지는 않는다).
const DETAIL: Partial<Record<OttId, (id: string) => string>> = {
  netflix: (id) => `https://www.netflix.com/title/${id}`,
  disney: (id) => `https://www.disneyplus.com/browse/${id}`,
  tving: (id) => `https://www.tving.com/contents/${id}`,
  watcha: (id) => `https://watcha.com/contents/${id}`,
};
type LinkFile = { links: Record<string, Partial<Record<OttId, string>>>; absent?: Record<string, OttId[]>; found?: Record<string, OttId[]>; paid?: Record<string, Partial<Record<OttId, string>>>; coupang?: Record<string, { cp: string; expires?: string | null }> };
let linkFile: LinkFile | undefined;
function getLinks(): LinkFile {
  if (linkFile === undefined) {
    try {
      linkFile = JSON.parse(readFileSync(path.join(process.cwd(), "data/local/ott-links.json"), "utf8")) as LinkFile;
    } catch {
      linkFile = { links: {} };
    }
  }
  return linkFile;
}

/** 그 OTT에서 이 영화의 상세 화면 주소. 표에 없으면 null */
export function detailUrl(id: number, ott: OttId): string | null {
  if (ott === "coupang") return coupangOf(id);
  const ref = getLinks().links[String(id)]?.[ott];
  return (ref && DETAIL[ott]?.(encodeURIComponent(ref))) || null;
}

/**
 * 실제로 볼 수 있는 OTT만 남긴다. TMDB가 있다고 한 곳(쿠팡플레이는 우리 표)을 넣는다.
 * 1) 실제 작품 목록에 없는 곳(absent, 지금은 티빙과 왓챠만 확인할 수 있다)을 뺀다
 * 2) 볼 곳이 안 남으면 실제 목록에서 찾아 둔 다른 OTT(found)를 잇는다
 * 3) 그래도 없으면 빈 목록이다. 따로 결제해서 볼 수 있는 곳(paidOtts)도 없으면 추천에서 빠진다. 없는 영화를 있다고 소개하지 않는다(12/26 태오 결정)
 * 후보 좁히기(localEngine)와 결과 화면(movieInfo)이 같은 기준을 써야 "내 OTT"가 어긋나지 않는다.
 */
export function realOtts(id: number, otts: OttId[]): OttId[] {
  const absent = getLinks().absent?.[String(id)];
  if (!absent) return otts;
  const left = otts.filter((o) => !absent.includes(o));
  return left.length ? left : [...(getLinks().found?.[String(id)] ?? [])];
}

/** 구독으로는 볼 곳이 없는 영화를 따로 사거나 빌려 볼 수 있는 곳. 값은 쿠팡플레이 작품 번호, 웨이브는 빈 글자(검색으로 연다) */
export function paidOtts(id: number): Partial<Record<OttId, string>> {
  return getLinks().paid?.[String(id)] ?? {};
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
  // ott-links.json의 coupang이 먼저다: 위 표가 놓친 구독 작품과, 위 표의 번호가 내려가 다른 번호로 다시 이은 작품(match-ott-links.py)
  const hit = getLinks().coupang?.[String(id)] ?? coupangMap?.[String(id)];
  if (getLinks().absent?.[String(id)]?.includes("coupang")) return null; // 열어 보니 내려간 작품(coupang-gone.json)
  if (!hit?.cp || (hit.expires && Date.parse(hit.expires) < Date.now())) return null;
  return `https://www.coupangplay.com/content/${hit.cp}`;
}

export async function ottsOf(id: number): Promise<OttId[]> {
  const hit = ottCache.get(id);
  if (hit && Date.now() - hit.at < OTT_TTL_MS) return hit.otts;
  const d = await get<{ results: Record<string, { flatrate?: ProviderItem[]; free?: ProviderItem[]; ads?: ProviderItem[] }> }>(`/movie/${id}/watch/providers`, {});
  const kr = d?.results.KR;
  const listed = [...new Set([...(kr?.flatrate ?? []), ...(kr?.free ?? []), ...(kr?.ads ?? [])].map((p) => ottIdOf(p.provider_name)).filter((o): o is OttId => !!o))];
  if (coupangOf(id) && !listed.includes("coupang")) listed.push("coupang");
  const otts = realOtts(id, listed);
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
  const all: Provider[] = [];
  for (const p of [...(kr2?.flatrate ?? []), ...(kr2?.free ?? []), ...(kr2?.ads ?? [])]) {
    const ott = ottIdOf(p.provider_name);
    if (!ott || all.some((x) => x.id === ott)) continue;
    all.push({
      id: ott,
      name: p.provider_name,
      logo_path: p.logo_path,
      ...(detailUrl(id, ott)
        ? { url: detailUrl(id, ott)!, link_type: "detail" as const }
        : SEARCH[ott]
        ? { url: SEARCH[ott](encodeURIComponent(d.title)), link_type: "search" as const }
        : { url: kr2?.link ?? `https://www.themoviedb.org/movie/${id}/watch?locale=KR`, link_type: "tmdb" as const }),
      is_my_ott: false,
    });
  }
  const cpUrl = coupangOf(id);
  if (cpUrl && !all.some((x) => x.id === "coupang")) {
    all.push({ id: "coupang", name: "Coupang Play", logo_path: "", url: cpUrl, link_type: "detail", is_my_ott: false });
  }
  const real = realOtts(id, all.map((p) => p.id));
  const providers = all.filter((p) => real.includes(p.id));
  // TMDB가 몰랐던 곳(found)은 상세 주소로 새로 넣는다
  for (const ott of real) {
    const url = providers.some((p) => p.id === ott) ? null : detailUrl(id, ott);
    if (url) providers.push({ id: ott, name: ott === "tving" ? "TVING" : "Watcha", logo_path: "", url, link_type: "detail", is_my_ott: false });
  }
  if (!providers.length) {
    const names: Partial<Record<OttId, string>> = { coupang: "Coupang Play", wavve: "wavve" };
    for (const [ott, ref] of Object.entries(paidOtts(id)) as [OttId, string][]) {
      const url = ref ? `https://www.coupangplay.com/content/${ref}` : SEARCH[ott]!(encodeURIComponent(d.title));
      providers.push({ id: ott, name: names[ott] ?? ott, logo_path: "", url, link_type: ref ? "detail" : "search", is_my_ott: false, paid: true });
    }
  }
  // 여러 OTT에 있으면 상세 화면이 바로 열리는 곳을 앞에 둔다. 화면은 이 순서를 지키면서 내 OTT만 더 앞으로 옮긴다(WatchRow)
  providers.sort((a, b) => Number(b.link_type === "detail") - Number(a.link_type === "detail"));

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
