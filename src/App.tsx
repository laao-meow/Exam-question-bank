import { SyncBadge } from './components/SyncBadge'
import { TEST_SITE } from './lib/testSite'
import { Suspense, lazy, useEffect } from 'react'
import { checkGoogleHelper } from './lib/google'
import { uploadMistakes } from './lib/drive'
import { Stats } from './pages/Stats'
import { useRoute, type Route } from './lib/router'

// Stats (the start page) is built in; the other pages load on first use, so the app opens faster.
const pages = {
  practice: () => import('./pages/Practice').then((m) => ({ default: m.Practice })),
  library: () => import('./pages/Library').then((m) => ({ default: m.Library })),
  add: () => import('./pages/AddQuestions').then((m) => ({ default: m.AddQuestions })),
  categories: () => import('./pages/Categories').then((m) => ({ default: m.Categories })),
  settings: () => import('./pages/Settings').then((m) => ({ default: m.Settings })),
}
const Practice = lazy(pages.practice)
const Library = lazy(pages.library)
const AddQuestions = lazy(pages.add)
const Categories = lazy(pages.categories)
const Settings = lazy(pages.settings)

/** The row of tabs at the top of every page. Settings is opened with the ⚙ in the top bar. */
const SUBTABS: { route: Route; label: string }[] = [
  { route: 'stats', label: 'Stats' },
  { route: 'practice', label: 'Practice' },
  { route: 'library', label: 'Library' },
  { route: 'add', label: 'Add' },
  { route: 'categories', label: 'Subjects' },
]

export default function App() {
  const route = useRoute()
  // Copy waiting mistakes to Google Drive now and then.
  useEffect(() => {
    const run = () => void uploadMistakes()
    // Google connected on another device (through the Supabase helper)? Then use it here too.
    void checkGoogleHelper().then(run)
    const t = setInterval(run, 15 * 60_000)
    // Fetch the other pages in the background once the first one is up, so they open instantly and work offline.
    const warm = setTimeout(() => Object.values(pages).forEach((load) => void load().catch(() => undefined)), 2000)
    return () => {
      clearInterval(t)
      clearTimeout(warm)
    }
  }, [])
  return (
    <div className={`app route-${route}`}>
      <header className="topbar">
        <a href="#/settings" className={`settings-btn ${route === 'settings' ? 'active' : ''}`} aria-label="Settings" title="Settings">⚙</a>
        <a href="#/stats" className="brand"><img src="./favicon-48.png" alt="" width="24" height="24" />514{TEST_SITE && <em className="test-badge">test</em>}</a>
        <a href="#/settings" className="nav-sync"><SyncBadge /></a>
      </header>
      <main className="main">
        {TEST_SITE && <p className="test-strip">🧪 Test site: syncing and Google are off here</p>}
        <div className="subtabs" role="tablist">
          {SUBTABS.map((c) => (
            <a key={c.route} href={`#/${c.route}`} role="tab" aria-selected={route === c.route} className={route === c.route ? 'active' : ''}>{c.label}</a>
          ))}
        </div>
        <Suspense fallback={<p className="muted small">Loading…</p>}>
          {route === 'practice' && <Practice />}
          {route === 'library' && <Library />}
          {route === 'settings' && <Settings />}
          {route === 'stats' && <Stats />}
          {route === 'add' && <AddQuestions />}
          {route === 'categories' && <Categories />}
        </Suspense>
      </main>
    </div>
  )
}
