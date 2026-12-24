import { useState } from 'react';
import { createHealthCheckin } from '../../services/api';
import type { RichChatCard } from '../../types/dongchen';
import { ExternalLinkIcon, HeartIcon } from '../Icons';
import styles from './Cards.module.css';

interface RecommendCardProps {
  cards: RichChatCard[];
  onOpenHealthPanel?: () => void;
  onHealthMutated?: () => void;
}

const LIFE_CATEGORY_LABELS: Record<string, string> = {
  food: '美食',
  play: '休闲',
  route: '路线'
};

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function RecommendCard({
  cards,
  onOpenHealthPanel,
  onHealthMutated
}: RecommendCardProps) {
  const [waterAdding, setWaterAdding] = useState(false);
  const [waterDelta, setWaterDelta] = useState(0);

  if (cards.length === 0) return null;

  const shoppingDisclaimer = cards.find(
    (c): c is Extract<RichChatCard, { kind: 'shopping' }> =>
      c.kind === 'shopping' && Boolean(c.disclaimer)
  )?.disclaimer;

  const hasFallbackLife = cards.some(
    (c) => c.kind === 'life' && c.data.source_type === 'fallback'
  );

  const handleQuickWater = async () => {
    if (waterAdding) return;
    setWaterAdding(true);
    try {
      await createHealthCheckin({ kind: 'water', value: 1 });
      setWaterDelta((n) => n + 1);
      onHealthMutated?.();
    } catch {
      // ignore inline failure
    } finally {
      setWaterAdding(false);
    }
  };

  return (
    <div className={styles.cardGroup} data-card-group="recommend">
      {cards.map((card, idx) => {
        if (card.kind === 'life') {
          const item = card.data;
          const isFallback = item.source_type === 'fallback';
          return (
            <div key={`life-${idx}`} className={styles.card} data-card-kind="life">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleRow}>
                  <strong className={styles.cardTitle}>{item.name}</strong>
                  <span className={`${styles.pill} ${styles.pillAccent}`}>
                    {LIFE_CATEGORY_LABELS[item.category] ?? item.category}
                  </span>
                </div>
                <span className={styles.cardMeta}>{item.budget_hint}</span>
              </div>
              <p className={styles.cardDesc}>{item.reason}</p>
              <p className={styles.cardSub}>{item.address_hint}</p>
              <div className={styles.linkRow}>
                <a
                  className={styles.linkBtn}
                  href={item.map_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon size={12} />
                  <span>打开地图搜索</span>
                </a>
                {isFallback && (
                  <span className={`${styles.pill} ${styles.pillWarn}`}>
                    通用建议 · 请核对营业状态
                  </span>
                )}
              </div>
            </div>
          );
        }

        if (card.kind === 'shopping') {
          const item = card.data;
          return (
            <div
              key={`shopping-${idx}`}
              className={styles.card}
              data-card-kind="shopping"
            >
              <div className={styles.cardHeader}>
                <strong className={styles.cardTitle}>{item.name}</strong>
                <span className={styles.cardMeta}>{item.reference_price}</span>
              </div>
              <div className={styles.prosCons}>
                <span className={styles.pros}>优势：{item.pros}</span>
                <span className={styles.cons}>避坑：{item.cons}</span>
              </div>
              {item.search_links.length > 0 && (
                <div className={styles.linkRow}>
                  {item.search_links.map((link) => (
                    <a
                      key={`${link.platform}-${link.url}`}
                      className={styles.linkBtn}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLinkIcon size={12} />
                      <span>去{link.platform}查看</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (card.kind === 'news') {
          const item = card.data;
          return (
            <div key={`news-${idx}`} className={styles.card} data-card-kind="news">
              <div className={styles.cardHeader}>
                <strong className={styles.cardTitle}>{item.title}</strong>
                <span className={`${styles.pill} ${styles.pillOk}`}>
                  {item.source}
                </span>
              </div>
              {item.summary && (
                <p className={styles.cardDesc}>{stripHtmlTags(item.summary)}</p>
              )}
              <div className={styles.linkRow}>
                <a
                  className={styles.linkBtn}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon size={12} />
                  <span>阅读原文</span>
                </a>
                {item.published_at && (
                  <span className={styles.cardSub}>{item.published_at}</span>
                )}
              </div>
            </div>
          );
        }

        if (card.kind === 'health') {
          const day = card.data;
          const targets = card.targets ?? { water: 8, exercise: 30, stretch: 4 };
          const waterCount = day.water + waterDelta;
          return (
            <div
              key={`health-${idx}`}
              className={styles.card}
              data-card-kind="health"
            >
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleRow}>
                  <HeartIcon size={13} />
                  <strong className={styles.cardTitle}>
                    今日健康进度（{day.date}）
                  </strong>
                </div>
                <span className={`${styles.pill} ${styles.pillOk}`}>
                  实时同步
                </span>
              </div>
              <div className={styles.healthGrid}>
                <div className={styles.healthStat}>
                  <span className={styles.healthStatLabel}>饮水</span>
                  <span className={styles.healthStatVal}>
                    {waterCount} / {targets.water} 杯
                  </span>
                </div>
                <div className={styles.healthStat}>
                  <span className={styles.healthStatLabel}>运动</span>
                  <span className={styles.healthStatVal}>
                    {day.exercise} / {targets.exercise} 分
                  </span>
                </div>
                <div className={styles.healthStat}>
                  <span className={styles.healthStatLabel}>久坐活动</span>
                  <span className={styles.healthStatVal}>
                    {day.stretch} / {targets.stretch} 次
                  </span>
                </div>
              </div>
              <div className={styles.linkRow}>
                <button
                  type="button"
                  className={styles.linkBtn}
                  disabled={waterAdding}
                  onClick={() => void handleQuickWater()}
                >
                  <span>{waterAdding ? '记录中…' : '喝水 +1 杯'}</span>
                </button>
                {onOpenHealthPanel && (
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={onOpenHealthPanel}
                  >
                    <span>打开健康打卡</span>
                  </button>
                )}
              </div>
            </div>
          );
        }

        // 通用信息卡片
        const info = card.data;
        return (
          <div key={`info-${idx}`} className={styles.card} data-card-kind="info">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleRow}>
                <strong className={styles.cardTitle}>{info.title}</strong>
                {info.tag && (
                  <span className={`${styles.pill} ${styles.pillOk}`}>
                    {info.tag}
                  </span>
                )}
              </div>
              <span className={styles.cardMeta}>{info.meta}</span>
            </div>
            <p className={styles.cardDesc}>{info.description}</p>
          </div>
        );
      })}

      {shoppingDisclaimer && (
        <p className={styles.disclaimer}>
          提示：{shoppingDisclaimer}（东辰只提供参考与直达链接，绝不自动下单或代付）。
        </p>
      )}
      {hasFallbackLife && (
        <p className={styles.disclaimer}>
          提示：当前生活建议基于通用攻略并已结合忌口过滤，出发前请通过地图核对实时营业状态。
        </p>
      )}
    </div>
  );
}
