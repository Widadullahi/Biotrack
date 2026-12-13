import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  MessageSquare,
  RotateCcw,
  Send,
  UserPlus,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  FaultComment,
  FaultReport,
  FaultSeverity,
  FaultStatus,
  SparePart,
  User,
} from '../types';
import { FaultStatusIndicator, SeverityIndicator } from './StatusBadge';

interface FaultsViewProps {
  user: User;
  faults: FaultReport[];
  technicians: User[];
  spareParts: SparePart[];
  selectedFaultId: number | null;
  onSelectFault: (id: number | null) => void;
  onRefresh: () => void;
  onQuickReport: () => void;
}

export const FaultsView: React.FC<FaultsViewProps> = ({
  user,
  faults,
  technicians,
  spareParts,
  selectedFaultId,
  onSelectFault,
  onRefresh,
  onQuickReport,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('OPEN');
  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [detail, setDetail] = useState<{
    fault: FaultReport;
    comments: FaultComment[];
  } | null>(null);

  const [assigneeId, setAssigneeId] = useState<number>(technicians[0]?.id || 0);
  const [commentBody, setCommentBody] = useState('');
  const [partsNote, setPartsNote] = useState('');
  const [showAwaitingPartsForm, setShowAwaitingPartsForm] = useState(false);
  const [findings, setFindings] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [labourHours, setLabourHours] = useState('1.5');
  const [repairCost, setRepairCost] = useState('');
  const [selectedParts, setSelectedParts] = useState<Array<{ spare_part_id: number; quantity_used: number }>>([]);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [showResolveForm, setShowResolveForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = async (id: number) => {
    setError(null);
    try {
      const res = await apiFetch<{ fault: FaultReport; comments: FaultComment[] }>(`/api/faults/${id}`);
      setDetail(res);
      if (technicians.length > 0 && !res.fault.assigned_to) {
        setAssigneeId(technicians[0].id);
      } else if (res.fault.assigned_to) {
        setAssigneeId(res.fault.assigned_to);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load fault details.');
    }
  };

  useEffect(() => {
    if (selectedFaultId) {
      setShowCancelForm(false);
      setShowResolveForm(false);
      setShowAwaitingPartsForm(false);
      loadDetail(selectedFaultId);
    } else {
      setDetail(null);
    }
  }, [selectedFaultId, faults]);

  const filtered = faults.filter((f) => {
    if (statusFilter === 'OPEN') {
      if (!['Reported', 'Assigned', 'In Progress', 'Awaiting Parts'].includes(f.status)) return false;
    } else if (statusFilter && f.status !== statusFilter) {
      return false;
    }
    if (severityFilter && f.severity !== severityFilter) return false;
    return true;
  });

  const handleAssign = async () => {
    if (!detail || !assigneeId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/faults/${detail.fault.id}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_to: assigneeId }),
      });
      await loadDetail(detail.fault.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: FaultStatus, extra: Record<string, unknown> = {}) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/faults/${detail.fault.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, ...extra }),
      });
      setShowResolveForm(false);
      setShowCancelForm(false);
      setShowAwaitingPartsForm(false);
      setPartsNote('');
      setFindings('');
      setActionTaken('');
      setCancelReason('');
      setSelectedParts([]);
      await loadDetail(detail.fault.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !commentBody.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/api/faults/${detail.fault.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentBody }),
      });
      setCommentBody('');
      await loadDetail(detail.fault.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setBusy(false);
    }
  };

  const handleEscalate = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/faults/${detail.fault.id}/escalate`, { method: 'POST' });
      await loadDetail(detail.fault.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escalation failed.');
    } finally {
      setBusy(false);
    }
  };

  const isManager = user.role === 'manager' || user.role === 'system_admin';
  const f = detail?.fault;
  const isAssignedTech = user.role === 'technician' && f?.assigned_to === user.id;
  const canStartRepair =
    (f?.status === 'Reported' || f?.status === 'Assigned' || f?.status === 'Awaiting Parts') && (isManager || isAssignedTech);
  const canMarkAwaitingParts =
    (f?.status === 'Assigned' || f?.status === 'In Progress') && (isManager || isAssignedTech);
  const canResolve =
    (f?.status === 'Assigned' || f?.status === 'In Progress' || f?.status === 'Awaiting Parts') && (isManager || isAssignedTech);
  const canClose =
    f?.status === 'Resolved' && (isManager || f.reported_by === user.id || user.role === 'cno');
  const canReopen =
    f?.status === 'Resolved' && (isManager || f.reported_by === user.id);
  const canCancel =
    (f?.status === 'Reported' || f?.status === 'Assigned') && isManager;

  const workflowSteps: FaultStatus[] = [
    'Reported',
    'Assigned',
    'In Progress',
    'Awaiting Parts',
    'Resolved',
    'Closed',
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Fault Queue */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Fault Queue ({filtered.length})
            </h3>
            {user.role !== 'administrator' && (
              <button
                type="button"
                onClick={onQuickReport}
                className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg"
              >
                Report Fault
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="OPEN">All Open Faults</option>
              <option value="">All Statuses</option>
              <option value="Reported">Reported</option>
              <option value="Assigned">Assigned</option>
              <option value="In Progress">In Progress</option>
              <option value="Awaiting Parts">Awaiting Parts</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Severities</option>
              {(['Critical', 'High', 'Medium', 'Low'] as FaultSeverity[]).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              No faults match the selected filter.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectFault(item.id)}
                className={`w-full text-left p-4 transition-colors hover:bg-slate-50 ${
                  selectedFaultId === item.id ? 'bg-teal-50/60' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <SeverityIndicator severity={item.severity} />
                  <FaultStatusIndicator status={item.status} />
                </div>
                <p className="mt-1.5 text-xs font-semibold text-slate-900">
                  #{item.id} · {item.equipment_name}
                </p>
                <p className="mt-0.5 text-[11px] font-mono text-slate-500">
                  {item.asset_tag} · {item.location_path}
                </p>
                <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">{item.description}</p>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Reporter: {item.reporter_name}</span>
                  <span className="font-mono tabular-nums">
                    {new Date(item.reported_at).toLocaleDateString()}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Fault Detail Panel */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
        {!f ? (
          <div className="py-16 text-center text-xs text-slate-500">
            Select a fault report from the queue to inspect status, timeline, and repair actions.
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <span className="font-mono font-bold text-slate-500">FAULT #{f.id}</span>
                  <span className="text-slate-300">·</span>
                  <SeverityIndicator severity={f.severity} />
                  <span className="text-slate-300">·</span>
                  <FaultStatusIndicator status={f.status} />
                  {f.escalated_at && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="text-red-700 font-semibold">Escalated</span>
                    </>
                  )}
                </div>
                <h3 className="mt-1.5 font-display text-lg font-semibold text-slate-900">
                  {f.equipment_name} <span className="font-mono text-sm text-slate-500">({f.asset_tag})</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Location: {f.location_path} · Reported by {f.reporter_name} on{' '}
                  <span className="font-mono">{new Date(f.reported_at).toLocaleString()}</span>
                </p>
              </div>

              {isManager && f.severity === 'Critical' && f.status === 'Reported' && (
                <button
                  type="button"
                  onClick={handleEscalate}
                  disabled={busy}
                  className="px-3 py-1.5 border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 shrink-0"
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  <span>Trigger Escalation Alert</span>
                </button>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500">Reported Description</h4>
              <p className="mt-1.5 text-sm text-slate-800 leading-relaxed">{f.description}</p>
              {f.photo_url && (
                <div className="mt-3">
                  <img
                    src={f.photo_url}
                    alt="Fault attachment"
                    className="max-h-56 rounded-lg border border-slate-200 object-contain"
                  />
                </div>
              )}
            </div>

            {/* Workflow Status Bar */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center text-[11px] pt-1">
              {workflowSteps.map((step) => {
                const reached = workflowSteps.indexOf(f.status) >= workflowSteps.indexOf(step);
                const isCurrent = f.status === step;
                return (
                  <div
                    key={step}
                    className={`py-1.5 px-1.5 rounded-md border font-medium truncate ${
                      isCurrent
                        ? 'border-teal-700 bg-teal-700 text-white font-semibold'
                        : reached
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                    }`}
                  >
                    {step}
                  </div>
                );
              })}
            </div>

            {error && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            {/* Manager Assignment Control */}
            {isManager && !['Resolved', 'Closed'].includes(f.status) && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">Technician Assignment</p>
                  <p className="text-slate-500">
                    Current assignee: {f.assignee_name || 'Unassigned'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(Number(e.target.value))}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAssign}
                    disabled={busy || !assigneeId}
                    className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{f.assigned_to ? 'Reassign' : 'Assign'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5">
              {canStartRepair && (
                <button
                  type="button"
                  onClick={() => handleStatusChange('In Progress')}
                  disabled={busy}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>
                    {f.status === 'Awaiting Parts' ? 'Resume Repair (In Progress)' : 'Accept & Start Repair'}
                  </span>
                </button>
              )}

              {canMarkAwaitingParts && (
                <button
                  type="button"
                  onClick={() => setShowAwaitingPartsForm((v) => !v)}
                  disabled={busy}
                  className="px-4 py-2 border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{showAwaitingPartsForm ? 'Cancel Parts Wait' : 'Mark Awaiting Parts'}</span>
                </button>
              )}

              {canResolve && (
                <button
                  type="button"
                  onClick={() => setShowResolveForm((v) => !v)}
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{showResolveForm ? 'Hide Resolution Form' : 'Record Resolution'}</span>
                </button>
              )}

              {canClose && (
                <button
                  type="button"
                  onClick={() => handleStatusChange('Closed')}
                  disabled={busy}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Confirm &amp; Close Fault</span>
                </button>
              )}

              {canReopen && (
                <button
                  type="button"
                  onClick={() => handleStatusChange('In Progress')}
                  disabled={busy}
                  className="px-4 py-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reopen Fault</span>
                </button>
              )}

              {canCancel && (
                <button
                  type="button"
                  onClick={() => setShowCancelForm((v) => !v)}
                  className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Cancel as Duplicate / False Alarm</span>
                </button>
              )}
            </div>

            {/* Awaiting Parts Note Form */}
            {showAwaitingPartsForm && canMarkAwaitingParts && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleStatusChange('Awaiting Parts', {
                    parts_note: partsNote.trim() || 'Waiting on replacement parts procurement.',
                  });
                }}
                className="p-4 rounded-xl border border-orange-200 bg-orange-50/50 space-y-3 text-xs"
              >
                <label className="block font-semibold text-orange-950">
                  Required Replacement Part(s) / Procurement Note
                </label>
                <input
                  value={partsNote}
                  onChange={(e) => setPartsNote(e.target.value)}
                  placeholder="e.g. Ordered O2 fuel cell sensor from biomedical store / vendor"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 bg-orange-700 hover:bg-orange-800 text-white font-semibold rounded-lg"
                  >
                    {busy ? 'Updating...' : 'Set Status to Awaiting Parts'}
                  </button>
                </div>
              </form>
            )}

            {/* Resolve Form */}
            {showResolveForm && canResolve && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleStatusChange('Resolved', {
                    findings,
                    action_taken: actionTaken,
                    labour_hours: Number(labourHours) || 1,
                    cost: repairCost ? Number(repairCost) : undefined,
                    parts_used: selectedParts,
                  });
                }}
                className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3 text-xs"
              >
                <h4 className="font-semibold text-slate-900">Resolution &amp; Repair Record</h4>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Technical Findings *</label>
                  <textarea
                    required
                    minLength={3}
                    rows={2}
                    value={findings}
                    onChange={(e) => setFindings(e.target.value)}
                    placeholder="Root cause identified..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                    placeholder="Repair, calibration, and safety verification performed..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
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
                      className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Total Cost (USD, optional)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={repairCost}
                      onChange={(e) => setRepairCost(e.target.value)}
                      placeholder="Auto from parts if blank"
                      className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                {spareParts.length > 0 && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Spare Parts Consumed</label>
                    <div className="flex flex-wrap gap-2">
                      <select
                        onChange={(e) => {
                          const pid = Number(e.target.value);
                          if (!pid) return;
                          if (!selectedParts.some((p) => p.spare_part_id === pid)) {
                            setSelectedParts([...selectedParts, { spare_part_id: pid, quantity_used: 1 }]);
                          }
                          e.target.value = '';
                        }}
                        className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">+ Add spare part...</option>
                        {spareParts
                          .filter((sp) => sp.quantity_in_stock > 0)
                          .map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.name} ({sp.part_number}) — {sp.quantity_in_stock} in stock
                            </option>
                          ))}
                      </select>
                    </div>
                    {selectedParts.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {selectedParts.map((spItem) => {
                          const part = spareParts.find((p) => p.id === spItem.spare_part_id);
                          return (
                            <div key={spItem.spare_part_id} className="flex items-center justify-between bg-white px-3 py-1.5 rounded-md border border-slate-200">
                              <span>{part?.name}</span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={part?.quantity_in_stock || 1}
                                  value={spItem.quantity_used}
                                  onChange={(e) => {
                                    const q = Math.max(1, Number(e.target.value));
                                    setSelectedParts(
                                      selectedParts.map((x) =>
                                        x.spare_part_id === spItem.spare_part_id ? { ...x, quantity_used: q } : x
                                      )
                                    );
                                  }}
                                  className="w-16 px-2 py-1 font-mono border border-slate-300 rounded"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedParts(
                                      selectedParts.filter((x) => x.spare_part_id !== spItem.spare_part_id)
                                    )
                                  }
                                  className="text-red-600 font-medium"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg"
                  >
                    {busy ? 'Saving...' : 'Mark Fault Resolved'}
                  </button>
                </div>
              </form>
            )}

            {/* Cancel Form */}
            {showCancelForm && canCancel && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleStatusChange('Closed', { cancel_reason: cancelReason });
                }}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs"
              >
                <label className="block font-medium text-slate-700">Cancellation Reason *</label>
                <input
                  required
                  minLength={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g., Duplicate of Fault #12 or False alarm"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-slate-900 text-white font-semibold rounded-lg"
                >
                  Confirm Cancellation
                </button>
              </form>
            )}

            {f.resolution_notes && (
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 text-xs">
                <p className="font-semibold text-emerald-900">Resolution Summary</p>
                <p className="mt-1 text-slate-800">{f.resolution_notes}</p>
              </div>
            )}

            {f.cancel_reason && (
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                <p className="font-semibold text-slate-800">Cancellation Reason</p>
                <p className="mt-1 text-slate-600">{f.cancel_reason}</p>
              </div>
            )}

            {/* Comments Thread */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <MessageSquare className="w-4 h-4 text-slate-500" />
                <span>Updates &amp; Comments ({detail?.comments.length || 0})</span>
              </div>

              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {detail?.comments.length === 0 ? (
                  <p className="text-xs text-slate-400">No comments yet.</p>
                ) : (
                  detail?.comments.map((c) => (
                    <div key={c.id} className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{c.user_name}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {new Date(c.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{c.body}</p>
                    </div>
                  ))
                )}
              </div>

              {user.role !== 'administrator' && (
                <form onSubmit={handleComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add a status note or question..."
                    className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <button
                    type="submit"
                    disabled={busy || !commentBody.trim()}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Post</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
