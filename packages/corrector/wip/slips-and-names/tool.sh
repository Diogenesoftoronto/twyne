#!/bin/bash
# tool.sh <before|after> build            compiles the tools of that tree and builds its own pack
# tool.sh <before|after> compile          compiles only
# tool.sh <before|after> <command> …      runs them
# Never writes outside the tree: the pack goes to its own dist/.
W="$(cd "$(dirname "$0")" && pwd)"/$1; shift
if [ "$1" = build ] || [ "$1" = compile ]; then
	cd $W/tools && nice -n 5 toolbox run -c twyne-build env CARGO_TARGET_DIR=$W/.cache/target CARGO_BUILD_JOBS=3 CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_INCREMENTAL=true CARGO_PROFILE_RELEASE_DEBUG=0 cargo build --release --offline 2>&1 | grep -E '^(error|warning: unused)|^ +-->|panicked|Finished' ; [ ${PIPESTATUS[0]} = 0 ] || exit 1
	[ "$1" = compile ] && exit 0
fi
cd $W/tools && exec nice -n 5 $W/.cache/target/release/corrector-tools "$@"
