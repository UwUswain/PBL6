import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { apiList } from './api'
import { useErrorText } from './errors'

/** Rows per page a list offers; the first is the default (Long, 01/01). The API allows up to 100. */
export const PAGE_SIZES = [10, 15, 20]
export const pageSize = (size: string) => (PAGE_SIZES.includes(Number(size)) ? Number(size) : PAGE_SIZES[0])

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

export const pageQuery = (page: string, size: string) => `limit=${pageSize(size)}&offset=${(Math.max(1, Number(page) || 1) - 1) * pageSize(size)}`

/** Page to show when the current one came back empty (rows went away elsewhere): the last one that still has rows. */
export const lastPage = (total: number, size: string) => String(Math.ceil(total / pageSize(size)) || 1)
