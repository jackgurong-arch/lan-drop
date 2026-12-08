import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, RefreshCw, Users, Link2 } from 'lucide-react';
import { PeerInfo } from '../types';
import { generateRoomCode } from '../utils/format';

interface RoomPanelProps {
  roomId: string;
  peerName: string;
  myPeerId: string | null;
  wsConnected: boolean;
  peers: PeerInfo[];
  selectedPeerId: string | null;
  onSelectPeer: (peerId: string) => void;
  onJoinRoom: (roomId: string, peerName: string) => void;
}

export const RoomPanel: React.FC<RoomPanelProps> = ({
  roomId,
  peerName,
  myPeerId,
  wsConnected,
  peers,
  selectedPeerId,
  onSelectPeer,
  onJoinRoom,
}) => {
  const [inputRoom, setInputRoom] = useState(roomId);
  const [inputName, setInputName] = useState(peerName);
  const [copied, setCopied] = useState(false);

  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback
    }
  };

  const handleRegenerate = () => {
    const nextCode = generateRoomCode();
    setInputRoom(nextCode);
    onJoinRoom(nextCode, inputName.trim() || peerName);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputRoom.trim().toUpperCase().slice(0, 6);
    if (cleaned.length > 0) {
      setInputRoom(cleaned);
      onJoinRoom(cleaned, inputName.trim() || peerName);
    }
  };

  return (
    <div className="card">
      <div className="card-title">
        <div className="card-title-left">
          <Link2 size={18} color="#3b82f6" />
          <span>房间配对</span>
        </div>
        <span
          style={{
            fontSize: '0.75rem',
            color: wsConnected ? '#6ee7b7' : '#fca5a5',
          }}
        >
          {wsConnected ? '信令已连接' : '信令连接中...'}
        </span>
      </div>

      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: 10 }}>
          <label
            style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 4 }}
          >
            本机名称
          </label>
          <input
            className="input"
            value={inputName}
            onChange={(e) => setInputName(e.target.value)}
            placeholder="例如：MacBook"
            maxLength={24}
          />
        </div>

        <label
          style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 4 }}
        >
          6 位房间号
        </label>
        <div className="room-code-row">
          <input
            className="input room-code-input"
            value={inputRoom}
            onChange={(e) => setInputRoom(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="6位房间号"
            maxLength={6}
          />
          <button
            type="button"
            className="btn"
            onClick={handleRegenerate}
            title="生成新房间号"
          >
            <RefreshCw size={16} />
          </button>
          <button type="submit" className="btn btn-primary">
            加入
          </button>
        </div>
      </form>

      <div className="qr-wrapper" aria-label={`房间 ${roomId} 二维码`}>
        <div className="qr-box">
          <QRCodeSVG
            value={shareUrl}
            size={160}
            level="M"
            marginSize={3}
            bgColor="#ffffff"
            fgColor="#000000"
            style={{
              display: 'block',
              width: '160px',
              height: '160px',
              maxWidth: '100%',
              flexShrink: 0,
            }}
          />
        </div>
        <span className="qr-caption">手机/另一台电脑扫码或打开链接加入 {roomId}</span>
      </div>

      <button
        type="button"
        className="btn"
        style={{ width: '100%' }}
        onClick={handleCopyUrl}
      >
        {copied ? <Check size={16} color="#10b981" /> : <Copy size={16} />}
        <span>{copied ? '已复制分享链接' : '复制分享链接 (?room=' + roomId + ')'}</span>
      </button>

      <div style={{ marginTop: 18 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.85rem',
            fontWeight: 600,
            color: 'var(--text-muted)',
          }}
        >
          <Users size={15} />
          <span>在线设备 ({peers.length})</span>
        </div>

        <div className="peer-list">
          {peers.length === 0 ? (
            <div className="empty-state" style={{ padding: '14px 8px' }}>
              等待其他设备加入房间 {roomId}...
            </div>
          ) : (
            peers.map((peer) => (
              <button
                key={peer.peerId}
                type="button"
                className={`peer-item ${selectedPeerId === peer.peerId ? 'active' : ''}`}
                style={{ cursor: 'pointer', color: 'inherit', width: '100%', textAlign: 'left' }}
                onClick={() => onSelectPeer(peer.peerId)}
              >
                <span>
                  <span className="status-dot" />
                  {peer.peerName}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {selectedPeerId === peer.peerId ? '当前目标' : '点击选择'}
                </span>
              </button>
            ))
          )}
        </div>
        {myPeerId && (
          <div style={{ marginTop: 8, fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            本机 ID: {myPeerId.slice(0, 8)}
          </div>
        )}
      </div>
    </div>
  );
};
