import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { BATCH_SIZE } from '../data/catalog';
import { renderPlateTextureAsync } from '../three/plateRenderer';
import { BatchMetrics, PlateItem, PlateLoadStatus } from '../types/gallery';

interface UseBatchedGalleryLoaderResult {
  visiblePlates: PlateItem[];
  statuses: Record<string, PlateLoadStatus>;
  verified3DIds: Set<string>;
  rendered3DIds: Set<string>;
  metrics: BatchMetrics;
  isCurrentBatch3DReady: boolean;
  getTexture: (plateId: string) => THREE.CanvasTexture | undefined;
  report3DVerified: (plateId: string) => void;
  report3DRendered: (plateId: string) => void;
  report3DFailed: (plateId: string) => void;
  requestNextBatch: (reason: 'scroll' | 'manual') => void;
  preloadTriggerRef: (node: HTMLDivElement | null) => void;
  revealTriggerRef: (node: HTMLDivElement | null) => void;
}

export function useBatchedGalleryLoader(
  plates: PlateItem[],
  filterKey: string,
): UseBatchedGalleryLoaderResult {
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    Math.min(BATCH_SIZE, plates.length),
  );
  const [statuses, setStatuses] = useState<Record<string, PlateLoadStatus>>({});
  const [verified3DIds, setVerified3DIds] = useState<Set<string>>(() => new Set());
  const [rendered3DIds, setRendered3DIds] = useState<Set<string>>(() => new Set());
  const [isPreloadingNext, setIsPreloadingNext] = useState(false);
  const [scrollTick, setScrollTick] = useState(0);

  const textureMapRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const retryCountRef = useRef<Map<string, number>>(new Map());
  const filterGenerationRef = useRef<number>(0);
  const workerPromiseRef = useRef<Promise<void> | null>(null);
  const preloadingRef = useRef<boolean>(false);
  const targetLoadCountRef = useRef<number>(Math.min(BATCH_SIZE, plates.length));
  const hasScrolledRef = useRef<boolean>(false);

  const preloadSentinelElRef = useRef<HTMLDivElement | null>(null);
  const revealSentinelElRef = useRef<HTMLDivElement | null>(null);

  const platesRef = useRef(plates);
  platesRef.current = plates;

  const visibleCountRef = useRef(visibleCount);
  visibleCountRef.current = visibleCount;

  const verified3DRef = useRef(verified3DIds);
  verified3DRef.current = verified3DIds;

  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  // Reset pagination strictly to first 4 when filter or catalog root changes
  useEffect(() => {
    filterGenerationRef.current += 1;
    workerPromiseRef.current = null;
    preloadingRef.current = false;
    hasScrolledRef.current = typeof window !== 'undefined' && window.scrollY > 40;
    const initialCount = Math.min(BATCH_SIZE, plates.length);
    targetLoadCountRef.current = initialCount;
    setVisibleCount(initialCount);
    setIsPreloadingNext(false);
  }, [filterKey, plates.length]);

  // Track user scroll & resize so the batch-progression useEffect re-evaluates smoothly
  useEffect(() => {
    let raf = 0;
    const scheduleTick = () => {
      if (window.scrollY > 24) {
        hasScrolledRef.current = true;
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setScrollTick((t) => (t + 1) % 1000000);
      });
    };

    window.addEventListener('scroll', scheduleTick, { passive: true });
    window.addEventListener('resize', scheduleTick, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', scheduleTick);
      window.removeEventListener('resize', scheduleTick);
    };
  }, []);

  // Dispose all GPU textures on unmount
  useEffect(() => {
    const cache = textureMapRef.current;
    return () => {
      filterGenerationRef.current += 1;
      cache.forEach((tex) => tex.dispose());
      cache.clear();
    };
  }, []);

  // Non-aborting monotonic queue worker: loads plates up to targetLoadCountRef sequentially 4-at-a-time
  const pumpLoadQueue = useCallback((): Promise<void> => {
    if (workerPromiseRef.current) {
      return workerPromiseRef.current;
    }

    const generation = filterGenerationRef.current;

    const execute = async () => {
      try {
        while (generation === filterGenerationRef.current) {
          const list = platesRef.current;
          const limit = Math.min(targetLoadCountRef.current, list.length);

          let nextPlate: PlateItem | undefined;
          for (let i = 0; i < limit; i++) {
            const candidate = list[i];
            const st = statusesRef.current[candidate.id];
            if (!textureMapRef.current.has(candidate.id) && st !== 'error') {
              nextPlate = candidate;
              break;
            }
            if (textureMapRef.current.has(candidate.id) && st !== 'ready') {
              setStatuses((prev) => ({ ...prev, [candidate.id]: 'ready' }));
            }
          }

          if (!nextPlate) break;

          setStatuses((prev) => ({ ...prev, [nextPlate!.id]: 'loading' }));

          try {
            const tex = await renderPlateTextureAsync(nextPlate, { highRes: false });
            if (generation !== filterGenerationRef.current) {
              tex.dispose();
              break;
            }
            textureMapRef.current.set(nextPlate.id, tex);
            setStatuses((prev) => ({ ...prev, [nextPlate!.id]: 'ready' }));
          } catch {
            if (generation !== filterGenerationRef.current) break;
            const tries = (retryCountRef.current.get(nextPlate.id) ?? 0) + 1;
            retryCountRef.current.set(nextPlate.id, tries);
            if (tries <= 2) {
              setStatuses((prev) => ({ ...prev, [nextPlate!.id]: 'queued' }));
            } else {
              setStatuses((prev) => ({ ...prev, [nextPlate!.id]: 'error' }));
            }
          }
        }
      } finally {
        if (workerPromiseRef.current === run) {
          workerPromiseRef.current = null;
        }
        if (generation === filterGenerationRef.current) {
          const list = platesRef.current;
          const limit = Math.min(targetLoadCountRef.current, list.length);
          const hasPending = list
            .slice(0, limit)
            .some((p) => !textureMapRef.current.has(p.id) && statusesRef.current[p.id] !== 'error');
          if (hasPending) {
            void pumpLoadQueue();
          }
        }
      }
    };

    const run = execute();
    workerPromiseRef.current = run;
    return run;
  }, []);

  // Kick queue whenever target visibleCount or filter changes
  useEffect(() => {
    targetLoadCountRef.current = Math.max(targetLoadCountRef.current, visibleCount);
    void pumpLoadQueue();
  }, [plates, visibleCount, pumpLoadQueue]);

  // Confirmations reported from the WebGL 3D renderer
  const report3DVerified = useCallback((plateId: string) => {
    setVerified3DIds((prev) => {
      if (prev.has(plateId)) return prev;
      const next = new Set(prev);
      next.add(plateId);
      return next;
    });
  }, []);

  const report3DRendered = useCallback((plateId: string) => {
    setVerified3DIds((prev) => {
      if (prev.has(plateId)) return prev;
      const next = new Set(prev);
      next.add(plateId);
      return next;
    });
    setRendered3DIds((prev) => {
      if (prev.has(plateId)) return prev;
      const next = new Set(prev);
      next.add(plateId);
      return next;
    });
  }, []);

  // Recovery handler: if a card failed 3D verification after UI loaded, rebuild & re-upload its 3D plate
  const report3DFailed = useCallback(
    (plateId: string) => {
      const tries = (retryCountRef.current.get(plateId) ?? 0) + 1;
      if (tries > 3) return;
      retryCountRef.current.set(plateId, tries);

      const oldTex = textureMapRef.current.get(plateId);
      if (oldTex) {
        oldTex.dispose();
        textureMapRef.current.delete(plateId);
      }

      setVerified3DIds((prev) => {
        if (!prev.has(plateId)) return prev;
        const next = new Set(prev);
        next.delete(plateId);
        return next;
      });
      setRendered3DIds((prev) => {
        if (!prev.has(plateId)) return prev;
        const next = new Set(prev);
        next.delete(plateId);
        return next;
      });
      setStatuses((prev) => ({ ...prev, [plateId]: 'queued' }));
      void pumpLoadQueue();
    },
    [pumpLoadQueue],
  );

  // Strict check: ALL currently displayed cards (all 4 of the active batch) must be verified in 3D before advancing
  const isCurrentBatch3DReady = useMemo(() => {
    const activeSlice = plates.slice(0, visibleCount);
    if (activeSlice.length === 0) return false;
    return activeSlice.every(
      (p) =>
        (statuses[p.id] === 'ready' && verified3DIds.has(p.id)) ||
        statuses[p.id] === 'error',
    );
  }, [plates, visibleCount, statuses, verified3DIds]);

  const isCurrentBatch3DReadyRef = useRef(isCurrentBatch3DReady);
  isCurrentBatch3DReadyRef.current = isCurrentBatch3DReady;

  // Post-UI watchdog: double-checks visible cards and recovers any that failed to upload/render in 3D
  useEffect(() => {
    if (plates.length === 0) return;
    const interval = window.setInterval(() => {
      const slice = platesRef.current.slice(0, visibleCountRef.current);
      for (const p of slice) {
        const hasTex = textureMapRef.current.has(p.id);
        const st = statusesRef.current[p.id];
        if (!hasTex && st !== 'loading' && st !== 'error') {
          void pumpLoadQueue();
          break;
        }
        if (hasTex && st !== 'ready') {
          setStatuses((prev) => ({ ...prev, [p.id]: 'ready' }));
        }
      }
    }, 900);

    return () => window.clearInterval(interval);
  }, [plates.length, pumpLoadQueue]);

  // Strict Batch-of-4 Advance: NEVER starts next 4 until current 4 are verified in 3D
  const triggerNextBatch = useCallback(
    async (reason: 'scroll' | 'manual') => {
      const curVisible = visibleCountRef.current;
      if (curVisible >= platesRef.current.length) return;
      if (!isCurrentBatch3DReadyRef.current) return;
      if (preloadingRef.current) return;

      if (reason === 'manual') {
        hasScrolledRef.current = true;
      }

      const nextEnd = Math.min(platesRef.current.length, curVisible + BATCH_SIZE);
      if (nextEnd <= curVisible) return;

      preloadingRef.current = true;
      setIsPreloadingNext(true);
      targetLoadCountRef.current = nextEnd;
      const genAtStart = filterGenerationRef.current;

      try {
        await pumpLoadQueue();
        if (genAtStart === filterGenerationRef.current) {
          setVisibleCount((prev) => Math.max(prev, nextEnd));
        }
      } finally {
        if (genAtStart === filterGenerationRef.current) {
          preloadingRef.current = false;
          setIsPreloadingNext(false);
        }
      }
    },
    [pumpLoadQueue],
  );

  // Continuous useEffect check: runs on every batch/3D-status/scroll update to confirm
  // current batch is loaded & verified in 3D and automatically start loading the next 4.
  useEffect(() => {
    if (plates.length === 0) return;

    // 1. Reconcile any active-batch plate whose texture exists or stalled
    const currentSlice = plates.slice(0, visibleCount);
    for (const plate of currentSlice) {
      const hasTex = textureMapRef.current.has(plate.id);
      const st = statuses[plate.id];
      if (hasTex && st !== 'ready') {
        setStatuses((prev) => ({ ...prev, [plate.id]: 'ready' }));
      } else if (!hasTex && st !== 'loading' && st !== 'error') {
        void pumpLoadQueue();
      }
    }

    // 2. Do not start next 4 until all current cards are verified in 3D
    if (!isCurrentBatch3DReady) return;
    if (visibleCount >= plates.length) return;
    if (isPreloadingNext || preloadingRef.current) return;

    // 3. Check sentinel / scroll proximity directly (never drops transitions like IntersectionObserver)
    const el = preloadSentinelElRef.current ?? revealSentinelElRef.current;
    const rectTop = el ? el.getBoundingClientRect().top : Infinity;
    const nearSentinel = rectTop <= window.innerHeight + 700;
    const nearPageBottom =
      document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) <= 850;
    const userHasEngagedScroll =
      hasScrolledRef.current || window.scrollY > 24 || visibleCount > BATCH_SIZE;

    if (userHasEngagedScroll && (nearSentinel || nearPageBottom)) {
      void triggerNextBatch('scroll');
    }
  }, [
    plates,
    visibleCount,
    statuses,
    verified3DIds,
    rendered3DIds,
    isCurrentBatch3DReady,
    isPreloadingNext,
    scrollTick,
    pumpLoadQueue,
    triggerNextBatch,
  ]);

  const preloadTriggerRef = useCallback((node: HTMLDivElement | null) => {
    preloadSentinelElRef.current = node;
    if (node) {
      setScrollTick((t) => (t + 1) % 1000000);
    }
  }, []);

  const revealTriggerRef = useCallback((node: HTMLDivElement | null) => {
    revealSentinelElRef.current = node;
    if (node) {
      setScrollTick((t) => (t + 1) % 1000000);
    }
  }, []);

  const requestNextBatch = useCallback(
    (reason: 'scroll' | 'manual') => {
      void triggerNextBatch(reason);
    },
    [triggerNextBatch],
  );

  const visiblePlates = useMemo(
    () => plates.slice(0, visibleCount),
    [plates, visibleCount],
  );

  const metrics: BatchMetrics = useMemo(() => {
    let loadedCount = 0;
    let loadingCount = 0;
    for (const p of visiblePlates) {
      const st = statuses[p.id];
      if (st === 'ready' && verified3DIds.has(p.id)) loadedCount++;
      else if (st === 'loading' || st === 'ready') loadingCount++;
    }
    return {
      batchSize: BATCH_SIZE,
      visibleCount: visiblePlates.length,
      loadedCount,
      loadingCount,
      totalCount: plates.length,
      currentBatch: Math.ceil(visiblePlates.length / BATCH_SIZE),
      totalBatches: Math.ceil(plates.length / BATCH_SIZE),
      isPreloadingNext,
      hasMore: visiblePlates.length < plates.length,
    };
  }, [visiblePlates, statuses, verified3DIds, plates.length, isPreloadingNext]);

  const getTexture = useCallback((plateId: string) => {
    return textureMapRef.current.get(plateId);
  }, []);

  return {
    visiblePlates,
    statuses,
    verified3DIds,
    rendered3DIds,
    metrics,
    isCurrentBatch3DReady,
    getTexture,
    report3DVerified,
    report3DRendered,
    report3DFailed,
    requestNextBatch,
    preloadTriggerRef,
    revealTriggerRef,
  };
}
