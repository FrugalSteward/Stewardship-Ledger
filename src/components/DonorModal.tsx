import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { Donor } from '../shared/types.ts';

interface DonorModalProps {
  isOpen: boolean;
  initialDonor?: Donor | null;
  initialName?: string;
  onClose: () => void;
  onSaved: (donor: Donor) => void;
}

export function DonorModal({
  isOpen,
  initialDonor,
  initialName = '',
  onClose,
  onSaved,
}: DonorModalProps) {
  const [fullName, setFullName] = useState('');
  const [envelopeNumber, setEnvelopeNumber] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [zip, setZip] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialDonor) {
      setFullName(initialDonor.full_name);
      setEnvelopeNumber(initialDonor.envelope_number);
      setStreet(initialDonor.street);
      setCity(initialDonor.city);
      setStateCode(initialDonor.state);
      setZip(initialDonor.zip);
      setEmail(initialDonor.email);
      setPhone(initialDonor.phone);
    } else {
      setFullName(initialName);
      setEnvelopeNumber('');
      setStreet('');
      setCity('');
      setStateCode('');
      setZip('');
      setEmail('');
      setPhone('');
    }
    setError(null);
  }, [isOpen, initialDonor, initialName]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Donor full name is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        full_name: fullName.trim(),
        envelope_number: envelopeNumber.trim(),
        street: street.trim(),
        city: city.trim(),
        state: stateCode.trim(),
        zip: zip.trim(),
        email: email.trim(),
        phone: phone.trim(),
      };

      const saved = initialDonor
        ? await apiRequest<Donor>(`/api/donors/${initialDonor.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiRequest<Donor>('/api/donors', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save donor');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="donor-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="donor-modal-title" className="text-xl font-semibold text-slate-900">
            {initialDonor ? 'Edit Donor Details' : 'Add New Donor'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Full Name (or Household) *
              </label>
              <input
                type="text"
                autoFocus
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="John & Mary Smith"
                className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Envelope #
              </label>
              <input
                type="text"
                value={envelopeNumber}
                onChange={(e) => setEnvelopeNumber(e.target.value)}
                placeholder="104"
                className="w-full px-3.5 py-2.5 text-base font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Mailing Street Address
            </label>
            <input
              type="text"
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              placeholder="412 Maple Avenue"
              className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Springfield"
                className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">State</label>
              <input
                type="text"
                value={stateCode}
                onChange={(e) => setStateCode(e.target.value)}
                placeholder="IL"
                className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">ZIP Code</label>
              <input
                type="text"
                value={zip}
                onChange={(e) => setZip(e.target.value)}
                placeholder="62704"
                className="w-full px-3.5 py-2.5 text-base font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="optional@example.com"
                className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 123-4567"
                className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-base font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-base font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {saving ? 'Saving...' : initialDonor ? 'Save Changes' : 'Add Donor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
