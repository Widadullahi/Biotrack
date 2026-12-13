import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { verifyBearerToken } from './auth.ts';
import { db, getDepartmentSubtreeIds } from './db.ts';
import type { AppNotification, UserRole } from '../src/types.ts';

let io: SocketIOServer | null = null;

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    destroyUpgrade: false,
    cors: {
      origin: (origin, cb) => cb(null, true),
      credentials: false,
    },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : '';
    const verified = verifyBearerToken(token);
    if (!verified) {
      next(new Error('Unauthorized'));
      return;
    }
    socket.data.user = verified.user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: number; role: UserRole; department_id?: number | null };
    socket.join(`user:${user.id}`);
    socket.join(`role:${user.role}`);
    if (user.department_id) {
      socket.join(`dept:${user.department_id}`);
    }
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}

export function emitFaultEvent(
  eventName: 'fault:created' | 'fault:updated' | 'fault:assigned' | 'fault:commented',
  faultPayload: {
    id: number;
    reported_by: number;
    assigned_to: number | null;
    status: string;
    location_id?: number;
    [key: string]: unknown;
  }
): void {
  if (!io) return;
  // Managers, CNO, administrators, system_admins see all faults
  io.to('role:manager')
    .to('role:cno')
    .to('role:administrator')
    .to('role:system_admin')
    .emit(eventName, faultPayload);

  // Technicians see assigned faults and all open faults
  if (
    faultPayload.status !== 'Closed' ||
    faultPayload.assigned_to !== null
  ) {
    io.to('role:technician').emit(eventName, faultPayload);
  }

  // Lead Nurses only receive faults within their department subtree
  const eqLoc =
    typeof faultPayload.location_id === 'number'
      ? faultPayload.location_id
      : (
          db
            .prepare(
              `SELECT e.location_id FROM fault_reports f JOIN equipment e ON e.id = f.equipment_id WHERE f.id = ?`
            )
            .get(faultPayload.id) as { location_id: number } | undefined
        )?.location_id;

  if (eqLoc) {
    const leadNurses = db
      .prepare(`SELECT id, department_id FROM users WHERE active = 1 AND role = 'lead_nurse' AND department_id IS NOT NULL`)
      .all() as Array<{ id: number; department_id: number }>;
    for (const ln of leadNurses) {
      const subtree = getDepartmentSubtreeIds(ln.department_id);
      if (subtree.includes(eqLoc)) {
        io.to(`user:${ln.id}`).emit(eventName, faultPayload);
      }
    }
  }

  // Reporter sees their own faults
  io.to(`user:${faultPayload.reported_by}`).emit(eventName, faultPayload);
  if (faultPayload.assigned_to) {
    io.to(`user:${faultPayload.assigned_to}`).emit(eventName, faultPayload);
  }
}

export function emitGlobalOperationalEvent(
  eventName: 'equipment:status-changed' | 'workorder:due' | 'workorder:updated' | 'staff:updated' | 'role-request:updated',
  payload: Record<string, unknown>
): void {
  if (!io) return;
  io.to('role:clinical')
    .to('role:lead_nurse')
    .to('role:cno')
    .to('role:technician')
    .to('role:manager')
    .to('role:administrator')
    .to('role:system_admin')
    .emit(eventName, payload);
}

export function createAndPushNotification(params: {
  userId: number;
  type: string;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: number | null;
  isCritical?: boolean;
}): AppNotification {
  const prefs = db
    .prepare(`SELECT in_app, email, sms, critical_only_sms FROM notification_preferences WHERE user_id = ?`)
    .get(params.userId) as
    | { in_app: number; email: number; sms: number; critical_only_sms: number }
    | undefined;

  const channels: string[] = [];
  if (!prefs || prefs.in_app) channels.push('in_app');
  if (prefs?.email && (params.isCritical || params.type === 'fault_assigned' || params.type === 'maintenance_due')) {
    channels.push('email');
  }
  if (prefs?.sms && (params.isCritical || !prefs.critical_only_sms)) {
    channels.push('sms');
  }
  const channelStr = channels.length > 0 ? channels.join(',') : 'in_app';

  const res = db
    .prepare(
      `INSERT INTO notifications (user_id, type, title, body, entity_type, entity_id, channel)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.userId,
      params.type,
      params.title,
      params.body,
      params.entityType ?? null,
      params.entityId ?? null,
      channelStr
    );

  const notif = db
    .prepare(`SELECT * FROM notifications WHERE id = ?`)
    .get(Number(res.lastInsertRowid)) as AppNotification;

  if (io) {
    io.to(`user:${params.userId}`).emit('notification:new', notif);
  }
  return notif;
}

export function notifyRoles(
  roles: UserRole[],
  params: {
    type: string;
    title: string;
    body: string;
    entityType?: string | null;
    entityId?: number | null;
    isCritical?: boolean;
    excludeUserId?: number;
  }
): void {
  const placeholders = roles.map(() => '?').join(',');
  const users = db
    .prepare(`SELECT id FROM users WHERE active = 1 AND role IN (${placeholders})`)
    .all(...roles) as Array<{ id: number }>;

  for (const u of users) {
    if (params.excludeUserId && u.id === params.excludeUserId) continue;
    createAndPushNotification({
      userId: u.id,
      type: params.type,
      title: params.title,
      body: params.body,
      entityType: params.entityType,
      entityId: params.entityId,
      isCritical: params.isCritical,
    });
  }
}
