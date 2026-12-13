import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  createSession,
  hashPassword,
  hashToken,
  rateLimitAuth,
  requireAuth,
  requireRole,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import { db, getDepartmentSubtreeIds, getLocationPathMap, seedSampleHospitalData, writeAuditLog } from './db.ts';
import {
  createAndPushNotification,
  emitFaultEvent,
  emitGlobalOperationalEvent,
  notifyRoles,
} from './realtime.ts';
import { runScheduledMaintenanceAndEscalationChecks } from './scheduler.ts';
import type { User, UserRole } from '../src/types.ts';

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.ip || 'unknown';
}

function getAllowedLocationSet(user: User | undefined): Set<number> | null {
  if (!user || user.role !== 'lead_nurse') return null;
  return new Set(getDepartmentSubtreeIds(user.department_id));
}

function syncEquipmentStatusFromOpenWork(equipmentId: number, changedBy: number | null, reason: string): void {
  const eq = db.prepare(`SELECT id, status FROM equipment WHERE id = ?`).get(equipmentId) as
    | { id: number; status: string }
    | undefined;
  if (!eq || eq.status === 'Decommissioned') return;

  const criticalOpen = db
    .prepare(
      `SELECT COUNT(*) as c FROM fault_reports
       WHERE equipment_id = ? AND severity = 'Critical' AND status IN ('Reported', 'Assigned', 'In Progress', 'Awaiting Parts')`
    )
    .get(equipmentId) as { c: number };

  const inProgressFault = db
    .prepare(
      `SELECT COUNT(*) as c FROM fault_reports
       WHERE equipment_id = ? AND status IN ('In Progress', 'Awaiting Parts')`
    )
    .get(equipmentId) as { c: number };

  const inProgressWO = db
    .prepare(
      `SELECT COUNT(*) as c FROM work_orders
       WHERE equipment_id = ? AND status = 'In Progress'`
    )
    .get(equipmentId) as { c: number };

  let nextStatus = 'Active';
  if (criticalOpen.c > 0) {
    nextStatus = 'Out of Service';
  } else if (inProgressFault.c > 0 || inProgressWO.c > 0) {
    nextStatus = 'Under Maintenance';
  }

  if (nextStatus !== eq.status) {
    db.prepare(`UPDATE equipment SET status = ? WHERE id = ?`).run(nextStatus, equipmentId);
    db.prepare(
      `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason)
       VALUES (?, ?, ?, ?, ?)`
    ).run(equipmentId, eq.status, nextStatus, changedBy, reason);
    emitGlobalOperationalEvent('equipment:status-changed', {
      equipment_id: equipmentId,
      old_status: eq.status,
      status: nextStatus,
    });
  }
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // ================= AUTH & BOOTSTRAP =================
  router.get('/auth/bootstrap-status', (_req, res) => {
    const row = db.prepare(`SELECT COUNT(*) as count FROM users`).get() as { count: number };
    const envConfigured = Boolean(process.env.INITIAL_ADMIN_PASSWORD && process.env.INITIAL_ADMIN_PASSWORD.trim().length > 0);
    res.json({ needsSetup: row.count === 0, envPasscodeConfigured: envConfigured });
  });

  router.post('/auth/bootstrap', rateLimitAuth(15), (req, res) => {
    const existingCount = db.prepare(`SELECT COUNT(*) as count FROM users`).get() as { count: number };
    if (existingCount.count > 0) {
      res.status(409).json({ error: 'Workspace has already been initialized. Please sign in.' });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(150),
      password: z.string().min(8).max(128).optional(),
      seedSampleData: z.boolean().default(true),
      createDemoUsers: z.boolean().default(true),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid setup parameters', details: parsed.error.flatten() });
      return;
    }

    const envPass = process.env.INITIAL_ADMIN_PASSWORD?.trim();
    const chosenPass = envPass && envPass.length >= 8 ? envPass : parsed.data.password;
    if (!chosenPass || chosenPass.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const adminHash = hashPassword(chosenPass);
    const demoHash = hashPassword(chosenPass);

    let adminId: number;
    if (parsed.data.seedSampleData) {
      adminId = seedSampleHospitalData({
        adminName: parsed.data.name,
        adminEmail: parsed.data.email,
        adminPasswordHash: adminHash,
        createDemoUsers: parsed.data.createDemoUsers,
        demoPasswordHash: demoHash,
      });
    } else {
      const result = db
        .prepare(
          `INSERT INTO users (name, email, password_hash, role, active)
           VALUES (?, ?, ?, 'system_admin', 1)`
        )
        .run(parsed.data.name, parsed.data.email.toLowerCase(), adminHash);
      adminId = Number(result.lastInsertRowid);
      // Ensure at least one default location exists
      db.prepare(`INSERT INTO locations (name, type, parent_id) VALUES ('Main Hospital Building', 'building', NULL)`).run();
    }

    const token = createSession(adminId);
    const user = db
      .prepare(`SELECT id, hospital_id, name, email, phone, role, active, created_at FROM users WHERE id = ?`)
      .get(adminId) as Record<string, unknown>;

    res.status(201).json({
      token,
      user: { ...user, active: Boolean(user.active) },
    });
  });

  // Public department list for self-registration form
  router.get('/auth/departments', (_req, res) => {
    const rows = db
      .prepare(`SELECT id, name, type, parent_id FROM locations WHERE type = 'department' ORDER BY name ASC`)
      .all();
    res.json(rows);
  });

  router.post('/auth/reset-demo-passwords', rateLimitAuth(5), (_req, res) => {
    const defaultPass = 'biotrack2026';
    const hash = hashPassword(defaultPass);
    db.prepare(
      `UPDATE users SET password_hash = ? WHERE email IN ('admin@biotrack.hospital', 'manager@biotrack.hospital', 'cno@biotrack.hospital', 'lead.icu@biotrack.hospital', 'tech1@biotrack.hospital', 'tech2@biotrack.hospital', 'clinical@biotrack.hospital', 'director@biotrack.hospital')`
    ).run(hash);
    res.json({ ok: true, message: 'All demo account passwords have been reset to "biotrack2026".' });
  });

  router.post('/auth/switch-role', rateLimitAuth(30), (req, res) => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email' });
      return;
    }
    const userRow = db
      .prepare(
        `SELECT u.*, l.name as department_name
         FROM users u
         LEFT JOIN locations l ON l.id = u.department_id
         WHERE LOWER(u.email) = LOWER(?)`
      )
      .get(parsed.data.email) as Record<string, unknown> | undefined;

    if (!userRow) {
      res.status(404).json({ error: 'User account not found' });
      return;
    }

    const token = createSession(Number(userRow.id));
    res.json({
      token,
      user: {
        id: userRow.id,
        hospital_id: userRow.hospital_id,
        name: userRow.name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        requested_role: userRow.requested_role,
        approval_status: userRow.approval_status,
        department_id: userRow.department_id,
        department_name: userRow.department_name,
        job_title: userRow.job_title,
        staff_code: userRow.staff_code,
        specialization: userRow.specialization,
        bio: userRow.bio,
        active: Boolean(userRow.active),
        created_at: userRow.created_at,
      },
    });
  });

  // Self-registration: creates account with approval_status='pending' (active=0) until approved by Biomedical Head/HOD or System Admin
  router.post('/auth/register', rateLimitAuth(15), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(150),
      phone: z.string().trim().max(40).nullable().optional(),
      password: z.string().min(8).max(128),
      requested_role: z.enum(['clinical', 'lead_nurse', 'cno', 'technician']),
      department_id: z.number().int().positive().nullable().optional(),
      job_title: z.string().trim().max(120).nullable().optional(),
      specialization: z.string().trim().max(160).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required registration fields (password min 8 chars).' });
      return;
    }

    const dup = db.prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`).get(parsed.data.email);
    if (dup) {
      res.status(409).json({ error: 'An account or access request with this email already exists.' });
      return;
    }

    if (parsed.data.department_id) {
      const dept = db.prepare(`SELECT id FROM locations WHERE id = ?`).get(parsed.data.department_id);
      if (!dept) {
        res.status(400).json({ error: 'Selected hospital department was not found.' });
        return;
      }
    }

    const pwHash = hashPassword(parsed.data.password);
    const resInsert = db
      .prepare(
        `INSERT INTO users (
          name, email, phone, password_hash, role, requested_role, approval_status,
          department_id, job_title, specialization, active
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 0)`
      )
      .run(
        parsed.data.name,
        parsed.data.email.toLowerCase(),
        parsed.data.phone ?? null,
        pwHash,
        parsed.data.requested_role,
        parsed.data.requested_role,
        parsed.data.department_id ?? null,
        parsed.data.job_title ?? null,
        parsed.data.specialization ?? null
      );
    const newId = Number(resInsert.lastInsertRowid);

    writeAuditLog({
      userId: newId,
      action: 'STAFF_ACCESS_REQUESTED',
      entityType: 'user',
      entityId: newId,
      newValue: { email: parsed.data.email.toLowerCase(), requested_role: parsed.data.requested_role, department_id: parsed.data.department_id ?? null },
      ipAddress: getClientIp(req),
    });

    notifyRoles(['manager', 'system_admin'], {
      type: 'role_request',
      title: `New Staff Access Request: ${parsed.data.name}`,
      body: `Requested role: ${parsed.data.requested_role}. Review and approve under Role Requests.`,
      entityType: 'user',
      entityId: newId,
    });
    emitGlobalOperationalEvent('role-request:updated', { user_id: newId, status: 'pending' });

    res.status(201).json({
      status: 'pending',
      message: 'Your registration has been submitted and is under review by the Biomedical Head / HOD.',
    });
  });

  router.post('/auth/login', rateLimitAuth(25), (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1).max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email or password.' });
      return;
    }

    const userRow = db
      .prepare(
        `SELECT u.*, l.name as department_name
         FROM users u
         LEFT JOIN locations l ON l.id = u.department_id
         WHERE LOWER(u.email) = LOWER(?)`
      )
      .get(parsed.data.email) as
      | {
          id: number;
          hospital_id: string;
          name: string;
          email: string;
          phone: string | null;
          password_hash: string;
          role: UserRole;
          requested_role: UserRole | null;
          approval_status: 'pending' | 'approved' | 'rejected';
          department_id: number | null;
          department_name: string | null;
          job_title: string | null;
          staff_code: string | null;
          specialization: string | null;
          bio: string | null;
          rejection_reason: string | null;
          active: number;
          created_at: string;
        }
      | undefined;

    if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.approval_status === 'pending') {
      res.status(403).json({
        code: 'PENDING_APPROVAL',
        error: 'Staff access pending: your account is under review until the Biomedical Head/HOD approves your requested role.',
      });
      return;
    }

    if (userRow.approval_status === 'rejected') {
      res.status(403).json({
        code: 'REJECTED',
        error: userRow.rejection_reason
          ? `Access request declined: ${userRow.rejection_reason}`
          : 'Your staff access request was declined. Please contact the Biomedical Head/HOD.',
      });
      return;
    }

    if (userRow.active !== 1) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSession(userRow.id);
    writeAuditLog({
      userId: userRow.id,
      action: 'USER_LOGIN',
      entityType: 'user',
      entityId: userRow.id,
      ipAddress: getClientIp(req),
    });

    res.json({
      token,
      user: {
        id: userRow.id,
        hospital_id: userRow.hospital_id,
        name: userRow.name,
        email: userRow.email,
        phone: userRow.phone,
        role: userRow.role,
        requested_role: userRow.requested_role,
        approval_status: userRow.approval_status,
        department_id: userRow.department_id,
        department_name: userRow.department_name,
        job_title: userRow.job_title,
        staff_code: userRow.staff_code,
        specialization: userRow.specialization,
        bio: userRow.bio,
        active: Boolean(userRow.active),
        created_at: userRow.created_at,
      },
    });
  });

  router.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.tokenHash) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.tokenHash);
    }
    writeAuditLog({
      userId: req.user!.id,
      action: 'USER_LOGOUT',
      entityType: 'user',
      entityId: req.user!.id,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  router.post('/auth/reset-request', rateLimitAuth(10), (req, res) => {
    const schema = z.object({ email: z.string().trim().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email is required.' });
      return;
    }
    const user = db
      .prepare(`SELECT id, email, active FROM users WHERE LOWER(email) = LOWER(?)`)
      .get(parsed.data.email) as { id: number; email: string; active: number } | undefined;

    if (user && user.active === 1) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = hashToken(rawToken);
      const expiresAt = Date.now() + 15 * 60 * 1000;
      db.prepare(
        `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)`
      ).run(tokenHash, user.id, expiresAt);

      writeAuditLog({
        userId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: getClientIp(req),
      });
      // Notify system admins so they can assist staff in local/hospital deployments without SMTP
      notifyRoles(['system_admin'], {
        type: 'password_reset',
        title: `Password Reset Requested: ${user.email}`,
        body: `A single-use password reset token was generated and expires in 15 minutes.`,
        entityType: 'user',
        entityId: user.id,
      });
      console.info(`[BioTrack Password Reset] User=${user.email} Token=${rawToken} (expires in 15m)`);
    }

    res.json({
      message: 'If an active account exists for that email, a single-use reset link has been dispatched.',
    });
  });

  router.post('/auth/reset', rateLimitAuth(15), (req, res) => {
    const schema = z.object({
      token: z.string().min(16).max(200),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid reset token or password (min 8 chars).' });
      return;
    }

    const tokenHash = hashToken(parsed.data.token.trim());
    const row = db
      .prepare(`SELECT * FROM password_reset_tokens WHERE token_hash = ?`)
      .get(tokenHash) as
      | { token_hash: string; user_id: number; expires_at: number; used_at: string | null }
      | undefined;

    if (!row || row.used_at || Date.now() > row.expires_at) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }

    const newHash = hashPassword(parsed.data.password);
    db.transaction(() => {
      db.prepare(`UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ?`).run(
        new Date().toISOString(),
        tokenHash
      );
      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, row.user_id);
      db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(row.user_id);
      writeAuditLog({
        userId: row.user_id,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: row.user_id,
        ipAddress: getClientIp(req),
      });
    })();

    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  // ================= USERS & ROLE REQUEST APPROVALS =================
  router.get('/role-requests', requireAuth, requireRole('manager', 'system_admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.requested_role,
                u.approval_status, u.department_id, l.name as department_name,
                u.job_title, u.specialization, u.rejection_reason, u.active, u.created_at
         FROM users u
         LEFT JOIN locations l ON l.id = u.department_id
         WHERE u.approval_status IN ('pending', 'rejected')
         ORDER BY CASE u.approval_status WHEN 'pending' THEN 1 ELSE 2 END, u.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map((u) => ({ ...u, active: Boolean(u.active) })));
  });

  router.post('/role-requests/:id/approve', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'Staff access request not found.' });
      return;
    }
    const schema = z.object({
      role: z.enum(['clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin']).optional(),
      department_id: z.number().int().positive().nullable().optional(),
      job_title: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid approval parameters.' });
      return;
    }

    const grantedRole = (parsed.data.role ?? target.requested_role ?? target.role) as UserRole;
    if (grantedRole === 'system_admin' && req.user!.role !== 'system_admin') {
      res.status(403).json({ error: 'Only a System Admin can grant the System Admin role.' });
      return;
    }

    const nextDept = parsed.data.department_id !== undefined ? parsed.data.department_id : target.department_id;
    const nextJobTitle = parsed.data.job_title !== undefined ? parsed.data.job_title : target.job_title;
    const nowIso = new Date().toISOString();

    db.prepare(
      `UPDATE users
       SET role = ?, department_id = ?, job_title = ?, approval_status = 'approved',
           active = 1, approved_by = ?, approved_at = ?, rejection_reason = NULL
       WHERE id = ?`
    ).run(grantedRole, nextDept ?? null, nextJobTitle ?? null, req.user!.id, nowIso, id);

    writeAuditLog({
      userId: req.user!.id,
      action: 'ROLE_REQUEST_APPROVED',
      entityType: 'user',
      entityId: id,
      oldValue: { approval_status: target.approval_status, requested_role: target.requested_role },
      newValue: { approval_status: 'approved', granted_role: grantedRole, department_id: nextDept ?? null },
      ipAddress: getClientIp(req),
    });

    createAndPushNotification({
      userId: id,
      type: 'role_approved',
      title: 'Staff Access Approved',
      body: `Your BioTrack CMMS account has been approved with role: ${grantedRole}.`,
      entityType: 'user',
      entityId: id,
    });
    emitGlobalOperationalEvent('role-request:updated', { user_id: id, status: 'approved' });

    const updated = db
      .prepare(
        `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.requested_role,
                u.approval_status, u.department_id, l.name as department_name, u.job_title,
                u.staff_code, u.specialization, u.active, u.created_at
         FROM users u LEFT JOIN locations l ON l.id = u.department_id WHERE u.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.json({ ...updated, active: Boolean(updated.active) });
  });

  router.post('/role-requests/:id/reject', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare(`SELECT id, approval_status FROM users WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'Staff access request not found.' });
      return;
    }
    const schema = z.object({ reason: z.string().trim().max(300).optional() });
    const parsed = schema.safeParse(req.body ?? {});
    const reason = parsed.success && parsed.data.reason ? parsed.data.reason : 'Access request declined by reviewer.';

    db.prepare(`UPDATE users SET approval_status = 'rejected', active = 0, rejection_reason = ? WHERE id = ?`).run(
      reason,
      id
    );
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(id);

    writeAuditLog({
      userId: req.user!.id,
      action: 'ROLE_REQUEST_REJECTED',
      entityType: 'user',
      entityId: id,
      oldValue: { approval_status: target.approval_status },
      newValue: { approval_status: 'rejected', reason },
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('role-request:updated', { user_id: id, status: 'rejected' });
    res.json({ ok: true });
  });

  router.get('/users', requireAuth, requireRole('system_admin', 'manager', 'administrator', 'cno'), (req: AuthenticatedRequest, res) => {
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : null;
    if (req.user!.role === 'system_admin' || req.user!.role === 'manager') {
      const rows = roleFilter
        ? db
            .prepare(
              `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.requested_role,
                      u.approval_status, u.department_id, l.name as department_name,
                      u.job_title, u.staff_code, u.specialization, u.active, u.created_at
               FROM users u LEFT JOIN locations l ON l.id = u.department_id
               WHERE u.role = ? AND u.approval_status = 'approved' ORDER BY u.name`
            )
            .all(roleFilter)
        : db
            .prepare(
              `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.requested_role,
                      u.approval_status, u.department_id, l.name as department_name,
                      u.job_title, u.staff_code, u.specialization, u.active, u.created_at
               FROM users u LEFT JOIN locations l ON l.id = u.department_id
               WHERE u.approval_status = 'approved' ORDER BY u.name`
            )
            .all();
      res.json((rows as Array<Record<string, unknown>>).map((u) => ({ ...u, active: Boolean(u.active) })));
      return;
    }

    const rows = roleFilter
      ? db
          .prepare(
            `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.department_id, l.name as department_name,
                    u.job_title, u.staff_code, u.specialization, u.active, u.created_at
             FROM users u LEFT JOIN locations l ON l.id = u.department_id
             WHERE u.active = 1 AND u.approval_status = 'approved' AND u.role = ? ORDER BY u.name`
          )
          .all(roleFilter)
      : db
          .prepare(
            `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.department_id, l.name as department_name,
                    u.job_title, u.staff_code, u.specialization, u.active, u.created_at
             FROM users u LEFT JOIN locations l ON l.id = u.department_id
             WHERE u.active = 1 AND u.approval_status = 'approved' ORDER BY u.name`
          )
          .all();
    res.json((rows as Array<Record<string, unknown>>).map((u) => ({ ...u, active: Boolean(u.active) })));
  });

  router.post('/users', requireAuth, requireRole('system_admin', 'manager'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(150),
      phone: z.string().trim().max(40).optional().nullable(),
      role: z.enum(['clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin']),
      department_id: z.number().int().positive().nullable().optional(),
      job_title: z.string().trim().max(120).nullable().optional(),
      staff_code: z.string().trim().max(40).nullable().optional(),
      specialization: z.string().trim().max(160).nullable().optional(),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    if (parsed.data.role === 'system_admin' && req.user!.role !== 'system_admin') {
      res.status(403).json({ error: 'Only System Admin can create another System Admin account.' });
      return;
    }

    const dup = db.prepare(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`).get(parsed.data.email);
    if (dup) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    const pwHash = hashPassword(parsed.data.password);
    const result = db
      .prepare(
        `INSERT INTO users (
          name, email, phone, password_hash, role, requested_role, approval_status,
          department_id, job_title, staff_code, specialization, approved_by, approved_at, active
        ) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        parsed.data.name,
        parsed.data.email.toLowerCase(),
        parsed.data.phone ?? null,
        pwHash,
        parsed.data.role,
        parsed.data.role,
        parsed.data.department_id ?? null,
        parsed.data.job_title ?? null,
        parsed.data.staff_code ?? null,
        parsed.data.specialization ?? null,
        req.user!.id,
        new Date().toISOString()
      );

    const newId = Number(result.lastInsertRowid);
    const created = db
      .prepare(
        `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.approval_status,
                u.department_id, l.name as department_name, u.job_title, u.staff_code, u.specialization, u.active, u.created_at
         FROM users u LEFT JOIN locations l ON l.id = u.department_id WHERE u.id = ?`
      )
      .get(newId) as Record<string, unknown>;

    writeAuditLog({
      userId: req.user!.id,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: newId,
      newValue: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ ...created, active: Boolean(created.active) });
  });

  router.patch('/users/:id', requireAuth, requireRole('system_admin', 'manager'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT id, name, email, phone, role, department_id, job_title, staff_code, specialization, active FROM users WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      phone: z.string().trim().max(40).nullable().optional(),
      role: z.enum(['clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin']).optional(),
      department_id: z.number().int().positive().nullable().optional(),
      job_title: z.string().trim().max(120).nullable().optional(),
      staff_code: z.string().trim().max(40).nullable().optional(),
      specialization: z.string().trim().max(160).nullable().optional(),
      active: z.boolean().optional(),
      password: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update data' });
      return;
    }

    if (
      req.user!.role !== 'system_admin' &&
      (existing.role === 'system_admin' || parsed.data.role === 'system_admin')
    ) {
      res.status(403).json({ error: 'Only a System Admin can modify System Admin privileges.' });
      return;
    }

    const nextName = parsed.data.name ?? existing.name;
    const nextPhone = parsed.data.phone !== undefined ? parsed.data.phone : existing.phone;
    const nextRole = parsed.data.role ?? existing.role;
    const nextDept = parsed.data.department_id !== undefined ? parsed.data.department_id : existing.department_id;
    const nextJobTitle = parsed.data.job_title !== undefined ? parsed.data.job_title : existing.job_title;
    const nextStaffCode = parsed.data.staff_code !== undefined ? parsed.data.staff_code : existing.staff_code;
    const nextSpec = parsed.data.specialization !== undefined ? parsed.data.specialization : existing.specialization;
    const nextActive = parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : existing.active;

    if (id === req.user!.id && nextActive === 0) {
      res.status(400).json({ error: 'You cannot deactivate your own active account.' });
      return;
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE users SET name = ?, phone = ?, role = ?, department_id = ?, job_title = ?, staff_code = ?, specialization = ?, active = ? WHERE id = ?`
      ).run(nextName, nextPhone, nextRole, nextDept, nextJobTitle, nextStaffCode, nextSpec, nextActive, id);
      if (parsed.data.password) {
        db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(parsed.data.password), id);
      }
      if (nextActive === 0) {
        db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(id);
      }
    })();

    const updated = db
      .prepare(
        `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.approval_status,
                u.department_id, l.name as department_name, u.job_title, u.staff_code, u.specialization, u.active, u.created_at
         FROM users u LEFT JOIN locations l ON l.id = u.department_id WHERE u.id = ?`
      )
      .get(id) as Record<string, unknown>;

    writeAuditLog({
      userId: req.user!.id,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: id,
      oldValue: { ...existing, active: Boolean(existing.active) },
      newValue: { ...updated, active: Boolean(updated.active) },
      ipAddress: getClientIp(req),
    });

    res.json({ ...updated, active: Boolean(updated.active) });
  });

  router.post('/users/:id/issue-reset-token', requireAuth, requireRole('system_admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const user = db.prepare(`SELECT id, email, active FROM users WHERE id = ?`).get(id) as
      | { id: number; email: string; active: number }
      | undefined;
    if (!user || user.active !== 1) {
      res.status(404).json({ error: 'Active user not found' });
      return;
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = Date.now() + 15 * 60 * 1000;
    db.prepare(`INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
      tokenHash,
      user.id,
      expiresAt
    );
    writeAuditLog({
      userId: req.user!.id,
      action: 'ADMIN_ISSUED_RESET_TOKEN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: getClientIp(req),
    });
    res.json({ token: rawToken, expires_at: new Date(expiresAt).toISOString() });
  });

  // ================= LOCATIONS =================
  router.get('/locations', requireAuth, (_req, res) => {
    const pathMap = getLocationPathMap();
    const rows = db.prepare(`SELECT * FROM locations ORDER BY type, name`).all() as Array<{
      id: number;
      hospital_id: string;
      name: string;
      type: string;
      parent_id: number | null;
    }>;
    res.json(rows.map((r) => ({ ...r, full_path: pathMap.get(r.id) || r.name })));
  });

  router.post('/locations', requireAuth, requireRole('system_admin', 'manager'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      type: z.enum(['building', 'department', 'room']),
      parent_id: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid location payload' });
      return;
    }
    if (parsed.data.parent_id) {
      const parent = db.prepare(`SELECT id FROM locations WHERE id = ?`).get(parsed.data.parent_id);
      if (!parent) {
        res.status(400).json({ error: 'Parent location not found' });
        return;
      }
    }
    const result = db
      .prepare(`INSERT INTO locations (name, type, parent_id) VALUES (?, ?, ?)`)
      .run(parsed.data.name, parsed.data.type, parsed.data.parent_id ?? null);
    const id = Number(result.lastInsertRowid);
    const pathMap = getLocationPathMap();
    const row = db.prepare(`SELECT * FROM locations WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      userId: req.user!.id,
      action: 'LOCATION_CREATED',
      entityType: 'location',
      entityId: id,
      newValue: row,
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ ...row, full_path: pathMap.get(id) });
  });

  router.patch('/locations/:id', requireAuth, requireRole('system_admin', 'manager'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM locations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Location not found' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      type: z.enum(['building', 'department', 'room']).optional(),
      parent_id: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid location update' });
      return;
    }
    if (parsed.data.parent_id === id) {
      res.status(400).json({ error: 'Location cannot be its own parent' });
      return;
    }
    db.prepare(`UPDATE locations SET name = ?, type = ?, parent_id = ? WHERE id = ?`).run(
      parsed.data.name ?? existing.name,
      parsed.data.type ?? existing.type,
      parsed.data.parent_id !== undefined ? parsed.data.parent_id : existing.parent_id,
      id
    );
    const pathMap = getLocationPathMap();
    const updated = db.prepare(`SELECT * FROM locations WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      userId: req.user!.id,
      action: 'LOCATION_UPDATED',
      entityType: 'location',
      entityId: id,
      oldValue: existing,
      newValue: updated,
      ipAddress: getClientIp(req),
    });
    res.json({ ...updated, full_path: pathMap.get(id) });
  });

  // ================= EQUIPMENT =================
  router.get('/equipment', requireAuth, (req: AuthenticatedRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const criticality = typeof req.query.criticality === 'string' ? req.query.criticality.trim() : '';
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const warrantyFilter = typeof req.query.warranty === 'string' ? req.query.warranty : '';
    const includeDecommissioned = req.query.include_decommissioned === 'true' || status === 'Decommissioned';
    const allowedLocs = getAllowedLocationSet(req.user);

    const pathMap = getLocationPathMap();
    const rows = db
      .prepare(
        `SELECT e.*, l.name as location_name,
                (SELECT COUNT(*) FROM fault_reports f
                 WHERE f.equipment_id = e.id AND f.status IN ('Reported','Assigned','In Progress','Awaiting Parts')) as open_fault_count
         FROM equipment e
         JOIN locations l ON l.id = e.location_id
         ORDER BY e.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const today = new Date().toISOString().slice(0, 10);
    const in30 = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

    const mapped: Array<Record<string, unknown>> = rows.map((r) => ({
      ...r,
      location_path: pathMap.get(Number(r.location_id)) || String(r.location_name),
    }));
    const enriched = mapped.filter((r) => {
      if (allowedLocs && !allowedLocs.has(Number(r.location_id))) return false;
      if (!includeDecommissioned && r.status === 'Decommissioned') return false;
      if (category && r.category !== category) return false;
      if (status && r.status !== status) return false;
      if (criticality && r.criticality !== criticality) return false;
      if (locationId && Number(r.location_id) !== locationId) return false;
      if (warrantyFilter === 'expiring') {
        const w = r.warranty_expiry as string | null;
        if (!w || w < today || w > in30) return false;
      } else if (warrantyFilter === 'expired') {
        const w = r.warranty_expiry as string | null;
        if (!w || w >= today) return false;
      }
      if (search) {
        const hay = `${r.name} ${r.asset_tag} ${r.serial_number} ${r.manufacturer} ${r.model} ${r.location_path}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json(enriched);
  });

  router.get('/equipment/by-tag/:tag', requireAuth, (req: AuthenticatedRequest, res) => {
    const tag = req.params.tag.trim();
    const pathMap = getLocationPathMap();
    const eq = db
      .prepare(
        `SELECT e.*, l.name as location_name,
                (SELECT COUNT(*) FROM fault_reports f
                 WHERE f.equipment_id = e.id AND f.status IN ('Reported','Assigned','In Progress','Awaiting Parts')) as open_fault_count
         FROM equipment e
         JOIN locations l ON l.id = e.location_id
         WHERE LOWER(e.asset_tag) = LOWER(?)`
      )
      .get(tag) as Record<string, unknown> | undefined;
    if (!eq) {
      res.status(404).json({ error: `Equipment with tag "${tag}" not found.` });
      return;
    }
    res.json({ ...eq, location_path: pathMap.get(Number(eq.location_id)) || eq.location_name });
  });

  router.get('/equipment/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const pathMap = getLocationPathMap();
    const eq = db
      .prepare(
        `SELECT e.*, l.name as location_name,
                (SELECT COUNT(*) FROM fault_reports f
                 WHERE f.equipment_id = e.id AND f.status IN ('Reported','Assigned','In Progress','Awaiting Parts')) as open_fault_count
         FROM equipment e
         JOIN locations l ON l.id = e.location_id
         WHERE e.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!eq) {
      res.status(404).json({ error: 'Equipment not found' });
      return;
    }
    const allowedLocs = getAllowedLocationSet(req.user);
    if (allowedLocs && !allowedLocs.has(Number(eq.location_id))) {
      res.status(403).json({ error: 'Forbidden: this device belongs to another hospital department.' });
      return;
    }
    res.json({ ...eq, location_path: pathMap.get(Number(eq.location_id)) || eq.location_name });
  });

  router.get('/equipment/:id/open-faults', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const rows = db
      .prepare(
        `SELECT f.id, f.severity, f.status, f.description, f.reported_at, u.name as reporter_name
         FROM fault_reports f
         JOIN users u ON u.id = f.reported_by
         WHERE f.equipment_id = ? AND f.status IN ('Reported', 'Assigned', 'In Progress', 'Awaiting Parts')
         ORDER BY f.reported_at DESC`
      )
      .all(id);
    res.json(rows);
  });

  router.get('/equipment/:id/qr', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const eq = db.prepare(`SELECT id, asset_tag, name FROM equipment WHERE id = ?`).get(id) as
      | { id: number; asset_tag: string; name: string }
      | undefined;
    if (!eq) {
      res.status(404).json({ error: 'Equipment not found' });
      return;
    }
    const baseUrl = process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`;
    const deviceUrl = `${baseUrl}/equipment/${encodeURIComponent(eq.asset_tag)}`;
    const reportUrl = `${baseUrl}/report/${encodeURIComponent(eq.asset_tag)}`;

    const svg = await QRCode.toString(deviceUrl, { type: 'svg', margin: 1, width: 220 });
    const dataUrl = await QRCode.toDataURL(deviceUrl, { margin: 1, width: 260 });

    res.json({
      asset_tag: eq.asset_tag,
      name: eq.name,
      device_url: deviceUrl,
      report_url: reportUrl,
      svg,
      data_url: dataUrl,
    });
  });

  router.get('/equipment/:id/history', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const eq = db.prepare(`SELECT id FROM equipment WHERE id = ?`).get(id);
    if (!eq) {
      res.status(404).json({ error: 'Equipment not found' });
      return;
    }

    const statusChanges = db
      .prepare(
        `SELECT h.id, 'status_change' as event_type, h.changed_at as timestamp,
                u.name as actor_name,
                COALESCE(h.old_status, 'None') || ' → ' || h.new_status as title,
                h.reason as details
         FROM equipment_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.equipment_id = ?`
      )
      .all(id) as Array<Record<string, unknown>>;

    const faults = db
      .prepare(
        `SELECT f.id, 'fault' as event_type, f.reported_at as timestamp,
                u.name as actor_name,
                f.severity || ' Fault (' || f.status || ')' as title,
                f.description || COALESCE(' — Resolution: ' || f.resolution_notes, '') as details
         FROM fault_reports f
         JOIN users u ON u.id = f.reported_by
         WHERE f.equipment_id = ?`
      )
      .all(id) as Array<Record<string, unknown>>;

    const workOrders = db
      .prepare(
        `SELECT w.id, 'work_order' as event_type,
                COALESCE(w.completed_at, w.started_at, w.scheduled_date || 'T00:00:00Z') as timestamp,
                u.name as actor_name,
                UPPER(SUBSTR(w.type,1,1)) || SUBSTR(w.type,2) || ' Work Order #' || w.id || ' (' || w.status || ')' as title,
                COALESCE(w.action_taken, w.findings, 'Scheduled for ' || w.scheduled_date) as details,
                w.cost, w.labour_hours
         FROM work_orders w
         LEFT JOIN users u ON u.id = w.assigned_to
         WHERE w.equipment_id = ?`
      )
      .all(id) as Array<Record<string, unknown>>;

    const locationAudit = db
      .prepare(
        `SELECT a.id, 'location_move' as event_type, a.created_at as timestamp,
                u.name as actor_name,
                'Equipment Relocated' as title,
                a.old_value || ' → ' || a.new_value as details
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.entity_type = 'equipment' AND a.entity_id = ? AND a.action = 'EQUIPMENT_RELOCATED'`
      )
      .all(id) as Array<Record<string, unknown>>;

    const combined = [...statusChanges, ...faults, ...workOrders, ...locationAudit].sort((a, b) =>
      String(b.timestamp).localeCompare(String(a.timestamp))
    );

    res.json(combined);
  });

  const equipmentBodySchema = z.object({
    asset_tag: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(150),
    category: z.string().trim().min(2).max(80),
    manufacturer: z.string().trim().min(1).max(100),
    model: z.string().trim().min(1).max(100),
    serial_number: z.string().trim().min(1).max(100),
    supplier: z.string().trim().max(120).nullable().optional(),
    purchase_date: z.string().trim().nullable().optional(),
    purchase_cost: z.number().nonnegative().nullable().optional(),
    warranty_expiry: z.string().trim().nullable().optional(),
    expected_life_years: z.number().int().positive().max(50).nullable().optional(),
    criticality: z.enum(['high', 'medium', 'low']),
    status: z.enum(['Active', 'Under Maintenance', 'Out of Service', 'Decommissioned']).optional(),
    location_id: z.number().int().positive(),
    notes: z.string().max(1000).nullable().optional(),
  });

  router.post('/equipment', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const parsed = equipmentBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid equipment data', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const dup = db.prepare(`SELECT id FROM equipment WHERE LOWER(asset_tag) = LOWER(?)`).get(d.asset_tag);
    if (dup) {
      res.status(409).json({ error: `Asset tag "${d.asset_tag}" is already assigned to another device.` });
      return;
    }
    const loc = db.prepare(`SELECT id FROM locations WHERE id = ?`).get(d.location_id);
    if (!loc) {
      res.status(400).json({ error: 'Selected location does not exist.' });
      return;
    }

    const status = d.status ?? 'Active';
    const result = db
      .prepare(
        `INSERT INTO equipment (
          asset_tag, name, category, manufacturer, model, serial_number, supplier,
          purchase_date, purchase_cost, warranty_expiry, expected_life_years,
          criticality, status, location_id, qr_code_url, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.asset_tag,
        d.name,
        d.category,
        d.manufacturer,
        d.model,
        d.serial_number,
        d.supplier ?? null,
        d.purchase_date ?? null,
        d.purchase_cost ?? null,
        d.warranty_expiry ?? null,
        d.expected_life_years ?? null,
        d.criticality,
        status,
        d.location_id,
        `/equipment/${encodeURIComponent(d.asset_tag)}`,
        d.notes ?? null
      );

    const id = Number(result.lastInsertRowid);
    db.prepare(
      `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason)
       VALUES (?, NULL, ?, ?, 'Equipment registered')`
    ).run(id, status, req.user!.id);

    const created = db.prepare(`SELECT * FROM equipment WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      userId: req.user!.id,
      action: 'EQUIPMENT_CREATED',
      entityType: 'equipment',
      entityId: id,
      newValue: created,
      ipAddress: getClientIp(req),
    });

    res.status(201).json(created);
  });

  router.patch('/equipment/:id', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM equipment WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Equipment not found' });
      return;
    }

    const parsed = equipmentBodySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid equipment update payload', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    if (d.asset_tag && d.asset_tag.toLowerCase() !== String(existing.asset_tag).toLowerCase()) {
      const dup = db
        .prepare(`SELECT id FROM equipment WHERE LOWER(asset_tag) = LOWER(?) AND id != ?`)
        .get(d.asset_tag, id);
      if (dup) {
        res.status(409).json({ error: `Asset tag "${d.asset_tag}" is already in use.` });
        return;
      }
    }

    const nextTag = d.asset_tag ?? String(existing.asset_tag);
    const nextStatus = d.status ?? String(existing.status);
    const nextLoc = d.location_id ?? Number(existing.location_id);

    db.prepare(
      `UPDATE equipment SET
        asset_tag = ?, name = ?, category = ?, manufacturer = ?, model = ?, serial_number = ?,
        supplier = ?, purchase_date = ?, purchase_cost = ?, warranty_expiry = ?,
        expected_life_years = ?, criticality = ?, status = ?, location_id = ?,
        qr_code_url = ?, notes = ?
       WHERE id = ?`
    ).run(
      nextTag,
      d.name ?? existing.name,
      d.category ?? existing.category,
      d.manufacturer ?? existing.manufacturer,
      d.model ?? existing.model,
      d.serial_number ?? existing.serial_number,
      d.supplier !== undefined ? d.supplier : existing.supplier,
      d.purchase_date !== undefined ? d.purchase_date : existing.purchase_date,
      d.purchase_cost !== undefined ? d.purchase_cost : existing.purchase_cost,
      d.warranty_expiry !== undefined ? d.warranty_expiry : existing.warranty_expiry,
      d.expected_life_years !== undefined ? d.expected_life_years : existing.expected_life_years,
      d.criticality ?? existing.criticality,
      nextStatus,
      nextLoc,
      `/equipment/${encodeURIComponent(nextTag)}`,
      d.notes !== undefined ? d.notes : existing.notes,
      id
    );

    if (nextStatus !== existing.status) {
      db.prepare(
        `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason)
         VALUES (?, ?, ?, ?, 'Manual status update by manager/admin')`
      ).run(id, existing.status, nextStatus, req.user!.id);
      emitGlobalOperationalEvent('equipment:status-changed', {
        equipment_id: id,
        old_status: existing.status,
        status: nextStatus,
      });
    }

    if (nextLoc !== Number(existing.location_id)) {
      const pathMap = getLocationPathMap();
      writeAuditLog({
        userId: req.user!.id,
        action: 'EQUIPMENT_RELOCATED',
        entityType: 'equipment',
        entityId: id,
        oldValue: pathMap.get(Number(existing.location_id)) || existing.location_id,
        newValue: pathMap.get(nextLoc) || nextLoc,
        ipAddress: getClientIp(req),
      });
    }

    const updated = db.prepare(`SELECT * FROM equipment WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      userId: req.user!.id,
      action: 'EQUIPMENT_UPDATED',
      entityType: 'equipment',
      entityId: id,
      oldValue: existing,
      newValue: updated,
      ipAddress: getClientIp(req),
    });

    res.json(updated);
  });

  // CSV Import (FR-208)
  router.post('/equipment/import', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      csvText: z.string().min(5).max(500000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'CSV content is required.' });
      return;
    }

    const lines = parsed.data.csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      res.status(400).json({ error: 'CSV must include a header row and at least one data row.' });
      return;
    }

    const parseCsvLine = (line: string): string[] => {
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    };

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const locations = db.prepare(`SELECT id, name FROM locations`).all() as Array<{ id: number; name: string }>;
    const pathMap = getLocationPathMap();

    let importedCount = 0;
    const errors: Array<{ row: number; asset_tag?: string; reason: string }> = [];

    for (let i = 1; i < lines.length; i++) {
      const vals = parseCsvLine(lines[i]);
      const rowObj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        rowObj[h] = vals[idx] ?? '';
      });

      const assetTag = rowObj.asset_tag || rowObj['asset tag'] || '';
      const name = rowObj.name || '';
      const category = rowObj.category || 'General Biomedical';
      const manufacturer = rowObj.manufacturer || '';
      const model = rowObj.model || '';
      const serial = rowObj.serial_number || rowObj['serial number'] || '';
      const criticality = (rowObj.criticality || 'medium').toLowerCase();
      const locQuery = (rowObj.location || rowObj.location_name || '').toLowerCase();

      if (!assetTag || !name || !manufacturer || !model || !serial) {
        errors.push({ row: i + 1, asset_tag: assetTag, reason: 'Missing required fields (asset_tag, name, manufacturer, model, serial_number).' });
        continue;
      }
      if (!['high', 'medium', 'low'].includes(criticality)) {
        errors.push({ row: i + 1, asset_tag: assetTag, reason: `Invalid criticality "${criticality}". Must be high, medium, or low.` });
        continue;
      }
      const dup = db.prepare(`SELECT id FROM equipment WHERE LOWER(asset_tag) = LOWER(?)`).get(assetTag);
      if (dup) {
        errors.push({ row: i + 1, asset_tag: assetTag, reason: `Duplicate asset tag "${assetTag}".` });
        continue;
      }

      const matchedLoc =
        locations.find((l) => l.name.toLowerCase() === locQuery || (pathMap.get(l.id) || '').toLowerCase() === locQuery) ||
        locations[0];
      if (!matchedLoc) {
        errors.push({ row: i + 1, asset_tag: assetTag, reason: 'No matching location found.' });
        continue;
      }

      const purchaseCost = rowObj.purchase_cost ? Number(rowObj.purchase_cost) : null;
      const resInsert = db
        .prepare(
          `INSERT INTO equipment (
            asset_tag, name, category, manufacturer, model, serial_number, supplier,
            purchase_date, purchase_cost, warranty_expiry, criticality, status, location_id, qr_code_url, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?)`
        )
        .run(
          assetTag,
          name,
          category,
          manufacturer,
          model,
          serial,
          rowObj.supplier || null,
          rowObj.purchase_date || null,
          Number.isFinite(purchaseCost) ? purchaseCost : null,
          rowObj.warranty_expiry || null,
          criticality,
          matchedLoc.id,
          `/equipment/${encodeURIComponent(assetTag)}`,
          rowObj.notes || null
        );

      const newEqId = Number(resInsert.lastInsertRowid);
      db.prepare(
        `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason)
         VALUES (?, NULL, 'Active', ?, 'Imported via CSV register')`
      ).run(newEqId, req.user!.id);

      importedCount += 1;
    }

    writeAuditLog({
      userId: req.user!.id,
      action: 'EQUIPMENT_CSV_IMPORT',
      entityType: 'equipment',
      entityId: null,
      newValue: { importedCount, errorCount: errors.length },
      ipAddress: getClientIp(req),
    });

    res.json({ importedCount, errors });
  });

  // ================= PHOTO UPLOADS =================
  router.post(
    '/uploads/fault-photo',
    requireAuth,
    requireRole('clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'system_admin'),
    (req, res) => {
      const schema = z.object({
        dataUrl: z.string().min(20).max(3_200_000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid image payload or file exceeds 2MB.' });
        return;
      }

      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(parsed.data.dataUrl);
      if (!match) {
        res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are permitted.' });
        return;
      }

      const mime = match[1];
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'Image size must be 2MB or less.' });
        return;
      }

      // Verify magic bytes
      const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
      const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      const isWebp =
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP';

      if ((mime === 'image/png' && !isPng) || (mime === 'image/jpeg' && !isJpeg) || (mime === 'image/webp' && !isWebp)) {
        res.status(400).json({ error: 'Image header does not match declared file format.' });
        return;
      }

      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const filename = `${crypto.randomUUID()}.${ext}`;
      const destPath = path.resolve(uploadsDir, filename);
      if (!destPath.startsWith(uploadsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path' });
        return;
      }
      fs.writeFileSync(destPath, buffer);
      res.status(201).json({ url: `/api/uploads/${filename}` });
    }
  );

  router.get('/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(targetPath);
  });

  // ================= FAULT REPORTS =================
  type EnrichedFaultRow = Record<string, unknown> & {
    id: number;
    reported_by: number;
    assigned_to: number | null;
    status: string;
    location_id: number;
    location_path: string;
  };

  function enrichFaultQuery(whereSql = '', params: unknown[] = []): EnrichedFaultRow[] {
    const pathMap = getLocationPathMap();
    const rows = db
      .prepare(
        `SELECT f.*,
                e.name as equipment_name, e.asset_tag, e.location_id,
                rep.name as reporter_name,
                ass.name as assignee_name,
                (SELECT w.id FROM work_orders w WHERE w.fault_id = f.id ORDER BY w.id DESC LIMIT 1) as work_order_id
         FROM fault_reports f
         JOIN equipment e ON e.id = f.equipment_id
         JOIN users rep ON rep.id = f.reported_by
         LEFT JOIN users ass ON ass.id = f.assigned_to
         ${whereSql}
         ORDER BY
           CASE f.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END,
           f.reported_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      ...r,
      location_path: pathMap.get(Number(r.location_id)) || '',
    })) as EnrichedFaultRow[];
  }

  function canViewFault(
    user: AuthenticatedRequest['user'],
    fault: { reported_by: number; assigned_to: number | null; status: string; location_id?: number }
  ): boolean {
    if (!user) return false;
    if (['manager', 'cno', 'administrator', 'system_admin'].includes(user.role)) return true;
    if (user.role === 'lead_nurse') {
      if (fault.reported_by === user.id) return true;
      const allowed = getAllowedLocationSet(user);
      return Boolean(allowed && fault.location_id !== undefined && allowed.has(Number(fault.location_id)));
    }
    if (user.role === 'technician') {
      return fault.assigned_to === user.id || ['Reported', 'Assigned', 'In Progress', 'Awaiting Parts'].includes(fault.status);
    }
    return fault.reported_by === user.id;
  }

  router.get('/faults', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const severityFilter = typeof req.query.severity === 'string' ? req.query.severity : '';

    let where = 'WHERE 1=1';
    const params: unknown[] = [];

    if (user.role === 'clinical') {
      where += ' AND f.reported_by = ?';
      params.push(user.id);
    } else if (user.role === 'lead_nurse') {
      const subtree = getDepartmentSubtreeIds(user.department_id);
      if (subtree.length > 0) {
        const ph = subtree.map(() => '?').join(',');
        where += ` AND (e.location_id IN (${ph}) OR f.reported_by = ?)`;
        params.push(...subtree, user.id);
      } else {
        where += ' AND f.reported_by = ?';
        params.push(user.id);
      }
    } else if (user.role === 'technician') {
      where += ` AND (f.assigned_to = ? OR f.status IN ('Reported', 'Assigned', 'In Progress', 'Awaiting Parts'))`;
      params.push(user.id);
    }

    if (statusFilter) {
      where += ' AND f.status = ?';
      params.push(statusFilter);
    }
    if (severityFilter) {
      where += ' AND f.severity = ?';
      params.push(severityFilter);
    }

    res.json(enrichFaultQuery(where, params));
  });

  router.get('/faults/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const list = enrichFaultQuery('WHERE f.id = ?', [id]);
    const fault = list[0] as
      | (Record<string, unknown> & { reported_by: number; assigned_to: number | null; status: string; location_id: number })
      | undefined;
    if (!fault) {
      res.status(404).json({ error: 'Fault report not found' });
      return;
    }
    if (!canViewFault(req.user, fault)) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this fault report' });
      return;
    }
    const comments = db
      .prepare(
        `SELECT c.*, u.name as user_name, u.role as user_role
         FROM comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.fault_id = ?
         ORDER BY c.created_at ASC`
      )
      .all(id);

    const workOrder = fault.work_order_id
      ? db
          .prepare(
            `SELECT w.*, u.name as assignee_name
             FROM work_orders w
             LEFT JOIN users u ON u.id = w.assigned_to
             WHERE w.id = ?`
          )
          .get(fault.work_order_id)
      : null;

    res.json({ fault, comments, workOrder });
  });

  router.post(
    '/faults',
    requireAuth,
    requireRole('clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        equipment_id: z.number().int().positive(),
        description: z.string().trim().min(5).max(2000),
        severity: z.enum(['Critical', 'High', 'Medium', 'Low']),
        photo_url: z.string().max(300).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please provide equipment, severity, and a short fault description.' });
        return;
      }

      const eq = db.prepare(`SELECT id, name, asset_tag, status, location_id FROM equipment WHERE id = ?`).get(parsed.data.equipment_id) as
        | { id: number; name: string; asset_tag: string; status: string; location_id: number }
        | undefined;
      if (!eq) {
        res.status(404).json({ error: 'Equipment not found' });
        return;
      }
      if (eq.status === 'Decommissioned') {
        res.status(400).json({ error: 'Cannot report a fault on decommissioned equipment.' });
        return;
      }

      if (parsed.data.photo_url && !/^\/api\/uploads\/[a-f0-9-]+\.(png|jpg|webp)$/.test(parsed.data.photo_url)) {
        res.status(400).json({ error: 'Invalid photo attachment reference.' });
        return;
      }

      const result = db
        .prepare(
          `INSERT INTO fault_reports (equipment_id, reported_by, description, severity, photo_url, status)
           VALUES (?, ?, ?, ?, ?, 'Reported')`
        )
        .run(
          parsed.data.equipment_id,
          req.user!.id,
          parsed.data.description,
          parsed.data.severity,
          parsed.data.photo_url ?? null
        );
      const faultId = Number(result.lastInsertRowid);

      // FR-312: Critical fault immediately sets device Out of Service
      if (parsed.data.severity === 'Critical') {
        syncEquipmentStatusFromOpenWork(eq.id, req.user!.id, `Critical fault #${faultId} reported`);
      }

      const created = enrichFaultQuery('WHERE f.id = ?', [faultId])[0] as Record<string, unknown> & {
        id: number;
        reported_by: number;
        assigned_to: number | null;
        status: string;
        location_id: number;
      };

      writeAuditLog({
        userId: req.user!.id,
        action: 'FAULT_REPORTED',
        entityType: 'fault_report',
        entityId: faultId,
        newValue: { equipment_id: eq.id, severity: parsed.data.severity, status: 'Reported' },
        ipAddress: getClientIp(req),
      });

      const isCritical = parsed.data.severity === 'Critical';
      notifyRoles(['manager', 'cno', 'system_admin'], {
        type: isCritical ? 'fault_critical' : 'fault_reported',
        title: `${parsed.data.severity} Fault: ${eq.name} (${eq.asset_tag})`,
        body: parsed.data.description,
        entityType: 'fault',
        entityId: faultId,
        isCritical,
        excludeUserId: req.user!.id,
      });

      // Notify Lead Nurse of the affected department
      const deptLeadNurses = db
        .prepare(`SELECT id, department_id FROM users WHERE active = 1 AND role = 'lead_nurse' AND department_id IS NOT NULL`)
        .all() as Array<{ id: number; department_id: number }>;
      for (const ln of deptLeadNurses) {
        if (ln.id !== req.user!.id && getDepartmentSubtreeIds(ln.department_id).includes(eq.location_id)) {
          createAndPushNotification({
            userId: ln.id,
            type: isCritical ? 'fault_critical' : 'fault_reported',
            title: `Department Fault #${faultId}: ${eq.name}`,
            body: parsed.data.description,
            entityType: 'fault',
            entityId: faultId,
            isCritical,
          });
        }
      }

      if (isCritical) {
        notifyRoles(['technician'], {
          type: 'fault_critical',
          title: `CRITICAL ALERT: ${eq.name} (${eq.asset_tag})`,
          body: `${parsed.data.description} — Equipment marked Out of Service.`,
          entityType: 'fault',
          entityId: faultId,
          isCritical: true,
          excludeUserId: req.user!.id,
        });
      }

      emitFaultEvent('fault:created', created);
      res.status(201).json(created);
    }
  );

  router.patch(
    '/faults/:id/assign',
    requireAuth,
    requireRole('manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const fault = db.prepare(`SELECT * FROM fault_reports WHERE id = ?`).get(id) as
        | {
            id: number;
            equipment_id: number;
            reported_by: number;
            assigned_to: number | null;
            status: string;
            severity: string;
          }
        | undefined;
      if (!fault) {
        res.status(404).json({ error: 'Fault report not found' });
        return;
      }
      if (['Resolved', 'Closed'].includes(fault.status)) {
        res.status(400).json({ error: `Cannot assign a fault that is already ${fault.status}.` });
        return;
      }

      const schema = z.object({ assigned_to: z.number().int().positive() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid technician ID is required.' });
        return;
      }

      const tech = db
        .prepare(`SELECT id, name, role, active FROM users WHERE id = ?`)
        .get(parsed.data.assigned_to) as { id: number; name: string; role: UserRole; active: number } | undefined;
      if (!tech || tech.active !== 1 || !['technician', 'manager', 'system_admin'].includes(tech.role)) {
        res.status(400).json({ error: 'Assignee must be an active technician or biomedical engineer.' });
        return;
      }

      const nextStatus = fault.status === 'Reported' ? 'Assigned' : fault.status;
      const today = new Date().toISOString().slice(0, 10);

      db.transaction(() => {
        db.prepare(`UPDATE fault_reports SET assigned_to = ?, status = ? WHERE id = ?`).run(
          tech.id,
          nextStatus,
          id
        );
        const existingWO = db
          .prepare(`SELECT id FROM work_orders WHERE fault_id = ? AND status IN ('Open', 'In Progress')`)
          .get(id) as { id: number } | undefined;
        if (existingWO) {
          db.prepare(`UPDATE work_orders SET assigned_to = ? WHERE id = ?`).run(tech.id, existingWO.id);
        } else {
          db.prepare(
            `INSERT INTO work_orders (equipment_id, fault_id, type, status, assigned_to, scheduled_date)
             VALUES (?, ?, 'corrective', 'Open', ?, ?)`
          ).run(fault.equipment_id, id, tech.id, today);
        }
      })();

      const eq = db.prepare(`SELECT name, asset_tag FROM equipment WHERE id = ?`).get(fault.equipment_id) as {
        name: string;
        asset_tag: string;
      };

      writeAuditLog({
        userId: req.user!.id,
        action: 'FAULT_ASSIGNED',
        entityType: 'fault_report',
        entityId: id,
        oldValue: { assigned_to: fault.assigned_to, status: fault.status },
        newValue: { assigned_to: tech.id, status: nextStatus },
        ipAddress: getClientIp(req),
      });

      createAndPushNotification({
        userId: tech.id,
        type: 'fault_assigned',
        title: `Fault Assigned: ${eq.name} (${eq.asset_tag})`,
        body: `You have been assigned ${fault.severity} fault #${id}.`,
        entityType: 'fault',
        entityId: id,
        isCritical: fault.severity === 'Critical',
      });

      if (fault.reported_by !== req.user!.id) {
        createAndPushNotification({
          userId: fault.reported_by,
          type: 'fault_status',
          title: `Fault #${id} Assigned to ${tech.name}`,
          body: `${eq.name} (${eq.asset_tag}) has been assigned for repair.`,
          entityType: 'fault',
          entityId: id,
        });
      }

      const updated = enrichFaultQuery('WHERE f.id = ?', [id])[0] as Record<string, unknown> & {
        id: number;
        reported_by: number;
        assigned_to: number | null;
        status: string;
      };
      emitFaultEvent('fault:assigned', updated);
      emitGlobalOperationalEvent('workorder:updated', { fault_id: id });
      res.json(updated);
    }
  );

  router.patch('/faults/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const fault = db.prepare(`SELECT * FROM fault_reports WHERE id = ?`).get(id) as
      | {
          id: number;
          equipment_id: number;
          reported_by: number;
          assigned_to: number | null;
          status: string;
          severity: string;
          resolved_at: string | null;
        }
      | undefined;
    if (!fault) {
      res.status(404).json({ error: 'Fault report not found' });
      return;
    }

    const schema = z.object({
      status: z.enum(['In Progress', 'Awaiting Parts', 'Resolved', 'Closed']),
      findings: z.string().trim().max(2000).optional(),
      action_taken: z.string().trim().max(2000).optional(),
      parts_note: z.string().trim().max(500).optional(),
      labour_hours: z.number().nonnegative().max(1000).optional(),
      cost: z.number().nonnegative().max(10_000_000).optional(),
      cancel_reason: z.string().trim().max(500).optional(),
      parts_used: z
        .array(
          z.object({
            spare_part_id: z.number().int().positive(),
            quantity_used: z.number().int().positive(),
          })
        )
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status transition payload', details: parsed.error.flatten() });
      return;
    }

    const user = req.user!;
    const target = parsed.data.status;
    const from = fault.status;
    const isManagerOrAdmin = user.role === 'manager' || user.role === 'system_admin';
    const isAssignedTech = fault.assigned_to === user.id && user.role === 'technician';
    const isReporter = fault.reported_by === user.id;

    // Validate workflow transitions (Slide 9 + Section 5)
    if ((from === 'Assigned' || from === 'Awaiting Parts') && target === 'In Progress') {
      if (!isAssignedTech && !isManagerOrAdmin) {
        res.status(403).json({ error: 'Only the assigned technician or a manager can start or resume repair.' });
        return;
      }
      const nowIso = new Date().toISOString();
      db.transaction(() => {
        db.prepare(
          `UPDATE fault_reports SET status = 'In Progress', acknowledged_at = COALESCE(acknowledged_at, ?) WHERE id = ?`
        ).run(nowIso, id);
        db.prepare(
          `UPDATE work_orders SET status = 'In Progress', started_at = COALESCE(started_at, ?)
           WHERE fault_id = ? AND status = 'Open'`
        ).run(nowIso, id);
        if (from === 'Awaiting Parts') {
          db.prepare(`INSERT INTO comments (fault_id, user_id, body) VALUES (?, ?, ?)`).run(
            id,
            user.id,
            'Required parts received; repair resumed (In Progress).'
          );
        }
      })();
      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} moved to In Progress`);
      if (fault.reported_by !== user.id) {
        createAndPushNotification({
          userId: fault.reported_by,
          type: 'fault_status',
          title: from === 'Awaiting Parts' ? `Repair Resumed on Fault #${id}` : `Repair Started on Fault #${id}`,
          body: from === 'Awaiting Parts' ? `Spare parts received; repair is now back in progress.` : `A biomedical technician has begun diagnostics and repair.`,
          entityType: 'fault',
          entityId: id,
        });
      }
    } else if (from === 'In Progress' && target === 'Awaiting Parts') {
      if (!isAssignedTech && !isManagerOrAdmin) {
        res.status(403).json({ error: 'Only the assigned technician or a manager can mark a fault Awaiting Parts.' });
        return;
      }
      const partsNote = parsed.data.parts_note || 'Waiting on required replacement parts.';
      db.transaction(() => {
        db.prepare(`UPDATE fault_reports SET status = 'Awaiting Parts' WHERE id = ?`).run(id);
        db.prepare(`INSERT INTO comments (fault_id, user_id, body) VALUES (?, ?, ?)`).run(
          id,
          user.id,
          `Status changed to Awaiting Parts: ${partsNote}`
        );
      })();
      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} waiting on parts`);
      if (fault.reported_by !== user.id) {
        createAndPushNotification({
          userId: fault.reported_by,
          type: 'fault_status',
          title: `Fault #${id} Awaiting Parts`,
          body: partsNote,
          entityType: 'fault',
          entityId: id,
        });
      }
      notifyRoles(['manager'], {
        type: 'fault_status',
        title: `Fault #${id} Awaiting Parts`,
        body: partsNote,
        entityType: 'fault',
        entityId: id,
        excludeUserId: user.id,
      });
    } else if ((from === 'In Progress' || from === 'Awaiting Parts') && target === 'Resolved') {
      if (!isAssignedTech && !isManagerOrAdmin) {
        res.status(403).json({ error: 'Only the assigned technician or a manager can resolve this fault.' });
        return;
      }
      if (!parsed.data.findings || parsed.data.findings.length < 3 || !parsed.data.action_taken || parsed.data.action_taken.length < 3) {
        res.status(400).json({ error: 'Findings and action taken are required to resolve a fault (FR-306).' });
        return;
      }
      const nowIso = new Date().toISOString();
      const partsUsed = parsed.data.parts_used ?? [];

      try {
        db.transaction(() => {
          let partsCost = 0;
          const wo = db
            .prepare(`SELECT id FROM work_orders WHERE fault_id = ? ORDER BY id DESC LIMIT 1`)
            .get(id) as { id: number } | undefined;

          let woId = wo?.id;
          if (!woId) {
            const woIns = db
              .prepare(
                `INSERT INTO work_orders (equipment_id, fault_id, type, status, assigned_to, scheduled_date, started_at)
                 VALUES (?, ?, 'corrective', 'In Progress', ?, ?, ?)`
              )
              .run(fault.equipment_id, id, fault.assigned_to ?? user.id, nowIso.slice(0, 10), nowIso);
            woId = Number(woIns.lastInsertRowid);
          }

          for (const item of partsUsed) {
            const part = db
              .prepare(`SELECT id, name, quantity_in_stock, reorder_level, unit_cost FROM spare_parts WHERE id = ?`)
              .get(item.spare_part_id) as
              | { id: number; name: string; quantity_in_stock: number; reorder_level: number; unit_cost: number }
              | undefined;
            if (!part) throw new Error(`Spare part #${item.spare_part_id} not found.`);
            if (part.quantity_in_stock < item.quantity_used) {
              throw new Error(`Insufficient stock for "${part.name}" (available: ${part.quantity_in_stock}).`);
            }
            const nextQty = part.quantity_in_stock - item.quantity_used;
            db.prepare(`UPDATE spare_parts SET quantity_in_stock = ? WHERE id = ?`).run(nextQty, part.id);
            db.prepare(
              `INSERT INTO work_order_parts (work_order_id, spare_part_id, quantity_used)
               VALUES (?, ?, ?)
               ON CONFLICT(work_order_id, spare_part_id) DO UPDATE SET quantity_used = quantity_used + excluded.quantity_used`
            ).run(woId, part.id, item.quantity_used);
            partsCost += part.unit_cost * item.quantity_used;

            if (nextQty <= part.reorder_level) {
              notifyRoles(['manager'], {
                type: 'low_stock',
                title: `Low Spare Part Stock: ${part.name}`,
                body: `Remaining quantity is ${nextQty} (reorder level: ${part.reorder_level}).`,
                entityType: 'spare_part',
                entityId: part.id,
              });
            }
          }

          const totalCost = parsed.data.cost ?? partsCost;
          const resolutionSummary = `Findings: ${parsed.data.findings} | Action: ${parsed.data.action_taken}`;
          db.prepare(
            `UPDATE fault_reports SET status = 'Resolved', resolved_at = ?, resolution_notes = ? WHERE id = ?`
          ).run(nowIso, resolutionSummary, id);

          db.prepare(
            `UPDATE work_orders SET status = 'Completed', completed_at = ?, findings = ?, action_taken = ?, labour_hours = ?, cost = ?
             WHERE id = ?`
          ).run(
            nowIso,
            parsed.data.findings,
            parsed.data.action_taken,
            parsed.data.labour_hours ?? 1,
            totalCost,
            woId
          );
        })();
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to resolve fault.' });
        return;
      }

      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} resolved`);
      if (fault.reported_by !== user.id) {
        createAndPushNotification({
          userId: fault.reported_by,
          type: 'fault_resolved',
          title: `Fault #${id} Resolved — Please Confirm`,
          body: `Repair completed. Confirm closure or reopen within 7 days if issue persists.`,
          entityType: 'fault',
          entityId: id,
        });
      }
      notifyRoles(['manager'], {
        type: 'fault_resolved',
        title: `Fault #${id} Resolved`,
        body: `Findings: ${parsed.data.findings}`,
        entityType: 'fault',
        entityId: id,
        excludeUserId: user.id,
      });
    } else if (from === 'Resolved' && target === 'Closed') {
      if (!isManagerOrAdmin && !isReporter && user.role !== 'cno') {
        res.status(403).json({ error: 'Only the reporter, CNO, or a manager can close a resolved fault.' });
        return;
      }
      const nowIso = new Date().toISOString();
      db.prepare(`UPDATE fault_reports SET status = 'Closed', closed_at = ? WHERE id = ?`).run(nowIso, id);
      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} closed`);
    } else if (from === 'Resolved' && target === 'In Progress') {
      if (!isManagerOrAdmin && !isReporter) {
        res.status(403).json({ error: 'Only the reporter or a manager can reopen a resolved fault.' });
        return;
      }
      if (fault.resolved_at) {
        const diffDays = (Date.now() - new Date(fault.resolved_at).getTime()) / (24 * 3600 * 1000);
        if (diffDays > 7) {
          res.status(400).json({ error: 'Resolved faults can only be reopened within 7 days (FR-309). Please report a new fault.' });
          return;
        }
      }
      db.transaction(() => {
        db.prepare(`UPDATE fault_reports SET status = 'In Progress', resolved_at = NULL WHERE id = ?`).run(id);
        db.prepare(`UPDATE work_orders SET status = 'In Progress', completed_at = NULL WHERE fault_id = ?`).run(id);
      })();
      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} reopened`);
      if (fault.assigned_to) {
        createAndPushNotification({
          userId: fault.assigned_to,
          type: 'fault_reopened',
          title: `Fault #${id} Reopened`,
          body: `The reporter or manager reopened this fault for further inspection.`,
          entityType: 'fault',
          entityId: id,
        });
      }
    } else if ((from === 'Reported' || from === 'Assigned') && target === 'Closed') {
      if (!isManagerOrAdmin) {
        res.status(403).json({ error: 'Only a manager or system admin can cancel an unstarted fault.' });
        return;
      }
      if (!parsed.data.cancel_reason || parsed.data.cancel_reason.length < 3) {
        res.status(400).json({ error: 'A cancellation reason is required (e.g., duplicate or false alarm).' });
        return;
      }
      const nowIso = new Date().toISOString();
      db.transaction(() => {
        db.prepare(
          `UPDATE fault_reports SET status = 'Closed', closed_at = ?, cancel_reason = ? WHERE id = ?`
        ).run(nowIso, parsed.data.cancel_reason, id);
        db.prepare(`UPDATE work_orders SET status = 'Cancelled' WHERE fault_id = ? AND status IN ('Open','In Progress')`).run(id);
      })();
      syncEquipmentStatusFromOpenWork(fault.equipment_id, user.id, `Fault #${id} cancelled: ${parsed.data.cancel_reason}`);
    } else {
      res.status(400).json({ error: `Transition from "${from}" to "${target}" is not permitted.` });
      return;
    }

    writeAuditLog({
      userId: user.id,
      action: 'FAULT_STATUS_CHANGED',
      entityType: 'fault_report',
      entityId: id,
      oldValue: { status: from },
      newValue: { status: target, cancel_reason: parsed.data.cancel_reason },
      ipAddress: getClientIp(req),
    });

    const updated = enrichFaultQuery('WHERE f.id = ?', [id])[0] as Record<string, unknown> & {
      id: number;
      reported_by: number;
      assigned_to: number | null;
      status: string;
    };
    emitFaultEvent('fault:updated', updated);
    emitGlobalOperationalEvent('workorder:updated', { fault_id: id });
    res.json(updated);
  });

  router.post(
    '/faults/:id/comments',
    requireAuth,
    requireRole('clinical', 'lead_nurse', 'cno', 'technician', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const fault = db
        .prepare(
          `SELECT f.id, f.reported_by, f.assigned_to, f.status, f.equipment_id, e.location_id
           FROM fault_reports f JOIN equipment e ON e.id = f.equipment_id WHERE f.id = ?`
        )
        .get(id) as
        | { id: number; reported_by: number; assigned_to: number | null; status: string; equipment_id: number; location_id: number }
        | undefined;
      if (!fault) {
        res.status(404).json({ error: 'Fault report not found' });
        return;
      }
      if (!canViewFault(req.user, fault)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const schema = z.object({ body: z.string().trim().min(1).max(1500) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Comment text is required.' });
        return;
      }

      const result = db
        .prepare(`INSERT INTO comments (fault_id, user_id, body) VALUES (?, ?, ?)`)
        .run(id, req.user!.id, parsed.data.body);
      const commentId = Number(result.lastInsertRowid);
      const comment = db
        .prepare(
          `SELECT c.*, u.name as user_name, u.role as user_role
           FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`
        )
        .get(commentId);

      // Notify watchers
      const watchers = new Set<number>();
      if (fault.reported_by !== req.user!.id) watchers.add(fault.reported_by);
      if (fault.assigned_to && fault.assigned_to !== req.user!.id) watchers.add(fault.assigned_to);
      for (const uid of watchers) {
        createAndPushNotification({
          userId: uid,
          type: 'fault_comment',
          title: `New Comment on Fault #${id}`,
          body: `${req.user!.name}: ${parsed.data.body.slice(0, 100)}`,
          entityType: 'fault',
          entityId: id,
        });
      }

      emitFaultEvent('fault:commented', {
        id: fault.id,
        reported_by: fault.reported_by,
        assigned_to: fault.assigned_to,
        status: fault.status,
        comment,
      });

      res.status(201).json(comment);
    }
  );

  router.post(
    '/faults/:id/escalate',
    requireAuth,
    requireRole('manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const fault = db
        .prepare(
          `SELECT f.*, e.name as equipment_name, e.asset_tag
           FROM fault_reports f JOIN equipment e ON e.id = f.equipment_id
           WHERE f.id = ?`
        )
        .get(id) as
        | {
            id: number;
            reported_by: number;
            assigned_to: number | null;
            status: string;
            severity: string;
            equipment_name: string;
            asset_tag: string;
          }
        | undefined;
      if (!fault) {
        res.status(404).json({ error: 'Fault not found' });
        return;
      }
      const escalatedAt = new Date().toISOString();
      db.prepare(`UPDATE fault_reports SET escalated_at = ? WHERE id = ?`).run(escalatedAt, id);

      writeAuditLog({
        userId: req.user!.id,
        action: 'FAULT_ESCALATED_MANUAL',
        entityType: 'fault_report',
        entityId: id,
        newValue: { escalated_at: escalatedAt },
        ipAddress: getClientIp(req),
      });

      notifyRoles(['manager', 'technician'], {
        type: 'fault_escalation',
        title: `ESCALATED: ${fault.equipment_name} (${fault.asset_tag})`,
        body: `Fault #${id} (${fault.severity}) has been escalated for immediate attention.`,
        entityType: 'fault',
        entityId: id,
        isCritical: true,
      });

      emitFaultEvent('fault:updated', {
        id: fault.id,
        reported_by: fault.reported_by,
        assigned_to: fault.assigned_to,
        status: fault.status,
        escalated_at: escalatedAt,
      });
      res.json({ ok: true, escalated_at: escalatedAt });
    }
  );

  // ================= WORK ORDERS =================
  router.get(
    '/work-orders',
    requireAuth,
    requireRole('lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const pathMap = getLocationPathMap();
      const user = req.user!;
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
      const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';

      let where = 'WHERE 1=1';
      const params: unknown[] = [];

      if (user.role === 'technician') {
        where += ` AND (w.assigned_to = ? OR w.status = 'Open')`;
        params.push(user.id);
      } else if (user.role === 'lead_nurse') {
        const subtree = getDepartmentSubtreeIds(user.department_id);
        if (subtree.length > 0) {
          where += ` AND e.location_id IN (${subtree.map(() => '?').join(',')})`;
          params.push(...subtree);
        } else {
          res.json([]);
          return;
        }
      }
      if (statusFilter) {
        where += ' AND w.status = ?';
        params.push(statusFilter);
      }
      if (typeFilter) {
        where += ' AND w.type = ?';
        params.push(typeFilter);
      }

      const rows = db
        .prepare(
          `SELECT w.*, e.name as equipment_name, e.asset_tag, e.location_id, u.name as assignee_name
           FROM work_orders w
           JOIN equipment e ON e.id = w.equipment_id
           LEFT JOIN users u ON u.id = w.assigned_to
           ${where}
           ORDER BY
             CASE w.status WHEN 'In Progress' THEN 1 WHEN 'Open' THEN 2 WHEN 'Completed' THEN 3 ELSE 4 END,
             w.scheduled_date ASC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      const partsStmt = db.prepare(
        `SELECT wop.spare_part_id, sp.name as part_name, sp.part_number, wop.quantity_used, sp.unit_cost
         FROM work_order_parts wop
         JOIN spare_parts sp ON sp.id = wop.spare_part_id
         WHERE wop.work_order_id = ?`
      );

      res.json(
        rows.map((r) => ({
          ...r,
          location_path: pathMap.get(Number(r.location_id)) || '',
          parts_used: partsStmt.all(r.id),
        }))
      );
    }
  );

  router.post('/work-orders', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      equipment_id: z.number().int().positive(),
      type: z.enum(['corrective', 'preventive', 'calibration', 'safety']),
      assigned_to: z.number().int().positive().nullable().optional(),
      scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid work order parameters.' });
      return;
    }

    const eq = db.prepare(`SELECT id, name, asset_tag, status FROM equipment WHERE id = ?`).get(parsed.data.equipment_id) as
      | { id: number; name: string; asset_tag: string; status: string }
      | undefined;
    if (!eq || eq.status === 'Decommissioned') {
      res.status(400).json({ error: 'Active equipment not found.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO work_orders (equipment_id, type, status, assigned_to, scheduled_date)
         VALUES (?, ?, 'Open', ?, ?)`
      )
      .run(eq.id, parsed.data.type, parsed.data.assigned_to ?? null, parsed.data.scheduled_date);

    const woId = Number(result.lastInsertRowid);
    if (parsed.data.assigned_to) {
      createAndPushNotification({
        userId: parsed.data.assigned_to,
        type: 'workorder_assigned',
        title: `Work Order #${woId} Assigned: ${eq.asset_tag}`,
        body: `${parsed.data.type} work order scheduled for ${parsed.data.scheduled_date}.`,
        entityType: 'work_order',
        entityId: woId,
      });
    }

    writeAuditLog({
      userId: req.user!.id,
      action: 'WORK_ORDER_CREATED',
      entityType: 'work_order',
      entityId: woId,
      newValue: parsed.data,
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('workorder:updated', { id: woId });
    res.status(201).json(db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(woId));
  });

  router.patch(
    '/work-orders/:id',
    requireAuth,
    requireRole('technician', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const wo = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(id) as
        | { id: number; equipment_id: number; fault_id: number | null; status: string; assigned_to: number | null }
        | undefined;
      if (!wo) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }

      const user = req.user!;
      if (user.role === 'technician' && wo.assigned_to !== null && wo.assigned_to !== user.id) {
        res.status(403).json({ error: 'You can only update work orders assigned to you.' });
        return;
      }

      const schema = z.object({
        status: z.enum(['Open', 'In Progress', 'Cancelled']).optional(),
        assigned_to: z.number().int().positive().nullable().optional(),
        scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid work order update' });
        return;
      }

      if (parsed.data.assigned_to !== undefined && user.role === 'technician') {
        if (parsed.data.assigned_to !== user.id) {
          res.status(403).json({ error: 'Technicians can only self-assign unassigned work orders.' });
          return;
        }
      }

      const nextStatus = parsed.data.status ?? wo.status;
      const nextAssignee = parsed.data.assigned_to !== undefined ? parsed.data.assigned_to : wo.assigned_to;
      const nowIso = new Date().toISOString();

      db.transaction(() => {
        db.prepare(
          `UPDATE work_orders SET
            status = ?,
            assigned_to = ?,
            scheduled_date = COALESCE(?, scheduled_date),
            started_at = CASE WHEN ? = 'In Progress' AND started_at IS NULL THEN ? ELSE started_at END
           WHERE id = ?`
        ).run(nextStatus, nextAssignee, parsed.data.scheduled_date ?? null, nextStatus, nowIso, id);

        if (wo.fault_id && nextStatus === 'In Progress') {
          db.prepare(
            `UPDATE fault_reports SET status = 'In Progress', acknowledged_at = COALESCE(acknowledged_at, ?), assigned_to = COALESCE(assigned_to, ?)
             WHERE id = ? AND status IN ('Reported','Assigned')`
          ).run(nowIso, nextAssignee, wo.fault_id);
        }
      })();

      syncEquipmentStatusFromOpenWork(wo.equipment_id, user.id, `Work order #${id} set to ${nextStatus}`);
      writeAuditLog({
        userId: user.id,
        action: 'WORK_ORDER_UPDATED',
        entityType: 'work_order',
        entityId: id,
        oldValue: { status: wo.status, assigned_to: wo.assigned_to },
        newValue: { status: nextStatus, assigned_to: nextAssignee },
        ipAddress: getClientIp(req),
      });
      emitGlobalOperationalEvent('workorder:updated', { id });
      res.json(db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(id));
    }
  );

  router.post(
    '/work-orders/:id/complete',
    requireAuth,
    requireRole('technician', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const wo = db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(id) as
        | {
            id: number;
            equipment_id: number;
            fault_id: number | null;
            plan_id: number | null;
            status: string;
            assigned_to: number | null;
          }
        | undefined;
      if (!wo) {
        res.status(404).json({ error: 'Work order not found' });
        return;
      }
      const user = req.user!;
      if (user.role === 'technician' && wo.assigned_to !== null && wo.assigned_to !== user.id) {
        res.status(403).json({ error: 'You can only complete your assigned work orders.' });
        return;
      }
      if (wo.status === 'Completed' || wo.status === 'Cancelled') {
        res.status(400).json({ error: `Work order is already ${wo.status}.` });
        return;
      }

      const schema = z.object({
        findings: z.string().trim().min(3).max(2000),
        action_taken: z.string().trim().min(3).max(2000),
        labour_hours: z.number().nonnegative().max(500).default(1),
        cost: z.number().nonnegative().max(10_000_000).optional(),
        parts_used: z
          .array(
            z.object({
              spare_part_id: z.number().int().positive(),
              quantity_used: z.number().int().positive(),
            })
          )
          .default([]),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Findings and action taken are required to complete a work order.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const today = nowIso.slice(0, 10);

      try {
        db.transaction(() => {
          let partsCost = 0;
          for (const item of parsed.data.parts_used) {
            const part = db
              .prepare(`SELECT id, name, quantity_in_stock, reorder_level, unit_cost FROM spare_parts WHERE id = ?`)
              .get(item.spare_part_id) as
              | { id: number; name: string; quantity_in_stock: number; reorder_level: number; unit_cost: number }
              | undefined;
            if (!part) throw new Error(`Spare part #${item.spare_part_id} not found.`);
            if (part.quantity_in_stock < item.quantity_used) {
              throw new Error(`Insufficient stock for "${part.name}" (available: ${part.quantity_in_stock}).`);
            }
            const nextQty = part.quantity_in_stock - item.quantity_used;
            db.prepare(`UPDATE spare_parts SET quantity_in_stock = ? WHERE id = ?`).run(nextQty, part.id);
            db.prepare(
              `INSERT INTO work_order_parts (work_order_id, spare_part_id, quantity_used)
               VALUES (?, ?, ?)
               ON CONFLICT(work_order_id, spare_part_id) DO UPDATE SET quantity_used = quantity_used + excluded.quantity_used`
            ).run(id, part.id, item.quantity_used);
            partsCost += part.unit_cost * item.quantity_used;

            if (nextQty <= part.reorder_level) {
              notifyRoles(['manager'], {
                type: 'low_stock',
                title: `Low Spare Part Stock: ${part.name}`,
                body: `Stock fell to ${nextQty} (reorder level: ${part.reorder_level}).`,
                entityType: 'spare_part',
                entityId: part.id,
              });
            }
          }

          const finalCost = parsed.data.cost ?? partsCost;
          db.prepare(
            `UPDATE work_orders
             SET status = 'Completed',
                 started_at = COALESCE(started_at, ?),
                 completed_at = ?,
                 assigned_to = COALESCE(assigned_to, ?),
                 findings = ?,
                 action_taken = ?,
                 labour_hours = ?,
                 cost = ?
             WHERE id = ?`
          ).run(
            nowIso,
            nowIso,
            user.id,
            parsed.data.findings,
            parsed.data.action_taken,
            parsed.data.labour_hours,
            finalCost,
            id
          );

          // FR-404: If linked to MaintenancePlan, next_due_date = completion date + frequency_days
          if (wo.plan_id) {
            const plan = db.prepare(`SELECT id, frequency_days FROM maintenance_plans WHERE id = ?`).get(wo.plan_id) as
              | { id: number; frequency_days: number }
              | undefined;
            if (plan) {
              const nextDate = new Date();
              nextDate.setDate(nextDate.getDate() + plan.frequency_days);
              db.prepare(
                `UPDATE maintenance_plans
                 SET next_due_date = ?, reminder_7d_sent_for = NULL, reminder_1d_sent_for = NULL
                 WHERE id = ?`
              ).run(nextDate.toISOString().slice(0, 10), plan.id);
            }
          }

          // If linked to FaultReport, resolve the fault as well
          if (wo.fault_id) {
            const fault = db.prepare(`SELECT id, reported_by, assigned_to, status FROM fault_reports WHERE id = ?`).get(wo.fault_id) as
              | { id: number; reported_by: number; assigned_to: number | null; status: string }
              | undefined;
            if (fault && !['Resolved', 'Closed'].includes(fault.status)) {
              db.prepare(
                `UPDATE fault_reports
                 SET status = 'Resolved',
                     acknowledged_at = COALESCE(acknowledged_at, ?),
                     resolved_at = ?,
                     resolution_notes = ?
                 WHERE id = ?`
              ).run(nowIso, nowIso, `Findings: ${parsed.data.findings} | Action: ${parsed.data.action_taken}`, fault.id);
              emitFaultEvent('fault:updated', {
                id: fault.id,
                reported_by: fault.reported_by,
                assigned_to: fault.assigned_to,
                status: 'Resolved',
              });
            }
          }
        })();
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to complete work order.' });
        return;
      }

      syncEquipmentStatusFromOpenWork(wo.equipment_id, user.id, `Work order #${id} completed on ${today}`);
      writeAuditLog({
        userId: user.id,
        action: 'WORK_ORDER_COMPLETED',
        entityType: 'work_order',
        entityId: id,
        newValue: { findings: parsed.data.findings, action_taken: parsed.data.action_taken, labour_hours: parsed.data.labour_hours },
        ipAddress: getClientIp(req),
      });
      emitGlobalOperationalEvent('workorder:updated', { id, status: 'Completed' });
      res.json(db.prepare(`SELECT * FROM work_orders WHERE id = ?`).get(id));
    }
  );

  // ================= MAINTENANCE PLANS & CALENDAR =================
  router.get(
    '/maintenance-plans',
    requireAuth,
    requireRole('lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const pathMap = getLocationPathMap();
      const allowed = getAllowedLocationSet(req.user);
      const rows = db
        .prepare(
          `SELECT mp.*, e.name as equipment_name, e.asset_tag, e.location_id, u.name as default_assignee_name
           FROM maintenance_plans mp
           JOIN equipment e ON e.id = mp.equipment_id
           LEFT JOIN users u ON u.id = mp.default_assignee_id
           WHERE e.status != 'Decommissioned'
           ORDER BY mp.next_due_date ASC`
        )
        .all() as Array<Record<string, unknown>>;
      res.json(
        rows
          .filter((r) => !allowed || allowed.has(Number(r.location_id)))
          .map((r) => ({
            ...r,
            active: Boolean(r.active),
            location_path: pathMap.get(Number(r.location_id)) || '',
          }))
      );
    }
  );

  router.post(
    '/maintenance-plans',
    requireAuth,
    requireRole('manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        equipment_id: z.number().int().positive(),
        type: z.enum(['preventive', 'calibration', 'safety']),
        frequency_days: z.number().int().min(1).max(1825),
        next_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        default_assignee_id: z.number().int().positive().nullable().optional(),
        notes: z.string().max(1000).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid maintenance plan fields.' });
        return;
      }

      const eq = db.prepare(`SELECT id FROM equipment WHERE id = ? AND status != 'Decommissioned'`).get(parsed.data.equipment_id);
      if (!eq) {
        res.status(404).json({ error: 'Active equipment not found.' });
        return;
      }

      const result = db
        .prepare(
          `INSERT INTO maintenance_plans (equipment_id, type, frequency_days, next_due_date, default_assignee_id, active, notes)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          parsed.data.equipment_id,
          parsed.data.type,
          parsed.data.frequency_days,
          parsed.data.next_due_date,
          parsed.data.default_assignee_id ?? null,
          parsed.data.notes ?? null
        );
      const id = Number(result.lastInsertRowid);
      runScheduledMaintenanceAndEscalationChecks();

      writeAuditLog({
        userId: req.user!.id,
        action: 'MAINTENANCE_PLAN_CREATED',
        entityType: 'maintenance_plan',
        entityId: id,
        newValue: parsed.data,
        ipAddress: getClientIp(req),
      });

      res.status(201).json(db.prepare(`SELECT * FROM maintenance_plans WHERE id = ?`).get(id));
    }
  );

  router.post(
    '/maintenance-plans/bulk',
    requireAuth,
    requireRole('manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        equipment_ids: z.array(z.number().int().positive()).min(1),
        type: z.enum(['preventive', 'calibration', 'safety']),
        frequency_days: z.number().int().min(1).max(1825),
        next_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        default_assignee_id: z.number().int().positive().nullable().optional(),
        notes: z.string().max(1000).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select at least one device and valid schedule parameters.' });
        return;
      }

      const insert = db.prepare(
        `INSERT INTO maintenance_plans (equipment_id, type, frequency_days, next_due_date, default_assignee_id, active, notes)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      );
      let createdCount = 0;
      db.transaction(() => {
        for (const eqId of parsed.data.equipment_ids) {
          insert.run(
            eqId,
            parsed.data.type,
            parsed.data.frequency_days,
            parsed.data.next_due_date,
            parsed.data.default_assignee_id ?? null,
            parsed.data.notes ?? null
          );
          createdCount += 1;
        }
      })();
      runScheduledMaintenanceAndEscalationChecks();
      writeAuditLog({
        userId: req.user!.id,
        action: 'MAINTENANCE_PLANS_BULK_CREATED',
        entityType: 'maintenance_plan',
        entityId: null,
        newValue: { count: createdCount, type: parsed.data.type },
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ createdCount });
    }
  );

  router.patch(
    '/maintenance-plans/:id',
    requireAuth,
    requireRole('manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM maintenance_plans WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Maintenance plan not found' });
        return;
      }
      const schema = z.object({
        type: z.enum(['preventive', 'calibration', 'safety']).optional(),
        frequency_days: z.number().int().min(1).max(1825).optional(),
        next_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        default_assignee_id: z.number().int().positive().nullable().optional(),
        active: z.boolean().optional(),
        notes: z.string().max(1000).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid update payload' });
        return;
      }
      db.prepare(
        `UPDATE maintenance_plans SET
          type = ?, frequency_days = ?, next_due_date = ?, default_assignee_id = ?, active = ?, notes = ?
         WHERE id = ?`
      ).run(
        parsed.data.type ?? existing.type,
        parsed.data.frequency_days ?? existing.frequency_days,
        parsed.data.next_due_date ?? existing.next_due_date,
        parsed.data.default_assignee_id !== undefined ? parsed.data.default_assignee_id : existing.default_assignee_id,
        parsed.data.active !== undefined ? (parsed.data.active ? 1 : 0) : existing.active,
        parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        id
      );
      const updated = db.prepare(`SELECT * FROM maintenance_plans WHERE id = ?`).get(id) as Record<string, unknown>;
      writeAuditLog({
        userId: req.user!.id,
        action: 'MAINTENANCE_PLAN_UPDATED',
        entityType: 'maintenance_plan',
        entityId: id,
        oldValue: existing,
        newValue: updated,
        ipAddress: getClientIp(req),
      });
      res.json({ ...updated, active: Boolean(updated.active) });
    }
  );

  router.get(
    '/maintenance/calendar',
    requireAuth,
    requireRole('lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const today = new Date().toISOString().slice(0, 10);
      const allowed = getAllowedLocationSet(req.user);
      const plans = (
        db
          .prepare(
            `SELECT mp.id as plan_id, mp.equipment_id, e.name as equipment_name, e.asset_tag, e.location_id,
                    mp.type, mp.next_due_date as date, mp.frequency_days, u.name as assignee_name,
                    CASE WHEN mp.next_due_date < ? THEN 1 ELSE 0 END as is_overdue
             FROM maintenance_plans mp
             JOIN equipment e ON e.id = mp.equipment_id
             LEFT JOIN users u ON u.id = mp.default_assignee_id
             WHERE mp.active = 1 AND e.status != 'Decommissioned'
             ORDER BY mp.next_due_date ASC`
          )
          .all(today) as Array<Record<string, unknown>>
      ).filter((r) => !allowed || allowed.has(Number(r.location_id)));

      const openWos = (
        db
          .prepare(
            `SELECT w.id as work_order_id, w.equipment_id, e.name as equipment_name, e.asset_tag, e.location_id,
                    w.type, w.scheduled_date as date, w.status, u.name as assignee_name,
                    CASE WHEN w.scheduled_date < ? AND w.status IN ('Open','In Progress') THEN 1 ELSE 0 END as is_overdue
             FROM work_orders w
             JOIN equipment e ON e.id = w.equipment_id
             LEFT JOIN users u ON u.id = w.assigned_to
             WHERE w.status IN ('Open', 'In Progress')
             ORDER BY w.scheduled_date ASC`
          )
          .all(today) as Array<Record<string, unknown>>
      ).filter((r) => !allowed || allowed.has(Number(r.location_id)));

      res.json({ plans, openWorkOrders: openWos });
    }
  );

  // ================= SPARE PARTS =================
  router.get(
    '/parts',
    requireAuth,
    requireRole('cno', 'technician', 'manager', 'administrator', 'system_admin'),
    (_req, res) => {
      const rows = db.prepare(`SELECT * FROM spare_parts ORDER BY name ASC`).all();
      res.json(rows);
    }
  );

  router.post('/parts', requireAuth, requireRole('manager', 'system_admin'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(150),
      part_number: z.string().trim().min(2).max(80),
      quantity_in_stock: z.number().int().nonnegative(),
      reorder_level: z.number().int().nonnegative(),
      unit_cost: z.number().nonnegative(),
      location: z.string().trim().max(120).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid spare part details.' });
      return;
    }
    const dup = db.prepare(`SELECT id FROM spare_parts WHERE LOWER(part_number) = LOWER(?)`).get(parsed.data.part_number);
    if (dup) {
      res.status(409).json({ error: 'Part number already exists.' });
      return;
    }
    const result = db
      .prepare(
        `INSERT INTO spare_parts (name, part_number, quantity_in_stock, reorder_level, unit_cost, location)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        parsed.data.name,
        parsed.data.part_number,
        parsed.data.quantity_in_stock,
        parsed.data.reorder_level,
        parsed.data.unit_cost,
        parsed.data.location ?? null
      );
    const id = Number(result.lastInsertRowid);
    const created = db.prepare(`SELECT * FROM spare_parts WHERE id = ?`).get(id);
    writeAuditLog({
      userId: req.user!.id,
      action: 'SPARE_PART_CREATED',
      entityType: 'spare_part',
      entityId: id,
      newValue: created,
      ipAddress: getClientIp(req),
    });
    res.status(201).json(created);
  });

  router.patch(
    '/parts/:id',
    requireAuth,
    requireRole('technician', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM spare_parts WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Spare part not found' });
        return;
      }
      const schema = z.object({
        name: z.string().trim().min(2).max(150).optional(),
        quantity_in_stock: z.number().int().nonnegative().optional(),
        reorder_level: z.number().int().nonnegative().optional(),
        unit_cost: z.number().nonnegative().optional(),
        location: z.string().trim().max(120).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid spare part update' });
        return;
      }

      const nextQty = parsed.data.quantity_in_stock ?? Number(existing.quantity_in_stock);
      const nextReorder = parsed.data.reorder_level ?? Number(existing.reorder_level);

      db.prepare(
        `UPDATE spare_parts SET name = ?, quantity_in_stock = ?, reorder_level = ?, unit_cost = ?, location = ? WHERE id = ?`
      ).run(
        parsed.data.name ?? existing.name,
        nextQty,
        nextReorder,
        parsed.data.unit_cost ?? existing.unit_cost,
        parsed.data.location !== undefined ? parsed.data.location : existing.location,
        id
      );

      if (nextQty <= nextReorder) {
        notifyRoles(['manager'], {
          type: 'low_stock',
          title: `Low Spare Part Stock: ${parsed.data.name ?? existing.name}`,
          body: `Current stock is ${nextQty} (reorder threshold: ${nextReorder}).`,
          entityType: 'spare_part',
          entityId: id,
        });
      }

      const updated = db.prepare(`SELECT * FROM spare_parts WHERE id = ?`).get(id);
      writeAuditLog({
        userId: req.user!.id,
        action: 'SPARE_PART_UPDATED',
        entityType: 'spare_part',
        entityId: id,
        oldValue: existing,
        newValue: updated,
        ipAddress: getClientIp(req),
      });
      res.json(updated);
    }
  );

  // ================= NOTIFICATIONS =================
  router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`)
      .all(req.user!.id);
    res.json(rows);
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?`).run(
      nowIso,
      id,
      req.user!.id
    );
    res.json({ ok: true });
  });

  router.patch('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`).run(nowIso, req.user!.id);
    res.json({ ok: true });
  });

  router.get('/notifications/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare(`SELECT in_app, email, sms, critical_only_sms FROM notification_preferences WHERE user_id = ?`)
      .get(req.user!.id) as
      | { in_app: number; email: number; sms: number; critical_only_sms: number }
      | undefined;

    res.json(
      row
        ? {
            in_app: Boolean(row.in_app),
            email: Boolean(row.email),
            sms: Boolean(row.sms),
            critical_only_sms: Boolean(row.critical_only_sms),
          }
        : { in_app: true, email: true, sms: true, critical_only_sms: true }
    );
  });

  router.patch('/notifications/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      in_app: z.boolean(),
      email: z.boolean(),
      sms: z.boolean(),
      critical_only_sms: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid preferences payload' });
      return;
    }
    db.prepare(
      `INSERT INTO notification_preferences (user_id, in_app, email, sms, critical_only_sms)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         in_app = excluded.in_app,
         email = excluded.email,
         sms = excluded.sms,
         critical_only_sms = excluded.critical_only_sms`
    ).run(
      req.user!.id,
      parsed.data.in_app ? 1 : 0,
      parsed.data.email ? 1 : 0,
      parsed.data.sms ? 1 : 0,
      parsed.data.critical_only_sms ? 1 : 0
    );
    res.json(parsed.data);
  });

  // ================= DASHBOARD & REPORTS =================
  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const today = new Date().toISOString().slice(0, 10);
    const leadSubtree = user.role === 'lead_nurse' ? getDepartmentSubtreeIds(user.department_id) : null;
    const eqLocFilter =
      leadSubtree && leadSubtree.length > 0
        ? ` AND e.location_id IN (${leadSubtree.map(() => '?').join(',')})`
        : leadSubtree
        ? ' AND 1=0'
        : '';
    const eqLocParams = leadSubtree && leadSubtree.length > 0 ? leadSubtree : [];

    const eqCounts = db
      .prepare(
        `SELECT
           COUNT(*) as total_equipment,
           SUM(CASE WHEN e.status = 'Active' THEN 1 ELSE 0 END) as active_equipment,
           SUM(CASE WHEN e.status = 'Under Maintenance' THEN 1 ELSE 0 END) as under_maintenance,
           SUM(CASE WHEN e.status = 'Out of Service' THEN 1 ELSE 0 END) as out_of_service
         FROM equipment e WHERE e.status != 'Decommissioned'${eqLocFilter}`
      )
      .get(...eqLocParams) as Record<string, number>;

    const faultScopeSql =
      user.role === 'clinical'
        ? ' AND f.reported_by = ?'
        : leadSubtree
        ? eqLocFilter
        : '';
    const faultScopeParams =
      user.role === 'clinical' ? [user.id] : leadSubtree ? eqLocParams : [];

    const faultCounts = db
      .prepare(
        `SELECT
           COUNT(*) as open_faults,
           SUM(CASE WHEN f.severity = 'Critical' THEN 1 ELSE 0 END) as critical_open_faults,
           SUM(CASE WHEN f.severity = 'High' THEN 1 ELSE 0 END) as high_open_faults,
           SUM(CASE WHEN f.severity = 'Medium' THEN 1 ELSE 0 END) as medium_open_faults,
           SUM(CASE WHEN f.severity = 'Low' THEN 1 ELSE 0 END) as low_open_faults
         FROM fault_reports f
         JOIN equipment e ON e.id = f.equipment_id
         WHERE f.status IN ('Reported','Assigned','In Progress','Awaiting Parts')${faultScopeSql}`
      )
      .get(...faultScopeParams) as Record<string, number>;

    const overduePM = db
      .prepare(
        `SELECT COUNT(*) as c FROM work_orders w
         JOIN equipment e ON e.id = w.equipment_id
         WHERE w.status IN ('Open','In Progress') AND w.type != 'corrective' AND w.scheduled_date < ?${eqLocFilter}`
      )
      .get(today, ...eqLocParams) as { c: number };

    const openWOs = db
      .prepare(
        `SELECT COUNT(*) as c FROM work_orders w
         JOIN equipment e ON e.id = w.equipment_id
         WHERE w.status IN ('Open','In Progress')${eqLocFilter}`
      )
      .get(...eqLocParams) as { c: number };

    const lowStock = db
      .prepare(`SELECT COUNT(*) as c FROM spare_parts WHERE quantity_in_stock <= reorder_level`)
      .get() as { c: number };

    const jobsPerTech = db
      .prepare(
        `SELECT u.id as technician_id, u.name as technician_name,
                SUM(CASE WHEN w.status = 'Open' THEN 1 ELSE 0 END) as open_jobs,
                SUM(CASE WHEN w.status = 'In Progress' THEN 1 ELSE 0 END) as in_progress_jobs
         FROM users u
         LEFT JOIN work_orders w ON w.assigned_to = u.id AND w.status IN ('Open','In Progress')
         WHERE u.active = 1 AND u.approval_status = 'approved' AND u.role = 'technician'
         GROUP BY u.id
         ORDER BY (open_jobs + in_progress_jobs) DESC, u.name ASC`
      )
      .all();

    let recentWhere = 'WHERE 1=1';
    const recentParams: unknown[] = [];
    if (user.role === 'clinical') {
      recentWhere += ' AND f.reported_by = ?';
      recentParams.push(user.id);
    } else if (user.role === 'lead_nurse') {
      if (leadSubtree && leadSubtree.length > 0) {
        recentWhere += ` AND (e.location_id IN (${leadSubtree.map(() => '?').join(',')}) OR f.reported_by = ?)`;
        recentParams.push(...leadSubtree, user.id);
      } else {
        recentWhere += ' AND f.reported_by = ?';
        recentParams.push(user.id);
      }
    } else if (user.role === 'technician') {
      recentWhere += ` AND (f.assigned_to = ? OR f.status IN ('Reported','Assigned','In Progress','Awaiting Parts'))`;
      recentParams.push(user.id);
    }

    const recentFaults = enrichFaultQuery(recentWhere, recentParams).slice(0, 8);

    const pathMap = getLocationPathMap();
    const upcomingPlans = (
      db
        .prepare(
          `SELECT mp.*, e.name as equipment_name, e.asset_tag, e.location_id, u.name as default_assignee_name
           FROM maintenance_plans mp
           JOIN equipment e ON e.id = mp.equipment_id
           LEFT JOIN users u ON u.id = mp.default_assignee_id
           WHERE mp.active = 1 AND e.status != 'Decommissioned'${eqLocFilter}
           ORDER BY mp.next_due_date ASC
           LIMIT 6`
        )
        .all(...eqLocParams) as Array<Record<string, unknown>>
    ).map((r) => ({ ...r, active: Boolean(r.active), location_path: pathMap.get(Number(r.location_id)) || '' }));

    const unreadRow = db
      .prepare(`SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND read_at IS NULL`)
      .get(user.id) as { c: number };

    const pendingRequestsRow =
      user.role === 'manager' || user.role === 'system_admin'
        ? (db.prepare(`SELECT COUNT(*) as c FROM users WHERE approval_status = 'pending'`).get() as { c: number })
        : { c: 0 };

    res.json({
      counts: {
        total_equipment: eqCounts.total_equipment || 0,
        active_equipment: eqCounts.active_equipment || 0,
        under_maintenance: eqCounts.under_maintenance || 0,
        out_of_service: eqCounts.out_of_service || 0,
        open_faults: faultCounts.open_faults || 0,
        critical_open_faults: faultCounts.critical_open_faults || 0,
        high_open_faults: faultCounts.high_open_faults || 0,
        medium_open_faults: faultCounts.medium_open_faults || 0,
        low_open_faults: faultCounts.low_open_faults || 0,
        overdue_maintenance: overduePM.c || 0,
        open_work_orders: openWOs.c || 0,
        low_stock_parts: lowStock.c || 0,
      },
      jobs_per_technician: jobsPerTech,
      recent_faults: recentFaults,
      upcoming_maintenance: upcomingPlans,
      unread_notifications: unreadRow.c || 0,
      pending_role_requests: pendingRequestsRow.c || 0,
    });
  });

  function computeDeviceDowntimeHours(equipmentId: number, fromMs: number, toMs: number): number {
    const history = db
      .prepare(
        `SELECT new_status, changed_at FROM equipment_status_history
         WHERE equipment_id = ? ORDER BY changed_at ASC`
      )
      .all(equipmentId) as Array<{ new_status: string; changed_at: string }>;

    if (history.length === 0) return 0;

    let totalMs = 0;
    for (let i = 0; i < history.length; i++) {
      const startMs = new Date(history[i].changed_at).getTime();
      const endMs = i + 1 < history.length ? new Date(history[i + 1].changed_at).getTime() : toMs;
      if (history[i].new_status === 'Out of Service' || history[i].new_status === 'Under Maintenance') {
        const overlapStart = Math.max(startMs, fromMs);
        const overlapEnd = Math.min(endMs, toMs);
        if (overlapEnd > overlapStart) {
          totalMs += overlapEnd - overlapStart;
        }
      }
    }
    return Number((totalMs / (3600 * 1000)).toFixed(2));
  }

  router.get(
    '/reports/kpis',
    requireAuth,
    requireRole('lead_nurse', 'cno', 'technician', 'manager', 'administrator', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const now = new Date();
      const defaultFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const defaultTo = now.toISOString().slice(0, 10);
      const dateFrom = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : defaultFrom;
      const dateTo = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : defaultTo;

      const fromIso = `${dateFrom}T00:00:00.000Z`;
      const toIso = `${dateTo}T23:59:59.999Z`;
      const fromMs = new Date(fromIso).getTime();
      const toMs = Math.min(Date.now(), new Date(toIso).getTime());

      const leadSubtree = req.user!.role === 'lead_nurse' ? getDepartmentSubtreeIds(req.user!.department_id) : null;
      const eqLocFilter =
        leadSubtree && leadSubtree.length > 0
          ? ` AND e.location_id IN (${leadSubtree.map(() => '?').join(',')})`
          : leadSubtree
          ? ' AND 1=0'
          : '';
      const eqLocParams = leadSubtree && leadSubtree.length > 0 ? leadSubtree : [];

      const techFilterSql = req.user!.role === 'technician' ? ' AND f.assigned_to = ?' : '';
      const techParams: unknown[] =
        req.user!.role === 'technician' ? [fromIso, toIso, req.user!.id] : [fromIso, toIso, ...eqLocParams];

      const resolvedFaults = db
        .prepare(
          `SELECT f.reported_at, f.resolved_at
           FROM fault_reports f
           JOIN equipment e ON e.id = f.equipment_id
           WHERE f.resolved_at IS NOT NULL
             AND f.resolved_at >= ? AND f.resolved_at <= ?${techFilterSql}${eqLocFilter}
           ORDER BY f.resolved_at ASC`
        )
        .all(...techParams) as Array<{ reported_at: string; resolved_at: string }>;

      let totalRepairHours = 0;
      const trendMap = new Map<string, { totalHours: number; count: number }>();
      for (const rf of resolvedFaults) {
        const diff = (new Date(rf.resolved_at).getTime() - new Date(rf.reported_at).getTime()) / (3600 * 1000);
        if (diff > 0) {
          totalRepairHours += diff;
          const day = rf.resolved_at.slice(0, 10);
          const cur = trendMap.get(day) || { totalHours: 0, count: 0 };
          cur.totalHours += diff;
          cur.count += 1;
          trendMap.set(day, cur);
        }
      }
      const mttrHours = resolvedFaults.length > 0 ? Number((totalRepairHours / resolvedFaults.length).toFixed(2)) : 0;
      const mttrTrend = Array.from(trendMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([period, v]) => ({
          period,
          avg_hours: Number((v.totalHours / v.count).toFixed(2)),
          resolved_count: v.count,
        }));

      // PM compliance
      const pmWhereTech = req.user!.role === 'technician' ? ' AND w.assigned_to = ?' : '';
      const pmParams: unknown[] =
        req.user!.role === 'technician' ? [dateFrom, dateTo, req.user!.id] : [dateFrom, dateTo, ...eqLocParams];
      const pmTasks = db
        .prepare(
          `SELECT w.scheduled_date, w.completed_at, w.status
           FROM work_orders w
           JOIN equipment e ON e.id = w.equipment_id
           WHERE w.type != 'corrective'
             AND w.scheduled_date >= ? AND w.scheduled_date <= ?${pmWhereTech}${eqLocFilter}`
        )
        .all(...pmParams) as Array<{ scheduled_date: string; completed_at: string | null; status: string }>;

      const pmDueTotal = pmTasks.length;
      const pmOnTime = pmTasks.filter(
        (t) => t.status === 'Completed' && t.completed_at && t.completed_at.slice(0, 10) <= t.scheduled_date
      ).length;
      const pmComplianceRate = pmDueTotal > 0 ? Number(((pmOnTime / pmDueTotal) * 100).toFixed(1)) : 100;

      // Cost & downtime per device
      const devices = db
        .prepare(`SELECT e.id, e.asset_tag, e.name, e.category FROM equipment e WHERE e.status != 'Decommissioned'${eqLocFilter} ORDER BY e.name`)
        .all(...eqLocParams) as Array<{ id: number; asset_tag: string; name: string; category: string }>;

      const faultCountStmt = db.prepare(
        `SELECT COUNT(*) as c FROM fault_reports WHERE equipment_id = ? AND reported_at >= ? AND reported_at <= ?`
      );
      const costStmt = db.prepare(
        `SELECT COALESCE(SUM(cost), 0) as total FROM work_orders
         WHERE equipment_id = ? AND status = 'Completed' AND completed_at >= ? AND completed_at <= ?`
      );

      let totalCost = 0;
      const downtimeByDevice = devices.map((d) => {
        const downtimeHours = computeDeviceDowntimeHours(d.id, fromMs, toMs);
        const fc = (faultCountStmt.get(d.id, fromIso, toIso) as { c: number }).c;
        const mc = (costStmt.get(d.id, fromIso, toIso) as { total: number }).total || 0;
        totalCost += mc;
        return {
          equipment_id: d.id,
          asset_tag: d.asset_tag,
          name: d.name,
          category: d.category,
          downtime_hours: downtimeHours,
          fault_count: fc,
          maintenance_cost: Number(mc.toFixed(2)),
        };
      });

      const faultsByCat = db
        .prepare(
          `SELECT e.category, COUNT(f.id) as fault_count
           FROM equipment e
           LEFT JOIN fault_reports f ON f.equipment_id = e.id AND f.reported_at >= ? AND f.reported_at <= ?
           WHERE e.status != 'Decommissioned'${eqLocFilter}
           GROUP BY e.category
           ORDER BY fault_count DESC`
        )
        .all(fromIso, toIso, ...eqLocParams);

      const priorityCounts = db
        .prepare(
          `SELECT f.severity, COUNT(*) as count
           FROM fault_reports f
           JOIN equipment e ON e.id = f.equipment_id
           WHERE f.reported_at >= ? AND f.reported_at <= ?${eqLocFilter}
           GROUP BY f.severity`
        )
        .all(fromIso, toIso, ...eqLocParams) as Array<{ severity: string; count: number }>;
      const priorityMap = new Map(priorityCounts.map((p) => [p.severity, p.count]));
      const faultsByPriority = (['Critical', 'High', 'Medium', 'Low'] as const).map((severity) => ({
        severity,
        count: priorityMap.get(severity) || 0,
      }));

      const engineerWorkload = db
        .prepare(
          `SELECT u.id as technician_id, u.name as technician_name,
                  SUM(CASE WHEN w.status IN ('Open','In Progress') THEN 1 ELSE 0 END) as active_jobs,
                  SUM(CASE WHEN w.status = 'Completed' AND w.completed_at >= ? AND w.completed_at <= ? THEN 1 ELSE 0 END) as completed_jobs,
                  COALESCE(SUM(CASE WHEN w.status = 'Completed' AND w.completed_at >= ? AND w.completed_at <= ? THEN w.labour_hours ELSE 0 END), 0) as labour_hours
           FROM users u
           LEFT JOIN work_orders w ON w.assigned_to = u.id
           WHERE u.active = 1 AND u.approval_status = 'approved' AND u.role = 'technician'
           GROUP BY u.id
           ORDER BY active_jobs DESC, completed_jobs DESC, u.name ASC`
        )
        .all(fromIso, toIso, fromIso, toIso);

      res.json({
        date_from: dateFrom,
        date_to: dateTo,
        mttr_hours: mttrHours,
        mttr_formula: 'Total repair time (resolved_at minus reported_at) divided by resolved corrective faults',
        resolved_corrective_count: resolvedFaults.length,
        pm_compliance_rate: pmComplianceRate,
        pm_completed_on_time: pmOnTime,
        pm_due_total: pmDueTotal,
        total_maintenance_cost: Number(totalCost.toFixed(2)),
        downtime_by_device: downtimeByDevice.sort((a, b) => b.downtime_hours - a.downtime_hours || b.fault_count - a.fault_count),
        faults_by_category: faultsByCat,
        faults_by_priority: faultsByPriority,
        mttr_trend: mttrTrend,
        engineer_workload: engineerWorkload,
      });
    }
  );

  router.get(
    '/reports/repeat-failures',
    requireAuth,
    requireRole('manager', 'administrator', 'system_admin'),
    (req, res) => {
      const minFaults = req.query.min ? Math.max(1, Number(req.query.min)) : 3;
      const now = new Date();
      const defaultFrom = new Date(now.getTime() - 180 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const dateFrom = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : defaultFrom;
      const dateTo = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : now.toISOString().slice(0, 10);

      const rows = db
        .prepare(
          `SELECT e.id as equipment_id, e.asset_tag, e.name, e.category, e.status,
                  COUNT(f.id) as fault_count,
                  MAX(f.reported_at) as last_fault_at
           FROM equipment e
           JOIN fault_reports f ON f.equipment_id = e.id
           WHERE f.reported_at >= ? AND f.reported_at <= ?
           GROUP BY e.id
           HAVING COUNT(f.id) >= ?
           ORDER BY fault_count DESC`
        )
        .all(`${dateFrom}T00:00:00.000Z`, `${dateTo}T23:59:59.999Z`, minFaults);

      res.json(rows);
    }
  );

  router.get(
    '/reports/admin-overview',
    requireAuth,
    requireRole('administrator', 'manager', 'system_admin'),
    (_req, res) => {
      const devices = db
        .prepare(
          `SELECT id, name, asset_tag, category, purchase_date, purchase_cost, expected_life_years, status
           FROM equipment WHERE status != 'Decommissioned'`
        )
        .all() as Array<{
          id: number;
          name: string;
          asset_tag: string;
          category: string;
          purchase_date: string | null;
          purchase_cost: number | null;
          expected_life_years: number | null;
          status: string;
        }>;

      const nowYear = new Date().getFullYear();
      const ageBuckets = { '< 2 yrs': 0, '2–5 yrs': 0, '5–8 yrs': 0, '8+ yrs / Unknown': 0 };
      let fleetValue = 0;
      let nearingEndOfLife = 0;

      for (const d of devices) {
        fleetValue += d.purchase_cost || 0;
        if (d.purchase_date) {
          const yr = Number(d.purchase_date.slice(0, 4));
          const age = Math.max(0, nowYear - yr);
          if (age < 2) ageBuckets['< 2 yrs'] += 1;
          else if (age < 5) ageBuckets['2–5 yrs'] += 1;
          else if (age < 8) ageBuckets['5–8 yrs'] += 1;
          else ageBuckets['8+ yrs / Unknown'] += 1;
          if (d.expected_life_years && age >= d.expected_life_years - 1) {
            nearingEndOfLife += 1;
          }
        } else {
          ageBuckets['8+ yrs / Unknown'] += 1;
        }
      }

      const costByCategory = db
        .prepare(
          `SELECT e.category,
                  COALESCE(SUM(w.cost), 0) as repair_cost,
                  COUNT(w.id) as completed_orders
           FROM equipment e
           LEFT JOIN work_orders w ON w.equipment_id = e.id AND w.status = 'Completed'
           GROUP BY e.category
           ORDER BY repair_cost DESC`
        )
        .all();

      res.json({
        fleet_value: Number(fleetValue.toFixed(2)),
        total_active_fleet: devices.length,
        nearing_end_of_life: nearingEndOfLife,
        age_distribution: Object.entries(ageBuckets).map(([bucket, count]) => ({ bucket, count })),
        cost_by_category: costByCategory,
      });
    }
  );

  // ================= STAFF PROFILES & COMPETENCY RECORDS (Module 07) =================
  router.get('/staff/profiles', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    let where = `WHERE u.approval_status = 'approved' AND u.active = 1`;
    const params: unknown[] = [];

    if (user.role === 'clinical' || user.role === 'technician') {
      where += ' AND u.id = ?';
      params.push(user.id);
    } else if (user.role === 'lead_nurse') {
      if (user.department_id) {
        where += ` AND (u.department_id = ? OR u.role IN ('technician','manager','cno') OR u.id = ?)`;
        params.push(user.department_id, user.id);
      } else {
        where += ' AND u.id = ?';
        params.push(user.id);
      }
    }

    const users = db
      .prepare(
        `SELECT u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.department_id, l.name as department_name,
                u.job_title, u.staff_code, u.specialization, u.bio, u.active, u.created_at
         FROM users u
         LEFT JOIN locations l ON l.id = u.department_id
         ${where}
         ORDER BY u.name ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const compStmt = db.prepare(
      `SELECT sc.*, v.name as verified_by_name
       FROM staff_competencies sc
       LEFT JOIN users v ON v.id = sc.verified_by
       WHERE sc.user_id = ?
       ORDER BY sc.created_at DESC`
    );

    res.json(
      users.map((u) => ({
        ...u,
        active: Boolean(u.active),
        competencies: compStmt.all(u.id),
      }))
    );
  });

  router.patch('/staff/profiles/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const targetId = Number(req.params.id);
    const isAdminOrMgr = ['manager', 'system_admin'].includes(req.user!.role);
    if (!isAdminOrMgr && req.user!.id !== targetId) {
      res.status(403).json({ error: 'You can only update your own work profile.' });
      return;
    }

    const schema = z.object({
      phone: z.string().trim().max(40).nullable().optional(),
      specialization: z.string().trim().max(160).nullable().optional(),
      bio: z.string().trim().max(500).nullable().optional(),
      job_title: z.string().trim().max(120).nullable().optional(),
      staff_code: z.string().trim().max(40).nullable().optional(),
      department_id: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.' });
      return;
    }

    const existing = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Staff profile not found.' });
      return;
    }

    db.prepare(
      `UPDATE users SET
        phone = ?,
        specialization = ?,
        bio = ?,
        job_title = ?,
        staff_code = ?,
        department_id = ?
       WHERE id = ?`
    ).run(
      parsed.data.phone !== undefined ? parsed.data.phone : existing.phone,
      parsed.data.specialization !== undefined ? parsed.data.specialization : existing.specialization,
      parsed.data.bio !== undefined ? parsed.data.bio : existing.bio,
      isAdminOrMgr && parsed.data.job_title !== undefined ? parsed.data.job_title : existing.job_title,
      isAdminOrMgr && parsed.data.staff_code !== undefined ? parsed.data.staff_code : existing.staff_code,
      isAdminOrMgr && parsed.data.department_id !== undefined ? parsed.data.department_id : existing.department_id,
      targetId
    );

    writeAuditLog({
      userId: req.user!.id,
      action: 'STAFF_PROFILE_UPDATED',
      entityType: 'user',
      entityId: targetId,
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('staff:updated', { user_id: targetId });
    res.json({ ok: true });
  });

  router.post('/staff/competencies', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      user_id: z.number().int().positive().optional(),
      equipment_category: z.string().trim().min(2).max(100),
      competency_level: z.enum(['Trainee', 'Competent', 'Specialist', 'Certified Trainer']),
      certification_name: z.string().trim().min(2).max(180),
      certified_at: z.string().nullable().optional(),
      expires_at: z.string().nullable().optional(),
      notes: z.string().trim().max(400).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide equipment category, competency level, and certification name.' });
      return;
    }

    const isVerifier = ['manager', 'cno', 'system_admin'].includes(req.user!.role);
    const targetUserId = parsed.data.user_id ?? req.user!.id;
    if (targetUserId !== req.user!.id && !isVerifier) {
      res.status(403).json({ error: 'Forbidden: you can only log competency records on your own profile.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO staff_competencies (user_id, equipment_category, competency_level, certification_name, certified_at, expires_at, verified_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        targetUserId,
        parsed.data.equipment_category,
        parsed.data.competency_level,
        parsed.data.certification_name,
        parsed.data.certified_at ?? null,
        parsed.data.expires_at ?? null,
        isVerifier ? req.user!.id : null,
        parsed.data.notes ?? null
      );

    const newId = Number(result.lastInsertRowid);
    writeAuditLog({
      userId: req.user!.id,
      action: 'COMPETENCY_RECORDED',
      entityType: 'staff_competency',
      entityId: newId,
      newValue: { user_id: targetUserId, certification_name: parsed.data.certification_name },
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('staff:updated', { user_id: targetUserId });
    res.status(201).json(db.prepare(`SELECT * FROM staff_competencies WHERE id = ?`).get(newId));
  });

  router.delete('/staff/competencies/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM staff_competencies WHERE id = ?`).get(id) as
      | { id: number; user_id: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Competency record not found.' });
      return;
    }
    const isVerifier = ['manager', 'cno', 'system_admin'].includes(req.user!.role);
    if (!isVerifier && existing.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    db.prepare(`DELETE FROM staff_competencies WHERE id = ?`).run(id);
    emitGlobalOperationalEvent('staff:updated', { user_id: existing.user_id });
    res.json({ ok: true });
  });

  // ================= STAFF ATTENDANCE & WORK-ACTIVITY LOGS (Module 08) =================
  router.get('/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    let where = 'WHERE 1=1';
    const params: unknown[] = [];

    if (user.role === 'clinical' || user.role === 'technician') {
      where += ' AND a.user_id = ?';
      params.push(user.id);
    } else if (user.role === 'lead_nurse') {
      if (user.department_id) {
        where += ' AND (a.department_id = ? OR a.user_id = ?)';
        params.push(user.department_id, user.id);
      } else {
        where += ' AND a.user_id = ?';
        params.push(user.id);
      }
    }

    const rows = db
      .prepare(
        `SELECT a.*, u.name as user_name, u.role as user_role, l.name as department_name
         FROM staff_attendance a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN locations l ON l.id = a.department_id
         ${where}
         ORDER BY a.clock_in_at DESC
         LIMIT 100`
      )
      .all(...params);
    res.json(rows);
  });

  router.post('/attendance/clock-in', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      shift_type: z.enum(['Morning', 'Afternoon', 'Night', 'On-Call']),
      department_id: z.number().int().positive().nullable().optional(),
      notes: z.string().trim().max(300).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a shift type.' });
      return;
    }

    const openShift = db
      .prepare(`SELECT id FROM staff_attendance WHERE user_id = ? AND status = 'On Shift'`)
      .get(req.user!.id);
    if (openShift) {
      res.status(409).json({ error: 'You already have an active shift. Clock out before starting a new shift.' });
      return;
    }

    const deptId = parsed.data.department_id ?? req.user!.department_id ?? null;
    const result = db
      .prepare(
        `INSERT INTO staff_attendance (user_id, department_id, shift_type, status, notes)
         VALUES (?, ?, ?, 'On Shift', ?)`
      )
      .run(req.user!.id, deptId, parsed.data.shift_type, parsed.data.notes ?? null);

    const id = Number(result.lastInsertRowid);
    writeAuditLog({
      userId: req.user!.id,
      action: 'STAFF_CLOCK_IN',
      entityType: 'staff_attendance',
      entityId: id,
      newValue: { shift_type: parsed.data.shift_type, department_id: deptId },
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('staff:updated', { attendance_id: id });
    res.status(201).json(db.prepare(`SELECT * FROM staff_attendance WHERE id = ?`).get(id));
  });

  router.post('/attendance/clock-out', requireAuth, (req: AuthenticatedRequest, res) => {
    const openShift = db
      .prepare(`SELECT * FROM staff_attendance WHERE user_id = ? AND status = 'On Shift' ORDER BY clock_in_at DESC LIMIT 1`)
      .get(req.user!.id) as { id: number; notes: string | null } | undefined;
    if (!openShift) {
      res.status(404).json({ error: 'No active shift found to clock out.' });
      return;
    }
    const schema = z.object({ notes: z.string().trim().max(300).optional() });
    const parsed = schema.safeParse(req.body ?? {});
    const nextNotes = parsed.success && parsed.data.notes ? parsed.data.notes : openShift.notes;
    const nowIso = new Date().toISOString();

    db.prepare(`UPDATE staff_attendance SET status = 'Completed', clock_out_at = ?, notes = ? WHERE id = ?`).run(
      nowIso,
      nextNotes,
      openShift.id
    );
    writeAuditLog({
      userId: req.user!.id,
      action: 'STAFF_CLOCK_OUT',
      entityType: 'staff_attendance',
      entityId: openShift.id,
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('staff:updated', { attendance_id: openShift.id });
    res.json(db.prepare(`SELECT * FROM staff_attendance WHERE id = ?`).get(openShift.id));
  });

  router.get('/activity-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    let where = 'WHERE 1=1';
    const params: unknown[] = [];

    if (user.role === 'clinical' || user.role === 'technician') {
      where += ' AND w.user_id = ?';
      params.push(user.id);
    } else if (user.role === 'lead_nurse') {
      if (user.department_id) {
        where += ' AND (w.department_id = ? OR w.user_id = ?)';
        params.push(user.department_id, user.id);
      } else {
        where += ' AND w.user_id = ?';
        params.push(user.id);
      }
    }

    const rows = db
      .prepare(
        `SELECT w.*, u.name as user_name, u.role as user_role, l.name as department_name,
                e.name as equipment_name, e.asset_tag, rev.name as cno_reviewer_name
         FROM work_activity_logs w
         JOIN users u ON u.id = w.user_id
         LEFT JOIN locations l ON l.id = w.department_id
         LEFT JOIN equipment e ON e.id = w.equipment_id
         LEFT JOIN users rev ON rev.id = w.cno_reviewed_by
         ${where}
         ORDER BY w.activity_date DESC, w.created_at DESC
         LIMIT 150`
      )
      .all(...params);
    res.json(rows);
  });

  router.post('/activity-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      activity_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      category: z.enum([
        'Ward Inspection',
        'Equipment Check',
        'Fault Triage',
        'Preventive Check',
        'Repair Support',
        'Training',
        'Other',
      ]),
      summary: z.string().trim().min(5).max(800),
      hours_spent: z.number().positive().max(24),
      department_id: z.number().int().positive().nullable().optional(),
      equipment_id: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide activity date, category, hours spent, and summary.' });
      return;
    }

    const deptId = parsed.data.department_id ?? req.user!.department_id ?? null;
    const result = db
      .prepare(
        `INSERT INTO work_activity_logs (user_id, department_id, activity_date, category, summary, hours_spent, equipment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        deptId,
        parsed.data.activity_date,
        parsed.data.category,
        parsed.data.summary,
        parsed.data.hours_spent,
        parsed.data.equipment_id ?? null
      );

    const id = Number(result.lastInsertRowid);
    writeAuditLog({
      userId: req.user!.id,
      action: 'WORK_ACTIVITY_LOGGED',
      entityType: 'work_activity_log',
      entityId: id,
      newValue: { category: parsed.data.category, hours_spent: parsed.data.hours_spent },
      ipAddress: getClientIp(req),
    });
    emitGlobalOperationalEvent('staff:updated', { activity_id: id });
    res.status(201).json(db.prepare(`SELECT * FROM work_activity_logs WHERE id = ?`).get(id));
  });

  router.patch(
    '/activity-logs/:id/review',
    requireAuth,
    requireRole('cno', 'manager', 'system_admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT id, user_id FROM work_activity_logs WHERE id = ?`).get(id) as
        | { id: number; user_id: number }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Work-activity log not found.' });
        return;
      }
      const schema = z.object({ note: z.string().trim().max(300).optional() });
      const parsed = schema.safeParse(req.body ?? {});
      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE work_activity_logs SET cno_reviewed_by = ?, cno_reviewed_at = ?, cno_review_note = ? WHERE id = ?`
      ).run(req.user!.id, nowIso, parsed.success ? parsed.data.note ?? 'Reviewed for KPI compliance' : 'Reviewed', id);

      writeAuditLog({
        userId: req.user!.id,
        action: 'ACTIVITY_LOG_KPI_REVIEWED',
        entityType: 'work_activity_log',
        entityId: id,
        ipAddress: getClientIp(req),
      });
      emitGlobalOperationalEvent('staff:updated', { activity_id: id });
      res.json({ ok: true });
    }
  );

  // ================= AUDIT LOGS (IMMUTABLE, READ-ONLY) =================
  router.get('/audit-logs', requireAuth, requireRole('manager', 'administrator', 'system_admin'), (req, res) => {
    const entityType = typeof req.query.entity_type === 'string' ? req.query.entity_type : '';
    const action = typeof req.query.action === 'string' ? req.query.action : '';

    let where = 'WHERE 1=1';
    const params: unknown[] = [];
    if (entityType) {
      where += ' AND a.entity_type = ?';
      params.push(entityType);
    }
    if (action) {
      where += ' AND a.action LIKE ?';
      params.push(`%${action}%`);
    }

    const rows = db
      .prepare(
        `SELECT a.*, u.name as user_name, u.role as user_role
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         ${where}
         ORDER BY a.created_at DESC
         LIMIT 250`
      )
      .all(...params);
    res.json(rows);
  });

  // Trigger scheduler manually (System Admin / Manager)
  router.post('/system/run-scheduler', requireAuth, requireRole('manager', 'system_admin'), (_req, res) => {
    const summary = runScheduledMaintenanceAndEscalationChecks();
    res.json(summary);
  });

  return router;
}
