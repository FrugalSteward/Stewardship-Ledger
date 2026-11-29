import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText } from 'lucide-react';
import { apiRequest, formatCents } from '../lib/api.ts';
import type { YearEndReportResponse } from '../shared/types.ts';

interface ReportsViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onGoToDonors: () => void;
}

export function ReportsView({ onNotify, onGoToDonors }: ReportsViewProps) {
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [report, setReport] = useState<YearEndReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(
    async (yr: number) => {
      setLoading(true);
      try {
        const data = await apiRequest<YearEndReportResponse>(
          `/api/reports/year-end?year=${yr}`,
        );
        setReport(data);
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'Unable to load year-end report',
          'error',
        );
      } finally {
        setLoading(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void loadReport(selectedYear);
  }, [selectedYear, loadReport]);

  const downloadPdf = (donorId?: number) => {
    const qs = donorId
      ? `year=${selectedYear}&donorId=${donorId}`
      : `year=${selectedYear}`;
    window.location.href = `/api/reports/year-end/pdf?${qs}`;
  };

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label
              htmlFor="report-year"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Tax Year
            </label>
            <select
              id="report-year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="h-11 px-4 text-base font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {(report?.availableYears || [selectedYear]).map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
          <div className="text-base text-slate-600 pt-4 sm:pt-5">
            IRS Publication 1771 compliant statements · 1 dedicated page per donor
          </div>
        </div>

        <button
          type="button"
          disabled={!report || report.donors.length === 0}
          onClick={() => downloadPdf()}
          className="h-12 px-6 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-5 h-5" />
          Export All Statements (PDF)
        </button>
      </div>

      {/* Summary KPI Row */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-sm font-medium text-slate-600">Total {report.year} Giving</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCents(report.grandTotalCents)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-sm font-medium text-slate-600">Contributing Donors</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {report.donors.length}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-sm font-medium text-slate-600">Recorded Gifts</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {report.totalGifts}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-sm font-medium text-slate-600">Missing Mailing Addresses</p>
            <p
              className={`text-2xl font-bold font-mono tabular-nums mt-1.5 ${
                report.missingAddressCount > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {report.missingAddressCount}
            </p>
          </div>
        </div>
      )}

      {/* Missing Address Notice */}
      {report && report.missingAddressCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-base text-amber-950">
              {report.missingAddressCount}{' '}
              {report.missingAddressCount === 1 ? 'donor is' : 'donors are'} missing a complete
              mailing address for {report.year} statements.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToDonors}
            className="px-4 py-2 text-sm font-medium text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Update Donor Addresses
          </button>
        </div>
      )}

      {/* Donor Year-End Preview Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-base text-slate-500">Preparing {selectedYear} summary...</div>
        ) : !report || report.donors.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-lg font-medium text-slate-800">
              No gifts recorded for {selectedYear}
            </p>
            <p className="text-base text-slate-500">
              Once offering batches are saved for {selectedYear}, donors will appear here ready for
              year-end PDF statements.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-sm font-medium text-slate-700">
                  <th className="py-3.5 px-5">Donor Name</th>
                  <th className="py-3.5 px-4">Mailing Address Status</th>
                  <th className="py-3.5 px-4">Fund Breakdown</th>
                  <th className="py-3.5 px-4 text-right">Gifts</th>
                  <th className="py-3.5 px-4 text-right">Annual Total</th>
                  <th className="py-3.5 px-5 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-base">
                {report.donors.map((d) => (
                  <tr key={d.donor_id} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-5 font-semibold text-slate-900">
                      {d.full_name}
                      {d.envelope_number && (
                        <span className="ml-2 text-sm font-mono font-normal text-slate-500">
                          #{d.envelope_number}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-sm">
                      {d.has_complete_address ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-4 h-4" />
                          {d.street}, {d.city}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                          <AlertTriangle className="w-4 h-4" />
                          Incomplete address
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-slate-600">
                      {d.fund_totals
                        .map((f) => `${f.fund_name} (${formatCents(f.total_cents)})`)
                        .join(' · ')}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {d.gift_count}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCents(d.total_cents)}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => downloadPdf(d.donor_id)}
                        className="px-3.5 py-2 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <FileText className="w-4 h-4" />
                        Statement PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
