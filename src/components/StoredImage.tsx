import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db } from '../db'

/** Shows an image kept in the local `blobs` table. */
export function StoredImage({ id, className, alt = '' }: { id: string; className?: string; alt?: string }) {
  const stored = useLiveQuery(() => db.blobs.get(id), [id])
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!stored) return
    const u = URL.createObjectURL(stored.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [stored])
  if (stored === undefined || !url) return <div className={`img-placeholder ${className ?? ''}`} />
  return <img src={url} className={className} alt={alt} />
}

export function ImageStack({ ids, label }: { ids: string[]; label: string }) {
  return (
    <div className="image-stack">
      {ids.map((id, i) => (
        <StoredImage key={id} id={id} alt={`${label} part ${i + 1}`} />
      ))}
    </div>
  )
}
