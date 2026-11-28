'use strict';
/* ============================================================================
   5D 中国象棋 · 时空象棋  ——  渲染与交互
   ========================================================================== */
(function () {

  const cvs = document.getElementById('cv');
  const ctx = cvs.getContext('2d');
  let VW = 0, VH = 0, DPR = 1;

  /* ------------------------------ 布局常量 ------------------------------ */
  const CELL = 26, BP = 8;
  const BW = 8 * CELL + 2 * BP;      // 224
  const BH = 9 * CELL + 2 * BP;      // 250
  const COLW = BW + 18;              // 242
  const LANEH = BH + 34;             // 284
  const GUT = 44;                    // 左边距

  const C = {
    paper: '#eae4d9', board: '#fdfaf0', grid: '#c9b795',
    blue: '#2f6fed', violet: '#8b5cf6', orange: '#e0592b',
    ink: '#2c2721', dim: '#a39880'
  };

  const cam = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1, follow: true };

  const wxOf = (t, x) => GUT + t * COLW + BP + x * CELL;
  const wyOf = (lane, y) => lane * LANEH - BH / 2 + BP + y * CELL;
  const scrX = wx => (wx - cam.x) * cam.z + VW / 2;
  const scrY = wy => (wy - cam.y) * cam.z + VH / 2;

  /* ------------------------------ 棋子贴图 ------------------------------ */
  const spriteCache = {};
  function sprite(s, k) {
    const key = s + k;
    if (spriteCache[key]) return spriteCache[key];
    const S = 128, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const r = S / 2;
    g.beginPath(); g.arc(r, r, r - 5, 0, 7);
    g.fillStyle = s === 'r' ? '#fffdf7' : '#fdfbf4';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = s === 'r' ? '#c0392b' : '#332e28';
    g.stroke();
    g.beginPath(); g.arc(r, r, r - 19, 0, 7);
    g.lineWidth = 2.5;
    g.strokeStyle = s === 'r' ? 'rgba(192,57,43,.40)' : 'rgba(51,46,40,.32)';
    g.stroke();
    g.font = '700 60px "KaiTi","STKaiti","Kaiti SC","Songti SC",serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = s === 'r' ? '#b8342a' : '#2b2620';
    g.fillText(KN[s][k], r, r + 3);
    spriteCache[key] = c;
    return c;
  }

  /* ------------------------------ 基础绘图 ------------------------------ */
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function dashLine(x1, y1, x2, y2, color, w) {
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = color;
    ctx.lineWidth = w || 1.6;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
  }
  function dot(x, y, r, color) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = color; ctx.fill();
  }
  function ring(x, y, r, color, w) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.strokeStyle = color; ctx.lineWidth = w || 2.2; ctx.stroke();
  }
  function diamond(x, y, r, color, fill, w) {
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = color; ctx.lineWidth = w || 1.8; ctx.stroke();
  }

  /* 两张棋盘的局面是否完全一样 —— 用来认出「交接」那一张
     （穿越落地后紧跟着开出来的棋盘：局面没变，只是回合交给了对方） */
  function samePos(a, b) {
    for (let i = 0; i < 90; i++) {
      const p = a[i], q = b[i];
      if (!p || !q) { if (p !== q) return false; continue; }
      if (p.s !== q.s || p.k !== q.k || p.id !== q.id) return false;
    }
    return true;
  }

  /* ------------------------------ 尺寸 ------------------------------ */
  function resize() {
    const r = cvs.parentElement.getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    VW = Math.max(200, r.width);
    VH = Math.max(200, r.height);
    cvs.width = Math.round(VW * DPR);
    cvs.height = Math.round(VH * DPR);
    if (booted) render();      // 改尺寸会清空画布，立刻补一帧，避免闪白
  }
  let booted = false;
  /* 全览：一次看完整棵时间线树 */
  function fitAll() {
    const lanes = lanesTopDown();
    if (!lanes.length) return;
    const l0 = lanes[0].lane, l1 = lanes[lanes.length - 1].lane;
    let maxT = 0;
    for (const t of G.tl) maxT = Math.max(maxT, t.boards.length - 1);
    const wWorld = GUT + (maxT + 1) * COLW + 30;
    const hWorld = (l1 - l0) * LANEH + BH + 30;
    const z = Math.min(VW / (wWorld + 60), VH / (hWorld + 60));
    cam.tz = Math.max(0.22, Math.min(1.25, z));
    cam.tx = wWorld / 2;
    cam.ty = ((l0 + l1) / 2) * LANEH;
    cam.follow = false;
    camPan = true;
  }
  function defaultZoom() {
    /* 手机竖屏很窄：默认把一张棋盘塞满大半个屏，别缩成邮票 */
    const cols = VW < 620 ? 1.35 : 2.8;
    const rows = VW < 620 ? 1.9 : 1.8;
    const z = Math.min(VW / (COLW * cols), VH / (LANEH * rows));
    return Math.max(0.42, Math.min(1.55, z));
  }

  /* ------------------------------ 镜头 ------------------------------ */
  /* 用户刚手动拖过 / 缩放过，就别再自动抢镜头了 ——
     手机上「划着划着突然被拽回去」多半是 AI 这手走完触发自动跟随。
     手动操作后 1.6 秒内不接受自动跟随；按「新局 / 全览」这种强制的除外。 */
  function focusActive(rigid) {
    const tl = curTl(); if (!tl) return;
    if (!rigid && Date.now() - userActTs < 1600) return;
    const bi = timeOf(tl);
    cam.tx = wxOf(bi, 4);
    cam.ty = wyOf(tl.lane, 4.5);
    if (rigid) { cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz; }
    cam.follow = true;
  }
  /* 以屏幕上某点为锚点缩放（滚轮 / 按钮共用） */
  function zoomAt(f, mx, my) {
    const nz = Math.max(0.28, Math.min(1.9, cam.z * f));
    if (Math.abs(nz - cam.z) < 1e-4) return;
    userActTs = Date.now();                 // 这是用户主动的镜头操作
    const wx = (mx - VW / 2) / cam.z + cam.x;
    const wy = (my - VH / 2) / cam.z + cam.y;
    cam.z = cam.tz = nz;
    cam.x = cam.tx = wx - (mx - VW / 2) / nz;
    cam.y = cam.ty = wy - (my - VH / 2) / nz;
    cam.follow = false;
    camPan = false;
  }

  function focusLane(lane) {
    cam.tx = cam.x;
    cam.ty = wyOf(lane, 4.5);
    cam.follow = false;
    camPan = true;
  }
  let camPan = false;
  let userActTs = 0;                       // 用户最后一次手动操作镜头的时刻

  /* ------------------------------ 主循环 ------------------------------ */
  function frame() {
    if (fly && performance.now() - fly.t0 > fly.dur) endFly();
    if (cam.follow || camPan) {
      const k = 0.16;
      cam.x += (cam.tx - cam.x) * k;
      cam.y += (cam.ty - cam.y) * k;
      cam.z += (cam.tz - cam.z) * k;
      if (Math.abs(cam.tx - cam.x) < 0.3 && Math.abs(cam.ty - cam.y) < 0.3 &&
          Math.abs(cam.tz - cam.z) < 0.002) {
        cam.x = cam.tx; cam.y = cam.ty; cam.z = cam.tz;
        camPan = false;
      }
    } else {
      cam.z += (cam.tz - cam.z) * 0.2;
      if (Math.abs(cam.tz - cam.z) < 0.002) cam.z = cam.tz;
    }
    render();
    requestAnimationFrame(frame);
  }

  /* ------------------------------ 渲染 ------------------------------ */
  function render() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, VW, VH);
    backdrop();

    const tl = curTl();
    const bi = tl ? timeOf(tl) : 0;

    /* 现在所在的时间列：淡蓝色光带 */
    if (tl) {
      const x0 = scrX(GUT + bi * COLW - 6), x1 = scrX(GUT + bi * COLW + BW + 6);
      if (x1 > -50 && x0 < VW + 50) {
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        g.addColorStop(0, 'rgba(47,111,237,0)');
        g.addColorStop(0.5, 'rgba(47,111,237,0.085)');
        g.addColorStop(1, 'rgba(47,111,237,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x0, 0, x1 - x0, VH);
      }
    }

    /* 世界坐标 */
    ctx.save();
    ctx.setTransform(DPR * cam.z, 0, 0, DPR * cam.z,
      DPR * (VW / 2 - cam.x * cam.z), DPR * (VH / 2 - cam.y * cam.z));

    const lanes = lanesTopDown();
    /* 时间线底纹：有分叉的线只从分叉那一刻开始铺，前面那段跟父线一模一样，不用再画 */
    for (const t of lanes) {
      const sy = scrY(t.lane * LANEH);
      if (sy < -LANEH || sy > VH + LANEH) continue;
      const start = t.fork ? t.fork.t : 0;
      const y = t.lane * LANEH - BH / 2 - 13;
      const tint = t.creator === 'b' ? 'rgba(60,70,90,0.045)'
        : t.creator === 'r' ? 'rgba(160,60,50,0.045)' : 'rgba(120,100,60,0.05)';
      ctx.fillStyle = tint;
      const bx0 = GUT + start * COLW - 13;
      rrect(bx0, y, (t.boards.length - start) * COLW + BW + 26, BH + 26, 14);
      ctx.fill();
    }

    /* 棋盘 */
    for (const t of lanes) {
      const sy = scrY(t.lane * LANEH);
      if (sy < -LANEH || sy > VH + LANEH) continue;
      const n = t.boards.length;
      const start = t.fork ? t.fork.t : 0;
      for (let i = start; i < n; i++) {
        const sx = scrX(wxOf(i, 4));
        if (sx < -BW || sx > VW + BW) continue;
        drawBoard(t, i);
      }
    }

    drawForks();
    drawCrosses();
    drawFly();
    drawMoves();
    ctx.restore();

    drawSticky();
    drawNowLine();
    if (G.over || (G.replay && G.replay.active)) drawBanner();
  }

  function backdrop() {
    ctx.save();
    ctx.fillStyle = 'rgba(150,132,100,0.10)';
    const step = 26;
    const ox = ((-cam.x * cam.z + VW / 2) % step + step) % step;
    const oy = ((-cam.y * cam.z + VH / 2) % step + step) % step;
    for (let y = oy; y < VH; y += step) {
      for (let x = ox; x < VW; x += step) {
        ctx.fillRect(x, y, 1.4, 1.4);
      }
    }
    ctx.restore();
  }

  /* ------------------------------ 一张棋盘 ------------------------------ */
  function drawBoard(tl, t) {
    const lane = tl.lane;
    const bx = GUT + t * COLW, by = lane * LANEH - BH / 2;
    const isPresent = (t === tl.boards.length - 1);
    const isActive = isPresent && tl.id === G.activeId;

    /* 投影 */
    ctx.fillStyle = 'rgba(120,100,70,0.10)';
    rrect(bx + 1, by + 3, BW, BH, 7); ctx.fill();

    /* 面板：谁该下棋，边框就用谁的颜色 —— 黑方该下=黑框，红方该下=红框 */
    const mover = tl.boards[t].side;
    const frame = mover === 'r' ? 'rgb(200,55,45)' : 'rgb(38,33,28)';
    const glow = mover === 'r' ? 'rgba(200,55,45,0.50)' : 'rgba(45,38,30,0.42)';
    rrect(bx, by, BW, BH, 7);
    ctx.fillStyle = C.board; ctx.fill();
    /* 边框颜色 = 这张棋盘该谁下：红框/黑框，历史棋盘也一直保留，只是淡一点 */
    ctx.globalAlpha = tl.frozen ? 0.32 : (isPresent ? 1 : 0.7);
    ctx.strokeStyle = frame;
    ctx.lineWidth = isActive ? 3 : (isPresent ? 2 : 1.4);
    ctx.stroke();
    if (isActive) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 20;
      rrect(bx, by, BW, BH, 7);
      ctx.strokeStyle = frame;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    /* 网格 */
    const gx = bx + BP, gy = by + BP, w = 8 * CELL, h = 9 * CELL;
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const X = gx + i * CELL;
      if (i === 0 || i === 8) { ctx.moveTo(X, gy); ctx.lineTo(X, gy + h); }
      else {
        ctx.moveTo(X, gy); ctx.lineTo(X, gy + 4 * CELL);
        ctx.moveTo(X, gy + 5 * CELL); ctx.lineTo(X, gy + h);
      }
    }
    for (let j = 0; j < 10; j++) {
      const Y = gy + j * CELL;
      ctx.moveTo(gx, Y); ctx.lineTo(gx + w, Y);
    }
    ctx.stroke();

    /* 九宫 */
    ctx.beginPath();
    const P = (i, j) => [gx + i * CELL, gy + j * CELL];
    let a = P(3, 0), b = P(5, 2);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    a = P(5, 0); b = P(3, 2);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    a = P(3, 7); b = P(5, 9);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    a = P(5, 7); b = P(3, 9);
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    ctx.stroke();

    /* 楚河汉界 */
    if (cam.z > 0.62) {
      ctx.save();
      ctx.fillStyle = 'rgba(180,160,120,0.55)';
      ctx.font = 'italic 500 ' + Math.round(CELL * 0.52) + 'px "KaiTi","STKaiti",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('楚 河', gx + 2 * CELL, gy + 4.5 * CELL);
      ctx.fillText('汉 界', gx + 6 * CELL, gy + 4.5 * CELL);
      ctx.restore();
    }

    /* 棋子 */
    const cells = tl.boards[t].cells;
    const r = CELL * 0.46;
    for (let i = 0; i < 90; i++) {
      const p = cells[i];
      if (!p) continue;
      /* 正在飞的那颗子：落点这张（及之后）先不画，等它飞到位再出现 */
      if (fly && p.id !== undefined && p.id === fly.id && tl.id === fly.dstTlId && t >= fly.dstT) continue;
      const x = i % COLS, y = (i / COLS) | 0;
      ctx.drawImage(sprite(p.s, p.k), gx + x * CELL - r, gy + y * CELL - r, 2 * r, 2 * r);
    }

    /* 交接棋盘：穿越落地之后紧跟的那一张，局面和上一张完全相同，只是回合交给了对方。
       在棋盘下沿的空白带里标一行小字，免得看起来像「同一张棋盘画了两遍」。 */
    if (cam.z > 0.55 && t > 0 && samePos(tl.boards[t].cells, tl.boards[t - 1].cells)) {
      ctx.save();
      ctx.globalAlpha = tl.frozen ? 0.3 : 0.66;
      ctx.fillStyle = C.dim;
      ctx.font = '9.5px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⇢ 交给对方', bx + BW / 2, by + BH + 17);
      ctx.restore();
    }

    /* 当前棋盘上"上一步"的高亮 */
    if (G.last && G.last.tlId === tl.id && G.last.t === t && G.last.to) {
      const X = gx + G.last.to.x * CELL, Y = gy + G.last.to.y * CELL;
      ring(X, Y, r + 1.5, 'rgba(230,170,60,0.95)', 2.4);
    }

    /* 选中 */
    if (isActive && G.sel) {
      const X = gx + G.sel.x * CELL, Y = gy + G.sel.y * CELL;
      ring(X, Y, r + 2.5, 'rgba(47,111,237,0.95)', 2.6);
    }
  }

  /* ------------------------------ 着法标记 ------------------------------ */
  /* ---------------- 已发生的穿越：半透明箭头，标出「谁从哪穿到哪」 ----------------
     新时间线在分叉之前的棋盘与父线完全相同，所以整段不画；
     画一条箭头从父线的出发格，绕到两条线之间，再落进新线的落点——
     一眼就能看出这条线是"哪颗子、从哪个时刻、穿到哪"长出来的。 */
  function drawForks() {
    for (const t of G.tl) {
      const f = t.fork;
      if (!f) continue;
      const parent = tlById(f.fromTl);
      if (!parent) continue;
      const x1 = wxOf(f.fromT, f.from.x), y1 = wyOf(parent.lane, f.from.y);
      const x2 = wxOf(f.t, f.to.x), y2 = wyOf(t.lane, f.to.y);
      const midY = ((parent.lane + t.lane) / 2) * LANEH; // 走在两条线之间的空白带里
      const s = 1 / cam.z;
      const dir = Math.sign(t.lane - parent.lane) || 1;

      ctx.save();
      ctx.strokeStyle = 'rgb(139,92,246)';
      ctx.fillStyle = 'rgb(139,92,246)';
      ctx.lineWidth = 2.6 * s;
      ctx.lineJoin = 'round';

      /* 起点：这颗子从这里离开 */
      ctx.globalAlpha = 0.6;
      dot(x1, y1, 4.2 * s, 'rgba(139,92,246,0.6)');

      /* 中间那段压在两条线之间的空白带里，淡一些，别横穿整排棋盘抢戏 */
      ctx.globalAlpha = 0.4;
      ctx.setLineDash([8 * s, 6 * s]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1, midY);
      ctx.lineTo(x2, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      /* 末段竖直扎进落点格，加深 */
      ctx.globalAlpha = 0.72;
      const hl = 13 * s, hw = 7.5 * s;
      ctx.beginPath();
      ctx.moveTo(x2, midY);
      ctx.lineTo(x2, y2 - dir * (hl - 2) * s * 1);
      ctx.stroke();

      /* 箭头头 */
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - hw, y2 - dir * hl);
      ctx.lineTo(x2 + hw, y2 - dir * hl);
      ctx.closePath();
      ctx.fill();

      /* 落点格描一圈虚线，明确「穿进来的是这一格」 */
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.7 * s;
      ctx.setLineDash([4 * s, 3 * s]);
      ctx.beginPath();
      ctx.arc(x2, y2, CELL * 0.5, 0, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  /* 跨世界飞越（炮 / 马 / 相 / 士）留下的箭头：**永久保留**。
     每次跨世界都会在那条线上记一条 crosses（engine.js recordCross），
     所以不是"只亮最后一步"——早先穿过的箭头一直在，随时能看清每条线是怎么长出来的。
     最近一手用亮橙色，更早的用淡橙色，免得画面糊成一片。 */
  function drawCrosses() {
    const sc = 1 / cam.z;
    const last = (G.last && G.last.cross) ? G.last : null;
    for (const dst of G.tl) {
      const list = dst.crosses;
      if (!list || !list.length) continue;
      for (const c of list) {
        const src = tlById(c.fromTl);
        if (!src) continue;
        const isLast = !!last && dst.id === last.tlId && c.t === last.t &&
          c.to.x === last.to.x && c.to.y === last.to.y;
        drawCrossArrow(src.lane, c.fromT, c.from, dst.lane, c.t, c.to, isLast, sc);
      }
    }
  }

  function drawCrossArrow(srcLane, srcT, from, dstLane, dstT, to, isLast, sc) {
    const x1 = wxOf(srcT, from.x), y1 = wyOf(srcLane, from.y);
    const x2 = wxOf(dstT, to.x), y2 = wyOf(dstLane, to.y);
    const midY = ((srcLane + dstLane) / 2) * LANEH;

    ctx.save();
    ctx.globalAlpha = isLast ? 0.78 : 0.3;
    ctx.strokeStyle = 'rgb(224,89,43)';
    ctx.fillStyle = 'rgb(224,89,43)';
    ctx.lineWidth = (isLast ? 2.8 : 1.9) * sc;
    ctx.lineJoin = 'round';
    /* 出发点：空心圈，标出"它是从这一格飞走的" */
    ctx.beginPath();
    ctx.arc(x1, y1, CELL * (isLast ? 0.42 : 0.34), 0, Math.PI * 2);
    ctx.stroke();
    dot(x1, y1, (isLast ? 3.4 : 2.4) * sc, 'rgba(224,89,43,0.85)');
    ctx.setLineDash([9 * sc, 6 * sc]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1, midY);
    ctx.lineTo(x2, midY);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = isLast ? 0.88 : 0.38;
    const dir = Math.sign(y2 - midY) || 1;
    const hl = (isLast ? 15 : 11) * sc, hw = (isLast ? 8.5 : 6) * sc;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - hw, y2 - dir * hl);
    ctx.lineTo(x2 + hw, y2 - dir * hl);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* ------------------------------ 穿越飞行 ------------------------------
     棋子不是"啪"一下出现在落点：起点留个虚影，再沿一条弧线飞过去落到目标格。
     镜头会先拉远到能同时看见起点和终点，飞完再回到"现在"。 */
  let fly = null, flyZ = 0;

  function startFly() {
    fly = null;
    const L = G.last;
    if (!L || !L.to) return;
    const dstTl = tlById(L.tlId);
    if (!dstTl) return;
    let srcTl = null, ft = 0, fx = 0, fy = 0;
    if (L.cross) {                                  // 炮 / 马 / 相 / 士：跨世界线
      srcTl = tlById(L.cross.tlId);
      ft = L.cross.t; fx = L.cross.x; fy = L.cross.y;
    } else if (!L.from && dstTl.fork && dstTl.fork.t === L.t) {   // 时间穿越：开了新线
      srcTl = tlById(dstTl.fork.fromTl);
      ft = dstTl.fork.fromT; fx = dstTl.fork.from.x; fy = dstTl.fork.from.y;
    }
    if (!srcTl) return;                             // 普通走子，不用飞

    const bt = Math.min(L.t, dstTl.boards.length - 1);
    const cell = dstTl.boards[bt].cells[idx(L.to.x, L.to.y)];
    fly = {
      srcLane: srcTl.lane, srcT: ft, sx: fx, sy: fy,
      dstLane: dstTl.lane, dstT: L.t, dx: L.to.x, dy: L.to.y,
      dstTlId: dstTl.id, id: cell ? cell.id : undefined,
      s: cell ? cell.s : 'r', k: cell ? cell.k : 'R',
      t0: performance.now(), dur: 980
    };
    /* 镜头先拉远到能同时看见两端（只缩小、不放大） */
    flyZ = cam.tz;
    const x1 = wxOf(ft, fx), x2 = wxOf(L.t, L.to.x);
    const y1 = wyOf(srcTl.lane, fy), y2 = wyOf(dstTl.lane, L.to.y);
    const need = Math.min(
      VW / (Math.abs(x2 - x1) + BW + 170),
      VH / (Math.abs(y2 - y1) + BH + 190));
    cam.tz = Math.max(0.26, Math.min(flyZ, need));
    cam.tx = (x1 + x2) / 2;
    cam.ty = (y1 + y2) / 2;
    cam.follow = false;
    camPan = true;
  }

  function endFly() {
    fly = null;
    if (flyZ) cam.tz = flyZ;
    flyZ = 0;
    focusActive();
  }

  function drawFly() {
    if (!fly) return;
    const el = Math.min(1, (performance.now() - fly.t0) / fly.dur);
    const go = el < 0.22 ? 0 : (el - 0.22) / 0.78;         // 前 22% 留给镜头拉远
    const e = 1 - Math.pow(1 - Math.min(1, go), 3);        // 先快后慢
    const x1 = wxOf(fly.srcT, fly.sx), y1 = wyOf(fly.srcLane, fly.sy);
    const x2 = wxOf(fly.dstT, fly.dx), y2 = wyOf(fly.dstLane, fly.dy);
    const cx = (x1 + x2) / 2;
    const cy = wyOf((fly.srcLane + fly.dstLane) / 2, (fly.sy + fly.dy) / 2);
    const at = u => {
      const a = 1 - u;
      return [a * a * x1 + 2 * a * u * cx + u * u * x2, a * a * y1 + 2 * a * u * cy + u * u * y2];
    };
    const sc = 1 / cam.z;
    const r = CELL * 0.46;

    ctx.save();
    /* 起点虚影：飞出去之后慢慢淡掉 */
    const fade = el < 0.24 ? 1 : 1 - Math.min(1, (el - 0.24) / 0.5);
    if (fade > 0.03) {
      ctx.globalAlpha = 0.45 * fade;
      ctx.drawImage(sprite(fly.s, fly.k), x1 - r, y1 - r, 2 * r, 2 * r);
      ring(x1, y1, r + 4 * sc, 'rgba(139,92,246,0.75)', 1.8 * sc);
    }
    /* 已经飞过的一段轨迹 */
    if (e > 0.001) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = 'rgba(139,92,246,0.9)';
      ctx.lineWidth = 2.6 * sc;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const N = 28;
      for (let i = 0; i <= N * e; i++) {
        const q = at(i / N);
        i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]);
      }
      ctx.stroke();
    }
    /* 两道残影 + 本体 */
    const trails = [[0.09, 0.14], [0.045, 0.28]];
    for (const t of trails) {
      if (e - t[0] <= 0) continue;
      const q = at(e - t[0]);
      ctx.globalAlpha = t[1];
      ctx.drawImage(sprite(fly.s, fly.k), q[0] - r, q[1] - r, 2 * r, 2 * r);
    }
    const p = at(e);
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'rgba(139,92,246,0.85)';
    ctx.shadowBlur = 16 * sc;
    ctx.drawImage(sprite(fly.s, fly.k), p[0] - r, p[1] - r, 2 * r, 2 * r);
    ctx.restore();
  }

  function drawMoves() {
    if (!G.sel || !G.moves) return;
    const tl = curTl(); if (!tl) return;
    const lane = tl.lane, bi = timeOf(tl);
    const SX = wxOf(bi, G.sel.x), SY = wyOf(lane, G.sel.y);
    const cells = tl.boards[bi].cells;
    const pc = cells[idx(G.sel.x, G.sel.y)];
    const r = CELL * 0.46;

    for (const m of G.moves) {
      if (m.kind === 'spatial') {
        const X = wxOf(bi, m.x), Y = wyOf(lane, m.y);
        if (m.cap) ring(X, Y, r + 1.2, 'rgba(47,111,237,0.9)', 2.4);
        else dot(X, Y, CELL * 0.135, 'rgba(47,111,237,0.62)');

      } else if (m.kind === 'temporal') {
        const X = wxOf(m.tDest, m.x), Y = wyOf(lane, m.y);
        dashLine(SX, SY, X, Y, 'rgba(139,92,246,0.45)', 1.5);
        diamond(X, Y, CELL * 0.5, 'rgba(139,92,246,0.95)', 'rgba(139,92,246,0.10)');
        if (pc) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.drawImage(sprite(pc.s, pc.k), X - r, Y - r, 2 * r, 2 * r);
          ctx.restore();
        }

      } else if (m.kind === 'chrono' || m.kind === 'lane') {
        /* 炮亲自跨过去：目标处画一个半透明的"炮"，表示它会落到那里。
           有敌子 = 跨时空吃子（加准星）；空着 = 纯跨世界（虚线圆圈）。 */
        const X = wxOf(m.t, m.x), Y = wyOf(m.lane, m.y);
        dashLine(SX, SY, X, Y, 'rgba(224,89,43,0.45)', 1.5);
        if (m.target) {
          ring(X, Y, r + 2.2, 'rgba(224,89,43,0.95)', 2.4);
        } else {
          ctx.save();
          ctx.strokeStyle = 'rgba(224,89,43,0.9)';
          ctx.lineWidth = 1.9;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(X, Y, r + 2.2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        if (pc) {
          ctx.save();
          ctx.globalAlpha = 0.5;
          ctx.drawImage(sprite(pc.s, pc.k), X - r, Y - r, 2 * r, 2 * r);
          ctx.restore();
        }
        if (m.target) {
          ctx.strokeStyle = 'rgba(224,89,43,0.95)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(X - r - 7, Y); ctx.lineTo(X - r - 1, Y);
          ctx.moveTo(X + r + 1, Y); ctx.lineTo(X + r + 7, Y);
          ctx.moveTo(X, Y - r - 7); ctx.lineTo(X, Y - r - 1);
          ctx.moveTo(X, Y + r + 1); ctx.lineTo(X, Y + r + 7);
          ctx.stroke();
        }
      }
    }
  }

  /* ------------------------------ 吸顶标签 ------------------------------ */
  function drawSticky() {
    const lanes = lanesTopDown();

    /* 左侧时间线标签 */
    ctx.save();
    ctx.textBaseline = 'middle';
    for (const t of lanes) {
      const y = scrY(t.lane * LANEH);
      if (y < -30 || y > VH + 30) continue;
      const act = t.id === G.activeId;
      const w = 104, h = 26, x = 10;
      ctx.globalAlpha = t.frozen ? 0.55 : 1;
      rrect(x, y - h / 2, w, h, 8);
      ctx.fillStyle = act ? '#eaf1ff' : 'rgba(255,253,248,0.92)';
      ctx.fill();
      ctx.strokeStyle = act ? '#8fb2f7' : '#e0d6c2';
      ctx.lineWidth = act ? 1.6 : 1;
      ctx.stroke();

      const col = t.creator === 'b' ? '#3c4658' : t.creator === 'r' ? '#c0392b' : '#8a7a58';
      ctx.beginPath(); ctx.arc(x + 12, y, 3.4, 0, 7);
      ctx.fillStyle = col; ctx.fill();

      ctx.fillStyle = act ? '#1f4fc4' : '#5a5245';
      ctx.font = '600 11.5px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(laneName(t) + (t.frozen ? ' ❄' : ''), x + 21, y + 0.5);

      ctx.fillStyle = '#a39880';
      ctx.font = '10.5px ui-monospace,Menlo,Consolas,monospace';
      ctx.textAlign = 'right';
      ctx.fillText('t' + timeOf(t), x + w - 8, y + 0.5);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    /* 顶部时刻尺 */
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tl = curTl();
    const bi = tl ? timeOf(tl) : 0;
    let maxT = 0;
    for (const t of G.tl) maxT = Math.max(maxT, t.boards.length - 1);
    for (let i = 0; i <= maxT; i++) {
      const x = scrX(wxOf(i, 4));
      if (x < 24 || x > VW - 24) continue;
      const act = i === bi;
      if (act) {
        rrect(x - 15, 8, 30, 18, 7);
        ctx.fillStyle = '#2f6fed'; ctx.fill();
        ctx.fillStyle = '#fff';
      } else {
        ctx.fillStyle = '#b3a894';
      }
      ctx.font = (act ? '700 ' : '') + '10.5px ui-monospace,Menlo,Consolas,monospace';
      ctx.fillText('t' + i, x, 17.5);
    }
    ctx.restore();
  }

  /* ------------------------------ 现在竖线 ------------------------------ */
  function drawNowLine() {
    const tl = curTl(); if (!tl) return;
    const bi = timeOf(tl);
    const x = scrX(wxOf(bi, 4));
    if (x < -40 || x > VW + 40) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, 28); ctx.lineTo(x, VH);
    const g = ctx.createLinearGradient(0, 28, 0, VH);
    g.addColorStop(0, 'rgba(47,111,237,0.75)');
    g.addColorStop(0.55, 'rgba(47,111,237,0.32)');
    g.addColorStop(1, 'rgba(47,111,237,0.10)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(47,111,237,0.6)';
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.restore();

    /* 顶端"现在"小旗 */
    ctx.save();
    const label = '现在';
    ctx.font = '700 10.5px "PingFang SC","Microsoft YaHei",sans-serif';
    const w = ctx.measureText(label).width + 18;
    rrect(x - w / 2, 30, w, 17, 8.5);
    ctx.fillStyle = '#2f6fed'; ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, 39);
    ctx.restore();
  }

  /* ------------------------------ 胜负横幅 ------------------------------ */
  function drawBanner() {
    const R = G.replay;
    let t, col;
    if (R && R.active) {
      const f = R.frames[R.idx];
      t = '复盘 · 第 ' + R.idx + ' / ' + (R.frames.length - 1) + ' 手';
      if (f && f.over) t += ' · ' + (f.over.winner === 'r' ? '红方胜' : '黑方胜');
      col = '#d5c2ff';
    } else {
      t = (G.over.winner === 'r' ? '红方胜' : '黑方胜') + '　·　下方「本局复盘」可逐手回看';
      col = G.over.winner === 'r' ? '#ff8a7e' : '#9ec3ff';
    }
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 14px "PingFang SC","Microsoft YaHei",sans-serif';
    const w = Math.min(VW - 24, ctx.measureText(t).width + 40);
    rrect(VW / 2 - w / 2, 62, w, 40, 12);
    ctx.fillStyle = 'rgba(44,39,33,0.9)'; ctx.fill();
    ctx.fillStyle = col;
    ctx.fillText(t, VW / 2, 82);
    ctx.restore();
  }

  /* ------------------------------ 拾取 ------------------------------ */
  function pick(mx, my) {
    const wx = (mx - VW / 2) / cam.z + cam.x;
    const wy = (my - VH / 2) / cam.z + cam.y;
    const lane = Math.round(wy / LANEH);
    const tl = G.tl.find(t => t.lane === lane);
    if (!tl) return null;
    const by = lane * LANEH - BH / 2;
    if (wy < by - 6 || wy > by + BH + 6) return null;
    const t = Math.floor((wx - GUT) / COLW);
    if (t < 0 || t >= tl.boards.length) return null;
    const bx = GUT + t * COLW;
    if (wx < bx - 6 || wx > bx + BW + 6) return null;
    const x = Math.round((wx - bx - BP) / CELL);
    const y = Math.round((wy - by - BP) / CELL);
    if (!inB(x, y)) return null;
    const dx = wx - (bx + BP + x * CELL), dy = wy - (by + BP + y * CELL);
    if (Math.hypot(dx, dy) > CELL * 0.62) return null;
    return { tl, t, x, y };
  }

  function handleClick(mx, my) {
    if (G.over || (G.replay && G.replay.active)) return;   // 复盘只许拖动/缩放，不许落子
    if (isAITurn()) return;          // 轮到电脑，先别抢
    const hit = pick(mx, my);
    if (!hit) { clearSel(); return; }
    const tl = curTl(), bi = timeOf(tl);

    if (G.sel && G.moves) {
      const m = G.moves.find(mm => {
        if (mm.kind === 'spatial') return hit.tl.id === G.activeId && hit.t === bi && mm.x === hit.x && mm.y === hit.y;
        if (mm.kind === 'temporal') return hit.tl.id === G.activeId && hit.t === mm.tDest && mm.x === hit.x && mm.y === hit.y;
        if (mm.kind === 'chrono' || mm.kind === 'lane') return hit.tl.id === mm.tlId && hit.t === mm.t && mm.x === hit.x && mm.y === hit.y;
        return false;
      });
      if (m) { doMove(m); startFly(); scheduleAI(); return; }
      if (hit.tl.id === G.activeId && hit.t === bi && select(hit.x, hit.y)) return;
      clearSel();
      return;
    }
    if (hit.tl.id === G.activeId && hit.t === bi) select(hit.x, hit.y);
  }

  /* ------------------------------ 交互 ------------------------------
     用指针事件统一鼠标 / 触屏：单指（或鼠标）拖动平移，双指捏合缩放 + 平移，
     轻点（没怎么动、时间也短）才算点棋子。

     手机上「偶尔突然划不动」几乎都是指针状态没清干净：某个 pointerup /
     pointercancel 没收到（手指划出画布、被系统手势接管、切后台、横竖屏切换、
     地址栏伸缩），ptrs 里留着一个旧指针 —— 之后每次单指按下都被当成「双指」
     走缩放分支：拖动不跟手、点击也全哑。四道保险：
       ① 新按下时若已有 2 个以上指针，直接全部清空重来（不留历史包袱）
       ② window 上再兜一层 up / cancel（capture 阶段），画布没收到也能清
       ③ 切后台 / 失焦 / 尺寸变化 时清空
       ④ 双指抬起一根 → 用剩下那根手指的当前位置重建拖动基准，单指能接着拖 */
  const ptrs = new Map();
  let drag = null, pinch = null;

  const rectOf = () => cvs.getBoundingClientRect();
  const localX = e => e.clientX - rectOf().left;
  const localY = e => e.clientY - rectOf().top;

  function resetPointers() {
    if (!ptrs.size && !drag && !pinch) return;
    ptrs.clear();
    drag = null;
    pinch = null;
    cvs.classList.remove('dragging');
  }
  /* 用「当前相机位置 + 这根手指的坐标」重新开一次拖动基准 */
  function startDrag(pt, moved) {
    drag = { x: pt.x, y: pt.y, cx: cam.x, cy: cam.y, moved: !!moved, t: Date.now() };
  }

  cvs.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button > 0) return;      // 只认左键 / 触点
    e.preventDefault();                                      // 拦掉滚动、双击缩放、长按选择
    if (ptrs.has(e.pointerId)) ptrs.delete(e.pointerId);      // 同一个 id 不该重复进来
    if (ptrs.size >= 2) resetPointers();                     // 有残留 → 直接重来
    try { cvs.setPointerCapture(e.pointerId); } catch (err) { /* 个别浏览器会抛，不影响主流程 */ }

    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      startDrag({ x: e.clientX, y: e.clientY }, false);
    } else {
      if (drag) drag.moved = true;                           // 双指之后不再当成点击
      const [a, b] = [...ptrs.values()];
      pinch = {
        d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2
      };
    }
  });

  cvs.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (!pinch) pinch = { d, mx, my };
      /* 以两指中点为锚点缩放，再让画面跟着中点走 */
      const r = rectOf();
      if (Math.abs(d / pinch.d - 1) > 0.004) zoomAt(d / pinch.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      cam.x -= (mx - pinch.mx) / cam.z;
      cam.y -= (my - pinch.my) / cam.z;
      cam.tx = cam.x; cam.ty = cam.y;
      cam.follow = false; camPan = false;
      userActTs = Date.now();
      pinch.d = d; pinch.mx = mx; pinch.my = my;
      return;
    }

    /* 兜底：要是拖动基准丢了（状态被清理过），就地重开一个，别让手指白动 */
    if (!drag) { startDrag({ x: e.clientX, y: e.clientY }, true); }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      cvs.classList.add('dragging');
    }
    if (drag.moved) {
      cam.x = drag.cx - dx / cam.z;
      cam.y = drag.cy - dy / cam.z;
      cam.tx = cam.x; cam.ty = cam.y;
      cam.follow = false; camPan = false;
      userActTs = Date.now();
    }
  });

  /* 抬起 / 取消都走这里（canvas 与 window 各挂一次，重复调用安全） */
  function endPointer(e) {
    if (!ptrs.has(e.pointerId)) return;                       // 不是我们认的指针
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;

    if (ptrs.size === 1) {
      /* 双指抬起一根：用剩下那根重新开基准，别拿双指之前的旧坐标接着算 */
      const rest = [...ptrs.values()][0];
      startDrag(rest, true);
      cvs.classList.add('dragging');
      return;
    }
    if (ptrs.size > 1) return;

    const tap = drag && !drag.moved &&
      Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8 && Date.now() - drag.t < 650;
    cvs.classList.remove('dragging');
    drag = null;
    if (tap) handleClick(localX(e), localY(e));
  }
  cvs.addEventListener('pointerup', endPointer);
  cvs.addEventListener('pointercancel', endPointer);
  /* 画布可能收不到 up（手指划到画布外、被系统手势接管），window 上兜一层 */
  window.addEventListener('pointerup', endPointer, true);
  window.addEventListener('pointercancel', endPointer, true);
  window.addEventListener('blur', resetPointers);
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetPointers(); });
  window.addEventListener('pagehide', resetPointers);
  cvs.addEventListener('contextmenu', e => e.preventDefault());       // 长按别弹菜单
  cvs.addEventListener('dragstart', e => e.preventDefault());

  cvs.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cvs.getBoundingClientRect();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;   // 行模式换算成像素
    zoomAt(Math.exp(-d * 0.0012), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  /* ------------------------------ 人机 ------------------------------ */
  const AI = { r: false, b: true };     // 默认：你执红，电脑执黑
  let AI_LEVEL = 'normal';              // easy / normal / hard / master
  let aiTimer = 0;
  let thinking = false;                 // 电脑正在思考（界面据此显示提示）

  /* 复盘时整盘局面是历史快照，绝不能让电脑照着它继续走 */
  function isAITurn() { return !G.over && !(G.replay && G.replay.active) && AI[curSide()]; }

  function scheduleAI(delay) {
    clearTimeout(aiTimer);
    if (!isAITurn()) {
      if (thinking) { thinking = false; renderPanel(); }
      return;
    }
    aiTimer = setTimeout(runAI, delay === undefined ? 300 : delay);
  }

  /* 分两步：先让界面画一帧「思考中」，再开始算。
     大师档一步要一两秒，不这样整页会像卡死。 */
  function runAI() {
    if (!isAITurn()) return;
    thinking = true;
    renderPanel();
    setTimeout(aiThink, 20);
  }

  function aiThink() {
    if (!isAITurn()) { thinking = false; renderPanel(); return; }
    const pick = aiPick({ level: AI_LEVEL });
    thinking = false;
    if (!pick) { renderPanel(); return; }
    if (!select(pick.from.x, pick.from.y)) { renderPanel(); return; }
    /* 必须比全字段：chrono / lane 没有 tDest（两边都是 undefined），
       只比 kind/x/y/tDest 会把 AI 选的世界线/时刻串成同坐标的另一着法。 */
    const m = G.moves.find(mm => mm.kind === pick.mv.kind &&
      mm.x === pick.mv.x && mm.y === pick.mv.y && mm.tDest === pick.mv.tDest &&
      mm.t === pick.mv.t && mm.tlId === pick.mv.tlId);
    if (m) { doMove(m); startFly(); }
    renderPanel();
    scheduleAI();
  }

  function tagOf(side) {
    const tag = $('turnTag');
    if (!tag) return;
    const isAi = !!AI[side];
    tag.classList.toggle('on', isAi);
    if (isAi) {
      const lv = (typeof LEVELS !== 'undefined' && LEVELS[AI_LEVEL]) ? LEVELS[AI_LEVEL].name : '';
      tag.textContent = thinking ? '思考中…' : ('电脑 · ' + lv);
    }
  }

  function syncSegs() {
    document.querySelectorAll('.seg[data-side]').forEach(seg => {
      const side = seg.dataset.side;
      seg.querySelectorAll('button').forEach(b => {
        b.classList.toggle('on', AI[side] === (b.dataset.v === 'ai'));
      });
    });
    const lg = $('segLvl');
    if (lg) lg.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', b.dataset.v === AI_LEVEL);
    });
    tagOf(curSide());
  }

  /* ------------------------------ 侧栏 ------------------------------ */
  const $ = id => document.getElementById(id);

  function renderPanel() {
    const tl = curTl(); if (!tl) return;
    const bi = timeOf(tl);
    const side = tl.boards[bi].side;

    $('turnDot').className = 'dot ' + side;
    $('turnName').textContent = SIDE_NAME[side];
    $('turnWhere').textContent = laneName(tl) + ' · t' + bi;
    tagOf(side);
    $('sLane').textContent = laneName(tl);
    $('sTime').textContent = 't' + bi;

    if (G.sel) {
      const p = tl.boards[bi].cells[idx(G.sel.x, G.sel.y)];
      const n = G.moves ? G.moves.length : 0;
      $('sPiece').textContent = p ? (KN[p.s][p.k] + '（' + n + ' 种走法）') : '—';
    } else {
      $('sPiece').textContent = '—';
    }

    /* 电脑上一次「想了多深、花了多久、看了几条时间线」——难度差别看得见 */
    const aiEl = $('sAi');
    if (aiEl) {
      const inf = G.aiInfo;
      if (inf) {
        const name = (LEVELS[inf.level] && LEVELS[inf.level].name) || inf.level || '电脑';
        const sec = inf.ms >= 1000 ? (inf.ms / 1000).toFixed(1) + 's' : inf.ms + 'ms';
        let s = name;
        if (inf.mcts) s += ' · 整盘模拟 ' + (inf.mctsSims || 0) + ' 次 / ' + (inf.worldDepth || 0) + ' 手深';
        else if (inf.world) s += ' · 整盘 ' + (inf.worldDepth || 0) + ' 层';
        else if (inf.depth) s += ' · ' + inf.depth + ' 层';
        if (inf.ms) s += ' · ' + sec;
        aiEl.textContent = s;
        aiEl.title = inf.mcts
          ? '整盘蒙特卡洛树搜索：在完整时空局面上反复模拟，专门裁决「该不该穿越」；普通着法仍由单棋盘战术深搜决定'
          : inf.world
            ? '整盘时间线搜索：把所有时间线当成一个局面来算，穿越之后对手怎么应对是真搜出来的'
            : '只在当前这张棋盘上搜索';
      } else aiEl.textContent = '—';
    }

    const chk = inCheckNow();
    $('sCheck').classList.toggle('on', !!chk);
    if (chk) $('sCheck').textContent = SIDE_NAME[side] + '被将军！';

    /* 时间线列表 */
    const box = $('lanes');
    box.innerHTML = '';
    for (const t of lanesTopDown()) {
      const el = document.createElement('div');
      el.className = 'lane' + (t.id === G.activeId ? ' act' : '') + (t.frozen ? ' frz' : '');
      el.dataset.lane = t.lane;
      const col = t.creator === 'b' ? '#3c4658' : t.creator === 'r' ? '#c0392b' : '#8a7a58';
      el.innerHTML =
        '<span style="width:7px;height:7px;border-radius:50%;background:' + col + ';flex:0 0 auto"></span>' +
        '<span class="nm">' + laneName(t) + '</span>' +
        (t.frozen ? '<span class="pill f">冻结</span>' : '') +
        (t.id === G.activeId ? '<span class="pill">现在</span>' : '') +
        '<span class="tt">t' + timeOf(t) + '</span>';
      box.appendChild(el);
    }

    /* 棋谱 */
    const lg = $('log');
    lg.innerHTML = G.log.slice(-40).map(e =>
      '<div class="li"><b class="' + e.side + '">' + (e.side === 'r' ? '红' : '黑') + '</b><span>' + e.text + '</span></div>'
    ).join('');

    /* 底部三条互斥：对局中提示、终局结算、复盘工具条 —— 统一在这里切 */
    syncReplayUI();
  }

  /* ------------------------------ 本局复盘 ------------------------------
     引擎每手存一份完整快照；这里只负责把某一帧调出来、驱动镜头和工具条。
     复盘期间棋盘只读：不能落子、电脑不会接着走、飞行动画也不会播。 */
  const escHtml = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let rpTimer = 0, rpPlaying = false;
  let endDismissKey = null;             // 用户关掉过哪一次终局结算条
  const endKey = () => G.over ? (G.over.winner + ':' + (G.ply || 0)) : null;

  function clearFlyForReplay() {
    if (fly && flyZ) cam.tz = flyZ;    // 飞行中被拉远的镜头要还回去
    fly = null; flyZ = 0;
  }
  function rpStop() {
    if (rpTimer) clearInterval(rpTimer);
    rpTimer = 0; rpPlaying = false;
  }
  function syncReplayUI() {
    const R = G.replay;
    const info = replayInfo();
    const active = !!(R && R.active);
    const over = !!G.over;
    const n = info.count - 1;
    const usable = info.count >= 2;

    const hint = $('hint'), endBar = $('endBar'), rpBar = $('rpBar');
    if (hint) hint.style.display = (active || over) ? 'none' : '';
    if (endBar) endBar.classList.toggle('on', over && !active && endDismissKey !== endKey());
    if (rpBar) rpBar.classList.toggle('on', active);

    const b = $('btnReplay');
    if (b) {
      b.disabled = !usable;
      /* 窄屏只显示 .ts 短文案（见 index.html 的媒体查询） */
      b.innerHTML = active
        ? '<span class="tl">退出复盘</span><span class="ts">退出</span>'
        : '<span class="tl">复盘</span><span class="ts">复盘</span>';
    }

    if (over && !active) {
      const res = $('endRes');
      if (res) {
        res.textContent = (G.over.winner === 'r' ? '红方胜' : '黑方胜') +
          (G.over.reason === 'no-moves' ? '（对方无棋可走）' : '');
        res.className = 'res ' + G.over.winner;
      }
      const st = $('endStat');
      if (st) st.textContent = '共 ' + n + ' 手 · ' +
        info.frames.filter(f => f.kind !== 'start' && f.kind !== 'spatial').length +
        ' 次时空穿越 · ' +
        (info.frames.length ? info.frames[info.frames.length - 1].lines : 1) + ' 条时间线';
    }

    if (!active) return;
    const i = R.idx, f = info.frames[i];
    const num = $('rpNum'); if (num) num.textContent = '第 ' + i + ' / ' + n + ' 手';
    const rg = $('rpRange'); if (rg) { rg.max = String(n); rg.value = String(i); }
    const lb = $('rpLabel');
    if (lb) {
      const tag = f && f.side ? '<b class="' + f.side + '">' + (f.side === 'r' ? '红' : '黑') + '</b> ' : '';
      lb.innerHTML = tag + escHtml(f ? f.label : '') +
        (f && f.note ? ' <span style="color:#a39880">· ' + escHtml(f.note) + '</span>' : '') +
        (f && f.over ? ' <b style="color:#c8372d">· 终局</b>' : '');
    }
    const pb = $('rpPlay'); if (pb) pb.textContent = rpPlaying ? '⏸ 暂停' : '▶ 播放';
    const atStart = i <= 0, atEnd = i >= n;
    ['rpFirst', 'rpPrev'].forEach(id => { const e = $(id); if (e) e.disabled = atStart; });
    ['rpNext', 'rpLast'].forEach(id => { const e = $(id); if (e) e.disabled = atEnd; });
  }

  function rpGoto(i) {
    if (!G.replay || !G.replay.active) return;
    clearFlyForReplay();
    userActTs = 0;                    // 允许镜头跟到这一手的棋盘
    replayGoto(i);                    // 内部触发重绘（含 syncReplayUI）
    focusActive();
  }
  function rpEnter() {
    if (!replayEnter()) return;       // 少于 1 手没什么可看的
    rpStop();
    clearFlyForReplay();
    userActTs = 0;
    focusActive(true);
    scheduleAI();                     // 复盘开始：掐掉待跑的电脑
    syncReplayUI();
  }
  function rpExit() {
    if (!G.replay || !G.replay.active) return;
    rpStop();
    replayExit();                     // 原样恢复真实局面（多半就是终局）
    clearFlyForReplay();
    syncReplayUI();
    scheduleAI();                     // 中途复盘退出后，轮到电脑就继续
  }
  function rpTogglePlay() {
    if (rpPlaying) { rpStop(); syncReplayUI(); return; }
    const R = G.replay;
    if (!R || !R.active) return;
    if (R.idx >= R.frames.length - 1) rpGoto(0);
    rpPlaying = true;
    rpTimer = setInterval(() => {
      const r = G.replay;
      if (!r || !r.active || r.idx >= r.frames.length - 1) { rpStop(); syncReplayUI(); return; }
      rpGoto(r.idx + 1);
    }, 850);
    syncReplayUI();
  }

  document.getElementById('lanes').addEventListener('click', e => {
    const row = e.target.closest('.lane');
    if (!row) return;
    focusLane(parseInt(row.dataset.lane, 10));
    closeSheet();
  });

  /* 手机上侧栏是抽屉：☰ 打开，点遮罩 / 选完就收起 */
  const asideEl = document.querySelector('aside');
  const scrimEl = $('scrim');
  function closeSheet() {
    if (asideEl) asideEl.classList.remove('on');
    if (scrimEl) scrimEl.classList.remove('on');
  }
  if ($('btnMenu')) $('btnMenu').onclick = () => {
    const on = asideEl.classList.toggle('on');
    scrimEl.classList.toggle('on', on);
  };
  if (scrimEl) scrimEl.onclick = closeSheet;

  document.querySelectorAll('.seg[data-side]').forEach(seg => {
    seg.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      AI[seg.dataset.side] = btn.dataset.v === 'ai';
      syncSegs();
      scheduleAI(160);
    });
  });

  /* 难度：只影响电脑怎么想，切换后立刻按新棋力重排 */
  const segLvl = $('segLvl');
  if (segLvl) {
    segLvl.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn || btn.dataset.v === AI_LEVEL) return;
      AI_LEVEL = btn.dataset.v;
      syncSegs();
      scheduleAI(120);
    });
  }

  /* ------------------------------ 按钮 ------------------------------ */
  function startNewGame() {
    rpStop();
    endDismissKey = null;
    if (G.replay && G.replay.active) rpExit();
    fly = null; flyZ = 0;
    newGame();
    focusActive(true);
    renderPanel();
    scheduleAI(500);
  }
  $('btnNew').onclick = startNewGame;
  $('btnEndNew').onclick = startNewGame;
  $('btnUndo').onclick = () => {
    rpStop(); endDismissKey = null;
    fly = null; flyZ = 0;
    undo();                         // 引擎内部会先退出复盘、再按手数截断帧
    renderPanel(); scheduleAI();
  };
  $('btnFit').onclick = () => fitAll();
  $('zin').onclick = () => zoomAt(1.28, VW / 2, VH / 2);
  $('zout').onclick = () => zoomAt(0.78, VW / 2, VH / 2);
  $('zfit').onclick = () => fitAll();
  $('btnRules').onclick = () => $('modal').classList.add('on');
  $('btnClose').onclick = () => $('modal').classList.remove('on');
  $('modal').addEventListener('click', e => { if (e.target.id === 'modal') $('modal').classList.remove('on'); });

  /* 复盘入口：顶栏按钮 + 终局结算条 + 工具条 */
  $('btnReplay').onclick = () => { if (G.replay && G.replay.active) rpExit(); else rpEnter(); };
  $('btnEndReplay').onclick = rpEnter;
  $('btnEndClose').onclick = () => { endDismissKey = endKey(); syncReplayUI(); };
  $('rpFirst').onclick = () => { rpStop(); rpGoto(0); };
  $('rpPrev').onclick = () => { rpStop(); rpGoto(G.replay.idx - 1); };
  $('rpNext').onclick = () => { rpStop(); rpGoto(G.replay.idx + 1); };
  $('rpLast').onclick = () => { rpStop(); rpGoto(replayInfo().count - 1); };
  $('rpPlay').onclick = rpTogglePlay;
  $('rpExit').onclick = rpExit;
  $('rpRange').addEventListener('input', e => {
    $('rpNum').textContent = '第 ' + e.target.value + ' / ' + (replayInfo().count - 1) + ' 手';
  });
  $('rpRange').addEventListener('change', e => { rpStop(); rpGoto(parseInt(e.target.value, 10)); });

  window.addEventListener('keydown', e => {
    if (G.replay && G.replay.active) {
      if (e.key === 'Escape') { e.preventDefault(); rpExit(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); rpStop(); rpGoto(G.replay.idx - 1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); rpStop(); rpGoto(G.replay.idx + 1); return; }
      if (e.key === 'Home') { e.preventDefault(); rpStop(); rpGoto(0); return; }
      if (e.key === 'End') { e.preventDefault(); rpStop(); rpGoto(replayInfo().count - 1); return; }
      if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); rpTogglePlay(); return; }
      return;                       // 复盘时别让 Ctrl+Z 悔棋
    }
    if (e.key === 'Escape') $('modal').classList.remove('on');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); renderPanel(); }
  });

  /* ------------------------------ 规则文本 ------------------------------ */
  $('rules').innerHTML = `
    <h4>一句话</h4>
    <p>用中国象棋的走法，在<b>多条平行时间线</b>之间下棋。棋子可以<b>穿越回过去</b>，
       在过去的某一刻插一脚，从那里长出一条新的时间线来。</p>

    <h4>时间线怎么排</h4>
    <ul>
      <li>横向 = 时间：一条线上的棋盘从左到右，<code>t0</code> 是开局，越右越晚。</li>
      <li>纵向 = 平行世界：<b>主线在中间，黑方开出的线在上方，红方开出的线在下方。</b></li>
      <li>每个棋盘的右边那张就是这条线的"现在"。蓝色<b>竖线</b>标出来的，就是全盘眼下要下的那一格棋盘。</li>
    </ul>

    <h4>回合顺序：一条一条走完</h4>
    <p>任何时候只有<b>一条</b>时间线能动，就是"现在最靠前（时刻最早）"的那条。
       必须把它走完、追平别的线，才轮到下一条。</p>
    <p><b>穿越是这一方的一手棋，走完就交棒</b>：棋子落进过去之后，这一方<b>不能接着再走</b>——
       落点右边会<b>立刻开出一张「对方回合」的棋盘</b>（局面和落点一模一样，只是换了回合），
       镜头跟过去，下一手马上归对方。所以新线上会连着出现两张相同的棋盘，
       第二张上写着「⇢ 交给对方」。</p>

    <h4>冻结</h4>
    <p>一方开出的时间线如果比对方<b>多出 2 条及以上</b>，超出的那几条先<b>冻结</b>（❄），
       不参战、不接受落子。等对方也开出线来、数量追上，才会解冻。
       这样可以防止一个人疯狂造线。</p>

    <h4><span class="tag p">穿越</span>时间穿越</h4>
    <p><b>时间轴上的一"格" = 你自己走的一个回合</b>，不是一张棋盘。棋盘是按半回合排的
       （红一张、黑一张…），<b>对方走的那半回合不计入间隔</b>：所以"退回 1 格"= 回到
       <b>上一次轮到你走</b>的那张棋盘（往前数 2 张）。于是所有穿越都只落在自己的回合上，
       仕 / 士 的「斜走一步 = 横一格 ＋ 退一格」也终于走得通了。</p>
    <p>把"时间"和"世界线"也当成坐标轴，一共 <code>(x, y, 时刻, 世界线)</code> <b>四根轴</b>。
       <b>马</b>与<b>相 / 象</b>的走法可以统一成一句话：<b>任选两根不同的轴</b> ——
       马是「一根走 1、另一根走 2」（日字），相是「<b>两根都走 2</b>」（田字）；
       原版棋盘上的走法只是取 <code>(x, y)</code> 这一对轴而已。
       <b>车、炮</b>沿时间轴滑行，<b>仕 / 士</b>是「两根轴各走 1」的斜走一步。
       选中棋子后，紫色的<span class="mk t" style="vertical-align:middle"></span>标记是时间穿越，
       橙色的<span class="mk c" style="vertical-align:middle"></span>标记是跨世界线：</p>
    <ul>
      <li><b>车</b>：在<b>同一个交点</b>上一直往后退，一次退一格（一个自己的回合），
          <b>能退多远退多远</b>——直到被棋子挡住为止。车<b>不沿时间轴吃子</b>，
          挡路的子（不管敌我）就是尽头。</li>
      <li><b>炮</b>：<b>完全沿用车的滑行</b>（同一交点往后滑、遇子即停）；
          但撞上的那个「第一个子」如果是<b>敌子</b>，它就直接落下去<b>吃掉</b>——
          <b>只吃第一个</b>，绝不隔子吃第二个。</li>
      <li><b>马</b>：日字 = 四根轴里<b>任选两根</b>，一根走 2、另一根走 1
         （时间的单位就是上面说的那个"格"）。除了「空间 2 ＋ 退 1 格」「空间 1 ＋ 退 2 格」，
         它还能 <b>空间 2 ＋ 世界线 1</b>、<b>世界线 2 ＋ 空间 1</b>、<b>世界线 1 ＋ 退 2 格</b>、
         <b>世界线 2 ＋ 退 1 格</b>。后两种正好让马<b>落回自己原来的格子</b>。
         <b>马腿</b>按"2"那根轴算：2 落在时间轴上时，腿在「退 1 格」那张棋盘上；
         2 落在世界线上时，<b>中间那条世界线必须存在</b>。</li>
      <li><b>相 / 象</b>：田字 = 同样<b>任选两根轴、两根都走 2</b>。取 <code>(x, y)</code>
          就是原版的斜走两格；取 <code>(x, 时刻)</code> 是 <b>空间 2 ＋ 退 2 格</b>；
          含世界线的还有 <b>空间 2 ＋ 2 条世界线</b>、<b>2 格时间 ＋ 2 条世界线</b>
          （后一种正好<b>落回自己原来的格子</b>）。<b>象眼</b> = 两条轴各走一半的那个中点：
          空间走到一半的那一格必须空着，中间那条世界线也必须存在。仍然<b>不过河</b>。</li>
      <li><b>仕 / 士</b>：斜走一步在两个平面上都成立——<b>横一格 ＋ 退 1 格</b>（同一行，
          退到自己上一个回合），或者 <b>竖一格 ＋ 跨一条世界线</b>（<b>同一刻</b>，时刻不动）。
          两条路都得落在自己的<b>九宫</b>里，也不能只动一根轴。</li>
      <li><b>帅 / 将、兵 / 卒</b>：不参与穿越，只在当前棋盘上按原版走。</li>
      <li><b>只在自己回合的棋盘上落脚</b>：对方走的那半回合不算一格、不挡路、更不能落上去。</li>
      <li><b>不存在的棋盘跳不过去</b>：目标时间线上没有那一刻的棋盘（比如那条线还很短），
          这一步就不成立——不会凭空跳进一片空白。</li>
      <li><b>路径上的别子会挡路</b>：中间每一格（自己的回合那张）对应的格子都必须是空的。
         <b>唯一的例外是它自己</b>——同一个棋子一直待着的那一格不算障碍，否则"原地退回"
         永远会被"昨天的我"顶回来，等于没有穿越能力。
         但你<b>另外那颗子</b>照样堵（敌子对炮来说是猎物，见上）。</li>
    </ul>
    <p>穿越落子在过去的 <code>t_dest</code>，会立刻在那里<b>开一条新时间线</b>：
       <code>0…t_dest-1</code> 共用历史，<code>t_dest</code> 那一刻多出你这枚棋子。
       <b>谁扰动，这一格就归谁</b>——红方穿出来的那张棋盘是<b>红框</b>；紧接着
       <code>t_dest+1</code> 开出的那张是<b>黑框</b>，也就是交棒的那一张（局面不变、只换回合），
       下一手立刻归黑方。所以同一时刻、上下所有时间线的边框颜色永远是一致的。
       原本的时间线则继续前进一格（那枚棋子已经离开，不见了）。</p>

    <h4><span class="tag o">炮</span>炮的特殊规则：只跨一根轴，吃掉原位上的子</h4>
    <p>在原版炮的规则之上，炮多了一项<b>不需炮架</b>的本事：跨到<b>另一个时间</b>或<b>另一个世界</b>，
       落在<b>自己原本站的那一格</b>上吃掉敌人（橙色的<span class="mk c" style="vertical-align:middle"></span>标记）。
       <b>一次只跨一根轴</b>：跨时间就只换时刻（还在自己这条线上），跨世界就只换世界（<b>时刻不动</b>）——
       <b>既换时间又换世界就是斜着穿越，不允许</b>。</p>
    <ul>
      <li><b>跨一个时间</b>：在自己这条线上沿时间轴往后退（一次退一格 = 一个自己的回合），落点还是这一格；
          路上空着就一路退，撞到的<b>第一个子</b>是敌子就落下去吃掉它。</li>
      <li><b>跨一个世界</b>：到<b>紧邻</b>的那条时间线上，<b>同一刻、同一格</b>；
          那一格上<b>正好有对方的子</b>才走得动，跨过去吃掉——空着不能去（<b>不能空降</b>）。</li>
    </ul>
    <p><b>炮会亲自走过去</b>：吃掉的敌子被清除，炮本身从原来那条线<b>消失</b>，
       出现在目标线的<b>那一刻及其之后的所有棋盘</b>上——就像是"它一直在那里"。
       原来那条线则继续前进一格。</p>
    <p>限制：<b>只吃第一个子</b>，越不过它去够第二个；第一个子是<b>自己人</b>就被挡住（不吃自己人）；
       那一刻必须<b>轮到自己</b>；跨世界时那颗敌子还必须从那一刻起到那条线的现在
       <b>一直待在原地</b>（否则历史会自相矛盾）；<b>将 / 帅 不能这样被吃</b>；
       那条线还得<b>真有这一刻的棋盘</b>（线太短就跨不过去）。</p>

    <h4>胜负</h4>
    <p>吃掉对方<b>将/帅</b>即胜（任何时间线上的都算）。另外，轮到你走却 <b>无棋可走</b> 也算负。</p>

    <h4>人机对战</h4>
    <p>右侧「对局」里可以把 <b>红方 / 黑方</b> 分别设成 <b>真人</b> 或 <b>电脑</b>：
       两个真人 = 同一台电脑轮流下；一真一机 = 人机；两个电脑 = 看两个 AI 互相下。</p>
    <p><b>电脑棋力</b>四档，随时可切，切完立刻按新棋力重算：</p>
    <table class="lv">
      <tr><th>简单</th><td>只看吃没吃到，几乎不设防，会白送子。新手先拿它练手。</td></tr>
      <tr><th>普通</th><td>三层搜索 + 静止搜索（把兑子追到底）：能看到「你两步之后吃回来」这种反手，
          不会再随手送子。默认就是这一档。</td></tr>
      <tr><th>困难</th><td>四层搜索 + 置换表，候选着法筛到 40 个（含全部吃子），能算几步以上的布置和兑子。</td></tr>
      <tr><th>大师</th><td><b>最高 8 层</b>单棋盘战术搜索 + <b>置换表 / PVS / 后期着法削减</b> +
          <b>整盘时间线搜索</b>：把每条时间线当成一个局面来推演，穿回过去之后
          对手被迫在哪条线上应、跨世界线吃子会不会被反穿，都是算出来的。
          整盘评估还会算<b>时间线数量、现在线归谁、冻结线、可回溯的历史深度</b>，
          让「要不要开新线／穿回去」有据可依；普通着法一律交给战术深搜，不被改选。
          这套配置是量化调出来的：300 道战术题命中率 46% → 70%，
          对上一版自动对局 12 局 11 胜 0 负 1 和。一步约 1～3 秒。
          代码里另留了一版<b>整盘蒙特卡洛树搜索（MCTS）</b>实验开关：会模拟分叉、
          穿越、交棒来裁决「该不该穿越」，但对局基准未测出胜率提升，默认关闭。</td></tr>
    </table>
    <p>轮到电脑时会自动落子，这段时间棋盘不接受点击；顶栏那个小标会显示「思考中…」。
       右侧「电脑」那一行会写出它上一次思考的<b>深度和耗时</b>——
       带「整盘 N 层」的就是启用了时间线视野，鼠标停上去有说明。</p>

    <h4>界面怎么读</h4>
    <ul>
      <li><b>边框颜色 = 该谁下</b>：那张棋盘该黑方走就是<b>黑框</b>，该红方走就是<b>红框</b>。
          这个标记<b>每一张棋盘都有、永久保留</b>（历史棋盘只是淡一点），所以整条线是红黑交替的——
          "哪一刻轮到谁"扫一眼就清楚。正在等你落子的那张加粗、带光晕。</li>
      <li>蓝色<b>竖线</b>标出"现在"所在的时刻；每条线最右边那张就是它的现在。</li>
      <li><b>新时间线只画分叉之后的部分</b>：分叉之前的棋盘跟它穿出来的那条线完全一样，
          不再重复画。一条半透明<b>紫色箭头</b>会从那颗子出发的位置，绕到新线的落点——
          「谁、从哪个时刻、穿到哪一格」一眼就能看清。</li>
      <li><b>箭头是永久的</b>：每一次穿越都会在地上留一道痕迹，一直留到这局结束 ——
          紫色 = 时间穿越开出的新线，<span class="mk c" style="vertical-align:middle"></span>橙色 = 炮 / 马 / 相 / 士跨到别的世界线。
          最新的一道亮一些，早先的淡一些（但不会被抹掉），所以回头看整盘棋
          「这些世界是怎么长出来的」，顺着箭头就能一路倒推回去。</li>
    </ul>

    <h4>操作</h4>
    <ul>
      <li>点击棋子看走法，点击标记落子；空白处点击取消。轮到电脑时不会响应你的点击。</li>
      <li><b>滚轮缩放</b>（以鼠标位置为锚点），<b>拖动平移</b>；右下角 <code>+</code> <code>−</code> <code>⤢</code>
          分别是放大、缩小、全览全部时间线。</li>
      <li>每走一步，镜头都会自动飞回"现在该下"的那张棋盘；右上角也能切到任一条线。</li>
      <li><code>Ctrl/⌘ + Z</code> 悔棋。</li>
      <li><b>本局复盘</b>：一局结束后底部会出现结算条，点「本局复盘」（或顶栏「复盘」）就能逐手回看。
          拖动进度条可跳到任意一手，<code>←</code> <code>→</code> 单步、<code>空格</code> 自动播放、
          <code>Home / End</code> 首末手、<code>Esc</code> 退出。复盘时棋盘是只读的历史快照：
          棋子、时间线、回合边框、永久箭头和上一手高亮都按当时原样还原，镜头也会跟到那一手该下的棋盘。</li>
    </ul>
  `;

  /* ------------------------------ 启动 ------------------------------ */
  function init() {
    newGame();
    G.onActiveChange = () => focusActive();
    G.onUpdate = renderPanel;
    resize();
    if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(cvs.parentElement);
    cam.z = cam.tz = defaultZoom();
    focusActive(true);
    renderPanel();
    syncSegs();
    scheduleAI(600);
    booted = true;
    render();                   // 先同步画一帧，不等 rAF
    requestAnimationFrame(frame);
  }

  let rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { resize(); }, 120);
  });

  init();
})();
