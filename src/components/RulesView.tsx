import React, { useEffect, useState } from 'react';
import { GameKey, PublicSettings, ScoringRule } from '../types';
import { apiFetch } from '../utils/api';

interface RulesViewProps {
  settings: PublicSettings | null;
}

export const RulesView: React.FC<RulesViewProps> = ({ settings }) => {
  const gamesList =
    settings?.games && settings.games.length > 0
      ? settings.games
      : [
          { slug: 'freefire', name: 'Free Fire' },
          { slug: 'bgmi', name: 'BGMI' },
        ];
  const [activeGame, setActiveGame] = useState<GameKey>(gamesList[0]?.slug || 'freefire');
  const [scoringRules, setScoringRules] = useState<Record<string, ScoringRule>>({});

  useEffect(() => {
    if (gamesList.length > 0 && !gamesList.some((g) => g.slug === activeGame)) {
      setActiveGame(gamesList[0].slug);
    }
  }, [settings?.games]);

  useEffect(() => {
    apiFetch<{ scoringRules: Record<string, ScoringRule> }>('/api/rules/public')
      .then((res) => setScoringRules(res.scoringRules || {}))
      .catch(() => {});
  }, []);

  const currentRule = scoringRules[activeGame];
  const activeGameName =
    gamesList.find((g) => g.slug === activeGame)?.name || activeGame.toUpperCase();
  const placementEntries = currentRule
    ? Object.entries(currentRule.placementPoints).sort((a, b) => Number(a[0]) - Number(b[0]))
    : [];

  const commonSections = [
    {
      num: '01',
      title: 'Tournament Format & Team Size',
      collegeRule:
        'Each game division runs independently with custom lobbies matching the squad size configured by organizers. Substitutes outside the submitted player UIDs are not permitted.',
      publisherNote:
        'Subject to official publisher community tournament guidelines for collegiate events.',
    },
    {
      num: '02',
      title: 'College-Only Eligibility & Registration',
      collegeRule: `Participants MUST be currently enrolled students of our college (${settings?.venue ? 'campus' : 'MCE Motihari'}) carrying valid Roll Numbers and College ID cards. Outsiders or external ringers are strictly prohibited. Entry fee is ₹${
        settings?.entryFee ?? 99
      } per team. Duplicate Roll Numbers or UIDs are blocked.`,
      publisherNote:
        'Players must also comply with minimum age and regional account standing rules set by the respective game publishers.',
    },
    {
      num: '03',
      title: 'Match Rules, Disconnection & Late Arrival',
      collegeRule:
        'Teams must join the custom lobby 10 minutes prior to scheduled start time. Matches will not be restarted for individual device lag or local network disconnection after start. Late squads forfeit the match slot.',
      publisherNote:
        'Only authorized tournament devices permitted for that title may be used; unauthorized emulators, scripts, or hardware triggers are strictly prohibited.',
    },
    {
      num: '04',
      title: 'Cheating, Hacking & Disqualification',
      collegeRule:
        'Any use of aimbots, wallhacks, modified APKs, teaming between squads, or toxic conduct results in immediate tournament disqualification without refund and reporting to college authorities.',
      publisherNote:
        'In-game anti-cheat bans or publisher account suspensions also carry automatic tournament disqualification.',
    },
    {
      num: '05',
      title: 'Prize Pool Distribution & Tie-Breaking',
      collegeRule: `In each active game division, 1st Place (Winner) receives 40% of total collection, 2nd Place (Runner-up) receives 20% of total collection, and 3rd, 4th & 5th placed teams receive their ₹${
        settings?.entryFee ?? 99
      } registration fee back. Screen-recording proof is mandatory for any dispute within 15 minutes.`,
      publisherNote:
        'Official publisher IP guidelines govern tournament branding and prize caps for collegiate events.',
    },
    {
      num: '06',
      title: 'Refund & Cancellation Policy',
      collegeRule:
        'Entry fees are non-refundable once a team registration is approved or matches commence. Full refunds apply only if the organizing committee cancels the tournament division before play begins.',
      publisherNote:
        'Payment verification is manual; erroneous duplicate transfers must be reported via the Contact & Support form with UTR proof.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#A78BFA]">
            College Governance &amp; Official Scoring Tables
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Tournament Rulebook
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            Clearly distinguishes college organizing committee rules from official publisher requirements.
          </p>
        </div>

        {/* Game Switcher Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#111827] border border-white/10 max-w-full overflow-x-auto no-scrollbar shrink-0">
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
              {g.name} Rules
            </button>
          ))}
        </div>
      </div>

      {/* Configurable Scoring Matrix */}
      <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              {activeGameName} Scoring System
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Total Points = Placement Points + Kill Points (
              <span className="font-mono text-white">
                {currentRule?.killPointValue ?? 1} point per kill
              </span>
              )
            </p>
          </div>
          <span className="font-mono text-xs text-[#A78BFA]">
            Live Backend Scoring Table
          </span>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
          {placementEntries.map(([rank, pts]) => (
            <div
              key={rank}
              className="p-3 rounded-xl bg-[#111827] border border-white/10 hover-shift text-center"
            >
              <div className="text-xs text-[#9CA3AF]">Rank #{rank}</div>
              <div className="font-mono text-lg font-bold text-white mt-0.5">{pts} pts</div>
            </div>
          ))}
        </div>

        {currentRule?.tieBreakerRule && (
          <div className="p-4 rounded-xl bg-[#111827] border border-white/10 text-xs text-[#9CA3AF]">
            <strong className="text-white">Tie-Breaking Rule: </strong>
            {currentRule.tieBreakerRule}
          </div>
        )}
      </section>

      {/* Rulebook Sections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {commonSections.map((sec) => (
          <article key={sec.num} className="bg-esports-card bg-esports-card-hover rounded-2xl p-6 space-y-3">
            <div className="font-mono text-xs text-[#A78BFA]">{sec.num}.</div>
            <h3 className="font-display text-xl font-bold text-white">{sec.title}</h3>
            <div className="space-y-2 text-xs leading-relaxed">
              <p className="text-white/90">
                <strong className="text-[#A78BFA]">College Tournament Rule: </strong>
                {sec.collegeRule}
              </p>
              <p className="text-[#9CA3AF]">
                <strong className="text-white/80">Official Publisher Guideline: </strong>
                {sec.publisherNote}
              </p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
