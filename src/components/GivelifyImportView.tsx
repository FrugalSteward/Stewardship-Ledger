import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import {
  apiRequest,
  formatCents,
  formatDisplayDate,
  parseDollarsToCents,
  todayLocalIsoDate,
} from '../lib/api.ts';
import type {
  Donor,
  Fund,
  GivelifyImportCheckResponse,
  GivelifyImportResult,
} from '../shared/types.ts';

interface ColumnMapping {
  dateCol: string;
  donorNameCol: string;
  firstNameCol: string;
  lastNameCol: string;
  emailCol: string;
  amountCol: string;
  fundCol: string;
  memoCol: string;
  txIdCol: string;
  streetCol: string;
  cityCol: string;
  stateCol: string;
  zipCol: string;
}

interface ParsedCsvRow {
  rowIndex: number;
  selected: boolean;
  isDuplicate: boolean;
  giftDate: string;
  rawDonorName: string;
  email: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  rawFundName: string;
  amountCents: number;
  memo: string;
  txId: string;
  matchedDonorId: number | null;
  matchedFundId: number | null;
}

function parseCsvMatrix(text: string): { headers: string[]; records: Array<Record<string, string>> } {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell !== ''));
  if (nonEmptyRows.length < 2) {
    return { headers: nonEmptyRows[0] || [], records: [] };
  }

  const headers = nonEmptyRows[0].map((h, idx) => h || `Column ${idx + 1}`);
  const records = nonEmptyRows.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((header, idx) => {
      obj[header] = cells[idx] ?? '';
    });
    return obj;
  });

  return { headers, records };
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findHeader(headers: string[], candidates: string[], exclude: string[] = []): string {
  const normalized = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  // Exact match first
  for (const cand of candidates) {
    const found = normalized.find(
      (h) => h.norm === cand && !exclude.some((ex) => h.norm.includes(ex)),
    );
    if (found) return found.raw;
  }
  // Substring match second
  for (const cand of candidates) {
    const found = normalized.find(
      (h) => h.norm.includes(cand) && !exclude.some((ex) => h.norm.includes(ex)),
    );
    if (found) return found.raw;
  }
  return '';
}

function detectColumnMapping(headers: string[]): ColumnMapping {
  return {
    dateCol: findHeader(headers, ['donation date', 'transaction date', 'date', 'created at', 'gift date', 'timestamp']),
    donorNameCol: findHeader(headers, ['donor name', 'giver name', 'full name', 'donor', 'giver', 'name'], ['fund', 'church', 'campaign', 'first', 'last']),
    firstNameCol: findHeader(headers, ['first name', 'donor first name', 'given name']),
    lastNameCol: findHeader(headers, ['last name', 'donor last name', 'surname', 'family name']),
    emailCol: findHeader(headers, ['donor email', 'email address', 'email']),
    amountCol: findHeader(headers, ['gross amount', 'donation amount', 'gift amount', 'amount', 'total'], ['net', 'fee']),
    fundCol: findHeader(headers, ['fund name', 'fund', 'envelope', 'campaign', 'designation', 'category']),
    memoCol: findHeader(headers, ['memo', 'notes', 'note', 'comment', 'message']),
    txIdCol: findHeader(headers, ['transaction id', 'reference id', 'trans id', 'confirmation', 'tx id', 'payment id', 'id'], ['donor', 'member', 'external']),
    streetCol: findHeader(headers, ['street address', 'street', 'address line 1', 'address']),
    cityCol: findHeader(headers, ['city']),
    stateCol: findHeader(headers, ['state', 'province']),
    zipCol: findHeader(headers, ['zip code', 'zip', 'postal code', 'postal']),
  };
}

function parseFlexibleDate(raw: string): string {
  const s = raw.trim();
  if (!s) return '';

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (slashMatch) {
    const year = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
    return `${year}-${slashMatch[1].padStart(2, '0')}-${slashMatch[2].padStart(2, '0')}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

interface GivelifyImportViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onImportComplete: () => void;
}

export function GivelifyImportView({
  onNotify,
  onImportComplete,
}: GivelifyImportViewProps) {
  const [donors, setDonors] = useState<Donor[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [existingCheck, setExistingCheck] = useState<GivelifyImportCheckResponse>({
    existingTxIds: [],
    existingFingerprints: [],
  });

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [showColumnMapper, setShowColumnMapper] = useState(false);

  const [batchLabel, setBatchLabel] = useState('');
  const [rows, setRows] = useState<ParsedCsvRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [lastResult, setLastResult] = useState<GivelifyImportResult | null>(null);

  const loadReferenceData = useCallback(async () => {
    try {
      const [donorList, fundList, existing] = await Promise.all([
        apiRequest<Donor[]>('/api/donors?includeArchived=true'),
        apiRequest<Fund[]>('/api/funds?includeArchived=false'),
        apiRequest<GivelifyImportCheckResponse>('/api/import/givelify/existing'),
      ]);
      setDonors(donorList);
      setFunds(fundList);
      setExistingCheck(existing);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load donor/fund list', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  // Rebuild preview rows whenever CSV records, mapping, or reference lists change
  useEffect(() => {
    if (!mapping || rawRecords.length === 0) {
      setRows([]);
      return;
    }

    const donorByName = new Map<string, number>();
    const donorByEmail = new Map<string, number>();
    for (const d of donors) {
      donorByName.set(d.full_name.trim().toLowerCase(), d.id);
      if (d.email.trim()) donorByEmail.set(d.email.trim().toLowerCase(), d.id);
    }

    const fundByName = new Map<string, number>();
    for (const f of funds) {
      fundByName.set(f.name.trim().toLowerCase(), f.id);
    }

    const existingTxSet = new Set(existingCheck.existingTxIds);
    const existingFpSet = new Set(existingCheck.existingFingerprints);

    const parsed: ParsedCsvRow[] = [];

    rawRecords.forEach((rec, idx) => {
      const rawAmount = mapping.amountCol ? rec[mapping.amountCol] || '' : '';
      const amountCents = parseDollarsToCents(rawAmount);
      if (amountCents <= 0) return;

      const rawDate = mapping.dateCol ? rec[mapping.dateCol] || '' : '';
      const giftDate = parseFlexibleDate(rawDate) || todayLocalIsoDate();

      let donorName = mapping.donorNameCol ? (rec[mapping.donorNameCol] || '').trim() : '';
      if (!donorName && (mapping.firstNameCol || mapping.lastNameCol)) {
        const first = mapping.firstNameCol ? (rec[mapping.firstNameCol] || '').trim() : '';
        const last = mapping.lastNameCol ? (rec[mapping.lastNameCol] || '').trim() : '';
        donorName = [first, last].filter(Boolean).join(' ');
      }
      if (!donorName) donorName = 'Anonymous Givelify Donor';

      const email = mapping.emailCol ? (rec[mapping.emailCol] || '').trim() : '';
      const street = mapping.streetCol ? (rec[mapping.streetCol] || '').trim() : '';
      const city = mapping.cityCol ? (rec[mapping.cityCol] || '').trim() : '';
      const state = mapping.stateCol ? (rec[mapping.stateCol] || '').trim() : '';
      const zip = mapping.zipCol ? (rec[mapping.zipCol] || '').trim() : '';
      const rawFundName =
        (mapping.fundCol ? (rec[mapping.fundCol] || '').trim() : '') || 'General Tithe';
      const memo = mapping.memoCol ? (rec[mapping.memoCol] || '').trim() : '';
      const txId = mapping.txIdCol ? (rec[mapping.txIdCol] || '').trim() : '';

      const matchedDonorId =
        (email ? donorByEmail.get(email.toLowerCase()) : undefined) ??
        donorByName.get(donorName.toLowerCase()) ??
        null;

      // Match fund exactly or loosely (e.g. "Tithes" -> "General Tithe")
      let matchedFundId = fundByName.get(rawFundName.toLowerCase()) ?? null;
      if (!matchedFundId) {
        const lowerFund = rawFundName.toLowerCase();
        const fuzzy = funds.find(
          (f) =>
            f.name.toLowerCase().includes(lowerFund) ||
            lowerFund.includes(f.name.toLowerCase()),
        );
        matchedFundId = fuzzy?.id ?? null;
      }

      const matchedFundLabel = matchedFundId
        ? funds.find((f) => f.id === matchedFundId)?.name || rawFundName
        : rawFundName;
      const fp = `${giftDate}|${donorName.toLowerCase()}|${amountCents}|${matchedFundLabel.toLowerCase()}`;
      const isDuplicate = Boolean((txId && existingTxSet.has(txId)) || existingFpSet.has(fp));

      parsed.push({
        rowIndex: idx,
        selected: !isDuplicate,
        isDuplicate,
        giftDate,
        rawDonorName: donorName,
        email,
        street,
        city,
        state,
        zip,
        rawFundName,
        amountCents,
        memo,
        txId,
        matchedDonorId,
        matchedFundId,
      });
    });

    setRows(parsed);
  }, [rawRecords, mapping, donors, funds, existingCheck]);

  const handleFilePicked = async (file: File) => {
    setLastResult(null);
    setFileName(file.name);
    const text = await file.text();
    const { headers: parsedHeaders, records } = parseCsvMatrix(text);
    if (parsedHeaders.length === 0 || records.length === 0) {
      onNotify('The selected CSV file appears empty or has no data rows.', 'error');
      return;
    }

    const detected = detectColumnMapping(parsedHeaders);
    setHeaders(parsedHeaders);
    setRawRecords(records);
    setMapping(detected);

    // Suggest a clear batch name from the file name or month
    const baseLabel = file.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ').trim();
    setBatchLabel(baseLabel ? `Givelify Import · ${baseLabel}` : 'Givelify Monthly Report');
  };

  const summary = useMemo(() => {
    const selectedRows = rows.filter((r) => r.selected);
    const duplicateCount = rows.filter((r) => r.isDuplicate).length;
    const totalCents = selectedRows.reduce((s, r) => s + r.amountCents, 0);
    const newDonorNames = new Set(
      selectedRows
        .filter((r) => r.matchedDonorId === null)
        .map((r) => r.rawDonorName.toLowerCase()),
    );
    const newFundNames = new Set(
      selectedRows
        .filter((r) => r.matchedFundId === null)
        .map((r) => r.rawFundName.toLowerCase()),
    );

    return {
      selectedCount: selectedRows.length,
      duplicateCount,
      totalCents,
      newDonorCount: newDonorNames.size,
      newFundCount: newFundNames.size,
    };
  }, [rows]);

  const handleImportSubmit = async () => {
    const selectedRows = rows.filter((r) => r.selected);
    if (selectedRows.length === 0) {
      onNotify('Select at least one gift row to import.', 'error');
      return;
    }

    setImporting(true);
    try {
      const latestDate = selectedRows
        .map((r) => r.giftDate)
        .sort()
        .slice(-1)[0] || todayLocalIsoDate();

      const result = await apiRequest<GivelifyImportResult>('/api/import/givelify', {
        method: 'POST',
        body: JSON.stringify({
          batch_label: batchLabel.trim() || 'Givelify Monthly Report',
          batch_date: latestDate,
          rows: selectedRows.map((r) => ({
            gift_date: r.giftDate,
            donor_id: r.matchedDonorId,
            new_donor_name: r.rawDonorName,
            new_donor_email: r.email,
            new_donor_street: r.street,
            new_donor_city: r.city,
            new_donor_state: r.state,
            new_donor_zip: r.zip,
            fund_id: r.matchedFundId,
            new_fund_name: r.rawFundName,
            amount_cents: r.amountCents,
            memo: r.memo,
            external_tx_id: r.txId,
          })),
        }),
      });

      setLastResult(result);
      await loadReferenceData();
      onNotify(
        `Imported ${result.importedCount} Givelify gifts totaling ${formatCents(result.totalCents)}.`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to import Givelify CSV', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Import Monthly Givelify Report
            </h2>
            <p className="text-base text-slate-600 mt-1">
              Upload the CSV donation report exported from Givelify Analytics Studio. Each gift is
              recorded on its exact date so donor IRS year-end statements stay complete.
            </p>
          </div>
          <label className="px-5 py-3 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0">
            <Upload className="w-5 h-5" />
            <span>{fileName ? 'Choose Another CSV' : 'Select Givelify CSV'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFilePicked(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {lastResult && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-base text-emerald-950">
                <p className="font-semibold">
                  Imported {lastResult.importedCount} gifts ({formatCents(lastResult.totalCents)})
                </p>
                <p className="text-sm text-emerald-800 mt-0.5">
                  {lastResult.createdDonorsCount} new donors added ·{' '}
                  {lastResult.createdFundsCount} new funds added ·{' '}
                  {lastResult.skippedDuplicateCount} duplicates skipped
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onImportComplete}
              className="px-4 py-2 text-sm font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg whitespace-nowrap shrink-0"
            >
              View Year-End Reports
            </button>
          </div>
        )}

        {!fileName && !lastResult && (
          <div className="p-8 border-2 border-dashed border-slate-200 rounded-xl text-center space-y-2 bg-slate-50/50">
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-base font-medium text-slate-800">
              No Givelify CSV file loaded yet
            </p>
            <p className="text-sm text-slate-600 max-w-xl mx-auto">
              Uses gross donation amount for IRS tax credit (rather than net after fees) and
              automatically skips duplicate transactions if you re-import an overlapping month.
            </p>
          </div>
        )}
      </div>

      {/* Mapping & Review Table */}
      {rawRecords.length > 0 && mapping && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="flex-1 max-w-lg">
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Import Batch Label
                </label>
                <input
                  type="text"
                  value={batchLabel}
                  onChange={(e) => setBatchLabel(e.target.value)}
                  className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowColumnMapper((prev) => !prev)}
                  className="h-11 px-4 text-base font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  {showColumnMapper ? 'Hide Column Mapping' : 'Adjust CSV Columns'}
                </button>
                <button
                  type="button"
                  disabled={importing || summary.selectedCount === 0}
                  onClick={() => void handleImportSubmit()}
                  className="h-11 px-6 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {importing
                    ? 'Importing...'
                    : `Import ${summary.selectedCount} Gifts (${formatCents(summary.totalCents)})`}
                </button>
              </div>
            </div>

            {showColumnMapper && (
              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  [
                    ['dateCol', 'Date Column'],
                    ['donorNameCol', 'Donor Full Name'],
                    ['firstNameCol', 'First Name (optional)'],
                    ['lastNameCol', 'Last Name (optional)'],
                    ['amountCol', 'Gross Amount Column'],
                    ['fundCol', 'Fund / Envelope'],
                    ['emailCol', 'Donor Email'],
                    ['txIdCol', 'Transaction ID'],
                    ['memoCol', 'Memo / Note'],
                  ] as Array<[keyof ColumnMapping, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      {label}
                    </label>
                    <select
                      value={mapping[key]}
                      onChange={(e) =>
                        setMapping({ ...mapping, [key]: e.target.value })
                      }
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="">(Not mapped)</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}

            {/* Preview Summary Strip */}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-6 text-base">
              <div>
                <span className="text-slate-600 mr-2">Ready to import:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {summary.selectedCount} gifts ({formatCents(summary.totalCents)})
                </span>
              </div>
              <div>
                <span className="text-slate-600 mr-2">New donors to create:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {summary.newDonorCount}
                </span>
              </div>
              {summary.duplicateCount > 0 && (
                <div className="flex items-center gap-1.5 text-amber-800 font-medium">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>{summary.duplicateCount} duplicates unchecked automatically</span>
                </div>
              )}
            </div>
          </div>

          {/* Preview Rows Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-sm font-medium text-slate-700">
                    <th className="py-3 px-4 w-12">Use</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Givelify Donor</th>
                    <th className="py-3 px-3">Matched Ledger Donor</th>
                    <th className="py-3 px-3">Matched Fund</th>
                    <th className="py-3 px-3">Memo</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-base">
                  {rows.map((row) => (
                    <tr
                      key={row.rowIndex}
                      className={row.isDuplicate ? 'bg-amber-50/40 text-slate-500' : 'hover:bg-slate-50'}
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.rowIndex === row.rowIndex
                                  ? { ...r, selected: e.target.checked }
                                  : r,
                              ),
                            )
                          }
                          className="w-4 h-4 accent-teal-700"
                        />
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        {formatDisplayDate(row.giftDate)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{row.rawDonorName}</div>
                        {row.isDuplicate && (
                          <div className="text-xs font-medium text-amber-700">
                            Already imported
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={row.matchedDonorId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            setRows((prev) =>
                              prev.map((r) =>
                                r.rowIndex === row.rowIndex
                                  ? { ...r, matchedDonorId: val }
                                  : r,
                              ),
                            );
                          }}
                          className="h-10 px-2.5 text-sm bg-white border border-slate-300 rounded-lg max-w-[220px]"
                        >
                          <option value="">+ New Donor ({row.rawDonorName})</option>
                          {donors.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.full_name}
                              {d.is_archived ? ' (Archived)' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={row.matchedFundId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            setRows((prev) =>
                              prev.map((r) =>
                                r.rowIndex === row.rowIndex
                                  ? { ...r, matchedFundId: val }
                                  : r,
                              ),
                            );
                          }}
                          className="h-10 px-2.5 text-sm bg-white border border-slate-300 rounded-lg max-w-[190px]"
                        >
                          <option value="">+ New Fund ({row.rawFundName})</option>
                          {funds.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3 text-sm text-slate-600 max-w-[180px] truncate">
                        {row.memo || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCents(row.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
