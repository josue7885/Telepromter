(() => {
  "use strict";
  const KEY = "livevoz_v15_event_program";
  const UID = () => "ev-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const templates = {
    misa: [
      ["Entrada", 8], ["Acto penitencial", 5], ["Gloria", 5], ["Primera lectura", 6],
      ["Salmo", 4], ["Segunda lectura", 6], ["Aleluya", 4], ["Evangelio", 12],
      ["Homilía", 20], ["Ofertorio", 8], ["Consagración", 10], ["Comunión", 12],
      ["Acción de gracias", 5], ["Envío", 5]
    ],
    servicio: [
      ["Bienvenida", 5], ["Alabanza", 15], ["Oración", 8], ["Palabra", 35],
      ["Respuesta", 8], ["Anuncios", 5], ["Cierre", 7]
    ],
    concierto: [
      ["Apertura", 5], ["Presentación", 3], ["Primer bloque", 25], ["Intermedio", 10],
      ["Segundo bloque", 30], ["Cierre", 8]
    ],
    boda: [
      ["Entrada de la novia", 8], ["Presentación", 5], ["Ceremonia", 35],
      ["Unidad", 8], ["Salida", 7], ["Recepción", 5]
    ]
  };

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { return {}; }
  }
  function save(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
  }
  function concertKey() {
    return String(window.currentConcertId || "sin-concierto");
  }
  function state() {
    const all = load();
    const key = concertKey();
    if (!all[key]) all[key] = { name: "", start: "18:00", entries: [] };
    return { all, key, data: all[key] };
  }
  function minutes(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.min(480, n)) : 0;
  }
  function clock(start, offset) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(start || ""));
    const base = match ? (Number(match[1]) * 60 + Number(match[2])) : 18 * 60;
    const total = (base + offset + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
  }
  function fmt(total) {
    const n = Math.round(total);
    return n >= 60 ? Math.floor(n / 60) + " h " + String(n % 60).padStart(2, "0") + " min" : n + " min";
  }

  function css() {
    if (document.getElementById("lv15-event-style")) return;
    const style = document.createElement("style");
    style.id = "lv15-event-style";
    style.textContent = `
#lv15-event{position:fixed;inset:0;z-index:100095;display:none;background:#07090df7;color:#fff;font-family:Inter,system-ui;padding:18px;overflow:auto}
#lv15-event.show{display:block}
.lv15-event-shell{max-width:1120px;margin:auto}
.lv15-event-head{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px}
.lv15-event-head h2{margin:0;font-size:20px}.lv15-event-grid{display:grid;grid-template-columns:280px 1fr;gap:12px}
.lv15-event-card{background:#11151c;border:1px solid #293241;border-radius:12px;padding:12px}
.lv15-event-card h3{margin:0 0 10px;font-size:14px}
.lv15-event-field{display:grid;gap:5px;margin:8px 0}.lv15-event-field label{font-size:10px;color:#9aa5b6;text-transform:uppercase}
.lv15-event input,.lv15-event select,.lv15-event textarea{width:100%;box-sizing:border-box;background:#090c11;color:#fff;border:1px solid #30394a;border-radius:8px;padding:8px}
.lv15-event textarea{min-height:54px;resize:vertical}.lv15-event button{background:#18202b;color:#fff;border:1px solid #354156;border-radius:8px;padding:7px 9px;font-weight:750;cursor:pointer}
.lv15-event button.primary{background:#155eef}.lv15-event-row{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.lv15-event-list{display:grid;gap:7px}.lv15-event-item{display:grid;grid-template-columns:62px 1fr 110px auto;gap:8px;align-items:center;padding:8px;border:1px solid #293241;border-radius:9px;background:#0a0d12}
.lv15-event-item.done{opacity:.55}.lv15-event-time{color:#a9c2ef;font-weight:850}.lv15-event-title b{display:block}.lv15-event-title small{color:#8e99aa}.lv15-event-actions{display:flex;gap:4px}.lv15-event-actions button{padding:5px 7px}
.lv15-event-total{color:#aab5c5;font-size:12px}.lv15-event-empty{color:#8e99aa;padding:16px;text-align:center;border:1px dashed #30394a;border-radius:9px}
@media(max-width:760px){#lv15-event{padding:8px}.lv15-event-grid{grid-template-columns:1fr}.lv15-event-item{grid-template-columns:54px 1fr}.lv15-event-actions{grid-column:1/-1}.lv15-event-head{align-items:flex-start}}
@media print{body>*:not(#lv15-event){display:none!important}#lv15-event{position:absolute;display:block!important;background:#fff!important;color:#111!important;padding:20px!important}#lv15-event button,.lv15-event-actions,.lv15-event-card:last-child{display:none!important}.lv15-event-grid{display:block}.lv15-event-card{background:#fff!important;border:1px solid #bbb!important}.lv15-event-item{background:#fff!important;border-color:#bbb!important}.lv15-event-time,.lv15-event-title small{color:#333!important}}
`;
    document.head.appendChild(style);
  }

  function songOptions(selectedId) {
    return '<option value="">Sin canción vinculada</option>' + (window.playlist || []).slice().sort((a, b) => String(a.title).localeCompare(String(b.title), "es")).map(s =>
      '<option value="' + esc(s.id) + '" ' + (String(s.id) === String(selectedId) ? "selected" : "") + ">" + esc(s.title) + "</option>"
    ).join("");
  }

  function render() {
    css();
    let modal = document.getElementById("lv15-event");
    if (!modal) {
      modal = document.createElement("section");
      modal.id = "lv15-event";
      document.body.appendChild(modal);
    }
    const s = state();
    const data = s.data;
    let offset = 0;
    const rows = (data.entries || []).map((entry, index) => {
      const time = clock(data.start, offset);
      offset += minutes(entry.duration);
      const song = (window.playlist || []).find(x => String(x.id) === String(entry.songId));
      return `<div class="lv15-event-item ${entry.done ? "done" : ""}" data-id="${esc(entry.id)}">
        <div class="lv15-event-time">${time}<br><small>${minutes(entry.duration)} min</small></div>
        <div class="lv15-event-title"><b>${esc(entry.title || "Momento sin título")}</b><small>${esc(entry.type || "General")}${song ? " · " + esc(song.title) : ""}${entry.notes ? " · " + esc(entry.notes) : ""}</small></div>
        <select data-song="${esc(entry.id)}">${songOptions(entry.songId)}</select>
        <div class="lv15-event-actions">
          <button data-done="${esc(entry.id)}" title="Marcar realizado">${entry.done ? "✓" : "○"}</button>
          <button data-up="${esc(entry.id)}" title="Mover arriba">↑</button>
          <button data-down="${esc(entry.id)}" title="Mover abajo">↓</button>
          <button data-remove="${esc(entry.id)}" title="Eliminar">×</button>
        </div>
      </div>`;
    }).join("") || '<div class="lv15-event-empty">Aún no hay momentos en el esquema.</div>';

    modal.innerHTML = `
      <div class="lv15-event-shell">
        <header class="lv15-event-head">
          <div><h2>Esquema de misa o evento</h2><div class="lv15-event-total" id="lv15-event-total"></div></div>
          <div class="lv15-event-row"><button id="lv15-event-export">Exportar</button><button id="lv15-event-print">Imprimir</button><button id="lv15-event-close">Cerrar</button></div>
        </header>
        <div class="lv15-event-grid">
          <aside class="lv15-event-card">
            <h3>Configuración</h3>
            <div class="lv15-event-field"><label>Nombre del evento</label><input id="lv15-event-name" value="${esc(data.name)}" placeholder="Misa dominical"></div>
            <div class="lv15-event-field"><label>Hora de inicio</label><input id="lv15-event-start" type="time" value="${esc(data.start || "18:00")}"></div>
            <div class="lv15-event-field"><label>Plantilla rápida</label><select id="lv15-event-template"><option value="">Elegir plantilla…</option><option value="misa">Misa completa</option><option value="servicio">Servicio / culto</option><option value="concierto">Concierto</option><option value="boda">Boda</option></select></div>
            <button class="primary" id="lv15-event-apply">Crear desde plantilla</button>
          </aside>
          <main class="lv15-event-card">
            <h3>Programa</h3>
            <div class="lv15-event-row" style="margin-bottom:8px">
              <input id="lv15-event-title" placeholder="Nuevo momento" style="flex:1;min-width:180px">
              <select id="lv15-event-type" style="width:150px"><option>General</option><option>Canto</option><option>Lectura</option><option>Oración</option><option>Mensaje</option><option>Intermedio</option><option>Anuncio</option></select>
              <input id="lv15-event-duration" type="number" min="0" max="480" value="5" style="width:95px" title="Duración en minutos">
              <button class="primary" id="lv15-event-add">+ Agregar</button>
            </div>
            <div class="lv15-event-list" id="lv15-event-list">${rows}</div>
          </main>
        </div>
      </div>`;

    const persist = () => {
      s.all[s.key] = data;
      save(s.all);
    };
    const total = (data.entries || []).reduce((n, entry) => n + minutes(entry.duration), 0);
    modal.querySelector("#lv15-event-total").textContent = (data.entries || []).length + " momentos · " + fmt(total) + " · termina " + clock(data.start, total);

    modal.querySelector("#lv15-event-close").onclick = () => modal.classList.remove("show");
    modal.querySelector("#lv15-event-name").oninput = e => { data.name = e.target.value; persist(); };
    modal.querySelector("#lv15-event-start").onchange = e => { data.start = e.target.value || "18:00"; persist(); render(); };
    modal.querySelector("#lv15-event-apply").onclick = () => {
      const template = modal.querySelector("#lv15-event-template").value;
      if (!template) return;
      if (data.entries.length && !confirm("¿Reemplazar el esquema actual con esta plantilla?")) return;
      data.entries = templates[template].map(([title, duration]) => ({ id: UID(), type: title.match(/lectura|evangelio|salmo/i) ? "Lectura" : title.match(/canto|alabanza|ofertorio|entrada|comunión|cierre/i) ? "Canto" : "General", title, duration, notes: "", songId: "", done: false }));
      persist();
      render();
    };
    modal.querySelector("#lv15-event-add").onclick = () => {
      const title = modal.querySelector("#lv15-event-title").value.trim();
      if (!title) return;
      data.entries.push({ id: UID(), type: modal.querySelector("#lv15-event-type").value, title, duration: minutes(modal.querySelector("#lv15-event-duration").value), notes: "", songId: "", done: false });
      persist();
      modal.querySelector("#lv15-event-title").value = "";
      render();
    };
    modal.querySelectorAll("[data-remove]").forEach(button => button.onclick = () => {
      data.entries = data.entries.filter(x => x.id !== button.dataset.remove);
      persist();
      render();
    });
    modal.querySelectorAll("[data-done]").forEach(button => button.onclick = () => {
      const entry = data.entries.find(x => x.id === button.dataset.done);
      if (entry) entry.done = !entry.done;
      persist();
      render();
    });
    modal.querySelectorAll("[data-song]").forEach(select => select.onchange = () => {
      const entry = data.entries.find(x => x.id === select.dataset.song);
      if (entry) entry.songId = select.value;
      persist();
      render();
    });
    modal.querySelectorAll("[data-up]").forEach(button => button.onclick = () => {
      const i = data.entries.findIndex(x => x.id === button.dataset.up);
      if (i > 0) [data.entries[i - 1], data.entries[i]] = [data.entries[i], data.entries[i - 1]];
      persist();
      render();
    });
    modal.querySelectorAll("[data-down]").forEach(button => button.onclick = () => {
      const i = data.entries.findIndex(x => x.id === button.dataset.down);
      if (i >= 0 && i < data.entries.length - 1) [data.entries[i + 1], data.entries[i]] = [data.entries[i], data.entries[i + 1]];
      persist();
      render();
    });
    modal.querySelector("#lv15-event-export").onclick = () => {
      const blob = new Blob([JSON.stringify({ app: "LiveVoz", type: "event-program", exportedAt: new Date().toISOString(), concertId: s.key, ...data }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "livevoz-esquema-" + new Date().toISOString().slice(0, 10) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    modal.querySelector("#lv15-event-print").onclick = () => window.print();
  }

  function installButton() {
    const actions = document.querySelector(".toolbar-actions");
    if (!actions || document.getElementById("lv15-event-btn")) return;
    const button = document.createElement("button");
    button.id = "lv15-event-btn";
    button.className = "small-btn";
    button.textContent = "▤ Esquema";
    button.onclick = open;
    actions.appendChild(button);
  }
  function open() {
    render();
    document.getElementById("lv15-event").classList.add("show");
  }
  window.LiveVoz15Event = { open, render };
  window.addEventListener("keydown", e => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "e") {
      e.preventDefault();
      open();
    }
  });
  function boot() { installButton(); setInterval(installButton, 1500); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true }); else setTimeout(boot, 0);
  console.info("LiveVoz V15 Event Program activo");
})();
