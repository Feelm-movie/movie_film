import "server-only";
import { copy } from "@/content/copy";
import { directionOptions, type DirectionId, type EmotionId } from "@/types/api";

// 사용자가 방향 화면에서 실제로 본 말(칩 문구)을 AI에게 그대로 알려 준다 (12/9 태오).
// 왜: "아무 생각 없이 쉬고 싶어요"를 골랐는데 고른 이유가 "편하게 웃으며 볼 수 있어요"로 나왔다. 옆 칩("웃고 싶어요")의 말이다.
//     칩을 고른다는 건 "내 선택이 결과를 바꾼다"는 약속이라, 고르지 않은 칩의 말로 답하면 추천 전체를 못 믿게 된다.
// 한 방향만 고치지 않고 감정 × 방향 모든 조합에 같은 규칙을 쓴다:
//  - 같은 방향 ID라도 감정마다 칩 문구가 다르다(comfort: 슬픔 "위로받고 싶어요" / 불안 "마음을 가라앉히고 싶어요").
//    그래서 방향 ID가 아니라 그 감정 화면에 보인 문구를 쓴다. 화면 문구를 바꾸면 여기도 같이 바뀐다.
//  - 함께 보였지만 고르지 않은 칩도 알려 준다. AI가 섞어 쓰는 말은 대개 바로 옆 칩의 말이다.
//  - 감정을 못 읽었으면(read=false) 화면은 감정별 칩이 아니라 공통 칩 넷을 보여 준다. 그때 본 문구를 쓴다(12/12).
const labelOf = (emotion: EmotionId, direction: DirectionId, read: boolean): string =>
  ((read ? copy.direction.labels[emotion] : copy.direction.unknownLabels) as Partial<Record<DirectionId, string>>)[direction] ?? copy.direction.anyLabels[direction];

export type Wish = { chosen: string; others: string[] };

/** 그 감정의 방향 화면에서 고른 칩 문구와, 함께 보였지만 고르지 않은 칩 문구 */
export function wishFor(emotion: EmotionId, direction: DirectionId, read = true): Wish {
  return {
    chosen: labelOf(emotion, direction, read),
    others: directionOptions(emotion, read).filter((d) => d !== direction).map((d) => labelOf(emotion, d, read)),
  };
}

/** AI에게 주는 사용자 메시지에 붙이는 줄 */
// skipped = "그냥 골라 주세요"를 누른 요청. 방향은 화면이 대신 정한 것이라 "사용자가 고른 말"이라고 알려 주면 안 된다(12/12 태오:
// 건너뛰었는데 "웃고 싶은 마음에 딱 맞는…"이 나왔다). 고를 때의 기준으로만 알려 준다.
export function wishLines(emotion: EmotionId, direction: DirectionId, read = true, skipped = false): string {
  const w = wishFor(emotion, direction, read);
  if (skipped) return `\n사용자는 바라는 것을 고르지 않고 "${copy.direction.skip}"를 눌렀다.\n(고르는 기준, 사용자가 한 말이 아니다) 대신 정한 방향: "${w.chosen}"`;
  return `\n사용자가 고른 말: "${w.chosen}"${w.others.length ? `\n함께 보였지만 고르지 않은 말: ${w.others.map((o) => `"${o}"`).join(", ")}` : ""}`;
}

// 지시문에 넣는 규칙. 특정 방향의 예시는 넣지 않는다: 예시를 넣으면 AI가 그 말을 따라 쓴다
// (예전 예시 "편하게 웃을 수 있는 영화"가 어떤 방향을 골라도 지시문에 들어가 있었다).
export const WISH_RULE = `pick_reason과 message는 "사용자가 고른 말"에 답하는 글이다. 이 영화가 그 바람을 어떻게 채워 주는지를 쓴다.
"함께 보였지만 고르지 않은 말"의 표현으로 쓰지 않는다. 영화에 그런 면이 있어도 고른 말 쪽에서 본 좋은 점을 쓴다.`;
export const WISH_RANK_RULE = `"사용자가 고른 말"에 가장 잘 맞는 영화를 1위로 둔다. 고르지 않은 말에 더 어울리는 영화는 뒤에 둔다.`;

// 감정을 못 읽은 요청(emotion_read=false)에서 AI에게 감정 자리에 적어 주는 말과, 그때 지킬 규칙 (12/12 태오).
// 왜: 화면이 자리만 채운 감정(지침)을 AI가 진짜로 읽어 "많이 지치셨겠어요"라고 했다. 사용자는 "가볍게 볼 거예요"라고만 했다.
//     하지 않은 말을 들으면 "내 말을 안 듣는다"고 느낀다. 감정을 모르면 모르는 채로 두고, 고른 말에만 답한다.
// 규칙에 감정 낱말 예시는 넣지 않는다(위 WISH_RULE과 같은 이유: 예시를 AI가 따라 쓴다).
export const NO_EMOTION = "드러나지 않음";
export const NO_EMOTION_RULE = `사용자의 감정이 "${NO_EMOTION}"이면 사용자는 기분을 말하지 않았다. 이때는 사용자의 기분이나 상태를 짐작해 말하지 않는다. message는 공감하는 말 대신 사용자가 고른 말에 답하는 한마디로 시작한다(고른 말이 없으면 아래 규칙을 따른다).`;
// "그냥 골라 주세요"를 누른 요청에서 지킬 규칙. 규칙에 말투 예시는 넣지 않는다(예시를 AI가 따라 써서 매번 같은 말이 된다)
export const SKIP_RULE = `사용자가 "${copy.direction.skip}"를 눌렀다고 적혀 있으면 사용자는 바라는 것을 말하지 않았다. 이때 "대신 정한 방향"은 고르는 기준일 뿐이다. message와 pick_reason에서 사용자가 그것을 바란다고 말하지 않는다. message는 맡겨 준 사용자를 위해 대신 골라 봤다는 뜻이 드러나게 건네고, pick_reason은 이 영화가 어떤 영화인지를 쓴다.`;
