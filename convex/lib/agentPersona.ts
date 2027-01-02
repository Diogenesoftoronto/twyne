import type { Persona } from "../../src/types";
import type { AgentPersona } from "../agentPrompts";

// Apart from agentPrompts.ts so the browser can build a request without
// loading the prompts and the AI SDK behind them.
/** Convert a Persona (UI) to an AgentPersona (LLM) shape. */
export function toAgentPersona(p: Persona): AgentPersona {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    description: p.description,
    focus: p.focus,
    backstory: p.backstory,
    criticalMethod: p.criticalMethod,
    voice: p.voice,
    signatureMoves: p.signatureMoves,
    hallmarks: p.hallmarks,
    avoidances: p.avoidances,
    sampleLines: p.sampleLines,
    providerId: p.providerId,
    model: p.model,
    temperature: p.temperature,
    color: p.color,
    icon: p.icon,
  };
}
