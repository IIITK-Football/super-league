import { useAuth } from '../context/AuthContext';
import { FifaPrediction } from './FifaPrediction';
import { Onboarding } from './Onboarding';

// The finished World Cup, kept as its own archive at /wc and reached from the menu. A signed-in account without a
// champion pick is asked for one, as before.
export function WorldCup() {
  const { user, profile } = useAuth();
  if (user && !profile?.wc_team_flair) return <Onboarding worldCup />;
  return <FifaPrediction />;
}
