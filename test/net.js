// 用法：node test/net.js　檢查連線交換流程、資料檢查與雙方結果一致
const assert = require('assert');
const S = require('../js/sim.js');
const B = require('../js/brain.js');
const N = require('../js/net.js');

const tactics = (preset, template) => {
  const t = S.makeTactics(preset);
  t.players.forEach(p => { p.code = B.TEMPLATES[template].state; });
  return t;
};

async function exchange(a, b) {
  const started = [], errors = [], sessions = [];
  [true, false].forEach((host, i) => {
    sessions[i] = new N.Session({
      host,
      send: msg => { const wire = JSON.parse(JSON.stringify(msg)); setImmediate(() => sessions[1 - i].receive(wire)); },
      onStart: (options, code) => { started[i] = { options, code }; },
      onPeerReady: () => {},
      onError: e => errors.push(e),
    });
  });
  sessions[0].ready(a);
  sessions[1].ready(b);
  for (let n = 0; n < 200 && !(started[0] && started[1]) && !errors.length; n++) await new Promise(r => setTimeout(r, 5));
  return { started, errors };
}

(async () => {
  // 自製三角函式要和內建的幾乎相同
  for (let i = -5000; i <= 5000; i++) {
    const a = i / 700, x = Math.cos(a) * 7, y = Math.sin(a * 1.7) * 3;
    assert(Math.abs(S.math.sin(a) - Math.sin(a)) < 1e-8);
    assert(Math.abs(S.math.cos(a) - Math.cos(a)) < 1e-8);
    assert(Math.abs(S.math.atan2(y, x) - Math.atan2(y, x)) < 1e-8);
  }

  const builds = [[5, 1, 2, 2], [1, 5, 4, 4], [3, 3, 5, 1], [3, 3, 1, 5]];
  const keys = Object.keys(B.TEMPLATES), presets = Object.keys(S.PRESETS);
  for (let i = 0; i < 6; i++) {
    const a = N.makePayload(tactics(presets[i % 4], keys[i % keys.length]), 60, null);
    const b = N.makePayload(tactics(presets[(i + 1) % 4], keys[(i + 2) % keys.length]), 240);
    b.tactics.players.forEach((p, n) => { p.stats = builds[(i + n) % 4].slice(); });
    const { started, errors } = await exchange(a, b);
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(started[0], started[1]);
    assert.strictEqual(started[0].options.duration, 60);
    const [m, n] = started.map(s => { const x = new S.Match(s.options); x.runToEnd(); return x; });
    assert.deepStrictEqual(m.events, n.events);
    assert.deepStrictEqual(m.stats, n.stats);
  }

  // 手動對戰：雙方按鍵經由延遲、不定速的網路交換，結果仍要一致
  for (let round = 0; round < 4; round++) {
    const controls = [['auto', null], [null, 3], [4, 'auto'], [0, 2]][round];
    const opts = () => ({ seed: 99 + round, duration: 60, controls, home: tactics('diamond', 'empty'), away: tactics('box', 'striker') });
    const wires = [[], []], sides = [0, 1].map(side => ({
      match: new S.Match(opts()),
      lock: new N.Lockstep({ side, manual: controls.map(c => c !== null), id: 'ABC123', send: m => wires[1 - side].push(m) }),
      rand: S.mulberry32(side + round * 10),
    }));
    let guard = 0;
    while ((!sides[0].match.over || !sides[1].match.over) && guard++ < 1e6) {
      for (let i = 0; i < 2; i++) {
        const me = sides[i];
        if (Math.random() < .3) while (wires[i].length) me.lock.receive(wires[i].shift());
        if (!me.match.over) me.lock.step(me.match, () => ({
          x: Math.floor(me.rand() * 21) - 10, y: Math.floor(me.rand() * 21) - 10, a: me.rand() < .2, b: me.rand() < .2 }));
      }
    }
    assert(sides[0].match.over && sides[1].match.over, '手動對戰卡住');
    assert.deepStrictEqual(sides[0].match.events, sides[1].match.events);
    assert.deepStrictEqual(sides[0].match.stats, sides[1].match.stats);
  }

  // 模擬核心不可使用各瀏覽器可能不同的函式
  const banned = ['sin', 'cos', 'atan', 'atan2', 'exp', 'hypot', 'pow', 'log', 'random'];
  const saved = banned.map(k => Math[k]);
  banned.forEach(k => { Math[k] = () => { throw new Error('使用了 Math.' + k); }; });
  const m = new S.Match({ seed: 5, home: tactics('diamond', 'empty'), away: tactics('attack', 'empty') });
  m.runToEnd();
  banned.forEach((k, i) => { Math[k] = saved[i]; });

  // 惡意或壞掉的資料要被擋下
  const good = () => N.makePayload(tactics('diamond', 'striker'), 120);
  const bad = [
    d => { d.control = 7; },
    d => { d.tactics.players[2].stats = [5, 5, 5, 5]; },
    d => { d.tactics.players[2].stats = [3, 3, 9, 1]; },
    d => { delete d.tactics.players[2].stats; },
    d => { d.control = 'x'; },
    d => { d.tactics.players[1].u = 5; },
    d => { d.tactics.players[1].role = 'constructor'; },
    d => { d.tactics.players[0].role = d.tactics.players[1].role = 'GK'; },
    d => { d.tactics.players.push(d.tactics.players[1]); },
    d => { d.tactics.press = 9; },
    d => { d.duration = 1e9; },
    d => { d.version = 0; },
    d => { d.tactics.players[2].program.holding = [['act', '__proto__']]; },
    d => { let n = []; for (let i = 0; i < 100; i++) n = [['if', [[null, n]], []]]; d.tactics.players[2].program.holding = n; },
    d => { d.tactics.players[2].program.holding = Array(1000).fill(['act', 'shoot']); },
  ];
  for (const corrupt of bad) {
    const d = good();
    corrupt(d);
    assert.throws(() => N.sanitize(d));
  }
  const errors = [];
  const s = new N.Session({ host: true, send() {}, onStart: () => assert.fail(), onPeerReady() {}, onError: e => errors.push(e) });
  await s.receive({ type: 'reveal', payload: good(), salt: '0'.repeat(32) });
  await s.receive(null);
  await s.receive({ type: 'commit', hash: 'x'.repeat(50000) });
  assert.strictEqual(errors.length, 3);
  console.log('連線測試全部通過');
})().catch(e => { console.error(e); process.exit(1); });
