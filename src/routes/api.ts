// src/routes/api.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { 
  users, 
  roles
} from '../db/schema.ts';
import { eq, and, desc, sql, or } from 'drizzle-orm';
import { requireAuth, requirePermission, SESSION_COOKIE_NAME, getSessionCookieOptions } from '../middleware/auth.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { logAuditEvent } from '../services/audit.ts';
import { hashPassword, verifyPassword, createSessionToken } from '../lib/password.ts';
import { customerRouter } from './customers.ts';
import { leadRouter } from './leads.ts';
import { bookingRouter } from './bookings.ts';
import { dashboardRouter } from './dashboard.ts';
import { csRouter } from './cs.ts';
import { profileRouter } from './profile.ts';
import { notificationRouter } from './notifications.ts';
import { aiRouter } from './ai.ts';
import { auditRouter } from './audit.ts';
import { reportsRouter } from './reports.ts';
import { createNotification, notifyUsersByRoles } from '../services/notifications.ts';

export const apiRouter = Router();

// Mount sub-routers
apiRouter.use(customerRouter);
apiRouter.use(leadRouter);
apiRouter.use(bookingRouter);
apiRouter.use(dashboardRouter);
apiRouter.use(csRouter);
apiRouter.use(profileRouter);
apiRouter.use(notificationRouter);
apiRouter.use(aiRouter);
apiRouter.use(auditRouter);
apiRouter.use(reportsRouter);

// ==========================================
// 1. IDENTITY, LOGIN, REGISTRATION & APPROVAL
// ==========================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(key: string, maxAttempts: number): boolean {
  const now = Date.now();
  if (authAttempts.size > 5000) {
    for (const [k, v] of authAttempts.entries()) {
      if (v.resetAt <= now) authAttempts.delete(k);
    }
  }
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= maxAttempts) {
    return false;
  }
  entry.count += 1;
  return true;
}

/**
 * POST /api/auth/register
 * Public self-registration endpoint.
 * Always creates account in PENDING state (isActive: false, roleId: null)
 * until Master Admin confirms and assigns an explicit role.
 */
apiRouter.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const ipKey = req.ip || 'unknown';
    if (!checkAuthRateLimit(`register:${ipKey}`, 15)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan pendaftaran. Silakan coba lagi dalam beberapa menit.',
        code: 'RATE_LIMIT_EXCEEDED',
      });
    }

    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawName || rawName.length < 2 || rawName.length > 120) {
      return res.status(400).json({
        error: 'Nama lengkap wajib diisi (2 hingga 120 karakter).',
        code: 'INVALID_NAME',
      });
    }

    if (!rawEmail || rawEmail.length > 180 || !EMAIL_REGEX.test(rawEmail)) {
      return res.status(400).json({
        error: 'Format email tidak valid.',
        code: 'INVALID_EMAIL',
      });
    }

    if (!rawPhone || rawPhone.length < 8 || rawPhone.length > 30) {
      return res.status(400).json({
        error: 'Nomor telepon / WhatsApp wajib diisi dengan benar.',
        code: 'INVALID_PHONE',
      });
    }

    if (!rawPassword || rawPassword.length < 8 || rawPassword.length > 128) {
      return res.status(400).json({
        error: 'Kata sandi harus antara 8 hingga 128 karakter.',
        code: 'INVALID_PASSWORD',
      });
    }

    const existing = await db
      .select({ id: users.id, registrationStatus: users.registrationStatus })
      .from(users)
      .where(eq(users.email, rawEmail))
      .limit(1);

    if (existing.length > 0) {
      if (existing[0].registrationStatus === 'PENDING') {
        return res.status(409).json({
          error: 'Email ini sudah terdaftar dan sedang menunggu konfirmasi Master Admin.',
          code: 'ACCOUNT_PENDING_APPROVAL',
        });
      }
      return res.status(409).json({
        error: 'Email sudah terdaftar. Silakan masuk menggunakan akun Anda.',
        code: 'EMAIL_ALREADY_REGISTERED',
      });
    }

    const passwordHash = hashPassword(rawPassword);

    const [created] = await db
      .insert(users)
      .values({
        name: rawName,
        email: rawEmail,
        phone: rawPhone,
        passwordHash,
        roleId: null, // Strictly unassigned until Master Admin confirms
        registrationStatus: 'PENDING',
        isActive: false,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        registrationStatus: users.registrationStatus,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    await notifyUsersByRoles({
      roleIds: ['MASTER_ADMIN'],
      type: 'USER_PENDING_APPROVAL',
      title: 'Pendaftaran Akun Baru',
      message: `${created.name} (${created.email}) mendaftar dan menunggu konfirmasi peran.`,
      entityType: 'users',
      entityId: created.id,
    });

    return res.status(201).json({
      data: created,
      message:
        'Registrasi berhasil dikirim. Akun Anda sedang menunggu konfirmasi dan penetapan peran oleh Master Admin.',
    });
  } catch (err) {
    console.error('POST /api/auth/register error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan saat memproses registrasi.' });
  }
});

function sanitizeOptionalAvatarUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * POST /api/auth/register-google
 * Public self-registration endpoint via verified Google Sign-In (Firebase ID Token).
 * Always creates new accounts in PENDING state (isActive: false, roleId: null)
 * until Master Admin confirms and assigns an explicit role.
 */
apiRouter.post('/api/auth/register-google', async (req: Request, res: Response) => {
  try {
    const ipKey = req.ip || 'unknown';
    if (!checkAuthRateLimit(`register_google:${ipKey}`, 20)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan pendaftaran Google. Silakan coba lagi beberapa menit.',
        code: 'RATE_LIMIT_EXCEEDED',
      });
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Token otentikasi Google tidak ditemukan.',
        code: 'AUTH_TOKEN_MISSING',
      });
    }

    const idToken = authHeader.substring(7).trim();
    if (!idToken) {
      return res.status(401).json({
        error: 'Token otentikasi Google tidak valid.',
        code: 'AUTH_INVALID_TOKEN',
      });
    }

    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(idToken);
    } catch {
      return res.status(401).json({
        error: 'Token Google tidak valid atau telah kedaluwarsa. Silakan coba lagi.',
        code: 'AUTH_INVALID_TOKEN',
      });
    }

    const uid = typeof decodedToken.uid === 'string' ? decodedToken.uid.trim() : '';
    const verifiedEmail =
      typeof decodedToken.email === 'string' ? decodedToken.email.trim().toLowerCase() : '';

    if (!uid || !verifiedEmail || !EMAIL_REGEX.test(verifiedEmail)) {
      return res.status(400).json({
        error: 'Akun Google tidak memiliki alamat email yang valid.',
        code: 'INVALID_EMAIL',
      });
    }

    if (decodedToken.email_verified !== true) {
      return res.status(403).json({
        error: 'Alamat email Google Anda belum terverifikasi.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const existing = await db
      .select({
        user: users,
        role: roles,
      })
      .from(users)
      .leftJoin(roles, eq(users.roleId, roles.id))
      .where(or(eq(users.uid, uid), eq(users.email, verifiedEmail)))
      .limit(1);

    if (existing.length > 0) {
      const { user: existingUser, role: existingRole } = existing[0];

      if (existingUser.uid && existingUser.uid !== uid) {
        return res.status(409).json({
          error: 'Email ini sudah tertaut ke akun Google lain. Silakan hubungi Master Admin.',
          code: 'EMAIL_UID_CONFLICT',
        });
      }

      if (existingUser.registrationStatus === 'PENDING') {
        return res.status(409).json({
          error: 'Akun Google ini sudah terdaftar dan sedang menunggu konfirmasi Master Admin.',
          code: 'ACCOUNT_PENDING_APPROVAL',
        });
      }

      if (existingUser.registrationStatus === 'REJECTED') {
        return res.status(403).json({
          error: 'Pendaftaran akun Google ini ditolak oleh Master Admin.',
          code: 'ACCOUNT_REJECTED',
        });
      }

      if (!existingUser.isActive || !existingUser.roleId || !existingRole) {
        return res.status(403).json({
          error: 'Akun ini terdaftar namun tidak aktif. Hubungi Master Admin untuk mengaktifkannya.',
          code: 'USER_INACTIVE',
        });
      }

      // Already approved and active: link UID if missing and sign the user in seamlessly
      if (!existingUser.uid) {
        await db
          .update(users)
          .set({ uid, updatedAt: new Date() })
          .where(eq(users.id, existingUser.id));
      }

      const token = createSessionToken(existingUser.id);
      res.cookie(SESSION_COOKIE_NAME, token, {
        ...getSessionCookieOptions(req),
        maxAge: 12 * 60 * 60 * 1000,
      });

      await logAuditEvent({
        userId: existingUser.id,
        action: 'LOGIN_SUCCESS',
        entity: 'users',
        entityId: existingUser.id,
        newValue: { email: existingUser.email, role: existingUser.roleId, method: 'GOOGLE' },
        ipAddress: req.ip,
      });

      return res.json({
        alreadyRegistered: true,
        token,
        user: {
          id: existingUser.id,
          email: existingUser.email,
          name: existingUser.name,
          avatarUrl: existingUser.avatarUrl ?? null,
          roleId: existingUser.roleId,
          roleName: existingRole.name,
          permissions: (existingRole.permissions as string[]) || [],
          isActive: existingUser.isActive,
        },
      });
    }

    const rawDisplayName =
      typeof decodedToken.name === 'string' ? decodedToken.name.trim() : '';
    const emailPrefix = verifiedEmail.split('@')[0] || 'Pengguna';
    const resolvedName = rawDisplayName.length >= 2 ? rawDisplayName.slice(0, 120) : emailPrefix;
    const avatarUrl = sanitizeOptionalAvatarUrl(decodedToken.picture);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        name: resolvedName,
        email: verifiedEmail,
        avatarUrl,
        phone: null,
        passwordHash: null,
        roleId: null, // Strictly unassigned until Master Admin confirms
        registrationStatus: 'PENDING',
        isActive: false,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        avatarUrl: users.avatarUrl,
        registrationStatus: users.registrationStatus,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    await notifyUsersByRoles({
      roleIds: ['MASTER_ADMIN'],
      type: 'USER_PENDING_APPROVAL',
      title: 'Pendaftaran Akun Google Baru',
      message: `${created.name} (${created.email}) mendaftar dengan Google dan menunggu konfirmasi peran.`,
      entityType: 'users',
      entityId: created.id,
    });

    return res.status(201).json({
      data: created,
      message:
        'Registrasi dengan akun Google berhasil dikirim. Akun Anda sedang menunggu konfirmasi dan penetapan peran oleh Master Admin.',
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      return res.status(409).json({
        error: 'Akun Google ini sudah terdaftar. Silakan masuk atau tunggu konfirmasi Master Admin.',
        code: 'EMAIL_ALREADY_REGISTERED',
      });
    }
    console.error('POST /api/auth/register-google error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan saat memproses registrasi Google.' });
  }
});

/**
 * POST /api/auth/login
 * Email + Password login endpoint.
 * Rejects unconfirmed (PENDING), rejected (REJECTED), or inactive accounts.
 */
apiRouter.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !rawPassword) {
      return res.status(400).json({
        error: 'Email dan kata sandi wajib diisi.',
        code: 'CREDENTIALS_REQUIRED',
      });
    }

    if (rawPassword.length > 128) {
      return res.status(401).json({
        error: 'Email atau kata sandi salah.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    const ipKey = req.ip || 'unknown';
    if (!checkAuthRateLimit(`login:${ipKey}:${rawEmail}`, 20)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan masuk. Silakan coba lagi dalam 15 menit.',
        code: 'RATE_LIMIT_EXCEEDED',
      });
    }

    const found = await db
      .select({
        user: users,
        role: roles,
      })
      .from(users)
      .leftJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.email, rawEmail))
      .limit(1);

    if (found.length === 0) {
      return res.status(401).json({
        error: 'Email atau kata sandi salah.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    const { user, role } = found[0];

    if (!user.passwordHash) {
      return res.status(401).json({
        error: 'Akun ini terdaftar menggunakan Google. Silakan masuk dengan tombol Masuk dengan Google.',
        code: 'GOOGLE_ACCOUNT_ONLY',
      });
    }

    if (!verifyPassword(rawPassword, user.passwordHash)) {
      return res.status(401).json({
        error: 'Email atau kata sandi salah.',
        code: 'INVALID_CREDENTIALS',
      });
    }

    if (user.registrationStatus === 'PENDING' || !user.roleId || !role) {
      return res.status(403).json({
        error: 'Akun Anda sedang menunggu konfirmasi dan penetapan peran oleh Master Admin.',
        code: 'ACCOUNT_PENDING_APPROVAL',
      });
    }

    if (user.registrationStatus === 'REJECTED') {
      return res.status(403).json({
        error: 'Pendaftaran akun Anda ditolak oleh Master Admin.',
        code: 'ACCOUNT_REJECTED',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        error: 'Akses ditolak: Akun Anda dinonaktifkan oleh administrator.',
        code: 'USER_INACTIVE',
      });
    }

    const token = createSessionToken(user.id);

    res.cookie(SESSION_COOKIE_NAME, token, {
      ...getSessionCookieOptions(req),
      maxAge: 12 * 60 * 60 * 1000,
    });

    await logAuditEvent({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entity: 'users',
      entityId: user.id,
      newValue: { email: user.email, role: user.roleId, method: 'PASSWORD' },
      ipAddress: req.ip,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl ?? null,
        roleId: user.roleId,
        roleName: role.name,
        permissions: (role.permissions as string[]) || [],
        isActive: user.isActive,
      },
    });
  } catch (err) {
    console.error('POST /api/auth/login error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan saat memproses login.' });
  }
});

/**
 * POST /api/auth/google
 * Exchanges a verified Firebase ID Token (Google Sign-In) for a signed HIBA session cookie & bearer token.
 */
apiRouter.post('/api/auth/google', requireAuth, async (req: Request, res: Response) => {
  try {
    const authUser = req.user!;
    const token = createSessionToken(authUser.id);

    res.cookie(SESSION_COOKIE_NAME, token, {
      ...getSessionCookieOptions(req),
      maxAge: 12 * 60 * 60 * 1000,
    });

    await logAuditEvent({
      userId: authUser.id,
      action: 'LOGIN_SUCCESS',
      entity: 'users',
      entityId: authUser.id,
      newValue: { email: authUser.email, role: authUser.roleId, method: 'GOOGLE' },
      ipAddress: req.ip,
    });

    return res.json({
      token,
      user: {
        id: authUser.id,
        email: authUser.email,
        name: authUser.name,
        avatarUrl: authUser.avatarUrl ?? null,
        roleId: authUser.roleId,
        roleName: authUser.roleName,
        permissions: authUser.permissions,
        isActive: authUser.isActive,
      },
    });
  } catch (err) {
    console.error('POST /api/auth/google error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan saat memproses login Google.' });
  }
});

/**
 * POST /api/auth/logout
 * Clears the HttpOnly session cookie.
 */
apiRouter.post('/api/auth/logout', (req: Request, res: Response) => {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(req));
  return res.json({ ok: true, message: 'Sesi berhasil diakhiri.' });
});

/**
 * GET /api/admin/users/pending
 * Master Admin only: Lists newly registered users waiting for confirmation & role assignment.
 */
apiRouter.get(
  '/api/admin/users/pending',
  requireAuth,
  requirePermission('system:admin'),
  async (_req: Request, res: Response) => {
    try {
      const pendingUsers = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.registrationStatus, 'PENDING'))
        .orderBy(desc(users.createdAt));

      return res.json({
        data: pendingUsers,
        count: pendingUsers.length,
      });
    } catch (err) {
      console.error('GET /api/admin/users/pending error:', err);
      return res.status(500).json({ error: 'Gagal memuat daftar pendaftaran menunggu konfirmasi.' });
    }
  }
);

/**
 * GET /api/admin/users
 * Master Admin only: Lists all registered users (PENDING, APPROVED, REJECTED) without exposing password hashes.
 */
apiRouter.get(
  '/api/admin/users',
  requireAuth,
  requirePermission('system:admin'),
  async (_req: Request, res: Response) => {
    try {
      const allUsers = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          jobTitle: users.jobTitle,
          department: users.department,
          roleId: users.roleId,
          roleName: roles.name,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .leftJoin(roles, eq(users.roleId, roles.id))
        .orderBy(desc(users.createdAt));

      return res.json({
        data: allUsers,
        count: allUsers.length,
      });
    } catch (err) {
      console.error('GET /api/admin/users error:', err);
      return res.status(500).json({ error: 'Gagal memuat daftar pengguna terdaftar.' });
    }
  }
);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/admin/users/:id/approve
 * Master Admin only: Confirms a pending user registration, assigns a valid RBAC role, and activates the account.
 */
apiRouter.post(
  '/api/admin/users/:id/approve',
  requireAuth,
  requirePermission('system:admin'),
  async (req: Request, res: Response) => {
    try {
      const admin = req.user!;
      const targetUserId = req.params.id;
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.', code: 'INVALID_USER_ID' });
      }
      const requestedRoleId = typeof req.body?.roleId === 'string' ? req.body.roleId.trim() : '';

      if (!requestedRoleId) {
        return res.status(400).json({
          error: 'Peran (role) wajib dipilih sebelum mengonfirmasi akun.',
          code: 'ROLE_REQUIRED',
        });
      }

      const validRole = await db
        .select({ id: roles.id, name: roles.name })
        .from(roles)
        .where(eq(roles.id, requestedRoleId))
        .limit(1);

      if (validRole.length === 0) {
        return res.status(400).json({
          error: 'Peran yang dipilih tidak valid.',
          code: 'INVALID_ROLE',
        });
      }

      const existing = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          roleId: users.roleId,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (existing.length === 0) {
        return res.status(404).json({
          error: 'Akun pendaftar tidak ditemukan.',
          code: 'USER_NOT_FOUND',
        });
      }

      if (existing[0].registrationStatus !== 'PENDING') {
        return res.status(400).json({
          error: 'Akun ini sudah diproses sebelumnya.',
          code: 'USER_ALREADY_PROCESSED',
        });
      }

      const [approved] = await db
        .update(users)
        .set({
          roleId: validRole[0].id,
          registrationStatus: 'APPROVED',
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId))
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          roleId: users.roleId,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });

      await logAuditEvent({
        userId: admin.id,
        action: 'USER_ACTIVATED',
        entity: 'users',
        entityId: targetUserId,
        oldValue: {
          roleId: existing[0].roleId,
          registrationStatus: existing[0].registrationStatus,
          isActive: existing[0].isActive,
        },
        newValue: {
          roleId: validRole[0].id,
          registrationStatus: 'APPROVED',
          isActive: true,
        },
        ipAddress: req.ip,
      });

      await createNotification({
        userId: targetUserId,
        type: 'ROLE_CHANGED',
        title: 'Akun Disetujui',
        message: `Akun Anda telah disetujui sebagai ${validRole[0].name} oleh ${admin.name}.`,
        entityType: 'profile',
        entityId: targetUserId,
      });

      return res.json({
        data: approved,
        message: `Akun ${approved.name} berhasil dikonfirmasi dengan peran ${validRole[0].name}.`,
      });
    } catch (err) {
      console.error('POST /api/admin/users/:id/approve error:', err);
      return res.status(500).json({ error: 'Gagal mengonfirmasi pendaftaran akun.' });
    }
  }
);

/**
 * POST /api/admin/users/:id/reject
 * Master Admin only: Rejects a pending user registration.
 */
apiRouter.post(
  '/api/admin/users/:id/reject',
  requireAuth,
  requirePermission('system:admin'),
  async (req: Request, res: Response) => {
    try {
      const admin = req.user!;
      const targetUserId = req.params.id;
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.', code: 'INVALID_USER_ID' });
      }

      const existing = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (existing.length === 0) {
        return res.status(404).json({
          error: 'Akun pendaftar tidak ditemukan.',
          code: 'USER_NOT_FOUND',
        });
      }

      if (existing[0].registrationStatus !== 'PENDING') {
        return res.status(400).json({
          error: 'Akun ini sudah diproses sebelumnya.',
          code: 'USER_ALREADY_PROCESSED',
        });
      }

      await db
        .update(users)
        .set({
          roleId: null,
          registrationStatus: 'REJECTED',
          isActive: false,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId));

      await logAuditEvent({
        userId: admin.id,
        action: 'USER_DEACTIVATED',
        entity: 'users',
        entityId: targetUserId,
        oldValue: { registrationStatus: existing[0].registrationStatus },
        newValue: { registrationStatus: 'REJECTED', isActive: false },
        ipAddress: req.ip,
      });

      return res.json({
        message: `Pendaftaran ${existing[0].name} telah ditolak.`,
      });
    } catch (err) {
      console.error('POST /api/admin/users/:id/reject error:', err);
      return res.status(500).json({ error: 'Gagal menolak pendaftaran akun.' });
    }
  }
);

/**
 * PATCH /api/admin/users/:id
 * Master Admin only: Updates user role, toggles active/inactive status, or re-approves a rejected registration.
 * Enforces self-protection and last active Master Admin protection.
 */
apiRouter.patch(
  '/api/admin/users/:id',
  requireAuth,
  requirePermission('system:admin'),
  async (req: Request, res: Response) => {
    try {
      const admin = req.user!;
      const targetUserId = req.params.id;
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.', code: 'INVALID_USER_ID' });
      }

      const hasRoleId = typeof req.body?.roleId === 'string' && req.body.roleId.trim().length > 0;
      const requestedRoleId = hasRoleId ? req.body.roleId.trim() : undefined;
      const hasIsActive = typeof req.body?.isActive === 'boolean';
      const requestedIsActive = hasIsActive ? (req.body.isActive as boolean) : undefined;
      const requestedApproveRejected = req.body?.registrationStatus === 'APPROVED';

      if (!hasRoleId && !hasIsActive && !requestedApproveRejected) {
        return res.status(400).json({
          error: 'Tidak ada perubahan yang dikirimkan.',
          code: 'NO_CHANGES_PROVIDED',
        });
      }

      const existingRows = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          roleId: users.roleId,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (existingRows.length === 0) {
        return res.status(404).json({
          error: 'Pengguna tidak ditemukan.',
          code: 'USER_NOT_FOUND',
        });
      }

      const existing = existingRows[0];

      if (existing.registrationStatus === 'PENDING') {
        return res.status(400).json({
          error: 'Gunakan tombol Konfirmasi atau Tolak pada daftar pendaftaran menunggu untuk akun ini.',
          code: 'USE_APPROVE_ENDPOINT',
        });
      }

      let resolvedRoleName: string | null = null;
      if (requestedRoleId) {
        const validRole = await db
          .select({ id: roles.id, name: roles.name })
          .from(roles)
          .where(eq(roles.id, requestedRoleId))
          .limit(1);

        if (validRole.length === 0) {
          return res.status(400).json({
            error: 'Peran yang dipilih tidak valid.',
            code: 'INVALID_ROLE',
          });
        }
        resolvedRoleName = validRole[0].name;
      }

      let nextRoleId = existing.roleId;
      let nextIsActive = existing.isActive;
      let nextRegistrationStatus = existing.registrationStatus;

      if (existing.registrationStatus === 'REJECTED') {
        if (!requestedRoleId || (!requestedApproveRejected && requestedIsActive !== true)) {
          return res.status(400).json({
            error: 'Untuk mengonfirmasi ulang akun yang ditolak, pilih peran terlebih dahulu.',
            code: 'REAPPROVAL_REQUIRES_ROLE',
          });
        }
        nextRoleId = requestedRoleId;
        nextRegistrationStatus = 'APPROVED';
        nextIsActive = true;
      } else {
        if (requestedRoleId) {
          nextRoleId = requestedRoleId;
        }
        if (hasIsActive && typeof requestedIsActive === 'boolean') {
          nextIsActive = requestedIsActive;
        }
        if (nextIsActive && !nextRoleId) {
          return res.status(400).json({
            error: 'Pengguna aktif wajib memiliki peran yang valid.',
            code: 'ROLE_REQUIRED',
          });
        }
      }

      // Self-protection: Master Admin cannot deactivate or demote their own account
      if (admin.id === targetUserId) {
        if (!nextIsActive || nextRoleId !== 'MASTER_ADMIN') {
          return res.status(400).json({
            error: 'Anda tidak dapat menonaktifkan akun sendiri atau mengubah peran Master Admin Anda sendiri.',
            code: 'CANNOT_MODIFY_OWN_ADMIN_ACCESS',
          });
        }
      }

      // Last active Master Admin protection
      const isCurrentlyActiveMasterAdmin =
        existing.roleId === 'MASTER_ADMIN' &&
        existing.isActive &&
        existing.registrationStatus === 'APPROVED';
      const wouldLoseMasterAdminAccess = nextRoleId !== 'MASTER_ADMIN' || !nextIsActive;

      if (isCurrentlyActiveMasterAdmin && wouldLoseMasterAdminAccess) {
        const countRows = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(
            and(
              eq(users.roleId, 'MASTER_ADMIN'),
              eq(users.isActive, true),
              eq(users.registrationStatus, 'APPROVED')
            )
          );
        const activeMasterCount = Number(countRows[0]?.count ?? 0);
        if (activeMasterCount <= 1) {
          return res.status(400).json({
            error: 'Tidak dapat menonaktifkan atau mengubah peran Master Admin terakhir yang aktif di sistem.',
            code: 'LAST_MASTER_ADMIN_PROTECTED',
          });
        }
      }

      const [updated] = await db
        .update(users)
        .set({
          roleId: nextRoleId,
          isActive: nextIsActive,
          registrationStatus: nextRegistrationStatus,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId))
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          phone: users.phone,
          roleId: users.roleId,
          registrationStatus: users.registrationStatus,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });

      const auditAction =
        existing.isActive !== nextIsActive
          ? nextIsActive
            ? 'USER_ACTIVATED'
            : 'USER_DEACTIVATED'
          : 'ROLE_CHANGE';

      await logAuditEvent({
        userId: admin.id,
        action: auditAction,
        entity: 'users',
        entityId: targetUserId,
        oldValue: {
          roleId: existing.roleId,
          registrationStatus: existing.registrationStatus,
          isActive: existing.isActive,
        },
        newValue: {
          roleId: nextRoleId,
          registrationStatus: nextRegistrationStatus,
          isActive: nextIsActive,
        },
        ipAddress: req.ip,
      });

      let message = `Data akun ${updated.name} berhasil diperbarui.`;
      if (existing.registrationStatus === 'REJECTED' && nextRegistrationStatus === 'APPROVED') {
        message = `Akun ${updated.name} berhasil dikonfirmasi ulang sebagai ${resolvedRoleName || nextRoleId}.`;
      } else if (existing.isActive !== nextIsActive) {
        message = nextIsActive
          ? `Akun ${updated.name} berhasil diaktifkan kembali.`
          : `Akun ${updated.name} berhasil dinonaktifkan.`;
      } else if (existing.roleId !== nextRoleId) {
        message = `Peran ${updated.name} berhasil diubah menjadi ${resolvedRoleName || nextRoleId}.`;
      }

      if (admin.id !== targetUserId) {
        if (existing.registrationStatus === 'REJECTED' && nextRegistrationStatus === 'APPROVED') {
          await createNotification({
            userId: targetUserId,
            type: 'ROLE_CHANGED',
            title: 'Akun Dikonfirmasi Ulang',
            message: `Akun Anda telah diaktifkan kembali sebagai ${resolvedRoleName || nextRoleId} oleh ${admin.name}.`,
            entityType: 'profile',
            entityId: targetUserId,
          });
        } else if (existing.isActive !== nextIsActive) {
          await createNotification({
            userId: targetUserId,
            type: 'ACCOUNT_STATUS_CHANGED',
            title: nextIsActive ? 'Akun Diaktifkan' : 'Akun Dinonaktifkan',
            message: nextIsActive
              ? `Akun Anda telah diaktifkan kembali oleh ${admin.name}.`
              : `Akun Anda dinonaktifkan oleh ${admin.name}.`,
            entityType: 'profile',
            entityId: targetUserId,
          });
        } else if (existing.roleId !== nextRoleId) {
          await createNotification({
            userId: targetUserId,
            type: 'ROLE_CHANGED',
            title: 'Peran Akun Diubah',
            message: `Peran akun Anda diubah menjadi ${resolvedRoleName || nextRoleId} oleh ${admin.name}.`,
            entityType: 'profile',
            entityId: targetUserId,
          });
        }
      }

      return res.json({
        data: updated,
        message,
      });
    } catch (err) {
      console.error('PATCH /api/admin/users/:id error:', err);
      return res.status(500).json({ error: 'Gagal memperbarui data pengguna.' });
    }
  }
);

/**
 * PUT /api/admin/users/:id/password
 * Master Admin only: Sets or resets the login password of another registered user.
 */
apiRouter.put(
  '/api/admin/users/:id/password',
  requireAuth,
  requirePermission('system:admin'),
  async (req: Request, res: Response) => {
    try {
      const admin = req.user!;
      const targetUserId = req.params.id;
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ error: 'ID pengguna tidak valid.', code: 'INVALID_USER_ID' });
      }

      if (admin.id === targetUserId) {
        return res.status(400).json({
          error: 'Untuk mengubah kata sandi akun Anda sendiri, gunakan menu Profil Saya.',
          code: 'USE_PROFILE_PASSWORD_ROUTE',
        });
      }

      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({
          error: 'Kata sandi baru minimal 8 karakter (maksimal 128 karakter).',
          code: 'INVALID_PASSWORD',
        });
      }

      const existingRows = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          passwordHash: users.passwordHash,
          registrationStatus: users.registrationStatus,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (existingRows.length === 0) {
        return res.status(404).json({
          error: 'Pengguna tidak ditemukan.',
          code: 'USER_NOT_FOUND',
        });
      }

      const targetUser = existingRows[0];
      if (targetUser.registrationStatus === 'REJECTED') {
        return res.status(400).json({
          error: 'Akun yang ditolak tidak dapat diubah kata sandinya sebelum dikonfirmasi ulang.',
          code: 'ACCOUNT_REJECTED',
        });
      }

      const nextHash = hashPassword(newPassword);
      await db
        .update(users)
        .set({
          passwordHash: nextHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId));

      await logAuditEvent({
        userId: admin.id,
        action: 'ADMIN_RESET_PASSWORD',
        entity: 'users',
        entityId: targetUserId,
        newValue: {
          targetEmail: targetUser.email,
          mode: targetUser.passwordHash ? 'RESET' : 'INITIAL_SET',
        },
        ipAddress: req.ip,
      });

      await createNotification({
        userId: targetUserId,
        type: 'PASSWORD_CHANGED',
        title: 'Kata Sandi Diperbarui Admin',
        message: `Kata sandi akun Anda diperbarui oleh ${admin.name}. Gunakan kata sandi baru saat masuk berikutnya.`,
        entityType: 'profile',
        entityId: targetUserId,
      });

      return res.json({
        message: `Kata sandi untuk ${targetUser.name} berhasil diperbarui.`,
      });
    } catch (err) {
      console.error('PUT /api/admin/users/:id/password error:', err);
      return res.status(500).json({ error: 'Gagal memperbarui kata sandi anggota.' });
    }
  }
);

const handleGetAuthMe = async (req: Request, res: Response) => {
  const user = req.user!;

  return res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
      roleId: user.roleId,
      roleName: user.roleName,
      permissions: user.permissions,
      isActive: user.isActive,
    },
  });
};

apiRouter.get('/api/auth/me', requireAuth, handleGetAuthMe);
apiRouter.get('/auth/me', requireAuth, handleGetAuthMe);
