export type AppLanguage = 'en' | 'hi' | 'ru' | 'es';

export const LANGUAGE_OPTIONS: { code: AppLanguage; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिंदी' },
  { code: 'ru', label: 'Russian', native: 'Русский' },
  { code: 'es', label: 'Spanish', native: 'Español' },
];

export interface TranslationBundle {
  tabs: {
    harbors: string;
    quests: string;
    wallet: string;
    crew: string;
  };
  tabTitles: {
    harbors: string;
    quests: string;
    wallet: string;
    crew: string;
  };
  hud: {
    restart: string;
    confirm: string;
    profile: string;
    crew: string;
    hold: string;
    upg: string;
  };
  claim: {
    claimBooty: string;
    watchAdClaim: string;
    harborLocked: string;
    unlockWithGold: string;
    holdFull: string;
    splitHint: string;
  };
  menu: {
    title: string;
    profile: string;
    ranking: string;
    contacts: string;
    language: string;
    guide: string;
  };
}

export const TRANSLATIONS: Record<AppLanguage, TranslationBundle> = {
  en: {
    tabs: { harbors: 'Harbors', quests: 'Quests', wallet: 'Wallet', crew: 'Crew' },
    tabTitles: {
      harbors: 'HARBORS & UPGRADES',
      quests: 'QUESTS & REWARDS',
      wallet: 'TREASURY WALLET',
      crew: 'CREW & REFERRALS',
    },
    hud: {
      restart: 'RESTART',
      confirm: 'CONFIRM?',
      profile: 'PROFILE',
      crew: 'CREW',
      hold: 'HOLD',
      upg: 'UPG',
    },
    claim: {
      claimBooty: 'CLAIM BOOTY',
      watchAdClaim: 'WATCH AD & CLAIM',
      harborLocked: 'HARBOR LOCKED',
      unlockWithGold: 'UNLOCK WITH GOLD',
      holdFull: 'HOLD FULL!',
      splitHint: '80% Gold / 20% Upgrade Split',
    },
    menu: {
      title: "CAPTAIN'S LOG",
      profile: 'Profile',
      ranking: 'Ranking',
      contacts: 'Contacts',
      language: 'Language',
      guide: 'Guide',
    },
  },
  hi: {
    tabs: { harbors: 'बंदरगाह', quests: 'मिशन', wallet: 'वॉलेट', crew: 'क्रू' },
    tabTitles: {
      harbors: 'बंदरगाह और अपग्रेड',
      quests: 'मिशन और रिवॉर्ड',
      wallet: 'खजाना वॉलेट',
      crew: 'क्रू और रेफरल',
    },
    hud: {
      restart: 'रीस्टार्ट',
      confirm: 'पक्का?',
      profile: 'प्रोफ़ाइल',
      crew: 'क्रू',
      hold: 'होल्ड',
      upg: 'अपग्रेड',
    },
    claim: {
      claimBooty: 'लूट क्लेम करें',
      watchAdClaim: 'विज्ञापन देखें व क्लेम करें',
      harborLocked: 'बंदरगाह लॉक है',
      unlockWithGold: 'गोल्ड से अनलॉक करें',
      holdFull: 'होल्ड भर गया!',
      splitHint: '80% गोल्ड / 20% अपग्रेड बंटवारा',
    },
    menu: {
      title: 'कप्तान मेनू',
      profile: 'प्रोफ़ाइल',
      ranking: 'रैंकिंग',
      contacts: 'संपर्क',
      language: 'भाषा',
      guide: 'गाइड',
    },
  },
  ru: {
    tabs: { harbors: 'Гавани', quests: 'Квесты', wallet: 'Кошелёк', crew: 'Экипаж' },
    tabTitles: {
      harbors: 'ГАВАНИ И УЛУЧШЕНИЯ',
      quests: 'КВЕСТЫ И НАГРАДЫ',
      wallet: 'КАЗНА И КОШЕЛЁК',
      crew: 'ЭКИПАЖ И РЕФЕРАЛЫ',
    },
    hud: {
      restart: 'СБРОС',
      confirm: 'ТОЧНО?',
      profile: 'ПРОФИЛЬ',
      crew: 'ЭКИПАЖ',
      hold: 'ТРЮМ',
      upg: 'УЛУЧШ',
    },
    claim: {
      claimBooty: 'ЗАБРАТЬ ДОБЫЧУ',
      watchAdClaim: 'РЕКЛАМА И СБОР',
      harborLocked: 'ГАВАНЬ ЗАКРЫТА',
      unlockWithGold: 'ОТКРЫТЬ ЗА ЗОЛОТО',
      holdFull: 'ТРЮМ ПОЛОН!',
      splitHint: '80% Золото / 20% Улучшения',
    },
    menu: {
      title: 'БОРТОВОЙ ЖУРНАЛ',
      profile: 'Профиль',
      ranking: 'Рейтинг',
      contacts: 'Контакты',
      language: 'Язык',
      guide: 'Гайд',
    },
  },
  es: {
    tabs: { harbors: 'Puertos', quests: 'Misiones', wallet: 'Cartera', crew: 'Crew' },
    tabTitles: {
      harbors: 'PUERTOS Y MEJORAS',
      quests: 'MISIONES Y RECOMPENSAS',
      wallet: 'CARTERA DEL TESORO',
      crew: 'TRIPULACIÓN Y REFERIDOS',
    },
    hud: {
      restart: 'REINICIAR',
      confirm: '¿SEGURO?',
      profile: 'PERFIL',
      crew: 'CREW',
      hold: 'BODEGA',
      upg: 'MEJORA',
    },
    claim: {
      claimBooty: 'RECOGER BOTÍN',
      watchAdClaim: 'VER ANUNCIO Y COBRAR',
      harborLocked: 'PUERTO BLOQUEADO',
      unlockWithGold: 'DESBLOQUEAR CON ORO',
      holdFull: '¡BODEGA LLENA!',
      splitHint: '80% Oro / 20% Mejora',
    },
    menu: {
      title: 'BITÁCORA DEL CAPITÁN',
      profile: 'Perfil',
      ranking: 'Ranking',
      contacts: 'Contactos',
      language: 'Idioma',
      guide: 'Guía',
    },
  },
};
