import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  needsSetup: boolean;
  onEnterPortal: (prefillEmail?: string, mode?: 'login' | 'register') => void;
}

const LOGO_URL = '/src/assets/images/biotrack-logo.png';
const HERO_BACKDROP_URL = '/src/assets/images/hero_hospital_backdrop_1795856581882.jpg';
const HERO_FOCAL_URL = '/src/assets/images/biomed_hospital_hero_1795855254199.jpg';
const NURSE_QR_URL = '/src/assets/images/qr_nurse_scan_1795856583803.jpg';
const BIOMED_WORKSHOP_URL = '/src/assets/images/biomed_engineer_workshop_1795856583992.jpg';
const CLINICAL_BACKDROP_URL = '/src/assets/images/clinical_operations_suite_1795856584129.jpg';

export const LandingPage: React.FC<LandingPageProps> = ({ needsSetup, onEnterPortal }) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const [heroFocalFailed, setHeroFocalFailed] = useState(false);
  const [heroBackdropFailed, setHeroBackdropFailed] = useState(false);
  const [nurseImgFailed, setNurseImgFailed] = useState(false);
  const [workshopImgFailed, setWorkshopImgFailed] = useState(false);
  const [clinicalBgFailed, setClinicalBgFailed] = useState(false);

  return (
    <div className="min-h-dvh w-full bg-slate-50 text-slate-900 flex flex-col overflow-x-clip">
      {/* Top Bar Contract: Brand Wordmark — 4 Nav Links — 1 Primary Action */}
      <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 h-16 flex items-center justify-between gap-6">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            {!logoFailed ? (
              <img
                src={LOGO_URL}
                alt="BioTrack CMMS emblem"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <Activity className="w-6 h-6 text-teal-700 shrink-0" />
            )}
            <span>BioTrack CMMS</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#field-ops" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Field Operations
            </a>
            <a href="#capabilities" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#workflow" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Fault Workflow
            </a>
            <a href="#roles" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Hospital Roles
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onEnterPortal()}
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {needsSetup ? 'Initialize Workspace' : 'Staff Sign In'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 w-full">
        {/* Hero Section with Atmospheric Hospital Background Image */}
        <section className="relative overflow-hidden bg-slate-950 text-white border-b border-slate-800 lg:min-h-[calc(100dvh-4rem)] flex items-center">
          {!heroBackdropFailed && (
            <img
              src={HERO_BACKDROP_URL}
              alt="Hospital intensive care unit corridor and clinical bay"
              referrerPolicy="no-referrer"
              onError={() => setHeroBackdropFailed(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/88 to-slate-900/70"
            aria-hidden="true"
          />

          <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold text-teal-300 tracking-wide">
                  Hospital Biomedical Engineering &amp; Nursing Operations
                </p>
                <h1
                  className="mt-3 font-display font-semibold tracking-tight text-white leading-[1.12] text-balance"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.35rem)' }}
                >
                  Keep critical ward equipment ready when clinicians need it
                </h1>
                <p className="mt-4 text-base text-slate-200 leading-relaxed max-w-xl">
                  Replace paper registers and verbal fault handoffs with a centralized biomedical inventory, QR-driven fault reporting, HOD role approvals, staff competency tracking, and CNO operational KPI review.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterPortal()}
                    className="px-5 py-3 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>{needsSetup ? 'Initialize Hospital Workspace' : 'Sign In to Dashboard'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  {!needsSetup && (
                    <button
                      type="button"
                      onClick={() => onEnterPortal(undefined, 'register')}
                      className="px-4 py-3 border border-slate-600 bg-slate-900/80 hover:bg-slate-800 text-slate-100 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      Request Staff Access
                    </button>
                  )}
                  <PWAInstallButton variant="dark" />
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
                  <span>Role-enforced access</span>
                  <span aria-hidden="true">·</span>
                  <span>Department-scoped nursing views</span>
                  <span aria-hidden="true">·</span>
                  <span>No patient data stored</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                {!heroFocalFailed ? (
                  <div className="h-full min-h-[280px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900">
                    <img
                      src={HERO_FOCAL_URL}
                      alt="Hospital biomedical ventilator and multiparameter patient monitor bay"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroFocalFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-full min-h-[280px] rounded-xl border border-slate-700 bg-slate-900 text-white p-8 flex flex-col justify-between">
                    <Activity className="w-8 h-8 text-teal-400" />
                    <div>
                      <p className="font-display text-lg font-semibold">Biomedical Equipment Control</p>
                      <p className="mt-1 text-xs text-slate-300">
                        Live inventory, fault triage, and scheduled calibration across every ward.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Full-width 4-Column Operational Targets Strip */}
            <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900/85 border border-slate-700/80 rounded-xl p-5">
                <p className="text-xs text-slate-400">Live Status Sync</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">&le; 3 sec</p>
                <p className="mt-1 text-xs text-slate-300">WebSocket push with 15s polling fallback</p>
              </div>
              <div className="bg-slate-900/85 border border-slate-700/80 rounded-xl p-5">
                <p className="text-xs text-slate-400">Point-of-Use Fault Intake</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">&lt; 60 sec</p>
                <p className="mt-1 text-xs text-slate-300">Direct QR scan to device fault form</p>
              </div>
              <div className="bg-slate-900/85 border border-slate-700/80 rounded-xl p-5">
                <p className="text-xs text-slate-400">Critical Fault Escalation</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">15 min</p>
                <p className="mt-1 text-xs text-slate-300">Automatic Out of Service flag &amp; HOD alert</p>
              </div>
              <div className="bg-slate-900/85 border border-slate-700/80 rounded-xl p-5">
                <p className="text-xs text-slate-400">PM &amp; Calibration Alerts</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">7d &amp; 1d</p>
                <p className="mt-1 text-xs text-slate-300">Automated due work orders &amp; overdue list</p>
              </div>
            </div>
          </div>
        </section>

        {/* Field Operations Documentary Photo Showcase */}
        <section id="field-ops" className="w-full bg-slate-50 py-14 lg:py-16 border-b border-slate-200">
          <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
            <div className="max-w-3xl">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-slate-900 text-balance">
                Designed for hospital wards and biomedical workshops
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Bridging clinical staff at the bedside with biomedical engineers at the calibration bench through one synchronized operational ledger.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
              <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className="aspect-[4/3] bg-slate-900 overflow-hidden">
                  {!nurseImgFailed ? (
                    <img
                      src={NURSE_QR_URL}
                      alt="Nurse scanning QR asset tag on a hospital bedside infusion pump"
                      referrerPolicy="no-referrer"
                      onError={() => setNurseImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-300">
                      <QrCode className="w-10 h-10 text-teal-400" />
                      <p className="mt-2 text-xs">Ward QR Fault Reporting</p>
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-semibold text-teal-800">Bedside Nursing Intake</p>
                    <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                      Scan any asset QR tag to report faults in under 60 seconds
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                      Ward nurses and Lead Nurses scan printed device labels from any smartphone to verify active fault status, check out-of-service warnings, or submit a severity-graded fault report with photo evidence.
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
                    Duplicate fault guard · Offline draft sync · Department-scoped visibility
                  </div>
                </div>
              </article>

              <article className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <div className="aspect-[4/3] bg-slate-900 overflow-hidden">
                  {!workshopImgFailed ? (
                    <img
                      src={BIOMED_WORKSHOP_URL}
                      alt="Biomedical engineer calibrating a mechanical ventilator on an engineering bench"
                      referrerPolicy="no-referrer"
                      onError={() => setWorkshopImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-300">
                      <Wrench className="w-10 h-10 text-teal-400" />
                      <p className="mt-2 text-xs">Biomedical Engineering Bench</p>
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-semibold text-teal-800">Clinical Engineering Workshop</p>
                    <h3 className="mt-1 font-display text-lg font-semibold text-slate-900">
                      Track repairs, spare parts, calibration dates, and competencies
                    </h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                      Biomedical engineers accept work orders, flag jobs Awaiting Parts when replacement sensors are ordered, deduct spare parts stock automatically, and log verified equipment certifications.
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
                    MTTR tracking · Automatic PM rescheduling · Spare parts reorder alerts
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Core Capabilities Bento */}
        <section id="capabilities" className="w-full bg-white py-14 lg:py-16">
          <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
            <div className="max-w-3xl">
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-slate-900 text-balance">
                Built around biomedical unit &amp; nursing workflows
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Every device record, repair action, staff competency, shift activity log, and calibration date stays connected in one auditable ledger.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    01. Centralized Device Register &amp; Printable QR Labels
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Track asset tags, serial numbers, manufacturer specs, warranty expiry, criticality, and hierarchical ward locations. Generate printable QR labels that open the device record or quick fault form directly on a clinician&apos;s phone.
                  </p>
                </div>
                <div className="mt-5 pt-4 border-t border-slate-200 flex items-center gap-3 text-xs text-slate-600">
                  <QrCode className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Supports CSV register import and preserves full history on decommissioned assets</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  02. Staff Onboarding &amp; HOD Approval
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  New staff register with their requested role and ward. Accounts remain under review until approved by the Biomedical Head / HOD or System Admin.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  03. Staff Profiles, Attendance &amp; CNO KPI Review
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Maintain verified equipment competency records, shift clock-in/clock-out registers, and daily work-activity logs reviewed by the Chief Nursing Officer.
                </p>
              </div>

              <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    04. Live KPI Reports, MTTR Trends &amp; Immutable Audit Trail
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Compute Mean Time To Repair (MTTR) trends, faults by priority, engineer workload, device downtime hours, preventive maintenance compliance, and repeat-failure watchlists. Export filtered reports to CSV or print-ready PDF.
                  </p>
                </div>
                <div className="mt-5 pt-4 border-t border-slate-200 flex items-center gap-3 text-xs text-slate-600">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Append-only audit log records every login, role approval, relocation, and status change</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Fault Workflow Section with Scrimmed Background Photo */}
        <section id="workflow" className="relative overflow-hidden border-t border-slate-800 bg-slate-950 text-white py-16">
          {!clinicalBgFailed && (
            <img
              src={CLINICAL_BACKDROP_URL}
              alt="Hospital diagnostic imaging and clinical operations control room"
              referrerPolicy="no-referrer"
              onError={() => setClinicalBgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-25"
            />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-b from-slate-950/92 via-slate-950/88 to-slate-950/95"
            aria-hidden="true"
          />

          <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14">
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
              Enforced Fault-to-Resolution Lifecycle
            </h2>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
              Every state transition updates device availability automatically and notifies the reporter, Lead Nurse, CNO, and biomedical team in real time.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
              {[
                { step: '1. Reported', desc: 'Nurse or staff logs fault. Critical severity marks device Out of Service.' },
                { step: '2. Assigned', desc: 'Biomedical Head assigns technician and opens corrective work order.' },
                { step: '3. In Progress', desc: 'Technician accepts job; device status shifts to Under Maintenance.' },
                { step: '4. Awaiting Parts', desc: 'Technician pauses repair pending replacement components and notifies HOD.' },
                { step: '5. Resolved', desc: 'Technician logs findings, action taken, hours, and spare parts used.' },
                { step: '6. Closed', desc: 'Reporter, CNO, or HOD confirms fix (or reopens within 7 days); device returns Active.' },
              ].map((item) => (
                <div key={item.step} className="bg-slate-900/85 border border-slate-700/80 rounded-xl p-4">
                  <p className="text-xs font-semibold text-teal-300">{item.step}</p>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Roles & Admin Access Guide */}
        <section id="roles" className="w-full border-t border-slate-200 bg-white py-14 lg:py-16">
          <div id="admin-access" className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-slate-900">
                  How to Access the Admin &amp; Hospital Role Dashboards
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                  Sign in with an approved staff account matching your hospital role, or submit a new access request for HOD approval. All permissions and department scopes are enforced on the server.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterPortal('admin@biotrack.hospital')}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap self-start"
              >
                <ShieldCheck className="w-4 h-4 text-teal-400" />
                <span>Sign In as System Admin</span>
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Staff Email</th>
                      <th className="py-3 px-4">Primary Capabilities</th>
                      <th className="py-3 px-4 text-right">Quick Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {[
                      {
                        role: 'System Admin',
                        email: 'admin@biotrack.hospital',
                        desc: 'Full Admin & Audit Console: approve staff requests, manage users/roles, locations hierarchy, and audit logs.',
                      },
                      {
                        role: 'Biomedical Head / Manager',
                        email: 'manager@biotrack.hospital',
                        desc: 'Approve pending staff roles, assign faults, manage equipment & PM plans, spare parts, and KPI reports.',
                      },
                      {
                        role: 'Chief Nursing Officer (CNO)',
                        email: 'cno@biotrack.hospital',
                        desc: 'Hospital-wide nursing operations, fault oversight, KPI analytics, staff competency profiles, and shift log sign-off.',
                      },
                      {
                        role: 'Lead Nurse (ICU)',
                        email: 'lead.icu@biotrack.hospital',
                        desc: 'Department-scoped inventory, ward fault monitoring, PM schedules, and ward staff attendance/activity logs.',
                      },
                      {
                        role: 'Biomedical Technician',
                        email: 'tech1@biotrack.hospital',
                        desc: 'Update repair status (including Awaiting Parts), log findings, consume spare parts, and record competencies.',
                      },
                      {
                        role: 'Nurse / Clinical Staff',
                        email: 'clinical@biotrack.hospital',
                        desc: 'Scan QR labels, report faults in under 60 seconds, clock shift attendance, and log ward equipment checks.',
                      },
                      {
                        role: 'Hospital Administrator',
                        email: 'director@biotrack.hospital',
                        desc: 'Read-only Executive Dashboard: equipment age distribution, fleet replacement value, downtime, and audit log.',
                      },
                    ].map((row) => (
                      <tr key={row.email} className="hover:bg-slate-50">
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {row.role}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-teal-800 whitespace-nowrap">
                          {row.email}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{row.desc}</td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onEnterPortal(needsSetup ? undefined : row.email)}
                            className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold rounded-md inline-flex items-center gap-1"
                          >
                            <span>Sign In</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {!needsSetup && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-xs text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">Navigating to Admin &amp; Approval Controls:</span>{' '}
                  Sign in with <span className="font-mono">admin@biotrack.hospital</span> or <span className="font-mono">manager@biotrack.hospital</span>, then open <strong>Admin &amp; Audit</strong> (or <strong>Approvals &amp; Audit</strong>) in the sidebar to approve pending staff registrations, manage hospital locations, and inspect the immutable audit log.
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Proper Structured Institutional Footer */}
      <footer className="w-full bg-slate-950 text-slate-300 border-t border-slate-800">
        <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <div className="inline-flex items-center gap-3">
              {!logoFailed ? (
                <img
                  src={LOGO_URL}
                  alt="BioTrack CMMS logo"
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-lg object-cover border border-slate-700"
                />
              ) : (
                <Activity className="w-6 h-6 text-teal-400" />
              )}
              <span className="font-display text-lg font-bold text-white">BioTrack CMMS</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
              Centralized biomedical equipment inventory, preventive maintenance scheduling, and real-time fault tracking platform engineered for hospital clinical and biomedical teams.
            </p>
            <p className="text-xs text-slate-500">
              BSc Software Engineering Project · Adeboye Omotolani Emmanuel (MIVA Open University) · Supervised by Dr. Engr. Bolaji A. Omodunbi
            </p>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-xs">
            <p className="font-semibold text-white">Navigation</p>
            <ul className="space-y-2 text-slate-400">
              <li>
                <a href="#field-ops" className="hover:text-white transition-colors">Field Operations</a>
              </li>
              <li>
                <a href="#capabilities" className="hover:text-white transition-colors">Capabilities</a>
              </li>
              <li>
                <a href="#workflow" className="hover:text-white transition-colors">Fault Workflow</a>
              </li>
              <li>
                <a href="#roles" className="hover:text-white transition-colors">Hospital Roles</a>
              </li>
              <li>
                <a href="#admin-access" className="hover:text-white transition-colors">Admin Guide</a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-2.5 text-xs">
            <p className="font-semibold text-white">System Modules</p>
            <ul className="space-y-2 text-slate-400">
              <li>Equipment Register &amp; QR Labels</li>
              <li>Fault Triage &amp; Work Orders</li>
              <li>Preventive &amp; Calibration Plans</li>
              <li>Staff Competency &amp; CNO KPI Review</li>
              <li>Immutable Audit Trail</li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-xs">
            <p className="font-semibold text-white">Portal Access</p>
            <div className="flex flex-col items-start gap-2">
              <button
                type="button"
                onClick={() => onEnterPortal()}
                className="text-teal-300 hover:text-teal-200 font-semibold transition-colors"
              >
                Staff Sign In
              </button>
              {!needsSetup && (
                <button
                  type="button"
                  onClick={() => onEnterPortal(undefined, 'register')}
                  className="text-slate-300 hover:text-white transition-colors"
                >
                  Request Staff Access
                </button>
              )}
              <button
                type="button"
                onClick={() => onEnterPortal('admin@biotrack.hospital')}
                className="text-slate-300 hover:text-white transition-colors"
              >
                System Admin Portal
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800/80">
          <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <p>&copy; 2026 BioTrack CMMS · Hospital Biomedical Equipment Management System</p>
            <p>Authorized hospital staff access only · Zero patient data stored</p>
          </div>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
};
