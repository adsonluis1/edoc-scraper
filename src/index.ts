import puppeteer, { Browser, Page } from "puppeteer";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

dotenv.config();

// ─── Types ───────────────────────────────────────────────────────────────────

import { Tramite, Processo } from "./types";
import { analyzeAllProcesses } from "./llm-analyzer";
import { PROCESSOS, ProcessoConfig } from "./processos-config";

// ─── Chrome auto-detection ───────────────────────────────────────────────────

const CHROME_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/snap/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
];

function findChrome(): string {
  const envPath = process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) {
    console.log(`Chrome via CHROME_PATH: ${envPath}`);
    return envPath;
  }

  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) {
      console.log(`Chrome encontrado: ${candidate}`);
      return candidate;
    }
  }

  for (const bin of ["google-chrome", "google-chrome-stable", "chromium-browser", "chromium"]) {
    try {
      const found = execSync(`which ${bin} 2>/dev/null`).toString().trim();
      if (found) {
        console.log(`Chrome via which: ${found}`);
        return found;
      }
    } catch { /* ignora */ }
  }

  throw new Error(
    "   Chrome/Chromium não encontrado!\n" +
    "   Defina CHROME_PATH no .env ou instale o Google Chrome.\n" +
    "   Ubuntu/Debian:  sudo apt install chromium-browser\n" +
    "   Download:       https://www.google.com/chrome/"
  );
}

// ─── Config ──────────────────────────────────────────────────────────────────

const CONFIG = {
  username: process.env.EDOC_USERNAME ?? "",
  password: process.env.EDOC_PASSWORD ?? "",
  headless: process.env.HEADLESS !== "false",
  urls: {
    login: "https://edoc.se.gov.br/docflow/xhtml/docflow/geral/login.jsf",
    dashboard: "https://edoc.se.gov.br/docflow/xhtml/docflow/principal/dashBoard.jsf",
  },
  timeout: 60_000,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function waitAndType(page: Page, selector: string, text: string): Promise<void> {
  await page.waitForSelector(selector, { timeout: CONFIG.timeout });
  await page.click(selector, { clickCount: 3 });
  await page.type(selector, text, { delay: 30 });
}

async function waitAndClick(page: Page, selector: string): Promise<void> {
  await page.waitForSelector(selector, { timeout: CONFIG.timeout });
  await page.click(selector);
}

// ─── Login ───────────────────────────────────────────────────────────────────

async function login(page: Page): Promise<void> {
  console.log("Acessando página de login...");
  await page.goto(CONFIG.urls.login, { waitUntil: "domcontentloaded", timeout: CONFIG.timeout });

  await waitAndType(page, "#userName", CONFIG.username);
  await waitAndType(page, "#password", CONFIG.password);

  console.log("Enviando credenciais...");
  const submitBtn = await page.$('input[name="j_idt71"]');
  if (submitBtn) {
    await submitBtn.click();
  } else {
    await page.keyboard.press("Enter");
  }

  await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: CONFIG.timeout });
  console.log("Login realizado.");
}

// ─── Filtro ──────────────────────────────────────────────────────────────────

async function aplicarFiltro(page: Page, nmTipoProcesso: string): Promise<boolean> {
  console.log("Aplicando filtro no dashboard...");

  await page.evaluate(() => {
    const el = document.querySelectorAll(".rf-ddm-itm.rf-ddm-itm-unsel") as NodeListOf<HTMLElement>
    el[5].click()
  },);

  await page.waitForSelector("#formulariioFiltroProcesso", {
    timeout: CONFIG.timeout,
  });

  await page.evaluate(() => {
    const containerDiv = (document.querySelector("#formulariioFiltroProcesso") as HTMLElement)

    if (containerDiv) {
      const input = containerDiv.children[0].children[0].children[0].children[0].children[0].children[12].children[1].children[0] as HTMLInputElement
      input.value = "99"
    }
  })

  await page.waitForSelector("#tipoProcessoFiltroItems", {
    timeout: CONFIG.timeout,
  });

  await page.evaluate((nmTipoProcesso) => {
    const items = document.querySelectorAll(
      '#tipoProcessoFiltroItems > *'
    ) as any;

    for (const item of items) {
      const text = item.innerText.trim();

      if (text === nmTipoProcesso) {
        (item as HTMLElement).click();
        (item as HTMLElement).click();
      }
    }
  }, nmTipoProcesso)

  console.log("situação selecionada")

  await waitAndClick(page, "#btnListar");

  console.log("listado")

  try {
    await page.waitForSelector("#lista\\:tb", {
      timeout: CONFIG.timeout,
    });

    console.log("Tabela carregada.");

    return true
  } catch (error) {
    console.log(`${nmTipoProcesso} não possui nenhum registro`)
  }

  return false

}

// ─── Coleta links ─────────────────────────────────────────────────────────────

async function coletarLinks(page: Page): Promise<string[]> {
  const trIds: string[] = await page.evaluate(() => {
    const tbody = document.querySelector("#lista\\:tb") as HTMLElement | null;
    if (!tbody) return [] as string[];
    return Array.from(tbody.querySelectorAll("tr"))
      .filter((a) => (a as HTMLElement).hasAttribute("id"))
      .map((tr) => (tr.firstChild as HTMLElement).getAttribute("id")!);
  });


  console.log(`${trIds.length} processo(s) encontrado(s).`);
  console.log(trIds)
  return trIds;
}

// ─── Extrai trâmites ──────────────────────────────────────────────────────────

async function extrairTramites(page: Page): Promise<Tramite[]> {
  await page.waitForSelector("#listatramiteWr\\:dgb", {
    timeout: CONFIG.timeout,
  });

  await page.waitForSelector("#gridExibirMais", {
    timeout: CONFIG.timeout
  })

  await page.evaluate(() => {
    (document.querySelector("#gridExibirMais > table > tbody > tr > td:nth-child(3) > table > tbody > tr > td:nth-child(2) > a") as HTMLElement).click()
  })

  await page.waitForSelector("#gridExibirMais > table > tbody > tr > td:nth-child(3) > table > tbody > tr > td:nth-child(2) > a", {
    timeout: CONFIG.timeout,
    hidden: true
  })

  return page.evaluate(() => {
    const tbody = document.querySelector("#listatramiteWr\\:dgb") as HTMLElement | null;
    if (!tbody) return [] as Tramite[];

    const rows = Array.from(tbody.querySelectorAll(":scope > tr"));
    const tramites: Tramite[] = [];

    for (const tr of rows) {
      const sel = (base: Element | null, css: string): string =>
        (base?.querySelector(css) as HTMLElement | null)?.textContent?.trim() ?? "";

      // Acesso ao container principal do trâmite
      const container = tr.querySelector("td > table > tbody") as HTMLElement | null;

      // tramite: 3º tr do container
      const tramite = (container?.querySelector("tr:nth-child(3) > td:nth-child(1) > table:nth-child(1) > tbody:nth-child(1) > tr:nth-child(1) > td:nth-child(1) > span:nth-child(1)") as HTMLElement || null)?.textContent?.trim() ?? "Dom errado";

      // primeiroTr: 1º tr do container → contém inner table
      const primeiroTr = container?.querySelector("tr:nth-child(1)") ?? null;
      const inner = primeiroTr?.querySelector("td > table > tbody") as HTMLElement | null;

      // enviado-em: inner 1º tr > 2º td > primeiro span (data) + último span (hora)
      const enviadoEmTd = inner?.querySelector("tr:nth-child(1) > td:nth-child(2)") ?? null;
      const enviadoEmData = (enviadoEmTd?.querySelector("span:nth-child(2)") as HTMLElement | null)?.textContent?.trim() ?? "";
      const enviadoEmHora = (enviadoEmTd?.querySelector("span:nth-child(4)") as HTMLElement | null)?.textContent?.trim() ?? "";
      const enviadoEm = `${enviadoEmData} ${enviadoEmHora}`.trim();

      // de-secretaria-setor: inner 2º tr > 2º td > 2º span
      const deSecretariaSetor = sel(inner, "tr:nth-child(2) > td:nth-child(2) > span:nth-child(2)");

      // de-funcionario: inner 2º tr > 2º td > último span
      const deFuncionario = sel(inner, "tr:nth-child(2) > td:nth-child(2) > span:last-child");

      // para-secretaria-setor: inner 3º tr > 2º td > 2º span
      const paraSecretariaSetor = sel(inner, "tr:nth-child(3) > td:nth-child(2) > span:nth-child(2)");

      // para-funcionario: inner 3º tr > 2º td > último span
      const paraFuncionario = sel(inner, "tr:nth-child(3) > td:nth-child(2) > span:last-child");

      // recebido-em: inner 4º tr > 2º td > 1º span
      const recebidoEmTd = inner?.querySelector("tr:nth-child(4) > td:nth-child(2)") ?? null;
      const recebidoEmData = (recebidoEmTd?.querySelector("span:nth-child(3)") as HTMLElement | null)?.textContent?.trim() ?? "";
      const recebidoEmHora = (recebidoEmTd?.querySelector("span:nth-child(7)") as HTMLElement | null)?.textContent?.trim() ?? "";
      const recebidoEm = `${recebidoEmData} ${recebidoEmHora}`.trim();

      tramites.push({
        "tramite": tramite,
        "enviado-em": enviadoEm,
        "de-secretaria-setor": deSecretariaSetor,
        "de-funcionario": deFuncionario,
        "para-secretaria-setor": paraSecretariaSetor,
        "para-funcionario": paraFuncionario,
        "recebido-em": recebidoEm,
      });
    }
    return tramites;
  });
}

// ─── Processa um processo ─────────────────────────────────────────────────────

async function processarProcesso(
  page: Page,
  trId: string,
  index: number,
  total: number
): Promise<Processo> {

  console.log(`[${index + 1}/${total}] Abrindo: ${trId}`);

  // garante que existe
  await page.evaluate(({ trId, index }) => {
    const id = trId.split(/:\d:/)[1];
    const el = (document.querySelectorAll(`td[id$="${id}"]`) as NodeListOf<HTMLElement>).item(index) as HTMLElement
    (el?.firstChild as HTMLElement)?.click();
  }, { trId, index });


  await page.waitForSelector("#numPro", { timeout: 30000 })

  let numPro = "Não encontrado"

  try {
    numPro = await page.$eval(
      "#numPro",
      el => el.textContent?.trim() ?? ""
    );
  } catch (error) {
    console.error(error)
  }

  const tramites = await extrairTramites(page);

  console.log(`Processo: ${numPro} | ${tramites.length} trâmite(s)`);

  return { valor: numPro, tramites };
}

// ─── LLM Analysis Loop ────────────────────────────────────────────────────────

export async function runLlmAnalysis(resultados: Processo[], nmTipoProcesso: string): Promise<void> {
  await analyzeAllProcesses(resultados, nmTipoProcesso);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  if (!CONFIG.username || !CONFIG.password) {
    console.error("Defina EDOC_USERNAME e EDOC_PASSWORD no .env");
    process.exit(1);
  }
  if (PROCESSOS.length === 0) {
    console.error("Adicione ao menos um item em src/processos-config.ts");
    process.exit(1);
  }

  const chromePath = findChrome();

  let browser: Browser | undefined;
  try {
    console.log("Iniciando browser...");
    browser = await puppeteer.launch({
      headless: false,
      timeout: 60_000,
      slowMo: 10,
      defaultViewport: null,
      args: ["--start-maximized"],
    });

    console.log("Browser iniciado.");
    const page = await browser.newPage();
    page.setDefaultTimeout(CONFIG.timeout);

    await login(page);

    for (const config of PROCESSOS) {
      console.log(`\nProcessando tipo: ${config.nmTipoProcesso}`);
      await processarTipo(page, config);
    }
  } finally {
    await browser?.close();
  }
}

async function processarTipo(page: Page, config: ProcessoConfig): Promise<void> {
  await page.goto(CONFIG.urls.dashboard, { waitUntil: "domcontentloaded", timeout: CONFIG.timeout });

  if (!(await aplicarFiltro(page, config.nmTipoProcesso))) {
    return
  }

  const links = await coletarLinks(page);
  if (links.length === 0) {
    console.warn(`Nenhum processo encontrado para: ${config.nmTipoProcesso}`);
    return;
  }

  let resultados: Processo[] = [];

  for (let i = 0; i < links.length; i++) {
    try {
      const processo = await processarProcesso(page, links[i], i, links.length);
      resultados = [...resultados, processo];

      if (i < links.length - 1) {
        await page.goto(CONFIG.urls.dashboard, { waitUntil: "domcontentloaded", timeout: CONFIG.timeout });
        if (!(await aplicarFiltro(page, config.nmTipoProcesso))) {
          return
        };
      }
    } catch (err) {
      console.error(`Erro no processo [${i + 1}]: ${err}`);
      await page.goto(CONFIG.urls.dashboard, { waitUntil: "domcontentloaded", timeout: CONFIG.timeout });
      if (!(await aplicarFiltro(page, config.nmTipoProcesso))) {
        return
      };
    }
  }

  const outputPath = path.resolve(`${config.nmTipoProcesso.replace(/\//g, "-")}.json`);
  fs.writeFileSync(outputPath, JSON.stringify(resultados, null, 2), "utf-8");

  console.log(`\nConcluído! ${resultados.length} processo(s) extraído(s).`);
  console.log(`Resultado salvo em: ${outputPath}`);
  console.log("\nResumo:");
  for (const p of resultados) {
    console.log(`   • ${p.valor} → ${p.tramites.length} trâmite(s)`);
  }

  await runLlmAnalysis(resultados, config.nmTipoProcesso);
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Erro fatal:", err);
    process.exit(1);
  });
}
