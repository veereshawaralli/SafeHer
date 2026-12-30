// Presentation only. All account, location and alert requests stay in script.js.
const dashboard = (() => {
  const reveal = document.querySelector(".brand-reveal");
  if (reveal) {
    const dismiss = () => {
      reveal.remove();
      window.removeEventListener("keydown", dismiss);
    };
    reveal.addEventListener("click", dismiss);
    reveal.addEventListener("animationend", event => {
      if (event.animationName === "reveal-screen") dismiss();
    });
    window.addEventListener("keydown", dismiss);
  }

  const el = (id) => document.getElementById(id);
  const nav = document.querySelector("nav");
  const pages = ["home", "contacts", "help"];
  function view(key) {
    if (el("app").hidden) return;
    if (key !== "home") el("position-view").dispatchEvent(new Event("dismiss"));
    for (const page of pages) el(page).hidden = page !== key;
    for (const button of nav.children) {
      if (button.dataset.view === key) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    el(key).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  for (const button of document.querySelectorAll("[data-view]")) {
    button.onclick = () => view(button.dataset.view);
  }
  for (const trigger of document.querySelectorAll("[data-open]")) {
    trigger.onclick = () => el(trigger.dataset.open).showModal();
  }
  for (const button of document.querySelectorAll(".close"))
    button.onclick = () => button.closest("dialog").close();
  el("add-shortcut").onclick = () => {
    view("contacts");
    el("new-contact").open = true;
    el("c-name").focus();
  };
  const mins = el("journey-mins");
  function preset(value) {
    for (const button of el("times").children)
      button.setAttribute("aria-pressed", String(button.dataset.min === value));
    el("custom").hidden = !!value;
    el("custom-time").setAttribute("aria-expanded", String(!value));
    if (value) mins.value = value;
    else mins.select();
  }
  for (const button of el("times").children) button.onclick = () => preset(button.dataset.min);
  el("custom-time").onclick = () => preset(el("custom").hidden ? "" : "15");
  function signedIn(user) {
    const name = user?.name?.trim().split(/\s+/)[0] || "";
    el("position-view").dispatchEvent(new Event("dismiss"));
    el("welcome").hidden = !!user;
    nav.hidden = el("profile").hidden = !user;
    el("first-name").textContent = name;
    el("profile").querySelector(".badge").textContent = Array.from(name)[0]?.toUpperCase() || "";
    el("who").textContent = user ? "Signed in as " + user.name : "";
    document.querySelector(user ? ".map-tile" : ".intro").prepend(el("art"));
    if (user) view("home");
    else {
      document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
      el("new-contact").open = false;
      el("quick").replaceChildren();
      el("summary").textContent = "Send your location to your trusted contacts.";
      el("sos-live").checked = el("journey-live").checked = false;
      preset("15");
      window.scrollTo(0, 0);
    }
  }
  function contacts(list) {
    const count = list.length;
    el("summary").textContent = count
      ? "Alert your " + count + " trusted contact" + (count === 1 ? "" : "s") + " with your location."
      : "Add a trusted contact to receive your SOS.";
    const quick = el("quick");
    quick.replaceChildren();
    if (!count) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "Add someone you trust to get started.";
      quick.append(empty);
    }
    for (const contact of list.slice(0, 2)) {
      const row = document.createElement("button");
      row.className = "person";
      row.innerHTML =
        '<span class="badge"></span><span><strong></strong><small class="sr-only"></small></span>';
      row.querySelector(".badge").textContent = contact.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => Array.from(n)[0])
        .join("")
        .toUpperCase();
      row.querySelector("strong").textContent = contact.name;
      row.querySelector("small").textContent =
        contact.whatsappOptIn && contact.whatsappEligible ? "Email & WhatsApp" : "Email";
      row.onclick = () => view("contacts");
      quick.append(row);
    }
    if (count > 2) {
      const all = document.createElement("button");
      all.className = "link-btn";
      all.textContent = "View all " + count + " contacts";
      all.onclick = () => view("contacts");
      quick.append(all);
    }
  }
  // Only the server decides whether a journey ended or sent an alert.
  let deadline = 0,
    duration = 0,
    offset = 0;
  function timeLeft() {
    return Math.max(0, deadline - (Date.now() + offset));
  }
  function tick() {
    const ms = timeLeft();
    const seconds = Math.ceil(ms / 1000);
    const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
    if (!parts[0]) parts.shift();
    const clock = el("journey-time");
    clock.textContent = parts.map((n) => String(n).padStart(2, "0")).join(":");
    clock.classList.toggle("hours", parts.length === 3);
    el("journey-ring").setAttribute("stroke-dashoffset", String(1000 * (1 - Math.min(1, ms / duration))));
    el("journey-caption").textContent = ms ? "Time left" : "Checking status…";
  }
  function journey(end, durationMs, serverNow) {
    const changed = end !== deadline;
    deadline = end;
    offset = serverNow ? serverNow - Date.now() : 0;
    // A timer created before the duration column existed has only its deadline.
    if (durationMs > 0) duration = durationMs;
    else if (changed) duration = Math.max(1, timeLeft());
    if (end) tick();
    if (!changed) return;
    const home = el("home");
    home.classList.toggle("running", !!end);
    if (!home.hidden && !el("app").hidden && !document.querySelector("dialog[open]")) {
      (end ? el("journey-title") : el("journey-start")).focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }
  return { signedIn, contacts, journey, tick, timeLeft };
})();
