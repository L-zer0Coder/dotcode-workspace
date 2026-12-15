using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class DotCodeWindow : Form
{
    private const string DotHome = "https://chatgpt.com/dots";
    private readonly Uri board;
    private readonly SplitContainer split = new SplitContainer();
    private readonly Label dotStatus = new Label();
    private readonly WebView2 projects = new WebView2 { Dock = DockStyle.Fill };
    private readonly WebView2 dot = new WebView2 { Dock = DockStyle.Fill };
    private Button toggleLeft;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [STAThread]
    private static int Main(string[] args)
    {
        Uri local;
        if (args.Length > 0 && args[0] == "--self-test")
            return SelfTest();
        if (args.Length != 1 || !Uri.TryCreate(args[0], UriKind.Absolute, out local) ||
            local.Scheme != "http" || local.Host != "127.0.0.1" || local.Port < 17316 ||
            local.Port > 17325 || local.PathAndQuery != "/" || local.UserInfo != "" || local.Fragment != "")
            return 2;
        try { SetProcessDPIAware(); } catch { }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new DotCodeWindow(local, DotHome));
        return 0;
    }

    private DotCodeWindow(Uri local, string dotHome)
    {
        board = local;
        var leftStart = new Uri(board, "/?shell=dual").AbsoluteUri;

        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "DotCode · 双栏预览";
        Font = new Font("Microsoft YaHei UI", 9F);
        MinimumSize = new Size(920, 600);
        Size = new Size(1440, 900);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.White;

        split.Dock = DockStyle.Fill;
        split.BorderStyle = BorderStyle.None;
        split.SplitterWidth = 5;
        split.BackColor = Color.FromArgb(229, 229, 229);
        split.Panel1.BackColor = Color.White;
        split.Panel2.BackColor = Color.White;
        Controls.Add(split);

        var dotBar = new FlowLayoutPanel
        {
            Dock = DockStyle.Top,
            Height = 40,
            WrapContents = false,
            Padding = new Padding(8, 5, 8, 0),
            BackColor = Color.White,
        };
        var divider = new Panel
        {
            Dock = DockStyle.Top,
            Height = 1,
            BackColor = Color.FromArgb(229, 229, 229),
        };

        toggleLeft = FlatButton("‹ 收起左栏", delegate
        {
            split.Panel1Collapsed = !split.Panel1Collapsed;
            toggleLeft.Text = split.Panel1Collapsed ? "› 展开左栏" : "‹ 收起左栏";
        });
        var dotTitle = new Label
        {
            Text = "官方 Dot · chatgpt.com",
            AutoSize = true,
            Padding = new Padding(8, 6, 8, 0),
            ForeColor = Color.FromArgb(93, 93, 93),
        };
        dotStatus.AutoSize = true;
        dotStatus.Padding = new Padding(8, 6, 0, 0);
        dotStatus.ForeColor = Color.FromArgb(143, 143, 143);
        dotStatus.Text = "正在连接…";

        dotBar.Controls.Add(toggleLeft);
        dotBar.Controls.Add(dotTitle);
        dotBar.Controls.Add(FlatButton("主页", delegate { LoadView(dot, dotHome); }));
        dotBar.Controls.Add(FlatButton("刷新", delegate { if (dot.CoreWebView2 != null) dot.CoreWebView2.Reload(); }));
        dotBar.Controls.Add(dotStatus);

        split.Panel1.Controls.Add(projects);
        split.Panel2.Controls.Add(dot);
        split.Panel2.Controls.Add(divider);
        split.Panel2.Controls.Add(dotBar);

        Shown += async delegate
        {
            ShowBoth();
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DotCode", "WebView2");
            await Task.WhenAll(
                InstallView(projects, Path.Combine(data, "Projects"), leftStart, false),
                InstallView(dot, Path.Combine(data, "OfficialDot"), dotHome, true));
        };
    }

    private void ShowBoth()
    {
        split.Panel1Collapsed = false;
        if (toggleLeft != null) toggleLeft.Text = "‹ 收起左栏";
        split.SplitterDistance = Math.Max(420, Math.Min(680, (int)(ClientSize.Width * 0.44)));
    }

    private static Button FlatButton(string text, Action action)
    {
        var b = new Button
        {
            Text = text,
            AutoSize = true,
            Height = 28,
            Margin = new Padding(2, 0, 2, 0),
            Padding = new Padding(6, 0, 6, 0),
            FlatStyle = FlatStyle.Flat,
            BackColor = Color.White,
            ForeColor = Color.FromArgb(13, 13, 13),
            Cursor = Cursors.Hand,
        };
        b.FlatAppearance.BorderColor = Color.FromArgb(229, 229, 229);
        b.FlatAppearance.MouseOverBackColor = Color.FromArgb(240, 240, 240);
        b.FlatAppearance.MouseDownBackColor = Color.FromArgb(229, 229, 229);
        b.Click += delegate { action(); };
        return b;
    }

    private static void LoadView(WebView2 view, string target)
    {
        if (view.CoreWebView2 != null) view.CoreWebView2.Navigate(target);
    }

    private static bool CanNavigate(string url, Uri local, bool official)
    {
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.UserInfo != "") return false;
        if (!official) return u.Scheme == local.Scheme && u.Host == local.Host && u.Port == local.Port;
        if (u.Scheme != "https" || !u.IsDefaultPort) return false;
        return u.Host == "chatgpt.com" || u.Host == "auth.openai.com" || u.Host == "auth0.openai.com";
    }

    private async Task InstallView(WebView2 view, string profile, string address, bool official)
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed || view.IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed || view.IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                if (CanNavigate(e.Uri, board, official))
                {
                    if (official) dotStatus.Text = "正在连接…";
                    return;
                }
                e.Cancel = true;
                if (official) dotStatus.Text = "该链接未在聊天窗打开。";
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                if (e.IsUserInitiated && CanNavigate(e.Uri, board, official))
                    core.Navigate(e.Uri);
            };
            core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
            {
                if (official) dotStatus.Text = e.IsSuccess ? "" : "页面未加载，点「主页」或「刷新」重试。";
            };
            core.Navigate(address);
        }
        catch (Exception)
        {
            if (IsDisposed || view.IsDisposed) return;
            if (official) dotStatus.Text = "聊天窗无法启动，请检查 WebView2 Runtime。";
            view.Visible = false;
            var label = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(93, 93, 93),
                Text = "无法启动 Microsoft Edge WebView2。\n关闭窗口后可以直接用 DotCode.cmd 打开本机工作台。",
            };
            view.Parent.Controls.Add(label);
            label.SendToBack();
        }
    }

    private static int SelfTest()
    {
        var local = new Uri("http://127.0.0.1:17316/");
        if (!CanNavigate(DotHome, local, true) ||
            !CanNavigate("https://auth.openai.com/log-in", local, true) ||
            !CanNavigate("http://127.0.0.1:17316/?shell=dual", local, false) ||
            !CanNavigate("http://127.0.0.1:17316/tasks", local, false) ||
            CanNavigate("https://chatgpt.com.evil.test/dots", local, true) ||
            CanNavigate("http://127.0.0.1:17316/", local, true) ||
            CanNavigate("https://chatgpt.com/dots", local, false) ||
            CanNavigate("https://user@chatgpt.com/dots", local, true) ||
            CanNavigate("http://127.0.0.1:17317/", local, false) ||
            CanNavigate("file:///C:/data.txt", local, true)) return 1;
        return 0;
    }
}
