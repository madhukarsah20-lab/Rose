using System;
using System.IO;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace RoseVideoTools
{
    public static class PrepareRoseAssets
    {
        private static int[] LoadBgra(string path, out int w, out int h)
        {
            using (Bitmap src = new Bitmap(path))
            {
                w = src.Width;
                h = src.Height;
                using (Bitmap argb = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                {
                    using (Graphics g = Graphics.FromImage(argb))
                        g.DrawImage(src, 0, 0, w, h);
                    BitmapData bd = argb.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                    int[] px = new int[w * h];
                    Marshal.Copy(bd.Scan0, px, 0, px.Length);
                    argb.UnlockBits(bd);
                    return px;
                }
            }
        }

        private static void SaveBgra(string path, int[] px, int w, int h)
        {
            using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb))
            {
                BitmapData bd = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
                Marshal.Copy(px, 0, bd.Scan0, px.Length);
                bmp.UnlockBits(bd);
                bmp.Save(path, ImageFormat.Png);
            }
        }

        private static void FindBestShift(int[] refPx, int rw, int rh, int[] tgtPx, int tw, int th,
            out int bestDx, out int bestDy, out double bestErr)
        {
            bestDx = 0; bestDy = 0; bestErr = double.MaxValue;
            for (int dy = -60; dy <= 60; dy += 4)
            {
                for (int dx = -40; dx <= 40; dx += 4)
                {
                    double err = ComputeLeafError(refPx, rw, rh, tgtPx, tw, th, dx, dy, 4);
                    if (err < bestErr) { bestErr = err; bestDx = dx; bestDy = dy; }
                }
            }
            int cDx = bestDx, cDy = bestDy;
            for (int dy = cDy - 5; dy <= cDy + 5; dy++)
            {
                for (int dx = cDx - 5; dx <= cDx + 5; dx++)
                {
                    double err = ComputeLeafError(refPx, rw, rh, tgtPx, tw, th, dx, dy, 2);
                    if (err < bestErr) { bestErr = err; bestDx = dx; bestDy = dy; }
                }
            }
        }

        private static double ComputeLeafError(int[] refPx, int rw, int rh, int[] tgtPx, int tw, int th, int dx, int dy, int step)
        {
            double sum = 0; int cnt = 0;
            for (int y = 580; y < 950; y += step)
            {
                int ty = y - dy;
                if (ty < 0 || ty >= th) continue;
                for (int x = 110; x < 900; x += step)
                {
                    int tx = x - dx;
                    if (tx < 0 || tx >= tw) continue;
                    int rp = refPx[y * rw + x];
                    int tp = tgtPx[ty * tw + tx];
                    int rg = (rp >> 8) & 255, rr = (rp >> 16) & 255;
                    int tg = (tp >> 8) & 255, tr = (tp >> 16) & 255;
                    if (rg > 30 || tg > 30)
                    {
                        double dg = rg - tg, dr = rr - tr;
                        sum += dg * dg + 0.5 * dr * dr;
                        cnt++;
                    }
                }
            }
            return cnt > 100 ? sum / cnt : double.MaxValue;
        }

        // Clean pure-black -> straight alpha with gentle un-premultiply so edges look razor clean on #000000 and over glowing aura
        private static int[] KeyBlackToAlpha(int[] px, int w, int h, int shiftX, int shiftY, int outW, int outH)
        {
            int[] dst = new int[outW * outH];
            for (int y = 0; y < outH; y++)
            {
                int sy = y - shiftY;
                if (sy < 0 || sy >= h) continue;
                for (int x = 0; x < outW; x++)
                {
                    int sx = x - shiftX;
                    if (sx < 0 || sx >= w) continue;
                    int c = px[sy * w + sx];
                    int r = (c >> 16) & 255;
                    int g = (c >> 8) & 255;
                    int b = c & 255;
                    int maxC = Math.Max(r, Math.Max(g, b));
                    if (maxC <= 10)
                    {
                        dst[y * outW + x] = 0;
                    }
                    else
                    {
                        float a = maxC < 38 ? (maxC - 10f) / 28f : 1f;
                        int ai = Math.Max(0, Math.Min(255, (int)(a * 255f)));
                        // Keep RGB crisp (no black edge darkening)
                        float boost = a < 1f ? Math.Min(1.6f, 1f / Math.Max(0.25f, a)) : 1f;
                        int orr = Math.Min(255, (int)(r * boost));
                        int ogg = Math.Min(255, (int)(g * boost));
                        int obb = Math.Min(255, (int)(b * boost));
                        dst[y * outW + x] = (ai << 24) | (orr << 16) | (ogg << 8) | obb;
                    }
                }
            }
            return dst;
        }

        // Exact surgical seam between left leaf/petiole and main stem (measured on stage1_bud.jpg)
        private static bool IsLeftLeafPixel(int x, int y)
        {
            // Include the very top arch of left leaf (y >= 548, x < 430)
            if (y < 548 || y > 812) return false;
            if (y < 572) return x < 420;
            // Below y=740 only keep the thin petiole approaching stem around x=460..497
            if (y < 735)
                return x < 490;
            // Petiole smoothly joins main stem at (498, 798)
            double seamX = 490.0 + (y - 735.0) * (10.0 / 63.0);
            return x < seamX;
        }

        // Exact surgical seam between right leaf/petiole and main stem (measured on stage1_bud.jpg)
        private static bool IsRightLeafPixel(int x, int y)
        {
            if (y < 650 || y > 905) return false;
            // Right stem edge sits around x=532..536 from y=650..780, then bends left to x=524 at y=860
            // Also keep the right thorn around (535..560, 725..745) WITH the main stem!
            if (y >= 712 && y <= 752 && x <= 562) return false;
            double seamX;
            if (y < 790) seamX = 537.0;
            else if (y < 855) seamX = 537.0 - (y - 790.0) * (13.0 / 65.0);
            else seamX = 524.0 - (y - 855.0) * (10.0 / 45.0);
            return x > seamX;
        }

        // Keep each stage's natural flower head & sepals above sepalCutY, locked to reference stem/leaves below
        private static int[] LockStemOntoStage(int[] stageAlpha, int[] baseAlpha, int w, int h, int sepalCutY)
        {
            int[] outPx = new int[w * h];
            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    int idx = y * w + x;
                    if (y > sepalCutY + 28)
                    {
                        outPx[idx] = baseAlpha[idx];
                    }
                    else if (y < sepalCutY - 28)
                    {
                        outPx[idx] = stageAlpha[idx];
                    }
                    else
                    {
                        float t = (y - (sepalCutY - 28f)) / 56f;
                        int sp = stageAlpha[idx];
                        int bp = baseAlpha[idx];
                        int sr = (sp >> 16) & 255, sg = (sp >> 8) & 255, sb = sp & 255, sa = (sp >> 24) & 255;
                        int br = (bp >> 16) & 255, bg = (bp >> 8) & 255, bb = bp & 255, ba = (bp >> 24) & 255;
                        // Keep stage flower petals intact if red!
                        if (sa > 30 && sr > 50 && sr > sg * 1.4f)
                        {
                            outPx[idx] = sp;
                        }
                        else
                        {
                            int oa = (int)(sa * (1 - t) + ba * t);
                            int orr = (int)(sr * (1 - t) + br * t);
                            int ogg = (int)(sg * (1 - t) + bg * t);
                            int obb = (int)(sb * (1 - t) + bb * t);
                            outPx[idx] = (oa << 24) | (orr << 16) | (ogg << 8) | obb;
                        }
                    }
                }
            }
            return outPx;
        }

        public static void Run(string assetsDir)
        {
            const int W = 1024, H = 1024;
            string[] names = { "stage1_bud.jpg", "stage2_opening.jpg", "stage3_half.jpg", "stage4_nearfull.jpg", "rose_final.jpg" };
            int refW, refH;
            int[] refPx = LoadBgra(Path.Combine(assetsDir, "stage4_nearfull.jpg"), out refW, out refH);

            int[][] aligned = new int[names.Length][];
            for (int i = 0; i < names.Length; i++)
            {
                int w, h;
                int[] px = LoadBgra(Path.Combine(assetsDir, names[i]), out w, out h);
                int dx, dy; double err;
                FindBestShift(refPx, refW, refH, px, w, h, out dx, out dy, out err);
                Console.WriteLine(string.Format("Align {0}: shift=({1},{2}) leafRMSE={3:F2}", names[i], dx, dy, Math.Sqrt(err)));
                aligned[i] = KeyBlackToAlpha(px, w, h, dx, dy, W, H);
            }

            // Lock lower stem + leaves (below y=618) from stage1_bud (aligned[0]) onto every stage!
            // That keeps ALL 5 stages 100% locked from Scene 2 all the way to Scene 4 with zero shift!
            for (int i = 0; i < aligned.Length; i++)
            {
                // For stages 2-5 use sepalCutY=612 so downward sepals still show nicely while leaves/stem lock perfectly
                int[] merged = LockStemOntoStage(aligned[i], aligned[0], W, H, i == 0 ? 1020 : 620);
                SaveBgra(Path.Combine(assetsDir, string.Format("aligned_s{0}.png", i + 1)), merged, W, H);
            }

            // Extract pure stem_only, left_leaf, right_leaf, and bud_head_only ALL from aligned[0] (stage1_bud)
            // so Scene 2 -> Scene 3 transition is 100% PIXEL IDENTICAL!
            int[] s1 = aligned[0];
            int[] stemOnly = new int[W * H];
            int[] leftLeaf = new int[W * H];
            int[] rightLeaf = new int[W * H];
            int[] budHead = new int[W * H];

            for (int y = 0; y < H; y++)
            {
                for (int x = 0; x < W; x++)
                {
                    int idx = y * W + x;
                    int c = s1[idx];
                    int a = (c >> 24) & 255;
                    if (a == 0) continue;

                    // Soft vertical feather between bud head (y <= 548) and stem (y >= 522)
                    if (y < 555)
                    {
                        float fa = y <= 525 ? 1f : (555f - y) / 30f;
                        int na = (int)(a * fa);
                        budHead[idx] = (na << 24) | (c & 0x00FFFFFF);
                    }

                    if (y >= 525)
                    {
                        if (IsLeftLeafPixel(x, y))
                        {
                            // Exclude tiny sepal tip near top-right of left box (if above y=590 and x > 435)
                            if (y < 595 && x > 410) continue;
                            leftLeaf[idx] = c;
                        }
                        else if (IsRightLeafPixel(x, y))
                        {
                            rightLeaf[idx] = c;
                        }
                        else
                        {
                            // Exclude sepal flare above y=555 (keep narrow green stem neck x=485..545!)
                            if (y < 560 && (x < 488 || x > 548)) continue;
                            // Soft top fade at y=525..545 so bud sits cleanly on top
                            float sa = y >= 548 ? 1f : (y - 525f) / 23f;
                            int na = (int)(a * sa);
                            stemOnly[idx] = (na << 24) | (c & 0x00FFFFFF);
                        }
                    }
                }
            }

            // Detect stray isolated specks in left_leaf/right_leaf/stem_only
            leftLeaf = KeepLargestComponent(leftLeaf, W, H);
            rightLeaf = KeepLargestComponent(rightLeaf, W, H);
            stemOnly = KeepLargestComponent(stemOnly, W, H);

            SaveBgra(Path.Combine(assetsDir, "stem_only.png"), stemOnly, W, H);
            SaveBgra(Path.Combine(assetsDir, "left_leaf.png"), leftLeaf, W, H);
            SaveBgra(Path.Combine(assetsDir, "right_leaf.png"), rightLeaf, W, H);
            SaveBgra(Path.Combine(assetsDir, "bud_head_only.png"), budHead, W, H);

            // Detect real bright water droplet specular glints on final rose (aligned[4])
            int[] finalPx = aligned[4];
            List<string> glints = new List<string>();
            bool[] used = new bool[W * H];
            for (int y = 60; y < 860; y += 2)
            {
                for (int x = 140; x < 880; x += 2)
                {
                    int idx = y * W + x;
                    if (used[idx]) continue;
                    int c = finalPx[idx];
                    int a = (c >> 24) & 255;
                    if (a < 180) continue;
                    int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                    bool isPetalGlint = (y < 560 && r > 235 && g > 145 && b > 145);
                    bool isLeafGlint = (y > 550 && g > 195 && r > 175 && b > 140);
                    if (isPetalGlint || isLeafGlint)
                    {
                        glints.Add(string.Format("{{\"x\":{0},\"y\":{1},\"kind\":\"{2}\"}}", x, y, isLeafGlint ? "leaf" : "petal"));
                        for (int dy = -28; dy <= 28; dy++)
                        {
                            int ny = y + dy; if (ny < 0 || ny >= H) continue;
                            for (int dx = -28; dx <= 28; dx++)
                            {
                                int nx = x + dx; if (nx < 0 || nx >= W) continue;
                                if (dx * dx + dy * dy <= 28 * 28) used[ny * W + nx] = true;
                            }
                        }
                    }
                }
            }

            Console.WriteLine(string.Format("Clean components saved. Detected {0} droplet glints.", glints.Count));
            string json = "{\n"
                + "  \"width\": 1024,\n"
                + "  \"height\": 1024,\n"
                + "  \"stemBottom\": {\"x\": 442, \"y\": 1022},\n"
                + "  \"stemTop\": {\"x\": 512, \"y\": 535},\n"
                + "  \"budPivot\": {\"x\": 512, \"y\": 530},\n"
                + "  \"leftLeafPivot\": {\"x\": 496, \"y\": 795},\n"
                + "  \"rightLeafPivot\": {\"x\": 516, \"y\": 892},\n"
                + "  \"flowerCenter\": {\"x\": 512, \"y\": 285},\n"
                + "  \"glints\": [\n    " + string.Join(",\n    ", glints) + "\n  ]\n"
                + "}";
            File.WriteAllText(Path.Combine(assetsDir, "rose_meta.json"), json);
        }

        private static int[] KeepLargestComponent(int[] src, int w, int h)
        {
            int[] label = new int[w * h];
            int curLabel = 0;
            int bestLabel = 0, bestCount = 0;
            Queue<int> q = new Queue<int>();

            for (int y = 0; y < h; y++)
            {
                for (int x = 0; x < w; x++)
                {
                    int idx = y * w + x;
                    if (((src[idx] >> 24) & 255) < 12 || label[idx] != 0) continue;
                    curLabel++;
                    int cnt = 0;
                    label[idx] = curLabel;
                    q.Enqueue(idx);
                    while (q.Count > 0)
                    {
                        int p = q.Dequeue();
                        cnt++;
                        int px = p % w, py = p / w;
                        for (int dy = -2; dy <= 2; dy++)
                        {
                            int ny = py + dy; if (ny < 0 || ny >= h) continue;
                            for (int dx = -2; dx <= 2; dx++)
                            {
                                int nx = px + dx; if (nx < 0 || nx >= w) continue;
                                int ni = ny * w + nx;
                                if (label[ni] == 0 && ((src[ni] >> 24) & 255) >= 12)
                                {
                                    label[ni] = curLabel;
                                    q.Enqueue(ni);
                                }
                            }
                        }
                    }
                    if (cnt > bestCount) { bestCount = cnt; bestLabel = curLabel; }
                }
            }

            int[] dst = new int[w * h];
            for (int i = 0; i < w * h; i++)
                if (label[i] == bestLabel) dst[i] = src[i];
            return dst;
        }
    }
}
