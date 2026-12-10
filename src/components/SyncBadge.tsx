import { useEffect, useState } from 'react'
import { useSyncStatus } from '../lib/sync'

export function SyncBadge({ long }: { long?: boolean }) {
  const s = useSyncStatus()
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  if (s.state === 'off' && !long) return null

  const ago = s.lastSynced ? timeAgo(s.lastSynced) : undefined
  const text = {
    off: 'Sync is off',
    offline: long ? 'Offline. Changes are saved on this device and will sync when you’re back online.' : 'Offline',
    syncing: 'Syncing…',
    synced: long ? `Synced ${ago}` : 'Synced',
    error: long ? 'Sync problem. It will retry automatically.' : 'Sync problem',
  }[s.state]
  const images = s.pendingImages ? ` · ${s.pendingImages} image${s.pendingImages === 1 ? '' : 's'} to go` : ''
  return (
    <span className={`sync-badge sync-${s.state}`} title={s.error ?? (ago ? `Last synced ${ago}` : undefined)}>
      <span className="sync-dot" aria-hidden />
      {text}{long ? images : ''}
    </span>
  )
}

function timeAgo(t: number) {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(t).toLocaleDateString()
}
