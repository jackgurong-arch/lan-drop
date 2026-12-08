import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  File as FileIcon,
  Check,
  X,
  Download,
  Send,
  Trash2,
} from 'lucide-react';
import { PeerInfo, TransferItem } from '../types';
import { formatBytes, formatEta, formatSpeed } from '../utils/format';

interface FileTransferPanelProps {
  selectedPeer: PeerInfo | null;
  transfers: TransferItem[];
  autoAccept: boolean;
  maxRelayFileBytes: number;
  onToggleAutoAccept: (checked: boolean) => void;
  onSendFiles: (files: FileList | File[]) => void;
  onAcceptTransfer: (transferId: string) => void;
  onRejectTransfer: (transferId: string) => void;
  onClearCompleted: () => void;
}

export const FileTransferPanel: React.FC<FileTransferPanelProps> = ({
  selectedPeer,
  transfers,
  autoAccept,
  maxRelayFileBytes,
  onToggleAutoAccept,
  onSendFiles,
  onAcceptTransfer,
  onRejectTransfer,
  onClearCompleted,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!selectedPeer) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onSendFiles(e.dataTransfer.files);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onSendFiles(e.target.files);
      e.target.value = '';
    }
  };

  const hasFinished = transfers.some((t) =>
    ['completed', 'rejected', 'failed', 'aborted'].includes(t.status)
  );

  return (
    <div className="card">
      <div className="card-title">
        <div className="card-title-left">
          <Send size={18} color="#3b82f6" />
          <span>
            文件传输 {selectedPeer ? `→ ${selectedPeer.peerName}` : ''}
          </span>
        </div>

        <label className="toggle-row" style={{ cursor: 'pointer', fontSize: '0.82rem' }}>
          <span>自动接收文件</span>
          <span className="switch">
            <input
              type="checkbox"
              checked={autoAccept}
              onChange={(e) => onToggleAutoAccept(e.target.checked)}
            />
            <span className="slider" />
          </span>
        </label>
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''} ${
          !selectedPeer ? 'dropzone-disabled' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (selectedPeer) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => {
          if (selectedPeer) fileInputRef.current?.click();
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <UploadCloud
          size={36}
          color={selectedPeer ? '#3b82f6' : '#64748b'}
          style={{ marginBottom: 10 }}
        />
        <div style={{ fontWeight: 600, fontSize: '0.98rem' }}>
          {selectedPeer
            ? '拖拽文件到此处，或点击选择文件（支持多文件队列）'
            : '请先在左侧等待或选择一台在线设备'}
        </div>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 6 }}>
          {selectedPeer
            ? `将发送给：${selectedPeer.peerName}（自动优先 P2P 直连，受限时无缝切换中继）`
            : '另一台设备加入同一房间后即可开始传输'}
        </div>
        <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: 4 }}>
          {maxRelayFileBytes > 0
            ? `P2P 局域网直连不限大小 · 免费中继模式单文件上限 ${formatBytes(maxRelayFileBytes)}`
            : 'P2P 局域网直连与中继模式均不限文件大小'}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 20,
        }}
      >
        <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-muted)' }}>
          传输队列 ({transfers.length})
        </span>
        {hasFinished && (
          <button type="button" className="btn btn-sm" onClick={onClearCompleted}>
            <Trash2 size={13} />
            <span>清理已完成</span>
          </button>
        )}
      </div>

      <div className="transfer-list">
        {transfers.length === 0 ? (
          <div className="empty-state">暂无传输记录</div>
        ) : (
          transfers.map((item) => {
            const percent =
              item.size > 0
                ? Math.min(100, Math.round((item.transferredBytes / item.size) * 100))
                : item.status === 'completed'
                ? 100
                : 0;

            return (
              <div key={item.transferId} className="transfer-item">
                <div className="transfer-top">
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <FileIcon size={20} color="#93c5fd" style={{ marginTop: 2, flexShrink: 0 }} />
                    <div>
                      <div className="transfer-name">{item.name}</div>
                      <div className="transfer-meta">
                        {item.direction === 'send' ? '发送至' : '来自'} {item.peerName} ·{' '}
                        {formatBytes(item.size)} ·{' '}
                        {item.transportUsed === 'p2p' ? 'P2P 直连' : 'WS 中继'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    {item.status === 'pending-accept' && item.direction === 'receive' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-success"
                          onClick={() => onAcceptTransfer(item.transferId)}
                        >
                          <Check size={14} />
                          <span>接收</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => onRejectTransfer(item.transferId)}
                        >
                          <X size={14} />
                          <span>拒绝</span>
                        </button>
                      </>
                    )}

                    {item.status === 'completed' &&
                      item.direction === 'receive' &&
                      item.downloadUrl && (
                        <a
                          href={item.downloadUrl}
                          download={item.name}
                          className="btn btn-sm btn-primary"
                          style={{ textDecoration: 'none' }}
                        >
                          <Download size={14} />
                          <span>保存文件</span>
                        </a>
                      )}
                  </div>
                </div>

                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${percent}%` }} />
                </div>

                <div className="transfer-stats">
                  <span>
                    {item.status === 'pending-accept' &&
                      (item.direction === 'send' ? '等待对方确认...' : '等待您确认接收...')}
                    {item.status === 'transferring' &&
                      `${percent}% (${formatBytes(item.transferredBytes)} / ${formatBytes(
                        item.size
                      )})`}
                    {item.status === 'completed' && '传输完成 (100%)'}
                    {item.status === 'rejected' && '已拒绝'}
                    {item.status === 'failed' && `传输失败${item.error ? `: ${item.error}` : ''}`}
                    {item.status === 'aborted' && '传输已中止'}
                  </span>

                  <span>
                    {item.status === 'transferring' &&
                      `${formatSpeed(item.speedBps)} · 剩余 ${formatEta(item.etaSeconds)}`}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
