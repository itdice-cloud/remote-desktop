/*
 * File        : web/src/api.ts
 * Description : api 호출. 세션이 끝나면(401 unauthorized) 등록한 처리기를 부른다
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    /** 입력 오류(422)에서 서버가 알려 준 항목별 메시지 코드 (예: name_invalid) */
    readonly codes: string[] = [],
  ) {
    super(`${status} ${detail}`);
  }
}

function validationCodes(detail: unknown): string[] {
  if (!Array.isArray(detail)) return [];
  return detail
    .map((item) => (typeof item?.msg === "string" ? item.msg.replace(/^Value error, /, "").split(":")[0] : ""))
    .filter(Boolean);
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (handler: () => void) => {
  onUnauthorized = handler;
};

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      // POST/PUT/DELETE는 이 헤더가 있어야 한다 (CSRF 방지)
      headers: { "X-RD-Request": "1", ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network");
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : "request_failed";
    if (response.status === 401 && detail === "unauthorized") onUnauthorized();
    throw new ApiError(response.status, detail, validationCodes(data?.detail));
  }
  return data as T;
}
