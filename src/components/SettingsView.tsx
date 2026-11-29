import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUp,
  Database,
  Download,
  Folder,
  FolderSync,
  HardDrive,
  Plus,
  Save,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  BrowseResponse,
  ChurchSettings,
  DatabaseStatusResponse,
  Fund,
} from '../shared/types.ts';

interface SettingsViewProps {
  dbStatus: DatabaseStatusResponse;
  onSwitchDatabase: () => void;
  onStatusUpdated: (nextStatus: DatabaseStatusResponse) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SettingsView({
  dbStatus,
  onSwitchDatabase,
  onStatusUpdated,
  onNotify,
}: SettingsViewProps) {
  const [settings, setSettings] = useState<ChurchSettings | null>(null);
  const [funds, setFunds] = useState<Fund[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // New fund form
  const [newFundName, setNewFundName] = useState('');
  const [newFundDesc, setNewFundDesc] = useState('');

  // Save Copy to Folder modal
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [browseData, setBrowseData] = useState<BrowseResponse | null>(null);
  const [copyFileName, setCopyFileName] = useState('church-giving.db');
  const [switchAfterCopy, setSwitchAfterCopy] = useState(true);
  const [copying, setCopying] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, f] = await Promise.all([
        apiRequest<ChurchSettings>('/api/settings'),
        apiRequest<Fund[]>('/api/funds?includeArchived=true'),
      ]);
      setSettings(s);
      setFunds(f);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load settings', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const updated = await apiRequest<ChurchSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(updated);
      onNotify('Church settings saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddFund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFundName.trim()) return;
    try {
      await apiRequest('/api/funds', {
        method: 'POST',
        body: JSON.stringify({
          name: newFundName.trim(),
          description: newFundDesc.trim(),
        }),
      });
      setNewFundName('');
      setNewFundDesc('');
      const updatedFunds = await apiRequest<Fund[]>('/api/funds?includeArchived=true');
      setFunds(updatedFunds);
      onNotify('Fund designation added.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to add fund', 'error');
    }
  };

  const toggleArchiveFund = async (fund: Fund) => {
    try {
      await apiRequest(`/api/funds/${fund.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: fund.name,
          description: fund.description,
          is_archived: fund.is_archived === 0,
        }),
      });
      const updatedFunds = await apiRequest<Fund[]>('/api/funds?includeArchived=true');
      setFunds(updatedFunds);
      onNotify(
        fund.is_archived === 0 ? `Archived "${fund.name}".` : `Restored "${fund.name}".`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update fund', 'error');
    }
  };

  const openCopyBrowser = async (dir?: string) => {
    setCopyModalOpen(true);
    try {
      const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
      const data = await apiRequest<BrowseResponse>(`/api/db/browse${qs}`);
      setBrowseData(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to browse folders', 'error');
    }
  };

  const handleCopyDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!browseData?.currentDir || !copyFileName.trim()) return;
    const cleanName = copyFileName.trim().toLowerCase().endsWith('.db')
      ? copyFileName.trim()
      : `${copyFileName.trim()}.db`;
    const sep = browseData.currentDir.endsWith('/') ? '' : '/';
    const dest = `${browseData.currentDir}${sep}${cleanName}`;

    setCopying(true);
    try {
      const result = await apiRequest<{ copiedPath: string; status: DatabaseStatusResponse }>(
        '/api/db/copy-to',
        {
          method: 'POST',
          body: JSON.stringify({
            destinationPath: dest,
            switchAfterCopy,
          }),
        },
      );
      onStatusUpdated(result.status);
      setCopyModalOpen(false);
      onNotify(`Saved database copy to ${result.copiedPath}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save copy', 'error');
    } finally {
      setCopying(false);
    }
  };

  if (loading || !settings) {
    return <div className="p-8 text-base text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Database File & Cloud Backup Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              Active Database File & Backups
            </h2>
            <p className="text-base text-slate-600 mt-1">
              All donors, gifts, and church settings live inside this single portable file.
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchDatabase}
            className="px-4 py-2.5 text-base font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Database className="w-4 h-4" />
            Switch Database
          </button>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
          <p className="text-sm font-medium text-slate-600">Current File Path</p>
          <p className="text-base font-mono text-slate-900 break-all mt-1">
            {dbStatus.activePath}
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              window.location.href = '/api/db/backup';
            }}
            className="px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Download Backup (.db)
          </button>

          <button
            type="button"
            onClick={() => void openCopyBrowser(dbStatus.cloudShortcuts[1]?.path)}
            className="px-5 py-2.5 text-base font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors flex items-center gap-2"
          >
            <FolderSync className="w-4 h-4" />
            Save Copy to Cloud / Folder...
          </button>
        </div>
      </div>

      {/* Church & IRS Receipt Details */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Church & IRS Year-End Statement Details
          </h2>
          <p className="text-base text-slate-600 mt-1">
            Printed at the top and bottom of every donor's annual PDF receipt.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Church Legal Name *
            </label>
            <input
              type="text"
              required
              value={settings.church_name}
              onChange={(e) => setSettings({ ...settings, church_name: e.target.value })}
              className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Federal EIN / Tax ID
            </label>
            <input
              type="text"
              value={settings.ein}
              onChange={(e) => setSettings({ ...settings, ein: e.target.value })}
              placeholder="12-3456789"
              className="w-full h-11 px-3.5 text-base font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Church Address Line 1
            </label>
            <input
              type="text"
              value={settings.address_line1}
              onChange={(e) => setSettings({ ...settings, address_line1: e.target.value })}
              className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              City, State & ZIP
            </label>
            <input
              type="text"
              value={settings.address_line2}
              onChange={(e) => setSettings({ ...settings, address_line2: e.target.value })}
              className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Authorized Signer Name
            </label>
            <input
              type="text"
              value={settings.treasurer_name}
              onChange={(e) => setSettings({ ...settings, treasurer_name: e.target.value })}
              className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Signer Title
            </label>
            <input
              type="text"
              value={settings.treasurer_title}
              onChange={(e) => setSettings({ ...settings, treasurer_title: e.target.value })}
              className="w-full h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            IRS Publication 1771 Written Acknowledgment Statement
          </label>
          <textarea
            rows={3}
            value={settings.irs_disclosure_text}
            onChange={(e) =>
              setSettings({ ...settings, irs_disclosure_text: e.target.value })
            }
            className="w-full p-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            {savingSettings ? 'Saving...' : 'Save Church Details'}
          </button>
        </div>
      </form>

      {/* Fund Designations */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Fund Designations</h2>
          <p className="text-base text-slate-600 mt-1">
            Manage the funds available in the offering counting dropdown.
          </p>
        </div>

        <form onSubmit={handleAddFund} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            type="text"
            value={newFundName}
            onChange={(e) => setNewFundName(e.target.value)}
            placeholder="New fund name (e.g. Youth Ministry)"
            className="sm:col-span-5 h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <input
            type="text"
            value={newFundDesc}
            onChange={(e) => setNewFundDesc(e.target.value)}
            placeholder="Optional description"
            className="sm:col-span-5 h-11 px-3.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            className="sm:col-span-2 h-11 px-4 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add Fund
          </button>
        </form>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {funds.map((fund) => (
            <div
              key={fund.id}
              className="flex items-center justify-between gap-4 px-4 py-3.5"
            >
              <div>
                <p
                  className={`text-base font-medium ${
                    fund.is_archived ? 'text-slate-400 line-through' : 'text-slate-900'
                  }`}
                >
                  {fund.name}
                </p>
                {fund.description && (
                  <p className="text-sm text-slate-500">{fund.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void toggleArchiveFund(fund)}
                className="px-3.5 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                {fund.is_archived ? 'Restore' : 'Archive'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Save Copy Modal */}
      {copyModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-semibold text-slate-900">
                Save Database Copy to Cloud / Folder
              </h3>
              <button
                type="button"
                onClick={() => setCopyModalOpen(false)}
                className="text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {dbStatus.cloudShortcuts.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  onClick={() => void openCopyBrowser(s.path)}
                  className="px-3 py-1.5 text-sm font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg flex items-center gap-1.5"
                >
                  <HardDrive className="w-4 h-4 text-slate-500" />
                  {s.label}
                </button>
              ))}
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="text-sm font-mono text-slate-800 truncate">
                  {browseData?.currentDir}
                </span>
                {browseData?.parentDir && (
                  <button
                    type="button"
                    onClick={() => void openCopyBrowser(browseData.parentDir!)}
                    className="px-2.5 py-1 text-sm bg-white border border-slate-300 rounded flex items-center gap-1"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    Up
                  </button>
                )}
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                {browseData?.items
                  .filter((i) => i.type === 'directory')
                  .map((dir) => (
                    <button
                      key={dir.path}
                      type="button"
                      onClick={() => void openCopyBrowser(dir.path)}
                      className="w-full px-4 py-2.5 text-left text-base text-slate-800 hover:bg-slate-50 flex items-center gap-2.5"
                    >
                      <Folder className="w-4 h-4 text-slate-500" />
                      {dir.name}
                    </button>
                  ))}
              </div>
            </div>

            <form onSubmit={handleCopyDatabase} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  File Name
                </label>
                <input
                  type="text"
                  value={copyFileName}
                  onChange={(e) => setCopyFileName(e.target.value)}
                  className="w-full h-11 px-3.5 text-base font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <label className="flex items-center gap-2.5 text-base text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={switchAfterCopy}
                  onChange={(e) => setSwitchAfterCopy(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                Switch to using the copied file right away
              </label>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCopyModalOpen(false)}
                  className="px-4 py-2.5 text-base font-medium text-slate-700 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={copying}
                  className="px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  {copying ? 'Saving Copy...' : 'Save Copy'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
