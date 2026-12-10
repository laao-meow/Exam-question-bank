import { SyncBadge } from './components/SyncBadge'
import { AddQuestions } from './pages/AddQuestions'
import { Categories } from './pages/Categories'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { Practice } from './pages/Practice'
import { Settings } from './pages/Settings'
import { Stats } from './pages/Stats'
import { useRoute, type Route } from './lib/router'

/** `wide: true` items are hidden from the phone's bottom bar (reachable from Home instead). */
const NAV: { route: Route; label: string; icon: string; wide?: boolean }[] = [
  { route: 'home', label: 'Home', icon: '⌂' },
  { route: 'practice', label: 'Practice', icon: '▶' },
  { route: 'library', label: 'Library', icon: '▤' },
  { route: 'stats', label: 'Stats', icon: '%' },
  { route: 'add', label: 'Add', icon: '＋' },
  { route: 'categories', label: 'Subjects', icon: '◫', wide: true },
  { route: 'settings', label: 'Settings', icon: '⚙', wide: true },
]

export default function App() {
  const route = useRoute()
  return (
    <div className={`app route-${route}`}>
      <nav className="nav">
        <span className="brand">Question Bank</span>
        {NAV.map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={`${route === n.route ? 'active' : ''} ${n.wide ? 'wide-only' : ''}`}>
            <span className="nav-icon" aria-hidden>{n.icon}</span>
            <span>{n.label}</span>
          </a>
        ))}
        <a href="#/settings" className="nav-sync"><SyncBadge /></a>
      </nav>
      <main className="main">
        {route === 'home' && <Home />}
        {route === 'practice' && <Practice />}
        {route === 'library' && <Library />}
        {route === 'settings' && <Settings />}
        {route === 'stats' && <Stats />}
        {route === 'add' && <AddQuestions />}
        {route === 'categories' && <Categories />}
      </main>
    </div>
  )
}
