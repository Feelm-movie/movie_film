import { loadTypeSoundOn, soundContext } from "./typeSound";

// 종이 소리(12/24 태오): 보관함이 펼쳐질 때 여러 장이 사라락, 한 장을 펼칠 때 짧게 한 번 난다.
// 타자 소리와 같은 로컬 Stable Audio 3로 만들었다(public/sounds/paper). 쓰는 화면의 소리 버튼을 끄면 함께 꺼진다.
export type PaperSoundKind = "riffle" | "shuffle" | "open" | "close";

const FILES = ["riffle", "page_1", "page_2", "switch"] as const;
// 타자 소리보다 조용하게. 접는 소리는 펼치는 소리보다 작고 짧다
const PLAY: Record<PaperSoundKind, { gain: number; rate: number }> = {
  riffle: { gain: 0.2, rate: 1 },
  shuffle: { gain: 0.09, rate: 1 }, // 그리드와 목록을 바꿀 때: 얇은 종이가 살짝 스치는 짧은 소리(12/24 태오: 여러 장 넘기는 소리는 크고 투박했다)
  open: { gain: 0.16, rate: 1 },
  close: { gain: 0.09, rate: 1.15 },
};

let loading: Promise<Map<string, AudioBuffer>> | null = null;
let turn = 0;
let playing: GainNode | null = null;

function load(ac: AudioContext) {
  loading ??= Promise.all(
    FILES.map(async (name) => {
      const res = await fetch(`/sounds/paper/${name}.wav`);
      if (!res.ok) throw new Error(`sound paper/${name}`);
      return [name, await ac.decodeAudioData(await res.arrayBuffer())] as const;
    }),
  ).then((pairs) => new Map<string, AudioBuffer>(pairs));
  loading.catch(() => (loading = null)); // 못 받았으면 다음에 다시 받는다
  return loading;
}

/** 첫 소리가 움직임보다 늦지 않게 미리 받아 둔다. 사용자 동작 뒤에 부른다 */
export function preparePaperSound() {
  if (!loadTypeSoundOn()) return;
  const ac = soundContext();
  if (ac) void load(ac).catch(() => {});
}

export function playPaperSound(kind: PaperSoundKind) {
  if (!loadTypeSoundOn()) return;
  const ac = soundContext();
  if (!ac) return;
  const asked = performance.now();
  void load(ac)
    .then((buffers) => {
      if (performance.now() - asked > 250) return; // 움직임이 끝난 뒤에 뒤늦게 울리지 않게
      const name =
        kind === "riffle"
          ? "riffle"
          : kind === "shuffle"
            ? "switch"
            : FILES[1 + (turn++ % 2)];
      const buffer = buffers.get(name);
      if (!buffer) return;
      // 빠르게 여러 번 누르면 앞 소리를 줄여 겹쳐 쌓이지 않게 한다
      playing?.gain.setTargetAtTime(0, ac.currentTime, 0.03);
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = PLAY[kind].rate * (0.96 + Math.random() * 0.08);
      const gain = ac.createGain();
      gain.gain.value = PLAY[kind].gain;
      src.connect(gain).connect(ac.destination);
      src.start();
      playing = gain;
    })
    .catch(() => {}); // 소리를 못 틀어도 보관함은 그대로 된다
}
