import { catalogCsv, catalogRows, CATALOG_HEADERS } from '../../shared/catalogTable.mjs';
import { writeWorkbook } from '../../shared/xlsx/writeWorkbook.mjs';
import { api } from '../api/client';
import type { ProductListing } from '../types/catalog';
import type { ImageCheck } from '../../shared/storeCsv.mjs';
import { downloadShopifyCsv } from './shopifyCsv';

export type ExportKind = 'shopify' | 'catalog' | 'excel';
const EXCEL_SIDE = 1000;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function save(parts: BlobPart[], type: string, fileName: string) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Excel shows JPEG and PNG only, so every photo is redrawn as a JPEG of a sensible size. */
async function readPhoto(url: string) {
  const res = await fetch(url, url.startsWith('/') ? { credentials: 'include' } : {});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(1, EXCEL_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('no image');
  return { data: new Uint8Array(await blob.arrayBuffer()), mimeType: 'image/jpeg', width: canvas.width, height: canvas.height };
}

/** Exports saved products, read again from the server so the file never shows an old copy. Returns what to tell the user. */
export async function exportBatch(kind: ExportKind, batchId: string, productIds: string[]): Promise<string[]> {
  const wanted = new Set(productIds);
  const products = (await api.listProducts()).filter((p) => wanted.has(p.id));
  if (products.length === 0) throw new Error('This batch has no saved products to export.');
  const { origin } = window.location;
  const imageChecks: Record<string, ImageCheck> = {};
  for (let i = 0; i < products.length; i += 10) {
    // Every photo is opened by the server, so a dead link never goes into a file as if it worked.
    const ids = products.slice(i, i + 10).map((p) => p.id);
    Object.assign(imageChecks, (await api.prepareShopifyCsvMedia({ productIds: ids, origin })).imageChecks);
  }
  const messages = products.length < wanted.size ? [`${wanted.size - products.length} products of this batch were deleted since.`] : [];
  const name = `bulk-${batchId.replace('batch_', '')}`;
  if (kind === 'shopify') {
    const { warnings, validation } = downloadShopifyCsv(products, `${name}-shopify.csv`, { origin, imageChecks });
    return [`Exported ${validation.productsIncluded} products for Shopify.`, ...messages, ...validation.errors, ...warnings];
  }

  const linksOf = (p: ProductListing) => p.images.flatMap((img) => imageChecks[`${p.id}::${img.id}`]?.url || []);
  for (const p of products) {
    for (const img of p.images) {
      const check = imageChecks[`${p.id}::${img.id}`];
      if (!check?.url) messages.push(`${p.productNameInput}: the link of "${img.name || img.angleLabel || img.id}" is left out. ${check?.reason || 'It could not be checked.'}`);
    }
  }
  if (kind === 'catalog') {
    save([`\uFEFF${catalogCsv(products, linksOf)}`], 'text/csv;charset=utf-8', `${name}.csv`);
    return [`Exported ${products.length} products.`, 'A CSV file holds links to the photos, not the photos themselves. Use Excel to take the photos with you.', ...messages];
  }

  const pictures: NonNullable<Parameters<typeof writeWorkbook>[0]['pictures']> = [];
  let left = 0;
  for (const [row, product] of products.entries()) {
    for (const img of product.images) {
      try {
        pictures.push({ row, name: img.id, ...(await readPhoto(img.url)) });
      } catch {
        left += 1;
      }
    }
  }
  const file = await writeWorkbook({
    sheetName: 'Products',
    headers: ['Photo', ...CATALOG_HEADERS],
    rows: catalogRows(products, linksOf).map((r) => [null, ...r]),
    pictures,
  });
  save([file as BlobPart], XLSX, `${name}.xlsx`);
  return [
    `Exported ${products.length} products with ${pictures.length} pictures. You can import this file again.`,
    ...(left ? [`${left} pictures could not be put in the file, because their website does not allow it. Their links are in the "Image URLs" column.`] : []),
    ...messages,
  ];
}
