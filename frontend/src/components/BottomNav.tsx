import { Anchor, ScrollText, User, Users, Wallet } from 'lucide-react';
import { NavTab } from '../types/game';
import { TranslationBundle } from '../utils/i18n';

interface BottomNavProps {
  activeTab: NavTab | null;
  isProfileOpen: boolean;
  claimableQuestsCount: number;
  t: TranslationBundle;
  onGoHome: () => void;
  onSelectTab: (tab: NavTab) => void;
  onToggleProfile: () => void;
}

export function BottomNav({
  activeTab,
  isProfileOpen,
  claimableQuestsCount,
  t,
  onGoHome,
  onSelectTab,
  onToggleProfile,
}: BottomNavProps) {
  const isHome = !isProfileOpen && (activeTab === null || activeTab === 'harbors');

  const itemClass = (active: boolean) =>
    `relative flex flex-col items-center justify-center rounded-2xl py-1.5 transition-all cursor-pointer active:scale-95 ${
      active
        ? 'bg-gradient-to-b from-[#17457f] to-[#0b2a52] text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_0_1.5px_rgba(245,185,33,0.55),0_4px_12px_rgba(0,0,0,0.45)]'
        : 'text-sky-200/75 hover:text-sky-100'
    }`;

  const labelClass = (active: boolean) =>
    `mt-0.5 max-w-full truncate px-0.5 font-display text-[10px] leading-none ${
      active ? 'text-amber-300' : ''
    }`;

  return (
    <nav className="relative z-30 px-2.5 pb-2.5 pt-1">
      <div className="pf-panel grid grid-cols-5 gap-1 rounded-[22px] p-1.5">
        <button type="button" onClick={onGoHome} className={itemClass(isHome)}>
          <Anchor className="h-5 w-5" strokeWidth={2.4} />
          <span className={labelClass(isHome)}>{t.tabs.harbors}</span>
          {isHome && <span className="mt-1 h-1 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,185,33,0.9)]" />}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('quests')}
          className={itemClass(!isProfileOpen && activeTab === 'quests')}
        >
          {claimableQuestsCount > 0 && (
            <span className="absolute right-2 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white shadow ring-1 ring-[#071a33]">
              {claimableQuestsCount}
            </span>
          )}
          <ScrollText className="h-5 w-5" strokeWidth={2.4} />
          <span className={labelClass(!isProfileOpen && activeTab === 'quests')}>{t.tabs.quests}</span>
          {!isProfileOpen && activeTab === 'quests' && (
            <span className="mt-1 h-1 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,185,33,0.9)]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('wallet')}
          className={itemClass(!isProfileOpen && activeTab === 'wallet')}
        >
          <Wallet className="h-5 w-5" strokeWidth={2.4} />
          <span className={labelClass(!isProfileOpen && activeTab === 'wallet')}>{t.tabs.wallet}</span>
          {!isProfileOpen && activeTab === 'wallet' && (
            <span className="mt-1 h-1 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,185,33,0.9)]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('crew')}
          className={itemClass(!isProfileOpen && activeTab === 'crew')}
        >
          <Users className="h-5 w-5" strokeWidth={2.4} />
          <span className={labelClass(!isProfileOpen && activeTab === 'crew')}>{t.tabs.crew}</span>
          {!isProfileOpen && activeTab === 'crew' && (
            <span className="mt-1 h-1 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,185,33,0.9)]" />
          )}
        </button>

        <button
          type="button"
          aria-label="Open Captain Profile and Menu"
          onClick={onToggleProfile}
          className={itemClass(isProfileOpen)}
        >
          <User className="h-5 w-5" strokeWidth={2.4} />
          <span className={labelClass(isProfileOpen)}>{t.menu.profile}</span>
          {isProfileOpen && <span className="mt-1 h-1 w-6 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(245,185,33,0.9)]" />}
        </button>
      </div>
    </nav>
  );
}
