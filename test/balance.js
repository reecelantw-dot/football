// 用法：node test/balance.js [場數]
const S = require('../js/sim.js');
const N = +process.argv[2] || 60;

function run(label, homeKey, level, extra) {
  const tot = { g: [0, 0], w: 0, d: 0, l: 0, shots: [0, 0], saves: [0, 0], passes: [0, 0], tackles: [0, 0] };
  for (let i = 0; i < N; i++) {
    const rand = S.mulberry32(i + 1);
    const m = new S.Match({ seed: i * 7919 + 3, duration: 120, level,
      home: S.makeTactics(homeKey, extra), away: S.aiTactics(level, rand) });
    m.runToEnd();
    for (let t = 0; t < 2; t++) {
      tot.g[t] += m.score[t];
      for (const k of ['shots', 'saves', 'passes', 'tackles']) tot[k][t] += m.stats[t][k];
    }
    tot[m.score[0] > m.score[1] ? 'w' : m.score[0] < m.score[1] ? 'l' : 'd']++;
    if (![m.ball.x, m.ball.y, ...m.players.flatMap(p => [p.x, p.y])].every(Number.isFinite)) throw new Error('NaN');
  }
  const avg = a => a.map(x => (x / N).toFixed(1)).join(':');
  console.log(label.padEnd(18), `勝${tot.w} 和${tot.d} 負${tot.l}`, '進球', avg(tot.g), '射門', avg(tot.shots),
    '撲救', avg(tot.saves), '傳球', avg(tot.passes), '抄截', avg(tot.tackles));
}

for (const level of ['easy', 'normal', 'hard']) run('balanced vs ' + level, 'balanced', level);
for (const k of ['attack', 'defend', 'allout']) run(k + ' vs normal', k, 'normal');

// 積木範例程式：確認能編譯、能跑完
const B = require('../js/brain.js');
for (const key of Object.keys(B.TEMPLATES)) {
  const program = B.compile(B.TEMPLATES[key].state);
  const t = S.makeTactics('balanced');
  t.players.forEach(p => { if (p.role !== 'GK') p.program = program; });
  run('全隊:' + key, 'balanced', 'normal', { players: t.players });
}
{
  const t = S.makeTactics('balanced');
  t.players[1].program = B.compile(B.TEMPLATES.stopper.state);
  t.players[2].program = B.compile(B.TEMPLATES.striker.state);
  run('後衛+射手', 'balanced', 'normal', { players: t.players });
}
{
  const t = S.makeTactics('balanced');
  t.players[0].program = B.compile(B.TEMPLATES.keeper.state);
  run('清道夫門將', 'balanced', 'normal', { players: t.players });
}
