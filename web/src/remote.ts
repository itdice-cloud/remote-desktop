/*
 * File        : web/src/remote.ts
 * Description : Guacamole 클라이언트를 감싼다. 화면 표시, 키보드·마우스·터치, 크기 맞춤, 클립보드 전송
 * Created     : 2026-12-31
 * Last Updated: 2026-12-31
 */

// Guacamole.Client.State
export const STATE = { IDLE: 0, CONNECTING: 1, WAITING: 2, CONNECTED: 3, DISCONNECTING: 4, DISCONNECTED: 5 } as const;

export interface TokenInfo {
  token: string;
  data_source: string;
  connection_id: string;
}

export interface RemoteHandlers {
  state(state: number): void;
  error(code: number, message: string): void;
  clipboard(text: string): void;
  resize(): void;
}

const CTRL = 0xffe3;
const ALT = 0xffe9;
const DELETE = 0xffff;

function tunnelUrl(): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/tunnel`;
}

/** 터널 연결 매개변수. 크기는 접속할 때 브라우저가 정한다 */
export function connectQuery(info: TokenInfo, width: number, height: number): string {
  const query = new URLSearchParams({
    token: info.token,
    GUAC_DATA_SOURCE: info.data_source,
    GUAC_ID: info.connection_id,
    GUAC_TYPE: "c",
    GUAC_WIDTH: String(Math.max(width, 320)),
    GUAC_HEIGHT: String(Math.max(height, 240)),
    GUAC_DPI: "96",
  });
  query.append("GUAC_IMAGE", "image/png");
  query.append("GUAC_IMAGE", "image/jpeg");
  return query.toString();
}

/**
 * 화면 없이 접속만 시도한다. guacd는 접속할 때 WOL 패킷을 보내므로, 꺼진 PC를 깨우는 데 쓴다.
 * 접속 자체는 실패해도 된다. 돌려주는 함수로 끝낸다.
 */
export function startProbe(info: TokenInfo, width: number, height: number): () => void {
  const client = new Guacamole.Client(new Guacamole.WebSocketTunnel(tunnelUrl()));
  client.onerror = () => {};
  client.connect(connectQuery(info, width, height));
  return () => client.disconnect();
}

export class RemoteScreen {
  private readonly client: Guacamole.Client;
  private readonly tunnel: Guacamole.WebSocketTunnel;
  private readonly keyboard: Guacamole.Keyboard;
  private readonly display: Guacamole.Display;
  private readonly element: HTMLElement;
  private active = true;

  /**
   * @param focusTarget 키 입력을 받을 요소(tabindex가 있어야 한다)
   * @param mount 원격 화면을 붙일 요소
   */
  constructor(focusTarget: HTMLElement, mount: HTMLElement, handlers: RemoteHandlers) {
    this.tunnel = new Guacamole.WebSocketTunnel(tunnelUrl());
    this.client = new Guacamole.Client(this.tunnel);
    this.display = this.client.getDisplay();
    this.element = this.display.getElement();
    mount.replaceChildren(this.element);

    this.client.onstatechange = (state) => this.active && handlers.state(state);
    const fail = (status: Guacamole.Status) => this.active && handlers.error(status.code, status.message ?? "");
    this.client.onerror = fail;
    this.tunnel.onerror = fail;
    this.display.onresize = () => this.active && handlers.resize();

    this.client.onclipboard = (stream, mimetype) => {
      if (!mimetype.startsWith("text/")) return;
      const reader = new Guacamole.StringReader(stream);
      let text = "";
      reader.ontext = (chunk) => {
        text += chunk;
      };
      reader.onend = () => this.active && handlers.clipboard(text);
    };

    // 마우스와 터치. 화면을 줄여서 보여주므로 좌표는 라이브러리가 배율에 맞춰 바꾼다
    const pointer = matchMedia("(pointer: coarse)").matches
      ? new Guacamole.Mouse.Touchscreen(this.element)
      : new Guacamole.Mouse(this.element);
    pointer.onEach(["mousedown", "mouseup", "mousemove"], (event) => {
      focusTarget.focus({ preventScroll: true });
      this.client.sendMouseState(event.state, true);
    });

    // 화면에 포커스가 있을 때만 키 입력을 원격으로 보낸다
    this.keyboard = new Guacamole.Keyboard(focusTarget);
    this.keyboard.onkeydown = (keysym) => {
      this.client.sendKeyEvent(1, keysym);
      return false;
    };
    this.keyboard.onkeyup = (keysym) => this.client.sendKeyEvent(0, keysym);
    focusTarget.addEventListener("blur", this.releaseKeys);
    this.focusTarget = focusTarget;
  }

  private readonly focusTarget: HTMLElement;
  private readonly releaseKeys = () => this.keyboard.reset();

  connect(query: string): void {
    this.client.connect(query);
  }

  /** 원격 화면 크기를 영역에 맞춘다 (원격이 따라오지 못하면 영역에 들어가게 줄인다) */
  fit(width: number, height: number): void {
    const w = this.display.getWidth();
    const h = this.display.getHeight();
    if (!w || !h || !width || !height) return;
    this.display.scale(Math.min(width / w, height / h, 1));
  }

  sendSize(width: number, height: number): void {
    this.client.sendSize(Math.max(width, 320), Math.max(height, 240));
  }

  sendClipboard(text: string): void {
    const writer = new Guacamole.StringWriter(this.client.createClipboardStream("text/plain"));
    writer.sendText(text);
    writer.sendEnd();
  }

  sendCtrlAltDelete(): void {
    const keys = [CTRL, ALT, DELETE];
    keys.forEach((key) => this.client.sendKeyEvent(1, key));
    [...keys].reverse().forEach((key) => this.client.sendKeyEvent(0, key));
  }

  focus(): void {
    this.focusTarget.focus({ preventScroll: true });
  }

  dispose(): void {
    this.active = false;
    this.focusTarget.removeEventListener("blur", this.releaseKeys);
    this.keyboard.onkeydown = null;
    this.keyboard.onkeyup = null;
    this.keyboard.reset();
    this.client.disconnect();
    this.element.remove();
  }
}
