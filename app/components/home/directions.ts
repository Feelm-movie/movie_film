import { copy } from "@/content/copy";
import {
  EMOTION_DIRECTIONS,
  UNKNOWN_DIRECTIONS,
  directionOptions,
  type DirectionId,
  type EmotionId,
  type MoodId,
} from "@/types/api";

// 읽은 감정에 어떤 방향 칩을 어떤 문구로 보여 줄지 정하는 규칙 (화면은 AskStep.tsx)

// 서버가 읽은 감정. guess = AI가 문장에서 짐작한 방향(칩을 미리 강조), keywords = 사연의 핵심 대목(밑줄), moods = 사연에 어울리는 결의 순서
// unknown: 감정을 못 읽었을 때(태오 시안 11/30). 감정을 되묻지 않고 어느 감정에도 통하는 방향 칩 넷을 바로 보여 준다.
// 이때 emotion은 자리만 채운 값이고, 실제로 보내는 감정은 고른 방향에 맞춰 UNKNOWN_EMOTION_OF에서 정한다
export type Read = {
  emotion: EmotionId;
  guess: DirectionId | null;
  keywords: string[];
  moods?: MoodId[];
  unknown?: boolean;
};
// 서버는 감정과 방향을 같이 받는다. 감정 없이 방향만 고른 사람에게는 그 방향을 가진 감정 중 가장 무난한 쪽을 쓴다(시안의 UNKNOWN_LINEUP과 같다)
export const UNKNOWN_EMOTION_OF: Partial<Record<DirectionId, EmotionId>> = {
  rest: "tired",
  laugh: "tired",
  thrill: "listless",
  energy: "tired",
};
// 문장에서 읽은 바람(guess)이 그 감정의 칩 목록에 없으면 맨 앞에 칩을 하나 더한다(설계 v2: "외로운데 힘 나는 영화"에 힘 얻기 칩이 없던 문제)
export const directionsOf = (r: Read): DirectionId[] => {
  const options = directionOptions(r.emotion, !r.unknown);
  return r.guess && !options.includes(r.guess)
    ? [r.guess, ...options]
    : options;
};
export const defaultOf = (r: Read) =>
  r.unknown ? UNKNOWN_DIRECTIONS[0] : EMOTION_DIRECTIONS[r.emotion].default;
export const labelOf = (r: Read, dir: DirectionId) =>
  r.unknown
    ? ((copy.direction.unknownLabels as Partial<Record<DirectionId, string>>)[
        dir
      ] ?? copy.direction.anyLabels[dir])
    : ((
        copy.direction.labels[r.emotion] as Partial<Record<DirectionId, string>>
      )[dir] ?? copy.direction.anyLabels[dir]);
// emotionRead: false = 감정을 못 읽어 emotion이 자리만 채운 값. 서버에 그대로 알려, 건네는 말이 감정을 단정하지 않게 한다(12/12)
// skipped: true = "그냥 골라 주세요"로 정해진 방향. 서버에 알려, 건네는 말이 사용자가 그 방향을 고른 것처럼 말하지 않게 한다(12/12)
export type Choice = {
  emotion: EmotionId;
  direction: DirectionId;
  emotionRead?: false;
  skipped?: true;
  mood?: MoodId; // 방향을 고른 뒤 한 번 더 물어 고른 영화의 결(12/23). 알아서 골라 주세요면 없다
};
