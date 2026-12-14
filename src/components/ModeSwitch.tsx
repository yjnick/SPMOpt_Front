import { useState } from 'react';
import { App, Button, Modal, Space, Spin } from 'antd';
import { CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons';
import { errText, useStore } from '../store/AppStore';
import type { InterlockResult } from '../types';

/** 手动/自动切换（设计文档第 4 章）。联锁检查由后端 GET /runtime/interlock 给出。 */
export default function ModeSwitch() {
  const s = useStore();
  const { message } = App.useApp();
  const [checkOpen, setCheckOpen] = useState(false);
  const [backOpen, setBackOpen] = useState(false);
  const [il, setIl] = useState<InterlockResult | null>(null);
  const [busy, setBusy] = useState(false);

  const g = s.preset ? s.groupOf(s.preset.groupKey) : undefined;

  const openCheck = async () => {
    setIl(null);
    setCheckOpen(true);
    try {
      setIl(await s.fetchInterlock());
    } catch (e) {
      message.error(errText(e));
    }
  };

  const toAuto = async () => {
    setBusy(true);
    try {
      await s.setMode('auto', true);
      setCheckOpen(false);
      message.success('已切换至自动模式');
    } catch (e) {
      message.error(errText(e));
      try { setIl(await s.fetchInterlock()); } catch { /* 保留原结果 */ }
    } finally {
      setBusy(false);
    }
  };

  const toManual = async () => {
    setBusy(true);
    try {
      await s.setMode('manual');
      setBackOpen(false);
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const inProgress = s.lockedMode !== null;

  return (
    <>
      <div className="mode-switch">
        <button className={`manual ${s.mode === 'manual' ? 'on' : ''}`} onClick={() => s.mode === 'auto' && setBackOpen(true)}>
          手动
        </button>
        <button className={`auto ${s.mode === 'auto' ? 'on' : ''}`} onClick={() => s.mode === 'manual' && void openCheck()}>
          自动
        </button>
      </div>

      <Modal
        title="切换至自动模式"
        open={checkOpen}
        onCancel={() => setCheckOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setCheckOpen(false)}>取消</Button>
            <Button type="primary" disabled={!il?.allOk} loading={busy} onClick={() => void toAuto()}>
              确认切换
            </Button>
          </Space>
        }
      >
        <div style={{ marginBottom: 8, color: '#9ca3af' }}>
          下一卷 {s.nextCoil.id}（{g ? `${g.grade} / ${g.thick} mm` : s.nextCoil.grade}）联锁检查：
        </div>
        {!il && <Spin />}
        {il?.items.map((c) => (
          <div key={c.text} style={{ padding: '4px 0' }}>
            {c.ok ? <CheckCircleFilled className="ok-text" /> : <CloseCircleFilled className="err-text" />} <span style={{ marginLeft: 6 }}>{c.text}</span>
          </div>
        ))}
        {il && !il.allOk && <div className="err-text" style={{ marginTop: 12 }}>存在未满足条件，不允许切换至自动。</div>}
        {il?.allOk && il.inProgress && (
          <div className="warn-text" style={{ marginTop: 12 }}>焊缝已进入预抬距离，本次切换仍按手动执行，自动模式从下一次切换生效。</div>
        )}
      </Modal>

      <Modal
        title="切回手动模式"
        open={backOpen}
        okText="确认切回手动"
        okButtonProps={{ danger: true, loading: busy }}
        onCancel={() => setBackOpen(false)}
        onOk={() => void toManual()}
      >
        {inProgress
          ? '当前正处于切换过程中。将执行无扰切换：保持当前设定值不跳变，由操作工接管。'
          : '切回手动后，AI 仅计算与记录，不再自动下发。'}
      </Modal>
    </>
  );
}

export function appText(a: string) {
  return { normal: '正常', similar: '相似钢种映射', mechanism: '无训练模型（查表）', fallback: '已回退原方式' }[a] ?? a;
}
