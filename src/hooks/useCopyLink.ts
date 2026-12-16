// src/hooks/useCopyLink.ts
// Owns the transient "copied" flag: only flips after a successful write, clears
// its timer on unmount/reset and never leaves a stray timeout behind.
import { useCallback, useEffect, useRef, useState } from 'react'
import { copyTextToClipboard } from '../services/clipboard'

const COPIED_RESET_MS = 2000

export function useCopyLink(resetKey?: string) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  const clearTimer = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimer()
    }
  }, [clearTimer])

  useEffect(() => {
    clearTimer()
    setCopied(false)
  }, [resetKey, clearTimer])

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      const didCopy = await copyTextToClipboard(text)
      if (!didCopy || !mountedRef.current) return false

      setCopied(true)
      clearTimer()
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null
        if (mountedRef.current) setCopied(false)
      }, COPIED_RESET_MS)
      return true
    },
    [clearTimer]
  )

  return { copied, copy }
}
