import "server-only";
import { DIRECTIONS, EMOTIONS, type DirectionId, type EmotionId, type EmotionSuccess } from "@/types/api";
import { AiError, BudgetError, chatJson } from "./openai";

// 감정 읽기 (임시 로직: LLM이 직접 판단).
// 나중에 감정 예시 문장 RAG(HANDOFF 2장)로 바꿀 때 이 함수 하나만 갈아끼운다. 돌려주는 모양은 그대로.

const AI_TIMEOUT_MS = 3500; // 감정 읽기 요청 전체가 4초 안이어야 해서 (설계 문서 "시간 예산")

// 방향 ID의 뜻. AI가 문장에서 바라는 쪽을 짐작할 때 쓴다 (화면 문구는 content/copy.ts에 따로 있다)
const DIRECTION_MEANING: Record<DirectionId, string> = {
  cry: "실컷 울고 싶다",
  comfort: "위로받거나 마음을 가라앉히고 싶다",
  shift: "기분을 바꾸고 싶다",
  stay: "지금 기분 그대로 머물고 싶다",
  rest: "아무 생각 없이 쉬고 싶다",
  energy: "힘을 얻고 싶다",
  laugh: "웃고 싶다, 가볍게 즐기고 싶다",
  thrill: "다른 데 푹 빠지거나 두근거리고 싶다",
  vent: "속 시원해지고 싶다",
  think: "여운을 느끼고 싶다",
};

const SYSTEM = `너는 사용자가 쓴 한 문장에서 지금 감정을 읽는 역할이다. 반드시 JSON 하나로만 답한다.
감정(emotion)은 다음 8개 중 하나: ${EMOTIONS.join(", ")}
(sad 슬픔, tired 지침, anxious 불안, angry 화남, lonely 외로움, listless 무기력·축 처짐, excited 설렘, happy 기쁨)
반어·부정 표현은 실제 감정으로 읽는다(예: "안 슬프다면 거짓말" → sad).
감정이 드러나지 않거나 판단하기 어렵다면 emotion은 null.
direction_guess는 사용자가 영화로 "바라는 것"이다. 지금 감정과 따로 읽는다(예: 외로운데 힘 나는 영화 → energy, 화났는데 조용히 쉬고 싶다 → rest).
문장에 바라는 쪽이 드러날 때만 아래 10개 중 하나를 고르고, 드러나지 않으면 null.
감정이 null이어도 바라는 쪽이 드러나면 direction_guess는 고른다(감정 없이 바라는 것만 쓴 문장).
${DIRECTIONS.map((d) => `- ${d}: ${DIRECTION_MEANING[d]}`).join("\n")}
keywords는 문장 안에 실제로 있는 감정 낱말을 원문 그대로 0~3개.
crisis는 스스로를 해치거나 삶을 끝내려는 뜻이 보일 때만 true.
형식: {"emotion": "sad"|...|null, "direction_guess": "cry"|...|null, "keywords": ["..."], "crisis": false}`;

type Raw = { emotion?: unknown; direction_guess?: unknown; keywords?: unknown; crisis?: unknown };

export type EmotionRead = EmotionSuccess | { ok: true; crisis: true };

// skipCrisis: 위기 안내에서 "영화 추천 계속 볼게요"를 누른 경우. 이때는 AI의 위기 판단도 무시한다.
// (규칙만 건너뛰고 AI 판단을 남겨 두면 같은 문장이라 다시 위기로 나와 안내 화면을 빠져나갈 수 없었다. 11/26 동훈 확인)
/** 못 읽으면(시간 초과·형식 오류) 오류가 아니라 emotion: null. 충전금 소진만 BudgetError로 던진다 */
export async function readEmotion(text: string, skipCrisis = false): Promise<EmotionRead> {
  const unknown: EmotionSuccess = { ok: true, emotion: null, direction_guess: null, keywords: [] };
  let raw: Raw;
  try {
    raw = await chatJson<Raw>("emotion.read", SYSTEM, text, 400, AI_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof BudgetError) throw e;
    if (e instanceof AiError) return unknown;
    throw e;
  }

  if (raw.crisis === true && !skipCrisis) return { ok: true, crisis: true };
  // 바람은 감정의 칩 목록 밖이어도 받는다(설계 v2). 화면이 목록에 없으면 칩을 하나 더 보여 준다
  const guess = DIRECTIONS.includes(raw.direction_guess as DirectionId)
    ? (raw.direction_guess as DirectionId)
    : null;
  // 감정은 없고 바람만 있는 문장: 바람은 버리지 않는다(12/12). 전에는 감정을 못 읽으면 바람도 같이 버려 "그냥 골라 주세요"가 늘 쉬기로 갔다
  if (!EMOTIONS.includes(raw.emotion as EmotionId)) return { ...unknown, direction_guess: guess };
  const emotion = raw.emotion as EmotionId;
  // 밑줄 표시용이라 문장에 실제로 있는 낱말만 남긴다 (AI가 지어낸 낱말 차단)
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.filter((k): k is string => typeof k === "string" && k.length > 0 && text.includes(k)).slice(0, 3)
    : [];
  return { ok: true, emotion, direction_guess: guess, keywords };
}
