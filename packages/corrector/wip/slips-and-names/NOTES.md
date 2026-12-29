# Widening the spelling, slips and names: where it stands (29 December 2026)

The six repairs are merged in `rust/src`, `blood/src` and `conformance/cases.txt`.
Nothing of what follows is in the shared tree. It is all in this folder.

## Half done
- `after/`: a whole copy of the package with its own pack. Refresh its Rust and data
  from the shared tree before going on. `tool.sh after <command>`, `score.sh after` (4 s),
  `census.sh after <words> <codes>`. Blood refuses a package folder with a link in it.
- `after/tools/src/`: `kin` (listed pairs a slip apart), `uses` (their places in text),
  `fit` (one shared model for all pairs), `judge` and `trial` (what it catches and what it
  marks wrongly on held-out text), `ways` (how the texts write a name; never run yet).
- `lab/t2/kin.model`: the longest fit (420 s, 18.3M uses, held-out loss 0.247). Not judged
  yet. `lab/kin.model` is the 80-second one, which was judged.
- `after/data/names.txt`: about 1,240 names written by hand. Still to do: "FitBit" should be
  "Fitbit"; take out "Jimmy Buffett" and "Walter Reed", seen in the test sentences.
- `lab/units.txt`: 63,178 names and compounds whose written forms are to be counted.

## Known
- 80-second model, missed confused words caught / marks per 1,000 words of right text:
  limit -4: 23% / 0.33; -3: 17.5% / 0.13; -2: 13% / 0.056; -1: 9% / 0.023.
  On Wikipedia at -1 about three marks in four were real slips. Novels are worse: thee, oft, 'ad.
- Room: the pack is 7.47 MB of 8. A pair costs about 7 bytes in the shared model, 944 bytes
  a member in `confusables.txt`.
- LanguageTool's sentences may be used to measure, never to copy from.

## Next, in order
1. Mend our own false marks first (to/too before *much*, its/it's after a verb, no/now): they
   use up the room that new checks need.
2. Names: run `ways` on c4, wiki and gut, choose the names, then a pack section and a step.
3. Judge `lab/t2/kin.model`, set a bar for each pair on edited text, ship the pairs that pass.
4. Compounds: together or apart, by counts and by the tagger.
5. A slip inside a name of several words.
