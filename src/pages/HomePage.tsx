import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Download, FolderKanban, ShieldCheck, Star } from 'lucide-react';
import { Link, useRouter } from '../lib/router.tsx';
import { useAuth } from '../lib/auth.tsx';
import { apiFetch, ApiError, formatDate } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { BlogPost, FreeResource, Product, Review } from '../types.ts';
import { ProductCard } from '../components/ProductCard.tsx';
import { MediaImage } from '../components/MediaImage.tsx';
import { AdSenseSlot } from '../components/AdSenseSlot.tsx';

export function HomePage() {
  const { navigate } = useRouter();
  const { bootstrap } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [freeResources, setFreeResources] = useState<FreeResource[]>([]);
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [bundleTab, setBundleTab] = useState<'featured' | 'bestseller'>('featured');
  const [loading, setLoading] = useState(true);

  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [subscribing, setSubscribing] = useState(false);

  useEffect(() => {
    applyRouteSeo({
      title: 'REHAN DIGITAL — Everything Creators Need, In One Place',
      description:
        'Discover premium digital resources, viral reels bundles, video editing packs, free assets, and creator tutorials on REHAN DIGITAL.',
      path: '/',
    });

    let active = true;
    Promise.all([
      apiFetch<{ products: Product[] }>('/api/products'),
      apiFetch<{ resources: FreeResource[] }>('/api/free-resources'),
      apiFetch<{ posts: BlogPost[] }>('/api/blog'),
      apiFetch<{ reviews: Review[] }>('/api/reviews/recent'),
    ])
      .then(([prodRes, freeRes, blogRes, revRes]) => {
        if (!active) return;
        setProducts(prodRes.products);
        setFreeResources(freeRes.resources.slice(0, 3));
        setPosts(blogRes.posts.slice(0, 3));
        setReviews(revRes.reviews);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const featuredProducts = products.filter((p) => p.is_featured).slice(0, 3);
  const bestsellerProducts = products.filter((p) => p.is_bestseller).slice(0, 3);
  const displayedBundles =
    bundleTab === 'featured'
      ? featuredProducts.length > 0
        ? featuredProducts
        : products.slice(0, 3)
      : bestsellerProducts.length > 0
        ? bestsellerProducts
        : products.slice(0, 3);

  const categories = bootstrap?.categories || [];

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterStatus(null);
    setSubscribing(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      setNewsletterStatus({ type: 'success', text: res.message });
      setNewsletterEmail('');
    } catch (err) {
      setNewsletterStatus({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Subscription failed.',
      });
    } finally {
      setSubscribing(false);
    }
  };

  return (
    <div>
      {/* Hero Section */}
      <section className="border-b border-white/[0.06] bg-gradient-to-b from-[#0A0F1C] to-[#07090F]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#60A5FA] tracking-wide">
                REHAN DIGITAL · Everything Creators Need, In One Place.
              </p>
              <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
                LEVEL UP YOUR CONTENT GAME
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Discover premium digital resources, creator bundles and tools to create better
                content.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => navigate('/store')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap"
                >
                  <span>Explore Store</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/free-resources')}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#0E131F] px-6 py-3 text-sm font-semibold text-slate-200 transition-colors hover:border-white/30 hover:text-white whitespace-nowrap"
                >
                  <span>Explore Free Resources</span>
                </button>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-4 border-t border-white/[0.08] pt-6 sm:grid-cols-3 text-xs text-slate-400">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  <span>Direct UPI QR checkout with manual verification</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <FolderKanban className="h-4 w-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  <span>Organized 9:16 Reels, LUTs, SFX & creator kits</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Download className="h-4 w-4 text-[#3B82F6] shrink-0 mt-0.5" />
                  <span>Protected digital access in your order portal</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E131F]">
                <MediaImage
                  src="/src/assets/images/hero_creator_studio_1795840215045.jpg"
                  alt="REHAN DIGITAL video editing and creator studio workstation"
                  loading="eager"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured & Best Selling Bundles */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
              {bundleTab === 'featured' ? 'Featured Products' : 'Best Selling Bundles'}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Curated creator packs priced in INR with protected delivery upon payment verification.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#0E131F] p-1">
              <button
                type="button"
                onClick={() => setBundleTab('featured')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  bundleTab === 'featured'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Featured Products
              </button>
              <button
                type="button"
                onClick={() => setBundleTab('bestseller')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  bundleTab === 'bestseller'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Best Selling Bundles
              </button>
            </div>

            <Link
              to="/store"
              className="hidden sm:inline-flex items-center gap-1 text-sm font-medium text-[#60A5FA] hover:text-white transition-colors whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-96 animate-pulse rounded-xl border border-white/[0.06] bg-[#0E131F]"
              />
            ))}
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {displayedBundles.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* Popular Categories */}
      <section className="border-y border-white/[0.06] bg-[#0A0E18]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                Popular Categories
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Browse specialized asset collections built for editors and short-form channels.
              </p>
            </div>
            <Link
              to="/store"
              className="text-sm font-medium text-[#60A5FA] hover:text-white transition-colors"
            >
              Explore full catalog →
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat, idx) => (
              <Link
                key={cat.id}
                to={`/store?category=${encodeURIComponent(cat.slug)}`}
                className="group rounded-xl border border-white/[0.08] bg-[#0E131F] p-6 transition-colors hover:border-[#3B82F6]/50"
              >
                <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                  <span>0{idx + 1}</span>
                  <ArrowRight className="h-4 w-4 text-slate-500 group-hover:text-[#60A5FA] transition-colors" />
                </div>
                <h3 className="mt-3 font-display text-lg font-semibold text-white group-hover:text-[#60A5FA] transition-colors">
                  {cat.name}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400 line-clamp-2">
                  {cat.description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* AdSense Homepage Placement (renders only when approved & enabled) */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <AdSenseSlot placement="home" className="mt-10" />
      </div>

      {/* Free Resources Highlight */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
              Free Resources
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Starter overlays, sound effects, and production checklists ready to download free.
            </p>
          </div>
          <Link
            to="/free-resources"
            className="text-sm font-medium text-[#60A5FA] hover:text-white transition-colors"
          >
            All free downloads →
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {freeResources.map((res) => (
            <div
              key={res.id}
              className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E131F]"
            >
              <div className="aspect-[16/10] w-full overflow-hidden bg-[#07090F]">
                <MediaImage
                  src={res.image_url}
                  alt={res.title}
                  fallbackLabel={res.title}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-1 flex-col p-5">
                <span className="text-xs font-medium text-[#60A5FA]">{res.category_label}</span>
                <h3 className="mt-2 font-display text-base font-semibold text-white">
                  {res.title}
                </h3>
                <p className="mt-2 text-sm text-slate-400 line-clamp-2 flex-1">
                  {res.description}
                </p>
                <div className="mt-5">
                  <Link
                    to="/free-resources"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-white hover:text-[#60A5FA] transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Access Free Resource</span>
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Latest Blog Articles */}
      <section className="border-t border-white/[0.06] bg-[#0A0E18]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                Latest Blog Articles
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Original workflows on editing, audio mixing, retention hooks, and creator tools.
              </p>
            </div>
            <Link
              to="/blog"
              className="text-sm font-medium text-[#60A5FA] hover:text-white transition-colors"
            >
              Read all articles →
            </Link>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {posts.map((post) => (
              <article
                key={post.id}
                className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E131F]"
              >
                <Link
                  to={`/blog/${post.slug}`}
                  className="aspect-[16/9] w-full overflow-hidden bg-[#07090F] block"
                >
                  <MediaImage
                    src={post.featured_image}
                    alt={post.title}
                    fallbackLabel={post.title}
                    className="h-full w-full object-cover"
                  />
                </Link>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span>{post.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDate(post.published_at)}</span>
                  </div>
                  <Link to={`/blog/${post.slug}`} className="mt-2 block">
                    <h3 className="font-display text-base font-semibold text-white hover:text-[#60A5FA] transition-colors line-clamp-2">
                      {post.title}
                    </h3>
                  </Link>
                  <p className="mt-2 text-sm text-slate-400 line-clamp-2 flex-1">
                    {post.excerpt}
                  </p>
                  <Link
                    to={`/blog/${post.slug}`}
                    className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#60A5FA] hover:text-white transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>Read Guide</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Genuine Customer Reviews */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Verified Customer Reviews
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Reviews are published strictly by verified buyers after manual payment approval.
          </p>
        </div>

        {reviews.length === 0 ? (
          <div className="mt-8 rounded-xl border border-white/[0.08] bg-[#0E131F] p-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No verified buyer reviews have been submitted yet.
            </p>
            <p className="mt-1.5 text-xs text-slate-400">
              We never publish synthetic or unverified testimonials. Once a verified customer
              reviews an approved purchase, it appears here automatically.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6"
              >
                <div className="flex items-center gap-1 text-[#3B82F6]">
                  {Array.from({ length: rev.rating }).map((_, idx) => (
                    <Star key={idx} className="h-4 w-4 fill-current" />
                  ))}
                </div>
                <p className="mt-4 text-sm leading-relaxed text-slate-200">"{rev.comment}"</p>
                <div className="mt-5 pt-4 border-t border-white/[0.06] text-xs text-slate-400">
                  <div className="font-semibold text-white">{rev.customer_name}</div>
                  {rev.product_title && (
                    <div className="mt-0.5 text-slate-500">
                      Verified Buyer · {rev.product_title}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Newsletter Subscription */}
      <section className="border-t border-white/[0.06] bg-[#0A0E18]">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0E131F] p-8 sm:p-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl font-bold text-white">
                Creator Dispatch Newsletter
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Receive notifications when new free editing utilities, creator tutorials, and bundle
                updates are published on REHAN DIGITAL.
              </p>
            </div>

            <form
              onSubmit={handleNewsletter}
              className="flex w-full max-w-md flex-col gap-3 sm:flex-row"
            >
              <input
                type="email"
                required
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="you@example.com"
                aria-label="Email address for newsletter"
                className="flex-1 rounded-lg border border-white/10 bg-[#07090F] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
              />
              <button
                type="submit"
                disabled={subscribing}
                className="rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3B82F6] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {subscribing ? 'Subscribing...' : 'Subscribe'}
              </button>
            </form>
          </div>
          {newsletterStatus && (
            <p
              className={`mt-3 text-xs ${
                newsletterStatus.type === 'success' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {newsletterStatus.text}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
