import bootAstrolabeRingUrl from './boot-astrolabe-ring.png';
import diagnosticPulseArcUrl from './diagnostic-pulse-arc.png';
import globeOrbitalHaloUrl from './globe-orbital-halo.png';
import hemisphereCoronaRimUrl from './hemisphere-corona-rim.png';
import horizonCoronaRimUrl from './horizon-corona-rim.png';
import inputDockNodeUrl from './input-dock-node.png';
import neuralNebulaVeilUrl from './neural-nebula-veil.png';
import somaFilamentBarUrl from './soma-filament-bar.png';
import starNodeHdUrl from './star-node-hd.png';
import synapseCoreNodeUrl from './synapse-core-node.png';

/**
 * 「流苏白银（Tassel Silver）」高清真透明 RGBA PNG 美术资产清单
 * 均经 tken.lol 生图接口生成并做无损黑底转透明通道与边缘羽化处理，零接缝合成。
 */
export const TASSEL_SILVER_ART = {
  /** 居中态专属：360° 真圆形同心冰银轨道星环（取代四向拼接弧段，完美贴合球体轮廓） */
  globeOrbitalHalo: globeOrbitalHaloUrl,
  /** 左右贴边巨球专属：冰银星环日冕半弧（垂直方向） */
  hemisphereCoronaRim: hemisphereCoronaRimUrl,
  /** 上下贴边巨球专属：行星地平线冰银日冕弧（水平方向） */
  horizonCoronaRim: horizonCoronaRimUrl,
  /** 神经网络侧边栏专属：流苏银丝轻纱脉络背景（紧贴巨球走廊一侧，柔和消散绝不压文字） */
  neuralNebulaVeil: neuralNebulaVeilUrl,
  /** 大标题星核下方水平流苏银丝分界光带 */
  somaFilamentBar: somaFilamentBarUrl,
  /** 居中态铂银四角星芒节点 */
  starNodeHd: starNodeHdUrl,
  /** 展开态高清晶体星核突触节点（半球激活项、大标题星核与各神经分支突触端点） */
  synapseCoreNode: synapseCoreNodeUrl,
  /** 底部星核指令触点（收起态零弧直冲突，点击丝滑展开直条形文本框） */
  inputDockNode: inputDockNodeUrl,
  /** 启动入场与自检仪式专属：360° 精密刻度冰银星盘外环 */
  bootAstrolabeRing: bootAstrolabeRingUrl,
  /** 启动后自检仪式专属：90° 全息冰蓝雷达扫描脉冲光弧 */
  diagnosticPulseArc: diagnosticPulseArcUrl
} as const;
