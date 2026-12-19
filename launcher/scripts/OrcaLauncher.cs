using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class OrcaLauncher {
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [STAThread] static int Main() {
        var root = AppDomain.CurrentDomain.BaseDirectory;
        var electron = Path.Combine(root, @"orca\node_modules\electron\dist\electron.exe");
        try {
            foreach (var app in Process.GetProcessesByName("electron")) {
                using (app) {
                    try {
                        var window = app.MainWindowHandle;
                        if (window == IntPtr.Zero || !String.Equals(app.MainModule.FileName, electron, StringComparison.OrdinalIgnoreCase)) continue;
                        if (IsIconic(window)) ShowWindowAsync(window, 9);
                        SetForegroundWindow(window);
                        return 0;
                    } catch (InvalidOperationException) {} catch (System.ComponentModel.Win32Exception) {}
                }
            }
            var shell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
            var script = Path.Combine(root, @"scripts\Open-Orca.ps1");
            var start = new ProcessStartInfo(shell, "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File \"" + script + "\"") {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true
            };
            using (var process = Process.Start(start)) {
                var error = process.StandardError.ReadToEnd();
                process.WaitForExit();
                if (process.ExitCode == 0) return 0;
                throw new Exception(error + "\n" + Path.Combine(root, @".runtime\desktop\logs"));
            }
        } catch (Exception error) {
            MessageBox.Show(error.Message, "Orca 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
