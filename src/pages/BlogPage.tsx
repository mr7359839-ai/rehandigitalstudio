import { useEffect, useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { Link } from '../lib/router.tsx';
import { apiFetch, formatDate } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { BlogPost } from '../types.ts';
import { MediaImage } from '../components/MediaImage.tsx';
import { AdSenseSlot } from '../components/AdSenseSlot.tsx';

const BLOG_CATEGORIES = [
  'All',
  'Video Editing Tips',
  'Instagram Reels Tips',
  'Content Creation',
  'Creator Tools',
  'Social Media Growth',
  'Digital Resources',
  'Tutorials',
];

export function BlogPage() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    applyRouteSeo({
      title: 'Creator Blog — Video Editing, Reels & Content Guides | REHAN DIGITAL',
      description:
        'Original tutorials and creator guides covering video editing tips, Instagram Reels pacing, creator tools, and digital workflows.',
      path: '/blog',
    });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (category !== 'All') params.set('category', category);
    if (search.trim()) params.set('search', search.trim());

    apiFetch<{ posts: BlogPost[] }>(`/api/blog?${params.toString()}`)
      .then((res) => {
        if (active) setPosts(res.posts);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, search]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-white/[0.08] pb-8">
        <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
          REHAN DIGITAL Blog
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          Practical, original tutorials on video editing, Instagram Reels pacing, creator workflows,
          and digital tools.
        </p>

        <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search articles and tutorials..."
              className="w-full rounded-lg border border-white/10 bg-[#0E131F] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {BLOG_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-[#2563EB] text-white'
                  : 'border border-white/10 bg-[#0E131F] text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {loading ? (
            <div className="space-y-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-52 animate-pulse rounded-xl border border-white/[0.06] bg-[#0E131F]"
                />
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-12 text-center">
              <p className="text-sm text-slate-400">No articles match your search or category.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {posts.map((post) => (
                <article
                  key={post.id}
                  className="grid grid-cols-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0E131F] sm:grid-cols-12"
                >
                  <Link
                    to={`/blog/${post.slug}`}
                    className="sm:col-span-5 aspect-[16/10] sm:aspect-auto sm:h-full overflow-hidden bg-[#07090F] block"
                  >
                    <MediaImage
                      src={post.featured_image}
                      alt={post.title}
                      fallbackLabel={post.title}
                      className="h-full w-full object-cover"
                    />
                  </Link>
                  <div className="sm:col-span-7 p-6 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="text-[#60A5FA] font-medium">{post.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDate(post.published_at)}</span>
                      </div>
                      <Link to={`/blog/${post.slug}`} className="mt-2 block">
                        <h2 className="font-display text-xl font-bold text-white hover:text-[#60A5FA] transition-colors">
                          {post.title}
                        </h2>
                      </Link>
                      <p className="mt-2.5 text-sm leading-relaxed text-slate-400 line-clamp-3">
                        {post.excerpt}
                      </p>
                    </div>
                    <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
                      <span>By {post.author}</span>
                      <Link
                        to={`/blog/${post.slug}`}
                        className="font-semibold text-[#60A5FA] hover:text-white"
                      >
                        Read Article →
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <AdSenseSlot placement="blog" className="mt-10" />
        </div>

        <aside className="lg:col-span-4 space-y-8">
          <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6">
            <h3 className="font-display text-base font-semibold text-white">
              Explore Creator Bundles
            </h3>
            <p className="mt-2 text-sm text-slate-400">
              Pair these workflows with our structured vertical clips, LUTs, and sound kits.
            </p>
            <Link
              to="/store"
              className="mt-4 inline-flex w-full items-center justify-center rounded-lg bg-[#2563EB] py-2.5 text-xs font-semibold text-white hover:bg-[#3B82F6]"
            >
              Browse Digital Store
            </Link>
          </div>
          <AdSenseSlot placement="sidebar" />
        </aside>
      </div>
    </div>
  );
}

export function BlogArticlePage({ slug }: { slug: string }) {
  const [post, setPost] = useState<BlogPost | null>(null);
  const [related, setRelated] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);

    apiFetch<{ post: BlogPost; related: BlogPost[] }>(`/api/blog/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!active) return;
        setPost(res.post);
        setRelated(res.related);
        applyRouteSeo({
          title: res.post.seo_title || `${res.post.title} | REHAN DIGITAL`,
          description: res.post.seo_description || res.post.excerpt,
          path: `/blog/${res.post.slug}`,
          type: 'article',
          structuredData: {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: res.post.title,
            description: res.post.seo_description || res.post.excerpt,
            author: { '@type': 'Organization', name: res.post.author },
            datePublished: res.post.published_at,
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
      <div className="mx-auto max-w-5xl px-4 py-14">
        <div className="h-96 animate-pulse rounded-2xl bg-[#0E131F]" />
      </div>
    );
  }

  if (notFound || !post) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Article Not Found</h1>
        <Link
          to="/blog"
          className="mt-6 inline-flex rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Back to Blog
        </Link>
      </div>
    );
  }

  const blocks = (post.content || '').split(/\n\n+/);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <Link
        to="/blog"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white mb-8"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Blog</span>
      </Link>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        <article className="lg:col-span-8">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="text-[#60A5FA] font-medium">{post.category}</span>
            <span aria-hidden="true">·</span>
            <span>{post.author}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDate(post.published_at)}</span>
          </div>

          <h1 className="mt-3 font-display text-3xl font-bold text-white sm:text-4xl">
            {post.title}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">{post.excerpt}</p>

          <div className="mt-7 aspect-[16/9] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0E131F]">
            <MediaImage
              src={post.featured_image}
              alt={post.title}
              loading="eager"
              className="h-full w-full object-cover"
            />
          </div>

          <AdSenseSlot placement="article" className="my-8" />

          {/* Safe React block rendering (never dangerouslySetInnerHTML) */}
          <div className="mt-8 space-y-5 text-[16px] leading-[1.75] text-slate-200 max-w-[70ch]">
            {blocks.map((block, idx) => {
              const trimmed = block.trim();
              if (trimmed.startsWith('## ')) {
                return (
                  <h2
                    key={idx}
                    className="pt-4 font-display text-2xl font-bold text-white"
                  >
                    {trimmed.replace(/^##\s+/, '')}
                  </h2>
                );
              }
              if (trimmed.startsWith('### ')) {
                return (
                  <h3
                    key={idx}
                    className="pt-2 font-display text-xl font-semibold text-white"
                  >
                    {trimmed.replace(/^###\s+/, '')}
                  </h3>
                );
              }
              return <p key={idx}>{trimmed}</p>;
            })}
          </div>
        </article>

        <aside className="lg:col-span-4 space-y-8">
          <AdSenseSlot placement="sidebar" />
          <div className="rounded-xl border border-white/[0.08] bg-[#0E131F] p-6">
            <h3 className="font-display text-base font-semibold text-white">Related Articles</h3>
            <div className="mt-4 space-y-4">
              {related.map((item) => (
                <Link
                  key={item.id}
                  to={`/blog/${item.slug}`}
                  className="block border-b border-white/[0.06] pb-4 last:border-b-0 last:pb-0 group"
                >
                  <div className="text-xs text-[#60A5FA]">{item.category}</div>
                  <div className="mt-1 text-sm font-semibold text-white group-hover:text-[#60A5FA] transition-colors">
                    {item.title}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
