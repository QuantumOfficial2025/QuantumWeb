// The QuantumWeb installer and uninstaller. One source, two programs:
// with the "app.zip" resource inside it installs, without it uninstalls.
// Built by scripts/release.js with the C# compiler that is part of Windows.
//   Setup:     /silent  /update  /dir=<folder>  /noregister  /profile=<name>
//   Uninstall: /silent  /data (also delete browsing data)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    public const string AppName = "QuantumWeb";
    public const string AppId = "app.quantumweb.browser";
    public static string[] Args;

    public static bool Has(string name) { return Args.Any(a => a.Equals("/" + name, StringComparison.OrdinalIgnoreCase)); }
    public static string Value(string name)
    {
        string start = "/" + name + "=";
        string hit = Args.FirstOrDefault(a => a.StartsWith(start, StringComparison.OrdinalIgnoreCase));
        return hit == null ? "" : hit.Substring(start.Length).Trim('"');
    }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        Args = args;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool installs = Assembly.GetExecutingAssembly().GetManifestResourceNames().Contains("app.zip");
        try { return installs ? Install() : Uninstall(); }
        catch (Exception e)
        {
            Log(e.ToString());
            if (!Has("silent")) MessageBox.Show(e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    public static void Log(string text) { try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "QuantumWeb-Setup.log"), DateTime.Now.ToString("s") + " " + text + Environment.NewLine); } catch { } }

    static int Install()
    {
        string dir = Value("dir");
        if (dir == "") dir = Installer.InstalledDir();
        if (dir == "") dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppName);
        if (Has("silent")) { Installer.Run(dir, false, !Has("noregister"), delegate { }); return 0; }
        SetupForm form = new SetupForm(dir, Has("update"));
        Application.Run(form);
        return form.Failed ? 1 : 0;
    }

    static int Uninstall()
    {
        string here = Path.GetDirectoryName(Application.ExecutablePath);
        string dir = Value("from");
        if (dir == "")
        {
            // A program can't delete itself, so a copy in the temporary folder does the work.
            string copy = Path.Combine(Path.GetTempPath(), "QuantumWeb-Uninstall-" + Process.GetCurrentProcess().Id + ".exe");
            File.Copy(Application.ExecutablePath, copy, true);
            // Not waited for: this file can only be deleted once this process has ended.
            Process.Start(new ProcessStartInfo(copy, "\"/from=" + here + "\"" + (Has("silent") ? " /silent" : "") + (Has("data") ? " /data" : "") + (Has("noregister") ? " /noregister" : "")) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
            return 0;
        }
        if (Has("silent")) { Installer.Remove(dir, Has("data"), !Has("noregister")); return 0; }
        RemoveForm form = new RemoveForm(dir);
        Application.Run(form);
        return form.Failed ? 1 : 0;
    }
}

static class Installer
{
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\QuantumWeb";
    const string ClientKey = @"Software\Clients\StartMenuInternet\QuantumWeb";
    const string HtmlKey = @"Software\Classes\QuantumWebHTML";

    public static string Version { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }

    public static string InstalledDir()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(UninstallKey))
        {
            string dir = k == null ? "" : (k.GetValue("InstallLocation") as string ?? "");
            return dir != "" && File.Exists(Path.Combine(dir, "QuantumWeb.exe")) ? dir : "";
        }
    }

    /// Copies of the browser that run from this folder, under any profile.
    public static bool IsRunning(string dir)
    {
        string exe = Path.Combine(dir, "QuantumWeb.exe");
        foreach (Process p in Process.GetProcessesByName("QuantumWeb"))
        {
            try { if (p.MainModule.FileName.Equals(exe, StringComparison.OrdinalIgnoreCase)) return true; } catch { }
        }
        return false;
    }

    static void Retry(Action work)
    {
        // Virus scanners like to hold on to new files for a moment.
        for (int i = 0; ; i++) { try { work(); return; } catch (Exception e) { if (i >= 20 || !(e is IOException || e is UnauthorizedAccessException)) throw; Thread.Sleep(250); } }
    }

    static string Inside(string root, string name)
    {
        string full = Path.GetFullPath(Path.Combine(root, name.Replace('/', '\\')));
        if (!full.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Bad file name in the installer: " + name);
        return full;
    }

    public static void Run(string folder, bool desktop, bool register, Action<int> progress)
    {
        string dir = Path.GetFullPath(folder).TrimEnd('\\');
        string list = Path.Combine(dir, "files.txt");
        if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any() && !File.Exists(list) && !File.Exists(Path.Combine(dir, "QuantumWeb.exe")))
            throw new Exception("The folder " + dir + " already has other files in it. Choose an empty folder.");
        if (IsRunning(dir)) throw new Exception("QuantumWeb is still open. Close it and try again.");

        // Unpack everything next to its destination first: if this fails, the installed copy is untouched.
        string staging = Path.Combine(dir, ".new");
        if (Directory.Exists(staging)) Directory.Delete(staging, true);
        Directory.CreateDirectory(staging);
        List<string> names = new List<string>();
        long bytes = 0;
        try
        {
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
            using (ZipArchive zip = new ZipArchive(source, ZipArchiveMode.Read))
            {
                long total = zip.Entries.Sum(e => e.Length);
                byte[] buffer = new byte[1 << 20];
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    string name = e.FullName.Replace('/', '\\');
                    if (name.StartsWith(".\\")) name = name.Substring(2);
                    if (name == "" || name.EndsWith("\\")) continue;
                    string file = Inside(staging, name);
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    using (Stream from = e.Open())
                    using (FileStream to = File.Create(file))
                    {
                        for (int n; (n = from.Read(buffer, 0, buffer.Length)) > 0; ) { to.Write(buffer, 0, n); bytes += n; progress((int)(bytes * 90 / Math.Max(1, total))); }
                    }
                    names.Add(name);
                }
            }
        }
        catch { try { Directory.Delete(staging, true); } catch { } throw; }

        DeleteListed(dir, names);
        foreach (string name in names)
        {
            string target = Inside(dir, name);
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            Retry(delegate { if (File.Exists(target)) File.Delete(target); File.Move(Inside(staging, name), target); });
        }
        File.WriteAllLines(list, names);
        Retry(delegate { Directory.Delete(staging, true); });
        progress(96);
        if (register) Register(dir, desktop, bytes);
        progress(100);
    }

    /// Remove only what an earlier Setup put there, plus unpacked updates. Files of the user stay.
    static void DeleteListed(string dir, List<string> replacedNow)
    {
        string updates = Path.Combine(dir, "resources", "updates");
        if (Directory.Exists(updates)) Retry(delegate { Directory.Delete(updates, true); });
        string list = Path.Combine(dir, "files.txt");
        HashSet<string> next = new HashSet<string>(replacedNow, StringComparer.OrdinalIgnoreCase);
        if (File.Exists(list))
        {
            string[] names = File.ReadAllLines(list);
            foreach (string name in names.Where(n => n != "" && !next.Contains(n))) { string file = Inside(dir, name); Retry(delegate { File.Delete(file); }); }
            File.Delete(list);
            IEnumerable<string> folders = names.SelectMany(Parents).Distinct(StringComparer.OrdinalIgnoreCase).OrderByDescending(n => n.Length);
            foreach (string name in folders) { string f = Inside(dir, name); if (Directory.Exists(f) && !Directory.EnumerateFileSystemEntries(f).Any()) Directory.Delete(f); }
        }
    }

    static IEnumerable<string> Parents(string name)
    {
        for (string p = Path.GetDirectoryName(name); !string.IsNullOrEmpty(p); p = Path.GetDirectoryName(p)) yield return p;
    }

    static string StartLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "QuantumWeb.lnk"); } }
    static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "QuantumWeb.lnk"); } }

    static void Set(string key, string name, object value) { using (RegistryKey k = Registry.CurrentUser.CreateSubKey(key)) k.SetValue(name, value); }

    static void Register(string dir, bool desktop, long bytes)
    {
        string exe = Path.Combine(dir, "QuantumWeb.exe");
        Shortcut.Create(StartLink, exe, dir);
        if (desktop) Shortcut.Create(DesktopLink, exe, dir);

        Set(UninstallKey, "DisplayName", "QuantumWeb");
        Set(UninstallKey, "DisplayVersion", Version);
        Set(UninstallKey, "Publisher", "QuantumWeb");
        Set(UninstallKey, "DisplayIcon", exe);
        Set(UninstallKey, "InstallLocation", dir);
        Set(UninstallKey, "UninstallString", "\"" + Path.Combine(dir, "Uninstall.exe") + "\"");
        Set(UninstallKey, "QuietUninstallString", "\"" + Path.Combine(dir, "Uninstall.exe") + "\" /silent");
        Set(UninstallKey, "EstimatedSize", (int)(bytes / 1024));
        Set(UninstallKey, "NoModify", 1);
        Set(UninstallKey, "NoRepair", 1);

        // This puts QuantumWeb in the list under Settings > Default apps. Windows leaves the choice to the user.
        string open = "\"" + exe + "\" \"%1\"";
        Set(HtmlKey, "", "Web page");
        Set(HtmlKey + @"\Application", "ApplicationName", "QuantumWeb");
        Set(HtmlKey + @"\DefaultIcon", "", exe + ",0");
        Set(HtmlKey + @"\shell\open\command", "", open);
        Set(ClientKey, "", "QuantumWeb");
        Set(ClientKey + @"\DefaultIcon", "", exe + ",0");
        Set(ClientKey + @"\shell\open\command", "", "\"" + exe + "\"");
        string caps = ClientKey + @"\Capabilities";
        Set(caps, "ApplicationName", "QuantumWeb");
        Set(caps, "ApplicationDescription", "A web browser you can take apart.");
        Set(caps, "ApplicationIcon", exe + ",0");
        Set(caps + @"\StartMenu", "StartMenuInternet", "QuantumWeb");
        foreach (string kind in new[] { ".htm", ".html", ".pdf", ".svg" }) Set(caps + @"\FileAssociations", kind, "QuantumWebHTML");
        foreach (string kind in new[] { "http", "https" }) Set(caps + @"\URLAssociations", kind, "QuantumWebHTML");
        Set(@"Software\RegisteredApplications", "QuantumWeb", caps);
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
    }

    [DllImport("shell32.dll")] static extern void SHChangeNotify(int what, uint flags, IntPtr a, IntPtr b);

    public static void Remove(string folder, bool data, bool registered)
    {
        string dir = Path.GetFullPath(folder).TrimEnd('\\');
        if (!File.Exists(Path.Combine(dir, "files.txt"))) throw new Exception("QuantumWeb is not installed in " + dir + ".");
        if (IsRunning(dir)) throw new Exception("QuantumWeb is still open. Close it and try again.");
        Thread.Sleep(400); // the first uninstaller process is still closing
        DeleteListed(dir, new List<string>());
        if (Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any()) Retry(delegate { Directory.Delete(dir); });
        if (registered)
        {
            foreach (string link in new[] { StartLink, DesktopLink }) if (File.Exists(link) && dir.Equals(Path.GetDirectoryName(Shortcut.Target(link)), StringComparison.OrdinalIgnoreCase)) File.Delete(link);
            foreach (string key in new[] { UninstallKey, ClientKey, HtmlKey }) Registry.CurrentUser.DeleteSubKeyTree(key, false);
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", true)) if (k != null) k.DeleteValue("QuantumWeb", false);
            SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        }
        if (data)
        {
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            foreach (string name in new[] { "QuantumWeb", "QuantumWeb Profiles" }) { string d = Path.Combine(roaming, name); if (Directory.Exists(d)) Retry(delegate { Directory.Delete(d, true); }); }
        }
    }
}

/// Shortcuts carry the app's id, so Windows groups the window with its taskbar pin and names its notifications.
static class Shortcut
{
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr data, uint flags);
        void GetIDList(out IntPtr id); void SetIDList(IntPtr id);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int max); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short key); void SetHotkey(short key);
        void GetShowCmd(out int show); void SetShowCmd(int show);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int index); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }

    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey { public Guid Format; public uint Id; }
    [StructLayout(LayoutKind.Sequential)] struct PropVariant { public ushort Type; public ushort A, B, C; public IntPtr Value; public IntPtr More; }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    interface IPropertyStore
    {
        void GetCount(out uint count); void GetAt(uint index, out PropertyKey key); void GetValue(ref PropertyKey key, out PropVariant value);
        void SetValue(ref PropertyKey key, ref PropVariant value); void Commit();
    }

    public static void Create(string link, string exe, string dir)
    {
        IShellLinkW shell = (IShellLinkW)new ShellLink();
        shell.SetPath(exe);
        shell.SetWorkingDirectory(dir);
        shell.SetIconLocation(exe, 0);
        shell.SetDescription("Browse the web");
        PropertyKey key = new PropertyKey { Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = 5 };
        PropVariant value = new PropVariant { Type = 31, Value = Marshal.StringToCoTaskMemUni(Program.AppId) };
        IPropertyStore store = (IPropertyStore)shell;
        store.SetValue(ref key, ref value);
        store.Commit();
        Marshal.FreeCoTaskMem(value.Value);
        ((System.Runtime.InteropServices.ComTypes.IPersistFile)shell).Save(link, true);
    }

    public static string Target(string link)
    {
        IShellLinkW shell = (IShellLinkW)new ShellLink();
        ((System.Runtime.InteropServices.ComTypes.IPersistFile)shell).Load(link, 0);
        StringBuilder path = new StringBuilder(1024);
        shell.GetPath(path, path.Capacity, IntPtr.Zero, 0);
        return path.ToString();
    }
}

class DarkForm : Form
{
    protected static readonly Color Back = Color.FromArgb(18, 20, 28), Raised = Color.FromArgb(34, 38, 52), Ink = Color.FromArgb(232, 234, 242), Quiet = Color.FromArgb(150, 156, 176), Accent = Color.FromArgb(245, 184, 75);
    public bool Failed;
    protected readonly float Scale_;

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);

    protected DarkForm(string title, int height)
    {
        using (Graphics g = CreateGraphics()) Scale_ = g.DpiX / 96f;
        AutoScaleMode = AutoScaleMode.None;
        Text = title;
        BackColor = Back; ForeColor = Ink;
        Font = new Font("Segoe UI", 9.75f);
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(S(480), S(height));
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        int on = 1;
        DwmSetWindowAttribute(Handle, 20, ref on, 4);
    }

    protected int S(int n) { return (int)Math.Round(n * Scale_); }

    protected Label Say(string text, int x, int y, int w, int h, Color color, float size)
    {
        Label l = new Label { Text = text, Left = S(x), Top = S(y), Width = S(w), Height = S(h), ForeColor = color, Font = new Font(size > 12 ? "Segoe UI Semibold" : "Segoe UI", size), AutoEllipsis = true, UseMnemonic = false };
        Controls.Add(l);
        return l;
    }

    protected Button Press(string text, int x, int y, int w, bool main, Action click)
    {
        Button b = new Button { Text = text, Left = S(x), Top = S(y), Width = S(w), Height = S(34), FlatStyle = FlatStyle.Flat, BackColor = main ? Accent : Raised, ForeColor = main ? Color.FromArgb(16, 16, 20) : Ink };
        b.FlatAppearance.BorderSize = 0;
        b.Click += delegate { click(); };
        Controls.Add(b);
        return b;
    }

    protected CheckBox Tick(string text, int y, bool on)
    {
        CheckBox c = new CheckBox { Text = text, Left = S(28), Top = S(y), Width = S(424), Height = S(24), Checked = on, ForeColor = Ink };
        Controls.Add(c);
        return c;
    }
}

class SetupForm : DarkForm
{
    readonly bool updating;
    string dir;
    readonly Label where, status;
    readonly CheckBox desktop, launch;
    readonly Button go, change;
    readonly Panel track, bar;
    bool busy;

    public SetupForm(string folder, bool update) : base(update ? "Updating QuantumWeb" : "QuantumWeb Setup", update ? 170 : 330)
    {
        dir = folder; updating = update;
        PictureBox logo = new PictureBox { Left = S(28), Top = S(26), Width = S(56), Height = S(56), SizeMode = PictureBoxSizeMode.Zoom };
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png")) logo.Image = new Bitmap(s);
        Controls.Add(logo);
        Say("QuantumWeb", 98, 24, 350, 34, Ink, 17);
        Say(update ? "Installing version " + Installer.Version : "Version " + Installer.Version + ". A web browser you can take apart.", 100, 58, 350, 24, Quiet, 9.75f);
        status = Say("", 28, update ? 104 : 252, 424, 22, Quiet, 9.75f);
        track = new Panel { Left = S(28), Top = S(update ? 134 : 280), Width = S(424), Height = S(6), BackColor = Raised, Visible = update };
        bar = new Panel { Left = 0, Top = 0, Width = 0, Height = S(6), BackColor = Accent };
        track.Controls.Add(bar); Controls.Add(track);
        if (update) { Shown += delegate { Start(); }; return; }
        Say("Folder", 28, 112, 60, 22, Quiet, 9.75f);
        where = Say(dir, 92, 112, 270, 22, Ink, 9.75f);
        change = Press("Change", 368, 105, 84, false, Choose);
        desktop = Tick("Add a shortcut to the desktop", 156, true);
        launch = Tick("Open QuantumWeb when it's done", 186, true);
        go = Press("Install", 352, 276, 100, true, Start);
        AcceptButton = go;
    }

    void Choose()
    {
        using (FolderBrowserDialog d = new FolderBrowserDialog { Description = "QuantumWeb gets a folder of its own inside the one you choose." })
        {
            if (d.ShowDialog(this) != DialogResult.OK) return;
            // Always a folder of its own, so uninstalling can never touch anything else.
            dir = Path.GetFileName(d.SelectedPath.TrimEnd('\\')).Equals("QuantumWeb", StringComparison.OrdinalIgnoreCase) ? d.SelectedPath : Path.Combine(d.SelectedPath, "QuantumWeb");
            where.Text = dir;
        }
    }

    void Tell(string text) { BeginInvoke((Action)delegate { status.Text = text; }); }

    void Start()
    {
        busy = true; Failed = false;
        bool link = !updating && desktop.Checked;
        if (!updating) { go.Visible = false; change.Enabled = desktop.Enabled = launch.Enabled = false; track.Visible = true; }
        Thread t = new Thread(delegate()
        {
            string problem = "";
            try
            {
                for (int i = 0; Installer.IsRunning(dir); i++) { if (i == 8) Tell("Close QuantumWeb to continue."); Thread.Sleep(250); }
                Tell(updating ? "Installing the update..." : "Installing...");
                int last = -1;
                Installer.Run(dir, link, !Program.Has("noregister"), delegate(int p) { if (p != last) { last = p; BeginInvoke((Action)delegate { bar.Width = track.Width * p / 100; }); } });
            }
            catch (Exception e) { Program.Log(e.ToString()); problem = e.Message; }
            BeginInvoke((Action)delegate { Done(problem); });
        });
        t.IsBackground = true;
        t.Start();
    }

    void Done(string problem)
    {
        busy = false;
        Failed = problem != "";
        if (Failed) MessageBox.Show(this, problem, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        string exe = Path.Combine(dir, "QuantumWeb.exe");
        if (Failed && !updating) { status.Text = ""; track.Visible = false; bar.Width = 0; go.Visible = change.Enabled = desktop.Enabled = launch.Enabled = true; return; }
        if ((updating || launch.Checked) && File.Exists(exe))
        {
            string profile = Program.Value("profile");
            string args = profile.Length > 0 && profile.All(c => char.IsLetterOrDigit(c) || c == '-') ? "--profile=" + profile : "";
            Process.Start(new ProcessStartInfo(exe, (args + (updating ? " --restore-session" : "")).Trim()) { WorkingDirectory = dir, UseShellExecute = false });
        }
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e) { if (busy) e.Cancel = true; base.OnFormClosing(e); }
}

class RemoveForm : DarkForm
{
    public RemoveForm(string dir) : base("Remove QuantumWeb", 200)
    {
        Say("Remove QuantumWeb?", 28, 24, 420, 34, Ink, 15);
        Say("The program and its shortcuts will be deleted.", 29, 62, 420, 24, Quiet, 9.75f);
        CheckBox data = Tick("Also delete my browsing data: history, passwords, settings", 94, false);
        Press("Cancel", 244, 148, 100, false, Close);
        Press("Remove", 352, 148, 100, true, delegate
        {
            try
            {
                UseWaitCursor = true;
                Installer.Remove(dir, data.Checked, !Program.Has("noregister"));
                MessageBox.Show(this, "QuantumWeb was removed.", Text);
            }
            catch (Exception e) { Program.Log(e.ToString()); UseWaitCursor = false; Failed = true; MessageBox.Show(this, e.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            Close();
        });
    }
}
