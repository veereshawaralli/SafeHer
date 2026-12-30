// Presentation only. All account, location and alert requests stay in script.js.
const dashboard = (() => {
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
    if (value) mins.value = value;
    else mins.select();
  }
  for (const button of el("times").children) button.onclick = () => preset(button.dataset.min);
  function signedIn(user) {
    const name = user?.name?.trim().split(/\s+/)[0] || "";
    el("position-view").dispatchEvent(new Event("dismiss"));
    el("welcome").hidden = !!user;
    nav.hidden = el("profile").hidden = !user;
    el("first-name").textContent = el("greeting").textContent = name;
    el("profile").querySelector(".badge").textContent = Array.from(name)[0]?.toUpperCase() || "";
    el("who").textContent = user ? "Signed in as " + user.name : "";
    document.querySelector(user ? "#sos-card" : ".intro").prepend(el("art"));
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
        '<span class="badge"></span><span><strong></strong><small></small></span><svg aria-hidden="true"><use href="#next"/></svg>';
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
  return { signedIn, contacts };
})();
