'use strict';
/* ============================================================================
   5D 中国象棋 · 时空象棋  ——  规则引擎（纯逻辑，无 DOM）
   ----------------------------------------------------------------------------
   模型说明
   · 棋盘：9 列 × 10 行交点，坐标 (x,y)，y=0 为黑方底线，y=9 为红方底线。
   · 时间线 Timeline：一条时间线 = 一串棋盘快照 boards[0..n]，boards[i] 的
     时间坐标就是 i。boards[n] 是这条时间线的"现在"（present）。
   · 每一张棋盘自带 sideToMove，因此分支的时间线可以有独立的先后手。
   · 走子 = 消耗一个回合，产生 boards[n+1]。
   · 时间穿越 = 把棋子送回过去某张棋盘 t_dest，并在那里"开天辟地"出一条
     新的时间线（黑方的在上面，红方的在下面）。
   ========================================================================== */

/* ---------------------------- 基础常量 ---------------------------------- */
const COLS = 9, ROWS = 10;
const SIDE_NAME = { r: '红方', b: '黑方' };
const KN = {
  r: { K: '帅', A: '仕', E: '相', H: '马', R: '车', C: '炮', P: '兵' },
  b: { K: '将', A: '士', E: '象', H: '马', R: '车', C: '炮', P: '卒' }
};
const TRAVELERS = { R: 1, H: 1, C: 1, E: 1, A: 1 };   // 能在时间轴上移动的兵种

/* 时间轴上的「一格」= 自己的一个回合，不是一张棋盘。
   棋盘是按半回合排的（红、黑、红、黑…），对方那一张不计入间隔 ——
   所以「退回 1 格」= 回到上一次轮到自己走的那张棋盘（往前数 2 张）。
   这条规定让士的「斜走一步 = 横一格 + 退一格」终于能落下去
   （相邻两张棋盘的回合必然相反，按棋盘数的话退一格永远是对手回合）。 */
const TSTEP = 2;

const idx = (x, y) => y * COLS + x;
const inB = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;
const opp = s => (s === 'r' ? 'b' : 'r');
const inPalace = (s, x, y) => x >= 3 && x <= 5 && (s === 'r' ? y >= 7 : y <= 2);
const sqName = (x, y) => 'abcdefghi'[x] + y;

/* ---------------------------- 棋盘基础 ---------------------------------- */
/* 每颗棋子有唯一 id。时间线是快照复制，所以同一条线上"同一个 id"就是同一个棋子的历史；
   不同 id 的同色棋子是两颗子 —— 这决定了穿越时"能不能穿过它"和"能不能落在它上面"。 */
let PIECE_SEQ = 0;
const newPiece = (s, k) => ({ s, k, id: ++PIECE_SEQ });

function newCells() {
  const c = new Array(90).fill(null);
  const back = ['R', 'H', 'E', 'A', 'K', 'A', 'E', 'H', 'R'];
  for (let x = 0; x < 9; x++) {
    c[idx(x, 0)] = newPiece('b', back[x]);
    c[idx(x, 9)] = newPiece('r', back[x]);
  }
  c[idx(1, 2)] = newPiece('b', 'C'); c[idx(7, 2)] = newPiece('b', 'C');
  c[idx(1, 7)] = newPiece('r', 'C'); c[idx(7, 7)] = newPiece('r', 'C');
  for (let x = 0; x < 9; x += 2) {
    c[idx(x, 3)] = newPiece('b', 'P');
    c[idx(x, 6)] = newPiece('r', 'P');
  }
  return c;
}
/* 保留 id（以及穿越标记），否则快照复制后棋子就"失忆"了 */
const cloneCells = c => c.map(p => (p ? { s: p.s, k: p.k, id: p.id } : null));

function rayClear(cells, fx, fy, tx, ty) {
  const dx = Math.sign(tx - fx), dy = Math.sign(ty - fy);
  let x = fx + dx, y = fy + dy;
  while (x !== tx || y !== ty) {
    if (cells[idx(x, y)]) return false;
    x += dx; y += dy;
  }
  return true;
}

/* ---------------------------- 走子生成 ---------------------------------- */
/* 返回 [{x,y,cap}]，含被将军过滤前的"伪合法"着法 */
function movesFor(cells, x, y) {
  const p = cells[idx(x, y)];
  if (!p) return [];
  const out = [];
  const D4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];

  if (p.k === 'R') {
    for (const [dx, dy] of D4) {
      let tx = x + dx, ty = y + dy;
      while (inB(tx, ty)) {
        const q = cells[idx(tx, ty)];
        if (!q) { out.push({ x: tx, y: ty, cap: false }); tx += dx; ty += dy; continue; }
        if (q.s !== p.s) out.push({ x: tx, y: ty, cap: true });
        break;
      }
    }
  } else if (p.k === 'C') {
    for (const [dx, dy] of D4) {
      let tx = x + dx, ty = y + dy;
      while (inB(tx, ty) && !cells[idx(tx, ty)]) {
        out.push({ x: tx, y: ty, cap: false });
        tx += dx; ty += dy;
      }
      if (inB(tx, ty)) {           // 第一颗是炮架，越过去找目标
        tx += dx; ty += dy;
        while (inB(tx, ty) && !cells[idx(tx, ty)]) { tx += dx; ty += dy; }
        if (inB(tx, ty)) {
          const q = cells[idx(tx, ty)];
          if (q.s !== p.s) out.push({ x: tx, y: ty, cap: true });
        }
      }
    }
  } else if (p.k === 'H') {
    const L = [[2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
               [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1]];
    for (const [dx, dy, lx, ly] of L) {
      const tx = x + dx, ty = y + dy;
      if (!inB(tx, ty)) continue;
      if (!inB(x + lx, y + ly) || cells[idx(x + lx, y + ly)]) continue;  // 蹩马腿
      const q = cells[idx(tx, ty)];
      if (q && q.s === p.s) continue;
      out.push({ x: tx, y: ty, cap: !!q });
    }
  } else if (p.k === 'E') {
    for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
      const tx = x + dx, ty = y + dy;
      if (!inB(tx, ty)) continue;
      if (p.s === 'r' ? ty < 5 : ty > 4) continue;          // 不过河
      if (cells[idx(x + dx / 2, y + dy / 2)]) continue;      // 塞象眼
      const q = cells[idx(tx, ty)];
      if (q && q.s === p.s) continue;
      out.push({ x: tx, y: ty, cap: !!q });
    }
  } else if (p.k === 'A') {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const tx = x + dx, ty = y + dy;
      if (!inB(tx, ty) || !inPalace(p.s, tx, ty)) continue;
      const q = cells[idx(tx, ty)];
      if (q && q.s === p.s) continue;
      out.push({ x: tx, y: ty, cap: !!q });
    }
  } else if (p.k === 'K') {
    for (const [dx, dy] of D4) {
      const tx = x + dx, ty = y + dy;
      if (!inB(tx, ty) || !inPalace(p.s, tx, ty)) continue;
      const q = cells[idx(tx, ty)];
      if (q && q.s === p.s) continue;
      out.push({ x: tx, y: ty, cap: !!q });
    }
  } else if (p.k === 'P') {
    const fy = p.s === 'r' ? -1 : 1;
    const cand = [[0, fy]];
    if (p.s === 'r' ? y <= 4 : y >= 5) cand.push([-1, 0], [1, 0]);   // 过河可横走
    for (const [dx, dy] of cand) {
      const tx = x + dx, ty = y + dy;
      if (!inB(tx, ty)) continue;
      const q = cells[idx(tx, ty)];
      if (q && q.s === p.s) continue;
      out.push({ x: tx, y: ty, cap: !!q });
    }
  }
  return out;
}

function applyToCells(cells, fx, fy, tx, ty) {
  const cap = cells[idx(tx, ty)];
  cells[idx(tx, ty)] = cells[idx(fx, fy)];
  cells[idx(fx, fy)] = null;
  return cap;
}

function findKing(cells, side) {
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (p && p.s === side && p.k === 'K') return { x: i % COLS, y: (i / COLS) | 0 };
  }
  return null;
}

/* 某格是否被 by 方攻击（含飞将） */
function attackedBy(cells, x, y, by) {
  const target = cells[idx(x, y)];
  for (let yy = 0; yy < ROWS; yy++) {
    for (let xx = 0; xx < COLS; xx++) {
      const p = cells[idx(xx, yy)];
      if (!p || p.s !== by) continue;
      if (xx === x && yy === y) continue;
      if (p.k === 'K') {
        if (target && target.k === 'K' && xx === x && rayClear(cells, xx, yy, x, y)) return true;
        if (Math.abs(xx - x) + Math.abs(yy - y) === 1 && inPalace(by, x, y)) return true;
        continue;
      }
      const ms = movesFor(cells, xx, yy);
      for (let i = 0; i < ms.length; i++) if (ms[i].x === x && ms[i].y === y) return true;
    }
  }
  return false;
}

function inCheck(cells, side) {
  const k = findKing(cells, side);
  if (!k) return false;
  return attackedBy(cells, k.x, k.y, opp(side));
}

/* 单张棋盘上的合法着法 */
/* 合法着法：走完不能自曝其将。
   原来的写法对每个着法都 cloneCells 整盘再 inCheck（attackedBy 要把每个敌子的
   着法全生成一遍），整盘搜索里这是最大的一笔开销。改成「就地 make → 定点扫一遍
   → unmake」：attackedFast 只查固定点位，和 inCheck 对拍过 5.3 万局面零差异。 */
function legalOnBoard(cells, x, y) {
  const p = cells[idx(x, y)];
  if (!p) return [];
  const ms = movesFor(cells, x, y);
  if (!ms.length) return ms;
  const fi = idx(x, y);
  const out = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    const ti = idx(m.x, m.y);
    const saved = cells[ti];
    cells[ti] = cells[fi];
    cells[fi] = null;
    scanKings(cells);
    const kx = p.s === 'r' ? KP.rx : KP.bx, ky = p.s === 'r' ? KP.ry : KP.by;
    const bad = kx < 0 ? true : attackedFast(cells, kx, ky, opp(p.s));
    cells[fi] = cells[ti];
    cells[ti] = saved;
    if (!bad) out.push(m);
  }
  return out;
}

/* 把 (fx,fy) 这颗子拿走之后，side 一方是否被将军（就地改、立即还原）。
   穿越着法的前置条件：子都走了，本线不能因此失守。 */
function inCheckWithout(cells, side, fx, fy) {
  const fi = idx(fx, fy);
  const saved = cells[fi];
  cells[fi] = null;
  scanKings(cells);
  const kx = side === 'r' ? KP.rx : KP.bx, ky = side === 'r' ? KP.ry : KP.by;
  const bad = kx < 0 ? true : attackedFast(cells, kx, ky, opp(side));
  cells[fi] = saved;
  return bad;
}

/* ============================================================================
   对局状态
   ========================================================================== */
const G = {
  tl: [],            // 全部时间线
  seq: { r: 0, b: 0 },
  idc: 0,
  activeId: null,
  activeKey: null,   // "时间线:时刻"，用来判断"该下棋的棋盘"是否变了
  sel: null,         // {x,y} 选中棋子
  moves: null,       // 当前可选着法
  over: null,        // {winner}
  log: [],
  undo: [],
  last: null,        // 上一步的高亮 {tlId, t, from, to}
  lastMover: null,   // 上一手走子的一方
  ply: 0,            // 本局已走的手数（复盘帧按它对齐，悔棋时用来截断）
  replay: null,      // { frames, live, idx, active } —— 一局结束后可逐手回看
  onUpdate: null,
  onActiveChange: null
};

const timeOf = tl => tl.boards.length - 1;
const laneName = tl => tl.creator === 'main' ? '主线'
  : (tl.creator === 'b' ? '黑线' : '红线') + (tl.seq + 1);
const tlById = id => G.tl.find(t => t.id === id);
const curTl = () => tlById(G.activeId);
const curBi = () => { const t = curTl(); return t ? timeOf(t) : 0; };
const curSide = () => { const t = curTl(); return t ? t.boards[timeOf(t)].side : 'r'; };
const curCells = () => { const t = curTl(); return t ? t.boards[timeOf(t)].cells : null; };

/* 视觉顺序：lane 越小越靠上（黑线为负，主线 0，红线为正） */
function lanesTopDown() { return G.tl.slice().sort((a, b) => a.lane - b.lane); }

/* ---------------------------- 新开一局 ---------------------------------- */
function newGame() {
  G.tl = [{
    id: 'T0', creator: 'main', seq: 0, lane: 0, frozen: false,
    boards: [{ cells: newCells(), side: 'r' }]
  }];
  G.seq = { r: 0, b: 0 };
  G.idc = 0;
  G.activeId = 'T0';
  G.activeKey = 'T0:0';
  G.sel = null; G.moves = null; G.over = null; G.log = []; G.undo = []; G.last = null; G.lastMover = null;
  G.ply = 0;
  G.replay = { frames: [], live: null, idx: -1, active: false };
  refresh(true);
  pushFrame('开局', null, 'start', '');   // 第 0 帧：什么都没发生的原始局面
}

/* ---------------------- 冻结 & 当前时间线选择 ---------------------------- */
/* 冻结 + 「现在该走哪条线」的纯函数版（不碰 G，AI 的整盘搜索要用）。
   规则和 refresh 完全一致：
     · 某一方开出的线比对方多 2 条以上时，多出来的先冻结
     · 未冻结里「时刻最早」的那条能动；同刻优先轮到「上一手没动」的一方，再按 lane 排 */
function worldActive(tl, lastMover) {
  let rc = 0, bc = 0;
  for (const t of tl) { if (t.creator === 'r') rc++; else if (t.creator === 'b') bc++; }
  const frozen = new Set();
  if (rc - bc >= 2) for (const t of tl) if (t.creator === 'r' && t.seq >= bc + 1) frozen.add(t.id);
  if (bc - rc >= 2) for (const t of tl) if (t.creator === 'b' && t.seq >= rc + 1) frozen.add(t.id);

  let best = null;
  for (const t of tl) {
    if (frozen.has(t.id)) continue;
    if (!best) { best = t; continue; }
    const dt = timeOf(t) - timeOf(best);
    if (dt < 0) { best = t; continue; }
    if (dt > 0) continue;
    const pt = (t.boards[timeOf(t)].side === lastMover) ? 1 : 0;
    const pb = (best.boards[timeOf(best)].side === lastMover) ? 1 : 0;
    if (pt !== pb) { if (pt < pb) best = t; continue; }
    if (t.lane < best.lane) best = t;
  }
  return { activeId: best ? best.id : null, frozen };
}

function refresh(force) {
  /* ---- 冻结：某一方创建的时间线比对方多出 2 条以上时，多出来的先冻结 ---- */
  const rc = G.tl.filter(t => t.creator === 'r').length;
  const bc = G.tl.filter(t => t.creator === 'b').length;
  G.tl.forEach(t => { t.frozen = false; });          // 先全部解冻，再按差额重新冻
  if (rc - bc >= 2) G.tl.forEach(t => { if (t.creator === 'r' && t.seq >= bc + 1) t.frozen = true; });
  if (bc - rc >= 2) G.tl.forEach(t => { if (t.creator === 'b' && t.seq >= rc + 1) t.frozen = true; });

  /* ---- 当前时间线：未冻结中"最靠前"（时间最早）的那条 ---- */
  const cand = G.tl.filter(t => !t.frozen).slice()
    .sort((a, b) => {
      const dt = timeOf(a) - timeOf(b);
      if (dt) return dt;
      /* 时刻相同：优先轮到"上一手没动"的那一方，避免同一方连走两手 */
      const pa = (a.boards[timeOf(a)].side === G.lastMover) ? 1 : 0;
      const pb = (b.boards[timeOf(b)].side === G.lastMover) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return a.lane - b.lane;
    });
  const next = cand[0].id;
  const nextTl = tlById(next);
  /* 既有「换线」又有「同一条线走了一步」（现在往右挪一格），两种情况镜头都要跟过去 */
  const key = next + ':' + timeOf(nextTl);
  const changed = key !== G.activeKey;
  G.activeKey = key;
  G.activeId = next;
  if (changed || force) { G.sel = null; G.moves = null; }
  if (!G.over) checkNoMoves();
  if ((changed || force) && G.onActiveChange) G.onActiveChange();
  if (G.onUpdate) G.onUpdate();
}

/* ---------------------------- 着法总表 ---------------------------------- */
/* 时空炮：炮跨到相邻的世界线上 —— 一次只跨一根轴：跨时间就只换时间（还在自己这条线上），
   跨世界就只换世界（**时刻不动**）。既换时间又换世界就是斜着穿越，禁止。
   跨世界时落点是「同一刻、紧邻那条线上、自己原本站的那一格」，而且那一格上
   **必须正好有对方的子**：炮跨过去是去吃它的。
        · 那一格空着 / 是自己人 / 是将帅 → 走不通（不能空降、不能吃自己人）
        · 那一刻必须轮到自己（对方回合的棋盘不能插进去）
        · 那枚敌子从那一刻起到那条线的现在必须一直待在原地（否则历史自相矛盾）
   炮从原线消失，出现在目标线这一刻及之后的所有棋盘上（像是"它一直在那儿"）。 */
function chronoMoves(tl, bi, x, y, allLines) {
  const p = tl.boards[bi].cells[idx(x, y)];
  if (!p || p.k !== 'C') return [];
  const out = [];
  const lines = allLines || G.tl;
  /* 落点从 k 到那条线的现在必须保持原样：那枚子得一直待在原地 */
  const stable = (nb, k, q) => {
    for (let i = k; i < nb.boards.length; i++) {
      const r = nb.boards[i].cells[idx(x, y)];
      if (!r) { if (q) return false; }
      else if (!q || (q.id !== undefined ? r.id !== q.id : (r.s !== q.s || r.k !== q.k))) return false;
    }
    return true;
  };
  for (const nb of lines) {
    if (nb.id === tl.id || nb.frozen) continue;
    if (Math.abs(nb.lane - tl.lane) !== 1) continue;      // 一次只跨一个世界
    const k = bi;                                        // 同一刻：时间轴不动，才不是斜着跨
    if (k >= nb.boards.length) continue;                 // 那条线还没有这一刻的棋盘
    const b = nb.boards[k];
    if (b.side !== p.s) continue;                        // 那一刻得轮到自己
    const q = b.cells[idx(x, y)];
    if (!q || q.s === p.s || q.k === 'K') continue;      // 那一格必须有对方的子
    if (!stable(nb, k, q)) continue;                     // 它得从那一刻起一直待着
    out.push({ kind: 'chrono', tlId: nb.id, lane: nb.lane, t: k, x, y, target: q, cross: false });
  }
  return out;
}

/* 时间穿越：把棋子送回过去某张棋盘。
   把"时间"当成第三个坐标轴之后，每种棋子的走法都在 (x, y, t) 三个轴上成立：

   ★ 时间轴上的「一格」= 自己的一个回合（= 往前数 2 张棋盘，见 TSTEP）。
     对方走的那半回合不计入间隔，所以只在「轮到自己」的棋盘上滑行、落子。

     车 —— 沿时间轴一直往后退（同一个交点），能退多远退多远；遇到第一个子就停，
           挡住就是挡住，车自己不沿时间轴吃子
     炮 —— 完全沿用车的滑行（同一交点往后滑、遇子即停），
           但遇到的那个「第一个子」若是敌子，就落下去吃掉它 —— 只吃第一个，不隔子吃第二个；
           另外它还能**同一刻**跨到相邻的世界线上，吃掉自己原位上那颗敌子（见 chronoMoves，
           一次只跨一根轴：既换时间又换世界就是斜着穿越，不允许）
     马 —— 日字抽象成「四根轴 (x, y, 时刻, 世界线) 里任选两根，一根走 1、另一根走 2」
           （时间轴的单位就是上面那个"格"）。(x, 时刻) 这一对给出：
           (±2,0,退1格) (0,±2,退1格) (±1,0,退2格) (0,±1,退2格)；含世界线的几对见 laneMoves。
           马腿 = "2" 那条轴上的前一格
     相 —— 田字 = 同样任选两根轴、**两根都走 2**。(x, 时刻) 这一对给出：
           (±2,0,退2格) (0,±2,退2格)；含世界线的几对见 laneMoves。
           象眼 = 两条轴各走一半的那个中点；仍不过河
     仕/士 —— 斜走一步搬进 (x, 时间) 平面：(±1,0,退1格)，横一格＋退回自己上一个回合；
            另一对轴 (y, 世界线) 是竖一格＋跨一条世界线、时刻不动（见 laneMoves）；
            两条路都得出不了九宫。

   所有穿越都只能往回走，而且落点那张棋盘必须轮到**自己**走
   （对方回合的棋盘不能插进去）。落点不能是「别人的」己方棋子。
   例外：同一个棋子自己的历史（它一直待着的那一格）不算障碍 —— 否则
   车/炮的原地直退永远会被「过去的自己」顶回来，等于没有穿越能力。
   别的棋子（包括自己另外那颗子）照旧挡路。 */
function temporalMoves(tl, bi, x, y) {
  const p = tl.boards[bi].cells[idx(x, y)];
  if (!p || !TRAVELERS[p.k]) return [];
  const out = [];
  const boardAt = t => (t >= 0 && t < tl.boards.length ? tl.boards[t].cells : null);
  /* 某格在 t 时刻是不是"它自己"（同一个棋子，同 id）。
     只有它自己的历史不挡路、也只有它能被落上去；
     自己另外那颗同色子照样挡、更不可能被吃掉。 */
  const isSelfAt = (t, xx, yy) => {
    const b = boardAt(t);
    if (!b || p.id === undefined) return false;
    const q = b[idx(xx, yy)];
    return !!q && q.id === p.id;
  };
  /* 这个交点能不能通过：空、或者是它自己的历史 */
  const passable = (t, xx, yy) => {
    const b = boardAt(t);
    if (!b || !inB(xx, yy)) return false;
    if (!b[idx(xx, yy)]) return true;
    return isSelfAt(t, xx, yy);
  };
  /* steps = 退回几个「自己的回合」（不是几张棋盘） */
  const push = (steps, dx, dy) => {
    const td = bi - TSTEP * steps;
    if (td < 0) return;
    /* 只能落到「轮到自己」的那张棋盘上：对方回合的棋盘不允许我方插进去 */
    if (tl.boards[td].side !== p.s) return;
    const tx = x + dx, ty = y + dy;
    if (!inB(tx, ty)) return;
    if (p.k === 'E' && (p.s === 'r' ? ty < 5 : ty > 4)) return;   // 相/象不过河
    if (p.k === 'A' && !inPalace(p.s, tx, ty)) return;            // 仕/士不出九宫
    const dst = tl.boards[td].cells[idx(tx, ty)];
    if (dst && dst.s === p.s && !isSelfAt(td, tx, ty)) return;   // 落在自己过去的位子上是允许的
    out.push({ kind: 'temporal', tDest: td, x: tx, y: ty });
  };

  if (p.k === 'R' || p.k === 'C') {
    /* 车 / 炮沿时间轴滑行：同一个交点一直往后退，一次退一个自己的回合。
       空一格就能退一格；撞到「第一个子」就停 ——
         车：被挡住，退不过去，也不沿时间轴吃子；
         炮：那是敌子就落下去吃掉它（只吃第一个，绝不隔子）。
       对方走的那半回合（回合色不是自己的棋盘）不计入间隔，直接跳过。 */
    for (let k = bi - TSTEP; k >= 0; k -= TSTEP) {
      if (tl.boards[k].side !== p.s) continue;      // 只在自己的回合上退
      const cell = tl.boards[k].cells[idx(x, y)];
      if (cell && !isSelfAt(k, x, y)) {
        if (p.k === 'C' && cell.s !== p.s) out.push({ kind: 'temporal', tDest: k, x, y, cap: true });
        break;                       // 第一个子之后一律不再看
      }
      out.push({ kind: 'temporal', tDest: k, x, y });   // 空着（或是自己的历史）
    }
  }
  if (p.k === 'H') {
    for (const s2 of [1, -1]) {
      /* (dx, dy, 退几格)：空间走 2 + 退 1 格 / 空间走 1 + 退 2 格 */
      const cands = [[2 * s2, 0, 1], [0, 2 * s2, 1], [1 * s2, 0, 2], [0, 1 * s2, 2]];
      for (const [dx, dy, steps] of cands) {
        if (bi - TSTEP * steps < 0) continue;
        let leg;
        if (Math.abs(dx) === 2) leg = [bi, x + Math.sign(dx), y];
        else if (Math.abs(dy) === 2) leg = [bi, x, y + Math.sign(dy)];
        else leg = [bi - TSTEP, x, y];                 // "2" 落在时间轴上：马腿退一个自己的回合
        if (!passable(leg[0], leg[1], leg[2])) continue;  // 蹩马腿
        push(steps, dx, dy);
      }
    }
  } else if (p.k === 'E') {
    /* 相/象：田字 = 两个轴各走 2。和 (x, 时刻) 这一对轴配：空间走 2 ＋ 时间走 2 格。
       象眼取两条轴的中间：空间走一半、时间也走一半（退 1 格那张棋盘）。 */
    for (const s2 of [1, -1]) {
      for (const [dx, dy] of [[2 * s2, 0], [0, 2 * s2]]) {
        if (bi - TSTEP * 2 < 0) continue;
        if (!passable(bi - TSTEP, x + dx / 2, y + dy / 2)) continue;   // 塞象眼
        push(2, dx, dy);
      }
    }
  } else if (p.k === 'A') {
    /* 仕/士：斜走一步搬到 (x, 时刻) 这个平面上 —— 横一格 ＋ 退回自己上一个回合。
       另一对轴 (y, 世界线) 的斜走在 laneMoves 里（同一刻、跨一条线）。 */
    for (const s2 of [1, -1]) push(1, s2, 0);
  }
  return out;
}

/* 跨世界线：把「世界线」当成第四根轴 —— (x, y, 时刻, 世界线) 里任选两根轴。
   马（日字）：一根走 2、另一根走 1，其余不动：
     · 2 格空间 ＋ 1 条世界线      /  1 格空间 ＋ 2 条世界线
     · 2 格时间 ＋ 1 条世界线      /  1 格时间 ＋ 2 条世界线   ← 这两种落回自己原来的格子
   相（田字）：**两根轴都走 2**。世界线这一根只能走 2（相没有 1 步），于是：
     · 2 格空间 ＋ 2 条世界线（x/l、y/l 两对）
     · 2 格时间 ＋ 2 条世界线（时刻/世界线这一对）← 这一种落回自己原来的格子
   （时间轴的"格"是自己的一个回合，见 TSTEP）
   硬性限制：
     · 目标世界线必须真的存在，冻结的不去
     · 落点那张棋盘必须真的存在 —— 不存在的棋盘不能跳（跳过去就是一格空白）
     · 落点那张棋盘必须轮到自己；落点不能是自己人（更不能吃自己的子）
     · 2 落在世界线轴上时，中间那条世界线也必须存在（相当于马腿/象眼）
     · 另一根轴上"2"的中间那一格也必须空着（马腿/象眼），由 tryLane 里的 free 检查
     · 相仍不过河
   跨过去的棋子会从原来那条线消失，并"从那一刻起一直在"目标线上（写穿到那条线的现在），
   所以落点必须从那一刻起保持原样（有子就一直是这枚子，空就一直空）。
   仕/士 的斜走一步也有这条：(y, 世界线) 那个平面 —— 竖一格 ＋ 跨一条世界线、时刻不动，
   落点同样要待在九宫里。 */
function laneMoves(tl, bi, x, y, allLines) {
  const p = tl.boards[bi].cells[idx(x, y)];
  if (!p || (p.k !== 'H' && p.k !== 'E' && p.k !== 'A')) return [];
  const out = [];
  const byLane = new Map();
  for (const t of (allLines || G.tl)) byLane.set(t.lane, t);

  /* 同一枚棋子（同 id）才算「它自己」；没有 id 的一律当作别的棋子 */
  const isSelf = q => !!q && p.id !== undefined && q.id === p.id;
  /* 那个交点能不能当成马腿 / 象眼的位置：空、或者是它自己的历史 */
  const free = (nb, k, xx, yy) => {
    if (!inB(xx, yy) || k < 0 || k >= nb.boards.length) return false;
    const c = nb.boards[k].cells[idx(xx, yy)];
    return !c || isSelf(c);
  };

  const tryLane = (dl, dx, dy, dt) => {
    const nb = byLane.get(tl.lane + dl);
    if (!nb || nb.frozen) return;
    if (Math.abs(dl) === 2 && !byLane.get(tl.lane + Math.sign(dl))) return;   // 马腿：中间的世界线
    const k = bi + dt;
    if (k < 0 || k >= nb.boards.length) return;        // 不存在的棋盘，不去
    if (nb.boards[k].side !== p.s) return;             // 只能落到自己回合的棋盘
    const tx = x + dx, ty = y + dy;
    if (!inB(tx, ty)) return;
    if (p.k === 'A' && !inPalace(p.s, tx, ty)) return;   // 仕/士不出九宫
    if (p.k === 'E' && (p.s === 'r' ? ty < 5 : ty > 4)) return;   // 相/象不过河

    /* 马腿 / 象眼按"2"所在的那根轴算。时间轴上的"2" = 退 2 个自己的回合，
       中点就落在退 1 个回合那张棋盘上。世界线轴上的"2" 另由上面「中间那条线
       必须存在」把关 —— 相两根轴都是 2，两处中点都要空。 */
    if (Math.abs(dx) === 2) { if (!free(nb, k, x + Math.sign(dx), y)) return; }
    else if (Math.abs(dy) === 2) { if (!free(nb, k, x, y + Math.sign(dy))) return; }
    else if (Math.abs(dt) === TSTEP * 2) { if (!free(nb, k + TSTEP, x, y)) return; }

    const q = nb.boards[k].cells[idx(tx, ty)];
    if (q && q.s === p.s && !isSelf(q)) return;        // 自己人挡着
    /* 落点从 k 到那条线的现在必须保持原样 */
    for (let i = k; i < nb.boards.length; i++) {
      const r = nb.boards[i].cells[idx(tx, ty)];
      if (!q) { if (r) return; }
      else if (!r || !(r.s === q.s && r.k === q.k && (q.id === undefined || r.id === q.id))) return;
    }
    /* 只有真正吃到对方子才填 target。落点若是「这枚棋子自己的历史」（同 id、同色），
       那是原地把过去位置接续上，不是吃子 —— 否则 doMove 会写「吃掉自己的马」，
       simulateMove / wApply / wGenAll / MCTS 还会把它当成吃子收益，把 AI 带偏。 */
    const target = (q && q.s !== p.s) ? q : null;
    out.push({ kind: 'lane', tlId: nb.id, lane: nb.lane, t: k, x: tx, y: ty, target });
  };

  for (const s of [1, -1]) {
    if (p.k === 'E') {
      /* 相/象：田字 = 两根轴都走 2。含世界线的三对轴 (x,世界线) (y,世界线)
         (时刻,世界线)：世界线一律走 2（相没有 1 步），另一根轴也走 2。
         中间那条世界线必须存在（tryLane 已查），另一轴的中点同样要空
         （tryLane 里 free 把关：dx/dy/dt 里恰好有一个是 ±2）。
         最后一种「世界线 2 ＋ 时刻 2 格」正好落回自己原来的格子。 */
      tryLane(2 * s, 2 * s, 0, 0);  tryLane(2 * s, -2 * s, 0, 0);
      tryLane(2 * s, 0, 2 * s, 0);  tryLane(2 * s, 0, -2 * s, 0);
      tryLane(2 * s, 0, 0, -TSTEP * 2);
      continue;
    }
    if (p.k === 'A') {
      /* 士：竖一格 ＋ 跨一条世界线，时刻不动（(y, 世界线) 这个平面里的斜走一步）。
         另一对轴 (x, 时刻) 的斜走在 temporalMoves 里：横一格 ＋ 退回自己上一个回合。 */
      tryLane(s, 0, s, 0);  tryLane(s, 0, -s, 0);
      continue;
    }
    /* 世界线走 1 → 另一根轴走 2 */
    tryLane(s, 2 * s, 0, 0);  tryLane(s, -2 * s, 0, 0);
    tryLane(s, 0, 2 * s, 0);  tryLane(s, 0, -2 * s, 0);
    tryLane(s, 0, 0, -TSTEP * 2);       // 世界线 1 + 时间 2 格
    /* 世界线走 2 → 另一根轴走 1 */
    tryLane(2 * s, s, 0, 0);  tryLane(2 * s, -s, 0, 0);
    tryLane(2 * s, 0, s, 0);  tryLane(2 * s, 0, -s, 0);
    tryLane(2 * s, 0, 0, -TSTEP);       // 世界线 2 + 时间 1 格
  }
  return out;
}

function genMoves(tl, bi, x, y, allLines) {
  const cells = tl.boards[bi].cells;
  const p = cells[idx(x, y)];
  if (!p) return [];
  const res = [];

  /* 1. 常规走子 */
  for (const m of legalOnBoard(cells, x, y)) {
    res.push({ kind: 'spatial', x: m.x, y: m.y, cap: m.cap });
  }

  /* 2. 时间穿越 —— 前提：走完之后本时间线的现在不能自曝其将。
        只有真能穿越的兵种才需要做这次判定（帅/兵根本没有穿越着法） */
  const canTravel = !!TRAVELERS[p.k];
  if (canTravel && !inCheckWithout(cells, p.s, x, y)) {
    for (const m of temporalMoves(tl, bi, x, y)) res.push(m);
    /* 3. 时空炮（炮亲自跨过去，同样要保证本线不失守） */
    for (const m of chronoMoves(tl, bi, x, y, allLines)) res.push(m);
    /* 4. 马 / 相 / 士 跨世界线（世界线当第四根轴） */
    for (const m of laneMoves(tl, bi, x, y, allLines)) res.push(m);
  }

  return res;
}

/* ---------------------------- 选中 / 落子 ------------------------------- */
function select(x, y) {
  if (G.over || (G.replay && G.replay.active)) return false;
  const tl = curTl(); const bi = curBi();
  const cells = tl.boards[bi].cells;
  const p = cells[idx(x, y)];
  if (!p || p.s !== curSide()) { G.sel = null; G.moves = null; return false; }
  G.sel = { x, y };
  G.moves = genMoves(tl, bi, x, y);
  if (G.onUpdate) G.onUpdate();
  return true;
}
function clearSel() {
  G.sel = null; G.moves = null;
  if (G.onUpdate) G.onUpdate();
}

/* doMove 期间收集「这一手新增的日志」，复盘帧拿它当着法说明。
   放在模块作用域而不是 G 上，就不会被快照/回放顺手写进历史里。 */
let pendingLogs = null;

function snapshot() {
  G.undo.push(JSON.stringify({
    tl: G.tl, seq: G.seq, idc: G.idc, activeId: G.activeId,
    over: G.over, log: G.log, last: G.last, lastMover: G.lastMover, ply: G.ply
  }));
  if (G.undo.length > 24) G.undo.shift();
}
function undo() {
  if (G.replay && G.replay.active) replayExit();   // 悔棋先回到真实局面
  if (!G.undo.length) return;
  const s = JSON.parse(G.undo.pop());
  G.tl = s.tl; G.seq = s.seq; G.idc = s.idc; G.activeId = s.activeId;
  G.over = s.over; G.log = s.log; G.last = s.last; G.lastMover = s.lastMover;
  G.ply = s.ply || 0;
  /* 被撤销的那几手，复盘里也不该还在 —— 按手数把多余的帧截掉 */
  if (G.replay) while (G.replay.frames.length > 1 &&
    G.replay.frames[G.replay.frames.length - 1].ply > G.ply) G.replay.frames.pop();
  G.sel = null; G.moves = null;
  refresh(true);
}

function pushLog(side, text) {
  G.log.push({ side, text });
  if (G.log.length > 60) G.log.shift();
  if (pendingLogs) pendingLogs.push(text);
}

/* ------------------------------ 本局复盘 --------------------------------
   每一手落定后存一份完整快照（和悔棋用的是同一套序列化）。复盘就是把某一帧
   原样灌回 G 再重画 —— 不重放规则、不算 AI，所以看到的一定是当时真实发生过的
   局面：冻结状态、当前时间线、回合色边框、棋谱、上一步高亮、永久箭头全都在。
   state 存 JSON 字符串而不是对象图，更省内存；一局上百手也就十几 MB。 */
function stateString() {
  return JSON.stringify({
    tl: G.tl, seq: G.seq, idc: G.idc, activeId: G.activeId, activeKey: G.activeKey,
    over: G.over, log: G.log, last: G.last, lastMover: G.lastMover, ply: G.ply
  });
}
function applyState(s) {
  const o = typeof s === 'string' ? JSON.parse(s) : s;
  G.tl = o.tl; G.seq = o.seq; G.idc = o.idc;
  G.activeId = o.activeId; G.activeKey = o.activeKey || null;
  G.over = o.over; G.log = o.log; G.last = o.last; G.lastMover = o.lastMover;
  G.ply = o.ply || 0;
  G.sel = null; G.moves = null;
}
function pushFrame(label, side, kind, note) {
  if (!G.replay) G.replay = { frames: [], live: null, idx: -1, active: false };
  G.replay.frames.push({
    ply: G.ply | 0, label: label || '—', side: side || null, kind: kind || 'spatial',
    note: note || '',
    over: G.over ? { winner: G.over.winner, reason: G.over.reason } : null,
    lines: G.tl.length,
    state: stateString()
  });
}
/* 回放时**不调 refresh**：那一帧的 activeId / frozen 是当时算好的，重算反而可能
   因为 lastMover 之类的边角情况换线；这里只需要通知界面重画 + 镜头跟过去。 */
function notifyReplay() {
  if (G.onActiveChange) G.onActiveChange();
  if (G.onUpdate) G.onUpdate();
}
function replayInfo() {
  const R = G.replay || { frames: [], idx: -1, active: false };
  return {
    active: R.active, idx: R.idx, count: R.frames.length,
    frames: R.frames.map(f => ({
      ply: f.ply, label: f.label, side: f.side, kind: f.kind,
      note: f.note, over: f.over, lines: f.lines
    }))
  };
}
function replayEnter() {
  const R = G.replay;
  if (!R || R.frames.length < 2) return false;
  if (R.active) return replayGoto(0);
  R.live = stateString();      // 先把真实（多半是终局）局面存好，退出时原样还回去
  R.active = true;
  return replayGoto(0);
}
function replayExit() {
  const R = G.replay;
  if (!R || !R.active) return false;
  R.active = false;
  applyState(R.live);
  R.live = null;
  R.idx = -1;
  notifyReplay();
  return true;
}
function replayGoto(i) {
  const R = G.replay;
  if (!R || !R.active || !R.frames.length) return false;
  i = Math.max(0, Math.min(R.frames.length - 1, i | 0));
  R.idx = i;
  applyState(R.frames[i].state);
  notifyReplay();
  return true;
}

/* 穿越走完就把回合交出去。
   穿越（时间穿越 / 跨世界）是这一方的一手棋：棋子落地那一刻，这一手就用掉了，
   这一方不能再接着走。所以落点之后必须立刻开出「下一张棋盘」并把回合交给对方 ——
   新线的落点那张仍归扰动方（竖直方向红黑才对齐），紧跟着的这一张才是对方的回合，
   局面和上一张一模一样（这一手没有改变局面，只是交接）。
   目标世界的现在如果本来就是对方回合，就不必再开一张。 */
function handOver(boards, mover) {
  const last = boards[boards.length - 1];
  if (!last || last.side === opp(mover)) return;
  boards.push({ cells: cloneCells(last.cells), side: opp(mover) });
}

/* 跨世界（炮 / 马 / 相 / 士）留下的永久记录：从哪条线的哪一格飞过来的。
   和「时间穿越」用 tl.fork 记录分叉一样，这里也长期保留 ——
   界面上这些箭头不是"只亮最后一步"，而是一直留着，随时能看清楚每条线是怎么长出来的。
   （AI 的整盘搜索用 wApply，不记这个字段：它只用于渲染，记了纯属浪费。） */
function recordCross(tb, srcTl, srcT, from, mv, p) {
  const rec = {
    fromTl: srcTl.id, fromT: srcT, from: { x: from.x, y: from.y },
    to: { x: mv.x, y: mv.y }, t: mv.t, side: p.s, k: p.k
  };
  if (!tb.crosses) tb.crosses = [];
  tb.crosses.push(rec);
  return rec;
}

function doMove(mv) {
  if (!G.sel || G.over || (G.replay && G.replay.active)) return;
  snapshot();
  pendingLogs = [];
  const tl = curTl(); const bi = curBi();
  const S0 = tl.boards[bi];
  const p = S0.cells[idx(G.sel.x, G.sel.y)];
  const mover = p.s;
  const from = { x: G.sel.x, y: G.sel.y };
  G.lastMover = mover;

  if (mv.kind === 'spatial') {
    const nc = cloneCells(S0.cells);
    const cap = applyToCells(nc, from.x, from.y, mv.x, mv.y);
    tl.boards.push({ cells: nc, side: opp(mover) });
    pushLog(mover, `${KN[mover][p.k]} ${sqName(from.x, from.y)}→${sqName(mv.x, mv.y)}` +
      (cap ? ` 吃${KN[cap.s][cap.k]}` : ''));
    G.last = { tlId: tl.id, t: bi + 1, from, to: { x: mv.x, y: mv.y } };
    if (cap && cap.k === 'K') { G.over = { winner: mover }; pushLog(mover, '擒获对方主帅，胜！'); }

  } else if (mv.kind === 'temporal') {
    /* 原本的时间线：棋子离开，时间照常前进一格 */
    const stay = cloneCells(S0.cells);
    stay[idx(from.x, from.y)] = null;
    tl.boards.push({ cells: stay, side: opp(mover) });

    /* 新时间线：共用 0..tDest-1 的历史，tDest 那一步棋落子 */
    const boards = [];
    for (let i = 0; i < mv.tDest; i++) {
      boards.push({ cells: cloneCells(tl.boards[i].cells), side: tl.boards[i].side });
    }
    const destCells = cloneCells(tl.boards[mv.tDest].cells);
    /* 落点上如果是「它自己的过去」，那是同一枚子回到原位，不算吃子 */
    const destP = destCells[idx(mv.x, mv.y)];
    const cap = (destP && destP.id !== p.id) ? destP : null;
    destCells[idx(mv.x, mv.y)] = { s: mover, k: p.k, id: p.id };   // id 必须跟着走，否则它就不是「它自己」了
    /* 谁扰动、新出现的这张棋盘就归谁：红方穿出来 → 这张是红方回合，下一张才轮到黑方。
       这样同一时刻上下所有时间线的回合色始终一致（竖直方向上黑红是一条）。 */
    boards.push({ cells: destCells, side: mover });
    /* 落地这一手已经用掉 → 立刻在它右边开一张对方回合的棋盘，下一手交给对方 */
    handOver(boards, mover);

    const seq = G.seq[mover]++;
    const nt = {
      id: 'T' + (++G.idc), creator: mover, seq,
      lane: mover === 'b' ? -(seq + 1) : (seq + 1),
      frozen: false, boards,
      /* 分叉记录：这条线是从哪条线的哪个时刻、由哪颗棋子、从哪格穿到哪格长出来的。
         渲染时用它「只画分叉之后的部分」并画出穿越箭头。 */
      fork: {
        fromTl: tl.id, fromT: bi, t: mv.tDest,
        from: { x: from.x, y: from.y }, to: { x: mv.x, y: mv.y },
        side: mover, k: p.k
      }
    };
    G.tl.push(nt);
    pushLog(mover, `${KN[mover][p.k]} ${sqName(from.x, from.y)} ⇢ 穿越到 t${mv.tDest} 的 ` +
      `${sqName(mv.x, mv.y)}，开辟 ${laneName(nt)}` + (cap ? `（吃${KN[cap.s][cap.k]}）` : ''));
    G.last = { tlId: nt.id, t: mv.tDest, from: null, to: { x: mv.x, y: mv.y } };
    if (cap && cap.k === 'K') { G.over = { winner: mover }; pushLog(mover, '在时空中擒获对方主帅，胜！'); }

  } else if (mv.kind === 'chrono') {
    const tb = tlById(mv.tlId);
    /* 炮亲自跨过去：从那一刻起就"一直在那儿"，所以这一刻及之后的棋盘全都要改写
       （落点那颗敌子也就此消失，等于在另一个世界把它吃掉了） */
    for (let i = mv.t; i < tb.boards.length; i++) {
      tb.boards[i].cells[idx(mv.x, mv.y)] = { s: mover, k: 'C', id: p.id };
    }
    /* 炮已经把这一手用掉了：目标线如果正好轮到自己，就立刻开一张对方回合的棋盘交出去 */
    handOver(tb.boards, mover);
    /* 原来那条线：炮走了，时间照常前进一格 */
    const nc = cloneCells(S0.cells);
    nc[idx(from.x, from.y)] = null;
    tl.boards.push({ cells: nc, side: opp(mover) });
    pushLog(mover, `炮 ${sqName(from.x, from.y)} ⇢ 同一刻跨到 ${laneName(tb)}·t${mv.t} 的 ` +
      `${sqName(mv.x, mv.y)}` + (mv.target ? `，吃掉 ${KN[mv.target.s][mv.target.k]}` : ''));
    if (mv.target && mv.target.k === 'K') { G.over = { winner: mover }; pushLog(mover, '在另一个世界里擒获主帅，胜！'); }
    /* from=null（本线上没有落点），cross 记录「从哪条线的哪一格飞来的」给渲染画箭头 */
    recordCross(tb, tl, bi, from, mv, p);
    G.last = {
      tlId: tb.id, t: mv.t, from: null, to: { x: mv.x, y: mv.y },
      cross: { tlId: tl.id, t: bi, x: from.x, y: from.y }
    };

  } else if (mv.kind === 'lane') {
    /* 马 / 相 / 士 跨世界线：从本线消失，写进目标线的那一刻及之后的所有棋盘 */
    const tb = tlById(mv.tlId);
    const cap = mv.target;
    for (let i = mv.t; i < tb.boards.length; i++) {
      tb.boards[i].cells[idx(mv.x, mv.y)] = { s: mover, k: p.k, id: p.id };
    }
    /* 同理：这一手已经用掉，目标线轮到自己时立刻开一张对方回合的棋盘 */
    handOver(tb.boards, mover);
    const nc = cloneCells(S0.cells);
    nc[idx(from.x, from.y)] = null;
    tl.boards.push({ cells: nc, side: opp(mover) });
    pushLog(mover, `${KN[mover][p.k]} ${sqName(from.x, from.y)} ⇢ 跨世界线跳到 ${laneName(tb)}·t${mv.t} 的 ` +
      `${sqName(mv.x, mv.y)}` + (cap ? `，吃掉 ${KN[cap.s][cap.k]}` : ''));
    if (cap && cap.k === 'K') { G.over = { winner: mover }; pushLog(mover, '在另一个世界里擒获主帅，胜！'); }
    G.last = {
      tlId: tb.id, t: mv.t, from: null, to: { x: mv.x, y: mv.y },
      cross: { tlId: tl.id, t: bi, x: from.x, y: from.y }
    };
    recordCross(tb, tl, bi, from, mv, p);
  }

  G.sel = null; G.moves = null;
  G.ply = (G.ply || 0) + 1;
  refresh();
  /* refresh 里的「无棋可走判负」也会 pushLog，正好一并收进这一手的说明里 */
  const lab = (pendingLogs && pendingLogs.length) ? pendingLogs[0] : '—';
  const note = pendingLogs ? pendingLogs.slice(1).join('；') : '';
  pendingLogs = null;
  pushFrame(lab, mover, mv.kind, note);
}

/* ---------------------------- 无棋可走判负 ------------------------------ */
function checkNoMoves() {
  const tl = curTl(); if (!tl) return;
  const bi = timeOf(tl);
  const cells = tl.boards[bi].cells;
  const side = tl.boards[bi].side;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    if (genMoves(tl, bi, x, y).length) return;
  }
  G.over = { winner: opp(side), reason: 'no-moves' };
  pushLog(opp(side), `${SIDE_NAME[side]} 已无棋可走，判负。`);
}

/* ---------------------------- 输赢状态 ---------------------------------- */
function inCheckNow() {
  const tl = curTl(); if (!tl || G.over) return false;
  const bi = timeOf(tl);
  return inCheck(tl.boards[bi].cells, tl.boards[bi].cells.side);
}


/* ============================================================================
   电脑对手：四档难度
     easy   只看「吃没吃到」，几乎不设防，会白送子
     normal 粗筛 + 一层清算（对手最强应手之后我的子力差）
     hard   全宽 alpha-beta（深度 3）+ 静止搜索
     master 迭代加深（最多 5 层）+ 更深的静止搜索 + 时间预算
   五维局面里，空间维度用真搜索；时间穿越 / 时空炮是根节点的特殊着法：
   走完之后「一条线变两条线」，所以分支和本线各搜一次、取平均。
   ========================================================================== */
/* ============================================================================
   电脑对手：四档难度
     easy   只看「吃没吃到」，几乎不设防，会白送子
     normal 粗筛 + 一层清算（对手最强应手之后我的子力差）
     hard   alpha-beta 4 层 + 静止搜索
     master 大师档：Zobrist 置换表 + PVS + LMR + 迭代加深（最多 8 层）
             + 整盘时间线复核（含 5D 时空特征）+ 时间预算
             （王安全/悬子评估经基准证实有害，默认关闭，见 TUNE）
   五维局面里，空间维度用真搜索；时间穿越 / 时空炮是根节点的特殊着法：
   走完之后「一条线变两条线」，所以分支和本线各搜一次、取平均。
   ========================================================================== */
const PVAL = { K: 100000, R: 900, C: 450, H: 400, E: 200, A: 200, P: 100 };

/* ============================================================================
   可调参数（TUNE）—— 每项默认值都等于改之前的原始常量，所以不传参数时
   引擎行为逐字不变。给 _ai_bench 的消融 / 自动调参用：
     TUNE_FILE=xxx.json  →  setTune(cfg) 覆盖这些字段，pval 可整体覆盖子力表。
   为什么需要它：固定战术题集测出大师档的白吃命中率显著低于上一代基线，
   但「更深的搜索 + 更贵的评估」到底哪一项在伤害战术，只能靠逐项关掉来定位。
   ========================================================================== */
const TUNE = {
  /* ---- 默认值由 _ai_bench 的双标尺基准调出来，不是拍脑袋 ----
     固定战术题集（300 道「白吃大子」）：v0 46.3% → 69.7%（+23.3pp）
     整局 12 局 / 250ms / 160 手 对 v0：9胜0负3和（净胜 +9，超出 2σ）
     消融逐项关掉后确认三项有害，故默认关闭或收紧：
       · extrasOn=0        王安全/悬子让 AI 不敢白吃（单项 +12.7pp），且每叶子更贵
       · safeOn=0          偷袭保护会改掉战术首选（单项 +9.7pp）
       · refineMargin 1000 整盘裁决原本 200 分就穿，过度鼓励穿越（单项 +8.3pp）
     时空理解改由下面 5D 特征在 wEval 里提供，只影响「该不该穿越/开线」，
     不碰单棋盘 α-β 的叶子评分 —— 那正是被证明会伤害战术的地方。 */
  extrasOn: 0,          // evalExtras：王安全 + 悬子惩罚（已证有害，默认关）
  kingK: 13,            // 王区每格压力的分值（extrasOn=0 时不生效）
  hangK: 0.20,          // 悬子按子力的百分比扣
  hangMin: 400,         // 多大的子才算「值得管的悬子」
  posK: 1,              // 位置分整体缩放（消融：几乎无影响）
  fireK: 1,             // evalFor 里「离敌将近」的火力分缩放（消融：几乎无影响）
  lagK: 0.6,            // wEval：落后一步的权重衰减
  worstW: 0.15,         // wEval：最差那条线的权重（原 0.4 偏大，0.8 反而 -6.7pp）
  freezeW: 0.3,         // wEval：冻结线的权重
  safeOn: 0,            // aiPickSafe：躲开穿越偷袭（会改选普通着法，默认关）
  safeGap: 30,          // 换手所需的调整分差
  safeThreatK: 0.35,    // 偷袭风险计入比例
  refineOn: 1,          // aiPickRefine：整盘裁决「该不该穿」（只返回穿越着法）
  refineMargin: 1000,   // 穿越要高出普通着法多少分才穿
  earlyReject: 1,       // 首层明显不划算就早退
  travelConst: -110,    // 单棋盘深搜里穿越着法的固定估值（让一先）
  /* 5D 时空特征：只加在整盘评估 wEval 上。战术题命中率与不带特征的
     C2 完全相同（69.7%），整局 32 局直接对照净胜 +7（方向偏正、未达显著）。 */
  fLineCount: 0.5,      // 双方活跃时间线数量差
  fActiveLine: 0.3,     // 现在线（该走的线）由谁开出
  fFreeze: 0.3,         // 冻结线差：对方被冻结对我有利
  fTimeDepth: 0.2       // 时间深度差：各活跃线历史棋盘数之和
};

function setTune(cfg) {
  if (!cfg) return;
  Object.assign(TUNE, cfg);
  if (cfg.pval) Object.assign(PVAL, cfg.pval);
  /* 参数切换后清掉搜索启发状态，避免上一组参数的杀手/历史/置换表污染下一组 */
  if (typeof clearHeuristics === 'function') clearHeuristics();
}
function getTune() { return Object.assign({}, TUNE, { pval: Object.assign({}, PVAL) }); }

const LEVELS = {
  /*                                 深度  静止搜索  噪声  根节点候选  时间预算(ms)  整盘层数 */
  easy:   { name: '简单',   depth: 0, quiesce: 0, noise: 320, travel: false, rootLimit: 12,  budget: 150,  world: 0 },
  normal: { name: '普通',   depth: 3, quiesce: 3, noise: 0,   travel: true,  rootLimit: 16,  budget: 450,  world: 0 },
  hard:   { name: '困难',   depth: 4, quiesce: 6, noise: 0,   travel: true,  rootLimit: 40,  budget: 900,  travelBudget: 350, world: 3 },
  master: {
    name: '大师', depth: 8, quiesce: 10, noise: 0, travel: true, rootLimit: 999,
    /* 不放宽穿越：两组各 8 局自动对局里，「放宽 travelMin / 降低裁决阈值 /
       取消首层早退」的组合从 3胜0负5和 掉到 0胜1负7和。整盘评估只有浅层，
       越鼓励穿越越容易被它带偏。裁决阈值已在 TUNE 里收紧到 1000 分，
       MCTS 仍是默认关闭的实验分支，随时可打开做对照。 */
    budget: 1800, travelBudget: 550, world: 4,
    /* ---- 整盘 MCTS 参数 ---- */
    /* 整盘 MCTS 默认关闭：8 局 / 250ms 基准里，融合版 0胜1负7和、
       只裁决穿越版 2胜2负4和、关掉 MCTS 1胜1负6和，均未测出胜率优势，
       且每步多花 0.3~0.6 秒。代码与测试完整保留，想复现实验时改成 true。 */
    mcts: false,         // 默认回到已验证的「α-β 深搜 + 手工整盘裁决」三步法
    mctsRatio: 0.4,      // MCTS 预算 = 主预算 × 0.4（与基线的整盘裁决预算对齐，duel 才公平）
    mctsCp: 1.1,         // PUCT 探索常数
    mctsK: 12,           // 每个内部节点保留的前 K 个着法
    mctsPly: 10,         // 单条模拟链最多往下走几手
    mctsRoots: 14,       // 根节点取 α-β 前几名（另有全部穿越着法补进树）
    /* 只裁决穿越：模拟里「最佳穿越」比「最佳普通着法」高过这个 Q 差才穿。
       ★ 别再引入「按权重融合普通着法」—— 对局基准已否证（见 _ai_bench 记录）。 */
    mctsTravelMargin: 0.06
  }
};

function materialOf(cells, side) {
  let s = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    let v = PVAL[p.k];
    if (p.k === 'P') {
      const y = (i / COLS) | 0;
      v += (side === 'r' ? (9 - y) : y) * 10;              // 越往前越值钱
      if (side === 'r' ? y <= 4 : y >= 5) v += 60;         // 过河兵
    }
    s += v;
  }
  return s;
}

/* 位置分：红方视角换算行号（9 = 自家底线），离中路越近越是好位置 */
function posBonus(p, x, y) {
  const ry = p.s === 'r' ? y : 9 - y;
  const cx = Math.abs(x - 4);
  switch (p.k) {
    case 'P':
      if (ry >= 5) return 0;                                // 还没过河
      return 14 + (5 - ry) * 16 + (cx === 0 ? 8 : 0);       // 越深入越值钱
    case 'R':
      return (ry <= 4 ? 14 : 0) + (cx === 0 ? 8 : 0);
    case 'H':
      return (cx <= 2 ? 12 : 0) + (ry <= 4 ? 8 : 0);
    case 'C':
      return (cx === 0 ? 12 : 0) + (ry <= 4 ? 10 : 0);
    default:
      return 0;                                            // 帅/仕/相 不鼓励乱动
  }
}

/* 红方视角的总分（不含将：将没了在搜索里单独判定） */
function evalCells(cells) {
  let v = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.k === 'K') continue;
    const x = i % COLS, y = (i / COLS) | 0;
    const w = PVAL[p.k] + posBonus(p, x, y) * TUNE.posK;
    v += p.s === 'r' ? w : -w;
  }
  return v;
}
/* 搜索叶子用的评估：在子力 + 位置之上，加一条「火力」——
   棋子离对方将帅越近越有威胁（车 26、炮 18、马 14、兵 12）。
   KP 由调用方（搜索）先扫描好；将不在（终局判定）时退化成纯子力。 */
function evalFor(cells, side) {
  const rkx = KP.rx, rky = KP.ry, bkx = KP.bx, bky = KP.by;
  const hasK = rkx >= 0 && bkx >= 0;
  let v = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.k === 'K') continue;
    const x = i % COLS, y = (i / COLS) | 0;
    let w = PVAL[p.k] + posBonus(p, x, y) * TUNE.posK;
    if (hasK) {
      const tx = p.s === 'r' ? bkx : rkx, ty = p.s === 'r' ? bky : rky;
      const d = Math.abs(x - tx) + Math.abs(y - ty);
      if (d <= 3) w += (p.k === 'R' ? 26 : p.k === 'C' ? 18 : p.k === 'H' ? 14 : p.k === 'P' ? 12 : 0) * TUNE.fireK;
      else if (d === 4) w += (p.k === 'R' ? 10 : p.k === 'C' ? 6 : 0) * TUNE.fireK;
    }
    v += p.s === 'r' ? w : -w;
  }
  return side === 'r' ? v : -v;
}

/* 叶子的位置性修正（当前走子方视角）。只在 negamax 的叶子算一次：
   qsearch 内部仍用 evalFor 的轻量评估，免得最贵的部分被乘上静止搜索的节点数。
   两项：① 王安全 —— 将帅九宫附近被敌方火力覆盖的格数；
        ② 悬子 —— 值钱的子被对方打着、自己又没人保（qsearch 抓「马上被吃」，
           这里补「迟早要丢」的慢性失血）。 */
function kingZonePressure(cells, kx, ky, by) {
  if (kx < 0) return 0;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = kx + dx, y = ky + dy;
      if (!inB(x, y)) continue;
      if (attackedFast(cells, x, y, by)) n++;
    }
  }
  return n;
}
function evalExtras(cells, side) {
  if (!TUNE.extrasOn) return 0;
  const myX = side === 'r' ? KP.rx : KP.bx, myY = side === 'r' ? KP.ry : KP.by;
  const opX = side === 'r' ? KP.bx : KP.rx, opY = side === 'r' ? KP.by : KP.ry;
  let v = 0;
  v -= kingZonePressure(cells, myX, myY, opp(side)) * TUNE.kingK;   // 我方王被压
  v += kingZonePressure(cells, opX, opY, side) * TUNE.kingK;        // 压着对方王
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.k === 'K' || PVAL[p.k] < TUNE.hangMin) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    if (!attackedFast(cells, x, y, opp(p.s))) continue;     // 没人打它
    if (attackedFast(cells, x, y, p.s)) continue;           // 有人保它
    v += (p.s === side ? -1 : 1) * Math.round(PVAL[p.k] * TUNE.hangK);
  }
  return v;
}

/* ------------------- 快速攻击判定（只服务于「将被攻击吗」） ------------------
   原来的 attackedBy 要把每个敌子的全部着法都生成一遍，深搜里太贵。
   这里改成定点扫描：射线找车/炮/飞将，八个点位找马（查马腿），两个点位找兵。
   相永远够不到帅（帅不出九宫），所以省略。 ---------------------------------- */
const HOPS8 = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const RAY4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];

function attackedFast(cells, x, y, by) {
  /* 1) 四条射线：第一个棋子是敌车（或同行/同列的敌将=飞将），
        隔着恰好一个棋子的是敌炮 */
  for (let d = 0; d < 4; d++) {
    const dx = RAY4[d][0], dy = RAY4[d][1];
    let xx = x + dx, yy = y + dy, screen = false;
    while (inB(xx, yy)) {
      const p = cells[idx(xx, yy)];
      if (p) {
        if (!screen) {
          if (p.s === by) {
            if (p.k === 'R') return true;
            if (p.k === 'K') {
              if (dx === 0) return true;                                   // 飞将
              if (Math.abs(xx - x) + Math.abs(yy - y) === 1) return true;  // 贴脸
            }
          }
          screen = true;
        } else {
          if (p.s === by && p.k === 'C') return true;
          break;
        }
      }
      xx += dx; yy += dy;
    }
  }
  /* 2) 马：八个位置，各自查马腿 */
  for (let i = 0; i < 8; i++) {
    const dx = HOPS8[i][0], dy = HOPS8[i][1];
    const hx = x + dx, hy = y + dy;
    if (!inB(hx, hy)) continue;
    const p = cells[idx(hx, hy)];
    if (!p || p.s !== by || p.k !== 'H') continue;
    const lx = Math.abs(dx) === 2 ? hx - Math.sign(dx) : hx;
    const ly = Math.abs(dy) === 2 ? hy - Math.sign(dy) : hy;
    if (!cells[idx(lx, ly)]) return true;
  }
  /* 3) 兵/卒：只在正前方与（过河后）左右两侧吃 */
  if (by === 'r') {
    if (inB(x, y + 1)) { const q = cells[idx(x, y + 1)]; if (q && q.s === 'r' && q.k === 'P') return true; }
    if (y <= 4) {
      for (const sx of [-1, 1]) {
        if (!inB(x + sx, y)) continue;
        const q = cells[idx(x + sx, y)];
        if (q && q.s === 'r' && q.k === 'P') return true;
      }
    }
  } else {
    if (inB(x, y - 1)) { const q = cells[idx(x, y - 1)]; if (q && q.s === 'b' && q.k === 'P') return true; }
    if (y >= 5) {
      for (const sx of [-1, 1]) {
        if (!inB(x + sx, y)) continue;
        const q = cells[idx(x + sx, y)];
        if (q && q.s === 'b' && q.k === 'P') return true;
      }
    }
  }
  return false;
}

function inCheckFast(cells, side) {
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (p && p.k === 'K' && p.s === side) {
      return attackedFast(cells, i % COLS, (i / COLS) | 0, opp(side));
    }
  }
  return true;                     // 找不到将 = 已经被吃，按被将军处理
}

/* 一次扫描同时拿到双方将的位置（搜索里每层都要用，省两次全盘遍历） */
const KP = { rx: -1, ry: -1, bx: -1, by: -1 };
function scanKings(cells) {
  KP.rx = -1; KP.ry = -1; KP.bx = -1; KP.by = -1;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.k !== 'K') continue;
    if (p.s === 'r') { KP.rx = i % COLS; KP.ry = (i / COLS) | 0; }
    else { KP.bx = i % COLS; KP.by = (i / COLS) | 0; }
    if (KP.rx >= 0 && KP.bx >= 0) return;
  }
}

/* --------------------------- 置换表（Zobrist 哈希） ------------------------
   单棋盘搜索里同一局面会被不同路径反复走到（换序、兑子转置），哈希能直接把
   整棵子树的结果复用掉。之前注释说「哈希太散得不偿失」，那是把整盘时间线
   也塞进 key 的缘故；这里只哈希「这一张棋盘 90 格 + 该谁走」，命中率很高。
   key / lock 双 32 位：lock 用来排除碰撞，避免偶发串局面。 */
const ZKI = { K: 0, R: 1, H: 2, C: 3, E: 4, A: 5, P: 6 };
let zSeed = 0x9e3779b9 | 0;
function zRand() {
  zSeed ^= zSeed << 13; zSeed ^= zSeed >>> 17; zSeed ^= zSeed << 5;
  return zSeed | 0;
}
const Z1 = new Int32Array(90 * 14), Z2 = new Int32Array(90 * 14);
for (let i = 0; i < Z1.length; i++) { Z1[i] = zRand(); Z2[i] = zRand(); }
const ZSIDE1 = zRand(), ZSIDE2 = zRand();
let H1 = 0, H2 = 0;
const zIdx = (i, p) => i * 14 + ZKI[p.k] * 2 + (p.s === 'r' ? 0 : 1);
function hashCells(cells, side) {
  let a = 0, b = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p) continue;
    const z = zIdx(i, p);
    a ^= Z1[z]; b ^= Z2[z];
  }
  if (side === 'b') { a ^= ZSIDE1; b ^= ZSIDE2; }
  H1 = a; H2 = b;
}

const TT_BITS = 18, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttKey = new Int32Array(TT_SIZE), ttLock = new Int32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE);
const MATE = 90000;
ttDepth.fill(-1);
/* 将死分数里带着 ply，存表 / 取表时要把 ply 抵消掉，否则换个深度取出来会错 */
function ttStore(key, lock, depth, flag, score, ply, move) {
  const i = key & TT_MASK;
  if (ttDepth[i] >= 0 && ttKey[i] === key && ttLock[i] === lock && ttDepth[i] > depth) return;
  ttKey[i] = key; ttLock[i] = lock; ttDepth[i] = depth; ttFlag[i] = flag;
  ttScore[i] = score > MATE ? score + ply : score < -MATE ? score - ply : score;
  ttMove[i] = move;
}
function ttProbe(key, lock, depth, alpha, beta, ply) {
  const i = key & TT_MASK;
  if (ttDepth[i] < 0 || ttKey[i] !== key || ttLock[i] !== lock) return null;
  const raw = ttScore[i];
  const sc = raw > MATE ? raw - ply : raw < -MATE ? raw + ply : raw;
  const d = ttDepth[i], f = ttFlag[i];
  if (d >= depth) {
    if (f === 0) return { score: sc, move: ttMove[i] };
    if (f === 1 && sc >= beta) return { score: sc, move: ttMove[i] };
    if (f === 2 && sc <= alpha) return { score: sc, move: ttMove[i] };
  }
  return { score: null, move: ttMove[i] };   // 深度不够：分数不能用，但最佳着法可以拿去排序
}

/* ---------------------- 着法（伪合法）+ 走子/悔子 ---------------------- */
function pseudoMoves(cells, side, onlyCap) {
  const out = [];
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    const ms = movesFor(cells, x, y);
    for (let j = 0; j < ms.length; j++) {
      const m = ms[j];
      if (onlyCap && !m.cap) continue;
      const victim = m.cap ? cells[idx(m.x, m.y)] : null;
      out.push({
        fx: x, fy: y, tx: m.x, ty: m.y, cap: !!m.cap,
        /* MVV-LVA：先吃大子、先用小子吃，好让 alpha-beta 早点剪 */
        ord: victim ? 100000 + PVAL[victim.k] * 8 - PVAL[p.k] : 0
      });
    }
  }
  if (out.length > 1) out.sort((a, b) => b.ord - a.ord);
  return out;
}

function doOn(cells, m) {
  const f = idx(m.fx, m.fy), t = idx(m.tx, m.ty);
  m.undo = cells[t];
  m.h1 = H1; m.h2 = H2;                  // 哈希跟着走子走，悔子时原样还回来
  const p = cells[f], q = cells[t];
  if (p) { const z = zIdx(f, p); H1 ^= Z1[z]; H2 ^= Z2[z]; }
  if (q) { const z = zIdx(t, q); H1 ^= Z1[z]; H2 ^= Z2[z]; }
  if (p) { const z = zIdx(t, p); H1 ^= Z1[z]; H2 ^= Z2[z]; }
  cells[t] = p;
  cells[f] = null;
  H1 ^= ZSIDE1; H2 ^= ZSIDE2;           // 换手
}
function undoOn(cells, m) {
  const f = idx(m.fx, m.fy), t = idx(m.tx, m.ty);
  cells[f] = cells[t];
  cells[t] = m.undo;
  H1 = m.h1; H2 = m.h2;
  m.undo = null;
}

/* ------------------------------- 搜索 --------------------------------- */
let sNodes = 0, sDeadline = 0, sAbort = false;

/* 双杀手着法 + 历史启发：置换表给「这个局面上次最好的着法」，
   杀手 / 历史补上「同一层上经常剪枝的着法」。history 不清零、只衰减，
   上一手学到的排序经验能带到下一手，迭代加深才越搜越快。 */
const killers = new Int32Array(256);      // 每层两个
const history = new Int32Array(8100);     // 起点格 * 90 + 落点格
const mvKey = m => (m.fx * 9 + m.fy) * 90 + (m.tx * 9 + m.ty);
let ttEpoch = -1;
function resetOrder(qleft) {
  killers.fill(0);
  for (let i = 0; i < 8100; i++) history[i] >>= 2;   // 衰减，不清零
  /* 静止搜索深度变了，叶子分数的含义也变了 —— 换档时把旧表作废 */
  if (ttEpoch !== qleft) { ttDepth.fill(-1); ttEpoch = qleft; }
}

/* 时间预算为主，另加一道节点硬上限：万一宿主环境的 Date.now() 不推进
   （无头浏览器的虚拟时间、某些省电策略），也不至于把整页卡死。
   正常大师档一步约 80～90 万节点，远够不到 300 万。 */
const NODE_CAP = 3000000;
function outOfTime() {
  if (sAbort) return true;
  if ((sNodes & 63) === 0 && (Date.now() > sDeadline || sNodes > NODE_CAP)) sAbort = true;
  return sAbort;
}

function qsearch(cells, side, alpha, beta, qleft, ply) {
  sNodes++;
  if (outOfTime()) return 0;
  scanKings(cells);
  const myX = side === 'r' ? KP.rx : KP.bx, myY = side === 'r' ? KP.ry : KP.by;
  const opX = side === 'r' ? KP.bx : KP.rx, opY = side === 'r' ? KP.by : KP.ry;
  if (myX < 0) return -PVAL.K + ply;
  if (opX < 0) return PVAL.K - ply;

  const stand = evalFor(cells, side);
  const chk = attackedFast(cells, myX, myY, opp(side));
  if (qleft <= 0) return stand;
  if (!chk) {                                        // 被将军时不存在「站定」可言
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
  }

  /* 只继续追吃子，避免「地平线效应」；但正在被将军时必须看全部着法 */
  const moves = pseudoMoves(cells, side, !chk);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    doOn(cells, m);
    if (inCheckFast(cells, side)) { undoOn(cells, m); continue; }
    const sc = -qsearch(cells, opp(side), -beta, -alpha, qleft - 1, ply + 1);
    undoOn(cells, m);
    if (sAbort) return 0;
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function negamax(cells, side, depth, alpha, beta, qleft, ply) {
  sNodes++;
  if (outOfTime()) return 0;

  const alpha0 = alpha, key = H1, lock = H2;
  const hit = ttProbe(key, lock, depth, alpha, beta, ply);
  const ttBest = hit ? hit.move : 0;
  if (hit && hit.score !== null) return hit.score;   // 整棵子树直接复用

  scanKings(cells);
  const myX = side === 'r' ? KP.rx : KP.bx, myY = side === 'r' ? KP.ry : KP.by;
  const opX = side === 'r' ? KP.bx : KP.rx, opY = side === 'r' ? KP.by : KP.ry;
  if (myX < 0) return -PVAL.K + ply;
  if (opX < 0) return PVAL.K - ply;
  const inChk = attackedFast(cells, myX, myY, opp(side));

  if (depth <= 0) {
    /* 被将军时延伸搜索：直接静态评估会把「正被追杀的将」当成平安无事。
       最多延伸 4 层，防止无休止。 */
    if (!inChk || depth <= -4) {
      const sc = qleft > 0 ? qsearch(cells, side, alpha, beta, qleft, ply) : evalFor(cells, side);
      if (sAbort) return sc;
      return sc + evalExtras(cells, side);
    }
  }

  const moves = pseudoMoves(cells, side, false);
  /* 吃子已按 MVV-LVA 排好；置换表着法 > 双 killer > 历史启发 */
  if (moves.length > 1) {
    const slot = (ply & 127) * 2, k0 = killers[slot], k1 = killers[slot + 1];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (m.cap) continue;
      const k = mvKey(m);
      if (k === ttBest) m.ord += 200000;
      else if (k === k0) m.ord += 90000;
      else if (k === k1) m.ord += 80000;
      else m.ord += Math.min(40000, history[k]);
    }
    moves.sort((a, b) => b.ord - a.ord);
  }
  let best = -Infinity, bestMove = 0, any = false;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    doOn(cells, m);
    if (inCheckFast(cells, side)) { undoOn(cells, m); continue; }   // 自曝其将
    any = true;
    let sc;
    if (i === 0) {
      /* 主变量节点：全窗口 */
      sc = -negamax(cells, opp(side), depth - 1, -beta, -alpha, qleft, ply + 1);
    } else {
      /* PVS：其余着法先用零窗口快速证明「不比当前最好强」，只有真更强才重搜。
         LMR：排序靠后、不吃子、我方也不在被将军时先减一层；有迹象立刻补回来。 */
      const reduce = (depth >= 3 && i >= 4 && !m.cap && !inChk) ? 1 : 0;
      sc = -negamax(cells, opp(side), depth - 1 - reduce, -alpha - 1, -alpha, qleft, ply + 1);
      if (sc > alpha && reduce) {
        sc = -negamax(cells, opp(side), depth - 1, -alpha - 1, -alpha, qleft, ply + 1);
      }
      if (sc > alpha && sc < beta) {
        sc = -negamax(cells, opp(side), depth - 1, -beta, -alpha, qleft, ply + 1);
      }
    }
    undoOn(cells, m);
    if (sAbort) return 0;
    if (sc > best) { best = sc; bestMove = mvKey(m); }
    if (best > alpha) alpha = best;
    if (alpha >= beta) {
      if (!m.cap) {
        const k = mvKey(m), slot = (ply & 127) * 2;
        if (killers[slot] !== k) { killers[slot + 1] = killers[slot]; killers[slot] = k; }
        history[k] += depth * depth;
        if (history[k] > 40000) for (let j = 0; j < 8100; j++) history[j] >>= 1;
      }
      break;
    }
  }
  if (!any) return -PVAL.K + ply;                 // 无着可走：被将死或困毙
  if (depth >= 0) ttStore(key, lock, depth,
    best <= alpha0 ? 2 : best >= beta ? 1 : 0, best, ply, bestMove);
  return best;
}

/* ------------------- 一层清算（普通难度用） ------------------ */
function bestCaptureGain(cells, by) {
  let best = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== by) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    const ms = movesFor(cells, x, y);
    for (let j = 0; j < ms.length; j++) {
      if (!ms[j].cap) continue;
      const t = cells[idx(ms[j].x, ms[j].y)];
      if (!t) continue;
      const g = PVAL[t.k] - PVAL[p.k] * 0.12;
      if (g > best) best = g;
    }
  }
  return best;
}

/* 把一个着法「走完之后」的样子算出来，返回 {cells, side, gain} */
function simulateMove(tl, bi, from, mv) {
  const S0 = tl.boards[bi];
  const p = S0.cells[idx(from.x, from.y)];
  if (mv.kind === 'spatial') {
    const c = cloneCells(S0.cells);
    applyToCells(c, from.x, from.y, mv.x, mv.y);
    return { cells: c, side: opp(p.s), gain: 0 };
  }
  if (mv.kind === 'temporal') {
    /* 新分支的那张棋盘会成为「现在」 */
    const c = cloneCells(tl.boards[mv.tDest].cells);
    c[idx(mv.x, mv.y)] = { s: p.s, k: p.k, id: p.id };
    return { cells: c, side: opp(p.s), gain: 0 };
  }
  /* chrono / lane：棋子从本线消失，但在另一条线活着 —— 把它的价值补回来。
     落点空着（纯跨世界）时没有战果，只是换条线站。 */
  const c = cloneCells(S0.cells);
  c[idx(from.x, from.y)] = null;
  const mine = p.k === 'C' ? PVAL.C : PVAL[p.k];
  return { cells: c, side: opp(p.s), gain: mine + (mv.target ? PVAL[mv.target.k] : 0) };
}

/* 供 AI 与「无棋可走」判定共用：列出某方在某张棋盘上的全部着法 */
function genAll(tl, bi) {
  const cells = tl.boards[bi].cells;
  const side = tl.boards[bi].side;
  const out = [];
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    for (const m of genMoves(tl, bi, x, y)) out.push({ from: { x, y }, mv: m });
  }
  return out;
}

/* ============================================================================
   整盘时间线搜索（5D 专用）
   ---------------------------------------------------------------------------
   老的做法：只在「当前这条线的现在」这张棋盘上搜索，穿越着法只能靠根节点
   拍脑袋给个价值（「过去那个位置有值钱敌子」才考虑）。穿越真正的好处
   ——「让对手被迫在另一条线上应对我多出来的那颗子」—— 单棋盘搜索根本看不见。

   这里的做法：把**整盘对局**当成一个状态
        { tl, seq, idc, activeId, lastMover, over }
   走一手就按规则把整个状态推进一格（含开新线、写穿历史、交棒、冻结、换线），
   再在这个状态上做极小极大搜索。这样「穿回去之后对方怎么走」是真搜出来的。

   三条关键设计：
   1) **不可变推进**：每一步都新建被改动的线对象和 tl 数组，未改动的棋盘
      （包括分叉时共享的历史）继续共享引用 —— 一次推进只拷几十个指针，
      不拷 90 格；真正要改的 cells 才 cloneCells。
   2) **评估不重复计数**：同一颗子会在很多张历史棋盘里出现（还有分叉共享的
      历史），所以只看每条线的「现在」那一张，取加权平均。平均而不是求和，
      否则「多开一条线」就会凭空多出一份局面价值。
   3) **叶子用单棋盘清算**：深度用完时，在「现在这张」上跑 qsearch 把兑子追
      到底，再把「清算前后差」加到整盘平均分上 —— 兼顾时间线视野和战术细节。
   ========================================================================== */
function wLine(state, id) {
  for (const l of state.tl) if (l.id === id) return l;
  return null;
}
function wReplace(tl, id, line2) {
  const i = tl.findIndex(l => l.id === id);
  if (i < 0) return tl;
  const c = tl.slice();
  c[i] = line2;
  return c;
}
/* 刷新冻结标记 + 选出该走的线；不改原对象 */
function wNormalize(state) {
  const r = worldActive(state.tl, state.lastMover);
  let tl = state.tl;
  for (let i = 0; i < tl.length; i++) {
    const l = tl[i], want = r.frozen.has(l.id);
    if (!!l.frozen !== want) {
      if (tl === state.tl) tl = tl.slice();
      tl[i] = { id: l.id, creator: l.creator, seq: l.seq, lane: l.lane, frozen: want, boards: l.boards, fork: l.fork };
    }
  }
  return { tl, seq: state.seq, idc: state.idc, activeId: r.activeId, lastMover: state.lastMover, over: state.over };
}
/* 走一手 → 新的整盘状态（null = 这手不合法/走不了） */
function wApply(state, from, mv) {
  const line = wLine(state, state.activeId);
  if (!line) return null;
  const bi = timeOf(line);
  const S0 = line.boards[bi];
  const p = S0.cells[idx(from.x, from.y)];
  if (!p) return null;
  const mover = p.s, foe = opp(mover);
  let tl = state.tl, seq = state.seq, idc = state.idc, over = state.over;

  if (mv.kind === 'spatial') {
    const nc = cloneCells(S0.cells);
    const cap = applyToCells(nc, from.x, from.y, mv.x, mv.y);
    tl = wReplace(tl, line.id, {
      id: line.id, creator: line.creator, seq: line.seq, lane: line.lane, frozen: line.frozen,
      boards: line.boards.concat([{ cells: nc, side: foe }]), fork: line.fork
    });
    if (cap && cap.k === 'K') over = { winner: mover };

  } else if (mv.kind === 'temporal') {
    /* 本线：棋子离开，照常前进一格 */
    const stay = cloneCells(S0.cells);
    stay[idx(from.x, from.y)] = null;
    tl = wReplace(tl, line.id, {
      id: line.id, creator: line.creator, seq: line.seq, lane: line.lane, frozen: line.frozen,
      boards: line.boards.concat([{ cells: stay, side: foe }]), fork: line.fork
    });
    /* 新线：共用 0..tDest-1 的历史（共享引用，不拷） */
    const boards = line.boards.slice(0, mv.tDest);
    const destCells = cloneCells(line.boards[mv.tDest].cells);
    const dp = destCells[idx(mv.x, mv.y)];
    const cap = (dp && dp.id !== p.id) ? dp : null;
    destCells[idx(mv.x, mv.y)] = { s: mover, k: p.k, id: p.id };
    boards.push({ cells: destCells, side: mover });
    boards.push({ cells: destCells, side: foe });        // 交棒：这一手用掉了
    const sq = seq[mover];
    seq = { r: seq.r, b: seq.b };
    seq[mover] = sq + 1;
    idc += 1;
    const nt = {
      id: 'T' + idc, creator: mover, seq: sq,
      lane: mover === 'b' ? -(sq + 1) : (sq + 1),
      frozen: false, boards, fork: null
    };
    tl = tl.concat([nt]);
    if (cap && cap.k === 'K') over = { winner: mover };

  } else if (mv.kind === 'chrono' || mv.kind === 'lane') {
    /* 目标线：从 t 到它的现在，逐张改写着法落点 */
    const tb = wLine(state, mv.tlId);
    if (!tb) return null;
    const nb = [];
    for (let i = 0; i < tb.boards.length; i++) {
      if (i < mv.t) { nb.push(tb.boards[i]); continue; }
      const c = cloneCells(tb.boards[i].cells);
      c[idx(mv.x, mv.y)] = { s: mover, k: p.k, id: p.id };
      nb.push({ cells: c, side: tb.boards[i].side });
    }
    const lastSide = nb[nb.length - 1].side;
    if (lastSide === mover) nb.push({ cells: nb[nb.length - 1].cells, side: foe });   // 交棒
    tl = wReplace(tl, tb.id, {
      id: tb.id, creator: tb.creator, seq: tb.seq, lane: tb.lane, frozen: tb.frozen,
      boards: nb, fork: tb.fork
    });
    /* 本线：棋子走了 */
    const stay = cloneCells(S0.cells);
    stay[idx(from.x, from.y)] = null;
    tl = wReplace(tl, line.id, {
      id: line.id, creator: line.creator, seq: line.seq, lane: line.lane, frozen: line.frozen,
      boards: line.boards.concat([{ cells: stay, side: foe }]), fork: line.fork
    });
    const cap = mv.target;
    if (cap && cap.k === 'K') over = { winner: mover };
  } else {
    return null;
  }
  return wNormalize({ tl, seq, idc, activeId: state.activeId, lastMover: mover, over });
}

/* 全盘评估：每条线只看「现在」那一张。三个要点：
     · 平均分 —— 整体局势，多开一条线不会凭空多出一份价值
     · 时间折扣 —— 现在时刻越早的线，「落后」越多（那条线得一路走回来才追平别的线），
       话语权越小。少了这一项，AI 会为了「在很早的过去白占一先」乱开线：
       新线看起来赚一先，实际是把整盘拖回去重走，还白丢本线一颗子。
     · 最差那条线 —— 任何一条线被吃将就整局输，所以「最薄弱的那个世界」
       必须单独计价，否则平均分会把一条线的崩盘稀释掉 */
function wEval(state) {
  let T = 0, any = false;
  for (const l of state.tl) {
    if (l.frozen) continue;
    const t = l.boards.length - 1;
    if (!any || t > T) { T = t; any = true; }
  }
  /* 5D 时空特征：全部权重为 0 时（默认）一行额外计算都不做，行为逐字不变。
     权重非 0 时才在下面这一次遍历里顺带统计，成本只是多几个加法。
     这些都是「单张棋盘上看不见」的信息：线是谁开的、现在该走谁开的线、
     谁被冻住了、谁掌握着更多可回溯的历史。 */
  const useFeat = !!(TUNE.fLineCount || TUNE.fActiveLine || TUNE.fFreeze || TUNE.fTimeDepth);
  let rLines = 0, bLines = 0, rFrozen = 0, bFrozen = 0, rDepth = 0, bDepth = 0;
  let sum = 0, wsum = 0, worst = Infinity;
  for (const l of state.tl) {
    if (useFeat) {
      if (l.creator === 'r') {
        if (l.frozen) rFrozen++; else { rLines++; rDepth += l.boards.length; }
      } else if (l.creator === 'b') {
        if (l.frozen) bFrozen++; else { bLines++; bDepth += l.boards.length; }
      }
    }
    const b = l.boards[l.boards.length - 1];
    scanKings(b.cells);
    const v = evalFor(b.cells, 'r');
    const lag = T - (l.boards.length - 1);
    const w = l.frozen ? TUNE.freezeW : 1 / (1 + lag * TUNE.lagK);
    sum += v * w;
    wsum += w;
    if (!l.frozen && v < worst) worst = v;
  }
  const avg = wsum ? sum / wsum : 0;
  if (worst === Infinity) worst = avg;
  let val = avg * (1 - TUNE.worstW) + worst * TUNE.worstW;
  if (useFeat) {
    const act = wLine(state, state.activeId);
    const aC = act ? (act.creator === 'r' ? 1 : act.creator === 'b' ? -1 : 0) : 0;
    /* 尺度对齐子力分：1 条线差 ≈ 40 分，1 张历史棋盘 ≈ 2 分 */
    val += TUNE.fLineCount * (rLines - bLines) * 40
      + TUNE.fActiveLine * aC * 40
      + TUNE.fFreeze * (bFrozen - rFrozen) * 40
      + TUNE.fTimeDepth * (rDepth - bDepth) * 2;
  }
  return val;
}

/* 该走的这条线上的全部着法（按吃子价值粗排） */
function wGenAll(state) {
  const line = wLine(state, state.activeId);
  if (!line) return [];
  const bi = timeOf(line);
  const cells = line.boards[bi].cells;
  const side = line.boards[bi].side;
  const out = [];
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    for (const m of genMoves(line, bi, x, y, state.tl)) {
      let capV = 0;
      if (m.kind === 'spatial') {
        if (m.cap) { const q = cells[idx(m.x, m.y)]; capV = q ? PVAL[q.k] : 0; }
      } else if (m.kind === 'chrono' || m.kind === 'lane') {
        if (m.target) capV = PVAL[m.target.k];
      } else if (m.kind === 'temporal') {
        if (m.cap) { const q = line.boards[m.tDest].cells[idx(m.x, m.y)]; capV = q ? PVAL[q.k] : 0; }
      }
      out.push({ from: { x, y }, mv: m, ord: capV * 8 - PVAL[p.k] });
    }
  }
  if (out.length > 1) out.sort((a, b) => b.ord - a.ord);
  return out;
}

function wLeaf(state) {
  const base = wEval(state);                    // 红方视角
  const line = wLine(state, state.activeId);
  if (!line) return base;
  const bi = timeOf(line);
  const cells = line.boards[bi].cells;
  const side = line.boards[bi].side;
  scanKings(cells);
  hashCells(cells, side);
  const stat = side === 'r' ? evalFor(cells, 'r') : -evalFor(cells, 'b');
  const q = qsearch(cells, side, -Infinity, Infinity, 4, 0);
  const qr = side === 'r' ? q : -q;
  if (sAbort) return base;
  return base + (qr - stat);                    // 把「清算前后差」贴到整盘平均分上
}

/* minimax（红方视角），层数按「手数」算 —— 穿越后开新线、交棒都各算一手 */
function wSearch(state, depth, alpha, beta, ply) {
  sNodes++;
  if (outOfTime()) return wEval(state);
  if (state.over) return state.over.winner === 'r' ? PVAL.K - ply : -PVAL.K + ply;

  const line = wLine(state, state.activeId);
  if (!line) return wEval(state);
  const bi = timeOf(line);
  const side = line.boards[bi].side;
  const moves = wGenAll(state);
  if (!moves.length) {                          // 该走的一方无棋可走 = 输
    return side === 'r' ? -PVAL.K + ply : PVAL.K - ply;
  }
  if (depth <= 0) return wLeaf(state);

  const maxing = side === 'r';
  let best = maxing ? -Infinity : Infinity;
  for (let i = 0; i < moves.length; i++) {
    const ch = wApply(state, moves[i].from, moves[i].mv);
    if (!ch) continue;
    const sc = wSearch(ch, depth - 1, alpha, beta, ply + 1);
    if (sAbort) return best === (maxing ? -Infinity : Infinity) ? wEval(state) : best;
    if (maxing) {
      if (sc > best) best = sc;
      if (best > alpha) alpha = best;
    } else {
      if (sc < best) best = sc;
      if (best < beta) beta = best;
    }
    if (alpha >= beta) break;
  }
  return best;
}

/* 根节点：迭代加深，返回最佳着法 */
function aiPickWorld(lvl, o) {
  const t0 = Date.now();
  sNodes = 0; sAbort = false;
  sDeadline = t0 + lvl.budget;

  const st0 = wNormalize({
    tl: G.tl, seq: { r: G.seq.r, b: G.seq.b }, idc: G.idc,
    activeId: G.activeId, lastMover: G.lastMover, over: G.over
  });
  const roots = wGenAll(st0);
  if (!roots.length) return null;
  const maxing = curSide() === 'r';

  let best = roots[0], bestSc = maxing ? -Infinity : Infinity, doneDepth = 0;
  for (let d = 1; d <= lvl.world; d++) {
    let roundBest = null, roundCmp = maxing ? -Infinity : Infinity, cut = false;
    for (const r of roots) {
      if (sAbort || Date.now() > sDeadline) { cut = true; break; }
      const ch = wApply(st0, r.from, r.mv);
      if (!ch) continue;
      /* 根层也收窄窗口：同样时间能多搜一层（穿越着法照旧给全窗口，
         因为它会改变「哪条线能动」，窗口收窄容易估歪） */
      const sc = wSearch(ch, d - 1,
        r.mv.kind === 'spatial' && maxing ? roundCmp : -Infinity,
        r.mv.kind === 'spatial' && !maxing ? roundCmp : Infinity, 1);
      if (sAbort) { cut = true; break; }
      r.sc = sc;
      /* 分数一样时别乱开线（开线要还一先）：只用来比大小，不进评分 */
      const cmp = sc + (r.mv.kind !== 'spatial' ? (maxing ? -25 : 25) : 0);
      if (maxing ? cmp > roundCmp : cmp < roundCmp) { roundCmp = cmp; roundBest = r; }
    }
    if (cut) break;
    if (roundBest) { best = roundBest; bestSc = roundCmp; doneDepth = d; }
    roots.sort((a, b) => {
      const av = a.sc === undefined ? (maxing ? -Infinity : Infinity) : a.sc;
      const bv = b.sc === undefined ? (maxing ? -Infinity : Infinity) : b.sc;
      return maxing ? bv - av : av - bv;
    });
    if (Date.now() > sDeadline) break;
  }

  G.aiInfo = {
    level: o.level || 'master', depth: doneDepth, nodes: sNodes,
    ms: Date.now() - t0, score: Math.round(bestSc), world: true
  };
  return best;
}

/* 单棋盘（局部）搜索：战术主力，只看「当前线现在」这一张。
   opts: { level, soft }   返回 { best:{from,mv}, roots:[{c,sc}] }                  */
function aiPickLocal(lvl, o) {
  const tl = curTl();
  const bi = timeOf(tl);
  const side = tl.boards[bi].side;
  const foe = opp(side);
  const all = genAll(tl, bi);
  if (!all.length) return null;

  const nowCells = tl.boards[bi].cells;

  /* ---- 候选：模拟出「走完之后该看的棋盘」，按「子力 + 位置分」粗排 ----
     穿越得单独看：它改变的不是"现在"这张棋盘，而是在过去某张棋盘上凭空多出一颗子。
     值得考虑的四种情况：① 过去那个位置上正有敌子（穿回去吃）
       ② 穿回去正好将着对方的军  ③ 落下来就能白吃大子  ④ 这颗子在本线正挨打（穿走＝溜掉） */
  const underFire = (fx, fy) => attackedFast(nowCells, fx, fy, foe);
  const cands = [];
  for (const c of all) {
    const kind = c.mv.kind;
    const p0 = nowCells[idx(c.from.x, c.from.y)];
    let worth = 0;
    if (kind === 'temporal') {
      if (!lvl.travel) continue;
      const tg = tl.boards[c.mv.tDest].cells[idx(c.mv.x, c.mv.y)];
      if (!tg || tg.s !== foe || PVAL[tg.k] < (lvl.travelMin === undefined ? 300 : lvl.travelMin)) continue;
    }
    if ((kind === 'chrono' || kind === 'lane') && !lvl.travel) continue;
    const sim = simulateMove(tl, bi, c.from, c.mv);
    let s = (side === 'r' ? 1 : -1) * evalCells(sim.cells);   // 含位置分，开局才看得出「出子」
    if (kind !== 'spatial') s -= Math.max(10, -TUNE.travelConst - Math.min(worth * 0.4, 100));  // 让一先的代价
    cands.push({ c, sim, s, worth });
  }
  if (!cands.length) cands.push({ c: all[0], sim: simulateMove(tl, bi, all[0].from, all[0].mv), s: 0, worth: 0 });

  /* ---- 简单：纯子力 + 大噪声，会看漏、会白送 ---- */
  if (lvl.depth === 0) {
    for (const x of cands) x.final = x.s + (Math.random() - 0.4) * lvl.noise;
    cands.sort((a, b) => b.final - a.final);
    G.aiInfo = { level: (o && o.level) || 'easy', depth: 0, nodes: 0, ms: 0 };
    return { best: cands[0].c, roots: cands };
  }

  cands.sort((a, b) => b.s - a.s);

  /* ---- 普通 / 困难 / 大师：迭代加深 + alpha-beta（含 TT / PVS / LMR） ---- */
  const t0 = Date.now();
  sNodes = 0; sAbort = false;
  resetOrder(lvl.quiesce);
  sDeadline = t0 + lvl.budget;

  let best = cands[0].c, bestSc = 0, doneDepth = 0;
  const rootLimit = o.rootLimit || lvl.rootLimit || 24;
  const roots = cands.slice(0, rootLimit);
  for (const x of cands) if (x.c.mv.cap && roots.indexOf(x) < 0) roots.push(x);

  for (let d = 1; d <= lvl.depth; d++) {
    let cut = false, roundBest = null, roundBestSc = -Infinity;
    /* 前 3 层全量筛一遍；之后只对排名靠前的候选加深 —— 后面那些在第 3 层
       就已经明显落后，再喂给深搜纯属浪费时间。同样的预算能多搜两三层。 */
    const active = (d >= 4 && roots.length > 28) ? roots.slice(0, 28) : roots;
    for (const x of active) {
      if (sAbort || Date.now() > sDeadline) { cut = true; break; }
      const mv = x.c.mv;
      /* 根节点也传 alpha：比当前最好还差的分支直接剪掉，同样的时间能多想一层。
         子节点窗口 = (−∞, −当前最好)：β = −roundBestSc。
         但「一条线变两条」的穿越要搜两张棋盘再取平均，窗口收窄会让平均值失真，
         所以穿越着法一律用全窗口。 */
      const hi = roundBestSc === -Infinity ? Infinity : -roundBestSc;
      const hiW = mv.kind === 'spatial' ? hi : Infinity;
      let sc;
      if (mv.kind === 'temporal') {
        /* 一条线变两条：分支那张棋盘 + 本线抽走棋子后的棋盘，各搜一次取平均 */
        const parent = cloneCells(nowCells);
        parent[idx(x.c.from.x, x.c.from.y)] = null;
        const branch = cloneCells(x.sim.cells);
        hashCells(branch, foe);
        const bv = -negamax(branch, foe, d - 1, -Infinity, hiW, lvl.quiesce, 0);
        if (sAbort) { cut = true; break; }
        hashCells(parent, foe);
        const pv = -negamax(parent, foe, d - 1, -Infinity, hiW, lvl.quiesce, 0);
        if (sAbort) { cut = true; break; }
        sc = (bv + pv) * 0.5 - 60;
      } else if (mv.kind === 'chrono' || mv.kind === 'lane') {
        /* 棋子从本线消失、在别处活着，落点吃到的照算 */
        const cells = cloneCells(x.sim.cells);
        hashCells(cells, foe);
        const v = -negamax(cells, foe, d - 1, -Infinity, hiW, lvl.quiesce, 0);
        if (sAbort) { cut = true; break; }
        sc = v + x.sim.gain - 70;
      } else {
        const cells = cloneCells(x.sim.cells);
        hashCells(cells, foe);
        sc = -negamax(cells, foe, d - 1, -Infinity, hi, lvl.quiesce, 0);
        if (sAbort) { cut = true; break; }
      }
      x.sc = sc;
      if (sc > roundBestSc) { roundBestSc = sc; roundBest = x; }
    }
    if (cut) break;                                   // 超时：沿用上一轮的结果
    if (roundBest) { best = roundBest.c; bestSc = roundBestSc; doneDepth = d; }
    /* 本轮排序结果留作下一轮的搜索顺序，剪枝效率更高 */
    roots.sort((a, b) => (b.sc === undefined ? -Infinity : b.sc) - (a.sc === undefined ? -Infinity : a.sc));
    if (Date.now() > sDeadline) break;
  }

  G.aiInfo = { level: (o && o.level) || 'hard', depth: doneDepth, nodes: sNodes, ms: Date.now() - t0, score: Math.round(bestSc) };
  return { best, roots, cands };
}

/* 走完之后，「该走的那一方」能不能靠穿越/跨世界吃掉什么大东西。
   —— 这是单棋盘深搜的根本盲区：它假设双方都只在当前这张棋盘上走，
      对手穿回过去、跨到隔壁世界线吃掉我的车（甚至将），它完全看不见。
   返回最大的一份战果（PVAL 值，含将）。成本很小：一次全盘着法生成。 */
function travelThreat(state) {
  const line = wLine(state, state.activeId);
  if (!line) return 0;
  const bi = timeOf(line);
  const cells = line.boards[bi].cells;
  const side = line.boards[bi].side;
  let worst = 0;
  for (let i = 0; i < 90; i++) {
    const p = cells[i];
    if (!p || p.s !== side) continue;
    const x = i % COLS, y = (i / COLS) | 0;
    for (const m of genMoves(line, bi, x, y, state.tl)) {
      if (m.kind === 'spatial') continue;
      let v = 0;
      if (m.kind === 'chrono' || m.kind === 'lane') {
        if (m.target) v = PVAL[m.target.k];
      } else if (m.kind === 'temporal' && m.cap) {
        const q = line.boards[m.tDest].cells[idx(m.x, m.y)];
        v = q ? PVAL[q.k] : 0;
      }
      if (v > worst) worst = v;
    }
  }
  return worst;
}

/* 在局部深搜的前几名里，挑「走完之后被穿越偷袭损失最小」的那一手 */
function aiPickSafe(st0, loc) {
  if (!TUNE.safeOn) return null;
  const roots = (loc.roots || []).filter(x => x.sc !== undefined)
    .slice().sort((a, b) => b.sc - a.sc).slice(0, 8);
  if (!roots.length) return null;
  const maxing = curSide() === 'r';
  const adj = new Map();
  let best = null, bestAdj = 0, bestSc = 0;
  for (const r of roots) {
    const ch = wApply(st0, r.c.from, r.c.mv);
    if (!ch) continue;
    const th = travelThreat(ch);
    const a = r.sc - th * TUNE.safeThreatK;     // 被穿吃的风险按可调比例计入
    adj.set(r.c, a);
    if (!best || (maxing ? a > bestAdj : a < bestAdj)) { best = r.c; bestAdj = a; bestSc = r.sc; }
  }
  if (!best) return null;
  if (G.aiInfo) G.aiInfo.threat = Math.round(bestSc - bestAdj);
  /* 局部深搜自己选的那一手如果被偷袭得更惨，就换掉它 */
  const bAdj = adj.get(loc.best);
  if (bAdj === undefined) return null;
  const gap = maxing ? bestAdj - bAdj : bAdj - bestAdj;
  return gap > TUNE.safeGap ? best : null;
}

/* ------------------------- 电脑选一步棋 -------------------------------
   opts: { level: 'easy'|'normal'|'hard'|'master', soft: bool }
   返回 {from:{x,y}, mv} 或 null

   带时间线视野的档位走三步：
     ① 单棋盘深搜（战术主力，4～5 层 + 静止搜索）先把候选排好序
     ② 整盘威胁扫描：前几名里谁「走完之后不容易被穿越偷袭」
     ③ 整盘裁决：穿越着法值不值得走（和最好的普通着法比，要高出 200 分才穿）
   —— 为什么不让世界搜索一个人干：它一层要展开 40～60 个分支、每层都要重算
   「哪条线能动」，深度 3 就吃掉 1 秒，战术深度远不如单棋盘深搜。
   但单棋盘深搜看不见「对手穿回过去吃我的车」「我穿过去之后对手在另一条线怎么应」，
   这两件事交给整盘搜索补。两者各管一段，才是这盘棋真正的强法。         */
function aiPick(opts) {
  const o = opts || {};
  const lvl = LEVELS[o.level] || LEVELS.normal;
  if (!curTl() || G.over) return null;

  if (!lvl.world) return aiPickLocal(lvl, o).best;

  const t0 = Date.now();
  const loc = aiPickLocal({
    name: lvl.name, depth: lvl.depth, quiesce: lvl.quiesce, noise: 0,
    travel: true, rootLimit: lvl.rootLimit, budget: lvl.budget, world: 0,
    travelMin: lvl.travelMin
  }, o);
  if (!loc.best) return null;

  const st0 = wNormalize({
    tl: G.tl, seq: { r: G.seq.r, b: G.seq.b }, idc: G.idc,
    activeId: G.activeId, lastMover: G.lastMover, over: G.over
  });

  /* 大师档：整盘 MCTS 只裁决「该不该穿越」。
     普通着法一律交回 ① 的 α-β 首选，排序完全不动 —— 按权重融合会把战术
     好棋带偏（实测 8 局 250ms 从 3胜0负5和 掉到 0胜1负7和）。
     MCTS 在整盘状态树上模拟（会分叉、穿越、交棒、冻结），只在「模拟里
     最好的穿越明显好过最好的普通着法」时返回那一手；否则走 ② 偷袭规避
     后交回 loc.best。关掉 lvl.mcts 即回到旧的「①+②+③ 手工裁决」三步法。 */
  if (lvl.mcts) {
    const m = aiPickMCTS(lvl, o, loc, st0);   // 只在「明显该穿」时返回穿越着法
    if (m) {
      if (G.aiInfo) { G.aiInfo.localMs = G.aiInfo.ms; G.aiInfo.ms = Date.now() - t0; }
      return m;
    }
    if (G.aiInfo) { G.aiInfo.localMs = G.aiInfo.ms; }
    const safe = aiPickSafe(st0, loc);        // ② 躲开穿越偷袭（普通着法的战术保护保留）
    if (safe) {
      if (G.aiInfo) G.aiInfo.ms = Date.now() - t0;
      return safe;
    }
    if (G.aiInfo) G.aiInfo.ms = Date.now() - t0;
    return loc.best;                          // ① α-β 首选，排序不变
  }

  const refined = aiPickRefine(lvl, o, loc, st0);   // ③ 该不该穿
  if (G.aiInfo) { G.aiInfo.localMs = G.aiInfo.ms; }
  if (!refined) {
    const safe = aiPickSafe(st0, loc);              // ② 躲开穿越偷袭
    if (safe) {
      if (G.aiInfo) G.aiInfo.ms = Date.now() - t0;
      return safe;
    }
    if (G.aiInfo) G.aiInfo.ms = Date.now() - t0;
    return loc.best;
  }
  if (G.aiInfo) G.aiInfo.ms = Date.now() - t0;
  return refined;
}

/* 整盘裁决：只裁决「要不要穿越」。
   —— 空间着法完全听战术深搜（4～5 层 + 静止搜索），世界搜索不插手：
      它一层才看到 2～3 手，拿去比较深搜的结论只会把好棋带偏（实测 0 胜 2 负 8 平）。
      它该管的正是深搜管不了的那件事：穿不穿、穿到哪、
      穿过去之后对手被迫在哪条线上怎么应 —— 这些只有把整盘当局面来算才看得见。
   规则：世界评估下，最好的穿越着法要比「局部深搜的最佳着法」高出 80 分才真的穿。
   ------------------------------------------------------------------------ */
function aiPickRefine(lvl, o, loc, st0) {
  if (!TUNE.refineOn) return null;            // 消融开关：关掉 = 完全不改动战术首选
  const t0 = Date.now();
  sNodes = 0; sAbort = false;
  sDeadline = t0 + Math.max(150, lvl.travelBudget || Math.round(lvl.budget * 0.45));
  const all = wGenAll(st0);
  const sig = (from, m) => [m.kind, from.x, from.y, m.x, m.y, m.tDest, m.t, m.tlId].join('|');
  const trav = all.filter(c => c.mv.kind !== 'spatial');
  if (!trav.length || !loc.best) return null;         // 没有穿越可选 → 交给战术深搜

  const maxing = curSide() === 'r';
  const better = (a, b) => (maxing ? a > b : a < b);  // 红方要高分、黑方要低分

  /* 参照：局部深搜里最好的**普通着法**。
     不能拿局部深搜自己选的那一手当参照 —— 它对穿越的估值是个常数拍脑袋
     （「让一先 -110」），拿穿越给自己当参照等于没参照。 */
  const spTop = (loc.roots || []).filter(x => x.sc !== undefined && x.c.mv.kind === 'spatial')
    .slice().sort((a, b) => b.sc - a.sc)[0];
  if (!spTop) return null;                            // 这一步只有穿越可走，交给战术深搜
  const spCand = all.find(c => sig(c.from, c.mv) === sig(spTop.c.from, spTop.c.mv));
  if (!spCand) return null;
  const spCh = wApply(st0, spCand.from, spCand.mv);
  if (!spCh) return null;

  let bestC = null, bestSc = 0, bestRef = 0, doneDepth = 0;
  for (let d = 1; d <= lvl.world; d++) {
    if (sAbort || Date.now() > sDeadline) break;
    /* 参照和候选在同一深度、同一批次里量：不同深度的分数不能直接比 */
    const spSc = wSearch(spCh, d - 1, -Infinity, Infinity, 1);
    if (sAbort) break;
    let rBest = null, rSc = maxing ? -Infinity : Infinity, cut = false;
    const list = d === 1 ? trav : trav.slice(0, 10);   // 第一轮全过，之后只加深前 10
    for (const c of list) {
      if (sAbort || Date.now() > sDeadline) { cut = true; break; }
      const ch = wApply(st0, c.from, c.mv);
      if (!ch) continue;
      const sc = wSearch(ch, d - 1, -Infinity, Infinity, 1);
      if (sAbort) { cut = true; break; }
      c.sc = sc;
      if (better(sc, rSc)) { rSc = sc; rBest = c; }
    }
    if (cut) break;
    if (rBest) { bestC = rBest; bestSc = rSc; bestRef = spSc; doneDepth = d; }
    /* 只看一层就发现「穿越比普通着法差了 100 分以上」——没必要再往下算，
       省下的半秒留给下一手（这一步的裁决结论不会翻盘） */
    if (d === 1 && TUNE.earlyReject && !lvl.noEarlyReject) {
      const g1 = maxing ? rSc - spSc : spSc - rSc;
      if (g1 < -100) break;
    }
    trav.sort((a, b) => {
      const av = a.sc === undefined ? (maxing ? -Infinity : Infinity) : a.sc;
      const bv = b.sc === undefined ? (maxing ? -Infinity : Infinity) : b.sc;
      return maxing ? bv - av : av - bv;
    });
    if (Date.now() > sDeadline) break;
  }
  if (G.aiInfo) {
    G.aiInfo.travelChecked = trav.length;
    G.aiInfo.travelDepth = doneDepth;
    G.aiInfo.travelMs = Date.now() - t0;
  }
  if (!bestC) return null;

  /* 算过了就如实记下来（哪怕最后决定不穿），界面据此显示「整盘 N 层」 */
  const gap = maxing ? bestSc - bestRef : bestRef - bestSc;
  if (G.aiInfo) {
    G.aiInfo.world = true;
    G.aiInfo.worldDepth = doneDepth;
    G.aiInfo.travelGap = Math.round(gap);
  }
  /* 穿越要「明显」比最好的普通着法更好才走：开一条新线等于把本线的子搬走、
     还要还一先，收益不明确就别动。不够就退回普通着法（哪怕局部深搜偏爱穿越） */
  if (gap < (lvl.travelGap === undefined ? TUNE.refineMargin : lvl.travelGap)) return null;
  return bestC;
}

/* ============================================================================
   整盘 MCTS —— 让 AI 自己从规则里学会「一条时间线值多少」
   ----------------------------------------------------------------------------
   这是「在现成象棋技术基础上改一个」的落地方式。先说清楚什么不能搬：
     Pikafish / Stockfish 这一脉的位棋盘、Zobrist、NNUE 输入，全部绑死在
     「单张 9×10 棋盘」上，没有时间线 / 世界线这两个维度。让 NNUE 懂 5D
     等于重新设计网络输入 + 百万局自对弈重训，不现实。
   而开源的 5D 引擎（ftxi 5dchess_engine 的 MCTS、SuZero 的 PUCT）走的都是
     另一条路：不靠手工估分，靠**在整盘状态上反复模拟**，用模拟结果打分。
   本项目刚好已经备齐 MCTS 需要的三件套（全是纯函数、完全不碰 G）：
     wNormalize 整盘状态 / wApply 走一手得新整盘状态 / wGenAll 整盘合法着法
   所以这里只长一棵树，规则一行不改；分叉、穿越、交棒、冻结的代价由 wApply
   真实执行出来，不需要人去拍脑袋写「开一条线扣几分」。

   与旧的整盘 minimax(wSearch) 的三点差别：
     · wSearch 固定深度 + 手工 wEval，一层展开 40~60 分支，深度 3 就吃掉 1 秒
     · MCTS 用 PUCT 把预算集中到「有希望的分支」，能自然算出「开新线要还一先」
       和「穿回去之后对手被迫在哪条线应」
     · 叶子只做一次轻量整盘评估并压到 ±1，不做随机 rollout：象棋随机走子
       几乎全是噪声，5D 又会让时间线数量爆炸，性价比太低
   战术主力仍是单棋盘 α-β 深搜：它的分数做根节点先验；
   MCTS 的结果只用来裁决「该不该穿越」，不改写普通着法的排序。
   ========================================================================== */
const MCTS_SCALE = 600;         // wEval 原始分 → ±1 的压缩尺度
const MCTS_HARD_SIMS = 20000;   // Date.now 被虚拟时间冻住时的硬保险

function mctsSide(state) {
  const line = wLine(state, state.activeId);
  return line ? line.boards[timeOf(line)].side : null;
}
/* 叶子价值统一用红方视角、±1；终局给确定值 */
function mctsValue(state) {
  if (state.over) return state.over.winner === 'r' ? 1 : -1;
  const raw = wEval(state);
  if (!Number.isFinite(raw)) return 0;          // 绝不把 NaN 放进回溯，否则 PUCT 全线失效
  return Math.tanh(raw / MCTS_SCALE);
}
function mctsSig(from, mv) {
  return [mv.kind, from.x, from.y, mv.x, mv.y, mv.tDest, mv.t, mv.tlId].join('|');
}
function mctsNode(state, parent, prior, rootIdx) {
  return { state, parent, prior, rootIdx, N: 0, W: 0, children: [], untried: null };
}
/* 子节点候选：整盘着法已按吃子价值粗排，截断后给指数衰减先验。
   顺带用 length===0 判定「该方无棋可走」，省掉一次额外的 wGenAll。 */
function mctsUntried(state, K) {
  let ms = wGenAll(state);
  if (ms.length > K) ms = ms.slice(0, K);
  return ms.map((m, i) => ({ from: m.from, mv: m.mv, prior: Math.exp(-i / Math.max(3, K * 0.6)) }));
}

/* 根节点：α-β 深搜的前几名 + 全部穿越着法。
   只返回「明显值得走的穿越着法」；null = 不穿，交回 α-β 首选（普通排序不变）。 */
function aiPickMCTS(lvl, o, loc, st0) {
  const t0 = Date.now();
  /* 预算按主预算的比例算：duel 把两边 LEVELS.master.budget 对齐时，
     这里也自动对齐（基线的整盘裁决同样占主预算的 0.4），保证公平比较。 */
  const budget = Math.round((lvl.budget || 1800) * (lvl.mctsRatio === undefined ? 0.4 : lvl.mctsRatio));
  const deadline = t0 + budget;
  const cp = lvl.mctsCp || 1.1;
  const K = lvl.mctsK || 12;
  const maxPly = lvl.mctsPly || 10;
  const rootN = lvl.mctsRoots || 14;
  /* 不再按权重融合普通着法：MCTS 只回答「该不该穿越」。 */
  const margin = lvl.mctsTravelMargin === undefined ? 0.06 : lvl.mctsTravelMargin;
  const maxing = curSide() === 'r';

  const ranked = (loc.roots || []).filter(x => x.sc !== undefined)
    .slice().sort((a, b) => b.sc - a.sc).slice(0, rootN);
  const cands = [], seen = new Set();
  for (const x of ranked) {
    cands.push({ c: x.c, sc: x.sc });
    seen.add(mctsSig(x.c.from, x.c.mv));
  }
  /* 穿越着法必须全部进树 —— 否则 AI 永远看不见「穿回去之后会发生什么」 */
  for (const c of wGenAll(st0)) {
    if (c.mv.kind === 'spatial') continue;
    const s = mctsSig(c.from, c.mv);
    if (seen.has(s)) continue;
    seen.add(s);
    cands.push({ c, sc: null });
    if (cands.length >= rootN * 2) break;
  }
  if (!cands.length) return null;

  /* 先验：α-β 分数（走子方视角）做 softmax；没被深搜算过的穿越给中位先验。
     温度必须跟着分数尺度走 —— α-β 用的是子力分（动辄几千），写死 T=260
     会让 softmax 退化成 argmax（只有最佳着法 prior≈1，其余≈0），
     PUCT 于是永远只搜那一个分支，整盘探索等于没做。 */
  const scores = cands.map(c => c.sc);
  const valid = scores.filter(v => v !== null);
  const vHi0 = valid.length ? Math.max(...valid) : 0;
  const vLo0 = valid.length ? Math.min(...valid) : 0;
  const T = Math.max(120, (vHi0 - vLo0) / 2, Math.abs(vHi0) * 0.35);
  const mx = vHi0;
  let es = scores.map(v => v === null ? 0 : Math.exp((v - mx) / T));
  const sumE = es.reduce((a, b) => a + b, 0);
  const med = sumE ? sumE / Math.max(1, valid.length) : 1;
  es = es.map((v, i) => scores[i] === null ? med * 0.8 : v);
  const norm = es.reduce((a, b) => a + b, 0) || 1;
  const priors = es.map(v => v / norm);

  const root = mctsNode(st0, null, 0, undefined);
  root.N = 1;
  root.untried = cands.map((c, i) => ({ from: c.c.from, mv: c.c.mv, prior: priors[i], rootIdx: i }));
  const visits = new Int32Array(cands.length);
  const values = new Float64Array(cands.length);

  /* 渐进扩展（progressive widening）：访问次数越多，才允许展开越多子着法。
     否则「还有未展开着法」会让每次模拟都新建一个节点、从不沿已有子节点下探，
     Q 就退化成单次采样 —— 树铺得再大也没有统计意义。 */
  const PW_C = lvl.mctsPwC || 1.5, PW_A = lvl.mctsPwA || 0.6;
  let sims = 0, maxPlySeen = 0, treeNodes = 0, expands = 0;
  while (sims < MCTS_HARD_SIMS) {
    if ((sims & 7) === 0 && Date.now() > deadline) break;
    sims++;

    /* ---- Selection + Expansion：沿 PUCT 下探，或在允许时展开一个新子着法 ---- */
    let node = root, ply = 0, leaf = null;
    while (!node.state.over && ply < maxPly) {
      if (node.untried === null) node.untried = mctsUntried(node.state, K);
      const allowed = Math.max(1, Math.ceil(PW_C * Math.pow(node.N + 1, PW_A)));
      if (node.children.length < allowed && node.untried.length) {
        let made = null;
        while (node.untried.length && !made) {
          const a = node.untried.shift();
          const cs = wApply(node.state, a.from, a.mv);
          if (!cs) continue;                     // 模拟态里该线已不存在，换下一个
          made = mctsNode(cs, node, a.prior, a.rootIdx);
          node.children.push(made);
          treeNodes++; expands++;
        }
        if (made) { leaf = made; ply++; break; }
      }
      if (!node.children.length) break;          // 该方无棋可走
      /* 全展开到允许上限 → 在已有子节点里按 PUCT 选一个继续下探 */
      const side = mctsSide(node.state);
      const sgn = side === 'r' ? 1 : -1;
      const sq = Math.sqrt(node.N);
      let best = null, bestU = -Infinity;
      for (const ch of node.children) {
        const q = ch.N ? ch.W / ch.N : 0;
        const u = sgn * (Number.isFinite(q) ? q : 0) +
          cp * (Number.isFinite(ch.prior) ? ch.prior : 0) * sq / (1 + ch.N);
        if (Number.isFinite(u) && u > bestU) { bestU = u; best = ch; }
      }
      if (!best) break;
      node = best; ply++;
    }
    if (!leaf) leaf = node;
    if (ply > maxPlySeen) maxPlySeen = ply;

    /* ---- Evaluation：叶子一次轻量整盘评估；终局 / 无棋可走给确定值 ---- */
    let v = mctsValue(leaf.state);
    if (!leaf.state.over && leaf.untried !== null &&
        !leaf.untried.length && !leaf.children.length) {
      v = mctsSide(leaf.state) === 'r' ? -1 : 1;   // 该方无棋可走 = 负
    }

    /* ---- Backprop：红方视角，不取负；各层 PUCT 选择时自行换算 ---- */
    for (let n = leaf; n; n = n.parent) {
      n.N++; n.W += v;
      if (n.rootIdx !== undefined) { visits[n.rootIdx]++; values[n.rootIdx] += v; }
    }
  }

  /* ---- 只裁决「该不该穿越」，不碰普通着法的排序 ----
     实测教训：把 MCTS 的 Q 与 α-β 分数按权重融合后，整盘评估的噪声会改写
     战术首选 —— 8 局 / 250ms 对上一代基线从 3胜0负5和 掉到 0胜1负7和，
     把权重降到 0.15 更差（0胜2负6和）。所以现在 MCTS 只回答一个问题：
     「模拟里最好的穿越，是否明显好过模拟里最好的普通着法？」
     普通着法一律交回 α-β 首选（loc.best），候选排序完全不变。 */
  const MIN_VISITS = 8;             // 访问太少的 Q 不可靠，不参与裁决
  let travelBest = null, travelQ = -Infinity, spatialQ = -Infinity;
  let qLo = Infinity, qHi = -Infinity, bestQ = 0;
  let travCount = 0;
  for (let i = 0; i < cands.length; i++) {
    const N = visits[i];
    const q = N ? (values[i] / N) * (maxing ? 1 : -1) : 0;
    if (q < qLo) qLo = q;
    if (q > qHi) qHi = q;
    if (q > bestQ) bestQ = q;
    if (N < MIN_VISITS) continue;
    if (cands[i].c.mv.kind !== 'spatial') {
      travCount++;
      if (q > travelQ) { travelQ = q; travelBest = cands[i].c; }
    } else if (q > spatialQ) spatialQ = q;
  }
  const decided = !!(travelBest && spatialQ > -Infinity && travelQ - spatialQ > margin);
  /* 旧界面/测试读的「整盘」字段：MCTS 同为整盘搜索，用真实统计填，
     不是伪造。worldDepth = 模拟链实际到达的最深层数。 */
  const gap = (travelQ > -Infinity && spatialQ > -Infinity)
    ? Math.round((travelQ - spatialQ) * MCTS_SCALE) : 0;
  if (G.aiInfo) {
    G.aiInfo.mcts = true;
    G.aiInfo.mctsSims = sims;
    G.aiInfo.mctsMs = Date.now() - t0;
    G.aiInfo.mctsNodes = treeNodes;
    G.aiInfo.mctsExpands = expands;
    G.aiInfo.mctsRoots = cands.length;
    G.aiInfo.mctsVisitTop = Math.max(...visits);
    G.aiInfo.mctsVisitMin = Math.min(...visits);
    G.aiInfo.mctsRootOver = !!root.state.over;
    G.aiInfo.mctsW = 0;                      // 已停用融合，保留字段供 UI 读取
    G.aiInfo.mctsScore = bestQ;
    G.aiInfo.mctsQSpread = qHi > qLo ? Math.round((qHi - qLo) * 1000) / 1000 : 0;
    G.aiInfo.mctsChanged = decided;         // 是否用穿越覆盖了 α-β 首选
    G.aiInfo.world = true;
    G.aiInfo.worldDepth = maxPlySeen;
    G.aiInfo.travelChecked = travCount;
    G.aiInfo.travelDepth = maxPlySeen;
    G.aiInfo.travelGap = gap;
  }
  return decided ? travelBest : null;
}

/* ---------------------------- 导出 ------------------------------------- */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    COLS, ROWS, KN, SIDE_NAME, G, idx, inB, opp, inPalace, sqName,
    newCells, cloneCells, movesFor, legalOnBoard, inCheck, attackedBy, findKing,
    newGame, refresh, curTl, curBi, curSide, curCells, lanesTopDown, tlById,
    timeOf, laneName, genMoves, select, clearSel, doMove, undo, inCheckNow,
    replayInfo, replayEnter, replayExit, replayGoto,
    applyToCells, checkNoMoves,
    materialOf, bestCaptureGain, simulateMove, genAll, aiPick, PVAL, LEVELS,
    TUNE, setTune, getTune,
    inCheckFast, attackedFast, evalCells, qsearch,
    worldActive, wNormalize, wApply, wGenAll, wEval, wSearch, wLeaf, aiPickWorld,
    mctsValue, mctsUntried, aiPickMCTS
  };
}
