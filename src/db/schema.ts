// src/db/schema.ts
import { relations, sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  boolean,
  uuid,
  integer,
  numeric,
  date,
  jsonb,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ==========================================
// 1. ROLES & USERS (RBAC)
// ==========================================

export const roles = pgTable('roles', {
  id: text('id').primaryKey(), // 'MASTER_ADMIN', 'MANAGEMENT', 'SUPERVISOR', 'ADMIN_LEADS', 'MARKETING', 'CUSTOMER_SERVICE'
  name: text('name').notNull(),
  description: text('description'),
  permissions: jsonb('permissions').$type<string[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uid: text('uid').unique(), // Optional legacy UID
    nik: text('nik').notNull().unique(), // Nomor Induk Karyawan (identitas login utama)
    email: text('email'), // Email opsional karyawan
    name: text('name').notNull(),
    passwordHash: text('password_hash'),
    roleId: text('role_id').references(() => roles.id),
    phone: text('phone'),
    username: text('username'),
    avatarUrl: text('avatar_url'),
    coverUrl: text('cover_url'),
    bio: text('bio'),
    jobTitle: text('job_title'),
    department: text('department'),
    location: text('location'),
    website: text('website'),
    dateOfBirth: date('date_of_birth'),
    gender: text('gender'),
    socialLinks: jsonb('social_links').$type<{
      instagram?: string;
      linkedin?: string;
      twitter?: string;
      whatsapp?: string;
    }>(),
    registrationStatus: text('registration_status').default('APPROVED').notNull(), // 'PENDING', 'APPROVED', 'REJECTED'
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_nik').on(table.nik),
    index('idx_users_email').on(table.email),
    uniqueIndex('uq_users_email_nonnull')
      .on(table.email)
      .where(sql`${table.email} IS NOT NULL`),
    index('idx_users_role').on(table.roleId),
    index('idx_users_username').on(table.username),
  ]
);

// ==========================================
// 2. CUSTOMERS (Single Source of Truth)
// ==========================================

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyName: text('company_name'),
    contactName: text('contact_name').notNull(),
    phone: text('phone'),
    whatsapp: text('whatsapp').notNull(), // Normalized (e.g. 6281234567890)
    email: text('email'),
    address: text('address'),
    city: text('city'),
    customerType: text('customer_type').default('INDIVIDUAL').notNull(), // 'CORPORATE', 'INDIVIDUAL', 'GOVERNMENT', 'EDUCATION', 'AGENT'
    industry: text('industry'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id),
    isDemo: boolean('is_demo').default(false).notNull(),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_customers_active_whatsapp').on(table.whatsapp).where(sql`${table.isDeleted} = false`),
    index('idx_customers_whatsapp').on(table.whatsapp),
    index('idx_customers_company').on(table.companyName),
    index('idx_customers_created_by').on(table.createdBy),
    index('idx_customers_is_deleted').on(table.isDeleted),
    index('idx_customers_deleted_created').on(table.isDeleted, table.createdAt),
    index('idx_customers_contact_trgm').using('gin', table.contactName.op('gin_trgm_ops')),
    index('idx_customers_company_trgm').using('gin', table.companyName.op('gin_trgm_ops')),
    index('idx_customers_whatsapp_trgm').using('gin', table.whatsapp.op('gin_trgm_ops')),
  ]
);

// ==========================================
// 3. MASTER SERVICES & LEAD SOURCES
// ==========================================

export const services = pgTable('services', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(), // CW, AJK, HRC, HILOG, HAM, AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN, LAIN_LAIN
  name: text('name').notNull(),
  category: text('category').notNull(), // 'SALES', 'NON_SALES_CS', 'SPECIAL'
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const leadSources = pgTable('lead_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(), // WEBSITE, INSTAGRAM, TIKTOK, FACEBOOK, YOUTUBE, GOOGLE, WHATSAPP, REFERRAL, PARTNER, OFFLINE, SELF_SOURCED
  name: text('name').notNull(),
  defaultOriginType: text('default_origin_type').notNull(), // 'DIGITAL_MARKETING', 'MARKETING_SELF_SOURCED', 'OTHER'
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pipelineStages = pgTable('pipeline_stages', {
  id: text('id').primaryKey(), // 'LEAD', 'PELUANG', 'PENAWARAN', 'NEGOSIASI'
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  stageOrder: integer('stage_order').notNull(), // 1, 2, 3, 4
  description: text('description'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ==========================================
// 4. LEADS & ASSIGNMENT AUDIT
// ==========================================

export const leadSequences = pgTable('lead_sequences', {
  id: text('id').primaryKey(), // 'LEAD_YYYY' (e.g. 'LEAD_2026')
  lastNumber: integer('last_number').default(0).notNull(),
});

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadNumber: text('lead_number'), // HG-YYYY-XXXXXX
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => leadSources.id),
    originType: text('origin_type').notNull(), // 'DIGITAL_MARKETING', 'MARKETING_SELF_SOURCED', 'OTHER'
    initialOwnerId: uuid('initial_owner_id').references(() => users.id), // Preserves first marketer handling the lead
    assignedTo: uuid('assigned_to').references(() => users.id),
    closingOwnerId: uuid('closing_owner_id').references(() => users.id), // Synced authoritative closing owner from valid booking
    closingAttributionStatus: text('closing_attribution_status').default('UNATTRIBUTED').notNull(), // 'UNATTRIBUTED', 'DIRECT', 'CORRECTED', 'SPECIAL_PENDING', 'SPECIAL_APPROVED', 'SPECIAL_REJECTED'
    attributionNotes: text('attribution_notes'),
    registeredName: text('registered_name'), // Name used during inquiry/booking if distinct from customer.contactName
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    stage: text('stage').default('LEAD').notNull(), // 'LEAD', 'PELUANG', 'PENAWARAN', 'NEGOSIASI', 'BOOKING', 'CLOSED_WON', 'CLOSED_LOST', 'NURTURE'
    isProspect: boolean('is_prospect').default(false).notNull(),
    priority: text('priority').default('MEDIUM').notNull(), // 'LOW', 'MEDIUM', 'HIGH', 'URGENT'
    needDescription: text('need_description'),
    budget: numeric('budget', { precision: 15, scale: 2 }),
    serviceDate: date('service_date'),
    serviceEndDate: date('service_end_date'),
    locationOrigin: text('location_origin'),
    locationDestination: text('location_destination'),
    passengerCount: integer('passenger_count'),
    lostReason: text('lost_reason'),
    firstResponseAt: timestamp('first_response_at', { withTimezone: true }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    isDemo: boolean('is_demo').default(false).notNull(),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_leads_lead_number').on(table.leadNumber).where(sql`${table.leadNumber} IS NOT NULL`),
    index('idx_leads_customer_id').on(table.customerId),
    index('idx_leads_initial_owner').on(table.initialOwnerId),
    index('idx_leads_assigned_to').on(table.assignedTo),
    index('idx_leads_closing_owner').on(table.closingOwnerId),
    index('idx_leads_stage').on(table.stage),
    index('idx_leads_origin_type').on(table.originType),
    index('idx_leads_deleted_created').on(table.isDeleted, table.createdAt),
    index('idx_leads_assigned_deleted').on(table.assignedTo, table.isDeleted),
    index('idx_leads_sla_pending').on(table.isDeleted, table.stage, table.firstResponseAt),
    index('idx_leads_number_trgm').using('gin', table.leadNumber.op('gin_trgm_ops')),
    index('idx_leads_registered_name_trgm').using('gin', table.registeredName.op('gin_trgm_ops')),
    check(
      'chk_leads_origin_type',
      sql`${table.originType} IN ('DIGITAL_MARKETING', 'MARKETING_SELF_SOURCED', 'OTHER')`
    ),
  ]
);

export const leadRelations = pgTable(
  'lead_relations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    relatedLeadId: uuid('related_lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    relationType: text('relation_type').default('MANUAL_LINK').notNull(), // 'SAME_CUSTOMER', 'SAME_CUSTOMER_NAME', 'SAME_COMPANY', 'SHARED_OPPORTUNITY', 'MANUAL_LINK', 'OTHER'
    status: text('status').default('CONFIRMED').notNull(), // 'SUGGESTED', 'CONFIRMED', 'REJECTED'
    reason: text('reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    confirmedBy: uuid('confirmed_by').references(() => users.id),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_lead_relations_pair').on(table.leadId, table.relatedLeadId),
    index('idx_lead_relations_lead_id').on(table.leadId),
    index('idx_lead_relations_related_lead_id').on(table.relatedLeadId),
    check('chk_lead_relations_order', sql`${table.leadId} < ${table.relatedLeadId}`),
  ]
);

export const leadReassignments = pgTable(
  'lead_reassignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    previousAssigneeId: uuid('previous_assignee_id').references(() => users.id),
    newAssigneeId: uuid('new_assignee_id')
      .notNull()
      .references(() => users.id),
    changedBy: uuid('changed_by')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_reassignments_lead_id').on(table.leadId)]
);

// ==========================================
// 5. FOLLOW-UP
// ==========================================

export const followUps = pgTable(
  'follow_ups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    activityType: text('activity_type').notNull(), // 'WHATSAPP', 'PHONE_CALL', 'EMAIL', 'MEETING', 'QUOTATION', 'FOLLOW_UP', 'OTHER'
    note: text('note').notNull(),
    nextAction: text('next_action'),
    dueDate: timestamp('due_date', { withTimezone: true }),
    result: text('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_followups_lead_id').on(table.leadId),
    index('idx_followups_due_date').on(table.dueDate),
    index('idx_followups_lead_created').on(table.leadId, table.createdAt),
    index('idx_followups_user_due').on(table.userId, table.dueDate),
  ]
);

// ==========================================
// 6. BOOKING TRANSACTIONS & SEQUENCES
// ==========================================

export const bookingSequences = pgTable('booking_sequences', {
  year: integer('year').primaryKey(),
  lastNumber: integer('last_number').default(0).notNull(),
});

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingNumber: text('booking_number').notNull().unique(), // BK-YYYY-XXXXXX
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    bookingDate: date('booking_date').notNull(),
    serviceDate: date('service_date').notNull(),
    serviceEndDate: date('service_end_date'),
    registeredName: text('registered_name'), // Name recorded on booking/registration documents
    closingOwnerId: uuid('closing_owner_id').references(() => users.id), // Single primary closing attribution owner
    coContributorId: uuid('co_contributor_id').references(() => users.id), // Optional supporting marketer approved by Supervisor/Admin
    closingAttributionStatus: text('closing_attribution_status').default('DIRECT').notNull(), // 'DIRECT', 'CORRECTED', 'SPECIAL_PENDING', 'SPECIAL_APPROVED', 'SPECIAL_REJECTED'
    attributionNotes: text('attribution_notes'),
    attributionRequestedBy: uuid('attribution_requested_by').references(() => users.id),
    attributionApprovedBy: uuid('attribution_approved_by').references(() => users.id),
    attributionApprovedAt: timestamp('attribution_approved_at', { withTimezone: true }),
    bookedValue: numeric('booked_value', { precision: 15, scale: 2 }).notNull(), // >= 0
    status: text('status').default('CONFIRMED').notNull(), // 'CONFIRMED', 'COMPLETED', 'CANCELLED'
    cancellationReason: text('cancellation_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    invoiceNumber: text('invoice_number'),
    invoiceDate: date('invoice_date'),
    invoiceStatus: text('invoice_status'), // 'UNPAID', 'PARTIAL', 'PAID'
    suratJalanNumber: text('surat_jalan_number'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    isDemo: boolean('is_demo').default(false).notNull(),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bookings_customer_id').on(table.customerId),
    index('idx_bookings_lead_id').on(table.leadId),
    index('idx_bookings_closing_owner').on(table.closingOwnerId),
    index('idx_bookings_attribution_status').on(table.closingAttributionStatus),
    index('idx_bookings_status').on(table.status),
    index('idx_bookings_deleted_date').on(table.isDeleted, table.bookingDate),
    index('idx_bookings_lead_valid').on(table.leadId, table.isDeleted, table.status),
    index('idx_bookings_customer_valid').on(table.customerId, table.isDeleted, table.status),
    index('idx_bookings_number_trgm').using('gin', table.bookingNumber.op('gin_trgm_ops')),
    check('chk_booked_value_non_negative', sql`${table.bookedValue} >= 0`),
  ]
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id),
    amount: numeric('amount', { precision: 15, scale: 2 }).notNull(),
    paymentDate: date('payment_date').notNull(),
    paymentMethod: text('payment_method').notNull(), // 'BANK_TRANSFER', 'GIRO', 'CASH', 'OTHER'
    referenceNumber: text('reference_number'),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_payments_booking_id').on(table.bookingId)]
);

// ==========================================
// 7. CUSTOMER SERVICE TICKETS & SEQUENCES
// ==========================================

export const csTicketSequences = pgTable('cs_ticket_sequences', {
  year: integer('year').primaryKey(),
  lastNumber: integer('last_number').default(0).notNull(),
});

export const csTickets = pgTable(
  'cs_tickets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ticketNumber: text('ticket_number').notNull().unique(), // CS-YYYY-XXXXXX
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    category: text('category').notNull(), // 'COMPLAINT', 'LOST_ITEM', 'SCHEDULE_INQUIRY', 'GENERAL'
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    status: text('status').default('NEW').notNull(), // 'NEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'
    priority: text('priority').default('MEDIUM').notNull(), // 'LOW', 'MEDIUM', 'HIGH', 'URGENT'
    assignedTo: uuid('assigned_to').references(() => users.id),
    resolution: text('resolution'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    isDeleted: boolean('is_deleted').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_cs_customer_id').on(table.customerId),
    index('idx_cs_status').on(table.status),
    index('idx_cs_deleted_created').on(table.isDeleted, table.createdAt),
    index('idx_cs_customer_deleted').on(table.customerId, table.isDeleted),
    index('idx_cs_number_trgm').using('gin', table.ticketNumber.op('gin_trgm_ops')),
    index('idx_cs_subject_trgm').using('gin', table.subject.op('gin_trgm_ops')),
  ]
);

// ==========================================
// 8. AUDIT LOG (Immutable)
// ==========================================

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(), // 'CREATE_LEAD', 'UPDATE_STAGE', 'REASSIGN_LEAD', 'CREATE_BOOKING', 'VOID_BOOKING', 'OVERRIDE_LEAD_ATTRIBUTION', etc.
    entity: text('entity').notNull(), // 'leads', 'customers', 'bookings', 'users', 'cs_tickets'
    entityId: text('entity_id').notNull(),
    oldValue: jsonb('old_value'),
    newValue: jsonb('new_value'),
    ipAddress: text('ip_address'),
    timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_entity').on(table.entity, table.entityId),
    index('idx_audit_timestamp').on(table.timestamp),
    index('idx_audit_user_timestamp').on(table.userId, table.timestamp),
    index('idx_audit_action_timestamp').on(table.action, table.timestamp),
  ]
);

// ==========================================
// 9. PER-ACCOUNT NOTIFICATIONS
// ==========================================

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    isRead: boolean('is_read').default(false).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user_read_created').on(table.userId, table.isRead, table.createdAt),
  ]
);

// ==========================================
// 10. CROSS-ROLE TEAM CHAT & ATTACHMENTS
// ==========================================

export const teamChatMessages = pgTable(
  'team_chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelRole: text('channel_role').notNull(), // 'ALL' | RoleId | 'DM:<minUserId>:<maxUserId>'
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    recipientId: uuid('recipient_id').references(() => users.id), // Non-null only for 1-on-1 direct account chats
    senderRoleId: text('sender_role_id').notNull(),
    content: text('content').default('').notNull(),
    replyToId: uuid('reply_to_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_team_chat_channel_created').on(table.channelRole, table.createdAt),
    index('idx_team_chat_sender').on(table.senderId),
    index('idx_team_chat_recipient').on(table.recipientId, table.createdAt),
  ]
);

export const teamChatAttachments = pgTable(
  'team_chat_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => teamChatMessages.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    isImage: boolean('is_image').default(false).notNull(),
    dataBase64: text('data_base64').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_team_chat_attachments_message').on(table.messageId)]
);

export const teamChatReads = pgTable(
  'team_chat_reads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelRole: text('channel_role').notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_team_chat_reads_user_channel').on(table.userId, table.channelRole)]
);

// ==========================================
// RELATIONS
// ==========================================

export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
  assignedLeads: many(leads, { relationName: 'assignedLeads' }),
  createdLeads: many(leads, { relationName: 'createdLeads' }),
  followUps: many(followUps),
  bookings: many(bookings),
  auditLogs: many(auditLogs),
  notifications: many(notifications),
}));

export const customersRelations = relations(customers, ({ many }) => ({
  leads: many(leads),
  bookings: many(bookings),
  csTickets: many(csTickets),
}));

export const servicesRelations = relations(services, ({ many }) => ({
  leads: many(leads),
  bookings: many(bookings),
  csTickets: many(csTickets),
}));

export const leadSourcesRelations = relations(leadSources, ({ many }) => ({
  leads: many(leads),
}));

export const leadsRelations = relations(leads, ({ one, many }) => ({
  customer: one(customers, {
    fields: [leads.customerId],
    references: [customers.id],
  }),
  service: one(services, {
    fields: [leads.serviceId],
    references: [services.id],
  }),
  source: one(leadSources, {
    fields: [leads.sourceId],
    references: [leadSources.id],
  }),
  assignee: one(users, {
    fields: [leads.assignedTo],
    references: [users.id],
    relationName: 'assignedLeads',
  }),
  initialOwner: one(users, {
    fields: [leads.initialOwnerId],
    references: [users.id],
    relationName: 'initialOwnedLeads',
  }),
  closingOwner: one(users, {
    fields: [leads.closingOwnerId],
    references: [users.id],
    relationName: 'closingOwnedLeads',
  }),
  creator: one(users, {
    fields: [leads.createdBy],
    references: [users.id],
    relationName: 'createdLeads',
  }),
  followUps: many(followUps),
  bookings: many(bookings),
  reassignments: many(leadReassignments),
}));

export const leadRelationsRelations = relations(leadRelations, ({ one }) => ({
  lead: one(leads, {
    fields: [leadRelations.leadId],
    references: [leads.id],
  }),
  relatedLead: one(leads, {
    fields: [leadRelations.relatedLeadId],
    references: [leads.id],
  }),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  lead: one(leads, {
    fields: [bookings.leadId],
    references: [leads.id],
  }),
  customer: one(customers, {
    fields: [bookings.customerId],
    references: [customers.id],
  }),
  service: one(services, {
    fields: [bookings.serviceId],
    references: [services.id],
  }),
  closingOwner: one(users, {
    fields: [bookings.closingOwnerId],
    references: [users.id],
    relationName: 'bookingClosingOwner',
  }),
  coContributor: one(users, {
    fields: [bookings.coContributorId],
    references: [users.id],
    relationName: 'bookingCoContributor',
  }),
  creator: one(users, {
    fields: [bookings.createdBy],
    references: [users.id],
  }),
  payments: many(payments),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));
