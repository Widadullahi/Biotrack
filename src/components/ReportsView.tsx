import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { KpiReport, User } from '../types';

interface RepeatFailureRow {
  equipment_id: number;
  asset_tag: string;
  name: string;
  category: string;
  status: string;
  fault_count: number;
  last_fault_at: string;
}

interface AdminOverview {
  fleet_value: number;
  total_active_fleet: number;
  nearing_end_of_life: number;
  age_distribution: Array<{ bucket: string; count: number }>;
  cost_by_category: Array<{ category: string; repair_cost: number; completed_orders: number }>;
}

export const ReportsView: React.FC<{ user: User }> = ({ user }) => {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const defaultTo = now.toISOString().slice(0, 10);

  const [dateFrom, setDateFrom] = useState(defaultFrom);
  const [dateTo, setDateTo] = useState(defaultTo);
  const [kpi, setKpi] = useState<KpiReport | null>(null);
  const [repeats, setRepeats] = useState<RepeatFailureRow[]>([]);
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const isManagerOrAdmin = ['manager', 'administrator', 'system_admin'].includes(user.role);

  const loadReports = async () => {
    setLoading(true);
    try {
      const kpiData = await apiFetch<KpiReport>(`/api/reports/kpis?from=${dateFrom}&to=${dateTo}`);
      setKpi(kpiData);

      if (isManagerOrAdmin) {
        const [repData, ovData] = await Promise.all([
          apiFetch<RepeatFailureRow[]>(`/api/reports/repeat-failures?from=${dateFrom}&to=${dateTo}&min=2`),
          apiFetch<AdminOverview>('/api/reports/admin-overview'),
        ]);
        setRepeats(repData);
        setAdminOverview(ovData);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [dateFrom, dateTo]);

  const exportCsv = () => {
    if (!kpi) return;
    const header = ['Asset Tag', 'Equipment', 'Category', 'Downtime (hrs)', 'Fault Count', 'Maintenance Cost (USD)'];
    const rows = kpi.downtime_by_device.map((d) => [
      d.asset_tag,
      `"${d.name.replace(/"/g, '""')}"`,
      `"${d.category.replace(/"/g, '""')}"`,
      d.downtime_hours,
      d.fault_count,
      d.maintenance_cost,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `biotrack-kpi-report-${dateFrom}-to-${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const maxPriorityCount = Math.max(
    1,
    ...(kpi?.faults_by_priority?.map((p) => p.count) || [1])
  );
  const maxTrendHours = Math.max(
    1,
    ...(kpi?.mttr_trend?.map((t) => t.avg_hours) || [1])
  );

  return (
    <div className="space-y-6">
      {/* Filter & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {user.role === 'lead_nurse' && (
            <span className="font-semibold text-teal-800">
              Department Scope: {user.department_name || 'Assigned Ward'}
            </span>
          )}
          <div className="flex items-center gap-2">
            <label className="font-medium text-slate-700">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-3 py-1.5 font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="font-medium text-slate-700">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-3 py-1.5 font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!kpi}
            className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Mean Time To Repair (MTTR)</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading && !kpi ? '—' : `${kpi?.mttr_hours ?? 0} hrs`}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Across {kpi?.resolved_corrective_count ?? 0} resolved fault(s)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">PM Compliance Rate</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {loading && !kpi ? '—' : `${kpi?.pm_compliance_rate ?? 100}%`}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpi?.pm_completed_on_time ?? 0} of {kpi?.pm_due_total ?? 0} due tasks on time
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Period Maintenance Cost</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            ${(kpi?.total_maintenance_cost ?? 0).toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Parts &amp; completed work orders</p>
        </div>

        {adminOverview ? (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">Active Fleet Replacement Value</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              ${adminOverview.fleet_value.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {adminOverview.nearing_end_of_life} device(s) nearing end-of-life
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs text-slate-500">MTTR Methodology</p>
            <p className="mt-2 text-xs text-slate-700 leading-relaxed">
              {kpi?.mttr_formula || 'Resolved timestamp minus reported timestamp'}
            </p>
          </div>
        )}
      </div>

      {/* MTTR Trend & Faults by Priority (Slide 18) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              MTTR Trend Over Time
            </h3>
            <span className="text-[11px] text-slate-500">Average hours to resolution</span>
          </div>
          {!kpi?.mttr_trend?.length ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No resolved faults within {dateFrom} to {dateTo} to plot MTTR trend.
            </p>
          ) : (
            <div className="space-y-3">
              {kpi.mttr_trend.map((pt) => {
                const pct = Math.max(6, Math.round((pt.avg_hours / maxTrendHours) * 100));
                return (
                  <div key={pt.period} className="text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-mono text-slate-700">{pt.period}</span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {pt.avg_hours} hrs · {pt.resolved_count} resolved
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-teal-700 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Faults by Priority
            </h3>
            <span className="text-[11px] text-slate-500">Severity distribution</span>
          </div>
          <div className="space-y-3">
            {kpi?.faults_by_priority?.map((p) => {
              const pct = p.count > 0 ? Math.max(6, Math.round((p.count / maxPriorityCount) * 100)) : 0;
              const barColor =
                p.severity === 'Critical'
                  ? 'bg-red-600'
                  : p.severity === 'High'
                  ? 'bg-amber-600'
                  : p.severity === 'Medium'
                  ? 'bg-sky-600'
                  : 'bg-slate-500';
              return (
                <div key={p.severity} className="text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-medium text-slate-800">{p.severity}</span>
                    <span className="font-mono tabular-nums text-slate-700">{p.count}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${barColor} rounded-full`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Engineer Workload Summary */}
      {kpi?.engineer_workload && kpi.engineer_workload.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Biomedical Engineer Workload Summary
            </h3>
            <span className="text-[11px] text-slate-500">Active &amp; completed work orders</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Engineer / Technician</th>
                  <th className="py-2.5 px-4 text-right">Active Jobs</th>
                  <th className="py-2.5 px-4 text-right">Completed in Period</th>
                  <th className="py-2.5 px-4 text-right">Logged Labour (hrs)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {kpi.engineer_workload.map((ew) => (
                  <tr key={ew.technician_id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{ew.technician_name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {ew.active_jobs}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {ew.completed_jobs}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {Number(ew.labour_hours).toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Downtime & Fault Frequency Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Downtime, Fault Frequency &amp; Cost by Device ({dateFrom} to {dateTo})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                <th className="py-2.5 px-4">Asset Tag</th>
                <th className="py-2.5 px-4">Device</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4 text-right">Downtime (hrs)</th>
                <th className="py-2.5 px-4 text-right">Faults</th>
                <th className="py-2.5 px-4 text-right">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {kpi?.downtime_by_device.map((d) => (
                <tr key={d.equipment_id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{d.asset_tag}</td>
                  <td className="py-2.5 px-4 text-slate-800">{d.name}</td>
                  <td className="py-2.5 px-4 text-slate-600">{d.category}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {d.downtime_hours.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {d.fault_count}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    ${d.maintenance_cost.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Category & Fleet Overview Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Faults by Equipment Category
          </h3>
          <div className="space-y-3">
            {kpi?.faults_by_category.map((c) => {
              const max = Math.max(1, ...(kpi.faults_by_category.map((x) => x.fault_count) || [1]));
              const pct = Math.round((c.fault_count / max) * 100);
              return (
                <div key={c.category} className="text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-medium text-slate-800">{c.category}</span>
                    <span className="font-mono tabular-nums text-slate-600">{c.fault_count}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-teal-700 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {adminOverview && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Fleet Age Distribution &amp; Repeat Failures
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {adminOverview.age_distribution.map((b) => (
                <div key={b.bucket} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500">{b.bucket}</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {b.count}
                  </p>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100">
              <p className="text-xs font-semibold text-slate-800 mb-2">
                Frequent Failure Watchlist (≥ 2 faults in period)
              </p>
              {repeats.length === 0 ? (
                <p className="text-xs text-slate-500">No repeat-failure devices in the selected range.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {repeats.map((r) => (
                    <div key={r.equipment_id} className="py-2 flex items-center justify-between">
                      <div>
                        <span className="font-mono font-semibold text-slate-900">{r.asset_tag}</span>
                        <span className="text-slate-400"> · </span>
                        <span className="text-slate-700">{r.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-red-700 tabular-nums">
                        {r.fault_count} faults
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
