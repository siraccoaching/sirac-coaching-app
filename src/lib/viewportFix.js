// iPhone, app installée sur l'écran d'accueil : quand la barre d'état passe en style « default »
// (heure en noir, thème clair), iOS affiche l'app en plein écran mais calcule la hauteur de la page
// comme si la barre d'état prenait de la place. La barre d'onglets « flotte » alors au-dessus du bas.
// On mesure l'écart réel et on le corrige (variable CSS --vfix) ; il reste à 0 si tout est normal.
function safeTop() {
  const p = document.createElement('div')
  p.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;height:0;padding-top:env(safe-area-inset-top,0px)'
  document.body.appendChild(p)
  const v = p.offsetHeight || parseFloat(getComputedStyle(p).paddingTop) || 0
  p.remove()
  return v
}

export function viewportInfo() {
  const standalone = window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
  const portrait = window.innerWidth < window.innerHeight
  const screenH = portrait ? Math.max(window.screen.height, window.screen.width) : Math.min(window.screen.height, window.screen.width)
  const sat = document.body ? safeTop() : 0
  const gap = Math.round(screenH - window.innerHeight)
  // Écart anormal : app en plein écran (zone de la barre d'état > 0) mais page plus courte que l'écran
  const fix = standalone && portrait && sat > 0 && gap > 0 && gap <= sat + 12 ? gap : 0
  return { standalone, innerH: window.innerHeight, screenH, sat: Math.round(sat), gap, fix }
}

function apply() {
  try { document.documentElement.style.setProperty('--vfix', viewportInfo().fix + 'px') } catch { /* rien */ }
}

export function initViewportFix() {
  apply()
  window.addEventListener('resize', apply)
  window.addEventListener('orientationchange', () => setTimeout(apply, 300))
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(apply, 100) })
  setTimeout(apply, 500)
}
