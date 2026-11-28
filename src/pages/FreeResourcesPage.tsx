import { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api.ts';
import { applyRouteSeo } from '../lib/seo.ts';
import type { FreeResource } from '../types.ts';
import { MediaImage } from '../components/MediaImage.tsx';

export function FreeResourcesPage() {
  const [resources, setResources] = useState<FreeResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeResource, setActiveResource] = useState<{
    title: string;
    downloadUrl: string;
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    applyRouteSeo({
      title: 'Free Creator Resources & Utilities | REHAN DIGITAL',
      description:
        'Download free 9:16 safe-zone overlays, starter SFX packs, and short-form retention checklists on REHAN DIGITAL.',
      path: '/free-resources',
    });

    apiFetch<{ resources: FreeResource[] }>('/api/free-resources')
      .then((res) => setResources(res.resources))
      .finally(() => setLoading(false));
  }, []);

  const handleDownload = async (slug: string) => {
    setError('');
    try {
      const data = await apiFetch<{ downloadUrl: string; title: string }>(
        `/api/free-resources/${encodeURIComponent(slug)}/download`
      );
      setActiveResource(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to access resource.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-white/[0.08] pb-8">
        <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
          Free Creator Resources
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          Practical starter overlays, sound effects, and production checklists available free for
          the creator community.
        </p>
      </div>

      {error && (
        <div className="mt-6 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {activeResource && (
        <div className="mt-6 rounded-xl border border-[#3B82F6]/40 bg-[#0E131F] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white">
              Ready to download: {activeResource.title}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Click the link to open the resource repository in a new tab.
            </p>
          </div>
          <a
            href={activeResource.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B82F6] whitespace-nowrap shrink-0"
          >
            <span>Open Download Link</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-80 animate-pulse rounded-xl border border-white/[0.06] bg-[#0E131F]"
            />
          ))}
        </div>
      ) : resources.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/[0.08] bg-[#0E131F] p-12 text-center">
          <p className="text-sm text-slate-400">No free resources published yet.</p>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {resources.map((res) => (
            <article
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
              <div className="flex flex-1 flex-col p-6">
                <span className="text-xs font-medium text-[#60A5FA]">{res.category_label}</span>
                <h2 className="mt-2 font-display text-lg font-semibold text-white">{res.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400 flex-1">
                  {res.description}
                </p>
                <button
                  type="button"
                  onClick={() => handleDownload(res.slug)}
                  className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#3B82F6]"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Free</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
