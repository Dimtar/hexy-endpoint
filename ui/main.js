const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const $ = (id) => document.getElementById(id);
const els = {
  status: $("status"),
  host: $("host"),
  username: $("username"),
  password: $("password"),
  modeAll: $("mode-all"),
  modePick: $("mode-pick"),
  modes: $("modes"),
  chooseHint: $("choose-hint"),
  shares: $("shares"),
  autostart: $("autostart"),
  autoUpdate: $("auto-update"),
  trayIcon: $("tray-icon"),
  error: $("error"),
  save: $("save"),
  sync: $("sync"),
  signout: $("signout"),
  version: $("version"),
  update: $("update"),
  updateText: $("update-text"),
  updateBtn: $("update-btn"),
  checkUpdate: $("check-update"),
  updateResult: $("update-result"),
};

let state = null;
// Share names ticked in the picker. Kept here, not read from the server
// state, so a background refresh never undoes an unsaved click.
let picked = new Set();
let formLoaded = false;
// Windows only: chosen drive letter per share (lower-cased name -> "X").
let letters = {};
// The share whose drive-letter picker is open, if any.
let openPicker = null;

function showError(message) {
  els.error.textContent = message || "";
  els.error.hidden = !message;
}

function statusText(s) {
  if (!s.config.host || !s.has_password) return "Not signed in";
  if (s.error) return s.error;
  if (s.syncing && !s.last_sync) return `Connecting to ${s.config.host}…`;
  if (!s.config.chosen) return `Signed in to ${s.config.host}. Nothing is mounted yet.`;
  const mounted = s.shares.filter((x) => x.mounted).length;
  return `${mounted} of ${s.shares.length} shares mounted from ${s.config.host}`;
}

function renderShares() {
  const pickMode = els.modePick.checked;
  // The all-or-some question only makes sense once the shares are known.
  els.modes.hidden = !state.has_password;
  els.chooseHint.hidden = els.modeAll.checked || els.modePick.checked;
  els.shares.replaceChildren();
  if (!state.shares.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = state.has_password
      ? "No shares found yet."
      : "Sign in to see the shares on your server.";
    els.shares.append(li);
    return;
  }
  for (const share of state.shares) {
    const li = document.createElement("li");

    if (pickMode) {
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = picked.has(share.name);
      box.setAttribute("aria-label", `Mount ${share.name}`);
      box.addEventListener("change", () => {
        if (box.checked) picked.add(share.name);
        else picked.delete(share.name);
      });
      li.append(box);
    }

    const dot = document.createElement("span");
    dot.className = "dot" + (share.error ? " err" : share.mounted ? " on" : "");
    li.append(dot);

    const name = document.createElement("div");
    name.className = "name";
    const title = document.createElement("b");
    title.textContent = share.name;
    const detail = document.createElement("small");
    if (share.error) {
      detail.className = "bad";
      detail.textContent = share.error;
    } else if (share.mounted) {
      detail.textContent = `Mounted at ${share.location}`;
    } else {
      detail.textContent = share.comment || "Not mounted";
    }
    name.append(title, detail);
    li.append(name);

    if (state.drive_letters_supported) {
      const cog = document.createElement("button");
      cog.type = "button";
      cog.className = "small cog";
      cog.textContent = "\u2699";
      cog.title = "Choose drive letter";
      cog.setAttribute("aria-label", `Choose drive letter for ${share.name}`);
      cog.setAttribute("aria-expanded", String(openPicker === share.name));
      cog.addEventListener("click", () => {
        openPicker = openPicker === share.name ? null : share.name;
        renderShares();
      });
      li.append(cog);
    }

    if (share.mounted) {
      const open = document.createElement("button");
      open.type = "button";
      open.className = "small";
      open.textContent = "Open";
      open.addEventListener("click", () =>
        invoke("open_share", { name: share.name }).catch(showError)
      );
      li.append(open);
    }
    els.shares.append(li);
    if (state.drive_letters_supported && openPicker === share.name) {
      els.shares.append(letterPicker(share));
    }
  }
}

// The row shown under a share when its cog is clicked.
function letterPicker(share) {
  const key = share.name.toLowerCase();
  const taken = new Set(
    Object.entries(letters)
      .filter(([k]) => k !== key)
      .map(([, v]) => v)
  );
  const li = document.createElement("li");
  li.className = "picker";
  const label = document.createElement("label");
  label.textContent = "Drive letter ";
  const select = document.createElement("select");
  const auto = new Option("Automatic", "");
  select.append(auto);
  for (let code = 90; code >= 68; code--) {
    const letter = String.fromCharCode(code);
    const option = new Option(`${letter}:`, letter);
    option.disabled = taken.has(letter);
    select.append(option);
  }
  select.value = letters[key] || "";
  select.addEventListener("change", () => {
    if (select.value) letters[key] = select.value;
    else delete letters[key];
    note.hidden = false;
  });
  label.append(select);
  const note = document.createElement("small");
  note.textContent = "Click Save to apply.";
  note.hidden = true;
  li.append(label, note);
  return li;
}

function render(next) {
  state = next;
  els.status.textContent = statusText(state);
  els.version.textContent = `v${state.version}`;
  els.sync.disabled = state.syncing || !state.has_password;
  els.signout.disabled = !state.has_password;
  els.password.placeholder = state.has_password ? "Saved; leave blank to keep" : "";

  els.update.hidden = !state.update;
  if (state.update) els.updateText.textContent = `Version ${state.update} is available.`;

  // Form fields are filled once; after that they belong to the user.
  if (!formLoaded) {
    formLoaded = true;
    els.host.value = state.config.host;
    els.username.value = state.config.username;
    els.modeAll.checked = state.config.chosen && state.config.map_all;
    els.modePick.checked = state.config.chosen && !state.config.map_all;
    els.autostart.checked = state.config.autostart;
    els.autoUpdate.checked = state.config.auto_update;
    els.trayIcon.value = state.config.tray_icon === "minimal" ? "minimal" : "color";
    picked = new Set(state.config.selected);
    letters = { ...state.config.drive_letters };
  }
  renderShares();
}

function switchMode() {
  // Switching to "choose" starts from what is mounted now, so nothing
  // changes until a box is ticked or cleared.
  if (els.modePick.checked && picked.size === 0 && state) {
    picked = new Set(state.shares.filter((s) => s.mounted).map((s) => s.name));
  }
  renderShares();
}
els.modeAll.addEventListener("change", switchMode);
els.modePick.addEventListener("change", switchMode);

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("");
  els.save.disabled = true;
  try {
    const next = await invoke("save_settings", {
      input: {
        host: els.host.value,
        username: els.username.value,
        password: els.password.value || null,
        chosen: els.modeAll.checked || els.modePick.checked,
        map_all: els.modeAll.checked,
        selected: [...picked],
        autostart: els.autostart.checked,
        auto_update: els.autoUpdate.checked,
        tray_icon: els.trayIcon.value,
        drive_letters: letters,
      },
    });
    els.password.value = "";
    // Changing server clears the all-or-some choice, so ask again.
    if (!next.config.chosen) {
      els.modeAll.checked = false;
      els.modePick.checked = false;
      picked = new Set();
    }
    render(next);
  } catch (err) {
    showError(String(err));
  } finally {
    els.save.disabled = false;
  }
});

els.sync.addEventListener("click", () => invoke("sync_now"));

els.signout.addEventListener("click", async () => {
  showError("");
  picked = new Set();
  els.modeAll.checked = false;
  els.modePick.checked = false;
  render(await invoke("sign_out"));
});

els.updateBtn.addEventListener("click", async () => {
  els.updateBtn.disabled = true;
  els.updateBtn.textContent = "Installing…";
  try {
    await invoke("install_update");
  } catch (err) {
    showError(`Update failed: ${err}`);
    els.updateBtn.disabled = false;
    els.updateBtn.textContent = "Install and restart";
  }
});

els.checkUpdate.addEventListener("click", async () => {
  els.checkUpdate.disabled = true;
  els.updateResult.textContent = "Checking…";
  try {
    const version = await invoke("check_for_update");
    els.updateResult.textContent = version
      ? `Version ${version} is available.`
      : "You have the latest version.";
  } catch (err) {
    els.updateResult.textContent = `Could not check: ${err}`;
  } finally {
    els.checkUpdate.disabled = false;
  }
});

// Copies a plain-text report (no username or password) for bug reports.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

const diagnosticsBtn = $("copy-diagnostics");
const diagnosticsResult = $("diagnostics-result");
diagnosticsBtn.addEventListener("click", async () => {
  diagnosticsBtn.disabled = true;
  try {
    const report = await invoke("diagnostics");
    diagnosticsResult.textContent = (await copyText(report))
      ? "Copied. Paste it into your bug report."
      : "Could not copy to the clipboard.";
  } catch (err) {
    diagnosticsResult.textContent = `Could not make the report: ${err}`;
  } finally {
    diagnosticsBtn.disabled = false;
  }
});

listen("state", (event) => render(event.payload));
invoke("get_state").then(render);
