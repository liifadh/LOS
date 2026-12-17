// src/middleware/auth.ts
import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, roles } from '../db/schema.ts';
import { eq } from 'drizzle-orm';
import { AuthenticatedUser, Permission } from '../types/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { verifySessionToken } from '../lib/password.ts';
import { isValidUuid } from '../lib/validation.ts';

// Extend Express Request to include our authenticated user
declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export const SESSION_COOKIE_NAME = 'hiba_session';

export function getSessionCookieOptions(req: Request) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isHttps = req.secure || forwardedProto === 'https';

  return {
    httpOnly: true,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
    ...(isHttps ? { partitioned: true } : {}),
    path: '/',
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isSameOriginMutation(req: Request): boolean {
  const host = req.get('host');
  if (!host) return false;
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const candidate = typeof origin === 'string' ? origin : typeof referer === 'string' ? referer : '';
  if (!candidate) return false;
  try {
    return new URL(candidate).host === host;
  } catch {
    return false;
  }
}

function isLoopbackDirectRequest(req: Request): boolean {
  if (req.headers['x-forwarded-for']) return false;
  const remote = req.socket?.remoteAddress || '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

function canUseTestAuthHeaders(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (process.env.ALLOW_TEST_AUTH === 'true') return isLoopbackDirectRequest(req);
  if (req.app?.locals?.isRuntimeServer === true) return false;
  return isLoopbackDirectRequest(req);
}

/**
 * requireAuth:
 * Authenticates request using either:
 * 1) Signed Email/Password Session Bearer Token (`session:...`) or `hiba_session` HttpOnly cookie
 * 2) Firebase Bearer ID Token (Google Sign-In flow)
 * 3) Test-token header (x-user-id or test bearer token) strictly inside local automated test harnesses
 *
 * Verifies:
 * - Token validity
 * - Resolves user from Cloud SQL PostgreSQL database
 * - Checks registrationStatus (PENDING/REJECTED), assigned role, and users.is_active = true
 * - Fetches role and permissions directly from the database (roles table)
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const allowTestHeaders = canUseTestAuthHeaders(req);
  const rawTestUserId = allowTestHeaders ? (req.headers['x-user-id'] as string | undefined) : undefined;

  let lookupEmail: string | undefined;
  let lookupEmailVerified = false;
  let lookupNik: string | undefined;
  let lookupUid: string | undefined;
  let directUserId: string | undefined;

  if (rawTestUserId !== undefined) {
    const trimmedTestId = String(rawTestUserId).trim();
    if (!isValidUuid(trimmedTestId)) {
      return res.status(401).json({
        error: 'Unauthorized: Invalid test user identifier',
        code: 'AUTH_INVALID_TOKEN',
      });
    }
    directUserId = trimmedTestId;
  } else if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);

    if (token.startsWith('session:')) {
      const verifiedUserId = verifySessionToken(token);
      if (!verifiedUserId) {
        return res.status(401).json({
          error: 'Sesi Anda telah berakhir atau tidak valid. Silakan masuk kembali.',
          code: 'AUTH_INVALID_TOKEN',
        });
      }
      directUserId = verifiedUserId;
    } else if (allowTestHeaders && token.startsWith('test-user:')) {
      const identifier = token.substring('test-user:'.length).trim();
      if (identifier.includes('@')) {
        lookupEmail = identifier;
      } else if (isValidUuid(identifier as unknown)) {
        directUserId = identifier;
      } else if (identifier.length >= 3) {
        lookupNik = identifier.toUpperCase();
      } else {
        return res.status(401).json({
          error: 'Unauthorized: Invalid test user identifier',
          code: 'AUTH_INVALID_TOKEN',
        });
      }
    } else {
      // Firebase ID Token verification
      try {
        const decodedToken = await adminAuth.verifyIdToken(token);
        lookupUid = decodedToken.uid;
        lookupEmail = decodedToken.email?.toLowerCase();
        lookupEmailVerified = decodedToken.email_verified === true;
      } catch {
        return res.status(401).json({
          error: 'Unauthorized: Invalid or expired authentication token',
          code: 'AUTH_INVALID_TOKEN',
        });
      }
    }
  } else {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];

    if (cookieToken && cookieToken.startsWith('session:')) {
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
      if (isMutation) {
        const hasOriginOrReferer = Boolean(req.headers.origin || req.headers.referer);
        if (hasOriginOrReferer && !isSameOriginMutation(req)) {
          return res.status(403).json({
            error: 'Forbidden: Cross-origin state-changing request rejected',
            code: 'CSRF_ORIGIN_MISMATCH',
          });
        }
        if (!hasOriginOrReferer && req.headers['x-requested-with'] !== 'XMLHttpRequest') {
          return res.status(403).json({
            error: 'Forbidden: Cross-origin state-changing request rejected',
            code: 'CSRF_ORIGIN_MISMATCH',
          });
        }
      }

      const verifiedUserId = verifySessionToken(cookieToken);
      if (!verifiedUserId) {
        res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(req));
        return res.status(401).json({
          error: 'Sesi Anda telah berakhir atau tidak valid. Silakan masuk kembali.',
          code: 'AUTH_INVALID_TOKEN',
        });
      }
      directUserId = verifiedUserId;
    } else {
      return res.status(401).json({
        error: 'Unauthorized: Missing Authorization header',
        code: 'AUTH_TOKEN_MISSING',
      });
    }
  }

  try {
    let dbUserResult;
    if (directUserId) {
      dbUserResult = await db
        .select({
          user: users,
          role: roles,
        })
        .from(users)
        .leftJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.id, directUserId))
        .limit(1);
    } else if (lookupUid) {
      dbUserResult = await db
        .select({
          user: users,
          role: roles,
        })
        .from(users)
        .leftJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.uid, lookupUid))
        .limit(1);

      // Fallback by email only if Firebase verified the email and UID not yet linked
      if (dbUserResult.length === 0 && lookupEmail && lookupEmailVerified) {
        dbUserResult = await db
          .select({
            user: users,
            role: roles,
          })
          .from(users)
          .leftJoin(roles, eq(users.roleId, roles.id))
          .where(eq(users.email, lookupEmail))
          .limit(1);

        // Update UID in database if matched
        if (dbUserResult.length > 0) {
          await db
            .update(users)
            .set({ uid: lookupUid, updatedAt: new Date() })
            .where(eq(users.id, dbUserResult[0].user.id));
        }
      }
    } else if (lookupNik) {
      dbUserResult = await db
        .select({
          user: users,
          role: roles,
        })
        .from(users)
        .leftJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.nik, lookupNik))
        .limit(1);
    } else if (lookupEmail) {
      dbUserResult = await db
        .select({
          user: users,
          role: roles,
        })
        .from(users)
        .leftJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.email, lookupEmail.toLowerCase()))
        .limit(1);
    }

    if (!dbUserResult || dbUserResult.length === 0) {
      return res.status(401).json({
        error: 'Akun Anda belum terdaftar di sistem HIBA LOS. Silakan lakukan registrasi terlebih dahulu.',
        code: 'USER_NOT_FOUND',
      });
    }

    const { user, role } = dbUserResult[0];

    // Check pending approval status before checking active flag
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

    // REQUIREMENT 3 & 10: USER ACTIVATION
    // User yang is_active = false tidak boleh melakukan authenticated actions
    if (!user.isActive) {
      // Log access denied
      await logAuditEvent({
        userId: user.id,
        action: 'ACCESS_DENIED',
        entity: 'users',
        entityId: user.id,
        newValue: { reason: 'USER_INACTIVE' },
        ipAddress: req.ip,
      });

      return res.status(403).json({
        error: 'Forbidden: User account is inactive. Access denied.',
        code: 'USER_INACTIVE',
      });
    }

    // Attach strongly typed authenticated user with permissions from database
    req.user = {
      id: user.id,
      uid: user.uid,
      nik: user.nik,
      email: user.email ?? null,
      name: user.name,
      avatarUrl: user.avatarUrl ?? null,
      roleId: user.roleId as any,
      roleName: role.name,
      permissions: (role.permissions as string[]) || [],
      isActive: user.isActive,
    };

    next();
  } catch (err) {
    console.error('requireAuth middleware database error:', err);
    return res.status(500).json({ error: 'Internal server error during authentication' });
  }
}

/**
 * hasPermission:
 * Helper function to check if a user has a specific permission
 */
export function hasPermission(user: AuthenticatedUser, permission: Permission): boolean {
  if (!user || !user.permissions) return false;
  return user.permissions.includes(permission);
}

/**
 * requirePermission:
 * Express middleware factory to enforce that the authenticated user possesses a specific permission
 */
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Unauthorized: Authentication required',
        code: 'AUTH_REQUIRED',
      });
    }

    if (!hasPermission(req.user, permission)) {
      // Log access denied
      logAuditEvent({
        userId: req.user.id,
        action: 'ACCESS_DENIED',
        entity: 'permissions',
        entityId: permission,
        oldValue: { userRole: req.user.roleId, userPermissions: req.user.permissions },
        newValue: { requiredPermission: permission },
        ipAddress: req.ip,
      });

      return res.status(403).json({
        error: `Forbidden: Missing required permission '${permission}'`,
        code: 'FORBIDDEN_PERMISSION',
        requiredPermission: permission,
      });
    }

    next();
  };
}
