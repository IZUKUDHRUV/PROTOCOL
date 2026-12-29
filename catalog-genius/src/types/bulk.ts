import type { BulkMode, BulkRowField, BulkRowInput, DuplicateAction } from '../../shared/bulkRows.mjs';
import type { RightsConfirmation } from './catalog';

export type { BulkMode, BulkRowField, DuplicateAction };

/** One product waiting in the Bulk AI Studio queue. Values stay as the user gave them. */
export interface BulkDraftItem extends BulkRowInput {
  name: string;
  description: string;
  category: string;
  vendor: string;
  price: string;
  compareAtPrice: string;
  stock: string;
  sku: string;
  model: string;
  /** Photo links, one per line. */
  imageUrl: string;
  /** Product pages to look for reference photos on, one per line. */
  referenceUrls: string;
  sourceUrl?: string;
  title: string;
  colour: string;
  size: string;
  material: string;
  specs: string;
  options: string;
  variants: string;
  tags: string;
  seoTitle: string;
  seoDescription: string;
  instructions: string;
  sheet?: string;
  duplicateAction: DuplicateAction;
}

/** A photo that is still only in the browser. */
export interface QueuedPhoto {
  key: string;
  name: string;
  file: File;
  previewUrl: string;
}
export interface QueuedRow {
  id: string;
  row: BulkDraftItem;
  photos: QueuedPhoto[];
}
/** A photo that fits no row, or more than one. The user decides. */
export interface UnmatchedPhoto {
  photo: QueuedPhoto;
  reason: string;
  /** Rows it could belong to, by their id. */
  candidates: string[];
}

export interface BatchSettings {
  mode: BulkMode;
  styleTemplate: string;
  imagesPerProduct: number;
  instruction: string;
  findReferences: boolean;
  linkRights?: RightsConfirmation;
}

export interface BatchImage {
  imageId: string;
  url: string;
  title: string;
  altText: string;
  model: string;
  changes: string[];
  validation: { status: string; explanation: string; problems?: string[] } | null;
}

export interface ResearchCounts {
  pages: number;
  sessions: number;
  photos: number;
  cached: boolean;
}

export interface BatchItem {
  index: number;
  rowNumber?: number;
  sheet?: string;
  name: string;
  /** The title of the saved listing. */
  title?: string | null;
  sku: string;
  status: 'waiting' | 'running' | 'needs_review' | 'done' | 'failed' | 'skipped' | 'cancelled';
  action?: 'created' | 'updated' | 'unchanged';
  reason: string | null;
  /** What has to change before a retry can work. */
  field: BulkRowField | 'sku' | 'photos' | null;
  notes: string[];
  stage?: string | null;
  earlierRow: number | null;
  productId: string | null;
  priceNeeded?: boolean;
  usedAi?: boolean | null;
  imagesPlanned: number;
  imagesMade: number;
  approvedImages?: number;
  photos: Array<{ key: string; name: string; uploaded: boolean }>;
  credits: number;
  providerCalls: { total: number; failed: number; last: { model: string; ok: boolean | null; message: string | null } | null };
  /** What the search for reference photos really did. */
  research?: ResearchCounts | null;
  images?: BatchImage[];
  warnings?: string[];
  /** The original row, sent while it is failed. */
  row?: BulkDraftItem;
}

export interface Batch {
  id: string;
  createdAt: string;
  mode: BulkMode;
  styleTemplate: string;
  imagesPerProduct: number;
  status: 'running' | 'paused' | 'cancelled' | 'done';
  pause: { code: string; message: string } | null;
  items: BatchItem[];
  counts: Record<BatchItem['status'], number>;
  credits: number;
  imageModelCalls: number;
  imageModel: string | null;
  researchPages: number;
}
