import { Buffer } from "buffer";
import { platform } from "process";

// Local exec uses the distribution's filesystem when Herdr runs commands in WSL.
export function nativeWindows(wsl, host = platform) {
  return !wsl && (host === "win32" || host === "windows");
}

// Herdr's fs API has no stat and its read grant need not include the checkout.
export async function directoryState(path, exec, wsl, host) {
  if (!path) return "unknown";
  try {
    if (nativeWindows(wsl, host)) {
      // Pass path data, not PowerShell syntax. GetAttributes distinguishes a
      // missing entry from access and network failures; Test-Path does not.
      const bytes = Buffer.from(path).toString("base64");
      const probe = `$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${bytes}'));
        try {
          if ([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::Directory) { exit 0 }
          exit 3
        } catch [IO.FileNotFoundException] { exit 3 }
          catch [IO.DirectoryNotFoundException] { exit 3 }
          catch { exit 2 }`;
      const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", probe]);
      if (r.code === 0) return "present";
      return r.code === 3 ? "missing" : "unknown";
    }
    // Git is already required. -C checks even non-repo directories. Force
    // the C locale and only accept its specific missing-directory errors.
    const r = await exec("env", ["LC_ALL=C", "git", "-C", path, "--version"]);
    if (r.code === 0) return "present";
    const error = r.stderr.trimEnd();
    if (
      error === `fatal: cannot change to '${path}': No such file or directory` ||
      error === `fatal: cannot change to '${path}': Not a directory`
    )
      return "missing";
  } catch {}
  return "unknown";
}
