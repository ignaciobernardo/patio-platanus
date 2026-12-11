# syntax=docker/dockerfile:1
# poker.platan.us: el patio de Platanus (video + página estática). Solo nginx y los archivos, sin build.
FROM nginx:1.29.5-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY site/ /usr/share/nginx/html/
# Cloudflare cachea js, css y medios aunque nginx diga otra cosa; con la huella en la URL un index.html nuevo nunca carga un archivo viejo.
RUN cd /usr/share/nginx/html && for f in fx.js base.css calm.webm calm.mp4 calm.jpg info.jpg glow.m4a logo.svg; do \
      h=$(md5sum "$f" | cut -c1-10); sed -i "s|\"\(\./\)\{0,1\}$f\"|\"./$f?v=$h\"|g" index.html; \
    done && grep -c '?v=' index.html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
