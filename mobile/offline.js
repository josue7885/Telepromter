(() => {
  "use strict";
  const KEY = "livevoz_v15_mobile_offline";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => "mobile-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  const noteIndex = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };
  const scale = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const templates = {
    misa: [["Entrada", 8], ["Acto penitencial", 5], ["Gloria", 5], ["Primera lectura", 6], ["Salmo", 4], ["Segunda lectura", 6], ["Aleluya", 4], ["Evangelio", 12], ["Homilía", 20], ["Ofertorio", 8], ["Consagración", 10], ["Comunión", 12], ["Acción de gracias", 5], ["Envío", 5]],
    servicio: [["Bienvenida", 5], ["Alabanza", 15], ["Oración", 8], ["Palabra", 35], ["Respuesta", 8], ["Anuncios", 5], ["Cierre", 7]],
    concierto: [["Apertura", 5], ["Presentación", 3], ["Primer bloque", 25], ["Intermedio", 10], ["Segundo bloque", 30], ["Cierre", 8]],
    boda: [["Entrada de la novia", 8], ["Presentación", 5], ["Ceremonia", 35], ["Unidad", 8], ["Salida", 7], ["Recepción", 5]]
  };
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch (_) { return {}; }
  }
  let data = load();
  let songIndex = 0, lineIndex = 0, transpose = 0;
  const roleKey = "livevoz_v15_mobile_view";
  if (!Array.isArray(data.playlist)) data.playlist = [];
  if (!Array.isArray(data.concerts)) data.concerts = [];
  if (!data.rehearsal || typeof data.rehearsal !== "object") data.rehearsal = {};
  if (!Array.isArray(data.program)) data.program = [];
  $("offlineView").value = localStorage.getItem(roleKey) || "musician";

  function save() {
    const programConcert = data.concerts.find(item => String(item.id) === String(data.programConcertId));
    if (programConcert) programConcert.program = data.program;
    localStorage.setItem(KEY, JSON.stringify(data));
    const status = $("offlineStatus");
    if (status) status.textContent = `${data.playlist.length} canciones guardadas · sin servidor`;
  }
  function confirmAction(button, label, action) {
    if (button.dataset.confirmReady === "1") {
      button.dataset.confirmReady = "";
      button.textContent = button.dataset.originalText || button.textContent;
      action();
      return;
    }
    button.dataset.originalText = button.textContent;
    button.dataset.confirmReady = "1";
    button.textContent = label;
    setTimeout(() => {
      if (button.dataset.confirmReady === "1") {
        button.dataset.confirmReady = "";
        button.textContent = button.dataset.originalText;
      }
    }, 4000);
  }
  function songs() { return data.playlist; }
  function currentSong() { return songs()[songIndex] || null; }
  function lyricLines(song) { return Array.isArray(song?.lyrics) ? song.lyrics : String(song?.lyrics || "").split(/\r?\n/); }
  function chordLines(song) { return Array.isArray(song?.chords) ? song.chords : String(song?.chords || "").split(/\r?\n/); }
  function showChords() { return $("offlineView").value !== "singer"; }
  function transposeChord(text) {
    if (!text || !transpose) return text || "";
    return String(text).replace(/\b([A-G](?:#|b)?)(m|maj|min|dim|aug|sus|add)?(\d{0,2})?(\/([A-G](?:#|b)?))?/g, (match, root, quality, number, slash, bass) => {
      const rootIndex = noteIndex[root];
      if (rootIndex === undefined) return match;
      const shifted = scale[(rootIndex + transpose + 12) % 12] + (quality || "") + (number || "");
      if (!bass) return shifted;
      const bassIndex = noteIndex[bass];
      return shifted + "/" + (bassIndex === undefined ? bass : scale[(bassIndex + transpose + 12) % 12]);
    });
  }
  function currentConcert() {
    const id = $("offlineConcert").value || data.activeConcertId;
    return data.concerts.find(item => String(item.id) === String(id)) || data.concerts[0] || null;
  }
  function setActiveSong(id) {
    const index = songs().findIndex(item => String(item.id) === String(id));
    if (index < 0) return;
    songIndex = index;
    lineIndex = 0;
    renderAll();
  }
  function open() {
    $("setup").classList.add("hidden");
    $("stage").classList.add("hidden");
    $("offline").classList.remove("hidden");
    renderAll();
  }
  function close() {
    $("offline").classList.add("hidden");
    $("setup").classList.remove("hidden");
  }
  function setTab(tab) {
    ["library", "setlist", "program", "rehearse"].forEach(name => {
      $(`offline${name[0].toUpperCase()}${name.slice(1)}`).classList.toggle("hidden", name !== tab);
    });
    document.querySelectorAll("[data-offline-tab]").forEach(button => button.classList.toggle("primary", button.dataset.offlineTab === tab));
    renderAll();
  }
  function renderSongLines(container, song, activeLine, interactive) {
    const lyrics = lyricLines(song), chords = chordLines(song);
    const fragment = document.createDocumentFragment();
    lyrics.forEach((text, index) => {
      const row = document.createElement("article");
      row.className = (container.id === "offlinePresenterLines" ? "offline-present-row" : "sheet-row") + (index === activeLine ? " current" : "");
      row.setAttribute("aria-current", index === activeLine ? "true" : "false");
      row.innerHTML = `<span class="number">${String(index + 1).padStart(2, "0")}</span><div>${showChords() ? `<div class="offline-present-chord">${esc(transposeChord(chords[index] || ""))}</div>` : ""}<div class="offline-present-lyric">${esc(text || "")}</div></div>`;
      if (interactive) row.onclick = () => { lineIndex = index; renderCurrent(); renderPresenter(); };
      fragment.appendChild(row);
    });
    container.replaceChildren(fragment);
  }
  function renderCurrent() {
    const song = currentSong();
    if (!song) {
      $("offlineSongTitle").textContent = "Selecciona o agrega una canción";
      $("offlineLyric").textContent = "Importa un respaldo o crea una canción para comenzar.";
      $("offlineChord").textContent = "";
      $("offlineKey").textContent = "—";
      $("offlineBpm").textContent = "—";
      $("offlineLine").textContent = "—";
      $("offlineSheetLines").replaceChildren();
      return;
    }
    const lyrics = lyricLines(song), chords = chordLines(song);
    lineIndex = Math.max(0, Math.min(lineIndex, Math.max(0, lyrics.length - 1)));
    $("offlineSongMeta").textContent = `${song.category || "Biblioteca"} · ${songIndex + 1}/${songs().length}`;
    $("offlineSongTitle").textContent = song.title || "Sin título";
    $("offlineChord").textContent = showChords() ? transposeChord(chords[lineIndex] || "") : "";
    $("offlineChord").classList.toggle("hidden", !showChords() || !chords[lineIndex]);
    $("offlineLyric").textContent = lyrics[lineIndex] || "";
    $("offlineKey").textContent = song.key || "C";
    $("offlineBpm").textContent = song.bpm || "—";
    $("offlineLine").textContent = `${lineIndex + 1}/${lyrics.length}`;
    $("offlineTranspose").textContent = `${transpose > 0 ? "+" : ""}${transpose} st`;
    renderSongLines($("offlineSheetLines"), song, lineIndex, true);
    renderPresenter();
  }
  function renderPresenter() {
    const song = currentSong();
    if (!song) return;
    $("offlinePresenterTitle").textContent = song.title || "Canción";
    $("offlinePresenterMeta").textContent = `${song.key || "C"} · ${song.bpm || "—"} BPM · ${$("offlineView").selectedOptions[0].textContent}`;
    renderSongLines($("offlinePresenterLines"), song, lineIndex, true);
  }
  function renderLibrary() {
    const query = $("offlineSearch").value.trim().toLocaleLowerCase();
    const rows = songs().filter(song => !query || [song.title, song.category, song.key, ...lyricLines(song)].join(" ").toLocaleLowerCase().includes(query));
    $("offlineList").innerHTML = rows.map(song => {
      const index = songs().indexOf(song);
      return `<div class="offline-item ${index === songIndex ? "current" : ""}" data-song-index="${index}"><div><b>${esc(song.title || "Sin título")}</b><small>${esc(song.category || "Personalizada")} · ${esc(song.key || "C")} · ${esc(song.bpm || "—")} BPM</small></div><button class="button" data-pick-song="${esc(song.id)}">Abrir</button></div>`;
    }).join("") || '<div class="offline-item"><small>No hay canciones. Crea una o importa un respaldo.</small></div>';
    $("offlineList").querySelectorAll("[data-pick-song]").forEach(button => button.onclick = event => {
      event.stopPropagation();
      setActiveSong(button.dataset.pickSong);
    });
    $("offlineList").querySelectorAll("[data-song-index]").forEach(row => row.onclick = () => setActiveSong(songs()[Number(row.dataset.songIndex)]?.id));
  }
  function renderSetlist() {
    const selector = $("offlineConcert");
    const prior = data.activeConcertId || selector.value;
    selector.innerHTML = data.concerts.map(item => `<option value="${esc(item.id)}">${esc(item.name || "Setlist")}</option>`).join("");
    if (!data.concerts.length) selector.innerHTML = '<option value="">Crea un setlist</option>';
    if (data.concerts.some(item => String(item.id) === String(prior))) selector.value = String(prior);
    const concert = currentConcert();
    if (!concert) {
      $("offlineSetlistList").innerHTML = '<div class="offline-item"><small>Crea un setlist para organizar canciones.</small></div>';
      $("offlineAddSongSelect").innerHTML = "";
      $("offlineConcertName").value = "";
      return;
    }
    data.activeConcertId = concert.id;
    $("offlineConcertName").value = concert.name || "";
    concert.songIds = Array.isArray(concert.songIds) ? concert.songIds : [];
    const available = songs().filter(song => !concert.songIds.some(id => String(id) === String(song.id)));
    $("offlineAddSongSelect").innerHTML = available.map(song => `<option value="${esc(song.id)}">${esc(song.title || "Sin título")}</option>`).join("") || '<option value="">Todas las canciones ya están agregadas</option>';
    const byId = new Map(songs().map(song => [String(song.id), song]));
    $("offlineSetlistList").innerHTML = concert.songIds.map((id, index) => {
      const song = byId.get(String(id));
      if (!song) return "";
      return `<div class="offline-item"><div><b>${index + 1}. ${esc(song.title)}</b><small>${esc(song.key || "C")} · ${esc(song.bpm || "—")} BPM</small></div><div class="offline-toolbar"><button class="button" data-open-set="${esc(id)}">Abrir</button><button class="button" data-up-set="${index}" ${index === 0 ? "disabled" : ""}>↑</button><button class="button" data-down-set="${index}" ${index === concert.songIds.length - 1 ? "disabled" : ""}>↓</button><button class="button" data-remove-set="${index}">×</button></div></div>`;
    }).join("") || '<div class="offline-item"><small>Setlist vacío.</small></div>';
    $("offlineSetlistList").querySelectorAll("[data-open-set]").forEach(button => button.onclick = () => setActiveSong(button.dataset.openSet));
    $("offlineSetlistList").querySelectorAll("[data-up-set]").forEach(button => button.onclick = () => moveSetSong(Number(button.dataset.upSet), -1));
    $("offlineSetlistList").querySelectorAll("[data-down-set]").forEach(button => button.onclick = () => moveSetSong(Number(button.dataset.downSet), 1));
    $("offlineSetlistList").querySelectorAll("[data-remove-set]").forEach(button => button.onclick = () => {
      concert.songIds.splice(Number(button.dataset.removeSet), 1); save(); renderSetlist();
    });
    save();
  }
  function moveSetSong(index, delta) {
    const concert = currentConcert(), target = index + delta;
    if (!concert || target < 0 || target >= concert.songIds.length) return;
    [concert.songIds[index], concert.songIds[target]] = [concert.songIds[target], concert.songIds[index]];
    save(); renderSetlist();
  }
  function clock(start, offset) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(start || "18:00");
    const base = match ? Number(match[1]) * 60 + Number(match[2]) : 1080;
    const total = (base + offset + 1440) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }
  function ensureProgram() {
    const concert = currentConcert();
    if (concert) {
      if (!Array.isArray(concert.program)) concert.program = data.programConcertId ? [] : data.program;
      data.program = concert.program;
      data.programConcertId = concert.id;
      $("offlineProgramName").value = concert.eventName || concert.name || "";
      $("offlineProgramStart").value = concert.startTime || "18:00";
    } else {
      $("offlineProgramName").value = data.eventName || "";
      $("offlineProgramStart").value = data.startTime || "18:00";
    }
  }
  function renderProgram() {
    ensureProgram();
    const start = $("offlineProgramStart").value || "18:00";
    let offset = 0;
    $("offlineProgramList").innerHTML = data.program.map((item, index) => {
      const time = clock(start, offset);
      offset += Math.max(0, Number(item.duration) || 0);
      return `<div class="offline-program-row ${item.done ? "offline-item current" : ""}">
        <strong>${time}</strong>
        <div><input data-program-title="${index}" value="${esc(item.title)}" aria-label="Nombre del momento"><select data-program-song="${index}" aria-label="Canción vinculada">${songOptions(item.songId)}</select><input data-program-notes="${index}" value="${esc(item.notes || "")}" placeholder="Nota / indicación"></div>
        <input data-program-duration="${index}" type="number" min="0" max="480" value="${Number(item.duration) || 0}" aria-label="Duración en minutos">
        <div class="offline-toolbar"><button class="button" data-done-program="${index}" title="Marcar realizado">${item.done ? "✓" : "○"}</button><button class="button" data-up-program="${index}" ${index === 0 ? "disabled" : ""}>↑</button><button class="button" data-down-program="${index}" ${index === data.program.length - 1 ? "disabled" : ""}>↓</button><button class="button" data-remove-program="${index}">×</button></div>
      </div>`;
    }).join("") || '<div class="offline-item"><small>Sin momentos. Crea una plantilla o agrega un momento.</small></div>';
    $("offlineProgramList").querySelectorAll("[data-program-title]").forEach(input => input.onchange = () => { data.program[Number(input.dataset.programTitle)].title = input.value.trim() || "Momento"; save(); renderProgramPresenter(); });
    $("offlineProgramList").querySelectorAll("[data-program-duration]").forEach(input => input.onchange = () => { data.program[Number(input.dataset.programDuration)].duration = Math.max(0, Math.min(480, Number(input.value) || 0)); save(); renderProgram(); });
    $("offlineProgramList").querySelectorAll("[data-program-song]").forEach(select => select.onchange = () => { data.program[Number(select.dataset.programSong)].songId = select.value; save(); renderProgramPresenter(); });
    $("offlineProgramList").querySelectorAll("[data-program-notes]").forEach(input => input.onchange = () => { data.program[Number(input.dataset.programNotes)].notes = input.value; save(); renderProgramPresenter(); });
    $("offlineProgramList").querySelectorAll("[data-remove-program]").forEach(button => button.onclick = () => { data.program.splice(Number(button.dataset.removeProgram), 1); save(); renderProgram(); });
    $("offlineProgramList").querySelectorAll("[data-up-program]").forEach(button => button.onclick = () => moveProgram(Number(button.dataset.upProgram), -1));
    $("offlineProgramList").querySelectorAll("[data-down-program]").forEach(button => button.onclick = () => moveProgram(Number(button.dataset.downProgram), 1));
    $("offlineProgramList").querySelectorAll("[data-done-program]").forEach(button => button.onclick = () => { const item = data.program[Number(button.dataset.doneProgram)]; item.done = !item.done; save(); renderProgram(); });
    renderProgramPresenter();
  }
  function songOptions(selectedId) {
    return '<option value="">Sin canción vinculada</option>' + songs().map(song => `<option value="${esc(song.id)}" ${String(song.id) === String(selectedId) ? "selected" : ""}>${esc(song.title)}</option>`).join("");
  }
  function moveProgram(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= data.program.length) return;
    [data.program[index], data.program[target]] = [data.program[target], data.program[index]];
    save(); renderProgram();
  }
  function renderProgramPresenter() {
    const start = $("offlineProgramStart").value || "18:00";
    $("offlineProgramPresenterTitle").textContent = $("offlineProgramName").value || "Esquema del evento";
    const duration = data.program.reduce((total, item) => total + Math.max(0, Number(item.duration) || 0), 0);
    $("offlineProgramPresenterMeta").textContent = `${data.program.length} momentos · ${duration} min · termina ${clock(start, duration)}`;
    let offset = 0;
    $("offlineProgramPresenterList").innerHTML = data.program.map(item => {
      const time = clock(start, offset);
      offset += Math.max(0, Number(item.duration) || 0);
      const song = songs().find(entry => String(entry.id) === String(item.songId));
      return `<article class="offline-event-row"><strong class="offline-event-time">${time}</strong><div><b>${esc(item.title)}</b><div>${esc(item.duration || 0)} min${song ? " · " + esc(song.title) : ""}${item.done ? " · Realizado" : ""}</div>${item.notes ? `<small>${esc(item.notes)}</small>` : ""}</div></article>`;
    }).join("") || "<p>Aún no hay momentos.</p>";
  }
  function renderRehearse() {
    $("offlineRehearseList").innerHTML = songs().map((song, index) => {
      const state = data.rehearsal[song.id] || {};
      return `<div class="offline-item"><div><b>${esc(song.title)}</b><small>${esc(state.status || "Sin marcar")}</small><input data-rehearse-note="${index}" placeholder="Nota de ensayo" value="${esc(state.note || "")}"></div><select data-rehearse="${index}"><option value="">Sin marcar</option><option value="ready" ${state.status === "ready" ? "selected" : ""}>Lista</option><option value="needs" ${state.status === "needs" ? "selected" : ""}>Ensayar</option><option value="problem" ${state.status === "problem" ? "selected" : ""}>Problema</option></select></div>`;
    }).join("") || '<div class="offline-item"><small>No hay canciones.</small></div>';
    $("offlineRehearseList").querySelectorAll("[data-rehearse]").forEach(select => select.onchange = () => {
      const song = songs()[Number(select.dataset.rehearse)], state = data.rehearsal[song.id] || {};
      data.rehearsal[song.id] = { ...state, status: select.value, at: Date.now() }; save(); renderRehearse();
    });
    $("offlineRehearseList").querySelectorAll("[data-rehearse-note]").forEach(input => input.onchange = () => {
      const song = songs()[Number(input.dataset.rehearseNote)], state = data.rehearsal[song.id] || {};
      data.rehearsal[song.id] = { ...state, note: input.value, at: Date.now() }; save();
    });
  }
  function renderAll() { renderLibrary(); renderSetlist(); renderProgram(); renderRehearse(); renderCurrent(); }
  function openSongEditor(song) {
    const editor = $("offlineSongEditor");
    const existing = !!song;
    editor.innerHTML = `<form class="offline-form" id="offlineSongForm">
      <header class="offline-overlay-head"><strong>${existing ? "Editar canción" : "Nueva canción"}</strong><button type="button" id="offlineSongEditorClose" class="button">Cerrar</button></header>
      <label>Título<input name="title" required maxlength="160" value="${esc(song?.title || "")}"></label>
      <label>Categoría<input name="category" maxlength="80" value="${esc(song?.category || "Personalizada")}"></label>
      <div class="grid"><label>Tono<input name="key" maxlength="8" value="${esc(song?.key || "C")}"></label><label>BPM<input name="bpm" type="number" min="30" max="250" value="${Number(song?.bpm) || 100}"></label></div>
      <label>Letra · una línea por renglón<textarea name="lyrics">${esc(lyricLines(song || {}).join("\n"))}</textarea></label>
      <label>Acordes · mismo número de líneas<textarea name="chords">${esc(chordLines(song || {}).join("\n"))}</textarea></label>
      <label>Señales / notas por línea<textarea name="cues">${esc((Array.isArray(song?.cues) ? song.cues : []).join("\n"))}</textarea></label>
      <div class="offline-toolbar"><button class="button primary" type="submit">Guardar canción</button>${existing ? '<button class="button" type="button" id="offlineDuplicateSong">Duplicar</button>' : ""}</div>
    </form>`;
    editor.classList.add("show");
    $("offlineSongEditorClose").onclick = () => editor.classList.remove("show");
    $("offlineSongForm").onsubmit = event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const title = String(form.get("title") || "").trim();
      if (!title) return;
      const lyrics = String(form.get("lyrics") || "").replace(/\r/g, "").split("\n");
      const chords = String(form.get("chords") || "").replace(/\r/g, "").split("\n");
      const cues = String(form.get("cues") || "").replace(/\r/g, "").split("\n");
      const length = Math.max(lyrics.length, chords.length, cues.length, 1);
      while (lyrics.length < length) lyrics.push("");
      while (chords.length < length) chords.push("");
      while (cues.length < length) cues.push("GENERAL");
      const result = {
        ...(song || {}), id: song?.id || uid(), title,
        category: String(form.get("category") || "").trim() || "Personalizada",
        key: String(form.get("key") || "").trim() || "C",
        bpm: Math.max(30, Math.min(250, Number(form.get("bpm")) || 100)),
        lyrics, chords, cues, updatedAt: new Date().toISOString()
      };
      if (song) Object.assign(song, result);
      else { data.playlist.push(result); songIndex = data.playlist.length - 1; }
      save(); editor.classList.remove("show"); renderAll();
    };
    $("offlineDuplicateSong")?.addEventListener("click", () => {
      if (!song) return;
      const copy = JSON.parse(JSON.stringify(song));
      copy.id = uid(); copy.title = `${song.title} (copia)`;
      data.playlist.push(copy); songIndex = data.playlist.length - 1;
      save(); editor.classList.remove("show"); renderAll();
    });
  }
  function openSongPresenter() {
    if (!currentSong()) return;
    renderPresenter();
    $("offlinePresenter").classList.add("show");
    $("offlinePresenter").scrollTop = 0;
    $("offlinePresenterLines").scrollTop = 0;
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  function openProgramPresenter() {
    renderProgramPresenter();
    $("offlineProgramPresenter").classList.add("show");
    $("offlineProgramPresenter").scrollTop = 0;
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  async function importBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      const playlist = Array.isArray(imported) ? imported : imported.playlist || imported.songs;
      if (!Array.isArray(playlist)) throw new Error("El archivo no contiene una biblioteca.");
      data = {
        ...data, ...imported, playlist,
        concerts: Array.isArray(imported.concerts) ? imported.concerts : data.concerts,
        rehearsal: imported.rehearsal && typeof imported.rehearsal === "object" ? imported.rehearsal : data.rehearsal,
        program: Array.isArray(imported.program) ? imported.program : data.program
      };
      songIndex = 0; lineIndex = 0;
      save(); renderAll();
    } catch (error) {
      $("offlineStatus").textContent = error.message || "No se pudo importar el respaldo.";
    } finally { event.target.value = ""; }
  }
  function exportBackup() {
    const payload = { app: "LiveVoz", version: "15.0", exportedAt: new Date().toISOString(), ...data };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `livevoz-mobile-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("offlineOpen").addEventListener("click", open);
  $("offlineClose").addEventListener("click", close);
  $("offlineImport").addEventListener("change", importBackup);
  $("offlineExport").addEventListener("click", exportBackup);
  $("offlineFullscreen").addEventListener("click", () => document.documentElement.requestFullscreen?.().catch(() => {}));
  $("offlineSearch").addEventListener("input", renderLibrary);
  $("offlineView").addEventListener("change", () => { localStorage.setItem(roleKey, $("offlineView").value); renderCurrent(); });
  document.querySelectorAll("[data-offline-tab]").forEach(button => button.onclick = () => setTab(button.dataset.offlineTab));
  $("offlinePrev").addEventListener("click", () => { lineIndex = Math.max(0, lineIndex - 1); renderCurrent(); });
  $("offlineNext").addEventListener("click", () => { if (!currentSong()) return; lineIndex = Math.min(lyricLines(currentSong()).length - 1, lineIndex + 1); renderCurrent(); });
  $("offlinePrevSong").addEventListener("click", () => { if (!songs().length) return; songIndex = (songIndex - 1 + songs().length) % songs().length; lineIndex = 0; renderAll(); });
  $("offlineNextSong").addEventListener("click", () => { if (!songs().length) return; songIndex = (songIndex + 1) % songs().length; lineIndex = 0; renderAll(); });
  function findSongCue(marker) {
    const song = currentSong();
    if (!song) return;
    const cues = Array.isArray(song.cues) ? song.cues : [];
    const lines = lyricLines(song);
    const index = cues.findIndex(value => String(value).toUpperCase().includes(marker));
    const lyricIndex = index >= 0 ? index : lines.findIndex(value => String(value).toUpperCase().includes(marker));
    if (lyricIndex >= 0) { lineIndex = lyricIndex; renderCurrent(); }
  }
  $("offlineChorus").addEventListener("click", () => findSongCue("CORO"));
  $("offlineFinal").addEventListener("click", () => findSongCue("FINAL"));
  $("offlineTransposeDown").addEventListener("click", () => { transpose = Math.max(-12, transpose - 1); renderCurrent(); });
  $("offlineTransposeUp").addEventListener("click", () => { transpose = Math.min(12, transpose + 1); renderCurrent(); });
  $("offlineNewSong").addEventListener("click", () => openSongEditor(null));
  $("offlineEditSong").addEventListener("click", () => { if (currentSong()) openSongEditor(currentSong()); });
  $("offlineDeleteSong").addEventListener("click", event => confirmAction(event.currentTarget, "Toca otra vez para eliminar", () => {
    const song = currentSong();
    if (!song) return;
    data.playlist.splice(songIndex, 1);
    data.concerts.forEach(concert => { concert.songIds = (concert.songIds || []).filter(id => String(id) !== String(song.id)); });
    delete data.rehearsal[song.id];
    songIndex = Math.max(0, songIndex - 1); lineIndex = 0; save(); renderAll();
  }));
  $("offlineShowSong").addEventListener("click", openSongPresenter);
  $("offlinePresenterClose").addEventListener("click", () => { $("offlinePresenter").classList.remove("show"); document.exitFullscreen?.().catch(() => {}); });
  $("offlinePresenterFull").addEventListener("click", () => document.documentElement.requestFullscreen?.().catch(() => {}));
  $("offlinePresenterPrev").addEventListener("click", () => { lineIndex = Math.max(0, lineIndex - 1); renderCurrent(); });
  $("offlinePresenterNext").addEventListener("click", () => { if (!currentSong()) return; lineIndex = Math.min(lyricLines(currentSong()).length - 1, lineIndex + 1); renderCurrent(); });
  $("offlineConcert").addEventListener("change", () => { data.activeConcertId = $("offlineConcert").value; save(); renderSetlist(); renderProgram(); });
  $("offlineNewConcert").addEventListener("click", () => {
    const name = $("offlineConcertName").value.trim();
    if (!name) { $("offlineConcertName").focus(); return; }
    const concert = { id: uid(), name: name.slice(0, 100), songIds: [], program: [] };
    data.concerts.push(concert); data.activeConcertId = concert.id; save(); renderAll();
  });
  $("offlineDeleteConcert").addEventListener("click", event => confirmAction(event.currentTarget, "Toca otra vez para eliminar", () => {
    const concert = currentConcert();
    if (!concert) return;
    data.concerts = data.concerts.filter(item => item !== concert);
    data.activeConcertId = data.concerts[0]?.id || "";
    save(); renderAll();
  }));
  $("offlineAddSetlist").addEventListener("click", () => {
    const concert = currentConcert(), songId = $("offlineAddSongSelect").value;
    if (!concert || !songId) return;
    concert.songIds = Array.isArray(concert.songIds) ? concert.songIds : [];
    if (!concert.songIds.some(id => String(id) === String(songId))) concert.songIds.push(songId);
    save(); renderSetlist();
  });
  $("offlineProgramName").addEventListener("change", () => {
    const concert = currentConcert();
    if (concert) concert.eventName = $("offlineProgramName").value;
    else data.eventName = $("offlineProgramName").value;
    save(); renderProgramPresenter();
  });
  $("offlineProgramStart").addEventListener("change", () => {
    const concert = currentConcert();
    if (concert) concert.startTime = $("offlineProgramStart").value;
    else data.startTime = $("offlineProgramStart").value;
    save(); renderProgram();
  });
  $("offlineCreateProgram").addEventListener("click", () => {
    const template = $("offlineTemplate").value;
    if (!template) return;
    const create = () => {
      data.program = templates[template].map(([title, duration]) => ({
        id: uid(), title, duration, done: false, songId: "", notes: "",
        type: /lectura|evangelio|salmo/i.test(title) ? "Lectura" : /canto|alabanza|ofertorio|entrada|comunión|cierre/i.test(title) ? "Canto" : "General"
      }));
      save(); renderProgram();
    };
    if (data.program.length) confirmAction($("offlineCreateProgram"), "Toca otra vez para reemplazar", create);
    else create();
  });
  $("offlineAddProgram").addEventListener("click", () => {
    const title = $("offlineNewProgramTitle").value.trim();
    if (!title) { $("offlineNewProgramTitle").focus(); return; }
    data.program.push({ id: uid(), title: title.slice(0, 100), duration: Math.max(0, Math.min(480, Number($("offlineNewProgramDuration").value) || 0)), songId: "", done: false, notes: "" });
    $("offlineNewProgramTitle").value = "";
    save(); renderProgram();
  });
  $("offlineShowProgram").addEventListener("click", openProgramPresenter);
  $("offlineProgramPresenterClose").addEventListener("click", () => { $("offlineProgramPresenter").classList.remove("show"); document.exitFullscreen?.().catch(() => {}); });
  $("offlineProgramPresenterFull").addEventListener("click", () => document.documentElement.requestFullscreen?.().catch(() => {}));
  document.addEventListener("keydown", event => {
    if ($("offline").classList.contains("hidden") || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target?.tagName)) return;
    if (event.key === "ArrowRight") { lineIndex++; renderCurrent(); }
    if (event.key === "ArrowLeft") { lineIndex = Math.max(0, lineIndex - 1); renderCurrent(); }
    if (event.key === "Escape") {
      $("offlinePresenter").classList.remove("show");
      $("offlineProgramPresenter").classList.remove("show");
    }
  });
  if (data.playlist.length) $("offlineStatus").textContent = `${data.playlist.length} canciones guardadas · sin servidor`;
  renderAll();
  console.info("LiveVoz V15 mobile offline activo");
})();
