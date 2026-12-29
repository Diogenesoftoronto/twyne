#!/bin/bash
# census.sh <before|after> <words> <codes> [more]   counts notes in the three kinds of text at once
P="$(cd "$(dirname "$0")" && pwd)"; W=$P/$1; w=$2; c=$3; shift 3
T=${TEXTS:?a folder with wiki.txt, gut.txt and c4.txt}
o=$W/.cache/census; mkdir -p $o
for t in wiki gut c4; do $P/tool.sh $(basename $W) census $w $T/$t.txt --code=$c "$@" > $o/$t 2>&1 & done; wait
cat $o/{wiki,gut,c4}
