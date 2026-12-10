/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { useApi } from '../../../hooks/useApi';
import { Button, Crest, Leaderboard, SeasonSelect, SectionHead } from '../../../components/ui';
import { Block, Loaded } from './Frame';
import { useSectionSeason } from './sectionSeason';

// The season's top predictors. Its own season picker, under the heading, changes this section only.
export function FantasySection({ label, href, request: pageRequest, clubs, division, season, seasons }) {
  const own = useSectionSeason(division, season, seasons);
  const other = useApi(own.query ? `/home/dashboard?${own.query}` : null);
  const request = own.query ? other : pageRequest;
  return (
    <Block>
      <SectionHead title={label} action={<Button variant="primary" href={href} arrow>Play</Button>} className="mb-0 border-b-0 pb-0" />
      <div className="mb-5 mt-3 flex border-b border-outline pb-4">
        <SeasonSelect seasons={seasons} value={own.slug} onChange={own.choose} />
      </div>
      <Loaded request={request} thing="the leaderboard" shape="row">{(data) => (
        <Leaderboard title="Top predictors" more={{ href }} statLabel="points" empty="No predictions graded yet."
          rows={(data?.fantasyTop ?? []).map((u) => ({
            key: u.id, title: u.name, sub: u.flair, stat: u.points,
            crest: u.flair ? <Crest name={u.flair} logoUrl={clubs.byName.get(u.flair)?.logoUrl} color={clubs.byName.get(u.flair)?.color} size={35} /> : null,
          }))} />
      )}</Loaded>
    </Block>
  );
}
