import crypto from "node:crypto";
import type { IncomingMessage as HttpIncomingMessage, Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import {
  recordRelayAbort,
  recordRelayBytes,
  recordRelayComplete,
  recordRelayStart,
  recordRoomJoin,
  recordWsConnection,
} from "./metrics.js";

export interface PeerInfo {
  peerId: string;
  peerName: string;
}

export interface SignalingLimits {
  maxRelayFileMb: number;
  maxRelayFileBytes: number;
  proMaxRelayFileMb: number;
  proMaxRelayFileBytes: number;
  maxWsConnections: number;
  maxWsPerIp: number;
  maxRoomPeers: number;
  maxWsPayloadMb: number;
  maxWsPayloadBytes: number;
}

export interface SignalingStats {
  connections: number;
  rooms: number;
  activeRelayTransfers: number;
  limits: {
    maxRelayFileMb: number;
    maxWsConnections: number;
    maxWsPerIp: number;
    maxRoomPeers: number;
    maxWsPayloadMb: number;
  };
}

interface PeerClient extends PeerInfo {
  ws: WebSocket;
  ip: string;
  roomId: string | null;
  isPro: boolean;
  isAlive: boolean;
  cleanedUp: boolean;
}

interface RelayTransferState {
  senderId: string;
  targetId: string;
  receivedBytes: number;
}

interface IncomingMessage {
  type?: unknown;
  roomId?: unknown;
  peerName?: unknown;
  proCode?: unknown;
  toPeerId?: unknown;
  to?: unknown;
  transferId?: unknown;
  size?: unknown;
  data?: unknown;
  [key: string]: unknown;
}

const FORWARDED_TYPES = new Set([
  "offer",
  "answer",
  "ice-candidate",
  "signal",
  "file-request",
  "file-accept",
  "file-reject",
  "relay",
  "relay-meta",
  "relay-chunk",
  "relay-complete",
  "relay-abort",
]);

const HEARTBEAT_INTERVAL_MS = 30_000;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function getSignalingLimits(): SignalingLimits {
  const maxRelayFileMb = parsePositiveInt(process.env.MAX_RELAY_FILE_MB, 50);
  const proMaxRelayFileMb = parsePositiveInt(
    process.env.PRO_MAX_RELAY_FILE_MB,
    Math.max(500, maxRelayFileMb)
  );
  const maxWsConnections = parsePositiveInt(process.env.MAX_WS_CONNECTIONS, 100);
  const maxWsPerIp = parsePositiveInt(process.env.MAX_WS_PER_IP, 10);
  const maxRoomPeers = parsePositiveInt(process.env.MAX_ROOM_PEERS, 20);
  const maxWsPayloadMb = parsePositiveInt(process.env.MAX_WS_PAYLOAD_MB, 4);

  return {
    maxRelayFileMb,
    maxRelayFileBytes: maxRelayFileMb * 1024 * 1024,
    proMaxRelayFileMb,
    proMaxRelayFileBytes: proMaxRelayFileMb * 1024 * 1024,
    maxWsConnections,
    maxWsPerIp,
    maxRoomPeers,
    maxWsPayloadMb,
    maxWsPayloadBytes: maxWsPayloadMb * 1024 * 1024,
  };
}

export function getProAccessCodes(): Set<string> {
  const raw = process.env.PRO_ACCESS_CODES || "";
  const codes = raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return new Set(codes);
}

export function verifyProAccessCode(rawCode: unknown): {
  valid: boolean;
  configured: boolean;
  maxRelayFileMb: number;
  maxRelayFileBytes: number;
} {
  const limits = getSignalingLimits();
  const codes = getProAccessCodes();
  const configured = codes.size > 0;
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  const valid = configured && code.length > 0 && codes.has(code);

  return {
    valid,
    configured,
    maxRelayFileMb: valid ? limits.proMaxRelayFileMb : limits.maxRelayFileMb,
    maxRelayFileBytes: valid ? limits.proMaxRelayFileBytes : limits.maxRelayFileBytes,
  };
}

export function getRelayLimits() {
  const limits = getSignalingLimits();
  return {
    maxRelayFileMb: limits.maxRelayFileMb,
    maxRelayFileBytes: limits.maxRelayFileBytes,
    proMaxRelayFileMb: limits.proMaxRelayFileMb,
    proMaxRelayFileBytes: limits.proMaxRelayFileBytes,
    maxWsConnections: limits.maxWsConnections,
    maxWsPerIp: limits.maxWsPerIp,
    maxRoomPeers: limits.maxRoomPeers,
    maxWsPayloadMb: limits.maxWsPayloadMb,
  };
}

function getClientIp(req: HttpIncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    return forwarded.split(",")[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

function generatePeerId(): string {
  return crypto.randomBytes(6).toString("hex");
}

function normalizeRoomId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (cleaned.length < 1 || cleaned.length > 32) return null;
  return cleaned;
}

function normalizePeerName(raw: unknown, fallbackId: string): string {
  if (typeof raw !== "string") return `Peer-${fallbackId.slice(0, 4)}`;
  const trimmed = raw.trim().slice(0, 48);
  return trimmed.length > 0 ? trimmed : `Peer-${fallbackId.slice(0, 4)}`;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function extractTransferId(msg: IncomingMessage): string | null {
  if (typeof msg.transferId === "string" && msg.transferId.length > 0) {
    return msg.transferId;
  }
  if (msg.data && typeof msg.data === "object" && !Array.isArray(msg.data)) {
    const nested = (msg.data as Record<string, unknown>).transferId;
    if (typeof nested === "string" && nested.length > 0) {
      return nested;
    }
  }
  return null;
}

function extractDeclaredSize(msg: IncomingMessage): number | null {
  if (typeof msg.size === "number" && Number.isFinite(msg.size)) {
    return msg.size;
  }
  if (msg.data && typeof msg.data === "object" && !Array.isArray(msg.data)) {
    const nested = (msg.data as Record<string, unknown>).size;
    if (typeof nested === "number" && Number.isFinite(nested)) {
      return nested;
    }
  }
  return null;
}

function estimateChunkBytes(msg: IncomingMessage, rawTextLength: number): number {
  if (typeof msg.data === "string") {
    return Buffer.byteLength(msg.data, "base64");
  }
  if (msg.data && typeof msg.data === "object" && !Array.isArray(msg.data)) {
    const nested = (msg.data as Record<string, unknown>).chunk;
    if (typeof nested === "string") {
      return Buffer.byteLength(nested, "base64");
    }
  }
  return rawTextLength;
}

export function attachSignalingServer(server: HttpServer): {
  wss: WebSocketServer;
  getStats: () => SignalingStats;
} {
  const limits = getSignalingLimits();

  const wss = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: limits.maxWsPayloadBytes,
  });

  // roomId -> (peerId -> PeerClient)
  const rooms = new Map<string, Map<string, PeerClient>>();
  const clients = new Map<WebSocket, PeerClient>();
  const ipConnectionCounts = new Map<string, number>();
  // `${senderPeerId}:${transferId}` -> RelayTransferState
  const activeTransfers = new Map<string, RelayTransferState>();

  function clearTransfersForPeer(peerId: string): void {
    for (const [key, state] of activeTransfers.entries()) {
      if (state.senderId === peerId || state.targetId === peerId) {
        activeTransfers.delete(key);
      }
    }
  }

  function leaveCurrentRoom(client: PeerClient): void {
    clearTransfersForPeer(client.peerId);
    const roomId = client.roomId;
    if (!roomId) return;

    const room = rooms.get(roomId);
    client.roomId = null;
    if (!room) return;

    room.delete(client.peerId);
    if (room.size === 0) {
      rooms.delete(roomId);
      return;
    }

    for (const peer of room.values()) {
      sendJson(peer.ws, {
        type: "peer-left",
        peerId: client.peerId,
      });
    }
  }

  function cleanupClient(client: PeerClient): void {
    if (client.cleanedUp) return;
    client.cleanedUp = true;
    clients.delete(client.ws);

    const prevCount = ipConnectionCounts.get(client.ip) ?? 0;
    if (prevCount <= 1) {
      ipConnectionCounts.delete(client.ip);
    } else {
      ipConnectionCounts.set(client.ip, prevCount - 1);
    }

    leaveCurrentRoom(client);
  }

  function handleJoin(client: PeerClient, msg: IncomingMessage): void {
    const roomId = normalizeRoomId(msg.roomId);
    if (!roomId) {
      sendJson(client.ws, {
        type: "error",
        message: "Invalid roomId. Expected a non-empty room code.",
      });
      return;
    }

    if (client.roomId && client.roomId !== roomId) {
      leaveCurrentRoom(client);
    }

    let room = rooms.get(roomId);
    if (room && !room.has(client.peerId) && room.size >= limits.maxRoomPeers) {
      sendJson(client.ws, {
        type: "error",
        message: `Room ${roomId} is full (max ${limits.maxRoomPeers} peers).`,
      });
      return;
    }

    client.peerName = normalizePeerName(msg.peerName, client.peerId);
    client.roomId = roomId;
    if (msg.proCode !== undefined) {
      client.isPro = verifyProAccessCode(msg.proCode).valid;
    }

    if (!room) {
      room = new Map();
      rooms.set(roomId, room);
    }

    const existingPeers: PeerInfo[] = [];
    for (const peer of room.values()) {
      if (peer.peerId !== client.peerId) {
        existingPeers.push({ peerId: peer.peerId, peerName: peer.peerName });
      }
    }

    room.set(client.peerId, client);
    recordRoomJoin();

    sendJson(client.ws, {
      type: "joined",
      peerId: client.peerId,
      roomId,
      isPro: client.isPro,
      maxRelayFileBytes: client.isPro ? limits.proMaxRelayFileBytes : limits.maxRelayFileBytes,
      peers: existingPeers,
    });

    for (const peer of room.values()) {
      if (peer.peerId !== client.peerId) {
        sendJson(peer.ws, {
          type: "peer-joined",
          peerId: client.peerId,
          peerName: client.peerName,
          peer: {
            peerId: client.peerId,
            peerName: client.peerName,
          },
        });
      }
    }
  }

  function resolveTargetPeer(client: PeerClient, targetId: unknown): PeerClient | null {
    if (!client.roomId || typeof targetId !== "string" || !targetId) return null;
    const room = rooms.get(client.roomId);
    if (!room) return null;
    return room.get(targetId) ?? null;
  }

  function getClientRelayLimit(client: PeerClient): { mb: number; bytes: number } {
    return client.isPro
      ? { mb: limits.proMaxRelayFileMb, bytes: limits.proMaxRelayFileBytes }
      : { mb: limits.maxRelayFileMb, bytes: limits.maxRelayFileBytes };
  }

  function abortOverLimitTransfer(
    sender: PeerClient,
    target: PeerClient,
    transferId: string | null
  ): void {
    const clientLimit = getClientRelayLimit(sender);
    const reason = `Relay file size exceeds ${clientLimit.mb} MB limit.`;
    recordRelayAbort();
    if (transferId) {
      activeTransfers.delete(`${sender.peerId}:${transferId}`);
    }

    sendJson(target.ws, {
      type: "relay-abort",
      fromPeerId: sender.peerId,
      transferId: transferId ?? undefined,
      data: { transferId, reason },
    });
    sendJson(sender.ws, {
      type: "relay-abort",
      transferId: transferId ?? undefined,
      data: { transferId, reason },
    });
    sendJson(sender.ws, {
      type: "error",
      message: reason,
    });
  }

  function trackRelayChunkBytes(
    sender: PeerClient,
    target: PeerClient,
    transferId: string | null,
    chunkBytes: number
  ): boolean {
    const key = `${sender.peerId}:${transferId ?? "__default__"}`;
    let state = activeTransfers.get(key);
    if (!state) {
      state = {
        senderId: sender.peerId,
        targetId: target.peerId,
        receivedBytes: 0,
      };
      activeTransfers.set(key, state);
    }

    state.receivedBytes += chunkBytes;
    recordRelayBytes(chunkBytes);
    if (state.receivedBytes > getClientRelayLimit(sender).bytes) {
      abortOverLimitTransfer(sender, target, transferId);
      return false;
    }
    return true;
  }

  function handleJsonMessage(client: PeerClient, rawText: string): void {
    let msg: IncomingMessage;
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        sendJson(client.ws, { type: "error", message: "Message must be a JSON object." });
        return;
      }
      msg = parsed as IncomingMessage;
    } catch {
      sendJson(client.ws, { type: "error", message: "Malformed JSON message." });
      return;
    }

    const msgType = typeof msg.type === "string" ? msg.type : "";

    if (msgType === "ping") {
      sendJson(client.ws, { type: "pong" });
      return;
    }

    if (msgType === "join") {
      handleJoin(client, msg);
      return;
    }

    if (msgType === "leave") {
      leaveCurrentRoom(client);
      return;
    }

    if (FORWARDED_TYPES.has(msgType)) {
      const targetId = msg.toPeerId ?? msg.to;
      const target = resolveTargetPeer(client, targetId);
      if (!target) {
        sendJson(client.ws, {
          type: "error",
          message: `Target peer not found in room: ${String(targetId ?? "")}`,
        });
        return;
      }

      const transferId = extractTransferId(msg);

      if (msgType === "file-request" || msgType === "relay-meta") {
        const declaredSize = extractDeclaredSize(msg);
        const clientLimit = getClientRelayLimit(client);
        if (declaredSize !== null && (declaredSize < 0 || declaredSize > clientLimit.bytes)) {
          if (msgType === "relay-meta") {
            abortOverLimitTransfer(client, target, transferId);
          } else {
            sendJson(client.ws, {
              type: "error",
              message: `File size exceeds ${clientLimit.mb} MB relay limit.`,
            });
          }
          return;
        }
        if (msgType === "relay-meta" && transferId) {
          recordRelayStart();
          activeTransfers.set(`${client.peerId}:${transferId}`, {
            senderId: client.peerId,
            targetId: target.peerId,
            receivedBytes: 0,
          });
        }
      } else if (msgType === "relay-chunk") {
        const chunkBytes = estimateChunkBytes(msg, Buffer.byteLength(rawText, "utf8"));
        if (!trackRelayChunkBytes(client, target, transferId, chunkBytes)) {
          return;
        }
      } else if (msgType === "relay-complete" || msgType === "relay-abort") {
        if (msgType === "relay-complete") {
          recordRelayComplete();
        } else {
          recordRelayAbort();
        }
        if (transferId) {
          activeTransfers.delete(`${client.peerId}:${transferId}`);
        }
      }

      const forwarded: Record<string, unknown> = { ...msg };
      delete forwarded.toPeerId;
      delete forwarded.to;
      forwarded.fromPeerId = client.peerId;
      if (msg.to !== undefined && msg.toPeerId === undefined) {
        forwarded.from = client.peerId;
      }

      sendJson(target.ws, forwarded);
      return;
    }

    sendJson(client.ws, {
      type: "error",
      message: `Unsupported message type: ${msgType || "(empty)"}`,
    });
  }

  /**
   * Binary relay frame format:
   * [4 bytes uint32BE headerLen][UTF-8 JSON header][raw payload bytes]
   */
  function handleBinaryMessage(client: PeerClient, data: RawData): void {
    const buf = rawDataToBuffer(data);
    if (buf.length < 4) {
      sendJson(client.ws, { type: "error", message: "Invalid binary relay frame." });
      return;
    }

    const headerLen = buf.readUInt32BE(0);
    if (headerLen === 0 || 4 + headerLen > buf.length) {
      sendJson(client.ws, { type: "error", message: "Invalid binary relay header length." });
      return;
    }

    let header: IncomingMessage;
    try {
      const parsed = JSON.parse(buf.subarray(4, 4 + headerLen).toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        sendJson(client.ws, { type: "error", message: "Binary relay header must be an object." });
        return;
      }
      header = parsed as IncomingMessage;
    } catch {
      sendJson(client.ws, { type: "error", message: "Malformed binary relay header JSON." });
      return;
    }

    const targetId = header.toPeerId ?? header.to;
    const target = resolveTargetPeer(client, targetId);
    if (!target) {
      sendJson(client.ws, {
        type: "error",
        message: `Target peer not found in room: ${String(targetId ?? "")}`,
      });
      return;
    }

    const payloadSlice = buf.subarray(4 + headerLen);
    const transferId = extractTransferId(header);
    if (!trackRelayChunkBytes(client, target, transferId, payloadSlice.length)) {
      return;
    }

    const outHeader: Record<string, unknown> = { ...header };
    delete outHeader.toPeerId;
    delete outHeader.to;
    outHeader.fromPeerId = client.peerId;

    const outHeaderBuf = Buffer.from(JSON.stringify(outHeader), "utf8");
    const lenBuf = Buffer.allocUnsafe(4);
    lenBuf.writeUInt32BE(outHeaderBuf.length, 0);

    const outFrame = Buffer.concat([lenBuf, outHeaderBuf, payloadSlice]);

    if (target.ws.readyState === WebSocket.OPEN) {
      target.ws.send(outFrame, { binary: true });
    }
  }

  wss.on("connection", (ws: WebSocket, req: HttpIncomingMessage) => {
    const ip = getClientIp(req);

    if (clients.size >= limits.maxWsConnections) {
      sendJson(ws, {
        type: "error",
        message: `Server connection limit reached (${limits.maxWsConnections}).`,
      });
      ws.close(1013, "Server connection limit reached");
      return;
    }

    const currentIpCount = ipConnectionCounts.get(ip) ?? 0;
    if (currentIpCount >= limits.maxWsPerIp) {
      sendJson(ws, {
        type: "error",
        message: `Too many concurrent connections from your IP (max ${limits.maxWsPerIp}).`,
      });
      ws.close(1013, "Too many connections from IP");
      return;
    }

    ipConnectionCounts.set(ip, currentIpCount + 1);
    recordWsConnection();

    const peerId = generatePeerId();
    const client: PeerClient = {
      ws,
      ip,
      peerId,
      peerName: `Peer-${peerId.slice(0, 4)}`,
      roomId: null,
      isPro: false,
      isAlive: true,
      cleanedUp: false,
    };
    clients.set(ws, client);

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("message", (data: RawData, isBinary: boolean) => {
      client.isAlive = true;
      if (isBinary) {
        handleBinaryMessage(client, data);
      } else {
        handleJsonMessage(client, rawDataToBuffer(data).toString("utf8"));
      }
    });

    ws.on("close", () => {
      cleanupClient(client);
    });

    ws.on("error", () => {
      cleanupClient(client);
    });
  });

  const heartbeat = setInterval(() => {
    for (const [ws, client] of clients.entries()) {
      if (!client.isAlive) {
        cleanupClient(client);
        ws.terminate();
        continue;
      }
      client.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  wss.on("error", () => {
    // Underlying HTTP server errors (e.g. EADDRINUSE) are handled in server/index.ts.
  });

  wss.on("close", () => {
    clearInterval(heartbeat);
  });

  return {
    wss,
    getStats: () => ({
      connections: clients.size,
      rooms: rooms.size,
      activeRelayTransfers: activeTransfers.size,
      limits: {
        maxRelayFileMb: limits.maxRelayFileMb,
        maxWsConnections: limits.maxWsConnections,
        maxWsPerIp: limits.maxWsPerIp,
        maxRoomPeers: limits.maxRoomPeers,
        maxWsPayloadMb: limits.maxWsPayloadMb,
      },
    }),
  };
}
