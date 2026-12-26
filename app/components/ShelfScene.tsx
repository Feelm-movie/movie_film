"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { copy } from "@/content/copy";
import TypewriterCta from "./TypewriterCta";
import { loadTypeSoundOn, playTypeSound } from "@/lib/client/typeSound";
import { DRAWER_SHOWN } from "@/lib/client/drawer";
import meta from "@/lib/client/shelfScene.json";
import { track } from "@/lib/client/analytics";
import { haptic } from "@/lib/client/haptic";
import { pixelImage } from "@/lib/client/tmdb";
import { ChevronLeft, Lock } from "lucide-react";
import { inkSpot } from "@/lib/client/journal";
import inkImage from "./ink.webp";
import paperImage from "./paper.webp";
import {
  FIRST_TYPEWRITER,
  TYPEWRITERS,
  isTypewriterLocked,
  typewriterSound,
  type TypewriterId,
} from "@/lib/client/typewriter";
import { isPadLandscape } from "@/lib/client/padLandscape";

// 타자기 고르기, 실시간 3D 장면 (12/21 태오). 가게 진열장에서 물건을 고르는 흐름이다:
// ① 들어서면 멀리서 책장이 보이고 카메라가 다가온다(버튼 없이 바로. 누르면 바로 끝난다)
// ② 타자기를 누르면 카메라가 실제로 움직여 비스듬한 책장에서 그 타자기 정면으로 간다(그림을 바꿔 끼우지 않는다).
//    타자기는 앞으로 살짝 나오고, 위아래와 양옆으로 끌어 돌려 볼 수 있다. 누르면 그 타자기의 소리가 난다
// ③ 정했으면 "이 타자기로 쓰기" 하나만 누른다. 타자기 밖을 누르거나 Esc를 누르면 카메라가 책장으로 물러난다
// 장면은 Blender에서 만든 것 그대로다(feelm-main/feelm_shelf/build.py --bake). 책장과 방의 빛은 구운 그림이고,
// 타자기와 금속은 브라우저가 직접 비춘다. 그리기는 움직일 때만 한다.
const j = copy.journal;
const LEAVE = 180;
const IN = 900; // 다가가기
const OUT = 520; // 물러나기(열림보다 짧게)
const INTRO = 2800;
const SLIDE = 620; // 옆 책장으로 넘어가기
const REST_PITCH = 0.36;
const PITCH_MIN = -1.2;
const PITCH_MAX = 1.5;
const STEP = Math.PI / 12;
const IDS = TYPEWRITERS.map((t) => t.id) as readonly TypewriterId[];

type Rect = { x: number; y: number; w: number; h: number };
type Spot = Rect & { id: TypewriterId | "posters" };
/** 서랍에 꽂힌 포스터 한 장. 그 영화에 남긴 기록이 있으면 뒷면에 적힌다 */
export type ShelfPoster = {
  src: string;
  title: string;
  /** 그 기록이 적힌 장의 id. 보관함에서 그 장을 펼칠 때 쓴다 */
  page?: string;
  day?: string;
  mood?: string;
  note?: string;
  /** 이 영화에 쓴 기록 장 수. 있으면 포스터를 빼기 전에 한 번 묻는다 */
  notes?: number;
  /** 이 영화에 관람평을 올렸다(기록을 지워도 남는다) */
  shared?: boolean;
  /** 봤다고 알려 준 영화의 번호. 기본으로 꽂아 둔 영화에는 없다 */
  id?: number;
  /** 영화 번호(TMDB). 기본으로 꽂아 둔 영화에도 있다. "기록하러 가기"로 그 영화의 장을 찾거나 만들 때 쓴다 */
  movieId?: number;
};
const POSTER_HINT_KEY = "feelm:poster_hint";
const SHELVES = 2;
const ROW = 5; // 펼친 포스터 한 줄에 서는 장 수
const SECOND = meta.second as readonly string[];
const shelfOf = (id: TypewriterId | null) =>
  id && SECOND.includes(id) ? 1 : 0;
type Api = {
  select: (id: TypewriterId) => void;
  back: () => void;
  shelf: (i: number) => void;
  fan: (open: boolean) => void;
  flip: (i: number) => void;
  /** 꾹 누른 카드를 위로 끄는 중(카드 높이의 몇 배만큼). null이면 놓았다 */
  pull: (i: number, by: number | null) => void;
  /** 위로 밀어 서랍에서 뺀다 */
  remove: (i: number) => void;
  skip: () => void;
  key: (k: string) => boolean;
  down: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  up: (x: number, y: number) => "tap" | "out" | "drag";
  wake: () => void;
};

export default function ShelfScene({
  start,
  current,
  posters = [],
  onPosterRemove,
  onPosterWrite,
  onArchive,
  onPick,
  onFail,
  onLost,
}: {
  /** 처음이면 카메라가 멀리서 다가오고, 타자기를 바꾸러 왔으면 바로 책장이다 */
  start: "intro" | "shelf";
  current: TypewriterId | null;
  /** 서랍에 꽂을 포스터(앞에 설 것부터, 열 장까지) */
  posters?: ShelfPoster[];
  /** 포스터를 꾹 눌러 위로 밀어 뺐을 때 */
  onPosterRemove?: (p: ShelfPoster) => void;
  /** 뒤집은 포스터에 남긴 기록이 없을 때 "기록하러 가기"를 눌렀다 */
  onPosterWrite?: (p: ShelfPoster) => void;
  /** 보관함(남긴 기록 목록)을 연다. id를 주면 그 장을 펼친 채로 연다. 남긴 기록이 없으면 주지 않는다 */
  onArchive?: (id?: string) => void;
  onPick: (id: TypewriterId) => void;
  /** 3D를 그릴 수 없는 기기에서는 부모가 그림 방식으로 바꾼다 */
  onFail: () => void;
  /** 그리던 3D 화면을 기기가 거둬 갔을 때 */
  onLost: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const model = useRef<HTMLButtonElement>(null);
  const api = useRef<Api | null>(null);
  const [ready, setReady] = useState(false);
  const [panning, setPanning] = useState(start === "intro");
  const [spots, setSpots] = useState<Spot[]>([]);
  const [chosen, setChosen] = useState<TypewriterId>(
    current ?? FIRST_TYPEWRITER,
  );
  const [zoom, setZoom] = useState(false);
  // 포스터 칸: 누르면 서랍에서 포스터가 펼쳐지고(fan), 한 장을 누르면 뒤집혀 뒷면의 기록이 보인다(flip)
  const [fan, setFan] = useState(false);
  const [flip, setFlip] = useState(-1);
  // 마지막으로 뒤집은 포스터. 카드를 되돌린 뒤에도 버튼이 사라지는 동안 글자를 붙들고 있는다
  const [faced, setFaced] = useState<ShelfPoster | null>(null);
  const [cards, setCards] = useState<{ spread: Rect[]; focus: Rect } | null>(
    null,
  );
  // 책장은 왼쪽에서 오른쪽으로 이어진다. 쓰던 타자기가 있는 책장에서 시작한다
  const [shelf, setShelf] = useState(() => shelfOf(current));
  const [sliding, setSliding] = useState(false);
  // 가로로 든 아이패드에서는 책장 두 개를 한 화면에 세운다(12/26 태오 시안). 넘길 책장이 없으니 화살표와 점도 없다
  const [both, setBoth] = useState(isPadLandscape);
  const firstShelf = useRef(shelf);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false); // 밀어 넘긴 손짓이 타자기 누르기로 이어지지 않게
  const [leaving, setLeaving] = useState(false);
  const fail = useRef(onFail);
  const lost = useRef(onLost);
  const posterList = useRef(posters);
  // 펼친 포스터 목록: 한 장을 빼면 이 화면에서 바로 사라진다(부모는 저장만 한다)
  const [shown, setShown] = useState(() => posters.slice(0, DRAWER_SHOWN));
  const [removed, setRemoved] = useState("");
  // 밀어 빼는 방법은 포스터를 처음 펼친 그 한 번만 알려 준다(이 기기에 적어 둔다)
  const [hint] = useState(() => {
    try {
      return !window.localStorage.getItem(POSTER_HINT_KEY);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!fan || !hint) return;
    try {
      window.localStorage.setItem(POSTER_HINT_KEY, "1");
    } catch {
      // 적어 두지 못하면 다음에 한 번 더 보일 뿐이다
    }
  }, [fan, hint]);
  const press = useRef<{
    i: number;
    id: number;
    y: number;
    x: number;
    h: number;
    armed: boolean;
    timer: number;
  } | null>(null);
  const ate = useRef(false); // 꾹 누른 손짓이 누르기(뒤집기)로 이어지지 않게
  const removeCard = (i: number) => {
    const p = shown[i];
    if (!p) return;
    haptic("heavy");
    api.current?.remove(i);
    setFlip(-1);
    setShown((l) => l.filter((_, n) => n !== i));
    setRemoved(j.posterRemoved(p.title));
    onPosterRemove?.(p);
  };
  // 쓴 기록이 있는 포스터는 들어 올린 채로 묻고, 그대로 두면 제자리로 내려온다(12/24 태오)
  const [asking, setAsking] = useState(-1);
  const asked = asking >= 0 ? shown[asking] : undefined;
  const [askedText, setAskedText] = useState(""); // 닫히는 동안에도 글자를 붙들고 있는다
  const keepButton = useRef<HTMLButtonElement>(null);
  const askRemove = (i: number) => {
    const p = shown[i];
    if (!p || asking >= 0) return;
    if (!p.notes) return removeCard(i);
    haptic("tap");
    api.current?.pull(i, 0.4);
    setAskedText(
      [j.erasePoster(p.notes), p.shared && j.eraseShared]
        .filter(Boolean)
        .join(" "),
    );
    setAsking(i);
  };
  const keepCard = () => {
    api.current?.pull(asking, null);
    setAsking(-1);
  };
  useEffect(() => {
    if (asking >= 0) keepButton.current?.focus({ preventScroll: true });
  }, [asking]);
  const intro = useRef(start === "intro");
  // 기록에 들어오면 카메라가 책장을 지나 타자기 앞까지 먼저 간다: 고른 적이 없으면 기본 타자기, 있으면 쓰던 타자기.
  // 밖을 누르면 책장으로 물러나 둘러본다. 타자기를 바꾸러 왔을 때(start가 shelf)는 책장에서 시작한다
  const first = useRef<TypewriterId>(current ?? FIRST_TYPEWRITER);
  const land = useRef(() => {});
  useEffect(() => {
    fail.current = onFail;
    lost.current = onLost;
    land.current = () => {
      setChosen(first.current);
      setZoom(true);
      setPanning(false);
    };
  });

  // 측정: 어떤 타자기를 꺼내 살펴보는지(잠긴 것 포함)
  useEffect(() => {
    if (zoom)
      track("typewriter_view", {
        typewriter: chosen,
        locked: isTypewriterLocked(chosen),
      });
  }, [zoom, chosen]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let dead = false;
    // 측정: 기록 탭을 눌러 3D 책장이 보이기까지 걸린 시간과 실패. 그래픽 칩 이름으로 기기 기준을 정한다
    const clock = { t0: 0 };
    let gpu = "unknown";
    const loaded = (ok: boolean) =>
      track("shelf_load", {
        ok,
        ms: Math.round(window.performance.now() - clock.t0),
        gpu: gpu.slice(0, 100),
        dpr: Math.round(window.devicePixelRatio * 100) / 100,
      });
    let cleanup = () => {};
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    (async () => {
      clock.t0 = window.performance.now();
      const [THREE, { GLTFLoader }, { DRACOLoader }, { RoomEnvironment }] =
        await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/loaders/DRACOLoader.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
        ]);
      if (dead) return;
      const V = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      try {
        const gl = renderer.getContext();
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        gpu = String(
          gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
        );
      } catch {
        // 이름을 못 읽어도 장면은 그린다
      }
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.95;
      renderer.setClearColor(0x0b0a09);
      const canvas = renderer.domElement;
      // 나가면서 스스로 놓아준 것(dead)은 세지 않는다
      canvas.addEventListener("webglcontextlost", () => {
        if (!dead) lost.current();
      });
      canvas.className = "tp-canvas";
      canvas.setAttribute("aria-hidden", "true");

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.22; // 밤이다. 방의 빛은 약하게만

      const draco = new DRACOLoader();
      draco.setDecoderPath("/draco/");
      draco.setDecoderConfig({ type: "wasm" });
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      const tex = new THREE.TextureLoader();
      const baked = async (url: string) => {
        const t = await tex.loadAsync(url);
        t.flipY = false;
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
      };
      // 책장 둘의 구운 그림은 크다(4096). 전화기와 태블릿에서는 반 크기를 받아 그래픽 메모리를 아낀다
      const size = window.matchMedia("(pointer: coarse)").matches ? "_2k" : "";
      const [gltf, shelfMap, shelfBMap, roomMap] = await Promise.all([
        loader.loadAsync("/models/shelf/shelf.glb"),
        baked(`/models/shelf/bake_shelf${size}.webp`),
        baked(`/models/shelf/bake_shelfB${size}.webp`),
        baked("/models/shelf/bake_room.webp"),
      ]);
      if (dead) {
        renderer.dispose();
        return;
      }
      const world = gltf.scene;
      scene.add(world);
      world.updateMatrixWorld(true);
      // 구운 빛은 그대로 칠한다(조명 계산도 색 보정도 다시 하지 않는다). 유리는 얇게 비친다
      world.traverse((o) => {
        const m = o as import("three").Mesh;
        if (!m.isMesh) return;
        const map = {
          baked_shelf: shelfMap,
          baked_shelfB: shelfBMap,
          baked_room: roomMap,
        }[o.name];
        if (map) {
          m.material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
          return;
        }
        const mat = m.material as import("three").MeshStandardMaterial;
        if (mat?.name?.startsWith("glass")) {
          m.material = new THREE.MeshStandardMaterial({
            color: 0xcfd8dc,
            transparent: true,
            opacity: 0.1,
            roughness: 0.05,
            metalness: 0,
            depthWrite: false,
          });
        }
      });

      // 두 번째 책장은 오른쪽(DX)에 따로 서 있다. 놓인 것이 달라 조명도 따로 구웠다
      const DX = meta.shelfDX;

      // 타자기를 비추는 빛: 선반 아래 조명, 스탠드, 위에서 내려오는 따뜻한 빛 (Blender 장면과 같은 자리)
      for (const p of [...meta.downlights, ...meta.downlightsB]) {
        const l = new THREE.PointLight(0xffb86b, 0.55, 1.1, 2);
        l.position.copy(V(p));
        scene.add(l);
      }
      const lamp = new THREE.PointLight(0xffb060, 0.5, 1.6, 2);
      lamp.position.copy(V(meta.lamp));
      scene.add(lamp);
      // 처음 온 사람에게는 스탠드가 기본 타자기를 비춘다: 카메라가 멈추면 불이 밝아져 그 타자기 위에 빛이 고인다.
      // 타자기가 스스로 빛나지는 않는다(번짐 없음). 다른 타자기를 집으면 원래 밝기로 돌아간다
      const nudge = { goal: 0, val: 0 };
      const beam = new THREE.SpotLight(0xffb060, 0, 1.4, 0.62, 0.85, 1.6);
      beam.position.copy(V(meta.lamp));
      scene.add(beam, beam.target);
      const pc = document.createElement("canvas");
      pc.width = pc.height = 128;
      const pg = pc.getContext("2d")!;
      const pgr = pg.createRadialGradient(64, 64, 4, 64, 64, 64);
      pgr.addColorStop(0, "rgba(255,255,255,1)");
      pgr.addColorStop(0.5, "rgba(255,255,255,0.35)");
      pgr.addColorStop(1, "rgba(255,255,255,0)");
      pg.fillStyle = pgr;
      pg.fillRect(0, 0, 128, 128);
      const poolMap = new THREE.CanvasTexture(pc);
      const pool = new THREE.MeshBasicMaterial({
        map: poolMap,
        color: 0xffa64d,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const ceiling = new THREE.DirectionalLight(0xffc98a, 1.5);
      ceiling.position.set(-0.5, 3.2, 2.2);
      ceiling.target.position.set(0, 0.75, 0);
      scene.add(ceiling, ceiling.target);
      const cool = new THREE.DirectionalLight(0xb8d0ff, 0.25);
      cool.position.set(3, 1.6, 2.6);
      scene.add(cool);

      // 타자기마다 가운데를 축으로 도는 손잡이(pivot)를 만든다
      type Tw = {
        id: TypewriterId;
        pivot: import("three").Group;
        home: import("three").Vector3;
        size: import("three").Vector3;
        yaw: number;
        pitch: number;
        vy: number;
        vp: number;
        out: number; // 앞으로 나온 정도 0~1
        lift: number; // 꺼냈을 때 들어 올리는 높이
        fwd: number; // 꺼냈을 때 앞으로 나오는 거리
        shelf: number; // 놓인 책장(0이 왼쪽)
        shadow: import("three").MeshBasicMaterial;
      };
      // 타자기 밑 그림자: 굽지 않고 따로 그린다. 타자기를 꺼내면 옅어지며 사라져 빈 자리에 그림자가 남지 않는다
      const sc = document.createElement("canvas");
      sc.width = sc.height = 128;
      const sg = sc.getContext("2d")!;
      const grad = sg.createRadialGradient(64, 64, 6, 64, 64, 64);
      grad.addColorStop(0, "rgba(0,0,0,0.9)");
      grad.addColorStop(0.55, "rgba(0,0,0,0.5)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      sg.fillStyle = grad;
      sg.fillRect(0, 0, 128, 128);
      const shadowMap = new THREE.CanvasTexture(sc);
      const SHADOW = 0.8;
      const tws = new Map<TypewriterId, Tw>();
      for (const id of IDS) {
        const root = world.getObjectByName(id);
        if (!root) continue;
        const box = new THREE.Box3().setFromObject(root);
        // 꺼낸 타자기는 어느 쪽으로 돌려도 선반과 바닥에 닿지 않아야 한다:
        // 도는 반지름만큼 들어 올리고(바닥은 원래 놓여 있던 높이), 책장 앞면 밖으로 그만큼 나온다
        const size0 = box.getSize(new THREE.Vector3());
        const center0 = box.getCenter(new THREE.Vector3());
        const radius = size0.length() / 2;
        const shadow = new THREE.MeshBasicMaterial({
          map: shadowMap,
          transparent: true,
          opacity: SHADOW,
          depthWrite: false,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        const blob = new THREE.Mesh(
          new THREE.PlaneGeometry(size0.x * 1.22, size0.z * 1.3),
          shadow,
        );
        blob.rotation.x = -Math.PI / 2;
        blob.position.set(center0.x, box.min.y + 0.0015, center0.z);
        world.add(blob);
        const pivot = new THREE.Group();
        pivot.position.copy(box.getCenter(new THREE.Vector3()));
        world.add(pivot);
        pivot.attach(root);
        tws.set(id, {
          id,
          pivot,
          home: pivot.position.clone(),
          size: box.getSize(new THREE.Vector3()),
          yaw: 0,
          pitch: 0,
          vy: 0,
          vp: 0,
          out: 0,
          shelf: shelfOf(id),
          shadow,
          lift: radius - size0.y / 2 + 0.012,
          fwd: meta.shelf.d / 2 - center0.z + radius + 0.02,
        });
      }
      if (tws.size !== IDS.length) throw new Error("typewriter missing");
      {
        const t = tws.get(FIRST_TYPEWRITER)!;
        const floor = t.home.y - t.size.y / 2;
        beam.target.position.set(t.home.x, floor, t.home.z);
        const spill = new THREE.Mesh(
          new THREE.PlaneGeometry(t.size.x * 2.3, t.size.z * 2.3),
          pool,
        );
        spill.rotation.x = -Math.PI / 2;
        spill.position.set(t.home.x, floor + 0.001, t.home.z);
        world.add(spill);
      }

      // 포스터 칸: 반쯤 열린 서랍에 포스터가 꽂혀 있다(가장 최근 것이 맨 앞, 다섯 장까지). 밤 조명에 맞춰 어둡게 칠한다.
      // 칸을 누르면 서랍에서 나와 펼쳐지고, 한 장을 누르면 앞으로 나오며 뒤집혀 뒷면에 그 영화에 남긴 기록이 보인다
      const ph = meta.posters.h * 0.82;
      const pw = (ph * 2) / 3;
      const pc0 = V(meta.posters.center);
      type Card = {
        info: ShelfPoster;
        group: import("three").Group;
        front: import("three").MeshBasicMaterial;
        back: import("three").MeshBasicMaterial;
        drawn: boolean;
        home: import("three").Vector3;
        homeRot: [number, number];
        k: number; // 펼쳐진 정도
        f: number; // 앞으로 나와 뒤집힌 정도
        pull: number; // 꾹 눌러 위로 끌어 올린 정도(카드 높이의 배수)
        held: boolean;
        at: import("three").Vector3 | null; // 펼친 자리(한 장이 빠지면 남은 장이 미끄러져 메운다)
        out: number; // 빠져나가는 정도
      };
      const NIGHT = new THREE.Color(0x6a5e52);
      const DAY = new THREE.Color(0xffffff);
      const cardGeo = new THREE.PlaneGeometry(pw, ph);
      const list = posterList.current.slice(0, DRAWER_SHOWN);
      const tuck =
        list.length > 1
          ? Math.min(
              pw * 0.62,
              (meta.posters.w - 0.02 - pw) / (list.length - 1),
            )
          : 0;
      tex.setCrossOrigin("anonymous");
      const cards3: Card[] = list.map((info, i) => {
        const front = new THREE.MeshBasicMaterial({
          color: NIGHT,
          toneMapped: false,
          transparent: true,
        });
        const back = new THREE.MeshBasicMaterial({
          color: 0xf3ecdf,
          toneMapped: false,
        });
        const group = new THREE.Group();
        const fm = new THREE.Mesh(cardGeo, front);
        const bm = new THREE.Mesh(cardGeo, back);
        bm.rotation.y = Math.PI;
        fm.position.z = 0.0006;
        bm.position.z = -0.0006;
        group.add(fm, bm);
        // 맨 앞(i=0)이 왼쪽 앞, 뒤로 갈수록 오른쪽으로 조금씩 비껴 선다
        const home = new THREE.Vector3(
          pc0.x + (i - (list.length - 1) / 2) * tuck,
          pc0.y + ph / 2,
          pc0.z +
            0.05 -
            Math.min(0.024, 0.1 / Math.max(1, list.length - 1)) * i,
        );
        const homeRot: [number, number] = [-0.1, ((i % 3) - 1) * 0.03];
        group.position.copy(home);
        group.rotation.set(homeRot[0], 0, homeRot[1]);
        group.visible = false; // 그림이 오면 보인다
        world.add(group);
        tex.load(
          pixelImage(info.src),
          (t) => {
            if (dead) return;
            t.colorSpace = THREE.SRGBColorSpace;
            front.map = t;
            front.needsUpdate = true;
            group.visible = true;
            wake();
          },
          undefined,
          () => {},
        );
        return {
          info,
          group,
          front,
          back,
          drawn: false,
          home,
          homeRot,
          pull: 0,
          held: false,
          at: null,
          out: 0,
          k: 0,
          f: 0,
        };
      });
      // 뒷면: 종이에 날짜, 제목, 그날의 마음과 남긴 글을 적는다(이 기기 안에서만 그린다)
      const drawBack = async (c: Card) => {
        if (c.drawn) return;
        c.drawn = true;
        const W = 600,
          H = 900,
          M = 54;
        const cv = document.createElement("canvas");
        cv.width = W;
        cv.height = H;
        const g = cv.getContext("2d")!;
        const serif =
          getComputedStyle(el)
            .getPropertyValue("--font-serif")
            .trim() || "serif";
        // 글씨 조각은 적을 글자를 알려 줘야 그 조각이 내려온다. 종이 그림도 함께 기다린다
        const words = [
          c.info.title,
          c.info.mood,
          c.info.note,
          c.info.day,
          j.mood,
          j.after,
          j.posterEmpty,
        ].join(" ");
        const paper = new Image();
        paper.src = paperImage.src;
        const ink = new Image();
        ink.src = inkImage.src;
        await Promise.all([
          document.fonts.load(`32px ${serif}`, words).catch(() => {}),
          paper.decode().catch(() => {}),
          ink.decode().catch(() => {}),
        ]);
        if (dead) return;
        // 글자는 종이를 깔기 전에 찍는다. 오른쪽 아래 턱에 빛이 걸려 눌린 것처럼 보인다
        g.shadowColor = "rgba(255,252,244,0.85)";
        g.shadowOffsetX = 1;
        g.shadowOffsetY = 2;
        g.shadowBlur = 1;
        g.textBaseline = "top";
        const wrap = (text: string, y: number, lh: number, max: number) => {
          let line = "";
          let n = 0;
          for (const ch of text.replace(/\s+/g, " ")) {
            if (g.measureText(line + ch).width > W - M * 2) {
              if (++n >= max) {
                g.fillText(line.slice(0, -1) + "…", M, y);
                return y + lh;
              }
              g.fillText(line, M, y);
              y += lh;
              line = ch.trim();
            } else line += ch;
          }
          if (line) {
            g.fillText(line, M, y);
            y += lh;
          }
          return y;
        };
        const { info } = c;
        let y = M;
        if (info.day) {
          g.fillStyle = "#1f1a14";
          g.font = `26px ${serif}`;
          g.fillText(info.day.replaceAll("-", ". ") + ".", M, y);
          y += 48;
        }
        g.fillStyle = "#16120d";
        g.font = `600 42px ${serif}`;
        y = wrap(info.title, y, 56, 2) + 14;
        g.strokeStyle = "rgba(43,38,32,0.25)";
        g.setLineDash([6, 6]);
        g.beginPath();
        g.moveTo(M, y);
        g.lineTo(W - M, y);
        g.stroke();
        y += 34;
        const part = (label: string, text: string, max: number) => {
          g.fillStyle = "#1f1a14";
          g.font = `600 24px ${serif}`;
          g.fillText(label, M, y);
          y += 40;
          g.fillStyle = "#16120d";
          g.font = `33px ${serif}`;
          y = wrap(text, y, 50, max) + 30;
        };
        if (info.mood) part(j.mood, info.mood, 4);
        if (info.note) part(j.after, info.note, 8);
        if (!info.mood && !info.note) {
          g.fillStyle = "#1f1a14";
          g.font = `30px ${serif}`;
          wrap(j.posterEmpty, y + 10, 46, 3);
        }
        g.shadowColor = "transparent";
        // 잉크가 덜 묻은 자리를 덜어 내고, 그 아래에 종이를 깐다
        if (ink.naturalWidth) {
          const [ix, iy] = inkSpot(`${info.title}${info.day ?? ""}`);
          g.globalCompositeOperation = "destination-in";
          g.fillStyle = g.createPattern(ink, "repeat")!;
          g.save();
          g.translate(-ix, -iy);
          g.fillRect(ix, iy, W, H);
          g.restore();
        }
        g.globalCompositeOperation = "destination-over";
        if (paper.naturalWidth) {
          g.drawImage(paper, 0, 0, W, W);
          g.drawImage(paper, 0, W, W, W);
        }
        g.fillStyle = "#d2c6b4";
        g.fillRect(0, 0, W, H);
        const t = new THREE.CanvasTexture(cv);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        c.back.map = t;
        c.back.color.set(0xffffff);
        c.back.needsUpdate = true;
        wake();
      };
      let fanOpen = false;
      let focus = -1;
      const leaving: Card[] = []; // 위로 밀려 빠져나가는 중인 카드

      // 카메라: 책장 전체가 화면에 들어오게 거리를 맞춘다(전화기는 너비에, 데스크톱은 높이에 맞는다)
      const VFOV = 2 * Math.atan(meta.camera.sensor / 2 / meta.camera.lens);
      const camera = new THREE.PerspectiveCamera(
        (VFOV * 180) / Math.PI,
        1,
        0.05,
        60,
      );
      const half = Math.tan(VFOV / 2);
      const restDir = V(meta.camera.pos).sub(V(meta.camera.target)).normalize();
      const restTarget = new THREE.Vector3(0, meta.shelf.h * 0.6, 0);
      const pose = { pos: new THREE.Vector3(), tgt: new THREE.Vector3() };
      let shelfIdx = firstShelf.current;
      let bothShelves = isPadLandscape();
      // 위에 얹힌 글(여는 말)과 아래 탭 막대가 차지하는 높이. 화면 크기가 바뀔 때만 다시 잰다
      // (여는 말이 고르라는 말로 바뀔 때 다시 재면 카메라가 튄다. 글이 없는 살펴보기에서는 마지막 값을 쓴다)
      const room = { top: 0, bottom: 0 };
      const measure = () => {
        const box = el.getBoundingClientRect();
        const title = el.parentElement?.querySelector(".tp-shelf-title");
        if (title) room.top = title.getBoundingClientRect().bottom - box.top;
        const jr = el.closest(".jr");
        const bar = jr ? parseFloat(getComputedStyle(jr).paddingBottom) : 0;
        room.bottom = (bar || 0) + Math.min(28, Math.max(14, box.height * 0.03));
      };
      const LAMP_TOP = meta.lamp[1] + 0.08; // 책장 위에서 가장 높은 것은 스탠드 갓이다
      const rest = () => {
        const a = camera.aspect;
        const wide = a > 1;
        const d =
          Math.max(
            (meta.shelf.h * (wide ? 0.72 : 0.68)) / half,
            (meta.shelf.w * 0.58) / (half * a),
          ) * 1.02;
        const tgt = restTarget.clone();
        tgt.x += bothShelves ? DX / 2 + 0.05 : DX * shelfIdx;
        // 스탠드가 글과 겹치면(12/26 아이패드, PC) 책장을 글 아래로 내리고, 아래가 모자라면 그만큼 물러난다
        const h = Math.max(el.clientHeight, 1);
        const top = Math.max(0.25, 1 - (2 * (room.top + 12)) / h);
        const low = -1 + (2 * room.bottom) / h;
        let dist = d;
        if (LAMP_TOP - tgt.y > top * half * d) {
          dist = Math.max(d, (LAMP_TOP + 0.04) / (half * (top - low)));
          tgt.y = LAMP_TOP - top * half * dist;
        }
        if (bothShelves) dist = Math.max(dist * 1.08, 1.92 / (half * a)); // 두 책장의 양 끝과 바닥이 화면 안에 들어오게
        return { pos: tgt.clone().addScaledVector(restDir, dist), tgt };
      };
      const front = (t: Tw) => {
        const a = camera.aspect;
        const want = t.size.length() / 2; // 돌려도 화면 밖으로 나가지 않을 반지름
        const d = Math.max(want / (half * a * 1.04), want / (half * 0.5));
        const tgt = t.home.clone().add(new THREE.Vector3(0, t.lift, t.fwd));
        return {
          pos: tgt.clone().add(new THREE.Vector3(0, 0.02, d)),
          tgt: tgt.clone().add(new THREE.Vector3(0, -half * d * 0.12, 0)), // 아래에 이름과 버튼이 있어 타자기를 살짝 위에 둔다
        };
      };

      // 포스터를 펼쳐 보는 자리: 책장 앞 허공에 한 줄로 선다. 좁은 화면에서는 겹쳐서 부채처럼 선다
      const fanAt = () => {
        const a = camera.aspect;
        const n = Math.max(cards3.length, 1);
        // 다섯 장까지는 한 줄, 그보다 많으면 두 줄(윗줄이 최근 것)
        const rows = n > ROW ? 2 : 1;
        const cols = rows > 1 ? Math.ceil(n / 2) : n;
        const rowGap = ph * 1.16;
        const d = Math.max(
          (ph + rowGap * (rows - 1)) / ((rows > 1 ? 0.66 : 0.46) * 2 * half),
          (pw * (1 + 0.42 * (cols - 1))) / (0.84 * 2 * half * a),
        );
        const W = 2 * half * a * d * 0.84;
        const gap = cols > 1 ? Math.min(pw * 1.1, (W - pw) / (cols - 1)) : 0;
        const tgt = new THREE.Vector3(
          pc0.x,
          pc0.y + ph * 0.62,
          meta.shelf.d / 2 + 0.42,
        );
        const pos = tgt.clone().add(new THREE.Vector3(0, 0, d));
        const lift = half * d * 0.1;
        const slots = cards3.map((_, i) => {
          const r = rows > 1 && i >= cols ? 1 : 0;
          const inRow = r ? n - cols : cols;
          const k = (r ? i - cols : i) - (inRow - 1) / 2;
          return {
            pos: new THREE.Vector3(
              tgt.x + k * gap,
              tgt.y +
                lift +
                (rows > 1 ? (0.5 - r) * rowGap : 0) -
                k * k * 0.006,
              tgt.z + (n - i) * 0.004,
            ),
            rz: -k * 0.04,
          };
        });
        // 한 장을 볼 때: 화면 너비의 80%나 높이의 68%를 채울 만큼 가까이
        const df = Math.max(pw / (0.8 * 2 * half * a), ph / (0.68 * 2 * half));
        const near = new THREE.Vector3(
          tgt.x,
          tgt.y + half * df * 0.1,
          pos.z - df,
        );
        return { pose: { pos, tgt }, slots, near };
      };

      let active: Tw | null = null;
      let move: {
        t0: number;
        dur: number;
        a: typeof pose;
        b: typeof pose;
        ease: (t: number) => number;
        done?: () => void;
      } | null = null;
      const easeInOut = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
      const go = (
        b: typeof pose,
        dur: number,
        ease = easeInOut,
        done?: () => void,
      ) => {
        if (calm || dur <= 0) {
          pose.pos.copy(b.pos);
          pose.tgt.copy(b.tgt);
          move = null;
          done?.();
        } else
          move = {
            t0: performance.now(),
            dur,
            a: { pos: pose.pos.clone(), tgt: pose.tgt.clone() },
            b,
            ease,
            done,
          };
        wake();
      };

      let raf = 0;
      let dragging: { x: number; y: number; moved: boolean } | null = null;
      let press = 0;
      const ray = new THREE.Raycaster();
      const project = () => {
        const r = el.getBoundingClientRect();
        const list: Spot[] = [];
        const p = new THREE.Vector3();
        for (const t of tws.values()) {
          if (!bothShelves && t.shelf !== shelfIdx) continue;
          let x0 = 1,
            y0 = 1,
            x1 = -1,
            y1 = -1;
          for (const sx of [-1, 1])
            for (const sy of [-1, 1])
              for (const sz of [-1, 1]) {
                p.set(
                  t.home.x + (sx * t.size.x) / 2,
                  t.home.y + (sy * t.size.y) / 2,
                  t.home.z + (sz * t.size.z) / 2,
                ).project(camera);
                x0 = Math.min(x0, p.x);
                x1 = Math.max(x1, p.x);
                y0 = Math.min(y0, p.y);
                y1 = Math.max(y1, p.y);
              }
          // 누르기 쉽게 44px보다 작아지지 않게 한다
          const w = Math.max(((x1 - x0) / 2) * r.width, 48);
          const h = Math.max(((y1 - y0) / 2) * r.height, 48);
          list.push({
            id: t.id,
            x: (((x0 + x1) / 2 + 1) / 2) * r.width - w / 2,
            y: ((1 - (y0 + y1) / 2) / 2) * r.height - h / 2,
            w,
            h,
          });
        }
        if ((bothShelves || shelfIdx === 0) && cards3.length) {
          // 서랍과 그 위로 보이는 포스터
          let x0 = 1,
            y0 = 1,
            x1 = -1,
            y1 = -1;
          for (const sx of [-1, 1])
            for (const sy of [0, 1])
              for (const sz of [-1, 1]) {
                p.set(
                  pc0.x + (sx * meta.posters.w) / 2,
                  pc0.y + sy * ph,
                  pc0.z + sz * 0.12,
                ).project(camera);
                x0 = Math.min(x0, p.x);
                x1 = Math.max(x1, p.x);
                y0 = Math.min(y0, p.y);
                y1 = Math.max(y1, p.y);
              }
          list.push({
            id: "posters",
            x: ((x0 + 1) / 2) * r.width,
            y: ((1 - y1) / 2) * r.height,
            w: ((x1 - x0) / 2) * r.width,
            h: ((y1 - y0) / 2) * r.height,
          });
        }
        setSpots(list);
      };

      const draw = () => {
        raf = 0;
        let more = false;
        const now = performance.now();
        if (move) {
          const k = Math.min(1, (now - move.t0) / move.dur);
          const e = move.ease(k);
          pose.pos.lerpVectors(move.a.pos, move.b.pos, e);
          pose.tgt.lerpVectors(move.a.tgt, move.b.tgt, e);
          if (k >= 1) {
            const done = move.done;
            move = null;
            done?.();
          } else more = true;
        }
        camera.position.copy(pose.pos);
        camera.lookAt(pose.tgt);
        for (const t of tws.values()) {
          const on = t === active;
          const goal = on ? 1 : 0;
          if (Math.abs(goal - t.out) > 0.001) {
            t.out = calm ? goal : t.out + (goal - t.out) * (on ? 0.1 : 0.2);
            more = true;
          } else t.out = goal;
          if (
            on &&
            !dragging &&
            (Math.abs(t.vy) > 4e-4 || Math.abs(t.vp) > 4e-4)
          ) {
            t.yaw += t.vy;
            t.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, t.pitch + t.vp));
            t.vy *= 0.93;
            t.vp *= 0.93;
            more = true;
          }
          if (!on && (Math.abs(t.yaw) > 0.001 || Math.abs(t.pitch) > 0.001)) {
            // 내려놓으면 제자리 각도로 돌아간다(가까운 쪽으로)
            t.yaw = Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw));
            t.yaw *= calm ? 0 : 0.8;
            t.pitch *= calm ? 0 : 0.8;
            more = true;
          }
          t.shadow.opacity = SHADOW * (1 - Math.min(1, t.out * 1.6));
          const dip = on ? press : 0;
          t.pivot.position.set(
            t.home.x,
            t.home.y + t.lift * t.out - 0.012 * dip,
            t.home.z + t.fwd * t.out,
          );
          t.pivot.rotation.set(
            t.pitch + REST_PITCH * t.out * (on ? 1 : 0),
            t.yaw,
            0,
          );
        }
        if (cards3.length) {
          const lay = fanAt();
          cards3.forEach((c, i) => {
            const gk = fanOpen ? 1 : 0;
            const gf = fanOpen && focus === i ? 1 : 0;
            if (Math.abs(gk - c.k) > 0.001) {
              c.k = calm
                ? gk
                : c.k + (gk - c.k) * (fanOpen ? 0.13 - i * 0.012 : 0.24);
              more = true;
            } else c.k = gk;
            if (Math.abs(gf - c.f) > 0.001) {
              c.f = calm ? gf : c.f + (gf - c.f) * (gf ? 0.13 : 0.22);
              more = true;
            } else c.f = gf;
            const s = lay.slots[i];
            if (!c.at || calm) c.at = (c.at ?? s.pos.clone()).copy(s.pos);
            else if (c.at.distanceToSquared(s.pos) > 1e-7) {
              c.at.lerp(s.pos, 0.2);
              more = true;
            } else c.at.copy(s.pos);
            if (!c.held && c.pull > 0.002) {
              c.pull *= calm ? 0 : 0.7; // 놓으면 제자리로 내려온다
              more = true;
            }
            const big = c.held ? 1.05 : 1;
            if (Math.abs(c.group.scale.x - big) > 0.001) {
              c.group.scale.setScalar(
                calm ? big : c.group.scale.x + (big - c.group.scale.x) * 0.3,
              );
              more = true;
            }
            c.group.position.lerpVectors(c.home, c.at, c.k).lerp(lay.near, c.f);
            c.group.position.y += c.pull * ph;
            c.group.position.y += Math.sin(Math.PI * c.k) * 0.12; // 서랍에서 뽑혀 나오는 길
            c.group.rotation.set(
              c.homeRot[0] * (1 - c.k),
              Math.PI * c.f,
              (c.homeRot[1] + (s.rz - c.homeRot[1]) * c.k) * (1 - c.f),
            );
            c.front.color.lerpColors(NIGHT, DAY, c.k);
            c.group.renderOrder = c.f > 0.01 || c.held ? 99 : cards3.length - i;
          });
        }
        for (let i = leaving.length - 1; i >= 0; i--) {
          const c = leaving[i];
          c.out = calm ? 1 : c.out + (1 - c.out) * 0.2;
          c.group.position.y += ph * 0.09;
          c.front.opacity = 1 - c.out;
          if (c.out > 0.97) {
            world.remove(c.group);
            leaving.splice(i, 1);
          } else more = true;
        }
        if (Math.abs(nudge.goal - nudge.val) > 0.004) {
          nudge.val = calm
            ? nudge.goal
            : nudge.val + (nudge.goal - nudge.val) * 0.045;
          more = true;
        } else nudge.val = nudge.goal;
        beam.intensity = 16 * nudge.val;
        pool.opacity = 0.5 * nudge.val;
        if (press > 0.01) {
          press *= 0.72;
          more = true;
        } else press = 0;
        renderer.render(scene, camera);
        const b = model.current;
        if (b && active) {
          b.dataset.yaw = String(Math.round((active.yaw * 180) / Math.PI));
          b.dataset.pitch = String(
            Math.round(((active.pitch + REST_PITCH) * 180) / Math.PI),
          );
        }
        if (more) raf = requestAnimationFrame(draw);
      };
      const wake = () => {
        if (!raf) raf = requestAnimationFrame(draw);
      };

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) return;
        // 아이패드를 돌리면 한 화면에 세우는 책장 수가 바뀐다
        bothShelves = isPadLandscape();
        setBoth(bothShelves);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        measure();
        // 화면 크기가 바뀌면 지금 보는 자리(책장 또는 타자기 앞)를 새 크기에 맞춘다
        if (!move) {
          const p = fanOpen ? fanAt().pose : active ? front(active) : rest();
          pose.pos.copy(p.pos);
          pose.tgt.copy(p.tgt);
        }
        camera.position.copy(pose.pos);
        camera.lookAt(pose.tgt);
        camera.updateMatrixWorld();
        if (fanOpen) setCards(cardRects());
        else if (!active) projectAtRest();
        wake();
      };
      // 펼친 포스터와 가까이 본 한 장이 화면 어디에 놓이는지(누르는 자리)
      const cardRects = () => {
        const lay = fanAt();
        camera.position.copy(lay.pose.pos);
        camera.lookAt(lay.pose.tgt);
        camera.updateMatrixWorld();
        const r = el.getBoundingClientRect();
        const v = new THREE.Vector3();
        const at = (c: import("three").Vector3): Rect => {
          const a = v
            .set(c.x - pw / 2, c.y + ph / 2, c.z)
            .project(camera)
            .clone();
          const b = v.set(c.x + pw / 2, c.y - ph / 2, c.z).project(camera);
          return {
            x: ((a.x + 1) / 2) * r.width,
            y: ((1 - a.y) / 2) * r.height,
            w: ((b.x - a.x) / 2) * r.width,
            h: ((a.y - b.y) / 2) * r.height,
          };
        };
        const out = {
          spread: lay.slots.map((s) => at(s.pos)),
          focus: at(lay.near),
        };
        camera.position.copy(pose.pos);
        camera.lookAt(pose.tgt);
        camera.updateMatrixWorld();
        return out;
      };
      // 누르는 자리는 카메라가 책장 앞에 멈춰 섰을 때를 기준으로 잰다
      const projectAtRest = () => {
        const r = rest();
        camera.position.copy(r.pos);
        camera.lookAt(r.tgt);
        camera.updateMatrixWorld();
        project();
        const lampTop = V(meta.lamp).setY(LAMP_TOP).project(camera);
        el.dataset.lampTop = String(
          Math.round(((1 - lampTop.y) / 2) * el.clientHeight),
        ); // 글과 겹치지 않는지 자동 검사가 읽는다
        camera.position.copy(pose.pos);
        camera.lookAt(pose.tgt);
        camera.updateMatrixWorld();
      };

      camera.aspect =
        Math.max(el.clientWidth, 1) / Math.max(el.clientHeight, 1);
      camera.updateProjectionMatrix();
      measure();
      const lure = () => {
        if (first.current !== FIRST_TYPEWRITER) return; // 스탠드는 기본 타자기를 비출 때만 밝아진다
        nudge.goal = 1;
        wake();
      };
      const pickUp = (id: TypewriterId) => {
        const t = tws.get(id);
        if (!t) return;
        active = t;
        if (id !== FIRST_TYPEWRITER) nudge.goal = 0;
        t.yaw = 0;
        t.pitch = 0;
        t.vy = t.vp = 0;
        go(front(t), IN);
      };
      // 들어올 때는 책장에서 멈추지 않고 타자기 앞까지 간다
      let landTimer = 0;
      const arrive = () => {
        if (dead || active || fanOpen) return;
        pickUp(first.current);
        land.current();
      };
      const r0 = rest();
      if (intro.current && !calm) {
        // 멀리, 조금 더 옆에서 시작해 다가온다
        pose.tgt.copy(r0.tgt).add(new THREE.Vector3(0, 0.18, 0));
        pose.pos.copy(r0.tgt).addScaledVector(
          restDir
            .clone()
            .add(new THREE.Vector3(0.16, 0.1, 0))
            .normalize(),
          r0.pos.distanceTo(r0.tgt) * 1.85,
        );
        go(r0, INTRO, easeOut, () => {
          lure();
          // 책장 전체를 잠깐 보여 준 뒤(기본 타자기라면 스탠드 불이 밝아진다) 그 타자기 앞으로 간다
          landTimer = window.setTimeout(arrive, 520);
        });
      } else {
        pose.pos.copy(r0.pos);
        pose.tgt.copy(r0.tgt);
        lure();
        if (intro.current) arrive();
        else setPanning(false);
      }

      const hit = (x: number, y: number) => {
        if (!active) return false;
        const r = el.getBoundingClientRect();
        ray.setFromCamera(
          new THREE.Vector2(
            ((x - r.left) / r.width) * 2 - 1,
            -((y - r.top) / r.height) * 2 + 1,
          ),
          camera,
        );
        return ray.intersectObject(active.pivot, true).length > 0;
      };

      api.current = {
        select: pickUp,
        fan: (open) => {
          if (active || open === fanOpen) return;
          fanOpen = open;
          focus = -1;
          if (open) {
            cards3.forEach((c) => void drawBack(c));
            setCards(cardRects());
            go(fanAt().pose, IN);
          } else go(rest(), OUT, easeOut);
        },
        flip: (i) => {
          if (!fanOpen) return;
          focus = i;
          wake();
        },
        pull: (i, by) => {
          const c = cards3[i];
          if (!c || !fanOpen) return;
          c.held = by !== null;
          if (by !== null) c.pull = by;
          wake();
        },
        remove: (i) => {
          const c = cards3[i];
          if (!c || !fanOpen) return;
          cards3.splice(i, 1);
          c.held = false;
          leaving.push(c);
          focus = -1;
          setCards(cardRects()); // 남은 장의 누르는 자리를 다시 잰다
          wake();
        },
        back: () => {
          active = null;
          dragging = null;
          go(rest(), OUT, easeOut);
          projectAtRest(); // 기본 타자기 앞에서 시작한 사람은 책장의 누르는 자리를 아직 잰 적이 없다
        },
        shelf: (i) => {
          if (active || i === shelfIdx) return;
          shelfIdx = i;
          setSpots([]);
          setSliding(true);
          go(rest(), SLIDE, easeInOut, () => {
            projectAtRest();
            setSliding(false);
          });
        },
        skip: () => {
          if (move && move.done) {
            const done = move.done;
            pose.pos.copy(move.b.pos);
            pose.tgt.copy(move.b.tgt);
            move = null;
            done();
            wake();
          }
        },
        key: (k) => {
          const t = active;
          if (!t) return false;
          if (k === "ArrowLeft") t.yaw -= STEP;
          else if (k === "ArrowRight") t.yaw += STEP;
          else if (k === "ArrowUp")
            t.pitch = Math.max(PITCH_MIN, t.pitch - STEP);
          else if (k === "ArrowDown")
            t.pitch = Math.min(PITCH_MAX, t.pitch + STEP);
          else if (k === "Enter" || k === " ") press = 1;
          else return false;
          t.vy = t.vp = 0;
          wake();
          return true;
        },
        down: (x, y) => {
          dragging = { x, y, moved: false };
          if (active) active.vy = active.vp = 0;
        },
        move: (x, y) => {
          const t = active;
          if (!dragging || !t) return;
          const dx = x - dragging.x;
          const dy = y - dragging.y;
          if (!dragging.moved && Math.hypot(dx, dy) < 5) return;
          dragging.moved = true;
          dragging.x = x;
          dragging.y = y;
          // 손가락이 간 만큼 돈다: 화면 너비를 다 끌면 반 바퀴
          const k = Math.PI / Math.min(el.clientWidth, 560);
          t.vy = dx * k;
          t.vp = dy * k;
          t.yaw += t.vy;
          t.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, t.pitch + t.vp));
          wake();
        },
        up: (x, y) => {
          const d = dragging;
          dragging = null;
          if (!d) return "drag";
          if (d.moved) {
            if (calm && active) active.vy = active.vp = 0;
            wake();
            return "drag";
          }
          if (!hit(x, y)) return "out";
          press = 1;
          wake();
          return "tap";
        },
        wake,
      };

      const ro = new ResizeObserver(resize);
      ro.observe(el);
      el.prepend(canvas);
      resize();
      setReady(true);
      loaded(true);

      cleanup = () => {
        api.current = null;
        cancelAnimationFrame(raf);
        window.clearTimeout(landTimer);
        ro.disconnect();
        canvas.remove();
        scene.traverse((o) => {
          const m = o as import("three").Mesh;
          m.geometry?.dispose();
          const mat = m.material;
          (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
            (x as import("three").MeshBasicMaterial).map?.dispose();
            x.dispose();
          });
        });
        cardGeo.dispose();
        shadowMap.dispose();
        poolMap.dispose();
        env.dispose();
        pmrem.dispose();
        draco.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      };
      if (dead) cleanup();
    })().catch(() => {
      if (dead) return;
      loaded(false);
      fail.current();
    });

    return () => {
      dead = true;
      cleanup();
    };
  }, []);

  const back = () => {
    if (asking >= 0) return keepCard();
    if (fan) {
      // 뒤집어 보던 한 장이 있으면 먼저 그것을 내려놓는다
      if (flip >= 0) {
        setFlip(-1);
        api.current?.flip(-1);
        return;
      }
      setFan(false);
      api.current?.fan(false);
      return;
    }
    if (!zoom) return;
    api.current?.back();
    setZoom(false);
  };
  const away = zoom || fan; // 책장에서 벗어나 무언가를 가까이 보고 있다
  // 다가가 있을 때 Esc는 기록을 닫지 않고 책장으로 물러난다.
  // 화면이 바뀌는 그 순간부터 받아야 한다(늦게 붙으면 그 사이의 Esc가 기록을 닫아 버린다)
  useLayoutEffect(() => {
    if (!away) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      back();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  // 살펴보기 버튼이 생기면 각도를 한 번 적어 준다
  useEffect(() => {
    if (zoom) api.current?.wake();
  }, [zoom]);

  const turn = (i: number) => {
    if (both || away || panning || sliding || i < 0 || i >= SHELVES || i === shelf)
      return;
    setShelf(i);
    api.current?.shelf(i);
  };
  const tryIt = (id: TypewriterId) => {
    if (loadTypeSoundOn()) playTypeSound(typewriterSound(id), "key");
    haptic("tick");
  };
  const leave = (then: () => void) => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => {
      setLeaving(false);
      then();
    }, LEAVE);
  };

  return (
    <div
      className={`tp tp-shelf tp-3d ${zoom ? "tp-zoomed" : ""} ${panning ? "tp-panning" : ""} ${leaving ? "tp-leaving" : ""}`}
      onPointerDown={(e) => {
        if (panning) api.current?.skip();
        swipe.current = away ? null : { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        // 책장을 옆으로 밀면 다음 책장으로 넘어간다(왼쪽으로 밀면 오른쪽 책장)
        const from = swipe.current;
        swipe.current = null;
        if (!from) return;
        const dx = e.clientX - from.x;
        if (
          Math.abs(dx) < 48 ||
          Math.abs(dx) < Math.abs(e.clientY - from.y) * 1.5
        )
          return;
        swiped.current = true;
        window.setTimeout(() => (swiped.current = false), 0);
        turn(shelf + (dx < 0 ? 1 : -1));
      }}
      onPointerCancel={() => (swipe.current = null)}
    >
      {/* 카메라가 다가오는 동안에는 여는 말, 멈추면 고르라는 말. 살펴볼 때는 이름이 대신한다 */}
      {!away && (
        <h3
          key={panning ? "intro" : "shelf"}
          className={`tp-title tp-shelf-title ${start === "intro" ? "tp-typed" : ""}`}
        >
          {panning ? j.introTitle : j.shelfTitle}
          {panning && <span className="tp-sub">{j.introNote}</span>}
        </h3>
      )}
      <div
        className={`tp-stage3d ${ready ? "tp-stage3d-ready" : ""} ${panning ? "tp-scene-pan" : ""}`}
        ref={host}
        role="group"
        aria-label={j.shelfLabel}
      >
        {/* 타자기 자리마다 누를 수 있는 투명한 버튼(카메라가 책장을 볼 때의 자리) */}
        {!away &&
          spots.map((s) => {
            const id = s.id;
            return (
              <button
                key={id}
                type="button"
                className={
                  id === "posters" ? "tp-spot tp-spot-posters" : "tp-spot"
                }
                aria-label={id === "posters" ? j.posters : j.typewriters[id]}
                data-current={current === id || undefined}
                tabIndex={panning ? -1 : 0}
                style={{ left: s.x, top: s.y, width: s.w, height: s.h }}
                onClick={() => {
                  if (panning || sliding || swiped.current || !api.current)
                    return;
                  if (id === "posters") {
                    setFan(true);
                    api.current.fan(true);
                    return;
                  }
                  haptic("tap");
                  setChosen(id);
                  setZoom(true);
                  api.current.select(id);
                }}
              >
                {/* 서랍 칸: 살짝 어두운 투명 아크릴 판과 제목으로 "여기를 누르면 내 기록이 있다"를 알린다(12/22 태오) */}
                {id === "posters" && (
                  <span className="tp-drawer-label" aria-hidden>
                    {j.posters}
                  </span>
                )}
                {id !== "posters" && isTypewriterLocked(id) && (
                  <span className="tp-spot-lock" aria-hidden>
                    <Lock size={12} strokeWidth={2.4} />
                  </span>
                )}
              </button>
            );
          })}
        {/* 포스터 펼쳐 보기: 한 장을 누르면 앞으로 나오며 뒤집혀 뒷면의 기록이 보인다. 다시 누르면 돌아가고, 밖을 누르면 서랍으로 들어간다 */}
        {fan && cards && (
          <>
            <button
              type="button"
              className="tp-fan-out"
              aria-label={j.postersClose}
              onClick={() => {
                if (!ate.current) back(); // 카드를 밀어 뺀 손을 뗄 때는 닫지 않는다
              }}
            />
            {shown.map((p, i) => {
              const on = flip === i;
              const r = on ? cards.focus : cards.spread[i];
              if (!r) return null;
              return (
                <button
                  key={p.src}
                  type="button"
                  className="tp-card"
                  aria-label={p.title}
                  aria-pressed={on}
                  aria-keyshortcuts="Delete"
                  style={{
                    left: r.x,
                    top: r.y,
                    width: r.w,
                    height: r.h,
                    zIndex: on ? 9 : shown.length - i,
                  }}
                  // 꾹 눌러 위로 밀면 서랍에서 빠진다. 키보드로는 Delete
                  onPointerDown={(e) => {
                    if (on || e.button > 0) return;
                    const el = e.currentTarget;
                    const id = e.pointerId;
                    window.clearTimeout(press.current?.timer);
                    press.current = {
                      i,
                      id,
                      x: e.clientX,
                      y: e.clientY,
                      h: r.h,
                      armed: false,
                      timer: window.setTimeout(() => {
                        const g = press.current;
                        if (!g || g.id !== id) return;
                        g.armed = true;
                        try {
                          el.setPointerCapture(id);
                        } catch {
                          // 이미 손을 뗐다
                        }
                        navigator.vibrate?.(8);
                        api.current?.pull(i, 0);
                      }, 320),
                    };
                  }}
                  onPointerMove={(e) => {
                    const g = press.current;
                    if (!g || g.id !== e.pointerId) return;
                    if (!g.armed) {
                      // 꾹 누르기 전에 움직이면 그냥 지나가는 손짓이다
                      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10) {
                        window.clearTimeout(g.timer);
                        press.current = null;
                      }
                      return;
                    }
                    api.current?.pull(g.i, Math.max(0, g.y - e.clientY) / g.h);
                  }}
                  onPointerUp={(e) => {
                    const g = press.current;
                    if (!g || g.id !== e.pointerId) return;
                    window.clearTimeout(g.timer);
                    press.current = null;
                    if (!g.armed) return;
                    ate.current = true;
                    window.setTimeout(() => (ate.current = false), 60);
                    if (g.y - e.clientY > g.h * 0.35) askRemove(g.i);
                    else api.current?.pull(g.i, null);
                  }}
                  onPointerCancel={() => {
                    const g = press.current;
                    if (!g) return;
                    window.clearTimeout(g.timer);
                    press.current = null;
                    if (g.armed) api.current?.pull(g.i, null);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={(e) => {
                    if (e.key === "Delete" || e.key === "Backspace") {
                      e.preventDefault();
                      askRemove(i);
                    }
                  }}
                  onClick={() => {
                    if (ate.current || asking >= 0) return;
                    const next = on ? -1 : i;
                    setFlip(next);
                    if (next >= 0) setFaced(shown[next]);
                    api.current?.flip(next);
                  }}
                />
              );
            })}
            {hint && flip < 0 && asking < 0 && shown.length > 0 && (
              <p className="tp-fan-hint">{j.posterRemoveHint}</p>
            )}
            <div
              className="tp-erase"
              data-on={asked ? true : undefined}
              inert={!asked}
              onClick={(e) => {
                if (e.target === e.currentTarget && !ate.current) keepCard();
              }}
            >
              <div role="group" aria-label={askedText}>
                <p>{askedText}</p>
                <div>
                  <button
                    type="button"
                    className="tp-erase-yes home-press"
                    onClick={() => {
                      const i = asking;
                      setAsking(-1);
                      removeCard(i);
                    }}
                  >
                    {j.erase}
                  </button>
                  <button
                    type="button"
                    className="tp-erase-no home-press"
                    ref={keepButton}
                    onClick={keepCard}
                  >
                    {j.eraseKeep}
                  </button>
                </div>
              </div>
            </div>
            <p className="tp-card-text tp-card-gone" role="status">
              {removed}
            </p>
            {/* 뒷면에 적힌 글을 화면 낭독기도 읽을 수 있게 글자로도 둔다 */}
            <p className="tp-card-text" aria-live="polite">
              {flip >= 0 &&
                shown[flip] &&
                (shown[flip].mood || shown[flip].note
                  ? [shown[flip].title, shown[flip].mood, shown[flip].note]
                      .filter(Boolean)
                      .join(". ")
                  : `${shown[flip].title}. ${j.posterEmpty}`)}
            </p>
          </>
        )}
        {/* 뒤집은 포스터의 버튼: 남긴 기록이 있으면 보관함의 그 기록으로, 없으면 그 영화의 종이로 간다(12/22, 12/23 태오).
            기본으로 꽂아 둔 영화도 같다. 카드가 돌아가면 짧게 사라진다 */}
        {faced &&
          (faced.note
            ? faced.page && onArchive
            : faced.movieId !== undefined && onPosterWrite) && (
            <button
              type="button"
              className="tp-card-write home-press"
              data-on={(fan && flip >= 0) || undefined}
              onClick={() => {
                if (!faced.note) return onPosterWrite?.(faced);
                haptic("tap");
                leave(() => onArchive?.(faced.page));
              }}
            >
              {faced.note ? j.archiveCard : j.posterWrite}
            </button>
          )}
        {/* 펼친 포스터 바로 아래(12/23 태오). 접히거나 한 장을 뒤집으면 짧게 사라진다 */}
        {onArchive && cards && cards.spread.length > 0 && (
          <button
            type="button"
            className="tp-archive home-press"
            data-on={(fan && flip < 0 && asking < 0) || undefined}
            data-hint={hint || undefined}
            style={
              {
                "--low": `${Math.max(...cards.spread.map((r) => r.y + r.h))}px`,
              } as CSSProperties
            }
            onClick={() => {
              haptic("tap");
              leave(() => onArchive());
            }}
          >
            {j.archiveOpen}
          </button>
        )}
        {/* 살펴보기: 화면 어디서든 끌면 타자기가 돈다. 타자기를 누르면 눌리고, 밖을 누르면 물러난다 */}
        {zoom && (
          <button
            type="button"
            ref={model}
            className="tp-model3d"
            aria-label={j.tryIt(j.typewriters[chosen])}
            data-ready="true"
            data-yaw="0"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              api.current?.down(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => api.current?.move(e.clientX, e.clientY)}
            onPointerUp={(e) => {
              const what = api.current?.up(e.clientX, e.clientY);
              if (what === "tap") tryIt(chosen);
              else if (what === "out") back();
            }}
            onPointerCancel={(e) => api.current?.up(e.clientX, e.clientY)}
            onKeyDown={(e) => {
              if (!api.current?.key(e.key)) return;
              if (e.key === "Enter" || e.key === " ") tryIt(chosen);
              e.preventDefault();
            }}
          />
        )}
      </div>
      {/* 책장 넘기기: 옆으로 밀거나 가장자리 화살표를 누른다. 아래 점은 지금 몇 번째 책장인지 알려 준다 */}
      {!both && !away && !panning && ready && (
        <>
          {shelf > 0 && (
            <button
              type="button"
              className="tp-nav tp-nav-prev"
              aria-label={j.prevShelf}
              onClick={() => turn(shelf - 1)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
          )}
          {shelf < SHELVES - 1 && (
            <button
              type="button"
              className="tp-nav tp-nav-next"
              aria-label={j.nextShelf}
              onClick={() => turn(shelf + 1)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )}
          <div className="tp-dots" aria-hidden="true">
            {Array.from({ length: SHELVES }, (_, i) => (
              <span key={i} data-on={i === shelf || undefined} />
            ))}
          </div>
        </>
      )}
      {/* 밖을 누르면 물러난다는 것을 모르는 사람을 위해 글자로도 길을 둔다(12/23) */}
      <button
        type="button"
        className="tp-toshelf home-press"
        data-on={zoom || undefined}
        onClick={() => {
          haptic("tap");
          back();
        }}
      >
        <ChevronLeft size={18} aria-hidden />
        {j.toShelf}
      </button>
      {zoom && (
        <div className="tp-detail">
          <p className="tp-chosen" aria-live="polite">
            {j.typewriters[chosen]}
          </p>
          <TypewriterCta
            key={chosen}
            id={chosen}
            onPick={() => leave(() => onPick(chosen))}
          />
        </div>
      )}
    </div>
  );
}
