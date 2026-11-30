import { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Settings,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from './lib/api.ts';
import type { DatabaseStatusResponse } from './shared/types.ts';
import { CountOfferingsView } from './components/CountOfferingsView.tsx';
import { DatabasePicker } from './components/DatabasePicker.tsx';
import { DonorsView } from './components/DonorsView.tsx';
import { GivelifyImportView } from './components/GivelifyImportView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';

type NavTab = 'count' | 'donors' | 'import' | 'reports' | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Calculator }> = [
  { id: 'count', label: 'Count Offerings', icon: Calculator },
  { id: 'donors', label: 'Donors', icon: Users },
  { id: 'import', label: 'Import Givelify', icon: Upload },
  { id: 'reports', label: 'Year-End Reports', icon: FileSpreadsheet },
  { id: 'settings', label: 'Settings & Backup', icon: Settings },
];

export default function App() {
  const [dbStatus, setDbStatus] = useState<DatabaseStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('count');

  const [toast, setToast] = useState<{
    message: string;
    type: 'success' | 'error';
  } | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchDbStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const status = await apiRequest<DatabaseStatusResponse>('/api/db/status');
      setDbStatus(status);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to connect to local engine', 'error');
    } finally {
      setLoadingStatus(false);
    }
  }, [notify]);

  useEffect(() => {
    void fetchDbStatus();
  }, [fetchDbStatus]);

  useEffect(() => {
    const stream = new EventSource('/api/session/stream');
    const closeStream = () => stream.close();
    window.addEventListener('pagehide', closeStream);
    return () => {
      window.removeEventListener('pagehide', closeStream);
      stream.close();
    };
  }, []);

  const handleSwitchDatabase = async () => {
    try {
      const next = await apiRequest<DatabaseStatusResponse>('/api/db/close', {
        method: 'POST',
      });
      setDbStatus(next);
      setShowSwitcher(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to close database', 'error');
    }
  };

  if (loadingStatus || !dbStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-8 text-lg text-slate-600">
        Starting Stewardship Ledger...
      </div>
    );
  }

  // Always ask which database to open on startup (with most recent preselected) or when switching
  if (!dbStatus.isOpen || showSwitcher) {
    return (
      <DatabasePicker
        status={dbStatus}
        canCancel={dbStatus.isOpen}
        onCancelSwitch={() => setShowSwitcher(false)}
        onOpened={(nextStatus) => {
          setDbStatus(nextStatus);
          setShowSwitcher(false);
          setActiveTab('count');
        }}
      />
    );
  }

  const pageTitle =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Stewardship Ledger';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col shrink-0">
        <div className="px-6 py-5 border-b border-slate-200">
          <span className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Stewardship Ledger
          </span>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1.5 overflow-x-auto flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-4 py-3 rounded-lg text-base font-medium flex items-center gap-3 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-5 h-5 shrink-0 ${
                    isActive ? 'text-teal-700' : 'text-slate-500'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Database Indicator + Switch */}
        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <Database className="w-4 h-4 text-teal-700 shrink-0 mt-1" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {dbStatus.activeName}
              </p>
              <p
                title={dbStatus.activePath || ''}
                className="text-xs font-mono text-slate-500 truncate"
              >
                {dbStatus.activePath}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSwitchDatabase()}
            className="w-full px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <FolderOpen className="w-4 h-4" />
            Switch Database
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 lg:px-8 py-4 flex items-center justify-between gap-8">
          <h1 className="text-xl font-semibold text-slate-900 whitespace-nowrap">
            {pageTitle}
          </h1>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                window.location.href = '/api/db/backup';
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Download Backup
            </button>
          </div>
        </header>

        <main className="p-6 lg:p-8 flex-1">
          {activeTab === 'count' && <CountOfferingsView onNotify={notify} />}
          {activeTab === 'donors' && <DonorsView onNotify={notify} />}
          {activeTab === 'import' && (
            <GivelifyImportView
              onNotify={notify}
              onImportComplete={() => setActiveTab('reports')}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsView
              onNotify={notify}
              onGoToDonors={() => setActiveTab('donors')}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsView
              dbStatus={dbStatus}
              onSwitchDatabase={() => void handleSwitchDatabase()}
              onStatusUpdated={(next) => setDbStatus(next)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 px-5 py-3.5 rounded-xl border shadow-lg flex items-center gap-3 text-base font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="w-5 h-5 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
