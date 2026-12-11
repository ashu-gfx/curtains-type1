import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, BookOpen, Maximize2, Plus } from 'lucide-react';
import { CardSlotHandle, GalleryStageCanvas } from './components/GalleryStageCanvas';
import { FilmGrainOverlay } from './components/FilmGrainOverlay';
import { JournalModal } from './components/JournalModal';
import { LightboxModal } from './components/LightboxModal';
import { BATCH_SIZE, BLOG_POSTS, CURATED_PLATES } from './data/catalog';
import { useBatchedGalleryLoader } from './hooks/useBatchedGalleryLoader';
import { PlateItem, PlateSeries } from './types/gallery';

const SERIES_TABS: PlateSeries[] = [
  'All',
  'Product & UI/UX',
  'Side Quests & 3D',
  'Web & Motion',
];

export default function App() {
  const [uploadedPlates, setUploadedPlates] = useState<PlateItem[]>([]);
  const [activeSeries, setActiveSeries] = useState<PlateSeries>('All');
  const [selectedPlateId, setSelectedPlateId] = useState<string | null>(null);
  const [journalOpen, setJournalOpen] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadedUrlsRef = useRef<string[]>([]);
  const slotsRef = useRef<Map<string, CardSlotHandle>>(new Map());

  // Wait briefly for display/sans fonts before baking canvas textures so typography is crisp
  useEffect(() => {
    let active = true;
    const readyPromise =
      document.fonts && document.fonts.ready
        ? Promise.race([
            Promise.all([
              document.fonts.load('600 54px "Cormorant Garamond"'),
              document.fonts.load('600 40px "Plus Jakarta Sans"'),
              document.fonts.load('500 21px "JetBrains Mono"'),
            ]).then(() => document.fonts.ready),
            new Promise((r) => setTimeout(r, 1500)),
          ])
        : Promise.resolve();

    void readyPromise.then(() => {
      if (active) setFontsReady(true);
    });

    return () => {
      active = false;
    };
  }, []);

  // Revoke object URLs on unmount
  useEffect(() => {
    const urls = uploadedUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const allPlates = useMemo(
    () => [...uploadedPlates, ...CURATED_PLATES],
    [uploadedPlates],
  );

  const filteredPlates = useMemo(() => {
    if (activeSeries === 'All') return allPlates;
    return allPlates.filter((p) => p.series === activeSeries);
  }, [allPlates, activeSeries]);

  const activeFilterPlates = useMemo(
    () => (fontsReady ? filteredPlates : []),
    [fontsReady, filteredPlates],
  );

  const {
    visiblePlates,
    statuses,
    verified3DIds,
    metrics,
    isCurrentBatch3DReady,
    getTexture,
    report3DVerified,
    report3DRendered,
    report3DFailed,
    requestNextBatch,
    preloadTriggerRef,
    revealTriggerRef,
  } = useBatchedGalleryLoader(activeFilterPlates, activeSeries);

  const registerSlot = useCallback(
    (plate: PlateItem) => (node: HTMLDivElement | null) => {
      if (node) {
        slotsRef.current.set(plate.id, { element: node, plate });
      } else {
        slotsRef.current.delete(plate.id);
      }
    },
    [],
  );

  const handleUploadFiles = useCallback((files: FileList | null) => {
    if (!files || files.length === 0) return;

    const additions: PlateItem[] = [];

    Array.from(files).forEach((file, idx) => {
      if (!file.type.startsWith('image/')) return;
      const objectUrl = URL.createObjectURL(file);
      uploadedUrlsRef.current.push(objectUrl);

      const cleanTitle = file.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();

      additions.push({
        id: `upload-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        slug: `upload-${Date.now()}-${idx}`,
        plateNumber: `U${String(idx + 1).padStart(2, '0')}`,
        title: cleanTitle || `Studio Plate ${idx + 1}`,
        company: 'Local Import',
        role: 'Custom Visual Asset',
        series: 'Uploaded',
        tags: ['CUSTOM', 'LOCAL UPLOAD'],
        description:
          'Locally imported visual asset mounted onto a suspended 3D glass sheet.',
        overview:
          'Custom local project image mounted directly inside the 3D glass-paper archive renderer.',
        deliverables: ['Custom Image Mount'],
        seed: 3000 + idx * 97,
        phase: (idx * 0.83) % (Math.PI * 2),
        amp: 1.15,
        palette: {
          bgTop: '#161b24',
          bgBottom: '#08090c',
          keyLight: '#f2f2f0',
          accent: '#9db4db',
          shadow: '#040406',
        },
        imageUrl: objectUrl,
      });
    });

    if (additions.length > 0) {
      setUploadedPlates((prev) => [...additions, ...prev]);
      setActiveSeries('All');
    }
  }, []);

  const availableTabs: PlateSeries[] = useMemo(
    () => (uploadedPlates.length > 0 ? [...SERIES_TABS, 'Uploaded'] : SERIES_TABS),
    [uploadedPlates.length],
  );

  const selectedIndex = useMemo(
    () => (selectedPlateId ? visiblePlates.findIndex((p) => p.id === selectedPlateId) : -1),
    [selectedPlateId, visiblePlates],
  );
  const selectedPlate = selectedIndex >= 0 ? visiblePlates[selectedIndex] : null;

  const nextBatchStart = metrics.visibleCount + 1;
  const nextBatchEnd = Math.min(metrics.totalCount, metrics.visibleCount + BATCH_SIZE);

  return (
    <div className="relative min-h-screen bg-[#08080a] text-[#f2f2f0]">
      {/* Shared single-context 3D Glass Paper WebGL Stage */}
      <GalleryStageCanvas
        slotsRef={slotsRef}
        getTexture={getTexture}
        statuses={statuses}
        onCard3DVerified={report3DVerified}
        onCard3DRendered={report3DRendered}
        onCard3DFailed={report3DFailed}
        onCardClick={(plate) => setSelectedPlateId(plate.id)}
        paused={Boolean(selectedPlate) || journalOpen}
      />

      {/* Film grain + studio radial vignette */}
      <FilmGrainOverlay />

      {/* Top Bar — 3-Zone Editorial Header */}
      <header className="relative z-30 border-b border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 md:px-10">
          <a
            href="#top"
            className="flex items-baseline gap-1.5 text-lg tracking-tight text-white"
          >
            <span className="font-semibold">ashutosh.</span>
            <span className="font-normal text-white/45">portfolio</span>
          </a>

          <nav aria-label="Portfolio categories" className="flex flex-wrap items-center gap-6">
            {availableTabs.map((tab) => {
              const isActive = activeSeries === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveSeries(tab)}
                  className={`relative pb-1 text-xs uppercase tracking-[0.18em] transition-colors ${
                    isActive
                      ? 'text-white'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  {tab}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-px bg-white/80" />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setJournalOpen(true)}
              className="inline-flex items-center gap-1.5 pb-1 text-xs uppercase tracking-[0.18em] text-white/45 transition-colors hover:text-white/85"
            >
              <BookOpen className="h-3 w-3" />
              <span>Essays ({BLOG_POSTS.length})</span>
            </button>
          </nav>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleUploadFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 border border-white/20 bg-white/[0.04] px-4 py-2 text-xs font-medium uppercase tracking-[0.16em] text-white/90 transition hover:border-white/45 hover:bg-white/[0.08]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Plates</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="relative z-30 mx-auto max-w-6xl px-6 pb-28 pt-12 md:px-10 md:pt-16">
        {/* Compact Exhibition Header */}
        <section className="mb-14 flex flex-col justify-between gap-6 border-b border-white/10 pb-10 md:flex-row md:items-end">
          <div className="max-w-xl">
            <p className="font-tabular mb-3 text-[11px] uppercase tracking-[0.22em] text-white/45">
              Ashutosh Gupta · Product Design, 3D & Interactive Web
            </p>
            <h1 className="font-editorial text-4xl font-medium tracking-tight text-white sm:text-5xl">
              Selected Works Archive
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-white/60">
              Drag any suspended glass plate to rotate it, hover to sweep studio light across
              the surface, click to read the full case study, or scroll to preload the next four projects.
            </p>
          </div>

          <div className="flex flex-col items-start gap-1.5 text-left md:items-end md:text-right">
            <div className="font-tabular text-xs uppercase tracking-[0.18em] text-white/85">
              {String(metrics.loadedCount).padStart(2, '0')} /{' '}
              {String(metrics.totalCount).padStart(2, '0')} Projects Ready
            </div>
            <div className="font-tabular text-[11px] uppercase tracking-[0.16em] text-white/45">
              Batch {Math.max(1, metrics.currentBatch)} of {Math.max(1, metrics.totalBatches)}
              <span className="mx-2 text-white/25">·</span>
              {metrics.isPreloadingNext
                ? `Preloading ${nextBatchStart}–${nextBatchEnd}`
                : metrics.hasMore
                  ? `Next 4 queued on scroll`
                  : `Archive complete`}
            </div>
          </div>
        </section>

        {/* 2-Column Gallery Grid — Loads 4 projects per batch */}
        <section
          aria-label="Portfolio project plates"
          className="grid grid-cols-1 gap-x-10 gap-y-16 md:grid-cols-2 lg:gap-x-14 lg:gap-y-20"
        >
          {visiblePlates.map((plate, index) => {
            const status = statuses[plate.id] ?? 'queued';
            const isVerified3D = verified3DIds.has(plate.id);
            const isReady = status === 'ready' && isVerified3D;
            const batchNumber = Math.floor(index / BATCH_SIZE) + 1;

            return (
              <article key={plate.id} className="group flex flex-col">
                {/* 3D WebGL Viewport Slot */}
                <div
                  ref={registerSlot(plate)}
                  className="relative aspect-[1400/1932] w-full touch-pan-y select-none"
                >
                  {/* Resting glass-frame placeholder shown only until 3D sheet texture uploads and verifies in WebGL */}
                  <div
                    className={`pointer-events-none absolute inset-[6%] flex flex-col justify-between border border-white/10 bg-[#0d0e12]/70 p-6 transition-opacity duration-500 ${
                      isReady ? 'opacity-0' : 'opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between font-tabular text-[11px] uppercase tracking-[0.2em] text-white/40">
                      <span>No. {plate.plateNumber}</span>
                      <span>Batch {batchNumber}</span>
                    </div>
                    <div className="space-y-2">
                      <p className="font-editorial text-2xl text-white/65">{plate.title}</p>
                      <p className="font-tabular text-[11px] uppercase tracking-[0.18em] text-white/35">
                        {status === 'error'
                          ? 'Unavailable'
                          : status === 'ready'
                            ? 'Verifying 3D glass plate…'
                            : 'Rendering project plate…'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Unboxed Project Caption & Direct Case Study Trigger */}
                <div className="mt-3 flex items-start justify-between gap-4 border-t border-white/10 pt-3.5">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-tabular shrink-0 text-[11px] uppercase tracking-[0.18em] text-white/40">
                        No. {plate.plateNumber}
                      </span>
                      <h2 className="font-editorial truncate text-2xl font-medium tracking-tight text-white">
                        {plate.title}
                      </h2>
                    </div>
                    <p className="mt-1 truncate text-xs text-white/50">
                      <span>{plate.company}</span>
                      <span className="mx-2 text-white/25">·</span>
                      <span>{plate.series}</span>
                      {plate.tags.length > 0 && (
                        <>
                          <span className="mx-2 text-white/25">·</span>
                          <span className="font-tabular">{plate.tags.slice(0, 2).join(' · ')}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={() => setSelectedPlateId(plate.id)}
                    aria-label={`Inspect ${plate.title}`}
                    className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 border border-white/15 bg-transparent px-2.5 py-1.5 font-tabular text-[10px] uppercase tracking-[0.16em] text-white/60 transition hover:border-white/40 hover:text-white"
                  >
                    <Maximize2 className="h-3 w-3" />
                    <span>Case Study</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>

        {/* Scroll Preload & Batch Continuation Sentinel */}
        <div className="relative mt-20">
          {/* Early preload observer trigger */}
          <div
            ref={preloadTriggerRef}
            aria-hidden="true"
            className="pointer-events-none absolute -top-64 h-4 w-full"
          />

          <div
            ref={revealTriggerRef}
            className="flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-10 text-center sm:flex-row sm:text-left"
          >
            <div>
              <p className="font-tabular text-xs uppercase tracking-[0.18em] text-white/80">
                {metrics.hasMore
                  ? metrics.isPreloadingNext
                    ? `Preloading projects ${String(nextBatchStart).padStart(2, '0')}–${String(nextBatchEnd).padStart(2, '0')}…`
                    : `Showing ${metrics.visibleCount} of ${metrics.totalCount} projects`
                  : `All ${metrics.totalCount} projects loaded`}
              </p>
              <p className="mt-1 text-xs text-white/45">
                {metrics.hasMore
                  ? 'Only 4 glass textures are loaded per scroll step to keep frame times steady.'
                  : 'Drag any glass sheet to inspect reflections or open any project for the full case study.'}
              </p>
            </div>

            {metrics.hasMore && (
              <button
                type="button"
                onClick={() => requestNextBatch('manual')}
                disabled={metrics.isPreloadingNext || !isCurrentBatch3DReady}
                className="inline-flex items-center gap-2 border border-white/20 bg-white/[0.04] px-5 py-2.5 font-tabular text-xs uppercase tracking-[0.16em] text-white/90 transition hover:border-white/45 hover:bg-white/[0.08] disabled:opacity-50"
              >
                <ArrowDown className="h-3.5 w-3.5" />
                <span>
                  {metrics.isPreloadingNext
                    ? 'Preloading 4 Projects…'
                    : !isCurrentBatch3DReady
                      ? 'Waiting for 4 3D plates…'
                      : `Load Next ${nextBatchEnd - metrics.visibleCount} Projects`}
                </span>
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Focused 360° Plate & Case Study Modal */}
      {selectedPlate && (
        <LightboxModal
          plate={selectedPlate}
          currentIndex={selectedIndex}
          totalLoaded={visiblePlates.length}
          canPrev={selectedIndex > 0}
          canNext={selectedIndex < visiblePlates.length - 1}
          onPrev={() => {
            if (selectedIndex > 0) setSelectedPlateId(visiblePlates[selectedIndex - 1].id);
          }}
          onNext={() => {
            if (selectedIndex < visiblePlates.length - 1) {
              setSelectedPlateId(visiblePlates[selectedIndex + 1].id);
            }
          }}
          onClose={() => setSelectedPlateId(null)}
        />
      )}

      {/* Journal / Essays Modal */}
      {journalOpen && (
        <JournalModal posts={BLOG_POSTS} onClose={() => setJournalOpen(false)} />
      )}
    </div>
  );
}
