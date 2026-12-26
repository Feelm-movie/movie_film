"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal, flushSync } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Volume2,
  VolumeX,
} from "lucide-react";
import { copy } from "@/content/copy";
import { track } from "@/lib/client/analytics";
import { exportTextFile } from "@/lib/client/exportFile";
import { haptic } from "@/lib/client/haptic";
import { sendComment } from "@/lib/client/api";
import { COMMENT_MAX, COMMENT_MIN, type CommentMood } from "@/types/api";
import {
  DRAWER_SHOWN,
  addShared,
  addToDrawer,
  hidePoster,
  loadHidden,
  loadDrawer,
  loadShared,
  mergeDrawer,
  removeFromDrawer,
  type DrawerMovie,
} from "@/lib/client/drawer";
import {
  NOTE_COUNT_FROM,
  deletePages,
  inkSpot,
  NOTE_MAX,
  draftDays,
  loadDrafts,
  loadJournal,
  saveDraft,
  pageOfMovie,
  paperDate,
  writeNote,
  writeResult,
  type JournalPage,
  exportJournal,
  importJournal,
  keepJournal,
} from "@/lib/client/journal";
import { tmdbImage } from "@/lib/client/tmdb";
import { todayKey } from "@/lib/client/today";
import {
  SHELF_FAVORITES,
  TYPEWRITERS,
  loadTypewriter,
  saveTypewriter,
  FIRST_TYPEWRITER,
  typewriterImage,
  typewriterGuide,
  typewriterPlaten,
  typewriterSound,
  type TypewriterId,
} from "@/lib/client/typewriter";
import {
  loadTypeSoundOn,
  playTypeSound,
  prepareTypeSound,
  saveTypeSoundOn,
  typeSoundFor,
} from "@/lib/client/typeSound";
import { playPaperSound, preparePaperSound } from "@/lib/client/paperSound";
import {
  calm,
  loadArchiveView,
  movePosters,
  saveArchiveView,
  type ArchiveView,
} from "@/lib/client/archiveView";
import EraseAsk from "./EraseAsk";
import RecordImageDialog, { type ImageFrom } from "./RecordImageDialog";
import RecordImageOffer from "./RecordImageOffer";
import JournalArchive from "./JournalArchive";
import TypeSheet from "./TypeSheet";
import ShelfScene, { type ShelfPoster } from "./ShelfScene";
import TypewriterPick from "./TypewriterPick";
import "@/app/fonts/record/record.css"; // 기록 글씨
import "./journal.css";
import { isPadLandscape } from "@/lib/client/padLandscape";
import { hideTabBar, showTabBar } from "@/lib/client/tabbarHide";

/** 그 장을 제자리에 세우는 스크롤 위치. 한 장씩 볼 때는 화면 가운데, 두 장을 펼친 화면(journal.css의 scroll-padding)에서는 오른쪽 자리다 */
const slotLeft = (r: HTMLElement, el: HTMLElement) => {
  const from = parseFloat(getComputedStyle(r).scrollPaddingLeft);
  return Number.isFinite(from) && from > 0
    ? el.offsetLeft - from
    : el.offsetLeft - (r.clientWidth - el.offsetWidth) / 2;
};

// 기록 (12/21 태오, Platen 참고): 날짜마다 종이 한 장을 옆으로 넘겨 본다.
// 기록은 영화 리뷰(만족도 카드, 한줄평)와 별개다: 리뷰는 서버로 가서 다른 사람에게 보이고, 기록은 이 기기에만 남는 내 글이다 (12/21 태오).
// 종이가 화면에 들어오면 글자가 타자기로 찍히듯 한 줄씩 나타난다. 감상은 종이 위에서 바로 쓰고 "종이에 찍기"로 남긴다.
// paper: 종이 모양. 나중에 판매할 기록 모델링을 여기로 바꿔 끼운다(journal.css의 [data-paper]). 지금은 기본 종이 하나다.
// 처음 들어오면 타자기를 고른다(TypewriterPick: 등장 → 진열 → 고르기). 고른 뒤에는 열자마자 오늘 종이에 바로 친다(Platen처럼). 오늘 장은 추천을 받지 않은 날에도 있다.
// 열림 0.5초, 닫힘 0.22초(태오 규칙: 닫힘도 모션, 열림보다 짧게).
const j = copy.journal;
const LEAVE = 220;
// 작은 화면에서는 안내가 타자기 아래에 가려지므로, 나타날 때 한 번 보이는 데까지 종이를 내린다
const intoView = (e: HTMLElement | null) =>
  e?.scrollIntoView({ block: "nearest" });
const line = (n: number) => ({ "--n": n }) as CSSProperties;

export default function Journal({
  onClose,
  paper = "plain",
}: {
  onClose: () => void;
  paper?: string;
}) {
  const [today] = useState(() => todayKey());
  const [saved, setPages] = useState<JournalPage[]>(() => loadJournal());
  // 다 찍지 않은 글: 다른 장을 고치러 가거나, 새로고침되거나, 앱이 꺼져도 잃지 않게 장마다 이 기기에 적어 둔다(12/26)
  const [kept] = useState(loadDrafts);
  const drafts = useRef(kept);
  const keepDraft = (id: string, text: string) => {
    const at = saveDraft(id, text);
    const has = !!text.trim();
    if (has) drafts.current[id] = { text, at };
    else delete drafts.current[id];
    setDraftIds((ids) =>
      ids.includes(id) === has
        ? ids
        : has
          ? [...ids, id]
          : ids.filter((x) => x !== id),
    );
  };
  const [draftIds, setDraftIds] = useState(() => Object.keys(kept)); // "쓰던 글 이어 쓰기"로 보일 장
  // 오늘 장은 아직 아무것도 안 쓴 날에도 빈 종이로 보인다(저장은 글을 찍을 때 한다). 쓰던 글만 남은 지난 날도 같다
  const [lateDays] = useState(() => draftDays(kept, saved));
  const blankDays = [
    ...lateDays.filter((d) => !saved.some((p) => p.id === d)),
    ...(lateDays.includes(today) || saved.some((p) => p.day === today)
      ? []
      : [today]),
  ];
  const pages = blankDays.length
    ? [
        ...saved,
        ...blankDays.map((day) => ({
          id: day,
          day,
          mood: "",
          movie: null,
          after: null,
          note: "",
          at: 0,
        })),
      ].sort((a, b) => a.day.localeCompare(b.day))
    : saved;
  const [drawer, setDrawer] = useState<DrawerMovie[]>(() => loadDrawer());
  const [typewriter, setTypewriter] = useState<TypewriterId | null>(() =>
    loadTypewriter(),
  );
  const [stage, setStage] = useState<"intro" | "shelf" | "write" | "archive">(
    "intro",
  );
  // 측정: 기록 탭에 얼마나 들어오고 얼마나 머무는지만 본다(쓴 글은 보내지 않는다)
  const visit = useRef({ picked: false, wrote: false });
  useEffect(() => {
    const t0 = Date.now();
    let sent = false;
    track("journal_open", {
      first_visit: loadTypewriter() === null,
      page_count: loadJournal().length,
      typewriter: loadTypewriter() ?? "none",
    });
    const leave = () => {
      const dwell = Math.round((Date.now() - t0) / 1000);
      if (sent || Date.now() - t0 < 300) return; // 개발 모드의 두 번 그리기는 세지 않는다
      sent = true;
      track("journal_leave", { dwell_sec: dwell, ...visit.current });
    };
    // 화면을 꺼도(다른 앱으로 가도) 머문 시간이 남게 한다
    const onHide = () => document.visibilityState === "hidden" && leave();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      leave();
    };
  }, []);
  // 기록 보관: 파일로 내보내고 가져온다(파일은 이 기기에만 생기고 어디로도 보내지 않는다)
  const [backup, setBackup] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const exportFile = async () => {
    const text = exportJournal(drawer);
    if (!text) return;
    haptic("tap");
    const done = await exportTextFile(text, `feelm-journal-${today}`);
    if (done === "cancelled") return;
    setBackup(done === "shared" ? j.exportShared : j.exported);
    track("journal_export");
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const done =
      file.size < 5_000_000 ? importJournal(await file.text()) : null;
    if (!done) return setBackup(j.importFailed);
    if (!done.saved) return setBackup(j.saveFailed);
    setPages(done.pages);
    setDrawer(mergeDrawer(done.drawer));
    setBackup(j.imported(done.added));
    track("journal_import", { added: done.added });
  };
  // 관람평: 기록과 따로 적은 한 줄만, 사용자가 올리기를 누를 때만 그 영화의 한줄평으로 보낸다.
  // 기록과 기분 한 줄은 보내지 않는다. GA에는 결과만 보낸다
  const [shared, setShared] = useState<number[]>(() => loadShared());
  const [sharing, setSharing] = useState<{
    day: string;
    text: string;
    mood: CommentMood | null;
    busy: boolean;
  } | null>(null);
  const [shareNote, setShareNote] = useState("");
  const openShare = (p: JournalPage) => {
    setShareNote("");
    // 기록에서 가져오지 않는다. 빈 칸에서 영화 이야기만 새로 적는다
    setSharing({
      day: p.id,
      text: "",
      mood: p.after,
      busy: false,
    });
  };
  const sendShare = async (p: JournalPage) => {
    if (!sharing || !sharing.mood || !p.movie || sharing.busy) return;
    const movie = p.movie;
    setSharing({ ...sharing, busy: true });
    setShareNote("");
    const r = await sendComment({
      movie_id: movie.id,
      mood: sharing.mood,
      body: sharing.text.trim(),
    });
    track("review_comment_submit", {
      movie_id: movie.id,
      after_mood: sharing.mood,
      result: r.ok ? r.status : "rejected",
      source: "journal",
    });
    if (!r.ok) {
      setSharing((s) => s && { ...s, busy: false });
      return setShareNote(copy.review.commentError[r.error]);
    }
    setShared(addShared(movie.id));
    setDrawer(addToDrawer(movie)); // 관람평을 올린 영화는 본 영화다
    setShareNote(
      r.status === "held" ? copy.review.commentHeld : copy.review.commentShown,
    );
    setSharing(null);
  };
  const picked = (id: TypewriterId) => {
    track("typewriter_pick", {
      typewriter: id,
      first_pick: typewriter === null,
    });
    visit.current.picked = true;
  };
  // 3D를 그릴 수 없는 기기에서는 그림으로 된 책장을 쓴다
  const [no3d, setNo3d] = useState(false);
  // 폰이 메모리를 아끼려고 3D 화면을 거둬 가면 까만 화면만 남는다. 같은 3D 장면을 새로 만들어 되살린다(12/26).
  // 화면이 꺼져 있으면 돌아왔을 때 만들고, 짧은 사이에 거듭 끊기는 기기에서만 그림 책장으로 바꾼다
  const [sceneNo, setSceneNo] = useState(0);
  const losses = useRef<number[]>([]);
  const waiting = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      if (waiting.current)
        document.removeEventListener("visibilitychange", waiting.current);
    },
    [],
  );
  const reviveScene = () => {
    const now = Date.now();
    losses.current = [...losses.current.filter((t) => now - t < 30_000), now];
    if (losses.current.length > 2) return setNo3d(true);
    if (!document.hidden) return setSceneNo((n) => n + 1);
    if (waiting.current) return;
    const back = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", back);
      waiting.current = null;
      setSceneNo((n) => n + 1);
    };
    waiting.current = back;
    document.addEventListener("visibilitychange", back);
  };
  // 기록에 들어올 때마다 책장부터 본다: 타자기를 꺼내 들어야 쓰기가 시작된다(이미 고른 사람도 같다. 쓰던 타자기를 다시 집거나 다른 것으로 바꾼다)
  // 열자마자 쓸 장: 맨 뒤(가장 최근) 장이 오늘 것이고 글이 비어 있을 때. 방금 보기로 한 영화의 새 장도 여기에 든다
  const lastPage = pages[pages.length - 1];
  const todayEmpty = lastPage.day === today && !lastPage.note;
  const [closing, setClosing] = useState(false);
  const [active, setActive] = useState(Math.max(0, pages.length - 1));
  // 쓰는 중인 날짜. 타자기를 이미 골랐고 오늘 글이 비어 있으면 열자마자 오늘 종이에 친다
  const [writing, setWriting] = useState<string | null>(() =>
    loadTypewriter() && todayEmpty ? lastPage.id : null,
  );
  const [draft, setDraft] = useState("");
  const [unsaved, setUnsaved] = useState(false); // 이 기기에 저장하지 못했을 때
  // 타자 소리: 고른 타자기의 소리 세트로 친다. 끄면 이 기기에 기억한다
  const [soundOn, setSoundOn] = useState(() => loadTypeSoundOn());
  const soundSet = typewriterSound(typewriter);
  const type = (next: string) => {
    const kind = typeSoundFor(draft, next, NOTE_MAX);
    if (soundOn && kind) playTypeSound(soundSet, kind);
    // 글자마다 짧게, 줄바꿈과 끝 종은 조금 길게 손에 남긴다(모바일)
    if (kind)
      haptic(kind === "return" || kind === "bell" ? "confirm" : "tick", {
        typing: true,
      });
    setDraft(next);
    if (writing) keepDraft(writing, next);
  };
  const [typedAt, setTypedAt] = useState<Record<string, number>>({}); // 날짜별로 다시 찍을 때 key를 바꾼다
  const rail = useRef<HTMLDivElement>(null);

  // 책장에서 "기록하러 가기"로 넘어올 때 펼칠 장(없으면 가장 최근 장)
  const jump = useRef<string | null>(null);
  useEffect(() => {
    // 처음 열면 가장 최근 장(오른쪽 끝)에서 시작한다
    const r = rail.current;
    if (!r) return;
    const at = jump.current
      ? pages.findIndex((p) => p.id === jump.current)
      : -1;
    jump.current = null;
    const slot = at >= 0 ? (r.children[at] as HTMLElement | undefined) : null;
    if (!slot) return void (r.scrollLeft = r.scrollWidth);
    r.scrollLeft = slotLeft(r, slot);
    setActive(at);
    // 관람평을 적으러 왔으면 적는 칸이 보이게 종이를 내린다
    const paper = slot.querySelector<HTMLElement>(".jr-paper");
    const box = paper?.querySelector<HTMLElement>(".jr-share-box");
    if (paper && box)
      paper.scrollTop +=
        box.getBoundingClientRect().top - paper.getBoundingClientRect().top - 24;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 단계가 바뀔 때만 자리를 잡는다
  }, [stage]);

  // 종이 소리는 보관함으로 갈 수 있는 화면에 들어왔을 때 미리 받는다
  useEffect(() => {
    if (soundOn && stage !== "intro") preparePaperSound();
  }, [soundOn, stage]);

  // 보관함: 글을 남긴 장만 모아 본다. 책장의 서랍이나 뒤집은 포스터에서 들어온다
  const written = saved.filter((p) => p.note);
  const [archiveAt, setArchiveAt] = useState<string | null>(null);
  const [archiveLeaving, setArchiveLeaving] = useState(false);
  const [archiveView, setArchiveView] = useState<ArchiveView>(loadArchiveView);
  // 쓰던 종이에서 넘어왔으면 그 장의 id. 뒤로 가면 책장이 아니라 그 종이로 돌아간다(12/24 태오)
  const [paperFrom, setPaperFrom] = useState<string | null>(null);
  const [paperLeaving, setPaperLeaving] = useState(false);
  const [still, setStill] = useState<string | null>(null); // 돌아온 종이는 글자를 다시 찍지 않는다
  const openArchive = written.length
    ? (id?: string) => {
        setWriting(null);
        setPaperFrom(null);
        setArchiveAt(id ?? null);
        playPaperSound("riffle");
        setStage("archive");
      }
    : undefined;
  // 적던 글(writing, draft)은 그대로 두고 보관함만 다녀온다
  const paperToArchive = () => {
    if (paperLeaving) return;
    haptic("tap");
    playPaperSound("riffle");
    setPaperLeaving(true);
    window.setTimeout(() => {
      setPaperLeaving(false);
      setPaperFrom(pages[active]?.id ?? lastPage.id);
      setArchiveAt(null);
      setStage("archive");
    }, 120);
  };
  const leaveArchive = () => {
    if (archiveLeaving) return;
    haptic("tap");
    playPaperSound("close");
    setArchiveLeaving(true);
    window.setTimeout(() => {
      setArchiveLeaving(false);
      if (paperFrom) {
        jump.current = paperFrom;
        setStill(paperFrom);
      }
      setStage(paperFrom ? "write" : "shelf");
      setPaperFrom(null);
    }, 160);
  };
  const showArchiveAs = (view: ArchiveView) => {
    if (view === archiveView) return;
    haptic("tap");
    playPaperSound("shuffle");
    saveArchiveView(view);
    // 포스터가 사라졌다 나타나지 않고 새 자리로 옮겨 간다
    movePosters(document.querySelector<HTMLElement>(".ja"), () =>
      flushSync(() => setArchiveView(view)),
    );
  };
  // 보관함에서 원래 종이로 간다. 누른 그 순간에 바로 바꿔야 폰 키보드가 올라온다
  const toPaper = (p: JournalPage) => {
    if (!typewriter) {
      saveTypewriter(FIRST_TYPEWRITER);
      setTypewriter(FIRST_TYPEWRITER);
    }
    jump.current = p.id;
    setStage("write");
  };

  const close = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, LEAVE);
  };
  // 화면이 바뀌는 그 순간부터 새 화면의 뒤로 가기여야 한다(useEffect로 늦게 바꾸면 보관함이 뜨자마자 누른 뒤로 가기가 기록을 닫아 버린다)
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" &&
      !paperLeaving &&
      // 종이에 적던 글이 있을 때만 막는다. 책장에서는 쓸 장이 정해져 있어도(writing) 물러날 수 있어야 한다
      !(stage === "write" && writing && draft.trim()) &&
      (stage === "archive" ? leaveArchive() : close());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 지금 가운데에 있는 장을 센다(넘기는 화살표와 "n장 중 m장")
  const onScroll = () => {
    const r = rail.current;
    if (!r) return;
    const w = r.firstElementChild
      ? (r.firstElementChild as HTMLElement).offsetWidth
      : 1;
    setActive(
      Math.min(pages.length - 1, Math.max(0, Math.round(r.scrollLeft / w))),
    );
  };
  // 웹: 마우스가 종이 밖(어두운 여백)에 있어도 휠을 굴리면 지금 보는 종이가 위아래로 움직인다
  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // 옆으로 넘기는 손짓은 그대로 둔다
    if ((e.target as HTMLElement).closest(".jr-paper")) return; // 종이 위에서는 브라우저가 알아서 굴린다
    rail.current?.children[active]
      ?.querySelector(".jr-paper")
      ?.scrollBy({ top: e.deltaY });
  };
  const go = (d: number) => {
    const r = rail.current;
    const el = r?.children[active + d] as HTMLElement | undefined;
    if (r && el) r.scrollTo({ left: slotLeft(r, el), behavior: "smooth" });
  };

  // 폰 키보드 (12/22 태오): 키보드가 올라오면 종이를 그 위로 줄이고, 글을 치는 줄(타자 레일)이 보이게 종이를 굴려 따라간다.
  // 키보드는 화면 크기는 그대로 두고 보이는 영역(visualViewport)만 줄이므로, 가려진 높이를 재서 --kb로 넘긴다(journal.css)
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => {
      const hidden = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      setKb(hidden > 80 ? hidden : 0); // 주소창이 접히는 정도의 작은 변화는 키보드가 아니다
    };
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, []);
  // 탭 바: 자판이 올라와 있는 동안 숨기고, 장이나 화면이 바뀌면 꺼내 둔다(짧은 장은 스크롤이 없어 되돌려서 꺼낼 수 없다)
  useEffect(() => {
    if (kb) hideTabBar();
    else showTabBar();
  }, [kb, stage, active]);
  const follow = () => {
    // 두 장을 펼친 화면에서는 왼쪽 장에 쓰고 있을 수도 있어서, 보고 있는 장에 없으면 쓰는 칸이 있는 장을 찾는다
    const row =
      rail.current?.querySelector<HTMLElement>(".jr-on .jr-write .ts") ??
      (isPadLandscape()
        ? rail.current?.querySelector<HTMLElement>(".jr-write .ts")
        : null);
    const paper = row?.closest<HTMLElement>(".jr-paper");
    if (!paper || !row) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = paper.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const gap = 12;
    let top = 0;
    // 종이 바닥에는 탭 바가 떠 있다. 그 몫의 여백(journal.css)만큼 위로 본다
    const floor =
      box.bottom -
      gap -
      Math.max(0, parseFloat(getComputedStyle(paper).paddingBottom) - 28);
    if (r.bottom > floor) top = r.bottom - floor;
    else if (r.top < box.top + gap) top = r.top - box.top - gap;
    if (top) paper.scrollBy({ top, behavior: calm ? "auto" : "smooth" });
  };
  useEffect(() => {
    if (!writing) return;
    // 브라우저가 입력 칸을 보이려고 화면 전체를 밀어 올렸으면 되돌린다(종이를 줄였으므로 밀 필요가 없다)
    if (kb && window.visualViewport?.offsetTop) window.scrollTo(0, 0);
    const id = requestAnimationFrame(follow); // 종이 높이가 바뀐 뒤에 잰다
    return () => cancelAnimationFrame(id);
  }, [kb, writing]);
  // 줄이 늘면 타자 레일이 한 줄씩 내려가므로, 칠 때마다 레일이 보이는지 다시 본다
  useEffect(() => {
    if (!writing) return;
    const id = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(id);
  }, [draft, writing]);

  const startWrite = (p: JournalPage) => {
    setUnsaved(false);
    setWriting(p.id);
    setDraft(drafts.current[p.id]?.text || p.note);
  };
  // 타자기를 바꾸러 책장에 다녀올 때, 보고 있던 장과 거기에 쓰고 있었는지를 기억한다(12/26 태오: 다른 기록으로 바뀌면 안 된다)
  const left = useRef<{ id: string; typing: boolean } | null>(null);
  // 타자기를 집어 들면 떠나온 장으로 돌아간다. 처음 들어왔으면 쓰던 글이 있는 장에서 이어 쓰고, 없으면 오늘의 빈 장에 쓴다.
  // 쓰던 글보다 나중에 보기로 한 영화가 있으면 그 영화의 장이 먼저다(쓰던 글은 그 장의 "이어 쓰기"로 남아 있다)
  const sitDown = () => {
    const from = left.current;
    left.current = null;
    setStage("write");
    const seen = from && pages.find((p) => p.id === from.id);
    if (seen) {
      jump.current = seen.id;
      if (from.typing) startWrite(seen);
      return;
    }
    const late = pages
      .filter((p) => drafts.current[p.id])
      .sort((a, b) => drafts.current[b.id].at - drafts.current[a.id].at)[0];
    if (late && !(todayEmpty && lastPage.at > drafts.current[late.id].at)) {
      jump.current = late.id;
      startWrite(late);
    } else if (todayEmpty) startWrite(lastPage);
  };
  const stamp = (p: JournalPage) => {
    let next = writeNote(p.id, draft);
    if (!next) {
      // 쓰던 글을 적어 둔 자리까지 비우고 한 번 더 해 본다. 그래도 안 되면 글을 그대로 두고 알린다
      saveDraft(p.id, "");
      next = writeNote(p.id, draft);
    }
    if (!next) {
      saveDraft(p.id, draft);
      haptic("confirm");
      return setUnsaved(true);
    }
    setUnsaved(false);
    if (soundOn) playTypeSound(soundSet, "return");
    haptic("success");
    setPages(next);
    keepDraft(p.id, "");
    keepJournal();
    // 영화가 찍힌 장에 기록을 남겼으면 그 영화는 본 영화다: 포스터가 서랍에 꽂히고 뒷면에 이 기록이 보인다(12/22 태오)
    if (p.movie && draft.trim()) setDrawer(addToDrawer(p.movie));
    track("journal_write", {
      has_movie: p.movie !== null,
      typewriter: typewriter ?? FIRST_TYPEWRITER,
    });
    visit.current.wrote = true;
    setTypedAt((t) => ({ ...t, [p.id]: Date.now() }));
    setWriting(null);
    setOffer(next.find((x) => x.id === p.id && x.note) ?? null);
  };

  // 서랍의 포스터: 봤다고 알려 준 영화와 기록을 남긴 영화가 꽂힌다(최근 것부터, 열 장까지). 뒷면에는 그 영화가 적힌 장의 기록이 보인다.
  // 본 영화가 다섯 편이 안 되면 남는 자리는 기본으로 꽂아 둔 영화가 채운다
  const [hidden, setHidden] = useState<string[]>(() => loadHidden());
  // 기록 지우기 (12/24 태오): 포스터와 기록은 함께 지워진다. 같은 영화에 쓴 다른 장이 남아 있으면 포스터는 그대로 둔다
  const writtenFor = (movieId: number) =>
    saved.filter((p) => p.note && p.movie?.id === movieId);
  const favoriteSrc = (movieId: number) => {
    const f = SHELF_FAVORITES.find((x) => x.id === movieId);
    return f && tmdbImage(f.poster, "w342");
  };
  const losesPoster = (p: JournalPage) => {
    if (!p.movie) return false;
    const { id } = p.movie;
    const src = favoriteSrc(id);
    return (
      !writtenFor(id).some((x) => x.id !== p.id) &&
      (drawer.some((d) => d.id === id) || (!!src && !hidden.includes(src)))
    );
  };
  const eraseText = (p: JournalPage) =>
    [
      j.eraseAsk,
      losesPoster(p) && j.eraseWithPoster,
      p.movie && shared.includes(p.movie.id) && j.eraseShared,
    ]
      .filter(Boolean)
      .join(" ");
  // 기본으로 꽂아 둔 영화는 서랍에서 빼도 빈자리를 다시 채우므로, 뺐다고 적어 둔다
  const unshelve = (movieId: number) => {
    setDrawer(removeFromDrawer(movieId));
    const src = favoriteSrc(movieId);
    if (src) setHidden(hidePoster(src));
  };
  const [erased, setErased] = useState("");
  const erase = (gone: JournalPage[], source: "archive" | "paper" | "poster") => {
    const ids = gone.map((p) => p.id);
    setPages(deletePages(ids));
    for (const id of ids) keepDraft(id, "");
    if (writing && ids.includes(writing)) {
      setWriting(null);
      setDraft("");
    }
    if (sharing && ids.includes(sharing.day)) setSharing(null);
    setErased(j.erased);
    track("journal_delete", { source, sheets: ids.length });
  };
  const eraseArchived = (p: JournalPage) => {
    if (p.movie && losesPoster(p)) unshelve(p.movie.id);
    erase([p], "archive");
    if (written.length <= 1) leaveArchive(); // 마지막 한 장을 지웠으면 빈 보관함에 남겨 두지 않는다
  };
  const [askErase, setAskErase] = useState<string | null>(null);
  // 종이를 바로 가운데에 세운다. 옆으로 넘어오는 도중에 종이 높이가 바뀌면 브라우저가 이전 종이로 되돌려 놓는다
  const centerSlot = (i: number) => {
    const r = rail.current;
    const el = r?.children[i] as HTMLElement | undefined;
    if (r && el)
      r.scrollTo({
        left: slotLeft(r, el),
        behavior: "instant",
      });
  };
  const erasePaper = async (p: JournalPage) => {
    const r = rail.current;
    const at = pages.findIndex((x) => x.id === p.id);
    const slot = r?.children[at] as HTMLElement | undefined;
    if (!r || !slot || paperErasing.current) return;
    paperErasing.current = true;
    haptic("heavy");
    playPaperSound("close");
    const ease = "cubic-bezier(0.23, 1, 0.32, 1)";
    const out = calm()
      ? null
      : slot.animate([{}, { opacity: 0, scale: 0.94, translate: "0 -12px" }], {
          duration: 160,
          easing: ease,
          fill: "forwards",
        });
    await out?.finished.catch(() => {});
    flushSync(() => {
      if (p.movie && losesPoster(p)) unshelve(p.movie.id);
      erase([p], "paper");
      setAskErase(null);
    });
    out?.cancel(); // 오늘 장을 지우면 같은 자리에 빈 오늘 종이가 온다
    paperErasing.current = false;
    // 옆에 있던 장이 빈자리로 들어온다
    const next = Math.min(at, r.children.length - 1);
    const el = r.children[next] as HTMLElement;
    centerSlot(next);
    setActive(next);
    if (out)
      el.animate(
        [
          { opacity: 0, translate: `${next < at ? -48 : 48}px 0` },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 300, easing: ease },
      );
  };
  const paperErasing = useRef(false);
  const [imageOf, setImageOf] = useState<JournalPage | null>(null); // 이미지로 만들 장
  const [imageFrom, setImageFrom] = useState<ImageFrom>("paper");
  const openImage = (p: JournalPage, from: ImageFrom) => {
    haptic("tap");
    setOffer(null);
    setImageFrom(from);
    setImageOf(p);
  };
  // 막 찍은 장에서만 이미지로 남기기를 권한다. 다른 장으로 넘기거나 다른 일을 시작하면 거두고, 돌아와도 다시 권하지 않는다
  const [offer, setOffer] = useState<JournalPage | null>(null);
  if (
    offer &&
    (stage !== "write" ||
      writing ||
      sharing ||
      askErase ||
      pages[active]?.id !== offer.id)
  )
    setOffer(null);

  const shelfPosters: ShelfPoster[] = [];
  for (const m of drawer) {
    if (!m.poster || shelfPosters.length >= DRAWER_SHOWN) continue;
    const page = pageOfMovie(saved, m.id);
    shelfPosters.push({
      src: tmdbImage(m.poster, "w342"),
      title: m.title,
      id: m.id,
      movieId: m.id,
      page: page?.id,
      day: page?.day,
      mood: page?.mood,
      note: page?.note,
      notes: writtenFor(m.id).length,
      shared: shared.includes(m.id),
    });
  }
  for (const f of SHELF_FAVORITES) {
    const src = tmdbImage(f.poster, "w342");
    if (
      shelfPosters.length < 5 &&
      !hidden.includes(src) &&
      !shelfPosters.some((x) => x.src === src)
    ) {
      // 기본으로 꽂아 둔 영화도 기록을 남긴 장이 있으면 뒷면에 보이고, 없으면 기록하러 갈 수 있다
      const page = pageOfMovie(saved, f.id);
      shelfPosters.push({
        src,
        title: f.title,
        movieId: f.id,
        page: page?.id,
        day: page?.day,
        mood: page?.mood,
        note: page?.note,
        notes: writtenFor(f.id).length,
        shared: shared.includes(f.id),
      });
    }
  }

  return createPortal(
    <div
      className={`jr ${closing ? "jr-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={j.title}
      data-paper={paper}
      data-stage={stage}
      style={
        {
          "--tw-case": TYPEWRITERS.find((t) => t.id === typewriter)?.body,
          "--kb": `${kb}px`,
        } as CSSProperties
      }
    >
      <p className="sr-only" role="status">
        {erased}
      </p>
      <header className="jr-top" data-wide={stage === "archive" || undefined}>
        <h2 className="jr-title">
          {stage === "archive" ? j.posters : j.title}
        </h2>
        {stage === "archive" && (
          <span className="jr-count">{j.sheets(written.length)}</span>
        )}
        {stage === "write" && pages.length > 1 && (
          <span className="jr-count">{j.page(active + 1, pages.length)}</span>
        )}
        {stage === "write" && openArchive && (
          <button
            type="button"
            className="jr-toarchive home-press"
            onClick={paperToArchive}
          >
            <LayoutGrid size={18} aria-hidden />
            {j.posters}
          </button>
        )}
        {stage === "archive" && (
          <div className="jr-views" role="group" aria-label={j.archiveViews}>
            {(
              [
                ["grid", j.archiveGrid, LayoutGrid],
                ["list", j.archiveList, List],
              ] as const
            ).map(([view, label, Icon]) => (
              <button
                key={view}
                type="button"
                aria-label={label}
                aria-pressed={archiveView === view}
                onClick={() => showArchiveAs(view)}
              >
                <Icon size={18} aria-hidden />
              </button>
            ))}
          </div>
        )}
        {stage === "write" && (
          <button
            type="button"
            className="jr-sound home-press"
            aria-label={soundOn ? j.soundOff : j.soundOn}
            aria-pressed={soundOn}
            onClick={() => {
              const on = !soundOn;
              setSoundOn(on);
              saveTypeSoundOn(on);
              if (on) prepareTypeSound(soundSet);
            }}
          >
            {soundOn ? (
              <Volume2 size={20} aria-hidden />
            ) : (
              <VolumeX size={20} aria-hidden />
            )}
          </button>
        )}
        {(stage === "write" || stage === "archive") && (
          <button
            type="button"
            className="jr-change home-press"
            aria-label={
              stage !== "archive" ? j.change : paperFrom ? j.toPaper : j.toShelf
            }
            onClick={() => {
              if (stage === "archive") return leaveArchive();
              // 두 장을 펼친 화면에서 왼쪽 장에 쓰고 있었으면 그 장으로 돌아온다
              const beside = isPadLandscape() ? pages[active - 1] : undefined;
              const { id } =
                beside && writing === beside.id
                  ? beside
                  : (pages[active] ?? lastPage);
              left.current = { id, typing: writing === id };
              setWriting(null);
              setStage("shelf");
            }}
          >
            {/* 글씨 대신 지금 쓰는 타자기를 놓는다. 누르면 진열대로 간다 (12/21 태오) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={typewriterImage(typewriter ?? FIRST_TYPEWRITER)}
              alt=""
              width={44}
              height={44}
              draggable={false}
            />
          </button>
        )}
      </header>

      {stage === "archive" ? (
        <JournalArchive
          pages={written}
          start={archiveAt}
          view={archiveView}
          shared={shared}
          leaving={archiveLeaving}
          backup={backup}
          onExport={exportFile}
          eraseText={eraseText}
          onErase={eraseArchived}
          onImage={(p) => openImage(p, "archive")}
          onEdit={(p) => {
            startWrite(p);
            toPaper(p);
          }}
          onShare={(p) => {
            openShare(p);
            toPaper(p);
          }}
        />
      ) : stage !== "write" ? (
        no3d ? (
          <TypewriterPick
            key={stage}
            start={stage}
            current={typewriter}
            posters={shelfPosters.map((p) => p.src)}
            onArchive={openArchive}
            onPick={(id) => {
              picked(id);
              saveTypewriter(id);
              setTypewriter(id);
              if (soundOn) prepareTypeSound(typewriterSound(id));
              sitDown();
            }}
          />
        ) : (
          <ShelfScene
            key={`${stage}-${sceneNo}`}
            start={stage}
            current={typewriter}
            posters={shelfPosters}
            onArchive={openArchive}
            onPosterRemove={(p) => {
              // 그 영화에 쓴 기록도 함께 지운다. 쓴 기록이 있으면 책장에서 먼저 묻고 온다(12/24 태오)
              if (p.movieId === undefined) return;
              const gone = writtenFor(p.movieId);
              unshelve(p.movieId);
              if (gone.length) erase(gone, "poster");
              track("journal_poster_remove", {});
            }}
            onPosterWrite={(p) => {
              // 그 영화가 찍힌 장으로 가서 바로 쓴다. 찍힌 장이 없으면(만족도 카드로만 알려 준 영화, 기본으로 꽂아 둔 영화) 오늘 장에 그 영화를 찍는다
              const movieId = p.movieId;
              if (movieId === undefined) return;
              let list = saved;
              const find = () => pageOfMovie(list, movieId);
              let page = find();
              if (!page) {
                const poster =
                  drawer.find((d) => d.id === movieId)?.poster ??
                  SHELF_FAVORITES.find((f) => f.id === movieId)?.poster ??
                  null;
                writeResult("", {
                  id: movieId,
                  title: p.title,
                  poster_path: poster,
                });
                list = loadJournal();
                setPages(list);
                page = find();
              }
              if (!page) return;
              haptic("tap");
              track("journal_poster_write", {});
              // 타자기를 아직 고르지 않았으면 기본 타자기로 쓴다
              if (!typewriter) {
                saveTypewriter(FIRST_TYPEWRITER);
                setTypewriter(FIRST_TYPEWRITER);
              }
              jump.current = page.id;
              startWrite(page);
              setStage("write");
            }}
            onPick={(id) => {
              picked(id);
              saveTypewriter(id);
              setTypewriter(id);
              if (soundOn) prepareTypeSound(typewriterSound(id));
              sitDown();
            }}
            onFail={() => setNo3d(true)}
            onLost={reviveScene}
          />
        )
      ) : (
        <>
          <div
            className={`jr-rail no-scrollbar ${paperLeaving ? "jr-rail-leaving" : ""}`}
            data-back={still !== null || undefined}
            ref={rail}
            onScroll={onScroll}
            onWheel={onWheel}
          >
            {pages.map((p, i) => {
              return (
                <section
                  key={p.id}
                  className="jr-slot"
                  aria-label={paperDate(p.day)}
                >
                  <article
                    className={`jr-paper ${i === active ? "jr-on" : ""}`}
                    data-still={still === p.id || undefined}
                    data-tabhide=""
                    // 종이의 빈 곳을 누르면 바로 쓰기 시작한다(12/22 태오). 누른 그 순간에 입력 칸이 생기고 초점이 가야 폰 키보드가 올라온다
                    onClick={(e) => {
                      // 두 장을 펼친 화면에서는 왼쪽 장도 보고 있는 장이다
                      if (i !== active && !(i === active - 1 && isPadLandscape()))
                        return;
                      const t = e.target as HTMLElement;
                      if (
                        t.closest(
                          "button, a, input, textarea, select, label, .jr-share",
                        )
                      )
                        return;
                      if (window.getSelection()?.toString()) return; // 글자를 끌어 고르는 중
                      if (writing === p.id) {
                        e.currentTarget
                          .querySelector<HTMLElement>(".ts-input")
                          ?.focus();
                        follow();
                      } else if (!writing && sharing?.day !== p.id)
                        startWrite(p);
                    }}
                    style={
                      {
                        "--tilt": `${i % 2 ? 0.7 : -0.6}deg`,
                        "--ink-at": inkSpot(p.id)
                          .map((v) => `${v}px`)
                          .join(" "),
                      } as CSSProperties
                    }
                  >
                    <p className="jr-date jr-type" style={line(0)}>
                      {paperDate(p.day)}
                    </p>
                    <hr className="jr-rule" />
                    {p.mood && (
                      <>
                        <p className="jr-label jr-type" style={line(1)}>
                          {j.mood}
                        </p>
                        <p className="jr-mood jr-type" style={line(2)}>
                          “{p.mood}”
                        </p>
                      </>
                    )}

                    {p.movie && (
                      <div className="jr-movie jr-type" style={line(3)}>
                        <figure className="jr-poster">
                          <span className="jr-tape jr-tape-l" aria-hidden />
                          <span className="jr-tape jr-tape-r" aria-hidden />
                          {p.movie.poster ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={tmdbImage(p.movie.poster, "w342")}
                              alt={`${p.movie.title} ${copy.result.poster}`}
                              width={92}
                              height={138}
                              loading="lazy"
                              draggable={false}
                              // 포스터를 못 불러오면 깨진 그림 대신 빈 종이 자리를 둔다
                              onError={(e) =>
                                e.currentTarget.replaceWith(
                                  Object.assign(
                                    document.createElement("span"),
                                    {
                                      className: "jr-noposter",
                                    },
                                  ),
                                )
                              }
                            />
                          ) : (
                            <span className="jr-noposter" aria-hidden />
                          )}
                        </figure>
                        <div className="jr-movie-text">
                          <p className="jr-label">{j.movie}</p>
                          {/* 봤다고 알려 주면 포스터가 책장 서랍에 꽂힌다. 다시 누르면 뺀다 */}
                          {(() => {
                            const m = p.movie;
                            const on = drawer.some((d) => d.id === m.id);
                            return (
                              <button
                                type="button"
                                className="jr-seen home-press"
                                aria-pressed={on}
                                onClick={() => {
                                  setDrawer(
                                    on
                                      ? removeFromDrawer(m.id)
                                      : addToDrawer(m),
                                  );
                                  haptic("tap");
                                  if (!on)
                                    track("journal_seen", { movie_id: m.id });
                                }}
                              >
                                {on ? j.seenOn : j.seen}
                              </button>
                            );
                          })()}
                          <p className="jr-movie-title">{p.movie.title}</p>
                        </div>
                      </div>
                    )}
                    {!p.movie && (
                      <div className="jr-movie jr-type" style={line(3)}>
                        <span
                          className="jr-poster jr-poster-empty"
                          aria-hidden
                        />
                        <div className="jr-movie-text">
                          <p className="jr-label">{j.movie}</p>
                          <p className="jr-movie-empty">{j.noMovie}</p>
                          <button
                            type="button"
                            className="jr-seen home-press"
                            onClick={() => {
                              haptic("tap");
                              track("journal_find_movie");
                              close();
                            }}
                          >
                            {j.findMovie}
                          </button>
                        </div>
                      </div>
                    )}

                    {
                      <div className="jr-after">
                        <p className="jr-label jr-type" style={line(4)}>
                          {j.after}
                        </p>
                        {writing === p.id ? (
                          <div className="jr-write">
                            {/* 감상은 종이 위에서 타자로 친다: 레일 위의 캡슐이 글자를 따라 움직인다 (TypeSheet) */}
                            <TypeSheet
                              bare
                              multiline
                              autoFocus
                              platen={typewriterPlaten(typewriter)}
                              guide={typewriterGuide(typewriter)}
                              value={draft}
                              onChange={type}
                              onSubmit={() => draft.trim() && stamp(p)}
                              onFocusChange={(on) => {
                                if (on) requestAnimationFrame(follow);
                              }}
                              label={j.after}
                              submitLabel={j.save}
                              maxLength={NOTE_MAX}
                              tooLong={false}
                              hint={
                                <span className="ts-typehint">
                                  {j.placeholder}
                                </span>
                              }
                            />
                            {draft.length >= NOTE_COUNT_FROM && (
                              <p className="jr-left tabular-nums" role="status">
                                {draft.length >= NOTE_MAX && `${j.noteFull} `}
                                {draft.length} / {NOTE_MAX}
                              </p>
                            )}
                            {unsaved && (
                              <p
                                className="jr-share-error"
                                role="alert"
                                ref={intoView}
                              >
                                {j.saveFailed}
                              </p>
                            )}
                            <button
                              type="button"
                              className="jr-btn jr-btn-ghost home-press"
                              onClick={() => {
                                keepDraft(p.id, "");
                                setUnsaved(false);
                                setWriting(null);
                              }}
                            >
                              {j.cancel}
                            </button>
                          </div>
                        ) : (
                          <div
                            key={typedAt[p.id] ?? 0}
                            className="jr-type"
                            style={line(5)}
                          >
                            {p.note ? (
                              <>
                                {p.note && <p className="jr-note">{p.note}</p>}
                              </>
                            ) : (
                              <p className="jr-muted">{j.noAfter}</p>
                            )}
                            <button
                              type="button"
                              className="jr-link home-press"
                              onClick={() => startWrite(p)}
                            >
                              {draftIds.includes(p.id)
                                ? j.resume
                                : p.note
                                  ? j.edit
                                  : j.write}
                            </button>
                            {p.note && (
                              <button
                                type="button"
                                className="jr-link jr-link-next home-press"
                                onClick={() => openImage(p, "paper")}
                              >
                                {j.image}
                              </button>
                            )}
                            {/* 아직 아무것도 남지 않은 오늘 종이에는 지울 것이 없다 */}
                            {saved.includes(p) && (
                              <>
                                <button
                                  type="button"
                                  className="jr-link jr-link-next home-press"
                                  aria-expanded={askErase === p.id}
                                  onClick={() => {
                                    haptic("tap");
                                    centerSlot(i);
                                    setAskErase(
                                      askErase === p.id ? null : p.id,
                                    );
                                  }}
                                >
                                  {j.erase}
                                </button>
                                <EraseAsk
                                  open={askErase === p.id && i === active}
                                  text={eraseText(p)}
                                  onErase={() => void erasePaper(p)}
                                  onKeep={() => setAskErase(null)}
                                />
                              </>
                            )}
                            {/* 관람평: 영화가 찍힌 장에서 기록과 따로 적는다. 기록은 올라가지 않는다 */}
                            {p.movie && (
                              <div className="jr-share">
                                {shared.includes(p.movie.id) ? (
                                  <p className="jr-shared" role="status">
                                    {shareNote || j.shared}
                                  </p>
                                ) : sharing?.day !== p.id ? (
                                  <button
                                    type="button"
                                    className="jr-link home-press"
                                    onClick={() => openShare(p)}
                                  >
                                    {j.share}
                                  </button>
                                ) : (
                                  <form
                                    className="jr-share-box"
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      void sendShare(p);
                                    }}
                                  >
                                    <p className="jr-share-title">
                                      {j.shareTitle}
                                    </p>
                                    <p className="jr-share-notice">
                                      {j.shareNotice}
                                    </p>
                                    <label className="jr-share-field">
                                      <span className="jr-label">
                                        {j.shareLabel}
                                      </span>
                                      <input
                                        value={sharing.text}
                                        placeholder={
                                          copy.review.commentPlaceholder
                                        }
                                        maxLength={COMMENT_MAX}
                                        autoComplete="off"
                                        onChange={(e) =>
                                          setSharing({
                                            ...sharing,
                                            text: e.target.value,
                                          })
                                        }
                                      />
                                      <span className="jr-share-count">
                                        {sharing.text.length}/{COMMENT_MAX}
                                      </span>
                                    </label>
                                    <fieldset className="jr-share-moods">
                                      <legend className="jr-label">
                                        {j.shareMood}
                                      </legend>
                                      <div className="jr-share-moodrow">
                                        {copy.review.choices.map((c) => (
                                          <button
                                            key={c.mood}
                                            type="button"
                                            className="jr-share-mood home-press"
                                            aria-pressed={
                                              sharing.mood === c.mood
                                            }
                                            onClick={() =>
                                              setSharing({
                                                ...sharing,
                                                mood: c.mood as CommentMood,
                                              })
                                            }
                                          >
                                            {c.label}
                                          </button>
                                        ))}
                                      </div>
                                    </fieldset>
                                    {shareNote && (
                                      <p
                                        className="jr-share-error"
                                        role="alert"
                                      >
                                        {shareNote}
                                      </p>
                                    )}
                                    <div className="jr-share-actions">
                                      <button
                                        type="submit"
                                        className="jr-btn home-press"
                                        disabled={
                                          sharing.busy ||
                                          !sharing.mood ||
                                          sharing.text.trim().length <
                                            COMMENT_MIN
                                        }
                                      >
                                        {sharing.busy
                                          ? copy.review.commentSending
                                          : j.shareSend}
                                      </button>
                                      <button
                                        type="button"
                                        className="jr-btn jr-btn-ghost home-press"
                                        onClick={() => setSharing(null)}
                                      >
                                        {j.shareClose}
                                      </button>
                                    </div>
                                  </form>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    }
                    {i === active && (
                      <div className="jr-paper-foot">
                        <footer className="jr-foot">
                          <button
                            type="button"
                            className="jr-arrow home-press"
                            aria-label={j.prev}
                            onClick={() => go(-1)}
                            disabled={active <= 0}
                          >
                            <ChevronLeft size={22} />
                          </button>
                          <p className="jr-privacy">
                            {j.privacy}
                            <br />
                            {copy.result.tmdbNotice}
                          </p>
                          <button
                            type="button"
                            className="jr-arrow home-press"
                            aria-label={j.next}
                            onClick={() => go(1)}
                            disabled={active >= pages.length - 1}
                          >
                            <ChevronRight size={22} />
                          </button>
                        </footer>
                        <p className="jr-keep-note">{j.backupNote}</p>
                        <div className="jr-backup">
                          <button
                            type="button"
                            className="jr-backup-btn home-press"
                            onClick={exportFile}
                            disabled={saved.length === 0}
                          >
                            {j.exportFile}
                          </button>
                          <button
                            type="button"
                            className="jr-backup-btn home-press"
                            onClick={() => picker.current?.click()}
                          >
                            {j.importFile}
                          </button>
                        </div>
                        <p className="jr-backup-note" role="status">
                          {backup}
                        </p>
                      </div>
                    )}
                  </article>
                </section>
              );
            })}
          </div>

          <div className="sr-only">
            <input
              ref={picker}
              type="file"
              accept="application/json,.json,text/plain,.txt"
              className="sr-only"
              tabIndex={-1}
              aria-label={j.importFile}
              onChange={(e) => {
                void importFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </>
      )}
      <RecordImageOffer
        page={offer}
        onOpen={() => offer && openImage(offer, "offer")}
        onClose={() => setOffer(null)}
      />
      <RecordImageDialog
        page={imageOf}
        from={imageFrom}
        onClose={() => setImageOf(null)}
      />
    </div>,
    document.body, // 탭을 눌러야 열리므로 브라우저에서만 그려진다
  );
}
