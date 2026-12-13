import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  QrCode,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';

interface LandingPageProps {
  needsSetup: boolean;
  onEnterPortal: (prefillEmail?: string, mode?: 'login' | 'register') => void;
}

const LOGO_URL = '/src/assets/images/biotrack-logo.png';
const HERO_BACKDROP_URL = '/src/assets/images/hero_medical_backdrop_1795861272963.jpg';
const HERO_FOCAL_URL = '/src/assets/images/biomed_hospital_hero_1795855254199.jpg';
const NURSE_QR_URL = '/src/assets/images/qr_nurse_scan_1795856583803.jpg';
const BIOMED_WORKSHOP_URL = '/src/assets/images/biomed_engineer_workshop_1795856583992.jpg';
const CLINICAL_BACKDROP_URL = '/src/assets/images/clinical_operations_suite_1795856584129.jpg';

const EASE_CURVE = [0.16, 1, 0.3, 1] as const;

const heroContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.075,
      delayChildren: 0.05,
    },
  },
};

const heroItemVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.5,
      ease: EASE_CURVE,
    },
  },
};

interface WorkflowStage {
  step: string;
  shortLabel: string;
  desc: string;
  actor: string;
  deviceStatus: string;
  realtimeEffect: string;
}

const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    step: '1. Reported',
    shortLabel: 'Reported',
    desc: 'Nurse or clinical staff scans the device QR tag and logs the issue. Critical severity immediately flags the unit Out of Service.',
    actor: 'Nurse / Lead Nurse / Clinical Staff',
    deviceStatus: 'Out of Service (Critical) or Fault Open',
    realtimeEffect: 'Live alert pushed to Biomedical Head (HOD), CNO, and ward Lead Nurse within 3 seconds.',
  },
  {
    step: '2. Assigned',
    shortLabel: 'Assigned',
    desc: 'Biomedical Head reviews incoming triage priority, assigns a qualified biomedical engineer, and links a corrective work order.',
    actor: 'Biomedical Head / Manager',
    deviceStatus: 'Pending Engineer Dispatch',
    realtimeEffect: 'Work order appears on the assigned technician queue with full device service history.',
  },
  {
    step: '3. In Progress',
    shortLabel: 'In Progress',
    desc: 'Technician accepts the work order at the bedside or workshop and transitions the equipment record into active repair.',
    actor: 'Assigned Biomedical Technician',
    deviceStatus: 'Under Maintenance',
    realtimeEffect: 'Reporting nurse and ward Lead Nurse see active repair status in real time.',
  },
  {
    step: '4. Awaiting Parts',
    shortLabel: 'Awaiting Parts',
    desc: 'When replacement sensors, batteries, or boards must be ordered, the technician pauses the job cleanly with part notes.',
    actor: 'Biomedical Technician',
    deviceStatus: 'Under Maintenance (Parts Pending)',
    realtimeEffect: 'HOD and CNO receive parts-hold notification so clinical wards can plan backup units.',
  },
  {
    step: '5. Resolved',
    shortLabel: 'Resolved',
    desc: 'Technician logs root findings, corrective action, repair duration, and spare parts consumed (automatically deducting stock).',
    actor: 'Biomedical Technician',
    deviceStatus: 'Ready for Clinical Sign-Off',
    realtimeEffect: 'Reporter, Lead Nurse, and CNO are notified to confirm equipment readiness on the ward.',
  },
  {
    step: '6. Closed',
    shortLabel: 'Closed',
    desc: 'Reporter, CNO, or HOD verifies repair completion (with a 7-day reopen safeguard if the fault recurs) and returns the unit to service.',
    actor: 'Reporter / CNO / Biomedical Head',
    deviceStatus: 'Active',
    realtimeEffect: 'MTTR metrics and audit logs lock cleanly; device returns Active across all ward views.',
  },
];

type RoleCategory = 'all' | 'clinical' | 'biomed' | 'admin';

const ROLE_ROWS: Array<{
  role: string;
  email: string;
  category: Exclude<RoleCategory, 'all'>;
  desc: string;
}> = [
  {
    role: 'System Admin',
    email: 'admin@biotrack.hospital',
    category: 'admin',
    desc: 'Full Admin & Audit Console: approve staff requests, manage users/roles, locations hierarchy, and audit logs.',
  },
  {
    role: 'Biomedical Head / Manager',
    email: 'manager@biotrack.hospital',
    category: 'biomed',
    desc: 'Approve pending staff roles, assign faults, manage equipment & PM plans, spare parts, and KPI reports.',
  },
  {
    role: 'Chief Nursing Officer (CNO)',
    email: 'cno@biotrack.hospital',
    category: 'clinical',
    desc: 'Hospital-wide nursing operations, fault oversight, KPI analytics, staff competency profiles, and shift log sign-off.',
  },
  {
    role: 'Lead Nurse (ICU)',
    email: 'lead.icu@biotrack.hospital',
    category: 'clinical',
    desc: 'Department-scoped inventory, ward fault monitoring, PM schedules, and ward staff attendance/activity logs.',
  },
  {
    role: 'Biomedical Technician',
    email: 'tech1@biotrack.hospital',
    category: 'biomed',
    desc: 'Update repair status (including Awaiting Parts), log findings, consume spare parts, and record competencies.',
  },
  {
    role: 'Nurse / Clinical Staff',
    email: 'clinical@biotrack.hospital',
    category: 'clinical',
    desc: 'Scan QR labels, report faults in under 60 seconds, clock shift attendance, and log ward equipment checks.',
  },
  {
    role: 'Hospital Administrator',
    email: 'director@biotrack.hospital',
    category: 'admin',
    desc: 'Read-only Executive Dashboard: equipment age distribution, fleet replacement value, downtime, and audit log.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ needsSetup, onEnterPortal }) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const [heroFocalFailed, setHeroFocalFailed] = useState(false);
  const [heroBackdropFailed, setHeroBackdropFailed] = useState(false);
  const [nurseImgFailed, setNurseImgFailed] = useState(false);
  const [workshopImgFailed, setWorkshopImgFailed] = useState(false);
  const [clinicalBgFailed, setClinicalBgFailed] = useState(false);

  const [scrolled, setScrolled] = useState(false);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [roleFilter, setRoleFilter] = useState<RoleCategory>('all');

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const filteredRoles =
    roleFilter === 'all' ? ROLE_ROWS : ROLE_ROWS.filter((r) => r.category === roleFilter);

  const currentStage = WORKFLOW_STAGES[activeStageIdx];

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh w-full bg-slate-50 text-slate-900 flex flex-col overflow-x-clip">
        {/* Top Bar Contract: Brand Wordmark — 4 Nav Links — 1 Primary Action */}
        <header
          className={`sticky top-0 z-40 w-full backdrop-blur-md transition-all duration-200 border-b ${
            scrolled
              ? 'bg-white/95 border-slate-200 shadow-sm'
              : 'bg-white/90 border-slate-200/80'
          }`}
        >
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
              <a
                href="#field-ops"
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Field Operations
              </a>
              <a
                href="#capabilities"
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Capabilities
              </a>
              <a
                href="#workflow"
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Fault Workflow
              </a>
              <a
                href="#roles"
                className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Hospital Roles
              </a>
            </nav>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => onEnterPortal()}
                className="px-4 py-2 bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {needsSetup ? 'Initialize Workspace' : 'Staff Sign In'}
              </button>
            </div>
          </div>
        </header>

        <main id="top" className="flex-1 w-full">
          {/* Hero Section with Atmospheric Hospital Background & Precision ECG Motion */}
          <section className="relative overflow-hidden bg-slate-950 text-white border-b border-slate-800 lg:min-h-[calc(100dvh-4rem)] flex items-center">
            {!heroBackdropFailed && (
              <motion.img
                src={HERO_BACKDROP_URL}
                alt="Hospital intensive care unit corridor and clinical equipment bay"
                referrerPolicy="no-referrer"
                onError={() => setHeroBackdropFailed(true)}
                initial={{ scale: 1.06, opacity: 0.2 }}
                animate={{ scale: 1, opacity: 0.48 }}
                transition={{ duration: 1.25, ease: EASE_CURVE }}
                className="absolute inset-0 w-full h-full object-cover object-center"
              />
            )}
            <div
              className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-950/48"
              aria-hidden="true"
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-slate-950/40"
              aria-hidden="true"
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'radial-gradient(ellipse at 78% 30%, rgba(15, 118, 110, 0.22), transparent 58%)',
              }}
              aria-hidden="true"
            />

            <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-12 items-stretch">
                <motion.div
                  variants={heroContainerVariants}
                  initial="hidden"
                  animate="visible"
                  className="lg:col-span-6 flex flex-col justify-center"
                >
                  <motion.p
                    variants={heroItemVariants}
                    className="text-xs font-semibold text-teal-300 tracking-wide"
                  >
                    Hospital Biomedical Engineering &amp; Nursing Operations
                  </motion.p>
                  <motion.h1
                    variants={heroItemVariants}
                    className="mt-3 font-display font-semibold tracking-tight text-white leading-[1.1] text-balance"
                    style={{ fontSize: 'clamp(2.2rem, 4vw, 3.5rem)' }}
                  >
                    Keep critical ward equipment ready when clinicians need it
                  </motion.h1>
                  <motion.p
                    variants={heroItemVariants}
                    className="mt-4 text-base text-slate-200 leading-relaxed max-w-xl"
                  >
                    Replace paper registers and verbal fault handoffs with a centralized biomedical inventory, QR-driven fault reporting, HOD role approvals, staff competency tracking, and CNO operational KPI review.
                  </motion.p>

                  {/* Animated Clinical ECG Waveform Accent */}
                  <motion.div
                    variants={heroItemVariants}
                    className="mt-5 max-w-md overflow-hidden"
                    aria-hidden="true"
                  >
                    <svg
                      viewBox="0 0 360 36"
                      className="w-full h-7 text-teal-400/75"
                      fill="none"
                    >
                      <path
                        d="M0 20 H112 L124 20 L132 14 L140 28 L150 4 L160 32 L168 17 L176 20 H360"
                        stroke="currentColor"
                        strokeOpacity="0.16"
                        strokeWidth="1.5"
                      />
                      <motion.path
                        d="M0 20 H112 L124 20 L132 14 L140 28 L150 4 L160 32 L168 17 L176 20 H360"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: 0, opacity: 0.35 }}
                        animate={{ pathLength: 1, opacity: [0.45, 0.95, 0.45] }}
                        transition={{
                          pathLength: { duration: 1.6, ease: EASE_CURVE },
                          opacity: { duration: 3.2, repeat: Infinity, ease: 'easeInOut' },
                        }}
                      />
                    </svg>
                  </motion.div>

                  <motion.div
                    variants={heroItemVariants}
                    className="mt-6 flex flex-wrap items-center gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onEnterPortal()}
                      className="px-5 py-3 bg-teal-600 hover:bg-teal-500 active:scale-[0.98] text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer shadow-sm"
                    >
                      <span>{needsSetup ? 'Initialize Hospital Workspace' : 'Sign In to Dashboard'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    {!needsSetup && (
                      <button
                        type="button"
                        onClick={() => onEnterPortal(undefined, 'register')}
                        className="px-4 py-3 border border-slate-600 bg-slate-900/80 hover:bg-slate-800 active:scale-[0.98] text-slate-100 text-sm font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer"
                      >
                        Request Staff Access
                      </button>
                    )}
                    <PWAInstallButton variant="dark" />
                  </motion.div>

                  <motion.div
                    variants={heroItemVariants}
                    className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300"
                  >
                    <span>Role-enforced access</span>
                    <span aria-hidden="true">·</span>
                    <span>Department-scoped nursing views</span>
                    <span aria-hidden="true">·</span>
                    <span>No patient data stored</span>
                  </motion.div>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 22, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.7, delay: 0.14, ease: EASE_CURVE }}
                  className="lg:col-span-6"
                >
                  {!heroFocalFailed ? (
                    <div className="group relative h-full min-h-[280px] lg:min-h-[400px] rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900">
                      <img
                        src={HERO_FOCAL_URL}
                        alt="Hospital biomedical ventilator and multiparameter patient monitor bay"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroFocalFailed(true)}
                        className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                      />
                      <div
                        className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent p-5 sm:p-6"
                        aria-hidden="true"
                      >
                        <p className="text-xs font-semibold text-teal-300">
                          Critical Care Equipment Bay
                        </p>
                        <p className="mt-1 text-sm text-slate-100">
                          Unified asset register, live fault escalation, and scheduled calibration alerts across hospital wards.
                        </p>
                      </div>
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
                </motion.div>
              </div>

              {/* Full-width 4-Column Operational Targets Strip */}
              <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Live Status Sync',
                    metric: '≤ 3 sec',
                    detail: 'WebSocket push with 15s polling fallback',
                  },
                  {
                    label: 'Point-of-Use Fault Intake',
                    metric: '< 60 sec',
                    detail: 'Direct QR scan to device fault form',
                  },
                  {
                    label: 'Critical Fault Escalation',
                    metric: '15 min',
                    detail: 'Automatic Out of Service flag & HOD alert',
                  },
                  {
                    label: 'PM & Calibration Alerts',
                    metric: '7d & 1d',
                    detail: 'Automated due work orders & overdue list',
                  },
                ].map((stat, idx) => (
                  <motion.div
                    key={stat.label}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: 0.16 + idx * 0.06, ease: EASE_CURVE }}
                    className="group relative overflow-hidden bg-slate-900/85 border border-slate-700/80 hover:border-teal-500/50 rounded-xl p-5 transition-all duration-200 hover:-translate-y-1"
                  >
                    <div
                      className="absolute inset-x-0 top-0 h-0.5 bg-teal-400 origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
                      aria-hidden="true"
                    />
                    <p className="text-xs text-slate-400">{stat.label}</p>
                    <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
                      {stat.metric}
                    </p>
                    <p className="mt-1 text-xs text-slate-300">{stat.detail}</p>
                  </motion.div>
                ))}
              </div>
            </div>
          </section>

          {/* Field Operations Documentary Photo Showcase */}
          <section id="field-ops" className="w-full bg-slate-50 py-14 lg:py-16 border-b border-slate-200">
            <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, ease: EASE_CURVE }}
                className="max-w-3xl"
              >
                <h2 className="font-display text-2xl lg:text-3xl font-semibold text-slate-900 text-balance">
                  Designed for hospital wards and biomedical workshops
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Bridging clinical staff at the bedside with biomedical engineers at the calibration bench through one synchronized operational ledger.
                </p>
              </motion.div>

              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
                <motion.article
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.5, ease: EASE_CURVE }}
                  className="group bg-white border border-slate-200 hover:border-teal-600/40 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-1"
                >
                  <div className="relative aspect-[4/3] bg-slate-900 overflow-hidden">
                    {!nurseImgFailed ? (
                      <img
                        src={NURSE_QR_URL}
                        alt="Nurse scanning QR asset tag on a hospital bedside infusion pump"
                        referrerPolicy="no-referrer"
                        onError={() => setNurseImgFailed(true)}
                        className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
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
                </motion.article>

                <motion.article
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.5, delay: 0.08, ease: EASE_CURVE }}
                  className="group bg-white border border-slate-200 hover:border-teal-600/40 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-1"
                >
                  <div className="relative aspect-[4/3] bg-slate-900 overflow-hidden">
                    {!workshopImgFailed ? (
                      <img
                        src={BIOMED_WORKSHOP_URL}
                        alt="Biomedical engineer calibrating a mechanical ventilator on an engineering bench"
                        referrerPolicy="no-referrer"
                        onError={() => setWorkshopImgFailed(true)}
                        className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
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
                </motion.article>
              </div>
            </div>
          </section>

          {/* Core Capabilities Bento */}
          <section id="capabilities" className="w-full bg-white py-14 lg:py-16">
            <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, ease: EASE_CURVE }}
                className="max-w-3xl"
              >
                <h2 className="font-display text-2xl lg:text-3xl font-semibold text-slate-900 text-balance">
                  Built around biomedical unit &amp; nursing workflows
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Every device record, repair action, staff competency, shift activity log, and calibration date stays connected in one auditable ledger.
                </p>
              </motion.div>

              <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-5">
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, ease: EASE_CURVE }}
                  className="md:col-span-2 bg-slate-50 border border-slate-200 hover:border-teal-600/40 rounded-xl p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
                >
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
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, delay: 0.06, ease: EASE_CURVE }}
                  className="bg-slate-50 border border-slate-200 hover:border-teal-600/40 rounded-xl p-6 transition-all duration-200 hover:-translate-y-0.5"
                >
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    02. Staff Onboarding &amp; HOD Approval
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    New staff register with their requested role and ward. Accounts remain under review until approved by the Biomedical Head / HOD or System Admin.
                  </p>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, delay: 0.1, ease: EASE_CURVE }}
                  className="bg-slate-50 border border-slate-200 hover:border-teal-600/40 rounded-xl p-6 transition-all duration-200 hover:-translate-y-0.5"
                >
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    03. Staff Profiles, Attendance &amp; CNO KPI Review
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Maintain verified equipment competency records, shift clock-in/clock-out registers, and daily work-activity logs reviewed by the Chief Nursing Officer.
                  </p>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, delay: 0.14, ease: EASE_CURVE }}
                  className="md:col-span-2 bg-slate-50 border border-slate-200 hover:border-teal-600/40 rounded-xl p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
                >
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
                </motion.div>
              </div>
            </div>
          </section>

          {/* Interactive Animated Fault Lifecycle Section */}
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
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
                    Enforced Fault-to-Resolution Lifecycle
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
                    Select any stage below to inspect how BioTrack CMMS updates equipment availability and notifies ward and engineering teams in real time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveStageIdx((prev) => (prev + 1) % WORKFLOW_STAGES.length)}
                  className="px-3.5 py-2 border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-xs font-semibold text-teal-300 rounded-lg inline-flex items-center gap-1.5 self-start transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Inspect Next Stage</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5">
                {WORKFLOW_STAGES.map((item, idx) => {
                  const isActive = idx === activeStageIdx;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      onClick={() => setActiveStageIdx(idx)}
                      className={`relative text-left rounded-xl p-4 border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 border-teal-500 text-white'
                          : 'bg-slate-900/75 border-slate-700/80 hover:border-slate-500 text-slate-300'
                      }`}
                    >
                      {isActive && (
                        <motion.div
                          layoutId="activeWorkflowAccent"
                          transition={{ duration: 0.25, ease: EASE_CURVE }}
                          className="absolute inset-x-3 top-0 h-0.5 bg-teal-400 rounded-full"
                        />
                      )}
                      <p className={`text-xs font-semibold ${isActive ? 'text-teal-300' : 'text-slate-200'}`}>
                        {item.step}
                      </p>
                      <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{item.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* Animated Active Stage Detail Readout */}
              <div className="mt-5">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentStage.step}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: EASE_CURVE }}
                    className="bg-slate-900/90 border border-slate-700/80 rounded-xl p-5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs"
                  >
                    <div>
                      <p className="text-slate-400">Primary Actor</p>
                      <p className="mt-1 text-sm font-semibold text-white">{currentStage.actor}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Automatic Equipment State</p>
                      <p className="mt-1 text-sm font-semibold text-teal-300">{currentStage.deviceStatus}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Real-Time Notification Broadcast</p>
                      <p className="mt-1 text-slate-200 leading-relaxed">{currentStage.realtimeEffect}</p>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* Roles & Admin Access Guide */}
          <section id="roles" className="w-full border-t border-slate-200 bg-white py-14 lg:py-16">
            <div id="admin-access" className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 space-y-6">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-slate-900">
                    How to Access the Admin &amp; Hospital Role Dashboards
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
                    Sign in with an approved staff account matching your hospital role, or submit a new access request for HOD approval. All permissions and department scopes are enforced on the server.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                    {(
                      [
                        { id: 'all', label: 'All Roles' },
                        { id: 'clinical', label: 'Nursing & Clinical' },
                        { id: 'biomed', label: 'Biomedical Unit' },
                        { id: 'admin', label: 'Administration' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRoleFilter(tab.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          roleFilter === tab.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onEnterPortal('admin@biotrack.hospital')}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-teal-400" />
                    <span>Sign In as System Admin</span>
                  </button>
                </div>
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
                      {filteredRoles.map((row) => (
                        <tr key={row.email} className="hover:bg-slate-50/80 transition-colors">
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
                              className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 active:scale-[0.98] text-slate-800 font-semibold rounded-md inline-flex items-center gap-1 transition-all cursor-pointer"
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
                    className="w-9 h-9 rounded-lg object-cover border border-slate-700 bg-white"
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
                  className="text-teal-300 hover:text-teal-200 font-semibold transition-colors cursor-pointer"
                >
                  Staff Sign In
                </button>
                {!needsSetup && (
                  <button
                    type="button"
                    onClick={() => onEnterPortal(undefined, 'register')}
                    className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    Request Staff Access
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onEnterPortal('admin@biotrack.hospital')}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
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
    </MotionConfig>
  );
};
