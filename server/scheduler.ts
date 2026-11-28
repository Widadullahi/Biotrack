import { db, writeAuditLog } from './db.ts';
import { createAndPushNotification, emitFaultEvent, emitGlobalOperationalEvent, notifyRoles } from './realtime.ts';

let schedulerHandle: NodeJS.Timeout | null = null;

export function runScheduledMaintenanceAndEscalationChecks(): {
  generatedWorkOrders: number;
  escalatedFaults: number;
  autoClosedFaults: number;
  remindersSent: number;
} {
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  let generatedWorkOrders = 0;
  let escalatedFaults = 0;
  let autoClosedFaults = 0;
  let remindersSent = 0;

  // 1. Generate Work Orders for due Maintenance Plans (idempotent: skip if open/in-progress WO already exists for plan)
  const duePlans = db
    .prepare(
      `SELECT mp.*, e.name as equipment_name, e.asset_tag
       FROM maintenance_plans mp
       JOIN equipment e ON e.id = mp.equipment_id
       WHERE mp.active = 1
         AND e.status != 'Decommissioned'
         AND mp.next_due_date <= ?`
    )
    .all(today) as Array<{
      id: number;
      equipment_id: number;
      equipment_name: string;
      asset_tag: string;
      type: 'preventive' | 'calibration' | 'safety';
      frequency_days: number;
      next_due_date: string;
      default_assignee_id: number | null;
      reminder_7d_sent_for: string | null;
      reminder_1d_sent_for: string | null;
    }>;

  for (const plan of duePlans) {
    const existing = db
      .prepare(
        `SELECT id FROM work_orders
         WHERE plan_id = ? AND status IN ('Open', 'In Progress')`
      )
      .get(plan.id) as { id: number } | undefined;

    if (!existing) {
      const woRes = db
        .prepare(
          `INSERT INTO work_orders (equipment_id, plan_id, type, status, assigned_to, scheduled_date)
           VALUES (?, ?, ?, 'Open', ?, ?)`
        )
        .run(plan.equipment_id, plan.id, plan.type, plan.default_assignee_id, plan.next_due_date);
      const woId = Number(woRes.lastInsertRowid);
      generatedWorkOrders += 1;

      writeAuditLog({
        userId: null,
        action: 'AUTO_GENERATED_PM_WORK_ORDER',
        entityType: 'work_order',
        entityId: woId,
        newValue: { plan_id: plan.id, equipment_id: plan.equipment_id, scheduled_date: plan.next_due_date },
      });

      if (plan.default_assignee_id) {
        createAndPushNotification({
          userId: plan.default_assignee_id,
          type: 'maintenance_due',
          title: `Maintenance Due: ${plan.equipment_name}`,
          body: `${plan.type.toUpperCase()} work order generated for ${plan.asset_tag} (due ${plan.next_due_date}).`,
          entityType: 'work_order',
          entityId: woId,
        });
      }

      notifyRoles(['manager'], {
        type: 'maintenance_due',
        title: `Scheduled Maintenance Due: ${plan.asset_tag}`,
        body: `${plan.equipment_name} (${plan.type}) work order is due ${plan.next_due_date}.`,
        entityType: 'work_order',
        entityId: woId,
      });

      emitGlobalOperationalEvent('workorder:due', {
        id: woId,
        equipment_id: plan.equipment_id,
        asset_tag: plan.asset_tag,
        scheduled_date: plan.next_due_date,
      });
    }
  }

  // 2. Send 7-day and 1-day advance PM reminders
  const activePlans = db
    .prepare(
      `SELECT mp.*, e.name as equipment_name, e.asset_tag
       FROM maintenance_plans mp
       JOIN equipment e ON e.id = mp.equipment_id
       WHERE mp.active = 1 AND e.status != 'Decommissioned'`
    )
    .all() as Array<{
      id: number;
      equipment_id: number;
      equipment_name: string;
      asset_tag: string;
      type: string;
      next_due_date: string;
      default_assignee_id: number | null;
      reminder_7d_sent_for: string | null;
      reminder_1d_sent_for: string | null;
    }>;

  for (const plan of activePlans) {
    const dueMs = new Date(`${plan.next_due_date}T00:00:00Z`).getTime();
    const diffDays = Math.ceil((dueMs - now.getTime()) / (24 * 3600 * 1000));

    if (diffDays <= 7 && diffDays > 1 && plan.reminder_7d_sent_for !== plan.next_due_date) {
      db.prepare(`UPDATE maintenance_plans SET reminder_7d_sent_for = ? WHERE id = ?`).run(plan.next_due_date, plan.id);
      remindersSent += 1;
      if (plan.default_assignee_id) {
        createAndPushNotification({
          userId: plan.default_assignee_id,
          type: 'maintenance_reminder',
          title: `Upcoming Maintenance (7 days): ${plan.asset_tag}`,
          body: `${plan.equipment_name} ${plan.type} due on ${plan.next_due_date}.`,
          entityType: 'equipment',
          entityId: plan.equipment_id,
        });
      }
      notifyRoles(['manager'], {
        type: 'maintenance_reminder',
        title: `Upcoming Maintenance (7 days): ${plan.asset_tag}`,
        body: `${plan.equipment_name} ${plan.type} due on ${plan.next_due_date}.`,
        entityType: 'equipment',
        entityId: plan.equipment_id,
      });
    }

    if (diffDays <= 1 && diffDays >= 0 && plan.reminder_1d_sent_for !== plan.next_due_date) {
      db.prepare(`UPDATE maintenance_plans SET reminder_1d_sent_for = ? WHERE id = ?`).run(plan.next_due_date, plan.id);
      remindersSent += 1;
      if (plan.default_assignee_id) {
        createAndPushNotification({
          userId: plan.default_assignee_id,
          type: 'maintenance_reminder',
          title: `Maintenance Due Tomorrow: ${plan.asset_tag}`,
          body: `${plan.equipment_name} ${plan.type} due on ${plan.next_due_date}.`,
          entityType: 'equipment',
          entityId: plan.equipment_id,
        });
      }
      notifyRoles(['manager'], {
        type: 'maintenance_reminder',
        title: `Maintenance Due Tomorrow: ${plan.asset_tag}`,
        body: `${plan.equipment_name} ${plan.type} due on ${plan.next_due_date}.`,
        entityType: 'equipment',
        entityId: plan.equipment_id,
      });
    }
  }

  // 3. Escalate Critical faults unacknowledged > 15 minutes (FR-307)
  const fifteenMinAgo = new Date(now.getTime() - 15 * 60 * 1000).toISOString();
  const unackCritical = db
    .prepare(
      `SELECT f.*, e.name as equipment_name, e.asset_tag
       FROM fault_reports f
       JOIN equipment e ON e.id = f.equipment_id
       WHERE f.severity = 'Critical'
         AND f.status = 'Reported'
         AND f.escalated_at IS NULL
         AND f.reported_at <= ?`
    )
    .all(fifteenMinAgo) as Array<{
      id: number;
      equipment_id: number;
      equipment_name: string;
      asset_tag: string;
      reported_by: number;
      assigned_to: number | null;
      status: string;
    }>;

  for (const fault of unackCritical) {
    const escalatedAt = new Date().toISOString();
    db.prepare(`UPDATE fault_reports SET escalated_at = ? WHERE id = ?`).run(escalatedAt, fault.id);
    escalatedFaults += 1;

    writeAuditLog({
      userId: null,
      action: 'CRITICAL_FAULT_ESCALATED',
      entityType: 'fault_report',
      entityId: fault.id,
      newValue: { escalated_at: escalatedAt, reason: 'Unacknowledged past 15 minutes' },
    });

    notifyRoles(['manager', 'technician'], {
      type: 'fault_escalation',
      title: `ESCALATION: Unacknowledged Critical Fault (${fault.asset_tag})`,
      body: `${fault.equipment_name} critical fault has remained unassigned for over 15 minutes. Immediate response required.`,
      entityType: 'fault',
      entityId: fault.id,
      isCritical: true,
    });

    emitFaultEvent('fault:updated', { ...fault, escalated_at: escalatedAt });
  }

  // 4. Auto-close Resolved faults older than 7 days (Section 5)
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const staleResolved = db
    .prepare(
      `SELECT f.*, e.status as equipment_status
       FROM fault_reports f
       JOIN equipment e ON e.id = f.equipment_id
       WHERE f.status = 'Resolved' AND f.resolved_at <= ?`
    )
    .all(sevenDaysAgo) as Array<{
      id: number;
      equipment_id: number;
      reported_by: number;
      assigned_to: number | null;
      equipment_status: string;
    }>;

  for (const fault of staleResolved) {
    const closedAt = new Date().toISOString();
    db.prepare(`UPDATE fault_reports SET status = 'Closed', closed_at = ? WHERE id = ?`).run(closedAt, fault.id);
    autoClosedFaults += 1;

    const otherOpen = db
      .prepare(`SELECT COUNT(*) as c FROM fault_reports WHERE equipment_id = ? AND status IN ('Reported','Assigned','In Progress','Awaiting Parts')`)
      .get(fault.equipment_id) as { c: number };

    if (otherOpen.c === 0 && fault.equipment_status !== 'Active' && fault.equipment_status !== 'Decommissioned') {
      db.prepare(`UPDATE equipment SET status = 'Active' WHERE id = ?`).run(fault.equipment_id);
      db.prepare(
        `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, reason)
         VALUES (?, ?, 'Active', 'Auto-closed resolved fault after 7 days')`
      ).run(fault.equipment_id, fault.equipment_status);
      emitGlobalOperationalEvent('equipment:status-changed', {
        equipment_id: fault.equipment_id,
        status: 'Active',
      });
    }

    writeAuditLog({
      userId: null,
      action: 'FAULT_AUTO_CLOSED',
      entityType: 'fault_report',
      entityId: fault.id,
      oldValue: { status: 'Resolved' },
      newValue: { status: 'Closed', closed_at: closedAt },
    });

    emitFaultEvent('fault:updated', {
      id: fault.id,
      reported_by: fault.reported_by,
      assigned_to: fault.assigned_to,
      status: 'Closed',
      closed_at: closedAt,
    });
  }

  // 5. Warranty expiry alerts within 30 days (FR-210)
  const in30Days = new Date(now.getTime() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const expiring = db
    .prepare(
      `SELECT id, asset_tag, name, warranty_expiry
       FROM equipment
       WHERE status != 'Decommissioned'
         AND warranty_alert_sent = 0
         AND warranty_expiry IS NOT NULL
         AND warranty_expiry >= ?
         AND warranty_expiry <= ?`
    )
    .all(today, in30Days) as Array<{ id: number; asset_tag: string; name: string; warranty_expiry: string }>;

  for (const eq of expiring) {
    db.prepare(`UPDATE equipment SET warranty_alert_sent = 1 WHERE id = ?`).run(eq.id);
    notifyRoles(['manager', 'administrator'], {
      type: 'warranty_expiry',
      title: `Warranty Expiring Soon: ${eq.asset_tag}`,
      body: `${eq.name} warranty expires on ${eq.warranty_expiry}. Review service contract options.`,
      entityType: 'equipment',
      entityId: eq.id,
    });
  }

  return { generatedWorkOrders, escalatedFaults, autoClosedFaults, remindersSent };
}

export function startScheduler(): void {
  if (schedulerHandle) return;
  runScheduledMaintenanceAndEscalationChecks();
  schedulerHandle = setInterval(() => {
    try {
      runScheduledMaintenanceAndEscalationChecks();
    } catch (err) {
      console.error('Scheduler tick error:', err);
    }
  }, 60 * 1000);
}
