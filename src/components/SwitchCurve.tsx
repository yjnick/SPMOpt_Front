import ReactECharts from 'echarts-for-react';
import type { CurvePoint, SetPoint } from '../types';
import { stageBounds } from '../lib/curve';

interface Props {
  points: CurvePoint[];
  exec: SetPoint;
  lineSpeed?: number; // m/min，阶段分区按它折算成米
  weldPos?: number; // 当前焊缝位置；为空表示回放整条
  targetElong: number;
  highlight?: 'force' | 'tension' | null;
  height?: number;
}

const STAGES = ['阶段1 张力预抬', '阶段2 低压过焊缝', '阶段3 轧制力回升', '阶段4 闭环'];
const STAGE_BG = ['rgba(96,165,250,0.06)', 'rgba(239,68,68,0.07)', 'rgba(234,179,8,0.06)', 'rgba(34,197,94,0.06)'];

type Pt = [number, number | null];

/** 四段式切换曲线：上图轧制力 + 延伸率，下图入/出口张力。实测列为 null 的点不画。 */
export default function SwitchCurve({ points, exec, lineSpeed = 120, weldPos, targetElong, highlight, height = 420 }: Props) {
  const b = stageBounds(exec, lineSpeed);
  const lastPos = points[points.length - 1]?.pos ?? 120;
  const edges = [b.s1, b.s2, b.s3, b.s4, lastPos];
  const shown = weldPos === undefined ? points : points.filter((p) => p.pos <= weldPos);
  const x = (p: CurvePoint) => p.pos;
  const dim = (k: 'force' | 'tension') => (highlight && highlight !== k ? 0.25 : 1);

  const markArea = {
    silent: true,
    label: { color: '#94a3b8', fontSize: 11, position: 'insideTop' as const },
    data: STAGES.map((name, i) => [
      { name, xAxis: edges[i], itemStyle: { color: STAGE_BG[i] } },
      { xAxis: edges[i + 1] },
    ]),
  };

  const line = (name: string, data: Pt[], color: string, opts: Record<string, unknown> = {}) => ({
    name, type: 'line', data, showSymbol: false, connectNulls: false, lineStyle: { color, width: 1.8 }, itemStyle: { color }, ...opts,
  });

  const option = {
    backgroundColor: 'transparent',
    animation: false,
    tooltip: { trigger: 'axis', valueFormatter: (v: number) => (typeof v === 'number' ? v.toFixed(v < 10 ? 3 : 1) : '—') },
    legend: { top: 0, type: 'scroll', textStyle: { color: '#cbd5e1' }, itemWidth: 14, itemGap: 8, pageIconSize: 10 },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 56, right: 56, top: 34, height: '44%' },
      { left: 56, right: 56, top: '64%', bottom: 36 },
    ],
    xAxis: [0, 1].map((i) => ({
      type: 'value', gridIndex: i, min: points[0]?.pos, max: lastPos,
      axisLabel: { color: '#94a3b8', show: i === 1, formatter: '{value} m' },
      splitLine: { show: false }, axisLine: { lineStyle: { color: '#334155' } },
      name: i === 1 ? '焊缝相对 SPM 位置' : '', nameLocation: 'middle', nameGap: 24, nameTextStyle: { color: '#64748b' },
    })),
    yAxis: [
      { type: 'value', gridIndex: 0, name: '轧制力 kN', scale: true, nameTextStyle: { color: '#94a3b8' }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1f2937' } } },
      {
        type: 'value', gridIndex: 0, name: '延伸率 %', scale: true, position: 'right',
        nameTextStyle: { color: '#94a3b8' }, splitLine: { show: false },
        // 延伸率波动很小，固定按目标值扩边，避免自动缩放后刻度全变成同一个数
        min: (v: { min: number }) => Math.floor((Math.min(v.min, targetElong) - 0.1) * 100) / 100,
        max: (v: { max: number }) => Math.ceil((Math.max(v.max, targetElong) + 0.1) * 100) / 100,
        axisLabel: { color: '#94a3b8', formatter: (v: number) => v.toFixed(2) },
      },
      { type: 'value', gridIndex: 1, name: '张力 kN', scale: true, nameTextStyle: { color: '#94a3b8' }, axisLabel: { color: '#94a3b8' }, splitLine: { lineStyle: { color: '#1f2937' } } },
    ],
    series: [
      line('当前设定', points.map((p) => [x(p), p.curForce]), '#9ca3af', { lineStyle: { color: '#9ca3af', type: 'dashed', width: 1.5, opacity: dim('force') }, markArea }),
      line('AI 设定', points.map((p) => [x(p), p.aiForce]), '#60a5fa', { lineStyle: { color: '#60a5fa', width: 2, opacity: dim('force') } }),
      line('实测', shown.map((p) => [x(p), p.actForce]), '#22c55e', {
        lineStyle: { color: '#22c55e', width: 1.5, opacity: dim('force') },
        markLine: weldPos === undefined ? undefined : {
          silent: true, symbol: 'none', label: { formatter: '焊缝', color: '#f87171' }, lineStyle: { color: '#f87171' },
          data: [{ xAxis: Math.max(points[0]?.pos ?? -90, Math.min(weldPos, lastPos)) }],
        },
      }),
      line('实测延伸率', shown.map((p) => [x(p), p.actElong]), '#f59e0b', {
        yAxisIndex: 1, lineStyle: { color: '#f59e0b', width: 1.2, opacity: dim('force') },
        markLine: { silent: true, symbol: 'none', label: { formatter: `目标 ${targetElong}%`, color: '#f59e0b' }, lineStyle: { color: '#f59e0b', type: 'dotted' }, data: [{ yAxis: targetElong }] },
      }),
      line('入口张力-当前', points.map((p) => [x(p), p.curEntry]), '#9ca3af', { xAxisIndex: 1, yAxisIndex: 2, lineStyle: { color: '#9ca3af', type: 'dashed', width: 1.2, opacity: dim('tension') }, markArea }),
      line('入口张力-AI', points.map((p) => [x(p), p.aiEntry]), '#60a5fa', { xAxisIndex: 1, yAxisIndex: 2, lineStyle: { color: '#60a5fa', width: 1.8, opacity: dim('tension') } }),
      line('出口张力-AI', points.map((p) => [x(p), p.aiExit]), '#a78bfa', { xAxisIndex: 1, yAxisIndex: 2, lineStyle: { color: '#a78bfa', width: 1.8, opacity: dim('tension') } }),
      line('入口张力-实测', shown.map((p) => [x(p), p.actEntry]), '#22c55e', { xAxisIndex: 1, yAxisIndex: 2, lineStyle: { color: '#22c55e', width: 1.2, opacity: dim('tension') } }),
      line('出口张力-实测', shown.map((p) => [x(p), p.actExit]), '#86efac', { xAxisIndex: 1, yAxisIndex: 2, lineStyle: { color: '#86efac', width: 1.2, opacity: dim('tension') } }),
    ],
  };

  return <ReactECharts option={option} style={{ height }} notMerge lazyUpdate />;
}
