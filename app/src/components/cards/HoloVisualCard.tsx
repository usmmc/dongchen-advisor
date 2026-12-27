import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TASSEL_SILVER_ART } from '../../assets/art';
import {
  mountConstellationHoloCanvas,
  mountRouteHoloCanvas,
  mountWeatherHoloCanvas
} from '../../lib/holoVisualCanvas';
import { soundEngine } from '../../lib/soundEngine';
import type {
  AssociationTraceItem,
  VisualImageGenerateResponse,
  VisualScenePayload,
  WebSourceItem
} from '../../types/dongchen';
import styles from './HoloVisualCard.module.css';

interface HoloVisualCardProps {
  scene: VisualScenePayload;
  requestScenicImage?: (prompt: string) => Promise<VisualImageGenerateResponse>;
  autoGenerateScenic?: boolean;
  reducedMotion?: boolean;
  imageOverride?: string;
  hideExpand?: boolean;
}

const crestByTheme = {
  route: TASSEL_SILVER_ART.holoSceneRoute,
  weather: TASSEL_SILVER_ART.holoSceneWeather,
  timeline: TASSEL_SILVER_ART.holoSceneTimeline,
  compare: TASSEL_SILVER_ART.holoSceneCompare,
  mind: TASSEL_SILVER_ART.holoSceneMind,
  life: TASSEL_SILVER_ART.holoSceneLife
};

function safeWebUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw, window.location.href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

function labelForMotif(motif: string): string {
  const labels: Record<string, string> = {
    sun: '晴光', rain: '细雨', cloud: '云雾', wind: '微风', night: '夜色'
  };
  return labels[motif] || motif;
}

function uniqueAssociations(scene: VisualScenePayload): AssociationTraceItem[] {
  const seen = new Set<string>();
  return [...(scene.inferences || []), ...(scene.associations || [])].filter((item) => {
    const key = [item.type, item.label, item.from, item.to, item.reason].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return Boolean(item.label || item.from || item.to || item.reason);
  });
}

function uniqueSources(scene: VisualScenePayload): WebSourceItem[] {
  const seen = new Set<string>();
  return [...(scene.webNodes || []), ...(scene.web_sources || [])].filter((source) => {
    const key = source.url || `${source.title}|${source.domain}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return Boolean(source.title || source.url);
  });
}

export function HoloVisualCard({
  scene,
  requestScenicImage,
  autoGenerateScenic = true,
  reducedMotion = false,
  imageOverride,
  hideExpand = false
}: HoloVisualCardProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [image, setImage] = useState<string>();
  const [imageLoading, setImageLoading] = useState(false);
  const routeCanvas = useRef<HTMLCanvasElement>(null);
  const weatherCanvas = useRef<HTMLCanvasElement>(null);
  const constellationCanvas = useRef<HTMLCanvasElement>(null);
  const associations = useMemo(() => uniqueAssociations(scene), [scene]);
  const sources = useMemo(() => uniqueSources(scene), [scene]);
  const crest = crestByTheme[scene.theme];

  useEffect(() => {
    const prompt = scene.scenic_prompt?.trim();
    if (!prompt || !requestScenicImage || !autoGenerateScenic) {
      setImage(undefined);
      setImageLoading(false);
      return;
    }
    let active = true;
    setImage(undefined);
    setImageLoading(true);
    void requestScenicImage(prompt).then((result) => {
      if (!active) return;
      setImage(result.ok && result.image_url ? result.image_url : undefined);
    }).catch(() => {
      if (active) setImage(undefined);
    }).finally(() => {
      if (active) setImageLoading(false);
    });
    return () => { active = false; };
  }, [scene.scenic_prompt, requestScenicImage, autoGenerateScenic]);

  useEffect(() => {
    if (hideExpand) return;
    soundEngine.play('holo_reveal');
  }, [hideExpand, scene.centralLabel, scene.kind, scene.theme]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        soundEngine.play('lightbox_close');
        setLightboxOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  useEffect(() => {
    const node = routeCanvas.current;
    if (!node || scene.kind !== 'route_map') return;
    const control = mountRouteHoloCanvas(node, scene.origin || '出发地', scene.destination || '目的地', reducedMotion);
    return control.destroy;
  }, [scene.kind, scene.origin, scene.destination, reducedMotion]);

  useEffect(() => {
    const node = weatherCanvas.current;
    if (!node || scene.kind !== 'weather_scene') return;
    const control = mountWeatherHoloCanvas(node, scene.motif || scene.condition || 'sun', reducedMotion);
    return control.destroy;
  }, [scene.kind, scene.motif, scene.condition, reducedMotion]);

  useEffect(() => {
    const node = constellationCanvas.current;
    if (!node || scene.kind !== 'constellation') return;
    const control = mountConstellationHoloCanvas(
      node, scene.memoryNodes?.length || 0, sources.length, associations.length, reducedMotion
    );
    return control.destroy;
  }, [scene.kind, scene.memoryNodes?.length, sources.length, associations.length, reducedMotion]);

  const routeAssociation = scene.kind === 'route_map'
    ? associations.find((item) => item.type === 'implicit_origin' || item.label?.includes('居住地'))
    : undefined;
  const motif = scene.motif || scene.condition || 'sun';

  return (
    <>
      <section className={styles.card} aria-label="全息视觉答案">
        <img
          className={styles.cornerFrame}
          src={TASSEL_SILVER_ART.holoCardCornerKit}
          alt=""
          aria-hidden="true"
        />
        <img className={styles.crestWatermark} src={crest} alt="" aria-hidden="true" />
        <header className={styles.header}>
          <div className={styles.headingGroup}>
            <span className={styles.crestBadge} aria-hidden="true">
              <img className={styles.crestMini} src={crest} alt="" />
            </span>
            <div className={styles.heading}>
              <span className={styles.eyebrow}>HOLOGRAPHIC ANSWER</span>
              <strong>{scene.centralLabel || headingFor(scene.kind)}</strong>
            </div>
          </div>
          {!hideExpand && (
            <button
              type="button"
              className={styles.expandButton}
              onMouseEnter={() => soundEngine.play('hover')}
              onClick={() => {
                soundEngine.play('lightbox_open');
                setLightboxOpen(true);
              }}
            >
              放大全息视图
            </button>
          )}
        </header>
        <div className={styles.body}>
          {scene.kind === 'route_map' && (
            <>
              <canvas className={styles.routeCanvas} ref={routeCanvas} aria-label={`${scene.origin || '出发地'}至${scene.destination || '目的地'}路线示意`} />
              {routeAssociation && (
                <p className={styles.associationBadge}>
                  <span>{routeAssociation.label || '路线联想'}</span>
                  {routeAssociation.from && <span>{routeAssociation.from}</span>}
                  {routeAssociation.to && <span>→ {routeAssociation.to.replace(/^.*?→\s*/, '')}</span>}
                </p>
              )}
              <div className={styles.modeList}>
                {(scene.modes || []).map((mode, index) => (
                  <div className={styles.mode} key={`${mode.name || mode.label || 'mode'}-${index}`}>
                    <span className={styles.modeName}>{mode.label || mode.name || '路线'}</span>
                    <span>{mode.time || '时间待核实'}</span>
                    <span>{mode.cost || '费用待核实'}</span>
                    {mode.detail && <span className={styles.modeDetail}>{mode.detail}</span>}
                  </div>
                ))}
              </div>
              {safeWebUrl(scene.mapUrl) && (
                <a className={styles.actionLink} href={safeWebUrl(scene.mapUrl)} target="_blank" rel="noopener noreferrer">高德地图直达 ↗</a>
              )}
            </>
          )}

          {scene.kind === 'timeline' && (
            <div className={styles.timeline}>
              {(scene.items || []).map((raw, index) => {
                const item = raw as { time?: string; label?: string; detail?: string };
                return (
                  <article className={styles.timelineItem} key={`${item.time || index}-${index}`}>
                    <span className={styles.timelineRail} aria-hidden="true" />
                    <time className={styles.timeBadge}>{item.time || '待定'}</time>
                    <div className={styles.timelineCopy}>
                      <strong>{item.label || '安排'}</strong>
                      {item.detail && <p>{item.detail}</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {scene.kind === 'weather_scene' && (
            <>
              <canvas className={styles.weatherCanvas} ref={weatherCanvas} aria-label={`${scene.city || '天气'}氛围示意`} />
              <div className={styles.weatherHeader}>
                <strong>{scene.city || '当地天气'}</strong>
                <span>{scene.tempRange || '气温待核实'}</span>
                <span className={styles.motif}>{labelForMotif(motif)}</span>
              </div>
              {scene.tip && <p className={styles.tip}>{scene.tip}</p>}
            </>
          )}

          {scene.kind === 'comparison' && (
            <div className={styles.compareList}>
              {(scene.items || []).map((raw, index) => {
                const item = raw as { name?: string; price?: string; score?: number | null; pro?: string; con?: string; url?: string };
                const content = (
                  <>
                    <div className={styles.compareTitle}><strong>{item.name || '备选方案'}</strong>{item.price && <span>{item.price}</span>}</div>
                    {typeof item.score === 'number' && <div className={styles.scoreTrack}><span style={{ width: `${Math.max(0, Math.min(100, item.score))}%` }} /></div>}
                    {(item.pro || item.con) && <div className={styles.compareDetails}>{item.pro && <span>＋ {item.pro}</span>}{item.con && <span>－ {item.con}</span>}</div>}
                  </>
                );
                const href = safeWebUrl(item.url);
                return href ? <a className={styles.compareRow} href={href} target="_blank" rel="noopener noreferrer" key={`${item.name || index}-${index}`}>{content}</a> : <article className={styles.compareRow} key={`${item.name || index}-${index}`}>{content}</article>;
              })}
            </div>
          )}

          {scene.kind === 'constellation' && (
            <>
              <canvas className={styles.constellationCanvas} ref={constellationCanvas} aria-label="记忆、推理与联网信源关系示意" />
              {(associations.length > 0 || (scene.memoryNodes?.length || 0) > 0) && (
                <section className={styles.evidenceSection}>
                  <h3>记忆联想脉络</h3>
                  <div className={styles.chipList}>
                    {(scene.memoryNodes || []).slice(0, 6).map((node, index) => <span className={styles.chip} key={`memory-${index}`}>{node.type ? `${node.type} · ` : ''}{node.label}</span>)}
                    {associations.slice(0, 8).map((item, index) => <span className={styles.chip} key={`association-${index}`} title={item.reason}>{item.label || item.type || item.reason}{item.from && ` · ${item.from}`}{item.to && ` → ${item.to}`}</span>)}
                  </div>
                </section>
              )}
              {sources.length > 0 && (
                <section className={styles.evidenceSection}>
                  <h3>实时联网信源</h3>
                  <div className={styles.chipList}>
                    {sources.slice(0, 8).map((source, index) => {
                      const href = safeWebUrl(source.url);
                      const title = source.title || source.domain || '网页来源';
                      return href ? <a className={styles.sourceChip} href={href} target="_blank" rel="noopener noreferrer" key={`source-${index}`} title={source.excerpt || source.snippet}>{title} ↗</a> : <span className={styles.chip} key={`source-${index}`}>{title}</span>;
                    })}
                  </div>
                </section>
              )}
              {(scene.takeaways || []).filter(Boolean).slice(0, 3).length > 0 && (
                <ul className={styles.takeaways}>{scene.takeaways?.filter(Boolean).slice(0, 3).map((line, index) => <li key={index}>{line}</li>)}</ul>
              )}
            </>
          )}

          {imageLoading && <div className={styles.imageLoading}>全息意境显影中…</div>}
          {(image || imageOverride) && <img className={styles.scenicImage} src={image || imageOverride} alt="全息意境插画" />}
        </div>
      </section>
      {lightboxOpen && typeof document !== 'undefined' && createPortal(
        <div
          className={styles.lightbox}
          role="dialog"
          aria-modal="true"
          aria-label="全息视觉全屏预览"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              soundEngine.play('lightbox_close');
              setLightboxOpen(false);
            }
          }}
        >
          <div className={styles.lightboxPanel}>
            <button
              type="button"
              className={styles.closeButton}
              onClick={() => {
                soundEngine.play('lightbox_close');
                setLightboxOpen(false);
              }}
              aria-label="关闭全息视图"
            >
              ×
            </button>
            <HoloVisualCard scene={scene} autoGenerateScenic={false} reducedMotion={reducedMotion} imageOverride={image} hideExpand />
            {associations.length > 0 && <section className={styles.lightboxEvidence}><h3>完整联想链</h3>{associations.map((item, index) => <p key={index}>{[item.label, item.from, item.to, item.reason].filter(Boolean).join(' · ')}</p>)}</section>}
            {sources.length > 0 && <section className={styles.lightboxEvidence}><h3>联网信源</h3>{sources.map((source, index) => <p key={index}>{safeWebUrl(source.url) ? <a href={safeWebUrl(source.url)} target="_blank" rel="noopener noreferrer">{source.title} ↗</a> : source.title}{source.excerpt && ` — ${source.excerpt}`}</p>)}</section>}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

function headingFor(kind: VisualScenePayload['kind']) {
  const titles: Record<VisualScenePayload['kind'], string> = {
    route_map: '行程轨迹', timeline: '时间脉络', weather_scene: '天气意境', comparison: '方案对照', constellation: '记忆与证据'
  };
  return titles[kind];
}
