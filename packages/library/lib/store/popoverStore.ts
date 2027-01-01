import { create, StoreApi, UseBoundStore } from "zustand"
import { devtools } from "zustand/middleware"
import type { ComponentEditRequest } from "@/utils/componentEdits"

export type PopoverStore = {
  popoverElementId: string | null
  /** Bumped by every explicit open (double-click, Enter, edit button). */
  popoverRequest: number
  popupEnabled: boolean
  setPopOverElementId: (value: string | null) => void
  setPopupEnabled: (isPopupEnabled: boolean) => void
  /** A Component edit waiting for the user's confirmation (role change, broken binding). */
  componentEditRequest: ComponentEditRequest | null
  setComponentEditRequest: (request: ComponentEditRequest | null) => void
  /** The class that a finger is linking: the class tapped next is the other end. */
  linkFromId: string | null
  setLinkFromId: (id: string | null) => void
  reset: () => void
}

type InitialPopoverState = {
  popoverElementId: string | null
  popoverRequest: number
  popupEnabled: boolean
  componentEditRequest: ComponentEditRequest | null
  linkFromId: string | null
}
const initialPopoverState: InitialPopoverState = {
  popoverElementId: null,
  popoverRequest: 0,
  popupEnabled: true,
  componentEditRequest: null,
  linkFromId: null,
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

        setPopupEnabled: (popupEnabled) => {
          set({ popupEnabled }, undefined, "setPopupEnabled")
        },

        setComponentEditRequest: (componentEditRequest) => {
          set({ componentEditRequest }, undefined, "setComponentEditRequest")
        },

        setLinkFromId: (linkFromId) => {
          set({ linkFromId }, undefined, "setLinkFromId")
        },

        reset: () => {
          set(initialPopoverState, undefined, "reset")
        },
      }),
      { name: "PopoverStore", enabled: true }
    )
  )
