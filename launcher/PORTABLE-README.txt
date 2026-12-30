PitWall · F1 工程师台 便携版

1. 双击 PitWall.exe 即可启动。
2. 启动后会自动打开默认浏览器：
   http://127.0.0.1:8710
3. 程序不会显示黑色控制台；右下角托盘有 PitWall 图标。
   请从 Windows 桌面双击 PitWall.exe / 快捷方式启动；
   从对话、代理或文件卡片启动会进入受限模式，无法显示托盘图标。
   右键托盘图标：
   - 打开 PitWall
   - 打开日志
   - 重启服务
   - 退出并停止服务
4. 本包已内置 Node.js（runtime\node.exe），不需要另装 Node。
5. data 文件夹是赛道/车辆/调教基准数据，可直接编辑；修改后重启服务。
6. 如果浏览器没有自动打开，请手动访问上面的地址，或右键托盘“打开 PitWall”。
7. 如果提示 8710 端口被占用，请关闭占用该端口的程序后重试。
8. 日志在 %LOCALAPPDATA%\PitWall\logs\pitwall.log。
9. 本工具与 EA、Codemasters、Formula 1 无关联；模型输出为工程估算，不是游戏物理引擎的精确复现。
10. Node.js 运行时许可证见 runtime\LICENSE。
