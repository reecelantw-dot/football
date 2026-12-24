(function () {
  'use strict';
  const { Sim: S, Brain, Render, Coder, Net, PeerLink, Input } = window;
  const $ = id => document.getElementById(id);
  const canvas = $('pitch'), ctx = canvas.getContext('2d');
  const KEY = 'football5v5';
  const copy = o => JSON.parse(JSON.stringify(o));

  const POLICIES = [
    ['mentality', '整體心態', ['保守', '均衡', '進攻']],
    ['press', '逼搶位置', ['退守', '中場', '高位']],
    ['passing', '進攻方式', ['多盤帶', '均衡', '多傳球']],
    ['shooting', '射門時機', ['靠近才射', '均衡', '勇於遠射']],
  ];

  // ---- 存檔 ----
  function fresh() {
    const t = S.makeTactics('diamond');
    t.players.forEach(p => { p.code = copy(Brain.TEMPLATES.empty.state); });
    return { tactics: t, preset: 'diamond', level: 'normal', duration: '120', control: 'none' };
  }
  let data = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.tactics && saved.tactics.players.length === S.TEAM) data = saved;
    else {
      // 沿用舊版三人制的球隊方針與積木
      const old = JSON.parse(localStorage.getItem('football3v3'));
      if (old) {
        for (const k of ['mentality', 'press', 'passing', 'shooting']) data.tactics[k] = old.tactics[k];
        old.tactics.players.forEach((p, i) => { data.tactics.players[i].code = p.code; });
      }
    }
  } catch (e) { /* 存檔壞掉或無法使用儲存空間時用預設值 */ }
  for (const p of data.tactics.players) {
    if (!Array.isArray(p.stats) || p.stats.length !== S.STATS.length || S.statCost(p.stats) > S.STAT_BUDGET) p.stats = [3, 3, 3, 3];
  }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 忽略 */ } };

  let seed = (Math.random() * 1e9) | 0;
  let opponent, match = null, speed = 1, drag = null, shown = 0;
  let lockstep = null;   // 連線手動對戰時，雙方要同步按鍵
  const myControl = () => data.control === 'none' ? null : data.control === 'auto' ? 'auto' : +data.control;

  // 連線對戰狀態；null 代表單機對 AI
  let online = null;
  const mySide = () => online && !online.link.host ? 1 : 0;

  function reroll() {
    seed = (seed + 7919) | 0;
    opponent = S.aiTactics(data.level, S.mulberry32(seed));
  }

  // ---- 佈陣 ----
  // 站位 (u, v) 以進攻方向表示；紅隊在右側，要旋轉 180 度
  const spot = (team, u, v) => ({ x: (team ? 1 - u : u) * S.W, y: (team ? 1 - v : v) * S.H });
  const squadFigures = (t, team, clampU) => t.players.map((p, i) =>
    Object.assign({ team, num: i + 1, role: p.role }, spot(team, Math.min(p.u, clampU), p.v)));
  // 連線時看不到對手佈陣
  const figures = () => online ? squadFigures(data.tactics, mySide(), 1)
    : squadFigures(data.tactics, 0, 1).concat(squadFigures(opponent, 1, .46));

  function buildSetup() {
    for (const k in S.PRESETS) $('preset').add(new Option(S.PRESETS[k].name, k));
    $('preset').add(new Option('自訂', 'custom'));
    $('preset').value = data.preset;
    $('level').value = data.level;
    $('duration').value = data.duration;

    $('preset').onchange = e => {
      const k = e.target.value;
      if (!S.PRESETS[k]) return;
      data.preset = k;
      S.PRESETS[k].players.forEach(([role, u, v], i) => Object.assign(data.tactics.players[i], { role, u, v }));
      buildSquad(); persist();
    };
    $('level').onchange = e => { data.level = e.target.value; reroll(); persist(); };
    $('duration').onchange = e => { data.duration = e.target.value; persist(); };
    $('reroll').onclick = reroll;

    for (const [key, label, names] of POLICIES) {
      const sel = document.createElement('select');
      names.forEach((n, i) => sel.add(new Option(n, i)));
      sel.value = data.tactics[key];
      sel.onchange = () => { data.tactics[key] = +sel.value; persist(); };
      const l = document.createElement('label');
      l.append(label, sel);
      $('policies').append(l);
    }
    buildSquad();
  }

  function buildControl() {
    const sel = $('control');
    sel.replaceChildren(new Option('不手動（全部 AI）', 'none'), new Option('自動切換到最靠近球的人', 'auto'),
      ...data.tactics.players.map((p, i) => new Option(`操控 ${i + 1} 號 ${S.ROLES[p.role]}`, i)));
    sel.value = data.control;
    sel.onchange = () => { data.control = sel.value; persist(); };
  }

  function buildStats() {
    const row = (tag, cells) => {
      const tr = document.createElement('tr');
      for (const c of cells) { const td = document.createElement(tag); td.append(c); tr.append(td); }
      return tr;
    };
    const head = row('th', ['球員', ...S.STATS.map(s => s.name), '剩餘點數']);
    S.STATS.forEach((s, i) => { head.children[i + 1].title = s.tip; });
    $('stats').replaceChildren(head, ...data.tactics.players.map((p, n) => {
      const left = S.STAT_BUDGET - S.statCost(p.stats);
      const selects = S.STATS.map((s, i) => {
        const sel = document.createElement('select');
        sel.setAttribute('aria-label', `${n + 1} 號${s.name}`);
        for (let v = 1; v <= S.STAT_MAX; v++) {
          const option = new Option(v, v);
          option.disabled = (v - p.stats[i]) * s.cost > left;   // 點數不夠
          sel.add(option);
        }
        sel.value = p.stats[i];
        sel.disabled = locked();
        sel.onchange = () => { p.stats[i] = +sel.value; buildStats(); persist(); };
        return sel;
      });
      return row('td', [`${n + 1} 號`, ...selects, String(left)]);
    }));
  }

  function buildSquad() {
    buildControl();
    buildStats();
    $('squad').replaceChildren(...data.tactics.players.map((p, i) => {
      const sel = document.createElement('select');
      // 1 號固定是門將
      for (const k in S.ROLES) if ((k === 'GK') === (i === 0)) sel.add(new Option(S.ROLES[k], k));
      sel.value = p.role;
      sel.onchange = () => {
        p.role = sel.value;
        data.preset = $('preset').value = 'custom';
        buildSquad(); persist();
      };
      const l = document.createElement('label');
      const rules = Brain.compile(p.code) ? '🧩 自訂邏輯' : '預設 AI';
      sel.disabled = locked() || i === 0;
      l.append(`${i + 1} 號（${rules}）`, sel);
      return l;
    }));
  }

  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
  }

  canvas.addEventListener('pointerdown', e => {
    if (match || locked()) return;
    const m = toCanvas(e);
    drag = null;
    let best = 45;
    data.tactics.players.forEach((p, i) => {
      const at = spot(mySide(), p.u, p.v), q = Render.project(at.x, at.y);
      const d = Math.hypot(q.x - m.x, q.y - 22 - m.y);
      if (d < best) { best = d; drag = { p, dx: q.x - m.x, dy: q.y - m.y }; }
    });
    if (drag) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const m = toCanvas(e), w = Render.unproject(m.x + drag.dx, m.y + drag.dy);
    const at = spot(mySide(), w.x / S.W, w.y / S.H);   // 旋轉兩次等於原樣，可反推 (u, v)
    drag.p.u = Math.max(.03, Math.min(.72, at.x / S.W));
    drag.p.v = Math.max(.05, Math.min(.95, at.y / S.H));
    data.preset = $('preset').value = 'custom';
  });
  const drop = () => { if (drag) { drag = null; persist(); } };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  // ---- 積木編輯器 ----
  let editing = 0;
  const saveCode = () => { data.tactics.players[editing].code = Coder.save(); persist(); };

  function showTab(i) {
    editing = i;
    [...$('tabs').children].forEach((b, n) => b.classList.toggle('on', n === i));
    Coder.load(data.tactics.players[i].code);
  }

  for (const k in Brain.TEMPLATES) $('template').add(new Option(Brain.TEMPLATES[k].name, k));
  $('template').prepend(new Option('選擇…', ''));
  $('template').value = '';
  $('template').onchange = e => {
    const t = Brain.TEMPLATES[e.target.value];
    if (t) { Coder.load(copy(t.state)); saveCode(); }
    e.target.value = '';
  };
  $('openCode').onclick = () => {
    $('coder').hidden = false;
    $('tabs').replaceChildren(...data.tactics.players.map((p, i) => {
      const b = document.createElement('button');
      b.textContent = `${i + 1} 號 ${S.ROLES[p.role]}`;
      b.onclick = () => { saveCode(); showTab(i); };
      return b;
    }));
    Coder.open($('blockly'));
    showTab(0);
  };
  $('closeCode').onclick = () => { saveCode(); $('coder').hidden = true; buildSquad(); };
  window.addEventListener('resize', () => Coder.resize());

  // ---- 比賽 ----
  function setSpeed(n) {
    speed = n;
    document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === n));
  }

  function start() {
    if (online) return ready();
    const home = copy(data.tactics);
    home.players.forEach(p => { p.program = Brain.compile(p.code); });
    play({ home, away: opponent, level: data.level, duration: +data.duration, seed: (Math.random() * 1e9) | 0,
      controls: [myControl(), null] });
  }

  function play(options) {
    drag = null;
    if (!$('coder').hidden) { $('coder').hidden = true; }
    match = new S.Match(options);
    shown = 0;
    $('log').replaceChildren();
    $('result').hidden = true;
    $('setup').hidden = true;
    $('match').hidden = $('board').hidden = false;
    setSpeed(1);
    const manual = match.controls[mySide()] !== null;
    // 連線手動對戰要即時同步，不能暫停、加速或跳過
    document.querySelectorAll('[data-speed], #skip').forEach(e => { e.disabled = !!lockstep; });
    $('pad').hidden = $('controlHint').hidden = !manual;
    $('controlHint').textContent = '移動：WASD 或方向鍵　射門／搶球：J 或空白鍵　傳球／換人：K（射門時按上或下可選角度）';
    Input.enable(manual);
    window.scrollTo(0, 0);
    if (manual) $('pad').scrollIntoView({ block: 'nearest' });
  }

  function stopMatch() {
    if (lockstep && !match.over && online) online.link.send({ type: 'quit', id: lockstep.id });
    lockstep = null;
    Input.enable(false);
    match = null;
  }

  function back() {
    stopMatch();
    if (!online) reroll();
    $('setup').hidden = false;
    $('match').hidden = $('board').hidden = true;
    refresh();
  }

  // ---- 連線對戰 ----
  const locked = () => !!(online && online.waiting);

  function refresh() {
    const on = !!online, lock = locked(), side = mySide();
    $('invite').hidden = on;
    $('leave').hidden = !on;
    $('link').hidden = $('copyLink').hidden = !(on && online.link.host && !online.connected && online.room);
    $('level').disabled = $('reroll').disabled = on;
    $('duration').disabled = lock || (on && !online.link.host);
    $('control').disabled = lock;
    $('preset').disabled = $('openCode').disabled = lock;
    document.querySelectorAll('#policies select, #squad select, #stats select').forEach(e => { e.disabled = lock; });
    $('start').disabled = on && (!online.connected || lock);
    $('start').textContent = !on ? '開場！' : lock ? '已準備，等待對手…' : '準備好了！';
    $('setupHint').textContent = !on ? '在球場上拖曳藍色球員改變站位（紅隊是本場對手的陣型）。門將固定是 1 號。'
      : `拖曳你的${side ? '紅色球員（你在右側，往左進攻）' : '藍色球員（你在左側，往右進攻）'}。雙方都按「準備好了」才會互相看到。比賽長度由房主決定。`;
    $('blueName').textContent = on ? `藍隊（${side ? '對手' : '你'}）` : '藍隊（你）';
    $('redName').textContent = on ? `紅隊（${side ? '你' : '對手'}）` : '紅隊（AI）';
    if (!on) return;
    $('netStatus').textContent = !online.connected
      ? (!online.link.host ? '正在連線到房主…' : online.room ? '把連結傳給朋友，等待加入…' : '正在開房…')
      : online.peerReady ? '✅ 已連線，對手準備好了！' : lock ? '✅ 已連線，等待對手準備…' : '✅ 已連線';
  }

  function ready() {
    let payload;
    try { payload = Net.makePayload(data.tactics, +data.duration, myControl()); }
    catch (e) { $('netStatus').textContent = '⚠️ ' + e.message; return; }
    if (match) back();
    online.waiting = true;
    refresh();
    online.session.ready(payload);
  }

  function goOnline(room) {
    if (!window.Peer || location.protocol === 'file:') {
      $('netStatus').textContent = '⚠️ 連線對戰要透過網站開啟（例如 GitHub Pages），直接開檔案無法使用';
      return;
    }
    if (match) back();
    const state = { connected: false, waiting: false, peerReady: false, room: null };
    const current = () => online === state;
    state.link = PeerLink.connect({
      room,
      onRoom: id => {
        if (!current()) return;
        state.room = id;
        const url = new URL(location.href);
        url.search = '?room=' + id;
        url.hash = '';
        $('link').value = url.href;
        refresh();
      },
      onOpen: () => { if (current()) { state.connected = true; refresh(); } },
      onData: msg => { if (current()) state.session.receive(msg); },
      // （按鍵訊息由 Session 檢查後交給 onLive）
      onClose: reason => {
        if (!current()) return;
        endOnline();
        $('netStatus').textContent = '⚠️ ' + reason;
      },
    });
    state.session = new Net.Session({
      host: state.link.host,
      send: state.link.send,
      onPeerReady: () => {
        if (!current()) return;
        state.peerReady = true;
        $('rematchNote') && ($('rematchNote').textContent = '對手已準備好下一場！');
        refresh();
      },
      onLive: msg => { if (current() && lockstep) lockstep.receive(msg); },
      onStart: (options, code) => {
        if (!current()) return;
        state.waiting = state.peerReady = false;
        refresh();
        if (match) stopMatch();
        const manual = options.controls.map(c => c !== null);
        if (manual[0] || manual[1]) {
          lockstep = new Net.Lockstep({ side: mySide(), manual, id: code, send: state.link.send });
        }
        play(options);
        $('netStatus').textContent = `✅ 已連線　比賽編號 ${code}（雙方應該相同）`;
      },
      onError: reason => { if (current()) state.link.fail(reason); },
    });
    online = state;
    refresh();
  }

  function endOnline() {
    if (!online) return;
    online.link.leave();
    online = null;
    // 對手離線：剩下的比賽由 AI 接手對方的球員
    if (lockstep) {
      match.controls[1 - (lockstep.side)] = null;
      lockstep = null;
      document.querySelectorAll('[data-speed], #skip').forEach(e => { e.disabled = false; });
    }
    history.replaceState(null, '', location.pathname);
    $('netStatus').textContent = '';
    if (!match) reroll();
    else { $('rematchNote') && ($('rematchNote').textContent = '連線已結束'); }
    refresh();
  }

  $('invite').onclick = () => goOnline();
  $('leave').onclick = () => { endOnline(); if (match) back(); };
  $('copyLink').onclick = () => {
    $('link').select();
    const done = () => { $('copyLink').textContent = '已複製'; setTimeout(() => { $('copyLink').textContent = '複製連結'; }, 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText($('link').value).then(done, () => {});
    else if (document.execCommand('copy')) done();
  };

  function showResult() {
    const [a, b] = match.score, s = match.stats;
    const total = s[0].poss + s[1].poss || 1;
    const rows = [['控球率', s.map(x => Math.round(x.poss / total * 100) + '%')]].concat(
      [['射門', 'shots'], ['射正', 'onTarget'], ['成功傳球', 'passes'], ['抄截', 'tackles'], ['撲救', 'saves']]
        .map(([label, k]) => [label, s.map(x => x[k])]));
    const mine = match.score[mySide()], theirs = match.score[1 - mySide()];
    $('result').innerHTML = `<h2>${mine > theirs ? '🏆 你贏了！' : mine < theirs ? '輸了，調整戰術再來！' : '平手'}</h2>
      <table>${rows.map(([l, v]) => `<tr><td class="team blue">${v[0]}</td><td>${l}</td><td class="team red">${v[1]}</td></tr>`).join('')}</table>`;
    const again = document.createElement('button');
    again.textContent = online ? '調整戰術，再戰一場' : '同一對手再踢一場';
    again.onclick = online ? back : start;
    const note = document.createElement('p');
    note.id = 'rematchNote';
    if (online && online.peerReady) note.textContent = '對手已準備好下一場！';
    $('result').append(again, note);
    $('result').hidden = false;
  }

  function updateHud() {
    $('score').textContent = match.score.join(' : ');
    const left = Math.ceil(match.duration - match.time);
    $('clock').textContent = `${match.half === 1 ? '上' : '下'}半場 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    while (shown < match.events.length) {
      const e = match.events[shown++];
      const li = document.createElement('li');
      li.textContent = `${Math.floor(e.t)}秒　${e.text}`;
      li.className = e.type;
      $('log').prepend(li);
    }
    if (match.over && $('result').hidden) showResult();
  }

  document.querySelectorAll('[data-speed]').forEach(b => { b.onclick = () => setSpeed(+b.dataset.speed); });
  $('skip').onclick = () => { match.controls = [null, null]; match.runToEnd(); };
  $('start').onclick = start;
  $('back').onclick = back;

  // ---- 主迴圈 ----
  let last = performance.now(), acc = 0, spin = 0;
  let stalled = 0;
  function advance() {
    if (lockstep) return lockstep.step(match, Input.sample);
    const side = mySide(), inputs = [null, null];
    if (match.controls[side] !== null) inputs[side] = Input.sample();
    match.step(inputs);
    return true;
  }

  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    if (match) {
      acc += dt * speed;
      let waiting = false;
      while (acc >= S.DT && !match.over) {
        if (!advance()) { waiting = true; acc = 0; break; }
        acc -= S.DT;
      }
      if (match.over) acc = 0;
      stalled = waiting ? stalled + dt : 0;
      updateHud();
      const b = match.ball, v = Math.hypot(b.vx, b.vy);
      spin += v * dt * speed / 40;
      Render.draw(ctx, {
        players: match.players, ball: b, owner: b.owner, clock: match.time, spin,
        z: b.owner ? 0 : Math.max(0, v - 420) / 6,  // 大力射門時球稍微離地（僅視覺效果）
        labels: $('labels').checked,
        marks: match.active.filter((p, i) => p && i === mySide() && !match.over),
        banner: match.over ? '全場結束' : stalled > .7 ? '等待對手…' : match.flash,
      });
    } else {
      Render.draw(ctx, { players: figures(), ball: { x: S.W / 2, y: S.H / 2 }, z: 0, spin: 0, clock: 0, names: true });
    }
    requestAnimationFrame(frame);
  }

  reroll();
  buildSetup();
  refresh();
  const room = new URLSearchParams(location.search).get('room');
  if (PeerLink.validRoom(room)) goOnline(room);
  else if (room) $('netStatus').textContent = '⚠️ 邀請連結不完整';
  requestAnimationFrame(frame);
})();
