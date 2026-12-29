import type { ImageRights, StudioProductInfo, StudioViewType } from './catalog';

export type LicenceStatus = 'PERMITTED' | 'RESTRICTED' | 'ATTRIBUTION_REQUIRED' | 'UNKNOWN' | 'REVIEW_REQUIRED';

export type WorkflowStatus =
  | 'queued'
  | 'running'
  | 'interrupted'
  | 'awaiting_review'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface WorkflowStage {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'waiting' | 'failed' | 'cancelled';
  detail: string | null;
}

export interface LicenceAssessment {
  status: LicenceStatus;
  licence: string | null;
  licenceUrl: string | null;
  evidenceUrl: string;
  commercialUse: string;
  modification: string;
  redistribution: string;
  attribution: string;
  creditLine: string | null;
  explanation: string;
  nextAction: string;
  warnings: string[];
}

export interface WorkflowSource {
  id: string;
  sourceUrl: string;
  sourceDomain: string;
  sourceType: string;
  decision: 'approved' | 'rejected' | null;
  assessment: LicenceAssessment | null;
}

export interface WorkflowReference extends WorkflowSource {
  title: string;
  thumbnailUrl: string | null;
  imageUrl: string;
  extractedName?: string | null;
  extractedColour?: string | null;
  score: number;
  scoreReasons: string[];
  selected: boolean;
  usedInGeneration: boolean;
  eligible: boolean;
}

export interface WorkflowResearch {
  scrapes: number;
  sessions: number;
  cached: boolean;
  sources: Array<{ domain: string; url: string; stage: string; outcome: string; detail: string }>;
  rejectedImages: Array<{ domain: string; reason: string }>;
}

export interface WorkflowOutput {
  imageId: string;
  url: string;
  kind: 'generated' | 'enhanced' | 'edited';
  viewType: StudioViewType;
  model: string;
  version: number;
  parentImageId: string | null;
  title: string;
  altText: string;
  changes: string[];
  externalReferenceIds: string[];
  uploadedReferenceIds: string[];
  supersededBy?: string | null;
  correctionOf?: string;
  corrections?: Array<{ attribute: string; problem: string; instruction: string; severity: 'minor' | 'major' }>;
  validation: {
    checks?: Array<{
      id: 'identity' | 'attributes' | 'defects' | 'references' | 'quality';
      status: 'passed' | 'attention' | 'not_checked';
      detail: string;
    }>;
    status: 'passed' | 'needs_review' | 'failed';
    width: number;
    height: number;
    format: string;
    issues: string[];
    consistencyChecked: boolean;
    explanation: string;
  } | null;
}

export interface WorkflowSettings {
  views: StudioViewType[];
  aspectRatio: string;
  language: 'en' | 'hi' | 'kn';
  findReferences: boolean;
  uncertainPolicy: 'skip' | 'ask';
  enhance: boolean;
}

export interface StudioWorkflow {
  id: string;
  sessionId: string;
  productId: string | null;
  productInfo: StudioProductInfo;
  instructions: string;
  settings: WorkflowSettings;
  status: WorkflowStatus;
  version: number;
  stages: WorkflowStage[];
  references: WorkflowReference[];
  usedSources: WorkflowSource[];
  /** Missing in runs from before product pages were opened. */
  research?: WorkflowResearch | null;
  prompt: { text: string; editedByUser: boolean } | null;
  outputs: WorkflowOutput[];
  listing: { generatedTitle: string; model: string } | null;
  copyrightReport: {
    images: Array<{ imageId: string; status: LicenceStatus | null; creditLines: string[]; explanation: string }>;
    /** Missing in reports from before rights were recorded. */
    uploads?: Array<{ id: string; name: string; rights: ImageRights }>;
    notice: string;
  } | null;
  warnings: string[];
  error: string | null;
  approval: { imageIds: string[]; productId: string } | null;
  createdAt: string;
}

export interface WorkflowSummary {
  id: string;
  name: string;
  status: WorkflowStatus;
  imageCount: number;
  approved: boolean;
  createdAt: string;
}
