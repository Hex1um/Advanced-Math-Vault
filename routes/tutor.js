/**
 * 深度导师（v4.0.0）：把「错题本 + 分析 + AI 出题 + 期末突击」合成一条学习回路
 *
 *   GET  /api/tutor/overview    诊断：错题到期数、近 30 天正确率、最弱考点、进行中的科目包
 *   POST /api/tutor/plan        今日计划：按「复习 → 讲 → 练 → 收尾」排出步骤（规则生成，不依赖模型）
 *   POST /api/tutor/teach       讲一个考点：LLM 生成（带该考点的两道真题作锚），失败回落本地讲解
 *   POST /api/tutor/drill       按考点抽题：优先未做过、避开刚做对的，返回不含答案的卡片
 *   POST /api/tutor/record      记一次练习：写提交记录 + 错题本 + FSRS 排期
 *
 * 为什么单独一层：错题本（wrongbook）、分析（analytics）、出题（ai）、突击（sprint）原来各管一段，
 * 用户要在四个页面之间自己拼「今天该干什么」。这里只做**编排**：读现有数据出计划，
 * 复用现有判分与 FSRS，不重复实现任何题库逻辑。
 *
 * 设计参照 learnharness 的四步回路（measure → plan → teach → practice）：
 * 先把「你会到哪儿」量出来，再给依赖顺序，再讲，再用不同题面练；
 * 区别是这里不建知识图谱，直接用题库已有的主/子标签与三维评分当「理解画像」。
 */
'use strict';

const tagTax = require('../tag-taxonomy');
const errcause = require('../lib/errcause');

const DAY = 86400000;

module.exports = function registerTutorRoutes(router, ctx) {
  const { send, fail, readBody } = ctx.http;
  const {
    fsrs, saveDb, visibleProblem, excerptOf, levelOf, logActivity,
    llmConfigured, llmCandidates, callLLM
  } = ctx.services;

  /* ------------------------------------------------------------ 诊断 */

  /** 单题在用户侧的状态：做过几次、最高分、是否在错题本 */
  function userState(user, code) {
    const best = (user.best && user.best[code]) || null;
    const card = (user.wrong && user.wrong[code]) || null;
    const tries = (user.attempts && user.attempts[code]) || 0;
    return { best: best ? best.score : null, inWrong: !!card, due: card ? card.nextReviewAt : null, tries };
  }

  /** 近 30 天本人提交的正确率 */
  function recentAccuracy(db, user) {
    const since = Date.now() - 30 * DAY;
    const mine = (db.submissions || []).filter((s) => s.uid === user.id && Date.parse(s.at || '') >= since);
    const ok = mine.filter((s) => s.verdict === 'correct').length;
    return { count: mine.length, correct: ok, acc: mine.length ? Math.round((ok / mine.length) * 100) : null };
  }

  /** 最弱考点：错题本里的标签 + 近 30 天低分提交，按「错得多、做得少」排序 */
  function weakPoints(db, user, limit) {
    const byTag = new Map();
    const bump = (tag, key, w) => {
      if (!tag) return;
      let e = byTag.get(tag);
      if (!e) { e = { tag: tag, wrong: 0, low: 0, attempts: 0, mainTag: '' }; byTag.set(tag, e); }
      e[key] += w;
    };
    const byCode = new Map((db.problems || []).map((p) => [p.code, p]));

    for (const code of Object.keys(user.wrong || {})) {
      const p = byCode.get(code);
      if (!p) continue;
      const tags = (p.tags || []).length ? p.tags : [p.mainTag];
      for (const t of tags) bump(t, 'wrong', 1);
      if (p.mainTag) bump(tags[0] || p.mainTag, 'mainTag', 0);
    }
    const since = Date.now() - 30 * DAY;
    for (const s of (db.submissions || [])) {
      if (s.uid !== user.id || Date.parse(s.at || '') < since) continue;
      const p = byCode.get(s.code);
      if (!p) continue;
      const tags = (p.tags || []).length ? p.tags : [p.mainTag];
      for (const t of tags) {
        bump(t, 'attempts', 1);
        if (s.verdict !== 'correct') bump(t, 'low', 1);
      }
    }

    const rows = [];
    for (const e of byTag.values()) {
      const p = [...byCode.values()].find((x) => (x.tags || []).indexOf(e.tag) >= 0);
      const score = e.wrong * 2 + e.low - e.attempts * 0.2;
      if (score <= 0) continue;
      rows.push({
        tag: e.tag,
        mainTag: p ? p.mainTag : '',
        wrong: e.wrong,
        low: e.low,
        attempts: e.attempts,
        score: Math.round(score * 10) / 10
      });
    }
    rows.sort((a, b) => b.score - a.score);
    return rows.slice(0, limit || 6);
  }

  /** 进行中的科目包（期末突击）进度 */
  function packProgress(sprint, user) {
    if (!sprint) return [];
    const out = [];
    for (const p of sprint.list(user) || []) {
      const st = (user.sprint && user.sprint[p.id]) || null;
      const ans = st && st.answers ? Object.keys(st.answers).length : 0;
      out.push({ id: p.id, subject: p.subject, school: p.schoolShort || p.school, questions: p.questions || 0, answered: ans });
    }
    return out.filter((p) => p.answered < p.questions).slice(0, 4);
  }

  /* ------------------------------------------------------------ 抽题 */

  /** 按考点抽题：优先没做过的，其次做得少的；避开最近刚做对的。
   *  考点名可能来自科目包（如「基本积分与凑微分」），不一定是题库的子标签，
   *  所以按「子标签 → 主标签 → 全库」三级回落，保证点「练」一定有题。 */
  function pickDrill(db, user, tagOrMain, count) {
    const n = Math.max(1, Math.min(8, Number(count) || 4));
    const approved = (db.problems || []).filter((p) => p.status === 'approved');
    const byTag = approved.filter((p) => (p.tags || []).indexOf(tagOrMain) >= 0);
    let pool = byTag;
    if (!pool.length) {
      /* 科目包考点 → 题库主标签：用该考点下的真题反查它属于哪个主标签 */
      const probe = approved.find((p) => (p.tags || []).some((t) => String(t).indexOf(tagOrMain) >= 0 || String(tagOrMain).indexOf(t) >= 0));
      const main = probe ? probe.mainTag : (tagTax.MAIN_TAGS || []).indexOf(tagOrMain) >= 0 ? tagOrMain : '';
      if (main) pool = approved.filter((p) => p.mainTag === main);
    }
    if (!pool.length) pool = approved.slice(0, 200);
    const scored = pool.map((p) => {
      const s = userState(user, p.code);
      let w = 0;
      if (s.tries === 0) w += 3;
      if (s.inWrong) w += 2;
      if (s.best !== null && s.best >= 85) w -= 3;
      if (s.due && s.due <= Date.now()) w += 2;
      return { p: p, w: w };
    });
    scored.sort((a, b) => b.w - a.w || String(a.p.code).localeCompare(String(b.p.code)));
    return scored.slice(0, n).map((x) => x.p);
  }

  /* ------------------------------------------------------------ 路由 */

  async function handle(rc) {
    const { req, res, pathname, query, user } = rc;
    const method = req.method;
    const db = ctx.db;

    /* ---- 诊断 ---- */
    if (pathname === '/api/tutor/overview' && method === 'GET') {
      if (!user) return send(res, 200, { ok: true, guest: true, message: '登录后导师才能读到你的错题与正确率' });
      const wrong = user.wrong || {};
      const due = Object.values(wrong).filter((c) => (c.nextReviewAt || 0) <= Date.now()).length;
      const acc = recentAccuracy(db, user);
      const since30 = Date.now() - 30 * DAY;
      const recentErr = (user.errLog || []).filter((e) => Date.parse(e.at || '') >= since30);
      return send(res, 200, {
        ok: true,
        wrong: { total: Object.keys(wrong).length, due: due },
        recent: acc,
        weak: weakPoints(db, user, 6),
        causes: {
          taxonomy: errcause.CAUSES,
          mine: errcause.tally(recentErr),
          total: recentErr.length,
          window: '近 30 天'
        },
        packs: packProgress(ctx.sprint, user),
        exp: user.exp || 0,
        level: levelOf ? levelOf(user.exp || 0).name : ''
      });
    }

    /* ---- 今日计划：规则生成，秒回，不依赖模型是否在线 ---- */
    if (pathname === '/api/tutor/plan' && method === 'POST') {
      if (!user) return fail(res, 401, '请先登录');
      const body = await readBody(req);
      const minutes = Math.max(10, Math.min(180, Number(body.minutes) || 30));
      const wrong = user.wrong || {};
      const dueCodes = Object.keys(wrong).filter((c) => (wrong[c].nextReviewAt || 0) <= Date.now()).slice(0, 5);
      const weak = weakPoints(db, user, 3);
      const acc = recentAccuracy(db, user);

      const since30p = Date.now() - 30 * DAY;
      const errTop = errcause.tally((user.errLog || []).filter((e) => Date.parse(e.at || '') >= since30p))[0] || null;

      const steps = [];
      if (dueCodes.length) {
        steps.push({
          kind: 'review',
          title: '先复习 ' + dueCodes.length + ' 道到期的错题',
          why: '到期不复述，前面学会的会掉回去；这几道已经在你的错题本里排到今天。',
          codes: dueCodes,
          minutes: Math.min(15, 3 * dueCodes.length)
        });
      }
      if (weak.length) {
        const w = weak[0];
        steps.push({
          kind: 'teach',
          title: '讲清「' + w.tag + '」',
          why: '近 30 天你在这一类上错 ' + (w.wrong + w.low) + ' 次，是最该补的一环。'
            + (errTop ? '你最近的错因多是「' + errTop.label + '」，讲解会按这个来。' : ''),
          tag: w.tag,
          minutes: 10
        });
        steps.push({
          kind: 'drill',
          title: '练 4 道「' + w.tag + '」',
          why: '刚讲完就练，趁热把方法用起来；题面会换，逼你判断该用哪一招。'
            + (errTop && errTop.advice ? '（' + errTop.advice + '）' : ''),
          tag: w.tag,
          count: 4,
          minutes: Math.max(10, minutes - 25)
        });
      }
      if (!steps.length) {
        steps.push({
          kind: 'drill',
          title: '任选一个考点，先做 4 道找找手感',
          why: '你还没有错题与提交记录，导师先用一组综合题探一探你的水位。',
          tag: '综合应用',
          count: 4,
          minutes: minutes
        });
      }
      steps.push({
        kind: 'wrap',
        title: '收尾：回看今天的错因',
        why: '把「错在哪一步」写一句话，明天导师会先问你这一句。',
        minutes: 3
      });

      return send(res, 200, {
        ok: true,
        minutes: minutes,
        started: steps.reduce((s, x) => s + (x.minutes || 0), 0),
        accuracy: acc,
        steps: steps
      });
    }

    /* ---- 讲一个考点 ---- */
    if (pathname === '/api/tutor/teach' && method === 'POST') {
      if (!user) return fail(res, 401, '请先登录');
      const body = await readBody(req);
      const tag = String(body.tag || '').trim().slice(0, 40);
      if (!tag) return fail(res, 400, '缺少考点');
      const anchors = (db.problems || [])
        .filter((p) => p.status === 'approved' && (p.tags || []).indexOf(tag) >= 0 && p.solution)
        .slice(0, 2);
      const anchorText = anchors.map((p) => '题目：' + excerptOf(p.statement, 160) + '\n答案：' + String(p.answer || '').slice(0, 200)).join('\n\n');

      const sys = [
        '你是一位耐心的数学导师，正在给大一学生做一对一辅导。',
        '原则：',
        '1. 先给「这一类题怎么想」的判断流程（从看到什么特征就该想到什么），不要先讲公式。',
        '2. 只讲这一段，200-320 字，中文，可以用 LaTeX 行内公式（$...$），不要长篇大论。',
        '3. 最后留一个「自测问题」，一句话，让学生自己回答，不要给出答案。',
        '4. 不要复述题目原文，不要写「答案是」。'
      ].join('\n');
      const userMsg = '考点：' + tag + '\n' + (anchorText ? '\n可参考的真题片段：\n' + anchorText : '');

      let text = '';
      let by = '';
      for (const cfg of (llmCandidates ? llmCandidates(body.llm || null) : [])) {
        try {
          text = String(await callLLM(cfg, [{ role: 'system', content: sys }, { role: 'user', content: userMsg }]) || '').trim();
          if (text) { by = cfg.name || 'llm'; break; }
        } catch (e) { /* 换下一个通道 */ }
      }
      if (!text) {
        const p = anchors[0];
        text = '先把这一类题的入口想清楚：看到含「' + tag + '」的条件，先问自己「它把什么量固定住了」。'
          + (p ? '\n\n参考这道题的做法：' + excerptOf(p.statement, 90) + '——' + String(p.solution || '').split('\n')[0].slice(0, 120) : '')
          + '\n\n自测：如果把题目里的条件换成一个反例，结论还成立吗？';
        by = 'local';
      }
      return send(res, 200, { ok: true, tag: tag, text: text, by: by, anchors: anchors.map((p) => p.code) });
    }

    /* ---- 按考点抽题 ---- */
    if (pathname === '/api/tutor/drill' && method === 'POST') {
      if (!user) return fail(res, 401, '请先登录');
      const body = await readBody(req);
      const tag = String(body.tag || '').trim().slice(0, 40);
      const picked = pickDrill(db, user, tag, body.count);
      return send(res, 200, {
        ok: true,
        tag: tag,
        items: picked.map((p) => {
          const v = visibleProblem(p, user);
          return {
            code: v.code, title: v.title, excerpt: v.excerpt, tags: v.tags, mainTag: v.mainTag,
            difficulty: v.difficulty, thinking: v.thinking, calc: v.calc, level: v.level,
            hintCount: v.hintCount, solved: v.solved, myBest: v.myBest
          };
        })
      });
    }

    /* ---- 记一次练习 ---- */
    if (pathname === '/api/tutor/record' && method === 'POST') {
      if (!user) return fail(res, 401, '请先登录');
      const body = await readBody(req);
      const code = String(body.code || '').trim().toUpperCase();
      const p = (db.problems || []).find((x) => x.code === code);
      if (!p) return fail(res, 404, '题目不存在');
      const score = Math.max(0, Math.min(100, Number(body.score) || 0));
      const verdict = score >= 85 ? 'correct' : (score >= 50 ? 'partial' : 'wrong');
      /* 错因：结构化字段。做对了也可以记（比如「第三问卡在符号」），但不进错因统计 */
      const cause = errcause.normalizeCause(body.cause);
      const causeNote = String(body.causeNote || body.note || '').slice(0, 200);

      db.submissions = db.submissions || [];
      db.submissions.push({
        id: 'Tt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        code: code,
        uid: user.id,
        name: user.name,
        at: new Date().toISOString(),
        mode: 'tutor',
        process: String(body.process || body.note || '').slice(0, 500),
        hasImage: false,
        score: score,
        verdict: verdict,
        cause: cause || '',
        causeNote: causeNote,
        comment: '导师模式下记录的自评'
      });
      if (db.submissions.length > 5000) db.submissions = db.submissions.slice(-5000);

      user.attempts = user.attempts || {};
      user.attempts[code] = (user.attempts[code] || 0) + 1;
      user.best = user.best || {};
      const prev = user.best[code];
      if (!prev || score > (prev.score || 0)) user.best[code] = { score: score, at: new Date().toISOString() };

      /* 错因统计：只统计「没做对」的记录，避免把状态良好的练习也算成毛病 */
      if (cause && score < 85) {
        user.errLog = Array.isArray(user.errLog) ? user.errLog : [];
        user.errLog.push({ code: code, cause: cause, note: causeNote, at: new Date().toISOString(), score: score, by: 'self', causeBy: 'self' });
        if (user.errLog.length > 300) user.errLog = user.errLog.slice(-300);
      }

      let graduated = false;
      if (score < 60) {
        user.wrong = user.wrong || {};
        const hist = (user.wrong[code] && user.wrong[code].causes) || [];
        if (cause) hist.push({ cause: cause, note: causeNote, at: new Date().toISOString() });
        if (!user.wrong[code]) {
          user.wrong[code] = Object.assign({}, fsrs.emptyCard(Date.now()), {
            at: new Date().toISOString(), score: score, tries: 1, nextReviewAt: Date.now(),
            causes: hist.slice(-10), lastCause: cause || ''
          });
        } else {
          user.wrong[code].score = score;
          user.wrong[code].tries = (user.wrong[code].tries || 0) + 1;
          user.wrong[code].causes = hist.slice(-10);
          user.wrong[code].lastCause = cause || user.wrong[code].lastCause || '';
        }
      } else if (user.wrong && user.wrong[code]) {
        /* 做对了：推下一次复习；间隔够长就出本 */
        const next = Object.assign({}, user.wrong[code], fsrs.schedule(user.wrong[code], score >= 85 ? 3 : 2, Date.now()));
        if (next.intervalDays >= 8) { delete user.wrong[code]; graduated = true; } else { user.wrong[code] = next; }
      }

      logActivity(user, '导师模式练了 ' + code + '（' + score + ' 分）', code);
      saveDb();
      return send(res, 200, { ok: true, code: code, score: score, verdict: verdict, graduated: graduated });
    }

    /* ---- 改错因：AI 判错因只是猜测，用户能直接覆盖 ---- */
    if (pathname === '/api/tutor/cause' && method === 'POST') {
      if (!user) return fail(res, 401, '请先登录');
      const body = await readBody(req);
      const code = String(body.code || '').trim().toUpperCase();
      const cause = errcause.normalizeCause(body.cause);
      if (!code || !cause) return fail(res, 400, '缺少题号或错因');
      const sid = String(body.submissionId || '').trim();
      const note = String(body.note || '').slice(0, 200);

      /* 1) 同步提交记录：带 id 就改那一条，否则改这道题最近一次 */
      db.submissions = db.submissions || [];
      let sub = null;
      if (sid) sub = db.submissions.find((x) => x.id === sid && x.uid === user.id);
      if (!sub) {
        for (let i = db.submissions.length - 1; i >= 0; i--) {
          const x = db.submissions[i];
          if (x.uid === user.id && x.code === code) { sub = x; break; }
        }
      }
      if (sub) { sub.cause = cause; if (note) sub.causeNote = note; }

      /* 2) 同步 errLog：有 sid 就替换那一条，否则覆盖这道题最近一条，没有就补一条 */
      user.errLog = Array.isArray(user.errLog) ? user.errLog : [];
      let hit = -1;
      if (sub) hit = user.errLog.map((e) => e.sid).lastIndexOf(sub.id);
      if (hit < 0) {
        for (let i = user.errLog.length - 1; i >= 0; i--) {
          if (user.errLog[i].code === code) { hit = i; break; }
        }
      }
      if (hit >= 0) {
        user.errLog[hit].cause = cause;
        if (note) user.errLog[hit].note = note;
        if (sub) user.errLog[hit].sid = sub.id;
      } else {
        user.errLog.push({ code: code, cause: cause, note: note, score: sub ? sub.score : null, at: new Date().toISOString(), sid: sub ? sub.id : '', by: 'user' });
        if (user.errLog.length > 300) user.errLog = user.errLog.slice(-300);
      }

      /* 3) 错题卡上的「最近错因」也跟着改 */
      if (user.wrong && user.wrong[code]) {
        user.wrong[code].lastCause = cause;
        const hist = (user.wrong[code].causes || []);
        if (hist.length) hist[hist.length - 1].cause = cause;
        else hist.push({ cause: cause, note: note, at: new Date().toISOString() });
        user.wrong[code].causes = hist.slice(-10);
      }
      saveDb();
      return send(res, 200, { ok: true, code: code, cause: cause, label: errcause.labelOf(cause) });
    }

    /* ---- 错因分类表（前端渲染选项用，不需要登录） ---- */
    if (pathname === '/api/tutor/causes' && method === 'GET') {
      const since = Date.now() - 30 * DAY;
      const mine = user ? errcause.tally((user.errLog || []).filter((e) => Date.parse(e.at || '') >= since)) : [];
      return send(res, 200, { ok: true, taxonomy: errcause.CAUSES, mine: mine });
    }

    return false;
  }

  for (const p of ['/api/tutor', '/api/tutor/*']) router.all(p, handle);
};
