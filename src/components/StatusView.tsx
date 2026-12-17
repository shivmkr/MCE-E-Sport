import React, { useState } from 'react';
import { AlertCircle, Search } from 'lucide-react';
import { AppPage, PublicSettings, StatusLookupResult } from '../types';
import { formatRegistrationStatusLabel } from '../utils/api';
import { lookupRegistrationStatus } from '../services/tournamentStore';
import { ButtonSpinner, CopyButton } from './MotionPrimitives';

interface StatusViewProps {
  settings?: PublicSettings | null;
  initialRegId?: string;
  onNavigate: (page: AppPage, options?: { regId?: string }) => void;
}

export const StatusView: React.FC<StatusViewProps> = ({ settings, initialRegId = '', onNavigate: _onNavigate }) => {
  const [registrationId, setRegistrationId] = useState(initialRegId);
  const [captainPhone, setCaptainPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<StatusLookupResult | null>(null);

  const resolveGameName = (slug: string, explicit?: string) => {
    if (explicit) return explicit;
    const found = settings?.games?.find((g) => g.slug === slug);
    if (found) return found.name;
    if (slug === 'freefire') return 'Free Fire';
    if (slug === 'bgmi') return 'BGMI';
    return slug.toUpperCase();
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const data = await lookupRegistrationStatus(registrationId, captainPhone);
      setResult(data);
    } catch (err: any) {
      setError(err.message || 'Unable to locate registration record.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2 border-b border-white/10 pb-6">
        <div className="text-xs font-medium text-[#A78BFA]">
          Protected Verification · Captain Phone Required
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Check Registration Status
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Enter your Registration ID and the captain&apos;s mobile number to check team approval
          and assigned match schedules.
        </p>
      </div>

      <form onSubmit={handleLookup} className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">Registration ID *</span>
            <input
              type="text"
              required
              maxLength={12}
              value={registrationId}
              onChange={(e) => setRegistrationId(e.target.value.toUpperCase())}
              placeholder="FF001 or BG001"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white input-esports min-h-[44px]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#9CA3AF]">Captain Mobile Number *</span>
            <input
              type="tel"
              required
              maxLength={13}
              value={captainPhone}
              onChange={(e) => setCaptainPhone(e.target.value)}
              placeholder="10-digit mobile number"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white input-esports min-h-[44px]"
            />
          </label>
        </div>

        {error && (
          <div
            key={error}
            className="animate-error-shake p-3.5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-sm text-[#EF4444] flex items-start gap-2 shadow-[0_0_20px_-6px_rgba(239,68,68,0.45)]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          data-loading={loading ? 'true' : undefined}
          className="btn-esports-primary px-6 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
        >
          <ButtonSpinner loading={loading}>
            <Search className="w-4 h-4" />
            <span>Check Status</span>
          </ButtonSpinner>
        </button>
      </form>

      {loading && (
        <div className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-5" aria-label="Loading team status">
          <div className="space-y-2 border-b border-white/10 pb-4">
            <div className="h-3.5 w-36 rounded skeleton-shimmer" />
            <div className="h-7 w-56 rounded skeleton-shimmer" />
            <div className="h-3.5 w-44 rounded skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[0, 1].map((n) => (
              <div key={n} className="h-20 rounded-xl skeleton-shimmer" />
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="h-12 rounded-xl skeleton-shimmer" />
            ))}
          </div>
        </div>
      )}

      {result && (
        <div className="bg-esports-card hover-shift rounded-2xl p-6 sm:p-8 space-y-6 animate-fade-up">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <div className="font-mono text-xs text-[#A78BFA] flex items-center gap-2">
                <span>{result.registrationId} · {resolveGameName(result.game, result.gameName)}</span>
                <CopyButton value={result.registrationId} label="Copy Registration ID" />
              </div>
              <h2 className="font-display text-2xl font-bold text-white mt-0.5">
                {result.teamName}
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                {result.college} · {result.department} ({result.semester})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div
              key={result.registrationStatus}
              className="p-4 rounded-xl bg-[#111827] border border-white/10 status-pulse"
            >
              <span className="block text-xs text-[#9CA3AF]">Approval Status</span>
              <span
                className={`font-semibold mt-1 block ${
                  result.registrationStatus === 'approved'
                    ? 'text-[#22C55E]'
                    : result.registrationStatus === 'rejected' || result.registrationStatus === 'disqualified'
                    ? 'text-[#EF4444]'
                    : 'text-white'
                }`}
              >
                {formatRegistrationStatusLabel(result.registrationStatus)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-[#111827] border border-white/10">
              <span className="block text-xs text-[#9CA3AF]">Assigned Match Group</span>
              <span className="font-mono font-semibold text-white mt-1 block">
                {result.groupId || 'Pending Assignment'}
              </span>
            </div>
          </div>

          {result.paymentSummary?.note && (
            <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444]">
              Admin Note: {result.paymentSummary.note}
            </div>
          )}

          {result.customResponses && Object.keys(result.customResponses).length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Submitted Game Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {Object.entries(result.customResponses).map(([label, val]) => (
                  <div key={label} className="p-3 rounded-xl bg-[#111827] border border-white/10">
                    <span className="block text-[#9CA3AF]">{label}</span>
                    <span className="font-semibold text-white mt-0.5 block">{val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Safe roster display (IGN + UID only; never private phone numbers) */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Registered Squad Lineup
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {result.players.map((p) => (
                <div
                  key={p.slot}
                  className="p-3.5 rounded-xl bg-[#111827] border border-white/10 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="text-[#9CA3AF]">P{p.slot} · </span>
                    <span className="font-semibold text-white">{p.inGameName}</span>
                  </div>
                  <span className="font-mono text-[#A78BFA]">{p.gameUid}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Match Schedule when approved & published */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Assigned Match Schedule
            </h3>
            {result.registrationStatus !== 'approved' ? (
              <p className="text-xs text-[#9CA3AF]">
                Match room details appear once your team is approved.
              </p>
            ) : result.matches.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">
                No matches assigned yet. Check back after the organizing committee publishes group lobbies.
              </p>
            ) : (
              <div className="space-y-2.5">
                {result.matches.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 rounded-xl bg-[#111827] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-white">
                        Match #{m.matchNumber} · {m.groupId}
                      </span>
                      {m.instructions && (
                        <p className="text-[#9CA3AF] mt-1">{m.instructions}</p>
                      )}
                    </div>
                    <div className="font-mono text-[#A78BFA] shrink-0">
                      {m.matchDate} · {m.matchTime} ({m.status})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
