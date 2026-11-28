import React, { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Equipment } from '../types';

interface QRScannerModalProps {
  onClose: () => void;
  onSelectAsset: (equipment: Equipment, mode: 'view' | 'report') => void;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({ onClose, onSelectAsset }) => {
  const [tagInput, setTagInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported] = useState(
    typeof window !== 'undefined' && 'BarcodeDetector' in window && Boolean(navigator.mediaDevices?.getUserMedia)
  );
  const [actionMode, setActionMode] = useState<'report' | 'view'>('report');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const lookupByTag = async (rawValue: string) => {
    setError(null);
    let tag = rawValue.trim();
    // Extract asset tag if QR contains full URL like https://.../equipment/BIO-MON-002
    const match = /\/(?:equipment|report)\/([^/?#]+)/i.exec(tag);
    if (match) {
      tag = decodeURIComponent(match[1]);
    }
    if (!tag) return;
    try {
      const eq = await apiFetch<Equipment>(`/api/equipment/by-tag/${encodeURIComponent(tag)}`);
      stopCamera();
      onSelectAsset(eq, actionMode);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Asset tag "${tag}" not found.`);
    }
  };

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const Detector = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      const detector = new Detector({ formats: ['qr_code'] });

      const scanFrame = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes.length > 0 && codes[0].rawValue) {
            await lookupByTag(codes[0].rawValue);
            return;
          }
        } catch {
          // continue scanning
        }
        if (streamRef.current) {
          requestAnimationFrame(scanFrame);
        }
      };
      requestAnimationFrame(scanFrame);
    } catch {
      setError('Camera permission denied or unavailable. Enter the asset tag manually below.');
      stopCamera();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-900">
            <QrCode className="w-5 h-5 text-teal-700" />
            <h3 className="font-display text-lg font-semibold">Scan Device QR Label</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActionMode('report')}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              actionMode === 'report' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Open Fault Form
          </button>
          <button
            type="button"
            onClick={() => setActionMode('view')}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              actionMode === 'view' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Open Device Record
          </button>
        </div>

        {cameraSupported && (
          <div className="mt-4">
            {cameraActive ? (
              <div className="relative rounded-lg overflow-hidden bg-slate-900 aspect-video">
                <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
                <button
                  type="button"
                  onClick={stopCamera}
                  className="absolute bottom-3 right-3 px-3 py-1.5 bg-slate-900/80 text-white text-xs font-medium rounded-md"
                >
                  Stop Camera
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={startCamera}
                className="w-full py-3 px-4 border border-dashed border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4 text-teal-700" />
                <span>Start Device Camera Scanner</span>
              </button>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            lookupByTag(tagInput);
          }}
          className="mt-4 space-y-3"
        >
          <label className="block text-xs font-medium text-slate-700">
            Or enter Asset Tag / Scanned URL
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="e.g. BIO-MON-002"
                className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              Open
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
            {error}
          </div>
        )}
      </div>
    </div>
  );
};
