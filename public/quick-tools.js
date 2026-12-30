// Local-only tools. No phone, messaging, microphone or contact permissions.
(() => {
  const el = (id) => document.getElementById(id);
  const siren = el("siren");
  const sirenButton = el("siren-btn");
  const setup = el("fake");
  const screen = el("call-screen");
  const sheet = el("call-sheet");
  const controls = el("call-controls");
  const toggles = controls.querySelectorAll("[aria-pressed]");
  const status = el("call-status");
  const keys = el("dial-keys");
  const digits = el("call-digits");
  let audio;
  let alarm, ringtone;
  let pending, vibration, clock, answeredAt;
  let caller, sheetOpener;

  // Unlock audio on the initiating tap. A silent device can still show a call.
  function unlock() {
    try {
      if (!audio || audio.state === "closed")
        audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state !== "running")
        audio.resume().catch(() => {
          if (siren.open) stopAlarm("Sound unavailable. Check your browser’s audio settings.");
        });
      return audio;
    } catch {
      return null;
    }
  }

  // A seamless 1.6-second loop: one rising/falling wail followed by two quick sweeps.
  // The harmonics help the sound carry on small speakers without clipping.
  function wail(rate, data) {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      const cycles = t < 0.96 ? t / 0.96 : (t - 0.96) / 0.32;
      const hz = 990 - 350 * Math.cos(2 * Math.PI * cycles);
      data[i] = 0.72 * Math.sin(phase) + 0.17 * Math.sin(2 * phase) + 0.08 * Math.sin(3 * phase);
      phase += (2 * Math.PI * hz) / rate;
    }
  }

  // Keep the two original ring pulses, with short ramps at their edges.
  function ring(rate, data) {
    for (let i = 0; i < data.length; i++) {
      const t = i / rate - (i >= 0.35 * rate ? 0.35 : 0);
      if (t < 0.25)
        data[i] = 0.29 * Math.sin(2 * Math.PI * 880 * t) * Math.min(1, t / 0.01, (0.25 - t) / 0.02);
    }
  }

  function playLoop(ctx, seconds, render) {
    if (!ctx) return null;
    try {
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
      render(ctx.sampleRate, buffer.getChannelData(0));
      const source = ctx.createBufferSource();
      const volume = ctx.createGain();
      source.buffer = buffer;
      source.loop = true;
      source.connect(volume);
      volume.connect(ctx.destination);
      source.onended = () => {
        source.disconnect();
        volume.disconnect();
      };
      const start = ctx.currentTime;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(1, start + 0.04);
      source.start(start);
      return () => {
        const now = ctx.currentTime;
        volume.gain.cancelScheduledValues(now);
        volume.gain.setValueAtTime(Math.min(1, (now - start) / 0.04), now);
        volume.gain.linearRampToValueAtTime(0, now + 0.02);
        source.stop(now + 0.025);
      };
    } catch {
      return null;
    }
  }

  function stopAlarm(message = "") {
    alarm?.();
    alarm = null;
    sirenButton.textContent = "Start loud siren";
    sirenButton.classList.remove("on");
    el("siren-error").textContent = message;
  }

  sirenButton.onclick = () => {
    if (alarm) return stopAlarm();
    cancelPending();
    alarm = playLoop(unlock(), 1.6, wail);
    if (!alarm) return stopAlarm("Sound unavailable. Check your browser’s audio settings.");
    el("siren-error").textContent = "";
    sirenButton.textContent = "Stop siren";
    sirenButton.classList.add("on");
  };
  siren.addEventListener("close", () => stopAlarm());

  function vibrate(pattern) {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* Optional on mobile. */
    }
  }
  function silence() {
    ringtone?.();
    ringtone = null;
    clearInterval(vibration);
    vibrate(0);
  }
  function cancelPending() {
    clearTimeout(pending);
    el("call-pending").hidden = true;
    el("tools-msg").textContent = "";
  }
  function closeSheet() {
    sheet.hidden = true;
    el("sheet-actions").replaceChildren();
    screen.querySelector(".call-layout").inert = false;
    if (screen.open) sheetOpener?.focus();
    sheetOpener = null;
  }
  function endCall() {
    silence();
    clearInterval(clock);
    closeSheet();
    screen.close();
    digits.textContent = "";
    el("call-name").textContent = el("call-initials").textContent = "";
  }

  function showIncoming() {
    cancelPending();
    if (alarm || screen.open || el("app").hidden) return;
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    el("call-name").textContent = caller;
    el("call-initials").textContent = caller
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0])
      .join("")
      .toUpperCase();
    status.textContent = "mobile";
    el("incoming").hidden = false;
    el("connected").hidden = true;
    el("call-dial").hidden = true;
    controls.hidden = false;
    for (const button of toggles) button.setAttribute("aria-pressed", "false");
    screen.showModal();
    el("call-accept").focus({ preventScroll: true });
    startRinging();
  }
  function startRinging() {
    ringtone = playLoop(audio, 2, ring);
    const pulse = () => vibrate([400, 200, 400]);
    pulse();
    vibration = setInterval(pulse, 2000);
  }
  function schedule(seconds) {
    cancelPending();
    if (!seconds) return showIncoming();
    el("call-pending").hidden = false;
    el("tools-msg").textContent = "Fake call will ring in " + seconds + " seconds.";
    pending = setTimeout(showIncoming, seconds * 1000);
  }
  el("cancel-call").onclick = cancelPending;
  el("fake-btn").onclick = () => {
    unlock();
    caller = el("fake-name").value.trim() || "Mom";
    setup.close();
    schedule(Number(el("fake-delay").value));
  };

  function elapsed() {
    if (el("call-hold").getAttribute("aria-pressed") === "true") {
      status.textContent = "On hold";
      return;
    }
    const seconds = Math.floor((performance.now() - answeredAt) / 1000);
    status.textContent = [Math.floor(seconds / 60), seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  }
  el("call-accept").onclick = () => {
    silence();
    el("incoming").hidden = true;
    el("connected").hidden = false;
    answeredAt = performance.now();
    elapsed();
    clock = setInterval(elapsed, 1000);
    el("call-end").focus({ preventScroll: true });
  };
  el("call-decline").onclick = el("call-end").onclick = el("dial-end").onclick = endCall;
  for (const button of toggles)
    button.onclick = () => {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      elapsed();
    };

  const letters = ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ", "", "+", ""];
  Array.from("123456789*0#").forEach((digit, i) => {
    const key = document.createElement("button");
    key.className = "disc";
    key.textContent = digit;
    if (letters[i]) {
      const label = document.createElement("span");
      label.textContent = letters[i];
      key.append(label);
    }
    key.onclick = () => {
      digits.textContent = (digits.textContent + digit).slice(-12);
    };
    keys.append(key);
  });
  function dial(open) {
    controls.hidden = open;
    el("call-dial").hidden = !open;
    (open ? keys.firstElementChild : el("call-keypad")).focus();
  }
  el("call-keypad").onclick = () => dial(true);
  el("dial-hide").onclick = () => dial(false);

  function options(button, title, choices) {
    button.onclick = () => {
      silence();
      sheetOpener = button;
      el("sheet-label").textContent = title;
      for (const [label, action] of choices) {
        const item = document.createElement("button");
        item.textContent = label;
        item.onclick = action;
        el("sheet-actions").append(item);
      }
      sheet.hidden = false;
      screen.querySelector(".call-layout").inert = true;
      el("sheet-cancel").focus();
    };
  }
  const ringLater = (seconds) => () => {
    endCall();
    schedule(seconds);
  };
  options(el("call-remind"), "Remind Me", [
    ["In 30 seconds", ringLater(30)],
    ["In 1 minute", ringLater(60)],
  ]);
  options(el("call-message"), "Reply with Message", [
    ["Can I call you later?", endCall],
    ["I’m on my way.", endCall],
    ["I’ll call you back.", endCall],
  ]);
  options(el("call-more"), "Call options", [
    ["End and ring again in 30 seconds", ringLater(30)],
    ["End call", endCall],
  ]);
  function dismissOptions() {
    closeSheet();
    if (!el("incoming").hidden) startRinging();
  }
  el("sheet-cancel").onclick = dismissOptions;
  sheet.onclick = (event) => {
    if (event.target === sheet) dismissOptions();
  };
  screen.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (!sheet.hidden) dismissOptions();
    else if (!el("call-dial").hidden) dial(false);
    else endCall();
  });
  function reset() {
    cancelPending();
    if (screen.open) endCall();
    stopAlarm();
    caller = "";
    el("fake-name").value = "Mom";
    el("fake-delay").value = "5";
  }
  setup.addEventListener("reset-tools", reset);
  window.addEventListener("pagehide", reset);
})();
