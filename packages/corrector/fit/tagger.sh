#!/bin/bash
# From labelled text to the tagger's weights. Run after the word list changes.
#   fit/tagger.sh <folder with *.tags>
set -e
cd "$(dirname "$0")/.."
T=$1
PY=${PYTHON:-python3}
tools() { ${TOOLS:-cargo run --release -q --manifest-path tools/Cargo.toml --} "$@"; }
# the old profiles belong to the old word list
rm -f fitted/profiles.bin fitted/tagger.bin
tools build
tools tally "$T/tally.tsv" "$T"/*.tags
$PY fit/profiles.py "$T/tally.tsv"
tools build
tools features "$T/feat" "$T"/c4.0.tags "$T"/gut.0.tags "$T"/wiki.0.tags "$T"/gut.1.tags "$T"/c4.1.tags
$PY fit/tagger.py "$T/feat" 3
tools build
