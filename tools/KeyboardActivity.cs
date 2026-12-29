// Keyboard activity only. Register for keyboard notifications and discard the
// payload. No GetRawInputData, key codes, window titles or text are requested.
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;

public sealed class KeyboardActivity : NativeWindow {
    [StructLayout(LayoutKind.Sequential)]
    struct Device {
        public ushort page, usage;
        public uint flags;
        public IntPtr target;
    }
    [DllImport("user32.dll", SetLastError=true)]
    static extern bool RegisterRawInputDevices(Device[] devices, uint count, uint size);
    readonly Stopwatch interval=Stopwatch.StartNew();
    protected override void WndProc(ref Message message) {
        // WM_INPUT. Coalesce notifications, including key releases.
        if(message.Msg==0x00ff && interval.ElapsedMilliseconds>=140) {
            interval.Restart();
            Console.WriteLine("pulse");
        }
        base.WndProc(ref message);
    }
    public static void Run() {
        var listener=new KeyboardActivity();
        listener.CreateHandle(new CreateParams {Parent=new IntPtr(-3)});
        var device=new Device {page=1,usage=6,flags=0x100,target=listener.Handle};
        if(!RegisterRawInputDevices(new[]{device},1,(uint)Marshal.SizeOf(device)))
            throw new InvalidOperationException("Keyboard activity unavailable");
        var exit=new Thread(delegate(){
            try { Console.ReadLine(); } finally { Environment.Exit(0); }
        });
        exit.IsBackground=true;
        exit.Start();
        Console.WriteLine("ready");
        Application.Run();
    }
}
