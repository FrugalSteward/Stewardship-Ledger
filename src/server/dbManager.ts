import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  BrowseResponse,
  DatabaseLockInfo,
  DatabaseStatusResponse,
  FilesystemItem,
  RecentDatabaseEntry,
} from '../shared/types.ts';

interface LocalMachineConfig {
  recentDatabases: Array<{
    path: string;
    name: string;
    lastOpenedAt: string;
  }>;
}

export const DEFAULT_IRS_DISCLOSURE =
  'No goods or services were provided in exchange for these contributions other than intangible religious benefits. Please retain this written acknowledgment for your federal income tax records in accordance with Internal Revenue Code Section 170(f)(8).';

export class DatabaseLockedError extends Error {
  lockInfo: DatabaseLockInfo;
  targetPath: string;

  constructor(targetPath: string, lockInfo: DatabaseLockInfo) {
    super(`Database is currently marked open by ${lockInfo.hostname}`);
    this.name = 'DatabaseLockedError';
    this.targetPath = targetPath;
    this.lockInfo = lockInfo;
  }
}

class DbManager {
  private db: Database.Database | null = null;
  private activePath: string | null = null;
  private ownsLock = false;
  private readonly hostname = os.hostname();

  private getAllowedRoots(): string[] {
    const roots = new Set<string>([
      path.resolve(os.homedir()),
      path.resolve(process.cwd()),
    ]);
    return Array.from(roots);
  }

  public isPathAllowed(candidatePath: string): boolean {
    if (!candidatePath || candidatePath.includes('\0')) {
      return false;
    }
    const resolved = path.resolve(candidatePath);
    return this.getAllowedRoots().some(
      (root) => resolved === root || resolved.startsWith(root + path.sep),
    );
  }

  public getDefaultDataDir(): string {
    return path.resolve(process.cwd(), 'data');
  }

  public getSuggestedDefaultDbPath(): string {
    const customDefault = process.env.STEWARDSHIP_DEFAULT_DB?.trim();
    if (customDefault && this.isPathAllowed(customDefault)) {
      return path.resolve(customDefault);
    }
    return path.join(this.getDefaultDataDir(), 'church-giving.db');
  }

  private getConfigFilePath(): string {
    const customDir = process.env.STEWARDSHIP_CONFIG_DIR?.trim();
    const candidates = [
      customDir ? path.resolve(customDir) : null,
      path.join(os.homedir(), '.config', 'stewardship-ledger'),
      this.getDefaultDataDir(),
    ].filter((v): v is string => Boolean(v));

    for (const dir of candidates) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
        return path.join(dir, 'config.json');
      } catch {
        // Try next writable config location
      }
    }
    return path.join(this.getDefaultDataDir(), 'config.json');
  }

  private readMachineConfig(): LocalMachineConfig {
    const configPath = this.getConfigFilePath();
    try {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalMachineConfig>;
        if (Array.isArray(parsed.recentDatabases)) {
          return {
            recentDatabases: parsed.recentDatabases.filter(
              (entry) =>
                entry &&
                typeof entry.path === 'string' &&
                typeof entry.name === 'string' &&
                typeof entry.lastOpenedAt === 'string' &&
                this.isPathAllowed(entry.path),
            ),
          };
        }
      }
    } catch {
      // Ignore corrupt config and start fresh
    }
    return { recentDatabases: [] };
  }

  private writeMachineConfig(config: LocalMachineConfig): void {
    const configPath = this.getConfigFilePath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  }

  private recordRecentDatabase(dbPath: string): void {
    const resolved = path.resolve(dbPath);
    const config = this.readMachineConfig();
    const filtered = config.recentDatabases.filter((item) => item.path !== resolved);
    const updated: LocalMachineConfig = {
      recentDatabases: [
        {
          path: resolved,
          name: path.basename(resolved),
          lastOpenedAt: new Date().toISOString(),
        },
        ...filtered,
      ].slice(0, 12),
    };
    this.writeMachineConfig(updated);
  }

  private getLockFilePath(dbPath: string): string {
    return `${path.resolve(dbPath)}.active`;
  }

  public readLockInfo(dbPath: string): DatabaseLockInfo | null {
    const lockPath = this.getLockFilePath(dbPath);
    try {
      if (!fs.existsSync(lockPath)) {
        return null;
      }
      const raw = fs.readFileSync(lockPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseLockInfo>;
      if (
        typeof parsed.hostname === 'string' &&
        typeof parsed.pid === 'number' &&
        typeof parsed.openedAt === 'string'
      ) {
        return {
          hostname: parsed.hostname,
          pid: parsed.pid,
          openedAt: parsed.openedAt,
        };
      }
      return {
        hostname: 'Another session',
        pid: 0,
        openedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  private writeLockFile(dbPath: string): void {
    const lockPath = this.getLockFilePath(dbPath);
    const lockData: DatabaseLockInfo = {
      hostname: this.hostname,
      pid: process.pid,
      openedAt: new Date().toISOString(),
    };
    fs.writeFileSync(lockPath, JSON.stringify(lockData, null, 2), 'utf8');
    this.ownsLock = true;
  }

  private removeOwnLockFile(): void {
    if (!this.activePath || !this.ownsLock) {
      return;
    }
    const lockPath = this.getLockFilePath(this.activePath);
    try {
      if (fs.existsSync(lockPath)) {
        const current = this.readLockInfo(this.activePath);
        if (!current || (current.hostname === this.hostname && current.pid === process.pid)) {
          fs.unlinkSync(lockPath);
        }
      }
    } catch {
      // Ignore cleanup errors during shutdown
    } finally {
      this.ownsLock = false;
    }
  }

  public getCloudShortcuts(): Array<{ label: string; path: string }> {
    const home = os.homedir();
    const candidates: Array<{ label: string; path: string }> = [
      { label: 'App Data Folder', path: this.getDefaultDataDir() },
      { label: 'Home Folder', path: home },
    ];

    const cloudNames = [
      'MEGA',
      'MEGAsync',
      'Mega',
      'MEGA Downloads',
      'Dropbox',
      'Nextcloud',
      'Google Drive',
      'OneDrive',
      'Syncthing',
      'Sync',
      'pCloudDrive',
      'Documents',
    ];

    for (const name of cloudNames) {
      const fullPath = path.join(home, name);
      try {
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
          candidates.push({ label: name, path: fullPath });
        }
      } catch {
        // Skip inaccessible directory
      }
    }

    // macOS CloudStorage (File Provider) & iCloud Drive discovery
    if (process.platform === 'darwin') {
      const iCloudPath = path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
      try {
        if (fs.existsSync(iCloudPath) && fs.statSync(iCloudPath).isDirectory()) {
          candidates.push({ label: 'iCloud Drive', path: iCloudPath });
        }
      } catch {
        // Skip inaccessible iCloud Drive
      }

      const cloudStorageDir = path.join(home, 'Library', 'CloudStorage');
      try {
        if (fs.existsSync(cloudStorageDir) && fs.statSync(cloudStorageDir).isDirectory()) {
          const entries = fs.readdirSync(cloudStorageDir, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.isDirectory() && !entry.name.startsWith('.')) {
              candidates.push({
                label: entry.name.replace(/[-_]+/g, ' '),
                path: path.join(cloudStorageDir, entry.name),
              });
            }
          }
        }
      } catch {
        // Skip inaccessible CloudStorage
      }
    }

    // Deduplicate paths while keeping order
    const seen = new Set<string>();
    return candidates.filter((item) => {
      const resolved = path.resolve(item.path);
      if (seen.has(resolved)) return false;
      seen.add(resolved);
      return true;
    });
  }

  public getStatus(): DatabaseStatusResponse {
    const config = this.readMachineConfig();
    let recent: RecentDatabaseEntry[] = config.recentDatabases.map((entry) => {
      const exists = fs.existsSync(entry.path);
      const rawLock = exists ? this.readLockInfo(entry.path) : null;
      const isSelfLock =
        rawLock &&
        this.activePath === entry.path &&
        this.ownsLock &&
        rawLock.hostname === this.hostname &&
        rawLock.pid === process.pid;
      return {
        ...entry,
        exists,
        lockInfo: isSelfLock ? null : rawLock,
      };
    });

    // Ensure the default suggested path appears if user hasn't opened anything yet
    const suggestedDefault = this.getSuggestedDefaultDbPath();
    if (recent.length === 0) {
      const defaultExists = fs.existsSync(suggestedDefault);
      recent = [
        {
          path: suggestedDefault,
          name: path.basename(suggestedDefault),
          lastOpenedAt: '',
          exists: defaultExists,
          lockInfo: defaultExists ? this.readLockInfo(suggestedDefault) : null,
        },
      ];
    }

    return {
      isOpen: Boolean(this.db && this.activePath),
      activePath: this.activePath,
      activeName: this.activePath ? path.basename(this.activePath) : null,
      hostname: this.hostname,
      recentDatabases: recent,
      suggestedDefaultPath: suggestedDefault,
      cloudShortcuts: this.getCloudShortcuts(),
    };
  }

  public browseDirectory(requestedDir?: string): BrowseResponse {
    const defaultDir = fs.existsSync(os.homedir()) ? os.homedir() : process.cwd();
    const targetDir = requestedDir ? path.resolve(requestedDir) : defaultDir;

    if (!this.isPathAllowed(targetDir)) {
      throw new Error('Access outside your home or app folder is not permitted.');
    }

    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
      throw new Error('Selected folder does not exist.');
    }

    const entries = fs.readdirSync(targetDir, { withFileTypes: true });
    const items: FilesystemItem[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue; // Hide dotfiles by default for clean UX
      const fullPath = path.join(targetDir, entry.name);
      if (!this.isPathAllowed(fullPath)) continue;

      try {
        if (entry.isDirectory()) {
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'directory',
          });
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.db')) {
          const stats = fs.statSync(fullPath);
          const lock = this.readLockInfo(fullPath);
          const isSelf =
            lock &&
            this.activePath === fullPath &&
            this.ownsLock &&
            lock.hostname === this.hostname &&
            lock.pid === process.pid;
          items.push({
            name: entry.name,
            path: fullPath,
            type: 'file',
            sizeBytes: stats.size,
            modifiedAt: stats.mtime.toISOString(),
            hasLock: Boolean(lock && !isSelf),
          });
        }
      } catch {
        // Skip entries we cannot stat
      }
    }

    items.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    const parentCandidate = path.dirname(targetDir);
    const parentDir =
      parentCandidate !== targetDir && this.isPathAllowed(parentCandidate)
        ? parentCandidate
        : null;

    return {
      currentDir: targetDir,
      parentDir,
      items,
      shortcuts: this.getCloudShortcuts(),
    };
  }

  public openDatabase(
    targetPath: string,
    options: { createNew?: boolean; forceOverride?: boolean } = {},
  ): DatabaseStatusResponse {
    if (!this.isPathAllowed(targetPath)) {
      throw new Error('Database path must be inside your home directory or app data folder.');
    }

    const resolved = path.resolve(targetPath);
    if (!resolved.toLowerCase().endsWith('.db')) {
      throw new Error('Database file name must end with .db');
    }

    const exists = fs.existsSync(resolved);
    if (!exists && !options.createNew) {
      // Allow auto-creation if it's the suggested default path
      if (resolved !== this.getSuggestedDefaultDbPath()) {
        throw new Error('Selected database file was not found.');
      }
    }

    // Check advisory lock before switching away from current DB
    if (exists) {
      const existingLock = this.readLockInfo(resolved);
      const isAlreadyUs =
        this.activePath === resolved &&
        this.ownsLock &&
        existingLock?.hostname === this.hostname &&
        existingLock?.pid === process.pid;

      if (existingLock && !isAlreadyUs && !options.forceOverride) {
        throw new DatabaseLockedError(resolved, existingLock);
      }
    }

    // Cleanly close previously open database first
    this.closeDatabase();

    fs.mkdirSync(path.dirname(resolved), { recursive: true });

    const db = new Database(resolved);
    // Crucial for cloud-drive safety: zero WAL/SHM sidecar files when idle
    db.pragma('journal_mode = DELETE');
    db.pragma('synchronous = FULL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');

    this.initializeSchema(db);

    this.db = db;
    this.activePath = resolved;
    this.writeLockFile(resolved);
    this.recordRecentDatabase(resolved);

    return this.getStatus();
  }

  public closeDatabase(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors
      }
      this.db = null;
    }
    this.removeOwnLockFile();
    this.activePath = null;
  }

  public getDb(): Database.Database {
    if (!this.db) {
      throw new Error('No database is currently open. Please select a database first.');
    }
    return this.db;
  }

  public getActivePath(): string | null {
    return this.activePath;
  }

  public createVacuumBackupFile(destinationPath?: string): string {
    const db = this.getDb();
    let target: string;
    if (destinationPath) {
      if (!this.isPathAllowed(destinationPath)) {
        throw new Error('Backup path must be inside your home directory or app data folder.');
      }
      target = path.resolve(destinationPath);
      if (!target.toLowerCase().endsWith('.db')) {
        throw new Error('Backup file must end with .db');
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (fs.existsSync(target)) {
        if (target === this.activePath) {
          throw new Error('Destination cannot overwrite the currently open database.');
        }
        fs.unlinkSync(target);
      }
    } else {
      const tmpDir = os.tmpdir();
      target = path.join(tmpDir, `stewardship-backup-${Date.now()}-${process.pid}.db`);
    }

    // Escape single quotes safely for SQLite VACUUM INTO literal
    const escapedPath = target.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    return target;
  }

  private initializeSchema(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS donors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        envelope_number TEXT NOT NULL DEFAULT '',
        street TEXT NOT NULL DEFAULT '',
        city TEXT NOT NULL DEFAULT '',
        state TEXT NOT NULL DEFAULT '',
        zip TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS funds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        is_archived INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        count_date TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
        source TEXT NOT NULL DEFAULT 'manual',
        bills_100 INTEGER NOT NULL DEFAULT 0,
        bills_50 INTEGER NOT NULL DEFAULT 0,
        bills_20 INTEGER NOT NULL DEFAULT 0,
        bills_10 INTEGER NOT NULL DEFAULT 0,
        bills_5 INTEGER NOT NULL DEFAULT 0,
        bills_2 INTEGER NOT NULL DEFAULT 0,
        bills_1 INTEGER NOT NULL DEFAULT 0,
        coins_100 INTEGER NOT NULL DEFAULT 0,
        coins_50 INTEGER NOT NULL DEFAULT 0,
        coins_25 INTEGER NOT NULL DEFAULT 0,
        coins_10 INTEGER NOT NULL DEFAULT 0,
        coins_5 INTEGER NOT NULL DEFAULT 0,
        coins_1 INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS gifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
        donor_id INTEGER NOT NULL REFERENCES donors(id),
        fund_id INTEGER NOT NULL REFERENCES funds(id),
        payment_method TEXT NOT NULL CHECK (payment_method IN ('check', 'cash', 'electronic')),
        check_number TEXT NOT NULL DEFAULT '',
        amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
        memo TEXT NOT NULL DEFAULT '',
        gift_date TEXT NOT NULL DEFAULT '',
        external_tx_id TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_gifts_batch_id ON gifts(batch_id);
      CREATE INDEX IF NOT EXISTS idx_gifts_donor_id ON gifts(donor_id);
      CREATE INDEX IF NOT EXISTS idx_batches_count_date ON batches(count_date);

      CREATE TABLE IF NOT EXISTS church_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        church_name TEXT NOT NULL DEFAULT 'Community Grace Church',
        address_line1 TEXT NOT NULL DEFAULT '',
        address_line2 TEXT NOT NULL DEFAULT '',
        ein TEXT NOT NULL DEFAULT '',
        treasurer_name TEXT NOT NULL DEFAULT '',
        treasurer_title TEXT NOT NULL DEFAULT 'Church Treasurer',
        irs_disclosure_text TEXT NOT NULL DEFAULT ''
      );
    `);

    // Safe forward migrations for existing .db files
    const batchCols = db.prepare('PRAGMA table_info(batches)').all() as Array<{ name: string }>;
    const batchColNames = new Set(batchCols.map((c) => c.name));
    if (!batchColNames.has('bills_2')) {
      db.exec('ALTER TABLE batches ADD COLUMN bills_2 INTEGER NOT NULL DEFAULT 0;');
    }
    if (!batchColNames.has('source')) {
      db.exec("ALTER TABLE batches ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';");
    }

    const giftTableMeta = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'gifts'")
      .get() as { sql?: string } | undefined;

    if (giftTableMeta?.sql && !giftTableMeta.sql.includes("'electronic'")) {
      db.pragma('foreign_keys = OFF');
      db.transaction(() => {
        db.exec(`
          CREATE TABLE gifts_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
            donor_id INTEGER NOT NULL REFERENCES donors(id),
            fund_id INTEGER NOT NULL REFERENCES funds(id),
            payment_method TEXT NOT NULL CHECK (payment_method IN ('check', 'cash', 'electronic')),
            check_number TEXT NOT NULL DEFAULT '',
            amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
            memo TEXT NOT NULL DEFAULT '',
            gift_date TEXT NOT NULL DEFAULT '',
            external_tx_id TEXT NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0
          );
          INSERT INTO gifts_migrated (id, batch_id, donor_id, fund_id, payment_method, check_number, amount_cents, memo, sort_order)
          SELECT id, batch_id, donor_id, fund_id, payment_method, check_number, amount_cents, memo, sort_order FROM gifts;
          DROP TABLE gifts;
          ALTER TABLE gifts_migrated RENAME TO gifts;
          CREATE INDEX IF NOT EXISTS idx_gifts_batch_id ON gifts(batch_id);
          CREATE INDEX IF NOT EXISTS idx_gifts_donor_id ON gifts(donor_id);
        `);
      })();
      db.pragma('foreign_keys = ON');
    } else {
      const giftCols = db.prepare('PRAGMA table_info(gifts)').all() as Array<{ name: string }>;
      const giftColNames = new Set(giftCols.map((c) => c.name));
      if (!giftColNames.has('gift_date')) {
        db.exec("ALTER TABLE gifts ADD COLUMN gift_date TEXT NOT NULL DEFAULT '';");
      }
      if (!giftColNames.has('external_tx_id')) {
        db.exec("ALTER TABLE gifts ADD COLUMN external_tx_id TEXT NOT NULL DEFAULT '';");
      }
    }

    db.exec('CREATE INDEX IF NOT EXISTS idx_gifts_external_tx_id ON gifts(external_tx_id);');

    const fundCount = db.prepare('SELECT COUNT(*) AS cnt FROM funds').get() as { cnt: number };
    if (fundCount.cnt === 0) {
      const insertFund = db.prepare(
        'INSERT INTO funds (name, description, sort_order) VALUES (?, ?, ?)',
      );
      const seedFunds = [
        ['General Tithe', 'Primary operating budget and general ministries', 1],
        ['Missions', 'Local and global missionary support', 2],
        ['Building Fund', 'Facility maintenance and capital projects', 3],
        ['Benevolence', 'Congregation and community care assistance', 4],
      ];
      for (const [name, desc, order] of seedFunds) {
        insertFund.run(name, desc, order);
      }
    }

    const settingsCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM church_settings WHERE id = 1')
      .get() as { cnt: number };
    if (settingsCount.cnt === 0) {
      db.prepare(
        `INSERT INTO church_settings (
          id, church_name, address_line1, address_line2, ein, treasurer_name, treasurer_title, irs_disclosure_text
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        'Your Church Name',
        '123 Church Street',
        'City, ST 00000',
        '00-0000000',
        'Financial Secretary',
        'Church Treasurer',
        DEFAULT_IRS_DISCLOSURE,
      );
    }
  }
}

export const dbManager = new DbManager();
