// Web Mercator. The device stays at the center and only the street layer moves.
const tileSize = 256;
export function streetView({ latitude, longitude, accuracy }, zoom, width, height) {
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 85.05112878 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  )
    return null;
  const n = 2 ** zoom;
  const radians = (latitude * Math.PI) / 180;
  const x = ((longitude + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan(radians)) / Math.PI) * n) / 2;
  const tiles = [];
  for (let i = Math.floor(x - width / (2 * tileSize)); i < x + width / (2 * tileSize); i++) {
    for (
      let j = Math.max(0, Math.floor(y - height / (2 * tileSize)));
      j < Math.min(n, y + height / (2 * tileSize));
      j++
    ) {
      const column = ((i % n) + n) % n;
      tiles.push({
        key: zoom + "/" + column + "/" + j,
        left: Math.round((i - x) * tileSize + width / 2),
        top: Math.round((j - y) * tileSize + height / 2),
      });
    }
  }
  const metresPerPixel = (40075016.686 * Math.cos(radians)) / (tileSize * n);
  return { tiles, radius: accuracy / metresPerPixel };
}

// Own a foreground-only watch. No position enters alert requests or account storage.
export function watchDevice(geo, onFix, onError) {
  let stopped = false,
    id,
    refresh,
    last = 0;
  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(refresh);
    if (id !== undefined) geo.clearWatch(id);
  }
  function failure(error) {
    if (stopped) return;
    stop();
    onError(error?.code);
  }
  function success(fix) {
    if (stopped || fix.timestamp < last) return;
    if (!Number.isFinite(fix.timestamp) || Date.now() - fix.timestamp > 30000) return failure({ code: 3 });
    last = fix.timestamp;
    onFix(fix);
  }
  try {
    id = geo.watchPosition(success, failure, options);
    // Some devices emit no watch events at rest. Request a fresh timestamp
    // and retire the marker if the browser cannot obtain a recent position.
    refresh = setInterval(() => {
      if (!last) return;
      const age = Date.now() - last;
      if (age >= 40000) return failure({ code: 3 });
      if (age >= 20000)
        geo.getCurrentPosition(
          success,
          (err) => {
            if (err.code === 1 || Date.now() - last >= 30000) failure(err);
          },
          options,
        );
    }, 20000);
  } catch {
    failure({ code: 2 });
  }
  return stop;
}
