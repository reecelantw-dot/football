// 連線對戰的資料格式、檢查與交換流程。不依賴 DOM 或 PeerJS，可在 Node 測試。
(function (root) {
  'use strict';
  const Brain = typeof module !== 'undefined' ? require('./brain.js') : root.Brain;
  const Sim = typeof module !== 'undefined' ? require('./sim.js') : root.Sim;

  const VERSION = 1;            // 模擬邏輯有變動就要加一
  const MAX_MESSAGE = 20000;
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
    if (players.length !== 3) fail('球員人數錯誤');
    if (players.filter(p => p && p.role === 'GK').length > 1) fail('門將超過一位');
    return {
      version: VERSION,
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
          return { role: p.role, u: real(p.u, .02, .75), v: real(p.v, .04, .96), program };
        }),
      },
    };
  }

  // tactics 是介面上的佈陣（含 Blockly 存檔 code）
  function makePayload(tactics, duration) {
    const raw = {
      version: VERSION, duration,
      tactics: Object.assign({}, tactics, {
        players: tactics.players.map(p => ({ role: p.role, u: p.u, v: p.v, program: Brain.compile(p.code) })),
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
    constructor({ host, send, onStart, onPeerReady, onError }) {
      Object.assign(this, { host, send, onStart, onPeerReady, onError });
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
          }, hash.slice(0, 6).toUpperCase());
        } else fail('收到無法辨識的資料');
      });
    }
  }

  const api = { VERSION, sanitize, makePayload, Session, randomHex };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Net = api;
})(typeof window !== 'undefined' ? window : globalThis);
