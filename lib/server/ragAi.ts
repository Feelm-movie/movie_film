import "server-only";
import type { DirectionId, EmotionId } from "@/types/api";
import { AiError, chatJson } from "./openai";
import { RANKED, TENDER } from "./ragConstants";
import { NO_EMOTION, NO_EMOTION_RULE, SKIP_RULE, WISH_RANK_RULE, WISH_RULE, wishLines } from "./wish";

// 추천 RAG가 AI를 부르는 곳은 두 군데뿐이다.
//  1) splitText : 사용자 문장을 "감정 문장"과 "경험 문장"으로 나눈다 (검색 전)
//  2) pickRanked: 검색으로 추린 후보의 프로필 글을 읽고 순위와 이유를 정한다 (검색 후)
// 후보를 떠올리는 일은 AI에게 시키지 않는다. 후보는 영화 표 검색이 정하고, AI는 그 안에서 고르기만 한다.

export type Split = {
  feel: string; // 사용자가 지금 느끼는 감정 한 문장 → 영화의 "등장인물 감정"과 비교한다
  situation: string | null; // 겪은 상황 한 문장(없으면 null) → 영화의 "다루는 상황"과 비교한다
  care: number[]; // 조심할 상황 번호(1~7, care.ts CARES 순서). 낱말 규칙이 놓친 돌려 말한 경우를 잡으려고 AI에게도 고르게 한다
  failed: boolean; // 나누지 못해 원문을 그대로 쓴 경우
};

// 왜 나누나: 영화 프로필이 "상황"과 "인물의 감정"으로 나뉘어 있어서, 사용자 문장도 같은 모양으로 맞춰야 비교가 잘 된다.
// 왜 이름·숫자를 빼게 하나: 영화 글에는 그런 말이 없어 검색에 도움이 안 되고, 이 문장이 추적 기록에 남기 때문이다(원문은 남기지 않는다).
const SPLIT_SYSTEM = `사용자의 문장을 영화 검색에 쓸 문장으로 나눈다. 반드시 JSON 하나로만 답한다.
feel: 사용자가 지금 느끼는 감정을 한 문장으로 쓴다. 비꼬거나 반대로 말했으면 실제 감정으로 쓴다. 문장에 감정이 드러나지 않으면 함께 주어진 감정을 바탕으로 쓴다.
함께 주어진 감정이 "${NO_EMOTION}"이고 문장에도 감정이 없으면 감정을 지어내지 않고, 문장에서 사용자가 바라는 것을 한 문장으로 쓴다.
situation: 사용자가 겪은 상황·경험을 한 문장으로 쓴다. 문장에 상황이 없으면 null. 지어내지 않는다.
이름·학교·회사·지역·날짜·숫자 같은 누구인지 알 수 있는 말은 빼고 일반적인 말로 바꿔 쓴다.
care: 아래 조심할 상황 중 사용자가 겪은 것의 번호 배열. 직접 그 낱말을 쓰지 않고 돌려 말해도 해당하면 고른다(예: 무리에서 자기만 빼고 어울린다 → 5). 없으면 [].
1 반려동물의 죽음 2 가까운 사람의 죽음 3 본인이나 가족의 큰 병 4 스스로를 해치고 싶은 생각 5 따돌림·괴롭힘 6 폭력·학대 피해 7 아이를 잃음
형식: {"feel": "", "situation": null, "care": []}`;

/**
 * 사용자 문장을 감정 문장과 경험 문장으로 나눈다.
 * 나누지 못하면(시간 초과·형식 오류) 추천을 멈추지 않고 원문을 양쪽에 쓴다. 검색은 조금 덜 정확해지지만 추천은 나간다.
 * 충전금 소진(BudgetError)만은 덮지 않고 그대로 던진다: 뒤의 호출도 어차피 실패하므로 화면이 "오늘은 쉬어요"를 보여 줘야 한다.
 */
// emotion이 null = 화면이 감정을 못 읽은 요청(emotion_read=false). 자리만 채운 감정을 진짜처럼 넘기지 않는다
export async function splitText(text: string, emotion: EmotionId | null, timeoutMs: number): Promise<Split> {
  const fallback: Split = { feel: text, situation: text, care: [], failed: true };
  let raw: { feel?: unknown; situation?: unknown; care?: unknown };
  try {
    // 짧은 정리 작업이라 추론(생각하는 단계)을 끈다. 켜면 1초 넘게 더 걸린다
    raw = await chatJson("rag.split", SPLIT_SYSTEM, `사용자 문장: ${text}\n감정: ${emotion ?? NO_EMOTION}`, 300, timeoutMs, "none");
  } catch (e) {
    if (e instanceof AiError) return fallback;
    throw e;
  }
  if (typeof raw.feel !== "string" || !raw.feel.trim()) return fallback;
  const situation = typeof raw.situation === "string" && raw.situation.trim() ? raw.situation.trim() : null;
  const care = [...new Set((Array.isArray(raw.care) ? raw.care : []).filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 7))];
  return { feel: raw.feel.trim(), situation, care, failed: false };
}

export type PickInput = {
  feel: string;
  situation: string | null;
  core?: string; // 문장의 속뜻(subtext.ts). 있으면 이것과 닮은 처지의 영화를 앞세운다
  tone?: "light" | "heavy"; // 농담처럼 말했는지. 건네는 말의 온도를 맞춘다
  emotion: EmotionId;
  emotionRead?: boolean; // false = 감정을 못 읽은 요청. emotion은 자리만 채운 값이라 AI에게 감정으로 알려 주지 않는다(wish.ts NO_EMOTION_RULE)
  skipped?: boolean; // true = "그냥 골라 주세요"를 누른 요청. 방향을 사용자가 고른 말로 알려 주지 않는다(wish.ts SKIP_RULE)
  directionAsk: string; // 고른 방향을 풀어 쓴 말 (pickMovie.ts의 DIRECTION_ASK)
  direction?: DirectionId; // 고른 방향. 있으면 그 감정 화면의 칩 문구(고른 것·고르지 않은 것)를 AI에게 알려 준다(wish.ts)
  liked?: string[]; // 본 뒤 '좋아졌어요'라고 한 영화 제목(12/3). 지금 마음에 맞는 영화 중 결이 비슷하면 앞세우게 한다
  // 영화 표(RAG)는 프로필 글 3종, 예전 엔진(localEngine.ts)은 줄거리·장르·한 줄 소개를 준다
  movies: ({ title: string; year: number | null } & (
    | { situation: string; character_feel: string; after_feel: string }
    | { overview: string; genres: string[]; tagline: string }
  ))[];
};

// 후보 한 편을 AI에게 보여 줄 글로 바꾼다
const describe = (m: PickInput["movies"][number]) =>
  "overview" in m
    ? `- 줄거리: ${m.overview}\n- 장르: ${m.genres.join(", ") || "-"}${m.tagline ? `\n- 한 줄 소개: ${m.tagline}` : ""}`
    : `- 다루는 상황: ${m.situation}\n- 등장인물의 감정: ${m.character_feel}\n- 보고 난 뒤: ${m.after_feel}`;

/** AI가 정한 순위의 한 줄. index는 PickInput.movies의 자리(0부터). skip_replaced: 탈락 이유를 기본 문구로 바꿨으면 AI의 원래 문장(추적 기록용), 아니면 null */
export type Ranked = { index: number; pick_reason: string; skip_reason: string; skip_replaced: string | null };

// 탈락 이유가 검사에 걸리면 AI에게 다시 묻지 않고(시간이 없다) 이 문구로 바꾼다(11/29 동훈 결정).
// 걸리는 수가 많으면 처리 방법을 다시 정하기로 했다 → 추적 기록의 skip_replaced로 센다.
export const SKIP_REASON_FALLBACK = "이번엔 다른 영화가 조금 더 맞았어요";
// 프로필 글에 없는 사실. AI가 지어내기 쉬운 것들이다(11/29 실제 요청에서 "상영 시간이 길게 느껴질 수 있어요")
// 공백을 지운 문장에서 찾으므로 다른 뜻으로도 쓰이는 낱말은 좁혀 둔다("배우는 이야기", "수상한 분위기"가 걸렸다, 11/29 리뷰)
const SKIP_BANNED = ["상영시간", "러닝타임", "평점", "수상작", "수상경력", "상을받", "배우의", "배우가", "배우들", "주연", "감독", "관람등급"];
const squash = (s: string) => s.replace(/\s+/g, "");
// 결말을 미리 알려 주는 낱말. 프로필 글(특히 "보고 난 뒤")에 결말이 담긴 영화가 있어 지시문만으로는 못 막는다(11/30 QA: "사랑의 몰락", "세자의 죽음이 주는 충격").
// 걸리면 기본 문구로 바꾼다. 액션의 "적을 죽이는"처럼 결말이 아닌 문장도 걸리지만 기본 문구라 해가 없다. 근본 해결은 프로필 글 검수(마감 뒤)
// "정체가/를/는"은 뺐다(11/30): 세 번 실험 모두 〈화이트 칙스〉 "정체를 숨기고 잠입"처럼 설정 소개만 걸렸다. "죽는"은 〈올빼미〉 "세자가 죽는 장면"을 잡아 남겼다
const SKIP_SPOILER = ["죽음", "죽는", "죽은", "죽게", "숨지", "숨진", "결말", "반전", "몰락"];
// 리뷰·평판을 말하는 낱말. 프로필 글이 댓글 요약이라 "호불호가 극명하게 갈려요", "아쉽다는 평이 있어요"가 그대로 새어 나왔다(11/30 실험 52문장 3번에 약 2~4%).
// "취향" 하나만 넣으면 "취향 저격"까지 걸려 "취향을탈"·"취향을타"(타요·타는)로 좁혔다. 한글은 "탈"이 한 글자라 "취향을타"만으로는 "탈"을 못 잡는다
const SKIP_META = ["호불호", "취향을탈", "취향을타", "평이있", "전편보다"];
const SKIP_MAX = 45; // 지시문은 30자 안팎으로 시키지만 AI는 글자 수를 잘 못 세서 평균 34~37자로 쓴다. 45자까지는 받는다(화면은 줄바꿈으로 보여 준다)

/**
 * 탈락 이유를 코드로 확인한다. 통과하면 다듬은 문장, 아니면 걸린 까닭.
 * 문장 모양은 따지지 않고 정해진 기준만 본다: 길이, 제목, 글에 없는 사실, 결말 낱말, 리뷰·평판 낱말.
 * (11/29까지는 "영화 쪽 + 사용자 쪽" 모양을 skip_user 칸으로 검사했지만, 탈락 이유를 1위와 견주게 바꾸면서 뺐다. 지시문이 짧아지고 출력도 줄었다)
 */
function checkSkip(reason: unknown, title: string): { ok: string } | { fail: string } {
  if (typeof reason !== "string") return { fail: "no_field" };
  const r = reason.trim();
  const len = [...r].length;
  if (len < 8 || len > SKIP_MAX) return { fail: `length_${len}` };
  const sr = squash(r);
  const tk = titleKey(title);
  if (tk.length >= 2 && titleKey(r).includes(tk)) return { fail: "title" };
  if (SKIP_BANNED.some((w) => sr.includes(w))) return { fail: "banned" };
  if (SKIP_SPOILER.some((w) => sr.includes(w))) return { fail: "spoiler" };
  if (SKIP_META.some((w) => sr.includes(w))) return { fail: "meta" };
  return { ok: r };
}

/**
 * 탈락 이유 다섯 문장에 "지금은"·"오늘은"이 되풀이되면 두 번째부터 그 낱말만 지운다(11/29: 다섯 문장이 모두 "지금은 …"으로 시작해 어색했다).
 * 이 두 낱말은 빼도 문장이 깨지지 않는다("우정 갈등이 있어 지금은 웃음만 즐기기엔 답답해요" → "… 있어 웃음만 즐기기엔 답답해요").
 * 기본 문구로 바꾼 문장은 건드리지 않는다.
 */
function trimRepeatedTime(ranked: Ranked[]): Ranked[] {
  let used = false;
  return ranked.map((r) => {
    if (r.skip_replaced !== null || !/(^|\s)(지금은|오늘은)\s/.test(r.skip_reason)) return r;
    if (!used) { used = true; return r; }
    return { ...r, skip_reason: r.skip_reason.replace(/(^|\s)(지금은|오늘은)\s+/g, "$1").trim() };
  });
}

// 후보는 코드가 이미 걸러 둔 것이라 지시문에는 "이런 영화는 빼라"는 말을 넣지 않는다. 지시가 길면 실수가 는다.
// 예외: 마음이 약한 감정이면 사용자 메시지에 폭행·학대 한 줄을 더한다(pickRanked의 careLine).
// "글에 있는 내용만"을 넣은 이유: AI는 제목·연도와 프로필 글만 받는데, "상영 시간이 길게 느껴질 수 있어요"처럼 모르는 사실을 지어낸 적이 있다(11/29).
// 탈락 이유는 "사용자가 원하는 것(고른 방향)에 비춰 덜 맞는 까닭"으로 묻는다(11/30 오후 동훈 결정, B′). 1위는 언급하지 않는다.
//  - 바로 전 "1위와 견줘 덜 맞는 점"은 감정을 기준으로 삼아 고른 방향을 단점으로 썼다(짜릿함을 골랐는데 "긴장이 기분을 무겁게 해요", 28문장 중 약 22%).
//  - "원하는 것에 비춰 1위보다 덜 맞는 까닭"은 그 문제가 약 6%로 줄었지만 1위 내용을 끌어왔고(약 10%), "1위 내용은 쓰지 않는다"를 더해도 11%로 그대로였다.
//    "1위보다"가 1위를 비교 기준으로 쥐여 주기 때문이라 보고 1위를 빼자 약 1%로 줄었다(같은 52문장). 대신 특징만 말하는 문장이 약 33%로 늘었다(동훈: 일단 둠).
//  - 비교 기록: ..데이터 작업추천 평가qa1130 (탈락이유_3방식_비교.md, B방식_탈락이유_1차·2차·3차_Bprime.md)
// 아래는 그 전 방식들에서 얻은 것:
//  - 전에는 "왜 안 맞나"를 물었는데, 좋다고 고른 5편 모두에 단점을 지어내야 해서 깎아내리거나 억지 반대말이 나왔고(60문장 중 33),
//    그걸 막으려 예시·나쁜 예·금지가 붙어 지시문이 약 1,100자가 됐다. 게다가 1~3위 중 무작위로 추천해 "고민 끝에 떨어뜨리는" 연출과 실제가 달랐다.
//  - "언제 어울리나"(긍정 소개)는 사용자와 반대 마음을 지어내 영화와 거꾸로 된 말이 나왔다(59문장 중 약 15).
//  - 결말·반전은 지시문 대신 checkSkip의 낱말 검사로 막는다(〈컨택트〉 "미래의 슬픔과 상실"처럼 프로필 글에 담긴 결말은 낱말로도 못 막아 프로필 검수가 근본 해결).
//  - "까닭이 드러나게"를 더하면 평균 41자로 길어져(45자 초과 14/48) 넣지 않았다.
// 건네는 말 규칙(11/29 동훈). 처음엔 "제외했어요"처럼 고르는 과정을 설명해 공감·응원으로 바꿨다.
// 두 안을 24건씩 비교: "공감 + 응원으로 맺기"는 '당신' 2건·과정 설명 1건·"…요, 오늘은…"처럼 쉼표로 늘어지는 문장이 잦았고,
// "공감 + 응원·한마디 또는 권하는 짧은 이유"(지금 것)는 '당신' 0건·과정 설명 0건으로 더 자연스러웠다. 줄표(—)는 둘 다 0건이었다.
// 처음 문구 "이 영화들을 권하는"을 따라 "웃을 수 있는 영화들과 쉬어요"처럼 여러 편을 가리켰는데, 화면에는 1편만 보인다(11/29 QA 14건 중 약 9건).
// 그래서 영화를 한 편으로 말하게 한다. 임시 로직의 건네는 말(pickMovie.ts)도 같은 줄(ONE_MOVIE_RULE)을 쓴다.
export const ONE_MOVIE_RULE = `사용자에게는 영화 한 편만 보여 주므로, 영화는 한 편으로 말한다(예: "이 영화").`;
// 예시에 "편하게 웃을 수 있는 영화"가 있었는데, 어떤 방향을 골라도 지시문에 들어가 "웃으며"가 따라 나왔다(12/9 태오 QA: 쉬기를 골랐는데 "웃으며 볼 수 있어요"). 방향이 드러나는 예시는 넣지 않는다
const MESSAGE_RULE = `먼저 사용자의 마음에 공감하고, 이어서 응원이나 사람처럼 건네는 가벼운 한마디, 또는 이 영화를 권하는 짧은 이유를 적는다.
${ONE_MOVIE_RULE}
무엇을 빼거나 골랐는지, 어떤 기준·순서로 골랐는지 같은 고르는 과정은 말하지 않는다. 줄표(—)는 쓰지 않는다.`;
const PICK_SYSTEM = `너는 지금 기분에 맞는 영화를 골라 주는 큐레이터다. 반드시 JSON 하나로만 답한다.
아래 후보 목록의 영화만 고를 수 있다. 번호로 답한다. 목록에 없는 영화는 고르지 않는다.
사용자의 감정과 원하는 것에 어울리는 순서대로 정확히 ${RANKED}편을 고른다.
${WISH_RANK_RULE}
사용자가 애니메이션이나 아이와 볼 영화를 말하지 않았다면, 비슷하게 어울릴 때 실사 영화를 앞에 둔다.
각 영화: n(후보 번호), title(그 번호의 영화 제목을 목록 그대로), pick_reason(이 영화가 사용자가 고른 말에 어떻게 맞는지, 해요체 한 문장),
skip_reason(1위는 빈 문자열. 2~5위는 사용자가 원하는 것에 비춰 이 영화가 덜 맞는 까닭 하나를 그 영화의 글로 쓴다. 해요체, 30자 안팎, 제목 없이. 화면에 "〈제목〉 이유"로 붙어 보인다).
두 이유 모두 그 영화의 글에 있는 내용으로만 쓴다.
message: 사용자에게 건네는 말 한두 문장. 해요체. 영화 제목은 넣지 않는다.
${MESSAGE_RULE}
${NO_EMOTION_RULE}
${SKIP_RULE}
사용자가 겪은 일을 그대로 되풀이해 쓰지 않는다.
${WISH_RULE}
이유는 반드시 그 번호의 영화 글만 보고 쓴다. 다른 번호 영화의 내용과 섞지 않는다.
형식: {"message": "...", "ranked": [{"n": 1, "title": "", "pick_reason": "", "skip_reason": ""}]}`;

// 속뜻을 읽은 요청에만 붙는 규칙 (12/26 태오). 낱말이 겹치는 영화가 아니라 인물의 처지가 닮은 영화를 고르고, 어디가 닮았는지를 이유에 쓴다.
// 가볍게 말한 사람에게 무거운 위로를 건네면 말을 못 알아들은 것이 된다. 그래서 말한 온도에 맞춘다
const CORE_RULE = `(고르는 기준) 줄거리의 인물이 "문장의 속뜻"과 닮은 처지이거나 그 마음에 필요한 것을 보여 주는 영화를 앞에 둔다. 낱말이나 소재만 겹치는 영화는 뒤에 둔다.
pick_reason은 이 영화의 인물이나 이야기 가운데 속뜻과 맞닿는 한 가지를 구체적으로 짚어, 그것이 사용자가 고른 말을 어떻게 채우는지 쓴다. 어느 영화에나 붙일 수 있는 말은 쓰지 않는다.
속뜻을 사용자에게 들춰내거나 단정해 말하지 않는다.`;
const TONE_LINE = {
  light: "사용자는 가볍게, 농담 섞어 말했다. message도 같은 온도로 가볍고 다정하게 받는다. 심각하게 위로하지 않는다.",
  heavy: "사용자는 진지하게 말했다. message는 가볍게 넘기지 않는다.",
};

// 후보 12편의 글을 읽고 5편을 고르는 데 추론까지 하면 시간이 모자란다(임시 로직과 같은 설정을 쓴다)
const PICK_EFFORT = process.env.OPENAI_CANDIDATE_EFFORT ?? "none";

// 제목 비교용: 끝에 붙은 "(연도)"와 띄어쓰기·문장부호·대소문자를 무시한다.
// 후보 목록을 "제목 (연도)"로 보여 주기 때문에 AI가 연도까지 따라 적는다(11/29: 이걸 못 알아봐 추천이 전부 실패했다).
const titleKey = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

/**
 * 후보의 프로필 글을 AI가 읽고 순위와 이유를 정한다.
 * AI가 목록에 없는 번호나 같은 번호를 답해도 결과가 깨지지 않게, 쓸 수 있는 줄만 남긴다. 하나도 없으면 AiError.
 * 실패는 AiError(메시지 "timeout"이면 시간 초과), 충전금 소진은 BudgetError.
 */
export async function pickRanked(input: PickInput, timeoutMs: number): Promise<{ message: string; ranked: Ranked[] }> {
  const list = input.movies
    .map((m, i) => `${i + 1}. ${m.title}${m.year ? ` (${m.year})` : ""}\n${describe(m)}`)
    .join("\n");
  // 마음이 약한 감정일 때만 한 줄 더한다. 소재 표시(태그)는 〈빈집〉(남편의 폭행)과 〈신데렐라〉(계모의 구박)를 똑같이 "학대 중심"으로 적어 코드로는 구분이 안 된다.
  // 프로필 글에는 "남편에게 맞고 사는"처럼 드러나 있어 AI가 글을 읽고 거르게 한다(11/29 동훈 결정, C안). 코드 거르기의 보조 장치다.
  // "사용자에게 말하지 않는다"를 붙인 이유: 처음 문구("사용자는 마음이 약해져 있다")를 건네는 말에 그대로 따라 쓰거나 "학대 장면이 드러난 영화는 제외했어요"라고 설명했다(11/29).
  const careLine = TENDER.includes(input.emotion) ? "\n(고르는 기준, 사용자에게 말하지 않는다) 글에 폭행·학대 장면이 직접 드러나는 영화는 고르지 않는다." : "";
  // 좋았던 영화는 참고만 한다: 지금 감정·원하는 것에 맞는지가 먼저고, 비슷한 후보끼리 견줄 때 결이 닮은 쪽을 앞세운다 (12/3)
  const likedLine = input.liked?.length ? `\n예전에 보고 좋았다고 한 영화: ${input.liked.join(", ")} (지금 마음에 맞는 후보 중 이 영화들과 결이 비슷하면 조금 앞세운다)` : "";
  const read = input.emotionRead !== false;
  const user = `사용자의 감정: ${read ? `${input.feel} (${input.emotion})` : NO_EMOTION}\n${input.situation ? `사용자의 상황: ${input.situation}\n` : ""}${input.core ? `문장의 속뜻: ${input.core}\n` : ""}원하는 것: ${input.directionAsk}${input.direction ? wishLines(input.emotion, input.direction, read, input.skipped === true) : ""}${careLine}${likedLine}\n\n후보 목록\n${list}`;
  const system = input.core ? `${PICK_SYSTEM}\n${CORE_RULE}\n${TONE_LINE[input.tone ?? "heavy"]}` : PICK_SYSTEM;
  const raw = await chatJson<{ message?: unknown; ranked?: unknown }>("rag.pick", system, user, 1300, timeoutMs, PICK_EFFORT);

  if (typeof raw.message !== "string" || !Array.isArray(raw.ranked)) throw new AiError("invalid");
  const seen = new Set<number>();
  const ranked: Ranked[] = [];
  for (const r of raw.ranked as { n?: unknown; title?: unknown; pick_reason?: unknown; skip_reason?: unknown }[]) {
    let n = typeof r?.n === "string" ? Number(r.n) : r?.n; // "3"처럼 글자로 답하기도 한다
    // 제목도 함께 적게 해서 번호와 맞는지 확인한다. AI가 번호를 헷갈려 다른 영화의 이유를 붙인 일이 있었다(11/29 실제 요청).
    // 이유 문장은 방금 적은 제목의 영화를 따라가므로, 둘이 다르면 제목 쪽을 믿는다. 목록에 없는 제목이면 그 줄을 버린다.
    if (typeof r?.title === "string" && r.title.trim()) {
      const want = titleKey(r.title);
      const at = input.movies.findIndex((m) => titleKey(m.title) === want);
      if (at < 0) continue;
      n = at + 1;
    }
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > input.movies.length || seen.has(n)) continue;
    if (typeof r.pick_reason !== "string") continue;
    seen.add(n);
    // 탈락 이유가 모양을 어겨도 영화는 버리지 않는다(추천작이 될 수도 있다). 이유만 기본 문구로 바꾼다
    // skip_replaced에는 걸린 까닭을 앞에 붙여 둔다(예: "[length_52] 원래 문장"). 어떤 검사에 많이 걸리는지 보려고
    const skip = checkSkip(r.skip_reason, input.movies[n - 1].title);
    ranked.push({
      index: n - 1,
      pick_reason: r.pick_reason,
      skip_reason: "ok" in skip ? skip.ok : SKIP_REASON_FALLBACK,
      skip_replaced: "ok" in skip ? null : `[${skip.fail}] ${typeof r.skip_reason === "string" ? r.skip_reason : ""}`,
    });
  }
  if (!ranked.length) throw new AiError("invalid");
  return { message: raw.message, ranked: trimRepeatedTime(ranked) };
}
