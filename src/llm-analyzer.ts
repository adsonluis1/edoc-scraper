import OpenAI from "openai";
import * as fs from "fs";
import * as path from "path";
import { Processo } from "./types";
import { parseLlmResponse, fillTemplate } from "./doc-filler";

// Validação da OPENAI_API_KEY no topo do módulo (na inicialização)
const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey || apiKey.trim() === "") {
  console.error(
    "OPENAI_API_KEY não está definida ou está vazia. Configure a variável de ambiente antes de executar."
  );
  process.exit(1);
}

const openai = new OpenAI({ apiKey });

/**
 * Constrói o prompt individual de um processo (mantido para testes de Property 1).
 * Exportada para facilitar testes unitários.
 */
export function buildPrompt(processo: Processo): string {
  return `Você receberá uma lista de trâmites de um processo administrativo em formato JSON.

Processo: ${processo.valor}

Trâmites:
${JSON.stringify(processo.tramites, null, 2)}

Sua tarefa:
1. Ordene os trâmites cronologicamente pelo campo "enviado-em" (do mais antigo para o mais recente).
2. Gere um fluxograma textual do caminho percorrido pelo processo entre setores e funcionários, seguindo EXATAMENTE este padrão para cada trâmite:

PROCESSO {número}
[{data/hora enviado-em}]
{setor de origem}
({funcionário de origem})
↓
{setor de destino}
({funcionário de destino})
Trâmite: "{texto do trâmite}"
Recebido em: {data/hora recebido-em}
━━━━━━━━━━━━━━━━━━━━

3. Substitua valores ausentes, vazios ou inválidos por "Não informado".
4. Remova ruídos visuais como colchetes excessivos [] e hífens desnecessários dos nomes de setores e funcionários.
5. Mantenha a sequência exata de setores conforme ocorreu, sem consolidar ou omitir repetições (idas e voltas devem aparecer).
6. Ao final, adicione um resumo do fluxo no formato:

Resumo do fluxo:
{setor 1}
→ {setor 2}
→ {setor N}

Responda APENAS com o fluxograma textual formatado, sem explicações adicionais.`;
}

/**
 * Constrói o prompt consolidado para análise de múltiplos processos.
 * Exportada para facilitar testes unitários.
 */
export function buildConsolidatedPrompt(processos: Processo[]): string {
  // Resumir os trâmites para reduzir o tamanho do prompt:
  // apenas setor de origem, setor de destino e texto do trâmite
  const resumo = processos
    .filter((p) => p.tramites.length > 0)
    .map((p) => ({
      processo: p.valor,
      tramites: p.tramites.map((t) => ({
        de: t["de-secretaria-setor"],
        para: t["para-secretaria-setor"],
        acao: t.tramite,
        data: t["enviado-em"],
      })),
    }));

  return `Você receberá um resumo dos trâmites de ${resumo.length} processo(s) administrativo(s) do mesmo tipo.

Dados:
${JSON.stringify(resumo, null, 2)}

Com base nesses dados, preencha o formulário abaixo. Seja objetivo e direto. Respostas negativas: escreva apenas "não" ou "não possui".

ATENÇÃO: Responda EXATAMENTE neste formato, mantendo os títulos dos campos idênticos:

Nome do processo:
[nome/tipo do processo]

Qual setor inicia o processo:
[Se o processo for de pagamento: "Setor Demandante ou Fornecedor". Se não for de pagamento: "Setor Demandante"]

Qual setor finaliza o processo:
[setor que encerra o processo ou para onde encaminha ao final]

Por quais setores o processo passa:
[setores em ordem separados por " > "]

Este processo começa a partir de outro processo? Se sim, qual?
[sim e nome do processo, ou não]

Qual é a entrada do processo:
[o que faz esse processo começar]

Passo a passo do processo:
[etapas numeradas em ordem, com responsável e o que acontece em aprovação/reprovação]

Documentos:
[lista de documentos gerados no processo]

Informações complementares:
[informações adicionais relevantes ou "não possui"]`;
}

/**
 * Analisa todos os processos de forma consolidada via OpenAI.
 * Compara os trâmites entre processos e gera um único fluxograma padrão.
 * Salva o resultado em resultado-analise-consolidado.txt na raiz do projeto.
 */
export async function analyzeAllProcesses(processos: Processo[], nmTipoProcesso: string): Promise<string> {
  const comTramites = processos.filter((p) => p.tramites.length > 0);

  if (comTramites.length === 0) {
    console.warn("Nenhum processo com trâmites encontrado. Pulando análise consolidada.");
    return "";
  }

  console.log(`\n🔍 Analisando ${comTramites.length} processo(s) de forma consolidada...`);

  const prompt = buildConsolidatedPrompt(processos);

  try {
    const completion = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 120000 }
    );
    const response = completion.choices[0]?.message?.content ?? "";

    console.log(response);

    const safeName = nmTipoProcesso.replace(/[/\\:*?"<>|]/g, "-");
    const outputTxt = path.resolve(process.cwd(), `resultado-analise-${safeName}.txt`);
    fs.writeFileSync(outputTxt, response, "utf-8");
    console.log(`\n💾 Análise consolidada salva em: ${outputTxt}`);

    const data = parseLlmResponse(response);
    const outputDocx = path.resolve(process.cwd(), `resultado-analise-${safeName}.docx`);
    fillTemplate(data, outputDocx);
    console.log(`📄 Documento Word salvo em: ${outputDocx}`);

    return response;
  } catch (err) {
    if (err instanceof OpenAI.APIError) {
      console.error(`Erro na API OpenAI — código: ${err.code}, mensagem: ${err.message}`);
      return "";
    }
    throw err;
  }
}

/**
 * @deprecated Use analyzeAllProcesses para análise consolidada.
 * Mantido apenas para compatibilidade com testes existentes (Properties 3, 4, 5).
 */
export async function analyzeTramites(processo: Processo): Promise<string> {
  if (processo.tramites.length === 0) {
    console.warn(`Processo ${processo.valor} não possui trâmites. Pulando análise.`);
    return "";
  }

  console.log(`Analisando processo ${processo.valor}...`);

  const prompt = buildPrompt(processo);

  try {
    const completion = await openai.chat.completions.create(
      {
        model: "gpt-4o",
        messages: [{ role: "user", content: prompt }],
      },
      { timeout: 120000 }
    );
    const response = completion.choices[0]?.message?.content ?? "";

    console.log(response);

    const outputPath = path.resolve(
      process.cwd(),
      `resultado-analise-${processo.valor}.txt`
    );
    fs.writeFileSync(outputPath, response, "utf-8");

    return response;
  } catch (err) {
    if (err instanceof OpenAI.APIError) {
      console.error(`Erro na API OpenAI — código: ${err.code}, mensagem: ${err.message}`);
      return "";
    }
    throw err;
  }
}
