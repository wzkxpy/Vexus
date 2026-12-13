import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'

// 复用隐藏的辅助进程，避免每次按键都等待 PowerShell 和 Add-Type 冷启动。
// 只接受监控器提供的数字 PID 和时间，绝不回退到桌面截图。
const source = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

public static class GameFrame {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rectangle rect);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

  static int Owner(IntPtr window) {
    int pid;
    GetWindowThreadProcessId(window, out pid);
    return pid;
  }

  public static string Capture(string request) {
    var fields = request.Split(' ');
    var window = GetForegroundWindow();
    int pid = Owner(window);
    string owner = Array.Find(fields, field => field.StartsWith(pid.ToString() + ":"));
    if (window == IntPtr.Zero || owner == null) return "skip";
    using (var game = Process.GetProcessById(pid)) {
      long start = new DateTimeOffset(game.StartTime).ToUnixTimeMilliseconds();
      if (start > long.Parse(owner.Split(':')[1])) return "skip";
      SetThreadDpiAwarenessContext(new IntPtr(-4));
      Rectangle size;
      if (!GetClientRect(window, out size) || size.Width <= 0 || size.Height <= 0 ||
          (long)size.Width * size.Height > 50000000) return "error";
      using (var frame = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb))
      using (var output = new MemoryStream()) {
        using (var graphics = Graphics.FromImage(frame)) {
          var dc = graphics.GetHdc();
          try {
            // PW_CLIENTONLY | PW_RENDERFULLCONTENT
            if (!PrintWindow(window, dc, 3)) return "error";
          } finally { graphics.ReleaseHdc(dc); }
        }
        if (game.HasExited || GetForegroundWindow() != window || Owner(window) != pid) return "skip";
        // 部分独占全屏游戏返回成功但画面全黑，避免提示保存成功。
        bool visible = false;
        for (int y = 0; y < size.Height && !visible; y += Math.Max(1, size.Height / 64))
          for (int x = 0; x < size.Width; x += Math.Max(1, size.Width / 64))
            if ((frame.GetPixel(x, y).ToArgb() & 0xffffff) != 0) { visible = true; break; }
        if (!visible) return "error";
        frame.Save(output, ImageFormat.Png);
        return Convert.ToBase64String(output.GetBuffer(), 0, (int)output.Length);
      }
    }
  }
}
'@
while ($null -ne ($line = [Console]::ReadLine())) {
  try { [Console]::WriteLine([GameFrame]::Capture($line)) }
  catch { [Console]::WriteLine('error') }
}
`

export function createCaptureWorker() {
  const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout })
  let pending: ((line: string) => void) | undefined
  let closed = false
  function close() {
    if (closed) return
    closed = true
    pending?.('error')
    lines.close()
    child.kill()
  }
  child.on('error', close)
  child.stdin.on('error', close)
  child.on('close', close)
  lines.on('line', line => pending?.(line))
  return {
    close,
    get closed() { return closed },
    read(pids: ReadonlyMap<number, number>) {
      return new Promise<Buffer | null>((resolve, reject) => {
        if (closed || pending) return reject(new Error('截图服务不可用'))
        const timer = setTimeout(close, 5000)
        pending = line => {
          pending = undefined
          clearTimeout(timer)
          if (line === 'skip') return resolve(null)
          const data = Buffer.from(line, 'base64')
          if (data.toString('ascii', 1, 4) !== 'PNG') return reject(new Error('无法捕获游戏窗口'))
          resolve(data)
        }
        child.stdin.write(Array.from(pids, ([pid, seen]) => `${pid}:${seen}`).join(' ') + '\n')
      })
    }
  }
}
