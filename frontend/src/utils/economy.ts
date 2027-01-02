export const DEPOSIT_GOLD_PER_USDT = 10_000;
export const WITHDRAW_GOLD_PER_USDT = 50_000;
export const MIN_DEPOSIT_USDT = 1.0;
export const MIN_WITHDRAW_GOLD = 50_000;

export const CLAIM_MAIN_SPLIT = 0.80;
export const CLAIM_UPGRADE_SPLIT = 0.20;

export const TREASURY_PRIZE_POOL_PCT = 0.70;
export const TREASURY_REFERRAL_POOL_PCT = 0.10;
export const TREASURY_ADMIN_MARGIN_PCT = 0.20;

export const REFERRAL_SIGNUP_BONUS_GOLD = 500;
export const REFERRAL_REQUIRED_CLAIMS_FOR_BONUS = 3;
export const REFERRAL_COMMISSION_RATE = 0.10;
export const REFERRAL_COMMISSION_WINDOW_DAYS = 60;
export const REFERRAL_DEPOSIT_COMMISSION_RATE = 0.05;
export const MIN_PARTNER_TRANSFER_GOLD = 1.0;

// 7-day check-in streak ladder (Upgrade Gold, one reward per UTC day).
// After Day 7 the cycle wraps back to Day 1.
export const STREAK_LADDER_UPGRADE_GOLD = [200, 400, 600, 900, 1200, 1600, 2000] as const;

export const streakRewardForDay = (day: number): number =>
  STREAK_LADDER_UPGRADE_GOLD[Math.min(7, Math.max(1, day)) - 1];

export const MAX_HOLD_LEVEL = 10;
export const CREW_CONTRACT_DAYS = 90;
export const FREE_DAILY_CLAIM_LIMIT = 5;
export const MAX_TOTAL_ADS_PER_DAY = 8;
export const MAX_TREASURE_ADS_PER_DAY = 5;
export const MAX_BOOST_ADS_PER_DAY = 3;
export const TREASURE_AD_REWARD_GOLD = 500;
export const MAX_DAILY_BONUS_ADS_PER_DAY = 1;
export const DAILY_BONUS_AD_REWARD_GOLD = 2000;
export const MAX_FREE_CREW_ADS_PER_DAY = 2;
export const FREE_CREW_AD_CREW = 5;
export const HOLD_FILL_ADS_REQUIRED = 3;
export const MAX_HOLD_FILLS_PER_DAY = 1;
export const HOLD_FILL_AD_COOLDOWN_SECONDS = 15;
export const MAX_EXTRA_TREASURE_ADS_PER_DAY = 1;
export const EXTRA_TREASURE_AD_REWARD_GOLD = 250;
export const UNLOCK_DISCOUNT_RATE = 0.2;
export const MIN_DEPOSIT_FOR_WITHDRAW_USDT = 10;
export const AD_COOLDOWN_SECONDS = 15;
export const BOOST_DURATION_SECONDS = 3600;
export const BOOST_ELIGIBLE_MAP_IDS = [1, 2];

export const WITHDRAW_COOLDOWN_SECONDS = 24 * 3600;
export const SECONDS_PER_DAY = 86_400;

export function roundTo25(val: number): number {
  return Math.round(val / 25) * 25;
}

export function calcHoldCapacity(baseHold: number, level: number): number {
  const clamped = Math.max(1, Math.min(level, MAX_HOLD_LEVEL));
  return roundTo25(baseHold * (1 + 0.25 * (clamped - 1)));
}

export function calcHoldUpgradeCost(baseHoldUpgradeCost: number, currentLevel: number): number | null {
  if (currentLevel >= MAX_HOLD_LEVEL) return null;
  return roundTo25(baseHoldUpgradeCost * Math.pow(1.5, currentLevel - 1));
}

export function calcPirateCost(basePirateCost: number, pirateIndex: number, maxCrew: number): number {
  if (maxCrew <= 0) return basePirateCost;
  return Math.round(basePirateCost * (1 + 0.5 * (pirateIndex / maxCrew)));
}

export function calcBulkCrewCost(
  basePirateCost: number,
  currentCrew: number,
  quantity: number,
  maxCrew: number
): number {
  if (quantity <= 0) return 0;
  const endIdx = Math.min(maxCrew, currentCrew + quantity);
  let total = 0;
  for (let i = currentCrew; i < endIdx; i++) {
    total += calcPirateCost(basePirateCost, i, maxCrew);
  }
  return total;
}

export function calcMaxAffordableCrew(
  basePirateCost: number,
  currentCrew: number,
  maxCrew: number,
  totalSpendableGold: number
): { quantity: number; cost: number } {
  let totalCost = 0;
  let hired = 0;
  for (let i = currentCrew; i < maxCrew; i++) {
    const nextCost = calcPirateCost(basePirateCost, i, maxCrew);
    if (totalCost + nextCost > totalSpendableGold) break;
    totalCost += nextCost;
    hired += 1;
  }
  return { quantity: hired, cost: totalCost };
}

export function splitSpendBalances(
  upgradeGoldBalance: number,
  goldBalance: number,
  cost: number
): { upgradeGoldBalance: number; goldBalance: number } | null {
  if (upgradeGoldBalance + goldBalance < cost) return null;
  const fromUpgrade = Math.min(upgradeGoldBalance, cost);
  const fromMain = cost - fromUpgrade;
  return {
    upgradeGoldBalance: Number((upgradeGoldBalance - fromUpgrade).toFixed(4)),
    goldBalance: Number((goldBalance - fromMain).toFixed(4)),
  };
}

export function splitClaim8020(claimedGold: number): { mainGold: number; upgradeGold: number } {
  const mainGold = Number((claimedGold * CLAIM_MAIN_SPLIT).toFixed(4));
  const upgradeGold = Number((claimedGold - mainGold).toFixed(4));
  return { mainGold, upgradeGold };
}

export function calcLootRatePerSec(
  crewCount: number,
  lootPerPiratePerDay: number,
  multiplier = 1
): number {
  return (Math.max(0, crewCount) * lootPerPiratePerDay * multiplier) / SECONDS_PER_DAY;
}

export function calcFillDurationHours(
  capacity: number,
  crewCount: number,
  lootPerPiratePerDay: number,
  multiplier = 1
): number | null {
  const dailyLoot = Math.max(0, crewCount) * lootPerPiratePerDay * multiplier;
  if (dailyLoot <= 0) return null;
  return Number((capacity / (dailyLoot / 24)).toFixed(2));
}

export function formatCooldownHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatDaysRemaining(expiresAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86_400);
  const hrs = Math.floor((diffSec % 86_400) / 3600);
  if (days > 0) return `${days}d ${hrs}h`;
  return formatCooldownHMS(diffSec);
}
