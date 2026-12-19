using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal static class Program {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Credential {
        internal uint Flags, Type;
        internal string TargetName;
        internal string? Comment;
        internal System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        internal uint CredentialBlobSize;
        internal IntPtr CredentialBlob;
        internal uint Persist, AttributeCount;
        internal IntPtr Attributes, TargetAlias;
        internal string UserName;
    }
    [DllImport("Advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CredWriteW(ref Credential value, uint flags);
    [DllImport("Advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CredReadW(string target, uint type, uint flags, out IntPtr ptr);
    [DllImport("Advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool CredDeleteW(string target, uint type, uint flags);
    [DllImport("Advapi32.dll")]
    static extern void CredFree(IntPtr ptr);
    static int Error() => Marshal.GetLastWin32Error()==1168 ? 0 : 1;
    static int Main(string[] args) {
        if(args.Length!=2 || !Regex.IsMatch(args[1],@"\Aapi-[a-z0-9-]{1,70}\z") || !Console.IsOutputRedirected) return 2;
        string target="AgentCollab/"+args[1];
        if(args[0]=="remove") return CredDeleteW(target,1,0) ? 0 : Error();
        if(args[0]=="get") {
            if(!CredReadW(target,1,0,out var ptr)) return Error();
            try {
                var entry=Marshal.PtrToStructure<Credential>(ptr);
                var content=new byte[entry.CredentialBlobSize];
                Marshal.Copy(entry.CredentialBlob,content,0,content.Length);
                Console.OpenStandardOutput().Write(content);
                CryptographicOperations.ZeroMemory(content);
                return 0;
            } finally { CredFree(ptr); }
        }
        if(args[0]=="save" && Console.IsInputRedirected) {
            using var input=Console.OpenStandardInput();
            byte[] value=new byte[2501];
            int size=input.ReadAtLeast(value,value.Length,false);
            if(size<1 || size>2400) return 3;
            var handle=GCHandle.Alloc(value,GCHandleType.Pinned);
            try {
                var entry=new Credential { Type=1, TargetName=target, UserName="AgentCollab", Persist=2,
                    CredentialBlobSize=(uint)size, CredentialBlob=handle.AddrOfPinnedObject() };
                return CredWriteW(ref entry,0)?0:1;
            } finally { CryptographicOperations.ZeroMemory(value); handle.Free(); }
        }
        return 2;
    }
}
