import { ArrowUpRight, Sparkles } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { formatInr } from '../lib/api.ts';
import { isProductComingSoon, type Product } from '../types.ts';
import { MediaImage } from './MediaImage.tsx';

export function ProductCard({ product }: { product: Product }) {
  const { navigate } = useRouter();
  const comingSoon = isProductComingSoon(product);

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E131F] transition-transform duration-200 hover:-translate-y-0.5 hover:border-white/20">
      <Link
        to={`/product/${product.slug}`}
        className="relative aspect-[4/3] w-full overflow-hidden bg-[#0A0E18] block"
      >
        <MediaImage
          src={product.image_url}
          alt={product.title}
          fallbackLabel={product.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
        {comingSoon && (
          <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-[#07090F]/90 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300 shadow-lg backdrop-blur-sm">
            <Sparkles className="h-3 w-3 text-amber-400" />
            <span>COMING SOON</span>
          </div>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <span className="truncate">{product.category_name}</span>
          {comingSoon ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300 whitespace-nowrap font-semibold">Coming Soon</span>
            </>
          ) : (
            <>
              {product.is_bestseller && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#60A5FA] whitespace-nowrap">Best Seller</span>
                </>
              )}
              {!product.is_bestseller && product.is_featured && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#60A5FA] whitespace-nowrap">Featured</span>
                </>
              )}
            </>
          )}
        </div>

        <Link to={`/product/${product.slug}`} className="mt-2 block">
          <h3 className="font-display text-base font-semibold text-white group-hover:text-[#60A5FA] transition-colors line-clamp-2">
            {product.title}
          </h3>
        </Link>

        <p className="mt-2 text-sm leading-relaxed text-slate-400 line-clamp-2 flex-1">
          {product.description}
        </p>

        <div className="mt-5 pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
          {comingSoon ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-gradient-to-r from-amber-500/15 to-[#2563EB]/15 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>COMING SOON</span>
              </span>

              <Link
                to={`/product/${product.slug}`}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Details
              </Link>
            </>
          ) : (
            <>
              <span className="font-mono text-base font-semibold text-white tabular-nums">
                {formatInr(product.price_inr)}
              </span>

              <div className="flex items-center gap-2">
                <Link
                  to={`/product/${product.slug}`}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-white/25 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Details
                </Link>
                <button
                  type="button"
                  onClick={() => navigate(`/checkout/${product.slug}`)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3B82F6] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Buy Now</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
