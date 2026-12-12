import React, { useEffect, useState } from 'react';
import { ArrowRight, Calendar, Clock, Mail, MapPin, Phone, ShieldCheck, Trophy, Users, AlertCircle } from 'lucide-react';
import { AppPage, GameKey, PublicSettings } from '../types';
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
  const [ffError, setFfError] = useState(false);
  const [bgmiError, setBgmiError] = useState(false);

  const isOpen = settings?.registrationStatus === 'open';
  const entryFee = settings?.entryFee ?? 99;
  const maxTeams = settings?.maxTeamsPerGame ?? 48;
  const ffCount = settings?.counts.freefire.registered ?? 0;
  const bgmiCount = settings?.counts.bgmi.registered ?? 0;
  const countdown = useCountdown(settings?.registrationEnd);

  const ffWinner = settings?.winners.find((w) => w.game === 'freefire' && w.position === 'winner');
  const ffRunner = settings?.winners.find((w) => w.game === 'freefire' && w.position === 'runner_up');
  const bgmiWinner = settings?.winners.find((w) => w.game === 'bgmi' && w.position === 'winner');
  const bgmiRunner = settings?.winners.find((w) => w.game === 'bgmi' && w.position === 'runner_up');
  const hasAnyWinner = Boolean(ffWinner?.teamName || ffRunner?.teamName || bgmiWinner?.teamName || bgmiRunner?.teamName);

  const processSteps = [
    { num: '01', title: 'Select your game', desc: 'Choose either Free Fire or BGMI. Each game runs its own separate bracket and leaderboard.' },
    { num: '02', title: 'Register your 4-player team', desc: 'Submit team info, captain mobile number, and all four player UIDs.' },
    { num: '03', title: 'Scan & pay via QR', desc: `Scan the demo UPI QR code to pay ₹${entryFee} per squad (not per player) and enter your UTR reference.` },
    { num: '04', title: 'Wait for verification', desc: 'Organizing committee verifies your transaction against the official payment record.' },
    { num: '05', title: 'Receive team confirmation', desc: 'Check your Registration Status page once approved to view your assigned group.' },
    { num: '06', title: 'Participate in matches', desc: 'Follow the published schedule and join custom tournament rooms on time.' },
    { num: '07', title: 'Check the leaderboard', desc: 'Track verified placement points and kill points across Free Fire or BGMI.' },
    { num: '08', title: 'Win prizes', desc: '1st wins 40% of collection, 2nd wins 20%, and 3rd, 4th & 5th places receive their ₹99 fee back.' },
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
          {/* Background Image with Contrast Scrim */}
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
              <span>Free Fire &amp; BGMI</span>
              <span aria-hidden="true">·</span>
              <span>4 Players per Squad</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-white">₹{entryFee} / Team</span>
            </div>

            <h1
              className="font-display font-bold text-white uppercase leading-[1.03]"
              style={{ fontSize: 'clamp(2.25rem, 4.5vw, 3.85rem)', textWrap: 'balance' }}
            >
              {settings?.tournamentName || 'COLLEGE ESPORTS CHAMPIONSHIP'}
            </h1>

            <p className="text-base sm:text-lg text-[#9CA3AF] max-w-xl leading-relaxed">
              Compete. Dominate. Become the Champion. Official campus battleground for four-player
              Free Fire and BGMI squads with separate standings and prizes for 1st place and runner-up.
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

      {/* SECTION C: GAMES (TWO SEPARATE CARDS) */}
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
            Entry fee is <span className="font-mono text-white font-semibold">₹{entryFee}</span> per team of 4 players
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          {/* Card 1: FREE FIRE */}
          <article className="bg-esports-card bg-esports-card-hover rounded-2xl overflow-hidden flex flex-col justify-between hover:-translate-y-0.5">
            <div>
              <div className="relative aspect-16/10 bg-[#111827] overflow-hidden">
                {!ffError ? (
                  <img
                    src={FF_IMG}
                    alt="Free Fire Squad Championship"
                    referrerPolicy="no-referrer"
                    onError={() => setFfError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#2E1065] via-[#161E30] to-[#080B14] flex items-center justify-center">
                    <span className="font-display text-3xl font-bold text-white/80">FREE FIRE</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#161E30] via-[#161E30]/20 to-transparent" />
              </div>

              <div className="p-6 sm:p-8 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#A78BFA]">
                    <span>Battle Royale · ID Prefix FF</span>
                    <span className={`font-semibold ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {isOpen ? 'Registration Open' : 'Registration Closed'}
                    </span>
                  </div>
                  <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Free Fire Squad Championship
                  </h3>
                </div>

                <div className="grid grid-cols-3 gap-4 py-4 border-y border-white/10 text-sm">
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Format</span>
                    <span className="font-semibold text-white">4-Player Squad</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Team Entry Fee</span>
                    <span className="font-mono font-semibold text-white">₹{entryFee} / Team</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Slots Filled</span>
                    <span className="font-mono font-semibold text-white">
                      {ffCount} / {maxTeams}
                    </span>
                  </div>
                </div>

                {/* Registration capacity bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#9CA3AF]">
                    <span>Registration Capacity</span>
                    <span className="font-mono">{Math.min(100, Math.round((ffCount / maxTeams) * 100))}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#080B14] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#3B82F6]"
                      style={{ width: `${Math.min(100, (ffCount / maxTeams) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 sm:px-8 pb-6 sm:pb-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('register', { game: 'freefire' })}
                className="btn-esports-primary flex-1 px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
              >
                Register for Free Fire
              </button>
              <button
                type="button"
                onClick={() => onNavigate('leaderboard', { game: 'freefire' })}
                className="btn-glass px-4 py-3 rounded-lg text-sm font-medium text-white min-h-[44px]"
              >
                Leaderboard
              </button>
            </div>
          </article>

          {/* Card 2: BGMI */}
          <article className="bg-esports-card bg-esports-card-hover rounded-2xl overflow-hidden flex flex-col justify-between hover:-translate-y-0.5">
            <div>
              <div className="relative aspect-16/10 bg-[#111827] overflow-hidden">
                {!bgmiError ? (
                  <img
                    src={BGMI_IMG}
                    alt="BGMI Squad Championship"
                    referrerPolicy="no-referrer"
                    onError={() => setBgmiError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#1E3A8A] via-[#161E30] to-[#080B14] flex items-center justify-center">
                    <span className="font-display text-3xl font-bold text-white/80">BGMI</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#161E30] via-[#161E30]/20 to-transparent" />
              </div>

              <div className="p-6 sm:p-8 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#3B82F6]">
                    <span>Battlegrounds Mobile India · ID Prefix BG</span>
                    <span className={`font-semibold ${isOpen ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {isOpen ? 'Registration Open' : 'Registration Closed'}
                    </span>
                  </div>
                  <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    BGMI Squad Championship
                  </h3>
                </div>

                <div className="grid grid-cols-3 gap-4 py-4 border-y border-white/10 text-sm">
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Format</span>
                    <span className="font-semibold text-white">4-Player Squad</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Team Entry Fee</span>
                    <span className="font-mono font-semibold text-white">₹{entryFee} / Team</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#9CA3AF]">Slots Filled</span>
                    <span className="font-mono font-semibold text-white">
                      {bgmiCount} / {maxTeams}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#9CA3AF]">
                    <span>Registration Capacity</span>
                    <span className="font-mono">{Math.min(100, Math.round((bgmiCount / maxTeams) * 100))}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#080B14] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#3B82F6] to-[#8B5CF6]"
                      style={{ width: `${Math.min(100, (bgmiCount / maxTeams) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 sm:px-8 pb-6 sm:pb-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('register', { game: 'bgmi' })}
                className="btn-esports-primary flex-1 px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
              >
                Register for BGMI
              </button>
              <button
                type="button"
                onClick={() => onNavigate('leaderboard', { game: 'bgmi' })}
                className="btn-glass px-4 py-3 rounded-lg text-sm font-medium text-white min-h-[44px]"
              >
                Leaderboard
              </button>
            </div>
          </article>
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
              In both Free Fire and BGMI: 1st Place wins 40% of cash collection, 2nd Place wins 20%, and 3rd, 4th &amp; 5th receive their ₹{entryFee} registration fee back.
            </p>
          </div>
          <p className="text-xs text-[#9CA3AF]">
            Calculated independently per game division
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {(['freefire', 'bgmi'] as const).map((g) => {
            const p = settings?.prizes[g];
            const verifiedCount = settings?.counts[g].verified ?? 0;
            const firstPct = p?.firstPlacePercent ?? 40;
            const runnerPct = p?.runnerUpPercent ?? 20;
            const refundAmt = p?.refundAmount ?? entryFee;
            return (
              <div key={g} className="bg-esports-card bg-esports-card-hover rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-medium text-[#A78BFA]">
                      {g === 'freefire' ? 'Free Fire Division' : 'BGMI Division'}
                    </span>
                    <h3 className="font-display text-2xl font-bold text-white">
                      {g === 'freefire' ? 'Free Fire Prizes' : 'BGMI Prizes'}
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
              {[
                { label: 'Free Fire', w: ffWinner, r: ffRunner },
                { label: 'BGMI', w: bgmiWinner, r: bgmiRunner },
              ].map((div) => (
                <div key={div.label} className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#A78BFA]">
                    {div.label}
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center justify-between py-2 border-b border-white/10">
                      <span className="text-[#9CA3AF]">1st Place</span>
                      <span className="font-semibold text-white">
                        {div.w?.teamName ? `${div.w.teamName} (${div.w.registrationId})` : 'To Be Decided'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-[#9CA3AF]">Runner-up</span>
                      <span className="font-semibold text-white">
                        {div.r?.teamName ? `${div.r.teamName} (${div.r.registrationId})` : 'To Be Decided'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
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
                <span>Four-Player Squads</span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Every registered team fields exactly four eligible college players including the captain.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-white font-semibold text-sm">
                <Trophy className="w-4 h-4 text-[#3B82F6]" />
                <span>Competitive Matches</span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                Group-stage and final lobbies conducted separately for Free Fire and BGMI.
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
