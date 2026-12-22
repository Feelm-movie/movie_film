"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { copy } from "@/content/copy";
import { track } from "@/lib/client/analytics";
import { haptic } from "@/lib/client/haptic";
import { isTypewriterLocked, type TypewriterId } from "@/lib/client/typewriter";

const j = copy.journal;

/**
 * 살펴보기 아래 버튼. 무료 타자기는 "이 타자기로 쓰기", 잠긴 타자기는 잠금 버튼이다(12/21 태오).
 * 잠긴 타자기도 꺼내 돌려 보고 소리를 들어 볼 수는 있다. 버튼을 누르면 열고 싶어 한다는 신호를 GA로 남긴다(수익 판단의 근거)
 */
export default function TypewriterCta({
  id,
  onPick,
}: {
  id: TypewriterId;
  onPick: () => void;
}) {
  // 다른 타자기로 바뀌면 부르는 쪽이 key로 새로 그린다(한 줄 안내가 처음 상태로 돌아간다)
  const [asked, setAsked] = useState(false);

  if (!isTypewriterLocked(id))
    return (
      <button
        type="button"
        className="tp-cta home-press"
        onClick={() => {
          haptic("confirm");
          onPick();
        }}
      >
        {j.pick}
      </button>
    );
  return (
    <>
      <button
        type="button"
        className="tp-cta tp-cta-locked home-press"
        onClick={() => {
          haptic("warn");
          if (!asked) track("typewriter_unlock_tap", { typewriter: id });
          setAsked(true);
        }}
      >
        <Lock size={16} strokeWidth={2.2} aria-hidden />
        {j.locked}
      </button>
      <p className="tp-lock-note" role="status">
        {asked ? j.lockedAsked : j.lockedHint}
      </p>
    </>
  );
}
