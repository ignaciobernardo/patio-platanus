#!/bin/bash
# Assembles deploy-poker/site from the page as it is in web/2 (flat folder, same-origin sign-up service). Local only: it uploads nothing.
set -euo pipefail
cd "$(dirname "$0")/.."; D=deploy-poker/site; mkdir -p "$D"
cp web/base.css web/fx.js web/fin.js web/logo.svg web/fadeout.m4a web/calm.jpg web/calm.mp4 web/calm.webm web/ficha.json web/info_cards.json web/info_cards_v.json \
   web/mesa.jpg web/mesa[1-6].jpg web/mesa_v.jpg web/mesa_v[1-6].jpg web/carta[1-6].jpg web/hoja_v4.jpg web/hoja2.json "$D/"
# the ending the sheet plays once signed: only the one the page is set to (const FIN = ... : N in web/2/index.html)
FIN=$(sed -n 's/^const FIN = .* : \([1-5]\);.*/\1/p' web/2/index.html); test -n "$FIN"; mkdir -p "$D/fin"; rm -f "$D"/fin/*; cp web/fin/fin$FIN.json web/fin/fin${FIN}_cuadros.bin web/fin/fin${FIN}_pista.bin web/fin/fin$FIN.jpg "$D/fin/"; echo "final de la hoja: $FIN"
python3 - <<'P'
s = open("web/2/index.html").read().replace('from "../', 'from "./').replace("../", "")
head = '''<link rel="icon" href="favicon.svg" />
<meta name="description" content="Jueves 17 de diciembre, de 18:30 a 00:00, en Platanus HQ. 24 jugadores, 3 mesas y una mesa final. Buy-in $25.000 y recompra de $25.000." />
<link rel="canonical" href="https://poker.platan.us/" />
<meta property="og:site_name" content="Platanus" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="es_CL" />
<meta property="og:url" content="https://poker.platan.us/" />
<meta property="og:title" content="Platanus Poker Night 2026" />
<meta property="og:description" content="Jueves 17 de diciembre, de 18:30 a 00:00, en Platanus HQ. 24 jugadores, 3 mesas y una mesa final. Buy-in $25.000 y recompra de $25.000." />
<meta property="og:image" content="https://poker.platan.us/og.jpg" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="El patio de Platanus de noche, con mesas de poker bajo el cartel de neón." />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="Platanus Poker Night 2026" />
<meta name="twitter:description" content="Jueves 17 de diciembre, de 18:30 a 00:00, en Platanus HQ. 24 jugadores, 3 mesas y una mesa final. Buy-in $25.000 y recompra de $25.000." />
<meta name="twitter:image" content="https://poker.platan.us/og.jpg" />'''
a = '<link rel="icon" href="data:," />'; assert a in s
import re, time
v = time.strftime("%m%d%H%M")                                  # a stamp on every asset URL: images are cached for a day, here and at Cloudflare
sello = lambda t: re.sub(r'\.(jpg|json|webm|mp4|m4a|css|js|svg|pack|bin)(["`])', lambda m: f'.{m.group(1)}?v={v}{m.group(2)}', t)
open("deploy-poker/site/index.html", "w").write(sello(s.replace(a, head)).replace('/og.jpg"', f'/og.jpg?v={v}"'))   # a new share image is a new address for the networks that keep it
open("deploy-poker/site/fin.js", "w").write(sello(open("web/fin.js").read()))   # the ending's own files carry the stamp too
P
du -sh "$D" | cut -f1
