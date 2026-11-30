# Stewardship Ledger

A simple, easy-to-read church offering counting, donor address tracking, and IRS-compliant year-end statement application for **Linux Mint**, **Ubuntu**, and **macOS**.

## Features

- **Database Picker on Startup**: Every launch asks which `.db` file to open—with your most recently used file preselected—making it easy to store your church database in **MEGA** (or Dropbox, Nextcloud, Google Drive, iCloud Drive) and work from both Mac and Linux computers (one computer at a time).
- **Cloud-Drive-Safe Single-File SQLite**: Configured in `DELETE` journal mode (`PRAGMA journal_mode = DELETE`, `synchronous = FULL`) with zero `-wal` or `-shm` sidecar files, plus an automatic `.active` advisory lock warning if another computer still has the file open.
- **Spreadsheet-Style Weekly Counting**: Prefilled counting date, searchable donor dropdown (plus inline new donor creation), fund designation dropdown, check/cash toggle, check number/memo, and amount inputs with keyboard `Tab`/`Enter` row creation.
- **Full U.S. Cash & Coin Counter**: Quantity inputs for all 7 circulating bills (`$100`, `$50`, `$20`, `$10`, `$5`, `$2`, `$1`) and all 6 coins (`$1.00`, `$0.50`, `$0.25`, `$0.10`, `$0.05`, `$0.01`) with live **Cash Total**, **Change Total**, **Check Total**, **Final Total**, and real-time cash variance checking.
- **Counting Batch Selector & Lock Protection**: Switch between saved counting batches from a dropdown or summary table; saving a count automatically locks it against accidental edits until you click **Unlock Batch**.
- **Monthly Givelify CSV Import**: Upload monthly Givelify CSV exports, match donors and funds, skip duplicates automatically, and credit gross gift amounts on each gift's exact date.
- **Donor Directory & Archiving**: Manage active and archived donors with full mailing addresses.
- **IRS Publication 1771 Year-End PDFs**: Exports a single multi-page PDF where each donor starts on their own page, complete with mailing address block, fund summary, itemized gifts, mandatory IRS religious-benefit disclosure, and treasurer signature.

## Easy Installation on Linux Mint & Ubuntu

## Easy Installation on Linux Mint & Ubuntu

1. Clone and install:
   ```bash
   git clone https://github.com/FrugalSteward/Stewardship-Ledger.git stewardship-ledger && cd stewardship-ledger && chmod +x install.sh && ./install.sh
   
2. Open **Stewardship Ledger** from your **Applications → Office** menu (or double-click the Desktop shortcut).

## Easy Installation on macOS

## Easy Installation on macOS

1. Ensure Node.js 18+ (or Homebrew) is installed, then clone and install:
   ```bash
   git clone https://github.com/FrugalSteward/Stewardship-Ledger.git stewardship-ledger && cd stewardship-ledger && chmod +x install-mac.sh && ./install-mac.sh
   
2. Open **Stewardship Ledger** from **Applications** or Spotlight (`Cmd + Space`). If Chrome, Brave, or Edge is installed, it opens in a dedicated app window; otherwise it opens in **Safari** with a companion quit dialog to cleanly release your database lock when you finish.

## Updating Later via Git

```bash
git pull
./install.sh
```
*(On macOS, `./install.sh` automatically runs `./install-mac.sh`.)*

Your `.db` files and local configuration are ignored by Git and remain untouched during updates.

## Syncing with MEGA Across Mac & Linux

1. On your first computer, open **Stewardship Ledger** and create or save a copy of your `.db` file inside your **MEGA** folder (for example `~/MEGA/Church/church-giving.db`).
2. Always close **Stewardship Ledger** when finished so the `.active` lock clears and MEGA finishes uploading the updated `.db` file.
3. On your second computer, open **Stewardship Ledger**, click **Browse Cloud / Folders**, click the **MEGA** shortcut, and open that same `.db` file—your most recent choice will be preselected automatically next time.
