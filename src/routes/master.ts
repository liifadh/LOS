// src/routes/master.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { services, leadSources, pipelineStages, users, roles } from '../db/schema.ts';
import { eq, and, asc } from 'drizzle-orm';
import { requireAuth, hasPermission, requirePermission } from '../middleware/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { sortServices } from '../lib/labels.ts';

export const masterRouter = Router();

// Sales services codes
const SALES_SERVICE_CODES = ['CW', 'AJK', 'HRC', 'HILOG', 'HAM'];
// CS services codes
const CS_SERVICE_CODES = ['AKAP', 'HIBA_BANDARA', 'KOMPLAIN', 'KEHILANGAN'];

/**
 * GET /api/master/services
 * Role scope enforcement:
 * - Master Admin, Admin Leads, Management, Supervisor:
 *     can view all active services (including LAIN_LAIN).
 * - Marketing:
 *     can ONLY view active SALES services (CW, AJK, HRC, HILOG, HAM).
 *     LAIN_LAIN and NON_SALES_CS are strictly EXCLUDED.
 * - Customer Service:
 *     can ONLY view active NON_SALES_CS services (AKAP, HIBA_BANDARA, KOMPLAIN, KEHILANGAN).
 *     LAIN_LAIN and SALES services are strictly EXCLUDED.
 */
masterRouter.get('/api/master/services', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isMarketing = hasPermission(user, 'master:read_marketing') || user.roleId === 'MARKETING';
  const isCS = hasPermission(user, 'master:read_cs') || user.roleId === 'CUSTOMER_SERVICE';

  if (!canReadAll && !isMarketing && !isCS) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read master services',
      code: 'FORBIDDEN_MASTER_SERVICE_ACCESS',
    });
  }

  // Fetch from database
  const allServices = await db
    .select({
      id: services.id,
      code: services.code,
      name: services.name,
      category: services.category,
      isActive: services.isActive,
      createdAt: services.createdAt,
      updatedAt: services.updatedAt,
    })
    .from(services)
    .where(eq(services.isActive, true))
    .orderBy(asc(services.code));

  let filteredServices = allServices;

  if (!canReadAll) {
    if (isMarketing) {
      // Marketing can only see SALES category services
      filteredServices = allServices.filter(
        (s) => s.category === 'SALES' && SALES_SERVICE_CODES.includes(s.code)
      );
    } else if (isCS) {
      // Customer Service can only see NON_SALES_CS services
      filteredServices = allServices.filter(
        (s) => s.category === 'NON_SALES_CS' && CS_SERVICE_CODES.includes(s.code)
      );
    }
  }

  const orderedServices = sortServices(filteredServices);

  return res.json({
    data: orderedServices,
    count: orderedServices.length,
  });
});

/**
 * GET /api/master/lead-sources
 * Role scope enforcement:
 * - Master Admin, Management, Supervisor, Admin Leads:
 *     can view all active lead sources.
 * - Marketing:
 *     can view lead sources. (Default origin types are database-backed).
 * - Customer Service:
 *     CS does not handle lead sources -> 403 Forbidden.
 */
masterRouter.get('/api/master/lead-sources', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isMarketing = hasPermission(user, 'master:read_marketing') || user.roleId === 'MARKETING';

  if (!canReadAll && !isMarketing) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read lead sources',
      code: 'FORBIDDEN_LEAD_SOURCES_ACCESS',
    });
  }

  const sources = await db
    .select({
      id: leadSources.id,
      code: leadSources.code,
      name: leadSources.name,
      defaultOriginType: leadSources.defaultOriginType,
      isActive: leadSources.isActive,
      createdAt: leadSources.createdAt,
      updatedAt: leadSources.updatedAt,
    })
    .from(leadSources)
    .where(eq(leadSources.isActive, true))
    .orderBy(asc(leadSources.code));

  return res.json({
    data: sources,
    count: sources.length,
  });
});

/**
 * GET /api/master/pipeline-stages
 * Returns pipeline stages ordered by stage_order (1 to 4).
 * Stages: LEAD, PELUANG, PENAWARAN, NEGOSIASI.
 * Note: CLOSED_WON is NEVER in this master list because it is a derived transaction state.
 *
 * Allowed for:
 * - Master Admin, Management, Supervisor, Admin Leads, Marketing.
 * - CS does not handle sales pipeline -> 403 Forbidden.
 */
masterRouter.get('/api/master/pipeline-stages', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isMarketing = hasPermission(user, 'master:read_marketing') || user.roleId === 'MARKETING';

  if (!canReadAll && !isMarketing) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read pipeline stages',
      code: 'FORBIDDEN_PIPELINE_STAGES_ACCESS',
    });
  }

  const stages = await db
    .select({
      id: pipelineStages.id,
      code: pipelineStages.code,
      name: pipelineStages.name,
      stageOrder: pipelineStages.stageOrder,
      description: pipelineStages.description,
      isActive: pipelineStages.isActive,
      createdAt: pipelineStages.createdAt,
      updatedAt: pipelineStages.updatedAt,
    })
    .from(pipelineStages)
    .where(eq(pipelineStages.isActive, true))
    .orderBy(asc(pipelineStages.stageOrder));

  return res.json({
    data: stages,
    count: stages.length,
  });
});

/**
 * GET /api/master/users/marketing
 * Returns active Marketing users (is_active = true, role_id = 'MARKETING').
 * Accessible to Master Admin, Management, Supervisor, Admin Leads, and Marketing.
 */
masterRouter.get('/api/master/users/marketing', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isMarketing = hasPermission(user, 'master:read_marketing') || user.roleId === 'MARKETING';

  if (!canReadAll && !isMarketing) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read marketing users',
      code: 'FORBIDDEN_USERS_MARKETING_ACCESS',
    });
  }

  const marketingUsers = await db
    .select({
      id: users.id,
      nik: users.nik,
      name: users.name,
      email: users.email,
      roleId: users.roleId,
      phone: users.phone,
      jobTitle: users.jobTitle,
      department: users.department,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.roleId, 'MARKETING'), eq(users.isActive, true)))
    .orderBy(asc(users.name));

  return res.json({
    data: marketingUsers,
    count: marketingUsers.length,
  });
});

/**
 * GET /api/master/users/admin-leads
 * Returns active Admin Leads users (is_active = true, role_id = 'ADMIN_LEADS').
 * Accessible to Master Admin, Management, Supervisor, Admin Leads.
 */
masterRouter.get('/api/master/users/admin-leads', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');

  if (!canReadAll) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read admin leads users',
      code: 'FORBIDDEN_USERS_ADMIN_LEADS_ACCESS',
    });
  }

  const adminLeadsUsers = await db
    .select({
      id: users.id,
      nik: users.nik,
      name: users.name,
      email: users.email,
      roleId: users.roleId,
      phone: users.phone,
      jobTitle: users.jobTitle,
      department: users.department,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.roleId, 'ADMIN_LEADS'), eq(users.isActive, true)))
    .orderBy(asc(users.name));

  return res.json({
    data: adminLeadsUsers,
    count: adminLeadsUsers.length,
  });
});

/**
 * GET /api/master/users/customer-service
 * Returns active Customer Service users (is_active = true, role_id = 'CUSTOMER_SERVICE').
 * Accessible to Master Admin, Management, Supervisor, Admin Leads, Customer Service.
 */
masterRouter.get('/api/master/users/customer-service', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isCS = hasPermission(user, 'master:read_cs') || user.roleId === 'CUSTOMER_SERVICE';

  if (!canReadAll && !isCS) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read customer service users',
      code: 'FORBIDDEN_USERS_CS_ACCESS',
    });
  }

  const csUsers = await db
    .select({
      id: users.id,
      nik: users.nik,
      name: users.name,
      email: users.email,
      roleId: users.roleId,
      phone: users.phone,
      jobTitle: users.jobTitle,
      department: users.department,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.roleId, 'CUSTOMER_SERVICE'), eq(users.isActive, true)))
    .orderBy(asc(users.name));

  return res.json({
    data: csUsers,
    count: csUsers.length,
  });
});

/**
 * GET /api/master/users
 * Returns active users according to role permissions:
 * - Master Admin, Management, Supervisor, Admin Leads (master:read_all / system:admin): all active users
 * - Marketing (master:read_marketing): active marketing users only
 * - Customer Service (master:read_cs): active CS users only
 */
masterRouter.get('/api/master/users', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;

  const canReadAll = hasPermission(user, 'master:read_all') || hasPermission(user, 'system:admin');
  const isMarketing = hasPermission(user, 'master:read_marketing') || user.roleId === 'MARKETING';
  const isCS = hasPermission(user, 'master:read_cs') || user.roleId === 'CUSTOMER_SERVICE';

  if (!canReadAll && !isMarketing && !isCS) {
    return res.status(403).json({
      error: 'Forbidden: No permission to read active users',
      code: 'FORBIDDEN_USERS_ACCESS',
    });
  }

  const allActiveUsers = await db
    .select({
      id: users.id,
      nik: users.nik,
      name: users.name,
      email: users.email,
      roleId: users.roleId,
      phone: users.phone,
      jobTitle: users.jobTitle,
      department: users.department,
      isActive: users.isActive,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));

  let filteredUsers = allActiveUsers;

  if (!canReadAll) {
    if (isMarketing) {
      filteredUsers = allActiveUsers.filter((u) => u.roleId === 'MARKETING');
    } else if (isCS) {
      filteredUsers = allActiveUsers.filter((u) => u.roleId === 'CUSTOMER_SERVICE');
    }
  }

  return res.json({
    data: filteredUsers,
    count: filteredUsers.length,
  });
});

/**
 * POST /api/master/services (Master Admin mutation)
 * Requires `master:mutate` (Master Admin only).
 */
masterRouter.post(
  '/api/master/services',
  requireAuth,
  requirePermission('master:mutate'),
  async (req: Request, res: Response) => {
    const user = req.user!;
    const { code, name, category, isActive } = req.body;

    const rawCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    const rawName = typeof name === 'string' ? name.trim() : '';

    if (!rawCode || !rawName || !category) {
      return res.status(400).json({
        error: 'Missing required fields: code, name, category',
        code: 'MISSING_FIELDS',
      });
    }

    if (!/^[A-Z0-9_]{2,40}$/.test(rawCode)) {
      return res.status(400).json({
        error: 'Kode layanan harus 2-40 karakter huruf kapital, angka, atau garis bawah.',
        code: 'INVALID_SERVICE_CODE',
      });
    }

    if (rawName.length < 2 || rawName.length > 120) {
      return res.status(400).json({
        error: 'Nama layanan harus antara 2 hingga 120 karakter.',
        code: 'INVALID_SERVICE_NAME',
      });
    }

    if (!['SALES', 'NON_SALES_CS', 'SPECIAL'].includes(category)) {
      return res.status(400).json({
        error: 'Invalid category. Must be SALES, NON_SALES_CS, or SPECIAL',
        code: 'INVALID_CATEGORY',
      });
    }

    // Check duplicate code
    const existing = await db
      .select()
      .from(services)
      .where(eq(services.code, rawCode))
      .limit(1);

    if (existing.length > 0) {
      return res.status(409).json({
        error: `Service code '${rawCode}' already exists`,
        code: 'SERVICE_CODE_CONFLICT',
      });
    }

    const [newService] = await db
      .insert(services)
      .values({
        code: rawCode,
        name: rawName,
        category,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
      })
      .returning();

    await logAuditEvent({
      userId: user.id,
      action: 'CREATE_MASTER_DATA',
      entity: 'services',
      entityId: newService.id,
      newValue: { code: rawCode, name: rawName, category },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      data: newService,
      message: 'Master service created successfully',
    });
  }
);
