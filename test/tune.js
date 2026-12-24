// 用法：node test/tune.js [分鐘]　隨機搜尋球隊方針數值，讓每個選項對上「均衡」都接近五成勝率
const { play, stop, rate } = require('./matrix.js');
const S = require('../js/sim.js');

const MINUTES = +process.argv[2] || 8, N = 240;
const BOUNDS = {
  'line.0': [.45, .72], 'line.1': [.62, .85], 'line.2': [.75, 1.01], second: [.3, .9],
  'pressSpeed.0': [.95, 1.1], 'pressSpeed.2': [.84, 1], 'pressTackle.0': [1, 1.8], 'pressTackle.2': [.6, 1.05],
  'shift.0': [-.09, -.01], 'shift.2': [.01, .1], 'range.0': [180, 260], 'range.2': [270, 380],
  'need.0': [105, 200], 'need.2': [60, 110],
  'mentTackle.0': [1, 1.6], 'mentTackle.2': [.7, 1.05], 'mentRange.0': [-30, 30], 'mentRange.2': [0, 60],
};
const clone = o => JSON.parse(JSON.stringify(o));
const set = (t, key, v) => { const [k, i] = key.split('.'); if (i === undefined) t[k] = v; else t[k][+i] = v; };
const get = (t, key) => { const [k, i] = key.split('.'); return i === undefined ? t[k] : t[k][+i]; };

async function score(tune) {
  const cases = [];
  for (const key of ['mentality', 'press', 'passing', 'shooting']) for (const v of [0, 2]) cases.push({ [key]: v });
  const rs = await Promise.all(cases.map(policy => play({ policy }, {}, N, tune)));
  const rates = rs.map(rate);
  // 進球太少的對戰扣分，避免靠大量平手達成「平衡」
  const goals = rs.map(r => (r[3] + r[4]) / N);
  return { rates, goals, loss: rates.reduce((s, r, i) => s + (r - 50) ** 2 + Math.min(0, goals[i] - 2.5) ** 2 * 80, 0) };
}

(async () => {
  let best = clone(S.TUNE), cur = await score(best);
  const rand = S.mulberry32(42), end = Date.now() + MINUTES * 60000, keys = Object.keys(BOUNDS);
  console.log('起點', cur.rates.map(r => r.toFixed(0)).join(' '), cur.loss.toFixed(0));
  let tries = 0;
  while (Date.now() < end) {
    const t = clone(best);
    for (let k = 0, n = 1 + Math.floor(rand() * 3); k < n; k++) {
      const key = keys[Math.floor(rand() * keys.length)], [a, b] = BOUNDS[key];
      const v = Math.min(b, Math.max(a, get(t, key) + (rand() - .5) * (b - a) * .7));
      set(t, key, Math.round(v * 1000) / 1000);
    }
    const r = await score(t);
    tries++;
    if (r.loss < cur.loss) {
      best = t; cur = r;
      console.log('第', tries, '次', r.rates.map(x => x.toFixed(0)).join(' '), r.loss.toFixed(0), JSON.stringify(best));
    }
  }
  console.log('結果', JSON.stringify(best));
  stop();
})();
