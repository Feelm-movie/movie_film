import "server-only";
import { copy } from "@/content/copy";
import { EMOTION_DIRECTIONS, type DirectionId, type EmotionId } from "@/types/api";

// 사용자가 방향 화면에서 실제로 본 말(칩 문구)을 AI에게 그대로 알려 준다 (12/9 태오).
// 왜: "아무 생각 없이 쉬고 싶어요"를 골랐는데 고른 이유가 "편하게 웃으며 볼 수 있어요"로 나왔다. 옆 칩("웃고 싶어요")의 말이다.
//     칩을 고른다는 건 "내 선택이 결과를 바꾼다"는 약속이라, 고르지 않은 칩의 말로 답하면 추천 전체를 못 믿게 된다.
// 한 방향만 고치지 않고 감정 × 방향 모든 조합에 같은 규칙을 쓴다:
//  - 같은 방향 ID라도 감정마다 칩 문구가 다르다(comfort: 슬픔 "위로받고 싶어요" / 불안 "마음을 가라앉히고 싶어요").
//    그래서 방향 ID가 아니라 그 감정 화면에 보인 문구를 쓴다. 화면 문구를 바꾸면 여기도 같이 바뀐다.
//  - 함께 보였지만 고르지 않은 칩도 알려 준다. AI가 섞어 쓰는 말은 대개 바로 옆 칩의 말이다.
const labelOf = (emotion: EmotionId, direction: DirectionId): string =>
  (copy.direction.labels[emotion] as Partial<Record<DirectionId, string>>)[direction] ?? copy.direction.anyLabels[direction];

export type Wish = { chosen: string; others: string[] };

/** 그 감정의 방향 화면에서 고른 칩 문구와, 함께 보였지만 고르지 않은 칩 문구 */
export function wishFor(emotion: EmotionId, direction: DirectionId): Wish {
  return {
    chosen: labelOf(emotion, direction),
    others: EMOTION_DIRECTIONS[emotion].options.filter((d) => d !== direction).map((d) => labelOf(emotion, d)),
  };
}

/** AI에게 주는 사용자 메시지에 붙이는 줄 */
export function wishLines(emotion: EmotionId, direction: DirectionId): string {
  const w = wishFor(emotion, direction);
  return `\n사용자가 고른 말: "${w.chosen}"${w.others.length ? `\n함께 보였지만 고르지 않은 말: ${w.others.map((o) => `"${o}"`).join(", ")}` : ""}`;
}

// 지시문에 넣는 규칙. 특정 방향의 예시는 넣지 않는다: 예시를 넣으면 AI가 그 말을 따라 쓴다
// (예전 예시 "편하게 웃을 수 있는 영화"가 어떤 방향을 골라도 지시문에 들어가 있었다).
export const WISH_RULE = `pick_reason과 message는 "사용자가 고른 말"에 답하는 글이다. 이 영화가 그 바람을 어떻게 채워 주는지를 쓴다.
"함께 보였지만 고르지 않은 말"의 표현으로 쓰지 않는다. 영화에 그런 면이 있어도 고른 말 쪽에서 본 좋은 점을 쓴다.`;
export const WISH_RANK_RULE = `"사용자가 고른 말"에 가장 잘 맞는 영화를 1위로 둔다. 고르지 않은 말에 더 어울리는 영화는 뒤에 둔다.`;
