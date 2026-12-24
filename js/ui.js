(function () {
  'use strict';
  const { Sim: S, Brain, Render, Coder } = window;
  const $ = id => document.getElementById(id);
  const canvas = $('pitch'), ctx = canvas.getContext('2d');
  const KEY = 'football3v3';
  const copy = o => JSON.parse(JSON.stringify(o));

  const POLICIES = [
    ['mentality', '整體心態', ['保守', '均衡', '進攻']],
    ['press', '逼搶位置', ['退守', '中場', '高位']],
    ['passing', '進攻方式', ['多盤帶', '均衡', '多傳球']],
    ['shooting', '射門時機', ['靠近才射', '均衡', '勇於遠射']],
  ];

  // ---- 存檔 ----
  function fresh() {
    const t = S.makeTactics('balanced');
    const templates = ['empty', 'empty', 'empty'];
    t.players.forEach((p, i) => { p.code = copy(Brain.TEMPLATES[templates[i]].state); });
    return { tactics: t, preset: 'balanced', level: 'normal', duration: '120' };
  }
  let data = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.tactics && saved.tactics.players.length === 3) data = saved;
  } catch (e) { /* 存檔壞掉或無法使用儲存空間時用預設值 */ }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 忽略 */ } };

  let seed = (Math.random() * 1e9) | 0;
  let opponent, match = null, speed = 1, drag = null, shown = 0;

  function reroll() {
    seed = (seed + 7919) | 0;
    opponent = S.aiTactics(data.level, S.mulberry32(seed));
  }

  // ---- 佈陣 ----
  const figures = () => [data.tactics, opponent].flatMap((t, team) => t.players.map((p, i) => {
    const u = team ? Math.min(p.u, .46) : p.u;
    return { team, num: i + 1, role: p.role, x: (team ? 1 - u : u) * S.W, y: (team ? 1 - p.v : p.v) * S.H };
  }));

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

  function buildSquad() {
    $('squad').replaceChildren(...data.tactics.players.map((p, i) => {
      const sel = document.createElement('select');
      for (const k in S.ROLES) sel.add(new Option(S.ROLES[k], k));
      sel.value = p.role;
      sel.onchange = () => {
        // 最多只能有一位門將
        if (sel.value === 'GK') data.tactics.players.forEach(o => { if (o !== p && o.role === 'GK') o.role = 'DF'; });
        p.role = sel.value;
        data.preset = $('preset').value = 'custom';
        buildSquad(); persist();
      };
      const l = document.createElement('label');
      const rules = Brain.compile(p.code) ? '🧩 自訂邏輯' : '預設 AI';
      l.append(`${i + 1} 號（${rules}）`, sel);
      return l;
    }));
  }

  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
  }

  canvas.addEventListener('pointerdown', e => {
    if (match) return;
    const m = toCanvas(e);
    drag = null;
    let best = 45;
    data.tactics.players.forEach(p => {
      const q = Render.project(p.u * S.W, p.v * S.H);
      const d = Math.hypot(q.x - m.x, q.y - 22 - m.y);
      if (d < best) { best = d; drag = { p, dx: q.x - m.x, dy: q.y - m.y }; }
    });
    if (drag) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const m = toCanvas(e), w = Render.unproject(m.x + drag.dx, m.y + drag.dy);
    drag.p.u = Math.max(.03, Math.min(.72, w.x / S.W));
    drag.p.v = Math.max(.05, Math.min(.95, w.y / S.H));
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
    const home = copy(data.tactics);
    home.players.forEach(p => { p.program = Brain.compile(p.code); });
    match = new S.Match({ home, away: opponent, level: data.level, duration: +data.duration, seed: (Math.random() * 1e9) | 0 });
    shown = 0;
    $('log').replaceChildren();
    $('result').hidden = true;
    $('setup').hidden = true;
    $('match').hidden = $('board').hidden = false;
    setSpeed(1);
    window.scrollTo(0, 0);
  }

  function back() {
    match = null;
    reroll();
    $('setup').hidden = false;
    $('match').hidden = $('board').hidden = true;
  }

  function showResult() {
    const [a, b] = match.score, s = match.stats;
    const total = s[0].poss + s[1].poss || 1;
    const rows = [['控球率', s.map(x => Math.round(x.poss / total * 100) + '%')]].concat(
      [['射門', 'shots'], ['射正', 'onTarget'], ['成功傳球', 'passes'], ['抄截', 'tackles'], ['撲救', 'saves']]
        .map(([label, k]) => [label, s.map(x => x[k])]));
    $('result').innerHTML = `<h2>${a > b ? '🏆 你贏了！' : a < b ? '輸了，調整戰術再來！' : '平手'}</h2>
      <table>${rows.map(([l, v]) => `<tr><td class="team blue">${v[0]}</td><td>${l}</td><td class="team red">${v[1]}</td></tr>`).join('')}</table>`;
    const again = document.createElement('button');
    again.textContent = '同一對手再踢一場';
    again.onclick = start;
    $('result').append(again);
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
  $('skip').onclick = () => { match.runToEnd(); };
  $('start').onclick = start;
  $('back').onclick = back;

  // ---- 主迴圈 ----
  let last = performance.now(), acc = 0, spin = 0;
  function frame(now) {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    if (match) {
      acc += dt * speed;
      while (acc >= S.DT) { match.step(); acc -= S.DT; }
      updateHud();
      const b = match.ball, v = Math.hypot(b.vx, b.vy);
      spin += v * dt * speed / 40;
      Render.draw(ctx, {
        players: match.players, ball: b, owner: b.owner, clock: match.time, spin,
        z: b.owner ? 0 : Math.max(0, v - 420) / 6,  // 大力射門時球稍微離地（僅視覺效果）
        labels: $('labels').checked,
        banner: match.over ? '全場結束' : match.flash,
      });
    } else {
      Render.draw(ctx, { players: figures(), ball: { x: S.W / 2, y: S.H / 2 }, z: 0, spin: 0, clock: 0, names: true });
    }
    requestAnimationFrame(frame);
  }

  reroll();
  buildSetup();
  requestAnimationFrame(frame);
})();
