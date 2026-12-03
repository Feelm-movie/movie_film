"use client";

import { DEVICE_PATTERN } from "@/types/api";

// 기기 키: 브라우저마다 처음 한 번 만드는 무작위 값. 서버가 감정·추천 호출 제한을 "기기당" 셀 때 쓴다 (types/api.ts DEVICE_HEADER).
// 이름·IP 같은 개인정보는 들어 있지 않고, 이 브라우저를 다시 알아보는 데만 쓴다.
// 시크릿 창이나 저장 공간을 지우면 새 키가 생기지만, 서버가 IP당 하루 상한도 같이 세서 그 이상은 못 쓴다.

const KEY = "feelm:device_id";
let memo: string | null = null; // 저장 공간이 막힌 환경에서는 이 창이 열려 있는 동안만 같은 값

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

export function deviceId(): string {
  if (memo) return memo;
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved && DEVICE_PATTERN.test(saved)) return (memo = saved);
    const id = makeId();
    window.localStorage.setItem(KEY, id);
    return (memo = id);
  } catch {
    return (memo = makeId());
  }
}
