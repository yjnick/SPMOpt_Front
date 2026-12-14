import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Input, Select, Tooltip } from 'antd';
import { useStore } from './store/AppStore';
import { ROLE_LABEL } from './lib/defaults';
import type { Role } from './types';
import ModeSwitch from './components/ModeSwitch';
import MonitorPage from './pages/MonitorPage';
import SettingsPage from './pages/SettingsPage';
import HistoryPage from './pages/HistoryPage';
import LogsPage from './pages/LogsPage';
import tagalLogo from './assets/tagal-logo.png';

export default function App() {
  const { mode, modelOnline, modelVersion, clockOk, connected, role, setRole, user, setUser,
    gatewayMode, gatewayConnected, gatewayWriteReady } = useStore();
  const gatewayText = gatewayMode === 'sim'
    ? '仿真'
    : gatewayConnected ? (gatewayWriteReady ? '现场·可写' : '现场·只读') : '现场断开';
  const gatewayDot = gatewayMode === 'sim' ? 'warn' : gatewayConnected ? (gatewayWriteReady ? 'ok' : 'warn') : 'err';
  return (
    <div className={`app ${mode === 'auto' ? 'auto-mode' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <span className="logo-badge"><img src={tagalLogo} alt="TAGAL" /></span>
          <div className="title">SPM 轧制力预设定优化</div>
        </div>
        <nav className="nav">
          <NavLink to="/monitor">切换监控</NavLink>
          <NavLink to="/settings">设定参数表</NavLink>
          <NavLink to="/history">运行记录</NavLink>
          <NavLink to="/logs">系统日志</NavLink>
        </nav>
        <div className="status">
          <Tooltip title={gatewayMode === 'sim'
            ? '仿真网关：焊缝与实测由后端仿真生成，不连 PLC'
            : (gatewayConnected
              ? (gatewayWriteReady ? '现场 OPC UA：测量与写入点位齐全，可自动下发' : '现场 OPC UA：只读监测，缺写入点位，自动模式被禁止')
              : '现场 OPC UA 连接断开')}>
            <span><span className={`dot ${gatewayDot}`} />网关{gatewayText}</span>
          </Tooltip>
          <Tooltip title="与后端的实时推送连接">
            <span><span className={`dot ${connected ? 'ok' : 'err'}`} />推送{connected ? '已连接' : '断开'}</span>
          </Tooltip>
          <Tooltip title="预设计算服务心跳">
            <span><span className={`dot ${modelOnline ? 'ok' : 'err'}`} />模型{modelOnline ? '在线' : '离线'} {modelVersion}</span>
          </Tooltip>
          <Tooltip title="L2 / PDA 时间戳偏差监控">
            <span><span className={`dot ${clockOk ? 'ok' : 'warn'}`} />对时{clockOk ? '正常' : '偏差超限'}</span>
          </Tooltip>
          <Tooltip title="开发期身份（X-Role / X-User 请求头），生产环境由统一认证提供">
            <Select<Role> size="small" value={role} onChange={setRole} style={{ width: 110 }}
              options={(Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
          </Tooltip>
          <Tooltip title="操作人（写入审计与留痕）">
            <Input size="small" defaultValue={user} style={{ width: 100 }} onBlur={(e) => setUser(e.target.value)}
              onPressEnter={(e) => setUser((e.target as HTMLInputElement).value)} />
          </Tooltip>
          <span>运行模式：</span>
          <ModeSwitch />
        </div>
      </header>
      <Routes>
        <Route path="/monitor" element={<MonitorPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route path="*" element={<Navigate to="/monitor" replace />} />
      </Routes>
    </div>
  );
}
