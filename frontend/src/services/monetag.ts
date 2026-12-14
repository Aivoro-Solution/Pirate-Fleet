// Monetag rewarded interstitial integration for Telegram Mini Apps.
// Docs: https://docs.monetag.com/docs/ad-integration/rewarded-interstitial/
// The SDK script is lazy-loaded on the first ad request (NOT in index.html):
// a synchronous third-party script in <head> can block first paint and leave
// a blank dark screen when the ad CDN is slow or unreachable.
// It exposes the global show_12492096(options) which returns a Promise.
// The promise resolves after the ad closes (including an early close), so a
// reward is only granted when result.reward_event_type === 'valued', which
// Monetag confirms server-side. It rejects when no ad could be shown
// (empty feed, timeout, failed verification).

interface MonetagShowResult {
  reward_event_type?: 'valued' | 'non_valued';
  event_type?: string;
  estimated_price?: number;
  sub_zone_id?: number;
  zone_id?: number;
  request_var?: string;
  variable2?: string; // the ymid we passed
  telegram_id?: string;
}

interface MonetagShowOptions {
  type?: 'end' | 'start' | 'preload' | 'pop' | 'inApp';
  ymid?: string;
  requestVar?: string;
  timeout?: number;
}

declare global {
  interface Window {
    show_12492096?: (options?: MonetagShowOptions) => Promise<MonetagShowResult | undefined>;
  }
}


let sdkLoadPromise: Promise<boolean> | null = null;

function loadMonetagSdk(): Promise<boolean> {
  if (typeof window.show_12492096 === 'function') return Promise.resolve(true);
  if (sdkLoadPromise) return sdkLoadPromise;
  sdkLoadPromise = new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = '//libtl.com/sdk.js';
    script.dataset.zone = '12492096';
    script.dataset.sdk = 'show_12492096';
    script.async = true;
    const timer = window.setTimeout(() => resolve(false), 10000);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve(typeof window.show_12492096 === 'function');
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      sdkLoadPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return sdkLoadPromise;
}

/**
 * Show a Monetag rewarded interstitial.
 * Resolves true only when Monetag confirms a valued (paid) ad event.
 * `ymid` uniquely identifies this ad show for postback matching;
 * `requestVar` identifies the placement (claim / treasure / boost).
 */
export async function showRewardedAd(ymid: string, requestVar: string): Promise<boolean> {
  const loaded = await loadMonetagSdk();
  const show = window.show_12492096;
  if (!loaded || typeof show !== 'function') return false;
  try {
    const result = await show({ ymid, requestVar });
    return result?.reward_event_type === 'valued';
  } catch {
    return false;
  }
}
