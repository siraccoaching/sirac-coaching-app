import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLive, patchRest, stopRest, cancelServer, beep, fmtClock } from '../lib/liveSession'
import { haptic } from '../lib/fx'

// Bandeau « séance en cours » + chrono de récupération, visible sur toutes les pages client.
// Sonne et vibre à la fin de la récup si l'app est ouverte ; sinon le serveur envoie une notification.
export default function LiveSessionBar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [uid, setUid] = useState(null)
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setUid(data?.session?.user?.id || null)) }, [])
  const { draft, rest, left } = useLive(uid)

  useEffect(() => {
    if (!uid || !rest) return
    const visible = document.visibilityState === 'visible'
    // App ouverte au moment de la fin : pas besoin de notification, l'app sonne elle-même
    if (visible && left <= 2 && !rest.cancelled) { patchRest(uid, { cancelled: true }); cancelServer(uid) }
    if (left === 0 && !rest.rung && visible) {
      patchRest(uid, { rung: true, rungAt: Date.now() })
      if (Date.now() - rest.endAt < 4000) { haptic([200, 100, 200, 100, 300]); beep() }
    }
  }, [uid, rest, left])

  if (!uid) return null
  const onSession = draft && pathname === draft.url
  const done = rest && left === 0
  const bottom = 'calc(64px + var(--sab) - var(--vfix))'

  if (done) return (
    <div role="alert" data-testid="rest-done" className="ios-pop" style={{ position: 'fixed', left: 12, right: 12, bottom, zIndex: 45, display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 16, background: 'linear-gradient(135deg,#34c759,#30b0c7)', color: 'white', boxShadow: '0 8px 24px rgba(0,0,0,.25)' }}>
      <span style={{ fontSize: 24 }}>⏰</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Récup terminée</p>
        <p style={{ margin: 0, fontSize: 13, opacity: .9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Reprends ta série{rest.exName ? ' : ' + rest.exName : ''}</p>
      </div>
      {rest.url && rest.url !== pathname && (
        <button onClick={() => { stopRest(uid); navigate(rest.url) }} style={btn}>Reprendre</button>
      )}
      <button onClick={() => stopRest(uid)} aria-label="Fermer" style={{ ...btn, background: 'rgba(255,255,255,.18)' }}>OK</button>
    </div>
  )

  if (!draft || onSession) return null
  return (
    <button data-testid="live-session" onClick={() => navigate(draft.url)} className="ios-pop"
      style={{ position: 'fixed', left: 12, right: 12, bottom, zIndex: 45, display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', borderRadius: 16, border: 'none', cursor: 'pointer', textAlign: 'left',
        background: 'linear-gradient(135deg,#5e5ce6,#bf5af2)', color: 'white', boxShadow: '0 8px 24px rgba(0,0,0,.25)' }}>
      <span style={{ fontSize: 22 }}>🏋️</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 700, fontSize: 14 }}>Séance en cours</span>
        <span style={{ display: 'block', fontSize: 12, opacity: .9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{draft.sessionName || 'Ta séance'}</span>
      </span>
      {rest && left > 0 && <span data-testid="live-rest" style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>⏱ {fmtClock(left)}</span>}
      <span style={{ fontSize: 13, fontWeight: 600, padding: '6px 10px', borderRadius: 10, background: 'rgba(255,255,255,.2)' }}>Reprendre</span>
    </button>
  )
}

const btn = { border: 'none', borderRadius: 10, padding: '7px 12px', background: 'white', color: '#1c7c3c', fontWeight: 700, fontSize: 13, cursor: 'pointer', flexShrink: 0 }
