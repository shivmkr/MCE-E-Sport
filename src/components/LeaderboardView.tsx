import React, { useEffect, useState } from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import { GameKey, LeaderboardEntry, PublicSettings } from '../types';
import { fetchPublicLeaderboard } from '../services/tournamentStore';

interface LeaderboardViewProps {
  settings?: PublicSettings | null;
  initialGame?: GameKey;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({ settings, initialGame = 'freefire' }) => {
  const gamesList =
    settings?.games && settings.games.length > 0
      ? settings.games
      : [
          { slug: 'freefire', name: 'Free Fire' },
          { slug: 'bgmi', name: 'BGMI' },
        ];
  const [activeGame, setActiveGame] = useState<GameKey>(initialGame);
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const resolveGameName = (slug: string) =>
    gamesList.find((g) => g.slug === slug)?.name ||
    (slug === 'freefire' ? 'Free Fire' : slug === 'bgmi' ? 'BGMI' : slug.toUpperCase());

  const loadLeaderboard = async (g: GameKey) => {
    setLoading(true);
    try {
      const rowsData = await fetchPublicLeaderboard(g);
      setRows(rowsData);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveGame(initialGame);
  }, [initialGame]);

  useEffect(() => {
    if (gamesList.length > 0 && !gamesList.some((g) => g.slug === activeGame)) {
      setActiveGame(gamesList[0].slug);
    }
  }, [settings?.games]);

  useEffect(() => {
    loadLeaderboard(activeGame);
  }, [activeGame]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="text-xs font-medium text-[#A78BFA]">
            Total Points = Placement Points + Kill Points · Top Teams Win Exciting Prizes
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Official Tournament Leaderboard
          </h1>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Independent standings for every game calculated from verified match results.
          </p>
        </div>

        <div className="flex items-center gap-2 max-w-full shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111827] border border-white/10 overflow-x-auto no-scrollbar max-w-full">
            {gamesList.map((g) => (
              <button
                key={g.slug}
                type="button"
                onClick={() => setActiveGame(g.slug)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                  activeGame === g.slug
                    ? 'btn-esports-primary text-white'
                    : 'btn-glass text-[#9CA3AF] hover:text-white'
                }`}
              >
                {g.name}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadLeaderboard(activeGame)}
            aria-label="Refresh leaderboard"
            className="btn-icon rounded-xl text-[#9CA3AF] hover:text-white shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading leaderboard">
          <div className="hidden md:block bg-esports-card rounded-2xl overflow-hidden border border-white/10">
            <div className="h-11 bg-[#111827] border-b border-white/10" />
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10 last:border-b-0"
              >
                <div className="h-5 w-16 rounded-md skeleton-shimmer" />
                <div className="flex-1 max-w-xs space-y-1.5">
                  <div className="h-4 w-40 rounded skeleton-shimmer" />
                  <div className="h-3 w-28 rounded skeleton-shimmer" />
                </div>
                <div className="h-5 w-10 rounded skeleton-shimmer" />
                <div className="h-5 w-12 rounded skeleton-shimmer" />
                <div className="h-5 w-12 rounded skeleton-shimmer" />
                <div className="h-6 w-14 rounded skeleton-shimmer" />
              </div>
            ))}
          </div>
          <div className="md:hidden space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-32 rounded-xl border border-white/10 skeleton-shimmer"
              />
            ))}
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-esports-card rounded-2xl p-8 text-center space-y-2">
          <Trophy className="w-8 h-8 text-[#A78BFA] mx-auto" />
          <h2 className="font-display text-2xl font-bold text-white">
            No Approved {resolveGameName(activeGame)} Standings Yet
          </h2>
          <p className="text-sm text-[#9CA3AF]">
            Approved squads and verified match results will appear here live as the tournament runs.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Responsive Table */}
          <div className="hidden md:block bg-esports-card rounded-2xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs text-[#9CA3AF] bg-[#111827]">
                  <th className="py-3.5 px-5 font-semibold">Rank</th>
                  <th className="py-3.5 px-5 font-semibold">Team Name</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Matches</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Placement Pts</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Kill Pts</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Total Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-sm">
                {rows.map((row) => {
                  const isFirst = row.rank === 1;
                  const isSecond = row.rank === 2;
                  const isThird = row.rank === 3;
                  return (
                    <tr
                      key={row.teamId}
                      className={`esports-table-row ${
                        isFirst
                          ? 'leaderboard-rank-1'
                          : isSecond
                          ? 'leaderboard-rank-2'
                          : isThird
                          ? 'leaderboard-rank-3'
                          : ''
                      }`}
                    >
                      <td className="py-4 px-5 font-mono font-bold">
                        <span
                          className={
                            isFirst
                              ? 'text-[#F59E0B]'
                              : isSecond
                              ? 'text-[#E2E8F0]'
                              : isThird
                              ? 'text-[#D97706]'
                              : 'text-white'
                          }
                        >
                          #{row.rank}
                        </span>
                      </td>
                      <td className="py-4 px-5">
                        <div className="font-semibold text-white">{row.teamName}</div>
                        <div className="text-xs text-[#9CA3AF]">
                          <span className="font-mono">{row.registrationId}</span> · {row.college}
                        </div>
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-white">
                        {row.matchesPlayed}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-white">
                        {row.placementPoints}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-white">
                        {row.killPoints}
                      </td>
                      <td className="py-4 px-5 text-right font-mono text-lg font-bold text-[#A78BFA]">
                        {row.totalPoints}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Layout (No Horizontal Scroll Required) */}
          <div className="md:hidden space-y-3">
            {rows.map((row) => {
              const isFirst = row.rank === 1;
              const isSecond = row.rank === 2;
              const isThird = row.rank === 3;
              return (
                <div
                  key={row.teamId}
                  className={`bg-esports-card hover-shift rounded-xl p-4 space-y-3 ${
                    isFirst
                      ? 'prize-tier-gold leaderboard-rank-1 border-[#F59E0B]/45'
                      : isSecond
                      ? 'prize-tier-silver leaderboard-rank-2 border-[#CBD5E1]/35'
                      : isThird
                      ? 'prize-tier-bronze leaderboard-rank-3 border-[#D97706]/40'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-mono font-bold ${
                            isFirst
                              ? 'text-[#F59E0B]'
                              : isSecond
                              ? 'text-[#E2E8F0]'
                              : isThird
                              ? 'text-[#D97706]'
                              : 'text-white'
                          }`}
                        >
                          Rank #{row.rank}
                        </span>
                      </div>
                      <h3 className="font-semibold text-white text-base mt-0.5">{row.teamName}</h3>
                      <p className="text-xs text-[#9CA3AF]">
                        <span className="font-mono">{row.registrationId}</span> · {row.college}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block text-[11px] text-[#9CA3AF]">Total</span>
                      <span className="font-mono text-xl font-bold text-[#A78BFA]">
                        {row.totalPoints}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-xs">
                    <div>
                      <span className="text-[#9CA3AF] block">Matches</span>
                      <span className="font-mono font-semibold text-white">{row.matchesPlayed}</span>
                    </div>
                    <div>
                      <span className="text-[#9CA3AF] block">Placement</span>
                      <span className="font-mono font-semibold text-white">{row.placementPoints}</span>
                    </div>
                    <div>
                      <span className="text-[#9CA3AF] block">Kills Pts</span>
                      <span className="font-mono font-semibold text-white">{row.killPoints}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
