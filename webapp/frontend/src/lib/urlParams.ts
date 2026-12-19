import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { apiList } from './api'
import { useErrorText } from './errors'

export const PAGE_SIZE = 20

/** Filters, search and page kept in the address, so a reload or a shared link shows the same list (B6).
 * Values equal to their default are left out of the address. */
export function useUrlParams<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>, push?: boolean) => void] {
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, params.get(k) ?? d])) as T
  const set = (patch: Partial<T>, push = false) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === '' || v === defaults[k]) next.delete(k)
        else next.set(k, v)
      }
      return next
    }, { replace: !push })  // typing replaces the entry; page and filter clicks push one, so Back undoes them
  return [values, set]
}

/** Loads one page of a list. A slower answer to an older filter never overwrites a newer one. */
export function usePaged<T>(path: string) {
  const errText = useErrorText()
  const [data, setData] = useState<{ items: T[]; total: number } | null>(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let stale = false
    setError('')
    apiList<T>(path).then((r) => { if (!stale) setData(r) }).catch((e) => { if (!stale) setError(errText(e)) })
    return () => { stale = true }
  }, [path, tick])  // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, reload: () => setTick((x) => x + 1) }
}

export const pageQuery = (page: string) => `limit=${PAGE_SIZE}&offset=${(Math.max(1, Number(page) || 1) - 1) * PAGE_SIZE}`
