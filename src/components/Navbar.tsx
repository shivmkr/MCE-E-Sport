import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AppPage } from '../types';

interface NavbarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage, options?: { sectionId?: string }) => void;
  registrationOpen: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentPage,
  onNavigate,
  registrationOpen,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks: { id: AppPage; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'leaderboard', label: 'Leaderboard' },
    { id: 'status', label: 'Status' },
    { id: 'rules', label: 'Rules' },
    { id: 'admin', label: 'Admin' },
  ];

  const handleLink = (page: AppPage, sectionId?: string) => {
    setMobileMenuOpen(false);
    onNavigate(page, sectionId ? { sectionId } : undefined);
  };

  return (
    <header className="sticky top-0 z-40 w-full h-16 bg-[#080B14]/85 backdrop-blur-xl border-b border-white/10 no-print">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleLink('home')}
          className="text-left font-display text-lg sm:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#8B5CF6] rounded"
        >
          College Esports
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#9CA3AF]"
        >
          {navLinks.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLink(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#8B5CF6] rounded ${
                  active
                    ? 'text-white font-semibold'
                    : item.id === 'admin'
                    ? 'text-[#A78BFA] hover:text-white'
                    : 'hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-[#8B5CF6] rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Action + Mobile Hamburger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleLink('register')}
            className="btn-esports-primary px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 min-h-[40px]"
          >
            {registrationOpen ? 'Register Team' : 'Registration'}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden btn-glass p-2 rounded-lg text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-[#080B14]/98 border-b border-white/10 px-4 py-4 space-y-2 backdrop-blur-xl">
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'home' as AppPage, label: 'Home' },
              { id: 'register' as AppPage, label: 'Register Team' },
              { id: 'status' as AppPage, label: 'Check Status' },
              { id: 'schedule' as AppPage, label: 'Match Schedule' },
              { id: 'leaderboard' as AppPage, label: 'Leaderboard' },
              { id: 'rules' as AppPage, label: 'Rulebook' },
              { id: 'support' as AppPage, label: 'Contact & Support' },
              { id: 'admin' as AppPage, label: 'Admin Login' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLink(item.id)}
                className={`px-3 py-2.5 rounded-lg text-left text-sm font-medium transition-colors min-h-[44px] ${
                  currentPage === item.id
                    ? 'bg-[#8B5CF6]/20 text-white border border-[#8B5CF6]/40'
                    : 'btn-glass text-[#9CA3AF] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-[#9CA3AF]">
            <button
              type="button"
              onClick={() => handleLink('home', 'prizes-section')}
              className="py-2 hover:text-white"
            >
              Prize Breakdown
            </button>
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className="py-2 text-[#A78BFA] hover:text-white font-semibold"
            >
              Admin Portal
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
