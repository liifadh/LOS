// src/db/seed.ts
import { Pool } from 'pg';

export const SEED_ROLES_SQL = `
INSERT INTO roles (id, name, description, permissions) VALUES
('MASTER_ADMIN', 'Master Admin', 'Akses penuh administrasi dan override audit', '["lead:create_all_sources", "lead:create_self", "lead:modify_origin_type", "service:select_lain_lain", "lead:view_all", "lead:view_assigned", "lead:assign", "lead:manage_relations", "lead:stage_update", "lead:follow_up_create", "customer:view_all", "customer:view_assigned_scope", "customer:view_cs_scope", "customer:create", "customer:update", "booking:create", "booking:view_all", "booking:view_own", "booking:update", "booking:void", "booking:attribute_override", "report:view_kpi", "cs:ticket_create", "cs:manage", "master:read_all", "master:mutate", "system:admin"]'::jsonb),
('MANAGEMENT', 'Management', 'Monitoring performa aggregate, conversion rate, revenue, dan audit', '["lead:view_all", "customer:view_all", "booking:view_all", "report:view_kpi", "master:read_all"]'::jsonb),
('SUPERVISOR', 'Supervisor', 'Pengawasan team marketing, follow-up, approval, koreksi atribusi, void booking, dan pemantauan tiket CS', '["lead:view_all", "lead:assign", "lead:manage_relations", "customer:view_all", "booking:view_all", "booking:void", "booking:attribute_override", "cs:view", "report:view_kpi", "master:read_all"]'::jsonb),
('ADMIN_LEADS', 'Admin Leads', 'Penerimaan lead, qualification awal, penentuan service, relasi lead, dan assignment', '["lead:create_all_sources", "service:select_lain_lain", "lead:view_all", "lead:assign", "lead:manage_relations", "customer:view_all", "customer:create", "customer:update", "booking:view_all", "master:read_all"]'::jsonb),
('MARKETING', 'Marketing', 'Prospecting mandiri, follow-up, penawaran, negosiasi, dan create booking', '["lead:create_self", "lead:view_assigned", "lead:stage_update", "lead:follow_up_create", "customer:view_assigned_scope", "customer:create", "customer:update", "booking:create", "booking:view_own", "booking:update", "master:read_marketing"]'::jsonb),
('CUSTOMER_SERVICE', 'Customer Service', 'Penanganan tiket layanan non-sales CS (AKAP, Bandara, Komplain, Kehilangan)', '["customer:view_cs_scope", "customer:create", "customer:update", "cs:ticket_create", "cs:manage", "master:read_cs"]'::jsonb)
ON CONFLICT (id) DO UPDATE SET 
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  permissions = EXCLUDED.permissions;
`;

export const SEED_SERVICES_SQL = `
INSERT INTO services (code, name, category, is_active) VALUES
('CW', 'Carter Wisata', 'SALES', true),
('AJK', 'Antar-Jemput Karyawan', 'SALES', true),
('HRC', 'Hibarent', 'SALES', true),
('HILOG', 'Hiba Logistik', 'SALES', true),
('HAM', 'Hibaindo Armada Motor', 'SALES', true),
('AKAP', 'AKAP', 'NON_SALES_CS', true),
('HIBA_BANDARA', 'Hiba Bandara', 'NON_SALES_CS', true),
('KOMPLAIN', 'Komplain', 'NON_SALES_CS', true),
('KEHILANGAN', 'Kehilangan', 'NON_SALES_CS', true),
('LAIN_LAIN', 'Lain-lain', 'SPECIAL', true)
ON CONFLICT (code) DO UPDATE SET 
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  is_active = EXCLUDED.is_active;
`;

export const SEED_LEAD_SOURCES_SQL = `
INSERT INTO lead_sources (code, name, default_origin_type, is_active) VALUES
('WEBSITE', 'Website', 'DIGITAL_MARKETING', true),
('INSTAGRAM', 'Instagram', 'DIGITAL_MARKETING', true),
('TIKTOK', 'TikTok', 'DIGITAL_MARKETING', true),
('FACEBOOK', 'Facebook', 'DIGITAL_MARKETING', true),
('YOUTUBE', 'YouTube', 'DIGITAL_MARKETING', true),
('GOOGLE', 'Google', 'DIGITAL_MARKETING', true),
('WHATSAPP', 'WhatsApp', 'DIGITAL_MARKETING', true),
('REFERRAL', 'Referral', 'OTHER', true),
('PARTNER', 'Partner', 'OTHER', true),
('OFFLINE', 'Offline', 'OTHER', true),
('SELF_SOURCED', 'Self Sourced', 'MARKETING_SELF_SOURCED', true)
ON CONFLICT (code) DO UPDATE SET 
  name = EXCLUDED.name,
  default_origin_type = EXCLUDED.default_origin_type,
  is_active = EXCLUDED.is_active;
`;

export const SEED_PIPELINE_STAGES_SQL = `
INSERT INTO pipeline_stages (id, code, name, stage_order, description, is_active) VALUES
('LEAD', 'LEAD', 'Lead', 1, 'Inbound lead awal belum terkualifikasi', true),
('PELUANG', 'PELUANG', 'Peluang', 2, 'Lead terverifikasi memiliki potensi kebutuhan riil', true),
('PENAWARAN', 'PENAWARAN', 'Penawaran', 3, 'Draft penawaran harga/proposal dikirim ke pelanggan', true),
('NEGOSIASI', 'NEGOSIASI', 'Negosiasi', 4, 'Tahap finalisasi harga, termin pembayaran, dan armada', true)
ON CONFLICT (code) DO UPDATE SET 
  name = EXCLUDED.name,
  stage_order = EXCLUDED.stage_order,
  description = EXCLUDED.description,
  is_active = EXCLUDED.is_active;
`;

export async function runAllSeeds(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(SEED_ROLES_SQL);
    await client.query(SEED_SERVICES_SQL);
    await client.query(SEED_LEAD_SOURCES_SQL);
    await client.query(SEED_PIPELINE_STAGES_SQL);
    await client.query('COMMIT');
    console.log('[SEED] All master data seeded idempotently.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
