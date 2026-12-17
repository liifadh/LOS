// src/types.ts

export type RoleId = 
  | 'MASTER_ADMIN'
  | 'MANAGEMENT'
  | 'SUPERVISOR'
  | 'ADMIN_LEADS'
  | 'MARKETING'
  | 'CUSTOMER_SERVICE';

export interface SocialLinks {
  instagram?: string;
  linkedin?: string;
  twitter?: string;
  whatsapp?: string;
}

export interface AuthProfile {
  id: string;
  nik: string;
  email?: string | null;
  name: string;
  avatarUrl?: string | null;
  roleId: RoleId;
  roleName: string;
  permissions: string[];
  isActive: boolean;
}

export interface UserProfileData {
  id: string;
  nik: string;
  email?: string | null;
  name: string;
  username: string | null;
  phone: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  bio: string | null;
  jobTitle: string | null;
  department: string | null;
  location: string | null;
  website: string | null;
  dateOfBirth: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY' | null;
  socialLinks: SocialLinks;
  roleId: RoleId;
  roleName: string;
  roleDescription: string | null;
  permissionsCount: number;
  hasPassword: boolean;
  hasGoogleLinked: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MasterService {
  id: string;
  code: string;
  name: string;
  category: 'SALES' | 'NON_SALES_CS' | 'SPECIAL';
  isActive: boolean;
}

export interface MasterLeadSource {
  id: string;
  code: string;
  name: string;
  defaultOriginType: 'DIGITAL_MARKETING' | 'MARKETING_SELF_SOURCED' | 'OTHER';
  isActive: boolean;
}

export interface MasterPipelineStage {
  id: string;
  code: 'LEAD' | 'PELUANG' | 'PENAWARAN' | 'NEGOSIASI';
  name: string;
  stageOrder: number;
  description: string;
  isActive: boolean;
}

export interface MasterUser {
  id: string;
  nik: string;
  name: string;
  email?: string | null;
  roleId: RoleId;
  phone?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  isActive: boolean;
  createdAt?: string;
}

export interface PendingUser {
  id: string;
  nik: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  registrationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  isActive: boolean;
  createdAt: string;
}

// Dashboard DTO types
export interface MarketingPerformanceItem {
  id: string;
  name: string;
  jobTitle?: string | null;
  department?: string | null;
  totalLeads: number;
  activeLeads: number;
  totalClosing: number;
  conversionRate: number;
  totalRevenue: number;
  averageDealValue: number;
}

export interface ManagementDashboardData {
  totalLeads: number;
  activeLeads: number;
  prospects: number;
  closedWon: number;
  totalClosedTransactions?: number;
  conversionRate: number;
  totalBookedValue: number;
  averageDealValue?: number;
  pendingAttributionCount?: number;
  marketingPerformance?: MarketingPerformanceItem[];
  newCustomers: number;
  repeatCustomers: number;
  pipelineSummary: Array<{
    code: string;
    name: string;
    stageOrder: number;
    count: number;
  }>;
  sourceSummary: Array<{
    sourceId?: string;
    sourceCode?: string;
    source_name: string;
    count: number;
  }>;
  operationalOversight?: {
    unassignedLeads: number;
    slaMonitoring: {
      ok: number;
      warning: number;
      breached: number;
    };
    followUpDueToday: number;
    followUpOverdue: number;
    teamWorkload: Array<{
      id: string;
      name: string;
      jobTitle?: string | null;
      department?: string | null;
      activeLeads: number;
      closedWon: number;
      overdueFollowUps: number;
    }>;
  };
}

export interface MarketingDashboardData {
  myAssignedLeads: number;
  myActiveLeads: number;
  myClosedWon: number;
  myBookedValue: number;
  myAverageDealValue?: number;
  conversionRate: number;
  followUpDueToday: number;
  followUpOverdue: number;
  pipelineSummary: Array<{
    code: string;
    name: string;
    stageOrder: number;
    count: number;
  }>;
  personalSelfSourced?: {
    totalLeads: number;
    activeLeads: number;
    closedWon: number;
    bookedValue: number;
    averageDealValue: number;
    conversionRate: number;
  };
}

export interface AdminLeadsDashboardData {
  totalLeads: number;
  unassignedLeads: number;
  assignedLeads: number;
  slaMonitoring: {
    ok: number;
    warning: number;
    breached: number;
  };
  recentUnassigned: Array<{
    id: string;
    leadNumber?: string | null;
    customerId: string;
    needDescription: string;
    createdAt: string;
    customerName: string;
    customerCompany?: string;
    customerWhatsapp: string;
    serviceName: string;
  }>;
}

export interface CSDashboardData {
  totalTickets: number;
  newTickets: number;
  assignedTickets: number;
  inProgressTickets: number;
  resolvedTickets: number;
  closedTickets: number;
  categorySummary: Array<{
    category: string;
    count: number;
  }>;
  recentTickets: Array<{
    id: string;
    ticketNumber: string;
    category: string;
    subject: string;
    status: string;
    priority: string;
    createdAt: string;
    customerName: string;
    customerCompany?: string;
    serviceName: string;
  }>;
}

export interface DashboardResponse {
  role: RoleId;
  data: ManagementDashboardData | MarketingDashboardData | AdminLeadsDashboardData | CSDashboardData;
}

// ==========================================
// LEAD MANAGEMENT TYPES (PHASE 5E)
// ==========================================

export type PipelineStageCode = 'LEAD' | 'PELUANG' | 'PENAWARAN' | 'NEGOSIASI';
export type OriginTypeCode = 'DIGITAL_MARKETING' | 'MARKETING_SELF_SOURCED' | 'OTHER';
export type PriorityCode = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type SLAStatusCode = 'ON_TIME' | 'DUE_SOON' | 'OVERDUE';

export interface LeadCustomerInfo {
  id: string;
  contactName: string;
  companyName?: string | null;
  phone?: string | null;
  whatsapp: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  customerType?: 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT';
  industry?: string | null;
  notes?: string | null;
}

export type ClosingAttributionStatusCode =
  | 'UNATTRIBUTED'
  | 'DIRECT'
  | 'CORRECTED'
  | 'SPECIAL_PENDING'
  | 'SPECIAL_APPROVED'
  | 'SPECIAL_REJECTED';

export type LeadRelationTypeCode =
  | 'SAME_CUSTOMER'
  | 'SAME_CUSTOMER_NAME'
  | 'SAME_COMPANY'
  | 'SHARED_OPPORTUNITY'
  | 'MANUAL_LINK'
  | 'OTHER';

export interface RelatedLeadSummary {
  relationId?: string;
  relationType?: LeadRelationTypeCode | string;
  relationStatus?: 'SUGGESTED' | 'CONFIRMED' | 'REJECTED' | string;
  relationReason?: string | null;
  linkedAt?: string;
  confirmedByName?: string | null;
  matchReason?: string;
  id: string;
  leadNumber: string | null;
  customerId: string;
  stage: PipelineStageCode;
  registeredName?: string | null;
  assignedTo: string | null;
  closingOwnerId?: string | null;
  createdAt: string;
  customerName: string;
  customerCompany?: string | null;
  customerWhatsapp?: string | null;
  serviceName: string;
  assigneeName?: string | null;
  closingOwnerName?: string | null;
  isClosedWon: boolean;
  bookedValue: number;
  bookingNumber?: string | null;
}

export interface LeadListItem {
  id: string;
  leadNumber?: string | null;
  customerId: string;
  serviceId: string;
  sourceId: string;
  originType: OriginTypeCode;
  initialOwnerId?: string | null;
  assignedTo: string | null;
  closingOwnerId?: string | null;
  closingAttributionStatus?: ClosingAttributionStatusCode | string;
  attributionNotes?: string | null;
  registeredName?: string | null;
  createdBy: string;
  stage: PipelineStageCode;
  priority: PriorityCode;
  needDescription: string | null;
  budget: string | null;
  serviceDate: string | null;
  firstResponseAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerCompany: string | null;
  customerWhatsapp: string;
  customerEmail: string | null;
  serviceCode: string;
  serviceName: string;
  sourceCode: string;
  sourceName: string;
  initialOwnerName?: string | null;
  assigneeName: string | null;
  closingOwnerName?: string | null;
  creatorName: string | null;
  isClosedWon: boolean;
  closedWon: boolean;
  closingStatus: string;
  bookedValue: number;
  validBookingCount: number;
  primaryTransactionId?: string | null;
  primaryBookingNumber?: string | null;
  relatedLeadIds?: string[];
  ageMinutes: number;
  ageHours: number;
  slaStatus: SLAStatusCode;
  customer: LeadCustomerInfo;
}

export interface LeadFollowUp {
  id: string;
  leadId: string;
  userId: string;
  activityType: 'WHATSAPP' | 'CALL' | 'EMAIL' | 'MEETING' | 'QUOTATION' | 'VISIT' | 'OTHER';
  note: string;
  nextAction: string | null;
  dueDate: string | null;
  result: string | null;
  createdAt: string;
  authorName: string;
}

export interface LeadBooking {
  id: string;
  bookingNumber: string;
  bookedValue: string | number;
  bookingDate: string;
  serviceDate: string;
  registeredName?: string | null;
  closingOwnerId?: string | null;
  closingOwnerName?: string | null;
  coContributorId?: string | null;
  coContributorName?: string | null;
  closingAttributionStatus?: ClosingAttributionStatusCode | string;
  attributionNotes?: string | null;
  status: 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  cancellationReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  createdAt: string;
}

export interface LeadReassignment {
  id: string;
  leadId: string;
  previousAssigneeId: string | null;
  newAssigneeId: string;
  changedBy: string;
  reason: string;
  createdAt: string;
  previousAssigneeName: string | null;
  newAssigneeName: string;
  changedByName: string;
}

export interface LeadDetail extends LeadListItem {
  service: MasterService;
  source: MasterLeadSource;
  assignee: { id: string; name: string; email?: string | null } | null;
  initialOwner?: { id: string; name: string; email?: string | null } | null;
  closingOwner?: { id: string; name: string; email?: string | null } | null;
  creator: { id: string; name: string; email?: string | null } | null;
  relatedLeads?: RelatedLeadSummary[];
  relationCandidates?: RelatedLeadSummary[];
  followUps: LeadFollowUp[];
  bookings: LeadBooking[];
  reassignments: LeadReassignment[];
  auditTimeline?: EntityAuditEvent[];
}

// ==========================================
// CUSTOMER INTELLIGENCE TYPES (PHASE 5F)
// ==========================================

export interface CustomerListItem {
  id: string;
  contactName: string;
  companyName: string | null;
  phone: string | null;
  whatsapp: string;
  email: string | null;
  address: string | null;
  city: string | null;
  customerType: 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT';
  industry: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  leadCount?: number;
  bookingCount?: number;
  bookedValue?: number | string;
  classification?: 'NEW' | 'REPEAT' | 'PROSPECT' | 'NON_SALES';
  latestActivity: string;
}

export interface CustomerDetailLeadItem {
  id: string;
  lead_number?: string | null;
  leadNumber?: string | null;
  service_id: string;
  source_id: string;
  origin_type: OriginTypeCode;
  initial_owner_id?: string | null;
  initial_owner_name?: string | null;
  assigned_to?: string | null;
  closing_owner_id?: string | null;
  closing_owner_name?: string | null;
  closing_attribution_status?: string | null;
  registered_name?: string | null;
  related_lead_count?: number;
  stage: PipelineStageCode;
  priority: PriorityCode;
  need_description?: string | null;
  budget?: string | null;
  created_at: string;
  assigned_at?: string | null;
  service_name: string;
  service_code: string;
  source_name: string;
  source_code: string;
  assigned_to_name?: string | null;
  is_closed_won?: boolean;
  closing_status?: 'CLOSED_WON' | 'IN_PROGRESS';
}

export interface CustomerDetailBookingItem {
  id: string;
  booking_number: string;
  lead_id: string;
  service_id: string;
  booking_date: string;
  service_date: string;
  registered_name?: string | null;
  closing_owner_id?: string | null;
  closing_owner_name?: string | null;
  co_contributor_id?: string | null;
  co_contributor_name?: string | null;
  closing_attribution_status?: string | null;
  booked_value: string | number;
  status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  created_at: string;
  service_name: string;
}

export interface CustomerDetailFollowUpItem {
  id: string;
  lead_id: string;
  user_id: string;
  activity_type: string;
  note: string;
  next_action?: string | null;
  due_date?: string | null;
  result?: string | null;
  created_at: string;
  author_name: string;
}

export interface CustomerDetailCSTicketItem {
  id: string;
  ticket_number: string;
  service_id: string;
  category: string;
  subject: string;
  status: string;
  priority: string;
  created_at: string;
  service_name: string;
}

export interface CustomerDetail {
  id: string;
  contact_name: string;
  contactName?: string;
  company_name?: string | null;
  companyName?: string | null;
  phone?: string | null;
  whatsapp: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  customer_type: 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT';
  customerType?: 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT';
  industry?: string | null;
  notes?: string | null;
  classification?: 'NEW' | 'REPEAT' | 'PROSPECT' | 'NON_SALES' | null;
  totalPaymentsCollected?: number;
  created_at: string;
  createdAt?: string;
  updated_at: string;
  updatedAt?: string;
  leads?: CustomerDetailLeadItem[];
  bookings?: CustomerDetailBookingItem[];
  followUps?: CustomerDetailFollowUpItem[];
  csTickets?: CustomerDetailCSTicketItem[];
  auditTimeline?: EntityAuditEvent[];
}

// ==========================================
// BOOKING & TRANSACTION TYPES (PHASE 5G)
// ==========================================

export interface BookingListItem {
  id: string;
  bookingNumber: string;
  leadId: string;
  leadNumber?: string | null;
  customerId: string;
  serviceId: string;
  bookingDate: string;
  serviceDate: string;
  serviceEndDate: string | null;
  registeredName?: string | null;
  closingOwnerId?: string | null;
  closingOwnerName?: string | null;
  coContributorId?: string | null;
  coContributorName?: string | null;
  closingAttributionStatus?: ClosingAttributionStatusCode | string;
  attributionNotes?: string | null;
  attributionRequestedBy?: string | null;
  attributionRequestedByName?: string | null;
  attributionApprovedBy?: string | null;
  attributionApprovedByName?: string | null;
  attributionApprovedAt?: string | null;
  bookedValue: number;
  status: 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  cancellationReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  invoiceStatus: string | null;
  suratJalanNumber: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerCompany: string | null;
  customerWhatsapp: string;
  serviceCode: string;
  serviceName: string;
  originType: OriginTypeCode;
  initialOwnerId?: string | null;
  initialOwnerName?: string | null;
  assignedTo: string | null;
  assigneeName: string | null;
  creatorName: string | null;
  cancellerName: string | null;
  classification: 'NEW' | 'REPEAT';
  customerClassification: 'NEW' | 'REPEAT';
  isValid: boolean;
  priorValidBookings?: number;
}

export interface BookingPaymentItem {
  id: string;
  bookingId: string;
  amount: string | number;
  paymentDate: string;
  paymentMethod: 'BANK_TRANSFER' | 'GIRO' | 'CASH' | 'OTHER' | string;
  referenceNumber: string | null;
  notes: string | null;
  createdBy?: string;
  creatorName?: string | null;
  createdAt: string;
}

export interface BookingDetail extends BookingListItem {
  customerEmail: string | null;
  leadStage: PipelineStageCode;
  needDescription: string | null;
  isDeleted?: boolean;
  payments: BookingPaymentItem[];
  totalPaymentsCollected: number;
  auditTimeline?: EntityAuditEvent[];
}

export interface CreateBookingPayload {
  leadId: string;
  bookingDate?: string;
  serviceDate: string;
  serviceEndDate?: string | null;
  registeredName?: string | null;
  closingOwnerId?: string | null;
  coContributorId?: string | null;
  attributionNotes?: string | null;
  bookedValue: number | string;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  invoiceStatus?: string | null;
  suratJalanNumber?: string | null;
  notes?: string | null;
}

// ==========================================
// CUSTOMER SERVICE TYPES (PHASE 5H)
// ==========================================

export type CSTicketStatus = 'NEW' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type CSTicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type CSTicketCategory = 'KOMPLAIN' | 'KEHILANGAN' | 'INFORMASI' | 'JADWAL' | 'LAINNYA';

export interface CSTicketListItem {
  id: string;
  ticketNumber: string;
  customerId: string;
  serviceId: string;
  category: string;
  subject: string;
  description: string;
  status: CSTicketStatus;
  priority: CSTicketPriority;
  assignedTo: string | null;
  assignedToName: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  createdBy: string;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerCompany: string | null;
  customerWhatsapp: string;
  customerPhone?: string | null;
  serviceName: string;
  serviceCode: string;
}

export interface CSTicketDetail extends CSTicketListItem {
  customerEmail?: string | null;
  customerAddress?: string | null;
  customerCity?: string | null;
  customerType?: 'INDIVIDUAL' | 'CORPORATE' | 'GOVERNMENT' | 'EDUCATION' | 'AGENT';
  timeline?: Array<{
    id: string;
    action: string;
    createdAt: string;
    userName?: string;
    details?: string;
  }>;
}

export interface CreateCSTicketPayload {
  customerId: string;
  serviceId: string;
  category: string;
  subject: string;
  description: string;
  priority?: CSTicketPriority;
  assignedTo?: string | null;
}

export interface UserNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  entityType: 'leads' | 'bookings' | 'cs_tickets' | 'users' | 'profile' | 'customers' | string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface EntityAuditEvent {
  id: string;
  action: string;
  entity?: string;
  oldValue?: Record<string, any> | null;
  newValue?: Record<string, any> | null;
  createdAt: string;
  userName?: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  actorName: string;
  actorEmail: string | null;
  actorRoleId: string | null;
  action: string;
  entity: string;
  entityId: string;
  entityLabel: string;
  entitySublabel: string | null;
  targetEntityType: string | null;
  targetEntityId: string | null;
  oldValue: Record<string, any> | null;
  newValue: Record<string, any> | null;
  timestamp: string;
}

export interface MarketingPerformanceMarketerRow {
  id: string;
  name: string;
  jobTitle: string | null;
  department: string | null;
  leads: number;
  closing: number;
  nominal: number;
  cr: number;
  nilaiPerLead: number;
  score: number;
}

export interface MarketingPerformanceMonthTrendItem {
  monthKey: string;
  label: string;
  fullLabel: string;
  leads: number;
  closing: number;
  nominal: number;
  conversionRate: number;
  isCurrentMonth: boolean;
}

export interface MarketingPerformanceMonthlyBreakdown extends MarketingPerformanceMonthTrendItem {
  cr: number;
  ranked: MarketingPerformanceMarketerRow[];
  smallSample: MarketingPerformanceMarketerRow[];
}

export interface MarketAnalysisItem {
  key: string;
  label: string;
  leads: number;
  pct: number;
  closing: number;
  cr: number;
}

export interface MarketingPerformanceReport {
  generatedAt: string;
  filters: {
    serviceId: string;
    selectedService: { id: string; code: string; name: string; category: string } | null;
    teamDivisionLabel: string | null;
    period: 'all' | 'year' | '3m' | '6m' | 'custom';
    year: string;
    effectiveYearForPeriod: string;
    startDate: string | null;
    endDate: string | null;
    periodDescription: string;
    availableServices: Array<{ id: string; code: string; name: string; category: string }>;
    serviceSummaries: Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      leads: number;
      closing: number;
      nominal: number;
      cr: number;
    }>;
    availableYears: number[];
  };
  thresholds: {
    periodMinLeads: number;
    monthlyMinLeads: number;
  };
  summary: {
    totalLeads: number;
    totalClosing: number;
    totalNominal: number;
    conversionRate: number;
  };
  monthlyTrend: MarketingPerformanceMonthTrendItem[];
  insights: {
    topRanked: MarketingPerformanceMarketerRow | null;
    topNominalMarketer: MarketingPerformanceMarketerRow | null;
    bestCrMonth: MarketingPerformanceMonthTrendItem | null;
    bestCrHasMinSample: boolean;
    bestNominalMonth: MarketingPerformanceMonthTrendItem | null;
  };
  periodRanking: {
    periodDescription: string;
    totalLeadsAll: number;
    eligibleLeadsTotal: number;
    ranked: MarketingPerformanceMarketerRow[];
    smallSample: MarketingPerformanceMarketerRow[];
  };
  monthlyPerformance: MarketingPerformanceMonthlyBreakdown[];
  marketAnalysis: {
    totalAnalyzedLeads: number;
    leadsWithNeedDesc: number;
    leadsWithOrigin: number;
    leadsWithDestination: number;
    leadsWithServiceDate: number;
    services: MarketAnalysisItem[];
    fleetTypes: MarketAnalysisItem[];
    pickupLocations: MarketAnalysisItem[];
    destinations: MarketAnalysisItem[];
    durations: MarketAnalysisItem[];
    travelMonths: MarketAnalysisItem[];
    tripPurposes: MarketAnalysisItem[];
    customerTypes: MarketAnalysisItem[];
    leadSources: MarketAnalysisItem[];
    highlights: {
      topService: MarketAnalysisItem | null;
      topFleet: MarketAnalysisItem | null;
      topDestination: MarketAnalysisItem | null;
      topPickup: MarketAnalysisItem | null;
      topDuration: MarketAnalysisItem | null;
      topPurpose: MarketAnalysisItem | null;
      topCustomerType: MarketAnalysisItem | null;
      topTravelMonth: MarketAnalysisItem | null;
      topCrCustomerType: MarketAnalysisItem | null;
      topCrHasMinSample: boolean;
    };
  };
}

export type PersonalOriginScope = 'ALL' | 'ADMIN_LEADS' | 'SELF_SOURCED';

export interface PersonalOriginBucketMetrics {
  totalLeads: number;
  activeLeads: number;
  totalClosing: number;
  totalNominal: number;
  conversionRate: number;
  nilaiPerLead: number;
  averageDealValue: number;
}

export interface PersonalClosedDealItem {
  bookingId: string;
  bookingNumber: string;
  bookingDate: string;
  serviceDate: string;
  bookedValue: number;
  status: 'DRAFT' | 'CONFIRMED' | 'COMPLETED';
  leadId: string;
  leadNumber: string | null;
  originGroup: 'ADMIN_LEADS' | 'SELF_SOURCED';
  originType: OriginTypeCode;
  sourceName: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  customerId: string;
  customerName: string;
  customerCompany: string | null;
  registeredName: string | null;
  customerClassification: 'NEW' | 'REPEAT';
  allocatedByName: string | null;
  closingAttributionStatus: string | null;
}

export interface PersonalMarketingPerformanceMonthItem extends MarketingPerformanceMonthTrendItem {
  nilaiPerLead: number;
  adminLeads: number;
  adminClosing: number;
  adminNominal: number;
  selfLeads: number;
  selfClosing: number;
  selfNominal: number;
}

export interface PersonalMarketingPerformanceMonthlyRow extends PersonalMarketingPerformanceMonthItem {
  activeLeads: number;
  closedLeads: number;
  cr: number;
}

export interface PersonalMarketingPerformanceReport {
  generatedAt: string;
  owner: {
    id: string;
    name: string;
    jobTitle: string | null;
    department: string | null;
  };
  filters: {
    serviceId: string;
    originScope: PersonalOriginScope;
    selectedService: { id: string; code: string; name: string; category: string } | null;
    period: 'all' | 'year' | '3m' | '6m' | 'custom';
    year: string;
    effectiveYearForPeriod: string;
    startDate: string | null;
    endDate: string | null;
    periodDescription: string;
    availableServices: Array<{ id: string; code: string; name: string; category: string }>;
    serviceSummaries: Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      leads: number;
      closing: number;
      nominal: number;
      cr: number;
    }>;
    availableYears: number[];
  };
  summary: {
    totalLeads: number;
    activeLeads: number;
    totalClosing: number;
    totalNominal: number;
    conversionRate: number;
    nilaiPerLead: number;
    averageDealValue: number;
  };
  originComparison: {
    adminLeads: {
      summary: PersonalOriginBucketMetrics;
      period: PersonalOriginBucketMetrics;
    };
    selfSourced: {
      summary: PersonalOriginBucketMetrics;
      period: PersonalOriginBucketMetrics;
    };
  };
  periodSummary: {
    periodDescription: string;
    leads: number;
    activeLeads: number;
    closing: number;
    nominal: number;
    cr: number;
    nilaiPerLead: number;
    averageDealValue: number;
  };
  stageSummary: {
    LEAD: number;
    PELUANG: number;
    PENAWARAN: number;
    NEGOSIASI: number;
    CLOSED_WON: number;
  };
  monthlyTrend: PersonalMarketingPerformanceMonthItem[];
  insights: {
    bestCrMonth: PersonalMarketingPerformanceMonthItem | null;
    bestCrHasMinSample: boolean;
    bestNominalMonth: PersonalMarketingPerformanceMonthItem | null;
    bestService: {
      id: string;
      code: string;
      name: string;
      category: string;
      leads: number;
      closing: number;
      nominal: number;
      cr: number;
    } | null;
    totalServicesUsed: number;
  };
  monthlyPerformance: PersonalMarketingPerformanceMonthlyRow[];
  closedDeals: PersonalClosedDealItem[];
  marketAnalysis: MarketingPerformanceReport['marketAnalysis'];
}

export type ReportExportLeadStatus =
  | 'ALL'
  | 'ACTIVE'
  | 'LEAD'
  | 'PELUANG'
  | 'PENAWARAN'
  | 'NEGOSIASI'
  | 'CLOSED_WON'
  | 'CLOSED_LOST';

export type ReportExportDataset = 'summary' | 'leads' | 'bookings';

export interface ReportExportLeadRow {
  id: string;
  leadNumber: string;
  createdAt: string;
  customerName: string;
  customerCompany: string | null;
  registeredName: string | null;
  whatsapp: string | null;
  customerType: string;
  serviceCode: string;
  serviceName: string;
  sourceName: string;
  originType: string;
  originGroupLabel: string;
  assignedToName: string | null;
  initialOwnerName: string | null;
  effectiveStage: string;
  priority: string;
  slaStatus: 'ON_TIME' | 'DUE_SOON' | 'OVERDUE';
  budget: number | null;
  serviceDate: string | null;
  serviceEndDate: string | null;
  locationOrigin: string | null;
  locationDestination: string | null;
  passengerCount: number | null;
  bookedValue: number;
  bookingCount: number;
  followUpCount: number;
  lastFollowUpAt: string | null;
  firstResponseAt: string | null;
  lostReason: string | null;
}

export interface ReportExportBookingRow {
  bookingId: string;
  bookingNumber: string;
  leadNumber: string | null;
  originGroupLabel: string;
  customerName: string;
  customerCompany: string | null;
  registeredName: string | null;
  serviceCode: string;
  serviceName: string;
  bookingDate: string;
  serviceDate: string;
  serviceEndDate: string | null;
  closingOwnerName: string | null;
  coContributorName: string | null;
  closingAttributionStatus: string;
  status: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  invoiceStatus: string;
  suratJalanNumber: string | null;
  bookedValue: number;
  paidAmount: number;
  remainingAmount: number;
  customerClassification: 'NEW' | 'REPEAT';
}

export interface MarketingReportExportPayload {
  mode: 'GLOBAL' | 'PERSONAL';
  generatedAt: string;
  ownerName?: string;
  filters: {
    serviceLabel: string;
    serviceCode: string;
    periodDescription: string;
    originScope?: PersonalOriginScope;
    originScopeLabel?: string;
    leadStatus: ReportExportLeadStatus;
    leadStatusLabel: string;
  };
  summary: {
    totalLeads: number;
    activeLeads?: number;
    totalClosing: number;
    totalNominal: number;
    conversionRate: number;
    nilaiPerLead?: number;
    averageDealValue?: number;
    filteredLeadsCount: number;
    filteredBookingsCount: number;
    leadStatusBreakdown: {
      LEAD: number;
      PELUANG: number;
      PENAWARAN: number;
      NEGOSIASI: number;
      CLOSED_WON: number;
      CLOSED_LOST: number;
    };
  };
  monthlyTrend?: Array<{
    fullLabel: string;
    leads: number;
    closing: number;
    nominal: number;
    conversionRate: number;
    adminLeads?: number;
    adminClosing?: number;
    adminNominal?: number;
    selfLeads?: number;
    selfClosing?: number;
    selfNominal?: number;
  }>;
  marketerRanking?: Array<{
    rank: number | null;
    name: string;
    department: string | null;
    leads: number;
    closing: number;
    cr: number;
    nominal: number;
    nilaiPerLead: number;
    score: number;
    meetsThreshold: boolean;
  }>;
  originComparison?: {
    adminLeads: PersonalOriginBucketMetrics;
    selfSourced: PersonalOriginBucketMetrics;
  };
  leads: ReportExportLeadRow[];
  bookings: ReportExportBookingRow[];
}

// ==========================================
// CROSS-ROLE TEAM CHAT TYPES
// ==========================================

export type ChatChannelRole =
  | 'ALL'
  | 'MASTER_ADMIN'
  | 'MANAGEMENT'
  | 'SUPERVISOR'
  | 'ADMIN_LEADS'
  | 'MARKETING'
  | 'CUSTOMER_SERVICE';

export interface ChatAttachmentItem {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
}

export interface TeamChatMessage {
  id: string;
  channelRole: string;
  senderId: string;
  recipientId: string | null;
  senderNik: string;
  senderName: string;
  senderRoleId: string;
  senderAvatarUrl: string | null;
  content: string;
  replyTo: {
    id: string;
    senderName: string;
    senderRoleId: string;
    content: string;
    attachmentCount: number;
  } | null;
  attachments: ChatAttachmentItem[];
  createdAt: string;
}

export interface ChatChannelSummary {
  channelRole: ChatChannelRole;
  label: string;
  description: string;
  activeMembersCount: number;
  unreadCount: number;
  lastMessage: {
    id: string;
    senderName: string;
    senderRoleId: string;
    content: string;
    attachmentCount: number;
    createdAt: string;
  } | null;
}

export interface ChatDirectContact {
  userId: string;
  nik: string;
  name: string;
  roleId: string;
  department: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  threadKey: string;
  isOnline: boolean;
  unreadCount: number;
  lastMessage: {
    id: string;
    senderId: string;
    senderName: string;
    content: string;
    attachmentCount: number;
    createdAt: string;
  } | null;
}





