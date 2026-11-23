import { useEffect, useMemo, useState } from 'react';
import { App, Button, Col, Descriptions, Divider, Input, Modal, Row, Select, Space, Spin, Table, Tag } from 'antd';
import ReactECharts from 'echarts-for-react';
import { errText, useStore } from '../store/AppStore';
import { appText } from '../components/ModeSwitch';
import SwitchCurve from '../components/SwitchCurve';
import type { SwitchEvent } from '../types';

const axisStyle = { axisLabel: { color: '#94a3b8' }, axisLine: { lineStyle: { color: '#334155' } }, splitLine: { lineStyle: { color: '#1f2937' } } };

export default function HistoryPage() {
  const s = useStore();
  const { message } = App.useApp();
  const [grade, setGrade] = useState('全部');
  const [mode, setMode] = useState('全部');
  const [detail, setDetail] = useState<SwitchEvent | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reason, setReason] = useState('');
  const [qDefect, setQDefect] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [qPerf, setQPerf] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [qQuality, setQQuality] = useState<'合格' | '降级' | '待检'>('待检');
  const [qReason, setQReason] = useState('');

  // KPI 按钢种由后端统计；模式筛选只作用于列表
  useEffect(() => {
    s.refreshKpi(grade).catch((e) => message.error(errText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grade]);

  const list = useMemo(
    () => s.events.filter((e) => (grade === '全部' || e.grade === grade) && (mode === '全部' || e.mode === mode)),
    [s.events, grade, mode],
  );
  const range = useMemo(() => {
    if (!s.events.length) return '—';
    const ts = s.events.map((e) => e.time.slice(0, 10)).sort();
    return `${ts[0]} ~ ${ts[ts.length - 1]}`;
  }, [s.events]);

  const kpi = s.kpi;
  const pct = (v: number, base: number) => (base ? `${(((v - base) / base) * 100).toFixed(0)}%` : '—');

  // 箱线图要求两组都有五数概括；缺一侧时 ECharts 会因 null 数据抛错，先过滤
  const five = (a?: number[]) => (a && a.length === 5 ? a : null);
  const distGrades = Object.keys(s.dist).filter((g) => five(s.dist[g].base) && five(s.dist[g].ai));
  const boxOption = {
    backgroundColor: 'transparent',
    legend: { top: 0, textStyle: { color: '#cbd5e1' } },
    tooltip: { trigger: 'item' },
    grid: { left: 48, right: 16, top: 36, bottom: 28 },
    xAxis: { type: 'category', data: distGrades, ...axisStyle },
    yAxis: { type: 'value', name: '过渡段 m', nameTextStyle: { color: '#94a3b8' }, ...axisStyle },
    series: [
      { name: '基线（影子 / 原方式）', type: 'boxplot', itemStyle: { color: '#374151', borderColor: '#9ca3af' }, data: distGrades.map((g) => five(s.dist[g].base)) },
      { name: 'AI', type: 'boxplot', itemStyle: { color: '#1e3a5f', borderColor: '#60a5fa' }, data: distGrades.map((g) => five(s.dist[g].ai)) },
    ],
  };

  const drift = s.drift;
  const driftOption = drift && {
    backgroundColor: 'transparent',
    legend: { top: 0, textStyle: { color: '#cbd5e1' } },
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 16, top: 36, bottom: 28 },
    xAxis: { type: 'category', data: drift.weeks, ...axisStyle },
    yAxis: { type: 'value', name: '偏差 kN', nameTextStyle: { color: '#94a3b8' }, ...axisStyle },
    series: drift.series.map((sr, i) => ({
      name: sr.name, type: 'line', data: sr.data, smooth: true,
      lineStyle: { color: ['#60a5fa', '#ef4444', '#22c55e', '#a78bfa', '#f59e0b'][i % 5] }, itemStyle: { color: ['#60a5fa', '#ef4444', '#22c55e', '#a78bfa', '#f59e0b'][i % 5] },
      markLine: i === 0 ? { silent: true, symbol: 'none', label: { formatter: '告警阈值', color: '#eab308' }, lineStyle: { color: '#eab308', type: 'dashed' }, data: [{ yAxis: drift.threshold }] } : undefined,
    })),
  };
  const driftAlarm = drift?.overThreshold ?? [];

  const openDetail = async (e: SwitchEvent) => {
    setDetail(e);
    setReason(e.sampleReason ?? '');
    setQDefect(e.defect == null ? 'unknown' : e.defect ? 'yes' : 'no');
    setQPerf(e.perfOk == null ? 'unknown' : e.perfOk ? 'yes' : 'no');
    setQQuality(e.quality);
    setQReason('');
    setLoadingDetail(true);
    try {
      setDetail(await s.getEvent(e.id));
    } catch (err) {
      message.error(errText(err));
    } finally {
      setLoadingDetail(false);
    }
  };

  const detailGroup = detail ? (detail.groupKey ? s.groupOf(detail.groupKey) : undefined) ?? s.groups.find((x) => x.grade === detail.grade) : undefined;
  const feat = (detail?.features ?? {}) as Record<string, unknown>;
  const featText = Object.entries(feat).filter(([k]) => !['applicability', 'confidence'].includes(k)).map(([k, v]) => `${k} ${String(v)}`).join('，');

  const mark = (type: '优选' | '剔除') => {
    if (!detail) return;
    if (!reason.trim()) { message.warning('请填写标记原因'); return; }
    s.tagSample(detail.id, type, reason.trim())
      .then((e) => { setDetail({ ...detail, sample: e.sample, sampleReason: e.sampleReason }); message.success(`已标记为${type}样本`); })
      .catch((err) => message.error(errText(err)));
  };

  const saveQuality = () => {
    if (!detail) return;
    if (!qReason.trim()) { message.warning('请填写质量记录原因'); return; }
    s.tagQuality(detail.id, {
      defect: qDefect === 'unknown' ? undefined : qDefect === 'yes',
      perfOk: qPerf === 'unknown' ? undefined : qPerf === 'yes',
      quality: qQuality,
      reason: qReason.trim(),
    })
      .then((e) => { setDetail({ ...detail, ...e }); message.success('质量结果已保存'); })
      .catch((err) => message.error(errText(err)));
  };

  const review = () =>
    s.reviewModels(driftAlarm)
      .then(() => message.success('已生成复核任务'))
      .catch((err) => message.error(errText(err)));

  const columns = [
    { title: '时间', dataIndex: 'time', width: 130 },
    { title: '前卷 → 后卷', width: 210, render: (_: unknown, e: SwitchEvent) => `${e.prevCoil} → ${e.nextCoil}` },
    { title: '钢种切换', dataIndex: 'change', width: 140 },
    { title: '模式', dataIndex: 'mode', width: 80, render: (m: string) => <Tag color={m === '自动' ? 'green' : m === '人工确认' ? 'blue' : 'default'}>{m}</Tag> },
    { title: '轧制力 当前/AI', width: 120, align: 'right' as const, render: (_: unknown, e: SwitchEvent) => <><span className="cur">{e.curForce}</span> / <span className="ai">{e.aiForce}</span></> },
    { title: '轧制力实际', dataIndex: 'actForce', width: 90, align: 'right' as const },
    { title: '过渡段 m', dataIndex: 'transition', width: 80, align: 'right' as const, sorter: (a: SwitchEvent, b: SwitchEvent) => a.transition - b.transition, render: (v: number) => Math.round(v) },
    { title: '超差段 m', dataIndex: 'overLen', width: 80, align: 'right' as const, render: (v: number) => Math.round(v) },
    { title: '限幅次数', dataIndex: 'limitHits', width: 80, align: 'right' as const, render: (v: number) => (v > 0 ? <span className="warn-text">{v}</span> : v) },
    { title: '人工修改', dataIndex: 'manualEdit', width: 80, render: (v: boolean) => (v ? '是' : '否') },
    { title: '质量', dataIndex: 'quality', width: 70, render: (v: string) => <span className={v === '合格' ? 'ok-text' : v === '降级' ? 'err-text' : 'kv'}>{v}</span> },
    { title: '样本', dataIndex: 'sample', width: 70, render: (v?: string | null) => (v ? <Tag color={v === '优选' ? 'green' : 'red'}>{v}</Tag> : '—') },
    { title: '模型版本', dataIndex: 'modelVersion', width: 80 },
  ];

  return (
    <div className="page">
      <Space style={{ marginBottom: 12 }}>
        <span className="kv">时间</span><span>{range}</span>
        <span className="kv" style={{ marginLeft: 12 }}>钢种</span>
        <Select value={grade} onChange={setGrade} style={{ width: 120 }} options={['全部', ...Array.from(new Set(s.groups.map((g) => g.grade)))].map((v) => ({ value: v }))} />
        <span className="kv">模式</span>
        <Select value={mode} onChange={setMode} style={{ width: 120 }} options={['全部', '自动', '人工确认', '影子'].map((v) => ({ value: v }))} />
        <span className="kv" style={{ marginLeft: 12 }}>共 {s.eventsTotal} 条，显示最近 {s.events.length} 条</span>
      </Space>

      <Row gutter={12} style={{ marginBottom: 12 }}>
        {(kpi ? [
          { t: '有效切换事件', n: String(kpi.total), sub: `影子 ${kpi.shadow} / AI 下发 ${kpi.ai}` },
          { t: '过渡段长度均值（AI）', n: `${kpi.transitionMean.toFixed(0)} m`, sub: `基线 ${kpi.baselineTransition} m  ${pct(kpi.transitionMean, kpi.baselineTransition)}；中位数 ${kpi.transitionMedian.toFixed(0)} / P90 ${kpi.transitionP90.toFixed(0)}` },
          { t: '轧制力 MAE（AI）', n: `${kpi.forceMae.toFixed(0)} kN`, sub: `基线 ${kpi.baselineForceMae} kN  ${pct(kpi.forceMae, kpi.baselineForceMae)}` },
          { t: 'AI 建议采纳率', n: `${kpi.adoptRate.toFixed(0)}%`, sub: '目标：基线评估后确定' },
          { t: '模型在线率', n: `${kpi.onlineRate.toFixed(1)}%`, sub: '目标 ≥ 95%' },
          { t: '误动作次数', n: String(kpi.misfires), sub: '目标 0' },
        ] : []).map((k) => (
          <Col span={4} key={k.t}>
            <div className="panel kpi"><div className="sub">{k.t}</div><div className="num">{k.n}</div><div className="sub">{k.sub}</div></div>
          </Col>
        ))}
      </Row>

      <Row gutter={12} style={{ marginBottom: 12 }}>
        <Col span={12}>
          <div className="panel">
            <div className="panel-title">过渡段长度对比（分钢种，箱线图含中位数与分位数）</div>
            {distGrades.length ? <ReactECharts option={boxOption} style={{ height: 260 }} notMerge /> : <div className="kv" style={{ height: 260 }}>暂无数据</div>}
          </div>
        </Col>
        <Col span={12}>
          <div className="panel">
            <div className="panel-title">
              模型漂移监测（按周）
              {driftAlarm.map((d) => <Tag color="red" key={d} style={{ marginLeft: 8 }}>{d} 连续 2 周超限</Tag>)}
            </div>
            {driftOption ? <ReactECharts option={driftOption} style={{ height: 230 }} notMerge /> : <div className="kv" style={{ height: 230 }}>暂无数据</div>}
            {driftAlarm.length > 0 && (
              <Button size="small" danger onClick={() => void review()}>发起复核</Button>
            )}
          </div>
        </Col>
      </Row>

      <div className="panel">
        <div className="panel-title">切换事件记录（点击行查看详情）</div>
        <Table size="small" rowKey="id" dataSource={list} columns={columns} pagination={{ pageSize: 10 }} scroll={{ x: 1300 }}
          onRow={(e) => ({ onClick: () => void openDetail(e), style: { cursor: 'pointer' } })} />
      </div>

      <Modal title={detail ? `切换事件详情 ${detail.id}：${detail.change}` : ''} open={!!detail} onCancel={() => setDetail(null)} footer={null} width={1100}>
        {detail && (
          <>
            {loadingDetail && <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>}
            {!loadingDetail && detail.curve && detail.curve.length > 0 && detailGroup && (
              <SwitchCurve points={detail.curve} exec={detail.mode === '影子' ? detailGroup.current : detailGroup.ai} targetElong={Number(feat.targetElong ?? 1.0)} height={360} />
            )}
            {!loadingDetail && (!detail.curve || detail.curve.length === 0) && (
              <div className="kv" style={{ padding: '12px 0' }}>该事件未保存切换曲线（历史导入数据）。</div>
            )}
            <Descriptions size="small" bordered column={4} style={{ marginTop: 8 }}>
              <Descriptions.Item label="前卷 → 后卷">{detail.prevCoil} → {detail.nextCoil}</Descriptions.Item>
              <Descriptions.Item label="模式">{detail.mode}</Descriptions.Item>
              <Descriptions.Item label="模型版本">{detail.modelVersion}</Descriptions.Item>
              <Descriptions.Item label="适用状态 / 置信度">
                {appText(String(feat.applicability ?? detailGroup?.applicability ?? 'normal'))} / {feat.confidence !== undefined ? String(feat.confidence) : detailGroup?.confidence ?? '—'}
              </Descriptions.Item>
              <Descriptions.Item label="轧制力 当前/AI/实际">{detail.curForce} / {detail.aiForce} / {detail.actForce} kN</Descriptions.Item>
              <Descriptions.Item label="机理模型对照">{detailGroup?.mechanismForce ?? '—'} kN</Descriptions.Item>
              <Descriptions.Item label="过渡段 / 超差段">{Math.round(detail.transition)} m / {Math.round(detail.overLen)} m</Descriptions.Item>
              <Descriptions.Item label="延伸率达标时间">{detail.timeToTarget == null ? '—' : `${detail.timeToTarget} s`}</Descriptions.Item>
              <Descriptions.Item label="限幅触发">{detail.limitHits} 次{detail.limitDetail?.length ? `：${detail.limitDetail.map((h) => `${h.reason} ${h.from}→${h.to}`).join('；')}` : ''}</Descriptions.Item>
              <Descriptions.Item label="人工修改">{detail.manualEdit ? `是${detail.manualDetail ? `：${Object.entries(detail.manualDetail).map(([k, v]) => `${k}=${String(v)}`).join('，')}` : ''}` : '否'}</Descriptions.Item>
              <Descriptions.Item label="质量结果">{detail.quality}</Descriptions.Item>
              <Descriptions.Item label="缺陷">{detail.defect == null ? '未记录' : detail.defect ? '有' : '无'}</Descriptions.Item>
              <Descriptions.Item label="性能合格">{detail.perfOk == null ? '未记录' : detail.perfOk ? '是' : '否'}</Descriptions.Item>
              <Descriptions.Item label="输入特征" span={2}>{featText || '—'}</Descriptions.Item>
            </Descriptions>
            <Space style={{ marginTop: 12 }}>
              <Input placeholder="标记原因（必填，留痕）" value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: 360 }} />
              <Button type="primary" onClick={() => mark('优选')}>标记为优选样本</Button>
              <Button danger onClick={() => mark('剔除')}>标记为剔除样本</Button>
              {detail.sample && <Tag color={detail.sample === '优选' ? 'green' : 'red'}>已标记：{detail.sample}（{detail.sampleReason}）</Tag>}
            </Space>
            <Divider style={{ margin: '12px 0' }} />
            <Space wrap>
              <span className="kv">质量记录（质检/化验回填）</span>
              <Select size="small" value={qDefect} onChange={setQDefect} style={{ width: 110 }}
                options={[{ value: 'unknown', label: '缺陷未检' }, { value: 'no', label: '无缺陷' }, { value: 'yes', label: '有缺陷' }]} />
              <Select size="small" value={qPerf} onChange={setQPerf} style={{ width: 110 }}
                options={[{ value: 'unknown', label: '性能未检' }, { value: 'yes', label: '性能合格' }, { value: 'no', label: '性能不合格' }]} />
              <Select size="small" value={qQuality} onChange={setQQuality} style={{ width: 100 }}
                options={[{ value: '待检', label: '待检' }, { value: '合格', label: '合格' }, { value: '降级', label: '降级' }]} />
              <Input placeholder="质量记录原因（必填）" value={qReason} onChange={(e) => setQReason(e.target.value)} style={{ width: 300 }} />
              <Button onClick={saveQuality}>保存质量结果</Button>
            </Space>
          </>
        )}
      </Modal>
    </div>
  );
}
