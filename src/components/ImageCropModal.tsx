import React, { useEffect, useRef, useState } from 'react';
import { Check, Minus, Move, Plus, RotateCcw, X } from 'lucide-react';
import { exportCroppedImage } from '../lib/imageUtils';

interface ImageCropModalProps {
  src: string;
  mode: 'avatar' | 'banner';
  shape?: 'circle' | 'rounded';
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

export function ImageCropModal({
  src,
  mode,
  shape = mode === 'avatar' ? 'circle' : 'rounded',
  title,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const frameW = mode === 'avatar' ? 248 : 320;
  const frameH = mode === 'avatar' ? 248 : 120;

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const baseScale = naturalSize
    ? Math.max(frameW / naturalSize.w, frameH / naturalSize.h)
    : 1;
  const scale = baseScale * zoom;
  const dispW = naturalSize ? naturalSize.w * scale : frameW;
  const dispH = naturalSize ? naturalSize.h * scale : frameH;
  const maxX = Math.max(0, (dispW - frameW) / 2);
  const maxY = Math.max(0, (dispH - frameH) / 2);

  const clampOffset = (x: number, y: number, curZoom = zoom) => {
    if (!naturalSize) return { x: 0, y: 0 };
    const s = Math.max(frameW / naturalSize.w, frameH / naturalSize.h) * curZoom;
    const mx = Math.max(0, (naturalSize.w * s - frameW) / 2);
    const my = Math.max(0, (naturalSize.h * s - frameH) / 2);
    return {
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    };
  };

  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, naturalSize?.w, naturalSize?.h]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setOffset(clampOffset(drag.origX + dx, drag.origY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError('');
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize) return;
    setExporting(true);
    setError('');
    try {
      const clampedX = Math.max(-maxX, Math.min(maxX, offset.x));
      const clampedY = Math.max(-maxY, Math.min(maxY, offset.y));
      const left = (frameW - dispW) / 2 + clampedX;
      const top = (frameH - dispH) / 2 + clampedY;
      const sx = Math.max(0, -left / scale);
      const sy = Math.max(0, -top / scale);
      const sw = Math.min(naturalSize.w - sx, frameW / scale);
      const sh = Math.min(naturalSize.h - sy, frameH / scale);
      const dataUrl = await exportCroppedImage({ img, sx, sy, sw, sh, mode });
      onConfirm(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memotong gambar.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">
              {title || (mode === 'avatar' ? 'Atur Foto & Potong' : 'Atur Banner & Potong')}
            </h2>
            <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2] flex items-center gap-1 mt-0.5">
              <Move className="w-3 h-3 shrink-0" />
              Geser gambar &amp; atur zoom sesuai area yang diinginkan.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup"
            className="p-1.5 rounded-lg text-[#69708A] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Crop viewport */}
        <div className="flex items-center justify-center py-2">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative overflow-hidden bg-[#0F121D] border-2 border-[#673A94]/60 shadow-inner select-none touch-none cursor-grab active:cursor-grabbing ${
              shape === 'circle' ? 'rounded-full' : 'rounded-xl'
            }`}
            style={{ width: `${frameW}px`, height: `${frameH}px` }}
          >
            <img
              ref={imgRef}
              src={src}
              alt="Pratinjau potong"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
              }}
              className="pointer-events-none absolute max-w-none"
              style={{
                width: `${dispW}px`,
                height: `${dispH}px`,
                left: `${(frameW - dispW) / 2 + offset.x}px`,
                top: `${(frameH - dispH) / 2 + offset.y}px`,
              }}
            />
            {/* Subtle rule-of-thirds guide */}
            <div className="pointer-events-none absolute inset-0 border border-white/25" />
          </div>
        </div>

        {/* Zoom controls */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#585E75] dark:text-[#9AA1BA]">
            <span>Zoom</span>
            <span className="font-mono tabular-nums">{Math.round(zoom * 100)}%</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.15).toFixed(2))))}
              aria-label="Perkecil"
              className="p-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-[#673A94] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
              aria-label="Perbesar"
              className="p-1.5 rounded-lg border border-[#DCE0EC] dark:border-[#2C3247] text-[#454B63] dark:text-[#C7CCE0] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {error && (
          <p className="text-xs font-medium text-[#C02652] dark:text-[#FF85A6]">{error}</p>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#585E75] dark:text-[#9AA1BA] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-2 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={exporting || !naturalSize}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pdti-gradient text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {exporting ? 'Mengunggah...' : 'Pakai Gambar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
