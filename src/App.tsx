import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  CalendarClock,
  ClipboardList,
  Clock,
  Download,
  LogOut,
  Menu,
  Package,
  QrCode,
  Shield,
  Stethoscope,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { AdminView } from './components/AdminView';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { EquipmentDetailView } from './components/EquipmentDetailView';
import { EquipmentView } from './components/EquipmentView';
import { FaultsView } from './components/FaultsView';
import { LandingPage } from './components/LandingPage';
import { MaintenanceView } from './components/MaintenanceView';
import { NotificationsView } from './components/NotificationsView';
import { QRScannerModal } from './components/QRScannerModal';
import { QuickFaultModal } from './components/QuickFaultModal';
import { ReportsView } from './components/ReportsView';
import { SparePartsView } from './components/SparePartsView';
import { StaffOperationsView } from './components/StaffOperationsView';
import { WorkOrdersView } from './components/WorkOrdersView';
import {
  apiFetch,
  getOfflineFaultDrafts,
  removeOfflineFaultDraft,
  setAuthToken,
  setUnauthorizedHandler,
  type OfflineFaultDraft,
} from './lib/api';
import { useOnlineStatus, usePWAInstall } from './lib/usePWAInstall';
import {
  ROLE_LABELS,
  type AppNotification,
  type DashboardSummary,
  type Equipment,
  type FaultReport,
  type Location,
  type MaintenancePlan,
  type SparePart,
  type User,
  type WorkOrder,
} from './types';

type NavTab =
  | 'dashboard'
  | 'equipment'
  | 'faults'
  | 'work-orders'
  | 'maintenance'
  | 'parts'
  | 'reports'
  | 'profiles'
  | 'attendance'
  | 'notifications'
  | 'admin';

export default function App() {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [bootChecked, setBootChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [showAuthScreen, setShowAuthScreen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [prefillEmail, setPrefillEmail] = useState('');

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Selected entity states
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<number | null>(null);
  const [selectedFaultId, setSelectedFaultId] = useState<number | null>(null);
  const [quickReportDeviceId, setQuickReportDeviceId] = useState<number | null>(null);
  const [showQuickFaultModal, setShowQuickFaultModal] = useState(false);
  const [showQRScanner, setShowQRScanner] = useState(false);

  // Pending QR deep-link target from URL (/equipment/:tag or /report/:tag)
  const [pendingDeepLink] = useState<{ mode: 'equipment' | 'report'; tag: string } | null>(() => {
    const path = window.location.pathname;
    const eqMatch = /^\/equipment\/([^/]+)$/i.exec(path);
    if (eqMatch) return { mode: 'equipment', tag: decodeURIComponent(eqMatch[1]) };
    const repMatch = /^\/report\/([^/]+)$/i.exec(path);
    if (repMatch) return { mode: 'report', tag: decodeURIComponent(repMatch[1]) };
    return null;
  });
  const deepLinkHandledRef = useRef(false);

  // Live domain data
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [faults, setFaults] = useState<FaultReport[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [plans, setPlans] = useState<MaintenancePlan[]>([]);
  const [spareParts, setSpareParts] = useState<SparePart[]>([]);
  const [technicians, setTechnicians] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [socketConnected, setSocketConnected] = useState(false);
  const [liveToast, setLiveToast] = useState<{ title: string; body: string } | null>(null);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineFaultDraft[]>(() => getOfflineFaultDrafts());

  const [switchingRoleEmail, setSwitchingRoleEmail] = useState<string | null>(null);
  const [roleSwitchPassword, setRoleSwitchPassword] = useState('biotrack2026');
  const [roleSwitchError, setRoleSwitchError] = useState<string | null>(null);
  const [roleSwitching, setRoleSwitching] = useState(false);

  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    apiFetch<{ needsSetup: boolean; envPasscodeConfigured: boolean }>('/api/auth/bootstrap-status')
      .then((res) => {
        setNeedsSetup(res.needsSetup);
        setEnvPasscodeConfigured(res.envPasscodeConfigured);
      })
      .catch(() => {})
      .finally(() => setBootChecked(true));
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      if (token) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore
    }
    socketRef.current?.disconnect();
    socketRef.current = null;
    setSocketConnected(false);
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setDashboard(null);
    setEquipment([]);
    setFaults([]);
  }, [token]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      handleLogout();
    });
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  const loadAllData = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    try {
      const promises: Promise<unknown>[] = [
        apiFetch<DashboardSummary>('/api/dashboard').then(setDashboard),
        apiFetch<Equipment[]>('/api/equipment?include_decommissioned=true').then(setEquipment),
        apiFetch<Location[]>('/api/locations').then(setLocations),
        apiFetch<FaultReport[]>('/api/faults').then(setFaults),
        apiFetch<AppNotification[]>('/api/notifications').then(setNotifications),
      ];

      if (user.role !== 'clinical') {
        promises.push(
          apiFetch<WorkOrder[]>('/api/work-orders').then(setWorkOrders),
          apiFetch<MaintenancePlan[]>('/api/maintenance-plans').then(setPlans)
        );
      }

      if (['cno', 'technician', 'manager', 'administrator', 'system_admin'].includes(user.role)) {
        promises.push(apiFetch<SparePart[]>('/api/parts').then(setSpareParts));
      }

      if (['manager', 'system_admin', 'administrator', 'cno'].includes(user.role)) {
        promises.push(apiFetch<User[]>('/api/users?role=technician').then(setTechnicians));
      }

      await Promise.all(promises);
    } catch {
      // handled gracefully
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadAllData();
    }
  }, [user, loadAllData]);

  // Handle QR deep link once authenticated
  useEffect(() => {
    if (!user || !pendingDeepLink || deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    apiFetch<Equipment>(`/api/equipment/by-tag/${encodeURIComponent(pendingDeepLink.tag)}`)
      .then((eq) => {
        if (pendingDeepLink.mode === 'report' && user.role !== 'administrator') {
          setQuickReportDeviceId(eq.id);
          setShowQuickFaultModal(true);
        } else {
          setSelectedEquipmentId(eq.id);
          setActiveTab('equipment');
        }
        window.history.replaceState({}, '', '/');
      })
      .catch(() => {});
  }, [user, pendingDeepLink]);

  // Sync offline fault drafts when connectivity returns
  useEffect(() => {
    if (!user || !isOnline) return;
    const drafts = getOfflineFaultDrafts();
    if (drafts.length === 0) return;

    (async () => {
      for (const draft of drafts) {
        try {
          await apiFetch('/api/faults', {
            method: 'POST',
            body: JSON.stringify({
              equipment_id: draft.equipment_id,
              severity: draft.severity,
              description: draft.description,
            }),
          });
          removeOfflineFaultDraft(draft.localId);
        } catch {
          // keep failed draft for next retry
        }
      }
      setOfflineDrafts(getOfflineFaultDrafts());
      loadAllData();
    })();
  }, [user, isOnline, loadAllData]);

  // Real-time Socket.IO connection with reconnect sync & 15s polling fallback
  useEffect(() => {
    if (!user || !token) return;

    const socket = io({
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });
    socketRef.current = socket;

    let hadDisconnect = false;
    socket.on('connect', () => {
      setSocketConnected(true);
      if (hadDisconnect) {
        loadAllData();
      }
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
      hadDisconnect = true;
    });

    const refreshOnEvent = () => {
      loadAllData();
    };

    socket.on('fault:created', refreshOnEvent);
    socket.on('fault:updated', refreshOnEvent);
    socket.on('fault:assigned', refreshOnEvent);
    socket.on('fault:commented', refreshOnEvent);
    socket.on('workorder:due', refreshOnEvent);
    socket.on('workorder:updated', refreshOnEvent);
    socket.on('equipment:status-changed', refreshOnEvent);
    socket.on('staff:updated', refreshOnEvent);
    socket.on('role-request:updated', refreshOnEvent);

    socket.on('notification:new', (notif: AppNotification) => {
      setNotifications((prev) => (prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]));
      setLiveToast({ title: notif.title, body: notif.body });
      setTimeout(() => setLiveToast(null), 5000);
      loadAllData();
    });

    // Polling fallback every 15 seconds if WebSocket is disconnected (Section 6)
    const fallbackTimer = setInterval(() => {
      if (!socket.connected) {
        loadAllData();
      }
    }, 15000);

    return () => {
      clearInterval(fallbackTimer);
      socket.disconnect();
      socketRef.current = null;
      setSocketConnected(false);
    };
  }, [user, token, loadAllData]);

  if (!user) {
    if (!showAuthScreen && !pendingDeepLink) {
      return (
        <LandingPage
          needsSetup={needsSetup}
          onEnterPortal={(emailToPrefill, mode) => {
            setPrefillEmail(emailToPrefill || '');
            setAuthInitialMode(mode || 'login');
            setShowAuthScreen(true);
          }}
        />
      );
    }

    if (!bootChecked) {
      return (
        <div className="min-h-dvh w-full bg-slate-50 flex items-center justify-center text-sm text-slate-600">
          Loading BioTrack CMMS...
        </div>
      );
    }

    return (
      <AuthScreen
        needsSetup={needsSetup}
        envPasscodeConfigured={envPasscodeConfigured}
        prefillEmail={prefillEmail}
        initialMode={authInitialMode}
        onBackToLanding={!pendingDeepLink ? () => setShowAuthScreen(false) : undefined}
        onAuthenticated={(loggedInUser, newToken) => {
          setNeedsSetup(false);
          setShowAuthScreen(false);
          setToken(newToken);
          setUser(loggedInUser);
          setActiveTab(loggedInUser.role === 'system_admin' && prefillEmail === 'admin@biotrack.hospital' ? 'admin' : 'dashboard');
        }}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.read_at).length;
  const pendingApprovals = dashboard?.pending_role_requests ?? 0;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <Activity className="w-4 h-4" />, visible: true },
    { id: 'equipment', label: 'Equipment', icon: <Stethoscope className="w-4 h-4" />, visible: true },
    { id: 'faults', label: 'Faults', icon: <Wrench className="w-4 h-4" />, visible: true },
    {
      id: 'work-orders',
      label: 'Work Orders',
      icon: <ClipboardList className="w-4 h-4" />,
      visible: user.role !== 'clinical',
    },
    {
      id: 'maintenance',
      label: 'Maintenance',
      icon: <CalendarClock className="w-4 h-4" />,
      visible: user.role !== 'clinical',
    },
    {
      id: 'parts',
      label: 'Spare Parts',
      icon: <Package className="w-4 h-4" />,
      visible: ['cno', 'technician', 'manager', 'administrator', 'system_admin'].includes(user.role),
    },
    {
      id: 'reports',
      label: 'Reports & KPIs',
      icon: <BarChart3 className="w-4 h-4" />,
      visible: user.role !== 'clinical',
    },
    {
      id: 'profiles',
      label: 'Profiles & Competency',
      icon: <Award className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'attendance',
      label: 'Attendance & KPI Logs',
      icon: <Clock className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'notifications',
      label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'admin',
      label:
        user.role === 'system_admin'
          ? pendingApprovals > 0
            ? `Admin & Audit (${pendingApprovals})`
            : 'Admin & Audit'
          : user.role === 'manager'
          ? pendingApprovals > 0
            ? `Approvals & Audit (${pendingApprovals})`
            : 'Approvals & Audit'
          : 'Audit Log',
      icon: <Shield className="w-4 h-4" />,
      visible: ['manager', 'administrator', 'system_admin'].includes(user.role),
    },
  ];

  const activeTitle = navItems.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-dvh w-full bg-slate-50 flex overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800 no-print">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-800">
          <img
            src="/src/assets/images/biotrack-logo.png"
            alt="BioTrack CMMS logo"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-slate-700 bg-white shrink-0"
          />
          <span className="font-display text-base font-bold text-white whitespace-nowrap">
            BioTrack CMMS
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSelectedEquipmentId(null);
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-xs font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-teal-700 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="text-slate-400 truncate">
              {ROLE_LABELS[user.role]}
              {user.department_name ? ` · ${user.department_name}` : ''}
            </p>
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="block text-[10px] font-semibold text-teal-400 uppercase tracking-wider">
              Switch Role Instantly
            </label>
            <select
              value={user.email}
              onChange={(e) => {
                const email = e.target.value;
                if (!email || email === user.email) return;
                setSwitchingRoleEmail(email);
                setRoleSwitchPassword('biotrack2026');
                setRoleSwitchError(null);
              }}
              className="w-full px-2 py-1.5 text-xs bg-slate-800 border border-slate-700 text-white rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-500"
            >
              <option value="admin@biotrack.hospital">System Admin (Adeboye)</option>
              <option value="manager@biotrack.hospital">Biomed HOD (Engr. Adeboye)</option>
              <option value="cno@biotrack.hospital">Chief Nursing Officer (Funke)</option>
              <option value="lead.icu@biotrack.hospital">Lead Nurse ICU (Grace)</option>
              <option value="tech1@biotrack.hospital">Technician Chinedu (ICU)</option>
              <option value="tech2@biotrack.hospital">Technician Amina (Radiology)</option>
              <option value="clinical@biotrack.hospital">Nurse Folake (ICU)</option>
              <option value="director@biotrack.hospital">Medical Director (Bakare)</option>
            </select>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  socketConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <span>{socketConnected ? 'Live' : 'Polling'}</span>
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="text-slate-300 hover:text-white inline-flex items-center gap-1 font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-slate-900 text-slate-200 flex flex-col h-full">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <img
                  src="/src/assets/images/biotrack-logo.png"
                  alt="BioTrack CMMS logo"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover border border-slate-700 bg-white shrink-0"
                />
                <span className="font-display text-base font-bold text-white">BioTrack CMMS</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {navItems
                .filter((i) => i.visible)
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSelectedEquipmentId(null);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3 py-3 rounded-lg text-sm font-medium flex items-center gap-3 ${
                      activeTab === item.id ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="truncate text-slate-300 font-medium">{user.name}</span>
                <button type="button" onClick={handleLogout} className="text-teal-400 font-semibold">
                  Sign Out
                </button>
              </div>
              <select
                value={user.email}
                onChange={(e) => {
                  const email = e.target.value;
                  if (!email || email === user.email) return;
                  setSwitchingRoleEmail(email);
                  setRoleSwitchPassword('biotrack2026');
                  setRoleSwitchError(null);
                  setMobileMenuOpen(false);
                }}
                className="w-full px-2 py-1.5 text-xs bg-slate-800 border border-slate-700 text-white rounded-lg"
              >
                <option value="admin@biotrack.hospital">System Admin (Adeboye)</option>
                <option value="manager@biotrack.hospital">Biomed HOD (Engr. Adeboye)</option>
                <option value="cno@biotrack.hospital">Chief Nursing Officer (Funke)</option>
                <option value="lead.icu@biotrack.hospital">Lead Nurse ICU (Grace)</option>
                <option value="tech1@biotrack.hospital">Technician Chinedu (ICU)</option>
                <option value="tech2@biotrack.hospital">Technician Amina (Radiology)</option>
                <option value="clinical@biotrack.hospital">Nurse Folake (ICU)</option>
                <option value="director@biotrack.hospital">Medical Director (Bakare)</option>
              </select>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb — Actions */}
        <header className="h-14 lg:h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">BioTrack</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">{activeTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                <span>Install App</span>
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-semibold rounded-lg hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-teal-700" />
                <span>Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowQRScanner(true)}
              className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4 text-teal-700" />
              <span className="hidden sm:inline">Scan QR</span>
            </button>

            {user.role !== 'administrator' && (
              <button
                type="button"
                onClick={() => {
                  setQuickReportDeviceId(null);
                  setShowQuickFaultModal(true);
                }}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
              >
                Report Fault
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full p-4 sm:p-6 lg:p-8">
          {activeTab === 'dashboard' && (
            <DashboardView
              user={user}
              summary={dashboard}
              loading={loadingData}
              offlineDrafts={offlineDrafts}
              onQuickReport={() => {
                setQuickReportDeviceId(null);
                setShowQuickFaultModal(true);
              }}
              onScanQR={() => setShowQRScanner(true)}
              onNavigate={(t) => setActiveTab(t as NavTab)}
              onOpenFault={(fid) => {
                setSelectedFaultId(fid);
                setActiveTab('faults');
              }}
              onOpenEquipment={(eid) => {
                setSelectedEquipmentId(eid);
                setActiveTab('equipment');
              }}
            />
          )}

          {activeTab === 'equipment' &&
            (selectedEquipmentId ? (
              <EquipmentDetailView
                equipmentId={selectedEquipmentId}
                user={user}
                locations={locations}
                onBack={() => setSelectedEquipmentId(null)}
                onRefresh={loadAllData}
                onReportFault={(eid) => {
                  setQuickReportDeviceId(eid);
                  setShowQuickFaultModal(true);
                }}
              />
            ) : (
              <EquipmentView
                user={user}
                equipment={equipment}
                locations={locations}
                onRefresh={loadAllData}
                onSelectEquipment={(id) => setSelectedEquipmentId(id)}
                onQuickReportForDevice={(eid) => {
                  setQuickReportDeviceId(eid);
                  setShowQuickFaultModal(true);
                }}
              />
            ))}

          {activeTab === 'faults' && (
            <FaultsView
              user={user}
              faults={faults}
              technicians={technicians}
              spareParts={spareParts}
              selectedFaultId={selectedFaultId}
              onSelectFault={setSelectedFaultId}
              onRefresh={loadAllData}
              onQuickReport={() => {
                setQuickReportDeviceId(null);
                setShowQuickFaultModal(true);
              }}
            />
          )}

          {activeTab === 'work-orders' && (
            <WorkOrdersView
              user={user}
              workOrders={workOrders}
              equipment={equipment}
              technicians={technicians}
              spareParts={spareParts}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'maintenance' && (
            <MaintenanceView
              user={user}
              plans={plans}
              equipment={equipment}
              technicians={technicians}
              onRefresh={loadAllData}
            />
          )}

          {activeTab === 'parts' && (
            <SparePartsView user={user} parts={spareParts} onRefresh={loadAllData} />
          )}

          {activeTab === 'reports' && <ReportsView user={user} />}

          {(activeTab === 'profiles' || activeTab === 'attendance') && (
            <StaffOperationsView
              user={user}
              equipment={equipment}
              initialTab={activeTab === 'attendance' ? 'attendance' : 'profiles'}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              onRefresh={loadAllData}
              onOpenEntity={(entityType, entityId) => {
                if (!entityId) return;
                if (entityType === 'fault') {
                  setSelectedFaultId(entityId);
                  setActiveTab('faults');
                } else if (entityType === 'equipment') {
                  setSelectedEquipmentId(entityId);
                  setActiveTab('equipment');
                } else if (entityType === 'work_order') {
                  setActiveTab('work-orders');
                } else if (entityType === 'user') {
                  setActiveTab('admin');
                }
              }}
            />
          )}

          {activeTab === 'admin' && (
            <AdminView
              user={user}
              locations={locations}
              onRefreshLocations={loadAllData}
              onRefreshAll={loadAllData}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {showQuickFaultModal && (
        <QuickFaultModal
          equipmentList={equipment}
          initialEquipmentId={quickReportDeviceId}
          onClose={() => setShowQuickFaultModal(false)}
          onSubmitted={(created) => {
            setShowQuickFaultModal(false);
            setOfflineDrafts(getOfflineFaultDrafts());
            if (created) {
              setSelectedFaultId(created.id);
              setActiveTab('faults');
            }
            loadAllData();
          }}
          onOpenExistingFault={(fid) => {
            setSelectedFaultId(fid);
            setActiveTab('faults');
          }}
        />
      )}

      {showQRScanner && (
        <QRScannerModal
          onClose={() => setShowQRScanner(false)}
          onSelectAsset={(eq, mode) => {
            setShowQRScanner(false);
            if (mode === 'report' && user.role !== 'administrator') {
              setQuickReportDeviceId(eq.id);
              setShowQuickFaultModal(true);
            } else {
              setSelectedEquipmentId(eq.id);
              setActiveTab('equipment');
            }
          }}
        />
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg no-print">
          <WifiOff className="w-4 h-4" />
          <span>Offline Mode — Fault drafts queue locally and auto-sync online.</span>
        </div>
      )}

      {/* Live Toast */}
      {liveToast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-slate-900 text-white rounded-xl p-4 shadow-lg border border-slate-700 no-print">
          <p className="text-xs font-semibold text-teal-300">{liveToast.title}</p>
          <p className="mt-1 text-xs text-slate-200">{liveToast.body}</p>
        </div>
      )}

      {/* Role Switch Credential Modal */}
      {switchingRoleEmail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Switch Role Authentication Required
              </h3>
              <button
                type="button"
                onClick={() => setSwitchingRoleEmail(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-600">
              Please enter the password for <strong className="font-mono text-slate-800">{switchingRoleEmail}</strong> to switch roles.
            </p>

            {roleSwitchError && (
              <div className="mt-3 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-700">
                {roleSwitchError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setRoleSwitching(true);
                setRoleSwitchError(null);
                try {
                  const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
                    method: 'POST',
                    body: JSON.stringify({ email: switchingRoleEmail, password: roleSwitchPassword }),
                  });
                  setAuthToken(res.token);
                  setToken(res.token);
                  setUser(res.user);
                  setActiveTab('dashboard');
                  setSwitchingRoleEmail(null);
                  setRoleSwitchPassword('biotrack2026');
                  setMobileMenuOpen(false);
                } catch (err) {
                  setRoleSwitchError(err instanceof Error ? err.message : 'Invalid password.');
                } finally {
                  setRoleSwitching(false);
                }
              }}
              className="mt-4 space-y-4 text-xs"
            >
              <div>
                <label className="block font-medium text-slate-700 mb-1">Password (Default demo: biotrack2026)</label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={roleSwitchPassword}
                  onChange={(e) => setRoleSwitchPassword(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSwitchingRoleEmail(null)}
                  className="px-4 py-2 text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={roleSwitching}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded-lg"
                >
                  {roleSwitching ? 'Verifying...' : 'Verify & Switch Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* iOS Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 border border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Install BioTrack on iPhone / iPad
            </h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
