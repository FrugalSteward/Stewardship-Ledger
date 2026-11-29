import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Search, UserPlus } from 'lucide-react';
import { apiRequest, formatCents } from '../lib/api.ts';
import type { Donor } from '../shared/types.ts';
import { DonorModal } from './DonorModal.tsx';

interface DonorsViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function DonorsView({ onNotify }: DonorsViewProps) {
  const [donors, setDonors] = useState<Donor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'active' | 'archived'>('active');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDonor, setEditingDonor] = useState<Donor | null>(null);

  const loadDonors = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<Donor[]>('/api/donors?includeArchived=true');
      setDonors(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load donors', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadDonors();
  }, [loadDonors]);

  const activeCount = useMemo(
    () => donors.filter((d) => d.is_archived === 0).length,
    [donors],
  );
  const archivedCount = useMemo(
    () => donors.filter((d) => d.is_archived === 1).length,
    [donors],
  );

  const filteredDonors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return donors.filter((d) => {
      const matchesTab = filterTab === 'active' ? d.is_archived === 0 : d.is_archived === 1;
      if (!matchesTab) return false;
      if (!q) return true;
      return (
        d.full_name.toLowerCase().includes(q) ||
        d.envelope_number.toLowerCase().includes(q) ||
        d.street.toLowerCase().includes(q) ||
        d.city.toLowerCase().includes(q) ||
        d.zip.toLowerCase().includes(q)
      );
    });
  }, [donors, filterTab, search]);

  const toggleArchive = async (donor: Donor) => {
    const nextArchived = donor.is_archived === 0;
    try {
      await apiRequest(`/api/donors/${donor.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ is_archived: nextArchived }),
      });
      await loadDonors();
      onNotify(
        nextArchived
          ? `${donor.full_name} moved to Archived Donors.`
          : `${donor.full_name} restored to Active Donors.`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update donor status', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 flex-1">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search donors by name, envelope #, or address..."
              className="w-full h-11 pl-11 pr-4 text-base bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilterTab('active')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                filterTab === 'active'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('archived')}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                filterTab === 'archived'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Archived ({archivedCount})
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingDonor(null);
            setModalOpen(true);
          }}
          className="h-11 px-5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-5 h-5" />
          Add Donor
        </button>
      </div>

      {/* Donors Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-base text-slate-500">Loading donors...</div>
        ) : filteredDonors.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-lg font-medium text-slate-800">
              {search
                ? 'No donors match your search.'
                : filterTab === 'active'
                  ? 'No active donors yet'
                  : 'No archived donors'}
            </p>
            <p className="text-base text-slate-500">
              {filterTab === 'active' && !search
                ? 'Add donors with their mailing addresses so year-end IRS statements are ready to mail.'
                : 'Try adjusting your search filter.'}
            </p>
            {filterTab === 'active' && !search && (
              <button
                type="button"
                onClick={() => {
                  setEditingDonor(null);
                  setModalOpen(true);
                }}
                className="mt-2 px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                Add First Donor
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-sm font-medium text-slate-700">
                  <th className="py-3.5 px-5">Donor Name</th>
                  <th className="py-3.5 px-4">Env #</th>
                  <th className="py-3.5 px-4">Mailing Address</th>
                  <th className="py-3.5 px-4">Contact</th>
                  <th className="py-3.5 px-4 text-right">This Year</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-base">
                {filteredDonors.map((donor) => {
                  const cityLine = [
                    donor.city,
                    [donor.state, donor.zip].filter(Boolean).join(' '),
                  ]
                    .filter(Boolean)
                    .join(', ');

                  return (
                    <tr key={donor.id} className="hover:bg-slate-50/80">
                      <td className="py-3.5 px-5 font-semibold text-slate-900">
                        {donor.full_name}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">
                        {donor.envelope_number || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">
                        {donor.street || cityLine ? (
                          <div>
                            {donor.street && <div>{donor.street}</div>}
                            {cityLine && <div className="text-slate-600">{cityLine}</div>}
                          </div>
                        ) : (
                          <span className="text-amber-700 text-sm font-medium">
                            Missing mailing address
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-sm text-slate-600">
                        {donor.email || donor.phone ? (
                          <div>
                            {donor.email && <div>{donor.email}</div>}
                            {donor.phone && <div>{donor.phone}</div>}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCents(donor.ytd_cents ?? 0)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDonor(donor);
                              setModalOpen(true);
                            }}
                            className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleArchive(donor)}
                            className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                          >
                            {donor.is_archived === 0 ? (
                              <>
                                <Archive className="w-3.5 h-3.5" />
                                Archive
                              </>
                            ) : (
                              <>
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                Restore
                              </>
                            )}
                          </button>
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

      <DonorModal
        isOpen={modalOpen}
        initialDonor={editingDonor}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          setModalOpen(false);
          void loadDonors();
          onNotify(editingDonor ? 'Donor updated.' : 'Donor added.', 'success');
        }}
      />
    </div>
  );
}
