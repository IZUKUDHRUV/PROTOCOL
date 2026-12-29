import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import { resetStudioRateLimitsForTest } from './studioSecurity.mjs';
import { clearSearchCacheForTest } from './services/serpApiImages.mjs';
import { installWorld, picture } from './testing/outsideWorld.mjs';

const ENV = {
  GEMINI_API_KEY: 'test-gemini-key',
  SERPAPI_API_KEY: 'test-serpapi-key',
  ADMIN_USERNAME: 'owner_admin',
  ADMIN_PASSWORD: 'password123',
};
const PRODUCT = { name: 'Aero X1', brand: 'Acme', category: 'Running shoes', description: 'Light running shoe.', colour: 'blue' };
const saved = {};
let world;
let mediaDir;

before(async () => {
  mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-workflow-'));
  for (const [key, value] of Object.entries({ ...ENV, STUDIO_MEDIA_DIR: mediaDir })) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  world = installWorld();
});
after(async () => {
  world.restore();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(mediaDir, { recursive: true, force: true });
});

const listen = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
};

const BACKENDS = {
  'local SQLite backend': async () => {
    const db = createDatabase(':memory:', { seedProducts: false });
    for (const name of ['owner_admin', 'other_admin']) {
      db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)').run(
        name, hashPassword('password123'), name, 'admin', new Date().toISOString()
      );
    }
    return { server: await listen(createRequestHandler(db)), toUrl: (p) => p, login: ['owner_admin', 'other_admin'] };
  },
  'Vercel backend': async () => ({
    server: await listen(vercelHandler),
    toUrl: (p) => `/api/index?route=${p.replace('/api/', '').replace('?', '&')}`,
    login: ['owner_admin', 'other_admin'],
    useAdmin: (name) => {
      process.env.ADMIN_USERNAME = name; // Each configured admin is created on the next request.
    },
  }),
};

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`AI Studio workflow on the ${label}`, () => {
    let backend;
    let owner;
    let other;

    function client(token) {
      const call = async (p, { method = 'GET', body } = {}) =>
        fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(p)}`, {
          method,
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      const api = async (p, options) => {
        const res = await call(p, options);
        return { status: res.status, data: await res.json(), headers: res.headers };
      };
      return {
        call,
        api,
        async create(input = {}) {
          const { status, data } = await api('/api/studio/workflows', { method: 'POST', body: { productInfo: PRODUCT, instructions: 'Clean studio look', ...input } });
          assert.equal(status, 201, JSON.stringify(data));
          return data.workflow;
        },
        async run(id) {
          const res = await call(`/api/studio/workflows/${id}/run`, { method: 'POST' });
          if (!res.headers.get('content-type').includes('event-stream')) return { status: res.status, data: await res.json(), updates: [] };
          const events = (await res.text()).split('\n\n').filter((e) => e.startsWith('event:')).map((e) => {
            const [event, data] = e.split('\n');
            return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
          });
          const updates = events.filter((e) => e.event === 'workflow').map((e) => e.data);
          return { status: res.status, updates, workflow: updates.at(-1), end: events.at(-1) };
        },
        get: async (id) => (await api(`/api/studio/workflows/${id}`)).data.workflow,
        post: (id, action, body = {}) => api(`/api/studio/workflows/${id}/${action}`, { method: 'POST', body }),
      };
    }

    before(async () => {
      backend = await start();
      const tokens = [];
      for (const username of backend.login) {
        backend.useAdmin?.(username);
        const { status, data } = await client().api('/api/auth/login', { method: 'POST', body: { username, password: 'password123' } });
        assert.equal(status, 200, JSON.stringify(data));
        tokens.push(data.token);
      }
      [owner, other] = tokens.map(client);
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));
    beforeEach(() => {
      world.reset();
      resetStudioRateLimitsForTest();
      clearSearchCacheForTest();
    });

    const stage = (workflow, id) => workflow.stages.find((s) => s.id === id);

    it('runs every stage, uses only allowed photos and keeps their sources', async () => {
      const { id, status } = await owner.create();
      assert.equal(status, 'queued');
      const { workflow, updates, end } = await owner.run(id);
      assert.equal(end.data.status, 'completed', JSON.stringify(workflow.stages));
      assert.deepEqual(workflow.stages.map((s) => s.status), Array(9).fill('done'));
      assert.ok(updates.some((u) => stage(u, 'generate_images').status === 'running'), 'progress is streamed as it happens');

      assert.equal(world.calls.search[0].url.searchParams.get('api_key'), 'test-serpapi-key');
      const byDomain = Object.fromEntries(workflow.references.map((r) => [r.sourceDomain, r]));
      assert.equal(byDomain['blog.example.org'], undefined, 'the copy of the official photo is removed');
      assert.equal(byDomain['acme.com'].sourceType, 'official_brand');
      assert.equal(byDomain['acme.com'].assessment.status, 'REVIEW_REQUIRED');
      assert.equal(byDomain['photos.example.net'].assessment.status, 'ATTRIBUTION_REQUIRED');
      assert.equal(byDomain['pexels.com'].assessment.status, 'PERMITTED');
      assert.equal(byDomain['shutterstock.com'].assessment.status, 'RESTRICTED');
      assert.equal(byDomain['forum.example.com'].assessment.status, 'UNKNOWN');
      assert.deepEqual(workflow.references.filter((r) => r.usedInGeneration).map((r) => r.sourceDomain).sort(), ['pexels.com', 'photos.example.net']);
      for (const blocked of ['image.shutterstock.com', 'forum.example.com/aero-x1.jpg', 'cdn.acme.com']) {
        assert.ok(!world.calls.fetched.some((u) => u.includes(blocked)), `${blocked} is never downloaded`);
      }

      const originals = workflow.outputs.filter((o) => o.kind === 'generated');
      const enhanced = workflow.outputs.filter((o) => o.kind === 'enhanced');
      assert.equal(originals.length, 2);
      assert.equal(enhanced.length, 2);
      assert.equal(enhanced[0].parentImageId, originals[0].imageId);
      assert.equal(enhanced[0].validation.status, 'passed');
      assert.ok(workflow.warnings.some((w) => w.includes('Asha Rao')), 'the credit line is shown');
      assert.ok(workflow.copyrightReport.images.every((i) => i.status === 'ATTRIBUTION_REQUIRED'));
      assert.equal((await owner.call(enhanced[0].url)).status, 200);
      assert.equal(JSON.stringify(updates).includes('test-serpapi-key'), false);

      const second = await owner.run(id);
      assert.equal(second.status, 409, 'a finished workflow does not run again');
    });

    it('saves approved images to one draft, never publishes, and drops unused search results', async () => {
      const { id } = await owner.create();
      const { workflow } = await owner.run(id);
      const image = workflow.outputs.find((o) => o.kind === 'enhanced');
      assert.equal((await owner.post(id, 'approve', { imageIds: ['nope'] })).status, 400);
      const first = await owner.post(id, 'approve', { imageIds: [image.imageId], applyListing: true });
      assert.equal(first.status, 200, JSON.stringify(first.data));
      assert.equal(first.data.created, true);
      assert.equal(first.data.product.isPublished, false);
      assert.equal(first.data.product.stockQty, 0);
      assert.deepEqual(first.data.product.authenticity.signals, [], 'the admin screens need a complete record');
      assert.equal(first.data.product.authenticity.status, 'Needs review');
      assert.equal(first.data.product.images[0].provenance.sources.length, 2);
      const again = await owner.post(id, 'approve', { imageIds: [image.imageId], applyListing: true });
      assert.equal(again.data.created, false);
      assert.equal(again.data.product.id, first.data.product.id);
      assert.equal(again.data.product.images.length, 1);
      const after = await owner.get(id);
      assert.deepEqual(after.references, []);
      assert.equal(after.usedSources.length, 2);
      assert.equal(JSON.stringify(after.usedSources).includes('serpapi.com/searches'), false);
    });

    it('waits for a decision when asked to, and never lets a restricted photo through', async () => {
      world.results = ['unknown', 'restricted', 'noncommercial'];
      const { id } = await owner.create({ settings: { uncertainPolicy: 'ask', views: ['front'] } });
      const { workflow } = await owner.run(id);
      assert.equal(workflow.status, 'awaiting_review');
      assert.equal(world.calls.image.length, 0);
      const find = (domain) => workflow.references.find((r) => r.sourceDomain === domain);
      assert.equal(find('nc.example.net').assessment.status, 'RESTRICTED');
      const unknown = find('forum.example.com').id;
      assert.equal((await owner.run(id)).status, 409);
      assert.equal((await owner.post(id, 'references/review', { approvedIds: [unknown] })).data.code, 'RIGHTS_NOT_CONFIRMED');
      const bad = await owner.post(id, 'references/review', { approvedIds: [find('shutterstock.com').id], confirmRights: true });
      assert.equal(bad.data.code, 'NOT_REVIEWABLE');
      assert.equal((await owner.post(id, 'references/review', { approvedIds: [unknown], confirmRights: true })).status, 200);
      const done = (await owner.run(id)).workflow;
      assert.equal(done.status, 'completed');
      assert.deepEqual(done.usedSources.map((r) => r.sourceDomain), ['forum.example.com']);
      assert.equal(done.copyrightReport.images[0].status, 'UNKNOWN', 'approval does not change the finding');
    });

    it('continues without references when the search has no results, no quota or no key', async () => {
      const settings = { views: ['front'] };
      world.search = 'empty';
      let result = await owner.run((await owner.create({ settings })).id);
      assert.equal(result.workflow.status, 'completed');
      assert.equal(stage(result.workflow, 'check_licensing').status, 'skipped');

      world.search = 'quota';
      world.calls.search = [];
      clearSearchCacheForTest();
      result = await owner.run((await owner.create({ settings })).id);
      assert.equal(result.workflow.status, 'completed');
      assert.equal(stage(result.workflow, 'discover_references').status, 'failed');
      assert.equal(world.calls.search.length, 1, 'a used-up quota is not retried');
      assert.equal(result.workflow.outputs.at(-1).validation.status, 'needs_review');

      delete process.env.SERPAPI_API_KEY;
      try {
        result = await owner.run((await owner.create({ settings })).id);
      } finally {
        process.env.SERPAPI_API_KEY = ENV.SERPAPI_API_KEY;
      }
      assert.equal(stage(result.workflow, 'discover_references').status, 'skipped');
      assert.match(stage(result.workflow, 'discover_references').detail, /not set up/);
    });

    it('reports failed generation, then resumes without repeating finished work', async () => {
      world.images = 'fail';
      const { id } = await owner.create();
      const failed = (await owner.run(id)).workflow;
      assert.equal(failed.status, 'failed');
      assert.equal(stage(failed, 'generate_images').status, 'failed');
      assert.equal(failed.outputs.length, 0);
      const searches = world.calls.search.length;
      world.images = 'ok';
      const retried = (await owner.run(id)).workflow;
      assert.equal(retried.status, 'completed');
      assert.equal(world.calls.search.length, searches);

      world.failViews = 1;
      const partial = (await owner.run((await owner.create()).id)).workflow;
      assert.equal(partial.status, 'completed');
      assert.equal(partial.outputs.filter((o) => o.kind === 'generated').length, 1);
      assert.ok(partial.warnings.some((w) => w.includes('1 image could not be made')));
    });

    it('reports whether both keys are set, without showing them', async () => {
      const { data } = await client().api('/api/health');
      assert.equal(data.geminiConfigured, true);
      assert.equal(data.photoSearchConfigured, true);
      assert.ok(!JSON.stringify(data).includes('test-gemini-key'));
    });

    it('sends a mismatch back to generation and enhancement, then checks again', async () => {
      const fix = { attribute: 'colour', problem: 'The shoe is red.', instruction: 'Make the shoe blue.', severity: 'major' };
      world.reviews = [{ colorConsistency: 40, detectedDifferences: ['The shoe is red, not blue.'], corrections: [fix] }];
      const { workflow, updates } = await owner.run((await owner.create({ settings: { views: ['front'] } })).id);
      assert.equal(workflow.status, 'completed');
      assert.equal(world.calls.image.length, 2);
      assert.equal(world.calls.review.length, 2);
      assert.ok(JSON.stringify(world.calls.image[1]).includes('Make the shoe blue.'), 'the correction reaches the image model');
      const [first, firstEnhanced, second, secondEnhanced] = workflow.outputs;
      assert.equal(second.correctionOf, first.imageId);
      assert.equal(second.parentImageId, first.imageId, 'the un-enhanced image is the one corrected');
      assert.deepEqual(second.corrections, [fix]);
      assert.deepEqual(second.externalReferenceIds, first.externalReferenceIds, 'sources are kept');
      assert.equal(secondEnhanced.kind, 'enhanced');
      assert.equal(secondEnhanced.validation.status, 'passed');
      assert.equal(firstEnhanced.supersededBy, secondEnhanced.imageId);
      assert.ok(!secondEnhanced.supersededBy);
      assert.ok(updates.some((w) => /attempt 1 of 2/.test(stage(w, 'validate_images').detail || '')));
    });

    it('starts again for a wrong product, stops at the limit and says so', async () => {
      const wrong = { sameProduct: false, detectedDifferences: ['This is a boot.'] };
      world.reviews = [wrong, wrong, wrong, wrong];
      const { workflow } = await owner.run((await owner.create({ settings: { views: ['front'], enhance: false } })).id);
      assert.equal(workflow.status, 'completed');
      assert.equal(workflow.outputs.length, 3, 'the first image and two corrections');
      assert.ok(workflow.outputs.every((o) => o.parentImageId === null));
      const shown = workflow.outputs.filter((o) => !o.supersededBy);
      assert.equal(shown.length, 1);
      assert.equal(shown[0].validation.status, 'failed');
      assert.ok(workflow.warnings.some((w) => w.includes('still has a clear mismatch')));

      process.env.STUDIO_MAX_CORRECTIONS = '0';
      try {
        world.reviews = [wrong];
        const off = (await owner.run((await owner.create({ settings: { views: ['front'], enhance: false } })).id)).workflow;
        assert.equal(off.outputs.length, 1);
      } finally {
        delete process.env.STUDIO_MAX_CORRECTIONS;
      }
    });

    it('keeps the first image when the correction cannot be made', async () => {
      // The image model stops working just as the first check finds the mismatch.
      world.reviews = [{ get colorConsistency() { world.images = 'fail'; return 40; } }];
      const { workflow } = await owner.run((await owner.create({ settings: { views: ['front'], enhance: false } })).id);
      assert.equal(workflow.status, 'completed');
      assert.equal(workflow.outputs.length, 1);
      assert.ok(workflow.warnings.some((w) => w.includes('could not be corrected automatically')));
    });

    it('checks defects without a reference photo, and does not claim a comparison', async () => {
      const { workflow } = await owner.run((await owner.create({ settings: { views: ['front'], findReferences: false } })).id);
      const { validation } = workflow.outputs.at(-1);
      assert.equal(world.calls.review.length, 1);
      assert.equal(validation.consistencyChecked, false);
      assert.equal(validation.status, 'needs_review');
      assert.equal(validation.checks.find((c) => c.id === 'references').status, 'not_checked');
    });

    it('keeps the originals when enhancement fails', async () => {
      world.enhance = 'fail';
      const { workflow } = await owner.run((await owner.create({ settings: { views: ['front'] } })).id);
      assert.equal(workflow.status, 'completed');
      assert.equal(stage(workflow, 'enhance_images').status, 'failed');
      assert.deepEqual(workflow.outputs.map((o) => o.kind), ['generated']);
      assert.ok(workflow.outputs[0].validation);
    });

    it('cancels during generation and can be started again', async () => {
      world.imageDelayMs = 5000;
      const { id } = await owner.create({ settings: { findReferences: false, views: ['front'] } });
      const running = owner.run(id);
      while (world.calls.image.length === 0) await new Promise((r) => setTimeout(r, 20));
      assert.equal((await owner.run(id)).status, 409, 'the same workflow cannot run twice at once');
      const startedAt = Date.now();
      assert.equal((await owner.post(id, 'cancel')).status, 200);
      const { workflow } = await running;
      assert.equal(workflow.status, 'cancelled');
      assert.ok(Date.now() - startedAt < 3000, 'it stops at once');
      assert.equal((await owner.get(id)).status, 'cancelled');
      world.imageDelayMs = 0;
      assert.equal((await owner.run(id)).workflow.status, 'completed');
    });

    it('makes new versions with an edited prompt or an improved image, and keeps the old ones', async () => {
      const { id } = await owner.create({ settings: { views: ['front'], enhance: false } });
      const first = (await owner.run(id)).workflow;
      const original = first.outputs[0].imageId;
      assert.equal((await owner.post(id, 'regenerate', { prompt: 'Use a warm sandstone background.' })).status, 200);
      const second = (await owner.run(id)).workflow;
      assert.equal(second.version, 2);
      assert.equal(second.prompt.text, 'Use a warm sandstone background.');
      assert.deepEqual(second.outputs.map((o) => o.version), [1, 2]);
      assert.equal((await owner.post(id, `images/${original}/enhance`, { instruction: 'Softer shadow' })).status, 200);
      const third = (await owner.run(id)).workflow;
      const edited = third.outputs.at(-1);
      assert.equal(edited.kind, 'edited');
      assert.equal(edited.parentImageId, original);
      assert.deepEqual(edited.externalReferenceIds, first.outputs[0].externalReferenceIds);
      assert.equal((await owner.post(id, 'approve', { imageIds: [original] })).status, 200, 'an older version can still be chosen');
    });

    it('uses uploaded photos and refuses invalid ones', async () => {
      const { id, sessionId } = await owner.create({ settings: { views: ['front'], findReferences: false } });
      const upload = (dataUrl) => owner.api(`/api/studio/sessions/${sessionId}/references`, { method: 'POST', body: { files: [{ dataUrl, fileName: 'a.jpg' }] } });
      assert.equal((await upload(`data:image/jpeg;base64,${Buffer.from('not an image at all').toString('base64')}`)).status, 400);
      assert.equal((await upload(`data:image/jpeg;base64,${(await picture(9)).toString('base64')}`)).status, 201);
      const { workflow } = await owner.run(id);
      assert.equal(workflow.status, 'completed');
      assert.equal(workflow.outputs[0].uploadedReferenceIds.length, 1);
      assert.deepEqual(workflow.outputs[0].externalReferenceIds, []);
      assert.equal(world.calls.search.length, 0);
    });

    it('hides a workflow, its images and its uploads from everyone else', async () => {
      const { id, sessionId } = await owner.create({ settings: { views: ['front'], findReferences: false } });
      const { workflow } = await owner.run(id);
      const image = workflow.outputs[0];
      for (const action of ['run', 'cancel', 'regenerate', 'approve', 'references/review']) {
        assert.equal((await other.post(id, action, { imageIds: [image.imageId] })).status, 404, action);
      }
      assert.equal((await other.api(`/api/studio/workflows/${id}`)).status, 404);
      assert.equal((await other.api('/api/studio/workflows')).data.workflows.length, 0);
      assert.equal((await other.api(`/api/studio/sessions/${sessionId}`)).status, 404);
      assert.equal((await other.api(`/api/studio/sessions/${sessionId}`, { method: 'DELETE' })).status, 404);
      assert.equal((await other.api(`/api/studio/images/${image.imageId}`, { method: 'DELETE' })).status, 404);
      assert.equal((await other.call(image.url)).status, 404);
      assert.equal((await client().call(image.url)).status, 401);
      assert.equal((await client().api('/api/studio/workflows')).status, 401);
      assert.equal((await owner.call(image.url)).status, 200);
      await owner.post(id, 'approve', { imageIds: [image.imageId] });
      assert.equal((await other.call(image.url)).status, 200, 'an image saved to a product is shared with the other admins');
    });

    it('runs several workflows at once, up to a limit, without mixing them', async () => {
      world.imageDelayMs = 400;
      const settings = { views: ['front'], findReferences: false };
      const created = [];
      for (let i = 0; i < 4; i++) created.push(await owner.create({ settings, productInfo: { ...PRODUCT, name: `Shoe ${i}` } }));
      const running = created.slice(0, 3).map((w) => owner.run(w.id));
      while (world.calls.image.length < 3) await new Promise((r) => setTimeout(r, 20));
      const refused = await owner.run(created[3].id);
      assert.equal(refused.status, 429);
      const finished = await Promise.all(running);
      finished.forEach(({ workflow }, i) => {
        assert.equal(workflow.status, 'completed');
        assert.equal(workflow.productInfo.name, `Shoe ${i}`);
        assert.ok(workflow.outputs[0].title.startsWith(`Shoe ${i}`));
      });
      for (const [i, w] of created.slice(0, 3).entries()) assert.equal((await owner.get(w.id)).outputs[0].title.startsWith(`Shoe ${i}`), true);
    });
  });
}
