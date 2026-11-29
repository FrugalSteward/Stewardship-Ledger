import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  Lock,
  Plus,
  Save,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  apiRequest,
  formatCents,
  formatCentsInput,
  formatDisplayDate,
  parseDollarsToCents,
  todayLocalIsoDate,
} from '../lib/api.ts';
import type {
  BatchDetail,
  BatchSummary,
  Denominations,
  Donor,
  Fund,
  PaymentMethod,
} from '../shared/types.ts';
import { DonorModal } from './DonorModal.tsx';
import { DonorSelect } from './DonorSelect.tsx';

interface EditableGiftRow {
  localKey: string;
  donor_id: number | null;
  fund_id: number | null;
  payment_method: PaymentMethod;
  check_number: string;
  amountText: string;
  amount_cents: number;
  memo: string;
  gift_date?: string;
  external_tx_id?: string;
}

const EMPTY_DENOMS: Denominations = {
  bills_100: 0,
  bills_50: 0,
  bills_20: 0,
  bills_10: 0,
  bills_5: 0,
  bills_2: 0,
  bills_1: 0,
  coins_100: 0,
  coins_50: 0,
  coins_25: 0,
  coins_10: 0,
  coins_5: 0,
  coins_1: 0,
};

const BILL_FIELDS: Array<{ key: keyof Denominations; label: string; valueCents: number }> = [
  { key: 'bills_100', label: '$100 Bills', valueCents: 10000 },
  { key: 'bills_50', label: '$50 Bills', valueCents: 5000 },
  { key: 'bills_20', label: '$20 Bills', valueCents: 2000 },
  { key: 'bills_10', label: '$10 Bills', valueCents: 1000 },
  { key: 'bills_5', label: '$5 Bills', valueCents: 500 },
  { key: 'bills_2', label: '$2 Bills', valueCents: 200 },
  { key: 'bills_1', label: '$1 Bills', valueCents: 100 },
];

const COIN_FIELDS: Array<{ key: keyof Denominations; label: string; valueCents: number }> = [
  { key: 'coins_100', label: '$1.00 Coins', valueCents: 100 },
  { key: 'coins_50', label: '$0.50 Half-Dollars', valueCents: 50 },
  { key: 'coins_25', label: '$0.25 Quarters', valueCents: 25 },
  { key: 'coins_10', label: '$0.10 Dimes', valueCents: 10 },
  { key: 'coins_5', label: '$0.05 Nickels', valueCents: 5 },
  { key: 'coins_1', label: '$0.01 Pennies', valueCents: 1 },
];

function makeRow(defaultFundId: number | null): EditableGiftRow {
  return {
    localKey: `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    donor_id: null,
    fund_id: defaultFundId,
    payment_method: 'check',
    check_number: '',
    amountText: '',
    amount_cents: 0,
    memo: '',
  };
}

interface CountOfferingsViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function CountOfferingsView({ onNotify }: CountOfferingsViewProps) {
  const [donors, setDonors] = useState<Donor[]>([]);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
  const [countDate, setCountDate] = useState<string>(todayLocalIsoDate());
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<'draft' | 'finalized'>('draft');
  const [denoms, setDenoms] = useState<Denominations>({ ...EMPTY_DENOMS });
  const [rows, setRows] = useState<EditableGiftRow[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [showPastBatches, setShowPastBatches] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [togglingLock, setTogglingLock] = useState(false);

  // Quick-add donor modal state
  const [donorModalOpen, setDonorModalOpen] = useState(false);
  const [quickAddPrefill, setQuickAddPrefill] = useState('');
  const [quickAddTargetRowKey, setQuickAddTargetRowKey] = useState<string | null>(null);

  const donorTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const defaultFundId = funds[0]?.id ?? null;
  const isLocked = Boolean(activeBatchId && status === 'finalized');

  const loadReferenceData = useCallback(async () => {
    setLoading(true);
    try {
      const [donorList, fundList, batchList] = await Promise.all([
        apiRequest<Donor[]>('/api/donors?includeArchived=false'),
        apiRequest<Fund[]>('/api/funds?includeArchived=false'),
        apiRequest<BatchSummary[]>('/api/batches'),
      ]);
      setDonors(donorList);
      setFunds(fundList);
      setBatches(batchList);

      const firstFund = fundList[0]?.id ?? null;
      setRows((prev) =>
        prev.length > 0
          ? prev
          : [makeRow(firstFund), makeRow(firstFund), makeRow(firstFund)],
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load counting workspace', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  const startFreshBatch = (fundOverride?: number | null) => {
    const fId = fundOverride !== undefined ? fundOverride : defaultFundId;
    setActiveBatchId(null);
    setCountDate(todayLocalIsoDate());
    setNotes('');
    setStatus('draft');
    setDenoms({ ...EMPTY_DENOMS });
    setRows([makeRow(fId), makeRow(fId), makeRow(fId)]);
    setIsDirty(false);
    setShowPastBatches(false);
  };

  const loadExistingBatch = async (batchId: number) => {
    try {
      const detail = await apiRequest<BatchDetail>(`/api/batches/${batchId}`);
      setActiveBatchId(detail.id);
      setCountDate(detail.count_date);
      setNotes(detail.notes);
      setStatus(detail.status);
      setDenoms({
        bills_100: detail.bills_100,
        bills_50: detail.bills_50,
        bills_20: detail.bills_20,
        bills_10: detail.bills_10,
        bills_5: detail.bills_5,
        bills_2: detail.bills_2 ?? 0,
        bills_1: detail.bills_1,
        coins_100: detail.coins_100,
        coins_50: detail.coins_50,
        coins_25: detail.coins_25,
        coins_10: detail.coins_10,
        coins_5: detail.coins_5,
        coins_1: detail.coins_1,
      });

      const mappedRows: EditableGiftRow[] = detail.gifts.map((g, idx) => ({
        localKey: `loaded-${detail.id}-${g.id ?? idx}`,
        donor_id: g.donor_id,
        fund_id: g.fund_id,
        payment_method: g.payment_method,
        check_number: g.check_number,
        amountText: formatCentsInput(g.amount_cents),
        amount_cents: g.amount_cents,
        memo: g.memo,
        gift_date: g.gift_date,
        external_tx_id: g.external_tx_id,
      }));

      setRows(mappedRows.length > 0 ? mappedRows : [makeRow(defaultFundId)]);
      setIsDirty(false);
      setShowPastBatches(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to open saved count', 'error');
    }
  };

  // Real-time financial calculations (integer cents)
  const totals = useMemo(() => {
    let checkLedgerCents = 0;
    let cashLedgerCents = 0;
    let electronicLedgerCents = 0;

    for (const row of rows) {
      if (row.amount_cents > 0) {
        if (row.payment_method === 'check') {
          checkLedgerCents += row.amount_cents;
        } else if (row.payment_method === 'electronic') {
          electronicLedgerCents += row.amount_cents;
        } else {
          cashLedgerCents += row.amount_cents;
        }
      }
    }

    const cashBillsCents = BILL_FIELDS.reduce(
      (sum, f) => sum + (denoms[f.key] || 0) * f.valueCents,
      0,
    );
    const coinsChangeCents = COIN_FIELDS.reduce(
      (sum, f) => sum + (denoms[f.key] || 0) * f.valueCents,
      0,
    );

    const physicalCashAndCoinsCents = cashBillsCents + coinsChangeCents;
    const ledgerCombinedCents = checkLedgerCents + cashLedgerCents + electronicLedgerCents;
    const finalTotalCents = physicalCashAndCoinsCents + checkLedgerCents + electronicLedgerCents;
    const cashVarianceCents = physicalCashAndCoinsCents - cashLedgerCents;

    return {
      checkLedgerCents,
      cashLedgerCents,
      electronicLedgerCents,
      cashBillsCents,
      coinsChangeCents,
      physicalCashAndCoinsCents,
      ledgerCombinedCents,
      finalTotalCents,
      cashVarianceCents,
    };
  }, [rows, denoms]);

  const updateRow = (localKey: string, patch: Partial<EditableGiftRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.localKey === localKey ? { ...row, ...patch } : row)),
    );
    setIsDirty(true);
  };

  const addRowAndFocus = (focusNew = true) => {
    const next = makeRow(defaultFundId);
    setRows((prev) => [...prev, next]);
    setIsDirty(true);
    if (focusNew) {
      setTimeout(() => {
        donorTriggerRefs.current[next.localKey]?.focus();
      }, 20);
    }
  };

  const removeRow = (localKey: string) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [makeRow(defaultFundId)];
      }
      return prev.filter((r) => r.localKey !== localKey);
    });
    setIsDirty(true);
  };

  const updateDenom = (key: keyof Denominations, rawValue: string) => {
    const parsed = Number.parseInt(rawValue.replace(/[^0-9]/g, ''), 10);
    const qty = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    setDenoms((prev) => ({ ...prev, [key]: qty }));
    setIsDirty(true);
  };

  const handleSetBatchLocked = async (locked: boolean) => {
    if (!activeBatchId) return;
    setTogglingLock(true);
    try {
      const updated = await apiRequest<BatchDetail>(`/api/batches/${activeBatchId}/lock`, {
        method: 'PATCH',
        body: JSON.stringify({ locked }),
      });
      setStatus(updated.status);
      const updatedBatches = await apiRequest<BatchSummary[]>('/api/batches');
      setBatches(updatedBatches);
      onNotify(
        locked
          ? 'Counting batch locked.'
          : 'Counting batch unlocked for editing. Click Save & Lock Count when done.',
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to change batch lock', 'error');
    } finally {
      setTogglingLock(false);
    }
  };

  const handleSaveBatch = async () => {
    const targetStatus = 'finalized' as const;

    // Filter out completely blank rows, validate partial rows
    const nonEmptyRows = rows.filter(
      (r) => r.donor_id !== null || r.amount_cents > 0 || r.check_number.trim() || r.memo.trim(),
    );

    for (let i = 0; i < nonEmptyRows.length; i++) {
      const r = nonEmptyRows[i];
      if (!r.donor_id) {
        onNotify(`Row ${i + 1}: Please select a donor before saving.`, 'error');
        return;
      }
      if (!r.fund_id) {
        onNotify(`Row ${i + 1}: Please select a fund designation.`, 'error');
        return;
      }
      if (r.amount_cents <= 0) {
        onNotify(`Row ${i + 1}: Please enter an amount greater than $0.00.`, 'error');
        return;
      }
    }

    if (
      nonEmptyRows.length === 0 &&
      totals.physicalCashAndCoinsCents === 0 &&
      !notes.trim()
    ) {
      onNotify('Enter at least one gift or denomination count before saving.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        count_date: countDate,
        notes: notes.trim(),
        status: targetStatus,
        ...denoms,
        gifts: nonEmptyRows.map((r, idx) => ({
          donor_id: r.donor_id!,
          fund_id: r.fund_id!,
          payment_method: r.payment_method,
          check_number: r.check_number.trim(),
          amount_cents: r.amount_cents,
          memo: r.memo.trim(),
          gift_date: r.gift_date || '',
          external_tx_id: r.external_tx_id || '',
          sort_order: idx,
        })),
      };

      const saved = activeBatchId
        ? await apiRequest<BatchDetail>(`/api/batches/${activeBatchId}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiRequest<BatchDetail>('/api/batches', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      setActiveBatchId(saved.id);
      setStatus(saved.status);
      setIsDirty(false);

      const updatedBatches = await apiRequest<BatchSummary[]>('/api/batches');
      setBatches(updatedBatches);

      onNotify('Offering count saved and locked.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save counting batch', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBatch = async (id: number) => {
    try {
      await apiRequest(`/api/batches/${id}`, { method: 'DELETE' });
      const updatedBatches = await apiRequest<BatchSummary[]>('/api/batches');
      setBatches(updatedBatches);
      setConfirmDeleteId(null);
      if (activeBatchId === id) {
        startFreshBatch();
      }
      onNotify('Counting batch deleted.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete batch', 'error');
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-base text-slate-500">Loading offering counting workspace...</div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Batch Selector + Metadata Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex-1 max-w-2xl">
            <label
              htmlFor="batch-selector"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Counting Batch
            </label>
            <select
              id="batch-selector"
              value={activeBatchId ?? 'new'}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'new') {
                  startFreshBatch();
                } else {
                  void loadExistingBatch(Number(val));
                }
              }}
              className="w-full h-11 px-3.5 text-base bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="new">+ Start New Offering Count ({formatDisplayDate(todayLocalIsoDate())})</option>
              {batches.map((b) => {
                const physicalCash = b.denomination_cash_cents + b.denomination_coin_cents;
                const cashUsed = physicalCash > 0 ? physicalCash : b.cash_ledger_cents;
                const combined =
                  b.check_total_cents + cashUsed + (b.electronic_total_cents || 0);
                const lockLabel = b.status === 'finalized' ? 'Locked' : 'Unlocked';
                const noteText = b.notes || 'Weekly Offering';
                return (
                  <option key={b.id} value={b.id}>
                    {formatDisplayDate(b.count_date)} — {noteText} ({formatCents(combined)}) · {lockLabel}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowPastBatches((prev) => !prev)}
              className="h-11 px-4 text-base font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <History className="w-4 h-4" />
              All Batches ({batches.length})
            </button>

            <button
              type="button"
              onClick={() => startFreshBatch()}
              className="h-11 px-4 text-base font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              New Count
            </button>

            {isLocked ? (
              <button
                type="button"
                disabled={togglingLock}
                onClick={() => void handleSetBatchLocked(false)}
                className="h-11 px-5 text-base font-medium text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Unlock className="w-4 h-4" />
                {togglingLock ? 'Unlocking...' : 'Unlock Batch'}
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveBatch()}
                className="h-11 px-5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save & Lock Count'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="count-date"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Offering Date
            </label>
            <input
              id="count-date"
              type="date"
              disabled={isLocked}
              value={countDate}
              onChange={(e) => {
                setCountDate(e.target.value);
                setIsDirty(true);
              }}
              className={`w-full h-11 px-3.5 text-base font-mono border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                isLocked
                  ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                  : 'bg-white border-slate-300'
              }`}
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="count-notes"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Service / Batch Notes
            </label>
            <input
              id="count-notes"
              type="text"
              disabled={isLocked}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setIsDirty(true);
              }}
              placeholder="e.g. Sunday Morning Service"
              className={`w-full h-11 px-3.5 text-base border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                isLocked
                  ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                  : 'bg-white border-slate-300'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Locked Status Banner */}
      {isLocked && (
        <div className="bg-slate-100 border border-slate-300 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-base text-slate-800">
            <Lock className="w-5 h-5 text-slate-700 shrink-0" />
            <span>
              <strong>Batch Locked:</strong> This count has been saved and locked against
              accidental changes.
            </span>
          </div>
          <button
            type="button"
            disabled={togglingLock}
            onClick={() => void handleSetBatchLocked(false)}
            className="px-4 py-2 text-sm font-medium text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Unlock className="w-4 h-4" />
            {togglingLock ? 'Unlocking...' : 'Unlock to Edit'}
          </button>
        </div>
      )}

      {/* Expandable Past Counts Panel */}
      {showPastBatches && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">All Counting Batches</h2>
            <button
              type="button"
              onClick={() => setShowPastBatches(false)}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          {batches.length === 0 ? (
            <div className="p-6 text-base text-slate-500">
              No saved counts yet. Enter gifts below and click Save & Lock Count.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-sm font-medium text-slate-600 bg-slate-50/70">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Gifts</th>
                    <th className="py-3 px-4 text-right">Checks / Online</th>
                    <th className="py-3 px-4 text-right">Cash & Coins</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-base">
                  {batches.map((b) => {
                    const physicalCash = b.denomination_cash_cents + b.denomination_coin_cents;
                    const cashUsed =
                      physicalCash > 0 ? physicalCash : b.cash_ledger_cents;
                    const combined =
                      b.check_total_cents + cashUsed + (b.electronic_total_cents || 0);
                    const isCurrent = activeBatchId === b.id;
                    const batchLocked = b.status === 'finalized';

                    return (
                      <tr
                        key={b.id}
                        className={isCurrent ? 'bg-teal-50/50' : 'hover:bg-slate-50'}
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatDisplayDate(b.count_date)}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {b.notes || 'Weekly Offering'}
                          {b.source === 'givelify' && (
                            <span className="ml-2 text-sm text-teal-700 font-medium">
                              · Givelify
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-sm whitespace-nowrap">
                          {batchLocked ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                              <Lock className="w-3.5 h-3.5" />
                              Locked
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                              <Unlock className="w-3.5 h-3.5" />
                              Unlocked
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {b.gift_count}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatCents(b.check_total_cents + (b.electronic_total_cents || 0))}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatCents(cashUsed)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatCents(combined)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void loadExistingBatch(b.id)}
                              className="px-3 py-1.5 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md"
                            >
                              {isCurrent ? 'Loaded' : 'Open'}
                            </button>
                            {!batchLocked &&
                              (confirmDeleteId === b.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteBatch(b.id)}
                                  className="px-3 py-1.5 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-md"
                                >
                                  Confirm Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(b.id)}
                                  className="px-2.5 py-1.5 text-sm text-slate-500 hover:text-red-700 rounded-md"
                                >
                                  Delete
                                </button>
                              ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Main 2-Column Counting Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Spreadsheet Gift Entry Table */}
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-visible">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Donor Gift Sheet
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                {activeBatchId
                  ? isLocked
                    ? `Locked batch from ${formatDisplayDate(countDate)}`
                    : `Unlocked batch from ${formatDisplayDate(countDate)}${isDirty ? ' · Unsaved changes' : ''}`
                  : `New count for ${formatDisplayDate(countDate)}${isDirty ? ' · Unsaved changes' : ''}`}
              </p>
            </div>
            <div className="flex items-center gap-6 text-base font-mono tabular-nums">
              <div>
                <span className="text-sm font-sans text-slate-500 mr-2">Checks:</span>
                <span className="font-semibold text-slate-900">
                  {formatCents(totals.checkLedgerCents)}
                </span>
              </div>
              <div>
                <span className="text-sm font-sans text-slate-500 mr-2">Cash Rows:</span>
                <span className="font-semibold text-slate-900">
                  {formatCents(totals.cashLedgerCents)}
                </span>
              </div>
              <div>
                <span className="text-sm font-sans text-slate-500 mr-2">Sheet Total:</span>
                <span className="font-bold text-teal-800">
                  {formatCents(totals.ledgerCombinedCents)}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-visible">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-sm font-medium text-slate-700">
                  <th className="py-3 pl-4 pr-2 w-10">#</th>
                  <th className="py-3 px-2 min-w-[210px]">Donor Name</th>
                  <th className="py-3 px-2 min-w-[165px]">Fund</th>
                  <th className="py-3 px-2 w-36">Type</th>
                  <th className="py-3 px-2 min-w-[130px]">Check # / Memo</th>
                  <th className="py-3 px-2 w-36 text-right">Amount ($)</th>
                  <th className="py-3 pl-2 pr-4 w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row, index) => (
                  <tr key={row.localKey} className="hover:bg-slate-50/70">
                    <td className="py-2 pl-4 pr-2 text-sm font-mono tabular-nums text-slate-400">
                      {index + 1}
                    </td>

                    <td className="py-2 px-2">
                      <DonorSelect
                        donors={donors}
                        value={row.donor_id}
                        disabled={isLocked}
                        inputRef={(el) => {
                          donorTriggerRefs.current[row.localKey] = el;
                        }}
                        onChange={(donorId) => updateRow(row.localKey, { donor_id: donorId })}
                        onQuickAdd={(prefill) => {
                          setQuickAddPrefill(prefill);
                          setQuickAddTargetRowKey(row.localKey);
                          setDonorModalOpen(true);
                        }}
                      />
                    </td>

                    <td className="py-2 px-2">
                      <select
                        disabled={isLocked}
                        value={row.fund_id ?? ''}
                        onChange={(e) =>
                          updateRow(row.localKey, {
                            fund_id: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className={`w-full h-11 px-3 text-base border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          isLocked
                            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        <option value="" disabled>
                          Select fund...
                        </option>
                        {funds.map((fund) => (
                          <option key={fund.id} value={fund.id}>
                            {fund.name}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2 px-2">
                      {row.payment_method === 'electronic' ? (
                        <div className="h-11 px-3 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium flex items-center justify-center">
                          Online
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-lg h-11">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => updateRow(row.localKey, { payment_method: 'check' })}
                            className={`text-sm font-medium rounded-md transition-colors ${
                              row.payment_method === 'check'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            } ${isLocked ? 'cursor-not-allowed opacity-80' : ''}`}
                          >
                            Check
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => updateRow(row.localKey, { payment_method: 'cash' })}
                            className={`text-sm font-medium rounded-md transition-colors ${
                              row.payment_method === 'cash'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            } ${isLocked ? 'cursor-not-allowed opacity-80' : ''}`}
                          >
                            Cash
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="py-2 px-2">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={row.payment_method === 'check' ? row.check_number : row.memo}
                        onChange={(e) =>
                          row.payment_method === 'check'
                            ? updateRow(row.localKey, { check_number: e.target.value })
                            : updateRow(row.localKey, { memo: e.target.value })
                        }
                        placeholder={row.payment_method === 'check' ? 'Check #' : 'Memo (opt.)'}
                        className={`w-full h-11 px-3 text-base border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          isLocked
                            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </td>

                    <td className="py-2 px-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={isLocked}
                        value={row.amountText}
                        onChange={(e) => {
                          const text = e.target.value;
                          updateRow(row.localKey, {
                            amountText: text,
                            amount_cents: parseDollarsToCents(text),
                          });
                        }}
                        onBlur={() => {
                          if (row.amount_cents > 0) {
                            updateRow(row.localKey, {
                              amountText: formatCentsInput(row.amount_cents),
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (isLocked) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (index === rows.length - 1) {
                              addRowAndFocus(true);
                            }
                          } else if (
                            e.key === 'Tab' &&
                            !e.shiftKey &&
                            index === rows.length - 1 &&
                            row.amount_cents > 0
                          ) {
                            e.preventDefault();
                            addRowAndFocus(true);
                          }
                        }}
                        placeholder="0.00"
                        className={`w-full h-11 px-3 text-right text-base font-mono tabular-nums border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          isLocked
                            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </td>

                    <td className="py-2 pl-2 pr-4 text-right">
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={() => removeRow(row.localKey)}
                          aria-label={`Remove row ${index + 1}`}
                          className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
            {isLocked ? (
              <p className="text-sm text-slate-600">
                Read-only view. Click <strong>Unlock Batch</strong> above to add or change gifts.
              </p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => addRowAndFocus(true)}
                  className="px-4 py-2.5 text-base font-medium text-teal-800 bg-white border border-teal-700/30 hover:bg-teal-50 rounded-lg transition-colors flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Add Gift Row
                </button>

                <p className="text-sm text-slate-500">
                  Tip: Press <kbd className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-xs">Enter</kbd> or{' '}
                  <kbd className="px-1.5 py-0.5 bg-white border border-slate-300 rounded text-xs">Tab</kbd> in the last Amount box to add another row.
                </p>
              </>
            )}
          </div>
        </div>

        {/* Right: Denomination Counter + Real-Time Summary */}
        <div className="xl:col-span-4 space-y-6">
          {/* Live Totals & Reconciliation Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Counting Summary</h2>

            <div className="space-y-3 text-base">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Cash Total (Bills)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatCents(totals.cashBillsCents)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Change Total (Coins)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatCents(totals.coinsChangeCents)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Check Total</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatCents(totals.checkLedgerCents)}
                </span>
              </div>
              {totals.electronicLedgerCents > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Online / Givelify</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatCents(totals.electronicLedgerCents)}
                  </span>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-baseline justify-between">
                <span className="text-lg font-semibold text-slate-900">Final Total</span>
                <span className="text-3xl font-bold font-mono tabular-nums text-teal-800">
                  {formatCents(totals.finalTotalCents)}
                </span>
              </div>
            </div>

            {/* Cash Reconciliation Check */}
            {totals.cashVarianceCents === 0 ? (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-sm text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Cash & Change Balanced</p>
                  <p className="text-emerald-800 mt-0.5">
                    Counted cash ({formatCents(totals.physicalCashAndCoinsCents)}) matches cash
                    entries on the gift sheet.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-sm text-amber-950">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Cash Difference:{' '}
                    {totals.cashVarianceCents > 0 ? '+' : ''}
                    {formatCents(totals.cashVarianceCents)}
                  </p>
                  <p className="text-amber-900 mt-0.5">
                    Physical cash ({formatCents(totals.physicalCashAndCoinsCents)}) vs. cash
                    gift rows ({formatCents(totals.cashLedgerCents)}).
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Physical Bills Counter */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Cash Bills</h3>
              <span className="text-base font-mono tabular-nums font-semibold text-slate-900">
                {formatCents(totals.cashBillsCents)}
              </span>
            </div>

            <div className="space-y-2.5">
              {BILL_FIELDS.map((field) => {
                const qty = denoms[field.key] || 0;
                const lineCents = qty * field.valueCents;
                return (
                  <div
                    key={field.key}
                    className="grid grid-cols-12 items-center gap-2"
                  >
                    <label
                      htmlFor={`denom-${field.key}`}
                      className="col-span-5 text-base font-medium text-slate-700"
                    >
                      {field.label}
                    </label>
                    <div className="col-span-3">
                      <input
                        id={`denom-${field.key}`}
                        type="number"
                        min={0}
                        disabled={isLocked}
                        value={qty === 0 ? '' : qty}
                        onChange={(e) => updateDenom(field.key, e.target.value)}
                        placeholder="0"
                        className={`w-full h-10 px-2.5 text-center text-base font-mono tabular-nums border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          isLocked
                            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div className="col-span-4 text-right text-base font-mono tabular-nums text-slate-700">
                      {formatCents(lineCents)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Physical Coins / Change Counter */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Coins / Change</h3>
              <span className="text-base font-mono tabular-nums font-semibold text-slate-900">
                {formatCents(totals.coinsChangeCents)}
              </span>
            </div>

            <div className="space-y-2.5">
              {COIN_FIELDS.map((field) => {
                const qty = denoms[field.key] || 0;
                const lineCents = qty * field.valueCents;
                return (
                  <div
                    key={field.key}
                    className="grid grid-cols-12 items-center gap-2"
                  >
                    <label
                      htmlFor={`denom-${field.key}`}
                      className="col-span-5 text-base font-medium text-slate-700"
                    >
                      {field.label}
                    </label>
                    <div className="col-span-3">
                      <input
                        id={`denom-${field.key}`}
                        type="number"
                        min={0}
                        disabled={isLocked}
                        value={qty === 0 ? '' : qty}
                        onChange={(e) => updateDenom(field.key, e.target.value)}
                        placeholder="0"
                        className={`w-full h-10 px-2.5 text-center text-base font-mono tabular-nums border rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 ${
                          isLocked
                            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
                            : 'bg-white border-slate-300'
                        }`}
                      />
                    </div>
                    <div className="col-span-4 text-right text-base font-mono tabular-nums text-slate-700">
                      {formatCents(lineCents)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <DonorModal
        isOpen={donorModalOpen}
        initialName={quickAddPrefill}
        onClose={() => setDonorModalOpen(false)}
        onSaved={(newDonor) => {
          setDonors((prev) =>
            [...prev, newDonor].sort((a, b) =>
              a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' }),
            ),
          );
          if (quickAddTargetRowKey) {
            updateRow(quickAddTargetRowKey, { donor_id: newDonor.id });
          }
          setDonorModalOpen(false);
          onNotify(`Added donor "${newDonor.full_name}".`, 'success');
        }}
      />
    </div>
  );
}
