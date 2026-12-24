// 連線對戰的資料格式、檢查與交換流程。不依賴 DOM 或 PeerJS，可在 Node 測試。
(function (root) {
  'use strict';
  const Brain = typeof module !== 'undefined' ? require('./brain.js') : root.Brain;
  const Sim = typeof module !== 'undefined' ? require('./sim.js') : root.Sim;

  const VERSION = 4;            // 模擬邏輯有變動就要加一
  const MAX_MESSAGE = 40000;
  const MAX_NODES = 400, MAX_DEPTH = 24;
  const DURATIONS = [60, 120, 240];

  const fail = msg => { throw new Error(msg); };
  const has = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
  const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b ? v : fail('數值超出範圍');
  const real = (v, a, b) => Number.isFinite(v) && v >= a && v <= b ? v : fail('數值超出範圍');
  const list = v => Array.isArray(v) ? v : fail('資料格式錯誤');

  function cleanExpr(e, budget, depth) {
    if (e === null) return null;
    if (--budget.n < 0 || depth > MAX_DEPTH) fail('積木程式太大');
    list(e);
    const sub = x => cleanExpr(x, budget, depth + 1);
    switch (e[0]) {
      case 'num': return ['num', real(e[1], -1e9, 1e9)];
      case 'chance': return ['chance', real(e[1], -1e9, 1e9)];
      case 'val': return has(Brain.VALUES, e[1]) ? ['val', e[1]] : fail('未知的感測值');
      case 'test': return has(Brain.TESTS, e[1]) ? ['test', e[1]] : fail('未知的條件');
      case 'not': return ['not', sub(e[1])];
      case 'and': case 'or': return [e[0], sub(e[1]), sub(e[2])];
      case 'cmp': return ['EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE'].includes(e[1])
        ? ['cmp', e[1], sub(e[2]), sub(e[3])] : fail('未知的比較');
      default: return fail('未知的積木');
    }
  }

  function cleanNodes(nodes, budget, depth) {
    if (depth > MAX_DEPTH) fail('積木程式太深');
    return list(nodes).map(n => {
      if (--budget.n < 0) fail('積木程式太大');
      list(n);
      if (n[0] === 'act') return has(Brain.ACTIONS, n[1]) ? ['act', n[1]] : fail('未知的行動');
      if (n[0] !== 'if') fail('未知的積木');
      return ['if', list(n[1]).map(branch => {
        if (--budget.n < 0) fail('積木程式太大');
        list(branch);
        return [cleanExpr(branch[0], budget, depth + 1), cleanNodes(branch[1], budget, depth + 1)];
      }), cleanNodes(n[2], budget, depth + 1)];
    });
  }

  // 只挑出認得的欄位重新組一份，雙方都用這份資料開賽
  function sanitize(data) {
    if (!data || typeof data !== 'object') fail('資料格式錯誤');
    if (data.version !== VERSION) fail('雙方遊戲版本不同，請兩邊都重新整理網頁');
    const t = data.tactics || fail('資料格式錯誤');
    const players = list(t.players);
    if (players.length !== Sim.TEAM) fail('球員人數錯誤');
    if (players.some((p, i) => !p || (p.role === 'GK') !== (i === 0))) fail('門將必須是 1 號');
    const control = data.control === null || data.control === 'auto' ? data.control : int(data.control, 0, Sim.TEAM - 1);
    return {
      version: VERSION,
      control,
      duration: DURATIONS.includes(data.duration) ? data.duration : fail('比賽長度錯誤'),
      tactics: {
        mentality: int(t.mentality, 0, 2), press: int(t.press, 0, 2),
        passing: int(t.passing, 0, 2), shooting: int(t.shooting, 0, 2),
        players: players.map(p => {
          if (!p || !has(Sim.ROLES, p.role)) fail('球員角色錯誤');
          let program = null;
          if (p.program) {
            const budget = { n: MAX_NODES };
            program = {};
            for (const k of ['holding', 'mate', 'other']) program[k] = cleanNodes(p.program[k], budget, 0);
          }
          const stats = list(p.stats).map(v => int(v, 1, Sim.STAT_MAX));
          if (stats.length !== Sim.STATS.length) fail('球員能力錯誤');
          if (Sim.statCost(stats) > Sim.STAT_BUDGET) fail('球員能力點數超過上限');
          return { role: p.role, u: real(p.u, .02, .75), v: real(p.v, .04, .96), stats, program };
        }),
      },
    };
  }

  // tactics 是介面上的佈陣（含 Blockly 存檔 code）
  function makePayload(tactics, duration, control) {
    const raw = {
      version: VERSION, duration, control: control === undefined ? null : control,
      tactics: Object.assign({}, tactics, {
        players: tactics.players.map(p => ({ role: p.role, u: p.u, v: p.v, stats: p.stats || [3, 3, 3, 3],
          program: Brain.compile(p.code) })),
      }),
    };
    const clean = sanitize(JSON.parse(JSON.stringify(raw)));
    if (JSON.stringify(clean).length > MAX_MESSAGE - 500) fail('積木程式太大，請刪掉一些積木');
    return clean;
  }

  async function sha256(text) {
    const buf = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  }
  function randomHex(bytes) {
    return Array.from(root.crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('');
  }

  // 交換流程：雙方先送「指紋」(commit)，兩邊都送出後才公開戰術(reveal)。
  // 因此沒人能先看對手佈陣，也沒人能挑隨機種子。
  class Session {
    constructor({ host, send, onStart, onPeerReady, onError, onLive }) {
      Object.assign(this, { host, send, onStart, onPeerReady, onError, onLive });
      this.queue = Promise.resolve();
      this.reset();
    }

    reset() { this.mine = null; this.theirCommit = null; this.revealed = false; }

    // 所有步驟排隊執行，避免非同步雜湊造成順序錯亂
    run(task) {
      this.queue = this.queue.then(task).catch(e => this.onError(e.message));
      return this.queue;
    }

    ready(payload) {
      return this.run(async () => {
        if (this.mine) return;
        const salt = randomHex(16);
        this.mine = { payload, salt };
        this.send({ type: 'commit', hash: await sha256(JSON.stringify(payload) + salt) });
        this.reveal();
      });
    }

    reveal() {
      if (!this.mine || !this.theirCommit || this.revealed) return;
      this.revealed = true;
      this.send({ type: 'reveal', payload: this.mine.payload, salt: this.mine.salt });
    }

    receive(msg) {
      return this.run(async () => {
        if (!msg || typeof msg !== 'object' || JSON.stringify(msg).length > MAX_MESSAGE) fail('收到無法辨識的資料');
        if (msg.type === 'commit') {
          if (this.theirCommit || !/^[0-9a-f]{64}$/.test(msg.hash)) fail('收到無法辨識的資料');
          this.theirCommit = msg.hash;
          this.onPeerReady();
          this.reveal();
        } else if (msg.type === 'input' || msg.type === 'quit') {
          // 比賽中的按鍵；跟其他訊息排同一個佇列，保證在開賽之後才處理
          if (!/^[0-9A-F]{6}$/.test(msg.id)) fail('收到無法辨識的資料');
          if (msg.type === 'input') {
            int(msg.f, 0, 1e6); int(msg.x, -10, 10); int(msg.y, -10, 10);
            if (typeof msg.a !== 'boolean' || typeof msg.b !== 'boolean') fail('收到無法辨識的資料');
          }
          if (this.onLive) this.onLive(msg);
        } else if (msg.type === 'reveal') {
          if (!this.revealed || !/^[0-9a-f]{32}$/.test(msg.salt)) fail('收到無法辨識的資料');
          const payload = sanitize(msg.payload);
          if (await sha256(JSON.stringify(payload) + msg.salt) !== this.theirCommit) fail('對手的戰術與指紋不符');
          const theirs = { payload, salt: msg.salt };
          const [home, away] = this.host ? [this.mine, theirs] : [theirs, this.mine];
          const hash = await sha256(JSON.stringify([home, away]));
          this.reset();
          this.onStart({
            home: home.payload.tactics, away: away.payload.tactics,
            duration: home.payload.duration,            // 比賽長度由房主決定
            seed: parseInt(hash.slice(0, 8), 16), level: 'normal',
            controls: [home.payload.control, away.payload.control],
          }, hash.slice(0, 6).toUpperCase());
        } else fail('收到無法辨識的資料');
      });
    }
  }

  // 連線手動對戰：雙方跑同一份模擬，每一幀都拿到對方按鍵後才往下算
  const TICKS = 3, DELAY = 4;    // 一幀 = 3 個模擬步（50ms）；按鍵延後 4 幀生效
  const idle = () => ({ x: 0, y: 0, a: false, b: false });

  class Lockstep {
    constructor({ side, manual, id, send }) {
      Object.assign(this, { side, id, send });
      this.manual = manual.slice();        // [藍隊是否手動, 紅隊是否手動]
      this.tick = 0;
      this.frames = [new Map(), new Map()];
      for (let t = 0; t < 2; t++) for (let f = 0; f < DELAY; f++) this.frames[t].set(f, idle());
    }

    receive(msg) {
      if (msg.id !== this.id) return;
      if (msg.type === 'quit') this.manual[1 - this.side] = false;
      else if (msg.f < this.tick / TICKS + 200) this.frames[1 - this.side].set(msg.f, { x: msg.x, y: msg.y, a: msg.a, b: msg.b });
    }

    // 算一步；缺對方按鍵時回傳 false。sample() 取得本機按鍵
    step(match, sample) {
      const f = Math.floor(this.tick / TICKS), first = this.tick % TICKS === 0;
      const inputs = [null, null];
      for (let t = 0; t < 2; t++) {
        if (!this.manual[t]) continue;
        const v = this.frames[t].get(f);
        if (!v) return false;
        inputs[t] = first ? v : { x: v.x, y: v.y, a: false, b: false };
      }
      if (first && this.manual[this.side]) {
        const v = sample();
        this.frames[this.side].set(f + DELAY, v);
        this.send(Object.assign({ type: 'input', id: this.id, f: f + DELAY }, v));
      }
      match.step(inputs);
      this.tick++;
      return true;
    }
  }

  const api = { VERSION, sanitize, makePayload, Session, Lockstep, randomHex };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Net = api;
})(typeof window !== 'undefined' ? window : globalThis);
