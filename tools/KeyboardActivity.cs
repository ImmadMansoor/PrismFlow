// Anonymous key-down activity only.
// Reads ONLY the 1-bit RI_KEY_BREAK flag to ignore key-up events.
// Never reads, stores, logs, or emits scan codes, virtual keys, text, or window titles.
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Diagnostics;
using System.Threading;

public sealed class KeyboardActivity : NativeWindow {
    const uint RID_INPUT = 0x10000003;
    const uint RIM_TYPEKEYBOARD = 1;
    const ushort RI_KEY_BREAK = 0x0001;

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTDEVICE {
        public ushort page, usage;
        public uint flags;
        public IntPtr target;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTHEADER {
        public uint dwType;
        public uint dwSize;
        public IntPtr hDevice;
        public IntPtr wParam;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RAWKEYBOARD {
        public ushort MakeCode;
        public ushort Flags;
        public ushort Reserved;
        public ushort VKey;
        public uint Message;
        public uint ExtraInformation;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUT {
        public RAWINPUTHEADER header;
        public RAWKEYBOARD keyboard;
    }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, out RAWINPUT pData, ref uint pcbSize, uint cbSizeHeader);

    readonly Stopwatch interval = Stopwatch.StartNew();

    protected override void WndProc(ref Message message) {
        if (message.Msg == 0x00ff) {
            uint size = (uint)Marshal.SizeOf(typeof(RAWINPUT));
            uint headerSize = (uint)Marshal.SizeOf(typeof(RAWINPUTHEADER));
            RAWINPUT data;
            if (GetRawInputData(message.LParam, RID_INPUT, out data, ref size, headerSize) != unchecked((uint)-1)
                && data.header.dwType == RIM_TYPEKEYBOARD) {
                // Only inspect the 1-bit break flag: ignore key-up releases.
                bool isKeyDown = (data.keyboard.Flags & RI_KEY_BREAK) == 0;
                if (isKeyDown && interval.ElapsedMilliseconds >= 95) {
                    interval.Restart();
                    Console.WriteLine("pulse");
                    Console.Out.Flush();
                }
            }
        }
        base.WndProc(ref message);
    }

    public static void Run() {
        var listener = new KeyboardActivity();
        listener.CreateHandle(new CreateParams { Parent = new IntPtr(-3) });
        var device = new RAWINPUTDEVICE { page = 1, usage = 6, flags = 0x100, target = listener.Handle };
        if (!RegisterRawInputDevices(new[] { device }, 1, (uint)Marshal.SizeOf(device)))
            throw new InvalidOperationException("Keyboard activity unavailable");
        var exit = new Thread(delegate() {
            try { Console.ReadLine(); } finally { Environment.Exit(0); }
        });
        exit.IsBackground = true;
        exit.Start();
        Console.WriteLine("ready");
        Console.Out.Flush();
        Application.Run();
    }

    [STAThread]
    public static void Main() {
        Run();
    }
}
