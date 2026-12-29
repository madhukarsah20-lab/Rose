using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;

namespace RoseVideoTools
{
    public static class FrameCaptureServer
    {
        private static string GetMime(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js":   return "application/javascript; charset=utf-8";
                case ".css":  return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".png":  return "image/png";
                case ".jpg":
                case ".jpeg": return "image/jpeg";
                case ".ttf":  return "font/ttf";
                default:      return "application/octet-stream";
            }
        }

        private static byte[] ReadExact(NetworkStream ns, int len)
        {
            byte[] buf = new byte[len];
            int off = 0;
            while (off < len)
            {
                int n = ns.Read(buf, off, len - off);
                if (n <= 0) break;
                off += n;
            }
            if (off < len)
            {
                byte[] trimmed = new byte[off];
                Buffer.BlockCopy(buf, 0, trimmed, 0, off);
                return trimmed;
            }
            return buf;
        }

        private static void WriteResponse(NetworkStream ns, int status, string statusText, string contentType, byte[] body)
        {
            string header = string.Format(
                "HTTP/1.1 {0} {1}\r\nContent-Type: {2}\r\nContent-Length: {3}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n",
                status, statusText, contentType, body.Length);
            byte[] hBytes = Encoding.ASCII.GetBytes(header);
            ns.Write(hBytes, 0, hBytes.Length);
            if (body.Length > 0) ns.Write(body, 0, body.Length);
            ns.Flush();
        }

        public static int RunCapture(string projectDir, string framesDir, string chromePath, int port, int timeoutSec)
        {
            if (Directory.Exists(framesDir))
            {
                foreach (string f in Directory.GetFiles(framesDir, "frame_*.png"))
                    File.Delete(f);
            }
            else
            {
                Directory.CreateDirectory(framesDir);
            }

            string rootFull = Path.GetFullPath(projectDir);
            TcpListener listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();

            int frameCount = 0;
            bool done = false;
            string errorMsg = null;
            object countLock = new object();
            ManualResetEvent doneEvt = new ManualResetEvent(false);

            Task serverTask = Task.Run(() =>
            {
                while (!done)
                {
                    TcpClient client;
                    try { client = listener.AcceptTcpClient(); }
                    catch { break; }

                    Task.Run(() =>
                    {
                        using (client)
                        using (NetworkStream ns = client.GetStream())
                        {
                            try
                            {
                                client.ReceiveTimeout = 15000;
                                // Read headers until \r\n\r\n
                                MemoryStream headerMs = new MemoryStream();
                                byte[] one = new byte[1];
                                int match = 0;
                                byte[] endSeq = { 13, 10, 13, 10 };
                                while (true)
                                {
                                    int r = ns.Read(one, 0, 1);
                                    if (r <= 0) return;
                                    headerMs.WriteByte(one[0]);
                                    if (one[0] == endSeq[match])
                                    {
                                        match++;
                                        if (match == 4) break;
                                    }
                                    else
                                    {
                                        match = (one[0] == 13) ? 1 : 0;
                                    }
                                    if (headerMs.Length > 65536) return;
                                }

                                string headerStr = Encoding.ASCII.GetString(headerMs.ToArray());
                                string[] lines = headerStr.Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                                if (lines.Length == 0) return;
                                string[] reqLine = lines[0].Split(' ');
                                if (reqLine.Length < 2) return;
                                string method = reqLine[0];
                                string target = reqLine[1];

                                int contentLength = 0;
                                for (int i = 1; i < lines.Length; i++)
                                {
                                    if (lines[i].StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                                    {
                                        int.TryParse(lines[i].Substring(15).Trim(), out contentLength);
                                    }
                                }

                                string pathPart = target;
                                string queryPart = "";
                                int qi = target.IndexOf('?');
                                if (qi >= 0)
                                {
                                    pathPart = target.Substring(0, qi);
                                    queryPart = target.Substring(qi + 1);
                                }

                                if (method == "POST" && pathPart == "/frame")
                                {
                                    string idxStr = "0000";
                                    foreach (string kv in queryPart.Split('&'))
                                    {
                                        if (kv.StartsWith("idx=")) idxStr = kv.Substring(4);
                                    }
                                    byte[] body = contentLength > 0 ? ReadExact(ns, contentLength) : new byte[0];
                                    string outFile = Path.Combine(framesDir, "frame_" + idxStr + ".png");
                                    File.WriteAllBytes(outFile, body);
                                    int cNow;
                                    lock (countLock) { frameCount++; cNow = frameCount; }
                                    if (cNow % 50 == 0 || cNow == 1 || cNow == 450)
                                        Console.WriteLine(string.Format("[capture] frame {0} saved ({1}, {2} bytes)", cNow, idxStr, body.Length));
                                    WriteResponse(ns, 200, "OK", "text/plain", Encoding.ASCII.GetBytes("ok"));
                                }
                                else if (method == "POST" && pathPart == "/done")
                                {
                                    WriteResponse(ns, 200, "OK", "text/plain", Encoding.ASCII.GetBytes("done"));
                                    Console.WriteLine(string.Format("[capture] DONE received ({0} frames)", frameCount));
                                    done = true;
                                    doneEvt.Set();
                                }
                                else if (method == "POST" && pathPart == "/error")
                                {
                                    byte[] body = contentLength > 0 ? ReadExact(ns, contentLength) : new byte[0];
                                    errorMsg = Encoding.UTF8.GetString(body);
                                    Console.WriteLine("[capture] CLIENT ERROR: " + errorMsg);
                                    WriteResponse(ns, 200, "OK", "text/plain", Encoding.ASCII.GetBytes("err"));
                                    done = true;
                                    doneEvt.Set();
                                }
                                else if (method == "GET")
                                {
                                    string rel = pathPart.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                                    if (string.IsNullOrEmpty(rel)) rel = "render.html";
                                    string full = Path.GetFullPath(Path.Combine(rootFull, rel));
                                    if (!full.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
                                    {
                                        WriteResponse(ns, 404, "Not Found", "text/plain", Encoding.ASCII.GetBytes("404"));
                                    }
                                    else
                                    {
                                        byte[] fileBytes = File.ReadAllBytes(full);
                                        WriteResponse(ns, 200, "OK", GetMime(full), fileBytes);
                                    }
                                }
                                else
                                {
                                    WriteResponse(ns, 200, "OK", "text/plain", new byte[0]);
                                }
                            }
                            catch (Exception ex)
                            {
                                Console.WriteLine("[capture] socket error: " + ex.Message);
                            }
                        }
                    });
                }
            });

            string url = string.Format("http://127.0.0.1:{0}/render.html?export=1", port);
            string tempProfile = Path.Combine(Path.GetTempPath(), "rose_chrome_prof_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempProfile);

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = chromePath,
                Arguments = string.Format(
                    "--headless=new --no-sandbox --disable-gpu-sandbox --disable-dev-shm-usage " +
                    "--disable-background-timer-throttling --disable-renderer-backgrounding " +
                    "--enable-logging=stderr --v=0 " +
                    "--user-data-dir=\"{0}\" --window-size=1080,1920 \"{1}\"",
                    tempProfile, url),
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };

            Process proc = null;
            try
            {
                Console.WriteLine("[capture] Launching headless Chrome -> " + url);
                proc = Process.Start(psi);
                proc.ErrorDataReceived += (s, e) => { if (e.Data != null && (e.Data.Contains("CONSOLE") || e.Data.Contains("ERROR"))) Console.WriteLine("[chrome] " + e.Data); };
                proc.BeginErrorReadLine();
                bool okWait = doneEvt.WaitOne(timeoutSec * 1000);
                if (!okWait)
                    Console.WriteLine(string.Format("[capture] TIMEOUT after {0}s (captured {1} frames)", timeoutSec, frameCount));
            }
            finally
            {
                done = true;
                try { if (proc != null && !proc.HasExited) proc.Kill(); } catch { }
                try { listener.Stop(); } catch { }
                try { serverTask.Wait(1500); } catch { }
                try { Thread.Sleep(400); Directory.Delete(tempProfile, true); } catch { }
            }

            if (errorMsg != null) throw new Exception("Render error: " + errorMsg);
            return frameCount;
        }
    }
}
