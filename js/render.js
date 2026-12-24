// 2.5D 繪圖：把俯視的比賽座標投影成斜視角（左右球門）。
(function (root) {
  'use strict';
  const S = root.Sim;
  const CW = 1140, CH = 600, TOP = 105, PH = 455, FAR = .74, C = 1 / FAR - 1;
  const K = 1000 / S.W;          // 場地縮放到畫面寬度
  const COLORS = [['#2f7bf6', '#1b4fa8'], ['#ef4b4b', '#a82323']];

  const scaleAt = y => 1 / (1 + C * (1 - y / S.H));

  // 場地座標 (x, y, 高度 z) → 畫面座標
  function project(x, y, z) {
    const s = scaleAt(y) * K;
    return { x: CW / 2 + (x - S.W / 2) * s, y: TOP + (s / K - FAR) / (1 - FAR) * PH - (z || 0) * s, s };
  }

  // 畫面座標 → 地面座標（拖曳球員用）
  function unproject(sx, sy) {
    const s = FAR + (sy - TOP) / PH * (1 - FAR);
    return { x: (sx - CW / 2) / (s * K) + S.W / 2, y: S.H * (1 - (1 / s - 1) / C) };
  }

  function path(ctx, pts, close) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const q = project(p[0], p[1], p[2]);
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    });
    if (close) ctx.closePath();
  }
  const fill = (ctx, pts, color) => { path(ctx, pts, true); ctx.fillStyle = color; ctx.fill(); };
  const line = (ctx, pts, close) => { path(ctx, pts, close); ctx.stroke(); };
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

  function field(ctx) {
    const { W, H, GOAL, BOX_D, BOX_H } = S;
    const sky = ctx.createLinearGradient(0, 0, 0, CH);
    sky.addColorStop(0, '#0b1424'); sky.addColorStop(1, '#1d3150');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, CW, CH);
    // 看台
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = ['#c9d4e6', '#6fb1ff', '#ff8080', '#ffd866'][(i * 7 + row * 3) % 4];
        ctx.globalAlpha = .45;
        ctx.beginPath(); ctx.arc(150 + i * 9.5 + (row % 2) * 4, 22 + row * 14, 3.5, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    fill(ctx, rect(-55, -18, W + 55, H + 18), '#1f6b34');
    for (let i = 0; i < 10; i++) fill(ctx, rect(i * W / 10, 0, (i + 1) * W / 10, H), i % 2 ? '#2f8f47' : '#35a050');
    // 後方廣告看板
    fill(ctx, [[0, -18, 0], [W, -18, 0], [W, -18, 30], [0, -18, 30]], '#243a5c');
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.5;
    line(ctx, rect(0, 0, W, H), true);
    line(ctx, [[W / 2, 0], [W / 2, H]]);
    const ring = [];
    for (let a = 0; a <= 64; a++) ring.push([W / 2 + Math.cos(a / 32 * Math.PI) * 90, H / 2 + Math.sin(a / 32 * Math.PI) * 90]);
    line(ctx, ring, true);
    for (const x of [0, W]) {
      const inner = x ? W - BOX_D : BOX_D;
      line(ctx, [[x, H / 2 - BOX_H / 2], [inner, H / 2 - BOX_H / 2], [inner, H / 2 + BOX_H / 2], [x, H / 2 + BOX_H / 2]]);
    }
    return { y0: H / 2 - GOAL / 2, y1: H / 2 + GOAL / 2 };
  }

  function goal(ctx, x, dir, y0, y1) {
    const back = x + dir * 45, h = 75;
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const y = y0 + (y1 - y0) * i / 8;
      line(ctx, [[x, y, h], [back, y, h * .7], [back, y, 0]]);
    }
    for (let k = 1; k <= 3; k++) line(ctx, [[back, y0, h * .7 * k / 3], [back, y1, h * .7 * k / 3]]);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
    line(ctx, [[x, y0, 0], [x, y0, h], [x, y1, h], [x, y1, 0]]);
  }

  function player(ctx, p, hasBall, clock) {
    const q = project(p.x, p.y), s = q.s * 1.15;
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    const swing = speed > 20 ? Math.sin(clock * 16 + p.num * 2) * 6 : 0;
    const [shirt, dark] = p.role === 'GK' ? [p.team ? '#ff9f1a' : '#19c3c3', p.team ? '#a86400' : '#0b7a7a'] : COLORS[p.team];
    ctx.save();
    ctx.translate(q.x, q.y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(0, 0, 17, 7, 0, 0, 7); ctx.fill();
    if (hasBall) {
      ctx.strokeStyle = '#ffd866'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 21, 9, 0, 0, 7); ctx.stroke();
    }
    if (p.stun > 0) ctx.rotate(.35);
    ctx.lineCap = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-4, -16); ctx.lineTo(-5 + swing, -2);
    ctx.moveTo(4, -16); ctx.lineTo(5 - swing, -2);
    ctx.stroke();
    ctx.fillStyle = shirt;
    ctx.beginPath(); ctx.roundRect(-11, -37, 22, 24, 7); ctx.fill();
    ctx.fillStyle = '#f2c8a0';
    ctx.beginPath(); ctx.arc(0, -46, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a2618';
    ctx.beginPath(); ctx.arc(0, -48, 9, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px system-ui';
    ctx.fillText(p.num, 0, -25);
    ctx.restore();
  }

  function tag(ctx, x, y, text, bg) {
    ctx.font = '13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - 10, w, 20, 6); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(text, x, y + 1);
  }

  function ball(ctx, b, z, spin) {
    const g = project(b.x, b.y), q = project(b.x, b.y, z + 8);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(g.x, g.y, 9 * g.s, 4 * g.s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(q.x, q.y, 9 * q.s, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(q.x + Math.cos(spin) * 3, q.y + Math.sin(spin) * 3, 3 * q.s, 0, 7); ctx.fill();
  }

  // scene: { players, ball, owner, clock, z, spin, labels, names, banner }
  function draw(ctx, scene) {
    const { y0, y1 } = field(ctx);
    goal(ctx, 0, -1, y0, y1);
    goal(ctx, S.W, 1, y0, y1);
    const items = scene.players.map(p => ({ y: p.y, draw: () => player(ctx, p, scene.owner === p, scene.clock) }));
    if (scene.ball) items.push({ y: scene.ball.y, draw: () => ball(ctx, scene.ball, scene.z, scene.spin) });
    items.sort((a, b) => a.y - b.y).forEach(i => i.draw());
    for (const p of scene.players) {
      const q = project(p.x, p.y);
      if (scene.marks && scene.marks.includes(p)) tag(ctx, q.x, q.y + 18, '🎮 操控中', p.team ? 'rgba(200,40,40,.95)' : 'rgba(30,110,230,.95)');
      if (scene.names) tag(ctx, q.x, q.y + 18, S.ROLES[p.role], 'rgba(0,0,0,.55)');
      if (scene.labels && p.label) tag(ctx, q.x, q.y - 76 * q.s, p.label, p.team ? 'rgba(150,30,30,.8)' : 'rgba(20,70,160,.85)');
    }
    if (scene.banner) {
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, CH / 2 - 45, CW, 90);
      ctx.fillStyle = '#ffd866'; ctx.font = 'bold 46px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(scene.banner, CW / 2, CH / 2);
    }
  }

  root.Render = { draw, project, unproject };
})(window);
