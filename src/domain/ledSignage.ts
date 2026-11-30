import type { LEDDisplayState, VenueZone } from './types';

export interface NormalLedOptions {
  eventName?: string;
  gateAOpen?: boolean;
  gateBOpen?: boolean;
}

export function buildNormalLedMessage(eventOrOpts?: string | NormalLedOptions): string {
  const opts: NormalLedOptions =
    typeof eventOrOpts === 'string' || eventOrOpts === undefined
      ? { eventName: eventOrOpts, gateAOpen: true, gateBOpen: true }
      : eventOrOpts;

  const eventName = opts.eventName?.trim() ?? '';
  let eventLabel = 'BHUBANESWAR SUMMIT 2026';
  if (/kalinga/i.test(eventName)) {
    eventLabel = 'KALINGA FESTIVAL 2026';
  } else if (eventName && !/bhubaneswar/i.test(eventName)) {
    eventLabel = eventName.toUpperCase().slice(0, 38);
  }

  const gateAOpen = opts.gateAOpen ?? true;
  const gateBOpen = opts.gateBOpen ?? true;

  if (gateAOpen && gateBOpen) {
    return `WELCOME TO ${eventLabel} — ALL GATES OPEN`;
  }
  if (!gateAOpen && gateBOpen) {
    return `${eventLabel} — USE EXIT GATE B (ENTRY GATE A CLOSED)`;
  }
  if (gateAOpen && !gateBOpen) {
    return `${eventLabel} — ENTRY GATE A OPEN (EXIT GATE B CLOSED)`;
  }
  return `${eventLabel} — GATES TEMPORARILY RESTRICTED`;
}

export function buildGateClosedLedMessage(
  zone: Pick<VenueZone, 'id' | 'shortCode'>,
  opts?: { alternateGateOpen?: boolean }
): string {
  const alternateOpen = opts?.alternateGateOpen ?? false;
  if (zone.id === 'gate-a') {
    return alternateOpen
      ? 'ENTRY GATE A TEMPORARILY CLOSED — PLEASE USE GATE B. THANK YOU FOR YOUR PATIENCE.'
      : 'ENTRY GATE A TEMPORARILY CLOSED — PLEASE WAIT FOR VOLUNTEER GUIDANCE. THANK YOU FOR YOUR PATIENCE.';
  }
  if (zone.id === 'gate-b') {
    return alternateOpen
      ? 'EXIT GATE B TEMPORARILY CLOSED — PLEASE USE MAIN CONCOURSE. THANK YOU FOR YOUR PATIENCE.'
      : 'EXIT GATE B TEMPORARILY CLOSED — PLEASE WAIT FOR VOLUNTEER GUIDANCE. THANK YOU FOR YOUR PATIENCE.';
  }
  return `${zone.shortCode.toUpperCase()} TEMPORARILY CLOSED — PLEASE USE ALTERNATE WALKWAY. THANK YOU FOR YOUR PATIENCE.`;
}

export function buildIncidentActiveLedMessage(
  zone: Pick<VenueZone, 'id' | 'shortCode'>,
  opts?: { responderOnScene?: boolean; alternateGateOpen?: boolean }
): string {
  const teamStatus = opts?.responderOnScene ? 'TEAM ON SITE' : 'TEAM DISPATCHED';
  const alternateOpen = opts?.alternateGateOpen ?? false;

  if (zone.id === 'gate-a') {
    const redirect = alternateOpen
      ? 'PLEASE USE GATE B.'
      : 'PLEASE WAIT FOR VOLUNTEER GUIDANCE.';
    return `TEMPORARY MAINTENANCE AT GATE A — ${teamStatus}. ${redirect} THANK YOU FOR YOUR PATIENCE.`;
  }
  if (zone.id === 'gate-b') {
    const redirect = alternateOpen
      ? 'PLEASE USE MAIN CONCOURSE.'
      : 'PLEASE FOLLOW VOLUNTEER SIGNS.';
    return `TEMPORARY MAINTENANCE AT GATE B — ${teamStatus}. ${redirect} THANK YOU FOR YOUR PATIENCE.`;
  }
  return `TEMPORARY MAINTENANCE AT ${zone.shortCode.toUpperCase()} — ${teamStatus}. PLEASE KEEP CLEAR. THANK YOU FOR YOUR PATIENCE.`;
}

export function buildIncidentOverrideLedMessage(
  zone: Pick<VenueZone, 'id' | 'shortCode'>,
  opts?: { responderOnScene?: boolean }
): string {
  const label =
    zone.id === 'gate-a'
      ? 'GATE A'
      : zone.id === 'gate-b'
      ? 'GATE B'
      : zone.shortCode.toUpperCase();
  const teamStatus = opts?.responderOnScene ? 'VOLUNTEER TEAM ON SITE' : 'VOLUNTEER TEAM DISPATCHED';
  return `CAUTION AT ${label} — ${teamStatus}. PLEASE WALK CAREFULLY.`;
}

export function buildGateBNormalLedMessage(): string {
  return 'EXIT OPEN — PLEASE PROCEED';
}

export function buildGateBCongestionLedMessage(): string {
  return 'PLEASE PROCEED SLOWLY — FOLLOW VOLUNTEER GUIDANCE';
}

export function buildPlazaRegulatedEvacuationLedMessage(): string {
  return 'PLEASE WAIT FOR VOLUNTEER GUIDANCE — EXIT FLOW BEING REGULATED';
}

export function buildGateAEntrySuspendedLedMessage(): string {
  return 'ENTRY TEMPORARILY SUSPENDED — PLEASE WAIT';
}

export function buildGateBRestoredLedMessage(): string {
  return 'EXIT FLOW RESTORED — PLEASE PROCEED';
}

export function buildStageEvacuationLedMessage(opts?: { exitGateBOpen?: boolean }): string {
  if (opts?.exitGateBOpen === false) {
    return 'MAIN STAGE AT CAPACITY — PLEASE MOVE TO CENTRAL PLAZA & FOLLOW VOLUNTEER SIGNS.';
  }
  return 'MAIN STAGE AT CAPACITY — PLEASE FOLLOW GREEN ARROWS TO PLAZA & EXIT GATE B. THANK YOU FOR YOUR PATIENCE.';
}

export function buildIncidentResolvedLedMessage(zone: Pick<VenueZone, 'id' | 'shortCode'>): string {
  const label =
    zone.id === 'gate-a'
      ? 'GATE A'
      : zone.id === 'gate-b'
      ? 'GATE B'
      : zone.shortCode.toUpperCase();
  return `${label} REOPENED — ISSUE RESOLVED. THANK YOU FOR YOUR COOPERATION.`;
}

export function toPolitePaCaption(ledMessage: string, zoneName?: string): string {
  const clean = ledMessage.replace(/\s*[—·]\s*/g, ': ').replace(/\s*->\s*/g, ' to ').trim();
  const formatted =
    clean.charAt(0).toUpperCase() +
    clean
      .slice(1)
      .toLowerCase()
      .replace(/\bgate a\b/g, 'Gate A')
      .replace(/\bgate b\b/g, 'Gate B')
      .replace(/\bbhubaneswar summit 2026\b/g, 'Bhubaneswar Summit 2026')
      .replace(/\bkalinga festival 2026\b/g, 'Kalinga Festival 2026')
      .replace(/\bmain stage\b/g, 'Main Stage')
      .replace(/\bcentral plaza\b/g, 'Central Plaza')
      .replace(/\bplaza\b/g, 'Central Plaza')
      .replace(/\bexit gate b\b/g, 'Exit Gate B')
      .replace(/\bfood & water\b/g, 'Food & Water Stalls');
  if (!zoneName) return formatted;
  return `${zoneName} notice — ${formatted}`;
}

export function getDisplayForZone(
  ledDisplays: LEDDisplayState[],
  zoneId: string
): LEDDisplayState | undefined {
  return ledDisplays.find((l) => l.zoneId === zoneId);
}
