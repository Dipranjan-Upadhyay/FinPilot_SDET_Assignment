// Process helpers: run a command to completion, start a long-running service, poll a URL.
// Every command runs through `bash -c`, the same shell the existing qa/scripts use, so the
// framework behaves the same in Linux CI, the QA Docker image and Git Bash on Windows.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** Append stdout+stderr to this file (directories are created). */
  logFile?: string;
  /** Abort = kill the whole process tree. Pass ctx.signal from the step. */
  signal?: AbortSignal;
  /** Echo output to the console (default true). */
  echo?: boolean;
  /** Text written to stdin, then stdin is closed. */
  input?: string;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class CommandError extends Error {
  readonly result: RunResult;
  constructor(command: string, result: RunResult) {
    const tail = (result.stderr || result.stdout).trim().split('\n').slice(-15).join('\n');
    super(`command failed (exit ${result.code}): ${command}${tail ? `\n${tail}` : ''}`);
    this.name = 'CommandError';
    this.result = result;
  }
}

const isWindows = process.platform === 'win32';
/**
 * Shell used for every command. On Windows set QA_BASH to Git Bash
 * (e.g. "C:/Program Files/Git/bin/bash.exe") if `bash` resolves to WSL instead.
 */
const BASH = process.env.QA_BASH ?? 'bash';

/** Kill a process and its children. Detached process groups on POSIX, taskkill /T on Windows. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  try {
    if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGKILL');
  }
}

function openLog(logFile?: string): fs.WriteStream | undefined {
  if (!logFile) return undefined;
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  return fs.createWriteStream(logFile, { flags: 'a' });
}

function bashSpawn(command: string, opts: RunOptions) {
  return spawn(BASH, ['-c', command], {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    detached: !isWindows, // own process group so killTree reaches grandchildren
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

/** Run a command and resolve with its output. Never throws for a non-zero exit: see `run`. */
export function exec(command: string, opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(opts.signal.reason ?? new Error('aborted'));
    const log = openLog(opts.logFile);
    log?.write(`\n$ ${command}\n`);
    const child = bashSpawn(command, opts);
    let stdout = '';
    let stderr = '';
    const echo = opts.echo ?? true;
    child.stdout.on('data', (b: Buffer) => { stdout += b; log?.write(b); if (echo) process.stdout.write(b); });
    child.stderr.on('data', (b: Buffer) => { stderr += b; log?.write(b); if (echo) process.stderr.write(b); });
    if (opts.input !== undefined) child.stdin.end(opts.input); else child.stdin.end();
    const onAbort = () => killTree(child);
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (e) => { opts.signal?.removeEventListener('abort', onAbort); log?.end(); reject(e); });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      log?.end();
      if (opts.signal?.aborted) return reject(opts.signal.reason ?? new Error('aborted'));
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/** Run a command; throw CommandError on a non-zero exit so the step fails. */
export async function run(command: string, opts: RunOptions = {}): Promise<RunResult> {
  const res = await exec(command, opts);
  if (res.code !== 0) throw new CommandError(command, res);
  return res;
}

/** true if `bash -c "command -v <tool>"` finds the tool. */
export async function hasTool(tool: string): Promise<boolean> {
  const r = await exec(`command -v ${tool}`, { echo: false });
  return r.code === 0;
}

export interface Service {
  name: string;
  child: ChildProcess;
  stop(): Promise<void>;
}

/**
 * Start a long-running process (API server, Next.js) in the background, logging to `logFile`.
 * The caller waits for readiness with `waitForHttp` and registers `stop` as teardown.
 * Output goes straight to the log file (not through a pipe to this process), so a server left
 * running with --keep-up keeps working after the suite exits instead of dying on a broken pipe.
 */
export function startService(name: string, command: string, opts: RunOptions & { logFile: string }): Service {
  fs.mkdirSync(path.dirname(opts.logFile), { recursive: true });
  // Not 'a': on Windows an append-mode handle has no plain write access and Git Bash programs
  // fail to write to it. Re-write the previous content (earlier attempts) through a 'w' handle
  // instead; the child inherits the handle positioned at the end and keeps appending from there.
  const previous = fs.existsSync(opts.logFile) ? fs.readFileSync(opts.logFile) : Buffer.alloc(0);
  const fd = fs.openSync(opts.logFile, 'w');
  fs.writeSync(fd, Buffer.concat([previous, Buffer.from(`\n$ ${command}\n`)]));
  let child: ChildProcess;
  try {
    child = spawn(BASH, ['-c', command], {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      detached: !isWindows,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
    });
  } finally {
    fs.closeSync(fd); // the child keeps its own handle
  }
  const exited = new Promise<void>((ok) => {
    if (child.exitCode !== null) ok(); else child.once('exit', () => ok());
  });
  return {
    name,
    child,
    async stop() {
      killTree(child);
      await Promise.race([exited, new Promise((ok) => setTimeout(ok, 10_000))]);
    },
  };
}

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
  signal?: AbortSignal;
  /** Accept the response? Default: any 2xx. */
  accept?: (status: number) => boolean;
  /**
   * Also require the body to identify the expected service (e.g. contains "FinPilot"), so a different
   * app that happens to listen on the same port is never mistaken for the system under test.
   */
  acceptBody?: (body: string) => boolean;
  /** Fail early if this service exits while we wait. */
  service?: Service;
}

/** Poll a URL until it answers (no fixed sleeps: returns as soon as the service is ready). */
export async function waitForHttp(url: string, opts: WaitOptions = {}): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const intervalMs = opts.intervalMs ?? 1_000;
  const accept = opts.accept ?? ((s: number) => s >= 200 && s < 300);
  const deadline = Date.now() + timeoutMs;
  let last = 'no response';
  while (Date.now() < deadline) {
    if (opts.signal?.aborted) throw opts.signal.reason ?? new Error('aborted');
    if (opts.service && opts.service.child.exitCode !== null) {
      throw new Error(`${opts.service.name} exited with code ${opts.service.child.exitCode} before ${url} was ready`);
    }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(Math.min(5_000, intervalMs * 5)) });
      const body = await r.text();
      if (accept(r.status) && (!opts.acceptBody || opts.acceptBody(body))) return;
      last = accept(r.status) ? `HTTP ${r.status} from a different application (${describePage(body)})` : `HTTP ${r.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    await sleep(intervalMs, opts.signal);
  }
  throw new Error(`timed out after ${timeoutMs} ms waiting for ${url} (last: ${last})`);
}

/** Short description of an HTTP body for error messages: its <title>, or the first characters. */
export function describePage(body: string): string {
  const title = /<title>([^<]*)<\/title>/i.exec(body)?.[1]?.trim();
  return title ? `title "${title}"` : `body "${body.replace(/\s+/g, ' ').slice(0, 80)}"`;
}

/** Abortable delay. Only for polling intervals, retry backoff and documented cool-downs. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'));
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal!.reason ?? new Error('aborted')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Quote a value for safe use inside a `bash -c` command string. */
export function shq(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
