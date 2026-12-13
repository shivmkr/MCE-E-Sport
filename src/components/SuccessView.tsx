import React from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { AppPage, PaymentSubmissionReceipt, PublicSettings, RegistrationReceipt } from '../types';
import { formatPaymentStatusLabel, formatRegistrationStatusLabel } from '../utils/api';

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
  const paymentStatus = paymentReceipt?.paymentStatus || registrationReceipt?.paymentStatus || 'awaiting_payment';
  const regStatus = paymentReceipt?.registrationStatus || registrationReceipt?.registrationStatus || 'pending_approval';
  const submittedAt = paymentReceipt?.submittedAt || registrationReceipt?.createdAt || new Date().toISOString();

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="bg-esports-card rounded-2xl p-6 sm:p-10 space-y-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="w-7 h-7 text-[#22C55E] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Your team registration has been submitted successfully!
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              Save your Registration ID below. Your team will be confirmed once payment verification
              and player eligibility checks are completed by an administrator.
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
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Registration ID</span>
            <span className="font-mono text-base font-bold text-[#A78BFA]">{regId}</span>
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
            <span className="text-[#9CA3AF]">Payment Status</span>
            <span className="font-semibold text-white">
              {formatPaymentStatusLabel(paymentStatus)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[#9CA3AF]">Registration Status</span>
            <span className="font-semibold text-white">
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
            className="btn-esports-primary px-5 py-3 rounded-lg text-sm font-semibold min-h-[44px]"
          >
            Check Registration Status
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
