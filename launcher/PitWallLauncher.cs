using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace PitWallLauncher
{
    internal static class NativeMethods
    {
        private const uint ProcessQueryLimitedInformation = 0x1000;
        private const uint TokenQuery = 0x0008;
        private const int TokenIntegrityLevel = 25;

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr processHandle, uint desiredAccess, out IntPtr tokenHandle);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool GetTokenInformation(IntPtr tokenHandle, int tokenInformationClass, IntPtr tokenInformation, int tokenInformationLength, out int returnLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint desiredAccess, bool inheritHandle, int processId);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);

        public static int GetCurrentIntegrityRid()
        {
            return ReadIntegrity(GetCurrentProcess());
        }

        public static int GetIntegrityRid(int processId)
        {
            IntPtr process = OpenProcess(ProcessQueryLimitedInformation, false, processId);
            if (process == IntPtr.Zero) return -1;
            try
            {
                return ReadIntegrity(process);
            }
            finally
            {
                CloseHandle(process);
            }
        }

        private static int ReadIntegrity(IntPtr process)
        {
            IntPtr token = IntPtr.Zero;
            IntPtr buffer = IntPtr.Zero;
            try
            {
                if (!OpenProcessToken(process, TokenQuery, out token)) return -1;
                int length = 0;
                GetTokenInformation(token, TokenIntegrityLevel, IntPtr.Zero, 0, out length);
                if (length <= 0) return -1;
                buffer = Marshal.AllocHGlobal(length);
                if (!GetTokenInformation(token, TokenIntegrityLevel, buffer, length, out length)) return -1;
                IntPtr sid = Marshal.ReadIntPtr(buffer);
                if (sid == IntPtr.Zero) return -1;
                byte count = Marshal.ReadByte(sid, 1);
                if (count < 1) return -1;
                return Marshal.ReadInt32(sid, 8 + (count - 1) * 4);
            }
            catch
            {
                return -1;
            }
            finally
            {
                if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
                if (token != IntPtr.Zero) CloseHandle(token);
            }
        }

        public static bool HasExplorerShell()
        {
            try
            {
                int session = Process.GetCurrentProcess().SessionId;
                Process[] processes = Process.GetProcessesByName("explorer");
                try
                {
                    foreach (Process process in processes)
                    {
                        try
                        {
                            if (process.SessionId == session) return true;
                        }
                        catch
                        {
                            // Ignore processes that exited between enumeration and query.
                        }
                    }
                }
                finally
                {
                    foreach (Process process in processes)
                    {
                        try { process.Dispose(); } catch { }
                    }
                }
            }
            catch
            {
                // Fall through to the control-window fallback.
            }
            return false;
        }
    }

    internal static class Program
    {
        private const string Url = "http://127.0.0.1:8710";
        private const string MutexName = "Local\\PitWallLauncher";

        [STAThread]
        private static int Main(string[] args)
        {
            bool smoke = false;
            bool noBrowser = false;
            bool noUi = false;
            foreach (string arg in args)
            {
                if (string.Equals(arg, "--smoke-test", StringComparison.OrdinalIgnoreCase)) smoke = true;
                if (string.Equals(arg, "--no-browser", StringComparison.OrdinalIgnoreCase)) noBrowser = true;
                if (string.Equals(arg, "--no-ui", StringComparison.OrdinalIgnoreCase)) noUi = true;
            }

            if (smoke) return SmokeTest.Run();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            int integrity = NativeMethods.GetCurrentIntegrityRid();
            bool hasShell = NativeMethods.HasExplorerShell();
            bool canUseDesktop = hasShell && integrity >= 0x2000;

            bool tookOver = false;
            if (canUseDesktop)
            {
                // A normal desktop launch replaces a restricted instance left
                // behind by a DSH card / agent / service session. Without this
                // the old low-integrity instance keeps the mutex and the user
                // never gets a tray icon even after double-clicking the shortcut.
                tookOver = TakeOverRestrictedInstances(integrity);
            }

            Mutex mutex = null;
            bool createdNew = false;
            int attempts = tookOver ? 24 : 1;
            for (int attempt = 0; attempt < attempts && !createdNew; attempt++)
            {
                Mutex candidate = new Mutex(true, MutexName, out createdNew);
                if (createdNew)
                {
                    mutex = candidate;
                    break;
                }
                candidate.Dispose();
                if (attempt + 1 < attempts) Thread.Sleep(150);
            }

            if (!createdNew || mutex == null)
            {
                if (!canUseDesktop)
                {
                    LauncherLog.Write("Second instance in restricted mode, integrity=0x" + integrity.ToString("X"));
                    ShowRestrictedNotice();
                }
                else if (!noBrowser)
                {
                    Browser.Open(Url);
                }
                return 0;
            }

            try
            {
                using (TrayApplicationContext context = new TrayApplicationContext(noBrowser, noUi))
                {
                    Application.Run(context);
                }
            }
            finally
            {
                try { mutex.ReleaseMutex(); } catch { }
                try { mutex.Dispose(); } catch { }
            }
            return 0;
        }

        private static bool TakeOverRestrictedInstances(int myIntegrity)
        {
            bool killedAny = false;
            try
            {
                int myPid = Process.GetCurrentProcess().Id;
                string myPath = Path.GetFullPath(Application.ExecutablePath);
                Process[] candidates = Process.GetProcessesByName("PitWall");
                foreach (Process candidate in candidates)
                {
                    try
                    {
                        if (candidate.Id == myPid) continue;
                        string path = null;
                        try { path = candidate.MainModule.FileName; } catch { }
                        if (path == null) continue;
                        if (!string.Equals(Path.GetFullPath(path), myPath, StringComparison.OrdinalIgnoreCase)) continue;

                        int otherIntegrity = NativeMethods.GetIntegrityRid(candidate.Id);
                        if (otherIntegrity < 0 || otherIntegrity >= myIntegrity || otherIntegrity >= 0x2000) continue;

                        LauncherLog.Write("Taking over restricted instance, pid=" + candidate.Id + ", integrity=0x" + otherIntegrity.ToString("X"));
                        KillTree(candidate.Id);
                        killedAny = true;
                    }
                    catch (Exception ex)
                    {
                        LauncherLog.Write("Takeover check failed: " + ex.Message);
                    }
                    finally
                    {
                        try { candidate.Dispose(); } catch { }
                    }
                }

                if (killedAny)
                {
                    for (int i = 0; i < 24; i++)
                    {
                        if (!Health.IsPitWallRunning(Url)) break;
                        Thread.Sleep(250);
                    }
                }
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Takeover failed: " + ex.Message);
            }
            return killedAny;
        }

        private static void KillTree(int pid)
        {
            try
            {
                ProcessStartInfo info = new ProcessStartInfo("taskkill", "/PID " + pid + " /T /F");
                info.CreateNoWindow = true;
                info.UseShellExecute = false;
                using (Process killer = Process.Start(info))
                {
                    if (killer != null) killer.WaitForExit(4000);
                }
            }
            catch (Exception ex)
            {
                LauncherLog.Write("taskkill failed: " + ex.Message);
            }
        }

        private static void ShowRestrictedNotice()
        {
            try
            {
                MessageBox.Show(
                    "PitWall 已在运行，但它是在受限模式下启动的（从 DSH 对话、文件卡片或代理会话启动）。\n\n"
                    + "Windows 不允许受限模式显示托盘图标，自动打开 Edge 也会被权限提示拦截。\n\n"
                    + "如果右下角托盘没有 PitWall 图标：\n"
                    + "1. 切换到“PitWall 控制台”，点击“退出并停止服务”；\n"
                    + "2. 在 Windows 桌面双击 PitWall 快捷方式（或项目根目录的 PitWall.exe）；\n"
                    + "3. 之后托盘会出现 PitWall 图标，浏览器会自动打开。\n\n"
                    + "如果托盘图标已经在，请直接使用它。",
                    "PitWall",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            }
            catch
            {
                // Never let a notice failure stop the process.
            }
        }
    }

    internal static class AppRoot
    {
        public static string Directory
        {
            get
            {
                return AppDomain.CurrentDomain.BaseDirectory.TrimEnd(
                    Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            }
        }

        public static bool IsValid()
        {
            return File.Exists(Path.Combine(Directory, "server", "index.js"))
                && File.Exists(Path.Combine(Directory, "web", "index.html"))
                && File.Exists(Path.Combine(Directory, "data", "tracks.json"));
        }
    }

    internal static class LauncherLog
    {
        private static readonly object Sync = new object();

        public static readonly string LogPath = ResolvePath();

        private static string ResolvePath()
        {
            try
            {
                string dir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PitWall",
                    "logs");
                System.IO.Directory.CreateDirectory(dir);
                return Path.Combine(dir, "pitwall.log");
            }
            catch
            {
                try
                {
                    string dir = Path.Combine(Path.GetTempPath(), "PitWall");
                    System.IO.Directory.CreateDirectory(dir);
                    return Path.Combine(dir, "pitwall.log");
                }
                catch
                {
                    return "pitwall-launcher.log";
                }
            }
        }

        public static void Write(string message)
        {
            try
            {
                lock (Sync)
                {
                    File.AppendAllText(
                        LogPath,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine,
                        Encoding.UTF8);
                }
            }
            catch
            {
                // A logging failure must never stop the application.
            }
        }
    }

    internal static class Browser
    {
        public static bool Open(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return true;
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Browser open failed: " + ex.Message);
                return false;
            }
        }
    }

    internal static class Health
    {
        public static bool IsPitWallRunning(string baseUrl)
        {
            try
            {
                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
                request.Method = "GET";
                request.Timeout = 1200;
                request.ReadWriteTimeout = 1200;
                request.Proxy = null;
                request.KeepAlive = false;

                using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
                using (Stream stream = response.GetResponseStream())
                using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
                {
                    string body = reader.ReadToEnd();
                    return body.IndexOf("\"app\":\"PitWall\"", StringComparison.Ordinal) >= 0;
                }
            }
            catch
            {
                return false;
            }
        }

        public static Task<bool> CheckAsync(string baseUrl)
        {
            return Task.Run(delegate { return IsPitWallRunning(baseUrl); });
        }
    }

    internal static class NodeLocator
    {
        public static string Find()
        {
            string root = AppRoot.Directory;
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localPrograms = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                Path.Combine(root, "runtime", "node.exe"),
                Path.Combine(root, "node.exe"),
                Path.Combine(programFiles, "nodejs", "node.exe"),
                Path.Combine(localPrograms, "Programs", "nodejs", "node.exe")
            };

            foreach (string candidate in candidates)
            {
                if (!string.IsNullOrEmpty(candidate) && File.Exists(candidate)) return candidate;
            }

            string path = Environment.GetEnvironmentVariable("PATH");
            if (!string.IsNullOrEmpty(path))
            {
                string[] parts = path.Split(';');
                foreach (string part in parts)
                {
                    string dir = part.Trim().Trim('"');
                    if (dir.Length == 0) continue;
                    try
                    {
                        string candidate = Path.Combine(dir, "node.exe");
                        if (File.Exists(candidate)) return candidate;
                    }
                    catch
                    {
                        // Ignore malformed PATH entries.
                    }
                }
            }
            return null;
        }

        public static bool IsSupported(string nodePath, out string versionText)
        {
            versionText = string.Empty;
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(nodePath, "--version");
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                info.RedirectStandardError = true;

                using (Process process = Process.Start(info))
                {
                    string output = process.StandardOutput.ReadToEnd();
                    string error = process.StandardError.ReadToEnd();
                    process.WaitForExit(3000);
                    versionText = output.Trim();
                    if (versionText.Length == 0) versionText = error.Trim();

                    string clean = versionText.TrimStart('v');
                    string[] pieces = clean.Split('.');
                    int major;
                    if (pieces.Length > 0 && int.TryParse(pieces[0], out major))
                    {
                        return major >= 22;
                    }
                }
            }
            catch
            {
                // Fall through with a failed version check.
            }
            return false;
        }
    }

    internal sealed class ServerProcess
    {
        private readonly string root;
        private readonly string nodePath;
        private Process process;
        private bool stopping;

        public ServerProcess(string root, string nodePath)
        {
            this.root = root;
            this.nodePath = nodePath;
        }

        public bool IsRunning
        {
            get
            {
                try
                {
                    return process != null && !process.HasExited;
                }
                catch
                {
                    return false;
                }
            }
        }

        public void Start()
        {
            if (process != null)
            {
                try
                {
                    if (!process.HasExited) return;
                    process.Dispose();
                }
                catch
                {
                    // Recreate below.
                }
                process = null;
            }

            string serverPath = Path.Combine(root, "server", "index.js");
            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = nodePath;
            info.Arguments = "\"" + serverPath + "\" --port 8710 --host 127.0.0.1";
            info.WorkingDirectory = root;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;

            Process started = new Process();
            started.StartInfo = info;
            started.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) LauncherLog.Write("[node] " + e.Data);
            };
            started.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
            {
                if (e.Data != null) LauncherLog.Write("[node:err] " + e.Data);
            };
            started.Start();
            started.BeginOutputReadLine();
            started.BeginErrorReadLine();
            process = started;
            stopping = false;
            LauncherLog.Write("Node started, pid=" + started.Id + ", node=" + nodePath);
        }

        public void Stop()
        {
            if (stopping) return;
            stopping = true;
            Process current = process;
            process = null;
            if (current == null)
            {
                stopping = false;
                return;
            }

            int pid = 0;
            try { pid = current.Id; } catch { }

            try
            {
                if (!current.HasExited)
                {
                    current.Kill();
                    current.WaitForExit(3000);
                }
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Node kill failed: " + ex.Message);
            }

            if (pid > 0)
            {
                try
                {
                    ProcessStartInfo info = new ProcessStartInfo("taskkill", "/PID " + pid + " /T /F");
                    info.CreateNoWindow = true;
                    info.UseShellExecute = false;
                    using (Process killer = Process.Start(info))
                    {
                        if (killer != null) killer.WaitForExit(3000);
                    }
                }
                catch
                {
                    // The process may already be gone.
                }
            }

            try { current.CancelOutputRead(); } catch { }
            try { current.CancelErrorRead(); } catch { }
            try { current.Dispose(); } catch { }
            stopping = false;
            LauncherLog.Write("Node stopped, pid=" + pid);
        }
    }

    internal sealed class TrayApplicationContext : ApplicationContext
    {
        private const string Url = "http://127.0.0.1:8710";

        private readonly NotifyIcon tray;
        private readonly ContextMenuStrip menu;
        private readonly bool noBrowser;
        private readonly bool noUi;
        private readonly System.Windows.Forms.Timer startTimer;
        private readonly System.Windows.Forms.Timer monitorTimer;
        private ControlForm controlForm;
        private ServerProcess server;
        private bool exitRequested;
        private bool exitNotified;

        public TrayApplicationContext(bool noBrowser, bool noUi)
        {
            this.noBrowser = noBrowser;
            this.noUi = noUi;
            bool hasShell = NativeMethods.HasExplorerShell();
            int integrity = NativeMethods.GetCurrentIntegrityRid();
            tray = new NotifyIcon();
            tray.Icon = LoadIcon();
            tray.Text = "PitWall · F1 工程师台";
            tray.Visible = !noUi;

            menu = new ContextMenuStrip();
            menu.Items.Add("打开 PitWall", null, OpenClick);
            menu.Items.Add("打开日志", null, LogClick);
            menu.Items.Add("重启服务", null, RestartClick);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出并停止服务", null, ExitClick);
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += OpenClick;

            if (!hasShell && !noUi)
            {
                // A NotifyIcon needs the Windows Explorer notification area.
                // In a shell-less session (service/agent/file-card launch), show
                // a small control window so the app is still discoverable and
                // can be stopped without Task Manager.
                tray.Visible = false;
                controlForm = new ControlForm(this);
            }

            startTimer = new System.Windows.Forms.Timer();
            startTimer.Interval = 250;
            startTimer.Tick += StartTimerTick;
            startTimer.Start();

            monitorTimer = new System.Windows.Forms.Timer();
            monitorTimer.Interval = 2000;
            monitorTimer.Tick += MonitorTimerTick;
            monitorTimer.Start();

            LauncherLog.Write("Tray started, shell=" + hasShell + ", integrity=0x" + integrity.ToString("X") + (noUi ? ", no-ui" : ""));
        }

        private static Icon LoadIcon()
        {
            try
            {
                Icon icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (icon != null) return icon;
            }
            catch
            {
                // Fall back to the icon file next to the launcher.
            }
            try
            {
                return new Icon(Path.Combine(AppRoot.Directory, "web", "assets", "pitwall.ico"));
            }
            catch
            {
                return SystemIcons.Application;
            }
        }

        private async void StartTimerTick(object sender, EventArgs e)
        {
            startTimer.Stop();
            if (controlForm != null) controlForm.Show();
            await StartAsync();
        }

        private async Task StartAsync()
        {
            try
            {
                if (Health.IsPitWallRunning(Url))
                {
                    LauncherLog.Write("Existing PitWall server detected; opening browser");
                    SetStatus("检测到已有 PitWall 服务，正在打开浏览器…");
                    OpenBrowser();
                    ExitApplication();
                    return;
                }

                if (!AppRoot.IsValid())
                {
                    Fail("找不到 server / web / data 文件夹。\n请把 PitWall.exe 放在项目根目录，或使用便携包。");
                    return;
                }

                string node = NodeLocator.Find();
                if (node == null)
                {
                    Fail("没有找到 Node.js 22+。\n安装 Node.js 后重试，或使用带 runtime\\node.exe 的便携版。\nhttps://nodejs.org/");
                    return;
                }

                string version;
                if (!NodeLocator.IsSupported(node, out version))
                {
                    Fail("Node.js 版本过低或无法执行：\n" + node + "\n需要 Node.js 22 或更高版本。");
                    return;
                }

                server = new ServerProcess(AppRoot.Directory, node);
                SetStatus("正在启动服务…");
                server.Start();

                bool ready = false;
                for (int i = 0; i < 60; i++)
                {
                    if (!server.IsRunning) break;
                    bool ok = await Health.CheckAsync(Url);
                    if (ok)
                    {
                        ready = true;
                        break;
                    }
                    await Task.Delay(500);
                }

                if (!ready)
                {
                    string reason = server.IsRunning ? "等待服务响应超时。" : "服务进程已退出。";
                    server.Stop();
                    Fail("PitWall 服务启动失败。\n" + reason + "\n可能 8710 端口被占用。\n日志：" + LauncherLog.LogPath);
                    return;
                }

                LauncherLog.Write("Server ready, node=" + version + " (" + node + ")");
                SetStatus("服务运行中 · " + Url);
                OpenBrowser();
                tray.ShowBalloonTip(3000, "PitWall", "PitWall 已启动，可在托盘菜单中退出。", ToolTipIcon.Info);
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Start failed: " + ex.ToString());
                if (server != null)
                {
                    try { server.Stop(); } catch { }
                }
                Fail("启动 PitWall 失败：\n" + ex.Message + "\n日志：" + LauncherLog.LogPath);
            }
        }

        private void OpenBrowser()
        {
            if (noBrowser) return;
            if (!Browser.Open(Url))
            {
                LauncherLog.Write("Open browser failed; server stays running");
                SetStatus("服务运行中，但浏览器打开失败：" + Url);
                tray.ShowBalloonTip(4000, "PitWall", "无法自动打开浏览器，请手动访问 " + Url, ToolTipIcon.Warning);
            }
        }

        private void Fail(string message)
        {
            SetStatus("启动失败，请查看日志");
            try
            {
                MessageBox.Show(message, "PitWall", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch
            {
                // If no interactive desktop is available, the log still has the error.
            }
            ExitApplication();
        }

        internal bool IsExiting
        {
            get { return exitRequested; }
        }

        internal void SetStatus(string text)
        {
            if (controlForm != null) controlForm.SetStatus(text);
        }

        internal void OpenPitWall()
        {
            OpenBrowser();
        }

        internal void OpenLogFile()
        {
            try
            {
                if (!File.Exists(LauncherLog.LogPath)) LauncherLog.Write("Log opened");
                Process.Start("notepad.exe", "\"" + LauncherLog.LogPath + "\"");
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Open log failed: " + ex.Message);
            }
        }

        internal void ExitPitWall()
        {
            ExitApplication();
        }

        private void OpenClick(object sender, EventArgs e)
        {
            OpenPitWall();
        }

        private void LogClick(object sender, EventArgs e)
        {
            OpenLogFile();
        }

        private void RestartClick(object sender, EventArgs e)
        {
            RestartServer();
        }

        internal async void RestartServer()
        {
            if (exitRequested) return;
            if (server == null)
            {
                OpenBrowser();
                return;
            }

            try
            {
                SetStatus("正在重启服务…");
                server.Stop();
                server.Start();
                exitNotified = false;
                bool ready = false;
                for (int i = 0; i < 60; i++)
                {
                    if (!server.IsRunning) break;
                    bool ok = await Health.CheckAsync(Url);
                    if (ok)
                    {
                        ready = true;
                        break;
                    }
                    await Task.Delay(500);
                }

                if (ready)
                {
                    SetStatus("服务运行中 · " + Url);
                    OpenBrowser();
                    tray.ShowBalloonTip(3000, "PitWall", "服务已重启。", ToolTipIcon.Info);
                }
                else
                {
                    server.Stop();
                    Fail("重启 PitWall 失败。\n日志：" + LauncherLog.LogPath);
                }
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Restart failed: " + ex.ToString());
                Fail("重启 PitWall 失败：\n" + ex.Message);
            }
        }

        private void MonitorTimerTick(object sender, EventArgs e)
        {
            if (exitRequested || server == null) return;
            if (!server.IsRunning && !exitNotified)
            {
                exitNotified = true;
                LauncherLog.Write("Node exited unexpectedly");
                SetStatus("后台服务已退出，请重启或退出");
                tray.ShowBalloonTip(5000, "PitWall", "后台服务已退出。请从托盘菜单重启或退出。", ToolTipIcon.Warning);
            }
        }

        private void ExitClick(object sender, EventArgs e)
        {
            ExitApplication();
        }

        private void ExitApplication()
        {
            if (exitRequested) return;
            exitRequested = true;
            try { startTimer.Stop(); } catch { }
            try { monitorTimer.Stop(); } catch { }
            try { if (server != null) server.Stop(); } catch { }
            try { if (controlForm != null) { controlForm.Close(); controlForm.Dispose(); controlForm = null; } } catch { }
            try { tray.Visible = false; tray.Dispose(); } catch { }
            try { menu.Dispose(); } catch { }
            try { ExitThread(); } catch { Application.ExitThread(); }
        }
    }

    internal sealed class ControlForm : Form
    {
        private readonly Label statusLabel;

        public ControlForm(TrayApplicationContext context)
        {
            Text = "PitWall 控制台";
            ClientSize = new Size(430, 336);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(9, 12, 16);
            ForeColor = Color.FromArgb(233, 240, 244);
            Font = new Font("Microsoft YaHei UI", 9F);

            try
            {
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch
            {
                try { Icon = new Icon(Path.Combine(AppRoot.Directory, "web", "assets", "pitwall.ico")); } catch { }
            }

            Label title = new Label();
            title.Text = "PitWall";
            title.Font = new Font("Segoe UI", 20F, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(245, 247, 250);
            title.AutoSize = true;
            title.Location = new Point(22, 14);
            Controls.Add(title);

            Label subtitle = new Label();
            subtitle.Text = "F1 工程师台 · 服务控制";
            subtitle.ForeColor = Color.FromArgb(129, 145, 157);
            subtitle.AutoSize = true;
            subtitle.Location = new Point(24, 58);
            Controls.Add(subtitle);

            statusLabel = new Label();
            statusLabel.Text = "正在启动…";
            statusLabel.AutoSize = false;
            statusLabel.Size = new Size(382, 34);
            statusLabel.Location = new Point(24, 84);
            statusLabel.ForeColor = Color.FromArgb(45, 212, 232);
            Controls.Add(statusLabel);

            Label url = new Label();
            url.Text = "http://127.0.0.1:8710";
            url.ForeColor = Color.FromArgb(195, 206, 214);
            url.Font = new Font("Consolas", 9F);
            url.AutoSize = true;
            url.Location = new Point(24, 112);
            Controls.Add(url);

            Label restricted = new Label();
            restricted.Text = "受限模式：从 DSH 对话、文件卡片或代理会话启动时，Windows 禁止显示托盘图标，自动打开浏览器也会被 Edge 的权限提示拦截。\n\n请点“退出并停止服务”，再双击 Windows 桌面上的 PitWall 快捷方式。";
            restricted.AutoSize = false;
            restricted.Size = new Size(382, 84);
            restricted.Location = new Point(24, 138);
            restricted.ForeColor = Color.FromArgb(255, 196, 84);
            restricted.Font = new Font("Microsoft YaHei UI", 8.5F);
            Controls.Add(restricted);

            Button open = MakeButton("打开 PitWall", 24, 232, 185, 38, true);
            Button log = MakeButton("打开日志", 221, 232, 185, 38, false);
            Button restart = MakeButton("重启服务", 24, 278, 185, 38, false);
            Button exit = MakeButton("退出并停止服务", 221, 278, 185, 38, false);
            open.Click += delegate { context.OpenPitWall(); };
            log.Click += delegate { context.OpenLogFile(); };
            restart.Click += delegate { context.RestartServer(); };
            exit.Click += delegate { context.ExitPitWall(); };
            Controls.Add(open);
            Controls.Add(log);
            Controls.Add(restart);
            Controls.Add(exit);

            FormClosing += delegate(object sender, FormClosingEventArgs e)
            {
                if (e.CloseReason == CloseReason.UserClosing && !context.IsExiting)
                {
                    e.Cancel = true;
                    context.ExitPitWall();
                }
            };
        }

        private static Button MakeButton(string text, int x, int y, int width, int height, bool primary)
        {
            Button button = new Button();
            button.Text = text;
            button.Location = new Point(x, y);
            button.Size = new Size(width, height);
            button.FlatStyle = FlatStyle.Flat;
            button.FlatAppearance.BorderSize = 1;
            button.UseVisualStyleBackColor = false;
            button.BackColor = primary ? Color.FromArgb(225, 6, 0) : Color.FromArgb(18, 26, 31);
            button.ForeColor = primary ? Color.White : Color.FromArgb(233, 240, 244);
            button.FlatAppearance.BorderColor = primary ? Color.FromArgb(225, 6, 0) : Color.FromArgb(36, 49, 58);
            return button;
        }

        public void SetStatus(string text)
        {
            if (statusLabel != null) statusLabel.Text = text;
        }
    }

    internal static class SmokeTest
    {
        public static int Run()
        {
            string root = AppRoot.Directory;
            LauncherLog.Write("Smoke test start, root=" + root);

            if (!AppRoot.IsValid())
            {
                LauncherLog.Write("Smoke test: invalid app root");
                return 4;
            }

            if (Health.IsPitWallRunning("http://127.0.0.1:8710"))
            {
                LauncherLog.Write("Smoke test: an existing PitWall server is already running");
                return 0;
            }

            string node = NodeLocator.Find();
            if (node == null)
            {
                LauncherLog.Write("Smoke test: node.exe not found");
                return 2;
            }

            string version;
            if (!NodeLocator.IsSupported(node, out version))
            {
                LauncherLog.Write("Smoke test: unsupported node version: " + version);
                return 3;
            }

            ServerProcess server = new ServerProcess(root, node);
            try
            {
                server.Start();
                bool ready = false;
                for (int i = 0; i < 60; i++)
                {
                    if (!server.IsRunning)
                    {
                        LauncherLog.Write("Smoke test: node exited early");
                        break;
                    }
                    if (Health.IsPitWallRunning("http://127.0.0.1:8710"))
                    {
                        ready = true;
                        break;
                    }
                    Thread.Sleep(500);
                }
                server.Stop();
                LauncherLog.Write("Smoke test " + (ready ? "OK" : "FAIL") + ", node=" + version);
                return ready ? 0 : 1;
            }
            catch (Exception ex)
            {
                LauncherLog.Write("Smoke test exception: " + ex.ToString());
                try { server.Stop(); } catch { }
                return 5;
            }
        }
    }
}
