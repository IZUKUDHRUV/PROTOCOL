import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileArchive,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatCents } from '../api/client';
import { ProductListing } from '../types/catalog';
import { evaluateMarketplaceCompliance } from '../utils/complianceChecker';
import {
  buildShopifyCsv,
  buildWooCommerceCsv,
  downloadShopifyCsv,
  downloadWooCommerceCsv,
  validateShopifyCsv,
} from '../utils/shopifyCsv';
import { buildZipArchive } from '../utils/zipBuilder';
import { ImageDisclosureBadge } from './ImageDisclosureBadge';
import { StatusBadge } from './StatusBadge';

interface ProductsManagerViewProps {
  products: ProductListing[];
  isLoading?: boolean;
  initialQuery?: string;
  onCreateProduct: () => void;
  onEditProduct: (id: string) => void;
  onDuplicateProduct: (id: string) => Promise<void>;
  onDeleteProduct: (id: string) => void;
  onBulkDeleteProducts: (ids: string[]) => Promise<void>;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 10;

export const ProductsManagerView: React.FC<ProductsManagerViewProps> = ({
  products,
  isLoading = false,
  initialQuery = '',
  onCreateProduct,
  onEditProduct,
  onDuplicateProduct,
  onDeleteProduct,
  onBulkDeleteProducts,
  onToast,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'risk'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'title' | 'price' | 'stock' | 'completion'>('updated');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [inspectProduct, setInspectProduct] = useState<ProductListing | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      const top = String(p.generatedCategory || '').split('>')[0]?.trim();
      if (top) set.add(top);
    });
    return Array.from(set).sort();
  }, [products]);

  const enriched = useMemo(() => {
    return products.map((p) => {
      const comp = evaluateMarketplaceCompliance(p);
      const priceNum =
        typeof p.priceCents === 'number' && p.priceCents > 0
          ? p.priceCents
          : Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
      return { product: p, completion: comp.score, priceCents: priceNum };
    });
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched
      .filter(({ product }) => {
        if (statusFilter === 'published' && !product.isPublished) return false;
        if (statusFilter === 'draft' && product.isPublished) return false;
        if (statusFilter === 'risk' && product.authenticity.status === 'No obvious concerns') {
          return false;
        }
        if (categoryFilter !== 'all') {
          const top = String(product.generatedCategory || '').split('>')[0]?.trim();
          if (top !== categoryFilter) return false;
        }
        if (!q) return true;
        return (
          product.generatedTitle.toLowerCase().includes(q) ||
          product.productNameInput.toLowerCase().includes(q) ||
          String(product.sku || '').toLowerCase().includes(q) ||
          product.generatedCategory.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'updated') return sortDir === 'asc' ? 1 : -1;
        let cmp = 0;
        if (sortBy === 'title') {
          cmp = a.product.generatedTitle.localeCompare(b.product.generatedTitle);
        } else if (sortBy === 'price') {
          cmp = a.priceCents - b.priceCents;
        } else if (sortBy === 'stock') {
          cmp = (a.product.stockQty ?? 0) - (b.product.stockQty ?? 0);
        } else if (sortBy === 'completion') {
          cmp = a.completion - b.completion;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [enriched, query, statusFilter, categoryFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedProducts = useMemo(
    () => products.filter((p) => selectedIds.includes(p.id)),
    [products, selectedIds]
  );

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const toggleSelectAllPage = () => {
    const pageIds = pageItems.map((i) => i.product.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkShopifyCsv = () => {
    const target = selectedProducts.length > 0 ? selectedProducts : products;
    const check = validateShopifyCsv(target);
    if (!check.valid) {
      onToast(check.errors[0] || 'CSV validation failed.');
      return;
    }
    const res = downloadShopifyCsv(target);
    onToast(
      `Exported ${target.length} product(s) to Shopify CSV${
        res.skippedInlineImageCount > 0 ? ` (${res.skippedInlineImageCount} private data URLs skipped)` : ''
      }.`
    );
  };

  const handleBulkZipExport = () => {
    const target = selectedProducts.length > 0 ? selectedProducts : products;
    const validation = validateShopifyCsv(target);
    if (!validation.valid) {
      onToast(validation.errors[0] || 'Catalogue validation failed.');
      return;
    }
    const shopify = buildShopifyCsv(target);
    const woo = buildWooCommerceCsv(target);
    const blob = buildZipArchive([
      { name: 'shopify-products.csv', content: `\uFEFF${shopify.csv}` },
      { name: 'woocommerce-products.csv', content: `\uFEFF${woo.csv}` },
      { name: 'validation-summary.json', content: JSON.stringify(validation, null, 2) },
      { name: 'catalog-data.json', content: JSON.stringify(target, null, 2) },
    ]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalog-genius-bundle-${target.length}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast(`Downloaded complete ZIP archive for ${target.length} product(s).`);
  };

  const executeBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    setIsBusy(true);
    try {
      await onBulkDeleteProducts(selectedIds);
      setSelectedIds([]);
      setConfirmBulkDelete(false);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[#111827]">
            Products Catalog
          </h1>
          <p className="text-xs text-[#52525B]">
            Manage inventory, SKUs, AI authenticity states, listing readiness, and bulk exports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBulkShopifyCsv}
            disabled={products.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#F4F4F5] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {selectedProducts.length > 0 ? `Shopify CSV (${selectedProducts.length})` : 'Export Shopify CSV'}
          </button>
          <button
            type="button"
            onClick={handleBulkZipExport}
            disabled={products.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#F4F4F5] disabled:opacity-40"
          >
            <FileArchive className="h-3.5 w-3.5" />
            ZIP Bundle
          </button>
          <button
            type="button"
            onClick={onCreateProduct}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
          >
            <Plus className="h-3.5 w-3.5" /> New Product
          </button>
        </div>
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <div className="rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-card space-y-3">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, SKU, or category..."
              className="w-full min-h-[38px] rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] pl-8 pr-3 text-xs focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-4 flex flex-wrap gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'published', label: 'Published' },
                { id: 'draft', label: 'Drafts' },
                { id: 'risk', label: 'Review / Risk' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setStatusFilter(f.id);
                  setPage(1);
                }}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                  statusFilter === f.id
                    ? 'border-[#111827] bg-[#111827] text-white'
                    : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:text-[#111827]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="w-full min-h-[38px] rounded-lg border border-[#D4D4D8] bg-white px-2.5 py-1.5 text-xs text-[#18181B]"
            >
              <option value="all">All Categories ({categories.length})</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs">
            <span className="font-semibold text-[#991B1B]">
              {selectedIds.length} product(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadWooCommerceCsv(selectedProducts)}
                className="rounded border border-[#E4E4E7] bg-white px-2.5 py-1 font-medium text-[#18181B]"
              >
                WooCommerce CSV
              </button>
              {!confirmBulkDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="inline-flex items-center gap-1 rounded bg-[#DC2626] px-2.5 py-1 font-semibold text-white hover:bg-[#B91C1C]"
                >
                  <Trash2 className="h-3 w-3" /> Delete Selected
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#991B1B]">Confirm deletion?</span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={executeBulkDelete}
                    className="rounded bg-[#991B1B] px-2.5 py-1 font-semibold text-white"
                  >
                    {isBusy ? 'Deleting…' : 'Yes, Delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="rounded border border-[#D4D4D8] bg-white px-2 py-1 text-[#52525B]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Loading Skeleton or Table */}
      {isLoading ? (
        <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-[#F4F4F5]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D4D4D8] bg-white py-16 text-center space-y-2">
          <Package className="mx-auto h-8 w-8 text-[#A1A1AA]" />
          <p className="text-sm font-semibold text-[#111827]">No matching products</p>
          <p className="text-xs text-[#71717A]">
            Try clearing your filters or create a new AI-assisted listing.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-white shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={
                        pageItems.length > 0 &&
                        pageItems.every((i) => selectedIds.includes(i.product.id))
                      }
                      onChange={toggleSelectAllPage}
                      className="rounded accent-[#111827]"
                    />
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('title')}
                      className="inline-flex items-center gap-1 hover:text-[#111827]"
                    >
                      Product <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('price')}
                      className="inline-flex items-center gap-1 hover:text-[#111827]"
                    >
                      Price <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('stock')}
                      className="inline-flex items-center gap-1 hover:text-[#111827]"
                    >
                      Stock <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Authenticity</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('completion')}
                      className="inline-flex items-center gap-1 hover:text-[#111827]"
                    >
                      Readiness <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F4F5]">
                {pageItems.map(({ product, completion, priceCents }) => {
                  const thumb = product.images.find((i) => i.isPrimary) || product.images[0];
                  const checked = selectedIds.includes(product.id);
                  return (
                    <tr key={product.id} className={checked ? 'bg-[#FEF2F2]/40' : 'hover:bg-[#FAFAFA]'}>
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.generatedTitle}`}
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(product.id)
                                ? prev.filter((id) => id !== product.id)
                                : [...prev, product.id]
                            )
                          }
                          className="rounded accent-[#111827]"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {thumb ? (
                            <img
                              src={thumb.url}
                              alt=""
                              className="h-10 w-10 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] object-contain p-0.5 shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] text-[10px] text-[#A1A1AA] shrink-0">
                              N/A
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate max-w-[230px] font-semibold text-[#111827]">
                              {product.generatedTitle}
                            </p>
                            <p className="font-mono text-[10px] text-[#71717A]">
                              SKU: {product.sku || product.id} •{' '}
                              <span
                                className={
                                  product.isPublished ? 'text-[#047857] font-semibold' : 'text-[#71717A]'
                                }
                              >
                                {product.isPublished ? 'Published' : 'Draft'}
                              </span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-[160px] truncate text-[#52525B]">
                        {product.generatedCategory.split('>').pop()?.trim() || 'General'}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#111827]">
                        {formatCents(priceCents)}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#52525B]">
                        {product.stockQty ?? 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <StatusBadge status={product.authenticity.status} size="sm" />
                          {thumb && <ImageDisclosureBadge image={thumb} compact />}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#E4E4E7]">
                            <div
                              className={`h-full rounded-full ${
                                completion >= 85
                                  ? 'bg-[#059669]'
                                  : completion >= 60
                                  ? 'bg-[#D97706]'
                                  : 'bg-[#DC2626]'
                              }`}
                              style={{ width: `${completion}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] font-semibold text-[#18181B]">
                            {completion}%
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[#71717A] whitespace-nowrap">
                        {product.updatedAt}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectProduct(product)}
                            title="Quick Inspect"
                            className="rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#52525B] hover:text-[#111827]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditProduct(product.id)}
                            title="Edit Listing"
                            className="rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#52525B] hover:text-[#111827]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDuplicateProduct(product.id)}
                            title="Duplicate Product"
                            className="rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#52525B] hover:text-[#111827]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(product.id)}
                            title="Delete Product"
                            className="rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#A1A1AA] hover:text-[#DC2626]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs text-[#52525B]">
            <span>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of{' '}
              {filtered.length} product(s)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-[#D4D4D8] bg-white px-2.5 py-1 font-medium disabled:opacity-40"
              >
                Prev
              </button>
              <span className="font-mono text-[11px] font-semibold">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-[#D4D4D8] bg-white px-2.5 py-1 font-medium disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Quick Modal */}
      {inspectProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E4E4E7] bg-white p-6 shadow-elevated space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#F4F4F5] pb-3">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#111827]">
                  {inspectProduct.generatedTitle}
                </h2>
                <p className="font-mono text-[11px] text-[#71717A]">
                  ID: {inspectProduct.id} • SKU: {inspectProduct.sku || 'Not assigned'} •{' '}
                  {inspectProduct.askingPrice}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F4F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inspectProduct.images.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {inspectProduct.images.slice(0, 6).map((img) => (
                  <div key={img.id} className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-2 space-y-1">
                    <img src={img.url} alt={img.angleLabel} className="h-24 w-full object-contain" />
                    <ImageDisclosureBadge image={img} compact />
                  </div>
                ))}
              </div>
            )}

            <p className="whitespace-pre-line text-xs leading-relaxed text-[#3F3F46]">
              {inspectProduct.generatedDescription}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#F4F4F5] pt-3">
              <button
                type="button"
                onClick={() => {
                  const id = inspectProduct.id;
                  setInspectProduct(null);
                  onEditProduct(id);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Open in Listing Editor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
