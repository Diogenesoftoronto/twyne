#!/bin/bash
# score.sh <before|after> [sure]   marks the evaluation sentences, three parts at a time, and scores them
P="$(cd "$(dirname "$0")" && pwd)"; W=$P/$1; shift
d=$W/.cache/eval/parts; mkdir -p $d
[ -f $d/lt.0 ] || split -n l/3 -d -a 1 $W/.cache/eval/lt.jsonl $d/lt.
for i in 0 1 2; do $P/tool.sh $(basename $W) mark $d/lt.$i $d/ours.$i >/dev/null & done; wait
cat $d/ours.{0,1,2} > $W/.cache/eval/ours.jsonl
cd $W/.cache/eval && python3 score.py "$@"
