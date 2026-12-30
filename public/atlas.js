import { makeCity, softwareRenderer } from "./atlas-model.mjs";

// Load graphics independently of the account and alert controls.
let frameInterval = 32;
const stage = document.getElementById("stage");
const canvas = stage.querySelector("canvas");
const poster = stage.querySelector("img");
const pause = document.getElementById("pause");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let playing = !motion.matches,
  draw,
  loading = false,
  visible = false,
  frame,
  previous = 0,
  seconds = 0;
let x = 0,
  y = 0,
  cx = 0,
  cy = 0;
// The dashboard opens the map through a button over the artwork.
for (const surface of [stage, document.getElementById("show-position")]) {
  surface.addEventListener("pointermove", (event) => {
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
  });
  surface.onpointerleave = surface.onpointercancel = () => {
    x = y = 0;
  };
}
function animate(now) {
  if (now - previous >= frameInterval) {
    seconds += Math.min(0.1, (now - previous) / 1000);
    previous = now;
    cx += (x - cx) * 0.14;
    cy += (y - cy) * 0.14;
    draw(seconds, cx, cy);
  }
  frame = requestAnimationFrame(animate);
}
function fallback() {
  cancelAnimationFrame(frame);
  canvas.hidden = pause.hidden = true;
  poster.hidden = false;
  draw = null;
}
async function update() {
  cancelAnimationFrame(frame);
  pause.setAttribute("aria-label", playing ? "Pause animation" : "Play animation");
  pause.innerHTML = playing
    ? '<svg viewBox="0 0 24 24"><path d="M8 6v12M16 6v12" stroke-width="4"/></svg>'
    : '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 4l14 8-14 8z"/></svg>';
  if (!visible || document.hidden || !playing) return;
  if (draw) {
    frame = requestAnimationFrame(animate);
    return;
  }
  if (loading) return;
  loading = true;
  try {
    const T = await import("/vendor/three.module.min.js");
    const city = makeCity(T);
    const options = { antialias: true, alpha: true, powerPreference: "low-power" };
    const context = canvas.getContext("webgl2", options) || canvas.getContext("webgl", options);
    let render;
    if (context) {
      const renderer = new T.WebGLRenderer({ canvas, context, ...options });
      renderer.setSize(832, 624, false);
      const scene = new T.Scene();
      const camera = new T.OrthographicCamera(-2.4, 2.4, 1.8, -1.8, 0.1, 40);
      camera.position.z = 10;
      scene.add(city.root);
      render = () => renderer.render(scene, camera);
    } else {
      frameInterval = 65;
      render = softwareRenderer(T, city.root, canvas);
    }
    draw = (time, x, y) => {
      city.tick(time, x, y);
      render();
    };
    draw(0, 0, 0);
    canvas.hidden = false;
    poster.hidden = true;
    update();
  } catch {
    fallback();
  }
}
canvas.addEventListener("webglcontextlost", fallback);
pause.hidden = false;
pause.onclick = () => {
  playing = !playing;
  update();
};
motion.addEventListener("change", () => {
  playing = !motion.matches;
  update();
});
document.addEventListener("visibilitychange", update);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  update();
}).observe(stage);
update();
