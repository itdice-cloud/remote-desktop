/*
 * File        : web/src/types.ts
 * Description : API 응답 타입 (api/app/routes 와 맞춘다)
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
export type Protocol = "rdp" | "ssh";
/** 운영체제. 접속할 수 있는 방식이 다르다. macOS는 접속 방식(VNC)이 아직 없다 */
export type Os = "linux" | "windows" | "macos";
/** 한/영 키를 원격에 보낼 키. none은 바꾸지 않는다(Hangul 그대로) */
export type HangulKey = "alt_r" | "ctrl_r" | "none";

export interface Me {
  username: string;
  is_admin: boolean;
  /** 로그인할 때 LDAP에서 가져온 정보. 없으면 빈 값 */
  display_name: string;
  email: string;
  employee_number: string;
  groups: string[];
}

export interface MachineSummary {
  id: number;
  name: string;
  os: Os;
  hostname: string;
  protocols: Protocol[];
  wol: boolean;
  /** PC가 켜질 때까지 기다리는 최대 시간(초). WOL이 없으면 null */
  wol_wait: number | null;
  last_connected: string | null;
}

export interface MachineStatus {
  id: number;
  online: boolean;
  protocols: Partial<Record<Protocol, boolean>>;
}

export interface Wol {
  mac: string;
  broadcast: string;
  udp_port: number;
  wait_seconds: number;
}

export interface ProtocolConfig {
  port: number;
  username: string;
  parameters: Record<string, string>;
  /** RDP: 고정 해상도일 때 화면을 창에 맞춰 채운다 */
  fit?: boolean;
  /** RDP: 한/영 키를 보낼 키 */
  hangul_key?: HangulKey;
}

/** GET /api/machines/{id} (관리자). 비밀값은 내용 없이 저장 여부만 온다 */
export interface MachineDetail {
  id: number;
  name: string;
  os: Os;
  hostname: string;
  username: string;
  wol: Wol | null;
  rdp: ProtocolConfig | null;
  ssh: ProtocolConfig | null;
  secrets_set: string[];
}

/** POST/PUT 본문. 비밀값은 생략하면 유지, 빈 문자열이면 삭제 */
export interface MachineInput {
  name: string;
  os: Os;
  hostname: string;
  username: string;
  password?: string;
  wol: Wol | null;
  rdp: { port: number; username: string; password?: string; fit: boolean; hangul_key: HangulKey; parameters: Record<string, string> } | null;
  ssh: {
    port: number;
    username: string;
    password?: string;
    private_key?: string;
    passphrase?: string;
    parameters: Record<string, string>;
  } | null;
}
