"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { Ban, ChevronDown, ChevronRight, MessageCircle, RefreshCw, Share2, Star, ThumbsUp } from "lucide-react";
import type { CommentMood, MovieComment, Provider, RecommendSuccess, ReportReason } from "@/types/api";
import { copy } from "@/content/copy";
import { haptic } from "@/lib/client/haptic";
import { shareMovie, type ShareResult } from "@/lib/client/share";
import { tmdbImage } from "@/lib/client/tmdb";
import FeelCard from "./FeelCard";
import InfoTip from "./InfoTip";
import { MoodFace } from "./ReviewCard";
import OpinionDialog, { OpinionFields } from "./OpinionDialog";
import Orb from "./Orb";
import ReportDialog from "./ReportDialog";
import WatchRow from "./WatchRow";

type Props = {
  result: RecommendSuccess;
  /** 사용자가 내 OTT를 1개 이상 골랐는지. "상관없어요"(안 고름)면 false */
  hasMyOtt: boolean;
  onGo: (provider: Provider) => void;
  onRetry: () => void;
  /** 좋아요·싫어요를 눌렀을 때 (GA feedback_like / feedback_dislike) */
  onFeedback: (kind: Feedback) => void;
  /** 고민했던 후보: 고르는 과정 연출에 나온 후보 그대로 0~4편 (HomeShell). 한 편도 없으면 칸이 나오지 않는다 */
  considered?: Considered[];
  /** 후보를 결과의 영화로 바꾼다 (태오 시안 11/30). 후보에 화면 정보(movie)가 있을 때만 버튼이 나온다 */
  onSwap?: (id: number) => void;
  /** 고민했던 후보를 펼쳤을 때 (GA candidates_expand) */
  onExpand?: () => void;
  /** "의견 남기기"를 눌렀을 때 (GA opinion_click) */
  onOpinion: () => void;
  /** "이 영화 공유하기"를 눌렀을 때 (GA share_click) */
  onShare: (movieId: number) => void;
  /** 한줄평 신고 (GA comment_report). 신고 창에서 사유를 골라 보내면 화면은 그 줄을 바로 숨긴다 */
  onReport?: (commentId: number, movieId: number, reason: ReportReason) => void;
};

// 오늘 남은 추천 횟수는 이만큼 남았을 때부터 보여 준다 (12/3 태오). 처음부터 보이면 "아껴 써야 하나" 싶어 망설이게 된다
const SHOW_REMAINING_AT = 3;

export type Feedback = "like" | "dislike";
export type Considered = { id: number; title: string; posterPath: string; reason: string; movie?: RecommendSuccess["movie"] };

// 반응 카드 버튼: 아이콘이 위, 글자가 아래
const card = "home-press flex min-h-[68px] flex-col items-center justify-center gap-2 rounded-2xl border px-1 py-3 text-center text-[13px] font-medium leading-tight";
const cardOff = "cursor-pointer border-white/15 text-ink hover:border-amber/50 hover:text-amber-soft";
const cardOn = "border-amber bg-amber/10 text-amber-soft"; // 방금 고른 반응
const cardDim = "border-white/10 text-ink-muted opacity-50"; // 고르지 않은 쪽

const WIDE = "(min-width: 1024px)"; // 넓은 화면 배치가 시작되는 폭 (Tailwind lg)
const MIN_VOTES = 100; // 평가한 사람이 이보다 적으면 평점을 숨긴다 (설계 문서 화면 3)
const delay = (s: number) => ({ "--rise-delay": `${s}s` }) as CSSProperties;
const dot = (
  <span aria-hidden className="text-white/40">
    ·
  </span>
);

// "1.8만", "3,200"처럼 평가한 사람 수를 읽기 쉽게 줄인다
function formatVotes(n: number) {
  if (n >= 10_000) return `${(n / 10_000).toFixed(1).replace(/\.0$/, "")}${copy.result.tenThousand}`;
  return n.toLocaleString("ko-KR");
}

// 결과 (딱 1편, v1 시안의 배치). 믿을 근거를 먼저 보여 주고 보러 가기는 그 바로 아래에 둔다.
// 폰: 말 걸기 → 카드(제목 + 평점·상영시간·장르) → 볼 수 있는 곳(밀어서 고르는 보러 가기) → 고른 이유·줄거리·관객 반응 → 다시 추천받기
// 넓은 화면(1024px~): 왼쪽에 카드와 보러 가기, 오른쪽에 고른 이유부터 나머지.
// 평점·상영시간은 없을 수 있다. 없으면 그 자리만 빠지고 배치는 그대로다.
// 그 아래: 고민했던 후보(접어 둠) → 좋아요·싫어요.
// 관객 반응("먼저 본 사람들")은 서버가 줄 때만(1~3줄) 줄거리 아래에 나온다. 없으면 칸 전체가 빠진다 (PRD 1.10.6).
export default function Result({ result, hasMyOtt, onGo, onRetry, onFeedback, considered = [], onSwap, onExpand, onOpinion, onShare, onReport }: Props) {
  const remaining = result.meta.remaining;
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // 서비스 의견 남기기 (v1 시안): 폰과 좁은 화면은 아래에서 시트가 올라오고, 넓은 화면(1024px~)은 버튼 자리에서 폼이 펼쳐진다
  const [opinion, setOpinion] = useState<"closed" | "sheet" | "inline">("closed");
  const [opinionKey, setOpinionKey] = useState(0); // 열 때마다 올린다. 닫았다 다시 열면 빈 폼으로 시작한다
  const inlineOpen = opinion === "inline";
  const opinionTrigger = useRef<HTMLButtonElement>(null);
  const opinionSection = useRef<HTMLElement>(null);
  const inlineUsed = useRef(false);
  const m = result.movie;

  // 공유하기. 공유창이 떠 있는 동안 또 누르면 오류가 나서 끝날 때까지 막는다. 후보로 영화를 바꾸면 안내 글도 사라진다
  const [shared, setShared] = useState<{ id: number; result: ShareResult } | null>(null);
  const sharing = useRef(false);
  const shareNote = shared?.id !== m.id ? "" : shared.result === "copied" ? copy.result.share.copied : shared.result === "failed" ? copy.result.share.failed : "";
  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    haptic("tap");
    onShare(m.id);
    setShared(null);
    const done = await shareMovie(copy.result.share.message(m.title));
    sharing.current = false;
    setShared({ id: m.id, result: done });
  };

  const openOpinion = (e: MouseEvent<HTMLButtonElement>) => {
    onOpinion();
    setOpinionKey((k) => k + 1);
    // 넓은 화면: 화면을 덮지 않고, 버튼과 같은 자리·같은 층에서 아래로 펼친다
    setOpinion(window.matchMedia(WIDE).matches ? "inline" : "sheet");
    e.currentTarget.blur(); // 폼이 펼쳐지면 이 버튼은 접혀 사라진다
  };
  const closeOpinion = () => setOpinion("closed");

  // 폼이 펼쳐지면 버튼은 접혀 사라지고 그 자리를 폼이 차지한다. 초점도 같이 옮긴다:
  // 펼치면 폼으로, 접으면 다시 나타난 버튼으로. (처음 그릴 때는 아무것도 하지 않는다)
  useEffect(() => {
    if (inlineOpen) {
      inlineUsed.current = true;
      opinionSection.current?.focus({ preventScroll: true });
    } else if (inlineUsed.current) {
      inlineUsed.current = false;
      opinionTrigger.current?.focus({ preventScroll: true });
    }
  }, [inlineOpen]);

  // 펼쳐 둔 채로 창을 좁히면 펼침 칸이 사라지므로(넓은 화면 전용) 닫아 둔다. 그러지 않으면 버튼도 폼도 안 보인다
  useEffect(() => {
    if (!inlineOpen) return;
    const mq = window.matchMedia(WIDE);
    const onChange = () => !mq.matches && setOpinion("closed");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [inlineOpen]);

  const give = (kind: Feedback) => {
    setFeedback(kind);
    onFeedback(kind);
  };
  const showRating = m.rating !== null && m.vote_count >= MIN_VOTES;
  // 내 OTT를 골랐는데 거기에 맞는 영화가 없어서 서버가 다른 OTT의 영화를 준 경우, 이유를 먼저 알린다 (태오님 시안 4c891eb).
  // "상관없어요"로 넘어온 사람에게는 띄우지 않는다. 볼 수 있는 곳이 여러 곳이면 가운뎃점으로 잇는다: "넷플릭스·티빙"
  const elsewhere = hasMyOtt && !result.meta.on_my_ott ? m.providers.map((p) => copy.ott.names[p.id]).join("·") : "";

  return (
    // 넓은 화면의 행: 말 걸기 / 카드 / 보러 가기. 오른쪽 칸(고른 이유~의견)이 길어지면 남는 높이는 마지막 행이 받는다.
    // 그러지 않으면 의견 칸이 펼쳐질 때 카드 행이 같이 늘어나 왼쪽의 "볼 수 있는 곳"이 아래로 밀린다
    <div className="home-result flex flex-col lg:pb-6 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-8 lg:px-4">
      {/* 말 걸기 (AI가 쓴 문장). 작은 오브가 말하는 것처럼 왼쪽에 둔다 */}
      {/* 카드 뒤의 빛 번짐(home-ambient)이 위로 퍼져도 글이 그 아래에 깔리지 않게 한 층 위에 둔다 */}
      <div className="home-rise relative z-1 flex items-start gap-3 px-4 pt-2 lg:col-span-2 lg:px-0">
        {/* 지난 답변 옆의 오브는 멈춰 있다 (v1 시안). 계속 돌면 글을 읽는 눈을 끌어간다 */}
        <span className="mt-1 shrink-0">
          <Orb size={32} state="still" />
        </span>
        <p className="font-serif text-lg leading-7">{result.message}</p>
      </div>

      {/* 카드는 떠오르지 않는다: 고르는 과정에서 확정된 카드가 이 자리로 옮겨 와서 그대로 이어진다 */}
      <div className="mt-4 flex flex-col items-center px-4 lg:col-start-1 lg:px-0">
        {/* 앰비언트 글로우 (v1 시안): 포스터를 흐리게 번지게 해서 카드 뒤에 깐다. 영화마다 빛 색이 달라지고, 카드가 자리를 잡은 뒤에 천천히 켜져서 숨 쉬듯 움직인다.
            카드 밖의 형제 요소라서, 고르는 과정에서 카드가 옮겨 오는 움직임(home-pick)에는 섞이지 않는다.
            카드와 같은 포스터 주소(w500)를 써서 이미지를 한 번 더 받지 않는다. 영화가 바뀌면(key) 처음부터 다시 켜진다 */}
        <div className="relative">
          {m.poster_path && <span key={m.id} aria-hidden data-testid="ambient" className="home-ambient" style={{ backgroundImage: `url(${tmdbImage(m.poster_path, "w500")})` }} />}
          <FeelCard
            title={m.title}
            posterPath={m.poster_path}
            adultOnly={m.adult_only}
            className="home-chosen-line [view-transition-name:home-pick]"
            meta={
              <p className="flex items-center gap-x-1.5 text-xs leading-5 text-ink">
                {showRating && (
                  <>
                    <Star size={13} aria-hidden className="shrink-0 text-amber" fill="currentColor" />
                    <span className="font-semibold">{m.rating!.toFixed(1)}</span>
                    <span className="shrink-0 text-white/75">
                      {copy.result.ratingSource} {formatVotes(m.vote_count)} {copy.result.votesUnit}
                    </span>
                    {(m.runtime !== null || m.genres.length > 0) && dot}
                  </>
                )}
                {m.runtime !== null && (
                  <>
                    <span className="shrink-0">
                      {m.runtime}
                      {copy.result.runtimeUnit}
                    </span>
                    {m.genres.length > 0 && dot}
                  </>
                )}
                {/* 한 줄에 들어가는 만큼만: 장르는 대표 하나 */}
                {m.genres.length > 0 && <span className="truncate">{m.genres[0]}</span>}
              </p>
            }
          />
        </div>
      </div>

      <div className="home-rise mt-5 lg:col-start-1" style={delay(0.2)}>
        {elsewhere && (
          // 문구 앞뒤 사이에 OTT 이름을 끼운다: "고른 곳엔 없어서, 넷플릭스·티빙에서 볼 수 있는 영화로 찾았어요."
          <p role="note" className="mx-4 mb-3 text-sm leading-5 text-ink">
            {copy.result.notOnMyOtt.before}
            {elsewhere}
            {copy.result.notOnMyOtt.after}
          </p>
        )}
        {/* 폰(1024px 미만)에서는 이 자리 대신 화면 아래에 붙는 막대를 쓴다(맨 끝의 WatchRow bar) */}
        <div className="hidden lg:block">
          <WatchRow providers={m.providers} title={m.title} onGo={onGo} />
        </div>
      </div>

      <div className="mt-6 flex flex-col px-4 lg:col-start-2 lg:row-span-2 lg:row-start-2 lg:mt-4 lg:px-0">
        <dl className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 text-sm leading-relaxed">
          <div>
            <dt className="text-xs font-medium text-amber-soft">{copy.result.reason}</dt>
            <dd className="mt-1">{m.reason}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-amber-soft">
              {copy.result.overview} · {m.year}
              {copy.result.yearSuffix}
            </dt>
            <dd className="mt-1 text-ink-muted">{m.overview}</dd>
          </div>
          {/* 한줄평 (12/3, docs/designs/comments-v1.md): feelm에서 보고 온 사람이 만족도 카드에서 남긴 글.
              아직 없으면 칸을 숨기지 않고 첫 한줄평 안내를 보여 준다. 서버가 칸을 안 주면(DB 오류·늦음) 칸 전체를 숨긴다 */}
          {m.comments && <Comments movieId={m.id} comments={m.comments} counts={m.comment_counts} onReport={onReport} />}
        </dl>
        {/* AI 고지: 위의 말 걸기와 "고른 이유"는 AI가 쓴 글이다. 카드 바로 아래에 작게 늘 보여 준다 */}
        <p data-testid="ai-notice" className="mt-2 px-1 text-[11px] leading-relaxed text-ink-muted">
          {copy.result.aiNotice}
        </p>

        {/* 고민했던 후보: 펼치면 후보마다 제목·뺀 이유와 함께 포스터·소개가 바로 보인다(하나씩 다시 눌러 펼치지 않는다, 태오 시안 11/30).
            더 끌리는 영화가 있으면 "이 영화로 볼게요"로 결과의 영화를 바꿀 수 있다. 볼 곳이 없는 후보는 버튼 대신 그 이유를 적는다.
            서버가 화면 정보(movie)를 주지 않은 후보는 예전처럼 제목과 뺀 이유만 보인다 */}
        {considered.length > 0 && (
          <div className="mt-3 rounded-2xl border border-line">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                if (!open) onExpand?.();
                setOpen((o) => !o);
              }}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between rounded-2xl px-4 text-sm text-ink"
            >
              {copy.result.considered}
              {/* 화살표는 목록이 펼쳐지는 것과 같은 곡선으로 돈다. 따로 놀지 않고 한 동작으로 읽힌다 */}
              <ChevronDown
                size={18}
                aria-hidden
                className={`text-ink-muted transition-transform duration-500 ease-(--home-ease-linger) motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
              />
            </button>
            {/* 펼침: 의견 남기기의 제자리 펼침과 같은 움직임(home.css의 .home-fold)을 쓴다. 높이가 먼저 열리고 글이 조금 늦게 또렷해지며,
                접을 때는 같은 길로 빨리 접힌다. 전에는 목록이 한 번에 튀어나와 아래 반응 카드가 툭 밀렸다.
                접혀 있는 동안에는 초점이 들어가지 않고 화면 읽기 프로그램에도 읽히지 않는다 */}
            <div
              data-open={open}
              inert={!open}
              // 다 펼쳐진 뒤에 목록이 화면 아래로 잘려 있으면 보이는 곳까지만 내려간다
              onTransitionEnd={(e) => {
                if (open && e.target === e.currentTarget && e.propertyName === "grid-template-rows") e.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" });
              }}
              className="home-fold grid scroll-mb-4"
            >
              <div className="min-h-0 overflow-hidden">
                <ul className={`flex flex-col px-4 pb-4 text-sm leading-relaxed ${onSwap ? "gap-5" : "gap-3"}`}>
                  {considered.map((c) => {
                    // 썸네일은 후보마다 늘 나온다(포스터 경로는 서버가 항상 준다). 소개·바꾸기는 화면 정보(movie)가 있을 때만
                    const cm = c.movie;
                    const canSwap = !!cm && !!onSwap && cm.providers.length > 0;
                    // 내 OTT를 골랐는데 이 후보는 거기에 없을 때. 뺀 이유가 이미 그 얘기면 다시 적지 않는다
                    const notMine = !!cm && canSwap && hasMyOtt && !cm.providers.some((p) => p.is_my_ott) && !c.reason.includes("OTT");
                    return (
                      <li key={c.id}>
                        <p>
                          <span className="font-medium">〈{c.title}〉</span> <span className="text-ink-muted">{c.reason}</span>
                        </p>
                        <div className="mt-2 flex gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={tmdbImage(c.posterPath, "w342")} alt="" width={64} height={96} draggable={false} className="h-24 w-16 shrink-0 rounded-lg object-cover" />
                          <div className="flex min-w-0 flex-1 flex-col">
                            {cm && (
                              <>
                                <p className="text-xs text-ink-muted">
                                  {[`${cm.year}${copy.result.yearSuffix}`, cm.runtime !== null ? `${cm.runtime}${copy.result.runtimeUnit}` : null, cm.genres[0] ?? null].filter(Boolean).join(" · ")}
                                </p>
                                <p className="mt-1 line-clamp-3 text-[13px] leading-5">{cm.overview}</p>
                              </>
                            )}
                            {notMine && <p className="mt-1 text-xs text-ink-muted">{copy.result.swap.notMine}</p>}
                            {!cm || !onSwap ? null : canSwap ? (
                              <button
                                type="button"
                                onClick={() => onSwap(c.id)}
                                className="home-press mt-2 inline-flex min-h-11 cursor-pointer items-center self-start rounded-full border border-white/15 px-4 text-[13px] font-medium text-ink hover:border-amber/50 hover:text-amber-soft"
                              >
                                {copy.result.swap.button}
                              </button>
                            ) : (
                              <p className="mt-1 text-xs text-ink-muted">{copy.result.swap.nowhere}</p>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* 반응 (시안 2026-11-26): 한 줄 질문 아래에 카드 버튼 셋, 그 아래 서비스 의견 남기기 */}
        <div className="mt-8 flex flex-col items-center">
          <p id="react-q" role={feedback ? "status" : undefined} className={`text-sm ${feedback ? "text-amber-soft" : "text-ink-muted"}`}>
            {feedback ? copy.result.feedback.thanks : copy.result.feedback.label}
          </p>

          <div role="group" aria-labelledby="react-q" className="mt-3 grid w-full grid-cols-3 gap-2">
            {/* 추천 만족해요 = 좋아요, 이 영화 제외하기 = 싫어요. 한 번 누르면 고른 쪽만 강조되고 다시 누를 수 없다 */}
            <button type="button" disabled={feedback !== null} onClick={() => give("like")} className={`${card} ${feedback === "like" ? cardOn : feedback ? cardDim : cardOff}`}>
              <ThumbsUp size={20} aria-hidden />
              {copy.result.feedback.like}
            </button>
            <button type="button" disabled={feedback !== null} onClick={() => give("dislike")} className={`${card} ${feedback === "dislike" ? cardOn : feedback ? cardDim : cardOff}`}>
              <Ban size={20} aria-hidden />
              {copy.result.feedback.dislike}
            </button>
            {/* 다른 영화 추천 = 다시 추천받기 (같은 감정·방향으로 다시 요청) */}
            <button type="button" onClick={onRetry} className={`${card} ${cardOff}`}>
              <RefreshCw size={20} aria-hidden />
              {copy.result.retry}
            </button>
          </div>

          {remaining !== undefined && remaining <= SHOW_REMAINING_AT && (
            <p className="mt-3 text-sm text-ink-muted">
              {remaining === 0 ? (
                copy.result.remaining.last
              ) : (
                <>
                  {copy.result.remaining.before}
                  <span className="text-amber-soft">{remaining}</span>
                  {copy.result.remaining.after}
                </>
              )}
            </p>
          )}

          {/* 이 영화 공유하기 (12/23). 복사했거나 실패했을 때만 아래에 한 줄로 알린다. 공유창이 열리면 그 창이 곧 답이다 */}
          <button
            type="button"
            onClick={share}
            className="home-press mt-4 inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/15 px-4 text-sm font-medium text-ink hover:border-amber/50 hover:text-amber-soft"
          >
            <Share2 size={18} aria-hidden />
            {copy.result.share.button}
          </button>
          <p role="status" className={shareNote ? "mt-2 text-center text-sm text-amber-soft" : "sr-only"}>
            {shareNote}
          </p>

          {/* 서비스 의견 남기기 (v1 시안): 눌렀다는 사실만 GA로 보내고, 쓴 내용은 구글폼으로만 간다.
              넓은 화면에서 폼이 펼쳐지면 이 글자 버튼은 접혀 사라진다(같은 자리에 폼이 온다). 접혀 있는 동안에는 눌리지도, 초점이 가지도 않는다 */}
          <div data-open={!inlineOpen} inert={inlineOpen} className="home-fold mt-4 grid">
            <div className="min-h-0 overflow-hidden">
              <button
                ref={opinionTrigger}
                type="button"
                onClick={openOpinion}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm text-ink-muted transition-colors duration-200 hover:text-ink"
              >
                <MessageCircle size={16} aria-hidden />
                {copy.result.opinion}
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
          </div>

          {/* 넓은 화면: 제자리 펼침. 높이가 0에서 내용만큼 늘어나며 나타나고, 닫을 때는 같은 길로 접힌다.
              뒤 화면을 가리지 않고 아래 내용을 밀어 내린다. 접혀 있을 때는 초점이 들어가지 않는다 */}
          <div
            data-open={inlineOpen}
            inert={!inlineOpen}
            // 다 펼쳐진 뒤에 폼 전체가 화면 안에 들어오게 내려간다(펼쳐지는 중에는 아직 높이가 없어서 움직일 곳을 모른다)
            onTransitionEnd={(e) => {
              if (inlineOpen && e.target === e.currentTarget && e.propertyName === "grid-template-rows") e.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }}
            className="home-fold hidden w-full scroll-mb-6 lg:grid"
          >
            <div className="min-h-0 overflow-hidden">
              <section
                ref={opinionSection}
                tabIndex={-1}
                aria-label={copy.result.opinion}
                // 시트처럼 Esc로도 닫을 수 있다
                onKeyDown={(e) => e.key === "Escape" && closeOpinion()}
                className="rounded-2xl border border-line bg-surface text-left outline-none"
              >
                <OpinionFields key={opinionKey} onClose={closeOpinion} />
              </section>
            </div>
          </div>

          <OpinionDialog open={opinion === "sheet"} onClose={closeOpinion} session={opinionKey} />
        </div>

        {/* 볼 수 있는 곳 정보의 출처 (필수). 폰에서는 막대에 자리가 없어서 맨 아래 출처 글 위로 옮겼다(12/10 Figma) */}
        {m.providers.length > 0 && <p className="mt-8 text-center text-[11px] text-ink-muted lg:hidden">{copy.result.watch.source}</p>}
        {/* TMDB 출처 표시 (필수) */}
        <p className="mt-8 text-center text-[11px] leading-relaxed text-ink-muted max-lg:mt-2">
          {copy.result.tmdb}
          <br />
          <span lang="en">{copy.result.tmdbNotice}</span>
        </p>
      </div>
      {/* 폰: 보러 가기는 화면 아래에 붙어 있다. 맨 끝까지 내리면 출처 글 아래 제자리에 선다 */}
      <div className="sticky bottom-0 z-10 mt-6 lg:hidden">
        <WatchRow variant="bar" providers={m.providers} title={m.title} onGo={onGo} />
      </div>
    </div>
  );
}

// 한줄평 칸. 줄마다 쓴 사람이 고른 표정과 신고 버튼이 붙는다.
// 신고: 누르면 신고 창(ReportDialog)이 올라오고, 규칙 위반 사유를 골라 보내면 그 줄을 내 화면에서 바로 숨긴다.
// 의견이 다른 건 신고가 아니라서 사유는 정해진 4개뿐이다 (12/3 태오)
// 제목 옆에 전체 인원, 그 아래에 표정별 인원을 둔다. 3줄만 보여도 몇 명이 어떻게 느꼈는지 알 수 있게 (12/3 태오)
function Comments({ movieId, comments, counts, onReport }: { movieId: number; comments: MovieComment[]; counts?: Record<CommentMood, number>; onReport?: (commentId: number, movieId: number, reason: ReportReason) => void }) {
  const total = counts ? counts.good + counts.okay + counts.bad : 0;
  const parts = (["good", "okay", "bad"] as const).map((mood) => ({ mood, label: copy.result.audienceMood[mood], n: counts?.[mood] ?? 0 }));
  const [hidden, setHidden] = useState<number[]>([]);
  const [reporting, setReporting] = useState<MovieComment | null>(null);
  const [done, setDone] = useState(false);
  const list = comments.filter((c) => !hidden.includes(c.id));

  const report = (c: MovieComment, reason: ReportReason) => {
    setReporting(null);
    setHidden((h) => [...h, c.id]);
    setDone(true);
    onReport?.(c.id, movieId, reason);
  };

  return (
    <div>
      <dt className="flex items-center gap-1.5 text-xs font-medium text-amber-soft">
        <span>{copy.result.audienceTitle}</span>
        {total > 0 && (
          <>
            {dot}
            <span className="tabular-nums">{copy.result.audienceCount(total)}</span>
          </>
        )}
        <InfoTip text={copy.result.audienceSource} />
      </dt>
      <dd className="mt-1 text-ink-muted">
        {total > 0 && (
          // 표정별 인원. 0명인 표정도 자리를 둔다(없어진 게 아니라 아직 없다는 것). 화면 읽기 프로그램은 한 문장으로 읽는다
          <p
            role="img"
            aria-label={copy.result.audienceBreakdown(parts)}
            className="mb-2 flex items-center gap-3 text-xs tabular-nums"
          >
            {parts.map((p) => (
              <span key={p.mood} className={`flex items-center gap-1 ${p.n === 0 ? "opacity-40" : ""}`}>
                <span className="text-amber-soft/80">
                  <MoodFace mood={p.mood} size={14} />
                </span>
                {p.n}
              </span>
            ))}
          </p>
        )}
        {list.length === 0 ? (
          <p>{copy.result.audienceEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {list.map((c) => (
              // 표정은 첫 줄 가운데 높이에 고정한다. 글이 두 줄로 넘어가도 둘째 줄이 표정 아래로 들어가지 않고 글끼리 맞춰진다
              <li key={c.id} className="flex items-start gap-2">
                <span className="mt-[3px] shrink-0 text-amber-soft/80">
                  <MoodFace mood={c.mood} size={16} label={copy.result.audienceMood[c.mood]} />
                </span>
                <span className="min-w-0 flex-1 pt-px">{c.body}</span>
                {onReport && (
                  // 글자는 작게 두되 누르는 곳은 44px. 위아래로 넘치는 만큼 음수 여백으로 줄 간격을 지킨다
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setReporting(c)}
                    className="home-press -my-3 -mr-2 grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-full px-2 text-xs text-ink-muted/70 underline-offset-4 hover:text-ink hover:underline"
                  >
                    {copy.result.report}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p role="status" className={done ? "mt-2 text-xs" : "sr-only"}>
          {done ? copy.result.reported : ""}
        </p>
        {onReport && <ReportDialog comment={reporting} onClose={() => setReporting(null)} onSubmit={report} />}
      </dd>
    </div>
  );
}
