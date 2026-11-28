import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  LogIn,
  LogOut,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ROLE_LABELS,
  type Equipment,
  type StaffAttendance,
  type StaffCompetency,
  type StaffProfile,
  type User,
  type WorkActivityLog,
} from '../types';

interface StaffOperationsViewProps {
  user: User;
  equipment: Equipment[];
  initialTab?: 'profiles' | 'attendance';
}

export const StaffOperationsView: React.FC<StaffOperationsViewProps> = ({
  user,
  equipment,
  initialTab = 'profiles',
}) => {
  const [tab, setTab] = useState<'profiles' | 'attendance'>(initialTab);
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [attendance, setAttendance] = useState<StaffAttendance[]>([]);
  const [activityLogs, setActivityLogs] = useState<WorkActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit profile state
  const [editingProfile, setEditingProfile] = useState<StaffProfile | null>(null);
  const [editPhone, setEditPhone] = useState('');
  const [editSpec, setEditSpec] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editStaffCode, setEditStaffCode] = useState('');

  // Add competency state
  const [compTargetUserId, setCompTargetUserId] = useState<number | null>(null);
  const [compCategory, setCompCategory] = useState('Patient Monitoring');
  const [compLevel, setCompLevel] = useState<StaffCompetency['competency_level']>('Competent');
  const [compCertName, setCompCertName] = useState('');
  const [compCertifiedAt, setCompCertifiedAt] = useState(new Date().toISOString().slice(0, 10));
  const [compExpiresAt, setCompExpiresAt] = useState('');

  // Attendance clock-in state
  const [shiftType, setShiftType] = useState<StaffAttendance['shift_type']>('Morning');
  const [shiftNote, setShiftNote] = useState('');

  // Activity log form state
  const [actDate, setActDate] = useState(new Date().toISOString().slice(0, 10));
  const [actCategory, setActCategory] = useState<WorkActivityLog['category']>('Equipment Check');
  const [actHours, setActHours] = useState('1.5');
  const [actEquipmentId, setActEquipmentId] = useState('');
  const [actSummary, setActSummary] = useState('');
  const [busy, setBusy] = useState(false);

  const isVerifier = ['manager', 'cno', 'system_admin'].includes(user.role);
  const isAdminOrMgr = ['manager', 'system_admin'].includes(user.role);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadStaffData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [profList, attList, actList] = await Promise.all([
        apiFetch<StaffProfile[]>('/api/staff/profiles'),
        apiFetch<StaffAttendance[]>('/api/attendance'),
        apiFetch<WorkActivityLog[]>('/api/activity-logs'),
      ]);
      setProfiles(profList);
      setAttendance(attList);
      setActivityLogs(actList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff operations data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStaffData();
  }, [user.id]);

  const activeShift = attendance.find((a) => a.user_id === user.id && a.status === 'On Shift');

  const openEditProfile = (p: StaffProfile) => {
    setEditingProfile(p);
    setEditPhone(p.phone || '');
    setEditSpec(p.specialization || '');
    setEditBio(p.bio || '');
    setEditJobTitle(p.job_title || '');
    setEditStaffCode(p.staff_code || '');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/staff/profiles/${editingProfile.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          phone: editPhone || null,
          specialization: editSpec || null,
          bio: editBio || null,
          ...(isAdminOrMgr
            ? { job_title: editJobTitle || null, staff_code: editStaffCode || null }
            : {}),
        }),
      });
      setEditingProfile(null);
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCompetency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compTargetUserId) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/staff/competencies', {
        method: 'POST',
        body: JSON.stringify({
          user_id: compTargetUserId,
          equipment_category: compCategory,
          competency_level: compLevel,
          certification_name: compCertName,
          certified_at: compCertifiedAt || null,
          expires_at: compExpiresAt || null,
        }),
      });
      setCompTargetUserId(null);
      setCompCertName('');
      setCompExpiresAt('');
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record competency.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCompetency = async (id: number) => {
    setBusy(true);
    try {
      await apiFetch(`/api/staff/competencies/${id}`, { method: 'DELETE' });
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete competency.');
    } finally {
      setBusy(false);
    }
  };

  const handleClockIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/attendance/clock-in', {
        method: 'POST',
        body: JSON.stringify({ shift_type: shiftType, notes: shiftNote || null }),
      });
      setShiftNote('');
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/attendance/clock-out', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock-out failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddActivityLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/activity-logs', {
        method: 'POST',
        body: JSON.stringify({
          activity_date: actDate,
          category: actCategory,
          hours_spent: Number(actHours) || 1,
          equipment_id: actEquipmentId ? Number(actEquipmentId) : null,
          summary: actSummary,
        }),
      });
      setActSummary('');
      setActEquipmentId('');
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log activity.');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewActivity = async (logId: number) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/activity-logs/${logId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ note: 'Verified for shift & KPI compliance' }),
      });
      await loadStaffData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review activity log.');
    } finally {
      setBusy(false);
    }
  };

  const categories = Array.from(
    new Set([
      'Life Support',
      'Patient Monitoring',
      'Infusion Therapy',
      'Neonatal Care',
      'Diagnostic Imaging',
      'Laboratory',
      'Surgical',
      ...equipment.map((e) => e.category),
    ])
  ).sort();

  return (
    <div className="space-y-6">
      {/* Mode Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('profiles')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
              tab === 'profiles' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Staff Profiles &amp; Competencies ({profiles.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('attendance')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
              tab === 'attendance' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Attendance &amp; CNO KPI Logs ({activityLogs.length})
          </button>
        </div>

        <div className="text-xs text-slate-500">
          {user.role === 'lead_nurse' && `Department View: ${user.department_name || 'Assigned Ward'}`}
          {user.role === 'cno' && 'Hospital-Wide CNO KPI & Competency Oversight'}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {tab === 'profiles' ? (
        <div className="space-y-4">
          {loading && profiles.length === 0 ? (
            <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ) : (
            profiles.map((p) => {
              const canEditProfile = isAdminOrMgr || p.id === user.id;
              const canAddCompetency = isVerifier || p.id === user.id;
              return (
                <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-teal-800">{ROLE_LABELS[p.role]}</span>
                        {p.department_name && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{p.department_name}</span>
                          </>
                        )}
                        {p.staff_code && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{p.staff_code}</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                        {p.name}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {p.job_title || 'Staff Member'}
                        {p.specialization ? ` · Specialization: ${p.specialization}` : ''}
                      </p>
                      <p className="mt-1 text-xs font-mono text-slate-500">
                        {p.email}
                        {p.phone ? ` · ${p.phone}` : ''}
                      </p>
                      {p.bio && <p className="mt-2 text-xs text-slate-700 max-w-2xl">{p.bio}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canEditProfile && (
                        <button
                          type="button"
                          onClick={() => openEditProfile(p)}
                          className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg"
                        >
                          Edit Profile
                        </button>
                      )}
                      {canAddCompetency && (
                        <button
                          type="button"
                          onClick={() => setCompTargetUserId(p.id)}
                          className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Competency</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 mb-2">
                      <Award className="w-4 h-4 text-teal-700" />
                      <span>Verified Equipment Competency &amp; Certifications ({p.competencies.length})</span>
                    </div>
                    {p.competencies.length === 0 ? (
                      <p className="text-xs text-slate-500">No competency records logged yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                              <th className="py-2 px-3">Equipment Category</th>
                              <th className="py-2 px-3">Level</th>
                              <th className="py-2 px-3">Certification</th>
                              <th className="py-2 px-3">Certified / Expires</th>
                              <th className="py-2 px-3">Verified By</th>
                              <th className="py-2 px-3 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {p.competencies.map((c) => (
                              <tr key={c.id}>
                                <td className="py-2.5 px-3 font-medium text-slate-900">
                                  {c.equipment_category}
                                </td>
                                <td className="py-2.5 px-3 text-teal-800 font-semibold">
                                  {c.competency_level}
                                </td>
                                <td className="py-2.5 px-3 text-slate-700">{c.certification_name}</td>
                                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 tabular-nums">
                                  {c.certified_at || '—'}
                                  {c.expires_at ? ` → ${c.expires_at}` : ''}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {c.verified_by_name || 'Pending verification'}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  {(isVerifier || c.user_id === user.id) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCompetency(c.id)}
                                      className="text-red-600 hover:text-red-800 inline-flex items-center gap-1"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Shift Clock-In / Clock-Out Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
                <Clock className="w-4 h-4" />
                <span>Shift Attendance</span>
              </div>
              <h3 className="mt-1 font-display text-base font-semibold text-slate-900">
                {activeShift
                  ? `Active ${activeShift.shift_type} Shift since ${new Date(activeShift.clock_in_at).toLocaleTimeString()}`
                  : 'Not Clocked In'}
              </h3>
              <p className="text-xs text-slate-500">
                Attendance records and daily work-activity logs feed CNO departmental KPI supervision.
              </p>
            </div>

            {activeShift ? (
              <button
                type="button"
                onClick={handleClockOut}
                disabled={busy}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 self-start lg:self-auto whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                <span>Clock Out Shift</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={shiftType}
                  onChange={(e) => setShiftType(e.target.value as StaffAttendance['shift_type'])}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Morning">Morning Shift</option>
                  <option value="Afternoon">Afternoon Shift</option>
                  <option value="Night">Night Shift</option>
                  <option value="On-Call">On-Call Duty</option>
                </select>
                <input
                  type="text"
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  placeholder="Optional handover note..."
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={handleClockIn}
                  disabled={busy}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Clock In</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Daily Work-Activity Log Submission */}
            <form
              onSubmit={handleAddActivityLog}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ClipboardCheck className="w-4 h-4 text-teal-700" />
                <span>Log Daily Work Activity</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={actDate}
                    onChange={(e) => setActDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Hours Spent *</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="24"
                    required
                    value={actHours}
                    onChange={(e) => setActHours(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Activity Category *</label>
                <select
                  value={actCategory}
                  onChange={(e) => setActCategory(e.target.value as WorkActivityLog['category'])}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Ward Inspection">Ward Inspection</option>
                  <option value="Equipment Check">Equipment Check</option>
                  <option value="Fault Triage">Fault Triage</option>
                  <option value="Preventive Check">Preventive Check</option>
                  <option value="Repair Support">Repair Support</option>
                  <option value="Training">Training</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Linked Device (optional)</label>
                <select
                  value={actEquipmentId}
                  onChange={(e) => setActEquipmentId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">General Ward / Unit Activity</option>
                  {equipment
                    .filter((e) => e.status !== 'Decommissioned')
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.asset_tag} — {e.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Work Summary *</label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={actSummary}
                  onChange={(e) => setActSummary(e.target.value)}
                  placeholder="Describe ward round checks, ventilator pre-use testing, calibration escort, or handover..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg"
              >
                {busy ? 'Submitting...' : 'Submit Activity Log'}
              </button>
            </form>

            {/* Activity Logs + CNO KPI Review Table */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Work-Activity Logs &amp; CNO KPI Sign-Off
                </h3>
                <span className="text-[11px] text-slate-500">
                  {activityLogs.filter((l) => l.cno_reviewed_at).length} / {activityLogs.length} reviewed
                </span>
              </div>
              <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto text-xs">
                {activityLogs.length === 0 ? (
                  <p className="p-8 text-center text-slate-500">No work-activity logs recorded yet.</p>
                ) : (
                  activityLogs.map((log) => (
                    <div key={log.id} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{log.user_name}</span>
                          <span className="text-slate-300">·</span>
                          <span className="text-teal-800 font-medium">{log.category}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {log.activity_date} · {log.hours_spent}h
                          </span>
                        </div>
                        {log.cno_reviewed_at ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Reviewed by {log.cno_reviewer_name || 'CNO'}</span>
                          </span>
                        ) : isVerifier ? (
                          <button
                            type="button"
                            onClick={() => handleReviewActivity(log.id)}
                            disabled={busy}
                            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded inline-flex items-center gap-1"
                          >
                            <UserCheck className="w-3 h-3" />
                            <span>KPI Sign-Off</span>
                          </button>
                        ) : (
                          <span className="text-amber-700 font-medium">Awaiting CNO Review</span>
                        )}
                      </div>
                      <p className="text-slate-700">{log.summary}</p>
                      {(log.equipment_name || log.department_name) && (
                        <p className="text-[11px] font-mono text-slate-500">
                          {log.department_name ? `${log.department_name}` : ''}
                          {log.department_name && log.equipment_name ? ' · ' : ''}
                          {log.equipment_name ? `${log.asset_tag} (${log.equipment_name})` : ''}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Shift Attendance Register Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Staff Shift Attendance Register ({attendance.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Staff Member</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Shift</th>
                    <th className="py-2.5 px-4">Clock In</th>
                    <th className="py-2.5 px-4">Clock Out</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {attendance.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{a.user_name}</div>
                        <div className="text-[11px] text-slate-500">{ROLE_LABELS[a.user_role]}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{a.department_name || 'Hospital-wide'}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-800">{a.shift_type}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums">
                        {new Date(a.clock_in_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums">
                        {a.clock_out_at ? new Date(a.clock_out_at).toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-semibold ${
                            a.status === 'On Shift' ? 'text-teal-700' : 'text-slate-500'
                          }`}
                        >
                          {a.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editingProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Edit Profile — {editingProfile.name}
              </h3>
              <button type="button" onClick={() => setEditingProfile(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3 text-xs">
              {isAdminOrMgr && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Job Title</label>
                    <input
                      value={editJobTitle}
                      onChange={(e) => setEditJobTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Staff Code</label>
                    <input
                      value={editStaffCode}
                      onChange={(e) => setEditStaffCode(e.target.value)}
                      className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block font-medium text-slate-700 mb-1">Phone</label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Specialization</label>
                <input
                  value={editSpec}
                  onChange={(e) => setEditSpec(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Clinical / Technical Bio</label>
                <textarea
                  rows={3}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(null)}
                  className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg"
                >
                  {busy ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Competency Modal */}
      {compTargetUserId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Record Equipment Competency
              </h3>
              <button type="button" onClick={() => setCompTargetUserId(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddCompetency} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Equipment Category *</label>
                <select
                  value={compCategory}
                  onChange={(e) => setCompCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Competency Level *</label>
                <select
                  value={compLevel}
                  onChange={(e) =>
                    setCompLevel(e.target.value as StaffCompetency['competency_level'])
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Trainee">Trainee</option>
                  <option value="Competent">Competent</option>
                  <option value="Specialist">Specialist</option>
                  <option value="Certified Trainer">Certified Trainer</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Certification / Training Title *</label>
                <input
                  required
                  value={compCertName}
                  onChange={(e) => setCompCertName(e.target.value)}
                  placeholder="e.g. Dräger Evita V500 Preventive & Calibration Certification"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Certified Date</label>
                  <input
                    type="date"
                    value={compCertifiedAt}
                    onChange={(e) => setCompCertifiedAt(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={compExpiresAt}
                    onChange={(e) => setCompExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCompTargetUserId(null)}
                  className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg"
                >
                  {busy ? 'Saving...' : 'Save Competency'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
