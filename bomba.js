const supabaseConfig = window.supabaseConfig || {};
  const supabaseConfigured = window.supabase &&
    supabaseConfig.url &&
    supabaseConfig.url.startsWith("https://") &&
    !supabaseConfig.url.includes("TU-PROYECTO") &&
    supabaseConfig.publicKey &&
    !supabaseConfig.publicKey.includes("PEGA_AQUI");
  const supabaseClient = supabaseConfigured
    ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.publicKey)
    : null;

  const ESTADOS = {
    ambos:  { short: "AMBOS", label: "ABIERTO AMBOS LADOS ", accent: "#fbbf24", det: (n) => n + " panes en GANA o PIERDE para parchar" },
    gana:   { short: "GANA", label: "ABIERTO AL GANA ",  accent: "#4ade80", det: (n) => n + " panes en GANA para parchar" },
    pierde: { short: "PIERDE", label: "ABIERTO AL PIERDE", accent: "#f87171", det: (n) => n + " panes en PIERDE para parchar" },
    pagando: { short: "PAGANDO / PARCHANDO", label: "PAGANDO / PARCHANDO", accent: "#38bdf8", det: () => "" },
    recalc: { short: "CALCULANDO", label: "RECALCULANDO",     accent: "#f59e0b", det: () => "Calculando apuestas…" },
    cerrar: { short: "CERRADO", label: "CERRADO",          accent: "#9ca3af", det: () => "Apuestas cerradas" }
  };
  const DEFAULTS = [
    { tab: "GANA",   titulo: "LA CHANCHERIA", estado: "ambos",  directSide: "gana", panes: "0", show: true },
    { tab: "PAR",    titulo: "PAR O IMPAR",   estado: "cerrar", directSide: "gana", panes: "0", show: false },
    { tab: "DÍA",    titulo: "DÍA O NOCHE",   estado: "cerrar", directSide: "gana", panes: "0", show: false },
    { tab: "ROSHAN", titulo: "ROSHAN",        estado: "cerrar", directSide: "gana", panes: "0", show: false }
  ];
  function paymentSideText(market) {
    if (market.paymentSide === "pierde") return "AL PIERDE";
    return "AL GANA";
  }

  const params = new URLSearchParams(location.search);
  const isWidget = params.get("view") === "widget";
  document.body.className = isWidget ? "view-widget" : "view-panel";

  function copyMarkets(markets) {
    return JSON.parse(JSON.stringify(markets));
  }
  function validateMarkets(markets) {
    if (!Array.isArray(markets) || markets.length !== DEFAULTS.length) {
      throw new Error("El estado compartido no contiene los cuatro mercados esperados.");
    }
    return markets;
  }
  let sharedMarkets = copyMarkets(DEFAULTS);

  async function fetchSharedMarkets() {
    if (!supabaseClient) throw new Error("Falta la configuración de Supabase.");
    const { data, error } = await supabaseClient
      .from("panel_estado")
      .select("estado")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("No se encontró la fila id=1 en panel_estado.");
    sharedMarkets = copyMarkets(validateMarkets(data.estado));
    return copyMarkets(sharedMarkets);
  }
  async function persist(markets) {
    const nextMarkets = copyMarkets(validateMarkets(markets));
    const { data, error } = await supabaseClient
      .from("panel_estado")
      .update({ estado: nextMarkets })
      .eq("id", 1)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("No se actualizó el estado compartido. Verifica la fila y los permisos RLS.");
    sharedMarkets = nextMarkets;
  }
  function subscribeToSharedMarkets(onChange, onError) {
    return supabaseClient
      .channel("panel-estado-compartido")
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "panel_estado",
        filter: "id=eq.1"
      }, (payload) => {
        try {
          sharedMarkets = copyMarkets(validateMarkets(payload.new.estado));
          onChange(copyMarkets(sharedMarkets));
        } catch (error) {
          onError(error);
        }
      })
      .subscribe(async (status, error) => {
        if (error) {
          onError(error);
        } else if (status === "SUBSCRIBED") {
          try {
            onChange(await fetchSharedMarkets());
          } catch (fetchError) {
            onError(fetchError);
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          onError(new Error("No se pudo iniciar la actualización en tiempo real de Supabase."));
        }
      });
  }
  function info(m) {
    const e = ESTADOS[m.estado] || ESTADOS.cerrar;
    const n = (m.panes || "0").toString().trim() || "0";
    return { label: e.label, short: e.short, detail: e.det(n), accent: e.accent, n: n, showAmt: ["gana","pierde"].includes(m.estado) };
  }
  function hexToRgba(hex, a) {
    const v = parseInt(hex.slice(1), 16);
    return "rgba(" + (v >> 16) + "," + ((v >> 8) & 255) + "," + (v & 255) + "," + a + ")";
  }
  function esc(t) { const d = document.createElement("div"); d.textContent = t; return d.innerHTML; }

  /* ---------------- PANEL ---------------- */
  if (!isWidget) {
    const panelEl = document.getElementById("panel");
    const accessMessage = document.getElementById("accessMessage");
    const loginIdentity = document.getElementById("loginIdentity");
    const accountMessage = document.getElementById("accountMessage");
    const logoutBtn = document.getElementById("logoutBtn");
    let draft = copyMarkets(DEFAULTS);
    let committedMarkets = copyMarkets(DEFAULTS);
    let current = 0;
    const dirty = new Set();

    if (!supabaseClient) {
      accessMessage.textContent = "Configura el Project URL y la clave publishable/anon en supabase-config.js.";
    } else {
      supabaseClient.auth.onAuthStateChange((_event, session) => {
        if (!session) {
          window.location.replace("./index.html");
          return;
        }
        loginIdentity.textContent = session.user.email || "";
      });

      logoutBtn.addEventListener("click", async () => {
        accountMessage.textContent = "Cerrando sesión…";
        try {
          const { error } = await supabaseClient.auth.signOut();
          if (error) {
            accountMessage.textContent = "No se pudo cerrar sesión: " + error.message;
            return;
          }
          window.location.replace("./index.html");
        } catch (error) {
          accountMessage.textContent = "Error al cerrar sesión: " + error.message;
        }
      });

      (async () => {
        accessMessage.hidden = false;
        accessMessage.textContent = "Verificando acceso…";
        try {
          const { data, error } = await supabaseClient.auth.getSession();
          if (error) {
            accessMessage.textContent = "No se pudo verificar el acceso: " + error.message;
            return;
          }
          if (!data.session) {
            window.location.replace("./index.html");
            return;
          }
          loginIdentity.textContent = data.session.user.email || "";
          committedMarkets = await fetchSharedMarkets();
          draft = copyMarkets(committedMarkets);
          render();
          accessMessage.hidden = true;
          panelEl.hidden = false;
          subscribeToSharedMarkets((markets) => {
            committedMarkets = markets;
            if (!dirty.has(current)) {
              draft = copyMarkets(markets);
              render();
            }
          }, (error) => {
            accountMessage.textContent = "Error de actualización en tiempo real: " + error.message;
          });
        } catch (error) {
          accessMessage.textContent = "No se pudo cargar el estado compartido: " + error.message;
        }
      })();
    }

    const tabsEl = document.getElementById("tabs");
    const tituloEl = document.getElementById("titulo");
    const panesEl = document.getElementById("panes");
    const showEl = document.getElementById("show");
    const previewEl = document.getElementById("preview");
    const stateEl = document.getElementById("saveState");
    const estadoBtns = document.querySelectorAll("#estados button");
    const directSideControl = document.getElementById("directSideControl");
    const directSideBtns = directSideControl.querySelectorAll("button");
    const payingSideControl = document.getElementById("payingSideControl");
    const payingSideBtns = payingSideControl.querySelectorAll("button");
    const panesControl = document.getElementById("panesControl");

    draft.forEach((m, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = m.tab;
      b.addEventListener("click", () => { current = i; render(); });
      tabsEl.appendChild(b);
    });

    function renderPreview() {
      const m = draft[current], i = info(m);
      previewEl.dataset.state = m.estado;
      const side = m.directSide === "pierde" ? "PIERDE" : "GANA";
      previewEl.dataset.directSide = side.toLowerCase();
      const detail = m.estado === "ambos" ? "" :
        m.estado === "pagando" ? '<div class="det" style="color:' + i.accent + '">' + esc(paymentSideText(m)) + '</div>' :
        '<div class="det" style="color:' + i.accent + '">' + esc(i.detail) + '</div>';
      const direct = m.estado === "ambos" && m.directSide !== "ambos" ? '<div class="preview-direct"><span>DIRECTO AL ' + side + ':</span><strong>' +
        esc(i.n) + ' PANES</strong></div>' : '';
      previewEl.style.background = "linear-gradient(135deg," + hexToRgba(i.accent, .28) + "," + hexToRgba(i.accent, .1) + ")";
      previewEl.style.borderColor = hexToRgba(i.accent, .6);
      const title = m.estado === "pagando" ? "" : '<h3>' + esc(m.titulo) + '</h3>';
      previewEl.innerHTML = title + '<div class="big" style="color:' + i.accent + '">' + i.label +
        '</div>' + detail + direct;
    }
    function renderDirectSideControl() {
      const m = draft[current];
      const side = ["gana", "pierde", "ambos"].includes(m.directSide) ? m.directSide : "gana";
      directSideControl.hidden = m.estado !== "ambos";
      directSideBtns.forEach((b) => b.classList.toggle("active", b.dataset.side === side));
      panesControl.hidden = m.estado === "pagando" || (m.estado === "ambos" && side === "ambos");
    }
    function renderPayingSideControl() {
      const m = draft[current];
      const side = m.paymentSide === "pierde" ? "pierde" : "gana";
      payingSideControl.hidden = m.estado !== "pagando";
      payingSideBtns.forEach((b) => b.classList.toggle("active", b.dataset.side === side));
    }
    function renderState() {
      const d = dirty.has(current);
      stateEl.textContent = d ? "Sin guardar" : "Guardado";
      stateEl.style.color = d ? "#fbbf24" : "#fb7185";
    }
    function render() {
      const m = draft[current];
      [...tabsEl.children].forEach((b, i) => b.classList.toggle("active", i === current));
      estadoBtns.forEach((b) => b.classList.toggle("active", b.dataset.e === m.estado));
      tituloEl.value = m.titulo; panesEl.value = m.panes; showEl.checked = !!m.show;
      renderDirectSideControl(); renderPayingSideControl(); renderPreview(); renderState();
    }
    function touch() { dirty.add(current); renderPreview(); renderState(); }

    async function saveMarkets(nextMarkets) {
      stateEl.textContent = "Guardando…";
      stateEl.style.color = "#fbbf24";
      try {
        await persist(nextMarkets);
        committedMarkets = copyMarkets(nextMarkets);
        return true;
      } catch (error) {
        stateEl.textContent = "Error al guardar: " + error.message;
        stateEl.style.color = "#f87171";
        return false;
      }
    }

    tituloEl.addEventListener("input", () => { draft[current].titulo = tituloEl.value; touch(); });
    panesEl.addEventListener("input", () => { draft[current].panes = panesEl.value; touch(); });
    showEl.addEventListener("change", () => { draft[current].show = showEl.checked; touch(); });
    estadoBtns.forEach((b) => b.addEventListener("click", async () => {
      const alreadyDirty = dirty.has(current);
      draft[current].estado = b.dataset.e;
      if (b.dataset.e === "pagando" && !["gana", "pierde"].includes(draft[current].paymentSide)) {
        draft[current].paymentSide = "gana";
      }
      const saved = copyMarkets(committedMarkets);
      saved[current].estado = draft[current].estado;
      if (b.dataset.e === "pagando") saved[current].paymentSide = draft[current].paymentSide;
      render();
      if (await saveMarkets(saved)) {
        if (!alreadyDirty) dirty.delete(current);
        renderState();
      } else {
        dirty.add(current);
      }
    }));
    directSideBtns.forEach((b) => b.addEventListener("click", async () => {
      const alreadyDirty = dirty.has(current);
      draft[current].directSide = b.dataset.side;
      const saved = copyMarkets(committedMarkets);
      saved[current].directSide = draft[current].directSide;
      renderDirectSideControl(); renderPreview(); renderState();
      if (await saveMarkets(saved)) {
        if (!alreadyDirty) dirty.delete(current);
        renderState();
      } else {
        dirty.add(current);
      }
    }));
    payingSideBtns.forEach((b) => b.addEventListener("click", async () => {
      const alreadyDirty = dirty.has(current);
      draft[current].paymentSide = b.dataset.side;
      const saved = copyMarkets(committedMarkets);
      saved[current].paymentSide = draft[current].paymentSide;
      renderPayingSideControl(); renderPreview(); renderState();
      if (await saveMarkets(saved)) {
        if (!alreadyDirty) dirty.delete(current);
        renderState();
      } else {
        dirty.add(current);
      }
    }));
    document.getElementById("saveBtn").addEventListener("click", async () => {
      const saved = copyMarkets(committedMarkets);
      saved[current] = copyMarkets(draft[current]);
      if (await saveMarkets(saved)) {
        dirty.delete(current);
        renderState();
      }
    });

    render();
  }

  /* ---------------- WIDGET ---------------- */
  if (isWidget) {
    const widget = document.getElementById("widget");
    const cardsEl = document.getElementById("cards");
    const bubblesBox = document.getElementById("bubbles");

    function makeBubble() {
      const b = document.createElement("span");
      b.className = "bubble";
      const size = 8 + Math.random() * 20;
      b.style.width = b.style.height = size + "px";
      b.style.left = (Math.random() * 100) + "%";
      b.style.setProperty("--sway", (Math.random() * 30 - 15) + "px");
      b.style.animationDuration = (4 + Math.random() * 4) + "s";
      b.style.animationDelay = (-Math.random() * 6) + "s";
      return b;
    }
    for (let i = 0; i < 14; i++) bubblesBox.appendChild(makeBubble());

    let last = "";
    function renderWidget() {
      const list = sharedMarkets;
      const sig = JSON.stringify(list);
      if (sig === last) return;
      last = sig;

      const visibles = list.filter((m) => m.show);
      widget.dataset.hidden = visibles.length ? "0" : "1";
      cardsEl.innerHTML = "";
      visibles.forEach((m) => {
        const i = info(m);
        const c = document.createElement("div");
        c.className = "card";
        c.dataset.state = m.estado;
        c.style.setProperty("--c", i.accent);
        c.style.setProperty("--g", hexToRgba(i.accent, .4));
        const statusText = ["gana", "pierde", "ambos"].includes(m.estado) ? i.label : i.short;
        const directSide = m.directSide === "pierde" ? "PIERDE" : m.directSide === "ambos" ? "AMBOS" : "GANA";
        c.dataset.directSide = directSide.toLowerCase();
        const paymentCopy = m.estado === "pagando" ? esc(paymentSideText(m)) : "";
        const directBox = m.estado === "ambos" && m.directSide !== "ambos" ? '<div class="direct-box"><span>DIRECTO AL ' + directSide +
          ':</span><span class="direct-value"><b>' + esc(i.n) + '</b><span>PANES</span></span></div>' : "";
        const title = m.estado === "pagando" ? "" : '<h3>' + esc(m.titulo) + '</h3>';
        c.innerHTML = title + '<div class="line"><span class="big">' + statusText + '</span>' +
          (i.showAmt ? '<span class="amt"><i>S/</i><b>' + esc(i.n) + '</b><span>PANES</span></span>' : '') + '</div>' +
          (paymentCopy ? '<p class="payment-copy">' + paymentCopy + '</p>' : '') + directBox;
        cardsEl.appendChild(c);
      });

      if (visibles.length) {
        const first = visibles[0];
        const e = ESTADOS[first.estado] || ESTADOS.cerrar;
        widget.style.setProperty("--accent", e.accent);
        widget.style.setProperty("--glow", hexToRgba(e.accent, .35));
        // En RECALC. y CERRAR solo se ve el texto, sin fantasma
        const hideMascot = first.estado === "recalc" || first.estado === "cerrar";
        widget.dataset.mascot = hideMascot ? "off" : "on";
        widget.dataset.face = first.estado === "pagando" ? "ambos" : first.estado;
      }
    }
    if (!supabaseClient) {
      widget.dataset.hidden = "1";
      console.error("Configura Supabase para cargar el estado compartido del widget.");
    } else {
      (async () => {
        try {
          await fetchSharedMarkets();
          renderWidget();
          subscribeToSharedMarkets(renderWidget, (error) => {
            console.error("Error de actualización en tiempo real:", error);
          });
        } catch (error) {
          widget.dataset.hidden = "1";
          console.error("No se pudo cargar el estado compartido:", error);
        }
      })();
    }
  }
