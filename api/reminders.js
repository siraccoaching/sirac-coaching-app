import { adminClient, sendToUser } from './_lib/push.js'

// Lancée chaque matin par Vercel (cron, voir vercel.json) :
// rappelle aux clients la séance prévue ce jour dans leur planning,
// le bilan de la semaine (le dimanche) et les mensurations du mois (le 1er et le 5 du mois).
// Elle interroge aussi la base chaque jour, ce qui évite la mise en pause du projet Supabase gratuit.
export default async function handler(req, res) {
  const auth = req.headers.authorization || ''
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorized' })
  const admin = adminClient()
  // ?date=AAAA-MM-JJ : uniquement hors production (tests), pour simuler un dimanche ou un 1er du mois
  const forced = process.env.VERCEL_ENV !== 'production' && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query?.date || '')) ? String(req.query.date) : null
  const today = forced || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date())
  const { data: rows, error } = await admin.from('scheduled_sessions')
    .select('client_id, program_session_id, program_sessions(name)').eq('date', today)
  if (error) return res.status(500).json({ error: error.message })
  const byClient = {}
  for (const r of rows || []) (byClient[r.client_id] = byClient[r.client_id] || []).push(r.program_sessions?.name || 'Séance')
  let sent = 0
  for (const [clientId, names] of Object.entries(byClient)) {
    const out = await sendToUser(admin, clientId, {
      title: names.length > 1 ? `${names.length} séances aujourd'hui 🏋️` : "Séance du jour 🏋️",
      body: names.join(' · ') + ' — à toi de jouer !', url: '/client/program', tag: 'reminder-' + today,
    })
    sent += out.sent || 0
  }
  // Bilan hebdomadaire et mensurations mensuelles : seulement aux clients qui ne l'ont pas encore fait
  const [y, m, d] = today.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()   // 0 = dimanche
  const extra = { bilan: 0, mens: 0 }
  if (dow === 0 || d === 1 || d === 5) {
    const { data: clients } = await admin.from('profiles').select('id').eq('role', 'client').not('coach_id', 'is', null)
    const ids = (clients || []).map(c => c.id)
    if (dow === 0 && ids.length) {
      const monday = new Date(Date.UTC(y, m - 1, d - 6)).toISOString().slice(0, 10)
      const { data: done } = await admin.from('weekly_checkins').select('client_id').eq('week_start', monday).in('client_id', ids)
      const ok = new Set((done || []).map(r => r.client_id))
      for (const id of ids.filter(i => !ok.has(i))) {
        const out = await sendToUser(admin, id, { title: 'Bilan de la semaine 📝', body: 'Énergie, sommeil, stress : 2 minutes pour aider ton coach à ajuster ton programme.', url: '/client/checkin', tag: 'bilan-' + monday })
        extra.bilan += out.sent || 0
      }
    }
    if ((d === 1 || d === 5) && ids.length) {
      const monthStart = `${y}-${String(m).padStart(2, '0')}-01`
      const { data: done } = await admin.from('client_measurements').select('client_id').gte('measured_at', monthStart).in('client_id', ids)
      const ok = new Set((done || []).map(r => r.client_id))
      for (const id of ids.filter(i => !ok.has(i))) {
        const out = await sendToUser(admin, id, { title: 'Mensurations du mois 📏', body: 'Poids et mesures du début de mois : suis ta progression.', url: '/client/measurements', tag: 'mens-' + monthStart })
        extra.mens += out.sent || 0
      }
    }
  }
  return res.status(200).json({ date: today, clients: Object.keys(byClient).length, sent, ...extra })
}
