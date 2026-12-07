/**
 * 中英双语「年度赛博人设」确定性判定引擎（8 种差异化人设卡）
 */

export const PERSONA_CATALOG = [
  {
    id: 'token-incinerator',
    badgeCode: 'TIER-X // 100M+',
    titleEn: 'Token Incinerator',
    titleZh: '工业级 Token 焚化炉',
    accentColor: '#FF4D6D',
    glowColor: 'rgba(255, 77, 109, 0.28)',
    taglineZh: '别人按字算账，你按亿吨级上下文烧算力。',
    taglineEn: 'Others count tokens; you run an industrial context furnace.',
    roastsZh: [
      '电表倒转前，上下文窗口先报警',
      '年度账单发给财务，财务以为买了台 GPU',
      'Prompt 写得比产品 PRD 还长',
    ],
    roastsEn: [
      'Context windows sweat when you open a terminal',
      'Finance thought your token bill was a GPU cluster',
      'Your prompts are longer than most PRDs',
    ],
  },
  {
    id: 'polyglot-commander',
    badgeCode: 'MULTI-AGENT // 3+',
    titleEn: 'Polyglot Commander',
    titleZh: '多模型端水大师',
    accentColor: '#00E5FF',
    glowColor: 'rgba(0, 229, 255, 0.26)',
    taglineZh: '左手 Claude 写架构，右手 Codex 改单测，Gemini 随时补位。',
    taglineEn: 'Orchestrating 3+ AI coding agents like a seasoned pit crew.',
    roastsZh: [
      '没有任何一家模型厂商能单方面拿捏你',
      '哪里限流切哪里，优雅永不过时',
      '终端里同时开着三家 AI，像在主持技术圆桌',
    ],
    roastsEn: [
      'Vendor lock-in fears your terminal setup',
      'Rate-limited on one? Already shipping on two others',
      'Running a multi-model summit inside one repo',
    ],
  },
  {
    id: 'night-owl-conductor',
    badgeCode: 'AFTER-HOURS // 00-05',
    titleEn: 'Night Owl Conductor',
    titleZh: '凌晨三点的赛博监工',
    accentColor: '#FFB020',
    glowColor: 'rgba(255, 176, 32, 0.26)',
    taglineZh: '全世界都在睡觉，只有你和 AI 在凌晨三点死磕最后一个 Bug。',
    taglineEn: 'While the city sleeps, you and your agents ship past 3 AM.',
    roastsZh: [
      '褪黑素敌不过一句「再修完这一个就睡」',
      '凌晨三点的报错栈，比早八的咖啡更提神',
      '你的 AI 没下过班，你的黑眼圈也是',
    ],
    roastsEn: [
      '"One last bug fix" said at 02:47 AM',
      'Night-shift stack traces hit harder than espresso',
      'Peak shipping hours start when everyone logs off',
    ],
  },
  {
    id: 'cache-wizard',
    badgeCode: 'CACHE // 65%+',
    titleEn: 'Cache Wizard',
    titleZh: '极品缓存抠门大师',
    accentColor: '#10B981',
    glowColor: 'rgba(16, 185, 129, 0.26)',
    taglineZh: '能复用缓存绝不重算，把每一分算力都压榨出了复利。',
    taglineEn: 'Prompt-cache discipline so sharp it prints budget back.',
    roastsZh: [
      'Token 省钱天赋点满，连架构师都直呼内行',
      '缓存命中率比早高峰地铁准点率还高',
      '别人烧预算，你靠 Cache Read 精准回血',
    ],
    roastsEn: [
      'Cache hit rate higher than most test coverage',
      'Squeezing compound interest out of every prefix',
      'Wallet-friendly vibe coding, engineered to perfection',
    ],
  },
  {
    id: 'sprint-architect',
    badgeCode: 'PEAK-BURST // 15%+',
    titleEn: 'Sprint Architect',
    titleZh: '单日爆肝架构师',
    accentColor: '#F97316',
    glowColor: 'rgba(249, 115, 22, 0.28)',
    taglineZh: '平时风平浪静，一旦进入心流，一天干完一个季度的活。',
    taglineEn: 'Quiet until flow state hits — then a quarter ships in a day.',
    roastsZh: [
      '热力图上一根冲天柱，记录了那场史诗级上线',
      'DeadLine 是人类第一生产力，AI 是涡轮增压',
      '键盘冒烟那天，Git 提交记录自己都在发抖',
    ],
    roastsEn: [
      'One towering heatmap spike tells the whole war story',
      'Deadlines light the fuse; AI brings the rocket fuel',
      'Turned an entire sprint into one legendary marathon',
    ],
  },
  {
    id: 'weekend-shipper',
    badgeCode: 'WEEKEND // 40%+',
    titleEn: 'Weekend Shipper',
    titleZh: '周末突击上岸侠',
    accentColor: '#A78BFA',
    glowColor: 'rgba(167, 139, 250, 0.28)',
    taglineZh: '周一到周五在开会，真正的作品全靠周六日偷偷焊出来。',
    taglineEn: 'Weekdays are for meetings; weekends are when real code ships.',
    roastsZh: [
      '别人在露营，你在周日下午把 Side Project 推上了主干',
      '双休日的 Commit，才是写给自己的情书',
      '周五晚上建仓，周日晚上出 Demo',
    ],
    roastsEn: [
      'Friday night repo init, Sunday night working demo',
      'Saturday coffee + AI agent = unstoppable side project',
      'Your best commits never happened on a Tuesday',
    ],
  },
  {
    id: 'steady-craftsperson',
    badgeCode: 'STREAK // 21D+',
    titleEn: 'Steady Craftsperson',
    titleZh: '细水长流稳健派',
    accentColor: '#38BDF8',
    glowColor: 'rgba(56, 189, 248, 0.26)',
    taglineZh: '不靠玄学爆肝，靠日复一日的稳定输出把大工程磨成精品。',
    taglineEn: 'No frantic all-nighters — relentless daily craftsmanship.',
    roastsZh: [
      '绿格子连成万里长城，强迫症看了极度舒适',
      '把 AI 编程当成刷牙一样的日常肌肉记忆',
      '不卷熬夜，专卷连续提交天数',
    ],
    roastsEn: [
      'A heatmap streak built with metronome precision',
      'Consistent daily commits beat chaotic 4 AM rewrites',
      'Quietly compounding momentum every single week',
    ],
  },
  {
    id: 'vibe-rookie',
    badgeCode: 'VIBE // 2026',
    titleEn: 'Vibe Rookie',
    titleZh: '2026 赛博新势力',
    accentColor: '#2DD4BF',
    glowColor: 'rgba(45, 212, 191, 0.26)',
    taglineZh: '刚刚握住 AI 编程的方向盘，但每一次回车都在重塑未来。',
    taglineEn: 'Fresh behind the wheel of AI coding — momentum is just beginning.',
    roastsZh: [
      '虽然 Token 还没烧冒烟，但审美已经在线了',
      '2026 入场不晚，明年直接冲刺焚化炉榜',
      '克制调用，精准出手，主打一个优雅体验',
    ],
    roastsEn: [
      'Clean, deliberate prompts without melting a single GPU',
      'Just getting started — 2027 leaderboard is on notice',
      'Low noise, high curiosity, pure vibe coding energy',
    ],
  },
];

function findPersona(id) {
  return PERSONA_CATALOG.find((p) => p.id === id) || PERSONA_CATALOG[PERSONA_CATALOG.length - 1];
}

/**
 * 根据聚合指标确定性判定年度赛博人设
 */
export function evaluatePersona(metrics) {
  const totalTokens = Number(metrics?.totalTokens || 0);
  const heavyAiToolCount = Number(metrics?.heavyAiToolCount || 0);
  const lateNightShare = Number(metrics?.lateNightShare || 0);
  const cacheHitRate = Number(metrics?.cacheHitRate || 0);
  const peakDayShare = Number(metrics?.peakDayShare || 0);
  const activeDays = Number(metrics?.activeDays || 0);
  const weekendShare = Number(metrics?.weekendShare || 0);
  const longestStreakDays = Number(metrics?.longestStreakDays || 0);

  let selectedId = 'vibe-rookie';
  let triggerZh = '2026 年度 AI 编程探索启程';
  let triggerEn = 'Kicking off your 2026 AI coding journey';

  if (totalTokens >= 100_000_000) {
    selectedId = 'token-incinerator';
    triggerZh = `年度总 Token 达 ${(totalTokens / 1e8).toFixed(2)} 亿（≥ 1 亿阈值）`;
    triggerEn = `Annual volume hit ${(totalTokens / 1e6).toFixed(1)}M tokens (≥ 100M)`;
  } else if (heavyAiToolCount >= 3) {
    selectedId = 'polyglot-commander';
    triggerZh = `同时重度驾驭 ${heavyAiToolCount} 款 AI 编程工具（≥ 3 款阈值）`;
    triggerEn = `Actively commanding ${heavyAiToolCount} AI coding tools (≥ 3)`;
  } else if (lateNightShare >= 0.25) {
    selectedId = 'night-owl-conductor';
    triggerZh = `凌晨 00:00–05:00 深夜活跃占比 ${(lateNightShare * 100).toFixed(1)}%（≥ 25% 阈值）`;
    triggerEn = `00:00–05:00 late-night activity reached ${(lateNightShare * 100).toFixed(1)}% (≥ 25%)`;
  } else if (cacheHitRate >= 0.65) {
    selectedId = 'cache-wizard';
    triggerZh = `年度 Prompt 缓存命中率 ${(cacheHitRate * 100).toFixed(1)}%（≥ 65% 阈值）`;
    triggerEn = `Prompt cache hit rate reached ${(cacheHitRate * 100).toFixed(1)}% (≥ 65%)`;
  } else if (peakDayShare >= 0.15 && activeDays >= 2) {
    selectedId = 'sprint-architect';
    triggerZh = `最肝单日占比达 ${(peakDayShare * 100).toFixed(1)}%（≥ 15% 阈值）`;
    triggerEn = `Single peak day accounted for ${(peakDayShare * 100).toFixed(1)}% of annual total (≥ 15%)`;
  } else if (weekendShare >= 0.4) {
    selectedId = 'weekend-shipper';
    triggerZh = `周六日活跃占比达 ${(weekendShare * 100).toFixed(1)}%（≥ 40% 阈值）`;
    triggerEn = `Weekend activity reached ${(weekendShare * 100).toFixed(1)}% (≥ 40%)`;
  } else if (longestStreakDays >= 21) {
    selectedId = 'steady-craftsperson';
    triggerZh = `最长连续活跃 ${longestStreakDays} 天（≥ 21 天阈值）`;
    triggerEn = `Longest continuous coding streak hit ${longestStreakDays} days (≥ 21 days)`;
  }

  const persona = findPersona(selectedId);
  return {
    ...persona,
    triggerZh,
    triggerEn,
  };
}
