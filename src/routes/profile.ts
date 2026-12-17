// src/routes/profile.ts
import { Router, Request, Response } from 'express';
import { db } from '../db/index.ts';
import { users, roles } from '../db/schema.ts';
import { eq, and, ne } from 'drizzle-orm';
import { requireAuth } from '../middleware/auth.ts';
import { logAuditEvent } from '../services/audit.ts';
import { hashPassword, verifyPassword } from '../lib/password.ts';
import { createNotification } from '../services/notifications.ts';

export const profileRouter = Router();

const USERNAME_REGEX = /^[a-z0-9._]{3,30}$/;
const SAFE_IMAGE_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_GENDERS = new Set(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']);

const MAX_AVATAR_BYTES = 650_000; // ~480 KB raw image
const MAX_COVER_BYTES = 1_600_000; // ~1.2 MB raw image

function normalizeOptionalString(val: unknown, maxLength: number): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function validateSafeHttpUrl(raw: string): string | null {
  let candidate = raw.trim();
  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeSocialField(raw: unknown, maxLen = 120): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return undefined;
  // Block javascript:, data:, vbscript: schemes anywhere
  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

async function fetchFullUserProfile(userId: string) {
  const rows = await db
    .select({
      user: users,
      role: roles,
    })
    .from(users)
    .leftJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (rows.length === 0) return null;
  const { user, role } = rows[0];

  return {
    id: user.id,
    nik: user.nik,
    email: user.email ?? null,
    name: user.name,
    username: user.username ?? null,
    phone: user.phone ?? null,
    avatarUrl: user.avatarUrl ?? null,
    coverUrl: user.coverUrl ?? null,
    bio: user.bio ?? null,
    jobTitle: user.jobTitle ?? null,
    department: user.department ?? null,
    location: user.location ?? null,
    website: user.website ?? null,
    dateOfBirth: user.dateOfBirth ?? null,
    gender: user.gender ?? null,
    socialLinks: user.socialLinks ?? {},
    roleId: user.roleId,
    roleName: role?.name ?? null,
    roleDescription: role?.description ?? null,
    permissionsCount: Array.isArray(role?.permissions) ? role.permissions.length : 0,
    hasPassword: Boolean(user.passwordHash),
    hasGoogleLinked: Boolean(user.uid),
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * GET /api/profile
 * Returns the full profile of the currently authenticated user.
 */
profileRouter.get('/api/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const profile = await fetchFullUserProfile(req.user!.id);
    if (!profile) {
      return res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
    }
    return res.json({ data: profile });
  } catch (err) {
    console.error('GET /api/profile error:', err);
    return res.status(500).json({ error: 'Gagal memuat data profil.' });
  }
});

/**
 * PATCH /api/profile
 * Allows authenticated users to update their own profile details & photos.
 * Strictly allowlisted fields — roleId, isActive, email, registrationStatus cannot be modified here.
 */
profileRouter.patch('/api/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const body = req.body ?? {};
    const updates: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    const changedFields: string[] = [];

    // 1. Name
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 100) {
        return res.status(400).json({
          error: 'Nama lengkap harus antara 2 hingga 100 karakter.',
          code: 'INVALID_NAME',
        });
      }
      updates.name = body.name.trim();
      changedFields.push('name');
    }

    // 2. Username (@handle)
    if (body.username !== undefined) {
      if (body.username === null || (typeof body.username === 'string' && body.username.trim() === '')) {
        updates.username = null;
        changedFields.push('username');
      } else if (typeof body.username === 'string') {
        const cleaned = body.username.trim().replace(/^@+/, '').toLowerCase();
        if (!USERNAME_REGEX.test(cleaned)) {
          return res.status(400).json({
            error: 'Username hanya boleh berisi huruf kecil, angka, titik, atau garis bawah (3–30 karakter).',
            code: 'INVALID_USERNAME',
          });
        }
        const existingUsername = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.username, cleaned), ne(users.id, userId)))
          .limit(1);

        if (existingUsername.length > 0) {
          return res.status(409).json({
            error: 'Username tersebut sudah digunakan oleh pengguna lain.',
            code: 'USERNAME_TAKEN',
          });
        }
        updates.username = cleaned;
        changedFields.push('username');
      } else {
        return res.status(400).json({ error: 'Format username tidak valid.', code: 'INVALID_USERNAME' });
      }
    }

    // 3. Phone
    if (body.phone !== undefined) {
      const phone = normalizeOptionalString(body.phone, 30);
      if (phone !== null && phone !== undefined && phone.length < 7) {
        return res.status(400).json({ error: 'Nomor telepon tidak valid.', code: 'INVALID_PHONE' });
      }
      updates.phone = phone ?? null;
      changedFields.push('phone');
    }

    // 4. Bio
    if (body.bio !== undefined) {
      updates.bio = normalizeOptionalString(body.bio, 300) ?? null;
      changedFields.push('bio');
    }

    // 5. Job Title, Department, Location
    if (body.jobTitle !== undefined) {
      updates.jobTitle = normalizeOptionalString(body.jobTitle, 80) ?? null;
      changedFields.push('jobTitle');
    }
    if (body.department !== undefined) {
      updates.department = normalizeOptionalString(body.department, 80) ?? null;
      changedFields.push('department');
    }
    if (body.location !== undefined) {
      updates.location = normalizeOptionalString(body.location, 100) ?? null;
      changedFields.push('location');
    }

    // 6. Website (strictly http/https)
    if (body.website !== undefined) {
      if (body.website === null || (typeof body.website === 'string' && body.website.trim() === '')) {
        updates.website = null;
        changedFields.push('website');
      } else if (typeof body.website === 'string') {
        const safeUrl = validateSafeHttpUrl(body.website.slice(0, 200));
        if (!safeUrl) {
          return res.status(400).json({
            error: 'URL website tidak valid. Gunakan format seperti https://contoh.com.',
            code: 'INVALID_WEBSITE',
          });
        }
        updates.website = safeUrl;
        changedFields.push('website');
      } else {
        return res.status(400).json({ error: 'URL website tidak valid.', code: 'INVALID_WEBSITE' });
      }
    }

    // 7. Date of Birth
    if (body.dateOfBirth !== undefined) {
      if (body.dateOfBirth === null || body.dateOfBirth === '') {
        updates.dateOfBirth = null;
        changedFields.push('dateOfBirth');
      } else if (typeof body.dateOfBirth === 'string' && DATE_YYYY_MM_DD_REGEX.test(body.dateOfBirth)) {
        const parsedDate = new Date(`${body.dateOfBirth}T00:00:00Z`);
        const now = new Date();
        if (Number.isNaN(parsedDate.getTime()) || parsedDate > now || parsedDate.getUTCFullYear() < 1900) {
          return res.status(400).json({
            error: 'Tanggal lahir tidak valid.',
            code: 'INVALID_DATE_OF_BIRTH',
          });
        }
        updates.dateOfBirth = body.dateOfBirth;
        changedFields.push('dateOfBirth');
      } else {
        return res.status(400).json({
          error: 'Format tanggal lahir harus YYYY-MM-DD.',
          code: 'INVALID_DATE_OF_BIRTH',
        });
      }
    }

    // 8. Gender
    if (body.gender !== undefined) {
      if (body.gender === null || body.gender === '') {
        updates.gender = null;
        changedFields.push('gender');
      } else if (typeof body.gender === 'string' && ALLOWED_GENDERS.has(body.gender)) {
        updates.gender = body.gender;
        changedFields.push('gender');
      } else {
        return res.status(400).json({
          error: 'Pilihan jenis kelamin tidak valid.',
          code: 'INVALID_GENDER',
        });
      }
    }

    // 9. Social Links
    if (body.socialLinks !== undefined) {
      if (body.socialLinks === null) {
        updates.socialLinks = {};
        changedFields.push('socialLinks');
      } else if (typeof body.socialLinks === 'object' && !Array.isArray(body.socialLinks)) {
        const sanitized: {
          instagram?: string;
          linkedin?: string;
          twitter?: string;
          whatsapp?: string;
        } = {};
        const ig = sanitizeSocialField(body.socialLinks.instagram);
        const li = sanitizeSocialField(body.socialLinks.linkedin);
        const tw = sanitizeSocialField(body.socialLinks.twitter);
        const wa = sanitizeSocialField(body.socialLinks.whatsapp, 30);

        if (ig) sanitized.instagram = ig;
        if (li) sanitized.linkedin = li;
        if (tw) sanitized.twitter = tw;
        if (wa) sanitized.whatsapp = wa;

        updates.socialLinks = sanitized;
        changedFields.push('socialLinks');
      } else {
        return res.status(400).json({ error: 'Format tautan sosial media tidak valid.' });
      }
    }

    // 10. Avatar Image (strictly JPEG/PNG/WebP data URL or null)
    if (body.avatarUrl !== undefined) {
      if (body.avatarUrl === null || body.avatarUrl === '') {
        updates.avatarUrl = null;
        changedFields.push('avatarUrl');
      } else if (
        typeof body.avatarUrl === 'string' &&
        body.avatarUrl.length <= MAX_AVATAR_BYTES &&
        SAFE_IMAGE_DATA_URL_REGEX.test(body.avatarUrl)
      ) {
        updates.avatarUrl = body.avatarUrl;
        changedFields.push('avatarUrl');
      } else {
        return res.status(400).json({
          error: 'Foto profil harus berupa gambar JPG, PNG, atau WebP dengan ukuran maksimal 500 KB.',
          code: 'INVALID_AVATAR',
        });
      }
    }

    // 11. Cover Photo (strictly JPEG/PNG/WebP data URL or null)
    if (body.coverUrl !== undefined) {
      if (body.coverUrl === null || body.coverUrl === '') {
        updates.coverUrl = null;
        changedFields.push('coverUrl');
      } else if (
        typeof body.coverUrl === 'string' &&
        body.coverUrl.length <= MAX_COVER_BYTES &&
        SAFE_IMAGE_DATA_URL_REGEX.test(body.coverUrl)
      ) {
        updates.coverUrl = body.coverUrl;
        changedFields.push('coverUrl');
      } else {
        return res.status(400).json({
          error: 'Foto sampul harus berupa gambar JPG, PNG, atau WebP dengan ukuran maksimal 1,2 MB.',
          code: 'INVALID_COVER',
        });
      }
    }

    if (changedFields.length === 0) {
      const current = await fetchFullUserProfile(userId);
      return res.json({ data: current, message: 'Tidak ada perubahan data.' });
    }

    await db.update(users).set(updates).where(eq(users.id, userId));

    await logAuditEvent({
      userId,
      action: 'UPDATE_PROFILE',
      entity: 'users',
      entityId: userId,
      newValue: { updatedFields: changedFields },
      ipAddress: req.ip,
    });

    const updatedProfile = await fetchFullUserProfile(userId);
    return res.json({
      data: updatedProfile,
      message: 'Profil berhasil diperbarui.',
    });
  } catch (err) {
    console.error('PATCH /api/profile error:', err);
    return res.status(500).json({ error: 'Terjadi kesalahan saat menyimpan perubahan profil.' });
  }
});

/**
 * PUT /api/profile/password
 * Allows authenticated users to change their password (or set an initial password for Google-only accounts).
 */
profileRouter.put('/api/profile/password', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({
        error: 'Kata sandi baru minimal 8 karakter (maksimal 128 karakter).',
        code: 'INVALID_PASSWORD',
      });
    }

    const found = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (found.length === 0) {
      return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }

    const existingHash = found[0].passwordHash;
    if (existingHash) {
      if (!currentPassword) {
        return res.status(400).json({
          error: 'Kata sandi saat ini wajib diisi.',
          code: 'CURRENT_PASSWORD_REQUIRED',
        });
      }
      if (!verifyPassword(currentPassword, existingHash)) {
        return res.status(401).json({
          error: 'Kata sandi saat ini tidak sesuai.',
          code: 'INVALID_CURRENT_PASSWORD',
        });
      }
    }

    const nextHash = hashPassword(newPassword);
    await db
      .update(users)
      .set({
        passwordHash: nextHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    await logAuditEvent({
      userId,
      action: 'CHANGE_PASSWORD',
      entity: 'users',
      entityId: userId,
      newValue: { mode: existingHash ? 'UPDATED' : 'INITIAL_SET' },
      ipAddress: req.ip,
    });

    await createNotification({
      userId,
      type: 'PASSWORD_CHANGED',
      title: existingHash ? 'Kata Sandi Diperbarui' : 'Kata Sandi Dibuat',
      message: existingHash
        ? 'Kata sandi akun Anda berhasil diubah.'
        : 'Kata sandi awal berhasil dibuat. Anda kini dapat masuk dengan NIK dan kata sandi.',
      entityType: 'profile',
      entityId: userId,
    });

    return res.json({
      message: existingHash
        ? 'Kata sandi berhasil diperbarui.'
        : 'Kata sandi berhasil dibuat. Kini Anda dapat masuk menggunakan NIK dan kata sandi.',
    });
  } catch (err) {
    console.error('PUT /api/profile/password error:', err);
    return res.status(500).json({ error: 'Gagal memperbarui kata sandi.' });
  }
});
