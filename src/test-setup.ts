// This file runs before any test module is imported.
// Setting OPENAI_API_KEY here prevents llm-analyzer.ts from calling process.exit(1)
// at module-level initialization.
process.env.OPENAI_API_KEY = "test-key";
