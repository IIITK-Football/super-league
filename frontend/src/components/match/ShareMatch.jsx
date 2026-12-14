/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { CopyLinkButton } from '../ui/CopyLinkButton';

export default function ShareMatch({ division, season, match }) {
  const path = match ? `/matches/${match}` : `/go/${division}/${season}`;
  return <CopyLinkButton key={path} path={path} />;
}
