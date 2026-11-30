import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cameFromAnotherPage } from '../../lib/siteVisit';
import { LeagueProvider } from '../../context/LeagueContext';
import { DivisionHome } from './DivisionHome';
import { PageSkeleton } from '../../components/ui/states';
import { FOOTAGE } from './footage';
import { useHomeSettings } from './useHomeSettings';

// The home page as the dictator configured it. It keeps its own division and season, so looking around here does not
// change what the rest of the site shows; following a link into a division does.
export function ConfiguredHome() {
  const [params] = useSearchParams();
  const settings = useHomeSettings();
  const [startDocked] = useState(cameFromAnotherPage);
  // A black stage until the settings say which video and division open, so neither changes after it is shown.
  // Opening on the footage waits on black, which the video then fades up from; a docked arrival shows the page's boxes.
  if (settings === undefined) {
    return startDocked ? <PageSkeleton label="Loading the home page" delay={0} /> : <div role="status" aria-label="Loading the home page" className="min-h-screen bg-black" />;
  }
  const footage = settings?.video ? { ...FOOTAGE, ...settings.video } : FOOTAGE;
  return (
    <LeagueProvider transient initialDivision={params.get('division') ?? settings?.currentDivision ?? undefined}>
      <DivisionHome footage={footage} stories={settings?.news} currentDivision={settings?.currentDivision} startDocked={startDocked} />
    </LeagueProvider>
  );
}
