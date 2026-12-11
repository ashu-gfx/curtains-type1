import * as THREE from 'three';
import { PlateItem } from '../types/gallery';

const BASE_W = 1200;
const BASE_H = 1656;

const rng = (seed: number) => {
  let s = seed | 0;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return (s >>> 8) / 8388608;
  };
};

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxW && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) {
        // Add ellipsis to last kept line
        let last = lines[maxLines - 1];
        while (ctx.measureText(`${last}…`).width > maxW && last.length > 4) {
          last = last.slice(0, -1).trimEnd();
        }
        lines[maxLines - 1] = `${last}…`;
        return lines;
      }
    } else {
      current = next;
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    }
  }
  return lines;
}

function drawSignature(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const rnd = rng(seed * 7919 + 13);
  ctx.beginPath();
  ctx.moveTo(0, 15);
  ctx.bezierCurveTo(-3 + rnd() * 4, -7, 9, -20 - rnd() * 6, 15, -5);
  ctx.bezierCurveTo(18, 7, 7, 15, 9, 4);
  let px = 9;
  let py = 4;
  const n = 4 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const step = 9 + rnd() * 11;
    const nx = px + step;
    const ny = 4 - (i % 2 ? -1 : 1) * (4 + rnd() * 13);
    ctx.bezierCurveTo(
      px + step * 0.35,
      py - 9 - rnd() * 10,
      nx - step * 0.35,
      ny + 7 + rnd() * 8,
      nx,
      ny,
    );
    px = nx;
    py = ny;
  }
  ctx.bezierCurveTo(px + 9, py - 13, px + 21, py + 11, px + 29, py - 3);
  ctx.stroke();

  ctx.beginPath();
  ctx.lineWidth = 1.4;
  ctx.moveTo(-5, 19);
  ctx.quadraticCurveTo(px * 0.55, 24 + rnd() * 5, px + 25, 12 + rnd() * 4);
  ctx.stroke();
  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawFallbackBackdrop(
  ctx: CanvasRenderingContext2D,
  plate: PlateItem,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const { palette, seed } = plate;
  const rnd = rng(seed * 3571 + 17);

  ctx.save();
  roundRectPath(ctx, x, y, w, h, 10);
  ctx.clip();

  const bg = ctx.createLinearGradient(x, y, x + w * 0.2, y + h);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  const glow = ctx.createRadialGradient(
    x + w * (0.3 + rnd() * 0.4),
    y + h * (0.28 + rnd() * 0.3),
    20,
    x + w * 0.5,
    y + h * 0.45,
    w * 0.85,
  );
  glow.addColorStop(0, hexToRgba(palette.accent, 0.34));
  glow.addColorStop(0.55, hexToRgba(palette.keyLight, 0.08));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, h);

  // Subtle architectural framing lines
  ctx.strokeStyle = hexToRgba(palette.keyLight, 0.16);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 42, y + 42, w - 84, h - 84);

  ctx.fillStyle = hexToRgba(palette.keyLight, 0.78);
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  const lines = wrapTextLines(ctx, plate.title, w - 140, 3);
  lines.forEach((line, idx) => {
    ctx.fillText(line, x + 72, y + h * 0.44 + idx * 54);
  });

  ctx.restore();
}

async function loadImageWithCors(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Image load timeout'));
      }
    }, 12000);

    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export async function renderPlateTextureAsync(
  plate: PlateItem,
  options: { highRes?: boolean; signal?: AbortSignal } = {},
): Promise<THREE.CanvasTexture> {
  const TW = options.highRes ? 1400 : 896;
  const TH = options.highRes ? 1932 : 1236;

  await yieldFrame();
  if (options.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  let loadedImg: HTMLImageElement | null = null;
  if (plate.imageUrl) {
    try {
      loadedImg = await loadImageWithCors(plate.imageUrl);
    } catch {
      loadedImg = null;
    }
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = TW;
  canvas.height = TH;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, TW, TH);

  ctx.save();
  roundRectPath(ctx, 0, 0, TW, TH, Math.round((30 * TW) / 1400));
  ctx.clip();

  ctx.scale(TW / BASE_W, TH / BASE_H);

  // Translucent frosted glass sheet base
  ctx.fillStyle = 'rgba(255, 255, 255, 0.036)';
  ctx.fillRect(0, 0, BASE_W, BASE_H);

  // Frosted luminance gradient
  const frost = ctx.createLinearGradient(0, 110, 0, 1260);
  frost.addColorStop(0, 'rgba(255,255,255,0)');
  frost.addColorStop(0.24, 'rgba(255,255,255,0.055)');
  frost.addColorStop(0.76, 'rgba(255,255,255,0.04)');
  frost.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = frost;
  ctx.fillRect(36, 110, 1128, 1150);

  // Double hairline glass rim borders
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 20, 20, 1160, 1616, 14);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  roundRectPath(ctx, 36, 36, 1128, 1584, 10);
  ctx.stroke();

  const M = 70;

  // Top glass header
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 40px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`No. ${plate.plateNumber}`, M, 122);

  ctx.textAlign = 'right';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.56)';
  ctx.fillText(plate.series.toUpperCase(), BASE_W - M, 118);
  ctx.textAlign = 'left';

  // Project visual viewport (1.42:1 balanced landscape frame so portfolio shots preserve key composition)
  const artX = M;
  const artY = 160;
  const artW = BASE_W - M * 2;
  const artH = 746;

  if (loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0) {
    ctx.save();
    roundRectPath(ctx, artX, artY, artW, artH, 10);
    ctx.clip();

    // Dark studio backing inside artwork window
    ctx.fillStyle = '#0c0d11';
    ctx.fillRect(artX, artY, artW, artH);

    const imgRatio = loadedImg.naturalWidth / loadedImg.naturalHeight;
    const boxRatio = artW / artH;

    if (Math.abs(imgRatio - boxRatio) <= 0.55) {
      // Near-matching aspect: crisp cover crop
      let dw = artW;
      let dh = artH;
      let dx = artX;
      let dy = artY;
      if (imgRatio > boxRatio) {
        dw = artH * imgRatio;
        dx = artX - (dw - artW) / 2;
      } else {
        dh = artW / imgRatio;
        dy = artY - (dh - artH) / 2;
      }
      ctx.drawImage(loadedImg, dx, dy, dw, dh);
    } else {
      // Ultra-wide or tall portfolio screens: fast cross-browser ambient bleed via 48x48 downscale
      const tiny = document.createElement('canvas');
      tiny.width = 48;
      tiny.height = 48;
      const tCtx = tiny.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(loadedImg, 0, 0, 48, 48);
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tiny, artX - 24, artY - 24, artW + 48, artH + 48);
        ctx.restore();
      }

      const pad = 18;
      const innerW = artW - pad * 2;
      const innerH = artH - pad * 2;
      const innerRatio = innerW / innerH;
      let dw = innerW;
      let dh = innerH;
      if (imgRatio > innerRatio) {
        dh = innerW / imgRatio;
      } else {
        dw = innerH * imgRatio;
      }
      const dx = artX + (artW - dw) / 2;
      const dy = artY + (artH - dh) / 2;
      ctx.drawImage(loadedImg, dx, dy, dw, dh);
    }

    // Gentle bottom gradient vignette to blend cleanly into glass
    const edgeShade = ctx.createLinearGradient(0, artY + artH - 90, 0, artY + artH);
    edgeShade.addColorStop(0, 'rgba(8,8,10,0)');
    edgeShade.addColorStop(1, 'rgba(8,8,10,0.28)');
    ctx.fillStyle = edgeShade;
    ctx.fillRect(artX, artY + artH - 90, artW, 90);

    ctx.restore();
  } else {
    drawFallbackBackdrop(ctx, plate, artX, artY, artW, artH);
  }

  // Crisp inner frame stroke around project artwork
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, artX, artY, artW, artH, 10);
  ctx.stroke();

  // Company / client eyebrow printed on glass
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.fillText(plate.company.toUpperCase(), M, 974);

  // Project Title (wrapped safely up to 2 lines)
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
  const titleLines = wrapTextLines(ctx, plate.title, BASE_W - M * 2 - 48, 2);
  let cursorY = 1044;
  titleLines.forEach((line) => {
    ctx.fillText(line, M, cursorY);
    cursorY += 62;
  });

  // Short project summary printed on glass
  ctx.font = '400 25px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  const descLines = wrapTextLines(ctx, plate.description, BASE_W - M * 2 - 90, 3);
  cursorY += 16;
  descLines.forEach((line) => {
    ctx.fillText(line, M, cursorY);
    cursorY += 36;
  });

  // Tags strip
  const tagText = plate.tags.slice(0, 3).join('  ·  ');
  ctx.font = '500 19px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  ctx.fillText(tagText, M, 1418);

  // Vertical plate stamp along right margin
  ctx.save();
  ctx.translate(BASE_W - M - 12, 1030);
  ctx.rotate(Math.PI / 2);
  ctx.font = '500 19px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.48)';
  ctx.fillText(`—  PLATE ${plate.plateNumber}`, 0, 0);
  ctx.restore();

  // Calligraphic signature + portfolio colophon
  drawSignature(ctx, BASE_W - M - 235, 1472, 0.88, plate.seed, 'rgba(255,255,255,0.58)');

  ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('ashutosh.', M, 1546);
  const w = ctx.measureText('ashutosh.').width;
  ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.fillText(' portfolio', M + w, 1546);

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = options.highRes ? 8 : 4;
  texture.needsUpdate = true;

  return texture;
}
