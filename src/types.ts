export type UserRole =
  | 'clinical'
  | 'lead_nurse'
  | 'cno'
  | 'technician'
  | 'manager'
  | 'administrator'
  | 'system_admin';

export const ROLE_LABELS: Record<UserRole, string> = {
  clinical: 'Nurse / Clinical Staff',
  lead_nurse: 'Lead Nurse',
  cno: 'Chief Nursing Officer (CNO)',
  technician: 'Biomedical Technician',
  manager: 'Biomedical Head / Manager',
  administrator: 'Hospital Administrator',
  system_admin: 'System Admin',
};

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type LocationType = 'building' | 'department' | 'room';

export type EquipmentStatus =
  | 'Active'
  | 'Under Maintenance'
  | 'Out of Service'
  | 'Decommissioned';

export type EquipmentCriticality = 'high' | 'medium' | 'low';

export type FaultSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export type FaultStatus =
  | 'Reported'
  | 'Assigned'
  | 'In Progress'
  | 'Awaiting Parts'
  | 'Resolved'
  | 'Closed';

export type MaintenanceType = 'preventive' | 'calibration' | 'safety';
export type WorkOrderType = 'corrective' | 'preventive' | 'calibration' | 'safety';
export type WorkOrderStatus = 'Open' | 'In Progress' | 'Completed' | 'Cancelled';

export interface User {
  id: number;
  hospital_id: string;
  name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  requested_role?: UserRole | null;
  approval_status?: ApprovalStatus;
  department_id?: number | null;
  department_name?: string | null;
  job_title?: string | null;
  staff_code?: string | null;
  specialization?: string | null;
  bio?: string | null;
  active: boolean;
  created_at: string;
}

export interface StaffCompetency {
  id: number;
  user_id: number;
  equipment_category: string;
  competency_level: 'Trainee' | 'Competent' | 'Specialist' | 'Certified Trainer';
  certification_name: string;
  certified_at: string | null;
  expires_at: string | null;
  verified_by: number | null;
  verified_by_name?: string | null;
  notes: string | null;
  created_at: string;
}

export interface StaffProfile extends User {
  competencies: StaffCompetency[];
}

export interface StaffAttendance {
  id: number;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  department_id: number | null;
  department_name: string | null;
  shift_type: 'Morning' | 'Afternoon' | 'Night' | 'On-Call';
  clock_in_at: string;
  clock_out_at: string | null;
  status: 'On Shift' | 'Completed';
  notes: string | null;
}

export interface WorkActivityLog {
  id: number;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  department_id: number | null;
  department_name: string | null;
  activity_date: string;
  category:
    | 'Ward Inspection'
    | 'Equipment Check'
    | 'Fault Triage'
    | 'Preventive Check'
    | 'Repair Support'
    | 'Training'
    | 'Other';
  summary: string;
  hours_spent: number;
  equipment_id: number | null;
  equipment_name?: string | null;
  asset_tag?: string | null;
  cno_reviewed_by: number | null;
  cno_reviewer_name?: string | null;
  cno_reviewed_at: string | null;
  cno_review_note: string | null;
  created_at: string;
}

export interface Location {
  id: number;
  hospital_id: string;
  name: string;
  type: LocationType;
  parent_id: number | null;
  full_path?: string;
}

export interface Equipment {
  id: number;
  hospital_id: string;
  asset_tag: string;
  name: string;
  category: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  supplier: string | null;
  purchase_date: string | null;
  purchase_cost: number | null;
  warranty_expiry: string | null;
  expected_life_years: number | null;
  criticality: EquipmentCriticality;
  status: EquipmentStatus;
  location_id: number;
  location_name?: string;
  location_path?: string;
  qr_code_url: string;
  notes: string | null;
  created_at: string;
  open_fault_count?: number;
}

export interface FaultReport {
  id: number;
  hospital_id: string;
  equipment_id: number;
  equipment_name?: string;
  asset_tag?: string;
  location_path?: string;
  reported_by: number;
  reporter_name?: string;
  description: string;
  severity: FaultSeverity;
  photo_url: string | null;
  status: FaultStatus;
  assigned_to: number | null;
  assignee_name?: string | null;
  reported_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  escalated_at: string | null;
  resolution_notes: string | null;
  cancel_reason: string | null;
  work_order_id?: number | null;
}

export interface FaultComment {
  id: number;
  fault_id: number;
  user_id: number;
  user_name: string;
  user_role: UserRole;
  body: string;
  created_at: string;
}

export interface MaintenancePlan {
  id: number;
  hospital_id: string;
  equipment_id: number;
  equipment_name?: string;
  asset_tag?: string;
  location_path?: string;
  type: MaintenanceType;
  frequency_days: number;
  next_due_date: string;
  default_assignee_id: number | null;
  default_assignee_name?: string | null;
  active: boolean;
  notes: string | null;
}

export interface WorkOrder {
  id: number;
  hospital_id: string;
  equipment_id: number;
  equipment_name?: string;
  asset_tag?: string;
  location_path?: string;
  fault_id: number | null;
  plan_id: number | null;
  type: WorkOrderType;
  status: WorkOrderStatus;
  assigned_to: number | null;
  assignee_name?: string | null;
  scheduled_date: string;
  started_at: string | null;
  completed_at: string | null;
  findings: string | null;
  action_taken: string | null;
  labour_hours: number | null;
  cost: number | null;
  parts_used?: Array<{
    spare_part_id: number;
    part_name: string;
    part_number: string;
    quantity_used: number;
    unit_cost: number;
  }>;
}

export interface SparePart {
  id: number;
  hospital_id: string;
  name: string;
  part_number: string;
  quantity_in_stock: number;
  reorder_level: number;
  unit_cost: number;
  location: string | null;
}

export interface AppNotification {
  id: number;
  user_id: number;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: number | null;
  channel: string;
  read_at: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  user_name: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  old_value: string | null;
  new_value: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface NotificationPreference {
  in_app: boolean;
  email: boolean;
  sms: boolean;
  critical_only_sms: boolean;
}

export interface DashboardSummary {
  counts: {
    total_equipment: number;
    active_equipment: number;
    under_maintenance: number;
    out_of_service: number;
    open_faults: number;
    critical_open_faults: number;
    high_open_faults: number;
    medium_open_faults: number;
    low_open_faults: number;
    overdue_maintenance: number;
    open_work_orders: number;
    low_stock_parts: number;
  };
  jobs_per_technician: Array<{
    technician_id: number;
    technician_name: string;
    open_jobs: number;
    in_progress_jobs: number;
  }>;
  recent_faults: FaultReport[];
  upcoming_maintenance: MaintenancePlan[];
  unread_notifications: number;
  pending_role_requests?: number;
}

export interface KpiReport {
  date_from: string;
  date_to: string;
  mttr_hours: number;
  mttr_formula: string;
  resolved_corrective_count: number;
  pm_compliance_rate: number;
  pm_completed_on_time: number;
  pm_due_total: number;
  total_maintenance_cost: number;
  downtime_by_device: Array<{
    equipment_id: number;
    asset_tag: string;
    name: string;
    category: string;
    downtime_hours: number;
    fault_count: number;
    maintenance_cost: number;
  }>;
  faults_by_category: Array<{
    category: string;
    fault_count: number;
  }>;
  faults_by_priority: Array<{
    severity: FaultSeverity;
    count: number;
  }>;
  mttr_trend: Array<{
    period: string;
    avg_hours: number;
    resolved_count: number;
  }>;
  engineer_workload: Array<{
    technician_id: number;
    technician_name: string;
    active_jobs: number;
    completed_jobs: number;
    labour_hours: number;
  }>;
}

