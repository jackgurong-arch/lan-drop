import React from 'react';
import { Wifi, Globe, Server, Loader2, WifiOff } from 'lucide-react';
import { TransportMode } from '../types';

interface TransportBadgeProps {
  mode: TransportMode;
  forceRelay: boolean;
  onToggleForceRelay: (checked: boolean) => void;
}

const MODE_CONFIG: Record<
  TransportMode,
  { label: string; className: string; icon: React.ReactNode; hint: string }
> = {
  'p2p-host': {
    label: '局域网 P2P 直连',
    className: 'badge-host',
    icon: <Wifi size={14} />,
    hint: 'ICE Host 候选已连通，极速局域网点对点直传',
  },
  'p2p-srflx': {
    label: 'STUN 穿透直连',
    className: 'badge-srflx',
    icon: <Globe size={14} />,
    hint: 'WebRTC NAT 穿透已连通，点对点直传',
  },
  relay: {
    label: '代理中继模式 (WS Relay)',
    className: 'badge-relay',
    icon: <Server size={14} />,
    hint: 'P2P 受限或已开启强制中继，正通过 WebSocket 安全中继传输',
  },
  connecting: {
    label: '正在建立 P2P 连接...',
    className: 'badge-connecting',
    icon: <Loader2 size={14} className="spin" />,
    hint: '正在交换 ICE 候选地址（6秒未连通将自动切换中继模式）',
  },
  disconnected: {
    label: '未连接对方设备',
    className: 'badge-disconnected',
    icon: <WifiOff size={14} />,
    hint: '请先加入房间并等待另一台设备加入',
  },
};

export const TransportBadge: React.FC<TransportBadgeProps> = ({
  mode,
  forceRelay,
  onToggleForceRelay,
}) => {
  const cfg = MODE_CONFIG[mode];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
      <div className={`badge ${cfg.className}`} title={cfg.hint}>
        {cfg.icon}
        <span>{cfg.label}</span>
      </div>
      <label className="toggle-row" style={{ cursor: 'pointer', fontSize: '0.8rem' }}>
        <span>强制中继模式 (Proxy Relay)</span>
        <span className="switch">
          <input
            type="checkbox"
            checked={forceRelay}
            onChange={(e) => onToggleForceRelay(e.target.checked)}
          />
          <span className="slider" />
        </span>
      </label>
    </div>
  );
};
