import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, MapPin, Play, Plus, Shield, UserCheck, X, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ROLE_LABELS, type AuditLogEntry, type Location, type LocationType, type User, type UserRole } from '../types';

interface AdminViewProps {
  user: User;
  locations: Location[];
  onRefreshLocations: () => void;
  onRefreshAll: () => void;
}

interface RoleRequestRow {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  requested_role: UserRole | null;
  approval_status: 'pending' | 'approved' | 'rejected';
  department_id: number | null;
  department_name: string | null;
  job_title: string | null;
  specialization: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export const AdminView: React.FC<AdminViewProps> = ({
  user,
  locations,
  onRefreshLocations,
  onRefreshAll,
}) => {
  const isSysAdmin = user.role === 'system_admin';
  const isHODOrAdmin = user.role === 'manager' || isSysAdmin;
  const [tab, setTab] = useState<'role-requests' | 'users' | 'locations' | 'audit'>(
    isHODOrAdmin ? 'role-requests' : 'audit'
  );
  const [roleRequests, setRoleRequests] = useState<RoleRequestRow[]>([]);
  const [requestEdits, setRequestEdits] = useState<Record<number, { role: UserRole; department_id: string }>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditFilterEntity, setAuditFilterEntity] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [resetResult, setResetResult] = useState<{ email: string; token: string } | null>(null);
  const [schedulerMsg, setSchedulerMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadRoleRequests = async () => {
    if (!isHODOrAdmin) return;
    const list = await apiFetch<RoleRequestRow[]>('/api/role-requests');
    setRoleRequests(list);
    setRequestEdits((prev) => {
      const next = { ...prev };
      for (const req of list) {
        if (!next[req.id]) {
          next[req.id] = {
            role: req.requested_role || req.role,
            department_id: req.department_id ? String(req.department_id) : '',
          };
        }
      }
      return next;
    });
  };

  const loadUsers = async () => {
    if (!isHODOrAdmin) return;
    const list = await apiFetch<User[]>('/api/users');
    setUsers(list);
  };

  const loadAudit = async () => {
    const q = auditFilterEntity ? `?entity_type=${encodeURIComponent(auditFilterEntity)}` : '';
    const logs = await apiFetch<AuditLogEntry[]>(`/api/audit-logs${q}`);
    setAuditLogs(logs);
  };

  useEffect(() => {
    loadRoleRequests();
    loadUsers();
    loadAudit();
  }, [auditFilterEntity]);

  const approveRequest = async (req: RoleRequestRow) => {
    setActionError(null);
    const edit = requestEdits[req.id];
    try {
      await apiFetch(`/api/role-requests/${req.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          role: edit?.role || req.requested_role || req.role,
          department_id: edit?.department_id ? Number(edit.department_id) : null,
        }),
      });
      await Promise.all([loadRoleRequests(), loadUsers()]);
      onRefreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to approve staff request.');
    }
  };

  const rejectRequest = async (req: RoleRequestRow) => {
    setActionError(null);
    try {
      await apiFetch(`/api/role-requests/${req.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Declined during HOD verification.' }),
      });
      await loadRoleRequests();
      onRefreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to decline request.');
    }
  };

  const toggleUserActive = async (target: User) => {
    setActionError(null);
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !target.active }),
      });
      loadUsers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update user status.');
    }
  };

  const changeUserRole = async (target: User, role: UserRole) => {
    setActionError(null);
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      loadUsers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update role.');
    }
  };

  const changeUserDepartment = async (target: User, departmentId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ department_id: departmentId ? Number(departmentId) : null }),
      });
      loadUsers();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to assign department.');
    }
  };

  const issueResetToken = async (target: User) => {
    const res = await apiFetch<{ token: string }>(`/api/users/${target.id}/issue-reset-token`, {
      method: 'POST',
    });
    setResetResult({ email: target.email, token: res.token });
  };

  const runSchedulerNow = async () => {
    const res = await apiFetch<{
      generatedWorkOrders: number;
      escalatedFaults: number;
      autoClosedFaults: number;
      remindersSent: number;
    }>('/api/system/run-scheduler', { method: 'POST' });
    setSchedulerMsg(
      `Scheduler completed: ${res.generatedWorkOrders} PM work order(s), ${res.remindersSent} reminder(s), ${res.escalatedFaults} escalation(s), ${res.autoClosedFaults} auto-closed.`
    );
    onRefreshAll();
  };

  const pendingCount = roleRequests.filter((r) => r.approval_status === 'pending').length;
  const assignableRoles = Object.entries(ROLE_LABELS).filter(
    ([k]) => isSysAdmin || k !== 'system_admin'
  );
  const departmentLocations = locations.filter((l) => l.type === 'department' || l.type === 'building');

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {isHODOrAdmin && (
            <button
              type="button"
              onClick={() => setTab('role-requests')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                tab === 'role-requests' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Role Requests ({pendingCount})
            </button>
          )}
          {isHODOrAdmin && (
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                tab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Users &amp; Roles
            </button>
          )}
          {isHODOrAdmin && (
            <button
              type="button"
              onClick={() => setTab('locations')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                tab === 'locations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Locations Hierarchy
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
              tab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Immutable Audit Log
          </button>
        </div>

        {isHODOrAdmin && (
          <button
            type="button"
            onClick={runSchedulerNow}
            className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 text-teal-700" />
            <span>Run PM &amp; Escalation Check</span>
          </button>
        )}
      </div>

      {actionError && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 font-medium">
          {actionError}
        </div>
      )}

      {schedulerMsg && (
        <div className="p-3 rounded-lg border border-teal-200 bg-teal-50 text-xs text-teal-900 font-medium">
          {schedulerMsg}
        </div>
      )}

      {resetResult && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-900">
              Single-Use Reset Token Issued for {resetResult.email}
            </span>
            <button type="button" onClick={() => setResetResult(null)} className="text-amber-700">
              Dismiss
            </button>
          </div>
          <p className="font-mono text-amber-950 select-all break-all">{resetResult.token}</p>
        </div>
      )}

      {tab === 'role-requests' && isHODOrAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserCheck className="w-4 h-4 text-teal-700" />
              <span>Pending Staff Role &amp; Access Requests ({pendingCount})</span>
            </div>
            <p className="text-xs text-slate-500">
              HOD / Admin approval activates access and assigns department scope
            </p>
          </div>

          {roleRequests.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-500">
              No pending or declined staff registration requests.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Applicant</th>
                    <th className="py-2.5 px-4">Title / Specialization</th>
                    <th className="py-2.5 px-4">Grant Role</th>
                    <th className="py-2.5 px-4">Department Scope</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {roleRequests.map((req) => {
                    const edit = requestEdits[req.id] || {
                      role: req.requested_role || req.role,
                      department_id: req.department_id ? String(req.department_id) : '',
                    };
                    return (
                      <tr key={req.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{req.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{req.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <div>{req.job_title || '—'}</div>
                          {req.specialization && (
                            <div className="text-[11px] text-slate-500">{req.specialization}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={edit.role}
                            onChange={(e) =>
                              setRequestEdits((prev) => ({
                                ...prev,
                                [req.id]: { ...edit, role: e.target.value as UserRole },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            {assignableRoles.map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={edit.department_id}
                            onChange={(e) =>
                              setRequestEdits((prev) => ({
                                ...prev,
                                [req.id]: { ...edit, department_id: e.target.value },
                              }))
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="">Hospital-wide</option>
                            {departmentLocations.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold ${
                              req.approval_status === 'pending' ? 'text-amber-700' : 'text-red-700'
                            }`}
                          >
                            {req.approval_status === 'pending' ? 'Under Review' : 'Declined'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => approveRequest(req)}
                            className="px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          {req.approval_status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => rejectRequest(req)}
                              className="px-2.5 py-1 border border-red-300 text-red-700 hover:bg-red-50 font-semibold rounded inline-flex items-center gap-1"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Decline</span>
                            </button>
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

      {tab === 'users' && isHODOrAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Shield className="w-4 h-4 text-teal-700" />
              <span>Hospital Staff Accounts ({users.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUser(true)}
              className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add User</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Name &amp; Title</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Department</th>
                  <th className="py-2.5 px-4">Account State</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {users.map((u) => {
                  const lockedSysAdmin = u.role === 'system_admin' && !isSysAdmin;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{u.name}</div>
                        {u.job_title && (
                          <div className="text-[11px] text-slate-500">{u.job_title}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{u.email}</td>
                      <td className="py-3 px-4">
                        <select
                          value={u.role}
                          disabled={lockedSysAdmin}
                          onChange={(e) => changeUserRole(u, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white disabled:opacity-60"
                        >
                          {Object.entries(ROLE_LABELS)
                            .filter(([k]) => isSysAdmin || k !== 'system_admin' || u.role === 'system_admin')
                            .map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.department_id ? String(u.department_id) : ''}
                          disabled={lockedSysAdmin}
                          onChange={(e) => changeUserDepartment(u, e.target.value)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white disabled:opacity-60"
                        >
                          <option value="">Hospital-wide</option>
                          {departmentLocations.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span className={u.active ? 'text-emerald-700 font-semibold' : 'text-slate-400 font-medium'}>
                          {u.active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {isSysAdmin && u.active && (
                          <button
                            type="button"
                            onClick={() => issueResetToken(u)}
                            className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset Token</span>
                          </button>
                        )}
                        {u.id !== user.id && !lockedSysAdmin && (
                          <button
                            type="button"
                            onClick={() => toggleUserActive(u)}
                            className={`text-xs font-semibold ${
                              u.active ? 'text-red-700 hover:underline' : 'text-teal-700 hover:underline'
                            }`}
                          >
                            {u.active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'locations' && isHODOrAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MapPin className="w-4 h-4 text-teal-700" />
              <span>Hospital Locations Hierarchy ({locations.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAddLocation(true)}
              className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Location</span>
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {locations.map((loc) => (
              <div key={loc.id} className="px-5 py-3 flex items-center justify-between">
                <div>
                  <span className="font-medium text-slate-900">{loc.full_path || loc.name}</span>
                </div>
                <span className="capitalize text-slate-500 font-mono">{loc.type}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Immutable Audit Trail
              </h3>
              <p className="text-xs text-slate-500">
                Append-only record of logins, role approvals, equipment edits, fault transitions, and staff KPI reviews.
              </p>
            </div>
            <select
              value={auditFilterEntity}
              onChange={(e) => setAuditFilterEntity(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Entities</option>
              <option value="equipment">Equipment</option>
              <option value="fault_report">Fault Reports</option>
              <option value="work_order">Work Orders</option>
              <option value="maintenance_plan">Maintenance Plans</option>
              <option value="spare_part">Spare Parts</option>
              <option value="user">Users &amp; Approvals</option>
              <option value="staff_competency">Staff Competencies</option>
              <option value="staff_attendance">Staff Attendance</option>
              <option value="work_activity_log">Work-Activity Logs</option>
              <option value="location">Locations</option>
            </select>
          </div>
          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Entity</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {auditLogs.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(a.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                      {a.user_name || 'System Scheduler'}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {a.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {a.entity_type} {a.entity_id ? `#${a.entity_id}` : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                      {a.new_value || a.old_value || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showAddUser && (
        <AddUserModal
          isSysAdmin={isSysAdmin}
          locations={departmentLocations}
          onClose={() => setShowAddUser(false)}
          onSaved={() => {
            setShowAddUser(false);
            loadUsers();
          }}
        />
      )}

      {showAddLocation && (
        <AddLocationModal
          locations={locations}
          onClose={() => setShowAddLocation(false)}
          onSaved={() => {
            setShowAddLocation(false);
            onRefreshLocations();
          }}
        />
      )}
    </div>
  );
};

const AddUserModal: React.FC<{
  isSysAdmin: boolean;
  locations: Location[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ isSysAdmin, locations, onClose, onSaved }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('clinical');
  const [departmentId, setDepartmentId] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone: phone || null,
          role,
          department_id: departmentId ? Number(departmentId) : null,
          job_title: jobTitle || null,
          password,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">Create Staff Account</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Email *</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Job Title</label>
              <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Role *</label>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {Object.entries(ROLE_LABELS)
                  .filter(([k]) => isSysAdmin || k !== 'system_admin')
                  .map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Department</label>
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="">Hospital-wide</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Initial Password (min 8 chars) *</label>
            <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          {error && <div className="p-2.5 text-red-700 bg-red-50 border border-red-200 rounded-lg">{error}</div>}
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const AddLocationModal: React.FC<{
  locations: Location[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ locations, onClose, onSaved }) => {
  const [name, setName] = useState('');
  const [type, setType] = useState<LocationType>('room');
  const [parentId, setParentId] = useState<number | ''>(locations[0]?.id || '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/locations', {
        method: 'POST',
        body: JSON.stringify({
          name,
          type,
          parent_id: parentId ? Number(parentId) : null,
        }),
      });
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h3 className="font-display text-base font-semibold text-slate-900">Add Hospital Location</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Location Name *</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dialysis Unit" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Type *</label>
            <select value={type} onChange={(e) => setType(e.target.value as LocationType)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              <option value="building">Building</option>
              <option value="department">Department / Ward</option>
              <option value="room">Room / Bay</option>
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Parent Location</label>
            <select value={parentId} onChange={(e) => setParentId(e.target.value ? Number(e.target.value) : '')} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              <option value="">None (Top-level)</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.full_path || l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button type="submit" disabled={saving} className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg">
              {saving ? 'Saving...' : 'Save Location'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
