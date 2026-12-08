import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react';

interface GuideItem {
  id: string;
  title: string;
  summary: string;
  points: string[];
}

const GUIDE_ITEMS: GuideItem[] = [
  {
    id: 'clash-tun',
    title: '两台电脑开 Clash / v2rayN 怎么在局域网高速直连传文件？',
    summary:
      '系统代理或 TUN 模式下，很多局域网工具会因为出口 IP 不一致或 UDP 被接管而互相找不到。LAN Drop 使用 6 位房间码配对，并优先探测内网 host 候选建立 WebRTC P2P 直连。',
    points: [
      '在代理软件的“绕过 / Bypass”列表中添加私有网段：192.168.0.0/16、10.0.0.0/8、172.16.0.0/12。',
      '保持浏览器允许局域网 WebRTC 候选（若使用 Chrome 且无法识别内网 IP，可检查 chrome://flags/#enable-webrtc-hide-local-ips-with-mdns）。',
      '当右上角显示“局域网 P2P 直连”时，文件流量不经过云端服务器，可跑满 Wi-Fi 或千兆网线带宽。',
    ],
  },
  {
    id: 'corp-fallback',
    title: '公司内网 / 严格 TUN 模式屏蔽 P2P 怎么办？',
    summary:
      '当公司防火墙屏蔽内网点对点通信，或代理客户端开启了全局严格 TUN 导致 WebRTC ICE 协商超时时，LAN Drop 会在约 6 秒后自动切换为 WebSocket 代理中继模式。',
    points: [
      '无需关闭代理，也无需修改路由器或系统防火墙设置，只要双方能打开本网页即可稳定互传。',
      '如果已知当前网络禁止 P2P，可以直接打开右上角的“强制中继模式”跳过等待。',
      '为保证免费公共中继服务的稳定性，中继模式对单文件大小与并发任务数设有保护上限；大文件建议放行内网段后走 P2P 直连。',
    ],
  },
  {
    id: 'privacy-faq',
    title: '常见问题：文件会保存在服务器吗？安全性如何？',
    summary:
      'LAN Drop 坚持“无账号、不落盘、用完即走”的设计原则，服务端仅承担内存级的房间信令与实时分片转发。',
    points: [
      'P2P 模式下文件通过 WebRTC DTLS 端到端加密通道直传，服务端完全接触不到文件字节。',
      '中继模式下服务端仅在内存中实时转发 WebSocket 数据帧，不会写入磁盘或持久化存储任何文件内容。',
      '接收方默认需要手动点击“接收”才会开始传输，避免陌生人向你推送不需要的文件。',
    ],
  },
];

export const SeoGuideSection: React.FC = () => {
  const [openId, setOpenId] = useState<string>('clash-tun');

  return (
    <section className="card" style={{ marginTop: 16 }} aria-label="代理环境与局域网快传使用指南">
      <div className="card-title">
        <div className="card-title-left">
          <BookOpen size={18} color="#3b82f6" />
          <span>代理环境快传指南 & 常见问题（FAQ）</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {GUIDE_ITEMS.map((item) => {
          const isOpen = openId === item.id;
          return (
            <article
              key={item.id}
              style={{
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: 10,
                padding: '12px 14px',
                background: 'rgba(148, 163, 184, 0.04)',
              }}
            >
              <button
                type="button"
                onClick={() => setOpenId(isOpen ? '' : item.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  textAlign: 'left',
                  cursor: 'pointer',
                  color: 'inherit',
                  fontWeight: 600,
                  fontSize: '0.92rem',
                }}
              >
                <span>{item.title}</span>
                {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {isOpen && (
                <div
                  style={{
                    marginTop: 10,
                    fontSize: '0.84rem',
                    lineHeight: 1.65,
                    color: 'var(--text-muted)',
                  }}
                >
                  <p style={{ margin: '0 0 8px 0' }}>{item.summary}</p>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {item.points.map((pt, idx) => (
                      <li key={idx} style={{ marginBottom: 4 }}>
                        {pt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
