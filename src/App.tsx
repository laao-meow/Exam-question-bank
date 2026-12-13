import { SyncBadge } from './components/SyncBadge'
import { TEST_SITE } from './lib/testSite'
import { AddQuestions } from './pages/AddQuestions'
import { useEffect, useState } from 'react'
import { Categories } from './pages/Categories'
import { Reviews } from './pages/Reviews'
import { checkGoogleHelper } from './lib/google'
import { uploadMistakes } from './lib/drive'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { Practice } from './pages/Practice'
import { Settings } from './pages/Settings'
import { Stats } from './pages/Stats'
import { useRoute, type Route } from './lib/router'

type Tab = { route: Route; label: string; icon: string; children?: { route: Route; label: string }[] }

/** The tabs in the ☰ menu. A tab with children shows them as a row of smaller tabs at the top of its pages. */
const TABS: Tab[] = [
  { route: 'home', label: 'Home', icon: '⌂' },
  { route: 'review', label: 'Spaced repetition', icon: '↻' },
  {
    route: 'practice', label: 'Exam questions', icon: '▶',
    children: [
      { route: 'practice', label: 'Practice' },
      { route: 'library', label: 'Library' },
      { route: 'add', label: 'Add' },
      { route: 'categories', label: 'Subjects' },
    ],
  },
  { route: 'stats', label: 'Stats', icon: '%' },
  { route: 'settings', label: 'Settings', icon: '⚙' },
]

const tabOf = (route: Route) => TABS.find((t) => t.route === route || t.children?.some((c) => c.route === route)) ?? TABS[0]

export default function App() {
  const route = useRoute()
  const [open, setOpen] = useState(false)
  const tab = tabOf(route)
  // Close the menu on Esc (picking a tab or tapping outside closes it too).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  // Copy waiting mistakes to Google Drive now and then.
  useEffect(() => {
    const run = () => void uploadMistakes()
    // Google connected on another device (through the Supabase helper)? Then use it here too.
    void checkGoogleHelper().then(run)
    const t = setInterval(run, 15 * 60_000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className={`app route-${route}`}>
      <header className="topbar">
        <button className="menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>☰</button>
        <a href="#/home" className="brand"><img src="./favicon-48.png" alt="" width="24" height="24" />514{TEST_SITE && <em className="test-badge">test</em>}</a>
        <a href="#/settings" className="nav-sync"><SyncBadge /></a>
      </header>
      <div className={`drawer-backdrop ${open ? 'open' : ''}`} onClick={() => setOpen(false)} aria-hidden />
      <nav className={`drawer ${open ? 'open' : ''}`} aria-hidden={!open} inert={!open}>
        {TABS.map((t) => (
          <a key={t.label} href={`#/${t.route}`} className={tab === t ? 'active' : ''} onClick={() => setOpen(false)}>
            <span className="nav-icon" aria-hidden>{t.icon}</span>
            <span>{t.label}</span>
          </a>
        ))}
      </nav>
      <main className="main">
        {TEST_SITE && <p className="test-strip">🧪 Test site: syncing and Google are off here</p>}
        {tab.children && (
          <div className="subtabs" role="tablist">
            {tab.children.map((c) => (
              <a key={c.route} href={`#/${c.route}`} role="tab" aria-selected={route === c.route} className={route === c.route ? 'active' : ''}>{c.label}</a>
            ))}
          </div>
        )}
        {route === 'home' && <Home />}
        {route === 'practice' && <Practice />}
        {route === 'library' && <Library />}
        {route === 'settings' && <Settings />}
        {route === 'stats' && <Stats />}
        {route === 'add' && <AddQuestions />}
        {route === 'categories' && <Categories />}
        {route === 'review' && <Reviews />}
      </main>
    </div>
  )
}
