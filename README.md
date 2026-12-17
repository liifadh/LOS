# HIBA LOS — Lead, Booking & Customer Service Management System

Aplikasi web manajemen operasional komersial dan layanan pelanggan (React + Vite + Express + PostgreSQL + Drizzle ORM).

---

## 1. Prasyarat Server (Untuk Tim IT)

- **Node.js** v20+ (LTS disarankan) & **npm**
- **PostgreSQL** v15+ (lokal server kantor atau managed PostgreSQL seperti Cloud SQL / Supabase / RDS)
- **Reverse Proxy** (Nginx / Caddy / Cloudflare / Load Balancer) dengan **HTTPS (SSL)** agar cookie sesi `HttpOnly; Secure` dan header proxy (`X-Forwarded-Proto`) berfungsi optimal.

---

## 2. Pengaturan Environment (`.env`)

Salin `.env.example` menjadi `.env` di root proyek dan isi seluruh nilainya:

```bash
cp .env.example .env
```

Variabel yang wajib diisi:
- `APP_URL`: URL resmi aplikasi di server perusahaan (contoh: `https://crm.perusahaan.co.id`)
- `SESSION_SECRET`: String acak minimal 16–32 karakter (contoh hasil `openssl rand -hex 32`)
- `SQL_HOST`: Host/IP server PostgreSQL
- `SQL_DB_NAME`: Nama database PostgreSQL
- `SQL_USER` & `SQL_PASSWORD`: Kredensial database untuk runtime aplikasi
- `SQL_ADMIN_USER` & `SQL_ADMIN_PASSWORD`: Kredensial database untuk sinkronisasi skema (`drizzle-kit`)
- `GEMINI_API_KEY`: API key Gemini untuk fitur Asisten AI & Draf Pesan AI *(opsional jika fitur AI tidak digunakan)*

> **Catatan SSL Database:** Jika server PostgreSQL internal perusahaan memakai SSL/TLS atau port khusus, sesuaikan konfigurasi `Pool` di `src/db/index.ts` dan `src/db/drizzle.config.ts`.

---

## 3. Inisialisasi Database PostgreSQL

1. Pastikan ekstensi `pg_trgm` aktif di database target (dibutuhkan oleh indeks pencarian GIN di `src/db/schema.ts`):
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   ```
2. Install dependensi dan dorong skema tabel ke PostgreSQL:
   ```bash
   npm install
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
3. Seed data master wajib (`roles`, `services`, `lead_sources`, `pipeline_stages`) melalui `runAllSeeds` di `src/db/seed.ts`, lalu buat minimal satu akun `MASTER_ADMIN` aktif di tabel `users` (hash password dibuat dengan `hashPassword()` dari `src/lib/password.ts`).

---

## 4. Build & Menjalankan Aplikasi (Produksi)

```bash
npm run build
NODE_ENV=production npm start
```

Aplikasi berjalan secara default di **port `3000`** (`0.0.0.0:3000`) dengan health check endpoint di:
- `GET /api/health`

Disarankan menjalankan proses Node.js menggunakan **systemd** atau **PM2** di belakang Nginx/Caddy dengan meneruskan header `Host`, `X-Forwarded-For`, dan `X-Forwarded-Proto`.

---

## 5. Pengaturan Login Google (Opsional)

- Login **Email & Password** langsung berfungsi tanpa konfigurasi eksternal.
- Jika tombol **Masuk dengan Google** ingin diaktifkan di domain perusahaan:
  1. Siapkan proyek Firebase Authentication milik perusahaan.
  2. Perbarui konfigurasi di `firebase-applet-config.json` sesuai proyek Firebase perusahaan.
  3. Tambahkan domain resmi perusahaan ke daftar **Authorized Domains** pada Firebase Authentication console.

---

## 6. Struktur Proyek Utama

- `server.ts` — Entry point Express server (API + Vite/static SPA serving di port 3000)
- `src/db/schema.ts` — Skema lengkap database PostgreSQL (Drizzle ORM)
- `src/db/seed.ts` — Data master peran, layanan, sumber lead, dan tahapan pipeline
- `src/routes/` — Endpoint REST API terproteksi RBAC & isolasi Prospek Mandiri
- `src/components/` — Antarmuka React + Tailwind CSS untuk seluruh 6 peran
