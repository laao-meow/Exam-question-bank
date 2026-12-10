import { AddQuestions } from './pages/AddQuestions'
import { Categories } from './pages/Categories'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { useRoute, type Route } from './lib/router'

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: 'home', label: 'Home', icon: '⌂' },
  { route: 'library', label: 'Library', icon: '▤' },
  { route: 'add', label: 'Add', icon: '＋' },
  { route: 'categories', label: 'Subjects', icon: '◫' },
]

export default function App() {
  const route = useRoute()
  return (
    <div className={`app route-${route}`}>
      <nav className="nav">
        <span className="brand">Question Bank</span>
        {NAV.map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={route === n.route ? 'active' : ''}>
            <span className="nav-icon" aria-hidden>{n.icon}</span>
            <span>{n.label}</span>
          </a>
        ))}
      </nav>
      <main className="main">
        {route === 'home' && <Home />}
        {route === 'library' && <Library />}
        {route === 'add' && <AddQuestions />}
        {route === 'categories' && <Categories />}
      </main>
    </div>
  )
}
