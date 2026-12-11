import React, { useMemo } from 'react';

export const FilmGrainOverlay: React.FC = () => {
  const grainUrl = useMemo(() => {
    if (typeof document === 'undefined') return '';
    const n = 160;
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const imgData = ctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = 128 + (Math.random() - 0.5) * 168;
      imgData.data[i * 4] = v;
      imgData.data[i * 4 + 1] = v;
      imgData.data[i * 4 + 2] = v;
      imgData.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return `url(${c.toDataURL()})`;
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        className="film-grain-overlay pointer-events-none fixed inset-0 z-20 opacity-[0.05] mix-blend-overlay"
        style={{ backgroundImage: grainUrl }}
      />
      <div
        aria-hidden="true"
        className="film-grain-overlay pointer-events-none fixed inset-0 z-20 opacity-[0.02]"
        style={{ backgroundImage: grainUrl }}
      />
      <div
        aria-hidden="true"
        className="studio-vignette pointer-events-none fixed inset-0 z-20"
      />
    </>
  );
};
