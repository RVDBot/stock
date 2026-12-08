// Checkbox selection with shift-click: everything from the previously clicked row up to the
// clicked row gets the clicked row's new state. `order` is the visible order of selectable ids.
export function toggleWithRange(
  order: number[],
  selected: Set<number>,
  clicked: number,
  anchor: number | null,
  shift: boolean,
): Set<number> {
  const to = order.indexOf(clicked)
  if (to < 0) return selected
  const checked = !selected.has(clicked)
  const next = new Set(selected)
  const from = shift && anchor !== null ? order.indexOf(anchor) : -1
  const [start, end] = from >= 0 ? [Math.min(from, to), Math.max(from, to)] : [to, to]
  for (let i = start; i <= end; i++) {
    if (checked) next.add(order[i])
    else next.delete(order[i])
  }
  return next
}
