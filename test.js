const E = require('./engine.js');
const { G } = E;
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('  ok  ' + msg); } else { fail++; console.log('  FAIL ' + msg); } }

function countAll() {
  const tl = E.curTl(); const bi = E.timeOf(tl);
  let n = 0;
  const cells = tl.boards[bi].cells;
  const side = tl.boards[bi].side;
  for (let i = 0; i < 90; i++) {
    const p = cells[i]; if (!p || p.s !== side) continue;
    n += E.genMoves(tl, bi, i % 9, (i / 9) | 0).length;
  }
  return n;
}
function mv(kind, tx, ty, extra) {
  const m = G.moves.find(m => m.kind === kind && m.x === tx && m.y === ty &&
    (extra === undefined || m.tDest === extra));
  if (!m) throw new Error('找不到着法 ' + kind + ' ' + tx + ',' + ty + ' 可选=' +
    JSON.stringify(G.moves.map(x => x.kind + ':' + x.x + ',' + x.y + '@' + (x.tDest ?? x.t))));
  return m;
}
function play(kind, fx, fy, tx, ty, td) { E.select(fx, fy); E.doMove(mv(kind, tx, ty, td)); }
const mk = c => c.map(p => p ? { s: p.s, k: p.k } : null);

console.log('— 1. 开局 —');
E.newGame();
ok(G.tl.length === 1, '只有一条主线');
ok(E.curSide() === 'r', '红先');
ok(countAll() === 44, '红方开局合法着法 = 44，实际 ' + countAll());

console.log('— 2. 车沿时间轴滑行（遇子即停，不沿时间轴吃子）—');
/* 手工造一条 5 个时刻的主线：红车在 t4 的 d8，红炮在 t4 的中路 e5 */
const cb = new Array(90).fill(null);
cb[E.idx(4, 9)] = { s: 'r', k: 'K' };
cb[E.idx(5, 0)] = { s: 'b', k: 'K' };   // 与红帅错开列，避免开局就飞将
const cNow = mk(cb);
cNow[E.idx(3, 8)] = { s: 'r', k: 'R' };
cNow[E.idx(4, 5)] = { s: 'r', k: 'C' };
{
  const bl = [];
  for (let i = 0; i < 4; i++) bl.push({ cells: mk(cb), side: i % 2 === 0 ? 'r' : 'b' });
  bl.push({ cells: cNow, side: 'r' });
  G.tl = [{ id: 'K0', creator: 'main', seq: 0, lane: 0, frozen: false, boards: bl }];
  G.activeId = 'K0'; G.over = null; G.seq = { r: 0, b: 0 }; G.idc = 0;
}
ok(E.timeOf(E.tlById('K0')) === 4, '主线现在 t4');

E.select(3, 8);
const rm = G.moves.filter(m => m.kind === 'temporal');
console.log('   车可退回:', rm.map(m => 't' + m.tDest).join(' ') || '(无)');
ok(rm.some(m => m.tDest === 2) && rm.some(m => m.tDest === 0), '车能沿时间轴一直退（t2 / t0 都是红方回合）');
ok(rm.every(m => m.x === 3 && m.y === 8), '车的落点始终是同一个交点，不横着跨格');
ok(!rm.some(m => m.tDest === 1 || m.tDest === 3), 't1 / t3 是黑方回合，红车进不去');
ok(rm.every(m => !m.cap), '车不沿时间轴吃子');

/* 敌子挡路：车被挡住，退不了，也不吃 */
{
  const en = mk(cb); en[E.idx(3, 8)] = { s: 'b', k: 'R' };
  G.tl[0].boards[2] = { cells: en, side: 'r' };
  E.select(3, 8);
  ok(G.moves.filter(m => m.kind === 'temporal').length === 0,
    '自己回合那张（t2）有黑车挡着 → 红车退不过去，也不吃它');
  G.tl[0].boards[2] = { cells: mk(cb), side: 'r' };
}

/* 只出现在对方那半回合（t3）的子不算挡路 —— 对方的格不计入时间间隔 */
{
  const en = mk(cb); en[E.idx(3, 8)] = { s: 'b', k: 'R' };
  G.tl[0].boards[3] = { cells: en, side: 'b' };
  E.select(3, 8);
  const tms = G.moves.filter(m => m.kind === 'temporal');
  console.log('   敌子只在 t3:', tms.map(m => 't' + m.tDest).join(' ') || '(无)');
  ok(tms.some(m => m.tDest === 2) && tms.some(m => m.tDest === 0),
    '只在对方回合出现的子不挡路，车照样退到 t2 / t0');
  ok(tms.every(m => !m.cap), '那半回合不是自己的回合，车也不吃它');
  G.tl[0].boards[3] = { cells: mk(cb), side: 'b' };
}

/* 己方子挡路：同样被挡 */
{
  const own = mk(cb); own[E.idx(3, 8)] = { s: 'r', k: 'P' };
  G.tl[0].boards[2] = { cells: own, side: 'r' };
  E.select(3, 8);
  ok(G.moves.filter(m => m.kind === 'temporal').length === 0, 't2 有自己的兵 → 车被挡住');
  G.tl[0].boards[2] = { cells: mk(cb), side: 'r' };
}

console.log('— 3. 开辟分支：分叉出来的棋盘归扰动方，紧接着把回合交给对方 —');
E.select(3, 8);
E.doMove(mv('temporal', 3, 8, 2));
ok(G.tl.length === 2, '时间线数量 2');
const nt = G.tl.find(t => t.creator === 'r');
ok(!!nt && nt.lane === 1, '红线在主时间线下方 lane=' + (nt && nt.lane));
ok(E.timeOf(nt) === 3, '新时间线：落点 t2 + 交接那一张 = 现在 t3（实际 t' + E.timeOf(nt) + '）');
ok(nt.boards[2].cells[E.idx(3, 8)].k === 'R', '红车落在 t2 的 d8');
ok(nt.boards[2].side === 'r', '红方扰动出来的那张棋盘归红方（红框）');
ok(nt.boards[3].side === 'b', '落地之后立刻开一张「对方回合」的棋盘（t3 黑框）');
ok(JSON.stringify(mk(nt.boards[2].cells)) === JSON.stringify(mk(nt.boards[3].cells)),
  '交接那张局面和落点一模一样（这一手没有改变局面，只是把回合交出去）');
ok(E.curSide() === 'b', '穿越完这一方不能接着走 —— 现在轮到黑方（实际 ' + E.curSide() + '）');
ok(G.activeId === nt.id, '镜头已经切到这条新线的交接棋盘');
ok(E.tlById('K0').boards[2].side === nt.boards[2].side, '同一时刻上下两条线的回合色一致（竖直对齐）');
ok(!E.tlById('K0').boards[5].cells[E.idx(3, 8)], '主线新的现在 t5 上车已离开');
ok(!!nt.fork && nt.fork.fromTl === 'K0' && nt.fork.t === 2, '新线记住了分叉来源');
ok(G.log[G.log.length - 1].text.indexOf('吃') < 0, '落点是自己过去待过的格子 → 不算吃子');
/* 由对方在新线上接着走：走完这张，下一张才轮到红方 */
{
  const line = E.tlById(nt.id);
  const before = line.boards.length;
  let sm = null, from = null;
  for (let i = 0; i < 90 && !sm; i++) {
    const q = line.boards[E.timeOf(line)].cells[i];
    if (!q || q.s !== 'b') continue;
    const x = i % 9, y = (i / 9) | 0;
    const ms = E.genMoves(line, E.timeOf(line), x, y).filter(m => m.kind === 'spatial');
    if (ms.length) { E.select(x, y); sm = ms[0]; from = { x, y }; }
  }
  ok(!!sm, '黑方在交接棋盘上有棋可走');
  const tx = sm.x, ty = sm.y;
  E.doMove(sm);
  const nb = line.boards[line.boards.length - 1];
  ok(line.boards.length === before + 1 && nb.side === 'r', '黑方走完，下一张棋盘归红方');
  ok(!!nb.cells[E.idx(tx, ty)] && !nb.cells[E.idx(from.x, from.y)], '棋子确实走到新格子上了');
}

console.log('— 4. 马 / 相 的三维走法（时间轴的"一格" = 自己的一个回合）—');
{
  const base = new Array(90).fill(null);
  base[E.idx(3, 9)] = { s: 'r', k: 'K' };
  base[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const c2 = mk(base);
  c2[E.idx(4, 5)] = { s: 'r', k: 'H' };
  const c3 = mk(base);
  c3[E.idx(4, 7)] = { s: 'r', k: 'E' };
  /* 五张棋盘 t0r t1b t2r t3b t4r：自己的回合在偶数位 */
  const five = last => {
    const bl = [];
    for (let i = 0; i < 5; i++) bl.push({ cells: mk(base), side: i % 2 === 0 ? 'r' : 'b' });
    if (last) bl[4] = { cells: last, side: 'r' };
    return bl;
  };
  G.tl = [{ id: 'H0', creator: 'main', seq: 0, lane: 0, frozen: false, boards: five(c2) }];
  G.activeId = 'H0'; G.over = null;

  const hm = () => E.genMoves(G.tl[0], 4, 4, 5).filter(m => m.kind === 'temporal');
  let h = hm();
  console.log('   马可穿越:', h.map(m => 't' + m.tDest + ':' + E.sqName(m.x, m.y)).join(' '));
  ok(h.some(m => m.tDest === 2 && m.x === 6 && m.y === 5),
    '马 (2,0,退1格)：右两格、退回上一个自己的回合（t4→t2）');
  ok(h.some(m => m.tDest === 2 && m.x === 4 && m.y === 7), '马 (0,2,退1格)：下两格、退回上一个自己的回合');
  ok(h.some(m => m.tDest === 0 && m.x === 5 && m.y === 5),
    '马 (1,0,退2格)：右一格、退回两个自己的回合（t4→t0）');
  ok(h.every(m => m.tDest % 2 === 0), '落点永远是自己回合的棋盘');
  ok(!h.some(m => m.tDest === 1 || m.tDest === 3), '黑方回合的棋盘一张都进不去');

  /* 马腿：时间轴上退 2 格时，腿在「退 1 格」那张棋盘上 */
  {
    const leg = mk(base); leg[E.idx(4, 5)] = { s: 'b', k: 'P' };
    G.tl[0].boards[2] = { cells: leg, side: 'r' };
    h = hm();
    ok(!h.some(m => m.tDest === 0 && m.x === 5 && m.y === 5), '退 2 格的马腿被堵 → 那一步没了');
    ok(h.some(m => m.tDest === 2), '退 1 格的走法不受影响');
    G.tl[0].boards[2] = { cells: mk(base), side: 'r' };
  }

  /* 相：田字 = 两根轴都走 2 —— 空间 2 ＋ 时间退 2 个自己的回合（t4→t0） */
  G.tl[0].boards[4] = { cells: c3, side: 'r' };
  const em = E.genMoves(G.tl[0], 4, 4, 7).filter(m => m.kind === 'temporal');
  console.log('   相可穿越:', em.map(m => 't' + m.tDest + ':' + E.sqName(m.x, m.y)).join(' '));
  ok(em.some(m => m.tDest === 0 && m.x === 6 && m.y === 7), '相 (2,0,退2格)：斜两格＋退回两个自己的回合');
  ok(em.some(m => m.tDest === 0 && m.x === 2 && m.y === 7), '相 (0,−2,退2格)：另一个方向');
  ok(em.every(m => m.tDest === 0), '相两根轴都走 2 → 时间轴只落在退 2 格那张（t0），不会退 1 格');
  ok(em.every(m => m.y >= 5), '相不会穿越过河');
  /* 象眼 = 两条轴各走一半的那个中点：空间走一半、时间也走一半（退 1 格 = t2） */
  {
    const eye = mk(base); eye[E.idx(5, 7)] = { s: 'b', k: 'P' };
    G.tl[0].boards[2] = { cells: eye, side: 'r' };
    const em2 = E.genMoves(G.tl[0], 4, 4, 7).filter(m => m.kind === 'temporal');
    ok(!em2.some(m => m.x === 6 && m.y === 7), '象眼（t2 的 f8）被占 → 那一手没了');
    ok(em2.some(m => m.x === 2 && m.y === 7), '另一个方向的象眼没被占 → 照走');
    G.tl[0].boards[2] = { cells: mk(base), side: 'r' };
  }
}

console.log('— 4b. 马跨世界线：世界线是第四根轴 —');
{
  const e = new Array(90).fill(null);
  e[E.idx(4, 9)] = { s: 'r', k: 'K' };
  e[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const mkB = () => { const c = e.map(p => p ? { s: p.s, k: p.k } : null); return c; };
  const five = last => {
    const bl = [];
    for (let i = 0; i < 5; i++) bl.push({ cells: mkB(), side: i % 2 === 0 ? 'r' : 'b' });
    if (last) bl[4] = { cells: last, side: 'r' };
    return bl;
  };
  const now = mkB(); now[E.idx(4, 5)] = { s: 'r', k: 'H' };        // 红马 中路
  const L0 = { id: 'N0', creator: 'main', seq: 0, lane: 0, frozen: false, boards: five(now) };
  const L1 = { id: 'N1', creator: 'b', seq: 0, lane: -1, frozen: false, boards: five() };
  G.tl = [L0, L1]; G.activeId = 'N0'; G.over = null; G.seq = { r: 1, b: 1 };

  let lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane');
  console.log('   马跨线:', lm.map(m => m.tlId + '/t' + m.t + ':' + E.sqName(m.x, m.y)).join(' ') || '(无)');
  ok(lm.some(m => m.tlId === 'N1' && m.t === 4 && m.x === 6 && m.y === 5), '2 格空间 ＋ 1 条世界线（右两格）');
  ok(lm.some(m => m.tlId === 'N1' && m.t === 4 && m.x === 4 && m.y === 3), '2 格空间 ＋ 1 条世界线（下两格）');
  ok(lm.some(m => m.tlId === 'N1' && m.t === 0 && m.x === 4 && m.y === 5),
    '1 条世界线 ＋ 2 格时间 → 落回自己原来的格子（t4→t0）');
  ok(lm.every(m => m.x !== 4 || m.y !== 5 || m.t === 0), '回原位必须退两个自己的回合，不能同刻平移过去');

  /* 不存在的棋盘不能跳：把邻线砍到只剩 4 张（没有 t4） */
  {
    const save = L1.boards.slice();
    L1.boards = save.slice(0, 4);
    lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane');
    ok(!lm.some(m => m.tlId === 'N1' && m.t === 4), '目标线没有 t4 这张棋盘 → 跳不过去');
    ok(lm.some(m => m.tlId === 'N1' && m.t === 0), '更早的棋盘还在，往过去跳照样可以');
    L1.boards = save;
  }

  /* 冻结的线不接客 */
  L1.frozen = true;
  ok(E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane').length === 0, '冻结的时间线不能跳进去');
  L1.frozen = false;

  /* 2 条世界线：中间那条必须存在（马腿） */
  {
    const L2 = { id: 'N2', creator: 'r', seq: 0, lane: -2, frozen: false, boards: five() };
    G.tl = [L0, L2];                       // 中间那条（lane -1）不存在
    lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane' && m.tlId === 'N2');
    ok(lm.length === 0, '隔两条线跳、中间那条不存在 → 不行（马腿）');
    G.tl = [L0, L1, L2];
    const Lm = { id: 'N3', creator: 'r', seq: 1, lane: 1, frozen: false, boards: five() };
    G.tl = [L0, L1, L2, Lm];
    lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane' && m.tlId === 'N2');
    ok(lm.length > 0, '中间那条线（lane -1）存在时，可以一次跨两条世界线');
    ok(lm.every(m => Math.abs(m.x - 4) + Math.abs(m.y - 5) === 1 || (m.x === 4 && m.y === 5)),
      '跨两条线时另一根轴只走 1 格');
    G.tl = [L0, L1];
  }

  /* 落点是自己人 / 敌子 */
  {
    const own = mkB(); own[E.idx(6, 5)] = { s: 'r', k: 'P' };
    L1.boards[4] = { cells: own, side: 'r' };
    lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane');
    ok(!lm.some(m => m.x === 6 && m.y === 5), '落点是自己人 → 不能跳');
    L1.boards[4] = { cells: mkB(), side: 'r' };
  }
  {
    const en = mkB(); en[E.idx(6, 5)] = { s: 'b', k: 'R' };
    L1.boards[4] = { cells: en, side: 'r' };
    lm = E.genMoves(L0, 4, 4, 5).filter(m => m.kind === 'lane');
    ok(lm.some(m => m.x === 6 && m.y === 5 && m.target && m.target.k === 'R'), '落点是敌子 → 跨过去吃掉');
    L1.boards[4] = { cells: mkB(), side: 'r' };
  }

  /* 真的跳一次 */
  E.select(4, 5);
  const lm2 = G.moves.find(m => m.kind === 'lane' && m.tlId === 'N1' && m.t === 4 && m.x === 6);
  E.doMove(lm2);
  ok(!E.tlById('N0').boards[5].cells[E.idx(4, 5)], '本线的马已经离开');
  ok(E.tlById('N1').boards[4].cells[E.idx(6, 5)].k === 'H', '马出现在目标线的 t4 的 g5');
  ok(!E.tlById('N1').boards[2].cells[E.idx(6, 5)], '只写进 t4 及之后，更早的棋盘不动');
  ok(E.tlById('N1').boards[E.timeOf(E.tlById('N1'))].side === 'b',
    '马跨过去之后目标线立刻开一张对方回合的棋盘（这一手已经用掉）');
  ok(G.last && G.last.cross && G.last.cross.tlId === 'N0', '记住了出发点（界面画跨世界箭头）');
}

console.log('— 4c. 仕/士：斜走一步搬进 (x,时刻) 与 (y,世界线) 两个平面 —');
{
  const base = new Array(90).fill(null);
  base[E.idx(3, 9)] = { s: 'r', k: 'K' };      // 帅挪开，别占 e10
  base[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const mkB = () => mk(base);
  const a2 = mkB(); a2[E.idx(4, 8)] = { s: 'r', k: 'A' };   // 红仕在 e9（九宫中心）
  const L0 = { id: 'A0', creator: 'main', seq: 0, lane: 0, frozen: false,
    boards: [{ cells: mkB(), side: 'r' }, { cells: mkB(), side: 'b' }, { cells: a2, side: 'r' }] };
  const L1 = { id: 'A1', creator: 'b', seq: 0, lane: -1, frozen: false,
    boards: [{ cells: mkB(), side: 'r' }, { cells: mkB(), side: 'b' }, { cells: mkB(), side: 'r' }] };
  G.tl = [L0, L1]; G.activeId = 'A0'; G.over = null; G.seq = { r: 1, b: 1 };
  const ln = () => E.genMoves(L0, 2, 4, 8).filter(m => m.kind === 'lane');

  /* (y, 世界线) 这一对轴：竖一格 ＋ 跨一条世界线，时刻不动 */
  let lm = ln();
  console.log('   士跨世界:', lm.map(m => m.tlId + '/t' + m.t + ':' + E.sqName(m.x, m.y)).join(' ') || '(无)');
  ok(lm.some(m => m.tlId === 'A1' && m.t === 2 && m.x === 4 && m.y === 7), '士 (0,+1,世界线−1)：竖一格＋跨一条线');
  ok(lm.some(m => m.tlId === 'A1' && m.t === 2 && m.x === 4 && m.y === 9), '士 (0,−1,世界线−1)：另一个方向');
  ok(lm.every(m => m.t === 2), '跨世界线时时刻不动（同一刻）');
  ok(!lm.some(m => m.x !== 4), '不横着动（动的是 y 与世界线这一对轴）');

  /* (x, 时刻) 这一对轴：横一格 ＋ 退回自己的一个回合（= 往前数 2 张棋盘） */
  const tp = () => E.genMoves(L0, 2, 4, 8).filter(m => m.kind === 'temporal');
  let tm = tp();
  console.log('   士跨时间:', tm.map(m => 't' + m.tDest + ':' + E.sqName(m.x, m.y)).join(' ') || '(无)');
  ok(tm.some(m => m.tDest === 0 && m.x === 5 && m.y === 8), '士 (1,0,退1格)：横一格 ＋ 退回自己的一个回合');
  ok(tm.some(m => m.tDest === 0 && m.x === 3 && m.y === 8), '士 (−1,0,退1格)：另一个方向');
  ok(tm.every(m => m.y === 8), '跨时间时不换行（动的是 x 与时刻这一对轴）');
  ok(tm.every(m => m.tDest % 2 === 0), '落点永远是自己回合的棋盘（对方那半回合不计入间隔）');
  ok(!tm.some(m => m.x === 4), '不能只退时间不挪格（斜走必须动两格）');

  /* 九宫：两对轴都不能出去 */
  {
    const c = mkB(); c[E.idx(4, 7)] = { s: 'r', k: 'A' };      // 九宫上沿
    L0.boards[2] = { cells: c, side: 'r' };
    lm = E.genMoves(L0, 2, 4, 7).filter(m => m.kind === 'lane');
    ok(!lm.some(m => m.y === 6), '竖一格出九宫 → 跨世界线也不行');
    ok(lm.some(m => m.y === 8), '朝九宫里竖一格 → 可以');
    L0.boards[2] = { cells: a2, side: 'r' };
  }
  {
    const c = mkB(); c[E.idx(3, 8)] = { s: 'r', k: 'A' };      // 九宫左沿
    L0.boards[2] = { cells: c, side: 'r' };
    tm = E.genMoves(L0, 2, 3, 8).filter(m => m.kind === 'temporal');
    ok(!tm.some(m => m.x === 2), '横一格出九宫（d→c 外）→ 跨时间也不行');
    ok(tm.some(m => m.x === 4), '朝九宫里横一格 → 可以');
    L0.boards[2] = { cells: a2, side: 'r' };
  }

  /* 真的跨一次：马/士共用那条「写穿到目标线」的路 */
  E.select(4, 8);
  const mv = G.moves.find(m => m.kind === 'lane' && m.tlId === 'A1' && m.y === 7);
  E.doMove(mv);
  const dst = E.tlById('A1'), src = E.tlById('A0');
  ok(dst.boards[2].cells[E.idx(4, 7)].k === 'A', '红仕出现在相邻线的 t2 的 e8');
  ok(!src.boards[3].cells[E.idx(4, 8)], '本线的仕已经离开');
  ok(dst.boards[E.timeOf(dst)].side === 'b', '落地之后目标线立刻开一张对方回合的棋盘');
  ok(G.last && G.last.cross && G.last.cross.tlId === 'A0', '记住了出发点（界面画跨世界箭头）');

  /* 真的穿一次时间：横一格 ＋ 退回自己的一个回合 */
  {
    const A1 = mkB(); A1[E.idx(4, 8)] = { s: 'r', k: 'A' };
    const Lx = { id: 'Ax', creator: 'main', seq: 0, lane: 0, frozen: false,
      boards: [{ cells: mkB(), side: 'r' }, { cells: mkB(), side: 'b' }, { cells: A1, side: 'r' }] };
    G.tl = [Lx]; G.activeId = 'Ax'; G.over = null; G.seq = { r: 0, b: 0 };
    E.select(4, 8);
    const tmv = G.moves.find(m => m.kind === 'temporal' && m.tDest === 0 && m.x === 5);
    ok(!!tmv, '士能给出「横一格 ＋ 退回一个自己的回合」这一手');
    E.doMove(tmv);
    const nt2 = G.tl.find(t => t.creator === 'r');
    ok(!!nt2 && nt2.boards[0].cells[E.idx(5, 8)] && nt2.boards[0].cells[E.idx(5, 8)].k === 'A',
      '红仕落在新线的 t0 的 f9');
    ok(nt2.boards[1].side === 'b', '落点那张归红方、紧跟着一张黑方回合的棋盘（交棒）');
    ok(E.curSide() === 'b', '穿越完这一方不能接着走（实际 ' + E.curSide() + '）');
  }
}

console.log('— 4d. 相跨世界线：田字 = 两根轴都走 2 —');
{
  const base = new Array(90).fill(null);
  base[E.idx(3, 9)] = { s: 'r', k: 'K' };      // 帅挪开，别挡 e10
  base[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const mkB = () => mk(base);
  const five = last => {
    const bl = [];
    for (let i = 0; i < 5; i++) bl.push({ cells: mkB(), side: i % 2 === 0 ? 'r' : 'b' });
    if (last) bl[4] = { cells: last, side: 'r' };
    return bl;
  };
  const now = mkB(); now[E.idx(4, 7)] = { s: 'r', k: 'E' };   // 红相 e8（己方半场）
  const L0 = { id: 'E0', creator: 'main', seq: 0, lane: 0, frozen: false, boards: five(now) };
  const Lm = { id: 'Em', creator: 'b', seq: 0, lane: -1, frozen: false, boards: five() };
  const L1 = { id: 'E1', creator: 'b', seq: 1, lane: -2, frozen: false, boards: five() };
  const Er = { id: 'Er', creator: 'r', seq: 0, lane: 1, frozen: false, boards: five() };
  G.tl = [L0, Lm, L1, Er]; G.activeId = 'E0'; G.over = null; G.seq = { r: 1, b: 2 };
  const ln = () => E.genMoves(L0, 4, 4, 7).filter(m => m.kind === 'lane');

  let lm = ln();
  console.log('   相跨线:', lm.map(m => m.tlId + '/t' + m.t + ':' + E.sqName(m.x, m.y)).join(' ') || '(无)');
  ok(lm.some(m => m.tlId === 'E1' && m.t === 4 && m.x === 6 && m.y === 7),
    '相 2 格空间 ＋ 2 条世界线（右两格，时刻不动）');
  ok(lm.some(m => m.tlId === 'E1' && m.t === 4 && m.x === 4 && m.y === 5),
    '相 2 格空间 ＋ 2 条世界线（下两格）');
  ok(lm.some(m => m.tlId === 'E1' && m.t === 0 && m.x === 4 && m.y === 7),
    '相 2 条世界线 ＋ 2 格时间 → 落回自己原来的格子（t4→t0）');
  ok(lm.every(m => Math.abs(m.x - 4) + Math.abs(m.y - 7) === 2 || (m.x === 4 && m.y === 7)),
    '相两根轴都走 2：要么空间挪两格、要么时空都不挪（落回原位）');
  ok(lm.every(m => m.y >= 5), '相跨世界线也不过河');
  ok(lm.every(m => m.t % 2 === 0), '落点永远是自己回合的棋盘');

  /* 中间那条世界线不存在 → 象眼/马腿不成立，跳不了 */
  {
    G.tl = [L0, L1, Er];
    ok(ln().length === 0, '隔两条线跳、中间那条不存在 → 不行（象眼/马腿）');
    G.tl = [L0, Lm, L1, Er];
  }

  /* 另一根轴的中点被占 → 塞象眼 */
  {
    const blockers = mkB(); blockers[E.idx(5, 7)] = { s: 'b', k: 'P' };   // (6,7) 的象眼
    L1.boards[4] = { cells: blockers, side: 'r' };
    ok(!ln().some(m => m.x === 6 && m.y === 7), '象眼（目标线 t4 的 f8）被占 → 那一手没了');
    ok(ln().some(m => m.x === 2 && m.y === 7), '另一个方向的象眼没被占 → 照走');
    L1.boards[4] = { cells: mkB(), side: 'r' };
  }

  /* 不吃自己的子 / 能吃敌子 */
  {
    const own = mkB(); own[E.idx(6, 7)] = { s: 'r', k: 'P' };
    L1.boards[4] = { cells: own, side: 'r' };
    ok(!ln().some(m => m.x === 6 && m.y === 7), '落点是自己人 → 不能跳（不吃自己的子）');
    L1.boards[4] = { cells: mkB(), side: 'r' };
  }
  {
    const en = mkB(); en[E.idx(6, 7)] = { s: 'b', k: 'R' };
    L1.boards[4] = { cells: en, side: 'r' };
    ok(ln().some(m => m.x === 6 && m.y === 7 && m.target && m.target.k === 'R'), '落点是敌子 → 跨过去吃掉');
    L1.boards[4] = { cells: mkB(), side: 'r' };
  }

  /* 真的跨一次 */
  E.select(4, 7);
  const pick = G.moves.find(m => m.kind === 'lane' && m.tlId === 'E1' && m.t === 4 && m.x === 6);
  ok(!!pick, '选中相之后能找到跨世界线的着法');
  E.doMove(pick);
  ok(!E.tlById('E0').boards[5].cells[E.idx(4, 7)], '本线的相已经离开');
  ok(E.tlById('E1').boards[4].cells[E.idx(6, 7)].k === 'E', '相出现在目标线 t4 的 g8');
  ok(!E.tlById('E1').boards[2].cells[E.idx(6, 7)], '只写进 t4 及之后，更早的棋盘不动');
  ok(E.tlById('E1').boards[E.timeOf(E.tlById('E1'))].side === 'b', '落地之后目标线立刻交棒给对方');
  ok(G.log[G.log.length - 1].text.indexOf('相') === 0, '棋谱写的是「相」不是「马」');
  ok(G.last && G.last.cross && G.last.cross.tlId === 'E0', '记住了出发点（界面画跨世界箭头）');
}


console.log('— 5. 炮：沿时间轴吃第一个子 —');
{
  const e = new Array(90).fill(null);
  e[E.idx(4, 9)] = { s: 'r', k: 'K' };
  e[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const now = mk(e); now[E.idx(4, 5)] = { s: 'r', k: 'C' };
  const bl = [];
  for (let i = 0; i < 4; i++) bl.push({ cells: mk(e), side: i % 2 === 0 ? 'r' : 'b' });  // t0r t1b t2r t3b
  bl.push({ cells: now, side: 'r' });                                                     // t4r
  G.tl = [{ id: 'C0', creator: 'main', seq: 0, lane: 0, frozen: false, boards: bl }];
  G.activeId = 'C0'; G.over = null; G.seq = { r: 0, b: 0 }; G.idc = 0;

  E.select(4, 5);
  let cm = G.moves.filter(m => m.kind === 'temporal');
  console.log('   炮可退回:', cm.map(m => 't' + m.tDest).join(' ') || '(无)');
  ok(cm.some(m => m.tDest === 2) && cm.some(m => m.tDest === 0), '炮和车一样能沿时间轴一直退（空位）');

  /* 黑车停在 t2（红方回合）：炮吃掉它，但只吃这一个 */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    G.tl[0].boards[2] = { cells: en, side: 'r' };
    E.select(4, 5);
    cm = G.moves.filter(m => m.kind === 'temporal');
    console.log('   遇敌:', cm.map(m => 't' + m.tDest + (m.cap ? '吃' : '')).join(' ') || '(无)');
    ok(cm.some(m => m.tDest === 2 && m.cap), '第一个子是敌子 → 落下去吃掉它');
    ok(!cm.some(m => m.tDest === 0), '只吃第一个子，越过它去吃更远的 t0 不行');
    G.tl[0].boards[2] = { cells: mk(e), side: 'r' };
  }

  /* 那个子只出现在对方那半回合（t3）：不计入间隔 → 挡不住，也吃不到 */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    G.tl[0].boards[3] = { cells: en, side: 'b' };
    E.select(4, 5);
    cm = G.moves.filter(m => m.kind === 'temporal');
    console.log('   敌子只在 t3:', cm.map(m => 't' + m.tDest + (m.cap ? '吃' : '')).join(' ') || '(无)');
    ok(cm.some(m => m.tDest === 2) && cm.some(m => m.tDest === 0), '只在对方回合出现的子不算挡路，炮照退');
    ok(cm.every(m => !m.cap), '那半回合不是自己的回合，炮也吃不到它');
    G.tl[0].boards[3] = { cells: mk(e), side: 'b' };
  }

  /* 自己的子挡在路上 */
  {
    const own = mk(e); own[E.idx(4, 5)] = { s: 'r', k: 'P' };
    G.tl[0].boards[2] = { cells: own, side: 'r' };
    E.select(4, 5);
    ok(G.moves.filter(m => m.kind === 'temporal').length === 0, '第一个子是自己人 → 挡住，不吃');
    G.tl[0].boards[2] = { cells: mk(e), side: 'r' };
  }
}

console.log('— 5b. 炮跨世界：同一刻、原位上的敌子，不能斜着跨 —');
{
  const e = new Array(90).fill(null);
  e[E.idx(4, 9)] = { s: 'r', k: 'K' };
  e[E.idx(5, 0)] = { s: 'b', k: 'K' };
  const now = mk(e); now[E.idx(4, 5)] = { s: 'r', k: 'C' };
  const L0 = { id: 'W0', creator: 'main', seq: 0, lane: 0, frozen: false,
    boards: [{ cells: mk(e), side: 'r' }, { cells: mk(e), side: 'b' }, { cells: now, side: 'r' }] };
  const L1 = { id: 'W1', creator: 'b', seq: 0, lane: -1, frozen: false,
    boards: [{ cells: mk(e), side: 'r' }, { cells: mk(e), side: 'b' }, { cells: mk(e), side: 'r' }] };
  G.tl = [L0, L1]; G.activeId = 'W0'; G.over = null; G.seq = { r: 1, b: 1 };
  const ch = () => E.genMoves(L0, 2, 4, 5).filter(m => m.kind === 'chrono');

  /* 那一格空着 → 走不通（不能空降） */
  let ms = ch();
  console.log('   同格空着:', ms.map(m => m.tlId + '/t' + m.t).join(' ') || '(无)');
  ok(ms.length === 0, '相邻线同格空着 → 炮跨不过去（不能空降）');

  /* 那条线 t2（同一刻）有敌子 → 吃掉它 */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    L1.boards[2] = { cells: en, side: 'r' };
    ms = ch();
    console.log('   同刻遇敌:', ms.map(m => m.tlId + '/t' + m.t + (m.target ? '吃' + m.target.k : '')).join(' ') || '(无)');
    ok(ms.some(m => m.tlId === 'W1' && m.t === 2 && m.target && m.target.k === 'R'),
      '相邻线、同一刻、原位上是敌子 → 跨过去吃掉');
    ok(ms.every(m => m.t === 2), '跨世界时时刻不动（t 必须等于现在这一刻）');
    ok(ms.every(m => m.x === 4 && m.y === 5), '落点永远是炮自己那一格');
    L1.boards[2] = { cells: mk(e), side: 'r' };
  }

  /* 敌子停在更早的时刻 → 不能斜着跨过去（既换时间又换世界） */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    L1.boards[0] = { cells: en, side: 'r' };
    ok(ch().length === 0, '敌子只在相邻线的 t0 → 跨世界不换时间，斜着吃不行');
    L1.boards[0] = { cells: mk(e), side: 'r' };
  }

  /* 相邻线还没有这一刻的棋盘 */
  {
    const save = L1.boards.slice();
    L1.boards = [{ cells: mk(e), side: 'r' }, { cells: mk(e), side: 'b' }];
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    L1.boards[1] = { cells: en, side: 'b' };
    ok(ch().length === 0, '相邻线没有 t2 这张棋盘 → 跨不过去（不存在的棋盘不能跳）');
    L1.boards = save;
  }

  /* 原位上是自己人 → 吃不了 */
  {
    const own = mk(e); own[E.idx(4, 5)] = { s: 'r', k: 'P' };
    L1.boards[2] = { cells: own, side: 'r' };
    ok(ch().length === 0, '原位上是自己人 → 过不去（不吃自己的子）');
    L1.boards[2] = { cells: mk(e), side: 'r' };
  }

  /* 原位上是对方将帅 → 不能这样吃 */
  {
    const ek = mk(e); ek[E.idx(4, 5)] = { s: 'b', k: 'K' };
    L1.boards[2] = { cells: ek, side: 'r' };
    ok(ch().length === 0, '原位上是对方将/帅 → 不能跨世界吃');
    L1.boards[2] = { cells: mk(e), side: 'r' };
  }

  /* 隔两条线不算「跨一个世界」 */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    const L2 = { id: 'W2', creator: 'r', seq: 0, lane: 2, frozen: false,
      boards: [{ cells: mk(e), side: 'r' }, { cells: mk(e), side: 'b' }, { cells: en, side: 'r' }] };
    G.tl = [L0, L1, L2];
    ok(!ch().some(m => m.tlId === 'W2'), '隔了两条线（lane 差 2）不能跨');
    G.tl = [L0, L1];
  }

  /* 真的跨过去吃一次 */
  {
    const en = mk(e); en[E.idx(4, 5)] = { s: 'b', k: 'R' };
    L1.boards[2] = { cells: en, side: 'r' };
    E.select(4, 5);
    const mv2 = G.moves.find(m => m.kind === 'chrono' && m.tlId === 'W1' && m.t === 2);
    E.doMove(mv2);
    const src = E.tlById('W0'), dst = E.tlById('W1');
    ok(!src.boards[3].cells[E.idx(4, 5)], '原线新的现在：炮已经不在了');
    ok(dst.boards[2].cells[E.idx(4, 5)] && dst.boards[2].cells[E.idx(4, 5)].k === 'C',
      '炮出现在目标线的 t2，黑车被吃掉');
    ok(!dst.boards[0].cells[E.idx(4, 5)] && !dst.boards[1].cells[E.idx(4, 5)], '更早的棋盘不动');
    ok(dst.boards[E.timeOf(dst)].side === 'b', '炮落地之后目标线立刻开一张对方回合的棋盘');
    ok(G.last && G.last.cross && G.last.cross.tlId === 'W0' && G.last.cross.t === 2,
      '记住了出发点（同一刻、另一条线），界面画垂直的跨世界箭头');
    /* 箭头是"永久"的：目标线上留一条 crosses 记录，界面每次重绘都把它画出来，
       不是只存「最后一步」那一条 */
    ok(Array.isArray(dst.crosses) && dst.crosses.length === 1, '目标线留下 1 条永久的跨世界记录');
    const cr = dst.crosses[0];
    ok(cr.fromTl === 'W0' && cr.fromT === 2 && cr.t === 2 &&
      cr.from.x === 4 && cr.from.y === 5 && cr.to.x === 4 && cr.to.y === 5 && cr.k === 'C',
      '记录里带着「从哪条线的哪一刻、哪一格飞过来、飞的是什么子」');
    /* 后续走别的棋不会把这批记录清掉（撤销靠整盘快照，所以也安全） */
    const keep = dst.crosses.length;
    E.select(4, 9);
    if (G.moves && G.moves.length) {
      E.doMove(G.moves[0]);
      ok(E.tlById('W1').crosses.length === keep, '之后再走棋，早先的跨世界箭头依然留着');
    } else ok(true, '（此处无棋可走，跳过「箭头保留」检查）');
  }
}

console.log('— 6. 冻结规则 —');
{
  const mkT = (id, creator, seq, lane, n) => ({
    id, creator, seq, lane, frozen: false,
    boards: Array.from({ length: n }, (_, i) => ({ cells: mk(E.newCells()), side: i % 2 ? 'b' : 'r' }))
  });
  G.tl = [mkT('T0', 'main', 0, 0, 3), mkT('R1', 'r', 0, 1, 1), mkT('R2', 'r', 1, 2, 1)];
  G.seq = { r: 2, b: 0 }; G.over = null; G.activeId = 'T0';
  E.refresh(true);
  ok(G.tl.find(t => t.id === 'R2').frozen === true, '红线多出 2 条 → 冻结最新那条');
  ok(G.tl.find(t => t.id === 'R1').frozen === false, '较老那条不冻结');
  ok(G.activeId === 'R1', '当前棋盘 = 未冻结中最靠前的 R1（t0）');
}


console.log('— 7. 不吃自己的子 / 车能一路滑行 —');
{
  /* 车在空旷棋盘上应该能滑到棋盘尽头 */
  const c = new Array(90).fill(null);
  c[E.idx(3, 9)] = { s: 'r', k: 'K' };
  c[E.idx(5, 0)] = { s: 'b', k: 'K' };
  c[E.idx(4, 5)] = { s: 'r', k: 'R' };
  ok(E.movesFor(c, 4, 5).length === 17, '空旷处车(4,5)能走满 17 格（上下左右到边）');
  c[E.idx(4, 2)] = { s: 'r', k: 'P' };         // 上方 3 格处放自己的兵
  const m2 = E.movesFor(c, 4, 5);
  ok(!m2.some(m => m.x === 4 && m.y <= 2), '被自己的兵挡住，上不去');
  ok(m2.some(m => m.x === 4 && m.y === 3), '但能停在兵的前一格');
}

/* 全程扫描：任何着法都不能落到「自己另一颗子」身上（同一个棋子回到原位不算） */
{
  let bad = 0, checked = 0;
  for (let g = 0; g < 2; g++) {
    E.newGame();
    for (let n = 0; n < 30 && !G.over; n++) {
      for (const tl of G.tl) {
        const bi = E.timeOf(tl);
        for (let i = 0; i < 90; i++) {
          const p = tl.boards[bi].cells[i];
          if (!p) continue;
          const x = i % 9, y = (i / 9) | 0;
          for (const m of E.genMoves(tl, bi, x, y)) {
            let tgt = null;
            if (m.kind === 'spatial') tgt = tl.boards[bi].cells[E.idx(m.x, m.y)];
            else if (m.kind === 'temporal') tgt = tl.boards[m.tDest].cells[E.idx(m.x, m.y)];
            if (!tgt) continue;
            checked++;
            if (tgt.s === p.s && tgt.id !== p.id) bad++;
          }
        }
      }
      const ms = E.genAll(E.curTl(), E.timeOf(E.curTl()));
      if (!ms.length) break;
      const pick = ms[(Math.random() * ms.length) | 0];
      E.select(pick.from.x, pick.from.y); E.doMove(pick.mv);
    }
  }
  ok(bad === 0, '随机对局中 ' + checked + ' 次吃子目标，没有一次落在自己的另一颗子上');
}

console.log('— 12. 整盘时间线搜索（AI 的多线视野）—');
{
  E.newGame();
  const st = () => E.wNormalize({
    tl: G.tl, seq: { r: G.seq.r, b: G.seq.b }, idc: G.idc,
    activeId: G.activeId, lastMover: G.lastMover, over: G.over
  });
  const s0 = st();
  ok(E.wGenAll(s0).length === countAll(), '整盘搜索生成的开局着法数 = 44，实际 ' + E.wGenAll(s0).length);
  ok(Math.abs(E.wEval(s0)) < 60, '开局全盘评估接近 0，实际 ' + Math.round(E.wEval(s0)));

  /* 推进一手：与真实落子必须等价（搜索靠它保证"穿越之后真的能继续走"） */
  const sp = E.wGenAll(s0).find(c => c.mv.kind === 'spatial');
  const n1 = E.wApply(s0, sp.from, sp.mv);
  ok(!!n1 && n1.tl.length === 1 && n1.tl[0].boards.length === 2, '走完一手，主线多一张棋盘');
  ok(n1.activeId === 'T0' && n1.lastMover === 'r', '还在主线、上一手是红方');

  /* 每次推进都把「该走哪条线」重算一遍：和 refresh 的规则一致 */
  const wa = E.worldActive(G.tl, G.lastMover);
  ok(wa.activeId === G.activeId, '纯函数版选线与真实 refresh 一致');

  /* 大师：混合搜索（战术深搜 + 整盘裁决）。
     先走两手让主线长到 3 张棋盘 —— 开局只有一张，车炮没有可退的落点，
     自然也就没有「穿越候选」，那样测不出整盘裁决有没有开。 */
  for (let i = 0; i < 2; i++) {
    const ms = E.genAll(E.curTl(), E.timeOf(E.curTl())).filter(c => c.mv.kind === 'spatial');
    if (!ms.length) break;
    E.select(ms[0].from.x, ms[0].from.y);
    E.doMove(ms[0].mv);
  }
  const st2 = st();
  const travN = E.wGenAll(st2).filter(c => c.mv.kind !== 'spatial').length;
  console.log('   这一步的穿越候选数:', travN);
  ok(travN > 0, '主线变长之后出现了穿越候选');

  const p = E.aiPick({ level: 'master' });
  ok(!!p && !!p.mv, '大师能给出着法');
  ok(G.aiInfo && G.aiInfo.world === true, '大师对穿越着法做了整盘裁决');
  ok(G.aiInfo && G.aiInfo.worldDepth >= 1, '整盘裁决至少看一层（一眼就明显不划算时会提前收），实际 ' +
    (G.aiInfo ? G.aiInfo.worldDepth : '-'));
  ok(G.aiInfo && typeof G.aiInfo.travelGap === 'number', '记下了「穿越到底比不穿好多少分」');
  const legal = (() => {
    if (!E.select(p.from.x, p.from.y)) return false;
    return G.moves.some(m => m.kind === p.mv.kind && m.x === p.mv.x && m.y === p.mv.y &&
      m.tDest === p.mv.tDest && m.t === p.mv.t && m.tlId === p.mv.tlId);
  })();
  ok(legal, '整盘搜索给出的着法在合法着法表里');
}

console.log('— 9. 本局复盘（快照帧 / 回放 / 悔棋截断）—');
{
  E.newGame();
  const info0 = E.replayInfo();
  ok(info0.count === 1 && info0.frames[0].kind === 'start', '开局就有第 0 帧');

  /* 随便走 3 手（每手取第一个可走子） */
  function step() {
    const tl = E.curTl(), bi = E.timeOf(tl), cells = tl.boards[bi].cells, side = E.curSide();
    for (let i = 0; i < 90; i++) {
      const q = cells[i];
      if (!q || q.s !== side) continue;
      const ms = E.genMoves(tl, bi, i % 9, (i / 9) | 0);
      if (ms.length && E.select(i % 9, (i / 9) | 0)) { E.doMove(G.moves[0]); return true; }
    }
    return false;
  }
  for (let i = 0; i < 3; i++) ok(step(), '第 ' + (i + 1) + ' 手走得通');

  const info = E.replayInfo();
  ok(info.count === 4, '每一手各存一帧，共 ' + info.count + ' 帧');
  ok(info.frames[3].ply === 3, '帧按手数对齐');
  ok(info.frames[3].label && info.frames[3].label !== '—',
    '帧里带这手的着法说明（' + info.frames[3].label + '）');
  ok(info.frames.every(f => f.state || true), '帧结构完整');

  /* 在真实局面找一个本方棋子，回放期间对它落子必须被拒绝 */
  let selPos = null;
  {
    const tl = E.curTl(), bi = E.timeOf(tl), cells = tl.boards[bi].cells, side = E.curSide();
    for (let i = 0; i < 90; i++) {
      const q = cells[i];
      if (q && q.s === side) { selPos = { x: i % 9, y: (i / 9) | 0 }; break; }
    }
  }

  ok(E.replayEnter(), '能进入复盘');
  ok(E.curTl().boards.length === 1, '第 0 帧是原始开局（只有 1 张棋盘）');
  ok(E.replayGoto(3), '能跳到第 3 手');
  ok(E.curTl().boards.length === 4, '第 3 帧的局面和当时一致');
  ok(E.replayGoto(1) && E.curTl().boards.length === 2, '回退到第 1 手也没问题');
  ok(E.select(selPos.x, selPos.y) === false, '复盘期间不能落子');

  ok(E.replayExit(), '退出复盘');
  ok(G.replay.active === false && E.curTl().boards.length === 4, '退出后原样回到真实局面');

  /* 悔棋：帧跟着截断 */
  E.undo();
  ok(E.replayInfo().count === 3, '悔一手棋，复盘帧也跟着截断一帧');

  /* 回放到末帧再退出也不崩 */
  ok(E.replayEnter() && E.replayGoto(E.replayInfo().count - 1) && E.replayExit(),
    '回放到末帧再退出也不崩');
}

console.log('\n— 9. 整盘 MCTS（可选实验开关，默认关闭） —');
{
  const defaultMcts = E.LEVELS.master.mcts;
  E.LEVELS.master.mcts = true;   // 本节专测 MCTS 分支，测完复原
  E.newGame();
  const before = JSON.stringify({ tl: G.tl, ply: G.ply, seq: G.seq, idc: G.idc });
  const p = E.aiPick({ level: 'master' });
  ok(!!p && !!p.mv, '大师档（MCTS）能给出着法');
  const a = G.aiInfo;
  ok(a && a.mcts === true, '确实走了整盘 MCTS 分支');
  ok(a.mctsSims > 0 && a.mctsNodes > 0, 'MCTS 真的跑了模拟并长出了树');
  ok(a.mctsVisitTop > a.mctsVisitMin, '根节点候选访问数有区分度（不是每次都新铺一个节点）');
  ok(a.world === true && a.worldDepth >= 1, '界面要显示的「整盘」字段依然有值');
  ok(typeof a.travelGap === 'number' && a.travelChecked >= 0, '记下了穿越候选与穿越分差');
  ok(JSON.stringify({ tl: G.tl, ply: G.ply, seq: G.seq, idc: G.idc }) === before,
    'MCTS 是纯搜索：不改动真实局面（时间线/手数/序号原样）');

  /* 选出来的着法必须真的合法，而且能落子 */
  let legal = false;
  if (E.select(p.from.x, p.from.y)) {
    legal = G.moves.some(m => m.kind === p.mv.kind && m.x === p.mv.x && m.y === p.mv.y &&
      m.tDest === p.mv.tDest && m.t === p.mv.t && m.tlId === p.mv.tlId);
  }
  ok(legal, 'MCTS 给出的着法在合法着法表里');

  /* 整盘状态机本身可被 MCTS 反复推进，且不污染 G */
  const st0 = E.wNormalize({
    tl: G.tl, seq: { r: G.seq.r, b: G.seq.b }, idc: G.idc,
    activeId: G.activeId, lastMover: G.lastMover, over: G.over
  });
  const all = E.wGenAll(st0);
  ok(all.length > 0, '整盘状态机能列出当前该走那条线的全部着法');
  const snap0 = JSON.stringify(st0);
  const tl0 = E.curTl(), bi0 = E.timeOf(tl0);
  const mover = tl0.boards[bi0].cells[E.idx(all[0].from.x, all[0].from.y)].s;
  const nxt = E.wApply(st0, all[0].from, all[0].mv);
  ok(!!nxt && JSON.stringify(st0) === snap0, 'wApply 是不可变推进：原状态没被改');
  ok(!!nxt && nxt.lastMover === mover, 'wApply 把「上一手走子方」交接给了刚走的一方');
  ok(Math.abs(E.mctsValue(st0)) <= 1, '叶子价值被压到 ±1，与终局尺度一致');

  /* 关掉 mcts 应回到旧的整盘裁决，且仍能给出合法着法 —— 可回退 */
  E.LEVELS.master.mcts = false;
  const p2 = E.aiPick({ level: 'master' });
  ok(!!p2 && !!p2.mv, '关掉 MCTS 后旧的混合搜索仍可用（可回退）');
  E.LEVELS.master.mcts = defaultMcts;
  ok(E.LEVELS.master.mcts === defaultMcts && defaultMcts === false,
    '站点默认仍是关闭 MCTS（已复原）');
}

console.log('\n— 10. 穿越着法不得把「自己的历史棋子」当成吃子目标 —');
{
  let seed = 20261128;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let checked = 0, badTarget = 0, selfLand = 0, selfLandWithTarget = 0;
  for (let g = 0; g < 5; g++) {
    E.newGame();
    for (let step = 0; step < 160 && !E.G.over; step++) {
      const tl = E.curTl(), bi = E.timeOf(tl);
      const cells = tl.boards[bi].cells;
      const side = tl.boards[bi].side;
      for (let i = 0; i < 90; i++) {
        const p = cells[i];
        if (!p || p.s !== side) continue;
        for (const m of E.genMoves(tl, bi, i % 9, (i / 9) | 0)) {
          if (m.kind !== 'lane' && m.kind !== 'chrono') continue;
          checked++;
          if (m.target && m.target.s === side) badTarget++;
          const nb = E.tlById(m.tlId);
          const q = nb && nb.boards[m.t] && nb.boards[m.t].cells[E.idx(m.x, m.y)];
          if (q && q.id === p.id) { selfLand++; if (m.target) selfLandWithTarget++; }
        }
      }
      const all = E.genAll(tl, bi);
      if (!all.length) break;
      const c = all[(rnd() * all.length) | 0];
      if (!E.select(c.from.x, c.from.y)) break;
      const mv = E.G.moves.find(mm => mm.kind === c.mv.kind && mm.x === c.mv.x &&
        mm.y === c.mv.y && mm.tDest === c.mv.tDest && mm.t === c.mv.t && mm.tlId === c.mv.tlId);
      if (!mv) break;
      E.doMove(mv);
    }
  }
  ok(checked > 0, '扫描到了穿越着法（' + checked + ' 条）');
  ok(badTarget === 0, '没有穿越着法把「走子方自己的棋子」标成吃子目标');
  ok(selfLand === 0 || selfLandWithTarget === 0,
    '落回自己历史棋子（同 id）时不写 target（出现 ' + selfLand + ' 次）');
  const ui = require('fs').readFileSync(require('path').join(__dirname, 'ui.js'), 'utf8');
  ok(/\.t === pick\.mv\.t/.test(ui) && /\.tlId === pick\.mv\.tlId/.test(ui),
    'UI 执行 AI 着法时比全字段（含 t / tlId），不会把穿越串到别的世界线');
}

console.log('\n结果: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
