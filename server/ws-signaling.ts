import crypto from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";

export interface PeerInfo {
  peerId: string;
  peerName: string;
}

interface PeerClient extends PeerInfo {
  ws: WebSocket;
  roomId: string | null;
  isAlive: boolean;
}

interface IncomingMessage {
  type?: unknown;
  roomId?: unknown;
  peerName?: unknown;
  toPeerId?: unknown;
  to?: unknown;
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
const MAX_WS_PAYLOAD_BYTES = 16 * 1024 * 1024;
const DEFAULT_MAX_RELAY_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
const DEFAULT_MAX_CONCURRENT_RELAYS = 3;

export function getRelayLimits(): {
  maxRelayFileBytes: number;
  maxConcurrentRelays: number;
} {
  const rawMaxBytes = Number(process.env.MAX_RELAY_FILE_BYTES);
  const maxRelayFileBytes =
    Number.isFinite(rawMaxBytes) && rawMaxBytes >= 0
      ? rawMaxBytes
      : DEFAULT_MAX_RELAY_FILE_BYTES;

  const rawMaxConcurrent = Number(process.env.MAX_CONCURRENT_RELAYS);
  const maxConcurrentRelays =
    Number.isFinite(rawMaxConcurrent) && rawMaxConcurrent >= 1
      ? Math.floor(rawMaxConcurrent)
      : DEFAULT_MAX_CONCURRENT_RELAYS;

  return { maxRelayFileBytes, maxConcurrentRelays };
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

export function attachSignalingServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  // roomId -> (peerId -> PeerClient)
  const rooms = new Map<string, Map<string, PeerClient>>();
  const clients = new Map<WebSocket, PeerClient>();
  // transferId -> { senderPeerId, targetPeerId, forwardedBytes }
  const activeRelays = new Map<
    string,
    { senderPeerId: string; targetPeerId: string; forwardedBytes: number }
  >();
  const { maxRelayFileBytes, maxConcurrentRelays } = getRelayLimits();

  function cleanupPeerRelays(peerId: string): void {
    for (const [transferId, relay] of activeRelays.entries()) {
      if (relay.senderPeerId === peerId || relay.targetPeerId === peerId) {
        activeRelays.delete(transferId);
      }
    }
  }

  function countSenderRelays(peerId: string): number {
    let count = 0;
    for (const relay of activeRelays.values()) {
      if (relay.senderPeerId === peerId) count++;
    }
    return count;
  }

  function leaveCurrentRoom(client: PeerClient): void {
    cleanupPeerRelays(client.peerId);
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

    client.peerName = normalizePeerName(msg.peerName, client.peerId);
    client.roomId = roomId;

    let room = rooms.get(roomId);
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

    sendJson(client.ws, {
      type: "joined",
      peerId: client.peerId,
      roomId,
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

      if (msgType === "relay-meta") {
        const meta = (msg.data && typeof msg.data === "object" ? msg.data : {}) as {
          transferId?: unknown;
          size?: unknown;
        };
        const transferId = typeof meta.transferId === "string" ? meta.transferId : "";
        const declaredSize = typeof meta.size === "number" ? meta.size : 0;

        if (maxRelayFileBytes > 0 && declaredSize > maxRelayFileBytes) {
          const limitMb = Math.round(maxRelayFileBytes / (1024 * 1024));
          sendJson(client.ws, {
            type: "relay-error",
            transferId,
            code: "RELAY_SIZE_LIMIT",
            message: `免费中继模式单文件上限为 ${limitMb} MB，请开启局域网 P2P 直连传输大文件`,
          });
          return;
        }

        if (transferId && !activeRelays.has(transferId)) {
          if (countSenderRelays(client.peerId) >= maxConcurrentRelays) {
            sendJson(client.ws, {
              type: "relay-error",
              transferId,
              code: "RELAY_CONCURRENCY_LIMIT",
              message: `同时最多允许 ${maxConcurrentRelays} 个中继传输任务，请等待当前任务完成`,
            });
            return;
          }
          activeRelays.set(transferId, {
            senderPeerId: client.peerId,
            targetPeerId: target.peerId,
            forwardedBytes: 0,
          });
        }
      } else if (msgType === "relay-chunk") {
        const transferId = typeof msg.transferId === "string" ? msg.transferId : "";
        const chunkData = typeof msg.data === "string" ? msg.data : "";
        const approxBytes = Math.floor((chunkData.length * 3) / 4);
        const relay = transferId ? activeRelays.get(transferId) : undefined;

        if (relay) {
          relay.forwardedBytes += approxBytes;
          if (maxRelayFileBytes > 0 && relay.forwardedBytes > maxRelayFileBytes) {
            activeRelays.delete(transferId);
            const limitMb = Math.round(maxRelayFileBytes / (1024 * 1024));
            sendJson(client.ws, {
              type: "relay-error",
              transferId,
              code: "RELAY_SIZE_LIMIT",
              message: `中继传输已超出 ${limitMb} MB 上限，已自动中止`,
            });
            sendJson(target.ws, {
              type: "relay-abort",
              fromPeerId: client.peerId,
              data: { transferId, reason: "RELAY_SIZE_LIMIT" },
            });
            return;
          }
        }
      } else if (msgType === "relay-complete" || msgType === "relay-abort") {
        const payload = (msg.data && typeof msg.data === "object" ? msg.data : {}) as {
          transferId?: unknown;
        };
        if (typeof payload.transferId === "string") {
          activeRelays.delete(payload.transferId);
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

    const outHeader: Record<string, unknown> = { ...header };
    delete outHeader.toPeerId;
    delete outHeader.to;
    outHeader.fromPeerId = client.peerId;

    const outHeaderBuf = Buffer.from(JSON.stringify(outHeader), "utf8");
    const lenBuf = Buffer.allocUnsafe(4);
    lenBuf.writeUInt32BE(outHeaderBuf.length, 0);

    const payloadSlice = buf.subarray(4 + headerLen);
    const outFrame = Buffer.concat([lenBuf, outHeaderBuf, payloadSlice]);

    if (target.ws.readyState === WebSocket.OPEN) {
      target.ws.send(outFrame, { binary: true });
    }
  }

  wss.on("connection", (ws: WebSocket) => {
    const peerId = generatePeerId();
    const client: PeerClient = {
      ws,
      peerId,
      peerName: `Peer-${peerId.slice(0, 4)}`,
      roomId: null,
      isAlive: true,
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
      clients.delete(ws);
      leaveCurrentRoom(client);
    });

    ws.on("error", () => {
      clients.delete(ws);
      leaveCurrentRoom(client);
    });
  });

  const heartbeat = setInterval(() => {
    for (const [ws, client] of clients.entries()) {
      if (!client.isAlive) {
        clients.delete(ws);
        leaveCurrentRoom(client);
        ws.terminate();
        continue;
      }
      client.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on("error", () => {
    // Underlying HTTP server errors (e.g. EADDRINUSE) are handled in server/index.ts.
  });

  wss.on("close", () => {
    clearInterval(heartbeat);
  });

  return wss;
}
