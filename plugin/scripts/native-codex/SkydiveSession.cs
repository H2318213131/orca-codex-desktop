using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal static class SkydiveSession {
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);

    static DateTime quietUntil;
    static bool watching;
    static void MonitorTask() {
        if(!watching)return;
        try {
            var window=SkydiveWindow.Find();
            if(window==null){watching=false;return;}
            window.Quiet();
            if(window.State()=="running")quietUntil=DateTime.UtcNow.AddSeconds(8);
        } catch { }
        if(DateTime.UtcNow>quietUntil)watching=false;
    }

    static string Handle(string line) {
        if(line==null||line.Length>17000)return "invalid";
        var split=line.Split(new[]{' '},2);
        var action=split[0];
        var text=split.Length==2?Encoding.UTF8.GetString(Convert.FromBase64String(split[1])):"";
        var window=SkydiveWindow.Find();
        if(window==null)return "closed";
        if(action=="send"||action=="continue"||action=="stop"||action=="mute"){
            watching=true;
            quietUntil=DateTime.UtcNow.AddSeconds(12);
        }
        return window.Execute(action,text);
    }

    static PipeSecurity Security(){
        var acl=new PipeSecurity();
        acl.SetAccessRuleProtection(true,false);
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
            PipeAccessRights.FullControl,AccessControlType.Deny));
        acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,
            PipeAccessRights.ReadWrite|PipeAccessRights.CreateNewInstance,AccessControlType.Allow));
        return acl;
    }

    [STAThread] static int Main(string[] args) {
        try {
            int pid;
            Guid nonce;
            if(args.Length!=2||!int.TryParse(args[0],out pid)||!Guid.TryParseExact(args[1],"N",out nonce))return 2;
            using(var host=Process.GetProcessById(pid)) {
                if(host.SessionId!=Process.GetCurrentProcess().SessionId)return 3;
#if STOCK_ORCA
                if(pid!=ApprovedWorker.Id || host.StartTime.ToUniversalTime().Ticks!=ApprovedWorker.Start ||
                    !String.Equals(host.ProcessName,"Orca",StringComparison.OrdinalIgnoreCase))return 3;
#else
                var expected=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,
                    @"..\..\..\orca\node_modules\electron\dist\electron.exe"));
                if(!String.Equals(host.MainModule.FileName,expected,StringComparison.OrdinalIgnoreCase))return 3;
#endif
                host.EnableRaisingEvents=true;
                host.Exited+=(s,e)=>Environment.Exit(0);
                var name="orca-sky-"+nonce.ToString("N");
                using(var pipe=new NamedPipeServerStream(name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous,4096,20480,Security())) {
                    var firstDeadline=DateTime.UtcNow.AddSeconds(20);
                    bool attached=false;
                    while(!host.HasExited){
                        var wait=pipe.BeginWaitForConnection(null,null);
                        using(var signal=wait.AsyncWaitHandle){
                            while(!signal.WaitOne(watching?700:3000)){
                                if(!attached && DateTime.UtcNow>firstDeadline)return 5;
                                MonitorTask();
                            }
                            pipe.EndWaitForConnection(wait);
                        }
                        try {
                            uint client;
                            if(!GetNamedPipeClientProcessId(pipe.SafePipeHandle,out client)||client!=pid||host.HasExited)continue;
                            attached=true;
                            using(var reader=new StreamReader(pipe,Encoding.UTF8,false,4096,true)){
                                var input=reader.ReadLineAsync();
                                if(!input.Wait(3000))return 4;
                                string status;
                                if(input.Result=="disable")status="disabled";
                                else try{status=Handle(input.Result);}catch{status="unknown";}
                                var result=Encoding.ASCII.GetBytes(status+"\n");
                                try {
                                    pipe.Write(result,0,result.Length);
                                    pipe.WaitForPipeDrain();
                                } catch(IOException) {
                                    if(status!="disabled")throw;
                                }
                                if(status=="disabled")return 0;
                            }
                        } catch(IOException){} finally{if(pipe.IsConnected)pipe.Disconnect();}
                        MonitorTask();
                    }
                }
            }
            return 0;
        }catch{return 1;}
    }
}
