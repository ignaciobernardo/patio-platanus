#!/usr/bin/env bash
# usage: blender/render.sh [patio.py args...]   e.g. --mode final --save
cd "$(dirname "$0")/.."
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python blender/patio.py -- "$@" 2>&1 | grep -E "Error|Traceback|WARN|WROTE|line [0-9]+|Time:|Exception" | sort | uniq -c | tail -30
