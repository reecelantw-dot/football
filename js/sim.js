// 比賽模擬核心：不依賴 DOM，瀏覽器與 Node 都能執行。
(function (root) {
  'use strict';

  const Brain = typeof module !== 'undefined' ? require('./brain.js') : root.Brain;

  const W = 1150, H = 720, GOAL = 250;
  const PR = 15, BR = 8;                 // 球員、足球半徑
  const BOX_D = 130, BOX_H = 320;        // 禁區深度與高度
  const DT = 1 / 60;

  const ROLES = { GK: '門將', DF: '後衛', MF: '中場', FW: '前鋒' };

  // 站位以「進攻方向」表示：u = 0 自家球門、1 對方球門；v = 0..1 橫向
  // 五人制；1 號固定是門將
  const TEAM = 5;
  const PRESETS = {
    diamond: { name: '1-2-1 菱形', players: [['GK', 0.05, 0.5], ['DF', 0.21, 0.57], ['MF', 0.45, 0.14], ['MF', 0.56, 0.59], ['FW', 0.65, 0.73]] },
    box:     { name: '2-1-1 方陣', players: [['GK', 0.05, 0.5], ['DF', 0.21, 0.27], ['DF', 0.23, 0.86], ['MF', 0.54, 0.44], ['FW', 0.73, 0.46]] },
    attack:  { name: '壓上進攻',   players: [['GK', 0.06, 0.5], ['DF', 0.38, 0.77], ['MF', 0.43, 0.14], ['FW', 0.7, 0.23], ['FW', 0.66, 0.61]] },
    defend:  { name: '穩守反擊',   players: [['GK', 0.05, 0.5], ['DF', 0.22, 0.25], ['DF', 0.16, 0.86], ['MF', 0.5, 0.52], ['FW', 0.69, 0.4]] },
  };

  const LEVELS = {
    easy:   { think: .42, error: .13, speed: .93, tackle: .8,  save: .85 },
    normal: { think: .28, error: .07, speed: 1,   tackle: 1,   save: 1 },
    hard:   { think: .18, error: .035, speed: 1.06, tackle: 1.2, save: 1.08 },
  };

  // 球隊方針的數值（由 test/tune.js 搜尋出來；三個值依序對應介面的三個選項）
  const TUNE = {
    line: [.45, .66, .832],   // 逼搶線：球在對方進攻方向的這個位置以內才上前
    second: .819,              // 高位逼搶時，球超過這裡就派第二人
    pressSpeed: [.994, 1, .962],   // 搶球者速度（高位逼搶耗體力）
    pressTackle: [1.69, 1, 1.04],   // 在自家半場的抄截加成
    mentTackle: [1.185, 1, 1.043],  // 心態對自家半場抄截的影響
    mentRange: [-30, 0, 36],      // 心態對射門距離的影響
    shift: [-.082, 0, .065],     // 心態造成的站位前後移
    range: [240, 260, 275],    // AI 願意射門的距離
    need: [109, 110, 80],      // AI 傳球門檻（越低越常傳）
    eager: .3,                 // AI 射門意願：距離夠近到這個比例就射（越小越常射）
    tackle: 1.6,               // 每秒抄截機率
    keep: 1.12,                // 門將抱住球的基礎機率
    spread: .0009,             // 遠射偏移量
    force: .6,                 // 射門路線被擋時，距離小於射程的這個比例仍照射
    windup: .65,               // 控球多久後才能射門（秒）
    stat: [.022, .05, .2, .2],   // 每一點能力差距的影響：速度、力量、技術、防守
  };

  // 球員能力：每項 1-5，花費總和有上限；3 是標準值。速度最好用，所以每級要 2 點
  const STATS = [
    { name: '速度', cost: 2, tip: '跑得快' },
    { name: '力量', cost: 1, tip: '射門與解圍更有力，比較不容易被搶走球' },
    { name: '技術', cost: 1, tip: '傳球和射門更準' },
    { name: '防守', cost: 1, tip: '抄截成功率高；門將則是撲救能力' },
  ];
  const STAT_BASE = 3, STAT_MAX = 5, STAT_BUDGET = 15;
  const statCost = stats => stats.reduce((sum, v, i) => sum + v * STATS[i].cost, 0);
  // 能力倍率：3 分是 1，每多一分加 TUNE.stat[i]
  const boost = (p, i) => 1 + (p.stats[i] - STAT_BASE) * TUNE.stat[i];

  function makeTactics(key, extra) {
    return Object.assign({
      players: PRESETS[key].players.map(([role, u, v]) => ({ role, u, v })),
      mentality: 1,  // 0 保守 1 均衡 2 進攻
      press: 1,      // 0 退守 1 中場 2 高位
      passing: 1,    // 0 多盤帶 1 均衡 2 多傳球
      shooting: 1,   // 0 近射 1 均衡 2 遠射
    }, extra);
  }

  function aiTactics(level, rand) {
    const keys = level === 'hard' ? ['diamond', 'diamond', 'box'] : Object.keys(PRESETS);
    const key = keys[Math.floor(rand() * keys.length)];
    const pick = () => Math.floor(rand() * 3);
    const t = makeTactics(key, {
      mentality: key === 'attack' ? 2 : key === 'defend' ? 0 : 1,
      press: level === 'hard' ? 2 : pick(),
      passing: level === 'hard' ? 2 : pick(),
      shooting: level === 'hard' ? 1 : pick(),
    });
    t.preset = key;
    return t;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Math.sin / atan2 / hypot 等在不同瀏覽器可能有極小差異，連線對戰要求雙方結果完全相同，
  // 所以改用只靠四則運算與 sqrt 的版本（這些在 IEEE 754 下結果固定）。
  const PI = 3.141592653589793;
  const hypot = (x, y) => Math.sqrt(x * x + y * y);
  function sin(a) {
    a -= 2 * PI * Math.round(a / (2 * PI));
    if (a > PI / 2) a = PI - a;
    else if (a < -PI / 2) a = -PI - a;
    const q = a * a;
    return a * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156))))));
  }
  const cos = a => sin(a + PI / 2);
  function atan2(y, x) {
    if (!x && !y) return 0;
    const ax = Math.abs(x), ay = Math.abs(y);
    let t = Math.min(ax, ay) / Math.max(ax, ay);
    // 半角公式兩次，讓級數收斂得快
    t /= 1 + Math.sqrt(1 + t * t);
    t /= 1 + Math.sqrt(1 + t * t);
    const q = t * t;
    let a = 4 * t * (1 - q * (1 / 3 - q * (1 / 5 - q * (1 / 7 - q * (1 / 9 - q * (1 / 11 - q / 13))))));
    if (ay > ax) a = PI / 2 - a;
    if (x < 0) a = PI - a;
    return y < 0 ? -a : a;
  }
  const DRAG = 0.9859331;   // 約等於 exp(-0.85 / 60)

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const dist = (a, b) => hypot(a.x - b.x, a.y - b.y);

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }

  // 座標互換（兩隊互為 180 度鏡射）
  const toWorld = (team, u, v) => team === 0 ? { x: u * W, y: v * H } : { x: (1 - u) * W, y: (1 - v) * H };
  const uOf = (team, x) => team === 0 ? x / W : 1 - x / W;

  class Match {
    constructor(opts) {
      this.rand = mulberry32(opts.seed >>> 0);
      this.duration = opts.duration || 120;
      this.tactics = [opts.home, opts.away];
      const level = LEVELS[opts.level || 'normal'];
      this.skill = [LEVELS.normal, level];
      this.players = [];
      for (let team = 0; team < 2; team++) {
        this.tactics[team].players.forEach((s, i) => {
          this.players.push({ team, num: i + 1, role: s.role, su: s.u, sv: s.v,
            x: 0, y: 0, vx: 0, vy: 0, fx: team ? -1 : 1, fy: 0,
            cool: 0, stun: 0, think: 0, hold: 0, aim: null,
            program: s.program || null, order: null, label: '',
            stats: (s.stats || [3, 3, 3, 3]).slice() });
        });
      }
      this.ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, owner: null };
      this.score = [0, 0];
      const zero = () => ({ shots: 0, onTarget: 0, passes: 0, tackles: 0, saves: 0, poss: 0 });
      this.stats = [zero(), zero()];
      this.events = [];
      this.time = 0;
      this.half = 1;
      this.over = false;
      this.pause = 0;
      this.flash = null;
      this.lastTouch = null;
      this.pass = null;
      // 手動控制：null（全 AI）、'auto'（自動切換）或球員索引 0-4
      this.controls = (opts.controls || [null, null]).slice();
      this.active = [null, null];
      this.inputs = [null, null];
      this.kickoff(0);
    }

    name(p) { return (p.team ? '紅隊' : '藍隊') + p.num + '號' + ROLES[p.role]; }
    log(text, type) { this.events.push({ t: this.time, text, type: type || '' }); }

    kickoff(team) {
      let taker = null;
      for (const p of this.players) {
        const pos = toWorld(p.team, Math.min(p.su, .44), p.sv);
        Object.assign(p, { x: pos.x, y: pos.y, vx: 0, vy: 0, fx: p.team ? -1 : 1, fy: 0,
          cool: 0, stun: 0, think: 0, hold: 0, aim: null, order: null, label: '' });
        if (p.team === team && p.role !== 'GK' && (!taker || p.su > taker.su)) taker = p;
      }
      taker = taker || this.players.find(p => p.team === team);
      taker.x = W / 2 - (team ? -1 : 1) * (PR + 2);
      taker.y = H / 2;
      Object.assign(this.ball, { x: W / 2, y: H / 2, vx: 0, vy: 0, owner: taker });
      taker.think = .5;
      this.pass = null;
    }

    // inputs: [藍隊, 紅隊]，每個是 { x, y: -10..10, a, b: 這一幀是否按下 } 或 null
    step(inputs) {
      if (this.over) return;
      this.inputs = inputs || [null, null];
      if (this.pause > 0) {
        this.pause -= DT;
        if (this.pause <= 0 && this.next) { const f = this.next; this.next = null; this.flash = null; f(); }
        return;
      }
      this.time += DT;
      if (this.half === 1 && this.time >= this.duration / 2) {
        this.half = 2;
        this.log('中場休息 ' + this.score.join(' : '), 'whistle');
        this.wait(1.5, '中場休息', () => this.kickoff(1));
        return;
      }
      if (this.time >= this.duration) {
        this.time = this.duration;
        this.over = true;
        this.log('全場結束 ' + this.score.join(' : '), 'whistle');
        return;
      }
      this.pickActive(0); this.pickActive(1);
      const chasers = [this.chasers(0), this.chasers(1)];
      // 每幀隨機決定先後順序，避免固定讓某一隊先行動而佔便宜
      const order = this.rand() < .5 ? this.players : this.players.slice().reverse();
      for (const p of order) this.updatePlayer(p, chasers[p.team]);
      this.separate();
      this.updateBall();
    }

    pickActive(team) {
      const c = this.controls[team];
      const mates = this.players.filter(p => p.team === team);
      if (c === null) { this.active[team] = null; return; }
      if (c !== 'auto') { this.active[team] = mates[c]; return; }
      const b = this.ball, cur = this.active[team];
      // 門將持球由 AI 處理，避免玩家沒注意時球一直停在禁區
      if (b.owner && b.owner.team === team && b.owner.role !== 'GK') { this.active[team] = b.owner; return; }
      if (this.pass && this.pass.to.team === team && !b.owner) { this.active[team] = this.pass.to; return; }
      const near = mates.filter(p => p.role !== 'GK').sort((m, n) => dist(m, b) - dist(n, b));
      const input = this.inputs[team];
      if (input && input.b) this.active[team] = near[0] === cur ? near[1] : near[0];   // 手動換人
      else if (!cur || cur.role === 'GK' || dist(cur, b) > dist(near[0], b) + 130) this.active[team] = near[0];
    }

    // 手動球員的按鍵動作；回傳移動目標
    control(p) {
      const b = this.ball;
      const input = this.inputs[p.team] || { x: 0, y: 0 };
      const x = (input.x || 0) / 10, y = (input.y || 0) / 10;
      const len = hypot(x, y);
      p.order = null; p.label = '';
      if (b.owner === p) {
        p.hold += DT;
        if (input.a) {
          const aim = y ? { x: toWorld(p.team, 1, .5).x, y: H / 2 + Math.sign(y) * GOAL * .35 } : this.shotAim(p);
          this.shoot(p, aim);
        } else if (input.b) {
          let pick = null;
          if (len > .3) {
            let top = .5;   // 只傳給大致在搖桿方向上的隊友
            for (const m of this.players) {
              if (m.team !== p.team || m === p) continue;
              const d = dist(p, m) || 1;
              const align = ((m.x - p.x) * x + (m.y - p.y) * y) / (d * len);
              if (align > top) { top = align; pick = { m, d, lead: { x: m.x + m.vx * d / 500, y: m.y + m.vy * d / 500 } }; }
            }
          }
          pick = pick || this.findPass(p, 'best') || this.findPass(p, 'near');
          if (pick) this.passTo(p, pick);
        }
      } else if (input.a && p.cool <= 0 && b.owner && b.owner.team !== p.team && dist(p, b) < PR + BR + 26 &&
                 !(b.owner.role === 'GK' && this.inOwnBox(b.owner))) {
        // 出腳搶斷：成功率比被動抄截高，失敗要等一下
        p.cool = .6;
        if (this.rand() < .55 * boost(p, 3) * (2 - boost(b.owner, 1))) {
          const o = b.owner;
          this.stats[p.team].tackles++;
          o.stun = .45; o.cool = .7; o.hold = 0;
          p.cool = 0;
          this.take(p);
        }
      }
      const speed = b.owner === p ? 140 : 170;
      return { target: len > .15 ? { x: p.x + x / len * 80, y: p.y + y / len * 80 } : p, speed: speed * Math.min(1, len) };
    }

    wait(sec, text, then) { this.pause = sec; this.flash = text; this.next = then; }

    // 哪些球員要去搶球
    chasers(team) {
      const b = this.ball, set = new Set();
      if (b.owner && b.owner.team === team) return set;
      const t = this.tactics[team], ballU = uOf(team, b.x);
      const ahead = { x: b.x + b.vx * .25, y: b.y + b.vy * .25 };
      // 手動球員由玩家決定要不要搶，不佔用 AI 搶球名額
      const list = this.players.filter(p => p.team === team && p.role !== 'GK' && p.stun <= 0 && this.active[team] !== p)
        .sort((a, c) => dist(a, ahead) - dist(c, ahead));
      if (!list.length) return set;
      const line = TUNE.line[t.press];
      if (!b.owner || ballU < line || b.owner.hold > 2.5) set.add(list[0]);
      if (b.owner && t.press === 2 && list[1] && ballU > TUNE.second) set.add(list[1]);
      if (b.owner && ballU < .25 && list[1]) set.add(list[1]);
      return set;
    }

    updatePlayer(p, chasers) {
      p.cool = Math.max(0, p.cool - DT);
      p.stun = Math.max(0, p.stun - DT);
      p.think -= DT;
      const b = this.ball, sk = this.skill[p.team];
      let target, speed = 150, order = null;

      if (p.stun > 0) {
        target = p; speed = 0;
      } else if (this.active[p.team] === p && !(p.role === 'GK' && b.owner === p && p.hold > 5)) {
        ({ target, speed } = this.control(p));
      } else if (b.owner === p) {
        p.hold += DT;
        if (p.think <= 0) { p.think = sk.think; this.decide(p); if (b.owner !== p) return; }
        target = p.aim || toWorld(p.team, 1, .5);
        speed = 132;
      } else if (this.pass && this.pass.to === p && !b.owner) {
        target = { x: b.x + b.vx * .2, y: b.y + b.vy * .2 };
        speed = 172;
      } else if ((order = this.orderTarget(p))) {
        target = order.target;
        speed = order.speed;
      } else if (p.role === 'GK') {
        target = this.keeperTarget(p);
        speed = 142;
      } else if (chasers.has(p)) {
        const lead = b.owner ? .1 : .25;
        const v = b.owner || b;
        target = { x: b.x + v.vx * lead, y: b.y + v.vy * lead };
        speed = 164 * TUNE.pressSpeed[this.tactics[p.team].press];
      } else {
        if (p.think <= 0 || !p.aim) { p.think = sk.think * 1.5; p.aim = this.position(p); }
        target = p.aim;
      }

      const dx = target.x - p.x, dy = target.y - p.y, d = hypot(dx, dy);
      const want = d > 2 ? Math.min(speed * boost(p, 0) * (this.active[p.team] === p ? 1 : sk.speed), d * 5) : 0;
      const k = Math.min(1, DT * 9);
      p.vx += ((d ? dx / d * want : 0) - p.vx) * k;
      p.vy += ((d ? dy / d * want : 0) - p.vy) * k;
      p.x = clamp(p.x + p.vx * DT, PR, W - PR);
      p.y = clamp(p.y + p.vy * DT, PR, H - PR);
      const s = hypot(p.vx, p.vy);
      if (s > 10) { p.fx = p.vx / s; p.fy = p.vy / s; }
    }

    keeperTarget(p) {
      const b = this.ball, u = uOf(p.team, b.x);
      const inBox = u < BOX_D / W && Math.abs(b.y - H / 2) < BOX_H / 2;
      const speed = hypot(b.vx, b.vy);
      if (!b.owner && inBox && speed < 260) return b;
      if (b.owner && b.owner.team !== p.team && inBox && dist(p, b) < 90) return b;
      const gx = p.team ? W : 0;
      // 來球射向球門時，撲向預測落點
      if (!b.owner && speed > 200 && (gx - b.x) * b.vx > 0) {
        const t = (p.x - b.x) / b.vx;
        if (t > 0 && t < 1.2) return { x: p.x, y: clamp(b.y + b.vy * t, H / 2 - GOAL / 2, H / 2 + GOAL / 2) };
      }
      const depth = clamp(p.su * W, 25, 90);
      const dx = b.x - gx, dy = b.y - H / 2, d = hypot(dx, dy) || 1;
      return { x: gx + dx / d * depth, y: H / 2 + dy / d * depth * 1.6 };
    }

    // 無球跑位：以佈陣為基準，隨球移動，進攻時找空檔
    position(p) {
      const b = this.ball, t = this.tactics[p.team];
      const attacking = b.owner && b.owner.team === p.team;
      const ballU = uOf(p.team, b.x);
      const ballV = p.team ? 1 - b.y / H : b.y / H;
      const follow = { DF: .45, MF: .6, FW: .45 }[p.role] || .45;
      let u = p.su + (ballU - .45) * follow + TUNE.shift[t.mentality];
      u += attacking ? { DF: .08, MF: .15, FW: .2 }[p.role] : -.05 - (2 - t.press) * .04;
      const v = p.sv + (ballV - p.sv) * (attacking ? .08 : .3);
      u = clamp(u, .08, .92);
      if (!attacking) return toWorld(p.team, u, clamp(v, .08, .92));
      return this.openSpot(p, u, v);
    }

    // 在 (u, v) 附近挑一個離對手遠、傳球路線乾淨的點
    openSpot(p, u, v) {
      const b = this.ball;
      let best = null, bestScore = -Infinity;
      for (const du of [-.08, 0, .08]) {
        for (const dv of [-.2, 0, .2]) {
          const c = toWorld(p.team, clamp(u + du, .08, .92), clamp(v + dv, .08, .92));
          let open = 200, lane = 80;
          for (const o of this.players) {
            if (o.team === p.team) continue;
            open = Math.min(open, dist(o, c));
            lane = Math.min(lane, segDist(o, b, c));
          }
          const mate = this.players.filter(m => m.team === p.team && m !== p)
            .reduce((s, m) => Math.min(s, dist(m, c)), 250);
          const score = open + lane * 1.5 + mate * .6 - Math.abs(du) * 300 - Math.abs(dv) * 120;
          if (score > bestScore) { bestScore = score; best = c; }
        }
      }
      return best;
    }

    // 無球時依積木程式取得目標；程式沒指定行動就回傳 null（交給預設 AI）
    orderTarget(p) {
      if (!p.program) return null;
      const b = this.ball;
      const mine = b.owner && b.owner.team === p.team;
      if (p.orderThink === undefined || p.think <= 0 || p.orderMine !== mine) {
        p.orderThink = true;
        p.orderMine = mine;
        if (p.think <= 0) p.think = this.skill[p.team].think;
        const acts = Brain.run(p.program[mine ? 'mate' : 'other'], this.context(p));
        const a = acts.find(x => Brain.ACTIONS[x] && Brain.ACTIONS[x].off);
        p.order = a && a !== 'auto' ? a : null;
        p.label = p.order ? Brain.ACTIONS[p.order].label : '';
      }
      if (!p.order) return null;
      const u = uOf(p.team, b.x), own = toWorld(p.team, 0, .5);
      const foes = this.players.filter(o => o.team !== p.team);
      switch (p.order) {
        case 'chase': {
          const v = b.owner || b;
          return { target: { x: b.x + v.vx * .15, y: b.y + v.vy * .15 }, speed: 164 };
        }
        case 'retreat': {
          const to = toWorld(p.team, Math.max(.07, u * .5), .5);
          return { target: { x: to.x, y: (to.y + b.y) / 2 }, speed: 164 };
        }
        case 'mark': {
          const list = foes.filter(o => o !== b.owner && o.role !== 'GK')
            .sort((m, n) => dist(m, own) - dist(n, own));
          const before = this.players.filter(m => m.team === p.team && m.num < p.num && m.order === 'mark').length;
          const o = list[before % list.length] || foes[0];
          const d = dist(o, own) || 1;
          return { target: { x: o.x + (own.x - o.x) / d * 40, y: o.y + (own.y - o.y) / d * 40 }, speed: 160 };
        }
        case 'open': return { target: this.openSpot(p, uOf(p.team, p.x) * .4 + u * .6 + .12, p.sv), speed: 155 };
        case 'forward': return { target: this.openSpot(p, .82, p.sv), speed: 164 };
        case 'home': return { target: toWorld(p.team, p.su, p.sv), speed: 150 };
        case 'goal': return { target: toWorld(p.team, .06, .5 + ((p.team ? H - b.y : b.y) / H - .5) * .3), speed: 150 };
      }
      return null;
    }

    // 積木條件用的感測值（距離單位：公尺，場地長 100 公尺）
    context(p) {
      const b = this.ball, goal = toWorld(p.team, 1, .5);
      const foes = this.players.filter(o => o.team !== p.team);
      const mates = this.players.filter(m => m.team === p.team && m !== p);
      return {
        value: name => ({
          goalDist: dist(p, goal) / 10,
          foeDist: foes.reduce((s, o) => Math.min(s, dist(o, p)), 9999) / 10,
          ballDist: dist(p, b) / 10,
          timeLeft: this.duration - this.time,
          scoreDiff: this.score[p.team] - this.score[1 - p.team],
        })[name],
        test: name => {
          if (name === 'shotClear') return !this.shotBlocked(p, this.shotAim(p));
          if (name === 'openMate') return !!this.findPass(p, 'open');
          if (name === 'closest') return mates.every(m => m.role === 'GK' || dist(m, b) >= dist(p, b));
          const u = uOf(p.team, b.x);
          if (name === 'ballOwn') return u < .4;
          if (name === 'ballMid') return u >= .4 && u <= .6;
          if (name === 'ballOpp') return u > .6;
          return false;
        },
        random: () => this.rand() * 100,
      };
    }

    shotAim(p) {
      const goal = toWorld(p.team, 1, .5);
      const keeper = this.players.find(o => o.team !== p.team && o.role === 'GK');
      const side = keeper ? (keeper.y > H / 2 ? -1 : 1) : (p.y > H / 2 ? -1 : 1);
      return { x: goal.x, y: H / 2 + side * GOAL * .33 };
    }

    shotBlocked(p, aim) {
      const d = dist(p, toWorld(p.team, 1, .5));
      return this.players.some(o => o.team !== p.team && o.role !== 'GK' &&
        segDist(o, p, aim) < PR + BR + 4 && dist(o, p) < d);
    }

    windUp(p) {
      const goal = toWorld(p.team, 1, .5);
      const d = dist(p, goal) || 1;
      p.fx = (goal.x - p.x) / d; p.fy = (goal.y - p.y) / d;
      p.aim = { x: p.x, y: p.y };
      p.think = Math.min(p.think, TUNE.windup - p.hold);
    }

    shoot(p, aim) {
      const b = this.ball, goal = toWorld(p.team, 1, .5);
      // 離球門超過 18 公尺後，距離越遠偏得越多
      this.kick(p, aim || this.shotAim(p), 640 * boost(p, 1), Math.max(0, dist(p, goal) - 180) * TUNE.spread);
      this.stats[p.team].shots++;
      const y = b.y + b.vy * ((goal.x - b.x) / (b.vx || 1));
      if (Math.abs(y - H / 2) < GOAL / 2) this.stats[p.team].onTarget++;
      this.shot = p;
      this.log(this.name(p) + ' 起腳射門！');
    }

    // kind: best 綜合最佳、open 最空、front 最前、near 最近、back 後方
    findPass(p, kind) {
      const foes = this.players.filter(o => o.team !== p.team);
      const pressure = foes.reduce((s, o) => Math.min(s, dist(o, p)), 999);
      let best = null, bestScore = -Infinity;
      for (const m of this.players) {
        if (m.team !== p.team || m === p) continue;
        const d = dist(p, m);
        if (d < 70) continue;
        const lead = { x: m.x + m.vx * d / 500, y: m.y + m.vy * d / 500 };
        let lane = 120, open = 150;
        for (const o of foes) {
          lane = Math.min(lane, segDist(o, p, lead));
          open = Math.min(open, dist(o, lead));
        }
        if (lane < PR + BR + 6) continue;
        const gain = uOf(p.team, lead.x) - uOf(p.team, p.x);
        let score;
        if (kind === 'open') { if (open < 60) continue; score = open + lane - (m.role === 'GK' ? 200 : 0); }
        else if (kind === 'front') { if (m.role === 'GK' || gain < .08) continue; score = uOf(p.team, m.x) * 1000; }
        else if (kind === 'near') score = -d;
        else if (kind === 'back') { if (gain > -.03) continue; score = open + lane; }
        else {
          score = lane * .7 + open * .5 + gain * 260 - d * .08;
          if (m.role === 'GK') score -= pressure < 60 ? 70 : 220;
        }
        if (score > bestScore) { bestScore = score; best = { m, lead, d, score }; }
      }
      return best;
    }

    passTo(p, pick) {
      this.kick(p, pick.lead, clamp(pick.d * 1.15 + 180, 280, 600));
      this.pass = { from: p, to: pick.m };
    }

    // 盤帶：往指定目標，在數個方向中找最空又能前進的
    dribble(p, toward) {
      const foes = this.players.filter(o => o.team !== p.team);
      let aim = toward, top = -Infinity;
      const base = atan2(toward.y - p.y, toward.x - p.x);
      for (const off of [0, .5, -.5, 1.1, -1.1, 1.8, -1.8, Math.PI]) {
        const a = base + off;
        const c = { x: p.x + cos(a) * 90, y: p.y + sin(a) * 90 };
        if (c.x < 25 || c.x > W - 25 || c.y < 25 || c.y > H - 25) continue;
        const room = foes.reduce((s, o) => Math.min(s, segDist(o, p, c)), 110);
        const score = room * 1.4 - Math.abs(off) * 45;
        if (score > top) { top = score; aim = c; }
      }
      p.aim = aim;
    }

    clearBall(p) {
      this.kick(p, toWorld(p.team, .8, this.rand() < .5 ? .15 : .85), 620 * boost(p, 1));
    }

    // 執行持球行動；做不到時回傳 false，讓程式繼續看下一塊積木
    perform(p, act) {
      if (act === 'shoot') {
        // 起腳需要時間：面向球門站定，這段期間可能被搶
        if (p.hold < TUNE.windup) { this.windUp(p); return true; }
        this.shoot(p);
        return true;
      }
      if (act === 'clear') { this.clearBall(p); return true; }
      if (act.startsWith('pass_')) {
        const pick = this.findPass(p, act.slice(5));
        if (!pick) return false;
        this.passTo(p, pick);
        return true;
      }
      if (act === 'dribble') { this.dribble(p, toWorld(p.team, 1, .5)); return true; }
      if (act === 'dribble_left') { this.dribble(p, toWorld(p.team, Math.min(.95, uOf(p.team, p.x) + .2), .12)); return true; }
      if (act === 'dribble_right') { this.dribble(p, toWorld(p.team, Math.min(.95, uOf(p.team, p.x) + .2), .88)); return true; }
      if (act === 'dribble_safe') {
        const o = this.players.filter(x => x.team !== p.team).sort((m, n) => dist(m, p) - dist(n, p))[0];
        this.dribble(p, { x: clamp(p.x * 2 - o.x, 40, W - 40), y: clamp(p.y * 2 - o.y, 40, H - 40) });
        return true;
      }
      return false;
    }

    decide(p) {
      const t = this.tactics[p.team];

      if (p.program) {
        // 剛拿到球先停一下，避免一碰球就踢出
        if (p.hold < .12) return;
        for (const act of Brain.run(p.program.holding, this.context(p))) {
          if (act === 'auto') break;
          if (this.perform(p, act)) { p.label = Brain.ACTIONS[act].label; return; }
        }
      }
      p.label = '';

      const goal = toWorld(p.team, 1, .5);
      const foes = this.players.filter(o => o.team !== p.team);
      const pressure = foes.reduce((s, o) => Math.min(s, dist(o, p)), 999);
      const dGoal = dist(p, goal);

      // 射門
      const range = TUNE.range[t.shooting] + TUNE.mentRange[t.mentality];
      if (dGoal < range && p.hold > .15) {
        const chance = 1 - dGoal / range;
        // 先看門將遠側的角，被擋住就換另一個角；兩邊都被擋但夠近時照射
        const first = this.shotAim(p), second = { x: first.x, y: H - first.y };
        const aim = !this.shotBlocked(p, first) ? first : !this.shotBlocked(p, second) ? second
          : dGoal < range * TUNE.force ? first : null;
        if (aim && (chance > TUNE.eager || pressure < 60 || this.rand() < .25)) {
          if (p.hold < TUNE.windup) { this.windUp(p); return; }
          this.shoot(p, aim);
          return;
        }
      }

      // 傳球
      const best = this.findPass(p, 'best');
      const need = TUNE.need[t.passing] - (pressure < 75 ? 75 : 0) - (p.role === 'GK' ? 120 : 0) - p.hold * 18;
      if (best && best.score > need && p.hold > .2) {
        this.passTo(p, best);
        return;
      }
      if (p.role === 'GK' && (p.hold > .8 || pressure < 70)) {
        this.clearBall(p);
        return;
      }

      this.dribble(p, goal);
    }

    kick(p, target, power, spread) {
      const b = this.ball;
      const a = atan2(target.y - p.y, target.x - p.x) + (this.rand() - .5) * 2 * (this.skill[p.team].error + (spread || 0)) * Math.max(.2, 2 - boost(p, 2));
      b.owner = null;
      b.x = p.x + cos(a) * (PR + BR);
      b.y = p.y + sin(a) * (PR + BR);
      b.vx = cos(a) * power;
      b.vy = sin(a) * power;
      p.fx = cos(a); p.fy = sin(a);
      p.cool = .4; p.hold = 0; p.aim = null;
      this.lastTouch = p;
      this.pass = null;
      this.shot = null;
    }

    take(p) {
      const b = this.ball;
      if (this.pass && this.pass.from.team === p.team && this.pass.from !== p) this.stats[p.team].passes++;
      this.pass = null; this.shot = null;
      b.owner = p; b.vx = b.vy = 0;
      p.hold = 0; p.aim = null;
      p.think = this.skill[p.team].think * .6;
      this.lastTouch = p;
    }

    separate() {
      const ps = this.players;
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], b = ps[j];
          const d = dist(a, b), min = PR * 2;
          if (d < min && d > 0) {
            const push = (min - d) / 2, nx = (b.x - a.x) / d, ny = (b.y - a.y) / d;
            a.x -= nx * push; a.y -= ny * push;
            b.x += nx * push; b.y += ny * push;
          }
        }
      }
    }

    inOwnBox(p) {
      return uOf(p.team, p.x) < BOX_D / W && Math.abs(p.y - H / 2) < BOX_H / 2;
    }

    updateBall() {
      const b = this.ball;
      if (b.owner) {
        const o = b.owner;
        this.stats[o.team].poss += DT;
        b.x = clamp(o.x + o.fx * (PR + BR - 3), BR, W - BR);
        b.y = clamp(o.y + o.fy * (PR + BR - 3), BR, H - BR);
        // 抄截（門將在禁區持球受保護）
        if (o.role === 'GK' && this.inOwnBox(o)) return;
        const tacklers = this.rand() < .5 ? this.players : this.players.slice().reverse();
        for (const p of tacklers) {
          if (p.team === o.team || p.stun > 0 || p.cool > 0) continue;
          // 抱球太久的人，從背後貼上去也能搶（否則站著背對對手就永遠搶不到）
          if (dist(p, b) > PR + BR + 6 && !(o.hold > 1.5 && dist(p, o) < PR * 2 + 4)) continue;
          const own = this.tactics[p.team];
          const bonus = uOf(p.team, b.x) < .5 ? TUNE.pressTackle[own.press] * TUNE.mentTackle[own.mentality] : 1;
          if (this.rand() < TUNE.tackle * this.skill[p.team].tackle * bonus * boost(p, 3) * (2 - boost(o, 1)) * DT) {
            this.stats[p.team].tackles++;
            o.stun = .45; o.cool = .7; o.hold = 0;
            this.take(p);
            return;
          }
        }
        return;
      }

      b.x += b.vx * DT; b.y += b.vy * DT;
      b.vx *= DRAG; b.vy *= DRAG;

      // 觸球
      const speed = hypot(b.vx, b.vy);
      const near = this.players.filter(p => p.cool <= 0 && p.stun <= 0)
        .map(p => ({ p, d: dist(p, b), keeper: p.role === 'GK' && this.inOwnBox(p) }))
        .filter(o => o.d < PR + BR + (o.keeper ? 11 + (o.p.stats[3] - STAT_BASE) * 2 : 1))
        .sort((a, c) => a.d - c.d)[0];
      if (near) {
        const p = near.p;
        const isShot = this.shot && this.shot.team !== p.team;
        if (near.keeper && isShot) {
          this.stats[p.team].saves++;
          const hold = clamp((TUNE.keep - speed / 900) * this.skill[p.team].save * boost(p, 3), .15, .95);
          if (this.rand() < hold) {
            this.log(this.name(p) + ' 沒收了射門', 'save');
            this.take(p);
          } else {
            this.log(this.name(p) + ' 把球擋出！', 'save');
            this.deflect(p, speed * .45);
          }
        } else if (speed < 430 || near.keeper || (this.pass && this.pass.to === p)) {
          this.take(p);
        } else {
          this.deflect(p, speed * .4);
        }
        if (b.owner) return;
      }

      // 邊界反彈與進球
      const inMouth = Math.abs(b.y - H / 2) < GOAL / 2 - BR;
      if (b.x < BR || b.x > W - BR) {
        if (inMouth) {
          if (b.x < -BR || b.x > W + BR) this.goal(b.x < W / 2 ? 1 : 0);
          return;
        }
        // 射偏出底線：球門球，不再彈回場內讓射門方撿
        const defend = b.x < W / 2 ? 0 : 1;
        if (this.shot && this.shot.team !== defend) { this.goalKick(defend); return; }
        b.x = clamp(b.x, BR, W - BR); b.vx *= -.65;
      }
      if (b.y < BR || b.y > H - BR) { b.y = clamp(b.y, BR, H - BR); b.vy *= -.65; }
    }

    deflect(p, speed) {
      const b = this.ball;
      const a = atan2(b.y - p.y, b.x - p.x) + (this.rand() - .5) * 1.4;
      b.vx = cos(a) * speed; b.vy = sin(a) * speed;
      p.cool = .35;
      this.lastTouch = p; this.pass = null; this.shot = null;
    }

    goalKick(team) {
      const b = this.ball;
      const keeper = this.players.find(p => p.team === team && p.role === 'GK');
      const spot = toWorld(team, .05, .5);
      Object.assign(keeper, { x: spot.x, y: spot.y, vx: 0, vy: 0, fx: team ? -1 : 1, fy: 0, stun: 0, cool: 0 });
      // 對方退出禁區
      for (const p of this.players) {
        if (p.team !== team && uOf(team, p.x) < (BOX_D + 40) / W && Math.abs(p.y - H / 2) < BOX_H / 2 + 40) {
          p.x = toWorld(team, (BOX_D + 40) / W, .5).x;
        }
      }
      this.take(keeper);
      b.x = keeper.x + keeper.fx * (PR + BR - 3); b.y = keeper.y;
      keeper.think = .6;
      this.wait(.8, '球門球', () => {});
    }

    goal(team) {
      this.score[team]++;
      const p = this.lastTouch;
      const who = p ? this.name(p) + (p.team !== team ? '（烏龍球）' : '') : '';
      this.log('⚽ 進球！' + who + '　' + this.score.join(' : '), 'goal');
      this.ball.vx = this.ball.vy = 0;
      this.shot = null;
      this.wait(1.8, team ? '紅隊進球！' : '藍隊進球！', () => this.kickoff(1 - team));
    }

    runToEnd() { while (!this.over) this.step(); }
  }

  const api = { math: { sin, cos, atan2 }, TEAM, TUNE, STATS, STAT_MAX, STAT_BUDGET, statCost, Match, PRESETS, ROLES, LEVELS, makeTactics, aiTactics, mulberry32, W, H, GOAL, PR, BR, BOX_D, BOX_H, DT };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sim = api;
})(typeof window !== 'undefined' ? window : globalThis);
