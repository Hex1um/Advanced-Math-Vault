#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
把服务端内容打成 zip（可选按体积分卷），用于交付/备份/迁移。

    python tools/ops/pack-server.py                  # 默认：代码 + 前台 + 题库数据（不含历史快照）
    python tools/ops/pack-server.py --full           # 连 data/backups 与 db.json.* 历史快照一起打
    python tools/ops/pack-server.py --full --split 500   # 超过 500MB 自动切分卷
    python tools/ops/pack-server.py --check          # 只打印清单，不写包

排除的东西（无论 --full 与否）：.env（管理员口令，绝不外发）、.git、node_modules、
data/backups（除非 --full）、data/db.json.before-*（除非 --full）。

注意：data/db.json 里有 13 个账号的口令哈希与盐（scrypt），虽然不可逆，但属于个人信息；
这份包只应该发给站点所有者本人，不要扔到公开网盘或群里。
"""
import argparse
import fnmatch
import io
import json
import os
import sys
import time
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# 服务端运行时真正用到的目录/文件（self-host 起服务只需要这些）
RUNTIME = [
    'server.js', 'package.json', 'package-lock.json', 'Dockerfile',
    'tag-taxonomy.js', 'lib', 'routes', 'public',
]
# 说明文档与运维脚本（不属于运行时，但没有就难以维护）
DOCS = ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'deploy.config.json', 'tools', '.github']
# 数据：题库、批次源、科目包、词库
DATA = ['data']
DATA_INCLUDE_TOP = None   # 由 build 决定

ALWAYS_EXCLUDE_DIRS = {'.git', 'node_modules', 'dist', '__pycache__', '.venv'}
ALWAYS_EXCLUDE_FILES = ['.env', '.env.*', '.deploy-anchor', '*.pyc', '*.log', '.DS_Store']
# 历史快照：只有 --full 才带上
HISTORY_DIRS = {'data/backups'}
HISTORY_FILES = ['data/db.json.before-*', 'data/db.json.*.json']


def human(n):
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return ('%.1f %s' % (n, unit)) if unit != 'B' else ('%d B' % n)
        n /= 1024.0


def is_excluded(rel, full_mode):
    parts = rel.replace('\\', '/').split('/')
    if any(p in ALWAYS_EXCLUDE_DIRS for p in parts):
        return True
    base = parts[-1]
    for pat in ALWAYS_EXCLUDE_FILES:
        if fnmatch.fnmatch(base, pat):
            return True
    if full_mode:
        return False
    top2 = '/'.join(parts[:2])
    if top2 in HISTORY_DIRS:
        return True
    for pat in HISTORY_FILES:
        if fnmatch.fnmatch(rel.replace('\\', '/'), pat):
            return True
    return False


def collect(full_mode):
    """返回 [(绝对路径, 包内相对路径, 字节数)]"""
    out = []
    for name in RUNTIME + DOCS:
        p = os.path.join(ROOT, name)
        if not os.path.exists(p):
            continue
        if os.path.isfile(p):
            out.append((p, name, os.path.getsize(p)))
            continue
        for dirpath, dirnames, filenames in os.walk(p):
            dirnames[:] = [d for d in dirnames if d not in ALWAYS_EXCLUDE_DIRS]
            for f in filenames:
                full = os.path.join(dirpath, f)
                rel = os.path.relpath(full, ROOT)
                if is_excluded(rel, full_mode):
                    continue
                out.append((full, rel, os.path.getsize(full)))
    # 数据目录：做题库/批次/科目包，排除历史快照与备份
    for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, 'data')):
        dirnames[:] = [d for d in dirnames if d not in ALWAYS_EXCLUDE_DIRS]
        for f in filenames:
            full = os.path.join(dirpath, f)
            rel = os.path.relpath(full, ROOT)
            if is_excluded(rel, full_mode):
                continue
            out.append((full, rel, os.path.getsize(full)))
    return out


def summarize(files):
    by_top = {}
    for _, rel, size in files:
        top = rel.replace('\\', '/').split('/')[0]
        a, b = by_top.get(top, (0, 0))
        by_top[top] = (a + 1, b + size)
    return sorted(by_top.items(), key=lambda kv: -kv[1][1])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--full', action='store_true', help='连历史备份/快照一起打包')
    ap.add_argument('--split', type=int, default=0, help='按 MB 切分卷（0 = 不切）')
    ap.add_argument('--out', default=os.path.join(ROOT, 'dist'), help='输出目录')
    ap.add_argument('--check', action='store_true', help='只打印清单')
    args = ap.parse_args()

    files = collect(args.full)
    total = sum(s for _, _, s in files)
    pkg = {}
    try:
        pkg = json.load(io.open(os.path.join(ROOT, 'package.json'), encoding='utf-8'))
    except Exception:
        pass

    print('服务端内容清单（%s）' % ('全量含历史备份' if args.full else '运行时 + 题库，不含历史快照'))
    print('  文件数 %d，原始体积 %s' % (len(files), human(total)))
    for top, (n, size) in summarize(files):
        print('    %-14s %5d 个文件  %10s' % (top, n, human(size)))

    if args.check:
        return 0

    os.makedirs(args.out, exist_ok=True)
    stamp = time.strftime('%Y%m%d-%H%M')
    base = 'math-vault-server-%s%s' % (stamp, '-full' if args.full else '')
    zip_path = os.path.join(args.out, base + '.zip')

    manifest = [
        '数海晴岸（Advanced Math Vault）服务端内容包',
        '生成时间：' + time.strftime('%Y-%m-%d %H:%M:%S'),
        '版本：' + str(pkg.get('version', '?')),
        '文件数：%d    原始体积：%s' % (len(files), human(total)),
        '范围：' + ('全量（含 data/backups 与 db.json.* 快照）' if args.full else '运行时 + 题库 + 文档，不含历史快照'),
        '',
        '目录构成：',
    ]
    for top, (n, size) in summarize(files):
        manifest.append('  %-14s %5d 个文件  %10s' % (top, n, human(size)))
    manifest += [
        '',
        '怎么跑起来：',
        '  1) 装 Node 22.5+（SQLite 引擎需要内置 node:sqlite；JSON 引擎不需要）',
        '  2) npm start（默认 8787 端口，可用 PORT 覆盖）',
        '  3) data/db.json 就是全部题库与账号数据；public/ 是前台静态站点',
        '',
        '敏感提示：',
        '  · data/db.json 含 13 个账号的 scrypt 口令哈希与盐（不可逆，但属于个人信息）',
        '  · 包内**不含** .env（管理员口令、SMTP、LLM Key 都在里面，未打包）',
        '  · 这份包只应交给站点所有者本人，不要上传公开网盘或群里',
        '',
    ]
    mf_path = os.path.join(args.out, 'MANIFEST.txt')
    io.open(mf_path, 'w', encoding='utf-8').write('\n'.join(manifest))

    print('\n打包中…（%d 个文件，压缩率视 JSON 而定）' % len(files))
    t0 = time.time()
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.writestr('MANIFEST.txt', '\n'.join(manifest))
        for full, rel, _ in files:
            z.write(full, rel.replace('\\', '/'))
    size = os.path.getsize(zip_path)
    print('已生成 %s（%s，耗时 %.1fs）' % (zip_path, human(size), time.time() - t0))

    if args.split and size > args.split * 1024 * 1024:
        part = 0
        with open(zip_path, 'rb') as f:
            while True:
                chunk = f.read(args.split * 1024 * 1024)
                if not chunk:
                    break
                part += 1
                name = '%s.part%02d' % (zip_path, part)
                with open(name, 'wb') as o:
                    o.write(chunk)
                print('  → %s（%s）' % (os.path.basename(name), human(len(chunk))))
        os.remove(zip_path)
        print('已切分为 %d 个分卷，合并：cat %s.part* > %s' % (part, os.path.basename(zip_path), os.path.basename(zip_path)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
