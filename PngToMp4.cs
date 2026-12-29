using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;

namespace RoseVideoTools
{
    public static class PngToMp4Encoder
    {
        private static readonly Guid MF_MT_MAJOR_TYPE = new Guid("48eba18e-f8c9-4687-bf11-0a74c9f96a8f");
        private static readonly Guid MF_MT_SUBTYPE = new Guid("f7e34c9a-42e8-4714-b74b-cb29d72c35e5");
        private static readonly Guid MF_MT_AVG_BITRATE = new Guid("20332624-fb0d-4d9e-bd0d-cbf6786c102e");
        private static readonly Guid MF_MT_INTERLACE_MODE = new Guid("e2724bb8-e676-4806-b4b2-a8d6efb44ccd");
        private static readonly Guid MF_MT_FRAME_SIZE = new Guid("1652c33d-d6b2-4012-b834-72030849a37d");
        private static readonly Guid MF_MT_FRAME_RATE = new Guid("c459a2e8-3d2c-4e44-b132-fee5156c7bb0");
        private static readonly Guid MF_MT_PIXEL_ASPECT_RATIO = new Guid("c6376a1e-8d0a-4027-be45-6d9a0ad39bb6");
        private static readonly Guid MF_MT_MPEG2_PROFILE = new Guid("ad76a80b-2d5c-4e0b-b375-64e520137036");
        private static readonly Guid MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS = new Guid("a634a91c-822b-41b9-a494-4de4643612b0");

        private static readonly Guid MFMediaType_Video = new Guid("73646976-0000-0010-8000-00aa00389b71");
        private static readonly Guid MFVideoFormat_H264 = new Guid("34363248-0000-0010-8000-00aa00389b71");
        private static readonly Guid MFVideoFormat_RGB32 = new Guid("00000016-0000-0010-8000-00aa00389b71");

        private const uint MF_VERSION = 0x00020070;
        private const uint MFSTARTUP_NOSOCKET = 1;
        private const uint MFVideoInterlace_Progressive = 2;
        private const int eAVEncH264VProfile_High = 100;

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFStartup(uint version, uint dwFlags);

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFShutdown();

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFCreateMediaType(out IMFMediaType ppMFType);

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFCreateAttributes(out IMFAttributes ppMFAttributes, uint cInitialSize);

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFCreateMemoryBuffer(uint cbMaxLength, out IMFMediaBuffer ppBuffer);

        [DllImport("mfplat.dll", ExactSpelling = true)]
        private static extern int MFCreateSample(out IMFSample ppIMFSample);

        [DllImport("mfreadwrite.dll", ExactSpelling = true, CharSet = CharSet.Unicode)]
        private static extern int MFCreateSinkWriterFromURL(
            string pwszOutputURL,
            IntPtr pByteStream,
            IMFAttributes pAttributes,
            out IMFSinkWriter ppSinkWriter);

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("2cd2d921-c447-44a7-a13c-4adabfc247e3")]
        private interface IMFAttributes
        {
            int GetItem(ref Guid guidKey, IntPtr pValue);
            int GetItemType(ref Guid guidKey, out int pType);
            int CompareItem(ref Guid guidKey, IntPtr Value, out bool pbResult);
            int Compare(IMFAttributes pTheirs, int MatchType, out bool pbResult);
            int GetUINT32(ref Guid guidKey, out uint punValue);
            int GetUINT64(ref Guid guidKey, out ulong punValue);
            int GetDouble(ref Guid guidKey, out double pfValue);
            int GetGUID(ref Guid guidKey, out Guid pguidValue);
            int GetStringLength(ref Guid guidKey, out uint pcchLength);
            int GetString(ref Guid guidKey, IntPtr pwszValue, uint cchBufSize, out uint pcchLength);
            int GetAllocatedString(ref Guid guidKey, out IntPtr ppwszValue, out uint pcchLength);
            int GetBlobSize(ref Guid guidKey, out uint pcbBlobSize);
            int GetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize, out uint pcbBlobSize);
            int GetAllocatedBlob(ref Guid guidKey, out IntPtr ppBuf, out uint pcbSize);
            int GetUnknown(ref Guid guidKey, ref Guid riid, out IntPtr ppv);
            int SetItem(ref Guid guidKey, IntPtr Value);
            int DeleteItem(ref Guid guidKey);
            int DeleteAllItems();
            int SetUINT32(ref Guid guidKey, uint unValue);
            int SetUINT64(ref Guid guidKey, ulong unValue);
            int SetDouble(ref Guid guidKey, double fValue);
            int SetGUID(ref Guid guidKey, ref Guid guidValue);
            int SetString(ref Guid guidKey, [MarshalAs(UnmanagedType.LPWStr)] string wszValue);
            int SetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize);
            int SetUnknown(ref Guid guidKey, [MarshalAs(UnmanagedType.IUnknown)] object pUnknown);
            int LockStore();
            int UnlockStore();
            int GetCount(out uint pcItems);
            int GetItemByIndex(uint unIndex, out Guid pguidKey, IntPtr pValue);
            int CopyAllItems(IMFAttributes pDest);
        }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("44ae0fa8-ea31-4109-8d2e-4cae4997c555")]
        private interface IMFMediaType : IMFAttributes
        {
            new int GetItem(ref Guid guidKey, IntPtr pValue);
            new int GetItemType(ref Guid guidKey, out int pType);
            new int CompareItem(ref Guid guidKey, IntPtr Value, out bool pbResult);
            new int Compare(IMFAttributes pTheirs, int MatchType, out bool pbResult);
            new int GetUINT32(ref Guid guidKey, out uint punValue);
            new int GetUINT64(ref Guid guidKey, out ulong punValue);
            new int GetDouble(ref Guid guidKey, out double pfValue);
            new int GetGUID(ref Guid guidKey, out Guid pguidValue);
            new int GetStringLength(ref Guid guidKey, out uint pcchLength);
            new int GetString(ref Guid guidKey, IntPtr pwszValue, uint cchBufSize, out uint pcchLength);
            new int GetAllocatedString(ref Guid guidKey, out IntPtr ppwszValue, out uint pcchLength);
            new int GetBlobSize(ref Guid guidKey, out uint pcbBlobSize);
            new int GetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize, out uint pcbBlobSize);
            new int GetAllocatedBlob(ref Guid guidKey, out IntPtr ppBuf, out uint pcbSize);
            new int GetUnknown(ref Guid guidKey, ref Guid riid, out IntPtr ppv);
            new int SetItem(ref Guid guidKey, IntPtr Value);
            new int DeleteItem(ref Guid guidKey);
            new int DeleteAllItems();
            new int SetUINT32(ref Guid guidKey, uint unValue);
            new int SetUINT64(ref Guid guidKey, ulong unValue);
            new int SetDouble(ref Guid guidKey, double fValue);
            new int SetGUID(ref Guid guidKey, ref Guid guidValue);
            new int SetString(ref Guid guidKey, [MarshalAs(UnmanagedType.LPWStr)] string wszValue);
            new int SetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize);
            new int SetUnknown(ref Guid guidKey, [MarshalAs(UnmanagedType.IUnknown)] object pUnknown);
            new int LockStore();
            new int UnlockStore();
            new int GetCount(out uint pcItems);
            new int GetItemByIndex(uint unIndex, out Guid pguidKey, IntPtr pValue);
            new int CopyAllItems(IMFAttributes pDest);
        }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("045fa593-8799-42b8-bc8d-8968c6453507")]
        private interface IMFMediaBuffer
        {
            int Lock(out IntPtr ppbBuffer, out uint pcbMaxLength, out uint pcbCurrentLength);
            int Unlock();
            int GetCurrentLength(out uint pcbCurrentLength);
            int SetCurrentLength(uint cbCurrentLength);
            int GetMaxLength(out uint pcbMaxLength);
        }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("c40a00f2-b93a-4d80-ae8c-5a1c634f58e4")]
        private interface IMFSample : IMFAttributes
        {
            new int GetItem(ref Guid guidKey, IntPtr pValue);
            new int GetItemType(ref Guid guidKey, out int pType);
            new int CompareItem(ref Guid guidKey, IntPtr Value, out bool pbResult);
            new int Compare(IMFAttributes pTheirs, int MatchType, out bool pbResult);
            new int GetUINT32(ref Guid guidKey, out uint punValue);
            new int GetUINT64(ref Guid guidKey, out ulong punValue);
            new int GetDouble(ref Guid guidKey, out double pfValue);
            new int GetGUID(ref Guid guidKey, out Guid pguidValue);
            new int GetStringLength(ref Guid guidKey, out uint pcchLength);
            new int GetString(ref Guid guidKey, IntPtr pwszValue, uint cchBufSize, out uint pcchLength);
            new int GetAllocatedString(ref Guid guidKey, out IntPtr ppwszValue, out uint pcchLength);
            new int GetBlobSize(ref Guid guidKey, out uint pcbBlobSize);
            new int GetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize, out uint pcbBlobSize);
            new int GetAllocatedBlob(ref Guid guidKey, out IntPtr ppBuf, out uint pcbSize);
            new int GetUnknown(ref Guid guidKey, ref Guid riid, out IntPtr ppv);
            new int SetItem(ref Guid guidKey, IntPtr Value);
            new int DeleteItem(ref Guid guidKey);
            new int DeleteAllItems();
            new int SetUINT32(ref Guid guidKey, uint unValue);
            new int SetUINT64(ref Guid guidKey, ulong unValue);
            new int SetDouble(ref Guid guidKey, double fValue);
            new int SetGUID(ref Guid guidKey, ref Guid guidValue);
            new int SetString(ref Guid guidKey, [MarshalAs(UnmanagedType.LPWStr)] string wszValue);
            new int SetBlob(ref Guid guidKey, IntPtr pBuf, uint cbBufSize);
            new int SetUnknown(ref Guid guidKey, [MarshalAs(UnmanagedType.IUnknown)] object pUnknown);
            new int LockStore();
            new int UnlockStore();
            new int GetCount(out uint pcItems);
            new int GetItemByIndex(uint unIndex, out Guid pguidKey, IntPtr pValue);
            new int CopyAllItems(IMFAttributes pDest);
            int GetSampleFlags(out uint pdwSampleFlags);
            int SetSampleFlags(uint dwSampleFlags);
            int GetSampleTime(out long phnsSampleTime);
            int SetSampleTime(long hnsSampleTime);
            int GetSampleDuration(out long phnsSampleDuration);
            int SetSampleDuration(long hnsSampleDuration);
            int GetBufferCount(out uint pdwBufferCount);
            int GetBufferByIndex(uint dwIndex, out IMFMediaBuffer ppBuffer);
            int ConvertToContiguousBuffer(out IMFMediaBuffer ppBuffer);
            int AddBuffer(IMFMediaBuffer pBuffer);
            int RemoveBufferByIndex(uint dwIndex);
            int RemoveAllBuffers();
            int GetTotalLength(out uint pcbTotalLength);
            int CopyToBuffer(IMFMediaBuffer pBuffer);
        }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("3137f1cd-fe5e-4805-a5d8-fb477448cb3d")]
        private interface IMFSinkWriter
        {
            int AddStream(IMFMediaType pTargetMediaType, out uint pdwStreamIndex);
            int SetInputMediaType(uint dwStreamIndex, IMFMediaType pInputMediaType, IMFAttributes pEncodingParameters);
            int BeginWriting();
            int WriteSample(uint dwStreamIndex, IMFSample pSample);
            int SendStreamTick(uint dwStreamIndex, long llTimestamp);
            int PlaceMarker(uint dwStreamIndex, int eMarkerType, IntPtr pvContext);
            int NotifyEndOfSegment(uint dwStreamIndex);
            int Flush(uint dwStreamIndex);
            int DoFinalize();
            int GetServiceForStream(uint dwStreamIndex, ref Guid guidService, ref Guid riid, out IntPtr ppvObject);
            int GetStatistics(uint dwStreamIndex, IntPtr pStats);
        }

        private static ulong Pack2(uint hi, uint lo) { return ((ulong)hi << 32) | lo; }
        private static void CheckHR(int hr, string label)
        {
            if (hr < 0) throw new COMException(label + " failed: 0x" + hr.ToString("X8"), hr);
        }

        public static void EncodeFolder(string framesDir, string pattern, string outputPath, int fps, uint bitrateBps)
        {
            string[] files = Directory.GetFiles(framesDir, pattern);
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            if (files.Length == 0) throw new FileNotFoundException("No frame files found in " + framesDir);

            int width, height;
            using (Bitmap probe = new Bitmap(files[0]))
            {
                width = probe.Width;
                height = probe.Height;
            }
            if ((width & 1) != 0 || (height & 1) != 0)
                throw new ArgumentException("Width and height must be even for H.264.");

            CheckHR(MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET), "MFStartup");
            try
            {
                IMFAttributes attrs;
                CheckHR(MFCreateAttributes(out attrs, 1), "MFCreateAttributes");
                Guid hwKey = MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS;
                CheckHR(attrs.SetUINT32(ref hwKey, 1), "SetHW");

                if (File.Exists(outputPath)) File.Delete(outputPath);

                IMFSinkWriter writer;
                CheckHR(MFCreateSinkWriterFromURL(outputPath, IntPtr.Zero, attrs, out writer), "MFCreateSinkWriterFromURL");

                Guid kMajor = MF_MT_MAJOR_TYPE;
                Guid kSub = MF_MT_SUBTYPE;
                Guid kBitrate = MF_MT_AVG_BITRATE;
                Guid kInterlace = MF_MT_INTERLACE_MODE;
                Guid kFrameSize = MF_MT_FRAME_SIZE;
                Guid kFrameRate = MF_MT_FRAME_RATE;
                Guid kPar = MF_MT_PIXEL_ASPECT_RATIO;
                Guid kProfile = MF_MT_MPEG2_PROFILE;
                Guid gVid = MFMediaType_Video;
                Guid gH264 = MFVideoFormat_H264;
                Guid gRgb = MFVideoFormat_RGB32;

                IMFMediaType outType;
                CheckHR(MFCreateMediaType(out outType), "MFCreateMediaType(out)");
                CheckHR(outType.SetGUID(ref kMajor, ref gVid), "out major");
                CheckHR(outType.SetGUID(ref kSub, ref gH264), "out sub");
                CheckHR(outType.SetUINT32(ref kBitrate, bitrateBps), "out bitrate");
                CheckHR(outType.SetUINT32(ref kInterlace, MFVideoInterlace_Progressive), "out interlace");
                CheckHR(outType.SetUINT64(ref kFrameSize, Pack2((uint)width, (uint)height)), "out size");
                CheckHR(outType.SetUINT64(ref kFrameRate, Pack2((uint)fps, 1)), "out rate");
                CheckHR(outType.SetUINT64(ref kPar, Pack2(1, 1)), "out par");
                CheckHR(outType.SetUINT32(ref kProfile, (uint)eAVEncH264VProfile_High), "out profile");

                uint streamIndex;
                CheckHR(writer.AddStream(outType, out streamIndex), "AddStream");

                IMFMediaType inType;
                CheckHR(MFCreateMediaType(out inType), "MFCreateMediaType(in)");
                CheckHR(inType.SetGUID(ref kMajor, ref gVid), "in major");
                CheckHR(inType.SetGUID(ref kSub, ref gRgb), "in sub");
                CheckHR(inType.SetUINT32(ref kInterlace, MFVideoInterlace_Progressive), "in interlace");
                CheckHR(inType.SetUINT64(ref kFrameSize, Pack2((uint)width, (uint)height)), "in size");
                CheckHR(inType.SetUINT64(ref kFrameRate, Pack2((uint)fps, 1)), "in rate");
                CheckHR(inType.SetUINT64(ref kPar, Pack2(1, 1)), "in par");

                CheckHR(writer.SetInputMediaType(streamIndex, inType, null), "SetInputMediaType");
                CheckHR(writer.BeginWriting(), "BeginWriting");

                long frameDuration = 10000000L / fps; // 100-ns units
                int strideBytes = width * 4;
                uint bufferSize = (uint)(strideBytes * height);
                byte[] rowBuf = new byte[strideBytes];

                for (int i = 0; i < files.Length; i++)
                {
                    IMFMediaBuffer mediaBuf;
                    CheckHR(MFCreateMemoryBuffer(bufferSize, out mediaBuf), "MFCreateMemoryBuffer");

                    IntPtr destPtr;
                    uint maxLen, curLen;
                    CheckHR(mediaBuf.Lock(out destPtr, out maxLen, out curLen), "Buffer.Lock");

                    using (Bitmap bmp = new Bitmap(files[i]))
                    {
                        Rectangle rect = new Rectangle(0, 0, width, height);
                        BitmapData bd = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                        try
                        {
                            // Media Foundation RGB32 expects bottom-up scanlines!
                            for (int y = 0; y < height; y++)
                            {
                                IntPtr srcRow = IntPtr.Add(bd.Scan0, (height - 1 - y) * bd.Stride);
                                IntPtr dstRow = IntPtr.Add(destPtr, y * strideBytes);
                                Marshal.Copy(srcRow, rowBuf, 0, strideBytes);
                                Marshal.Copy(rowBuf, 0, dstRow, strideBytes);
                            }
                        }
                        finally
                        {
                            bmp.UnlockBits(bd);
                        }
                    }

                    CheckHR(mediaBuf.Unlock(), "Buffer.Unlock");
                    CheckHR(mediaBuf.SetCurrentLength(bufferSize), "SetCurrentLength");

                    IMFSample sample;
                    CheckHR(MFCreateSample(out sample), "MFCreateSample");
                    CheckHR(sample.AddBuffer(mediaBuf), "AddBuffer");
                    CheckHR(sample.SetSampleTime(i * frameDuration), "SetSampleTime");
                    CheckHR(sample.SetSampleDuration(frameDuration), "SetSampleDuration");
                    CheckHR(writer.WriteSample(streamIndex, sample), "WriteSample");

                    Marshal.ReleaseComObject(sample);
                    Marshal.ReleaseComObject(mediaBuf);
                }

                CheckHR(writer.DoFinalize(), "DoFinalize");
                Marshal.ReleaseComObject(writer);
                Marshal.ReleaseComObject(inType);
                Marshal.ReleaseComObject(outType);
                Marshal.ReleaseComObject(attrs);

                Console.WriteLine("Encoded " + files.Length + " frames (" + width + "x" + height + " @ " + fps + "fps) -> " + outputPath);
            }
            finally
            {
                MFShutdown();
            }
        }
    }
}
