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

function countdown(reveal = null, window = {}) {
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
    window,
    document: {
      getElementById: element,
      querySelector: selector => selector === ".brand-reveal" ? reveal : null,
      querySelectorAll: () => [],
    },
  });
  return { dashboard, element, advance: (ms) => { time += ms; dashboard.tick(); } };
}

test("Guardian intro can finish or be skipped and never runs on contact links", () => {
  assert.match(read("index.html"), /class="brand-reveal" aria-hidden="true"/);
  for (const page of ["track.html", "ack.html"]) assert.doesNotMatch(read(page), /brand-reveal/);
  for (const action of ["click", "keydown", "animationend"]) {
    const reveal = new EventTarget(), keyboard = new EventTarget();
    let removals = 0;
    reveal.remove = () => removals++;
    countdown(reveal, keyboard);
    const end = animationName => Object.assign(new Event("animationend"), { animationName });
    reveal.dispatchEvent(end("reveal-name"));
    assert.equal(removals, 0);
    if (action === "keydown") keyboard.dispatchEvent(new Event(action));
    else reveal.dispatchEvent(action === "click" ? new Event(action) : end("reveal-screen"));
    keyboard.dispatchEvent(new Event("keydown"));
    assert.equal(removals, 1);
  }
});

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

async function openJourney(initial) {
  const nodes = new Map(), listeners = {};
  const noop = () => {};
  function element(id) {
    if (!nodes.has(id)) nodes.set(id, { textContent: "", addEventListener: noop });
    return nodes.get(id);
  }
  let journey = initial;
  const requests = [];
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const context = {
    document: {
      getElementById: element, querySelector: element,
      addEventListener: (name, fn) => { listeners[name] = fn; },
    },
    window: { addEventListener: noop },
    localStorage: { getItem: () => "test-session" },
    dashboard: { signedIn: noop, contacts: noop, journey: noop },
    sharing: { sync: noop }, responses: { sync: noop }, setInterval: noop,
    fetch: async (url, options) => {
      requests.push(options?.method || "GET");
      const data = url === "/api/journey" ? journey : url === "/api/contacts" ? [] : {};
      return { ok: true, json: async () => data };
    },
  };
  await require("node:vm").runInNewContext(read("script.js"), context);
  await tick();
  return {
    requests,
    message: () => element("journey-msg").textContent,
    active: () => !element("journey-active").hidden,
    async resume(next) {
      journey = next;
      listeners.visibilitychange();
      await tick();
    },
  };
}

const completed = {
  status: "submitted", endsAt: 123456,
  result: { email: { accepted: 1 }, whatsapp: {} },
};

test("Opening the dashboard or returning to it never replays saved journey results", async () => {
  for (const saved of [completed, { status: "failed" }, { status: "unknown" }]) {
    const page = await openJourney(saved);
    assert.equal(page.message(), "");
    assert.equal(page.active(), false);
    await page.resume(saved);
    assert.equal(page.message(), "");
    assert.ok(page.requests.every(method => method === "GET"));
  }
});

test("A restored timer still reports a fresh missed check-in once, including while away", async () => {
  const page = await openJourney({ status: "active", endsAt: completed.endsAt });
  assert.equal(page.active(), true);
  await page.resume(completed);
  assert.equal(page.active(), false);
  assert.match(page.message(), /Check-in missed.*Mail server accepted 1/);
  await page.resume(completed);
  assert.equal(page.message(), "");
  await page.resume({ status: "active", endsAt: 234567 });
  await page.resume({ status: "submitting", endsAt: 234567 });
  assert.match(page.message(), /Submitting alerts/);
  await page.resume({ status: "failed", endsAt: 234567 });
  assert.match(page.message(), /Journey alert failed/);
});

test("An in-progress submission still reports uncertain delivery on completion", async () => {
  const page = await openJourney({ status: "submitting", endsAt: completed.endsAt });
  assert.match(page.message(), /Submitting alerts/);
  await page.resume({ status: "unknown", endsAt: completed.endsAt });
  assert.match(page.message(), /Alert delivery unknown/);
});

test("A different timer's saved outcome cannot replace a pending alert or cancellation", async () => {
  const page = await openJourney({ status: "submitting", endsAt: 1 });
  await page.resume(completed);
  assert.equal(page.message(), "");
  await page.resume({ status: "active", endsAt: 2 });
  await page.resume({ status: "none" });
  assert.equal(page.message(), "Timer cancelled.");
});
