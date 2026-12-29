import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { checkEmail } from '../shared/email.mjs';
import { combineOptions } from '../shared/productModel.mjs';
import { DEFAULT_CHECKOUT_SETTINGS } from './services/checkout.mjs';
import { BACKENDS } from './testing/backends.mjs';

const ENV = { ADMIN_USERNAME: 'owner_admin', ADMIN_PASSWORD: 'password123' };
const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
before(() => Object.assign(process.env, ENV));
after(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('Email check', () => {
  it('accepts well formed addresses and refuses the rest', () => {
    for (const good of ['a@example.com', 'first.last+tag@mail.example.co.in', " o'neil@example.org "]) assert.equal(checkEmail(good).ok, true, good);
    for (const bad of ['', 'plain', 'a@b', '@example.com', 'a b@example.com', 'a@exa mple.com', 'a..b@example.com', '.a@example.com', 'a@-x.com', 'a@example.c', 'a@b@example.com', 'a@example.com\nBcc: x@example.com', `${'a'.repeat(65)}@example.com`, `a@${'b'.repeat(250)}.com`]) {
      assert.equal(checkEmail(bad).ok, false, bad);
    }
  });
});

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`Checkout on the ${label}`, () => {
    const suffix = label.length;
    const cheap = `cheap-${suffix}`;
    const tee = `tee-${suffix}`;
    let backend;
    let admin;
    let buyer;
    let second;

    const client = (token) => async (route, body, method = body === undefined ? 'GET' : 'POST') => {
      const res = await fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(route)}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: res.status, data: await res.json() };
    };
    const one = [{ productId: cheap, quantity: 1 }];
    const quote = async (body, as = buyer) => (await as('/api/checkout/quote', body)).data.quote;
    const order = (body, as = buyer) => as('/api/orders', { shippingName: 'Asha', shippingAddress: '1 MG Road, Bengaluru', items: one, ...body });
    const coupon = (fields) => ({ type: 'percent', percent: 10, ...fields });
    const setUp = async (coupons, extra = {}) => {
      const res = await admin('/api/admin/checkout', { settings: { ...DEFAULT_CHECKOUT_SETTINGS, coupons, ...extra } }, 'PUT');
      assert.equal(res.status, 200, JSON.stringify(res.data));
      return res.data.settings;
    };
    const stock = async (id) => (await admin('/api/products')).data.products.find((p) => p.id === id);

    before(async () => {
      backend = await start();
      const login = await client()('/api/auth/login', { username: 'owner_admin', password: 'password123' });
      admin = client(login.data.token);
      const join = async (name) => client((await client()('/api/auth/register', { username: `${name}${suffix}`, password: 'password123' })).data.token);
      buyer = await join('asha');
      second = await join('ravi');
      const variants = combineOptions([{ name: 'Size', values: ['S', 'M'] }, { name: 'Colour', values: ['Black', 'White'] }])
        .map((v, i) => ({ ...v, sku: `T-${i}`, priceCents: 50000 + i * 10000, stockQty: i }));
      for (const p of [
        { id: cheap, generatedTitle: 'Mug', askingPrice: '₹1,000', stockQty: 500, generatedCategory: 'Home > Kitchen' },
        { id: tee, generatedTitle: 'Tee', askingPrice: '₹500', variants, generatedCategory: 'Apparel > T-shirts' },
      ]) assert.equal((await admin('/api/products', { ...p, isPublished: true })).status, 201);
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));

    it('includes shipping, and makes it free above the limit', async () => {
      const standard = await quote({ items: one });
      assert.deepEqual([standard.subtotalCents, standard.shippingCents, standard.totalCents], [100000, 14900, 114900]);
      const express = await quote({ items: one, shippingMethod: 'express' });
      assert.equal(express.totalCents, 129900);
      const large = await quote({ items: [{ productId: cheap, quantity: 3 }] });
      assert.deepEqual([large.shippingCents, large.totalCents], [0, 300000]);
      const { status, data } = await order({ shippingMethod: 'express', paymentMethod: 'invoice', totalCents: 1, shippingCents: 0 });
      assert.equal(status, 201);
      assert.equal(data.order.totalCents, 129900, 'amounts from the browser are ignored');
      assert.equal(data.order.carrier, 'BlueDart Priority');
      const [kept] = (await buyer('/api/orders')).data.orders;
      assert.deepEqual([kept.shippingMethod, kept.shippingCents, kept.paymentMethod, kept.totalCents], ['express', 29900, 'invoice', 129900]);
      assert.equal((await order({ shippingMethod: 'drone' })).status, 400);
    });

    it('applies the standing welcome code, a fixed amount and tax', async () => {
      const welcome = await order({ couponCode: ' welcome10 ' });
      assert.equal(welcome.status, 201, JSON.stringify(welcome.data));
      assert.deepEqual([welcome.data.order.discountCents, welcome.data.order.couponCode, welcome.data.order.totalCents], [10000, 'WELCOME10', 104900]);
      await setUp([coupon({ code: 'FLAT', type: 'fixed', amountCents: 20000 }), coupon({ code: 'HUGE', type: 'fixed', amountCents: 9900000 })], { taxPercent: 18 });
      const flat = await quote({ items: one, couponCode: 'FLAT' });
      assert.equal(flat.taxCents, Math.round((100000 - 20000 + 14900) * 0.18));
      assert.equal(flat.totalCents, 94900 + flat.taxCents);
      const huge = await quote({ items: one, couponCode: 'HUGE' });
      assert.equal(huge.discountCents, 100000, 'a discount never passes the price of the items');
    });

    it('refuses codes that do not exist, are off, early, expired or used up', async () => {
      await setUp([
        coupon({ code: 'OFF', enabled: false }), coupon({ code: 'OLD', expiresAt: '2020-01-01' }), coupon({ code: 'EARLY', startsAt: '2999-01-01' }),
        coupon({ code: 'BIG', minSubtotalCents: 500000 }), coupon({ code: 'ONCE', maxUses: 1 }), coupon({ code: 'EACH', maxUsesPerCustomer: 1 }),
      ]);
      for (const [code, reason] of [['NOPE', /does not exist/], ['OFF', /not active/], ['OLD', /expired/], ['EARLY', /not active yet/], ['BIG', /at least ₹5,000/]]) {
        const seen = await quote({ items: one, couponCode: code });
        assert.match(seen.couponError, reason);
        assert.equal(seen.discountCents, 0);
        assert.equal(seen.couponCode, null);
        const refused = await order({ couponCode: code });
        assert.deepEqual([refused.status, refused.data.code], [400, 'COUPON_INVALID']);
        assert.match(refused.data.error, reason);
      }
      assert.equal((await order({ couponCode: 'ONCE' })).status, 201);
      assert.match((await order({ couponCode: 'ONCE' }, second)).data.error, /usage limit/);
      assert.equal((await order({ couponCode: 'EACH' })).status, 201);
      assert.match((await order({ couponCode: 'EACH' })).data.error, /already used/);
      assert.equal((await order({ couponCode: 'EACH' }, second)).status, 201);
      assert.equal((await admin('/api/admin/checkout')).data.uses.EACH, 2);
    });

    it('gives a limited code only on its products and categories', async () => {
      await setUp([coupon({ code: 'SHIRTS', categories: ['Apparel'] }), coupon({ code: 'MUGS', productIds: [cheap] })]);
      const { variants } = await stock(tee);
      const items = [...one, { productId: tee, variantId: variants[3].id, quantity: 1 }];
      assert.equal((await quote({ items, couponCode: 'SHIRTS' })).discountCents, 8000);
      assert.equal((await quote({ items, couponCode: 'MUGS' })).discountCents, 10000);
      assert.match((await quote({ items: one, couponCode: 'SHIRTS' })).couponError, /does not apply/);
    });

    it('sells the chosen size and colour at its own price and from its own stock', async () => {
      const { variants } = await stock(tee);
      const pick = (i, quantity = 1) => [{ productId: tee, variantId: variants[i].id, quantity }];
      assert.equal((await order({ items: [{ productId: tee, quantity: 1 }] })).data.code, 'VARIANT_REQUIRED');
      assert.equal((await order({ items: pick(0) })).status, 409, 'S / Black has a stock of 0');
      assert.equal((await order({ items: pick(2, 3) })).status, 409);
      const { status, data } = await order({ items: pick(2, 2) });
      assert.equal(status, 201, JSON.stringify(data));
      const [line] = data.order.items;
      assert.deepEqual([line.option, line.sku, line.unitPriceCents], ['M / Black', 'T-2', 70000]);
      const now = await stock(tee);
      assert.deepEqual(now.variants.map((v) => v.stockQty), [0, 1, 0, 3]);
      assert.equal(now.stockQty, 4);
    });

    it('refuses a malformed email and a total that has changed', async () => {
      for (const customerEmail of ['nope', 'a@b', 'a@example.com, b@example.com']) {
        const refused = await order({ customerEmail });
        assert.deepEqual([refused.status, refused.data.code], [400, 'EMAIL_INVALID'], customerEmail);
      }
      const good = await order({ customerEmail: ' Asha@example.com ' });
      assert.equal(good.data.order.customerEmail, 'Asha@example.com');
      assert.equal((await admin(`/api/orders/${good.data.order.id}`, { customerEmail: 'broken' }, 'PATCH')).status, 400);
      const stale = await order({ expectedTotalCents: 100000 });
      assert.deepEqual([stale.status, stale.data.code], [409, 'TOTAL_CHANGED']);
      assert.equal((await order({ expectedTotalCents: 114900 })).status, 201);
    });

    it('lets only admins change the settings, and checks them', async () => {
      assert.equal((await buyer('/api/admin/checkout')).status, 403);
      const put = (settings) => admin('/api/admin/checkout', { settings: { ...DEFAULT_CHECKOUT_SETTINGS, ...settings } }, 'PUT');
      for (const bad of [
        { coupons: [coupon({ code: 'A' })] }, { coupons: [coupon({ code: 'ABC', percent: 101 })] }, { coupons: [coupon({ code: 'ABC' }), coupon({ code: 'abc' })] },
        { coupons: [{ code: 'ABC', type: 'fixed' }] }, { taxPercent: -1 }, { shipping: { standardCents: -5, expressCents: 1 } },
      ]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
    });
  });
}
