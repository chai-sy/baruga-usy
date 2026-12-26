import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let msg = error.message || 'Terjadi kendala tak terduga.';
    try {
      const parsed = JSON.parse(msg);
      if (parsed && parsed.error) {
        msg = String(parsed.error);
      }
    } catch {
      // plain text error
    }
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const isQuota = this.state.message.toLowerCase().includes('quota exceeded');
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F6F7FA] dark:bg-[#0C0E17] text-[#111322] dark:text-[#F1F3FA]">
        <div className="w-full max-w-md bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-6 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-full bg-[#C62C90]/10 dark:bg-[#C62C90]/20 flex items-center justify-center text-[#C62C90] dark:text-[#F095CE]">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold tracking-tight">
              {isQuota ? 'Kuota Harian Gratis Tercapai' : 'Ada Kendala pada Aplikasi'}
            </h1>
            <p className="text-sm text-[#585E75] dark:text-[#A4AAC2] leading-relaxed">
              {isQuota
                ? 'Batas baca/tulis gratis harian database telah tercapai. Kuota akan kembali penuh besok (pukul 00:00 waktu Pasifik).'
                : this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white rounded-xl bg-pdti-gradient hover:opacity-95 transition-opacity cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Muat Ulang
          </button>
        </div>
      </div>
    );
  }
}
