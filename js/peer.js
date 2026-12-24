// PeerJS 連線：開房、加入、斷線處理。
(function (root) {
  'use strict';
  const PREFIX = 'fb3v3-';
  const ERRORS = {
    'peer-unavailable': '找不到房間，請朋友重新開房並傳新的連結',
    'network': '連不到配對伺服器，請檢查網路',
    'server-error': '配對伺服器目前無法使用，請稍後再試',
    'webrtc': '無法建立直接連線',
    'browser-incompatible': '這個瀏覽器不支援點對點連線',
  };

  function connect({ room, onRoom, onOpen, onData, onClose }) {
    const host = !room;
    const id = host ? PREFIX + root.Net.randomHex(10) : undefined;
    const options = root.PEER_OPTIONS || {};
    const peer = host ? new root.Peer(id, options) : new root.Peer(options);
    let conn = null, done = false, timer = null;

    const close = reason => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      peer.destroy();
      if (reason !== undefined) onClose(reason);
    };
    const attach = c => {
      conn = c;
      c.on('open', () => { clearTimeout(timer); onOpen(); });
      c.on('data', onData);
      c.on('close', () => close(host ? '對手已離線' : '對手已離線，或房間已經有人了'));
      c.on('error', () => close('連線中斷'));
      c.on('iceStateChanged', s => { if (s === 'failed') close('無法直接連線（可能被公司、學校或行動網路擋住）'); });
    };
    // 加入者太久連不上就放棄
    const expire = () => { timer = setTimeout(() => close('連線逾時：房主可能已離開，或網路擋住直接連線'), 20000); };

    peer.on('open', () => {
      if (host) onRoom(id.slice(PREFIX.length));
      else if (!conn) attach(peer.connect(PREFIX + room, { reliable: true, serialization: 'json' }));
    });
    peer.on('connection', c => {
      // 一房只收一人
      if (!host || conn) { c.on('open', () => c.close()); return; }
      attach(c);
      expire();
    });
    // 已經直接連上後，配對伺服器斷線不影響對戰
    peer.on('error', e => { if (!conn || !conn.open) close(ERRORS[e.type] || '連線錯誤：' + e.type); });
    if (!host) expire();

    return {
      host,
      send: msg => { if (conn && conn.open) conn.send(msg); },
      leave: () => close(),
      fail: reason => close(reason),
    };
  }

  root.PeerLink = { connect, validRoom: r => /^[0-9a-f]{20}$/.test(r || '') };
})(window);
