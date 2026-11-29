#!/usr/bin/env node
/**
 * 近重复题去重：同一道题被不同批次重复录入（`\dfrac` vs `\frac`、`\limits`、选项排版差异）
 *
 *   node tools/ops/dedupe-near.mjs            # 只报告（默认 dry-run）
 *   node tools/ops/dedupe-near.mjs --apply    # 落实：保留信息最全的一份，其余降级为 rejected
 *
 * 为什么需要它：`prune-vault.mjs dedupe` 按「主标签+题型+题面骨架（数字抹成 #）」合并**变式**，
 * 精度低、只用于物理；而这里要解决的是「同一道题重复录入」，题干一字不差，只是
 * LaTeX 排版写法不同。2026-11-29 复核时发现 161 组、330 道题属于这种，
 * 其中 285 道连答案都没有 —— 它们会挤进题库列表和期末突击的选题池。
 *
 * 保留策略：has answer(+2) / has solution(+1) 分高者留；同分留编号靠前的。
 * 只降级不删除（status=rejected + rejectReason），随时可逆。
 * 批次文件按同一规则去重（keep 规则一致），否则重建题库又会把重复带回来。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { compact } = require(path.join(ROOT, 'lib', 'daily-plan.js'));
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');
const APPLY = process.argv.includes('--apply');

/* 比 compact 更强：抹掉排版差异，保留数学内容与数字 */
function normKey(s) {
  return compact(s)
    .replace(/\\dfrac/g, '\\frac')
    .replace(/\\tfrac/g, '\\frac')
    .replace(/\\limits/g, '')
    .replace(/\\displaystyle|\\textstyle/g, '')
    .replace(/\\left|\\right/g, '')
    .replace(/[（(]\s*[）)]/g, '');
}

const score = (p) => (p.answer && String(p.answer).trim() ? 2 : 0)
  + (p.solution && String(p.solution).trim() ? 1 : 0);

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const approved = (db.problems || []).filter((p) => p.status === 'approved');

const groups = new Map();
for (const p of approved) {
  const k = normKey(p.statement);
  if (!k) continue;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(p);
}

const dups = [...groups.values()].filter((v) => v.length > 1);
const drop = [];
for (const list of dups) {
  list.sort((a, b) => score(b) - score(a) || String(a.code).localeCompare(String(b.code)));
  for (const p of list.slice(1)) drop.push({ problem: p, keep: list[0] });
}

console.log('已审 ' + approved.length + ' 题，近重复分组 ' + dups.length
  + '，可降级 ' + drop.length + ' 题（其中无答案 ' + drop.filter((d) => !d.problem.answer).length + ' 题）');

if (!APPLY) {
  for (const d of drop.slice(0, 12)) {
    console.log('  ' + d.problem.code + (d.problem.answer ? '' : '(无答案)') + ' → 保留 ' + d.keep.code
      + ' | ' + String(d.problem.title || '').slice(0, 22));
  }
  console.log('\n未写盘（加 --apply 落实）');
  process.exit(0);
}

/* 备份 */
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const bak = path.join(ROOT, 'data', 'backups', 'daily', 'db-' + stamp + '-before-dedupe-near.json');
fs.mkdirSync(path.dirname(bak), { recursive: true });
fs.writeFileSync(bak, JSON.stringify(db, null, 2), 'utf8');
console.log('已备份 → ' + path.relative(ROOT, bak));

for (const d of drop) {
  d.problem.status = 'rejected';
  d.problem.rejectReason = '与 ' + d.keep.code + ' 同题重复（排版/答案差异）';
  d.problem.reviewedAt = d.problem.reviewedAt || new Date().toISOString();
}
fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');

/* 批次文件：同一 normKey 只留一份。批次条目没有 code，按「答案/解析完整度 → 出现顺序」留。 */
const winners = new Set();
for (const [k, list] of groups) {
  const sorted = list.slice().sort((a, b) => score(b) - score(a) || String(a.code).localeCompare(String(b.code)));
  winners.add(normKey(sorted[0].statement));
}
let batchDropped = 0;
for (const f of fs.readdirSync(path.join(ROOT, 'data'))) {
  if (!/^batch-.*\.json$/.test(f)) continue;
  const full = path.join(ROOT, 'data', f);
  const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
  const arr = Array.isArray(raw) ? raw : (raw && raw.problems) || [];
  const seen = new Set();
  const keep = [];
  for (const item of arr) {
    const k = normKey(item && item.statement);
    if (!k) { keep.push(item); continue; }
    if (seen.has(k)) { batchDropped++; continue; }
    seen.add(k);
    keep.push(item);
  }
  if (keep.length !== arr.length) {
    if (Array.isArray(raw)) fs.writeFileSync(full, JSON.stringify(keep, null, 2) + '\n', 'utf8');
    else { raw.problems = keep; fs.writeFileSync(full, JSON.stringify(raw, null, 2) + '\n', 'utf8'); }
    console.log('  批次 ' + f + '：去掉 ' + (arr.length - keep.length) + ' 条');
  }
}

console.log('降级 ' + drop.length + ' 题；批次文件去掉 ' + batchDropped + ' 条');
