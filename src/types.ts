export type GameKey = string;

export interface CustomFormField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface GameConfig {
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
  customFields: CustomFormField[];
  isActive: boolean;
  sortOrder: number;
}

export type AppPage =
  | 'home'
  | 'register'
  | 'success'
  | 'status'
  | 'rules'
  | 'schedule'
  | 'leaderboard'
  | 'support'
  | 'legal'
  | 'admin';

export type PaymentStatus =
  | 'awaiting_payment'
  | 'payment_submitted'
  | 'under_verification'
  | 'payment_verified'
  | 'payment_rejected';

export type RegistrationStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'disqualified';

export interface PublicWinnerInfo {
  game: GameKey;
  position: 'winner' | 'runner_up';
  prizeAmount: number;
  status: 'pending' | 'confirmed_paid';
  teamName: string | null;
  registrationId: string | null;
}

export interface GamePrizeBreakdown {
  confirmed: boolean;
  firstPlacePercent?: number;
  runnerUpPercent?: number;
  refundRanks?: number[];
  refundAmount?: number;
  collectedAmount?: number;
  firstPlace: number;
  runnerUp: number;
  total: number;
}

export interface PublicSettings {
  tournamentName: string;
  entryFee: number;
  registrationStatus: 'open' | 'closed';
  registrationStart: string;
  registrationEnd: string;
  tournamentDate: string;
  venue: string;
  maxTeamsPerGame: number;
  games: GameConfig[];
  counts: Record<string, { registered: number; approved: number; verified?: number }>;
  prizes: Record<string, GamePrizeBreakdown>;
  winners: PublicWinnerInfo[];
  paymentInfo: {
    upiId: string;
    accountName: string;
    instructions: string;
    deadline: string;
    screenshotUploadEnabled: boolean;
    hasCustomQr: boolean;
    qrImageUrl: string;
  };
  allowCrossGamePlayer: boolean;
  schedulesPublished: boolean;
  announcementText: string;
  contactEmail: string;
  contactPhone: string;
  organizerInfo: string;
}

export interface ScoringRule {
  game?: GameKey;
  killPointValue: number;
  placementPoints: Record<string, number>;
  tieBreakerRule: string;
}

export interface RegistrationReceipt {
  registrationId: string;
  game: GameKey;
  gameName?: string;
  teamSize?: number;
  teamName: string;
  captainName: string;
  captainEmail?: string;
  college: string;
  department: string;
  semester: string;
  entryFee: number;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  createdAt: string;
  emailSent?: boolean;
}

export interface PaymentSubmissionReceipt {
  registrationId: string;
  teamName: string;
  game: GameKey;
  amount: number;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  submittedAt: string;
}

export interface MatchScheduleItem {
  id: number;
  game: GameKey;
  matchNumber: number;
  groupId: string;
  participatingTeams: string[];
  matchDate: string;
  matchTime: string;
  instructions: string;
  status: 'upcoming' | 'live' | 'completed' | 'postponed';
  isPublished?: boolean;
}

export interface StatusLookupResult {
  registrationId: string;
  game: GameKey;
  gameName?: string;
  teamName: string;
  captainName: string;
  college: string;
  department: string;
  semester: string;
  customResponses?: Record<string, string>;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  groupId: string;
  matchIdLabel: string;
  createdAt: string;
  players: { slot: number; inGameName: string; gameUid: string }[];
  paymentSummary: {
    status: PaymentStatus;
    paymentDate: string;
    verificationDate: string;
    note: string;
  } | null;
  matches: Omit<MatchScheduleItem, 'game' | 'participatingTeams'>[];
}

export interface LeaderboardEntry {
  rank: number;
  teamId: number;
  registrationId: string;
  teamName: string;
  college: string;
  groupId: string;
  matchesPlayed: number;
  placementPoints: number;
  killPoints: number;
  totalPoints: number;
  kills: number;
  wins: number;
  bestPlacement: number | null;
}

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface AdminOverviewStats {
  totalTeams: number;
  freefireRegistrations: number;
  bgmiRegistrations: number;
  countsByGame?: Record<string, number>;
  pendingPayments: number;
  verifiedPayments: number;
  approvedTeams: number;
  rejectedRegistrations: number;
  totalCollectedAmount: number;
  prizePoolAllocation: number;
}

export interface AdminTeamRecord {
  id: number;
  registrationId: string;
  game: GameKey;
  teamName: string;
  captainName: string;
  captainEmail?: string;
  captainPhone: string;
  college: string;
  department: string;
  semester: string;
  customResponses?: Record<string, string>;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  groupId: string;
  matchIdLabel: string;
  createdAt: string;
  updatedAt: string;
  players: {
    slot: number;
    fullName: string;
    rollNo?: string;
    inGameName: string;
    gameUid: string;
    phone: string;
  }[];
  latestPayment: {
    id: number;
    amount: number;
    transactionId: string;
    paymentDate: string;
    hasScreenshot: boolean;
    status: PaymentStatus;
    verifiedByName: string;
    verificationDate: string;
    adminNote: string;
  } | null;
}

export interface AdminPaymentRecord {
  id: number;
  teamId: number;
  registrationId: string;
  teamName: string;
  game: GameKey;
  captainName: string;
  registrationStatus: RegistrationStatus;
  amount: number;
  transactionId: string;
  paymentDate: string;
  hasScreenshot: boolean;
  status: PaymentStatus;
  verifiedByName: string;
  verificationDate: string;
  adminNote: string;
  createdAt: string;
}

export interface AdminResultRecord {
  id: number;
  matchId: number;
  matchNumber: number;
  groupId: string;
  game: GameKey;
  teamId: number;
  registrationId: string;
  teamName: string;
  placement: number;
  kills: number;
  placementPoints: number;
  killPoints: number;
  totalPoints: number;
  verifiedByName: string;
  updatedAt: string;
}

export interface AdminPayoutRecord {
  id: number;
  game: GameKey;
  position: 'winner' | 'runner_up';
  teamId: number | null;
  registrationId: string | null;
  teamName: string | null;
  prizeAmount: number;
  paymentReference: string;
  paymentDate: string;
  status: 'pending' | 'confirmed_paid';
  verifiedByName: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: number;
  admin_id: number | null;
  admin_name: string;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  created_at: string;
}

export interface SupportMessageRecord {
  id: number;
  name: string;
  email: string;
  registration_id: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  created_at: string;
}
