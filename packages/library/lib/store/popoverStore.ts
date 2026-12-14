import { create, StoreApi, UseBoundStore } from "zustand"
import { devtools } from "zustand/middleware"
import type { ComponentEditRequest } from "@/utils/componentEdits"

export type PopoverStore = {
  popoverElementId: string | null
  /**
   * Bumped by every explicit open (double-click, Enter, edit button) but not
   * by `retargetPopOverElementId`, so the inspector can tell the two apart.
   */
  popoverRequest: number
  popupEnabled: boolean
  setPopOverElementId: (value: string | null) => void
  /**
   * Points the open inspector at another element. The properties panel calls
   * it when a single other element becomes the selection; in every other
   * selection change it closes the panel with `setPopOverElementId(null)`.
   */
  retargetPopOverElementId: (value: string) => void
  setPopupEnabled: (isPopupEnabled: boolean) => void
  /** A Component edit waiting for the user's confirmation (role change, broken binding). */
  componentEditRequest: ComponentEditRequest | null
  setComponentEditRequest: (request: ComponentEditRequest | null) => void
  reset: () => void
}

type InitialPopoverState = {
  popoverElementId: string | null
  popoverRequest: number
  popupEnabled: boolean
  componentEditRequest: ComponentEditRequest | null
}
const initialPopoverState: InitialPopoverState = {
  popoverElementId: null,
  popoverRequest: 0,
  popupEnabled: true,
  componentEditRequest: null,
}

export const createPopoverStore = (): UseBoundStore<StoreApi<PopoverStore>> =>
  create<PopoverStore>()(
    devtools(
      (set) => ({
        ...initialPopoverState,

        setPopOverElementId: (value: string | null) => {
          set(
            (state) => ({
              popoverElementId: value,
              popoverRequest:
                value === null ? state.popoverRequest : state.popoverRequest + 1,
            }),
            undefined,
            "setPopOverElementId"
          )
        },

        retargetPopOverElementId: (value: string) => {
          set({ popoverElementId: value }, undefined, "retargetPopOverElementId")
        },

        setPopupEnabled: (popupEnabled) => {
          set({ popupEnabled }, undefined, "setPopupEnabled")
        },

        setComponentEditRequest: (componentEditRequest) => {
          set({ componentEditRequest }, undefined, "setComponentEditRequest")
        },

        reset: () => {
          set(initialPopoverState, undefined, "reset")
        },
      }),
      { name: "PopoverStore", enabled: true }
    )
  )
