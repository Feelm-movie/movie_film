"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Home } from "lucide-react";
import TypewriterIcon from "./TypewriterIcon";
import { copy } from "@/content/copy";
import { showTabBar, watchTabBar } from "@/lib/client/tabbarHide";
import "./tabbar.css";

// 탭 바 (12/21 태오): 홈과 기록 두 칸. 폰(12/22)과 아이패드(12/26)에서는 화면 아래 가운데에 알약 모양으로 뜨고, PC(1024px~, 마우스)에서는 오른쪽 위에 작은 묶음으로 온다.
// 읽는 화면에서는 내려가는 동안 숨고, 되돌리면 나온다(lib/client/tabbarHide.ts).
// 추천을 받는 중(읽기, 방향 고르기, 고르는 과정)에는 보이지 않는다. 기록 화면(z 55) 위에 떠야 해서 body에 붙인다.
// 사라질 때도 모션이 있다: show가 꺼지면 닫힘 모션(tabbar-out)을 끝낸 뒤에 화면에서 뺀다.
export type Tab = "home" | "journal";

export default function TabBar({
  show,
  tab,
  onChange,
}: {
  show: boolean;
  tab: Tab;
  onChange: (tab: Tab) => void;
}) {
  // present: 화면에 그려져 있는가. show가 켜지면 바로 켜고, 꺼지면 닫힘 모션이 끝난 뒤에 끈다
  const [present, setPresent] = useState(show);
  if (show && !present) setPresent(true);
  const closing = present && !show;
  useEffect(() => watchTabBar(), []);
  // 화면이 바뀌면 숨어 있던 탭 바를 꺼내 둔다
  useEffect(() => showTabBar(), [show, tab]);
  // show는 내 OTT를 읽은 뒤(브라우저)에만 켜지므로, 그려질 때는 body가 항상 있다
  if (!present) return null;
  const t = copy.journal;
  const items = [
    { id: "home" as const, label: t.tabHome, Icon: Home },
    { id: "journal" as const, label: t.tabJournal, Icon: TypewriterIcon },
  ];
  return createPortal(
    <nav
      className={closing ? "tabbar tabbar-out" : "tabbar"}
      aria-label={t.tabsLabel}
      aria-hidden={closing || undefined}
      data-tab={tab}
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) setPresent(false);
      }}
    >
      {items.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className="tabbar-item home-press"
          aria-current={tab === id ? "page" : undefined}
          tabIndex={closing ? -1 : undefined}
          onClick={() => onChange(id)}
        >
          <Icon size={22} aria-hidden />
          <span>{label}</span>
        </button>
      ))}
    </nav>,
    document.body,
  );
}
