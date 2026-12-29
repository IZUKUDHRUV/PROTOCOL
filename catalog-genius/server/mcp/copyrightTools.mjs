import { z } from 'zod';
import { HttpError } from '../httpError.mjs';
import {
  assessReference,
  checkAttribution,
  evaluateCommercialUse,
  inspectSource,
} from '../services/licensing.mjs';
import { BASIS_LABELS, imageCredits, rightsFromUpload, rightsOfOutput } from '../services/imageRights.mjs';
import { listUsedSources } from '../services/workflowStore.mjs';
import * as shapes from './toolSchemas.mjs';

const { workflowInput } = shapes;
const referenceInput = { ...workflowInput, referenceId: z.string().min(1).max(80) };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function findReference(run, referenceId) {
  const ref = run.workflow.references.find((r) => r.id === referenceId);
  if (!ref) throw new HttpError(404, 'That reference does not belong to this workflow.', { code: 'REFERENCE_NOT_FOUND' });
  return ref;
}

/** Each source page is read once per run; later checks reuse the saved evidence. */
async function getEvidence(run, ref, signal) {
  ref.evidence ||= await inspectSource(ref, { ...run.services.network, signal });
  return ref.evidence;
}

// Most to least restrictive: an image is only as reusable as its most restricted source.
const SEVERITY = ['RESTRICTED', 'REVIEW_REQUIRED', 'UNKNOWN', 'ATTRIBUTION_REQUIRED', 'PERMITTED'];

export const COPYRIGHT_NOTICE =
  'This is an assessment of the evidence found, not legal advice. Generating an image with AI does not remove rights in the photos, brands or designs it is based on. A photo licence does not cover trademarks.';

export const COPYRIGHT_TOOLS = [
  {
    name: 'inspect_source_licence',
    description: 'Reads the source page of a reference photo and records any licence, copyright notice and credit it states.',
    input: referenceInput,
    output: z.object({ referenceId: z.string(), evidence: shapes.licenceEvidence }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler({ referenceId }, run, signal) {
      const e = await getEvidence(run, findReference(run, referenceId), signal);
      return {
        referenceId,
        evidence: {
          scope: e.scope,
          licenceName: e.licence?.name || null,
          licenceUrl: e.licenceUrl,
          notice: e.notice,
          credit: e.credit,
          ambiguous: e.ambiguous,
          restrictions: e.restrictions,
          evidenceUrl: e.evidenceUrl,
          inspectedAt: e.inspectedAt,
          error: e.error,
        },
      };
    },
  },
  {
    name: 'evaluate_commercial_use',
    description: 'Compares the licence found with the intended use: commercial, modified and republished.',
    input: referenceInput,
    output: shapes.commercialUse,
    annotations: { ...readOnly, openWorldHint: true },
    handler: async ({ referenceId }, run, signal) =>
      evaluateCommercialUse(await getEvidence(run, findReference(run, referenceId), signal), run.workflow.intendedUse),
  },
  {
    name: 'check_attribution_requirements',
    description: 'Says whether the licence requires credit, and gives the credit line to use.',
    input: referenceInput,
    output: shapes.attribution,
    annotations: { ...readOnly, openWorldHint: true },
    async handler({ referenceId }, run, signal) {
      const ref = findReference(run, referenceId);
      return checkAttribution(await getEvidence(run, ref, signal), ref);
    },
  },
  {
    name: 'assess_image_licensing',
    description: 'Classifies one reference photo for the intended use, with the evidence and the next step. Not a legal ruling.',
    input: referenceInput,
    output: shapes.assessment,
    annotations: { ...readOnly, openWorldHint: true },
    async handler({ referenceId }, run, signal) {
      const ref = findReference(run, referenceId);
      ref.assessment = assessReference(ref, await getEvidence(run, ref, signal), {
        intendedUse: run.workflow.intendedUse,
        brand: run.workflow.productInfo.brand,
      });
      return ref.assessment;
    },
  },
  {
    name: 'get_copyright_report',
    description: 'Returns the assessment of every external photo that was used, and what each generated image inherits from its sources.',
    input: workflowInput,
    output: shapes.copyrightReport,
    annotations: readOnly,
    async handler(_args, { workflow, services }) {
      const uploadIds = new Set(workflow.outputs.flatMap((o) => o.uploadedReferenceIds));
      const uploads = (uploadIds.size ? await services.studioStore.listReferences(workflow.sessionId) : [])
        .filter((r) => uploadIds.has(r.id))
        .map((r) => ({ id: r.id, name: r.originalFilename, rights: rightsFromUpload(r) }));
      const used = listUsedSources(workflow);
      const images = workflow.outputs.map((output) => {
        const sources = used.filter((r) => output.externalReferenceIds.includes(r.id));
        const status = SEVERITY.find((s) => sources.some((r) => r.assessment?.status === s)) || null;
        const rights = rightsOfOutput(workflow, output);
        const bases = [...new Set(uploads.filter((u) => output.uploadedReferenceIds.includes(u.id)).map((u) => u.rights.basis))];
        const confirmed = bases.filter((b) => b !== 'UNCONFIRMED').map((b) => BASIS_LABELS[b]);
        const uploadText = [
          confirmed.length && `Rights confirmed by the seller: ${confirmed.join(', ')}.`,
          confirmed.length < Math.max(bases.length, 1) && 'The rights in an uploaded photo have not been confirmed.',
        ].filter(Boolean).join(' ');
        const approved = sources.some((r) => r.decision === 'approved');
        return {
          imageId: output.imageId,
          externalReferenceIds: output.externalReferenceIds,
          uploadedReferenceIds: output.uploadedReferenceIds,
          status,
          creditLines: imageCredits({ rights }),
          rights,
          explanation: sources.length
            ? `Based on ${sources.length} external photo${sources.length > 1 ? 's' : ''} from ${[...new Set(sources.map((r) => r.sourceDomain))].join(', ')}.${
                approved ? ' You confirmed that you have the right to use at least one of them.' : ''
              }${output.uploadedReferenceIds.length ? ` Also based on photos you uploaded. ${uploadText}` : ''}`
            : output.uploadedReferenceIds.length
              ? `Based only on photos you uploaded. ${uploadText}`
              : 'Made without reference photos.',
        };
      });
      workflow.copyrightReport = {
        references: used.map((r) => r.assessment).filter(Boolean),
        images,
        uploads,
        notice: COPYRIGHT_NOTICE,
        createdAt: new Date().toISOString(),
      };
      return workflow.copyrightReport;
    },
  },
];
