/*
 * File        : web/src/guac.d.ts
 * Description : guacamole-common.js(전역 Guacamole)에서 쓰는 부분만 적은 타입
 * Created     : 2026-12-31
 * Last Updated: 2026-12-31
 */
declare namespace Guacamole {
  interface Status {
    code: number;
    message?: string;
  }

  interface MouseState {
    x: number;
    y: number;
    left: boolean;
    middle: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
  }

  interface Display {
    getElement(): HTMLElement;
    getWidth(): number;
    getHeight(): number;
    scale(scale: number): void;
    getScale(): number;
    onresize: ((width: number, height: number) => void) | null;
  }

  class Tunnel {
    onerror: ((status: Status) => void) | null;
  }

  class WebSocketTunnel extends Tunnel {
    constructor(url: string);
  }

  class InputStream {}

  class Client {
    constructor(tunnel: Tunnel);
    onstatechange: ((state: number) => void) | null;
    onerror: ((status: Status) => void) | null;
    onclipboard: ((stream: InputStream, mimetype: string) => void) | null;
    getDisplay(): Display;
    connect(data?: string): void;
    disconnect(): void;
    sendSize(width: number, height: number): void;
    sendKeyEvent(pressed: 0 | 1, keysym: number): void;
    sendMouseState(state: MouseState, applyDisplayScale?: boolean): void;
    createClipboardStream(mimetype: string): InputStream;
  }

  class Mouse {
    constructor(element: Element);
    onEach(events: string[], handler: (event: { state: MouseState }) => void): void;
  }
  namespace Mouse {
    class Touchscreen {
      constructor(element: Element);
      onEach(events: string[], handler: (event: { state: MouseState }) => void): void;
    }
  }

  class Keyboard {
    constructor(element: Element | Document);
    onkeydown: ((keysym: number) => boolean | void) | null;
    onkeyup: ((keysym: number) => void) | null;
    reset(): void;
  }

  class StringReader {
    constructor(stream: InputStream);
    ontext: ((text: string) => void) | null;
    onend: (() => void) | null;
  }

  class StringWriter {
    constructor(stream: InputStream);
    sendText(text: string): void;
    sendEnd(): void;
  }
}
