import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  createHaloTexture,
  createPaperMaterial,
  createSheetUniforms,
  createStudioEnvironment,
  pointInQuad,
  projectSheetQuad,
  SHEET_H,
  SHEET_W,
} from '../three/paperShader';
import { renderPlateTextureAsync } from '../three/plateRenderer';
import { PlateItem } from '../types/gallery';

interface LightboxModalProps {
  plate: PlateItem;
  currentIndex: number;
  totalLoaded: number;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

type MediaMode = '3d' | 'motion' | 'screen2';

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  plate,
  currentIndex,
  totalLoaded,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [mediaMode, setMediaMode] = useState<MediaMode>('3d');

  // Reset media mode to 3D glass sheet when switching project
  useEffect(() => {
    setMediaMode('3d');
  }, [plate.id]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && canPrev) onPrev();
      else if (e.key === 'ArrowRight' && canNext) onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canPrev, canNext, onPrev, onNext, onClose]);

  useEffect(() => {
    if (mediaMode !== '3d') return;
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
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;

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
    const touchLight = new THREE.PointLight(0xdfe8ff, 0, 7.5, 1.35);
    touchLight.position.set(0, 0, 1.7);
    scene.add(key, fill, rim, new THREE.AmbientLight(0xffffff, 0.16), touchLight);

    const seedData = new Uint8Array([255, 255, 255, 0]);
    const placeholderTex = new THREE.DataTexture(seedData, 1, 1);
    placeholderTex.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(SHEET_W, SHEET_H, 72, 96);
    const uni = createSheetUniforms();
    uni.uPhase.value = plate.phase;
    uni.uAmp.value = plate.amp;

    const mat = createPaperMaterial(placeholderTex, uni);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;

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
    group.add(mesh, halo);
    scene.add(group);

    let vw = 0;
    let vh = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      vw = Math.max(1, rect.width);
      vh = Math.max(1, rect.height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(vw, vh, false);
      camera.aspect = vw / vh;
      camera.updateProjectionMatrix();
      const visH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const visW = visH * camera.aspect;
      const wCap = Math.min(0.88, 0.62 + Math.max(0, 1.45 - camera.aspect) * 0.42);
      group.scale.setScalar(Math.min((visH * 0.78) / SHEET_H, (visW * wCap) / SHEET_W));
    };
    resize();
    window.addEventListener('resize', resize);

    let dragging = false;
    let dragYaw = 0;
    let dragPitch = 0;
    let velYaw = 0;
    let velPitch = 0;
    let prevYaw = 0;
    let prevPitch = 0;
    let release = 0;
    let lastPX = 0;
    let lastPY = 0;
    let moved = 0;
    let overSheet = false;
    let hover = 0;
    let hoverTarget = 0;
    let quad: [number, number][] | null = null;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      mouse.tx = (lx / Math.max(1, vw) - 0.5) * 2;
      mouse.ty = (ly / Math.max(1, vh) - 0.5) * 2;
      if (dragging) {
        const dx = e.clientX - lastPX;
        const dy = e.clientY - lastPY;
        lastPX = e.clientX;
        lastPY = e.clientY;
        moved += Math.abs(dx) + Math.abs(dy);
        dragYaw += dx * 0.006;
        dragPitch = clamp(dragPitch - dy * 0.0045, -0.6, 0.6);
        if (moved > 32) setHintDismissed(true);
        return;
      }
      overSheet = pointInQuad(lx, ly, quad);
      hoverTarget = overSheet ? 1 : 0;
    };

    const onPointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      if (pointInQuad(lx, ly, quad) || !quad) {
        dragging = true;
        moved = 0;
        lastPX = e.clientX;
        lastPY = e.clientY;
        velYaw = velPitch = 0;
        prevYaw = dragYaw;
        prevPitch = dragPitch;
      }
    };

    const onPointerUp = () => {
      if (dragging) {
        dragging = false;
        release = 0.6;
      }
    };

    canvas.addEventListener('pointermove', onPointerMove, { passive: true });
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    let highResTex: THREE.CanvasTexture | null = null;
    const controller = new AbortController();
    setIsReady(false);

    void renderPlateTextureAsync(plate, { highRes: true, signal: controller.signal })
      .then((tex) => {
        if (controller.signal.aborted) {
          tex.dispose();
          return;
        }
        highResTex = tex;
        mat.map = tex;
        mat.needsUpdate = true;
        mesh.visible = true;
        setIsReady(true);
      })
      .catch(() => {});

    const clock = new THREE.Clock();
    const lightPos = new THREE.Vector3();
    let intro = 0;
    let rafId = 0;

    const frame = () => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      uni.uTime.value = reducedMotion ? 2.4 : t;
      if (mat.userData.shader) {
        mat.userData.shader.uniforms.uTime.value = uni.uTime.value;
        mat.userData.shader.uniforms.uFlutter.value = clamp(Math.abs(velYaw) * 0.08, 0, 0.35);
      }

      if (highResTex) {
        intro += (1 - intro) * Math.min(1, dt * 2.2);
      }
      mat.opacity = intro;
      haloMat.opacity = intro * 0.3;

      if (dragging) {
        const k = Math.min(1, dt * 14);
        velYaw += ((dragYaw - prevYaw) / Math.max(dt, 1e-3) - velYaw) * k;
        velPitch += ((dragPitch - prevPitch) / Math.max(dt, 1e-3) - velPitch) * k;
        velYaw = clamp(velYaw, -7, 7);
        velPitch = clamp(velPitch, -4, 4);
      } else {
        dragYaw += velYaw * dt;
        dragPitch = clamp(dragPitch + velPitch * dt, -0.6, 0.6);
        const decay = Math.pow(0.018, dt);
        velYaw *= decay;
        velPitch *= decay;
        release = Math.max(0, release - dt);
        if (release <= 0) {
          const home = Math.round(dragYaw / (Math.PI * 2)) * Math.PI * 2;
          const k = Math.min(1, dt * 0.55);
          dragYaw += (home - dragYaw) * k;
          dragPitch -= dragPitch * k;
        }
      }
      prevYaw = dragYaw;
      prevPitch = dragPitch;

      mouse.x += (mouse.tx - mouse.x) * Math.min(1, dt * 3.0);
      mouse.y += (mouse.ty - mouse.y) * Math.min(1, dt * 3.0);
      const idle = reducedMotion ? 0 : 1;
      const rise = 1 - intro;
      group.rotation.y = dragYaw + mouse.x * 0.16 + Math.sin(t * 0.23) * 0.045 * idle;
      group.rotation.x =
        dragPitch - mouse.y * 0.11 + Math.sin(t * 0.19) * 0.026 * idle + rise * 0.28;
      group.rotation.z = Math.sin(t * 0.27) * 0.018 * idle;
      group.position.y = Math.sin(t * 0.36) * 0.06 * idle - rise * 0.7;
      group.position.x = Math.sin(t * 0.21) * 0.05 * idle + mouse.x * 0.1;
      group.updateMatrixWorld();

      hover += (hoverTarget - hover) * Math.min(1, dt * 4.5);
      touchLight.intensity = hover * 2.6 * intro;
      if (hover > 0.002) {
        lightPos
          .set(mouse.tx, -mouse.ty, 0.5)
          .unproject(camera)
          .sub(camera.position)
          .normalize();
        touchLight.position
          .copy(camera.position)
          .addScaledVector(lightPos, (1.75 - camera.position.z) / lightPos.z);
      }

      quad = projectSheetQuad(
        group,
        camera,
        0,
        0,
        vw,
        vh,
        uni.uTime.value,
        uni.uPhase.value,
        uni.uAmp.value,
        uni.uFreq.value,
        uni.uTwist.value,
      );

      canvas.style.cursor = dragging ? 'grabbing' : overSheet ? 'grab' : 'default';
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      controller.abort();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      highResTex?.dispose();
      placeholderTex.dispose();
      geo.dispose();
      mat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      haloTex.dispose();
      studioEnv.dispose();
      renderer.dispose();
    };
  }, [plate, mediaMode]);

  const hasMotion = Boolean(plate.videoUrl || plate.gifUrl);
  const hasScreen2 = Boolean(plate.imageUrl2);

  const modeTabs = useMemo(() => {
    const items: { id: MediaMode; label: string }[] = [{ id: '3d', label: '3D Glass Plate' }];
    if (hasMotion) items.push({ id: 'motion', label: 'Motion Preview' });
    if (hasScreen2) items.push({ id: 'screen2', label: 'Secondary Screen' });
    return items;
  }, [hasMotion, hasScreen2]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Case study: ${plate.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#08080a] text-[#f2f2f0]"
    >
      {/* Top Bar */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4 md:px-10">
        <div className="flex flex-wrap items-baseline gap-4">
          <span className="font-tabular text-xs uppercase tracking-[0.18em] text-white/45">
            Plate {plate.plateNumber} · {currentIndex + 1} of {totalLoaded}
          </span>
          <h2 className="font-editorial text-2xl font-medium tracking-tight text-white">
            {plate.title}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrev}
            disabled={!canPrev}
            aria-label="Previous project"
            className="border border-white/15 bg-white/[0.03] p-2 text-white/80 transition hover:border-white/35 hover:text-white disabled:pointer-events-none disabled:opacity-25"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!canNext}
            aria-label="Next project"
            className="border border-white/15 bg-white/[0.03] p-2 text-white/80 transition hover:border-white/35 hover:text-white disabled:pointer-events-none disabled:opacity-25"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-2 flex items-center gap-2 border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium uppercase tracking-[0.16em] text-white/85 transition hover:border-white/35 hover:bg-white/10"
          >
            <span>Close</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Split 3D Stage + Case Study Narrative */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* Left: 3D Curved Glass Plate / Motion Preview */}
        <div className="relative flex min-h-[360px] flex-col border-b border-white/10 lg:col-span-7 lg:min-h-0 lg:border-b-0 lg:border-r">
          {modeTabs.length > 1 && (
            <div className="relative z-20 flex items-center gap-5 border-b border-white/10 px-6 py-3">
              {modeTabs.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMediaMode(m.id)}
                  className={`font-tabular text-[11px] uppercase tracking-[0.18em] transition ${
                    mediaMode === m.id
                      ? 'text-white underline underline-offset-4'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          <div className="relative flex-1 overflow-hidden">
            {mediaMode === '3d' && (
              <>
                <canvas ref={canvasRef} className="block h-full w-full touch-none" />
                {!isReady && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <span className="font-tabular text-xs uppercase tracking-[0.22em] text-white/45">
                      Developing high-res glass plate…
                    </span>
                  </div>
                )}
                <div
                  className={`pointer-events-none absolute bottom-4 left-0 right-0 text-center font-tabular text-[11px] uppercase tracking-[0.2em] transition-opacity duration-500 ${
                    hintDismissed ? 'opacity-25' : 'opacity-65'
                  }`}
                >
                  Drag to turn 360° · Hover to light
                </div>
              </>
            )}

            {mediaMode === 'motion' && (
              <div className="flex h-full w-full items-center justify-center bg-[#0b0c10] p-6">
                {plate.videoUrl ? (
                  <video
                    src={plate.videoUrl}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="max-h-full max-w-full border border-white/10"
                  />
                ) : plate.gifUrl ? (
                  <img
                    src={plate.gifUrl}
                    alt={`${plate.title} motion preview`}
                    className="max-h-full max-w-full border border-white/10 object-contain"
                  />
                ) : null}
              </div>
            )}

            {mediaMode === 'screen2' && plate.imageUrl2 && (
              <div className="flex h-full w-full items-center justify-center bg-[#0b0c10] p-6">
                <img
                  src={plate.imageUrl2}
                  alt={`${plate.title} secondary view`}
                  className="max-h-full max-w-full border border-white/10 object-contain"
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: Structured Portfolio Case Study */}
        <aside className="min-h-0 overflow-y-auto px-6 py-7 md:px-9 lg:col-span-5">
          <div className="space-y-7">
            {/* Metadata Header */}
            <div className="border-b border-white/10 pb-6">
              {plate.badgeText && (
                <p className="font-tabular mb-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                  {plate.badgeText}
                </p>
              )}
              <div className="text-sm text-white/85">
                <span className="font-medium text-white">{plate.company}</span>
                <span className="mx-2 text-white/30">·</span>
                <span className="text-white/60">{plate.series}</span>
              </div>
              <p className="mt-1.5 text-xs text-white/55">{plate.role}</p>

              <p className="mt-4 font-tabular text-[11px] uppercase tracking-[0.16em] text-white/45">
                {plate.tags.join('  ·  ')}
              </p>

              {plate.websiteUrl && (
                <a
                  href={plate.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 inline-flex items-center gap-2 border border-white/25 bg-white/[0.06] px-4 py-2 font-tabular text-xs uppercase tracking-[0.16em] text-white transition hover:border-white/50 hover:bg-white/[0.12]"
                >
                  <span>{plate.ctaText || 'Visit Live Website'}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {/* Overview */}
            <div>
              <h3 className="font-tabular mb-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                Overview
              </h3>
              <p className="text-sm leading-relaxed text-white/75">{plate.overview}</p>
            </div>

            {/* Impact Metrics (when present) */}
            {plate.impact && plate.impact.length > 0 && (
              <div className="grid grid-cols-2 gap-4 border-y border-white/10 py-5">
                {plate.impact.map((m) => (
                  <div key={m.label}>
                    <div className="font-editorial text-3xl font-medium text-white">
                      {m.value}
                    </div>
                    <div className="mt-1 text-xs text-white/55">{m.label}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Deliverables */}
            {plate.deliverables.length > 0 && (
              <div>
                <h3 className="font-tabular mb-2.5 text-[11px] uppercase tracking-[0.2em] text-white/45">
                  Deliverables
                </h3>
                <p className="text-xs leading-relaxed text-white/65">
                  {plate.deliverables.join(' · ')}
                </p>
              </div>
            )}

            {/* Case Study Sections */}
            {plate.sections && plate.sections.length > 0 && (
              <div className="space-y-6 border-t border-white/10 pt-6">
                {plate.sections.map((sec) => (
                  <section key={sec.title}>
                    <h4 className="text-sm font-semibold tracking-tight text-white">
                      {sec.title}
                    </h4>
                    <p className="mt-2 text-sm leading-relaxed text-white/65">
                      {sec.content}
                    </p>
                  </section>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
