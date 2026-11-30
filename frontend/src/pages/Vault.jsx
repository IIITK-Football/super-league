import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { EmptyState, ErrorState, NewsSlider, PillTabs, Skeleton } from '../components/ui';
import { PageHead } from '../components/site/PageHead';
import { NewsArticle } from '../components/NewsArticle';

const CATEGORIES = ['Latest News', 'Official Editorial', 'Match Reports', 'Satire', 'Features']
  .map((name) => ({ key: name, label: name }));

export function Vault() {
  const [category, setCategory] = useState('Latest News');
  const { data, loading, failure, refetch } = useApi(`/news?category=${category}`);
  const stories = data?.data || [];

  let body;
  if (loading) body = <Skeleton shape="news" label="Loading the news" />;
  else if (failure) body = <ErrorState thing="the news" onRetry={refetch} />;
  else if (!stories.length) body = <EmptyState body="No articles found in this category." />;
  else {
    const lead = category === 'Latest News' ? stories.slice(0, 5) : [];
    const rest = stories.slice(lead.length);
    body = (
      <div className="grid gap-8">
        {lead.length > 0 && <NewsSlider stories={lead} />}
      <ul className="m-0 grid list-none gap-x-4 gap-y-8 p-0 sm:grid-cols-2 laptop:grid-cols-3">
        {rest.map((story) => <li key={story.id}><Link to={`/article/${story.id}`} className="block h-full no-underline"><NewsArticle article={story} /></Link></li>)}
      </ul>
      </div>
    );
  }
  return (
    <>
      <PageHead title="Onion Newsletter" />
      <PillTabs tabs={CATEGORIES} value={category} onChange={setCategory} label="News category" idPrefix="news" className="mb-5" />
      <div role="tabpanel" id={`news-panel-${category}`} aria-labelledby={`news-tab-${category}`}>{body}</div>
    </>
  );
}
