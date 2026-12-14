import { useEffect, useRef, useState } from 'react';
import { App, Button, Select, Space, Tag } from 'antd';
import { CaretRightOutlined, ClearOutlined, PauseOutlined, ReloadOutlined } from '@ant-design/icons';
import { api, logWsUrl } from '../api/client';
import { errText, useStore } from '../store/AppStore';
import type { LogEntry, LogLevel, Role } from '../types';

const LEVELS: LogLevel[] = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'];
const RANK: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARNING: 30, ERROR: 40, CRITICAL: 50 };
const ROLE_RANK: Record<Role, number> = { operator: 1, engineer: 2, process_lead: 3, model_admin: 4 };

function fmtTs(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString();
}

/** 系统日志：初始拉取最近记录，之后通过 /ws/logs 实时追加。 */
export default function LogsPage() {
  const s = useStore();
  const { message } = App.useApp();
  const canView = ROLE_RANK[s.role] >= ROLE_RANK.engineer;
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [level, setLevel] = useState<LogLevel>('INFO');
  const [paused, setPaused] = useState(false);
  const [connected, setConnected] = useState(false);
  const pausedRef = useRef(false);
  const levelRef = useRef<LogLevel>(level);
  const listRef = useRef<HTMLDivElement>(null);
  const autoScroll = useRef(true);

  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { levelRef.current = level; }, [level]);

  const load = async () => {
    if (!canView) return;
    try {
      const r = await api<{ items: LogEntry[] }>('/logs', { query: { limit: 500, level } });
      setEntries(r.items);
    } catch (e) {
      message.error(errText(e));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView, level]);

  useEffect(() => {
    if (!canView) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 0;
    let timer: number | undefined;
    const open = () => {
      if (closed) return;
      ws = new WebSocket(logWsUrl(s.role));
      ws.onopen = () => { retry = 0; setConnected(true); };
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data) as { type: string; data?: LogEntry };
          if (m.type !== 'log' || !m.data || pausedRef.current) return;
          const e = m.data;
          if ((RANK[e.level] ?? 0) < (RANK[levelRef.current] ?? 0)) return;
          setEntries((prev) => [...prev.slice(-1999), e]);
        } catch {
          /* 忽略非 JSON 帧 */
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (closed) return;
        retry += 1;
        timer = window.setTimeout(open, Math.min(1000 * retry, 5000));
      };
      ws.onerror = () => ws?.close();
    };
    open();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      ws?.close();
    };
  }, [canView, s.role]);

  useEffect(() => {
    const el = listRef.current;
    if (el && autoScroll.current) el.scrollTop = el.scrollHeight;
  }, [entries]);

  if (!canView) {
    return (
      <div className="page">
        <div className="panel">系统日志需要“工程师”及以上权限查看。</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="panel">
        <Space wrap style={{ marginBottom: 10 }}>
          <Tag color={connected ? 'green' : 'red'}>{connected ? '实时连接' : '已断开'}</Tag>
          <span className="kv">级别</span>
          <Select size="small" value={level} style={{ width: 120 }} onChange={setLevel}
            options={LEVELS.map((l) => ({ value: l, label: l }))} />
          <Button size="small" icon={paused ? <CaretRightOutlined /> : <PauseOutlined />} onClick={() => setPaused(!paused)}>
            {paused ? '继续' : '暂停'}
          </Button>
          <Button size="small" icon={<ClearOutlined />} onClick={() => setEntries([])}>清空视图</Button>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>重新加载</Button>
          <span className="kv">共 {entries.length} 条 · 后端缓冲最近 2000 条 · 文件 logs/spmopt.log</span>
        </Space>
        <div
          className="log-view"
          ref={listRef}
          onScroll={() => {
            const el = listRef.current;
            if (el) autoScroll.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
        >
          {entries.length === 0 ? (
            <div className="kv">暂无日志</div>
          ) : entries.map((e, i) => (
            <div className={`log-line log-${e.level}`} key={`${e.ts}-${i}`}>
              <span className="log-time">{fmtTs(e.ts)}</span>
              <span className="log-level">{e.level}</span>
              <span className="log-logger">{e.logger}</span>
              <span>{e.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
