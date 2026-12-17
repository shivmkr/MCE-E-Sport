import React, { useCallback, useEffect, useState } from 'react';
import {
  AppPage,
  GameKey,
  PaymentSubmissionReceipt,
  PublicSettings,
  RegistrationReceipt,
} from './types';
import { fetchPublicSettings } from './services/tournamentStore';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomeView } from './components/HomeView';
import { RegistrationView } from './components/RegistrationView';
import { SuccessView } from './components/SuccessView';
import { StatusView } from './components/StatusView';
import { RulesView } from './components/RulesView';
import { ScheduleView } from './components/ScheduleView';
import { LeaderboardView } from './components/LeaderboardView';
import { SupportView } from './components/SupportView';
import { AdminDashboardView } from './components/AdminDashboardView';

function pageFromPath(pathname: string): AppPage {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/register':
    case '/payment':
      return 'register';
    case '/success':
      return 'success';
    case '/status':
      return 'status';
    case '/rules':
      return 'rules';
    case '/schedule':
      return 'schedule';
    case '/leaderboard':
      return 'leaderboard';
    case '/support':
      return 'support';
    case '/legal':
      return 'legal';
    case '/admin':
    case '/admin/dashboard':
      return 'admin';
    default:
      return 'home';
  }
}

function pathFromPage(page: AppPage): string {
  switch (page) {
    case 'home':
      return '/';
    case 'admin':
      return window.location.pathname === '/admin/dashboard' ? '/admin/dashboard' : '/admin';
    default:
      return `/${page}`;
  }
}

export function App() {
  const [currentPage, setCurrentPage] = useState<AppPage>(() => pageFromPath(window.location.pathname));
  const [selectedGame, setSelectedGame] = useState<GameKey>('freefire');
  const [pendingRegId, setPendingRegId] = useState('');
  const [legalTab, setLegalTab] = useState<'privacy' | 'refund'>('privacy');

  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [registrationReceipt, setRegistrationReceipt] = useState<RegistrationReceipt | null>(null);
  const [paymentReceipt, setPaymentReceipt] = useState<PaymentSubmissionReceipt | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const data = await fetchPublicSettings();
      setSettings(data);
    } catch (err) {
      console.error('Failed to load tournament settings:', err);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPage(pageFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleNavigate = (
    page: AppPage,
    options?: { game?: GameKey; regId?: string; sectionId?: string; legalTab?: 'privacy' | 'refund' }
  ) => {
    if (options?.game) setSelectedGame(options.game);
    if (options?.regId) setPendingRegId(options.regId);
    if (options?.legalTab) setLegalTab(options.legalTab);

    setCurrentPage(page);
    const nextPath = pathFromPage(page);
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }

    if (options?.sectionId) {
      setTimeout(() => {
        const el = document.getElementById(options.sectionId!);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleAdminAuthPathChange = useCallback((isLoggedIn: boolean) => {
    const targetPath = isLoggedIn ? '/admin/dashboard' : '/admin';
    if (window.location.pathname === '/admin' || window.location.pathname === '/admin/dashboard') {
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    }
  }, []);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#080B14] bg-esports-grid text-white flex flex-col">
      <Navbar
        currentPage={currentPage}
        onNavigate={handleNavigate}
        registrationOpen={settings?.registrationStatus === 'open'}
      />

      <main className="flex-1 w-full">
        <div key={currentPage} className="animate-fade-up">
          {currentPage === 'home' && (
            <HomeView settings={settings} onNavigate={handleNavigate} />
          )}

          {currentPage === 'register' && (
            <RegistrationView
              settings={settings}
              initialGame={selectedGame}
              onSuccess={(receipt) => {
                setRegistrationReceipt(receipt);
                setPaymentReceipt(null);
                setPendingRegId(receipt.registrationId);
                loadSettings();
                handleNavigate('success', { regId: receipt.registrationId });
              }}
              onNavigate={handleNavigate}
            />
          )}

          {currentPage === 'success' && (
            <SuccessView
              settings={settings}
              registrationReceipt={registrationReceipt}
              paymentReceipt={paymentReceipt}
              onNavigate={handleNavigate}
            />
          )}

          {currentPage === 'status' && (
            <StatusView settings={settings} initialRegId={pendingRegId} onNavigate={handleNavigate} />
          )}

          {currentPage === 'rules' && <RulesView settings={settings} />}

          {currentPage === 'schedule' && <ScheduleView settings={settings} initialGame={selectedGame} />}

          {currentPage === 'leaderboard' && <LeaderboardView settings={settings} initialGame={selectedGame} />}

          {currentPage === 'support' && (
            <SupportView mode="support" settings={settings} />
          )}

          {currentPage === 'legal' && (
            <SupportView mode="legal" initialLegalTab={legalTab} settings={settings} />
          )}

          {currentPage === 'admin' && (
            <AdminDashboardView
              onSettingsUpdated={loadSettings}
              onAuthPathChange={handleAdminAuthPathChange}
            />
          )}
        </div>
      </main>

      <Footer settings={settings} onNavigate={handleNavigate} />
    </div>
  );
}

export default App;
