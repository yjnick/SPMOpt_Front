// 数据类型。与后端 spmopt-backend/app/schemas.py 一一对应（camelCase）。
export type RunMode = 'manual' | 'auto';

/** 模型适用状态（方案 3.1 节兜底顺序） */
export type Applicability = 'normal' | 'similar' | 'mechanism' | 'fallback';

export type RampMode = '斜坡' | '阶跃+斜坡';

export type WeldSignal = 'detector' | 'tracking' | 'lost';

export type Role = 'operator' | 'engineer' | 'process_lead' | 'model_admin';

/** 一套设定：稳态值 + 四段式切换过程参数 */
export interface SetPoint {
  force: number; // 轧制力 kN
  entryTension: number; // 入口张力 kN
  exitTension: number; // 出口张力 kN
  bending: number; // 弯辊力 kN
  liftDist: number | null; // 预抬触发距离 m（原方式无预抬为 null）
  liftAmp: number | null; // 张力预抬幅度 kN
  lowForce: number; // 过焊缝低压值 kN
  holdTime: number; // 低压保持时长 s
  rampMode: RampMode;
  rampRate: number; // 回升斜率 kN/s
  loopThreshold: number | null; // 闭环切入阈值 %（±）
}

export interface SystemParams {
  shadowThreshold: number; // 自动模式影子次数门槛
  mechanismDevThreshold: number; // 已停用，保留字段兼容旧配置
  aiDevWarn: number; // AI 与当前设定偏差提示阈值 %
  calcTimeout: number; // 预设计算超时 s
  allowAutoOnMechanism: boolean; // 已停用，保留字段兼容旧配置
  stableLen: number; // 延伸率稳定判据：连续长度 m
  stableTol: number; // 延伸率稳定判据：允许偏差 ±%
}

export interface SafetyLimit {
  forceMin: number;
  forceMax: number;
  tensionMax: number;
  forceRateMax: number; // kN/s
  tensionRateMax: number; // kN/s
}

/** 模型分组：钢种 × 厚度区间 */
export interface ModelGroup {
  key: string;
  grade: string;
  thick: string;
  current: SetPoint;
  ai: SetPoint;
  limit: SafetyLimit;
  shadowCount: number;
  maeImprove: number | null; // %，负数为降低
  applicability: Applicability;
  borrowFrom?: string | null;
  allowAuto: boolean;
  confidence: number;
  lgbmForce: number;
  mlrForce: number;
}

/** 新增分组提交体（POST /groups），AI 值由后端换算 */
export interface GroupCreate {
  grade: string;
  thickMin: number;
  thickMax: number;
  current: SetPoint;
  limit: SafetyLimit;
  source: 'similar' | 'mechanism';
  borrowKey?: string;
}

export interface Coil {
  id: string;
  grade: string;
  thick: number;
  width: number;
  targetElong: number; // %
  groupKey: string;
  extra?: Record<string, unknown>;
}

export interface CurvePoint {
  pos: number; // 焊缝相对 SPM 位置 m
  curForce: number;
  aiForce: number;
  curEntry: number;
  aiEntry: number;
  curExit: number;
  aiExit: number;
  curBend: number;
  aiBend: number;
  actForce: number | null;
  actEntry: number | null;
  actExit: number | null;
  actElong: number | null;
  actBend: number | null;
}

export interface LimitHit {
  field: keyof SetPoint;
  from: number;
  to: number;
  reason: string;
}

export interface Explain {
  lgbmForce: number;
  mlrForce: number;
  topFeatures: Record<string, unknown>[];
  forceInterval?: number[]; // 轧制力 10%–90% 预测区间 kN
}

/** 预设计算结果（下一卷） */
export interface PresetResult {
  coilId: string;
  groupKey: string;
  applicability: Applicability;
  borrowFrom: string | null;
  confidence: number;
  current: SetPoint;
  ai: SetPoint;
  limited: SetPoint;
  limitHits: LimitHit[];
  explain: Explain;
  curve: CurvePoint[];
  modelVersion: string;
  calcMs: number;
  computedAt: string;
}

export interface Actual {
  force: number;
  entry: number;
  exit: number;
  bending: number;
  elong: number;
  ts: string;
}

/** 运行快照（GET /runtime/state，WS runtime.snapshot） */
export interface RuntimeState {
  mode: RunMode;
  lockedMode: RunMode | null;
  modelOnline: boolean;
  modelVersion: string;
  clockOk: boolean;
  weldSignal: WeldSignal;
  weldPos: number;
  lineSpeed: number; // m/min
  stage: number;
  currentCoil: Coil;
  nextCoil: Coil;
  preset: PresetResult | null;
  exec: SetPoint | null; // 限幅后 + 人工修改后的下发值
  aiAdopted: boolean;
  manualOverride: Partial<SetPoint>;
  actual: Actual | null;
  baselineCC?: { entryTension: number | null; exitTension: number | null } | null;
  pdiElong?: number | null;
  calcMs: number;
  running: boolean;
  gatewayMode: 'sim' | 'opcua';
  gatewayConnected: boolean;
  gatewayWriteReady: boolean;
}

export interface InterlockItem {
  ok: boolean;
  text: string;
}

export interface InterlockResult {
  allOk: boolean;
  inProgress: boolean;
  items: InterlockItem[];
}

export type AlertLevel = 'info' | 'warn' | 'error';

export interface Alert {
  id: number;
  time: string;
  level: AlertLevel;
  text: string;
  acked: boolean;
}

export type EventMode = '自动' | '影子' | '人工确认';

export interface SwitchEvent {
  id: string;
  time: string;
  prevCoil: string;
  nextCoil: string;
  change: string;
  grade: string;
  groupKey?: string | null;
  mode: EventMode;
  curForce: number;
  aiForce: number;
  actForce: number;
  transition: number; // 过渡段 m
  overLen: number; // 超差段 m
  timeToTarget?: number | null; // 延伸率达标时间 s
  limitHits: number;
  manualEdit: boolean;
  quality: '合格' | '降级' | '待检';
  defect?: boolean | null; // 浪形/表面缺陷
  perfOk?: boolean | null; // 成品性能合格
  modelVersion: string;
  sample?: '优选' | '剔除' | null;
  sampleReason?: string | null;
  // 详情（GET /events/{id}）
  curve?: CurvePoint[] | null;
  features?: Record<string, unknown> | null;
  limitDetail?: LimitHit[] | null;
  manualDetail?: Partial<SetPoint> | null;
}

export interface Kpi {
  total: number;
  shadow: number;
  ai: number;
  transitionMean: number;
  transitionMedian: number;
  transitionP90: number;
  baselineTransition: number;
  forceMae: number;
  baselineForceMae: number;
  adoptRate: number;
  onlineRate: number;
  misfires: number;
}

export interface Drift {
  weeks: string[];
  threshold: number;
  series: { name: string; data: number[] }[];
  overThreshold: string[];
}

/** 箱线图：按钢种的五数概括（可能为空数组） */
export type TransitionDist = Record<string, { base: number[]; ai: number[] }>;


export interface OpcuaTag {
  label?: string | null;
  direction?: 'Input' | 'Output' | null;
  tag?: string | null;
  tags?: string[] | null;
  unit_scale?: number;
}

export interface OpcuaConfig {
  endpoint: string;
  nodePrefix: string;
  username?: string | null;
  passwordSet: boolean;
  tickMs: number;
  clockSkewMaxMs: number;
  tags: Record<string, OpcuaTag>;
}

export interface OpcuaConfigInput {
  endpoint: string;
  nodePrefix: string;
  username?: string | null;
  password?: string | null;
  tickMs: number;
  clockSkewMaxMs: number;
  tags: Record<string, OpcuaTag>;
}

export interface OpcuaTestItem {
  key: string;
  ok: boolean;
  text: string;
  value?: unknown;
}

export interface OpcuaTestResult {
  ok: boolean;
  error?: string | null;
  items: OpcuaTestItem[];
}

export interface OpcuaStatus {
  mode: 'sim' | 'opcua';
  connected: boolean;
  endpoint?: string | null;
  facility: string;
  tagCount: number;
  writeReady: boolean;
  writeMissing: string[];
  currentCoil?: string | null;
  nextCoil?: string | null;
  monitorOnly: boolean;
  tip?: string | null;
}


export interface OpcuaValues {
  mode: 'sim' | 'opcua';
  values: Record<string, unknown>;
}

export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';

export interface LogEntry {
  ts: string;
  level: LogLevel;
  logger: string;
  message: string;
}
