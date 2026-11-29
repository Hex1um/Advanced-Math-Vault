#!/usr/bin/env node
/**
 * 生成「华科微积分（B）2026」科目包：章节与考点手工定义，题目从题库按考点抽取。
 *
 *   node tools/import/build-calculus-pack.mjs            # 只报告覆盖率
 *   node tools/import/build-calculus-pack.mjs --write    # 写 data/subjects/hust-calculus-b-2026.json
 *
 * 为什么用生成而不是手写：微积分真题已经在题库里（754 道华科卷），
 * 手抄一遍既浪费又会与题库失同步。这里只维护「章节 → 考点 → 标签」的映射，
 * 题目用 ref 引用题库编号，题库更新后重跑即可。
 *
 * 选题优先级：微积分（B）> 微积分（一）> 其他华科卷；同优先级按题目编号。
 * 每个考点挂 TARGET 道，避免科目包体积失控（引用型题目在加载时才解析）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');
const OUT = path.join(ROOT, 'data', 'subjects', 'hust-calculus-b-2026.json');
const WRITE = process.argv.includes('--write');
/* 每个考点挂几道：4 道足够「讲一个考点 + 练几道」，再多只是撑大包体积 */
const TARGET = Number(process.env.MAX_PER_POINT || 4);

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));

/* 题干指纹的归一化：直接复用「每日一积」那份，保证写进 sig 的字符串
   与 lib/sprint.js 装载时算出来的指纹逐字节一致。 */
const { compact } = require(path.join(ROOT, 'lib', 'daily-plan.js'));
const crypto = require('node:crypto');
/* 与 lib/sprint.js 的 fpOf 保持一致：归一化题干取 sha1 前 16 位。
   用哈希而不是整段题干，是因为 sprint 的 str() 有字段长度上限，
   长题干会被截断，截断后指纹就对不上了（自测时正是掉了一道矩阵题）。 */
const fpOf = (text) => {
  const c = compact(text);
  return c ? crypto.createHash('sha1').update(c).digest('hex').slice(0, 16) : '';
};
const problems = (db.problems || []).filter((p) => p.status === 'approved');

/* 章节 / 考点：tags 里的任一命中即归入该考点，mainTag 必须一致 */
const CHAPTERS = [
  {
    id: 'c1', no: '第一章', title: '函数、极限与连续', weight: 5,
    summary: '极限计算与连续性判定是整张卷子的地基，期末必考。',
    points: [
      { id: 'p1-1', title: '函数极限的计算', main: '极限与连续', tags: ['函数极限'], core: '先判型（0/0、∞/∞、1^∞、∞-∞），再选法：等价无穷小、洛必达、泰勒、夹逼。', keys: ['等价无穷小', '洛必达', '泰勒'], examTypes: ['fill', 'calc'] },
      { id: 'p1-2', title: '数列极限与单调有界', main: '极限与连续', tags: ['数列极限', '夹逼与单调有界'], core: '数列极限优先用单调有界准则与夹逼；递推数列先证有界再证单调。', keys: ['单调有界', '夹逼', '递推'], examTypes: ['calc', 'proof'] },
      { id: 'p1-3', title: '无穷小的比较', main: '极限与连续', tags: ['等价无穷小'], core: '记住常用等价：sin x~x、1-cos x~x²/2、ln(1+x)~x、e^x-1~x、(1+x)^a-1~ax。', keys: ['等价无穷小', '阶'], examTypes: ['fill'] },
      { id: 'p1-4', title: '连续与间断点', main: '极限与连续', tags: ['连续与间断'], core: '先看左右极限是否相等，再分类：可去、跳跃、无穷、振荡。', keys: ['左右极限', '间断点分类'], examTypes: ['fill', 'calc'] }
    ]
  },
  {
    id: 'c2', no: '第二章', title: '导数与微分', weight: 5,
    summary: '求导是送分题，也是后面所有大题的工具，必须零失误。',
    points: [
      { id: 'p2-1', title: '导数定义与可导性', main: '导数与微分', tags: ['导数定义'], core: '用定义判可导要算左右导数；分段点、绝对值点、含 |x-a| 的点必查。', keys: ['左右导数', '分段点'], examTypes: ['calc', 'proof'] },
      { id: 'p2-2', title: '复合函数与高阶求导', main: '导数与微分', tags: ['求导法则', '高阶导数'], core: '链式法则一层层剥；高阶导先找规律或用莱布尼茨公式。', keys: ['链式法则', '莱布尼茨公式'], examTypes: ['fill', 'calc'] },
      { id: 'p2-3', title: '隐函数与参数方程求导', main: '导数与微分', tags: ['隐函数与参数方程求导'], core: '隐函数两边对 x 求导后解 y′；参数方程 dy/dx=(dy/dt)/(dx/dt)。', keys: ['隐函数', '参数方程', '二阶导'], examTypes: ['calc'] },
      { id: 'p2-4', title: '微分与近似', main: '导数与微分', tags: ['求导法则', '导数应用'], core: 'dy=f′(x)dx；近似计算 f(x0+Δx)≈f(x0)+f′(x0)Δx。', keys: ['微分', '线性近似'], examTypes: ['fill'] }
    ]
  },
  {
    id: 'c3', no: '第三章', title: '微分中值定理与导数应用', weight: 6,
    summary: '证明题的主战场：中值定理、泰勒、不等式。',
    points: [
      { id: 'p3-1', title: '中值定理与辅助函数', main: '导数与微分', tags: ['微分中值定理'], core: '见到「存在 ξ 使 f′(ξ)=…」先想罗尔：把结论变形为 F′(ξ)=0，再构造 F。', keys: ['罗尔', '拉格朗日', '柯西', '辅助函数'], examTypes: ['proof'] },
      { id: 'p3-2', title: '泰勒展开与估值', main: '导数与微分', tags: ['泰勒展开'], core: '选展开点（端点、中点、极值点）与阶数，余项用来估界。', keys: ['泰勒', '拉格朗日余项', '展开点'], examTypes: ['proof', 'calc'] },
      { id: 'p3-3', title: '函数性态与不等式', main: '导数与微分', tags: ['函数性态与不等式'], core: '证不等式：移项构造函数、求导判单调、找最值；含双变量先固定一个。', keys: ['单调性', '最值', '构造'], examTypes: ['proof', 'calc'] },
      { id: 'p3-4', title: '洛必达法则的适用条件', main: '导数与微分', tags: ['洛必达法则'], core: '只有 0/0、∞/∞ 才能直接用；用前必须验证分子分母可导且分母导数不为零。', keys: ['洛必达', '未定式'], examTypes: ['fill', 'calc'] }
    ]
  },
  {
    id: 'c4', no: '第四章', title: '不定积分', weight: 5,
    summary: '换元与分部是两条主线，认出模式比算得快更重要。',
    points: [
      { id: 'p4-1', title: '基本积分与凑微分', main: '积分', tags: ['不定积分'], core: '先凑微分把被积式变成 f(u)du，再套基本积分表。', keys: ['凑微分', '基本积分表'], examTypes: ['fill', 'calc'] },
      { id: 'p4-2', title: '换元与分部', main: '积分', tags: ['换元与分部'], core: '含根式用三角/根式换元；含 x^n·e^x、x^n·sin x、ln x 用分部。', keys: ['三角换元', '分部积分'], examTypes: ['calc'] },
      { id: 'p4-3', title: '有理函数与三角有理式', main: '积分', tags: ['有理函数与三角积分'], core: '有理函数先做部分分式；三角有理式用万能代换或配对技巧。', keys: ['部分分式', '万能代换'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c5', no: '第五章', title: '定积分及其应用', weight: 6,
    summary: '变限积分求导、对称性、反常积分是期末必考三件套。',
    points: [
      { id: 'p5-1', title: '定积分的计算与性质', main: '积分', tags: ['定积分', '对称性与周期性', '积分不等式'], core: '牛顿-莱布尼茨公式是主干；分段函数、绝对值要拆区间。', keys: ['牛顿-莱布尼茨', '分段'], examTypes: ['fill', 'calc'] },
      { id: 'p5-2', title: '变限积分求导', main: '积分', tags: ['变限积分'], core: 'd/dx ∫[a(x),b(x)] f = f(b)b′ - f(a)a′；被积函数含 x 时先把 x 提到积分号外。', keys: ['变限积分', '求导'], examTypes: ['calc', 'proof'] },
      { id: 'p5-3', title: '对称性与周期性', main: '积分', tags: ['对称性与周期性'], core: '奇函数在对称区间积分为 0；周期函数整周期积分相等。', keys: ['奇偶性', '周期'], examTypes: ['fill', 'calc'] },
      { id: 'p5-4', title: '反常积分敛散性', main: '积分', tags: ['反常积分'], core: '与 p 积分比较：∫1/x^p 在无穷区间 p>1 收敛，在 0 附近 p<1 收敛。', keys: ['p 积分', '比较判别'], examTypes: ['fill', 'calc'] },
      { id: 'p5-5', title: '定积分的应用', main: '积分', tags: ['定积分应用'], core: '面积、体积、弧长、平均值套公式前先画图定积分限。', keys: ['面积', '旋转体体积', '平均值'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c6', no: '第六章', title: '向量代数与空间解析几何', weight: 3,
    summary: '公式密集但套路固定，属于必拿分章节。',
    points: [
      { id: 'p6-1', title: '向量运算与位置关系', main: '空间解析几何', tags: ['向量代数'], core: '点积判垂直、叉积判平行与求面积、混合积判共面。', keys: ['点积', '叉积', '混合积'], examTypes: ['fill', 'calc'] },
      { id: 'p6-2', title: '平面与直线方程', main: '空间解析几何', tags: ['平面与直线'], core: '平面用点法式，直线用点向式；夹角用方向向量与法向量。', keys: ['点法式', '点向式', '夹角'], examTypes: ['calc'] },
      { id: 'p6-3', title: '曲面与曲线', main: '空间解析几何', tags: ['曲面与曲线'], core: '旋转曲面、柱面、锥面的方程要能从图形反推。', keys: ['旋转曲面', '柱面', '锥面'], examTypes: ['fill', 'calc'] }
    ]
  },
  {
    id: 'c7', no: '第七章', title: '多元函数微分学', weight: 5,
    summary: '偏导、全微分、复合与隐函数求导，以及条件极值。',
    points: [
      { id: 'p7-1', title: '偏导数与全微分', main: '导数与微分', tags: ['多元函数微分'], core: '可微必连续、偏导存在不一定可微；全微分 dz=f_x dx+f_y dy。', keys: ['偏导', '全微分', '可微'], examTypes: ['fill', 'calc'] },
      { id: 'p7-2', title: '多元复合与隐函数求导', main: '导数与微分', tags: ['多元函数微分', '隐函数与参数方程求导'], core: '画变量依赖树，链式相加；隐函数用 F_x/F_y 公式。', keys: ['链式法则', '隐函数'], examTypes: ['calc'] },
      { id: 'p7-3', title: '极值与条件极值', main: '导数与微分', tags: ['多元函数微分'], core: '无条件极值用 AC-B² 判别；条件极值用拉格朗日乘数法。', keys: ['拉格朗日乘数', '判别式'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c8', no: '第八章', title: '重积分', weight: 5,
    summary: '二重积分换序与极坐标是高频计算题。',
    points: [
      { id: 'p8-1', title: '二重积分的计算', main: '积分', tags: ['二重积分'], core: '先画区域再定序；圆域、扇形优先极坐标，注意雅可比 r。', keys: ['换序', '极坐标', '对称性'], examTypes: ['calc'] },
      { id: 'p8-2', title: '三重积分', main: '积分', tags: ['三重积分'], core: '投影法/截面法二选一；柱面、球面对称时用柱坐标、球坐标。', keys: ['柱坐标', '球坐标', '投影法'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c9', no: '第九章', title: '曲线积分与曲面积分', weight: 4,
    summary: '格林公式把曲线积分变成二重积分，是最大的化简手段。',
    points: [
      { id: 'p9-1', title: '曲线积分', main: '积分', tags: ['曲线积分'], core: '第一类看弧长、第二类看方向；封闭曲线优先格林公式。', keys: ['格林公式', '路径无关'], examTypes: ['calc'] },
      { id: 'p9-2', title: '曲面积分', main: '积分', tags: ['曲面积分'], core: '第一类投到坐标面，第二类注意法向；封闭曲面用高斯公式。', keys: ['高斯公式', '法向'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c10', no: '第十章', title: '无穷级数', weight: 4,
    summary: '判敛与幂级数展开，套路化程度高。',
    points: [
      { id: 'p10-1', title: '数项级数判敛', main: '级数', tags: ['数项级数', '收敛判别'], core: '先看通项是否趋于 0；正项级数用比值/根值/比较，交错级数用莱布尼茨。', keys: ['比值判别', '莱布尼茨', '绝对收敛'], examTypes: ['fill', 'calc'] },
      { id: 'p10-2', title: '幂级数与展开', main: '级数', tags: ['幂级数', '函数展开', '傅里叶级数'], core: '先求收敛半径，再逐项求导/积分求和函数；展开套 e^x、sin x、1/(1-x) 基本式。', keys: ['收敛半径', '逐项求导', '和函数'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c11', no: '第十一章', title: '微分方程', weight: 3,
    summary: '认类型选解法，最后别忘代初值。',
    points: [
      { id: 'p11-1', title: '一阶微分方程', main: '微分方程', tags: ['一阶微分方程', '可降阶方程', '微分方程综合'], core: '可分离先分离；一阶线性用公式 y=e^{-∫P}(∫Qe^{∫P}dx+C)。', keys: ['可分离', '一阶线性', '常数变易'], examTypes: ['calc'] },
      { id: 'p11-2', title: '二阶常系数线性方程', main: '微分方程', tags: ['二阶常系数方程', '欧拉方程', '微分方程综合'], core: '先解特征方程，再按右端项形式设特解；共振时乘 x。', keys: ['特征方程', '特解', '共振'], examTypes: ['calc'] }
    ]
  },
  {
    id: 'c12', no: '综合', title: '综合与压轴', weight: 4,
    summary: '跨章节综合题，多为证明或含参讨论。',
    points: [
      { id: 'p12-1', title: '综合应用与证明', main: '综合', tags: ['综合应用'], core: '先把条件翻译成数学语言，再找已证结论作为桥梁。', keys: ['转化', '构造'], examTypes: ['proof', 'calc'] }
    ]
  }
];

function sourceRank(p) {
  const s = String(p.source || '');
  if (/微积分（B）/.test(s)) return 0;
  if (/微积分（一）/.test(s)) return 1;
  return 2;
}

/* 题库里华科真题的子标签只有十几种（导数与微分|求导法则 就占了 231 道），
   按精确子标签匹配会让一半考点没有题。所以分两档：
     1) 精确命中该考点的子标签；
     2) 不足 3 道时，用同一主标签下的真题补位（仍是真题，只是可能覆盖相邻考点）。
   补位按考点 id 做确定性偏移，避免每个考点都拿到同一批题。 */
function hashOffset(s, n) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100000;
  return n ? h % n : 0;
}

/* 选题：**由题目反推考点**，而不是由考点去池子里抓题。
   一个考点 tags 列表再全，也不可能枚举题库里的全部子标签（题库有 40 多个数学子标签），
   按「考点 tags ← 题目 tags」匹配时只能靠「同主标签兜底」补位，补出来的就是隔壁考点的题
   —— 2026-11-29 用户看到的「章节与题目完全不对应」正是这么来的。

   现在的做法：
     1. 按章收池子：题目 mainTag 必须等于本章某个考点声明的 main；
     2. 逐题给本章所有考点打分（题目 tags ∩ 考点 tags 的个数），取分最高且 > 0 的那个；
        一道题与本章任何考点都不沾边就不进本章 —— 宁可考点题少，也不跨考点乱配；
     3. 同一考点内按「华科（B）> 华科（一）> 其他华科 > 题库精选」排序，取前 TARGET 道。
   这样每道题都能回答「它为什么在这一章这一节」：因为它的标签就写着这个考点。 */
function sortPool(list) {
  return list.slice().sort((a, b) => sourceRank(a) - sourceRank(b) || String(a.code).localeCompare(String(b.code)));
}

const chapters = [];
const points = [];
/* 同一道真题可能同时挂在多个考点下（补位时尤其常见）：
   按题目编号合并，points 取并集，避免 id 重复导致整个包校验失败。 */
const questionMap = new Map();
const seenFp = new Map();   // 题干指纹 → 保留的 code
const report = [];

for (const ch of CHAPTERS) {
  chapters.push({ id: ch.id, no: ch.no, title: ch.title, weight: ch.weight, summary: ch.summary });

  const mains = new Set(ch.points.map((pt) => pt.main));
  const pool = problems.filter((p) => mains.has(String(p.mainTag || '')));
  const buckets = new Map(ch.points.map((pt) => [pt.id, []]));

  /* 打分 + 配额均衡：分数高的优先，分数相同则给当前题少的考点。
     不做均衡的话，同一主标签下两三个考点的 tags 高度重叠（多元函数微分、微分方程综合），
     会全部落到第一个考点上，后面的考点永远 0 题。 */
  for (const p of pool) {
    const tags = Array.isArray(p.tags) ? p.tags : [];
    let best = null;
    let bestScore = 0;
    let bestSize = Infinity;
    for (const pt of ch.points) {
      const score = tags.filter((t) => pt.tags.includes(t)).length;
      if (!score) continue;
      const size = buckets.get(pt.id).length;
      if (score > bestScore || (score === bestScore && size < bestSize)) {
        bestScore = score;
        best = pt;
        bestSize = size;
      }
    }
    if (!best) continue;          // 与本章所有考点都不沾边：不塞进本章
    buckets.get(best.id).push(p);
  }

  for (const pt of ch.points) {
    points.push({
      id: pt.id,
      chapter: ch.id,
      title: pt.title,
      core: pt.core,
      detail: pt.detail || '',
      keys: pt.keys,
      examTypes: pt.examTypes,
      main: pt.main,
      tags: pt.tags,
      frequency: pt.frequency || 4,
      traps: pt.traps || [],
      related: []
    });

    const picked = sortPool(buckets.get(pt.id) || []).slice(0, TARGET);
    const past = picked.filter((p) => /华中科技大学/.test(String(p.source || ''))).length;
    report.push({ point: pt.id + ' ' + pt.title, count: picked.length, exact: past, fallback: picked.length - past });

    for (const p of picked) {
      const exists = questionMap.get(p.code);
      if (exists) {
        if (exists.points.indexOf(pt.id) < 0) exists.points.push(pt.id);
        continue;
      }
      /* 题库里的真题把选项写进了题干，答案又是 A-D 单字母：
         这类题可以按选择题自动判分，比一律归为「计算题」体验好。 */
      const kindText = String(p.kind || '') + ' ' + String(p.title || '');
      const isChoice = /选择题/.test(kindText) && /^[A-D]$/i.test(String(p.answer || '').trim());
      const type = isChoice ? 'single'
        : (/证明/.test(kindText) ? 'proof' : (/填空/.test(kindText) ? 'fill' : 'calc'));
      /* 同一道题在库里可能有多份（换元积分那类重复题）：按题干指纹去重，
         只留编号靠前的那份，否则包里会出现两道一模一样、id 却不同的题。 */
      const fp = fpOf(p.statement);
      if (fp && seenFp.has(fp)) {
        const keep = seenFp.get(fp);
        const q0 = questionMap.get(keep);
        if (q0 && q0.points.indexOf(pt.id) < 0) q0.points.push(pt.id);
        continue;
      }
      if (fp) seenFp.set(fp, p.code);
      questionMap.set(p.code, {
        id: 'q-' + p.code,
        type: type,
        chapter: ch.id,
        points: [pt.id],
        ref: p.code,
        /* sig 是「重建后还能认人」的关键：题库每次从 batch 重建 code 都会重排，
           只有 ref 的话整包指向别的题（2026-11-29 的事故）。 */
        sig: fpOf(p.statement),
        source: p.source,
        difficulty: Math.max(1, Math.min(5, Math.round((Number(p.difficulty) || 6) / 3)))
      });
    }
  }
}

const questions = [...questionMap.values()];

const pack = {
  id: 'hust-calculus-b-2026',
  school: '华中科技大学',
  schoolShort: '华科',
  subject: '微积分（B）',
  subjectShort: '微积分B',
  year: '2026',
  term: '秋季学期',
  updatedAt: new Date().toISOString().slice(0, 10),
  intro: '按微积分（B）上下册章节拆分考点，题目优先取题库里的华科历年期中/期末真题（含微积分一与 B 卷）；华科卷里没有对应题目的章节（重积分、曲线曲面积分、微分方程、幂级数）用题库同考点精选题补齐，每题来源如实标注。',
  exam: {
    durationMin: 120,
    totalPoints: 100,
    sections: [
      { type: 'fill', name: '填空题', count: 5, per: 4, points: 20, note: '极限、导数、积分各一题' },
      { type: 'calc', name: '计算题', count: 5, per: 8, points: 40, note: '积分、重积分、级数、微分方程' },
      { type: 'calc', name: '综合题', count: 2, per: 10, points: 20, note: '跨章节' },
      { type: 'proof', name: '证明题', count: 2, per: 10, points: 20, note: '中值定理、不等式' }
    ]
  },
  sources: [
    { kind: '真题', title: '华中科技大学 微积分（一）/（B）历年期中期末卷', note: '题库内 994 道，含 2024–2026 学年 B 卷' },
    { kind: '题库', title: '同考点精选题（非华科卷）', note: '重积分 / 曲线曲面积分 / 微分方程 / 幂级数 等章节华科卷无题，从题库同主标签 + 同子标签的题补齐' },
    { kind: '教材', title: '《高等数学》（同济版）上下册', note: '章节顺序与 B 班教学大纲对齐' }
  ],
  chapters,
  points,
  questions
};

/* 硬断言：题目必须属于它被挂上去的那个考点的主标签。
   这条断言比「引用是否命中题库」重要得多 —— 2026-11-29 就是 ref 全体漂移，
   题目都还在库里（不报错），但章节内容全错位，靠引用存在性根本查不出来。 */
const pointMain = new Map(points.map((p) => [p.id, p.main]));
const codeToProblem = new Map(problems.map((p) => [p.code, p]));
const misassigned = [];
for (const q of questions) {
  const p = codeToProblem.get(q.ref);
  if (!p) { misassigned.push(q.id + '（题号不存在）'); continue; }
  for (const pid of q.points) {
    const want = pointMain.get(pid);
    if (want && String(p.mainTag || '') !== want) {
      misassigned.push(q.id + ' → ' + pid + ' 期望 ' + want + '，实际 ' + p.mainTag);
    }
  }
}
if (misassigned.length) {
  console.error('✗ 章节与题目主标签不一致（' + misassigned.length + ' 处）：');
  misassigned.slice(0, 10).forEach((m) => console.error('  · ' + m));
  process.exit(1);
}

const emptyChapter = chapters.filter((c) => !questions.some((q) => q.chapter === c.id));
if (emptyChapter.length) {
  console.error('✗ 有章节一道题都没有：' + emptyChapter.map((c) => c.title).join('、'));
  process.exit(1);
}

const missing = report.filter((r) => r.count === 0);
const exactTotal = report.reduce((s, r) => s + r.exact, 0);
const fallbackTotal = report.reduce((s, r) => s + r.fallback, 0);
console.log('考点 ' + report.length + ' 个 → 挂题 ' + questions.length + ' 道'
  + '（华科真题 ' + exactTotal + '，题库同考点补充 ' + fallbackTotal + '）');
console.log('零命中考点 ' + missing.length + (missing.length ? '：' + missing.map((m) => m.point).join('、') : ''));
report.sort((a, b) => b.count - a.count).slice(0, 6)
  .forEach((r) => console.log('  ' + r.point + ' → ' + r.count + ' 题'));

if (!WRITE) {
  console.log('\n未写盘（加 --write 生成科目包）。');
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(pack, null, 2), 'utf8');
  console.log('\n已写入 ' + path.relative(ROOT, OUT) + '（' + questions.length + ' 道引用题）');
}
