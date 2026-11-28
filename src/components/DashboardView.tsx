import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  QrCode,
  UserCheck,
  Wrench,
} from 'lucide-react';
import type { OfflineFaultDraft } from '../lib/api';
import type { DashboardSummary, User } from '../types';
import { FaultStatusIndicator, SeverityIndicator } from './StatusBadge';

interface DashboardViewProps {
  user: User;
  summary: DashboardSummary | null;
  loading: boolean;
  offlineDrafts: OfflineFaultDraft[];
  onQuickReport: () => void;
  onScanQR: () => void;
  onNavigate: (tab: string) => void;
  onOpenFault: (faultId: number) => void;
  onOpenEquipment: (equipmentId: number) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  summary,
  loading,
  offlineDrafts,
  onQuickReport,
  onScanQR,
  onNavigate,
  onOpenFault,
  onOpenEquipment,
}) => {
  const canReport = user.role !== 'administrator';
  const isClinical = user.role === 'clinical';
  const isLeadNurse = user.role === 'lead_nurse';
  const isCNO = user.role === 'cno';

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  const c = summary?.counts;
  const pendingRoleRequests = summary?.pending_role_requests ?? 0;

  const headerTitle = isClinical
    ? 'Point-of-Care Fault Intake'
    : isLeadNurse
    ? `Department Overview — ${user.department_name || 'Assigned Ward'}`
    : isCNO
    ? 'Hospital Nursing & Equipment Operations'
    : 'Live Biomedical Operations';

  const headerSubtitle = isClinical
    ? 'Scan a device QR label or report a fault in under 60 seconds. Live status updates appear automatically.'
    : isLeadNurse
    ? `Scoped view of biomedical equipment, active ward faults, and upcoming preventive maintenance in ${user.department_name || 'your department'}.`
    : isCNO
    ? 'Hospital-wide equipment readiness, fault escalation status, and nursing shift KPI oversight.'
    : 'Real-time equipment status, active faults, and preventive maintenance workload.';

  return (
    <div className="space-y-6">
      {/* Quick-Report / Role Context Strip */}
      {canReport && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {headerTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{headerSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onScanQR}
              className="min-h-[44px] px-4 py-2.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
            >
              <QrCode className="w-4 h-4 text-teal-700" />
              <span>Scan Device QR</span>
            </button>
            <button
              type="button"
              onClick={onQuickReport}
              className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
            >
              <AlertOctagon className="w-4 h-4" />
              <span>Report Fault</span>
            </button>
          </div>
        </div>
      )}

      {/* Pending Staff Role Approvals Alert for HOD / System Admin */}
      {(user.role === 'manager' || user.role === 'system_admin') && pendingRoleRequests > 0 && (
        <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <UserCheck className="w-4 h-4 text-teal-800 mt-0.5 shrink-0" />
            <div className="text-xs">
              <p className="font-semibold text-teal-950">
                {pendingRoleRequests} Pending Staff Access Request{pendingRoleRequests > 1 ? 's' : ''}
              </p>
              <p className="text-teal-800">
                New staff registrations are waiting for Biomedical Head / HOD role verification.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap self-start sm:self-auto"
          >
            Review Role Requests
          </button>
        </div>
      )}

      {/* Pending Offline Fault Drafts Banner */}
      {offlineDrafts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-amber-900">
            Pending Offline Fault Drafts ({offlineDrafts.length})
          </p>
          <p className="text-xs text-amber-800 mt-0.5">
            These reports will submit automatically once internet connectivity is restored.
          </p>
          <ul className="mt-2 space-y-1 text-xs text-amber-900">
            {offlineDrafts.map((d) => (
              <li key={d.localId} className="flex items-center gap-2">
                <span className="font-semibold">Pending</span>
                <span className="text-amber-600">·</span>
                <span className="font-mono">{d.equipment_label}</span>
                <span className="text-amber-600">·</span>
                <span className="truncate">{d.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Devices Out of Service</span>
            <AlertOctagon className="w-4 h-4 text-red-600" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {c?.out_of_service ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {c?.under_maintenance ?? 0} under maintenance · {c?.active_equipment ?? 0} active
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Open Faults</span>
            <Wrench className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {c?.open_faults ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            <span className="text-red-700 font-semibold">{c?.critical_open_faults ?? 0} Critical</span>
            {' · '}
            <span>{c?.high_open_faults ?? 0} High</span>
            {' · '}
            <span>{(c?.medium_open_faults ?? 0) + (c?.low_open_faults ?? 0)} Med/Low</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Overdue Maintenance</span>
            <CalendarClock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {c?.overdue_maintenance ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {c?.open_work_orders ?? 0} open work orders total
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{isLeadNurse ? 'Department Fleet Size' : 'Active Fleet Size'}</span>
            <CheckCircle2 className="w-4 h-4 text-teal-700" />
          </div>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {c?.total_equipment ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {c?.low_stock_parts ?? 0} spare parts at or below reorder
          </p>
        </div>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Faults (2 cols) */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {isClinical
                  ? 'My Reported Faults (Live Status)'
                  : isLeadNurse
                  ? 'Department Fault Reports'
                  : 'Recent & Active Fault Reports'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('faults')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex items-center gap-1 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!summary?.recent_faults.length ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">No fault reports recorded yet.</p>
              {canReport && (
                <button
                  type="button"
                  onClick={onQuickReport}
                  className="mt-3 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg"
                >
                  Report First Fault
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Device</th>
                    <th className="py-2.5 px-4">Severity</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Assignee</th>
                    <th className="py-2.5 px-4 text-right">Reported</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {summary.recent_faults.map((f) => (
                    <tr
                      key={f.id}
                      onClick={() => onOpenFault(f.id)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{f.equipment_name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {f.asset_tag} · {f.location_path}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <SeverityIndicator severity={f.severity} />
                      </td>
                      <td className="py-3 px-4">
                        <FaultStatusIndicator status={f.status} />
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {f.assignee_name || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {new Date(f.reported_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column: Technician Workload & Upcoming PM */}
        <div className="space-y-6">
          {user.role !== 'clinical' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Jobs per Technician
                </h3>
                <ClipboardList className="w-4 h-4 text-slate-400" />
              </div>
              <div className="divide-y divide-slate-100">
                {summary?.jobs_per_technician.length ? (
                  summary.jobs_per_technician.map((t) => (
                    <div key={t.technician_id} className="px-5 py-3 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{t.technician_name}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        <strong className="text-slate-900">{t.in_progress_jobs}</strong> active ·{' '}
                        <strong className="text-slate-900">{t.open_jobs}</strong> open
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="p-5 text-xs text-slate-500">No active biomedical technicians found.</p>
                )}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Upcoming Maintenance
              </h3>
              {user.role !== 'clinical' && (
                <button
                  type="button"
                  onClick={() => onNavigate('maintenance')}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  Schedule
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {summary?.upcoming_maintenance.length ? (
                summary.upcoming_maintenance.map((m) => {
                  const isOverdue = m.next_due_date < new Date().toISOString().slice(0, 10);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenEquipment(m.equipment_id)}
                      className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">{m.equipment_name}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {m.asset_tag} · {m.type}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 ${
                          isOverdue ? 'text-red-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {m.next_due_date}
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="p-5 text-xs text-slate-500">No maintenance plans scheduled.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
