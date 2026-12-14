// REST 客户端。开发期通过 vite 代理访问 /api 与 /ws；生产用 VITE_API_BASE 指向后端。
import type { Role } from '../types';

const BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');
export const API = `${BASE}/api/v1`;

export function wsUrl(): string {
  if (BASE) return BASE.replace(/^http/, 'ws') + '/ws';
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws`;
}

/** 日志实时推送 WebSocket；浏览器不能带自定义请求头，角色放 query。 */
export function logWsUrl(role: string): string {
  const q = `?role=${encodeURIComponent(role)}`;
  if (BASE) return BASE.replace(/^http/, 'ws') + `/ws/logs${q}`;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws/logs${q}`;
}

const ROLE_KEY = 'spmopt.role';
const USER_KEY = 'spmopt.user';

export function getRole(): Role {
  return (localStorage.getItem(ROLE_KEY) as Role | null) ?? 'model_admin';
}
export function setRoleStorage(r: Role) {
  localStorage.setItem(ROLE_KEY, r);
}
export function getUser(): string {
  return localStorage.getItem(USER_KEY) ?? 'demo';
}
export function setUserStorage(u: string) {
  localStorage.setItem(USER_KEY, u);
}

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(status: number, detail: unknown) {
    super(describe(status, detail));
    this.status = status;
    this.detail = detail;
  }
}

function describe(status: number, detail: unknown): string {
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') {
    const d = detail as Record<string, unknown>;
    if (typeof d.detail === 'string') return d.detail;
    if (Array.isArray(d.detail)) return d.detail.map((x: { msg?: string; loc?: unknown[] }) => `${(x.loc ?? []).slice(-1)[0] ?? ''}: ${x.msg ?? ''}`).join('；');
    if (d.detail && typeof d.detail === 'object' && 'items' in (d.detail as object)) return '联锁条件未满足';
  }
  return status === 0 ? '无法连接后端' : `请求失败（HTTP ${status}）`;
}

interface Init {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
}

export async function api<T>(path: string, init: Init = {}): Promise<T> {
  const qs = init.query
    ? '?' + Object.entries(init.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
    : '';
  let res: Response;
  try {
    res = await fetch(`${API}${path}${qs}`, {
      method: init.method ?? 'GET',
      // 请求头只能是 ISO-8859-1；操作人可能是中文，统一做 UTF-8 百分号编码，后端解码
      headers: { 'Content-Type': 'application/json', 'X-Role': getRole(), 'X-User': encodeURIComponent(getUser()) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (e) {
    throw new ApiError(0, String(e));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}
