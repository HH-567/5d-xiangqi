/* 随机对局压力测试：跑很多局，检查不变量与崩溃 */
const E = require('./engine.js');
const { G } = E;

let seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

function allMoves() {
  const tl = E.curTl(); const bi = E.timeOf(tl);
  const cells = tl.boards[bi].cells;
  const side = tl.boards[bi].side;
  const out = [];
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % 9, y = (i / 9) | 0;
    for (const m of E.genMoves(tl, bi, x, y)) {
      /* 时间穿越的落点必须与自己同一"奇偶"（= 轮到自己那张棋盘） */
      if (m.kind === 'temporal' && (bi - m.tDest) % 2 !== 0) {
        throw new Error('时间穿越落点不是自己的回合 t' + bi + '→t' + m.tDest);
      }
      out.push({ x, y, m });
    }
  }
  return out;
}

function check(name, ply) {
  const seenLane = new Set();
  for (const tl of G.tl) {
    if (seenLane.has(tl.lane)) throw new Error(name + ' 重复 lane ' + tl.lane);
    seenLane.add(tl.lane);
    if (tl.boards.length < 1) throw new Error(name + ' 空时间线');
    for (let i = 0; i < tl.boards.length; i++) {
      const b = tl.boards[i];
      if (b.side !== 'r' && b.side !== 'b') throw new Error(name + ' 非法 side');
      /* 回合色与时刻奇偶必须一致 —— 「时间一格 = 自己的一个回合」全靠这条 */
      if (b.side !== (i % 2 === 0 ? 'r' : 'b')) {
        throw new Error(name + ' 回合色与时刻奇偶不符 @' + tl.id + ' t' + i + ' ' + b.side);
      }
      let kr = 0, kb = 0, n = 0;
      for (let j = 0; j < 90; j++) {
        const p = b.cells[j];
        if (!p) continue;
        n++;
        if (p.k === 'K') (p.s === 'r' ? kr++ : kb++);
      }
      if (n > 48) throw new Error(name + ' 棋子数异常 ' + n + ' @' + tl.id + ' t' + i);
      if (!G.over && (kr !== 1 || kb !== 1)) throw new Error(name + ' 王的数量异常 r' + kr + ' b' + kb + ' @' + tl.id + ' t' + i);
    }
  }
  const act = E.curTl();
  if (!act) throw new Error(name + ' 没有当前时间线');
  if (act.frozen) throw new Error(name + ' 当前时间线被冻结了');
  const minT = Math.min.apply(null, G.tl.filter(t => !t.frozen).map(t => E.timeOf(t)));
  if (E.timeOf(act) !== minT) throw new Error(name + ' 当前时间线不是最早的');
}

let games = 0, totalPly = 0, maxTl = 0, branches = 0, chrono = 0;
for (let g = 0; g < 40; g++) {
  seed = 987654 + g * 7919;
  E.newGame();
  let ply = 0;
  while (!G.over && ply < 160) {
    const ms = allMoves();
    if (!ms.length) break;
    const pick = ms[(rnd() * ms.length) | 0];
    if (!E.select(pick.x, pick.y)) throw new Error('select 失败');
    const ok = G.moves.some(m => m.kind === pick.m.kind && m.x === pick.m.x && m.y === pick.m.y && (m.tDest === pick.m.tDest));
    if (!ok) throw new Error('着法丢失 ' + JSON.stringify(pick.m));
    if (pick.m.kind === 'temporal') branches++;
    if (pick.m.kind === 'chrono') chrono++;
    E.doMove(pick.m);
    /* 穿越是这一方的一手：落地之后必须立刻把回合交给对方 */
    if (pick.m.kind !== 'spatial' && !G.over) {
      const dest = E.tlById(pick.m.kind === 'temporal' ? G.last.tlId : pick.m.tlId);
      const lb = dest.boards[dest.boards.length - 1];
      if (lb.side !== E.opp(G.lastMover)) {
        throw new Error('穿越后没有把回合交给对方 @' + dest.id + ' t' + (dest.boards.length - 1));
      }
    }
    ply++;
    check('g' + g, ply);
    maxTl = Math.max(maxTl, G.tl.length);
  }
  games++; totalPly += ply;
}
console.log('对局数', games, '总步数', totalPly, '最多时间线', maxTl, '穿越次数', branches, '隔空炮次数', chrono);
console.log('全部不变量通过');
