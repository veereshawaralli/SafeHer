const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "../public", file), "utf8");

test("Atlas dashboard keeps the alert, timer, auth and tracking controls connected", () => {
  const html = read("index.html");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate IDs");
  for (const file of ["script.js", "sharing.js", "responses.js", "dashboard.js", "atlas.js", "position.js"]) {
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
