// src/components/reports/MarketingPersonalPerformanceView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApi } from '../../lib/api.ts';
import {
  AuthProfile,
  MarketAnalysisItem,
  PersonalClosedDealItem,
  PersonalMarketingPerformanceReport,
  PersonalOriginScope,
} from '../../types.ts';
import {
  RefreshCw,
  Download,
  FileSpreadsheet,
  AlertTriangle,
  Calendar,
  TrendingUp,
  Lock,
  Building2,
  UserCheck,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { ExportReportModal } from './ExportReportModal.tsx';

interface MarketingPersonalPerformanceViewProps {
  profile: AuthProfile;
  refreshSignal?: number;
  onNavigateToLeads?: () => void;
  onOpenLead?: (leadId: string) => void;
  onOpenBooking?: (bookingId: string) => void;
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

function formatShortDate(raw: string | null | undefined): string {
  if (!raw) return '-';
  const d = new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOriginScopeLabel(scope: PersonalOriginScope): string {
  if (scope === 'ADMIN_LEADS') return 'Lead Digital';
  if (scope === 'SELF_SOURCED') return 'Lead Pribadi · Mandiri';
  return 'Semua Sumber: Lead Digital & Pribadi';
}

const PersonalMarketBreakdownCard: React.FC<{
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

const ClosedDealsGroupTable: React.FC<{
  title: string;
  subtitle: string;
  variant: 'ADMIN_LEADS' | 'SELF_SOURCED';
  deals: PersonalClosedDealItem[];
  onOpenLead?: (leadId: string) => void;
  onOpenBooking?: (bookingId: string) => void;
}> = ({ title, subtitle, variant, deals, onOpenLead, onOpenBooking }) => {
  const totalNominal = useMemo(
    () => deals.reduce((acc, d) => acc + Number(d.bookedValue || 0), 0),
    [deals]
  );

  const isSelf = variant === 'SELF_SOURCED';

  return (
    <div
      className={`rounded-xl bg-white dark:bg-slate-900 border overflow-hidden ${
        isSelf
          ? 'border-purple-200 dark:border-purple-900/60'
          : 'border-blue-200 dark:border-blue-900/60'
      }`}
    >
      <div
        className={`px-4 py-3.5 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
          isSelf
            ? 'bg-purple-50/70 dark:bg-purple-950/30 border-purple-200/80 dark:border-purple-900/60'
            : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200/80 dark:border-blue-900/60'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            {isSelf ? (
              <Lock className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
            ) : (
              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
              {title}
            </h4>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
          <span
            className={`px-2.5 py-1 rounded-lg font-semibold border ${
              isSelf
                ? 'bg-purple-100/80 dark:bg-purple-900/50 text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-800'
                : 'bg-blue-100/80 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800'
            }`}
          >
            {formatInt(deals.length)} Closing
          </span>
          <span
            className="font-bold text-emerald-700 dark:text-emerald-400"
            title={`Rp ${formatInt(totalNominal)}`}
          >
            {formatCompactIdr(totalNominal)}
          </span>
        </div>
      </div>

      {deals.length === 0 ? (
        <div className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400">
          Belum ada lead yang closing pada sumber ini untuk filter layanan &amp; periode yang dipilih.
        </div>
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/70">
            {deals.map((d) => (
              <div key={`m-${d.bookingId}`} className="p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {onOpenLead ? (
                        <button
                          type="button"
                          onClick={() => onOpenLead(d.leadId)}
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <span>{d.leadNumber || 'Lead'}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {d.leadNumber || '-'}
                        </span>
                      )}
                      {onOpenBooking ? (
                        <button
                          type="button"
                          onClick={() => onOpenBooking(d.bookingId)}
                          className="text-[11px] font-mono text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                        >
                          {d.bookingNumber}
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {d.bookingNumber}
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {d.registeredName || d.customerName}
                    </div>
                    {(d.customerCompany || (d.registeredName && d.registeredName !== d.customerName)) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {d.customerCompany || d.customerName}
                      </div>
                    )}
                  </div>
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                      d.customerClassification === 'REPEAT'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                    }`}
                  >
                    {d.customerClassification === 'REPEAT' ? 'Repeat' : 'New'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/70">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{d.serviceName}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{d.sourceName}</span>
                    {!isSelf && d.allocatedByName && (
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        Input: {d.allocatedByName}
                      </span>
                    )}
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">
                      Rp {formatInt(d.bookedValue)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {formatShortDate(d.bookingDate)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Lead &amp; Booking</th>
                <th className="py-2.5 px-3 text-left font-medium">Pelanggan / Perusahaan</th>
                <th className="py-2.5 px-3 text-left font-medium">Layanan</th>
                <th className="py-2.5 px-3 text-left font-medium">Asal Sumber</th>
                <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap">Tgl Booking</th>
                <th className="py-2.5 px-3 text-center font-medium">Tipe</th>
                <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Nominal Closing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {deals.map((d) => (
                <tr
                  key={d.bookingId}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      {onOpenLead ? (
                        <button
                          type="button"
                          onClick={() => onOpenLead(d.leadId)}
                          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer"
                        >
                          <span>{d.leadNumber || 'Lead'}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {d.leadNumber || '-'}
                        </span>
                      )}
                      {onOpenBooking ? (
                        <button
                          type="button"
                          onClick={() => onOpenBooking(d.bookingId)}
                          className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:underline text-left cursor-pointer"
                        >
                          {d.bookingNumber}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {d.bookingNumber}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="py-2.5 px-3 min-w-[170px]">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {d.registeredName || d.customerName}
                    </div>
                    {(d.customerCompany || (d.registeredName && d.registeredName !== d.customerName)) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                        {d.customerCompany || d.customerName}
                      </div>
                    )}
                  </td>

                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {d.serviceName}
                  </td>

                  <td className="py-2.5 px-3">
                    <div className="text-slate-800 dark:text-slate-200 font-medium">
                      {d.sourceName}
                    </div>
                    {!isSelf && d.allocatedByName && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Input: {d.allocatedByName}
                      </div>
                    )}
                  </td>

                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                    {formatShortDate(d.bookingDate)}
                  </td>

                  <td className="py-2.5 px-3 text-center whitespace-nowrap">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                        d.customerClassification === 'REPEAT'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                      }`}
                    >
                      {d.customerClassification === 'REPEAT' ? 'Repeat' : 'New'}
                    </span>
                  </td>

                  <td
                    className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums font-bold text-emerald-700 dark:text-emerald-400"
                    title={`Rp ${formatInt(d.bookedValue)}`}
                  >
                    Rp {formatInt(d.bookedValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
};

export const MarketingPersonalPerformanceView: React.FC<MarketingPersonalPerformanceViewProps> = ({
  profile,
  refreshSignal = 0,
  onNavigateToLeads,
  onOpenLead,
  onOpenBooking,
}) => {
  const [report, setReport] = useState<PersonalMarketingPerformanceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [serviceId, setServiceId] = useState<string>('ALL');
  const [originScope, setOriginScope] = useState<PersonalOriginScope>('ALL');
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
        params.set('originScope', originScope);
        params.set('period', period);
        params.set('year', year);
        if (period === 'custom') {
          if (startDate) params.set('startDate', startDate);
          if (endDate) params.set('endDate', endDate);
        }
        const res = await fetchApi<PersonalMarketingPerformanceReport>(
          `/api/reports/my-personal-performance?${params.toString()}`
        );
        setReport(res);
      } catch (err: any) {
        setError(err.message || 'Gagal memuat laporan performa pribadi.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [serviceId, originScope, period, year, startDate, endDate]
  );

  useEffect(() => {
    loadReport(false);
  }, [loadReport, profile.id, profile.roleId, refreshSignal]);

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

  const adminClosedDeals = useMemo(
    () => (report?.closedDeals || []).filter((d) => d.originGroup === 'ADMIN_LEADS'),
    [report?.closedDeals]
  );
  const selfClosedDeals = useMemo(
    () => (report?.closedDeals || []).filter((d) => d.originGroup === 'SELF_SOURCED'),
    [report?.closedDeals]
  );

  const handleDownloadSnapshot = () => {
    if (!report) return;
    const nowText = new Date(report.generatedAt).toLocaleString('id-ID');
    const dateStamp = new Date().toISOString().slice(0, 10);

    const activeServiceLabel = report.filters.selectedService
      ? report.filters.selectedService.name
      : 'Semua Layanan Hiba';
    const serviceSlug = report.filters.selectedService
      ? report.filters.selectedService.code.toLowerCase()
      : 'semua-layanan';
    const scopeLabel = getOriginScopeLabel(report.filters.originScope);

    const trendRowsHtml = report.monthlyPerformance
      .map(
        (m) => `
        <tr>
          <td>${escapeHtml(m.fullLabel)}</td>
          <td class="num">${formatInt(m.adminLeads)} / ${formatInt(m.adminClosing)}</td>
          <td class="num">${formatInt(m.selfLeads)} / ${formatInt(m.selfClosing)}</td>
          <td class="num">${formatInt(m.leads)}</td>
          <td class="num">${formatInt(m.closing)}</td>
          <td class="num">${escapeHtml(formatMillions(m.nominal))} jt</td>
          <td class="num">${formatPct(m.cr)}</td>
        </tr>`
      )
      .join('');

    const renderDealsRowsHtml = (items: PersonalClosedDealItem[]) =>
      items.length === 0
        ? `<tr><td colspan="6" style="padding:10px;color:#64748b;">Belum ada data closing pada sumber ini.</td></tr>`
        : items
            .map(
              (d) => `
              <tr>
                <td>${escapeHtml(d.leadNumber || '-')}<br/><span style="color:#94a3b8;font-size:11px;">${escapeHtml(d.bookingNumber)}</span></td>
                <td>${escapeHtml(d.registeredName || d.customerName)}${d.customerCompany ? `<br/><span style="color:#94a3b8;font-size:11px;">${escapeHtml(d.customerCompany)}</span>` : ''}</td>
                <td>${escapeHtml(d.serviceName)}</td>
                <td>${escapeHtml(d.sourceName)}</td>
                <td>${escapeHtml(formatShortDate(d.bookingDate))}</td>
                <td class="num">Rp ${formatInt(d.bookedValue)}</td>
              </tr>`
            )
            .join('');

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

    const adm = report.originComparison.adminLeads;
    const slf = report.originComparison.selfSourced;

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Snapshot Performa Pribadi ${escapeHtml(report.owner.name)} (${escapeHtml(activeServiceLabel)}) - ${escapeHtml(dateStamp)}</title>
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
    th, td { padding: 8px 10px; border-bottom: 1px solid #1f2937; text-align: left; vertical-align: top; }
    th { color: #94a3b8; font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    @media (max-width: 768px) { .kpis, .grid2 { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Performa Pribadi Marketing – ${escapeHtml(report.owner.name)} (${escapeHtml(activeServiceLabel)})</h1>
    <div class="meta">Diunduh pada ${escapeHtml(nowText)} · Fokus: ${escapeHtml(scopeLabel)} · Layanan: ${escapeHtml(activeServiceLabel)} · Periode: ${escapeHtml(report.periodSummary.periodDescription)}</div>

    <div class="kpis">
      <div class="card"><div class="kpi-label">Total lead</div><div class="kpi-val">${formatInt(report.summary.totalLeads)}</div></div>
      <div class="card"><div class="kpi-label">Total closing</div><div class="kpi-val">${formatInt(report.summary.totalClosing)}</div></div>
      <div class="card"><div class="kpi-label">Nominal closing</div><div class="kpi-val">${escapeHtml(formatCompactIdr(report.summary.totalNominal))}</div></div>
      <div class="card"><div class="kpi-label">Conversion rate</div><div class="kpi-val">${formatPct(report.summary.conversionRate)}</div></div>
    </div>

    <div class="grid2">
      <div class="card">
        <h3>Lead Digital (Perusahaan)</h3>
        <p style="font-size:13px;color:#cbd5e1;margin:0;">
          Total: <strong>${formatInt(adm.summary.totalLeads)} leads</strong> ·
          Closing: <strong>${formatInt(adm.summary.totalClosing)}</strong> ·
          Nominal: <strong>${escapeHtml(formatCompactIdr(adm.summary.totalNominal))}</strong> ·
          CR: <strong>${formatPct(adm.summary.conversionRate)}</strong>
        </p>
      </div>
      <div class="card">
        <h3>Lead Pribadi (Prospek Mandiri · Rahasia)</h3>
        <p style="font-size:13px;color:#cbd5e1;margin:0;">
          Total: <strong>${formatInt(slf.summary.totalLeads)} leads</strong> ·
          Closing: <strong>${formatInt(slf.summary.totalClosing)}</strong> ·
          Nominal: <strong>${escapeHtml(formatCompactIdr(slf.summary.totalNominal))}</strong> ·
          CR: <strong>${formatPct(slf.summary.conversionRate)}</strong>
        </p>
      </div>
    </div>

    <div class="card">
      <h2>Daftar Closing Lead Digital (${formatInt(adminClosedDeals.length)})</h2>
      <table>
        <thead><tr><th>Lead / Booking</th><th>Pelanggan</th><th>Layanan</th><th>Sumber</th><th>Tgl Booking</th><th class="num">Nominal</th></tr></thead>
        <tbody>${renderDealsRowsHtml(adminClosedDeals)}</tbody>
      </table>
    </div>

    <div class="card">
      <h2>Daftar Closing dari Lead Pribadi / Mandiri (${formatInt(selfClosedDeals.length)})</h2>
      <table>
        <thead><tr><th>Lead / Booking</th><th>Pelanggan</th><th>Layanan</th><th>Sumber</th><th>Tgl Booking</th><th class="num">Nominal</th></tr></thead>
        <tbody>${renderDealsRowsHtml(selfClosedDeals)}</tbody>
      </table>
    </div>

    <div class="card">
      <h2>Laporan Bulanan (${escapeHtml(scopeLabel)})</h2>
      <table>
        <thead><tr><th>Bulan</th><th class="num">Digital (L/Cls)</th><th class="num">Mandiri (L/Cls)</th><th class="num">Leads</th><th class="num">Closing</th><th class="num">Nominal</th><th class="num">CR</th></tr></thead>
        <tbody>${trendRowsHtml || '<tr><td colspan="7" style="padding:12px;color:#64748b;">Belum ada data bulanan.</td></tr>'}</tbody>
      </table>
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
    link.download = `performa-pribadi-${serviceSlug}-${dateStamp}.html`;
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
          <div className="text-sm font-bold">Gagal Memuat Laporan Performa Pribadi</div>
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

  const admSummary = report.originComparison.adminLeads.summary;
  const selfSummary = report.originComparison.selfSourced.summary;
  const admPeriod = report.originComparison.adminLeads.period;
  const selfPeriod = report.originComparison.selfSourced.period;
  const combinedLeadsAll = admSummary.totalLeads + selfSummary.totalLeads;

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

  const totalPeriodStageLeads =
    report.stageSummary.LEAD +
    report.stageSummary.PELUANG +
    report.stageSummary.PENAWARAN +
    report.stageSummary.NEGOSIASI +
    report.stageSummary.CLOSED_WON;

  return (
    <div className="space-y-5">
      {/* 1. Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold text-blue-700 dark:text-blue-300">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Lead Digital &amp; Prospek Mandiri</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-medium text-purple-700 dark:text-purple-300">
              <Lock className="w-3 h-3 shrink-0" />
              <span>Data Mandiri Tetap Rahasia</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{report.owner.name}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
            Performa Pribadi – {report.filters.selectedService ? report.filters.selectedService.name : 'Semua Layanan Hiba'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan performa dan closing Anda dari <strong>Lead Digital</strong> dan <strong>Lead Pribadi (Prospek Mandiri)</strong> secara terpisah agar mudah dilacak.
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

      {/* 1b. Sumber Lead Filter & Service Type Switcher */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="min-w-0 flex-1 space-y-0.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Filter Asal Sumber Lead
            </span>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Pilih untuk menyaring grafik &amp; metrik di bawah, atau gunakan perbandingan terpisah di bawahnya.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {(
              [
                {
                  id: 'ALL',
                  label: `Semua Sumber (${formatInt(combinedLeadsAll)})`,
                  activeClass: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white',
                },
                {
                  id: 'ADMIN_LEADS',
                  label: `Lead Digital (${formatInt(admSummary.totalLeads)})`,
                  activeClass: 'bg-blue-600 text-white border-blue-600',
                },
                {
                  id: 'SELF_SOURCED',
                  label: `Lead Pribadi (${formatInt(selfSummary.totalLeads)})`,
                  activeClass: 'bg-purple-600 text-white border-purple-600',
                },
              ] as Array<{ id: PersonalOriginScope; label: string; activeClass: string }>
            ).map((opt) => {
              const active = originScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOriginScope(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? `${opt.activeClass} shadow-sm`
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Tipe Layanan Hiba ({getOriginScopeLabel(originScope)})
            </span>
            <div className="flex items-center gap-3">
              {report.filters.selectedService && (
                <button
                  type="button"
                  onClick={() => setServiceId('ALL')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Tampilkan Semua Layanan
                </button>
              )}
              {onNavigateToLeads && (
                <button
                  type="button"
                  onClick={onNavigateToLeads}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Kelola Lead Saya →
                </button>
              )}
            </div>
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
        </div>
      </div>

      {/* 2. Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {originScope === 'ADMIN_LEADS'
              ? 'Total Lead Digital'
              : originScope === 'SELF_SOURCED'
              ? 'Total lead pribadi'
              : 'Total semua lead'}
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatInt(report.summary.totalLeads)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {originScope === 'ALL'
              ? `Lead Digital: ${formatInt(admSummary.totalLeads)} · Mandiri: ${formatInt(selfSummary.totalLeads)}`
              : `Nilai/lead ${formatCompactIdr(report.summary.nilaiPerLead)}`}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {originScope === 'ADMIN_LEADS'
              ? 'Closing Lead Digital'
              : originScope === 'SELF_SOURCED'
              ? 'Closing pribadi'
              : 'Total closing'}
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatInt(report.summary.totalClosing)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {originScope === 'ALL'
              ? `Lead Digital: ${formatInt(admSummary.totalClosing)} · Mandiri: ${formatInt(selfSummary.totalClosing)}`
              : `Rata-rata deal ${formatCompactIdr(report.summary.averageDealValue)}`}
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
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {originScope === 'ALL'
              ? `Digital: ${formatCompactIdr(admSummary.totalNominal)} · Mandiri: ${formatCompactIdr(selfSummary.totalNominal)}`
              : `Rata-rata deal ${formatCompactIdr(report.summary.averageDealValue)}`}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Conversion rate
          </div>
          <div className="mt-2 text-xl sm:text-2xl xl:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
            {formatPct(report.summary.conversionRate)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {originScope === 'ALL'
              ? `Digital: ${formatPct(admSummary.conversionRate)} · Mandiri: ${formatPct(selfSummary.conversionRate)}`
              : `${formatInt(report.insights.totalServicesUsed)} layanan aktif digunakan`}
          </div>
        </div>
      </div>

      {/* 2b. Perbandingan Terpisah: Lead Digital vs Lead Pribadi (Mandiri) */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card A: Lead Digital */}
        <div
          className={`rounded-xl bg-white dark:bg-slate-900 border p-4 sm:p-5 space-y-3.5 transition ${
            originScope === 'ADMIN_LEADS'
              ? 'border-blue-500 ring-1 ring-blue-500/30'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                  <Building2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Lead Digital (Perusahaan)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lead masuk dari tim Admin Leads/Digital yang dialokasikan kepada Anda
                  </p>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOriginScope(originScope === 'ADMIN_LEADS' ? 'ALL' : 'ADMIN_LEADS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer shrink-0 whitespace-nowrap ${
                originScope === 'ADMIN_LEADS'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50'
              }`}
            >
              {originScope === 'ADMIN_LEADS' ? 'Tampilkan Semua' : 'Fokus Sumber Ini'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Lead</div>
              <div className="mt-1 text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInt(admSummary.totalLeads)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {formatInt(admSummary.activeLeads)} aktif
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Closing</div>
              <div className="mt-1 text-base font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {formatInt(admSummary.totalClosing)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                CR {formatPct(admSummary.conversionRate)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nominal Closing</div>
              <div
                className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                title={`Rp ${formatInt(admSummary.totalNominal)}`}
              >
                {formatCompactIdr(admSummary.totalNominal)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                Avg {formatCompactIdr(admSummary.averageDealValue)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nilai / Lead</div>
              <div className="mt-1 text-base font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                {formatCompactIdr(admSummary.nilaiPerLead)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                Periode: {formatInt(admPeriod.totalClosing)} cls
              </div>
            </div>
          </div>
        </div>

        {/* Card B: Lead Pribadi (Mandiri) */}
        <div
          className={`rounded-xl bg-white dark:bg-slate-900 border p-4 sm:p-5 space-y-3.5 transition ${
            originScope === 'SELF_SOURCED'
              ? 'border-purple-500 ring-1 ring-purple-500/30'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-start gap-2.5">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5">
                  <Lock className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Lead Pribadi (Prospek Mandiri)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Lead yang Anda cari &amp; input sendiri — data privat khusus Anda
                  </p>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOriginScope(originScope === 'SELF_SOURCED' ? 'ALL' : 'SELF_SOURCED')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer shrink-0 whitespace-nowrap ${
                originScope === 'SELF_SOURCED'
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hover:bg-purple-100 dark:hover:bg-purple-900/50'
              }`}
            >
              {originScope === 'SELF_SOURCED' ? 'Tampilkan Semua' : 'Fokus Sumber Ini'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Lead</div>
              <div className="mt-1 text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {formatInt(selfSummary.totalLeads)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {formatInt(selfSummary.activeLeads)} aktif
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Closing</div>
              <div className="mt-1 text-base font-bold text-purple-600 dark:text-purple-400 tabular-nums">
                {formatInt(selfSummary.totalClosing)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                CR {formatPct(selfSummary.conversionRate)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nominal Closing</div>
              <div
                className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                title={`Rp ${formatInt(selfSummary.totalNominal)}`}
              >
                {formatCompactIdr(selfSummary.totalNominal)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                Avg {formatCompactIdr(selfSummary.averageDealValue)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nilai / Lead</div>
              <div className="mt-1 text-base font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                {formatCompactIdr(selfSummary.nilaiPerLead)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                Periode: {formatInt(selfPeriod.totalClosing)} cls
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Tren Bulanan Combo Chart + Bottom Data Matrix */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tren bulanan ({getOriginScopeLabel(originScope)}): leads (batang muda), closing (batang biru tua), dan conversion rate (garis hijau)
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
          <div className="py-10 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Belum ada data pada filter sumber, layanan, atau tahun ini.
            </p>
            {onNavigateToLeads && (
              <button
                type="button"
                onClick={onNavigateToLeads}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer"
              >
                Buka Daftar Lead Saya
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: `${Math.max(640, trend.length * 76)}px` }}>
              <svg
                viewBox={`0 0 ${chartSvgWidth} ${chartSvgHeight}`}
                className="w-full h-48 overflow-visible"
                role="img"
                aria-label="Grafik tren bulanan performa pribadi leads, closing, dan conversion rate"
              >
                <line
                  x1={padLeft}
                  y1={padTop + plotH}
                  x2={chartSvgWidth - padRight}
                  y2={padTop + plotH}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />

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

      {/* 4. Insight Otomatis Pribadi */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Insight performa Anda ({getOriginScopeLabel(originScope)})</span>
        </h3>
        <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">Layanan unggulan Anda:</span>{' '}
            {report.insights.bestService ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.bestService.name}</strong>{' '}
                ({formatInt(report.insights.bestService.leads)} leads · {formatInt(report.insights.bestService.closing)} closing ·{' '}
                {formatCompactIdr(report.insights.bestService.nominal)} · CR {formatPct(report.insights.bestService.cr)}).
              </>
            ) : (
              <span>Belum ada aktivitas yang tercatat pada filter ini.</span>
            )}
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">
              Bulan dengan CR terbaik{report.insights.bestCrHasMinSample ? ' (≥10 leads)' : ''}:
            </span>{' '}
            {report.insights.bestCrMonth ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.bestCrMonth.fullLabel}</strong>{' '}
                ({formatPct(report.insights.bestCrMonth.conversionRate)} · {formatInt(report.insights.bestCrMonth.closing)} dari{' '}
                {formatInt(report.insights.bestCrMonth.leads)} leads).
              </>
            ) : (
              <span>Belum tersedia.</span>
            )}
          </li>
          <li>
            <span className="font-semibold text-slate-900 dark:text-white">Bulan nominal closing tertinggi:</span>{' '}
            {report.insights.bestNominalMonth ? (
              <>
                <strong className="text-slate-900 dark:text-white">{report.insights.bestNominalMonth.fullLabel}</strong>{' '}
                ({formatCompactIdr(report.insights.bestNominalMonth.nominal)} dari{' '}
                {formatInt(report.insights.bestNominalMonth.closing)} closing).
              </>
            ) : (
              <span>Belum ada transaksi closing pada filter ini.</span>
            )}
          </li>
        </ul>
      </section>

      {/* 5. Ringkasan Periode & Distribusi Pipeline */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Ringkasan periode &amp; pipeline ({getOriginScopeLabel(originScope)})
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter Tahun Performa"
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

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed tabular-nums">
            <strong className="text-slate-700 dark:text-slate-200">{report.periodSummary.periodDescription}</strong>
            {' · '}
            {formatInt(report.periodSummary.leads)} leads ({formatInt(report.periodSummary.activeLeads)} aktif)
            {' · '}
            {formatInt(report.periodSummary.closing)} closing
            {' · '}
            Nominal {formatCompactIdr(report.periodSummary.nominal)}
            {' · '}
            Rata-rata deal {formatCompactIdr(report.periodSummary.averageDealValue)}
            {' · '}
            Nilai/lead {formatCompactIdr(report.periodSummary.nilaiPerLead)}
            {' · '}
            CR {formatPct(report.periodSummary.cr)}
          </p>
        </div>

        {/* Stage Distribution Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 text-left font-medium">Tahap Pipeline</th>
                <th className="py-2.5 px-3 text-right font-medium">Jumlah Lead</th>
                <th className="py-2.5 pl-3 text-right font-medium">Porsi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {(
                [
                  { label: '1. Lead (Masuk Awal)', count: report.stageSummary.LEAD },
                  { label: '2. Peluang', count: report.stageSummary.PELUANG },
                  { label: '3. Penawaran (SPH)', count: report.stageSummary.PENAWARAN },
                  { label: '4. Negosiasi', count: report.stageSummary.NEGOSIASI },
                  { label: '5. Closing Berhasil', count: report.stageSummary.CLOSED_WON },
                ] as const
              ).map((st) => {
                const pct =
                  totalPeriodStageLeads > 0
                    ? Number(((st.count / totalPeriodStageLeads) * 100).toFixed(1))
                    : 0;
                return (
                  <tr
                    key={st.label}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                      {st.label}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatInt(st.count)}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums text-slate-600 dark:text-slate-400">
                      {formatPct(pct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5b. Daftar Lead yang Closing (Dipisahkan Jelas per Sumber) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Daftar Lead yang Closing (Terpisah per Sumber)</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Menampilkan rincian transaksi closing pada periode <strong>{report.periodSummary.periodDescription}</strong> yang dipisahkan antara Lead Digital dan lead pribadi Anda.
            </p>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
            Total: <strong>{formatInt(adminClosedDeals.length)}</strong> Lead Digital ·{' '}
            <strong>{formatInt(selfClosedDeals.length)}</strong> Lead Pribadi
          </div>
        </div>

        {(originScope === 'ALL' || originScope === 'ADMIN_LEADS') && (
          <ClosedDealsGroupTable
            title="Closing dari Lead Digital (Perusahaan)"
            subtitle="Lead Digital / sumber perusahaan yang berhasil Anda closing"
            variant="ADMIN_LEADS"
            deals={adminClosedDeals}
            onOpenLead={onOpenLead}
            onOpenBooking={onOpenBooking}
          />
        )}

        {(originScope === 'ALL' || originScope === 'SELF_SOURCED') && (
          <ClosedDealsGroupTable
            title="Closing dari Lead Pribadi (Prospek Mandiri)"
            subtitle="Lead hasil prospek mandiri Anda sendiri — terpisah dari laporan perusahaan"
            variant="SELF_SOURCED"
            deals={selfClosedDeals}
            onOpenLead={onOpenLead}
            onOpenBooking={onOpenBooking}
          />
        )}
      </section>

      {/* 6. Rekap Performa per Bulan */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Rekap performa per bulan ({getOriginScopeLabel(originScope)})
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
              <div className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                <strong className="text-slate-900 dark:text-white">{activeMonthData.fullLabel}:</strong>{' '}
                {formatInt(activeMonthData.leads)} leads ({formatInt(activeMonthData.activeLeads)} aktif) ·{' '}
                {formatInt(activeMonthData.closing)} closing ({formatInt(activeMonthData.adminClosing)} Lead Digital,{' '}
                {formatInt(activeMonthData.selfClosing)} Mandiri) ·{' '}
                {formatCompactIdr(activeMonthData.nominal)} · CR {formatPct(activeMonthData.cr)}
                {activeMonthData.isCurrentMonth && (
                  <span className="text-slate-500 dark:text-slate-400">
                    {' '}
                    · bulan berjalan, sebagian prospek masih dalam negosiasi
                  </span>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 text-left font-medium">Bulan</th>
                    {originScope === 'ALL' && (
                      <>
                        <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Digital (L / Cls)</th>
                        <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">Mandiri (L / Cls)</th>
                      </>
                    )}
                    <th className="py-2.5 px-3 text-right font-medium">Leads</th>
                    <th className="py-2.5 px-3 text-right font-medium">Aktif</th>
                    <th className="py-2.5 px-3 text-right font-medium">Closing</th>
                    <th className="py-2.5 px-3 text-right font-medium">CR</th>
                    <th className="py-2.5 px-3 text-right font-medium">Nilai/lead</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Nominal Closing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {[...report.monthlyPerformance].reverse().map((m) => (
                    <tr
                      key={m.monthKey}
                      onClick={() => setSelectedMonthKey(m.monthKey)}
                      className={`cursor-pointer transition-colors ${
                        activeMonthData?.monthKey === m.monthKey
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {m.fullLabel}
                        {m.isCurrentMonth ? ' (Berjalan)' : ''}
                      </td>
                      {originScope === 'ALL' && (
                        <>
                          <td className="py-2.5 px-3 text-right tabular-nums text-blue-700 dark:text-blue-300 whitespace-nowrap">
                            {formatInt(m.adminLeads)} / <strong>{formatInt(m.adminClosing)}</strong>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-purple-700 dark:text-purple-300 whitespace-nowrap">
                            {formatInt(m.selfLeads)} / <strong>{formatInt(m.selfClosing)}</strong>
                          </td>
                        </>
                      )}
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatInt(m.leads)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-400">
                        {formatInt(m.activeLeads)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                        {formatInt(m.closing)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatPct(m.cr)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {formatCompactIdr(m.nilaiPerLead)}
                      </td>
                      <td
                        className="py-2.5 pl-3 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400"
                        title={`Rp ${formatInt(m.nominal)}`}
                      >
                        {formatCompactIdr(m.nominal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 7. Analisis Pasar */}
      <section className="space-y-4">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Analisis pasar lead Anda ({getOriginScopeLabel(originScope)})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Dasar analisis: <strong className="text-slate-700 dark:text-slate-200">{formatInt(report.marketAnalysis.totalAnalyzedLeads)} leads</strong>{' '}
            milik Anda ({formatInt(report.marketAnalysis.leadsWithNeedDesc)} memiliki deskripsi kebutuhan).
            Kolom layanan, tipe pelanggan, sumber leads, titik jemput, tujuan, dan jadwal diambil langsung dari data Anda,
            sedangkan kapasitas armada, durasi, dan keperluan memadukan kolom aplikasi serta kata kunci deskripsi.
          </p>

          {report.filters.serviceSummaries.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Ringkasan per Layanan HIBA LOS (klik kartu untuk menyaring layanan)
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

          {report.marketAnalysis.totalAnalyzedLeads > 0 && (
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5 pt-2">
              {report.marketAnalysis.highlights.topService && (
                <li>
                  Layanan paling sering Anda tangani:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {report.marketAnalysis.highlights.topService.label}
                  </strong>{' '}
                  ({formatPct(report.marketAnalysis.highlights.topService.pct)} leads).
                </li>
              )}
              {report.marketAnalysis.highlights.topFleet && (
                <li>
                  Tipe armada paling sering diminta:{' '}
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
              {report.marketAnalysis.highlights.topCustomerType && (
                <li>
                  Segmen pelanggan terbanyak:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {report.marketAnalysis.highlights.topCustomerType.label}
                  </strong>{' '}
                  ({formatPct(report.marketAnalysis.highlights.topCustomerType.pct)} leads).
                </li>
              )}
              {report.marketAnalysis.highlights.topCrCustomerType && (
                <li>
                  CR tertinggi pada tipe pelanggan:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {report.marketAnalysis.highlights.topCrCustomerType.label}
                  </strong>{' '}
                  sebesar {formatPct(report.marketAnalysis.highlights.topCrCustomerType.cr)} (
                  {formatInt(report.marketAnalysis.highlights.topCrCustomerType.closing)} closing dari{' '}
                  {formatInt(report.marketAnalysis.highlights.topCrCustomerType.leads)} leads).
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PersonalMarketBreakdownCard
            title="Kapasitas & tipe armada yang diminta"
            items={report.marketAnalysis.fleetTypes}
            emptyMessage="Belum ada tipe armada yang terdeteksi dari deskripsi kebutuhan."
          />
          <PersonalMarketBreakdownCard
            title="Titik jemput"
            items={report.marketAnalysis.pickupLocations}
            emptyMessage="Belum ada data titik jemput."
          />
          <PersonalMarketBreakdownCard
            title="Tujuan"
            items={report.marketAnalysis.destinations}
            emptyMessage="Belum ada data tujuan."
          />
          <PersonalMarketBreakdownCard
            title="Durasi perjalanan & kontrak"
            items={report.marketAnalysis.durations}
            emptyMessage="Belum ada data durasi perjalanan."
          />
          <PersonalMarketBreakdownCard
            title="Bulan jadwal layanan"
            items={report.marketAnalysis.travelMonths}
          />
          <PersonalMarketBreakdownCard
            title="Jenis keperluan"
            items={report.marketAnalysis.tripPurposes}
            emptyMessage="Belum ada jenis keperluan yang terdeteksi."
          />
          <PersonalMarketBreakdownCard
            title="Tipe pelanggan"
            items={report.marketAnalysis.customerTypes}
          />
          <PersonalMarketBreakdownCard
            title="Sumber leads"
            items={report.marketAnalysis.leadSources}
          />
        </div>
      </section>

      <ExportReportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        mode="PERSONAL"
        serviceId={serviceId}
        serviceLabel={report.filters.selectedService ? report.filters.selectedService.name : 'Semua Layanan Hiba'}
        period={period}
        year={year}
        startDate={startDate}
        endDate={endDate}
        periodLabel={report.periodSummary.periodDescription}
        originScope={originScope}
        originScopeLabel={getOriginScopeLabel(originScope)}
      />
    </div>
  );
};
