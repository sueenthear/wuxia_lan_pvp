using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace WuxiaLauncher
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] args)
        {
            // 内置自检钩子：--qr-test <text> <out.png> 用于离线自动化校验纯 C# 二维码编码正确性
            if (args != null && args.Length >= 3 && args[0] == "--qr-test")
            {
                using (Bitmap bmp = QrCodeGen.RenderBitmap(args[1], 320, 4))
                {
                    bmp.Save(args[2], System.Drawing.Imaging.ImageFormat.Png);
                }
                return 0;
            }

            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
            return 0;
        }
    }

    internal sealed class LauncherForm : Form
    {
        private const string REPO_URL = "https://github.com/sueenthear/wuxia_lan_pvp";
        private const string RELEASES_URL = "https://github.com/sueenthear/wuxia_lan_pvp/releases";

        private static readonly Color ColBg = Color.FromArgb(10, 15, 26);
        private static readonly Color ColCard = Color.FromArgb(17, 25, 42);
        private static readonly Color ColInput = Color.FromArgb(12, 18, 31);
        private static readonly Color ColBorder = Color.FromArgb(46, 66, 94);
        private static readonly Color ColGold = Color.FromArgb(255, 230, 155);
        private static readonly Color ColJade = Color.FromArgb(110, 245, 221);
        private static readonly Color ColText = Color.FromArgb(236, 233, 224);
        private static readonly Color ColMuted = Color.FromArgb(156, 178, 198);
        private static readonly Color ColCrimson = Color.FromArgb(154, 38, 38);
        private static readonly Color ColJadeBtn = Color.FromArgb(24, 92, 89);
        private static readonly Color ColSubtleBtn = Color.FromArgb(28, 40, 62);

        private readonly string baseDir;
        private readonly string nodeExe;
        private readonly string serverJs;
        private readonly string launcherJs;
        private readonly string versionFile;
        private readonly string configFile;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();

        // 顶部导航与状态
        private Button btnTabServer;
        private Button btnTabUpdate;
        private Label lblTopStatus;
        private Panel pnlServerPage;
        private Panel pnlUpdatePage;

        // 服务页控件
        private TextBox txtPort;
        private Button btnToggleServer;
        private Button btnOpenLocalGame;
        private ListView lvNics;
        private PictureBox pbQr;
        private Label lblQrTitle;
        private Label lblQrUrl;
        private Label lblClientsHeader;
        private ListView lvClients;
        private Button btnKickClient;
        private TextBox txtServerLog;

        // 更新页控件
        private Label lblLocalVersion;
        private TextBox txtProxy;
        private TextBox txtMirror;
        private Button btnSaveCfg;
        private Button btnTestCloud;
        private Button btnSyncCloud;
        private TextBox txtUpdateLog;

        // 运行时状态
        private Process serverProc;
        private Process syncProc;
        private int activePort = 3600;
        private bool serverRunning = false;
        private bool syncBusy = false;
        private System.Windows.Forms.Timer pollTimer;
        private volatile bool pollInFlight = false;
        private Bitmap currentQrBitmap;
        private string selectedNicUrl = "";

        private sealed class NicItem
        {
            public string Kind;
            public string Name;
            public string Ip;
            public string Url;
        }

        public LauncherForm()
        {
            baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            nodeExe = Path.Combine(baseDir, "node.exe");
            serverJs = Path.Combine(baseDir, "server.js");
            launcherJs = Path.Combine(baseDir, "launcher.js");
            versionFile = Path.Combine(baseDir, "version.json");
            configFile = Path.Combine(baseDir, "launcher-config.json");

            Text = "剑影无双 · 局域网对弈控制台 (launcher_v2)";
            Size = new Size(980, 720);
            MinimumSize = new Size(880, 640);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = ColBg;
            ForeColor = ColText;
            Font = new Font("Microsoft YaHei UI", 9.5f);

            BuildUi();
            LoadConfigToUi();
            RefreshLocalVersionUi();
            RefreshNicListLocal();

            pollTimer = new System.Windows.Forms.Timer();
            pollTimer.Interval = 1500;
            pollTimer.Tick += (s, e) => PollClientsAsync();
            pollTimer.Start();

            Shown += (s, e) =>
            {
                // 启动窗口后自动尝试拉起本地 60Hz 服务端，让玩家开箱即可扫码联机
                if (File.Exists(nodeExe) && File.Exists(serverJs))
                {
                    StartServerProcess();
                }
                else
                {
                    AppendServerLog("[提示] 未在程序目录检测到 node.exe 或 server.js，请确认已完整解压压缩包。");
                }
            };

            FormClosing += (s, e) =>
            {
                try { pollTimer.Stop(); } catch { }
                StopServerProcess(true);
                KillProcessSafe(syncProc);
                if (currentQrBitmap != null) { currentQrBitmap.Dispose(); currentQrBitmap = null; }
            };
        }

        private void BuildUi()
        {
            // 顶部导航栏
            Panel header = new Panel
            {
                Dock = DockStyle.Top,
                Height = 58,
                BackColor = Color.FromArgb(14, 21, 36),
                Padding = new Padding(16, 10, 16, 10)
            };

            Label lblLogo = new Label
            {
                Text = "剑 影 无 双",
                Font = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold),
                ForeColor = ColGold,
                AutoSize = true,
                Location = new Point(16, 13)
            };
            header.Controls.Add(lblLogo);

            btnTabServer = MakeNavButton("服务与用户", 148);
            btnTabServer.Click += (s, e) => SwitchTab(0);
            header.Controls.Add(btnTabServer);

            btnTabUpdate = MakeNavButton("版本与更新", 268);
            btnTabUpdate.Click += (s, e) => SwitchTab(1);
            header.Controls.Add(btnTabUpdate);

            lblTopStatus = new Label
            {
                Text = "○ 服务端未启动",
                ForeColor = ColMuted,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                Dock = DockStyle.Right,
                Width = 460,
                TextAlign = ContentAlignment.MiddleRight
            };
            header.Controls.Add(lblTopStatus);

            Panel divider = new Panel { Dock = DockStyle.Top, Height = 1, BackColor = ColBorder };

            // 主体容器
            Panel host = new Panel { Dock = DockStyle.Fill, BackColor = ColBg, Padding = new Padding(14) };

            pnlServerPage = BuildServerPage();
            pnlUpdatePage = BuildUpdatePage();
            pnlServerPage.Dock = DockStyle.Fill;
            pnlUpdatePage.Dock = DockStyle.Fill;
            host.Controls.Add(pnlServerPage);
            host.Controls.Add(pnlUpdatePage);

            Controls.Add(host);
            Controls.Add(divider);
            Controls.Add(header);

            SwitchTab(0);
        }

        private Button MakeNavButton(string text, int x)
        {
            Button b = new Button
            {
                Text = text,
                Location = new Point(x, 11),
                Size = new Size(110, 35),
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Microsoft YaHei UI", 9.8f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            b.FlatAppearance.BorderSize = 1;
            return b;
        }

        private Button MakeBtn(string text, Color bg, Color fg, Color border)
        {
            Button b = new Button
            {
                Text = text,
                BackColor = bg,
                ForeColor = fg,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Microsoft YaHei UI", 9.2f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            b.FlatAppearance.BorderColor = border;
            b.FlatAppearance.BorderSize = 1;
            return b;
        }

        private void SwitchTab(int idx)
        {
            bool isSrv = (idx == 0);
            pnlServerPage.Visible = isSrv;
            pnlUpdatePage.Visible = !isSrv;

            btnTabServer.BackColor = isSrv ? Color.FromArgb(26, 40, 66) : ColBg;
            btnTabServer.ForeColor = isSrv ? ColGold : ColMuted;
            btnTabServer.FlatAppearance.BorderColor = isSrv ? ColGold : ColBorder;

            btnTabUpdate.BackColor = !isSrv ? Color.FromArgb(26, 40, 66) : ColBg;
            btnTabUpdate.ForeColor = !isSrv ? ColGold : ColMuted;
            btnTabUpdate.FlatAppearance.BorderColor = !isSrv ? ColGold : ColBorder;

            if (!isSrv) RefreshLocalVersionUi();
        }

        // =====================================================================
        // Tab 0：服务控制 + 网卡二维码 + 已接入用户监控与踢出 + 实时日志
        // =====================================================================
        private Panel BuildServerPage()
        {
            Panel page = new Panel { BackColor = ColBg };

            // 1. 顶部服务启停控制条
            Panel ctrlBar = new Panel
            {
                Dock = DockStyle.Top,
                Height = 56,
                BackColor = ColCard,
                Padding = new Padding(12, 10, 12, 10)
            };

            Label lblPort = new Label
            {
                Text = "监听端口：",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(14, 18)
            };
            ctrlBar.Controls.Add(lblPort);

            txtPort = new TextBox
            {
                Text = "3600",
                BackColor = ColInput,
                ForeColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Consolas", 11f, FontStyle.Bold),
                TextAlign = HorizontalAlignment.Center,
                Location = new Point(92, 14),
                Size = new Size(76, 28)
            };
            ctrlBar.Controls.Add(txtPort);

            btnToggleServer = MakeBtn("启动 60Hz 服务端", ColJadeBtn, Color.FromArgb(230, 255, 250), ColJade);
            btnToggleServer.Location = new Point(180, 11);
            btnToggleServer.Size = new Size(155, 34);
            btnToggleServer.Click += (s, e) =>
            {
                if (serverRunning) StopServerProcess(false);
                else StartServerProcess();
            };
            ctrlBar.Controls.Add(btnToggleServer);

            btnOpenLocalGame = MakeBtn("浏览器打开本机游戏", ColCrimson, Color.FromArgb(255, 246, 223), ColGold);
            btnOpenLocalGame.Location = new Point(348, 11);
            btnOpenLocalGame.Size = new Size(168, 34);
            btnOpenLocalGame.Click += (s, e) => OpenLocalGameInBrowser();
            ctrlBar.Controls.Add(btnOpenLocalGame);

            Button btnRefreshAll = MakeBtn("刷新网卡与用户", ColSubtleBtn, ColJade, ColBorder);
            btnRefreshAll.Location = new Point(528, 11);
            btnRefreshAll.Size = new Size(134, 34);
            btnRefreshAll.Click += (s, e) =>
            {
                RefreshNicListLocal();
                PollClientsAsync();
            };
            ctrlBar.Controls.Add(btnRefreshAll);

            // 2. 中间区：左网卡表 + 右二维码卡片
            Panel midPanel = new Panel
            {
                Dock = DockStyle.Top,
                Height = 258,
                BackColor = ColBg,
                Padding = new Padding(0, 10, 0, 10)
            };

            // 右侧二维码展示卡片（固定宽度 285）
            Panel qrCard = new Panel
            {
                Dock = DockStyle.Right,
                Width = 286,
                BackColor = ColCard,
                Padding = new Padding(12)
            };

            lblQrTitle = new Label
            {
                Text = "网卡链接二维码",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                Dock = DockStyle.Top,
                Height = 22,
                TextAlign = ContentAlignment.MiddleCenter
            };

            pbQr = new PictureBox
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(255, 253, 245),
                SizeMode = PictureBoxSizeMode.Zoom,
                Padding = new Padding(4)
            };

            lblQrUrl = new Label
            {
                Text = "选择左侧网卡生成二维码",
                ForeColor = ColJade,
                Font = new Font("Consolas", 9.2f, FontStyle.Bold),
                Dock = DockStyle.Bottom,
                Height = 36,
                TextAlign = ContentAlignment.MiddleCenter
            };

            qrCard.Controls.Add(pbQr);
            qrCard.Controls.Add(lblQrUrl);
            qrCard.Controls.Add(lblQrTitle);

            Panel midSpacer = new Panel { Dock = DockStyle.Right, Width = 10, BackColor = ColBg };

            // 左侧网卡表卡片
            Panel nicCard = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = ColCard,
                Padding = new Padding(12)
            };

            Panel nicTop = new Panel { Dock = DockStyle.Top, Height = 32, Padding = new Padding(0, 2, 0, 4) };
            Button btnCopyNic = MakeBtn("复制选中地址", ColSubtleBtn, ColGold, ColBorder);
            btnCopyNic.Dock = DockStyle.Right;
            btnCopyNic.Width = 108;
            btnCopyNic.Click += (s, e) => CopySelectedNicUrl();
            nicTop.Controls.Add(btnCopyNic);

            Label lblNicHdr = new Label
            {
                Text = "局域网网卡地址（点击切换右侧二维码，供好友扫码）",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 9.4f, FontStyle.Bold),
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft
            };
            nicTop.Controls.Add(lblNicHdr);

            lvNics = new ListView
            {
                Dock = DockStyle.Fill,
                View = View.Details,
                FullRowSelect = true,
                HideSelection = false,
                MultiSelect = false,
                BackColor = ColInput,
                ForeColor = ColText,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Microsoft YaHei UI", 9.2f)
            };
            lvNics.Columns.Add("网络类型", 92);
            lvNics.Columns.Add("网卡名称", 160);
            lvNics.Columns.Add("局域网访问链接", 250);
            lvNics.SelectedIndexChanged += (s, e) =>
            {
                if (lvNics.SelectedItems.Count > 0)
                {
                    NicItem ni = lvNics.SelectedItems[0].Tag as NicItem;
                    if (ni != null) UpdateQrPreview(ni);
                }
            };
            lvNics.DoubleClick += (s, e) => CopySelectedNicUrl();

            nicCard.Controls.Add(lvNics);
            nicCard.Controls.Add(nicTop);

            midPanel.Controls.Add(nicCard);
            midPanel.Controls.Add(midSpacer);
            midPanel.Controls.Add(qrCard);

            // 3. 底部日志区（固定高度 106）
            Panel logCard = new Panel
            {
                Dock = DockStyle.Bottom,
                Height = 108,
                BackColor = ColCard,
                Padding = new Padding(10, 6, 10, 8)
            };

            Label lblLogTitle = new Label
            {
                Text = "服务端运行日志",
                ForeColor = ColMuted,
                Font = new Font("Microsoft YaHei UI", 8.8f, FontStyle.Bold),
                Dock = DockStyle.Top,
                Height = 20
            };

            txtServerLog = new TextBox
            {
                Dock = DockStyle.Fill,
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = ColInput,
                ForeColor = Color.FromArgb(182, 224, 214),
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Consolas", 8.8f)
            };
            logCard.Controls.Add(txtServerLog);
            logCard.Controls.Add(lblLogTitle);

            Panel botSpacer = new Panel { Dock = DockStyle.Bottom, Height = 10, BackColor = ColBg };

            // 4. 中下核心区：已接入用户监控与踢出
            Panel clientCard = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = ColCard,
                Padding = new Padding(12)
            };

            Panel clientTop = new Panel { Dock = DockStyle.Top, Height = 34, Padding = new Padding(0, 2, 0, 4) };
            btnKickClient = MakeBtn("踢出选中用户", ColCrimson, Color.FromArgb(255, 244, 220), ColGold);
            btnKickClient.Dock = DockStyle.Right;
            btnKickClient.Width = 118;
            btnKickClient.Click += (s, e) => KickSelectedClient();
            clientTop.Controls.Add(btnKickClient);

            lblClientsHeader = new Label
            {
                Text = "已接入用户监控（当前在线：0 人 · 房间：0 个）",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleLeft
            };
            clientTop.Controls.Add(lblClientsHeader);

            lvClients = new ListView
            {
                Dock = DockStyle.Fill,
                View = View.Details,
                FullRowSelect = true,
                HideSelection = false,
                MultiSelect = false,
                BackColor = ColInput,
                ForeColor = ColText,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Microsoft YaHei UI", 9.2f)
            };
            lvClients.Columns.Add("ID", 52);
            lvClients.Columns.Add("侠客名号", 125);
            lvClients.Columns.Add("当前状态", 180);
            lvClients.Columns.Add("兵器", 76);
            lvClients.Columns.Add("IP 地址", 130);
            lvClients.Columns.Add("设备信息", 220);
            lvClients.Columns.Add("在线时长", 86);

            clientCard.Controls.Add(lvClients);
            clientCard.Controls.Add(clientTop);

            page.Controls.Add(clientCard);
            page.Controls.Add(botSpacer);
            page.Controls.Add(logCard);
            page.Controls.Add(midPanel);
            page.Controls.Add(ctrlBar);

            return page;
        }

        // =====================================================================
        // Tab 1：版本信息 + 代理/镜像配置 + 云端连通性测试 + 一键云端热同步 + 仓库页
        // =====================================================================
        private Panel BuildUpdatePage()
        {
            Panel page = new Panel { BackColor = ColBg };

            // 1. 本地版本卡片
            Panel verCard = new Panel
            {
                Dock = DockStyle.Top,
                Height = 114,
                BackColor = ColCard,
                Padding = new Padding(14)
            };
            Label lblVerTitle = new Label
            {
                Text = "本地游戏代码提交版本 (version.json)",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold),
                Dock = DockStyle.Top,
                Height = 24
            };
            lblLocalVersion = new Label
            {
                Dock = DockStyle.Fill,
                ForeColor = ColJade,
                Font = new Font("Consolas", 9.8f),
                Padding = new Padding(0, 4, 0, 0)
            };
            verCard.Controls.Add(lblLocalVersion);
            verCard.Controls.Add(lblVerTitle);

            Panel sp1 = new Panel { Dock = DockStyle.Top, Height = 10, BackColor = ColBg };

            // 2. 代理与镜像配置 + 操作按钮卡片
            Panel cfgCard = new Panel
            {
                Dock = DockStyle.Top,
                Height = 176,
                BackColor = ColCard,
                Padding = new Padding(14)
            };

            Label lblCfgTitle = new Label
            {
                Text = "云端同步通道配置（支持 HTTP 代理或 GitHub 加速镜像）",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 10f, FontStyle.Bold),
                Location = new Point(14, 12),
                AutoSize = true
            };
            cfgCard.Controls.Add(lblCfgTitle);

            Label lblPx = new Label { Text = "HTTP 代理：", ForeColor = ColText, Location = new Point(14, 46), AutoSize = true };
            txtProxy = new TextBox
            {
                BackColor = ColInput,
                ForeColor = ColText,
                BorderStyle = BorderStyle.FixedSingle,
                Location = new Point(108, 43),
                Size = new Size(340, 26)
            };
            Label lblPxHint = new Label { Text = "例: http://127.0.0.1:7433（留空直连）", ForeColor = ColMuted, Location = new Point(458, 46), AutoSize = true };
            cfgCard.Controls.Add(lblPx);
            cfgCard.Controls.Add(txtProxy);
            cfgCard.Controls.Add(lblPxHint);

            Label lblMir = new Label { Text = "镜像前缀：", ForeColor = ColText, Location = new Point(14, 82), AutoSize = true };
            txtMirror = new TextBox
            {
                BackColor = ColInput,
                ForeColor = ColText,
                BorderStyle = BorderStyle.FixedSingle,
                Location = new Point(108, 79),
                Size = new Size(340, 26)
            };
            Button btnMDirect = MakeBtn("直连", ColSubtleBtn, ColGold, ColBorder);
            btnMDirect.Location = new Point(458, 78);
            btnMDirect.Size = new Size(64, 27);
            btnMDirect.Click += (s, e) => { txtMirror.Text = ""; };

            Button btnMProxy = MakeBtn("gh-proxy", ColSubtleBtn, ColJade, ColBorder);
            btnMProxy.Location = new Point(528, 78);
            btnMProxy.Size = new Size(88, 27);
            btnMProxy.Click += (s, e) => { txtMirror.Text = "https://gh-proxy.com/"; };

            Button btnMFast = MakeBtn("ghfast", ColSubtleBtn, ColJade, ColBorder);
            btnMFast.Location = new Point(622, 78);
            btnMFast.Size = new Size(78, 27);
            btnMFast.Click += (s, e) => { txtMirror.Text = "https://ghfast.top/"; };

            cfgCard.Controls.Add(lblMir);
            cfgCard.Controls.Add(txtMirror);
            cfgCard.Controls.Add(btnMDirect);
            cfgCard.Controls.Add(btnMProxy);
            cfgCard.Controls.Add(btnMFast);

            btnSaveCfg = MakeBtn("保存配置", ColSubtleBtn, ColText, ColBorder);
            btnSaveCfg.Location = new Point(14, 124);
            btnSaveCfg.Size = new Size(104, 34);
            btnSaveCfg.Click += (s, e) =>
            {
                SaveConfigFromUi();
                AppendUpdateLog("[配置] 已保存到 launcher-config.json。");
            };

            btnTestCloud = MakeBtn("测试云端连通性", ColJadeBtn, Color.FromArgb(232, 255, 250), ColJade);
            btnTestCloud.Location = new Point(128, 124);
            btnTestCloud.Size = new Size(146, 34);
            btnTestCloud.Click += (s, e) => RunCloudTestAsync();

            btnSyncCloud = MakeBtn("向云端同步更新", ColCrimson, Color.FromArgb(255, 246, 223), ColGold);
            btnSyncCloud.Location = new Point(284, 124);
            btnSyncCloud.Size = new Size(146, 34);
            btnSyncCloud.Click += (s, e) => RunCloudSyncAsync();

            Button btnRepo = MakeBtn("跳转 GitHub 仓库页", ColSubtleBtn, ColJade, ColJade);
            btnRepo.Location = new Point(448, 124);
            btnRepo.Size = new Size(156, 34);
            btnRepo.Click += (s, e) => OpenExternalUrl(REPO_URL);

            Button btnRel = MakeBtn("查看 Releases", ColSubtleBtn, ColGold, ColBorder);
            btnRel.Location = new Point(614, 124);
            btnRel.Size = new Size(124, 34);
            btnRel.Click += (s, e) => OpenExternalUrl(RELEASES_URL);

            cfgCard.Controls.Add(btnSaveCfg);
            cfgCard.Controls.Add(btnTestCloud);
            cfgCard.Controls.Add(btnSyncCloud);
            cfgCard.Controls.Add(btnRepo);
            cfgCard.Controls.Add(btnRel);

            Panel sp2 = new Panel { Dock = DockStyle.Top, Height = 10, BackColor = ColBg };

            // 3. 连通性与同步输出日志框
            Panel outCard = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = ColCard,
                Padding = new Padding(14)
            };
            Label lblOutTitle = new Label
            {
                Text = "云端连通性检测与热同步输出",
                ForeColor = ColGold,
                Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold),
                Dock = DockStyle.Top,
                Height = 24
            };
            txtUpdateLog = new TextBox
            {
                Dock = DockStyle.Fill,
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = ColInput,
                ForeColor = Color.FromArgb(215, 236, 232),
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Consolas", 9.5f),
                Text = "提示：建议先点击「测试云端连通性」确认延迟与云端最新提交，再点击「向云端同步更新」。\r\n"
            };
            outCard.Controls.Add(txtUpdateLog);
            outCard.Controls.Add(lblOutTitle);

            page.Controls.Add(outCard);
            page.Controls.Add(sp2);
            page.Controls.Add(cfgCard);
            page.Controls.Add(sp1);
            page.Controls.Add(verCard);

            return page;
        }

        // =====================================================================
        // 配置文件与本地版本读写
        // =====================================================================
        private Dictionary<string, object> ReadJsonDict(string filePath)
        {
            try
            {
                if (File.Exists(filePath))
                {
                    string raw = File.ReadAllText(filePath, Encoding.UTF8);
                    object obj = json.DeserializeObject(raw);
                    if (obj is Dictionary<string, object>) return (Dictionary<string, object>)obj;
                }
            }
            catch { }
            return new Dictionary<string, object>();
        }

        private string GetStr(Dictionary<string, object> d, string key, string fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null) return v.ToString();
            return fallback;
        }

        private int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            object v;
            if (d != null && d.TryGetValue(key, out v) && v != null)
            {
                int n;
                if (int.TryParse(v.ToString(), out n)) return n;
            }
            return fallback;
        }

        private void LoadConfigToUi()
        {
            Dictionary<string, object> cfg = ReadJsonDict(configFile);
            int port = GetInt(cfg, "port", 3600);
            if (port < 1024 || port > 65535) port = 3600;
            activePort = port;
            txtPort.Text = port.ToString();
            txtProxy.Text = GetStr(cfg, "proxy", "");
            txtMirror.Text = GetStr(cfg, "mirrorPrefix", "");
        }

        private void SaveConfigFromUi()
        {
            Dictionary<string, object> cfg = ReadJsonDict(configFile);
            int port = ParsePort();
            cfg["repo"] = GetStr(cfg, "repo", "sueenthear/wuxia_lan_pvp");
            cfg["branch"] = GetStr(cfg, "branch", "main");
            cfg["port"] = port;
            cfg["proxy"] = txtProxy.Text.Trim();
            cfg["mirrorPrefix"] = txtMirror.Text.Trim();
            File.WriteAllText(configFile, json.Serialize(cfg), new UTF8Encoding(false));
        }

        private int ParsePort()
        {
            int p;
            if (int.TryParse(txtPort.Text.Trim(), out p) && p >= 1024 && p <= 65535) return p;
            return 3600;
        }

        private void RefreshLocalVersionUi()
        {
            Dictionary<string, object> v = ReadJsonDict(versionFile);
            string shortCommit = GetStr(v, "shortCommit", "unknown");
            string fullCommit = GetStr(v, "commit", "unknown");
            string date = GetStr(v, "date", "");
            if (date.Length >= 19) date = date.Substring(0, 19).Replace('T', ' ');
            string msg = GetStr(v, "message", "未记录提交信息");
            string src = GetStr(v, "source", "release-bundle");
            lblLocalVersion.Text =
                "当前代码提交: " + shortCommit + "  (" + fullCommit + ")  [" + src + "]\r\n" +
                "提交时间: " + (string.IsNullOrEmpty(date) ? "-" : date) + "    启动器版本: launcher_v2\r\n" +
                "提交说明: " + msg;
        }

        // =====================================================================
        // 服务端进程管理
        // =====================================================================
        private void StartServerProcess()
        {
            if (serverRunning) return;
            if (!File.Exists(nodeExe) || !File.Exists(serverJs))
            {
                MessageBox.Show("未找到 node.exe 或 server.js，请确保启动器与游戏文件在同一目录。", "无法启动", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }

            SaveConfigFromUi();
            activePort = ParsePort();

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + serverJs + "\" " + activePort,
                    WorkingDirectory = baseDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8
                };

                Process p = new Process { StartInfo = psi, EnableRaisingEvents = true };
                p.OutputDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendServerLog(ev.Data); };
                p.ErrorDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendServerLog("[ERR] " + ev.Data); };
                p.Exited += (s, ev) =>
                {
                    SafeUi(() =>
                    {
                        if (serverProc == p)
                        {
                            serverRunning = false;
                            serverProc = null;
                            UpdateServerUiState(0, 0);
                            lvClients.Items.Clear();
                            AppendServerLog("[系统] 服务端进程已停止。");
                        }
                    });
                };

                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();

                serverProc = p;
                serverRunning = true;
                UpdateServerUiState(0, 0);
                RefreshNicListLocal();
                AppendServerLog("[系统] 已启动 60Hz 权威局域网服务端，监听端口 :" + activePort);
            }
            catch (Exception ex)
            {
                serverRunning = false;
                UpdateServerUiState(0, 0);
                AppendServerLog("[错误] 启动失败: " + ex.Message);
            }
        }

        private void StopServerProcess(bool silent)
        {
            Process p = serverProc;
            serverProc = null;
            serverRunning = false;
            KillProcessSafe(p);
            if (!silent)
            {
                UpdateServerUiState(0, 0);
                lvClients.Items.Clear();
                lblClientsHeader.Text = "已接入用户监控（服务端未启动）";
                AppendServerLog("[系统] 已停止本机服务端。");
            }
        }

        private static void KillProcessSafe(Process p)
        {
            if (p == null) return;
            try
            {
                if (!p.HasExited)
                {
                    p.Kill();
                    p.WaitForExit(1500);
                }
            }
            catch { }
            try { p.Dispose(); } catch { }
        }

        private void UpdateServerUiState(int clientCount, int roomCount)
        {
            txtPort.Enabled = !serverRunning;
            if (serverRunning)
            {
                btnToggleServer.Text = "停止服务端";
                btnToggleServer.BackColor = ColCrimson;
                btnToggleServer.ForeColor = Color.FromArgb(255, 244, 220);
                btnToggleServer.FlatAppearance.BorderColor = ColGold;
                lblTopStatus.Text = "● 服务端运行中  :" + activePort + "  ·  在线 " + clientCount + " 人  ·  房间 " + roomCount + " 个";
                lblTopStatus.ForeColor = ColJade;
            }
            else
            {
                btnToggleServer.Text = "启动 60Hz 服务端";
                btnToggleServer.BackColor = ColJadeBtn;
                btnToggleServer.ForeColor = Color.FromArgb(230, 255, 250);
                btnToggleServer.FlatAppearance.BorderColor = ColJade;
                lblTopStatus.Text = "○ 服务端未启动（点击启动即可建房联机）";
                lblTopStatus.ForeColor = ColMuted;
            }
        }

        private void OpenLocalGameInBrowser()
        {
            if (!serverRunning)
            {
                StartServerProcess();
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 700 };
                t.Tick += (s, e) =>
                {
                    t.Stop();
                    t.Dispose();
                    OpenExternalUrl("http://localhost:" + activePort);
                };
                t.Start();
            }
            else
            {
                OpenExternalUrl("http://localhost:" + activePort);
            }
        }

        private void OpenExternalUrl(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show("打开链接失败：" + ex.Message, "提示", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        // =====================================================================
        // 局域网网卡枚举与实时二维码生成
        // =====================================================================
        private static string ClassifyNic(string name, string desc, string ip)
        {
            string s = ((name ?? "") + " " + (desc ?? "")).ToLowerInvariant();
            if (s.Contains("wi-fi") || s.Contains("wifi") || s.Contains("wlan") || s.Contains("wireless") || s.Contains("无线"))
                return "Wi-Fi";
            if (s.Contains("vmware") || s.Contains("virtualbox") || s.Contains("vethernet") || s.Contains("hyper-v") || s.Contains("wsl") || s.Contains("virtual") || s.Contains("docker") || s.Contains("loopback"))
                return "虚拟网卡";
            if (s.Contains("tailscale") || s.Contains("zerotier") || s.Contains("wireguard") || s.Contains("clash") || s.Contains("tun") || s.Contains("tap") || s.Contains("vpn"))
                return "组网/VPN";
            if (ip.StartsWith("192.168.") || ip.StartsWith("10."))
                return "局域网/有线";
            return "网络接口";
        }

        private static int NicPriority(string kind)
        {
            if (kind == "Wi-Fi") return 1;
            if (kind == "局域网/有线") return 2;
            if (kind == "组网/VPN") return 3;
            if (kind == "网络接口") return 4;
            return 9;
        }

        private void RefreshNicListLocal()
        {
            int port = serverRunning ? activePort : ParsePort();
            List<NicItem> list = new List<NicItem>();
            try
            {
                foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    IPInterfaceProperties props = ni.GetIPProperties();
                    foreach (UnicastIPAddressInformation ua in props.UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        string ip = ua.Address.ToString();
                        if (ip.StartsWith("169.254.") || ip.StartsWith("127.")) continue;
                        string kind = ClassifyNic(ni.Name, ni.Description, ip);
                        list.Add(new NicItem
                        {
                            Kind = kind,
                            Name = ni.Name,
                            Ip = ip,
                            Url = "http://" + ip + ":" + port
                        });
                    }
                }
            }
            catch { }

            list.Sort((a, b) =>
            {
                int cmp = NicPriority(a.Kind).CompareTo(NicPriority(b.Kind));
                return cmp != 0 ? cmp : string.Compare(a.Ip, b.Ip, StringComparison.Ordinal);
            });

            // 保底补充本机地址
            list.Add(new NicItem
            {
                Kind = "本机环回",
                Name = "localhost",
                Ip = "127.0.0.1",
                Url = "http://127.0.0.1:" + port
            });

            string prevUrl = selectedNicUrl;
            lvNics.BeginUpdate();
            lvNics.Items.Clear();
            int selIdx = 0;
            for (int i = 0; i < list.Count; i++)
            {
                NicItem item = list[i];
                ListViewItem lvi = new ListViewItem(item.Kind);
                lvi.SubItems.Add(item.Name);
                lvi.SubItems.Add(item.Url);
                lvi.Tag = item;
                if (item.Kind == "Wi-Fi" || item.Kind == "局域网/有线") lvi.ForeColor = ColJade;
                else if (item.Kind == "虚拟网卡") lvi.ForeColor = ColMuted;
                lvNics.Items.Add(lvi);
                if (item.Url == prevUrl) selIdx = i;
            }
            lvNics.EndUpdate();

            if (lvNics.Items.Count > 0)
            {
                lvNics.Items[selIdx].Selected = true;
                NicItem chosen = lvNics.Items[selIdx].Tag as NicItem;
                if (chosen != null) UpdateQrPreview(chosen);
            }
        }

        private void UpdateQrPreview(NicItem item)
        {
            selectedNicUrl = item.Url;
            lblQrTitle.Text = item.Kind + " · " + item.Name;
            lblQrUrl.Text = item.Url;
            try
            {
                Bitmap bmp = QrCodeGen.RenderBitmap(item.Url, 220, 3);
                Bitmap old = currentQrBitmap;
                currentQrBitmap = bmp;
                pbQr.Image = bmp;
                if (old != null) old.Dispose();
            }
            catch (Exception ex)
            {
                lblQrUrl.Text = "二维码生成失败: " + ex.Message;
            }
        }

        private void CopySelectedNicUrl()
        {
            if (string.IsNullOrEmpty(selectedNicUrl)) return;
            try
            {
                Clipboard.SetText(selectedNicUrl);
                AppendServerLog("[剪贴板] 已复制链接：" + selectedNicUrl);
            }
            catch { }
        }

        // =====================================================================
        // 已接入用户实时监控（GET /api/clients）与踢出（POST /api/clients/kick）
        // =====================================================================
        private void PollClientsAsync()
        {
            if (!serverRunning || pollInFlight) return;
            pollInFlight = true;
            int port = activePort;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/clients");
                    req.Method = "GET";
                    req.Timeout = 1200;
                    req.Proxy = null;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    {
                        string body = sr.ReadToEnd();
                        Dictionary<string, object> root = json.DeserializeObject(body) as Dictionary<string, object>;
                        if (root != null)
                        {
                            SafeUi(() => RenderClients(root));
                        }
                    }
                }
                catch { }
                finally
                {
                    pollInFlight = false;
                }
            });
        }

        private static string FormatUptime(int sec)
        {
            if (sec < 60) return sec + "秒";
            int m = sec / 60;
            int s = sec % 60;
            if (m < 60) return m + "分" + s + "秒";
            return (m / 60) + "时" + (m % 60) + "分";
        }

        private void RenderClients(Dictionary<string, object> data)
        {
            if (!serverRunning) return;
            object[] clients = data.ContainsKey("clients") ? (data["clients"] as object[]) : null;
            object[] rooms = data.ContainsKey("rooms") ? (data["rooms"] as object[]) : null;
            int cCount = clients != null ? clients.Length : 0;
            int rCount = rooms != null ? rooms.Length : 0;

            UpdateServerUiState(cCount, rCount);
            lblClientsHeader.Text = "已接入用户监控（当前在线：" + cCount + " 人 · 活跃房间：" + rCount + " 个）";

            int prevSelectedId = 0;
            if (lvClients.SelectedItems.Count > 0 && lvClients.SelectedItems[0].Tag is int)
            {
                prevSelectedId = (int)lvClients.SelectedItems[0].Tag;
            }

            lvClients.BeginUpdate();
            lvClients.Items.Clear();
            if (clients != null)
            {
                foreach (object obj in clients)
                {
                    Dictionary<string, object> c = obj as Dictionary<string, object>;
                    if (c == null) continue;
                    int id = GetInt(c, "id", 0);
                    string name = GetStr(c, "name", "访客#" + id);
                    string status = GetStr(c, "status", "大厅待机");
                    string weapon = GetStr(c, "weapon", "-");
                    if (string.IsNullOrEmpty(weapon)) weapon = "-";
                    string ip = GetStr(c, "ip", "-");
                    string device = GetStr(c, "device", "未知设备");
                    int uptime = GetInt(c, "uptimeSec", 0);

                    ListViewItem lvi = new ListViewItem("#" + id);
                    lvi.SubItems.Add(name);
                    lvi.SubItems.Add(status);
                    lvi.SubItems.Add(weapon);
                    lvi.SubItems.Add(ip);
                    lvi.SubItems.Add(device);
                    lvi.SubItems.Add(FormatUptime(uptime));
                    lvi.Tag = id;
                    if (status.Contains("对战中")) lvi.ForeColor = ColJade;
                    else if (status.Contains("已准备")) lvi.ForeColor = ColGold;
                    if (id == prevSelectedId) lvi.Selected = true;
                    lvClients.Items.Add(lvi);
                }
            }
            lvClients.EndUpdate();
        }

        private void KickSelectedClient()
        {
            if (!serverRunning)
            {
                MessageBox.Show("服务端尚未启动。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (lvClients.SelectedItems.Count == 0)
            {
                MessageBox.Show("请先在列表中选中要踢出的用户。", "提示", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            ListViewItem item = lvClients.SelectedItems[0];
            int cid = (item.Tag is int) ? (int)item.Tag : 0;
            string name = item.SubItems.Count > 1 ? item.SubItems[1].Text : ("#" + cid);
            if (cid <= 0) return;

            DialogResult dr = MessageBox.Show(
                "确定将「" + name + " (#" + cid + ")」踢出本机局域网服务端吗？",
                "确认踢出用户",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question);
            if (dr != DialogResult.Yes) return;

            int port = activePort;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/clients/kick?id=" + cid);
                    req.Method = "POST";
                    req.ContentLength = 0;
                    req.Timeout = 2000;
                    req.Proxy = null;
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    {
                        sr.ReadToEnd();
                    }
                    SafeUi(() =>
                    {
                        AppendServerLog("[管理] 已踢出用户：" + name + " (#" + cid + ")");
                        PollClientsAsync();
                    });
                }
                catch (Exception ex)
                {
                    SafeUi(() => AppendServerLog("[管理] 踢出用户失败：" + ex.Message));
                }
            });
        }

        // =====================================================================
        // 云端连通性测试与一键云端同步（调用便携 node.exe launcher.js）
        // =====================================================================
        private void SetSyncBusy(bool busy)
        {
            syncBusy = busy;
            btnSaveCfg.Enabled = !busy;
            btnTestCloud.Enabled = !busy;
            btnSyncCloud.Enabled = !busy;
        }

        private void RunCloudTestAsync()
        {
            if (syncBusy) return;
            if (!File.Exists(nodeExe) || !File.Exists(launcherJs))
            {
                AppendUpdateLog("[错误] 缺少 node.exe 或 launcher.js。");
                return;
            }
            SaveConfigFromUi();
            SetSyncBusy(true);
            txtUpdateLog.Clear();
            AppendUpdateLog("正在测试云端连通性（GitHub 版本通道 + 代码包通道）...\r\n");

            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = nodeExe,
                        Arguments = "\"" + launcherJs + "\" --test",
                        WorkingDirectory = baseDir,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        StandardOutputEncoding = Encoding.UTF8,
                        StandardErrorEncoding = Encoding.UTF8
                    };
                    using (Process p = Process.Start(psi))
                    {
                        syncProc = p;
                        string stdout = p.StandardOutput.ReadToEnd();
                        string stderr = p.StandardError.ReadToEnd();
                        p.WaitForExit();
                        syncProc = null;

                        SafeUi(() =>
                        {
                            FormatCloudTestOutput(stdout, stderr);
                            SetSyncBusy(false);
                        });
                    }
                }
                catch (Exception ex)
                {
                    SafeUi(() =>
                    {
                        AppendUpdateLog("[异常] 连通性测试失败：" + ex.Message);
                        SetSyncBusy(false);
                    });
                }
            });
        }

        private void FormatCloudTestOutput(string stdout, string stderr)
        {
            try
            {
                Dictionary<string, object> obj = json.DeserializeObject(stdout) as Dictionary<string, object>;
                if (obj != null && obj.ContainsKey("cloud"))
                {
                    Dictionary<string, object> local = obj["local"] as Dictionary<string, object>;
                    Dictionary<string, object> cloud = obj["cloud"] as Dictionary<string, object>;
                    bool apiOk = cloud.ContainsKey("apiOk") && Convert.ToBoolean(cloud["apiOk"]);
                    bool zipOk = cloud.ContainsKey("zipOk") && Convert.ToBoolean(cloud["zipOk"]);
                    int apiMs = GetInt(cloud, "apiMs", 0);
                    int zipMs = GetInt(cloud, "zipMs", 0);
                    string err = GetStr(cloud, "error", "");
                    Dictionary<string, object> remote = cloud.ContainsKey("remoteCommit") ? (cloud["remoteCommit"] as Dictionary<string, object>) : null;

                    AppendUpdateLog("· 版本查询通道 : " + (apiOk ? ("✓ 连通 (" + apiMs + "ms)") : ("✕ 不可达 (" + apiMs + "ms)")));
                    AppendUpdateLog("· 代码包通道   : " + (zipOk ? ("✓ 连通 (" + zipMs + "ms)") : ("✕ 不可达 (" + zipMs + "ms)")));
                    if (remote != null)
                    {
                        string lCommit = GetStr(local, "commit", "");
                        string lShort = GetStr(local, "shortCommit", "unknown");
                        string rCommit = GetStr(remote, "commit", "");
                        string rShort = GetStr(remote, "shortCommit", "");
                        string rMsg = GetStr(remote, "message", "");
                        AppendUpdateLog("· 本地提交版本 : " + lShort);
                        AppendUpdateLog("· 云端最新提交 : " + rShort + " - " + rMsg);
                        AppendUpdateLog("· 版本对比结果 : " + (lCommit == rCommit ? "✓ 本地已是最新提交！" : "★ 发现云端新提交，可点击「向云端同步更新」！"));
                    }
                    else if (!string.IsNullOrEmpty(err))
                    {
                        AppendUpdateLog("· 失败原因     : " + err + "（可填写上方本地代理或点击加速镜像预设后重测）");
                    }
                    return;
                }
            }
            catch { }

            if (!string.IsNullOrEmpty(stdout)) AppendUpdateLog(stdout);
            if (!string.IsNullOrEmpty(stderr)) AppendUpdateLog("[ERR] " + stderr);
        }

        private void RunCloudSyncAsync()
        {
            if (syncBusy) return;
            if (!File.Exists(nodeExe) || !File.Exists(launcherJs))
            {
                AppendUpdateLog("[错误] 缺少 node.exe 或 launcher.js。");
                return;
            }
            SaveConfigFromUi();

            bool wasRunning = serverRunning;
            if (wasRunning)
            {
                StopServerProcess(false);
            }

            SetSyncBusy(true);
            txtUpdateLog.Clear();
            AppendUpdateLog("开始从云端同步最新游戏代码（同步前自动校验连通性）...\r\n");

            ThreadPool.QueueUserWorkItem(_ =>
            {
                int exitCode = -1;
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = nodeExe,
                        Arguments = "\"" + launcherJs + "\" --sync",
                        WorkingDirectory = baseDir,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        RedirectStandardOutput = true,
                        RedirectStandardError = true,
                        StandardOutputEncoding = Encoding.UTF8,
                        StandardErrorEncoding = Encoding.UTF8
                    };
                    using (Process p = new Process { StartInfo = psi })
                    {
                        p.OutputDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendUpdateLog(ev.Data); };
                        p.ErrorDataReceived += (s, ev) => { if (!string.IsNullOrEmpty(ev.Data)) AppendUpdateLog("[ERR] " + ev.Data); };
                        p.Start();
                        syncProc = p;
                        p.BeginOutputReadLine();
                        p.BeginErrorReadLine();
                        p.WaitForExit();
                        exitCode = p.ExitCode;
                        syncProc = null;
                    }
                }
                catch (Exception ex)
                {
                    AppendUpdateLog("[异常] 同步执行失败：" + ex.Message);
                }

                SafeUi(() =>
                {
                    SetSyncBusy(false);
                    RefreshLocalVersionUi();
                    if (exitCode == 0)
                    {
                        AppendUpdateLog("\r\n[完成] 云端代码热同步成功！");
                        if (wasRunning)
                        {
                            AppendUpdateLog("[系统] 正在自动重启 60Hz 服务端以生效新版本...");
                            StartServerProcess();
                        }
                    }
                    else
                    {
                        AppendUpdateLog("\r\n[中止] 同步未完成（退出码 " + exitCode + "），请检查代理或加速镜像配置。");
                        if (wasRunning) StartServerProcess();
                    }
                });
            });
        }

        // =====================================================================
        // 日志与跨线程安全更新
        // =====================================================================
        private void SafeUi(Action act)
        {
            if (IsDisposed) return;
            try
            {
                if (InvokeRequired) BeginInvoke(act);
                else act();
            }
            catch { }
        }

        private void AppendServerLog(string line)
        {
            SafeUi(() =>
            {
                if (txtServerLog.TextLength > 18000) txtServerLog.Clear();
                txtServerLog.AppendText(line + "\r\n");
            });
        }

        private void AppendUpdateLog(string line)
        {
            SafeUi(() =>
            {
                txtUpdateLog.AppendText(line + "\r\n");
            });
        }
    }
}
