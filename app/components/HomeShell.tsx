"use client";

import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import { ArrowRight, CircleAlert, RotateCw } from "lucide-react";
import {
  EMOTION_DIRECTIONS,
  UNKNOWN_DIRECTIONS,
  directionOptions,
  MAX_DISLIKED,
  type CommentMood,
  MAX_LIKED,
  MAX_PASSED,
  MAX_SHOWN,
  type DirectionId,
  type EmotionId,
  type OttId,
  type Provider,
  type RecommendSuccess,
  type Reject,
  type ReportReason,
  type SeenMovie,
  DIRECTION_MOODS,
  type MoodId,
} from "@/types/api";
import { copy } from "@/content/copy";
import {
  requestEmotion,
  requestRecommend,
  sendComment,
  sendReport,
  warm,
  type ClientError,
} from "@/lib/client/api";
import {
  MY_OTT_KEY,
  ottValue,
  setMyOttProperty,
  track,
} from "@/lib/client/analytics";
import { nextRecIndex } from "@/lib/client/recIndex";
import {
  DISLIKED_KEY,
  LIKED_KEY,
  PASSED_KEY,
  SEEN_KEY,
  addPassed,
  addSeen,
  cleanSeen,
  passedForRequest,
  seenForRequest,
} from "@/lib/client/seen";
import { useStored } from "@/lib/client/storage";
import {
  TODAY_KEY,
  addToday,
  cleanToday,
  type TodayMovie,
} from "@/lib/client/today";
import { tmdbImage } from "@/lib/client/tmdb";
import { initToss, onTossBack, openExternal } from "@/lib/client/toss";
import {
  REVIEW_ASKED_KEY,
  WATCHED_KEY,
  addAsked,
  addWatched,
  cleanAsked,
  cleanWatched,
  dueReview,
  type Watched,
} from "@/lib/client/watched";
import FaceIcon from "./FaceIcon";
import ReviewCard, { type AfterMood } from "./ReviewCard";
import FirstAsk, { softRise } from "./FirstAsk";
import Journal from "./Journal";
import TabBar from "./TabBar";
import { journalMovies, writeMood, writeResult } from "@/lib/client/journal";
import { addToDrawer } from "@/lib/client/drawer";
import InfoTip from "./InfoTip";
import Orb, { type OrbState } from "./Orb";
import OttPicker from "./OttPicker";
import Picking, { shownRejects } from "./Picking";
import Result, { type Considered, type Feedback } from "./Result";
import RollingHint from "./RollingHint";
import "./home.css";

// input 입력 → reading 감정 읽는 중 → direction 방향 한 번 묻기 → (추천을 기다린다) → picking 고르는 과정 연출 → result 결과(1편)
// finding: 다시 추천받기로 추천만 다시 기다릴 때
// welcome: 내 OTT를 고른 적 없는 사람에게 input보다 먼저 나오는 질문 하나짜리 화면 (11/30 태오 비교 시안)
// crisis: 힘든 마음이 느껴지는 글이면 영화보다 상담 안내가 먼저 나온다 / error: 오류
// noMore: "다른 영화 추천"을 거듭 눌러 이 감정·방향으로 보여 줄 영화가 더 없을 때의 안내 (11/27 태오 시안)
type Phase =
  | "welcome"
  | "input"
  | "reading"
  | "direction"
  | "finding"
  | "picking"
  | "crisis"
  | "error"
  | "noMore"
  | "result";
type Sent = { text: string; chipId?: string };
// 서버가 읽은 감정. guess = AI가 문장에서 짐작한 방향(칩을 미리 강조), keywords = 문장 속 감정 단어(밑줄)
// unknown: 감정을 못 읽었을 때(태오 시안 11/30). 감정을 되묻지 않고 어느 감정에도 통하는 방향 칩 넷을 바로 보여 준다.
// 이때 emotion은 자리만 채운 값이고, 실제로 보내는 감정은 고른 방향에 맞춰 UNKNOWN_EMOTION_OF에서 정한다
type Read = {
  emotion: EmotionId;
  guess: DirectionId | null;
  keywords: string[];
  unknown?: boolean;
};
// 서버는 감정과 방향을 같이 받는다. 감정 없이 방향만 고른 사람에게는 그 방향을 가진 감정 중 가장 무난한 쪽을 쓴다(시안의 UNKNOWN_LINEUP과 같다)
const UNKNOWN_EMOTION_OF: Partial<Record<DirectionId, EmotionId>> = {
  rest: "tired",
  laugh: "tired",
  thrill: "listless",
  energy: "tired",
};
// 문장에서 읽은 바람(guess)이 그 감정의 칩 목록에 없으면 맨 앞에 칩을 하나 더한다(설계 v2: "외로운데 힘 나는 영화"에 힘 얻기 칩이 없던 문제)
const directionsOf = (r: Read): DirectionId[] => {
  const options = directionOptions(r.emotion, !r.unknown);
  return r.guess && !options.includes(r.guess)
    ? [r.guess, ...options]
    : options;
};
const defaultOf = (r: Read) =>
  r.unknown ? UNKNOWN_DIRECTIONS[0] : EMOTION_DIRECTIONS[r.emotion].default;
const labelOf = (r: Read, dir: DirectionId) =>
  r.unknown
    ? ((copy.direction.unknownLabels as Partial<Record<DirectionId, string>>)[
        dir
      ] ?? copy.direction.anyLabels[dir])
    : ((
        copy.direction.labels[r.emotion] as Partial<Record<DirectionId, string>>
      )[dir] ?? copy.direction.anyLabels[dir]);
// emotionRead: false = 감정을 못 읽어 emotion이 자리만 채운 값. 서버에 그대로 알려, 건네는 말이 감정을 단정하지 않게 한다(12/12)
// skipped: true = "그냥 골라 주세요"로 정해진 방향. 서버에 알려, 건네는 말이 사용자가 그 방향을 고른 것처럼 말하지 않게 한다(12/12)
type Choice = {
  emotion: EmotionId;
  direction: DirectionId;
  emotionRead?: false;
  skipped?: true;
  mood?: MoodId; // 방향을 고른 뒤 한 번 더 물어 고른 영화의 결(12/23). 알아서 골라 주세요면 없다
};
// 만족도 카드 이벤트에 붙이는 값: 그 영화를 추천받았을 때의 추천 번호·감정·방향 칩. 예전 기록에는 없어서 그때는 보내지 않는다(track이 undefined를 뺀다)
const reviewContext = (w: Watched) => ({
  recommendation_id: w.rec_id,
  emotion: w.emotion,
  direction: w.direction,
});
// 오류 화면의 "다시 시도"가 어느 단계를 다시 할지 기억한다. again = "다른 영화 추천"으로 보낸 요청인지
type Step =
  | { kind: "emotion"; skipCrisisCheck?: boolean }
  | {
      kind: "recommend";
      choice: Choice;
      emotionWaitMs: number;
      again?: boolean;
    };

const INPUT_MAX = 300; // 서버도 같은 값으로 거절한다 (invalid_input)
// 하-1(QA 11/27 "300자를 넘기면 안내 없이 잘려요"): 이만큼 남았을 때부터 입력창 아래에 글자 수를 보여 준다 (v1 시안 값)
const INPUT_COUNT_FROM = INPUT_MAX - 50;
const LEAVE_MS = 150; // 화면이 바뀔 때 나가는 내용이 흐려지는 시간
const MIN_READING_MS = 1500; // 응답이 빨라도 읽는 장면은 이만큼 보여 준다 (v1 시안 값)
const MIN_FINDING_MS = 700; // 다시 추천받기에서 문구가 번쩍 지나가지 않게 하는 최소 시간
const SLOW_AFTER_MS = 10_000; // 이만큼 넘게 기다리면 문구를 바꾼다
// 중-8: 방향을 고른 뒤에는 더 일찍 문구를 바꿔, 멈춘 게 아니라 아직 일하는 중임을 다시 알린다 (v1 시안 값)
const FINDING_SLOW_MS = 3500;
// 찾는 중에 칩이 흐려지고 살짝 물러나는 전환 (v1 시안: 확 들어와서 천천히 멈춘다)
const WAIT_SHIFT: CSSProperties = {
  transitionDuration: "500ms",
  transitionTimingFunction: "cubic-bezier(0.1, 1, 0.1, 1)",
};
const NO_REJECTS: Reject[] = []; // 응답에 연출용 후보가 없을 때 쓰는 빈 목록 (매번 새로 만들지 않게 밖에 둔다)

// 결과 화면의 "다른 후보도 고민했어요"에 넣을 후보: 고르는 과정 연출에 나온 후보 그대로다(0~4편, 우현 결정 11/27).
// 연출에서 지나간 후보를 결과에서 다시 볼 수 있게 하는 칸이라, 연출과 같은 목록(shownRejects)을 쓴다.
// 1편뿐이어도 보여 주고, 한 편도 없으면 칸 자체가 나오지 않는다.
// 후보로 바꾼 뒤(swapId)에는 바꾼 영화가 빠지고, 처음 추천작이 맨 앞에 "처음에 골라 드린 영화예요"로 들어간다(태오 시안 11/30)
function consideredOf(
  result: RecommendSuccess,
  swapId: number | null,
): Considered[] {
  const list = shownRejects(result.rejects ?? NO_REJECTS, result.movie.id).map(
    (r) => ({
      id: r.id,
      title: r.title,
      posterPath: r.poster_path,
      reason: r.reason,
      movie: r.movie,
    }),
  );
  if (swapId === null) return list;
  const first = {
    id: result.movie.id,
    title: result.movie.title,
    posterPath: result.movie.poster_path,
    reason: copy.result.swap.first,
    movie: result.movie,
  };
  return [first, ...list.filter((c) => c.id !== swapId)];
}

// 후보로 바꿨으면 그 영화를 주인공으로 한 결과. 나머지(말 걸기·추천 번호·GA 값)는 처음 결과 그대로 쓴다
function viewOf(
  result: RecommendSuccess,
  swapId: number | null,
): RecommendSuccess {
  const movie =
    swapId === null
      ? undefined
      : result.rejects?.find((r) => r.id === swapId)?.movie;
  if (!movie) return result;
  return {
    ...result,
    movie,
    meta: {
      ...result.meta,
      on_my_ott: movie.providers.some((p) => p.is_my_ott),
    },
  };
}

// 다시 시도해도 소용없는 오류(오늘은 쉬어요, 입력 문제)에는 "다시 시도" 버튼을 보여 주지 않는다
const RETRYABLE: ClientError[] = [
  "timeout",
  "ai_invalid",
  "no_provider",
  "network",
];

const chipBase =
  "home-press flex min-h-11 shrink-0 cursor-pointer items-center rounded-full border px-3.5 text-sm";
const chipOff =
  "border-white/15 bg-surface/70 text-ink hover:border-amber/50 hover:text-amber-soft";
const chip = `${chipBase} ${chipOff}`;
// 12/10 Figma "수정 / B1 한 줄 입력"(멘토 의견 반영): 예시 칩은 테두리 없는 불투명한 면, 모서리 12, 높이 44.
// 아래 입력창이 알약 모양이라 칩은 다른 모양으로 구분한다
const exampleChip =
  "home-press flex h-11 shrink-0 cursor-pointer items-center rounded-xl bg-surface px-4 text-sm text-ink-muted transition-colors duration-200 hover:text-ink";
// 12/10 Figma "수정 / 2 방향 고르기": 왼쪽 정렬 목록 줄, 높이 52, 모서리 14, 흰 글자. 강조(AI가 짐작한 방향, 방금 고른 방향)는 면을 그대로 두고 앰버 선 1.5만
const dirRow =
  "home-press relative flex h-13 w-full cursor-pointer items-center gap-2 rounded-[14px] border-[1.5px] bg-surface px-4 text-left text-sm text-ink";
const delay = (s: number) => ({ "--rise-delay": `${s}s` }) as CSSProperties;

// ── 뒤로 가기 (QA 중-6) ──
// 주소는 그대로 두고 브라우저 방문 기록에 단계만 쌓는다. 그래야 뒤로 가기가 사이트 밖이 아니라 앞 단계로 간다.
// 깊이 0 = 입력 화면, 1 = 문장을 보낸 뒤(읽는 중·방향 고르기·상담 안내·오류), 2 = 추천 결과
// 사용자가 쓴 문장은 방문 기록에 넣지 않는다. 깊이 숫자만 넣는다.
const historyDepth = () =>
  typeof window === "undefined"
    ? 0
    : Number((window.history.state as { feelm?: number } | null)?.feelm ?? 0);
// 앞 단계에서 더 깊은 단계로 처음 넘어갈 때만 한 칸 쌓는다. 같은 깊이 안에서 화면이 바뀔 때(다시 추천받기 등)는 쌓지 않는다
const deepenHistory = (depth: number) => {
  if (historyDepth() < depth) window.history.pushState({ feelm: depth }, "");
};

const ASK_STEPS = 3; // 추천받기까지 답하는 단계: 한 줄, 방향, 결

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 문장에서 읽은 감정 단어에만 밑줄을 긋는다 (v1 시안). 서버가 문장에 실제로 있는 단어만 보내 준다
function Underlined({ text, words }: { text: string; words: string[] }) {
  const hit = words
    .map((w) => ({ w, at: text.indexOf(w) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0];
  if (!hit) return <>{text}</>;
  return (
    <>
      {text.slice(0, hit.at)}
      <span className="text-ink underline decoration-amber decoration-2 underline-offset-4">
        {text.slice(hit.at, hit.at + hit.w.length)}
      </span>
      {text.slice(hit.at + hit.w.length)}
    </>
  );
}

// 첫 화면. 가운데 오브 하나가 계속 이어지고, 그 아래 내용만 단계마다 바뀐다 (v1 시안의 흐름).
export default function HomeShell() {
  const [phase, setPhase] = useState<Phase>("input");
  const [draft, setDraft] = useState("");
  const [journal, setJournal] = useState(false); // 기록 종이 (12/21)
  const [said, setSaid] = useState(""); // 방금 보낸 문장 (읽는 중 화면에 다시 보여 준다)
  const [inputFocused, setInputFocused] = useState(false); // 입력창에 들어가 있는 동안에는 예시 문장을 멈춘다
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<ClientError | null>(null);
  const [read, setRead] = useState<Read | null>(null); // 읽은(또는 사용자가 직접 고른) 감정
  const [pending, setPending] = useState<DirectionId | null>(null); // 방향을 고르고 추천을 기다리는 중이면 그 방향
  // 하-2: 칩을 직접 고르지 않고 "그냥 골라 주세요"로 넘어갔는지. 이때는 칩이 아니라 그 줄에 "찾는 중" 표시를 한다
  const [skipped, setSkipped] = useState(false);
  // 방향 칩을 고르면 추천을 바로 찾지 않고 영화의 결을 한 번 더 묻는다(12/23 태오). asking = 그때 고른 감정과 방향.
  // moodPick = 그 질문에서 누른 것("skip"은 알아서 골라 주세요). 찾는 중 표시를 누른 줄에 붙이는 데 쓴다
  const [asking, setAsking] = useState<Choice | null>(null);
  const [moodPick, setMoodPick] = useState<MoodId | "skip" | null>(null);
  const [result, setResult] = useState<RecommendSuccess | null>(null);
  // 결과 화면에서 "이 영화로 볼게요"로 바꾼 후보의 영화 ID (태오 시안 11/30). 새 결과가 오면 풀린다
  const [swapId, setSwapId] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  // 내 OTT는 브라우저에 기억한다. null = 아직 고른 적 없음, 빈 배열 = "상관없어요"
  const [myOtt, setMyOtt, ottReady] = useStored<OttId[] | null>(
    MY_OTT_KEY,
    null,
  );
  // 최근 추천받은 영화 (lib/client/seen.ts). 추천 요청에 실어 보내면 서버가 그 영화들을 빼고 고른다.
  // 저장된 값은 깨졌을 수 있어 한 번 걸러서 쓴다. 읽지 못하면 빈 목록이고, 추천은 그대로 된다.
  // 질문 하나짜리 첫 화면: 저장된 값을 읽은 직후 한 번만 정한다. 고른 적이 없으면(null) 첫 화면보다 먼저 보여 준다.
  // 그 화면에서 로고 칩을 누르면 myOtt가 바로 채워지므로, "지금 null인지"를 계속 보면 누르자마자 화면이 넘어가 버린다. 그래서 처음 한 번만 본다
  const [firstChecked, setFirstChecked] = useState(false);
  if (ottReady && !firstChecked) {
    setFirstChecked(true);
    if (myOtt === null) setPhase("welcome");
  }
  // 질문 화면에서 막 넘어온 첫 화면인지. 그때만 내용이 위에서부터 느긋하게 차례로 떠오른다(질문 화면과 같은 박자).
  // 문장을 한 번 보낸 뒤에는 첫 화면으로 돌아와도 평소처럼 나온다
  const [entering, setEntering] = useState(false);
  // 첫 화면의 덩이(제목 0 · 안내 1 · 칩 2 · 아래 묶음 3)가 떠오르는 박자. normal = 평소의 지연(초)
  const riseAt = (i: number, normal?: number) =>
    entering
      ? softRise(0.1 + i * 0.24)
      : normal === undefined
        ? undefined
        : delay(normal);
  const [storedSeen, saveSeen] = useStored<unknown>(SEEN_KEY, null);
  // 요청을 만드는 recommend는 useCallback이라 상태로 읽으면 옛 목록을 붙잡을 수 있다.
  // 그래서 ref에 두고, 저장할 때 바로 같이 바꾼다. 결과가 뜬 직후 "다른 영화 추천"을 눌러도 방금 본 영화가 빠진다
  const seen = useRef<SeenMovie[]>([]);
  useEffect(() => {
    seen.current = cleanSeen(storedSeen); // 처음 읽었을 때와 다른 탭에서 바뀌었을 때
  }, [storedSeen]);
  // "이 영화 제외하기"(싫어요)를 누른 영화. seen과 같은 방식으로 기억하고 보낸다(최대 MAX_DISLIKED편). 서버가 추천과 후보 모두에서 뺀다.
  // ref에 두는 이유도 같다: 싫어요를 누른 직후 "다른 영화 추천"을 눌러도 그 요청에 방금 영화가 들어가야 한다
  const [storedDisliked, saveDisliked] = useStored<unknown>(DISLIKED_KEY, null);
  const disliked = useRef<SeenMovie[]>([]);
  useEffect(() => {
    disliked.current = cleanSeen(storedDisliked, MAX_DISLIKED);
  }, [storedDisliked]);
  // 본 뒤 '좋아졌어요'라고 한 영화(최대 MAX_LIKED편). 서버가 결이 비슷한 영화를 조금 앞세운다. ref에 두는 이유는 위와 같다
  const [storedLiked, saveLiked] = useStored<unknown>(LIKED_KEY, null);
  const liked = useRef<SeenMovie[]>([]);
  useEffect(() => {
    liked.current = cleanSeen(storedLiked, MAX_LIKED);
  }, [storedLiked]);
  // 5편 목록에 나왔지만 뽑히지 않은 영화(최대 MAX_PASSED편, 12/22). 서버가 빼지는 않고 뒤로 미룬다. ref에 두는 이유는 위와 같다
  const [storedPassed, savePassed] = useStored<unknown>(PASSED_KEY, null);
  const passed = useRef<SeenMovie[]>([]);
  useEffect(() => {
    passed.current = cleanSeen(storedPassed, MAX_PASSED);
  }, [storedPassed]);
  // 본 뒤 만족도 카드 (lib/client/watched.ts). '보러 가기'를 누른 영화와 이미 물어본 영화를 기억한다
  const [storedWatched, saveWatched, watchedReady] = useStored<unknown>(
    WATCHED_KEY,
    null,
  );
  // 오늘 추천받은 영화 (lib/client/today.ts). 하루 한도를 다 쓰면 "오늘은 여기까지예요" 아래에 다시 보여 준다
  const [storedToday, saveToday] = useStored<unknown>(TODAY_KEY, null);
  const [storedAsked, saveAsked] = useStored<unknown>(REVIEW_ASKED_KEY, null);
  // 이번 방문에서 물을 영화. 저장소를 읽은 직후 한 번만 정한다(이번 방문 중에 누른 영화를 곧바로 묻지 않게, 그리고 시각 계산이 화면을 그릴 때마다 달라지지 않게)
  const [review, setReview] = useState<Watched | null>(null);
  const reviewChecked = useRef(false);
  useEffect(() => {
    if (!watchedReady || reviewChecked.current) return;
    reviewChecked.current = true;
    const due = dueReview(
      cleanWatched(storedWatched),
      cleanAsked(storedAsked),
      Date.now(),
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소와 지금 시각은 브라우저에서만 알 수 있다
    if (due) setReview(due);
  }, [watchedReady, storedWatched, storedAsked]);
  const closeReview = useCallback(() => {
    if (review) saveAsked(addAsked(cleanAsked(storedAsked), review.id));
    setReview(null);
  }, [review, storedAsked, saveAsked]);
  const reviewShown = useCallback(() => {
    if (review)
      track("review_prompt_shown", {
        movie_id: review.id,
        ...reviewContext(review),
      });
  }, [review]);
  const answerReview = (mood: AfterMood) => {
    if (!review) return;
    track("review_submit", {
      after_mood: mood,
      movie_id: review.id,
      ...reviewContext(review),
    });
    // 별로였다면 싫어요와 같이 다음 추천부터 뺀다. 좋아졌다면 다음 추천에서 결이 비슷한 영화를 조금 앞세운다.
    // 그저 그랬어요·아직 안 봤어요는 추천에 쓰지 않는다(GA 기록만)
    // 봤다고 답한 영화는 기록 책장의 서랍에 포스터로 꽂힌다(아직 안 봤어요는 넣지 않는다)
    if (mood !== "not_yet")
      addToDrawer({
        id: review.id,
        title: review.title,
        poster: review.poster,
      });
    if (mood === "bad") {
      disliked.current = addSeen(
        disliked.current,
        { id: review.id, title: review.title },
        MAX_DISLIKED,
      );
      saveDisliked(disliked.current);
    } else if (mood === "good") {
      liked.current = addSeen(
        liked.current,
        { id: review.id, title: review.title },
        MAX_LIKED,
      );
      saveLiked(liked.current);
    }
    closeReview();
  };
  // 한줄평 남기기 (docs/designs/comments-v1.md). GA에는 결과만 보내고 글 내용은 보내지 않는다
  const commentReview = async (mood: CommentMood, body: string) => {
    const r = await sendComment({ movie_id: review!.id, mood, body });
    track("review_comment_submit", {
      movie_id: review!.id,
      after_mood: mood,
      result: r.ok ? r.status : "rejected",
      ...reviewContext(review!),
    });
    return r;
  };
  // 한줄평 신고. 누르는 즉시 그 줄은 화면에서 숨긴다(Result). 응답은 기다리지 않는다
  const reportComment = (
    commentId: number,
    movieId: number,
    reason: ReportReason,
  ) => {
    sendReport({ comment_id: commentId, reason });
    track("comment_report", { movie_id: movieId, reason });
  };
  // 같은 문장으로 추천받는 동안 화면에 지나간 영화: 추천 1편 + 고민했던 후보(rejects), 최근 것부터 최대 MAX_SHOWN편 (추천 요청의 shown 칸).
  // 서버가 이 영화들을 빼고 고르고, 더 고를 영화가 없으면 no_more로 답한다.
  // 저장하지 않는다: 이 문장 동안만 들고 있다가 새 문장을 보내거나 처음으로 돌아가면 비운다. 새로고침해도 사라진다
  const shown = useRef<SeenMovie[]>([]);

  const seq = useRef(0); // 요청 번호. 오래된 응답이 새 화면을 덮어쓰지 못하게 한다
  const inFlight = useRef(false);
  const lastSent = useRef<Sent | null>(null);
  const lastStep = useRef<Step | null>(null);
  const lastChoice = useRef<Choice | null>(null); // 다시 추천받기는 같은 감정·같은 방향을 그대로 쓴다
  const clicked = useRef(new Set<string>()); // 보러 가기를 이미 누른 추천 ID. 추천 1건당 첫 클릭만 결정으로 센다 (GA is_first_click)
  const scroller = useRef<HTMLElement>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const typed = useRef(false); // input_start는 처음 타이핑할 때 한 번만 보낸다
  const recIndex = useRef(0); // 이번 방문에서 몇 번째로 받은 추천인지 (GA rec_index). 첫 추천이 1
  const emotionWait = useRef(0); // 감정 읽기에 걸린 시간. 추천 대기 시간과 더해 client_wait_ms로 보낸다
  const skipPop = useRef(false); // 코드가 직접 방문 기록을 되감을 때(처음으로) 그 한 번의 뒤로 가기 알림은 무시한다

  // 서버 미리 깨우기: 사용자가 입력하는 동안 서버가 준비되게 한다
  useEffect(() => {
    warm();
    return () => window.clearTimeout(leaveTimer.current);
  }, []);

  // 토스 미니앱(lib/client/toss.ts): 토스 SDK를 미리 불러오고 익명 키를 받아 둔다. 토스가 아니면 아무 일도 하지 않는다
  useEffect(() => {
    void initToss();
  }, []);

  // 토스 막대의 뒤로 가기 버튼과 안드로이드 기기 뒤로 가기를 브라우저의 뒤로 가기와 똑같이 처리한다.
  // 토스는 backEvent를 구독하면 기본 뒤로 가기를 막으므로, 앱이 직접 한 단계씩 돌려보내고 첫 화면에서는 false를 돌려줘 미니앱을 닫게 한다.
  // 구독은 한 번만 하고, 가장 최근 상태를 보는 함수를 ref에 갈아 끼운다(다시 구독하는 사이에 기본 뒤로 가기가 풀리지 않게)
  const tossBack = useRef<() => boolean>(() => false);
  useEffect(() => {
    tossBack.current = () => {
      // 위에 열린 시트·창이 있으면 그것부터 닫는다. 각 창이 Esc를 받았을 때와 같은 길(나가는 움직임 포함)로 닫힌다
      const dialog = document.querySelector("dialog[open]");
      if (dialog) {
        dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
        return true;
      }
      if (journal) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        return true;
      }
      // 문장을 보낸 뒤 단계(방향 고르기·결과)에서는 방문 기록을 한 칸 되돌린다. 아래 popstate 처리가 화면을 맞춘다
      if (historyDepth() > 0) {
        window.history.back();
        return true;
      }
      return false;
    };
  });
  useEffect(() => onTossBack(() => tossBack.current()), []);

  // 화면을 바꿀 때: 지금 내용이 먼저 흐려지고(LEAVE_MS), 그다음 새 내용이 나타난다. 오브는 이 바깥에 있어서 끊기지 않고 이어진다
  const swap = useCallback((next: () => void) => {
    setLeaving(true);
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      next();
      scroller.current?.scrollTo(0, 0); // 긴 결과 화면을 내려 본 뒤에도 새 내용은 맨 위부터 보이게
      setLeaving(false);
    }, LEAVE_MS);
  }, []);

  const fail = useCallback(
    (code: ClientError) => {
      track("recommend_error", { error_type: code });
      swap(() => {
        setPending(null);
        setError(code);
        setPhase("error");
      });
    },
    [swap],
  );

  // ① 감정 읽기. 문장을 보내면 서버가 감정·짐작한 방향·감정 단어를 돌려준다. 위기 확인도 여기서 한다
  const readEmotion = useCallback(
    // afterCrisis: 위기 안내에서 "영화 추천 계속 볼게요"를 눌러 같은 문장을 이어서 보내는 경우
    async (
      sent: Sent,
      opts?: { skipCrisisCheck?: boolean; afterCrisis?: boolean },
    ) => {
      if (inFlight.current) return; // 응답을 기다리는 중의 중복 요청(연타, Enter 두 번)은 무시
      inFlight.current = true;
      const id = ++seq.current;
      lastSent.current = sent;
      lastStep.current = {
        kind: "emotion",
        skipCrisisCheck: opts?.skipCrisisCheck,
      };
      // 감정 읽기부터 다시 한다 = 새 문장이다. 같은 문장을 다시 보내는 경우(다시 시도·위기 안내 뒤)에는 아직 받은 추천이 없어 이미 비어 있다
      shown.current = [];
      // 사용자가 쓴 문장은 GA로 보내지 않는다. 입력 방식만 보낸다.
      // 위기 안내 뒤에 이어서 보낼 때는 다시 보내지 않는다: 문장 하나에 요청은 한 번만 센다 (서영 확인, 2026-11-26)
      if (!opts?.afterCrisis)
        track("recommend_request", {
          input_type: sent.chipId ? "chip" : "text",
        });
      deepenHistory(1); // 여기서부터 뒤로 가기를 누르면 입력 화면으로 돌아온다
      swap(() => {
        setSaid(sent.text);
        setDraft("");
        setEntering(false);
        setSlow(false);
        setError(null);
        setRead(null);
        setPending(null);
        setAsking(null);
        setMoodPick(null);
        setPhase("reading");
      });

      const startedAt = performance.now();
      const slowTimer = window.setTimeout(() => {
        if (id === seq.current) setSlow(true);
      }, SLOW_AFTER_MS);

      try {
        const res = await requestEmotion({
          text: sent.text,
          chip_id: sent.chipId,
          skip_crisis_check: opts?.skipCrisisCheck,
        });
        const waitMs = Math.round(performance.now() - startedAt);
        if (id !== seq.current) return; // 그사이 처음으로 돌아갔거나 다른 요청으로 넘어갔다

        if (!res.ok) return fail(res.error);
        if (res.crisis) {
          // 위기 안내가 떴다는 사실은 GA로 보내지 않는다. 서버가 날짜별 횟수만 센다 (측정 계획서 4-5)
          swap(() => setPhase("crisis"));
          return;
        }

        // 너무 빨리 돌아오면 최소 시간만큼 읽는 장면을 더 보여 준다 (오류·상담 안내는 기다리게 하지 않는다)
        if (waitMs < MIN_READING_MS) {
          await wait(MIN_READING_MS - waitMs);
          if (id !== seq.current) return;
        }
        emotionWait.current = waitMs;

        // 감정을 못 읽었으면(감정 낱말이 없는 문장·시간 초과·AI 오류) 감정을 되묻지 않고 방향 칩 넷을 바로 보여 준다(태오 시안 11/30).
        // 예전에는 감정 여덟 개 중 하나를 먼저 고르게 했다. "가볍게 볼 거예요"처럼 감정 없이 쓴 사람에게는 엉뚱한 질문이었다
        if (res.emotion === null) {
          // 감정은 없어도 문장에 바람이 있으면("가볍게 볼 거예요") 그 칩을 미리 강조하고, "그냥 골라 주세요"도 그쪽으로 간다(12/12)
          track("direction_shown", {
            emotion: UNKNOWN_EMOTION_OF.rest!,
            has_guess: res.direction_guess !== null,
            emotion_read: false,
          });
          swap(() => {
            setRead({
              emotion: UNKNOWN_EMOTION_OF.rest!,
              guess: res.direction_guess,
              keywords: [],
              unknown: true,
            });
            setPhase("direction");
          });
          return;
        }
        const next: Read = {
          emotion: res.emotion,
          guess: res.direction_guess,
          keywords: res.keywords,
        };
        // emotion_read: AI가 감정을 읽었으면 true, 못 읽어서 사용자가 직접 골랐으면 false (서영 확인, 2026-11-26)
        track("direction_shown", {
          emotion: next.emotion,
          has_guess: next.guess !== null,
          emotion_read: true,
        });
        swap(() => {
          setRead(next);
          setPhase("direction");
        });
      } finally {
        window.clearTimeout(slowTimer);
        // 그사이 취소됐다면(처음으로·뒤로 가기) 이미 풀어 두었고, 새 요청이 쓰고 있을 수 있으니 건드리지 않는다
        if (id === seq.current) inFlight.current = false;
      }
    },
    [fail, swap],
  );

  // ② 추천. 감정과 방향을 붙여 보낸다. 응답이 오면 고르는 과정을 보여 주고, 결과 화면은 연출이 끝나면 나온다 (showResult)
  // quiet: 방향 화면에서 고른 직후면 화면을 그대로 두고 기다린다(고른 칩만 강조). 다시 추천받기·다시 시도면 "찾는 중" 화면으로 간다
  // again: "다른 영화 추천"으로 보낸 요청인지. 아래 no_provider를 "다 보여 줬다"로 읽을지 정할 때 쓴다
  const recommend = useCallback(
    async (
      choice: Choice,
      opts: { quiet: boolean; emotionWaitMs: number; again?: boolean },
    ) => {
      if (inFlight.current || !lastSent.current) return;
      inFlight.current = true;
      const id = ++seq.current;
      const sent = lastSent.current;
      lastChoice.current = choice;
      lastStep.current = {
        kind: "recommend",
        choice,
        emotionWaitMs: opts.emotionWaitMs,
        again: opts.again,
      };
      setSlow(false);
      if (opts.quiet) setPending(choice.direction);
      else
        swap(() => {
          setError(null);
          setPhase("finding");
        });

      const startedAt = performance.now();
      const slowTimer = window.setTimeout(
        () => {
          if (id === seq.current) setSlow(true);
        },
        opts.quiet ? FINDING_SLOW_MS : SLOW_AFTER_MS,
      );

      // 기록(종이)에 남긴 영화도 다시 추천되지 않게 seen 뒤에 합쳐 보낸다. 저장된 seen은 그대로 두고 보낼 때만 합친다
      const sentSeen = seenForRequest(seen.current, journalMovies());
      // 뽑히지 않은 후보. seen에 있는 영화는 어차피 빠지므로 빼고 보낸다
      const sentPassed = passedForRequest(passed.current, sentSeen);
      try {
        const res = await requestRecommend({
          text: sent.text,
          chip_id: sent.chipId,
          my_ott: myOtt ?? [], // 고르지 않고 넘어가면 "상관없어요"로 처리
          emotion: choice.emotion,
          direction: choice.direction,
          ...(choice.emotionRead === false ? { emotion_read: false } : {}),
          ...(choice.skipped ? { direction_skipped: true } : {}),
          ...(choice.mood ? { mood: choice.mood } : {}),
          // 최근 추천받은 영화. 없으면 칸 자체를 보내지 않는다
          ...(sentSeen.length ? { seen: sentSeen } : {}),
          // 싫어요한 영화. 마찬가지로 없으면 칸 자체를 보내지 않는다
          ...(disliked.current.length ? { disliked: disliked.current } : {}),
          ...(liked.current.length ? { liked: liked.current } : {}),
          // 5편 목록에 나왔지만 뽑히지 않은 영화. 서버가 빼지 않고 뒤로 미룬다. 없으면 칸 자체를 보내지 않는다
          ...(sentPassed.length ? { passed: sentPassed } : {}),
          // 이 문장으로 이미 화면에 지나간 영화. 첫 추천에는 없어서 칸 자체를 보내지 않는다
          ...(shown.current.length ? { shown: shown.current } : {}),
        });
        const waitMs = Math.round(performance.now() - startedAt);
        if (id !== seq.current) return;

        // 이 문장으로 보여 줄 영화를 다 보여 줬다는 답이 오면: 처음으로 돌려보내지 않고 "다 보여 드렸어요" 안내를 띄운다.
        // 직전 결과(result)는 그대로 들고 있어서 "방금 영화 다시 보기"로 돌아갈 수 있다.
        // 신호는 두 가지다.
        // - no_more: 서버의 정식 신호(types/api.ts). shown을 보낸 요청에만 온다. shown이 있다는 것은 이 문장으로 본 결과가 있다는 뜻이다
        // - 다른 영화 추천에 온 no_provider: 서버가 no_more를 보내기 전까지 쓰던 임시 신호. 서버 구현이 머지되면 지운다
        // GA에는 받은 값 그대로 recommend_error로 남긴다: 요청 하나에 성공 또는 오류 하나가 짝이 되게
        if (
          !res.ok &&
          shown.current.length > 0 &&
          (res.error === "no_more" ||
            (opts.again && res.error === "no_provider"))
        ) {
          track("recommend_error", { error_type: res.error });
          swap(() => {
            setPending(null);
            setPhase("noMore");
          });
          return;
        }
        // 약속대로면 shown 없이 보낸 요청에는 no_more가 오지 않는다. 그래도 오면 돌아갈 결과가 없으니 "고를 영화가 없음" 오류로 보여 준다
        if (!res.ok)
          return fail(res.error === "no_more" ? "no_provider" : res.error);

        if (!opts.quiet && waitMs < MIN_FINDING_MS) {
          await wait(MIN_FINDING_MS - waitMs);
          if (id !== seq.current) return;
        }
        track("recommend_success", {
          recommendation_id: res.recommendation_id,
          emotion: res.emotion,
          direction: res.direction,
          movie_id: res.movie.id,
          latency_ms: res.meta.latency_ms,
          // 사용자가 서버를 기다린 시간: 감정 읽기 + 추천 (방향을 고르느라 쓴 시간은 넣지 않는다)
          client_wait_ms: opts.emotionWaitMs + waitMs,
          cold_start: res.meta.cold_start,
          on_my_ott: res.meta.on_my_ott,
          // 싫어요 목록 때문에 서버가 뺀 후보 수. 서버가 값을 주지 않으면 보내지 않는다(track이 undefined를 뺀다).
          // 0으로 채워 보내면 "세어 보니 0편"과 "세지 않았다"가 GA에서 구분되지 않는다
          excluded_count: res.meta.excluded_count,
        });
        swap(() => {
          setPending(null);
          setResult(res);
          setSwapId(null);
          setPhase("picking");
        });
      } finally {
        window.clearTimeout(slowTimer);
        // 그사이 취소됐다면(처음으로·뒤로 가기) 이미 풀어 두었고, 새 요청이 쓰고 있을 수 있으니 건드리지 않는다
        if (id === seq.current) inFlight.current = false;
      }
    },
    [fail, myOtt, swap],
  );

  // 고르는 과정 → 결과: 확정된 카드가 결과 화면의 카드 자리로 옮겨 간다(View Transitions).
  // 지원하지 않는 브라우저와 움직임 줄이기 설정에서는 바로 바뀐다
  const showResult = useCallback(() => {
    if (!result) return;
    // 결과가 실제로 화면에 뜨는 순간에 회차를 올리고 기록한다. 실패하면 여기까지 오지 않으므로 값이 그대로 남는다 (측정 계획서 4-1)
    recIndex.current = nextRecIndex(); // 새로고침해도 이어지게 탭 저장소에 기억한다 (lib/client/recIndex.ts)
    // 본 영화로 기억하는 것도 같은 순간이다("보러 가기"를 누를 때가 아니다). 그래야 "다른 영화 추천"에서 방금 본 영화가 바로 빠진다
    seen.current = addSeen(seen.current, {
      id: result.movie.id,
      title: result.movie.title,
    });
    saveSeen(seen.current);
    // 함께 나온 후보(뽑히지 않은 영화)도 기억한다. 다음 추천에서 빠지지는 않고 뒤로 밀린다(서버가 점수를 깎는다)
    const lost = (result.rejects ?? NO_REJECTS).filter(
      (r) => r.id !== result.movie.id,
    );
    if (lost.length) {
      passed.current = addPassed(passed.current, lost);
      savePassed(passed.current);
    }
    saveToday(addToday(storedToday, result.movie));
    // 기록: 오늘 장에 기분 한 줄만 적는다. 영화는 "보러 가기"를 눌렀을 때 찍는다(goWatch). 이 기기에만 남는다 (lib/client/journal.ts)
    if (lastSent.current) writeMood(lastSent.current.text);
    // 화면에 지나간 영화로도 모아 둔다: 추천 1편을 맨 앞에, 그 뒤에 고민했던 후보. 모양 확인·중복 제거·최대 편수는 seen과 같은 함수가 한다
    shown.current = cleanSeen(
      [result.movie, ...(result.rejects ?? NO_REJECTS), ...shown.current],
      MAX_SHOWN,
    );
    track("result_view", {
      recommendation_id: result.recommendation_id,
      emotion: result.emotion,
      movie_id: result.movie.id,
      rec_index: recIndex.current,
      on_my_ott: result.meta.on_my_ott,
      excluded_count: result.meta.excluded_count, // recommend_success와 같은 값 (측정 계획서 4-3)
    });
    deepenHistory(2); // 결과에서 뒤로 가기를 누르면 방향 고르기로 돌아간다
    const show = () => {
      setPhase("result");
      scroller.current?.scrollTo(0, 0);
    };
    type Transition = { ready?: Promise<unknown>; finished?: Promise<unknown> };
    const doc = document as Document & {
      startViewTransition?: (update: () => void) => Transition;
    };
    // 탭이 뒤에 가려져 있으면(다른 탭을 보는 중) 브라우저가 전환을 거부하므로, 움직임 없이 바로 바꾼다
    if (
      !doc.startViewTransition ||
      document.hidden ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return show();
    const transition = doc.startViewTransition(() => flushSync(show));
    // 전환이 도중에 취소돼도(탭을 가림, 다른 전환이 끼어듦) 화면은 이미 바뀌어 있다. 취소 알림만 조용히 넘긴다
    transition.ready?.catch(() => {});
    transition.finished?.catch(() => {});
  }, [result, savePassed, saveSeen, saveToday, storedToday]);

  const send = (text: string, chipId?: string) => {
    const value = text.trim().slice(0, INPUT_MAX);
    if (value) void readEmotion({ text: value, chipId });
  };

  // 처음 화면으로. 진행 중인 응답이 있더라도 더는 화면을 바꾸지 못하게 한다
  const reset = () => {
    if (phase === "welcome") return; // 질문 화면이 곧 처음 화면이다. 로고를 눌러 질문을 건너뛰지 않게 한다
    seq.current++;
    inFlight.current = false; // 기다리던 응답은 버리므로, 바로 다시 보낼 수 있게 푼다
    shown.current = [];
    swap(() => {
      setPhase("input");
      setSaid("");
      setError(null);
      setRead(null);
      setPending(null);
      setAsking(null);
      setMoodPick(null);
      setResult(null);
      setSwapId(null);
    });
    // 방문 기록도 입력 화면 자리까지 되감는다. 그래야 여기서 뒤로 가기를 누르면 지나온 단계가 아니라 사이트 밖으로 나간다
    const depth = historyDepth();
    if (depth > 0) {
      skipPop.current = true;
      window.history.go(-depth);
    }
  };

  // 새로고침하면 화면은 입력으로 돌아오는데 방문 기록의 깊이는 남아 있다. 입력 화면 자리로 되감아 둘을 맞춘다
  const rewound = useRef(false); // 개발 모드에서는 이 효과가 두 번 돌 수 있어서, 되감기는 한 번만 하게 막는다
  useEffect(() => {
    const depth = historyDepth();
    if (depth > 0 && !rewound.current) {
      rewound.current = true;
      skipPop.current = true;
      window.history.go(-depth);
    }
  }, []);

  // 브라우저의 뒤로 가기·앞으로 가기: 그 깊이에 맞는 화면을 다시 보여 준다.
  // 이미 본 화면을 다시 보는 것이라 GA 이벤트(direction_shown, result_view)는 다시 보내지 않고, 추천 회차(rec_index)도 올리지 않는다
  useEffect(() => {
    const onPop = () => {
      if (skipPop.current) {
        skipPop.current = false;
        if (historyDepth() === 0) return; // 코드가 되감아 입력 화면 자리에 온 것. 화면은 이미 맞춰져 있다
      }
      // 기다리던 응답이 있어도 더는 화면을 바꾸지 못하게 하고, 바로 다시 보낼 수 있게 푼다
      seq.current++;
      inFlight.current = false;
      const depth = historyDepth();
      // 영화의 결을 묻는 중에 뒤로 가면 입력이 아니라 바로 앞의 방향 칩으로 간다. 방향 고르기 자리를 다시 만들어 둔다
      if (depth === 0 && phase === "direction" && asking) {
        deepenHistory(1);
        swap(() => {
          setPending(null);
          setSlow(false);
          setAsking(null);
          setMoodPick(null);
        });
        return;
      }
      // 그 깊이에 보여 줄 내용이 없으면(읽은 감정·받은 추천이 없음) 한 칸 더 뒤로 간다
      if ((depth === 1 && !read) || (depth >= 2 && !result)) {
        window.history.back();
        return;
      }
      swap(() => {
        setPending(null);
        setAsking(null); // 결과에서 뒤로 오면 결 질문이 아니라 방향 칩부터 다시 고른다
        setMoodPick(null);
        setSlow(false);
        setError(null);
        // 질문 화면에서 앞으로 가기를 눌렀다 돌아온 경우에는 질문 화면에 그대로 둔다
        setPhase((now) =>
          depth === 0
            ? now === "welcome"
              ? "welcome"
              : "input"
            : depth === 1
              ? "direction"
              : "result",
        );
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [read, result, swap, phase, asking]);

  // 오류 화면의 "다시 시도": 실패한 단계를 그대로 다시 한다
  const resend = () => {
    const step = lastStep.current;
    if (!step || !lastSent.current) return;
    if (step.kind === "emotion") {
      void readEmotion(lastSent.current, {
        skipCrisisCheck: step.skipCrisisCheck,
      }); // recommend_request는 readEmotion이 보낸다
      return;
    }
    if (inFlight.current) return;
    // 추천만 다시 시도할 때도 요청 한 번으로 센다. 시도마다 recommend_request 하나에 recommend_success 또는 recommend_error 하나가 짝이 되게
    track("recommend_request", {
      input_type: lastSent.current.chipId ? "chip" : "text",
    });
    void recommend(step.choice, {
      quiet: false,
      emotionWaitMs: step.emotionWaitMs,
      again: step.again,
    });
  };

  // 위기 안내의 "영화 추천 계속 볼게요": 같은 문장으로 위기 확인만 건너뛰고 감정 읽기부터 다시 한다
  const continueAfterCrisis = () => {
    if (lastSent.current)
      void readEmotion(lastSent.current, {
        skipCrisisCheck: true,
        afterCrisis: true,
      });
  };

  // 다시 추천받기: 같은 감정·같은 방향으로 추천만 다시 받는다. 방향은 다시 묻지 않는다 (설계 문서 화면 3)
  const retry = () => {
    // 버튼을 누른 화면의 회차를 보낸다. 첫 추천 화면에서 누르면 1 (측정 계획서 4-1)
    // 어느 추천을 보고 다시 뽑았는지(추천 번호·방향 칩·영화)도 보낸다. 칩별 다시 뽑기 비율을 세는 데 쓴다 (12/12)
    if (result) {
      track("retry_click", {
        rec_index: recIndex.current,
        emotion: result.emotion,
        direction: result.direction,
        recommendation_id: result.recommendation_id,
        movie_id: viewOf(result, swapId).movie.id, // 후보로 바꿨으면 바꾼 영화
      });
    }
    if (!lastChoice.current || !lastSent.current || inFlight.current) return;
    // 추천을 한 번 더 요청하는 것이므로 recommend_request도 보낸다. 빠지면 recommend_success가 요청보다 많아져
    // 추천 성공률(recommend_success ÷ recommend_request)이 100%를 넘는다
    track("recommend_request", {
      input_type: lastSent.current.chipId ? "chip" : "text",
    });
    void recommend(lastChoice.current, {
      quiet: false,
      emotionWaitMs: 0,
      again: true,
    });
  };

  // "다 보여 드렸어요" 안내의 "방금 영화 다시 보기": 직전 결과 화면으로 돌아간다.
  // 이미 본 화면이라 GA 이벤트는 다시 보내지 않고, 추천 회차도 올리지 않는다 (뒤로 가기와 같은 규칙)
  // 뒤로 가서 방향을 바꿔 고른 뒤에 안내가 떴다면 방문 기록이 한 칸 얕다. 결과 깊이로 맞춰서 뒤로 가기가 방향 고르기로 가게 한다
  const backToResult = () => {
    deepenHistory(2);
    swap(() => setPhase("result"));
  };

  // 방향 칩을 골랐을 때. isSkip = "그냥 골라 주세요": AI가 짐작한 방향이 있으면 그것, 없으면 감정의 기본 방향을 쓴다
  const chooseDirection = (direction: DirectionId, isSkip: boolean) => {
    if (!read || pending || asking) return;
    // matched_guess: AI가 강조해 둔 칩을 사용자가 직접 골랐는지. "그냥 골라 주세요"는 고른 것으로 치지 않는다
    // has_guess도 같이 보낸다: 짐작 적중률(matched_guess ÷ AI 짐작이 있었던 선택)을 이 이벤트 하나로 셀 수 있게 (서영 확인, 2026-11-26)
    const emotion = read.unknown
      ? (UNKNOWN_EMOTION_OF[direction] ?? read.emotion)
      : read.emotion;
    track("direction_select", {
      emotion,
      direction,
      is_skip: isSkip,
      has_guess: read.guess !== null,
      matched_guess: !isSkip && read.guess === direction,
    });
    setSkipped(isSkip);
    const choice: Choice = {
      emotion,
      direction,
      ...(read.unknown ? { emotionRead: false as const } : {}),
      ...(isSkip ? { skipped: true as const } : {}),
    };
    // 칩을 직접 골랐으면 영화의 결을 한 번 더 묻는다. "그냥 골라 주세요"는 다 맡긴다는 뜻이라 묻지 않고 바로 찾는다
    if (!isSkip && DIRECTION_MOODS[direction].length > 0) {
      swap(() => {
        setMoodPick(null);
        setAsking(choice);
      });
      return;
    }
    void recommend(choice, { quiet: true, emotionWaitMs: emotionWait.current });
  };

  // 영화의 결을 골랐을 때. mood = null이면 "알아서 골라 주세요": 결 없이 고른 방향만으로 찾는다
  const chooseMood = (mood: MoodId | null) => {
    if (!asking || pending) return;
    track("mood_select", {
      emotion: asking.emotion,
      direction: asking.direction,
      mood: mood ?? "none",
      is_skip: mood === null,
    });
    setMoodPick(mood ?? "skip");
    void recommend(
      { ...asking, ...(mood ? { mood } : {}) },
      { quiet: true, emotionWaitMs: emotionWait.current },
    );
  };

  // 남은 단계 게이지에서 찬 칸 수. 지금 답하는 단계까지 채우므로, 세 칸이 다 차면 마지막 질문이다. 0이면 게이지를 숨긴다.
  // "그냥 골라 주세요"는 결을 묻지 않고 바로 찾으므로 끝까지 채운다
  const askStep =
    phase === "reading"
      ? 1
      : phase === "direction"
        ? asking || pending
          ? 3
          : 2
        : 0;

  // 결을 묻는 화면에서 "다시 고를게요": 방향 칩으로 돌아간다
  const backToDirections = () => {
    if (pending) return;
    swap(() => setAsking(null));
  };

  // "이 감정이 아니에요": 처음 화면으로 돌아가 다시 적게 한다
  const wrongEmotion = () => {
    if (read) track("emotion_retry", { emotion: read.emotion });
    reset();
  };

  // 보러 가기 = 이 영화를 보기로 결정했다는 신호 (핵심 지표). 이동은 링크가 새 창으로 바로 하고, 여기서는 기록만 한다
  const goWatch = (provider: Provider) => {
    if (!result) return;
    const id = result.recommendation_id;
    track("ott_click", {
      recommendation_id: id,
      movie_id: viewOf(result, swapId).movie.id, // 후보로 바꿨으면 바꾼 영화
      is_first_click: !clicked.current.has(id),
      provider: provider.id,
      is_my_ott: provider.is_my_ott,
      seconds_since_landing: Math.round(performance.now() / 1000), // 첫 화면이 열린 뒤 지난 시간
      link_type: provider.link_type,
      rec_index: recIndex.current,
    });
    clicked.current.add(id);
    // 본 뒤 만족도 카드용으로 기억한다(3시간 뒤 다시 오면 묻는다)
    const m = viewOf(result, swapId).movie;
    // 기록: 보기로 한 영화를 오늘 장에 찍는다(12/21 태오: 추천받은 순간이 아니라 보러 갈 때)
    writeResult(lastSent.current?.text ?? "", m);
    saveWatched(
      addWatched(cleanWatched(storedWatched), {
        id: m.id,
        title: m.title,
        poster: m.poster_path ?? null,
        at: Date.now(),
        rec_id: result.recommendation_id,
        emotion: result.emotion,
        direction: result.direction,
      }),
    );
  };

  // 하루 한도 화면의 "오늘 만난 영화"에서 보러 가기 (GA ott_click, from: today)
  const goToday = (m: TodayMovie) => {
    if (!m.go) return;
    track("ott_click", {
      movie_id: m.id,
      provider: m.go.id,
      is_my_ott: m.go.is_my_ott,
      link_type: m.go.link_type,
      from: "today",
    });
  };

  // 좋아요·싫어요. GA로 보내고, 싫어요한 영화는 브라우저에 기억해 다음 추천 요청부터 뺀다(좋아요는 기억하지 않는다).
  // 취소는 없다: 버튼은 한 번 누르면 다시 누를 수 없다. 서버 저장(/api/feedback)은 서버 약속이 생기면 붙인다
  const giveFeedback = (kind: Feedback) => {
    if (!result) return;
    const movie = viewOf(result, swapId).movie; // 후보로 바꿨으면 바꾼 영화
    if (kind === "dislike") {
      disliked.current = addSeen(
        disliked.current,
        { id: movie.id, title: movie.title },
        MAX_DISLIKED,
      );
      saveDisliked(disliked.current);
    }
    track(kind === "like" ? "feedback_like" : "feedback_dislike", {
      emotion: result.emotion,
      direction: result.direction,
      recommendation_id: result.recommendation_id,
      movie_id: movie.id,
    });
  };

  // 고민했던 후보를 결과의 영화로 바꾼다. 처음 추천작을 다시 고르면 처음 결과로 돌아간다.
  // 바꾼 영화도 본 영화로 기억한다(다음 추천에서 빠지게). 후보 칸은 화면 아래쪽에 있어서, 바뀐 카드가 보이게 맨 위로 올린다
  const swapPick = (id: number) => {
    if (!result) return;
    const next = id === result.movie.id ? null : id;
    const movie = viewOf(result, next).movie;
    seen.current = addSeen(seen.current, { id: movie.id, title: movie.title });
    saveSeen(seen.current);
    saveToday(addToday(storedToday, movie));
    swap(() => {
      setSwapId(next);
      scroller.current?.scrollTo(0, 0);
    });
  };

  // "다른 후보도 고민했어요"를 펼쳤을 때. 칸은 서버가 후보(rejects)를 보내 줄 때만 나온다
  const expandCandidates = () => {
    if (result)
      track("candidates_expand", {
        rec_index: recIndex.current,
        emotion: result.emotion,
      });
  };

  // "의견 남기기"를 눌렀을 때. 같이 보내는 값은 없다 (측정 계획서 4-6)
  const giveOpinion = () => track("opinion_click");

  const changeOtt = (next: OttId[]) => {
    // 사용자 속성을 먼저 바꿔서, 바로 뒤의 ott_select부터 새 값이 붙게 한다
    setMyOttProperty(next);
    track("ott_select", {
      providers: ottValue(next),
      is_first: myOtt === null,
    });
    setMyOtt(next);
  };

  // 질문 하나짜리 첫 화면에서 로고 칩을 눌렀을 때. 저장과 GA(ott_select)는 첫 화면의 내 OTT 줄과 똑같이 한다
  const toggleFirstOtt = (id: OttId) => {
    const picked = myOtt ?? [];
    changeOtt(
      picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id],
    );
  };
  // "다 골랐어요" · "상관없어요": 첫 화면으로 넘어간다. 하나도 누르지 않고 넘어가면 "상관없어요"(빈 목록)로 기억한다
  const finishFirstAsk = () => {
    if (myOtt === null) changeOtt([]);
    swap(() => {
      setEntering(true);
      setPhase("input");
    });
  };

  // 고르는 과정에서는 오브가 작아져 위로 물러나고, 카드가 무대를 차지한다. 후보가 없어 연출을 건너뛸 때는 그대로 둔다
  const big = phase !== "picking" || !result?.rejects?.length;
  const thinking =
    phase === "reading" ||
    phase === "finding" ||
    phase === "picking" ||
    pending !== null;
  const orbState: OrbState = thinking
    ? "thinking"
    : phase === "direction"
      ? "speaking"
      : "idle";
  const orbTop = phase === "input" || phase === "welcome" ? 36 : 12;
  const tabs =
    journal || ((phase === "input" || phase === "result") && ottReady);

  return (
    // home-root(home.css): 화면 높이를 채우고, 웹에서 창이 높을 때 내용을 내리는 양과 첫 화면 간격을 정한다
    <div className="home-root relative flex w-full flex-col overflow-clip bg-bg">
      {/* 헤더는 바탕 없이 화면 위에 떠 있다. 자리를 따로 차지하지 않아서 내용이 헤더 경계에서 끊겨 보이지 않는다 */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-[68px] items-center px-4 lg:px-6">
        {/* 로고는 심벌만 쓴다. 누르면 처음 화면으로 돌아간다.
            폰 배치(1024px 미만)에서는 쓰는 동안 로고를 두지 않는다. 로고는 온보딩에서만 보인다(12/21 태오 결정). 폰에서 처음으로 가는 길은 뒤로 가기와 결과 화면의 버튼이다 */}
        <button
          type="button"
          onClick={reset}
          aria-label={copy.logoLabel}
          className={`home-press pointer-events-auto hidden size-11 lg:grid cursor-pointer place-items-center rounded-xl`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo/feelm-symbol.svg"
            width={180}
            height={230}
            alt=""
            draggable={false}
            className="h-8 w-auto"
          />
        </button>
      </header>
      {journal && <Journal onClose={() => setJournal(false)} />}
      {/* 아래 탭 바 (12/21 태오): 홈과 결과 화면, 기록 화면에서 보인다. 추천을 받는 중에는 숨긴다.
          결과 화면에서 홈을 누르면 처음으로 돌아간다(폰에는 로고가 없어서 이것이 처음으로 가는 길이다) */}
      <TabBar
        show={tabs}
        tab={journal ? "journal" : "home"}
        onChange={(t) => {
          if (t === "journal") return setJournal(true);
          if (journal) return setJournal(false);
          if (phase === "result") reset();
        }}
      />

      {/* 헤더 높이만큼 위 여백을 두고 화면 맨 위부터 차지한다. 스크롤해 올라간 내용은 로고 아래에서 선으로 잘리지 않고 서서히 사라진다 */}
      <main
        ref={scroller}
        className="no-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-clip pt-[68px] [mask-image:linear-gradient(to_bottom,transparent_0,transparent_16px,black_68px)]"
      >
        {/* 웹: 창이 높으면 내용이 위에 몰리고 아래가 텅 비어서(11/30 태오 시안), 남는 높이의 절반 + 창 높이의 5%만큼 내용을 내린다.
            모든 단계가 같은 만큼 내려가므로 오브 자리는 단계가 바뀌어도 그대로다. 결과 화면은 내용이 길어서 덜 내린다.
            내리는 양은 home.css의 --home-shift · --result-shift에 있다. 창이 낮으면 0이고, 폰 배치에서는 이 칸이 없다 */}
        <div
          aria-hidden
          className="hidden shrink-0 transition-[height] duration-700 ease-(--home-ease-linger) motion-reduce:transition-none lg:block"
          style={{
            height:
              phase === "result"
                ? "var(--result-shift, 0px)"
                : "var(--home-shift, 0px)",
          }}
        />
        {/* 오브: 한 개를 계속 써서, 화면이 바뀌어도 끊기지 않고 이어진다. 결과에서는 말 걸기 옆의 작은 오브가 대신한다 (v1 시안) */}
        {phase !== "result" && (
          <div
            className="relative mx-auto w-40 shrink-0 transition-[height,margin] duration-700 ease-(--home-ease-linger) motion-reduce:transition-none"
            // 세로가 짧은 폰에서는 오브 칸을 줄인다(home.css의 --home-orb-*). 입력창이 화면 안에 들어오게 하려는 것이다
            style={{
              height: big ? "var(--home-orb-box, 132px)" : 48,
              marginTop: big ? (orbTop === 36 ? "var(--home-orb-top, 36px)" : orbTop) : 0,
            }}
          >
            <div
              className="absolute left-1/2 top-1/2 transition-transform duration-700 ease-(--home-ease-linger) motion-reduce:transition-none"
              style={{
                transform: `translate(-50%, -50%) scale(${big ? "var(--home-orb-scale, 1)" : 0.34})`,
              }}
            >
              <Orb size={112} state={orbState} />
            </div>
            {/* 남은 단계 게이지 (12/23 태오): "질문이 더 있나?" 하고 불안하지 않게, 한 줄 → 방향 → 결 세 칸 중 어디인지 보여 준다.
                질문이 바뀌며 흐려지는 내용 묶음 밖(오브 위)에 두어, 자리는 그대로이고 칸만 차오른다. 자리를 차지하지 않아 오브도 밀리지 않는다 */}
            <div
              className={`home-steps ${askStep > 0 ? "on" : ""}`}
              {...(askStep > 0
                ? {
                    role: "progressbar",
                    "aria-label": copy.direction.stepsLabel,
                    "aria-valuemin": 0,
                    "aria-valuemax": ASK_STEPS,
                    "aria-valuenow": askStep,
                    "aria-valuetext": copy.direction.stepsText(askStep, ASK_STEPS),
                  }
                : { "aria-hidden": true })}
            >
              {Array.from({ length: ASK_STEPS }, (_, i) => (
                <span key={i} className={i < askStep ? "full" : ""} />
              ))}
            </div>
          </div>
        )}

        {/* 단계마다 바뀌는 내용. 화면이 바뀔 때 먼저 흐려졌다가 새 내용으로 돌아온다 */}
        <div
          // 저장된 내 OTT를 읽기 전(ottReady 전)에는 내용을 숨겨 둔다. 처음 온 사람에게 첫 화면이 잠깐 보였다가 질문 화면으로 바뀌는 깜빡임을 막는다.
          // 글자는 HTML에 그대로 있어서 검색엔진에는 읽힌다
          className={`mx-auto flex w-full max-w-[560px] shrink-0 grow flex-col transition-opacity ease-(--home-ease-exit) motion-reduce:transition-none ${phase === "result" ? "lg:max-w-[880px]" : ""} ${ottReady ? "" : "invisible"}`}
          style={{
            opacity: leaving ? 0 : 1,
            transitionDuration: `${LEAVE_MS}ms`,
          }}
        >
          {phase === "welcome" && (
            <FirstAsk
              picked={myOtt ?? []}
              onToggle={toggleFirstOtt}
              onDone={finishFirstAsk}
            />
          )}

          {phase === "input" && (
            <>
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
                      <li
                        aria-hidden
                        className="hidden h-0 basis-full lg:block"
                      />
                    )}
                    <li
                      className="home-rise lg:my-1"
                      style={riseAt(2, 0.12 + i * 0.04)}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          track("chip_click", { chip_id: c.id });
                          send(c.label, c.id);
                        }}
                        className={exampleChip}
                      >
                        {c.label}
                      </button>
                    </li>
                  </Fragment>
                ))}
              </ul>

              {/* 본 뒤 만족도 카드: '보러 가기'를 누르고 3시간 넘게 지나 다시 왔을 때 한 번 (12/3 태오) */}
              {review && (
                <ReviewCard
                  key={review.id}
                  movie={review}
                  onShown={reviewShown}
                  onAnswer={answerReview}
                  onComment={commentReview}
                  onClose={closeReview}
                />
              )}

              {/* 폰에서는 입력창이 화면 아래에 붙고, 넓은 화면에서는 칩 바로 아래에 온다 */}
              {/* 웹: 높이가 넉넉하면 칩 아래 36px에 내 OTT 줄, 그 아래 28px에 입력창이 온다 (11/27 저녁 시안). 낮은 화면은 16px · 8px, 폰은 그대로다 */}
              {/* 질문 화면에서 막 넘어왔을 때만 이 묶음도 맨 마지막 차례로 떠오른다. 평소에는 가만히 있는다 */}
              <div
                className={`home-dock mt-auto flex flex-col gap-2 px-4 pb-2 pt-6 lg:mt-(--home-gap-ott) lg:pt-0 ${entering ? "home-rise" : ""}`}
                style={riseAt(3)}
              >
                <div className="lg:mb-(--home-gap-input)">
                  <OttPicker
                    value={myOtt}
                    ready={ottReady}
                    onChange={changeOtt}
                  />
                </div>
                <form
                  className="relative"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send(draft);
                  }}
                >
                  <label>
                    <span className="sr-only">{copy.input.label}</span>
                    <input
                      value={draft}
                      onChange={(e) => {
                        if (!typed.current) {
                          typed.current = true;
                          track("input_start");
                        }
                        setDraft(e.target.value);
                      }}
                      maxLength={INPUT_MAX}
                      aria-invalid={
                        draft.length >= INPUT_MAX ? true : undefined
                      }
                      aria-describedby={
                        draft.length >= INPUT_MAX ? "input-limit" : undefined
                      }
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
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
                        paused={inputFocused}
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
                          <CircleAlert
                            size={14}
                            aria-hidden
                            className="shrink-0"
                          />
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
                  <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink">
                    {copy.input.legalPrivacy}
                  </Link>
                  <Link href="/terms" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-ink">
                    {copy.input.legalTerms}
                  </Link>
                </p>
              </div>
            </>
          )}

          {(phase === "reading" ||
            phase === "finding" ||
            phase === "direction") && (
            <div className="flex flex-1 flex-col px-4 pb-6">
              {/* 사용자가 한 말. 읽은 감정 단어에는 밑줄을 긋는다 */}
              <p className="mx-auto mt-4 max-w-[320px] text-center text-base leading-relaxed text-ink-muted">
                “
                <Underlined
                  text={said}
                  words={phase === "direction" && read ? read.keywords : []}
                />
                ”
              </p>

              {(phase === "reading" || phase === "finding") && (
                <p
                  role="status"
                  className="mt-5 text-center font-serif text-lg leading-7"
                >
                  {slow
                    ? copy.reading.slow
                    : phase === "finding"
                      ? copy.reading.finding
                      : copy.reading.status}
                </p>
              )}

              {phase === "direction" && read && (
                <>
                  {asking ? (
                    <>
                      {/* 영화의 결 한 번 더 묻기 (12/23 태오). 고른 칩의 문장을 받아 주고, 그 방향에 어울리는 결 세 가지를 보여 준다 */}
                      <div className="home-rise mt-5 text-center">
                        <p className="text-balance font-serif text-xl leading-8">
                          {copy.direction.mood.echo(
                            labelOf(read, asking.direction),
                          )}
                        </p>
                        <p id="mood-q" className="mt-1 text-sm text-ink-muted">
                          {copy.direction.mood.question}
                        </p>
                      </div>
                      <ul
                        aria-labelledby="mood-q"
                        className="mt-6 flex flex-col items-stretch gap-2"
                      >
                        {DIRECTION_MOODS[asking.direction].map((mood, i) => {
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
                                onClick={() => chooseMood(mood)}
                                style={pending ? WAIT_SHIFT : undefined}
                                className={`${dirRow} ${on ? "border-amber" : "border-transparent hover:border-white/15"} disabled:cursor-default ${pending && !on ? "scale-[0.98] opacity-40" : ""}`}
                              >
                                {on && (
                                  <>
                                    <span aria-hidden className="home-wait-glow" />
                                    <span
                                      aria-hidden
                                      className="home-dots absolute right-4 top-1/2 flex -translate-y-1/2 gap-1"
                                    >
                                      <span className="size-1.5 rounded-full bg-amber-soft" />
                                      <span className="size-1.5 rounded-full bg-amber-soft" />
                                      <span className="size-1.5 rounded-full bg-amber-soft" />
                                    </span>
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
                              0.08 +
                                DIRECTION_MOODS[asking.direction].length * 0.06,
                            )}
                          >
                            <button
                              type="button"
                              disabled={pending !== null}
                              onClick={() => chooseMood(null)}
                              className={`flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full text-sm transition-colors duration-200 disabled:cursor-default ${pending ? "text-amber-soft" : "text-ink-muted hover:text-ink"}`}
                            >
                              <span className="relative">
                                {copy.direction.mood.skip}
                                {pending && (
                                  <span
                                    aria-hidden
                                    className="home-dots absolute left-full top-1/2 ml-2.5 flex -translate-y-1/2 gap-1"
                                  >
                                    <span className="size-1.5 rounded-full bg-amber-soft" />
                                    <span className="size-1.5 rounded-full bg-amber-soft" />
                                    <span className="size-1.5 rounded-full bg-amber-soft" />
                                  </span>
                                )}
                              </span>
                            </button>
                          </li>
                        )}
                      </ul>
                    </>
                  ) : (
                    <>
                  {/* 감정 방향 한 번 묻기 (v1 시안). 읽은 감정을 말해 주고, 그 감정에 맞는 방향 칩을 보여 준다 */}
                  {/* 감정을 못 읽었으면 "지금 마음이 ○○" 줄 없이 질문이 제목 자리에 온다 */}
                  <div className="home-rise mt-5 text-center">
                    {read.unknown ? (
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
                            onClick={() => chooseDirection(dir, false)}
                            style={pending ? WAIT_SHIFT : undefined}
                            className={`${dirRow} ${on ? "border-amber" : "border-transparent hover:border-white/15"} disabled:cursor-default ${pending && !on ? "scale-[0.98] opacity-40" : ""}`}
                          >
                            {/* 중-8 찾는 중: 고른 칩이 숨 쉬듯 빛나고, 오른쪽(표정 아이콘의 반대편)에서 점 세 개가 차례로 뛴다. 나머지 칩은 흐려지며 물러난다 */}
                            {pending && on && (
                              <>
                                <span aria-hidden className="home-wait-glow" />
                                <span
                                  aria-hidden
                                  className="home-dots absolute right-4 top-1/2 flex -translate-y-1/2 gap-1"
                                >
                                  <span className="size-1.5 rounded-full bg-amber-soft" />
                                  <span className="size-1.5 rounded-full bg-amber-soft" />
                                  <span className="size-1.5 rounded-full bg-amber-soft" />
                                </span>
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
                            chooseDirection(read.guess ?? defaultOf(read), true)
                          }
                          className={`flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full text-sm transition-colors duration-200 disabled:cursor-default ${pending ? "text-amber-soft" : "text-ink-muted hover:text-ink"}`}
                        >
                          <span className="relative">
                            {copy.direction.skip}
                            {pending && (
                              <span
                                aria-hidden
                                className="home-dots absolute left-full top-1/2 ml-2.5 flex -translate-y-1/2 gap-1"
                              >
                                <span className="size-1.5 rounded-full bg-amber-soft" />
                                <span className="size-1.5 rounded-full bg-amber-soft" />
                                <span className="size-1.5 rounded-full bg-amber-soft" />
                              </span>
                            )}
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
                      onClick={asking ? backToDirections : wrongEmotion}
                      className="mx-auto mt-auto min-h-11 cursor-pointer px-3 text-xs text-ink-muted underline underline-offset-4 hover:text-ink lg:mt-6"
                    >
                      {asking ? copy.direction.mood.back : copy.direction.notThis}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {phase === "crisis" && (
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
                <p className="mt-2 text-sm text-ink-muted">
                  {copy.crisis.pcHint}
                </p>
              </div>

              {/* 같은 문장으로 위기 확인만 건너뛰고 감정 읽기부터 다시 한다 */}
              <button
                type="button"
                onClick={continueAfterCrisis}
                className={`${chip} mt-auto w-full justify-center lg:mt-10`}
              >
                {copy.crisis.next}
              </button>
            </div>
          )}

          {phase === "error" && error && (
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
              {error === "daily_cap" && cleanToday(storedToday).length > 0 && (
                <section
                  aria-labelledby="today-label"
                  className="home-rise mt-8 w-full text-left"
                  style={delay(0.04)}
                >
                  <h2 id="today-label" className="text-sm text-ink-muted">
                    {copy.today.label}
                  </h2>
                  <ul className="mt-3 flex flex-col gap-2">
                    {cleanToday(storedToday).map((m) => (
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
                              goToday(m);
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
                    onClick={resend}
                    className={`home-press flex min-h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-amber text-base font-semibold text-black hover:bg-amber-soft`}
                  >
                    <RotateCw size={18} aria-hidden />
                    {copy.error.retry}
                  </button>
                )}
                <button
                  type="button"
                  onClick={reset}
                  className={`${chip} w-full justify-center`}
                >
                  {copy.error.back}
                </button>
              </div>
            </div>
          )}

          {/* 다른 영화 추천을 거듭 눌러 보여 줄 영화가 없을 때 (11/27 태오 시안): 오류 안내와 같은 자리, 같은 모양.
              오류가 아니라서 role은 status이고, "다시 시도"는 없다. 본 영화를 다시 꺼내지 않는다 */}
          {phase === "noMore" && result && (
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
                  onClick={reset}
                  className="home-press flex min-h-14 w-full cursor-pointer items-center justify-center rounded-full bg-amber text-base font-semibold text-black hover:bg-amber-soft"
                >
                  {copy.noMore.fresh}
                </button>
                <button
                  type="button"
                  onClick={backToResult}
                  className={`${chip} w-full justify-center`}
                >
                  {copy.noMore.back}
                </button>
              </div>
            </div>
          )}

          {phase === "picking" && result && (
            <Picking
              key={result.recommendation_id}
              recommendationId={result.recommendation_id}
              movieId={result.movie.id}
              title={result.movie.title}
              posterPath={result.movie.poster_path}
              rejects={result.rejects ?? NO_REJECTS}
              onDone={showResult}
            />
          )}

          {phase === "result" && result && (
            <Result
              key={`${result.recommendation_id}:${swapId ?? ""}`}
              result={viewOf(result, swapId)}
              hasMyOtt={(myOtt?.length ?? 0) > 0}
              onGo={goWatch}
              onRetry={retry}
              onFeedback={giveFeedback}
              considered={consideredOf(result, swapId)}
              onSwap={swapPick}
              onExpand={expandCandidates}
              onOpinion={giveOpinion}
              onReport={reportComment}
            />
          )}
        </div>
      </main>
      {/* 폰: 탭 바가 내용을 가리지 않게 그 높이만큼 비운다. 웹에서는 0이다 (tabbar.css) */}
      {tabs && (
        <div
          aria-hidden
          className="shrink-0"
          style={{ height: "var(--tabbar-h)" }}
        />
      )}
    </div>
  );
}
