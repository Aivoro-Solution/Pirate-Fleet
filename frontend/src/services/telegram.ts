import WebApp from '@twa-dev/sdk';

export interface TelegramUserContext {
  id: number;
  firstName: string;
  username?: string;
  startParam?: string;
  isTelegramEnv: boolean;
}

export function initTelegramApp(): TelegramUserContext {
  try {
    const isTg = Boolean(WebApp.initData);
    WebApp.ready();
    WebApp.expand();
    if (typeof WebApp.setHeaderColor === 'function') {
      WebApp.setHeaderColor('#0c2131');
    }
    if (typeof WebApp.setBackgroundColor === 'function') {
      WebApp.setBackgroundColor('#081926');
    }

    const user = WebApp.initDataUnsafe?.user;
    const urlStartParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('startapp') ?? undefined
        : undefined;
    const startParam = WebApp.initDataUnsafe?.start_param || urlStartParam;

    return {
      id: user?.id ?? 7742091,
      firstName: user?.first_name ?? 'Captain',
      username: user?.username ?? 'pirate_captain',
      startParam,
      isTelegramEnv: isTg,
    };
  } catch {
    return {
      id: 7742091,
      firstName: 'Captain',
      username: 'pirate_captain',
      isTelegramEnv: false,
    };
  }
}

export function triggerHaptic(type: 'light' | 'medium' | 'heavy' | 'success' = 'medium'): void {
  try {
    if (type === 'success') {
      WebApp.HapticFeedback?.notificationOccurred?.('success');
    } else {
      WebApp.HapticFeedback?.impactOccurred?.(type);
    }
  } catch {
    // No-op outside Telegram client
  }
}

export function openTelegramUrl(url: string): void {
  try {
    if (typeof WebApp.openTelegramLink === 'function' && WebApp.initData) {
      WebApp.openTelegramLink(url);
      return;
    }
  } catch {
    // Fallback below
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function shareInviteLink(inviteUrl: string): void {
  const text = encodeURIComponent(
    'Join my Pirate Fleet crew (@piratefleetx_bot)! Earn 10% claim + 5% deposit partner Gold.'
  );
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${text}`;
  try {
    if (typeof WebApp.openTelegramLink === 'function' && WebApp.initData) {
      WebApp.openTelegramLink(shareUrl);
      return;
    }
  } catch {
    // Fallback below
  }
  window.open(shareUrl, '_blank', 'noopener,noreferrer');
}
