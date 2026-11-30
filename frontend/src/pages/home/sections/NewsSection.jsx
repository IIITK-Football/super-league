/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Button, NewsSlider, SectionHead } from '../../../components/ui';
import { useApi } from '../../../hooks/useApi';
import { Block, Loaded } from './Frame';

export function NewsSection({ label, href }) {
  const news = useApi('/news?limit=5');
  return (
    <Block>
      <SectionHead title={label} action={<Button variant="primary" href={href} arrow>View all news</Button>} />
      <Loaded request={news} thing="the news" shape="card">{(data) => <NewsSlider stories={data} />}</Loaded>
    </Block>
  );
}
