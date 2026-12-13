(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const keys = {
    server: "livevoz_v15_mobile_server",
    room: "livevoz_stage_session_room",
    token: "livevoz_ws_room_token",
    name: "livevoz_mobile_name",
    instrument: "livevoz_mobile_instrument",
    transpose: "livevoz_mobile_transpose"
  };
  const profiles = {
    singer: { role: "singer", transpose: 0 },
    guitar: { role: "musician", transpose: 0 },
    bass: { role: "musician", transpose: 0 },
    bajo_quinto: { role: "musician", transpose: 0 },
    keyboard: { role: "musician", transpose: 0 },
    accordion: { role: "musician", transpose: 0 },
    trumpet_bb: { role: "musician", transpose: 2 },
    tenor_sax_bb: { role: "musician", transpose: 2 },
    alto_sax_eb: { role: "musician", transpose: 9 },
    baritone_sax_eb: { role: "musician", transpose: 9 },
    trombone: { role: "musician", transpose: 0 },
    drums: { role: "musician", transpose: 0 },
    percussion: { role: "musician", transpose: 0 },
    hybrid: { role: "hybrid", transpose: 0 }
  };
  const scaleSharp = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const scaleFlat = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const noteIndex = {C:0,"B#":0,"C#":1,Db:1,D:2,"D#":3,Eb:3,E:4,Fb:4,"E#":5,F:5,"F#":6,Gb:6,G:7,"G#":8,Ab:8,A:9,"A#":10,Bb:10,B:11,Cb:11};
  let socket = null;
  let sequence = 0;
  let latestState = null;
  let manualClose = false;
  let reconnectTimer = null;
  let hostLibrary = [];
  let hostOrder = [];
  let hostSongIndex = 0;
  let hostLineIndex = 0;
  let stateRevision = 0;

  const createId = () => window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  const deviceId = localStorage.getItem("livevoz_mobile_device") || `mobile-${createId()}`;
  localStorage.setItem("livevoz_mobile_device", deviceId);

  for (const field of ["server", "room", "pin", "name", "instrument", "transpose"]) {
    const key = keys[field];
    const value = localStorage.getItem(key);
    if (value !== null) $(field).value = value;
  }
  const invite = new URLSearchParams(location.search);
  for (const [parameter, field] of [["server", "server"], ["room", "room"], ["token", "pin"]]) {
    const value = invite.get(parameter);
    if (value) { $(field).value = value; localStorage.setItem(keys[field], value); }
  }
  $("role").value = profiles[$("instrument").value]?.role || "musician";

  function setStatus(message, type = "") {
    const status = $("status");
    status.textContent = message;
    status.className = "status" + (type ? ` ${type}` : "");
  }

  function socketUrl(value) {
    let input = value.trim();
    if (!input) throw new Error("Escribe la dirección del servidor.");
    if (!/^[a-z]+:\/\//i.test(input)) input = `ws://${input}`;
    const url = new URL(input);
    if (url.protocol === "http:") url.protocol = "ws:";
    if (url.protocol === "https:") url.protocol = "wss:";
    if (!["ws:", "wss:"].includes(url.protocol)) throw new Error("Usa ws:// o wss://.");
    url.pathname = "/";
    url.search = "";
    url.hash = "";
    return url;
  }

  function profile() {
    return profiles[$("instrument").value] || profiles.guitar;
  }

  function getTranspose() {
    return Math.max(-12, Math.min(12, Math.round(Number($("transpose").value) || 0)));
  }

  function updateTransposeValue() {
    const transpose = getTranspose();
    $("transposeValue").textContent = `${transpose > 0 ? "+" : ""}${transpose} st`;
  }

  function transposeChord(text, offset) {
    if (!text || !offset) return text || "";
    return String(text).replace(/\b([A-G](?:#|b)?)(m|maj|min|dim|aug|sus|add)?(\d{0,2})?(\/([A-G](?:#|b)?))?/g, (match, root, quality, number, slash, bass) => {
      const index = noteIndex[root];
      if (index === undefined) return match;
      const newRoot = (/b/.test(root) ? scaleFlat : scaleSharp)[(index + offset % 12 + 12) % 12];
      const chord = newRoot + (quality || "") + (number || "");
      if (!bass) return chord;
      const bassIndex = noteIndex[bass];
      return chord + "/" + (bassIndex === undefined ? bass : (/b/.test(bass) ? scaleFlat : scaleSharp)[(bassIndex + offset % 12 + 12) % 12]);
    });
  }

  function makeMessage(type, payload) {
    const roomToken = localStorage.getItem(keys.token) || "";
    return {
      type,
      payload,
      messageId: `${deviceId}:${Date.now().toString(36)}:${++sequence}`,
      senderId: deviceId,
      senderRole: $("role").value,
      roomId: localStorage.getItem(keys.room) || "default",
      timestamp: Date.now(),
      sequence,
      version: "13.1",
      roomToken
    };
  }

  function send(type, payload) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(makeMessage(type, payload)));
  }

  function renderSheet(state) {
    const lyrics = Array.isArray(state.fullLyrics) ? state.fullLyrics : [];
    const chords = Array.isArray(state.fullChords) ? state.fullChords : [];
    const activeLine = Number.isInteger(state.lineIndex) ? state.lineIndex : -1;
    const list = $("sheetLines");
    const fragment = document.createDocumentFragment();
    $("sheetTitle").textContent = state.songTitle || state.title || "Letra y acordes";

    lyrics.forEach((lyric, index) => {
      const row = document.createElement("article");
      row.className = "sheet-row" + (index === activeLine ? " current" : "");
      row.setAttribute("aria-current", index === activeLine ? "true" : "false");
      const number = document.createElement("span");
      number.className = "number";
      number.textContent = String(index + 1).padStart(2, "0");
      const body = document.createElement("div");
      const chord = document.createElement("div");
      chord.className = "sheet-chord";
      chord.textContent = transposeChord(chords[index] || "", getTranspose() + (Number(state.transposeOffset) || 0));
      const text = document.createElement("div");
      text.className = "sheet-lyric";
      text.textContent = lyric || "";
      body.append(chord, text);
      row.append(number, body);
      fragment.appendChild(row);
    });

    list.replaceChildren(fragment);
    if (activeLine >= 0 && !$("sheet").classList.contains("hidden")) {
      list.querySelector(".current")?.scrollIntoView({ block: "nearest" });
    }
  }

  function applyState(state) {
    if (!state || typeof state !== "object") return;
    latestState = state;
    $("concert").textContent = state.concertName || "Concierto";
    $("songTitle").textContent = state.songTitle || state.title || "En vivo";
    $("currentLyric").textContent = state.lineText || state.lyric || "Esperando letra del operador…";
    $("currentChord").textContent = transposeChord(state.lineChords || state.chords || "", getTranspose() + (Number(state.transposeOffset) || 0));
    $("currentChord").classList.toggle("hidden", !state.lineChords && !state.chords);
    $("key").textContent = state.key || "—";
    $("bpm").textContent = state.bpm || "—";
    $("lineNumber").textContent = Number.isInteger(state.lineIndex)
      ? `${state.lineIndex + 1}${Array.isArray(state.fullLyrics) ? ` / ${state.fullLyrics.length}` : ""}`
      : "—";
    updateTransposeValue();
    $("badge").textContent = "CONECTADO";
    $("badge").style.color = "var(--green)";
    renderSheet(state);
    send("STATE_ACK", { deviceId, revision: Number(state.stateRevision) || 0, at: Date.now() });
  }

  function profilePayload() {
    return {
      deviceId,
      name: $("name").value.trim(),
      role: $("role").value,
      instrument: $("instrument").value,
      transpose: getTranspose()
    };
  }

  function hostSongs() {
    const byId = new Map(hostLibrary.map(song => [String(song.id), song]));
    const ordered = hostOrder.map(id => byId.get(String(id))).filter(Boolean);
    return ordered.length ? ordered : hostLibrary;
  }

  function renderHostSongs() {
    const select = $("hostSong");
    select.replaceChildren();
    hostSongs().forEach((song, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = song.title || `Canción ${index + 1}`;
      select.appendChild(option);
    });
    if (hostSongs().length) select.value = String(hostSongIndex);
  }

  function currentHostSong() { return hostSongs()[hostSongIndex] || null; }

  function hostState() {
    const song = currentHostSong();
    if (!song) return null;
    const lyrics = Array.isArray(song.lyrics) ? song.lyrics : String(song.lyrics || "").split(/\r?\n/);
    const chords = Array.isArray(song.chords) ? song.chords : String(song.chords || "").split(/\r?\n/);
    const visibleLyrics = lyrics.slice(0, 80).map(line => String(line || "").slice(0, 200));
    const visibleChords = chords.slice(0, 80).map(line => String(line || "").slice(0, 80));
    const line = Math.max(0, Math.min(hostLineIndex, Math.max(0, visibleLyrics.length - 1)));
    const room = localStorage.getItem(keys.room) || "livevoz-stage";
    return {
      songId: String(song.id || `mobile-song-${hostSongIndex}`),
      songIndex: hostSongIndex,
      songTitle: String(song.title || "Canción").slice(0, 160),
      lineIndex: line,
      lineText: visibleLyrics[line] || "",
      previousLine: visibleLyrics[line - 1] || "",
      nextLine: visibleLyrics[line + 1] || "",
      lineChords: visibleChords[line] || "",
      fullLyrics: visibleLyrics,
      fullChords: visibleChords,
      cue: Array.isArray(song.cues) ? String(song.cues[line] || "GENERAL").slice(0, 160) : "GENERAL",
      bpm: Number(song.bpm) || 100,
      key: String(song.key || "C"),
      transposeOffset: Number(song.transposeOffset) || 0,
      concertId: room,
      concertName: "LiveVoz desde Android",
      concertSongIds: hostSongs().map(item => String(item.id)),
      stateRevision: ++stateRevision,
      workspaceVersion: "15.0"
    };
  }

  function publishHostState() {
    const state = hostState();
    if (!state) return;
    send("STATE", state);
    applyState(state);
    $("hostSong").value = String(hostSongIndex);
  }

  function findHostMarker(marker) {
    const song = currentHostSong();
    if (!song) return;
    const cues = Array.isArray(song.cues) ? song.cues : [];
    const lyrics = Array.isArray(song.lyrics) ? song.lyrics : [];
    const index = cues.findIndex(value => String(value).toUpperCase().includes(marker)) >= 0
      ? cues.findIndex(value => String(value).toUpperCase().includes(marker))
      : lyrics.findIndex(value => String(value).toUpperCase().includes(marker));
    if (index >= 0) { hostLineIndex = index; publishHostState(); }
  }

  async function importHostLibrary(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const songs = Array.isArray(data) ? data : data.playlist || data.songs;
      if (!Array.isArray(songs) || !songs.length) throw new Error("El archivo no contiene canciones.");
      hostLibrary = songs.filter(song => song && typeof song === "object");
      const concert = Array.isArray(data.concerts) ? data.concerts[0] : null;
      hostOrder = Array.isArray(concert?.songIds) ? concert.songIds : [];
      hostSongIndex = 0;
      hostLineIndex = 0;
      localStorage.setItem("livevoz_v15_host_library", JSON.stringify({ playlist: hostLibrary, concerts: data.concerts || [] }));
      renderHostSongs();
      publishHostState();
      $("hostInvite").textContent = `${hostLibrary.length} canciones cargadas. Elige la canción y controla el avance aquí.`;
    } catch (error) {
      $("hostInvite").textContent = error.message || "No se pudo leer la biblioteca.";
    } finally {
      event.target.value = "";
    }
  }

  async function startHost() {
    if (!window.LiveVozHost?.start) {
      $("hostStartStatus").textContent = "Esta función necesita la app Android instalada.";
      $("hostStartStatus").className = "status bad";
      return;
    }
    let token = $("pin").value.trim();
    if (!token) {
      const random = new Uint8Array(8);
      crypto.getRandomValues(random);
      token = Array.from(random, value => value.toString(16).padStart(2, "0")).join("").toUpperCase();
      $("pin").value = token;
    }
    const room = $("room").value.trim() || "livevoz-stage";
    $("room").value = room;
    $("hostStartStatus").textContent = "Iniciando servidor en el teléfono…";
    try {
      const result = await window.LiveVozHost.start({ room, token, port: 8080 });
      let hostStatus = null;
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        hostStatus = await window.LiveVozHost.status();
        if (hostStatus.running) break;
      }
      if (!hostStatus?.running) throw new Error("Android no pudo dejar el servidor activo.");
      $("server").value = `ws://127.0.0.1:${Number(result.port) || 8080}`;
      $("name").value = "Operador Android";
      $("role").value = "operator";
      $("instrument").value = "hybrid";
      $("hostStartStatus").className = "status ok";
      $("hostStartStatus").textContent = `Servidor activo · ${result.ip}:${result.port}`;
      const guestUrl = `http://${result.ip}:${result.port}/join?server=${encodeURIComponent(result.wsUrl)}&room=${encodeURIComponent(room)}&token=${encodeURIComponent(token)}`;
      $("hostInvite").textContent = guestUrl;
      if (window.QRCode?.toCanvas) await window.QRCode.toCanvas($("hostQr"), guestUrl, { width: 132, margin: 1 });
      const saved = JSON.parse(localStorage.getItem("livevoz_v15_host_library") || "null");
      if (saved?.playlist) { hostLibrary = saved.playlist; hostOrder = saved.concerts?.[0]?.songIds || []; renderHostSongs(); }
      connect();
    } catch (error) {
      $("hostStartStatus").className = "status bad";
      $("hostStartStatus").textContent = error.message || "No se pudo iniciar el servidor.";
    }
  }

  async function stopHost() {
    disconnect();
    try { await window.LiveVozHost?.stop?.(); } catch (_e) {}
    $("hostStartStatus").className = "status";
    $("hostStartStatus").textContent = "Servidor detenido.";
  }

  function connect() {
    let endpoint;
    try {
      endpoint = socketUrl($("server").value);
    } catch (error) {
      setStatus(error.message, "bad");
      return;
    }
    const room = $("room").value.trim();
    const token = $("pin").value.trim();
    const name = $("name").value.trim();
    if (!room || !token || !name) {
      setStatus("Completa sala, PIN y nombre.", "bad");
      return;
    }

    manualClose = false;
    clearTimeout(reconnectTimer);
    for (const field of ["server", "room", "pin", "name", "instrument", "transpose"]) {
      localStorage.setItem(keys[field], field === "server" ? endpoint.toString() : $(field).value.trim());
    }
    endpoint.searchParams.set("room", room);
    endpoint.searchParams.set("token", token);
    endpoint.searchParams.set("device", deviceId);
    endpoint.searchParams.set("role", $("role").value);
    endpoint.searchParams.set("name", name);
    endpoint.searchParams.set("instrument", $("instrument").value);
    endpoint.searchParams.set("transpose", String(getTranspose()));
    endpoint.searchParams.set("v", "13.1");

    if (socket) {
      socket.onclose = null;
      socket.close();
    }
    setStatus("Conectando a Stage Network…");
    try {
      socket = new WebSocket(endpoint.toString());
    } catch (error) {
      setStatus("No se pudo abrir WebSocket: " + error.message, "bad");
      return;
    }
    socket.onopen = () => {
      setStatus("Conectado al escenario.", "ok");
      $("setup").classList.add("hidden");
      $("stage").classList.remove("hidden");
      $("hostPanel").classList.toggle("hidden", $("role").value !== "operator");
      $("identity").textContent = `${name} · ${$("instrument").selectedOptions[0].textContent}`;
      send("DEVICE_JOIN", profilePayload());
      if ($("role").value === "operator" && currentHostSong()) publishHostState();
    };
    socket.onmessage = event => {
      try {
        const packet = JSON.parse(event.data);
        if (packet.type === "STATE") applyState(packet.payload);
      } catch (_e) {}
    };
    socket.onerror = () => setStatus("No se pudo conectar. Revisa la IP y el Wi-Fi.", "bad");
    socket.onclose = event => {
      socket = null;
      $("badge").textContent = "DESCONECTADO";
      $("badge").style.color = "var(--red)";
      if (manualClose) return;
      if (event.code === 4001) {
        manualClose = true;
        setStatus("PIN incorrecto o sala no válida.", "bad");
        $("stage").classList.add("hidden");
        $("setup").classList.remove("hidden");
        return;
      }
      setStatus("Conexión perdida; reintentando…", "bad");
      reconnectTimer = setTimeout(() => { if (!manualClose) connect(); }, 2500);
    };
  }

  function disconnect() {
    manualClose = true;
    clearTimeout(reconnectTimer);
    if (socket) {
      send("DEVICE_LEAVE", { deviceId });
      socket.onclose = null;
      socket.close(1000, "mobile-leave");
      socket = null;
    }
    $("stage").classList.add("hidden");
    $("setup").classList.remove("hidden");
    setStatus("Desconectado.");
  }

  $("connect").addEventListener("click", connect);
  $("hostStart").addEventListener("click", startHost);
  $("hostStop").addEventListener("click", stopHost);
  $("hostLibrary").addEventListener("change", importHostLibrary);
  $("hostSong").addEventListener("change", () => {
    hostSongIndex = Math.max(0, Number($("hostSong").value) || 0);
    hostLineIndex = 0;
    publishHostState();
  });
  $("hostPrev").addEventListener("click", () => { hostLineIndex = Math.max(0, hostLineIndex - 1); publishHostState(); });
  $("hostNext").addEventListener("click", () => {
    const song = currentHostSong();
    const lyrics = Array.isArray(song?.lyrics) ? song.lyrics : [];
    if (hostLineIndex < lyrics.length - 1) hostLineIndex++;
    else { hostSongIndex = (hostSongIndex + 1) % Math.max(1, hostSongs().length); hostLineIndex = 0; renderHostSongs(); }
    publishHostState();
  });
  $("hostPrevSong").addEventListener("click", () => { hostSongIndex = (hostSongIndex - 1 + hostSongs().length) % Math.max(1, hostSongs().length); hostLineIndex = 0; renderHostSongs(); publishHostState(); });
  $("hostNextSong").addEventListener("click", () => { hostSongIndex = (hostSongIndex + 1) % Math.max(1, hostSongs().length); hostLineIndex = 0; renderHostSongs(); publishHostState(); });
  $("hostChorus").addEventListener("click", () => findHostMarker("CORO"));
  $("hostFinal").addEventListener("click", () => findHostMarker("FINAL"));
  $("settings").addEventListener("click", disconnect);
  $("sheetToggle").addEventListener("click", () => {
    const sheet = $("sheet");
    sheet.classList.toggle("hidden");
    $("sheetToggle").textContent = sheet.classList.contains("hidden") ? "Ver canción completa" : "Ocultar canción";
    if (!sheet.classList.contains("hidden") && latestState) renderSheet(latestState);
  });
  $("fullscreen").addEventListener("click", () => document.documentElement.requestFullscreen?.());
  $("instrument").addEventListener("change", () => {
    $("role").value = profile().role;
    $("transpose").value = profile().transpose;
    updateTransposeValue();
  });
  $("role").addEventListener("change", () => {
    if ($("role").value === "singer") $("instrument").value = "singer";
    else if ($("role").value === "hybrid") $("instrument").value = "hybrid";
    else if (["singer", "hybrid"].includes($("instrument").value)) $("instrument").value = "guitar";
    updateTransposeValue();
  });
  $("transposeDown").addEventListener("click", () => { $("transpose").value = getTranspose() - 1; updateTransposeValue(); if (latestState) applyState(latestState); });
  $("transposeUp").addEventListener("click", () => { $("transpose").value = getTranspose() + 1; updateTransposeValue(); if (latestState) applyState(latestState); });
  $("transpose").addEventListener("change", () => { updateTransposeValue(); if (latestState) applyState(latestState); send("DEVICE_PROFILE", profilePayload()); });
  updateTransposeValue();
})();
