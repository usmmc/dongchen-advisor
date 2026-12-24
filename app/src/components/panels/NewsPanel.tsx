import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  addNewsSubscription,
  deleteNewsSubscription,
  fetchNewsFeed,
  fetchNewsSubscriptions,
  updateNewsSubscription
} from '../../services/api';
import type {
  NewsFeedItem,
  NewsSubscription,
  NewsTopicType
} from '../../types/dongchen';
import {
  ExternalLinkIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon
} from '../Icons';
import styles from './Panels.module.css';

interface NewsPanelProps {
  onReplayBriefing: () => void;
}

const TOPIC_LABELS: Record<NewsTopicType, string> = {
  news: '新闻科技',
  sports: '体育赛事',
  market: '财经行情'
};

const RSS_PRESETS: Array<{
  topic_type: NewsTopicType;
  name: string;
  source_url: string;
  keywords: string;
}> = [
  {
    topic_type: 'news',
    name: 'IT之家',
    source_url: 'https://www.ithome.com/rss/',
    keywords: '数码,AI'
  },
  {
    topic_type: 'market',
    name: '华尔街见闻参考',
    source_url: 'https://36kr.com/feed',
    keywords: '行情,黄金,A股'
  },
  {
    topic_type: 'sports',
    name: '赛事关注',
    source_url: 'https://sspai.com/feed',
    keywords: 'NBA,电竞'
  }
];

function parseKeywords(raw: string): string[] {
  return raw
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanRssSummary(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function NewsPanel({ onReplayBriefing }: NewsPanelProps) {
  const [subs, setSubs] = useState<NewsSubscription[]>([]);
  const [items, setItems] = useState<NewsFeedItem[]>([]);
  const [stale, setStale] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [topicType, setTopicType] = useState<NewsTopicType>('news');
  const [subName, setSubName] = useState('');
  const [subUrl, setSubUrl] = useState('https://36kr.com/feed');
  const [subKeywords, setSubKeywords] = useState('');
  const [subAdding, setSubAdding] = useState(false);

  const [quickKeyword, setQuickKeyword] = useState('');
  const [topicFilter, setTopicFilter] = useState<NewsTopicType | 'all'>('all');
  const [notice, setNotice] = useState<{
    level: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const loadSubscriptions = useCallback(async () => {
    try {
      const subList = await fetchNewsSubscriptions();
      setSubs(subList);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '读取订阅列表失败'
      });
    }
  }, []);

  const loadFeed = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    if (forceRefresh) setNotice(null);
    try {
      const feedData = await fetchNewsFeed(forceRefresh);
      setItems(feedData.items);
      setStale(feedData.stale);
      setCachedAt(feedData.cached_at);
      if (forceRefresh) {
        setNotice({
          level: feedData.stale ? 'warn' : 'ok',
          text: feedData.stale
            ? '部分源抓取超时，当前展示最近缓存资讯。'
            : `已刷新 ${feedData.items.length} 条最新资讯。`
        });
      }
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '加载资讯流失败'
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadAll = useCallback(
    async (forceRefresh = false) => {
      await Promise.all([loadSubscriptions(), loadFeed(forceRefresh)]);
    },
    [loadFeed, loadSubscriptions]
  );

  useEffect(() => {
    void loadSubscriptions();
    void loadFeed(false);
  }, [loadFeed, loadSubscriptions]);

  const handleAddSub = async (e: FormEvent) => {
    e.preventDefault();
    const name = subName.trim();
    const url = subUrl.trim();
    if (!name || !url || subAdding) return;
    setSubAdding(true);
    setNotice(null);
    try {
      const created = await addNewsSubscription({
        topic_type: topicType,
        name,
        source_url: url,
        keywords: parseKeywords(subKeywords),
        enabled: true
      });
      setSubs((prev) => [...prev, created]);
      setSubName('');
      setSubKeywords('');
      setNotice({
        level: 'ok',
        text: `已添加订阅「${created.name}」，点击“刷新资讯”拉取最新内容。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `添加失败：${err.message}` : '添加订阅失败'
      });
    } finally {
      setSubAdding(false);
    }
  };

  const handleQuickAddKeyword = async (e: FormEvent) => {
    e.preventDefault();
    const kw = quickKeyword.trim();
    if (!kw) return;
    setNotice(null);
    try {
      const target = subs.find((s) => s.enabled) ?? subs[0];
      if (!target) {
        const created = await addNewsSubscription({
          topic_type: 'news',
          name: `关键词 · ${kw}`,
          source_url: 'https://36kr.com/feed',
          keywords: [kw],
          enabled: true
        });
        setSubs([created]);
      } else {
        const merged = Array.from(new Set([...target.keywords, kw]));
        const updated = await updateNewsSubscription(target.id, {
          keywords: merged
        });
        setSubs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      }
      setQuickKeyword('');
      setNotice({ level: 'ok', text: `已将关键词「${kw}」加入关注列表。` });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `添加关键词失败：${err.message}` : '操作失败'
      });
    }
  };

  const handleToggleSub = async (sub: NewsSubscription) => {
    try {
      const updated = await updateNewsSubscription(sub.id, {
        enabled: !sub.enabled
      });
      setSubs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '更新订阅状态失败'
      });
    }
  };

  const handleDeleteSub = async (id: number) => {
    try {
      await deleteNewsSubscription(id);
      setSubs((prev) => prev.filter((s) => s.id !== id));
      setNotice({ level: 'ok', text: '已移除该资讯订阅源。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '删除订阅失败'
      });
    }
  };

  const sourceTopicMap = useMemo(() => {
    const map = new Map<string, NewsTopicType>();
    for (const s of subs) {
      map.set(s.name, s.topic_type);
    }
    return map;
  }, [subs]);

  const groupedItems = useMemo(() => {
    const filtered = items.filter((item) => {
      if (topicFilter === 'all') return true;
      return (sourceTopicMap.get(item.source) ?? 'news') === topicFilter;
    });
    const groups = new Map<string, NewsFeedItem[]>();
    for (const item of filtered) {
      const list = groups.get(item.source) ?? [];
      list.push(item);
      groups.set(item.source, list);
    }
    return Array.from(groups.entries());
  }, [items, sourceTopicMap, topicFilter]);

  return (
    <div className={styles.panelStack} data-panel="news">
      <div className={styles.rowBetween}>
        <button
          type="button"
          className={styles.btnPrimary}
          disabled={refreshing}
          onClick={() => void loadAll(true)}
        >
          <RefreshIcon size={13} />
          <span>{refreshing ? '抓取刷新中…' : '刷新资讯'}</span>
        </button>
        <button
          type="button"
          className={styles.btnSecondary}
          onClick={onReplayBriefing}
        >
          <span>重播今日简报</span>
        </button>
      </div>

      {notice && (
        <div
          className={`${styles.statusBar} ${
            notice.level === 'ok'
              ? styles.statusOk
              : notice.level === 'warn'
                ? styles.statusWarn
                : styles.statusError
          }`}
          role={notice.level === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {stale && (
        <div className={`${styles.statusBar} ${styles.statusWarn}`} role="status">
          当前展示为本地缓存资讯（部分外部 RSS 源超时或离线）。
        </div>
      )}

      {/* 1. 关注关键词与订阅管理 */}
      <section className={styles.section} aria-label="关注主题与订阅源">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>关注主题（{subs.length} 个源）</h3>
          {cachedAt && (
            <span className={styles.sectionMeta}>
              更新：{cachedAt.slice(11, 19)}
            </span>
          )}
        </div>

        {/* 快速添加关注关键词 */}
        <form className={styles.row} onSubmit={handleQuickAddKeyword}>
          <label className="sr-only" htmlFor="news-quick-keyword">
            添加关注关键词
          </label>
          <input
            id="news-quick-keyword"
            type="text"
            className={styles.input}
            placeholder="快速添加关注关键词（如 AI、黄金、NBA）…"
            value={quickKeyword}
            onChange={(e) => setQuickKeyword(e.target.value)}
          />
          <button
            type="submit"
            className={styles.btnSecondary}
            disabled={!quickKeyword.trim()}
          >
            <PlusIcon size={12} />
            <span>加关键词</span>
          </button>
        </form>

        <div className={styles.list}>
          {subs.map((sub) => (
            <div
              key={sub.id}
              className={styles.itemCard}
              data-sub-id={sub.id}
            >
              <div className={styles.rowBetween}>
                <div className={styles.row}>
                  <span className={`${styles.badge} ${styles.badgeAccent}`}>
                    {TOPIC_LABELS[sub.topic_type] ?? sub.topic_type}
                  </span>
                  <strong className={styles.itemTitle}>{sub.name}</strong>
                </div>
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => void handleToggleSub(sub)}
                  >
                    {sub.enabled ? '停用' : '启用'}
                  </button>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    onClick={() => void handleDeleteSub(sub.id)}
                    aria-label={`删除订阅：${sub.name}`}
                  >
                    <TrashIcon size={12} />
                  </button>
                </div>
              </div>
              {sub.keywords.length > 0 && (
                <div className={styles.chipRow}>
                  {sub.keywords.map((kw) => (
                    <span key={kw} className={styles.badge}>
                      {kw}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 新增 RSS 订阅源 */}
        <form className={styles.panelStack} onSubmit={handleAddSub}>
          <div className={styles.chipRow}>
            <span className={styles.sectionMeta}>快速填入：</span>
            {RSS_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                className={styles.chip}
                onClick={() => {
                  setTopicType(preset.topic_type);
                  setSubName(preset.name);
                  setSubUrl(preset.source_url);
                  setSubKeywords(preset.keywords);
                }}
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className={styles.grid2}>
            <select
              className={styles.select}
              value={topicType}
              onChange={(e) => setTopicType(e.target.value as NewsTopicType)}
              aria-label="订阅频道分类"
            >
              <option value="news">新闻科技</option>
              <option value="sports">体育赛事</option>
              <option value="market">财经行情</option>
            </select>
            <input
              type="text"
              className={styles.input}
              placeholder="订阅名称（如 科技精选）"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
            />
          </div>

          <input
            type="url"
            className={styles.input}
            placeholder="RSS 地址（https://...）"
            value={subUrl}
            onChange={(e) => setSubUrl(e.target.value)}
          />

          <div className={styles.row}>
            <input
              type="text"
              className={styles.input}
              placeholder="关键词（逗号分隔）"
              value={subKeywords}
              onChange={(e) => setSubKeywords(e.target.value)}
            />
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={!subName.trim() || !subUrl.trim() || subAdding}
            >
              <PlusIcon size={12} />
              <span>{subAdding ? '保存中…' : '新增订阅'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 2. 分组资讯流 */}
      <section className={styles.section} aria-label="最新资讯流">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>资讯要点（{items.length} 条）</h3>
          <div className={styles.chipRow}>
            {(['all', 'news', 'sports', 'market'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={styles.chip}
                data-active={topicFilter === key}
                onClick={() => setTopicFilter(key)}
              >
                {key === 'all' ? '全部' : TOPIC_LABELS[key]}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className={styles.emptyState}>正在拉取订阅资讯…</div>
        ) : groupedItems.length === 0 ? (
          <div className={styles.emptyState}>
            暂无可展示资讯。可点击上方“刷新资讯”重新抓取，或新增可用的 RSS 订阅源。
          </div>
        ) : (
          groupedItems.map(([sourceName, sourceItems]) => (
            <div key={sourceName} className={styles.list}>
              <div className={styles.rowBetween}>
                <span className={`${styles.badge} ${styles.badgeOk}`}>
                  {sourceName}
                </span>
                <span className={styles.sectionMeta}>
                  {sourceItems.length} 条
                </span>
              </div>
              {sourceItems.slice(0, 8).map((item, idx) => (
                <article key={`${item.url}-${idx}`} className={styles.itemCard}>
                  <strong className={styles.itemTitle}>{item.title}</strong>
                  {item.summary && (
                    <p className={styles.itemText}>
                      {cleanRssSummary(item.summary)}
                    </p>
                  )}
                  <div className={styles.rowBetween}>
                    <a
                      className={styles.linkInline}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLinkIcon size={12} />
                      <span>阅读原文</span>
                    </a>
                    {item.published_at && (
                      <span className={styles.itemMeta}>
                        {item.published_at.slice(0, 22)}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
