import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ArrowRight, CircleAlert } from "lucide-react";
import { copy } from "@/content/copy";
import { softRise } from "../FirstAsk";
import InfoTip from "../InfoTip";
import RollingHint from "../RollingHint";
import { delay } from "./styles";

// 첫 입력 화면: 제목, 예시 칩, 입력창, 안내 줄. 쓴 글과 보내기는 HomeShell이 들고, 여기서는 보여 주고 누른 것만 알린다

export const INPUT_MAX = 300; // 서버도 같은 값으로 거절한다 (invalid_input)
// 하-1(QA 11/27 "300자를 넘기면 안내 없이 잘려요"): 이만큼 남았을 때부터 입력창 아래에 글자 수를 보여 준다 (v1 시안 값)
const INPUT_COUNT_FROM = INPUT_MAX - 50;
// 12/10 Figma "수정 / B1 한 줄 입력"(멘토 의견 반영): 예시 칩은 테두리 없는 불투명한 면, 모서리 12, 높이 44.
// 아래 입력창이 알약 모양이라 칩은 다른 모양으로 구분한다
const exampleChip =
  "home-press flex h-11 shrink-0 cursor-pointer items-center rounded-xl bg-surface px-4 text-sm text-ink-muted transition-colors duration-200 hover:text-ink";

export default function InputStep({
  draft,
  focused,
  entering,
  onDraft,
  onFocusChange,
  onSend,
  onChip,
  review,
  ott,
}: {
  draft: string;
  focused: boolean; // 입력창에 들어가 있는 동안에는 예시 문장을 멈춘다
  entering: boolean; // 질문 화면(FirstAsk)에서 막 넘어왔는지. 그때만 느긋하게 차례로 떠오른다
  onDraft: (text: string) => void;
  onFocusChange: (focused: boolean) => void;
  onSend: () => void;
  onChip: (text: string, chipId: string) => void;
  review: ReactNode; // 만족도 카드 자리. 물어볼 영화가 없으면 비어 있다
  ott: ReactNode; // 내 OTT 고르기 자리
}) {
  // 첫 화면의 덩이(제목 0 · 안내 1 · 칩 2 · 아래 묶음 3)가 떠오르는 박자. normal = 평소의 지연(초)
  const riseAt = (i: number, normal?: number) =>
    entering
      ? softRise(0.1 + i * 0.24)
      : normal === undefined
        ? undefined
        : delay(normal);

  return (
    <>
      {/* home-say, home-act: 가로로 든 아이패드에서만 왼쪽 단과 오른쪽 단이 된다(home.css). 그 밖에서는 없는 것과 같다 */}
      <div className="home-say contents">
        <h1
          className={`home-rise mt-4 whitespace-pre-line px-8 text-center font-serif text-xl leading-7`}
          style={riseAt(0)}
        >
          {copy.input.title}
        </h1>
        <p
          className={`home-rise mx-auto mt-3 max-w-[300px] px-2 text-center text-sm leading-5 text-ink-muted`}
          style={riseAt(1, 0.06)}
        >
          {copy.input.guide}
        </p>
      </div>
      <div className="home-act contents">
        {/* 글을 쓰지 않아도 되는 가장 쉬운 길. 누르면 그 문장이 바로 보내진다 */}
        {/* 웹(1024px~): 칩은 언제나 위 3개 + 아래 2개, 가운데 정렬(11/27 시안, 12/3 태오). 폰은 그대로다.
          전에는 묶음 폭(440px)으로 맞췄는데 글꼴·화면에 따라 4 + 1이나 2 + 2 + 1로 깨져서, 세 번째 칩 뒤에서 줄을 강제로 바꾼다.
          안내 문장과의 사이는 높이가 넉넉하면 54px (11/27 저녁 시안 "입력 · 펼침 · 1440"). 값은 home.css의 --home-gap-*에 있다 */}
        {/* 줄 바꿈용 빈 칸이 줄 사이 간격을 두 배로 만들지 않게, 웹에서는 줄 간격을 gap 대신 칩의 위아래 여백(4px씩 = 8px)으로 준다 */}
        <ul
          aria-label={copy.input.chipsLabel}
          className="mt-6 flex flex-wrap justify-center gap-2 px-4 lg:mx-auto lg:mt-(--home-gap-chips) lg:w-full lg:gap-y-0 lg:px-0"
        >
          {copy.chips.map((c, i) => (
            <Fragment key={c.id}>
              {i === 3 && (
                <li aria-hidden className="hidden h-0 basis-full lg:block" />
              )}
              <li
                className="home-rise lg:my-1"
                style={riseAt(2, 0.12 + i * 0.04)}
              >
                <button
                  type="button"
                  onClick={() => onChip(c.label, c.id)}
                  className={exampleChip}
                >
                  {c.label}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
        {/* 본 뒤 만족도 카드: '보러 가기'를 누르고 3시간 넘게 지나 다시 왔을 때 한 번 (12/3 태오) */}
        {review}
        {/* 폰에서는 입력창이 화면 아래에 붙고, 넓은 화면에서는 칩 바로 아래에 온다 */}
        {/* 웹: 높이가 넉넉하면 칩 아래 36px에 내 OTT 줄, 그 아래 28px에 입력창이 온다 (11/27 저녁 시안). 낮은 화면은 16px · 8px, 폰은 그대로다 */}
        {/* 질문 화면에서 막 넘어왔을 때만 이 묶음도 맨 마지막 차례로 떠오른다. 평소에는 가만히 있는다 */}
        <div
          className={`home-dock mt-auto flex flex-col gap-2 px-4 pb-2 pt-6 lg:mt-(--home-gap-ott) lg:pt-0 ${entering ? "home-rise" : ""}`}
          style={riseAt(3)}
        >
          <div className="lg:mb-(--home-gap-input)">{ott}</div>
          <form
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              onSend();
            }}
          >
            <label>
              <span className="sr-only">{copy.input.label}</span>
              <input
                value={draft}
                onChange={(e) => onDraft(e.target.value)}
                maxLength={INPUT_MAX}
                aria-invalid={draft.length >= INPUT_MAX ? true : undefined}
                aria-describedby={
                  draft.length >= INPUT_MAX ? "input-limit" : undefined
                }
                onFocus={() => onFocusChange(true)}
                onBlur={() => onFocusChange(false)}
                enterKeyHint="send"
                autoComplete="off"
                className="h-14 w-full rounded-full border border-white/25 bg-surface/80 pl-6 pr-14 text-base text-ink backdrop-blur-md transition-colors duration-300 placeholder:text-ink-muted focus:border-amber/60"
              />
              {/* 예시 문장 (11/30 태오 시안): 아직 아무것도 안 썼을 때만 보인다. 일곱 문장이 돌아가며 굴러 바뀌고, 입력창에 들어가 있는 동안에는 멈춘다.
                진짜 placeholder가 아니라 입력창 위에 얹은 글자다. 글자를 쓰면 placeholder처럼 바로 사라진다(칠 때마다 보는 곳이라 움직임을 넣지 않는다) */}
              {!draft && (
                <RollingHint
                  prefix={copy.input.hintPrefix}
                  items={copy.input.hints}
                  paused={focused}
                />
              )}
            </label>
            <button
              type="submit"
              aria-label={copy.input.submit}
              disabled={!draft.trim()}
              className={`home-press absolute right-1.5 top-1/2 grid size-11 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-amber text-black hover:bg-amber-soft disabled:cursor-default disabled:bg-transparent disabled:text-ink-muted`}
            >
              <ArrowRight size={18} aria-hidden />
            </button>
          </form>
          {/* 하-1 입력창 아래 안내 (v1 시안): 250자부터 글자 수가 보이고, 300자를 다 채우면 더 들어가지 않는 이유를 알려 준다.
            자리를 미리 잡아 두지 않고 뜰 때만 한 줄이 생긴다. 글자를 칠 때마다 보이는 곳이라 움직임은 넣지 않는다 */}
          {draft.length >= INPUT_COUNT_FROM && (
            <div className="flex items-start justify-between gap-3 px-2">
              <p
                id="input-limit"
                role="alert"
                className="flex items-center gap-1.5 text-left text-sm text-danger"
              >
                {draft.length >= INPUT_MAX && (
                  <>
                    <CircleAlert size={14} aria-hidden className="shrink-0" />
                    {copy.input.tooLong}
                  </>
                )}
              </p>
              <p
                className={`shrink-0 text-xs tabular-nums ${draft.length >= INPUT_MAX ? "text-danger" : "text-ink-muted"}`}
              >
                {draft.length} / {INPUT_MAX}
              </p>
            </div>
          )}
        </div>
        {/* 안내 줄과 링크는 입력창 묶음 밖에 둔다(12/22). 세로가 짧은 폰에서 입력창 묶음만 화면 아래에 붙고, 이 줄들은 내리면 보인다 */}
        <div
          className={`flex flex-col gap-2 px-4 pb-5 ${entering ? "home-rise" : ""}`}
          style={riseAt(3)}
        >
          {/* 개인정보 안내 (11/30 태오 시안): 한 줄에는 "내 글이 남나?"만 두고, 어디로 가는지는 ⓘ 말풍선에 둔다.
            화면 아래쪽이라 말풍선은 위로 뜨고, 아이콘이 줄 끝에 있어 오른쪽에 맞춘다 */}
          <p className="mt-1 flex items-center justify-center gap-1.5 text-center text-[11px] leading-relaxed text-ink-muted">
            {copy.input.privacyLine}
            <InfoTip
              text={copy.input.privacyTip}
              label={copy.input.privacyTipLabel}
              side="top"
              align="end"
            />
          </p>
          {/* 처리방침과 약관으로 가는 길. 글자는 작게 두되 누르는 자리는 44px로 넓힌다 */}
          <p className="-mt-2 flex items-center justify-center gap-4 text-[11px] text-ink-muted">
            <Link
              href="/about"
              className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink"
            >
              {copy.input.aboutLink}
            </Link>
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink"
            >
              {copy.input.legalPrivacy}
            </Link>
            <Link
              href="/terms"
              className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink"
            >
              {copy.input.legalTerms}
            </Link>
          </p>
        </div>
      </div>
    </>
  );
}
