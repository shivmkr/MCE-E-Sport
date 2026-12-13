import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, Clock, Gamepad2, Mail, MapPin, Phone, ShieldCheck, Trophy, Users } from 'lucide-react';
import { AppPage, GameConfig, GameKey, PublicSettings } from '../types';
import { formatINR } from '../utils/api';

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
      setText(`${days}d ${hours}h ${mins}m remaining`);
    };
    update();
    const id = setInterval(update, 30000);
    return () => clearInterval(id);
  }, [targetIso]);
  return text;
}

export const HomeView: React.FC<HomeViewProps> = ({ settings, onNavigate }) => {
  const [heroError, setHeroError] = useState(false);
  const [cardImgErrors, setCardImgErrors] = useState<Record<string, boolean>>({});

  const isOpen = settings?.registrationStatus === 'open';
  const defaultFee = settings?.entryFee ?? 99;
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
  const uniqueFees: number[] = Array.from(new Set<number>(gamesList.map((g) => Number(g.entryFee) || 0)));
  const feeSummary =
    uniqueFees.length === 1
      ? `₹${uniqueFees[0]} / Team`
      : `From ₹${Math.min(...uniqueFees)} / Team`;

  const hasAnyWinner = Boolean(settings?.winners?.some((w) => Boolean(w.teamName)));

  const processSteps = [
    { num: '01', title: 'Select your game', desc: `Choose from ${gamesList.map((g) => g.name).join(', ')}. Each game runs its own separate bracket and leaderboard.` },
    { num: '02', title: 'Register your squad', desc: 'Submit team info, captain mobile number, Roll Numbers, and all player game IDs.' },
    { num: '03', title: 'Scan & pay via QR', desc: `Scan the tournament UPI QR code to pay your squad entry fee (from ₹${Math.min(...uniqueFees)}, not per player) and enter your UTR.` },
    { num: '04', title: 'Wait for verification', desc: 'Organizing committee verifies your transaction against the official payment record.' },
    { num: '05', title: 'Receive team confirmation', desc: 'Check your Registration Status page once approved to view your assigned group.' },
    { num: '06', title: 'Participate in matches', desc: 'Follow the published schedule and join custom tournament rooms on time.' },
    { num: '07', title: 'Check the leaderboard', desc: 'Track verified placement points and kill points across every tournament game.' },
    { num: '08', title: 'Win prizes', desc: '1st wins 40% of collection, 2nd wins 20%, and 3rd, 4th & 5th places receive their entry fee back.' },
  ];

  return (
    <div className="space-y-20 pb-8">
      {/* Announcement Banner (Dynamic from Admin Settings) */}
      {settings?.announcementText && (
        <div className="bg-[#111827] border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#9CA3AF]">
            <p className="text-white/90 font-medium">{settings.announcementText}</p>
            {isOpen && countdown && (
              <span className="font-mono text-[#A78BFA] font-medium whitespace-nowrap">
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
          <div className="absolute inset-0 bg-gradient-to-r from-[#080B14]/95 via-[#080B14]/82 to-[#080B14]/45" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B14] via-transparent to-transparent" />

          <div className="relative z-10 w-full p-6 sm:p-10 lg:p-14 max-w-4xl space-y-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium text-[#A78BFA]">
              <span>{gameNamesSummary}</span>
              <span aria-hidden="true">·</span>
              <span>{squadSummary}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-white">{feeSummary}</span>
            </div>

            <h1
              className="font-display font-bold text-white uppercase leading-[1.03]"
              style={{ fontSize: 'clamp(2.25rem, 4.5vw, 3.85rem)', textWrap: 'balance' }}
            >
              {settings?.tournamentName || 'COLLEGE ESPORTS CHAMPIONSHIP'}
            </h1>

            <p className="text-base sm:text-lg text-[#9CA3AF] max-w-xl leading-relaxed">
              Compete. Dominate. Become the Champion. Official campus battleground across{' '}
              {gamesList.map((g) => g.name).join(', ')} with separate standings and prizes for 1st
              place, runner-up, and 3rd–5th fee returns.
            </p>

            {/* Clean inline dynamic metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 pb-3 border-y border-white/10 text-sm">
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                <div>
                  <span className="block text-[11px] text-[#9CA3AF]">Tournament Date</span>
                  <span className="font-mono text-white font-medium">
                    {settings?.tournamentDate || 'TBA'}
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
                <ShieldCheck className={`w-4 h-4 shrink-0 ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`} />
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
                className="btn-esports-primary px-6 py-3 rounded-lg text-sm font-semibold inline-flex items-center gap-2 min-h-[44px]"
              >
                <span>Register Your Team</span>
                <ArrowRight className="w-4 h-4" />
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
            Squad entry fee ({feeSummary})
          </p>
        </div>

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
                className="bg-esports-card bg-esports-card-hover rounded-2xl overflow-hidden flex flex-col justify-between hover:-translate-y-0.5"
              >
                <div>
                  <div className="relative aspect-16/10 bg-[#111827] overflow-hidden">
                    {showImage && staticArt ? (
                      <img
                        src={staticArt}
                        alt={`${g.name} Championship`}
                        referrerPolicy="no-referrer"
                        onError={() => setCardImgErrors((prev) => ({ ...prev, [g.slug]: true }))}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className={`w-full h-full flex flex-col items-center justify-center gap-3 p-6 ${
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
                        <span className={`font-semibold ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                          {isOpen ? 'Registration Open' : 'Registration Closed'}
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
                        <span className="block text-xs text-[#9CA3AF]">Team Entry Fee</span>
                        <span className="font-mono font-semibold text-white">₹{g.entryFee} / Team</span>
                      </div>
                      <div>
                        <span className="block text-xs text-[#9CA3AF]">Slots Filled</span>
                        <span className="font-mono font-semibold text-white">
                          {count} / {maxTeams}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-[#9CA3AF]">
                        <span>Registration Capacity</span>
                        <span className="font-mono">{pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#080B14] overflow-hidden">
                        <div
                          className={`h-full bg-gradient-to-r ${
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
                    className="btn-esports-primary flex-1 px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
                  >
                    Register for {g.name}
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
      </section>

      {/* SECTION D: PRIZE POOL (40% / 20% / 3rd-5th FEE RETURN) */}
      <section id="prizes-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
              Official Prize Pool
            </h2>
            <p className="text-sm sm:text-base text-[#9CA3AF] mt-1">
              For every game division: 1st Place wins 40% of cash collection, 2nd Place wins 20%, and 3rd, 4th &amp; 5th receive their entry fee back.
            </p>
          </div>
          <p className="text-xs text-[#9CA3AF]">
            Calculated independently per game division
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {gamesList.map((g) => {
            const p = settings?.prizes?.[g.slug];
            const verifiedCount = settings?.counts?.[g.slug]?.verified ?? 0;
            const firstPct = p?.firstPlacePercent ?? 40;
            const runnerPct = p?.runnerUpPercent ?? 20;
            const refundAmt = p?.refundAmount ?? g.entryFee;
            return (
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

                <div className="space-y-4">
                  <div className="flex items-center justify-between py-3 border-b border-white/10 gap-3">
                    <div>
                      <span className="text-sm font-semibold text-white block">1st Place (Winner)</span>
                      <span className="text-xs text-[#9CA3AF]">{firstPct}% of Total Cash Collection</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono text-xl font-bold text-[#22C55E] block">
                        {firstPct}% Pool
                      </span>
                      <span className="font-mono text-xs text-[#9CA3AF]">
                        Live: {formatINR(p?.firstPlace || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between py-3 border-b border-white/10 gap-3">
                    <div>
                      <span className="text-sm font-semibold text-white block">2nd Place (Runner-up)</span>
                      <span className="text-xs text-[#9CA3AF]">{runnerPct}% of Total Cash Collection</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono text-xl font-bold text-white block">
                        {runnerPct}% Pool
                      </span>
                      <span className="font-mono text-xs text-[#9CA3AF]">
                        Live: {formatINR(p?.runnerUp || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between py-3 border-b border-white/10 gap-3">
                    <div>
                      <span className="text-sm font-semibold text-white block">3rd, 4th &amp; 5th Place</span>
                      <span className="text-xs text-[#9CA3AF]">Registration Fee Return</span>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#A78BFA] text-right">
                      ₹{refundAmt} Refund / Team
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs sm:text-sm text-[#9CA3AF]">
                      Verified Collection ({verifiedCount} {verifiedCount === 1 ? 'team' : 'teams'})
                    </span>
                    <span className="font-mono text-lg font-bold text-[#A78BFA]">
                      {formatINR(p?.collectedAmount || 0)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Winner & Runner-up Announcement when populated by Admin */}
        {hasAnyWinner && (
          <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
            <h3 className="font-display text-2xl font-bold text-white">
              Official Winners &amp; Runners-Up
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {gamesList.map((g) => {
                const w = settings?.winners?.find((x) => x.game === g.slug && x.position === 'winner');
                const r = settings?.winners?.find((x) => x.game === g.slug && x.position === 'runner_up');
                return (
                  <div key={g.slug} className="space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">
                      {g.name}
                    </div>
                    <div className="space-y-2 text-sm">
                      <div className="flex items-center justify-between py-2 border-b border-white/10">
                        <span className="text-[#9CA3AF]">1st Place</span>
                        <span className="font-semibold text-white">
                          {w?.teamName ? `${w.teamName} (${w.registrationId})` : 'To Be Decided'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <span className="text-[#9CA3AF]">Runner-up</span>
                        <span className="font-semibold text-white">
                          {r?.teamName ? `${r.teamName} (${r.registrationId})` : 'To Be Decided'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* SECTION E: TOURNAMENT HIGHLIGHTS */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-3">
            <h2 className="font-display text-3xl font-bold text-white">
              Tournament Standards &amp; Highlights
            </h2>
            <p className="text-sm text-[#9CA3AF] leading-relaxed">
              Structured under verified college sports governance with strict anti-cheat checks,
              manual payment verification, and transparent match scoring.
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
                <span>Verified Cash Prizes &amp; Refunds</span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                40% for 1st, 20% for 2nd, and entry fee returns for 3rd–5th verified by committee admins.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION F: TOURNAMENT PROCESS */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="border-b border-white/10 pb-5">
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
            How Registration &amp; Competition Work
          </h2>
          <p className="text-sm sm:text-base text-[#9CA3AF] mt-1">
            Follow these eight steps from squad registration to prize distribution.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {processSteps.map((step) => (
            <div
              key={step.num}
              className="bg-esports-card bg-esports-card-hover rounded-xl p-5 space-y-2.5"
            >
              <div className="font-mono text-sm font-bold text-[#A78BFA]">{step.num}.</div>
              <h3 className="text-base font-semibold text-white">{step.title}</h3>
              <p className="text-xs text-[#9CA3AF] leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION G: TOURNAMENT CONTACT & ORGANIZER DESK */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#111827] border border-white/10 hover-shift rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold text-white">
              Organizer Desk &amp; Helpdesk
            </h2>
            <p className="text-sm text-[#9CA3AF]">
              {settings?.organizerInfo || 'Student Sports & Gaming Council — Super Admin Contact'}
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
    </div>
  );
};
