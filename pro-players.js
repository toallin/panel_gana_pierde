const STATE_TABLE = "pro_players_state";
const STATE_ROW_ID = 1;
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
const isWidgetView = new URLSearchParams(location.search).get("view") === "widget";

document.body.classList.toggle("widget-view", isWidgetView);

const playerForm = document.getElementById("playerForm");
const playerNameInput = document.getElementById("playerName");
const heroNameInput = document.getElementById("heroName");
const addPlayerButton = document.getElementById("addPlayerButton");
const saveStatus = document.getElementById("saveStatus");
const widgetStatus = document.getElementById("widgetStatus");
const playerList = document.getElementById("playerList");
const previewTable = document.getElementById("previewTable");
const previewList = document.getElementById("previewList");
const emptyList = document.getElementById("emptyList");
const emptyPreview = document.getElementById("emptyPreview");
const playerCount = document.getElementById("playerCount");

let players = [];
let stateReady = false;
let isSaving = false;

function setStatus(message, isError) {
  saveStatus.textContent = isError ? message : "";
  saveStatus.hidden = !isError;
  saveStatus.dataset.error = isError ? "true" : "false";
  widgetStatus.textContent = isError ? message : "";
  widgetStatus.hidden = !isWidgetView || !isError;
}

function validatePlayers(value) {
  if (!Array.isArray(value) || value.some((item) =>
    !item ||
    typeof item.player !== "string" ||
    !item.player.trim() ||
    typeof item.hero !== "string" ||
    !item.hero.trim()
  )) {
    throw new Error("La lista guardada en Supabase no tiene el formato esperado.");
  }
  return value.map((item) => ({ player: item.player.trim(), hero: item.hero.trim() }));
}

async function fetchPlayers() {
  const { data, error } = await supabaseClient
    .from(STATE_TABLE)
    .select("players")
    .eq("id", STATE_ROW_ID)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("No existe la fila id=1 en pro_players_state. Ejecuta el SQL de configuración.");
  return validatePlayers(data.players);
}

async function persistPlayers(nextPlayers) {
  const normalized = validatePlayers(nextPlayers);
  const { data, error } = await supabaseClient
    .from(STATE_TABLE)
    .update({ players: normalized })
    .eq("id", STATE_ROW_ID)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Supabase no actualizó la lista. Verifica la fila id=1 y las políticas RLS.");
}

function makePlayerContent(player) {
  const content = document.createElement("div");
  content.className = "player-details";

  const label = document.createElement("span");
  label.className = "player-label";
  label.textContent = "PRO PLAYER";

  const name = document.createElement("span");
  name.className = "player-name";
  name.textContent = player.player;

  const hero = document.createElement("p");
  hero.className = "hero-name";
  hero.textContent = "Héroe: " + player.hero;
  content.append(label, name, hero);
  return content;
}

function setEditorEnabled(enabled) {
  playerNameInput.disabled = !enabled;
  heroNameInput.disabled = !enabled;
  addPlayerButton.disabled = !enabled;
  playerList.querySelectorAll(".remove-button").forEach((button) => {
    button.disabled = !enabled;
  });
}

function render() {
  playerList.replaceChildren();
  previewList.replaceChildren();
  playerCount.textContent = String(players.length);
  emptyList.hidden = players.length > 0;
  emptyPreview.hidden = players.length > 0;
  previewTable.hidden = players.length === 0;

  players.forEach((player, index) => {
    const row = document.createElement("li");
    row.className = "player-row";
    row.appendChild(makePlayerContent(player));

    const removeButton = document.createElement("button");
    removeButton.className = "remove-button";
    removeButton.type = "button";
    removeButton.dataset.removeIndex = String(index);
    removeButton.textContent = "Quitar";
    removeButton.setAttribute("aria-label", "Quitar a " + player.player);
    removeButton.disabled = !stateReady || isSaving;
    row.appendChild(removeButton);
    playerList.appendChild(row);

    const previewRow = document.createElement("li");
    previewRow.className = "preview-row";
    const previewPlayer = document.createElement("span");
    previewPlayer.className = "preview-player";
    previewPlayer.textContent = player.player;
    const previewHero = document.createElement("span");
    previewHero.className = "preview-hero";
    previewHero.textContent = player.hero;
    previewRow.append(previewPlayer, previewHero);
    previewList.appendChild(previewRow);
  });
}

async function savePlayers(nextPlayers) {
  if (!stateReady || isSaving) return false;
  isSaving = true;
  setEditorEnabled(false);
  setStatus("Guardando en Supabase…", false);

  try {
    await persistPlayers(nextPlayers);
    players = validatePlayers(nextPlayers);
    render();
    setStatus("Guardado en Supabase.", false);
    return true;
  } catch (error) {
    setStatus("No se pudo guardar en Supabase: " + error.message, true);
    return false;
  } finally {
    isSaving = false;
    setEditorEnabled(stateReady && !isWidgetView);
  }
}

function subscribeToPlayers() {
  supabaseClient
    .channel("pro-players-state")
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: STATE_TABLE,
      filter: "id=eq." + STATE_ROW_ID
    }, (payload) => {
      try {
        const nextPlayers = validatePlayers(payload.new.players);
        if (isSaving) return;
        players = nextPlayers;
        render();
        setStatus("Lista sincronizada con Supabase.", false);
      } catch (error) {
        setStatus("No se pudo leer la actualización: " + error.message, true);
      }
    })
    .subscribe(async (status, error) => {
      if (error || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setStatus("La lista cargó, pero falló la actualización en tiempo real de Supabase.", true);
      } else if (status === "SUBSCRIBED") {
        try {
          const nextPlayers = await fetchPlayers();
          if (!isSaving) {
            players = nextPlayers;
            render();
          }
        } catch (fetchError) {
          setStatus("No se pudo actualizar la lista: " + fetchError.message, true);
        }
      }
    });
}

async function initialize() {
  setEditorEnabled(false);
  if (!supabaseClient) {
    setStatus("Configura Supabase en supabase-config.js.", true);
    return;
  }

  try {
    if (!isWidgetView) {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        setStatus("Inicia sesión en el panel de Bomba para editar esta lista.", true);
        return;
      }
    }

    players = await fetchPlayers();
    stateReady = true;
    render();
    setEditorEnabled(!isWidgetView);
    setStatus("Sincronizado con Supabase.", false);
    subscribeToPlayers();
  } catch (error) {
    setStatus("No se pudo cargar la lista de Supabase: " + error.message, true);
  }
}

playerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const player = playerNameInput.value.trim();
  const hero = heroNameInput.value.trim();
  if (!player || !hero) {
    setStatus("Escribe el nombre del player y su héroe.", true);
    return;
  }

  if (await savePlayers(players.concat({ player, hero }))) {
    playerForm.reset();
    playerNameInput.focus();
  }
});

playerList.addEventListener("click", async (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("button[data-remove-index]");
  if (!button || !stateReady || isSaving) return;

  const index = Number(button.dataset.removeIndex);
  if (!Number.isInteger(index) || index < 0 || index >= players.length) return;
  await savePlayers(players.filter((_, playerIndex) => playerIndex !== index));
});

initialize();
