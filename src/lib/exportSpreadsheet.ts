// src/lib/exportSpreadsheet.ts
import {
  MarketingReportExportPayload,
  ReportExportDataset,
  ReportExportLeadRow,
  ReportExportBookingRow,
} from '../types.ts';
import {
  formatBookingStatus,
  formatClosingAttributionStatus,
  formatCustomerClassification,
  formatCustomerType,
  formatInvoiceStatus,
  formatPipelineStage,
  formatPriority,
  formatSlaStatus,
} from './labels.ts';

export type ExportFileFormat = 'excel' | 'csv';

interface CellValue {
  type: 'string' | 'number';
  value: string | number;
  style?: 'currency' | 'percent' | 'integer';
}

interface ExportSheet {
  name: string;
  headers: string[];
  colWidths: number[];
  rows: CellValue[][];
  metaLines?: Array<[string, string]>;
}

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeSpreadsheetText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim();
  if (!cleaned) return '';
  if (FORMULA_PREFIX_REGEX.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

function escapeCsvCell(raw: string | number): string {
  const str = typeof raw === 'number' ? String(raw) : sanitizeSpreadsheetText(raw);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, ' ').trim();
  return cleaned.slice(0, 31) || 'Data';
}

function formatDateTimeId(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnlyId(raw?: string | null): string {
  if (!raw) return '-';
  const s = String(raw).slice(0, 10);
  const [y, m, d] = s.split('-');
  if (!y || !m || !d) return s;
  return `${d}/${m}/${y}`;
}

function sCell(val: unknown): CellValue {
  const text = sanitizeSpreadsheetText(val);
  return { type: 'string', value: text || '-' };
}

function nCell(val: unknown, style: 'currency' | 'percent' | 'integer' = 'integer'): CellValue {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return { type: 'number', value: 0, style };
  return { type: 'number', value: num, style };
}

function buildLeadSheet(leads: ReportExportLeadRow[], payload: MarketingReportExportPayload): ExportSheet {
  const headers = [
    'No',
    'ID Lead',
    'Tanggal Masuk',
    'Nama Kontak',
    'Perusahaan / Instansi',
    'Nama Pendaftar',
    'WhatsApp',
    'Tipe Pelanggan',
    'Layanan',
    'Sumber Lead',
    'Kelompok Asal',
    'Marketing Penanggung Jawab',
    'Lead Owner Awal',
    'Status Lead',
    'Status Closing',
    'Prioritas',
    'Status SLA',
    'Estimasi Budget (Rp)',
    'Nominal Closing (Rp)',
    'Jumlah Booking',
    'Tanggal Layanan',
    'Tanggal Selesai Layanan',
    'Lokasi Jemput',
    'Lokasi Tujuan',
    'Jumlah Penumpang',
    'Total Follow-Up',
    'Follow-Up Terakhir',
    'Respon Pertama',
    'Alasan Tidak Closing',
  ];

  const rows: CellValue[][] = leads.map((l, idx) => [
    nCell(idx + 1, 'integer'),
    sCell(l.leadNumber),
    sCell(formatDateTimeId(l.createdAt)),
    sCell(l.customerName),
    sCell(l.customerCompany || '-'),
    sCell(l.registeredName || '-'),
    sCell(l.whatsapp || '-'),
    sCell(formatCustomerType(l.customerType)),
    sCell(l.serviceName),
    sCell(l.sourceName),
    sCell(l.originGroupLabel),
    sCell(l.assignedToName || 'Belum Ditugaskan'),
    sCell(l.initialOwnerName || '-'),
    sCell(formatPipelineStage(l.effectiveStage)),
    sCell(l.bookingCount > 0 ? 'Sudah Closing' : l.effectiveStage === 'CLOSED_LOST' ? 'Tidak Closing' : 'Belum Closing'),
    sCell(formatPriority(l.priority)),
    sCell(formatSlaStatus(l.slaStatus)),
    nCell(l.budget ?? 0, 'currency'),
    nCell(l.bookedValue, 'currency'),
    nCell(l.bookingCount, 'integer'),
    sCell(formatDateOnlyId(l.serviceDate)),
    sCell(formatDateOnlyId(l.serviceEndDate)),
    sCell(l.locationOrigin || '-'),
    sCell(l.locationDestination || '-'),
    nCell(l.passengerCount ?? 0, 'integer'),
    nCell(l.followUpCount, 'integer'),
    sCell(formatDateTimeId(l.lastFollowUpAt)),
    sCell(formatDateTimeId(l.firstResponseAt)),
    sCell(l.lostReason || '-'),
  ]);

  return {
    name: 'Daftar Leads',
    headers,
    colWidths: [
      42, 118, 122, 145, 160, 135, 115, 125, 135, 115, 125, 150, 140, 135, 110, 85, 115, 125, 125, 95,
      105, 115, 145, 145, 95, 95, 122, 122, 170,
    ],
    rows,
    metaLines: [
      ['Laporan', payload.mode === 'PERSONAL' ? `Performa Pribadi (${payload.ownerName || '-'})` : 'Performa Marketing Hiba Group'],
      ['Layanan', payload.filters.serviceLabel],
      ['Periode', payload.filters.periodDescription],
      ['Filter Status Lead', payload.filters.leadStatusLabel],
      ['Total Baris Lead', String(leads.length)],
    ],
  };
}

function buildBookingSheet(bookings: ReportExportBookingRow[], payload: MarketingReportExportPayload): ExportSheet {
  const headers = [
    'No',
    'Nomor Booking',
    'ID Lead',
    'Kelompok Asal',
    'Nama Kontak',
    'Perusahaan / Instansi',
    'Nama Pendaftar Dokumen',
    'Klasifikasi Pelanggan',
    'Layanan',
    'Tanggal Booking',
    'Tanggal Layanan',
    'Tanggal Selesai Layanan',
    'Closing Owner',
    'Kontributor Pendukung',
    'Status Atribusi Closing',
    'Status Booking',
    'Nomor Invoice',
    'Tanggal Invoice',
    'Status Pembayaran',
    'Nomor Surat Jalan',
    'Nominal Booking (Rp)',
    'Total Terbayar (Rp)',
    'Sisa Tagihan (Rp)',
  ];

  const rows: CellValue[][] = bookings.map((b, idx) => [
    nCell(idx + 1, 'integer'),
    sCell(b.bookingNumber),
    sCell(b.leadNumber || '-'),
    sCell(b.originGroupLabel),
    sCell(b.customerName),
    sCell(b.customerCompany || '-'),
    sCell(b.registeredName || '-'),
    sCell(formatCustomerClassification(b.customerClassification)),
    sCell(b.serviceName),
    sCell(formatDateOnlyId(b.bookingDate)),
    sCell(formatDateOnlyId(b.serviceDate)),
    sCell(formatDateOnlyId(b.serviceEndDate)),
    sCell(b.closingOwnerName || '-'),
    sCell(b.coContributorName || '-'),
    sCell(formatClosingAttributionStatus(b.closingAttributionStatus)),
    sCell(formatBookingStatus(b.status)),
    sCell(b.invoiceNumber || '-'),
    sCell(formatDateOnlyId(b.invoiceDate)),
    sCell(formatInvoiceStatus(b.invoiceStatus)),
    sCell(b.suratJalanNumber || '-'),
    nCell(b.bookedValue, 'currency'),
    nCell(b.paidAmount, 'currency'),
    nCell(b.remainingAmount, 'currency'),
  ]);

  return {
    name: 'Booking & Pembayaran',
    headers,
    colWidths: [
      42, 122, 118, 125, 145, 160, 145, 125, 135, 105, 105, 115, 140, 135, 150, 110, 120, 105, 120, 120,
      130, 130, 130,
    ],
    rows,
    metaLines: [
      ['Laporan', payload.mode === 'PERSONAL' ? `Performa Pribadi (${payload.ownerName || '-'})` : 'Performa Marketing Hiba Group'],
      ['Layanan', payload.filters.serviceLabel],
      ['Periode', payload.filters.periodDescription],
      ...(payload.filters.originScopeLabel ? [['Sumber Lead', payload.filters.originScopeLabel] as [string, string]] : []),
      ['Total Transaksi Booking', String(bookings.length)],
    ],
  };
}

function buildSummarySheets(payload: MarketingReportExportPayload): ExportSheet[] {
  const sheets: ExportSheet[] = [];
  const bd = payload.summary.leadStatusBreakdown;

  const summaryRows: CellValue[][] = [
    [sCell('Ringkasan Filter & KPI Utama'), sCell(''), sCell('')],
    [sCell('Jenis Laporan'), sCell(payload.mode === 'PERSONAL' ? `Performa Pribadi (${payload.ownerName || '-'})` : 'Performa Marketing Perusahaan'), sCell('')],
    [sCell('Layanan'), sCell(payload.filters.serviceLabel), sCell('')],
    [sCell('Periode'), sCell(payload.filters.periodDescription), sCell('')],
    ...(payload.filters.originScopeLabel
      ? [[sCell('Sumber Lead'), sCell(payload.filters.originScopeLabel), sCell('')]]
      : []),
    [sCell('Filter Status Lead (Sheet Leads)'), sCell(payload.filters.leadStatusLabel), sCell('')],
    [sCell('Waktu Ekspor (WIB)'), sCell(formatDateTimeId(payload.generatedAt)), sCell('')],
    [sCell(''), sCell(''), sCell('')],
    [sCell('Total Leads'), nCell(payload.summary.totalLeads, 'integer'), sCell('Total prospek masuk pada filter aktif')],
    ...(payload.mode === 'PERSONAL'
      ? [[sCell('Lead Aktif (Dalam Proses)'), nCell(payload.summary.activeLeads ?? 0, 'integer'), sCell('Lead yang belum closing / belum lost')]]
      : []),
    [sCell('Total Closing'), nCell(payload.summary.totalClosing, 'integer'), sCell('Transaksi booking aktif (non-cancelled)')],
    [sCell('Total Nominal Closing (Rp)'), nCell(payload.summary.totalNominal, 'currency'), sCell('Akumulasi nilai deal closing')],
    [sCell('Conversion Rate (%)'), nCell(payload.summary.conversionRate, 'percent'), sCell('Closing dibagi Total Leads')],
    ...(payload.mode === 'PERSONAL'
      ? [
          [sCell('Rata-rata Nilai per Lead (Rp)'), nCell(payload.summary.nilaiPerLead ?? 0, 'currency'), sCell('Nominal Closing dibagi Total Leads')],
          [sCell('Rata-rata Nilai per Closing (Rp)'), nCell(payload.summary.averageDealValue ?? 0, 'currency'), sCell('Nominal Closing dibagi Total Closing')],
        ]
      : []),
    [sCell(''), sCell(''), sCell('')],
    [sCell('Distribusi Status Lead (Pada Layanan & Periode Aktif)'), sCell('Jumlah'), sCell('Keterangan')],
    [sCell('Lead (Inbound Awal)'), nCell(bd.LEAD, 'integer'), sCell('Belum diproses ke tahap peluang')],
    [sCell('Peluang'), nCell(bd.PELUANG, 'integer'), sCell('Prospek terkualifikasi')],
    [sCell('Penawaran (SPH)'), nCell(bd.PENAWARAN, 'integer'), sCell('Sudah dikirim penawaran harga')],
    [sCell('Negosiasi'), nCell(bd.NEGOSIASI, 'integer'), sCell('Proses finalisasi harga & jadwal')],
    [sCell('Closing Berhasil (Closed Won)'), nCell(bd.CLOSED_WON, 'integer'), sCell('Memiliki booking valid')],
    [sCell('Tidak Closing (Closed Lost)'), nCell(bd.CLOSED_LOST, 'integer'), sCell('Berhenti / dibatalkan prospek')],
  ];

  if (payload.mode === 'PERSONAL' && payload.originComparison) {
    const adm = payload.originComparison.adminLeads;
    const slf = payload.originComparison.selfSourced;
    summaryRows.push(
      [sCell(''), sCell(''), sCell('')],
      [sCell('Perbandingan Lead Digital vs Lead Pribadi'), sCell('Lead Digital'), sCell('Lead Pribadi (Mandiri)')],
      [sCell('Total Leads'), nCell(adm.totalLeads, 'integer'), nCell(slf.totalLeads, 'integer')],
      [sCell('Lead Aktif'), nCell(adm.activeLeads, 'integer'), nCell(slf.activeLeads, 'integer')],
      [sCell('Total Closing'), nCell(adm.totalClosing, 'integer'), nCell(slf.totalClosing, 'integer')],
      [sCell('Nominal Closing (Rp)'), nCell(adm.totalNominal, 'currency'), nCell(slf.totalNominal, 'currency')],
      [sCell('Conversion Rate (%)'), nCell(adm.conversionRate, 'percent'), nCell(slf.conversionRate, 'percent')]
    );
  }

  sheets.push({
    name: 'Ringkasan KPI',
    headers: ['Indikator / Metrik', 'Nilai Utama', 'Keterangan / Pembanding'],
    colWidths: [230, 155, 240],
    rows: summaryRows,
  });

  if (payload.mode === 'GLOBAL' && payload.marketerRanking && payload.marketerRanking.length > 0) {
    sheets.push({
      name: 'Peringkat Marketing',
      headers: [
        'Peringkat',
        'Nama Marketing',
        'Divisi / Jabatan',
        'Total Leads',
        'Closing',
        'CR (%)',
        'Nominal Closing (Rp)',
        'Nilai / Lead (Rp)',
        'Skor',
        'Status Ambang (>=100 Leads)',
      ],
      colWidths: [75, 165, 185, 85, 80, 75, 145, 130, 65, 165],
      rows: payload.marketerRanking.map((m) => [
        sCell(m.rank !== null ? `#${m.rank}` : 'Sampel Kecil'),
        sCell(m.name),
        sCell(m.department || '-'),
        nCell(m.leads, 'integer'),
        nCell(m.closing, 'integer'),
        nCell(m.cr, 'percent'),
        nCell(m.nominal, 'currency'),
        nCell(m.nilaiPerLead, 'currency'),
        nCell(m.score, 'integer'),
        sCell(m.meetsThreshold ? 'Memenuhi Ambang' : 'Belum Memenuhi Ambang'),
      ]),
    });
  }

  if (payload.monthlyTrend && payload.monthlyTrend.length > 0) {
    if (payload.mode === 'PERSONAL') {
      sheets.push({
        name: 'Tren Bulanan',
        headers: [
          'Bulan',
          'Digital Leads',
          'Digital Closing',
          'Digital Nominal (Rp)',
          'Mandiri Leads',
          'Mandiri Closing',
          'Mandiri Nominal (Rp)',
          'Total Leads',
          'Total Closing',
          'Total Nominal (Rp)',
          'CR (%)',
        ],
        colWidths: [115, 90, 95, 135, 90, 95, 135, 85, 90, 140, 75],
        rows: payload.monthlyTrend.map((m) => [
          sCell(m.fullLabel),
          nCell(m.adminLeads ?? 0, 'integer'),
          nCell(m.adminClosing ?? 0, 'integer'),
          nCell(m.adminNominal ?? 0, 'currency'),
          nCell(m.selfLeads ?? 0, 'integer'),
          nCell(m.selfClosing ?? 0, 'integer'),
          nCell(m.selfNominal ?? 0, 'currency'),
          nCell(m.leads, 'integer'),
          nCell(m.closing, 'integer'),
          nCell(m.nominal, 'currency'),
          nCell(m.conversionRate, 'percent'),
        ]),
      });
    } else {
      sheets.push({
        name: 'Tren Bulanan',
        headers: ['Bulan', 'Leads', 'Closing', 'Nominal Closing (Rp)', 'Conversion Rate (%)'],
        colWidths: [125, 90, 90, 150, 125],
        rows: payload.monthlyTrend.map((m) => [
          sCell(m.fullLabel),
          nCell(m.leads, 'integer'),
          nCell(m.closing, 'integer'),
          nCell(m.nominal, 'currency'),
          nCell(m.conversionRate, 'percent'),
        ]),
      });
    }
  }

  return sheets;
}

function renderSpreadsheetMlXml(sheets: ExportSheet[]): string {
  const worksheetBlocks = sheets
    .map((sheet) => {
      const sheetName = sanitizeSheetName(sheet.name);
      const colDefs = sheet.colWidths
        .map((w) => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`)
        .join('');

      const metaRowsXml = (sheet.metaLines || [])
        .map(
          ([k, v]) => `
        <Row>
          <Cell ss:StyleID="sMetaKey"><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetText(k))}</Data></Cell>
          <Cell ss:StyleID="sMetaVal"><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetText(v))}</Data></Cell>
        </Row>`
        )
        .join('');

      const spacerRowXml = sheet.metaLines && sheet.metaLines.length > 0 ? '<Row></Row>' : '';

      const headerRowXml = `
        <Row ss:Height="24">
          ${sheet.headers
            .map(
              (h) =>
                `<Cell ss:StyleID="sHeader"><Data ss:Type="String">${escapeXml(sanitizeSpreadsheetText(h))}</Data></Cell>`
            )
            .join('')}
        </Row>`;

      const dataRowsXml =
        sheet.rows.length === 0
          ? `<Row><Cell ss:StyleID="sEmpty"><Data ss:Type="String">Tidak ada data pada filter yang dipilih.</Data></Cell></Row>`
          : sheet.rows
              .map((row) => {
                const cellsXml = row
                  .map((cell) => {
                    if (cell.type === 'number') {
                      const styleId =
                        cell.style === 'currency'
                          ? 'sCurrency'
                          : cell.style === 'percent'
                          ? 'sPercent'
                          : 'sInt';
                      return `<Cell ss:StyleID="${styleId}"><Data ss:Type="Number">${Number(cell.value)}</Data></Cell>`;
                    }
                    return `<Cell ss:StyleID="sText"><Data ss:Type="String">${escapeXml(cell.value)}</Data></Cell>`;
                  })
                  .join('');
                return `<Row>${cellsXml}</Row>`;
              })
              .join('');

      return `
  <Worksheet ss:Name="${escapeXml(sheetName)}">
    <Table>
      ${colDefs}
      ${metaRowsXml}
      ${spacerRowXml}
      ${headerRowXml}
      ${dataRowsXml}
    </Table>
  </Worksheet>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:html="http://www.w3.org/TR/REC-html40">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Alignment ss:Vertical="Center"/>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0F172A"/>
    </Style>
    <Style ss:ID="sHeader">
      <Alignment ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#334155"/>
      </Borders>
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="sMetaKey">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#334155"/>
      <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="sMetaVal">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0F172A"/>
      <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="sText">
      <Alignment ss:Vertical="Center"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
    </Style>
    <Style ss:ID="sInt">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
      <NumberFormat ss:Format="#,##0"/>
    </Style>
    <Style ss:ID="sCurrency">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
      <NumberFormat ss:Format="#,##0"/>
    </Style>
    <Style ss:ID="sPercent">
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
      </Borders>
      <NumberFormat ss:Format="0.0"/>
    </Style>
    <Style ss:ID="sEmpty">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#64748B"/>
    </Style>
  </Styles>
  ${worksheetBlocks}
</Workbook>`;
}

function renderCsvString(sheets: ExportSheet[]): string {
  const blocks: string[] = [];
  const multiple = sheets.length > 1;

  for (const sheet of sheets) {
    const lines: string[] = [];
    if (multiple) {
      lines.push(escapeCsvCell(`[BAGIAN: ${sheet.name}]`));
    }
    if (sheet.metaLines && sheet.metaLines.length > 0 && multiple) {
      for (const [k, v] of sheet.metaLines) {
        lines.push(`${escapeCsvCell(k)},${escapeCsvCell(v)}`);
      }
    }
    lines.push(sheet.headers.map((h) => escapeCsvCell(h)).join(','));
    if (sheet.rows.length === 0) {
      lines.push(escapeCsvCell('Tidak ada data pada filter yang dipilih.'));
    } else {
      for (const row of sheet.rows) {
        lines.push(row.map((c) => escapeCsvCell(c.value)).join(','));
      }
    }
    blocks.push(lines.join('\r\n'));
  }

  return `\uFEFF${blocks.join('\r\n\r\n')}`;
}

export function buildExportFileContent(
  payload: MarketingReportExportPayload,
  datasets: ReportExportDataset[],
  format: ExportFileFormat
): {
  content: string;
  mimeType: string;
  filename: string;
  sheetCount: number;
  totalRows: number;
} {
  const sheets: ExportSheet[] = [];

  if (datasets.includes('summary')) {
    sheets.push(...buildSummarySheets(payload));
  }
  if (datasets.includes('leads')) {
    sheets.push(buildLeadSheet(payload.leads, payload));
  }
  if (datasets.includes('bookings')) {
    sheets.push(buildBookingSheet(payload.bookings, payload));
  }

  const serviceSlug = (payload.filters.serviceCode || 'all').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const statusSlug = (payload.filters.leadStatus || 'all').toLowerCase();
  const dateStamp = new Date().toISOString().slice(0, 10);
  const prefix = payload.mode === 'PERSONAL' ? 'laporan-pribadi-marketing' : 'laporan-performa-marketing';
  const ext = format === 'excel' ? 'xls' : 'csv';
  const filename = `${prefix}-${serviceSlug}-${statusSlug}-${dateStamp}.${ext}`;

  const content = format === 'excel' ? renderSpreadsheetMlXml(sheets) : renderCsvString(sheets);
  const mimeType =
    format === 'excel'
      ? 'application/vnd.ms-excel;charset=utf-8'
      : 'text/csv;charset=utf-8';

  const totalRows = sheets.reduce((sum, sh) => sum + sh.rows.length, 0);

  return {
    content,
    mimeType,
    filename,
    sheetCount: sheets.length,
    totalRows,
  };
}

export function downloadExportFile(
  payload: MarketingReportExportPayload,
  datasets: ReportExportDataset[],
  format: ExportFileFormat
): { filename: string; sheetCount: number; totalRows: number } {
  const built = buildExportFileContent(payload, datasets, format);
  const blob = new Blob([built.content], { type: built.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = built.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {
    filename: built.filename,
    sheetCount: built.sheetCount,
    totalRows: built.totalRows,
  };
}
