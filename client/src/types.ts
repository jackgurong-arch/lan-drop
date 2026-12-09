export type TransportMode =
  | 'disconnected'
  | 'connecting'
  | 'p2p-host'
  | 'p2p-srflx'
  | 'relay';

export interface PeerInfo {
  peerId: string;
  peerName: string;
}

export type TransferDirection = 'send' | 'receive';

export type TransferStatus =
  | 'pending-accept'
  | 'transferring'
  | 'completed'
  | 'rejected'
  | 'failed'
  | 'aborted';

export interface FileMetadata {
  transferId: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface TransferItem {
  transferId: string;
  peerId: string;
  peerName: string;
  direction: TransferDirection;
  name: string;
  size: number;
  mimeType: string;
  transferredBytes: number;
  status: TransferStatus;
  speedBps: number;
  etaSeconds: number | null;
  transportUsed: 'p2p' | 'relay';
  downloadUrl?: string;
  error?: string;
}

export type ServerMessage =
  | {
      type: 'joined';
      peerId: string;
      roomId: string;
      isPro?: boolean;
      maxRelayFileBytes?: number;
      peers: PeerInfo[];
    }
  | {
      type: 'peer-joined';
      peerId: string;
      peerName: string;
    }
  | {
      type: 'peer-left';
      peerId: string;
    }
  | {
      type: 'offer' | 'answer' | 'ice-candidate';
      fromPeerId: string;
      data: unknown;
    }
  | {
      type: 'file-request';
      fromPeerId: string;
      data: FileMetadata;
    }
  | {
      type: 'file-accept' | 'file-reject' | 'relay-complete' | 'relay-abort';
      fromPeerId: string;
      data: { transferId: string; reason?: string };
    }
  | {
      type: 'relay-meta';
      fromPeerId: string;
      data: FileMetadata;
    }
  | {
      type: 'relay-chunk';
      fromPeerId: string;
      transferId: string;
      offset: number;
      data: string;
    }
  | {
      type: 'relay-error';
      transferId: string;
      code: string;
      message: string;
    }
  | {
      type: 'error';
      message: string;
    };
