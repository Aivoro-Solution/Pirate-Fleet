import { Anchor, Scroll, User, Users, Wallet } from 'lucide-react';
import { NavTab } from '../types/game';
import { TranslationBundle } from '../utils/i18n';

interface BottomNavProps {
  activeTab: NavTab | null;
  isProfileOpen: boolean;
  claimableQuestsCount: number;
  t: TranslationBundle;
  onSelectTab: (tab: NavTab) => void;
  onToggleProfile: () => void;
}

export function BottomNav({
  activeTab,
  isProfileOpen,
  claimableQuestsCount,
  t,
  onSelectTab,
  onToggleProfile,
}: BottomNavProps) {
  const TABS: { id: NavTab; label: string; Icon: typeof Anchor }[] = [
    { id: 'harbors', label: t.tabs.harbors, Icon: Anchor },
    { id: 'quests', label: t.tabs.quests, Icon: Scroll },
    { id: 'wallet', label: t.tabs.wallet, Icon: Wallet },
    { id: 'crew', label: t.tabs.crew, Icon: Users },
  ];

  return (
    <nav className="relative z-30 mx-2.5 mb-2.5 grid grid-cols-5 gap-1 rounded-2xl wood-plank-dark p-1.5">
      {TABS.map(({ id, label, Icon }) => {
        const isActive = !isProfileOpen && activeTab === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 transition-all cursor-pointer active:scale-95 ${
              isActive
                ? 'bg-gradient-to-b from-amber-400 to-amber-600 text-amber-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_6px_rgba(0,0,0,0.45)]'
                : 'text-amber-100/85 hover:bg-amber-900/40'
            }`}
          >
            {id === 'quests' && claimableQuestsCount > 0 && (
              <span className="absolute top-1 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white shadow ring-1 ring-amber-950">
                {claimableQuestsCount}
              </span>
            )}
            <Icon className="h-4.5 w-4.5" strokeWidth={2.4} />
            <span
              className={`mt-0.5 font-display text-[10px] leading-none truncate max-w-full px-0.5 ${
                isActive ? 'text-amber-950' : 'text-outline-dark'
              }`}
            >
              {label}
            </span>
          </button>
        );
      })}

      {/* 5th Tab: Profile & Captain's Log */}
      <button
        type="button"
        aria-label="Open Captain Profile and Menu"
        onClick={onToggleProfile}
        className={`relative flex flex-col items-center justify-center rounded-xl py-1.5 transition-all cursor-pointer active:scale-95 ${
          isProfileOpen
            ? 'bg-gradient-to-b from-amber-400 to-amber-600 text-amber-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_2px_6px_rgba(0,0,0,0.45)]'
            : 'text-amber-100/85 hover:bg-amber-900/40'
        }`}
      >
        <User className="h-4.5 w-4.5" strokeWidth={2.4} />
        <span
          className={`mt-0.5 font-display text-[10px] leading-none truncate max-w-full px-0.5 ${
            isProfileOpen ? 'text-amber-950' : 'text-outline-dark'
          }`}
        >
          {t.menu.profile}
        </span>
      </button>
    </nav>
  );
}
