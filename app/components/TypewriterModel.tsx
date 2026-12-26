"use client";

import { useEffect, useRef } from "react";

// 살펴보기의 3D 타자기 (12/21 태오): Blender 모델을 그대로 띄워 손에 든 물건처럼 위아래, 양옆으로 돌려 본다.
// 모델 파일은 public/models/typewriters/<id>.glb (feelm-main/export_glb.py, Draco 압축, 60~90KB).
// 3D 라이브러리는 이 화면에서 타자기를 처음 눌렀을 때만 받는다(홈과 추천 흐름은 무거워지지 않는다).
// 그리기는 움직일 때만 한다(가만히 있으면 쉬어서 전화기가 뜨거워지지 않는다).
const START_YAW = -0.7; // 책장에서 보이던 비스듬한 각도. 여기서 정면으로 돌아와 멈춘다
const REST_PITCH = 0.42; // 살짝 내려다보는 각도(자판이 보인다)
const PITCH_MIN = -1.2;
const PITCH_MAX = 1.5;
const STEP = Math.PI / 12; // 화살표 한 번에 15도

export default function TypewriterModel({
  src,
  label,
  onTap,
  onFail,
}: {
  src: string;
  label: string;
  /** 끌지 않고 누르면(또는 Enter) 눌러 본 것이다 */
  onTap: () => void;
  /** 3D를 그릴 수 없는 기기에서는 부모가 미리 찍어 둔 그림으로 바꾼다 */
  onFail: () => void;
}) {
  const host = useRef<HTMLButtonElement>(null);
  const tap = useRef(onTap);
  const fail = useRef(onFail);
  useEffect(() => {
    tap.current = onTap;
    fail.current = onFail;
  });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let dead = false;
    let cleanup = () => {};
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    (async () => {
      const [THREE, { GLTFLoader }, { DRACOLoader }, { RoomEnvironment }] =
        await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/loaders/DRACOLoader.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
        ]);
      if (dead) return;

      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      const canvas = renderer.domElement;
      // 그리던 3D를 기기가 거둬 가면 빈칸 대신 그림으로 바꾼다. 나가면서 놓아준 것(dead)은 세지 않는다
      canvas.addEventListener("webglcontextlost", () => {
        if (!dead) fail.current();
      });
      canvas.className = "tp-model-canvas";
      canvas.setAttribute("aria-hidden", "true");

      const scene = new THREE.Scene();
      // 방 안의 부드러운 빛(금속과 칠이 비치는 느낌을 낸다)과 책장 조명 같은 따뜻한 빛 하나
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = env;
      scene.environmentIntensity = 0.75;
      const key = new THREE.DirectionalLight(0xffd9a8, 2.2);
      key.position.set(-1.4, 2.6, 2.2);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xbcd0ff, 0.7);
      rim.position.set(2, 1.2, -2.4);
      scene.add(rim);

      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
      camera.position.set(0, 0, 4.6);
      const pivot = new THREE.Group();
      scene.add(pivot);

      const draco = new DRACOLoader();
      draco.setDecoderPath("/draco/");
      draco.setDecoderConfig({ type: "wasm" });
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync(src);
      if (dead) {
        renderer.dispose();
        return;
      }
      // 어떤 타자기든 같은 크기로, 가운데를 축으로 돈다
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const mid = box.getCenter(new THREE.Vector3());
      const fit = 1.55 / Math.max(size.x, size.y, size.z);
      model.scale.setScalar(fit);
      model.position.copy(mid).multiplyScalar(-fit);
      pivot.add(model);

      // 바닥에 닿는 그림자: 타자기와 함께 도는 부드러운 얼룩 하나(가장자리로 갈수록 사라진다)
      const dot = document.createElement("canvas");
      dot.width = dot.height = 128;
      const g = dot.getContext("2d")!;
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, "rgba(0,0,0,0.55)");
      grad.addColorStop(0.55, "rgba(0,0,0,0.22)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const shadowTex = new THREE.CanvasTexture(dot);
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(size.x * fit * 1.5, size.z * fit * 1.7),
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = (-size.y * fit) / 2 - 0.004;
      pivot.add(shadow);

      let yaw = calm ? 0 : START_YAW;
      let pitch = REST_PITCH;
      let vy = 0; // 놓은 뒤 남는 회전 속도
      let vp = 0;
      let goal: number | null = calm ? null : 0; // 처음에 정면으로 돌아오는 목표
      let press = 0; // 눌렀을 때 살짝 내려앉는 정도(1에서 0으로)
      let raf = 0;
      let dragging: { x: number; y: number; moved: boolean } | null = null;

      const draw = () => {
        raf = 0;
        let more = false;
        if (goal !== null) {
          yaw += (goal - yaw) * 0.12;
          if (Math.abs(goal - yaw) < 0.002) {
            yaw = goal;
            goal = null;
          } else more = true;
        }
        if (!dragging && (Math.abs(vy) > 0.0004 || Math.abs(vp) > 0.0004)) {
          yaw += vy;
          pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch + vp));
          vy *= 0.93;
          vp *= 0.93;
          more = true;
        }
        if (press > 0.01) {
          press *= 0.72;
          more = true;
        } else press = 0;
        pivot.rotation.set(pitch, yaw, 0);
        pivot.position.y = -0.05 * press;
        pivot.scale.setScalar(1 - 0.02 * press);
        renderer.render(scene, camera);
        el.dataset.yaw = String(Math.round((yaw * 180) / Math.PI));
        el.dataset.pitch = String(Math.round((pitch * 180) / Math.PI));
        if (more) raf = requestAnimationFrame(draw);
      };
      const wake = () => {
        if (!raf) raf = requestAnimationFrame(draw);
      };

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        wake();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);

      const down = (e: PointerEvent) => {
        el.setPointerCapture(e.pointerId);
        dragging = { x: e.clientX, y: e.clientY, moved: false };
        goal = null;
        vy = vp = 0;
      };
      const move = (e: PointerEvent) => {
        if (!dragging) return;
        const dx = e.clientX - dragging.x;
        const dy = e.clientY - dragging.y;
        if (!dragging.moved && Math.hypot(dx, dy) < 5) return;
        dragging.moved = true;
        dragging.x = e.clientX;
        dragging.y = e.clientY;
        // 손가락이 간 만큼 돈다: 화면 너비를 다 끌면 반 바퀴
        const k = Math.PI / el.clientWidth;
        vy = dx * k;
        vp = dy * k;
        yaw += vy;
        pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch + vp));
        wake();
      };
      const up = () => {
        const d = dragging;
        dragging = null;
        if (!d) return;
        if (!d.moved) {
          press = 1;
          tap.current();
        } else if (calm) vy = vp = 0;
        wake();
      };
      const cancel = () => {
        dragging = null;
      };
      const keydown = (e: KeyboardEvent) => {
        if (e.key === "ArrowLeft") yaw -= STEP;
        else if (e.key === "ArrowRight") yaw += STEP;
        else if (e.key === "ArrowUp") pitch = Math.max(PITCH_MIN, pitch - STEP);
        else if (e.key === "ArrowDown")
          pitch = Math.min(PITCH_MAX, pitch + STEP);
        else if (e.key === "Enter" || e.key === " ") {
          press = 1;
          tap.current();
        } else return;
        goal = null;
        e.preventDefault();
        wake();
      };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", cancel);
      el.addEventListener("keydown", keydown);

      el.appendChild(canvas);
      resize();
      el.dataset.ready = "true";

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        el.removeEventListener("pointerdown", down);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", cancel);
        el.removeEventListener("keydown", keydown);
        canvas.remove();
        scene.traverse((o) => {
          const m = o as import("three").Mesh;
          m.geometry?.dispose();
          const mat = m.material;
          (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) =>
            x.dispose(),
          );
        });
        shadowTex.dispose();
        env.dispose();
        pmrem.dispose();
        draco.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        delete el.dataset.ready;
      };
      if (dead) cleanup();
    })().catch(() => {
      if (!dead) fail.current();
    });

    return () => {
      dead = true;
      cleanup();
    };
  }, [src]);

  return (
    <button type="button" ref={host} className="tp-model" aria-label={label} />
  );
}
