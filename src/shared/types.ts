export interface RecentDatabaseEntry {
  path: string;
  name: string;
  lastOpenedAt: string;
  exists?: boolean;
  lockInfo?: DatabaseLockInfo | null;
}

export interface DatabaseLockInfo {
  hostname: string;
  pid: number;
  openedAt: string;
}

export interface DatabaseStatusResponse {
  isOpen: boolean;
  activePath: string | null;
  activeName: string | null;
  hostname: string;
  recentDatabases: RecentDatabaseEntry[];
  suggestedDefaultPath: string;
  cloudShortcuts: Array<{ label: string; path: string }>;
}

export interface FilesystemItem {
  name: string;
  path: string;
  type: 'directory' | 'file';
  sizeBytes?: number;
  modifiedAt?: string;
  hasLock?: boolean;
}

export interface BrowseResponse {
  currentDir: string;
  parentDir: string | null;
  items: FilesystemItem[];
  shortcuts: Array<{ label: string; path: string }>;
}

export interface Donor {
  id: number;
  full_name: string;
  envelope_number: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  email: string;
  phone: string;
  is_archived: number;
  created_at: string;
  ytd_cents?: number;
  gift_count?: number;
}

export interface Fund {
  id: number;
  name: string;
  description: string;
  is_archived: number;
  sort_order: number;
}

export interface Denominations {
  bills_100: number;
  bills_50: number;
  bills_20: number;
  bills_10: number;
  bills_5: number;
  bills_2: number;
  bills_1: number;
  coins_100: number;
  coins_50: number;
  coins_25: number;
  coins_10: number;
  coins_5: number;
  coins_1: number;
}

export type PaymentMethod = 'check' | 'cash' | 'electronic';

export interface GiftRow {
  id?: number;
  batch_id?: number;
  donor_id: number | null;
  donor_name?: string;
  fund_id: number | null;
  fund_name?: string;
  payment_method: PaymentMethod;
  check_number: string;
  amount_cents: number;
  memo: string;
  gift_date?: string;
  external_tx_id?: string;
  sort_order: number;
}

export interface BatchSummary {
  id: number;
  count_date: string;
  notes: string;
  status: 'draft' | 'finalized';
  source: 'manual' | 'givelify';
  gift_count: number;
  check_total_cents: number;
  cash_ledger_cents: number;
  electronic_total_cents: number;
  denomination_cash_cents: number;
  denomination_coin_cents: number;
  created_at: string;
  updated_at: string;
}

export interface BatchDetail extends Denominations {
  id: number;
  count_date: string;
  notes: string;
  status: 'draft' | 'finalized';
  source: 'manual' | 'givelify';
  created_at: string;
  updated_at: string;
  gifts: GiftRow[];
}

export interface ChurchSettings {
  id: number;
  church_name: string;
  address_line1: string;
  address_line2: string;
  ein: string;
  treasurer_name: string;
  treasurer_title: string;
  irs_disclosure_text: string;
}

export interface YearEndGiftItem {
  id: number;
  count_date: string;
  fund_name: string;
  payment_method: PaymentMethod;
  check_number: string;
  memo: string;
  amount_cents: number;
}

export interface YearEndDonorSummary {
  donor_id: number;
  full_name: string;
  envelope_number: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  has_complete_address: boolean;
  total_cents: number;
  gift_count: number;
  fund_totals: Array<{ fund_name: string; total_cents: number }>;
  gifts: YearEndGiftItem[];
}

export interface YearEndReportResponse {
  year: number;
  availableYears: number[];
  church: ChurchSettings;
  donors: YearEndDonorSummary[];
  grandTotalCents: number;
  totalGifts: number;
  missingAddressCount: number;
}

export interface GivelifyImportRowInput {
  gift_date: string;
  donor_id: number | null;
  new_donor_name: string;
  new_donor_email?: string;
  new_donor_street?: string;
  new_donor_city?: string;
  new_donor_state?: string;
  new_donor_zip?: string;
  fund_id: number | null;
  new_fund_name?: string;
  amount_cents: number;
  memo: string;
  external_tx_id: string;
}

export interface GivelifyImportCheckResponse {
  existingTxIds: string[];
  existingFingerprints: string[];
}

export interface GivelifyImportResult {
  batchId: number;
  importedCount: number;
  skippedDuplicateCount: number;
  createdDonorsCount: number;
  createdFundsCount: number;
  totalCents: number;
}
