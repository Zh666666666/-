"use client";

import { Crosshair, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { Button } from "@/components/ui/button";
import { correctTiltWithGravity, restorePhysicalAttitude, sensorAttitude, type CalibrationBaseline } from "@/lib/sensor-attitude";
import { isTrustedRealtimeSample } from "@/lib/sensor-freshness";
import type { SensorSampleItem } from "@/lib/rehab";

type Props = {
  calibrationBaseline?: CalibrationBaseline | null;
  nowMs: number;
  thigh: SensorSampleItem | null | undefined;
  shank: SensorSampleItem | null | undefined;
};

type Placement = "thigh" | "shank";

const sides = ["thigh", "shank"] as const;
const names = { thigh: "大腿", shank: "小腿" };
const angles = ["roll", "pitch", "yaw"] as const;
type Attitude = SensorSampleItem & Record<typeof angles[number], number>;

function liveReading(sample: Props["thigh"], now: number, zero?: CalibrationBaseline[Placement]): Attitude | null {
  if (!sample || !isTrustedRealtimeSample(sample, now)) return null;
  if (!angles.every(key => Number.isFinite(sample[key]))) return null;
  const restored = (() => {
    if (!zero) return sample as Attitude;
    const { roll, pitch, yaw } = zero.offset;
    // A new zero can arrive over SSE before the next snapshot.
    if (sample.zeroKey && sample.zeroKey !== JSON.stringify([zero.zeroGeneration, roll, pitch, yaw])) {
      return sample as Attitude;
    }
    return restorePhysicalAttitude(sample as Attitude, zero.offset);
  })();
  return correctTiltWithGravity(restored);
}

function axisLabel(letter: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#071927";
  ctx.beginPath();
  ctx.arc(48, 48, 45, 0, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 70px Arial";
  ctx.fillText(letter, 48, 51);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }));
  label.renderOrder = 2;
  return label;
}

function createSensor(color: number) {
  // Keep the compass fixed to the observation view, outside the yaw offset.
  const view = new THREE.Group();
  const heading = new THREE.Group();
  const body = new THREE.Group();
  view.add(heading);
  heading.add(body);
  body.quaternion.copy(sensorAttitude(0, 0, 0));

  const shell = new THREE.Mesh(
    new RoundedBoxGeometry(1.78, 1.16, 0.44, 3, 0.12),
    new THREE.MeshStandardMaterial({ color, metalness: 0.22, roughness: 0.42 }),
  );
  shell.castShadow = true;
  const lid = new THREE.Mesh(
    new RoundedBoxGeometry(1.56, 0.96, 0.08, 3, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x142e41 }),
  );
  lid.position.z = 0.22;
  const print = new THREE.Shape();
  print.moveTo(-0.07, -0.32);
  for (const [x, y] of [[0.07, -0.32], [0.07, 0.04], [0.25, 0.04], [0, 0.36], [-0.25, 0.04], [-0.07, 0.04]]) {
    print.lineTo(x, y);
  }
  const mark = new THREE.Mesh(new THREE.ShapeGeometry(print), new THREE.MeshBasicMaterial());
  mark.position.z = 0.265;
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.068), new THREE.MeshBasicMaterial({ color: 0x708499 }));
  led.position.set(0.58, -0.26, 0.26);
  body.add(shell, lid, mark, led);

  const labels = ["#ff7878", "#57efad", "#73caff"].map((tint, i) => {
    const axis = new THREE.Vector3().setComponent(i, 1);
    const arrow = new THREE.ArrowHelper(axis, new THREE.Vector3(), 1.52, tint, 0.24, 0.17);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.31), new THREE.MeshBasicMaterial({ color: tint }));
    shaft.position.copy(axis).multiplyScalar(0.655);
    shaft.quaternion.copy(arrow.quaternion);
    const label = axisLabel("XYZ"[i], tint);
    label.position.copy(axis).multiplyScalar(1.76);
    body.add(arrow, shaft, label);
    return label;
  });

  const compass = new THREE.Group();
  compass.position.y = -1.18;
  compass.rotation.x = -Math.PI / 2;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.71, 1.735, 96), new THREE.MeshBasicMaterial({ color: 0x58819a }));
  compass.add(ring);
  const ticks = [];
  for (let i = 0; i < 72; i++) {
    const angle = i * Math.PI / 36;
    for (const radius of [i % 6 ? 1.62 : 1.49, 1.69]) {
      ticks.push(radius * Math.sin(angle), radius * Math.cos(angle), 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(ticks, 3));
  compass.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x8fb4cb })));
  const forward = new THREE.Mesh(new THREE.CircleGeometry(0.115, 3, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x57efad }));
  forward.position.set(0, 1.47, 0.01);
  compass.add(forward);
  view.add(compass);
  return { view, heading, body, led, labels };
}

function statusClass(online: boolean) {
  return online
    ? "border-emerald-300/50 bg-emerald-400/15 text-emerald-100"
    : "border-slate-400/40 bg-slate-950/45 text-slate-200";
}

export function SensorAttitudeScene({ thigh, shank, nowMs, calibrationBaseline }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const updatePose = useRef<((side: Placement, sample: Attitude | null) => void) | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [alignment, setAlignment] = useState<Placement | null>(null);
  const controls = useRef<{ align: (yaw: number) => void; reset: () => void } | null>(null);
  const readings = {
    thigh: liveReading(thigh, nowMs, calibrationBaseline?.thigh),
    shank: liveReading(shank, nowMs, calibrationBaseline?.shank),
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d2438);
    scene.fog = new THREE.Fog(0x0d2438, 12, 24);

    const camera = new THREE.OrthographicCamera(-4.8, 4.8, 3.15, -3.15, 0.1, 100);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglReady(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    host.replaceChildren(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xe6f5ff, 0x17364c, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshStandardMaterial({ color: 0x15364d, roughness: 0.92 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.82;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(100, 140, 0x4d7188, 0x294d63);
    grid.position.y = -1.80;
    scene.add(grid);

    const sensors = { thigh: createSensor(0x12a37f), shank: createSensor(0x3596ed) };
    scene.add(sensors.thigh.view, sensors.shank.view);
    const defaultAzimuth = -0.44;
    const defaultElevation = 0.61;
    let azimuth = defaultAzimuth;
    let elevation = defaultElevation;
    function positionView() {
      // Orbit both instruments about their own centers to keep the columns aligned.
      for (const side of sides) sensors[side].view.rotation.y = azimuth;
      camera.position.set(0, 10 * Math.sin(elevation), 10 * Math.cos(elevation));
      camera.lookAt(0, 0, 0);
    }
    positionView();

    let resizeFrame = 0;
    const resize = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        const width = Math.max(Math.round(host.getBoundingClientRect().width), 1);
        const height = Math.max(Math.round(host.getBoundingClientRect().height), 1);
        const aspect = width / height;
        const verticalHalf = Math.max(2.22, 4.48 / aspect);
        const horizontalHalf = verticalHalf * aspect;
        sensors.thigh.view.position.x = -horizontalHalf / 2;
        sensors.shank.view.position.x = horizontalHalf / 2;
        const labelSize = Math.max(0.35, 18 * verticalHalf * 2 / height);
        for (const side of sides) {
          for (const label of sensors[side].labels) label.scale.setScalar(labelSize);
        }

        camera.left = -horizontalHalf;
        camera.right = horizontalHalf;
        camera.top = verticalHalf;
        camera.bottom = -verticalHalf;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height, false);
        renderer.render(scene, camera);
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    const targets: Partial<Record<Placement, THREE.Quaternion>> = {};
    const ids: Partial<Record<Placement, string>> = {};
    let animFrame: number | null = null;
    let lastTime = 0;
    const animate = (time: number) => {
      animFrame = null;
      const alpha = 1 - Math.exp(-Math.max(1, time - lastTime) / 28);
      lastTime = time;
      let pending = false;
      for (const side of sides) {
        const target = targets[side];
        if (!target) continue;
        const pose = sensors[side].body.quaternion;
        pose.slerp(target, alpha);
        if (pose.angleTo(target) < 0.0008) {
          pose.copy(target);
          delete targets[side];
        } else {
          pending = true;
        }
      }
      renderer.render(scene, camera);
      if (pending) animFrame = requestAnimationFrame(animate);
    };
    function requestDraw() {
      if (animFrame !== null) return;
      lastTime = performance.now() - 8;
      animFrame = requestAnimationFrame(animate);
    }

    let drag: { id: number; x: number; y: number } | null = null;
    const start = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      host.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== drag?.id) return;
      azimuth += (event.clientX - drag.x) * 0.012;
      elevation = THREE.MathUtils.clamp(elevation + (event.clientY - drag.y) * 0.009, 0.12, 1.48);
      drag.x = event.clientX;
      drag.y = event.clientY;
      positionView();
      requestDraw();
    };
    const stop = () => { drag = null; };
    host.addEventListener("pointerdown", start);
    host.addEventListener("pointermove", move);
    host.addEventListener("lostpointercapture", stop);
    const align = (yaw: number) => {
      for (const side of sides) sensors[side].heading.rotation.y = -THREE.MathUtils.degToRad(yaw);
      requestDraw();
    };
    controls.current = {
      align,
      reset() {
        azimuth = defaultAzimuth;
        elevation = defaultElevation;
        positionView();
        align(0);
      },
    };
    updatePose.current = (side, sample) => {
      if (!sample) {
        if (!ids[side]) return;
        sensors[side].led.material.color.setHex(0x708499);
        requestDraw();
        delete targets[side];
        delete ids[side];
        return;
      }
      // A baseline refresh can change the displayed pose for the same frame.
      const poseKey = [sample.id, sample.roll, sample.pitch, sample.yaw].join(":");
      if (ids[side] === poseKey) return;
      const pose = sensors[side].body.quaternion;
      sensors[side].led.material.color.setHex(0x63ffb3);
      const target = sensorAttitude(sample.roll, sample.pitch, sample.yaw);
      if (!ids[side]) pose.copy(target);
      else if (!targets[side] && pose.angleTo(target) < 0.0008) {
        ids[side] = poseKey;
        return;
      }
      ids[side] = poseKey;
      targets[side] = target;
      requestDraw();
    };

    return () => {
      updatePose.current = null;
      controls.current = null;
      host.removeEventListener("pointerdown", start);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("lostpointercapture", stop);
      if (animFrame !== null) cancelAnimationFrame(animFrame);
      cancelAnimationFrame(resizeFrame);
      observer.disconnect();
      scene.traverse((object) => {
        if (object instanceof THREE.Sprite) {
          object.material.map?.dispose();
          object.material.dispose();
        } else if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    updatePose.current?.("thigh", readings.thigh);
    updatePose.current?.("shank", readings.shank);
  }, [readings.thigh, readings.shank]);

  return (
    <section className="overflow-hidden bg-[#0d2438] text-white" aria-label="双传感器实时三维姿态">
      <div className="grid grid-cols-2 divide-x divide-white/15 bg-slate-950/25 py-3">
        {sides.map(side => {
          const sample = readings[side];
          return (
            <div key={side} className="px-1 text-center md:px-6">
              <div className="flex items-center justify-center gap-2 text-sm font-medium">
                {names[side]}传感器
                <span className={`rounded-full border px-2 py-0.5 text-xs ${statusClass(Boolean(sample))}`}>
                  {sample ? "实时" : "离线"}
                </span>
              </div>
              <dl className="mx-auto mt-2 grid max-w-sm grid-cols-3 text-[11px] tabular-nums sm:text-sm">
                {angles.map(key => (
                  <div key={key}>
                    <dt className="capitalize text-slate-300">{key}</dt>
                    <dd className="font-semibold">{sample ? `${sample[key].toFixed(1)}°` : "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
      <div
        ref={hostRef}
        className="h-[clamp(180px,48vw,320px)] cursor-grab touch-none select-none active:cursor-grabbing"
        data-testid="sensor-attitude-canvas"
      >
        {!webglReady && (
          <p className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-200">
            当前浏览器未能启动 3D 图形，可在上方核对实时读数。
          </p>
        )}
      </div>
      <div className="bg-slate-950/35 px-2 py-3 text-center text-xs leading-5 text-slate-300">
        <div className="mb-2 flex flex-wrap justify-center gap-2">
          <Button type="button" size="sm" disabled={!webglReady || !(readings.thigh || readings.shank)}
            onClick={() => {
              const side = readings.thigh ? "thigh" : "shank";
              const reference = readings[side];
              if (!reference) return;
              controls.current?.align(reference.yaw);
              setAlignment(side);
            }}>
            <Crosshair />对齐当前朝向
          </Button>
          <Button type="button" size="sm" variant="ghost" className="border border-white/25 text-white hover:bg-white/10"
            disabled={!webglReady} onClick={() => {
              controls.current?.reset();
              setAlignment(null);
            }}>
            <RotateCcw />复位视角
          </Button>
        </div>
        <p>{alignment ? `已按${names[alignment]}朝向对齐，仅影响显示` : "拖动查看不同角度 · 对齐不改变实测值"}</p>
        <p>超过 2 秒无新帧时冻结姿态，不预测动作。</p>
      </div>
    </section>
  );
}
