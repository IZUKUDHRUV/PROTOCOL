import type { BulkRowField, BulkRowInput, DuplicateAction } from '../../shared/bulkRows.mjs';
import type { RightsConfirmation } from './catalog';

export type { BulkRowField, DuplicateAction };

/** One product waiting in the Bulk AI Studio queue. Values stay as the user gave them. */
export interface BulkDraftItem extends BulkRowInput {
  name: string;
  description: string;
  category: string;
  vendor: string;
  price: string;
  stock: string;
  sku: string;
  imageUrl: string;
  duplicateAction: DuplicateAction;
}

export type BulkRowPayload = Partial<BulkDraftItem> & {
  sourceUrl?: string;
  rightsConfirmation?: RightsConfirmation;
};

export interface BulkJobItem {
  index: number;
  rowNumber?: number;
  productId?: string;
  name: string;
  status: 'completed' | 'failed' | 'skipped';
  action?: 'created' | 'updated';
  error?: string;
  /** The value that has to change before a retry can work. */
  field?: BulkRowField | 'sku';
  reason?: string;
  priceNeeded?: boolean;
  notes?: string[];
  seoTitle?: string;
  tags?: string[];
  photoNote?: string;
  /** The original row, kept while it is failed. */
  input?: Partial<BulkDraftItem> & { photoMissing?: boolean };
}

export interface BulkJob {
  id: string;
  createdAt: string;
  styleTemplate: string;
  totalCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCount?: number;
  creditsConsumed: number;
  items: BulkJobItem[];
}
