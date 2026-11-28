import { useEffect, useState } from 'react';
import { ArrowLeft, Check, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { apiFetch, formatDate, formatInr } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import { isProductComingSoon, type Product, type Review } from '../types.ts';
import { MediaImage } from '../components/MediaImage.tsx';
import { ProductCard } from '../components/ProductCard.tsx';

export function ProductDetailsPage({ slug }: { slug: string }) {
  const { navigate } = useRouter();
  const [product, setProduct] = useState<Product | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);

    apiFetch<{ product: Product; reviews: Review[]; related: Product[] }>(
      `/api/products/${encodeURIComponent(slug)}`
    )
      .then((res) => {
        if (!active) return;
        setProduct(res.product);
        setReviews(res.reviews);
        setRelated(res.related);
        const comingSoon = isProductComingSoon(res.product);
        applyRouteSeo({
          title: comingSoon
            ? `${res.product.title} — Coming Soon | REHAN DIGITAL`
            : `${res.product.title} — ${formatInr(res.product.price_inr)} | REHAN DIGITAL`,
          description: res.product.description.slice(0, 155),
          path: `/product/${res.product.slug}`,
          type: 'product',
          structuredData: comingSoon
            ? {
                '@context': 'https://schema.org',
                '@type': 'Product',
                name: res.product.title,
                description: res.product.description,
                category: res.product.category_name,
              }
            : {
                '@context': 'https://schema.org',
                '@type': 'Product',
                name: res.product.title,
                description: res.product.description,
                category: res.product.category_name,
                offers: {
                  '@type': 'Offer',
                  priceCurrency: 'INR',
                  price: String(res.product.price_inr),
                  availability: 'https://schema.org/InStock',
                },
              },
        });
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="h-96 animate-pulse rounded-2xl border border-white/[0.06] bg-[#0E131F]" />
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Product Not Found</h1>
        <p className="mt-2 text-sm text-slate-400">
          This digital resource may have been updated or removed.
        </p>
        <Link
          to="/store"
          className="mt-6 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Back to Store
        </Link>
      </div>
    );
  }

  const comingSoon = isProductComingSoon(product);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8 flex items-center gap-2 text-xs text-slate-400">
        <Link to="/store" className="inline-flex items-center gap-1 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Store</span>
        </Link>
        <span>/</span>
        <Link
          to={`/store?category=${encodeURIComponent(product.category_slug)}`}
          className="hover:text-white"
        >
          {product.category_name}
        </Link>
        <span>/</span>
        <span className="text-slate-200 truncate">{product.title}</span>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
        {/* Left: Product Visual & Preview */}
        <div className="lg:col-span-7 space-y-6">
          <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E131F]">
            <MediaImage
              src={product.image_url}
              alt={product.title}
              loading="eager"
              className="h-full w-full object-cover"
            />
            {comingSoon && (
              <div className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-[#07090F]/90 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300 shadow-lg backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>COMING SOON</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6">
            <h2 className="font-display text-lg font-semibold text-white">Product Preview</h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
              {product.preview_summary || product.description}
            </p>
          </div>
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 rounded-2xl border border-white/[0.08] bg-[#0E131F] p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-medium text-[#60A5FA]">
            <span>{product.category_name}</span>
            {comingSoon ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-semibold">Coming Soon</span>
              </>
            ) : (
              product.is_bestseller && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Best Seller</span>
                </>
              )
            )}
          </div>

          <h1 className="mt-3 font-display text-2xl font-bold text-white sm:text-3xl">
            {product.title}
          </h1>

          <div className="mt-4 flex items-center gap-3">
            {comingSoon ? (
              <span className="inline-flex items-center gap-2 rounded-lg border border-amber-400/35 bg-gradient-to-r from-amber-500/15 to-[#2563EB]/15 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <span>COMING SOON</span>
              </span>
            ) : (
              <>
                <span className="font-mono text-3xl font-bold text-white tabular-nums">
                  {formatInr(product.price_inr)}
                </span>
                <span className="text-xs text-slate-400">One-time payment · Digital download</span>
              </>
            )}
          </div>

          <p className="mt-5 text-sm leading-relaxed text-slate-300">{product.description}</p>

          {product.whats_included.length > 0 && (
            <div className="mt-6 border-t border-white/[0.08] pt-6">
              <h2 className="font-display text-sm font-semibold text-white">What's Included</h2>
              <ul className="mt-3 space-y-2.5">
                {product.whats_included.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-300">
                    <Check className="h-4 w-4 text-[#3B82F6] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-7 space-y-3">
            {comingSoon ? (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-center">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <span>COMING SOON</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  This studio bundle is currently being prepared for release. Purchasing is
                  disabled until launch.
                </p>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/checkout/${product.slug}`)}
                  className="w-full rounded-lg bg-[#2563EB] py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6]"
                >
                  Buy Now — {formatInr(product.price_inr)}
                </button>

                <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-[#07090F] p-3.5 text-xs text-slate-400">
                  <ShieldCheck className="h-4 w-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  <span>
                    Pay directly via personal UPI QR (GPay, PhonePe, Paytm, BHIM). Download access
                    unlocks immediately after manual verification by admin.
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Verified Customer Reviews */}
      <section className="mt-16 border-t border-white/[0.08] pt-12">
        <h2 className="font-display text-xl font-bold text-white">
          Verified Buyer Reviews ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No verified reviews for this product yet. Customers can submit a review once their
            purchase is approved.
          </p>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-[#3B82F6]">
                    {Array.from({ length: rev.rating }).map((_, i) => (
                      <Star key={i} className="h-4 w-4 fill-current" />
                    ))}
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {formatDate(rev.created_at)}
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-200">"{rev.comment}"</p>
                <p className="mt-3 text-xs font-medium text-slate-400">
                  {rev.customer_name} · Verified Purchase
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {related.length > 0 && (
        <section className="mt-16 border-t border-white/[0.08] pt-12">
          <h2 className="font-display text-xl font-bold text-white mb-6">
            More in {product.category_name}
          </h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
