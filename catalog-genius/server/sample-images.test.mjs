import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_SAMPLE_PRODUCTS, migrateSampleImages } from './sampleCatalog.mjs';

const drawing = (id) => ({ id, name: `${id}.svg`, url: 'data:image/svg+xml;charset=UTF-8,%3Csvg%2F%3E', isPrimary: true });

describe('Sample product images', () => {
  it('leads with a labelled stock photo and never calls it original', () => {
    for (const product of INITIAL_SAMPLE_PRODUCTS) {
      const [main, ...details] = product.images;
      assert.match(main.url, /^data:image\/jpeg;base64,/);
      assert.match(main.angleLabel, /stock photo/i);
      assert.equal(main.isPrimary, true);
      assert.ok(details.every((img) => !img.isPrimary));
      assert.notEqual(product.authenticity.status, 'No obvious concerns');
      assert.ok(product.authenticity.signals.some((s) => /stock photo/i.test(s.label) && s.severity === 'watch'));
      assert.ok(product.authenticity.signals.every((s) => (s.photoIndex ?? 0) < product.images.length));
    }
  });

  it('replaces a stored main drawing once and keeps other images and edits', () => {
    const [sony] = INITIAL_SAMPLE_PRODUCTS;
    const stored = { ...sony, askingPrice: '₹1', images: [drawing('img-sony-1'), { ...drawing('mine'), isPrimary: false }] };
    const first = migrateSampleImages(stored);
    assert.equal(first.changed, true);
    assert.deepEqual(first.product.images.map((i) => i.id), ['img-sony-photo', 'mine']);
    assert.equal(first.product.askingPrice, '₹1');
    assert.equal(migrateSampleImages(first.product).changed, false);
  });

  it('keeps the AirPods box drawing, and checks the seller re-ran', () => {
    const airpods = INITIAL_SAMPLE_PRODUCTS.find((p) => p.id === 'sample-airpods-box');
    const authenticity = { ...airpods.authenticity, checkedAt: 'Now' };
    const { product } = migrateSampleImages({ ...airpods, authenticity, images: [drawing('img-ap-1')] });
    assert.deepEqual(product.images.map((i) => [i.id, i.isPrimary]), [['img-ap-photo', true], ['img-ap-1', false]]);
    assert.equal(product.authenticity, authenticity);
  });

  it('leaves uploaded photos and other products alone', () => {
    const [sony] = INITIAL_SAMPLE_PRODUCTS;
    const own = { ...sony, images: [{ id: 'own', url: 'data:image/png;base64,AAAA' }] };
    assert.equal(migrateSampleImages(own).changed, false);
    assert.equal(migrateSampleImages({ id: 'other', images: [drawing('x')] }).changed, false);
    assert.equal(migrateSampleImages({ ...sony, images: [] }).changed, false);
  });
});
