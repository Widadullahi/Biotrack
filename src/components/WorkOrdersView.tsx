import React, { useState } from 'react';
import { CheckCircle2, Download, Play, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Equipment, SparePart, User, WorkOrder, WorkOrderType } from '../types';
import { FaultStatusIndicator } from './StatusBadge';

interface WorkOrdersViewProps {
  user: User;
  workOrders: WorkOrder[];
  equipment: Equipment[];
  technicians: User[];
  spareParts: SparePart[];
  onRefresh: () => void;
}

export const WorkOrdersView: React.FC<WorkOrdersViewProps> = ({
  user,
  workOrders,
  equipment,
  technicians,
  spareParts,
  onRefresh,
}) => {
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [completingWO, setCompletingWO] = useState<WorkOrder | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [findings, setFindings] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [labourHours, setLabourHours] = useState('1.5');
  const [cost, setCost] = useState('');
  const [partsUsed, setPartsUsed] = useState<Array<{ spare_part_id: number; quantity_used: number }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canCreate = user.role === 'manager' || user.role === 'system_admin';
  const canExecute = user.role === 'technician' || user.role === 'manager' || user.role === 'system_admin';

  const filtered = workOrders.filter((w) => {
    if (statusFilter && w.status !== statusFilter) return false;
    if (typeFilter && w.type !== typeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${w.id} ${w.equipment_name} ${w.asset_tag} ${w.location_path || ''} ${w.assignee_name || ''} ${w.type} ${w.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const exportCSV = () => {
    const headers = ['WO ID', 'Equipment Name', 'Asset Tag', 'Location', 'Type', 'Status', 'Assignee', 'Scheduled Date', 'Action Taken', 'Cost'];
    const rows = filtered.map((w) => [
      w.id,
      `"${(w.equipment_name || '').replace(/"/g, '""')}"`,
      `"${(w.asset_tag || '').replace(/"/g, '""')}"`,
      `"${(w.location_path || '').replace(/"/g, '""')}"`,
      w.type,
      w.status,
      `"${(w.assignee_name || '').replace(/"/g, '""')}"`,
      w.scheduled_date,
      `"${(w.action_taken || '').replace(/"/g, '""')}"`,
      w.cost ?? 0,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `biotrack_work_orders_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleStart = async (wo: WorkOrder) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/work-orders/${wo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'In Progress',
          assigned_to: wo.assigned_to ?? user.id,
        }),
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start work order.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingWO) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/work-orders/${completingWO.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          findings,
          action_taken: actionTaken,
          labour_hours: Number(labourHours) || 1,
          cost: cost ? Number(cost) : undefined,
          parts_used: partsUsed,
        }),
      });
      setCompletingWO(null);
      setFindings('');
      setActionTaken('');
      setCost('');
      setPartsUsed([]);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete work order.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search work orders by equipment, asset tag, ID, or assignee..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={exportCSV}
              className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              <span>Export CSV</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Work Order</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Statuses</option>
            <option value="Open">Open</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Types</option>
            <option value="corrective">Corrective</option>
            <option value="preventive">Preventive</option>
            <option value="calibration">Calibration</option>
            <option value="safety">Safety Inspection</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-500">No work orders match the active filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">WO #</th>
                  <th className="py-3 px-4">Equipment</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assignee</th>
                  <th className="py-3 px-4">Scheduled</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((wo) => {
                  const isOverdue =
                    (wo.status === 'Open' || wo.status === 'In Progress') &&
                    wo.scheduled_date < new Date().toISOString().slice(0, 10);
                  return (
                    <tr key={wo.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">#{wo.id}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{wo.equipment_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {wo.asset_tag} · {wo.location_path}
                        </div>
                        {wo.action_taken && (
                          <p className="mt-1 text-[11px] text-slate-600">{wo.action_taken}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 capitalize text-slate-700">{wo.type}</td>
                      <td className="py-3 px-4">
                        <FaultStatusIndicator status={wo.status} />
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {wo.assignee_name || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className={`py-3 px-4 font-mono tabular-nums ${isOverdue ? 'text-red-700 font-semibold' : 'text-slate-600'}`}>
                        {wo.scheduled_date}
                        {isOverdue ? ' (Overdue)' : ''}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canExecute && wo.status === 'Open' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleStart(wo)}
                            className="px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-50 rounded-md inline-flex items-center gap-1 mr-1"
                          >
                            <Play className="w-3 h-3" />
                            <span>Start</span>
                          </button>
                        )}
                        {canExecute && (wo.status === 'Open' || wo.status === 'In Progress') && (
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setCompletingWO(wo);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 rounded-md inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Complete</span>
                          </button>
                        )}
                        {wo.status === 'Completed' && wo.cost != null && (
                          <span className="font-mono tabular-nums text-slate-600">
                            ${wo.cost.toFixed(2)} · {wo.labour_hours ?? 0}h
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Complete Work Order Modal */}
      {completingWO && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Complete Work Order #{completingWO.id} ({completingWO.asset_tag})
              </h3>
              <button type="button" onClick={() => setCompletingWO(null)} className="p-1.5 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCompleteSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Findings *</label>
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Action Taken *</label>
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  value={actionTaken}
                  onChange={(e) => setActionTaken(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Labour Hours</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    value={labourHours}
                    onChange={(e) => setLabourHours(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Total Cost (USD)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    placeholder="Auto from parts if blank"
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {spareParts.length > 0 && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Spare Parts Used</label>
                  <select
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      if (!pid) return;
                      if (!partsUsed.some((p) => p.spare_part_id === pid)) {
                        setPartsUsed([...partsUsed, { spare_part_id: pid, quantity_used: 1 }]);
                      }
                      e.target.value = '';
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">+ Attach spare part...</option>
                    {spareParts
                      .filter((sp) => sp.quantity_in_stock > 0)
                      .map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name} ({sp.quantity_in_stock} avail)
                        </option>
                      ))}
                  </select>
                  {partsUsed.map((pu) => {
                    const part = spareParts.find((p) => p.id === pu.spare_part_id);
                    return (
                      <div key={pu.spare_part_id} className="mt-2 flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded border border-slate-200">
                        <span>{part?.name}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={part?.quantity_in_stock || 1}
                            value={pu.quantity_used}
                            onChange={(e) =>
                              setPartsUsed(
                                partsUsed.map((x) =>
                                  x.spare_part_id === pu.spare_part_id
                                    ? { ...x, quantity_used: Math.max(1, Number(e.target.value)) }
                                    : x
                                )
                              )
                            }
                            className="w-16 px-2 py-1 font-mono border border-slate-300 rounded bg-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setPartsUsed(partsUsed.filter((x) => x.spare_part_id !== pu.spare_part_id))
                            }
                            className="text-red-600"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCompletingWO(null)}
                  className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg"
                >
                  {busy ? 'Completing...' : 'Submit & Complete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCreateModal && (
        <CreateWorkOrderModal
          equipment={equipment.filter((e) => e.status !== 'Decommissioned')}
          technicians={technicians}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => {
            setShowCreateModal(false);
            onRefresh();
          }}
        />
      )}
    </div>
  );
};

const CreateWorkOrderModal: React.FC<{
  equipment: Equipment[];
  technicians: User[];
  onClose: () => void;
  onCreated: () => void;
}> = ({ equipment, technicians, onClose, onCreated }) => {
  const [equipmentId, setEquipmentId] = useState(equipment[0]?.id || 0);
  const [type, setType] = useState<WorkOrderType>('preventive');
  const [assignedTo, setAssignedTo] = useState<number | ''>(technicians[0]?.id || '');
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          equipment_id: equipmentId,
          type,
          assigned_to: assignedTo ? Number(assignedTo) : null,
          scheduled_date: scheduledDate,
        }),
      });
      onCreated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">Create Work Order</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Device</label>
            <select
              value={equipmentId}
              onChange={(e) => setEquipmentId(Number(e.target.value))}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {equipment.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.asset_tag} — {e.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Type</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as WorkOrderType)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="corrective">Corrective</option>
              <option value="preventive">Preventive</option>
              <option value="calibration">Calibration</option>
              <option value="safety">Safety Inspection</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Assign Technician</label>
            <select
              value={assignedTo}
              onChange={(e) => setAssignedTo(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Unassigned</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Scheduled Date</label>
            <input
              type="date"
              required
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg"
            >
              {saving ? 'Creating...' : 'Create Work Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
