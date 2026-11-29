import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Database,
  FilePlus2,
  Folder,
  FolderOpen,
  HardDrive,
  Lock,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import type {
  BrowseResponse,
  DatabaseLockInfo,
  DatabaseStatusResponse,
} from '../shared/types.ts';

interface DatabasePickerProps {
  status: DatabaseStatusResponse;
  onOpened: (newStatus: DatabaseStatusResponse) => void;
  onCancelSwitch?: () => void;
  canCancel?: boolean;
}

export function DatabasePicker({
  status,
  onOpened,
  onCancelSwitch,
  canCancel = false,
}: DatabasePickerProps) {
  const defaultSelected =
    status.recentDatabases[0]?.path || status.suggestedDefaultPath;

  const [selectedPath, setSelectedPath] = useState<string>(defaultSelected);
  const [mode, setMode] = useState<'recent' | 'browse' | 'create'>('recent');
  const [browseData, setBrowseData] = useState<BrowseResponse | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  const [newFileName, setNewFileName] = useState('church-giving.db');
  const [newFolderDir, setNewFolderDir] = useState<string>(
    status.cloudShortcuts[0]?.path || '',
  );

  const [opening, setOpening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockPrompt, setLockPrompt] = useState<{
    targetPath: string;
    lockInfo: DatabaseLockInfo;
    createNew?: boolean;
  } | null>(null);

  useEffect(() => {
    setSelectedPath(status.recentDatabases[0]?.path || status.suggestedDefaultPath);
  }, [status]);

  const loadDirectory = async (dir?: string) => {
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const qs = dir ? `?dir=${encodeURIComponent(dir)}` : '';
      const data = await apiRequest<BrowseResponse>(`/api/db/browse${qs}`);
      setBrowseData(data);
      if (mode === 'create') {
        setNewFolderDir(data.currentDir);
      }
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'Unable to list folder');
    } finally {
      setBrowseLoading(false);
    }
  };

  const handleEnterBrowse = (initialMode: 'browse' | 'create') => {
    setMode(initialMode);
    setErrorMsg(null);
    const startDir =
      initialMode === 'create'
        ? newFolderDir || status.cloudShortcuts[0]?.path
        : status.cloudShortcuts[1]?.path || status.cloudShortcuts[0]?.path;
    void loadDirectory(startDir);
  };

  const openDatabasePath = async (
    targetPath: string,
    opts: { createNew?: boolean; forceOverride?: boolean } = {},
  ) => {
    setOpening(true);
    setErrorMsg(null);
    try {
      const nextStatus = await apiRequest<DatabaseStatusResponse>('/api/db/open', {
        method: 'POST',
        body: JSON.stringify({
          path: targetPath,
          createNew: opts.createNew,
          forceOverride: opts.forceOverride,
        }),
      });
      setLockPrompt(null);
      onOpened(nextStatus);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DATABASE_LOCKED') {
        const data = err.data as { lockInfo?: DatabaseLockInfo; targetPath?: string };
        if (data?.lockInfo) {
          setLockPrompt({
            targetPath: data.targetPath || targetPath,
            lockInfo: data.lockInfo,
            createNew: opts.createNew,
          });
          setOpening(false);
          return;
        }
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open database');
    } finally {
      setOpening(false);
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFileName.trim();
    if (!cleaned) {
      setErrorMsg('Please enter a file name.');
      return;
    }
    const finalName = cleaned.toLowerCase().endsWith('.db') ? cleaned : `${cleaned}.db`;
    const baseDir = newFolderDir || browseData?.currentDir || status.cloudShortcuts[0]?.path;
    if (!baseDir) {
      setErrorMsg('Please choose a folder for the new database.');
      return;
    }
    const separator = baseDir.endsWith('/') ? '' : '/';
    void openDatabasePath(`${baseDir}${separator}${finalName}`, { createNew: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
              Stewardship Ledger
            </h1>
            <p className="text-base text-slate-600 mt-1">
              Choose which church database file to open. Your most recent file is selected below.
            </p>
          </div>
          {canCancel && onCancelSwitch && (
            <button
              type="button"
              onClick={onCancelSwitch}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Return to Ledger
            </button>
          )}
        </div>

        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center gap-2 mt-6 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => {
              setMode('recent');
              setErrorMsg(null);
            }}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'recent'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Recent Databases
          </button>
          <button
            type="button"
            onClick={() => handleEnterBrowse('browse')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'browse'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Browse Cloud / Folders
          </button>
          <button
            type="button"
            onClick={() => handleEnterBrowse('create')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'create'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Create New Database
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-5 p-4 bg-red-50 border border-red-200 rounded-lg text-base text-red-800 flex items-start gap-3"
          >
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {lockPrompt && (
          <div className="mt-5 p-5 bg-amber-50 border border-amber-300 rounded-lg space-y-3">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-base text-amber-950">
                <p className="font-semibold">This database appears open on another computer</p>
                <p className="mt-1 text-sm text-amber-900">
                  Opened by <strong>{lockPrompt.lockInfo.hostname}</strong> on{' '}
                  {new Date(lockPrompt.lockInfo.openedAt).toLocaleString()}. To avoid cloud sync
                  conflicts, close Stewardship Ledger on the other computer first.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setLockPrompt(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={opening}
                onClick={() =>
                  void openDatabasePath(lockPrompt.targetPath, {
                    createNew: lockPrompt.createNew,
                    forceOverride: true,
                  })
                }
                className="px-4 py-2 text-sm font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors"
              >
                Open Anyway (Override Lock)
              </button>
            </div>
          </div>
        )}

        {/* Mode 1: Recent Databases (Most Recent Preselected) */}
        {mode === 'recent' && (
          <div className="mt-6 space-y-4">
            <div className="space-y-3">
              {status.recentDatabases.map((entry, idx) => {
                const isSelected = selectedPath === entry.path;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => setSelectedPath(entry.path)}
                    onDoubleClick={() => void openDatabasePath(entry.path)}
                    className={`w-full text-left p-4 rounded-lg border transition-colors flex items-start justify-between gap-4 ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-slate-900">
                            {entry.name}
                          </span>
                          {idx === 0 && (
                            <span className="text-sm text-teal-800 font-medium">
                              · Most recent
                            </span>
                          )}
                          {!entry.exists && (
                            <span className="text-sm text-slate-500">
                              · Will be created
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-600 font-mono break-all mt-1">
                          {entry.path}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm text-slate-500">
                          {entry.lastOpenedAt ? (
                            <span>
                              Last opened {new Date(entry.lastOpenedAt).toLocaleString()}
                            </span>
                          ) : (
                            <span>Default local ledger file</span>
                          )}
                          {entry.lockInfo && (
                            <span className="text-amber-700 font-medium">
                              · Open on {entry.lockInfo.hostname}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <p className="text-sm text-slate-600">
                Single-file SQLite mode enabled for safe cloud folder syncing.
              </p>
              <button
                type="button"
                disabled={opening || !selectedPath}
                onClick={() => void openDatabasePath(selectedPath)}
                className="px-6 py-3 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Database className="w-5 h-5" />
                {opening ? 'Opening...' : 'Open Selected Database'}
              </button>
            </div>
          </div>
        )}

        {/* Mode 2 & 3: Folder Browser & Create New */}
        {(mode === 'browse' || mode === 'create') && (
          <div className="mt-6 space-y-5">
            {/* Quick Shortcuts */}
            <div>
              <p className="text-sm font-medium text-slate-700 mb-2">Quick Folders</p>
              <div className="flex flex-wrap gap-2">
                {status.cloudShortcuts.map((shortcut) => (
                  <button
                    key={shortcut.path}
                    type="button"
                    onClick={() => void loadDirectory(shortcut.path)}
                    className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors flex items-center gap-2 whitespace-nowrap ${
                      browseData?.currentDir === shortcut.path
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <HardDrive className="w-4 h-4 text-slate-500" />
                    {shortcut.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Directory Header */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-100 px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="w-5 h-5 text-slate-600 shrink-0" />
                  <span className="text-sm font-mono text-slate-800 truncate">
                    {browseData?.currentDir || 'Loading...'}
                  </span>
                </div>
                {browseData?.parentDir && (
                  <button
                    type="button"
                    onClick={() => void loadDirectory(browseData.parentDir!)}
                    className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ArrowUp className="w-4 h-4" />
                    Up Folder
                  </button>
                )}
              </div>

              {browseError ? (
                <div className="p-4 text-base text-red-700">{browseError}</div>
              ) : browseLoading ? (
                <div className="p-6 text-base text-slate-500">Reading folder contents...</div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {browseData && browseData.items.length === 0 && (
                    <div className="p-6 text-base text-slate-500">
                      No subfolders or .db files in this folder.
                    </div>
                  )}
                  {browseData?.items.map((item) => (
                    <div
                      key={item.path}
                      className="flex items-center justify-between px-4 py-3 hover:bg-slate-50 transition-colors"
                    >
                      {item.type === 'directory' ? (
                        <button
                          type="button"
                          onClick={() => void loadDirectory(item.path)}
                          className="flex items-center gap-3 text-left text-base font-medium text-slate-800 hover:text-teal-800 w-full"
                        >
                          <Folder className="w-5 h-5 text-slate-500 shrink-0" />
                          <span className="truncate">{item.name}</span>
                        </button>
                      ) : (
                        <>
                          <div className="flex items-center gap-3 min-w-0">
                            <Database className="w-5 h-5 text-teal-700 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-base font-medium text-slate-900 truncate">
                                {item.name}
                              </p>
                              <p className="text-sm text-slate-500">
                                {item.sizeBytes !== undefined
                                  ? `${Math.max(1, Math.round(item.sizeBytes / 1024))} KB`
                                  : ''}
                                {item.hasLock ? ' · Currently locked by another session' : ''}
                              </p>
                            </div>
                          </div>
                          {mode === 'browse' && (
                            <button
                              type="button"
                              disabled={opening}
                              onClick={() => void openDatabasePath(item.path)}
                              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              Open File
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {mode === 'create' && (
              <form
                onSubmit={handleCreateSubmit}
                className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-4"
              >
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Selected Folder
                  </label>
                  <p className="text-sm font-mono text-slate-800 bg-white border border-slate-200 rounded-lg px-3 py-2.5 break-all">
                    {newFolderDir || browseData?.currentDir}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label
                      htmlFor="new-db-name"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      New Database File Name
                    </label>
                    <input
                      id="new-db-name"
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      placeholder="church-giving.db"
                      className="w-full px-3.5 py-2.5 text-base bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={opening}
                    className="px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <FilePlus2 className="w-5 h-5" />
                    {opening ? 'Creating...' : 'Create & Open'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
