import {
  PlateItem,
  PlatePalette,
  PlateSeries,
  PortfolioEntryBase,
} from '../types/gallery';
import {
  blogPosts as portfolioBlogPosts,
  initiatives,
  projects,
  sideQuests,
} from './portfolioData';

export const BATCH_SIZE = 4;

export const BLOG_POSTS = portfolioBlogPosts;

const STUDIO_PALETTES: PlatePalette[] = [
  {
    bgTop: '#161b26',
    bgBottom: '#0a0c11',
    keyLight: '#f3ede2',
    accent: '#9db4db',
    shadow: '#060709',
  },
  {
    bgTop: '#1d1815',
    bgBottom: '#080708',
    keyLight: '#ffd9b3',
    accent: '#e39b6d',
    shadow: '#050405',
  },
  {
    bgTop: '#1a232b',
    bgBottom: '#0b0e12',
    keyLight: '#dce8f2',
    accent: '#7ea1bd',
    shadow: '#07090b',
  },
  {
    bgTop: '#181e2c',
    bgBottom: '#090b10',
    keyLight: '#eef4ff',
    accent: '#8caeff',
    shadow: '#05060a',
  },
  {
    bgTop: '#1d2224',
    bgBottom: '#090a0c',
    keyLight: '#e3ebe6',
    accent: '#8ba39b',
    shadow: '#050607',
  },
  {
    bgTop: '#1e1929',
    bgBottom: '#08070d',
    keyLight: '#f2e8ff',
    accent: '#b494e8',
    shadow: '#050408',
  },
];

function mapEntryToPlate(
  entry: PortfolioEntryBase,
  series: Exclude<PlateSeries, 'All' | 'Uploaded'>,
  keyPrefix: string,
  globalIndex: number,
): PlateItem {
  const displayTitle =
    entry.title1 && entry.title2
      ? `${entry.title1} ${entry.title2}`
      : entry.title;

  return {
    id: `${keyPrefix}-${entry.id}-${globalIndex}`,
    slug: entry.slug,
    plateNumber: String(globalIndex + 1).padStart(2, '0'),
    title: displayTitle,
    company: entry.company,
    role: entry.role,
    series,
    tags: entry.tags,
    description: entry.description,
    overview: entry.overview,
    deliverables: entry.deliverables,
    sections: entry.sections,
    impact: entry.impact,
    imageUrl: entry.imageUrl?.trim() || undefined,
    imageUrl2: entry.imageUrl2?.trim() || undefined,
    gifUrl: entry.gifUrl?.trim() || undefined,
    videoUrl: entry.videoUrl?.trim() || undefined,
    websiteUrl: entry.websiteUrl?.trim() || undefined,
    ctaText: entry.ctaText,
    badgeText: entry.badgeText,
    seed: 100 + globalIndex * 97,
    phase: (globalIndex * 0.78) % (Math.PI * 2),
    amp: 1.12 + (globalIndex % 5) * 0.02,
    palette: STUDIO_PALETTES[globalIndex % STUDIO_PALETTES.length],
  };
}

const mappedProjects: PlateItem[] = projects.map((entry, idx) =>
  mapEntryToPlate(entry, 'Product & UI/UX', 'product', idx),
);

const mappedSideQuests: PlateItem[] = sideQuests.map((entry, idx) =>
  mapEntryToPlate(
    entry,
    'Side Quests & 3D',
    'quest',
    mappedProjects.length + idx,
  ),
);

const mappedInitiatives: PlateItem[] = initiatives.map((entry, idx) =>
  mapEntryToPlate(
    entry,
    'Web & Motion',
    'web',
    mappedProjects.length + mappedSideQuests.length + idx,
  ),
);

export const CURATED_PLATES: PlateItem[] = [
  ...mappedProjects,
  ...mappedSideQuests,
  ...mappedInitiatives,
];
