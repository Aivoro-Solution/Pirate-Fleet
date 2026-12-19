import { useEffect, useMemo, useState } from 'react';
import { Cloud, CloudLightning, CloudRain, Moon, Sun, Sunset } from 'lucide-react';

const WEATHER_LABEL: Record<WeatherKind, { text: string; Icon: typeof Sun }> = {
  clear: { text: 'Clear skies', Icon: Sun },
  golden: { text: 'Golden hour', Icon: Sunset },
  cloudy: { text: 'Cloudy', Icon: Cloud },
  rain: { text: 'Rainy', Icon: CloudRain },
  storm: { text: 'Stormy', Icon: CloudLightning },
  night: { text: 'Night', Icon: Moon },
};

export type WeatherKind = 'clear' | 'golden' | 'cloudy' | 'rain' | 'storm' | 'night';

const WEATHER_ROTATION: WeatherKind[] = [
  'night',
  'golden',
  'clear',
  'cloudy',
  'rain',
  'clear',
  'golden',
  'storm',
];

/**
 * Weather changes every 15 minutes (UTC blocks), seeded by the UTC date so
 * every player sees the same weather at the same time. Purely visual.
 */
export function currentWeather(now = new Date()): WeatherKind {
  const block = Math.floor((now.getUTCHours() * 60 + now.getUTCMinutes()) / 15);
  const daySeed =
    now.getUTCFullYear() * 372 + (now.getUTCMonth() + 1) * 31 + now.getUTCDate();
  const idx = (daySeed * 3 + block * 5) % WEATHER_ROTATION.length;
  return WEATHER_ROTATION[idx];
}

/** Minutes until the next 15-minute weather change. */
export function minutesToNextWeather(now = new Date()): number {
  return 15 - (now.getUTCMinutes() % 15);
}

function seededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function WeatherOverlay() {
  const forced = useMemo(() => {
    const value = new URLSearchParams(window.location.search).get('weather');
    return value && (WEATHER_ROTATION as string[]).includes(value)
      ? (value as WeatherKind)
      : null;
  }, []);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 20000);
    return () => clearInterval(timer);
  }, []);

  const weather = forced ?? currentWeather(now);
  const nextIn = minutesToNextWeather(now);

  const drops = useMemo(() => {
    const rnd = seededRandom(42);
    return Array.from({ length: 46 }, (_, i) => ({
      id: i,
      left: rnd() * 100,
      delay: rnd() * 1.2,
      duration: 0.55 + rnd() * 0.5,
      opacity: 0.25 + rnd() * 0.45,
    }));
  }, []);

  const stars = useMemo(() => {
    const rnd = seededRandom(7);
    return Array.from({ length: 36 }, (_, i) => ({
      id: i,
      left: rnd() * 100,
      top: rnd() * 38,
      delay: rnd() * 3,
      size: 1.5 + rnd() * 2,
    }));
  }, []);

  const clouds = useMemo(() => {
    const rnd = seededRandom(99);
    return Array.from({ length: 4 }, (_, i) => ({
      id: i,
      top: 2 + rnd() * 16,
      width: 46 + rnd() * 40,
      duration: 55 + rnd() * 45,
      delay: -rnd() * 60,
      opacity: 0.35 + rnd() * 0.3,
    }));
  }, []);

  const tint =
    weather === 'night'
      ? 'linear-gradient(180deg, rgba(4,10,38,0.62) 0%, rgba(6,14,44,0.38) 45%, rgba(4,10,34,0.55) 100%)'
      : weather === 'storm'
        ? 'linear-gradient(180deg, rgba(16,24,44,0.5) 0%, rgba(20,30,54,0.3) 50%, rgba(12,20,40,0.45) 100%)'
        : weather === 'rain'
          ? 'linear-gradient(180deg, rgba(24,38,64,0.42) 0%, rgba(28,44,72,0.22) 50%, rgba(20,34,58,0.35) 100%)'
          : weather === 'cloudy'
            ? 'linear-gradient(180deg, rgba(52,64,88,0.3) 0%, rgba(60,74,100,0.12) 50%, rgba(44,58,84,0.22) 100%)'
            : weather === 'golden'
              ? 'radial-gradient(90% 55% at 78% 8%, rgba(255,176,66,0.4) 0%, rgba(255,140,40,0.12) 45%, rgba(255,120,30,0) 75%)'
              : 'radial-gradient(80% 50% at 80% 6%, rgba(255,230,160,0.28) 0%, rgba(255,230,160,0) 70%)';

  const showRain = weather === 'rain' || weather === 'storm';
  const showClouds = weather === 'cloudy' || weather === 'rain' || weather === 'storm';

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-0" style={{ background: tint }} />

      {weather === 'night' &&
        stars.map((s) => (
          <span
            key={s.id}
            className="pf-star absolute rounded-full bg-white"
            style={{
              left: `${s.left}%`,
              top: `${s.top}%`,
              width: s.size,
              height: s.size,
              animationDelay: `${s.delay}s`,
            }}
          />
        ))}

      {weather === 'night' && (
        <div
          className="absolute rounded-full"
          style={{
            right: '12%',
            top: '7%',
            width: 34,
            height: 34,
            background: 'radial-gradient(circle at 38% 35%, #fffbe8 0%, #f5e9b8 55%, #d9c97e 100%)',
            boxShadow: '0 0 26px 8px rgba(245,233,184,0.35)',
          }}
        />
      )}

      {showClouds &&
        clouds.map((c) => (
          <div
            key={c.id}
            className="pf-cloud absolute rounded-full"
            style={{
              top: `${c.top}%`,
              width: `${c.width}%`,
              height: 34,
              opacity: c.opacity,
              background:
                'radial-gradient(50% 60% at 50% 50%, rgba(226,232,240,0.85) 0%, rgba(203,213,225,0.45) 60%, rgba(203,213,225,0) 100%)',
              filter: 'blur(6px)',
              animationDuration: `${c.duration}s`,
              animationDelay: `${c.delay}s`,
            }}
          />
        ))}

      {showRain &&
        drops.map((d) => (
          <span
            key={d.id}
            className="pf-rain absolute top-0 w-[1.5px] rounded-full"
            style={{
              left: `${d.left}%`,
              height: 44,
              opacity: d.opacity,
              background: 'linear-gradient(180deg, rgba(186,225,255,0) 0%, rgba(186,225,255,0.9) 100%)',
              animationDuration: `${d.duration}s`,
              animationDelay: `${d.delay}s`,
            }}
          />
        ))}

      {weather === 'storm' && <div className="pf-lightning absolute inset-0 bg-white" />}

      <div className="absolute left-3 top-[31%] flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-950/45 px-2.5 py-1 text-[10px] font-extrabold text-sky-100 backdrop-blur-sm">
        {(() => {
          const { text, Icon } = WEATHER_LABEL[weather];
          return (
            <>
              <Icon className="h-3.5 w-3.5 text-amber-200" />
              {text} · {nextIn}m
            </>
          );
        })()}
      </div>
    </div>
  );
}
