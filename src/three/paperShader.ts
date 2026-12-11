import * as THREE from 'three';

export const SHEET_W = 2.3;
export const SHEET_H = 2.72;

export interface SheetUniformSet {
  uTime: { value: number };
  uAmp: { value: number };
  uFreq: { value: number };
  uTwist: { value: number };
  uSize: { value: THREE.Vector2 };
  uFlutter: { value: number };
  uPhase: { value: number };
  uRim: { value: number };
  uRimA: { value: number };
  uSpecA: { value: number };
  uRimCol: { value: THREE.Color };
}

export function createSheetUniforms(): SheetUniformSet {
  return {
    uTime: { value: 0 },
    uAmp: { value: 1.18 },
    uFreq: { value: 4.7 },
    uTwist: { value: 1.3 },
    uSize: { value: new THREE.Vector2(SHEET_W, SHEET_H) },
    uFlutter: { value: 0 },
    uPhase: { value: 0 },
    uRim: { value: 0.62 },
    uRimA: { value: 0.88 },
    uSpecA: { value: 0.14 },
    uRimCol: { value: new THREE.Color(0xeaf2ff) },
  };
}

const WAVE_GLSL = /* glsl */ `
uniform float uTime, uAmp, uFlutter, uPhase, uFreq, uTwist;
uniform vec2 uSize;

// the sheet hangs: it curls harder at the top than along the bottom edge
float sAmp(float u, float v){ return uAmp * (0.10 + pow(u, 1.35)) * (0.50 + 0.64 * v); }
float sAmpV(float u){ return uAmp * (0.10 + pow(u, 1.35)) * 0.64; }

float sTheta(float u, float v){
  float a = sAmp(u, v);
  float ph = uFreq * u + uTwist * v + uTime * 0.40 + uPhase;
  return a * sin(ph) + uFlutter * a * 0.60 * sin(ph * 2.35 + uTime * 2.0);
}
float sThetaV(float u, float v){
  float a = sAmp(u, v), da = sAmpV(u);
  float ph = uFreq * u + uTwist * v + uTime * 0.40 + uPhase;
  float f = ph * 2.35 + uTime * 2.0;
  return da * sin(ph) + a * cos(ph) * uTwist
       + uFlutter * 0.60 * (da * sin(f) + a * cos(f) * uTwist * 2.35);
}
float sYoff(float u, float v){
  float w = 1.0 - 0.55 * v;
  return 0.021 * uSize.y * sin(2.05 * u + uTime * 0.47 + uPhase)
       + 0.013 * uSize.y * sin(3.35 * u - 1.55 * v + uTime * 0.63 + uPhase) * w;
}
float sYdU(float u, float v){
  float w = 1.0 - 0.55 * v;
  return 0.0431 * uSize.y * cos(2.05 * u + uTime * 0.47 + uPhase)
       + 0.0436 * uSize.y * cos(3.35 * u - 1.55 * v + uTime * 0.63 + uPhase) * w;
}
float sYdV(float u, float v){
  float ph = 3.35 * u - 1.55 * v + uTime * 0.63 + uPhase;
  return 0.013 * uSize.y * (-1.55 * cos(ph) * (1.0 - 0.55 * v) - 0.55 * sin(ph));
}

// paper conserves arc length: integrate the bend instead of pushing Z,
// so the silhouette really pulls in where the sheet turns away
void sheetPoint(vec2 q, out vec3 P, out vec3 NN){
  float u = q.x, v = q.y;
  float x = 0.0, z = 0.0, xe = 0.0, ze = 0.0, dxv = 0.0, dzv = 0.0, dxe = 0.0, dze = 0.0;
  const int NS = 20;
  float h = 1.0 / float(NS);
  for(int i = 0; i < NS; i++){
    float uu = (float(i) + 0.5) * h;
    float w = clamp((u - (uu - 0.5 * h)) / h, 0.0, 1.0);
    float th = sTheta(uu, v);
    float dt = sThetaV(uu, v);
    float c = cos(th), sn = sin(th);
    xe += c * h; ze += sn * h;
    dxe += -sn * dt * h; dze += c * dt * h;
    x += c * h * w; z += sn * h * w;
    dxv += -sn * dt * h * w; dzv += c * dt * h * w;
  }
  float W = uSize.x, H = uSize.y;
  float th0 = sTheta(u, v);
  P = vec3((x - xe * 0.5) * W, (v - 0.5) * H + sYoff(u, v), (z - ze * 0.5) * W);
  vec3 Tu = vec3(W * cos(th0), sYdU(u, v), W * sin(th0));
  vec3 Tv = vec3((dxv - dxe * 0.5) * W, H + sYdV(u, v), (dzv - dze * 0.5) * W);
  NN = normalize(cross(Tu, Tv));
}
`;

export function createPaperMaterial(
  initialMap: THREE.Texture,
  uniforms: SheetUniformSet,
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    map: initialMap,
    color: new THREE.Color(0xc4d2e8),
    side: THREE.DoubleSide,
    metalness: 0.0,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    iridescence: 0.1,
    iridescenceIOR: 1.35,
    iridescenceThicknessRange: [120, 420],
    envMapIntensity: 1.15,
    specularIntensity: 1.0,
    ior: 1.5,
    transparent: true,
    alphaTest: 0.012,
    opacity: 1,
  });

  mat.customProgramCacheKey = () => 'nocturne-glass-paper-v1';

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    mat.userData.shader = shader;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WAVE_GLSL}`)
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 sheetP;
        vec3 objectNormal;
        sheetPoint(uv, sheetP, objectNormal);
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif
        `,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = sheetP;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uRim, uRimA, uSpecA;\nuniform vec3 uRimCol;`,
      )
      .replace(
        '#include <alphatest_fragment>',
        'if ( diffuseColor.a / max(opacity, 1e-4) < alphaTest ) discard;',
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        float fres = pow(1.0 - clamp(abs(dot(geometryNormal, geometryViewDir)), 0.0, 1.0), 3.2);
        outgoingLight += fres * uRim * uRimCol;
        float baseA = diffuseColor.a / max(opacity, 1e-4);
        float outA = clamp(baseA + fres * uRimA + uSpecA * dot(outgoingLight, vec3(0.3333)), 0.0, 1.0) * opacity;
        gl_FragColor = vec4( outgoingLight, outA );
        `,
      );
  };

  return mat;
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): {
  envMap: THREE.Texture;
  dispose: () => void;
} {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#3a3d47');
  grad.addColorStop(0.46, '#171820');
  grad.addColorStop(1, '#08080a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const blob = (cx: number, cy: number, rx: number, ry: number, col: string, alpha: string) => {
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    rg.addColorStop(0, col.replace('A', alpha));
    rg.addColorStop(1, col.replace('A', '0'));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(cx, cy, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  blob(w * 0.3, h * 0.24, 330, 240, 'rgba(255,252,246,A)', '1');
  blob(w * 0.74, h * 0.34, 240, 200, 'rgba(150,175,235,A)', '0.42');
  blob(w * 0.52, h * 0.86, 420, 190, 'rgba(255,170,120,A)', '0.10');

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const renderTarget = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();

  return {
    envMap: renderTarget.texture,
    dispose: () => renderTarget.dispose(),
  };
}

export function createHaloTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _cornerVec = new THREE.Vector3();

function clamp(v: number, a: number, b: number) {
  return v < a ? a : v > b ? b : v;
}

export function projectSheetQuad(
  group: THREE.Group,
  camera: THREE.PerspectiveCamera,
  boxLeft: number,
  boxTop: number,
  boxW: number,
  boxH: number,
  uTime: number,
  uPhase: number,
  uAmp: number,
  uFreq: number,
  uTwist: number,
): [number, number][] {
  const pts: [number, number][] = [];
  const corners: [number, number][] = [
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
  ];

  for (const [u, v] of corners) {
    const theta = (uu: number) =>
      uAmp * (0.1 + Math.pow(uu, 1.35)) * (0.5 + 0.64 * v) * Math.sin(uFreq * uu + uTwist * v + uTime * 0.4 + uPhase);

    let x = 0;
    let z = 0;
    let xe = 0;
    let ze = 0;
    const N = 20;
    const h = 1 / N;
    for (let i = 0; i < N; i++) {
      const uu = (i + 0.5) * h;
      const w = clamp((u - (uu - 0.5 * h)) / h, 0, 1);
      const th = theta(uu);
      const c = Math.cos(th);
      const s = Math.sin(th);
      xe += c * h;
      ze += s * h;
      x += c * h * w;
      z += s * h * w;
    }

    const yo =
      0.021 * SHEET_H * Math.sin(2.05 * u + uTime * 0.47 + uPhase) +
      0.013 * SHEET_H * Math.sin(3.35 * u - 1.55 * v + uTime * 0.63 + uPhase) * (1 - 0.55 * v);

    _cornerVec.set((x - xe * 0.5) * SHEET_W, (v - 0.5) * SHEET_H + yo, (z - ze * 0.5) * SHEET_W);
    _cornerVec.applyMatrix4(group.matrixWorld).project(camera);

    pts.push([boxLeft + (_cornerVec.x * 0.5 + 0.5) * boxW, boxTop + (-_cornerVec.y * 0.5 + 0.5) * boxH]);
  }

  const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
  const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
  return pts.map(([x, y]) => [cx + (x - cx) * 1.07, cy + (y - cy) * 1.07]);
}

export function pointInQuad(px: number, py: number, quad: [number, number][] | null): boolean {
  if (!quad) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = quad[i];
    const [bx, by] = quad[(i + 1) % 4];
    const c = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}
