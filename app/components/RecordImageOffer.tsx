"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { copy } from "@/content/copy";
import type { JournalPage } from "@/lib/client/journal";
import { recordImages } from "@/lib/client/recordImage";

const TYPED_MS = 1700; // 종이에 글자가 다 찍힐 때까지(journal.css의 jr-type). 찍히는 동안 카드가 눈을 뺏지 않게 한다
const j = copy.journal;

// 글을 막 찍은 뒤에 한 번 올라오는 카드 (12/26 태오): 다 만들어진 기록 이미지를 작게 보여 주고 저장으로 잇는다.
// 이미지를 못 만들면 아무것도 띄우지 않는다. 종이의 "이미지로 저장"에서 다시 해 볼 수 있다
export default function RecordImageOffer({
  page,
  onOpen,
  onClose,
}: {
  /** 막 찍은 장. null이면 내려간다 */
  page: JournalPage | null;
  onOpen: () => void;
  onClose: () => void;
}) {
  // 내려가는 동안에도 그림이 남아 있게 마지막 것을 들고 있는다
  const [ready, setReady] = useState<{ page: JournalPage; url: string } | null>(
    null,
  );
  useEffect(() => {
    if (!page) return;
    let alive = true;
    Promise.all([
      recordImages(page),
      new Promise((r) => window.setTimeout(r, TYPED_MS)),
    ])
      .then(([made]) => {
        if (alive) setReady({ page, url: URL.createObjectURL(made.files[0]) });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [page]);
  useEffect(() => {
    if (!ready) return;
    return () => URL.revokeObjectURL(ready.url);
  }, [ready]);

  const open = page !== null && ready?.page === page;
  return (
    <section
      className="jr-offer"
      aria-label={j.imageTitle}
      data-open={open || undefined}
      inert={!open}
    >
      {ready && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ready.url} alt="" width={54} height={96} draggable={false} />
      )}
      <div className="jr-offer-text">
        <p>{j.imageOffer}</p>
        <button type="button" className="jr-offer-go home-press" onClick={onOpen}>
          {j.image}
        </button>
      </div>
      <button
        type="button"
        className="jr-offer-close home-press"
        aria-label={j.imageClose}
        onClick={onClose}
      >
        <X size={18} aria-hidden />
      </button>
    </section>
  );
}
