import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  createHaloTexture,
  createPaperMaterial,
  createSheetUniforms,
  createStudioEnvironment,
  pointInQuad,
  projectSheetQuad,
  SHEET_H,
  SHEET_W,
  SheetUniformSet,
} from '../three/paperShader';
import { PlateItem, PlateLoadStatus } from '../types/gallery';

export interface CardSlotHandle {
  element: HTMLDivElement;
  plate: PlateItem;
}

interface SheetRuntimeState {
  intro: number;
  dragYaw: number;
  dragPitch: number;
  velYaw: number;
  velPitch: number;
  prevYaw: number;
  prevPitch: number;
  release: number;
  hover: number;
  hoverTarget: number;
  mouseX: number;
  mouseY: number;
  mouseTX: number;
  mouseTY: number;
  quad: [number, number][] | null;
  overSheet: boolean;
}

interface CardGpuEntry {
  tex: THREE.CanvasTexture;
  mat: THREE.MeshPhysicalMaterial;
  uniforms: SheetUniformSet;
  gpuVerified: boolean;
  renderedIn3D: boolean;
  visibleSinceMs: number | null;
  recoveryAttempts: number;
}

interface GalleryStageCanvasProps {
  slotsRef: React.MutableRefObject<Map<string, CardSlotHandle>>;
  getTexture: (plateId: string) => THREE.CanvasTexture | undefined;
  statuses: Record<string, PlateLoadStatus>;
  onCard3DVerified: (plateId: string) => void;
  onCard3DRendered: (plateId: string) => void;
  onCard3DFailed: (plateId: string) => void;
  onCardClick: (plate: PlateItem) => void;
  paused?: boolean;
}

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

function quadArea(quad: [number, number][] | null): number {
  if (!quad || quad.length !== 4) return 0;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = quad[i];
    const [x2, y2] = quad[(i + 1) % 4];
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      return 0;
    }
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) * 0.5;
}

function createInitialState(): SheetRuntimeState {
  return {
    intro: 0,
    dragYaw: 0,
    dragPitch: 0,
    velYaw: 0,
    velPitch: 0,
    prevYaw: 0,
    prevPitch: 0,
    release: 0,
    hover: 0,
    hoverTarget: 0,
    mouseX: 0,
    mouseY: 0,
    mouseTX: 0,
    mouseTY: 0,
    quad: null,
    overSheet: false,
  };
}

export const GalleryStageCanvas: React.FC<GalleryStageCanvasProps> = ({
  slotsRef,
  getTexture,
  statuses,
  onCard3DVerified,
  onCard3DRendered,
  onCard3DFailed,
  onCardClick,
  paused = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const getTextureRef = useRef(getTexture);
  getTextureRef.current = getTexture;

  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  const onCard3DVerifiedRef = useRef(onCard3DVerified);
  onCard3DVerifiedRef.current = onCard3DVerified;

  const onCard3DRenderedRef = useRef(onCard3DRendered);
  onCard3DRenderedRef.current = onCard3DRendered;

  const onCard3DFailedRef = useRef(onCard3DFailed);
  onCard3DFailedRef.current = onCard3DFailed;

  const onCardClickRef = useRef(onCardClick);
  onCardClickRef.current = onCardClick;

  const statesRef = useRef<Map<string, SheetRuntimeState>>(new Map());
  const cardEntriesRef = useRef<Map<string, CardGpuEntry>>(new Map());
  const dragSessionRef = useRef<{
    plateId: string;
    lastX: number;
    lastY: number;
    moved: number;
  } | null>(null);

  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    // Detect software WebGL rasterizers (SwiftShader/llvmpipe) to cap DPR safely
    let isSoftwareGl = false;
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      isSoftwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(rendererStr);
    } catch {
      isSoftwareGl = false;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
    camera.position.set(0, 0, 8.2);

    const studioEnv = createStudioEnvironment(renderer);
    scene.environment = studioEnv.envMap;

    const key = new THREE.DirectionalLight(0xfff6ec, 1.42);
    key.position.set(-3.3, 2.1, 2.0);
    const fill = new THREE.DirectionalLight(0x9fb6ff, 0.13);
    fill.position.set(3.6, -1.8, 1.6);
    const rim = new THREE.DirectionalLight(0xffffff, 0.1);
    rim.position.set(1.6, 1.2, -2.6);
    const ambient = new THREE.AmbientLight(0xffffff, 0.16);
    const touchLight = new THREE.PointLight(0xdfe8ff, 0, 7.5, 1.35);
    touchLight.position.set(0, 0, 1.7);
    scene.add(key, fill, rim, ambient, touchLight);

    // Dummy 1x1 texture used only for seed program compilation
    const seedData = new Uint8Array([255, 255, 255, 255]);
    const placeholderTex = new THREE.DataTexture(seedData, 1, 1);
    placeholderTex.colorSpace = THREE.SRGBColorSpace;
    placeholderTex.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 72, 96);
    const seedUniforms = createSheetUniforms();
    const seedMat = createPaperMaterial(placeholderTex, seedUniforms);
    const mesh = new THREE.Mesh(geo, seedMat);

    const haloTex = createHaloTexture();
    const haloGeo = new THREE.PlaneGeometry(3.9, 4.9);
    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.3,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.z = -0.62;

    const group = new THREE.Group();
    group.add(mesh);
    group.add(halo);
    scene.add(group);

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    const resize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      const maxDpr = isSoftwareGl ? 1 : 2;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      renderer.setSize(vw, vh, false);
    };
    resize();
    window.addEventListener('resize', resize);

    // Pre-compile the shared shader program once before cards appear
    renderer.compile(scene, camera);

    const isTexImageValid = (tex: THREE.CanvasTexture): boolean => {
      const img = tex.image as { width?: number; height?: number } | undefined;
      return Boolean(img && typeof img.width === 'number' && img.width > 0 && (img.height ?? 0) > 0);
    };

    const ensureCardGpuEntry = (
      id: string,
      plate: PlateItem,
      tex: THREE.CanvasTexture,
    ): CardGpuEntry | null => {
      if (renderer.getContext().isContextLost()) {
        return null;
      }
      if (!isTexImageValid(tex)) {
        onCard3DFailedRef.current(id);
        return null;
      }

      const existing = cardEntriesRef.current.get(id);
      if (existing && existing.tex === tex && existing.gpuVerified && existing.mat.userData.shader) {
        return existing;
      }

      // Clean up stale material if texture instance changed or wasn't compiled
      if (existing) {
        existing.mat.dispose();
        cardEntriesRef.current.delete(id);
      }

      try {
        const uniforms = createSheetUniforms();
        uniforms.uPhase.value = plate.phase;
        uniforms.uAmp.value = plate.amp;

        const mat = createPaperMaterial(tex, uniforms);
        tex.needsUpdate = true;
        renderer.initTexture(tex);

        // Compile per-card material (shares cached GLSL program via customProgramCacheKey)
        mesh.material = mat;
        renderer.compile(scene, camera);

        const shaderCompiled = Boolean(mat.userData.shader);
        if (!shaderCompiled || renderer.getContext().isContextLost()) {
          mat.dispose();
          onCard3DFailedRef.current(id);
          return null;
        }

        const entry: CardGpuEntry = {
          tex,
          mat,
          uniforms,
          gpuVerified: true,
          renderedIn3D: existing?.renderedIn3D ?? false,
          visibleSinceMs: existing?.visibleSinceMs ?? null,
          recoveryAttempts: existing?.recoveryAttempts ?? 0,
        };
        cardEntriesRef.current.set(id, entry);
        onCard3DVerifiedRef.current(id);
        return entry;
      } catch {
        onCard3DFailedRef.current(id);
        return null;
      }
    };

    // Double-check watchdog: verifies every slot with status 'ready' has uploaded & compiled in 3D,
    // and checks visible cards actually render non-zero 3D geometry after UI loads.
    const run3DVerificationWatchdog = () => {
      if (renderer.getContext().isContextLost()) return;
      const now = performance.now();

      for (const [id, slot] of slotsRef.current.entries()) {
        const status = statusesRef.current[id];
        if (status !== 'ready') continue;

        const tex = getTextureRef.current(id);
        if (!tex || !isTexImageValid(tex)) {
          onCard3DFailedRef.current(id);
          continue;
        }

        const entry = ensureCardGpuEntry(id, slot.plate, tex);
        if (!entry) continue;

        if (pausedRef.current) continue;

        const rect = slot.element.getBoundingClientRect();
        const inViewport =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 24 &&
          rect.top < vh - 24 &&
          rect.right > 0 &&
          rect.left < vw;

        if (!inViewport) {
          entry.visibleSinceMs = null;
          continue;
        }

        if (entry.visibleSinceMs === null) {
          entry.visibleSinceMs = now;
        }

        const st = statesRef.current.get(id);
        const validQuad = st ? quadArea(st.quad) > 64 : false;
        const looksStalled =
          now - entry.visibleSinceMs > 1600 &&
          (!entry.renderedIn3D || !entry.mat.userData.shader || !validQuad || (st?.intro ?? 0) < 0.05);

        if (looksStalled) {
          if (entry.recoveryAttempts < 2) {
            entry.recoveryAttempts += 1;
            entry.renderedIn3D = false;
            entry.visibleSinceMs = now;
            // Rebuild per-card WebGL material & re-upload texture cleanly
            entry.mat.dispose();
            cardEntriesRef.current.delete(id);
            const rebuilt = ensureCardGpuEntry(id, slot.plate, tex);
            if (rebuilt && st) {
              st.intro = Math.max(st.intro, 0.25);
            }
          } else {
            cardEntriesRef.current.delete(id);
            entry.mat.dispose();
            onCard3DFailedRef.current(id);
          }
        }
      }

      // Clean up GPU materials for slots unmounted by category switches
      for (const [id, entry] of cardEntriesRef.current.entries()) {
        if (!slotsRef.current.has(id)) {
          entry.mat.dispose();
          cardEntriesRef.current.delete(id);
        }
      }
    };

    const watchdogInterval = window.setInterval(run3DVerificationWatchdog, 750);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      // Force re-upload & re-verify all cards after context restoration
      for (const [, entry] of cardEntriesRef.current.entries()) {
        entry.mat.dispose();
      }
      cardEntriesRef.current.clear();
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    // Pointer listeners
    let cursorNow = '';
    const onPointerMove = (e: PointerEvent) => {
      if (pausedRef.current) return;
      const drag = dragSessionRef.current;

      if (drag) {
        const st = statesRef.current.get(drag.plateId);
        if (st) {
          const dx = e.clientX - drag.lastX;
          const dy = e.clientY - drag.lastY;
          drag.lastX = e.clientX;
          drag.lastY = e.clientY;
          drag.moved += Math.abs(dx) + Math.abs(dy);
          st.dragYaw += dx * 0.006;
          st.dragPitch = clamp(st.dragPitch - dy * 0.0045, -0.6, 0.6);
        }
        return;
      }

      slotsRef.current.forEach((slot, id) => {
        let st = statesRef.current.get(id);
        if (!st) {
          st = createInitialState();
          statesRef.current.set(id, st);
        }
        const rect = slot.element.getBoundingClientRect();
        const insideBox =
          e.clientX >= rect.left - 32 &&
          e.clientX <= rect.right + 32 &&
          e.clientY >= rect.top - 32 &&
          e.clientY <= rect.bottom + 32;

        if (insideBox && rect.width > 0 && rect.height > 0) {
          st.mouseTX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          st.mouseTY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          st.overSheet = pointInQuad(e.clientX, e.clientY, st.quad);
          st.hoverTarget = st.overSheet ? 1 : 0;
        } else {
          st.mouseTX = 0;
          st.mouseTY = 0;
          st.overSheet = false;
          st.hoverTarget = 0;
        }
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      if (pausedRef.current || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, label, [data-no-drag]')) return;

      for (const [id, slot] of slotsRef.current.entries()) {
        const st = statesRef.current.get(id);
        const rect = slot.element.getBoundingClientRect();
        const inSlot =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;

        if (inSlot && (pointInQuad(e.clientX, e.clientY, st?.quad ?? null) || !st?.quad)) {
          if (st) {
            st.velYaw = 0;
            st.velPitch = 0;
            st.prevYaw = st.dragYaw;
            st.prevPitch = st.dragPitch;
          }
          dragSessionRef.current = {
            plateId: id,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: 0,
          };
          break;
        }
      }
    };

    const onPointerUp = () => {
      const drag = dragSessionRef.current;
      if (!drag) return;
      const st = statesRef.current.get(drag.plateId);
      if (st) {
        st.release = 0.6;
      }
      if (drag.moved < 6) {
        const slot = slotsRef.current.get(drag.plateId);
        if (slot) {
          onCardClickRef.current(slot.plate);
        }
      }
      dragSessionRef.current = null;
    };

    const onPointerLeave = () => {
      statesRef.current.forEach((st) => {
        st.hoverTarget = 0;
        st.overSheet = false;
      });
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('scroll', run3DVerificationWatchdog, { passive: true });

    const clock = new THREE.Clock();
    const lightPos = new THREE.Vector3();
    let rafId = 0;

    const frame = () => {
      rafId = requestAnimationFrame(frame);

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      const nowMs = performance.now();

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, vw, vh);
      renderer.clear();

      if (pausedRef.current) {
        if (cursorNow !== '') {
          cursorNow = '';
          document.body.style.cursor = '';
        }
        return;
      }

      renderer.setScissorTest(true);
      let anyOver = false;
      const activeDragId = dragSessionRef.current?.plateId ?? null;

      for (const [id, slot] of slotsRef.current.entries()) {
        const tex = getTextureRef.current(id);
        if (!tex) continue;

        // Pre-upload & GPU-verify every loaded plate strictly before batch progression,
        // even if the bottom cards in the 4-card batch sit slightly below the fold.
        const entry = ensureCardGpuEntry(id, slot.plate, tex);
        if (!entry || !entry.gpuVerified) continue;

        const rect = slot.element.getBoundingClientRect();
        const pad = 42;
        const boxLeft = rect.left - pad;
        const boxTop = rect.top - pad;
        const boxW = rect.width + pad * 2;
        const boxH = rect.height + pad * 2;

        // Cull offscreen cards from per-frame scissor drawing
        if (
          boxTop + boxH < 0 ||
          boxTop > vh ||
          boxLeft + boxW < 0 ||
          boxLeft > vw ||
          rect.width <= 0 ||
          rect.height <= 0
        ) {
          entry.visibleSinceMs = null;
          continue;
        }

        if (entry.visibleSinceMs === null) {
          entry.visibleSinceMs = nowMs;
        }

        let st = statesRef.current.get(id);
        if (!st) {
          st = createInitialState();
          statesRef.current.set(id, st);
        }

        const isDraggingThis = activeDragId === id;
        st.intro += (1 - st.intro) * Math.min(1, dt * 2.6);

        if (isDraggingThis) {
          const k = Math.min(1, dt * 14);
          st.velYaw += ((st.dragYaw - st.prevYaw) / Math.max(dt, 1e-3) - st.velYaw) * k;
          st.velPitch += ((st.dragPitch - st.prevPitch) / Math.max(dt, 1e-3) - st.velPitch) * k;
          st.velYaw = clamp(st.velYaw, -7, 7);
          st.velPitch = clamp(st.velPitch, -4, 4);
        } else {
          st.dragYaw += st.velYaw * dt;
          st.dragPitch = clamp(st.dragPitch + st.velPitch * dt, -0.6, 0.6);
          const decay = Math.pow(0.018, dt);
          st.velYaw *= decay;
          st.velPitch *= decay;
          st.release = Math.max(0, st.release - dt);
          if (st.release <= 0) {
            const home = Math.round(st.dragYaw / (Math.PI * 2)) * Math.PI * 2;
            const k = Math.min(1, dt * 0.65);
            st.dragYaw += (home - st.dragYaw) * k;
            st.dragPitch -= st.dragPitch * k;
          }
        }
        st.prevYaw = st.dragYaw;
        st.prevPitch = st.dragPitch;

        st.mouseX += (st.mouseTX - st.mouseX) * Math.min(1, dt * 3.0);
        st.mouseY += (st.mouseTY - st.mouseY) * Math.min(1, dt * 3.0);
        st.hover += (st.hoverTarget - st.hover) * Math.min(1, dt * 4.5);
        if (st.overSheet) anyOver = true;

        // Per-plate dedicated material + uniforms (zero shared-material mutation races)
        const t = reducedMotion ? 2.4 : elapsed;
        const idle = reducedMotion ? 0 : 1;
        const rise = 1 - st.intro;

        const { mat, uniforms } = entry;
        uniforms.uTime.value = t;
        uniforms.uPhase.value = slot.plate.phase;
        uniforms.uAmp.value = slot.plate.amp;
        uniforms.uFlutter.value = clamp(Math.abs(st.velYaw) * 0.08, 0, 0.35);

        if (mat.userData.shader) {
          const su = mat.userData.shader.uniforms;
          su.uTime.value = uniforms.uTime.value;
          su.uPhase.value = uniforms.uPhase.value;
          su.uAmp.value = uniforms.uAmp.value;
          su.uFlutter.value = uniforms.uFlutter.value;
        }

        mat.opacity = Math.max(0.04, st.intro);
        haloMat.opacity = st.intro * 0.3;
        mesh.material = mat;

        camera.aspect = boxW / boxH;
        camera.updateProjectionMatrix();

        const visH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        const visW = visH * camera.aspect;
        group.scale.setScalar(Math.min((visH * 0.77) / SHEET_H, (visW * 0.77) / SHEET_W));

        group.rotation.y =
          st.dragYaw + st.mouseX * 0.16 + Math.sin(t * 0.23 + slot.plate.phase) * 0.045 * idle;
        group.rotation.x =
          st.dragPitch -
          st.mouseY * 0.11 +
          Math.sin(t * 0.19 + slot.plate.phase) * 0.026 * idle +
          rise * 0.28;
        group.rotation.z = Math.sin(t * 0.27 + slot.plate.phase) * 0.018 * idle;
        group.position.y = Math.sin(t * 0.36 + slot.plate.phase) * 0.05 * idle - rise * 0.55;
        group.position.x = Math.sin(t * 0.21 + slot.plate.phase) * 0.04 * idle + st.mouseX * 0.08;
        group.updateMatrixWorld();

        touchLight.intensity = st.hover * 2.6 * st.intro;
        if (st.hover > 0.002) {
          lightPos
            .set(st.mouseTX, -st.mouseTY, 0.5)
            .unproject(camera)
            .sub(camera.position)
            .normalize();
          touchLight.position
            .copy(camera.position)
            .addScaledVector(lightPos, (1.75 - camera.position.z) / lightPos.z);
        }

        st.quad = projectSheetQuad(
          group,
          camera,
          boxLeft,
          boxTop,
          boxW,
          boxH,
          uniforms.uTime.value,
          uniforms.uPhase.value,
          uniforms.uAmp.value,
          uniforms.uFreq.value,
          uniforms.uTwist.value,
        );

        const scLeft = Math.max(0, Math.floor(boxLeft));
        const scRight = Math.min(vw, Math.ceil(boxLeft + boxW));
        const scTop = Math.max(0, Math.floor(boxTop));
        const scBottom = Math.min(vh, Math.ceil(boxTop + boxH));
        const scW = scRight - scLeft;
        const scH = scBottom - scTop;
        if (scW <= 0 || scH <= 0) continue;

        renderer.setViewport(boxLeft, vh - (boxTop + boxH), boxW, boxH);
        renderer.setScissor(scLeft, vh - scBottom, scW, scH);
        renderer.render(scene, camera);

        // Confirm real 3D frame draw & valid screen projection quad
        if (!entry.renderedIn3D && st.intro > 0.05 && quadArea(st.quad) > 64) {
          entry.renderedIn3D = true;
          onCard3DRenderedRef.current(id);
        }
      }

      const wantCursor = activeDragId ? 'grabbing' : anyOver ? 'grab' : '';
      if (wantCursor !== cursorNow) {
        cursorNow = wantCursor;
        document.body.style.cursor = wantCursor;
      }
    };

    rafId = requestAnimationFrame(frame);

    const cardEntries = cardEntriesRef.current;
    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(watchdogInterval);
      document.body.style.cursor = '';
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', run3DVerificationWatchdog);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);

      cardEntries.forEach((entry) => entry.mat.dispose());
      cardEntries.clear();

      geo.dispose();
      seedMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      haloTex.dispose();
      placeholderTex.dispose();
      studioEnv.dispose();
      renderer.dispose();
    };
  }, [slotsRef]);

  if (contextLost) {
    return (
      <div className="fixed bottom-4 right-4 z-40 border border-white/15 bg-[#111216] px-4 py-2 text-xs text-white/75">
        WebGL context unavailable — showing flat glass plate previews.
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-10 h-full w-full block"
    />
  );
};
