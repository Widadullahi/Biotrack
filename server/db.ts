import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'biotrack.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('clinical','lead_nurse','cno','technician','manager','administrator','system_admin')),
      requested_role TEXT,
      approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending','approved','rejected')),
      department_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      job_title TEXT,
      staff_code TEXT,
      specialization TEXT,
      bio TEXT,
      approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TEXT,
      rejection_reason TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_activity_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used_at TEXT
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('building','department','room')),
      parent_id INTEGER REFERENCES locations(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      asset_tag TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      model TEXT NOT NULL,
      serial_number TEXT NOT NULL,
      supplier TEXT,
      purchase_date TEXT,
      purchase_cost REAL,
      warranty_expiry TEXT,
      expected_life_years INTEGER,
      criticality TEXT NOT NULL CHECK(criticality IN ('high','medium','low')),
      status TEXT NOT NULL CHECK(status IN ('Active','Under Maintenance','Out of Service','Decommissioned')) DEFAULT 'Active',
      location_id INTEGER NOT NULL REFERENCES locations(id),
      qr_code_url TEXT NOT NULL,
      notes TEXT,
      warranty_alert_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS equipment_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      old_status TEXT,
      new_status TEXT NOT NULL,
      changed_by INTEGER REFERENCES users(id),
      reason TEXT,
      changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS fault_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      reported_by INTEGER NOT NULL REFERENCES users(id),
      description TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('Critical','High','Medium','Low')),
      photo_url TEXT,
      status TEXT NOT NULL CHECK(status IN ('Reported','Assigned','In Progress','Awaiting Parts','Resolved','Closed')) DEFAULT 'Reported',
      assigned_to INTEGER REFERENCES users(id),
      reported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      acknowledged_at TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      escalated_at TEXT,
      resolution_notes TEXT,
      cancel_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS maintenance_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('preventive','calibration','safety')),
      frequency_days INTEGER NOT NULL,
      next_due_date TEXT NOT NULL,
      default_assignee_id INTEGER REFERENCES users(id),
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      reminder_7d_sent_for TEXT,
      reminder_1d_sent_for TEXT
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      fault_id INTEGER REFERENCES fault_reports(id) ON DELETE SET NULL,
      plan_id INTEGER REFERENCES maintenance_plans(id) ON DELETE SET NULL,
      type TEXT NOT NULL CHECK(type IN ('corrective','preventive','calibration','safety')),
      status TEXT NOT NULL CHECK(status IN ('Open','In Progress','Completed','Cancelled')) DEFAULT 'Open',
      assigned_to INTEGER REFERENCES users(id),
      scheduled_date TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      findings TEXT,
      action_taken TEXT,
      labour_hours REAL,
      cost REAL
    );

    CREATE TABLE IF NOT EXISTS spare_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
      name TEXT NOT NULL,
      part_number TEXT NOT NULL UNIQUE,
      quantity_in_stock INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 2,
      unit_cost REAL NOT NULL DEFAULT 0,
      location TEXT
    );

    CREATE TABLE IF NOT EXISTS work_order_parts (
      work_order_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
      spare_part_id INTEGER NOT NULL REFERENCES spare_parts(id) ON DELETE RESTRICT,
      quantity_used INTEGER NOT NULL CHECK(quantity_used > 0),
      PRIMARY KEY (work_order_id, spare_part_id)
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fault_id INTEGER NOT NULL REFERENCES fault_reports(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      channel TEXT NOT NULL DEFAULT 'in_app',
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      in_app INTEGER NOT NULL DEFAULT 1,
      email INTEGER NOT NULL DEFAULT 1,
      sms INTEGER NOT NULL DEFAULT 1,
      critical_only_sms INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      old_value TEXT,
      new_value TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS staff_competencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      equipment_category TEXT NOT NULL,
      competency_level TEXT NOT NULL CHECK(competency_level IN ('Trainee','Competent','Specialist','Certified Trainer')),
      certification_name TEXT NOT NULL,
      certified_at TEXT,
      expires_at TEXT,
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE TABLE IF NOT EXISTS staff_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      shift_type TEXT NOT NULL CHECK(shift_type IN ('Morning','Afternoon','Night','On-Call')),
      clock_in_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      clock_out_at TEXT,
      status TEXT NOT NULL CHECK(status IN ('On Shift','Completed')) DEFAULT 'On Shift',
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS work_activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      department_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      activity_date TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Ward Inspection','Equipment Check','Fault Triage','Preventive Check','Repair Support','Training','Other')),
      summary TEXT NOT NULL,
      hours_spent REAL NOT NULL DEFAULT 1,
      equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
      cno_reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      cno_reviewed_at TEXT,
      cno_review_note TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_equipment_asset_tag ON equipment(asset_tag);
    CREATE INDEX IF NOT EXISTS idx_equipment_status ON equipment(status);
    CREATE INDEX IF NOT EXISTS idx_equipment_location ON equipment(location_id);
    CREATE INDEX IF NOT EXISTS idx_faults_status ON fault_reports(status);
    CREATE INDEX IF NOT EXISTS idx_faults_equipment ON fault_reports(equipment_id);
    CREATE INDEX IF NOT EXISTS idx_faults_assignee ON fault_reports(assigned_to);
    CREATE INDEX IF NOT EXISTS idx_wo_status ON work_orders(status);
    CREATE INDEX IF NOT EXISTS idx_wo_scheduled ON work_orders(scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_competencies_user ON staff_competencies(user_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_user ON staff_attendance(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_activity_user_date ON work_activity_logs(user_id, activity_date);
  `);

  migrateLegacyConstraintsAndColumns();
  ensureProposalExtensionsOnExistingDb();
}

function migrateLegacyConstraintsAndColumns(): void {
  // 1. Rebuild users table if legacy CHECK constraint lacks 'lead_nurse' / 'cno'
  const usersSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`)
    .get() as { sql: string } | undefined;

  if (usersSqlRow && !usersSqlRow.sql.includes("'lead_nurse'")) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            phone TEXT,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('clinical','lead_nurse','cno','technician','manager','administrator','system_admin')),
            requested_role TEXT,
            approval_status TEXT NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending','approved','rejected')),
            department_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
            job_title TEXT,
            staff_code TEXT,
            specialization TEXT,
            bio TEXT,
            approved_by INTEGER REFERENCES users_new(id) ON DELETE SET NULL,
            approved_at TEXT,
            rejection_reason TEXT,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
          );
          INSERT INTO users_new (id, hospital_id, name, email, phone, password_hash, role, approval_status, active, created_at)
          SELECT id, hospital_id, name, email, phone, password_hash, role, 'approved', active, created_at FROM users;
          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  } else {
    const cols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
    const existing = new Set(cols.map((c) => c.name));
    const additions: Array<[string, string]> = [
      ['requested_role', 'TEXT'],
      ['approval_status', "TEXT NOT NULL DEFAULT 'approved'"],
      ['department_id', 'INTEGER REFERENCES locations(id) ON DELETE SET NULL'],
      ['job_title', 'TEXT'],
      ['staff_code', 'TEXT'],
      ['specialization', 'TEXT'],
      ['bio', 'TEXT'],
      ['approved_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'],
      ['approved_at', 'TEXT'],
      ['rejection_reason', 'TEXT'],
    ];
    for (const [col, def] of additions) {
      if (!existing.has(col)) {
        db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
      }
    }
  }

  // 2. Rebuild fault_reports table if legacy CHECK constraint lacks 'Awaiting Parts'
  const faultsSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'fault_reports'`)
    .get() as { sql: string } | undefined;

  if (faultsSqlRow && !faultsSqlRow.sql.includes("'Awaiting Parts'")) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE fault_reports_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hospital_id TEXT NOT NULL DEFAULT 'hosp-main',
            equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
            reported_by INTEGER NOT NULL REFERENCES users(id),
            description TEXT NOT NULL,
            severity TEXT NOT NULL CHECK(severity IN ('Critical','High','Medium','Low')),
            photo_url TEXT,
            status TEXT NOT NULL CHECK(status IN ('Reported','Assigned','In Progress','Awaiting Parts','Resolved','Closed')) DEFAULT 'Reported',
            assigned_to INTEGER REFERENCES users(id),
            reported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            acknowledged_at TEXT,
            resolved_at TEXT,
            closed_at TEXT,
            escalated_at TEXT,
            resolution_notes TEXT,
            cancel_reason TEXT
          );
          INSERT INTO fault_reports_new (
            id, hospital_id, equipment_id, reported_by, description, severity, photo_url, status,
            assigned_to, reported_at, acknowledged_at, resolved_at, closed_at, escalated_at,
            resolution_notes, cancel_reason
          )
          SELECT
            id, hospital_id, equipment_id, reported_by, description, severity, photo_url, status,
            assigned_to, reported_at, acknowledged_at, resolved_at, closed_at, escalated_at,
            resolution_notes, cancel_reason
          FROM fault_reports;
          DROP TABLE fault_reports;
          ALTER TABLE fault_reports_new RENAME TO fault_reports;
          CREATE INDEX IF NOT EXISTS idx_faults_status ON fault_reports(status);
          CREATE INDEX IF NOT EXISTS idx_faults_equipment ON fault_reports(equipment_id);
          CREATE INDEX IF NOT EXISTS idx_faults_assignee ON fault_reports(assigned_to);
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

export function getLocationPathMap(): Map<number, string> {
  const rows = db.prepare('SELECT id, name, type, parent_id FROM locations').all() as Array<{
    id: number;
    name: string;
    type: string;
    parent_id: number | null;
  }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const result = new Map<number, string>();
  for (const r of rows) {
    const parts: string[] = [];
    let cur: typeof r | undefined = r;
    const seen = new Set<number>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    result.set(r.id, parts.join(' / '));
  }
  return result;
}

export function getDepartmentSubtreeIds(departmentId: number | null | undefined): number[] {
  if (!departmentId) return [];
  const rows = db.prepare('SELECT id, parent_id FROM locations').all() as Array<{
    id: number;
    parent_id: number | null;
  }>;
  const childrenMap = new Map<number, number[]>();
  for (const r of rows) {
    if (r.parent_id) {
      const list = childrenMap.get(r.parent_id) || [];
      list.push(r.id);
      childrenMap.set(r.parent_id, list);
    }
  }
  const visited = new Set<number>();
  const queue = [departmentId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const childId of childrenMap.get(cur) || []) {
      queue.push(childId);
    }
  }
  return Array.from(visited);
}

export function writeAuditLog(params: {
  userId: number | null;
  action: string;
  entityType: string;
  entityId: number | null;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_value, new_value, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId,
    params.action,
    params.entityType,
    params.entityId,
    params.oldValue !== undefined ? JSON.stringify(params.oldValue) : null,
    params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
    params.ipAddress ?? null
  );
}

export function seedSampleHospitalData(params: {
  adminName: string;
  adminEmail: string;
  adminPasswordHash: string;
  createDemoUsers: boolean;
  demoPasswordHash: string;
}): number {
  const tx = db.transaction(() => {
    // 1. Locations hierarchy (building -> department -> room) first so staff can bind to departments
    const insLoc = db.prepare(`INSERT INTO locations (name, type, parent_id) VALUES (?, ?, ?)`);
    const mainWingId = Number(insLoc.run('Main Clinical Wing', 'building', null).lastInsertRowid);
    const diagBlockId = Number(insLoc.run('Diagnostics & Imaging Block', 'building', null).lastInsertRowid);

    const icuId = Number(insLoc.run('Intensive Care Unit (ICU)', 'department', mainWingId).lastInsertRowid);
    const theatreId = Number(insLoc.run('Operating Theatre Complex', 'department', mainWingId).lastInsertRowid);
    const emergencyId = Number(insLoc.run('Emergency & Trauma', 'department', mainWingId).lastInsertRowid);
    const nicuId = Number(insLoc.run('Neonatal ICU (NICU)', 'department', mainWingId).lastInsertRowid);
    const radiologyId = Number(insLoc.run('Radiology Suite', 'department', diagBlockId).lastInsertRowid);
    const labId = Number(insLoc.run('Central Pathology Lab', 'department', diagBlockId).lastInsertRowid);

    const icuBay1 = Number(insLoc.run('ICU Bay 1', 'room', icuId).lastInsertRowid);
    const icuBay2 = Number(insLoc.run('ICU Bay 2', 'room', icuId).lastInsertRowid);
    const or1 = Number(insLoc.run('Theatre 1', 'room', theatreId).lastInsertRowid);

    // 2. Admin & seeded staff users
    const adminRes = db
      .prepare(
        `INSERT INTO users (name, email, phone, password_hash, role, approval_status, job_title, staff_code, specialization, active)
         VALUES (?, ?, ?, ?, 'system_admin', 'approved', 'Systems Administrator', 'SYS-001', 'Hospital IT & Security', 1)`
      )
      .run(params.adminName, params.adminEmail.toLowerCase(), '+2348010000001', params.adminPasswordHash);
    const adminId = Number(adminRes.lastInsertRowid);

    let managerId = adminId;
    let tech1Id = adminId;
    let tech2Id = adminId;
    let clinical1Id = adminId;
    let leadNurseId = adminId;
    let cnoId = adminId;

    if (params.createDemoUsers) {
      const insertUser = db.prepare(
        `INSERT INTO users (
          name, email, phone, password_hash, role, requested_role, approval_status,
          department_id, job_title, staff_code, specialization, active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      managerId = Number(
        insertUser.run(
          'Engr. Adeboye Emmanuel', 'manager@biotrack.hospital', '+2348010000002',
          params.demoPasswordHash, 'manager', 'manager', 'approved',
          null, 'Head of Biomedical Engineering (HOD)', 'BIO-HOD-01', 'Life Support & Critical Care Systems', 1
        ).lastInsertRowid
      );
      tech1Id = Number(
        insertUser.run(
          'Chinedu Okafor', 'tech1@biotrack.hospital', '+2348010000003',
          params.demoPasswordHash, 'technician', 'technician', 'approved',
          icuId, 'Senior Biomedical Engineer', 'BIO-ENG-02', 'Ventilators & Infusion Systems', 1
        ).lastInsertRowid
      );
      tech2Id = Number(
        insertUser.run(
          'Amina Bello', 'tech2@biotrack.hospital', '+2348010000004',
          params.demoPasswordHash, 'technician', 'technician', 'approved',
          radiologyId, 'Biomedical Imaging Specialist', 'BIO-ENG-03', 'X-Ray, ECG & Theatre Equipment', 1
        ).lastInsertRowid
      );
      clinical1Id = Number(
        insertUser.run(
          'Nurse Folake Adeyemi', 'clinical@biotrack.hospital', '+2348010000005',
          params.demoPasswordHash, 'clinical', 'clinical', 'approved',
          icuId, 'Staff Nurse', 'NUR-ICU-11', 'Critical Care Nursing', 1
        ).lastInsertRowid
      );
      leadNurseId = Number(
        insertUser.run(
          'Matron Grace Nwosu', 'lead.icu@biotrack.hospital', '+2348010000007',
          params.demoPasswordHash, 'lead_nurse', 'lead_nurse', 'approved',
          icuId, 'ICU Lead Nurse', 'NUR-LD-04', 'ICU Ward Operations & Device Readiness', 1
        ).lastInsertRowid
      );
      cnoId = Number(
        insertUser.run(
          'Chief Matron Funke Adesina', 'cno@biotrack.hospital', '+2348010000008',
          params.demoPasswordHash, 'cno', 'cno', 'approved',
          null, 'Chief Nursing Officer (CNO)', 'NUR-CNO-01', 'Hospital-Wide Nursing Operations & KPI Governance', 1
        ).lastInsertRowid
      );
      insertUser.run(
        'Dr. Tunde Bakare', 'director@biotrack.hospital', '+2348010000006',
        params.demoPasswordHash, 'administrator', 'administrator', 'approved',
        null, 'Medical Director', 'ADM-001', 'Clinical Governance & Procurement', 1
      );
      // One sample pending access request so Biomedical Head/HOD can inspect Role Requests immediately
      insertUser.run(
        'Nurse Kemi Ogunleye', 'kemi.nurse@biotrack.hospital', '+2348010000009',
        params.demoPasswordHash, 'clinical', 'clinical', 'pending',
        emergencyId, 'Emergency Ward Nurse', 'NUR-ER-18', 'Emergency Triage', 0
      );
    }
    const erResus = Number(insLoc.run('Resuscitation Bay', 'room', emergencyId).lastInsertRowid);
    const nicuRoomA = Number(insLoc.run('NICU Room A', 'room', nicuId).lastInsertRowid);
    const xrayRoom1 = Number(insLoc.run('X-Ray Room 1', 'room', radiologyId).lastInsertRowid);
    const labHema = Number(insLoc.run('Hematology Bench', 'room', labId).lastInsertRowid);

    // 3. Equipment inventory (realistic Nigerian teaching hospital biomedical devices)
    const now = new Date();
    const daysOffset = (d: number) => {
      const dt = new Date(now);
      dt.setDate(dt.getDate() + d);
      return dt.toISOString().slice(0, 10);
    };
    const isoOffset = (hours: number) => {
      const dt = new Date(now.getTime() + hours * 3600 * 1000);
      return dt.toISOString();
    };

    const insEq = db.prepare(`
      INSERT INTO equipment (
        asset_tag, name, category, manufacturer, model, serial_number, supplier,
        purchase_date, purchase_cost, warranty_expiry, expected_life_years,
        criticality, status, location_id, qr_code_url, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const eqSeed: Array<[string, string, string, string, string, string, string, string, number, string, number, string, string, number, string]> = [
      ['BIO-VENT-001', 'ICU Mechanical Ventilator', 'Life Support', 'Dräger', 'Evita V600', 'SN-DRG-88412', 'MedTech West Africa', '2023-03-14', 32500, daysOffset(18), 10, 'high', 'Active', icuBay1, 'Primary adult/pediatric ICU ventilator with CO2 module'],
      ['BIO-MON-002', 'Multiparameter Patient Monitor', 'Patient Monitoring', 'Philips', 'IntelliVue MX450', 'SN-PHL-44109', 'BioCare Diagnostics', '2024-01-20', 9800, daysOffset(420), 8, 'high', 'Out of Service', icuBay2, 'ECG, SpO2, NIBP, IBP dual channel monitor'],
      ['BIO-INF-003', 'Syringe Infusion Pump', 'Infusion Systems', 'B. Braun', 'Perfusor Space', 'SN-BBR-19234', 'MedTech West Africa', '2022-08-11', 2100, daysOffset(-45), 7, 'high', 'Under Maintenance', icuBay1, 'Precision micro-infusion pump'],
      ['BIO-DEF-004', 'Biphasic Defibrillator / AED', 'Emergency & Resuscitation', 'Zoll', 'R Series ALS', 'SN-ZOL-55018', 'Lifeline Systems Ltd', '2023-11-05', 14200, daysOffset(290), 8, 'high', 'Active', erResus, 'Includes pacing and CPR feedback pads'],
      ['BIO-ANE-005', 'Anesthesia Workstation', 'Surgical & Theatre', 'GE HealthCare', 'Carestation 650', 'SN-GEH-77210', 'GE Medical Nigeria', '2021-06-18', 46000, daysOffset(-180), 12, 'high', 'Active', or1, 'Dual vaporizer with integrated ventilator'],
      ['BIO-INC-006', 'Neonatal Intensive Incubator', 'Neonatal Care', 'Atom Medical', 'Incu i', 'SN-ATM-31940', 'BioCare Diagnostics', '2024-05-02', 18400, daysOffset(510), 10, 'high', 'Active', nicuRoomA, 'Servo-controlled skin temperature and humidity'],
      ['BIO-XRY-007', 'Digital Mobile X-Ray Unit', 'Diagnostic Imaging', 'Siemens Healthineers', 'Mobilett Elara Max', 'SN-SIE-90821', 'Siemens West Africa', '2020-09-25', 84000, daysOffset(-390), 12, 'medium', 'Active', xrayRoom1, 'Wireless flat-panel detector included'],
      ['BIO-HEM-008', '5-Part Hematology Analyzer', 'Laboratory', 'Mindray', 'BC-5380', 'SN-MND-61345', 'Apex Lab Supplies', '2023-07-12', 16500, daysOffset(15), 8, 'medium', 'Active', labHema, 'Automated CBC with autoloader'],
      ['BIO-SUC-009', 'Surgical Vacuum Suction Unit', 'Surgical & Theatre', 'Medela', 'Dominant Flex', 'SN-MDL-10293', 'Lifeline Systems Ltd', '2024-02-28', 3200, daysOffset(455), 8, 'medium', 'Active', or1, 'High-flow low-noise suction pump'],
      ['BIO-ECG-010', '12-Lead Digital ECG Machine', 'Diagnostic Cardiology', 'Schiller', 'AT-102 G2', 'SN-SCH-48822', 'BioCare Diagnostics', '2023-04-10', 4100, daysOffset(130), 7, 'medium', 'Active', erResus, 'Thermal printer + Wi-Fi DICOM export'],
      ['BIO-PHO-011', 'LED Neonatal Phototherapy Lamp', 'Neonatal Care', 'Natus', 'neoBLUE', 'SN-NAT-77831', 'MedTech West Africa', '2022-12-01', 2800, daysOffset(-10), 7, 'low', 'Active', nicuRoomA, 'Blue LED irradiance checked quarterly'],
      ['BIO-OXG-012', 'Medical Oxygen Concentrator (10L)', 'Respiratory', 'Devilbiss', '1025DS', 'SN-DEV-33019', 'Lifeline Systems Ltd', '2021-01-15', 1450, daysOffset(-600), 6, 'low', 'Decommissioned', erResus, 'Compressor failed past economic repair; replaced'],
    ];

    const eqIds = new Map<string, number>();
    for (const row of eqSeed) {
      const res = insEq.run(
        row[0], row[1], row[2], row[3], row[4], row[5], row[6],
        row[7], row[8], row[9], row[10], row[11], row[12], row[13],
        `/equipment/${row[0]}`, row[14]
      );
      const id = Number(res.lastInsertRowid);
      eqIds.set(row[0], id);
      db.prepare(
        `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason, changed_at)
         VALUES (?, NULL, ?, ?, 'Initial commissioning record', ?)`
      ).run(id, row[12], managerId, isoOffset(-720));
    }

    // Add realistic status history for BIO-MON-002 and BIO-INF-003
    const monId = eqIds.get('BIO-MON-002')!;
    const infId = eqIds.get('BIO-INF-003')!;
    const ventId = eqIds.get('BIO-VENT-001')!;
    const xrayId = eqIds.get('BIO-XRY-007')!;

    db.prepare(
      `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason, changed_at)
       VALUES (?, 'Active', 'Out of Service', ?, 'Critical fault reported: SpO2 & ECG display blackout', ?)`
    ).run(monId, clinical1Id, isoOffset(-4));

    db.prepare(
      `INSERT INTO equipment_status_history (equipment_id, old_status, new_status, changed_by, reason, changed_at)
       VALUES (?, 'Active', 'Under Maintenance', ?, 'Fault in progress: Occlusion alarm sensor calibration', ?)`
    ).run(infId, tech1Id, isoOffset(-18));

    // 4. Spare parts
    const insPart = db.prepare(`
      INSERT INTO spare_parts (name, part_number, quantity_in_stock, reorder_level, unit_cost, location)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const spSpO2 = Number(insPart.run('Reusable Adult SpO2 Sensor Cable', 'SP-PHL-SPO2-01', 4, 2, 145, 'Biomed Store Bin A2').lastInsertRowid);
    const spBattery = Number(insPart.run('12V Li-Ion Medical Battery Pack', 'SP-BAT-12V-09', 2, 3, 210, 'Biomed Store Bin B1').lastInsertRowid);
    const spFilter = Number(insPart.run('HEPA Inspiratory Bacteria Filter', 'SP-DRG-FLT-12', 18, 6, 28, 'Biomed Store Bin C4').lastInsertRowid);
    insPart.run('NIBP Adult Cuff Assembly', 'SP-NIBP-CUF-03', 9, 4, 42, 'Biomed Store Bin A4');
    insPart.run('Infusion Occlusion Pressure Sensor', 'SP-BBR-OCC-07', 1, 2, 185, 'Biomed Store Bin D1');

    // 5. Fault Reports + Work Orders
    const insFault = db.prepare(`
      INSERT INTO fault_reports (
        equipment_id, reported_by, description, severity, status, assigned_to,
        reported_at, acknowledged_at, resolved_at, closed_at, resolution_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const f1Id = Number(
      insFault.run(
        monId,
        clinical1Id,
        'Monitor screen flickering and dropping ECG waveform during ICU bed transfer.',
        'Critical',
        'Reported',
        null,
        isoOffset(-4),
        null,
        null,
        null,
        null
      ).lastInsertRowid
    );

    const f2Id = Number(
      insFault.run(
        infId,
        clinical1Id,
        'False occlusion alarm triggers at low flow rates (< 2 mL/hr).',
        'High',
        'In Progress',
        tech1Id,
        isoOffset(-22),
        isoOffset(-18),
        null,
        null,
        null
      ).lastInsertRowid
    );

    const f3Id = Number(
      insFault.run(
        xrayId,
        clinical1Id,
        'Collimator light bulb intermittent when positioning mobile arm.',
        'Medium',
        'Assigned',
        tech2Id,
        isoOffset(-12),
        null,
        null,
        null,
        null
      ).lastInsertRowid
    );

    const f4Id = Number(
      insFault.run(
        ventId,
        clinical1Id,
        'Expiratory flow sensor calibration failed pre-use check.',
        'High',
        'Closed',
        tech1Id,
        isoOffset(-120),
        isoOffset(-118),
        isoOffset(-114),
        isoOffset(-110),
        'Cleaned expiratory valve membrane, replaced bacteria filter, and passed full self-test.'
      ).lastInsertRowid
    );

    // Second historical fault on ventId for richer repeat/KPI data
    const f5Id = Number(
      insFault.run(
        monId,
        clinical1Id,
        'NIBP cuff hose connector air leak during cyclic reading.',
        'Medium',
        'Closed',
        tech2Id,
        isoOffset(-240),
        isoOffset(-238),
        isoOffset(-233),
        isoOffset(-220),
        'Replaced O-ring seal on NIBP port and verified pressure hold test.'
      ).lastInsertRowid
    );

    // Comments on active faults
    db.prepare(`INSERT INTO comments (fault_id, user_id, body, created_at) VALUES (?, ?, ?, ?)`).run(
      f2Id, tech1Id, 'Bench-testing pressure transducer with calibration syringe.', isoOffset(-16)
    );

    // Maintenance Plans
    const insPlan = db.prepare(`
      INSERT INTO maintenance_plans (equipment_id, type, frequency_days, next_due_date, default_assignee_id, active, notes)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);
    const pVentId = Number(insPlan.run(ventId, 'preventive', 90, daysOffset(5), tech1Id, 'Quarterly ventilator PM & flow sensor check').lastInsertRowid);
    const pDefibId = Number(insPlan.run(eqIds.get('BIO-DEF-004')!, 'safety', 30, daysOffset(-2), tech1Id, 'Monthly defibrillator discharge & battery integrity test').lastInsertRowid);
    const pAneId = Number(insPlan.run(eqIds.get('BIO-ANE-005')!, 'calibration', 180, daysOffset(1), tech2Id, 'Semi-annual O2 cell & vaporizer concentration calibration').lastInsertRowid);
    insPlan.run(eqIds.get('BIO-INC-006')!, 'calibration', 90, daysOffset(14), tech2Id, 'Temperature & humidity probe verification');
    insPlan.run(eqIds.get('BIO-HEM-008')!, 'preventive', 60, daysOffset(21), tech1Id, 'Fluidics flush and optical bench cleaning');

    // Work Orders
    const insWO = db.prepare(`
      INSERT INTO work_orders (
        equipment_id, fault_id, plan_id, type, status, assigned_to, scheduled_date,
        started_at, completed_at, findings, action_taken, labour_hours, cost
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insWO.run(infId, f2Id, null, 'corrective', 'In Progress', tech1Id, daysOffset(-1), isoOffset(-18), null, null, null, null, null);
    insWO.run(xrayId, f3Id, null, 'corrective', 'Open', tech2Id, daysOffset(0), null, null, null, null, null, null);
    const woClosed1 = Number(
      insWO.run(
        ventId, f4Id, null, 'corrective', 'Completed', tech1Id, daysOffset(-5),
        isoOffset(-118), isoOffset(-114),
        'Condensation buildup inside expiratory flow sensor housing.',
        'Dried sensor assembly, fitted new HEPA filter, ran full Dräger self-test.',
        3.5, 118
      ).lastInsertRowid
    );
    insWO.run(
      monId, f5Id, null, 'corrective', 'Completed', tech2Id, daysOffset(-10),
      isoOffset(-238), isoOffset(-233),
      'Worn rubber O-ring on NIBP quick-disconnect.',
      'Replaced O-ring and ran 250 mmHg leak test.',
      1.5, 45
    );
    // Completed on-time PM work order
    insWO.run(
      ventId, null, pVentId, 'preventive', 'Completed', tech1Id, daysOffset(-85),
      isoOffset(-2042), isoOffset(-2040),
      'All ventilator pneumatic pressures within manufacturer tolerance.',
      'Completed 90-day preventive check and replaced intake dust filter.',
      2.0, 65
    );
    // Overdue PM work order
    insWO.run(
      eqIds.get('BIO-DEF-004')!, null, pDefibId, 'safety', 'Open', tech1Id, daysOffset(-2),
      null, null, null, null, null, null
    );
    // Due soon PM work order
    insWO.run(
      eqIds.get('BIO-ANE-005')!, null, pAneId, 'calibration', 'Open', tech2Id, daysOffset(1),
      null, null, null, null, null, null
    );

    db.prepare(`INSERT INTO work_order_parts (work_order_id, spare_part_id, quantity_used) VALUES (?, ?, ?)`).run(woClosed1, spFilter, 2);

    // Seed initial notifications for manager & techs
    const insNotif = db.prepare(`
      INSERT INTO notifications (user_id, type, title, body, entity_type, entity_id, channel)
      VALUES (?, ?, ?, ?, ?, ?, 'in_app')
    `);
    insNotif.run(
      managerId,
      'fault_critical',
      'Critical Fault: Multiparameter Patient Monitor',
      'BIO-MON-002 in ICU Bay 2 reported Critical and marked Out of Service.',
      'fault',
      f1Id
    );
    insNotif.run(
      managerId,
      'maintenance_overdue',
      'Overdue Safety Check: Biphasic Defibrillator',
      'BIO-DEF-004 monthly discharge & battery safety inspection is overdue.',
      'equipment',
      eqIds.get('BIO-DEF-004')!
    );
    if (params.createDemoUsers) {
      insNotif.run(
        tech1Id,
        'maintenance_overdue',
        'Overdue Safety Check Assigned',
        'BIO-DEF-004 safety inspection scheduled 2 days ago requires completion.',
        'equipment',
        eqIds.get('BIO-DEF-004')!
      );
      insNotif.run(
        tech2Id,
        'fault_assigned',
        'Fault Assigned: Digital Mobile X-Ray Unit',
        'BIO-XRY-007 collimator light fault assigned to you.',
        'fault',
        f3Id
      );

      // Seed staff competencies, attendance & work-activity logs
      const insComp = db.prepare(`
        INSERT INTO staff_competencies (user_id, equipment_category, competency_level, certification_name, certified_at, expires_at, verified_by, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insComp.run(tech1Id, 'Life Support', 'Certified Trainer', 'Dräger Evita V600 & ICU Ventilator Service Level 2', daysOffset(-180), daysOffset(540), managerId, 'Factory certified for pneumatic & flow calibration');
      insComp.run(tech1Id, 'Infusion Systems', 'Specialist', 'B. Braun Space Pump Electrical Safety & Calibration', daysOffset(-90), daysOffset(275), managerId, null);
      insComp.run(tech2Id, 'Diagnostic Imaging', 'Specialist', 'Siemens Mobilett Digital X-Ray Radiation Safety', daysOffset(-120), daysOffset(245), managerId, null);
      insComp.run(leadNurseId, 'Patient Monitoring', 'Competent', 'ICU Bedside Monitor Alarm & Pre-Use Safety Lead', daysOffset(-60), daysOffset(305), cnoId, null);

      const insAtt = db.prepare(`
        INSERT INTO staff_attendance (user_id, department_id, shift_type, clock_in_at, clock_out_at, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      insAtt.run(clinical1Id, icuId, 'Morning', isoOffset(-5), null, 'On Shift', 'Morning ICU bay equipment handover completed.');
      insAtt.run(leadNurseId, icuId, 'Morning', isoOffset(-6), null, 'On Shift', 'Supervising ICU ward rounds and device readiness.');
      insAtt.run(tech1Id, icuId, 'Morning', isoOffset(-4), null, 'On Shift', 'On-site for ICU infusion pump & ventilator PM.');

      const insAct = db.prepare(`
        INSERT INTO work_activity_logs (user_id, department_id, activity_date, category, summary, hours_spent, equipment_id, cno_reviewed_by, cno_reviewed_at, cno_review_note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insAct.run(clinical1Id, icuId, daysOffset(0), 'Equipment Check', 'Completed morning ventilator & monitor pre-shift safety checklist across ICU Bays 1–2.', 1.5, ventId, null, null, null);
      insAct.run(leadNurseId, icuId, daysOffset(-1), 'Ward Inspection', 'Audited ICU spare SpO2 cables and logged critical monitor blackout fault #1.', 2.0, monId, cnoId, isoOffset(-12), 'Verified timely fault escalation and bay transfer.');
      insAct.run(tech1Id, icuId, daysOffset(0), 'Repair Support', 'Bench-testing infusion pump occlusion pressure transducer.', 2.5, infId, null, null, null);
    }

    // Low-stock & unused vars check
    void spSpO2;
    void spBattery;
    void cnoId;
    void leadNurseId;

    writeAuditLog({
      userId: adminId,
      action: 'WORKSPACE_INITIALIZED',
      entityType: 'system',
      entityId: null,
      newValue: { seededSampleData: true, demoUsersCreated: params.createDemoUsers },
    });

    return adminId;
  });

  return tx();
}

function ensureProposalExtensionsOnExistingDb(): void {
  const director = db
    .prepare(`SELECT id, password_hash FROM users WHERE email = 'director@biotrack.hospital'`)
    .get() as { id: number; password_hash: string } | undefined;
  if (!director) return;

  const existingCno = db.prepare(`SELECT id FROM users WHERE email = 'cno@biotrack.hospital'`).get();
  if (existingCno) return;

  const icu = db.prepare(`SELECT id FROM locations WHERE name LIKE '%Intensive Care%' AND type = 'department' LIMIT 1`).get() as
    | { id: number }
    | undefined;
  const er = db.prepare(`SELECT id FROM locations WHERE name LIKE '%Emergency%' AND type = 'department' LIMIT 1`).get() as
    | { id: number }
    | undefined;
  const manager = db.prepare(`SELECT id FROM users WHERE role = 'manager' LIMIT 1`).get() as { id: number } | undefined;
  const tech1 = db.prepare(`SELECT id FROM users WHERE email = 'tech1@biotrack.hospital'`).get() as { id: number } | undefined;
  const clinical = db.prepare(`SELECT id FROM users WHERE email = 'clinical@biotrack.hospital'`).get() as { id: number } | undefined;
  const vent = db.prepare(`SELECT id FROM equipment WHERE asset_tag = 'BIO-VENT-001'`).get() as { id: number } | undefined;

  db.transaction(() => {
    const icuId = icu?.id ?? null;
    const erId = er?.id ?? icuId;
    if (clinical && icuId) {
      db.prepare(`UPDATE users SET department_id = COALESCE(department_id, ?), job_title = COALESCE(job_title, 'Staff Nurse'), staff_code = COALESCE(staff_code, 'NUR-ICU-11') WHERE id = ?`).run(icuId, clinical.id);
    }

    const insUser = db.prepare(
      `INSERT OR IGNORE INTO users (
        name, email, phone, password_hash, role, requested_role, approval_status,
        department_id, job_title, staff_code, specialization, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const leadRes = insUser.run(
      'Matron Grace Nwosu', 'lead.icu@biotrack.hospital', '+2348010000007',
      director.password_hash, 'lead_nurse', 'lead_nurse', 'approved',
      icuId, 'ICU Lead Nurse', 'NUR-LD-04', 'ICU Ward Operations & Device Readiness', 1
    );
    const cnoRes = insUser.run(
      'Chief Matron Funke Adesina', 'cno@biotrack.hospital', '+2348010000008',
      director.password_hash, 'cno', 'cno', 'approved',
      null, 'Chief Nursing Officer (CNO)', 'NUR-CNO-01', 'Hospital-Wide Nursing Operations & KPI Governance', 1
    );
    insUser.run(
      'Nurse Kemi Ogunleye', 'kemi.nurse@biotrack.hospital', '+2348010000009',
      director.password_hash, 'clinical', 'clinical', 'pending',
      erId, 'Emergency Ward Nurse', 'NUR-ER-18', 'Emergency Triage', 0
    );

    const cnoId = Number(cnoRes.lastInsertRowid) || null;
    const leadId = Number(leadRes.lastInsertRowid) || null;
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    if (tech1) {
      db.prepare(
        `INSERT INTO staff_competencies (user_id, equipment_category, competency_level, certification_name, certified_at, expires_at, verified_by, notes)
         VALUES (?, 'Life Support', 'Certified Trainer', 'Dräger Evita V600 & ICU Ventilator Service Level 2', ?, ?, ?, 'Factory certified for pneumatic & flow calibration')`
      ).run(tech1.id, today, '2028-05-01', manager?.id ?? null);
    }
    if (leadId && icuId) {
      db.prepare(
        `INSERT INTO staff_attendance (user_id, department_id, shift_type, clock_in_at, status, notes)
         VALUES (?, ?, 'Morning', ?, 'On Shift', 'Supervising ICU ward rounds and device readiness.')`
      ).run(leadId, icuId, nowIso);
    }
    if (clinical && icuId) {
      db.prepare(
        `INSERT INTO work_activity_logs (user_id, department_id, activity_date, category, summary, hours_spent, equipment_id, cno_reviewed_by, cno_reviewed_at, cno_review_note)
         VALUES (?, ?, ?, 'Equipment Check', 'Completed morning ventilator and monitor pre-shift safety checklist.', 1.5, ?, ?, ?, 'Reviewed for shift KPI log.')`
      ).run(clinical.id, icuId, today, vent?.id ?? null, cnoId, nowIso);
    }
  })();
}
