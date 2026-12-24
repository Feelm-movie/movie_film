// 타자 소리 (12/21 태오): 기록을 칠 때 고른 타자기의 소리가 난다. 타자기마다 소리 세트가 다르다.
// 세트는 public/sounds/typewriters/<세트>/ 에 있다: key_1~6(글자), space, return(줄바꿈), bell(종). 로컬 Stable Audio 3로 만든 시험본이다.
// 같은 소리가 되풀이되면 기계처럼 들려서, 글자 소리는 여섯 벌 중 직전과 다른 것을 고르고 높낮이를 조금 흔든다.
// 소리는 처음 칠 때(사용자 동작 안에서) 준비한다. 브라우저는 사용자 동작 전에는 소리를 틀지 못하게 막는다.
export const TYPE_SOUND_KEY = "feelm:typesound";
export type TypeSoundKind = "key" | "space" | "back" | "return" | "bell";

const KEYS = 6;
const files = [
  ...Array.from({ length: KEYS }, (_, i) => `key_${i + 1}`),
  "space",
  "return",
  "bell",
];
const GAIN: Record<TypeSoundKind, number> = {
  key: 0.55,
  space: 0.5,
  back: 0.42,
  return: 0.45,
  bell: 0.35,
};

let ctx: AudioContext | null = null;
const sets = new Map<string, Promise<Map<string, AudioBuffer>>>();
let lastKey = -1;

export function loadTypeSoundOn(): boolean {
  try {
    return window.localStorage.getItem(TYPE_SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveTypeSoundOn(on: boolean) {
  try {
    window.localStorage.setItem(TYPE_SOUND_KEY, on ? "on" : "off");
  } catch {
    // 저장소를 쓸 수 없으면 이번에만 그 설정으로 쓴다
  }
}

export function soundContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function load(set: string, ac: AudioContext) {
  let p = sets.get(set);
  if (!p) {
    p = Promise.all(
      files.map(async (name) => {
        const res = await fetch(`/sounds/typewriters/${set}/${name}.wav`);
        if (!res.ok) throw new Error(`sound ${set}/${name}`);
        return [
          name,
          await ac.decodeAudioData(await res.arrayBuffer()),
        ] as const;
      }),
    ).then((pairs) => new Map(pairs));
    p.catch(() => sets.delete(set)); // 못 받았으면 다음에 다시 받는다
    sets.set(set, p);
  }
  return p;
}

/** 타자기를 골랐을 때 미리 받아 둔다(첫 글자 소리가 늦지 않게). 사용자 동작 안에서 부른다. */
export function prepareTypeSound(set: string) {
  const ac = soundContext();
  if (ac) void load(set, ac).catch(() => {});
}

export function playTypeSound(set: string, kind: TypeSoundKind) {
  const ac = soundContext();
  if (!ac) return;
  void load(set, ac)
    .then((buffers) => {
      let name: string = kind;
      if (kind === "key") {
        let n = Math.floor(Math.random() * KEYS);
        if (n === lastKey) n = (n + 1) % KEYS;
        lastKey = n;
        name = `key_${n + 1}`;
      }
      // 지우는 소리는 따로 만든 것이 없어 스페이스 소리를 낮고 둔하게 튼다(캐리지가 한 칸 물러나는 소리처럼 들린다)
      if (kind === "back") name = "space";
      const buffer = buffers.get(name);
      if (!buffer) return;
      const src = ac.createBufferSource();
      src.buffer = buffer;
      if (kind === "key" || kind === "space")
        src.playbackRate.value = 0.97 + Math.random() * 0.06;
      if (kind === "back") src.playbackRate.value = 0.78 + Math.random() * 0.05;
      const gain = ac.createGain();
      gain.gain.value = GAIN[kind];
      src.connect(gain).connect(ac.destination);
      src.start();
    })
    .catch(() => {}); // 소리를 못 틀어도 기록은 그대로 된다
}

/** 글이 prev에서 next로 바뀌었을 때 날 소리. 칠 때도 지울 때도 소리가 난다. */
export function typeSoundFor(
  prev: string,
  next: string,
  max: number,
): TypeSoundKind | null {
  if (next === prev) return null;
  if (next.length < prev.length) return "back";
  // 한글은 조합 중에 글자 수가 그대로인 채 바뀌는데, 그것도 한 번 친 것이다
  const bellAt = max - 10; // 줄 끝이 가까우면 종이 울린다(남은 칸 10)
  if (prev.length < bellAt && next.length >= bellAt) return "bell";
  return next.endsWith(" ") && !prev.endsWith(" ") ? "space" : "key";
}
