#!/bin/bash
# Assembles the film: the six shots cut in order, the film look (halation, bloom, grain, vignette), fade to black and the logo.
# usage: tools/video.sh <frames dir with film_<shot>/NNNN.png> <out.mp4> [shots...]
set -e
cd "$(dirname "$0")/.."
SRC=$1; OUT=$2; shift 2
SHOTS="${@:-1_cartel 2_patio 3_cowork 4_mesa 5_detalle 6_hoja}"
TMP=$(mktemp -d); : > $TMP/list.txt
for s in $SHOTS; do for f in $SRC/film_$s/*.png; do echo "file '$PWD/$f'" >> $TMP/list.txt; done; done
N=$(wc -l < $TMP/list.txt | tr -d ' '); DUR=$(echo "$N / 24" | bc -l); FADE=$(echo "$DUR - 0.9" | bc -l)
magick -background none -density 300 web/logo.svg -resize 400x $TMP/logo.png
HI="curves=all='0/0 0.68/0 1/1'"
ffmpeg -v error -y -r 24 -f concat -safe 0 -i $TMP/list.txt -loop 1 -t 2.6 -r 24 -i $TMP/logo.png -filter_complex "
[0:v]format=gbrp,split=3[a][b][c];
[b]$HI,gblur=sigma=7,colorchannelmixer=rr=0.60:gg=0.19:bb=0.07[hal];
[c]$HI,gblur=sigma=26,colorchannelmixer=rr=0.30:gg=0.30:bb=0.30[blo];
[a][hal]blend=all_mode=screen[x];[x][blo]blend=all_mode=screen,
noise=alls=11:allf=t,gblur=sigma=0.45,vignette=PI/5.5,fade=t=out:st=$FADE:d=0.9[film];
color=black:s=1280x720:r=24:d=2.6[bk];[1:v]format=rgba,fade=t=in:st=0.3:d=0.8:alpha=1[lg];
[bk][lg]overlay=(W-w)/2:(H-h)/2:shortest=1,noise=alls=7:allf=t,format=gbrp[end];
[film][end]concat=n=2:v=1,format=yuv420p[v]" -map "[v]" -c:v libx264 -crf 15 -preset slow -movflags +faststart "$OUT"
rm -rf $TMP; echo "WROTE $OUT ($N frames + logo)"
