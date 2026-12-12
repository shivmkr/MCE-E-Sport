import React, { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, CreditCard, Lock, Upload, Users } from 'lucide-react';
import { AppPage, GameKey, PublicSettings, RegistrationReceipt } from '../types';
import { apiFetch } from '../utils/api';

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

const DemoPaymentQrSvg: React.FC = () => (
  <svg
    viewBox="0 0 180 180"
    className="w-40 h-40 rounded-xl bg-white p-2.5 shrink-0 border border-white/20"
    role="img"
    aria-label="Demo UPI Payment QR Code for ₹99 Squad Fee"
  >
    <rect width="180" height="180" fill="#FFFFFF" />
    {/* Top-Left Finder */}
    <rect x="10" y="10" width="42" height="42" fill="#080B14" rx="4" />
    <rect x="16" y="16" width="30" height="30" fill="#FFFFFF" rx="2" />
    <rect x="22" y="22" width="18" height="18" fill="#080B14" rx="2" />
    {/* Top-Right Finder */}
    <rect x="128" y="10" width="42" height="42" fill="#080B14" rx="4" />
    <rect x="134" y="16" width="30" height="30" fill="#FFFFFF" rx="2" />
    <rect x="140" y="22" width="18" height="18" fill="#080B14" rx="2" />
    {/* Bottom-Left Finder */}
    <rect x="10" y="128" width="42" height="42" fill="#080B14" rx="4" />
    <rect x="16" y="134" width="30" height="30" fill="#FFFFFF" rx="2" />
    <rect x="22" y="140" width="18" height="18" fill="#080B14" rx="2" />
    {/* Data Modules */}
    <g fill="#080B14">
      <rect x="62" y="12" width="8" height="8" />
      <rect x="78" y="12" width="14" height="8" />
      <rect x="100" y="12" width="18" height="8" />
      <rect x="62" y="26" width="16" height="8" />
      <rect x="86" y="26" width="8" height="16" />
      <rect x="104" y="26" width="14" height="8" />
      <rect x="62" y="42" width="8" height="10" />
      <rect x="100" y="42" width="10" height="10" />
      <rect x="12" y="64" width="14" height="8" />
      <rect x="34" y="64" width="10" height="16" />
      <rect x="52" y="64" width="12" height="8" />
      <rect x="116" y="64" width="10" height="16" />
      <rect x="134" y="64" width="14" height="8" />
      <rect x="156" y="64" width="14" height="14" />
      <rect x="12" y="82" width="8" height="14" />
      <rect x="48" y="82" width="16" height="8" />
      <rect x="120" y="88" width="16" height="8" />
      <rect x="144" y="88" width="18" height="8" />
      <rect x="12" y="106" width="16" height="10" />
      <rect x="36" y="106" width="14" height="8" />
      <rect x="116" y="106" width="10" height="14" />
      <rect x="134" y="106" width="12" height="8" />
      <rect x="156" y="106" width="14" height="14" />
      <rect x="62" y="128" width="12" height="8" />
      <rect x="82" y="128" width="16" height="12" />
      <rect x="106" y="128" width="12" height="8" />
      <rect x="128" y="128" width="18" height="12" />
      <rect x="154" y="128" width="16" height="8" />
      <rect x="62" y="144" width="8" height="16" />
      <rect x="78" y="148" width="14" height="12" />
      <rect x="102" y="144" width="18" height="8" />
      <rect x="132" y="148" width="10" height="12" />
      <rect x="150" y="144" width="20" height="16" />
    </g>
    {/* Center Fee Emblem */}
    <rect x="68" y="70" width="44" height="40" rx="8" fill="#8B5CF6" />
    <text x="90" y="89" textAnchor="middle" fill="#FFFFFF" fontSize="13" fontWeight="bold" fontFamily="monospace">
      ₹99
    </text>
    <text x="90" y="102" textAnchor="middle" fill="#E9D5FF" fontSize="8" fontWeight="bold" fontFamily="sans-serif">
      DEMO QR
    </text>
  </svg>
);

export const RegistrationView: React.FC<RegistrationViewProps> = ({
  settings,
  initialGame = 'freefire',
  onSuccess,
  onNavigate,
}) => {
  const [game, setGame] = useState<GameKey>(initialGame);
  const [teamName, setTeamName] = useState('');
  const [captainName, setCaptainName] = useState('');
  const [captainEmail, setCaptainEmail] = useState('');
  const [captainPhone, setCaptainPhone] = useState('');
  const [college, setCollege] = useState('MCE Motihari');
  const [department, setDepartment] = useState('');
  const [semester, setSemester] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);

  const [players, setPlayers] = useState<[PlayerForm, PlayerForm, PlayerForm, PlayerForm]>([
    { fullName: '', rollNo: '', inGameName: '', gameUid: '' },
    { fullName: '', rollNo: '', inGameName: '', gameUid: '' },
    { fullName: '', rollNo: '', inGameName: '', gameUid: '' },
    { fullName: '', rollNo: '', inGameName: '', gameUid: '' },
  ]);

  const [agreements, setAgreements] = useState({
    rules: false,
    eligibility: false,
    refundPolicy: false,
    accuracy: false,
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setGame(initialGame);
  }, [initialGame]);

  // Keep Player 1 full name synced with Captain Name by default if Player 1 hasn't diverged
  const handleCaptainNameChange = (val: string) => {
    setCaptainName(val);
    setPlayers((prev) => {
      const next = [...prev] as [PlayerForm, PlayerForm, PlayerForm, PlayerForm];
      next[0] = { ...next[0], fullName: val };
      return next;
    });
  };

  const updatePlayer = (index: 0 | 1 | 2 | 3, field: keyof PlayerForm, val: string) => {
    setPlayers((prev) => {
      const next = [...prev] as [PlayerForm, PlayerForm, PlayerForm, PlayerForm];
      next[index] = { ...next[index], [field]: val };
      if (index === 0 && field === 'fullName') {
        setCaptainName(val);
      }
      return next;
    });
  };

  const isOpen = settings?.registrationStatus === 'open';
  const entryFee = settings?.entryFee ?? 99;
  const prefixHint = game === 'freefire' ? 'FF001' : 'BG001';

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

    const uidPattern = game === 'freefire' ? /^\d{8,12}$/ : /^\d{9,12}$/;
    for (let i = 0; i < 4; i++) {
      const p = players[i];
      if (p.fullName.trim().length < 2 || p.inGameName.trim().length < 2) {
        setError(`Please enter full name and in-game name for Player ${i + 1}.`);
        return;
      }
      if (p.rollNo.trim().length < 2) {
        setError(`Please enter the College Roll No. for Player ${i + 1}.`);
        return;
      }
      if (!uidPattern.test(p.gameUid.trim())) {
        setError(
          `Player ${i + 1} needs a valid ${
            game === 'freefire' ? '8–12 digit Free Fire UID' : '9–12 digit BGMI Character ID'
          }.`
        );
        return;
      }
    }

    const rollNos = new Set(players.map((p) => p.rollNo.trim().toUpperCase()));
    if (rollNos.size !== 4) {
      setError('All four players must have distinct College Roll Numbers.');
      return;
    }

    const uids = new Set(players.map((p) => p.gameUid.trim()));
    if (uids.size !== 4) {
      setError('All four players must have distinct in-game UIDs.');
      return;
    }

    const cleanTx = transactionId.trim().toUpperCase();
    if (!cleanTx) {
      setError(`Please scan the QR code to pay ₹${entryFee} and enter your Payment Transaction / UTR ID.`);
      return;
    }
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(cleanTx)) {
      setError('Payment Transaction ID / UTR must be 8–32 alphanumeric characters.');
      return;
    }

    if (!agreements.rules || !agreements.eligibility || !agreements.refundPolicy || !agreements.accuracy) {
      setError('Please accept all four mandatory rules and confirmation checkboxes.');
      return;
    }

    setSubmitting(true);
    try {
      const cleanPlayers = players.map((p, idx) => ({
        fullName: p.fullName.trim(),
        rollNo: p.rollNo.trim(),
        inGameName: p.inGameName.trim(),
        gameUid: p.gameUid.trim(),
        phone: idx === 0 ? cleanPhone : '',
      }));

      let response: { success: boolean; registration: RegistrationReceipt };

      if (screenshotFile) {
        const formData = new FormData();
        formData.append('game', game);
        formData.append('teamName', teamName.trim());
        formData.append('captainName', captainName.trim());
        formData.append('captainEmail', cleanEmail);
        formData.append('captainPhone', cleanPhone);
        formData.append('college', college.trim());
        formData.append('department', department.trim());
        formData.append('semester', semester.trim());
        formData.append('players', JSON.stringify(cleanPlayers));
        formData.append('agreements', JSON.stringify(agreements));
        formData.append('transactionId', cleanTx);
        formData.append('paymentDate', paymentDate);
        formData.append('screenshot', screenshotFile);

        response = await apiFetch<{ success: boolean; registration: RegistrationReceipt }>(
          '/api/registrations',
          {
            method: 'POST',
            body: formData,
          }
        );
      } else {
        response = await apiFetch<{ success: boolean; registration: RegistrationReceipt }>(
          '/api/registrations',
          {
            method: 'POST',
            body: JSON.stringify({
              game,
              teamName: teamName.trim(),
              captainName: captainName.trim(),
              captainEmail: cleanEmail,
              captainPhone: cleanPhone,
              college: college.trim(),
              department: department.trim(),
              semester: semester.trim(),
              players: cleanPlayers,
              agreements,
              transactionId: cleanTx,
              paymentDate: cleanTx ? paymentDate : '',
            }),
          }
        );
      }
      onSuccess(response.registration);
    } catch (err: any) {
      setError(err.message || 'Unable to submit registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2 border-b border-white/10 pb-6">
        <div className="text-xs font-medium text-[#A78BFA]">
          4 Players Required · ₹{entryFee} Total Team Entry Fee (Not Per Player)
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Squad Registration Form
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Register your four-member college squad for Free Fire or BGMI. All participants must be from the college with valid Roll Numbers ({prefixHint}, etc.).
        </p>
      </div>

      {!isOpen && (
        <div className="rounded-2xl bg-[#111827] border border-[#EF4444]/40 hover-shift p-6 space-y-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">
                Registration &amp; Payment Collection Currently Disabled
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
              Prefix: {game === 'freefire' ? 'FF001' : 'BG001'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                key: 'freefire' as GameKey,
                title: 'Free Fire',
                meta: `Squad of 4 · Prefix FF · ${settings?.counts.freefire.registered ?? 0}/${settings?.maxTeamsPerGame ?? 48} teams`,
              },
              {
                key: 'bgmi' as GameKey,
                title: 'BGMI',
                meta: `Squad of 4 · Prefix BG · ${settings?.counts.bgmi.registered ?? 0}/${settings?.maxTeamsPerGame ?? 48} teams`,
              },
            ].map((opt) => {
              const selected = game === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setGame(opt.key)}
                  className={`p-5 rounded-xl text-left border transition-colors min-h-[76px] ${
                    selected
                      ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                      : 'bg-[#111827] border-white/10 text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-xl font-bold text-white">{opt.title}</span>
                    {selected && <CheckCircle2 className="w-5 h-5 text-[#A78BFA]" />}
                  </div>
                  <p className="text-xs mt-1 text-[#9CA3AF]">{opt.meta}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Team Information */}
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>
          </div>
        </section>

        {/* Step 3: Exactly 4 Player Details with Roll No. */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs text-[#A78BFA]">Step 03</span>
              <h2 className="font-display text-2xl font-bold text-white">
                Four-Player Squad Roster
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
              <Users className="w-4 h-4 text-[#A78BFA]" />
              <span>Captain is Player 1 · College Roll No. &amp; UID required</span>
            </div>
          </div>

          <div className="space-y-5">
            {([0, 1, 2, 3] as const).map((idx) => (
              <div
                key={idx}
                className="p-4 sm:p-5 rounded-xl bg-[#111827] border border-white/10 hover-shift space-y-4"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    Player {idx + 1} {idx === 0 ? '(Team Captain)' : ''}
                  </span>
                  <span className="font-mono text-[#9CA3AF]">
                    {game === 'freefire' ? '8–12 digit FF UID' : '9–12 digit BGMI ID'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">Full Name *</span>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={players[idx].fullName}
                      onChange={(e) => updatePlayer(idx, 'fullName', e.target.value)}
                      placeholder={`Player ${idx + 1} full name`}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">College Roll No. *</span>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      value={players[idx].rollNo}
                      onChange={(e) => updatePlayer(idx, 'rollNo', e.target.value)}
                      placeholder="e.g. 23CS041"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">In-Game Name (IGN) *</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={players[idx].inGameName}
                      onChange={(e) => updatePlayer(idx, 'inGameName', e.target.value)}
                      placeholder="Exact IGN"
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs text-[#9CA3AF]">Game UID *</span>
                    <input
                      type="text"
                      required
                      maxLength={15}
                      value={players[idx].gameUid}
                      onChange={(e) => updatePlayer(idx, 'gameUid', e.target.value)}
                      placeholder={game === 'freefire' ? 'e.g. 2145983012' : 'e.g. 5123498701'}
                      className="w-full px-3 py-2.5 rounded-lg bg-[#080B14] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Step 4: Demo QR Payment & Transaction Reference */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-mono text-xs text-[#A78BFA]">Step 04</span>
              <h2 className="font-display text-2xl font-bold text-white">
                Pay ₹{entryFee} via Demo QR Code
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#A78BFA]">
              <CreditCard className="w-4 h-4" />
              <span>QR Payment Required</span>
            </div>
          </div>

          <div className="rounded-xl bg-[#111827] border border-white/10 p-5 flex flex-col sm:flex-row items-center gap-6">
            <DemoPaymentQrSvg />
            <div className="space-y-2 text-xs text-[#9CA3AF] flex-1">
              <div className="text-sm font-semibold text-white">
                Demo QR Code — Scan with any UPI App
              </div>
              <div className="space-y-1">
                <div>
                  UPI ID:{' '}
                  <span className="font-mono font-semibold text-[#A78BFA]">
                    {settings?.paymentInfo.upiId || 'mce-esports@upi'}
                  </span>
                </div>
                <div>
                  Payee:{' '}
                  <span className="text-white font-medium">
                    {settings?.paymentInfo.accountName || 'MCE Motihari Esports Committee'}
                  </span>
                </div>
                <div>
                  Squad Fee:{' '}
                  <span className="font-mono font-semibold text-[#22C55E]">
                    ₹{entryFee} per 4-player team
                  </span>
                </div>
              </div>
              <p className="leading-relaxed pt-1">
                {settings?.paymentInfo.instructions ||
                  `Scan the demo QR above to pay ₹${entryFee} for your squad, then enter the 8–32 character UTR / Transaction ID below for organizer verification.`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Payment Transaction / UTR ID *
              </span>
              <input
                type="text"
                required
                maxLength={32}
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                placeholder="e.g. 419283746510"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Payment Date *</span>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
              />
            </label>
          </div>

          {settings?.paymentInfo.screenshotUploadEnabled !== false && (
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Payment Screenshot (Optional · PNG/JPG/WebP up to 2 MB)
              </span>
              <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 min-h-[44px]">
                <Upload className="w-4 h-4 text-[#A78BFA] shrink-0" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
                  className="text-xs text-[#9CA3AF] file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#8B5CF6]/20 file:text-white w-full"
                />
              </div>
            </label>
          )}
        </section>

        {/* Step 5: Rules Agreement */}
        <section className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-4">
          <div>
            <span className="font-mono text-xs text-[#A78BFA]">Step 05</span>
            <h2 className="font-display text-2xl font-bold text-white">Declarations &amp; Agreement</h2>
          </div>

          <div className="space-y-3 text-sm text-[#9CA3AF]">
            {[
              { key: 'rules' as const, label: 'I agree to the official tournament rules and fair-play guidelines.' },
              { key: 'eligibility' as const, label: 'I confirm that all four players are currently enrolled students of our college (MCE Motihari) with valid Roll Numbers and College IDs.' },
              { key: 'refundPolicy' as const, label: `I understand the ₹${entryFee} per-team entry fee, 40%/20%/3rd–5th fee-return prize rules, and refund policy.` },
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
          <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-sm text-[#EF4444] flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="text-xs text-[#9CA3AF]">
            {transactionId.trim()
              ? `Payment UTR ${transactionId.trim()} will be submitted with your registration.`
              : `Scan the QR code above and enter your ₹${entryFee} UTR reference to complete registration.`}
          </div>
          <button
            type="submit"
            disabled={submitting || !isOpen}
            className="btn-esports-primary px-8 py-3.5 rounded-lg text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed min-h-[48px]"
          >
            {submitting ? 'Submitting Squad...' : 'Submit Registration & Payment'}
          </button>
        </div>
      </form>
    </div>
  );
};
