#!/bin/bash
# Assembles deploy-poker/site from the page as it is in web/2 (flat folder, same-origin sign-up service). Local only: it uploads nothing.
set -euo pipefail
cd "$(dirname "$0")/.."; D=deploy-poker/site; mkdir -p "$D"
cp web/base.css web/fx.js web/logo.svg web/glow.m4a web/calm.jpg web/calm.mp4 web/calm.webm web/ficha.json web/info_cards.json web/info_cards_v.json \
   web/mesa.jpg web/mesa[1-5].jpg web/mesa_v.jpg web/mesa_v[1-5].jpg web/carta[1-5].jpg web/hoja_v2.jpg web/hoja2.json "$D/"
python3 - <<'P'
s = open("web/2/index.html").read().replace('from "../', 'from "./').replace("../", "")
head = '''<link rel="icon" href="favicon.svg" />
<meta name="description" content="Platanus Poker Night 2026 with AWS. 24 jugadores, tres mesas y una mesa final en el patio de Platanus." />
<meta property="og:title" content="Platanus Poker Night 2026" />
<meta property="og:image" content="https://poker.platan.us/og.png" />
<meta name="twitter:card" content="summary_large_image" />'''
a = '<link rel="icon" href="data:," />'; assert a in s
import re, time
v = time.strftime("%m%d%H%M")                                  # a stamp on every asset URL: images are cached for a day, here and at Cloudflare
s = re.sub(r'\.(jpg|json|webm|mp4|m4a|css|js|svg)(["`])', lambda m: f'.{m.group(1)}?v={v}{m.group(2)}', s.replace(a, head))
open("deploy-poker/site/index.html", "w").write(s)
P
du -sh "$D" | cut -f1
