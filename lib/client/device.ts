"use client";

import { DEVICE_PATTERN } from "@/types/api";
import { initToss, tossDeviceKey } from "./toss";

// 기기 키: 브라우저마다 처음 한 번 만드는 무작위 값. 서버가 감정·추천 호출 제한을 "기기당" 셀 때 쓴다 (types/api.ts DEVICE_HEADER).
// 이름·IP 같은 개인정보는 들어 있지 않고, 이 브라우저를 다시 알아보는 데만 쓴다.
// 시크릿 창이나 저장 공간을 지우면 새 키가 생기지만, 서버가 IP당 하루 상한도 같이 세서 그 이상은 못 쓴다.
// 토스 미니앱에서는 토스가 주는 익명 키를 줄인 값을 먼저 쓴다(lib/client/toss.ts). 못 받으면 아래 무작위 값으로 돌아간다.

const KEY = "feelm:device_id";
let memo: string | null = null; // 저장 공간이 막힌 환경에서는 이 창이 열려 있는 동안만 같은 값

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

export function deviceId(): string {
  if (memo) return memo;
  const toss = tossDeviceKey();
  if (toss) return (memo = toss);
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

/**
 * 서버에 보낼 기기 키. 토스에서는 익명 키를 받을 때까지(최대 2초) 기다린 뒤 읽는다.
 * 그래야 첫 요청이 나가면서 무작위 값이 먼저 정해져 버리지 않는다. 웹에서는 기다리지 않고 deviceId()와 같다.
 */
export async function deviceIdReady(): Promise<string> {
  await initToss();
  return deviceId();
}
