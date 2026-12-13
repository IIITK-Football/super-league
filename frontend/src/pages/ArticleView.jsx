import { shortLinkFor } from '../lib/share';
import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Share2, Check } from 'lucide-react';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { API_BASE_URL } from '../lib/api';
import { useSectionPath } from '../hooks/useSectionPath';

const API_URL = API_BASE_URL;

export function ArticleView() {
  const { id } = useParams(); // Grab the ID directly from the URL
  const navigate = useNavigate();
  const newsPath = useSectionPath()('news');
  const [article, setArticle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  // Fetch the specific article when the ID changes
  useEffect(() => {
    if (!id) return;
    
    setLoading(true);
    fetch(`${API_URL}/news?id=${encodeURIComponent(id)}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) setArticle(data.data.find(a => a.id === id) || null);
      })
      .catch(err => {
        console.error("Failed to load article", err);
        setArticle(null);
      })
      .finally(() => setLoading(false));
  }, [id]);

  // On a phone, Share opens the system's share sheet; elsewhere it copies the link and says so for two seconds.
  const handleShare = async () => {
    if (!id) return;
    const url = await shortLinkFor(`/article/${id}`);
    if (navigator.share) {
      try { await navigator.share({ title: article?.title, url }); } catch { /* the visitor closed the sheet */ }
      return;
    }
    await navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) return <Skeleton shape="article" label="Loading the article" />;

  if (!article) {
    return <EmptyState body="Article not found." action={<Button href={newsPath}>Back to Newsletter</Button>} />;
  }

  // Only what the article has: a missing date, author or category is left out, never made up.
  const title = article.title || article.headline || '';
  const summary = article.summary || article.snippet || '';
  const imageUrl = article.image_url || article.imgUrl;
  const date = article.date ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(article.date)) : '';
  const author = article.author || '';
  const category = article.category || '';
  const prose = 'mt-0 mb-6 text-[17px] leading-[1.55] text-fg laptop:text-lg';

  return (
    <article className="pb-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button onClick={() => navigate(newsPath)}><ArrowLeft aria-hidden="true" className="size-4" />Back to Newsletter</Button>
        <Button onClick={handleShare}>
          {copied ? <Check aria-hidden="true" className="size-4" /> : <Share2 aria-hidden="true" className="size-4" />}
          {copied ? 'Link copied' : 'Share'}
        </Button>
      </div>

      {/* On a phone the picture leads, edge to edge; from tablet width it sits in the column with its corners. */}
      {imageUrl && <img src={imageUrl} alt="" decoding="async" fetchPriority="high"
        className="-mx-gutter mb-5 aspect-[2/1] w-[calc(100%+2*var(--spacing-gutter))] max-w-[512px] bg-surface-card object-cover sm:mx-0 sm:w-full sm:max-w-[512px] sm:rounded-card" />}
      {category && <p className="m-0 text-label font-bold uppercase text-accent">{category}</p>}
      <h1 className="display-italic mt-2 mb-3 text-balance text-[28px] leading-tight sm:text-h1 laptop:text-h1-lg">{title}</h1>
      {(author || date) && <p className="m-0 mb-6 border-b border-rule pb-4 text-cell text-fg-secondary">{[author, date].filter(Boolean).join(' · ')}</p>}

      <div className="mx-auto max-w-[70ch]">
        {summary && <p className="mt-0 mb-8 text-xl leading-relaxed text-fg">{summary}</p>}
        {Array.isArray(article.content) && article.content.length > 0 ? (
          article.content.map((block, i) => {
            if (block.type === 'paragraph') return <p key={i} className={prose}>{block.value}</p>;
            if (block.type === 'image') return (
              <figure key={i} className="mx-0 my-8">
                <img src={block.url} alt={block.alt || ''} loading="lazy" decoding="async" className="w-full rounded-card" />
                {block.alt && <figcaption className="mt-2 text-center text-note uppercase text-fg-secondary">{block.alt}</figcaption>}
              </figure>
            );
            if (block.type === 'quote') return (
              <blockquote key={i} className="mx-0 my-8 rounded-card bg-surface-card p-5">
                <p className="display-italic m-0 text-xl leading-snug text-fg">“{block.value}”</p>
                {block.author && <footer className="mt-3 text-label font-bold uppercase text-accent">{block.author}</footer>}
              </blockquote>
            );
            return null;
          })
        ) : typeof article.content === 'string' && article.content.trim() !== '' ? (
          article.content.split('\n').map((paragraph, i) => (paragraph.trim() ? <p key={i} className={prose}>{paragraph}</p> : null))
        ) : null}
      </div>
    </article>
  );
}
