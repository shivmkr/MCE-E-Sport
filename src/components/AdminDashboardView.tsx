import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  Eye,
  LogOut,
  Settings,
  Shield,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminOverviewStats,
  AdminPaymentRecord,
  AdminPayoutRecord,
  AdminResultRecord,
  AdminTeamRecord,
  AdminUser,
  AuditLogRecord,
  GameKey,
  MatchScheduleItem,
  ScoringRule,
  SupportMessageRecord,
} from '../types';
import {
  apiFetch,
  buildApiUrl,
  formatINR,
  formatPaymentStatusLabel,
  formatRegistrationStatusLabel,
} from '../utils/api';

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
  | 'settings';

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  onSettingsUpdated,
  onAuthPathChange,
}) => {
  // Authentication state held strictly in React memory (never localStorage/sessionStorage)
  const [authStatus, setAuthStatus] = useState<{
    hasAdminAccount: boolean;
    envPasscodeConfigured: boolean;
  } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);

  // Login / First-run setup / Password reset form
  const [setupName, setSetupName] = useState('Shivam Kumar');
  const [email, setEmail] = useState('shivamkumarsv616@gmail.com');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [resetMode, setResetMode] = useState<'none' | 'request' | 'confirm'>('none');
  const [resetCode, setResetCode] = useState('');
  const [adminPasscodeReset, setAdminPasscodeReset] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');

  // Authenticated Change Password state (Settings tab)
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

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
  const [adminSettings, setAdminSettings] = useState<any>(null);
  const [scoringRules, setScoringRules] = useState<ScoringRule[]>([]);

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

  useEffect(() => {
    apiFetch<{ hasAdminAccount: boolean; envPasscodeConfigured: boolean }>('/api/admin/auth-status')
      .then(setAuthStatus)
      .catch(() => setAuthStatus({ hasAdminAccount: true, envPasscodeConfigured: false }));
  }, []);

  const loadAllAdminData = async (activeToken: string) => {
    try {
      const [overviewRes, teamsRes, payRes, matchRes, resRes, payoutRes, setRes, supRes] =
        await Promise.all([
          apiFetch<{ stats: AdminOverviewStats; recentAuditLogs: AuditLogRecord[] }>(
            '/api/admin/overview',
            { token: activeToken }
          ),
          apiFetch<{ teams: AdminTeamRecord[] }>('/api/admin/registrations', { token: activeToken }),
          apiFetch<{ payments: AdminPaymentRecord[] }>('/api/admin/payments', { token: activeToken }),
          apiFetch<{ matches: MatchScheduleItem[] }>('/api/admin/matches', { token: activeToken }),
          apiFetch<{ results: AdminResultRecord[] }>('/api/admin/results', { token: activeToken }),
          apiFetch<{ payouts: AdminPayoutRecord[] }>('/api/admin/payouts', { token: activeToken }),
          apiFetch<{ settings: any; scoringRules: ScoringRule[] }>('/api/admin/settings', {
            token: activeToken,
          }),
          apiFetch<{ messages: SupportMessageRecord[] }>('/api/admin/support', {
            token: activeToken,
          }),
        ]);

      setStats(overviewRes.stats);
      setAuditLogs(overviewRes.recentAuditLogs);
      setTeams(teamsRes.teams);
      setPayments(payRes.payments);
      setMatches(matchRes.matches);
      setResults(resRes.results);
      setPayouts(payoutRes.payouts);
      setAdminSettings(setRes.settings);
      setScoringRules(setRes.scoringRules);
      setSupportMessages(supRes.messages);

      const tDrafts: Record<number, { groupId: string; matchIdLabel: string }> = {};
      for (const t of teamsRes.teams) {
        tDrafts[t.id] = { groupId: t.groupId || '', matchIdLabel: t.matchIdLabel || '' };
      }
      setTeamDrafts(tDrafts);

      const pDrafts: Record<number, any> = {};
      for (const p of payoutRes.payouts) {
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
      if (err.status === 401 || err.status === 403) {
        setToken(null);
        setAdminUser(null);
      }
      showToast('err', err.message || 'Failed to load admin data');
    }
  };

  useEffect(() => {
    onAuthPathChange?.(Boolean(token && adminUser));
  }, [token, adminUser, onAuthPathChange]);

  useEffect(() => {
    if (token) {
      loadAllAdminData(token);
    }
  }, [token]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string; admin: AdminUser }>('/api/admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ name: setupName, email, password }),
      });
      setToken(res.token);
      setAdminUser(res.admin);
      setAuthStatus({ hasAdminAccount: true, envPasscodeConfigured: false });
    } catch (err: any) {
      setAuthError(err.message || 'Failed to create initial organizer account.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string; admin: AdminUser }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(res.token);
      setAdminUser(res.admin);
    } catch (err: any) {
      setAuthError(err.message || 'Invalid credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; emailSent: boolean; message: string }>(
        '/api/admin/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        }
      );
      setAuthNotice(res.message);
      setResetMode('confirm');
    } catch (err: any) {
      setAuthError(err.message || 'Unable to initiate password reset.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>('/api/admin/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          resetCode,
          adminPasscode: adminPasscodeReset,
          newPassword: newResetPassword,
        }),
      });
      setAuthNotice(res.message);
      setResetMode('none');
      setResetCode('');
      setAdminPasscodeReset('');
      setNewResetPassword('');
      setPassword('');
    } catch (err: any) {
      setAuthError(err.message || 'Unable to reset password.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await apiFetch('/api/admin/logout', { method: 'POST', token }).catch(() => {});
    }
    setToken(null);
    setAdminUser(null);
    setPassword('');
  };

  // Protected Screenshot Blob Fetcher
  const handleViewScreenshot = async (paymentId: number) => {
    if (!token) return;
    try {
      const response = await fetch(buildApiUrl(`/api/admin/payments/${paymentId}/screenshot`), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw new Error('Screenshot could not be loaded');
      }
      const blob = await response.blob();
      const objUrl = URL.createObjectURL(blob);
      setScreenshotModalUrl(objUrl);
    } catch (err: any) {
      showToast('err', err.message || 'Unable to load payment screenshot');
    }
  };

  // CSV Export with Bearer auth
  const handleExportCsv = async (gameFilter: 'all' | GameKey = 'all') => {
    if (!token) return;
    try {
      const url =
        gameFilter === 'all'
          ? '/api/admin/registrations/export'
          : `/api/admin/registrations/export?game=${gameFilter}`;
      const res = await fetch(buildApiUrl(url), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `cec-registrations-${gameFilter}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (err: any) {
      showToast('err', err.message || 'Export failed');
    }
  };

  // ==========================================
  // UNAUTHENTICATED LOGIN / FIRST-RUN SETUP / PASSWORD RESET
  // ==========================================
  if (!token || !adminUser) {
    const showFirstRunSetup =
      authStatus && !authStatus.hasAdminAccount && !authStatus.envPasscodeConfigured;

    return (
      <div className="max-w-md mx-auto px-4 py-14 animate-fade-up">
        <div className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#A78BFA]">
              <Shield className="w-4 h-4" />
              <span>Super Admin Console · Restricted Access</span>
            </div>
            <h1 className="font-display text-3xl font-bold text-white">
              {resetMode !== 'none'
                ? 'Reset Admin Password'
                : showFirstRunSetup
                ? 'Initialize Super Admin Account'
                : 'Admin Dashboard Sign In'}
            </h1>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {resetMode !== 'none'
                ? 'Request a 15-minute verification code via email or use your configured ADMIN_PASSCODE to set a new bcrypt-hashed password.'
                : showFirstRunSetup
                ? 'No administrator password has been claimed yet. Initialize the Super Admin account (shivamkumarsv616@gmail.com) or run npm run setup:admin.'
                : 'Sign in with authorized Super Admin credentials to verify ₹99 payments, approve squads, publish schedules, and manage prizes.'}
            </p>
          </div>

          {resetMode === 'request' ? (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">Super Admin Email *</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              {authError && (
                <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="btn-esports-primary w-full py-3 rounded-lg text-sm font-semibold min-h-[44px]"
              >
                {authLoading ? 'Sending Verification Code...' : 'Send Reset Verification Code'}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setResetMode('confirm')}
                  className="text-[#A78BFA] hover:text-white"
                >
                  Already have a code / ADMIN_PASSCODE?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetMode('none');
                    setAuthError('');
                  }}
                  className="text-[#9CA3AF] hover:text-white"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          ) : resetMode === 'confirm' ? (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">Super Admin Email *</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">Email Verification Code (8 characters)</span>
                <input
                  type="text"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  placeholder="e.g. A1B2C3D4"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">Or ADMIN_PASSCODE (If Email Unconfigured)</span>
                <input
                  type="password"
                  value={adminPasscodeReset}
                  onChange={(e) => setAdminPasscodeReset(e.target.value)}
                  placeholder="Optional fallback recovery passcode"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">New Password (Min 8 chars) *</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  placeholder="Enter new strong password"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              {authNotice && (
                <div className="p-3 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 text-xs text-[#A78BFA]">
                  {authNotice}
                </div>
              )}

              {authError && (
                <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="btn-esports-primary w-full py-3 rounded-lg text-sm font-semibold min-h-[44px]"
              >
                {authLoading ? 'Updating Password...' : 'Confirm Password Reset'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setResetMode('none');
                  setAuthError('');
                }}
                className="w-full text-center text-xs text-[#9CA3AF] hover:text-white pt-1"
              >
                Return to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={showFirstRunSetup ? handleBootstrap : handleLogin} className="space-y-4">
              {showFirstRunSetup && (
                <label className="block space-y-1">
                  <span className="text-xs text-[#9CA3AF]">Super Admin Name *</span>
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    placeholder="Shivam Kumar"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">
                  Super Admin Email {authStatus?.envPasscodeConfigured ? '(Optional with Passcode)' : '*'}
                </span>
                <input
                  type="email"
                  required={!authStatus?.envPasscodeConfigured}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="shivamkumarsv616@gmail.com"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#9CA3AF]">
                  {showFirstRunSetup ? 'Choose Admin Password (Min 8 chars) *' : 'Password / Organizer Passcode *'}
                </span>
                <input
                  type="password"
                  required
                  minLength={showFirstRunSetup ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter secure password"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6] min-h-[44px]"
                />
              </label>

              {authNotice && (
                <div className="p-3 rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/40 text-xs text-[#22C55E]">
                  {authNotice}
                </div>
              )}

              {authError && (
                <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="btn-esports-primary w-full py-3 rounded-lg text-sm font-semibold min-h-[44px]"
              >
                {authLoading
                  ? 'Authenticating...'
                  : showFirstRunSetup
                  ? 'Create Super Admin & Enter Dashboard'
                  : 'Sign In to Admin Dashboard'}
              </button>

              {!showFirstRunSetup && (
                <div className="flex items-center justify-between text-xs pt-1 text-[#9CA3AF]">
                  <span>No public registration permitted</span>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode('request');
                      setAuthError('');
                      setAuthNotice('');
                    }}
                    className="text-[#A78BFA] hover:text-white font-medium"
                  >
                    Forgot Password?
                  </button>
                </div>
              )}
            </form>
          )}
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
                      const nextStatus =
                        adminSettings.registrationStatus === 'open' ? 'closed' : 'open';
                      await apiFetch('/api/admin/settings', {
                        method: 'PATCH',
                        token,
                        body: JSON.stringify({ registrationStatus: nextStatus }),
                      });
                      await loadAllAdminData(token);
                      onSettingsUpdated();
                      showToast(
                        'ok',
                        `Registration is now ${nextStatus.toUpperCase()}.`
                      );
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
                  { label: 'Free Fire Squads', val: stats.freefireRegistrations },
                  { label: 'BGMI Squads', val: stats.bgmiRegistrations },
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
                  <option value="freefire">Free Fire</option>
                  <option value="bgmi">BGMI</option>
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
                                    await apiFetch(`/api/admin/registrations/${t.id}/approve`, {
                                      method: 'PATCH',
                                      token,
                                    });
                                    await loadAllAdminData(token);
                                    onSettingsUpdated();
                                    showToast('ok', `Approved ${t.registrationId}`);
                                  } catch (err: any) {
                                    showToast('err', err.message);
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
                                  await apiFetch(`/api/admin/registrations/${t.id}/reject`, {
                                    method: 'PATCH',
                                    token,
                                    body: JSON.stringify({ reason: 'Rejected by organizer' }),
                                  });
                                  await loadAllAdminData(token);
                                  onSettingsUpdated();
                                  showToast('ok', `Rejected ${t.registrationId}`);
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
                              onClick={() => handleViewScreenshot(p.id)}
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
                            await apiFetch(`/api/admin/payments/${p.id}/verify`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify({
                                adminNote: paymentNotes[p.id] || 'Verified against bank statement',
                              }),
                            });
                            await loadAllAdminData(token);
                            showToast('ok', `Verified payment ${p.transactionId}`);
                          }}
                          className="px-4 py-2 rounded-lg bg-[#22C55E] text-[#080B14] font-semibold text-xs inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Verify Payment</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/payments/${p.id}/reject`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify({
                                adminNote: paymentNotes[p.id] || 'Reference not found in statement',
                              }),
                            });
                            await loadAllAdminData(token);
                            showToast('ok', `Rejected payment ${p.transactionId}`);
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
                            await apiFetch(`/api/admin/registrations/${t.id}`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify(teamDrafts[t.id]),
                            });
                            await loadAllAdminData(token);
                            showToast('ok', `Updated ${t.registrationId}`);
                          }}
                          className="px-3 py-2 rounded-lg bg-[#8B5CF6] text-white text-xs font-semibold"
                        >
                          Save Group
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/registrations/${t.id}`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify({ registrationStatus: 'disqualified' }),
                            });
                            await loadAllAdminData(token);
                            onSettingsUpdated();
                            showToast('ok', `Disqualified ${t.registrationId}`);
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
                  const participatingTeams = newMatch.participatingTeamsText
                    .split(',')
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean);
                  await apiFetch('/api/admin/matches', {
                    method: 'POST',
                    token,
                    body: JSON.stringify({
                      game: newMatch.game,
                      matchNumber: Number(newMatch.matchNumber),
                      groupId: newMatch.groupId,
                      participatingTeams,
                      matchDate: newMatch.matchDate,
                      matchTime: newMatch.matchTime,
                      instructions: newMatch.instructions,
                      status: newMatch.status,
                      isPublished: newMatch.isPublished,
                    }),
                  });
                  await loadAllAdminData(token);
                  showToast('ok', 'Match scheduled.');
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
                    <option value="freefire">Free Fire</option>
                    <option value="bgmi">BGMI</option>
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
                          await apiFetch(`/api/admin/matches/${m.id}`, {
                            method: 'PATCH',
                            token,
                            body: JSON.stringify({ status: e.target.value }),
                          });
                          await loadAllAdminData(token);
                          showToast('ok', `Match #${m.matchNumber} status updated`);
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
                          await apiFetch(`/api/admin/matches/${m.id}`, { method: 'DELETE', token });
                          await loadAllAdminData(token);
                          showToast('ok', 'Match deleted');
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
                    await apiFetch('/api/admin/results', {
                      method: 'POST',
                      token,
                      body: JSON.stringify({
                        matchId: Number(scoreForm.matchId),
                        teamId: Number(scoreForm.teamId),
                        placement: Number(scoreForm.placement),
                        kills: Number(scoreForm.kills),
                      }),
                    });
                    await loadAllAdminData(token);
                    showToast('ok', 'Match score recorded & leaderboard updated.');
                  } catch (err: any) {
                    showToast('err', err.message);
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
                              await apiFetch(`/api/admin/payouts/${p.id}`, {
                                method: 'PATCH',
                                token,
                                body: JSON.stringify(d),
                              });
                              await loadAllAdminData(token);
                              onSettingsUpdated();
                              showToast('ok', 'Payout record updated.');
                            } catch (err: any) {
                              showToast('err', err.message);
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

          {/* MODULE 7: SETTINGS, RULES & SUPPORT MESSAGES */}
          {activeTab === 'settings' && adminSettings && (
            <div className="space-y-8">
              <h1 className="font-display text-3xl font-bold text-white">
                Tournament Settings &amp; Governance
              </h1>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/admin/settings', {
                    method: 'PATCH',
                    token,
                    body: JSON.stringify(adminSettings),
                  });
                  await loadAllAdminData(token);
                  onSettingsUpdated();
                  showToast('ok', 'Tournament settings saved and published.');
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
                    <span className="text-[#9CA3AF]">Entry Fee per 4-Player Team (₹)</span>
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
                    <span className="text-[#9CA3AF]">Venue</span>
                    <input
                      type="text"
                      value={adminSettings.venue}
                      onChange={(e) => setAdminSettings((s: any) => ({ ...s, venue: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-white/10 text-white"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[#9CA3AF]">Capacity (Teams per Game)</span>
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

              {/* Admin Password Security */}
              {adminUser.id > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setChangingPassword(true);
                    try {
                      const res = await apiFetch<{ success: boolean; message: string }>(
                        '/api/admin/change-password',
                        {
                          method: 'POST',
                          token,
                          body: JSON.stringify({
                            currentPassword: currentPasswordInput,
                            newPassword: newPasswordInput,
                          }),
                        }
                      );
                      setCurrentPasswordInput('');
                      setNewPasswordInput('');
                      showToast('ok', res.message || 'Password updated.');
                    } catch (err: any) {
                      showToast('err', err.message || 'Unable to update password.');
                    } finally {
                      setChangingPassword(false);
                    }
                  }}
                  className="bg-esports-card rounded-2xl p-6 space-y-4 text-xs"
                >
                  <h2 className="font-display text-xl font-bold text-white">
                    Super Admin Password Security
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-[#9CA3AF]">Current Password *</span>
                      <input
                        type="password"
                        required
                        value={currentPasswordInput}
                        onChange={(e) => setCurrentPasswordInput(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9CA3AF]">New Password (Min 8 chars) *</span>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-white"
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={changingPassword}
                    className="px-5 py-2.5 rounded-lg bg-[#111827] border border-white/15 text-white font-semibold hover:border-[#8B5CF6]"
                  >
                    {changingPassword ? 'Updating...' : 'Change Admin Password'}
                  </button>
                </form>
              )}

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
                            await apiFetch(`/api/admin/support/${msg.id}`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify({
                                status: msg.status === 'resolved' ? 'open' : 'resolved',
                              }),
                            });
                            await loadAllAdminData(token);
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
                  URL.revokeObjectURL(screenshotModalUrl);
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
