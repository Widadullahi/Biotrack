import React, { useState } from 'react';
import { AlertTriangle, Minus, Plus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { SparePart, User } from '../types';

interface SparePartsViewProps {
  user: User;
  parts: SparePart[];
  onRefresh: () => void;
}

export const SparePartsView: React.FC<SparePartsViewProps> = ({ user, parts, onRefresh }) => {
  const [showAdd, setShowAdd] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canCreate = user.role === 'manager' || user.role === 'system_admin';
  const canAdjust = user.role === 'technician' || canCreate;

  const adjustStock = async (part: SparePart, delta: number) => {
    const nextQty = part.quantity_in_stock + delta;
    if (nextQty < 0) return;
    setBusyId(part.id);
    setError(null);
    try {
      await apiFetch(`/api/parts/${part.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity_in_stock: nextQty }),
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock update failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Biomedical Spare Parts Store ({parts.length})
          </h3>
          <p className="text-xs text-slate-500">
            Stock automatically decrements when spare parts are logged on resolved faults or completed work orders.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Part</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {parts.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-500">No spare parts recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Part Number</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Bin / Location</th>
                  <th className="py-3 px-4 text-right">Unit Cost</th>
                  <th className="py-3 px-4 text-right">Stock</th>
                  <th className="py-3 px-4 text-right">Reorder Level</th>
                  {canAdjust && <th className="py-3 px-4 text-right">Adjust</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {parts.map((p) => {
                  const isLow = p.quantity_in_stock <= p.reorder_level;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">{p.part_number}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">{p.name}</td>
                      <td className="py-3 px-4 text-slate-600">{p.location || '—'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        ${p.unit_cost.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className={isLow ? 'text-red-700 font-bold inline-flex items-center gap-1' : 'text-slate-900 font-semibold'}>
                          {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                          {p.quantity_in_stock}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {p.reorder_level}
                      </td>
                      {canAdjust && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyId === p.id || p.quantity_in_stock <= 0}
                              onClick={() => adjustStock(p, -1)}
                              className="p-1.5 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-40"
                              aria-label="Decrease stock"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => adjustStock(p, 1)}
                              className="p-1.5 border border-slate-200 rounded hover:bg-slate-100"
                              aria-label="Increase stock"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <AddSparePartModal
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            onRefresh();
          }}
        />
      )}
    </div>
  );
};

const AddSparePartModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [qty, setQty] = useState('5');
  const [reorder, setReorder] = useState('2');
  const [unitCost, setUnitCost] = useState('50');
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/parts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          part_number: partNumber,
          quantity_in_stock: Number(qty),
          reorder_level: Number(reorder),
          unit_cost: Number(unitCost),
          location: location || null,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save spare part.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">Add Spare Part</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Part Name *</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Part Number *</label>
            <input required value={partNumber} onChange={(e) => setPartNumber(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Qty</label>
              <input type="number" min={0} required value={qty} onChange={(e) => setQty(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reorder</label>
              <input type="number" min={0} required value={reorder} onChange={(e) => setReorder(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Unit $</label>
              <input type="number" min={0} step="0.01" required value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg" />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Bin Location</label>
            <input value={location} onChange={(e) => setLocation(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          {error && <div className="p-2.5 text-red-700 bg-red-50 border border-red-200 rounded-lg">{error}</div>}
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">
              {saving ? 'Saving...' : 'Save Part'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
