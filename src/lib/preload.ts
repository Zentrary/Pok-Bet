export function preloadImages(
  urls: string[],
  opts: { timeout?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const list = Array.from(new Set(urls.filter(Boolean)));
  if (!list.length) return Promise.resolve();

  const timeout = opts.timeout ?? 5000;
  return new Promise<void>((resolve) => {
    let done = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const tick = () => {
      done += 1;
      opts.onProgress?.(done, list.length);
      if (done >= list.length) finish();
    };
    window.setTimeout(finish, timeout);
    for (const url of list) {
      const img = new window.Image();
      img.decoding = "async";
      img.onload = () => {
        if (typeof img.decode === "function") img.decode().then(tick).catch(tick);
        else tick();
      };
      img.onerror = tick;
      img.src = url;
    }
  });
}
