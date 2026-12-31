/*
 * File        : web/src/remote.ts
 * Description : Guacamole 클라이언트를 감싼다. 화면 표시, 키보드·마우스·터치, 크기 맞춤, 클립보드 전송
 * Created     : 2026-12-31
 * Last Updated: 2026-12-31
 */

import type { HangulKey } from "./types";

// Guacamole.Client.State
export const STATE = { IDLE: 0, CONNECTING: 1, WAITING: 2, CONNECTED: 3, DISCONNECTING: 4, DISCONNECTED: 5 } as const;

export interface TokenInfo {
  token: string;
  /** 접속하는 PC의 운영체제 */
  os: "linux" | "windows";
  /** 한/영 키를 원격에 보낼 키 (RDP) */
  hangul_key: HangulKey;
  data_source: string;
  connection_id: string;
  /** 고정 해상도로 접속하는 PC면 그 크기. 없으면 브라우저 창 크기를 따른다 */
  fixed_size: { width: number; height: number; fit: boolean } | null;
}

export type FitMode = "shrink" | "fill" | "actual";

export interface RemoteHandlers {
  state(state: number): void;
  error(code: number, message: string): void;
  clipboard(text: string): void;
  /** 이 PC에서 붙여넣은 글자를 원격으로 보냈다 */
  pasted(text: string): void;
  resize(): void;
}

const CTRL = 0xffe3;
const ALT = 0xffe9;
const DELETE = 0xffff;
const SHIFT = 0xffe1;
// 한/영 키: 브라우저는 key "HangulMode"로 알려 주고(code는 키보드에 따라 AltRight 등) 라이브러리는 Hangul(0xFF31)을 보낸다.
// Guacamole 1.6.0의 RDP 키맵에는 Hangul이 없어 원격에 전달되지 않는다. 그래서 원격 PC의 한/영 전환 키로 설정한 키로 바꿔 보낸다
export const KEYSYM_HANGUL = 0xff31;
export const HANGUL_KEYSYM: Record<Exclude<HangulKey, "none">, number> = { alt_r: 0xffea, ctrl_r: 0xffe4 };
export function isHangulKey(event: Pick<KeyboardEvent, "key">): boolean {
  return event.key === "HangulMode";
}

const PASTE_WAIT_MS = 150; // 붙여넣기 이벤트를 기다리는 시간. 오지 않으면 키만 전달한다
const PASTE_KEY_DELAY_MS = 40; // 원격이 클립보드를 받은 뒤에 붙여넣기 키를 누르게 한다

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
    GUAC_WIDTH: String(info.fixed_size?.width ?? Math.max(width, 320)),
    GUAC_HEIGHT: String(info.fixed_size?.height ?? Math.max(height, 240)),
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
  private pendingPaste: { keysym: number; shift: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
  /** 한/영 키를 보낼 키. 접속 설정(PC)이 정한다 */
  hangulKey: HangulKey = "alt_r";
  private hangulSent: number | null = null; // 지금 누르고 있는 한/영 키를 바꿔 보낸 키 (뗄 때도 같은 키로 보낸다)
  private readonly held = new Set<string>(); // 눌려 있는 Ctrl, Shift (원격에 이미 전달된 것)
  private readonly handlers: RemoteHandlers;

  /**
   * @param focusTarget 키 입력을 받을 요소(tabindex가 있어야 한다)
   * @param mount 원격 화면을 붙일 요소
   */
  constructor(focusTarget: HTMLElement, mount: HTMLElement, handlers: RemoteHandlers) {
    this.handlers = handlers;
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

    // 붙여넣기 단축키는 라이브러리가 기본 동작을 막아 브라우저의 paste 이벤트가 나지 않는다.
    // 그래서 라이브러리보다 먼저 받아서, paste 이벤트로 얻은 글자를 원격 클립보드로 보낸 뒤 키를 전달한다 (권한 팝업이 필요 없다)
    // 라이브러리가 키 이벤트를 캡처 단계에 연결하므로 같은 단계에서 먼저 등록해야 먼저 실행된다
    focusTarget.addEventListener("keydown", this.onKeyDown, true);
    focusTarget.addEventListener("keyup", this.onKeyUp, true);
    focusTarget.addEventListener("paste", this.onPaste);

    // 화면에 포커스가 있을 때만 키 입력을 원격으로 보낸다
    this.keyboard = new Guacamole.Keyboard(focusTarget);
    this.keyboard.onkeydown = (keysym) => {
      this.client.sendKeyEvent(1, keysym === KEYSYM_HANGUL && this.hangulSent !== null ? this.hangulSent : keysym);
      return false;
    };
    this.keyboard.onkeyup = (keysym) => {
      const remap = keysym === KEYSYM_HANGUL ? this.hangulSent : null;
      if (remap !== null) this.hangulSent = null;
      this.client.sendKeyEvent(0, remap ?? keysym);
    };
    focusTarget.addEventListener("blur", this.releaseKeys);
    this.focusTarget = focusTarget;
  }

  private readonly focusTarget: HTMLElement;
  private readonly releaseKeys = () => {
    this.held.clear();
    this.keyboard.reset(); // 눌려 있던 키의 뗌이 여기서 전달되므로, 한/영 표시는 그 뒤에 지운다
    this.hangulSent = null;
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (this.hangulKey !== "none" && isHangulKey(event)) this.hangulSent = HANGUL_KEYSYM[this.hangulKey];
    if (event.key === "Control" || event.key === "Shift") this.held.add(event.code);
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "v") return;
    event.stopImmediatePropagation(); // 기본 동작은 막지 않아야 paste 이벤트가 난다
    if (event.repeat || this.pendingPaste) return;

    this.pendingPaste = {
      keysym: event.key.charCodeAt(0), // 'v', Shift가 눌렸으면 'V'
      shift: event.shiftKey,
      timer: setTimeout(() => this.finishPaste(""), PASTE_WAIT_MS),
    };
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.held.delete(event.code);
  };

  private readonly onPaste = (event: ClipboardEvent) => {
    event.preventDefault();
    this.finishPaste(event.clipboardData?.getData("text/plain") ?? "");
  };

  /** 붙여넣기 키를 누른다. 그 사이에 사용자가 수정키를 먼저 뗐거나 처음부터 안 눌렀으면 여기서 눌렀다 뗀다 */
  private pressPaste(keysym: number, shift: boolean) {
    if (!this.active) return;
    const held = (...codes: string[]) => codes.some((code) => this.held.has(code));
    const extra = [
      ...(!held("ControlLeft", "ControlRight") ? [CTRL] : []),
      ...(shift && !held("ShiftLeft", "ShiftRight") ? [SHIFT] : []),
    ];
    extra.forEach((key) => this.client.sendKeyEvent(1, key));
    this.client.sendKeyEvent(1, keysym);
    this.client.sendKeyEvent(0, keysym);
    extra.reverse().forEach((key) => this.client.sendKeyEvent(0, key));
  }

  private finishPaste(text: string) {
    const pending = this.pendingPaste;
    if (!pending || !this.active) return;
    clearTimeout(pending.timer);
    this.pendingPaste = null;
    if (text) {
      this.sendClipboard(text);
      this.handlers.pasted(text);
    }
    setTimeout(() => this.pressPaste(pending.keysym, pending.shift), text ? PASTE_KEY_DELAY_MS : 0);
  }

  connect(query: string): void {
    this.client.connect(query);
  }

  /**
   * 원격 화면을 영역에 맞춘다.
   * shrink: 영역보다 크면 줄이기만 한다(브라우저 크기를 따라가는 PC). fill: 비율을 지켜 영역에 꽉 차게 늘이고 줄인다. actual: 원래 크기
   */
  fit(width: number, height: number, mode: FitMode): void {
    const w = this.display.getWidth();
    const h = this.display.getHeight();
    if (!w || !h || !width || !height) return;
    const scale = mode === "actual" ? 1 : Math.min(width / w, height / h, mode === "shrink" ? 1 : Infinity);
    this.display.scale(scale);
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
    clearTimeout(this.pendingPaste?.timer);
    this.focusTarget.removeEventListener("keydown", this.onKeyDown, true);
    this.focusTarget.removeEventListener("keyup", this.onKeyUp, true);
    this.focusTarget.removeEventListener("paste", this.onPaste);
    this.focusTarget.removeEventListener("blur", this.releaseKeys);
    this.keyboard.onkeydown = null;
    this.keyboard.onkeyup = null;
    this.keyboard.reset();
    this.client.disconnect();
    this.element.remove();
  }
}
