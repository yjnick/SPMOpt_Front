import { useEffect } from 'react';
import { Divider, Form, Input, InputNumber, Modal, Radio, Select, Space } from 'antd';
import type { GroupCreate, ModelGroup, SetPoint } from '../types';

interface Props {
  open: boolean;
  groups: ModelGroup[];
  onCancel: () => void;
  /** 提交体交给后端 POST /groups，由后端做相似映射换算或机理估算 */
  onOk: (g: GroupCreate) => Promise<void>;
}

interface FormValues {
  grade: string;
  thickMin: number;
  thickMax: number;
  force: number;
  entryTension: number;
  exitTension: number;
  bending: number;
  lowForce: number;
  source: 'similar' | 'mechanism';
  borrowKey?: string;
  forceMin: number;
  forceMax: number;
  tensionMax: number;
  forceRateMax: number;
  tensionRateMax: number;
}

/** 相似钢种映射时后端附加的安全裕量（与 app/params/service.py 的 SAFETY_MARGIN 一致，仅用于说明文字） */
const SAFETY_MARGIN = 0.9;

function toCreate(v: FormValues): GroupCreate {
  const current: SetPoint = {
    force: v.force, entryTension: v.entryTension, exitTension: v.exitTension, bending: v.bending,
    liftDist: null, liftAmp: null, lowForce: v.lowForce, holdTime: 2.0, rampMode: '斜坡', rampRate: 300, loopThreshold: null,
  };
  return {
    grade: v.grade.trim(),
    thickMin: v.thickMin,
    thickMax: v.thickMax,
    current,
    limit: { forceMin: v.forceMin, forceMax: v.forceMax, tensionMax: v.tensionMax, forceRateMax: v.forceRateMax, tensionRateMax: v.tensionRateMax },
    source: v.source,
    borrowKey: v.source === 'similar' ? v.borrowKey : undefined,
  };
}

export default function AddGradeModal({ open, groups, onCancel, onOk }: Props) {
  const [form] = Form.useForm<FormValues>();
  const source = Form.useWatch('source', form);
  const force = Form.useWatch('force', form);
  const exitTension = Form.useWatch('exitTension', form);

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue({ source: 'similar', forceRateMax: 400, tensionRateMax: 10, bending: 300 });
    }
  }, [open, form]);

  // 按当前轧制力、出口张力预填安全限幅建议值（可修改）
  useEffect(() => {
    if (typeof force === 'number' && force > 0) {
      form.setFieldsValue({ forceMin: Math.round(force * 0.45 / 10) * 10, forceMax: Math.round(force * 1.3 / 10) * 10 });
    }
  }, [force, form]);
  useEffect(() => {
    if (typeof exitTension === 'number' && exitTension > 0) form.setFieldsValue({ tensionMax: Math.round(exitTension * 1.2) });
  }, [exitTension, form]);

  const borrowable = groups.filter((g) => g.applicability === 'normal');

  const submit = async () => {
    const v = await form.validateFields();
    await onOk(toCreate(v));
  };

  return (
    <Modal title="新增钢种分组" open={open} onCancel={onCancel} onOk={submit} okText="新增" width={720} destroyOnClose>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Space wrap align="start">
          <Form.Item name="grade" label="钢种 / 牌号" rules={[{ required: true, whitespace: true, message: '请输入钢种' }]}>
            <Input placeholder="如 DP980、CP800" style={{ width: 160 }} />
          </Form.Item>
          <Form.Item name="thickMin" label="厚度下限 mm" rules={[{ required: true, message: '必填' }]}>
            <InputNumber min={0.1} max={5} step={0.05} style={{ width: 120 }} />
          </Form.Item>
          <Form.Item
            name="thickMax" label="厚度上限 mm" dependencies={['thickMin', 'grade']}
            rules={[
              { required: true, message: '必填' },
              ({ getFieldValue }) => ({
                validator(_, v) {
                  const lo = getFieldValue('thickMin');
                  if (typeof v === 'number' && typeof lo === 'number' && v <= lo) return Promise.reject(new Error('须大于下限'));
                  const key = `${String(getFieldValue('grade') ?? '').trim()}-${lo}–${v}`;
                  if (groups.some((g) => g.key === key)) return Promise.reject(new Error('该钢种×厚度分组已存在'));
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <InputNumber min={0.1} max={5} step={0.05} style={{ width: 120 }} />
          </Form.Item>
        </Space>

        <Divider orientation="left" plain style={{ margin: '4px 0 12px' }}>当前设定（现有预设方式）</Divider>
        <Space wrap>
          <Form.Item name="force" label="轧制力 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 120 }} /></Form.Item>
          <Form.Item name="entryTension" label="入口张力 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 120 }} /></Form.Item>
          <Form.Item name="exitTension" label="出口张力 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 120 }} /></Form.Item>
          <Form.Item name="bending" label="弯辊力 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={0} style={{ width: 120 }} /></Form.Item>
          <Form.Item name="lowForce" label="过焊缝低压值 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 120 }} /></Form.Item>
        </Space>

        <Divider orientation="left" plain style={{ margin: '4px 0 12px' }}>AI 设定来源</Divider>
        <Form.Item name="source" style={{ marginBottom: 8 }}>
          <Radio.Group>
            <Radio value="similar">相似钢种映射</Radio>
            <Radio value="mechanism">机理模型估算</Radio>
          </Radio.Group>
        </Form.Item>
        {source === 'similar' ? (
          <Form.Item name="borrowKey" label="借用分组" rules={[{ required: true, message: '请选择借用分组' }]}>
            <Select style={{ width: 260 }} placeholder="选择已训练的相近钢种分组"
              options={borrowable.map((g) => ({ value: g.key, label: `${g.grade} / ${g.thick} mm（置信度 ${g.confidence.toFixed(2)}）` }))} />
          </Form.Item>
        ) : null}
        <div className="kv" style={{ marginBottom: 12, fontSize: 12 }}>
          新钢种没有训练样本。相似钢种映射由后端按当前设定比例换算借用分组的 AI 值，张力预抬幅度和回升斜率乘 {SAFETY_MARGIN} 作为安全裕量；
          机理估算在模型接入前暂以当前设定为稳态值。新分组影子次数从 0 开始，默认不允许自动，下一卷为机理估算时自动模式会回退手动。
        </div>

        <Divider orientation="left" plain style={{ margin: '4px 0 12px' }}>安全限幅（按当前设定预填，可修改）</Divider>
        <Space wrap>
          <Form.Item name="forceMin" label="轧制力下限 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={0} style={{ width: 120 }} /></Form.Item>
          <Form.Item
            name="forceMax" label="轧制力上限 kN" dependencies={['forceMin', 'force']}
            rules={[
              { required: true, message: '必填' },
              ({ getFieldValue }) => ({
                validator(_, v) {
                  const lo = getFieldValue('forceMin');
                  const f = getFieldValue('force');
                  if (typeof v === 'number' && typeof lo === 'number' && v <= lo) return Promise.reject(new Error('须大于下限'));
                  if (typeof v === 'number' && typeof f === 'number' && f > v) return Promise.reject(new Error('当前轧制力超出上限'));
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <InputNumber min={0} style={{ width: 120 }} />
          </Form.Item>
          <Form.Item name="tensionMax" label="张力上限 kN" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 120 }} /></Form.Item>
          <Form.Item name="forceRateMax" label="轧制力变化率上限 kN/s" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 150 }} /></Form.Item>
          <Form.Item name="tensionRateMax" label="张力变化率上限 kN/s" rules={[{ required: true, message: '必填' }]}><InputNumber min={1} style={{ width: 150 }} /></Form.Item>
        </Space>
      </Form>
    </Modal>
  );
}
