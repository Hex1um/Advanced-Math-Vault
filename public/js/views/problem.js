/* 题目详情 */
(function () {
  'use strict';

  const Views = window.Views = window.Views || {};
  const St = window.API.State;

  function hintBlock(hints, title) {
    const tip = title ? '<div class="hint-title">思路提示：' + window.Md.esc(title) + '</div>' : '';
    if (!hints || !hints.length) {
      return '<div class="hints"><h4>提示</h4>' + tip + '</div>';
    }
    return '<div class="hints"><h4>分层提示（点一次开一层）</h4>' + tip + '<ol id="hintList">'
      + hints.map(function (h, i) {
        return '<li data-i="' + i + '" style="display:' + (i === 0 ? 'list-item' : 'none') + '">' + window.Md.inlineTex(h) + '</li>';
      }).join('')
      + '</ol><button class="btn btn-sm btn-ghost" id="nextHint" style="margin-top:8px">'
      + (hints.length > 1 ? '再看一层提示' : '提示已全部展开') + '</button></div>';
  }


  /* 提交解题过程：AI 逐步核对，指出出错的位置 */
  function openAnswerModal(p, rules, onPassed) {
    const el = document.createElement('div');
    el.innerHTML =
      '<div class="judge-problem">'
      + '<div class="jp-head"><span class="code">' + p.code + '</span>'
      + '<span class="t" id="jpTitle"></span></div>'
      + '<div class="jp-body md" id="jpStmt"></div>'
      + '<button type="button" class="jp-fold" id="jpFold">收起题目</button>'
      + '</div>'
      + '<div class="judge-tip">AI 按 <b>0-100</b> 打分并指出错在哪一步。'
      + '<b>思路 + 正确答案直接给 100 分</b>（中间跳步、省略验算都不扣分）；'
      + '<b>只交正确答案</b>给 80 分；<b>答案错误</b>会大幅扣分。</div>'
      + '<div class="seg" id="modeSeg" style="margin-bottom:12px">'
      + '<button type="button" data-mode="process" class="active">写思路 + 答案</button>'
      + '<button type="button" data-mode="answer">只交答案</button></div>'
      + '<div id="historyBox"></div>'
      + '<div class="field"><label>解题过程</label>'
      + '<textarea id="ansProcess" rows="8" placeholder="例如：&#10;1. 令 t=√x，则 x=t²，dx=2t dt&#10;2. 原式 = 2∫t e^t dt&#10;3. 分部积分 = 2(t-1)e^t + C&#10;4. 回代得 2(√x-1)e^{√x}+C"></textarea>'
      + '<div class="tip">公式可以直接写 LaTeX（如 <code>\\frac{1}{2}</code>）或普通写法（如 <code>1/2</code>、<code>sqrt(x)</code>）。</div></div>'
      + '<div class="field"><label>或者上传过程照片（可选）</label>'
      + '<input type="file" id="ansFile" accept="image/*" style="display:none" />'
      + '<div class="upload-row"><button type="button" class="btn btn-sm" id="pickImg">选择图片</button>'
      + '<span class="small muted" id="imgHint">读图片需要支持视觉的模型（在右上「设置」里配置）</span></div>'
      + '<div id="imgPreview"></div></div>'
      + '<div class="judge-actions"><button class="btn btn-primary" id="judgeBtn">提交批改</button>'
      + '<span class="small muted">答错可以改完再交，不限次数</span></div>'
      + '<div id="judgeResult"></div>';

    /* 防丢稿：长解答写到一半刷新/误关不再归零（7 天有效，提交成功即清除） */
    const DRAFT_KEY = 'answer:' + p.code;
    let unbindDraft = function () {};
    const m = window.UI.modal({ title: '提交解题过程 · ' + p.code, sub: '答案正确 + 写了思路即可满分，跳步不扣分', body: el, wide: true });
    if (window.MathKey) window.MathKey.attachAll(el, { subject: (p && p.subject) || window.API.State.subject });
    if (window.DraftStore) {
      unbindDraft = window.DraftStore.bindTextarea(el.querySelector('#ansProcess'), DRAFT_KEY, function () {
        window.UI.toast('已恢复上次未提交的草稿', 'ok');
      });
    }

    /* 弹窗里回显题干，做题时不用来回切页面 */
    const jpTitle = el.querySelector('#jpTitle');
    const jpStmt = el.querySelector('#jpStmt');
    if (jpTitle) jpTitle.innerHTML = window.Md.inlineTex(p.title || p.code);
    if (jpStmt) window.Md.render(jpStmt, p.statement || '');
    const jpFold = el.querySelector('#jpFold');
    if (jpFold) {
      jpFold.addEventListener('click', function () {
        const hidden = jpStmt.style.display === 'none';
        jpStmt.style.display = hidden ? '' : 'none';
        jpFold.textContent = hidden ? '收起题目' : '展开题目';
      });
    }
    const resultBox = el.querySelector('#judgeResult');
    let image = '';
    let mode = 'process';

    window.API.get('/api/problems/' + p.code + '/history').then(function (h) {
      const box = el.querySelector('#historyBox');
      if (!box || !h.items || !h.items.length) return;
      box.innerHTML = '<details class="history-box"><summary>你之前交过 ' + h.items.length + ' 次'
        + (h.best ? '（最高 ' + h.best + ' 分）' : '') + '，点开看记录</summary>'
        + h.items.map(function (it) {
          return '<div class="hist-item"><div class="hist-top"><span>' + window.UI.fmtDate(it.at) + '</span>'
            + '<span class="tag">' + it.score + ' 分</span>'
            + '<span class="small muted">' + (it.mode === 'answer' ? '只交答案' : '思路+答案') + '</span></div>'
            + (it.comment ? '<div class="hist-comment md">' + window.Md.inlineTex(String(it.comment).slice(0, 120)) + '</div>' : '')
            + (it.process ? '<div class="hist-proc">' + window.Md.esc(String(it.process).slice(0, 140)) + '</div>' : '')
            + '</div>';
        }).join('') + '</details>';
      window.Md.renderMath(box);
    }).catch(function () {});

    el.querySelectorAll('#modeSeg [data-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        mode = b.dataset.mode;
        el.querySelectorAll('#modeSeg [data-mode]').forEach(function (x) { x.classList.toggle('active', x === b); });
        const ta = el.querySelector('#ansProcess');
        ta.rows = mode === 'answer' ? 2 : 8;
        ta.placeholder = mode === 'answer'
          ? '只写最终答案，比如 $x-\\ln(3e^{x}+1)+C$（答对得 80 分）'
          : '写清思路和最终答案即可，跳步不扣分：换元、分部积分、回代…';
        el.querySelector('#judgeBtn').textContent = mode === 'answer' ? '提交答案评分' : '提交批改';
      });
    });

    el.querySelector('#pickImg').addEventListener('click', function () {
      el.querySelector('#ansFile').click();
    });

    el.querySelector('#ansFile').addEventListener('change', function (ev) {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        const img = new Image();
        img.onload = function () {
          const max = 1400;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * scale);
          cv.height = Math.round(img.height * scale);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          image = cv.toDataURL('image/jpeg', 0.85);
          el.querySelector('#imgPreview').innerHTML = '<img src="' + image + '" class="judge-img" alt="过程预览" />';
          el.querySelector('#imgHint').textContent = window.OCR && window.OCR.hasVisionModel()
            ? '已选择图片，提交后交给视觉模型批改'
            : '已选择图片，提交时先用 OCR 转成文字，再交给 AI 批改（公式建议手动核对）';
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

    el.querySelector('#judgeBtn').addEventListener('click', async function () {
      const btn = this;
      // 进请求前先记住按钮原文案（答案是「提交答案评分」、批改是「提交批改」），
      // 结束时恢复它，而不是硬编码回「提交批改」——模式不同，文案本来就不一样。
      const idleText = btn.textContent;
      let process = el.querySelector('#ansProcess').value.trim();
      const answerOnly = mode === 'answer';
      if (!process && !image) { window.UI.toast(answerOnly ? '写下答案' : '把解题过程写下来，或者传张照片', 'err'); return; }
      if (!answerOnly && process && process.length < 20) { window.UI.toast('过程太短了，写清关键几步（至少 20 字）', 'err'); return; }

      // 图片 + 没有视觉模型：先在浏览器里 OCR，把识别文字作为过程交给 AI
      const hasVision = window.OCR ? window.OCR.hasVisionModel() : false;
      let sendImage = image;
      if (image && !hasVision) {
        btn.disabled = true;
        btn.textContent = '识别图片中…';
        resultBox.innerHTML = '<div class="judge-result pending"><span class="spinner"></span>没有视觉模型，先用 OCR 把图片转成文字（首次需下载识别组件）…</div>';
        try {
          let text = window.OCR.tidy(await window.OCR.imageToText(image, function (pct, stage) {
            btn.textContent = (stage || '识别中') + ' ' + pct + '%';
          }));
          if (!text) throw new Error('图片里没识别到文字，请改用文字输入或配置视觉模型');
          // OCR 只认字形，公式结构要靠 AI 补回来
          btn.textContent = '规范化公式…';
          try {
            text = await window.OCR.polishWithAI(text, { problem: p.title, llm: window.UI.llmConfig() });
          } catch (e2) { /* 规范化失败就用原始识别结果 */ }
          process = process ? (process + '\n\n【图片识别】\n' + text) : text;
          el.querySelector('#ansProcess').value = process;
          el.querySelector('#imgHint').textContent = '已 OCR 并规范化（公式请再核对一遍）；下面文字会交给 AI 批改';
          sendImage = ''; // 识别成了文字，不再把图片发给不支持视觉的模型
          window.UI.toast('OCR 完成，请核对公式后提交', 'ok');
        } catch (e) {
          resultBox.innerHTML = '<div class="judge-result wrong">OCR 失败：' + window.Md.esc(e.message)
            + '<br/>可以配置支持视觉的模型（gpt-4o / qwen-vl 等），或把过程手打成文字。</div>';
          btn.disabled = false;
          btn.textContent = idleText;
          return;
        }
      }

      if (!answerOnly && process && process.length < 20) { window.UI.toast('识别出的文字太短，请补充过程', 'err'); btn.disabled = false; btn.textContent = idleText; return; }
      btn.disabled = true;
      btn.textContent = '批改中…';
      resultBox.innerHTML = '<div class="judge-result pending"><span class="spinner"></span>正在逐步核对…（免费通道排队时可能要十几秒）</div>';
      try {
        const res = await window.API.post('/api/problems/' + p.code + '/answer', {
          process: process,
          answer: answerOnly ? process : undefined,
          mode: answerOnly ? 'answer' : 'process',
          image: sendImage || undefined,
          llm: (window.UI.visionConfig ? window.UI.visionConfig() : window.UI.llmConfig())
        });
        renderJudge(res);
        /* 交卷会改变「做题数 / 平均分」等统计，顺手让标签与统计对一次版本号 */
        if (window.MV_REFRESH_META) window.MV_REFRESH_META();
        if (res && res.verdict && res.verdict !== 'unclear' && window.DraftStore) window.DraftStore.clear(DRAFT_KEY);
      } catch (e) {
        resultBox.innerHTML = '<div class="judge-result wrong">提交失败：' + window.Md.esc(e.message) + '</div>';
      } finally {
        btn.disabled = false;
        btn.textContent = idleText;
      }
    });

    function renderJudge(res) {
      const map = {
        correct: ['correct', '通过'],
        partial: ['partial', '部分正确'],
        wrong: ['wrong', '不正确'],
        unclear: ['unclear', '暂时判不了']
      };
      const meta = map[res.verdict] || map.unclear;
      const scoreTxt = typeof res.score === 'number' ? res.score + ' / 100' : '';
      let html = '<div class="judge-result ' + (res.passed ? 'correct' : meta[0]) + '"><b>' + (res.passed ? '通过' : meta[1]) + '</b>'
        + (scoreTxt ? '<span class="judge-score">' + scoreTxt + '</span>' : '')
        + (res.verdict !== 'unclear' ? '<span class="small muted">通过线 ' + (res.passLine || 80) + '</span>' : '')
        + (res.judgedBy ? '<span class="judged-by">阅卷：' + window.Md.esc(res.judgedBy) + '</span>' : '')
        + '</div>';

      /* 物理题：把「单位/量纲预检」单独提出来，学生一眼能分清是量纲错还是算错 */
      if (res.unitCheck && res.unitCheck.detail) {
        const uc = res.unitCheck;
        const cls = uc.ok ? 'ok' : (uc.verdict === 'unitUnknown' || uc.verdict === 'valueOff' ? 'warn' : 'bad');
        const head = uc.ok ? '量纲与单位核对通过' : (uc.verdict === 'dimensionMismatch' ? '量纲不一致' : '单位/数值核对未通过');
        html += '<div class="unit-check ' + cls + '"><b>' + head + '</b>　' + window.Md.esc(uc.detail)
          + (Array.isArray(uc.warnings) && uc.warnings.length ? '<div class="small muted">' + window.Md.esc(uc.warnings.join('；')) + '</div>' : '')
          + '</div>';
      }

      if (res.comment) html += '<div class="judge-comment md">' + window.Md.inlineTex(res.comment) + '</div>';

      if (Array.isArray(res.errors) && res.errors.length) {
        html += '<div class="judge-errors"><div class="je-head">问题在这儿</div><ol>'
          + res.errors.map(function (x) { return '<li>' + window.Md.inlineTex(String(x)) + '</li>'; }).join('')
          + '</ol></div>';
      } else if (res.passed) {
        html += '<div class="judge-extra">过程没挑出问题。</div>';
      }

      /* 错因：阅卷模型（或关键词推断）给出的分类，学生可以直接改；
         改完写进 errLog，导师的错因分布与练法会跟着变。 */
      if (res.cause || (!res.passed && res.verdict !== 'unclear')) {
        const CAUSES = [['concept', '概念不清'], ['strategy', '没思路'], ['method', '方法选错'], ['formula', '公式记错'],
          ['calc', '计算失误'], ['sign', '符号错'], ['reading', '审题偏差'], ['step', '步骤不严']];
        html += '<div class="judge-extra" id="causeRow" data-code="' + window.Md.esc(p.code) + '" data-sid="' + window.Md.esc(res.submissionId || '') + '">'
          + '错因：<b id="causeNow">' + window.Md.esc(res.causeLabel || '未判定') + '</b>'
          + (res.causeAdvice ? '<span class="muted" style="margin-left:8px">' + window.Md.esc(res.causeAdvice) + '</span>' : '')
          + '　<select class="control" id="causePick" style="max-width:132px">'
          + '<option value="">改一下…</option>'
          + CAUSES.map(function (c) {
            return '<option value="' + c[0] + '"' + (res.cause === c[0] ? ' selected' : '') + '>' + c[1] + '</option>';
          }).join('')
          + '</select></div>';
      }

      const bits = [];
      if (res.attempt) bits.push('第 ' + res.attempt + ' 次提交');
      if (res.isBest) bits.push('刷新了你的最高分');
      if (typeof res.myBest === 'number') bits.push('我的最高 ' + res.myBest);
      if (typeof res.avgScore === 'number') bits.push('全站平均 ' + res.avgScore);
      if (bits.length) html += '<div class="judge-extra">' + bits.join(' · ') + '</div>';

      if (res.passed) {
        if (res.already) html += '<div class="judge-extra">这道题之前已经通过了。</div>';
        else {
          html += '<div class="judge-extra">+' + res.gained + ' 经验 · 当前 Lv.' + res.level.level + '，总经验 ' + res.exp + '</div>';
          onPassed(res);
        }
      } else if (res.verdict === 'partial' || res.verdict === 'wrong') {
        /* 错题本改成手动收录：判错不再自动进本，这里给一个一键入口。
           旧后端（没有 features.wrongbookManual）仍是自动收录，就照旧提示，
           避免前后端版本不一致时出现点了没反应的死按钮。 */
        const manual = !!(window.MV_FEATURES && window.MV_FEATURES.wrongbookManual);
        html += '<div class="judge-extra">' + (typeof res.score === 'number' && res.score < 80 ? '差一点就到 80 了，改完再交一次。' : '')
          + (manual
            ? '<button class="btn btn-sm" id="addWrongBtn" data-code="' + window.Md.esc(p.code) + '">加入错题本</button>'
              + '<span class="muted" style="margin-left:8px">错题本不再自动收录</span>'
            : '这题已进错题本。')
          + '</div>';
        if (res.appealable && res.submissionId) {
          html += '<div class="judge-extra"><button class="btn btn-sm" id="appealBtn" data-sid="' + res.submissionId + '">'
            + '对判分有异议？申请人工复核</button></div>';
        }
      } else {
        html += '<div class="judge-extra">可以再交一次，或者点「查看答案」自己对照。</div>';
      }

      resultBox.innerHTML = html;
      window.Md.renderMath(resultBox);
      const apBtn = resultBox.querySelector('#appealBtn');
      if (apBtn) apBtn.addEventListener('click', function () { openAppealModal(p, apBtn.dataset.sid); });
      /* 改错因：选完立刻覆盖，导师那边的分布同步更新 */
      const causeSel = resultBox.querySelector('#causePick');
      if (causeSel) {
        causeSel.addEventListener('change', function () {
          const row = resultBox.querySelector('#causeRow');
          if (!causeSel.value || !row) return;
          causeSel.disabled = true;
          window.API.post('/api/tutor/cause', {
            code: row.dataset.code, cause: causeSel.value, submissionId: row.dataset.sid || ''
          }).then(function (d) {
            const now = resultBox.querySelector('#causeNow');
            if (now && d && d.label) now.textContent = d.label;
            window.UI.toast('错因已改为「' + ((d && d.label) || '') + '」', 'ok');
            causeSel.disabled = false;
          }).catch(function (e) {
            causeSel.disabled = false;
            window.UI.toast((e && e.message) || '改错因失败', 'err');
          });
        });
      }

      const awBtn = resultBox.querySelector('#addWrongBtn');
      if (awBtn) awBtn.addEventListener('click', function () {
        const code = awBtn.dataset.code;
        awBtn.disabled = true;
        awBtn.textContent = '加入中…';
        window.API.post('/api/wrongbook/' + code, {}).then(function (d) {
          awBtn.textContent = d && d.existed ? '已在错题本' : '已加入错题本';
          window.UI.toast(d && d.existed ? '这道题本来就在错题本里' : '已加入错题本', 'ok');
        }).catch(function (e) {
          awBtn.disabled = false;
          awBtn.textContent = '加入错题本';
          window.UI.toast((e && e.message) || '加入失败', 'err');
        });
      });
      if (res.passed && !res.already) {
        setTimeout(function () { window.UI.toast('通过，' + res.score + ' 分，+' + (res.gained || 0) + ' 经验', 'ok'); }, 200);
      }
    }
  }

  /* 每道题自己的讨论区：发帖可带图，AI 会自动回一条 */
  /* 判分申诉：写清理由 → 转管理员人工复核 */
  function openAppealModal(p, submissionId) {
    if (!window.UI.requireLogin(null, '登录后才能申请复核')) return;
    const el = document.createElement('div');
    el.innerHTML = '<div class="judge-tip">AI 判分可能误判。写清你认为哪儿判错了，管理员会人工核对，改判结果会记在你的反馈里。</div>'
      + '<div class="field"><label>申诉理由</label>'
      + '<textarea id="apReason" rows="5" placeholder="例如：第 2 步换元后的上下限我写对了，AI 认成了 0 到 1；最终答案与标准答案一致。"></textarea></div>'
      + '<div class="judge-actions"><button class="btn btn-primary" id="apSend">提交申诉</button>'
      + '<span class="small muted">同一份提交只会生成一条申诉</span></div>'
      + '<div id="apResult"></div>';
    window.UI.modal({ title: '申请人工复核 · ' + p.code, sub: '提交后进入管理员待办', body: el, wide: false });
    const btn = el.querySelector('#apSend');
    btn.addEventListener('click', async function () {
      const reason = (el.querySelector('#apReason').value || '').trim();
      const box = el.querySelector('#apResult');
      if (reason.length < 6) { box.innerHTML = '<div class="judge-result wrong">理由至少 6 个字</div>'; return; }
      btn.disabled = true; btn.textContent = '提交中…';
      try {
        const r = await window.API.post('/api/submissions/appeal', { submissionId: submissionId, reason: reason });
        box.innerHTML = '<div class="judge-result correct">' + window.Md.esc(r.message || '已提交') + '</div>';
        window.UI.toast('申诉已提交', 'ok');
      } catch (e) {
        box.innerHTML = '<div class="judge-result wrong">' + window.Md.esc(e.message) + '</div>';
      } finally { btn.disabled = false; btn.textContent = '提交申诉'; }
    });
  }


  /* 题目反馈：先经 AI 审阅，再转管理员 */
  function openFeedbackModal(p) {
    if (!window.UI.requireLogin(null, '登录后才能提交题目反馈')) return;
    const el = document.createElement('div');
    const types = [
      ['wrong_answer', '答案/解析有误'], ['wrong_statement', '题干有误'],
      ['score', '评分不合理'], ['tags', '标签不准确'], ['other', '其他问题']
    ];
    el.innerHTML =
      '<p class="small muted" style="margin:0 0 12px">反馈会先由 AI 审阅归类，再转交管理员。请写清具体是哪一步、哪一处有问题。</p>'
      + '<div class="field"><label>反馈类型</label><select id="fbType">'
      + types.map(function (t) { return '<option value="' + t[0] + '">' + t[1] + '</option>'; }).join('')
      + '</select></div>'
      + '<div class="field"><label>反馈内容（至少 6 字）</label><textarea id="fbContent" rows="6" placeholder="例如：解析第二步把 $\\sqrt{x^2+1}$ 写成了 $x+1$，这里应该有条件限制……"></textarea></div>'
      + '<div class="field"><label>附图中说明（选填，直接传图请使用答疑区）</label><input id="fbImageDesc" placeholder="例如：截图第 3 行公式与题库不一致" maxlength="200" /></div>'
      + '<div id="fbMsg" class="form-error"></div>'
      + '<div style="display:flex;gap:10px;margin-top:12px"><button class="btn btn-primary" id="fbSend">提交反馈</button>'
      + '<button class="btn" id="fbMine">查看我的反馈</button></div>'
      + '<div id="fbMineList" style="margin-top:14px"></div>';
    const m = window.UI.modal({ title: '反馈题目 · ' + p.code, sub: 'AI 先审阅，再转管理员', body: el, wide: true });
    if (window.MathKey) window.MathKey.attachAll(el);

    function loadMine() {
      window.API.get('/api/problems/' + p.code + '/feedback').then(function (d) {
        const box = el.querySelector('#fbMineList');
        if (!d.items.length) { box.innerHTML = '<div class="small muted">你还没有反馈过这道题。</div>'; return; }
        box.innerHTML = '<div class="small muted" style="margin-bottom:6px">我的反馈</div>' + d.items.map(function (f) {
          const ai = f.ai;
          const badge = !ai ? '<span class="tag">AI 审阅中</span>'
            : '<span class="tag ' + (ai.valid === 'no' ? '' : 'gold') + '">' + window.Md.esc(ai.category || '已审阅') + '</span>';
          return '<div class="review-item" style="padding:10px 12px;margin-bottom:8px">'
            + badge + ' <span class="small muted">' + window.UI.fmtDate(f.createdAt) + '</span>'
            + '<div style="margin:6px 0">' + window.Md.esc(f.content) + '</div>'
            + (ai ? '<div class="small muted">AI 摘要：' + window.Md.esc(ai.summary) + '</div>' : '')
            + '</div>';
        }).join('');
      }).catch(function () {});
    }
    el.querySelector('#fbMine').addEventListener('click', loadMine);
    loadMine();

    el.querySelector('#fbSend').addEventListener('click', async function () {
      const btn = this;
      const content = el.querySelector('#fbContent').value.trim();
      const msg = el.querySelector('#fbMsg');
      if (content.length < 6) { msg.textContent = '反馈内容至少 6 个字'; return; }
      msg.textContent = '';
      btn.disabled = true;
      try {
        await window.API.post('/api/problems/' + p.code + '/feedback', {
          type: el.querySelector('#fbType').value,
          content: content,
          imageDesc: el.querySelector('#fbImageDesc').value.trim()
        });
        window.UI.toast('已提交，AI 审阅后会转给管理员', 'ok');
        el.querySelector('#fbContent').value = '';
        loadMine();
      } catch (e) {
        msg.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    });
  }

  function renderDiscussion(slot, code) {
    if (!slot) return;
    slot.innerHTML =
      '<div class="card discuss-card">'
      + '<div class="discuss-head"><h3>这道题的讨论</h3><span class="small muted" id="discussCount"></span>'
      + '<button class="btn btn-sm right" id="discussNew">发帖</button></div>'
      + '<div id="discussList"><div class="loading-row"><span class="spinner"></span>加载中…</div></div>'
      + '</div>';

    function load() {
      window.API.get('/api/forum?code=' + encodeURIComponent(code) + '&size=20').then(function (d) {
        const box = slot.querySelector('#discussList');
        slot.querySelector('#discussCount').textContent = d.total ? d.total + ' 条' : '还没有人讨论';
        if (!d.items.length) {
          box.innerHTML = '<div class="empty" style="padding:22px"><b>这里还空着</b>卡在哪一步，直接问。AI 会先回一条。</div>';
          return;
        }
        box.innerHTML = d.items.map(function (it) {
          return '<a class="discuss-item" href="#/post/' + it.id + '">'
            + '<span class="dt">' + window.Md.esc(it.title) + '</span>'
            + (it.image ? '<span class="tag">图</span>' : '')
            + '<span class="dmeta">' + window.Md.esc(it.authorName) + ' · ' + window.UI.timeAgo(it.createdAt)
            + ' · ' + it.replyCount + ' 回复</span></a>';
        }).join('');
      }).catch(function () {
        slot.querySelector('#discussList').innerHTML = '<div class="small muted" style="padding:12px">加载失败</div>';
      });
    }

    slot.querySelector('#discussNew').addEventListener('click', function () {
      if (!window.UI.requireLogin(null, '登录后才能发帖')) return;
      const el = document.createElement('div');
      el.innerHTML =
        '<div class="field"><label>标题</label><input id="dTitle" maxlength="100" placeholder="比如：第 2 步换元后上限怎么定" /></div>'
        + '<div class="field"><label>内容</label><textarea id="dBody" rows="5" placeholder="说清卡在哪一步、你试过什么"></textarea></div>'
        + '<div class="field"><label>配图（可选）</label>'
        + '<input type="file" id="dFile" accept="image/*" style="display:none" />'
        + '<div class="upload-row"><button type="button" class="btn btn-sm" id="dPick">选择图片</button>'
        + '<span class="small muted" id="dHint">手写过程拍照最直观</span></div><div id="dPreview"></div></div>'
        + '<div style="display:flex;justify-content:flex-end;gap:9px"><button class="btn btn-primary" id="dSend">发帖</button></div>';

      const m = window.UI.modal({ title: '发帖 · ' + code, body: el, wide: true });
      if (window.MathKey) window.MathKey.attachAll(el);
      let image = '';
      el.querySelector('#dPick').addEventListener('click', function () { el.querySelector('#dFile').click(); });
      el.querySelector('#dFile').addEventListener('change', function (ev) {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const rd = new FileReader();
        rd.onload = function () {
          const img = new Image();
          img.onload = function () {
            const max = 1400;
            const sc = Math.min(1, max / Math.max(img.width, img.height));
            const cv = document.createElement('canvas');
            cv.width = Math.round(img.width * sc);
            cv.height = Math.round(img.height * sc);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            image = cv.toDataURL('image/jpeg', 0.85);
            el.querySelector('#dPreview').innerHTML = '<img src="' + image + '" class="judge-img" alt="预览" />';
            el.querySelector('#dHint').textContent = '已选择图片';
          };
          img.src = String(rd.result);
        };
        rd.readAsDataURL(file);
      });

      el.querySelector('#dSend').addEventListener('click', async function () {
        const title = el.querySelector('#dTitle').value.trim();
        const bodyText = el.querySelector('#dBody').value.trim();
        if (title.length < 4) { window.UI.toast('标题至少 4 个字', 'err'); return; }
        if (bodyText.length < 6 && !image) { window.UI.toast('写点内容或传张图', 'err'); return; }
        this.disabled = true;
        try {
          await window.API.post('/api/forum', { title: title, body: bodyText || '见图', problemCode: code, image: image || undefined });
          window.UI.toast('已发布，AI 正在回复', 'ok');
          m.close();
          load();
        } catch (e) {
          window.UI.toast(e.message, 'err');
          this.disabled = false;
        }
      });
    });

    load();
  }

  Views.problem = function (el, params) {
    const code = String(params.code || '').toUpperCase();
    /* 直达链接（别人分享的 PHxxxx / HSxxxx）可能和本页当前学科不一致：
       不先对齐，顶栏会一直写「高等数学」，点回「题库」也进的是数学列表。
       编号前缀是确定的（PH=物理、HS=数学），用它判断比等详情返回更早、更省一次请求。 */
    const wantSubject = /^PH/.test(code) ? 'physics' : (/^HS/.test(code) ? 'math' : '');
    if (wantSubject && wantSubject !== window.API.State.subject) {
      window.API.State.setSubject(wantSubject, { silent: true, noRender: true });
    }
    el.innerHTML = '<div class="loading-row"><span class="spinner"></span>正在打开题目 ' + window.Md.esc(code) + '…</div>';

    window.API.get('/api/problems/' + code).then(function (data) {
      const p = data.problem;
      const solved = !!(p.mySolve && p.mySolve.done);
      const revealed = !!(p.mySolve && p.mySolve.revealed);
      /* 刷题上下文：仅当这道题就是刷题当前停留的题时才显示「跳过」，
         避免从题库/分享链接直接打开某题时也冒出刷题按钮。 */
      const pc = window.PracticeCtx ? window.PracticeCtx.load() : null;
      const inPractice = !!(pc && String(pc.current || '').toUpperCase() === String(p.code || '').toUpperCase());

      el.innerHTML =
        '<div class="crumbs"><a href="#/problems">题库</a><span class="sep">/</span><span class="mono">' + p.code + '</span></div>'
        + '<div class="detail-grid">'
        + '<div class="card problem-main">'
        + '  <div class="problem-head"><span class="problem-code-badge">' + p.code + '</span>' + window.UI.levelBadge(p)
        + '    <button class="link-copy" type="button" id="copyLinkBtn" title="复制这道题的主链接（github.io）">复制链接</button></div>'
        + '  <div class="meta-line">'
        + '    <span class="m">来源 <b>' + window.Md.esc(p.source || '未标注') + '</b></span>'
        + '    <span class="m">收录 <b>' + window.UI.fmtDate(p.createdAt) + '</b></span>'
        + '    <span class="m">通过 <b>' + p.solvedCount + '</b></span>'
        + '    <span class="m">尝试 <b>' + p.attemptCount + '</b></span>'
        + '    <span class="m">平均分 <b>' + (p.avgScore === null || p.avgScore === undefined ? '—' : p.avgScore) + '</b>' + (p.scoreCount ? '(' + p.scoreCount + ')' : '') + '</span>'
        + '    <span class="m">我的最高 <b>' + (p.myBest === null || p.myBest === undefined ? '—' : p.myBest) + '</b></span>'
        + '  </div>'
        + '  <div class="statement" id="stmt"></div>'
        + '  <div class="score-panel">'
        + '    <div class="score-item"><div class="score-top"><span>思维量</span><b>' + p.thinking + '</b></div><div class="score-track"><div class="score-fill ' + (p.thinking >= 8 ? 'hi' : '') + '" style="width:' + p.thinking * 10 + '%"></div></div></div>'
        + '    <div class="score-item"><div class="score-top"><span>难度</span><b>' + p.difficulty + '</b></div><div class="score-track"><div class="score-fill ' + (p.difficulty >= 10 ? 'hi' : 'mid') + '" style="width:' + Math.min(100, p.difficulty / 15 * 100) + '%"></div></div></div>'
        + '    <div class="score-item"><div class="score-top"><span>计算量</span><b>' + p.calc + '</b></div><div class="score-track"><div class="score-fill" style="width:' + p.calc * 10 + '%"></div></div></div>'
        + '    <div class="score-note"><span>思维量 = 想到方法的难度（纯计算题通常 ≤4）；计算量 = 算到底的工作量；难度上限 15</span><span>难度：' + window.UI.levelOf(p.difficulty).name + '</span></div>'
        + '  </div>'
        + '  <div class="actions" id="actionBar">'
        + '    <button class="btn btn-primary" id="solveBtn">' + (solved ? '已通过（+' + data.xpRules.base + ' 经验上限）' : '提交解题过程') + '</button>'
        + '    <button class="btn" id="hintBtn">' + window.UI.icon('spark') + ' 先给点提示</button>'
        + '    <button class="btn" id="answerBtn">查看答案</button>'
        + '    <button class="btn btn-ok" id="askBtn">' + window.UI.icon('spark') + ' 问 AI 助教</button>'
        + '    <button class="btn" id="feedbackBtn" title="反馈题目错误，AI 审阅后转管理员">反馈题目</button>'
        + (inPractice
          ? '    <button class="btn btn-skip" id="skipBtn" title="跳过这道题，直接来下一道（不计入做题记录）">'
            + window.UI.icon('refresh') + ' 跳过本题 · 下一题</button>'
            + '    <button class="btn btn-skip-exit" id="exitPracticeBtn" title="退出刷题，回到题库">退出刷题</button>'
          : '')
        + '  </div>'
        + '  <div id="answerSlot"></div>'
        + '  <div id="discussSlot" style="margin-top:18px"></div>'
        + '</div>'
        + '<aside>'
        + '  <div class="card side-card"><h3>题目信息</h3>'
        + '    <div class="kv"><span>编号</span><b>' + p.code + '</b></div>'
        + '    <div class="kv" style="align-items:flex-start"><span>标题</span><b class="side-title">' + window.Md.inlineTex(p.title) + '</b></div>'
        + '    <div class="kv"><span>难度评级</span><b style="color:' + window.UI.levelOf(p.difficulty).color + '">' + window.UI.levelOf(p.difficulty).name + '</b></div>'
        + '    <div class="kv"><span>供稿</span><b>' + window.Md.esc(p.authorName || '题库组') + '</b></div>'
        + '    <div class="kv"><span>提示数</span><b>' + p.hintCount + '</b></div>'
        + '    <div style="margin-top:10px" class="tags">' + window.UI.tagBadges(p, { showKind: true }) + '</div>'
        + '  </div>'
        + '  <div class="card side-card"><h3>经验规则</h3>'
        + '    <div class="xp-rule">独立做出：<b>+' + data.xpRules.base + '</b> 经验<br/>'
        + '      看过答案：经验 <b>−40%</b><br/>'
        + '      问过 AI：再 <b>×0.8</b><br/>'
        + '      <span class="muted">每题只计一次，自动化计算不重复给分。</span></div>'
        + '  </div>'
        + (data.related && data.related.length
          ? '  <div class="card side-card"><h3>同考点题目</h3>'
          + data.related.map(function (r) {
            return '<a class="related-item" href="#/problem/' + r.code + '"><span class="code">' + r.code + '</span>'
              + '<span class="t">' + window.Md.inlineTex(r.title) + '</span>'
              + '<span style="width:6px;height:6px;border-radius:50%;background:' + r.levelColor + '"></span></a>';
          }).join('')
          + '</div>'
          : '')
        + '</aside>'
        + '</div>';

      // 题干直接作为正文主体，原标题放进提示区
      const stmtEl = document.getElementById('stmt');
      window.Md.render(stmtEl, p.statement);

      /* 物理题：题干配图 + 约定常数 + 软键盘分组。
         配图统一走 <img> 白名单渲染（Md.diagramHtml），不内联 SVG。 */
      if (p.subject === 'physics' && p.physicsMeta) {
        const meta = p.physicsMeta;
        const diagrams = window.Md.diagramHtml(meta.diagrams, 'statement');
        if (diagrams) {
          const fig = document.createElement('div');
          fig.innerHTML = diagrams;
          stmtEl.after(fig);
        }
        if (Array.isArray(meta.constants) && meta.constants.length) {
          const box = document.createElement('details');
          box.className = 'phys-constants';
          box.innerHTML = '<summary>本题约定常数（点数值可复制）</summary><div class="const-list">'
            + meta.constants.map(function (c) {
              return '<span class="const-item" data-copy="' + window.Md.esc(c) + '">' + window.Md.inlineTex(String(c).replace(/_/g, '\\_')) + '</span>';
            }).join('') + '</div>';
          box.addEventListener('click', function (ev) {
            const it = ev.target.closest && ev.target.closest('[data-copy]');
            if (!it) return;
            const val = it.getAttribute('data-copy');
            if (navigator.clipboard) navigator.clipboard.writeText(val).catch(function () {});
            window.UI.toast('已复制：' + val, 'ok');
          });
          stmtEl.after(box);
        }
        /* 三口径常数表（SI / CGS 高斯制 / 天文）：默认页签由 unitSystem 与课程组决定，
           例如电动力学题默认展开 CGS，天体物理题默认展开天文常数。 */
        if (window.PhysConst) {
          const tab = window.PhysConst.defaultTabOf([meta]);
          const wrapC = document.createElement('details');
          wrapC.className = 'phys-constants';
          wrapC.innerHTML = '<summary>常用常数速查（' + (meta.unitSystem || 'SI') + ' / 可切换 CGS、天文）</summary>'
            + window.PhysConst.block(tab, { compact: true });
          window.PhysConst.bind(wrapC);
          stmtEl.after(wrapC);
        }
        if (Array.isArray(meta.prerequisites) && meta.prerequisites.length) {
          const bar = document.createElement('div');
          bar.className = 'prereq-bar';
          bar.innerHTML = '<span class="label">前置工具</span>' + meta.prerequisites.map(function (code) {
            const isMath = String(code).indexOf('HS') === 0;
            return '<a class="prereq-chip' + (isMath ? ' subject-math' : '') + '" href="#/problem/' + window.Md.esc(code) + '"'
              + ' title="' + (isMath ? '数学前置题' : '物理前置题') + '">' + window.Md.esc(code) + '</a>';
          }).join('');
          stmtEl.after(bar);
        }
        if (meta.unit) {
          const unitBar = document.createElement('div');
          unitBar.className = 'small muted';
          unitBar.style.marginTop = '8px';
          unitBar.innerHTML = '答案单位：<b>' + window.Md.esc(meta.unit) + '</b>'
            + (meta.sigFigs ? '　建议保留 ' + meta.sigFigs + ' 位有效数字' : '')
            + (meta.tolRel ? '　容差 ' + Math.round(meta.tolRel * 100) + '%' : '');
          stmtEl.after(unitBar);
        }
      }
      renderDiscussion(document.getElementById('discussSlot'), p.code);

      if (p.hintCount) {
        const hintSlot = document.createElement('div');
        document.getElementById('stmt').after(hintSlot);
        hintSlot.id = 'hintSlot';

        document.getElementById('hintBtn').addEventListener('click', function () {
          if (!hintSlot.innerHTML) {
            hintSlot.innerHTML = hintBlock(p.hints, p.title);
            window.Md.renderMath(hintSlot);
            const next = hintSlot.querySelector('#nextHint');
            let shown = 1;
            next.addEventListener('click', function () {
              const items = hintSlot.querySelectorAll('#hintList li');
              if (shown < items.length) {
                items[shown].style.display = 'list-item';
                shown++;
                if (shown >= items.length) { next.textContent = '提示已全部展开'; next.disabled = true; }
              }
            });
            if (p.hints.length <= 1) { next.disabled = true; }
          } else {
            hintSlot.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
      } else {
        document.getElementById('hintBtn').disabled = true;
      }

      /* 提交解题过程 → AI 批改 */
      const solveBtn = document.getElementById('solveBtn');
      solveBtn.disabled = solved;
      if (solved) solveBtn.classList.add('btn-ok');
      solveBtn.addEventListener('click', function () {
        if (!window.UI.requireLogin(null, '登录后才能提交解题过程')) return;
        openAnswerModal(p, data.xpRules, function (res) {
          solveBtn.textContent = '已通过（+' + res.gained + ' 经验）';
          solveBtn.disabled = true;
          solveBtn.classList.add('btn-ok');
          window.UI.applyUser(res.user);
        });
      });

      /* 查看答案 */
      const answerSlot = document.getElementById('answerSlot');
      /* 复制链接：一律拼「主链接」canonicalBase（github.io），
         不拼当前域名——从后端域名打开时分享出去的也应该是主站地址。 */
      const copyBtn = document.getElementById('copyLinkBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          const cfg = window.MV_CONFIG || {};
          const base = (cfg.canonicalBase || (location.origin + location.pathname)).replace(/\/+$/, '');
          const url = base + '/#/problem/' + p.code;
          const done = function () { window.UI.toast('已复制链接：' + url, 'ok'); };
          if (navigator.clipboard) navigator.clipboard.writeText(url).then(done).catch(function () { prompt('复制链接', url); });
          else prompt('复制链接', url);
        });
      }

      /* 刷题模式：跳过本题 / 退出刷题。跳题只换题，不写任何作答记录。 */
      if (inPractice) {
        const skipBtn = document.getElementById('skipBtn');
        if (skipBtn) skipBtn.addEventListener('click', async function () {
          const ctx = window.PracticeCtx.load();
          if (!ctx) { window.UI.toast('刷题状态已失效，请从题库重新开始', 'err'); return; }
          skipBtn.disabled = true;
          const oldText = skipBtn.innerHTML;
          skipBtn.textContent = '正在找下一题…';
          try {
            const q = new URLSearchParams(ctx.base);
            q.set('mode', ctx.mode);
            const visited = ctx.visited || [];
            if (visited.indexOf(p.code) < 0) visited.push(p.code);
            if (ctx.mode === 'random') {
              /* 随机刷：排除已经过手的题，尽量不重复 */
              q.set('exclude', visited.join(','));
            } else {
              /* 顺序刷：从编号大于当前题的下一道开始 */
              q.set('after', p.code);
            }
            const d = await window.API.get('/api/practice?' + q.toString());
            if (!d.code) {
              window.UI.toast('这个范围里的题都刷完了', 'ok');
              window.PracticeCtx.clear();
              skipBtn.disabled = false;
              skipBtn.innerHTML = oldText;
              return;
            }
            visited.push(d.code);
            ctx.visited = visited;
            ctx.current = d.code;
            window.PracticeCtx.save(ctx);
            location.hash = '#/problem/' + d.code;
          } catch (e) {
            window.UI.toast(e.message || '跳题失败', 'err');
            skipBtn.disabled = false;
            skipBtn.innerHTML = oldText;
          }
        });
        const exitBtn = document.getElementById('exitPracticeBtn');
        if (exitBtn) exitBtn.addEventListener('click', function () {
          window.PracticeCtx.clear();
          window.UI.toast('已退出刷题', 'ok');
          location.hash = '#/problems';
        });
      }

      document.getElementById('answerBtn').addEventListener('click', async function () {
        const btn = this;
        btn.disabled = true;
        try {
          const res = await window.API.post('/api/problems/' + code + '/reveal');
          const box = document.createElement('div');
          box.className = 'answer-box';
          box.innerHTML =
            '<div class="answer-head"><b>参考答案与解析</b>'
            + '<span class="small muted right">看答案后经验 −40%</span></div>'
            + '<div class="answer-body"><div class="md" id="ansBody"></div></div>';
          answerSlot.innerHTML = '';
          answerSlot.appendChild(box);
          const body = box.querySelector('#ansBody');
          const parts = [];
          if (res.answer) parts.push('**答案**：' + res.answer);
          if (res.solution) parts.push(res.solution);
          window.Md.render(body, parts.join('\n\n') || '这道题暂时没有录入解析，可以点「问 AI 助教」。');
          window.Md.renderMath(body);
          btn.textContent = '答案已展开';
          box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) {
          window.UI.toast(e.message, 'err');
          btn.disabled = false;
        }
      });

      /* AI 问答 */
      document.getElementById('askBtn').addEventListener('click', function () {
        window.Chat.open({ problemCode: code, title: p.title, statement: p.statement });
      });

      /* 题目反馈 */
      document.getElementById('feedbackBtn').addEventListener('click', function () {
        openFeedbackModal(p);
      });

      // 支持 #/problem/HS1001?ask=1 直接进入答疑（可带 q= 预置问题）
      if (String(params.ask || '') === '1') {
        const q = params.q ? String(params.q) : '';
        setTimeout(function () {
          window.Chat.open({ problemCode: code, title: p.title, statement: p.statement, autoAsk: q || undefined });
        }, 200);
      }
    }).catch(function (e) {
      el.innerHTML = '<div class="empty"><b>题目打不开</b>' + window.Md.esc(e.message)
        + '<div style="margin-top:14px"><a class="btn btn-sm" href="#/problems">返回题库</a></div></div>';
    });
  };
})();
