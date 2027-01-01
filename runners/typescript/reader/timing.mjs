// The public JS API provides candidate positions, but not the window's
// validity or exclusive end. Compute only those input annotations here.
const index = value => Number.isSafeInteger(value) && value >= 0 && value <= 2**52;

export function timing(log, at) {
  const {beganAt:start,sawUntil:end} = log[at] ?? {};
  if (start === undefined && end === undefined) return {until:at,invalid:false};
  const first = [];
  let low = 0;
  for (let i = 0; i <= at; i++) {
    const idx = log[i]?.idx;
    const next = (first[i-1] ?? -1) + 1;
    first.push(index(idx) ? idx : next);
    if (first[i] < next) low = i;
  }
  // An omitted index can move later until the next explicit anchor. A
  // counter restart leaves the silent tail without a finite upper bound.
  let limit = first[at];
  if (!index(log[at]?.idx)) {
    const next = log.findIndex((row,i) => i > at && index(row?.idx));
    if (next !== -1) limit = log[next].idx - (next - at);
  }
  if (limit < first[at] || !Number.isInteger(start) || start < 0 || start >= limit ||
      (low > 0 && first[low] > start) ||
      (end !== undefined && (!Number.isInteger(end) || end <= start || end > limit))) {
    return {until:at,invalid:true};
  }
  let until = low;
  while (until < at && first[until] < (end ?? start)) until++;
  return {until,invalid:false};
}
