/*
 * File        : web/src/time.ts
 * Description : 시각을 "5분 전"처럼 짧게 표시
 * Created     : 2026-12-30
 * Last Updated: 2026-12-30
 */
export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return "기록 없음";
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "방금 전";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}시간 전`;
  if (minutes < 60 * 24 * 30) return `${Math.floor(minutes / 60 / 24)}일 전`;
  return new Date(iso).toLocaleDateString("ko-KR");
}
