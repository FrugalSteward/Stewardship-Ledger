# Stewardship Ledger

A simple, easy-to-read church offering counting, donor address tracking, and IRS-compliant year-end statement application for **Linux Mint** and **Ubuntu**.

## Features

- **Database Picker on Startup**: Every launch asks which `.db` file to open—with your most recently used file preselected—making it easy to keep your church database in a cloud-synced folder (Dropbox, Nextcloud, Google Drive, Syncthing) and work from different computers (one computer at a time).
- **Cloud-Drive-Safe Single-File SQLite**: Configured in `DELETE` journal mode (`PRAGMA journal_mode = DELETE`, `synchronous = FULL`) with zero `-wal` or `-shm` sidecar files, plus an automatic `.active` advisory lock warning if another computer still has the file open.
- **Spreadsheet-Style Weekly Counting**: Prefilled counting date, searchable donor dropdown (plus inline new donor creation), fund designation dropdown, check/cash toggle, check number/memo, and amount inputs with keyboard `Tab`/`Enter` row creation.
- **Bill & Coin Denomination Counter**: Quantity inputs for `$100`–`$1` bills and `$1.00`–`$0.01` coins with live **Cash Total**, **Change Total**, **Check Total**, **Final Total**, and real-time cash variance checking.
- **Donor Directory & Archiving**: Manage active and archived donors with full mailing addresses.
- **IRS Publication 1771 Year-End PDFs**: Exports a single multi-page PDF where each donor starts on their own page, complete with mailing address block, fund summary, itemized gifts, mandatory IRS religious-benefit disclosure, and treasurer signature.

## Easy Installation on Linux Mint & Ubuntu

1. Clone this repository:
   ```bash
   git clone <your-repo-url> stewardship-ledger
   cd stewardship-ledger
   ```
2. Run the installer:
   ```bash
   chmod +x install.sh
   ./install.sh
   ```
3. Open **Stewardship Ledger** from your **Applications → Office** menu (or double-click the Desktop shortcut).

## Updating Later via Git

```bash
git pull
./install.sh
```

Your `.db` files and local configuration are ignored by Git and remain untouched during updates.

## Using a Cloud Drive Across Two Computers

1. On Computer A, open **Stewardship Ledger** and create or save a copy of your `.db` file inside your synced folder (for example `~/Dropbox/Church/church-giving.db` or `~/Nextcloud/Church/church-giving.db`).
2. Always close **Stewardship Ledger** on Computer A when finished so the `.active` lock clears and your cloud client finishes syncing.
3. On Computer B, open **Stewardship Ledger**, click **Browse**, and select that same `.db` file—your most recent choice will be preselected automatically next time.
