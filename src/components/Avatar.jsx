import { useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { supabase } from '../lib/supabase'

// Photo de profil (ou initiale si pas de photo)
export default function Avatar({ url, name, size = 40, radius }) {
  const r = radius ?? size / 2
  if (url) return <img src={url} alt={name ? 'Photo de ' + name : 'Photo de profil'} width={size} height={size} data-testid="avatar-img"
    style={{ width: size, height: size, borderRadius: r, objectFit: 'cover', flexShrink: 0, background: 'var(--fill)' }} />
  return (
    <div aria-hidden style={{ width: size, height: size, borderRadius: r, flexShrink: 0, background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: 'white',
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: Math.round(size * 0.42) }}>
      {(name || '?').trim().charAt(0).toUpperCase() || '?'}
    </div>
  )
}

// Réduit l'image (512 px max, JPEG) avant l'envoi : rapide et léger
async function shrink(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file) })
  const s = Math.min(1, 512 / Math.max(img.width, img.height))
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  URL.revokeObjectURL(img.src)
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.85))
}

// Choix de la photo de profil par l'utilisateur lui-même
export function AvatarPicker({ userId, url, name, onChange }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function pick(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) { setErr('Choisis une image.'); return }
    setBusy(true); setErr('')
    try {
      const blob = await shrink(file)
      const path = `${userId}/${Date.now()}.jpg`
      const { error: upErr } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' })
      if (upErr) throw upErr
      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      const { error } = await supabase.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', userId)
      if (error) throw error
      // l'ancienne photo n'est plus utile
      const old = url && url.split('/avatars/')[1]
      if (old && old !== path) await supabase.storage.from('avatars').remove([decodeURIComponent(old)])
      onChange?.(data.publicUrl)
    } catch (x) { setErr('Erreur : ' + (x.message || 'envoi impossible')) }
    setBusy(false)
  }
  async function removePhoto() {
    setBusy(true)
    const old = url && url.split('/avatars/')[1]
    await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId)
    if (old) await supabase.storage.from('avatars').remove([decodeURIComponent(old)])
    onChange?.(null); setBusy(false)
  }
  return (
    <div data-testid="avatar-picker" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <button onClick={() => input.current?.click()} aria-label="Changer la photo de profil" disabled={busy}
        style={{ position: 'relative', border: 'none', background: 'none', padding: 0, cursor: 'pointer', opacity: busy ? .6 : 1 }}>
        <Avatar url={url} name={name} size={76} />
        <span style={{ position: 'absolute', right: -2, bottom: -2, width: 28, height: 28, borderRadius: 14, background: 'var(--accent)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--card)' }}><Camera size={14} /></span>
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--label)' }}>Photo de profil</p>
        <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--label2)' }}>{busy ? 'Envoi…' : 'Visible par ton coach.'}</p>
        {url && !busy && <button onClick={removePhoto} style={{ border: 'none', background: 'none', padding: 0, marginTop: 4, color: 'var(--red-text)', fontSize: 13, cursor: 'pointer' }}>Retirer la photo</button>}
        {err && <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--red-text)' }}>{err}</p>}
      </div>
      <input ref={input} type="file" accept="image/*" onChange={pick} data-testid="avatar-input" style={{ display: 'none' }} />
    </div>
  )
}
