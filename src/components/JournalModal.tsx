import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { BlogPost } from '../types/gallery';

interface JournalModalProps {
  posts: BlogPost[];
  onClose: () => void;
}

export const JournalModal: React.FC<JournalModalProps> = ({ posts, onClose }) => {
  const [selectedSlug, setSelectedSlug] = useState<string>(posts[0]?.slug ?? '');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activePost = posts.find((p) => p.slug === selectedSlug) ?? posts[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Design & Product Writing"
      className="fixed inset-0 z-50 flex flex-col bg-[#08080a] text-[#f2f2f0]"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-6 py-4 md:px-10">
        <div>
          <span className="font-tabular text-xs uppercase tracking-[0.2em] text-white/45">
            Journal & Essays · {posts.length} Articles
          </span>
          <h2 className="font-editorial text-2xl font-medium tracking-tight text-white">
            Product Design & AI Notes
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-2 border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium uppercase tracking-[0.16em] text-white/85 transition hover:border-white/35 hover:bg-white/10"
        >
          <span>Close</span>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        <aside className="border-b border-white/10 lg:col-span-4 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          {posts.map((post) => {
            const isSelected = post.slug === activePost?.slug;
            return (
              <button
                key={post.slug}
                type="button"
                onClick={() => setSelectedSlug(post.slug)}
                className={`block w-full border-b border-white/10 px-6 py-5 text-left transition ${
                  isSelected ? 'bg-white/[0.05]' : 'hover:bg-white/[0.02]'
                }`}
              >
                <div className="font-tabular text-[11px] uppercase tracking-[0.16em] text-white/45">
                  {post.date} · {post.readTime} min read
                </div>
                <h3 className="font-editorial mt-2 text-2xl font-medium leading-snug text-white">
                  {post.title}
                </h3>
                <p className="font-tabular mt-2 text-[10px] uppercase tracking-[0.16em] text-white/40">
                  {post.tags.join(' · ')}
                </p>
              </button>
            );
          })}
        </aside>

        <article className="min-h-0 overflow-y-auto px-6 py-8 md:px-12 lg:col-span-8">
          {activePost && (
            <div className="mx-auto max-w-2xl space-y-5">
              <div className="border-b border-white/10 pb-6">
                <p className="font-tabular text-xs uppercase tracking-[0.18em] text-white/45">
                  {activePost.date} · {activePost.readTime} min read ·{' '}
                  {activePost.tags.join(' · ')}
                </p>
                <h1 className="font-editorial mt-3 text-4xl font-medium tracking-tight text-white">
                  {activePost.title}
                </h1>
              </div>

              <div className="space-y-4 text-sm leading-relaxed text-white/75 whitespace-pre-wrap">
                {activePost.content.trim()}
              </div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
};
