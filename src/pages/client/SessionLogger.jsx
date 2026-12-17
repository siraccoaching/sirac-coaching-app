import { useState, useEffect } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/hooks'
import { PageLayout, Card } from '../../components/Layout'
import { Dumbbell, Clock, Plus, Trash2, CheckCircle, ChevronDown, ChevronUp, X, History, Info } from 'lucide-react'
import { ExerciseMedia, ExerciseThumb, ExerciseDetailModal } from '../../components/ExerciseDemo'
import FocusMode from '../../components/FocusMode'
import { celebrate, haptic } from '../../lib/fx'
import { Maximize2 } from 'lucide-react'
import { MEASURES, BLOCK_TYPES, measureOf, formatTarget, setHint, fillFromHints, emptySet, rpeLabel, restLabel } from '../../lib/measure'
import { phaseAt, applyWeek } from '../../lib/periodization'
import { buildMaxes, maxFor, percentToKg } from '../../lib/strength'
import { cacheGet, cacheSet, isNetworkError, isOffline, queueSession, updateQueued } from '../../lib/offline'
import { useLive, getDraft, saveDraft, clearDraft, startRest, stopRest, addRest, fmtClock } from '../../lib/liveSession'
import { exerciseKey } from '../../lib/strength'
import { loadExerciseList } from '../../lib/exercises'

// « 8 × 100 kg · 8 × 100 kg · 6 × 105 kg » (4 séries max)
function lastSummary(sets, ex) {
  const u = measureOf(ex).unit || ''
  const parts = sets.slice(0, 4).map(st => [st.reps !== '' && st.reps != null ? st.reps + u : '', st.load ? String(st.load).replace('.', ',') + ' kg' : ''].filter(Boolean).join(' × '))
  return parts.join(' · ') + (sets.length > 4 ? ' …' : '')
}

// Applique un remplacement : même séries / reps / charge, autre exercice (on garde l'original pour revenir)
function applySwap(ex, sw) {
  if (!sw) return ex
  return { ...ex, _orig: { name: ex.name, exercise_id: ex.exercise_id, exercise: ex.exercise }, name: sw.alt_name, exercise_id: sw.alt_exercise_id || null, exercise: sw.alt || null }
}

// Feuille « Changer d'exercice »
function SwapSheet({ ex, onClose, onChoose }) {
  const [lib, setLib] = useState([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadExerciseList().then(setLib).catch(() => {}) }, [])
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const alts = (ex.alternatives || []).filter(a => a?.name && a.name !== ex.name)
  const found = q.trim().length >= 2 ? lib.filter(l => norm(l.name).includes(norm(q))).slice(0, 8) : []
  const pick = async alt => { setBusy(true); await onChoose(ex, alt); setBusy(false) }
  const item = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '11px 12px', border: 'none', borderRadius: 12, background: 'var(--fill)', color: 'var(--label)', fontSize: 15, textAlign: 'left', cursor: 'pointer' }
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1600, background: 'var(--overlay)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }} onClick={onClose}>
      <div data-testid="swap-sheet" onClick={e => e.stopPropagation()} style={{ background: 'var(--card)', width: '100%', maxWidth: 480, borderRadius: '20px 20px 0 0', padding: 16, maxHeight: '80vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
          <h3 style={{ margin: 0, flex: 1, fontSize: 17, fontWeight: 700, color: 'var(--label)' }}>Changer d'exercice</h3>
          <button onClick={onClose} aria-label="Fermer" style={{ border: 'none', background: 'none', color: 'var(--label2)', cursor: 'pointer' }}><X size={18} /></button>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--label2)' }}>Même séries et répétitions. Ton choix est gardé pour les prochaines séances et visible par ton coach.</p>
        {ex._orig && <button data-testid="swap-revert" disabled={busy} onClick={() => pick(null)} style={{ ...item, background: 'var(--accent-soft)', color: 'var(--accent-text)', marginBottom: 10 }}>↩️ Revenir à « {ex._orig.name} »</button>}
        {alts.length > 0 && <>
          <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, color: 'var(--label2)', textTransform: 'uppercase', letterSpacing: '.05em' }}>Alternatives prévues par ton coach</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
            {alts.map(a => <button key={a.name} data-testid="swap-alt" disabled={busy} onClick={() => pick({ name: a.name, exercise_id: a.exercise_id, exercise: lib.find(l => l.id === a.exercise_id) })} style={item}>🔁 {a.name}</button>)}
          </div>
        </>}
        <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, color: 'var(--label2)', textTransform: 'uppercase', letterSpacing: '.05em' }}>Autre exercice</p>
        <input data-testid="swap-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher dans la bibliothèque ou écrire un nom…"
          style={{ width: '100%', boxSizing: 'border-box', border: 'none', borderRadius: 12, background: 'var(--fill)', padding: '11px 12px', fontSize: 16, color: 'var(--label)', marginBottom: 6 }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {found.map(l => <button key={l.id} disabled={busy} onClick={() => pick({ name: l.name, exercise: l })} style={item}>{l.name}</button>)}
          {q.trim().length >= 2 && !found.some(l => norm(l.name) === norm(q)) && (
            <button data-testid="swap-free" disabled={busy} onClick={() => pick({ name: q.trim() })} style={{ ...item, color: 'var(--accent-text)' }}>➕ Utiliser « {q.trim()} »</button>
          )}
        </div>
      </div>
    </div>
  )
}

const inputStyle = {
  WebkitTextFillColor: 'var(--label)',
}
// Série | valeur | charge | RPE | ✓ | supprimer : mêmes colonnes pour l'en-tête et les lignes
const setGrid = { display: 'grid', gridTemplateColumns: '30px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 34px 22px', gap: 6, alignItems: 'center' }
const setGridVbt = { ...setGrid, gridTemplateColumns: '26px minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) minmax(0,1fr) 32px 20px', gap: 4 }

export default function SessionLogger() {
  const { sessionId } = useParams()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  const [sess, setSess] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [openExercises, setOpenExercises] = useState({})
  const [showQuitConfirm, setShowQuitConfirm] = useState(false)
  const [logs, setLogs] = useState({})
  const [sessionNotes, setSessionNotes] = useState('')
  const live = useLive(profile?.id)
  const restHere = live.rest && live.rest.sessionId === sessionId && live.left > 0 ? live.rest : null
  const [resumed, setResumed] = useState(false)
  const [lastInfo, setLastInfo] = useState({})
  const [hasHistory, setHasHistory] = useState(false)
  const [showRPEModal, setShowRPEModal] = useState(false)
  const [focus, setFocus] = useState(false)
  const [completionId, setCompletionId] = useState(null)
  const [rpeValue, setRpeValue] = useState(7)
  const [wellbeingNote, setWellbeingNote] = useState('')
  const [rpeFeeling, setRpeFeeling] = useState(null)
  const [historicalPRs, setHistoricalPRs] = useState({})
  const [sessionPRs, setSessionPRs] = useState([])
  const [demo, setDemo] = useState(null)
  const [swapEx, setSwapEx] = useState(null)   // exercice à remplacer (feuille « Changer d'exercice »)
  const [offlineMode, setOfflineMode] = useState(false)
  const [localId, setLocalId] = useState(null)
  const [savedOffline, setSavedOffline] = useState(false)
  const [weekInfo, setWeekInfo] = useState(null)
  const [maxes, setMaxes] = useState({})
  const [startedAt, setStartedAt] = useState(() => Date.now())
  const [duration, setDuration] = useState('')
  const [throws, setThrows] = useState('')
  const [gps, setGps] = useState({ distance_m: '', hsr_m: '', vmax_kmh: '' })

  useEffect(() => { if (profile?.id) loadSession() }, [sessionId, profile?.id])

  // Séance commencée : gardée sur le téléphone à chaque saisie, pour la reprendre plus tard
  useEffect(() => {
    if (!sess || !profile?.id || showRPEModal) return
    const touched = Object.values(logs).some(l => l?.sets?.some(st => st._done || String(st.reps ?? '') !== '' || String(st.load ?? '') !== '' || String(st.rpe ?? '') !== '')) || sessionNotes || throws
    if (!touched) return
    saveDraft(profile.id, { sessionId, sessionName: sess.name, url: pathname, logs, sessionNotes, throws, gps, startedAt })
  }, [logs, sessionNotes, throws, gps, sess, profile?.id, showRPEModal])

  async function loadSession() {
    let { data, error: sessErr } = isOffline() ? { data: null, error: new Error('offline') } : await supabase
      .from('program_sessions')
      .select('*, program_exercises(*, exercise:exercises(*))')
      .eq('id', sessionId)
      .single()
    if (sessErr && isNetworkError(sessErr)) { data = cacheGet('session:' + sessionId); setOfflineMode(true) }
    else if (data) cacheSet('session:' + sessionId, data)
    // Semaine du programme : la progression prévue pour cette semaine remplace les valeurs de base
    let wi = null
    try {
      const asg = isOffline() ? cacheGet('assign:' + profile.id) : (await supabase.from('program_assignments')
        .select('start_date, assigned_at, program:programs(program_blocks(id, name, order_index, duration_weeks, week_labels))').eq('client_id', profile.id).maybeSingle()).data
      if (asg && !isOffline()) cacheSet('assign:' + profile.id, asg)
      const ph = asg && phaseAt(asg.program?.program_blocks, asg.start_date || asg.assigned_at)
      if (ph?.block && data?.block_id === ph.blockId) wi = ph
    } catch { /* hors ligne */ }
    setWeekInfo(wi)
    if (data?.program_exercises && wi) data = { ...data, program_exercises: data.program_exercises.map(ex => applyWeek(ex, wi.week)) }
    // Remplacements choisis par le joueur (ou son coach) : gardés d'une séance à l'autre
    if (data?.program_exercises?.length) {
      let swaps = null
      if (!isOffline()) {
        const { data: sw, error: swErr } = await supabase.from('exercise_swaps').select('program_exercise_id, alt_name, alt_exercise_id, alt:exercises(*)')
          .eq('client_id', profile.id).in('program_exercise_id', data.program_exercises.map(e => e.id))
        if (!swErr) { swaps = sw || []; cacheSet('swaps:' + sessionId, swaps) }
      }
      if (!swaps) swaps = cacheGet('swaps:' + sessionId) || []
      if (swaps.length) data = { ...data, program_exercises: data.program_exercises.map(ex => applySwap(ex, swaps.find(w => w.program_exercise_id === ex.id))) }
    }
    setSess(data)

    if (data?.program_exercises) {
      let { data: lastComp, error: lcErr } = isOffline() ? { data: null, error: new Error('offline') } : await supabase
        .from('session_completions')
        .select('id, created_at, exercise_logs(exercise_id, exercise_name, set_data, notes)')
        .eq('program_session_id', sessionId)
        .eq('client_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (lcErr && isNetworkError(lcErr)) lastComp = cacheGet('last:' + sessionId)
      else cacheSet('last:' + sessionId, lastComp || null)

      const prevLogs = {}
      if (lastComp?.exercise_logs?.length > 0) {
        setHasHistory(true)
        for (const log of lastComp.exercise_logs) {
          prevLogs[log.exercise_id] = { sets: log.set_data, notes: log.notes }
          if (log.exercise_name) prevLogs['name:' + log.exercise_name] = prevLogs[log.exercise_id]
        }
      }

      const initial = {}
      for (const ex of data.program_exercises.sort((a,b) => a.order_index - b.order_index)) {
        const prev = prevLogs[ex.id] || prevLogs['name:' + ex.name]
        initial[ex.id] = {
          // Cases vides par défaut : la dernière séance / l'objectif s'affichent en gris
          sets: prev?.sets?.length
            ? prev.sets.map(s => emptySet(s))
            : Array.from({ length: ex.sets }, () => emptySet()),
          notes: prev?.notes || '',
        }
        if (ex.order_index === 0) setOpenExercises({ [ex.id]: true })
      }
      // Brouillon d'une séance commencée : on reprend là où le joueur s'était arrêté
      const draft = getDraft(profile.id)
      if (draft?.sessionId === sessionId && draft.logs) {
        for (const [exId, l] of Object.entries(draft.logs)) {
          if (!initial[exId]) continue
          const base = initial[exId].sets
          initial[exId] = { ...l, sets: (l.sets || []).map((st, i) => ({ ...st, _prev: st._prev || base[i]?._prev || base[base.length - 1]?._prev })) }
        }
        setSessionNotes(draft.sessionNotes || ''); setThrows(draft.throws || ''); if (draft.gps) setGps(draft.gps)
        if (draft.startedAt) setStartedAt(draft.startedAt)
        setResumed(true)
      }
      setLogs(initial)
      // Fetch historical max per exercise for PR detection
      if (isOffline()) setMaxes(cacheGet('maxes:' + profile.id) || {})
      if (data.program_exercises?.length > 0 && !isOffline()) {
        const names = data.program_exercises.map(e => e.name)
        const { data: tests } = await supabase.from('performance_tests').select('test_key, value, reps, tested_at').eq('client_id', profile.id).like('test_key', 'rm:%')
        const { data: pastComps } = await supabase
          .from('session_completions').select('id').eq('client_id', profile.id)
        const pastIds = (pastComps || []).map(s => s.id)
        if (pastIds.length > 0) {
          const { data: pastLogs } = await supabase
            .from('exercise_logs').select('exercise_name, library_exercise_id, set_data, exercise:program_exercises(name, exercise_id), completion:session_completions(created_at)')
            .in('completion_id', pastIds)
          applyHistory(data.program_exercises, pastLogs || [])
          const mx = buildMaxes(tests, pastLogs)
          setMaxes(mx); cacheSet('maxes:' + profile.id, mx)
          const maxMap = {}
          for (const log of pastLogs || []) {
            const name = log.exercise?.name || log.exercise_name
            if (!names.includes(name)) continue
            const sets = (log.set_data || []).filter(s => parseFloat(s.load) > 0)
            if (sets.length === 0) continue
            const m = Math.max(...sets.map(s => parseFloat(s.load) || 0))
            if (!maxMap[name] || m > maxMap[name]) maxMap[name] = m
          }
          setHistoricalPRs(maxMap)
        } else {
          const mx = buildMaxes(tests, []); setMaxes(mx); cacheSet('maxes:' + profile.id, mx)
        }
      }
    }
    setLoading(false)
  }

  // Dernières charges du joueur sur chaque exercice (même nom, sinon même exercice de la bibliothèque) :
  // affichées en gris dans les cases et résumées sous le nom de l'exercice
  function applyHistory(exs, pastLogs) {
    const filled = l => (l.set_data || []).filter(st => String(st.reps ?? '') !== '' || String(st.load ?? '') !== '')
    const sorted = pastLogs.filter(l => filled(l).length).sort((a, b) => new Date(b.completion?.created_at || 0) - new Date(a.completion?.created_at || 0))
    const byName = {}, byLib = {}
    for (const l of sorted) {
      const k = exerciseKey(l.exercise?.name || l.exercise_name)
      if (k && !byName[k]) byName[k] = l
      const lib = l.library_exercise_id || l.exercise?.exercise_id
      if (lib && !byLib[lib]) byLib[lib] = l
    }
    const info = {}
    for (const ex of exs) {
      const k = exerciseKey(ex.name)
      // même nom, sinon même exercice de la bibliothèque, sinon variante (« back squat pause » ↔ « back squat »)
      const l = byName[k] || (ex.exercise_id && byLib[ex.exercise_id])
        || sorted.find(x => { const m = exerciseKey(x.exercise?.name || x.exercise_name); return m.length > 4 && k.length > 4 && (k.startsWith(m) || m.startsWith(k)) })
      if (l) info[ex.id] = { sets: filled(l), at: l.completion?.created_at }
    }
    setLastInfo(info)
    setLogs(cur => {
      const out = { ...cur }
      for (const [exId, { sets }] of Object.entries(info)) {
        if (!out[exId]) continue
        out[exId] = { ...out[exId], sets: out[exId].sets.map((st, i) => {
          const p = sets[i] || sets[sets.length - 1]
          return { ...st, _prev: { reps: p.reps || '', load: p.load || '', rpe: p.rpe || '' } }
        }) }
      }
      return out
    })
  }

  // Changer d'exercice : alternative du coach, exercice de la bibliothèque ou retour à l'exercice prévu
  async function chooseSwap(ex, alt) {
    const orig = ex._orig || { name: ex.name, exercise_id: ex.exercise_id, exercise: ex.exercise }
    if (!alt) {
      const { error } = await supabase.from('exercise_swaps').delete().eq('client_id', profile.id).eq('program_exercise_id', ex.id)
      if (error) { alert('Erreur : ' + error.message); return }
      setSess(s => ({ ...s, program_exercises: s.program_exercises.map(e => e.id === ex.id ? { ...e, ...orig, _orig: undefined } : e) }))
    } else {
      const row = { client_id: profile.id, program_exercise_id: ex.id, alt_name: alt.name.slice(0, 120), alt_exercise_id: alt.exercise?.id || alt.exercise_id || null, updated_at: new Date().toISOString() }
      const { error } = await supabase.from('exercise_swaps').upsert(row, { onConflict: 'client_id,program_exercise_id' })
      if (error) { alert('Erreur : ' + error.message); return }
      setSess(s => ({ ...s, program_exercises: s.program_exercises.map(e => e.id === ex.id ? applySwap({ ...e, ...orig, _orig: undefined }, { ...row, alt: alt.exercise || null }) : e) }))
    }
    haptic(12); setSwapEx(null)
  }

  function updateSet(exId, setIdx, field, value) {
    setLogs(l => ({ ...l, [exId]: { ...l[exId], sets: l[exId].sets.map((s, i) => i === setIdx ? { ...s, [field]: value } : s) } }))
  }
  function completeSet(exId, setIdx) {
    const ex = (sess?.program_exercises || []).find(e => e.id === exId)
    setLogs(l => ({ ...l, [exId]: { ...l[exId], sets: l[exId].sets.map((s, i) => i === setIdx ? { ...fillFromHints(ex, s), _done: true } : s) } }))
  }
  function addSet(exId) {
    setLogs(l => {
      const sets = l[exId].sets
      const last = sets[sets.length - 1]
      return { ...l, [exId]: { ...l[exId], sets: [...sets, emptySet(last && (last.reps || last.load) ? last : last?._prev)] } }
    })
  }
  function removeSet(exId, setIdx) {
    setLogs(l => ({ ...l, [exId]: { ...l[exId], sets: l[exId].sets.filter((_, i) => i !== setIdx) } }))
  }
  function updateExNotes(exId, val) {
    setLogs(l => ({ ...l, [exId]: { ...l[exId], notes: val } }))
  }
  function startTimer(seconds, exName) {
    startRest(profile?.id, seconds, { exName, sessionId, url: pathname, sessionName: sess?.name })
  }
  function quitSession() {
    clearDraft(profile?.id); stopRest(profile?.id)
    navigate('/client/program', { replace: true })
  }

  async function handleComplete() {
    setSaving(true)
    const exercises = sess.program_exercises.sort((a,b) => a.order_index - b.order_index)
    const buildLogs = cid => exercises
      .filter(ex => logs[ex.id]?.sets?.length > 0)
      .map(ex => ({ ...(cid ? { completion_id: cid } : {}), exercise_id: ex.id, library_exercise_id: ex.exercise_id || null, exercise_name: ex.name, set_data: logs[ex.id].sets.map(({ _prev, ...st }) => ({ ...st, measure: ex.measure || 'reps' })), notes: logs[ex.id].notes || '' }))

    const mins = Math.max(1, Math.min(300, Math.round((Date.now() - startedAt) / 60000)))
    setDuration(String(mins))
    const completion = { program_session_id: sessionId, client_id: profile.id, notes: sessionNotes, duration_minutes: mins,
      throws: throws ? Number(throws) : null, phase_week: weekInfo?.globalWeek || null }
    let comp = null, compErr = null
    if (!isOffline()) ({ data: comp, error: compErr } = await supabase.from('session_completions').insert(completion).select().single())
    let logsToInsert
    if (isOffline() || (compErr && isNetworkError(compErr))) {
      // Pas de réseau : la séance est gardée sur le téléphone et sera envoyée au retour du réseau
      const lid = 'local-' + Date.now()
      logsToInsert = buildLogs(null)
      queueSession({ localId: lid, completion, logs: logsToInsert, rating: null })
      setLocalId(lid); setSavedOffline(true)
    } else if (compErr) {
      alert('Erreur: ' + compErr.message); setSaving(false); return
    } else {
      logsToInsert = buildLogs(comp.id)
      if (logsToInsert.length > 0) {
        const { error: logErr } = await supabase.from('exercise_logs').insert(logsToInsert)
        if (logErr) console.error('Log error:', logErr)
      }
    }
    // Detect PRs
    const newPRs = []
    for (const log of logsToInsert) {
      const doneSets = (log.set_data || []).filter(s => s._done !== false && parseFloat(s.load) > 0)
      if (doneSets.length === 0) continue
      const maxLoad = Math.max(...doneSets.map(s => parseFloat(s.load) || 0))
      const prevMax = historicalPRs[log.exercise_name] || 0
      if (maxLoad > prevMax) {
        const exName = log.exercise_name || 'Exercice'
        newPRs.push({ name: exName, load: maxLoad, prev: prevMax })
      }
    }
    if (newPRs.length > 0) setSessionPRs(newPRs)
    clearDraft(profile.id); stopRest(profile.id)
    setFocus(false)
    celebrate({ big: newPRs.length > 0 })
    setCompletionId(comp?.id || null)
    setShowRPEModal(true)
  }

  async function submitRPE() {
    const g = Object.fromEntries(Object.entries(gps).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(String(v).replace(',', '.'))]))
    const rating = { rpe_session: rpeValue, wellbeing_note: wellbeingNote, session_rating: { feeling: rpeFeeling },
      duration_minutes: Number(duration) || null, ...(Object.keys(g).length ? { gps: g } : {}) }
    if (localId) updateQueued(localId, { rating })
    else if (completionId) {
      await supabase.from('session_completions').update(rating).eq('id', completionId)
    }
    navigate('/client/program', { replace: true })
  }

  // « Passer » : on garde quand même la durée et le ressenti (sans RPE, la charge n'est pas comptée)
  async function skipRPE() {
    const rating = { duration_minutes: Number(duration) || null, ...(rpeFeeling ? { session_rating: { feeling: rpeFeeling } } : {}) }
    if (localId) updateQueued(localId, { rating })
    else if (completionId) await supabase.from('session_completions').update(rating).eq('id', completionId)
    navigate('/client/program', { replace: true })
  }

  function getYoutubeEmbedUrl(url) {
    if (!url) return null
    const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/)
    if (match) return `https://www.youtube.com/embed/${match[1]}?rel=0&modestbranding=1`
    const vimeoMatch = url.match(/vimeo\.com\/(\d+)/)
    if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`
    return null
  }

  if (loading) return (
    <PageLayout title="Séance" back="/client/program">
      <div className="p-4 space-y-3">{[1,2,3].map(i => <div key={i} className="h-32 bg-dark-800 rounded-2xl animate-pulse" />)}</div>
    </PageLayout>
  )
  if (!sess) return <PageLayout title="Séance" back="/client/program"><div className="p-4 text-gray-500 text-sm">Séance introuvable.</div></PageLayout>

  const exercises = (sess.program_exercises || []).sort((a,b) => a.order_index - b.order_index)

  return (
    <PageLayout title={sess.name} back="/client/program">
      <div className="p-4 pb-10 space-y-4">

        {weekInfo && (
          <div data-testid="week-banner" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 14, background: 'var(--accent-soft)', color: 'var(--accent-text)', fontSize: 14, fontWeight: 600 }}>
            📅 {weekInfo.block.name} · semaine {weekInfo.week}/{weekInfo.weeks}{weekInfo.label ? ` · ${weekInfo.label}` : ''}
          </div>
        )}
        {offlineMode && (
          <div data-testid="offline-banner" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderRadius: 14, background: 'rgba(255,149,0,0.14)', color: 'var(--orange-text)', fontSize: 14 }}>
            📶 Pas de réseau : tu peux faire ta séance, elle sera envoyée à ton coach dès que tu retrouves du réseau.
          </div>
        )}
        <button onClick={() => setFocus(true)} data-testid="focus-btn"
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, border: 'none', borderRadius: 16, padding: '14px 0', fontSize: 16, fontWeight: 700, color: 'white', cursor: 'pointer', background: 'linear-gradient(135deg,#5e5ce6,#8b5cf6)', boxShadow: '0 8px 22px rgba(94,92,230,.3)' }}>
          <Maximize2 size={18} /> Mode focus · une série à la fois
        </button>

        {hasHistory && (
          <div className="flex items-center gap-2 bg-brand-600/10 border border-brand-500/20 rounded-2xl px-3 py-2.5">
            <History size={13} className="text-brand-400 flex-shrink-0" />
            <p className="text-brand-300 text-xs">En gris : tes valeurs de la dernière séance. Valide ✓ pour les reprendre.</p>
          </div>
        )}

        {sess.notes && (
          <Card className="p-3">
            <p className="text-gray-400 text-sm">{sess.notes}</p>
          </Card>
        )}

        {resumed && (
          <div data-testid="resumed-banner" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 14, background: 'rgba(52,199,89,0.14)', color: 'var(--green-text)', fontSize: 14, fontWeight: 600 }}>
            ↩️ Séance reprise là où tu t'étais arrêté
          </div>
        )}

        {restHere && (
          <div className="sticky top-0 z-10 bg-brand-600/90 backdrop-blur-sm rounded-2xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock size={16} className="text-label" />
              <span className="text-label text-sm font-semibold">Récupération</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-label text-xl font-bold tabular-nums">
                <span data-testid="rest-clock">{fmtClock(live.left)}</span>
              </span>
              <button onClick={() => addRest(profile?.id, 15)} className="text-white/80 text-xs underline">+15 s</button>
              <button onClick={() => stopRest(profile?.id)} className="text-white/70 text-xs underline">Stop</button>
            </div>
          </div>
        )}

        {exercises.map((ex) => {
          const exLog = logs[ex.id] || { sets: [], notes: '' }
          const isOpen = openExercises[ex.id]
          const embedUrl = getYoutubeEmbedUrl(ex.video_url)
          const bt = BLOCK_TYPES[ex.block_type]
          const mx = maxFor(maxes, ex)
          const kg = percentToKg(ex.load, mx?.value)
          const kgLow = (kg.match(/[\d,]+/) || [''])[0].replace(',', '.')
          const vbt = !!ex.track_velocity
          const grid = vbt ? setGridVbt : setGrid
          return (
            <Card key={ex.id} className="overflow-hidden" style={bt ? { borderLeft: `4px solid ${bt.color}` } : undefined}>
              <div role="button" tabIndex={0} onClick={() => setOpenExercises(oe => ({ ...oe, [ex.id]: !oe[ex.id] }))}
                className="w-full p-3 text-left cursor-pointer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  {ex.exercise?.images?.length ? <ExerciseThumb exercise={ex.exercise} size={40} /> : (
                  <div className="w-9 h-9 bg-brand-600/20 rounded-lg flex items-center justify-center flex-shrink-0">
                    <Dumbbell size={15} className="text-brand-400" />
                  </div>)}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {bt && <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: bt.color, textTransform: 'uppercase', letterSpacing: '.04em' }}>{bt.emoji} {bt.label}</p>}
                    <p className="text-label font-semibold" style={{ fontSize: 15, lineHeight: 1.25, margin: 0 }}>{ex.name}</p>
                    <p className="text-gray-500 text-xs" style={{ margin: '2px 0 0' }}>
                      {formatTarget(ex)}
                      {ex.load ? ` @ ${ex.load}` : ''}
                      {rpeLabel(ex) ? ` · RPE ${rpeLabel(ex)}` : ''}
                    </p>
                    {kg && <p data-testid="kg-target" style={{ margin: '3px 0 0', fontSize: 13, fontWeight: 700, color: 'var(--accent-text)' }}>≈ {kg} <span style={{ fontWeight: 500, color: 'var(--label2)', fontSize: 11 }}>(1RM {mx.value} kg · {mx.source})</span></p>}
                    {ex.week_note && <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--orange-text)' }}>{ex.week_note}</p>}
                    {lastInfo[ex.id] && <p data-testid="last-time" style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--label2)' }}>🕘 Dernière fois{lastInfo[ex.id].at ? ' (' + new Date(lastInfo[ex.id].at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ')' : ''} : {lastSummary(lastInfo[ex.id].sets, ex)}</p>}
                  </div>
                  {isOpen ? <ChevronUp size={16} className="text-gray-500 flex-shrink-0" /> : <ChevronDown size={16} className="text-gray-500 flex-shrink-0" />}
                </div>
                {ex._orig && <p data-testid="swapped-note" style={{ margin: 0, fontSize: 12, color: 'var(--label2)' }}>🔁 Remplace « {ex._orig.name} »</p>}
                {(
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(ex.video_url || ex.exercise) && (
                      <span role="button" tabIndex={0} onClick={e => { e.stopPropagation(); setDemo({ ...(ex.exercise || {}), name: ex.exercise?.name || ex.name, video_url: ex.video_url || ex.exercise?.video_url }) }}
                        className="flex items-center gap-1 text-brand-400 text-xs px-2.5 py-1 rounded-full border border-brand-500/30">
                        <Info size={11} />Démo
                      </span>
                    )}
                    {(ex.rest_seconds > 0 || ex.rest_text) && (
                      <button onClick={e => { e.stopPropagation(); if (ex.rest_seconds > 0) startTimer(ex.rest_seconds, ex.name) }}
                        className="flex items-center gap-1 text-gray-500 text-xs px-2.5 py-1 rounded-full border border-contrast/10">
                        <Clock size={11} />Récup {restLabel(ex)}
                      </button>
                    )}
                    {ex.tempo && <span className="flex items-center gap-1 text-gray-500 text-xs px-2.5 py-1 rounded-full border border-contrast/10">⏱ Tempo {ex.tempo}</span>}
                    {!offlineMode && (
                      <button data-testid="swap-btn" onClick={e => { e.stopPropagation(); setSwapEx(ex) }}
                        className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border border-contrast/10" style={{ color: 'var(--accent-text)' }}>
                        🔁 {ex._orig ? 'Changer / revenir' : (ex.alternatives?.length ? `Alternatives (${ex.alternatives.length})` : "Changer d'exercice")}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isOpen && (
                <div className="px-3 pb-3 space-y-3">
                  {ex.notes && <p className="text-gray-500 text-xs italic">{ex.notes}</p>}
                  {(embedUrl || ex.exercise?.images?.length > 0) && (
                    <ExerciseMedia exercise={{ ...(ex.exercise || {}), name: ex.name, video_url: ex.video_url || ex.exercise?.video_url }} height={180} />
                  )}
                  <div style={{ ...grid, padding: '0 2px' }}>
                    {['Série', measureOf(ex).col, 'Kg', 'RPE', ...(vbt ? ['m/s'] : []), '', ''].map((h, hi) => (
                      <p key={hi} className="text-gray-500 text-xs text-center" style={{ margin: 0 }}>{h}</p>
                    ))}
                  </div>
                  {exLog.sets.map((set, si) => (
                    <div key={si} style={grid}>
                      <div className="h-8 bg-dark-700 rounded-md flex items-center justify-center">
                        <span className="text-gray-500 text-xs">{si + 1}</span>
                      </div>
                      {['reps', 'load', 'rpe', ...(vbt ? ['velocity'] : [])].map(field => (
                        <input key={field}
                          value={set[field] ?? ''}
                          onChange={e => updateSet(ex.id, si, field, e.target.value)}
                          placeholder={setHint(ex, set, field) || (field === 'load' && kgLow) || '—'}
                          inputMode="decimal"
                          aria-label={(field === 'reps' ? measureOf(ex).long : field === 'load' ? 'Charge' : field === 'velocity' ? 'Vitesse (m/s)' : 'RPE') + ' série ' + (si + 1)}
                          style={inputStyle}
                          className="hint-input min-w-0 w-full bg-dark-700 border border-contrast/10 rounded-lg px-1 py-2 text-label text-sm text-center focus:outline-none focus:border-brand-500"
                        />
                      ))}
                      <button onClick={() => { haptic(12); completeSet(ex.id, si); if (ex.rest_seconds > 0) startTimer(ex.rest_seconds, ex.name) }} aria-label={'Valider la série ' + (si + 1)}
                        className={`h-8 rounded-md flex items-center justify-center transition-colors ${set._done ? 'bg-green-500/20 text-green-400' : 'bg-dark-700 text-gray-500'}`}>
                        <CheckCircle size={15} />
                      </button>
                      {exLog.sets.length > 1 ? (
                        <button onClick={() => removeSet(ex.id, si)} aria-label={'Supprimer la série ' + (si + 1)} className="h-8 flex items-center justify-center text-gray-500 hover:text-red-400">
                          <Trash2 size={13} />
                        </button>
                      ) : <span />}
                    </div>
                  ))}
                  <button onClick={() => addSet(ex.id)}
                    className="w-full py-1.5 border border-dashed border-contrast/10 rounded-lg text-gray-600 text-xs hover:text-brand-400 hover:border-brand-500/30 transition-colors flex items-center justify-center gap-1">
                    <Plus size={11} /> Ajouter une série
                  </button>
                  <input value={exLog.notes} onChange={e => updateExNotes(ex.id, e.target.value)}
                    placeholder="Notes sur cet exercice..."
                    style={inputStyle}
                    className="w-full bg-dark-700 border border-contrast/10 rounded-lg px-3 py-2 text-label placeholder-gray-600 text-xs focus:outline-none focus:border-brand-500" />
                </div>
              )}
            </Card>
          )
        })}

        {exercises.some(e => /lancer|passe/i.test(e.name) && !/med-?ball/i.test(e.name)) && (
          <Card className="p-3">
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: 'var(--label)', fontWeight: 600 }}>
              🏈 Lancers effectués
              <input data-testid="throws-input" value={throws} onChange={e => setThrows(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" placeholder="0"
                style={{ ...inputStyle, width: 90, marginLeft: 'auto', textAlign: 'center', background: 'var(--fill)', border: 'none', borderRadius: 10, padding: '8px 10px', fontSize: 16 }} />
            </label>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--label2)' }}>Volume de lancers compté à chaque séance (suivi par ton coach).</p>
          </Card>
        )}

        <Card className="p-3">
          <p className="text-gray-400 text-xs mb-2 font-medium">Notes de séance</p>
          <textarea value={sessionNotes} onChange={e => setSessionNotes(e.target.value)}
            placeholder="Comment s'est passée la séance ?"
            rows={3} style={inputStyle}
            className="w-full bg-dark-800 border border-contrast/10 rounded-xl px-3 py-2 text-label placeholder-gray-600 text-sm focus:outline-none focus:border-brand-500 resize-none" />
        </Card>

        <button onClick={handleComplete} disabled={saving}
          className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white font-semibold py-4 rounded-2xl transition-colors flex items-center justify-center gap-2">
          <CheckCircle size={18} />
          {saving ? 'Enregistrement...' : 'Terminer la séance'}
        </button>

        <button onClick={() => setShowQuitConfirm(true)}
          className="w-full border border-contrast/10 text-gray-500 hover:text-red-400 hover:border-red-500/30 text-sm py-3 rounded-2xl transition-colors">
          Abandonner la séance
        </button>

        
      {showRPEModal && (
        <div style={{position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', zIndex:1000, display:'flex', alignItems:'flex-end', justifyContent:'center'}}>
          <div style={{background:'var(--card)', borderRadius:'24px 24px 0 0', padding:'28px 20px 40px', width:'100%', maxWidth:480, maxHeight:'92vh', overflowY:'auto'}}>
            <h3 style={{margin:'0 0 6px', fontSize:20, fontWeight:700, textAlign:'center', color:'var(--label)'}}>Séance terminée ! 🎉</h3>
            {savedOffline && <p data-testid="saved-offline" style={{margin:'0 0 10px', fontSize:13, textAlign:'center', color:'var(--orange-text)'}}>📶 Enregistrée sur ton téléphone. Elle partira toute seule au retour du réseau.</p>}
            <p style={{margin:'0 0 16px', fontSize:14, color:'var(--label2)', textAlign:'center'}}>Comment tu te sens ?</p>
            {sessionPRs.length > 0 && (
              <div className="ios-pop" style={{background:'linear-gradient(135deg,#f59e0b22,#ef444422)', border:'1px solid #f59e0b44', borderRadius:12, padding:'12px 14px', marginBottom:16}}>
                <p style={{margin:'0 0 8px', fontSize:13, fontWeight:700, color:'var(--orange-text)', textAlign:'center'}}><span style={{fontSize:28, display:'block'}}>🏆</span>Nouveau{sessionPRs.length > 1 ? 'x' : ''} PR !</p>
                {sessionPRs.map((pr, i) => (
                  <div key={i} className="ios-pop" style={{animationDelay: (0.25 + i * 0.15) + 's', display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:3}}>
                    <span style={{color:'var(--label1b)'}}>{pr.name}</span>
                    <span style={{color:'var(--yellow-text)', fontWeight:700}}>{pr.load} kg {pr.prev > 0 ? '(+' + (pr.load - pr.prev).toFixed(1) + ')' : '🆕'}</span>
                  </div>
                ))}
              </div>
            )}

            <div style={{display:'flex', justifyContent:'space-around', marginBottom:24}}>
              {[['😴','Fatigué'], ['😐','Neutre'], ['💪','En forme'], ['🔥','Au top']].map(([emoji, label]) => (
                <button key={emoji} onClick={() => setRpeFeeling(emoji)}
                  style={{display:'flex', flexDirection:'column', alignItems:'center', gap:4, background: rpeFeeling === emoji ? '#6366f133' : 'transparent',
                    border: rpeFeeling === emoji ? '2px solid #6366f1' : '2px solid var(--fill)',
                    borderRadius:12, padding:'10px 12px', cursor:'pointer'}}>
                  <span style={{fontSize:24}}>{emoji}</span>
                  <span style={{fontSize:10, color:'var(--label2)'}}>{label}</span>
                </button>
              ))}
            </div>

            <div style={{display:'flex', gap:10, marginBottom:14}}>
              <label style={{flex:1, fontSize:13, color:'var(--label2)'}}>Durée (min)
                <input data-testid="duration-input" value={duration} onChange={e => setDuration(e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric"
                  style={{display:'block', width:'100%', boxSizing:'border-box', marginTop:4, background:'var(--fill)', border:'none', borderRadius:10, padding:'9px 12px', fontSize:16, color:'var(--label)'}} />
              </label>
              <div style={{flex:1, fontSize:13, color:'var(--label2)'}}>Charge de séance
                <p data-testid="session-load" style={{margin:'4px 0 0', padding:'9px 0', fontSize:16, fontWeight:700, color:'var(--label)'}}>{(Number(duration) || 0) * rpeValue} UA</p>
              </div>
            </div>
            <details style={{marginBottom:14}}>
              <summary style={{cursor:'pointer', fontSize:13, color:'var(--accent-text)', fontWeight:600}}>Données GPS (optionnel)</summary>
              <div style={{display:'grid', gridTemplateColumns:'repeat(3, minmax(0,1fr))', gap:8, marginTop:8}}>
                {[['distance_m', 'Distance (m)'], ['hsr_m', 'Haute vitesse (m)'], ['vmax_kmh', 'V. max (km/h)']].map(([k, l]) => (
                  <label key={k} style={{fontSize:11, color:'var(--label2)'}}>{l}
                    <input value={gps[k]} onChange={e => setGps(g => ({ ...g, [k]: e.target.value }))} inputMode="decimal" aria-label={l}
                      style={{display:'block', width:'100%', boxSizing:'border-box', marginTop:3, background:'var(--fill)', border:'none', borderRadius:8, padding:'8px', fontSize:15, color:'var(--label)'}} />
                  </label>
                ))}
              </div>
            </details>
            <p style={{margin:'0 0 8px', fontSize:13, color:'var(--label1b)', fontWeight:600}}>Difficulté perçue (RPE) : <span style={{color:'var(--accent-text)'}}>{rpeValue}/10</span></p>
            <input type="range" min={1} max={10} value={rpeValue} onChange={e => setRpeValue(Number(e.target.value))}
              style={{width:'100%', marginBottom:20, accentColor:'#6366f1'}}/>

            <textarea value={wellbeingNote} onChange={e => setWellbeingNote(e.target.value)}
              placeholder="Un commentaire sur ta séance ? (optionnel)"
              rows={2}
              style={{width:'100%', background:'var(--fill)', border:'1px solid var(--separator)', borderRadius:12,
                padding:'10px 14px', color:'var(--label)', fontSize:14, resize:'none', boxSizing:'border-box', marginBottom:16,
                WebkitTextFillColor:'var(--label)', WebkitBoxShadow:'0 0 0px 1000px var(--fill) inset'}}/>

            <button onClick={submitRPE}
              style={{width:'100%', padding:'14px 0', background:'linear-gradient(135deg,#6366f1,#8b5cf6)',
                border:'none', borderRadius:14, color:'white', fontSize:16, fontWeight:700, cursor:'pointer'}}>
              Enregistrer et terminer
            </button>
            <button onClick={skipRPE}
              style={{width:'100%', marginTop:10, padding:'10px 0', background:'transparent', border:'none',
                color:'var(--label3)', fontSize:13, cursor:'pointer'}}>
              Passer
            </button>
            <p style={{margin:'2px 0 0', fontSize:11, color:'var(--label3)', textAlign:'center'}}>Sans RPE, la séance ne compte pas dans ta charge d’entraînement.</p>
          </div>
        </div>
      )}

{focus && <FocusMode uid={profile?.id} rest={restHere} restLeft={live.left} onStartRest={startTimer} exercises={exercises} logs={logs} onUpdateSet={updateSet} onCompleteSet={completeSet} onClose={() => setFocus(false)} onFinish={handleComplete} />}
{demo && <ExerciseDetailModal exercise={demo} onClose={() => setDemo(null)} />}
{swapEx && <SwapSheet ex={swapEx} onClose={() => setSwapEx(null)} onChoose={chooseSwap} />}

{showQuitConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <div className="bg-dark-800 border border-contrast/10 rounded-3xl p-6 w-full max-w-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-label font-semibold">Abandonner la séance ?</h3>
                <button onClick={() => setShowQuitConfirm(false)} className="text-gray-500 hover:text-label"><X size={18} /></button>
              </div>
              <p className="text-gray-400 text-sm">Les séries saisies seront effacées. Pour faire une pause, quitte simplement la page : ta séance reste enregistrée et tu pourras la reprendre.</p>
              <div className="flex gap-3">
                <button onClick={() => setShowQuitConfirm(false)}
                  className="flex-1 py-3 border border-contrast/10 text-gray-300 rounded-2xl text-sm font-medium">Continuer</button>
                <button onClick={quitSession}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white rounded-2xl text-sm font-medium transition-colors">Abandonner</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  )
}
