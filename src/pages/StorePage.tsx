import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from '../lib/auth.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { Product } from '../types.ts';
import { ProductCard } from '../components/ProductCard.tsx';

export function StorePage() {
  const { search: queryString, navigate } = useRouter();
  const { bootstrap } = useAuth();

  const urlParams = new URLSearchParams(queryString);
  const initialCategory = urlParams.get('category') || 'all';
  const initialQuery = urlParams.get('search') || '';

  const [category, setCategory] = useState(initialCategory);
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const [sort, setSort] = useState('featured');
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const p = new URLSearchParams(queryString);
    setCategory(p.get('category') || 'all');
  }, [queryString]);

  useEffect(() => {
    applyRouteSeo({
      title: 'Store — Digital Creator Bundles & Video Editing Packs | REHAN DIGITAL',
      description:
        'Browse viral reels bundles, automotive reels packs, video editing resources, and creator toolkits priced in INR on REHAN DIGITAL.',
      path: '/store',
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (category && category !== 'all') params.set('category', category);
    if (searchTerm.trim()) params.set('search', searchTerm.trim());
    if (sort) params.set('sort', sort);

    apiFetch<{ products: Product[] }>(`/api/products?${params.toString()}`)
      .then((res) => {
        if (active) setProducts(res.products);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [category, searchTerm, sort]);

  const categories = bootstrap?.categories || [];

  const handleSelectCategory = (slug: string) => {
    setCategory(slug);
    navigate(slug === 'all' ? '/store' : `/store?category=${encodeURIComponent(slug)}`);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-white/[0.08] pb-8">
        <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
          Digital Product Store
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          All digital products are priced in INR (₹) and unlocked via manual personal UPI QR
          payment verification.
        </p>

        <div className="mt-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search bundles, LUTs, reels packs..."
              className="w-full rounded-lg border border-white/10 bg-[#0E131F] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="store-sort" className="text-xs font-medium text-slate-400">
              Sort by
            </label>
            <select
              id="store-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#0E131F] px-3 py-2 text-xs font-medium text-white focus:border-[#3B82F6] focus:outline-none"
            >
              <option value="featured">Featured</option>
              <option value="newest">Newest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleSelectCategory('all')}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              category === 'all'
                ? 'bg-[#2563EB] text-white'
                : 'border border-white/10 bg-[#0E131F] text-slate-300 hover:border-white/25 hover:text-white'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleSelectCategory(cat.slug)}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                category === cat.slug
                  ? 'bg-[#2563EB] text-white'
                  : 'border border-white/10 bg-[#0E131F] text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-96 animate-pulse rounded-xl border border-white/[0.06] bg-[#0E131F]"
            />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/[0.08] bg-[#0E131F] p-12 text-center">
          <p className="font-display text-lg font-semibold text-white">No matching products found</p>
          <p className="mt-2 text-sm text-slate-400">
            Try clearing your search filter or switching to another category.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              handleSelectCategory('all');
            }}
            className="mt-5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
