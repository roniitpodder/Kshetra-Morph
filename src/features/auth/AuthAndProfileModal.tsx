import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  deleteFirebaseUserAccount,
  refreshFirebaseUserVerification,
  sendPasswordResetFirebase,
  sendVerificationEmailFirebase,
  signInWithEmailFirebase,
  signInWithGoogleFirebase,
  signUpWithEmailFirebase,
} from '../../repositories/firebaseRepo';
import { useKshetraStore } from '../../store/useKshetraStore';

export const AuthAndProfileModal: React.FC = () => {
  const authModalOpen = useKshetraStore((s) => s.authModalOpen);
  const setAuthModalOpen = useKshetraStore((s) => s.setAuthModalOpen);
  const session = useKshetraStore((s) => s.session);
  const switchDemoRole = useKshetraStore((s) => s.switchDemoRole);
  const logoutSession = useKshetraStore((s) => s.logoutSession);
  const simulateNetworkDrop = useKshetraStore((s) => s.simulateNetworkDrop);
  const setSimulateNetworkDrop = useKshetraStore((s) => s.setSimulateNetworkDrop);
  const setOnboardingOpen = useKshetraStore((s) => s.setOnboardingOpen);
  const pushToast = useKshetraStore((s) => s.pushToast);
  const firebaseRulesReady = useKshetraStore((s) => s.firebaseRulesReady);
  const firebaseReadinessMessage = useKshetraStore((s) => s.firebaseReadinessMessage);

  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [showDangerZone, setShowDangerZone] = useState(false);

  if (!authModalOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await signInWithGoogleFirebase();
      pushToast({ tone: 'success', title: 'Signed in with Google' });
      setAuthModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim()) {
      setErrorMsg('Email address is required.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetFirebase(email.trim());
        pushToast({ tone: 'info', title: 'Password reset link sent' });
        setMode('login');
      } else if (mode === 'signup') {
        if (password.length < 6) {
          setErrorMsg('Password must be at least 6 characters.');
          return;
        }
        await signUpWithEmailFirebase(email.trim(), password, displayName.trim());
        pushToast({
          tone: 'success',
          title: 'Account created',
          detail: 'Verification email dispatched. Please verify before cloud writes.',
        });
      } else {
        await signInWithEmailFirebase(email.trim(), password);
        pushToast({ tone: 'success', title: 'Signed in via Email' });
        setAuthModalOpen(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    const ok = await refreshFirebaseUserVerification();
    pushToast({
      tone: ok ? 'success' : 'warning',
      title: ok ? 'Email verified!' : 'Still awaiting verification',
    });
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    setBusy(true);
    try {
      await deleteFirebaseUserAccount();
      await logoutSession();
      pushToast({ tone: 'info', title: 'Account deleted cleanly' });
      setDeleteConfirmText('');
      setShowDangerZone(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Recent login required before account deletion.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Account, Authentication and Session Controls"
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto hud-scroll hud-surface-elevated rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Operator Session &amp; Firebase Auth
            </h2>
            <p className="text-xs text-slate-400">
              {session.isDemo
                ? `Demo Session (${session.role}) · Isolated from production cloud`
                : `Connected as ${session.email} (${session.role})`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label="Close Auth modal"
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cloud & Firestore Rules Readiness Status */}
        {(!firebaseRulesReady || session.isDemo) && (
          <div
            className={`p-3 rounded-xl border text-xs space-y-1 ${
              firebaseRulesReady
                ? 'bg-cyan-950/35 border-cyan-500/40 text-cyan-100'
                : 'bg-amber-950/50 border-amber-500/45 text-amber-100'
            }`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Firebase Cloud Sync Status</span>
            </div>
            <p className="text-[11px] leading-snug">{firebaseReadinessMessage}</p>
          </div>
        )}

        {/* Email Verification Gate Banner for unverified Firebase users */}
        {!session.isDemo && !session.emailVerified && (
          <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/45 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              <span>Verify your email before cloud syncing</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void sendVerificationEmailFirebase()}
                className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-semibold"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                onClick={() => void handleRefreshVerification()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-slate-200 border border-slate-700"
              >
                <RefreshCw className="w-3 h-3" /> I Verified My Email
              </button>
            </div>
          </div>
        )}

        {/* Instant Demo Role Switcher */}
        <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-cyan-400" />
            <span>One-Click Demo Sessions (Zero Setup Required)</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['coordinator', 'volunteer', 'viewer'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  switchDemoRole(r);
                  setAuthModalOpen(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize border ${
                  session.isDemo && session.role === r
                    ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                    : 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* Real Firebase Auth */}
        {session.isDemo ? (
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-emerald-400" />
                Connected Cloud Account (Firebase Auth)
              </span>
              <div className="flex gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={mode === 'login' ? 'text-cyan-300 underline' : 'text-slate-400'}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  className={mode === 'signup' ? 'text-cyan-300 underline' : 'text-slate-400'}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className={mode === 'reset' ? 'text-cyan-300 underline' : 'text-slate-400'}
                >
                  Reset
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="w-full py-2 rounded-lg bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold"
            >
              Continue with Google
            </button>

            <form onSubmit={handleEmailSubmit} className="space-y-2">
              {mode === 'signup' && (
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Full name"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
                />
              )}
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full bg-slate-950 border border-slate-700 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100"
                />
              </div>
              {mode !== 'reset' && (
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="w-full bg-slate-950 border border-slate-700 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100"
                  />
                </div>
              )}
              {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
              >
                {mode === 'signup'
                  ? 'Create Verified Account'
                  : mode === 'reset'
                  ? 'Send Password Reset Email'
                  : 'Sign In with Email'}
              </button>
            </form>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                <CheckCircle2 className="w-4 h-4" /> Authenticated via Firebase
              </span>
              <button
                type="button"
                onClick={() => void logoutSession()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowDangerZone((v) => !v)}
              className="text-[11px] text-rose-400 hover:underline"
            >
              Danger Zone: Delete Account
            </button>
            {showDangerZone && (
              <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 space-y-2 text-xs">
                <p className="text-rose-200">
                  Type <span className="font-mono font-bold">DELETE</span> to permanently erase your Firebase Auth profile and user records.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type DELETE"
                    className="flex-1 bg-slate-950 border border-rose-500/40 rounded px-2 py-1 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={deleteConfirmText !== 'DELETE' || busy}
                    onClick={() => void handleDeleteAccount()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-45 text-white font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Environment Utilities & Legal Links */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSimulateNetworkDrop(!simulateNetworkDrop)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border ${
                simulateNetworkDrop
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              <span>{simulateNetworkDrop ? 'Restore Network' : 'Simulate Network Drop'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthModalOpen(false);
                setOnboardingOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>Replay Setup</span>
            </button>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <Link to="/privacy" onClick={() => setAuthModalOpen(false)} className="hover:text-cyan-300">
              Privacy Policy
            </Link>
            <Link to="/terms" onClick={() => setAuthModalOpen(false)} className="hover:text-cyan-300">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
