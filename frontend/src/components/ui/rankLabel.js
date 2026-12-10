export const rankLabel = ({ rank, tied = false, title, sub, stat, statLabel }) => `${tied ? 'Joint rank' : 'Rank'} ${rank}, ${title}${sub ? `, ${sub}` : ''}, ${stat} ${statLabel}`;

// Standard competition ranking: players level on the board's number share a rank and the next one skips (1, 2, 2, 4).
// rows are already in board order.
export function competitionRanks(rows) {
  const ranks = [];
  rows.forEach((row, i) => {
    const level = i > 0 && String(row.stat) === String(rows[i - 1].stat);
    ranks.push({ rank: level ? ranks[i - 1].rank : i + 1, tied: false });
    if (level) { ranks[i].tied = true; ranks[i - 1].tied = true; }
  });
  return ranks;
}

// What the rank column shows: "2=" for a shared rank (owner, 2026-12-08).
export const rankText = ({ rank, tied }) => (tied ? `${rank}=` : String(rank));
