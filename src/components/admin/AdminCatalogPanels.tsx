import React, { useEffect, useState } from 'react';
import { FileArchive, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { apiFetch, ApiError, formatInr } from '../../lib/api.ts';
import type { AdminProduct, Category, FreeResource } from '../../types.ts';

async function uploadAdminImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('image', file);
  const data = await apiFetch<{ url: string }>('/api/admin/media/upload', {
    method: 'POST',
    body: formData,
  });
  return data.url;
}

export async function uploadProductBundleZip(productId: number, file: File): Promise<string> {
  const formData = new FormData();
  formData.append('bundleZip', file);
  const data = await apiFetch<{ bundleFilename: string }>(
    `/api/admin/products/${productId}/bundle-zip`,
    {
      method: 'POST',
      body: formData,
    }
  );
  return data.bundleFilename;
}

export function AdminProductsPanel({
  categories,
  onNotice,
}: {
  categories: Category[];
  onNotice: (msg: string) => void;
}) {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id || 1);
  const [priceInr, setPriceInr] = useState('499');
  const [description, setDescription] = useState('');
  const [previewSummary, setPreviewSummary] = useState('');
  const [whatsIncludedText, setWhatsIncludedText] = useState('');
  const [imageUrl, setImageUrl] = useState('/src/assets/images/bundle_viral_reels_1795840216097.jpg');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [bundleFilename, setBundleFilename] = useState('');
  const [zipUploading, setZipUploading] = useState(false);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [isFeatured, setIsFeatured] = useState(true);
  const [isBestseller, setIsBestseller] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadProducts = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ products: AdminProduct[] }>('/api/admin/products');
      setProducts(res.products);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategoryId(categories[0]?.id || 1);
    setPriceInr('499');
    setDescription('');
    setPreviewSummary('');
    setWhatsIncludedText('');
    setImageUrl('/src/assets/images/bundle_viral_reels_1795840216097.jpg');
    setDownloadUrl('');
    setBundleFilename('');
    setDeliveryNotes('');
    setIsFeatured(true);
    setIsBestseller(false);
    setIsActive(true);
    setError('');
  };

  const startEdit = (p: AdminProduct) => {
    setEditingId(p.id);
    setTitle(p.title);
    setCategoryId(p.category_id);
    setPriceInr(String(p.price_inr));
    setDescription(p.description);
    setPreviewSummary(p.preview_summary);
    setWhatsIncludedText((p.whats_included || []).join('\n'));
    setImageUrl(p.image_url);
    setDownloadUrl(p.download_url || '');
    setBundleFilename(p.bundle_filename || '');
    setDeliveryNotes(p.delivery_notes || '');
    setIsFeatured(Boolean(p.is_featured));
    setIsBestseller(Boolean(p.is_bestseller));
    setIsActive(Boolean(p.is_active));
    setShowForm(true);
    setError('');
  };

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingId) return;
    setError('');
    setZipUploading(true);
    try {
      const filename = await uploadProductBundleZip(editingId, file);
      setBundleFilename(filename);
      onNotice('Private product ZIP uploaded to secure server storage.');
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ZIP upload failed.');
    } finally {
      setZipUploading(false);
    }
  };

  const handleZipRemove = async () => {
    if (!editingId) return;
    setError('');
    try {
      await apiFetch(`/api/admin/products/${editingId}/bundle-zip`, { method: 'DELETE' });
      setBundleFilename('');
      onNotice('Private ZIP file removed.');
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to remove ZIP file.');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const url = await uploadAdminImage(file);
      setImageUrl(url);
      onNotice('Product image uploaded.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        title,
        categoryId,
        priceInr: Number(priceInr),
        description,
        previewSummary,
        whatsIncluded: whatsIncludedText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        imageUrl,
        downloadUrl: downloadUrl.trim(),
        deliveryNotes,
        isFeatured,
        isBestseller,
        isActive,
      };
      if (editingId) {
        await apiFetch(`/api/admin/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotice('Product and private download link settings updated.');
        setShowForm(false);
        resetForm();
      } else {
        const created = await apiFetch<{ id: number; slug: string; isActive?: boolean }>(
          '/api/admin/products',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        );
        if (downloadUrl.trim()) {
          onNotice('Product created with secure Product Download Link.');
          setShowForm(false);
          resetForm();
        } else {
          setEditingId(created.id);
          setIsActive(false);
          onNotice(
            'Product saved as draft. Enter a Product Download Link (or upload a legacy ZIP) to activate.'
          );
        }
      }
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiFetch<{ message?: string }>(`/api/admin/products/${id}`, {
        method: 'DELETE',
      });
      onNotice(res.message || 'Product removed.');
      await loadProducts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to remove product.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            Products & Protected Download Delivery
          </h2>
          <p className="text-xs text-slate-400">
            Configure a private Product Download Link (Google Drive file link or direct HTTPS URL).
            Download links stay strictly hidden on the server and stream only to approved buyers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm((prev) => !prev);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]"
        >
          <Plus className="h-4 w-4" />
          <span>{showForm ? 'Close Form' : 'Add Product'}</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-white">
            {editingId ? 'Edit Product' : 'Add New Digital Product'}
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Product Name</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Price (INR ₹)</label>
              <input
                type="number"
                required
                min={0}
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-sm text-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Product Cover Image</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  className="flex-1 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
                />
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-[#07090F] px-3 py-2 text-xs font-medium text-slate-200 hover:border-white/30">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Description</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                What's Included (one item per line)
              </label>
              <textarea
                rows={4}
                value={whatsIncludedText}
                onChange={(e) => setWhatsIncludedText(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Product Preview Summary</label>
              <textarea
                rows={4}
                value={previewSummary}
                onChange={(e) => setPreviewSummary(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#3B82F6]/30 bg-[#07090F] p-4 space-y-3">
            <div className="text-xs font-semibold text-[#60A5FA]">
              Private Product Delivery (Never Exposed in Public APIs or HTML)
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-200 mb-1">
                Product Download Link
              </label>
              <input
                type="url"
                value={downloadUrl}
                onChange={(e) => setDownloadUrl(e.target.value)}
                placeholder="https://drive.google.com/file/d/YOUR_FILE_ID/view?usp=sharing"
                className="w-full rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 font-mono text-xs text-white"
              />
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                Paste a Google Drive single-file link (e.g. a <code className="text-slate-300">.zip</code> archive) or another direct HTTPS download URL. The original URL is stored privately in the database and streamed through a single-use server download ticket only after manual payment approval. Note: if a Google Drive file is set to &ldquo;Anyone with the link&rdquo;, keep the link secret because anyone who obtains a raw public Drive URL outside your website could access it directly on Google Drive.
              </p>
            </div>

            {editingId && (
              <div className="rounded-lg border border-white/10 bg-[#0E131F] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <FileArchive className="h-4 w-4 text-slate-400" />
                    <span>
                      {bundleFilename
                        ? `Legacy Server ZIP Stored: ${bundleFilename}`
                        : 'Optional Legacy Server ZIP Upload (Not required when Product Download Link is set)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/15 bg-[#07090F] px-2.5 py-1 text-[11px] font-medium text-white hover:border-[#3B82F6]">
                      <Upload className="h-3 w-3" />
                      <span>{zipUploading ? 'Uploading...' : bundleFilename ? 'Replace ZIP' : 'Upload Legacy ZIP'}</span>
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        onChange={handleZipUpload}
                        className="sr-only"
                      />
                    </label>
                    {bundleFilename && (
                      <button
                        type="button"
                        onClick={handleZipRemove}
                        className="rounded border border-rose-500/30 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Delivery Instructions / Notes (shown only after approval)
              </label>
              <input
                type="text"
                value={deliveryNotes}
                onChange={(e) => setDeliveryNotes(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
              />
              <span>Featured Product</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isBestseller}
                onChange={(e) => setIsBestseller(e.target.checked)}
              />
              <span>Best Seller</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Active in Storefront</span>
            </label>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Product'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-white/10 px-4 py-2 text-xs text-slate-300"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-[#0E131F]" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0E131F]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.08] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Product</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium text-right">Price</th>
                <th className="px-4 py-3 font-medium">Protected Delivery</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-medium text-white">{p.title}</td>
                  <td className="px-4 py-3 text-slate-400">{p.category_name}</td>
                  <td className="px-4 py-3 font-mono text-right text-white tabular-nums">
                    {formatInr(p.price_inr)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-300 max-w-[220px] truncate">
                    {p.has_download_url ? (
                      <span className="text-emerald-400">Download Link Configured</span>
                    ) : p.has_bundle_zip ? (
                      <span className="text-blue-400">{`Legacy ZIP: ${p.bundle_filename}`}</span>
                    ) : (
                      <span className="text-amber-400">No link or ZIP set</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={p.is_active ? 'text-emerald-400' : 'text-slate-500'}>
                      {p.is_active ? 'Active' : 'Archived'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="mr-2 inline-flex items-center gap-1 rounded border border-white/10 px-2.5 py-1 text-slate-200 hover:border-white/25"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id)}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/25 px-2.5 py-1 text-rose-300 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AdminCategoriesAndFreePanel({
  categories,
  onCategoriesChanged,
  onNotice,
}: {
  categories: Category[];
  onCategoriesChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
}) {
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catOrder, setCatOrder] = useState('1');
  const [catErr, setCatErr] = useState('');

  const [freeList, setFreeList] = useState<FreeResource[]>([]);
  const [freeTitle, setFreeTitle] = useState('');
  const [freeCat, setFreeCat] = useState('Editing Utility');
  const [freeDesc, setFreeDesc] = useState('');
  const [freeUrl, setFreeUrl] = useState('');
  const [freeImg, setFreeImg] = useState('/src/assets/images/bundle_creator_pack_1795840217577.jpg');
  const [editingFreeId, setEditingFreeId] = useState<number | null>(null);
  const [freeErr, setFreeErr] = useState('');

  const loadFree = async () => {
    const res = await apiFetch<{ resources: FreeResource[] }>('/api/admin/free-resources');
    setFreeList(res.resources);
  };

  useEffect(() => {
    loadFree();
  }, []);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatErr('');
    try {
      await apiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: catName,
          description: catDesc,
          sortOrder: Number(catOrder) || 0,
        }),
      });
      setCatName('');
      setCatDesc('');
      onNotice('Category added.');
      await onCategoriesChanged();
    } catch (err) {
      setCatErr(err instanceof ApiError ? err.message : 'Failed to create category.');
    }
  };

  const handleDeleteCategory = async (id: number) => {
    setCatErr('');
    try {
      await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
      onNotice('Category deleted.');
      await onCategoriesChanged();
    } catch (err) {
      setCatErr(err instanceof ApiError ? err.message : 'Cannot delete category.');
    }
  };

  const handleFreeSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFreeErr('');
    try {
      const payload = {
        title: freeTitle,
        categoryLabel: freeCat,
        description: freeDesc,
        downloadUrl: freeUrl,
        imageUrl: freeImg,
      };
      if (editingFreeId) {
        await apiFetch(`/api/admin/free-resources/${editingFreeId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotice('Free resource updated.');
      } else {
        await apiFetch('/api/admin/free-resources', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotice('Free resource created.');
      }
      setEditingFreeId(null);
      setFreeTitle('');
      setFreeDesc('');
      setFreeUrl('');
      await loadFree();
    } catch (err) {
      setFreeErr(err instanceof ApiError ? err.message : 'Failed to save free resource.');
    }
  };

  const handleFreeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await uploadAdminImage(file);
      setFreeImg(url);
      onNotice('Preview image uploaded.');
    } catch (err) {
      setFreeErr(err instanceof ApiError ? err.message : 'Upload failed.');
    }
  };

  return (
    <div className="space-y-10">
      {/* Categories */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-bold text-white">Store Categories</h2>
        <form
          onSubmit={handleAddCategory}
          className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.08] bg-[#0E131F] p-5 sm:grid-cols-12"
        >
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="Category name"
            className="sm:col-span-4 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
            placeholder="Short category description"
            className="sm:col-span-5 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
          />
          <input
            type="number"
            value={catOrder}
            onChange={(e) => setCatOrder(e.target.value)}
            placeholder="Order"
            className="sm:col-span-1 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
          />
          <button
            type="submit"
            className="sm:col-span-2 rounded-lg bg-[#2563EB] py-2 text-xs font-semibold text-white hover:bg-[#3B82F6]"
          >
            Add Category
          </button>
          {catErr && <p className="sm:col-span-12 text-xs text-rose-400">{catErr}</p>}
        </form>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((c) => (
            <div
              key={c.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E131F] p-4"
            >
              <div>
                <div className="text-sm font-semibold text-white">{c.name}</div>
                <div className="mt-1 text-xs text-slate-400 line-clamp-2">{c.description}</div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteCategory(c.id)}
                className="text-rose-400 hover:text-rose-300 p-1"
                title="Delete category"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Free Resources */}
      <div className="space-y-4 border-t border-white/[0.08] pt-8">
        <h2 className="font-display text-xl font-bold text-white">Free Resources Management</h2>
        <form
          onSubmit={handleFreeSave}
          className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={freeTitle}
              onChange={(e) => setFreeTitle(e.target.value)}
              placeholder="Resource title"
              className="sm:col-span-2 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              value={freeCat}
              onChange={(e) => setFreeCat(e.target.value)}
              placeholder="Label (e.g. Audio Assets)"
              className="rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
            />
          </div>
          <textarea
            rows={2}
            required
            value={freeDesc}
            onChange={(e) => setFreeDesc(e.target.value)}
            placeholder="Resource description"
            className="w-full rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="url"
              required
              value={freeUrl}
              onChange={(e) => setFreeUrl(e.target.value)}
              placeholder="Download URL (https://...)"
              className="rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 font-mono text-xs text-white"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={freeImg}
                onChange={(e) => setFreeImg(e.target.value)}
                className="flex-1 rounded-lg border border-white/10 bg-[#07090F] px-3 py-2 text-xs text-white"
              />
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-[#07090F] px-3 py-2 text-xs text-slate-200">
                <Upload className="h-3.5 w-3.5" />
                <span>Image</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFreeUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
          {freeErr && <p className="text-xs text-rose-400">{freeErr}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white"
            >
              {editingFreeId ? 'Update Free Resource' : 'Add Free Resource'}
            </button>
            {editingFreeId && (
              <button
                type="button"
                onClick={() => {
                  setEditingFreeId(null);
                  setFreeTitle('');
                  setFreeDesc('');
                  setFreeUrl('');
                }}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="space-y-2">
          {freeList.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0E131F] p-4 text-xs"
            >
              <div className="min-w-0">
                <div className="font-semibold text-white">{r.title}</div>
                <div className="text-slate-400 truncate">{r.download_url}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingFreeId(r.id);
                    setFreeTitle(r.title);
                    setFreeCat(r.category_label);
                    setFreeDesc(r.description);
                    setFreeUrl(r.download_url || '');
                    setFreeImg(r.image_url);
                  }}
                  className="rounded border border-white/10 px-2.5 py-1 text-slate-200"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/free-resources/${r.id}`, { method: 'DELETE' });
                    onNotice('Free resource deleted.');
                    await loadFree();
                  }}
                  className="rounded border border-rose-500/25 px-2.5 py-1 text-rose-300"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
