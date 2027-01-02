import { Engine, failure } from "./engine";
import type { TypstCompileRequest, TypstCompileResponse } from "./protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const send = (message: TypstCompileResponse) => scope.postMessage(message);

// One export per worker: termination releases the WASM heap, manuscript, and images.
scope.onmessage = async ({ data }: MessageEvent<TypstCompileRequest>) => {
  try {
    send({ type: "progress", message: "Loading the typesetter…" });
    const engine = new Engine();
    send({ type: "progress", message: "Typesetting your PDF…" });
    const { pdf, svg, sizes } = await engine.proof(data);
    const buffer = new ArrayBuffer(pdf.byteLength);
    const bytes = new Uint8Array(buffer);
    bytes.set(pdf);
    scope.postMessage(
      {
        type: "pdf",
        bytes,
        svg,
        pageSizes: sizes,
      } satisfies TypstCompileResponse,
      [buffer],
    );
  } catch (error) {
    send(failure(error, "The typesetter could not create a PDF."));
  }
};
