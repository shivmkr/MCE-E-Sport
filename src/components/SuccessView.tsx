import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { ArrowRight, Printer } from 'lucide-react';
import { AppPage, PaymentSubmissionReceipt, PublicSettings, RegistrationReceipt } from '../types';
import { formatRegistrationStatusLabel } from '../utils/api';
import { CopyButton } from './MotionPrimitives';

interface SuccessViewProps {
  settings?: PublicSettings | null;
  registrationReceipt: RegistrationReceipt | null;
  paymentReceipt: PaymentSubmissionReceipt | null;
  onNavigate: (page: AppPage, options?: { regId?: string }) => void;
}

export const SuccessView: React.FC<SuccessViewProps> = ({
  settings,
  registrationReceipt,
  paymentReceipt,
  onNavigate,
}) => {
  const regId = paymentReceipt?.registrationId || registrationReceipt?.registrationId || 'N/A';
  const teamName = paymentReceipt?.teamName || registrationReceipt?.teamName || 'Squad';
  const game = paymentReceipt?.game || registrationReceipt?.game || 'freefire';
  const gameDisplay =
    registrationReceipt?.gameName ||
    settings?.games?.find((g) => g.slug === game)?.name ||
    (game === 'freefire' ? 'Free Fire' : game === 'bgmi' ? 'BGMI' : game.toUpperCase());
  const regStatus = paymentReceipt?.registrationStatus || registrationReceipt?.registrationStatus || 'pending_approval';
  const submittedAt = paymentReceipt?.submittedAt || registrationReceipt?.createdAt || new Date().toISOString();

  useEffect(() => {
    if (regId === 'N/A') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    try {
      confetti({
        particleCount: 70,
        spread: 68,
        origin: { y: 0.58 },
        colors: ['#8B5CF6', '#3B82F6', '#A78BFA', '#22C55E', '#FFFFFF'],
        disableForReducedMotion: true,
      });
    } catch {
      // Ignore confetti errors in headless contexts
    }
  }, [regId]);

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="bg-esports-card rounded-2xl p-6 sm:p-10 space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/40 flex items-center justify-center shrink-0 mt-0.5 status-pulse">
            <svg className="w-5 h-5 text-[#22C55E]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 13l4 4L19 7"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="check-draw-path"
              />
            </svg>
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Your team registration has been submitted successfully!
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              Save your Registration ID below. Your team will be confirmed once player eligibility
              checks are completed by an administrator.
            </p>
            {registrationReceipt?.captainEmail && (
              <p className="text-xs text-[#A78BFA] pt-1">
                {registrationReceipt.emailSent
                  ? `Confirmation email dispatched to ${registrationReceipt.captainEmail}.`
                  : `Team leader email recorded: ${registrationReceipt.captainEmail}.`}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-white/10 divide-y divide-white/10 text-sm">
          <div className="flex items-center justify-between px-4 py-3 gap-2">
            <span className="text-[#9CA3AF]">Registration ID</span>
            <span className="inline-flex items-center gap-2">
              <span className="font-mono text-base font-bold text-[#A78BFA]">{regId}</span>
              {regId !== 'N/A' && <CopyButton value={regId} label="Copy Registration ID" />}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Team Name</span>
            <span className="font-semibold text-white">{teamName}</span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Game</span>
            <span className="font-semibold text-white">
              {gameDisplay}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Registration Status</span>
            <span className="font-semibold text-white status-pulse">
              {formatRegistrationStatusLabel(regStatus)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Submission Date</span>
            <span className="font-mono text-xs text-white">
              {new Date(submittedAt).toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 no-print pt-2">
          <button
            type="button"
            onClick={() => onNavigate('status', { regId })}
            className="btn-esports-primary btn-arrow-slide px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
          >
            <span>Check Registration Status</span>
            <ArrowRight className="w-4 h-4 btn-arrow-icon" />
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="btn-glass px-4 py-3 rounded-lg text-sm font-medium text-[#9CA3AF] hover:text-white inline-flex items-center gap-2 min-h-[44px]"
          >
            <Printer className="w-4 h-4" />
            <span>Download Receipt</span>
          </button>
        </div>
      </div>
    </div>
  );
};
