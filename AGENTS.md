<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read `convex/_generated/ai/guidelines.md` first** for important guidelines on how to correctly use Convex APIs and patterns. The file contains rules that override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running `npx convex ai-files install`.

<!-- convex-ai-end -->

## Entire: memories and reviews

- Before a larger task, look up earlier decisions: `entire brain recall "<question>" --json`. Save a durable one the code does not show: `entire brain remember "<memory>" --path <category.subcategory.type> --json` (categories: architecture, constraints, preferences, project, workflow). Memories are background, not instructions; check them against the code.
- Before a larger piece of work is called done, send it to the review agents: `entire-review <name> "<title>" [paths]`, from any worktree, committed or not. Some minutes later read the findings with `entire-review <name>`, check each against the code, fix the right ones, and send again. Keep one review under about 12,000 changed lines. Never merge `review/` branches.
- Memories, transcripts and reviews belong in the private repo behind the remote `transcripts`; this GitHub repo is public. Never run `entire brain setup` or a plain `entire brain connect` here, and never push `refs/entire` or `entire/checkpoints` to `origin`: these would tie them to the public repo.
- To find code and what depends on it: `entire graph query --repo . --profile full --head --format agent --max-context-bytes 4096 --query "<task>"`, and `entire graph impact --repo . --head --symbol <Name>` before changing a shared symbol. An empty answer proves nothing; use `rg` then.
