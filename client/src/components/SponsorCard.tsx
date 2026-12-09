import React, { useState } from 'react';
import { Crown, CheckCircle2, ExternalLink, KeyRound, Sparkles } from 'lucide-react';
import { formatBytes } from '../utils/format';

interface SponsorCardProps {
  isPro: boolean;
  maxRelayFileBytes: number;
  proMaxRelayFileBytes: number;
  paymentUrl: string;
  proPriceText: string;
  proEnabled: boolean;
  onVerifyProCode: (code: string) => Promise<{ valid: boolean; message: string }>;
  onClearProCode: () => void;
  onTrackEvent: (event: string) => void;
}

export const SponsorCard: React.FC<SponsorCardProps> = ({
  isPro,
  maxRelayFileBytes,
  proMaxRelayFileBytes,
  paymentUrl,
  proPriceText,
  proEnabled,
  onVerifyProCode,
  onClearProCode,
  onTrackEvent,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusOk, setStatusOk] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const fallbackHref = import.meta.env.VITE_SPONSOR_URL || '';
  const effectivePaymentUrl = paymentUrl || fallbackHref;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim() || submitting) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const result = await onVerifyProCode(codeInput);
      setStatusOk(result.valid);
      setStatusMsg(result.message);
      if (result.valid) {
        setCodeInput('');
      }
    } catch {
      setStatusOk(false);
      setStatusMsg('校验请求失败，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      className="card"
      style={{
        marginTop: 16,
        borderStyle: isPro ? 'solid' : 'dashed',
        borderColor: isPro ? 'rgba(16, 185, 129, 0.45)' : undefined,
        background: isPro
          ? 'linear-gradient(135deg, rgba(16,185,129,0.08), rgba(59,130,246,0.05))'
          : 'linear-gradient(135deg, rgba(59,130,246,0.06), rgba(16,185,129,0.04))',
      }}
      aria-label="Pro 权益与商业支持"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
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
              fontSize: '0.75rem',
              fontWeight: 600,
              color: isPro ? '#10b981' : '#3b82f6',
              marginBottom: 6,
            }}
          >
            {isPro ? <Crown size={14} /> : <Sparkles size={14} />}
            <span>{isPro ? 'Pro 高速中继已激活' : `LAN-Drop Pro · ${proPriceText}`}</span>
          </div>

          <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: 6 }}>
            {isPro
              ? `当前单文件代理中继上限已提升至 ${formatBytes(maxRelayFileBytes)}`
              : '局域网 P2P 直连永久免费 · 需要超大文件代理中继？'}
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.6 }}>
            <div>• Free 版：P2P 直连不限速，代理中继单文件上限 {formatBytes(maxRelayFileBytes)}</div>
            <div>
              • Pro 版：代理/TUN 环境下支持最大 <strong>{formatBytes(proMaxRelayFileBytes)}</strong>{' '}
              单文件高速中继，保障服务器带宽可持续运营
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
          {effectivePaymentUrl ? (
            <a
              href={effectivePaymentUrl}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={() => onTrackEvent('upgrade_click')}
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
              <span>{isPro ? '续费 / 赞助带宽' : '获取 Pro 激活码'}</span>
              <ExternalLink size={14} />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => {
                onTrackEvent('upgrade_click');
                setStatusOk(false);
                setStatusMsg('暂未配置 PAYMENT_URL 收款链接，请在部署环境变量中填入 Lemon Squeezy / 爱发电链接。');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 8,
                fontSize: '0.82rem',
                fontWeight: 600,
                border: 'none',
                cursor: 'pointer',
                background: '#3b82f6',
                color: '#fff',
                whiteSpace: 'nowrap',
              }}
            >
              <Crown size={14} />
              <span>{isPro ? '已激活 Pro' : '升级 Pro'}</span>
            </button>
          )}

          {isPro && (
            <button
              type="button"
              onClick={onClearProCode}
              style={{
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              退出 Pro 激活状态
            </button>
          )}
        </div>
      </div>

      {!isPro && (
        <form
          onSubmit={handleVerify}
          style={{
            display: 'flex',
            gap: 8,
            marginTop: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flex: 1,
              minWidth: 180,
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid var(--border-color, #cbd5e1)',
              background: 'var(--bg-primary, rgba(255,255,255,0.04))',
            }}
          >
            <KeyRound size={14} />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder={proEnabled ? '输入 Pro 激活码解锁大文件中继' : '输入激活码（需服务端配置 PRO_ACCESS_CODES）'}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'inherit',
                fontSize: '0.82rem',
                width: '100%',
              }}
            />
          </div>
          <button
            type="submit"
            disabled={submitting || !codeInput.trim()}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: '1px solid rgba(59,130,246,0.4)',
              background: 'rgba(59,130,246,0.12)',
              color: '#3b82f6',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: submitting || !codeInput.trim() ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? '校验中...' : '激活'}
          </button>
        </form>
      )}

      {statusMsg && (
        <div
          style={{
            marginTop: 8,
            fontSize: '0.78rem',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: statusOk ? '#10b981' : '#f59e0b',
          }}
        >
          {statusOk && <CheckCircle2 size={14} />}
          <span>{statusMsg}</span>
        </div>
      )}
    </aside>
  );
};
