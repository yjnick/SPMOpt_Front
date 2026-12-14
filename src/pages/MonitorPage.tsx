import { useState } from 'react';
import { App, Button, Col, Dropdown, InputNumber, Row, Select, Space, Table, Tag, Tooltip } from 'antd';
import { PauseOutlined, CaretRightOutlined, DownloadOutlined } from '@ant-design/icons';
import { errText, useStore } from '../store/AppStore';
import SwitchCurve from '../components/SwitchCurve';
import { appText } from '../components/ModeSwitch';
import type { RampMode, SetPoint } from '../types';

type Field = keyof SetPoint;
interface Row {
  key: string;
  label: string;
  field?: Field;
  unit?: string;
  group?: boolean;
  actKey?: 'force' | 'entry' | 'exit' | 'elong' | 'bending';
  editable?: boolean;
  chart?: 'force' | 'tension';
}

const ROWS: Row[] = [
  { key: 'g1', label: '稳态设定', group: true },
  { key: 'force', label: '轧制力', field: 'force', unit: 'kN', actKey: 'force', editable: true, chart: 'force' },
  { key: 'entry', label: '入口张力', field: 'entryTension', unit: 'kN', actKey: 'entry', editable: true, chart: 'tension' },
  { key: 'exit', label: '出口张力', field: 'exitTension', unit: 'kN', actKey: 'exit', editable: true, chart: 'tension' },
  { key: 'bend', label: '弯辊力', field: 'bending', unit: 'kN', actKey: 'bending', editable: true },
  { key: 'elong', label: '目标延伸率', unit: '%', actKey: 'elong' },
  { key: 'g2', label: '切换过程参数（四段式）', group: true },
  { key: 'liftDist', label: '预抬触发距离', field: 'liftDist', unit: 'm', editable: true, chart: 'tension' },
  { key: 'liftAmp', label: '张力预抬幅度', field: 'liftAmp', unit: 'kN', editable: true, chart: 'tension' },
  { key: 'low', label: '过焊缝低压值', field: 'lowForce', unit: 'kN', editable: true, chart: 'force' },
  { key: 'hold', label: '低压保持时长', field: 'holdTime', unit: 's', editable: true, chart: 'force' },
  { key: 'rampMode', label: '回升方式', field: 'rampMode', chart: 'force' },
  { key: 'rampRate', label: '回升斜率', field: 'rampRate', unit: 'kN/s', editable: true, chart: 'force' },
  { key: 'loop', label: '闭环切入阈值', field: 'loopThreshold', unit: '±%' },
];

const STAGE_NAME = ['等待焊缝', '阶段 1 张力预抬', '阶段 2 低压过焊缝', '阶段 3 轧制力回升', '阶段 4 延伸率闭环'];

/** 人工修改输入：失焦或回车时提交一次，避免逐键请求 */
function OverrideInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState<number | null>(value);
  const [base, setBase] = useState(value);
  if (base !== value) { setBase(value); setV(value); }
  const commit = () => { if (v !== null && v !== value) onCommit(v); };
  return <InputNumber size="small" value={v} style={{ width: 80 }} onChange={setV} onBlur={commit} onPressEnter={commit} />;
}

export default function MonitorPage() {
  const s = useStore();
  const { modal, message } = App.useApp();
  const [hl, setHl] = useState<'force' | 'tension' | null>(null);

  const p = s.preset;
  const exec: SetPoint | null = s.exec ?? p?.limited ?? null;
  const effMode = s.lockedMode ?? s.mode;
  const useAi = effMode === 'auto' || s.aiAdopted;
  const execSp = useAi ? exec : p?.current ?? null;
  const dist = -s.weldPos;
  const eta = dist > 0 ? dist / (Math.max(s.lineSpeed, 1) / 60) : 0;
  const simOnly = s.gatewayMode === 'sim';
  const manualMode = s.mode === 'manual' && s.lockedMode !== 'auto';
  const canEdit = manualMode && s.lockedMode === null && !!p;

  const hitFields = new Set((p?.limitHits ?? []).map((h) => h.field));
  const fmt = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : String(v));
  const run = (fn: () => Promise<unknown>) => fn().catch((e) => message.error(errText(e)));

  const columns = [
    {
      title: '参数', dataIndex: 'label', width: 150,
      render: (t: string, r: Row) => (r.group ? t : <span>{t}{r.unit && <span className="kv"> {r.unit}</span>}</span>),
      onCell: (r: Row) => (r.group ? { colSpan: 7 } : {}),
    },
    {
      title: '当前设定', width: 90, align: 'right' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : {}),
      render: (_: unknown, r: Row) => <span className="cur">{r.key === 'elong' ? s.nextCoil.targetElong.toFixed(2) : fmt(r.field && p?.current[r.field])}</span>,
    },
    {
      title: 'AI 设定', width: 100, align: 'right' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : {}),
      render: (_: unknown, r: Row) => {
        const v = r.key === 'elong' ? s.nextCoil.targetElong.toFixed(2) : fmt(r.field && p?.ai[r.field]);
        if (r.key !== 'force' || !p || p.explain.lgbmForce === 0) return <span className="ai">{v}</span>;
        return (
          <Tooltip title={<div>LightGBM：{p.explain.lgbmForce} kN<br />多元回归：{p.explain.mlrForce} kN{p.explain.forceInterval?.length === 2 && <><br />预测区间 10–90%：{p.explain.forceInterval[0]}–{p.explain.forceInterval[1]} kN</>}</div>}>
            <span className="ai" style={{ borderBottom: '1px dashed' }}>{v}</span>
          </Tooltip>
        );
      },
    },
    {
      title: '偏差', width: 80, align: 'right' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : {}),
      render: (_: unknown, r: Row) => {
        if (!r.field || !p) return '—';
        const c = p.current[r.field];
        const a = p.ai[r.field];
        if (typeof c !== 'number' || typeof a !== 'number' || c === 0) return '—';
        const d = ((a - c) / c) * 100;
        return <span className={Math.abs(d) > s.params.aiDevWarn ? 'warn-text' : ''}>{d > 0 ? '+' : ''}{d.toFixed(1)}%</span>;
      },
    },
    {
      title: '限幅后下发值', width: 130, align: 'right' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : r.field && hitFields.has(r.field) ? { className: 'limited' } : {}),
      render: (_: unknown, r: Row) => {
        if (r.key === 'elong' || !r.field || !exec) return '—';
        const v = exec[r.field];
        const edited = r.field in s.manualOverride;
        if (r.field === 'rampMode') {
          return canEdit ? (
            <Select<RampMode> size="small" value={v as RampMode} style={{ width: 110 }} options={[{ value: '斜坡' }, { value: '阶跃+斜坡' }]}
              onChange={(nv) => run(() => s.overrideField('rampMode', nv))} />
          ) : fmt(v);
        }
        if (canEdit && r.editable && typeof v === 'number') {
          return (
            <Space size={4}>
              {edited && <Tag color="orange" style={{ marginInlineEnd: 0 }}>人工</Tag>}
              <OverrideInput value={v} onCommit={(nv) => run(() => s.overrideField(r.field!, nv))} />
            </Space>
          );
        }
        return <span>{edited && <Tag color="orange">人工</Tag>}{fmt(v)}{hitFields.has(r.field) && <span className="warn-text"> ▲</span>}</span>;
      },
    },
    {
      title: '实测', width: 80, align: 'right' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : {}),
      render: (_: unknown, r: Row) => (r.actKey && s.actual ? <span className="ok-text">{s.actual[r.actKey].toFixed(r.actKey === 'elong' ? 3 : 1)}</span> : '—'),
    },
    {
      title: '状态', width: 56, align: 'center' as const,
      onCell: (r: Row) => (r.group ? { colSpan: 0 } : {}),
      render: (_: unknown, r: Row) => {
        if (s.weldSignal === 'lost' && r.field) return <span className="err-text">✕</span>;
        if (r.field && hitFields.has(r.field)) return <Tooltip title={p?.limitHits.find((h) => h.field === r.field)?.reason}><span className="warn-text">▲</span></Tooltip>;
        return <span className="ok-text">●</span>;
      },
    },
  ];

  const confirmAdopt = () =>
    modal.confirm({
      title: '采纳 AI 设定',
      content: `将以“限幅后下发值”作为下一卷 ${s.nextCoil.id} 的切换设定下发，确认？`,
      okText: '确认采纳',
      onOk: () => run(s.adoptAi),
    });

  const signalText = { detector: ['ok', '检测装置'], tracking: ['warn', '位置跟踪推算'], lost: ['err', '双失效，禁止前馈'] }[s.weldSignal];
  const app = p?.applicability ?? 'fallback';
  const appCls = { normal: 'ok', similar: 'warn', mechanism: 'warn', fallback: 'err' }[app];
  const grp = p ? s.groupOf(p.groupKey) : undefined;

  return (
    <div className="page">
      {/* ① 卷信息 */}
      <div className="panel" style={{ marginBottom: 12 }}>
        <Row gutter={16} align="middle">
          <Col flex="auto">
            <div style={{ marginBottom: 6 }}>
              {s.mode === 'auto' && <span className="auto-tag" style={{ marginRight: 12 }}>AI 自动控制中</span>}
              <span className="kv">当前卷</span><span className="v">{s.currentCoil.id}</span>
              <span className="v">{s.currentCoil.grade}</span>
              <span className="v">{s.currentCoil.thick}×{s.currentCoil.width} mm</span>
              <span className="kv">目标延伸率</span><span className="v">{s.currentCoil.targetElong.toFixed(2)}%</span>
            </div>
            <div style={{ marginBottom: 6 }}>
              <span className="kv">下一卷</span><span className="v ai">{s.nextCoil.id}</span>
              <span className="v ai">{s.nextCoil.grade}</span>
              <span className="v ai">{s.nextCoil.thick}×{s.nextCoil.width} mm</span>
              <span className="kv">目标延伸率</span><span className="v ai">{s.nextCoil.targetElong.toFixed(2)}%</span>
            </div>
            <div>
              <span className="kv">切换类型</span><span className="v">{changeType(s.currentCoil, s.nextCoil)}</span>
              <span className="kv">模型分组</span><span className="v">{grp ? `${grp.grade} / ${grp.thick} mm` : p?.groupKey ?? '—'}</span>
              <span className="kv">适用状态</span>
              <span className="v"><span className={`dot ${appCls}`} />{appText(app)}{p?.borrowFrom ? `（借用 ${p.borrowFrom}）` : ''}{p ? `（置信度 ${p.confidence.toFixed(2)}）` : ''}</span>
              <span className="kv">预设计算耗时</span><span className="v">{(s.calcMs / 1000).toFixed(1)} s</span>
              {s.baselineCC && (s.baselineCC.entryTension != null || s.baselineCC.exitTension != null) && (
                <>
                  <span className="kv">L2 CC 预设</span>
                  <span className="v">入口 {fmt(s.baselineCC.entryTension)} / 出口 {fmt(s.baselineCC.exitTension)} kN</span>
                </>
              )}
              {s.pdiElong != null && (
                <>
                  <span className="kv">PDI 目标延伸率</span>
                  <span className="v">{s.pdiElong.toFixed(2)}%</span>
                </>
              )}
            </div>
          </Col>
          <Col>
            <div style={{ marginBottom: 8 }}>
              <span className="kv">焊缝距 SPM</span>
              <span className="v" style={{ fontSize: 18, fontWeight: 600 }}>{dist > 0 ? `${dist.toFixed(1)} m` : `已过 ${(-dist).toFixed(1)} m`}</span>
              {dist > 0 && <span className="kv">预计 {eta.toFixed(0)} s 到达</span>}
            </div>
            <div className="weld-bar" style={{ marginBottom: 10 }}>
              <div className="mill" style={{ left: '70%' }} />
              <div className="weld" style={{ left: `${Math.max(0, Math.min(100, 70 + (s.weldPos / 150) * 70))}%` }} />
            </div>
            <Space>
              <span className="kv">焊缝信号</span>
              <span><span className={`dot ${signalText[0]}`} />{signalText[1]}</span>
              <span className="kv">线速度</span><span>{s.lineSpeed.toFixed(0)} m/min</span>
              <span className="kv">当前：</span><Tag color={s.stage === 0 ? 'default' : 'blue'}>{STAGE_NAME[s.stage] ?? STAGE_NAME[0]}</Tag>
            </Space>
            <div style={{ marginTop: 8 }}>
              <Dropdown
                menu={{
                  items: [
                    { key: '30', label: '最近 30 分钟' },
                    { key: '60', label: '最近 1 小时' },
                    { key: '240', label: '最近 4 小时' },
                    { key: '1440', label: '最近 24 小时' },
                  ],
                  onClick: ({ key }) => run(() => s.exportRealtime(Number(key))),
                }}
              >
                <Button size="small" icon={<DownloadOutlined />}>导出实时计算数据</Button>
              </Dropdown>
            </div>
          </Col>
        </Row>
      </div>

      <Row gutter={12}>
        {/* ② 设定融合表 */}
        <Col xs={24} xl={11}>
          <div className="panel">
            <div className="panel-title">
              设定融合表（下一卷）
              <span style={{ float: 'right', fontWeight: 400 }}>
                本次下发：{useAi ? <span className="ai">AI 设定（限幅后）</span> : <span className="cur">当前设定</span>}
                {s.lockedMode && <Tag style={{ marginLeft: 8 }}>已锁定</Tag>}
              </span>
            </div>
            {!p && <div className="err-text" style={{ padding: '12px 0' }}>下一卷无可用 AI 预设（计算失败或模型离线），本次切换按当前设定执行。</div>}
            <Table<Row>
              className="fusion-table"
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={ROWS}
              columns={columns}
              rowClassName={(r) => (r.group ? 'group-row' : '')}
              onRow={(r) => ({ onMouseEnter: () => setHl(r.chart ?? null), onMouseLeave: () => setHl(null) })}
            />
            <Space style={{ marginTop: 10 }}>
              <Button type="primary" disabled={!canEdit || s.aiAdopted} onClick={confirmAdopt}>
                采纳 AI 设定
              </Button>
              <Button disabled={!canEdit} onClick={() => run(s.revertCurrent)}>恢复当前设定</Button>
              {!manualMode && <span className="kv">自动模式下按 AI 设定执行，修改需先切回手动</span>}
              {manualMode && s.lockedMode !== null && <span className="kv">切换进行中，设定已锁定</span>}
            </Space>
          </div>
        </Col>

        {/* ③ 四段式切换曲线 */}
        <Col xs={24} xl={13}>
          <div className="panel">
            <div className="panel-title">
              四段式切换曲线
              <span style={{ float: 'right', fontWeight: 400 }}>
                <Tooltip title={simOnly ? undefined : '现场网关模式下不能暂停/继续'}>
                  <Button size="small" disabled={!simOnly} icon={s.running ? <PauseOutlined /> : <CaretRightOutlined />} onClick={() => run(() => s.setRunning(!s.running))}>
                    {s.running ? '暂停演示' : '继续演示'}
                  </Button>
                </Tooltip>
              </span>
            </div>
            {p && execSp && s.curve.length > 0 ? (
              <SwitchCurve points={s.curve} exec={execSp} lineSpeed={s.lineSpeed} weldPos={s.weldPos} targetElong={s.nextCoil.targetElong} highlight={hl} height={470} />
            ) : (
              <div className="kv" style={{ height: 470, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>无预设曲线</div>
            )}
          </div>
        </Col>
      </Row>

      {/* ④ 提示栏 */}
      <div className="panel" style={{ marginTop: 12 }}>
        <div className="panel-title">
          提示栏
          <span style={{ float: 'right', fontWeight: 400 }}>
            <Space size={4}>
              <span className="kv">演示工况：</span>
              <Button size="small" onClick={() => run(() => s.setModelOnline(!s.modelOnline))}>{s.modelOnline ? '模拟模型离线' : '恢复模型在线'}</Button>
              <Tooltip title={simOnly ? undefined : '现场网关的焊缝信号来自 L1，不能手动切换'}>
                <Select size="small" value={s.weldSignal} disabled={!simOnly} style={{ width: 150 }} onChange={(v) => run(() => s.setWeldSignal(v))}
                  options={[{ value: 'detector', label: '焊缝：检测装置' }, { value: 'tracking', label: '焊缝：位置跟踪' }, { value: 'lost', label: '焊缝：双失效' }]} />
              </Tooltip>
            </Space>
          </span>
        </div>
        <div className="alerts">
          {s.alerts.slice(0, 20).map((a) => (
            <div className="row" key={a.id}>
              <span className="kv">{a.time}</span>
              <span className={a.level === 'error' ? 'err-text' : a.level === 'warn' ? 'warn-text' : 'ok-text'}>{a.level === 'info' ? '●' : a.level === 'warn' ? '▲' : '✕'}</span>
              <span>{a.text}</span>
              {!a.acked && <Button size="small" danger onClick={() => run(() => s.ackAlert(a.id))}>确认</Button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function changeType(a: { grade: string; thick: number; width: number }, b: { grade: string; thick: number; width: number }) {
  const g = a.grade !== b.grade;
  const sz = a.thick !== b.thick || a.width !== b.width;
  return g && sz ? '钢种+规格切换' : g ? '钢种切换' : sz ? '规格切换' : '无切换';
}
