// PrismFlow WASAPI Loopback Audio Beat & Spectrum Helper
// Captures Windows system playback audio via Core Audio WASAPI loopback (no microphone,
// no audio recording/storage), computes a 512-point FFT + 8 logarithmic bands + onset beat
// detection (adapted from RaptorSense BeatDetector.cs, GPL-3.0), and streams numeric levels.

using System;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

public static class AudioBeat
{
    const uint CLSCTX_ALL = 23;
    const int AUDCLNT_SHAREMODE_SHARED = 0;
    const uint AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
    const uint AUDCLNT_BUFFERFLAGS_SILENT = 0x2;
    const int FftSize = 512;

    static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorCom { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        [PreserveSig]
        int Initialize(int shareMode, uint streamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr audioSessionGuid);
        [PreserveSig]
        int GetBufferSize(out uint pNumBufferFrames);
        [PreserveSig]
        int GetStreamLatency(out long phnsLatency);
        [PreserveSig]
        int GetCurrentPadding(out uint pNumPaddingFrames);
        [PreserveSig]
        int IsFormatSupported(int shareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
        [PreserveSig]
        int GetMixFormat(out IntPtr ppDeviceFormat);
        [PreserveSig]
        int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
        [PreserveSig]
        int Start();
        [PreserveSig]
        int Stop();
        [PreserveSig]
        int Reset();
        [PreserveSig]
        int SetEventHandle(IntPtr eventHandle);
        [PreserveSig]
        int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        [PreserveSig]
        int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
        [PreserveSig]
        int ReleaseBuffer(uint numFramesRead);
        [PreserveSig]
        int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    struct WaveFormatEx
    {
        public ushort FormatTag;
        public ushort Channels;
        public uint SamplesPerSec;
        public uint AvgBytesPerSec;
        public ushort BlockAlign;
        public ushort BitsPerSample;
        public ushort ExtraSize;
    }

    sealed class BeatDetector
    {
        const double MinGapSeconds = 0.2;
        const double AverageSeconds = 1.0;
        const double Rise = 0.1;
        const double Rearm = 0.03;
        const double Floor = 0.18;

        double average;
        double sinceBeat = MinGapSeconds;
        bool armed = true;

        public bool Update(double level, double dt)
        {
            if (double.IsNaN(level) || double.IsInfinity(level) || dt < 0) return false;
            sinceBeat += dt;
            bool beat = armed && sinceBeat >= MinGapSeconds && level >= Floor && level > average + Rise;
            if (beat)
            {
                sinceBeat = 0;
                armed = false;
            }
            else if (level < average + Rearm)
            {
                armed = true;
            }
            average += (level - average) * (1.0 - Math.Exp(-dt / AverageSeconds));
            return beat;
        }
    }

    static readonly double[] HannWindow = BuildHann(FftSize);

    static double[] BuildHann(int n)
    {
        var w = new double[n];
        for (int i = 0; i < n; i++)
            w[i] = 0.5 * (1.0 - Math.Cos(2.0 * Math.PI * i / (n - 1)));
        return w;
    }

    static void Fft(double[] re, double[] im)
    {
        int n = re.Length;
        int j = 0;
        for (int i = 0; i < n; i++)
        {
            if (i < j)
            {
                double tr = re[i]; re[i] = re[j]; re[j] = tr;
                double ti = im[i]; im[i] = im[j]; im[j] = ti;
            }
            int m = n >> 1;
            while (m >= 1 && j >= m) { j -= m; m >>= 1; }
            j += m;
        }
        for (int len = 2; len <= n; len <<= 1)
        {
            double ang = -2.0 * Math.PI / len;
            double wlenR = Math.Cos(ang);
            double wlenI = Math.Sin(ang);
            int half = len >> 1;
            for (int i = 0; i < n; i += len)
            {
                double wr = 1.0, wi = 0.0;
                for (int k = 0; k < half; k++)
                {
                    int u = i + k;
                    int v = u + half;
                    double vr = re[v] * wr - im[v] * wi;
                    double vi = re[v] * wi + im[v] * wr;
                    re[v] = re[u] - vr;
                    im[v] = im[u] - vi;
                    re[u] += vr;
                    im[u] += vi;
                    double nwr = wr * wlenR - wi * wlenI;
                    wi = wr * wlenI + wi * wlenR;
                    wr = nwr;
                }
            }
        }
    }

    static volatile bool stopRequested;

    [STAThread]
    public static void Main()
    {
        Run();
    }

    public static void Run()
    {
        var watcher = new Thread(() =>
        {
            try { Console.In.ReadToEnd(); } catch { }
            stopRequested = true;
        }) { IsBackground = true };
        watcher.Start();

        var inv = CultureInfo.InvariantCulture;
        var ring = new float[FftSize];
        int ringPos = 0;
        var fftRe = new double[FftSize];
        var fftIm = new double[FftSize];
        var smoothBands = new double[8];
        var beatDetector = new BeatDetector();
        double agcPeak = 0.15;
        bool announcedReady = false;

        // 8 logarithmic frequency edges (Hz) from sub-bass to sparkle.
        double[] edges = { 35, 90, 180, 360, 720, 1500, 3200, 6800, 14000 };

        while (!stopRequested)
        {
            IMMDeviceEnumerator enumerator = null;
            IMMDevice device = null;
            IAudioClient client = null;
            IAudioCaptureClient capture = null;
            IntPtr fmtPtr = IntPtr.Zero;

            try
            {
                enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
                int hr = enumerator.GetDefaultAudioEndpoint(0 /* eRender */, 0 /* eConsole */, out device);
                if (hr < 0 || device == null)
                {
                    if (!announcedReady) { Console.WriteLine("ready"); Console.Out.Flush(); announcedReady = true; }
                    Thread.Sleep(500);
                    continue;
                }

                Guid iidClient = IID_IAudioClient;
                object objClient;
                hr = device.Activate(ref iidClient, CLSCTX_ALL, IntPtr.Zero, out objClient);
                if (hr < 0) { Thread.Sleep(400); continue; }
                client = (IAudioClient)objClient;

                hr = client.GetMixFormat(out fmtPtr);
                if (hr < 0 || fmtPtr == IntPtr.Zero) { Thread.Sleep(400); continue; }
                var fmt = (WaveFormatEx)Marshal.PtrToStructure(fmtPtr, typeof(WaveFormatEx));
                int channels = Math.Max(1, (int)fmt.Channels);
                int bytesPerSample = Math.Max(1, fmt.BitsPerSample / 8);
                int frameBytes = Math.Max(1, (int)fmt.BlockAlign);
                int sampleRate = (int)Math.Max(8000, fmt.SamplesPerSec);
                bool isFloat = fmt.FormatTag == 3 || (fmt.FormatTag == 0xFFFE && bytesPerSample == 4);

                // 30 ms shared loopback buffer for snappy drum/bass hits.
                long bufferDuration = 30 * 10000L;
                hr = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, bufferDuration, 0, fmtPtr, IntPtr.Zero);
                if (hr < 0) { Thread.Sleep(400); continue; }

                Guid iidCap = IID_IAudioCaptureClient;
                object objCap;
                hr = client.GetService(ref iidCap, out objCap);
                if (hr < 0) { Thread.Sleep(400); continue; }
                capture = (IAudioCaptureClient)objCap;

                hr = client.Start();
                if (hr < 0) { Thread.Sleep(400); continue; }

                if (!announcedReady)
                {
                    Console.WriteLine("ready");
                    Console.Out.Flush();
                    announcedReady = true;
                }

                var tickWatch = Stopwatch.StartNew();
                var dataWatch = Stopwatch.StartNew();
                long lastEmitMs = 0;

                while (!stopRequested)
                {
                    uint nextFrames;
                    hr = capture.GetNextPacketSize(out nextFrames);
                    if (hr < 0) break;

                    while (nextFrames > 0 && !stopRequested)
                    {
                        IntPtr dataPtr;
                        uint numFrames;
                        uint flags;
                        ulong devPos, qpcPos;
                        hr = capture.GetBuffer(out dataPtr, out numFrames, out flags, out devPos, out qpcPos);
                        if (hr < 0) break;

                        bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
                        if (silent)
                        {
                            for (int f = 0; f < numFrames; f++)
                            {
                                ring[ringPos] = 0f;
                                ringPos = (ringPos + 1) & (FftSize - 1);
                            }
                        }
                        else if (dataPtr != IntPtr.Zero && numFrames > 0)
                        {
                            int totalBytes = (int)(numFrames * frameBytes);
                            var managed = new byte[totalBytes];
                            Marshal.Copy(dataPtr, managed, 0, totalBytes);
                            for (int f = 0; f < numFrames; f++)
                            {
                                float sum = 0f;
                                int baseOff = f * frameBytes;
                                for (int ch = 0; ch < channels; ch++)
                                {
                                    int at = baseOff + ch * bytesPerSample;
                                    if (at + bytesPerSample > totalBytes) break;
                                    if (isFloat && bytesPerSample == 4)
                                        sum += BitConverter.ToSingle(managed, at);
                                    else if (bytesPerSample == 2)
                                        sum += BitConverter.ToInt16(managed, at) / 32768f;
                                }
                                ring[ringPos] = sum / channels;
                                ringPos = (ringPos + 1) & (FftSize - 1);
                            }
                            dataWatch.Restart();
                        }

                        capture.ReleaseBuffer(numFrames);
                        hr = capture.GetNextPacketSize(out nextFrames);
                        if (hr < 0) break;
                    }
                    if (hr < 0) break;

                    long nowMs = tickWatch.ElapsedMilliseconds;
                    if (nowMs - lastEmitMs >= 30)
                    {
                        double dt = Math.Max(0.01, (nowMs - lastEmitMs) / 1000.0);
                        lastEmitMs = nowMs;

                        bool isSilent = dataWatch.ElapsedMilliseconds > 220;
                        double rms = 0;
                        for (int i = 0; i < FftSize; i++)
                        {
                            double s = isSilent ? 0.0 : ring[(ringPos + i) & (FftSize - 1)];
                            rms += s * s;
                            fftRe[i] = s * HannWindow[i];
                            fftIm[i] = 0.0;
                        }
                        rms = Math.Sqrt(rms / FftSize);

                        if (!isSilent && rms > 0.0005)
                        {
                            Fft(fftRe, fftIm);
                            agcPeak = Math.Max(rms, agcPeak * Math.Exp(-dt / 3.5));
                            if (agcPeak < 0.04) agcPeak = 0.04;
                        }
                        else
                        {
                            agcPeak = Math.Max(0.04, agcPeak * Math.Exp(-dt / 2.5));
                        }

                        double norm = 1.0 / Math.Max(0.05, agcPeak * 1.15);
                        double level = Math.Min(1.0, rms * norm);

                        double binHz = (double)sampleRate / FftSize;
                        for (int b = 0; b < 8; b++)
                        {
                            int lo = Math.Max(1, (int)Math.Floor(edges[b] / binHz));
                            int hi = Math.Min(FftSize / 2 - 1, Math.Max(lo, (int)Math.Ceiling(edges[b + 1] / binHz)));
                            double peak = 0;
                            if (!isSilent && rms > 0.0005)
                            {
                                for (int k = lo; k <= hi; k++)
                                {
                                    double mag = Math.Sqrt(fftRe[k] * fftRe[k] + fftIm[k] * fftIm[k]) / (FftSize * 0.25);
                                    if (mag > peak) peak = mag;
                                }
                            }
                            double scaled = Math.Min(1.0, Math.Pow(peak * norm * 1.35, 0.72));
                            double alpha = scaled > smoothBands[b] ? 0.65 : 0.28;
                            smoothBands[b] = smoothBands[b] + (scaled - smoothBands[b]) * alpha;
                            if (smoothBands[b] < 0.004) smoothBands[b] = 0;
                        }

                        double bass = Math.Min(1.0, smoothBands[0] * 0.62 + smoothBands[1] * 0.38);
                        double mid = Math.Min(1.0, (smoothBands[2] + smoothBands[3] + smoothBands[4]) / 3.0);
                        double high = Math.Min(1.0, (smoothBands[5] + smoothBands[6] + smoothBands[7]) / 3.0);
                        bool beat = !isSilent && beatDetector.Update(bass, dt);

                        Console.Write("a ");
                        Console.Write(level.ToString("0.000", inv)); Console.Write(' ');
                        Console.Write(bass.ToString("0.000", inv)); Console.Write(' ');
                        Console.Write(mid.ToString("0.000", inv)); Console.Write(' ');
                        Console.Write(high.ToString("0.000", inv)); Console.Write(' ');
                        Console.Write(beat ? '1' : '0'); Console.Write(' ');
                        for (int b = 0; b < 8; b++)
                        {
                            if (b > 0) Console.Write(',');
                            Console.Write(smoothBands[b].ToString("0.000", inv));
                        }
                        Console.WriteLine();
                        Console.Out.Flush();
                    }

                    Thread.Sleep(10);
                }

                try { client.Stop(); } catch { }
            }
            catch
            {
                if (!announcedReady) { Console.WriteLine("ready"); Console.Out.Flush(); announcedReady = true; }
                Thread.Sleep(500);
            }
            finally
            {
                if (fmtPtr != IntPtr.Zero) Marshal.FreeCoTaskMem(fmtPtr);
                if (capture != null) Marshal.ReleaseComObject(capture);
                if (client != null) Marshal.ReleaseComObject(client);
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }
    }
}
