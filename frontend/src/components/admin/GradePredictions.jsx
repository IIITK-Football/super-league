import React, { useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { API_BASE_URL } from '../../lib/api';
import { Calculator, Loader2, CheckCircle2, RefreshCw, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { DivisionSwitch } from './DivisionSwitch';
import { Skeleton } from '../ui/states';
import { Notice, useConfirm } from './kit';

export default function GradePredictions() {
  const confirm = useConfirm();
  const [outcome, setOutcome] = useState(null); // { tone, text }
  // Empty until the division switch loads and selects the first division (or the dictator picks another).
  const [division, setDivision] = useState('');
  const { data: resp, refetch, loading: fetchLoading } = useApi(`/admin/matches?status=completed&division=${division}`);
  const matches = resp?.data || [];
  
  const [gradingId, setGradingId] = useState(null);
  const [isRegradingAll, setIsRegradingAll] = useState(false);

  const handleRegradeAll = async () => {
    if (!(await confirm({ title: 'Regrade every prediction?', body: 'Points are recalculated for every prediction in the database and the leaderboard is synchronised. It may take a few seconds.', confirmLabel: 'Regrade all', danger: true }))) return;
    setOutcome(null);
    
    setIsRegradingAll(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const API_URL = API_BASE_URL;
      
      const res = await fetch(`${API_URL}/admin/predictions/regrade-all`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      
      const result = await res.json();
      if (result.success) {
        setOutcome({ tone: 'good', text: result.message });
        refetch();
      } else {
        setOutcome({ tone: 'bad', text: result.message });
      }
    } catch (err) {
      console.error(err);
      setOutcome({ tone: 'bad', text: 'The regrade did not finish. Try again.' });
    } finally {
      setIsRegradingAll(false);
    }
  };

  // Split matches into two categories
  const pendingMatches = matches.filter(m => !m.is_graded);
  const gradedMatches = matches.filter(m => m.is_graded);

  const handleGrade = async (matchId, matchName) => {
    if (!(await confirm({ title: `Grade predictions for ${matchName}?`, confirmLabel: 'Grade' }))) return;
    setOutcome(null);
    
    setGradingId(matchId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const API_URL = API_BASE_URL;
      
      const res = await fetch(`${API_URL}/admin/predictions/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ match_id: matchId })
      });
      
      const result = await res.json();
      if (result.success) {
        setOutcome({ tone: 'good', text: result.message });
        refetch(); // Refresh the list so the match moves to the "Graded" section!
      } else {
        setOutcome({ tone: 'bad', text: result.message });
      }
    } catch (err) {
      console.error(err);
      setOutcome({ tone: 'bad', text: 'Grading did not finish. Try again.' });
    } finally {
      setGradingId(null);
    }
  };

  // Reusable Match Row Component
  const MatchRow = ({ m, isGraded }) => (
    <div className={`border rounded-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${isGraded ? (m.needs_regrade ? 'bg-surface-card border-accent' : 'bg-surface-card border-rule opacity-70') : 'bg-surface-card border-rule hover:bg-surface-row-hover'}`}>
      <div>
        <div className="flex items-center gap-3 mb-1">
          <span className={`text-note px-2 py-0.5 rounded display tracking-normal ${isGraded ? 'bg-surface-input text-fg-secondary' : 'bg-surface-card text-fg'}`}>
            {isGraded ? 'Graded' : 'Action Required'}
          </span>
          {isGraded && m.needs_regrade && (
            <span className="text-note px-2 py-0.5 rounded display tracking-normal bg-surface-card text-accent" title="The match events changed after grading">Needs regrade</span>
          )}
          {/* Fixed the Invalid Date bug here! */}
          <span className="text-xs text-fg-secondary font-mono">
            {m.date ? new Date(m.date).toLocaleDateString() : 'Date TBD'}
          </span>
        </div>
        <h3 className="display m-0 text-card-title">
          {m.home_team_name} <span className={isGraded ? "text-fg-secondary mx-1" : "text-accent mx-1"}>{m.home_score} - {m.away_score}</span> {m.away_team_name}
        </h3>
      </div>

      <button 
        onClick={() => handleGrade(m.id, `${m.home_team_name} vs ${m.away_team_name}`)}
        disabled={gradingId !== null}
        className={`flex items-center justify-center gap-2 px-6 py-3 rounded-input display tracking-normal text-xs transition-colors disabled:opacity-50 min-w-[180px] ${
          isGraded 
            ? 'bg-surface-card hover:bg-surface-row-hover text-fg-muted border border-rule' 
            : 'bg-accent hover:bg-[#F9D992] text-fg-on-accent'
        }`}
      >
        {gradingId === m.id ? (
          <><Loader2 size={16} className="animate-spin" /> Processing...</>
        ) : isGraded ? (
          <><RefreshCw size={16} /> Re-Grade</>
        ) : (
          <><Calculator size={16} /> Grade Match</>
        )}
      </button>
    </div>
  );

  return (
    <div className=" space-y-8 animate-in fade-in duration-500 pb-20">
      
      <div className="flex justify-center mb-4">
        <DivisionSwitch value={division} onChange={setDivision} />
      </div>

      <div className="bg-surface-card border border-rule rounded-card p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-8 border-b border-rule pb-4">
          <Calculator className="text-accent" size={24} />
          <div className="flex-1">
            <h2 className="sr-only">Grade Fantasy Predictions</h2>
            <p className="text-fg-secondary text-xs font-bold uppercase tracking-normal mt-1">Run point calculations for completed matches</p>
          </div>
          <button
            onClick={handleRegradeAll}
            disabled={isRegradingAll}
            className="flex items-center gap-2 px-4 py-2 bg-surface-card hover:bg-surface-row-hover text-danger border border-danger rounded-input text-note display tracking-normal transition-all disabled:opacity-50"
          >
            {isRegradingAll ? (
              <><Loader2 size={14} className="animate-spin" /> Processing...</>
            ) : (
              <><AlertTriangle size={14} /> Regrade All Scores</>
            )}
          </button>
        </div>

        <div className="mb-6"><Notice tone={outcome?.tone}>{outcome?.text}</Notice></div>

        {fetchLoading ? (
           <Skeleton shape="card" count={3} label="Loading matches" />
        ) : matches.length === 0 ? (
          <div className="text-center py-12 border border-rule rounded-card bg-surface-card">
            <span className="text-fg-secondary font-bold uppercase tracking-normal text-sm">No completed matches found.</span>
          </div>
        ) : (
          <div className="space-y-10">
            
            {/* Section 1: Pending */}
            <div>
              <h3 className="flex items-center gap-2 display m-0 text-card-title mb-4">
                <span className="w-2 h-2 rounded-full bg-danger motion-safe:animate-pulse"></span>
                Pending Grades ({pendingMatches.length})
              </h3>
              {pendingMatches.length === 0 ? (
                <p className="text-fg-secondary text-xs font-bold uppercase tracking-normal border border-dashed border-rule p-4 rounded-card text-center">All caught up!</p>
              ) : (
                <div className="space-y-4">
                  {pendingMatches.map(m => <MatchRow key={m.id} m={m} isGraded={false} />)}
                </div>
              )}
            </div>

            {/* Section 2: Already Graded */}
            {gradedMatches.length > 0 && (
              <div>
                <h3 className="flex items-center gap-2 display m-0 text-card-title mb-4">
                  <CheckCircle2 size={16} className="text-fg" />
                  Already Graded ({gradedMatches.length})
                </h3>
                <div className="space-y-4">
                  {gradedMatches.map(m => <MatchRow key={m.id} m={m} isGraded={true} />)}
                </div>
              </div>
            )}

          </div>
        )}
      </div>
    </div>
  );
}
