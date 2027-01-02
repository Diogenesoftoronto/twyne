/**
 * Holds the two versions of the corrector to the same bytes.
 *
 *   bun conformance/compare.ts [step,step] [--text=file] [--lines=n] [--passages=file] [--show=n]
 *
 * Every sentence of `cases.txt` and every passage of `passages.txt` goes to both
 * builds in all four dialects; `--text` adds the lines of another file, and
 * `--passages` the passages of another. Without steps it compares them all, then
 * the whole reading.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

const here = import.meta.dir
const STEPS = ["tokens", "tags", "slips", "rules", "grammar", "points", "dates", "style", "digest", "guesses"] as const
type Step = (typeof STEPS)[number] | "read" | "judge" | "words" | "notes"
type Answer = "corrector_read" | "corrector_judge" | "corrector_words" | "corrector_notes" | "corrector_probe"

const args = process.argv.slice(2)
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const chosen = args.find((a) => !a.startsWith("--"))?.split(",") as Step[] | undefined
const show = Number(option("show") ?? 3)

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class Engine {
	spent = 0
	private constructor(
		readonly name: string,
		private readonly x: Record<string, CallableFunction> & { memory: WebAssembly.Memory },
		private readonly pack: number,
		private readonly packSize: number,
	) {}

	static async load(name: string, path: string, pack: Uint8Array) {
		const { instance } = await WebAssembly.instantiate(readFileSync(path), {})
		const x = instance.exports as never as Record<string, CallableFunction> & { memory: WebAssembly.Memory }
		x.__wasm_call_ctors?.()
		const at = Engine.take(x, pack.length)
		new Uint8Array(x.memory.buffer).set(pack, at)
		return new Engine(name, x, at, pack.length)
	}

	private static take(x: Record<string, CallableFunction>, size: number): number {
		return (x.corrector_alloc ? x.corrector_alloc(size) : x.blood_alloc(size, 16)) >>> 0
	}

	private give(at: number, size: number) {
		if (this.x.corrector_free) this.x.corrector_free(at, size)
		else this.x.blood_free(at)
	}

	ask(what: Answer, request: Uint8Array): Uint8Array {
		const from = performance.now()
		const at = Engine.take(this.x, request.length || 1)
		new Uint8Array(this.x.memory.buffer).set(request, at)
		let room = 1 << 16
		let out = Engine.take(this.x, room)
		let size = this.x[what](this.pack, this.packSize, at, request.length, out, room) >>> 0
		if (size > room) {
			this.give(out, room)
			room = size
			out = Engine.take(this.x, room)
			size = this.x[what](this.pack, this.packSize, at, request.length, out, room) >>> 0
		}
		const answer = new Uint8Array(this.x.memory.buffer).slice(out, out + size)
		this.give(out, room)
		this.give(at, request.length || 1)
		this.spent += performance.now() - from
		return answer
	}
}

/** Numbers are 32 bits, little end first; text is its length and then its bytes. */
function request(...parts: (number | string | Uint8Array)[]): Uint8Array {
	const chunks = parts.map((p) => {
		if (typeof p === "number") return new Uint8Array(new Uint32Array([p]).buffer)
		const bytes = typeof p === "string" ? encoder.encode(p) : p
		return Buffer.concat([new Uint8Array(new Uint32Array([bytes.length]).buffer), bytes])
	})
	return new Uint8Array(Buffer.concat(chunks))
}

/** The sentences of `cases.txt`, without their marks. */
function cases(): string[] {
	return readFileSync(join(here, "cases.txt"), "utf8")
		.split("\n")
		.filter((l) => l.includes("|") && !l.startsWith("#"))
		.map((l) => l.split("|")[1].trim().replace(/[[\]]/g, ""))
}

/** Passages are parted by a blank line; the lines of one are its paragraphs. */
function passages(file: string): string[][] {
	return readFileSync(file, "utf8")
		.split(/\n\s*\n/)
		.map((p) => p.split("\n").filter((l) => l.trim() && !l.startsWith("#")))
		.filter((p) => p.length)
}

const pack = new Uint8Array(readFileSync(join(here, "../dist/english.pack")))
const rust = await Engine.load("rust", option("rust") ?? join(here, "../.cache/target/wasm32-unknown-unknown/release/corrector.wasm"), pack)
const blood = await Engine.load("blood", option("blood") ?? join(here, "../.cache/corrector.blood.wasm"), pack)

const others = option("passages")
const pieces = [...passages(join(here, "passages.txt")), ...(others ? passages(others) : [])]
const lines = [...cases(), ...pieces.flat()]
const more = option("text")
if (more) {
	const all = readFileSync(more, "utf8").split("\n").filter((l) => l.trim())
	const want = Number(option("lines") ?? 200)
	const gap = Math.max(1, Math.floor(all.length / want))
	for (let i = 0; i < all.length && lines.length < want + 400; i += gap) lines.push(all[i].slice(0, 4000))
}

let failed = 0
function compare(step: Step, what: Answer, ask: Uint8Array, about: string): Uint8Array {
	const a = rust.ask(what, ask)
	let b: Uint8Array
	try {
		b = blood.ask(what, ask)
	} catch (error) {
		b = encoder.encode(`stopped: ${error}`)
	}
	if (Buffer.compare(a, b) !== 0) {
		const seen = (wrong.get(step) ?? 0) + 1
		wrong.set(step, seen)
		failed++
		if (seen <= show) {
			const binary = step === "digest"
			const text = (d: Uint8Array) => (binary ? Buffer.from(d).toString("hex") : decoder.decode(d))
			const [x, y] = [text(a), text(b)]
			let at = 0
			while (at < x.length && x[at] === y[at]) at++
			const near = Math.max(0, at - 120)
			console.log(`\n${step}: ${about}\n  rust  …${x.slice(near, at + 160)}\n  blood …${y.slice(near, at + 160)}`)
		}
	}
	return a
}
const wrong = new Map<Step, number>()

/** Two short lists of kept words, so that both ways are tried. */
const KEPT = [[], ["ailsa", "harbour", "teh"]]
const wanted = (step: Step) => !chosen || chosen.includes(step)

for (const [n, step] of STEPS.entries()) {
	if (!wanted(step)) continue
	if (step === "guesses") {
		const words = [...new Set(lines.join(" ").toLowerCase().match(/[a-z']{3,}/g))].slice(0, 400)
		for (const word of words) {
			const typed = word.length > 5 ? word.slice(0, 2) + word[3] + word[2] + word.slice(4) : `${word}e`
			compare(step, "corrector_probe", request(n, 1, 0, 0, typed), typed)
		}
		continue
	}
	for (const [i, line] of lines.entries())
		for (let dialect = 0; dialect < 4; dialect++) {
			const kept = KEPT[(i + dialect) % 2]
			compare(step, "corrector_probe", request(n, dialect, kept.length, ...kept, i % 7 === 3 ? 1 + (i % 4) : 0, line), line.slice(0, 160))
		}
}
if (wanted("notes")) compare("notes", "corrector_notes", request(), "every note")
for (const [p, piece] of pieces.entries())
	for (let dialect = 0; dialect < 4; dialect++) {
		if (!wanted("read") && !wanted("judge")) break
		const ask = request(dialect, 0, piece.length, ...piece.flatMap((l, i) => [i, 0, l]))
		const answer = wanted("read") ? compare("read", "corrector_read", ask, `passage ${p + 1}`) : rust.ask("corrector_read", ask)
		const view = new DataView(answer.buffer)
		let at = 4 + view.getUint32(0, true)
		const parts: (number | Uint8Array)[] = []
		for (let i = 0; i < piece.length; i++) {
			const size = view.getUint32(at, true)
			parts.push(i, answer.slice(at + 4, at + 4 + size))
			at += 4 + size
		}
		if (wanted("judge")) compare("judge", "corrector_judge", request(dialect, 0, piece.length, ...parts), `passage ${p + 1}`)
	}
if (wanted("words"))
	for (const [i, line] of lines.entries()) {
		const starts = [...line.matchAll(/[A-Za-z]{4,}/g)].map((m) => m.index)
		for (const start of starts.filter((_, k) => (k + i) % 5 === 0).slice(0, 4)) {
			const at = encoder.encode(line.slice(0, start)).length + 1
			compare("words", "corrector_words", request(i % 4, 0, 0, at, 8, line), `${line.slice(start, start + 12)} in ${line.slice(0, 80)}`)
		}
	}

const steps = [...STEPS, "notes", "read", "judge", "words"] as Step[]
console.log(steps.filter(wanted).map((s) => `${s} ${wrong.has(s) ? `${wrong.get(s)} differ` : "same"}`).join(", "))
console.log(`${lines.length} lines; rust ${Math.round(rust.spent)} ms, blood ${Math.round(blood.spent)} ms`)
process.exit(failed ? 1 : 0)
