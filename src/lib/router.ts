import { useEffect, useState } from 'react'

export type Route = 'practice' | 'library' | 'add' | 'categories' | 'stats' | 'settings'

const ROUTES: Route[] = ['practice', 'library', 'add', 'categories', 'stats', 'settings']

function parse(): Route {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0] as Route
  return ROUTES.includes(r) ? r : 'practice'
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => setRoute(parse())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const go = (r: Route) => {
  location.hash = `/${r}`
}
