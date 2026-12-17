// src/components/reports/MarketingPerformanceView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApi } from '../../lib/api.ts';
import {
  AuthProfile,
  MarketAnalysisItem,
  MarketingPerformanceReport,
} from '../../types.ts';
import {
  RefreshCw,
  Download,
  FileSpreadsheet,
  AlertTriangle,
  Calendar,
  TrendingUp,
} from 'lucide-react';
import { ExportReportModal } from './ExportReportModal.tsx';

interface MarketingPerformanceViewProps {
  profile: AuthProfile;
  refreshSignal?: number;
}

type PeriodMode = 'all' | 'year' | '3m' | '6m' | 'custom';

function formatCompactIdr(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return '0';
  if (num >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} M`;
  }
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toLocaleString('id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} jt`;
  }
  if (num >= 1_000) {
    return `${Math.round(num / 1_000).toLocaleString('id-ID')} rb`;
  }
  return num.toLocaleString('id-ID');
}

function formatMillions(value: number): string {
  const num = Number(value || 0);
  if (num === 0) return '0';
  return (num / 1_000_000).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatInt(value: number): string {
  return Number(value || 0).toLocaleString('id-ID');
}

function formatPct(value: number): string {
  return `${Number(value || 0).toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MarketBreakdownCard: React.FC<{
  title: string;
  items: MarketAnalysisItem[];
  emptyMessage?: string;
}> = ({ title, items, emptyMessage = 'Belum ada data untuk kategori ini.' }) => {
  const maxPct = useMemo(
    () => items.reduce((m, it) => Math.max(m, it.pct), 0),
    [items]
  );

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
        {title}
      </h3>
      {items.length === 0 ? (
        <div className="py-6 text-xs text-slate-500 dark:text-slate-400">
          {emptyMessage}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 text-left font-medium">Kategori</th>
                <th className="py-2 px-2 text-right font-medium whitespace-nowrap">Leads</th>
                <th className="py-2 px-2 text-right font-medium whitespace-nowrap">% leads</th>
                <th className="py-2 px-2 text-right font-medium whitespace-nowrap">Closing</th>
                <th className="py-2 pl-2 text-right font-medium whitespace-nowrap">CR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {items.map((item) => {
                const barWidth = maxPct > 0 ? Math.max(4, Math.round((item.pct / maxPct) * 100)) : 0;
                return (
                  <tr
                    key={item.key}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2 pr-3 text-slate-800 dark:text-slate-200 font-medium">
                      {item.label}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatInt(item.leads)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-400">
                      <div className="inline-flex items-center justify-end gap-2 min-w-[78px]">
                        <span>{formatPct(item.pct)}</span>
                        <span className="w-9 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden inline-block shrink-0">
                          <span
                            className="block h-full rounded-full bg-blue-500 dark:bg-blue-400"
                            style={{ width: `${barWidth}%` }}
                          />
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatInt(item.closing)}
                    </td>
                    <td className="py-2 pl-2 text-right tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      {formatPct(item.cr)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const MarketingPerformanceView: React.FC<MarketingPerformanceViewProps> = ({
  profile,
  refreshSignal = 0,
}) => {
  const [report, setReport] = useState<MarketingPerformanceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [serviceId, setServiceId] = useState<string>('ALL');
  const [period, setPeriod] = useState<PeriodMode>('all');
  const [year, setYear] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const loadReport = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else if (!report) {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('serviceId', serviceId);
        params.set('period', period);
        params.set('year', year);
        if (period === 'custom') {
          if (startDate) params.set('startDate', startDate);
          if (endDate) params.set('endDate', endDate);
        }
        const res = await fetchApi<MarketingPerformanceReport>(
          `/api/reports/marketing-performance?${params.toString()}`
        );
        setReport(res);
      } catch (err: any) {
        setError(err.message || 'Gagal memuat laporan performa marketing.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [serviceId, period, year, startDate, endDate]
  );

  useEffect(() => {
    loadReport(false);
  }, [loadReport, profile.id, profile.roleId, refreshSignal]);

  // Default selected month to the latest available month
  useEffect(() => {
    if (!report || report.monthlyPerformance.length === 0) return;
    const exists = report.monthlyPerformance.some((m) => m.monthKey === selectedMonthKey);
    if (!exists) {
      setSelectedMonthKey(
        report.monthlyPerformance[report.monthlyPerformance.length - 1].monthKey
      );
    }
  }, [report, selectedMonthKey]);

  const activeMonthData = useMemo(() => {
    if (!report || report.monthlyPerformance.length === 0) return null;
    return (
      report.monthlyPerformance.find((m) => m.monthKey === selectedMonthKey) ||
      report.monthlyPerformance[report.monthlyPerformance.length - 1]
    );
  }, [report, selectedMonthKey]);

  const handleDownloadSnapshot = () => {
    if (!report) return;
    const nowText = new Date(report.generatedAt).toLocaleString('id-ID');
    const dateStamp = new Date().toISOString().slice(0, 10);

    const renderMarketerRowsHtml = (rows: MarketingPerformanceReport['periodRanking']['ranked']) => {
      if (rows.length === 0) {
        return `<tr><td colspan="7" style="padding:14px;color:#64748b;text-align:center;">Belum ada marketing yang memenuhi ambang minimal leads pada periode ini.</td></tr>`;
      }
      return rows
        .map(
          (m, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${escapeHtml(m.name)}</strong></td>
            <td class="num">${formatInt(m.leads)}</td>
            <td class="num">${formatInt(m.closing)}</td>
            <td class="num">${formatPct(m.cr)}</td>
            <td class="num">${escapeHtml(formatCompactIdr(m.nilaiPerLead))}</td>
            <td class="num"><strong>${m.score}</strong></td>
          </tr>`
        )
        .join('');
    };

    const renderBreakdownTableHtml = (title: string, items: MarketAnalysisItem[]) => {
      const rowsHtml =
        items.length === 0
          ? `<tr><td colspan="5" style="padding:12px;color:#64748b;">Belum ada data.</td></tr>`
          : items
              .map(
                (it) => `
                <tr>
                  <td>${escapeHtml(it.label)}</td>
                  <td class="num">${formatInt(it.leads)}</td>
                  <td class="num">${formatPct(it.pct)}</td>
                  <td class="num">${formatInt(it.closing)}</td>
                  <td class="num">${formatPct(it.cr)}</td>
                </tr>`
              )
              .join('');

      return `
        <div class="card">
          <h3>${escapeHtml(title)}</h3>
          <table>
            <thead>
              <tr><th>Kategori</th><th class="num">Leads</th><th class="num">% leads</th><th class="num">Closing</th><th class="num">CR</th></tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`;
    };

    const trendRowsHtml = report.monthlyTrend
      .map(
        (m) => `
        <tr>
          <td>${escapeHtml(m.fullLabel)}</td>
          <td class="num">${formatInt(m.leads)}</td>
          <td class="num">${formatInt(m.closing)}</td>
          <td class="num">${escapeHtml(formatMillions(m.nominal))} jt</td>
          <td class="num">${formatPct(m.conversionRate)}</td>
        </tr>`
      )
      .join('');

    const activeServiceLabel = report.filters.selectedService
      ? report.filters.selectedService.name
      : 'Semua Layanan Hiba';
    const serviceSlug = report.filters.selectedService
      ? report.filters.selectedService.code.toLowerCase()
      : 'semua-layanan';

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Snapshot Performa Marketing (${escapeHtml(activeServiceLabel)}) - HIBA LOS (${escapeHtml(dateStamp)})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 28px; line-height: 1.5; }
    .wrap { max-width: 1120px; margin: 0 auto; }
    h1 { margin: 0 0 6px; font-size: 22px; color: #fff; }
    .meta { color: #94a3b8; font-size: 13px; margin-bottom: 20px; }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 20px; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    .kpi-label { font-size: 12px; color: #94a3b8; margin-bottom: 6px; }
    .kpi-val { font-size: 26px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
    h2 { font-size: 16px; margin: 0 0 10px; color: #fff; }
    h3 { font-size: 14px; margin: 0 0 10px; color: #f8fafc; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #1f2937; text-align: left; }
    th { color: #94a3b8; font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .note { font-size: 12px; color: #94a3b8; margin-top: 10px; }
    @media (max-width: 768px) { .kpis, .grid2 { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Performa Marketing – ${escapeHtml(activeServiceLabel)}</h1>
    <div class="meta">Snapshot diunduh pada ${escapeHtml(nowText)} · Sumber: Cloud SQL HIBA LOS · Layanan: ${escapeHtml(activeServiceLabel)} · Periode Peringkat: ${escapeHtml(report.periodRanking.periodDescription)}</div>

    <div class="kpis">
      <div class="card"><div class="kpi-label">Total leads</div><div class="kpi-val">${formatInt(report.summary.totalLeads)}</div></div>
      <div class="card"><div class="kpi-label">Closing</div><div class="kpi-val">${formatInt(report.summary.totalClosing)}</div></div>
      <div class="card"><div class="kpi-label">Nominal closing</div><div class="kpi-val">${escapeHtml(formatCompactIdr(report.summary.totalNominal))}</div></div>
      <div class="card"><div class="kpi-label">Conversion rate</div><div class="kpi-val">${formatPct(report.summary.conversionRate)}</div></div>
    </div>

    <div class="card">
      <h2>Tren Bulanan</h2>
      <table>
        <thead><tr><th>Bulan</th><th class="num">Leads</th><th class="num">Closing</th><th class="num">Nominal</th><th class="num">CR</th></tr></thead>
        <tbody>${trendRowsHtml}</tbody>
      </table>
    </div>

    <div class="card">
      <h2>Peringkat Marketing (${escapeHtml(report.periodRanking.periodDescription)})</h2>
      <table>
        <thead><tr><th>#</th><th>Marketing</th><th class="num">Leads</th><th class="num">Closing</th><th class="num">CR</th><th class="num">Nilai/lead</th><th class="num">Skor</th></tr></thead>
        <tbody>${renderMarketerRowsHtml(report.periodRanking.ranked)}</tbody>
      </table>
      ${
        report.periodRanking.smallSample.length > 0
          ? `<div class="note">Sampel kecil (&lt;${report.thresholds.periodMinLeads} leads, tidak diperingkat): ${report.periodRanking.smallSample
              .map((m) => `${escapeHtml(m.name)} ${m.closing}/${m.leads}`)
              .join(', ')}</div>`
          : ''
      }
    </div>

    <div class="grid2">
      ${renderBreakdownTableHtml('Kapasitas & Tipe Armada', report.marketAnalysis.fleetTypes)}
      ${renderBreakdownTableHtml('Titik Jemput', report.marketAnalysis.pickupLocations)}
      ${renderBreakdownTableHtml('Tujuan', report.marketAnalysis.destinations)}
      ${renderBreakdownTableHtml('Durasi Perjalanan / Kontrak', report.marketAnalysis.durations)}
      ${renderBreakdownTableHtml('Bulan Jadwal Layanan', report.marketAnalysis.travelMonths)}
      ${renderBreakdownTableHtml('Jenis Keperluan', report.marketAnalysis.tripPurposes)}
      ${renderBreakdownTableHtml('Tipe Pelanggan', report.marketAnalysis.customerTypes)}
      ${renderBreakdownTableHtml('Sumber Leads', report.marketAnalysis.leadSources)}
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `performa-marketing-${serviceSlug}-${dateStamp}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  if (loading && !report) {
    return (
      <div className="space-y-6">
        <div className="h-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error && !report) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200">
        <div className="flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <div className="text-sm font-bold">Gagal Memuat Laporan Performa Marketing</div>
        </div>
        <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">{error}</p>
        <button
          type="button"
          onClick={() => loadReport(true)}
          className="mt-4 px-4 py-2 rounded-lg bg-rose-100 dark:bg-rose-900/60 hover:bg-rose-200 dark:hover:bg-rose-900 text-rose-800 dark:text-rose-100 text-xs font-semibold transition cursor-pointer"
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  if (!report) return null;

  const trend = report.monthlyTrend;
  const maxTrendLeads = Math.max(1, ...trend.map((m) => m.leads));
  const maxTrendClosing = Math.max(1, ...trend.map((m) => m.closing));
  const maxBarScale = Math.max(maxTrendLeads, maxTrendClosing, 1);
  const maxTrendCr = Math.max(10, ...trend.map((m) => m.conversionRate));

  const chartSvgWidth = Math.max(640, trend.length * 76);
  const chartSvgHeight = 190;
  const padLeft = 24;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 14;
  const plotW = chartSvgWidth - padLeft - padRight;
  const plotH = chartSvgHeight - padTop - padBottom;
  const colWidth = trend.length > 0 ? plotW / trend.length : plotW;

  const crPoints = trend.map((m, i) => {
    const cx = padLeft + i * colWidth + colWidth / 2;
    const cy = padTop + plotH - (m.conversionRate / maxTrendCr) * (plotH * 0.85);
    return { x: cx, y: cy, item: m };
  });

  const crPath =
    crPoints.length > 1
      ? crPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';

  const hoveredMonth = hoveredMonthKey
    ? trend.find((m) => m.monthKey === hoveredMonthKey) || null
    : null;

  return (
    <div className="space-y-5">
      {/* 1. Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
            Performa Marketing – {report.filters.selectedService ? report.filters.selectedService.name : 'Semua Layanan Hiba'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sumber: Database HIBA LOS · Leads dihitung dari penugasan marketing, Closing dari Closing Owner (tanggal booking)
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap xl:flex-nowrap items-stretch sm:items-center gap-2 shrink-0 w-full xl:w-auto">
          <select
            aria-label="Pilih Tipe Layanan Hiba"
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            className="w-full sm:w-auto sm:min-w-[175px] h-10 sm:h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="ALL">Semua Layanan Hiba</option>
            {report.filters.availableServices.map((srv) => (
              <option key={srv.id} value={srv.id}>
                {srv.name}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadReport(true)}
              disabled={refreshing}
              className="inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Memuat...' : 'Muat ulang'}</span>
            </button>

            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Ekspor Excel / CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadSnapshot}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh snapshot (HTML)</span>
            </button>
          </div>
        </div>
      </div>

      {/* 1b. Service Type Switcher Buttons (Dedicated Separation per Hiba Service) */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Tipe Layanan Hiba
          </span>
          {report.filters.selectedService && (
            <button
              type="button"
              onClick={() => setServiceId('ALL')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Tampilkan Semua Layanan
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setServiceId('ALL')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
              serviceId === 'ALL'
                ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Semua Layanan ({formatInt(report.filters.serviceSummaries.reduce((sum, s) => sum + s.leads, 0))})
          </button>

          {report.filters.serviceSummaries.map((srv) => {
            const isActive = serviceId === srv.id;
            return (
              <button
                key={srv.id}
                type="button"
                onClick={() => setServiceId(srv.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  isActive
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {srv.name} ({formatInt(srv.leads)})
              </button>
            );
          })}
        </div>

        {report.filters.selectedService ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Data terpisah khusus layanan{' '}
            <strong className="text-slate-800 dark:text-slate-200">{report.filters.selectedService.name}</strong>
            {report.filters.teamDivisionLabel ? (
              <>
                {' · '}Tim Marketing disaring pada divisi{' '}
                <strong className="text-slate-800 dark:text-slate-200">{report.filters.teamDivisionLabel}</strong>{' '}
                agar tidak bercampur dengan marketing layanan lain.
              </>
            ) : (
              ' · Menampilkan hanya marketing yang menangani transaksi pada layanan ini.'
            )}
          </p>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan gabungan seluruh layanan Hiba. Klik salah satu tombol layanan di atas atau pilih melalui dropdown untuk memisahkan data dan tim marketing per layanan.
          </p>
        )}
      </div>

      {/* 2. Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total leads
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatInt(report.summary.totalLeads)}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Closing
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatInt(report.summary.totalClosing)}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Nominal closing
          </div>
          <div
            className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words"
            title={`Rp ${formatInt(report.summary.totalNominal)}`}
          >
            {formatCompactIdr(report.summary.totalNominal)}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Conversion rate
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatPct(report.summary.conversionRate)}
          </div>
        </div>
      </div>

      {/* 3. Tren Bulanan Combo Chart + Bottom Data Matrix */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tren bulanan: leads (batang muda), closing (batang biru tua), dan conversion rate (garis hijau). Baris bawah: leads, closing, dan nominal closing (juta Rp)
            </h3>
          </div>
          {hoveredMonth && (
            <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
              <span className="font-semibold">{hoveredMonth.fullLabel}:</span>{' '}
              {formatInt(hoveredMonth.leads)} leads · {formatInt(hoveredMonth.closing)} closing ·{' '}
              {formatMillions(hoveredMonth.nominal)} jt · CR {formatPct(hoveredMonth.conversionRate)}
            </div>
          )}
        </div>

        {trend.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada data tren bulanan pada filter layanan ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: `${Math.max(640, trend.length * 76)}px` }}>
              {/* SVG Combo Chart */}
              <svg
                viewBox={`0 0 ${chartSvgWidth} ${chartSvgHeight}`}
                className="w-full h-48 overflow-visible"
                role="img"
                aria-label="Grafik tren bulanan leads, closing, dan conversion rate"
              >
                {/* Baseline */}
                <line
                  x1={padLeft}
                  y1={padTop + plotH}
                  x2={chartSvgWidth - padRight}
                  y2={padTop + plotH}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />

                {/* Horizontal faint guide lines */}
                {[0.25, 0.5, 0.75].map((ratio) => (
                  <line
                    key={ratio}
                    x1={padLeft}
                    y1={padTop + plotH * ratio}
                    x2={chartSvgWidth - padRight}
                    y2={padTop + plotH * ratio}
                    className="stroke-slate-100 dark:stroke-slate-800/60"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                ))}

                {/* Bars */}
                {trend.map((m, idx) => {
                  const centerX = padLeft + idx * colWidth + colWidth / 2;
                  const barW = Math.min(20, Math.max(10, colWidth * 0.24));
                  const gap = 3;
                  const leadsH = (m.leads / maxBarScale) * (plotH * 0.9);
                  const closingH = (m.closing / maxBarScale) * (plotH * 0.9);
                  const leadsY = padTop + plotH - leadsH;
                  const closingY = padTop + plotH - closingH;

                  return (
                    <g
                      key={m.monthKey}
                      onMouseEnter={() => setHoveredMonthKey(m.monthKey)}
                      onMouseLeave={() => setHoveredMonthKey(null)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={padLeft + idx * colWidth}
                        y={padTop}
                        width={colWidth}
                        height={plotH}
                        fill="transparent"
                      />
                      <rect
                        x={centerX - barW - gap / 2}
                        y={leadsY}
                        width={barW}
                        height={Math.max(leadsH, m.leads > 0 ? 3 : 0)}
                        rx={3}
                        className="fill-sky-300/85 dark:fill-sky-400/50 transition-opacity hover:opacity-90"
                      />
                      <rect
                        x={centerX + gap / 2}
                        y={closingY}
                        width={barW}
                        height={Math.max(closingH, m.closing > 0 ? 3 : 0)}
                        rx={3}
                        className="fill-blue-600 dark:fill-blue-500 transition-opacity hover:opacity-90"
                      />
                    </g>
                  );
                })}

                {/* CR% Line */}
                {crPath && (
                  <path
                    d={crPath}
                    fill="none"
                    className="stroke-emerald-600 dark:stroke-emerald-400"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* CR% Points & Labels */}
                {crPoints.map(({ x, y, item }) => (
                  <g
                    key={`cr-${item.monthKey}`}
                    onMouseEnter={() => setHoveredMonthKey(item.monthKey)}
                    onMouseLeave={() => setHoveredMonthKey(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={x}
                      cy={y}
                      r={3.5}
                      className="fill-emerald-600 dark:fill-emerald-400 stroke-white dark:stroke-slate-900"
                      strokeWidth={1.5}
                    />
                    <text
                      x={x}
                      y={y - 9}
                      textAnchor="middle"
                      className="fill-emerald-700 dark:fill-emerald-300 text-[10px] font-semibold tabular-nums"
                    >
                      {formatPct(item.conversionRate)}
                    </text>
                  </g>
                ))}
              </svg>

              {/* Aligned Bottom Table: Month headers + Leads + Closing + Nominal (Jt) */}
              <div
                className="grid items-center text-[11px] border-t border-slate-200 dark:border-slate-800 pt-2.5 mt-1 gap-y-1.5"
                style={{
                  gridTemplateColumns: `88px repeat(${trend.length}, minmax(56px, 1fr))`,
                }}
              >
                <div className="text-slate-400 dark:text-slate-500 font-medium" />
                {trend.map((m) => (
                  <div
                    key={`lbl-${m.monthKey}`}
                    className="text-center font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {m.label}
                  </div>
                ))}

                <div className="text-slate-500 dark:text-slate-400 font-medium">Leads</div>
                {trend.map((m) => (
                  <div
                    key={`ld-${m.monthKey}`}
                    className="text-center tabular-nums text-slate-600 dark:text-slate-300"
                  >
                    {formatInt(m.leads)}
                  </div>
                ))}

                <div className="text-blue-600 dark:text-blue-400 font-medium">Closing</div>
                {trend.map((m) => (
                  <div
                    key={`cl-${m.monthKey}`}
                    className="text-center tabular-nums font-semibold text-blue-600 dark:text-blue-400"
                  >
                    {formatInt(m.closing)}
                  </div>
                ))}

                <div className="text-slate-500 dark:text-slate-400 font-medium">Nominal (Jt)</div>
                {trend.map((m) => (
                  <div
                    key={`nm-${m.monthKey}`}
                    className="text-center tabular-nums text-slate-700 dark:text-slate-200"
                  >
                    {formatMillions(m.nominal)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4. Insight Otomatis */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Insight otomatis</span>
        </h3>
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">Skor tertinggi:</span>{' '}
            {report.insights.topRanked ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.topRanked.name}</strong>{' '}
                (skor {report.insights.topRanked.score}, nominal {formatCompactIdr(report.insights.topRanked.nominal)},{' '}
                {formatCompactIdr(report.insights.topRanked.nilaiPerLead)} per lead; {formatInt(report.insights.topRanked.closing)} closing dari{' '}
                {formatInt(report.insights.topRanked.leads)} leads, CR {formatPct(report.insights.topRanked.cr)}).
              </>
            ) : (
              <span>
                Belum ada marketing yang mencapai batas minimal {report.thresholds.periodMinLeads} leads pada periode{' '}
                {report.periodRanking.periodDescription.toLowerCase()}.
              </span>
            )}
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">Nominal closing terbesar:</span>{' '}
            {report.insights.topNominalMarketer ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.topNominalMarketer.name}</strong>{' '}
                dengan {formatCompactIdr(report.insights.topNominalMarketer.nominal)} ({formatInt(report.insights.topNominalMarketer.closing)} closing dari{' '}
                {formatInt(report.insights.topNominalMarketer.leads)} leads).
              </>
            ) : (
              <span>Belum ada transaksi closing pada periode ini.</span>
            )}
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">
              Bulan dengan CR terbaik{report.insights.bestCrHasMinSample ? ' (≥100 leads)' : ''}:
            </span>{' '}
            {report.insights.bestCrMonth ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.bestCrMonth.fullLabel}</strong>{' '}
                ({formatPct(report.insights.bestCrMonth.conversionRate)}).
              </>
            ) : (
              <span>Belum tersedia.</span>
            )}{' '}
            {report.insights.bestNominalMonth && (
              <>
                <span className="font-semibold text-slate-900 dark:text-white">Nominal tertinggi:</span>{' '}
                <strong className="text-slate-900 dark:text-white">{report.insights.bestNominalMonth.fullLabel}</strong>{' '}
                ({formatCompactIdr(report.insights.bestNominalMonth.nominal)}).
              </>
            )}
          </li>
        </ul>
      </section>

      {/* 5. Peringkat Marketing */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Peringkat marketing
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter Tahun Peringkat"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="ALL">Semua tahun</option>
              {report.filters.availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: 'Seluruh periode' },
                  { id: 'year', label: 'Per tahun' },
                  { id: '3m', label: '3 bulan' },
                  { id: '6m', label: '6 bulan' },
                  { id: 'custom', label: 'Custom' },
                ] as Array<{ id: PeriodMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                    period === opt.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="date"
                    aria-label="Tanggal Mulai"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                  />
                </div>
                <span className="text-slate-400">s/d</span>
                <input
                  type="date"
                  aria-label="Tanggal Selesai"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                />
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <strong className="text-slate-700 dark:text-slate-200">{report.periodRanking.periodDescription}</strong>
            {' · '}
            {formatInt(report.periodRanking.eligibleLeadsTotal)} leads pada marketing yang diperingkat (dari total{' '}
            {formatInt(report.periodRanking.totalLeadsAll)} leads). Urut berdasarkan{' '}
            <strong className="text-slate-700 dark:text-slate-200">Skor (0–100)</strong> = 50% nominal closing + 50%
            Nilai/lead (nominal closing ÷ leads), masing-masing dibandingkan dengan yang tertinggi di tabel ini. Jika skor
            sama, diurut CR, closing, lalu leads. Marketing tanpa closing ada di paling bawah. Hanya marketing dengan{' '}
            <strong className="text-slate-700 dark:text-slate-200">≥{report.thresholds.periodMinLeads} leads</strong>{' '}
            di periode ini yang diperingkat; sisanya ditampilkan terpisah.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 text-left font-medium w-8">#</th>
                <th className="py-2.5 px-3 text-left font-medium">Marketing</th>
                <th className="py-2.5 px-3 text-right font-medium">Leads</th>
                <th className="py-2.5 px-3 text-right font-medium">Closing</th>
                <th className="py-2.5 px-3 text-right font-medium">CR</th>
                <th className="py-2.5 px-3 text-right font-medium">Nilai/lead</th>
                <th className="py-2.5 pl-3 text-right font-medium w-32">Skor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.periodRanking.ranked.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada Marketing yang mencapai ambang minimal {report.thresholds.periodMinLeads} leads pada{' '}
                    {report.periodRanking.periodDescription.toLowerCase()}.
                  </td>
                </tr>
              ) : (
                report.periodRanking.ranked.map((m, idx) => (
                  <tr
                    key={m.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 pr-3 tabular-nums text-slate-500 dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                      {m.name}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatInt(m.leads)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatInt(m.closing)}
                    </td>
                    <td
                      className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300"
                      title={`Nominal closing: Rp ${formatInt(m.nominal)}`}
                    >
                      {formatPct(m.cr)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCompactIdr(m.nilaiPerLead)}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums">
                      <div className="inline-flex items-center justify-end gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white w-7 text-right">
                          {m.score}
                        </span>
                        <span className="w-16 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden inline-block shrink-0">
                          <span
                            className="block h-full rounded-full bg-blue-500 dark:bg-blue-400"
                            style={{ width: `${Math.max(0, Math.min(100, m.score))}%` }}
                          />
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {report.periodRanking.smallSample.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              Sampel kecil (&lt;{report.thresholds.periodMinLeads} leads, tidak diperingkat):
            </span>{' '}
            {report.periodRanking.smallSample
              .map((m) => `${m.name} ${m.closing}/${m.leads}`)
              .join(', ')}
          </div>
        )}
      </section>

      {/* 6. Performa Marketing per Bulan */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Performa marketing per bulan
        </h3>

        {report.monthlyPerformance.length === 0 ? (
          <div className="py-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada data bulanan tersedia.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {report.monthlyPerformance.map((m) => (
                <button
                  key={m.monthKey}
                  type="button"
                  onClick={() => setSelectedMonthKey(m.monthKey)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                    activeMonthData?.monthKey === m.monthKey
                      ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {activeMonthData && (
              <>
                <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  <strong className="text-slate-900 dark:text-white">{activeMonthData.fullLabel}:</strong>{' '}
                  {formatInt(activeMonthData.leads)} leads · {formatInt(activeMonthData.closing)} closing ·{' '}
                  {formatCompactIdr(activeMonthData.nominal)} · CR {formatPct(activeMonthData.cr)}
                  {activeMonthData.isCurrentMonth && (
                    <span className="text-slate-500 dark:text-slate-400">
                      {' '}
                      · bulan berjalan, sebagian leads masih dalam proses negosiasi
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-3 text-left font-medium w-8">#</th>
                        <th className="py-2.5 px-3 text-left font-medium">Marketing</th>
                        <th className="py-2.5 px-3 text-right font-medium">Leads</th>
                        <th className="py-2.5 px-3 text-right font-medium">Closing</th>
                        <th className="py-2.5 px-3 text-right font-medium">CR</th>
                        <th className="py-2.5 px-3 text-right font-medium">Nilai/lead</th>
                        <th className="py-2.5 pl-3 text-right font-medium w-32">Skor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {activeMonthData.ranked.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                            Belum ada Marketing dengan ≥{report.thresholds.monthlyMinLeads} leads pada{' '}
                            {activeMonthData.fullLabel}.
                          </td>
                        </tr>
                      ) : (
                        activeMonthData.ranked.map((m, idx) => (
                          <tr
                            key={`${activeMonthData.monthKey}-${m.id}`}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="py-2.5 pr-3 tabular-nums text-slate-500 dark:text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                              {m.name}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {formatInt(m.leads)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {formatInt(m.closing)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {formatPct(m.cr)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {formatCompactIdr(m.nilaiPerLead)}
                            </td>
                            <td className="py-2.5 pl-3 text-right tabular-nums">
                              <div className="inline-flex items-center justify-end gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white w-7 text-right">
                                  {m.score}
                                </span>
                                <span className="w-16 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden inline-block shrink-0">
                                  <span
                                    className="block h-full rounded-full bg-blue-500 dark:bg-blue-400"
                                    style={{ width: `${Math.max(0, Math.min(100, m.score))}%` }}
                                  />
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400 leading-relaxed space-y-1">
                  <p>
                    Hanya marketing dengan ≥{report.thresholds.monthlyMinLeads} leads di bulan itu yang diperingkat;
                    yang lebih kecil sampelnya dihitung dalam total bulan tetapi tidak diberi peringkat.
                  </p>
                  {activeMonthData.smallSample.length > 0 && (
                    <p>
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Sampel kecil (&lt;{report.thresholds.monthlyMinLeads} leads, tidak diperingkat):
                      </span>{' '}
                      {activeMonthData.smallSample
                        .map((m) => `${m.name} ${m.closing}/${m.leads}`)
                        .join(', ')}
                    </p>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {/* 7. Analisis Pasar (Combined HIBA LOS Structured Columns + Keyword Text Detection) */}
      <section className="space-y-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Analisis pasar
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Dasar analisis: <strong className="text-slate-700 dark:text-slate-200">{formatInt(report.marketAnalysis.totalAnalyzedLeads)} leads</strong>{' '}
            di seluruh layanan HIBA LOS ({formatInt(report.marketAnalysis.leadsWithNeedDesc)} memiliki deskripsi kebutuhan).
            Kolom layanan, tipe pelanggan, sumber leads, titik jemput, tujuan, dan tanggal jadwal diambil langsung dari kolom terstruktur,
            sedangkan kapasitas/jenis armada, durasi, dan keperluan memadukan kolom aplikasi serta pencocokan kata kunci teks.
          </p>

          {/* Compact Service Distribution Row across HIBA LOS services (clickable to isolate) */}
          {report.filters.serviceSummaries.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Ringkasan per Layanan HIBA LOS (klik kartu untuk melihat data terpisah)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 text-xs">
                {report.filters.serviceSummaries.map((srv) => {
                  const isActive = serviceId === srv.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setServiceId(isActive ? 'ALL' : srv.id)}
                      className={`text-left p-2.5 rounded-lg border transition cursor-pointer ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-900 dark:text-blue-100'
                          : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200/80 dark:border-slate-800/80 hover:border-blue-400 dark:hover:border-blue-600'
                      }`}
                    >
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={srv.name}>
                        {srv.name}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        {formatInt(srv.leads)} leads · {formatInt(srv.closing)} cls · CR {formatPct(srv.cr)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Market Analysis Highlights */}
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5 pt-2">
            {report.marketAnalysis.highlights.topService && (
              <li>
                Layanan paling banyak diminati:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topService.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topService.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topFleet && (
              <li>
                Tipe armada paling banyak diminta:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topFleet.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topFleet.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topDestination && (
              <li>
                Tujuan terbanyak:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topDestination.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topDestination.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topPickup && (
              <li>
                Titik jemput terbanyak:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topPickup.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topPickup.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topDuration && (
              <li>
                Durasi paling sering disebut:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topDuration.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topDuration.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topPurpose && (
              <li>
                Keperluan terbanyak:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topPurpose.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topPurpose.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topCustomerType && (
              <li>
                Tipe pelanggan terbanyak:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topCustomerType.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topCustomerType.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topTravelMonth && (
              <li>
                Bulan jadwal layanan tersering:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topTravelMonth.label}
                </strong>{' '}
                ({formatPct(report.marketAnalysis.highlights.topTravelMonth.pct)} leads).
              </li>
            )}
            {report.marketAnalysis.highlights.topCrCustomerType && (
              <li>
                CR tertinggi{report.marketAnalysis.highlights.topCrHasMinSample ? ' (≥30 leads)' : ''}:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {report.marketAnalysis.highlights.topCrCustomerType.label}
                </strong>{' '}
                pada tipe pelanggan, yaitu {formatPct(report.marketAnalysis.highlights.topCrCustomerType.cr)} (
                {formatInt(report.marketAnalysis.highlights.topCrCustomerType.closing)} closing dari{' '}
                {formatInt(report.marketAnalysis.highlights.topCrCustomerType.leads)} leads).
              </li>
            )}
          </ul>
        </div>

        {/* 8 Market Analysis Cards in 2-column grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <MarketBreakdownCard
            title="Kapasitas & tipe armada yang diminta"
            items={report.marketAnalysis.fleetTypes}
            emptyMessage="Belum ada tipe armada yang terdeteksi dari deskripsi kebutuhan."
          />
          <MarketBreakdownCard
            title="Titik jemput"
            items={report.marketAnalysis.pickupLocations}
            emptyMessage="Belum ada data titik jemput."
          />
          <MarketBreakdownCard
            title="Tujuan"
            items={report.marketAnalysis.destinations}
            emptyMessage="Belum ada data tujuan."
          />
          <MarketBreakdownCard
            title="Durasi perjalanan & kontrak"
            items={report.marketAnalysis.durations}
            emptyMessage="Belum ada data durasi perjalanan."
          />
          <MarketBreakdownCard
            title="Bulan jadwal layanan"
            items={report.marketAnalysis.travelMonths}
          />
          <MarketBreakdownCard
            title="Jenis keperluan"
            items={report.marketAnalysis.tripPurposes}
            emptyMessage="Belum ada jenis keperluan yang terdeteksi."
          />
          <MarketBreakdownCard
            title="Tipe pelanggan"
            items={report.marketAnalysis.customerTypes}
          />
          <MarketBreakdownCard
            title="Sumber leads"
            items={report.marketAnalysis.leadSources}
          />
        </div>
      </section>

      <ExportReportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        mode="GLOBAL"
        serviceId={serviceId}
        serviceLabel={report.filters.selectedService ? report.filters.selectedService.name : 'Semua Layanan Hiba'}
        period={period}
        year={year}
        startDate={startDate}
        endDate={endDate}
        periodLabel={report.periodRanking.periodDescription}
      />
    </div>
  );
};
