// Monetag rewarded interstitial integration for Telegram Mini Apps.
// Docs: https://docs.monetag.com/docs/ad-integration/rewarded-interstitial/
// The SDK script is loaded in index.html:
//   <script src='//libtl.com/sdk.js' data-zone='12492096' data-sdk='show_12492096'></script>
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

/**
 * Show a Monetag rewarded interstitial.
 * Resolves true only when Monetag confirms a valued (paid) ad event.
 * `ymid` uniquely identifies this ad show for postback matching;
 * `requestVar` identifies the placement (claim / treasure / boost).
 */
export async function showRewardedAd(ymid: string, requestVar: string): Promise<boolean> {
  const show = window.show_12492096;
  if (typeof show !== 'function') return false;
  try {
    const result = await show({ ymid, requestVar });
    return result?.reward_event_type === 'valued';
  } catch {
    return false;
  }
}
