// Pull-to-refresh starts only from the very top. Inside a list that is already
// scrolled down, a finger moving down is the waiter going back up the list.

type Scrolled = { scrollTop: number; parentElement: Scrolled | null };

export function pullMayStart(target: Scrolled | null): boolean {
  for (let el = target; el; el = el.parentElement) if (el.scrollTop > 0) return false;
  return true;
}
