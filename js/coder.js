// Blockly 積木編輯器
(function (root) {
  'use strict';
  const Brain = root.Brain;
  const options = (obj, filter) => Object.keys(obj).filter(filter || (() => true))
    .map(k => [obj[k].label || obj[k], k]);

  Blockly.defineBlocksWithJsonArray([
    { type: 'fb_when_holding', message0: '🟢 當我持球時', nextStatement: null, colour: 45 },
    { type: 'fb_when_mate', message0: '🔵 當隊友持球時', nextStatement: null, colour: 45 },
    { type: 'fb_when_other', message0: '🔴 當對手持球或球沒人控制時', nextStatement: null, colour: 45 },
    { type: 'fb_hold_action', message0: '⚽ %1', args0: [{ type: 'field_dropdown', name: 'ACT', options: options(Brain.ACTIONS, k => Brain.ACTIONS[k].hold) }],
      previousStatement: null, nextStatement: null, colour: 140 },
    { type: 'fb_off_action', message0: '🏃 %1', args0: [{ type: 'field_dropdown', name: 'ACT', options: options(Brain.ACTIONS, k => Brain.ACTIONS[k].off) }],
      previousStatement: null, nextStatement: null, colour: 20 },
    { type: 'fb_test', message0: '%1', args0: [{ type: 'field_dropdown', name: 'NAME', options: options(Brain.TESTS) }], output: 'Boolean', colour: 290 },
    { type: 'fb_value', message0: '%1', args0: [{ type: 'field_dropdown', name: 'NAME', options: options(Brain.VALUES) }], output: 'Number', colour: 260 },
    { type: 'fb_chance', message0: '有 %1 %% 的機率', args0: [{ type: 'field_number', name: 'P', value: 50, min: 0, max: 100 }], output: 'Boolean', colour: 290 },
  ]);

  // 放錯事件底下的行動積木：變灰並說明原因
  for (const [type, hats, message] of [
    ['fb_hold_action', ['fb_when_holding'], '持球行動只能放在「當我持球時」底下，放在這裡不會有作用。'],
    ['fb_off_action', ['fb_when_mate', 'fb_when_other'], '跑位行動只能放在「當隊友持球時」或「當對手持球時」底下，放在這裡不會有作用。'],
  ]) {
    Blockly.Blocks[type].onchange = function () {
      if (!this.workspace || this.workspace.isFlyout || this.workspace.isDragging()) return;
      const root = this.getRootBlock().type;
      // 「自由發揮」兩邊都能用
      const wrong = root.startsWith('fb_when') && !hats.includes(root) && this.getFieldValue('ACT') !== 'auto';
      if (this.hasDisabledReason('wrong_hat') !== wrong) {
        Blockly.Events.disable();
        try { this.setDisabledReason(wrong, 'wrong_hat'); } finally { Blockly.Events.enable(); }
      }
      this.setWarningText(wrong ? message : null);
    };
  }

  const block = (type, extra) => Object.assign({ kind: 'block', type }, extra);
  const number = n => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
  const toolbox = { kind: 'categoryToolbox', contents: [
    { kind: 'category', name: '判斷', colour: 210, contents: [
      block('controls_if'),
      block('controls_if', { extraState: { hasElse: true } }),
      block('logic_compare', { fields: { OP: 'LT' }, inputs: { A: { block: { type: 'fb_value' } }, B: number(20) } }),
      block('logic_operation'), block('logic_negate'),
    ] },
    { kind: 'category', name: '感測', colour: 290, contents: [block('fb_test'), block('fb_chance'), block('fb_value'), block('math_number')] },
    { kind: 'category', name: '持球行動', colour: 140, contents: [block('fb_hold_action')] },
    { kind: 'category', name: '跑位行動', colour: 20, contents: [block('fb_off_action')] },
    { kind: 'category', name: '事件', colour: 45, contents: [block('fb_when_holding'), block('fb_when_mate'), block('fb_when_other')] },
  ] };

  let workspace = null;
  function open(div) {
    if (!workspace) {
      workspace = Blockly.inject(div, {
        toolbox, media: 'vendor/blockly/media/', trashcan: true,
        zoom: { controls: true, wheel: true, startScale: window.innerWidth < 700 ? .7 : .95 },
        move: { scrollbars: true, drag: true, wheel: false },
      });
    }
    Blockly.svgResize(workspace);
  }
  const load = state => {
    Blockly.serialization.workspaces.load(state, workspace);
    workspace.scrollCenter();
  };
  const save = () => Blockly.serialization.workspaces.save(workspace);
  const resize = () => workspace && Blockly.svgResize(workspace);

  root.Coder = { open, load, save, resize };
})(window);
