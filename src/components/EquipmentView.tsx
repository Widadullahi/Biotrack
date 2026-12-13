import React, { useMemo, useState } from 'react';
import { Plus, QrCode, Search, Upload, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Equipment, EquipmentCriticality, EquipmentStatus, Location, User } from '../types';
import { EquipmentStatusIndicator } from './StatusBadge';

interface EquipmentViewProps {
  user: User;
  equipment: Equipment[];
  locations: Location[];
  onRefresh: () => void;
  onSelectEquipment: (id: number) => void;
  onQuickReportForDevice: (equipmentId: number) => void;
}

export const EquipmentView: React.FC<EquipmentViewProps> = ({
  user,
  equipment,
  locations,
  onRefresh,
  onSelectEquipment,
  onQuickReportForDevice,
}) => {
  const canEdit = ['manager', 'system_admin', 'administrator', 'lead_nurse', 'technician'].includes(user.role);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [criticalityFilter, setCriticalityFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [warrantyFilter, setWarrantyFilter] = useState('');
  const [includeDecommissioned, setIncludeDecommissioned] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  const categories = useMemo(
    () => Array.from(new Set(equipment.map((e) => e.category))).sort(),
    [equipment]
  );

  const filtered = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in30 = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const q = search.trim().toLowerCase();

    return equipment.filter((e) => {
      if (!includeDecommissioned && statusFilter !== 'Decommissioned' && e.status === 'Decommissioned') return false;
      if (statusFilter && e.status !== statusFilter) return false;
      if (categoryFilter && e.category !== categoryFilter) return false;
      if (criticalityFilter && e.criticality !== criticalityFilter) return false;
      if (locationFilter && String(e.location_id) !== locationFilter) return false;
      if (warrantyFilter === 'expiring') {
        if (!e.warranty_expiry || e.warranty_expiry < today || e.warranty_expiry > in30) return false;
      } else if (warrantyFilter === 'expired') {
        if (!e.warranty_expiry || e.warranty_expiry >= today) return false;
      }
      if (q) {
        const hay = `${e.asset_tag} ${e.name} ${e.serial_number} ${e.manufacturer} ${e.model} ${e.location_path || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    equipment,
    search,
    statusFilter,
    categoryFilter,
    criticalityFilter,
    locationFilter,
    warrantyFilter,
    includeDecommissioned,
  ]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by device name, asset tag, serial number, or ward..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Insert Procured Device</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Under Maintenance">Under Maintenance</option>
            <option value="Out of Service">Out of Service</option>
            <option value="Decommissioned">Decommissioned</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 max-w-[220px]"
          >
            <option value="">All Locations</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.full_path || loc.name}
              </option>
            ))}
          </select>

          <select
            value={criticalityFilter}
            onChange={(e) => setCriticalityFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="">All Criticalities</option>
            <option value="high">High Criticality</option>
            <option value="medium">Medium Criticality</option>
            <option value="low">Low Criticality</option>
          </select>

          <select
            value={warrantyFilter}
            onChange={(e) => setWarrantyFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="">All Warranties</option>
            <option value="expiring">Expiring in 30 Days</option>
            <option value="expired">Warranty Expired</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 ml-auto cursor-pointer">
            <input
              type="checkbox"
              checked={includeDecommissioned}
              onChange={(e) => setIncludeDecommissioned(e.target.checked)}
              className="rounded border-slate-300 text-teal-700"
            />
            <span>Show Decommissioned</span>
          </label>
        </div>
      </div>

      {/* Equipment Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600">No biomedical equipment matches the active filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Asset Tag</th>
                  <th className="py-3 px-4">Equipment &amp; Model</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Criticality</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Warranty</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onSelectEquipment(item.id)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {item.asset_tag}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {item.manufacturer} {item.model} · <span className="font-mono">{item.serial_number}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{item.location_path || item.location_name}</td>
                    <td className="py-3 px-4 capitalize text-slate-700">{item.criticality}</td>
                    <td className="py-3 px-4">
                      <EquipmentStatusIndicator status={item.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.warranty_expiry || '—'}
                    </td>
                    <td
                      className="py-3 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectEquipment(item.id)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5 text-slate-500" />
                          <span>Details</span>
                        </button>
                        {user.role !== 'administrator' && item.status !== 'Decommissioned' && (
                          <button
                            type="button"
                            onClick={() => onQuickReportForDevice(item.id)}
                            className="px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-md"
                          >
                            Report Fault
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddModal && (
        <AddEquipmentModal
          locations={locations}
          onClose={() => setShowAddModal(false)}
          onSaved={() => {
            setShowAddModal(false);
            onRefresh();
          }}
        />
      )}

      {showImportModal && (
        <CSVImportModal
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            onRefresh();
          }}
        />
      )}
    </div>
  );
};

const AddEquipmentModal: React.FC<{
  locations: Location[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ locations, onClose, onSaved }) => {
  const [assetTag, setAssetTag] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Patient Monitoring');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [supplier, setSupplier] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [warrantyExpiry, setWarrantyExpiry] = useState('');
  const [expectedLife, setExpectedLife] = useState('8');
  const [criticality, setCriticality] = useState<EquipmentCriticality>('high');
  const [status, setStatus] = useState<EquipmentStatus>('Active');
  const [locationId, setLocationId] = useState<number>(locations[0]?.id || 1);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch('/api/equipment', {
        method: 'POST',
        body: JSON.stringify({
          asset_tag: assetTag,
          name,
          category,
          manufacturer,
          model,
          serial_number: serialNumber,
          supplier: supplier || null,
          purchase_date: purchaseDate || null,
          purchase_cost: purchaseCost ? Number(purchaseCost) : null,
          warranty_expiry: warrantyExpiry || null,
          expected_life_years: expectedLife ? Number(expectedLife) : null,
          criticality,
          status,
          location_id: locationId,
          notes: notes || null,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save equipment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl p-6 my-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h3 className="font-display text-lg font-semibold text-slate-900">
            Register Procured Device / Biomedical Equipment
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Unique Asset Tag *</label>
            <input
              required
              value={assetTag}
              onChange={(e) => setAssetTag(e.target.value)}
              placeholder="BIO-MON-015"
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Device Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Multiparameter Patient Monitor"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Category *</label>
            <input
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Location *</label>
            <select
              value={locationId}
              onChange={(e) => setLocationId(Number(e.target.value))}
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
            <label className="block font-medium text-slate-700 mb-1">Manufacturer *</label>
            <input
              required
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Model *</label>
            <input
              required
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Serial Number *</label>
            <input
              required
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Supplier</label>
            <input
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Purchase Date</label>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Purchase Cost (USD)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={purchaseCost}
              onChange={(e) => setPurchaseCost(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Warranty Expiry</label>
            <input
              type="date"
              value={warrantyExpiry}
              onChange={(e) => setWarrantyExpiry(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Expected Life (Years)</label>
            <input
              type="number"
              min="1"
              max="50"
              value={expectedLife}
              onChange={(e) => setExpectedLife(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Criticality</label>
            <select
              value={criticality}
              onChange={(e) => setCriticality(e.target.value as EquipmentCriticality)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Initial Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as EquipmentStatus)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
            >
              <option value="Active">Active</option>
              <option value="Under Maintenance">Under Maintenance</option>
              <option value="Out of Service">Out of Service</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>

          {error && (
            <div className="sm:col-span-2 p-2.5 rounded-lg border border-red-200 bg-red-50 text-red-700">
              {error}
            </div>
          )}

          <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Equipment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const CSVImportModal: React.FC<{ onClose: () => void; onImported: () => void }> = ({
  onClose,
  onImported,
}) => {
  const [csvText, setCsvText] = useState(
    'asset_tag,name,category,manufacturer,model,serial_number,criticality,location,warranty_expiry\nBIO-PUMP-099,Volumetric Infusion Pump,Infusion Systems,Mindray,BeneFusion VP5,SN-MND-99102,high,ICU Bay 1,2027-06-30'
  );
  const [result, setResult] = useState<{
    importedCount: number;
    errors: Array<{ row: number; asset_tag?: string; reason: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleImport = async () => {
    setError(null);
    setImporting(true);
    try {
      const res = await apiFetch<{
        importedCount: number;
        errors: Array<{ row: number; asset_tag?: string; reason: string }>;
      }>('/api/equipment/import', {
        method: 'POST',
        body: JSON.stringify({ csvText }),
      });
      setResult(res);
      if (res.importedCount > 0) onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-slate-900">Import Equipment CSV</h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600">
          Upload or paste a CSV register. Required headers: <span className="font-mono">asset_tag, name, manufacturer, model, serial_number</span>. Valid rows import immediately; invalid rows are listed below.
        </p>

        <input type="file" accept=".csv,text/csv" onChange={handleFile} className="text-xs text-slate-700" />

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg"
        />

        {error && <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>}

        {result && (
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-2">
            <p className="font-semibold text-slate-900">
              Imported {result.importedCount} device(s). {result.errors.length} row(s) skipped.
            </p>
            {result.errors.length > 0 && (
              <ul className="space-y-1 text-red-700 max-h-32 overflow-y-auto">
                {result.errors.map((e, idx) => (
                  <li key={idx}>
                    Row {e.row} ({e.asset_tag || 'no tag'}): {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg">
            Close
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={importing}
            className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg"
          >
            {importing ? 'Importing...' : 'Run Import'}
          </button>
        </div>
      </div>
    </div>
  );
};
