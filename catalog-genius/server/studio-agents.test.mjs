import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { createWorkflowRecord, runWorkflow } from './agents/workflowOrchestrator.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import { AGENT_TOOLS, connectAgent } from './mcp/agentServer.mjs';
import { buildCorrectionPrompt, getMaxCorrections, judgeImage, pickBestAttempt } from './services/fidelityCheck.mjs';
import { createSerpApiImageSearch, parseSerpApiImages } from './services/serpApiImages.mjs';
import { compactImage, differenceHash, enhanceImage, hashDistance, inspectImage } from './services/imageProcessing.mjs';
import { assessReference, isReferenceEligible, parseCreativeCommons, readPageLicence } from './services/licensing.mjs';
import { buildReferenceQueries, classifySource } from './services/references.mjs';
import { storeStudioImage } from './services/studioGeneration.mjs';
import { createSqliteWorkflowStore, purgeSearchResults } from './services/workflowStore.mjs';
import { picture } from './testing/outsideWorld.mjs';

const INFO = {
  name: 'Aero X1', brand: 'Acme', category: 'Shoes', model: '', description: '', colour: 'blue', variant: '', material: '', dimensions: '', specifications: '',
};
const REF = { id: 'ref_1', title: 'Shoe', sourceUrl: 'https://a.example/p', sourceDomain: 'a.example', sourceType: 'other' };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });

function setup({ geminiService = {}, imageSearch, settings = {}, services = {} } = {}) {
  const db = createDatabase(':memory:', { seedProducts: false });
  db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)').run(
    'admin', hashPassword('password123'), 'Admin', 'admin', new Date().toISOString()
  );
  const workflowStore = createSqliteWorkflowStore(db);
  const workflow = createWorkflowRecord({
    id: 'wf_1', ownerUserId: 1, sessionId: 's1', productId: null, productInfo: INFO, instructions: 'Plain background',
    settings: { views: ['front'], aspectRatio: '1:1', language: 'en', findReferences: false, uncertainPolicy: 'skip', enhance: false, ...settings },
    intendedUse: { commercial: true, modification: true, redistribution: true },
  });
  const images = new Map();
  return {
    workflow,
    workflowStore,
    user: { id: 1, role: 'admin' },
    services: {
      workflowStore,
      network: {},
      retryBaseMs: 1,
      imageSearch: imageSearch || { isConfigured: () => false },
      generateListing: async () => ({ generatedTitle: 'Aero X1', model: 'test' }),
      geminiService: { cancelRequest: () => true, reviewProductFidelity: async () => null, ...geminiService },
      mediaStorage: {
        saveImage: async ({ buffer, mimeType }) => {
          const mediaId = `m${images.size + 1}`;
          images.set(mediaId, { buffer, mimeType });
          return { mediaId, storagePath: mediaId, publicUrl: `/api/studio/media/${mediaId}`, mimeType, byteSize: buffer.length };
        },
        readImage: async ({ mediaId }) => images.get(mediaId),
      },
      studioStore: {
        records: new Map(),
        listReferences: async () => [],
        async addImage(image) {
          this.records.set(image.id, image);
          return image;
        },
        async getImage(id) {
          return this.records.get(id) || null;
        },
      },
      ...services,
    },
  };
}

const openRun = (t) => ({ workflow: t.workflow, services: t.services, user: t.user, cache: { uploaded: null, external: new Map(), outputs: new Map() }, warn() {} });

describe('SerpApi image search', () => {
  const page = { search_metadata: { status: 'Success' }, images_results: [{ title: 'A', link: 'https://a.example/p', source: 'A Example', thumbnail: 'https://t.example/a', original: 'https://a.example/a.jpg', original_width: 900, original_height: 700 }, { title: 'No image' }] };

  it('asks for Google Images, reads results and reuses them for a short time', async () => {
    const calls = [];
    let time = 0;
    const search = createSerpApiImageSearch({ cache: new Map(), getApiKey: () => 'k', now: () => time, fetchImpl: async (url, init) => (calls.push({ url, init }), json(page)) });
    const first = await search.search({ query: ' Aero  X1 ' });
    assert.equal(first.results.length, 1);
    assert.deepEqual([first.results[0].width, first.results[0].height, first.results[0].sourceUrl], [900, 700, 'https://a.example/p']);
    const asked = new URL(calls[0].url).searchParams;
    assert.deepEqual([asked.get('engine'), asked.get('api_key'), asked.get('licenses')], ['google_images', 'k', null]);
    assert.equal((await search.search({ query: 'aero x1' })).cached, true);
    time = 11 * 60_000;
    assert.equal((await search.search({ query: 'aero x1' })).cached, false);
    assert.equal(calls.length, 2);
    await search.search({ query: 'aero x1', freeToUse: true });
    assert.equal(new URL(calls[2].url).searchParams.get('licenses'), 'fmc', 'a filtered search is not answered from the unfiltered one');
    assert.deepEqual(parseSerpApiImages({}), []);
  });

  it('retries an outage but not a limit, and never shows the key', async () => {
    const run = (fetchImpl, extra) => createSerpApiImageSearch({ cache: new Map(), getApiKey: () => 'secret-key', retryBaseMs: 1, fetchImpl, ...extra });
    let n = 0;
    await run(async () => (++n < 2 ? json({ error: 'Server error' }, 503) : json(page))).search({ query: 'a' });
    assert.equal(n, 2);
    for (const [error, status, code] of [
      ['Your account has run out of searches.', 429, 'SERPAPI_QUOTA_EXHAUSTED'],
      ['You are exceeding your hourly throughput limit.', 429, 'SERPAPI_RATE_LIMITED'],
      ['Invalid API key.', 401, 'SERPAPI_AUTH_ERROR'],
    ]) {
      n = 0;
      await assert.rejects(run(async () => (n++, json({ error }, status))).search({ query: 'a' }), { code });
      assert.equal(n, 1);
    }
    const none = json({ search_metadata: { status: 'Success' }, error: "Google hasn't returned any results for this query." });
    assert.deepEqual((await run(async () => none).search({ query: 'a' })).results, []);
    const broken = async (url) => { throw new Error(`failed ${url}`); };
    await assert.rejects(run(broken).search({ query: 'a' }), (err) => err.code === 'SERPAPI_NETWORK_ERROR' && !err.message.includes('secret-key'));
    const hang = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    const keepAlive = setTimeout(() => {}, 5000); // Timeout signals do not keep Node running by themselves.
    await assert.rejects(run(hang, { timeoutMs: 5 }).search({ query: 'a' }), { code: 'SERPAPI_TIMEOUT' });
    clearTimeout(keepAlive);
    await assert.rejects(createSerpApiImageSearch({ getApiKey: () => '' }).search({ query: 'a' }), { code: 'SERPAPI_NOT_CONFIGURED' });
  });
});

describe('Reference sources and licences', () => {
  it('builds searches only from what the seller typed', () => {
    const queries = buildReferenceQueries(INFO).map((q) => q.query);
    assert.equal(queries[0], 'Acme Aero X1 blue product photo');
    assert.deepEqual(buildReferenceQueries({ name: '' }), []);
  });

  it('recognises brand, retailer and stock sites, and is not fooled by lookalikes', () => {
    assert.equal(classifySource('https://www.acme.co.in/x', 'Acme').type, 'official_brand');
    assert.equal(classifySource('https://acme.fake-shop.com/x', 'Acme').type, 'other');
    assert.equal(classifySource('https://www.flipkart.com/x', 'Acme').type, 'retailer');
    assert.equal(classifySource('https://stock.adobe.com/x').type, 'paid_stock');
  });

  it('classifies licences for the intended use', () => {
    const status = (evidence, ref = REF) => {
      const base = { scope: 'image', licence: null, licenceUrl: null, notice: null, credit: null, ambiguous: false, evidenceUrl: ref.sourceUrl, error: null };
      return assessReference(ref, { ...base, ...evidence }).status;
    };
    const cc = (path) => parseCreativeCommons(`https://creativecommons.org/${path}`);
    assert.equal(status({ licence: cc('publicdomain/zero/1.0/') }), 'PERMITTED');
    assert.equal(status({ licence: cc('licenses/by/4.0/') }), 'ATTRIBUTION_REQUIRED');
    assert.equal(status({ licence: cc('licenses/by-nc/4.0/') }), 'RESTRICTED');
    assert.equal(status({ licence: cc('licenses/by-nd/4.0/') }), 'RESTRICTED');
    assert.equal(status({ scope: 'page', licence: cc('licenses/by/4.0/') }), 'REVIEW_REQUIRED', 'a licence somewhere on the page may not cover the photo');
    assert.equal(status({ scope: 'page' }), 'UNKNOWN');
    assert.equal(status({ scope: 'none', error: 'HTTP 403' }), 'UNKNOWN');
    assert.equal(status({ scope: 'page' }, { ...REF, sourceType: 'official_brand' }), 'REVIEW_REQUIRED', 'official is not the same as permitted');
    assert.equal(parseCreativeCommons('https://example.com/licenses/by/4.0'), null);
    const mixed = readPageLicence(
      '<a href="https://creativecommons.org/licenses/by/4.0/">a</a><a href="https://creativecommons.org/licenses/by-nc/4.0/">b</a>',
      'https://a.example/p', 'https://a.example/a.jpg'
    );
    assert.equal(status(mixed), 'REVIEW_REQUIRED');
  });

  it('lets an approval cover unclear photos only', () => {
    const eligible = (status, decision = null) => isReferenceEligible({ decision, assessment: { status } });
    assert.equal(eligible('PERMITTED'), true);
    assert.equal(eligible('PERMITTED', 'rejected'), false);
    assert.equal(eligible('UNKNOWN'), false);
    assert.equal(eligible('UNKNOWN', 'approved'), true);
    assert.equal(eligible('RESTRICTED', 'approved'), false);
    assert.equal(isReferenceEligible({ decision: 'approved', assessment: null }), false);
  });
});

describe('Image processing', () => {
  it('matches copies, limits adjustments and spots a blank image', async () => {
    const [a, small, b] = await Promise.all([picture(1), picture(1, { width: 300, height: 300 }), picture(2)]);
    const [ha, hs, hb] = await Promise.all([a, small, b].map(differenceHash));
    assert.ok(hashDistance(ha, hs) <= 5);
    assert.ok(hashDistance(ha, hb) > 10);
    assert.equal(await enhanceImage(a, { brightness: 100, contrast: 100, saturation: 100 }), null);
    const enhanced = await enhanceImage(small, { brightness: 300, contrast: 100, saturation: 100 });
    assert.ok(enhanced.changes.includes('Brightness 112%'));
    assert.equal((await inspectImage(enhanced.buffer)).width, 600, 'enlarged at most twice');
    assert.equal((await inspectImage(a)).blank, false);
  });
});

describe('Storing generated images', () => {
  const noisyPng = () => {
    // Smooth colour with fine grain, like a real render: PNG handles that badly.
    const side = 600;
    const px = Buffer.alloc(side * side * 3);
    let seed = 1;
    for (let i = 0; i < px.length; i++) {
      seed = (seed * 48271) % 2147483647;
      px[i] = 120 + (Math.floor(i / 3 / side) / side) * 80 + (seed % 9);
    }
    return sharp(px, { raw: { width: side, height: side, channels: 3 } }).png().toBuffer();
  };
  const save = async (mode, buffer) => {
    const calls = [];
    const mediaStorage = {
      getCapabilities: () => ({ mode }),
      saveImage: async (input) => {
        calls.push(input);
        return { mediaId: 'gen-1', storagePath: 'x', publicUrl: '/x', mimeType: input.mimeType, byteSize: input.buffer.length };
      },
    };
    const store = { addImage: async (record) => record };
    await storeStudioImage({ store, mediaStorage, buffer, mimeType: 'image/png', record: { viewType: 'front' } });
    return calls[0];
  };

  it('keeps full size but uses less space in Redis, and leaves other storage alone', async () => {
    const png = await noisyPng();
    const redis = await save('vercel-kv', png);
    assert.equal(redis.mimeType, 'image/jpeg');
    assert.equal(redis.fileName, 'front.jpg');
    assert.ok(redis.buffer.length < png.length);
    assert.equal((await inspectImage(redis.buffer)).width, 600);
    assert.equal((await save('local-fs', png)).buffer, png);
  });

  it('keeps transparency, and stores unreadable data unchanged', async () => {
    const clear = await sharp(await noisyPng()).ensureAlpha(0.5).png().toBuffer();
    assert.equal((await compactImage(clear)).mimeType, 'image/webp');
    const junk = Buffer.from('not an image');
    assert.equal((await save('vercel-kv', junk)).buffer, junk);
  });
});

describe('MCP agent servers', () => {
  it('gives each agent only its own tools, all fully described', async () => {
    const t = setup();
    const [studio, copyright] = await Promise.all([connectAgent('studio', openRun(t)), connectAgent('copyright', openRun(t))]);
    try {
      const names = async (agent) => (await agent.listTools()).map((tool) => tool.name);
      const wanted = {
        studio: ['analyze_product_context', 'search_product_references', 'rank_reference_images', 'analyze_reference_image', 'construct_generation_prompt', 'generate_product_images', 'enhance_product_images', 'validate_generated_images', 'get_generation_status', 'update_product_record'],
        copyright: ['assess_image_licensing', 'inspect_source_licence', 'check_attribution_requirements', 'evaluate_commercial_use', 'get_copyright_report'],
      };
      const shared = ['get_product_context', 'get_reference_metadata', 'get_workflow_status'];
      for (const [role, agent] of [['studio', studio], ['copyright', copyright]]) {
        const listed = await names(agent);
        for (const name of [...wanted[role], ...shared]) assert.ok(listed.includes(name), `${role}: ${name}`);
      }
      for (const forbidden of ['update_product_record', 'generate_product_images', 'search_product_references']) {
        await assert.rejects(copyright.call(forbidden), { code: 'MCP_ERROR' });
      }
      await assert.rejects(studio.call('assess_image_licensing', { referenceId: 'x' }), { code: 'MCP_ERROR' });
      for (const tool of await studio.listTools()) {
        assert.ok(tool.description && tool.outputSchema && tool.annotations, tool.name);
        assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
      }
      assert.equal(Object.keys(AGENT_TOOLS).length, 2);
      assert.deepEqual((await studio.call('get_product_context')).product, INFO);
    } finally {
      await Promise.all([studio.close(), copyright.close()]);
    }
  });

  it('rejects bad input, other workflows, unapproved saves and hides internal errors', async () => {
    const t = setup({ services: { generateListing: async () => { throw new Error('secret db path'); } } });
    const studio = await connectAgent('studio', openRun(t));
    try {
      await assert.rejects(studio.call('generate_product_images', { planIndex: 'x' }), { code: 'INVALID_TOOL_INPUT' });
      await assert.rejects(studio.call('get_workflow_status', { workflowId: 'wf_other' }), { code: 'WRONG_WORKFLOW' });
      await assert.rejects(studio.call('update_product_record', { productId: null, imageIds: ['m1'], applyListing: false }), { code: 'APPROVAL_REQUIRED' });
      await assert.rejects(studio.call('generate_listing_copy'), (err) => !err.message.includes('secret'));
    } finally {
      await studio.close();
    }
  });
});

const REVIEW = {
  shapeConsistency: 95, colorConsistency: 95, brandingConsistency: 95, textConsistency: 95, materialConsistency: 95,
  detectedDifferences: [], requiresManualReview: false, sameProduct: true, anomalies: [], visualQuality: 90, corrections: [], explanation: 'ok',
};
const FIX = { attribute: 'colour', problem: 'The shoe is red.', instruction: 'Make the shoe blue.', severity: 'major' };

describe('Image check rules', () => {
  const judge = (review, extra = {}) => judgeImage({ review: review && { ...REVIEW, ...review }, hasReferences: true, ...extra });
  const statuses = (v) => Object.fromEntries(v.checks.map((c) => [c.id, c.status]));

  it('reports the five checks and decides what goes back', () => {
    const good = judge({});
    assert.equal(good.status, 'passed');
    assert.ok(good.checks.every((c) => c.status === 'passed'));
    assert.equal(good.needsCorrection, false);

    const wrong = judge({ sameProduct: false });
    assert.equal(wrong.status, 'failed');
    assert.equal(wrong.startFresh, true);
    assert.equal(wrong.corrections[0].attribute, 'identity');

    const low = judge({ shapeConsistency: 60, brandingConsistency: 75 });
    assert.deepEqual(low.corrections.map((c) => c.attribute), ['shape'], 'only a very low score is sent back');
    assert.equal(statuses(low).attributes, 'attention');
    assert.equal(low.needsCorrection, true);

    const minor = judge({ anomalies: ['A lace is bent.'], corrections: [{ ...FIX, attribute: 'defect', severity: 'minor' }] });
    assert.equal(minor.status, 'needs_review');
    assert.equal(minor.needsCorrection, false);
    assert.equal(statuses(minor).defects, 'attention');
  });

  it('never claims a check that did not happen', () => {
    const noReference = judge({}, { hasReferences: false });
    assert.equal(noReference.status, 'needs_review');
    assert.equal(noReference.scores, null);
    assert.equal(statuses(noReference).identity, 'not_checked');
    assert.equal(statuses(noReference).references, 'not_checked');
    assert.equal(statuses(noReference).defects, 'passed');
    const broken = judge({ failed: true, shapeConsistency: 0, detectedDifferences: ['Automated fidelity comparison failed: down'] });
    assert.equal(broken.needsCorrection, false, 'an outage is not a mismatch');
    assert.equal(broken.status, 'needs_review');
    assert.ok(broken.checks.filter((c) => c.id !== 'quality').every((c) => c.status === 'not_checked'));
    assert.equal(judge(null, { blank: true }).status, 'failed');
  });

  it('keeps the best attempt and reads the limit safely', () => {
    const mismatch = { imageId: 'a', validation: judge({ corrections: [{ ...FIX }] }) };
    const unchecked = { imageId: 'b', validation: judge({ failed: true }) };
    const good = { imageId: 'c', validation: judge({}) };
    assert.equal(pickBestAttempt([mismatch, unchecked]).imageId, 'a');
    assert.equal(pickBestAttempt([mismatch, good, { ...good, imageId: 'd' }]).imageId, 'c');
    assert.equal(pickBestAttempt([{ imageId: 'x', validation: null }]), null);
    assert.deepEqual(['', '0', '9', '-1', 'x', '3'].map((v) => getMaxCorrections(v)), [2, 0, 5, 0, 2, 3]);
    const prompt = buildCorrectionPrompt({ prompt: 'p'.repeat(5000), corrections: [FIX], startFresh: false });
    assert.ok(prompt.includes('Make the shoe blue.') && prompt.length <= 2400);
  });
});

describe('Workflow orchestrator', () => {
  const start = async (t, options = {}) => {
    await t.workflowStore.create(t.workflow);
    return runWorkflow({ workflowId: 'wf_1', services: t.services, user: t.user, ...options });
  };
  const goodImage = async () => ({ model: 'test-image', images: [{ buffer: await picture(1), mimeType: 'image/jpeg' }] });

  it('retries a rate-limited tool call, and stops at once when the quota is used up', async () => {
    let calls = 0;
    const flaky = setup({ geminiService: { generateStudioImage: async () => {
      if (++calls < 3) throw Object.assign(new Error('slow down'), { statusCode: 429, code: 'RATE_LIMITED' });
      return goodImage();
    } } });
    assert.equal((await start(flaky)).status, 'completed');
    assert.equal(calls, 3);

    calls = 0;
    const empty = setup({ settings: { views: ['front', 'side'] }, geminiService: { generateStudioImage: async () => {
      calls += 1;
      throw Object.assign(new Error('Quota used up.'), { statusCode: 429, code: 'QUOTA_EXHAUSTED' });
    } } });
    const failed = await start(empty);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'Quota used up.');
    assert.equal(calls, 1);
  });

  it('gives up on a tool that hangs and tells the image provider to stop', async () => {
    const cancelled = [];
    const t = setup({ geminiService: { cancelRequest: (id) => cancelled.push(id), generateStudioImage: () => new Promise(() => {}) } });
    const result = await start(t, { toolTime: { generate_product_images: [50, 0] } });
    assert.equal(result.status, 'failed');
    assert.match(result.error, /longer than/);
    assert.equal(cancelled.length, 1);
  });

  it('stops before the time limit, saves, and carries on in the next run', async () => {
    let calls = 0;
    const t = setup({ settings: { views: ['front', 'side'] }, geminiService: { generateStudioImage: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 400));
      return goodImage();
    } } });
    const first = await start(t, { budgetMs: 6500, toolTime: { generate_product_images: [6500, 6200] } });
    assert.equal(first.status, 'interrupted');
    assert.equal(first.outputs.length, 1);
    const second = await runWorkflow({ workflowId: 'wf_1', services: t.services, user: t.user });
    assert.equal(second.status, 'completed');
    assert.equal(calls, 2, 'the first image is not made again');
  });

  it('resumes a correction without repeating images or passing the limit', async () => {
    let images = 0;
    let reviews = 0;
    const t = setup({ services: { maxCorrections: 2 }, geminiService: {
      generateStudioImage: async () => {
        images += 1;
        await new Promise((r) => setTimeout(r, 400));
        return goodImage();
      },
      reviewProductFidelity: async () => {
        reviews += 1;
        return { ...REVIEW, corrections: [{ ...FIX }] };
      },
    } });
    const first = await start(t, { budgetMs: 6500, toolTime: { generate_product_images: [6500, 6200] } });
    assert.equal(first.status, 'interrupted');
    assert.equal(images, 1);
    const second = await runWorkflow({ workflowId: 'wf_1', services: t.services, user: t.user });
    assert.equal(second.status, 'completed');
    assert.equal(images, 3);
    assert.equal(reviews, 3);
    assert.equal(second.outputs.filter((o) => !o.supersededBy).length, 1);
  });

  it('honours a cancel request saved by another server', async () => {
    const t = setup({ settings: { views: ['front', 'side'] }, geminiService: { generateStudioImage: async () => {
      await t.workflowStore.update('wf_1', (w) => { w.cancelRequested = true; });
      return goodImage();
    } } });
    const result = await start(t);
    assert.equal(result.status, 'cancelled');
    assert.equal(result.outputs.length, 1);
  });

  it('stops quietly when another run has taken over', async () => {
    const t = setup({ geminiService: { generateStudioImage: async () => {
      await t.workflowStore.update('wf_1', (w) => { w.lease.runId = 'someone-else'; });
      return goodImage();
    } } });
    await start(t);
    assert.equal((await t.workflowStore.get('wf_1')).lease.runId, 'someone-else');
  });

  it('drops expired search results and searches again when they are still needed', async () => {
    const t = setup();
    const { workflow } = t;
    workflow.references = [
      { ...REF, usedInGeneration: true, title: 'x', thumbnailUrl: 'https://t', assessment: { status: 'PERMITTED' } },
      { ...REF, id: 'ref_2', usedInGeneration: false },
    ];
    workflow.stages.slice(0, 4).forEach((s) => { s.status = 'done'; });
    workflow.status = 'awaiting_review';
    purgeSearchResults(workflow);
    assert.deepEqual(workflow.references, []);
    assert.deepEqual(workflow.usedSources.map((r) => r.id), ['ref_1']);
    assert.equal('thumbnailUrl' in workflow.usedSources[0], false);
    assert.equal(workflow.status, 'interrupted');
    assert.deepEqual(workflow.stages.slice(0, 4).map((s) => s.status), ['done', 'pending', 'pending', 'pending']);
  });
});
