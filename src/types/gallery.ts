export interface ProjectSection {
  title: string;
  content: string;
}

export interface ImpactMetric {
  value: string;
  label: string;
}

export interface PortfolioEntryBase {
  slug: string;
  id: string;
  title: string;
  title1?: string;
  title2?: string;
  imageUrl: string;
  imageUrl2?: string;
  gifUrl?: string;
  videoUrl?: string;
  websiteUrl?: string;
  company: string;
  tags: string[];
  description: string;
  thumbnail: string;
  overview: string;
  role: string;
  deliverables: string[];
  sections?: ProjectSection[];
  impact?: ImpactMetric[];
  ctaText?: string;
  badgeText?: string;
}

export type Project = PortfolioEntryBase;
export type SideQuest = PortfolioEntryBase;
export type Initiative = PortfolioEntryBase;

export interface BlogPost {
  slug: string;
  id: string;
  title: string;
  tags: string[];
  date: string;
  readTime: number;
  content: string;
}

export type PlateSeries =
  | 'All'
  | 'Product & UI/UX'
  | 'Side Quests & 3D'
  | 'Web & Motion'
  | 'Uploaded';

export interface PlatePalette {
  bgTop: string;
  bgBottom: string;
  keyLight: string;
  accent: string;
  shadow: string;
}

export interface PlateItem {
  id: string;
  slug: string;
  plateNumber: string;
  title: string;
  company: string;
  role: string;
  series: Exclude<PlateSeries, 'All'>;
  tags: string[];
  description: string;
  overview: string;
  deliverables: string[];
  sections?: ProjectSection[];
  impact?: ImpactMetric[];
  imageUrl?: string;
  imageUrl2?: string;
  gifUrl?: string;
  videoUrl?: string;
  websiteUrl?: string;
  ctaText?: string;
  badgeText?: string;
  seed: number;
  phase: number;
  amp: number;
  palette: PlatePalette;
}

export type PlateLoadStatus = 'queued' | 'loading' | 'ready' | 'error';

export interface BatchMetrics {
  batchSize: number;
  visibleCount: number;
  loadedCount: number;
  loadingCount: number;
  totalCount: number;
  currentBatch: number;
  totalBatches: number;
  isPreloadingNext: boolean;
  hasMore: boolean;
}
