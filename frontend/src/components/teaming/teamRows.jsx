/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { Crest } from '../ui/Crest';

export const OFFER_STATUS = {
  pending: 'Pending', accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired',
};

export function TeamName({ team }) {
  const name = team.team ?? team.name;
  return <span className="flex min-w-0 items-center gap-3">
    <Crest size={32} name={name} shortName={team.short_name} logoUrl={team.logo_url} color={team.team_color} />
    <span className="min-w-0 break-words">{name}</span>
  </span>;
}
