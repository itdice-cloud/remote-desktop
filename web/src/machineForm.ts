/*
 * File        : web/src/machineForm.ts
 * Description : PC 추가·수정 폼의 데이터 모델, api 본문 변환, 입력 검사
 * Created     : 2026-12-31
 * Last Updated: 2026-12-31
 */
import type { HangulKey, MachineDetail, MachineInput, Os, Protocol } from "./types";

export interface ProtocolForm {
  enabled: boolean;
  port: number;
  /** 공통 계정과 다른 계정을 쓴다 */
  separate: boolean;
  username: string;
  password: string;
  clearPassword: boolean;
  /** 고급 설정 영역을 펼쳤다 */
  advanced: boolean;
}

export interface MachineForm {
  name: string;
  os: Os;
  hostname: string;
  username: string;
  password: string;
  clearPassword: boolean;
  wolEnabled: boolean;
  wolMac: string;
  wolBroadcast: string;
  wolPort: number;
  /** PC가 켜질 때까지 기다리는 최대 시간(초) */
  wolWait: number;
  wolAdvanced: boolean;
  rdp: ProtocolForm & {
    security: string;
    ignoreCert: boolean;
    disableGfx: boolean;
    resolution: "auto" | "fixed";
    width: number;
    height: number;
    /** 고정 해상도: 창에 맞춰 채운다(true) / 원래 크기로 보여준다(false) */
    fit: boolean;
    /** 한/영 키를 원격에 보낼 키 */
    hangulKey: HangulKey;
    colorDepth: string;
    dpi: string;
  };
  ssh: ProtocolForm & {
    privateKey: string;
    clearKey: boolean;
    passphrase: string;
    fontSize: number;
  };
}

export type FormErrors = Partial<
  Record<"name" | "hostname" | "wolMac" | "wolPort" | "wolWait" | "rdpPort" | "sshPort" | "resolution" | "protocol", string>
>;

export const DEFAULT_WAKE_SECONDS = 120;

export const OS_LABEL: Record<Os, string> = { linux: "Linux", windows: "Windows", macos: "macOS" };
/** 운영체제별로 접속할 수 있는 방식. api의 OS_PROTOCOLS와 같다. macOS는 VNC를 지원할 때 채운다 */
export const OS_PROTOCOLS: Record<Os, Protocol[]> = { linux: ["rdp", "ssh"], windows: ["rdp"], macos: [] };
export const HANGUL_KEY_LABEL: Record<HangulKey, string> = {
  alt_r: "오른쪽 Alt (Alt_R)",
  ctrl_r: "오른쪽 Ctrl (Control_R)",
  none: "바꾸지 않음 (Hangul 그대로)",
};
export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const NAME_RULE = "영문 소문자, 숫자, 하이픈만 쓸 수 있고 하이픈으로 시작할 수 없어요";

/** 이름에 쓸 수 없는 글자(대문자, 공백, 한글 등)와 맨 앞의 하이픈을 지운다 */
export function cleanName(value: string): string {
  return value.replace(/[^a-z0-9-]/g, "").replace(/^-+/, "");
}
const MAC_PATTERN = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;
const HOST_PATTERN = /^[A-Za-z0-9._:-]{1,253}$/;

const flag = (value: string | undefined, fallback: boolean) => (value === undefined ? fallback : value === "true");

export function emptyForm(): MachineForm {
  return {
    name: "",
    os: "linux",
    hostname: "",
    username: "",
    password: "",
    clearPassword: false,
    wolEnabled: false,
    wolMac: "",
    wolBroadcast: "255.255.255.255",
    wolPort: 2304,
    wolWait: DEFAULT_WAKE_SECONDS,
    wolAdvanced: false,
    rdp: {
      enabled: true, port: 3389, separate: false, username: "", password: "", clearPassword: false, advanced: false,
      security: "any", ignoreCert: true, disableGfx: true, resolution: "auto", width: 1920, height: 1080, fit: true, hangulKey: "alt_r", colorDepth: "", dpi: "",
    },
    ssh: {
      enabled: false, port: 22, separate: false, username: "", password: "", clearPassword: false, advanced: false,
      privateKey: "", clearKey: false, passphrase: "", fontSize: 14,
    },
  };
}

export function toForm(detail: MachineDetail): MachineForm {
  const form = emptyForm();
  form.name = detail.name;
  form.os = detail.os;
  form.hostname = detail.hostname;
  form.username = detail.username;
  if (detail.wol) {
    form.wolEnabled = true;
    form.wolMac = detail.wol.mac;
    form.wolBroadcast = detail.wol.broadcast;
    form.wolPort = detail.wol.udp_port;
    form.wolWait = detail.wol.wait_seconds;
    // 기본값이 아닌 값이 있으면 고급 설정을 펼쳐서 보여준다
    form.wolAdvanced = form.wolBroadcast !== "255.255.255.255" || form.wolPort !== 2304 || form.wolWait !== DEFAULT_WAKE_SECONDS;
  }
  const rdp = detail.rdp;
  form.rdp.enabled = rdp !== null;
  if (rdp) {
    const p = rdp.parameters;
    Object.assign(form.rdp, {
      port: rdp.port, separate: rdp.username !== "" || detail.secrets_set.includes("rdp.password"), username: rdp.username,
      security: p.security ?? "any", ignoreCert: flag(p["ignore-cert"], true), disableGfx: flag(p["disable-gfx"], true),
      colorDepth: p["color-depth"] ?? "", dpi: p.dpi ?? "", fit: rdp.fit ?? true, hangulKey: rdp.hangul_key ?? "alt_r",
    });
    if (p.width && p.height) Object.assign(form.rdp, { resolution: "fixed", width: Number(p.width), height: Number(p.height) });
    form.rdp.advanced =
      form.rdp.security !== "any" || !form.rdp.ignoreCert || !form.rdp.disableGfx || form.rdp.colorDepth !== "" || form.rdp.dpi !== "";
  }
  const ssh = detail.ssh;
  form.ssh.enabled = ssh !== null;
  if (ssh) {
    Object.assign(form.ssh, {
      port: ssh.port, separate: ssh.username !== "" || detail.secrets_set.includes("ssh.password"), username: ssh.username,
      fontSize: Number(ssh.parameters["font-size"] ?? 14),
    });
    form.ssh.advanced = form.ssh.fontSize !== 14;
  }
  return form;
}

export function validate(form: MachineForm): FormErrors {
  const errors: FormErrors = {};
  if (!NAME_PATTERN.test(form.name)) errors.name = "영문 소문자, 숫자, 하이픈으로 63자까지 써요";
  if (!HOST_PATTERN.test(form.hostname)) errors.hostname = "IP 주소나 호스트 이름을 입력해 주세요";
  const port = (n: number) => Number.isInteger(n) && n >= 1 && n <= 65535;
  if (form.rdp.enabled && !port(form.rdp.port)) errors.rdpPort = "1~65535 사이로 입력해 주세요";
  if (form.ssh.enabled && !port(form.ssh.port)) errors.sshPort = "1~65535 사이로 입력해 주세요";
  if (form.wolEnabled) {
    if (!MAC_PATTERN.test(form.wolMac)) {
      errors.wolMac = "AA:BB:CC:DD:EE:FF 형식으로 입력해 주세요";
    }
    if (!port(form.wolPort)) {
      errors.wolPort = "1~65535 사이로 입력해 주세요";
      form.wolAdvanced = true; // 오류가 있는 항목은 접혀 있으면 안 보이므로 펼친다
    }
    if (!(Number.isInteger(form.wolWait) && form.wolWait >= 10 && form.wolWait <= 600)) {
      errors.wolWait = "10~600초 사이로 입력해 주세요";
      form.wolAdvanced = true;
    }
  }
  if (form.rdp.enabled && form.rdp.resolution === "fixed") {
    const { width, height } = form.rdp;
    if (!(Number.isInteger(width) && Number.isInteger(height) && width >= 320 && width <= 7680 && height >= 240 && height <= 4320)) {
      errors.resolution = "가로 320~7680, 세로 240~4320 사이로 입력해 주세요";
    }
  }
  const allowed = OS_PROTOCOLS[form.os];
  if (allowed.length === 0) errors.protocol = `${OS_LABEL[form.os]}는 아직 지원하지 않아요`;
  else if (!(form.rdp.enabled && allowed.includes("rdp")) && !(form.ssh.enabled && allowed.includes("ssh"))) {
    errors.protocol = allowed.length > 1 ? "RDP나 SSH 중 하나는 켜야 해요" : "RDP를 켜야 해요";
  }
  return errors;
}

/** 비밀값: 입력했으면 값, 지우기를 눌렀으면 빈 문자열(삭제), 아니면 생략(유지) */
function secret(value: string, clear: boolean): string | undefined {
  return value ? value : clear ? "" : undefined;
}

function withParameters(base: Record<string, string> | undefined, changes: Record<string, string | null>): Record<string, string> {
  const result = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === "") delete result[key];
    else result[key] = value;
  }
  return result;
}

export function toBody(form: MachineForm, base: MachineDetail | null): MachineInput {
  const had = (key: string) => base?.secrets_set.includes(key) ?? false;
  const { rdp, ssh } = form;

  return {
    name: form.name.trim(),
    os: form.os,
    hostname: form.hostname.trim(),
    username: form.username.trim(),
    password: secret(form.password, form.clearPassword),
    wol: form.wolEnabled
      ? { mac: form.wolMac.trim(), broadcast: form.wolBroadcast.trim(), udp_port: form.wolPort, wait_seconds: form.wolWait }
      : null,
    // 운영체제가 받지 않는 접속 방식은 켜져 있어도 보내지 않는다
    rdp: rdp.enabled && OS_PROTOCOLS[form.os].includes("rdp")
      ? {
          port: rdp.port,
          username: rdp.separate ? rdp.username.trim() : "",
          // 다른 계정을 껐으면 저장해 둔 별도 비밀번호는 지운다
          password: rdp.separate ? secret(rdp.password, rdp.clearPassword) : had("rdp.password") ? "" : undefined,
          fit: rdp.fit,
          hangul_key: rdp.hangulKey,
          parameters: withParameters(base?.rdp?.parameters, {
            security: rdp.security,
            "ignore-cert": String(rdp.ignoreCert),
            "disable-gfx": String(rdp.disableGfx),
            "color-depth": rdp.colorDepth,
            dpi: rdp.dpi,
            width: rdp.resolution === "fixed" ? String(rdp.width) : null,
            height: rdp.resolution === "fixed" ? String(rdp.height) : null,
          }),
        }
      : null,
    ssh: ssh.enabled && OS_PROTOCOLS[form.os].includes("ssh")
      ? {
          port: ssh.port,
          username: ssh.separate ? ssh.username.trim() : "",
          password: ssh.separate ? secret(ssh.password, ssh.clearPassword) : had("ssh.password") ? "" : undefined,
          private_key: secret(ssh.privateKey, ssh.clearKey),
          passphrase: ssh.clearKey ? "" : ssh.passphrase || undefined,
          parameters: withParameters(base?.ssh?.parameters, { "font-size": String(ssh.fontSize) }),
        }
      : null,
  };
}

/** 서버가 돌려준 입력 오류 코드를 사용자 문구로 */
export function explainCode(code: string): string {
  const messages: Record<string, string> = {
    name_invalid: "이름은 영문 소문자, 숫자, 하이픈만 쓸 수 있어요",
    hostname_invalid: "주소 형식이 맞지 않아요",
    mac_invalid: "MAC 주소 형식이 맞지 않아요",
    protocol_required: "RDP나 SSH 중 하나는 켜야 해요",
    os_not_supported: "이 운영체제는 아직 지원하지 않아요",
    protocol_not_allowed: "이 운영체제에서는 쓸 수 없는 접속 방식이에요",
    resolution_invalid: "해상도 값이 범위를 벗어났어요",
    parameter_not_allowed: "허용되지 않는 설정이 있어요",
  };
  return messages[code] ?? "입력값을 확인해 주세요";
}
