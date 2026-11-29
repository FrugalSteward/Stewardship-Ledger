import { Router, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import {
  DatabaseLockedError,
  DEFAULT_IRS_DISCLOSURE,
  dbManager,
} from './dbManager.ts';
import { generateYearEndPdfBuffer } from './pdfGenerator.ts';
import type {
  BatchDetail,
  BatchSummary,
  ChurchSettings,
  Donor,
  Fund,
  GiftRow,
  GivelifyImportCheckResponse,
  GivelifyImportResult,
  PaymentMethod,
  YearEndDonorSummary,
  YearEndGiftItem,
} from '../shared/types.ts';

const openDbSchema = z.object({
  path: z.string().min(1).max(1000),
  createNew: z.boolean().optional(),
  forceOverride: z.boolean().optional(),
});

const copyDbSchema = z.object({
  destinationPath: z.string().min(1).max(1000),
  switchAfterCopy: z.boolean().optional(),
});

const donorSchema = z.object({
  full_name: z.string().trim().min(1, 'Donor name is required').max(200),
  envelope_number: z.string().trim().max(40).optional().default(''),
  street: z.string().trim().max(250).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(40).optional().default(''),
  zip: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(160).optional().default(''),
  phone: z.string().trim().max(50).optional().default(''),
});

const fundSchema = z.object({
  name: z.string().trim().min(1, 'Fund name is required').max(120),
  description: z.string().trim().max(300).optional().default(''),
  is_archived: z.boolean().optional(),
});

const giftInputSchema = z.object({
  donor_id: z.number().int().positive(),
  fund_id: z.number().int().positive(),
  payment_method: z.enum(['check', 'cash', 'electronic']),
  check_number: z.string().trim().max(40).optional().default(''),
  amount_cents: z.number().int().min(0).max(100_000_000),
  memo: z.string().trim().max(240).optional().default(''),
  gift_date: z.string().trim().max(20).optional().default(''),
  external_tx_id: z.string().trim().max(160).optional().default(''),
  sort_order: z.number().int().min(0).optional(),
});

const batchInputSchema = z.object({
  count_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  notes: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['draft', 'finalized']).optional().default('draft'),
  bills_100: z.number().int().min(0).max(100000).default(0),
  bills_50: z.number().int().min(0).max(100000).default(0),
  bills_20: z.number().int().min(0).max(100000).default(0),
  bills_10: z.number().int().min(0).max(100000).default(0),
  bills_5: z.number().int().min(0).max(100000).default(0),
  bills_2: z.number().int().min(0).max(100000).default(0),
  bills_1: z.number().int().min(0).max(100000).default(0),
  coins_100: z.number().int().min(0).max(100000).default(0),
  coins_50: z.number().int().min(0).max(100000).default(0),
  coins_25: z.number().int().min(0).max(100000).default(0),
  coins_10: z.number().int().min(0).max(100000).default(0),
  coins_5: z.number().int().min(0).max(100000).default(0),
  coins_1: z.number().int().min(0).max(100000).default(0),
  gifts: z.array(giftInputSchema).max(2000),
});

const givelifyRowSchema = z.object({
  gift_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Gift date must be YYYY-MM-DD'),
  donor_id: z.number().int().positive().nullable(),
  new_donor_name: z.string().trim().max(200).default(''),
  new_donor_email: z.string().trim().max(160).optional().default(''),
  new_donor_street: z.string().trim().max(250).optional().default(''),
  new_donor_city: z.string().trim().max(120).optional().default(''),
  new_donor_state: z.string().trim().max(40).optional().default(''),
  new_donor_zip: z.string().trim().max(30).optional().default(''),
  fund_id: z.number().int().positive().nullable(),
  new_fund_name: z.string().trim().max(120).optional().default(''),
  amount_cents: z.number().int().positive().max(100_000_000),
  memo: z.string().trim().max(240).optional().default(''),
  external_tx_id: z.string().trim().max(160).optional().default(''),
});

const givelifyImportSchema = z.object({
  batch_label: z.string().trim().min(1).max(200),
  batch_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rows: z.array(givelifyRowSchema).min(1).max(5000),
});

const settingsSchema = z.object({
  church_name: z.string().trim().min(1, 'Church name is required').max(200),
  address_line1: z.string().trim().max(200).optional().default(''),
  address_line2: z.string().trim().max(200).optional().default(''),
  ein: z.string().trim().max(40).optional().default(''),
  treasurer_name: z.string().trim().max(160).optional().default(''),
  treasurer_title: z.string().trim().max(120).optional().default(''),
  irs_disclosure_text: z.string().trim().max(2000).optional().default(DEFAULT_IRS_DISCLOSURE),
});

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function buildGiftFingerprint(
  effectiveDate: string,
  donorName: string,
  amountCents: number,
  fundName: string,
): string {
  return `${effectiveDate}|${donorName.trim().toLowerCase()}|${amountCents}|${fundName.trim().toLowerCase()}`;
}

function getYearEndReportData(year: number, donorIdFilter?: number) {
  const db = dbManager.getDb();
  const church = db
    .prepare('SELECT * FROM church_settings WHERE id = 1')
    .get() as ChurchSettings;

  const yearsRows = db
    .prepare(
      `SELECT DISTINCT CAST(strftime('%Y', COALESCE(NULLIF(g.gift_date, ''), b.count_date)) AS INTEGER) AS yr
       FROM gifts g
       INNER JOIN batches b ON b.id = g.batch_id
       UNION
       SELECT DISTINCT CAST(strftime('%Y', count_date) AS INTEGER) AS yr FROM batches
       ORDER BY yr DESC`,
    )
    .all() as Array<{ yr: number }>;

  const currentYear = new Date().getFullYear();
  const availableYearsSet = new Set<number>([currentYear, year, ...yearsRows.map((r) => r.yr)]);
  const availableYears = Array.from(availableYearsSet).sort((a, b) => b - a);

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  const sql = `
    SELECT
      g.id,
      g.amount_cents,
      g.payment_method,
      g.check_number,
      g.memo,
      COALESCE(NULLIF(g.gift_date, ''), b.count_date) AS effective_date,
      f.name AS fund_name,
      d.id AS donor_id,
      d.full_name,
      d.envelope_number,
      d.street,
      d.city,
      d.state,
      d.zip
    FROM gifts g
    INNER JOIN batches b ON b.id = g.batch_id
    INNER JOIN donors d ON d.id = g.donor_id
    INNER JOIN funds f ON f.id = g.fund_id
    WHERE COALESCE(NULLIF(g.gift_date, ''), b.count_date) >= ?
      AND COALESCE(NULLIF(g.gift_date, ''), b.count_date) <= ?
      AND g.amount_cents > 0
    ${donorIdFilter ? 'AND d.id = ?' : ''}
    ORDER BY d.full_name COLLATE NOCASE ASC, effective_date ASC, g.id ASC
  `;

  const rows = (
    donorIdFilter
      ? db.prepare(sql).all(yearStart, yearEnd, donorIdFilter)
      : db.prepare(sql).all(yearStart, yearEnd)
  ) as Array<{
    id: number;
    amount_cents: number;
    payment_method: PaymentMethod;
    check_number: string;
    memo: string;
    effective_date: string;
    fund_name: string;
    donor_id: number;
    full_name: string;
    envelope_number: string;
    street: string;
    city: string;
    state: string;
    zip: string;
  }>;

  const donorMap = new Map<number, YearEndDonorSummary>();

  for (const row of rows) {
    let entry = donorMap.get(row.donor_id);
    if (!entry) {
      const hasAddress = Boolean(
        row.street.trim() && row.city.trim() && (row.state.trim() || row.zip.trim()),
      );
      entry = {
        donor_id: row.donor_id,
        full_name: row.full_name,
        envelope_number: row.envelope_number,
        street: row.street,
        city: row.city,
        state: row.state,
        zip: row.zip,
        has_complete_address: hasAddress,
        total_cents: 0,
        gift_count: 0,
        fund_totals: [],
        gifts: [],
      };
      donorMap.set(row.donor_id, entry);
    }

    const giftItem: YearEndGiftItem = {
      id: row.id,
      count_date: row.effective_date,
      fund_name: row.fund_name,
      payment_method: row.payment_method,
      check_number: row.check_number,
      memo: row.memo,
      amount_cents: row.amount_cents,
    };

    entry.gifts.push(giftItem);
    entry.total_cents += row.amount_cents;
    entry.gift_count += 1;

    const existingFund = entry.fund_totals.find((f) => f.fund_name === row.fund_name);
    if (existingFund) {
      existingFund.total_cents += row.amount_cents;
    } else {
      entry.fund_totals.push({ fund_name: row.fund_name, total_cents: row.amount_cents });
    }
  }

  const donors = Array.from(donorMap.values());
  const grandTotalCents = donors.reduce((sum, d) => sum + d.total_cents, 0);
  const totalGifts = donors.reduce((sum, d) => sum + d.gift_count, 0);
  const missingAddressCount = donors.filter((d) => !d.has_complete_address).length;

  return {
    year,
    availableYears,
    church,
    donors,
    grandTotalCents,
    totalGifts,
    missingAddressCount,
  };
}

export function createApiRouter(): Router {
  const router = Router();

  // --- Database Picker, Lifecycle & Backup ---

  router.get('/db/status', (_req: Request, res: Response) => {
    res.json(dbManager.getStatus());
  });

  router.get('/db/browse', (req: Request, res: Response) => {
    try {
      const dir = typeof req.query.dir === 'string' ? req.query.dir : undefined;
      res.json(dbManager.browseDirectory(dir));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to browse folder';
      res.status(400).json({ error: message });
    }
  });

  router.post('/db/open', (req: Request, res: Response) => {
    const parsed = openDbSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid database path' });
      return;
    }

    try {
      const status = dbManager.openDatabase(parsed.data.path, {
        createNew: parsed.data.createNew,
        forceOverride: parsed.data.forceOverride,
      });
      res.json(status);
    } catch (err) {
      if (err instanceof DatabaseLockedError) {
        res.status(409).json({
          error: err.message,
          code: 'DATABASE_LOCKED',
          lockInfo: err.lockInfo,
          targetPath: err.targetPath,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to open database';
      res.status(400).json({ error: message });
    }
  });

  router.post('/db/close', (_req: Request, res: Response) => {
    dbManager.closeDatabase();
    res.json(dbManager.getStatus());
  });

  router.get('/db/backup', (_req: Request, res: Response) => {
    let tempBackupPath: string | null = null;
    try {
      tempBackupPath = dbManager.createVacuumBackupFile();
      const today = new Date().toISOString().slice(0, 10);
      const activeName = dbManager.getActivePath()
        ? path.basename(dbManager.getActivePath()!, '.db')
        : 'church-giving';
      const downloadName = `${activeName}-backup-${today}.db`;

      res.download(tempBackupPath, downloadName, (downloadErr) => {
        if (tempBackupPath && fs.existsSync(tempBackupPath)) {
          try {
            fs.unlinkSync(tempBackupPath);
          } catch {
            // Ignore cleanup failure
          }
        }
        if (downloadErr && !res.headersSent) {
          res.status(500).json({ error: 'Failed to stream backup file' });
        }
      });
    } catch (err) {
      if (tempBackupPath && fs.existsSync(tempBackupPath)) {
        try {
          fs.unlinkSync(tempBackupPath);
        } catch {
          // Ignore cleanup failure
        }
      }
      const message = err instanceof Error ? err.message : 'Failed to create backup';
      res.status(400).json({ error: message });
    }
  });

  router.post('/db/copy-to', (req: Request, res: Response) => {
    const parsed = copyDbSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid destination path' });
      return;
    }

    try {
      const copiedPath = dbManager.createVacuumBackupFile(parsed.data.destinationPath);
      if (parsed.data.switchAfterCopy) {
        const status = dbManager.openDatabase(copiedPath);
        res.json({ copiedPath, status });
        return;
      }
      res.json({ copiedPath, status: dbManager.getStatus() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to copy database';
      res.status(400).json({ error: message });
    }
  });

  // Require an open database for all ledger endpoints below
  router.use((req: Request, res: Response, next) => {
    if (req.path.startsWith('/db/')) {
      next();
      return;
    }
    try {
      dbManager.getDb();
      next();
    } catch {
      res.status(409).json({
        error: 'No database is currently open. Please select a database file first.',
        code: 'NO_DATABASE_OPEN',
      });
    }
  });

  // --- Donors ---

  router.get('/donors', (req: Request, res: Response) => {
    const db = dbManager.getDb();
    const includeArchived = req.query.includeArchived === 'true';
    const currentYear = String(new Date().getFullYear());

    const rows = db
      .prepare(
        `SELECT
          d.*,
          COALESCE((
            SELECT SUM(g.amount_cents)
            FROM gifts g
            INNER JOIN batches b ON b.id = g.batch_id
            WHERE g.donor_id = d.id
              AND strftime('%Y', COALESCE(NULLIF(g.gift_date, ''), b.count_date)) = ?
          ), 0) AS ytd_cents,
          COALESCE((
            SELECT COUNT(g.id)
            FROM gifts g
            WHERE g.donor_id = d.id
          ), 0) AS gift_count
         FROM donors d
         ${includeArchived ? '' : 'WHERE d.is_archived = 0'}
         ORDER BY d.is_archived ASC, d.full_name COLLATE NOCASE ASC`,
      )
      .all(currentYear) as Donor[];

    res.json(rows);
  });

  router.post('/donors', (req: Request, res: Response) => {
    const parsed = donorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid donor fields' });
      return;
    }
    const db = dbManager.getDb();
    const d = parsed.data;
    const info = db
      .prepare(
        `INSERT INTO donors (full_name, envelope_number, street, city, state, zip, email, phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(d.full_name, d.envelope_number, d.street, d.city, d.state, d.zip, d.email, d.phone);

    const created = db
      .prepare('SELECT *, 0 AS ytd_cents, 0 AS gift_count FROM donors WHERE id = ?')
      .get(info.lastInsertRowid) as Donor;
    res.status(201).json(created);
  });

  router.put('/donors/:id', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid donor ID' });
      return;
    }
    const parsed = donorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid donor fields' });
      return;
    }
    const db = dbManager.getDb();
    const d = parsed.data;
    const result = db
      .prepare(
        `UPDATE donors
         SET full_name = ?, envelope_number = ?, street = ?, city = ?, state = ?, zip = ?, email = ?, phone = ?
         WHERE id = ?`,
      )
      .run(d.full_name, d.envelope_number, d.street, d.city, d.state, d.zip, d.email, d.phone, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Donor not found' });
      return;
    }
    const updated = db.prepare('SELECT * FROM donors WHERE id = ?').get(id) as Donor;
    res.json(updated);
  });

  router.patch('/donors/:id/archive', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid donor ID' });
      return;
    }
    const isArchived = req.body?.is_archived ? 1 : 0;
    const db = dbManager.getDb();
    const result = db
      .prepare('UPDATE donors SET is_archived = ? WHERE id = ?')
      .run(isArchived, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Donor not found' });
      return;
    }
    const updated = db.prepare('SELECT * FROM donors WHERE id = ?').get(id) as Donor;
    res.json(updated);
  });

  // --- Funds ---

  router.get('/funds', (req: Request, res: Response) => {
    const db = dbManager.getDb();
    const includeArchived = req.query.includeArchived === 'true';
    const rows = db
      .prepare(
        `SELECT * FROM funds
         ${includeArchived ? '' : 'WHERE is_archived = 0'}
         ORDER BY is_archived ASC, sort_order ASC, name COLLATE NOCASE ASC`,
      )
      .all() as Fund[];
    res.json(rows);
  });

  router.post('/funds', (req: Request, res: Response) => {
    const parsed = fundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fund details' });
      return;
    }
    const db = dbManager.getDb();
    try {
      const maxRow = db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM funds')
        .get() as { max_order: number };
      const info = db
        .prepare('INSERT INTO funds (name, description, sort_order) VALUES (?, ?, ?)')
        .run(parsed.data.name, parsed.data.description, maxRow.max_order + 1);
      const created = db.prepare('SELECT * FROM funds WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json(created);
    } catch {
      res.status(409).json({ error: 'A fund with that name already exists.' });
    }
  });

  router.put('/funds/:id', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid fund ID' });
      return;
    }
    const parsed = fundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fund details' });
      return;
    }
    const db = dbManager.getDb();
    try {
      const archived = parsed.data.is_archived ? 1 : 0;
      const result = db
        .prepare('UPDATE funds SET name = ?, description = ?, is_archived = ? WHERE id = ?')
        .run(parsed.data.name, parsed.data.description, archived, id);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Fund not found' });
        return;
      }
      const updated = db.prepare('SELECT * FROM funds WHERE id = ?').get(id);
      res.json(updated);
    } catch {
      res.status(409).json({ error: 'Another fund already uses that name.' });
    }
  });

  // --- Batches & Gift Counting ---

  router.get('/batches', (_req: Request, res: Response) => {
    const db = dbManager.getDb();
    const rows = db
      .prepare(
        `SELECT
          b.id,
          b.count_date,
          b.notes,
          b.status,
          b.source,
          b.created_at,
          b.updated_at,
          COUNT(g.id) AS gift_count,
          COALESCE(SUM(CASE WHEN g.payment_method = 'check' THEN g.amount_cents ELSE 0 END), 0) AS check_total_cents,
          COALESCE(SUM(CASE WHEN g.payment_method = 'cash' THEN g.amount_cents ELSE 0 END), 0) AS cash_ledger_cents,
          COALESCE(SUM(CASE WHEN g.payment_method = 'electronic' THEN g.amount_cents ELSE 0 END), 0) AS electronic_total_cents,
          (b.bills_100 * 10000 + b.bills_50 * 5000 + b.bills_20 * 2000 + b.bills_10 * 1000 + b.bills_5 * 500 + b.bills_2 * 200 + b.bills_1 * 100) AS denomination_cash_cents,
          (b.coins_100 * 100 + b.coins_50 * 50 + b.coins_25 * 25 + b.coins_10 * 10 + b.coins_5 * 5 + b.coins_1 * 1) AS denomination_coin_cents
         FROM batches b
         LEFT JOIN gifts g ON g.batch_id = b.id
         GROUP BY b.id
         ORDER BY b.count_date DESC, b.id DESC`,
      )
      .all() as BatchSummary[];
    res.json(rows);
  });

  router.get('/batches/:id', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid batch ID' });
      return;
    }
    const db = dbManager.getDb();
    const batch = db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as
      | Omit<BatchDetail, 'gifts'>
      | undefined;
    if (!batch) {
      res.status(404).json({ error: 'Counting batch not found' });
      return;
    }

    const gifts = db
      .prepare(
        `SELECT
          g.*,
          d.full_name AS donor_name,
          f.name AS fund_name
         FROM gifts g
         INNER JOIN donors d ON d.id = g.donor_id
         INNER JOIN funds f ON f.id = g.fund_id
         WHERE g.batch_id = ?
         ORDER BY g.sort_order ASC, g.id ASC`,
      )
      .all(id) as GiftRow[];

    res.json({ ...batch, gifts });
  });

  router.post('/batches', (req: Request, res: Response) => {
    const parsed = batchInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch data' });
      return;
    }
    const db = dbManager.getDb();
    const b = parsed.data;

    try {
      const batchId = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO batches (
              count_date, notes, status, source,
              bills_100, bills_50, bills_20, bills_10, bills_5, bills_2, bills_1,
              coins_100, coins_50, coins_25, coins_10, coins_5, coins_1
            ) VALUES (?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            b.count_date,
            b.notes,
            b.status,
            b.bills_100,
            b.bills_50,
            b.bills_20,
            b.bills_10,
            b.bills_5,
            b.bills_2,
            b.bills_1,
            b.coins_100,
            b.coins_50,
            b.coins_25,
            b.coins_10,
            b.coins_5,
            b.coins_1,
          );

        const newBatchId = Number(info.lastInsertRowid);
        const insertGift = db.prepare(
          `INSERT INTO gifts (batch_id, donor_id, fund_id, payment_method, check_number, amount_cents, memo, gift_date, external_tx_id, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        b.gifts.forEach((gift, idx) => {
          insertGift.run(
            newBatchId,
            gift.donor_id,
            gift.fund_id,
            gift.payment_method,
            gift.check_number,
            gift.amount_cents,
            gift.memo,
            gift.gift_date || '',
            gift.external_tx_id || '',
            gift.sort_order ?? idx,
          );
        });

        return newBatchId;
      })();

      const created = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId) as Omit<
        BatchDetail,
        'gifts'
      >;
      const gifts = db
        .prepare(
          `SELECT g.*, d.full_name AS donor_name, f.name AS fund_name
           FROM gifts g
           INNER JOIN donors d ON d.id = g.donor_id
           INNER JOIN funds f ON f.id = g.fund_id
           WHERE g.batch_id = ?
           ORDER BY g.sort_order ASC, g.id ASC`,
        )
        .all(batchId) as GiftRow[];

      res.status(201).json({ ...created, gifts });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save batch';
      res.status(400).json({ error: message });
    }
  });

  router.put('/batches/:id', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid batch ID' });
      return;
    }
    const parsed = batchInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch data' });
      return;
    }

    const db = dbManager.getDb();
    const existing = db
      .prepare('SELECT id, status FROM batches WHERE id = ?')
      .get(id) as { id: number; status: 'draft' | 'finalized' } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Counting batch not found' });
      return;
    }
    if (existing.status === 'finalized') {
      res.status(409).json({
        error: 'This counting batch is locked. Unlock it first before saving changes.',
      });
      return;
    }

    const b = parsed.data;

    try {
      db.transaction(() => {
        db.prepare(
          `UPDATE batches SET
            count_date = ?, notes = ?, status = ?,
            bills_100 = ?, bills_50 = ?, bills_20 = ?, bills_10 = ?, bills_5 = ?, bills_2 = ?, bills_1 = ?,
            coins_100 = ?, coins_50 = ?, coins_25 = ?, coins_10 = ?, coins_5 = ?, coins_1 = ?,
            updated_at = datetime('now')
           WHERE id = ?`,
        ).run(
          b.count_date,
          b.notes,
          b.status,
          b.bills_100,
          b.bills_50,
          b.bills_20,
          b.bills_10,
          b.bills_5,
          b.bills_2,
          b.bills_1,
          b.coins_100,
          b.coins_50,
          b.coins_25,
          b.coins_10,
          b.coins_5,
          b.coins_1,
          id,
        );

        db.prepare('DELETE FROM gifts WHERE batch_id = ?').run(id);

        const insertGift = db.prepare(
          `INSERT INTO gifts (batch_id, donor_id, fund_id, payment_method, check_number, amount_cents, memo, gift_date, external_tx_id, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        b.gifts.forEach((gift, idx) => {
          insertGift.run(
            id,
            gift.donor_id,
            gift.fund_id,
            gift.payment_method,
            gift.check_number,
            gift.amount_cents,
            gift.memo,
            gift.gift_date || '',
            gift.external_tx_id || '',
            gift.sort_order ?? idx,
          );
        });
      })();

      const updated = db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as Omit<
        BatchDetail,
        'gifts'
      >;
      const gifts = db
        .prepare(
          `SELECT g.*, d.full_name AS donor_name, f.name AS fund_name
           FROM gifts g
           INNER JOIN donors d ON d.id = g.donor_id
           INNER JOIN funds f ON f.id = g.fund_id
           WHERE g.batch_id = ?
           ORDER BY g.sort_order ASC, g.id ASC`,
        )
        .all(id) as GiftRow[];

      res.json({ ...updated, gifts });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update batch';
      res.status(400).json({ error: message });
    }
  });

  router.patch('/batches/:id/lock', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid batch ID' });
      return;
    }
    const locked = Boolean(req.body?.locked);
    const nextStatus = locked ? 'finalized' : 'draft';
    const db = dbManager.getDb();
    const result = db
      .prepare("UPDATE batches SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(nextStatus, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Counting batch not found' });
      return;
    }
    const updated = db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as Omit<
      BatchDetail,
      'gifts'
    >;
    const gifts = db
      .prepare(
        `SELECT g.*, d.full_name AS donor_name, f.name AS fund_name
         FROM gifts g
         INNER JOIN donors d ON d.id = g.donor_id
         INNER JOIN funds f ON f.id = g.fund_id
         WHERE g.batch_id = ?
         ORDER BY g.sort_order ASC, g.id ASC`,
      )
      .all(id) as GiftRow[];
    res.json({ ...updated, gifts });
  });

  router.delete('/batches/:id', (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid batch ID' });
      return;
    }
    const db = dbManager.getDb();
    const existing = db
      .prepare('SELECT id, status FROM batches WHERE id = ?')
      .get(id) as { id: number; status: 'draft' | 'finalized' } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Counting batch not found' });
      return;
    }
    if (existing.status === 'finalized') {
      res.status(409).json({
        error: 'This counting batch is locked. Unlock it first before deleting.',
      });
      return;
    }
    db.prepare('DELETE FROM batches WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // --- Givelify Monthly CSV Import ---

  router.get('/import/givelify/existing', (_req: Request, res: Response) => {
    const db = dbManager.getDb();
    const rows = db
      .prepare(
        `SELECT
          g.external_tx_id,
          COALESCE(NULLIF(g.gift_date, ''), b.count_date) AS effective_date,
          d.full_name AS donor_name,
          g.amount_cents,
          f.name AS fund_name
         FROM gifts g
         INNER JOIN batches b ON b.id = g.batch_id
         INNER JOIN donors d ON d.id = g.donor_id
         INNER JOIN funds f ON f.id = g.fund_id
         WHERE g.payment_method = 'electronic' OR g.external_tx_id != ''`,
      )
      .all() as Array<{
      external_tx_id: string;
      effective_date: string;
      donor_name: string;
      amount_cents: number;
      fund_name: string;
    }>;

    const txSet = new Set<string>();
    const fpSet = new Set<string>();
    for (const r of rows) {
      if (r.external_tx_id) txSet.add(r.external_tx_id);
      fpSet.add(buildGiftFingerprint(r.effective_date, r.donor_name, r.amount_cents, r.fund_name));
    }

    const payload: GivelifyImportCheckResponse = {
      existingTxIds: Array.from(txSet),
      existingFingerprints: Array.from(fpSet),
    };
    res.json(payload);
  });

  router.post('/import/givelify', (req: Request, res: Response) => {
    const parsed = givelifyImportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Givelify import payload' });
      return;
    }

    const db = dbManager.getDb();
    const { batch_label, batch_date, rows } = parsed.data;

    try {
      const result: GivelifyImportResult = db.transaction(() => {
        // Load current lookup maps
        const existingDonors = db.prepare('SELECT id, full_name, email FROM donors').all() as Array<{
          id: number;
          full_name: string;
          email: string;
        }>;
        const donorByName = new Map<string, number>();
        const donorByEmail = new Map<string, number>();
        for (const d of existingDonors) {
          donorByName.set(d.full_name.trim().toLowerCase(), d.id);
          if (d.email.trim()) donorByEmail.set(d.email.trim().toLowerCase(), d.id);
        }

        const existingFunds = db.prepare('SELECT id, name FROM funds').all() as Array<{
          id: number;
          name: string;
        }>;
        const fundByName = new Map<string, number>();
        for (const f of existingFunds) {
          fundByName.set(f.name.trim().toLowerCase(), f.id);
        }

        const existingTxRows = db
          .prepare("SELECT external_tx_id FROM gifts WHERE external_tx_id != ''")
          .all() as Array<{ external_tx_id: string }>;
        const seenTxIds = new Set<string>(existingTxRows.map((r) => r.external_tx_id));

        const insertDonor = db.prepare(
          `INSERT INTO donors (full_name, envelope_number, street, city, state, zip, email, phone)
           VALUES (?, '', ?, ?, ?, ?, ?, '')`,
        );
        const maxOrderRow = db
          .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM funds')
          .get() as { max_order: number };
        let nextFundOrder = maxOrderRow.max_order + 1;
        const insertFund = db.prepare(
          'INSERT INTO funds (name, description, sort_order) VALUES (?, ?, ?)',
        );

        const batchInfo = db
          .prepare(
            `INSERT INTO batches (count_date, notes, status, source)
             VALUES (?, ?, 'finalized', 'givelify')`,
          )
          .run(batch_date, batch_label);
        const batchId = Number(batchInfo.lastInsertRowid);

        const insertGift = db.prepare(
          `INSERT INTO gifts (batch_id, donor_id, fund_id, payment_method, check_number, amount_cents, memo, gift_date, external_tx_id, sort_order)
           VALUES (?, ?, ?, 'electronic', ?, ?, ?, ?, ?, ?)`,
        );

        let importedCount = 0;
        let skippedDuplicateCount = 0;
        let createdDonorsCount = 0;
        let createdFundsCount = 0;
        let totalCents = 0;

        rows.forEach((row, idx) => {
          const txId = row.external_tx_id.trim();
          if (txId && seenTxIds.has(txId)) {
            skippedDuplicateCount += 1;
            return;
          }

          // Resolve Donor
          let resolvedDonorId = row.donor_id;
          if (!resolvedDonorId) {
            const nameKey = row.new_donor_name.trim().toLowerCase();
            const emailKey = (row.new_donor_email || '').trim().toLowerCase();
            resolvedDonorId =
              (emailKey ? donorByEmail.get(emailKey) : undefined) ??
              (nameKey ? donorByName.get(nameKey) : undefined) ??
              null;

            if (!resolvedDonorId) {
              if (!row.new_donor_name.trim()) {
                throw new Error(`Row ${idx + 1} is missing a donor name.`);
              }
              const donorInsert = insertDonor.run(
                row.new_donor_name.trim(),
                row.new_donor_street || '',
                row.new_donor_city || '',
                row.new_donor_state || '',
                row.new_donor_zip || '',
                row.new_donor_email || '',
              );
              resolvedDonorId = Number(donorInsert.lastInsertRowid);
              donorByName.set(nameKey, resolvedDonorId);
              if (emailKey) donorByEmail.set(emailKey, resolvedDonorId);
              createdDonorsCount += 1;
            }
          }

          // Resolve Fund
          let resolvedFundId = row.fund_id;
          if (!resolvedFundId) {
            const fundLabel = (row.new_fund_name || 'General Tithe').trim();
            const fundKey = fundLabel.toLowerCase();
            resolvedFundId = fundByName.get(fundKey) ?? null;
            if (!resolvedFundId) {
              const fundInsert = insertFund.run(
                fundLabel,
                'Imported from Givelify report',
                nextFundOrder++,
              );
              resolvedFundId = Number(fundInsert.lastInsertRowid);
              fundByName.set(fundKey, resolvedFundId);
              createdFundsCount += 1;
            }
          }

          const shortRef = txId ? txId.slice(0, 18) : '';
          insertGift.run(
            batchId,
            resolvedDonorId,
            resolvedFundId,
            shortRef,
            row.amount_cents,
            row.memo || '',
            row.gift_date,
            txId,
            idx,
          );

          if (txId) seenTxIds.add(txId);
          importedCount += 1;
          totalCents += row.amount_cents;
        });

        if (importedCount === 0) {
          db.prepare('DELETE FROM batches WHERE id = ?').run(batchId);
        }

        return {
          batchId: importedCount > 0 ? batchId : 0,
          importedCount,
          skippedDuplicateCount,
          createdDonorsCount,
          createdFundsCount,
          totalCents,
        };
      })();

      res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import Givelify report';
      res.status(400).json({ error: message });
    }
  });

  // --- Year-End IRS Reports & PDF Export ---

  router.get('/reports/year-end', (req: Request, res: Response) => {
    const currentYear = new Date().getFullYear();
    const rawYear = Number(req.query.year || currentYear);
    if (!Number.isInteger(rawYear) || rawYear < 1950 || rawYear > 2100) {
      res.status(400).json({ error: 'Invalid report year' });
      return;
    }
    const report = getYearEndReportData(rawYear);
    res.json(report);
  });

  router.get('/reports/year-end/pdf', async (req: Request, res: Response) => {
    const currentYear = new Date().getFullYear();
    const rawYear = Number(req.query.year || currentYear);
    if (!Number.isInteger(rawYear) || rawYear < 1950 || rawYear > 2100) {
      res.status(400).json({ error: 'Invalid report year' });
      return;
    }

    const donorIdRaw = req.query.donorId ? Number(req.query.donorId) : undefined;
    if (donorIdRaw !== undefined && (!Number.isInteger(donorIdRaw) || donorIdRaw <= 0)) {
      res.status(400).json({ error: 'Invalid donor ID' });
      return;
    }

    try {
      const report = getYearEndReportData(rawYear, donorIdRaw);
      const pdfBuffer = await generateYearEndPdfBuffer(rawYear, report.church, report.donors);

      const safeFilename =
        donorIdRaw && report.donors[0]
          ? `${rawYear}-Giving-Statement-${report.donors[0].full_name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`
          : `${rawYear}-Year-End-Donor-Statements.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate PDF';
      res.status(500).json({ error: message });
    }
  });

  // --- Church Settings ---

  router.get('/settings', (_req: Request, res: Response) => {
    const db = dbManager.getDb();
    const row = db.prepare('SELECT * FROM church_settings WHERE id = 1').get() as ChurchSettings;
    res.json(row);
  });

  router.put('/settings', (req: Request, res: Response) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
      return;
    }
    const db = dbManager.getDb();
    const s = parsed.data;
    db.prepare(
      `UPDATE church_settings
       SET church_name = ?, address_line1 = ?, address_line2 = ?, ein = ?,
           treasurer_name = ?, treasurer_title = ?, irs_disclosure_text = ?
       WHERE id = 1`,
    ).run(
      s.church_name,
      s.address_line1,
      s.address_line2,
      s.ein,
      s.treasurer_name,
      s.treasurer_title,
      s.irs_disclosure_text || DEFAULT_IRS_DISCLOSURE,
    );

    const updated = db.prepare('SELECT * FROM church_settings WHERE id = 1').get() as ChurchSettings;
    res.json(updated);
  });

  return router;
}
