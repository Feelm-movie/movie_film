import "server-only";
import type { EmotionId } from "@/types/api";
import { AiError, chatJson } from "./openai";
import { NO_EMOTION } from "./wish";

// 문장의 속뜻 읽기 (12/26 태오): 겉에 적힌 말이 아니라 그 사람의 처지와 닮은 영화를 찾기 위한 단계.
// 왜: "연말에 약속이 많다고 했지만 사실은 치과 예약 하나뿐"을 감정 한 문장으로 줄이면 "외롭다"만 남아 흔한 영화가 나왔다.
//     사람이 골라 주면 "바쁜 척하지만 속은 소박한 인물"을 떠올린다. 줄거리 벡터에는 그런 인물의 결이 잘 드러나지 않아 검색만으로는 못 찾는다.
// 방법: 속뜻(core)과 말한 온도(tone)를 읽고, 속뜻에 어울리는 실제 영화를 AI가 떠올린다. localEngine.ts가 우리 데이터와 고른 OTT에 있는 것만 받아
//     그 영화들과 닮은 영화까지 넓혀 찾는다. AI가 지어낸 제목은 데이터에 없으므로 저절로 빠진다.
// 실측(시나리오 14개에 어울리는 영화로 적어 둔 97편 중 후보 48편에 든 수): 문장 검색만 25편, 닮은 영화까지 넓히면 40편(단골 영화를 빼기 전 지시문으로 잰 값).
//     실제 추천을 순서를 가리고 AI에게 견주게 하면(시나리오 40개, 4번) 속뜻은 후 195 : 전 123, 바라는 것은 후 177 : 전 141. 응답은 평균 1.7초 늘었다.
//     줄거리처럼 쓴 이야기를 지어 검색하는 방법도 해 봤지만 20편으로 오히려 줄어 쓰지 않는다.
// 특정 문장의 예시는 지시문에 넣지 않는다(wish.ts와 같은 이유: AI가 예시를 따라 쓴다).
// 문장 나누기(splitText)와 동시에 부른다. 실패하면 빈 값을 돌려주고 추천은 전처럼 나간다.

export type Subtext = {
  core: string; // 속뜻 한 문장. 비어 있으면 읽지 못한 것
  tone: "light" | "heavy"; // 농담처럼 말했는지, 진지하게 말했는지
  films: { title: string; year: number }[]; // 속뜻에 어울리는 실제 영화
};
export const FILM_MAX = 12;

// AI가 어떤 문장에나 떠올리는 단골 영화 (12/26 실측: 시나리오 40개를 2번씩 물었더니 80번 중 〈월터의 상상은 현실이 된다〉 46번, 〈리틀 포레스트〉 44번).
// 그대로 두면 다른 말을 해도 같은 영화가 나와 "내 말을 안 읽었다"가 된다. 요청마다 이 가운데 STAPLE_SKIP편을 무작위로 빼 달라고 한다.
// 아예 막지 않는 이유: 정말 잘 맞는 문장도 있다. 빼더라도 닮은 영화로 찾는 검색(localEngine.ts)에서는 그대로 나올 수 있다.
// 다시 재는 법: scripts/eval/named.mjs
export const STAPLES = [
  "월터의 상상은 현실이 된다", "리틀 포레스트", "카모메 식당", "인턴", "줄리 & 줄리아", "패터슨", "브리짓 존스의 일기", "싱 스트리트",
  "악마는 프라다를 입는다", "마담 프루스트의 비밀정원", "패딩턴", "안경", "극한직업", "미스 리틀 선샤인", "어바웃 타임", "프란시스 하",
  "플로리다 프로젝트", "미드나잇 인 파리", "스쿨 오브 락", "맘마 미아!", "비긴 어게인", "굿 윌 헌팅", "원더", "언터처블: 1%의 우정",
];
export const STAPLE_SKIP = 20;
const RECENT_MAX = 20; // 최근 추천한 영화 중 AI에게 빼 달라고 알려 주는 편수. 나머지는 localEngine.ts가 ID로 거른다
function skipTitles(recent: string[]): string[] {
  const rest = [...STAPLES];
  while (rest.length > STAPLES.length - STAPLE_SKIP) rest.splice(Math.floor(Math.random() * rest.length), 1);
  const kept = new Set(rest);
  return [...new Set([...STAPLES.filter((t) => !kept.has(t)), ...recent.slice(0, RECENT_MAX)])];
}
const NONE: Subtext = { core: "", tone: "heavy", films: [] };

const SYSTEM = `사용자의 문장을 읽고, 이 사람에게 어울리는 영화를 찾을 실마리를 만든다. 반드시 JSON 하나로만 답한다.
core: 문장의 속뜻을 한 문장으로 쓴다. 말한 것과 실제의 어긋남, 숨긴 마음, 남들과의 거리처럼 겉에 드러나지 않은 핵심을 읽는다. 문장에 근거가 있는 것만 쓰고 부풀리지 않는다. 이름·학교·회사·지역처럼 누구인지 알 수 있는 말은 쓰지 않는다.
tone: 농담·자조·투정처럼 가볍게 말했으면 "light", 힘든 마음을 진지하게 말했으면 "heavy".
films: 이 사람에게 권할 실제 영화 ${FILM_MAX}편을 "한국 개봉 제목|개봉 연도"로 쓴다. 다음 세 갈래에서 ${FILM_MAX / 3}편씩 고른다.
1) 주인공이 core와 같은 처지나 어긋남을 겪는 영화
2) 주인공이 비슷한 처지를 이 사람과 다른 태도로 살아 내는 영화
3) 이 마음에 필요한 일이 벌어지는 영화
films의 규칙:
- 모두 "원하는 것"에 맞아야 한다. 문장에 나온 낱말이나 소재만 겹치는 영화는 쓰지 않는다.
- 이 문장이라서 떠오르는 영화를 쓴다. 어떤 고민에나 두루 권하는 힐링·성장 영화의 단골 제목은 쓰지 않는다.
- 영화를 많이 보지 않는 사람도 편하게 볼 수 있는 영화로 고르고, 한국 영화와 외국 영화를 섞는다.
- tone이 heavy이고 원하는 것이 쉬기·웃기·기분 전환·힘 얻기처럼 벗어나는 쪽이면, 겪은 아픔을 그대로 다시 겪게 하는 영화는 쓰지 않는다.
- "films에 쓰지 않는 영화"는 쓰지 않는다. 그 자리를 채우려고 비슷한 단골 영화를 쓰지도 않는다.
- 확실히 있는 영화만 쓴다.
문장에 처지나 속뜻이 없고 바라는 영화만 적혀 있으면 core는 "", films는 []로 둔다.
형식: {"core": "", "tone": "light", "films": ["제목|2010"]}`;

/** emotion이 null = 감정을 못 읽은 요청. 충전금 소진(BudgetError)만 던지고, 나머지 실패는 빈 값으로 돌려준다 */
export async function readSubtext(text: string, emotion: EmotionId | null, directionAsk: string, timeoutMs: number, recent: string[] = []): Promise<Subtext> {
  let raw: { core?: unknown; tone?: unknown; films?: unknown };
  try {
    raw = await chatJson("rag.subtext", SYSTEM, `사용자 문장: ${text}\n감정: ${emotion ?? NO_EMOTION}\n원하는 것: ${directionAsk}\nfilms에 쓰지 않는 영화: ${skipTitles(recent).join(", ")}`, 500, timeoutMs, "none");
  } catch (e) {
    if (e instanceof AiError) return NONE;
    throw e;
  }
  const core = typeof raw.core === "string" ? raw.core.trim().slice(0, 200) : "";
  if (!core) return NONE;
  const films = (Array.isArray(raw.films) ? raw.films : [])
    .map((x) => (typeof x === "string" ? x.match(/^(.+)\|\s*(\d{4})\s*$/) : null))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ title: m[1].trim(), year: Number(m[2]) }))
    .slice(0, FILM_MAX);
  return { core, tone: raw.tone === "light" ? "light" : "heavy", films };
}
