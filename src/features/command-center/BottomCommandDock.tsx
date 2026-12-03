import React, { useEffect } from 'react';
import {
  Captions,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useKshetraStore } from '../../store/useKshetraStore';

/**
 * Clean bottom overlay:
 * Shows the live [CC] PA Caption bar synced with every 3D LED board update
 * and the transient 90s Judge Demo playback bar when active.
 */
export const BottomCommandDock: React.FC = () => {
  const workspaces = useKshetraStore((s) => s.workspaces);
  const activeEventId = useKshetraStore((s) => s.activeEventId);
  const captionsVisible = useKshetraStore((s) => s.captionsVisible);
  const setCaptionsVisible = useKshetraStore((s) => s.setCaptionsVisible);
  const paMuted = useKshetraStore((s) => s.paMuted);
  const setPaMuted = useKshetraStore((s) => s.setPaMuted);

  const judgeDemo = useKshetraStore((s) => s.judgeDemo);
  const pauseJudgeDemo = useKshetraStore((s) => s.pauseJudgeDemo);
  const resumeJudgeDemo = useKshetraStore((s) => s.resumeJudgeDemo);
  const skipJudgeDemoStage = useKshetraStore((s) => s.skipJudgeDemoStage);
  const restartJudgeDemo = useKshetraStore((s) => s.restartJudgeDemo);
  const exitJudgeDemo = useKshetraStore((s) => s.exitJudgeDemo);

  const ws = workspaces.find((w) => w.event.id === activeEventId) ?? workspaces[0];
  const latestPa = ws.paAnnouncements[0];

  // Optional browser speechSynthesis only when user explicitly unmutes PA
  useEffect(() => {
    if (paMuted || !latestPa || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(latestPa.englishCaption);
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Speech synthesis unsupported
    }
  }, [latestPa?.id, paMuted]);

  const showPaCaption = Boolean(captionsVisible && latestPa);

  if (!judgeDemo.active && !showPaCaption) {
    return (
      <div className="no-print relative z-30 flex justify-center px-3 pb-2.5 pointer-events-none">
        <button
          type="button"
          onClick={() => setCaptionsVisible(true)}
          aria-label="Show PA captions"
          className="pointer-events-auto hud-surface rounded-xl px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5"
        >
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-[10px] font-bold text-cyan-200">
            [CC]
          </span>
          <span>Show Live Notice Captions</span>
        </button>
      </div>
    );
  }

  return (
    <div className="no-print relative z-30 flex flex-col gap-1.5 px-3 pb-2.5 pointer-events-none">
      <div className="mx-auto w-full max-w-4xl pointer-events-auto flex flex-col gap-1.5">
        {judgeDemo.active && (
          <div className="hud-surface-elevated rounded-xl px-3 py-2 border border-cyan-500/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-mono font-semibold text-cyan-300 whitespace-nowrap tabular-nums">
                90s Judge Demo · {Math.round(judgeDemo.elapsedSec)}s / 90s
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {judgeDemo.stageTitle}
                </div>
                <div className="text-[11px] text-slate-300 truncate">
                  {judgeDemo.stageCaption}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => (judgeDemo.paused ? resumeJudgeDemo() : pauseJudgeDemo())}
                aria-label={judgeDemo.paused ? 'Resume demo' : 'Pause demo'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 border border-slate-700"
              >
                {judgeDemo.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                <span>{judgeDemo.paused ? 'Resume' : 'Pause'}</span>
              </button>
              <button
                type="button"
                onClick={() => skipJudgeDemoStage()}
                aria-label="Skip to next stage"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 border border-slate-700"
              >
                <SkipForward className="w-3 h-3" />
                <span>Skip</span>
              </button>
              <button
                type="button"
                onClick={() => restartJudgeDemo()}
                aria-label="Restart 90s Judge Demo"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                title="Restart 90s Demo from Stage 1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => exitJudgeDemo()}
                aria-label="Exit Judge Demo"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs text-rose-200 border border-rose-500/40"
              >
                <Square className="w-3 h-3" />
                <span>Exit</span>
              </button>
            </div>
          </div>
        )}

        {showPaCaption && latestPa && (
          <div
            data-testid="pa-caption-bar"
            title="Simulated Public Address announcement synced with 3D venue notice boards"
            className="hud-surface rounded-xl px-3 py-1.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-[10px] font-bold text-cyan-200 shrink-0">
                [CC] Simulated PA
              </span>
              <span className="text-xs text-slate-100 truncate">
                {latestPa.englishCaption}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setPaMuted(!paMuted)}
                aria-label={paMuted ? 'Unmute browser PA speech' : 'Mute browser PA speech'}
                title={paMuted ? 'PA voice muted (Click to hear announcement)' : 'PA voice active'}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-300"
              >
                {paMuted ? (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setCaptionsVisible(false)}
                aria-label="Hide PA captions"
                title="Hide PA announcement caption bar"
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-slate-200"
              >
                <Captions className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
