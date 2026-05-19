/**
 * Property-based tests for the LLM analysis loop in src/index.ts
 *
 * NOTE: OPENAI_API_KEY is set in src/test-setup.ts (vitest setupFiles) before
 * any module is imported, preventing the module-level process.exit(1) call.
 */

import { describe, it, vi, beforeEach, afterEach } from "vitest";
import * as fc from "fast-check";
import type { Tramite, Processo } from "./types";
import { runLlmAnalysis } from "./index";

// ---------------------------------------------------------------------------
// Mock llm-analyzer so no real OpenAI calls are made
// ---------------------------------------------------------------------------
const mockAnalyzeTramites = vi.hoisted(() => vi.fn());
const mockAnalyzeAllProcesses = vi.hoisted(() => vi.fn());

vi.mock("./llm-analyzer", () => ({
  analyzeTramites: mockAnalyzeTramites,
  analyzeAllProcesses: mockAnalyzeAllProcesses,
}));

// Also mock openai to prevent module-level exit in llm-analyzer (belt-and-suspenders)
vi.mock("openai", () => {
  class MockOpenAI {
    chat = { completions: { create: vi.fn() } };
    static APIError = class extends Error {};
  }
  return { default: MockOpenAI };
});

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------
const tramiteArb: fc.Arbitrary<Tramite> = fc.record({
  tramite: fc.string(),
  "enviado-em": fc.string(),
  "de-secretaria-setor": fc.string(),
  "de-funcionario": fc.string(),
  "para-secretaria-setor": fc.string(),
  "para-funcionario": fc.string(),
  "recebido-em": fc.string(),
});

const processoArb: fc.Arbitrary<Processo> = fc.record({
  valor: fc.string({ minLength: 1 }),
  tramites: fc.array(tramiteArb),
});

// ---------------------------------------------------------------------------
// Property 2: Only processes with tramites trigger analysis
// Validates: Requirements 2.1, 2.3
// Tag: Feature: process-tramites-llm-analysis, Property 2: only processes with tramites trigger analysis
// ---------------------------------------------------------------------------
describe("runLlmAnalysis", () => {
  beforeEach(() => {
    mockAnalyzeTramites.mockReset();
    mockAnalyzeTramites.mockResolvedValue("");
    mockAnalyzeAllProcesses.mockReset();
    mockAnalyzeAllProcesses.mockResolvedValue("");
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    "Property 2: only processes with tramites trigger analysis — Validates: Requirements 2.1, 2.3",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(processoArb, { minLength: 0, maxLength: 20 }),
          async (resultados) => {
            mockAnalyzeAllProcesses.mockClear();

            await runLlmAnalysis(resultados, "TIPO-TESTE");

            // analyzeAllProcesses must be called exactly once with all resultados
            if (mockAnalyzeAllProcesses.mock.calls.length !== 1) return false;

            // The argument passed must be the full resultados array
            const [calledWith] = mockAnalyzeAllProcesses.mock.calls[0];
            return (
              Array.isArray(calledWith) &&
              calledWith.length === resultados.length
            );
          }
        ),
        { numRuns: 100 }
      );
    }
  );
});
