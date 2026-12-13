import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  Eye,
  Gamepad2,
  LogOut,
  Plus,
  QrCode,
  Settings,
  Shield,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  AdminOverviewStats,
  AdminPaymentRecord,
  AdminPayoutRecord,
  AdminResultRecord,
  AdminTeamRecord,
  AdminUser,
  AuditLogRecord,
  CustomFormField,
  GameConfig,
  GameKey,
  MatchScheduleItem,
  ScoringRule,
  SupportMessageRecord,
} from '../types';
import {
  formatINR,
  formatPaymentStatusLabel,
  formatRegistrationStatusLabel,
} from '../utils/api';
import {
  auth,
  isAuthorizedAdminUser,
  signInAdminWithGoogle,
  signOutAdmin,
  SUPER_ADMIN_EMAIL,
} from '../firebase';
import {
  adminApproveRegistration,
  adminCreateMatch,
  adminDeleteGame,
  adminDeleteMatch,
  adminFetchPaymentScreenshot,
  adminRecordMatchScore,
  adminRejectPayment,
  adminRejectRegistration,
  adminResetPaymentQr,
  adminSaveGameConfig,
  adminSavePayout,
  adminSaveSettings,
  adminToggleGameActive,
  adminToggleSupportStatus,
  adminUpdateMatchStatus,
  adminUpdateTeamGroupOrStatus,
  adminUploadPaymentQr,
  adminVerifyPayment,
  ensureAdminSeeded,
  exportTeamsToCsv,
  loadAdminDashboardBundle,
  SettingsDocData,
} from '../services/tournamentStore';

interface AdminDashboardViewProps {
  onSettingsUpdated: () => void;
  onAuthPathChange?: (isLoggedIn: boolean) => void;
}

type AdminTab =
  | 'overview'
  | 'registrations'
  | 'payments'
  | 'teams'
  | 'matches'
  | 'scoring'
  | 'prizes'
  | 'games'
  | 'settings';

interface CustomFieldDraft {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  placeholder: string;
  optionsText: string;
}

interface GameEditorState {
  slug: string;
  name: string;
  shortCode: string;
  subtitle: string;
  teamSize: number;
  entryFee: number;
  maxTeams: number;
  uidLabel: string;
  uidPattern: string;
  uidHint: string;
  requireRollNo: boolean;
  isActive: boolean;
  customFields: CustomFieldDraft[];
}

const createEmptyGameEditor = (): GameEditorState => ({
  slug: '',
  name: '',
  shortCode: '',
  subtitle: '',
  teamSize: 4,
  entryFee: 99,
  maxTeams: 48,
  uidLabel: 'In-Game ID',
  uidPattern: '^[A-Za-z0-9_#-]{3,30}$',
  uidHint: '3–30 alphanumeric characters',
  requireRollNo: true,
  isActive: true,
  customFields: [],
});

const toDatetimeLocalValue = (val: string | undefined): string => {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val)) {
    return val.slice(0, 16);
  }
  return val;
};

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  onSettingsUpdated,
  onAuthPathChange,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Dashboard active tab & shared alerts
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Live datasets
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [teams, setTeams] = useState<AdminTeamRecord[]>([]);
  const [payments, setPayments] = useState<AdminPaymentRecord[]>([]);
  const [matches, setMatches] = useState<MatchScheduleItem[]>([]);
  const [results, setResults] = useState<AdminResultRecord[]>([]);
  const [payouts, setPayouts] = useState<AdminPayoutRecord[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessageRecord[]>([]);
  const [adminSettings, setAdminSettings] = useState<(SettingsDocData & { qrImageUrl: string }) | null>(null);
  const [games, setGames] = useState<GameConfig[]>([]);
  const [scoringRules, setScoringRules] = useState<ScoringRule[]>([]);

  // Games & Custom Form Builder state
  const [editingGameSlug, setEditingGameSlug] = useState<string | null>(null);
  const [gameEditor, setGameEditor] = useState<GameEditorState>(createEmptyGameEditor);
  const [savingGame, setSavingGame] = useState(false);

  // Payment QR upload state
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const [qrPreviewErr, setQrPreviewErr] = useState(false);

  // Module 1 filters & detail modal
  const [regSearch, setRegSearch] = useState('');
  const [regGameFilter, setRegGameFilter] = useState<'all' | GameKey>('all');
  const [regPayFilter, setRegPayFilter] = useState('all');
  const [selectedTeamModal, setSelectedTeamModal] = useState<AdminTeamRecord | null>(null);

  // Module 2 screenshot preview modal
  const [screenshotModalUrl, setScreenshotModalUrl] = useState<string | null>(null);
  const [paymentNotes, setPaymentNotes] = useState<Record<number, string>>({});

  // Module 3 team editing drafts
  const [teamDrafts, setTeamDrafts] = useState<Record<number, { groupId: string; matchIdLabel: string }>>({});

  // Module 4 new match form
  const [newMatch, setNewMatch] = useState({
    game: 'freefire' as GameKey,
    matchNumber: 1,
    groupId: 'Group A',
    participatingTeamsText: '',
    matchDate: '2026-12-17',
    matchTime: '14:00',
    instructions: '',
    status: 'upcoming' as MatchScheduleItem['status'],
    isPublished: true,
  });

  // Module 5 new result form
  const [scoreForm, setScoreForm] = useState({
    matchId: '',
    teamId: '',
    placement: 1,
    kills: 0,
  });

  // Module 6 payout drafts
  const [payoutDrafts, setPayoutDrafts] = useState<
    Record<
      number,
      {
        teamId: string;
        prizeAmount: number;
        paymentReference: string;
        paymentDate: string;
        status: 'pending' | 'confirmed_paid';
      }
    >
  >({});

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const extractErrMsg = (err: any, fallback: string) => {
    let msg = err?.message || fallback;
    try {
      const parsed = JSON.parse(msg);
      if (parsed && typeof parsed.error === 'string') msg = parsed.error;
    } catch {
      // Keep raw error string
    }
    return msg;
  };

  const loadAllAdminData = async () => {
    try {
      const bundle = await loadAdminDashboardBundle();
      setStats(bundle.stats);
      setAuditLogs(bundle.auditLogs);
      setTeams(bundle.teams);
      setPayments(bundle.payments);
      setMatches(bundle.matches);
      setResults(bundle.results);
      setPayouts(bundle.payouts);
      setAdminSettings(bundle.adminSettings);
      setGames(bundle.games);
      setQrPreviewErr(false);
      setScoringRules(bundle.scoringRules);
      setSupportMessages(bundle.supportMessages);

      const tDrafts: Record<number, { groupId: string; matchIdLabel: string }> = {};
      for (const t of bundle.teams) {
        tDrafts[t.id] = { groupId: t.groupId || '', matchIdLabel: t.matchIdLabel || '' };
      }
      setTeamDrafts(tDrafts);

      const pDrafts: Record<number, any> = {};
      for (const p of bundle.payouts) {
        pDrafts[p.id] = {
          teamId: p.teamId ? String(p.teamId) : '',
          prizeAmount: p.prizeAmount,
          paymentReference: p.paymentReference || '',
          paymentDate: p.paymentDate || '',
          status: p.status,
        };
      }
      setPayoutDrafts(pDrafts);
    } catch (err: any) {
      showToast('err', extractErrMsg(err, 'Failed to load admin data from Firebase'));
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && isAuthorizedAdminUser(fbUser)) {
        setAdminUser({
          id: 1,
          name: fbUser.displayName || 'Shivam Kumar',
          email: fbUser.email || SUPER_ADMIN_EMAIL,
          role: 'super_admin',
        });
        setAuthError('');
        try {
          await ensureAdminSeeded({
            uid: fbUser.uid,
            email: fbUser.email || SUPER_ADMIN_EMAIL,
            displayName: fbUser.displayName,
          });
        } catch (err: any) {
          showToast('err', extractErrMsg(err, 'Notice: default tournament seed could not be initialized automatically.'));
        }
      } else if (fbUser) {
        setAuthError(
          `Access denied for ${fbUser.email || 'this account'}. Only ${SUPER_ADMIN_EMAIL} is authorized.`
        );
        await signOutAdmin().catch(() => {});
        setAdminUser(null);
      } else {
        setAdminUser(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    onAuthPathChange?.(Boolean(adminUser));
  }, [adminUser, onAuthPathChange]);

  useEffect(() => {
    if (authReady && adminUser) {
      loadAllAdminData();
    }
  }, [authReady, adminUser]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      const fbUser = await signInAdminWithGoogle();
      if (isAuthorizedAdminUser(fbUser)) {
        try {
          await ensureAdminSeeded({
            uid: fbUser.uid,
            email: fbUser.email || SUPER_ADMIN_EMAIL,
            displayName: fbUser.displayName,
          });
        } catch (seedErr: any) {
          showToast('err', extractErrMsg(seedErr, 'Notice: default tournament seed could not be initialized automatically.'));
        }
        setAdminUser({
          id: 1,
          name: fbUser.displayName || 'Shivam Kumar',
          email: fbUser.email || SUPER_ADMIN_EMAIL,
          role: 'super_admin',
        });
      }
    } catch (err: any) {
      setAuthError(extractErrMsg(err, 'Unable to sign in with Google.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOutAdmin().catch(() => {});
    setAdminUser(null);
  };

  const handleViewScreenshot = async (registrationId: string) => {
    try {
      const dataUrl = await adminFetchPaymentScreenshot(registrationId);
      setScreenshotModalUrl(dataUrl);
    } catch (err: any) {
      showToast('err', extractErrMsg(err, 'Unable to load payment screenshot'));
    }
  };

  const handleExportCsv = (gameFilter: 'all' | GameKey = 'all') => {
    try {
      exportTeamsToCsv(teams, gameFilter);
    } catch (err: any) {
      showToast('err', extractErrMsg(err, 'Export failed'));
    }
  };

  // ==========================================
  // UNAUTHENTICATED GOOGLE SUPER ADMIN SIGN IN
  // ==========================================
  if (!authReady) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center text-sm text-[#9CA3AF]">
        Checking organizer authentication...
      </div>
    );
  }

  if (!adminUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-14 animate-fade-up">
        <div className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#A78BFA]">
              <Shield className="w-4 h-4" />
              <span>Super Admin Console · Restricted Access</span>
            </div>
            <h1 className="font-display text-3xl font-bold text-white">
              Admin Dashboard Sign In
            </h1>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Sign in with the verified Super Admin Google account ({SUPER_ADMIN_EMAIL}) to verify
              ₹99 payments, approve squads, update tournament settings/QR codes, add games, and
              export records permanently stored in Firebase.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={authLoading}
            className="btn-esports-primary w-full py-3.5 px-5 rounded-lg text-sm font-semibold min-h-[46px] flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            <Shield className="w-4 h-4" />
            <span>{authLoading ? 'Opening Google Sign-In...' : 'Sign In with Google (Super Admin)'}</span>
          </button>

          <div className="pt-2 border-t border-white/10 text-[11px] text-[#9CA3AF] space-y-1">
            <div>No public admin registration permitted.</div>
            <div className="font-mono text-[#A78BFA]">Authorized: {SUPER_ADMIN_EMAIL}</div>
          </div>
        </div>
      </div>
    );
  }

  // Filtered registrations for Module 1
  const filteredTeams = teams.filter((t) => {
    if (regGameFilter !== 'all' && t.game !== regGameFilter) return false;
    if (regPayFilter !== 'all' && t.paymentStatus !== regPayFilter) return false;
    if (regSearch.trim()) {
      const q = regSearch.trim().toLowerCase();
      return (
        t.registrationId.toLowerCase().includes(q) ||
        t.teamName.toLowerCase().includes(q) ||
        t.captainName.toLowerCase().includes(q) ||
        t.college.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const approvedTeamsOnly = teams.filter((t) => t.registrationStatus === 'approved');

  // Auto-calculate score preview for Module 5
  const selectedMatchObj = matches.find((m) => String(m.id) === scoreForm.matchId);
  const activeRule = scoringRules.find((r) => r.game === selectedMatchObj?.game);
  const previewPlacePts = activeRule?.placementPoints[String(scoreForm.placement)] ?? 0;
  const previewKillPts = scoreForm.kills * (activeRule?.killPointValue ?? 1);
  const previewTotalPts = previewPlacePts + previewKillPts;

  const sidebarItems: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Shield className="w-4 h-4" /> },
    { id: 'registrations', label: 'Registrations', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'teams', label: 'Teams & Groups', icon: <Users className="w-4 h-4" /> },
    { id: 'matches', label: 'Match Schedule', icon: <Calendar className="w-4 h-4" /> },
    { id: 'scoring', label: 'Scoring', icon: <Trophy className="w-4 h-4" /> },
    { id: 'prizes', label: 'Prizes & Payouts', icon: <Trophy className="w-4 h-4" /> },
    { id: 'games', label: 'Games & Forms', icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings & Logs', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Admin Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 bg-esports-card rounded-2xl p-4 space-y-4">
          <div className="pb-3 border-b border-white/10">
            <div className="text-xs text-[#A78BFA] font-medium">Organizer Console</div>
            <div className="font-semibold text-white text-sm truncate mt-0.5">
              {adminUser.name}
            </div>
            <div className="text-xs text-[#9CA3AF] truncate">{adminUser.email}</div>
          </div>

          <nav className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5">
            {sidebarItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors min-h-[40px] ${
                  activeTab === item.id
                    ? 'bg-[#8B5CF6] text-white'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-[#111827]'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleLogout}
            className="btn-glass w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#9CA3AF] hover:text-white min-h-[40px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </aside>

        {/* Main Workspace */}
        <div className="flex-1 w-full min-w-0 space-y-6">
          {toast && (
            <div
              className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                toast.type === 'ok'
                  ? 'bg-[#22C55E]/10 border-[#22C55E]/40 text-[#22C55E]'
                  : 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#EF4444]'
              }`}
            >
              {toast.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          {/* OVERVIEW */}
          {activeTab === 'overview' && stats && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-bold text-white">
                  Tournament Overview
                </h1>
                {adminSettings && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const nextStatus =
                          adminSettings.registrationStatus === 'open' ? 'closed' : 'open';
                        await adminSaveSettings({ registrationStatus: nextStatus });
                        await loadAllAdminData();
                        onSettingsUpdated();
                        showToast(
                          'ok',
                          `Registration is now ${nextStatus.toUpperCase()}.`
                        );
                      } catch (err: any) {
                        showToast('err', extractErrMsg(err, 'Failed to update registration status'));
                      }
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold min-h-[40px] ${
                      adminSettings.registrationStatus === 'open'
                        ? 'bg-[#EF4444]/20 border border-[#EF4444]/50 text-[#EF4444]'
                        : 'btn-esports-primary'
                    }`}
                  >
                    {adminSettings.registrationStatus === 'open'
                      ? 'Close Registrations'
                      : 'Open Registrations Now'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {[
                  { label: 'Total Registered Teams', val: stats.totalTeams },
                  ...(games.length > 0
                    ? games.map((g) => ({
                        label: `${g.name} Squads`,
                        val: stats.countsByGame?.[g.slug] ?? 0,
                      }))
                    : [
                        { label: 'Free Fire Squads', val: stats.freefireRegistrations },
                        { label: 'BGMI Squads', val: stats.bgmiRegistrations },
                      ]),
                  { label: 'Pending Payments', val: stats.pendingPayments },
                  { label: 'Verified Payments', val: stats.verifiedPayments },
                  { label: 'Approved Teams', val: stats.approvedTeams },
                  { label: 'Rejected / Disqualified', val: stats.rejectedRegistrations },
                  { label: 'Total Collected (Verified)', val: formatINR(stats.totalCollectedAmount) },
                  { label: 'Allocated Prize Pool', val: formatINR(stats.prizePoolAllocation) },
                ].map((k) => (
                  <div key={k.label} className="bg-esports-card hover-shift rounded-xl p-4 space-y-1">
                    <span className="text-xs text-[#9CA3AF] block">{k.label}</span>
                    <span className="font-mono text-2xl font-bold text-white">{k.val}</span>
                  </div>
                ))}
              </div>

              <div className="bg-esports-card rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-xl font-bold text-white">Recent Admin Activity</h2>
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF]">No administrative actions logged yet.</p>
                ) : (
                  <div className="divide-y divide-white/10 text-xs">
                    {auditLogs.slice(0, 8).map((log) => (
                      <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <div>
                          <span className="font-semibold text-white">{log.admin_name}</span>
                          <span className="text-[#A78BFA] font-mono mx-2">{log.action}</span>
                          <span className="text-[#9CA3AF]">{log.details}</span>
                        </div>
                        <span className="font-mono text-[11px] text-[#9CA3AF] shrink-0">
                          {new Date(log.created_at).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MODULE 1: REGISTRATION MANAGEMENT */}
          {activeTab === 'registrations' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-bold text-white">
                  Registration Management
                </h1>
                <button
                  type="button"
                  onClick={() => handleExportCsv(regGameFilter)}
                  className="btn-glass px-4 py-2 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-2 min-h-[40px]"
                >
                  <Download className="w-4 h-4 text-[#A78BFA]" />
                  <span>Export CSV</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Search ID, team, captain, college..."
                  className="px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white focus:outline-none focus:border-[#8B5CF6] min-h-[42px]"
                />
                <select
                  value={regGameFilter}
                  onChange={(e) => setRegGameFilter(e.target.value as any)}
                  className="px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white min-h-[42px]"
                >
                  <option value="all">All Games</option>
                  {games.map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={regPayFilter}
                  onChange={(e) => setRegPayFilter(e.target.value)}
                  className="px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white min-h-[42px]"
                >
                  <option value="all">All Payment Statuses</option>
                  <option value="awaiting_payment">Awaiting Payment</option>
                  <option value="under_verification">Under Verification</option>
                  <option value="payment_verified">Payment Verified</option>
                  <option value="payment_rejected">Payment Rejected</option>
                </select>
              </div>

              {filteredTeams.length === 0 ? (
                <div className="bg-esports-card rounded-xl p-8 text-center text-sm text-[#9CA3AF]">
                  No team registrations match your current filters.
                </div>
              ) : (
                <div className="bg-esports-card rounded-2xl overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-white/10 bg-[#111827] text-[#9CA3AF]">
                        <th className="py-3 px-4">ID</th>
                        <th className="py-3 px-4">Team &amp; Captain</th>
                        <th className="py-3 px-4">Game</th>
                        <th className="py-3 px-4">Payment</th>
                        <th className="py-3 px-4">Approval</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {filteredTeams.map((t) => (
                        <tr key={t.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4 font-mono font-bold text-[#A78BFA]">
                            {t.registrationId}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-white">{t.teamName}</div>
                            <div className="text-[#9CA3AF]">
                              {t.captainName} · {t.captainPhone}
                            </div>
                            {t.captainEmail && (
                              <div className="text-[11px] text-[#A78BFA] truncate max-w-[220px]">
                                {t.captainEmail}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 uppercase font-semibold text-white">
                            {t.game}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={
                                t.paymentStatus === 'payment_verified'
                                  ? 'text-[#22C55E] font-semibold'
                                  : t.paymentStatus === 'payment_rejected'
                                  ? 'text-[#EF4444]'
                                  : 'text-[#9CA3AF]'
                              }
                            >
                              {formatPaymentStatusLabel(t.paymentStatus)}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={
                                t.registrationStatus === 'approved'
                                  ? 'text-[#22C55E] font-semibold'
                                  : t.registrationStatus === 'rejected' ||
                                    t.registrationStatus === 'disqualified'
                                  ? 'text-[#EF4444]'
                                  : 'text-white'
                              }
                            >
                              {formatRegistrationStatusLabel(t.registrationStatus)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedTeamModal(t)}
                              className="btn-glass px-2.5 py-1.5 rounded-lg text-white"
                            >
                              Details
                            </button>
                            {t.registrationStatus !== 'approved' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminApproveRegistration(t.registrationId);
                                    await loadAllAdminData();
                                    onSettingsUpdated();
                                    showToast('ok', `Approved ${t.registrationId}`);
                                  } catch (err: any) {
                                    showToast('err', extractErrMsg(err, 'Failed to approve team'));
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#22C55E]/20 border border-[#22C55E]/40 text-[#22C55E] font-semibold"
                              >
                                Approve
                              </button>
                            )}
                            {t.registrationStatus !== 'rejected' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminRejectRegistration(
                                      t.registrationId,
                                      'Rejected by organizer'
                                    );
                                    await loadAllAdminData();
                                    onSettingsUpdated();
                                    showToast('ok', `Rejected ${t.registrationId}`);
                                  } catch (err: any) {
                                    showToast('err', extractErrMsg(err, 'Failed to reject team'));
                                  }
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444]"
                              >
                                Reject
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* MODULE 2: PAYMENT VERIFICATION */}
          {activeTab === 'payments' && (
            <div className="space-y-5">
              <h1 className="font-display text-3xl font-bold text-white">
                Payment Verification Queue
              </h1>
              {payments.length === 0 ? (
                <div className="bg-esports-card rounded-xl p-8 text-center text-sm text-[#9CA3AF]">
                  No payment submissions received yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {payments.map((p) => (
                    <div key={p.id} className="bg-esports-card rounded-2xl p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-[#A78BFA]">
                              {p.registrationId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="uppercase text-white font-semibold">{p.game}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[#22C55E]">₹{p.amount}</span>
                          </div>
                          <h3 className="text-base font-semibold text-white">{p.teamName}</h3>
                          <p className="text-xs text-[#9CA3AF]">
                            UTR / Reference:{' '}
                            <span className="font-mono text-white">{p.transactionId}</span> · Paid:{' '}
                            <span className="font-mono">{p.paymentDate}</span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {p.hasScreenshot && (
                            <button
                              type="button"
                              onClick={() => handleViewScreenshot(p.registrationId)}
                              className="btn-glass px-3 py-2 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#A78BFA]" />
                              <span>View Screenshot</span>
                            </button>
                          )}
                          <span
                            className={`text-xs font-semibold px-2.5 py-1 rounded ${
                              p.status === 'payment_verified'
                                ? 'text-[#22C55E]'
                                : p.status === 'payment_rejected'
                                ? 'text-[#EF4444]'
                                : 'text-[#A78BFA]'
                            }`}
                          >
                            {formatPaymentStatusLabel(p.status)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-white/10">
                        <input
                          type="text"
                          value={paymentNotes[p.id] ?? p.adminNote ?? ''}
                          onChange={(e) =>
                            setPaymentNotes((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="Verification note (e.g. Confirmed in UPI statement)"
                          className="flex-1 px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminVerifyPayment(
                                p.registrationId,
                                paymentNotes[p.id] || 'Verified against bank statement'
                              );
                              await loadAllAdminData();
                              onSettingsUpdated();
                              showToast('ok', `Verified payment ${p.transactionId}`);
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to verify payment'));
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#22C55E] text-[#080B14] font-semibold text-xs inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Verify Payment</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminRejectPayment(
                                p.registrationId,
                                paymentNotes[p.id] || 'Reference not found in statement'
                              );
                              await loadAllAdminData();
                              onSettingsUpdated();
                              showToast('ok', `Rejected payment ${p.transactionId}`);
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to reject payment'));
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#EF4444]/20 border border-[#EF4444]/50 text-[#EF4444] font-semibold text-xs inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MODULE 3: TEAM MANAGEMENT (GROUPS, MATCH IDS, DISQUALIFY) */}
          {activeTab === 'teams' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-bold text-white">
                  Approved Teams &amp; Group Assignment
                </h1>
                <button
                  type="button"
                  onClick={() => handleExportCsv('all')}
                  className="px-4 py-2 rounded-lg bg-[#161E30] border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-2 min-h-[40px]"
                >
                  <Download className="w-4 h-4 text-[#A78BFA]" />
                  <span>Export All CSV</span>
                </button>
              </div>

              {approvedTeamsOnly.length === 0 ? (
                <div className="bg-esports-card rounded-xl p-8 text-center text-sm text-[#9CA3AF]">
                  No approved teams yet. Verify payments and approve squads in Registrations first.
                </div>
              ) : (
                <div className="space-y-3">
                  {approvedTeamsOnly.map((t) => (
                    <div
                      key={t.id}
                      className="bg-esports-card rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-[#A78BFA]">
                          {t.registrationId} · {t.game.toUpperCase()}
                        </div>
                        <div className="font-semibold text-white text-sm">{t.teamName}</div>
                        <div className="text-xs text-[#9CA3AF]">
                          {t.players.map((p) => `${p.inGameName} (${p.gameUid})`).join(' · ')}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={teamDrafts[t.id]?.groupId ?? ''}
                          onChange={(e) =>
                            setTeamDrafts((prev) => ({
                              ...prev,
                              [t.id]: { ...prev[t.id], groupId: e.target.value },
                            }))
                          }
                          placeholder="Group (e.g. Group A)"
                          className="w-32 px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={teamDrafts[t.id]?.matchIdLabel ?? ''}
                          onChange={(e) =>
                            setTeamDrafts((prev) => ({
                              ...prev,
                              [t.id]: { ...prev[t.id], matchIdLabel: e.target.value },
                            }))
                          }
                          placeholder="Match ID"
                          className="w-28 px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminUpdateTeamGroupOrStatus(
                                t.registrationId,
                                teamDrafts[t.id] || {}
                              );
                              await loadAllAdminData();
                              showToast('ok', `Updated ${t.registrationId}`);
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to update team group'));
                            }
                          }}
                          className="px-3 py-2 rounded-lg bg-[#8B5CF6] text-white text-xs font-semibold"
                        >
                          Save Group
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminUpdateTeamGroupOrStatus(t.registrationId, {
                                registrationStatus: 'disqualified',
                              });
                              await loadAllAdminData();
                              onSettingsUpdated();
                              showToast('ok', `Disqualified ${t.registrationId}`);
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to disqualify team'));
                            }
                          }}
                          className="px-3 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444] text-xs font-semibold"
                        >
                          Disqualify
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MODULE 4: MATCH MANAGEMENT */}
          {activeTab === 'matches' && (
            <div className="space-y-6">
              <h1 className="font-display text-3xl font-bold text-white">Match Management</h1>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const participatingTeams = newMatch.participatingTeamsText
                      .split(',')
                      .map((s) => s.trim().toUpperCase())
                      .filter(Boolean);
                    await adminCreateMatch({
                      game: newMatch.game,
                      matchNumber: Number(newMatch.matchNumber),
                      groupId: newMatch.groupId,
                      participatingTeams,
                      matchDate: newMatch.matchDate,
                      matchTime: newMatch.matchTime,
                      instructions: newMatch.instructions,
                      status: newMatch.status,
                      isPublished: newMatch.isPublished,
                    });
                    await loadAllAdminData();
                    showToast('ok', 'Match scheduled.');
                  } catch (err: any) {
                    showToast('err', extractErrMsg(err, 'Failed to publish match'));
                  }
                }}
                className="bg-esports-card rounded-2xl p-6 space-y-4"
              >
                <h2 className="font-display text-xl font-bold text-white">Create Match Lobby</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={newMatch.game}
                    onChange={(e) => setNewMatch((p) => ({ ...p, game: e.target.value as GameKey }))}
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                  >
                    {games.map((g) => (
                      <option key={g.slug} value={g.slug}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={newMatch.matchNumber}
                    onChange={(e) => setNewMatch((p) => ({ ...p, matchNumber: Number(e.target.value) }))}
                    placeholder="Match #"
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    required
                    value={newMatch.groupId}
                    onChange={(e) => setNewMatch((p) => ({ ...p, groupId: e.target.value }))}
                    placeholder="Group (e.g. Group A)"
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="date"
                    required
                    value={newMatch.matchDate}
                    onChange={(e) => setNewMatch((p) => ({ ...p, matchDate: e.target.value }))}
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    required
                    value={newMatch.matchTime}
                    onChange={(e) => setNewMatch((p) => ({ ...p, matchTime: e.target.value }))}
                    placeholder="Time (e.g. 02:30 PM)"
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                  />
                  <select
                    value={newMatch.status}
                    onChange={(e) => setNewMatch((p) => ({ ...p, status: e.target.value as any }))}
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="live">Live</option>
                    <option value="completed">Completed</option>
                    <option value="postponed">Postponed</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={newMatch.participatingTeamsText}
                  onChange={(e) => setNewMatch((p) => ({ ...p, participatingTeamsText: e.target.value }))}
                  placeholder="Participating Registration IDs comma-separated (e.g. FF001, FF002)"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                />

                <input
                  type="text"
                  value={newMatch.instructions}
                  onChange={(e) => setNewMatch((p) => ({ ...p, instructions: e.target.value }))}
                  placeholder="Lobby instructions (map, check-in window, room rules)"
                  className="w-full px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                />

                <button type="submit" className="btn-esports-primary px-5 py-2.5 rounded-lg text-xs font-semibold">
                  Publish Match Schedule
                </button>
              </form>

              <div className="space-y-3">
                {matches.map((m) => (
                  <div key={m.id} className="bg-esports-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono text-[#A78BFA] uppercase">{m.game}</span> ·{' '}
                      <strong className="text-white">Match #{m.matchNumber} ({m.groupId})</strong>
                      <div className="text-[#9CA3AF] mt-0.5 font-mono">
                        {m.matchDate} · {m.matchTime} · {m.status.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={m.status}
                        onChange={async (e) => {
                          try {
                            await adminUpdateMatchStatus(
                              m.id,
                              e.target.value as MatchScheduleItem['status']
                            );
                            await loadAllAdminData();
                            showToast('ok', `Match #${m.matchNumber} status updated`);
                          } catch (err: any) {
                            showToast('err', extractErrMsg(err, 'Failed to update match status'));
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#111827] border border-white/10 text-white"
                      >
                        <option value="upcoming">Upcoming</option>
                        <option value="live">Live</option>
                        <option value="completed">Completed</option>
                        <option value="postponed">Postponed</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminDeleteMatch(m.id);
                            await loadAllAdminData();
                            showToast('ok', 'Match deleted');
                          } catch (err: any) {
                            showToast('err', extractErrMsg(err, 'Failed to delete match'));
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#EF4444]/15 text-[#EF4444]"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MODULE 5: SCORING MANAGEMENT */}
          {activeTab === 'scoring' && (
            <div className="space-y-6">
              <h1 className="font-display text-3xl font-bold text-white">Scoring Management</h1>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const matchObj = matches.find((m) => String(m.id) === scoreForm.matchId);
                    const teamObj = approvedTeamsOnly.find((t) => String(t.id) === scoreForm.teamId);
                    if (!matchObj || !teamObj) {
                      showToast('err', 'Please select both a match and an approved team.');
                      return;
                    }
                    await adminRecordMatchScore({
                      match: matchObj,
                      team: teamObj,
                      placement: Number(scoreForm.placement),
                      kills: Number(scoreForm.kills),
                      scoringRule: scoringRules.find((r) => r.game === matchObj.game),
                    });
                    await loadAllAdminData();
                    showToast('ok', 'Match score recorded & leaderboard updated.');
                  } catch (err: any) {
                    showToast('err', extractErrMsg(err, 'Failed to record match score'));
                  }
                }}
                className="bg-esports-card rounded-2xl p-6 space-y-4"
              >
                <h2 className="font-display text-xl font-bold text-white">Record Match Score</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <select
                    required
                    value={scoreForm.matchId}
                    onChange={(e) => setScoreForm((p) => ({ ...p, matchId: e.target.value, teamId: '' }))}
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                  >
                    <option value="">Select Match...</option>
                    {matches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.game.toUpperCase()} · Match #{m.matchNumber} ({m.groupId})
                      </option>
                    ))}
                  </select>

                  <select
                    required
                    value={scoreForm.teamId}
                    onChange={(e) => setScoreForm((p) => ({ ...p, teamId: e.target.value }))}
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs text-white"
                  >
                    <option value="">Select Approved Team...</option>
                    {approvedTeamsOnly
                      .filter((t) => !selectedMatchObj || t.game === selectedMatchObj.game)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.registrationId} — {t.teamName}
                        </option>
                      ))}
                  </select>

                  <input
                    type="number"
                    min={1}
                    max={25}
                    required
                    value={scoreForm.placement}
                    onChange={(e) => setScoreForm((p) => ({ ...p, placement: Number(e.target.value) }))}
                    placeholder="Placement (1..16)"
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                  />

                  <input
                    type="number"
                    min={0}
                    max={99}
                    required
                    value={scoreForm.kills}
                    onChange={(e) => setScoreForm((p) => ({ ...p, kills: Number(e.target.value) }))}
                    placeholder="Total Kills"
                    className="px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-xs font-mono text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[#9CA3AF]">
                  <span className="font-mono">
                    Auto-Calculation: Placement ({previewPlacePts}) + Kills ({previewKillPts}) ={' '}
                    <strong className="text-[#22C55E]">{previewTotalPts} Total Pts</strong>
                  </span>
                  <button type="submit" className="btn-esports-primary px-5 py-2.5 rounded-lg text-xs font-semibold">
                    Save Match Result
                  </button>
                </div>
              </form>

              <div className="bg-esports-card rounded-2xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#111827] text-[#9CA3AF]">
                      <th className="py-3 px-4">Match</th>
                      <th className="py-3 px-4">Team</th>
                      <th className="py-3 px-4 text-right">Rank</th>
                      <th className="py-3 px-4 text-right">Kills</th>
                      <th className="py-3 px-4 text-right">Place Pts</th>
                      <th className="py-3 px-4 text-right">Kill Pts</th>
                      <th className="py-3 px-4 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {results.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 px-4 font-mono">
                          {r.game.toUpperCase()} M#{r.matchNumber}
                        </td>
                        <td className="py-3 px-4 text-white font-semibold">
                          {r.registrationId} · {r.teamName}
                        </td>
                        <td className="py-3 px-4 text-right font-mono">#{r.placement}</td>
                        <td className="py-3 px-4 text-right font-mono">{r.kills}</td>
                        <td className="py-3 px-4 text-right font-mono">{r.placementPoints}</td>
                        <td className="py-3 px-4 text-right font-mono">{r.killPoints}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#A78BFA]">
                          {r.totalPoints}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 6: PRIZE & PAYOUT MANAGEMENT */}
          {activeTab === 'prizes' && (
            <div className="space-y-6">
              <h1 className="font-display text-3xl font-bold text-white">
                Prize &amp; Payout Management
              </h1>
              <p className="text-xs text-[#9CA3AF]">
                Official prize distribution per game: 1st Place wins 40% of total collection, 2nd Place wins 20%, and 3rd, 4th &amp; 5th places receive their ₹99 registration fee back.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {payouts.map((p) => {
                  const d = payoutDrafts[p.id];
                  if (!d) return null;
                  return (
                    <div key={p.id} className="bg-esports-card hover-shift rounded-2xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-mono text-[#A78BFA] uppercase">
                            {p.game}
                          </span>
                          <h2 className="font-display text-xl font-bold text-white">
                            {p.position === 'winner' ? '1st Place (Winner)' : '2nd Place (Runner-up)'}
                          </h2>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            p.status === 'confirmed_paid' ? 'text-[#22C55E]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {p.status === 'confirmed_paid' ? 'Confirmed Paid' : 'Pending Payout'}
                        </span>
                      </div>

                      <div className="space-y-3 text-xs">
                        <select
                          value={d.teamId}
                          onChange={(e) =>
                            setPayoutDrafts((prev) => ({
                              ...prev,
                              [p.id]: { ...prev[p.id], teamId: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                        >
                          <option value="">Select Winning Team...</option>
                          {approvedTeamsOnly
                            .filter((t) => t.game === p.game)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.registrationId} — {t.teamName}
                              </option>
                            ))}
                        </select>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            min={0}
                            value={d.prizeAmount}
                            onChange={(e) =>
                              setPayoutDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...prev[p.id], prizeAmount: Number(e.target.value) },
                              }))
                            }
                            placeholder="Amount ₹"
                            className="px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                          />
                          <input
                            type="date"
                            value={d.paymentDate}
                            onChange={(e) =>
                              setPayoutDrafts((prev) => ({
                                ...prev,
                                [p.id]: { ...prev[p.id], paymentDate: e.target.value },
                              }))
                            }
                            className="px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                          />
                        </div>

                        <input
                          type="text"
                          value={d.paymentReference}
                          onChange={(e) =>
                            setPayoutDrafts((prev) => ({
                              ...prev,
                              [p.id]: { ...prev[p.id], paymentReference: e.target.value },
                            }))
                          }
                          placeholder="Payout UTR / Receipt Reference"
                          className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                        />

                        <select
                          value={d.status}
                          onChange={(e) =>
                            setPayoutDrafts((prev) => ({
                              ...prev,
                              [p.id]: { ...prev[p.id], status: e.target.value as any },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                        >
                          <option value="pending">Pending Verification</option>
                          <option value="confirmed_paid">Confirmed Paid</option>
                        </select>

                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const selectedTeam =
                                approvedTeamsOnly.find((t) => String(t.id) === d.teamId) || null;
                              await adminSavePayout(p, d, selectedTeam);
                              await loadAllAdminData();
                              onSettingsUpdated();
                              showToast('ok', 'Payout record updated.');
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to update payout'));
                            }
                          }}
                          className="btn-esports-primary w-full py-2.5 rounded-lg font-semibold"
                        >
                          Save Payout Record
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MODULE 7: GAMES & CUSTOM REGISTRATION FORMS */}
          {activeTab === 'games' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-3xl font-bold text-white">
                    Games &amp; Custom Registration Forms
                  </h1>
                  <p className="text-xs text-[#9CA3AF] mt-1">
                    Add new tournament games and customize registration form fields permanently. Changes persist across restarts.
                  </p>
                </div>
                {editingGameSlug && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGameSlug(null);
                      setGameEditor(createEmptyGameEditor());
                    }}
                    className="btn-glass px-4 py-2 rounded-lg text-xs font-semibold text-white"
                  >
                    + Create New Game
                  </button>
                )}
              </div>

              {/* Existing Games Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {games.map((g) => (
                  <div
                    key={g.slug}
                    className="bg-esports-card hover-shift rounded-2xl p-5 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#A78BFA] font-bold">
                            {g.shortCode} · {g.slug}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              g.isActive
                                ? 'bg-[#22C55E]/15 text-[#22C55E]'
                                : 'bg-[#EF4444]/15 text-[#EF4444]'
                            }`}
                          >
                            {g.isActive ? 'Active' : 'Hidden'}
                          </span>
                        </div>
                        <h3 className="font-display text-xl font-bold text-white mt-0.5">
                          {g.name}
                        </h3>
                        {g.subtitle && <p className="text-[#9CA3AF]">{g.subtitle}</p>}
                      </div>
                      <span className="font-mono text-white font-semibold">₹{g.entryFee}</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 py-2 border-y border-white/10 text-[#9CA3AF]">
                      <div>
                        Squad: <strong className="text-white">{g.teamSize}</strong>
                      </div>
                      <div>
                        Max: <strong className="text-white">{g.maxTeams}</strong>
                      </div>
                      <div>
                        Custom Fields: <strong className="text-white">{g.customFields.length}</strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGameSlug(g.slug);
                          setGameEditor({
                            slug: g.slug,
                            name: g.name,
                            shortCode: g.shortCode,
                            subtitle: g.subtitle || '',
                            teamSize: g.teamSize,
                            entryFee: g.entryFee,
                            maxTeams: g.maxTeams,
                            uidLabel: g.uidLabel,
                            uidPattern: g.uidPattern,
                            uidHint: g.uidHint || '',
                            requireRollNo: g.requireRollNo,
                            isActive: g.isActive,
                            customFields: (g.customFields || []).map((cf) => ({
                              id: cf.id,
                              label: cf.label,
                              type: cf.type,
                              required: cf.required,
                              placeholder: cf.placeholder || '',
                              optionsText: (cf.options || []).join(', '),
                            })),
                          });
                        }}
                        className="btn-glass px-3 py-1.5 rounded-lg font-semibold text-white"
                      >
                        Edit Game &amp; Form
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleGameActive(g);
                            await loadAllAdminData();
                            onSettingsUpdated();
                            showToast(
                              'ok',
                              `${g.name} is now ${!g.isActive ? 'Active' : 'Hidden'}.`
                            );
                          } catch (err: any) {
                            showToast('err', extractErrMsg(err, 'Failed to update game'));
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#111827] border border-white/10 text-[#9CA3AF] hover:text-white font-semibold"
                      >
                        {g.isActive ? 'Hide Game' : 'Activate Game'}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminDeleteGame(g);
                            if (editingGameSlug === g.slug) {
                              setEditingGameSlug(null);
                              setGameEditor(createEmptyGameEditor());
                            }
                            await loadAllAdminData();
                            onSettingsUpdated();
                            showToast('ok', `Deleted ${g.name}.`);
                          } catch (err: any) {
                            showToast('err', extractErrMsg(err, 'Could not delete game'));
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#EF4444]/15 text-[#EF4444] font-semibold ml-auto"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add / Edit Game + Custom Registration Form Builder */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingGame(true);
                  try {
                    const customFieldsPayload: CustomFormField[] = gameEditor.customFields
                      .filter((f) => f.label.trim().length > 0)
                      .map((f, idx) => {
                        const cleanId =
                          (f.id || f.label)
                            .toLowerCase()
                            .replace(/[^a-z0-9_]+/g, '_')
                            .replace(/^_+|_+$/g, '') || `field_${idx + 1}`;
                        return {
                          id: cleanId.slice(0, 32),
                          label: f.label.trim(),
                          type: f.type,
                          required: f.required,
                          placeholder: f.placeholder.trim(),
                          ...(f.type === 'select'
                            ? {
                                options: f.optionsText
                                  .split(',')
                                  .map((o) => o.trim())
                                  .filter(Boolean),
                              }
                            : {}),
                        };
                      });

                    const payload = {
                      slug: (editingGameSlug || gameEditor.slug).trim().toLowerCase(),
                      name: gameEditor.name.trim(),
                      shortCode: gameEditor.shortCode.trim().toUpperCase(),
                      subtitle: gameEditor.subtitle.trim(),
                      teamSize: Number(gameEditor.teamSize),
                      entryFee: Number(gameEditor.entryFee),
                      maxTeams: Number(gameEditor.maxTeams),
                      uidLabel: gameEditor.uidLabel.trim(),
                      uidPattern: gameEditor.uidPattern.trim(),
                      uidHint: gameEditor.uidHint.trim(),
                      requireRollNo: gameEditor.requireRollNo,
                      isActive: gameEditor.isActive,
                      customFields: customFieldsPayload,
                    };

                    const existingObj = editingGameSlug
                      ? games.find((x) => x.slug === editingGameSlug)
                      : undefined;
                    await adminSaveGameConfig(
                      payload,
                      Boolean(editingGameSlug),
                      existingObj?.sortOrder
                    );
                    showToast(
                      'ok',
                      editingGameSlug
                        ? `Updated ${payload.name} and its registration form.`
                        : `Added new game "${payload.name}" with custom form.`
                    );

                    setEditingGameSlug(null);
                    setGameEditor(createEmptyGameEditor());
                    await loadAllAdminData();
                    onSettingsUpdated();
                  } catch (err: any) {
                    showToast('err', extractErrMsg(err, 'Unable to save game configuration'));
                  } finally {
                    setSavingGame(false);
                  }
                }}
                className="bg-esports-card rounded-2xl p-6 space-y-6 text-xs"
              >
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <h2 className="font-display text-2xl font-bold text-white">
                    {editingGameSlug ? `Edit Game: ${gameEditor.name}` : 'Add New Tournament Game'}
                  </h2>
                  {editingGameSlug && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGameSlug(null);
                        setGameEditor(createEmptyGameEditor());
                      }}
                      className="text-[#9CA3AF] hover:text-white"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Game Title *</span>
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={gameEditor.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGameEditor((prev) => {
                          if (editingGameSlug) return { ...prev, name: val };
                          const autoSlug = val
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-+|-+$/g, '')
                            .slice(0, 30);
                          const autoCode = val
                            .replace(/[^a-zA-Z0-9]/g, '')
                            .toUpperCase()
                            .slice(0, 2);
                          return {
                            ...prev,
                            name: val,
                            slug: prev.slug === '' || prev.slug === prev.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) ? autoSlug : prev.slug,
                            shortCode: prev.shortCode === '' || prev.shortCode === prev.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 2) ? autoCode : prev.shortCode,
                          };
                        });
                      }}
                      placeholder="e.g. Valorant"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Game Slug (URL/DB Key) *</span>
                    <input
                      type="text"
                      required
                      disabled={Boolean(editingGameSlug)}
                      maxLength={30}
                      value={gameEditor.slug}
                      onChange={(e) =>
                        setGameEditor((p) => ({
                          ...p,
                          slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                        }))
                      }
                      placeholder="e.g. valorant"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white disabled:opacity-60"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Registration ID Prefix (2–4 Letters) *</span>
                    <input
                      type="text"
                      required
                      maxLength={4}
                      value={gameEditor.shortCode}
                      onChange={(e) =>
                        setGameEditor((p) => ({
                          ...p,
                          shortCode: e.target.value.toUpperCase().replace(/[^A-Z]/g, ''),
                        }))
                      }
                      placeholder="e.g. VL"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Subtitle / Category</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={gameEditor.subtitle}
                      onChange={(e) => setGameEditor((p) => ({ ...p, subtitle: e.target.value }))}
                      placeholder="e.g. 5v5 Tactical Shooter"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Players per Team (1–10) *</span>
                    <input
                      type="number"
                      required
                      min={1}
                      max={10}
                      value={gameEditor.teamSize}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, teamSize: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Entry Fee per Team (₹) *</span>
                    <input
                      type="number"
                      required
                      min={0}
                      value={gameEditor.entryFee}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, entryFee: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Max Teams Capacity *</span>
                    <input
                      type="number"
                      required
                      min={4}
                      max={500}
                      value={gameEditor.maxTeams}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, maxTeams: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Player UID / Tag Label *</span>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={gameEditor.uidLabel}
                      onChange={(e) => setGameEditor((p) => ({ ...p, uidLabel: e.target.value }))}
                      placeholder="e.g. Riot ID#Tag"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">UID Hint Text</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={gameEditor.uidHint}
                      onChange={(e) => setGameEditor((p) => ({ ...p, uidHint: e.target.value }))}
                      placeholder="e.g. Player#IN1"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                    <span className="text-[#9CA3AF]">UID Validation Regex Pattern *</span>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={gameEditor.uidPattern}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, uidPattern: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-6 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-white">
                    <input
                      type="checkbox"
                      checked={gameEditor.requireRollNo}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, requireRollNo: e.target.checked }))
                      }
                      className="accent-[#8B5CF6]"
                    />
                    <span>Require College Roll No. for Every Player</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-white">
                    <input
                      type="checkbox"
                      checked={gameEditor.isActive}
                      onChange={(e) =>
                        setGameEditor((p) => ({ ...p, isActive: e.target.checked }))
                      }
                      className="accent-[#8B5CF6]"
                    />
                    <span>Active &amp; Visible for Public Registration</span>
                  </label>
                </div>

                {/* Custom Registration Form Fields Builder */}
                <div className="pt-4 border-t border-white/10 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Custom Registration Form Fields ({gameEditor.customFields.length})
                      </h3>
                      <p className="text-[11px] text-[#9CA3AF]">
                        Add extra fields shown specifically when students register for this game (e.g., Peak Rank, Discord ID, Device Model).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setGameEditor((p) => ({
                          ...p,
                          customFields: [
                            ...p.customFields,
                            {
                              id: `custom_${p.customFields.length + 1}`,
                              label: '',
                              type: 'text',
                              required: true,
                              placeholder: '',
                              optionsText: '',
                            },
                          ],
                        }))
                      }
                      className="btn-glass px-3 py-2 rounded-lg font-semibold text-white inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#A78BFA]" />
                      <span>Add Form Field</span>
                    </button>
                  </div>

                  {gameEditor.customFields.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[#111827] border border-white/10 text-[#9CA3AF]">
                      No extra custom fields added yet. Standard team, college, roll number, player roster, and QR payment fields are always included automatically.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {gameEditor.customFields.map((field, idx) => (
                        <div
                          key={idx}
                          className="p-4 rounded-xl bg-[#111827] border border-white/10 space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                            <label className="space-y-1 sm:col-span-2">
                              <span className="text-[#9CA3AF]">Field Label *</span>
                              <input
                                type="text"
                                required
                                value={field.label}
                                onChange={(e) => {
                                  const labelVal = e.target.value;
                                  setGameEditor((p) => {
                                    const next = [...p.customFields];
                                    next[idx] = {
                                      ...next[idx],
                                      label: labelVal,
                                      id:
                                        labelVal
                                          .toLowerCase()
                                          .replace(/[^a-z0-9]+/g, '_')
                                          .replace(/^_+|_+$/g, '')
                                          .slice(0, 32) || `field_${idx + 1}`,
                                    };
                                    return { ...p, customFields: next };
                                  });
                                }}
                                placeholder="e.g. Captain Discord ID or Peak Rank"
                                className="w-full px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 text-white"
                              />
                            </label>

                            <label className="space-y-1">
                              <span className="text-[#9CA3AF]">Input Type</span>
                              <select
                                value={field.type}
                                onChange={(e) =>
                                  setGameEditor((p) => {
                                    const next = [...p.customFields];
                                    next[idx] = {
                                      ...next[idx],
                                      type: e.target.value as 'text' | 'number' | 'select',
                                    };
                                    return { ...p, customFields: next };
                                  })
                                }
                                className="w-full px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 text-white"
                              >
                                <option value="text">Text</option>
                                <option value="number">Number</option>
                                <option value="select">Dropdown (Select)</option>
                              </select>
                            </label>

                            <div className="flex items-center justify-between gap-2 pb-1">
                              <label className="flex items-center gap-1.5 text-white cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={field.required}
                                  onChange={(e) =>
                                    setGameEditor((p) => {
                                      const next = [...p.customFields];
                                      next[idx] = { ...next[idx], required: e.target.checked };
                                      return { ...p, customFields: next };
                                    })
                                  }
                                  className="accent-[#8B5CF6]"
                                />
                                <span>Required</span>
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setGameEditor((p) => ({
                                    ...p,
                                    customFields: p.customFields.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="p-2 rounded-lg bg-[#EF4444]/15 text-[#EF4444]"
                                title="Remove field"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {field.type === 'select' ? (
                            <label className="block space-y-1">
                              <span className="text-[#9CA3AF]">
                                Dropdown Options (comma-separated) *
                              </span>
                              <input
                                type="text"
                                required
                                value={field.optionsText}
                                onChange={(e) =>
                                  setGameEditor((p) => {
                                    const next = [...p.customFields];
                                    next[idx] = { ...next[idx], optionsText: e.target.value };
                                    return { ...p, customFields: next };
                                  })
                                }
                                placeholder="e.g. Bronze-Gold, Platinum-Diamond, Ascendant+"
                                className="w-full px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 text-white"
                              />
                            </label>
                          ) : (
                            <label className="block space-y-1">
                              <span className="text-[#9CA3AF]">Placeholder Hint</span>
                              <input
                                type="text"
                                value={field.placeholder}
                                onChange={(e) =>
                                  setGameEditor((p) => {
                                    const next = [...p.customFields];
                                    next[idx] = { ...next[idx], placeholder: e.target.value };
                                    return { ...p, customFields: next };
                                  })
                                }
                                placeholder="Optional helper text"
                                className="w-full px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 text-white"
                              />
                            </label>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={savingGame}
                  className="btn-esports-primary px-6 py-3 rounded-lg font-semibold"
                >
                  {savingGame
                    ? 'Saving Game...'
                    : editingGameSlug
                    ? 'Save Game & Custom Form Changes'
                    : 'Create Game & Publish Form'}
                </button>
              </form>
            </div>
          )}

          {/* MODULE 8: SETTINGS, QR CODE, RULES & SUPPORT MESSAGES */}
          {activeTab === 'settings' && adminSettings && (
            <div className="space-y-8">
              <h1 className="font-display text-3xl font-bold text-white">
                Tournament Settings &amp; Governance
              </h1>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const { qrImageUrl: _unusedQrUrl, ...cleanSettings } = adminSettings;
                    await adminSaveSettings(cleanSettings);
                    await loadAllAdminData();
                    onSettingsUpdated();
                    showToast('ok', 'Tournament settings saved permanently.');
                  } catch (err: any) {
                    showToast('err', extractErrMsg(err, 'Unable to save tournament settings'));
                  }
                }}
                className="bg-esports-card rounded-2xl p-6 space-y-5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Tournament Name</span>
                    <input
                      type="text"
                      value={adminSettings.tournamentName}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, tournamentName: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Registration Status</span>
                    <select
                      value={adminSettings.registrationStatus}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, registrationStatus: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    >
                      <option value="closed">Closed (Pending Clearance)</option>
                      <option value="open">Open for Squads</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Default Entry Fee per Team (₹)</span>
                    <input
                      type="number"
                      min={0}
                      value={adminSettings.entryFee}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, entryFee: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Tournament Date</span>
                    <input
                      type="text"
                      value={adminSettings.tournamentDate}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, tournamentDate: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Registration Opening Date &amp; Time</span>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(adminSettings.registrationStart)}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, registrationStart: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Registration Closing Date &amp; Time</span>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(adminSettings.registrationEnd)}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, registrationEnd: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Venue</span>
                    <input
                      type="text"
                      value={adminSettings.venue}
                      onChange={(e) => setAdminSettings((s: any) => ({ ...s, venue: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Payment Deadline Label</span>
                    <input
                      type="text"
                      value={adminSettings.paymentDeadline || ''}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, paymentDeadline: e.target.value }))
                      }
                      placeholder="e.g. 16 Dec 2026, 11:59 PM"
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Default Capacity (Teams per Game)</span>
                    <input
                      type="number"
                      min={4}
                      value={adminSettings.maxTeamsPerGame}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, maxTeamsPerGame: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>
                </div>

                {/* Prize Config */}
                <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-[#111827] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Free Fire Prize Pool</span>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={adminSettings.ffPrizeConfirmed}
                          onChange={(e) =>
                            setAdminSettings((s: any) => ({
                              ...s,
                              ffPrizeConfirmed: e.target.checked,
                            }))
                          }
                        />
                        <span>Confirmed</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={adminSettings.ffFirstPrize}
                        onChange={(e) =>
                          setAdminSettings((s: any) => ({ ...s, ffFirstPrize: Number(e.target.value) }))
                        }
                        placeholder="1st Prize ₹"
                        className="px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 font-mono text-white"
                      />
                      <input
                        type="number"
                        value={adminSettings.ffRunnerPrize}
                        onChange={(e) =>
                          setAdminSettings((s: any) => ({ ...s, ffRunnerPrize: Number(e.target.value) }))
                        }
                        placeholder="Runner-up ₹"
                        className="px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 font-mono text-white"
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-[#111827] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">BGMI Prize Pool</span>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={adminSettings.bgmiPrizeConfirmed}
                          onChange={(e) =>
                            setAdminSettings((s: any) => ({
                              ...s,
                              bgmiPrizeConfirmed: e.target.checked,
                            }))
                          }
                        />
                        <span>Confirmed</span>
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={adminSettings.bgmiFirstPrize}
                        onChange={(e) =>
                          setAdminSettings((s: any) => ({
                            ...s,
                            bgmiFirstPrize: Number(e.target.value),
                          }))
                        }
                        placeholder="1st Prize ₹"
                        className="px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 font-mono text-white"
                      />
                      <input
                        type="number"
                        value={adminSettings.bgmiRunnerPrize}
                        onChange={(e) =>
                          setAdminSettings((s: any) => ({
                            ...s,
                            bgmiRunnerPrize: Number(e.target.value),
                          }))
                        }
                        placeholder="Runner-up ₹"
                        className="px-3 py-2 rounded-lg bg-[#080B14] border border-white/10 font-mono text-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Payment & Announcement */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Approved Payment UPI / Account</span>
                    <input
                      type="text"
                      value={adminSettings.paymentUpiId}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, paymentUpiId: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 font-mono text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Account Holder Name</span>
                    <input
                      type="text"
                      value={adminSettings.paymentAccountName}
                      onChange={(e) =>
                        setAdminSettings((s: any) => ({ ...s, paymentAccountName: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[#9CA3AF]">Public Announcement Banner</span>
                  <input
                    type="text"
                    value={adminSettings.announcementText}
                    onChange={(e) =>
                      setAdminSettings((s: any) => ({ ...s, announcementText: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                  />
                </label>

                <button type="submit" className="btn-esports-primary px-6 py-3 rounded-lg font-semibold">
                  Save &amp; Publish Settings
                </button>
              </form>

              {/* Payment QR Code Manager */}
              <div className="bg-esports-card rounded-2xl p-6 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-xl font-bold text-white inline-flex items-center gap-2">
                      <QrCode className="w-5 h-5 text-[#A78BFA]" />
                      <span>Payment Receiving QR Code</span>
                    </h2>
                    <p className="text-[#9CA3AF] mt-0.5">
                      Upload your UPI QR image (PNG, JPEG, or WebP up to 2 MB). All new registrations immediately show this QR until you change or reset it.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded font-semibold ${
                      adminSettings.hasCustomQr
                        ? 'bg-[#22C55E]/15 text-[#22C55E]'
                        : 'bg-[#8B5CF6]/15 text-[#A78BFA]'
                    }`}
                  >
                    {adminSettings.hasCustomQr ? 'Custom QR Active' : 'Built-in Demo QR Active'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-xl bg-[#111827] border border-white/10">
                  {adminSettings.hasCustomQr && adminSettings.qrImageUrl && !qrPreviewErr ? (
                    <img
                      src={adminSettings.qrImageUrl}
                      alt="Active Custom Payment QR"
                      onError={() => setQrPreviewErr(true)}
                      className="w-32 h-32 rounded-xl bg-white p-1.5 object-contain shrink-0 border border-white/20"
                    />
                  ) : (
                    <div className="w-32 h-32 rounded-xl bg-[#080B14] border border-dashed border-white/20 flex flex-col items-center justify-center text-center p-2 shrink-0 text-[#9CA3AF]">
                      <QrCode className="w-8 h-8 text-[#A78BFA] mb-1" />
                      <span>Demo QR Shown Publicly</span>
                    </div>
                  )}

                  <div className="flex-1 space-y-3 w-full">
                    <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-lg bg-[#080B14] border border-white/10">
                      <Upload className="w-4 h-4 text-[#A78BFA] shrink-0" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => setQrFile(e.target.files?.[0] || null)}
                        className="text-xs text-[#9CA3AF] file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#8B5CF6]/20 file:text-white w-full"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={!qrFile || qrBusy}
                        onClick={async () => {
                          if (!qrFile) return;
                          setQrBusy(true);
                          try {
                            await adminUploadPaymentQr(qrFile);
                            setQrFile(null);
                            await loadAllAdminData();
                            onSettingsUpdated();
                            showToast('ok', 'Payment QR code updated permanently.');
                          } catch (err: any) {
                            showToast('err', extractErrMsg(err, 'Failed to upload QR code'));
                          } finally {
                            setQrBusy(false);
                          }
                        }}
                        className="btn-esports-primary px-4 py-2 rounded-lg font-semibold disabled:opacity-50"
                      >
                        {qrBusy ? 'Uploading...' : 'Upload & Save QR Code'}
                      </button>

                      {adminSettings.hasCustomQr && (
                        <button
                          type="button"
                          disabled={qrBusy}
                          onClick={async () => {
                            setQrBusy(true);
                            try {
                              await adminResetPaymentQr();
                              await loadAllAdminData();
                              onSettingsUpdated();
                              showToast('ok', 'Reverted to built-in demo QR code.');
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to reset QR code'));
                            } finally {
                              setQrBusy(false);
                            }
                          }}
                          className="px-4 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444] font-semibold"
                        >
                          Reset to Demo QR
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Support Inbox */}
              <div className="bg-esports-card rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-xl font-bold text-white">Support Inquiries</h2>
                {supportMessages.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF]">No support messages received yet.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {supportMessages.map((msg) => (
                      <div key={msg.id} className="p-4 rounded-xl bg-[#111827] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="font-semibold text-white">
                            {msg.subject} {msg.registration_id ? `(${msg.registration_id})` : ''}
                          </div>
                          <div className="text-[#9CA3AF]">
                            From {msg.name} ({msg.email})
                          </div>
                          <p className="text-white/90">{msg.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminToggleSupportStatus(msg);
                              await loadAllAdminData();
                            } catch (err: any) {
                              showToast('err', extractErrMsg(err, 'Failed to update inquiry status'));
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg font-semibold shrink-0 ${
                            msg.status === 'resolved'
                              ? 'bg-[#22C55E]/20 text-[#22C55E]'
                              : 'bg-[#8B5CF6] text-white'
                          }`}
                        >
                          {msg.status === 'resolved' ? 'Resolved' : 'Mark Resolved'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Team Details Modal */}
      {selectedTeamModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#161E30] border border-white/15 rounded-2xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-mono text-xs text-[#A78BFA]">
                  {selectedTeamModal.registrationId} · {selectedTeamModal.game.toUpperCase()}
                </div>
                <h2 className="font-display text-2xl font-bold text-white">
                  {selectedTeamModal.teamName}
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  {selectedTeamModal.college} · {selectedTeamModal.department} (
                  {selectedTeamModal.semester})
                </p>
                {selectedTeamModal.captainEmail && (
                  <p className="text-xs text-[#A78BFA] mt-1">
                    Leader Email: {selectedTeamModal.captainEmail} · {selectedTeamModal.captainPhone}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeamModal(null)}
                className="p-1.5 rounded-lg bg-[#111827] text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {selectedTeamModal.players.map((p) => (
                <div
                  key={p.slot}
                  className="p-3 rounded-xl bg-[#111827] border border-white/10 flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="text-[#9CA3AF]">P{p.slot}: </span>
                    <span className="font-semibold text-white">{p.fullName}</span>
                    <span className="text-[#A78BFA] ml-2">({p.inGameName})</span>
                    <span className="block text-[11px] font-mono text-[#9CA3AF] mt-0.5">
                      Roll No: {p.rollNo || 'N/A'}
                    </span>
                  </div>
                  <span className="font-mono text-white shrink-0">{p.gameUid}</span>
                </div>
              ))}
            </div>

            {selectedTeamModal.customResponses &&
              Object.keys(selectedTeamModal.customResponses).length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-2 text-xs">
                  <div className="font-semibold text-[#A78BFA]">Additional Game Form Responses</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Object.entries(selectedTeamModal.customResponses).map(([k, v]) => (
                      <div key={k} className="p-2.5 rounded-lg bg-[#111827] border border-white/10">
                        <span className="block text-[11px] text-[#9CA3AF]">{k}</span>
                        <span className="font-medium text-white">{v || '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        </div>
      )}

      {/* Authenticated Payment Screenshot Modal */}
      {screenshotModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#161E30] border border-white/15 rounded-2xl max-w-lg w-full p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white">
                Payment Verification Screenshot
              </span>
              <button
                type="button"
                onClick={() => {
                  if (screenshotModalUrl?.startsWith('blob:')) {
                    URL.revokeObjectURL(screenshotModalUrl);
                  }
                  setScreenshotModalUrl(null);
                }}
                className="p-1.5 rounded-lg bg-[#111827] text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={screenshotModalUrl}
              alt="Payment confirmation screenshot"
              className="w-full rounded-xl max-h-[70vh] object-contain bg-[#080B14]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
