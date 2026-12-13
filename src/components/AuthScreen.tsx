import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Clock,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { ApiError, apiFetch, setAuthToken } from '../lib/api';
import type { User, UserRole } from '../types';

interface DepartmentOption {
  id: number;
  name: string;
  type: string;
}

interface AuthScreenProps {
  needsSetup: boolean;
  envPasscodeConfigured: boolean;
  prefillEmail?: string;
  initialMode?: 'login' | 'register';
  onBackToLanding?: () => void;
  onAuthenticated: (user: User, token: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  needsSetup,
  envPasscodeConfigured,
  prefillEmail = '',
  initialMode = 'login',
  onBackToLanding,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'pending' | 'reset-request' | 'reset-complete'>(initialMode);

  // Setup state
  const [setupName, setSetupName] = useState('Adeboye Omotolani Emmanuel');
  const [setupEmail, setSetupEmail] = useState('admin@biotrack.hospital');
  const [setupPassword, setSetupPassword] = useState('');
  const [seedSampleData, setSeedSampleData] = useState(true);
  const [createDemoUsers, setCreateDemoUsers] = useState(true);

  // Login state
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState('');

  // Self-registration state
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regRole, setRegRole] = useState<Extract<UserRole, 'clinical' | 'lead_nurse' | 'cno' | 'technician'>>('clinical');
  const [regDepartmentId, setRegDepartmentId] = useState<string>('');
  const [regJobTitle, setRegJobTitle] = useState('');
  const [regSpecialization, setRegSpecialization] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [pendingMessage, setPendingMessage] = useState<string>(
    'Your staff account is pending verification by the Biomedical Head / HOD or System Administrator.'
  );

  // Reset state
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (prefillEmail) {
      setEmail(prefillEmail);
    }
  }, [prefillEmail]);

  useEffect(() => {
    if (!needsSetup) {
      apiFetch<DepartmentOption[]>('/api/auth/departments')
        .then((list) => {
          setDepartments(list);
          if (list.length > 0 && !regDepartmentId) {
            setRegDepartmentId(String(list[0].id));
          }
        })
        .catch(() => {});
    }
  }, [needsSetup]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          name: setupName,
          email: setupEmail,
          password: envPasscodeConfigured ? undefined : setupPassword,
          seedSampleData,
          createDemoUsers,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize workspace.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PENDING_APPROVAL') {
        setPendingMessage(err.message);
        setMode('pending');
      } else {
        setError(err instanceof Error ? err.message : 'Invalid email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ status: string; message: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: regName,
          email: regEmail,
          phone: regPhone || null,
          requested_role: regRole,
          department_id: regDepartmentId ? Number(regDepartmentId) : null,
          job_title: regJobTitle || null,
          specialization: regSpecialization || null,
          password: regPassword,
        }),
      });
      setPendingMessage(res.message);
      setMode('pending');
      setRegPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit staff registration.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-request', {
        method: 'POST',
        body: JSON.stringify({ email: resetEmail }),
      });
      setNotice(res.message);
      setMode('reset-complete');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request password reset.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, password: newPassword }),
      });
      setNotice(res.message);
      setMode('login');
      setResetToken('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Clinical Identity Column (compact bar on mobile, full panel on desktop) */}
      <div className="lg:w-5/12 bg-slate-900 text-slate-100 px-4 py-3.5 sm:px-6 sm:py-4 lg:p-14 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 text-teal-400">
              <img
                src="/src/assets/images/biotrack-logo.png"
                alt="BioTrack CMMS logo"
                referrerPolicy="no-referrer"
                className="w-8 h-8 lg:w-9 lg:h-9 rounded-lg object-cover border border-slate-700 bg-white shrink-0"
              />
              <span className="font-display text-lg lg:text-xl font-bold tracking-tight text-white">
                BioTrack CMMS
              </span>
            </div>
            <span className="lg:hidden text-[11px] font-medium text-slate-300">
              Hospital Staff Portal
            </span>
          </div>

          <h1 className="hidden lg:block mt-10 font-display text-3xl lg:text-4xl font-semibold tracking-tight text-white text-balance leading-tight">
            Centralized Biomedical Inventory &amp; Real-Time Fault Tracking
          </h1>
          <p className="hidden lg:block mt-4 text-sm lg:text-base text-slate-300 leading-relaxed max-w-md">
            One authoritative record for every ventilator, patient monitor, infusion pump, and imaging unit across hospital wards—with QR-driven fault reporting, nursing unit scoping, and scheduled preventive maintenance.
          </p>
        </div>

        <div className="hidden lg:block mt-10 pt-8 border-t border-slate-800 space-y-4 text-xs text-slate-400">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-semibold text-slate-200">HOD Role Approval</p>
              <p className="mt-1">New staff registrations enter pending review until approved by the Biomedical Head or Admin.</p>
            </div>
            <div>
              <p className="font-semibold text-slate-200">Role-Enforced Workflow</p>
              <p className="mt-1">Every status transition, competency record, and shift KPI log is audited.</p>
            </div>
          </div>
          <p className="pt-2 text-slate-500">
            Hospital Biomedical Engineering Unit · Staff access only (no patient data stored)
          </p>
        </div>
      </div>

      {/* Right Auth / Setup Form Column */}
      <div className="flex-1 flex items-start sm:items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-8">
          {needsSetup ? (
            <>
              <div className="flex items-center gap-2 text-teal-700 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>Initial System Setup</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-semibold text-slate-900">
                Initialize Hospital Workspace
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Create the primary System Administrator account to configure BioTrack CMMS.
              </p>

              {error && (
                <div className="mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleBootstrap} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Administrator Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={setupName}
                      onChange={(e) => setSetupName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent"
                    />
                  </div>
                </div>

                {!envPasscodeConfigured && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Administrator Password (min. 8 characters)
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="Choose a strong password"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent"
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 space-y-2.5 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={seedSampleData}
                      onChange={(e) => setSeedSampleData(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      Load sample hospital equipment register (12 biomedical devices across ICU, Theatre, NICU, Radiology &amp; Lab, plus faults and PM plans)
                    </span>
                  </label>

                  {seedSampleData && (
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createDemoUsers}
                        onChange={(e) => setCreateDemoUsers(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>
                        Create staff accounts for all hospital roles (<span className="font-mono">manager@</span>, <span className="font-mono">cno@</span>, <span className="font-mono">lead.icu@</span>, <span className="font-mono">tech1@</span>, <span className="font-mono">clinical@</span>, <span className="font-mono">director@biotrack.hospital</span>) using your chosen password
                      </span>
                    </label>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 py-2.5 px-4 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{loading ? 'Initializing...' : 'Initialize BioTrack Workspace'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : mode === 'pending' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-amber-700 text-xs font-semibold">
                <Clock className="w-4 h-4" />
                <span>Staff Access Pending</span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Account Under Review
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">{pendingMessage}</p>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                <p className="font-semibold">What happens next?</p>
                <p>
                  1. The Biomedical Head / HOD or System Admin reviews your requested hospital role and assigned department under <strong>Role Requests</strong>.
                </p>
                <p>
                  2. Once approved, you can sign in immediately using your registered email and password.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setMode('login');
                }}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
              >
                Return to Staff Sign In
              </button>
            </div>
          ) : mode === 'register' ? (
            <>
              <div className="flex items-center justify-between mb-3">
                {onBackToLanding ? (
                  <button
                    type="button"
                    onClick={onBackToLanding}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    &larr; Back to Overview
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Already approved? Sign In
                </button>
              </div>

              <div className="flex items-center gap-2 text-teal-700 text-xs font-semibold">
                <UserPlus className="w-4 h-4" />
                <span>Staff Onboarding</span>
              </div>
              <h2 className="mt-1 font-display text-2xl font-semibold text-slate-900">
                Request Staff Access
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                New accounts remain pending until verified by the Biomedical Head / HOD.
              </p>

              {error && (
                <div className="mt-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleRegister} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Nurse Tolu Adeyemi"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Work Email *</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@hospital.org"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+234..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Requested Role *</label>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as typeof regRole)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="clinical">Nurse / Clinical Staff</option>
                      <option value="lead_nurse">Lead Nurse (Department Head)</option>
                      <option value="cno">Chief Nursing Officer (CNO)</option>
                      <option value="technician">Biomedical Technician</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Ward / Department</label>
                    <select
                      value={regDepartmentId}
                      onChange={(e) => setRegDepartmentId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Hospital-wide / Unassigned</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Job Title</label>
                    <input
                      type="text"
                      value={regJobTitle}
                      onChange={(e) => setRegJobTitle(e.target.value)}
                      placeholder="e.g. ICU Ward Matron"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Specialization</label>
                    <input
                      type="text"
                      value={regSpecialization}
                      onChange={(e) => setRegSpecialization(e.target.value)}
                      placeholder="e.g. Critical Care Monitoring"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Password (min. 8 characters) *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Choose a password"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{loading ? 'Submitting Request...' : 'Submit Access Request'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : mode === 'login' ? (
            <>
              <div className="flex items-center justify-between mb-3">
                {onBackToLanding ? (
                  <button
                    type="button"
                    onClick={onBackToLanding}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    &larr; Back to Overview
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('register');
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Request Staff Access
                </button>
              </div>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Staff Sign In
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter your hospital staff email and password to continue.
              </p>

              {error && (
                <div className="mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}
              {notice && (
                <div className="mt-4 p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800">
                  {notice}
                </div>
              )}

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@biotrack.hospital"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      id="login-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-transparent"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
                <div className="text-[11px] text-slate-500">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium text-slate-700">Quick fill demo accounts (Pass: <code className="text-teal-700 font-bold">biotrack2026</code>):</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiFetch<{ message: string }>('/api/auth/reset-demo-passwords', { method: 'POST' });
                          setNotice(res.message);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to reset demo passwords.');
                        }
                      }}
                      className="text-[10px] text-teal-700 hover:underline font-semibold"
                    >
                      Reset Passwords to biotrack2026
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[
                      { label: 'System Admin', email: 'admin@biotrack.hospital' },
                      { label: 'Biomed HOD', email: 'manager@biotrack.hospital' },
                      { label: 'CNO', email: 'cno@biotrack.hospital' },
                      { label: 'Lead Nurse (ICU)', email: 'lead.icu@biotrack.hospital' },
                      { label: 'Technician', email: 'tech1@biotrack.hospital' },
                      { label: 'Nurse', email: 'clinical@biotrack.hospital' },
                      { label: 'Hospital Admin', email: 'director@biotrack.hospital' },
                    ].map((r) => (
                      <button
                        key={r.email}
                        type="button"
                        onClick={() => {
                          setEmail(r.email);
                          setPassword('biotrack2026');
                        }}
                        className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded hover:bg-slate-50 text-slate-700"
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setMode('reset-request');
                    }}
                    className="text-teal-700 hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                  <span className="text-slate-400">30m inactivity timeout</span>
                </div>
              </div>
            </>
          ) : mode === 'reset-request' ? (
            <>
              <div className="flex items-center gap-2 text-teal-700 text-xs font-semibold">
                <KeyRound className="w-4 h-4" />
                <span>Password Recovery</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-semibold text-slate-900">
                Request Reset Token
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Enter your staff email to generate a single-use 15-minute reset token. Contact your System Admin if email delivery is disabled.
              </p>

              {error && (
                <div className="mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleResetRequest} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Staff Email
                  </label>
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg"
                >
                  {loading ? 'Sending...' : 'Request Reset Link'}
                </button>
              </form>

              <div className="mt-4 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="text-slate-600 hover:text-slate-900 font-medium"
                >
                  Back to Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('reset-complete')}
                  className="text-teal-700 hover:underline font-medium"
                >
                  Already have a token?
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Set New Password
              </h2>
              {notice && (
                <div className="mt-3 p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800">
                  {notice}
                </div>
              )}
              {error && (
                <div className="mt-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}
              <form onSubmit={handleResetComplete} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Single-Use Reset Token
                  </label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    New Password (min. 8 characters)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg"
                >
                  {loading ? 'Updating...' : 'Update Password'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="mt-4 text-xs text-slate-600 hover:text-slate-900 font-medium"
              >
                Back to Sign In
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
