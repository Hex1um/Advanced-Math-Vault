/**
 * 错因分类（v4.0.1）：把「为什么错」变成可统计的字段
 *
 * 以前错题本只存一个分数和一句自由文本备注 —— 能看出「这道题错了」，
 * 看不出「是概念不清还是算错」。错因结构化之后，导师才能：
 *   · 诊断里按错因出分布（近 30 天最常犯的是哪一类）；
 *   · 计划里针对错因换动作（概念不清 → 先讲；计算失误 → 同考点限时算）；
 *   · 错题本按错因筛（「只看审题错的」）。
 *
 * 分类只保留 8 类 + 其他。再多的话让用户选的时候就会犹豫，标注质量反而下降。
 */
'use strict';

const CAUSES = [
  {
    id: 'concept',
    label: '概念不清',
    hint: '定义、条件记混，或说不出为什么这样做',
    advice: '先把这个考点的定义与前提讲清，再做题'
  },
  {
    id: 'strategy',
    label: '没思路',
    hint: '读完题不知道怎么下手',
    advice: '看同类题的入手点：题目的哪个特征提示了这一步'
  },
  {
    id: 'method',
    label: '方法选错',
    hint: '知道该往哪想，但选错了工具（该换元却分部…）',
    advice: '对比两种方法的适用条件，找出判断依据'
  },
  {
    id: 'formula',
    label: '公式记错',
    hint: '定理/公式写错或用错场合',
    advice: '回到公式的成立条件，抄写一遍并自查'
  },
  {
    id: 'calc',
    label: '计算失误',
    hint: '思路对，算的过程中出错',
    advice: '同考点限时算三道，重点练到最后一步'
  },
  {
    id: 'sign',
    label: '符号/正负错',
    hint: '正负号、绝对值、开方取值出错',
    advice: '把每步的符号来源写出来，别跳步合并'
  },
  {
    id: 'reading',
    label: '审题偏差',
    hint: '漏条件、看错问的是什么',
    advice: '做题前先圈出条件与所求，再动笔'
  },
  {
    id: 'step',
    label: '步骤不严',
    hint: '跳步、缺少必要说明、推理不闭环',
    advice: '按「因为—所以」逐句写一遍完整过程'
  },
  {
    id: 'other',
    label: '其他',
    hint: '不在上面几类里，用备注说明',
    advice: ''
  }
];

const BY_ID = new Map(CAUSES.map((c) => [c.id, c]));

/** 只接受白名单里的 id，其余一律归到 other（前端传错也不会污染统计） */
function normalizeCause(id) {
  const key = String(id || '').trim();
  return BY_ID.has(key) ? key : '';
}

function labelOf(id) {
  const c = BY_ID.get(String(id || ''));
  return c ? c.label : '';
}

function adviceOf(id) {
  const c = BY_ID.get(String(id || ''));
  return c ? c.advice : '';
}

/**
 * 统计一组错因记录 → 按次数排序的分布
 * @param {Array<{cause:string}>} records
 */
function tally(records) {
  const n = new Map();
  for (const r of records || []) {
    const id = normalizeCause(r && r.cause);
    if (!id) continue;
    n.set(id, (n.get(id) || 0) + 1);
  }
  const total = [...n.values()].reduce((a, b) => a + b, 0);
  return CAUSES
    .filter((c) => n.get(c.id))
    .map((c) => ({
      id: c.id,
      label: c.label,
      count: n.get(c.id),
      pct: total ? Math.round((n.get(c.id) / total) * 100) : 0,
      advice: c.advice
    }))
    .sort((a, b) => b.count - a.count);
}

module.exports = { CAUSES, normalizeCause, labelOf, adviceOf, tally };
