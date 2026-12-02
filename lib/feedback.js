/**
 * 题目反馈的纯工具：类型表、脱敏视图、AI 审阅结果解析、验证码生成。
 * 不持有库引用；需要读写库或调用 LLM 的部分仍留在 core.js。
 */
'use strict';

const crypto = require('crypto');

const FEEDBACK_TYPES = {
  appeal: '判分申诉',
  wrong_answer: '答案/解析有误',
  wrong_statement: '题干有误或不完整',
  score: '三维评分不合理',
  tags: '标签不准确',
  other: '其他问题'
};

/* 邮箱验证码：6 位数字，密码学随机源。验证码永远不随 HTTP 响应回显。 */
function genCode() {
  return String(crypto.randomInt(100000, 1000000));
}

/* AI 审阅输出按 [SECTION] 分段解析（避开 JSON 里 LaTeX 反斜杠被吃掉的老坑）。 */
function parseFeedbackReview(text) {
  const s = String(text || '');
  const pick = (name, next) => {
    const re = new RegExp('\\[' + name + '\\]\\s*([\\s\\S]*?)(?=\\[' + next + '\\]|$)');
    const m = s.match(re);
    return m ? m[1].trim() : '';
  };
  const validRaw = pick('VALID', 'CATEGORY').toLowerCase();
  const valid = /^(yes|true|1|是|有效)/.test(validRaw) ? 'yes' : (/^(no|false|0|否|无效)/.test(validRaw) ? 'no' : 'unknown');
  const category = pick('CATEGORY', 'SUMMARY').slice(0, 40);
  const summary = pick('SUMMARY', 'ADVICE').slice(0, 240);
  const advice = pick('ADVICE', 'END').slice(0, 300);
  if (!summary && !category) return null;
  return { valid, category, summary, advice };
}

/* 面向用户的反馈视图：不暴露 userId，只用 isMine 标注归属。 */
function publicFeedback(f, user) {
  return {
    id: f.id, code: f.code, type: f.type, typeName: FEEDBACK_TYPES[f.type] || '其他问题',
    content: f.content, createdAt: f.createdAt,
    ai: f.ai || null,
    status: f.status || 'open',
    /* 判分申诉要带提交号，前端才能按 submissionId 改分 */
    submissionId: f.submissionId || '',
    submissionScore: f.submissionScore,
    submissionAt: f.submissionAt || '',
    isMine: !!(user && f.userId === user.id),
    problemDeleted: !!f.problemDeleted
  };
}

module.exports = { FEEDBACK_TYPES, genCode, parseFeedbackReview, publicFeedback };
