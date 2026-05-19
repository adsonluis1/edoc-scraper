# EDOC Scraper

Scraper TypeScript + Puppeteer para extração de processos e trâmites do sistema EDOC (edoc.se.gov.br).

## Pré-requisitos

- Node.js 18+
- Google Chrome ou Chromium instalado no sistema

## Instalação

```bash
npm install
```

## Configuração

Copie o arquivo de exemplo e preencha com suas credenciais:

```bash
cp .env.example .env
```

Edite o `.env`:

```env
EDOC_USERNAME=seu_usuario
EDOC_PASSWORD=sua_senha
TIPO_PROCESSO=tipo_do_processo
CHROME_PATH=/usr/bin/google-chrome   # ajuste para o seu sistema
HEADLESS=true                        # false para ver o browser
```

### Localizar o Chrome instalado

| SO      | Caminhos comuns |
|---------|----------------|
| Linux   | `/usr/bin/google-chrome`, `/usr/bin/chromium-browser` |
| macOS   | `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` |
| Windows | `C:\Program Files\Google\Chrome\Application\chrome.exe` |

## Uso

### Desenvolvimento (ts-node)
```bash
npm run dev
```

### Produção (compilado)
```bash
npm run build
npm start
```

## Saída

O script gera um arquivo `resultado.json` com a seguinte estrutura:

```json
[
  {
    "valor": "SERGIPE-0123456/2024",
    "tramites": [
      {
        "tramite": "Texto do trâmite",
        "enviado-em": "01/01/2024 08:00",
        "de-secretaria-setor": "SETOR ORIGEM",
        "de-funcionario": "Nome do Funcionário",
        "para-secretaria-setor": "SETOR DESTINO",
        "para-funcionario": "Nome do Destinatário",
        "recebido-em": "02/01/2024 09:30"
      }
    ]
  }
]
```

## Fluxo do script

1. **Login** → acessa `/login.jsf`, preenche `#userName` e `#password`
2. **Dashboard** → navega para `/dashBoard.jsf`
3. **Filtro** → preenche `#tipoProcessoFiltroselValue`, seleciona opção 99 em `#j_idt713`, clica em `#btnListar`
4. **Listagem** → varre todos os `<tr>` da tabela `#lista:tb` e coleta os links `<a>`
5. **Detalhes** → para cada processo, extrai todos os trâmites do `#listatramiteWr:dgb` e captura o número em `#numPro`
6. **Exportação** → salva `resultado.json`
