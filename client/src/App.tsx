import { Zap } from 'lucide-react';
import { useLanDrop } from './hooks/useLanDrop';
import { RoomPanel } from './components/RoomPanel';
import { TransportBadge } from './components/TransportBadge';
import { FileTransferPanel } from './components/FileTransferPanel';
import { ProxyTipsCard } from './components/ProxyTipsCard';
import { SeoGuideSection } from './components/SeoGuideSection';
import { SponsorCard } from './components/SponsorCard';

export function App() {
  const {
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
  } = useLanDrop();

  const selectedPeer = peers.find((p) => p.peerId === selectedPeerId) || null;

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="brand">
          <div className="brand-icon">
            <Zap size={24} />
          </div>
          <div>
            <h1>LAN-Drop</h1>
            <p>双端代理环境也能用的局域网 P2P / 中继文件快传</p>
          </div>
        </div>

        <TransportBadge
          mode={transportMode}
          forceRelay={forceRelay}
          onToggleForceRelay={setForceRelay}
        />
      </header>

      <main className="main-grid">
        <RoomPanel
          roomId={roomId}
          peerName={peerName}
          myPeerId={myPeerId}
          wsConnected={wsConnected}
          peers={peers}
          selectedPeerId={selectedPeerId}
          onSelectPeer={selectPeer}
          onJoinRoom={joinRoom}
        />

        <div>
          <FileTransferPanel
            selectedPeer={selectedPeer}
            transfers={transfers}
            autoAccept={autoAccept}
            maxRelayFileBytes={maxRelayFileBytes}
            onToggleAutoAccept={setAutoAccept}
            onSendFiles={sendFiles}
            onAcceptTransfer={acceptTransfer}
            onRejectTransfer={rejectTransfer}
            onClearCompleted={clearCompleted}
          />
          <ProxyTipsCard />
          <SponsorCard
            isPro={isPro}
            maxRelayFileBytes={maxRelayFileBytes}
            proMaxRelayFileBytes={proMaxRelayFileBytes}
            paymentUrl={paymentUrl}
            proPriceText={proPriceText}
            proEnabled={proEnabled}
            onVerifyProCode={verifyProCode}
            onClearProCode={clearProCode}
            onTrackEvent={trackEvent}
          />
          <SeoGuideSection />
        </div>
      </main>
    </div>
  );
}

export default App;
