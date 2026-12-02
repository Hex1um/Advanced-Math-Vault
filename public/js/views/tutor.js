/* 深度导师：诊断 → 计划 → 讲 → 练 → 记，一条线走完
 *
 * 原来的错题本、分析、AI 出题、期末突击各管一段，用户要自己在四个页面之间拼「今天干什么」。
 * 这个视图只做编排：读 /api/tutor/overview 出诊断，生成计划，逐步执行（讲 / 练），
 * 练完把结果写回错题本（/api/tutor/record）。
 *
 * 设计参照 learnharness 的 measure → plan → teach → practice 四步，
 * 区别是不建知识图谱，直接用题库已有的主/子标签 + 三维评分 + FSRS 排期当「理解画像」。
 */
(function () {
  'use strict';

  const Views = window.Views = window.Views || {};
  const St = window.API.State;

  const CSS = ''
    + '.tr-wrap{display:grid;grid-template-columns:320px minmax(0,1fr);gap:18px;align-items:start}'
    + '@media(max-width:900px){.tr-wrap{grid-template-columns:1fr}}'
    + '.tr-side{display:flex;flex-direction:column;gap:12px}'
    + '.tr-card{background:var(--card,#161a20);border:1px solid var(--line,#2a2f39);border-radius:12px;padding:14px 16px}'
    + '.tr-card h3{margin:0 0 10px;font-size:14px;letter-spacing:.02em;color:var(--fg,#e8eaed);font-weight:600}'
    + '.tr-kpis{display:flex;gap:14px;flex-wrap:wrap}'
    + '.tr-kpi{flex:1;min-width:74px}'
    + '.tr-kpi b{display:block;font-size:20px;line-height:1.2;color:var(--fg,#e8eaed)}'
    + '.tr-kpi span{font-size:11px;color:var(--dim,#8b93a1)}'
    + '.tr-weak{margin:10px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}'
    + '.tr-weak li{display:flex;align-items:center;gap:8px;font-size:13px}'
    + '.tr-weak .tag{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.tr-weak .n{font-size:11px;color:var(--dim,#8b93a1)}'
    + '.tr-mini{border:1px solid var(--line,#2a2f39);background:transparent;color:inherit;border-radius:6px;'
    + 'font-size:11px;padding:2px 7px;cursor:pointer}'
    + '.tr-mini:hover{border-color:var(--accent,#6ea8fe);color:var(--accent,#6ea8fe)}'
    + '.tr-main{display:flex;flex-direction:column;gap:12px;min-width:0}'
    + '.tr-stream{display:flex;flex-direction:column;gap:12px;min-height:220px}'
    + '.tr-msg{border-radius:12px;padding:12px 14px;max-width:100%;font-size:14px;line-height:1.75}'
    + '.tr-msg.tr-tutor{background:var(--card,#161a20);border:1px solid var(--line,#2a2f39)}'
    + '.tr-msg.tr-me{background:rgba(110,168,254,.12);border:1px solid rgba(110,168,254,.35);align-self:flex-end}'
    + '.tr-msg h4{margin:0 0 6px;font-size:13px;color:var(--accent,#6ea8fe);font-weight:600}'
    + '.tr-steps{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}'
    + '.tr-step{border:1px solid var(--line,#2a2f39);border-radius:10px;padding:10px 12px;display:flex;gap:10px;align-items:flex-start}'
    + '.tr-step.done{opacity:.55}'
    + '.tr-step .idx{width:20px;height:20px;border-radius:50%;background:rgba(110,168,254,.15);color:var(--accent,#6ea8fe);'
    + 'display:flex;align-items:center;justify-content:center;font-size:11px;flex:none;margin-top:2px}'
    + '.tr-step .body{flex:1;min-width:0}'
    + '.tr-step .body b{display:block;font-size:13px;font-weight:600;margin-bottom:2px}'
    + '.tr-step .why{font-size:12px;color:var(--dim,#8b93a1);line-height:1.5}'
    + '.tr-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}'
    + '.tr-btn{border:1px solid var(--line,#2a2f39);background:var(--card,#161a20);color:inherit;border-radius:8px;'
    + 'padding:6px 12px;font-size:13px;cursor:pointer}'
    + '.tr-btn:hover{border-color:var(--accent,#6ea8fe)}'
    + '.tr-btn.primary{background:var(--accent,#6ea8fe);border-color:var(--accent,#6ea8fe);color:#0b1016;font-weight:600}'
    + '.tr-drill{display:grid;gap:10px}'
    + '.tr-q{border:1px solid var(--line,#2a2f39);border-radius:10px;padding:10px 12px}'
    + '.tr-q .meta{font-size:11px;color:var(--dim,#8b93a1);display:flex;gap:8px;flex-wrap:wrap;margin-bottom:4px}'
    + '.tr-q .stem{font-size:13px;line-height:1.7}'
    + '.tr-grade{display:flex;gap:6px;margin-top:8px;align-items:center;font-size:12px;color:var(--dim,#8b93a1)}'
    + '.tr-empty{color:var(--dim,#8b93a1);font-size:13px;padding:18px 0;text-align:center}'
    + '.tr-login{color:var(--dim,#8b93a1);font-size:13px}';

  function el(tag, cls, html) {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html != null) d.innerHTML = html;
    return d;
  }

  function kpi(v, label) {
    return '<div class="tr-kpi"><b>' + v + '</b><span>' + window.Md.esc(label) + '</span></div>';
  }

  function renderDiag(box, data) {
    if (!data || data.guest) {
      box.innerHTML = '<h3>诊断</h3><div class="tr-login">登录后这里会显示：错题到期数、近 30 天正确率、最弱考点。</div>';
      return;
    }
    const acc = data.recent && data.recent.acc;
    const weak = (data.weak || []).slice(0, 5);
    box.innerHTML = '<h3>诊断</h3>'
      + '<div class="tr-kpis">'
      + kpi(data.wrong.total, '错题本')
      + kpi(data.wrong.due, '今天到期')
      + kpi(acc == null ? '—' : acc + '%', '近 30 天正确率')
      + '</div>'
      + (weak.length
        ? '<ul class="tr-weak">' + weak.map((w) =>
          '<li><span class="tag">' + window.Md.esc(w.tag) + '</span>'
          + '<span class="n">×' + (w.wrong + w.low) + '</span>'
          + '<button class="tr-mini" data-teach="' + window.Md.esc(w.tag) + '">讲</button>'
          + '<button class="tr-mini" data-drill="' + window.Md.esc(w.tag) + '">练</button></li>').join('') + '</ul>'
        : '<div class="tr-login" style="margin-top:10px">还没有错题。做几道题，导师就有依据了。</div>');

    box.querySelectorAll('[data-teach]').forEach((b) => {
      b.onclick = () => teach(b.getAttribute('data-teach'));
    });
    box.querySelectorAll('[data-drill]').forEach((b) => {
      b.onclick = () => drill(b.getAttribute('data-drill'));
    });
  }

  let streamEl = null;
  let rootWrap = null;

  function pushMsg(kind, html, title) {
    if (!streamEl) return null;
    const m = el('div', 'tr-msg ' + (kind === 'me' ? 'tr-me' : 'tr-tutor'), (title ? '<h4>' + window.Md.esc(title) + '</h4>' : '') + html);
    streamEl.appendChild(m);
    m.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return m;
  }

  async function teach(tag) {
    pushMsg('me', '讲讲「' + window.Md.esc(tag) + '」');
    const holder = pushMsg('tutor', '<div class="tr-empty">导师在组织语言…</div>', tag);
    try {
      const r = await window.API.post('/api/tutor/teach', { tag: tag });
      const body = window.Md.render(r.text || '（没有拿到讲解）');
      holder.innerHTML = (r.by && r.by !== 'local'
        ? '<h4>' + window.Md.esc(tag) + '</h4>'
        : '<h4>' + window.Md.esc(tag) + ' <span class="tr-mini">本地讲解</span></h4>') + body;
      if (window.Md.renderMath) window.Md.renderMath(holder);
    } catch (e) {
      holder.innerHTML = '<h4>' + window.Md.esc(tag) + '</h4><div class="tr-empty">讲解失败：' + window.Md.esc(window.API.describe ? window.API.describe(e) : e.message) + '</div>';
    }
  }

  async function drill(tag) {
    pushMsg('me', '练几道「' + window.Md.esc(tag) + '」');
    const holder = pushMsg('tutor', '<div class="tr-empty">从题库挑题…</div>', '练习：' + tag);
    let items = [];
    try {
      const r = await window.API.post('/api/tutor/drill', { tag: tag, count: 4 });
      items = r.items || [];
    } catch (e) { /* 下面统一处理空列表 */ }

    if (!items.length) {
      holder.innerHTML = '<h4>练习：' + window.Md.esc(tag) + '</h4><div class="tr-empty">这个考点暂时没有可用的题。</div>';
      return;
    }
    holder.innerHTML = '<h4>练习：' + window.Md.esc(tag) + '</h4><div class="tr-drill">' + items.map((q) =>
      '<div class="tr-q" data-code="' + window.Md.esc(q.code) + '">'
      + '<div class="meta"><b>' + window.Md.esc(q.code) + '</b><span>' + window.Md.esc((q.tags || []).join(' / ')) + '</span>'
      + '<span>难度 ' + (q.difficulty || '-') + '</span><span>提示 ' + (q.hintCount || 0) + ' 条</span></div>'
      + '<div class="stem">' + window.Md.render(q.excerpt || q.title || '') + '</div>'
      + '<div class="tr-btns"><a class="tr-btn" href="#/problem/' + encodeURIComponent(q.code) + '">去做这道题</a></div>'
      + '<div class="tr-grade">这次做得怎样：'
      + '<button class="tr-mini" data-score="90">会了</button>'
      + '<button class="tr-mini" data-score="60">半懂</button>'
      + '<button class="tr-mini" data-score="30">不会</button>'
      + '</div></div>').join('') + '</div>';

    if (window.Md.renderMath) window.Md.renderMath(holder);
    holder.querySelectorAll('.tr-q').forEach((card) => {
      const code = card.getAttribute('data-code');
      card.querySelectorAll('[data-score]').forEach((b) => {
        b.onclick = async () => {
          const score = Number(b.getAttribute('data-score'));
          try {
            await window.API.post('/api/tutor/record', { code: code, score: score });
            card.style.opacity = '.5';
            card.querySelectorAll('[data-score]').forEach((x) => { x.disabled = true; });
            window.UI.toast('已记下：' + code + ' ' + score + ' 分', 'ok');
            refreshDiag();
          } catch (e) {
            window.UI.toast('记录失败：' + (window.API.describe ? window.API.describe(e) : e.message), 'err');
          }
        };
      });
    });
  }

  const state = { overview: null, plan: null };

  async function refreshDiag() {
    const box = rootWrap && rootWrap.querySelector('#trDiag');
    if (!box) return;
    try {
      state.overview = await window.API.get('/api/tutor/overview');
      renderDiag(box, state.overview);
    } catch (e) {
      box.innerHTML = '<h3>诊断</h3><div class="tr-login">读不到你的数据：' + window.Md.esc(e.message) + '</div>';
    }
  }

  function renderPlan(box) {
    if (!state.plan) {
      box.innerHTML = '<h3>今日计划</h3>'
        + '<div class="tr-login">按「复习 → 讲 → 练 → 收尾」排一条线，点击生成。</div>'
        + '<div class="tr-btns"><button class="tr-btn primary" id="trMake">生成今日计划（30 分钟）</button></div>';
      box.querySelector('#trMake').onclick = makePlan;
      return;
    }
    const p = state.plan;
    box.innerHTML = '<h3>今日计划 <span class="tr-mini">' + (p.started || 0) + ' 分钟</span></h3>'
      + '<ul class="tr-steps">' + (p.steps || []).map((s, i) =>
        '<li class="tr-step" data-i="' + i + '"><span class="idx">' + (i + 1) + '</span>'
        + '<div class="body"><b>' + window.Md.esc(s.title) + '</b>'
        + '<div class="why">' + window.Md.esc(s.why) + '</div>'
        + '<div class="tr-btns">' + stepButtons(s) + '</div></div></li>').join('') + '</ul>'
      + '<div class="tr-btns"><button class="tr-btn" id="trRemake">换一份</button></div>';

    box.querySelector('#trRemake').onclick = makePlan;
    box.querySelectorAll('.tr-step').forEach((li) => {
      const s = p.steps[Number(li.getAttribute('data-i'))];
      const t = li.querySelector('[data-do="teach"]');
      if (t) t.onclick = () => teach(s.tag);
      const d = li.querySelector('[data-do="drill"]');
      if (d) d.onclick = () => drill(s.tag);
      const r = li.querySelector('[data-do="review"]');
      if (r) r.onclick = () => {
        pushMsg('tutor', '这 ' + s.codes.length + ' 道到期错题：' + s.codes.map((c) =>
          '<a class="tr-mini" href="#/problem/' + encodeURIComponent(c) + '">' + window.Md.esc(c) + '</a>').join(' '), '复习');
      };
    });
  }

  function stepButtons(s) {
    if (s.kind === 'review') return '<button class="tr-btn" data-do="review">看这次要复习的题</button>';
    if (s.kind === 'teach') return '<button class="tr-btn primary" data-do="teach">开始讲</button>';
    if (s.kind === 'drill') return '<button class="tr-btn" data-do="drill">抽题来练</button>';
    return '';
  }

  async function makePlan() {
    const box = rootWrap.querySelector('#trPlan');
    box.innerHTML = '<h3>今日计划</h3><div class="tr-empty">正在排…</div>';
    try {
      state.plan = await window.API.post('/api/tutor/plan', { minutes: 30 });
    } catch (e) {
      box.innerHTML = '<h3>今日计划</h3><div class="tr-login">生成失败：' + window.Md.esc(e.message) + '</div>';
      return;
    }
    renderPlan(box);
    pushMsg('tutor', '今天的线是这样：' + (state.plan.steps || []).map((s) => window.Md.esc(s.title)).join(' → ')
      + '。先从第一步开始，做完点下一步。', '导师');
  }

  Views.tutor = function (root, params) {
    const style = el('style', null, CSS);
    root.appendChild(style);

    const wrap = el('section', 'tr-wrap');
    wrap.innerHTML = ''
      + '<aside class="tr-side">'
      + '  <div class="tr-card" id="trDiag"><h3>诊断</h3><div class="tr-empty">读取中…</div></div>'
      + '  <div class="tr-card" id="trPlan"><h3>今日计划</h3></div>'
      + '</aside>'
      + '<main class="tr-main">'
      + '  <div class="tr-card" style="padding:0;border:0;background:transparent">'
      + '    <div class="tr-stream" id="trStream"></div>'
      + '  </div>'
      + '</main>';
    root.appendChild(wrap);
    rootWrap = wrap;
    streamEl = wrap.querySelector('#trStream');

    if (params && params.pack) {
      pushMsg('tutor', '从期末突击「' + window.Md.esc(params.pack) + '」过来的。先看左侧诊断，再生成今天的计划；'
        + '想直接练某一章，就用左侧「最弱考点」里的「讲 / 练」，或者回科目包点考点进入。', '导师');
    } else {
      pushMsg('tutor', '我是你的导师。左边是诊断与今日计划，右边是讲解与练习记录。'
        + '先点「生成今日计划」，我们按复习 → 讲 → 练走一遍；每练完一道，点「会了 / 半懂 / 不会」，我会记进错题本。', '导师');
    }

    refreshDiag();
    renderPlan(wrap.querySelector('#trPlan'));
    /* 从期末突击「交给导师」跳进来时，直接把那个考点讲起来 */
    if (params && params.tag) teach(params.tag);

    return function cleanup() {
      root.innerHTML = '';
      rootWrap = null;
      streamEl = null;
      state.overview = null;
      state.plan = null;
    };
  };
})();
