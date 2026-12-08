import React from 'react';
import { Sparkles, ExternalLink } from 'lucide-react';

interface SponsorConfig {
  label: string;
  title: string;
  description: string;
  ctaText: string;
  href: string;
}

const DEFAULT_SPONSOR: SponsorConfig = {
  label: 'Sponsor / 推荐服务',
  title: '想要更大文件中继通道或团队私有化部署？',
  description:
    '本站点 P2P 局域网直连永久免费；如需支持高速大文件中继、企业内网私有部署或赞助服务器带宽，可在此接入 Carbon Ads / EthicalAds 或自定义赞助商链接。',
  ctaText: '查看部署文档',
  href: 'https://github.com',
};

export const SponsorCard: React.FC = () => {
  const sponsorUrl = import.meta.env.VITE_SPONSOR_URL || DEFAULT_SPONSOR.href;
  const sponsorTitle = import.meta.env.VITE_SPONSOR_TITLE || DEFAULT_SPONSOR.title;
  const sponsorDesc = import.meta.env.VITE_SPONSOR_DESC || DEFAULT_SPONSOR.description;
  const sponsorCta = import.meta.env.VITE_SPONSOR_CTA || DEFAULT_SPONSOR.ctaText;

  return (
    <aside
      className="card"
      style={{
        marginTop: 16,
        borderStyle: 'dashed',
        background: 'linear-gradient(135deg, rgba(59,130,246,0.05), rgba(16,185,129,0.04))',
      }}
      aria-label="赞助与推荐"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: 220 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.72rem',
              fontWeight: 600,
              color: '#3b82f6',
              marginBottom: 4,
            }}
          >
            <Sparkles size={13} />
            <span>{DEFAULT_SPONSOR.label}</span>
          </div>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}>
            {sponsorTitle}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            {sponsorDesc}
          </div>
        </div>

        <a
          href={sponsorUrl}
          target="_blank"
          rel="noopener noreferrer sponsored"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: 8,
            fontSize: '0.82rem',
            fontWeight: 600,
            textDecoration: 'none',
            background: '#3b82f6',
            color: '#fff',
            whiteSpace: 'nowrap',
          }}
        >
          <span>{sponsorCta}</span>
          <ExternalLink size={14} />
        </a>
      </div>
    </aside>
  );
};
