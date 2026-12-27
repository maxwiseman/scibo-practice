import { join } from "node:path";
import { env } from "node:process";
import { Worker } from "node:worker_threads";

import type { PromptData } from "../lib/questions";
import { voiceRate } from "../lib/reading";
import { spokenLines } from "./notation";

export interface Recording {
  bytes: Uint8Array;
  ms: number;
}

export function audioResponse(recording: Recording) {
  return new Response(recording.bytes, {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(recording.bytes.byteLength),
      "Cache-Control": "private, no-store",
    },
  });
}

interface Job {
  lines: string[];
  speed: number;
  resolve: (audio: Recording) => void;
  reject: (error: Error) => void;
}

// One worker per server process. A roomful of concurrent listeners, a
// reconnect and a bonus repeat can all use the same recording.
class Reader {
  private worker?: Worker;
  private queue: Job[] = [];
  private pending = new Map<string, Promise<Recording>>();
  private cache = new Map<string, Recording>();
  private size = 0;

  async read(prompt: PromptData, wpm: number): Promise<Recording> {
    const lines = await spokenLines(prompt);
    const speed = voiceRate(wpm);
    const key = JSON.stringify([lines, speed]);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const pending = this.pending.get(key);
    if (pending) return pending;
    if (this.pending.size >= 16 || key.length > 4000)
      throw new Error("Voice unavailable");

    const result = new Promise<Recording>((resolve, reject) => {
      this.queue.push({ lines, speed, resolve, reject });
      if (this.queue.length === 1) this.next();
    })
      .then((recording) => {
        this.cache.set(key, recording);
        this.size += recording.bytes.byteLength;
        for (const [oldest, value] of this.cache) {
          if (this.size <= 24 * 1024 * 1024) break;
          this.cache.delete(oldest);
          this.size -= value.bytes.byteLength;
        }
        return recording;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, result);
    return result;
  }

  private next() {
    const job = this.queue[0];
    if (!job) {
      this.worker?.unref();
      return;
    }
    try {
      if (!this.worker) {
        // The native runtime reads the process environment at startup.
        env.ORT_DISABLE_TELEMETRY = "1";
        this.worker = new Worker(join(process.cwd(), "voice", "reader.mjs"));
      }
      const worker = this.worker;
      worker.ref();
      const finish = (audio: Recording | null) => {
        clearTimeout(timeout);
        worker.off("message", finish);
        worker.off("error", failed);
        worker.off("exit", failed);
        if (audio) job.resolve(audio);
        else job.reject(new Error("Could not read this question"));
        this.queue.shift();
        this.next();
      };
      const failed = () => {
        this.worker = undefined;
        void worker.terminate();
        finish(null);
      };
      const timeout = setTimeout(failed, 45000);
      worker.once("error", failed);
      worker.once("exit", failed);
      worker.once("message", finish);
      worker.postMessage({ lines: job.lines, speed: job.speed });
    } catch {
      this.queue.shift();
      job.reject(new Error("Could not start voice"));
      this.next();
    }
  }
}

// Next can load the same server module independently for different routes.
const shared = globalThis as typeof globalThis & { sciboReader?: Reader };
export const reader = (shared.sciboReader ??= new Reader());
