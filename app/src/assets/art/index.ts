import arcSilverRimUrl from './arc-silver-rim.png';
import neuralBranchTrunkUrl from './neural-branch-trunk.png';
import starNodeHdUrl from './star-node-hd.png';

/**
 * Nano Banana 生成的「流苏白银（Tassel Silver）」高清真透明 RGBA PNG 美术资产清单
 * 经亮度无损抠取 Alpha 通道处理，在任意层叠上下文与亮暗背景上均可零接缝、零黑底合成。
 */
export const TASSEL_SILVER_ART = {
  /** 流苏白银发光弧线银边（适用于上/下/左/右四向圆弧与半屏巨球外弧） */
  arcSilverRim: arcSilverRimUrl,
  /** 流苏白银神经网络主干与分支枝干（适用于半屏无框侧边栏大标题至小标题神经树干） */
  neuralBranchTrunk: neuralBranchTrunkUrl,
  /** 高清铂银四角星芒突触节点（全面替换所有星标、选中光点、快捷星点与神经突触） */
  starNodeHd: starNodeHdUrl
} as const;
