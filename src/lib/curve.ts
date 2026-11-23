// 四段式曲线的阶段边界，仅用于图上分区着色。
// 公式与后端 spmopt_algo/curve/template.py 一致：按线速度折算成米，不做演示放大。
// 曲线本身由后端下发（PresetResult.curve），前端不再自行生成。
import type { CurvePoint, SetPoint } from '../types';

export const POS_START = -90;
export const POS_END = 120;

function mps(lineSpeed: number) {
  return Math.max(lineSpeed, 1) / 60;
}

export function stageBounds(sp: SetPoint, lineSpeed = 120) {
  const v = mps(lineSpeed);
  const holdM = sp.holdTime * v;
  const stepPart = sp.rampMode === '阶跃+斜坡' ? 0.5 : 0;
  const stepForce = sp.lowForce + (sp.force - sp.lowForce) * stepPart;
  const rampM = ((sp.force - stepForce) / Math.max(sp.rampRate, 1e-6)) * v;
  return { s1: -(sp.liftDist ?? 60), s2: 0, s3: holdM, s4: holdM + rampM };
}

export function stageOf(pos: number, sp: SetPoint, lineSpeed = 120): 0 | 1 | 2 | 3 | 4 {
  const b = stageBounds(sp, lineSpeed);
  if (pos < b.s1) return 0;
  if (pos < b.s2) return 1;
  if (pos < b.s3) return 2;
  if (pos < b.s4) return 3;
  return 4;
}

/** 实时采样点（来自 WS rt.actual） */
export interface TracePoint {
  pos: number;
  force: number;
  entry: number;
  exit: number;
  elong: number;
  bend: number;
}

/**
 * 把实时采样轨迹按位置线性插值到后端曲线的采样点上，得到带实测列的曲线。
 * 采样间隔大于 1 m 时（演示加速）中间点用插值填充；焊缝尚未到达的点为 null。
 */
export function mergeTrace(curve: CurvePoint[], trace: TracePoint[]): CurvePoint[] {
  if (!trace.length) return curve.map((p) => ({ ...p, actForce: null, actEntry: null, actExit: null, actElong: null, actBend: null }));
  const last = trace[trace.length - 1];
  let j = 0;
  return curve.map((p) => {
    if (p.pos < trace[0].pos || p.pos > last.pos) return { ...p, actForce: null, actEntry: null, actExit: null, actElong: null, actBend: null };
    while (j < trace.length - 1 && trace[j + 1].pos < p.pos) j++;
    const a = trace[j];
    const b = trace[Math.min(j + 1, trace.length - 1)];
    const span = b.pos - a.pos;
    const k = span > 0 ? Math.max(0, Math.min(1, (p.pos - a.pos) / span)) : 0;
    const lerp = (x: number, y: number) => x + (y - x) * k;
    return {
      ...p,
      actForce: lerp(a.force, b.force),
      actEntry: lerp(a.entry, b.entry),
      actExit: lerp(a.exit, b.exit),
      actElong: lerp(a.elong, b.elong),
      actBend: lerp(a.bend, b.bend),
    };
  });
}
