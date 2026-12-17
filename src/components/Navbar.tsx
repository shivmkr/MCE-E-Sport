import React, { useEffect, useState } from 'react';
import { AppPage } from '../types';
import { BrandLogo } from './MotionPrimitives';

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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 10);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navLinks: { id: AppPage; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'leaderboard', label: 'Leaderboard' },
    { id: 'status', label: 'Status' },
    { id: 'rules', label: 'Rules' },
  ];

  const handleLink = (page: AppPage, sectionId?: string) => {
    setMobileMenuOpen(false);
    onNavigate(page, sectionId ? { sectionId } : undefined);
  };

  return (
    <header
      className={`sticky top-0 z-40 w-full h-16 bg-[#080B14]/82 backdrop-blur-xl border-b border-white/10 no-print navbar-shell ${
        scrolled ? 'navbar-scrolled' : ''
      }`}
    >
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        {/* Zone 1: Brand logo & wordmark */}
        <button
          type="button"
          onClick={() => handleLink('home')}
          className="text-left whitespace-nowrap shrink-0 rounded-lg py-1 min-h-[44px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-[#A78BFA]"
          aria-label="MCE E-Sport Home"
        >
          <BrandLogo />
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#9CA3AF]"
        >
          {navLinks.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLink(item.id)}
                data-active={active ? 'true' : 'false'}
                className={`nav-link-underline py-1.5 whitespace-nowrap shrink-0 transition-colors rounded ${
                  active ? 'text-white font-semibold' : 'hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Action + Mobile Hamburger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleLink('register')}
            className="btn-esports-primary px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 min-h-[44px]"
          >
            {registrationOpen ? 'Register Team' : 'Registration'}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden btn-glass btn-icon p-2 rounded-lg text-white min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            <span className="w-5 h-5 relative flex flex-col items-center justify-center" aria-hidden="true">
              <span
                className={`hamburger-line absolute w-4 h-0.5 bg-current rounded-full ${
                  mobileMenuOpen ? 'rotate-45 translate-y-0' : '-translate-y-1.5'
                }`}
              />
              <span
                className={`hamburger-line absolute w-4 h-0.5 bg-current rounded-full ${
                  mobileMenuOpen ? 'opacity-0 scale-x-0' : 'opacity-100 scale-x-100'
                }`}
              />
              <span
                className={`hamburger-line absolute w-4 h-0.5 bg-current rounded-full ${
                  mobileMenuOpen ? '-rotate-45 translate-y-0' : 'translate-y-1.5'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden mobile-drawer-enter bg-[#080B14]/98 border-b border-white/10 px-4 py-4 space-y-2 backdrop-blur-xl shadow-2xl">
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'home' as AppPage, label: 'Home' },
              { id: 'register' as AppPage, label: 'Register Team' },
              { id: 'status' as AppPage, label: 'Check Status' },
              { id: 'schedule' as AppPage, label: 'Match Schedule' },
              { id: 'leaderboard' as AppPage, label: 'Leaderboard' },
              { id: 'rules' as AppPage, label: 'Rulebook' },
              { id: 'support' as AppPage, label: 'Contact & Support' },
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
              className="btn-ghost px-2 py-2 rounded-lg min-h-[44px]"
            >
              Prizes
            </button>
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className="btn-ghost px-2 py-2 rounded-lg text-[#A78BFA] hover:text-white font-semibold min-h-[44px]"
            >
              Admin Portal
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
