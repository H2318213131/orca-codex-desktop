import { execFile } from "node:child_process";
import { join } from "node:path";

export function windowsPowerShellPath() {
  if (process.platform !== "win32" || !process.env.SystemRoot) throw new Error("unsupported");
  return join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
}

// Only the packaged verifier, optional Skydive helper and fixed app link use this adapter.
export function runProcess(options: {
  program: string;
  args: string[];
  timeoutMs: number;
  maxOutputBytes: number;
  env?: NodeJS.ProcessEnv;
}) {
  return new Promise<{
    code: number | null;
    timedOut: boolean;
    outputTruncated: boolean;
    stdout: string;
  }>((resolve) => {
    execFile(
      options.program,
      options.args,
      {
        windowsHide: true,
        shell: false,
        env: options.env,
        timeout: options.timeoutMs,
        maxBuffer: options.maxOutputBytes,
        encoding: "utf8",
      },
      (error, stdout) => {
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : null) : 0,
          timedOut: !!error?.killed,
          outputTruncated: error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
          stdout,
        });
      },
    );
  });
}
