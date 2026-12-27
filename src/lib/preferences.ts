import { ClassReminderPreference } from '../types';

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

const CLASS_REMINDER_KEY = 'baruga_usy_class_reminder';

export const DEFAULT_CLASS_REMINDER: ClassReminderPreference = {
  mode: '24h',
  specificTime: '19:00',
  minutesBefore: 60,
};

export function getClassReminderPreference(): ClassReminderPreference {
  try {
    const raw = localStorage.getItem(CLASS_REMINDER_KEY);
    if (!raw) return DEFAULT_CLASS_REMINDER;
    const parsed = JSON.parse(raw) as Partial<ClassReminderPreference>;
    const validModes = ['off', '24h', '6h', '1h', '30m', 'custom_time'];
    const mode = parsed.mode && validModes.includes(parsed.mode)
      ? parsed.mode
      : '24h';
    return {
      mode,
      specificTime: typeof parsed.specificTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.specificTime)
        ? parsed.specificTime
        : '19:00',
      minutesBefore: typeof parsed.minutesBefore === 'number' && parsed.minutesBefore > 0
        ? parsed.minutesBefore
        : 60,
    };
  } catch {
    return DEFAULT_CLASS_REMINDER;
  }
}

export function setClassReminderPreference(pref: ClassReminderPreference): void {
  try {
    localStorage.setItem(CLASS_REMINDER_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

export function sendBrowserNotification(title: string, body: string): void {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    new Notification(title, {
      body,
      icon: '/assets/aistudio/Baruga-logo_90fad58b.png',
    });
  } catch {
    // ignore browser notification failures
  }
}

