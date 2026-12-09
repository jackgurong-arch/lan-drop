import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileMetadata,
  PeerInfo,
  ServerMessage,
  TransferItem,
  TransportMode,
} from '../types';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  formatBytes,
  generateDeviceName,
  generateRoomCode,
} from '../utils/format';

const CHUNK_SIZE = 64 * 1024; // 64KB
const ICE_TIMEOUT_MS = 6000;
const DEFAULT_MAX_RELAY_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
const STUN_SERVERS: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

interface ActiveReceiveBuffer {
  meta: FileMetadata;
  peerId: string;
  chunks: Uint8Array[];
  receivedBytes: number;
  startTime: number;
  lastUpdate: number;
  transportUsed: 'p2p' | 'relay';
}

export function useLanDrop() {
  const initialRoom = (() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room')?.trim().toUpperCase().slice(0, 6);
    return r && r.length > 0 ? r : generateRoomCode();
  })();

  const [roomId, setRoomId] = useState<string>(initialRoom);
  const [peerName, setPeerName] = useState<string>(() => generateDeviceName());
  const [myPeerId, setMyPeerId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode>('disconnected');
  const [forceRelay, setForceRelay] = useState<boolean>(false);
  const [autoAccept, setAutoAccept] = useState<boolean>(false);
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [maxRelayFileBytes, setMaxRelayFileBytes] = useState<number>(DEFAULT_MAX_RELAY_FILE_BYTES);
  const [proMaxRelayFileBytes, setProMaxRelayFileBytes] = useState<number>(500 * 1024 * 1024);
  const [proCode, setProCode] = useState<string>(() => {
    try {
      return localStorage.getItem('lan_drop_pro_code') || '';
    } catch {
      return '';
    }
  });
  const [isPro, setIsPro] = useState<boolean>(false);
  const [paymentUrl, setPaymentUrl] = useState<string>('');
  const [proPriceText, setProPriceText] = useState<string>('¥19 / 月');
  const [proEnabled, setProEnabled] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const iceTimerRef = useRef<number | null>(null);
  const myPeerIdRef = useRef<string | null>(null);
  const selectedPeerIdRef = useRef<string | null>(null);
  const forceRelayRef = useRef<boolean>(false);
  const autoAcceptRef = useRef<boolean>(false);
  const transportModeRef = useRef<TransportMode>('disconnected');
  const peersRef = useRef<PeerInfo[]>([]);
  const pendingFilesRef = useRef<Map<string, File>>(new Map());
  const receiveBuffersRef = useRef<Map<string, ActiveReceiveBuffer>>(new Map());

  useEffect(() => {
    myPeerIdRef.current = myPeerId;
  }, [myPeerId]);

  useEffect(() => {
    selectedPeerIdRef.current = selectedPeerId;
  }, [selectedPeerId]);

  useEffect(() => {
    forceRelayRef.current = forceRelay;
    if (forceRelay && selectedPeerIdRef.current) {
      setTransportMode('relay');
      transportModeRef.current = 'relay';
    }
  }, [forceRelay]);

  useEffect(() => {
    autoAcceptRef.current = autoAccept;
  }, [autoAccept]);

  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);

  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            maxRelayFileBytes?: unknown;
            proMaxRelayFileBytes?: unknown;
            paymentUrl?: unknown;
            proPriceText?: unknown;
            proEnabled?: unknown;
          } | null
        ) => {
          if (cancelled || !data) return;
          if (typeof data.maxRelayFileBytes === 'number') {
            setMaxRelayFileBytes(data.maxRelayFileBytes);
          }
          if (typeof data.proMaxRelayFileBytes === 'number') {
            setProMaxRelayFileBytes(data.proMaxRelayFileBytes);
          }
          if (typeof data.paymentUrl === 'string') {
            setPaymentUrl(data.paymentUrl);
          }
          if (typeof data.proPriceText === 'string' && data.proPriceText.length > 0) {
            setProPriceText(data.proPriceText);
          }
          if (typeof data.proEnabled === 'boolean') {
            setProEnabled(data.proEnabled);
          }
        }
      )
      .catch(() => {
        // Ignore config fetch failure and keep default 100 MB limit
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sendWs = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const updateTransfer = useCallback(
    (transferId: string, updater: (prev: TransferItem) => TransferItem) => {
      setTransfers((prev) =>
        prev.map((item) => (item.transferId === transferId ? updater(item) : item))
      );
    },
    []
  );

  const cleanupPeerConnection = useCallback(() => {
    if (iceTimerRef.current !== null) {
      window.clearTimeout(iceTimerRef.current);
      iceTimerRef.current = null;
    }
    if (dcRef.current) {
      dcRef.current.onopen = null;
      dcRef.current.onclose = null;
      dcRef.current.onmessage = null;
      dcRef.current.close();
      dcRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.ondatachannel = null;
      pcRef.current.close();
      pcRef.current = null;
    }
  }, []);

  const detectIceType = useCallback(async (pc: RTCPeerConnection) => {
    if (forceRelayRef.current) {
      setTransportMode('relay');
      return;
    }
    try {
      const stats = await pc.getStats();
      let localCandidateId: string | null = null;
      stats.forEach((report) => {
        if (
          report.type === 'candidate-pair' &&
          (report.state === 'succeeded' || report.nominated)
        ) {
          localCandidateId = report.localCandidateId;
        }
      });
      if (localCandidateId) {
        const local = stats.get(localCandidateId) as { candidateType?: string } | undefined;
        const cType = local?.candidateType;
        if (cType === 'host') {
          setTransportMode('p2p-host');
          return;
        }
        if (cType === 'srflx' || cType === 'prflx') {
          setTransportMode('p2p-srflx');
          return;
        }
        if (cType === 'relay') {
          setTransportMode('relay');
          return;
        }
      }
      setTransportMode('p2p-host');
    } catch {
      setTransportMode('p2p-host');
    }
  }, []);

  const finalizeReceive = useCallback(
    (transferId: string) => {
      const buf = receiveBuffersRef.current.get(transferId);
      if (!buf) return;
      receiveBuffersRef.current.delete(transferId);

      const blob = new Blob(buf.chunks as BlobPart[], {
        type: buf.meta.mimeType || 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);

      updateTransfer(transferId, (item) => ({
        ...item,
        transferredBytes: buf.meta.size,
        status: 'completed',
        speedBps: 0,
        etaSeconds: 0,
        downloadUrl: url,
      }));

      // Trigger automatic download
      const a = document.createElement('a');
      a.href = url;
      a.download = buf.meta.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    },
    [updateTransfer]
  );

  const handleIncomingChunk = useCallback(
    (transferId: string, chunkBytes: Uint8Array, transportUsed: 'p2p' | 'relay') => {
      const buf = receiveBuffersRef.current.get(transferId);
      if (!buf) return;

      buf.chunks.push(chunkBytes);
      buf.receivedBytes += chunkBytes.byteLength;
      buf.transportUsed = transportUsed;

      const now = performance.now();
      if (now - buf.lastUpdate >= 120 || buf.receivedBytes >= buf.meta.size) {
        buf.lastUpdate = now;
        const elapsedSec = Math.max(0.05, (now - buf.startTime) / 1000);
        const speedBps = buf.receivedBytes / elapsedSec;
        const remainingBytes = Math.max(0, buf.meta.size - buf.receivedBytes);
        const etaSeconds = speedBps > 0 ? remainingBytes / speedBps : null;

        updateTransfer(transferId, (item) => ({
          ...item,
          transferredBytes: buf.receivedBytes,
          speedBps,
          etaSeconds,
          transportUsed,
        }));
      }
    },
    [updateTransfer]
  );

  // Active P2P transfer ID being streamed over DataChannel
  const activeP2pReceiveIdRef = useRef<string | null>(null);

  const setupDataChannel = useCallback(
    (dc: RTCDataChannel, pc: RTCPeerConnection) => {
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = 256 * 1024;
      dcRef.current = dc;

      dc.onopen = () => {
        if (iceTimerRef.current !== null) {
          window.clearTimeout(iceTimerRef.current);
          iceTimerRef.current = null;
        }
        void detectIceType(pc);
      };

      dc.onclose = () => {
        if (selectedPeerIdRef.current) {
          setTransportMode('relay');
        }
      };

      dc.onmessage = (event) => {
        if (typeof event.data === 'string') {
          try {
            const msg = JSON.parse(event.data) as
              | { type: 'p2p-meta'; transferId: string; name: string; size: number; mimeType: string }
              | { type: 'p2p-complete'; transferId: string };
            if (msg.type === 'p2p-meta') {
              activeP2pReceiveIdRef.current = msg.transferId;
              const existing = receiveBuffersRef.current.get(msg.transferId);
              if (!existing) {
                receiveBuffersRef.current.set(msg.transferId, {
                  meta: {
                    transferId: msg.transferId,
                    name: msg.name,
                    size: msg.size,
                    mimeType: msg.mimeType,
                  },
                  peerId: selectedPeerIdRef.current || '',
                  chunks: [],
                  receivedBytes: 0,
                  startTime: performance.now(),
                  lastUpdate: performance.now(),
                  transportUsed: 'p2p',
                });
              } else {
                existing.startTime = performance.now();
                existing.transportUsed = 'p2p';
              }
            } else if (msg.type === 'p2p-complete') {
              if (activeP2pReceiveIdRef.current === msg.transferId) {
                activeP2pReceiveIdRef.current = null;
              }
              finalizeReceive(msg.transferId);
            }
          } catch {
            // ignore malformed control message
          }
        } else if (event.data instanceof ArrayBuffer) {
          const transferId = activeP2pReceiveIdRef.current;
          if (transferId) {
            handleIncomingChunk(transferId, new Uint8Array(event.data), 'p2p');
          }
        }
      };
    },
    [detectIceType, finalizeReceive, handleIncomingChunk]
  );

  const createPeerConnection = useCallback(
    (targetPeerId: string, isInitiator: boolean) => {
      cleanupPeerConnection();

      if (forceRelayRef.current) {
        setTransportMode('relay');
        return null;
      }

      setTransportMode('connecting');
      const pc = new RTCPeerConnection(STUN_SERVERS);
      pcRef.current = pc;

      iceTimerRef.current = window.setTimeout(() => {
        if (
          dcRef.current?.readyState !== 'open' &&
          selectedPeerIdRef.current === targetPeerId
        ) {
          setTransportMode('relay');
        }
      }, ICE_TIMEOUT_MS);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'ice-candidate',
            toPeerId: targetPeerId,
            data: event.candidate,
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          if (iceTimerRef.current !== null) {
            window.clearTimeout(iceTimerRef.current);
            iceTimerRef.current = null;
          }
          if (dcRef.current?.readyState === 'open') {
            void detectIceType(pc);
          }
        } else if (state === 'failed' || state === 'disconnected') {
          setTransportMode('relay');
        }
      };

      if (isInitiator) {
        const dc = pc.createDataChannel('lan-drop', { ordered: true });
        setupDataChannel(dc, pc);
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            if (pc.localDescription) {
              sendWs({
                type: 'offer',
                toPeerId: targetPeerId,
                data: pc.localDescription,
              });
            }
          })
          .catch(() => {
            setTransportMode('relay');
          });
      } else {
        pc.ondatachannel = (event) => {
          setupDataChannel(event.channel, pc);
        };
      }

      return pc;
    },
    [cleanupPeerConnection, detectIceType, sendWs, setupDataChannel]
  );

  const sendFilePayload = useCallback(
    async (transferId: string, targetPeerId: string, file: File) => {
      const canUseP2p =
        !forceRelayRef.current &&
        transportModeRef.current !== 'relay' &&
        dcRef.current?.readyState === 'open';

      const useTransport: 'p2p' | 'relay' = canUseP2p ? 'p2p' : 'relay';
      const startTime = performance.now();
      let lastUpdate = startTime;

      updateTransfer(transferId, (item) => ({
        ...item,
        status: 'transferring',
        transportUsed: useTransport,
      }));

      try {
        if (useTransport === 'p2p' && dcRef.current) {
          const dc = dcRef.current;
          dc.send(
            JSON.stringify({
              type: 'p2p-meta',
              transferId,
              name: file.name,
              size: file.size,
              mimeType: file.type || 'application/octet-stream',
            })
          );

          let offset = 0;
          while (offset < file.size) {
            if (dc.readyState !== 'open') {
              throw new Error('DataChannel 已断开');
            }
            if (dc.bufferedAmount > 1024 * 1024) {
              await new Promise<void>((resolve) => {
                const onLow = () => {
                  dc.removeEventListener('bufferedamountlow', onLow);
                  resolve();
                };
                dc.addEventListener('bufferedamountlow', onLow);
              });
            }

            const slice = file.slice(offset, offset + CHUNK_SIZE);
            const buffer = await slice.arrayBuffer();
            dc.send(buffer);
            offset += buffer.byteLength;

            const now = performance.now();
            if (now - lastUpdate >= 120 || offset >= file.size) {
              lastUpdate = now;
              const elapsedSec = Math.max(0.05, (now - startTime) / 1000);
              const speedBps = offset / elapsedSec;
              const etaSeconds = speedBps > 0 ? (file.size - offset) / speedBps : null;
              updateTransfer(transferId, (item) => ({
                ...item,
                transferredBytes: offset,
                speedBps,
                etaSeconds,
              }));
            }
          }

          dc.send(JSON.stringify({ type: 'p2p-complete', transferId }));
        } else {
          // WebSocket Relay fallback
          sendWs({
            type: 'relay-meta',
            toPeerId: targetPeerId,
            data: {
              transferId,
              name: file.name,
              size: file.size,
              mimeType: file.type || 'application/octet-stream',
            },
          });

          let offset = 0;
          while (offset < file.size) {
            const ws = wsRef.current;
            if (!ws || ws.readyState !== WebSocket.OPEN) {
              throw new Error('WebSocket 连接已断开');
            }
            if (ws.bufferedAmount > 1024 * 1024) {
              await new Promise((r) => setTimeout(r, 30));
              continue;
            }

            const slice = file.slice(offset, offset + CHUNK_SIZE);
            const buffer = await slice.arrayBuffer();
            sendWs({
              type: 'relay-chunk',
              toPeerId: targetPeerId,
              transferId,
              offset,
              data: arrayBufferToBase64(buffer),
            });
            offset += buffer.byteLength;

            const now = performance.now();
            if (now - lastUpdate >= 120 || offset >= file.size) {
              lastUpdate = now;
              const elapsedSec = Math.max(0.05, (now - startTime) / 1000);
              const speedBps = offset / elapsedSec;
              const etaSeconds = speedBps > 0 ? (file.size - offset) / speedBps : null;
              updateTransfer(transferId, (item) => ({
                ...item,
                transferredBytes: offset,
                speedBps,
                etaSeconds,
              }));
            }
            // Yield briefly so UI remains responsive during WS relay
            await new Promise((r) => setTimeout(r, 0));
          }

          sendWs({
            type: 'relay-complete',
            toPeerId: targetPeerId,
            data: { transferId },
          });
        }

        updateTransfer(transferId, (item) => ({
          ...item,
          transferredBytes: file.size,
          status: 'completed',
          speedBps: 0,
          etaSeconds: 0,
        }));
      } catch (err) {
        updateTransfer(transferId, (item) => ({
          ...item,
          status: 'failed',
          error: err instanceof Error ? err.message : '未知错误',
        }));
      } finally {
        pendingFilesRef.current.delete(transferId);
      }
    },
    [sendWs, updateTransfer]
  );

  // Connect WebSocket whenever roomId or peerName changes
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'join', roomId, peerName, proCode: proCode || undefined }));
    };

    ws.onclose = () => {
      setWsConnected(false);
      setTransportMode('disconnected');
      cleanupPeerConnection();
    };

    ws.onmessage = async (event) => {
      if (typeof event.data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'joined': {
          setMyPeerId(msg.peerId);
          myPeerIdRef.current = msg.peerId;
          setIsPro(Boolean(msg.isPro));
          if (typeof msg.maxRelayFileBytes === 'number') {
            setMaxRelayFileBytes(msg.maxRelayFileBytes);
          }
          setPeers(msg.peers);
          if (msg.peers.length > 0) {
            const firstPeer = msg.peers[0];
            setSelectedPeerId(firstPeer.peerId);
            selectedPeerIdRef.current = firstPeer.peerId;
            if (!forceRelayRef.current && msg.peerId < firstPeer.peerId) {
              createPeerConnection(firstPeer.peerId, true);
            } else if (forceRelayRef.current) {
              setTransportMode('relay');
            } else {
              setTransportMode('connecting');
            }
          } else {
            setSelectedPeerId(null);
            setTransportMode('disconnected');
          }
          break;
        }

        case 'peer-joined': {
          const newPeer: PeerInfo = { peerId: msg.peerId, peerName: msg.peerName };
          setPeers((prev) =>
            prev.some((p) => p.peerId === newPeer.peerId) ? prev : [...prev, newPeer]
          );
          if (!selectedPeerIdRef.current) {
            setSelectedPeerId(newPeer.peerId);
            selectedPeerIdRef.current = newPeer.peerId;
            if (
              !forceRelayRef.current &&
              myPeerIdRef.current &&
              myPeerIdRef.current < newPeer.peerId
            ) {
              createPeerConnection(newPeer.peerId, true);
            } else if (forceRelayRef.current) {
              setTransportMode('relay');
            } else {
              setTransportMode('connecting');
            }
          }
          break;
        }

        case 'peer-left': {
          setPeers((prev) => prev.filter((p) => p.peerId !== msg.peerId));
          if (selectedPeerIdRef.current === msg.peerId) {
            cleanupPeerConnection();
            setSelectedPeerId(null);
            setTransportMode('disconnected');
          }
          break;
        }

        case 'offer': {
          if (forceRelayRef.current) break;
          setSelectedPeerId(msg.fromPeerId);
          selectedPeerIdRef.current = msg.fromPeerId;
          const pc = createPeerConnection(msg.fromPeerId, false);
          if (!pc) break;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              sendWs({
                type: 'answer',
                toPeerId: msg.fromPeerId,
                data: pc.localDescription,
              });
            }
          } catch {
            setTransportMode('relay');
          }
          break;
        }

        case 'answer': {
          const pc = pcRef.current;
          if (pc && pc.signalingState !== 'stable') {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.data as RTCSessionDescriptionInit));
            } catch {
              setTransportMode('relay');
            }
          }
          break;
        }

        case 'ice-candidate': {
          const pc = pcRef.current;
          if (pc && msg.data) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.data as RTCIceCandidateInit));
            } catch {
              // ignore late ICE candidate
            }
          }
          break;
        }

        case 'file-request': {
          const meta = msg.data;
          const sender =
            peersRef.current.find((p) => p.peerId === msg.fromPeerId)?.peerName || '未知设备';
          const auto = autoAcceptRef.current;

          const newItem: TransferItem = {
            transferId: meta.transferId,
            peerId: msg.fromPeerId,
            peerName: sender,
            direction: 'receive',
            name: meta.name,
            size: meta.size,
            mimeType: meta.mimeType,
            transferredBytes: 0,
            status: auto ? 'transferring' : 'pending-accept',
            speedBps: 0,
            etaSeconds: null,
            transportUsed:
              !forceRelayRef.current && dcRef.current?.readyState === 'open' ? 'p2p' : 'relay',
          };

          setTransfers((prev) => [newItem, ...prev]);

          if (auto) {
            receiveBuffersRef.current.set(meta.transferId, {
              meta,
              peerId: msg.fromPeerId,
              chunks: [],
              receivedBytes: 0,
              startTime: performance.now(),
              lastUpdate: performance.now(),
              transportUsed: newItem.transportUsed,
            });
            sendWs({
              type: 'file-accept',
              toPeerId: msg.fromPeerId,
              data: { transferId: meta.transferId },
            });
          }
          break;
        }

        case 'file-accept': {
          const { transferId } = msg.data;
          const file = pendingFilesRef.current.get(transferId);
          if (file) {
            void sendFilePayload(transferId, msg.fromPeerId, file);
          }
          break;
        }

        case 'file-reject': {
          const { transferId } = msg.data;
          pendingFilesRef.current.delete(transferId);
          updateTransfer(transferId, (item) => ({
            ...item,
            status: 'rejected',
          }));
          break;
        }

        case 'relay-meta': {
          const meta = msg.data;
          const existing = receiveBuffersRef.current.get(meta.transferId);
          if (!existing) {
            receiveBuffersRef.current.set(meta.transferId, {
              meta,
              peerId: msg.fromPeerId,
              chunks: [],
              receivedBytes: 0,
              startTime: performance.now(),
              lastUpdate: performance.now(),
              transportUsed: 'relay',
            });
          } else {
            existing.startTime = performance.now();
            existing.transportUsed = 'relay';
          }
          break;
        }

        case 'relay-chunk': {
          const bytes = base64ToUint8Array(msg.data);
          handleIncomingChunk(msg.transferId, bytes, 'relay');
          break;
        }

        case 'relay-complete': {
          finalizeReceive(msg.data.transferId);
          break;
        }

        case 'relay-abort': {
          const { transferId } = msg.data;
          receiveBuffersRef.current.delete(transferId);
          updateTransfer(transferId, (item) => ({
            ...item,
            status: 'aborted',
          }));
          break;
        }

        case 'relay-error': {
          const { transferId, message } = msg;
          if (transferId) {
            pendingFilesRef.current.delete(transferId);
            updateTransfer(transferId, (item) => ({
              ...item,
              status: 'failed',
              error: message || '中继传输受限',
            }));
          }
          break;
        }
      }
    };

    return () => {
      cleanupPeerConnection();
      ws.close();
    };
  }, [
    roomId,
    peerName,
    cleanupPeerConnection,
    createPeerConnection,
    finalizeReceive,
    handleIncomingChunk,
    sendFilePayload,
    sendWs,
    updateTransfer,
  ]);

  const joinRoom = useCallback((nextRoom: string, nextName: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', nextRoom);
    window.history.replaceState({}, '', url.toString());
    setPeers([]);
    setSelectedPeerId(null);
    setRoomId(nextRoom);
    setPeerName(nextName);
  }, []);

  const selectPeer = useCallback(
    (targetPeerId: string) => {
      setSelectedPeerId(targetPeerId);
      selectedPeerIdRef.current = targetPeerId;
      if (forceRelayRef.current) {
        setTransportMode('relay');
      } else {
        createPeerConnection(targetPeerId, true);
      }
    },
    [createPeerConnection]
  );

  const sendFiles = useCallback(
    (files: FileList | File[]) => {
      const targetId = selectedPeerIdRef.current;
      if (!targetId) return;
      const targetName =
        peersRef.current.find((p) => p.peerId === targetId)?.peerName || '对方设备';

      Array.from(files).forEach((file) => {
        const transferId = crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

        const willUseRelay = forceRelayRef.current || dcRef.current?.readyState !== 'open';
        if (willUseRelay && maxRelayFileBytes > 0 && file.size > maxRelayFileBytes) {
          const limitText = formatBytes(maxRelayFileBytes);
          const failedItem: TransferItem = {
            transferId,
            peerId: targetId,
            peerName: targetName,
            direction: 'send',
            name: file.name,
            size: file.size,
            mimeType: file.type || 'application/octet-stream',
            transferredBytes: 0,
            status: 'failed',
            speedBps: 0,
            etaSeconds: null,
            transportUsed: 'relay',
            error: `免费中继模式单文件上限为 ${limitText}，请开启局域网 P2P 直连后再传大文件`,
          };
          setTransfers((prev) => [failedItem, ...prev]);
          return;
        }

        pendingFilesRef.current.set(transferId, file);

        const item: TransferItem = {
          transferId,
          peerId: targetId,
          peerName: targetName,
          direction: 'send',
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          transferredBytes: 0,
          status: 'pending-accept',
          speedBps: 0,
          etaSeconds: null,
          transportUsed:
            !forceRelayRef.current && dcRef.current?.readyState === 'open' ? 'p2p' : 'relay',
        };

        setTransfers((prev) => [item, ...prev]);

        sendWs({
          type: 'file-request',
          toPeerId: targetId,
          data: {
            transferId,
            name: file.name,
            size: file.size,
            mimeType: item.mimeType,
          },
        });
      });
    },
    [sendWs, maxRelayFileBytes]
  );

  const acceptTransfer = useCallback(
    (transferId: string) => {
      const item = transfers.find((t) => t.transferId === transferId);
      if (!item) return;

      receiveBuffersRef.current.set(transferId, {
        meta: {
          transferId,
          name: item.name,
          size: item.size,
          mimeType: item.mimeType,
        },
        peerId: item.peerId,
        chunks: [],
        receivedBytes: 0,
        startTime: performance.now(),
        lastUpdate: performance.now(),
        transportUsed:
          !forceRelayRef.current && dcRef.current?.readyState === 'open' ? 'p2p' : 'relay',
      });

      updateTransfer(transferId, (prev) => ({
        ...prev,
        status: 'transferring',
      }));

      sendWs({
        type: 'file-accept',
        toPeerId: item.peerId,
        data: { transferId },
      });
    },
    [sendWs, transfers, updateTransfer]
  );

  const rejectTransfer = useCallback(
    (transferId: string) => {
      const item = transfers.find((t) => t.transferId === transferId);
      if (!item) return;
      updateTransfer(transferId, (prev) => ({
        ...prev,
        status: 'rejected',
      }));
      sendWs({
        type: 'file-reject',
        toPeerId: item.peerId,
        data: { transferId },
      });
    },
    [sendWs, transfers, updateTransfer]
  );

  const clearCompleted = useCallback(() => {
    setTransfers((prev) =>
      prev.filter((t) => !['completed', 'rejected', 'failed', 'aborted'].includes(t.status))
    );
  }, []);

  const trackEvent = useCallback((event: string) => {
    fetch('/api/metrics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event }),
    }).catch(() => {});
  }, []);

  const verifyProCode = useCallback(
    async (codeInput: string): Promise<{ valid: boolean; message: string }> => {
      const trimmed = codeInput.trim();
      const res = await fetch('/api/pro/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await res.json()) as {
        valid?: boolean;
        maxRelayFileBytes?: number;
        message?: string;
      };
      if (data.valid) {
        setProCode(trimmed);
        setIsPro(true);
        if (typeof data.maxRelayFileBytes === 'number') {
          setMaxRelayFileBytes(data.maxRelayFileBytes);
        }
        try {
          localStorage.setItem('lan_drop_pro_code', trimmed);
        } catch {
          // ignore storage errors
        }
        sendWs({ type: 'join', roomId, peerName, proCode: trimmed });
      }
      return {
        valid: Boolean(data.valid),
        message: data.message || (data.valid ? 'Pro 已激活' : '激活失败'),
      };
    },
    [peerName, roomId, sendWs]
  );

  const clearProCode = useCallback(() => {
    setProCode('');
    setIsPro(false);
    try {
      localStorage.removeItem('lan_drop_pro_code');
    } catch {
      // ignore
    }
    sendWs({ type: 'join', roomId, peerName });
  }, [peerName, roomId, sendWs]);

  return {
    roomId,
    peerName,
    myPeerId,
    wsConnected,
    peers,
    selectedPeerId,
    transportMode,
    forceRelay,
    autoAccept,
    transfers,
    maxRelayFileBytes,
    proMaxRelayFileBytes,
    isPro,
    proCode,
    paymentUrl,
    proPriceText,
    proEnabled,
    setForceRelay,
    setAutoAccept,
    joinRoom,
    selectPeer,
    sendFiles,
    acceptTransfer,
    rejectTransfer,
    clearCompleted,
    verifyProCode,
    clearProCode,
    trackEvent,
  };
}
