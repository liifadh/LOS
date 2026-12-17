// src/types/auth.ts

export type RoleId = 
  | 'MASTER_ADMIN'
  | 'MANAGEMENT'
  | 'SUPERVISOR'
  | 'ADMIN_LEADS'
  | 'MARKETING'
  | 'CUSTOMER_SERVICE';

export type Permission =
  | 'lead:create_all_sources'
  | 'lead:create_self'
  | 'lead:modify_origin_type'
  | 'lead:view_all'
  | 'lead:view_assigned'
  | 'lead:assign'
  | 'lead:stage_update'
  | 'lead:follow_up_create'
  | 'lead:manage_relations'
  | 'customer:view_all'
  | 'customer:view_assigned_scope'
  | 'customer:view_cs_scope'
  | 'customer:create'
  | 'customer:update'
  | 'booking:create'
  | 'booking:view_all'
  | 'booking:view_own'
  | 'booking:update'
  | 'booking:void'
  | 'booking:attribute_override'
  | 'service:select_lain_lain'
  | 'cs:ticket_create'
  | 'cs:manage'
  | 'cs:view'
  | 'report:view_kpi'
  | 'master:read_all'
  | 'master:read_marketing'
  | 'master:read_cs'
  | 'master:mutate'
  | 'system:admin';

export interface AuthenticatedUser {
  id: string; // Database UUID
  uid?: string | null; // Optional legacy UID
  nik: string; // Nomor Induk Karyawan
  email?: string | null;
  name: string;
  avatarUrl?: string | null;
  roleId: RoleId;
  roleName: string;
  permissions: string[];
  isActive: boolean;
}

export type AuditAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'ACCESS_DENIED'
  | 'ROLE_CHANGE'
  | 'USER_ACTIVATED'
  | 'USER_DEACTIVATED'
  | 'UPDATE_PROFILE'
  | 'CHANGE_PASSWORD'
  | 'ADMIN_RESET_PASSWORD'
  | 'OVERRIDE_LEAD_ATTRIBUTION'
  | 'CREATE_BOOKING'
  | 'UPDATE_BOOKING'
  | 'CREATE_PAYMENT'
  | 'CANCEL_BOOKING'
  | 'VOID_BOOKING'
  | 'CREATE_LEAD'
  | 'UPDATE_LEAD'
  | 'LINK_RELATED_LEAD'
  | 'CONFIRM_RELATED_LEAD'
  | 'UNLINK_RELATED_LEAD'
  | 'REQUEST_SPECIAL_ATTRIBUTION'
  | 'CORRECT_CLOSING_ATTRIBUTION'
  | 'APPROVE_SPECIAL_ATTRIBUTION'
  | 'REJECT_SPECIAL_ATTRIBUTION'
  | 'CREATE_CUSTOMER'
  | 'UPDATE_CUSTOMER'
  | 'ASSIGN_LEAD'
  | 'REASSIGN_LEAD'
  | 'PIPELINE_STAGE_CHANGE'
  | 'CREATE_FOLLOW_UP'
  | 'CREATE_MASTER_DATA'
  | 'UPDATE_MASTER_DATA'
  | 'CREATE_CS_TICKET'
  | 'UPDATE_CS_TICKET';
