import { create } from "zustand"

/**
 * Whether the pointer used last is a finger. A laptop with a touch screen has a
 * mouse as well, so this follows the pointer in use, not the device or the width
 * of the window; until one is used, the main pointer of the device counts.
 */
export const useIsFinger = create(
  () => window.matchMedia?.("(pointer: coarse)").matches ?? false
)

const follow = ({ pointerType }: PointerEvent) =>
  useIsFinger.setState(pointerType === "touch")
window.addEventListener("pointerdown", follow, true)
window.addEventListener("pointermove", follow, true)
