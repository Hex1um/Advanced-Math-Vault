#!/usr/bin/env node
/**
 * 科目包体检（用真实题库跑，不依赖冒烟库）
 *
 *   node tools/verify/calc-pack-test.mjs
 *
 * 冒烟测试跑在 10 道示例题的库里，引用型科目包（微积分真题）解析不到题号，
 * 只能证明「包能加载」。这里用 data/db.json 真库校验：
 *   - 两个包都能加载，零校验错误
 *   - 习概包考点/题量、题型分布、答案合法性
 *   - 微积分包引用是否全部命中题库、真题占比、每个考点的题量
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const createSprint = require(path.join(ROOT, 'lib', 'sprint.js'));

const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');
if (!fs.existsSync(DB_FILE)) {
  /* 运行时题库不进 git（11MB，且含真实用户数据），CI / 新 clone 里没有。
     「没有数据」不等于「检查失败」，但也不能静默当通过 —— 明确打一行跳过原因。
     本地跑过一次服务、或 tools/ops/pull-live-db.mjs 之后，这条门禁才会真正执行。 */
  console.log('  · 跳过：找不到 ' + DB_FILE + '（需要真实题库；本地跑一次服务或 pull-live-db 后再验）');
  process.exit(0);
}
const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));

let pass = 0;
let fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')); }
};

const logs = [];
const spr = createSprint({ dir: path.join(ROOT, 'data', 'subjects'), getDb: () => db, log: (m) => logs.push(m) });
const res = spr.load();

console.log('题库 ' + (db.problems || []).length + ' 题；科目包加载 ' + res.loaded + ' 个');

/* 突击包已下线（data/subjects 为空）时本脚本没有可校验对象，直接跳过。
   把包放回 data/subjects/ 即恢复完整校验。 */
if (!spr.list().length) {
  console.log('突击包已下线，跳过科目包体检（npm run check:sprint）');
  process.exit(0);
}
ok('科目包零校验错误', res.errors.length === 0, res.errors.slice(0, 2).join(' / '));

/* ---------------------------------------------------------------- 习概 */
const xg = spr.get('hust-xigai-2026');
ok('习概包存在', !!xg);
if (xg) {
  ok('考点数 ≥ 90', xg.points.length >= 90, 'points=' + xg.points.length);
  ok('题量 ≥ 150', xg.questions.length >= 150, 'questions=' + xg.questions.length);
  const byType = xg.counts.byType;
  ok('五种题型齐全', ['single', 'judge', 'short', 'essay', 'material'].every((t) => byType[t] > 0),
    JSON.stringify(byType));
  const badAnswer = xg.questions.filter((q) => q.type === 'single' && !/^[A-D]$/.test(q.answer));
  ok('选择题答案合法', badAnswer.length === 0, badAnswer.slice(0, 3).map((q) => q.id).join(','));
  const noExplain = xg.questions.filter((q) => !q.explain);
  ok('每题都有解析', noExplain.length === 0, noExplain.slice(0, 3).map((q) => q.id).join(','));
  const emptyPoint = xg.points.filter((p) => !p.questionIds.length);
  ok('每个考点至少 1 道题', emptyPoint.length === 0, emptyPoint.slice(0, 3).map((p) => p.id).join(','));
  const noExamType = xg.points.filter((p) => !p.examTypes.length);
  ok('每个考点都标注了常考题型', noExamType.length === 0, noExamType.slice(0, 3).map((p) => p.id).join(','));
  /* 章节权重与考点数不应倒挂：权重高的章至少要有 3 个考点 */
  const thin = xg.chapters.filter((c) => c.weight >= 5 && c.pointIds.length < 3);
  ok('重点章节考点充足', thin.length === 0, thin.map((c) => c.title).join(' / '));
}

/* ---------------------------------------------------------------- 微积分 */
const cb = spr.get('hust-calculus-b-2026');
ok('微积分包存在', !!cb);
if (cb) {
  ok('考点数 ≥ 30', cb.points.length >= 30, 'points=' + cb.points.length);
  ok('引用题 ≥ 100', cb.counts.questions >= 100, 'questions=' + cb.counts.questions);
  /* 2026-11-29 之前这条断言是「真题占比 ≥ 90%」，把包锁死在「只许真题」上，
     结果重积分 / 曲线积分 / 微分方程 / 幂级数 这些华科卷里根本没有的章节只能靠
     「同主标签兜底」硬塞，塞进来的就是隔壁章节的题。现在改为「真题优先 + 同考点补充」，
     断言换成更本质的性质：章节与题目必须对得上。 */
  ok('真题占比 ≥ 30%', cb.counts.past / Math.max(1, cb.counts.questions) >= 0.3,
    'past=' + cb.counts.past + '/' + cb.counts.questions);
  const emptyPoint = cb.points.filter((p) => !p.questionIds.length);
  console.log('    零题考点 ' + emptyPoint.length + '：' + (emptyPoint.map((p) => p.title).join('、') || '无'));
  ok('零题考点不超过 2 个', emptyPoint.length <= 2, emptyPoint.map((p) => p.id).join(','));
  const noRef = cb.questions.filter((q) => q.fromBank && !q.bankCode);
  ok('引用题都解析到题库编号', noRef.length === 0);
  const sim = spr.similar(cb, { pointId: 'p5-2', limit: 3 });
  /* 以前要求「捞到的必须是真题」—— 变限积分这一节华科卷只有几道，补齐后可能全是
     题库精选题，这条断言就会误红。这里只要求「能捞到题」。 */
  ok('变限积分考点能捞到题', sim.items.length >= 1);

  /* ---- 章节 ↔ 题目一致性（本组断言就是为了让「章节题不对应」这类事故无法再静默通过） ---- */
  const rawPack = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'subjects', 'hust-calculus-b-2026.json'), 'utf8'));
  const pointMeta = new Map((rawPack.points || []).map((p) => [p.id, p]));
  const codeTo = new Map((db.problems || []).map((p) => [p.code, p]));

  const wrongMain = cb.questions.filter((q) => {
    const p = codeTo.get(q.bankCode);
    if (!p) return true;
    return q.points.some((pid) => {
      const m = pointMeta.get(pid);
      return m && m.main && String(p.mainTag || '') !== m.main;
    });
  });
  ok('每道题的主标签与所在考点一致', wrongMain.length === 0,
    wrongMain.slice(0, 3).map((q) => q.bankCode + '@' + q.points.join(',')).join(' '));

  const noTagHit = cb.questions.filter((q) => {
    const p = codeTo.get(q.bankCode);
    if (!p || !q.points.length) return false;
    const tags = Array.isArray(p.tags) ? p.tags : [];
    return !q.points.some((pid) => {
      const m = pointMeta.get(pid);
      return m && (m.tags || []).some((t) => tags.includes(t));
    });
  });
  ok('每道题与所在考点至少共享一个子标签', noTagHit.length === 0,
    noTagHit.slice(0, 3).map((q) => q.bankCode).join(' '));

  const thinChapters = cb.chapters.filter((c) => cb.questions.filter((q) => q.chapter === c.id).length < 3);
  ok('每章至少 3 道题', thinChapters.length === 0, thinChapters.map((c) => c.title).join(' / '));

  const leaky = cb.questions.filter((q) => /答案\s*[：:]/.test(String(q.stem || '')));
  ok('题干里没有内嵌答案', leaky.length === 0, leaky.slice(0, 3).map((q) => q.bankCode).join(' '));

  /* ---- 防漂移：把 ref 全部改成不存在的编号，只靠 sig 也必须能认回同一批题 ----
     题库每次从 batch 重建，code 都会整体重排（2026-11-27 排期事故、2026-11-29 本包事故同因）。
     这条断言把「只认 ref」的实现直接判红。 */
  const tmpDir = path.join(ROOT, 'data', '.sprint-drift-test');
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });
  const drifted = JSON.parse(JSON.stringify(rawPack));
  drifted.questions = drifted.questions.map((q) => Object.assign({}, q, { ref: 'ZZ0000' }));
  fs.writeFileSync(path.join(tmpDir, 'hust-calculus-b-2026.json'), JSON.stringify(drifted), 'utf8');
  const spr2 = createSprint({ dir: tmpDir, getDb: () => db, log: () => {} });
  spr2.load();
  const cb2 = spr2.get('hust-calculus-b-2026');
  const before = cb.questions.map((q) => q.bankCode).sort().join(',');
  const after = cb2 ? cb2.questions.map((q) => q.bankCode).sort().join(',') : '';
  ok('题号全部失效时仍能按题干指纹认回同一批题', !!cb2 && before === after,
    'before=' + cb.questions.length + ' after=' + (cb2 ? cb2.questions.length : 0));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

/* ---------------------------------------------------------------- C 语言 / 综合英语 */
const c = spr.get('hust-c-2026');
ok('C 语言包存在', !!c);
if (c) {
  ok('C 语言考点数 ≥ 25', c.points.length >= 25, 'points=' + c.points.length);
  ok('C 语言题量 ≥ 60', c.questions.length >= 60, 'questions=' + c.questions.length);
  const emptyPoint = c.points.filter((p) => !p.questionIds.length);
  ok('C 语言每个考点至少 1 题', emptyPoint.length === 0, emptyPoint.map((p) => p.id).join(','));
  const badChoice = c.questions.filter((q) => q.type === 'single' && !/^[A-D]$/.test(q.answer));
  ok('C 语言选择题答案合法', badChoice.length === 0, badChoice.slice(0, 3).map((q) => q.id).join(','));
  ok('C 语言含编程题', (c.counts.byType.code || 0) >= 8, 'code=' + (c.counts.byType.code || 0));
  /* 表达式求值是「(1) 2　(2) 2.5…」这种多小问填空，只写数值也应判对 */
  const cq = c.questionById.get('qc-104');
  ok('多小问填空：只写数值也判对', spr.grade(cq, '2 2.5 2.5 1').correct === true, JSON.stringify(spr.grade(cq, '2 2.5 2.5 1')));
  ok('多小问填空：漏一个判错且 partial < 1',
    spr.grade(cq, '2 2.5 1').correct === false && spr.grade(cq, '2 2.5 1').partial < 1);
}

const en = spr.get('hust-english-2026');
ok('综合英语包存在', !!en);
if (en) {
  ok('英语考点数 ≥ 20', en.points.length >= 20, 'points=' + en.points.length);
  ok('英语题量 ≥ 40', en.questions.length >= 40, 'questions=' + en.questions.length);
  const emptyPoint = en.points.filter((p) => !p.questionIds.length);
  ok('英语每个考点至少 1 题', emptyPoint.length === 0, emptyPoint.map((p) => p.id).join(','));
  ok('英语含阅读/写作题型', (en.counts.byType.reading || 0) >= 3 && (en.counts.byType.essay || 0) >= 3,
    JSON.stringify(en.counts.byType));
}

/* ---------------------------------------------------------------- 四六级 */
for (const [id, label, minPoints] of [['cet4-2026', '四级', 30], ['cet6-2026', '六级', 30]]) {
  const p = spr.get(id);
  ok(label + '包存在', !!p);
  if (!p) continue;
  ok(label + '考点数 ≥ ' + minPoints, p.points.length >= minPoints, 'points=' + p.points.length);
  ok(label + '题量 ≥ 25', p.questions.length >= 25, 'questions=' + p.questions.length);
  const empty = p.points.filter((x) => !x.questionIds.length);
  ok(label + '每个考点至少 1 题', empty.length === 0, empty.map((x) => x.id).join(','));
  ok(label + '含写作/阅读/翻译题型',
    (p.counts.byType.essay || 0) >= 1 && (p.counts.byType.reading || 0) >= 3 && (p.counts.byType.short || 0) >= 1,
    JSON.stringify(p.counts.byType));
  ok(label + '总分 710', p.exam.totalPoints === 710, 'total=' + p.exam.totalPoints);
}

/* ---------------------------------------------------------------- 入团培训（私有包） */
const ty = spr.get('hust-tuanyuan-2026');
ok('入团培训包存在', !!ty);
if (ty) {
  ok('入团包考点数 ≥ 30', ty.points.length >= 30, 'points=' + ty.points.length);
  ok('入团包题量 ≥ 50', ty.questions.length >= 50, 'questions=' + ty.questions.length);
  const empty = ty.points.filter((p) => !p.questionIds.length);
  ok('入团包每个考点至少 1 题', empty.length === 0, empty.map((p) => p.id).join(','));
  const byType = ty.counts.byType;
  ok('入团包四种题型齐全', ['single', 'judge', 'fill', 'short'].every((t) => byType[t] > 0), JSON.stringify(byType));
  const badChoice = ty.questions.filter((q) => q.type === 'single' && !/^[A-D]$/.test(String(q.answer)));
  ok('入团包选择题答案合法', badChoice.length === 0, badChoice.slice(0, 3).map((q) => q.id).join(','));
  const noAns = ty.questions.filter((q) => !q.answer);
  ok('入团包每题都有答案', noAns.length === 0, noAns.slice(0, 3).map((q) => q.id).join(','));
  /* 访问控制：白名单包只对名单里的账号可见，对其他人等同于不存在 */
  ok('私有包不进公开列表', !spr.list().some((p) => p.id === ty.id));
  ok('私有包对白名单账号可见', spr.list({ name: 'Hex1um' }).some((p) => p.id === ty.id));
  ok('白名单匹配不区分大小写', !!spr.getFor(ty.id, { name: 'hex1um' }));
  ok('私有包对他人取不到', spr.getFor(ty.id, { name: 'someone' }) === null);
  ok('私有包对匿名取不到', spr.getFor(ty.id, null) === null);
  ok('公开包不受权限影响', !!spr.getFor('hust-xigai-2026', null));
  ok('列表带 private 标记', spr.list({ name: 'Hex1um' }).find((p) => p.id === ty.id).private === true);

  /* 填空自动判分：答案常常只有几个字，不该被「必须写几行」卡住 */
  const fq = ty.questionById.get('q02');
  ok('填空：短答案判对', spr.grade(fq, '团结奋斗').correct === true);
  ok('填空：忽略空白与标点', spr.grade(fq, ' 团结奋斗。 ').correct === true);
  ok('填空：错答判错', spr.grade(fq, '努力奋斗').correct === false);
  const mq = ty.questionById.get('q11');
  ok('填空：多空乱序也能判对', spr.grade(mq, '29；26').correct === true, JSON.stringify(spr.grade(mq, '29；26')));
  ok('填空：多空只写一半 → 不错但给 partial', spr.grade(mq, '26').correct === false && spr.grade(mq, '26').partial > 0);
  ok('简答仍不硬判', spr.grade(ty.questionById.get('q13'), '随便写几句').needsHuman === true);
}

const dupWarn = logs.filter((m) => /重复|不存在/.test(m));
ok('加载日志无重复/缺号告警', dupWarn.length === 0, dupWarn.slice(0, 2).join(' / '));

/* ---------------------------------------------------------------- 背单词（四六级词库） */
const fsrs = require(path.join(ROOT, 'lib', 'fsrs.js'));
for (const [id, label, minWords] of [['cet4-2026', '四级', 1000], ['cet6-2026', '六级', 1000]]) {
  const p = spr.get(id);
  if (!p) continue;
  ok(label + '词库 ≥ ' + minWords + ' 词', p.vocab.length >= minWords, 'words=' + p.vocab.length);
  const bad = p.vocab.filter((v) => !v.w || !v.cn);
  ok(label + '每个词都有拼写与释义', bad.length === 0, bad.slice(0, 3).map((v) => v.w).join(','));
  const seen = new Set();
  const dup = p.vocab.filter((v) => (seen.has(v.w) ? true : (seen.add(v.w), false)));
  ok(label + '词库无重复词条', dup.length === 0, dup.slice(0, 3).map((v) => v.w).join(','));
  const withPh = p.vocab.filter((v) => v.ph).length;
  ok(label + '音标覆盖率 ≥ 80%', withPh / p.vocab.length >= 0.8, (withPh / p.vocab.length * 100).toFixed(1) + '%');
  const withEx = p.vocab.filter((v) => v.ex).length;
  ok(label + '例句覆盖率 ≥ 70%', withEx / p.vocab.length >= 0.7, (withEx / p.vocab.length * 100).toFixed(1) + '%');

  const prog = spr.blankProgress();
  const q = spr.vocabQueue(p, prog, { limit: 20 });
  ok(label + '默认取 20 张新词', q.items.length === 20 && q.items.every((x) => x.kind === 'new'), 'got=' + q.items.length);
  /* 新词按哈希序出，不应是字母序（否则所有人永远从 A 段开始背）。
     只比前三张不够——偶尔会碰巧升序，所以直接比 20 张的整体顺序。 */
  const seq = q.items.map((x) => x.w);
  ok(label + '新词不是字母序', seq.join(',') !== seq.slice().sort().join(','), seq.slice(0, 3).join(','));
  ok(label + '首词不是词库第一个词', seq[0] !== p.vocab[0].w, 'head=' + seq[0] + ' bank0=' + p.vocab[0].w);
  /* 同一个词库两次取词结果一致（顺序可复现，昨天背到哪今天能接上） */
  const again = spr.vocabQueue(p, spr.blankProgress(), { limit: 20 });
  ok(label + '取词顺序可复现', again.items.map((x) => x.w).join(',') === seq.join(','));
  const card = spr.recordVocab(prog, p, q.items[0].w, 'good', fsrs);
  ok(label + '评价后生成下次复习时间', !!card && card.nextReviewAt > Date.now(), JSON.stringify(card && card.nextReviewAt));
  /* 回归：normalizeProgress 曾漏掉 vocab 字段，导致「已学」永远为 0 */
  const round = spr.normalizeProgress(JSON.parse(JSON.stringify(prog)));
  ok(label + '进度往返不丢词卡', Object.keys(round.vocab).length === 1, 'kept=' + Object.keys(round.vocab).length);
  const st = spr.vocabStats(p, round);
  ok(label + '统计认得出已学 1 词', st.learned === 1 && st.total === p.vocab.length, JSON.stringify(st));
  ok(label + '今日计数随评价累加', st.today === 1, 'today=' + st.today);
  ok(label + '不存在的词不入库', spr.recordVocab(prog, p, '__no_such_word__', 'good', fsrs) === null);
}

console.log('\n结果: ' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
