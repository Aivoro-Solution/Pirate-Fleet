/**
 * Lightweight WebAudio sound engine: synthesized SFX + weather ambience.
 * No audio files needed. Respects the same mute preference as background music.
 */

const MUSIC_MUTE_KEY = 'pirate_fleet_bgm_muted_v1';
const SFX_MUTE_KEY = 'pirate_fleet_sfx_muted_v1';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let ambienceNodes: { stop: () => void } | null = null;
let ambienceKind: string | null = null;
let ambienceTimer: number | null = null;

export function isMusicMuted(): boolean {
  try {
    return localStorage.getItem(MUSIC_MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function isSfxMuted(): boolean {
  try {
    return localStorage.getItem(SFX_MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSfxMuted(muted: boolean) {
  try {
    localStorage.setItem(SFX_MUTE_KEY, String(muted));
  } catch {
    /* ignore storage errors */
  }
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(
  freq: number,
  startAt: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  slideTo?: number,
) {
  if (!ctx || !master) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startAt);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, startAt + duration);
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain).connect(master);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.05);
}

export type SfxKind = 'tap' | 'claim' | 'hire' | 'upgrade' | 'unlock' | 'quest' | 'reward' | 'error';

export function playSfx(kind: SfxKind) {
  if (isSfxMuted()) return;
  const ac = ensureContext();
  if (!ac) return;
  const t = ac.currentTime;

  switch (kind) {
    case 'tap':
      tone(620, t, 0.07, 'triangle', 0.12, 480);
      break;
    case 'claim': {
      // Coin shower: quick ascending sparkle
      const notes = [1318, 1568, 2093, 2637];
      notes.forEach((n, i) => tone(n, t + i * 0.055, 0.22, 'sine', 0.16));
      tone(987, t, 0.3, 'triangle', 0.08);
      break;
    }
    case 'hire':
      tone(392, t, 0.12, 'triangle', 0.16);
      tone(523, t + 0.09, 0.16, 'triangle', 0.16);
      break;
    case 'upgrade':
      tone(330, t, 0.14, 'square', 0.07, 440);
      tone(660, t + 0.1, 0.2, 'triangle', 0.14);
      break;
    case 'unlock': {
      const fanfare = [523, 659, 784, 1046];
      fanfare.forEach((n, i) => tone(n, t + i * 0.1, 0.32, 'triangle', 0.16));
      tone(1318, t + 0.42, 0.45, 'sine', 0.14);
      break;
    }
    case 'quest':
      tone(784, t, 0.16, 'sine', 0.15);
      tone(1046, t + 0.1, 0.24, 'sine', 0.15);
      break;
    case 'reward':
      tone(880, t, 0.14, 'sine', 0.14);
      tone(1174, t + 0.08, 0.2, 'sine', 0.14);
      tone(1568, t + 0.16, 0.28, 'sine', 0.12);
      break;
    case 'error':
      tone(220, t, 0.18, 'sawtooth', 0.06, 160);
      break;
  }
}

function noiseBuffer(ac: AudioContext, seconds = 2): AudioBuffer {
  const buffer = ac.createBuffer(1, ac.sampleRate * seconds, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function startNoiseLoop(
  ac: AudioContext,
  filterType: BiquadFilterType,
  freq: number,
  volume: number,
  lfoRate?: number,
  lfoDepth?: number,
) {
  if (!master) return { stop: () => {} };
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, 3);
  src.loop = true;
  const filter = ac.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  const gain = ac.createGain();
  gain.gain.value = volume;
  src.connect(filter).connect(gain).connect(master);
  let lfo: OscillatorNode | null = null;
  if (lfoRate && lfoDepth) {
    lfo = ac.createOscillator();
    lfo.frequency.value = lfoRate;
    const lfoGain = ac.createGain();
    lfoGain.gain.value = lfoDepth;
    lfo.connect(lfoGain).connect(gain.gain);
    lfo.start();
  }
  src.start();
  return {
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      try {
        lfo?.stop();
      } catch {
        /* already stopped */
      }
      src.disconnect();
      gain.disconnect();
    },
  };
}

function thunder(ac: AudioContext) {
  if (!master) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, 2.5);
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(320, t);
  filter.frequency.exponentialRampToValueAtTime(70, t + 2.2);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.32, t + 0.18);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
  src.connect(filter).connect(gain).connect(master);
  src.start(t);
  src.stop(t + 2.6);
}

function birdChirp(ac: AudioContext) {
  const t = ac.currentTime;
  const base = 2400 + Math.random() * 900;
  tone(base, t, 0.09, 'sine', 0.05, base * 1.25);
  tone(base * 1.1, t + 0.12, 0.08, 'sine', 0.045, base * 0.9);
  if (Math.random() > 0.5) tone(base * 1.2, t + 0.24, 0.07, 'sine', 0.04);
}

function cricketChirp(ac: AudioContext) {
  const t = ac.currentTime;
  for (let i = 0; i < 3; i += 1) {
    tone(4200, t + i * 0.09, 0.05, 'sine', 0.028);
  }
}

export type AmbienceKind = 'clear' | 'golden' | 'cloudy' | 'rain' | 'storm' | 'night';

/** Start (or switch) the looping weather ambience. Safe to call repeatedly. */
export function setWeatherAmbience(kind: AmbienceKind) {
  if (ambienceKind === kind && ambienceNodes) return;
  stopWeatherAmbience();
  if (isMusicMuted()) return;
  const ac = ensureContext();
  if (!ac) return;
  ambienceKind = kind;

  const stops: Array<() => void> = [];

  if (kind === 'rain' || kind === 'storm') {
    const rain = startNoiseLoop(ac, 'bandpass', 1400, kind === 'storm' ? 0.16 : 0.11, 0.13, 0.02);
    stops.push(rain.stop);
  }
  if (kind === 'cloudy' || kind === 'storm') {
    const wind = startNoiseLoop(ac, 'lowpass', 420, 0.07, 0.07, 0.035);
    stops.push(wind.stop);
  }
  if (kind === 'clear' || kind === 'golden') {
    const waves = startNoiseLoop(ac, 'lowpass', 520, 0.045, 0.09, 0.025);
    stops.push(waves.stop);
  }
  if (kind === 'night') {
    const nightAir = startNoiseLoop(ac, 'lowpass', 300, 0.03, 0.05, 0.012);
    stops.push(nightAir.stop);
  }

  ambienceNodes = {
    stop: () => stops.forEach((s) => s()),
  };

  const schedule = () => {
    if (ambienceKind !== kind) return;
    if (kind === 'storm') thunder(ac);
    if (kind === 'clear' || kind === 'golden') birdChirp(ac);
    if (kind === 'night') cricketChirp(ac);
    const next =
      kind === 'storm'
        ? 6000 + Math.random() * 9000
        : kind === 'night'
          ? 1800 + Math.random() * 2600
          : 3500 + Math.random() * 6000;
    ambienceTimer = window.setTimeout(schedule, next);
  };
  ambienceTimer = window.setTimeout(schedule, 1200);
}

export function stopWeatherAmbience() {
  if (ambienceTimer !== null) {
    window.clearTimeout(ambienceTimer);
    ambienceTimer = null;
  }
  ambienceNodes?.stop();
  ambienceNodes = null;
  ambienceKind = null;
}

/** Call when the mute toggle changes so ambience follows immediately. */
export function refreshAmbienceForMute(kind: AmbienceKind) {
  if (isMusicMuted()) {
    stopWeatherAmbience();
  } else {
    setWeatherAmbience(kind);
  }
}
