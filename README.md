# SPMOpt_Front

SPM 平整机轧制力预设定优化系统前端。界面依据《SPM轧制力预设定优化系统_UI界面设计_V1.0.md》实现，业务逻辑依据《平整机架轧制力预测设定优化研究方案 V2.0》。

数据全部来自后端 `spmopt-backend`（REST + WebSocket），前端不再保留模拟数据。焊缝推进、预设计算、限幅、自动回退、事件归档都在后端完成，前端只负责展示与操作。

## 运行

先启动后端（见 `spmopt-backend/README.md`，默认 http://localhost:8000），再：

```bash
npm install
npm run dev      # http://localhost:5190，/api 与 /ws 代理到后端
npm run build    # 输出到 dist/
```

需要 Node 18 及以上版本。后端地址不是 localhost:8000 时，开发期用环境变量 `SPMOPT_BACKEND=http://host:port npm run dev`；生产构建把 `VITE_API_BASE` 设为后端地址（见 `.env.example`）。

## 技术栈

React 18、TypeScript、Vite 5、Ant Design 5（暗色主题）、ECharts 5、React Router（Hash 路由）。

## 页面

| 路由 | 页面 | 内容 |
|---|---|---|
| `#/monitor` | 切换监控与设定 | 卷信息与焊缝位置；设定融合表（当前设定 / AI 设定 / 偏差 / 限幅后下发值 / 实测 / 状态）；四段式切换曲线；提示栏；演示控制 |
| `#/settings` | 设定参数表 | 分组设定对照表（当前 vs AI）、允许自动开关、安全限幅表、系统参数 |
| `#/history` | 运行记录与模型监控 | 指标卡片、过渡段箱线图、模型漂移、切换事件记录与详情回放、优选/剔除样本标记 |

手动/自动切换按钮在顶部导航栏，三个页面都能使用。顶栏还有推送连接状态、模型心跳、对时状态和开发期角色选择。

## 与后端的对接方式

- 启动时拉取运行快照、分组表、系统参数、提示、事件、KPI、漂移；之后每 5 s 刷新一次快照兜底。
- WebSocket `/ws` 推送：`runtime.snapshot`（连接即推全量）、`rt.actual`（每个采样周期的焊缝位置与实测）、`runtime.mode`、`preset.updated`、`coil.changed`、`alert.new`、`event.closed`。收到后者几类时按需重新拉取对应数据。
- 四段式曲线的当前/AI 线由后端 `PresetResult.curve` 下发；实测线由前端把 `rt.actual` 轨迹按位置插值到曲线采样点上得到，换卷时清空。
- 所有操作（切换模式、采纳、人工修改、分组与参数编辑、报警确认、样本标记、演示开关）都是后端接口调用，失败时用 message 提示后端返回的原因。
- 开发期鉴权：请求头 `X-Role` / `X-User`，由顶栏角色选择决定，保存在 localStorage。默认模型管理员，便于演示全部功能；生产环境由统一认证替换。

## 演示说明

- 后端仿真网关默认 5 倍速推进焊缝，每过一次焊缝自动换卷并归档一条切换事件。
- 主页面底部有演示控制，可以暂停或继续、模拟模型离线、焊缝信号丢失，用来查看自动回退效果（需要模型管理员角色）。
- 切到自动需要通过后端联锁检查，条件以弹窗列出。
- 下一卷是 AHSS980 时，适用状态为机理估算，自动模式会回退为手动。

## 目录

```
src/
  types.ts              数据类型，与后端 app/schemas.py 一致
  api/client.ts         REST 客户端（基地址、角色头、错误文案）
  api/ws.ts             WebSocket 客户端（自动重连、心跳）
  lib/curve.ts          阶段边界计算、实测轨迹插值
  lib/defaults.ts       系统参数默认值、角色名称
  store/AppStore.tsx    全局状态：从后端拉取 + 推送更新，暴露操作方法
  components/           ModeSwitch（手动/自动）、SwitchCurve（曲线图）、AddGradeModal、SystemParamsPanel
  pages/                MonitorPage / SettingsPage / HistoryPage
```
