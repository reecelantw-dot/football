// 用法：node test/matrix.js [每組場數]　量測陣型、球隊方針、範例積木的強弱（多執行緒）
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');
const S = require('../js/sim.js');
const B = require('../js/brain.js');

const SEED = +process.env.SEED || 0;   // 換一組種子做驗證

// spec: { preset, policy, template, who, players }
function build(spec) {
  const t = S.makeTactics(spec.preset || 'diamond', spec.policy);
  if (spec.players) t.players = spec.players.map(([role, u, v]) => ({ role, u, v }));
  if (spec.template) {
    const program = B.compile(B.TEMPLATES[spec.template].state);
    (spec.who || [1, 2, 3, 4]).forEach(i => { t.players[i].program = program; });
  }
  if (spec.program) (spec.who || [4]).forEach(i => { t.players[i].program = spec.program; });
  if (spec.stats) (spec.who || [1, 2, 3, 4]).forEach(i => { t.players[i].stats = spec.stats.slice(); });
  return t;
}

// 回傳 a 的 [勝, 和, 負, 進球, 失球]；主客場各半
function duel(a, b, n) {
  const r = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const side = i % 2, teams = [build(a), build(b)];
    const m = new S.Match({ seed: (i >> 1) * 7919 + 11 + SEED, duration: 120, home: teams[side], away: teams[1 - side] });
    m.runToEnd();
    const x = m.score[side], y = m.score[1 - side];
    r[x > y ? 0 : x === y ? 1 : 2]++;
    r[3] += x; r[4] += y;
  }
  return r;
}

if (!isMainThread) {
  if (workerData && workerData.tune) Object.assign(S.TUNE, workerData.tune);
  parentPort.on('message', ([id, a, b, n, tune]) => {
    if (tune) Object.assign(S.TUNE, tune);
    parentPort.postMessage([id, duel(a, b, n)]);
  });
} else {
  const workers = [], queue = [], waiting = new Map();
  let next = 0;
  const feed = w => { const job = queue.shift(); if (job) w.postMessage(job); else w.idle = true; };
  const start = () => {
    for (let i = 0; i < os.cpus().length; i++) {
      const w = new Worker(__filename, { workerData });
      w.on('message', ([id, r]) => { waiting.get(id)(r); waiting.delete(id); feed(w); });
      w.idle = true;
      workers.push(w);
    }
  };
  const play = (a, b, n, tune) => new Promise(done => {
    if (!workers.length) start();
    waiting.set(++next, done);
    queue.push([next, a, b, n, tune]);
    workers.filter(w => w.idle).forEach(w => { w.idle = false; feed(w); });
  });
  const stop = () => workers.forEach(w => w.terminate());
  // 勝率：和局算半場
  const rate = r => (r[0] + r[1] / 2) / (r[0] + r[1] + r[2]) * 100;

  module.exports = { play, stop, rate, build };

  if (require.main === module) (async () => {
    const n = +process.argv[2] || 200;
    const show = r => `${rate(r).toFixed(0).padStart(3)}%  ${((r[3] + r[4]) / (r[0] + r[1] + r[2])).toFixed(1)}球`;
    console.log('— 陣型互打（列對欄的勝率，和局算一半）—');
    const keys = Object.keys(S.PRESETS);
    for (const a of keys) {
      const row = await Promise.all(keys.map(b => a === b ? null : play({ preset: a }, { preset: b }, n)));
      const real = row.filter(Boolean);
      console.log(a.padEnd(8), row.map((r, i) => `${keys[i]} ${r ? rate(r).toFixed(0).padStart(2) : '--'}`).join('  '),
        ' 平均', (real.reduce((s, r) => s + rate(r), 0) / real.length).toFixed(0));
    }
    console.log('— 球隊方針（只改一項，對上全部均衡）—');
    for (const key of ['mentality', 'press', 'passing', 'shooting']) {
      const rs = await Promise.all([0, 2].map(v => play({ policy: { [key]: v } }, {}, n)));
      console.log(key.padEnd(10), '選項0', show(rs[0]), '｜選項2', show(rs[1]));
    }
    console.log('— 範例積木（對上預設 AI）—');
    for (const [template, who] of [['striker', [4]], ['playmaker', [2, 3]], ['stopper', [1]], ['keeper', [0]]]) {
      console.log(template.padEnd(10), show(await play({ template, who }, {}, n)));
    }
    const spam = { holding: [['act', 'shoot']], mate: [], other: [['act', 'chase']] };
    console.log('亂射前鋒  ', show(await play({ program: spam }, {}, n)));
    console.log('— 能力配點（場上四人同一種，對上全部 3 分）—  順序：速度 力量 技術 防守');
    for (const stats of [[5, 1, 2, 2], [5, 2, 1, 2], [5, 2, 2, 1], [4, 1, 3, 3], [4, 3, 1, 3], [4, 3, 3, 1], [1, 5, 4, 4],
      [1, 4, 5, 4], [1, 4, 4, 5], [2, 5, 3, 3], [2, 3, 5, 3], [2, 3, 3, 5], [3, 5, 1, 3], [3, 3, 5, 1], [3, 1, 3, 5]]) {
      if (S.statCost(stats) > S.STAT_BUDGET) throw new Error('超出點數 ' + stats);
      console.log(stats.join(' '), show(await play({ stats }, {}, n)));
    }
    console.log('門將防守5 ', show(await play({ stats: [1, 3, 3, 5], who: [0] }, {}, n)));
    stop();
  })();
}
