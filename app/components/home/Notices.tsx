import { RotateCw } from "lucide-react";
import { copy } from "@/content/copy";
import type { ClientError } from "@/lib/client/api";
import { tmdbImage } from "@/lib/client/tmdb";
import type { TodayMovie } from "@/lib/client/today";
import { openExternal } from "@/lib/client/toss";
import { chip, delay } from "./styles";

// 추천 대신 나오는 안내 화면 셋: 상담 안내(위기), 오류, 더 보여 줄 영화가 없음

// 다시 시도해도 소용없는 오류(오늘은 쉬어요, 입력 문제)에는 "다시 시도" 버튼을 보여 주지 않는다
const RETRYABLE: ClientError[] = [
  "timeout",
  "ai_invalid",
  "no_provider",
  "network",
];

/** 힘든 마음이 느껴지는 글이면 영화보다 먼저 나오는 상담 안내 */
export function CrisisNotice({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center px-6 pb-6 text-center">
      <h1 className={`home-rise mt-6 font-serif text-xl leading-8`}>
        {copy.crisis.title}
      </h1>
      <p
        className={`home-rise mx-auto mt-3 max-w-[300px] text-sm leading-relaxed text-ink-muted`}
        style={delay(0.08)}
      >
        {copy.crisis.body}
      </p>
      {/* 109는 번호만 크게 안내한다. 폰·PC 모두 전화 걸기 버튼은 두지 않는다 (설계 문서 1.10.4, 11/27 PO 결정) */}
      <div
        className={`home-rise mt-8 flex w-full flex-col items-center gap-1`}
        style={delay(0.16)}
      >
        <p className="font-serif text-5xl font-semibold leading-none text-amber-soft">
          109
        </p>
        <p className="mt-2 text-sm text-ink-muted">{copy.crisis.pcHint}</p>
      </div>
      {/* 같은 문장으로 위기 확인만 건너뛰고 감정 읽기부터 다시 한다 */}
      <button
        type="button"
        onClick={onContinue}
        className={`${chip} mt-auto w-full justify-center lg:mt-10`}
      >
        {copy.crisis.next}
      </button>
    </div>
  );
}

export function ErrorNotice({
  error,
  today,
  onToday,
  onRetry,
  onReset,
}: {
  error: ClientError;
  today: TodayMovie[]; // 오늘 만난 영화. 하루 한도를 다 썼을 때만 보여 준다
  onToday: (movie: TodayMovie) => void;
  onRetry: () => void;
  onReset: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center px-6 pb-6 text-center"
    >
      <h1
        className={`home-rise mt-6 whitespace-pre-line font-serif text-xl leading-8`}
      >
        {copy.error.messages[error]}
      </h1>
      {/* 하루 한도를 다 썼을 때: 막다른 길 대신 오늘 만난 영화를 다시 보여 주고 바로 보러 가게 한다 (12/3 태오) */}
      {error === "daily_cap" && today.length > 0 && (
        <section
          aria-labelledby="today-label"
          className="home-rise mt-8 w-full text-left"
          style={delay(0.04)}
        >
          <h2 id="today-label" className="text-sm text-ink-muted">
            {copy.today.label}
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {today.map((m) => (
              <li
                key={m.id}
                className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface/70 p-2 pr-3"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={tmdbImage(m.poster, "w92")}
                  alt=""
                  width={40}
                  height={60}
                  className="h-15 w-10 shrink-0 rounded-md object-cover"
                />
                <span className="min-w-0 flex-1 truncate text-base text-ink">
                  {m.title}
                </span>
                {m.go && (
                  <a
                    href={m.go.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      onToday(m);
                      openExternal(e, m.go?.url ?? ""); // 토스에서는 openURL로 연다. 웹에서는 링크의 새 탭 동작 그대로
                    }}
                    className="home-press inline-flex min-h-11 shrink-0 items-center rounded-full border border-white/15 px-3.5 text-sm text-ink hover:border-amber/50 hover:text-amber-soft"
                  >
                    {copy.ott.names[m.go.id]}
                    {copy.today.go}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div
        className={`home-rise mt-auto flex w-full flex-col gap-2 lg:mt-10`}
        style={delay(0.08)}
      >
        {RETRYABLE.includes(error) && (
          <button
            type="button"
            onClick={onRetry}
            className={`home-press flex min-h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-amber text-base font-semibold text-black hover:bg-amber-soft`}
          >
            <RotateCw size={18} aria-hidden />
            {copy.error.retry}
          </button>
        )}
        <button
          type="button"
          onClick={onReset}
          className={`${chip} w-full justify-center`}
        >
          {copy.error.back}
        </button>
      </div>
    </div>
  );
}

export function NoMoreNotice({
  onReset,
  onBack,
}: {
  onReset: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center px-6 pb-6 text-center">
      <h1
        role="status"
        className="home-rise mt-6 whitespace-pre-line font-serif text-xl leading-8"
      >
        {copy.noMore.message}
      </h1>
      <div
        className="home-rise mt-auto flex w-full flex-col gap-2 lg:mt-10"
        style={delay(0.08)}
      >
        <button
          type="button"
          onClick={onReset}
          className="home-press flex min-h-14 w-full cursor-pointer items-center justify-center rounded-full bg-amber text-base font-semibold text-black hover:bg-amber-soft"
        >
          {copy.noMore.fresh}
        </button>
        <button
          type="button"
          onClick={onBack}
          className={`${chip} w-full justify-center`}
        >
          {copy.noMore.back}
        </button>
      </div>
    </div>
  );
}
