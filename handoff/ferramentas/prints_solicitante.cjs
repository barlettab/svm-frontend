/**
 * Tira os prints "como deve ficar" do solicitante (EVOLUCOES-SOLICITANTE.md) a partir do protótipo.
 *
 * Uso:
 *   1. Subir o protótipo:                npx vite --port 5179 --strictPort
 *   2. Instalar numa pasta qualquer:      npm install puppeteer@23.11.1
 *   3. Rodar: NODE_PATH=<pasta>/node_modules node prints_solicitante.cjs PASTA_SAIDA [prefixos,separados,por,vírgula]
 *      ex.: ... prints_solicitante.cjs /tmp/prints 28,34   (só os prints que começam com 28 e 34)
 *   4. Conferir e copiar os .png para handoff/img.
 *
 * Janela 1440×900 em escala 1,5 (prints com 2160 px de largura). A altura cresce até caber a página inteira.
 * O número gerado no envio fica fixo em 301.
 */
const puppeteer = require("puppeteer");
const path = require("path");
const fs = require("fs");
const os = require("os");

const OUT = process.argv[2];
const ONLY = process.argv[3] ? process.argv[3].split(",") : null;
const URL = process.env.SVM_URL || "http://localhost:5179/";
const ALTURA = 900;
const RELATORIO = "Relatório de desenvolvimento - Score Renegociação.pdf";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PDF_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "svm-pdf-"));
fs.writeFileSync(path.join(PDF_DIR, RELATORIO), "%PDF-1.4\n%%EOF\n");

async function nova(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: ALTURA, deviceScaleFactor: 1.5 });
  await page.evaluateOnNewDocument(() => {
    Math.random = () => 1.5 / 700; // número gerado = 301
  });
  await page.goto(URL, { waitUntil: "networkidle0" });
  return page;
}

/** Clica (ou passa o mouse) no último elemento clicável visível cujo texto começa exatamente com `texto`.
 *  `linha`: restringe à linha da tabela (<tr>) que contém esse texto. */
async function clicar(page, texto, { linha, hover } = {}) {
  const handle = await page.evaluateHandle(
    (texto, linha) => {
      let raiz = document;
      if (linha) {
        const trs = [...document.querySelectorAll("tr")].filter((e) => e.innerText.includes(linha));
        trs.sort((a, b) => a.innerText.length - b.innerText.length);
        raiz = trs[0] || document;
      }
      const els = [...raiz.querySelectorAll("button, a, [role=menuitem], [role=tab], label")].filter(
        (e) => e.getClientRects().length > 0 && e.innerText && e.innerText.trim().split("\n")[0].trim() === texto
      );
      return els[els.length - 1] || null;
    },
    texto,
    linha || null
  );
  const el = handle.asElement();
  if (!el) throw new Error("não achei: " + texto + (linha ? " na linha " + linha : ""));
  if (hover) {
    const b = await el.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  } else {
    // clique pelo DOM: não rola a página (rolar fecha o menu Ações)
    await el.evaluate((e) => e.click());
  }
  await sleep(250);
}

/** Aumenta a altura da janela até o conteúdo do <main> caber sem rolagem. */
async function caber(page) {
  for (let i = 0; i < 4; i++) {
    const extra = await page.evaluate(() => {
      const m = document.querySelector("main");
      return m.scrollHeight - m.clientHeight;
    });
    if (extra <= 0) break;
    const vp = page.viewport();
    await page.setViewport({ ...vp, height: vp.height + extra });
    await sleep(200);
  }
}

async function foto(page, nome, { semMouse = true } = {}) {
  if (semMouse) await page.mouse.move(0, 0).catch(() => {});
  await caber(page);
  await sleep(300);
  await page.screenshot({ path: path.join(OUT, nome), fullPage: true });
  console.log("ok", nome);
  await page.setViewport({ ...page.viewport(), height: ALTURA });
  await sleep(150);
}

async function abrirEmAndamento(page, numero) {
  await clicar(page, "Consultar modelo");
  await clicar(page, "Abrir", { linha: numero });
}

async function anexar(page, indice) {
  const inputs = await page.$$('input[type="file"]');
  await inputs[indice].uploadFile(path.join(PDF_DIR, RELATORIO));
  await sleep(250);
}

const cenas = {
  async "01d-solicitante-enviada.png"(page) {
    await (await page.$("main input[type=text]")).type("Modelo Score de Renegociação");
    const selects = await page.$$("main select");
    const vals = ["Desenvolvimento de modelo", "Estatístico", "Financeiro", "Interno"];
    for (let k = 0; k < selects.length && k < vals.length; k++) {
      await selects[k].evaluate((s, v) => {
        const o = [...s.options].find((o) => o.text.startsWith(v.slice(0, 12)));
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
        setter.call(s, o ? o.value : s.options[1].value);
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }, vals[k]);
    }
    await page.type("main textarea, main input[placeholder^='Descreva']", "Priorizar ofertas de renegociação para clientes com dívidas em atraso");
    await anexar(page, 0);
    await clicar(page, "Enviar");
    await sleep(400);
    await foto(page, "01d-solicitante-enviada.png");
  },
  async "02-solicitante-acoes.png"(page) {
    await abrirEmAndamento(page, "208");
    await clicar(page, "Ações");
    await foto(page, "02-solicitante-acoes.png");
  },
  async "02b-solicitante-acoes-em-analise.png"(page) {
    await abrirEmAndamento(page, "207");
    await clicar(page, "Ações");
    await foto(page, "02b-solicitante-acoes-em-analise.png");
  },
  async "03-solicitante-editar.png"(page) {
    await abrirEmAndamento(page, "208");
    await clicar(page, "Ações");
    await clicar(page, "Editar solicitação");
    await anexar(page, 0);
    await foto(page, "03-solicitante-editar.png");
  },
  async "16a-solicitante-acoes-cancelar.png"(page) {
    await abrirEmAndamento(page, "208");
    await caber(page);
    await clicar(page, "Ações");
    await clicar(page, "Cancelar solicitação", { hover: true });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, "16a-solicitante-acoes-cancelar.png"), fullPage: true });
    console.log("ok 16a-solicitante-acoes-cancelar.png");
  },
  // 16 → 16b → 29 → 35: cancela a 208 e acompanha na aba Cancelado
  async "16-cancelar-solicitacao.png"(page) {
    await abrirEmAndamento(page, "208");
    await clicar(page, "Ações");
    await clicar(page, "Cancelar solicitação");
    await page.type("main textarea", "O modelo foi descontinuado pela área antes da validação.");
    await foto(page, "16-cancelar-solicitacao.png");
    await clicar(page, "Cancelar solicitação"); // botão de confirmar do formulário
    await sleep(500);
    await caber(page);
    await page.screenshot({ path: path.join(OUT, "16b-solicitante-cancelada.png"), fullPage: true });
    console.log("ok 16b-solicitante-cancelada.png");
    await page.setViewport({ ...page.viewport(), height: ALTURA });
    await clicar(page, "Consultar modelos"); // caminho do topo
    await clicar(page, "Cancelado");
    await foto(page, "29-solicitante-cancelado.png");
    await clicar(page, "Abrir", { linha: "208" });
    await foto(page, "35-solicitante-cancelada-pagina.png");
  },
  async "18-solicitante-aviso-complementacao.png"(page) {
    await clicar(page, "Consultar modelo");
    await foto(page, "18-solicitante-aviso-complementacao.png");
  },
  // 19a → 19b → 19
  async "19a-solicitante-pedido.png"(page) {
    await abrirEmAndamento(page, "202");
    await foto(page, "19a-solicitante-pedido.png");
    await clicar(page, "Ações");
    await foto(page, "19b-solicitante-acoes-complementacao.png");
    if (!(await page.$("[role=menu]"))) await clicar(page, "Ações");
    await clicar(page, "Responder complementação");
    await foto(page, "19-solicitante-responder.png");
  },
  async "28-solicitante-validado.png"(page) {
    await clicar(page, "Consultar modelo");
    await clicar(page, "Inventariado");
    await foto(page, "28-solicitante-validado.png");
  },
  async "33-solicitante-detalhe.png"(page) {
    await abrirEmAndamento(page, "207");
    await foto(page, "33-solicitante-detalhe.png");
  },
  async "34-solicitante-modelo.png"(page) {
    await clicar(page, "Consultar modelo");
    await clicar(page, "Inventariado");
    await clicar(page, "Abrir", { linha: "Anti-Fraude" });
    await sleep(300);
    await foto(page, "34-solicitante-modelo.png");
  },
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ args: ["--no-sandbox"] });
  let erros = 0;
  for (const [nome, cena] of Object.entries(cenas)) {
    if (ONLY && !ONLY.some((o) => nome.startsWith(o))) continue;
    const page = await nova(browser);
    try {
      await cena(page);
    } catch (e) {
      erros++;
      console.log("ERRO", nome, e.message);
    }
    await page.close();
  }
  await browser.close();
  fs.rmSync(PDF_DIR, { recursive: true, force: true });
  process.exit(erros ? 1 : 0);
})();
