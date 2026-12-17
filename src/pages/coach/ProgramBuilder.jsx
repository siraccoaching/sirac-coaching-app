import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/hooks'
import { PageLayout, Card } from '../../components/Layout'
import { Plus, Trash2, ChevronDown, ChevronUp, Save, Dumbbell, Clock, Link, BookOpen } from 'lucide-react'
import { ExercisePicker, ExerciseThumb } from '../../components/ExerciseDemo'
import { loadExerciseList } from '../../lib/exercises'
import { MEASURES, BLOCK_TYPES, defaultMeasure, parseRest, restLabel } from '../../lib/measure'
import { loadProgramClients, setProgramClients } from '../../lib/assignments'

let _tmpId = 0
const tmpId = () => `tmp_${++_tmpId}`

function emptyExercise() {
  return { _id: tmpId(), exercise_id: null, images: null, name: '', sets: 3, reps: '8', measure: 'reps', load: '', rpe: '', rest: '2 min', notes: '', video_url: '', tempo: '', block_type: '', week_overrides: {}, track_velocity: false, alternatives: [] }
}
function emptySession(blockId = null) {
  return { _id: tmpId(), block_id: blockId, name: '', notes: '', exercises: [emptyExercise()] }
}
function emptyBlock() {
  return { _id: tmpId(), name: '', duration_weeks: 3, description: '', sessions: [emptySession(null)] }
}

export default function ProgramBuilder() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { id } = useParams()
  const isEdit = !!id

  const [clients, setClients] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [openBlocks, setOpenBlocks] = useState({ 0: true })
  const [openSessions, setOpenSessions] = useState({})
  const [showLibPicker, setShowLibPicker] = useState(false)
  const [libTarget, setLibTarget] = useState(null)
  const [lib, setLib] = useState([])          // bibliothèque : suggestions pour les exercices alternatifs
  const [cats, setCats] = useState([])        // catégories déjà utilisées par le coach

  const [prog, setProg] = useState({
    name: '',
    description: '',
    category: '',
    type: 'block',
    client_ids: [],
    blocks: [emptyBlock()],
    simpleSessions: [emptySession()],
  })

  useEffect(() => {
    if (!profile?.id) return
    loadClients()
    if (isEdit) loadProgram()
    loadExerciseList().then(setLib).catch(() => {})
    supabase.from('programs').select('category').eq('coach_id', profile.id).not('category', 'is', null)
      .then(({ data }) => setCats([...new Set((data || []).map(r => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'))))
  }, [profile?.id])

  async function loadClients() {
    const { data } = await supabase.from('profiles').select('id,name,sport').eq('coach_id', profile.id).eq('role', 'client').order('name')
    setClients(data || [])
  }

  async function loadProgram() {
    const { data } = await supabase
      .from('programs')
      .select(`
        *,
        program_blocks(*, program_sessions(*, program_exercises(*, exercise:exercises(images)))),
        program_sessions!program_sessions_program_id_fkey(*, program_exercises(*, exercise:exercises(images)))
      `)
      .eq('id', id)
      .single()
    if (!data) return

    let _c = 1000
    const nid = () => `tmp_${++_c}`
    const toEx = ex => ({
      _id: nid(), exercise_id: ex.exercise_id || null, images: ex.exercise?.images || null, name: ex.name, sets: ex.sets_text || String(ex.sets ?? ''), reps: ex.reps, measure: ex.measure || 'reps',
      load: ex.load || '', rpe: ex.rpe_text || (ex.rpe ?? ''), rest: ex.rest_text || (ex.rest_seconds ? ex.rest_seconds + ' s' : ''),
      notes: ex.notes || '', video_url: ex.video_url || '', tempo: ex.tempo || '', block_type: ex.block_type || '',
      week_overrides: ex.week_overrides || {}, track_velocity: !!ex.track_velocity, alternatives: ex.alternatives || [],
    })
    const toSess = sess => ({
      _id: nid(), _dbid: sess.id, name: sess.name, notes: sess.notes || '',
      exercises: (sess.program_exercises || []).sort((a,b) => a.order_index - b.order_index).map(toEx),
    })
    const toBlock = block => ({
      _id: nid(), _dbid: block.id, name: block.name, duration_weeks: block.duration_weeks,
      description: block.description || '', week_labels: block.week_labels || {},
      sessions: (block.program_sessions || []).sort((a,b) => a.order_index - b.order_index).map(toSess),
    })

    const blocks = (data.program_blocks || []).sort((a,b) => a.order_index - b.order_index).map(toBlock)
    const simple = (data.program_sessions || []).filter(s => !s.block_id).sort((a,b) => a.order_index - b.order_index).map(toSess)

    setProg({
      name: data.name,
      description: data.description || '',
      category: data.category || '',
      type: data.type,
      client_ids: await loadProgramClients(id),
      blocks: blocks.length > 0 ? blocks : [emptyBlock()],
      simpleSessions: simple.length > 0 ? simple : [emptySession()],
    })
    setOpenBlocks({ 0: true })
  }

  const setField = (k, v) => setProg(p => ({ ...p, [k]: v }))

  const updateBlock = (bi, k, v) => setProg(p => {
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], [k]: v }
    return { ...p, blocks }
  })
  const addBlock = () => {
    setProg(p => ({ ...p, blocks: [...p.blocks, emptyBlock()] }))
    setOpenBlocks(ob => ({ ...ob, [prog.blocks.length]: true }))
  }
  const removeBlock = (bi) => setProg(p => ({ ...p, blocks: p.blocks.filter((_, i) => i !== bi) }))

  const updateSession = (bi, si, k, v, isSimple = false) => setProg(p => {
    if (isSimple) {
      const simpleSessions = [...p.simpleSessions]
      simpleSessions[si] = { ...simpleSessions[si], [k]: v }
      return { ...p, simpleSessions }
    }
    const blocks = [...p.blocks]
    const sessions = [...blocks[bi].sessions]
    sessions[si] = { ...sessions[si], [k]: v }
    blocks[bi] = { ...blocks[bi], sessions }
    return { ...p, blocks }
  })
  const addSession = (bi, isSimple = false) => setProg(p => {
    if (isSimple) return { ...p, simpleSessions: [...p.simpleSessions, emptySession()] }
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], sessions: [...blocks[bi].sessions, emptySession()] }
    return { ...p, blocks }
  })
  const removeSession = (bi, si, isSimple = false) => setProg(p => {
    if (isSimple) return { ...p, simpleSessions: p.simpleSessions.filter((_, i) => i !== si) }
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], sessions: blocks[bi].sessions.filter((_, i) => i !== si) }
    return { ...p, blocks }
  })

  const updateExercise = (bi, si, ei, k, v, isSimple = false) => setProg(p => {
    const sessions = isSimple ? [...p.simpleSessions] : [...p.blocks[bi].sessions]
    const exercises = [...sessions[si].exercises]
    exercises[ei] = { ...exercises[ei], [k]: v }
    sessions[si] = { ...sessions[si], exercises }
    if (isSimple) return { ...p, simpleSessions: sessions }
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], sessions }
    return { ...p, blocks }
  })
  function openLibPicker(target) {
    setLibTarget(target)
    setShowLibPicker(true)
  }

  function addExerciseFromLib(libEx) {
    if (!libTarget) return
    const { bi, si, isSimple } = libTarget
    const newEx = { _id: tmpId(), exercise_id: libEx.id, images: libEx.images || null, name: libEx.name, sets: 3, reps: defaultMeasure(libEx) === 'distance' ? '400' : '8', measure: defaultMeasure(libEx), load: '', rpe: '', rest: '2 min', notes: '', video_url: libEx.video_url||'', tempo: '', block_type: '', week_overrides: {}, track_velocity: false, alternatives: [] }
    setProg(p => {
      const sessions = isSimple ? [...p.simpleSessions] : [...p.blocks[bi].sessions]
      const current = sessions[si].exercises.filter(e => e.name.trim())
      sessions[si] = { ...sessions[si], exercises: [...current, newEx] }
      if (isSimple) return { ...p, simpleSessions: sessions }
      const blocks = [...p.blocks]
      blocks[bi] = { ...blocks[bi], sessions }
      return { ...p, blocks }
    })
    setShowLibPicker(false)
  }

  const addExercise = (bi, si, isSimple = false) => setProg(p => {
    const sessions = isSimple ? [...p.simpleSessions] : [...p.blocks[bi].sessions]
    sessions[si] = { ...sessions[si], exercises: [...sessions[si].exercises, emptyExercise()] }
    if (isSimple) return { ...p, simpleSessions: sessions }
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], sessions }
    return { ...p, blocks }
  })
  const removeExercise = (bi, si, ei, isSimple = false) => setProg(p => {
    const sessions = isSimple ? [...p.simpleSessions] : [...p.blocks[bi].sessions]
    sessions[si] = { ...sessions[si], exercises: sessions[si].exercises.filter((_, i) => i !== ei) }
    if (isSimple) return { ...p, simpleSessions: sessions }
    const blocks = [...p.blocks]
    blocks[bi] = { ...blocks[bi], sessions }
    return { ...p, blocks }
  })

  async function handleSave() {
    try {
      await doSave()
    } catch (e) {
      setError('Erreur pendant l\u2019enregistrement : ' + (e.message || e))
      setSaving(false)
    }
  }

  async function doSave() {
    if (!prog.name.trim()) { setError('Donne un nom au programme.'); return }
    setSaving(true); setError('')

    const allSessions = prog.type === 'block' ? prog.blocks.flatMap(b => b.sessions) : prog.simpleSessions
    const hasSession = allSessions.some(s => s.name.trim())
    if (!hasSession) { setError('Ajoute au moins une séance avec un nom.'); setSaving(false); return }

    if (isEdit) {
      const { error: upErr } = await supabase
        .from('programs')
        .update({ name: prog.name.trim(), description: prog.description, category: prog.category?.trim() || null, type: prog.type })
        .eq('id', id)
      if (upErr) { setError(upErr.message); setSaving(false); return }

      // Mise à jour en place : les séances gardent leur identifiant (historique et planning des clients conservés)
      try {
        const keptBlocks = [], keptSessions = []
        if (prog.type === 'block') {
          for (let bi = 0; bi < prog.blocks.length; bi++) {
            const block = prog.blocks[bi]
            if (!block.name.trim()) continue
            const row = { program_id: id, name: block.name.trim(), description: block.description, duration_weeks: Number(block.duration_weeks) || 1, week_labels: block.week_labels || {}, order_index: bi }
            let blockId = block._dbid
            if (blockId) { const { error } = await supabase.from('program_blocks').update(row).eq('id', blockId); if (error) throw error }
            else { const { data, error } = await supabase.from('program_blocks').insert(row).select().single(); if (error) throw error; blockId = data.id }
            keptBlocks.push(blockId)
            keptSessions.push(...await saveSessions(id, blockId, block.sessions))
          }
        } else {
          keptSessions.push(...await saveSessions(id, null, prog.simpleSessions))
        }
        let qs = supabase.from('program_sessions').delete().eq('program_id', id)
        if (keptSessions.length) qs = qs.not('id', 'in', `(${keptSessions.join(',')})`)
        const { error: e1 } = await qs; if (e1) throw e1
        let qb = supabase.from('program_blocks').delete().eq('program_id', id)
        if (keptBlocks.length) qb = qb.not('id', 'in', `(${keptBlocks.join(',')})`)
        const { error: e2 } = await qb; if (e2) throw e2
      } catch (e) { setError(e.message || String(e)); setSaving(false); return }
      await setProgramClients(id, prog.client_ids)
      navigate(`/coach/programs/${id}`)
      return
    }

    const { data: progData, error: progErr } = await supabase
      .from('programs')
      .insert({ name: prog.name.trim(), description: prog.description, category: prog.category?.trim() || null, type: prog.type, coach_id: profile.id })
      .select().single()
    if (progErr) { setError(progErr.message); setSaving(false); return }

    const programId = progData.id

    if (prog.type === 'block') {
      for (let bi = 0; bi < prog.blocks.length; bi++) {
        const block = prog.blocks[bi]
        if (!block.name.trim()) continue
        const { data: blockData, error: blockErr } = await supabase
          .from('program_blocks')
          .insert({ program_id: programId, name: block.name.trim(), description: block.description, duration_weeks: Number(block.duration_weeks) || 1, week_labels: block.week_labels || {}, order_index: bi })
          .select().single()
        if (blockErr) { setError(blockErr.message); setSaving(false); return }
        await saveSessions(programId, blockData.id, block.sessions)
      }
    } else {
      await saveSessions(programId, null, prog.simpleSessions)
    }
    await setProgramClients(programId, prog.client_ids)
    navigate(`/coach/programs/${programId}`)
  }

  // Enregistre les séances (mise à jour si elles existent déjà) et renvoie leurs identifiants.
  async function saveSessions(programId, blockId, sessions) {
    const ids = []
    for (let si = 0; si < sessions.length; si++) {
      const sess = sessions[si]
      if (!sess.name.trim()) continue
      const row = { program_id: programId, block_id: blockId, name: sess.name.trim(), notes: sess.notes, order_index: si }
      let sessData
      if (sess._dbid) {
        const { data, error } = await supabase.from('program_sessions').update(row).eq('id', sess._dbid).select().single()
        if (error) throw error
        sessData = data
        const { error: delErr } = await supabase.from('program_exercises').delete().eq('session_id', sess._dbid)
        if (delErr) throw delErr
      } else {
        const { data, error } = await supabase.from('program_sessions').insert(row).select().single()
        if (error) throw error
        sessData = data
      }
      ids.push(sessData.id)
      const validExercises = sess.exercises.filter(e => e.name.trim())
      if (validExercises.length > 0) {
        const { error: exErr } = await supabase.from('program_exercises').insert(
          validExercises.map((ex, ei) => ({
            session_id: sessData.id,
            exercise_id: ex.exercise_id || null,
            name: ex.name.trim(),
            ...exerciseFields(ex),
            reps: ex.reps || '8',
            measure: ex.measure || 'reps',
            load: ex.load || '',
            notes: ex.notes || '',
            tempo: ex.tempo || null,
            block_type: ex.block_type || null,
            week_overrides: cleanOverrides(ex.week_overrides),
            track_velocity: !!ex.track_velocity,
            alternatives: (ex.alternatives || []).filter(a => a?.name?.trim()).map(a => ({ name: a.name.trim(), exercise_id: a.exercise_id || lib.find(l => l.name.toLowerCase() === a.name.trim().toLowerCase())?.id || null })),
            video_url: ex.video_url || null,
            order_index: ei,
          }))
        )
        if (exErr) throw exErr
      }
    }
    return ids
  }

  const isSimple = prog.type === 'simple'

  return (
    <PageLayout title={isEdit ? 'Modifier programme' : 'Nouveau programme'} back="/coach/programs">
      <div className="p-4 pb-10 space-y-4">

        <Card className="p-4 space-y-3">
          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Programme</h3>
          <input value={prog.name} onChange={e => setField('name', e.target.value)}
            placeholder="Nom du programme (ex: Prépa Hors-Saison 8 semaines)"
            className="w-full bg-dark-900 border border-contrast/10 rounded-xl px-4 py-3 text-label placeholder-gray-600 focus:outline-none focus:border-brand-500 transition-colors text-sm" />
          <input value={prog.description} onChange={e => setField('description', e.target.value)}
            placeholder="Description (optionnel)"
            className="w-full bg-dark-900 border border-contrast/10 rounded-xl px-4 py-3 text-label placeholder-gray-600 focus:outline-none focus:border-brand-500 transition-colors text-sm" />
          <input data-testid="program-category" value={prog.category || ''} onChange={e => setField('category', e.target.value)} list="program-categories"
            placeholder="Catégorie (ex. Football américain, Basket…) — optionnel"
            className="w-full bg-dark-900 border border-contrast/10 rounded-xl px-4 py-3 text-label placeholder-gray-600 focus:outline-none focus:border-brand-500 transition-colors text-sm" />
          <datalist id="program-categories">{cats.map(c => <option key={c} value={c} />)}</datalist>
          <datalist id="lib-exercises">{lib.map(l => <option key={l.id} value={l.name} />)}</datalist>

          <div className="flex gap-2">
            {[['block', 'Blocs (athlètes)'], ['simple', 'Simple (fitness)']].map(([val, label]) => (
              <button key={val} type="button" onClick={() => setField('type', val)}
                className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                  prog.type === val ? 'bg-brand-600 border-brand-600 text-white' : 'bg-transparent border-contrast/15 text-gray-400'
                }`}>
                {label}
              </button>
            ))}
          </div>

          <div data-testid="program-clients">
            <p className="text-gray-500 text-xs mb-2">Clients qui suivent ce programme {prog.client_ids.length > 0 && <b className="text-label">· {prog.client_ids.length} sélectionné{prog.client_ids.length > 1 ? 's' : ''}</b>}</p>
            {clients.length === 0 ? <p className="text-gray-500 text-sm">Aucun client pour l’instant.</p> : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {clients.map(c => {
                  const on = prog.client_ids.includes(c.id)
                  return (
                    <button key={c.id} type="button" aria-pressed={on} onClick={() => setProg(p => {
                        const ids = on ? p.client_ids.filter(x => x !== c.id) : [...p.client_ids, c.id]
                        const fitnessKw = ['fitness', 'musculation', 'gym', 'crossfit', 'cardio']
                        const first = clients.find(x => x.id === ids[0])
                        const isFitness = first?.sport && fitnessKw.some(k => first.sport.toLowerCase().includes(k))
                        return { ...p, client_ids: ids, ...(!isEdit && ids.length === 1 && !on ? { type: isFitness ? 'simple' : 'block' } : {}) }
                      })}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 18, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                        border: '1px solid ' + (on ? 'transparent' : 'var(--separator)'), background: on ? 'var(--accent-soft)' : 'transparent', color: on ? 'var(--accent-text)' : 'var(--label)' }}>
                      {on ? '✓' : '+'} {c.name}{c.sport ? <span style={{ fontWeight: 500, color: 'var(--label2)' }}> · {c.sport}</span> : null}
                    </button>
                  )
                })}
              </div>
            )}
            <p className="text-gray-500 text-xs mt-2">Un client sélectionné quitte son programme précédent.</p>
          </div>
        </Card>

        {!isSimple && (
          <div className="space-y-3">
            {prog.blocks.map((block, bi) => (
              <Card key={block._id} className="overflow-hidden">
                <div className="flex items-center gap-2 p-3 bg-brand-600/10 border-b border-contrast/5">
                  <button onClick={() => setOpenBlocks(ob => ({ ...ob, [bi]: !ob[bi] }))}
                    className="flex-1 flex items-center gap-2 text-left">
                    {openBlocks[bi] ? <ChevronUp size={15} className="text-brand-400" /> : <ChevronDown size={15} className="text-brand-400" />}
                    <span className="text-brand-300 text-xs font-semibold uppercase tracking-wider">Bloc {bi + 1}</span>
                  </button>
                  {prog.blocks.length > 1 && (
                    <button onClick={() => removeBlock(bi)} className="p-1 text-gray-600 hover:text-red-400 transition-colors">
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
                {openBlocks[bi] && (
                  <div className="p-3 space-y-3">
                    <div className="flex gap-2">
                      <input value={block.name} onChange={e => updateBlock(bi, 'name', e.target.value)}
                        placeholder="Nom du bloc (ex: Accumulation)"
                        className="flex-1 bg-dark-900 border border-contrast/10 rounded-xl px-3 py-2.5 text-label placeholder-gray-600 focus:outline-none focus:border-brand-500 text-sm" />
                      <div className="flex items-center gap-1.5 bg-dark-900 border border-contrast/10 rounded-xl px-3">
                        <input type="number" inputMode="numeric" min="1" max="52" value={block.duration_weeks}
                          onChange={e => updateBlock(bi, 'duration_weeks', e.target.value)}
                          className="w-8 bg-transparent text-label text-sm text-center focus:outline-none" />
                        <span className="text-gray-500 text-xs">sem</span>
                      </div>
                    </div>
                    <textarea value={block.description || ''} onChange={e => updateBlock(bi, 'description', e.target.value)} rows={3}
                      placeholder="Objectifs, volume, règles de la phase (optionnel)"
                      className="w-full bg-dark-900 border border-contrast/10 rounded-xl px-3 py-2.5 text-label placeholder-gray-600 focus:outline-none focus:border-brand-500 text-sm resize-y" />
                    <WeekLabels weeks={Number(block.duration_weeks) || 1} labels={block.week_labels || {}} onChange={v => updateBlock(bi, 'week_labels', v)} />
                    <div className="space-y-2">
                      {block.sessions.map((sess, si) => (
                        <SessionCard key={sess._id} weeks={Number(block.duration_weeks) || 1} weekLabels={block.week_labels || {}}
                          sess={sess} bi={bi} si={si}
                          open={openSessions[`${bi}-${si}`]}
                          onToggle={() => setOpenSessions(os => ({ ...os, [`${bi}-${si}`]: !os[`${bi}-${si}`] }))}
                          onUpdate={(k, v) => updateSession(bi, si, k, v)}
                          onRemove={() => removeSession(bi, si)}
                          canRemove={block.sessions.length > 1}
                          onUpdateExercise={(ei, k, v) => updateExercise(bi, si, ei, k, v)}
                          onAddExercise={() => addExercise(bi, si)}
                          onOpenLibrary={() => openLibPicker({ bi, si, isSimple: false })}
                          onRemoveExercise={(ei) => removeExercise(bi, si, ei)}
                        />
                      ))}
                    </div>
                    <button onClick={() => addSession(bi)}
                      className="w-full py-2 border border-dashed border-contrast/15 rounded-xl text-gray-500 text-xs hover:border-brand-500/50 hover:text-brand-400 transition-colors flex items-center justify-center gap-1.5">
                      <Plus size={12} /> Ajouter une séance
                    </button>
                  </div>
                )}
              </Card>
            ))}
            <button onClick={addBlock}
              className="w-full py-3 border border-dashed border-brand-500/30 rounded-2xl text-brand-400 text-sm hover:border-brand-500/60 transition-colors flex items-center justify-center gap-2">
              <Plus size={14} /> Ajouter un bloc
            </button>
          </div>
        )}

        {isSimple && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-1">Séances</h3>
            {prog.simpleSessions.map((sess, si) => (
              <Card key={sess._id} className="overflow-hidden">
                <SessionCard
                  sess={sess} bi={0} si={si}
                  open={openSessions[`s-${si}`]}
                  onToggle={() => setOpenSessions(os => ({ ...os, [`s-${si}`]: !os[`s-${si}`] }))}
                  onUpdate={(k, v) => updateSession(0, si, k, v, true)}
                  onRemove={() => removeSession(0, si, true)}
                  canRemove={prog.simpleSessions.length > 1}
                  onUpdateExercise={(ei, k, v) => updateExercise(0, si, ei, k, v, true)}
                  onAddExercise={() => addExercise(0, si, true)}
                  onOpenLibrary={() => openLibPicker({ bi: 0, si, isSimple: true })}
                  onRemoveExercise={(ei) => removeExercise(0, si, ei, true)}
                />
              </Card>
            ))}
            <button onClick={() => addSession(0, true)}
              className="w-full py-3 border border-dashed border-contrast/15 rounded-2xl text-gray-500 text-sm hover:border-brand-500/50 hover:text-brand-400 transition-colors flex items-center justify-center gap-2">
              <Plus size={14} /> Ajouter une séance
            </button>
          </div>
        )}

        {error && <p className="text-red-400 text-sm text-center px-2">{error}</p>}

        <button onClick={handleSave} disabled={saving}
          className="w-full bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold py-4 rounded-2xl transition-colors flex items-center justify-center gap-2">
          <Save size={17} />
          {saving ? 'Enregistrement...' : isEdit ? 'Enregistrer les modifications' : 'Créer le programme'}
        </button>
      </div>

      {showLibPicker && (
        <ExercisePicker onPick={addExerciseFromLib} onClose={() => setShowLibPicker(false)} title="Bibliothèque d'exercices" />
      )}
    </PageLayout>
  )
}

function SessionCard({ weeks, weekLabels, sess, si, open, onToggle, onUpdate, onRemove, canRemove, onUpdateExercise, onAddExercise, onRemoveExercise, onOpenLibrary }) {
  return (
    <div className="border border-contrast/8 rounded-xl overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5 bg-dark-800">
        <button onClick={onToggle} className="flex-1 flex items-center gap-2 text-left min-w-0">
          {open ? <ChevronUp size={13} className="text-gray-500 flex-shrink-0" /> : <ChevronDown size={13} className="text-gray-500 flex-shrink-0" />}
          <span className="text-label text-sm truncate">{sess.name || `Séance ${si + 1}`}</span>
          {sess.exercises.filter(e => e.name).length > 0 && (
            <span className="text-gray-600 text-xs flex-shrink-0">{sess.exercises.filter(e => e.name).length} exo{sess.exercises.filter(e => e.name).length > 1 ? 's' : ''}</span>
          )}
        </button>
        {canRemove && (
          <button onClick={onRemove} className="p-1 text-gray-700 hover:text-red-400 transition-colors flex-shrink-0">
            <Trash2 size={12} />
          </button>
        )}
      </div>
      {open && (
        <div className="p-3 space-y-3 bg-dark-900/50">
          <input value={sess.name} onChange={e => onUpdate('name', e.target.value)}
            placeholder="Nom de la séance (ex: Jour 1 — Squat)"
            className="w-full bg-dark-800 border border-contrast/8 rounded-lg px-3 py-2 text-label placeholder-gray-600 text-sm focus:outline-none focus:border-brand-500" />
          <input value={sess.notes} onChange={e => onUpdate('notes', e.target.value)}
            placeholder="Notes de séance (optionnel)"
            className="w-full bg-dark-800 border border-contrast/8 rounded-lg px-3 py-2 text-label placeholder-gray-600 text-sm focus:outline-none focus:border-brand-500" />
          <div className="space-y-2">
            {sess.exercises.map((ex, ei) => (
              <ExerciseRow key={ex._id} ex={ex} ei={ei} weeks={weeks} weekLabels={weekLabels}
                onUpdate={(k, v) => onUpdateExercise(ei, k, v)}
                onRemove={() => onRemoveExercise(ei)}
                canRemove={sess.exercises.length > 1}
              />
            ))}
          </div>
          <div style={{display:'flex',gap:6}}>
            <button onClick={onAddExercise}
              className="flex-1 py-2 border border-dashed border-contrast/10 rounded-lg text-gray-600 text-xs hover:border-brand-500/40 hover:text-brand-400 transition-colors flex items-center justify-center gap-1">
              <Plus size={11} /> Exercice libre
            </button>
            {onOpenLibrary && (
              <button onClick={onOpenLibrary}
                className="flex-1 py-2 border border-dashed border-brand-500/40 rounded-lg text-brand-400 text-xs hover:border-brand-400 hover:bg-brand-500/10 transition-colors flex items-center justify-center gap-1">
                <BookOpen size={11} /> Depuis la biblio
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// Champs saisis en texte libre → colonnes en base (fourchettes gardées telles quelles)
function exerciseFields(ex) {
  const setsIn = String(ex.sets ?? '').trim(), rpeIn = String(ex.rpe ?? '').trim().replace(/^RPE\s*/i, ''), restIn = String(ex.rest ?? '').trim()
  const setsNum = /^\d+$/.test(setsIn) ? Number(setsIn) : (parseInt((setsIn.match(/\d+/) || ['3'])[0], 10) || 3)
  const rpeNum = /^\d+([.,]\d+)?$/.test(rpeIn) ? Number(rpeIn.replace(',', '.')) : null
  const restSec = parseRest(restIn)
  const restClean = /^\d+\s*(s|sec)?$/i.test(restIn) || /^\d+\s*min$/i.test(restIn)
  return {
    sets: setsNum, sets_text: /^\d+$/.test(setsIn) ? null : setsIn || null,
    rpe: rpeNum, rpe_text: rpeNum === null && rpeIn ? rpeIn : null,
    rest_seconds: restSec, rest_text: restIn && !restClean ? restIn : null,
  }
}
function cleanOverrides(o) {
  const out = {}
  for (const [w, v] of Object.entries(o || {})) {
    const c = Object.fromEntries(Object.entries(v || {}).filter(([, x]) => x !== '' && x != null))
    if (Object.keys(c).length) {
      if (c.sets !== undefined) { const f = exerciseFields({ sets: c.sets, rpe: '', rest: '' }); c.sets = f.sets; if (f.sets_text) c.sets_text = f.sets_text }
      if (c.rpe !== undefined) { const r = String(c.rpe).replace(/^RPE\s*/i, ''); if (/^\d+([.,]\d+)?$/.test(r)) c.rpe = Number(r.replace(',', '.')); else { delete c.rpe; c.rpe_text = r } }
      out[w] = c
    }
  }
  return out
}

// Étiquettes des semaines d'une phase : toucher une semaine → Décharge → Tests → normale
function WeekLabels({ weeks, labels, onChange }) {
  const cycle = ['', 'Décharge', 'Tests']
  return (
    <div data-testid="week-labels">
      <p className="text-gray-500 text-xs mb-1.5">Semaines de la phase (touche pour marquer décharge / tests)</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {Array.from({ length: Math.min(weeks, 52) }, (_, i) => i + 1).map(w => {
          const l = labels[w] || ''
          return (
            <button key={w} type="button" onClick={() => { const n = cycle[(cycle.indexOf(l) + 1) % cycle.length]; const next = { ...labels }; if (n) next[w] = n; else delete next[w]; onChange(next) }}
              style={{ minWidth: 38, padding: '5px 6px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 700, lineHeight: 1.15,
                background: l === 'Décharge' ? 'rgba(52,199,89,0.18)' : l === 'Tests' ? 'rgba(255,149,0,0.2)' : l ? 'var(--accent-soft)' : 'var(--fill)', color: l === 'Décharge' ? 'var(--green-text)' : l === 'Tests' ? 'var(--orange-text)' : l ? 'var(--accent-text)' : 'var(--label2)' }}>
              S{w}{l && <span style={{ display: 'block', fontSize: 9, fontWeight: 600 }}>{l.toLowerCase()}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ExerciseRow({ ex, ei, weeks = 1, weekLabels = {}, onUpdate, onRemove, canRemove }) {
  const m = MEASURES[ex.measure] || MEASURES.reps
  const [showWeeks, setShowWeeks] = useState(false)
  const inp = 'bg-dark-700 border border-contrast/10 rounded-lg text-label text-xs focus:outline-none focus:border-brand-500 text-center'
  const nOver = Object.keys(ex.week_overrides || {}).length
  const setOver = (w, k, v) => onUpdate('week_overrides', { ...(ex.week_overrides || {}), [w]: { ...((ex.week_overrides || {})[w] || {}), [k]: v } })
  const bt = BLOCK_TYPES[ex.block_type]
  return (
    <div className="bg-dark-800 border border-contrast/5 rounded-lg p-2.5 space-y-2" style={bt ? { borderLeft: `4px solid ${bt.color}` } : undefined}>
      <div className="flex items-center gap-2">
        {ex.images?.length ? <ExerciseThumb exercise={ex} size={28} /> : <Dumbbell size={12} className="text-gray-600 flex-shrink-0" />}
        <input value={ex.name} onChange={e => onUpdate('name', e.target.value)}
          placeholder={`Exercice ${ei + 1} (ex: Back Squat)`}
          className="flex-1 bg-transparent text-label text-sm placeholder-gray-600 focus:outline-none" />
        {canRemove && (
          <button onClick={onRemove} aria-label="Retirer l’exercice" className="text-gray-700 hover:text-red-400 transition-colors">
            <Trash2 size={11} />
          </button>
        )}
      </div>
      <div role="radiogroup" aria-label="Type de bloc" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {Object.values(BLOCK_TYPES).map(b => {
          const on = ex.block_type === b.key
          return (
            <button key={b.key} type="button" role="radio" aria-checked={on} onClick={() => onUpdate('block_type', on ? '' : b.key)}
              style={{ border: 'none', borderRadius: 12, padding: '4px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer', background: on ? b.color : 'var(--fill)', color: on ? 'white' : 'var(--label2)' }}>
              {b.emoji} {b.label}
            </button>
          )
        })}
      </div>
      <div role="radiogroup" aria-label="Type de mesure" style={{ display: 'flex', background: 'var(--fill)', borderRadius: 9, padding: 2, gap: 2 }}>
        {Object.values(MEASURES).map(opt => (
          <button key={opt.key} type="button" role="radio" aria-checked={m.key === opt.key} aria-label={opt.long}
            onClick={() => { onUpdate('measure', opt.key); if (m.key !== opt.key && !ex.reps) onUpdate('reps', opt.placeholder) }}
            style={{ flex: 1, border: 'none', borderRadius: 7, padding: '5px 0', fontSize: 11, fontWeight: 600, cursor: 'pointer',
              background: m.key === opt.key ? 'var(--segment)' : 'transparent', color: m.key === opt.key ? 'var(--label)' : 'var(--label2)',
              boxShadow: m.key === opt.key ? '0 1px 3px rgba(0,0,0,.12)' : 'none' }}>
            {opt.seg}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        <div className="text-center">
          <p className="text-gray-500 text-xs mb-1">Séries</p>
          <input value={ex.sets} onChange={e => onUpdate('sets', e.target.value)} placeholder="3" aria-label="Séries (ex. 3 ou 2 → 3)" className={`${inp} w-full py-1.5`} />
        </div>
        <div className="text-center">
          <p className="text-gray-500 text-xs mb-1">{m.col}</p>
          <input value={ex.reps} onChange={e => onUpdate('reps', e.target.value)} placeholder={m.placeholder} aria-label={m.long} className={`${inp} w-full py-1.5`} />
        </div>
        <div className="text-center">
          <p className="text-gray-500 text-xs mb-1">Charge</p>
          <input value={ex.load} onChange={e => onUpdate('load', e.target.value)} placeholder="75 %" aria-label="Charge (kg, % du 1RM…)" className={`${inp} w-full py-1.5`} />
        </div>
        <div className="text-center">
          <p className="text-gray-500 text-xs mb-1">RPE</p>
          <input value={ex.rpe} onChange={e => onUpdate('rpe', e.target.value)} placeholder="–" aria-label="RPE (ex. 8 ou 7-8)" className={`${inp} w-full py-1.5`} />
        </div>
        <div className="text-center">
          <p className="text-gray-500 text-xs mb-1 flex items-center justify-center gap-0.5"><Clock size={9} />Récup</p>
          <input value={ex.rest} onChange={e => onUpdate('rest', e.target.value)} placeholder="2-3 min" aria-label="Récupération (ex. 90 s, 2-3 min)" className={`${inp} w-full py-1.5`} />
        </div>
      </div>
      <div className="flex gap-1.5">
        <input value={ex.tempo || ''} onChange={e => onUpdate('tempo', e.target.value)} placeholder="Tempo (3-0-1-0)" aria-label="Tempo"
          className="w-28 bg-dark-700 border border-contrast/8 rounded-lg px-2.5 py-1.5 text-label placeholder-gray-600 text-xs focus:outline-none focus:border-brand-500" />
        <input value={ex.notes} onChange={e => onUpdate('notes', e.target.value)}
          placeholder="Consignes (grip serré, bras de lancer…)"
          className="flex-1 min-w-0 bg-dark-700 border border-contrast/8 rounded-lg px-2.5 py-1.5 text-label placeholder-gray-600 text-xs focus:outline-none focus:border-brand-500" />
      </div>
      <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
        {weeks > 1 && (
          <button type="button" data-testid="week-progression-btn" onClick={() => setShowWeeks(v => !v)}
            style={{ border: 'none', borderRadius: 10, padding: '5px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', background: nOver ? 'var(--accent-soft)' : 'var(--fill)', color: nOver ? 'var(--accent-text)' : 'var(--label2)' }}>
            📈 Progression par semaine{nOver ? ` (${nOver})` : ''}
          </button>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--label2)', cursor: 'pointer' }}>
          <input type="checkbox" checked={!!ex.track_velocity} onChange={e => onUpdate('track_velocity', e.target.checked)} /> Vitesse de barre (m/s)
        </label>
      </div>
      <Alternatives list={ex.alternatives || []} onChange={v => onUpdate('alternatives', v)} />
      {showWeeks && weeks > 1 && (
        <div data-testid="week-progression" style={{ background: 'var(--fill)', borderRadius: 10, padding: 8 }}>
          <p style={{ margin: '0 0 6px', fontSize: 11, color: 'var(--label2)' }}>Laisse vide pour garder la valeur de base. Ex. S1 : 4 × 10 à 65 % · S4 : 3 × 6 à 65 %.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '44px repeat(4, minmax(0,1fr))', gap: 4, fontSize: 11, color: 'var(--label2)', fontWeight: 600, textAlign: 'center' }}>
            <span>Sem.</span><span>Séries</span><span>{m.col}</span><span>Charge</span><span>RPE</span>
          </div>
          {Array.from({ length: Math.min(weeks, 52) }, (_, i) => i + 1).map(w => {
            const o = (ex.week_overrides || {})[w] || {}
            const lab = weekLabels[w]
            return (
              <div key={w} style={{ display: 'grid', gridTemplateColumns: '44px repeat(4, minmax(0,1fr))', gap: 4, marginTop: 4, alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: lab ? 'var(--green-text)' : 'var(--label)', textAlign: 'center', lineHeight: 1.1 }}>S{w}{lab ? <span style={{ display: 'block', fontSize: 9 }}>{lab.toLowerCase()}</span> : null}</span>
                {[['sets', ex.sets], ['reps', ex.reps], ['load', ex.load], ['rpe', ex.rpe]].map(([k, base]) => (
                  <input key={k} value={o[k] ?? o[k + '_text'] ?? ''} onChange={e => setOver(w, k, e.target.value)} placeholder={String(base ?? '')} aria-label={`Semaine ${w} ${k}`}
                    className={`${inp} w-full py-1`} />
                ))}
              </div>
            )
          })}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Link size={10} className="text-gray-600 flex-shrink-0" />
        <input value={ex.video_url} onChange={e => onUpdate('video_url', e.target.value)}
          placeholder="Lien vidéo YouTube / Vimeo (optionnel)"
          className="flex-1 bg-dark-700 border border-contrast/8 rounded-lg px-2.5 py-1.5 text-label placeholder-gray-600 text-xs focus:outline-none focus:border-brand-500" />
      </div>
    </div>
  )
}

// Exercices alternatifs proposés au joueur (matériel indisponible, gêne…)
function Alternatives({ list, onChange }) {
  const [val, setVal] = useState('')
  const add = () => { const v = val.trim(); if (!v || list.some(a => a.name.toLowerCase() === v.toLowerCase())) return; onChange([...list, { name: v }]); setVal('') }
  return (
    <div data-testid="alternatives-editor" style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
      <span style={{ fontSize: 12, color: 'var(--label2)' }}>🔁 Alternatives :</span>
      {list.map((a, i) => (
        <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '3px 8px', borderRadius: 999, background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
          {a.name}
          <button type="button" aria-label={'Retirer ' + a.name} onClick={() => onChange(list.filter((_, j) => j !== i))} style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontSize: 13 }}>×</button>
        </span>
      ))}
      <input value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} list="lib-exercises"
        placeholder="Ajouter une alternative" aria-label="Ajouter un exercice alternatif"
        className="bg-dark-700 border border-contrast/10 rounded-lg px-2 py-1 text-label text-xs focus:outline-none focus:border-brand-500" style={{ flex: 1, minWidth: 120 }} />
      {val.trim() && <button type="button" onClick={add} data-testid="add-alternative" style={{ border: 'none', borderRadius: 8, padding: '4px 10px', fontSize: 12, fontWeight: 600, background: 'var(--accent)', color: 'white', cursor: 'pointer' }}>Ajouter</button>}
    </div>
  )
}
