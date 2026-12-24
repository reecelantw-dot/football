// 積木程式：把 Blockly 的存檔轉成簡單語法樹並直譯（不使用 eval）。
(function (root) {
  'use strict';

  // hold：持球時可用；off：沒持球時可用
  const ACTIONS = {
    shoot:         { label: '射門', hold: true },
    pass_best:     { label: '傳給最佳位置的隊友', hold: true },
    pass_open:     { label: '傳給最空的隊友', hold: true },
    pass_front:    { label: '傳給最前面的隊友', hold: true },
    pass_near:     { label: '傳給最近的隊友', hold: true },
    pass_back:     { label: '回傳給後方隊友', hold: true },
    dribble:       { label: '朝球門盤帶', hold: true },
    dribble_left:  { label: '沿左路盤帶', hold: true },
    dribble_right: { label: '沿右路盤帶', hold: true },
    dribble_safe:  { label: '護球遠離對手', hold: true },
    clear:         { label: '大腳解圍', hold: true },
    chase:         { label: '上前搶球', off: true },
    retreat:       { label: '回防', off: true },
    mark:          { label: '盯人', off: true },
    open:          { label: '跑空檔接應', off: true },
    forward:       { label: '前插到對方門前', off: true },
    home:          { label: '守住陣型位置', off: true },
    goal:          { label: '鎮守球門', off: true },
    auto:          { label: '自由發揮', hold: true, off: true },
  };

  const VALUES = {
    goalDist: '我到對方球門的距離(公尺)',
    foeDist: '最近對手的距離(公尺)',
    ballDist: '我到球的距離(公尺)',
    timeLeft: '剩餘時間(秒)',
    scoreDiff: '我隊領先幾球',
  };

  const TESTS = {
    shotClear: '射門路線沒人擋',
    openMate: '有空檔的隊友',
    closest: '我是隊上離球最近的人',
    ballOwn: '球在我方半場',
    ballMid: '球在中場',
    ballOpp: '球在對方半場',
  };

  const HATS = { fb_when_holding: 'holding', fb_when_mate: 'mate', fb_when_other: 'other' };

  // ---- Blockly 存檔 → 語法樹 ----
  const child = (block, name) => {
    const i = block.inputs && block.inputs[name];
    return i ? i.block || i.shadow || null : null;
  };

  function expr(b) {
    if (!b) return null;
    const f = b.fields || {};
    switch (b.type) {
      case 'math_number': return ['num', Number(f.NUM) || 0];
      case 'fb_value': return ['val', f.NAME];
      case 'fb_test': return ['test', f.NAME];
      case 'fb_chance': return ['chance', Number(f.P) || 0];
      case 'logic_boolean': return ['num', f.BOOL === 'TRUE' ? 1 : 0];
      case 'logic_negate': return ['not', expr(child(b, 'BOOL'))];
      case 'logic_compare': return ['cmp', f.OP, expr(child(b, 'A')), expr(child(b, 'B'))];
      case 'logic_operation': return [f.OP === 'OR' ? 'or' : 'and', expr(child(b, 'A')), expr(child(b, 'B'))];
      default: return null;
    }
  }

  function chain(b) {
    const out = [];
    while (b) {
      if (b.enabled !== false && !b.disabledReasons) {
        if (b.type === 'fb_hold_action' || b.type === 'fb_off_action') {
          out.push(['act', (b.fields || {}).ACT]);
        } else if (b.type === 'controls_if') {
          const branches = [];
          for (let i = 0; b.inputs && (b.inputs['IF' + i] || b.inputs['DO' + i]); i++) {
            branches.push([expr(child(b, 'IF' + i)), chain(child(b, 'DO' + i))]);
          }
          out.push(['if', branches, chain(child(b, 'ELSE'))]);
        }
      }
      b = b.next && b.next.block;
    }
    return out;
  }

  // 沒有任何積木時回傳 null（完全交給預設 AI）
  function compile(state) {
    const program = { holding: [], mate: [], other: [] };
    const tops = (state && state.blocks && state.blocks.blocks) || [];
    for (const b of tops) {
      const key = HATS[b.type];
      if (key) program[key].push(...chain(b.next && b.next.block));
    }
    return program.holding.length || program.mate.length || program.other.length ? program : null;
  }

  // ---- 直譯 ----
  function evaluate(e, ctx) {
    if (!e) return 0;
    switch (e[0]) {
      case 'num': return e[1];
      case 'val': return ctx.value(e[1]) || 0;
      case 'test': return ctx.test(e[1]) ? 1 : 0;
      case 'chance': return ctx.random() < e[1] ? 1 : 0;
      case 'not': return evaluate(e[1], ctx) ? 0 : 1;
      case 'and': return evaluate(e[1], ctx) && evaluate(e[2], ctx) ? 1 : 0;
      case 'or': return evaluate(e[1], ctx) || evaluate(e[2], ctx) ? 1 : 0;
      case 'cmp': {
        const a = evaluate(e[2], ctx), b = evaluate(e[3], ctx);
        return ({ EQ: a === b, NEQ: a !== b, LT: a < b, LTE: a <= b, GT: a > b, GTE: a >= b })[e[1]] ? 1 : 0;
      }
    }
    return 0;
  }

  // 依序回傳程式走到的行動；呼叫端取第一個做得到的
  function run(nodes, ctx, out) {
    out = out || [];
    for (const n of nodes || []) {
      if (n[0] === 'act') out.push(n[1]);
      else {
        const hit = n[1].find(([cond]) => evaluate(cond, ctx));
        run(hit ? hit[1] : n[2], ctx, out);
      }
    }
    return out;
  }

  // ---- 範例程式（Blockly 存檔格式） ----
  const num = n => ({ type: 'math_number', fields: { NUM: n } });
  const test = name => ({ type: 'fb_test', fields: { NAME: name } });
  const cmp = (name, op, n) => ({ type: 'logic_compare', fields: { OP: op },
    inputs: { A: { block: { type: 'fb_value', fields: { NAME: name } } }, B: { block: num(n) } } });
  const and = (a, b) => ({ type: 'logic_operation', fields: { OP: 'AND' }, inputs: { A: { block: a }, B: { block: b } } });
  const hold = a => ({ type: 'fb_hold_action', fields: { ACT: a } });
  const off = a => ({ type: 'fb_off_action', fields: { ACT: a } });
  const seq = list => list.reduceRight((next, b) => next ? Object.assign({}, b, { next: { block: next } }) : b, null);
  const when = (cond, then, els) => {
    const b = { type: 'controls_if', inputs: { IF0: { block: cond }, DO0: { block: seq(then) } } };
    if (els) { b.extraState = { hasElse: true }; b.inputs.ELSE = { block: seq(els) }; }
    return b;
  };
  const hats = (h, m, o) => ({ blocks: { languageVersion: 0, blocks: [
    ['fb_when_holding', h, 20], ['fb_when_mate', m, 300], ['fb_when_other', o, 480],
  ].map(([type, list, y]) => Object.assign({ type, x: 20, y }, list.length ? { next: { block: seq(list) } } : {})) } });

  const TEMPLATES = {
    empty: { name: '自由發揮（預設 AI）', state: hats([], [], []) },
    striker: { name: '射手', state: hats(
      [when(and(cmp('goalDist', 'LT', 26), test('shotClear')), [hold('shoot')]),
        when(cmp('foeDist', 'LT', 7), [hold('pass_best'), hold('dribble_safe')], [hold('dribble')])],
      [off('forward')],
      [when(test('closest'), [off('chase')], [off('auto')])]) },
    playmaker: { name: '組織者', state: hats(
      [when(and(cmp('goalDist', 'LT', 26), test('shotClear')), [hold('shoot')]),
        when(cmp('foeDist', 'LT', 12), [hold('pass_best'), hold('dribble_safe')], [hold('dribble')])],
      [off('open')],
      [when(test('closest'), [off('chase')], [off('mark')])]) },
    stopper: { name: '鐵衛', state: hats(
      [when(and(cmp('goalDist', 'LT', 26), test('shotClear')), [hold('shoot')]),
        when(cmp('foeDist', 'LT', 8), [hold('pass_best'), hold('clear')], [hold('pass_front'), hold('dribble')])],
      [off('auto')],
      [when(and(test('ballOwn'), test('closest')), [off('chase')], [off('retreat')])]) },
    keeper: { name: '清道夫門將', state: hats(
      [when(cmp('foeDist', 'LT', 12), [hold('pass_open'), hold('clear')], [hold('pass_best')])],
      [],
      [when(and(test('closest'), cmp('ballDist', 'LT', 18)), [off('chase')])]) },
  };

  const api = { ACTIONS, VALUES, TESTS, TEMPLATES, compile, evaluate, run };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Brain = api;
})(typeof window !== 'undefined' ? window : globalThis);
