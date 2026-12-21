using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace KobraS1Widget
{
    internal static class NativeMethods
    {
        public const int WM_HOTKEY = 0x0312;
        public const uint MOD_ALT = 0x0001;
        public const uint MOD_CONTROL = 0x0002;
        public const int VK_K = 0x4B;

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool DestroyIcon(IntPtr hIcon);

        public const uint GW_OWNER = 4;

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetParent(IntPtr hWnd);
    }

    internal static class Program
    {
        private const string MutexName = "Local\\KobraS1DesktopWidgetMutex";
        private const string ToggleEventName = "Local\\KobraS1DesktopWidgetToggle";

        [STAThread]
        private static void Main(string[] args)
        {
            bool createdNew;
            Mutex mutex = new Mutex(true, MutexName, out createdNew);
            if (!createdNew)
            {
                try
                {
                    using (EventWaitHandle ev = EventWaitHandle.OpenExisting(ToggleEventName))
                    {
                        ev.Set();
                    }
                }
                catch
                {
                    // Ignore if existing instance is closing
                }
                mutex.Dispose();
                return;
            }

            try
            {
                ServicePointManager.DefaultConnectionLimit = 64;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                bool startExpanded = false;
                for (int i = 0; i < args.Length; i++)
                {
                    if (string.Equals(args[i], "--open", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(args[i], "--expanded", StringComparison.OrdinalIgnoreCase))
                    {
                        startExpanded = true;
                    }
                }

                WidgetApplicationContext ctx = new WidgetApplicationContext(ToggleEventName, startExpanded);
                Application.Run(ctx);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "No se pudo iniciar Kobra S1 Widget:\n\n" + ex.Message,
                    "Kobra S1 Widget",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
            finally
            {
                try
                {
                    mutex.ReleaseMutex();
                }
                catch
                {
                    // Ignore
                }
                mutex.Dispose();
            }
        }
    }

    internal sealed class WidgetConfig
    {
        public string ServerUrl { get; set; }
        public string Edge { get; set; }
        public bool TopMost { get; set; }
        public bool AutoHideOnBlur { get; set; }
        public int PanelWidth { get; set; }
        public double TabTopRatio { get; set; }
        public bool AutoStartInitialized { get; set; }

        public WidgetConfig()
        {
            ServerUrl = "http://192.168.0.244:3456";
            Edge = "right";
            TopMost = true;
            AutoHideOnBlur = false;
            PanelWidth = 450;
            TabTopRatio = 0.40;
            AutoStartInitialized = false;
        }

        private static string ConfigDir
        {
            get
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "KobraS1Widget");
            }
        }

        public static string ConfigPath
        {
            get { return Path.Combine(ConfigDir, "config.json"); }
        }

        public static string NormalizeServerUrl(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw))
            {
                return "http://192.168.0.244:3456";
            }
            string s = raw.Trim();
            if (!s.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                !s.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                s = "http://" + s;
            }
            Uri uri;
            if (Uri.TryCreate(s, UriKind.Absolute, out uri))
            {
                int port = uri.IsDefaultPort ? 3456 : uri.Port;
                return string.Format("{0}://{1}:{2}", uri.Scheme, uri.Host, port);
            }
            return s.TrimEnd('/');
        }

        public void Clamp()
        {
            ServerUrl = NormalizeServerUrl(ServerUrl);
            Edge = string.Equals(Edge, "left", StringComparison.OrdinalIgnoreCase) ? "left" : "right";
            if (PanelWidth < 380) PanelWidth = 380;
            if (PanelWidth > 680) PanelWidth = 680;
            if (TabTopRatio < 0.08) TabTopRatio = 0.08;
            if (TabTopRatio > 0.85) TabTopRatio = 0.85;
        }

        public static WidgetConfig Load()
        {
            WidgetConfig cfg = new WidgetConfig();
            try
            {
                if (File.Exists(ConfigPath))
                {
                    string json = File.ReadAllText(ConfigPath, Encoding.UTF8);
                    JavaScriptSerializer ser = new JavaScriptSerializer();
                    WidgetConfig loaded = ser.Deserialize<WidgetConfig>(json);
                    if (loaded != null)
                    {
                        cfg = loaded;
                    }
                }
            }
            catch
            {
                // Fall back to defaults
            }
            cfg.Clamp();
            return cfg;
        }

        public void Save()
        {
            Clamp();
            try
            {
                Directory.CreateDirectory(ConfigDir);
                JavaScriptSerializer ser = new JavaScriptSerializer();
                File.WriteAllText(ConfigPath, ser.Serialize(this), Encoding.UTF8);
            }
            catch
            {
                // Ignore IO error
            }
        }

        private const string RunRegPath = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
        private const string RunValueName = "KobraS1Widget";

        public static bool IsAutoStartEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegPath, false))
                {
                    if (key == null) return false;
                    object val = key.GetValue(RunValueName);
                    return val != null && !string.IsNullOrWhiteSpace(val.ToString());
                }
            }
            catch
            {
                return false;
            }
        }

        public static void SetAutoStart(bool enabled)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunRegPath, true))
                {
                    if (key == null) return;
                    if (enabled)
                    {
                        string exePath = Application.ExecutablePath;
                        key.SetValue(RunValueName, "\"" + exePath + "\" --minimized");
                    }
                    else
                    {
                        key.DeleteValue(RunValueName, false);
                    }
                }
            }
            catch
            {
                // Ignore registry error
            }
        }
    }

    internal sealed class PrinterAlertInfo
    {
        public string Id { get; set; }
        public string Code { get; set; }
        public string Title { get; set; }
        public string Hint { get; set; }
        public string Severity { get; set; }
    }

    internal sealed class PrinterSnapshot
    {
        public bool ServerReachable { get; set; }
        public bool Connected { get; set; }
        public string Status { get; set; }
        public string PrinterName { get; set; }
        public int Progress { get; set; }
        public double RemainMin { get; set; }
        public string JobName { get; set; }
        public double NozzleCurr { get; set; }
        public double NozzleTarget { get; set; }
        public double BedCurr { get; set; }
        public double BedTarget { get; set; }
        public PrinterAlertInfo Alert { get; set; }

        public PrinterSnapshot()
        {
            Status = "offline";
            PrinterName = "Anycubic Kobra S1";
            JobName = "";
        }

        public static string FormatShortDuration(double minutes)
        {
            int total = (int)Math.Round(minutes);
            if (total <= 0) return "<1m";
            int h = total / 60;
            int m = total % 60;
            if (h > 0)
            {
                return string.Format("{0}h{1:00}", h, m);
            }
            return string.Format("{0}m", m);
        }

        public static string FormatLongDuration(double minutes)
        {
            int total = (int)Math.Round(minutes);
            if (total <= 0) return "< 1 min";
            int h = total / 60;
            int m = total % 60;
            if (h > 0)
            {
                return string.Format("{0} h {1} min", h, m);
            }
            return string.Format("{0} min", m);
        }

        public static string StatusLabelEs(string status)
        {
            switch (status)
            {
                case "printing": return "Imprimiendo";
                case "paused": return "En pausa";
                case "heating": return "Calentando";
                case "leveling": return "Nivelando";
                case "stopping": return "Cancelando";
                case "finished": return "Finalizada";
                case "ready": return "Lista";
                default: return "Desconectada";
            }
        }
    }

    internal sealed class TabletClient : IDisposable
    {
        private readonly HttpClient http;
        private readonly HttpClient scanHttp;
        private readonly JavaScriptSerializer serializer;

        public TabletClient()
        {
            http = new HttpClient();
            http.Timeout = TimeSpan.FromMilliseconds(2500);

            scanHttp = new HttpClient();
            scanHttp.Timeout = TimeSpan.FromMilliseconds(950);

            serializer = new JavaScriptSerializer();
        }

        public async Task<PrinterSnapshot> FetchStateAsync(string serverUrl)
        {
            PrinterSnapshot snap = new PrinterSnapshot();
            try
            {
                string url = serverUrl.TrimEnd('/') + "/api/state";
                string body = await http.GetStringAsync(url).ConfigureAwait(false);
                Dictionary<string, object> root = serializer.DeserializeObject(body) as Dictionary<string, object>;
                if (root == null) return snap;

                snap.ServerReachable = true;
                snap.Connected = GetBool(root, "connected");
                snap.Status = GetString(root, "status", "offline");
                snap.PrinterName = GetString(root, "printerName", "Anycubic Kobra S1");

                Dictionary<string, object> job = GetDict(root, "job");
                if (job != null)
                {
                    snap.Progress = (int)Math.Round(GetDouble(job, "progress"));
                    double screenRemain = GetDouble(job, "screenRemainMin");
                    double rawRemain = GetDouble(job, "remainTimeMin");
                    snap.RemainMin = screenRemain > 0 ? screenRemain : rawRemain;
                    string dn = GetString(job, "displayName", "");
                    string fn = GetString(job, "filename", "");
                    snap.JobName = !string.IsNullOrEmpty(dn) ? dn : fn;
                }

                Dictionary<string, object> temps = GetDict(root, "temps");
                if (temps != null)
                {
                    snap.NozzleCurr = GetDouble(temps, "nozzleCurr");
                    snap.NozzleTarget = GetDouble(temps, "nozzleTarget");
                    snap.BedCurr = GetDouble(temps, "bedCurr");
                    snap.BedTarget = GetDouble(temps, "bedTarget");
                }

                Dictionary<string, object> alert = GetDict(root, "alert");
                if (alert != null)
                {
                    string title = GetString(alert, "title", "");
                    if (!string.IsNullOrEmpty(title))
                    {
                        PrinterAlertInfo info = new PrinterAlertInfo();
                        info.Id = GetString(alert, "id", title);
                        info.Code = GetString(alert, "code", "");
                        info.Title = title;
                        info.Hint = GetString(alert, "hint", "");
                        info.Severity = GetString(alert, "severity", "error");
                        snap.Alert = info;
                    }
                }
            }
            catch
            {
                snap.ServerReachable = false;
            }
            return snap;
        }

        public async Task<string> DiscoverTabletAsync(string currentServerUrl)
        {
            HashSet<string> localIps = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<string> prefixes = new List<string>();

            try
            {
                NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < nics.Length; i++)
                {
                    NetworkInterface nic = nics[i];
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    IPInterfaceProperties props = nic.GetIPProperties();
                    for (int j = 0; j < props.UnicastAddresses.Count; j++)
                    {
                        UnicastIPAddressInformation ua = props.UnicastAddresses[j];
                        if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        string ip = ua.Address.ToString();
                        if (ip.StartsWith("127.") || ip.StartsWith("169.254.")) continue;
                        localIps.Add(ip);
                        string prefix = GetPrefix(ip);
                        if (prefix != null && !prefixes.Contains(prefix))
                        {
                            prefixes.Add(prefix);
                        }
                    }
                }
            }
            catch
            {
                // Ignore NIC enumeration failure
            }

            if (!prefixes.Contains("192.168.0")) prefixes.Add("192.168.0");
            if (!prefixes.Contains("192.168.10")) prefixes.Add("192.168.10");
            if (!prefixes.Contains("192.168.1")) prefixes.Add("192.168.1");

            List<string> candidates = new List<string>();
            Uri savedUri;
            if (Uri.TryCreate(currentServerUrl, UriKind.Absolute, out savedUri))
            {
                if (!localIps.Contains(savedUri.Host))
                {
                    candidates.Add(savedUri.Host);
                }
            }

            for (int p = 0; p < prefixes.Count; p++)
            {
                string pref = prefixes[p];
                for (int host = 1; host <= 254; host++)
                {
                    string ip = pref + "." + host;
                    if (localIps.Contains(ip)) continue;
                    if (!candidates.Contains(ip))
                    {
                        candidates.Add(ip);
                    }
                }
            }

            SemaphoreSlim sem = new SemaphoreSlim(45);
            CancellationTokenSource cts = new CancellationTokenSource();
            string foundUrl = null;
            object foundLock = new object();

            List<Task> tasks = new List<Task>(candidates.Count);
            for (int i = 0; i < candidates.Count; i++)
            {
                string ip = candidates[i];
                tasks.Add(Task.Run(async () =>
                {
                    if (cts.IsCancellationRequested) return;
                    bool entered = false;
                    try
                    {
                        await sem.WaitAsync(cts.Token).ConfigureAwait(false);
                        entered = true;
                        if (cts.IsCancellationRequested) return;

                        string testUrl = string.Format("http://{0}:3456/api/state", ip);
                        using (HttpResponseMessage resp = await scanHttp.GetAsync(testUrl, cts.Token).ConfigureAwait(false))
                        {
                            if (!resp.IsSuccessStatusCode) return;
                            string text = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                            if (text != null && text.Contains("\"printerIp\"") && text.Contains("\"temps\""))
                            {
                                lock (foundLock)
                                {
                                    if (foundUrl == null)
                                    {
                                        foundUrl = string.Format("http://{0}:3456", ip);
                                        cts.Cancel();
                                    }
                                }
                            }
                        }
                    }
                    catch
                    {
                        // Timeout or connection refused
                    }
                    finally
                    {
                        if (entered) sem.Release();
                    }
                }));
            }

            try
            {
                await Task.WhenAll(tasks).ConfigureAwait(false);
            }
            catch
            {
                // Cancellation expected when found
            }
            sem.Dispose();
            cts.Dispose();
            return foundUrl;
        }

        private static string GetPrefix(string ipv4)
        {
            int lastDot = ipv4.LastIndexOf('.');
            if (lastDot <= 0) return null;
            return ipv4.Substring(0, lastDot);
        }

        private static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key)
        {
            object val;
            if (d.TryGetValue(key, out val))
            {
                return val as Dictionary<string, object>;
            }
            return null;
        }

        private static string GetString(Dictionary<string, object> d, string key, string fallback)
        {
            object val;
            if (d.TryGetValue(key, out val) && val != null)
            {
                return val.ToString();
            }
            return fallback;
        }

        private static bool GetBool(Dictionary<string, object> d, string key)
        {
            object val;
            if (d.TryGetValue(key, out val) && val != null)
            {
                if (val is bool) return (bool)val;
                bool b;
                if (bool.TryParse(val.ToString(), out b)) return b;
            }
            return false;
        }

        private static double GetDouble(Dictionary<string, object> d, string key)
        {
            object val;
            if (d.TryGetValue(key, out val) && val != null)
            {
                try
                {
                    return Convert.ToDouble(val, System.Globalization.CultureInfo.InvariantCulture);
                }
                catch
                {
                    return 0;
                }
            }
            return 0;
        }

        public void Dispose()
        {
            http.Dispose();
            scanHttp.Dispose();
        }
    }

    internal sealed class EdgeHandleForm : Form
    {
        private static readonly Color KeyColor = Color.FromArgb(1, 2, 3);

        private readonly Action onToggleRequested;
        private readonly Action<double> onRatioChanged;
        private readonly ToolTip tip;
        private readonly System.Windows.Forms.Timer pulseTimer;
        private readonly float dpiScale;

        private PrinterSnapshot snapshot;
        private string edge;
        private bool hovered;
        private bool pulsePhase;

        private bool dragging;
        private bool dragMoved;
        private Point dragStartScreen;
        private int dragStartTop;
        private string lastTipText;

        public EdgeHandleForm(Action toggleCallback, Action<double> ratioChangedCallback)
        {
            onToggleRequested = toggleCallback;
            onRatioChanged = ratioChangedCallback;
            snapshot = new PrinterSnapshot();
            edge = "right";
            lastTipText = "";

            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            DoubleBuffered = true;
            BackColor = KeyColor;
            TransparencyKey = KeyColor;
            Cursor = Cursors.Hand;

            using (Graphics g = CreateGraphics())
            {
                dpiScale = Math.Max(1.0f, g.DpiX / 96f);
            }

            Width = ScalePx(58);
            Height = ScalePx(112);

            tip = new ToolTip();
            tip.InitialDelay = 350;
            tip.ReshowDelay = 200;

            pulseTimer = new System.Windows.Forms.Timer();
            pulseTimer.Interval = 650;
            pulseTimer.Tick += delegate
            {
                if (snapshot != null && snapshot.Alert != null)
                {
                    pulsePhase = !pulsePhase;
                    Invalidate();
                }
                else if (pulsePhase)
                {
                    pulsePhase = false;
                    Invalidate();
                }
            };
            pulseTimer.Start();
        }

        private int ScalePx(int px)
        {
            return (int)Math.Round(px * dpiScale);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW
                cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                return cp;
            }
        }

        public void UpdateView(PrinterSnapshot snap, string currentEdge)
        {
            snapshot = snap ?? new PrinterSnapshot();
            edge = string.Equals(currentEdge, "left", StringComparison.OrdinalIgnoreCase) ? "left" : "right";

            bool hasAlert = snapshot.Alert != null;
            int targetW = ScalePx(hasAlert ? 62 : 58);
            int targetH = ScalePx(hasAlert ? 116 : 112);
            if (Width != targetW || Height != targetH)
            {
                Size = new Size(targetW, targetH);
            }
            UpdateTooltipText();
            Invalidate();
        }

        private void UpdateTooltipText()
        {
            StringBuilder sb = new StringBuilder();
            if (!snapshot.ServerReachable)
            {
                sb.Append("Kobra S1 · Sin conexión con la tablet");
            }
            else if (snapshot.Alert != null)
            {
                sb.AppendFormat("ALERTA: {0}", snapshot.Alert.Title);
            }
            else
            {
                sb.AppendFormat("Kobra S1 · {0}", PrinterSnapshot.StatusLabelEs(snapshot.Status));
                if (snapshot.Status == "printing" || snapshot.Status == "paused" ||
                    snapshot.Status == "heating" || snapshot.Status == "leveling")
                {
                    sb.AppendFormat(" ({0}%)", snapshot.Progress);
                    if (snapshot.RemainMin > 0)
                    {
                        sb.AppendFormat(" · Faltan {0}", PrinterSnapshot.FormatLongDuration(snapshot.RemainMin));
                    }
                    if (!string.IsNullOrEmpty(snapshot.JobName))
                    {
                        sb.Append("\n" + snapshot.JobName);
                    }
                }
                sb.AppendFormat("\nBoquilla {0:0}°C / Cama {1:0}°C", snapshot.NozzleCurr, snapshot.BedCurr);
            }
            sb.Append("\nClic para abrir el panel lateral");
            string text = sb.ToString();
            if (!string.Equals(text, lastTipText, StringComparison.Ordinal))
            {
                lastTipText = text;
                tip.SetToolTip(this, text);
            }
        }

        protected override void OnMouseEnter(EventArgs e)
        {
            base.OnMouseEnter(e);
            hovered = true;
            Invalidate();
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            hovered = false;
            Invalidate();
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left)
            {
                dragging = true;
                dragMoved = false;
                dragStartScreen = PointToScreen(e.Location);
                dragStartTop = Top;
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!dragging) return;
            Point curr = PointToScreen(e.Location);
            int dy = curr.Y - dragStartScreen.Y;
            if (Math.Abs(dy) > ScalePx(6))
            {
                dragMoved = true;
            }
            if (dragMoved)
            {
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                int minTop = wa.Top + ScalePx(12);
                int maxTop = Math.Max(minTop, wa.Bottom - Height - ScalePx(12));
                int newTop = Math.Max(minTop, Math.Min(maxTop, dragStartTop + dy));
                Top = newTop;
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            bool wasDragged = dragMoved;
            dragging = false;
            dragMoved = false;

            if (wasDragged)
            {
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                int avail = Math.Max(1, wa.Height - Height);
                double ratio = (double)(Top - wa.Top) / avail;
                if (onRatioChanged != null) onRatioChanged(ratio);
            }
            else
            {
                if (onToggleRequested != null) onToggleRequested();
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics g = e.Graphics;
            g.Clear(KeyColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;

            bool hasAlert = snapshot != null && snapshot.Alert != null;
            Color bg = hasAlert
                ? (pulsePhase ? Color.FromArgb(127, 29, 29) : Color.FromArgb(69, 10, 10))
                : (hovered ? Color.FromArgb(24, 34, 54) : Color.FromArgb(15, 23, 42));
            Color border = hasAlert
                ? Color.FromArgb(239, 68, 68)
                : (hovered ? Color.FromArgb(56, 189, 248) : Color.FromArgb(51, 65, 85));

            float pad = 1.0f;
            float r = 14.0f * dpiScale;
            float leftX = edge == "right" ? pad : 0.0f;
            float rightX = edge == "right" ? Width : Width - pad;
            float topY = pad;
            float botY = Height - pad;

            using (GraphicsPath pill = new GraphicsPath())
            {
                if (edge == "right")
                {
                    pill.AddArc(leftX, topY, r * 2f, r * 2f, 180f, 90f);
                    pill.AddLine(leftX + r, topY, rightX + 2f, topY);
                    pill.AddLine(rightX + 2f, topY, rightX + 2f, botY);
                    pill.AddLine(rightX + 2f, botY, leftX + r, botY);
                    pill.AddArc(leftX, botY - r * 2f, r * 2f, r * 2f, 90f, 90f);
                    pill.CloseFigure();
                }
                else
                {
                    pill.AddLine(leftX - 2f, topY, rightX - r, topY);
                    pill.AddArc(rightX - r * 2f, topY, r * 2f, r * 2f, 270f, 90f);
                    pill.AddLine(rightX, topY + r, rightX, botY - r);
                    pill.AddArc(rightX - r * 2f, botY - r * 2f, r * 2f, r * 2f, 0f, 90f);
                    pill.AddLine(rightX - r, botY, leftX - 2f, botY);
                    pill.CloseFigure();
                }

                using (SolidBrush bgBrush = new SolidBrush(bg))
                {
                    g.FillPath(bgBrush, pill);
                }
                using (Pen borderPen = new Pen(border, 1.5f))
                {
                    g.DrawPath(borderPen, pill);
                }
            }

            Color dotColor = GetStatusColor();
            float barW = 3.0f * dpiScale;
            float barH = 26.0f * dpiScale;
            float barX = edge == "right" ? Width - barW - 1.5f * dpiScale : 1.5f * dpiScale;
            float barY = (Height - barH) * 0.5f;
            using (SolidBrush barBrush = new SolidBrush(dotColor))
            {
                g.FillRectangle(barBrush, barX, barY, barW, barH);
            }

            string arrow = edge == "right" ? "❮" : "❯";
            string mainText;
            string subText;
            bool isActiveJob = snapshot != null && snapshot.ServerReachable && snapshot.Connected &&
                (snapshot.Status == "printing" || snapshot.Status == "paused" ||
                 snapshot.Status == "heating" || snapshot.Status == "leveling" ||
                 snapshot.Status == "stopping");

            if (hasAlert)
            {
                mainText = "⚠";
                subText = "ERR";
            }
            else if (snapshot == null || !snapshot.ServerReachable || !snapshot.Connected)
            {
                mainText = "OFF";
                subText = snapshot != null && !snapshot.ServerReachable ? "Tab" : "Imp";
            }
            else if (isActiveJob)
            {
                mainText = string.Format("{0}%", snapshot.Progress);
                subText = snapshot.RemainMin > 0
                    ? PrinterSnapshot.FormatShortDuration(snapshot.RemainMin)
                    : (snapshot.Status == "heating" ? "Cal" : "...");
            }
            else if (snapshot.Status == "finished")
            {
                mainText = "100%";
                subText = "Fin";
            }
            else
            {
                mainText = "OK";
                subText = "Lista";
            }

            float contentLeft = edge == "right" ? 3f * dpiScale : 5f * dpiScale;
            float contentWidth = Width - 9f * dpiScale;

            StringFormat sf = new StringFormat();
            sf.Alignment = StringAlignment.Center;
            sf.LineAlignment = StringAlignment.Center;

            using (Font arrowFont = new Font("Segoe UI Symbol", 9.0f, FontStyle.Bold))
            using (SolidBrush arrowBrush = new SolidBrush(Color.FromArgb(148, 163, 184)))
            {
                g.DrawString(arrow, arrowFont, arrowBrush, new RectangleF(contentLeft, 6f * dpiScale, contentWidth, 18f * dpiScale), sf);
            }

            float dotSize = 11f * dpiScale;
            float haloSize = 19f * dpiScale;
            float dotX = contentLeft + (contentWidth - dotSize) * 0.5f;
            float dotY = 30f * dpiScale;
            using (SolidBrush haloBrush = new SolidBrush(Color.FromArgb(65, dotColor)))
            {
                g.FillEllipse(haloBrush, dotX - (haloSize - dotSize) * 0.5f, dotY - (haloSize - dotSize) * 0.5f, haloSize, haloSize);
            }
            using (SolidBrush dotBrush = new SolidBrush(dotColor))
            {
                g.FillEllipse(dotBrush, dotX, dotY, dotSize, dotSize);
            }

            using (Font mainFont = new Font("Segoe UI", hasAlert ? 11.5f : 9.5f, FontStyle.Bold))
            using (SolidBrush mainBrush = new SolidBrush(Color.FromArgb(241, 245, 249)))
            {
                g.DrawString(mainText, mainFont, mainBrush, new RectangleF(contentLeft, 50f * dpiScale, contentWidth, 24f * dpiScale), sf);
            }

            using (Font subFont = new Font("Segoe UI", 8.0f, FontStyle.Bold))
            using (SolidBrush subBrush = new SolidBrush(hasAlert ? Color.FromArgb(254, 202, 202) : Color.FromArgb(148, 163, 184)))
            {
                g.DrawString(subText, subFont, subBrush, new RectangleF(contentLeft, 76f * dpiScale, contentWidth, 20f * dpiScale), sf);
            }

            sf.Dispose();
        }

        private Color GetStatusColor()
        {
            if (snapshot != null && snapshot.Alert != null) return Color.FromArgb(239, 68, 68);
            if (snapshot == null || !snapshot.ServerReachable || !snapshot.Connected) return Color.FromArgb(100, 116, 139);
            switch (snapshot.Status)
            {
                case "printing": return Color.FromArgb(34, 197, 94);
                case "paused":
                case "heating":
                case "leveling": return Color.FromArgb(245, 158, 11);
                case "finished":
                case "ready": return Color.FromArgb(56, 189, 248);
                default: return Color.FromArgb(100, 116, 139);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                pulseTimer.Stop();
                pulseTimer.Dispose();
                tip.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    internal sealed class SideDrawerForm : Form
    {
        private const int ResizeGripBaseWidth = 6;

        private const string WidgetInjectJs = @"(function(){
  if (window.__kobraWidgetCssInjected) return;
  window.__kobraWidgetCssInjected = true;
  var css = [
    'html, body { width: 100% !important; max-width: 100% !important; overflow-x: hidden !important; background: #0b0f17 !important; margin: 0 !important; }',
    '.topbar, .dashboard, .right-column, .card, .hero-card, .hero-top, .hero-top > div, .job-meta, .job-file-row, .job-filename, .active-filaments-bar, .telemetry-grid, .stat-card, .fans-row, .fan-item, .filaments-view { min-width: 0 !important; max-width: 100% !important; box-sizing: border-box !important; }',
    '.topbar { padding: 6px 10px !important; gap: 6px !important; flex-wrap: nowrap !important; justify-content: space-between !important; }',
    '.topbar .brand, .brand-icon, .fw-badge, #btnPanelMode, #btnConnectModal { display: none !important; }',
    '.nav-pills { gap: 4px !important; flex: 1 1 auto !important; min-width: 0 !important; }',
    '.nav-pill { padding: 5px 10px !important; font-size: 0.78rem !important; white-space: nowrap !important; }',
    '.topbar-actions { gap: 4px !important; flex-shrink: 0 !important; }',
    '.topbar-actions .hide-mobile { display: none !important; }',
    '.alert-banner { margin: 8px 10px 0 10px !important; padding: 10px !important; flex-direction: column !important; align-items: stretch !important; width: auto !important; }',
    '.dashboard { display: flex !important; flex-direction: column !important; padding: 10px !important; gap: 10px !important; width: 100% !important; }',
    '.right-column { display: flex !important; flex-direction: column !important; gap: 10px !important; width: 100% !important; }',
    '.card { width: 100% !important; overflow: hidden !important; padding: 11px !important; border-radius: 12px !important; }',
    '.card-head { flex-wrap: wrap !important; gap: 6px !important; margin-bottom: 8px !important; }',
    '.card-head h2 { font-size: 0.92rem !important; }',
    '.cam-controls { flex-wrap: wrap !important; gap: 4px !important; }',
    '.cam-controls .btn { padding: 4px 7px !important; font-size: 0.74rem !important; }',
    '.viewport-wrap { aspect-ratio: 16 / 9 !important; max-height: 235px !important; }',
    '.panel-temp-strip { display: none !important; }',
    '.hero-top { gap: 8px !important; }',
    '.hero-top > div:first-child { flex: 1 1 0% !important; }',
    '.countdown-big { font-size: 1.75rem !important; }',
    '.eta-text { font-size: 0.78rem !important; }',
    '.progress-ring-wrap { width: 80px !important; height: 80px !important; flex-shrink: 0 !important; }',
    '.ring-pct { font-size: 1.02rem !important; }',
    '.hero-metrics { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 6px !important; }',
    '.metric-box { padding: 7px 6px !important; }',
    '.metric-value { font-size: 0.80rem !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }',
    '.job-file-row { display: flex !important; align-items: center !important; width: 100% !important; overflow: hidden !important; }',
    '.job-filename { flex: 1 1 0% !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }',
    '.active-filaments-head { flex-wrap: wrap !important; gap: 6px !important; }',
    '.control-actions { display: flex !important; width: 100% !important; gap: 6px !important; }',
    '.control-actions #btnPauseResume, .control-actions #btnStopPrint { flex: 1 1 0% !important; min-width: 0 !important; padding: 9px 6px !important; font-size: 0.84rem !important; }',
    '.control-actions #btnRefresh { flex: 0 0 auto !important; min-width: 38px !important; padding: 9px 10px !important; }',
    '.telemetry-grid { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; width: 100% !important; }',
    '.stat-card-wide { grid-column: 1 / -1 !important; }',
    '.stat-header { flex-wrap: nowrap !important; gap: 4px !important; }',
    '.stat-big { font-size: 1.25rem !important; }',
    '.speed-pill { font-size: 0.72rem !important; padding: 2px 7px !important; white-space: nowrap !important; }',
    '.fans-row { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 6px !important; width: 100% !important; }',
    '.fan-item { padding: 6px 7px !important; justify-content: space-between !important; font-size: 0.78rem !important; }',
    '.fan-val { font-size: 0.82rem !important; }',
    '.filaments-view { padding: 10px !important; gap: 10px !important; width: 100% !important; }',
    '.filaments-summary { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 6px !important; }',
    '.summary-card { padding: 8px !important; }',
    '.summary-val { font-size: 1.15rem !important; }',
    '.spools-grid { grid-template-columns: 1fr !important; gap: 8px !important; }',
    '.filaments-head-actions { width: 100% !important; gap: 5px !important; }',
    '.filaments-head-actions .btn { padding: 5px 8px !important; font-size: 0.76rem !important; }',
    '.photo-drop-zone { padding: 8px 10px !important; font-size: 0.76rem !important; flex-direction: column !important; align-items: flex-start !important; gap: 4px !important; }',
    '::-webkit-scrollbar { width: 6px; height: 6px; }',
    '::-webkit-scrollbar-track { background: #0b0f17; }',
    '::-webkit-scrollbar-thumb { background: #334155; border-radius: 3px; }'
  ].join('\n');
  function applyStyle() {
    var host = document.head || document.documentElement;
    if (!host) return;
    var el = document.getElementById('kobra-pc-widget-style');
    if (!el) {
      el = document.createElement('style');
      el.id = 'kobra-pc-widget-style';
      el.textContent = css;
      host.appendChild(el);
    }
  }
  applyStyle();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyStyle);
  }
})();";

        private readonly WidgetConfig config;
        private readonly EdgeHandleForm handleForm;
        private readonly Action onConfigChanged;
        private readonly Action<string> onSearchTabletClick;
        private readonly Action onOpenSettingsClick;
        private readonly Action onOpenBrowserClick;
        private readonly float dpiScale;
        private readonly int resizeGripWidth;

        private readonly Panel headerPanel;
        private readonly FlowLayoutPanel leftHeaderFlow;
        private readonly Panel dotPanel;
        private readonly Label lblTitle;
        private readonly Label lblServerIp;
        private readonly Button btnSearch;
        private readonly Button btnPin;
        private readonly Button btnEdge;
        private readonly Button btnReload;
        private readonly Button btnBrowser;
        private readonly Button btnCollapse;
        private readonly Panel contentPanel;
        private readonly Panel loadingOverlay;
        private readonly Label lblLoadingTitle;
        private readonly Label lblLoadingSub;
        private readonly Panel offlineOverlay;
        private readonly Label lblOfflineTitle;
        private readonly Label lblOfflineDesc;
        private readonly Button btnOverlayDiscover;
        private readonly Button btnOverlaySettings;
        private readonly Button btnOverlayRetry;

        private readonly System.Windows.Forms.Timer animTimer;
        private readonly System.Windows.Forms.Timer blurCheckTimer;
        private readonly System.Windows.Forms.Timer gcTimer;
        private readonly ToolTip toolTip;

        private WebView2 webView;
        private int webViewSessionId;
        private bool webViewReady;

        private bool expanded;
        private bool animating;
        private bool animTargetExpanded;
        private int animStartLeft;
        private int animEndLeft;
        private DateTime animStartUtc;
        private PrinterSnapshot lastSnapshot;

        private bool resizingWidth;
        private Point resizeStartScreen;
        private int resizeStartWidth;

        public event EventHandler ToggleHotkeyPressed;

        public bool IsExpanded
        {
            get { return expanded; }
        }

        public SideDrawerForm(
            WidgetConfig cfg,
            EdgeHandleForm handle,
            Action configChangedCb,
            Action<string> searchCb,
            Action settingsCb,
            Action openBrowserCb)
        {
            config = cfg;
            handleForm = handle;
            onConfigChanged = configChangedCb;
            onSearchTabletClick = searchCb;
            onOpenSettingsClick = settingsCb;
            onOpenBrowserClick = openBrowserCb;
            lastSnapshot = new PrinterSnapshot();

            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = config.TopMost;
            DoubleBuffered = true;
            BackColor = Color.FromArgb(11, 15, 23);
            StartPosition = FormStartPosition.Manual;

            using (Graphics g = CreateGraphics())
            {
                dpiScale = Math.Max(1.0f, g.DpiX / 96f);
            }
            resizeGripWidth = ScalePx(ResizeGripBaseWidth);

            toolTip = new ToolTip();

            headerPanel = new Panel();
            headerPanel.Height = ScalePx(40);
            headerPanel.Dock = DockStyle.Top;
            headerPanel.BackColor = Color.FromArgb(11, 15, 23);
            headerPanel.Padding = new Padding(ScalePx(8), ScalePx(4), ScalePx(6), ScalePx(4));
            headerPanel.Paint += delegate(object s, PaintEventArgs pe)
            {
                using (Pen p = new Pen(Color.FromArgb(30, 41, 59), 1f))
                {
                    pe.Graphics.DrawLine(p, 0, headerPanel.Height - 1, headerPanel.Width, headerPanel.Height - 1);
                }
            };

            leftHeaderFlow = new FlowLayoutPanel();
            leftHeaderFlow.Dock = DockStyle.Left;
            leftHeaderFlow.FlowDirection = FlowDirection.LeftToRight;
            leftHeaderFlow.WrapContents = false;
            leftHeaderFlow.AutoSize = true;
            leftHeaderFlow.BackColor = Color.Transparent;
            leftHeaderFlow.Padding = new Padding(0);
            leftHeaderFlow.Margin = new Padding(0);

            int dotSize = ScalePx(10);
            dotPanel = new Panel();
            dotPanel.Size = new Size(dotSize + ScalePx(4), ScalePx(28));
            dotPanel.Margin = new Padding(ScalePx(2), 0, ScalePx(4), 0);
            dotPanel.BackColor = Color.FromArgb(11, 15, 23);
            dotPanel.Paint += delegate(object s, PaintEventArgs pe)
            {
                pe.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                int y = (dotPanel.Height - dotSize) / 2;
                using (SolidBrush b = new SolidBrush(GetStatusColor()))
                {
                    pe.Graphics.FillEllipse(b, ScalePx(2), y, dotSize, dotSize);
                }
            };

            lblTitle = new Label();
            lblTitle.Text = "Kobra S1";
            lblTitle.ForeColor = Color.FromArgb(241, 245, 249);
            lblTitle.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            lblTitle.AutoSize = true;
            lblTitle.Margin = new Padding(0, ScalePx(5), ScalePx(6), 0);

            lblServerIp = new Label();
            lblServerIp.Text = FormatHostLabel(config.ServerUrl);
            lblServerIp.ForeColor = Color.FromArgb(148, 163, 184);
            lblServerIp.Font = new Font("Segoe UI", 8.2f, FontStyle.Regular);
            lblServerIp.AutoSize = true;
            lblServerIp.Margin = new Padding(0, ScalePx(7), 0, 0);
            lblServerIp.Cursor = Cursors.Hand;
            lblServerIp.Click += delegate
            {
                if (onOpenSettingsClick != null) onOpenSettingsClick();
            };
            toolTip.SetToolTip(lblServerIp, "Cambiar IP de la tablet");

            leftHeaderFlow.Controls.Add(dotPanel);
            leftHeaderFlow.Controls.Add(lblTitle);
            leftHeaderFlow.Controls.Add(lblServerIp);

            FlowLayoutPanel btns = new FlowLayoutPanel();
            btns.Dock = DockStyle.Right;
            btns.FlowDirection = FlowDirection.LeftToRight;
            btns.WrapContents = false;
            btns.AutoSize = true;
            btns.BackColor = Color.Transparent;
            btns.Padding = new Padding(0, ScalePx(2), 0, 0);

            btnSearch = MakeHeaderButton("🔍", "Buscar tablet / Cambiar IP");
            btnSearch.Click += delegate
            {
                if (onOpenSettingsClick != null) onOpenSettingsClick();
            };

            btnPin = MakeHeaderButton("📌", "Siempre encima ON/OFF");
            btnPin.Click += delegate
            {
                config.TopMost = !config.TopMost;
                TopMost = config.TopMost;
                config.Save();
                UpdatePinVisual();
                if (onConfigChanged != null) onConfigChanged();
            };

            btnEdge = MakeHeaderButton("⇄", "Cambiar lado (Izquierda / Derecha)");
            btnEdge.Click += delegate
            {
                ToggleEdge();
            };

            btnReload = MakeHeaderButton("↻", "Recargar vista");
            btnReload.Click += delegate
            {
                NavigateToTablet();
            };

            btnBrowser = MakeHeaderButton("↗", "Abrir en navegador");
            btnBrowser.Click += delegate
            {
                if (onOpenBrowserClick != null) onOpenBrowserClick();
            };

            btnCollapse = MakeHeaderButton("❯", "Plegar panel y liberar memoria (Ctrl+Alt+K)");
            btnCollapse.Click += delegate
            {
                Collapse();
            };

            btns.Controls.Add(btnSearch);
            btns.Controls.Add(btnPin);
            btns.Controls.Add(btnEdge);
            btns.Controls.Add(btnReload);
            btns.Controls.Add(btnBrowser);
            btns.Controls.Add(btnCollapse);

            headerPanel.Controls.Add(btns);
            headerPanel.Controls.Add(leftHeaderFlow);

            contentPanel = new Panel();
            contentPanel.Dock = DockStyle.Fill;
            contentPanel.BackColor = Color.FromArgb(11, 15, 23);

            loadingOverlay = new Panel();
            loadingOverlay.Dock = DockStyle.Fill;
            loadingOverlay.BackColor = Color.FromArgb(11, 15, 23);
            loadingOverlay.Visible = false;

            lblLoadingTitle = new Label();
            lblLoadingTitle.Text = "Iniciando vista en directo...";
            lblLoadingTitle.ForeColor = Color.FromArgb(241, 245, 249);
            lblLoadingTitle.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            lblLoadingTitle.AutoSize = false;
            lblLoadingTitle.TextAlign = ContentAlignment.MiddleCenter;
            lblLoadingTitle.Height = ScalePx(28);

            lblLoadingSub = new Label();
            lblLoadingSub.Text = "Conectando con " + FormatHostLabel(config.ServerUrl) + "...";
            lblLoadingSub.ForeColor = Color.FromArgb(148, 163, 184);
            lblLoadingSub.Font = new Font("Segoe UI", 8.8f, FontStyle.Regular);
            lblLoadingSub.AutoSize = false;
            lblLoadingSub.TextAlign = ContentAlignment.MiddleCenter;
            lblLoadingSub.Height = ScalePx(22);

            loadingOverlay.Controls.Add(lblLoadingTitle);
            loadingOverlay.Controls.Add(lblLoadingSub);
            loadingOverlay.Resize += delegate { LayoutOverlays(); };

            offlineOverlay = new Panel();
            offlineOverlay.Dock = DockStyle.Fill;
            offlineOverlay.BackColor = Color.FromArgb(11, 15, 23);
            offlineOverlay.Visible = false;
            offlineOverlay.Padding = new Padding(ScalePx(24));

            lblOfflineTitle = new Label();
            lblOfflineTitle.Text = "No se puede conectar con la tablet";
            lblOfflineTitle.ForeColor = Color.FromArgb(248, 250, 252);
            lblOfflineTitle.Font = new Font("Segoe UI", 11.5f, FontStyle.Bold);
            lblOfflineTitle.AutoSize = false;
            lblOfflineTitle.Size = new Size(ScalePx(340), ScalePx(32));

            lblOfflineDesc = new Label();
            lblOfflineDesc.Text = "Asegúrate de que Kobra S1 Hub esté abierto en la Lenovo Tab M10.";
            lblOfflineDesc.ForeColor = Color.FromArgb(148, 163, 184);
            lblOfflineDesc.Font = new Font("Segoe UI", 9.0f, FontStyle.Regular);
            lblOfflineDesc.AutoSize = false;
            lblOfflineDesc.Size = new Size(ScalePx(340), ScalePx(68));

            btnOverlayDiscover = MakeActionButton("🔍 Buscar Tablet automáticamente", Color.FromArgb(14, 165, 233), Color.White);
            btnOverlayDiscover.Size = new Size(ScalePx(290), ScalePx(38));
            btnOverlayDiscover.Click += delegate
            {
                btnOverlayDiscover.Enabled = false;
                btnOverlayDiscover.Text = "Buscando en la red...";
                if (onSearchTabletClick != null) onSearchTabletClick("overlay");
            };

            btnOverlaySettings = MakeActionButton("⚙️ Cambiar IP manualmente", Color.FromArgb(30, 41, 59), Color.FromArgb(226, 232, 240));
            btnOverlaySettings.Size = new Size(ScalePx(290), ScalePx(36));
            btnOverlaySettings.Click += delegate
            {
                if (onOpenSettingsClick != null) onOpenSettingsClick();
            };

            btnOverlayRetry = MakeActionButton("↻ Reintentar", Color.FromArgb(30, 41, 59), Color.FromArgb(226, 232, 240));
            btnOverlayRetry.Size = new Size(ScalePx(290), ScalePx(36));
            btnOverlayRetry.Click += delegate
            {
                HideOfflineOverlay();
                if (webView == null)
                {
                    EnsureWebViewStartedAsync();
                }
                else
                {
                    NavigateToTablet();
                }
            };

            offlineOverlay.Controls.Add(lblOfflineTitle);
            offlineOverlay.Controls.Add(lblOfflineDesc);
            offlineOverlay.Controls.Add(btnOverlayDiscover);
            offlineOverlay.Controls.Add(btnOverlaySettings);
            offlineOverlay.Controls.Add(btnOverlayRetry);
            offlineOverlay.Resize += delegate { LayoutOverlays(); };

            contentPanel.Controls.Add(loadingOverlay);
            contentPanel.Controls.Add(offlineOverlay);

            Controls.Add(contentPanel);
            Controls.Add(headerPanel);

            animTimer = new System.Windows.Forms.Timer();
            animTimer.Interval = 15;
            animTimer.Tick += OnAnimationTick;

            blurCheckTimer = new System.Windows.Forms.Timer();
            blurCheckTimer.Interval = 160;
            blurCheckTimer.Tick += delegate
            {
                blurCheckTimer.Stop();
                if (!expanded || !config.AutoHideOnBlur || animating) return;
                if (IsForegroundOwnedByWidget()) return;
                Form active = Form.ActiveForm;
                if (active == null)
                {
                    Collapse();
                }
            };

            gcTimer = new System.Windows.Forms.Timer();
            gcTimer.Interval = 600;
            gcTimer.Tick += delegate
            {
                gcTimer.Stop();
                if (!expanded && webView == null)
                {
                    GC.Collect();
                    GC.WaitForPendingFinalizers();
                }
            };

            Deactivate += delegate
            {
                if (expanded && config.AutoHideOnBlur)
                {
                    blurCheckTimer.Stop();
                    blurCheckTimer.Start();
                }
            };

            UpdatePinVisual();
            UpdateCollapseArrow();
            ApplyDockPadding();
            LayoutOverlays();
        }

        private int ScalePx(int px)
        {
            return (int)Math.Round(px * dpiScale);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW
                return cp;
            }
        }

        private bool IsForegroundOwnedByWidget()
        {
            try
            {
                IntPtr fg = NativeMethods.GetForegroundWindow();
                if (fg == IntPtr.Zero) return false;
                if (fg == Handle || (handleForm != null && fg == handleForm.Handle)) return true;

                uint fgPid;
                NativeMethods.GetWindowThreadProcessId(fg, out fgPid);
                if (fgPid == (uint)Process.GetCurrentProcess().Id)
                {
                    return true;
                }

                IntPtr cur = fg;
                for (int i = 0; i < 8 && cur != IntPtr.Zero; i++)
                {
                    IntPtr owner = NativeMethods.GetWindow(cur, NativeMethods.GW_OWNER);
                    IntPtr parent = NativeMethods.GetParent(cur);
                    IntPtr next = owner != IntPtr.Zero ? owner : parent;
                    if (next == IntPtr.Zero) break;
                    if (next == Handle || (handleForm != null && next == handleForm.Handle)) return true;
                    cur = next;
                }
            }
            catch
            {
                // Ignore Win32 window query errors
            }
            return false;
        }

        private void LayoutOverlays()
        {
            int cw = Math.Max(200, loadingOverlay.Width);
            int ch = Math.Max(200, loadingOverlay.Height);
            int cy = Math.Max(40, (ch - ScalePx(60)) / 2);
            lblLoadingTitle.SetBounds(ScalePx(16), cy, cw - ScalePx(32), ScalePx(28));
            lblLoadingSub.SetBounds(ScalePx(16), cy + ScalePx(30), cw - ScalePx(32), ScalePx(22));

            int ow = Math.Max(200, offlineOverlay.Width);
            int padX = ScalePx(24);
            int contentW = Math.Max(180, ow - padX * 2);
            int btnW = Math.Min(ScalePx(300), contentW);
            lblOfflineTitle.SetBounds(padX, ScalePx(64), contentW, ScalePx(30));
            lblOfflineDesc.SetBounds(padX, ScalePx(100), contentW, ScalePx(64));
            btnOverlayDiscover.SetBounds(padX, ScalePx(176), btnW, ScalePx(38));
            btnOverlaySettings.SetBounds(padX, ScalePx(224), btnW, ScalePx(36));
            btnOverlayRetry.SetBounds(padX, ScalePx(268), btnW, ScalePx(36));
        }

        private Button MakeHeaderButton(string text, string tipText)
        {
            Button b = new Button();
            b.Text = text;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.FlatAppearance.MouseOverBackColor = Color.FromArgb(30, 41, 59);
            b.ForeColor = Color.FromArgb(203, 213, 225);
            b.BackColor = Color.Transparent;
            b.Font = new Font("Segoe UI Symbol", 9.0f, FontStyle.Regular);
            b.Size = new Size(ScalePx(28), ScalePx(26));
            b.Margin = new Padding(1, 0, 1, 0);
            b.Cursor = Cursors.Hand;
            b.TabStop = false;
            toolTip.SetToolTip(b, tipText);
            return b;
        }

        private static Button MakeActionButton(string text, Color back, Color fore)
        {
            Button b = new Button();
            b.Text = text;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.BackColor = back;
            b.ForeColor = fore;
            b.Font = new Font("Segoe UI", 9.0f, FontStyle.Bold);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private static string FormatHostLabel(string url)
        {
            Uri u;
            if (Uri.TryCreate(url, UriKind.Absolute, out u))
            {
                return u.Host;
            }
            return url;
        }

        private void ApplyDockPadding()
        {
            if (config.Edge == "left")
            {
                Padding = new Padding(1, 1, resizeGripWidth, 1);
            }
            else
            {
                Padding = new Padding(resizeGripWidth, 1, 1, 1);
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            NativeMethods.RegisterHotKey(Handle, 1, NativeMethods.MOD_CONTROL | NativeMethods.MOD_ALT, NativeMethods.VK_K);
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            try
            {
                NativeMethods.UnregisterHotKey(Handle, 1);
            }
            catch
            {
                // Ignore
            }
            base.OnHandleDestroyed(e);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == NativeMethods.WM_HOTKEY && m.WParam.ToInt32() == 1)
            {
                EventHandler handler = ToggleHotkeyPressed;
                if (handler != null) handler(this, EventArgs.Empty);
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            using (Pen borderPen = new Pen(Color.FromArgb(51, 65, 85), 1.5f))
            {
                e.Graphics.DrawRectangle(borderPen, 0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (resizingWidth)
            {
                Point curr = PointToScreen(e.Location);
                int dx = curr.X - resizeStartScreen.X;
                int logicalDx = (int)Math.Round(dx / dpiScale);
                int newLogicalW = config.Edge == "right" ? (int)Math.Round(resizeStartWidth / dpiScale) - logicalDx : (int)Math.Round(resizeStartWidth / dpiScale) + logicalDx;
                if (newLogicalW < 380) newLogicalW = 380;
                if (newLogicalW > 680) newLogicalW = 680;
                config.PanelWidth = newLogicalW;

                int physW = ScalePx(newLogicalW);
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                if (config.Edge == "right")
                {
                    Bounds = new Rectangle(wa.Right - physW, Top, physW, Height);
                }
                else
                {
                    Bounds = new Rectangle(wa.Left, Top, physW, Height);
                }
                return;
            }

            bool onGrip = IsOnResizeGrip(e.Location);
            Cursor = onGrip ? Cursors.SizeWE : Cursors.Default;
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left && IsOnResizeGrip(e.Location))
            {
                resizingWidth = true;
                resizeStartScreen = PointToScreen(e.Location);
                resizeStartWidth = Width;
                Capture = true;
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (resizingWidth)
            {
                resizingWidth = false;
                Capture = false;
                config.Save();
            }
        }

        private bool IsOnResizeGrip(Point p)
        {
            if (config.Edge == "right")
            {
                return p.X <= resizeGripWidth + ScalePx(2);
            }
            return p.X >= Width - resizeGripWidth - ScalePx(2);
        }

        private async void EnsureWebViewStartedAsync()
        {
            if (!expanded || webView != null) return;

            int session = ++webViewSessionId;
            webViewReady = false;
            HideOfflineOverlay();
            lblLoadingSub.Text = "Conectando con " + FormatHostLabel(config.ServerUrl) + "...";
            loadingOverlay.Visible = true;
            loadingOverlay.BringToFront();

            WebView2 wv = new WebView2();
            wv.Dock = DockStyle.Fill;
            wv.DefaultBackgroundColor = Color.FromArgb(11, 15, 23);
            webView = wv;
            contentPanel.Controls.Add(wv);
            loadingOverlay.BringToFront();

            try
            {
                string userDataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "KobraS1Widget",
                    "WebView2");
                Directory.CreateDirectory(userDataDir);

                CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
                if (session != webViewSessionId || !expanded || IsDisposed || wv.IsDisposed)
                {
                    DisposeWebViewInstance(wv);
                    return;
                }

                await wv.EnsureCoreWebView2Async(env);
                if (session != webViewSessionId || !expanded || IsDisposed || wv.IsDisposed)
                {
                    DisposeWebViewInstance(wv);
                    return;
                }

                wv.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                wv.CoreWebView2.Settings.AreDevToolsEnabled = false;
                wv.CoreWebView2.Settings.IsStatusBarEnabled = false;
                wv.CoreWebView2.Settings.IsZoomControlEnabled = false;

                await wv.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(WidgetInjectJs);
                if (session != webViewSessionId || !expanded || IsDisposed || wv.IsDisposed)
                {
                    DisposeWebViewInstance(wv);
                    return;
                }

                wv.CoreWebView2.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args)
                {
                    if (string.IsNullOrWhiteSpace(args.Uri)) return;
                    args.Handled = true;
                    try
                    {
                        Process.Start(new ProcessStartInfo(args.Uri) { UseShellExecute = true });
                    }
                    catch
                    {
                        // Ignore launch failure
                    }
                };

                wv.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args)
                {
                    if (session != webViewSessionId || webView != wv) return;
                    loadingOverlay.Visible = false;
                    if (!args.IsSuccess && args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    {
                        ShowOfflineOverlay(
                            string.Format("No se pudo abrir {0} ({1}).\nComprueba que Kobra S1 Hub esté activo en la tablet.",
                                config.ServerUrl,
                                args.WebErrorStatus));
                    }
                    else if (args.IsSuccess)
                    {
                        HideOfflineOverlay();
                    }
                };

                webViewReady = true;
                NavigateToTablet();
            }
            catch (Exception ex)
            {
                if (session == webViewSessionId && !IsDisposed)
                {
                    loadingOverlay.Visible = false;
                    ShowOfflineOverlay("Error iniciando WebView2:\n" + ex.Message);
                }
            }
        }

        private void DestroyWebView()
        {
            webViewSessionId++;
            webViewReady = false;
            loadingOverlay.Visible = false;
            offlineOverlay.Visible = false;

            WebView2 wv = webView;
            webView = null;
            if (wv != null)
            {
                DisposeWebViewInstance(wv);
            }

            gcTimer.Stop();
            gcTimer.Start();
        }

        private void DisposeWebViewInstance(WebView2 wv)
        {
            if (wv == null) return;
            try
            {
                if (contentPanel.Controls.Contains(wv))
                {
                    contentPanel.Controls.Remove(wv);
                }
            }
            catch
            {
                // Ignore
            }
            try
            {
                if (!wv.IsDisposed)
                {
                    wv.Dispose();
                }
            }
            catch
            {
                // Ignore
            }
        }

        public void NavigateToTablet()
        {
            lblServerIp.Text = FormatHostLabel(config.ServerUrl);
            HideOfflineOverlay();
            if (!expanded || webView == null || !webViewReady || webView.CoreWebView2 == null) return;
            string url = config.ServerUrl.TrimEnd('/') + "/?widget=1";
            webView.CoreWebView2.Navigate(url);
        }

        public void ShowOfflineOverlay(string description)
        {
            loadingOverlay.Visible = false;
            lblOfflineDesc.Text = description;
            btnOverlayDiscover.Enabled = true;
            btnOverlayDiscover.Text = "🔍 Buscar Tablet automáticamente";
            offlineOverlay.Visible = true;
            offlineOverlay.BringToFront();
        }

        public void HideOfflineOverlay()
        {
            offlineOverlay.Visible = false;
        }

        public void ResetDiscoverButton()
        {
            btnOverlayDiscover.Enabled = true;
            btnOverlayDiscover.Text = "🔍 Buscar Tablet automáticamente";
        }

        public void UpdateStatus(PrinterSnapshot snap)
        {
            lastSnapshot = snap ?? new PrinterSnapshot();
            lblServerIp.Text = FormatHostLabel(config.ServerUrl);
            dotPanel.Invalidate();
        }

        private Color GetStatusColor()
        {
            if (lastSnapshot != null && lastSnapshot.Alert != null) return Color.FromArgb(239, 68, 68);
            if (lastSnapshot == null || !lastSnapshot.ServerReachable || !lastSnapshot.Connected) return Color.FromArgb(100, 116, 139);
            switch (lastSnapshot.Status)
            {
                case "printing": return Color.FromArgb(34, 197, 94);
                case "paused":
                case "heating":
                case "leveling": return Color.FromArgb(245, 158, 11);
                case "finished":
                case "ready": return Color.FromArgb(56, 189, 248);
                default: return Color.FromArgb(100, 116, 139);
            }
        }

        private void UpdatePinVisual()
        {
            btnPin.ForeColor = config.TopMost ? Color.FromArgb(56, 189, 248) : Color.FromArgb(100, 116, 139);
        }

        private void UpdateCollapseArrow()
        {
            btnCollapse.Text = config.Edge == "right" ? "❯" : "❮";
        }

        public void RefreshPinAndSettings()
        {
            TopMost = config.TopMost;
            UpdatePinVisual();
            UpdateCollapseArrow();
            ApplyDockPadding();
        }

        public void ToggleEdge()
        {
            config.Edge = config.Edge == "right" ? "left" : "right";
            config.Save();
            ApplyDockPadding();
            UpdateCollapseArrow();
            SnapLayoutImmediate();
            if (onConfigChanged != null) onConfigChanged();
        }

        public void SnapLayoutImmediate()
        {
            animTimer.Stop();
            animating = false;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int margin = ScalePx(10);
            int drawerTop = wa.Top + margin;
            int drawerHeight = Math.Max(ScalePx(400), wa.Height - margin * 2);
            int drawerWidth = Math.Min(ScalePx(config.PanelWidth), Math.Max(ScalePx(360), wa.Width - ScalePx(40)));

            if (expanded)
            {
                int left = config.Edge == "right" ? wa.Right - drawerWidth : wa.Left;
                Bounds = new Rectangle(left, drawerTop, drawerWidth, drawerHeight);
                if (!Visible) Show();
                handleForm.Hide();
            }
            else
            {
                int hiddenLeft = config.Edge == "right" ? wa.Right + 4 : wa.Left - drawerWidth - 4;
                Bounds = new Rectangle(hiddenLeft, drawerTop, drawerWidth, drawerHeight);
                if (Visible) Hide();
                PositionCollapsedHandle();
                if (!handleForm.Visible) handleForm.Show();
            }
        }

        public void PositionCollapsedHandle()
        {
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int avail = Math.Max(1, wa.Height - handleForm.Height);
            int y = wa.Top + (int)Math.Round(config.TabTopRatio * avail);
            int minTop = wa.Top + ScalePx(12);
            int maxTop = Math.Max(minTop, wa.Bottom - handleForm.Height - ScalePx(12));
            if (y < minTop) y = minTop;
            if (y > maxTop) y = maxTop;

            int x = config.Edge == "right" ? wa.Right - handleForm.Width : wa.Left;
            handleForm.Location = new Point(x, y);
            handleForm.UpdateView(lastSnapshot, config.Edge);
        }

        public void Toggle()
        {
            if (expanded) Collapse(); else Expand();
        }

        public void Expand()
        {
            if (expanded && !animating) return;
            gcTimer.Stop();
            handleForm.Hide();

            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int margin = ScalePx(10);
            int drawerTop = wa.Top + margin;
            int drawerHeight = Math.Max(ScalePx(400), wa.Height - margin * 2);
            int drawerWidth = Math.Min(ScalePx(config.PanelWidth), Math.Max(ScalePx(360), wa.Width - ScalePx(40)));

            int offscreenLeft = config.Edge == "right" ? wa.Right : wa.Left - drawerWidth;
            int targetLeft = config.Edge == "right" ? wa.Right - drawerWidth : wa.Left;

            if (!Visible)
            {
                Bounds = new Rectangle(offscreenLeft, drawerTop, drawerWidth, drawerHeight);
                Show();
            }
            else
            {
                Height = drawerHeight;
                Top = drawerTop;
                Width = drawerWidth;
            }

            TopMost = config.TopMost;
            Activate();
            StartAnimation(true, Left, targetLeft);
            EnsureWebViewStartedAsync();
        }

        public void Collapse()
        {
            if (!expanded && !animating) return;
            webViewSessionId++;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            int targetLeft = config.Edge == "right" ? wa.Right + 4 : wa.Left - Width - 4;
            StartAnimation(false, Left, targetLeft);
        }

        private void StartAnimation(bool targetExpanded, int startLeft, int endLeft)
        {
            animTargetExpanded = targetExpanded;
            expanded = targetExpanded;
            animStartLeft = startLeft;
            animEndLeft = endLeft;
            animStartUtc = DateTime.UtcNow;
            animating = true;
            animTimer.Start();
        }

        private void OnAnimationTick(object sender, EventArgs e)
        {
            double elapsedMs = (DateTime.UtcNow - animStartUtc).TotalMilliseconds;
            const double durationMs = 165.0;
            double t = elapsedMs / durationMs;
            if (t >= 1.0)
            {
                animTimer.Stop();
                animating = false;
                Left = animEndLeft;
                if (!animTargetExpanded)
                {
                    Hide();
                    DestroyWebView();
                    PositionCollapsedHandle();
                    handleForm.Show();
                }
                return;
            }

            double ease = 1.0 - Math.Pow(1.0 - t, 3.0);
            Left = animStartLeft + (int)Math.Round((animEndLeft - animStartLeft) * ease);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                animTimer.Stop();
                animTimer.Dispose();
                blurCheckTimer.Stop();
                blurCheckTimer.Dispose();
                gcTimer.Stop();
                gcTimer.Dispose();
                toolTip.Dispose();
                DestroyWebView();
            }
            base.Dispose(disposing);
        }
    }

    internal sealed class ServerSettingsDialog : Form
    {
        private readonly TabletClient tabletClient;
        private readonly TextBox txtUrl;
        private readonly Button btnScan;
        private readonly Label lblStatus;
        private readonly Button btnSave;
        private readonly Button btnCancel;

        public string SelectedServerUrl
        {
            get { return WidgetConfig.NormalizeServerUrl(txtUrl.Text); }
        }

        public ServerSettingsDialog(string currentUrl, TabletClient client)
        {
            tabletClient = client;

            Text = "Conexión con Tablet Kobra S1";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            TopMost = true;
            Size = new Size(420, 230);
            BackColor = Color.FromArgb(15, 23, 42);
            ForeColor = Color.FromArgb(241, 245, 249);
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            Label lblPrompt = new Label();
            lblPrompt.Text = "Dirección o IP de la tablet Lenovo Tab M10 (puerto 3456):";
            lblPrompt.Location = new Point(18, 16);
            lblPrompt.Size = new Size(370, 22);

            txtUrl = new TextBox();
            txtUrl.Text = currentUrl;
            txtUrl.Location = new Point(18, 44);
            txtUrl.Size = new Size(368, 28);
            txtUrl.BackColor = Color.FromArgb(30, 41, 59);
            txtUrl.ForeColor = Color.White;
            txtUrl.BorderStyle = BorderStyle.FixedSingle;

            btnScan = new Button();
            btnScan.Text = "🔍 Buscar Tablet en la red";
            btnScan.Location = new Point(18, 84);
            btnScan.Size = new Size(210, 32);
            btnScan.FlatStyle = FlatStyle.Flat;
            btnScan.FlatAppearance.BorderSize = 0;
            btnScan.BackColor = Color.FromArgb(30, 58, 138);
            btnScan.ForeColor = Color.White;
            btnScan.Cursor = Cursors.Hand;
            btnScan.Click += OnScanClicked;

            lblStatus = new Label();
            lblStatus.Text = "";
            lblStatus.ForeColor = Color.FromArgb(148, 163, 184);
            lblStatus.Location = new Point(18, 122);
            lblStatus.Size = new Size(368, 22);

            btnSave = new Button();
            btnSave.Text = "Guardar y conectar";
            btnSave.DialogResult = DialogResult.OK;
            btnSave.Location = new Point(146, 152);
            btnSave.Size = new Size(140, 32);
            btnSave.FlatStyle = FlatStyle.Flat;
            btnSave.FlatAppearance.BorderSize = 0;
            btnSave.BackColor = Color.FromArgb(14, 165, 233);
            btnSave.ForeColor = Color.White;
            btnSave.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
            btnSave.Cursor = Cursors.Hand;

            btnCancel = new Button();
            btnCancel.Text = "Cancelar";
            btnCancel.DialogResult = DialogResult.Cancel;
            btnCancel.Location = new Point(294, 152);
            btnCancel.Size = new Size(92, 32);
            btnCancel.FlatStyle = FlatStyle.Flat;
            btnCancel.FlatAppearance.BorderSize = 0;
            btnCancel.BackColor = Color.FromArgb(51, 65, 85);
            btnCancel.ForeColor = Color.White;
            btnCancel.Cursor = Cursors.Hand;

            Controls.Add(lblPrompt);
            Controls.Add(txtUrl);
            Controls.Add(btnScan);
            Controls.Add(lblStatus);
            Controls.Add(btnSave);
            Controls.Add(btnCancel);

            AcceptButton = btnSave;
            CancelButton = btnCancel;
        }

        private async void OnScanClicked(object sender, EventArgs e)
        {
            btnScan.Enabled = false;
            btnSave.Enabled = false;
            lblStatus.ForeColor = Color.FromArgb(56, 189, 248);
            lblStatus.Text = "Buscando servidor Kobra S1 en la red local...";
            try
            {
                string found = await tabletClient.DiscoverTabletAsync(txtUrl.Text);
                if (!string.IsNullOrEmpty(found))
                {
                    txtUrl.Text = found;
                    lblStatus.ForeColor = Color.FromArgb(34, 197, 94);
                    lblStatus.Text = "Encontrada: " + found;
                }
                else
                {
                    lblStatus.ForeColor = Color.FromArgb(245, 158, 11);
                    lblStatus.Text = "No encontrada. Abre Kobra S1 Hub en la tablet e introduce su IP.";
                }
            }
            catch
            {
                lblStatus.ForeColor = Color.FromArgb(239, 68, 68);
                lblStatus.Text = "Error buscando en la red.";
            }
            finally
            {
                btnScan.Enabled = true;
                btnSave.Enabled = true;
            }
        }
    }

    internal sealed class WidgetApplicationContext : ApplicationContext
    {
        private readonly WidgetConfig config;
        private readonly TabletClient tabletClient;
        private readonly EdgeHandleForm handleForm;
        private readonly SideDrawerForm drawerForm;
        private readonly NotifyIcon trayIcon;
        private readonly Icon trayIconHandle;
        private readonly IntPtr trayRawHIcon;
        private readonly System.Windows.Forms.Timer pollTimer;
        private readonly SynchronizationContext uiSync;

        private readonly ToolStripMenuItem menuToggle;
        private readonly ToolStripMenuItem menuEdgeRight;
        private readonly ToolStripMenuItem menuEdgeLeft;
        private readonly ToolStripMenuItem menuTopMost;
        private readonly ToolStripMenuItem menuAutoHide;
        private readonly ToolStripMenuItem menuAutoStart;
        private readonly ToolStripMenuItem menuStatusHeader;

        private EventWaitHandle toggleEvent;
        private Thread toggleListenerThread;
        private volatile bool exiting;
        private bool pollingNow;
        private bool triedAutoDiscovery;
        private string lastAlertIdNotified;
        private string lastPrinterStatus;

        public WidgetApplicationContext(string toggleEventName, bool startExpanded)
        {
            uiSync = SynchronizationContext.Current ?? new WindowsFormsSynchronizationContext();
            config = WidgetConfig.Load();
            if (!config.AutoStartInitialized)
            {
                WidgetConfig.SetAutoStart(true);
                config.AutoStartInitialized = true;
                config.Save();
            }

            tabletClient = new TabletClient();

            handleForm = new EdgeHandleForm(
                delegate { ToggleDrawer(); },
                delegate(double ratio)
                {
                    config.TabTopRatio = ratio;
                    config.Save();
                    if (!drawerForm.IsExpanded)
                    {
                        drawerForm.PositionCollapsedHandle();
                    }
                });

            drawerForm = new SideDrawerForm(
                config,
                handleForm,
                SyncMenuChecks,
                async delegate { await DiscoverAndConnectAsync(); },
                OpenServerSettings,
                OpenInBrowser);

            drawerForm.ToggleHotkeyPressed += delegate { ToggleDrawer(); };

            trayIconHandle = CreateTrayIcon(out trayRawHIcon);
            trayIcon = new NotifyIcon();
            trayIcon.Icon = trayIconHandle;
            trayIcon.Text = "Kobra S1 Widget";
            trayIcon.Visible = true;
            trayIcon.MouseClick += delegate(object s, MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Left)
                {
                    ToggleDrawer();
                }
            };

            ContextMenuStrip menu = new ContextMenuStrip();
            menuStatusHeader = new ToolStripMenuItem("Kobra S1 · Conectando...");
            menuStatusHeader.Enabled = false;

            menuToggle = new ToolStripMenuItem("Abrir panel lateral (Ctrl+Alt+K)");
            menuToggle.Font = new Font(menuToggle.Font, FontStyle.Bold);
            menuToggle.Click += delegate { ToggleDrawer(); };

            menuEdgeRight = new ToolStripMenuItem("Borde derecho");
            menuEdgeRight.Click += delegate { SetEdge("right"); };

            menuEdgeLeft = new ToolStripMenuItem("Borde izquierdo");
            menuEdgeLeft.Click += delegate { SetEdge("left"); };

            ToolStripMenuItem sideMenu = new ToolStripMenuItem("Posición en pantalla");
            sideMenu.DropDownItems.Add(menuEdgeRight);
            sideMenu.DropDownItems.Add(menuEdgeLeft);

            menuTopMost = new ToolStripMenuItem("Siempre encima");
            menuTopMost.Click += delegate
            {
                config.TopMost = !config.TopMost;
                config.Save();
                drawerForm.RefreshPinAndSettings();
                SyncMenuChecks();
            };

            menuAutoHide = new ToolStripMenuItem("Plegar al clicar fuera");
            menuAutoHide.Click += delegate
            {
                config.AutoHideOnBlur = !config.AutoHideOnBlur;
                config.Save();
                SyncMenuChecks();
            };

            ToolStripMenuItem menuSearch = new ToolStripMenuItem("Buscar Tablet / Cambiar IP...");
            menuSearch.Click += delegate { OpenServerSettings(); };

            ToolStripMenuItem menuBrowser = new ToolStripMenuItem("Abrir en navegador");
            menuBrowser.Click += delegate { OpenInBrowser(); };

            menuAutoStart = new ToolStripMenuItem("Iniciar con Windows");
            menuAutoStart.Click += delegate
            {
                bool next = !WidgetConfig.IsAutoStartEnabled();
                WidgetConfig.SetAutoStart(next);
                config.AutoStartInitialized = true;
                config.Save();
                SyncMenuChecks();
            };

            ToolStripMenuItem menuExit = new ToolStripMenuItem("Salir");
            menuExit.Click += delegate { ExitApp(); };

            menu.Items.Add(menuStatusHeader);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(menuToggle);
            menu.Items.Add(sideMenu);
            menu.Items.Add(menuTopMost);
            menu.Items.Add(menuAutoHide);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(menuSearch);
            menu.Items.Add(menuBrowser);
            menu.Items.Add(menuAutoStart);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(menuExit);

            trayIcon.ContextMenuStrip = menu;
            SyncMenuChecks();

            drawerForm.SnapLayoutImmediate();
            if (startExpanded)
            {
                drawerForm.Expand();
            }

            StartToggleEventListener(toggleEventName);

            pollTimer = new System.Windows.Forms.Timer();
            pollTimer.Interval = 4000;
            pollTimer.Tick += async delegate { await PollOnceAsync(); };
            pollTimer.Start();

            Task initialPoll = PollOnceAsync();
        }

        private void StartToggleEventListener(string toggleEventName)
        {
            try
            {
                toggleEvent = new EventWaitHandle(false, EventResetMode.AutoReset, toggleEventName);
                toggleListenerThread = new Thread(delegate()
                {
                    while (!exiting)
                    {
                        try
                        {
                            if (toggleEvent.WaitOne(1000))
                            {
                                if (exiting) break;
                                uiSync.Post(delegate { ToggleDrawer(); }, null);
                            }
                        }
                        catch
                        {
                            break;
                        }
                    }
                });
                toggleListenerThread.IsBackground = true;
                toggleListenerThread.Start();
            }
            catch
            {
                // Non-fatal
            }
        }

        private async Task PollOnceAsync()
        {
            if (pollingNow || exiting) return;
            pollingNow = true;
            try
            {
                PrinterSnapshot snap = await tabletClient.FetchStateAsync(config.ServerUrl);
                if (!snap.ServerReachable && !triedAutoDiscovery)
                {
                    triedAutoDiscovery = true;
                    string found = await tabletClient.DiscoverTabletAsync(config.ServerUrl);
                    if (!string.IsNullOrEmpty(found))
                    {
                        bool changed = !string.Equals(found, config.ServerUrl, StringComparison.OrdinalIgnoreCase);
                        config.ServerUrl = found;
                        config.Save();
                        if (changed)
                        {
                            drawerForm.NavigateToTablet();
                        }
                        snap = await tabletClient.FetchStateAsync(config.ServerUrl);
                    }
                }

                ApplySnapshot(snap);
            }
            catch
            {
                // Ignore transient poll error
            }
            finally
            {
                pollingNow = false;
            }
        }

        private void ApplySnapshot(PrinterSnapshot snap)
        {
            drawerForm.UpdateStatus(snap);
            handleForm.UpdateView(snap, config.Edge);

            bool activeState = drawerForm.IsExpanded ||
                (snap.Connected && (snap.Status == "printing" || snap.Status == "paused" ||
                                    snap.Status == "heating" || snap.Status == "leveling"));
            int desiredInterval = activeState ? 4000 : 8000;
            if (pollTimer.Interval != desiredInterval)
            {
                pollTimer.Interval = desiredInterval;
            }

            if (!snap.ServerReachable)
            {
                menuStatusHeader.Text = "Tablet sin conexión (" + config.ServerUrl + ")";
                trayIcon.Text = "Kobra S1 · Tablet sin conexión";
            }
            else if (snap.Alert != null)
            {
                menuStatusHeader.Text = "⚠ " + snap.Alert.Title;
                trayIcon.Text = TruncateTrayText("Kobra S1 · ⚠ " + snap.Alert.Title);
                if (!string.Equals(snap.Alert.Id, lastAlertIdNotified, StringComparison.Ordinal))
                {
                    lastAlertIdNotified = snap.Alert.Id;
                    string body = !string.IsNullOrEmpty(snap.Alert.Hint) ? snap.Alert.Hint : snap.Alert.Title;
                    trayIcon.ShowBalloonTip(7000, "Kobra S1: " + snap.Alert.Title, body, ToolTipIcon.Warning);
                }
            }
            else
            {
                lastAlertIdNotified = null;
                string label = PrinterSnapshot.StatusLabelEs(snap.Status);
                if (snap.Connected && (snap.Status == "printing" || snap.Status == "paused" || snap.Status == "heating"))
                {
                    string rem = snap.RemainMin > 0 ? (" · " + PrinterSnapshot.FormatShortDuration(snap.RemainMin)) : "";
                    string summary = string.Format("Kobra S1 · {0} {1}%{2}", label, snap.Progress, rem);
                    menuStatusHeader.Text = summary;
                    trayIcon.Text = TruncateTrayText(summary);
                }
                else
                {
                    string summary = "Kobra S1 · " + label;
                    menuStatusHeader.Text = summary;
                    trayIcon.Text = TruncateTrayText(summary);
                }

                if (lastPrinterStatus == "printing" && snap.Status == "finished")
                {
                    trayIcon.ShowBalloonTip(7000, "Kobra S1 · Impresión finalizada", "¡Tu pieza ha terminado de imprimirse!", ToolTipIcon.Info);
                }
            }

            lastPrinterStatus = snap.Status;
        }

        private static string TruncateTrayText(string s)
        {
            if (string.IsNullOrEmpty(s)) return "Kobra S1 Widget";
            return s.Length <= 63 ? s : s.Substring(0, 60) + "...";
        }

        private void ToggleDrawer()
        {
            drawerForm.Toggle();
            SyncMenuChecks();
        }

        private void SetEdge(string targetEdge)
        {
            if (string.Equals(config.Edge, targetEdge, StringComparison.OrdinalIgnoreCase)) return;
            drawerForm.ToggleEdge();
            SyncMenuChecks();
        }

        private async Task DiscoverAndConnectAsync()
        {
            string found = await tabletClient.DiscoverTabletAsync(config.ServerUrl);
            if (!string.IsNullOrEmpty(found))
            {
                config.ServerUrl = found;
                config.Save();
                drawerForm.NavigateToTablet();
                await PollOnceAsync();
            }
            else
            {
                drawerForm.ResetDiscoverButton();
                drawerForm.ShowOfflineOverlay(
                    "No se encontró el servidor Kobra S1 en la red local.\n" +
                    "Abre la app en la Lenovo Tab M10 o introduce su IP manualmente.");
            }
        }

        private void OpenServerSettings()
        {
            using (ServerSettingsDialog dlg = new ServerSettingsDialog(config.ServerUrl, tabletClient))
            {
                if (dlg.ShowDialog() == DialogResult.OK)
                {
                    config.ServerUrl = dlg.SelectedServerUrl;
                    config.Save();
                    triedAutoDiscovery = false;
                    drawerForm.NavigateToTablet();
                    Task unused = PollOnceAsync();
                }
            }
        }

        private void OpenInBrowser()
        {
            try
            {
                Process.Start(new ProcessStartInfo(config.ServerUrl) { UseShellExecute = true });
            }
            catch
            {
                // Ignore
            }
        }

        private void SyncMenuChecks()
        {
            menuEdgeRight.Checked = config.Edge == "right";
            menuEdgeLeft.Checked = config.Edge == "left";
            menuTopMost.Checked = config.TopMost;
            menuAutoHide.Checked = config.AutoHideOnBlur;
            menuAutoStart.Checked = WidgetConfig.IsAutoStartEnabled();
            menuToggle.Text = drawerForm.IsExpanded
                ? "Plegar panel lateral (Ctrl+Alt+K)"
                : "Abrir panel lateral (Ctrl+Alt+K)";
        }

        private static Icon CreateTrayIcon(out IntPtr rawHIcon)
        {
            using (Bitmap bmp = new Bitmap(32, 32))
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);

                using (SolidBrush bg = new SolidBrush(Color.FromArgb(14, 165, 233)))
                {
                    g.FillEllipse(bg, 1, 1, 30, 30);
                }
                using (Pen frame = new Pen(Color.White, 2.2f))
                {
                    g.DrawRectangle(frame, 8, 8, 16, 15);
                    g.DrawLine(frame, 10, 23, 22, 23);
                    g.DrawLine(frame, 16, 10, 16, 17);
                    g.DrawLine(frame, 13, 17, 19, 17);
                }

                rawHIcon = bmp.GetHicon();
                return Icon.FromHandle(rawHIcon);
            }
        }

        private void ExitApp()
        {
            exiting = true;
            pollTimer.Stop();
            pollTimer.Dispose();

            if (toggleEvent != null)
            {
                try { toggleEvent.Set(); } catch { }
                toggleEvent.Dispose();
            }

            trayIcon.Visible = false;
            trayIcon.Dispose();
            if (trayIconHandle != null) trayIconHandle.Dispose();
            if (trayRawHIcon != IntPtr.Zero) NativeMethods.DestroyIcon(trayRawHIcon);

            handleForm.Close();
            handleForm.Dispose();
            drawerForm.Close();
            drawerForm.Dispose();
            tabletClient.Dispose();

            ExitThread();
        }
    }
}
