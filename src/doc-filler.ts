import * as fs from "fs";
import * as path from "path";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";

export interface TemplateData {
  nome_processo: string;
  setor_inicial: string;
  setor_final: string;
  setores_processo_passa: string;
  "começa_por_outro_processo": string;
  entrada_do_processo: string;
  passo_passo: string;
  documentos: string;
  info_complementares: string;
}

// Map of exact label text (as the LLM returns) → template key
const LABEL_MAP: Array<[string, keyof TemplateData]> = [
  ["Nome do processo:",                                              "nome_processo"],
  ["Qual setor inicia o processo:",                                  "setor_inicial"],
  ["Qual setor finaliza o processo:",                                "setor_final"],
  ["Por quais setores o processo passa:",                            "setores_processo_passa"],
  ["Este processo começa a partir de outro processo? Se sim, qual?", "começa_por_outro_processo"],
  ["Qual é a entrada do processo:",                                  "entrada_do_processo"],
  ["Passo a passo do processo:",                                     "passo_passo"],
  ["Documentos:",                                                    "documentos"],
  ["Informações complementares:",                                    "info_complementares"],
];

/**
 * Parseia a resposta da LLM linha a linha, sem regex lookahead.
 * Identifica labels conhecidos e acumula o conteúdo até o próximo label.
 */
export function parseLlmResponse(response: string): TemplateData {
  const result: Partial<TemplateData> = {};
  const lines = response.split("\n");

  let currentKey: keyof TemplateData | null = null;
  const buffer: string[] = [];

  const flush = () => {
    if (currentKey !== null) {
      result[currentKey] = buffer.join("\n").trim();
      buffer.length = 0;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const found = LABEL_MAP.find(
      ([label]) => trimmed.toLowerCase() === label.toLowerCase()
    );
    if (found) {
      flush();
      currentKey = found[1];
    } else if (currentKey !== null) {
      buffer.push(line);
    }
  }
  flush();

  const data: TemplateData = {
    nome_processo:               result["nome_processo"]               ?? "",
    setor_inicial:               result["setor_inicial"]               ?? "",
    setor_final:                 result["setor_final"]                 ?? "",
    setores_processo_passa:      result["setores_processo_passa"]      ?? "",
    "começa_por_outro_processo": result["começa_por_outro_processo"]   ?? "",
    entrada_do_processo:         result["entrada_do_processo"]         ?? "",
    passo_passo:                 result["passo_passo"]                 ?? "",
    documentos:                  result["documentos"]                  ?? "",
    info_complementares:         result["info_complementares"]         ?? "",
  };

  console.log("\n📋 Dados extraídos da resposta LLM:");
  for (const [key, value] of Object.entries(data)) {
    const preview = value ? value.slice(0, 80).replace(/\n/g, " ") : "(vazio)";
    console.log(`  ${key}: ${preview}`);
  }

  return data;
}

/**
 * Preenche o template.docx com os dados e salva o resultado.
 */
export function fillTemplate(data: TemplateData, outputPath: string): void {
  const templatePath = path.resolve(process.cwd(), "template", "template.docx");
  const content = fs.readFileSync(templatePath, "binary");

  const zip = new PizZip(content);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{{", end: "}}" },
  });

  doc.render(data);

  const buf = doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(outputPath, buf);
}
