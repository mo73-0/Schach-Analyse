// Views (start screen / board / review), boot. Closes the app closure.
// Part of the app closure: all files in src/app/ are concatenated in name order by build.py.
function renderHomeExtras() { renderTiles(); renderInsightCard(); renderTrainHome(); renderAchCard(); balanceHomeSoon(); }

// ---------- views: start screen <-> board ----------
let view = 'home';
function showView(v) {
  const prevView = view;
  view = v;
  document.body.dataset.view = v;
  $('viewHome').style.display = v === 'home' ? '' : 'none';
  $('viewBoard').style.display = v === 'board' ? '' : 'none';
  $('viewReview').style.display = v === 'review' ? '' : 'none';
  $('viewInsights').style.display = v === 'insights' ? '' : 'none';
  $('viewCrit').style.display = v === 'crit' ? '' : 'none';
  $('viewDrill').style.display = v === 'drill' ? '' : 'none';
  if (v !== 'drill' && v !== 'crit') fitView(); // releases the scroll lock of exercise screens
  if (v === 'insights') renderInsights();
  $('btnHome').style.display = v !== 'home' ? '' : 'none';
  $('bFlip').style.display = v === 'board' ? '' : 'none';
  $('btnReview').style.display = v === 'board' && game && !game.free && cls.some(Boolean) && !analyzing ? '' : 'none';
  if (v !== 'board' || !(game && (game.trainer || game.play))) { document.body.classList.remove('training', 'playing'); trainArrow = null; }
  if (v !== 'board') document.body.classList.remove('traindone');
  if (v === 'review') renderReview();
  if (v === 'home') {
    Engine.cancel('live');
    renderHomeExtras();
    renderAccList();
    if (Date.now() - lastRatings > 10 * 60000) fetchRatings();
    setTimeout(enrichStored, 400);
    if (Date.now() - lastFetch > 60000) loadAccountGames(false); else bgKick();
    if (drillOrigin === 'all' && prevView !== 'home') { drillOrigin = null; setTimeout(() => { const t = $('trainHome'); if (t) t.scrollIntoView({ block: 'center' }); openAllDrills(); }, 30); }
  }
  window.scrollTo(0, 0);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && view === 'home') { renderAccList(); if (Date.now() - lastFetch > 60000) loadAccountGames(false); if (Date.now() - lastRatings > 10 * 60000) fetchRatings(); }
});

// ---------- landscape on phones (body.land): board left, everything else right ----------
const LAND_MQ = window.matchMedia('(orientation: landscape) and (max-height: 520px)');
function syncLand() {
  const on = LAND_MQ.matches;
  if (document.body.classList.contains('land') === on) return;
  document.body.classList.toggle('land', on);
  $('boardwrap').style.maxWidth = ''; trainFitKey = null; landFit = null; listExpanded = false;
  if (view === 'home') { renderAccList(); balanceHomeSoon(); }
  if (game) renderAll();
  if (view === 'drill') renderDrill(); if (view === 'crit') renderCrit();
  if (game && game.trainer) renderTrainCard();
  fitTrainCard(); if (view === 'drill' || view === 'crit') fitViewSoon();
}
if (LAND_MQ.addEventListener) LAND_MQ.addEventListener('change', syncLand); else LAND_MQ.addListener(syncLand);
document.body.classList.toggle('land', LAND_MQ.matches);

let archiveReady = false; // trophies are only evaluated once the archive is loaded (else everything would look „new“)
// ---------- boot ----------
async function boot() {
  renderAccInfo();
  showView('home');
  await Store.init();
  archiveReady = true;
  renderHomeExtras(); renderAccList(); renderArchiveInfo();
  setTimeout(enrichStored, 400);
}
boot();
Engine.init().catch(() => {});

})();
