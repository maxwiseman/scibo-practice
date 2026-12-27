import type { Page } from "@playwright/test";

// Observe the real decoded buffers and scheduled offsets. A late completion
// from a previously stopped source must never advance a newer turn.
export async function observeReading(page: Page) {
  await page.addInitScript(() => {
    let latest: AudioBufferSourceNode | undefined;
    let previous: AudioBufferSourceNode | undefined;
    window.AudioContext = class extends AudioContext {
      override createBufferSource() {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        const stop = source.stop.bind(source);
        source.start = (...args) => {
          const data = document.body.dataset;
          data.reading = String(source.buffer?.duration);
          data.position = String(args[1] ?? 0);
          data.duration = String(args[2] ?? source.buffer?.duration);
          data.plays = String(Number(data.plays ?? 0) + 1);
          latest = source;
          delete data.audible;
          const when = args[0] ?? source.context.currentTime;
          function checkPlayback() {
            if (latest !== source) return;
            if (source.context.currentTime > when + 0.12) data.audible = "yes";
            else requestAnimationFrame(checkPlayback);
          }
          start(...args);
          requestAnimationFrame(checkPlayback);
        };
        source.stop = (...args) => {
          if (latest === source) {
            previous = source;
            latest = undefined;
            delete document.body.dataset.reading;
          }
          stop(...args);
        };
        return source;
      }
    };
    window.addEventListener("test-stale", () =>
      previous?.dispatchEvent(new Event("ended")),
    );
    window.addEventListener("test-ended", () =>
      latest?.dispatchEvent(new Event("ended")),
    );
  });
}
