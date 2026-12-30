# PitWall · F1 工程师台

本地运行的 **F1 23 车队工程师工作台**：根据赛车性能、车手驾驶习惯、赛道特性和天气，生成并解释调教；规划练习/排位/正赛；在比赛中接入 UDP 遥测，随圈速、轮胎、燃油、天气和安全车变化实时重规划。

> 非官方粉丝工具，与 EA、Codemasters、Formula 1 无关联。不包含官方 logo/图片。模型输出是工程估算，不是游戏物理引擎的精确复现。

![PitWall 总览](docs/screenshots/overview.png)

|调教工作台|比赛计划|实时工程师|
|-|-|-|
|![调教](docs/screenshots/setup.png)|![计划](docs/screenshots/plan.png)|![实时](docs/screenshots/live.png)|

## 功能

### 1. 调教工作台

* 20 项 F1 23 调教参数：翼片、差速器、倾角/束角、悬挂、防倾杆、车高、刹车、四轮胎压。
* 输入：赛道、车队/车辆性能（动力、下压力、阻力、机械抓地、制动、保胎、平衡倾向均可调）、车手画像、干湿/温度/燃油、session 类型、目标（单圈/正赛/平衡/湿地/保胎）。
* 输出：推荐值、相对当前调教的预测收益、性能雷达、平衡仪表、关键改动、敏感度、置信度与风险。
* 参数锁定：锁定后优化器不会修改。
* 症状诊断：低速推头、高速推头、入弯甩尾、出弯甩尾、刹车锁死、路肩弹跳、直道慢、轮胎过热、高速不稳。
* 测试记录：保存圈速、天气、反馈，用于提高后续建议的置信度。

### 2. 比赛计划

* 周末流程：练习赛 run plan、排位赛 run plan。
* 正赛：起步轮胎、燃油、进站窗口、1/2/3 停、必须两种配方、冲刺赛。
* 动态规划搜索 + 蒙特卡洛 400 次评估，输出 Top 3 方案。
* 每套方案包含 stint 表、目标圈速、轮胎磨损、燃油余量、风险、天气/安全车预案。
* 导出 JSON，可打印。

### 3. 实时工程师

* 数据源：F1 23 UDP、演示回放、手动状态。
* 面板：速度/挡位/油门/刹车、圈速/分段、位置/差距、轮胎磨损/温度/胎压、燃油/ERS、天气/安全车、损伤。
* 每圈自动重规划；可手动“立即重规划”。
* 告警与机会：轮胎悬崖、降雨换胎、燃油不足、SC 进站窗口、undercut/overcut、损伤。
* 接受/忽略建议，保留决策日志与计划版本。
* 演示模式：无需游戏，约 2–3 分钟跑完一场加速比赛（含降雨与安全车）。

### 4. 数据与设置

* 23 条 F1 23 赛道、10 支车队、干/湿社区基准调教。
* 项目本地保存（`localStorage`），支持 JSON 导入/导出。
* 游戏通道信息、UDP 设置说明、数据来源与免责声明。
* 未来游戏版本通过 profile + parser adapter 扩展。

## 快速开始

### 环境

* Windows 10/11
* Node.js **22+**（仅源码运行/构建需要；便携包已内置，开发验证使用 24.22.1）
* Chrome / Edge 等现代浏览器
* 无第三方 npm 依赖，无需构建

### 启动

**普通用户**：从 [Releases](https://github.com/leopard1a1/pitwall-f1-engineer/releases) 下载 `PitWall-1.1.2-portable.zip`，解压后双击 `PitWall.exe` 即可。便携包已内置 Node.js 运行时，不需要另装 Node。启动后不会出现黑色控制台，程序在后台运行并在系统托盘显示 PitWall 图标：

- 双击托盘图标或右键“打开 PitWall”：打开 `http://127.0.0.1:8710`。
- 右键“打开日志”：查看 Node 输出（`%LOCALAPPDATA%\PitWall\logs\pitwall.log`）。
- 右键“重启服务”：重启由启动器管理的 Node 服务。
- 右键“退出并停止服务”：停止服务并退出启动器。

如果 PitWall 是从受限会话、文件卡片或代理终端启动的，进程会处在 Windows 的**低完整性（受限）模式**：此时 `Shell_NotifyIcon` 会被系统拒绝（没有托盘图标），把网址交给已提权的 Edge 也会弹出权限提示。启动器会自动显示 **“PitWall 控制台”** 并在窗口中标注“受限模式”，按钮与托盘菜单相同；关闭该窗口会停止服务。

**正确的启动方式**：在 Windows 资源管理器中双击 `PitWall.exe`（或桌面快捷方式）。正常启动时，新实例会自动结束并接管遗留的受限实例，随后显示托盘图标并自动打开浏览器。请不要从受限终端、文件卡片或聊天窗口直接启动 `PitWall.exe`。

Windows 11 默认可能把新出现的托盘图标放进任务栏的 **`^`（隐藏的图标）** 里；看不到时先点开 `^`，再把 PitWall 图标拖到常显区域。

启动器会优先使用同目录 `runtime\node.exe`，其次查找系统 Node.js 22+。如果 8710 被其他程序占用，会给出提示，不会自动换端口（避免浏览器项目数据因 origin 变化而“消失”）。

**从源码运行**（需要 Node.js 22+）：

```bat
node server/index.js --open
```

或双击 `start.cmd`，浏览器打开 `http://127.0.0.1:8710`。

**便携版**：运行 `tools\build-portable.cmd` 会在 `dist\PitWall\` 生成便携目录，并打包为 `dist\PitWall-<版本>-portable.zip`，包含 Node 运行时（`runtime\node.exe`）、更新后的 README、截图和快捷方式脚本。便携版 `data/` 可直接编辑。

### 快捷启动与图标

![PitWall 图标](docs/screenshots/icon.png)

- 运行源码目录中的 **`创建快捷方式.cmd`** 会创建桌面 `PitWall.lnk`，并更新项目根 `F1Engineer.lnk`。默认优先指向项目根 `PitWall.exe`，没有 EXE 时回退到 `start.cmd`。便携包也附带该脚本。
- 如需让快捷方式指向其他位置（例如自己放置的便携版或安装副本），可以传入 `-Target`：

  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\make-shortcut.ps1 -UpdateRoot -Target "X:\path\to\PitWall.exe"
  ```

- 图标资源在 `web/assets/`：`pitwall.ico`（16–256）与 `pitwall-*.png`；浏览器标签页也使用同一图标。
- 如果资源管理器仍显示旧图标，按 `F5` 刷新；仍未更新时重新登录 Windows。

### 构建 EXE / 便携包

需要 Windows 自带的 .NET Framework 4.8 和 `csc.exe`（无需安装 .NET SDK，也无需 npm）：

```bat
tools\build-launcher.cmd
tools\build-portable.cmd
```

- `tools\build-launcher.cmd` 生成根目录 `PitWall.exe`，嵌入 `web\assets\pitwall.ico`。
- `tools\build-portable.cmd` 生成 `dist\PitWall\` 和 `dist\PitWall-<版本>-portable.zip`，包含 `runtime\node.exe` 和 Node 许可证。
- 启动器构建后可用 `PitWall.exe --smoke-test` 验证服务启动（退出码 0 表示 `/api/health` 成功）。

如果 8710 被占用，开发模式手动启动时可以换端口：

```bat
node server/index.js --port 8711 --open
```

### 测试

```bat
npm.cmd test
```

或：

```bat
node --test --test-isolation=none "tests/*.test.js"
```

> `--test-isolation=none` 让测试在单进程内运行，避免受限环境中的子进程权限问题。

### UI 冒烟 / 截图

需要能启动 Chrome。受限沙箱里 Chrome 可能需要更高权限：

```bat
node tools/ui-smoke.mjs
node tools/ui-flow.mjs
```

截图输出到 `tmp/ui/`。

## F1 23 UDP 设置

1. 进入 F1 23 → 设置 → UDP 遥测。
2. 打开 UDP 遥测。
3. IP：`127.0.0.1`
4. 端口：`20777`
5. UDP 格式：`2023`
6. 发送频率：20–60 Hz。
7. 广播模式：关闭。

然后打开 PitWall 的“实时”页，点击 **F1 23 UDP**。若提示端口被占用，关闭占用 20777 的程序，或在游戏/服务端改端口。

游戏发送的核心包：Session、Lap Data、Event、Participants、Car Setups、Car Telemetry、Car Status、Car Damage、Session History、Tyre Sets。解析器只取玩家车，截断/未知格式包会被忽略并记录。

> 开发环境未安装 F1 23，实时链路用官方规范构造的合成包、回放和演示模式验证；请在你的游戏内做最终联调。

## 模型说明

### 调教

把参数归一化后映射为性能向量（低速/中速/高速、直道、制动、牵引、稳定、路肩、保胎、响应、平衡），再按赛道需求、车辆属性、车手画像和天气加权。优化目标：

```
预测圈速损失 + 轮胎风险 + 失稳风险 + 车手匹配偏差 + 偏离社区基准的惩罚
```

搜索从当前调教/湿地基准出发，最多 6–9 项改动，避免“一次改 15 项”的不可验证建议；湿地有车高、悬挂、差速器、刹车偏置的硬约束。

### 策略

```
圈速 = 赛道基准 + 燃油效应 + 轮胎（配方 + 年龄 + 悬崖） + 推进 + 天气 + 车辆/车手偏移
进站损失 = 赛道进站损失 + 随机停站时间；安全车下折减
```

用动态规划按圈/配方搜索合法 stint，再用蒙特卡洛采样轮胎退化、停站时间、SC 时机，输出分位数和悬崖/燃油风险。赛中重规划从当前圈、轮胎年龄/磨损、燃油、天气、SC 状态出发，比较“执行原计划/立即进站/1–3 圈后进站/换雨胎”等动作的剩余时间与风险。

### 数据

* 调教参数范围与 23 站干/湿社区基准来自 [F1Laps F1 23 Setups](https://www.f1laps.com/f1-23/setups/)（采集日期见 `data/baselines.json`）。
* UDP 包结构参考 EA/Codemasters F1 23 官方规范及 [MacManley f1-23-udp](https://github.com/MacManley/f1-23-udp) 的开源整理，并用合成包测试。
* 赛道长度/圈数/弯角为公开事实；赛道需求、进站损失、SC/降雨概率为工程近似值，可编辑。
* 车队性能为 2023 赛季画像，0–100 工程估算，不是官方数据。
* 所有数据都在 `data/*.json`，可直接修改或导入项目。

## 未来游戏通道

当前只启用 F1 23（UDP 2023）。为后续 F1 24/25/26 预留了两层扩展：

1. **参数模板**：在 `data/game-profiles.json` 增加 profile（`id`、`udpFormat`、`ranges`、`status`）。UI 会自动显示；调教引擎按 range 工作。
2. **协议适配器**：在 `server/telemetry/parser.js` 通过 `registerFormat(format, adapter)` 注册新格式，或拆分 `formats/2024.js`。`parsePacket(buffer)` 的返回契约保持 `{header, packet, data}`，状态聚合、SSE、浏览器无需修改。
3. 新增该版本的赛道/基准/车辆数据后，把 profile 的 `status` 改为 `active`。

`data/game-profiles.json` 中已放入 F1 24/25 的 **preview** 参数模板，但实时遥测与基准数据尚未启用；切换后会明确提示。

## 目录

```text
f1-engineer/
├─ start.cmd                # 开发/排障备用入口
├─ 创建快捷方式.cmd          # 创建/更新桌面快捷方式
├─ launcher/                # C# 启动器源码、manifest、Node 许可证
├─ package.json
├─ README.md
├─ docs/screenshots/        # README 截图
├─ server/
│  ├─ index.js              # CLI 启动
│  ├─ app.js                # HTTP/API/静态服务工厂
│  ├─ static.js             # 静态文件 + 路径穿越防护
│  ├─ sse.js                # SSE 客户端管理
│  └─ telemetry/
│     ├─ parser.js          # F1 23 2023 格式解析 + registerFormat
│     ├─ state.js           # 包聚合/玩家状态
│     ├─ udp.js             # dgram 监听
│     ├─ demo.js            # 加速演示比赛
│     └─ service.js         # 模式切换/节流/状态
├─ shared/
│  ├─ constants.js / math.js
│  ├─ setup/                # 参数、模型、优化器、诊断、解释
│  └─ strategy/             # 轮胎、规划、模拟、重规划、周末流程
├─ web/
│  ├─ index.html
│  ├─ assets/               # PitWall 图标（ico/png）
│  ├─ css/
│  └─ js/                   # 原生 ES Modules，无构建
├─ data/                    # 赛道/车辆/轮胎/模板/基准
├─ tests/                   # node:test
└─ tools/                   # 数据采集、UI 冒烟、图标/快捷方式生成
```

构建产物不纳入版本控制：根目录 `PitWall.exe`、`dist/`（便携目录与压缩包）、`*.lnk` 快捷方式，以及仅保留在本机的 `backup/` 历史备份。

## 性能

* 调教优化通常 2–15ms（本机）。
* 比赛计划 + 400 次蒙特卡洛通常 20–140ms。
* 遥测以 60Hz 接收、10Hz 推送浏览器；SSE 自动重连。
* 无第三方运行时依赖，首屏本地加载。

## 已知限制

* 模型是启发式，不保证游戏内圈速；请用练习赛验证。
* 实时链路只覆盖玩家车；不解析完整 22 车状态用于策略。
* F1 23 的 UDP 格式为 2023；F1 24/25 适配器尚未启用。
* 赛道需求/进站损失/天气概率是工程近似值。
* 没有 3D 赛道地图、云端同步、移动端或 Electron 安装包。
* EXE 启动器基于 Windows 自带的 .NET Framework 4.8 WinForms，只支持 Windows 10/11；未做代码签名，首次运行可能出现 SmartScreen 提示。
* 当前 EXE 方案是“启动器 + 便携文件夹”，不是单文件自包含 EXE；便携包已内置 Node 运行时。
* HTTP 端口固定 8710；如果被占用，启动器会提示而不会自动改端口（避免浏览器项目数据因 origin 变化丢失）。
* 非官方工具，不含官方素材。

## 许可与声明

本项目用于个人学习与模拟赛车辅助。F1、FORMULA 1、GRAND PRIX 及相关商标归 Formula One Licensing B.V. 所有；F1 游戏相关商标归其所有者。PitWall 与 EA/Codemasters 无关联，不包含官方 logo/图片。

本仓库未附带开源许可证，默认保留所有权利；第三方数据与商标归各自所有者。
