import { useState } from 'react'
import { Session } from './practice/Session'
import { Setup } from './practice/Setup'
import { Summary } from './practice/Summary'
import { loadActive, saveActive, type Active, type SessionTotals } from './practice/session'

/** Practice: the start screen, a session in progress (kept across reloads), or the end-of-session summary. */
export function Practice() {
  const [active, setActiveState] = useState<Active | undefined>(loadActive)
  const [summary, setSummary] = useState<SessionTotals>()
  const setActive = (next: Active | undefined) => {
    saveActive(next)
    setActiveState(next)
  }

  if (summary) return <Summary totals={summary} onDone={() => setSummary(undefined)} />
  if (active) {
    return (
      <Session
        active={active}
        setActive={setActive}
        onEnd={(totals) => {
          setActive(undefined)
          setSummary(totals)
        }}
      />
    )
  }
  return <Setup onStart={setActive} />
}
