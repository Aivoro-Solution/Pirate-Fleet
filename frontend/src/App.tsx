import { AnimatePresence, motion } from 'framer-motion';
import { Tv, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { CaptainHubModal, CaptainMenuSection } from './components/CaptainHubModal';
import { ClaimBootyButton } from './components/ClaimBootyButton';
import { TopHud } from './components/TopHud';
import { CrewTab } from './components/tabs/CrewTab';
import { HarborsTab } from './components/tabs/HarborsTab';
import { QuestsTab } from './components/tabs/QuestsTab';
import { WalletTab } from './components/tabs/WalletTab';
import { useBackgroundMusic } from './hooks/useBackgroundMusic';
import { usePirateGame } from './hooks/usePirateGame';
import { HarborScene } from './scenes/HarborScene';
import {
  initTelegramApp,
  TelegramUserContext,
  TEST_RESET_TELEGRAM_ID,
  triggerHaptic,
} from './services/telegram';
import { NavTab } from './types/game';
import { FREE_DAILY_CLAIM_LIMIT } from './utils/economy';
import { AppLanguage, TRANSLATIONS } from './utils/i18n';

const LANG_STORAGE_KEY = 'pirate_fleet_lang_v1';

function getInitialLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY) as AppLanguage | null;
    if (saved && saved in TRANSLATIONS) return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

export function App() {
  const [tgUser, setTgUser] = useState<TelegramUserContext>(() => initTelegramApp());
  const [activeTab, setActiveTab] = useState<NavTab | null>(null);
  const [showAdGate, setShowAdGate] = useState(false);
  const [menuSection, setMenuSection] = useState<CaptainMenuSection | null>(null);
  const [language, setLanguage] = useState<AppLanguage>(getInitialLanguage);
  const { isMuted: isMusicMuted, isPlaying: isMusicPlaying, toggleMusic } = useBackgroundMusic();

  const t = TRANSLATIONS[language];

  const {
    state,
    isBackendConnected,
    nowMs,
    activeHarbor,
    activeProgress,
    totalSpendableGold,
    usdtEquivalent,
    totalHourlyGoldRate,
    holdCapacity,
    nextHoldCapacity,
    holdUpgradeCost,
    liveUnclaimedBooty,
    timeToFullSeconds,
    fillDurationHours,
    bulkHireCosts,
    nextContractExpiresAt,
    isBoostActiveOnActiveMap,
    boostRemainingSeconds,
    dailyWithdrawLimitUsd,
    withdrawCooldownSeconds,
    adCooldownSeconds,
    holdFillCooldownSeconds,
    isFreeTierOnly,
    requiresAdForClaim,
    slideDirection,
    isCurrentHarborUnlocked,
    holdPercent,
    claimBooty,
    watchRewardedAd,
    claimDailyStreak,
    switchHarbor,
    selectHarbor,
    unlockHarbor,
    hireCrew,
    upgradeHold,
    claimQuest,
    claimPartnerBonus,
    submitWalletTx,
    resetGame,
  } = usePirateGame(tgUser.startParam);

  useEffect(() => {
    setTgUser(initTelegramApp());
  }, []);

  const handleChangeLanguage = (nextLang: AppLanguage) => {
    triggerHaptic('light');
    setLanguage(nextLang);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  };

  const claimableQuestsCount = useMemo(
    () => state.quests.filter((q) => !q.claimed && q.progress >= q.target).length,
    [state.quests]
  );

  const freeClaimsRemaining = isFreeTierOnly
    ? Math.max(0, FREE_DAILY_CLAIM_LIMIT - state.dailyClaimCount)
    : null;

  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const dailyStreakClaimedToday = state.dailyStreakClaimedDate === todayUtc;

  const handleSelectTab = (tab: NavTab) => {
    triggerHaptic('light');
    setMenuSection(null);
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  const handleToggleProfile = () => {
    triggerHaptic('light');
    setActiveTab(null);
    setMenuSection((prev) => (prev ? null : 'profile'));
  };

  const handleCompleteRewardedAd = async () => {
    const adRes = await watchRewardedAd('claim', activeHarbor.id);
    if (adRes.ok || state.adClaimCredits > 0) {
      claimBooty({ adVerified: true });
    }
    setShowAdGate(false);
  };

  return (
    <div className="flex h-[100dvh] w-full items-center justify-center bg-[#06131d]">
      {/* 9:16 Mobile-First Telegram Mini App Shell */}
      <div className="relative flex h-full w-full max-w-[430px] flex-col justify-between overflow-hidden bg-[#0a2334] sm:h-[min(96dvh,860px)] sm:aspect-[9/16] sm:w-auto sm:rounded-[28px] sm:border-2 sm:border-amber-700/50 sm:shadow-[0_24px_70px_rgba(0,0,0,0.8)]">
        {/* 2.5D Layered Isometric Harbor Slider + Floating Ship + Hold Bubble */}
        <HarborScene
          harbor={activeHarbor}
          harborIndex={state.activeHarborIndex}
          slideDirection={slideDirection}
          isUnlocked={isCurrentHarborUnlocked}
          unlockedHarborIds={state.unlockedHarborIds}
          goldBalance={totalSpendableGold}
          holdPercent={holdPercent}
          showSlideControls={activeTab === null && menuSection === null}
          onSwitchHarbor={switchHarbor}
          onSelectHarbor={selectHarbor}
          unlockDiscountActive={
            state.unlockDiscountMapId === activeHarbor.id &&
            state.unlockDiscountExpiresAt !== null &&
            state.unlockDiscountExpiresAt > nowMs
          }
          onUnlock={unlockHarbor}
        />

        {/* Top HUD: Dual Balances, USDT Equivalent & Total Hourly Rate */}
        <TopHud
          harbor={activeHarbor}
          goldBalance={state.goldBalance}
          upgradeGoldBalance={state.upgradeGoldBalance}
          usdtEquivalent={usdtEquivalent}
          totalHourlyGoldRate={totalHourlyGoldRate}
          crewCount={activeProgress.crewCount}
          maxCrew={activeHarbor.maxCrew}
          holdCapacity={holdCapacity}
          isMusicMuted={isMusicMuted}
          isMusicPlaying={isMusicPlaying}
          t={t}
          showRestart={tgUser.id === TEST_RESET_TELEGRAM_ID}
          onToggleMusic={toggleMusic}
          onResetGame={resetGame}
        />

        {/* Captain's Log Modal: Profile, Ranking, Contacts, Language & User Guide */}
        <AnimatePresence>
          {menuSection && (
            <CaptainHubModal
              initialSection={menuSection}
              tgUser={tgUser}
              isBackendConnected={isBackendConnected}
              goldBalance={state.goldBalance}
              upgradeGoldBalance={state.upgradeGoldBalance}
              partnerBalance={state.partnerBalance}
              unlockedCount={state.unlockedHarborIds.length}
              totalClaims={state.totalClaimedCount}
              dailyWithdrawLimitUsd={dailyWithdrawLimitUsd}
              totalHourlyGoldRate={totalHourlyGoldRate}
              language={language}
              t={t}
              onChangeLanguage={handleChangeLanguage}
              onClose={() => setMenuSection(null)}
            />
          )}
        </AnimatePresence>

        {/* Rewarded Ad Gate Modal for Solo Map 1 Free Users (>= 5 daily claims) */}
        <AnimatePresence>
          {showAdGate && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-5 backdrop-blur-xs"
            >
              <motion.div
                initial={{ scale: 0.9, y: 12 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9 }}
                className="wood-plank w-full max-w-[300px] rounded-2xl p-4 text-center"
              >
                <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-cyan-500/25 border-2 border-cyan-300/75 text-cyan-200">
                  <Tv className="h-5 w-5" />
                </div>
                <h3 className="font-display text-base text-amber-100 text-outline-dark">
                  REWARDED AD CLAIM
                </h3>
                <p className="mt-1 text-xs text-amber-100/85">
                  Solo Small Harbor captains get 5 free claims/day. Watch a rewarded ad or unlock
                  Skull Island (2/6) for unlimited ad-free claims.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleCompleteRewardedAd}
                    className="w-full rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 py-2 font-display text-xs text-white text-outline-dark shadow cursor-pointer active:scale-95"
                  >
                    WATCH AD & CLAIM {liveUnclaimedBooty.toFixed(4)} G
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdGate(false)}
                    className="w-full rounded-xl bg-amber-950/60 py-1.5 font-display text-xs text-amber-200 cursor-pointer"
                  >
                    CANCEL
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom Interactive Zone */}
        <div className="relative z-30 mt-auto flex flex-col justify-end">
          <AnimatePresence mode="wait">
            {activeTab ? (
              <motion.section
                key={activeTab}
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 24 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="mx-2.5 mb-2 rounded-2xl wood-plank-dark p-3 backdrop-blur-md"
              >
                <div className="mb-2 flex items-center justify-between border-b border-amber-700/40 pb-1.5">
                  <h2 className="font-display text-sm tracking-wide text-amber-200 text-outline-dark">
                    {t.tabTitles[activeTab]}
                  </h2>
                  <button
                    type="button"
                    aria-label="Close panel"
                    onClick={() => setActiveTab(null)}
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-950/70 text-amber-200 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {activeTab === 'harbors' && (
                  <HarborsTab
                    harbor={activeHarbor}
                    nowMs={nowMs}
                    isUnlocked={isCurrentHarborUnlocked}
                    unlockedHarborIds={state.unlockedHarborIds}
                    totalSpendableGold={totalSpendableGold}
                    crewCount={activeProgress.crewCount}
                    holdLevel={activeProgress.holdLevel}
                    holdCapacity={holdCapacity}
                    nextHoldCapacity={nextHoldCapacity}
                    holdUpgradeCost={holdUpgradeCost}
                    fillDurationHours={fillDurationHours}
                    isBoostActive={isBoostActiveOnActiveMap}
                    nextContractExpiresAt={nextContractExpiresAt}
                    bulkHireCosts={bulkHireCosts}
                    unlockDiscountActive={state.unlockDiscountMapId === activeHarbor.id}
                    unlockDiscountExpiresAt={
                      state.unlockDiscountMapId === activeHarbor.id
                        ? state.unlockDiscountExpiresAt
                        : null
                    }
                    dailyAdCount={state.dailyAdCount}
                    adCooldownSeconds={adCooldownSeconds}
                    onSwitchHarbor={switchHarbor}
                    onSelectHarbor={selectHarbor}
                    onUnlockHarbor={unlockHarbor}
                    onWatchDiscountAd={(harborId) => watchRewardedAd('unlock_discount', harborId)}
                    onHireCrew={hireCrew}
                    onUpgradeHold={upgradeHold}
                  />
                )}

                {activeTab === 'quests' && (
                  <QuestsTab
                    activeHarbor={activeHarbor}
                    isCurrentHarborUnlocked={isCurrentHarborUnlocked}
                    quests={state.quests}
                    dailyStreak={state.dailyStreak}
                    dailyStreakClaimedToday={dailyStreakClaimedToday}
                    dailyAdCount={state.dailyAdCount}
                    dailyTreasureAdCount={state.dailyTreasureAdCount}
                    dailyBoostAdCount={state.dailyBoostAdCount}
                    dailyBonusAdCount={state.dailyBonusAdCount}
                    dailyFreeCrewAdCount={state.dailyFreeCrewAdCount}
                    dailyHoldFillAdCount={state.dailyHoldFillAdCount}
                    holdFillProgress={state.holdFillProgress}
                    holdFillCooldownSeconds={holdFillCooldownSeconds}
                    dailyExtraTreasureAdCount={state.dailyExtraTreasureAdCount}
                    freeCrewCount={activeProgress.freeCrewCount ?? 0}
                    adCooldownSeconds={adCooldownSeconds}
                    isBoostActiveOnActiveMap={isBoostActiveOnActiveMap}
                    boostRemainingSeconds={boostRemainingSeconds}
                    onClaimQuest={claimQuest}
                    onClaimDailyStreak={claimDailyStreak}
                    onWatchAd={watchRewardedAd}
                  />
                )}

                {activeTab === 'wallet' && (
                  <WalletTab
                    goldBalance={state.goldBalance}
                    totalDepositedUsdt={state.totalDepositedUsdt}
                    dailyWithdrawLimitUsd={dailyWithdrawLimitUsd}
                    withdrawCooldownSeconds={withdrawCooldownSeconds}
                    transactions={state.transactions}
                    treasuryLedger={state.treasuryLedger}
                    onSubmitTx={submitWalletTx}
                  />
                )}

                {activeTab === 'crew' && (
                  <CrewTab
                    userId={tgUser.id}
                    partnerBalance={state.partnerBalance}
                    crewMates={state.crewMates}
                    onClaimPartnerBonus={claimPartnerBonus}
                  />
                )}
              </motion.section>
            ) : (
              <motion.div
                key="claim-cta"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                transition={{ duration: 0.2 }}
                className="mb-3 flex justify-center px-3"
              >
                <ClaimBootyButton
                  unclaimedBooty={liveUnclaimedBooty}
                  holdCapacity={holdCapacity}
                  holdPercent={holdPercent}
                  timeToFullSeconds={timeToFullSeconds}
                  disabled={!isCurrentHarborUnlocked}
                  requiresAd={requiresAdForClaim}
                  freeClaimsRemaining={freeClaimsRemaining}
                  t={t}
                  onClaim={claimBooty}
                  onRequireAd={() => setShowAdGate(true)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <BottomNav
            activeTab={activeTab}
            isProfileOpen={menuSection !== null}
            claimableQuestsCount={claimableQuestsCount}
            t={t}
            onSelectTab={handleSelectTab}
            onToggleProfile={handleToggleProfile}
          />
        </div>
      </div>
    </div>
  );
}

export default App;
