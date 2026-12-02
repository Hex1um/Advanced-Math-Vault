/**
 * 图片上传落盘（无状态，可单独测试）。
 *
 * 只认文件头，不认前端声明的 Content-Type / 扩展名：伪装成 .png 的 HTML 或 SVG
 * 一旦同源打开就是 XSS（SVG 内可执行脚本），所以 SVG / GIF / HTML 一律拒绝。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = require('./config').DATA_DIR;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const MAX_BYTES = 4 * 1024 * 1024;

function detectSafeImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

/** dataURL → /uploads/xxx.ext；任何不合格输入返回空串（调用方据此忽略） */
function saveUpload(dataUrl) {
  try {
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(dataUrl);
    if (!m) return '';
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > MAX_BYTES) return '';
    const ext = detectSafeImageExt(buf);
    if (!ext) {
      console.warn('[upload] 拒绝非 PNG/JPEG/WebP 的文件内容');
      return '';
    }
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const name = Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + ext;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    return '/uploads/' + name;
  } catch (e) {
    console.error('[upload] 保存失败:', e.message);
    return '';
  }
}

/** 发帖/回帖最多 3 张图：body.images（数组）或 body.image（单张） */
function saveUploads(body) {
  const raw = Array.isArray(body.images) ? body.images : (body.image ? [body.image] : []);
  return raw
    .filter((s) => typeof s === 'string' && s.indexOf('data:image/') === 0)
    .slice(0, 3)
    .map(saveUpload)
    .filter(Boolean);
}

module.exports = { detectSafeImageExt, saveUpload, saveUploads, UPLOAD_DIR };
