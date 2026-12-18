import { AlertTriangle, Building2, Lock, Search, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { StatusBadge } from '../components/RiskBadge';
import { Invoice, listInvoicesApi, listVendorsApi, Vendor } from '../services/api';

export function VendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const [venRes, invRes] = await Promise.all([listVendorsApi(), listInvoicesApi()]);
        setVendors(venRes.vendors);
        setInvoices(invRes.invoices);
      } catch {
        toast.error('Failed to load vendor directory');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  if (loading) {
    return <LoadingSkeleton rows={5} />;
  }

  const filtered = vendors.filter((v) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return v.name.toLowerCase().includes(q) || v.email.toLowerCase().includes(q) || v.id.includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">Vendor Management</h1>
          <p className="text-sm text-[#94A3B8] mt-0.5">
            Verified vendor registry, payment eligibility, and bank-detail anomaly alerts.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-[#17243A] border border-[#29384F] text-[#94A3B8]">
          <Lock className="w-3.5 h-3.5 text-[#16A36A]" />
          Bank account numbers masked (last 4 only)
        </span>
      </div>

      <div className="fintech-card p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor name, email, or ID..."
            className="w-full fintech-input pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 className="w-5 h-5" />}
          title="No vendors match"
          description="Try another search query."
        />
      ) : (
        <div className="fintech-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#111C30] text-[11px] uppercase tracking-wider text-[#94A3B8] border-b border-[#29384F]">
                <tr>
                  <th className="px-5 py-3">Vendor Name</th>
                  <th className="px-4 py-3">Vendor ID</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Payment Status</th>
                  <th className="px-4 py-3">Masked Account</th>
                  <th className="px-4 py-3">Bank Change Warning</th>
                  <th className="px-4 py-3 text-right">Total Invoices</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#29384F]">
                {filtered.map((v) => {
                  const totalInvoices = invoices.filter((i) => i.vendor_id === v.id).length;
                  const paymentStatus =
                    v.status === 'blocked'
                      ? 'blocked'
                      : v.status === 'pending_review'
                        ? 'pending_review'
                        : 'active';

                  return (
                    <tr key={v.id} className="hover:bg-[#111C30]/60 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#F8FAFC]">{v.name}</div>
                        <div className="text-xs text-[#94A3B8]">{v.email}</div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#94A3B8]">
                        {v.id.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={v.status} />
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`text-xs font-medium ${
                            paymentStatus === 'blocked'
                              ? 'text-[#EF4444]'
                              : paymentStatus === 'pending_review'
                                ? 'text-[#F5A623]'
                                : 'text-[#16A36A]'
                          }`}
                        >
                          {paymentStatus === 'blocked'
                            ? 'Payments Frozen'
                            : paymentStatus === 'pending_review'
                              ? 'Admin Gate Required'
                              : 'Eligible'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#F8FAFC]">
                        •••• {v.bank_account_last4}
                      </td>
                      <td className="px-4 py-3.5">
                        {v.last_bank_change_at ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/35">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Changed {new Date(v.last_bank_change_at).toLocaleDateString()}
                          </span>
                        ) : v.status !== 'active' ? (
                          <span className="inline-flex items-center gap-1 text-xs text-[#F5A623]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Verify before paying
                          </span>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">No recent changes</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#F8FAFC]">
                        {totalInvoices}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
