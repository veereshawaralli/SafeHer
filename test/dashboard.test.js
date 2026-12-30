const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "../public", file), "utf8");

test("Atlas dashboard keeps the alert, timer, auth and tracking controls connected", () => {
  const html = read("index.html");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate IDs");
  for (const file of ["script.js", "sharing.js", "responses.js", "dashboard.js", "quick-tools.js", "atlas.js", "position.js"]) {
    assert.ok(html.includes('src="' + file + '"'));
    for (const match of read(file).matchAll(/(?:getElementById|\bel)\("([\w-]+)"\)/g)) {
      assert.ok(ids.includes(match[1]), file + " needs " + match[1]);
    }
  }
  for (const kind of ["sos", "journey"]) {
    for (const part of ["live", "panel", "progress", "until", "stop"])
      assert.ok(ids.includes(kind + "-" + part));
    assert.doesNotMatch(html.match(new RegExp('<input[^>]*id="' + kind + '-live"[^>]*>'))[0], /checked/);
  }
  assert.ok(fs.existsSync(path.join(path.dirname(require.resolve("three")), "three.module.min.js")));
});

test("The fallback renderer draws moving geometry without GPS or an alert service", async () => {
  const T = require("three");
  const { makeCity, softwareRenderer } = await import("../public/atlas-model.mjs");
  const city = makeCity(T);
  const frames = [];
  const render = softwareRenderer(T, city.root, {
    getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (image) => frames.push(Buffer.from(image.data)),
    }),
  });
  for (const t of [0, 1]) {
    city.tick(t);
    render();
  }
  assert.ok(frames[0].some((value) => value));
  assert.ok(!frames[0].equals(frames[1]));
});

function countdown() {
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) {
      nodes.set(id, {
        hidden: true,
        children: [],
        classList: { toggle(key, enabled) { element(id)[key] = enabled; } },
        setAttribute(key, value) { this[key] = value; },
      });
    }
    return nodes.get(id);
  }
  let time = 500000;
  const dashboard = require("node:vm").runInNewContext(read("dashboard.js") + "\n;dashboard", {
    Date: { now: () => time },
    document: { getElementById: element, querySelector: () => null, querySelectorAll: () => [] },
  });
  return { dashboard, element, advance: (ms) => { time += ms; dashboard.tick(); } };
}

test("Restored journey ring uses server time, stays in sync and waits for confirmation at zero", () => {
  const { dashboard, element, advance } = countdown();
  dashboard.journey(160000, 120000, 100000);
  const clock = element("journey-time");
  const ring = element("journey-ring");
  assert.equal(clock.textContent, "01:00");
  assert.equal(ring["stroke-dashoffset"], "500");
  advance(30000);
  assert.equal(clock.textContent, "00:30");
  assert.equal(ring["stroke-dashoffset"], "750");
  advance(32000);
  assert.equal(clock.textContent, "00:00");
  assert.equal(ring["stroke-dashoffset"], "1000");
  assert.equal(element("journey-caption").textContent, "Checking status…");
  assert.equal(element("home").running, true);
  dashboard.journey(0);
  assert.equal(element("home").running, false);
});

test("A legacy timer keeps its progress across polls and a new long journey resets the dial", () => {
  const { dashboard, element, advance } = countdown();
  dashboard.journey(160000, null, 100000);
  advance(30000);
  dashboard.journey(160000, null, 130000);
  assert.equal(element("journey-ring")["stroke-dashoffset"], "500");
  dashboard.journey(100000 + 43200000, 43200000, 100000);
  assert.equal(element("journey-time").textContent, "12:00:00");
  assert.equal(element("journey-ring")["stroke-dashoffset"], "0");
});
