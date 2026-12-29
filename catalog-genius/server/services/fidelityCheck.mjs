/**
 * The rules of studio step 5: what a check result means, whether the image goes back to
 * step 4, and which attempt is shown. Pure functions, with no model calls or storage.
 */
export const CORRECTION_ATTRIBUTES = ['identity', 'shape', 'colour', 'material', 'branding', 'text', 'defect', 'quality'];

const REVIEW_BELOW = 80;
const CORRECT_BELOW = 70;
const SCORES = {
  shape: 'shapeConsistency',
  colour: 'colorConsistency',
  branding: 'brandingConsistency',
  text: 'textConsistency',
  material: 'materialConsistency',
};
const RANK = { passed: 2, needs_review: 1, failed: 0 };

/** How often one image may go back to step 4. 0 turns automatic correction off. */
export function getMaxCorrections(value = process.env.STUDIO_MAX_CORRECTIONS) {
  const limit = value === undefined || String(value).trim() === '' ? 2 : Math.floor(Number(value));
  return Number.isFinite(limit) ? Math.min(5, Math.max(0, limit)) : 2;
}

/** Combines the file checks with the visual review. `review` is null when it did not run. */
export function judgeImage({ fileIssues = [], blank = false, review = null, hasReferences = false }) {
  const reviewed = Boolean(review) && !review.failed;
  const compared = reviewed && hasReferences;
  const differences = review?.detectedDifferences || [];
  const anomalies = (reviewed && review.anomalies) || [];
  const wrongProduct = reviewed && review.sameProduct === false;
  const scores = compared ? Object.fromEntries(Object.entries(SCORES).map(([k, field]) => [k, review[field]])) : null;
  const low = Object.entries(scores || {}).filter(([, score]) => score < REVIEW_BELOW);
  const quality = reviewed && Number.isFinite(review.visualQuality) ? review.visualQuality : null;

  const corrections = blank
    ? [{ attribute: 'quality', problem: 'The image is blank.', instruction: 'Show the whole product, sharp and well lit.', severity: 'major' }]
    : reviewed
      ? [...(review.corrections || [])]
      : [];
  // A very low score always leads to an instruction, even if the review did not write one.
  for (const [attribute, score] of low) {
    if (score >= CORRECT_BELOW) continue;
    const existing = corrections.find((c) => c.attribute === attribute);
    if (existing) existing.severity = 'major';
    else {
      corrections.push({
        attribute,
        problem: `The ${attribute} does not match the reference photos.`,
        instruction: `Match the ${attribute} in the reference photos exactly.`,
        severity: 'major',
      });
    }
  }
  if (wrongProduct && !corrections.some((c) => c.attribute === 'identity')) {
    corrections.unshift({
      attribute: 'identity',
      problem: 'The image shows a different product.',
      instruction: 'Show exactly the product in the seller’s details and reference photos.',
      severity: 'major',
    });
  }

  const wrongAttributes = corrections.filter((c) => Object.hasOwn(SCORES, c.attribute));
  const poorQuality = blank || (quality !== null && quality < REVIEW_BELOW) || corrections.some((c) => c.attribute === 'quality');
  const check = (id, ran, bad, detail) => ({ id, status: !ran ? 'not_checked' : bad ? 'attention' : 'passed', detail });
  const noReview = blank ? 'Not checked, because the image is blank.' : 'The visual check could not run.';
  const checks = [
    check('identity', wrongProduct || compared, wrongProduct,
      wrongProduct ? 'It looks like a different product.'
        : compared ? 'It shows the same product as the reference photos.'
          : reviewed ? 'A reference photo is needed to confirm this.' : noReview),
    check('attributes', reviewed, low.length > 0 || wrongAttributes.length > 0,
      !reviewed ? noReview
        : low.length || wrongAttributes.length
          ? `Check the ${[...new Set([...low.map(([k]) => k), ...wrongAttributes.map((c) => c.attribute)])].join(', ')}.`
          : compared ? 'Shape, colour, material, logo and text are consistent.' : 'Nothing contradicts the details you gave.'),
    check('defects', reviewed, anomalies.length > 0,
      !reviewed ? noReview : anomalies.length ? anomalies.join(' ') : 'No visible defects were found.'),
    check('references', compared, differences.length > 0,
      compared ? (differences.length ? differences.join(' ') : 'No differences from the reference photos were found.')
        : reviewed || !review ? 'There was no comparison with a reference photo.' : noReview),
    check('quality', reviewed || blank || fileIssues.length > 0, poorQuality || fileIssues.length > 0,
      blank ? 'The image looks blank.' : fileIssues.length ? fileIssues.join(' ') : !reviewed ? noReview : poorQuality ? 'The picture quality could be better.' : 'Sharp, well lit and the right size.'),
  ];

  const issues = [
    ...new Set([
      ...fileIssues,
      ...(blank ? ['The image looks blank.'] : []),
      ...differences,
      ...anomalies,
      // Say why, when nothing above already does.
      ...(differences.length + anomalies.length ? [] : corrections.filter(() => !blank).map((c) => c.problem)),
    ]),
  ];
  const needsReview = issues.length > 0 || !compared || review.requiresManualReview || checks.some((c) => c.status === 'attention');
  return {
    status: blank || wrongProduct ? 'failed' : needsReview ? 'needs_review' : 'passed',
    issues,
    checks,
    consistencyChecked: compared,
    scores,
    corrections: corrections.sort((a, b) => (a.severity === 'major' ? 0 : 1) - (b.severity === 'major' ? 0 : 1)).slice(0, 6),
    needsCorrection: corrections.some((c) => c.severity === 'major'),
    // An image of the wrong product is not worth editing.
    startFresh: blank || wrongProduct,
  };
}

/** The best checked attempt. The earlier one wins a tie, and one whose check could not run never replaces a checked one. */
export function pickBestAttempt(attempts) {
  const known = (v) => v.status === 'failed' || v.checks.some((c) => c.id === 'defects' && c.status !== 'not_checked');
  const value = ({ validation: v }) => [
    known(v) ? 1 : 0,
    RANK[v.status],
    v.needsCorrection ? 0 : 1,
    -v.corrections.filter((c) => c.severity === 'major').length,
    v.scores ? Math.min(...Object.values(v.scores)) : 0,
    -v.issues.length,
  ];
  return attempts
    .filter((a) => a.validation)
    .reduce((best, next) => {
      if (!best) return next;
      const [a, b] = [value(best), value(next)];
      const i = a.findIndex((n, index) => n !== b[index]);
      return i >= 0 && b[i] > a[i] ? next : best;
    }, null);
}

/** Turns corrections into the prompt for step 4. They come first, so a length limit never cuts them. */
export function buildCorrectionPrompt({ prompt, corrections, startFresh, maxLength = 2400 }) {
  const lines = corrections.map((c) => `- ${c.attribute}: ${c.instruction} (Seen: ${c.problem})`);
  return [
    startFresh
      ? 'An earlier attempt was wrong. Make a new photo and avoid these mistakes:'
      : 'Correct only these faults in the photo and keep everything else unchanged:',
    ...lines,
    startFresh ? 'The photo to make:' : 'The photo was made from these instructions:',
    prompt,
  ]
    .join('\n')
    .slice(0, maxLength);
}
