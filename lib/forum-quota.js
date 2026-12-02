/**
 * 发帖 / 回帖配额（无状态：只读写传入的 user 对象）。
 *
 * 未绑定邮箱的账号：每小时只能发 1 条帖子、1 条回复。
 * 绑定邮箱（验证码通过）后不受限制，管理员也不受限。
 */
'use strict';

const HOUR = 60 * 60 * 1000;

function recentCount(list, uid, since) {
  return list.filter((x) => x.uid === uid && x.at >= since).length;
}

function postQuota(user, isReply) {
  if (!user) return { blocked: true, message: '请先登录' };
  if (user.role === 'admin') return { blocked: false };
  if (user.emailVerified) return { blocked: false };
  const log = user.quotaLog || { posts: [], replies: [] };
  const since = Date.now() - HOUR;
  const n = recentCount(isReply ? log.replies : log.posts, user.id, since);
  if (n >= 1) {
    return {
      blocked: true,
      message: (isReply ? '回复' : '发帖') + '配额已用完（未绑定邮箱每小时 1 条）。绑定邮箱后可解除限制。'
    };
  }
  return { blocked: false };
}

function noteQuota(user, isReply) {
  if (!user || user.role === 'admin' || user.emailVerified) return;
  user.quotaLog = user.quotaLog || { posts: [], replies: [] };
  const bucket = isReply ? user.quotaLog.replies : user.quotaLog.posts;
  bucket.push({ uid: user.id, at: Date.now() });
  // 只留最近两小时的记录，避免无限增长
  const cut = Date.now() - 2 * HOUR;
  user.quotaLog.posts = user.quotaLog.posts.filter((x) => x.at >= cut);
  user.quotaLog.replies = user.quotaLog.replies.filter((x) => x.at >= cut);
}

module.exports = { HOUR, recentCount, postQuota, noteQuota };
