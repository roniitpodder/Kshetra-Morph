import React from 'react';
import { ArrowLeft, Compass, FileText, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';

export const PrivacyPolicyPage: React.FC = () => (
  <main className="min-h-screen bg-[#06090F] text-slate-200 px-6 py-10">
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark size={28} />
          <h1 className="font-display text-xl font-bold text-slate-50">
            Kshetra-Morph Privacy Policy
          </h1>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-cyan-300 hover:bg-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Return to Command Center
        </Link>
      </div>

      <section className="hud-surface rounded-2xl p-6 space-y-4 text-sm leading-relaxed text-slate-300">
        <div className="flex items-center gap-2 text-emerald-300 font-semibold">
          <ShieldCheck className="w-4 h-4" />
          <span>Data Minimization &amp; Strict PII Isolation</span>
        </div>
        <p>
          Kshetra-Morph is engineered for institutional event coordination without intrusive biometric surveillance or public PII exposure. Crowd telemetry operates on aggregate zone counts and synthetic simulation seeds.
        </p>
        <p>
          When authenticated via Firebase, operator email addresses are stored exclusively inside private owner-only subcollections (<code className="font-mono text-cyan-300">users/&#123;uid&#125;/private/info</code>) protected by Firestore security rules. Demo sessions remain strictly local in browser IndexedDB.
        </p>
        <p>
          Field messages submitted for multilingual triage are processed server-side without logging or persisting API secrets, and you may permanently delete your Firebase account and associated profile records at any time from Profile Settings.
        </p>
      </section>
    </div>
  </main>
);

export const TermsOfServicePage: React.FC = () => (
  <main className="min-h-screen bg-[#06090F] text-slate-200 px-6 py-10">
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <BrandMark size={28} />
          <h1 className="font-display text-xl font-bold text-slate-50">
            Kshetra-Morph Terms of Service
          </h1>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-cyan-300 hover:bg-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Return to Command Center
        </Link>
      </div>

      <section className="hud-surface rounded-2xl p-6 space-y-4 text-sm leading-relaxed text-slate-300">
        <div className="flex items-center gap-2 text-cyan-300 font-semibold">
          <FileText className="w-4 h-4" />
          <span>Human-in-the-Loop Operational Responsibility</span>
        </div>
        <p>
          Kshetra-Morph provides crowd safety guidance, predictive occupancy estimates, and simulated sign/speaker previews. All real-world crowd, medical, and infrastructure decisions remain under human coordinator control and local safety protocols.
        </p>
        <p>
          Virtual LED signage, captioned PA messages, WhatsApp/SMS alerts, and ₹ micro-bounty credits displayed in this environment are software simulations unless connected to separately authorized external hardware or carrier endpoints.
        </p>
      </section>
    </div>
  </main>
);

export const NotFoundPage: React.FC = () => (
  <main className="min-h-screen bg-[#06090F] text-slate-100 flex items-center justify-center p-6">
    <div className="max-w-md w-full hud-surface-elevated rounded-2xl p-7 text-center space-y-4">
      <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-500/40 mx-auto flex items-center justify-center">
        <Compass className="w-6 h-6 text-cyan-300" />
      </div>
      <div className="space-y-1.5">
        <h1 className="font-display text-lg font-bold text-slate-50">
          404 — Coordinates Outside Venue Geofence
        </h1>
        <p className="text-xs text-slate-400">
          The requested operational sector does not exist on this spatial grid.
        </p>
      </div>
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Return to Command Center</span>
      </Link>
    </div>
  </main>
);
