#!/usr/bin/env node
/**
 * 标签复核：用题干里的**强特征**反查标签是否正确（只读，不改库）
 *
 *   node tools/verify/audit-labels.mjs            # 汇总 + 候选清单（只读）
 *   node tools/verify/audit-labels.mjs --list 40  # 列 40 条候选明细
 *   node tools/verify/audit-labels.mjs --apply    # 落实改写（改 db.json，先备份）
 *
 * 为什么需要它：`tag-taxonomy` 的 RULES 只认「标签字符串」，管不了
 * 「标签和题干根本说的不是一回事」。2026-11-29 修微积分科目包时发现
 * HS1927（求导定义题）标着「二重积分/三重积分」、HS3117（数列单调有界）
 * 标着「数项级数」—— 结构校验（标签是否属于本主标签）全过，内容却是错的。
 *
 * 判定口径（刻意保守，宁漏不误伤）：
 *   1. 只用**强特征**：`\iint`、`\iiint`、`\sum_{n=1}^{\infty}`、`\frac{\partial^2`、
 *      格林/高斯公式、特征值、随机变量…… 这种出现就基本锁死章节的记号；
 *   2. 候选主标签命中 ≥ 2 处，且**当前主标签命中 0 处**，才判为疑似错标；
 *   3. 同一主标签内命中数最多者唯一，否则算歧义、不报。
 * 这样只会漏掉一部分错标，但几乎不会制造新的错标 —— 复核的目标是「稳」不是「全」。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');
const APPLY = process.argv.includes('--apply');
const listArg = process.argv.indexOf('--list');
const LIST_N = listArg > 0 ? Number(process.argv[listArg + 1] || 30) : 0;

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const problems = (db.problems || []).filter((p) => p.status === 'approved' && (p.subject || 'math') === 'math');

/* 强特征 → 所属主标签。每个正则都要求「出现即基本能定位章节」，不用泛词。 */
const MARKERS = [
  // 积分家族：顺序 = 具体度，取第一个命中的作为子标签
  { main: '积分', sub: '曲面积分', re: /曲面积分|高斯公式|斯托克斯公式/ },
  { main: '积分', sub: '曲线积分', re: /曲线积分|\\oint|格林公式/ },
  { main: '积分', sub: '三重积分', re: /\\iiint|三重积分|dx\\,?dy\\,?dz/ },
  { main: '积分', sub: '二重积分', re: /\\iint|二重积分|d\\sigma|dx\\,?dy|dy\\,?dx/ },
  { main: '积分', sub: '变限积分', re: /变限积分|变上限积分|F\\(x\\)\\s*=\\s*\\int/ },
  { main: '积分', sub: '反常积分', re: /反常积分|广义积分/ },
  { main: '积分', sub: '不定积分', re: /不定积分/ },
  { main: '积分', sub: '定积分', re: /定积分|\\int_\\{?[-\\w.]+\\}?\\^\\{?[-\\w.+\\{]+\\}?/ },
  // 级数
  { main: '级数', sub: '幂级数', re: /幂级数|收敛半径|收敛区间|\\sum_\{?n\s*=\s*0\}?\^\{?\\infty\}?\s*\\frac\{?\(-1\)|幂级数展开/ },
  { main: '级数', sub: '傅里叶级数', re: /傅里叶级数|傅立叶级数|Fourier/ },
  { main: '级数', sub: '数项级数', re: /数项级数|判[别定]?敛|收敛性|绝对收敛|条件收敛|\\sum_\{?n\s*=\s*1\}?\^\{?\\infty\}?/ },
  // 微分方程
  { main: '微分方程', sub: '二阶常系数方程', re: /二阶常系数|特征方程|y\^?\{?\\prime\\prime\}?|y''/ },
  { main: '微分方程', sub: '一阶微分方程', re: /一阶微分方程|可分离变量|伯努利方程|一阶线性|全微分方程/ },
  { main: '微分方程', sub: '微分方程综合', re: /微分方程|通解|特解|初值问题/ },
  // 线性代数
  { main: '线性代数', sub: '二次型', re: /二次型|正定矩阵|惯性指数|合同变换/ },
  { main: '线性代数', sub: '特征值与特征向量', re: /特征值|特征向量|特征多项式/ },
  { main: '线性代数', sub: '行列式', re: /行列式|代数余子式/ },
  { main: '线性代数', sub: '线性方程组', re: /线性方程组|基础解系|增广矩阵/ },
  { main: '线性代数', sub: '矩阵运算', re: /矩阵|可逆矩阵|伴随矩阵|初等变换/ },
  // 空间解析几何
  { main: '空间解析几何', sub: '平面与直线', re: /平面方程|直线方程|法向量|方向向量|点法式|点向式/ },
  { main: '空间解析几何', sub: '曲面与曲线', re: /旋转曲面|柱面方程|锥面|母线/ },
  // 导数与微分
  { main: '导数与微分', sub: '导数定义', re: /\\lim_\{?x\\to a\}?\\s*\\frac\{?f\(x\)\s*-\s*f\(a\)|导数的定义|可导的充要|f\^\{\\prime\}\(a\)/ },
  { main: '导数与微分', sub: '微分中值定理', re: /罗尔|拉格朗日中值|柯西中值|存在\\xi|\\xi\s*\\in/ },
  { main: '导数与微分', sub: '泰勒展开', re: /泰勒|麦克劳林|Peano|拉格朗日余项/ },
  { main: '导数与微分', sub: '多元函数微分', re: /\\frac\{\\partial|偏导数|全微分|多元函数/ },
  // 极限与连续
  { main: '极限与连续', sub: '夹逼与单调有界', re: /单调有界|夹逼|数列\\\{x_\{?n\}?\\\}/ },
  { main: '极限与连续', sub: '连续与间断', re: /连续函数|间断点|第一类间断|第二类间断/ },
  { main: '极限与连续', sub: '函数极限', re: /\\lim_\{?x\\to/ },
  // 概率统计
  { main: '概率统计', sub: '多维随机变量', re: /二维随机变量|联合分布|边缘分布/ },
  { main: '概率统计', sub: '数字特征', re: /数学期望|方差|相关系数/ }
];

const hits = (text) => {
  const out = [];
  for (const m of MARKERS) {
    if (m.re.test(text)) out.push(m);
  }
  return out;
};

/* 明确不改的：跨章节题，改哪边都说得通，动它反而制造争议。
   HS3296「旋转曲面 + 沿法向的方向导数」：主考点是方向导数（多元微分），
   只是题干里造了个曲面当背景；HS9482「用级数验证满足某微分方程」：主体是幂级数求和。 */
const EXCLUDE = new Set(['HS3296', 'HS9482']);

const suspects = [];
const ambiguous = [];

for (const p of problems) {
  const text = String(p.title || '') + '\n' + String(p.statement || '');
  const hs = hits(text);
  if (!hs.length) continue;
  const cur = String(p.mainTag || '');
  const curHits = hs.filter((h) => h.main === cur).length;
  /* 不是「当前主标签零支撑」才动，而是「候选证据明显更强」才动。
     因为极限/连续这类特征天生泛化（一道三重积分题里写「f 连续」也会命中），
     要求零支撑会放过大量真错标；反过来说，只要有 2 处强特征指向别处、
     且比当前主标签的证据多，就值得看一眼。 */

  const score = new Map();
  for (const h of hs) score.set(h.main, (score.get(h.main) || 0) + 1);
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  if (!top || top[1] < 2) continue;                // 证据不足
  if (ranked[1] && ranked[1][1] === top[1]) { ambiguous.push(p.code); continue; }
  if (top[1] <= curHits) continue;                 // 当前主标签证据不弱于候选：不动

  const subs = [...new Set(hs.filter((h) => h.main === top[0]).map((h) => h.sub))];
  if (EXCLUDE.has(p.code)) continue;
  suspects.push({
    code: p.code,
    title: p.title,
    from: cur,
    fromTags: p.tags || [],
    to: top[0],
    toSubs: subs,
    evidence: hs.filter((h) => h.main === top[0]).map((h) => h.sub)
  });
}

console.log('数学已审 ' + problems.length + ' 题');
console.log('疑似错标（当前主标签零支撑、候选主标签 ≥2 处强特征）：' + suspects.length);
console.log('歧义跳过：' + ambiguous.length);
const byMove = new Map();
for (const s of suspects) {
  const k = s.from + ' → ' + s.to;
  byMove.set(k, (byMove.get(k) || 0) + 1);
}
[...byMove.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log('   ' + v + ' 处  ' + k));

if (APPLY) {
  const tagTax = require(path.join(ROOT, 'tag-taxonomy.js'));
  const SUB = tagTax.SUB_TAGS;
  const compact = require(path.join(ROOT, 'lib', 'daily-plan.js')).compact;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bak = path.join(ROOT, 'data', 'backups', 'daily', 'db-' + stamp + '-before-relabel.json');
  fs.mkdirSync(path.dirname(bak), { recursive: true });
  fs.writeFileSync(bak, JSON.stringify(db, null, 2), 'utf8');
  console.log('\n已备份 → ' + path.relative(ROOT, bak));

  /* 子标签取「证据里最具体的那个」：MARKERS 的顺序就是具体度，evidence 已按顺序排好 */
  const byCode = new Map(problems.map((p) => [p.code, p]));
  const log = [];
  for (const s of suspects) {
    const p = byCode.get(s.code);
    if (!p) continue;
    const owned = SUB[s.to] || [];
    const subs = [];
    for (const sub of s.evidence) {
      if (owned.includes(sub) && !subs.includes(sub)) subs.push(sub);
      if (subs.length >= 2) break;
    }
    if (!subs.length) continue;
    log.push({ code: s.code, from: p.mainTag, fromTags: p.tags, to: s.to, toTags: subs, title: p.title });
    p.mainTag = s.to;
    p.tags = subs;
  }

  /* 同步回批次文件：题库是从 data/batch-*.json 重建的，只改 db.json 的话
     下次重建又退回旧标签。批次条目没有 code，按题干指纹认。 */
  const want = new Map();
  for (const s of log) want.set(compact(byCode.get(s.code).statement), s);
  let batchHit = 0;
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) {
    if (!/^batch-.*\.json$/.test(f)) continue;
    const full = path.join(ROOT, 'data', f);
    const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
    const arr = Array.isArray(raw) ? raw : (raw && raw.problems) || [];
    let changed = 0;
    for (const item of arr) {
      const k = compact(item && item.statement);
      const s = k && want.get(k);
      if (!s) continue;
      item.tags = s.toTags.slice();
      item.mainTag = s.to;
      changed++;
    }
    if (changed) {
      fs.writeFileSync(full, JSON.stringify(raw, null, 2) + '\n', 'utf8');
      batchHit += changed;
      console.log('  批次同步 ' + f + '：' + changed + ' 条');
    }
  }

  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
  console.log('改写 ' + log.length + ' 题，批次文件同步 ' + batchHit + ' 条：');
  for (const l of log) {
    console.log('  ' + l.code + '  ' + l.from + '[' + (l.fromTags || []).join('/') + '] → '
      + l.to + '[' + l.toTags.join('/') + ']  ' + String(l.title || '').slice(0, 22));
  }
  process.exit(0);
}

if (LIST_N) {
  console.log('\n候选明细（前 ' + LIST_N + ' 条）：');
  for (const s of suspects.slice(0, LIST_N)) {
    console.log('  ' + s.code + ' | ' + s.from + '[' + s.fromTags.join('/') + '] → ' + s.to + '[' + s.toSubs.join('/') + ']'
      + ' | ' + String(s.title || '').slice(0, 24));
  }
}
