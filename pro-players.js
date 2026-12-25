const isWidget = new URLSearchParams(location.search).get("view") === "widget";
document.body.classList.toggle("widget-view", isWidget);

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const statusText = $("status");
const layer = isWidget ? document.body.appendChild(document.createElement("div")) : $("tags");
if (isWidget) layer.id = "overlay";

// Todo se guarda en medidas de una pantalla de 1920 x 1080
const defaultX = (i) => Math.round(i < 5 ? 857.5 - (5 - i) * 62 + 31 : 1062.5 + (i - 5) * 62 + 31);
const slots = Array.from({ length: 10 }, (_, i) => ({ player: "", x: defaultX(i), y: 40 }));
let size = 13;
let width = 60;
let dirty = false;

const scale = () => (isWidget ? window.innerWidth : stage.clientWidth) / 1920;

const inputs = slots.map((slot, i) => {
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 60;
  input.autocomplete = "off";
  input.placeholder = "Héroe " + (i % 5 + 1);
  input.setAttribute("aria-label", (i < 5 ? "Izquierda, " : "Derecha, ") + input.placeholder);
  input.disabled = true;
  input.addEventListener("input", () => { slot.player = input.value; changed(); });
  $(i < 5 ? "left" : "right").appendChild(input);
  return input;
});

const tags = slots.map((slot, i) => {
  const tag = document.createElement("div");
  tag.className = "tag";
  layer.appendChild(tag);
  if (isWidget) return tag;
  tag.tabIndex = 0;
  let start = null;
  tag.addEventListener("pointerdown", (e) => {
    start = { px: e.clientX, py: e.clientY, x: slot.x, y: slot.y };
    tag.setPointerCapture(e.pointerId);
    tag.focus();
  });
  tag.addEventListener("pointermove", (e) => {
    if (start) move(slot, start.x + (e.clientX - start.px) / scale(), start.y + (e.clientY - start.py) / scale());
  });
  tag.addEventListener("pointerup", () => { start = null; });
  tag.addEventListener("pointercancel", () => { start = null; });
  tag.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    move(slot, slot.x + step[0], slot.y + step[1]);
  });
  return tag;
});

function move(slot, x, y) {
  slot.x = Math.round(Math.min(1920, Math.max(0, x)));
  slot.y = Math.round(Math.min(200, Math.max(0, y)));
  changed();
}

function changed() {
  dirty = true;
  statusText.textContent = "Cambios sin guardar.";
  render();
}

function render() {
  const k = scale();
  slots.forEach((slot, i) => {
    const tag = tags[i];
    tag.textContent = slot.player || (isWidget ? "" : String(i + 1));
    tag.hidden = isWidget && !slot.player;
    tag.classList.toggle("empty", !slot.player);
    Object.assign(tag.style, { left: slot.x * k + "px", top: slot.y * k + "px", width: width * k + "px", fontSize: size * k + "px" });
  });
}

function apply(list) {
  const items = Array.isArray(list) ? list : [];
  slots.forEach((slot, i) => {
    const item = items.find((it) => it && Number(it.hero) === i + 1) || {};
    slot.player = String(item.player || "");
    slot.x = Number.isFinite(item.x) ? item.x : defaultX(i);
    slot.y = Number.isFinite(item.y) ? item.y : 40;
    inputs[i].value = slot.player;
  });
  const first = items[0] || {};
  size = Number.isFinite(first.size) ? first.size : 13;
  width = Number.isFinite(first.width) ? first.width : 60;
  if (!isWidget) { $("size").value = size; $("width").value = width; }
  render();
}

function setEnabled(enabled) {
  [...inputs, $("save"), $("clear"), $("reset")].forEach((el) => { el.disabled = !enabled; });
}

const config = window.supabaseConfig || {};
const client = window.supabase && config.url && config.publicKey
  ? window.supabase.createClient(config.url, config.publicKey)
  : null;

async function load() {
  const { data, error } = await client.from("pro_players_state").select("players").eq("id", 1).single();
  if (error) throw error;
  if (!dirty) apply(data.players);
}

async function save() {
  setEnabled(false);
  statusText.textContent = "Guardando…";
  const list = slots.map((s, i) => ({ player: s.player.trim(), hero: String(i + 1), x: s.x, y: s.y, size, width }));
  try {
    const { error } = await client.from("pro_players_state").update({ players: list }).eq("id", 1).select("id").single();
    if (error) throw error;
    dirty = false;
    statusText.textContent = "Guardado. OBS se actualiza solo.";
  } catch (error) {
    statusText.textContent = "No se pudo guardar: " + error.message;
  } finally {
    setEnabled(true);
  }
}

$("save").addEventListener("click", save);
$("clear").addEventListener("click", () => {
  slots.forEach((slot, i) => { slot.player = ""; inputs[i].value = ""; });
  changed();
});
$("reset").addEventListener("click", () => {
  slots.forEach((slot, i) => { slot.x = defaultX(i); slot.y = 40; });
  changed();
});
$("size").addEventListener("input", (e) => { size = Number(e.target.value); changed(); });
$("width").addEventListener("input", (e) => { width = Number(e.target.value); changed(); });
$("file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $("bg").src = URL.createObjectURL(file);
  $("bg").hidden = false;
});
window.addEventListener("resize", render);

async function start() {
  render();
  if (!client) {
    statusText.textContent = "No se pudo conectar. Revisa internet y supabase-config.js.";
    return;
  }
  try {
    if (!isWidget) {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        statusText.textContent = "Inicia sesión en index.html para editar.";
        return;
      }
    }
    await load();
    setEnabled(!isWidget);
    statusText.textContent = "Listo.";
    client.channel("pro-players-state")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pro_players_state", filter: "id=eq.1" },
        (payload) => { if (!dirty) apply(payload.new.players); })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load().catch((e) => { statusText.textContent = e.message; });
      });
  } catch (error) {
    statusText.textContent = "No se pudo cargar: " + error.message;
  }
}
start();