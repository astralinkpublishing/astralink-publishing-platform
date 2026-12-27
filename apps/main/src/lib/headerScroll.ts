// Keep the previous scroll direction and accumulated travel so slow scrolling
// works as reliably as a wheel or touch fling.
export interface HeaderScrollState {
  y: number;
  direction: -1 | 0 | 1;
  travel: number;
  hidden: boolean;
}

export function initialHeaderScroll(y = 0): HeaderScrollState {
  return { y: Math.max(0, y), direction: 0, travel: 0, hidden: false };
}

export function updateHeaderScroll(previous: HeaderScrollState, position: number): HeaderScrollState {
  const y = Math.max(0, position);
  const delta = y - previous.y;
  const direction = delta > 0 ? 1 : delta < 0 ? -1 : previous.direction;
  const travel = direction === previous.direction ? previous.travel + Math.abs(delta) : Math.abs(delta);
  let hidden = previous.hidden;
  if (y < 50) hidden = false;
  else if (direction === 1 && y > 85 && travel > 6) hidden = true;
  else if (direction === -1 && travel > 3) hidden = false;
  return { y, direction, travel, hidden };
}
