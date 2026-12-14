import { useEffect, useState } from 'react';
import { Alert, App, Button, Input, InputNumber, Space, Table, Tag } from 'antd';
import { CheckCircleFilled, CloseCircleFilled, DeleteOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, ApiOutlined } from '@ant-design/icons';
import { errText, useStore } from '../store/AppStore';
import type { OpcuaConfigInput, OpcuaStatus, OpcuaTag, OpcuaTestResult } from '../types';

interface TagRow {
  id: number;
  key: string;
  label: string;
  direction: 'Input' | 'Output';
  names: string;
  scale: number;
}

let seq = 1;

function toRows(tags: Record<string, OpcuaTag>): TagRow[] {
  return Object.entries(tags).map(([key, v]) => ({
    id: seq++,
    key,
    label: v.label ?? '',
    direction: v.direction ?? 'Input',
    names: (v.tags ?? [v.tag ?? '']).filter(Boolean).join(', '),
    scale: v.unit_scale ?? 1,
  }));
}

function toTags(rows: TagRow[]): Record<string, OpcuaTag> {
  const out: Record<string, OpcuaTag> = {};
  for (const r of rows) {
    const key = r.key.trim();
    const names = r.names.split(/[,，\s]+/).filter(Boolean);
    if (!key || !names.length) continue;
    out[key] = {
      label: r.label.trim() || null,
      direction: r.direction,
      ...(names.length > 1 ? { tags: names } : { tag: names[0] }),
      unit_scale: r.scale,
    };
  }
  return out;
}

const WRITE_TAGS = ['force_set', 'entry_set', 'exit_set'];

/** OPC UA 连接与点位配置：测试连接、保存、应用切换、切回仿真 */
export default function OpcuaPanel() {
  const s = useStore();
  const { message, modal } = App.useApp();
  const [status, setStatus] = useState<OpcuaStatus | null>(null);
  const [endpoint, setEndpoint] = useState('');
  const [nodePrefix, setNodePrefix] = useState('ns=2;s=');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordSet, setPasswordSet] = useState(false);
  const [tickMs, setTickMs] = useState(200);
  const [clockSkew, setClockSkew] = useState(500);
  const [rows, setRows] = useState<TagRow[]>([]);
  const [test, setTest] = useState<OpcuaTestResult | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [currentCoil, setCurrentCoil] = useState('');
  const [nextCoil, setNextCoil] = useState('');

  const load = async () => {
    const [c, st] = await Promise.all([s.getOpcuaConfig(), s.getOpcuaStatus()]);
    setEndpoint(c.endpoint);
    setNodePrefix(c.nodePrefix);
    setUsername(c.username ?? '');
    setPassword('');
    setPasswordSet(c.passwordSet);
    setTickMs(c.tickMs);
    setClockSkew(c.clockSkewMaxMs);
    setRows(toRows(c.tags));
    setStatus(st);
    setCurrentCoil(st.currentCoil ?? '');
    setNextCoil(st.nextCoil ?? '');
    if (st.mode === 'opcua') setValues((await s.getOpcuaValues()).values);
  };

  useEffect(() => {
    load().catch((e) => message.error(errText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 以当前编辑行为准，提示本次“保存并连接”会不会进入只读监测
  const writeMissing = WRITE_TAGS.filter((k) => !rows.some((r) => r.key === k && r.names.trim()));
  const body = (): OpcuaConfigInput => ({
    endpoint: endpoint.trim(),
    nodePrefix: nodePrefix.trim(),
    username: username.trim() || null,
    password: password || null,
    tickMs,
    clockSkewMaxMs: clockSkew,
    tags: toTags(rows),
  });

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const fmtValue = (v: unknown) => {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'boolean') return v ? '是' : '否';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
    return String(v);
  };

  const refreshValues = () => run('values', async () => {
    const r = await s.getOpcuaValues();
    setValues(r.values);
    if (r.mode === 'sim') message.info('仿真模式没有现场值，连接 PLC 后可读取');
  });

  const doTest = () => run('test', async () => {
    setTest(await s.testOpcua(body()));
  });

  const doSave = () => run('save', async () => {
    const c = await s.saveOpcuaConfig(body());
    setPasswordSet(c.passwordSet);
    setPassword('');
    message.success('OPC UA 配置已保存');
  });

  const coils = () => {
    const cur = currentCoil.trim();
    const nxt = nextCoil.trim();
    return cur && nxt ? { current: cur, next: nxt } : undefined;
  };

  const doApply = () => modal.confirm({
    title: '应用 OPC UA 配置并切换网关？',
    content: '将断开仿真网关并连接 PLC。连接失败会自动恢复原网关；切换后运行模式回到手动。'
      + (writeMissing.length ? ` 当前缺写入点位 ${writeMissing.join('、')}，将以只读监测运行，自动模式不可用。` : ''),
    okText: '保存并连接',
    okButtonProps: { danger: true },
    onOk: () => run('apply', async () => {
      const c = await s.saveOpcuaConfig(body());
      setPasswordSet(c.passwordSet);
      setPassword('');
      setStatus(await s.applyOpcua(undefined, coils()));
      setValues((await s.getOpcuaValues()).values);
      message.success(writeMissing.length ? '已切换到 OPC UA 网关（只读监测）' : '已切换到 OPC UA 网关');
    }),
  });

  const doSetCoils = () => run('coils', async () => {
    const c = coils();
    if (!c) {
      message.warning('请同时填写当前卷号和下一卷号');
      return;
    }
    setStatus(await s.setOpcuaCoils(c));
    message.success(`卷号已更新：${c.current} → ${c.next}`);
  });

  const doSim = () => modal.confirm({
    title: '切回仿真网关？',
    content: '将断开 PLC 连接，仿真从当前位置重新开始；运行模式回到手动。',
    okText: '切回仿真',
    onOk: () => run('sim', async () => {
      setStatus(await s.useSim());
      message.success('已切回仿真网关');
    }),
  });

  const columns = [
    {
      title: '类别', width: 80, align: 'center' as const,
      render: (_: unknown, r: TagRow) => (
        <Tag color={r.direction === 'Output' ? 'green' : 'blue'} style={{ cursor: 'pointer' }}
          onClick={() => setRows(rows.map((x) => (x.id === r.id ? { ...x, direction: x.direction === 'Output' ? 'Input' : 'Output' } : x)))}>
          {r.direction === 'Output' ? 'Output' : 'Input'}
        </Tag>
      ),
    },
    {
      title: '说明', width: 220,
      render: (_: unknown, r: TagRow) => (
        <Input size="small" value={r.label} placeholder="中文说明"
          onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x)))} />
      ),
    },
    {
      title: '逻辑量', width: 150,
      render: (_: unknown, r: TagRow) => (
        <Input size="small" value={r.key} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, key: e.target.value } : x)))} />
      ),
    },
    {
      title: '点位（多点用逗号分隔）',
      render: (_: unknown, r: TagRow) => (
        <Input size="small" value={r.names} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, names: e.target.value } : x)))} />
      ),
    },
    {
      title: '单位系数', width: 120,
      render: (_: unknown, r: TagRow) => (
        <InputNumber size="small" value={r.scale} step={0.001} style={{ width: 100 }}
          onChange={(v) => setRows(rows.map((x) => (x.id === r.id ? { ...x, scale: v ?? 1 } : x)))} />
      ),
    },
    {
      title: '当前值', width: 100, align: 'right' as const,
      render: (_: unknown, r: TagRow) => <span className="kv">{fmtValue(values[r.key])}</span>,
    },
    {
      title: '', width: 48, align: 'center' as const,
      render: (_: unknown, r: TagRow) => (
        <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => setRows(rows.filter((x) => x.id !== r.id))} />
      ),
    },
  ];

  return (
    <div style={{ maxWidth: 1080 }}>
      <Space style={{ marginBottom: 10 }} wrap>
        {status && (
          <Tag color={status.mode === 'opcua' ? (status.connected ? (status.writeReady ? 'green' : 'gold') : 'red') : 'blue'}>
            {status.mode === 'opcua'
              ? (status.connected ? (status.writeReady ? '现场 OPC UA 已连接（可写）' : '现场 OPC UA 只读监测') : '现场 OPC UA 断开')
              : '仿真网关'}
          </Tag>
        )}
        {status?.endpoint && <span className="kv">{status.endpoint}</span>}
        {status && <span className="kv">{status.mode === 'opcua' ? `网关加载 ${status.tagCount} 个点位` : `已配置 ${rows.length} 个点位`} · 产线 {status.facility}</span>}
        <Button size="small" icon={<ReloadOutlined />} onClick={() => run('status', async () => setStatus(await s.getOpcuaStatus()))}>刷新状态</Button>
        <Button size="small" icon={<ReloadOutlined />} loading={busy === 'values'} onClick={() => void refreshValues()}>读取当前值</Button>
      </Space>
      {status?.tip && <div className="kv" style={{ marginBottom: 10 }}>{status.tip}</div>}

      <Space wrap style={{ marginBottom: 12 }}>
        <span className="kv">PLC 地址</span>
        <Input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} style={{ width: 260 }} placeholder="opc.tcp://192.168.x.x:4840" />
        <span className="kv">节点前缀</span>
        <Input value={nodePrefix} onChange={(e) => setNodePrefix(e.target.value)} style={{ width: 130 }} />
        <span className="kv">账号</span>
        <Input value={username} onChange={(e) => setUsername(e.target.value)} style={{ width: 110 }} placeholder="可选" />
        <span className="kv">口令</span>
        <Input.Password value={password} onChange={(e) => setPassword(e.target.value)} style={{ width: 150 }}
          placeholder={passwordSet ? '已设置，留空不修改' : '未设置'} />
      </Space>
      {/^\w+:\/\/l1(:|\/|$)/i.test(endpoint.trim()) && (
        <div className="warn-text" style={{ marginBottom: 10 }}>
          l1 只是占位符，本机无法解析。请填写现场 L1/PLC 的 IP 地址（如 opc.tcp://10.112.26.xx:4840）。
        </div>
      )}
      <Space wrap style={{ marginBottom: 12 }}>
        <span className="kv">采样周期 ms</span>
        <InputNumber min={50} max={2000} step={50} value={tickMs} onChange={(v) => setTickMs(v ?? 200)} />
        <span className="kv">对时停走阈值 ms</span>
        <InputNumber min={100} max={60000} step={100} value={clockSkew} onChange={(v) => setClockSkew(v ?? 500)} />
      </Space>
      <Space wrap style={{ marginBottom: 12 }}>
        <span className="kv">手动卷号（无卷号点位时）</span>
        <Input value={currentCoil} onChange={(e) => setCurrentCoil(e.target.value)} style={{ width: 150 }} placeholder="当前卷号" />
        <Input value={nextCoil} onChange={(e) => setNextCoil(e.target.value)} style={{ width: 150 }} placeholder="下一卷号" />
        <Button size="small" loading={busy === 'coils'} disabled={status?.mode !== 'opcua'} onClick={() => void doSetCoils()}>
          更新卷号
        </Button>
        <span className="kv">首次连接也可在此填写，保存并连接时一并生效</span>
      </Space>

      <div className="panel-title" style={{ marginTop: 8 }}>点位配置</div>
      <Table size="small" rowKey="id" pagination={false} dataSource={rows} columns={columns} />
      <Space style={{ marginTop: 8 }}>
        <Button size="small" icon={<PlusOutlined />} onClick={() => setRows([...rows, { id: seq++, key: '', label: '', direction: 'Input', names: '', scale: 1 }])}>新增点位</Button>
      </Space>

      <Space style={{ marginTop: 16 }} wrap>
        <Button icon={<ApiOutlined />} loading={busy === 'test'} onClick={() => void doTest()}>测试连接</Button>
        <Button icon={<SaveOutlined />} loading={busy === 'save'} onClick={() => void doSave()}>保存配置</Button>
        <Button type="primary" danger loading={busy === 'apply'} onClick={doApply}>保存并连接 PLC</Button>
        <Button loading={busy === 'sim'} onClick={doSim}>切回仿真</Button>
      </Space>

      {test && (
        <div style={{ marginTop: 12 }}>
          <Alert
            type={test.ok ? 'success' : 'error'}
            showIcon
            message={test.ok ? '测试通过：测量点位可读，写入点位已配置' : (test.error ? `连接失败：${test.error}` : '存在未通过项，请检查点位')}
          />
          {test.items.length > 0 && (
            <div style={{ marginTop: 8 }}>
              {test.items.map((it) => (
                <div key={it.key} style={{ padding: '2px 0' }}>
                  {it.ok ? <CheckCircleFilled className="ok-text" /> : <CloseCircleFilled className="err-text" />}
                  <span style={{ marginLeft: 6 }}>{it.key}：{it.text}{it.value !== undefined && it.value !== null ? `（示例值 ${String(it.value)}）` : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
