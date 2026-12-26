import type {
  ChatMessage,
  ChatResponse,
  DailyBriefingResponse,
  HealthSummaryResponse,
  MemoryItem,
  NewsFeedResponse,
  NewsSubscription,
  ReminderEvent,
  ReminderRule,
  SettingsPayload,
  SysAdminAppsResponse,
  SysAdminJob,
  SystemHealthResponse,
  TaskRecord,
  UserProfile
} from '../types/dongchen';

export function getTimeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return '早上好，先生';
  if (hour >= 11 && hour < 14) return '中午好，先生';
  if (hour >= 14 && hour < 18) return '下午好，先生';
  if (hour >= 18 && hour < 23) return '晚上好，先生';
  return '夜深了，先生';
}

export function formatClock(date = new Date()): string {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

export function formatShortTime(date = new Date()): string {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

export function createMockHealth(): SystemHealthResponse {
  return {
    checkedAt: new Date().toISOString(),
    cpuPercent: 14,
    memoryUsedGb: 9.8,
    memoryTotalGb: 32,
    memoryPercent: 31,
    diskFreeGb: 248,
    diskTotalGb: 512,
    networkOnline: true,
    networkLatencyMs: 22,
    voiceServiceReady: true,
    voiceEngineLabel: 'MiniMax · 缓存就绪',
    checks: [
      {
        id: 'cpu',
        label: 'CPU 负载',
        value: '14%',
        detail: '运行平稳，无高负载占用',
        status: 'ok'
      },
      {
        id: 'memory',
        label: '内存占用',
        value: '9.8 / 32 GB',
        detail: '余量充足（31%）',
        status: 'ok'
      },
      {
        id: 'disk',
        label: '系统磁盘',
        value: '剩余 248 GB',
        detail: 'C 盘空间健康',
        status: 'ok'
      },
      {
        id: 'network',
        label: '网络连接',
        value: '在线 · 22 ms',
        detail: '本地与外网链路通畅',
        status: 'ok'
      },
      {
        id: 'voice',
        label: '语音服务',
        value: '演示就绪',
        detail: '字幕同步开启 · 阶段 2 接入实时 TTS',
        status: 'ok'
      }
    ]
  };
}

export function createMockBriefing(now = new Date()): DailyBriefingResponse {
  const greetingTitle = getTimeGreeting(now);
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const dateText = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`;
  const weekdayText = weekdays[now.getDay()];

  return {
    dateText,
    weekdayText,
    city: '昆明',
    weatherCondition: '晴转多云',
    temperatureC: 16,
    tempRange: '9°C – 19°C',
    clothingTip: '早晚微凉，出门带件薄外套比较稳妥。',
    todoCount: 3,
    todos: [
      { id: 't1', time: '14:30', title: '确认周末出行车票与酒店', done: false },
      { id: 't2', time: '18:00', title: '取楼下驿站快递', done: false },
      { id: 't3', time: '22:30', title: '整理今日健康喝水与运动记录', done: false }
    ],
    highlights: [
      '昆明今日晴转多云，9–19°C，空气质量良，适合傍晚散步。',
      '本机硬件状态平稳，CPU 14%，内存占用 31%，磁盘余量充足。',
      '今日共有 3 项待办，最近一项是 14:30 确认周末车票。'
    ],
    greetingTitle,
    spokenLines: [
      `${greetingTitle}。东辰已上线，先给你汇报今天的情况。`,
      '本机硬件全部正常，CPU 占用 14%，内存和磁盘余量都很充足，网络在线。',
      '今天昆明晴转多云，9 到 19 度，早晚微凉，出门记得套件薄外套。',
      '日程上还有 3 件事待办，最近一项是下午两点半确认周末车票。好了，随时吩咐我。'
    ]
  };
}

export const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'msg-init-1',
    role: 'assistant',
    text: '先生，我已经切到日常待命状态了。想看今日简报、纠结晚上吃什么，或者记个提醒，直接说一声就行。',
    voiceText: '先生，我已经切到日常待命状态了，有事随时叫我。',
    timestamp: formatShortTime(),
    routeLabel: '本地规则 · 演示模式'
  }
];

export const QUICK_PROMPTS = [
  { id: 'briefing', label: '今日简报', prompt: '汇报今日简报' },
  { id: 'eat', label: '今晚吃什么', prompt: '今晚吃什么，预算 60 左右，清淡一点' },
  { id: 'water', label: '喝水打卡', prompt: '刚喝了一杯水，帮我打个卡' },
  { id: 'remind', label: '设个提醒', prompt: '30 分钟后提醒我起身活动一下' }
] as const;

export const MOCK_REMINDERS: ReminderEvent[] = [
  {
    id: 'rem-sedentary-1',
    category: 'sedentary',
    title: '久坐活动提醒',
    message: '先生，已经连续坐了 50 分钟，起来活动两分钟顺便喝口水吧。',
    createdAt: formatShortTime()
  },
  {
    id: 'rem-water-2',
    category: 'water',
    title: '饮水节奏提醒',
    message: '先生，今天喝水进度还差两杯，现在补一杯刚刚好。',
    createdAt: formatShortTime()
  },
  {
    id: 'rem-schedule-3',
    category: 'schedule',
    title: '日程临近提醒',
    message: '先生，再过 15 分钟要取楼下快递，别忘了带手机。',
    createdAt: formatShortTime()
  }
];

export function buildMockChatReply(input: string): ChatResponse {
  const q = input.trim();

  if (q.includes('简报') || q.includes('天气')) {
    return {
      replyText:
        '先生，结论先说：今天整体节奏轻松，重点留意两点。\n1. 天气：昆明晴转多云，9°C–19°C，早晚温差略大，出门带件薄外套。\n2. 待办：共 3 项，最近的是 14:30 确认周末车票，18:00 取快递。',
      voiceText: '先生，今天昆明晴转多云，9到19度，出门带件薄外套。日程共三项，两点半记得确认车票。',
      routeLabel: '每日简报 · Mock',
      cards: [
        {
          title: '天气与穿衣',
          meta: '昆明 · 16°C',
          description: '晴转多云（9°C–19°C），微风，建议薄卫衣加外套。',
          tag: '气象'
        },
        {
          title: '待办重点',
          meta: '3 项未完成',
          description: '14:30 确认周末车票与酒店；18:00 取驿站快递。',
          tag: '日程'
        }
      ]
    };
  }

  if (q.includes('吃') || q.includes('晚饭') || q.includes('午饭')) {
    return {
      replyText:
        '按先生 60 元以内、清淡不油腻的偏好，先挑了三个稳妥选择（已默认避开香菜和重辣）：',
      voiceText: '先生，挑了三家清淡又稳妥的：潮汕牛肉粿条、菌菇鸡汤饭，或者清汤鲜虾云吞面，人均都在五十以内。',
      routeLabel: '生活顾问 · Mock',
      cards: [
        {
          title: '潮汕鲜切牛肉粿条',
          meta: '人均约 ¥42 · 步行 8 分钟',
          description: '牛骨清汤底配嫩肉与牛丸，暖胃不腻，记得备注免芹菜香菜。',
          tag: '推荐'
        },
        {
          title: '云南菌菇汽锅鸡饭',
          meta: '人均约 ¥48 · 骑行 6 分钟',
          description: '汤鲜清爽、配时蔬，晚上吃负担小，出餐快。',
          tag: '清淡'
        },
        {
          title: '广式鲜虾云吞面',
          meta: '人均约 ¥32 · 步行 5 分钟',
          description: '预算友好，加一份白灼菜心刚刚好。',
          tag: '省时'
        }
      ]
    };
  }

  if (q.includes('喝水') || q.includes('打卡')) {
    return {
      replyText:
        '记下了，先生。今日饮水进度已更新为 5 / 8 杯（1,250 ml），距离今日目标还差 3 杯，节奏保持得不错。',
      voiceText: '收到，先生。已经记下这杯水，今天完成八分之五，节奏很稳。',
      routeLabel: '健康生活 · Mock',
      cards: [
        {
          title: '今日饮水进度',
          meta: '5 / 8 杯 · 63%',
          description: '下次建议饮水时间：1 小时后。久坐活动已完成 3 次。',
          tag: '已打卡'
        }
      ]
    };
  }

  if (q.includes('提醒') || q.includes('闹钟')) {
    return {
      replyText:
        '没问题，先生。已为你安排一条 30 分钟后的起身活动提醒；若届时你在全屏看视频或专注模式，我会静默记录角标不打扰。',
      voiceText: '好的先生，三十分钟后提醒你起身活动，全屏时我会自动静默。',
      routeLabel: '主动提醒引擎 · Mock',
      cards: [
        {
          title: '30 分钟后 · 起身活动',
          meta: '单次提醒 · 防打扰已开启',
          description: '到点后将以非阻塞轻卡片通知，支持一键推迟 30 分钟。',
          tag: '已排期'
        }
      ]
    };
  }

  return {
    replyText: `收到，先生。关于“${q}”，当前阶段 1 运行在本地演示模式，我先帮你记下意图。阶段 2 接通后端与记忆库后，我会结合你的历史偏好给出更精准的方案。`,
    voiceText: `收到，先生。我已经记下你的需求，当前是界面原型演示模式，随时可以继续测试其他指令。`,
    routeLabel: '日常陪聊 · Mock'
  };
}

/* ===== 演示模式（?demo=1）完整抽屉数据 ===== */

export function createMockProfile(): UserProfile {
  return {
    nickname: '先生',
    city: '昆明',
    dietary_preferences: ['清淡原味', '菌菇汤', '黑咖啡'],
    taboos: ['香菜', '重辣', '深夜高糖'],
    routines: ['23:30 准备休息', '午休 20 分钟', '傍晚散步 30 分钟'],
    interests: ['AI 工程', '极简美学', '数字效率'],
    notes: {}
  };
}

export function createMockMemories(): MemoryItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 1,
      category: 'taboo',
      content: '不吃香菜与重辣，点餐推荐自动过滤',
      tags: ['饮食', 'auto'],
      importance: 5,
      source: 'auto',
      created_at: now,
      updated_at: now
    },
    {
      id: 2,
      category: 'preference',
      content: '下午偏好无糖美式或温热清茶，避免冰饮',
      tags: ['饮品', '偏好'],
      importance: 4,
      source: 'manual',
      created_at: now,
      updated_at: now
    },
    {
      id: 3,
      category: 'fact',
      content: '常驻云南昆明，关注本地晴雨温差与穿衣节奏',
      tags: ['城市', '日常'],
      importance: 4,
      source: 'auto',
      created_at: now,
      updated_at: now
    },
    {
      id: 4,
      category: 'event',
      content: '本周末计划短途出行，需要提前确认车票与酒店',
      tags: ['日程'],
      importance: 3,
      source: 'manual',
      created_at: now,
      updated_at: now
    }
  ];
}

export function createMockHealthSummary(days = 7): HealthSummaryResponse {
  const today = new Date();
  const sampleWater = [7, 8, 6, 8, 7, 8, 5];
  const sampleExercise = [25, 35, 15, 40, 20, 30, 15];
  const sampleStretch = [4, 5, 3, 4, 4, 5, 3];
  const daily = Array.from({ length: Math.min(30, Math.max(1, days)) }, (_, idx) => {
    const offset = days - 1 - idx;
    const d = new Date(today.getTime() - offset * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const slot = idx % sampleWater.length;
    return {
      date: iso,
      water: sampleWater[slot],
      exercise: sampleExercise[slot],
      stretch: sampleStretch[slot],
      sleep: idx === days - 1 ? [{ id: 901, kind: 'sleep' as const, value: 7.5, created_at: `${iso}T07:45:00` }] : []
    };
  });
  return {
    days,
    targets: { water: 8, exercise: 30, stretch: 4 },
    today: daily[daily.length - 1],
    daily
  };
}

export function createMockNewsSubscriptions(): NewsSubscription[] {
  return [
    {
      id: 1,
      topic_type: 'news',
      name: '36氪 · 科技快讯',
      source_url: 'https://36kr.com/feed',
      keywords: ['AI', '端侧智能', '效率'],
      enabled: true
    },
    {
      id: 2,
      topic_type: 'news',
      name: '少数派 · 数字生活',
      source_url: 'https://sspai.com/feed',
      keywords: ['桌面美学', '工作流'],
      enabled: true
    },
    {
      id: 3,
      topic_type: 'market',
      name: '财经晚报参考',
      source_url: 'https://36kr.com/feed',
      keywords: ['宏观', '黄金'],
      enabled: true
    }
  ];
}

export function createMockNewsFeed(): NewsFeedResponse {
  const now = new Date().toISOString();
  return {
    stale: false,
    cached_at: now,
    items: [
      {
        title: '本地端侧 AI 助理进入多模态低功耗常态化阶段',
        summary: '新一代本地推理框架在桌面端实现更低内存占用与毫秒级语音响应，个人隐私数据可完全留存本机。',
        published_at: '今天 14:20',
        url: 'https://36kr.com/',
        source: '36氪 · 科技快讯'
      },
      {
        title: '无边框空间 HUD 交互设计：如何减少视觉噪点并提升专注力',
        summary: '通过动态光场衰减与层级景深控制，让高密度工具界面在深空视觉下保持呼吸感与无障碍对比度。',
        published_at: '今天 11:05',
        url: 'https://sspai.com/',
        source: '少数派 · 数字生活'
      },
      {
        title: '个人知识库与 FTS5 长期记忆实践：让对话越用越懂你',
        summary: '结合结构化画像与可控自动记事，既避免模型遗忘关键忌口，又保证每条记忆可审计、可随时撤销。',
        published_at: '昨天 21:40',
        url: 'https://sspai.com/',
        source: '少数派 · 数字生活'
      }
    ]
  };
}

export function createMockSysAdminApps(): SysAdminAppsResponse {
  return {
    allowed: ['notepad', 'calculator'],
    running: [{ pid: 4820, name: 'notepad.exe' }]
  };
}

export function createMockSysAdminJobs(): SysAdminJob[] {
  const in3s = new Date(Date.now() + 3000).toISOString();
  const in30s = new Date(Date.now() + 30000).toISOString();
  return [
    { id: 'telemetry_3s', next_run_time: in3s },
    { id: 'network_probe_30s', next_run_time: in30s },
    { id: 'reminder_tick_5s', next_run_time: in3s }
  ];
}

export function createMockRemindersList(): ReminderRule[] {
  const in30m = new Date(Date.now() + 30 * 60000).toISOString();
  return [
    {
      id: 'demo-rem-1',
      title: '起身活动并喝一杯温水',
      at: in30m,
      repeat: 'daily',
      category: 'water',
      enabled: true,
      nextAt: in30m,
      snoozeAt: null,
      mutedOn: null
    }
  ];
}

export function createMockTasksList(): TaskRecord[] {
  return [
    {
      id: 'dc8f2a91',
      tool: 'codex',
      task: '检查本机下载目录最近 7 天文档归类建议',
      summary: '检查本机下载目录最近 7 天文档归类建议',
      status: 'completed',
      created_at: new Date(Date.now() - 3600000).toISOString(),
      deadline: new Date(Date.now() - 3480000).toISOString(),
      result: '演示记录：已生成可回滚整理方案，共 4 份文档待归档。'
    }
  ];
}

export function createMockSettings(): SettingsPayload {
  return {
    city: '昆明',
    nickname: '先生',
    tts_speed: 1.0,
    tts_daily_limit: 3000,
    tts_monthly_limit: 90000,
    codex_daily_limit: 5,
    dnd_start: '23:30',
    dnd_end: '08:00',
    sleep_at: '23:30',
    sedentary_minutes: 50,
    cooldown_minutes: 45,
    sedentary_enabled: true,
    sleep_enabled: true,
    water_enabled: true,
    schedule_enabled: true,
    sysadmin_allowed_apps: ['notepad', 'calculator'],
    available_apps: [
      { id: 'notepad', label: '记事本' },
      { id: 'calculator', label: '计算器' },
      { id: 'code', label: 'VS Code' },
      { id: 'explorer', label: '资源管理器' },
      { id: 'edge', label: 'Edge 浏览器' },
      { id: 'chrome', label: 'Chrome 浏览器' },
      { id: 'wechat', label: '微信' }
    ],
    autostart_enabled: false,
    autostart_supported: true,
    minimax_api_key_configured: false,
    minimax_api_key_hint: '',
    minimax_group_id_configured: false,
    minimax_group_id_hint: '',
    minimax_tts_model: 'speech-02-hd',
    minimax_tts_url: 'https://api.minimaxi.com/v1/t2a_v2',
    minimax_chat_model: 'MiniMax-M3',
    available_tts_models: [
      'speech-02-hd',
      'speech-02-turbo',
      'speech-2.6-hd',
      'speech-2.6-turbo'
    ],
    cloud_push_enabled: true,
    cloud_push_url: '',
    cloud_push_token_configured: false,
    cloud_push_token_hint: '',
    update_manifest_url: '',
    app_version: '0.2.0',
    data_dir: '~/Library/Application Support/com.dongchen.advisor',
    available_cities: [
      '昆明', '北京', '上海', '广州', '深圳', '杭州', '南京', '武汉',
      '西安', '成都', '重庆', '天津', '苏州', '长沙', '郑州', '青岛', '厦门', '哈尔滨'
    ]
  };
}
