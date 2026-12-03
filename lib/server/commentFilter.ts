import "server-only";
import { COMMENT_MAX, COMMENT_MIN, type CommentError } from "@/types/api";

// 한줄평 거르기 (docs/designs/comments-v1.md 3번). 규칙은 이 파일 한 곳에만 둔다.
// - 거절(다시 쓰게 함): 길이, 링크·연락처·메일
// - 숨겨 두기(held, 사람이 확인): 욕설·비하어, 스포일러 낌새
// - 나머지는 바로 보임
// 정규식은 사람이 읽고 고칠 수 있게 낱말 목록으로 둔다. 빠진 말이 보이면 여기에 더한다.

const LINK = /https?:\/\/|www\.|\.(com|net|kr|co|io|me|ly|gg)\b|open\.kakao|t\.me\//i;
const CONTACT = /\d{2,4}[-.\s]?\d{3,4}[-.\s]?\d{4}|[\w.+-]+@[\w-]+\.\w+|카톡|카카오톡|텔레|오픈채팅|디엠|dm\s|인스타\s*@/i;

const SWEAR = /씨발|시발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|좆|존나|개새|새끼|미친놈|미친년|닥쳐|꺼져|지랄|ㅈㄹ|염병|틀딱|한남|김치녀|급식충|애미|애비|느금|장애인/;
const SPOILER = /스포|결말|반전은|반전이|범인은|범인이|정체는|죽는다|죽어요|죽음으로|엔딩은|엔딩에서|쿠키는/;

export type Judged =
  | { kind: "reject"; error: Exclude<CommentError, "invalid_input" | "rate_limited"> }
  | { kind: "held"; body: string }
  | { kind: "shown"; body: string };

/** 앞뒤 빈칸을 지우고 줄바꿈·연속 빈칸을 한 칸으로 */
export function normalizeComment(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function judgeComment(raw: string): Judged {
  const body = normalizeComment(raw);
  if (body.length < COMMENT_MIN) return { kind: "reject", error: "too_short" };
  if (body.length > COMMENT_MAX) return { kind: "reject", error: "too_long" };
  if (LINK.test(body) || CONTACT.test(body)) return { kind: "reject", error: "not_allowed" };
  // 빈칸을 끼워 피하는 경우("씨 발")도 잡는다
  const packed = body.replace(/[\s.·,_-]/g, "");
  if (SWEAR.test(packed) || SPOILER.test(packed)) return { kind: "held", body };
  return { kind: "shown", body };
}
