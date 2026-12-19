using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Text;

namespace WuxiaLauncher
{
    /// <summary>
    /// 零依赖纯 C# ISO/IEC 18004 二维码编码器（Byte 模式，ECC 纠错等级 M，支持 Version 1-9，最长 180 字节 UTF-8）
    /// </summary>
    internal static class QrCodeGen
    {
        private struct VersionSpec
        {
            public int Version;
            public int TotalCodewords;
            public int EcPerBlock;
            public int Group1Blocks;
            public int Group1Data;
            public int Group2Blocks;
            public int Group2Data;
            public int[] AlignCoords;
        }

        // ISO/IEC 18004 Table 9 & Annex E (ECC Level M, Versions 1..9)
        private static readonly VersionSpec[] Specs = new VersionSpec[]
        {
            new VersionSpec { Version = 1, TotalCodewords = 26,  EcPerBlock = 10, Group1Blocks = 1, Group1Data = 16, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[0] },
            new VersionSpec { Version = 2, TotalCodewords = 44,  EcPerBlock = 16, Group1Blocks = 1, Group1Data = 28, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 18 } },
            new VersionSpec { Version = 3, TotalCodewords = 70,  EcPerBlock = 26, Group1Blocks = 1, Group1Data = 44, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 22 } },
            new VersionSpec { Version = 4, TotalCodewords = 100, EcPerBlock = 18, Group1Blocks = 2, Group1Data = 32, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 26 } },
            new VersionSpec { Version = 5, TotalCodewords = 134, EcPerBlock = 24, Group1Blocks = 2, Group1Data = 43, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 30 } },
            new VersionSpec { Version = 6, TotalCodewords = 172, EcPerBlock = 16, Group1Blocks = 4, Group1Data = 27, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 34 } },
            new VersionSpec { Version = 7, TotalCodewords = 196, EcPerBlock = 18, Group1Blocks = 4, Group1Data = 31, Group2Blocks = 0, Group2Data = 0,  AlignCoords = new int[] { 6, 22, 38 } },
            new VersionSpec { Version = 8, TotalCodewords = 242, EcPerBlock = 22, Group1Blocks = 2, Group1Data = 38, Group2Blocks = 2, Group2Data = 39, AlignCoords = new int[] { 6, 24, 42 } },
            new VersionSpec { Version = 9, TotalCodewords = 292, EcPerBlock = 22, Group1Blocks = 3, Group1Data = 36, Group2Blocks = 2, Group2Data = 37, AlignCoords = new int[] { 6, 26, 46 } }
        };

        private static readonly byte[] GfExp = new byte[512];
        private static readonly byte[] GfLog = new byte[256];

        static QrCodeGen()
        {
            int x = 1;
            for (int i = 0; i < 255; i++)
            {
                GfExp[i] = (byte)x;
                GfLog[x] = (byte)i;
                x <<= 1;
                if ((x & 0x100) != 0) x ^= 0x11D;
            }
            for (int i = 255; i < 512; i++)
            {
                GfExp[i] = GfExp[i - 255];
            }
        }

        private static byte GfMul(byte a, byte b)
        {
            if (a == 0 || b == 0) return 0;
            return GfExp[GfLog[a] + GfLog[b]];
        }

        private static byte[] ComputeRsEc(byte[] data, int ecLen)
        {
            byte[] gen = new byte[ecLen + 1];
            gen[0] = 1;
            for (int i = 0; i < ecLen; i++)
            {
                byte factor = GfExp[i];
                for (int j = i + 1; j >= 1; j--)
                {
                    gen[j] = (byte)(gen[j] ^ GfMul(gen[j - 1], factor));
                }
            }

            byte[] rem = new byte[ecLen];
            for (int i = 0; i < data.Length; i++)
            {
                byte coeff = (byte)(data[i] ^ rem[0]);
                Array.Copy(rem, 1, rem, 0, ecLen - 1);
                rem[ecLen - 1] = 0;
                if (coeff != 0)
                {
                    for (int j = 0; j < ecLen; j++)
                    {
                        rem[j] = (byte)(rem[j] ^ GfMul(gen[j + 1], coeff));
                    }
                }
            }
            return rem;
        }

        public static bool[,] EncodeMatrix(string text)
        {
            byte[] payload = Encoding.UTF8.GetBytes(text ?? string.Empty);
            VersionSpec spec = default(VersionSpec);
            bool found = false;
            int totalDataBytes = 0;

            for (int i = 0; i < Specs.Length; i++)
            {
                int cap = Specs[i].Group1Blocks * Specs[i].Group1Data + Specs[i].Group2Blocks * Specs[i].Group2Data;
                // Byte mode: 4-bit mode + 8-bit count + payload*8 <= cap*8
                if (payload.Length + 2 <= cap)
                {
                    spec = Specs[i];
                    totalDataBytes = cap;
                    found = true;
                    break;
                }
            }
            if (!found)
            {
                throw new ArgumentException("二维码内容超出长度上限（最多 180 字节）");
            }

            // 1. 构造位流（Byte 模式 0100 + 8 位长度 + 数据 + 终止符 + 0xEC/0x11 填充）
            List<bool> bits = new List<bool>(totalDataBytes * 8);
            AppendBits(bits, 0x4, 4);
            AppendBits(bits, payload.Length, 8);
            for (int i = 0; i < payload.Length; i++)
            {
                AppendBits(bits, payload[i], 8);
            }
            int maxBits = totalDataBytes * 8;
            int term = Math.Min(4, maxBits - bits.Count);
            AppendBits(bits, 0, term);
            while (bits.Count % 8 != 0) bits.Add(false);

            byte[] dataCw = new byte[totalDataBytes];
            int idx = 0;
            for (int i = 0; i < bits.Count; i += 8)
            {
                int b = 0;
                for (int k = 0; k < 8; k++)
                {
                    b = (b << 1) | (bits[i + k] ? 1 : 0);
                }
                dataCw[idx++] = (byte)b;
            }
            bool padToggle = true;
            while (idx < totalDataBytes)
            {
                dataCw[idx++] = padToggle ? (byte)0xEC : (byte)0x11;
                padToggle = !padToggle;
            }

            // 2. 分块计算 Reed-Solomon 纠错码并交织
            int totalBlocks = spec.Group1Blocks + spec.Group2Blocks;
            byte[][] dataBlocks = new byte[totalBlocks][];
            byte[][] ecBlocks = new byte[totalBlocks][];
            int offset = 0;
            for (int b = 0; b < totalBlocks; b++)
            {
                int len = b < spec.Group1Blocks ? spec.Group1Data : spec.Group2Data;
                byte[] blk = new byte[len];
                Array.Copy(dataCw, offset, blk, 0, len);
                offset += len;
                dataBlocks[b] = blk;
                ecBlocks[b] = ComputeRsEc(blk, spec.EcPerBlock);
            }

            List<byte> finalCodewords = new List<byte>(spec.TotalCodewords);
            int maxDataLen = Math.Max(spec.Group1Data, spec.Group2Data);
            for (int i = 0; i < maxDataLen; i++)
            {
                for (int b = 0; b < totalBlocks; b++)
                {
                    if (i < dataBlocks[b].Length) finalCodewords.Add(dataBlocks[b][i]);
                }
            }
            for (int i = 0; i < spec.EcPerBlock; i++)
            {
                for (int b = 0; b < totalBlocks; b++)
                {
                    finalCodewords.Add(ecBlocks[b][i]);
                }
            }

            // 3. 绘制功能图案与数据位
            int size = 17 + 4 * spec.Version;
            bool[,] isFunc = new bool[size, size];
            bool[,] baseMod = new bool[size, size];

            DrawFunctionPatterns(baseMod, isFunc, spec, size);
            PlaceDataBits(baseMod, isFunc, finalCodewords, size);

            // 4. 在 8 种标准掩码中选择惩罚分最低的最佳掩码
            int bestMask = 0;
            int bestPenalty = int.MaxValue;
            bool[,] bestMatrix = null;

            for (int mask = 0; mask < 8; mask++)
            {
                bool[,] cand = (bool[,])baseMod.Clone();
                ApplyMask(cand, isFunc, size, mask);
                DrawFormatBits(cand, isFunc, size, mask);
                int pen = ComputePenalty(cand, size);
                if (pen < bestPenalty)
                {
                    bestPenalty = pen;
                    bestMask = mask;
                    bestMatrix = cand;
                }
            }
            return bestMatrix;
        }

        public static Bitmap RenderBitmap(string text, int targetSizePx, int quietZoneModules)
        {
            bool[,] mat = EncodeMatrix(text);
            int n = mat.GetLength(0);
            int totalModules = n + quietZoneModules * 2;
            int scale = Math.Max(2, targetSizePx / totalModules);
            int imgSize = totalModules * scale;

            Bitmap bmp = new Bitmap(imgSize, imgSize, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.FromArgb(255, 253, 245));
                using (SolidBrush dark = new SolidBrush(Color.FromArgb(10, 15, 26)))
                {
                    for (int y = 0; y < n; y++)
                    {
                        for (int x = 0; x < n; x++)
                        {
                            if (mat[y, x])
                            {
                                g.FillRectangle(dark,
                                    (x + quietZoneModules) * scale,
                                    (y + quietZoneModules) * scale,
                                    scale, scale);
                            }
                        }
                    }
                }
            }
            return bmp;
        }

        private static void AppendBits(List<bool> bits, int val, int count)
        {
            for (int i = count - 1; i >= 0; i--)
            {
                bits.Add(((val >> i) & 1) != 0);
            }
        }

        private static void SetFunc(bool[,] mod, bool[,] isFunc, int x, int y, bool dark)
        {
            mod[y, x] = dark;
            isFunc[y, x] = true;
        }

        private static void DrawFinder(bool[,] mod, bool[,] isFunc, int ox, int oy, int size)
        {
            for (int dy = -1; dy <= 7; dy++)
            {
                for (int dx = -1; dx <= 7; dx++)
                {
                    int x = ox + dx;
                    int y = oy + dy;
                    if (x < 0 || y < 0 || x >= size || y >= size) continue;
                    int dist = Math.Max(Math.Abs(dx - 3), Math.Abs(dy - 3));
                    bool dark = (dist == 0 || dist == 1 || dist == 3) && dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
                    SetFunc(mod, isFunc, x, y, dark);
                }
            }
        }

        private static void DrawAlignment(bool[,] mod, bool[,] isFunc, int cx, int cy)
        {
            for (int dy = -2; dy <= 2; dy++)
            {
                for (int dx = -2; dx <= 2; dx++)
                {
                    int d = Math.Max(Math.Abs(dx), Math.Abs(dy));
                    SetFunc(mod, isFunc, cx + dx, cy + dy, d != 1);
                }
            }
        }

        private static void DrawFunctionPatterns(bool[,] mod, bool[,] isFunc, VersionSpec spec, int size)
        {
            // Timing patterns
            for (int i = 0; i < size; i++)
            {
                SetFunc(mod, isFunc, 6, i, (i % 2) == 0);
                SetFunc(mod, isFunc, i, 6, (i % 2) == 0);
            }

            // 3 Finder patterns + separators
            DrawFinder(mod, isFunc, 0, 0, size);
            DrawFinder(mod, isFunc, size - 7, 0, size);
            DrawFinder(mod, isFunc, 0, size - 7, size);

            // Alignment patterns
            int[] ac = spec.AlignCoords;
            for (int i = 0; i < ac.Length; i++)
            {
                for (int j = 0; j < ac.Length; j++)
                {
                    bool skip = (i == 0 && j == 0) || (i == 0 && j == ac.Length - 1) || (i == ac.Length - 1 && j == 0);
                    if (!skip) DrawAlignment(mod, isFunc, ac[j], ac[i]);
                }
            }

            // Reserve format info + dark module
            DrawFormatBits(mod, isFunc, size, 0);

            // Version info (v >= 7)
            if (spec.Version >= 7)
            {
                int d = spec.Version << 12;
                int rem = d;
                for (int i = 17; i >= 12; i--)
                {
                    if (((rem >> i) & 1) != 0) rem ^= (0x1F25 << (i - 12));
                }
                int verBits = d | rem;
                for (int i = 0; i < 18; i++)
                {
                    bool bit = ((verBits >> i) & 1) != 0;
                    int a = size - 11 + (i % 3);
                    int b = i / 3;
                    SetFunc(mod, isFunc, a, b, bit);
                    SetFunc(mod, isFunc, b, a, bit);
                }
            }
        }

        private static void DrawFormatBits(bool[,] mod, bool[,] isFunc, int size, int mask)
        {
            // ECC Level M indicator = 0b00
            int data = (0 << 3) | (mask & 7);
            int rem = data << 10;
            for (int i = 14; i >= 10; i--)
            {
                if (((rem >> i) & 1) != 0) rem ^= (0x537 << (i - 10));
            }
            int bits = ((data << 10) | rem) ^ 0x5412;

            // Top-left copy
            for (int i = 0; i <= 5; i++) SetFunc(mod, isFunc, 8, i, ((bits >> i) & 1) != 0);
            SetFunc(mod, isFunc, 8, 7, ((bits >> 6) & 1) != 0);
            SetFunc(mod, isFunc, 8, 8, ((bits >> 7) & 1) != 0);
            SetFunc(mod, isFunc, 7, 8, ((bits >> 8) & 1) != 0);
            for (int i = 9; i < 15; i++) SetFunc(mod, isFunc, 14 - i, 8, ((bits >> i) & 1) != 0);

            // Bottom-left & top-right copy
            for (int i = 0; i < 8; i++) SetFunc(mod, isFunc, size - 1 - i, 8, ((bits >> i) & 1) != 0);
            for (int i = 8; i < 15; i++) SetFunc(mod, isFunc, 8, size - 15 + i, ((bits >> i) & 1) != 0);
            SetFunc(mod, isFunc, 8, size - 8, true); // Fixed dark module
        }

        private static void PlaceDataBits(bool[,] mod, bool[,] isFunc, List<byte> codewords, int size)
        {
            int bitIdx = 0;
            int totalBits = codewords.Count * 8;
            bool upward = true;

            for (int right = size - 1; right >= 1; right -= 2)
            {
                if (right == 6) right = 5;
                for (int step = 0; step < size; step++)
                {
                    int y = upward ? (size - 1 - step) : step;
                    for (int dx = 0; dx < 2; dx++)
                    {
                        int x = right - dx;
                        if (isFunc[y, x]) continue;
                        bool dark = false;
                        if (bitIdx < totalBits)
                        {
                            dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) != 0;
                            bitIdx++;
                        }
                        mod[y, x] = dark;
                    }
                }
                upward = !upward;
            }
        }

        private static void ApplyMask(bool[,] mod, bool[,] isFunc, int size, int mask)
        {
            for (int y = 0; y < size; y++)
            {
                for (int x = 0; x < size; x++)
                {
                    if (isFunc[y, x]) continue;
                    bool inv;
                    switch (mask)
                    {
                        case 0: inv = ((x + y) % 2) == 0; break;
                        case 1: inv = (y % 2) == 0; break;
                        case 2: inv = (x % 3) == 0; break;
                        case 3: inv = ((x + y) % 3) == 0; break;
                        case 4: inv = (((y / 2) + (x / 3)) % 2) == 0; break;
                        case 5: inv = ((x * y) % 2) + ((x * y) % 3) == 0; break;
                        case 6: inv = ((((x * y) % 2) + ((x * y) % 3)) % 2) == 0; break;
                        default: inv = ((((x + y) % 2) + ((x * y) % 3)) % 2) == 0; break;
                    }
                    if (inv) mod[y, x] = !mod[y, x];
                }
            }
        }

        private static int ComputePenalty(bool[,] mod, int size)
        {
            int pen = 0;
            // Rule 1: adjacent same-color modules
            for (int y = 0; y < size; y++)
            {
                int runR = 1, runC = 1;
                for (int x = 1; x < size; x++)
                {
                    if (mod[y, x] == mod[y, x - 1]) { runR++; if (runR == 5) pen += 3; else if (runR > 5) pen += 1; }
                    else runR = 1;

                    if (mod[x, y] == mod[x - 1, y]) { runC++; if (runC == 5) pen += 3; else if (runC > 5) pen += 1; }
                    else runC = 1;
                }
            }
            // Rule 2: 2x2 blocks
            for (int y = 0; y < size - 1; y++)
            {
                for (int x = 0; x < size - 1; x++)
                {
                    bool c = mod[y, x];
                    if (mod[y, x + 1] == c && mod[y + 1, x] == c && mod[y + 1, x + 1] == c) pen += 3;
                }
            }
            // Rule 4: dark ratio balance
            int dark = 0;
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                    if (mod[y, x]) dark++;
            int total = size * size;
            int k = Math.Abs(dark * 20 - total * 10) / total;
            pen += k * 10;
            return pen;
        }
    }
}
