import React from 'react';
import { Calendar } from 'lucide-react';

export default function MatchCard({ match, onClick }) {
  return (
    <div 
      onClick={onClick}
      className="bg-surface-card border border-rule hover:border-rule rounded-card p-6 cursor-pointer hover:bg-surface-row-hover transition-all group relative overflow-hidden"
    >
      <div className="flex justify-between items-center text-xs font-bold text-fg-secondary uppercase tracking-normal mb-6">
        <span className="flex items-center gap-2">
          <Calendar size={14} /> 
          {new Date(match.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
        </span>
        <span className={match.status === 'live' ? 'text-danger motion-safe:animate-pulse' : 'text-fg-secondary'}>
          {match.status === 'live' ? `LIVE • ${match.minute || "1'"}` : match.status}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        {/* Home Team */}
        <div className="flex-1 text-right">
          <h3 className="text-xl sm:text-2xl display tracking-normal text-fg truncate">
            {match.home?.name || 'TBA'}
          </h3>
        </div>
        
        {/* Score / VS */}
        <div className="bg-surface-card px-6 py-3 rounded-card border border-rule font-bold text-3xl tabular-nums shrink-0 text-fg">
          {match.status === 'scheduled' ? 'VS' : `${match.home_score || 0} - ${match.away_score || 0}`}
        </div>

        {/* Away Team */}
        <div className="flex-1 text-left">
          <h3 className="text-xl sm:text-2xl display tracking-normal text-fg-secondary truncate">
            {match.away?.name || 'TBA'}
          </h3>
        </div>
      </div>
    </div>
  );
}