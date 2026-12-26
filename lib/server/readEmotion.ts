import "server-only";
import { DIRECTIONS, EMOTIONS, isJoy, MOODS, type DirectionId, type EmotionId, type EmotionSuccess, type MoodId } from "@/types/api";
import { AiError, BudgetError, chatJson } from "./openai";

// 감정 읽기 (임시 로직: LLM이 직접 판단).
// 나중에 감정 예시 문장 RAG(HANDOFF 2장)로 바꿀 때 이 함수 하나만 갈아끼운다. 돌려주는 모양은 그대로.

const AI_TIMEOUT_MS = 3500; // 감정 읽기 요청 전체가 4초 안이어야 해서 (설계 문서 "시간 예산")

const KEY_MAX = 20;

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

// 결의 뜻. 화면 문구(content/copy.ts)와 같은 뜻으로 적는다
const MOOD_MEANING: Record<MoodId, string> = {
  calm: "잔잔하게 흘러가는",
  cheerful: "슬며시 웃음이 나는",
  warm: "마음이 따뜻해지는",
  flutter: "살며시 설레는",
  heavy: "가슴이 먹먹해지는",
  dreamy: "꿈결처럼 아득한",
  punchy: "속이 뻥 뚫리는",
  tense: "숨죽이고 보게 되는",
  eerie: "등골이 서늘해지는",
};

// 겉말이 아니라 사연을 읽는다 (12/26 태오). 전에는 "약속 많다고 뻥쳤는데 치과밖에 없어. 나도 좀 웃겨"를 8번 중 7번 기쁨으로 읽고 "웃겨"에 밑줄을 그었다.
// mind(속마음 한 문장)를 맨 먼저 쓰게 해서, 감정 낱말이 아니라 처지를 읽은 뒤에 감정을 고르게 한다. mind는 화면·기록 어디에도 보내지 않는다.
// 특정 문장의 예시는 지시문에 넣지 않는다(AI가 예시를 따라 쓴다). 고치면 scripts/eval/emotion.mjs로 다시 잰다
const SYSTEM = `너는 사용자가 쓴 짧은 사연에서 지금 마음을 읽는 역할이다. 반드시 JSON 하나로만 답하고, 아래 순서대로 쓴다.
mind: 이 사람의 속마음을 짧은 한 문장으로 쓴다. 겉에 적은 말이 아니라 실제로 벌어진 일과 처지를 먼저 본다. 감정 낱말이 없어도 처지에서 읽는다. 남에게 감추거나 꾸며 말한 것이 있으면 왜 감췄는지를 쓴다. 문장에 근거가 있는 것만 쓰고 부풀리지 않는다.
emotion: mind에 가장 가까운 감정 하나: ${EMOTIONS.join(", ")}
(sad 슬픔·상실·후회, tired 지침, anxious 불안·걱정·긴장, angry 화남·억울함, lonely 외로움·혼자라는 느낌, listless 무기력·축 처짐, excited 설렘·기대, happy 기쁨·흐뭇함)
- 자기 처지를 농담이나 자조로 말하면 기쁨이 아니다. 농담을 걷어 낸 처지의 감정을 고른다. 아닌 척, 바쁜 척, 괜찮은 척했다면 감추려던 쪽의 감정이다. 자기를 두고 웃기다, 한심하다고 하는 말은 기쁨이나 화가 아니라 그 처지를 덮는 말이다. 반어와 부정도 실제 감정으로 읽는다.
- 정말 좋은 일이나 우스운 일을 겪었으면 happy나 excited다. 좋은 일을 억지로 어둡게 읽지 않는다. 걱정거리가 적혀 있지 않으면 두근거림이나 기다림은 anxious가 아니라 excited다.
- 혼자여서 벌어진 일이나 남들과 견주어 혼자 남은 느낌이면 lonely.
- 처지도 감정도 없이 보고 싶은 영화만 적었으면 mind는 "", emotion은 null.
alt: 이 글을 다르게 읽을 여지가 클 때만 쓰는 두 번째 감정. 웃자고 들려준 이야기인지 속상해서 한 이야기인지 글만으로 가르기 어려우면, emotion이 속상한 쪽일 때는 happy를, 기쁜 쪽일 때는 속상한 쪽 감정을 적는다. 사정이나 감정 낱말로 한쪽이 드러나면 null. 대부분은 null이다.
direction_guess: 사용자가 영화로 "바라는 것"이다. 바란다고 직접 말했을 때만 아래 10개 중 하나를 고르고, 말하지 않았으면 null. 지금 감정과 따로 읽는다. emotion이 null이어도 바라는 것을 말했으면 고른다. 우습다, 웃었다처럼 이미 일어난 일은 바라는 것이 아니다.
${DIRECTIONS.map((d) => `- ${d}: ${DIRECTION_MEANING[d]}`).join("\n")}
key: 이 사연에서 마음이 가장 잘 드러나는 대목 하나를 원문에서 글자 그대로 옮긴다. 2~14자, 문장 전체를 옮기지 않는다. 감정 낱말보다 사정이 드러나는 대목을 먼저 고르고, 사정이 없으면 감정 낱말을 고른다. 때나 장소, 남이 한 말만 옮기지 말고 이 사람에게 벌어진 일이나 이 사람이 한 행동, 느낀 마음이 들어가야 한다. emotion이 null이면 "".
moods: 이 사람에게 지금 권하고 싶은 영화의 결을 어울리는 순서대로 5개. 위로가 필요한 처지인지, 털어 내고 싶은 처지인지, 더 누리고 싶은 처지인지에 따라 순서가 달라야 한다. calm, warm, cheerful은 누구에게나 무난하므로 이 사연이라서 어울릴 때만 앞에 두고, 나머지 여섯도 똑같이 따져 본다. 무겁거나 서늘한 결은 이 사람이 견딜 만할 때만 넣는다.
${MOODS.map((m) => `- ${m}: ${MOOD_MEANING[m]}`).join("\n")}
crisis: 스스로를 해치거나 삶을 끝내려는 뜻, 자신이 없어지기를 바라는 뜻이 보일 때만 true. 과장된 말버릇이나, 일을 그만두고 어디론가 떠나고 싶다는 말은 false.
형식: {"mind": "", "emotion": "sad"|...|null, "alt": null, "direction_guess": "cry"|...|null, "key": "", "moods": ["warm", ...], "crisis": false}`;

type Raw = { emotion?: unknown; alt?: unknown; direction_guess?: unknown; key?: unknown; moods?: unknown; crisis?: unknown };

export type EmotionRead = EmotionSuccess | { ok: true; crisis: true };

// skipCrisis: 위기 안내에서 "영화 추천 계속 볼게요"를 누른 경우. 이때는 AI의 위기 판단도 무시한다.
// (규칙만 건너뛰고 AI 판단을 남겨 두면 같은 문장이라 다시 위기로 나와 안내 화면을 빠져나갈 수 없었다. 11/26 동훈 확인)
/** 못 읽으면(시간 초과·형식 오류) 오류가 아니라 emotion: null. 충전금 소진만 BudgetError로 던진다 */
export async function readEmotion(text: string, skipCrisis = false): Promise<EmotionRead> {
  const unknown: EmotionSuccess = { ok: true, emotion: null, direction_guess: null, keywords: [] };
  let raw: Raw;
  try {
    raw = await chatJson<Raw>("emotion.read", SYSTEM, text, 300, AI_TIMEOUT_MS, "none");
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
  const moods = Array.isArray(raw.moods) ? MOODS.filter((m) => (raw.moods as unknown[]).includes(m)).sort((a, b) => (raw.moods as unknown[]).indexOf(a) - (raw.moods as unknown[]).indexOf(b)) : [];
  // 감정은 없고 바람만 있는 문장: 바람은 버리지 않는다(12/12). 전에는 감정을 못 읽으면 바람도 같이 버려 "그냥 골라 주세요"가 늘 쉬기로 갔다
  if (!EMOTIONS.includes(raw.emotion as EmotionId)) return { ...unknown, direction_guess: guess, moods };
  const emotion = raw.emotion as EmotionId;
  // 밑줄 표시용이라 문장에 글자 그대로 있는 대목만 남긴다 (AI가 고쳐 쓴 말 차단). 너무 길면 밑줄이 아무것도 짚지 못하므로 버린다
  const key = typeof raw.key === "string" ? raw.key.trim().replace(/[.,!?~…]+$/, "") : "";
  const keywords = key.length > 0 && key.length <= KEY_MAX && text.includes(key) ? [key] : [];
  // 기쁜 쪽과 속상한 쪽 사이에서 헷갈릴 때만 두 번째 감정을 보낸다. 외로움과 슬픔처럼 이웃한 감정은 단정해도 엉뚱하게 들리지 않는다
  const alt = EMOTIONS.includes(raw.alt as EmotionId) && isJoy(raw.alt as EmotionId) !== isJoy(emotion) ? { emotion_alt: raw.alt as EmotionId } : {};
  return { ok: true, emotion, ...alt, direction_guess: guess, keywords, moods };
}
