using System;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

internal sealed class SkydiveWindow {
    const string Family = "OpenAI.Codex_2p2nqsd0c76g0";
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int GetPackageFamilyName(IntPtr process, ref uint length, StringBuilder name);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);

    readonly AutomationElement window;
    readonly int pid;
    readonly IntPtr handle;
    SkydiveWindow(AutomationElement top) {
        window=top; pid=top.Current.ProcessId; handle=new IntPtr(top.Current.NativeWindowHandle);
    }
    public static SkydiveWindow Find() {
        var list=Process.GetProcessesByName("Skydive").Where(p=>p.SessionId==Process.GetCurrentProcess().SessionId).ToArray();
        if(list.Length!=1)return null;
        using(var p=list[0]){
            var name=new StringBuilder(256);
            uint n=(uint)name.Capacity;
            if(GetPackageFamilyName(p.Handle,ref n,name)!=0||name.ToString()!=Family)return null;
            var path=p.MainModule.FileName;
            if(!path.EndsWith(@"\app\resources\skydive\Skydive.exe",StringComparison.OrdinalIgnoreCase))return null;
            if(p.MainWindowHandle==IntPtr.Zero)return null;
            var top=AutomationElement.FromHandle(p.MainWindowHandle);
            if(top.Current.ProcessId!=p.Id||top.Current.ClassName!="WinUIDesktopWin32WindowClass"||top.Current.IsOffscreen)return null;
            return new SkydiveWindow(top);
        }
    }
    AutomationElement Element(string id) {
        var nodes=window.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.AutomationIdProperty,id));
        return nodes.Cast<AutomationElement>().Where(v=>v.Current.ProcessId==pid&&!v.Current.IsOffscreen&&v.Current.IsEnabled).SingleOrDefault();
    }
    static void Click(AutomationElement control) {
        if (control.Current.ControlType!=ControlType.Button)throw new InvalidOperationException();
        ((InvokePattern)control.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
    }
    public string Mic(){
        var button=Element("Mic");
        if(button==null)return "no-mic";
        var name=button.Current.Name.ToLowerInvariant();
        if(name.StartsWith("unmute")||name.StartsWith("speak to skydive")||name.StartsWith("start listening"))return "quiet";
        if(name.StartsWith("mute")||name.StartsWith("stop listening"))return "listening";
        return "unknown-mic";
    }
    AutomationElement QuotaContinue() {
        var windows=AutomationElement.RootElement.FindAll(TreeScope.Children,
            new PropertyCondition(AutomationElement.ProcessIdProperty,pid));
        foreach(AutomationElement top in windows) {
            if(top.Current.IsOffscreen||top.Current.ClassName!="WinUIDesktopWin32WindowClass") continue;
            var nodes=top.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ProcessIdProperty,pid))
                .Cast<AutomationElement>().Where(el=>!el.Current.IsOffscreen).ToArray();
            if(!nodes.Any(el=>el.Current.ControlType==ControlType.Text &&
                el.Current.Name.StartsWith("Paused",StringComparison.OrdinalIgnoreCase) &&
                el.Current.Name.IndexOf("limit", StringComparison.OrdinalIgnoreCase)>=0))continue;
            return nodes.SingleOrDefault(el=>el.Current.ControlType==ControlType.Button &&
                el.Current.IsEnabled && el.Current.Name=="Continue");
        }
        return null;
    }
    public string State() {
        if(QuotaContinue()!=null)return "paused";
        if(Mic()=="listening")return "listening";
        if(Element("Stop")!=null)return "running";
        if(Element("Orb")!=null)return "collapsed";
        return Mic()=="quiet"?"ready":"unknown-mic";
    }
    public string Execute(string action,string prompt) {
        if(action=="status")return State();
        if(action=="mute"){
            Quiet();
            return State();
        }
        if(action=="stop"){
            var stop=Element("Stop");
            if(stop==null)return State();
            Click(stop);
            Thread.Sleep(200);
            Quiet();
            return State();
        }
        if(action=="continue"){
            var resume=QuotaContinue();
            if(resume==null)return "stale";
            Click(resume);
            Thread.Sleep(300);
            Quiet();
            return State();
        }
        if(action!="send")return "invalid";
        if(QuotaContinue()!=null)return "paused";
        Quiet();
        try{return Send(prompt);} finally{Quiet();}
    }
    string CheckEditor() {
        if(Element("Stop")!=null)return "running";
        if(Element("Orb")!=null)return "collapsed";
        var mic=Mic();
        if(mic!="quiet")return mic;
        if(GetForegroundWindow()!=handle)SetForegroundWindow(handle);
        var rest=Element("Rest");
        if(rest!=null&&Element("TaskText")==null)Click(rest);
        for(int i=0;i<15;i++){
            Thread.Sleep(100);
            var edit=Element("TaskText");
            if(edit==null||edit.Current.ControlType!=ControlType.Edit||edit.Current.IsPassword)continue;
            object value;
            if(!edit.TryGetCurrentPattern(ValuePattern.Pattern,out value)||((ValuePattern)value).Current.IsReadOnly)return "readonly";
            edit.SetFocus();Thread.Sleep(100);
            if(GetForegroundWindow()!=handle||!edit.Current.HasKeyboardFocus)return "focus";
            return Mic()=="quiet"?"ready":"changed-mic";
        }
        return "missing-editor";
    }

    string Send(string prompt) {
        if (string.IsNullOrWhiteSpace(prompt)||prompt.Length>4000||prompt.Any(c=>char.IsControl(c)&&c!='\n'&&c!='\r')) return "invalid";
        var status=CheckEditor();
        if(status!="ready")return status;
        var edit=Element("TaskText");
        var value=(ValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern);
        if(!string.IsNullOrEmpty(value.Current.Value))return "draft";
        value.SetValue(prompt);
        Thread.Sleep(150);
        if(value.Current.Value.Replace("\r\n","\n").Replace('\r','\n')!=prompt.Replace("\r\n","\n").Replace('\r','\n')||
            Mic()!="quiet"||Element("Stop")!=null||!edit.Current.HasKeyboardFocus||GetForegroundWindow()!=handle)return "check-draft";
        if(System.Windows.Forms.Control.ModifierKeys!=System.Windows.Forms.Keys.None)return "check-draft";
        System.Windows.Forms.SendKeys.SendWait("{ENTER}");
        for(int i=0;i<35;i++){
            Thread.Sleep(100);
            if(Element("Stop")!=null)return "running-sent";

        }
        return "unknown";
    }

    public string Quiet() {
        if(Mic()=="listening"){
            var mic=Element("Mic");
            if(mic!=null&&mic.Current.AutomationId=="Mic"&&Mic()=="listening"){Click(mic);Thread.Sleep(250);}
        }
        return Mic();
    }
}
