import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Phone } from 'lucide-react';
import { PublicSettings } from '../types';
import { submitSupportMessage } from '../services/tournamentStore';
import { ButtonSpinner } from './MotionPrimitives';

interface SupportViewProps {
  mode: 'support' | 'legal';
  initialLegalTab?: 'privacy' | 'refund';
  settings: PublicSettings | null;
}

export const SupportView: React.FC<SupportViewProps> = ({
  mode,
  initialLegalTab: _initialLegalTab = 'privacy',
  settings,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [registrationId, setRegistrationId] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await submitSupportMessage({
        name: name.trim(),
        email: email.trim(),
        registrationId: registrationId.trim().toUpperCase(),
        subject: subject.trim(),
        message: message.trim(),
      });
      setSuccessMsg(res.message);
      setName('');
      setEmail('');
      setRegistrationId('');
      setSubject('');
      setMessage('');
    } catch (err: any) {
      setError(err.message || 'Unable to submit support message.');
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'legal') {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <div className="border-b border-white/10 pb-6">
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            Tournament Privacy Policy
          </h1>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Data protection and retention governance for registered participants.
          </p>
        </div>

        <div className="bg-esports-card rounded-2xl p-6 sm:p-8 space-y-4 text-sm text-[#9CA3AF] leading-relaxed">
          <h2 className="font-display text-2xl font-bold text-white">Privacy &amp; Data Retention Policy</h2>
          <p>
            We collect only the player and team details necessary for administering the College
            Esports Championship: team name, captain contact number and email, college department,
            player names, Roll Numbers, in-game names, and game UIDs.
          </p>
          <p>
            Private contact numbers, emails, and Roll Numbers are never exposed on public
            leaderboards, match schedules, or public status lookups. Registration records are
            accessible only to authenticated organizing committee administrators.
          </p>
          <p>
            All personal registration records are retained solely for tournament administration and
            eligibility checks, and deleted within 60 days after the tournament concludes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2 border-b border-white/10 pb-6">
        <div className="text-xs font-medium text-[#A78BFA]">
          Organizing Committee Helpdesk
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          Contact &amp; Support
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Have a question about team registration, eligibility, or match schedules? Send a
          message — it goes directly to the Super Admin email ({settings?.contactEmail || 'shivamkumarsv616@gmail.com'}).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-esports-card hover-shift rounded-2xl p-6 space-y-4 text-sm">
          <h2 className="font-display text-xl font-bold text-white">Committee Desk</h2>
          <div className="space-y-3 text-xs text-[#9CA3AF]">
            <div className="flex items-center gap-2.5 text-white">
              <Mail className="w-4 h-4 text-[#A78BFA] shrink-0" />
              <span className="break-all">{settings?.contactEmail || 'shivamkumarsv616@gmail.com'}</span>
            </div>
            <div className="flex items-center gap-2.5 text-white font-mono">
              <Phone className="w-4 h-4 text-[#3B82F6] shrink-0" />
              <span>{settings?.contactPhone || '8578828580'}</span>
            </div>
            <p className="pt-2 leading-relaxed">
              Organized by {settings?.organizerInfo || 'Department of CSE'} · In Collaboration with TDSO
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="md:col-span-2 bg-esports-card hover-shift rounded-2xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs text-[#9CA3AF]">Your Name *</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input-esports w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white min-h-[44px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#9CA3AF]">Email Address *</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-esports w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white min-h-[44px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs text-[#9CA3AF]">Registration ID (Optional)</span>
              <input
                type="text"
                value={registrationId}
                onChange={(e) => setRegistrationId(e.target.value.toUpperCase())}
                placeholder="FF001 / BG001"
                className="input-esports w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm font-mono text-white min-h-[44px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#9CA3AF]">Subject *</span>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Registration / Roster inquiry"
                className="input-esports w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white min-h-[44px]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-[#9CA3AF]">Message *</span>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="input-esports w-full px-3.5 py-2.5 rounded-lg bg-[#111827] border border-white/10 text-sm text-white"
            />
          </label>

          {error && (
            <div
              key={error}
              role="alert"
              className="animate-error-shake p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 text-xs text-[#EF4444] flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              key={successMsg}
              role="status"
              className="status-pulse p-3 rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/40 text-xs text-[#22C55E] flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            data-loading={submitting ? 'true' : undefined}
            className="btn-esports-primary px-6 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
          >
            <ButtonSpinner loading={submitting}>Send Support Message</ButtonSpinner>
          </button>
        </form>
      </div>
    </div>
  );
};
