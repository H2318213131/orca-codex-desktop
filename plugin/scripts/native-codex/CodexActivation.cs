using System;
using System.Runtime.InteropServices;

namespace OrcaCodex {
    // Use the registered Store identity so Windows supplies the normal package environment.
    [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IApplicationActivationManager {
        [PreserveSig]
        int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
    }

    public static class DesktopActivation {
        public static void Validate(string appId) {
            const string prefix = "OpenAI.Codex_2p2nqsd0c76g0!";
            if (appId == null || !appId.StartsWith(prefix, StringComparison.Ordinal) ||
                !System.Text.RegularExpressions.Regex.IsMatch(appId.Substring(prefix.Length), @"\A[A-Za-z][A-Za-z0-9.-]*\z") ||
                appId.Equals(prefix + "Skydive", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Unrecognized Codex Desktop entry.");
        }
        public static void Open(string appId) {
            Validate(appId);
            var type = Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C"), true);
            var manager = (IApplicationActivationManager)Activator.CreateInstance(type);
            try {
                uint pid;
                // AO_NOERRORUI. The plugin presents failures in the Orca window.
                int hr = manager.ActivateApplication(appId,
                    "--remote-debugging-address=127.0.0.1 --remote-debugging-port=19643", 2, out pid);
                Marshal.ThrowExceptionForHR(hr);
                if (pid == 0) throw new InvalidOperationException("No desktop process.");
            } finally {
                Marshal.FinalReleaseComObject(manager);
            }
        }
    }
}
