/**
 * Property-based tests for src/llm-analyzer.ts
 *
 * NOTE: OPENAI_API_KEY is set in src/test-setup.ts (vitest setupFiles) before
 * any module is imported, preventing the module-level process.exit(1) call.
 */

import { describe, it, vi, beforeEach, afterEach } from "vitest";
import * as fc from "fast-check";
import * as fs from "fs";
import * as path from "path";
import { buildPrompt, analyzeTramites } from "./llm-analyzer";
import type { Tramite } from "./types";
import OpenAI from "openai";

// ---------------------------------------------------------------------------
// Mock the openai module so no real HTTP calls are made.
// vi.hoisted ensures mockCreate is available inside the vi.mock factory
// (which is hoisted to the top of the file by Vitest's transform).
// ---------------------------------------------------------------------------
const mockCreate = vi.hoisted(() => vi.fn());

vi.mock("openai", () => {
  class APIError extends Error {
    status: number;
    code: string | null | undefined;
    constructor(
      status: number,
      error: { message?: string; code?: string } | null,
      message: string,
      _headers: Record<string, string>
    ) {
      super(message);
      this.name = "APIError";
      this.status = status;
      this.code = error?.code ?? undefined;
    }
  }

  class MockOpenAI {
    chat = { completions: { create: mockCreate } };
    static APIError = APIError;
  }

  return { default: MockOpenAI };
});

// ---------------------------------------------------------------------------
// Arbitrary for Tramite — generates objects with all Tramite fields as strings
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

// ---------------------------------------------------------------------------
// Property 1: Prompt contains process number and tramites JSON
// Validates: Requirements 3.1
// Tag: Feature: process-tramites-llm-analysis, Property 1: prompt contains process number and tramites JSON
// ---------------------------------------------------------------------------
describe("buildPrompt", () => {
  it(
    "Property 1: prompt contains process number and tramites JSON — Validates: Requirements 3.1",
    () => {
      fc.assert(
        fc.property(
          fc.record({
            valor: fc.string({ minLength: 1 }),
            tramites: fc.array(tramiteArb, { minLength: 1 }),
          }),
          (processo) => {
            const prompt = buildPrompt(processo);
            // buildPrompt uses JSON.stringify(tramites, null, 2) — pretty-printed
            return (
              prompt.includes(processo.valor) &&
              prompt.includes(JSON.stringify(processo.tramites, null, 2))
            );
          }
        ),
        { numRuns: 100 }
      );
    }
  );
});

// ---------------------------------------------------------------------------
// Property 3: API error is logged and does not propagate
// Validates: Requirements 3.4
// Tag: Feature: process-tramites-llm-analysis, Property 3: API error is logged and does not propagate
// ---------------------------------------------------------------------------
describe("analyzeTramites", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    mockCreate.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    "Property 3: API error is logged and does not propagate — Validates: Requirements 3.4",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 400, max: 599 }),
          fc.string(),
          async (statusCode, errorMessage) => {
            // Build an APIError using the (mocked) OpenAI.APIError constructor.
            // Pass the statusCode as the `code` field in the error body so that
            // apiError.code is set and can be verified in the log output.
            const apiError = new OpenAI.APIError(
              statusCode,
              { message: errorMessage, code: String(statusCode) },
              errorMessage,
              {}
            );
            mockCreate.mockRejectedValue(apiError);
            consoleErrorSpy.mockClear();

            const processo = {
              valor: "TEST-001",
              tramites: [
                {
                  tramite: "tramite de teste",
                  "enviado-em": "2024-01-01",
                  "de-secretaria-setor": "Setor A",
                  "de-funcionario": "Func A",
                  "para-secretaria-setor": "Setor B",
                  "para-funcionario": "Func B",
                  "recebido-em": "2024-01-02",
                },
              ],
            };

            // analyzeTramites must resolve (not reject)
            const result = await analyzeTramites(processo);

            // Should return empty string on API error
            if (result !== "") return false;

            // console.error must have been called with a string containing the code and message
            const calls = consoleErrorSpy.mock.calls;
            if (calls.length === 0) return false;

            const loggedString = calls[calls.length - 1][0] as string;
            return (
              typeof loggedString === "string" &&
              loggedString.includes(String(apiError.code)) &&
              loggedString.includes(errorMessage)
            );
          }
        ),
        { numRuns: 100 }
      );
    }
  );

  // ---------------------------------------------------------------------------
  // Property 5: Response is logged to console
  // Validates: Requirements 5.1
  // Tag: Feature: process-tramites-llm-analysis, Property 5: response is logged to console
  // ---------------------------------------------------------------------------
  it(
    "Property 5: response is logged to console — Validates: Requirements 5.1",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (responseText) => {
            mockCreate.mockResolvedValue({
              choices: [{ message: { content: responseText } }],
            });
            consoleLogSpy.mockClear();

            const processo = {
              valor: "TEST-PROP5",
              tramites: [
                {
                  tramite: "tramite de teste",
                  "enviado-em": "2024-01-01",
                  "de-secretaria-setor": "Setor A",
                  "de-funcionario": "Func A",
                  "para-secretaria-setor": "Setor B",
                  "para-funcionario": "Func B",
                  "recebido-em": "2024-01-02",
                },
              ],
            };

            const filePath = path.resolve(
              process.cwd(),
              `resultado-analise-${processo.valor}.txt`
            );

            try {
              await analyzeTramites(processo);

              // console.log must have been called with the exact response string
              const calls = consoleLogSpy.mock.calls;
              return calls.some((call) => call[0] === responseText);
            } finally {
              try {
                fs.unlinkSync(filePath);
              } catch {
                // ignore cleanup errors
              }
            }
          }
        ),
        { numRuns: 100 }
      );
    }
  );

  // ---------------------------------------------------------------------------
  // Property 4: Response is written to correctly named file
  // Validates: Requirements 5.2, 5.3
  // Tag: Feature: process-tramites-llm-analysis, Property 4: response is written to correctly named file
  // ---------------------------------------------------------------------------
  it(
    "Property 4: response is written to correctly named file — Validates: Requirements 5.2, 5.3",
    async () => {
      // Constrain valor to characters valid in filenames (no path separators or null bytes)
      // fc.stringMatching generates strings matching the given regex pattern
      const filenameSafeString = fc.stringMatching(/^[^/\\\0]+$/);

      await fc.assert(
        fc.asyncProperty(
          filenameSafeString,
          fc.string({ minLength: 1 }),
          async (valor, responseText) => {
            // Mock the OpenAI API to return a successful response
            mockCreate.mockResolvedValue({
              choices: [{ message: { content: responseText } }],
            });

            const filePath = path.resolve(
              process.cwd(),
              `resultado-analise-${valor}.txt`
            );

            // Pre-create the file with different content to cover overwrite behavior (Req 5.3)
            fs.writeFileSync(filePath, "conteudo-anterior-diferente", "utf-8");

            const processo = {
              valor,
              tramites: [
                {
                  tramite: "tramite de teste",
                  "enviado-em": "2024-01-01",
                  "de-secretaria-setor": "Setor A",
                  "de-funcionario": "Func A",
                  "para-secretaria-setor": "Setor B",
                  "para-funcionario": "Func B",
                  "recebido-em": "2024-01-02",
                },
              ],
            };

            try {
              await analyzeTramites(processo);

              // Verify the file exists and contains exactly the response string
              const fileExists = fs.existsSync(filePath);
              if (!fileExists) return false;

              const fileContent = fs.readFileSync(filePath, "utf-8");
              return fileContent === responseText;
            } finally {
              // Clean up the file after each test run
              try {
                fs.unlinkSync(filePath);
              } catch {
                // ignore cleanup errors
              }
            }
          }
        ),
        { numRuns: 100 }
      );
    }
  );
});
