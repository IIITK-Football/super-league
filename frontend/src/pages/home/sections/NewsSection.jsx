/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Button, NewsSlider, SectionHead } from '../../../components/ui';
import { useApi } from '../../../hooks/useApi';
import { Block, Loaded } from './Frame';

// `stories` are the dictator's carousel (or the latest five); without settings the latest news is read here.
export function NewsSection({ label, href, stories }) {
  const latest = useApi(stories ? null : '/news?limit=5');
  const news = stories ? { data: { data: stories } } : latest;
  return (
    <Block>
      <SectionHead title={label} action={<Button variant="primary" href={href} arrow>View all news</Button>} />
      <Loaded request={news} thing="the news" shape="card">{(data) => <NewsSlider stories={data} />}</Loaded>
    </Block>
  );
}
