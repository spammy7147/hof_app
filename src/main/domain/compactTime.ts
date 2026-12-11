/** 같은 날이면 HH:mm:ss, 다른 날이면 MM/DD HH:mm:ss 형식으로 간결한 시각을 반환한다. */
export function formatCompactTimestamp(
  isoOrMs: string | number | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (isoOrMs == null) return '-';
  if (typeof isoOrMs === 'string' && isoOrMs.trim() === '') return '-';
  const date = new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return typeof isoOrMs === 'string' ? isoOrMs : '-';
  const now = new Date(nowMs);
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? time : `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${time}`;
}
