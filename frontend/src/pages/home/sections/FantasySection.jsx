/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Button, Crest, Leaderboard, SectionHead } from '../../../components/ui';
import { Block, Loaded } from './Frame';

export function FantasySection({ label, href, request, clubs }) {
  return (
    <Block>
      <SectionHead title={label} action={<Button variant="primary" href={href} arrow>Play</Button>} />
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
