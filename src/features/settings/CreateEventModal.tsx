import React, { useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import type { OperationalEvent } from '../../domain/types';
import { useKshetraStore } from '../../store/useKshetraStore';

const EVENT_TYPES: OperationalEvent['eventType'][] = [
  'Government & Institutional Summit',
  'University Convocation & Festival',
  'Rath Yatra & Religious Gathering',
  'Sports Event & Marathon',
  'Concert & Cultural Festival',
  'Exhibition & Conference',
];

export const CreateEventModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const createEvent = useKshetraStore((s) => s.createEvent);
  const [name, setName] = useState('');
  const [eventType, setEventType] = useState<OperationalEvent['eventType']>(
    'University Convocation & Festival'
  );
  const [venueName, setVenueName] = useState('');
  const [city, setCity] = useState('Bhubaneswar');
  const [dateLabel, setDateLabel] = useState('2026-12-14');
  const [warnPct, setWarnPct] = useState(60);
  const [intPct, setIntPct] = useState(75);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3 || venueName.trim().length < 3) {
      setErr('Please enter an event name and venue name (min 3 characters each).');
      return;
    }
    createEvent({
      name: name.trim(),
      eventType,
      venueName: venueName.trim(),
      city: city.trim() || 'Bhubaneswar',
      dateLabel: dateLabel.trim() || '2026-12-14',
      warningThresholdPct: warnPct,
      interventionThresholdPct: Math.max(warnPct + 5, intPct),
    });
    setName('');
    setVenueName('');
    setErr(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Create Operational Event"
      className="no-print fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md hud-surface-elevated rounded-2xl p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-50">
              Create Operational Event
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create event modal"
            className="p-1 rounded hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label htmlFor="new-ev-name" className="block text-[11px] text-slate-400 mb-1">
            Event Name
          </label>
          <input
            id="new-ev-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Kalinga Tech Convocation 2026"
            className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="new-ev-type" className="block text-[11px] text-slate-400 mb-1">
            Event Category
          </label>
          <select
            id="new-ev-type"
            value={eventType}
            onChange={(e) => setEventType(e.target.value as OperationalEvent['eventType'])}
            className="w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100"
          >
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="new-ev-venue" className="block text-[11px] text-slate-400 mb-1">
              Venue Name
            </label>
            <input
              id="new-ev-venue"
              type="text"
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              placeholder="Auditorium & Grounds"
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="new-ev-city" className="block text-[11px] text-slate-400 mb-1">
              City
            </label>
            <input
              id="new-ev-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label htmlFor="new-ev-date" className="block text-[11px] text-slate-400 mb-1">
              Date
            </label>
            <input
              id="new-ev-date"
              type="text"
              value={dateLabel}
              onChange={(e) => setDateLabel(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="new-ev-warn" className="block text-[11px] text-slate-400 mb-1">
              Warn (%)
            </label>
            <input
              id="new-ev-warn"
              type="number"
              min={40}
              max={85}
              value={warnPct}
              onChange={(e) => setWarnPct(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-amber-300"
            />
          </div>
          <div>
            <label htmlFor="new-ev-int" className="block text-[11px] text-slate-400 mb-1">
              Review (%)
            </label>
            <input
              id="new-ev-int"
              type="number"
              min={50}
              max={98}
              value={intPct}
              onChange={(e) => setIntPct(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-xs font-mono text-rose-300"
            />
          </div>
        </div>

        {err && <p className="text-xs text-rose-400">{err}</p>}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold"
          >
            Create Event Workspace
          </button>
        </div>
      </form>
    </div>
  );
};
