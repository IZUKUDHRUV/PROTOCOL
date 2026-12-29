import { syncProductDisclosures } from '../disclosureRoutes.mjs';
import { HttpError } from '../httpError.mjs';
import { ensurePlatformState } from '../platformEngine.mjs';
import { createStateStudioStore } from '../studioStore.mjs';
import { prepareProductImages } from './imageRights.mjs';
import { keepWebPhotos, useKeptCopies } from './productImages.mjs';
import { recordVersion } from './productHistory.mjs';
import { applyProductPatch, buildProductRecord } from './products.mjs';

/** Products kept in a state document: the Vercel catalog, or one API customer's workspace. */
export function createStateCatalog({ state, commit, user, disclosureStore, mediaStorage, network }) {
  const settleImages = async ({ incoming, existing, ...args }) => {
    const studioStore = createStateStudioStore(state, commit);
    const { images, leftOut } = await prepareProductImages({
      ...args, existing, incoming: useKeptCopies(incoming, existing), user, studioStore, products: state.products, network,
    });
    return { images: await keepWebPhotos(images, { studioStore, mediaStorage, network }), leftOut };
  };

  const find = (id) => {
    const index = state.products.findIndex((p) => p.id === id);
    if (index === -1) throw new HttpError(404, 'Product not found.');
    return index;
  };

  const hydrate = async (product, leftOut) => {
    const [hydrated] = await syncProductDisclosures({ store: disclosureStore, products: [product], actorUser: user, mediaStorage });
    return leftOut.length ? { ...hydrated, photosLeftOut: leftOut } : hydrated;
  };

  return {
    listProducts: async () => [...state.products].reverse(),
    getProduct: async (id) => state.products.find((p) => p.id === id) || null,

    async createProduct(input, { leaveOutRestricted = false } = {}) {
      const incoming = Array.isArray(input?.images) ? input.images : [];
      const { images, leftOut } = await settleImages({ incoming, leaveOutRestricted });
      const product = buildProductRecord({ ...input, images });
      if (state.products.some((p) => p.id === product.id)) {
        throw new HttpError(409, 'A product with this ID already exists.');
      }
      state.products.push(product);
      await commit();
      return hydrate(product, leftOut);
    },

    async updateProduct(id, patch, { leaveOutRestricted = false } = {}) {
      const { images: incoming, ...fields } = patch || {};
      let leftOut = [];
      if (Array.isArray(incoming)) {
        ({ images: fields.images, leftOut } = await settleImages({
          existing: state.products[find(id)].images,
          incoming,
          leaveOutRestricted,
        }));
      }
      const index = find(id);
      const updated = applyProductPatch(state.products[index], fields);
      recordVersion(ensurePlatformState(state), state.products[index], updated);
      state.products[index] = updated;
      await commit();
      return hydrate(updated, leftOut);
    },

    async deleteProduct(id) {
      const [removed] = state.products.splice(find(id), 1);
      recordVersion(ensurePlatformState(state), removed, null);
      await commit();
    },
  };
}
