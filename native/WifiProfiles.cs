using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Xml;

// 使用当前 Windows 用户的 WLAN 权限。只在用户选中配置后读取该项密钥。
sealed class WifiProfiles {
    [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint actual, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern uint WlanGetProfileList(IntPtr handle, ref Guid id, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll", CharSet=CharSet.Unicode, ExactSpelling=true)] static extern uint WlanGetProfile(IntPtr handle, ref Guid id, string profile, IntPtr reserved, out IntPtr xml, ref uint flags, out uint access);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr buffer);

    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct InterfaceInfo {
        public Guid Id;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string Description;
        public int State;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct ProfileInfo {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=256)] public string Name;
        public uint Flags;
    }
    sealed class Profile {
        public Guid InterfaceId;
        public string Name;
        public string Ssid;
        public bool Open;
    }
    readonly Dictionary<string,Profile> profiles=new Dictionary<string,Profile>();

    static IntPtr Open() {
        uint actual;
        IntPtr handle;
        if(WlanOpenHandle(2,IntPtr.Zero,out actual,out handle)!=0)throw new InvalidOperationException();
        return handle;
    }
    static IEnumerable<T> Entries<T>(IntPtr list) where T:struct {
        int size=Marshal.SizeOf(typeof(T));
        int count=Marshal.ReadInt32(list);
        for(int i=0;i<count;i++)yield return (T)Marshal.PtrToStructure(IntPtr.Add(list,8+i*size),typeof(T));
    }
    static XmlDocument Read(IntPtr handle, Guid id, string profile, uint flags) {
        IntPtr xml;
        uint access;
        if(WlanGetProfile(handle,ref id,profile,IntPtr.Zero,out xml,ref flags,out access)!=0)return null;
        try {
            var doc=new XmlDocument{XmlResolver=null};
            doc.LoadXml(Marshal.PtrToStringUni(xml));
            return doc;
        } finally {WlanFreeMemory(xml);}
    }
    static string Value(XmlDocument doc,string parent,string field) {
        var node=doc.SelectSingleNode("//*[local-name()='"+parent+"']/*[local-name()='"+field+"']");
        return node==null?null:node.InnerText;
    }
    public object List() {
        profiles.Clear();
        var result=new List<object>();
        var seen=new HashSet<string>(StringComparer.Ordinal);
        IntPtr handle=Open(),interfaces;
        try {
            if(WlanEnumInterfaces(handle,IntPtr.Zero,out interfaces)!=0)throw new InvalidOperationException();
            try {
                foreach(var adapter in Entries<InterfaceInfo>(interfaces)) {
                    Guid id=adapter.Id;
                    IntPtr list;
                    if(WlanGetProfileList(handle,ref id,IntPtr.Zero,out list)!=0)continue;
                    try {
                        foreach(var item in Entries<ProfileInfo>(list)) {
                            var doc=Read(handle,id,item.Name,0);
                            if(doc==null)continue;
                            string ssid=Value(doc,"SSID","name");
                            string encryption=Value(doc,"authEncryption","encryption");
                            bool open=encryption=="none";
                            if(String.IsNullOrWhiteSpace(ssid)||!seen.Add(ssid))continue;
                            string key=Guid.NewGuid().ToString("N");
                            profiles[key]=new Profile{InterfaceId=id,Name=item.Name,Ssid=ssid,Open=open};
                            result.Add(new {id=key,ssid=ssid});
                        }
                    } finally {WlanFreeMemory(list);}
                }
            } finally {WlanFreeMemory(interfaces);}
        } finally {WlanCloseHandle(handle,IntPtr.Zero);}
        return result;
    }
    public object Selected(string key) {
        Profile profile;
        if(!profiles.TryGetValue(key??"",out profile))throw new InvalidOperationException();
        if(profile.Open)return new {ssid=profile.Ssid,password="",available=true};
        IntPtr handle=Open();
        try {
            const uint PlaintextKey=4;
            var doc=Read(handle,profile.InterfaceId,profile.Name,PlaintextKey);
            string password=null;
            if(doc!=null&&Value(doc,"sharedKey","protected")=="false")password=Value(doc,"sharedKey","keyMaterial");
            return new {ssid=profile.Ssid,password=password,available=!String.IsNullOrEmpty(password)};
        } finally {WlanCloseHandle(handle,IntPtr.Zero);}
    }
}
