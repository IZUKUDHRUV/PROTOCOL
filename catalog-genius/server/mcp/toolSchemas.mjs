import { z } from 'zod';
import { CORRECTION_ATTRIBUTES } from '../services/fidelityCheck.mjs';
import { LICENCE_STATUSES } from '../services/licensing.mjs';

/** Shared shapes for tool results. Results carry stable IDs, never image bytes. */
const permission = z.enum(['allowed', 'limited', 'prohibited', 'unknown']);
const nullableText = z.string().nullable();

export const workflowInput = { workflowId: z.string().min(1).max(80).describe('ID of the workflow run.') };

export const productContext = z.object({
  name: z.string(),
  brand: z.string(),
  category: z.string(),
  model: z.string(),
  description: z.string(),
  colour: z.string(),
  variant: z.string(),
  material: z.string(),
  dimensions: z.string(),
  specifications: z.string(),
});

export const referenceSummary = z.object({
  id: z.string(),
  provider: z.string(),
  title: z.string(),
  sourceUrl: z.string(),
  sourceDomain: z.string(),
  sourceType: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  origin: nullableText,
  pageTitle: nullableText,
  imageAlt: nullableText,
  extractedName: nullableText,
  extractedBrand: nullableText,
  extractedModel: nullableText,
  extractedColour: nullableText,
  extractionStatus: nullableText,
  score: z.number(),
  scoreReasons: z.array(z.string()),
  status: z.enum(LICENCE_STATUSES).nullable(),
  eligible: z.boolean(),
  decision: nullableText,
  usedInGeneration: z.boolean(),
});

/** What the research really did: requests to Steel, and what each site answered. */
export const researchSummary = z.object({
  scrapes: z.number(),
  sessions: z.number(),
  sessionsReleased: z.number(),
  cached: z.boolean(),
  problem: z.object({ code: z.string(), message: z.string() }).nullable(),
  sources: z.array(z.object({ domain: z.string(), url: z.string(), stage: z.string(), outcome: z.string(), detail: z.string() })),
});

export const licenceEvidence = z.object({
  scope: z.enum(['image', 'platform', 'page', 'none']),
  licenceName: nullableText,
  licenceUrl: nullableText,
  notice: nullableText,
  credit: nullableText,
  ambiguous: z.boolean(),
  restrictions: nullableText,
  evidenceUrl: z.string(),
  inspectedAt: z.string(),
  error: nullableText,
});

export const commercialUse = z.object({
  commercialUse: permission,
  modification: permission,
  redistribution: permission,
  conflicts: z.array(z.string()),
});

export const attribution = z.object({
  required: z.enum(['required', 'not_required', 'unknown']),
  creditLine: nullableText,
  shareAlike: z.boolean(),
});

export const assessment = z.object({
  imageId: z.string(),
  sourceUrl: z.string(),
  sourceDomain: z.string(),
  sourceType: z.string(),
  status: z.enum(LICENCE_STATUSES),
  licence: nullableText,
  licenceUrl: nullableText,
  evidenceUrl: z.string(),
  evidenceScope: z.string(),
  commercialUse: permission,
  modification: permission,
  redistribution: permission,
  attribution: z.enum(['required', 'not_required', 'unknown']),
  creditLine: nullableText,
  explanation: z.string(),
  nextAction: z.string(),
  warnings: z.array(z.string()),
  intendedUse: z.object({ commercial: z.boolean(), modification: z.boolean(), redistribution: z.boolean() }),
  assessedAt: z.string(),
});

const rightsFields = {
  basis: z.enum(['OWN_PHOTO', 'BRAND_PERMISSION', 'LICENSED', 'WEB_LICENCE', 'UNCONFIRMED']).nullable(),
  confirmedBy: z.union([z.string(), z.number()]).nullable(),
  confirmedByName: nullableText,
  confirmedAt: nullableText,
  sourceUrl: nullableText,
  licenceName: nullableText,
  licenceUrl: nullableText,
  creditLine: nullableText,
  note: nullableText,
  checkNote: nullableText.optional(),
  madeWithoutPhotos: z.boolean().optional(),
};
const rights = z.object({ ...rightsFields, sources: z.array(z.object(rightsFields)).optional() });

export const copyrightReport = z.object({
  references: z.array(assessment),
  images: z.array(
    z.object({
      imageId: z.string(),
      externalReferenceIds: z.array(z.string()),
      uploadedReferenceIds: z.array(z.string()),
      status: z.enum(LICENCE_STATUSES).nullable(),
      creditLines: z.array(z.string()),
      rights,
      explanation: z.string(),
    })
  ),
  uploads: z.array(z.object({ id: z.string(), name: z.string(), rights })),
  notice: z.string(),
  createdAt: z.string(),
});

const correction = z.object({
  attribute: z.enum(CORRECTION_ATTRIBUTES),
  problem: z.string().max(300),
  instruction: z.string().max(300),
  severity: z.enum(['minor', 'major']),
});

/** Step 5 sends this back to step 4. */
export const correctionRequest = z.strictObject({
  imageId: z.string().min(1).max(120),
  startFresh: z.boolean(),
  corrections: z.array(correction).min(1).max(6),
});

export const validation = z.object({
  status: z.enum(['passed', 'needs_review', 'failed']),
  width: z.number(),
  height: z.number(),
  format: z.string(),
  issues: z.array(z.string()),
  checks: z.array(
    z.object({
      id: z.enum(['identity', 'attributes', 'defects', 'references', 'quality']),
      status: z.enum(['passed', 'attention', 'not_checked']),
      detail: z.string(),
    })
  ),
  corrections: z.array(correction),
  needsCorrection: z.boolean(),
  startFresh: z.boolean(),
  consistencyChecked: z.boolean(),
  scores: z
    .object({
      shape: z.number(),
      colour: z.number(),
      branding: z.number(),
      text: z.number(),
      material: z.number(),
    })
    .nullable(),
  explanation: z.string(),
  checkedAt: z.string(),
});

export const referenceAnalysis = z.object({
  product: z.object({
    shape: z.string(),
    colours: z.array(z.string()),
    materials: z.array(z.string()),
    branding: z.string(),
    distinctiveFeatures: z.array(z.string()),
  }),
  presentation: z.object({ cameraAngle: z.string(), lighting: z.string(), background: z.string() }),
  mismatches: z.array(z.string()),
  model: z.string(),
});

export const workflowStatus = z.object({
  workflowId: z.string(),
  status: z.string(),
  version: z.number(),
  stages: z.array(z.object({ id: z.string(), label: z.string(), status: z.string(), detail: nullableText })),
  warnings: z.array(z.string()),
});
