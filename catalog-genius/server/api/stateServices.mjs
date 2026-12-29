import { createStateDisclosureStore } from '../disclosureStore.mjs';
import { HttpError } from '../httpError.mjs';
import { applyOrderStatusTransition, ensureOrderLogistics } from '../orderAutomation.mjs';
import { INITIAL_SAMPLE_PRODUCTS } from '../sampleCatalog.mjs';
import { DEFAULT_CHECKOUT_SETTINGS } from '../services/checkout.mjs';
import { prepareOrder } from '../services/orders.mjs';
import { createStateCatalog } from '../services/stateCatalog.mjs';
import { createStateWorkflowStore } from '../services/workflowStore.mjs';
import { createStateStudioStore } from '../studioStore.mjs';
import { createWorkflowServices, scopeStudioStore } from '../studioWorkflowRoutes.mjs';

/** A new customer workspace: sample products and one sample order, and nothing from the real catalog. */
export function createSampleWorkspace() {
  const state = {
    products: structuredClone(INITIAL_SAMPLE_PRODUCTS),
    orders: [],
    reviews: [],
  };
  const product = state.products.find((p) => p.isPublished && p.stockQty > 0);
  if (product) {
    const { order } = prepareOrder({
      body: { items: [{ productId: product.id, quantity: 1 }], shippingName: 'Sample Customer', shippingAddress: '1 Sample Street, Bengaluru 560001', autoFulfill: false },
      user: { id: 'sample', username: 'sample-customer' },
      findProduct: () => product,
      settings: DEFAULT_CHECKOUT_SETTINGS,
      orders: [],
    });
    state.orders.push({ ...order, id: 'order-sample-1' });
  }
  return state;
}

/** The services behind the API for a catalog kept in a state document. */
export function createStateServices({ state, commit, transaction, user, mediaStorage, geminiService, network, sendsEmail, batchStore }) {
  const disclosureStore = createStateDisclosureStore(state, commit);
  const catalog = createStateCatalog({ state, commit, user, disclosureStore, mediaStorage, network });
  const studioStore = scopeStudioStore(createStateStudioStore(state, commit), user);
  return {
    ...catalog,
    ...createWorkflowServices({
      studioStore,
      mediaStorage,
      geminiService,
      disclosureStore,
      workflowStore: createStateWorkflowStore(state, transaction),
      batchStore,
      createProduct: catalog.createProduct,
      updateProduct: catalog.updateProduct,
      ...(network && { network }),
    }),
    listOrders: async () => [...state.orders].reverse().map(ensureOrderLogistics),
    async setOrderStatus(id, change) {
      const index = state.orders.findIndex((o) => o.id === id);
      if (index === -1) throw new HttpError(404, 'Order not found.', { code: 'ORDER_NOT_FOUND' });
      const { order } = await applyOrderStatusTransition({ order: state.orders[index], ...change, notify: sendsEmail });
      state.orders[index] = order;
      await commit();
      return order;
    },
    /** Remembers the IDs a store gave a product, so publishing again updates the same one. */
    saveStoreLink: (id, store, link) =>
      transaction((latest) => {
        const product = latest.products.find((p) => p.id === id);
        if (product) product.storeLinks = { ...product.storeLinks, [store]: link };
      }),
  };
}
