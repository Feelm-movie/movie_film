"use client";

import { createPortal } from "react-dom";
import { Home } from "lucide-react";
import TypewriterIcon from "./TypewriterIcon";
import { copy } from "@/content/copy";
import "./tabbar.css";

// 아래 탭 바 (12/21 태오): 홈과 기록 두 칸. 폰에서는 화면 아래에 붙고, 웹(1024px~)에서는 오른쪽 위에 작은 묶음으로 온다.
// 추천을 받는 중(읽기, 방향 고르기, 고르는 과정)에는 보이지 않는다. 기록 화면(z 55) 위에 떠야 해서 body에 붙인다.
export type Tab = "home" | "journal";

export default function TabBar({
  tab,
  onChange,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
}) {
  // 내 OTT를 읽은 뒤(브라우저)에만 그려지므로 body가 항상 있다
  const t = copy.journal;
  const items = [
    { id: "home" as const, label: t.tabHome, Icon: Home },
    { id: "journal" as const, label: t.tabJournal, Icon: TypewriterIcon },
  ];
  return createPortal(
    <nav className="tabbar" aria-label={t.tabsLabel}>
      {items.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className="tabbar-item home-press"
          aria-current={tab === id ? "page" : undefined}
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
