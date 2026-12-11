import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Segmented } from '../components/Segmented'
import { getTheme, setTheme, type ThemeChoice } from '../lib/theme'
import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../db'
import { frequencyFactor } from '../lib/weighting'
import { AiSettingsCard } from '../components/AiSettingsCard'
import { GoogleCard } from '../components/GoogleCard'
import { SyncCard } from '../components/SyncCard'
import { Switch } from '../components/Switch'

export function Settings() {
  const settings = useLiveQuery(getSettings, [])
  if (!settings) return null

  // Worked examples so the sliders mean something: 5 recent attempts all like this.
  const example = (lostFrac: number, overFrac: number) => {
    const at = Date.now()
    const attempts = Array.from({ length: 5 }, () => ({
      marksAvailable: 10, marksScored: 10 * (1 - lostFrac),
      secondsAllowed: 450, secondsTaken: 450 * (1 + overFrac), at,
    }))
    return frequencyFactor(attempts as never, settings, at).toFixed(1)
  }

  return (
    <div className="stack narrow">
      <h1>Settings</h1>
      <AppearanceCard />
      <SyncCard />
      <AiSettingsCard />
      <GoogleCard />
      <div className="card stack tight">
        <h2>Google Drive</h2>
        <Switch label="Upload mistakes to Google Drive" checked={settings.driveUpload !== false} onChange={(on) => saveSettings({ driveUpload: on })} />
        <p className="muted small">
          {settings.driveUpload !== false
            ? 'When you lose marks, a copy of the question (with any Pencil writing) is queued for your Google Drive.'
            : 'Off: mistakes (and your writing) are still kept in the app, but are never copied to Google Drive, even if you turn this back on later.'}
          {' '}Connecting Google Drive is coming soon; until then, copies wait in the app.
        </p>
      </div>
      <div className="card stack">
        <h2>How often topics come back</h2>
        <Slider
          label="Lost marks weight"
          hint="How strongly losing marks makes a subcategory and question come back more often."
          value={settings.marksWeight} min={0} max={3} step={0.1}
          format={(v) => `${v.toFixed(1)}×`}
          onChange={(v) => saveSettings({ marksWeight: v })}
        />
        <Slider
          label="Over-time weight"
          hint="How strongly going over the time limit makes it come back more often. Going 100% over (twice the time) counts like losing every mark at 1.0×."
          value={settings.timeWeight} min={0} max={3} step={0.1}
          format={(v) => `${v.toFixed(1)}×`}
          onChange={(v) => saveSettings({ timeWeight: v })}
        />
        <Slider
          label="Old results fade after"
          hint="An attempt this many days old counts half as much as one from today."
          value={settings.halfLifeDays} min={2} max={60} step={1}
          format={(v) => `${v} days`}
          onChange={(v) => saveSettings({ halfLifeDays: v })}
        />
        <div className="examples">
          <p className="muted small">With these settings, a subcategory where you recently…</p>
          <ul className="small">
            <li>always scored full marks on time comes up <strong>{example(0, 0)}×</strong> as often as an untouched one</li>
            <li>lost 25% of marks comes up <strong>{example(0.25, 0)}×</strong></li>
            <li>lost 50% of marks comes up <strong>{example(0.5, 0)}×</strong></li>
            <li>got full marks but took 50% too long comes up <strong>{example(0, 0.5)}×</strong></li>
            <li>lost 50% and took 50% too long comes up <strong>{example(0.5, 0.5)}×</strong></li>
          </ul>
        </div>
        <button className="ghost" onClick={() => saveSettings(DEFAULT_SETTINGS)}>Reset to defaults</button>
      </div>
    </div>
  )
}

function AppearanceCard() {
  const [theme, set] = useState<ThemeChoice>(getTheme)
  return (
    <div className="card stack tight">
      <h2>Appearance</h2>
      <Segmented<ThemeChoice>
        label="Appearance"
        value={theme}
        onChange={(t) => { setTheme(t); set(t) }}
        options={[{ id: 'light', label: '☀ Light' }, { id: 'dark', label: '☾ Dark' }, { id: 'system', label: 'Match system' }]}
      />
      <p className="muted small">“Match system” follows your phone or computer’s own light/dark setting. Saved on this device only.</p>
    </div>
  )
}

function Slider({ label, hint, value, min, max, step, format, onChange }: {
  label: string
  hint: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number) => void
}) {
  return (
    <label className="slider">
      <span className="slider-head"><span>{label}</span><strong>{format(value)}</strong></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="muted small">{hint}</span>
    </label>
  )
}
