import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { inspectImageProvenance } from './provenance.mjs';
import { getGeminiTextModel } from './studioGemini.mjs';
import { sanitizeUntrustedText } from './studioSecurity.mjs';

export const DISCLOSURE_STATUSES = {
  AI_GENERATED: 'AI_GENERATED',
  AI_MODIFIED: 'AI_MODIFIED',
  SELLER_DECLARED_ORIGINAL: 'SELLER_DECLARED_ORIGINAL',
  AI_SUSPECTED: 'AI_SUSPECTED',
  ORIGIN_UNVERIFIED: 'ORIGIN_UNVERIFIED',
};

export const SELLER_DECLARATION_OPTIONS = {
  ai_generated: 'ai_generated',
  ai_modified: 'ai_modified',
  original: 'original',
  unsure: 'unsure',
};

export const DISCLOSURE_METADATA = {
  AI_GENERATED: {
    code: 'AI_GENERATED',
    customerLabel: 'AI-generated image',
    summary:
      'This image was created using generative AI or verified AI provenance credentials.',
    limitation:
      'This disclosure identifies how the image was created. It does not guarantee that the image perfectly represents the physical product.',
  },
  AI_MODIFIED: {
    code: 'AI_MODIFIED',
    customerLabel: 'AI-modified image',
    summary:
      'An original photograph was meaningfully edited or altered using AI tools (such as background replacement, relighting, or object retouching).',
    limitation:
      'Because AI editing was applied, lighting, background context, or surface appearance may differ from an unedited photograph.',
  },
  SELLER_DECLARED_ORIGINAL: {
    code: 'SELLER_DECLARED_ORIGINAL',
    customerLabel: 'Seller-declared original',
    summary:
      'The seller has declared this photograph to be an original, unedited or minimally cropped camera image.',
    limitation:
      'Catalog Genius has not independently verified its cryptographic or physical photographic origin.',
  },
  AI_SUSPECTED: {
    code: 'AI_SUSPECTED',
    customerLabel: 'Possible AI-generated image',
    summary:
      'Our image-analysis system detected characteristics associated with AI-generated images.',
    limitation:
      'This is an automated assessment and is not definitive proof. Review additional product photos carefully.',
  },
  ORIGIN_UNVERIFIED: {
    code: 'ORIGIN_UNVERIFIED',
    customerLabel: 'Image origin unverified',
    summary:
      'There is insufficient verified provenance, disclosure, or conclusive forensic evidence to establish how this image was created.',
    limitation:
      'Lack of metadata or inconclusive detection does not prove either original photography or AI generation.',
  },
};

export function computeImageHash({ buffer, dataUrl, imageUrl } = {}) {
  if (Buffer.isBuffer(buffer) && buffer.length > 0) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }
  const source = String(dataUrl || imageUrl || '').trim();
  if (!source) {
    return crypto.createHash('sha256').update('empty-image').digest('hex');
  }
  const dataMatch = /^data:[^;]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(source);
  if (dataMatch) {
    const bin = Buffer.from(dataMatch[1].replace(/\s+/g, ''), 'base64');
    return crypto.createHash('sha256').update(bin).digest('hex');
  }
  return crypto.createHash('sha256').update(source).digest('hex');
}

export async function runDedicatedDetector({
  buffer,
  mimeType = '',
  dataUrl = '',
  fileName = '',
  customDetector,
} = {}) {
  if (typeof customDetector === 'function') {
    return customDetector({ buffer, mimeType, dataUrl, fileName });
  }

  let base64Data = '';
  let resolvedMime = String(mimeType || '').toLowerCase();

  if (Buffer.isBuffer(buffer) && buffer.length > 0) {
    base64Data = buffer.toString('base64');
  } else if (typeof dataUrl === 'string') {
    const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      dataUrl.trim()
    );
    if (m) {
      resolvedMime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
      base64Data = m[2].replace(/\s+/g, '');
    }
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!base64Data || !/^image\/(png|jpeg|webp)$/i.test(resolvedMime) || !apiKey) {
    return {
      detectorResult: 'unavailable',
      detectorModel: null,
      detectorScore: null,
      calibrationStatus: 'unavailable',
      explanation: !apiKey
        ? 'Dedicated AI detector did not run because GEMINI_API_KEY is not configured.'
        : 'Automated pixel detector applies only to inline/stored raster photographs (JPEG, PNG, WEBP).',
    };
  }

  const detectorModel = getGeminiTextModel();
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: detectorModel,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: resolvedMime, data: base64Data } },
            {
              text: `Analyze this product image (${sanitizeUntrustedText(fileName, 80) || 'image'}) for signs of synthetic AI generation versus camera photography.
Return strict JSON:
{
  "assessment": "ai_likely" | "ai_possible" | "original_likely" | "inconclusive",
  "confidenceScore": 0.0,
  "reason": "one factual sentence"
}
Rules:
- Use "inconclusive" with ~0.50 if uncertain.
- Never extrapolate from filename alone.`,
            },
          ],
        },
      ],
      config: {
        systemInstruction:
          'You are a forensic visual assessor. Report visual observations honestly without claiming certainty. If unsure, return inconclusive.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: {
            assessment: { type: 'string' },
            confidenceScore: { type: 'number' },
            reason: { type: 'string' },
          },
          required: ['assessment', 'confidenceScore', 'reason'],
        },
      },
    });

    const raw = String(response?.text || '{}').trim();
    const parsed = JSON.parse(raw);
    const validAssessments = new Set([
      'ai_likely',
      'ai_possible',
      'original_likely',
      'inconclusive',
    ]);
    const assessment = validAssessments.has(parsed.assessment)
      ? parsed.assessment
      : 'inconclusive';
    const scoreNum = Number(parsed.confidenceScore);
    const detectorScore = Number.isFinite(scoreNum)
      ? Math.max(0, Math.min(1, Number(scoreNum.toFixed(2))))
      : 0.5;

    return {
      detectorResult: assessment,
      detectorModel,
      detectorScore,
      calibrationStatus: 'uncalibrated_llm_indicator',
      explanation:
        sanitizeUntrustedText(parsed.reason, 400) ||
        'Automated multimodal visual screening completed.',
    };
  } catch (err) {
    return {
      detectorResult: 'unavailable',
      detectorModel,
      detectorScore: null,
      calibrationStatus: 'unavailable',
      explanation: `Automated detector error: ${
        err instanceof Error ? err.message.slice(0, 180) : 'Unavailable'
      }`,
    };
  }
}

export function determineDisclosureDecision({
  generationRecord = null,
  modificationRecord = null,
  sellerDeclaration = null,
  provenance = null,
  detector = null,
  isLegacyMigration = false,
} = {}) {
  const now = new Date().toISOString();

  // 1. Internal AI Product Studio / Generation Record -> AI_GENERATED (or AI_MODIFIED if explicit edit of original upload)
  if (generationRecord) {
    const isModifiedFromOriginal = Boolean(modificationRecord?.fromOriginalPhoto);
    const status = isModifiedFromOriginal
      ? DISCLOSURE_STATUSES.AI_MODIFIED
      : DISCLOSURE_STATUSES.AI_GENERATED;

    return {
      disclosureStatus: status,
      evidenceSource: isModifiedFromOriginal
        ? 'internal_ai_edit_record'
        : 'internal_studio_generation_record',
      reviewStatus: 'auto_assigned',
      explanationDetail: isModifiedFromOriginal
        ? `Edited from an original photograph using Catalog Genius (${generationRecord.modelUsed || 'Gemini'}).`
        : `Generated in Catalog Genius using ${generationRecord.modelUsed || 'Gemini'}${
            generationRecord.id ? ` (Record ${generationRecord.id})` : ''
          }.`,
      assignedAt: now,
    };
  }

  // 2. Explicit AI Modification record or provenance declaring AI composite edit
  if (modificationRecord || provenance?.status === 'c2pa_verified_edit') {
    return {
      disclosureStatus: DISCLOSURE_STATUSES.AI_MODIFIED,
      evidenceSource: modificationRecord ? 'recorded_edit_operation' : 'c2pa_provenance_edit',
      reviewStatus: 'auto_assigned',
      explanationDetail:
        modificationRecord?.summary ||
        provenance?.notes ||
        'Recorded AI modification applied to photograph.',
      assignedAt: now,
    };
  }

  // 3. Explicit C2PA Content Credentials indicating AI generation
  if (provenance?.status === 'c2pa_verified_ai') {
    if (sellerDeclaration === SELLER_DECLARATION_OPTIONS.original) {
      // Evidence conflicts with seller declaration -> flag for admin review
      return {
        disclosureStatus: DISCLOSURE_STATUSES.ORIGIN_UNVERIFIED,
        evidenceSource: 'conflicting_seller_vs_c2pa_provenance',
        reviewStatus: 'pending_admin_review',
        explanationDetail:
          'Seller declared the photograph original, but embedded Content Credentials indicate AI generation. Held for admin review.',
        assignedAt: now,
      };
    }

    return {
      disclosureStatus: DISCLOSURE_STATUSES.AI_GENERATED,
      evidenceSource: 'c2pa_provenance_credentials',
      reviewStatus: 'auto_assigned',
      explanationDetail: provenance.notes,
      assignedAt: now,
    };
  }

  // 4. Seller explicitly declared AI-generated or AI-modified
  if (sellerDeclaration === SELLER_DECLARATION_OPTIONS.ai_generated) {
    return {
      disclosureStatus: DISCLOSURE_STATUSES.AI_GENERATED,
      evidenceSource: 'seller_disclosure_ai_generated',
      reviewStatus: 'auto_assigned',
      explanationDetail: 'The seller disclosed that this image was entirely AI-generated.',
      assignedAt: now,
    };
  }

  if (sellerDeclaration === SELLER_DECLARATION_OPTIONS.ai_modified) {
    return {
      disclosureStatus: DISCLOSURE_STATUSES.AI_MODIFIED,
      evidenceSource: 'seller_disclosure_ai_modified',
      reviewStatus: 'auto_assigned',
      explanationDetail:
        'The seller disclosed that this original photograph was meaningfully modified using AI.',
      assignedAt: now,
    };
  }

  // 5. Dedicated detector assessment: cautious AI_SUSPECTED when strong signal exists (NEVER AI_GENERATED!)
  const detResult = detector?.detectorResult || 'unavailable';
  const detScore = typeof detector?.detectorScore === 'number' ? detector.detectorScore : null;
  const strongSuspected =
    detResult === 'ai_likely' ||
    (detResult === 'ai_possible' && detScore !== null && detScore >= 0.7);

  if (strongSuspected) {
    if (sellerDeclaration === SELLER_DECLARATION_OPTIONS.original) {
      // Detector contradicts seller declaration -> flag cautiously & request review
      return {
        disclosureStatus: DISCLOSURE_STATUSES.AI_SUSPECTED,
        evidenceSource: 'detector_contradicts_seller_original',
        reviewStatus: 'pending_admin_review',
        explanationDetail:
          'The seller declared this image original, while automated visual analysis flagged characteristics associated with AI generation. Flagged for admin review.',
        assignedAt: now,
      };
    }
    return {
      disclosureStatus: DISCLOSURE_STATUSES.AI_SUSPECTED,
      evidenceSource: 'automated_ai_detector',
      reviewStatus: 'pending_admin_review',
      explanationDetail:
        detector?.explanation ||
        'Our automated analysis detected characteristics commonly associated with AI-generated images.',
      assignedAt: now,
    };
  }

  // 6. Seller explicitly declared Original & no stronger contradictory evidence exists
  if (sellerDeclaration === SELLER_DECLARATION_OPTIONS.original) {
    if (provenance?.status === 'c2pa_invalid_signature') {
      return {
        disclosureStatus: DISCLOSURE_STATUSES.ORIGIN_UNVERIFIED,
        evidenceSource: 'invalid_c2pa_signature_conflict',
        reviewStatus: 'pending_admin_review',
        explanationDetail:
          'Seller declared the image original, but an embedded C2PA signature failed verification. Marked unverified for admin review.',
        assignedAt: now,
      };
    }

    return {
      disclosureStatus: DISCLOSURE_STATUSES.SELLER_DECLARED_ORIGINAL,
      evidenceSource:
        provenance?.status === 'c2pa_verified_origin'
          ? 'seller_disclosure_with_c2pa_metadata'
          : 'seller_disclosure_original',
      reviewStatus: 'auto_assigned',
      explanationDetail:
        'The seller has declared this photograph to be original. Catalog Genius has not independently verified its photographic origin.',
      assignedAt: now,
    };
  }

  // 7. Default fallback -> ORIGIN_UNVERIFIED (missing metadata, inconclusive detection, legacy migration, or seller unsure)
  return {
    disclosureStatus: DISCLOSURE_STATUSES.ORIGIN_UNVERIFIED,
    evidenceSource: isLegacyMigration
      ? 'legacy_migration_no_disclosure'
      : sellerDeclaration === SELLER_DECLARATION_OPTIONS.unsure
      ? 'seller_unsure_inconclusive'
      : 'insufficient_provenance_or_inconclusive_detection',
    reviewStatus: detResult === 'inconclusive' ? 'pending_admin_review' : 'auto_assigned',
    explanationDetail: isLegacyMigration
      ? 'Existing catalog image migrated without a verified generation record or seller AI disclosure.'
      : 'No verified generation record, valid AI provenance, or conclusive detection evidence is available.',
    assignedAt: now,
  };
}

export function formatPublicDisclosure(record) {
  if (!record) return null;
  const meta =
    DISCLOSURE_METADATA[record.disclosureStatus] || DISCLOSURE_METADATA.ORIGIN_UNVERIFIED;

  const isSellerDeclaredOnly =
    record.disclosureStatus === DISCLOSURE_STATUSES.SELLER_DECLARED_ORIGINAL ||
    String(record.evidenceSource || '').startsWith('seller_disclosure_');

  const isSystemSupported =
    Boolean(record.generationRecordId) ||
    record.provenanceStatus === 'c2pa_verified_ai' ||
    record.provenanceStatus === 'c2pa_verified_edit' ||
    Boolean(record.adminDecision);

  const provenanceVerified =
    record.provenanceStatus === 'c2pa_verified_ai' ||
    record.provenanceStatus === 'c2pa_verified_edit' ||
    record.provenanceStatus === 'c2pa_verified_origin';

  const detectorPerformed =
    Boolean(record.detectorResult) && record.detectorResult !== 'unavailable';

  let determinationSummary = meta.summary;
  if (record.disclosureStatus === DISCLOSURE_STATUSES.AI_GENERATED && record.generationRecordId) {
    determinationSummary =
      'This image was generated using Catalog Genius AI Product Studio. The original generation record is available.';
  } else if (
    record.disclosureStatus === DISCLOSURE_STATUSES.AI_MODIFIED &&
    record.generationRecordId
  ) {
    determinationSummary =
      'This image was modified from an uploaded photograph inside Catalog Genius AI Product Studio. The editing record is available.';
  } else if (record.disclosureStatus === DISCLOSURE_STATUSES.AI_SUSPECTED) {
    determinationSummary =
      'Our image-analysis system detected characteristics associated with AI-generated images. This is an automated assessment and is not definitive proof.';
  } else if (record.disclosureStatus === DISCLOSURE_STATUSES.SELLER_DECLARED_ORIGINAL) {
    determinationSummary =
      'The seller has declared this photograph to be original. Catalog Genius has not independently verified its photographic origin.';
  }

  return {
    productId: record.productId,
    imageId: record.imageId,
    imageVersion: record.imageVersion,
    disclosureStatus: record.disclosureStatus,
    customerLabel: meta.customerLabel,
    description: meta.summary,
    determinationSummary,
    evidenceBasis: isSystemSupported
      ? record.generationRecordId
        ? 'Internal generation record'
        : record.adminDecision
        ? 'Admin transparency review'
        : 'Embedded provenance credentials'
      : isSellerDeclaredOnly
      ? 'Seller-declared'
      : detectorPerformed && record.disclosureStatus === DISCLOSURE_STATUSES.AI_SUSPECTED
      ? 'Automated AI analysis indicator'
      : 'Insufficient evidence / unverified',
    isSellerDeclared: Boolean(record.sellerDeclaration),
    isIndependentlySupported: Boolean(record.generationRecordId || provenanceVerified),
    hasGenerationRecord: Boolean(record.generationRecordId),
    provenanceVerified,
    provenanceStatus: record.provenanceStatus || 'c2pa_not_present',
    detectorPerformed,
    limitation: meta.limitation,
    assignedAt: record.assignedAt,
    reviewStatus: record.reviewStatus,
  };
}

export function buildCompactProductImageDisclosure(record) {
  const pub = formatPublicDisclosure(record);
  if (!pub) return undefined;
  return {
    disclosureStatus: pub.disclosureStatus,
    customerLabel: pub.customerLabel,
    evidenceBasis: pub.evidenceBasis,
    provenanceVerified: pub.provenanceVerified,
    hasGenerationRecord: pub.hasGenerationRecord,
    detectorPerformed: pub.detectorPerformed,
    determinationSummary: pub.determinationSummary,
    limitation: pub.limitation,
    assignedAt: pub.assignedAt,
    reviewStatus: pub.reviewStatus,
    imageVersion: pub.imageVersion,
  };
}

export async function evaluateImageDisclosure({
  store,
  productId,
  imageId,
  buffer,
  mimeType,
  dataUrl,
  imageUrl,
  fileName,
  sellerDeclaration = null,
  sellerId = null,
  generationRecord = null,
  modificationRecord = null,
  isLegacyMigration = false,
  actorUserId = null,
  actorRole = 'system',
  customDetector,
}) {
  const existing = await store.getDisclosure(productId, imageId);
  const imageHash = computeImageHash({ buffer, dataUrl, imageUrl });

  const isReplacement =
    Boolean(existing) && existing.imageHash !== imageHash;
  const imageVersion = existing
    ? isReplacement
      ? existing.imageVersion + 1
      : existing.imageVersion
    : 1;

  // Preserve previous version snapshot in audit history BEFORE re-evaluating replacement image
  if (isReplacement && existing) {
    await store.addDisclosureHistory({
      id: `dhist-${crypto.randomUUID().slice(0, 12)}`,
      disclosureId: existing.id,
      productId,
      imageId,
      imageVersion: existing.imageVersion,
      imageHash: existing.imageHash,
      eventType: 'image_replaced',
      previousStatus: existing.disclosureStatus,
      newStatus: existing.disclosureStatus,
      actorUserId: actorUserId ?? sellerId,
      actorRole,
      reason: 'Image replaced or materially modified; previous version snapshot preserved before re-evaluation.',
      snapshot: existing,
      createdAt: new Date().toISOString(),
    });
  }

  const provenance = inspectImageProvenance({ buffer, mimeType, dataUrl, fileName });

  // Only invoke dedicated AI detector for external/non-internal images when not already an internal studio generation
  const detector = generationRecord
    ? {
        detectorResult: 'unavailable',
        detectorModel: null,
        detectorScore: null,
        calibrationStatus: 'unavailable',
        explanation: 'Internal generation record present; external forensic detector skipped.',
      }
    : await runDedicatedDetector({
        buffer,
        mimeType,
        dataUrl,
        fileName,
        customDetector,
      });

  const effectiveSellerDeclaration = isReplacement
    ? sellerDeclaration
    : sellerDeclaration ?? existing?.sellerDeclaration ?? null;
  const effectiveSellerId = isReplacement
    ? sellerId
    : sellerId ?? existing?.sellerId ?? null;
  const effectiveSellerDeclaredAt = sellerDeclaration
    ? new Date().toISOString()
    : isReplacement
    ? null
    : existing?.sellerDeclaredAt ?? null;

  const decision = determineDisclosureDecision({
    generationRecord,
    modificationRecord,
    sellerDeclaration: effectiveSellerDeclaration,
    provenance,
    detector,
    isLegacyMigration,
  });

  const meta =
    DISCLOSURE_METADATA[decision.disclosureStatus] || DISCLOSURE_METADATA.ORIGIN_UNVERIFIED;
  const now = new Date().toISOString();

  const automatedDecision = {
    disclosureStatus: decision.disclosureStatus,
    evidenceSource: decision.evidenceSource,
    detectorResult: detector.detectorResult,
    provenanceStatus: provenance.status,
    explanationDetail: decision.explanationDetail,
    assignedAt: decision.assignedAt,
  };

  // On replacement, never inherit stale adminDecision from the replaced image
  const preservedAdminDecision = isReplacement ? null : existing?.adminDecision || null;
  const finalStatus = preservedAdminDecision
    ? preservedAdminDecision.disclosureStatus
    : decision.disclosureStatus;
  const finalMeta =
    DISCLOSURE_METADATA[finalStatus] || DISCLOSURE_METADATA.ORIGIN_UNVERIFIED;

  const record = await store.upsertDisclosure({
    id: existing?.id || `disc-${crypto.randomUUID().slice(0, 12)}`,
    productId,
    imageId,
    imageVersion,
    imageHash,
    disclosureStatus: finalStatus,
    customerLabel: finalMeta.customerLabel,
    description: finalMeta.summary,
    evidenceSource: preservedAdminDecision
      ? `admin_override (${decision.evidenceSource})`
      : decision.evidenceSource,
    reviewStatus: preservedAdminDecision ? existing.reviewStatus : decision.reviewStatus,
    sellerDeclaration: effectiveSellerDeclaration,
    sellerId: effectiveSellerId,
    sellerDeclaredAt: effectiveSellerDeclaredAt,
    generationRecordId: generationRecord?.id || (isReplacement ? null : existing?.generationRecordId) || null,
    generationModel: generationRecord?.modelUsed || (isReplacement ? null : existing?.generationModel) || null,
    generationTimestamp:
      generationRecord?.createdAt || (isReplacement ? null : existing?.generationTimestamp) || null,
    detectorResult: detector.detectorResult,
    detectorModel: detector.detectorModel,
    detectorScore: detector.detectorScore,
    calibrationStatus: detector.calibrationStatus,
    detectorExplanation: detector.explanation,
    provenanceStatus: provenance.status,
    provenance,
    automatedDecision,
    adminDecision: preservedAdminDecision,
    adminReviewReason: isReplacement ? null : existing?.adminReviewReason || null,
    assignedAt: decision.assignedAt,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  });

  const eventType = isLegacyMigration
    ? 'legacy_migrated'
    : generationRecord
    ? 'studio_generated'
    : sellerDeclaration
    ? 'seller_declared'
    : 'auto_evaluated';

  await store.addDisclosureHistory({
    id: `dhist-${crypto.randomUUID().slice(0, 12)}`,
    disclosureId: record.id,
    productId,
    imageId,
    imageVersion: record.imageVersion,
    imageHash: record.imageHash,
    eventType,
    previousStatus: existing?.disclosureStatus || null,
    newStatus: record.disclosureStatus,
    actorUserId: actorUserId ?? sellerId,
    actorRole,
    reason: decision.explanationDetail || meta.summary,
    snapshot: record,
    createdAt: now,
  });

  return record;
}
