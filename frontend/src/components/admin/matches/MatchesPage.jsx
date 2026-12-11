/* eslint-disable react/prop-types -- this codebase does not use prop-types */
// Matches: the season's fixtures, scoring and prediction grading. The division and season are the ones in the bar;
// the three parts are sub-pages with their own addresses (/dictator/<division>/<season>/matches/<part>).
import { useNavigate } from 'react-router-dom';
import { Choices } from '../../ui';
import { PageHeader } from '../kit';
import { useDashboardScope } from '../kit/scope';
import Fixtures from './Fixtures';
import LiveMatches from './LiveMatches';
import Grading from './Grading';

const PARTS = [{ value: 'fixtures', label: 'Fixtures' }, { value: 'live', label: 'Live' }, { value: 'grading', label: 'Grading' }];
const BODY = { fixtures: Fixtures, live: LiveMatches, grading: Grading };

export default function MatchesPage() {
  const scope = useDashboardScope();
  const navigate = useNavigate();
  const part = PARTS.some((p) => p.value === scope.where.sub) ? scope.where.sub : 'fixtures';
  const Body = BODY[part];
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader title="Matches" />
      <Choices label="Part of Matches" hideLabel choices={PARTS} value={part} onChange={(next) => navigate(scope.seasonPath('matches', next))} />
      <Body key={`${scope.season.id}:${part}`} />
    </div>
  );
}
