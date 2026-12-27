import { constants } from "fs";
import { open, stat } from "fs/promises";
import path from "path";
import { stripVTControlCharacters } from "util";
import type { LogLine, LogReply, LogRequest } from "@server-monitor/shared";
import { defaultSockets, get, getRaw } from "./docker-collector";
import { maskSecrets } from "./mask-secrets";
import { findPm2Homes, readPm2Daemon, toProcessInfo } from "./pm2-collector";

const MAX_LINES = 200;
const MAX_LINE_LENGTH = 2000;
/** Per stream. Keeps an answer below the 1 MB that the backend accepts. */
const MAX_CHARS = 120_000;
const MAX_READ_BYTES = 1024 * 1024;

type Stream = LogLine["stream"];

/** The last lines, made safe to show and to send. */
function toLines(raw: { stream: Stream; text: string }[]): LogLine[] {
  const lines: LogLine[] = [];
  let chars = 0;
  for (const { stream, text } of raw.slice(-MAX_LINES).reverse()) {
    const plain = stripVTControlCharacters(text.slice(0, MAX_LINE_LENGTH))
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
    const safe = maskSecrets(plain).slice(0, MAX_LINE_LENGTH);
    chars += safe.length;
    if (chars > MAX_CHARS) break;
    lines.push({ stream, text: safe });
  }
  return lines.reverse();
}

/** Splits Docker's log format: 8 bytes with the stream and the length, then the text. */
export function splitDockerLog(log: Buffer): { stream: Stream; text: string }[] {
  const lines: { stream: Stream; text: string }[] = [];
  const unfinished: Record<Stream, Buffer> = {
    out: Buffer.alloc(0),
    err: Buffer.alloc(0),
  };
  let at = 0;
  while (at + 8 <= log.length) {
    const stream: Stream = log[at] === 2 ? "err" : "out";
    const end = at + 8 + log.readUInt32BE(at + 4);
    let rest = Buffer.concat([unfinished[stream], log.subarray(at + 8, end)]);
    for (let eol = rest.indexOf(10); eol >= 0; eol = rest.indexOf(10)) {
      lines.push({ stream, text: rest.subarray(0, eol).toString() });
      rest = rest.subarray(eol + 1);
    }
    unfinished[stream] = rest;
    at = end;
  }
  for (const stream of ["out", "err"] as const) {
    if (unfinished[stream].length > 0) lines.push({ stream, text: unfinished[stream].toString() });
  }
  return lines;
}

async function readDocker(id: string, sockets: string[]): Promise<LogLine[] | null> {
  let failure: unknown;
  for (const socket of sockets) {
    try {
      // The ID is only compared. What goes into the address comes from Docker.
      const list: { Id: string }[] = await get(socket, "/containers/json?all=1");
      const found = list.find((c) => c.Id.slice(0, 12) === id);
      if (!found) continue;
      const details = await get(socket, `/containers/${found.Id}/json`);
      const log = await getRaw(
        socket,
        `/containers/${found.Id}/logs?stdout=1&stderr=1&tail=${MAX_LINES}`,
        4 * MAX_READ_BYTES,
      );
      return toLines(
        details.Config?.Tty
          ? log
              .toString()
              .replace(/\n$/, "")
              .split("\n")
              .map((text) => ({ stream: "out" as const, text }))
          : splitDockerLog(log),
      );
    } catch (err) {
      failure = err;
    }
  }
  // One of the usual places for the socket is always missing.
  const { code } = (failure ?? {}) as NodeJS.ErrnoException;
  if (failure && code !== "ENOENT" && code !== "ECONNREFUSED") throw failure;
  return null;
}

/** Reads the end of a file, if it belongs to the given user. */
async function tail(file: string, owner: number): Promise<string[]> {
  // Without waiting for a writer, in case it is a pipe.
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    // PM2 takes the path from the app's owner. An agent running as root must not follow it to
    // files that the owner cannot read.
    if (!info.isFile() || info.uid !== owner) throw new Error(`${file} is not a log of this PM2`);
    const start = Math.max(0, info.size - MAX_READ_BYTES);
    const buffer = Buffer.alloc(info.size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    const lines = buffer.subarray(0, bytesRead).toString().split("\n");
    // The first line is cut when reading started in the middle, and the last one is empty.
    if (start > 0) lines.shift();
    if (lines[lines.length - 1] === "") lines.pop();
    return lines;
  } finally {
    await handle.close();
  }
}

async function readPm2(id: string, homes: Map<string, string>): Promise<LogLine[] | null> {
  for (const [home, owner] of homes) {
    const list = await readPm2Daemon(path.join(home, "rpc.sock")).catch(() => []);
    const app = list.find((p) => toProcessInfo(p, owner, 0).id === id);
    if (!app) continue;

    const { uid } = await stat(home);
    const { pm_out_log_path: out, pm_err_log_path: err } = app.pm2_env ?? {};
    const read = async (stream: Stream, file?: string) =>
      file && file !== "/dev/null"
        ? toLines((await tail(file, uid)).map((text) => ({ stream, text })))
        : [];
    // Both are the same file when the app merges its logs.
    return [...(await read("out", out)), ...(err === out ? [] : await read("err", err))];
  }
  return null;
}

/** Reads the log of an app that this agent reports. Nothing else can be asked for. */
export async function readLog(
  { source, id }: LogRequest,
  from: { sockets?: string[]; homes?: Map<string, string> } = {},
): Promise<LogReply> {
  try {
    const lines =
      source === "docker"
        ? await readDocker(id, from.sockets ?? defaultSockets())
        : await readPm2(id, from.homes ?? (await findPm2Homes()));
    return {
      source,
      id,
      status: lines ? "ok" : "not_found",
      lines: lines ?? [],
    };
  } catch (err) {
    console.warn(`[logs] could not read a ${source} log: ${(err as Error).message}`);
    return { source, id, status: "error", lines: [] };
  }
}
