import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import { useKshetraStore } from '../../store/useKshetraStore';

export const OnboardingWizardModal: React.FC = () => {
  const open = useKshetraStore((s) => s.onboardingOpen);
  const setOpen = useKshetraStore((s) => s.setOnboardingOpen);
  const startJudgeDemo = useKshetraStore((s) => s.startJudgeDemo);
  const updateThresholds = useKshetraStore((s) => s.updateThresholds);

  const [step, setStep] = useState(1);
  const [warnPct, setWarnPct] = useState(60);
  const [intPct, setIntPct] = useState(75);

  useEffect(() => {
    if (open) setStep(1);
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Kshetra-Morph Setup Wizard"
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md hud-surface-elevated rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-cyan-300 text-xs font-mono uppercase">
            <Sparkles className="w-4 h-4" />
            <span>Step {step} of 3 · Quick Setup</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Skip setup wizard"
            className="text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1"
          >
            <span>Skip</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {step === 1 && (
          <div className="space-y-2.5">
            <h2 className="font-display text-lg font-semibold text-slate-50">
              Welcome to Kshetra-Morph
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              A simple, live 3D event safety map pairing Virtual WhatsApp reporting (English, Hindi, Odia, Bengali) with volunteer tracking and one-click crowd relief.
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-50">
              Calibrate Demo Occupancy Thresholds
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="wiz-warn" className="block text-[11px] text-slate-400 mb-1">
                  Warning Band (%)
                </label>
                <input
                  id="wiz-warn"
                  type="number"
                  min={40}
                  max={85}
                  value={warnPct}
                  onChange={(e) => setWarnPct(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-amber-300"
                />
              </div>
              <div>
                <label htmlFor="wiz-int" className="block text-[11px] text-slate-400 mb-1">
                  Intervention Review (%)
                </label>
                <input
                  id="wiz-int"
                  type="number"
                  min={50}
                  max={98}
                  value={intPct}
                  onChange={(e) => setIntPct(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-rose-300"
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-2.5">
            <h2 className="font-display text-base font-semibold text-slate-50">
              Ready for Live Command or Judge Demo
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Launch the automated 90-Second Judge Demonstration or enter the live Command Center immediately.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
          {step < 3 ? (
            <button
              type="button"
              onClick={() => {
                if (step === 2) updateThresholds(warnPct, Math.max(warnPct + 5, intPct));
                setStep((s) => s + 1);
              }}
              className="ml-auto inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
            >
              <span>Continue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="flex w-full justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Enter Command
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  startJudgeDemo('en');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                <Sparkles className="w-3.5 h-3.5" /> Run 90s Judge Demo
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
