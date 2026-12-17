import React from 'react';
import { AppPage, PublicSettings } from '../types';
import { BrandLogo } from './MotionPrimitives';

interface FooterProps {
  settings: PublicSettings | null;
  onNavigate: (page: AppPage, options?: { legalTab?: 'privacy' | 'refund' }) => void;
}

export const Footer: React.FC<FooterProps> = ({ settings, onNavigate }) => {
  return (
    <footer className="border-t border-white/10 bg-[#080B14] text-[#9CA3AF] mt-16 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2 space-y-3">
            <BrandLogo />
            <h2 className="font-display text-lg font-bold text-white/90">
              {settings?.tournamentName || 'College Esports Championship'}
            </h2>
            <p className="text-sm leading-relaxed max-w-md">
              Official collegiate 4-player squad championship featuring independent competitions
              for Free Fire and Battlegrounds Mobile India (BGMI).
            </p>
            <p className="text-xs text-[#9CA3AF]/80">
              Organized by {settings?.organizerInfo || 'Department of CSE'} · In Collaboration with TDSO
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Tournament Links
            </h3>
            <ul className="space-y-1 text-sm">
              <li>
                <button type="button" onClick={() => onNavigate('rules')} className="footer-link-nudge">
                  Rules &amp; Regulations
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('schedule')} className="footer-link-nudge">
                  Match Schedule
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('leaderboard')} className="footer-link-nudge">
                  Official Leaderboards
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('status')} className="footer-link-nudge">
                  Check Team Status
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('support')} className="footer-link-nudge">
                  Contact &amp; Support
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Policies &amp; Committee
            </h3>
            <ul className="space-y-1 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('legal', { legalTab: 'privacy' })}
                  className="footer-link-nudge"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="footer-link-nudge text-[#A78BFA] font-medium"
                >
                  Organizer Admin Portal
                </button>
              </li>
            </ul>
            <div className="pt-2 text-xs space-y-1">
              <p>{settings?.contactEmail || 'shivamkumarsv616@gmail.com'}</p>
              <p className="font-mono">{settings?.contactPhone || '8578828580'}</p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <p>
            &copy; {new Date().getFullYear()} {settings?.tournamentName || 'College Esports Championship'}. All rights reserved.
          </p>
          <p>Free Fire &amp; BGMI · Free Entry · Matches: {settings?.tournamentDate || '18 Dec & 19 Dec 2026'}</p>
        </div>
      </div>
    </footer>
  );
};
