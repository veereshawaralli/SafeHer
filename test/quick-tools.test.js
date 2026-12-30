const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const source = readFileSync(join(__dirname, "../public/quick-tools.js"), "utf8");

// Exercise the actual controls and sample buffers with no device sound or external calls.
function setup(rate = 48000) {
  const elements = new Map(),
    timers = new Set(),
    sounds = [];
  const el = (id) => {
    if (!elements.has(id))
      elements.set(id, {
        textContent: "",
        children: [],
        classList: { add() {}, remove() {} },
        append(child) {
          this.children.push(child);
        },
        replaceChildren() {
          this.children = [];
        },
        get firstElementChild() {
          return this.children[0];
        },
        querySelector: el,
        querySelectorAll: () => ["call-mute", "call-hold", "call-speaker"].map(el),
        setAttribute(name, value) {
          this[name] = value;
        },
        getAttribute(name) {
          return this[name];
        },
        focus() {},
        addEventListener(name, handler) {
          this["on" + name] = handler;
        },
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
          this.onclose?.();
        },
      });
    return elements.get(id);
  };
  class AudioContext {
    state = "running";
    currentTime = 10;
    sampleRate = rate;
    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return {
        connect() {},
        start() {
          sounds.push(this);
        },
        stop(at) {
          this.stopped = at;
        },
      };
    }
    createGain() {
      return {
        connect() {},
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
      };
    }
  }
  const set = (fn) => {
    timers.add(fn);
    return fn;
  };
  const clear = (fn) => timers.delete(fn);
  let now = 0;
  runInNewContext(source, {
    window: { AudioContext: rate ? AudioContext : undefined, addEventListener() {} },
    document: { getElementById: el, createElement: () => el(Symbol()), querySelectorAll: () => [] },
    navigator: {},
    performance: { now: () => now },
    setInterval: set,
    clearInterval: clear,
    setTimeout: set,
    clearTimeout: clear,
  });
  el("fake-name").value = "Ananya Rao";
  el("fake-delay").value = "0";
  return {
    el,
    sounds,
    timers,
    click: (id) => el(id).onclick(),
    advance(ms) {
      now += ms;
      for (const fn of [...timers]) fn();
    },
  };
}

test("Siren sweeps up and down without clipping, and stops on close or second tap", () => {
  for (const rate of [44100, 48000]) {
    const { sounds, click, el } = setup(rate);
    click("siren-btn");
    const samples = sounds[0].buffer.getChannelData(0);
    assert.equal(samples.length, rate * 1.6);
    assert.equal(sounds[0].loop, true);
    assert.ok(samples.every((v) => Math.abs(v) < 1));
    const cycles = (start) => {
      let n = 0;
      for (let i = Math.round(rate * start) + 1; i < Math.round(rate * (start + 0.05)); i++)
        if (samples[i - 1] <= 0 && samples[i] > 0) n++;
      return n;
    };
    assert.ok(cycles(0.45) > 60 && cycles(0.01) < 36 && cycles(0.93) < 36);
    assert.ok(cycles(1.1) > 60 && cycles(1.42) > 60);
    click("siren-btn");
    assert.equal(sounds[0].stopped, 10.025);
    click("siren-btn");
    el("siren").close();
    assert.equal(sounds[1].stopped, 10.025);
  }
});

test("Answer silences the ringtone, uses elapsed time, and clears keypad and intervals on hangup", () => {
  const { el, sounds, click, advance, timers } = setup();
  click("fake-btn");
  assert.equal(el("call-initials").textContent, "AR");
  assert.equal(el("call-screen").open, true);
  click("call-accept");
  assert.ok(sounds[0].stopped);
  advance(65000);
  assert.equal(el("call-status").textContent, "01:05");
  click("call-hold");
  assert.equal(el("call-status").textContent, "On hold");
  click("call-keypad");
  el("dial-keys").firstElementChild.onclick();
  assert.equal(el("call-digits").textContent, "1");
  click("dial-end");
  assert.equal(el("call-digits").textContent, "");
  assert.equal(el("call-screen").open, false);
  assert.equal(timers.size, 0);
});

test("A scheduled call cannot interrupt a siren, and logout cancels a reminder", () => {
  const { el, click, timers, advance, sounds } = setup();
  el("fake-delay").value = "5";
  click("fake-btn");
  assert.equal(timers.size, 1);
  click("siren-btn");
  advance(5000);
  assert.equal(timers.size, 0);
  assert.equal(sounds.length, 1);
  click("siren-btn");
  el("fake-delay").value = "0";
  click("fake-btn");
  click("call-remind");
  el("sheet-actions").firstElementChild.onclick();
  assert.equal(timers.size, 1);
  el("fake")["onreset-tools"]();
  assert.equal(timers.size, 0);
  assert.equal(el("call-screen").open, false);
});

test("Fake calls work without audio or vibration, and the siren reports unavailability", () => {
  const { el, click, timers } = setup(0);
  click("siren-btn");
  assert.match(el("siren-error").textContent, /unavailable/);
  click("fake-btn");
  assert.equal(el("call-screen").open, true);
  click("call-message");
  click("sheet-cancel");
  click("call-decline");
  assert.equal(timers.size, 0);
  assert.equal(el("call-screen").open, false);
});
