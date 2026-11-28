import React, { useEffect, useState } from 'react';
import { AlertOctagon, AlertTriangle, Camera, Send, WifiOff, X } from 'lucide-react';
import { apiFetch, saveOfflineFaultDraft } from '../lib/api';
import { useOnlineStatus } from '../lib/usePWAInstall';
import type { Equipment, FaultReport, FaultSeverity } from '../types';
import { SeverityIndicator } from './StatusBadge';

interface OpenFaultSummary {
  id: number;
  severity: FaultSeverity;
  status: string;
  description: string;
  reported_at: string;
  reporter_name: string;
}

interface QuickFaultModalProps {
  equipmentList: Equipment[];
  initialEquipmentId?: number | null;
  onClose: () => void;
  onSubmitted: (fault?: FaultReport) => void;
  onOpenExistingFault?: (faultId: number) => void;
}

export const QuickFaultModal: React.FC<QuickFaultModalProps> = ({
  equipmentList,
  initialEquipmentId,
  onClose,
  onSubmitted,
  onOpenExistingFault,
}) => {
  const isOnline = useOnlineStatus();
  const activeDevices = equipmentList.filter((e) => e.status !== 'Decommissioned');
  const [equipmentId, setEquipmentId] = useState<number>(
    initialEquipmentId || activeDevices[0]?.id || 0
  );
  const [severity, setSeverity] = useState<FaultSeverity>('High');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [openFaults, setOpenFaults] = useState<OpenFaultSummary[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!equipmentId || !isOnline) {
      setOpenFaults([]);
      return;
    }
    apiFetch<OpenFaultSummary[]>(`/api/equipment/${equipmentId}/open-faults`)
      .then(setOpenFaults)
      .catch(() => setOpenFaults([]));
  }, [equipmentId, isOnline]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > 2 * 1024 * 1024) {
      setError('Photo must be 2MB or smaller.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>('/api/uploads/fault-photo', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      setPhotoUrl(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!equipmentId) {
      setError('Please select a device.');
      return;
    }

    const selectedDevice = activeDevices.find((d) => d.id === equipmentId);

    if (!isOnline) {
      saveOfflineFaultDraft({
        localId: `draft-${Date.now()}`,
        equipment_id: equipmentId,
        equipment_label: selectedDevice ? `${selectedDevice.asset_tag} — ${selectedDevice.name}` : `Device #${equipmentId}`,
        severity,
        description,
        created_at: new Date().toISOString(),
      });
      onSubmitted();
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<FaultReport>('/api/faults', {
        method: 'POST',
        body: JSON.stringify({
          equipment_id: equipmentId,
          severity,
          description,
          photo_url: photoUrl,
        }),
      });
      onSubmitted(created);
    } catch (err) {
      if (!navigator.onLine) {
        saveOfflineFaultDraft({
          localId: `draft-${Date.now()}`,
          equipment_id: equipmentId,
          equipment_label: selectedDevice ? `${selectedDevice.asset_tag} — ${selectedDevice.name}` : `Device #${equipmentId}`,
          severity,
          description,
          created_at: new Date().toISOString(),
        });
        onSubmitted();
      } else {
        setError(err instanceof Error ? err.message : 'Failed to submit fault report.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 my-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Report Equipment Fault
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Fast clinical intake — reaches Biomedical Engineering immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isOnline && (
          <div className="mt-4 p-3 rounded-lg border border-amber-200 bg-amber-50 flex items-start gap-2.5 text-xs text-amber-800">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              You are currently offline. This report will be queued locally as a pending draft and submitted automatically when connectivity returns.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Biomedical Device
            </label>
            <select
              value={equipmentId}
              onChange={(e) => setEquipmentId(Number(e.target.value))}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              required
            >
              {activeDevices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.asset_tag} — {d.name} ({d.location_name})
                </option>
              ))}
            </select>
          </div>

          {/* Duplicate Fault Warning (FR-310) */}
          {openFaults.length > 0 && (
            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Existing open fault detected on this device</span>
              </div>
              {openFaults.map((of) => (
                <div key={of.id} className="text-xs text-amber-900 bg-white border border-amber-200 rounded-md p-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <SeverityIndicator severity={of.severity} />
                      <span className="text-slate-400">·</span>
                      <span className="font-medium text-slate-700">{of.status}</span>
                    </div>
                    <p className="mt-1 text-slate-700 truncate">{of.description}</p>
                  </div>
                  {onOpenExistingFault && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenExistingFault(of.id);
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 border border-teal-200 rounded-md whitespace-nowrap shrink-0"
                    >
                      Comment Instead
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Severity Level
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['Critical', 'High', 'Medium', 'Low'] as FaultSeverity[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSeverity(lvl)}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    severity === lvl
                      ? lvl === 'Critical'
                        ? 'border-red-600 bg-red-50 text-red-800'
                        : 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            {severity === 'Critical' && (
              <p className="mt-2 text-xs text-red-700 flex items-center gap-1.5 font-medium">
                <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                <span>Marks equipment Out of Service immediately &amp; starts 15-min escalation timer.</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              What is wrong?
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the symptom, alarm code, or safety issue..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {isOnline && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Optional Photo Attachment (max 2MB)
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                  <Camera className="w-4 h-4 text-slate-500" />
                  <span>{uploadingPhoto ? 'Uploading...' : photoUrl ? 'Replace Photo' : 'Attach Photo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
                {photoUrl && (
                  <img
                    src={photoUrl}
                    alt="Fault preview"
                    className="w-12 h-12 rounded-md object-cover border border-slate-200"
                  />
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || uploadingPhoto}
              className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg flex items-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Submitting...' : isOnline ? 'Submit Fault Report' : 'Save Offline Draft'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
