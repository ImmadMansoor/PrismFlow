// PrismFlow Desktop Application Host (Windows)
// Launches the hidden local lighting daemon, opens a dedicated standalone app window,
// and provides a System Tray controller with explicit Stop & Release and opt-in tray persistence.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

public sealed class PrismFlowApp : ApplicationContext {
    const string BaseUrl = "http://127.0.0.1:5174";
    const string MutexName = "Local\\PrismFlowDesktopApp_v1";
    const string WakeEventName = "Local\\PrismFlowWakeWindow_v1";

    readonly string rootDir;
    readonly string profileDir;
    readonly HttpClient http;
    readonly NotifyIcon tray;
    readonly ToolStripMenuItem statusItem;
    readonly ToolStripMenuItem pauseItem;
    readonly ToolStripMenuItem stopItem;
    readonly ToolStripMenuItem persistItem;
    readonly System.Windows.Forms.Timer pollTimer;
    readonly SynchronizationContext uiContext;
    readonly EventWaitHandle wakeEvent;

    QuickWindow quick;
    bool compact;
    bool polling;
    Process daemonProcess;
    bool ownsDaemon;
    bool exiting;
    bool windowWasSeen;
    bool trayHintShown;
    bool lastPersistInTray;
    bool lastPlaying = true;
    string lastState = "idle";

    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern IntPtr PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    const string AppWindowTitle = "PrismFlow \u00B7 Lighting studio";
    const int SW_RESTORE = 9;
    const uint WM_CLOSE = 0x0010;

    public PrismFlowApp(string root, EventWaitHandle wake) {
        rootDir = root;
        wakeEvent = wake;
        uiContext = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
        profileDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "PrismFlow", "AppProfile"
        );
        Directory.CreateDirectory(profileDir);

        http = new HttpClient { Timeout = TimeSpan.FromSeconds(4) };
        http.DefaultRequestHeaders.Add("x-prismflow-client", "native-tray");

        var menu = new ContextMenuStrip();
        var openItem = new ToolStripMenuItem("Open PrismFlow", null, (s, e) => OpenOrFocusWindow());
        openItem.Font = new Font(openItem.Font, FontStyle.Bold);
        statusItem = new ToolStripMenuItem("Status: Starting…") { Enabled = false };
        pauseItem = new ToolStripMenuItem("Pause Lighting", null, async (s, e) => await TogglePauseAsync()) { Enabled = false };
        stopItem = new ToolStripMenuItem("Stop && Release Keyboard", null, async (s, e) => await StopKeyboardAsync()) { Enabled = false };
        persistItem = new ToolStripMenuItem("Keep Running in Tray on Close", null, async (s, e) => await TogglePersistAsync()) {
            CheckOnClick = false,
            Enabled = false
        };
        var quitItem = new ToolStripMenuItem("Quit PrismFlow", null, async (s, e) => await QuitAsync());

        menu.Items.Add(openItem);
        menu.Items.Add(statusItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(pauseItem);
        menu.Items.Add(stopItem);
        menu.Items.Add(persistItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(quitItem);

        tray = new NotifyIcon {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath),
            Text = "PrismFlow · RGB Lighting Controller",
            ContextMenuStrip = menu,
            Visible = true
        };
        tray.DoubleClick += (s, e) => OpenOrFocusWindow();

        pollTimer = new System.Windows.Forms.Timer { Interval = 1200 };
        pollTimer.Tick += async (s, e) => await PollStatusAsync();

        StartWakeListener();
        var init = InitializeAsync();
        if (init == null) return;
    }

    void StartWakeListener() {
        var thread = new Thread(() => {
            while (!exiting) {
                if (wakeEvent.WaitOne(400) && !exiting) {
                    uiContext.Post(_ => OpenOrFocusWindow(), null);
                }
            }
        });
        thread.IsBackground = true;
        thread.Start();
    }

    async Task InitializeAsync() {
        string errorMessage = null;
        try {
            bool ready = await IsHealthyAsync();
            if (!ready) {
                StartDaemon();
                ready = await WaitForDaemonAsync(8000);
            }
            if (!ready) {
                errorMessage = "PrismFlow could not start its local lighting daemon. Ensure Node.js 22+ is installed and port 5174 is free.";
            } else {
                // Never take over the controls of an independent studio.
                compact=ownsDaemon && !Array.Exists(Environment.GetCommandLineArgs(),arg=>arg=="--studio"||arg=="--studio-gpu");
                OpenOrFocusWindow();
                pollTimer.Start();
                await PollStatusAsync();
                return;
            }
        } catch (Exception ex) {
            errorMessage = "PrismFlow startup error: " + ex.Message;
        }
        if (errorMessage != null) {
            MessageBox.Show(errorMessage, "PrismFlow", MessageBoxButtons.OK, MessageBoxIcon.Error);
            await QuitAsync();
        }
    }

    static string FindNodeExecutable() {
        string[] candidates = new[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs\\node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs\\node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs\\nodejs\\node.exe")
        };
        foreach (string c in candidates) {
            if (File.Exists(c)) return c;
        }
        return "node";
    }

    void StartDaemon() {
        string serverPath = Path.Combine(rootDir, "server.js");
        if (!File.Exists(serverPath)) {
            throw new FileNotFoundException("server.js not found in " + rootDir);
        }
        var psi = new ProcessStartInfo {
            FileName = FindNodeExecutable(),
            Arguments = "--optimize-for-size \"" + serverPath + "\"",
            WorkingDirectory = rootDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        psi.EnvironmentVariables["PRISMFLOW_APP"] = "1";
        daemonProcess = Process.Start(psi);
        ownsDaemon = true;
    }

    async Task<bool> IsHealthyAsync() {
        try {
            using (var res = await http.GetAsync(BaseUrl + "/health")) {
                return res.IsSuccessStatusCode;
            }
        } catch {
            return false;
        }
    }

    async Task<bool> WaitForDaemonAsync(int timeoutMs) {
        var sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < timeoutMs) {
            if (daemonProcess != null && daemonProcess.HasExited) return false;
            if (await IsHealthyAsync()) return true;
            await Task.Delay(120);
        }
        return false;
    }

    IntPtr FindAppWindow() {
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            var cls = new StringBuilder(64);
            GetClassName(hWnd, cls, cls.Capacity);
            if (!string.Equals(cls.ToString(), "Chrome_WidgetWin_1", StringComparison.Ordinal)) {
                return true;
            }
            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString();
            if (!string.Equals(title, AppWindowTitle, StringComparison.Ordinal)) {
                return true;
            }
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            try {
                using (var proc = Process.GetProcessById((int)pid)) {
                    string name = proc.ProcessName.ToLowerInvariant();
                    if (name == "msedge" || name == "chrome" || name == "brave") {
                        found = hWnd;
                        return false;
                    }
                }
            } catch { }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    static string FindBrowserHost() {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string[] candidates = new[] {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(localAppData, "Microsoft\\Edge\\Application\\msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
            Path.Combine(localAppData, "BraveSoftware\\Brave-Browser\\Application\\brave.exe")
        };
        foreach (string c in candidates) {
            if (File.Exists(c)) return c;
        }
        return null;
    }

    void OpenOrFocusWindow() {
        if (exiting) return;
        if(compact){
            if(quick==null)quick=new QuickWindow(http,tray.Icon,OpenStudio,QuitAsync);
            if(!quick.InStudio){
                quick.Restore();
                return;
            }
        }
        OpenStudio();
    }

    void OpenStudio() {
        IntPtr existing = FindAppWindow();
        if (existing != IntPtr.Zero) {
            ShowWindow(existing, SW_RESTORE);
            SetForegroundWindow(existing);
            windowWasSeen = true;
            return;
        }
        windowWasSeen = false;
        string host = FindBrowserHost();
        if (host != null) {
            // Studio has a single local page. Avoid a spare renderer and favor
            // a smaller JS heap in this dedicated browser profile only.
            bool accelerated = Array.Exists(Environment.GetCommandLineArgs(), arg => arg == "--studio-gpu");
            var psi = new ProcessStartInfo {
                FileName = host,
                Arguments = string.Format(
                    "--app={0}/ --user-data-dir=\"{1}\" --window-size=1320,860 --no-first-run --no-default-browser-check --disable-background-mode",
                    BaseUrl, profileDir
                ) + (accelerated ? "" : " --disable-gpu --disable-features=SpareRendererForSitePerProcess --js-flags=--optimize-for-size"),
                UseShellExecute = false
            };
            Process.Start(psi);
        } else {
            Process.Start(new ProcessStartInfo(BaseUrl + "/") { UseShellExecute = true });
        }
    }

    static string JsonString(string json, string key) {
        var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"([^\"]*)\"");
        return m.Success ? m.Groups[1].Value : null;
    }

    static bool? JsonBool(string json, string key) {
        var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(true|false)");
        if (!m.Success) return null;
        return m.Groups[1].Value == "true";
    }

    async Task PollStatusAsync() {
        if (exiting || polling) return;
        polling=true;
        bool daemonDied = false;
        try {
            string json = await http.GetStringAsync(BaseUrl + "/session");
            lastState = JsonString(json, "state") ?? "idle";
            string deviceName = JsonString(json, "name");
            lastPlaying = JsonBool(json, "playing") ?? false;
            lastPersistInTray = JsonBool(json, "persistInTray") ?? false;

            bool streaming = lastState == "streaming";
            bool busy = streaming || lastState == "releasing";
            if (streaming && !string.IsNullOrEmpty(deviceName)) {
                statusItem.Text = "Streaming: " + deviceName + (lastPlaying ? "" : " (Paused)");
            } else if (lastState == "releasing") {
                statusItem.Text = "Status: Releasing keyboard…";
            } else if (lastState == "released") {
                statusItem.Text = "Status: Released (autonomous)";
            } else if (lastState == "release_unconfirmed") {
                statusItem.Text = "Status: Release unconfirmed";
            } else {
                statusItem.Text = "Status: Idle (simulator)";
            }
            pauseItem.Enabled = streaming;
            pauseItem.Text = lastPlaying ? "Pause Lighting" : "Resume Lighting";
            stopItem.Enabled = busy;
            persistItem.Enabled = streaming;
            persistItem.Checked = lastPersistInTray;

            if(quick!=null&&!quick.InStudio){
                quick.UpdateStatus(lastState,lastPlaying,lastPersistInTray);
                if(quick.InTray&&!busy)await QuitAsync();
                return;
            }
            IntPtr hwnd = FindAppWindow();
            if (hwnd != IntPtr.Zero) {
                windowWasSeen = true;
            } else if (windowWasSeen) {
                if (lastPersistInTray && streaming) {
                    if (!trayHintShown) {
                        trayHintShown = true;
                        tray.ShowBalloonTip(
                            3000,
                            "PrismFlow running in tray",
                            "Keyboard lighting stays active. Double-click to reopen or right-click to Stop & Release.",
                            ToolTipIcon.Info
                        );
                    }
                } else {
                    daemonDied = true;
                }
            }
        } catch {
            if (ownsDaemon && daemonProcess != null && daemonProcess.HasExited) {
                daemonDied = true;
            }
        } finally { polling=false; }
        if (daemonDied) {
            await QuitAsync();
        }
    }

    async Task PostJsonAsync(string path, string body) {
        using (var content = new StringContent(body, Encoding.UTF8, "application/json")) {
            using (var response = await http.PostAsync(BaseUrl + path, content)) {
                response.EnsureSuccessStatusCode();
            }
        }
    }

    async Task TogglePauseAsync() {
        try {
            await PostJsonAsync("/session/pause", lastPlaying ? "{\"playing\":false}" : "{\"playing\":true}");
            await PollStatusAsync();
        } catch { }
    }

    async Task StopKeyboardAsync() {
        try {
            statusItem.Text = "Status: Releasing keyboard…";
            stopItem.Enabled = false;
            await PostJsonAsync("/session/stop", "{\"reason\":\"tray_stop\"}");
            await PollStatusAsync();
        } catch { }
    }

    async Task TogglePersistAsync() {
        try {
            bool next = !lastPersistInTray;
            await PostJsonAsync("/session/tray", next ? "{\"enabled\":true}" : "{\"enabled\":false}");
            await PollStatusAsync();
        } catch { }
    }

    async Task QuitAsync() {
        if (exiting) return;
        exiting = true;
        pollTimer.Stop();
        try {
            IntPtr hwnd = quick!=null&&!quick.InStudio?IntPtr.Zero:FindAppWindow();
            if (hwnd != IntPtr.Zero) PostMessage(hwnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        } catch { }
        try {
            // Leave an independently started development server running.
            if (ownsDaemon || lastState == "streaming" || lastState == "releasing") {
                await PostJsonAsync(ownsDaemon ? "/shutdown" : "/session/stop", "{\"reason\":\"tray_quit\"}");
            }
        } catch { }
        if (ownsDaemon && daemonProcess != null) {
            try {
                if (!daemonProcess.WaitForExit(1800)) daemonProcess.Kill();
            } catch { }
        }
        if(quick!=null)quick.Dispose();
        tray.Visible = false;
        var icon = tray.Icon;
        tray.Dispose();
        if (icon != null) icon.Dispose();
        http.Dispose();
        ExitThread();
    }

    [STAThread]
    public static void Main() {
        bool createdNew;
        using (var mutex = new Mutex(true, MutexName, out createdNew))
        using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, WakeEventName)) {
            if (!createdNew) {
                wake.Set();
                return;
            }
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string root = File.Exists(Path.Combine(exeDir, "server.js"))
                ? exeDir
                : Path.GetFullPath(Path.Combine(exeDir, ".."));
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new PrismFlowApp(root, wake));
        }
    }
}
