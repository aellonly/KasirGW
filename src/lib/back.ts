import { onBackButtonPress } from '@tauri-apps/api/app'
import { useEffect, useRef } from 'react'
import { device, isAndroid } from './api'
import { useApp } from './store'

const stack: (() => void)[] = []

/** Tombol kembali HP menutup lapisan teratas dulu. */
export function useBack(active: boolean, close: () => void) {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!active) return
    const fn = () => ref.current()
    stack.push(fn)
    return () => void stack.splice(stack.indexOf(fn), 1)
  }, [active])
}

export const overlayOpen = () => stack.length > 0

export function listenBack() {
  if (!isAndroid) return
  void onBackButtonPress(() => {
    const top = stack.at(-1)
    if (top) return top()
    const { tab, go } = useApp.getState()
    if (tab !== 'pos') return go('pos')
    void device.background()
  })
}
