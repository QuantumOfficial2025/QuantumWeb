// Gives QuantumWeb.exe its own icon, name and version, by copying those resources
// from a small program that was compiled with them: Stamp.exe <from.exe> <to.exe>
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;

static class Stamp
{
    delegate bool NameProc(IntPtr module, IntPtr type, IntPtr name, IntPtr param);
    delegate bool LangProc(IntPtr module, IntPtr type, IntPtr name, ushort lang, IntPtr param);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string file, IntPtr zero, uint flags);
    [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr module);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumResourceNames(IntPtr module, IntPtr type, NameProc proc, IntPtr param);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumResourceLanguages(IntPtr module, IntPtr type, IntPtr name, LangProc proc, IntPtr param);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort lang);
    [DllImport("kernel32.dll")] static extern IntPtr LoadResource(IntPtr module, IntPtr res);
    [DllImport("kernel32.dll")] static extern IntPtr LockResource(IntPtr data);
    [DllImport("kernel32.dll")] static extern uint SizeofResource(IntPtr module, IntPtr res);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr BeginUpdateResource(string file, bool deleteAll);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EndUpdateResource(IntPtr update, bool discard);

    class Item { public int Type; public IntPtr Name; public string Text; public ushort Lang; public byte[] Data; }

    static List<Item> Read(string file)
    {
        List<Item> found = new List<Item>();
        IntPtr m = LoadLibraryEx(file, IntPtr.Zero, 2); // as data only
        if (m == IntPtr.Zero) throw new Win32Exception();
        foreach (int type in new[] { 3, 14, 16 }) // icon images, icon groups, version
        {
            int kind = type;
            EnumResourceNames(m, (IntPtr)type, delegate(IntPtr a, IntPtr t, IntPtr name, IntPtr p)
            {
                string text = ((ulong)name.ToInt64() >> 16) == 0 ? null : Marshal.PtrToStringUni(name);
                EnumResourceLanguages(m, t, name, delegate(IntPtr b, IntPtr t2, IntPtr n2, ushort lang, IntPtr p2)
                {
                    IntPtr res = FindResourceEx(m, t2, n2, lang);
                    byte[] data = new byte[SizeofResource(m, res)];
                    Marshal.Copy(LockResource(LoadResource(m, res)), data, 0, data.Length);
                    found.Add(new Item { Type = kind, Name = text == null ? n2 : IntPtr.Zero, Text = text, Lang = lang, Data = data });
                    return true;
                }, IntPtr.Zero);
                return true;
            }, IntPtr.Zero);
        }
        FreeLibrary(m);
        return found;
    }

    static void Write(IntPtr update, Item i, byte[] data)
    {
        IntPtr name = i.Text == null ? i.Name : Marshal.StringToHGlobalUni(i.Text);
        if (!UpdateResource(update, (IntPtr)i.Type, name, i.Lang, data, data == null ? 0 : (uint)data.Length)) throw new Win32Exception();
    }

    static int Main(string[] args)
    {
        List<Item> fresh = Read(args[0]), old = Read(args[1]);
        if (fresh.Count < 3) throw new Exception("The source program has no icon or version.");
        IntPtr update = BeginUpdateResource(args[1], false);
        if (update == IntPtr.Zero) throw new Win32Exception();
        foreach (Item i in old) Write(update, i, null);
        foreach (Item i in fresh) Write(update, i, i.Data);
        if (!EndUpdateResource(update, false)) throw new Win32Exception();
        return 0;
    }
}
