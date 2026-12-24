// 用法：node test/formations.js [分鐘]　隨機搜尋各陣型站位，讓陣型互打接近五成
const { play, stop, rate } = require('./matrix.js');
const S = require('../js/sim.js');

const MINUTES = +process.argv[2] || 8, N = 200;
const U = { DF: [.15, .38], MF: [.36, .56], FW: [.52, .76] };   // 各角色的合理前後範圍
const keys = Object.keys(S.PRESETS);
const clone = o => JSON.parse(JSON.stringify(o));
const pairs = keys.flatMap((a, i) => keys.slice(i + 1).map(b => [a, b]));

(async () => {
  let best = Object.fromEntries(keys.map(k => [k, clone(S.PRESETS[k].players)]));
  const GOALS = 3.5;    // 兩隊合計的目標進球數；沒有這一項會搜到「大家都踢不進」的假平衡
  const run = async (form, only, prev) => {
    const list = await Promise.all(pairs.map(([a, b], i) => prev && a !== only && b !== only ? prev.list[i]
      : play({ players: form[a] }, { players: form[b] }, N).then(r => [rate(r), (r[3] + r[4]) / N])));
    const rates = list.map(x => x[0]);
    const loss = list.reduce((s, [r, g]) => s + (r - 50) ** 2 + Math.min(0, g - GOALS) ** 2 * 60, 0);
    return { list, rates, loss };
  };
  let cur = await run(best);
  const show = () => pairs.map(([a, b], i) => `${a}-${b}:${cur.rates[i].toFixed(0)}(${cur.list[i][1].toFixed(1)}球)`).join(' ');
  console.log('起點', show());
  const rand = S.mulberry32(7), end = Date.now() + MINUTES * 60000;
  while (Date.now() < end) {
    const form = clone(best);
    // 優先調整偏差最大的陣型
    const off = keys.map(k => pairs.reduce((s, p, i) => s + (p.includes(k) ? Math.abs(cur.rates[i] - 50) : 0), 1));
    let pick = rand() * off.reduce((a, b) => a + b), k = 0;
    while ((pick -= off[k]) > 0) k++;
    const key = keys[k];
    for (let c = 0, n = 1 + Math.floor(rand() * 2); c < n; c++) {
      const p = form[key][1 + Math.floor(rand() * 4)];
      const [lo, hi] = U[p[0]];
      p[1] = Math.round(Math.min(hi, Math.max(lo, p[1] + (rand() - .5) * .2)) * 100) / 100;
      p[2] = Math.round(Math.min(.86, Math.max(.14, p[2] + (rand() - .5) * .34)) * 100) / 100;
    }
    const r = await run(form, key, cur);
    if (r.loss < cur.loss) { best = form; cur = r; console.log(show(), JSON.stringify(best[key]), key); }
  }
  console.log('結果', JSON.stringify(best));
  stop();
})();
