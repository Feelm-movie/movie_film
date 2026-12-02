import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { DirectionId, RecommendRequest } from "@/types/api";
import { AiError, BudgetError, aiReady } from "./openai";
import { pickRanked, splitText, type Ranked } from "./ragAi";
import { AI_CANDIDATES, SAMPLE_POOL, TENDER } from "./ragConstants";
import type { RagCandidate, RagResult } from "./recommendRag";

// 예전 엔진(movie_film, 2026-11-12): 영화 6,682편을 파일 하나에 담아 두고 메모리에서 찾는다.
// 켜는 법: RECOMMEND_ENGINE=local. OpenAI 키 하나로 동작한다(Supabase·Gateway 필요 없음).
// 흐름: 문장 나누기(splitText) → 찾는 문장을 벡터로 → 6,682편과 비교 → 위쪽 30편 중 12편 → AI가 5편 순위와 이유(pickRanked).
// 그 뒤(TMDB로 OTT 확인·거르기·고민했던 후보)는 pickMovie.ts가 영화 표 RAG와 똑같이 처리한다.
// 데이터: data/local/movies.rag.json (movie_film의 scripts/embed-movies.mjs가 만든 파일. 줄거리·장르·키워드를 벡터로 만듦)

const MODEL = "text-embedding-3-large"; // 데이터를 만든 모델·차원과 같아야 한다. 다르면 질문과 영화가 다른 공간에 놓인다
const DIMS = 512;
const FAME_WEIGHT = 0.012; // 분위기가 비슷한 후보 사이에서는 많이 알려진 영화를 조금 앞세운다(예전 엔진 값)
const EMBED_TIMEOUT_MS = 4000;
const SPLIT_TIMEOUT_MS = 2500;
const PICK_TIMEOUT_MS = 10000;
const AFTER_PICK_RESERVE_MS = 3000; // 고르기 뒤 TMDB 확인·상세 주소 조회 몫
const OVERVIEW_MAX = 220; // AI에게 보여 줄 줄거리 길이. 12편이라 길면 고르기가 느려진다
// 마음이 약해진 사람에게 내밀지 않을 장르 (예전 엔진의 excludeGenres와 같은 생각)
const HARSH_FOR_TENDER = ["공포"];

type LocalMovie = {
  id: number;
  title: string;
  originalTitle: string;
  year: number | null;
  language: string;
  genres: string[];
  tagline: string;
  overview: string;
  votes?: number;
  // 미리 계산한 방향 점수(0~1, 규칙·기준 문장으로 만듦, LLM 없음). 22,251편 데이터부터 있다
  dir?: Partial<Record<DirectionId, number>>;
};

type LocalFile = { model: string; dims: number; count: number; movies: LocalMovie[]; vectors: string };

let store: { movies: LocalMovie[]; vectors: Float32Array } | null = null;

function getStore() {
  if (store) return store;
  const file = JSON.parse(readFileSync(path.join(process.cwd(), "data/local/movies.rag.json"), "utf8")) as LocalFile;
  if (file.model !== MODEL || file.dims !== DIMS) throw new Error(`영화 데이터(${file.model}, ${file.dims})가 서버 설정과 다릅니다`);
  const buf = Buffer.from(file.vectors, "base64");
  const vectors = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  if (vectors.length !== file.movies.length * DIMS) throw new Error("영화 데이터의 벡터 개수가 맞지 않습니다");
  store = { movies: file.movies, vectors };
  return store;
}

export const localReady = () => process.env.RECOMMEND_ENGINE === "local" && aiReady();

async function embed(text: string, timeoutMs: number): Promise<number[]> {
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: MODEL, input: text, dimensions: DIMS }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AiError(e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network");
  }
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 402 || /insufficient_quota|billing/i.test(body)) throw new BudgetError(body.slice(0, 200));
    throw new AiError(`embed http ${res.status}`);
  }
  const vec: unknown = (await res.json())?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || vec.length !== DIMS) throw new AiError("embed empty");
  return vec as number[];
}

// 설계 v2 점수식: 점수 = 0.5·방향 점수 + 0.35·문장 유사도 + 0.1·지명도 (무게 차이 항은 무게 기준을 정한 뒤 더한다)
// 문장 유사도만 쓰면 "외로운데 힘 나는 영화"에서 외로움을 다룬 영화가 위로 올라와 바람이 묻혔다(12/2 평가 30문장).
// 유사도 위쪽 RERANK_POOL편 안에서만 다시 매겨, 문장과 상관없는 영화가 방향 점수만으로 올라오지 않게 한다.
const RERANK_POOL = 400;
const W_DIR = 0.5;
const W_SIM = 0.35;
const W_FAME = 0.1;
export function rerankByDirection(scored: { m: LocalMovie; score: number }[], direction: DirectionId): void {
  const pool = scored.slice(0, RERANK_POOL);
  if (!pool.length || pool.every((s) => s.m.dir?.[direction] == null)) return; // 예전 데이터(방향 점수 없음)면 그대로
  const hi = pool[0].score;
  const lo = pool[pool.length - 1].score;
  const span = hi - lo || 1;
  const final = new Map(
    pool.map((s) => [
      s,
      W_DIR * (s.m.dir?.[direction] ?? 0) + W_SIM * ((s.score - lo) / span) + W_FAME * Math.min(1, Math.log10((s.m.votes ?? 0) + 1) / 4),
    ]),
  );
  // 뒤에서 12편을 점수 순으로 다시 늘어놓으므로 점수도 새 값으로 바꿔 둔다
  for (const s of pool) s.score = final.get(s)!;
  pool.sort((a, b) => b.score - a.score);
  scored.splice(0, pool.length, ...pool);
}

export async function localCandidates(req: RecommendRequest, directionAsk: string, startedAt: number, deadline: number): Promise<RagResult> {
  void startedAt;
  const { movies, vectors } = getStore();

  // ① 문장 나누기: 원문 대신 감정·상황 문장으로 찾는다(이름·숫자 같은 말이 빠진다)
  const split = await splitText(req.text, req.emotion, SPLIT_TIMEOUT_MS);
  const query = [directionAsk, split.failed ? req.text : split.feel, split.failed ? null : split.situation].filter(Boolean).join(". ");

  // ② 찾는 문장을 벡터로. 실패하면 이 요청만 임시 로직으로 넘긴다
  let q: number[];
  try {
    q = await embed(query, EMBED_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof BudgetError) return { kind: "error", error: "budget_exhausted" };
    return { kind: "fallback", reason: "local-embed" };
  }

  // ③ 6,682편과 비교. 최근 본·싫어요·이번에 지나간 영화는 뺀다
  const seen = new Set([...(req.seen ?? []), ...(req.shown ?? [])].map((s) => s.id));
  const disliked = new Set((req.disliked ?? []).map((s) => s.id));
  const harsh = TENDER.includes(req.emotion) && req.direction !== "cry" ? HARSH_FOR_TENDER : [];
  const scored: { m: LocalMovie; score: number }[] = [];
  for (let i = 0; i < movies.length; i++) {
    const m = movies[i];
    if (seen.has(m.id) || m.genres.some((g) => harsh.includes(g))) continue;
    let dot = 0;
    const base = i * DIMS;
    for (let d = 0; d < DIMS; d++) dot += q[d] * vectors[base + d];
    scored.push({ m, score: dot + FAME_WEIGHT * Math.log10((m.votes ?? 0) + 1) });
  }
  scored.sort((a, b) => b.score - a.score);
  rerankByDirection(scored, req.direction);
  // 싫어요 때문에 위쪽에서 빠진 수(GA excluded_count)를 센 뒤 뺀다
  const top = scored.filter((s) => !disliked.has(s.m.id)).slice(0, SAMPLE_POOL);
  const excludedCount = scored.slice(0, SAMPLE_POOL).filter((s) => disliked.has(s.m.id)).length;
  if (top.length < AI_CANDIDATES) return { kind: "fallback", reason: `local-pool:${top.length}` };

  // 같은 문장에 늘 같은 영화가 나오지 않게, 위쪽 30편 중 12편을 무작위로 골라 점수 순으로 보여 준다
  const shown = [...top]
    .sort(() => Math.random() - 0.5)
    .slice(0, AI_CANDIDATES)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.m);

  // ④ 고르기
  const pickMs = Math.min(PICK_TIMEOUT_MS, deadline - Date.now() - AFTER_PICK_RESERVE_MS);
  if (pickMs <= 0) return { kind: "error", error: "timeout" };
  let picked: { message: string; ranked: Ranked[] };
  try {
    picked = await pickRanked(
      {
        feel: split.failed ? `(감정 ${req.emotion})` : split.feel,
        situation: split.failed ? null : split.situation,
        emotion: req.emotion,
        directionAsk,
        movies: shown.map((m) => ({
          title: m.title,
          year: m.year,
          overview: m.overview.length > OVERVIEW_MAX ? `${m.overview.slice(0, OVERVIEW_MAX)}…` : m.overview,
          genres: m.genres,
          tagline: m.tagline,
        })),
      },
      pickMs,
    );
  } catch (e) {
    if (e instanceof BudgetError) return { kind: "error", error: "budget_exhausted" };
    if (e instanceof AiError) return { kind: "error", error: e.message === "timeout" ? "timeout" : "ai_invalid" };
    throw e;
  }

  const candidates: RagCandidate[] = picked.ranked.map((r) => {
    const m = shown[r.index];
    return { id: m.id, title: m.title, original_title: m.originalTitle, year: m.year ?? 0, pick_reason: r.pick_reason, skip_reason: r.skip_reason };
  });
  return { kind: "ok", message: picked.message, candidates, excludedCount };
}
