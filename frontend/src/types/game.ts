export type NavTab = 'harbors' | 'quests' | 'wallet' | 'crew';
export type WalletNetwork = 'USDT-BEP20' | 'USDT-TON' | 'USDT-Polygon';

export interface HarborConfig {
  id: number;
  level: number;
  totalLevels: number;
  name: string;
  subtitle: string;
  backgroundImg: string;
  shipImg: string;
  shipName: string;
  shipPosition: {
    bottomPct: number;
    leftPct: number;
    widthPct: number;
  };
  bubblePlacement?: 'top' | 'left';
  bubbleOffset: {
    topPct: number;
    leftPct: number;
  };
  unlockCost: number;
  unlockUsdtValue: number;
  maxCrew: number;
  initialCrew: number;
  lootPerPiratePerDay: number;
  basePirateCost: number;
  baseHold: number;
  baseHoldUpgradeCost: number;
  dailyWithdrawLimitUsd: number;
  initialBooty: number;
  ambientGlow: 'sunny' | 'torch';
}

export interface CrewContractItem {
  id: string;
  mapId: number;
  quantity: number;
  isPermanent: boolean;
  hiredAt: number;
  expiresAt: number | null;
}

export interface HarborProgress {
  crewCount: number;
  holdLevel: number;
  storedUnclaimedGold: number;
  lastClaimedAt: number;
  boostExpiresAt: number | null;
  freeCrewCount?: number;
  freeCrewRemainingSeconds?: number;
}

export interface QuestItem {
  id: string;
  title: string;
  description: string;
  rewardGold: number;
  rewardType: 'gold' | 'upgrade_gold' | 'crew';
  progress: number;
  target: number;
  claimed: boolean;
  icon: 'anchor' | 'coins' | 'compass' | 'users' | 'wallet';
  category?: 'milestone' | 'wallet';
  unit?: 'count' | 'usd';
}

export interface WalletTx {
  id: string;
  type: 'deposit' | 'withdraw';
  network: WalletNetwork;
  amountUsdt: number;
  amountGold: number;
  status: 'Confirmed' | 'PENDING' | 'COMPLETED' | 'REJECTED';
  timestamp: string;
}

export interface TreasuryEntry {
  id: string;
  depositUsdt: number;
  prizePoolUsdt: number;
  referralPoolUsdt: number;
  adminMarginUsdt: number;
  timestamp: string;
}

export interface CrewMate {
  id: string;
  handle: string;
  claimsCompleted: number;
  bonusUnlocked: boolean;
  flagged: boolean;
  contributedGold: number;
  joinedAgo: string;
}

export interface GameState {
  activeHarborIndex: number;
  unlockedHarborIds: number[];
  goldBalance: number;
  upgradeGoldBalance: number;
  harborProgress: Record<number, HarborProgress>;
  crewContracts: CrewContractItem[];
  totalClaimedCount: number;
  dailyClaimCount: number;
  dailyClaimDate: string;
  dailyAdCount: number;
  dailyAdDate: string;
  dailyTreasureAdCount: number;
  dailyBoostAdCount: number;
  dailyBonusAdCount: number;
  dailyFreeCrewAdCount: number;
  dailyHoldFillAdCount: number;
  holdFillProgress: number;
  lastHoldFillAdAt: number | null;
  dailyExtraTreasureAdCount: number;
  unlockDiscountMapId: number | null;
  unlockDiscountExpiresAt: number | null;
  lastAdAt: number | null;
  adClaimCredits: number;
  dailyStreak: number;
  dailyStreakClaimedDate: string | null;
  lastWithdrawAt: number | null;
  partnerBalance: number;
  totalDepositedUsdt: number;
  isOwner: boolean;
  referredBy: string | null;
  quests: QuestItem[];
  transactions: WalletTx[];
  treasuryLedger: TreasuryEntry[];
  crewMates: CrewMate[];
}
