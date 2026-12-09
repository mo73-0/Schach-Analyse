"""Builds ../index.html (GitHub Pages version) from the sources in this folder.
Run:  python3 src/build.py   (from the repository root)"""
import os, hashlib, json, datetime
# Voice input for the chess clock (src/voice.js + Dict in app.js) is switched off for now (09.12.2026).
# Set to True to bring it back: voice.js is bundled again and the clock shows the mode choice
# (classic / voice). Full working state also on branch `archiv/sprachuhr-v1`.
VOICE_CLOCK = False
here = os.path.dirname(os.path.abspath(__file__))
t = open(os.path.join(here, 'template.html')).read()
t = t.replace('<!--HEAD-->',
  '<link rel="manifest" href="manifest.webmanifest">\n'
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">\n'
  '<meta name="apple-mobile-web-app-title" content="Zugzwang">\n'
  '<meta name="apple-mobile-web-app-status-bar-style" content="black">')
# App version = hash of all sources; written into the page and into version.json (update notice).
src_hash = hashlib.sha256()
# app code is split into src/app/NN-*.js (one closure, concatenated in name order)
APP_PARTS = sorted(f for f in os.listdir(os.path.join(here, 'app')) if f.endswith('.js'))
def app_code():
    return '\n'.join(open(os.path.join(here, 'app', f)).read() for f in APP_PARTS)
for f in ['template.html', 'chess.js', 'pieces.js', 'analysis.js', 'explain.js', 'insights.js', 'voice.js', 'openings.js'] + ['app/' + f for f in APP_PARTS]:
    src_hash.update(open(os.path.join(here, f), 'rb').read())
app_version = src_hash.hexdigest()[:8]
built = datetime.datetime.now().strftime('%d.%m.%Y %H:%M')
t = t.replace('/*FLAGS*/', 'window.SA_VERSION=%s;window.SA_BUILT=%s;window.SA_VOICE_CLOCK=%s;' % (json.dumps(app_version), json.dumps(built), 'true' if VOICE_CLOCK else 'false') + '/*FLAGS*/')
t = t.replace('/*FLAGS*/', 'if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));')
for k, f in [('CHESS', 'chess.js'), ('PIECES', 'pieces.js'), ('ANALYSIS', 'analysis.js'), ('EXPLAIN', 'explain.js'), ('INSIGHTS', 'insights.js'), ('VOICE', 'voice.js'), ('OPENINGS', 'openings.js'), ('APP', None)]:
    if k == 'APP': code = app_code()
    elif k == 'VOICE' and not VOICE_CLOCK: code = '/* voice.js not bundled (VOICE_CLOCK = False in build.py) */'
    else: code = open(os.path.join(here, f)).read()
    t = t.replace('/*%s*/' % k, code.replace('</script', '<\\/script'))
root = os.path.join(here, '..')
open(os.path.join(root, 'index.html'), 'w').write(t)
open(os.path.join(root, 'version.json'), 'w').write(json.dumps({'version': app_version, 'built': built}) + '\n')
print('index.html', len(t), 'version', app_version)

# Offline cache version: hash of every cache-first asset (everything the service worker
# caches except index.html, which is always fetched fresh). Changing the engine, icons or
# manifest therefore automatically gives the service worker a new cache name -> phones update.
import hashlib, re
sw_path = os.path.join(root, 'sw.js')
sw = open(sw_path).read()
core = re.search(r"const CORE = \[(.*?)\];", sw, re.S).group(1)
assets = [a for a in re.findall(r"'\./([^']+)'", core) if a and a != 'index.html']
h = hashlib.sha256()
for a in sorted(assets):
    h.update(a.encode()); h.update(open(os.path.join(root, a), 'rb').read())
version = h.hexdigest()[:10]
sw = re.sub(r"const CACHE = '[^']*';", "const CACHE = 'sa-%s';" % version, sw)
open(sw_path, 'w').write(sw)
print('sw cache', version)
