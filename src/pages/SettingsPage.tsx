import { useMemo, useState } from 'react';
import { App, Button, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, Tooltip } from 'antd';
import { DeleteOutlined, DownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { errText, useStore } from '../store/AppStore';
import { appText } from '../components/ModeSwitch';
import AddGradeModal from '../components/AddGradeModal';
import SystemParamsPanel from '../components/SystemParamsPanel';
import OpcuaPanel from '../components/OpcuaPanel';
import type { GroupCreate, ModelGroup, SafetyLimit, SetPoint } from '../types';

function statusTag(g: ModelGroup, shadowThreshold: number) {
  if (g.applicability === 'similar') return <Tag color="gold">借用</Tag>;
  if (g.applicability === 'mechanism') return <Tag color="orange">机理估算</Tag>;
  if (g.applicability === 'fallback') return <Tag color="red">禁用</Tag>;
  if (g.shadowCount >= shadowThreshold) return <Tag color="green">可自动</Tag>;
  return <Tag color="blue">影子中</Tag>;
}

function exportCsv(groups: ModelGroup[]) {
  const head = ['钢种', '厚度mm', '轧制力-当前', '轧制力-AI', '入口张力-当前', '入口张力-AI', '出口张力-当前', '出口张力-AI', '低压值-当前', '低压值-AI', '影子次数', 'MAE改善%', '适用状态', '允许自动'];
  const rows = groups.map((g) => [g.grade, g.thick, g.current.force, g.ai.force, g.current.entryTension, g.ai.entryTension, g.current.exitTension, g.ai.exitTension, g.current.lowForce, g.ai.lowForce, g.shadowCount, g.maeImprove ?? '', appText(g.applicability), g.allowAuto ? '是' : '否']);
  const csv = '﻿' + [head, ...rows].map((r) => r.join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = '设定对照表.csv';
  a.click();
}

export default function SettingsPage() {
  const s = useStore();
  const { message } = App.useApp();
  const [grade, setGrade] = useState<string>('全部');
  const [sel, setSel] = useState<string>(s.groups[0]?.key ?? '');
  const [editOpen, setEditOpen] = useState(false);
  const [limitEdit, setLimitEdit] = useState<ModelGroup | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [form] = Form.useForm();
  const [limitForm] = Form.useForm();

  const list = useMemo(() => s.groups.filter((g) => grade === '全部' || g.grade === grade), [s.groups, grade]);
  const cur = s.groups.find((g) => g.key === sel) ?? s.groups[0];
  const run = (fn: () => Promise<unknown>) => fn().catch((e) => message.error(errText(e)));

  const pair = (title: string, f: keyof SetPoint) => ({
    title,
    children: [
      { title: '当前', width: 70, align: 'right' as const, render: (_: unknown, g: ModelGroup) => <span className="cur">{String(g.current[f] ?? '—')}</span> },
      { title: 'AI', width: 70, align: 'right' as const, render: (_: unknown, g: ModelGroup) => <span className="ai">{String(g.ai[f] ?? '—')}{g.applicability === 'similar' ? '*' : ''}</span> },
    ],
  });

  const columns = [
    { title: '钢种', dataIndex: 'grade', width: 90, fixed: 'left' as const },
    { title: '厚度 mm', dataIndex: 'thick', width: 80 },
    pair('轧制力 kN', 'force'),
    pair('入口张力 kN', 'entryTension'),
    pair('出口张力 kN', 'exitTension'),
    pair('低压值 kN', 'lowForce'),
    { title: '影子次数', dataIndex: 'shadowCount', width: 80, align: 'right' as const },
    { title: 'MAE 改善', dataIndex: 'maeImprove', width: 80, align: 'right' as const, render: (v: number | null) => (v === null ? '—' : <span className={v <= -15 ? 'ok-text' : 'warn-text'}>{v}%</span>) },
    { title: '状态', width: 90, render: (_: unknown, g: ModelGroup) => statusTag(g, s.params.shadowThreshold) },
    {
      title: '允许自动', width: 80, align: 'center' as const,
      render: (_: unknown, g: ModelGroup) => (
        <Switch size="small" checked={g.allowAuto} disabled={g.applicability === 'mechanism' || g.applicability === 'fallback'}
          onChange={(v) => run(async () => { await s.updateGroup(g.key, { allowAuto: v }, `设定参数表${v ? '允许' : '禁止'}自动`); message.success(`${g.grade} / ${g.thick} ${v ? '已允许' : '已禁止'}自动`); })} />
      ),
    },
    {
      title: '操作', width: 60, align: 'center' as const,
      render: (_: unknown, g: ModelGroup) => {
        if (s.groupInUse(g.key)) {
          return (
            <Tooltip title="生产计划中有卷使用该分组，不能删除">
              <Button size="small" type="text" icon={<DeleteOutlined />} disabled />
            </Tooltip>
          );
        }
        return (
          <span onClick={(e) => e.stopPropagation()}>
            <Popconfirm title={`删除 ${g.grade} / ${g.thick} mm 分组？`} description="设定值与安全限幅将一并删除。" okText="删除" okButtonProps={{ danger: true }} onConfirm={() => removeGrade(g)}>
              <Button size="small" type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </span>
        );
      },
    },
  ];

  const addGrade = async (body: GroupCreate) => {
    try {
      const g = await s.addGroup(body);
      setAddOpen(false);
      setGrade('全部');
      setSel(g.key);
      message.success(`已新增 ${g.grade} / ${g.thick} mm`);
    } catch (e) {
      message.error(errText(e));
    }
  };

  const removeGrade = (g: ModelGroup) =>
    run(async () => {
      await s.removeGroup(g.key);
      if (sel === g.key) setSel(s.groups.find((x) => x.key !== g.key)?.key ?? '');
      if (grade === g.grade && s.groups.filter((x) => x.grade === g.grade).length <= 1) setGrade('全部');
      message.success(`已删除 ${g.grade} / ${g.thick} mm`);
    });

  const openEdit = () => { if (cur) { form.setFieldsValue({ ...cur.current, reason: '' }); setEditOpen(true); } };
  const saveEdit = async () => {
    if (!cur) return;
    const v = await form.validateFields();
    const { reason, ...patch } = v;
    await run(async () => {
      await s.updateGroup(cur.key, { current: patch }, reason);
      setEditOpen(false);
      message.success('当前设定已保存');
    });
  };

  const openLimit = (g: ModelGroup) => { limitForm.setFieldsValue({ ...g.limit, reason: '' }); setLimitEdit(g); };
  const saveLimit = async () => {
    if (!limitEdit) return;
    const v = await limitForm.validateFields();
    const { reason, ...lim } = v;
    await run(async () => {
      await s.updateLimit(limitEdit.key, lim as SafetyLimit, reason);
      setLimitEdit(null);
      message.success('安全限幅已保存');
    });
  };

  const grades = ['全部', ...Array.from(new Set(s.groups.map((g) => g.grade)))];

  const tabCompare = (
    <>
      <Table
        size="small" rowKey="key" bordered pagination={false} dataSource={list} columns={columns} scroll={{ x: 1100 }}
        onRow={(g) => ({ onClick: () => setSel(g.key), style: { cursor: 'pointer', background: g.key === sel ? '#1e293b' : undefined } })}
      />
      {list.some((g) => g.applicability === 'similar') && <div className="kv" style={{ marginTop: 6 }}>* 借用相似钢种分组并附加安全裕量</div>}
      {cur && (
        <div className="panel" style={{ marginTop: 12 }}>
          <div className="panel-title">选中分组详情：{cur.grade} / {cur.thick} mm</div>
          <Descriptions size="small" column={4} bordered>
            <Descriptions.Item label="预抬距离">{cur.ai.liftDist ?? '—'} m</Descriptions.Item>
            <Descriptions.Item label="预抬幅度">{cur.ai.liftAmp === null ? '—' : `+${cur.ai.liftAmp} kN`}</Descriptions.Item>
            <Descriptions.Item label="低压值 / 保持">{cur.ai.lowForce} kN / {cur.ai.holdTime} s</Descriptions.Item>
            <Descriptions.Item label="回升">{cur.ai.rampMode} {cur.ai.rampRate} kN/s</Descriptions.Item>
            <Descriptions.Item label="前卷尾部保护">分步抬升 2 步</Descriptions.Item>
            <Descriptions.Item label="闭环切入阈值">{cur.ai.loopThreshold === null ? '—' : `±${cur.ai.loopThreshold}%`}</Descriptions.Item>
            <Descriptions.Item label="适用状态">{appText(cur.applicability)}{cur.borrowFrom ? `（借用 ${cur.borrowFrom}）` : ''}</Descriptions.Item>
            <Descriptions.Item label="置信度">{cur.confidence.toFixed(2)}</Descriptions.Item>
          </Descriptions>
          <Space style={{ marginTop: 10 }}>
            <Button onClick={openEdit}>编辑当前设定</Button>
          </Space>
        </div>
      )}
    </>
  );

  const tabLimit = (
    <Table
      size="small" rowKey="key" bordered pagination={false} dataSource={list}
      columns={[
        { title: '钢种', dataIndex: 'grade' },
        { title: '厚度 mm', dataIndex: 'thick' },
        { title: '轧制力下限 kN', render: (_: unknown, g: ModelGroup) => g.limit.forceMin },
        { title: '轧制力上限 kN', render: (_: unknown, g: ModelGroup) => g.limit.forceMax },
        { title: '张力上限 kN', render: (_: unknown, g: ModelGroup) => g.limit.tensionMax },
        { title: '轧制力变化率上限 kN/s', render: (_: unknown, g: ModelGroup) => g.limit.forceRateMax },
        { title: '张力变化率上限 kN/s', render: (_: unknown, g: ModelGroup) => g.limit.tensionRateMax },
        { title: '低压值 kN', render: (_: unknown, g: ModelGroup) => g.ai.lowForce },
        { title: '低压保持 s', render: (_: unknown, g: ModelGroup) => g.ai.holdTime },
        { title: '操作', render: (_: unknown, g: ModelGroup) => <Button size="small" onClick={() => openLimit(g)}>编辑</Button> },
      ]}
    />
  );

  const tabSys = <SystemParamsPanel />;

  return (
    <div className="page">
      <div className="panel">
        <Space style={{ marginBottom: 12 }}>
          <span className="kv">钢种</span>
          <Select value={grade} onChange={setGrade} style={{ width: 120 }} options={grades.map((x) => ({ value: x }))} />
          <Button icon={<DownloadOutlined />} onClick={() => exportCsv(list)}>导出</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAddOpen(true)}>新增钢种</Button>
        </Space>
        <Tabs items={[
          { key: 'cmp', label: '设定对照表', children: tabCompare },
          { key: 'lim', label: '安全限幅表', children: tabLimit },
          { key: 'sys', label: '系统参数', children: tabSys },
          { key: 'opcua', label: 'OPC UA', children: <OpcuaPanel /> },
        ]} />
      </div>

      <AddGradeModal open={addOpen} groups={s.groups} onCancel={() => setAddOpen(false)} onOk={addGrade} />

      <Modal title={`编辑当前设定：${cur?.grade} / ${cur?.thick} mm`} open={editOpen} onCancel={() => setEditOpen(false)} onOk={saveEdit} okText="保存">
        <Form form={form} layout="vertical">
          <Space wrap>
            <Form.Item name="force" label="轧制力 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="entryTension" label="入口张力 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="exitTension" label="出口张力 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="bending" label="弯辊力 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="lowForce" label="低压值 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
          </Space>
          <Form.Item name="reason" label="修改原因" rules={[{ required: true, message: '请填写修改原因' }]}><Input /></Form.Item>
        </Form>
      </Modal>

      <Modal title={`编辑安全限幅：${limitEdit?.grade} / ${limitEdit?.thick} mm`} open={!!limitEdit} onCancel={() => setLimitEdit(null)} onOk={saveLimit} okText="保存">
        <div className="warn-text" style={{ marginBottom: 8 }}>安全限幅优先级高于模型输出，需工艺负责人权限。</div>
        <Form form={limitForm} layout="vertical">
          <Space wrap>
            <Form.Item name="forceMin" label="轧制力下限 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="forceMax" label="轧制力上限 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="tensionMax" label="张力上限 kN" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="forceRateMax" label="轧制力变化率上限 kN/s" rules={[{ required: true }]}><InputNumber /></Form.Item>
            <Form.Item name="tensionRateMax" label="张力变化率上限 kN/s" rules={[{ required: true }]}><InputNumber /></Form.Item>
          </Space>
          <Form.Item name="reason" label="修改原因" rules={[{ required: true, message: '请填写修改原因' }]}><Input /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
