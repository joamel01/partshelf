"use strict";

const $ = selector => document.querySelector(selector);
const modal = $("#modal");
const paths = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3",
  box: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 5l9 5",
  plus: "M5 12h14M12 5v14", minus: "M5 12h14", x: "M5 5l14 14M5 19L19 5",
  filter: "M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z",
  search: "M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0M16 16l5 5",
  menu: "M3 5h18M3 12h18M3 19h14", moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  star: "M12 2l3 6.5 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-1Z",
  database: "M3 6a9 3.5 0 1 0 18 0A9 3.5 0 1 0 3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0",
  cart: "M2 4h3l3 12h11l3-9H6M10 20h.3M18 20h.3",
  pin: "M20 10q0 5-8 12Q4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  upload: "M12 16V3M6 9l6-6 6 6M3 15v6h18v-6",
  edit: "M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4",
  arrow: "M4 12h16m-6-6 6 6-6 6"
};
const icon = name => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const esc = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const code = p => "K" + String(p.id).padStart(5, "0");
const distinct = values => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b));
const options = values => values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
const examples = [
  ["Sensors","sensor","BME280","Environmental sensor"],
  ["Development boards","board","ESP32 DevKit","Microcontroller board"],
  ["Displays","display","OLED display","Display module"],
  ["Relays","relay","Relay module","Single channel"],
  ["Motors","motor","Micro servo","Servo motor"],
  ["LEDs","led","Red LED","Through-hole LED"],
  ["Resistors","resistor","Axial resistor","Through-hole resistor"],
  ["Capacitors","capacitor","Electrolytic capacitor","Polarized capacitor"],
  ["Integrated circuits","chip","DIP chip","Integrated circuit"],
  ["Other","other","Breadboard","Prototyping"]
].map(([category, art, name, subcategory]) => ({category, art, name, subcategory}));
const sections = [
  ["All components", "box", () => true],
  ["Favorites", "star", p => p.favorite],
  ["Shopping list", "cart", p => p.quantity <= p.minimum]
];
let parts = [], section = 0, category = "", view = localStorage.view || "grid", noticeTimer;
let previews = [];
const fileUrl = (p, i, kind="original") => `/files/${p.id}/${i}/${kind}?v=${p.files[i].key}`;
const isPhoto = f => f.mime.startsWith("image/");
function photo(p) {
  const i = p.files?.findIndex(isPhoto) ?? -1;
  const art = examples.find(e => e.category === p.category)?.art || "other";
  return i < 0 ? `/static/art/${art}.svg` : fileUrl(p,i,"thumb");
}
function notice(text) {
  const el = modal.open ? $("#feedback") : $("#message");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.hidden = true, 6000);
}
async function request(path, method="GET", body) {
  const res = await fetch(path, {method, body, headers: {"X-PartShelf":"1"}});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed. Check the server window and file sizes.");
  return data;
}
async function run(action, button) {
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) { notice(error.message); }
  finally { if (button) button.disabled = false; }
}
async function load() {
  parts = await request("/api/parts");
  render();
}
function reset() {
  category = "";
  section = 0;
  $("#query").value = $("#stock").value = $("#location").value = "";
  $("#sort").value = "id";
  render();
}
function stock(p) {
  const level = !p.quantity ? "red" : p.quantity <= p.minimum ? "amber" : "green";
  const label = {red:"Out of stock", amber:"Low stock", green:"In stock"}[level];
  return `<span class="quantity" title="${label} · Minimum ${p.minimum}"><i class="at-led at-led--${level}"></i>${p.quantity} <small>${p.quantity === 1 ? "pc" : "pcs"}</small></span>`;
}
function stepper(p) {
  return `<div class="stepper"><button class="at-btn icon" data-change="-1" aria-label="Remove one" ${p.quantity ? "" : "disabled"}>${icon("minus")}</button>${stock(p)}<button class="at-btn icon" data-change="1" aria-label="Add one">${icon("plus")}</button></div>`;
}
function favorite(p) {
  return `<button class="fav" aria-label="Toggle favorite" aria-pressed="${p.favorite}" data-star>${icon("star")}</button>`;
}
function card(p) {
  return `<article class="at-card part" data-id="${p.id}">
    <div class="media"><span class="at-mod-tag">${code(p)}</span>${favorite(p)}
      <img src="${photo(p)}" loading="lazy" alt=""></div>
    <div class="body"><small>${esc(p.category)}</small>
      <button class="open">${esc(p.name)}</button>
      <div class="muted truncate">${esc(p.subcategory || p.description || p.manufacturer || "—")}</div>
    </div><div class="bar"><span class="place">${icon("pin")}<span class="truncate">${esc(p.location || "Unassigned")}</span></span>${stepper(p)}</div>
  </article>`;
}
function table(rows) {
  return `<div class="table-wrap at-card"><table class="at-table"><thead><tr>
    <th>Component</th><th>Category</th><th>Location</th><th>Quantity</th><th>Min.</th><th>Favorite</th>
    </tr></thead><tbody>${rows.map(p => `<tr data-id="${p.id}">
      <td><div class="identity"><img width="58" height="46" src="${photo(p)}" alt="">
      <div><button class="open">${esc(p.name)}</button><small>${code(p)}</small></div></div></td>
      <td>${esc(p.category)}</td><td>${esc(p.location || "—")}</td><td>${stepper(p)}</td>
      <td>${p.minimum}</td><td>${favorite(p)}</td></tr>`).join("")}</tbody></table></div>`;
}
function render() {
  const empty = !parts.length;
  const categories = empty ? examples.map(e => e.category) : distinct(parts.map(p => p.category));
  if (!categories.includes(category)) category = "";
  $("#sections").innerHTML = sections.map(([title, symbol, test], i) =>
    `<button class="at-nav-link ${section === i && !category ? "is-active" : ""}" data-section="${i}">
       <span class="at-nav-link-main">${icon(symbol)}${title}</span><b>${parts.filter(test).length}</b></button>`).join("");
  $("#categories").innerHTML = categories.map(c =>
    `<button class="at-nav-link ${category === c ? "is-active" : ""}" data-category="${esc(c)}">
      <span class="truncate">${esc(c)}</span><b>${parts.filter(p => p.category === c).length}</b></button>`).join("");
  const location = $("#location").value;
  const places = distinct(parts.map(p => p.location));
  $("#location").innerHTML = '<option value="">All locations</option>' + options(places);
  if (places.includes(location)) $("#location").value = location;
  const place = $("#location").value, level = $("#stock").value, sort = $("#sort").value;
  const terms = $("#query").value.trim().toLowerCase().split(/\s+/);
  const matches = p => {
    const haystack = [p.id ? code(p) : "", ...Object.values(p).filter(v => typeof v === "string"),
      ...(p.files || []).map(f => f.name)].join(" ").toLowerCase();
    return (!category || p.category === category) && terms.every(t => haystack.includes(t));
  };
  const rows = parts.filter(p => sections[section][2](p) && matches(p) && (!place || place === p.location) &&
    (!level || (level === "in" ? p.quantity > 0 : level === "out" ? !p.quantity : p.quantity > 0 && p.quantity <= p.minimum)));
  rows.sort((a,b) => sort === "id" ? b.id - a.id : sort === "quantity" ? a.quantity-b.quantity : a[sort].localeCompare(b[sort]));
  $("#heading").textContent = category || sections[section][0];
  const total = rows.reduce((s,p) => s+p.quantity,0);
  $("#summary").textContent = section === 2 ? "Parts at or below their minimum stock level" :
    `${rows.length} component${rows.length === 1 ? "" : "s"}  ·  ${total} piece${total === 1 ? "" : "s"} in stock`;
  for (const mode of ["list","grid"]) $("#" + mode).setAttribute("aria-pressed", view === mode);
  $(".controls").hidden = empty;
  if (empty) $("#filters").hidden = true;
  $("#filter").classList.toggle("at-btn-secondary", Boolean(place || level || sort !== "id"));
  const templates = examples.filter(matches);
  if (empty && !section && templates.length) {
    $("#results").innerHTML = `<div class="intro at-card at-card--screws">
      <span class="at-eyebrow">Quick start</span><h2>Add your first component</h2>
      <p>Choose a template below or start with a blank component. Only saved parts count toward your inventory.</p>
      </div><div class="cards">${templates.map(p => `<button class="at-card template" data-template="${p.art}">
        <img src="${photo(p)}" alt=""><span>${esc(p.category)}${icon("plus")}</span></button>`).join("")}</div>`;
  } else if (!rows.length) {
    $("#results").innerHTML = `<div class="intro at-card"><h2>${section === 1 ? "No matching favorites" :
      section === 2 ? "No matching parts to restock" : "No matches"}</h2><p>Try a different search or return to all components.</p>
      <button class="at-btn" data-reset>Show all components</button></div>`;
  } else {
    $("#results").innerHTML = view === "grid" ? `<div class="cards">${rows.map(card).join("")}</div>` : table(rows);
  }
}
function dialog(title, html) {
  modal.onpaste = null;
  previews.forEach(url => URL.revokeObjectURL(url));
  previews = [];
  modal.innerHTML = `<div class="dialog-title"><h2 id="modal-title">${esc(title)}</h2>
    <button class="at-btn icon" aria-label="Close" data-close>${icon("x")}</button></div>
    <div id="feedback" role="alert" hidden></div>${html}`;
  modal.querySelector("[data-close]").onclick = () => modal.close();
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function showPart(p) {
  const images = p.files.map((f,i) => isPhoto(f) ? `<button class="preview" data-image="${i}">
    <img src="${fileUrl(p,i,"thumb")}" alt="${esc(f.name)}"></button>` : "").join("");
  const docs = p.files.map((f,i) => !isPhoto(f) ? `<a target="_blank" rel="noopener" href="${fileUrl(p,i)}">PDF · ${esc(f.name)}</a>` : "").join("");
  const info = [["Category",p.category],["Type",p.subcategory],["Location",p.location || "Unassigned"],
    ["Minimum stock",p.minimum],["Manufacturer",p.manufacturer],["Description",p.description],["Specifications",p.properties],
    ["Supplier",p.supplier],["Unit price",p.price],["Purchased",p.purchased],["Projects",p.projects],["Notes",p.notes],["Code",p.code]];
  dialog(p.name, `<div class="content" data-id="${p.id}"><div class="row"><span class="at-mod-tag">${code(p)}</span>${favorite(p)}${stepper(p)}</div>
    <div class="gallery">${images || `<img class="illustration" src="${photo(p)}" alt="Category illustration">`}</div>
    <dl>${info.filter(([,v]) => v !== "").map(([k,v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
    <div class="links">${docs}${p.links.split("\n").map(l => l.trim()).filter(Boolean).map(l =>
      `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a>`).join("")}</div>
    <details><summary>Stock history (${p.history.length})</summary>${p.history.slice().reverse().map(h =>
      `<div class="history">${esc(new Date(h.at).toLocaleString())} <b>${h.delta >= 0 ? "+" : ""}${h.delta} → ${h.quantity} pcs</b></div>`).join("")}</details></div>
    <footer><button class="at-btn at-btn-ghost delete" id="delete">Delete</button>
    <button class="at-btn at-btn-primary" id="edit">${icon("edit")} Edit component</button></footer>`);
  $("#edit").onclick = () => editor(p);
  $("#delete").onclick = e => run(async () => {
    if (!confirm(`Delete ${p.name} and its attachments? This cannot be undone.`)) return;
    await request(`/api/parts/${p.id}?revision=${p.revision}`, "DELETE");
    modal.close();
    await load();
    notice("Component deleted.");
  }, e.currentTarget);
}
async function save(p, keep, files=[], cover=null) {
  const form = new FormData();
  form.set("data", JSON.stringify({...p, keep, cover}));
  files.forEach(f => form.append("files",f));
  const result = await request("/api/parts" + (p.id ? "/" + p.id : ""), "POST", form);
  parts = [result, ...parts.filter(row => row.id !== result.id)];
  return result;
}
function editor(p={}) {
  const field = (name, label, attrs="", type="text") =>
    `<label>${label}<input class="at-input" type="${type}" name="${name}" value="${esc(p[name] ?? (type === "number" ? 0 : ""))}" ${attrs}></label>`;
  const area = (name, label, hint="") => `<label class="wide">${label}<textarea class="at-textarea" name="${name}" placeholder="${hint}">${esc(p[name])}</textarea></label>`;
  dialog(p.id ? "Edit component" : "Add component", `<form id="editor">
    <div class="content">
      <div class="fields">
        ${field("name","Name *",'required maxlength="150" placeholder="e.g. BME280"')}
        ${field("category","Category",'list="cats" placeholder="Choose or type a category"')}
        ${field("subcategory","Type / subcategory")}
        ${field("location","Location",'list="places" placeholder="Drawer A-03"')}
        ${field("quantity","Quantity",'required min="0" max="999999999"',"number")}
        ${field("minimum","Minimum stock",'required min="0" max="999999999"',"number")}
      </div>
      <datalist id="cats">${options(distinct([...examples,...parts].map(p => p.category)))}</datalist>
      <datalist id="places">${options(distinct(parts.map(p => p.location)))}</datalist>
      <label class="check"><input type="checkbox" name="favorite" ${p.favorite ? "checked" : ""}> Favorite</label>
      <div id="drop"><input type="file" id="upload" multiple accept="image/jpeg,image/png,image/webp,application/pdf" hidden>
        <button class="at-btn" type="button" id="browse">${icon("upload")} Add photos or PDFs</button>
        <p>Drop files here or paste an image · JPG, PNG, WebP or PDF · 25 MB per file</p>
      </div>
      <div id="attachments"></div>
      <details><summary>Specifications &amp; notes</summary><div class="fields">
        ${field("manufacturer","Manufacturer")}${field("projects","Projects")}
        ${area("description","Description")}${area("properties","Technical properties","Voltage, interface, resistance, package…")}
        ${area("notes","Notes")}</div></details>
      <details><summary>Links &amp; code</summary><div class="fields">
        ${area("links","Links · one URL per line","https://…")}${area("code","Code example")}</div></details>
      <details><summary>Purchase details</summary><div class="fields">
        ${field("supplier","Supplier")}${field("price","Unit price",'placeholder="29 SEK"')}${field("purchased","Purchase date","","date")}</div></details>
    </div><footer><button type="button" id="cancel" class="at-btn">Cancel</button>
    <button class="at-btn at-btn-primary" id="submit">Save component</button></footer></form>`);
  const form = $("#editor"), files = (p.files || []).map((f,i) => ({
    name:f.name, index:i, url:isPhoto(f) ? fileUrl(p,i,"thumb") : ""
  }));
  if (!p.id && !p.art) {
    form.querySelector(".content").insertAdjacentHTML("afterbegin",
      `<details class="templates"><summary>Start from a template</summary>${examples.map((item,i) =>
        `<button type="button" class="at-btn at-btn-sm" data-example="${i}">${esc(item.name)}</button>`).join("")}</details>`);
    $(".templates").onclick = e => {
      if (e.target.dataset.example === undefined) return;
      const sample = examples[Number(e.target.dataset.example)];
      for (const key of ["name", "category", "subcategory"]) form.elements[key].value = sample[key];
      $(".templates").open = false;
      form.elements.name.focus();
    };
  }
  let cover = files.find(f => f.url);
  function showFiles() {
    $("#attachments").innerHTML = files.map((f,i) => `<div class="attachment">
      ${f.url ? `<img src="${f.url}" alt="">` : "<b>PDF</b>"}<span class="truncate">${esc(f.name)}</span>
      ${f.url ? `<button type="button" class="at-btn at-btn-sm" data-cover="${i}" ${f === cover ? "disabled" : ""}>${f === cover ? "Cover" : "Set cover"}</button>` : ""}
      <button type="button" class="at-btn icon" data-remove="${i}" aria-label="Remove file">${icon("x")}</button></div>`).join("");
  }
  showFiles();
  $("#attachments").onclick = e => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-cover")) cover = files[button.dataset.cover];
    else files.splice(Number(button.dataset.remove),1);
    if (!files.includes(cover)) cover = files.find(f => f.url);
    showFiles();
  };
  function add(incoming) {
    for (const file of incoming) {
      if (file.size > 25*1024*1024 || !/\.(png|jpe?g|webp|pdf)$/i.test(file.name)) {
        notice("Use JPG, PNG, WebP or PDF files up to 25 MB each.");
        continue;
      }
      const url = /\.pdf$/i.test(file.name) ? "" : URL.createObjectURL(file);
      if (url) previews.push(url);
      files.push({name:file.name, file, url});
    }
    cover ||= files.find(f => f.url);
    showFiles();
  }
  $("#browse").onclick = () => $("#upload").click();
  $("#upload").onchange = e => { add(e.target.files); e.target.value = ""; };
  form.ondragover = e => { e.preventDefault(); $("#drop").classList.add("drag"); };
  form.ondragleave = () => $("#drop").classList.remove("drag");
  form.ondrop = e => { e.preventDefault(); form.ondragleave(); add(e.dataTransfer.files); };
  modal.onpaste = e => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } };
  $("#cancel").onclick = () => p.id ? showPart(p) : modal.close();
  form.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      const data = Object.fromEntries(new FormData(form));
      data.favorite = form.elements.favorite.checked;
      data.quantity = Number(data.quantity);
      data.minimum = Number(data.minimum);
      const kept = files.filter(f => !f.file).map(f => f.index);
      const uploads = files.filter(f => f.file).map(f => f.file);
      const result = await save({...data, id:p.id, revision:p.revision}, kept, uploads, cover ? files.indexOf(cover) : null);
      modal.close();
      if (p.id) render(); else reset();
      notice(`${code(result)} · ${result.name} saved.`);
    }, $("#submit"));
  };
  form.elements.name.focus();
}
async function backups() {
  const data = await request("/api/backups");
  dialog("Backups", `<div class="content">
    <span class="at-eyebrow">Data folder</span><p class="path">${esc(data.path)}</p>
    <p>Save a ZIP with your inventory, stock history, original photos and PDFs in the backups folder. Download a copy to another drive for safekeeping.</p>
    <button class="at-btn at-btn-primary" id="create">Create backup</button>
    <div class="links">${data.files.map(name => `<a download href="/backups/${encodeURIComponent(name)}">${esc(name)}</a>`).join("")}</div>
    <hr><h3>Restore from a ZIP</h3>
    <p>Restore replaces the whole library. A safety copy is saved first. Use a PartShelf backup up to 2 GB.</p>
    <form id="restore"><input type="file" required name="backup" accept=".zip">
    <button class="at-btn" type="submit">Restore library</button></form></div>`);
  $("#create").onclick = e => run(async () => {
    await request("/api/backups","POST");
    await backups();
    notice("Backup saved. Select the file name to download a copy.");
  }, e.currentTarget);
  $("#restore").onsubmit = e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!confirm("Replace all current components and attachments with this backup?")) return;
    run(async () => {
      const result = await request("/api/restore","POST",new FormData(form));
      modal.close();
      await load();
      reset();
      notice("Restored. Previous library saved in " + result.safety);
    }, form.querySelector("button"));
  };
}
function toggleMenu(open) {
  $("#menu").setAttribute("aria-expanded",open);
  $("#sidebar").classList.toggle("visible",open);
  $("#shade").hidden = !open;
}
function theme(mode) {
  document.documentElement.dataset.theme = localStorage.theme = mode;
  $("#theme").innerHTML = mode === "dark" ? icon("sun") + "Light mode" : icon("moon") + "Dark mode";
}
document.querySelectorAll("[data-icon]").forEach(el => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));
theme(localStorage.theme || "light");
$("#theme").onclick = () => theme(localStorage.theme === "dark" ? "light" : "dark");
$("#menu").onclick = () => toggleMenu(true);
$("#shade").onclick = () => toggleMenu(false);
$("#backup").onclick = () => { toggleMenu(false); run(backups); };
$("#new").onclick = () => editor({category});
$("#filter").onclick = () => { $("#filters").hidden = !$("#filters").hidden; };
$("#clear").onclick = reset;
$("#query").oninput = render;
for (const id of ["location","stock","sort"]) $("#" + id).onchange = render;
for (const mode of ["grid","list"]) $("#" + mode).onclick = () => { view = localStorage.view = mode; render(); };
$("nav").onclick = e => {
  const button = e.target.closest("button");
  if (!button) return;
  section = Number(button.dataset.section || 0);
  category = button.dataset.category || "";
  toggleMenu(false);
  render();
};
$("#zoom button").onclick = () => $("#zoom").close();
modal.addEventListener("close", () => {
  modal.onpaste = null;
  previews.forEach(url => URL.revokeObjectURL(url));
  previews = [];
  modal.replaceChildren();
});
document.addEventListener("keydown", e => {
  if (modal.open) return;
  if (e.key === "Escape") toggleMenu(false);
  if (e.key === "/" && e.target !== $("#query")) {
    e.preventDefault();
    $("#query").focus();
  }
});
document.addEventListener("click", e => {
  const button = e.target.closest("button");
  if (button?.hasAttribute("data-reset")) return reset();
  if (button?.dataset.template) return editor(examples.find(p => p.art === button.dataset.template));
  const row = e.target.closest("[data-id]");
  if (!row) return;
  const p = parts.find(p => p.id === Number(row.dataset.id));
  if (!p) return;
  if (button?.dataset.image !== undefined) {
    $("#zoom img").src = fileUrl(p,Number(button.dataset.image));
    return $("#zoom").showModal();
  }
  if (button?.hasAttribute("data-change") || button?.hasAttribute("data-star")) {
    return run(async () => {
      const change = button.dataset.change;
      const updated = change ? {...p,quantity:p.quantity+Number(change)} : {...p,favorite:!p.favorite};
      const result = await save(updated, p.files.map((_,i) => i));
      render();
      if (modal.open && !$("#editor")) showPart(result);
    }, button);
  }
  if (!modal.open) showPart(p);
});
run(load);
