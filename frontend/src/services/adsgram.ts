// AdsGram SDK integration (https://docs.adsgram.ai/publisher/reward-interstitial-integration)
// Script is loaded in index.html from https://sad.adsgram.ai/js/sad.min.js
// Block ID comes from the AdsGram partner dashboard. "int-xxx" is an
// Interstitial block, a plain numeric ID is a Reward block.

interface AdsgramShowResult {
  done: boolean;
  description: string;
  state: string;
  error: boolean;
}

interface AdsgramController {
  show: () => Promise<AdsgramShowResult>;
}

declare global {
  interface Window {
    Adsgram?: {
      init: (params: { blockId: string; debug?: boolean }) => AdsgramController;
    };
  }
}

const BLOCK_ID =
  (import.meta.env.VITE_ADSGRAM_BLOCK_ID as string | undefined) || 'int-65256';

let controller: AdsgramController | null = null;

function getController(): AdsgramController | null {
  if (!window.Adsgram) return null;
  if (!controller) {
    controller = window.Adsgram.init({ blockId: BLOCK_ID });
  }
  return controller;
}

/** Show an AdsGram ad. Resolves true only when the ad was shown/completed. */
export async function showAdsgramAd(): Promise<boolean> {
  const ad = getController();
  if (!ad) return false;
  try {
    const result = await ad.show();
    return result.done && !result.error;
  } catch {
    return false;
  }
}
