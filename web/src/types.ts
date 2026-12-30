/*
 * File        : web/src/types.ts
 * Description : API 응답 타입 (api/app/routes 와 맞춘다)
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
export type Protocol = "rdp" | "ssh";

export interface Me {
  username: string;
  is_admin: boolean;
}

export interface MachineSummary {
  id: number;
  name: string;
  hostname: string;
  protocols: Protocol[];
  wol: boolean;
  last_connected: string | null;
}

export interface MachineStatus {
  id: number;
  online: boolean;
  protocols: Partial<Record<Protocol, boolean>>;
}
