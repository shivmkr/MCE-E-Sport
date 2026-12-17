import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, Clock, Compass, Gamepad2, Handshake, Lightbulb, Mail, MapPin, Phone, ShieldCheck, Sparkles, Trophy, Users } from 'lucide-react';
import { AppPage, GameConfig, GameKey, PublicSettings } from '../types';
import { CountUpNumber, ScrollReveal } from './MotionPrimitives';

interface HomeViewProps {
  settings: PublicSettings | null;
  onNavigate: (page: AppPage, options?: { game?: GameKey }) => void;
}

import HERO_IMG from '../assets/images/hero_esports_arena_1797091909798.jpg';
import FF_IMG from '../assets/images/game_freefire_card_1797091910480.jpg';
import BGMI_IMG from '../assets/images/game_bgmi_card_1797091910399.jpg';

function useCountdown(targetIso: string | undefined) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!targetIso) {
      setText('');
      return;
    }
    const update = () => {
      const target = new Date(targetIso).getTime();
      if (Number.isNaN(target)) {
        setText('');
        return;
      }
      const diff = target - Date.now();
      if (diff <= 0) {
        setText('Closing Window Reached');
        return;
      }
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const mins = Math.floor((diff / (1000 * 60)) % 60);
      const secs = Math.floor((diff / 1000) % 60);
      setText(`${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s remaining`);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [targetIso]);
  return text;
}

export const HomeView: React.FC<HomeViewProps> = ({ settings, onNavigate }) => {
  const [heroError, setHeroError] = useState(false);
  const [cardImgErrors, setCardImgErrors] = useState<Record<string, boolean>>({});

  const isLoadingSettings = settings === null;
  const isOpen = settings?.registrationStatus === 'open';
  const defaultFee = 0;
  const defaultMaxTeams = settings?.maxTeamsPerGame ?? 48;
  const countdown = useCountdown(settings?.registrationEnd);

  const fallbackGames: GameConfig[] = [
    {
      slug: 'freefire',
      name: 'Free Fire',
      shortCode: 'FF',
      subtitle: 'Battle Royale Squad',
      teamSize: 4,
      entryFee: defaultFee,
      maxTeams: defaultMaxTeams,
      uidLabel: 'Free Fire UID',
      uidPattern: '^\\d{8,12}$',
      uidHint: '8–12 digits',
      requireRollNo: true,
      customFields: [],
      isActive: true,
      sortOrder: 1,
    },
    {
      slug: 'bgmi',
      name: 'BGMI',
      shortCode: 'BG',
      subtitle: 'Battlegrounds Mobile India',
      teamSize: 4,
      entryFee: defaultFee,
      maxTeams: defaultMaxTeams,
      uidLabel: 'BGMI Character ID',
      uidPattern: '^\\d{9,12}$',
      uidHint: '9–12 digits',
      requireRollNo: true,
      customFields: [],
      isActive: true,
      sortOrder: 2,
    },
  ];

  const gamesList = settings?.games && settings.games.length > 0 ? settings.games : fallbackGames;
  const gameNamesSummary = gamesList.map((g) => g.name).join(' · ');
  const uniqueSizes: number[] = Array.from(new Set<number>(gamesList.map((g) => Number(g.teamSize) || 4)));
  const squadSummary =
    uniqueSizes.length === 1
      ? `${uniqueSizes[0]} ${uniqueSizes[0] === 1 ? 'Player' : 'Players'} per Entry`
      : 'Custom Squad Sizes';
  const hasAnyWinner = Boolean(settings?.winners?.some((w) => Boolean(w.teamName)));

  const processSteps = [
    { num: '01', title: 'Select your game', desc: `Choose from ${gamesList.map((g) => g.name).join(', ')}. Each game runs its own separate bracket and leaderboard.` },
    { num: '02', title: 'Register your squad', desc: 'Submit team info, captain mobile number, Roll Numbers, and all player game IDs — completely free.' },
    { num: '03', title: 'Wait for approval', desc: 'Check your Registration Status page once approved by the committee to view your assigned group.' },
    { num: '04', title: 'Participate in matches', desc: 'Follow the published schedule and join custom tournament rooms on time.' },
    { num: '05', title: 'Check the leaderboard', desc: 'Track verified placement points and kill points across every tournament game.' },
    { num: '06', title: 'Win exciting prizes', desc: 'Top-performing teams in each game division win exciting prizes from the organizing committee.' },
  ];

  return (
    <div className="space-y-20 pb-8">
      {/* Announcement Banner (Dynamic from Admin Settings) */}
      {settings?.announcementText && (
        <div className="bg-[#111827] border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#9CA3AF]">
            <p className="text-white/90 font-medium">{settings.announcementText}</p>
            {isOpen && countdown && (
              <span className="font-mono text-[#A78BFA] font-medium whitespace-nowrap tabular-nums">
                Registration closes: {countdown}
              </span>
            )}
          </div>
        </div>
      )}

      {/* SECTION B: HERO SECTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 animate-fade-up">
        <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#111827] min-h-[460px] lg:min-h-[520px] flex items-center">
          {!heroError ? (
            <img
              src={HERO_IMG}
              alt="College Esports Championship competitive stage"
              referrerPolicy="no-referrer"
              onError={() => setHeroError(true)}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#161E30] via-[#080B14] to-[#1E1B4B]" />
          )}
          <div className="hero-aurora absolute inset-0" aria-hidden="true" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080B14]/95 via-[#080B14]/82 to-[#080B14]/45" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B14] via-transparent to-transparent" />

          <div className="relative z-10 w-full p-6 sm:p-10 lg:p-14 max-w-4xl space-y-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium text-[#A78BFA]">
              <span>{gameNamesSummary}</span>
              <span aria-hidden="true">·</span>
              <span>{squadSummary}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-white">Free Entry</span>
            </div>

            <h1
              className="font-display font-bold text-white uppercase leading-[1.03]"
              style={{ fontSize: 'clamp(2.25rem, 4.5vw, 3.85rem)', textWrap: 'balance' }}
            >
              {settings?.tournamentName || 'COLLEGE ESPORTS CHAMPIONSHIP'}
            </h1>

            <p className="text-xs sm:text-sm font-medium text-[#9CA3AF]">
              Organized by{' '}
              <span className="text-white font-semibold">
                {settings?.organizerInfo || 'Department of CSE'}
              </span>
              <span className="mx-2 text-[#A78BFA]" aria-hidden="true">×</span>
              In Collaboration with{' '}
              <span className="text-[#A78BFA] font-semibold">TDSO</span>
            </p>

            <p className="text-base sm:text-lg text-[#9CA3AF] max-w-xl leading-relaxed">
              Compete. Dominate. Become the Champion. Official campus battleground across{' '}
              {gamesList.map((g) => g.name).join(', ')} with free registration, separate standings,
              and exciting prizes for top teams.
            </p>

            {/* Clean inline dynamic metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 pb-3 border-y border-white/10 text-sm">
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                <div>
                  <span className="block text-[11px] text-[#9CA3AF]">Match Dates</span>
                  <span className="font-mono text-white font-medium">
                    {settings?.tournamentDate || '18 Dec & 19 Dec 2026'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#A78BFA] shrink-0" />
                <div>
                  <span className="block text-[11px] text-[#9CA3AF]">Registration Deadline</span>
                  <span className="font-mono text-white font-medium">
                    {settings?.registrationEnd
                      ? new Date(settings.registrationEnd).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : 'TBA'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#3B82F6] shrink-0" />
                <div>
                  <span className="block text-[11px] text-[#9CA3AF]">Venue</span>
                  <span className="text-white font-medium line-clamp-1">
                    {settings?.venue || 'Campus Arena'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                {isOpen ? (
                  <span className="live-dot shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#EF4444]" />
                )}
                <div>
                  <span className="block text-[11px] text-[#9CA3AF]">Registration Status</span>
                  <span className={`font-semibold ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                    {isOpen ? 'Open for Squads' : 'Closed (Pending Clearance)'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="btn-esports-primary btn-hero-glow btn-arrow-slide px-6 py-3 rounded-lg text-sm font-semibold inline-flex items-center gap-2 min-h-[44px]"
              >
                <span>Register Your Team</span>
                <ArrowRight className="w-4 h-4 btn-arrow-icon" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('rules')}
                className="btn-glass px-6 py-3 rounded-lg text-sm font-semibold text-white min-h-[44px]"
              >
                View Tournament Rules
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION C: DYNAMIC FEATURED GAMES */}
      <ScrollReveal>
        <section id="games-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
                Featured Tournament Games
              </h2>
              <p className="text-sm sm:text-base text-[#9CA3AF] mt-1">
                Independent registrations, separate brackets, and dedicated leaderboards for each title.
              </p>
            </div>
            <p className="text-xs sm:text-sm text-[#9CA3AF]">
              Free registration for all games
            </p>
          </div>

          {isLoadingSettings ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8" aria-label="Loading tournament games">
              {[0, 1].map((n) => (
                <div key={n} className="bg-esports-card rounded-2xl overflow-hidden">
                  <div className="aspect-16/10 skeleton-shimmer" />
                  <div className="p-6 sm:p-8 space-y-4">
                    <div className="h-4 w-40 rounded skeleton-shimmer" />
                    <div className="h-8 w-64 rounded skeleton-shimmer" />
                    <div className="h-14 w-full rounded-xl skeleton-shimmer" />
                    <div className="h-11 w-full rounded-lg skeleton-shimmer" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
              {gamesList.map((g, idx) => {
                const count = settings?.counts?.[g.slug]?.registered ?? 0;
                const maxTeams = g.maxTeams || defaultMaxTeams;
                const pct = Math.min(100, Math.round((count / Math.max(1, maxTeams)) * 100));
                const staticArt = g.slug === 'freefire' ? FF_IMG : g.slug === 'bgmi' ? BGMI_IMG : null;
                const showImage = Boolean(staticArt && !cardImgErrors[g.slug]);

                return (
                  <article
                    key={g.slug}
                    className="bg-esports-card bg-esports-card-hover game-card-interactive rounded-2xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative aspect-16/10 bg-[#111827] overflow-hidden">
                        {showImage && staticArt ? (
                          <img
                            src={staticArt}
                            alt={`${g.name} Championship`}
                            referrerPolicy="no-referrer"
                            onError={() => setCardImgErrors((prev) => ({ ...prev, [g.slug]: true }))}
                            className="w-full h-full object-cover game-card-img"
                          />
                        ) : (
                          <div
                            className={`w-full h-full flex flex-col items-center justify-center gap-3 p-6 game-card-img ${
                              idx % 2 === 0
                                ? 'bg-gradient-to-br from-[#2E1065] via-[#161E30] to-[#080B14]'
                                : 'bg-gradient-to-br from-[#1E3A8A] via-[#161E30] to-[#080B14]'
                            }`}
                          >
                            <Gamepad2 className="w-12 h-12 text-[#A78BFA]/80" />
                            <span className="font-display text-3xl sm:text-4xl font-bold text-white/90 uppercase tracking-wide text-center">
                              {g.name}
                            </span>
                            <span className="font-mono text-xs text-[#A78BFA] uppercase">
                              Division Code · {g.shortCode}
                            </span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#161E30] via-[#161E30]/20 to-transparent" />
                      </div>

                      <div className="p-6 sm:p-8 space-y-5">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#A78BFA]">
                            <span>
                              {g.subtitle || 'Official Division'} · ID Prefix {g.shortCode}
                            </span>
                            <span className={`inline-flex items-center gap-1.5 font-semibold ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                              {isOpen && <span className="live-dot" aria-hidden="true" />}
                              <span>{isOpen ? 'Registration Open' : 'Registration Closed'}</span>
                            </span>
                          </div>
                          <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                            {g.name} Championship
                          </h3>
                        </div>

                        <div className="grid grid-cols-3 gap-4 py-4 border-y border-white/10 text-sm">
                          <div>
                            <span className="block text-xs text-[#9CA3AF]">Format</span>
                            <span className="font-semibold text-white">
                              {g.teamSize}-Player {g.teamSize === 1 ? 'Solo' : 'Squad'}
                            </span>
                          </div>
                          <div>
                            <span className="block text-xs text-[#9CA3AF]">Entry</span>
                            <span className="font-mono font-semibold text-[#22C55E]">Free</span>
                          </div>
                          <div>
                            <span className="block text-xs text-[#9CA3AF]">Slots Filled</span>
                            <span className="font-mono font-semibold text-white">
                              <CountUpNumber value={count} /> / {maxTeams}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs text-[#9CA3AF]">
                            <span>Registration Capacity</span>
                            <span className="font-mono">{pct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-[#080B14] progress-bar-track">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r progress-bar-glow-tip ${
                                idx % 2 === 0 ? 'from-[#8B5CF6] to-[#3B82F6]' : 'from-[#3B82F6] to-[#8B5CF6]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-6 sm:px-8 pb-6 sm:pb-8 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onNavigate('register', { game: g.slug })}
                        className="btn-esports-primary btn-arrow-slide flex-1 px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
                      >
                        <span>Register for {g.name}</span>
                        <ArrowRight className="w-4 h-4 btn-arrow-icon" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('leaderboard', { game: g.slug })}
                        className="btn-glass px-4 py-3 rounded-lg text-sm font-medium text-white min-h-[44px]"
                      >
                        Leaderboard
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* SECTION D: PRIZE POOL */}
      <ScrollReveal delayMs={60}>
        <section id="prizes-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
                Prize Pool
              </h2>
              <p className="text-sm sm:text-base text-[#9CA3AF] mt-1">
                Compete against the best squads on campus — top teams in every game division win exciting prizes.
              </p>
            </div>
            <p className="text-xs text-[#9CA3AF]">
              Exciting prizes for top teams
            </p>
          </div>

          {isLoadingSettings ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {[0, 1].map((n) => (
                <div key={n} className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-4">
                  <div className="h-7 w-44 rounded skeleton-shimmer" />
                  <div className="h-24 rounded-xl skeleton-shimmer" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {gamesList.map((g) => (
                <div key={g.slug} className="bg-esports-card bg-esports-card-hover rounded-2xl p-6 sm:p-8 space-y-6">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-medium text-[#A78BFA]">
                        {g.name} Division
                      </span>
                      <h3 className="font-display text-2xl font-bold text-white">
                        {g.name} Prizes
                      </h3>
                    </div>
                    <Trophy className="w-6 h-6 text-[#A78BFA] shrink-0" />
                  </div>

                  <div className="prize-tier-gold rounded-xl bg-[#111827]/70 border border-white/10 p-5 space-y-1.5">
                    <span className="text-xs font-medium text-[#A78BFA] uppercase tracking-wider block">
                      Top Teams
                    </span>
                    <div className="font-display text-2xl sm:text-3xl font-bold text-[#F59E0B]">
                      Win Exciting Prizes
                    </div>
                    <p className="text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
                      Awarded to top-performing {g.name} squads after official tournament matches.
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Top Teams Announcement when populated by Admin */}
          {hasAnyWinner && (
            <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
              <h3 className="font-display text-2xl font-bold text-white">
                Top Teams
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {gamesList.map((g) => {
                  const announced = (settings?.winners || []).filter(
                    (x) => x.game === g.slug && Boolean(x.teamName)
                  );
                  return (
                    <div key={g.slug} className="space-y-3">
                      <div className="text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">
                        {g.name}
                      </div>
                      {announced.length === 0 ? (
                        <p className="text-sm text-[#9CA3AF] py-2">To Be Decided</p>
                      ) : (
                        <div className="space-y-2 text-sm">
                          {announced.map((entry, idx) => (
                            <div
                              key={`${g.slug}-${entry.registrationId || idx}`}
                              className="flex items-center justify-between py-2 border-b border-white/10 last:border-b-0"
                            >
                              <span className="text-[#9CA3AF]">Top Team</span>
                              <span className="font-semibold text-white">
                                {entry.teamName} ({entry.registrationId})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* SECTION E: TOURNAMENT HIGHLIGHTS */}
      <ScrollReveal delayMs={70}>
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="font-display text-3xl font-bold text-white">
                Tournament Standards &amp; Highlights
              </h2>
              <p className="text-sm text-[#9CA3AF] leading-relaxed">
                Structured under verified college sports governance with strict anti-cheat checks,
                fair squad approval, and transparent match scoring.
              </p>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <Users className="w-4 h-4 text-[#8B5CF6]" />
                  <span>Verified College Rosters</span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Every registered squad fields eligible college players with valid Roll Numbers and game UIDs.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <Trophy className="w-4 h-4 text-[#3B82F6]" />
                  <span>Competitive Matches</span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Group-stage and final lobbies conducted separately for each active tournament game.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
                  <span>Fair Gameplay &amp; Audit</span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Duplicate UIDs, unauthorized emulators, and third-party tools result in disqualification.
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <Calendar className="w-4 h-4 text-[#A78BFA]" />
                  <span>Exciting Prizes for Top Teams</span>
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Top-performing squads in every game division win exciting prizes from the organizing committee.
                </p>
              </div>
            </div>
          </div>
        </section>
      </ScrollReveal>

      {/* SECTION F: TOURNAMENT PROCESS */}
      <ScrollReveal delayMs={80}>
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="border-b border-white/10 pb-5">
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
              How Registration &amp; Competition Work
            </h2>
            <p className="text-sm sm:text-base text-[#9CA3AF] mt-1">
              Follow these six simple steps from squad registration to prize distribution.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {processSteps.map((step, i) => (
              <ScrollReveal key={step.num} delayMs={i * 65}>
                <div className="bg-esports-card bg-esports-card-hover rounded-xl p-5 space-y-2.5 h-full">
                  <div className="font-mono text-sm font-bold text-[#A78BFA]">{step.num}.</div>
                  <h3 className="text-base font-semibold text-white">{step.title}</h3>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">{step.desc}</p>
                </div>
              </ScrollReveal>
            ))}
          </div>
        </section>
      </ScrollReveal>

      {/* SECTION F2: IN COLLABORATION WITH TDSO */}
      <ScrollReveal delayMs={70}>
        <section id="tdso-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-10 space-y-8 relative overflow-hidden">
            <div
              className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#8B5CF6]/10 blur-3xl"
              aria-hidden="true"
            />

            <div className="relative flex flex-col md:flex-row md:items-start justify-between gap-6 border-b border-white/10 pb-6">
              <div className="space-y-2 max-w-3xl">
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">
                  <Handshake className="w-4 h-4 shrink-0" />
                  <span>In Collaboration With · {settings?.organizerInfo || 'Department of CSE'} × TDSO</span>
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
                  Technical Deliberation Students&apos; Organisation (TDSO)
                </h2>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm pt-1">
                  <span className="font-mono text-[#A78BFA] font-medium">
                    Think • Deliberate • Lead • Transform
                  </span>
                  <span className="text-white/25" aria-hidden="true">|</span>
                  <span className="text-white/85 font-medium">
                    Students Today, Leaders Tomorrow.
                  </span>
                </div>
              </div>

              <div className="shrink-0 w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#080B14] border border-[#8B5CF6]/50 shadow-[0_0_24px_rgba(139,92,246,0.3)] flex flex-col items-center justify-center">
                <span className="font-display text-xl sm:text-2xl font-bold tracking-wider bg-gradient-to-r from-[#A78BFA] to-[#3B82F6] bg-clip-text text-transparent">
                  TDSO
                </span>
                <span className="text-[9px] font-mono uppercase tracking-widest text-[#9CA3AF]">
                  Partner
                </span>
              </div>
            </div>

            <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-6 space-y-4 text-sm text-[#9CA3AF] leading-relaxed">
                <p>
                  <strong className="text-white font-semibold">
                    Technical Deliberation Students&apos; Organisation (TDSO)
                  </strong>{' '}
                  is a student-led, non-political organisation committed to empowering students
                  through technology, innovation, leadership, skill development, and social
                  engagement.
                </p>
                <p>
                  TDSO builds a collaborative platform where students from different colleges and
                  institutions connect, exchange ideas, showcase their talents, explore
                  opportunities, and develop practical skills beyond traditional classroom
                  education.
                </p>
                <p>
                  With a vision to connect and empower students across Bihar and beyond, TDSO
                  fosters a strong student community championing creativity, teamwork, innovation,
                  and responsible leadership.
                </p>
                <p className="text-white/90 font-medium border-l-2 border-[#8B5CF6] pl-4 py-0.5">
                  &ldquo;Every student deserves the opportunity to learn, grow, compete, and
                  lead.&rdquo;
                </p>
              </div>

              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#111827]/80 border border-white/10 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-white font-semibold text-sm">
                    <Lightbulb className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                    <span>Tech &amp; Innovation</span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Technical events, workshops, and hackathons bridging academic learning with
                    practical exposure.
                  </p>
                </div>

                <div className="rounded-xl bg-[#111827]/80 border border-white/10 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-white font-semibold text-sm">
                    <Compass className="w-4 h-4 text-[#3B82F6] shrink-0" />
                    <span>Leadership &amp; Skills</span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Leadership programmes and skill development shaping confident, responsible
                    future leaders.
                  </p>
                </div>

                <div className="rounded-xl bg-[#111827]/80 border border-white/10 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-white font-semibold text-sm">
                    <Users className="w-4 h-4 text-[#A78BFA] shrink-0" />
                    <span>Student Community</span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Competitions connecting students across Bihar and beyond to collaborate and
                    showcase talent.
                  </p>
                </div>

                <div className="rounded-xl bg-[#111827]/80 border border-white/10 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-white font-semibold text-sm">
                    <Sparkles className="w-4 h-4 text-[#22C55E] shrink-0" />
                    <span>Career &amp; Social Impact</span>
                  </div>
                  <p className="text-xs text-[#9CA3AF] leading-relaxed">
                    Career guidance and social initiatives opening doors beyond traditional
                    classrooms.
                  </p>
                </div>
              </div>
            </div>

            <div className="relative pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <p className="text-white/90 font-medium">
                TDSO – Building Connections, Creating Opportunities, Empowering Tomorrow&apos;s Leaders.
              </p>
              <span className="text-[#A78BFA] font-mono shrink-0">
                Official Collaboration Partner
              </span>
            </div>
          </div>
        </section>
      </ScrollReveal>

      {/* SECTION G: TOURNAMENT CONTACT & ORGANIZER DESK */}
      <ScrollReveal delayMs={70}>
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-white">
                Organizer Desk &amp; Helpdesk
              </h2>
              <p className="text-sm text-[#9CA3AF]">
                Organized by{' '}
                <span className="text-white font-medium">
                  {settings?.organizerInfo || 'Department of CSE'}
                </span>{' '}
                · In Collaboration with{' '}
                <span className="text-[#A78BFA] font-medium">TDSO</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs sm:text-sm text-white">
                <span className="inline-flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#A78BFA]" />
                  <span>{settings?.contactEmail || 'shivamkumarsv616@gmail.com'}</span>
                </span>
                <span className="inline-flex items-center gap-2 font-mono">
                  <Phone className="w-4 h-4 text-[#3B82F6]" />
                  <span>{settings?.contactPhone || '8578828580'}</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('support')}
                className="btn-glass px-5 py-2.5 rounded-lg text-sm font-semibold text-white min-h-[44px]"
              >
                Contact Support
              </button>
              <button
                type="button"
                onClick={() => onNavigate('status')}
                className="btn-glass px-5 py-2.5 rounded-lg text-sm font-medium text-[#9CA3AF] hover:text-white min-h-[44px]"
              >
                Check Team Status
              </button>
            </div>
          </div>
        </section>
      </ScrollReveal>
    </div>
  );
};
