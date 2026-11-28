import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AppNotification, NotificationPreference } from '../types';

interface NotificationsViewProps {
  notifications: AppNotification[];
  onRefresh: () => void;
  onOpenEntity: (entityType: string | null, entityId: number | null) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  onRefresh,
  onOpenEntity,
}) => {
  const [filterUnread, setFilterUnread] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreference>({
    in_app: true,
    email: true,
    sms: true,
    critical_only_sms: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    apiFetch<NotificationPreference>('/api/notifications/preferences')
      .then(setPrefs)
      .catch(() => {});
  }, []);

  const markRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    onRefresh();
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
    onRefresh();
  };

  const savePreferences = async (next: NotificationPreference) => {
    setPrefs(next);
    setSavingPrefs(true);
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify(next),
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const visible = filterUnread ? notifications.filter((n) => !n.read_at) : notifications;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-teal-700" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Notification Centre
            </h3>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={filterUnread}
                onChange={(e) => setFilterUnread(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              <span>Unread only</span>
            </label>
            <button
              type="button"
              onClick={markAllRead}
              className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All Read</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {visible.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-500">No notifications to display.</p>
          ) : (
            visible.map((n) => (
              <div
                key={n.id}
                className={`p-4 flex items-start justify-between gap-4 text-xs ${
                  !n.read_at ? 'bg-teal-50/40' : 'bg-white'
                }`}
              >
                <div
                  className="min-w-0 flex-1 cursor-pointer"
                  onClick={() => {
                    if (!n.read_at) markRead(n.id);
                    onOpenEntity(n.entity_type, n.entity_id);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{n.title}</span>
                    {!n.read_at && (
                      <span className="text-[11px] font-semibold text-teal-700">· Unread</span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-600">{n.body}</p>
                  <p className="mt-1.5 text-[11px] text-slate-400 font-mono">
                    {new Date(n.created_at).toLocaleString()} · Channels: {n.channel}
                  </p>
                </div>
                {!n.read_at && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="text-xs font-semibold text-teal-700 hover:underline shrink-0"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Preferences Card (FR-605) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Channel Preferences
          </h3>
          <p className="text-slate-500 mt-0.5">
            Choose which alert channels receive fault assignments, escalations, and maintenance reminders.
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-800 font-medium">In-App Live Notifications</span>
            <input
              type="checkbox"
              checked={prefs.in_app}
              onChange={(e) => savePreferences({ ...prefs, in_app: e.target.checked })}
              className="rounded border-slate-300 text-teal-700"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-800 font-medium">Email Dispatch (Critical &amp; Assignments)</span>
            <input
              type="checkbox"
              checked={prefs.email}
              onChange={(e) => savePreferences({ ...prefs, email: e.target.checked })}
              className="rounded border-slate-300 text-teal-700"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-800 font-medium">SMS Alerts</span>
            <input
              type="checkbox"
              checked={prefs.sms}
              onChange={(e) => savePreferences({ ...prefs, sms: e.target.checked })}
              className="rounded border-slate-300 text-teal-700"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-800 font-medium">Restrict SMS to Critical Faults Only</span>
            <input
              type="checkbox"
              checked={prefs.critical_only_sms}
              onChange={(e) => savePreferences({ ...prefs, critical_only_sms: e.target.checked })}
              className="rounded border-slate-300 text-teal-700"
            />
          </label>
        </div>
        {savingPrefs && <p className="text-[11px] text-teal-700">Preferences saved.</p>}
      </div>
    </div>
  );
};
