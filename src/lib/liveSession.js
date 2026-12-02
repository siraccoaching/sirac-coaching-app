import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Séance en cours et chrono de récupération, gardés sur le téléphone : ils survivent à un changement de page,
// à la fermeture de l'app ou à un rechargement. Le chrono est aussi confié au serveur, qui envoie une
// notification « récup terminée » si l'app n'est pas ouverte à ce moment-là.
const DRAFT_TTL = 12 * 3600 * 1000
const dkey = uid => 'arise-draft:' + uid
const rkey = uid => 'arise-rest:' + uid
const EVT = 'arise-live'

function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
function write(k, v) {
  try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch { /* stockage indisponible */ }
  window.dispatchEvent(new Event(EVT))
}

export function getDraft(uid) {
  const d = uid ? read(dkey(uid)) : null
  if (d && Date.now() - (d.updatedAt || 0) > DRAFT_TTL) { write(dkey(uid), null); return null }
  return d
}
export const saveDraft = (uid, d) => uid && write(dkey(uid), { ...d, updatedAt: Date.now() })
export const clearDraft = uid => uid && write(dkey(uid), null)

export function getRest(uid) {
  const r = uid ? read(rkey(uid)) : null
  if (r && Date.now() - r.endAt > 10 * 60 * 1000) { write(rkey(uid), null); return null }
  return r
}
export function patchRest(uid, patch) { const r = getRest(uid); if (r) write(rkey(uid), { ...r, ...patch }) }

// Démarre (ou relance) le chrono : sur le téléphone + au serveur pour la notification app fermée
export async function startRest(uid, seconds, info = {}) {
  if (!uid || !(seconds > 0)) return
  const endAt = Date.now() + seconds * 1000
  write(rkey(uid), { endAt, seconds, rung: false, ...info })
  await scheduleServer(uid, endAt, info)
}
export async function addRest(uid, extra) {
  const r = getRest(uid); if (!r) return
  const endAt = Math.max(Date.now(), r.endAt) + extra * 1000
  write(rkey(uid), { ...r, endAt, seconds: r.seconds + extra, rung: false })
  await scheduleServer(uid, endAt, r)
}
export async function stopRest(uid) {
  if (!uid) return
  write(rkey(uid), null)
  await cancelServer(uid)
}
async function scheduleServer(uid, endAt, info) {
  try {
    // envoyée 1 s avant la fin : la base vérifie toutes les 3 s, la notification arrive donc à l'heure
    await supabase.from('rest_timers').upsert({ client_id: uid, fire_at: new Date(endAt - 1000).toISOString(), exercise: info.exName || null,
      url: info.url || null, sent: false }, { onConflict: 'client_id' })
  } catch { /* hors ligne : seul le chrono du téléphone fonctionne */ }
}
export async function cancelServer(uid) {
  try { await supabase.from('rest_timers').delete().eq('client_id', uid) } catch { /* hors ligne */ }
}

// État en direct (re-rendu chaque seconde tant qu'un chrono tourne)
export function useLive(uid) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const bump = () => setTick(t => t + 1)
    window.addEventListener(EVT, bump); window.addEventListener('storage', bump)
    document.addEventListener('visibilitychange', bump)
    const iv = setInterval(() => { if (getRest(uid)) bump() }, 500)
    return () => { window.removeEventListener(EVT, bump); window.removeEventListener('storage', bump); document.removeEventListener('visibilitychange', bump); clearInterval(iv) }
  }, [uid])
  const rest = getRest(uid)
  const left = rest ? Math.max(0, Math.ceil((rest.endAt - Date.now()) / 1000)) : 0
  return { draft: getDraft(uid), rest, left }
}

export const fmtClock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// Petit « bip » de fin de récup (l'app doit être ouverte)
export function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return
    const ctx = new AC()
    ;[0, 0.25, 0.5].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination)
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.18)
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2)
    })
    setTimeout(() => ctx.close(), 1200)
  } catch { /* son indisponible */ }
}
