// Offline per-user installer. The application profile is never opened here.
// The same code is compiled as a small maintenance executable and as setup
// with an embedded, versioned ZIP and maintenance executable.
using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup {
    const string Marker = "Kapi2-managed-install-v1";
    const string RegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Kapi2";
    static string root;
    static bool test;
    static string AppDir { get { return Path.Combine(root,"app"); } }
    static string Previous { get { return Path.Combine(root,"previous"); } }
    static string State { get { return Path.Combine(root,".kapi-install"); } }
    static string Maintenance { get { return Path.Combine(root,"Kapi-Maintenance.exe"); } }
    static string Exe { get { return Path.Combine(AppDir,"Kapi.exe"); } }
    static string Stage { get { return Path.Combine(root,".stage"); } }
    static string Retired { get { return Path.Combine(root,".retired"); } }
    static string Swap { get { return Path.Combine(root,".swap"); } }
    static Form progress;

    [STAThread]
    static int Main(string[] args) {
        try {
            string action=args.Length>0?args[0]:"";
            root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Kapi2");
            if(args.Length==3 && args[0]=="--test-root") {
                test=true; root=Path.GetFullPath(args[1]); action=args[2];
                Guid id;
                string leaf=Path.GetFileName(root);
                if(!leaf.StartsWith("KapiSetupTest-",StringComparison.Ordinal) ||
                    !Guid.TryParseExact(leaf.Substring(14),"N",out id) ||
                    !String.Equals(Path.GetDirectoryName(root),Path.GetTempPath().TrimEnd('\\'),StringComparison.OrdinalIgnoreCase))
                    throw new Exception("Invalid isolated test directory.");
            } else if(args.Length>1 && action!="--uninstall-worker") throw new Exception("Unknown arguments.");
            if(!test && action=="--uninstall-worker") {
                if(args.Length!=2) throw new Exception("Invalid uninstall request.");
                int pid; if(!Int32.TryParse(args[1],out pid))throw new Exception("Invalid process.");
                try { using(Process p=Process.GetProcessById(pid)) {
                    if(!p.WaitForExit(15000))throw new Exception("Не удалось дождаться завершения удаления.");
                }} catch(ArgumentException) {}
            }
            // Same-user setup and maintenance are serialized. Test instances
            // have their own mutex and never use the live install directory.
            using(Mutex mutex=new Mutex(false,test?"Local\\Kapi2Setup-"+Path.GetFileName(root):"Local\\Kapi2Setup")) {
                bool acquired=false;
                try { acquired=mutex.WaitOne(0); } catch(AbandonedMutexException) { acquired=true; }
                if(!acquired)throw new Exception("Уже выполняется установка или обслуживание Kapi.");
                try {
#if MAINTENANCE
                    if(action=="--rollback") {
                        if(!test&&!Confirm("Вернуть предыдущую версию программы? Память Капи сохранится."))return 0;
                        CheckStopped(); ValidateRoot(); Recover(); Rollback(); if(!test)Register();
                        Done("Предыдущая версия восстановлена.");
                    } else if(action=="--uninstall"||action=="--uninstall-worker"||action=="") {
                        ValidateRoot(); CheckStopped();
                        if(!test&&action!="--uninstall-worker") {
                            if(!Confirm("Удалить программу Kapi? Личность, память и пользовательские спрайты останутся на компьютере."))return 0;
                            string worker=Path.Combine(Path.GetTempPath(),"Kapi-Uninstall-"+Guid.NewGuid().ToString("N")+".exe");
                            File.Copy(Assembly.GetExecutingAssembly().Location,worker);
                            Process.Start(new ProcessStartInfo(worker,"--uninstall-worker "+Process.GetCurrentProcess().Id){UseShellExecute=false});
                            return 0;
                        }
                        Recover(); Uninstall(); Done("Kapi удалена. Профиль сохранён.");
                    } else throw new Exception("Unknown maintenance action.");
#else
                    if(action!=""&&action!="--install")throw new Exception("Unknown setup action.");
                    if(!test&&!Confirm("Установить или обновить Kapi 2 для текущего пользователя?\n\n"+root+
                        "\n\nПамять и спрайты сохранятся. Закройте запущенную Капи через меню в трее."))return 0;
                    CheckStopped();
                    ShowProgress();
                    try{Install();if(!test)Register();}finally{if(progress!=null){progress.Close();progress.Dispose();progress=null;}}
                    if(!test&&MessageBox.Show("Kapi установлена. Запустить сейчас?","Kapi 2",MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
                        Process.Start(new ProcessStartInfo(Exe){WorkingDirectory=AppDir,UseShellExecute=true});
                    else Done("Установка завершена.");
#endif
                    return 0;
                } finally { mutex.ReleaseMutex(); }
            }
        } catch(Exception e) {
            if(test)Console.Error.WriteLine(e.ToString());
            else MessageBox.Show(e.Message,"Kapi — ошибка",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool Confirm(string message) { return MessageBox.Show(message,"Kapi 2",MessageBoxButtons.OKCancel,MessageBoxIcon.Question)==DialogResult.OK; }
    static void Done(string message) { if(test)Console.WriteLine(message); else MessageBox.Show(message,"Kapi 2",MessageBoxButtons.OK,MessageBoxIcon.Information); }
    static void ShowProgress() {
        if(test)return;
        progress=new Form{Text="Kapi 2",Width=390,Height=130,StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog,ControlBox=false,ShowInTaskbar=true};
        progress.Controls.Add(new Label{Text="Установка файлов программы…",Left=16,Top=15,AutoSize=true});
        progress.Controls.Add(new ProgressBar{Left=16,Top=44,Width=340,Height=18,Style=ProgressBarStyle.Marquee});
        progress.Show();Application.DoEvents();
    }
    static void CheckStopped() {
        foreach(Process p in Process.GetProcessesByName("Kapi"))using(p) {
            // Test installation is isolated; an unrelated real pet is left alone.
            if(!test)throw new Exception("Сначала завершите Kapi: зажмите B и щёлкните по значку в трее, затем выберите «Выход».");
            try { if(p.MainModule.FileName.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase))throw new Exception("Test Kapi is running."); }
            catch(System.ComponentModel.Win32Exception) {}
        }
    }
    static void NoLink(string path) {
        if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new Exception("Недопустимая ссылка: "+path);
    }
    static void CheckTree(string dir) {
        NoLink(dir);
        foreach(string f in Directory.GetFiles(dir))NoLink(f);
        foreach(string d in Directory.GetDirectories(dir))CheckTree(d);
    }
    static void ValidateRoot() {
        NoLink(root); NoLink(State);
        if(File.ReadAllText(State)!=Marker)throw new Exception("Папка не принадлежит установщику Kapi 2.");
        CheckTree(root);
    }
    static void DeleteTree(string dir) {
        if(!Directory.Exists(dir))return;
        CheckTree(dir);Directory.Delete(dir,true);
    }
    static string VersionOf(string dir) {
        string version=File.ReadAllText(Path.Combine(dir,"install-version.txt")).Trim();
        Version parsed;
        if(!Version.TryParse(version,out parsed)||!File.Exists(Path.Combine(dir,"Kapi.exe"))||
            !File.Exists(Path.Combine(dir,"resources","app","package.json")))throw new Exception("Повреждён комплект Kapi.");
        return version;
    }
    // Directory moves are same-volume atomic. After an interrupted process,
    // recover from the last completed move before starting another operation.
    static void Recover() {
        if(Directory.Exists(Swap)) {
            VersionOf(Swap);
            if(!Directory.Exists(AppDir))Directory.Move(Swap,AppDir);
            else if(!Directory.Exists(Previous))Directory.Move(Swap,Previous);
            else throw new Exception("Неоднозначное состояние отката. Файлы сохранены.");
        }
        if(!Directory.Exists(AppDir)&&Directory.Exists(Previous)) {
            VersionOf(Previous);Directory.Move(Previous,AppDir);
        }
        if(Directory.Exists(Retired)) {
            VersionOf(Retired);
            if(!Directory.Exists(Previous))Directory.Move(Retired,Previous);
            else DeleteTree(Retired);
        }
        // A stage is never the active application; incomplete extraction can
        // be retried from the embedded payload.
        DeleteTree(Stage);
    }
    static void Extract(string stage) {
        using(Stream payload=Assembly.GetExecutingAssembly().GetManifestResourceStream("Kapi.payload.zip"))
        using(ZipArchive zip=new ZipArchive(payload,ZipArchiveMode.Read,false)) {
            long total=0;int count=0;
            foreach(ZipArchiveEntry entry in zip.Entries) {
                string name=entry.FullName.Replace('/','\\');
                if(name.IndexOf(':')>=0||Path.IsPathRooted(name))throw new Exception("Invalid archive entry.");
                string output=Path.GetFullPath(Path.Combine(stage,name));
                if(!output.StartsWith(stage+"\\",StringComparison.OrdinalIgnoreCase))throw new Exception("Invalid archive path.");
                if(++count>10000||entry.Length>512L*1024*1024||(total+=entry.Length)>1024L*1024*1024)throw new Exception("Archive limit.");
                if(name.EndsWith("\\")){Directory.CreateDirectory(output);continue;}
                Directory.CreateDirectory(Path.GetDirectoryName(output));
                using(Stream input=entry.Open())using(FileStream file=new FileStream(output,FileMode.CreateNew,FileAccess.Write,FileShare.None))input.CopyTo(file);
                if(progress!=null)Application.DoEvents();
            }
        }
    }
    static void Install() {
        bool fresh=!Directory.Exists(root);
        if(fresh){Directory.CreateDirectory(root);File.WriteAllText(State,Marker);}
        ValidateRoot();
        Recover();
        string stage=Stage;
        string oldPrevious=Retired;
        Directory.CreateDirectory(stage);
        bool movedPrevious=false,movedCurrent=false,committed=false;
        try {
            Extract(stage); VersionOf(stage);
            // The maintenance binary is independent of the app payload.
            string helper=Path.Combine(stage,".maintenance");
            using(Stream input=Assembly.GetExecutingAssembly().GetManifestResourceStream("Kapi.maintenance.exe"))
            using(FileStream output=File.Create(helper))input.CopyTo(output);
            File.Copy(helper,Maintenance,true);File.Delete(helper);
            if(Directory.Exists(Previous)){VersionOf(Previous);Directory.Move(Previous,oldPrevious);movedPrevious=true;}
            if(Directory.Exists(AppDir)){VersionOf(AppDir);Directory.Move(AppDir,Previous);movedCurrent=true;}
            Directory.Move(stage,AppDir);committed=true;
        } catch {
            if(!committed&&movedCurrent&&!Directory.Exists(AppDir))Directory.Move(Previous,AppDir);
            if(!committed&&movedPrevious&&!Directory.Exists(Previous))Directory.Move(oldPrevious,Previous);
            throw;
        } finally {
            DeleteTree(stage);
            if(committed)DeleteTree(oldPrevious);
        }
    }
    static void Rollback() {
        VersionOf(AppDir);VersionOf(Previous);
        string swap=Swap;
        Directory.Move(AppDir,swap);
        try { Directory.Move(Previous,AppDir); }
        catch { Directory.Move(swap,AppDir);throw; }
        try { Directory.Move(swap,Previous); }
        catch { Directory.Move(AppDir,Previous);Directory.Move(swap,AppDir);throw; }
    }
    static string MenuDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"Kapi 2"); } }
    static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"Kapi 2.lnk"); } }
    static void Link(string file,string target,string arguments) {
        Type type=Type.GetTypeFromProgID("WScript.Shell");
        dynamic shell=Activator.CreateInstance(type);
        dynamic shortcut=shell.CreateShortcut(file);
        shortcut.TargetPath=target;shortcut.Arguments=arguments;
        shortcut.IconLocation=Maintenance+",0";
        shortcut.WorkingDirectory=Path.GetDirectoryName(target);shortcut.Save();
    }
    static void Register() {
        Directory.CreateDirectory(MenuDir);
        Link(Path.Combine(MenuDir,"Kapi.lnk"),Exe,"");
        Link(Path.Combine(MenuDir,"Предыдущая версия.lnk"),Maintenance,"--rollback");
        Link(DesktopLink,Exe,"");
        using(RegistryKey key=Registry.CurrentUser.CreateSubKey(RegistryPath)) {
            key.SetValue("DisplayName","Kapi 2");
            key.SetValue("DisplayVersion",VersionOf(AppDir));
            key.SetValue("Publisher","Kapi");
            key.SetValue("InstallLocation",root);
            key.SetValue("DisplayIcon",Exe);
            key.SetValue("UninstallString","\""+Maintenance+"\" --uninstall");
            key.SetValue("NoModify",1,RegistryValueKind.DWord);
            key.SetValue("NoRepair",1,RegistryValueKind.DWord);
        }
    }
    static void Uninstall() {
        ValidateRoot();
        DeleteTree(AppDir);DeleteTree(Previous);
        if(File.Exists(Maintenance))File.Delete(Maintenance);
        File.Delete(State);
        // Never delete arbitrary files an operator may have put here.
        if(Directory.GetFileSystemEntries(root).Length==0)Directory.Delete(root);
        if(test)return;
        File.Delete(DesktopLink);
        File.Delete(Path.Combine(MenuDir,"Kapi.lnk"));
        File.Delete(Path.Combine(MenuDir,"Предыдущая версия.lnk"));
        if(Directory.Exists(MenuDir)&&Directory.GetFileSystemEntries(MenuDir).Length==0)Directory.Delete(MenuDir);
        Registry.CurrentUser.DeleteSubKeyTree(RegistryPath,false);
        // Remove only our own exact autostart command, if enabled in the tray.
        using(RegistryKey key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run",true)) {
            if(key!=null)foreach(string name in key.GetValueNames()) {
                string value=key.GetValue(name) as string;
                if(value!=null && (String.Equals(value.Trim(),"\""+Exe+"\"",StringComparison.OrdinalIgnoreCase)||
                    String.Equals(value.Trim(),Exe,StringComparison.OrdinalIgnoreCase)))key.DeleteValue(name,false);
            }
        }
    }
}
