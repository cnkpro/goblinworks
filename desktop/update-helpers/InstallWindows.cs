// Built with the Windows .NET Framework compiler. Works with portable installs
// and exchanges only package files. User and game files can share the directory.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;

internal static class InstallWindows {
    static string Setting(string name) { return Environment.GetEnvironmentVariable("GOBLIN_UPDATE_" + name); }
    // Normalize both sides of path comparisons. Windows TEMP can contain a
    // short 8.3 profile component even when enumeration returns its long name.
    static readonly string Stage = Path.GetFullPath(Setting("STAGE"));
    static readonly string Target = Path.GetFullPath(Setting("TARGET"));
    static readonly string ErrorFile = Path.GetFullPath(Setting("ERROR"));
    static readonly string Source = Path.Combine(Stage,"package","Goblinworks");
    static readonly string Backup = Path.Combine(Stage,"previous"), Record = Path.Combine(Stage,"files.txt");
    static readonly string Handoff = Path.Combine(Stage,"handed-off");
    static void Problem(string text) { File.WriteAllText(ErrorFile, text); }

    static void CheckPath(string path) {
        while (path != null) {
            if (File.Exists(path) || Directory.Exists(path)) {
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("An installed path is a link. Use a regular installation directory.");
            }
            if (String.Equals(path,Target,StringComparison.OrdinalIgnoreCase)) break;
            path = Path.GetDirectoryName(path);
        }
    }

    static IEnumerable<string> PackageFiles(string dir) {
        foreach (string entry in Directory.EnumerateFileSystemEntries(dir)) {
            var attributes = File.GetAttributes(entry);
            if ((attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("Unexpected link in the update.");
            if ((attributes & FileAttributes.Directory) == 0) yield return Path.GetFullPath(entry).Substring(Source.Length+1);
            else foreach (string child in PackageFiles(entry)) yield return child;
        }
    }

    static void Retry(Action change) {
        for (int attempt=0;;attempt++) {
            try { change(); return; }
            catch (IOException) { if (attempt>=15) throw; Thread.Sleep(250); }
        }
    }

    static string Destination(string name) {
        if (Path.IsPathRooted(name)) throw new IOException("Invalid update path.");
        string path = Path.GetFullPath(Path.Combine(Target,name));
        if (!path.StartsWith(Target + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
            throw new IOException("Invalid update path.");
        CheckPath(path);
        return path;
    }

    static void Undo() {
        if (!File.Exists(Record)) return;
        Exception failure=null;
        foreach (string line in File.ReadAllLines(Record)) {
            try {
                string name=line.Substring(2), dst=Destination(name);
                string touch=Path.Combine(Stage,"touched",name);
                if (!File.Exists(touch)) continue;
                if (line[0]=='1') {
                    string restore=Path.Combine(Stage,"restore.tmp");
                    File.Copy(Path.Combine(Backup,name),restore,true);
                    if (File.Exists(dst)) Retry(delegate { File.Replace(restore,dst,null,true); });
                    else File.Move(restore,dst);
                } else File.Delete(dst);
                File.Delete(touch);
            } catch (Exception e) { failure=e; }
        }
        if (failure!=null) throw failure;
    }

    static void WaitForParent() {
        Process parent;
        try { parent=Process.GetProcessById(Int32.Parse(Setting("PARENT"))); }
        catch (ArgumentException) { return; }
        using (parent) {
            if (!parent.WaitForExit(180000)) throw new IOException("Goblinworks is still open.");
        }
    }

    static void Reopen() {
        var info = new ProcessStartInfo(Path.Combine(Target,"Goblinworks.exe")) {
            WorkingDirectory=Target, UseShellExecute=false
        };
        foreach (string key in new string[]{"STAGE","TARGET","PARENT","RELAUNCH","RECOVER","ERROR"})
            info.EnvironmentVariables.Remove("GOBLIN_UPDATE_"+key);
        Process.Start(info);
    }

    static int Main() {
        bool modified=false, recovering=Setting("RECOVER")=="1";
        try {
            File.WriteAllText(Path.Combine(Stage,"helper-pid"),Process.GetCurrentProcess().Id.ToString());
            WaitForParent();
            if (recovering) {
                Undo();
                File.Delete(Record);
                if (Directory.Exists(Backup)) Directory.Delete(Backup,true);
                recovering=false;
            }
            // Commit the version-bearing app.asar last. A client reporting the
            // new version has already received the rest of the new runtime.
            var names=PackageFiles(Source)
                .OrderBy(x=>String.Equals(x,@"resources\app.asar",StringComparison.OrdinalIgnoreCase)?1:0)
                .ThenBy(x=>x,StringComparer.OrdinalIgnoreCase).ToList();
            var records=new List<string>();
            foreach (string name in names) {
                string dst=Destination(name);
                if (Directory.Exists(dst)) throw new IOException("An installed file path is already a directory.");
                bool exists=File.Exists(dst);
                if (exists) {
                    string saved=Path.Combine(Backup,name);
                    Directory.CreateDirectory(Path.GetDirectoryName(saved));
                    File.Copy(dst,saved);
                }
                records.Add((exists?"1\t":"0\t")+name);
            }
            File.WriteAllLines(Record+".tmp",records);
            File.Move(Record+".tmp",Record);
            modified=true;
            foreach (string line in records) {
                string name=line.Substring(2), dst=Destination(name), src=Path.Combine(Source,name);
                string touch=Path.Combine(Stage,"touched",name);
                Directory.CreateDirectory(Path.GetDirectoryName(dst));
                Directory.CreateDirectory(Path.GetDirectoryName(touch));
                File.WriteAllText(touch,"1");
                try {
                    if (line[0]=='1') Retry(delegate { File.Replace(src,dst,null,true); });
                    else Retry(delegate { File.Move(src,dst); });
                } catch {
                    if (File.Exists(src)) File.Delete(touch);
                    throw;
                }
            }
        } catch (Exception e) {
            try {
                if (modified) Undo();
                if (!recovering) File.Delete(Handoff);
                Problem("Could not install the update. "+e.Message);
                if (!recovering && File.Exists(Path.Combine(Stage,"reopen"))) Reopen();
            } catch (Exception failure) {
                Problem("Could not finish recovery. Previous files are saved in "+Backup+". "+failure.Message);
            }
            return 1;
        }
        File.WriteAllText(Path.Combine(Stage,"completed"),"1");
        bool relaunch=Setting("RELAUNCH")=="1" || File.Exists(Path.Combine(Stage,"reopen"));
        try { Directory.Delete(Stage,true); } catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        if (relaunch) {
            try { Reopen(); } catch { Problem("Update installed. Open Goblinworks to continue."); }
        }
        return 0;
    }
}
