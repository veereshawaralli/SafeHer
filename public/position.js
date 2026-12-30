import { streetView, watchDevice } from "./position-model.mjs";

const el = (id) => document.getElementById(id);
const view = el("position-view"),
  plane = el("map-plane"),
  layer = el("street-tiles");
const note = el("position-note"),
  details = el("position-details"),
  trigger = el("show-position");
const retry = el("retry-position"),
  tilt = el("map-tilt");
const tiles = new Map();
let fix,
  stop,
  zoom = 16;

function tileStatus() {
  if (!fix) return;
  const values = [...tiles.values()];
  const failed = values.some((img) => img.dataset.state === "error");
  const ready = values.every((img) => img.dataset.state === "loaded");
  const message = failed
    ? "Street map incomplete. Your coordinates are below."
    : ready
      ? ""
      : "Loading streets…";
  if (note.textContent !== message) note.textContent = message;
  retry.hidden = !failed;
}
function redraw() {
  if (!fix || view.hidden) return;
  const map = streetView(fix.coords, zoom, plane.clientWidth, plane.clientHeight);
  if (!map) return unavailable(4);
  el("zoom-in").disabled = zoom === 18;
  el("zoom-out").disabled = zoom === 11;
  const keep = new Set(map.tiles.map((tile) => tile.key));
  for (const [key, img] of tiles)
    if (!keep.has(key)) {
      img.remove();
      tiles.delete(key);
    }
  for (const { key, left, top } of map.tiles) {
    let img = tiles.get(key);
    if (!img) {
      img = new Image(256, 256);
      img.alt = "";
      img.referrerPolicy = "origin";
      img.onload = () => {
        img.dataset.state = "loaded";
        tileStatus();
      };
      img.onerror = () => {
        img.dataset.state = "error";
        tileStatus();
      };
      tiles.set(key, img);
      layer.append(img);
      img.src = "https://tile.openstreetmap.org/" + key + ".png";
    }
    img.style.transform = "translate(" + left + "px," + top + "px)";
  }
  const radius = Math.min(map.radius, plane.clientWidth + plane.clientHeight);
  el("accuracy-ring").style.width = 2 * radius + "px";
  tileStatus();
}
function clearPosition() {
  stop?.();
  stop = fix = null;
  layer.replaceChildren();
  tiles.clear();
  el("position-map").hidden = el("map-credit").hidden = retry.hidden = true;
  details.textContent = note.textContent = "";
}
function dismiss() {
  el("map-permission").close();
  if (view.hidden) return;
  clearPosition();
  view.hidden = true;
  el("art").hidden = trigger.hidden = false;
}
function unavailable(code) {
  clearPosition();
  note.textContent =
    {
      1: "Location permission denied. Allow location for SafeHer in your browser and try again.",
      3: "No recent location. Check your device’s location settings and try again.",
      4: "Street maps aren’t available at this latitude.",
    }[code] || "Unable to locate this device. Check location access and try again.";
  retry.hidden = false;
}
function start() {
  el("map-permission").close();
  if (document.hidden || el("app").hidden || el("home").hidden) return;
  clearPosition();
  el("art").hidden = trigger.hidden = true;
  view.hidden = false;
  el("hide-position").focus({ preventScroll: true });
  note.textContent = "Finding your location…";
  zoom = 16;
  stop = watchDevice(
    navigator.geolocation,
    (position) => {
      fix = position;
      const { latitude, longitude, accuracy } = fix.coords;
      el("position-map").hidden = el("map-credit").hidden = false;
      const when = new Date(fix.timestamp).toLocaleTimeString();
      details.textContent =
        latitude.toFixed(5) + ", " + longitude.toFixed(5) + " · ±" + Math.ceil(accuracy) + " m · " + when;
      redraw();
    },
    unavailable,
  );
}
el("start-position").onclick = start;
el("hide-position").onclick = () => {
  dismiss();
  trigger.focus({ preventScroll: true });
};
retry.onclick = () => {
  if (!fix) return start();
  for (const [key, img] of tiles)
    if (img.dataset.state === "error") {
      img.remove();
      tiles.delete(key);
    }
  redraw();
};
el("zoom-in").onclick = () => {
  zoom = Math.min(18, zoom + 1);
  redraw();
};
el("zoom-out").onclick = () => {
  zoom = Math.max(11, zoom - 1);
  redraw();
};
tilt.onclick = () => {
  const flat = plane.classList.toggle("flat");
  tilt.textContent = flat ? "3D" : "2D";
  tilt.setAttribute("aria-label", flat ? "Switch to tilted map" : "Switch to flat map");
};
new ResizeObserver(redraw).observe(plane);
view.addEventListener("dismiss", dismiss);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) dismiss();
});
window.addEventListener("pagehide", dismiss);
trigger.hidden = false;
