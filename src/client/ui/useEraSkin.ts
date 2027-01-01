/**
 * React glue for the skin runtime. Every Era-gated surface calls one of these
 * hooks: the first mounted surface applies the stored skin, the last unmount
 * clears `data-era-skin`, so non-Era sessions never carry skin attributes.
 */

import { useEffect, useState } from 'react'
import {
  acquireEraSkin,
  currentEraSkin,
  setEraSkin,
  subscribeEraSkin,
  type EraSkinId,
} from '../skin.ts'

/** Acquire the skin surface for this component's lifetime (no state needed). */
export function useEraSkinSurface(): void {
  useEffect(() => acquireEraSkin(), [])
}

export interface EraSkinControl {
  skin: EraSkinId
  pickSkin: (skin: EraSkinId) => void
}

/** Acquire the surface and expose the current skin + setter for a switcher. */
export function useEraSkinControl(): EraSkinControl {
  const [skin, setSkin] = useState<EraSkinId>(() => currentEraSkin())
  useEffect(() => {
    const release = acquireEraSkin()
    setSkin(currentEraSkin())
    const unsubscribe = subscribeEraSkin(() => { setSkin(currentEraSkin()) })
    return () => {
      unsubscribe()
      release()
    }
  }, [])
  return {
    skin,
    pickSkin: (next: EraSkinId) => { setSkin(setEraSkin(next)) },
  }
}
