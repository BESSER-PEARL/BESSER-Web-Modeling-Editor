export const deepEqual = <T>(a: T, b: T): boolean => {
  // Node/edge lists: React Flow keeps unchanged items by reference, so only
  // the changed ones are serialized (a drag step no longer stringifies the
  // whole diagram twice). Same result as comparing the full JSON.
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a === b) return true
    if (a.length !== b.length) return false
    return a.every(
      (item, i) =>
        item === b[i] || JSON.stringify(item) === JSON.stringify(b[i])
    )
  }
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Selection is view state. A shallow comparison also catches a concurrent
 * edit, including removal of an optional field such as parentId. */
export function sameExceptSelection<T extends object>(
  current: readonly T[],
  previous: readonly T[]
): boolean {
  if (current === previous) return true
  if (current.length !== previous.length) return false
  return current.every((item, index) => {
    const before = previous[index]
    if (item === before) return true
    for (const key in item) {
      if (key !== "selected" && item[key] !== before[key]) return false
    }
    for (const key in before) {
      if (key !== "selected" && !(key in item)) return false
    }
    return true
  })
}
