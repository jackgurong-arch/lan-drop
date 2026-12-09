export type MetricEventName =
  | "upgrade_click"
  | "sponsor_click"
  | "share_copy"
  | "file_send_p2p"
  | "file_send_relay";

const ALLOWED_EVENTS = new Set<string>([
  "upgrade_click",
  "sponsor_click",
  "share_copy",
  "file_send_p2p",
  "file_send_relay",
]);

interface MetricsState {
  startedAt: string;
  wsConnectionsTotal: number;
  roomsJoinedTotal: number;
  relayTransfersStarted: number;
  relayTransfersCompleted: number;
  relayTransfersAborted: number;
  relayBytesTotal: number;
  proVerifySuccess: number;
  proVerifyFailed: number;
  events: Record<MetricEventName, number>;
}

const state: MetricsState = {
  startedAt: new Date().toISOString(),
  wsConnectionsTotal: 0,
  roomsJoinedTotal: 0,
  relayTransfersStarted: 0,
  relayTransfersCompleted: 0,
  relayTransfersAborted: 0,
  relayBytesTotal: 0,
  proVerifySuccess: 0,
  proVerifyFailed: 0,
  events: {
    upgrade_click: 0,
    sponsor_click: 0,
    share_copy: 0,
    file_send_p2p: 0,
    file_send_relay: 0,
  },
};

export function recordWsConnection(): void {
  state.wsConnectionsTotal += 1;
}

export function recordRoomJoin(): void {
  state.roomsJoinedTotal += 1;
}

export function recordRelayStart(): void {
  state.relayTransfersStarted += 1;
}

export function recordRelayBytes(bytes: number): void {
  if (bytes > 0) {
    state.relayBytesTotal += bytes;
  }
}

export function recordRelayComplete(): void {
  state.relayTransfersCompleted += 1;
}

export function recordRelayAbort(): void {
  state.relayTransfersAborted += 1;
}

export function recordProVerify(success: boolean): void {
  if (success) {
    state.proVerifySuccess += 1;
  } else {
    state.proVerifyFailed += 1;
  }
}

export function recordMetricEvent(event: unknown): boolean {
  if (typeof event !== "string" || !ALLOWED_EVENTS.has(event)) {
    return false;
  }
  state.events[event as MetricEventName] += 1;
  return true;
}

export function getMetricsSnapshot(): MetricsState {
  return {
    ...state,
    events: { ...state.events },
  };
}
