import { CheckCircle2, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { API_BASE_URL } from '../services/api';

const DEMO_ACCOUNTS = [
  {
    role: 'Requester',
    email: 'requester@financeops.local',
    desc: 'Create runs & upload invoices',
    badge: 'bg-[#3978F6]/15 text-[#3978F6] border-[#3978F6]/30',
  },
  {
    role: 'Approver',
    email: 'approver@financeops.local',
    desc: 'Approve MEDIUM risk & STOP/Undo',
    badge: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  },
  {
    role: 'Admin',
    email: 'admin@financeops.local',
    desc: 'Approve HIGH risk, Audit & Kill Switch',
    badge: 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/30',
  },
];

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        toast.success('Authenticated securely');
      } else {
        await register(name, email, password);
        toast.success('Account created as requester');
      }
      navigate('/dashboard');
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } }; message?: string };
      const msg =
        axiosErr?.response?.data?.error ||
        (axiosErr?.message
          ? `Cannot reach API (${API_BASE_URL}): ${axiosErr.message}`
          : 'Authentication failed');
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(demoEmail: string) {
    setMode('login');
    setEmail(demoEmail);
    setPassword('GuardianDemo!2026');
  }

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] grid lg:grid-cols-2">
      {/* Left Enterprise Trust Panel */}
      <div className="hidden lg:flex flex-col justify-between p-12 bg-[#111C30] border-r border-[#29384F] relative overflow-hidden">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#3978F6]/10 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-[#22D3EE]/10 blur-3xl pointer-events-none" />

        <div className="relative flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#3978F6] to-[#22D3EE] flex items-center justify-center text-white shadow-lg shadow-[#3978F6]/25">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight text-[#F8FAFC]">
              Finance Ops Guardian
            </div>
            <div className="text-xs text-[#22D3EE] font-medium">
              Human-in-the-Loop AP Control Plane
            </div>
          </div>
        </div>

        <div className="relative space-y-6 max-w-md">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-[#17243A] border border-[#29384F] text-[#22D3EE]">
            <Sparkles className="w-3.5 h-3.5" />
            Google ADK Multi-Stage Architecture
          </div>
          <h2 className="text-3xl font-bold tracking-tight leading-tight text-[#F8FAFC]">
            Autonomous accounts payable with deterministic financial guardrails.
          </h2>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            Every invoice lookup, currency conversion, duplicate scan, and simulated payment passes through server-side policy classification, separation-of-duties RBAC, and a SHA-256 hash-chained audit trail.
          </p>
          <div className="space-y-3 pt-2">
            {[
              'Deterministic LOW / MEDIUM / HIGH risk gates',
              'Prompt-injection scanning & untrusted data isolation',
              'Live SSE execution trace with STOP, Kill Switch & Undo',
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5 text-sm text-[#F8FAFC]">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative text-xs text-[#94A3B8]">
          Simulated ledger operations only · Zero real money transfers
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="flex items-center justify-center p-6 lg:p-12">
        <div className="max-w-md w-full space-y-6">
          <div className="text-center lg:text-left">
            <div className="inline-flex lg:hidden p-3 rounded-2xl bg-gradient-to-br from-[#3978F6] to-[#22D3EE] text-white mb-3">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">
              Finance Ops Guardian
            </h1>
            <p className="text-sm text-[#94A3B8] mt-1">
              Sign in to access your financial control workspace
            </p>
          </div>

          <div className="bg-[#17243A] border border-[#29384F] rounded-2xl shadow-xl p-6">
            <div className="grid grid-cols-2 gap-1.5 bg-[#0B1220] p-1 rounded-xl border border-[#29384F] mb-5">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'login'
                    ? 'bg-[#3978F6] text-white shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`py-2 text-sm font-semibold rounded-lg transition ${
                  mode === 'register'
                    ? 'bg-[#3978F6] text-white shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1.5" htmlFor="name">
                    Full Name
                  </label>
                  <input
                    id="name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Maya Patel"
                    className="w-full fintech-input px-3.5 py-2.5 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#94A3B8] mb-1.5" htmlFor="email">
                  Work Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="requester@financeops.local"
                  className="w-full fintech-input px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  className="block text-xs font-medium text-[#94A3B8] mb-1.5"
                  htmlFor="password"
                >
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full fintech-input px-3.5 py-2.5 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold bg-[#3978F6] hover:bg-[#2563EB] text-white transition disabled:opacity-50 shadow-lg shadow-[#3978F6]/20"
              >
                <Lock className="w-4 h-4" />
                {submitting
                  ? 'Authenticating...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>
          </div>

          <div className="bg-[#111C30] border border-[#29384F] rounded-2xl p-4">
            <div className="text-[11px] font-semibold text-[#94A3B8] uppercase tracking-wider mb-2.5">
              Demo Credentials (Click to Fill)
            </div>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="w-full text-left px-3 py-2.5 rounded-xl bg-[#17243A] border border-[#29384F] hover:border-[#3978F6]/60 transition flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span
                      className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded border ${acc.badge}`}
                    >
                      {acc.role}
                    </span>
                    <div className="text-[11px] text-[#94A3B8] mt-1">{acc.desc}</div>
                  </div>
                  <span className="font-mono text-[11px] text-[#F8FAFC] truncate">
                    {acc.email}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
