/*
 * File        : web/src/env.d.ts
 * Description : 전역 타입 (빌드 상수, itdice-design의 IDS 객체)
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
declare const __APP_VERSION__: string;

interface ToastOptions {
  tone?: "ok" | "info" | "warn" | "err";
  timeout?: number;
  label?: string;
  action?: { label: string; onClick: () => void };
}

interface Window {
  IDS?: {
    toast(message: string, options?: ToastOptions): void;
    confirm(options: { title: string; message?: string; confirm?: string; tone?: "danger" | "default" }): Promise<boolean>;
    plexus(canvas: HTMLCanvasElement): void;
    setImmersive(on: boolean): void;
  };
}
