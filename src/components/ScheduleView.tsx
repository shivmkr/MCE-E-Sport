import React, { useEffect, useState } from 'react';
import { Calendar, Clock, RefreshCw } from 'lucide-react';
import { GameKey, MatchScheduleItem, PublicSettings } from '../types';
import { fetchPublicMatches } from '../services/tournamentStore';

interface ScheduleViewProps {
  settings?: PublicSettings | null;
  initialGame?: GameKey;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({ settings, initialGame = 'freefire' }) => {
  const gamesList =
    settings?.games && settings.games.length > 0
      ? settings.games
      : [
          { slug: 'freefire', name: 'Free Fire' },
          { slug: 'bgmi', name: 'BGMI' },
        ];
  const [activeGame, setActiveGame] = useState<GameKey>(initialGame);
  const [matches, setMatches] = useState<MatchScheduleItem[]>([]);
  const [published, setPublished] = useState(true);
  const [loading, setLoading] = useState(true);

  const resolveGameName = (slug: string) =>
    gamesList.find((g) => g.slug === slug)?.name ||
    (slug === 'freefire' ? 'Free Fire' : slug === 'bgmi' ? 'BGMI' : slug.toUpperCase());

  const loadMatches = async (g: GameKey) => {
    setLoading(true);
    try {
      const res = await fetchPublicMatches(g);
      setPublished(res.published);
      setMatches(res.matches || []);
    } catch {
      setMatches([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (gamesList.length > 0 && !gamesList.some((g) => g.slug === activeGame)) {
      setActiveGame(gamesList[0].slug);
    }
  }, [settings?.games]);

  useEffect(() => {
    loadMatches(activeGame);
  }, [activeGame]);

  const statusBadgeColor = (status: MatchScheduleItem['status']) => {
    switch (status) {
      case 'live':
        return 'text-[#22C55E]';
      case 'completed':
        return 'text-[#A78BFA]';
      case 'postponed':
        return 'text-[#EF4444]';
      default:
        return 'text-[#3B82F6]';
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="text-xs font-medium text-[#A78BFA]">
            Official Lobby Timetable · Published by Administrators
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Match Schedule
          </h1>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Separate lobby schedules for every active tournament game · Matches on{' '}
            {settings?.tournamentDate || '18 Dec & 19 Dec 2026'}.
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
            onClick={() => loadMatches(activeGame)}
            aria-label="Refresh match schedule"
            className="btn-glass btn-icon p-2.5 rounded-xl text-[#9CA3AF] hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!published ? (
        <div className="bg-esports-card rounded-2xl p-8 text-center space-y-2">
          <h2 className="font-display text-2xl font-bold text-white">
            Match Schedule Not Yet Published
          </h2>
          <p className="text-sm text-[#9CA3AF] max-w-lg mx-auto">
            The organizing committee will publish group assignments and match timings once team
            registrations are finalized.
          </p>
        </div>
      ) : loading ? (
        <div className="space-y-4" aria-label="Loading match schedule">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-esports-card rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row justify-between gap-4">
              <div className="space-y-2.5 flex-1">
                <div className="h-3.5 w-44 rounded skeleton-shimmer" />
                <div className="h-7 w-36 rounded skeleton-shimmer" />
                <div className="h-3.5 w-64 rounded skeleton-shimmer" />
              </div>
              <div className="space-y-2 md:items-end flex flex-col">
                <div className="h-4 w-28 rounded skeleton-shimmer" />
                <div className="h-4 w-24 rounded skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="bg-esports-card rounded-2xl p-8 text-center space-y-2">
          <h2 className="font-display text-2xl font-bold text-white">
            No {resolveGameName(activeGame)} Matches Scheduled Yet
          </h2>
          <p className="text-sm text-[#9CA3AF]">
            Check back soon for upcoming lobby dates and times.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {matches.map((m) => (
            <article
              key={m.id}
              className="bg-esports-card bg-esports-card-hover rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-[#A78BFA]">
                    {resolveGameName(m.game)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-white">{m.groupId}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`inline-flex items-center gap-1.5 font-semibold uppercase ${statusBadgeColor(m.status)}`}>
                    {m.status === 'live' && <span className="live-dot" aria-hidden="true" />}
                    <span>{m.status}</span>
                  </span>
                </div>
                <h2 className="font-display text-2xl font-bold text-white">
                  Match #{m.matchNumber}
                </h2>
                {m.instructions && (
                  <p className="text-xs sm:text-sm text-[#9CA3AF]">{m.instructions}</p>
                )}
                {m.participatingTeams.length > 0 && (
                  <p className="text-xs font-mono text-[#9CA3AF]">
                    Teams: {m.participatingTeams.join(', ')}
                  </p>
                )}
              </div>

              <div className="flex sm:flex-row md:flex-col items-start md:items-end gap-4 md:gap-1.5 shrink-0 text-sm">
                <div className="flex items-center gap-2 text-white font-mono">
                  <Calendar className="w-4 h-4 text-[#8B5CF6]" />
                  <span>{m.matchDate}</span>
                </div>
                <div className="flex items-center gap-2 text-[#9CA3AF] font-mono">
                  <Clock className="w-4 h-4 text-[#3B82F6]" />
                  <span>{m.matchTime}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
