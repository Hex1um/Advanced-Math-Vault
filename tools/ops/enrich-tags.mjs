#!/usr/bin/env node
/**
 * 子标签补全：给「考点覆盖不全」的题补上它实际也考到的子标签。
 *
 *   node tools/ops/enrich-tags.mjs            # 只报告（默认 dry-run）
 *   node tools/ops/enrich-tags.mjs --apply    # 写盘，并把改动归档
 *   node tools/ops/enrich-tags.mjs --subject physics
 *
 * 为什么需要它：一道题常常同时考两三个子标签（例如「渡河」既考质点运动学里的速度合成，
 * 又考相对运动；「软绳落秤」既有动量定理又有变质量），只打一个标签会让题库按子标签筛选时
 * 漏掉它。这里用**该主标签自己的子标签表**做关键词匹配，绝不跨界打标签，
 * 每题最多补到 3 个子标签，避免「标签灌水」。
 *
 * 规则只认**成词的关键词**（≥2 字、且是该考点特有的说法），像「力」「速度」这种
 * 到处都是的词不参与匹配，否则会把整库刷成同一个标签。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WORKSPACE = path.join(ROOT, '..');
const tagTax = require(path.join(ROOT, 'tag-taxonomy.js'));

const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');
const APPLY = process.argv.includes('--apply');
const argOf = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const ONLY_SUBJECT = argOf('subject', '');
const MAX_TAGS = Number(argOf('max', '3'));

/* 主标签 → [{ tag, kws }]。关键词一律是该考点特有的说法，宁少勿滥。 */
const RULES = {
  '力学': [
    { tag: '质点运动学', kws: ['运动学方程', '抛体', '斜抛', '平抛', '射程', '瞬时速度', '切向加速度', '法向加速度', '自然坐标'] },
    { tag: '牛顿定律与非惯性系', kws: ['非惯性', '惯性力', '科里奥利', '惯性离心', '受力分析', '支持力', '静摩擦', '动摩擦', '连接体', '绳内张力', '临界角速度', '向心力', '牛顿第二定律'] },
    { tag: '动量与碰撞', kws: ['碰撞', '冲量', '动量守恒', '反冲', '变质量', '火箭', '质心', '爆炸'] },
    { tag: '功与机械能', kws: ['做功', '功率', '动能定理', '机械能守恒', '势能', '弹性势能', '保守力'] },
    { tag: '万有引力与天体运动', kws: ['万有引力', '逃逸速度', '开普勒', '卫星', '双星', '引力势能', '潮汐', '第一宇宙速度', '轨道半径'] },
    { tag: '刚体定轴转动', kws: ['转动惯量', '角加速度', '转动定律', '定轴转动', '飞轮', '角速度随时间'] },
    { tag: '刚体平面平行运动', kws: ['纯滚动', '无滑滚动', '瞬心', '滚而不滑', '沿斜面滚', '平面平行运动'] },
    { tag: '角动量守恒', kws: ['角动量', '冲量矩', '进动', '陀螺', '回转仪'] },
    { tag: '流体力学基础', kws: ['伯努利', '粘滞', '黏滞', '雷诺数', '层流', '浮力', '表面张力', '毛细', '流量', '连通器', '静压强'] },
    { tag: '弹性体的应力与应变', kws: ['杨氏模量', '弹性模量', '切变模量', '应变', '应力', '泊松比', '扭转角', '抗弯', '屈曲'] },
  ],
  '振动与波': [
    { tag: '简谐振动', kws: ['简谐振动', '简谐运动', '弹簧振子', '单摆', '振动周期', '振动幅'] },
    { tag: '阻尼与受迫振动', kws: ['阻尼', '受迫', '共振', '品质因数', '衰减振动'] },
    { tag: '振动合成', kws: ['振动合成', '李萨如', '两个同方向', '互相垂直的振动'] },
    { tag: '平面简谐波', kws: ['波方程', '波函数', '波长', '波速', '平面简谐波', '波形图'] },
    { tag: '波的干涉与驻波', kws: ['驻波', '波节', '波腹', '相干', '波的干涉', '半波损失'] },
    { tag: '多普勒效应', kws: ['多普勒', '观察者听到', '声源靠近', '靠近观察者'] },
  ],
  '热学': [
    { tag: '理想气体状态方程', kws: ['状态方程', '摩尔气体常量', '气体常量', '等温线'] },
    { tag: '气体动理论', kws: ['平均自由程', '自由度', '分子数密度', '方均根速率', '气体动理论'] },
    { tag: '麦克斯韦速率分布', kws: ['麦克斯韦', '速率分布', '最概然速率'] },
    { tag: '热力学第一定律', kws: ['等温过程', '等压过程', '等容过程', '绝热过程', '吸热', '放热', '内能变化'] },
    { tag: '循环过程与卡诺循环', kws: ['循环', '卡诺', '热机效率', '制冷系数'] },
    { tag: '热力学第二定律与熵', kws: ['熵', '可逆过程', '不可逆', '第二定律'] },
  ],
  '电磁学': [
    { tag: '静电场与高斯定理', kws: ['高斯定理', '电场强度', '电通量', '点电荷场'] },
    { tag: '电势与电容', kws: ['电势差', '电容', '电容器', '电势能'] },
    { tag: '静电场中的导体与电介质', kws: ['电介质', '极化', '导体球', '静电屏蔽', '相对介电'] },
    { tag: '恒定磁场与安培环路定理', kws: ['安培环路', '毕奥', '螺线管', '磁场强度'] },
    { tag: '洛伦兹力与安培力', kws: ['洛伦兹力', '安培力', '带电粒子在磁场', '回旋半径'] },
    { tag: '电磁感应与自感互感', kws: ['电磁感应', '感应电动势', '自感', '互感', '楞次', '涡旋电场'] },
    { tag: '麦克斯韦方程组与电磁波', kws: ['位移电流', '麦克斯韦', '电磁波', '坡印廷'] },
  ],
  '光学': [
    { tag: '几何光学与薄透镜成像', kws: ['薄透镜', '成像公式', '全反射', '透镜成像', '放大率', '焦距为'] },
    { tag: '光的干涉', kws: ['干涉', '劈尖', '牛顿环', '光程差', '双缝'] },
    { tag: '光的衍射', kws: ['衍射', '光栅', '单缝', '缺级'] },
    { tag: '光的偏振', kws: ['偏振', '马吕斯', '布儒斯特', '旋光'] },
  ],
  '近代物理': [
    { tag: '狭义相对论时空观', kws: ['同时性', '时间膨胀', '长度收缩', '洛伦兹变换', '固有时'] },
    { tag: '相对论动力学', kws: ['相对论质量', '相对论能量', '质能关系', '静能'] },
    { tag: '黑体辐射与光电效应', kws: ['黑体', '普朗克', '光电效应', '遏止电压', '逸出功'] },
    { tag: '康普顿散射', kws: ['康普顿'] },
    { tag: '玻尔氢原子模型', kws: ['玻尔', '氢原子', '里德伯', '能级跃迁'], neg: ['激光', '核反应', '半衰期', '结合能', '裂变'] },
    { tag: '德布罗意波与不确定关系', kws: ['德布罗意', '不确定关系', '物质波'] },
    { tag: '一维定态薛定谔方程', kws: ['薛定谔', '波函数', '势阱', '隧道效应'] },
    { tag: '原子核与激光基础', kws: ['核反应', '半衰期', '结合能', '裂变', '聚变', '激光'] },
  ],
  '极限与连续': [
    { tag: '数列极限', kws: ['数列', '单调有界', '夹逼'] },
    { tag: '函数极限', kws: ['函数极限', '洛必达', '无穷小', '等价无穷小'] },
    { tag: '连续与间断', kws: ['连续', '间断点', '可去间断'] },
  ],
  '导数与微分': [
    { tag: '求导法则', kws: ['求导', '导数', '复合函数', '隐函数', '参数方程求导'] },
    { tag: '微分中值定理', kws: ['中值定理', '罗尔', '拉格朗日', '柯西中值'] },
    { tag: '泰勒展开', kws: ['泰勒', '麦克劳林'] },
    { tag: '函数性态与不等式', kws: ['单调性', '极值', '凹凸', '拐点', '不等式证明'] },
  ],
  '积分': [
    { tag: '不定积分', kws: ['不定积分', '换元积分', '分部积分'], neg: ['变限积分'] },
    { tag: '定积分', kws: ['定积分', '变限积分', '积分上限'], neg: ['不定积分'] },
    { tag: '二重积分', kws: ['二重积分', '累次积分', '极坐标下'] },
    { tag: '三重积分', kws: ['三重积分', '柱面坐标', '球面坐标'] },
    { tag: '曲线与曲面积分', kws: ['曲线积分', '曲面积分', '格林公式', '高斯公式', '斯托克斯'] },
  ],
  '级数': [
    { tag: '数项级数', kws: ['级数', '收敛', '发散', '比较判别', '比值判别'] },
    { tag: '幂级数', kws: ['幂级数', '收敛半径', '收敛域'] },
    { tag: '傅里叶级数', kws: ['傅里叶'] },
  ],
  '微分方程': [
    { tag: '一阶微分方程', kws: ['一阶微分方程', '可分离变量', '齐次方程'] },
    { tag: '高阶线性微分方程', kws: ['二阶', '常系数', '特征方程', '通解'] },
  ],
  '线性代数': [
    { tag: '矩阵运算', kws: ['矩阵', '逆矩阵', '秩'] },
    { tag: '行列式', kws: ['行列式'] },
    { tag: '特征值与特征向量', kws: ['特征值', '特征向量', '相似对角化'] },
    { tag: '线性方程组', kws: ['线性方程组', '基础解系'] },
  ],
  '概率统计': [
    { tag: '随机变量与分布', kws: ['随机变量', '分布函数', '概率密度'] },
    { tag: '数字特征', kws: ['数学期望', '方差', '协方差', '相关系数'] },
    { tag: '参数估计与假设检验', kws: ['极大似然', '置信区间', '假设检验'] },
  ],
  '空间解析几何': [
    { tag: '平面与直线', kws: ['平面方程', '直线方程', '法向量', '方向向量'] },
    { tag: '曲面与曲线', kws: ['曲面', '旋转面', '柱面', '曲线'] },
  ],
};

function main() {
  const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const before = new Map(db.problems.map((p) => [p.code, (p.tags || []).slice()]));
  const changed = [];
  const perTag = {};
  let scanned = 0;

  for (const p of db.problems) {
    if ((p.status || 'approved') !== 'approved') continue;
    if (ONLY_SUBJECT && tagTax.subjectOf(p.subject) !== ONLY_SUBJECT) continue;
    const rules = RULES[p.mainTag];
    if (!rules) continue;
    scanned++;
    const allowed = (tagTax.SUBJECTS[tagTax.subjectOf(p.subject)].subTags[p.mainTag] || []);
    const text = String(p.statement || '') + ' ' + String(p.title || '');
    const tags = (p.tags || []).slice();
    for (const r of rules) {
      if (tags.length >= MAX_TAGS) break;
      if (tags.includes(r.tag)) continue;
      if (!allowed.includes(r.tag)) continue;          // 绝不跨界打标签
      if (r.neg && r.neg.some((k) => text.includes(k))) continue;
      if (r.kws.some((k) => text.includes(k))) {
        tags.push(r.tag);
        perTag[r.tag] = (perTag[r.tag] || 0) + 1;
      }
    }
    if (tags.length !== (p.tags || []).length) {
      p.tags = tags;
      changed.push(p.code);
    }
  }

  console.log('扫描 ' + scanned + ' 题，补标签 ' + changed.length + ' 题');
  const top = Object.entries(perTag).sort((a, b) => b[1] - a[1]);
  console.log('新增标签分布：' + top.map(([k, v]) => k + '+' + v).join('、'));
  for (const code of changed.slice(0, 12)) {
    const p = db.problems.find((x) => x.code === code);
    console.log('  ' + code + '  ' + (before.get(code) || []).join('/') + ' → ' + p.tags.join('/')
      + '　｜' + String(p.statement).slice(0, 30).replace(/\s+/g, ' '));
  }
  if (!APPLY) {
    console.log('未写盘（加 --apply 落实）');
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(WORKSPACE, '_archive', 'tag-enrich', stamp);
  fs.mkdirSync(dir, { recursive: true });
  const payload = changed.map((code) => {
    const p = db.problems.find((x) => x.code === code);
    return { code, before: before.get(code), after: p.tags, mainTag: p.mainTag };
  });
  fs.writeFileSync(path.join(dir, 'enrich.json'), JSON.stringify(payload, null, 2), 'utf8');
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
  console.log('已写盘；归档 → ' + path.relative(WORKSPACE, path.join(dir, 'enrich.json')));
}

main();
