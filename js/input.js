// 手動控制的按鍵：鍵盤與畫面搖桿
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const DIRS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  const held = new Set();
  let stick = { x: 0, y: 0 }, a = false, b = false, active = false;

  const press = code => {
    if (code === 'KeyJ' || code === 'Space') a = true;
    else if (code === 'KeyK') b = true;
    else if (DIRS[code]) held.add(code);
    else return false;
    return true;
  };
  window.addEventListener('keydown', e => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat ? DIRS[e.code] || e.code === 'Space' : press(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', e => {
    held.delete(e.code);
    if (active && e.code === 'Space') e.preventDefault();   // 避免觸發目前聚焦的按鈕
  });
  window.addEventListener('blur', () => { held.clear(); stick = { x: 0, y: 0 }; });

  const pad = $('stick'), knob = pad.firstElementChild;
  function move(e) {
    const r = pad.getBoundingClientRect(), max = r.width / 2 - 20;
    let x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const d = Math.hypot(x, y);
    if (d > max) { x *= max / d; y *= max / d; }
    stick = { x: x / max, y: y / max };
    knob.style.transform = `translate(${x}px, ${y}px)`;
  }
  const release = () => { stick = { x: 0, y: 0 }; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); move(e); });
  pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) move(e); });
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);
  $('btnA').addEventListener('pointerdown', () => { a = true; });
  $('btnB').addEventListener('pointerdown', () => { b = true; });

  // 取得一次按鍵狀態（射門、傳球只回報一次）
  function sample() {
    let x = stick.x, y = stick.y;
    for (const code of held) { x += DIRS[code][0]; y += DIRS[code][1]; }
    const q = v => Math.round(Math.max(-1, Math.min(1, v)) * 10) || 0;
    const out = { x: q(x), y: q(y), a, b };
    a = b = false;
    return out;
  }

  function enable(on) {
    active = on;
    held.clear(); release(); a = b = false;
  }

  root.Input = { sample, enable };
})(window);
