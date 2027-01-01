import { AnimatePresence, motion } from 'framer-motion';
import { Tv, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { CaptainHubModal, CaptainMenuSection } from './components/CaptainHubModal';
import { HomeScreen } from './components/HomeScreen';
import { TopHud } from './components/TopHud';
import { CrewTab } from './components/tabs/CrewTab';
import { HarborsTab } from './components/tabs/HarborsTab';
import { QuestsTab } from './components/tabs/QuestsTab';
import { WalletTab } from './components/tabs/WalletTab';
import { useBackgroundMusic } from './hooks/useBackgroundMusic';
import { usePirateGame } from './hooks/usePirateGame';
import { HarborScene } from './scenes/HarborScene';
import { currentWeather } from './scenes/WeatherOverlay';
import {
  isSfxMuted,
  playSfx,
  refreshAmbienceForMute,
  setSfxMuted,
  stopWeatherAmbience,
} from './services/sound';
import {
  initTelegramApp,
  TelegramUserContext,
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
  const [sfxMuted, setSfxMutedState] = useState<boolean>(() => isSfxMuted());

  const toggleSfx = () => {
    const next = !sfxMuted;
    setSfxMuted(next);
    setSfxMutedState(next);
    if (!next) playSfx('quest');
  };

  // Weather ambience follows the 15-minute weather rotation and the mute toggle.
  useEffect(() => {
    const apply = () => {
      if (document.hidden) {
        stopWeatherAmbience();
        return;
      }
      refreshAmbienceForMute(currentWeather());
    };
    apply();
    const timer = window.setInterval(apply, 30000);
    document.addEventListener('visibilitychange', apply);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', apply);
      stopWeatherAmbience();
    };
  }, [isMusicMuted]);

  // Gentle tap sound on buttons (throttled).
  useEffect(() => {
    let lastTap = 0;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('button')) return;
      const now = Date.now();
      if (now - lastTap < 90) return;
      lastTap = now;
      playSfx('tap');
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const t = TRANSLATIONS[language];

  const {
    state,
    isBackendConnected,
    backendStatus,
    retryBackend,
    nowMs,
    activeHarbor,
    activeProgress,
    totalSpendableGold,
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
    adProcessing,
    claimDailyStreak,
    switchHarbor,
    selectHarbor,
    unlockHarbor,
    hireCrew,
    upgradeHold,
    claimQuest,
    claimPartnerBonus,
    submitWalletTx,
    applyApiGameState,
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
  const dailyStreakClaimedToday =
    state.streakClaimedToday || state.dailyStreakClaimedDate === todayUtc;
  const dailyBonusAdReady = state.dailyBonusAdCount < 1 && state.dailyAdCount < 8;

  const handleGoHome = () => {
    triggerHaptic('light');
    setMenuSection(null);
    setActiveTab(null);
  };

  const handleSelectTab = (tab: NavTab) => {
    triggerHaptic('light');
    setMenuSection(null);
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  const handleOpenTab = (tab: NavTab) => {
    triggerHaptic('light');
    setMenuSection(null);
    setActiveTab(tab);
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

  const dailyGoldRate =
    activeProgress.crewCount *
    activeHarbor.lootPerPiratePerDay *
    (isBoostActiveOnActiveMap ? 2 : 1);

  return (
    <div className="flex h-[100dvh] w-full items-center justify-center bg-[#050f22]">
      {/* Mobile-first Telegram Mini App shell */}
      <div className="relative flex h-full w-full max-w-[430px] flex-col overflow-hidden bg-[#071a33] sm:h-[min(96dvh,860px)] sm:aspect-[9/16] sm:w-auto sm:rounded-[28px] sm:border-2 sm:border-amber-500/40 sm:shadow-[0_24px_70px_rgba(0,0,0,0.8)]">
        {/* Harbor scene backdrop */}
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
          unlockDiscountExpiresAt={state.unlockDiscountExpiresAt}
          nowMs={nowMs}
          dailyAdCount={state.dailyAdCount}
          adCooldownSeconds={adCooldownSeconds}
          onUnlock={unlockHarbor}
          onWatchDiscountAd={(harborId) => watchRewardedAd('unlock_discount', harborId)}
        />

        {/* Top HUD */}
        <TopHud
          goldBalance={state.goldBalance}
          upgradeGoldBalance={state.upgradeGoldBalance}
          captainLevel={Math.max(1, state.unlockedHarborIds.length)}
          isMusicMuted={isMusicMuted}
          isMusicPlaying={isMusicPlaying}
          onToggleMusic={toggleMusic}
          onOpenWallet={() => handleOpenTab('wallet')}
          onOpenQuests={() => handleOpenTab('quests')}
          onOpenSettings={handleToggleProfile}
        />

        {/* Web Preview banner: outside Telegram every number on screen is
            preview gameplay, never a real account. In-flow (not an overlay)
            so it takes its own height between the HUD and main and can never
            cover the harbor pill or tab headings. */}
        {!tgUser.isTelegramEnv && (
          <div className="pointer-events-none relative z-30 flex justify-center px-2.5 pt-1.5">
            <span className="rounded-full border border-cyan-300/50 bg-[#071a33]/85 px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-cyan-100 backdrop-blur-md">
              Web Preview — open in Telegram to play
            </span>
          </div>
        )}

        {/* Expired Telegram session: retrying cannot heal it, so there
            is deliberately no Try again button — reopening is the fix. */}
        <AnimatePresence>
          {backendStatus === 'expired' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 px-5 backdrop-blur-xs"
            >
              <motion.div
                initial={{ scale: 0.9, y: 12 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9 }}
                className="pf-panel w-full max-w-[300px] rounded-3xl p-5 text-center"
              >
                <p className="text-sm font-bold leading-relaxed text-white">
                  Your session expired. Please close and reopen the game.
                </p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Captain's Log Modal: Profile, Ranking, Contacts, Language & User Guide */}
        <AnimatePresence>
          {menuSection && (
            <CaptainHubModal
              initialSection={menuSection}
              tgUser={tgUser}
              isBackendConnected={isBackendConnected}
              backendStatus={backendStatus}
              onRetryBackend={retryBackend}
              goldBalance={state.goldBalance}
              upgradeGoldBalance={state.upgradeGoldBalance}
              partnerBalance={state.partnerBalance}
              unlockedCount={state.unlockedHarborIds.length}
              totalClaims={state.totalClaimedCount}
              dailyWithdrawLimitUsd={dailyWithdrawLimitUsd}
              totalHourlyGoldRate={totalHourlyGoldRate}
              language={language}
              t={t}
              isMusicMuted={isMusicMuted}
              onToggleMusic={toggleMusic}
              isSfxMuted={sfxMuted}
              onToggleSfx={toggleSfx}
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
              className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 px-5 backdrop-blur-xs"
            >
              <motion.div
                initial={{ scale: 0.9, y: 12 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9 }}
                className="pf-panel w-full max-w-[300px] rounded-3xl p-4 text-center"
              >
                <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full border-2 border-cyan-300/70 bg-cyan-500/20 text-cyan-200">
                  <Tv className="h-5 w-5" />
                </div>
                <h3 className="font-display text-base text-white text-outline-dark">
                  REWARDED AD CLAIM
                </h3>
                <p className="mt-1 text-xs font-semibold text-sky-100/90">
                  Solo Small Harbor captains get 5 free claims/day. Watch a rewarded ad or unlock
                  Skull Island (2/6) for unlimited ad-free claims.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleCompleteRewardedAd}
                    disabled={adProcessing}
                    className="btn-green w-full rounded-2xl py-2.5 font-display text-xs cursor-pointer active:scale-95 disabled:opacity-70"
                  >
                    {adProcessing
                      ? 'REWARD PROCESSING…'
                      : `WATCH AD & CLAIM ${liveUnclaimedBooty.toFixed(4)} G`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdGate(false)}
                    className="btn-navy w-full rounded-2xl py-2 font-display text-xs cursor-pointer active:scale-95"
                  >
                    CANCEL
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main area: home scene overlay or full-screen tab.
            On home, main must not eat pointer events: the locked-harbor
            overlay (Watch Ad — 20% OFF) lives in HarborScene below main,
            and HomeScreen's own interactive children opt back in with
            pointer-events-auto. */}
        <main
          className={`relative z-20 min-h-0 flex-1 ${
            activeTab === null ? 'pointer-events-none' : ''
          }`}
        >
          <AnimatePresence mode="wait">
            {activeTab ? (
              <motion.section
                key={activeTab}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="screen-bg absolute inset-0 overflow-y-auto pirate-scroll"
              >
                {/* Each tab renders its own large banner title, so this bar only carries the close button. */}
                <div className="sticky top-0 z-10 flex items-center justify-end bg-[#071a33]/85 px-3 py-2 backdrop-blur-md">
                  <button
                    type="button"
                    aria-label="Close panel"
                    onClick={() => setActiveTab(null)}
                    className="pf-pill flex h-7 w-7 items-center justify-center rounded-full text-sky-100 hover:text-white cursor-pointer active:scale-95"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {activeTab === 'harbors' && (
                  <HarborsTab
                    harbor={activeHarbor}
                    nowMs={nowMs}
                    isUnlocked={isCurrentHarborUnlocked}
                    unlockedHarborIds={state.unlockedHarborIds}
                    harborProgress={state.harborProgress}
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
                    unlockDiscountMapId={state.unlockDiscountMapId}
                    unlockDiscountExpiresAt={state.unlockDiscountExpiresAt}
                    dailyAdCount={state.dailyAdCount}
                    adCooldownSeconds={adCooldownSeconds}
                    onSwitchHarbor={switchHarbor}
                    onSelectHarbor={selectHarbor}
                    onUnlockHarbor={unlockHarbor}
                    onWatchDiscountAd={(harborId) => watchRewardedAd('unlock_discount', harborId)}
                    onHireCrew={hireCrew}
                    onUpgradeHold={upgradeHold}
                    onGoHome={handleGoHome}
                  />
                )}

                {activeTab === 'quests' && (
                  <QuestsTab
                    activeHarbor={activeHarbor}
                    isCurrentHarborUnlocked={isCurrentHarborUnlocked}
                    quests={state.quests}
                    dailyStreakClaimedToday={dailyStreakClaimedToday}
                    streakConsecutiveDays={state.streakConsecutiveDays}
                    streakTodayDay={state.streakTodayDay}
                    streakTodayReward={state.streakTodayReward}
                    streakRestoreAvailable={state.streakRestoreAvailable}
                    streakBrokenDays={state.streakBrokenDays}
                    streakLadder={state.streakLadder}
                    onRestoreStreak={() => void watchRewardedAd('streak_restore', activeHarbor.id)}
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
                    adProcessing={adProcessing}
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
                    onGameStateUpdate={applyApiGameState}
                    isPreview={!tgUser.isTelegramEnv}
                    backendStatus={backendStatus}
                    onRetryBackend={retryBackend}
                  />
                )}

                {activeTab === 'crew' && (
                  <CrewTab
                    userId={tgUser.id}
                    partnerBalance={state.partnerBalance}
                    crewMates={state.crewMates}
                    onClaimPartnerBonus={claimPartnerBonus}
                    isPreview={!tgUser.isTelegramEnv}
                    backendStatus={backendStatus}
                    onRetryBackend={retryBackend}
                  />
                )}
              </motion.section>
            ) : (
              <motion.div
                key="home"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="pointer-events-none absolute inset-0"
              >
                <HomeScreen
                  harbor={activeHarbor}
                  isUnlocked={isCurrentHarborUnlocked}
                  crewCount={activeProgress.crewCount}
                  dailyGoldRate={dailyGoldRate}
                  isBoostActive={isBoostActiveOnActiveMap}
                  boostRemainingSeconds={boostRemainingSeconds}
                  unclaimedBooty={liveUnclaimedBooty}
                  holdCapacity={holdCapacity}
                  holdPercent={holdPercent}
                  timeToFullSeconds={timeToFullSeconds}
                  requiresAd={requiresAdForClaim}
                  freeClaimsRemaining={freeClaimsRemaining}
                  streakClaimedToday={dailyStreakClaimedToday}
                  dailyBonusAdReady={dailyBonusAdReady}
                  hireCrewCost={bulkHireCosts[1]}
                  bulkHireCosts={bulkHireCosts}
                  totalSpendableGold={totalSpendableGold}
                  goldBalance={state.goldBalance}
                  upgradeGoldBalance={state.upgradeGoldBalance}
                  nextContractExpiresAt={nextContractExpiresAt}
                  nowMs={nowMs}
                  holdUpgradeCost={holdUpgradeCost}
                  holdLevel={activeProgress.holdLevel}
                  nextHoldCapacity={nextHoldCapacity}
                  fillDurationHours={fillDurationHours}
                  t={t}
                  onSwitchHarbor={switchHarbor}
                  onOpenHarbors={() => handleOpenTab('harbors')}
                  onHireCrew={hireCrew}
                  onUpgradeHold={upgradeHold}
                  onWatchDailyBonus={() => void watchRewardedAd('daily_bonus', activeHarbor.id)}
                  onClaim={claimBooty}
                  onRequireAd={() => setShowAdGate(true)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <BottomNav
          activeTab={activeTab}
          isProfileOpen={menuSection !== null}
          claimableQuestsCount={claimableQuestsCount}
          t={t}
          onGoHome={handleGoHome}
          onSelectTab={handleSelectTab}
          onToggleProfile={handleToggleProfile}
        />
      </div>
    </div>
  );
}

export default App;
