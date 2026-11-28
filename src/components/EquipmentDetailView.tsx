import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Edit3, Printer, QrCode, Wrench } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Equipment, EquipmentStatus, Location, MaintenancePlan, User } from '../types';
import { EquipmentStatusIndicator } from './StatusBadge';

interface EquipmentDetailViewProps {
  equipmentId: number;
  user: User;
  locations: Location[];
  onBack: () => void;
  onRefresh: () => void;
  onReportFault: (equipmentId: number) => void;
}

interface HistoryEvent {
  id: number;
  event_type: string;
  timestamp: string;
  actor_name: string | null;
  title: string;
  details: string | null;
  cost?: number | null;
  labour_hours?: number | null;
}

export const EquipmentDetailView: React.FC<EquipmentDetailViewProps> = ({
  equipmentId,
  user,
  locations,
  onBack,
  onRefresh,
  onReportFault,
}) => {
  const [tab, setTab] = useState<'overview' | 'history' | 'maintenance' | 'qr'>('overview');
  const [device, setDevice] = useState<Equipment | null>(null);
  const [history, setHistory] = useState<HistoryEvent[]>([]);
  const [plans, setPlans] = useState<MaintenancePlan[]>([]);
  const [qrData, setQrData] = useState<{ data_url: string; device_url: string; report_url: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState<EquipmentStatus>('Active');
  const [editLocationId, setEditLocationId] = useState<number>(1);
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canEdit = user.role === 'manager' || user.role === 'system_admin';

  const loadAll = async () => {
    try {
      const [eq, hist, qr] = await Promise.all([
        apiFetch<Equipment>(`/api/equipment/${equipmentId}`),
        apiFetch<HistoryEvent[]>(`/api/equipment/${equipmentId}/history`),
        apiFetch<{ data_url: string; device_url: string; report_url: string }>(`/api/equipment/${equipmentId}/qr`),
      ]);
      setDevice(eq);
      setEditStatus(eq.status);
      setEditLocationId(eq.location_id);
      setEditNotes(eq.notes || '');
      setHistory(hist);
      setQrData(qr);

      if (user.role !== 'clinical') {
        const allPlans = await apiFetch<MaintenancePlan[]>('/api/maintenance-plans');
        setPlans(allPlans.filter((p) => p.equipment_id === equipmentId));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load equipment details.');
    }
  };

  useEffect(() => {
    loadAll();
  }, [equipmentId]);

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/equipment/${equipmentId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          location_id: editLocationId,
          notes: editNotes || null,
        }),
      });
      setEditing(false);
      await loadAll();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update equipment.');
    } finally {
      setSaving(false);
    }
  };

  if (!device) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        {error || 'Loading device record...'}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Inventory</span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-xl font-semibold text-slate-900">{device.name}</h2>
            <span className="font-mono text-xs font-semibold text-slate-600">{device.asset_tag}</span>
            <EquipmentStatusIndicator status={device.status} />
          </div>
          <p className="text-xs text-slate-500">
            {device.manufacturer} {device.model} · SN: <span className="font-mono">{device.serial_number}</span> · {device.location_path}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{editing ? 'Cancel Edit' : 'Update Status / Move'}</span>
            </button>
          )}
          {user.role !== 'administrator' && device.status !== 'Decommissioned' && (
            <button
              type="button"
              onClick={() => onReportFault(device.id)}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Report Fault</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Edit Panel */}
      {editing && canEdit && (
        <form
          onSubmit={handleSaveChanges}
          className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs no-print"
        >
          <div>
            <label className="block font-medium text-slate-700 mb-1">Operational Status</label>
            <select
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as EquipmentStatus)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="Active">Active</option>
              <option value="Under Maintenance">Under Maintenance</option>
              <option value="Out of Service">Out of Service</option>
              <option value="Decommissioned">Decommissioned</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Assigned Location</label>
            <select
              value={editLocationId}
              onChange={(e) => setEditLocationId(Number(e.target.value))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.full_path || l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Notes</label>
            <input
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit no-print">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'history', label: `History (${history.length})` },
          ...(user.role !== 'clinical' ? [{ id: 'maintenance', label: `Maintenance Plans (${plans.length})` }] : []),
          { id: 'qr', label: 'QR Code Label' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'overview' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
          <div>
            <p className="text-slate-500">Category</p>
            <p className="mt-1 font-semibold text-slate-900">{device.category}</p>
          </div>
          <div>
            <p className="text-slate-500">Criticality</p>
            <p className="mt-1 font-semibold text-slate-900 capitalize">{device.criticality}</p>
          </div>
          <div>
            <p className="text-slate-500">Supplier</p>
            <p className="mt-1 font-semibold text-slate-900">{device.supplier || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500">Purchase Date</p>
            <p className="mt-1 font-mono text-slate-900 tabular-nums">{device.purchase_date || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500">Purchase Cost</p>
            <p className="mt-1 font-mono text-slate-900 tabular-nums">
              {device.purchase_cost != null ? `$${device.purchase_cost.toLocaleString()}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Warranty Expiry</p>
            <p className="mt-1 font-mono text-slate-900 tabular-nums">{device.warranty_expiry || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500">Expected Lifespan</p>
            <p className="mt-1 font-mono text-slate-900 tabular-nums">
              {device.expected_life_years ? `${device.expected_life_years} years` : '—'}
            </p>
          </div>
          <div className="sm:col-span-2">
            <p className="text-slate-500">Technical Notes</p>
            <p className="mt-1 text-slate-800">{device.notes || 'No technical notes recorded.'}</p>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {history.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No lifecycle history recorded yet.</p>
          ) : (
            history.map((ev, idx) => (
              <div key={`${ev.event_type}-${ev.id}-${idx}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{ev.title}</span>
                    {ev.actor_name && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{ev.actor_name}</span>
                      </>
                    )}
                  </div>
                  {ev.details && <p className="mt-1 text-slate-600">{ev.details}</p>}
                </div>
                <div className="text-right font-mono text-slate-500 tabular-nums shrink-0">
                  {new Date(ev.timestamp).toLocaleString()}
                  {ev.cost != null && ev.cost > 0 && (
                    <div className="text-[11px] text-slate-700 font-semibold">Cost: ${ev.cost}</div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'maintenance' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {plans.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              No preventive maintenance or calibration plans configured for this device.
            </p>
          ) : (
            plans.map((p) => (
              <div key={p.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="flex items-center gap-2 font-semibold text-slate-900 capitalize">
                    <Calendar className="w-3.5 h-3.5 text-teal-700" />
                    <span>{p.type} Schedule</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono">Every {p.frequency_days} days</span>
                  </div>
                  <p className="mt-1 text-slate-600">
                    Assignee: {p.default_assignee_name || 'Unassigned'} {p.notes ? `· ${p.notes}` : ''}
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-slate-900 font-semibold">Next Due: {p.next_due_date}</div>
                  <div className="text-[11px] text-slate-500">{p.active ? 'Active' : 'Paused'}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'qr' && qrData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row items-center gap-8">
          <div className="border-2 border-slate-900 rounded-xl p-4 bg-white text-center w-64">
            <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              BioTrack Hospital Asset
            </div>
            <img
              src={qrData.data_url}
              alt={`QR Code for ${device.asset_tag}`}
              className="w-44 h-44 mx-auto my-2"
            />
            <div className="font-mono text-sm font-bold text-slate-900">{device.asset_tag}</div>
            <div className="text-xs font-medium text-slate-700 truncate">{device.name}</div>
            <div className="text-[11px] text-slate-500 truncate">{device.location_name}</div>
          </div>

          <div className="space-y-3 text-xs max-w-md no-print">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <QrCode className="w-4 h-4 text-teal-700" />
              <span>Printable Equipment Identification Label</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Affix this durable label to the device chassis. Scanning it opens the live device record and one-tap fault reporting form.
            </p>
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 break-all">
              {qrData.device_url}
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Print Equipment Label</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
