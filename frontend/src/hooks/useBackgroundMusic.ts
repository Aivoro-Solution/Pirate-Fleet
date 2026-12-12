import { useCallback, useEffect, useRef, useState } from 'react';
import { triggerHaptic } from '../services/telegram';

const BGM_STORAGE_KEY = 'pirate_fleet_bgm_muted_v1';
const BGM_SRC = '/assets/pirate_theme.mp3';

function getInitialMuted(): boolean {
  try {
    return localStorage.getItem(BGM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function useBackgroundMusic() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(getInitialMuted);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const tryPlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || isMuted) return false;
    try {
      await audio.play();
      setIsPlaying(true);
      return true;
    } catch {
      setIsPlaying(false);
      return false;
    }
  }, [isMuted]);

  useEffect(() => {
    const audio = new Audio(BGM_SRC);
    audio.loop = true;
    audio.volume = 0.38;
    audio.preload = 'auto';
    audio.muted = isMuted;
    audioRef.current = audio;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);

    if (!isMuted) {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }

    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.pause();
      audioRef.current = null;
    };
    // Create audio element once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unlock audio cleanly on first user interaction if autoplay was blocked
  useEffect(() => {
    if (isMuted || isPlaying) return;

    const unlock = () => {
      void tryPlay();
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [isMuted, isPlaying, tryPlay]);

  // Pause when backgrounded and resume when returning to foreground
  useEffect(() => {
    const onVisibilityChange = () => {
      const audio = audioRef.current;
      if (!audio) return;
      if (document.hidden) {
        audio.pause();
      } else if (!isMuted) {
        void audio.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [isMuted]);

  const toggleMusic = useCallback(() => {
    triggerHaptic('light');
    setIsMuted((prev) => {
      const nextMuted = !prev;
      try {
        localStorage.setItem(BGM_STORAGE_KEY, String(nextMuted));
      } catch {
        // Ignore storage errors
      }
      const audio = audioRef.current;
      if (audio) {
        audio.muted = nextMuted;
        if (nextMuted) {
          audio.pause();
          setIsPlaying(false);
        } else {
          void audio
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
      }
      return nextMuted;
    });
  }, []);

  return {
    isMuted,
    isPlaying,
    toggleMusic,
  };
}
