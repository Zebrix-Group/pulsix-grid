import { decode } from "./radarScan.ts";

// Each scan inflates to 49 MB. Keep that work off the map's thread.
self.onmessage = async ({ data }: MessageEvent<[number, ArrayBuffer]>) => {
  try {
    const frame = await decode(data[1]);
    const { cells, echo } = frame;
    self.postMessage([data[0], frame], {
      transfer: [cells.buffer, echo!.index.buffer, echo!.data.buffer],
    });
  } catch {
    self.postMessage([data[0], null]);
  }
};
