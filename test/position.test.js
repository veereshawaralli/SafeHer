const { test } = require("node:test");
const assert = require("node:assert/strict");
const model = import("../public/position-model.mjs");

test("the position stays centered when crossing tile edges and the date line", async () => {
  const { streetView } = await model;
  const point = { latitude: 0, longitude: 0, accuracy: 12 };
  const center = streetView(point, 16, 400, 240);
  const at = (map, key) => map.tiles.find((t) => t.key === key);
  assert.deepEqual(at(center, "16/32768/32768"), { key: "16/32768/32768", left: 200, top: 120 });
  const east = streetView({ ...point, longitude: 360 / 65536 / 4 }, 16, 400, 240);
  assert.equal(at(east, "16/32768/32768").left, 136);
  assert.equal(streetView(point, 17, 400, 240).radius, center.radius * 2);
  const west = streetView({ ...point, longitude: -180 }, 16, 400, 240);
  assert.equal(at(west, "16/65535/32768").left, -56);
  assert.deepEqual(west, streetView({ ...point, longitude: 180 }, 16, 400, 240));
  assert.equal(streetView({ ...point, latitude: 89 }, 16, 400, 240), null);
  assert.equal(streetView({ ...point, longitude: NaN }, 16, 400, 240), null);
});

function mockDevice() {
  return {
    cleared: [],
    watchPosition(ok, fail, options) {
      this.ok = ok;
      this.fail = fail;
      this.options = options;
      return 0;
    },
    clearWatch(id) {
      this.cleared.push(id);
    },
  };
}
test("watch handles movement and ignores late fixes after closing the map", async () => {
  const { watchDevice } = await model;
  const geo = mockDevice(),
    positions = [];
  const close = watchDevice(geo, (fix) => positions.push(fix.coords.latitude), assert.fail);
  try {
    assert.equal(geo.options.maximumAge, 0);
    const now = Date.now();
    geo.ok({ coords: { latitude: 1 }, timestamp: now - 1000 });
    geo.ok({ coords: { latitude: 2 }, timestamp: now });
    geo.ok({ coords: { latitude: 1 }, timestamp: now - 200 });
    close();
    geo.ok({ coords: { latitude: 3 }, timestamp: now });
    geo.fail({ code: 1 });
    assert.deepEqual(positions, [1, 2]);
    assert.deepEqual(geo.cleared, [0]);
  } finally {
    close();
  }
});
test("permission denial and stale positions clear a watch without displaying an old pin", async () => {
  const { watchDevice } = await model;
  for (const reason of [1, 3]) {
    const geo = mockDevice(),
      errors = [];
    const close = watchDevice(geo, assert.fail, (code) => errors.push(code));
    try {
      if (reason === 1) geo.fail({ code: 1 });
      else geo.ok({ timestamp: Date.now() - 60000 });
      assert.deepEqual(errors, [reason]);
      assert.deepEqual(geo.cleared, [0]);
    } finally {
      close();
    }
  }
});
test("stationary devices refresh and an unresponsive sensor retires the pin", async (t) => {
  const { watchDevice } = await model;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 100000 });
  const geo = mockDevice(),
    errors = [];
  let requests = 0;
  geo.getCurrentPosition = () => requests++;
  const close = watchDevice(
    geo,
    () => {},
    (code) => errors.push(code),
  );
  try {
    geo.ok({ timestamp: Date.now() });
    t.mock.timers.tick(20000);
    assert.equal(requests, 1);
    t.mock.timers.tick(20000);
    assert.deepEqual(errors, [3]);
    assert.deepEqual(geo.cleared, [0]);
  } finally {
    close();
  }
});
