import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cameFromAnotherPage } from '../../lib/siteVisit';
import { LeagueProvider } from '../../context/LeagueContext';
import { DivisionHome } from './DivisionHome';
import { FOOTAGE } from './footage';
import { useHomeSettings } from './useHomeSettings';

// The home page as the dictator configured it. It keeps its own division and season, so looking around here does not
// change what the rest of the site shows; following a link into a division does.
export function ConfiguredHome() {
  const [params] = useSearchParams();
  const settings = useHomeSettings();
  const [startDocked] = useState(cameFromAnotherPage);
  // A black stage until the settings say which video and division open, so neither changes after it is shown.
  if (settings === undefined) return <div role="status" aria-label="Loading the home page" className="min-h-screen bg-black" />;
  const footage = settings?.video ? { ...FOOTAGE, ...settings.video } : FOOTAGE;
  return (
    <LeagueProvider transient initialDivision={params.get('division') ?? settings?.currentDivision ?? undefined}>
      <DivisionHome footage={footage} stories={settings?.news} currentDivision={settings?.currentDivision} startDocked={startDocked} />
    </LeagueProvider>
  );
}
