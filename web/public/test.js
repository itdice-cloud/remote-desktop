/*
 * File        : web/public/test.js
 * Description : 접속 검증용 임시 클라이언트 (로그인, PC 설정, 원격 화면)
 * Created     : 2026-12-07
 * Last Updated: 2026-12-08
 */
"use strict";

const $ = (selector) => document.querySelector(selector);
const message = (text) => { $("#message").textContent = text; };
const show = (id) => ["login", "home", "viewer"].forEach((s) => { $("#" + s).hidden = s !== id; });

// wol-wait-time은 0으로 둔다. guacd 1.6.0은 0보다 크면 패킷을 보내지 않는다 (docs/architecture.md)
const TEMPLATES = {
  rdp: {
    hostname: "", port: "3389", username: "", security: "any", "ignore-cert": "true",
    "disable-auth": "true", width: "1600", height: "900", dpi: "96", "color-depth": "16",
    "force-lossless": "true", cursor: "remote",
    "wol-send-packet": "false", "wol-mac-addr": "",
    "wol-broadcast-addr": "255.255.255.255", "wol-udp-port": "2304", "wol-wait-time": "0",
  },
  ssh: {
    hostname: "", port: "22", username: "", "font-name": "Hack Nerd Font Mono",
    "font-size": "14", scrollback: "1024",
    "wol-send-packet": "false", "wol-mac-addr": "",
    "wol-broadcast-addr": "255.255.255.255", "wol-udp-port": "2304", "wol-wait-time": "0",
  },
};

let user = null;
let session = null; // { client, keyboard }

async function api(method, path, body) {
  const response = await fetch("/api" + path, {
    method,
    headers: { "X-RD-Request": "1", ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : "request_failed";
    if (response.status === 401 && detail === "unauthorized") show("login");
    throw new Error(`${response.status} ${detail}`);
  }
  return data;
}

const run = (task) => async (event) => {
  event?.preventDefault();
  message("");
  try {
    await task(event);
  } catch (error) {
    message(error.message);
  }
};

async function loadHome() {
  user = await api("GET", "/auth/me");
  show("home");
  $("#who").textContent = user.username + (user.is_admin ? " (관리자)" : "");
  $("#admin").hidden = !user.is_admin;

  const machines = await api("GET", "/connections");
  const status = await api("GET", "/status");
  const online = new Map(status.map((s) => [s.id, s.online]));

  $("#machines").replaceChildren(...machines.map((machine) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.textContent = "접속";
    button.onclick = run(() => connect(machine));
    item.append(`${machine.name} [${machine.protocol}] ${online.get(machine.id) ? "켜짐" : "꺼짐"} `, button);
    return item;
  }));

  $("#target").replaceChildren(new Option("새 PC", ""), ...machines.map((m) => new Option(m.name, m.id)));
  await selectTarget();
}

async function selectTarget() {
  if (!user?.is_admin) return;
  const form = $("#editor");
  const id = $("#target").value;
  const detail = id ? await api("GET", `/connections/${id}`) : null;
  form.elements.name.value = detail?.name ?? "";
  form.elements.protocol.value = detail?.protocol ?? "rdp";
  form.elements.parameters.value = JSON.stringify(detail?.parameters ?? TEMPLATES.rdp, null, 2);
  form.elements.password.value = "";
  form.elements.privateKey.value = "";
}

async function save() {
  const form = $("#editor");
  const parameters = JSON.parse(form.elements.parameters.value);
  if (form.elements.password.value) parameters.password = form.elements.password.value;
  if (form.elements.privateKey.value) parameters["private-key"] = form.elements.privateKey.value;
  const body = { name: form.elements.name.value, protocol: form.elements.protocol.value, parameters };
  const id = $("#target").value;
  await api(id ? "PUT" : "POST", id ? `/connections/${id}` : "/connections", body);
  await loadHome();
  message("저장함");
}

async function connect(machine) {
  const { token, data_source: source, connection_id: name } = await api("POST", `/connections/${machine.id}/token`);
  show("viewer");
  $("#state").textContent = "접속 중";

  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const tunnel = new Guacamole.WebSocketTunnel(`${scheme}://${location.host}/tunnel`);
  const client = new Guacamole.Client(tunnel);
  const display = client.getDisplay().getElement();
  $("#screen").replaceChildren(display);

  client.onstatechange = (state) => {
    $("#state").textContent = ["대기", "접속 중", "응답 대기", "연결됨", "끊는 중", "끊김"][state] ?? state;
  };
  const fail = (status) => message(`연결 오류 ${status.code} ${status.message ?? ""}`);
  client.onerror = fail;
  tunnel.onerror = fail;

  client.onclipboard = (stream, mimetype) => {
    if (!mimetype.startsWith("text/")) return;
    const reader = new Guacamole.StringReader(stream);
    let text = "";
    reader.ontext = (chunk) => { text += chunk; };
    reader.onend = () => { $("#clipboard").value = text; };
  };

  const mouse = new Guacamole.Mouse(display);
  mouse.onEach(["mousedown", "mouseup", "mousemove"], (e) => {
    $("#screen").focus();
    client.sendMouseState(e.state);
  });

  // 화면 영역에 포커스가 있을 때만 키 입력을 원격으로 보낸다
  const keyboard = new Guacamole.Keyboard($("#screen"));
  keyboard.onkeydown = (keysym) => { client.sendKeyEvent(1, keysym); return false; };
  keyboard.onkeyup = (keysym) => client.sendKeyEvent(0, keysym);

  session = { client, keyboard };
  const query = new URLSearchParams({
    token,
    GUAC_DATA_SOURCE: source,
    GUAC_ID: name,
    GUAC_TYPE: "c",
    GUAC_WIDTH: String(window.innerWidth - 32),
    GUAC_HEIGHT: String(window.innerHeight - 140),
    GUAC_DPI: "96",
  });
  query.append("GUAC_IMAGE", "image/png");
  query.append("GUAC_IMAGE", "image/jpeg");
  client.connect(query.toString());
  $("#screen").focus();
}

function sendClipboard() {
  if (!session) return;
  const writer = new Guacamole.StringWriter(session.client.createClipboardStream("text/plain"));
  writer.sendText($("#clipboard").value);
  writer.sendEnd();
}

async function disconnect() {
  if (session) {
    session.keyboard.onkeydown = session.keyboard.onkeyup = null;
    session.client.disconnect();
    session = null;
  }
  $("#screen").replaceChildren();
  $("#clipboard").value = "";
  await loadHome();
}

$("#login").onsubmit = run(async (event) => {
  const form = event.target;
  await api("POST", "/auth/login", {
    username: form.elements.username.value,
    password: form.elements.password.value,
  });
  form.reset();
  await loadHome();
});
$("#logout").onclick = run(async () => { await api("POST", "/auth/logout"); show("login"); });
$("#refresh").onclick = run(loadHome);
$("#target").onchange = run(selectTarget);
$("#editor").onsubmit = run(save);
$("#editor").elements.protocol.onchange = (e) => {
  if (!$("#target").value) $("#editor").elements.parameters.value = JSON.stringify(TEMPLATES[e.target.value], null, 2);
};
$("#remove").onclick = run(async () => {
  const id = $("#target").value;
  if (!id) return;
  await api("DELETE", `/connections/${id}`);
  await loadHome();
});
$("#disconnect").onclick = run(disconnect);
$("#clipboard").onchange = sendClipboard;
$("#cad").onclick = () => {
  const keys = [0xffe3, 0xffe9, 0xffff]; // Ctrl, Alt, Delete
  keys.forEach((k) => session?.client.sendKeyEvent(1, k));
  keys.reverse().forEach((k) => session?.client.sendKeyEvent(0, k));
};

loadHome().catch(() => show("login"));
