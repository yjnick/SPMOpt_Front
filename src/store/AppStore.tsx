// 全局状态：全部来自后端。REST 拉取 + WebSocket 推送，页面不再本地仿真。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Spin } from 'antd';
import type {
  Alert, Coil, CurvePoint, Drift, GroupCreate, InterlockResult, Kpi, ModelGroup, Role, RunMode, RuntimeState, SafetyLimit,
  SetPoint, SwitchEvent, SystemParams, TransitionDist, WeldSignal, OpcuaConfig, OpcuaConfigInput,
  OpcuaStatus, OpcuaTestResult, OpcuaValues,
} from '../types';
import { API, api, ApiError, getRole, getUser, setRoleStorage, setUserStorage } from '../api/client';
import { connectWs, type WsMessage } from '../api/ws';
import { mergeTrace, POS_START, type TracePoint } from '../lib/curve';

export type { WeldSignal } from '../types';

const EVENTS_PAGE = 200;
const STATE_POLL_MS = 5000;

interface Store extends RuntimeState {
  /** WebSocket 连接状态 */
  connected: boolean;
  role: Role;
  setRole: (r: Role) => void;
  user: string;
  setUser: (u: string) => void;

  /** 下一卷曲线：后端下发的设定曲线 + 本卷实时采样插值得到的实测列 */
  curve: CurvePoint[];

  groups: ModelGroup[];
  params: SystemParams;
  alerts: Alert[];
  events: SwitchEvent[];
  eventsTotal: number;
  kpi: Kpi | null;
  drift: Drift | null;
  dist: TransitionDist;

  groupOf: (key: string) => ModelGroup | undefined;
  /** 生产计划中正在使用的分组，不允许删除（后端另有校验） */
  groupInUse: (key: string) => boolean;

  // 运行操作
  fetchInterlock: () => Promise<InterlockResult>;
  setMode: (m: RunMode, confirm?: boolean) => Promise<InterlockResult>;
  adoptAi: () => Promise<void>;
  revertCurrent: () => Promise<void>;
  overrideField: (field: keyof SetPoint, value: number | string) => Promise<void>;
  sim: (what: 'model-online' | 'running' | 'weld-signal' | 'l1-permissive' | 'clock-ok', value: boolean | WeldSignal) => Promise<void>;
  setRunning: (v: boolean) => Promise<void>;
  setModelOnline: (v: boolean) => Promise<void>;
  setWeldSignal: (s: WeldSignal) => Promise<void>;

  // 参数操作
  updateGroup: (key: string, patch: { allowAuto?: boolean; current?: Partial<SetPoint> }, reason: string) => Promise<ModelGroup>;
  updateLimit: (key: string, limit: SafetyLimit, reason: string) => Promise<ModelGroup>;
  addGroup: (g: GroupCreate) => Promise<ModelGroup>;
  removeGroup: (key: string) => Promise<void>;
  updateParams: (p: SystemParams, reason: string, force?: boolean) => Promise<{ applied: boolean; warnings: string[] }>;

  // 追溯
  ackAlert: (id: number) => Promise<void>;
  refreshEvents: () => Promise<void>;
  refreshKpi: (grade?: string) => Promise<void>;
  getEvent: (id: string) => Promise<SwitchEvent>;
  tagSample: (id: string, sample: '优选' | '剔除', reason: string) => Promise<SwitchEvent>;
  tagQuality: (id: string, body: { defect?: boolean; perfOk?: boolean; quality?: '合格' | '降级' | '待检'; reason: string }) => Promise<SwitchEvent>;
  reviewModels: (groups: string[]) => Promise<void>;
  getOpcuaConfig: () => Promise<OpcuaConfig>;
  saveOpcuaConfig: (body: OpcuaConfigInput) => Promise<OpcuaConfig>;
  getOpcuaStatus: () => Promise<OpcuaStatus>;
  testOpcua: (body?: OpcuaConfigInput) => Promise<OpcuaTestResult>;
  applyOpcua: (body?: OpcuaConfigInput, coils?: { current: string; next: string }) => Promise<OpcuaStatus>;
  setOpcuaCoils: (coils: { current: string; next: string }) => Promise<OpcuaStatus>;
  useSim: () => Promise<OpcuaStatus>;
  getOpcuaValues: () => Promise<OpcuaValues>;
  /** 导出最近 N 分钟的实时计算数据 CSV */
  exportRealtime: (minutes?: number) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

/** 把统一错误文案抛给页面层展示 */
export function errText(e: unknown): string {
  return e instanceof ApiError ? e.message : String(e);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [rt, setRt] = useState<RuntimeState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [role, setRoleState] = useState<Role>(getRole());
  const [user, setUserState] = useState<string>(getUser());
  const [groups, setGroups] = useState<ModelGroup[]>([]);
  const [params, setParams] = useState<SystemParams | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [events, setEvents] = useState<SwitchEvent[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [drift, setDrift] = useState<Drift | null>(null);
  const [dist, setDist] = useState<TransitionDist>({});
  const [traceVer, setTraceVer] = useState(0);
  const traceRef = useRef<TracePoint[]>([]);
  const coilRef = useRef<string | null>(null);
  const gatewayRef = useRef<string | null>(null);

  // ---------- 拉取 ----------
  const refreshState = useCallback(async () => {
    const s = await api<RuntimeState>('/runtime/state');
    setRt(s);
    return s;
  }, []);
  const refreshGroups = useCallback(async () => setGroups(await api<ModelGroup[]>('/groups')), []);
  const refreshParams = useCallback(async () => setParams(await api<SystemParams>('/params')), []);
  const refreshAlerts = useCallback(async () => setAlerts(await api<Alert[]>('/alerts', { query: { limit: 50 } })), []);
  const refreshEvents = useCallback(async () => {
    const r = await api<{ items: SwitchEvent[]; total: number }>('/events', { query: { size: EVENTS_PAGE } });
    setEvents(r.items);
    setEventsTotal(r.total);
  }, []);
  const refreshKpi = useCallback(async (grade?: string) => {
    const [k, d, dd] = await Promise.all([
      api<Kpi>('/kpi', { query: { grade: grade && grade !== '全部' ? grade : undefined } }),
      api<TransitionDist>('/kpi/transition-dist'),
      api<Drift>('/models/drift'),
    ]);
    setKpi(k);
    setDist(d);
    setDrift(dd);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      // 首屏只等监控必需的数据；KPI/漂移统计较重，放后台加载，不阻塞页面渲染
      await Promise.all([refreshState(), refreshGroups(), refreshParams(), refreshAlerts(), refreshEvents()]);
      setLoadError(null);
    } catch (e) {
      setLoadError(errText(e));
      return;
    }
    void refreshKpi().catch(() => undefined);
  }, [refreshState, refreshGroups, refreshParams, refreshAlerts, refreshEvents, refreshKpi]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // 未加载成功时定时重试；加载后定时刷新快照兜底（模型心跳、对时等不走推送）
  useEffect(() => {
    const t = window.setInterval(() => {
      if (rt === null) void loadAll();
      else refreshState().catch(() => undefined);
    }, rt === null ? 3000 : STATE_POLL_MS);
    return () => window.clearInterval(t);
  }, [rt === null, loadAll, refreshState]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- WebSocket ----------
  useEffect(() => {
    const onMsg = (m: WsMessage) => {
      const d = m.data as Record<string, unknown>;
      switch (m.type) {
        case 'runtime.snapshot': {
          const s = m.data as RuntimeState;
          if (coilRef.current !== s.nextCoil.id || (gatewayRef.current !== null && gatewayRef.current !== s.gatewayMode)) {
            coilRef.current = s.nextCoil.id;
            traceRef.current = [];
            setTraceVer((v) => v + 1);
          }
          gatewayRef.current = s.gatewayMode;
          setRt(s);
          break;
        }
        case 'rt.actual': {
          const a = d.actual as RuntimeState['actual'];
          const pos = d.weldPos as number;
          if (a && pos >= POS_START) {
            const tr = traceRef.current;
            if (!tr.length || pos > tr[tr.length - 1].pos) tr.push({ pos, force: a.force, entry: a.entry, exit: a.exit, elong: a.elong, bend: a.bending });
            setTraceVer((v) => v + 1);
          }
          setRt((r) => r && ({
            ...r, weldPos: pos, lineSpeed: d.lineSpeed as number, stage: d.stage as number,
            weldSignal: d.weldSignal as WeldSignal, actual: a, lockedMode: d.lockedMode as RunMode | null,
          }));
          break;
        }
        case 'coil.changed':
          coilRef.current = (d.nextCoil as Coil).id;
          traceRef.current = [];
          setTraceVer((v) => v + 1);
          void refreshState();
          void refreshAlerts();
          break;
        case 'preset.updated':
        case 'runtime.mode':
          void refreshState();
          void refreshAlerts();
          break;
        case 'gateway.changed':
          traceRef.current = [];
          coilRef.current = null;
          gatewayRef.current = null;
          setTraceVer((v) => v + 1);
          void refreshState();
          void refreshAlerts();
          break;
        case 'alert.new':
          void refreshAlerts();
          break;
        case 'event.closed':
          void Promise.all([refreshEvents(), refreshKpi(), refreshGroups(), refreshState(), refreshAlerts()]);
          break;
        default:
          break;
      }
    };
    const close = connectWs(onMsg, setConnected);
    return close;
  }, [refreshState, refreshAlerts, refreshEvents, refreshKpi, refreshGroups]);

  // ---------- 派生 ----------
  const curve = useMemo<CurvePoint[]>(() => (rt?.preset ? mergeTrace(rt.preset.curve, traceRef.current) : []), [rt?.preset, traceVer]); // eslint-disable-line react-hooks/exhaustive-deps

  const groupOf = useCallback((key: string) => groups.find((g) => g.key === key), [groups]);
  const groupInUse = useCallback((key: string) => !!rt && (rt.currentCoil.groupKey === key || rt.nextCoil.groupKey === key), [rt]);

  // ---------- 操作 ----------
  const setRole = useCallback((r: Role) => { setRoleStorage(r); setRoleState(r); }, []);
  const setUser = useCallback((u: string) => { const v = u.trim() || 'demo'; setUserStorage(v); setUserState(v); }, []);

  const fetchInterlock = useCallback(() => api<InterlockResult>('/runtime/interlock'), []);
  const setMode = useCallback(async (m: RunMode, confirm = false) => {
    const r = await api<InterlockResult>('/runtime/mode', { method: 'POST', body: { mode: m, confirm } });
    await refreshState();
    return r;
  }, [refreshState]);
  const adoptAi = useCallback(async () => { await api('/runtime/adopt', { method: 'POST', body: {} }); await refreshState(); }, [refreshState]);
  const revertCurrent = useCallback(async () => { await api('/runtime/revert', { method: 'POST' }); await refreshState(); }, [refreshState]);
  const overrideField = useCallback(async (field: keyof SetPoint, value: number | string) => {
    await api('/runtime/override', { method: 'POST', body: { field, value } });
    await refreshState();
  }, [refreshState]);
  const sim = useCallback(async (what: string, value: boolean | string) => {
    await api(`/runtime/sim/${what}`, { method: 'POST', body: { value } });
    await refreshState();
  }, [refreshState]);
  const setRunning = useCallback((v: boolean) => sim('running', v), [sim]);
  const setModelOnline = useCallback((v: boolean) => sim('model-online', v), [sim]);
  const setWeldSignal = useCallback((s: WeldSignal) => sim('weld-signal', s), [sim]);

  const updateGroup = useCallback(async (key: string, patch: { allowAuto?: boolean; current?: Partial<SetPoint> }, reason: string) => {
    const g = await api<ModelGroup>(`/groups/${encodeURIComponent(key)}`, { method: 'PATCH', body: { ...patch, reason } });
    await Promise.all([refreshGroups(), refreshAlerts()]);
    return g;
  }, [refreshGroups, refreshAlerts]);
  const updateLimit = useCallback(async (key: string, limit: SafetyLimit, reason: string) => {
    const g = await api<ModelGroup>(`/groups/${encodeURIComponent(key)}/limit`, { method: 'PATCH', body: { limit, reason } });
    await Promise.all([refreshGroups(), refreshAlerts()]);
    return g;
  }, [refreshGroups, refreshAlerts]);
  const addGroup = useCallback(async (body: GroupCreate) => {
    const g = await api<ModelGroup>('/groups', { method: 'POST', body });
    await Promise.all([refreshGroups(), refreshAlerts()]);
    return g;
  }, [refreshGroups, refreshAlerts]);
  const removeGroup = useCallback(async (key: string) => {
    await api(`/groups/${encodeURIComponent(key)}`, { method: 'DELETE' });
    await Promise.all([refreshGroups(), refreshAlerts()]);
  }, [refreshGroups, refreshAlerts]);
  const updateParams = useCallback(async (p: SystemParams, reason: string, force = false) => {
    const r = await api<{ params: SystemParams; warnings: string[]; applied: boolean }>('/params', { method: 'PUT', body: { params: p, reason, force } });
    if (r.applied) await Promise.all([refreshParams(), refreshAlerts()]);
    return { applied: r.applied, warnings: r.warnings };
  }, [refreshParams, refreshAlerts]);

  const ackAlert = useCallback(async (id: number) => { await api(`/alerts/${id}/ack`, { method: 'POST' }); await refreshAlerts(); }, [refreshAlerts]);
  const getEvent = useCallback((id: string) => api<SwitchEvent>(`/events/${encodeURIComponent(id)}`), []);
  const tagSample = useCallback(async (id: string, sample: '优选' | '剔除', reason: string) => {
    const e = await api<SwitchEvent>(`/events/${encodeURIComponent(id)}/sample`, { method: 'PATCH', body: { sample, reason } });
    setEvents((list) => list.map((x) => (x.id === id ? { ...x, sample: e.sample, sampleReason: e.sampleReason } : x)));
    return e;
  }, []);
  const tagQuality = useCallback(async (id: string, body: { defect?: boolean; perfOk?: boolean; quality?: '合格' | '降级' | '待检'; reason: string }) => {
    const e = await api<SwitchEvent>(`/events/${encodeURIComponent(id)}/quality`, { method: 'POST', body });
    setEvents((list) => list.map((x) => (x.id === id ? { ...x, ...e } : x)));
    return e;
  }, []);
  const reviewModels = useCallback(async (gs: string[]) => { await api('/models/review', { method: 'POST', body: gs }); await refreshAlerts(); }, [refreshAlerts]);
  const getOpcuaConfig = useCallback(() => api<OpcuaConfig>('/opcua/config'), []);
  const saveOpcuaConfig = useCallback((body: OpcuaConfigInput) =>
    api<OpcuaConfig>('/opcua/config', { method: 'PUT', body }), []);
  const getOpcuaStatus = useCallback(() => api<OpcuaStatus>('/opcua/status'), []);
  const testOpcua = useCallback((body?: OpcuaConfigInput) =>
    api<OpcuaTestResult>('/opcua/test', { method: 'POST', body: body ?? null }), []);
  const applyOpcua = useCallback(async (body?: OpcuaConfigInput, coils?: { current: string; next: string }) => {
    const payload = (body || coils)
      ? { ...(body ? { config: body } : {}), ...(coils ? { currentCoil: coils.current, nextCoil: coils.next } : {}) }
      : undefined;
    const st = await api<OpcuaStatus>('/opcua/apply', { method: 'POST', query: { confirm: true }, body: payload });
    await refreshState();
    return st;
  }, [refreshState]);
  const setOpcuaCoils = useCallback(async (coils: { current: string; next: string }) => {
    const st = await api<OpcuaStatus>('/opcua/coils', { method: 'POST', body: coils });
    await refreshState();
    return st;
  }, [refreshState]);
  const useSim = useCallback(async () => {
    const st = await api<OpcuaStatus>('/opcua/use-sim', { method: 'POST', query: { confirm: true } });
    await refreshState();
    return st;
  }, [refreshState]);
  const getOpcuaValues = useCallback(() => api<OpcuaValues>('/opcua/values'), []);
  const exportRealtime = useCallback(async (minutes = 60) => {
    const res = await fetch(`${API}/export/realtime.csv?minutes=${minutes}`, {
      headers: { 'X-Role': getRole(), 'X-User': encodeURIComponent(getUser()) },
    });
    if (!res.ok) throw new ApiError(res.status, await res.text());
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SPMOpt_实时计算数据_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  const value = useMemo<Store | null>(() => {
    if (!rt || !params) return null;
    return {
      ...rt, connected, role, setRole, user, setUser, curve, groups, params, alerts, events, eventsTotal, kpi, drift, dist, groupOf, groupInUse,
      fetchInterlock, setMode, adoptAi, revertCurrent, overrideField, sim: sim as Store['sim'], setRunning, setModelOnline, setWeldSignal,
      updateGroup, updateLimit, addGroup, removeGroup, updateParams, ackAlert, refreshEvents, refreshKpi, getEvent, tagSample, tagQuality, reviewModels,
      getOpcuaConfig, saveOpcuaConfig, getOpcuaStatus, testOpcua, applyOpcua, setOpcuaCoils, useSim, getOpcuaValues,
      exportRealtime,
    };
  }, [rt, connected, role, setRole, user, setUser, curve, groups, params, alerts, events, eventsTotal, kpi, drift, dist, groupOf, groupInUse, fetchInterlock,
    setMode, adoptAi, revertCurrent, overrideField, sim, setRunning, setModelOnline, setWeldSignal, updateGroup, updateLimit, addGroup, removeGroup,
    updateParams, ackAlert, refreshEvents, refreshKpi, getEvent, tagSample, tagQuality, reviewModels,
    getOpcuaConfig, saveOpcuaConfig, getOpcuaStatus, testOpcua, applyOpcua, setOpcuaCoils, useSim, getOpcuaValues,
    exportRealtime]);

  if (!value) {
    return (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, color: '#9ca3af' }}>
        <Spin size="large" />
        <div>{loadError ? `连接后端失败：${loadError}` : '正在连接后端…'}</div>
        {loadError && <Button onClick={() => void loadAll()}>重试</Button>}
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
