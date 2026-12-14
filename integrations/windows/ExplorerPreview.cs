// Built with the .NET Framework toolchain on Windows. The helper owns no
// document state and registers Space only while an Explorer file view has focus.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

sealed class ExplorerPreview : NativeWindow, IDisposable {
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string Name = "LupiaPreview";
    const string StopName = @"Local\Lupia.ExplorerPreview.Stop";
    const string BusyName = @"Local\Lupia.ExplorerPreview.Busy";
    static readonly string Viewer = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "lupia.exe");
    static readonly string Command = "\"" + Application.ExecutablePath + "\"";

    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length != 0) return Configure(args[0]);
            bool first;
            using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, StopName, out first)) {
                if (!first) return 0;
                using (var preview = new ExplorerPreview(stop)) Application.Run();
            }
            return 0;
        } catch { return 64; }
    }

    static bool Active(string name, bool signal) {
        EventWaitHandle handle;
        if (!EventWaitHandle.TryOpenExisting(name, out handle)) return false;
        using (handle) {
            if (signal) handle.Set();
            return !handle.WaitOne(0);
        }
    }

    static int Configure(string action) {
        bool auto;
        using (var key = Registry.CurrentUser.CreateSubKey(Key)) {
            var existing = key.GetValue(Name);
            if (action == "login" || action == "unlogin") {
                if (existing != null && !Command.Equals(existing)) return 64;
                if (action == "login") key.SetValue(Name, Command);
                else key.DeleteValue(Name, false);
            }
            auto = Command.Equals(key.GetValue(Name));
        }
        if ((action == "start" || action == "login") && !Active(StopName, false)) {
            Process.Start(new ProcessStartInfo(Application.ExecutablePath) { UseShellExecute = false });
            for (int i=0; i<40 && !Active(StopName, false); i++) Thread.Sleep(50);
            if (!Active(StopName, false)) return 64;
        }
        if (action == "stop") Active(StopName, true);
        int flags = (Active(StopName, false) ? 1 : 0) | (auto ? 2 : 0);
        if (Active(BusyName, false)) flags |= 4;
        using (var approved = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run")) {
            var value = approved == null ? null : approved.GetValue(Name) as byte[];
            if (auto && value != null && value.Length > 0 && value[0] == 3) flags |= 8;
        }
        return flags;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct GuiInfo {
        public int size, flags;
        public IntPtr active, focus, capture, menu, move, caret;
        public int left, top, right, bottom;
    }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GuiInfo info);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder cls, int size);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    delegate void WinEvent(IntPtr hook, uint type, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint start, uint end, IntPtr module, WinEvent callback, uint process, uint thread, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface Services {
        void QueryService(ref Guid service, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out Browser browser);
    }
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface Browser { void GetWindow(out IntPtr handle); }

    static string ClassName(IntPtr hwnd) {
        var name = new StringBuilder(128);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }

    static IntPtr FileView() {
        var hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero || ClassName(hwnd) != "CabinetWClass") return IntPtr.Zero;
        var gui = new GuiInfo { size = Marshal.SizeOf(typeof(GuiInfo)) };
        if (!GetGUIThreadInfo(0, ref gui) || gui.active != hwnd || gui.caret != IntPtr.Zero ||
            gui.flags != 0 || ClassName(gui.focus) != "DirectUIHWND") return IntPtr.Zero;
        return hwnd;
    }

    static string Selection(IntPtr hwnd) {
        int pid;
        GetWindowThreadProcessId(hwnd, out pid);
        using (var process = Process.GetProcessById(pid))
            if (!String.Equals(process.ProcessName, "explorer", StringComparison.OrdinalIgnoreCase)) return null;
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
        foreach (dynamic window in shell.Windows()) {
            if (new IntPtr((int)window.HWND) != hwnd) continue;
            var service = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");
            var iid = typeof(Browser).GUID;
            Browser browser;
            ((Services)window).QueryService(ref service, ref iid, out browser);
            IntPtr tab;
            browser.GetWindow(out tab);
            if (tab != IntPtr.Zero && !IsWindowVisible(tab)) continue;
            dynamic view = window.Document;
            dynamic files = view.SelectedItems();
            if (files.Count != 1 || view.FocusedItem == null) return null;
            dynamic item = files.Item(0);
            string file = item.Path;
            if (item.IsFolder || !item.IsFileSystem || file != view.FocusedItem.Path) return null;
            // Unknown file types have a byte inspector. Don't follow shell shortcuts or reparse points.
            if (item.IsLink || !Path.IsPathRooted(file)) return null;
            if ((File.GetAttributes(file) & (FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Hidden)) != 0) return null;
            return file;
        }
        return null;
    }

    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 200 };
    readonly WinEvent changed;
    readonly IntPtr foreground, focus;
    bool registered;
    EventWaitHandle busy;
    ExplorerPreview(EventWaitHandle stop) {
        CreateHandle(new CreateParams());
        changed = delegate { Refresh(); };
        foreground = SetWinEventHook(3, 3, IntPtr.Zero, changed, 0, 0, 0);
        focus = SetWinEventHook(0x8005, 0x8005, IntPtr.Zero, changed, 0, 0, 0);
        timer.Tick += delegate {
            if (stop.WaitOne(0) || !File.Exists(Viewer)) Application.ExitThread();
            else Refresh();
        };
        timer.Start();
        Refresh();
    }
    void Release() {
        if (registered) UnregisterHotKey(Handle, 1);
        registered = false;
        if (busy != null) { busy.Dispose(); busy = null; }
    }
    void Refresh() {
        if (FileView() == IntPtr.Zero) { Release(); return; }
        if (registered) return;
        registered = RegisterHotKey(Handle, 1, 0x4000, 0x20); // MOD_NOREPEAT
        if (!registered && busy == null) busy = new EventWaitHandle(false, EventResetMode.ManualReset, BusyName);
        if (registered && busy != null) { busy.Dispose(); busy = null; }
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg != 0x0312) { base.WndProc(ref m); return; }
        Release();
        var hwnd = FileView();
        if (hwnd == IntPtr.Zero) return;
        try {
            string file = Selection(hwnd);
            if (FileView() != hwnd) return;
            if (file != null && File.Exists(Viewer)) {
                Process.Start(new ProcessStartInfo(Viewer, "--preview \"" + file + "\"") { UseShellExecute = false });
                return;
            }
        } catch (Exception) { /* allow Explorer to handle this selection */ }
        if (FileView() == hwnd) SendKeys.SendWait(" ");
    }
    public void Dispose() {
        timer.Dispose();
        UnhookWinEvent(foreground);
        UnhookWinEvent(focus);
        Release();
        DestroyHandle();
    }
}
