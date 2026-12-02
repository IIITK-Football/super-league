/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// One story in a list: its picture, category, headline and summary.
export function NewsArticle({ article }) {
  const image = article.image_url || article.imgUrl;
  return (
    <article className="group grid h-full content-start gap-2">
      <span className="block aspect-[2/1] overflow-hidden rounded-card bg-surface-card">
        {image && <img src={image} alt="" loading="lazy" className="size-full object-cover transition-[scale] duration-600 ease-out-expo motion-safe:group-hover:scale-[1.06]" />}
      </span>
      <span className="text-note font-bold uppercase text-fg-secondary">{article.category || 'Official Editorial'}{article.date ? ` · ${new Date(article.date).toLocaleDateString()}` : ''}</span>
      <h3 className="display-italic m-0 text-balance text-xl text-fg group-hover:text-accent">{article.title || article.headline}</h3>
      {(article.summary || article.snippet) && <p className="m-0 line-clamp-2 text-cell text-fg-muted">{article.summary || article.snippet}</p>}
    </article>
  );
}
