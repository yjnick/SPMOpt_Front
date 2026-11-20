// WebSocket 客户端：自动重连 + 心跳。消息格式 {type, ts, data}，与后端 app/ws/broadcaster.py 一致。
import { wsUrl } from './client';

export interface WsMessage<T = unknown> {
  type: string;
  ts: string;
  data: T;
}

export function connectWs(onMessage: (m: WsMessage) => void, onStatus: (connected: boolean) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer: number | undefined;
  let ping: number | undefined;

  const open = () => {
    if (closed) return;
    ws = new WebSocket(wsUrl());
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
      ping = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('ping'), 15000);
    };
    ws.onmessage = (ev) => {
      try {
        onMessage(JSON.parse(ev.data) as WsMessage);
      } catch {
        /* 忽略非 JSON 帧 */
      }
    };
    ws.onclose = () => {
      onStatus(false);
      window.clearInterval(ping);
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
    window.clearInterval(ping);
    ws?.close();
  };
}
