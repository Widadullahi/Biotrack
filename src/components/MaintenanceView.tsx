import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Layers, Plus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Equipment, MaintenancePlan, MaintenanceType, User } from '../types';

interface MaintenanceViewProps {
  user: User;
  plans: MaintenancePlan[];
  equipment: Equipment[];
  technicians: User[];
  onRefresh: () => void;
}

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  user,
  plans,
  equipment,
  technicians,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'plans' | 'calendar' | 'bulk'>('plans');
  const [calendarScope, setCalendarScope] = useState<'month' | 'week'>('month');
  const [showAddModal, setShowAddModal] = useState(false);

  const canManage = user.role === 'manager' || user.role === 'system_admin';
  const today = new Date().toISOString().slice(0, 10);

  const overduePlans = plans.filter((p) => p.active && p.next_due_date < today);

  // Calendar items
  const calendarDays = useMemo(() => {
    const now = new Date();
    if (calendarScope === 'week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d.toISOString().slice(0, 10);
      });
    }
    const year = now.getFullYear();
    const month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const d = new Date(Date.UTC(year, month, i + 1));
      return d.toISOString().slice(0, 10);
    });
  }, [calendarScope]);

  const toggleActive = async (plan: MaintenancePlan) => {
    await apiFetch(`/api/maintenance-plans/${plan.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !plan.active }),
    });
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'plans' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Plans &amp; Overdue ({overduePlans.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('calendar')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'calendar' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Calendar View
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setTab('bulk')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === 'bulk' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Bulk Apply Template
            </button>
          )}
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Maintenance Plan</span>
          </button>
        )}
      </div>

      {tab === 'plans' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {plans.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-500">
              No maintenance plans configured yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Equipment</th>
                    <th className="py-3 px-4">Plan Type</th>
                    <th className="py-3 px-4">Frequency</th>
                    <th className="py-3 px-4">Default Assignee</th>
                    <th className="py-3 px-4">Next Due</th>
                    <th className="py-3 px-4 text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {plans.map((p) => {
                    const isOverdue = p.active && p.next_due_date < today;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{p.equipment_name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {p.asset_tag} · {p.location_path}
                          </div>
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-700">{p.type}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          Every {p.frequency_days}d
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {p.default_assignee_name || 'Unassigned'}
                        </td>
                        <td
                          className={`py-3 px-4 font-mono tabular-nums ${
                            isOverdue ? 'text-red-700 font-semibold' : 'text-slate-700'
                          }`}
                        >
                          {p.next_due_date} {isOverdue ? '· Overdue' : ''}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canManage ? (
                            <button
                              type="button"
                              onClick={() => toggleActive(p)}
                              className={`text-xs font-semibold ${
                                p.active ? 'text-emerald-700 hover:underline' : 'text-slate-400 hover:underline'
                              }`}
                            >
                              {p.active ? 'Active' : 'Paused'}
                            </button>
                          ) : (
                            <span className={p.active ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                              {p.active ? 'Active' : 'Paused'}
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
      )}

      {tab === 'calendar' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarIcon className="w-4 h-4 text-teal-700" />
              <span>
                {calendarScope === 'month'
                  ? new Date().toLocaleString('default', { month: 'long', year: 'numeric' })
                  : 'Current Week Schedule'}
              </span>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setCalendarScope('month')}
                className={`px-3 py-1 text-xs font-semibold rounded-md ${
                  calendarScope === 'month' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => setCalendarScope('week')}
                className={`px-3 py-1 text-xs font-semibold rounded-md ${
                  calendarScope === 'week' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Week
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
            {calendarDays.map((day) => {
              const items = plans.filter((p) => p.active && p.next_due_date === day);
              const isToday = day === today;
              return (
                <div
                  key={day}
                  className={`min-h-[96px] p-2.5 rounded-lg border text-xs ${
                    isToday ? 'border-teal-600 bg-teal-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                    {day.slice(5)}
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {items.map((it) => (
                      <div
                        key={it.id}
                        className="p-1.5 rounded bg-slate-100 text-[11px] leading-tight text-slate-800"
                      >
                        <div className="font-mono font-semibold">{it.asset_tag}</div>
                        <div className="capitalize text-slate-600">{it.type}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'bulk' && canManage && (
        <BulkTemplatePanel
          equipment={equipment.filter((e) => e.status !== 'Decommissioned')}
          technicians={technicians}
          onCreated={() => {
            setTab('plans');
            onRefresh();
          }}
        />
      )}

      {showAddModal && (
        <CreatePlanModal
          equipment={equipment.filter((e) => e.status !== 'Decommissioned')}
          technicians={technicians}
          onClose={() => setShowAddModal(false)}
          onCreated={() => {
            setShowAddModal(false);
            onRefresh();
          }}
        />
      )}
    </div>
  );
};

const CreatePlanModal: React.FC<{
  equipment: Equipment[];
  technicians: User[];
  onClose: () => void;
  onCreated: () => void;
}> = ({ equipment, technicians, onClose, onCreated }) => {
  const [equipmentId, setEquipmentId] = useState(equipment[0]?.id || 0);
  const [type, setType] = useState<MaintenanceType>('preventive');
  const [frequencyDays, setFrequencyDays] = useState('90');
  const [nextDueDate, setNextDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [assigneeId, setAssigneeId] = useState<number | ''>(technicians[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/maintenance-plans', {
        method: 'POST',
        body: JSON.stringify({
          equipment_id: equipmentId,
          type,
          frequency_days: Number(frequencyDays),
          next_due_date: nextDueDate,
          default_assignee_id: assigneeId ? Number(assigneeId) : null,
          notes: notes || null,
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
          <h3 className="font-display text-base font-semibold text-slate-900">Create Maintenance Plan</h3>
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as MaintenanceType)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="preventive">Preventive</option>
                <option value="calibration">Calibration</option>
                <option value="safety">Safety Inspection</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Frequency (Days)</label>
              <input
                type="number"
                min={1}
                required
                value={frequencyDays}
                onChange={(e) => setFrequencyDays(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">First Due Date</label>
            <input
              type="date"
              required
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Default Technician</label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value ? Number(e.target.value) : '')}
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
            <label className="block font-medium text-slate-700 mb-1">Checklist / Notes</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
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
              {saving ? 'Saving...' : 'Save Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const BulkTemplatePanel: React.FC<{
  equipment: Equipment[];
  technicians: User[];
  onCreated: () => void;
}> = ({ equipment, technicians, onCreated }) => {
  const categories = Array.from(new Set(equipment.map((e) => e.category))).sort();
  const [category, setCategory] = useState(categories[0] || '');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [type, setType] = useState<MaintenanceType>('preventive');
  const [frequencyDays, setFrequencyDays] = useState('90');
  const [nextDueDate, setNextDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [assigneeId, setAssigneeId] = useState<number | ''>(technicians[0]?.id || '');
  const [saving, setSaving] = useState(false);

  const matchingDevices = equipment.filter((e) => !category || e.category === category);

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      await apiFetch('/api/maintenance-plans/bulk', {
        method: 'POST',
        body: JSON.stringify({
          equipment_ids: selectedIds,
          type,
          frequency_days: Number(frequencyDays),
          next_due_date: nextDueDate,
          default_assignee_id: assigneeId ? Number(assigneeId) : null,
        }),
      });
      onCreated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleBulkSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Layers className="w-4 h-4 text-teal-700" />
        <span>Bulk Apply Maintenance Template by Category</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label className="block font-medium text-slate-700 mb-1">Filter Category</label>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setSelectedIds([]);
            }}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Plan Type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as MaintenanceType)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
          >
            <option value="preventive">Preventive</option>
            <option value="calibration">Calibration</option>
            <option value="safety">Safety Inspection</option>
          </select>
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">Frequency (Days)</label>
          <input
            type="number"
            min={1}
            value={frequencyDays}
            onChange={(e) => setFrequencyDays(e.target.value)}
            className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block font-medium text-slate-700 mb-1">First Due Date</label>
          <input
            type="date"
            value={nextDueDate}
            onChange={(e) => setNextDueDate(e.target.value)}
            className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="font-medium text-slate-700">Select Devices ({selectedIds.length} selected)</span>
          <button
            type="button"
            onClick={() => setSelectedIds(matchingDevices.map((d) => d.id))}
            className="text-teal-700 font-semibold hover:underline"
          >
            Select All Matching
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto border border-slate-200 rounded-lg p-3">
          {matchingDevices.map((d) => (
            <label key={d.id} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedIds.includes(d.id)}
                onChange={(e) =>
                  setSelectedIds(
                    e.target.checked
                      ? [...selectedIds, d.id]
                      : selectedIds.filter((id) => id !== d.id)
                  )
                }
                className="rounded border-slate-300 text-teal-700"
              />
              <span className="truncate">
                <strong className="font-mono">{d.asset_tag}</strong> · {d.name}
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="w-64">
          <label className="block font-medium text-slate-700 mb-1">Default Technician</label>
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value ? Number(e.target.value) : '')}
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

        <button
          type="submit"
          disabled={saving || selectedIds.length === 0}
          className="px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-semibold rounded-lg"
        >
          {saving ? 'Applying...' : `Create ${selectedIds.length} Plans`}
        </button>
      </div>
    </form>
  );
};
