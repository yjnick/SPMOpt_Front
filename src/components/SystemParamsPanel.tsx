import { useEffect, useState } from 'react';
import { App, Button, Form, Input, InputNumber, Modal, Space, Switch } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { errText, useStore } from '../store/AppStore';
import { DEFAULT_SYSTEM_PARAMS } from '../lib/defaults';
import type { SystemParams } from '../types';

interface Item {
  key: keyof SystemParams;
  label: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  help: string;
}

const ITEMS: Item[] = [
  { key: 'shadowThreshold', label: '自动模式影子次数门槛', unit: '次', min: 1, max: 1000, step: 1, precision: 0, help: '分组影子运行达到该次数后才允许切到自动' },
  { key: 'mechanismDevThreshold', label: '机理对照偏差阈值', unit: '%', min: 0.5, max: 50, step: 0.5, precision: 1, help: 'AI 轧制力与机理模型估算的偏差超过该值时报警' },
  { key: 'aiDevWarn', label: 'AI 与当前设定偏差提示阈值', unit: '%', min: 0.5, max: 50, step: 0.5, precision: 1, help: '设定融合表中偏差超过该值时高亮' },
  { key: 'calcTimeout', label: '预设计算超时', unit: 's', min: 1, max: 60, step: 1, precision: 0, help: '超时则本卷按当前设定执行' },
  { key: 'stableLen', label: '延伸率稳定判据 · 连续长度', unit: 'm', min: 1, max: 200, step: 1, precision: 0, help: '过渡段结束判据：连续该长度在目标范围内' },
  { key: 'stableTol', label: '延伸率稳定判据 · 允许偏差', unit: '±%', min: 0.005, max: 1, step: 0.005, precision: 3, help: '与目标延伸率的允许偏差' },
];

/** 系统参数：查看 + 编辑（需填写修改原因）。放宽安全约束时后端返回 warnings，前端二次确认后带 force 重提。 */
export default function SystemParamsPanel() {
  const s = useStore();
  const { message, modal } = App.useApp();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm<SystemParams & { reason: string }>();

  useEffect(() => {
    if (open) form.setFieldsValue({ ...s.params, reason: '' });
  }, [open, form, s.params]);

  const save = async () => {
    const { reason, ...next } = await form.validateFields();
    const changed = (Object.keys(next) as (keyof SystemParams)[]).some((k) => next[k] !== s.params[k]);
    if (!changed) {
      message.info('参数未变化');
      setOpen(false);
      return;
    }
    try {
      const r = await s.updateParams(next, reason.trim());
      if (r.applied) {
        setOpen(false);
        message.success('系统参数已保存');
        return;
      }
      modal.confirm({
        title: '放宽自动模式准入条件',
        content: <div>{r.warnings.map((t) => <div key={t}>· {t}</div>)}<div style={{ marginTop: 8 }} className="warn-text">将降低自动模式的安全门槛，确认修改？</div></div>,
        okText: '确认修改',
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            await s.updateParams(next, reason.trim(), true);
            setOpen(false);
            message.success('系统参数已保存');
          } catch (e) {
            message.error(errText(e));
          }
        },
      });
    } catch (e) {
      message.error(errText(e));
    }
  };

  const fmt = (it: Item) => {
    const v = s.params[it.key] as number;
    return `${it.unit === '±%' ? '±' : ''}${v}${it.unit === '±%' ? '%' : it.unit ? ` ${it.unit}` : ''}`;
  };

  return (
    <div style={{ maxWidth: 820 }}>
      <Space style={{ marginBottom: 10 }}>
        <Button type="primary" icon={<EditOutlined />} onClick={() => setOpen(true)}>编辑参数</Button>
        <span className="kv">修改需填写原因并具备工艺负责人权限，保存后记入提示栏；放宽自动准入条件时需二次确认。</span>
      </Space>
      <table className="param-table">
        <tbody>
          {ITEMS.map((it) => (
            <tr key={it.key}>
              <th>{it.label}</th>
              <td className="val">{fmt(it)}</td>
              <td className="help">{it.help}{s.params[it.key] !== DEFAULT_SYSTEM_PARAMS[it.key] && <span className="warn-text">（已修改，默认 {String(DEFAULT_SYSTEM_PARAMS[it.key])}）</span>}</td>
            </tr>
          ))}
          <tr>
            <th>机理估算下是否允许自动</th>
            <td className="val">{s.params.allowAutoOnMechanism ? <span className="warn-text">是</span> : '否'}</td>
            <td className="help">下一卷适用状态为“机理估算”时，是否保持自动模式</td>
          </tr>
        </tbody>
      </table>

      <Modal title="编辑系统参数" open={open} onCancel={() => setOpen(false)} onOk={save} okText="保存" width={620} destroyOnClose>
        <Form form={form} layout="horizontal" labelCol={{ span: 10 }} wrapperCol={{ span: 14 }} requiredMark={false}>
          {ITEMS.map((it) => (
            <Form.Item key={it.key} name={it.key} label={it.label} rules={[{ required: true, message: '必填' }]} extra={<span style={{ fontSize: 12 }}>{it.help}</span>}>
              <InputNumber min={it.min} max={it.max} step={it.step} precision={it.precision} addonAfter={it.unit} style={{ width: 180 }} />
            </Form.Item>
          ))}
          <Form.Item name="allowAutoOnMechanism" label="机理估算下允许自动" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="reason" label="修改原因" rules={[{ required: true, whitespace: true, message: '请填写修改原因' }]}>
            <Input.TextArea rows={2} placeholder="如：经工艺评审，DP 系列影子门槛调整为 20 次" />
          </Form.Item>
        </Form>
        <Button size="small" type="link" style={{ padding: 0 }} onClick={() => form.setFieldsValue({ ...DEFAULT_SYSTEM_PARAMS })}>恢复默认值</Button>
      </Modal>
    </div>
  );
}
