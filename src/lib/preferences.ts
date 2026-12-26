const SOUND_KEY = 'baruga_usy_msg_sound';
const ONLINE_KEY = 'baruga_usy_show_online';

export function getMessageSoundEnabled(): boolean {
  try {
    const val = localStorage.getItem(SOUND_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function setMessageSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota
  }
}

export function getShowOnlineEnabled(): boolean {
  try {
    const val = localStorage.getItem(ONLINE_KEY);
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function setShowOnlineEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(ONLINE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota
  }
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Play a gentle, crisp two-tone chime via Web Audio API (100% free, no audio file download).
 */
export function playMessageSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;

    const note = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Warm two-note campus chime (E5 -> B5)
    note(659.25, 0, 0.19, 0.085);
    note(987.77, 0.09, 0.28, 0.07);
  } catch {
    // ignore autoplay restriction errors gracefully
  }
}
