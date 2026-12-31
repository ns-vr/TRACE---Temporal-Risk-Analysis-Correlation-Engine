import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Lock } from 'lucide-react';
import type { AuthSession } from '../shared/types.ts';
import { api, setAuthToken } from '../lib/api.ts';
import { TraceLogo } from './TraceLogo.tsx';

interface AuthViewProps {
  initialMode?: 'login' | 'register';
  onAuthenticated: (session: AuthSession) => void;
  onBackHome: () => void;
}

export function AuthView({ initialMode = 'login', onAuthenticated, onBackHome }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'Investigator' | 'ML Researcher'>('Investigator');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const auth =
        mode === 'register'
          ? await api.register(name.trim(), email.trim(), password, role)
          : await api.login(email.trim(), password);
      setAuthToken(auth.token);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090A12] text-[#F0EFF8] flex flex-col">
      <header className="h-16 px-6 lg:px-10 border-b border-[#252238] flex items-center justify-between">
        <button onClick={onBackHome} className="cursor-pointer">
          <TraceLogo size={26} showWordmark />
        </button>
        <button
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-[13px] text-[#9292A8] hover:text-[#F0EFF8] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to homepage
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[440px] space-y-6">
          <div className="text-center space-y-2">
            <h1 className="font-display text-[28px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
              {mode === 'login' ? 'Sign in to TRACE' : 'Create analyst account'}
            </h1>
            <p className="text-[14px] text-[#9292A8]">
              {mode === 'login'
                ? 'Access the protected graph intelligence terminal, datasets, and research lab.'
                : 'Register to launch your workspace. The first account receives Administrator privileges.'}
            </p>
          </div>

          <div className="trace-surface rounded-2xl p-6 sm:p-7 space-y-5">
            {/* Segmented Login / Register Switch */}
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#11121D] border border-[#252238]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-[#1E1B30] text-[#F0EFF8]' : 'text-[#9292A8] hover:text-[#F0EFF8]'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 text-[13px] font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-[#1E1B30] text-[#F0EFF8]' : 'text-[#9292A8] hover:text-[#F0EFF8]'
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-[13px]">
              {mode === 'register' && (
                <label className="block space-y-1.5">
                  <span className="text-[#9292A8]">Full name</span>
                  <input
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Elena Vance"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
                  />
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-[#9292A8]">Work email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="analyst@institution.org"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[#9292A8]">
                  Password {mode === 'register' ? '(minimum 8 characters)' : ''}
                </span>
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
                />
              </label>

              {mode === 'register' && (
                <label className="block space-y-1.5">
                  <span className="text-[#9292A8]">Workspace role</span>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as 'Investigator' | 'ML Researcher')}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
                  >
                    <option value="Investigator">Investigator</option>
                    <option value="ML Researcher">ML Researcher</option>
                  </select>
                </label>
              )}

              {error && (
                <div className="p-3 rounded-lg bg-[#FF5364]/10 border border-[#FF5364]/45 text-[12px] text-[#FF99A3]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-[14px] font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                {busy
                  ? 'Authenticating...'
                  : mode === 'login'
                    ? 'Sign in to dashboard'
                    : 'Create account & enter TRACE'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-4 border-t border-[#252238] flex items-center gap-2 text-[11px] text-[#706F88]">
              <Lock className="w-3.5 h-3.5 text-[#00D5C0] shrink-0" />
              <span>Passwords are salted and hashed with scrypt on the server. Sessions stay in memory only.</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
