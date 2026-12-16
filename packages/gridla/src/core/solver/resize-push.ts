/** Directional resize chains preserve sibling sizes and authored whitespace. */
import {
  boundsInnerBottom,
  boundsInnerRight,
  cloneItems,
  horizontalOverlap,
  itemBottom,
  itemRight,
  rectsViolateGap,
  verticalOverlap,
} from '../geometry'
import { isLocked, type GridBounds, type GridItem } from '../model'

type Direction = 'n' | 's' | 'e' | 'w'

function fits(item: GridItem, bounds: GridBounds): boolean {
  return (
    item.x >= bounds.padding.left &&
    item.y >= bounds.padding.top &&
    itemRight(item) <= boundsInnerRight(bounds) &&
    itemBottom(item) <= boundsInnerBottom(bounds)
  )
}

function distance(item: GridItem, other: GridItem, direction: Direction): number {
  switch (direction) {
    case 's':
      return other.y - itemBottom(item)
    case 'n':
      return item.y - itemBottom(other)
    case 'e':
      return other.x - itemRight(item)
    case 'w':
      return item.x - itemRight(other)
  }
}

function translate<T>(item: GridItem<T>, direction: Direction, amount: number): GridItem<T> {
  return direction === 's' || direction === 'n'
    ? { ...item, y: item.y + (direction === 's' ? amount : -amount) }
    : { ...item, x: item.x + (direction === 'e' ? amount : -amount) }
}

/** Push a whole collision chain along one normal; never shrink or move the active item. */
function pushChain<T>(
  items: GridItem<T>[],
  source: GridItem<T>,
  target: GridItem<T>,
  direction: Direction,
  bounds: GridBounds,
  gap: number,
): GridItem<T>[] | null {
  const next = cloneItems(items).sort(
    (left, right) => distance(source, left, direction) - distance(source, right, direction),
  )
  if (isLocked(target)) return null
  const first = translate(target, direction, gap - distance(source, target, direction))
  if (!fits(first, bounds) || rectsViolateGap(first, source, gap)) return null
  const firstIndex = next.findIndex((item) => item.id === target.id)
  next[firstIndex] = first
  // Sorting is complete; stable indices avoid searching by ID on every step.
  const queue = [firstIndex]
  // Every displacement increases the coordinate in this direction. A finite
  // chain can settle in at most one pass per pair; the guard rejects cycles in
  // malformed, already overlapping inputs without exposing a partial result.
  let remaining = (next.length + 1) ** 2
  while (queue.length) {
    if (--remaining < 0) return null
    const current = next[queue.shift()!]!
    for (let index = 0; index < next.length; index += 1) {
      const item = next[index]!
      if (item.id === current.id || !rectsViolateGap(current, item, gap)) continue
      if (isLocked(item)) return null
      const moved = translate(item, direction, gap - distance(current, item, direction))
      if (!fits(moved, bounds) || rectsViolateGap(moved, source, gap)) return null
      next[index] = moved
      queue.push(index)
    }
  }
  return next
}

/** Move only originally touching chains toward a shrinking edge. */
function followChain<T>(
  items: GridItem<T>[],
  originals: readonly GridItem<T>[],
  original: GridItem<T>,
  active: GridItem<T>,
  direction: Direction,
  amount: number,
  bounds: GridBounds,
  gap: number,
): GridItem<T>[] {
  const following = new Set<string>()
  const queue = [original]
  while (queue.length) {
    const source = queue.shift()!
    for (const item of originals) {
      if (following.has(item.id) || isLocked(item)) continue
      const overlap =
        direction === 's' || direction === 'n'
          ? horizontalOverlap(source, item)
          : verticalOverlap(source, item)
      if (overlap <= 0 || distance(source, item, direction) !== gap) continue
      following.add(item.id)
      queue.push(item)
    }
  }

  // A locked or unrelated wall may stop one branch from following. Contracting
  // the active item is still safe; keep that branch, and any chain it blocks,
  // in place rather than pushing a wall or canceling a harmless contraction.
  let removed = true
  while (removed) {
    removed = false
    for (const item of items) {
      if (!following.has(item.id)) continue
      const moved = translate(item, direction, amount)
      if (
        !fits(moved, bounds) ||
        rectsViolateGap(moved, active, gap) ||
        items.some(
          (other) =>
            other.id !== item.id && !following.has(other.id) && rectsViolateGap(moved, other, gap),
        )
      ) {
        following.delete(item.id)
        removed = true
      }
    }
  }
  return items.map((item) => (following.has(item.id) ? translate(item, direction, amount) : item))
}

export function resizeByPushingNeighbors<T>({
  baseItems,
  original,
  resized,
  bounds,
  gap,
  followOnShrink,
}: {
  baseItems: readonly GridItem<T>[]
  original: GridItem<T>
  resized: GridItem<T>
  bounds: GridBounds
  gap: number
  followOnShrink: boolean
}): GridItem<T>[] | null {
  const changes: [Direction, number][] = [
    ['s', itemBottom(resized) - itemBottom(original)],
    ['n', original.y - resized.y],
    ['e', itemRight(resized) - itemRight(original)],
    ['w', original.x - resized.x],
  ]
  const expanding = changes.filter(([, amount]) => amount > 0).map(([direction]) => direction)
  let remaining = Math.max(32, baseItems.length * 8)
  const solve = (items: GridItem<T>[]): GridItem<T>[] | null => {
    const collision = items
      .filter((item) => rectsViolateGap(resized, item, gap))
      .sort((left, right) => {
        const separation = (item: GridItem<T>) =>
          Math.min(
            ...expanding
              .map((direction) => distance(original, item, direction))
              .filter((value) => value >= 0),
          )
        return separation(right) - separation(left)
      })[0]
    if (!collision) return items
    if (--remaining < 0) return null
    // A diagonal neighbor may be cleared on either expanded axis. Prefer the
    // shorter move, but try the other axis when a wall or bounded edge stops it.
    const directions = expanding
      .filter((direction) => distance(original, collision, direction) >= 0)
      .sort(
        (left, right) => distance(resized, collision, right) - distance(resized, collision, left),
      )
    for (const direction of directions) {
      const pushed = pushChain(items, resized, collision, direction, bounds, gap)
      if (!pushed) continue
      const result = solve(pushed)
      if (result) return result
    }
    return null
  }
  let next = solve(cloneItems(baseItems))
  if (!next) return null
  if (followOnShrink) {
    for (const [direction, amount] of changes) {
      if (amount >= 0) continue
      next = followChain(next, baseItems, original, resized, direction, amount, bounds, gap)
    }
  }
  return baseItems.map((item) => next.find((entry) => entry.id === item.id)!)
}
