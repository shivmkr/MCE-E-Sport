import React, { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, Lock, Users } from 'lucide-react';
import { AppPage, GameConfig, GameKey, PublicSettings, RegistrationReceipt } from '../types';
import { submitRegistrationToFirebase } from '../services/tournamentStore';
import { ButtonSpinner } from './MotionPrimitives';

interface RegistrationViewProps {
  settings: PublicSettings | null;
  initialGame?: GameKey;
  onSuccess: (receipt: RegistrationReceipt) => void;
  onNavigate: (page: AppPage) => void;
}

interface PlayerForm {
  fullName: string;
  rollNo: string;
  inGameName: string;
  gameUid: string;
}

const createEmptyPlayer = (): PlayerForm => ({
  fullName: '',
  rollNo: '',
  inGameName: '',
  gameUid: '',
});

export const RegistrationView: React.FC<RegistrationViewProps> = ({
  settings,
  initialGame = 'freefire',
  onSuccess,
  onNavigate,
}) => {
  const defaultFee = 0;
  const defaultMaxTeams = settings?.maxTeamsPerGame ?? 48;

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
      uidHint: '8–12 digit FF UID',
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
      uidHint: '9–12 digit BGMI ID',
      requireRollNo: true,
      customFields: [],
      isActive: true,
      sortOrder: 2,
    },
  ];

  const activeGames = settings?.games && settings.games.length > 0 ? settings.games : fallbackGames;

  const [game, setGame] = useState<GameKey>(initialGame);
  const [teamName, setTeamName] = useState('');
  const [captainName, setCaptainName] = useState('');
  const [captainEmail, setCaptainEmail] = useState('');
  const [captainPhone, setCaptainPhone] = useState('');
  const [college, setCollege] = useState('MCE Motihari');
  const [department, setDepartment] = useState('');
  const [semester, setSemester] = useState('');
  const [customResponses, setCustomResponses] = useState<Record<string, string>>({});

  const selectedGame = activeGames.find((g) => g.slug === game) || activeGames[0];
  const squadSize = Math.max(1, Math.min(10, selectedGame.teamSize || 4));

  const [players, setPlayers] = useState<PlayerForm[]>(() =>
    Array.from({ length: squadSize }, createEmptyPlayer)
  );

  const [agreements, setAgreements] = useState({
    rules: false,
    eligibility: false,
    accuracy: false,
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const activeGameSlugsKey = activeGames.map((g) => g.slug).join(',');

  useEffect(() => {
    if (initialGame && activeGames.some((g) => g.slug === initialGame)) {
      setGame(initialGame);
    }
  }, [initialGame]);

  useEffect(() => {
    if (!activeGames.some((g) => g.slug === game) && activeGames[0]) {
      setGame(activeGames[0].slug);
    }
  }, [activeGameSlugsKey, game]);

  useEffect(() => {
    setPlayers((prev) => {
      if (prev.length === squadSize) return prev;
      const next = Array.from({ length: squadSize }, (_, idx) => prev[idx] || createEmptyPlayer());
      if (captainName && !next[0].fullName) {
        next[0] = { ...next[0], fullName: captainName };
      }
      return next;
    });
  }, [squadSize, captainName]);

  useEffect(() => {
    setCustomResponses({});
    setError('');
  }, [selectedGame.slug]);

  const handleCaptainNameChange = (val: string) => {
    setCaptainName(val);
    setPlayers((prev) => {
      const next = [...prev];
      if (next[0]) {
        next[0] = { ...next[0], fullName: val };
      }
      return next;
    });
  };

  const updatePlayer = (index: number, field: keyof PlayerForm, val: string) => {
    setPlayers((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: val };
      if (index === 0 && field === 'fullName') {
        setCaptainName(val);
      }
      return next;
    });
  };

  const isOpen = settings?.registrationStatus === 'open';
  const prefixHint = `${selectedGame.shortCode}001`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isOpen) {
      setError('Registrations are currently closed pending college administration clearance.');
      return;
    }

    const cleanEmail = captainEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address for the team leader so confirmation can be sent.');
      return;
    }

    const cleanPhone = captainPhone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Enter a valid 10-digit Indian mobile number for the team captain.');
      return;
    }

    let uidRegex: RegExp;
    try {
      uidRegex = new RegExp(selectedGame.uidPattern || '^[A-Za-z0-9_#-]{3,30}$');
    } catch {
      uidRegex = /^[A-Za-z0-9_#-]{3,30}$/;
    }

    const activePlayers = players.slice(0, squadSize);
    for (let i = 0; i < squadSize; i++) {
      const p = activePlayers[i];
      if (!p || p.fullName.trim().length < 2 || p.inGameName.trim().length < 2) {
        setError(`Please enter full name and in-game name for Player ${i + 1}.`);
        return;
      }
      if (selectedGame.requireRollNo && p.rollNo.trim().length < 2) {
        setError(`Please enter the College Roll No. for Player ${i + 1}.`);
        return;
      }
      if (!uidRegex.test(p.gameUid.trim())) {
        setError(
          `Player ${i + 1} needs a valid ${selectedGame.uidLabel}${
            selectedGame.uidHint ? ` (${selectedGame.uidHint})` : ''
          }.`
        );
        return;
      }
    }

    if (selectedGame.requireRollNo && squadSize > 1) {
      const rollNos = new Set(activePlayers.map((p) => p.rollNo.trim().toUpperCase()));
      if (rollNos.size !== squadSize) {
        setError(`All ${squadSize} players must have distinct College Roll Numbers.`);
        return;
      }
    }

    if (squadSize > 1) {
      const uids = new Set(activePlayers.map((p) => p.gameUid.trim().toLowerCase()));
      if (uids.size !== squadSize) {
        setError(`All ${squadSize} players must have distinct ${selectedGame.uidLabel} values.`);
        return;
      }
    }

    for (const field of selectedGame.customFields || []) {
      if (field.required && !String(customResponses[field.id] || '').trim()) {
        setError(`Please fill in required field "${field.label}".`);
        return;
      }
    }

    if (!agreements.rules || !agreements.eligibility || !agreements.accuracy) {
      setError('Please accept all three mandatory rules and confirmation checkboxes.');
      return;
    }

    setSubmitting(true);
    try {
      const cleanPlayers = activePlayers.map((p, idx) => ({
        fullName: p.fullName.trim(),
        rollNo: p.rollNo.trim(),
        inGameName: p.inGameName.trim(),
        gameUid: p.gameUid.trim(),
        phone: idx === 0 ? cleanPhone : '',
      }));

      const labeledCustomResponses: Record<string, string> = {};
      for (const field of selectedGame.customFields || []) {
        const val = String(customResponses[field.id] || '').trim();
        if (val) {
          labeledCustomResponses[field.label || field.id] = val;
        }
      }

      const receipt = await submitRegistrationToFirebase({
        gameConfig: selectedGame,
        teamName: teamName.trim(),
        captainName: captainName.trim(),
        captainEmail: cleanEmail,
        captainPhone: cleanPhone,
        college: college.trim(),
        department: department.trim(),
        semester: semester.trim(),
        players: cleanPlayers,
        customResponses: labeledCustomResponses,
        agreements: { ...agreements, refundPolicy: true },
      });
      onSuccess(receipt);
    } catch (err: any) {
      let msg = err?.message || 'Unable to submit registration.';
      try {
        const parsed = JSON.parse(msg);
        if (parsed && typeof parsed.error === 'string') msg = parsed.error;
      } catch {
        // Not JSON error
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2 border-b border-white/10 pb-6">
        <div className="text-xs font-medium text-[#A78BFA]">
          {squadSize} {squadSize === 1 ? 'Player' : 'Players'} Required · Free Registration (No Entry Fee)
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Squad Registration Form
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Register your squad for {selectedGame.name}. All participants must be from the college
          {selectedGame.requireRollNo ? ` with valid Roll Numbers` : ''} (ID prefix {prefixHint}).
        </p>
      </div>

      {!isOpen && (
        <div className="rounded-2xl bg-[#111827] border border-[#EF4444]/40 hover-shift p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">
                Registration Currently Closed
              </h2>
              <p className="text-sm text-[#9CA3AF] leading-relaxed">
                Registration remains closed until college administration and relevant game-publisher
                requirements have been cleared. Once an administrator enables registrations in the
                Admin Dashboard, teams can submit squads immediately here.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="btn-glass px-4 py-2.5 rounded-lg text-xs font-semibold text-white"
            >
              Check Existing Team Status
            </button>
            <button
              type="button"
              onClick={() => onNavigate('rules')}
              className="btn-glass px-4 py-2.5 rounded-lg text-xs font-semibold text-[#9CA3AF] hover:text-white"
            >
              Read Tournament Rulebook
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Step 1: Game Selection */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs text-[#A78BFA]">Step 01</span>
              <h2 className="font-display text-2xl font-bold text-white">Select Game Division</h2>
            </div>
            <span className="font-mono text-xs text-[#9CA3AF]">
              Prefix: {prefixHint}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {activeGames.map((opt) => {
              const selected = selectedGame.slug === opt.slug;
              const regCount = settings?.counts?.[opt.slug]?.registered ?? 0;
              return (
                <button
                  key={opt.slug}
                  type="button"
                  onClick={() => setGame(opt.slug)}
                  className={`p-5 rounded-xl text-left border transition-all duration-200 min-h-[76px] ${
                    selected
                      ? 'bg-[#8B5CF6]/16 border-[#8B5CF6] text-white shadow-[0_0_24px_-6px_rgba(139,92,246,0.55)]'
                      : 'bg-[#111827] border-white/10 text-[#9CA3AF] hover:text-white hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xl font-bold text-white">{opt.name}</span>
                    {selected && <CheckCircle2 className="w-5 h-5 text-[#A78BFA] shrink-0 badge-pop-in" />}
                  </div>
                  <p className="text-xs mt-1 text-[#9CA3AF]">
                    {opt.teamSize === 1 ? 'Solo (1 Player)' : `Squad of ${opt.teamSize}`} · Free Entry · Prefix {opt.shortCode} · {regCount}/{opt.maxTeams} teams
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Team Information & Game-Specific Custom Form Fields */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
          <div>
            <span className="font-mono text-xs text-[#A78BFA]">Step 02</span>
            <h2 className="font-display text-2xl font-bold text-white">Team &amp; College Details</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Team Name *</span>
              <input
                type="text"
                required
                maxLength={50}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g. Apex Predators"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Team Captain Name (Player 1) *</span>
              <input
                type="text"
                required
                maxLength={80}
                value={captainName}
                onChange={(e) => handleCaptainNameChange(e.target.value)}
                placeholder="Captain full name"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Team Leader Email *</span>
              <input
                type="email"
                required
                maxLength={120}
                value={captainEmail}
                onChange={(e) => setCaptainEmail(e.target.value)}
                placeholder="leader@college.edu"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Captain Mobile Number (10 Digits) *</span>
              <input
                type="tel"
                required
                maxLength={13}
                value={captainPhone}
                onChange={(e) => setCaptainPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">College Name (Participants Must Be From College) *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="MCE Motihari"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Department *</span>
              <input
                type="text"
                required
                maxLength={80}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. CSE / BCA / Mechanical"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Semester / Year *</span>
              <input
                type="text"
                required
                maxLength={30}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                placeholder="e.g. 4th Sem"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>
          </div>

          {selectedGame.customFields && selectedGame.customFields.length > 0 && (
            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="text-xs font-semibold text-[#A78BFA] uppercase tracking-wider">
                {selectedGame.name} Additional Registration Fields
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {selectedGame.customFields.map((field) => (
                  <label key={field.id} className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#9CA3AF]">
                      {field.label} {field.required ? '*' : '(Optional)'}
                    </span>
                    {field.type === 'select' ? (
                      <select
                        required={field.required}
                        value={customResponses[field.id] || ''}
                        onChange={(e) =>
                          setCustomResponses((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                      >
                        <option value="">Select {field.label}...</option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'number' ? 'number' : 'text'}
                        required={field.required}
                        maxLength={200}
                        value={customResponses[field.id] || ''}
                        onChange={(e) =>
                          setCustomResponses((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        placeholder={field.placeholder || `Enter ${field.label}`}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                      />
                    )}
                  </label>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Step 3: Dynamic Player Roster */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs text-[#A78BFA]">Step 03</span>
              <h2 className="font-display text-2xl font-bold text-white">
                {squadSize}-Player Squad Roster
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
              <Users className="w-4 h-4 text-[#A78BFA]" />
              <span>
                Captain is Player 1 · {selectedGame.requireRollNo ? 'Roll No. & ' : ''}
                {selectedGame.uidLabel} required
              </span>
            </div>
          </div>

          <div className="space-y-5">
            {players.slice(0, squadSize).map((player, idx) => (
              <div
                key={idx}
                className="p-4 sm:p-5 rounded-xl bg-[#111827] border border-white/10 hover-shift space-y-4"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    Player {idx + 1} {idx === 0 ? '(Team Captain)' : ''}
                  </span>
                  <span className="font-mono text-[#9CA3AF]">
                    {selectedGame.uidLabel}
                    {selectedGame.uidHint ? ` · ${selectedGame.uidHint}` : ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">Full Name *</span>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={player.fullName}
                      onChange={(e) => updatePlayer(idx, 'fullName', e.target.value)}
                      placeholder={`Player ${idx + 1} full name`}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">
                      College Roll No. {selectedGame.requireRollNo ? '*' : '(Optional)'}
                    </span>
                    <input
                      type="text"
                      required={selectedGame.requireRollNo}
                      maxLength={30}
                      value={player.rollNo}
                      onChange={(e) => updatePlayer(idx, 'rollNo', e.target.value)}
                      placeholder="e.g. 23CS041"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm font-mono text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">In-Game Name (IGN) *</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={player.inGameName}
                      onChange={(e) => updatePlayer(idx, 'inGameName', e.target.value)}
                      placeholder="Exact IGN"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">{selectedGame.uidLabel} *</span>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      value={player.gameUid}
                      onChange={(e) => updatePlayer(idx, 'gameUid', e.target.value)}
                      placeholder={selectedGame.uidHint || 'Enter player ID'}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm font-mono text-white input-esports focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Step 4: Rules Agreement */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-4">
          <div>
            <span className="font-mono text-xs text-[#A78BFA]">Step 04</span>
            <h2 className="font-display text-2xl font-bold text-white">Declarations &amp; Agreement</h2>
          </div>

          <div className="space-y-3 text-sm text-[#9CA3AF]">
            {[
              { key: 'rules' as const, label: 'I agree to the official tournament rules and fair-play guidelines.' },
              {
                key: 'eligibility' as const,
                label: `I confirm that all ${squadSize} participant${squadSize === 1 ? ' is a' : 's are'} currently enrolled student${squadSize === 1 ? '' : 's'} of our college with valid College IDs.`,
              },
              { key: 'accuracy' as const, label: 'I confirm that all submitted Roll Numbers, emails, phone numbers, and game UIDs are accurate.' },
            ].map((chk) => (
              <label key={chk.key} className="flex items-start gap-3 cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={agreements[chk.key]}
                  onChange={(e) => setAgreements((prev) => ({ ...prev, [chk.key]: e.target.checked }))}
                  className="mt-1 w-4 h-4 rounded accent-[#8B5CF6] shrink-0"
                />
                <span className="text-white/90">{chk.label}</span>
              </label>
            ))}
          </div>
        </section>

        {error && (
          <div
            key={error}
            className="animate-error-shake p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-sm text-[#EF4444] flex items-start gap-2.5 shadow-[0_0_20px_-6px_rgba(239,68,68,0.45)]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="text-xs text-[#9CA3AF]">
            Free squad registration — no payment or entry fee required.
          </div>
          <button
            type="submit"
            disabled={submitting || !isOpen}
            data-loading={submitting ? 'true' : undefined}
            className="btn-esports-primary px-8 py-3.5 rounded-lg text-sm font-semibold min-h-[48px]"
          >
            <ButtonSpinner loading={submitting}>
              <span>Submit Registration</span>
            </ButtonSpinner>
          </button>
        </div>
      </form>
    </div>
  );
};
