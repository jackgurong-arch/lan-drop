import React, { useState } from 'react';
import { ShieldAlert, ChevronDown, ChevronUp } from 'lucide-react';

export const ProxyTipsCard: React.FC = () => {
  const [open, setOpen] = useState(false);

  return (
    <div className="card tips-card">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          color: 'inherit',
          padding: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          fontSize: '0.95rem',
          fontWeight: 600,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={18} color="#f59e0b" />
          <span>同时开着代理软件（Clash / v2ray）也能传吗？</span>
        </span>
        {open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>

      {open && (
        <div className="tips-body">
          <p style={{ marginTop: 0 }}>
            <strong>可以直接传输！</strong> 即使两台电脑都开着代理/TUN 模式，无需关闭代理：
          </p>
          <ul style={{ paddingLeft: 18, margin: '8px 0' }}>
            <li>
              <strong>自动中继兜底：</strong> 如果 WebRTC P2P 在 6 秒内无法穿透，系统会自动切换至
              <code>WS Relay</code> 代理中继模式，确保 100% 传得过去。
            </li>
            <li>
              <strong>解锁满速局域网直连（可选）：</strong> 若希望达到千兆局域网满速，可在 Clash /
              v2ray 的「绕过规则 / Bypass」中确保包含以下局域网网段：
              <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <code>192.168.0.0/16</code>
                <code>10.0.0.0/8</code>
                <code>172.16.0.0/12</code>
              </div>
            </li>
          </ul>
          <p style={{ marginBottom: 0, fontSize: '0.8rem' }}>
            提示：如遇到连接卡住，可点击右上角「强制中继模式 (Proxy Relay)」立即使用 WebSocket
            中继传输。
          </p>
        </div>
      )}
    </div>
  );
};
