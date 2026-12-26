import type { CSSProperties } from "react";
import { copy } from "@/content/copy";
import {
  EMOTIONS,
  MOODS_SHOWN,
  moodsOf,
  type DirectionId,
  type EmotionId,
  type MoodId,
} from "@/types/api";
import FaceIcon from "../FaceIcon";
import {
  defaultOf,
  directionsOf,
  isSure,
  labelOf,
  type Choice,
  type Read,
} from "./directions";
import { delay } from "./styles";

// 질문 단계: 방향 고르기 → 영화의 결 고르기 → (찾는 중). 고른 값과 요청은 HomeShell이 들고, 여기서는 보여 주고 누른 것만 알린다.
// 질문을 더하거나 바꿀 때 고치는 곳은 이 파일과 directions.ts다. 칸 수가 바뀌면 ASK_STEPS와 HomeShell의 askStep도 맞춘다

const ASK_STEPS = 3; // 추천받기까지 답하는 단계: 한 줄, 방향, 결

// 찾는 중에 칩이 흐려지고 살짝 물러나는 전환 (v1 시안: 확 들어와서 천천히 멈춘다)
const WAIT_SHIFT: CSSProperties = {
  transitionDuration: "500ms",
  transitionTimingFunction: "cubic-bezier(0.1, 1, 0.1, 1)",
};
// 12/10 Figma "수정 / 2 방향 고르기": 왼쪽 정렬 목록 줄, 높이 52, 모서리 14, 흰 글자. 강조(AI가 짐작한 방향, 방금 고른 방향)는 면을 그대로 두고 앰버 선 1.5만
const dirRow =
  "home-press home-choice relative flex h-13 w-full cursor-pointer items-center gap-2 rounded-[14px] border-[1.5px] bg-surface px-4 text-left text-sm text-ink";

const bottomLink =
  "mx-auto mt-auto min-h-11 cursor-pointer px-3 text-xs text-ink-muted underline underline-offset-4 hover:text-ink lg:mt-6";

/** 남은 단계 게이지 (12/23 태오): "질문이 더 있나?" 하고 불안하지 않게, 한 줄 → 방향 → 결 세 칸 중 어디인지 보여 준다. step = 찬 칸 수, 0이면 숨긴다 */
export function StepGauge({ step }: { step: number }) {
  return (
    <div
      className={`home-steps ${step > 0 ? "on" : ""}`}
      {...(step > 0
        ? {
            role: "progressbar",
            "aria-label": copy.direction.stepsLabel,
            "aria-valuemin": 0,
            "aria-valuemax": ASK_STEPS,
            "aria-valuenow": step,
            "aria-valuetext": copy.direction.stepsText(step, ASK_STEPS),
          }
        : { "aria-hidden": true })}
    >
      {Array.from({ length: ASK_STEPS }, (_, i) => (
        <span key={i} className={i < step ? "full" : ""} />
      ))}
    </div>
  );
}

/** 누른 곳 옆에서 차례로 뛰는 점 세 개. at = 놓을 자리 */
function Dots({ at }: { at: string }) {
  return (
    <span
      aria-hidden
      className={`home-dots absolute ${at} flex -translate-y-1/2 gap-1`}
    >
      <span className="size-1.5 rounded-full bg-amber-soft" />
      <span className="size-1.5 rounded-full bg-amber-soft" />
      <span className="size-1.5 rounded-full bg-amber-soft" />
    </span>
  );
}

export default function AskStep({
  read,
  asking,
  fixing,
  pending,
  moodPick,
  skipped,
  slow,
  onDirection,
  onMood,
  onBack,
  onWrongEmotion,
  onEmotion,
  onRewrite,
}: {
  read: Read;
  asking: Choice | null; // 결을 묻는 중이면 그때 고른 방향, 아니면 방향 칩을 보여 준다
  fixing: boolean; // 읽은 감정이 틀려 다른 감정을 고르는 중
  pending: DirectionId | null; // 추천을 기다리는 중이면 고른 방향
  moodPick: MoodId | "skip" | null;
  skipped: boolean; // "그냥 골라 주세요"를 눌렀는지
  slow: boolean;
  onDirection: (direction: DirectionId, isSkip: boolean) => void;
  onMood: (mood: MoodId | null) => void;
  onBack: () => void;
  onWrongEmotion: () => void;
  onEmotion: (emotion: EmotionId) => void;
  onRewrite: () => void;
}) {
  if (fixing)
    return (
      <>
        {/* 다른 감정 고르기 (12/26 태오): 쓴 문장은 그대로 두고 감정만 바꾼다. 읽었던 감정은 앰버 선으로 보여 주고, 다시 누르면 그대로 돌아간다 */}
        <p
          id="fix-q"
          className="home-rise mt-5 text-center font-serif text-xl leading-8 text-balance break-keep"
        >
          {copy.direction.fix.question}
        </p>
        <ul aria-labelledby="fix-q" className="mt-6 grid grid-cols-2 gap-2">
          {EMOTIONS.map((emotion, i) => (
            <li
              key={emotion}
              className="home-rise"
              style={delay(0.08 + i * 0.03)}
            >
              <button
                type="button"
                onClick={() => onEmotion(emotion)}
                aria-current={
                  (isSure(read) && read.emotion === emotion) || undefined
                }
                className={`${dirRow} justify-center ${isSure(read) && read.emotion === emotion ? "border-amber" : "border-transparent hover:border-white/15"}`}
              >
                {copy.direction.fix.labels[emotion]}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onRewrite} className={bottomLink}>
          {copy.direction.fix.rewrite}
        </button>
      </>
    );
  return (
    <>
      {asking ? (
        <>
          {/* 영화의 결 한 번 더 묻기 (12/23 태오). 고른 칩의 문장을 받아 주고, 그 방향 안에서 사연에 어울리는 결 세 가지를 보여 준다 */}
          <div className="home-rise mt-5 text-center">
            <p className="text-balance font-serif text-xl leading-8">
              {copy.direction.mood.echo(labelOf(read, asking.direction))}
            </p>
            <p id="mood-q" className="mt-1 text-sm text-ink-muted">
              {copy.direction.mood.question}
            </p>
          </div>
          <ul
            aria-labelledby="mood-q"
            className="mt-6 flex flex-col items-stretch gap-2"
          >
            {moodsOf(asking.direction, read.moods).map((mood, i) => {
              const on = pending !== null && moodPick === mood;
              return (
                <li
                  key={mood}
                  className="home-rise"
                  style={delay(0.08 + i * 0.06)}
                >
                  <button
                    type="button"
                    disabled={pending !== null}
                    onClick={() => onMood(mood)}
                    style={pending ? WAIT_SHIFT : undefined}
                    className={`${dirRow} ${on ? "border-amber" : "border-transparent hover:border-white/15"} disabled:cursor-default ${pending && !on ? "scale-[0.98] opacity-40" : ""}`}
                  >
                    {on && (
                      <>
                        <span aria-hidden className="home-wait-glow" />
                        <Dots at="right-4 top-1/2" />
                      </>
                    )}
                    {copy.direction.mood.labels[mood]}
                  </button>
                </li>
              );
            })}
            {(!pending || moodPick === "skip") && (
              <li
                className="home-rise"
                style={delay(
                  0.08 + MOODS_SHOWN * 0.06,
                )}
              >
                <button
                  type="button"
                  disabled={pending !== null}
                  onClick={() => onMood(null)}
                  className={`flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full text-sm transition-colors duration-200 disabled:cursor-default ${pending ? "text-amber-soft" : "text-ink-muted hover:text-ink"}`}
                >
                  <span className="relative">
                    {copy.direction.mood.skip}
                    {pending && <Dots at="left-full top-1/2 ml-2.5" />}
                  </span>
                </button>
              </li>
            )}
          </ul>
        </>
      ) : (
        <>
          {/* 감정 방향 한 번 묻기 (v1 시안). 읽은 감정을 말해 주고, 그 감정에 맞는 방향 칩을 보여 준다 */}
          {/* 감정을 못 읽었거나 두 감정 사이에서 헷갈리면 "지금 마음이 ○○" 줄 없이 질문이 제목 자리에 온다 */}
          <div className="home-rise mt-5 text-center">
            {!isSure(read) ? (
              <p id="dir-q" className="font-serif text-xl leading-8">
                {copy.direction.question}
              </p>
            ) : (
              <>
                <p className="font-serif text-xl leading-8">
                  {copy.direction.lead}{" "}
                  <span className="text-amber-soft">
                    {copy.direction.feel[read.emotion]}
                  </span>
                </p>
                <p id="dir-q" className="mt-1 text-sm text-ink-muted">
                  {copy.direction.question}
                </p>
              </>
            )}
          </div>
          <ul
            aria-labelledby="dir-q"
            className="mt-6 flex flex-col items-stretch gap-2"
          >
            {directionsOf(read).map((dir, i) => {
              // AI가 문장에서 짐작한 방향은 미리 강조해 둔다. 맞아도 한 번은 묻는다. 고른 뒤에는 고른 칩만 강조한다.
              // 하-2(QA 11/27 "그냥 골라 주세요를 누르면 위 칩이 저절로 눌린 것처럼 보여요"):
              // 건너뛰었을 때는 어떤 칩도 켜지 않는다. 서버에는 짐작한 방향을 보내지만, 사용자가 누른 건 칩이 아니기 때문이다
              const on = pending
                ? !skipped && pending === dir
                : read.guess === dir;
              return (
                <li
                  key={dir}
                  className="home-rise"
                  style={delay(0.08 + i * 0.06)}
                >
                  {/* 왼쪽 표정은 방향의 종류를 한눈에 알려 준다 */}
                  <button
                    type="button"
                    disabled={pending !== null}
                    onClick={() => onDirection(dir, false)}
                    style={pending ? WAIT_SHIFT : undefined}
                    className={`${dirRow} ${on ? "border-amber" : "border-transparent hover:border-white/15"} disabled:cursor-default ${pending && !on ? "scale-[0.98] opacity-40" : ""}`}
                  >
                    {/* 중-8 찾는 중: 고른 칩이 숨 쉬듯 빛나고, 오른쪽(표정 아이콘의 반대편)에서 점 세 개가 차례로 뛴다. 나머지 칩은 흐려지며 물러난다 */}
                    {pending && on && (
                      <>
                        <span aria-hidden className="home-wait-glow" />
                        <Dots at="right-4 top-1/2" />
                      </>
                    )}
                    <FaceIcon kind={dir} className="shrink-0" />
                    {labelOf(read, dir)}
                  </button>
                </li>
              );
            })}
            {/* 칩을 골랐으면 이 줄은 사라지고, 이 줄을 눌렀으면 이 줄이 "누른 곳"으로 남는다: 글자가 켜지고 옆에서 점 세 개가 뛴다.
            점은 글자 옆에 겹쳐 놓아서, 나타날 때 글자가 옆으로 밀리지 않는다 */}
            {(!pending || skipped) && (
              <li
                className="home-rise"
                style={delay(0.08 + directionsOf(read).length * 0.06)}
              >
                <button
                  type="button"
                  disabled={pending !== null}
                  onClick={() =>
                    onDirection(read.guess ?? defaultOf(read), true)
                  }
                  className={`flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full text-sm transition-colors duration-200 disabled:cursor-default ${pending ? "text-amber-soft" : "text-ink-muted hover:text-ink"}`}
                >
                  <span className="relative">
                    {copy.direction.skip}
                    {pending && <Dots at="left-full top-1/2 ml-2.5" />}
                  </span>
                </button>
              </li>
            )}
          </ul>
        </>
      )}
      {pending ? (
        // 방향을 고른 뒤 추천을 기다리는 동안: 화면은 그대로 두고 칩 아래에 이 한 줄이 뜬다.
        // 문구가 바뀌면 다시 떠올라서, 바뀐 걸 눈치챌 수 있다
        <p
          key={slow ? "slow" : "find"}
          role="status"
          className="home-rise mt-6 text-center font-serif text-lg leading-7"
        >
          {slow ? copy.reading.slow : copy.reading.finding}
        </p>
      ) : (
        <button
          type="button"
          onClick={asking ? onBack : onWrongEmotion}
          className={bottomLink}
        >
          {asking
            ? copy.direction.mood.back
            : isSure(read)
              ? copy.direction.notThis
              : copy.direction.fix.open}
        </button>
      )}
    </>
  );
}
