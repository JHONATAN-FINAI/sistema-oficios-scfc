"use client";

import { useState, useEffect, useRef, type KeyboardEvent as TeclaEvent, type ClipboardEvent as ColarEvent } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Navbar from "@/components/Navbar";

const CABECALHO_URL =
  "https://raw.githubusercontent.com/JHONATAN-FINAI/assets-prefeitura-rondonopolis/af6fa70c4657ac5660342f7838f3f067b9f13124/SECRETARIA%20MUNICIPAL%20DE%20ADMINISTRA%C3%87%C3%83O%2C%20GEST%C3%83O%20DE%20PESSOAS%20E%20INOVA%C3%87%C3%83O.png";

const M_LEFT = 114;
const M_RIGHT = 76;
const M_TOP = 76;
const M_BOTTOM = 76;
const PAGE_W = 794;

// <TABELAS>
const ESTILO_CELULA = "border:1px solid #000;padding:4px 8px;vertical-align:top;";

function montarTabelaHtml(linhas: number, colunas: number, cabecalho: boolean) {
  const largura = (100 / colunas).toFixed(2);
  let html = '<table data-novo="1" style="width:100%;border-collapse:collapse;table-layout:fixed;margin:12px 0;font-size:11pt;"><tbody>';
  for (let r = 0; r < linhas; r++) {
    html += "<tr>";
    for (let c = 0; c < colunas; c++) {
      const th = cabecalho && r === 0;
      const tag = th ? "th" : "td";
      const extra = th ? "background:#e8e8e8;font-weight:bold;text-align:center;" : "";
      html += `<${tag} style="${ESTILO_CELULA}width:${largura}%;${extra}"><br></${tag}>`;
    }
    html += "</tr>";
  }
  return html + "</tbody></table><p><br></p>";
}

function celulaAtual(editor: HTMLElement): HTMLTableCellElement | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !editor.contains(sel.anchorNode)) return null;
  const no = sel.anchorNode;
  const el = no.nodeType === 1 ? (no as Element) : no.parentElement;
  return (el?.closest("td,th") as HTMLTableCellElement | null) ?? null;
}

function focarCelula(alvo: HTMLElement) {
  const r = document.createRange();
  r.selectNodeContents(alvo);
  r.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

function tabelaTemMescla(t: HTMLTableElement) {
  return !!t.querySelector("[colspan],[rowspan]");
}

function igualarLarguras(t: HTMLTableElement) {
  const n = t.rows[0]?.cells.length || 1;
  Array.from(t.rows).forEach((row) =>
    Array.from(row.cells).forEach((c) => { if (c.colSpan === 1) c.style.width = `${(100 / n).toFixed(2)}%`; })
  );
}

function excluirTabela(cel: HTMLTableCellElement): HTMLElement | null {
  const t = cel.closest("table");
  if (!t) return null;
  const alvo = (t.nextElementSibling || t.previousElementSibling) as HTMLElement | null;
  t.remove();
  return alvo;
}

function adicionarLinha(cel: HTMLTableCellElement, depois: boolean): HTMLElement | null {
  const tr = cel.parentElement as HTMLTableRowElement | null;
  if (!tr || !tr.parentNode) return null;
  const nova = tr.cloneNode(false) as HTMLTableRowElement;
  Array.from(tr.cells).forEach((c) => {
    const nc = document.createElement("td");
    nc.setAttribute("style", ESTILO_CELULA + (c.style.width ? `width:${c.style.width};` : ""));
    if (c.colSpan > 1) nc.colSpan = c.colSpan;
    nc.innerHTML = "<br>";
    nova.appendChild(nc);
  });
  tr.parentNode.insertBefore(nova, depois ? tr.nextSibling : tr);
  return nova.cells[0] ?? null;
}

function removerLinha(cel: HTMLTableCellElement): HTMLElement | null {
  const tr = cel.parentElement as HTMLTableRowElement | null;
  if (!tr) return null;
  const vizinha = (tr.nextElementSibling || tr.previousElementSibling) as HTMLTableRowElement | null;
  if (!vizinha) return excluirTabela(cel);
  const idx = cel.cellIndex;
  tr.remove();
  return vizinha.cells[Math.min(idx, vizinha.cells.length - 1)] ?? null;
}

function adicionarColuna(cel: HTMLTableCellElement, depois: boolean): HTMLElement | null {
  const tabela = cel.closest("table") as HTMLTableElement | null;
  if (!tabela || tabelaTemMescla(tabela)) return null;
  const idx = cel.cellIndex;
  let foco: HTMLElement | null = null;
  Array.from(tabela.rows).forEach((row) => {
    const ref = row.cells[idx];
    if (!ref) return;
    const nc = ref.cloneNode(false) as HTMLTableCellElement;
    nc.innerHTML = "<br>";
    row.insertBefore(nc, depois ? ref.nextSibling : ref);
    if (row === cel.parentElement) foco = nc;
  });
  igualarLarguras(tabela);
  return foco;
}

function removerColuna(cel: HTMLTableCellElement): HTMLElement | null {
  const tabela = cel.closest("table") as HTMLTableElement | null;
  const linha = cel.parentElement as HTMLTableRowElement | null;
  if (!tabela || !linha || tabelaTemMescla(tabela)) return null;
  if ((tabela.rows[0]?.cells.length ?? 0) <= 1) return excluirTabela(cel);
  const idx = cel.cellIndex;
  Array.from(tabela.rows).forEach((row) => row.cells[idx]?.remove());
  igualarLarguras(tabela);
  return linha.cells[Math.min(idx, linha.cells.length - 1)] ?? null;
}
// </TABELAS>

// <LIMPEZA>
// Remove fontes, tamanhos, cores e lixo do Word, mantendo negrito, itálico, sublinhado, alinhamento, recuo e tabelas.
const PROPS_TIPOGRAFIA = ["font-family", "font", "font-size", "line-height", "color", "letter-spacing", "word-spacing", "text-transform"];
const PROPS_MANTIDAS_COLAR = ["text-align", "text-indent", "font-weight", "font-style", "text-decoration", "vertical-align"];

function desembrulhar(el: Element) {
  const pai = el.parentNode;
  if (!pai) return;
  while (el.firstChild) pai.insertBefore(el.firstChild, el);
  pai.removeChild(el);
}

function filtrarEstilo(el: HTMLElement, modo: "colar" | "padronizar") {
  const bruto = el.getAttribute("style");
  if (!bruto) return;
  const mantidas: string[] = [];
  for (const d of bruto.split(";")) {
    const i = d.indexOf(":");
    if (i < 0) continue;
    const prop = d.slice(0, i).trim().toLowerCase();
    const val = d.slice(i + 1).trim();
    if (!prop || prop.startsWith("mso-") || PROPS_TIPOGRAFIA.includes(prop)) continue;
    if (modo === "colar") {
      const ehCelula = el.tagName === "TD" || el.tagName === "TH";
      const ok =
        PROPS_MANTIDAS_COLAR.includes(prop) ||
        (prop === "width" && val.endsWith("%")) ||
        ((prop === "background" || prop === "background-color") && ehCelula && !/^(white|#fff(fff)?|transparent|window|rgb\(255, ?255, ?255\))/i.test(val));
      if (!ok) continue;
    }
    mantidas.push(`${prop}:${val}`);
  }
  if (mantidas.length) el.setAttribute("style", mantidas.join(";"));
  else el.removeAttribute("style");
}

function limparArvore(raiz: HTMLElement, modo: "colar" | "padronizar") {
  const doc = raiz.ownerDocument;
  const colar = modo === "colar";

  // tabelas com borda (detectado antes de limpar os estilos)
  const tabelasComBorda = new Set<Element>();
  if (colar) {
    raiz.querySelectorAll("table").forEach((t) => {
      const attr = parseInt(t.getAttribute("border") || "0", 10) > 0;
      const css = /border[a-z-]*:[^;"]*\bsolid\b/i;
      const nasCelulas = Array.from(t.querySelectorAll("td,th")).some((c) => css.test(c.getAttribute("style") || ""));
      if (attr || nasCelulas || css.test(t.getAttribute("style") || "")) tabelasComBorda.add(t);
    });
    raiz.querySelectorAll("style,meta,link,script,title,head,xml,colgroup").forEach((n) => n.remove());
    const caminhada = doc.createTreeWalker(raiz, NodeFilter.SHOW_COMMENT);
    const comentarios: Node[] = [];
    while (caminhada.nextNode()) comentarios.push(caminhada.currentNode);
    comentarios.forEach((c) => c.parentNode?.removeChild(c));
    raiz.querySelectorAll("img").forEach((img) => { if ((img.getAttribute("src") || "").startsWith("file:")) img.remove(); });
    Array.from(raiz.querySelectorAll("h1,h2,h3,h4,h5,h6")).forEach((h) => {
      const p = doc.createElement("p");
      p.style.fontWeight = "bold";
      while (h.firstChild) p.appendChild(h.firstChild);
      h.replaceWith(p);
    });
    Array.from(raiz.querySelectorAll("a")).forEach(desembrulhar);
  }

  Array.from(raiz.querySelectorAll("font")).forEach(desembrulhar);
  Array.from(raiz.querySelectorAll("*")).forEach((el) => { if (el.tagName.includes(":")) desembrulhar(el); });

  raiz.querySelectorAll<HTMLElement>("*").forEach((el) => {
    if (colar) {
      const al = el.getAttribute("align");
      if (al && !el.style.textAlign && /^(left|right|center|justify)$/i.test(al)) el.style.textAlign = al.toLowerCase();
    }
    filtrarEstilo(el, modo);
    el.removeAttribute("lang");
    el.removeAttribute("dir");
    if (colar) {
      ["class", "id", "width", "height", "align", "valign", "bgcolor", "border", "cellspacing", "cellpadding", "face", "size", "color"].forEach((a) => el.removeAttribute(a));
    } else if (/Mso/i.test(el.getAttribute("class") || "")) {
      el.removeAttribute("class");
    }
  });

  Array.from(raiz.querySelectorAll("span")).forEach((sp) => { if (!sp.getAttribute("style")) desembrulhar(sp); });

  if (colar) {
    raiz.querySelectorAll("table").forEach((t) => {
      t.setAttribute("style", "width:100%;border-collapse:collapse;margin:12px 0;");
      const comBorda = tabelasComBorda.has(t);
      t.querySelectorAll<HTMLElement>("td,th").forEach((c) => {
        const extra = c.getAttribute("style") || "";
        c.setAttribute("style", (comBorda ? ESTILO_CELULA : "padding:4px 8px;vertical-align:top;") + extra);
      });
    });
    const caminhada = doc.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    while (caminhada.nextNode()) {
      const t = caminhada.currentNode;
      if (t.nodeValue) t.nodeValue = t.nodeValue.replace(/\s*[\r\n]+\s*/g, " ");
    }
  }
}
// </LIMPEZA>

interface Template { id: number; nome: string; conteudo: string; usaClassificacao: boolean; }
interface Destinatario { id: number; codigo: string; nome: string; endereco: string | null; cidade: string | null; responsavel: string | null; cargo: string | null; }
interface Classificacao { reduzido: string; funcional: string; fonte: string; naturezaDespesa: string; elemento: string; subelemento: string; }

function montarHtmlImpressao(params: {
  numero: string;
  dataHoje: string;
  dest: Destinatario | undefined;
  assunto: string;
  conteudo: string;
}) {
  const { numero, dataHoje, dest, assunto, conteudo } = params;

  const destinatarioHtml = dest ? `
    <div style="margin-bottom:14px;line-height:1.6;">
      ${dest.responsavel
        ? `<div>Ao Senhor</div><div><strong>${dest.responsavel}</strong></div>${dest.cargo ? `<div>${dest.cargo}</div>` : ""}<div>${dest.nome}</div>`
        : `<div><strong>${dest.nome}</strong></div>`
      }
      ${dest.endereco ? `<div>${dest.endereco}${dest.cidade ? `, ${dest.cidade}` : ""}</div>` : ""}
    </div>` : "";

  const assuntoHtml = assunto
    ? `<div style="margin-bottom:18px;font-weight:bold;">Assunto: ${assunto}.</div>`
    : "";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; margin: 0; padding: 0; }

  @page {
    size: A4 portrait;
    margin: 175px 76px 55px 114px;
  }

  body {
    font-family: Arial, sans-serif;
    font-size: 12pt;
    line-height: 1.5;
    color: #000;
    background: white;
  }

  /* Cabeçalho repetido em todas as páginas */
  #cabecalho {
    position: fixed;
    top: -165px;
    left: -114px;
    right: -76px;
    height: 155px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-bottom: 1px solid #e0e0e0;
    background: white;
    padding: 12px 76px 8px 114px;
  }

  #cabecalho img {
    max-height: 130px;
    max-width: 100%;
    object-fit: contain;
  }

  /* Rodapé repetido em todas as páginas */
  #rodape {
    position: fixed;
    bottom: -45px;
    left: -114px;
    right: -76px;
    height: 36px;
    border-top: 1px solid #ccc;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 8pt;
    color: #555;
    background: white;
    padding: 0 76px 0 114px;
  }

  /* Conteúdo */
  #conteudo {
    width: 100%;
  }

  p { margin: 0 0 8px 0; text-align: justify; }
  div > br { display: block; margin-bottom: 8px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  td, th { border: 1px solid #000; padding: 3px 8px; font-size: 10pt; }
  h1, h2, h3 { margin: 0 0 8px 0; }
</style>
</head>
<body>

  <div id="cabecalho">
    <img src="${CABECALHO_URL}" crossorigin="anonymous" />
  </div>

  <div id="rodape">
    Prefeitura Municipal de Rondonópolis – MT | Av. Duque de Caxias, 1000 | CEP: 78.800-000 | (66) 3411-7000
  </div>

  <div id="conteudo">
    <div style="font-weight:bold;margin-bottom:10px;">OFÍCIO Nº ${numero}</div>
    <div style="text-align:right;margin-bottom:14px;">Rondonópolis, ${dataHoje}.</div>
    ${destinatarioHtml}
    ${assuntoHtml}
    ${conteudo}
  </div>

</body>
</html>`;
}

export default function EditorPage() {
  const { status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("editar");

  const [templates, setTemplates] = useState<Template[]>([]);
  const [destinatarios, setDestinatarios] = useState<Destinatario[]>([]);
  const [proximoNumero, setProximoNumero] = useState("");
  const [numeroOficio, setNumeroOficio] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [destinatarioId, setDestinatarioId] = useState("");
  const [assunto, setAssunto] = useState("");
  const [reduzido, setReduzido] = useState("");
  const [valorEstimado, setValorEstimado] = useState("");
  const [usaClassificacao, setUsaClassificacao] = useState(false);
  const [classificacao, setClassificacao] = useState<Classificacao | null>(null);
  const [buscandoClassificacao, setBuscandoClassificacao] = useState(false);
  const [erroClassificacao, setErroClassificacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [modoEdicao, setModoEdicao] = useState(false);
  const [oficioId, setOficioId] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [conteudoInicial, setConteudoInicial] = useState("");

  const editorRef = useRef<HTMLDivElement>(null);
  const selecaoSalva = useRef<Range | null>(null);
  const [painelTabela, setPainelTabela] = useState(false);
  const [tabLinhas, setTabLinhas] = useState("3");
  const [tabColunas, setTabColunas] = useState("3");
  const [tabCabecalho, setTabCabecalho] = useState(true);
  const [infoTabela, setInfoTabela] = useState({ ativa: false, mescla: false });

  // Guarda a posição do cursor no editor e detecta quando ele está dentro de uma tabela.
  useEffect(() => {
    function aoMudarSelecao() {
      const ed = editorRef.current;
      const sel = window.getSelection();
      if (!ed || !sel || sel.rangeCount === 0 || !sel.anchorNode || !ed.contains(sel.anchorNode)) return;
      selecaoSalva.current = sel.getRangeAt(0).cloneRange();
      const cel = celulaAtual(ed);
      const t = cel?.closest("table") as HTMLTableElement | null;
      setInfoTabela({ ativa: !!cel, mescla: t ? tabelaTemMescla(t) : false });
    }
    document.addEventListener("selectionchange", aoMudarSelecao);
    return () => document.removeEventListener("selectionchange", aoMudarSelecao);
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
    if (status === "authenticated") inicializar();
  }, [status]);

  useEffect(() => {
    if (!carregando && editorRef.current) {
      editorRef.current.innerHTML = conteudoInicial;
    }
  }, [carregando, conteudoInicial]);

  async function inicializar() {
    setCarregando(true);
    const [tRes, dRes, nRes] = await Promise.all([
      fetch("/api/templates"),
      fetch("/api/destinatarios"),
      fetch("/api/oficios/proximo-numero"),
    ]);
    const [tData, dData, nData] = await Promise.all([tRes.json(), dRes.json(), nRes.json()]);
    setTemplates(tData);
    setDestinatarios(dData);
    setProximoNumero(nData.numero);

    if (editId) {
      const res = await fetch(`/api/oficios/${editId}`);
      if (res.ok) {
        const oficio = await res.json();
        setModoEdicao(true);
        setOficioId(oficio.id);
        setNumeroOficio(oficio.numero);
        setTemplateId(oficio.templateId?.toString() || "");
        setDestinatarioId(oficio.destinatarioId?.toString() || "");
        setAssunto(oficio.assunto);
        setReduzido(oficio.reduzido || "");
        setValorEstimado(oficio.valorEstimado || "");
        if (oficio.classificacao) setClassificacao(oficio.classificacao);
        setConteudoInicial(oficio.conteudo || "");
        const template = tData.find((t: Template) => t.id === oficio.templateId);
        if (template) setUsaClassificacao(template.usaClassificacao);
      }
    }
    setCarregando(false);
  }

  function handleTemplateChange(id: string) {
    setTemplateId(id);
    const template = templates.find((t) => t.id === Number(id));
    if (!template) return;
    setUsaClassificacao(template.usaClassificacao);
    if (!template.usaClassificacao) { setClassificacao(null); setReduzido(""); }
    if (template.conteudo && editorRef.current) {
      editorRef.current.innerHTML = template.conteudo;
    }
  }

  function aplicarFormato(cmd: string, val?: string) {
    document.execCommand(cmd, false, val);
    editorRef.current?.focus();
  }

  function aplicarRecuo() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node: Node | null = sel.getRangeAt(0).startContainer;
    while (node && (node as HTMLElement).nodeName !== "P" && (node as HTMLElement).nodeName !== "DIV") node = node.parentNode;
    if (node) { const el = node as HTMLElement; el.style.textIndent = el.style.textIndent === "2.5cm" ? "0" : "2.5cm"; }
  }

  async function buscarClassificacao() {
    if (!reduzido.trim()) { setErroClassificacao("Informe o número do reduzido."); return; }
    setBuscandoClassificacao(true);
    setErroClassificacao("");
    setClassificacao(null);
    try {
      const res = await fetch(`/api/classificacao/${reduzido.trim()}`);
      if (!res.ok) setErroClassificacao("Reduzido não encontrado.");
      else setClassificacao(await res.json());
    } catch { setErroClassificacao("Erro ao buscar."); }
    finally { setBuscandoClassificacao(false); }
  }

  function aoColar(e: ColarEvent<HTMLDivElement>) {
    const html = e.clipboardData.getData("text/html");
    if (!html) return; // texto puro: comportamento normal do navegador
    e.preventDefault();
    const doc = new DOMParser().parseFromString(html, "text/html");
    limparArvore(doc.body, "colar");
    document.execCommand("insertHTML", false, doc.body.innerHTML);
  }

  function padronizarTexto() {
    const ed = editorRef.current;
    if (!ed) return;
    if (!window.confirm("Padronizar o texto em Arial 12pt?\n\nIsso remove fontes, tamanhos e cores aplicados manualmente. Negrito, itálico, sublinhado, alinhamento, recuos e tabelas são mantidos.")) return;
    limparArvore(ed, "padronizar");
  }

  function inserirTabela() {
    const ed = editorRef.current;
    if (!ed) return;
    const linhas = Math.min(Math.max(parseInt(tabLinhas) || 1, 1), 50);
    const colunas = Math.min(Math.max(parseInt(tabColunas) || 1, 1), 8);
    ed.focus();
    const sel = window.getSelection();
    const salva = selecaoSalva.current;
    if (salva && ed.contains(salva.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(salva);
    } else {
      const r = document.createRange();
      r.selectNodeContents(ed);
      r.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    document.execCommand("insertHTML", false, montarTabelaHtml(linhas, colunas, tabCabecalho));
    const nova = ed.querySelector("table[data-novo]");
    if (nova) {
      nova.removeAttribute("data-novo");
      const primeira = nova.querySelector("td,th") as HTMLElement | null;
      if (primeira) focarCelula(primeira);
    }
    setPainelTabela(false);
  }

  function opTabela(op: (cel: HTMLTableCellElement) => HTMLElement | null) {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus();
    let cel = celulaAtual(ed);
    if (!cel && selecaoSalva.current && ed.contains(selecaoSalva.current.startContainer)) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(selecaoSalva.current);
      cel = celulaAtual(ed);
    }
    if (!cel) return;
    const alvo = op(cel);
    if (alvo) focarCelula(alvo);
  }

  // Tab / Shift+Tab navegam entre as células; Tab na última célula cria uma nova linha.
  function aoTeclarNoEditor(e: TeclaEvent<HTMLDivElement>) {
    if (e.key !== "Tab") return;
    const ed = editorRef.current;
    if (!ed) return;
    const cel = celulaAtual(ed);
    if (!cel) return;
    e.preventDefault();
    const celulas = Array.from((cel.closest("table") as HTMLTableElement).querySelectorAll("td,th")) as HTMLTableCellElement[];
    const i = celulas.indexOf(cel);
    if (e.shiftKey) { if (i > 0) focarCelula(celulas[i - 1]); return; }
    if (i < celulas.length - 1) { focarCelula(celulas[i + 1]); return; }
    const nova = adicionarLinha(cel, true);
    if (nova) focarCelula(nova);
  }

  function inserirQuadro() {
    if (!classificacao) { setErroClassificacao("Busque a classificação antes de inserir."); return; }
    const quadro = `<table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:10pt;"><tbody><tr><td colspan="2" style="background:#e8e8e8;font-weight:bold;padding:5px 8px;border:1px solid #000;text-align:center;">CLASSIFICAÇÃO ORÇAMENTÁRIA DA DESPESA</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;width:40%;font-weight:bold;">Órgão:</td><td style="border:1px solid #000;padding:3px 8px;">02 - Prefeitura Municipal de Rondonópolis</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Unidade:</td><td style="border:1px solid #000;padding:3px 8px;">15 - Secretaria Municipal de Administração</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Funcional Programática:</td><td style="border:1px solid #000;padding:3px 8px;">${classificacao.funcional}</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Elemento de Despesa:</td><td style="border:1px solid #000;padding:3px 8px;">${classificacao.elemento}${classificacao.subelemento ? ` / ${classificacao.subelemento}` : ""}</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Fonte:</td><td style="border:1px solid #000;padding:3px 8px;">${classificacao.fonte}</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Reduzido:</td><td style="border:1px solid #000;padding:3px 8px;">${classificacao.reduzido}</td></tr><tr><td style="border:1px solid #000;padding:3px 8px;font-weight:bold;">Valor Estimado:</td><td style="border:1px solid #000;padding:3px 8px;">${valorEstimado || "_______________"}</td></tr><tr><td colspan="2" style="border:1px solid #000;padding:10px 8px;"><strong>ANÁLISE DA SECRETARIA DE FAZENDA EM:</strong> _____ / _____ / _______<br/><br/>&nbsp;&nbsp;&nbsp;□ DEFERIDO &nbsp;&nbsp; □ INDEFERIDO &nbsp;&nbsp; Nº RESERVA: _______________<br/><br/><div style="text-align:center;margin-top:8px;">________________________________________<br/>Secretaria Municipal de Fazenda</div></td></tr></tbody></table>`;
    document.execCommand("insertHTML", false, quadro);
    editorRef.current?.focus();
  }

  async function salvarOficio(statusOficio: string): Promise<number | null> {
    if (!assunto.trim()) { alert("Informe o assunto."); return null; }
    const conteudo = editorRef.current?.innerHTML || "";
    if (!conteudo.trim()) { alert("O conteúdo está vazio."); return null; }

    const payload = {
      templateId: templateId ? Number(templateId) : null,
      destinatarioId: destinatarioId ? Number(destinatarioId) : null,
      assunto, conteudo,
      reduzido: reduzido || null,
      classificacao: classificacao || null,
      valorEstimado: valorEstimado || null,
      status: statusOficio,
    };

    let res;
    if (modoEdicao && oficioId) {
      res = await fetch(`/api/oficios/${oficioId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } else {
      res = await fetch("/api/oficios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    }

    if (!res.ok) throw new Error();
    const data = await res.json();
    return data.id || oficioId;
  }

  async function salvarRascunho() {
    setSalvando(true);
    try {
      await salvarOficio("rascunho");
      router.push("/oficios/historico");
    } catch { alert("Erro ao salvar."); }
    finally { setSalvando(false); }
  }

  async function gerarPdf() {
    setGerando(true);
    try {
      await salvarOficio("emitido");

      const conteudo = editorRef.current?.innerHTML || "";
      const dest = destinatarios.find((d) => d.id === Number(destinatarioId));
      const numero = numeroOficio || proximoNumero;
      const dataHoje = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });

      const html = montarHtmlImpressao({ numero, dataHoje, dest, assunto, conteudo });

      const res = await fetch("/api/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html }),
      });

      if (!res.ok) throw new Error(await res.text());

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Oficio_${numero.replace(/\//g, "-")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      alert("Erro ao gerar PDF.");
    } finally { setGerando(false); }
  }

  if (status === "loading" || carregando) {
    return (
      <div style={{ minHeight: "100vh", background: "#F0F4F8", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontFamily: "Arial", color: "#666" }}>Carregando...</span>
      </div>
    );
  }

  const dest = destinatarios.find((d) => d.id === Number(destinatarioId));
  const numero = numeroOficio || proximoNumero;
  const dataHoje = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });

  return (
    <div style={{ minHeight: "100vh", background: "#E8EAED" }}>
      <style>{`
        #editor-conteudo { outline: none; }
        #editor-conteudo p { margin: 0 0 8px 0; }
        #editor-conteudo table { border-collapse: collapse; width: 100%; }
        #editor-conteudo td, #editor-conteudo th { border: 1px solid #000; padding: 3px 8px; }
        #editor-conteudo td p, #editor-conteudo th p { margin: 0; }
      `}</style>

      <Navbar />

      {/* Barra de ferramentas */}
      <div style={{ background: "#fff", borderBottom: "1px solid #DDE3EC", padding: "6px 24px", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", position: "sticky", top: 0, zIndex: 100, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }}>
        <span style={{ fontSize: "11px", fontWeight: "700", color: "#0D3B7A", fontFamily: "Arial, sans-serif", marginRight: "8px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
          {numero}
        </span>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("bold"); }} style={{ fontWeight: "700", background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 10px", fontSize: "13px", cursor: "pointer" }}>B</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("italic"); }} style={{ fontStyle: "italic", background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 10px", fontSize: "13px", cursor: "pointer" }}>I</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("underline"); }} style={{ textDecoration: "underline", background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 10px", fontSize: "13px", cursor: "pointer" }}>U</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarRecuo(); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 10px", fontSize: "11px", cursor: "pointer", color: "#444" }}>Recuo ¶</button>
        <div style={{ width: "1px", height: "20px", background: "#DDE3EC", margin: "0 2px" }} />
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("justifyLeft"); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>Esq</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("justifyCenter"); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>Cen</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("justifyRight"); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>Dir</button>
        <button onMouseDown={(e) => { e.preventDefault(); aplicarFormato("justifyFull"); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>Just</button>
        <div style={{ width: "1px", height: "20px", background: "#DDE3EC", margin: "0 2px" }} />
        <select onChange={(e) => aplicarFormato("fontSize", e.target.value)} style={{ border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 6px", fontSize: "12px", outline: "none" }}>
          <option value="">Tam</option>
          <option value="2">10</option>
          <option value="3">12</option>
          <option value="4">14</option>
          <option value="5">18</option>
          <option value="6">24</option>
        </select>
        <button
          title="Remove fontes, tamanhos e cores diferentes (Calibri, Times...) e padroniza o texto em Arial 12pt"
          onMouseDown={(e) => { e.preventDefault(); padronizarTexto(); }}
          style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}
        >Padronizar fonte</button>
        <div style={{ width: "1px", height: "20px", background: "#DDE3EC", margin: "0 2px" }} />
        <div style={{ position: "relative" }}>
          <button
            title="Inserir tabela"
            onMouseDown={(e) => { e.preventDefault(); setPainelTabela((v) => !v); }}
            style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444", fontWeight: 700 }}
          >▦ Tabela</button>
          {painelTabela && (
            <div style={{ position: "absolute", top: "32px", left: 0, zIndex: 300, background: "#fff", border: "1px solid #DDE3EC", borderRadius: "8px", padding: "12px", boxShadow: "0 4px 16px rgba(0,0,0,0.15)", width: "210px", fontFamily: "Arial, sans-serif" }}>
              <div style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
                <label style={{ flex: 1, fontSize: "11px", color: "#555", fontWeight: 600 }}>Linhas
                  <input type="number" min={1} max={50} value={tabLinhas} onChange={(e) => setTabLinhas(e.target.value)} style={{ width: "100%", border: "1.5px solid #DDE3EC", borderRadius: "6px", padding: "5px 6px", fontSize: "12px", marginTop: "3px" }} />
                </label>
                <label style={{ flex: 1, fontSize: "11px", color: "#555", fontWeight: 600 }}>Colunas
                  <input type="number" min={1} max={8} value={tabColunas} onChange={(e) => setTabColunas(e.target.value)} style={{ width: "100%", border: "1.5px solid #DDE3EC", borderRadius: "6px", padding: "5px 6px", fontSize: "12px", marginTop: "3px" }} />
                </label>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11px", color: "#555", marginBottom: "10px" }}>
                <input type="checkbox" checked={tabCabecalho} onChange={(e) => setTabCabecalho(e.target.checked)} />
                Primeira linha como cabeçalho
              </label>
              <div style={{ display: "flex", gap: "6px" }}>
                <button onClick={inserirTabela} style={{ flex: 1, background: "#1565C0", color: "#fff", border: "none", borderRadius: "6px", padding: "6px", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>Inserir</button>
                <button onClick={() => setPainelTabela(false)} style={{ background: "#F5F7FA", color: "#444", border: "1px solid #DDE3EC", borderRadius: "6px", padding: "6px 10px", fontSize: "12px", cursor: "pointer" }}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
        {infoTabela.ativa && (
          <>
            <button title="Inserir linha acima" onMouseDown={(e) => { e.preventDefault(); opTabela((c) => adicionarLinha(c, false)); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>+ Linha ↑</button>
            <button title="Inserir linha abaixo" onMouseDown={(e) => { e.preventDefault(); opTabela((c) => adicionarLinha(c, true)); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>+ Linha ↓</button>
            <button title={infoTabela.mescla ? "Indisponível em tabelas com células mescladas" : "Inserir coluna à esquerda"} disabled={infoTabela.mescla} onMouseDown={(e) => { e.preventDefault(); opTabela((c) => adicionarColuna(c, false)); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444", opacity: infoTabela.mescla ? 0.4 : 1 }}>+ Coluna ←</button>
            <button title={infoTabela.mescla ? "Indisponível em tabelas com células mescladas" : "Inserir coluna à direita"} disabled={infoTabela.mescla} onMouseDown={(e) => { e.preventDefault(); opTabela((c) => adicionarColuna(c, true)); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444", opacity: infoTabela.mescla ? 0.4 : 1 }}>+ Coluna →</button>
            <button title="Excluir a linha atual" onMouseDown={(e) => { e.preventDefault(); opTabela(removerLinha); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444" }}>− Linha</button>
            <button title={infoTabela.mescla ? "Indisponível em tabelas com células mescladas" : "Excluir a coluna atual"} disabled={infoTabela.mescla} onMouseDown={(e) => { e.preventDefault(); opTabela(removerColuna); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#444", opacity: infoTabela.mescla ? 0.4 : 1 }}>− Coluna</button>
            <button title="Excluir a tabela inteira" onMouseDown={(e) => { e.preventDefault(); if (window.confirm("Excluir a tabela inteira?")) opTabela(excluirTabela); }} style={{ background: "#F5F7FA", border: "1px solid #DDE3EC", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", cursor: "pointer", color: "#C62828", borderColor: "#F5C6C6" }}>Excluir tabela</button>
          </>
        )}
        <div style={{ flex: 1 }} />
        <button onClick={salvarRascunho} disabled={salvando} style={{ background: "#F5F7FA", color: "#444", border: "1px solid #DDE3EC", borderRadius: "6px", padding: "5px 14px", fontSize: "12px", cursor: "pointer" }}>{salvando ? "Salvando..." : "Salvar Rascunho"}</button>
        <button onClick={gerarPdf} disabled={gerando || salvando} style={{ background: "linear-gradient(135deg, #0D3B7A, #1565C0)", color: "#fff", border: "none", borderRadius: "6px", padding: "5px 14px", fontSize: "12px", fontWeight: "700", cursor: "pointer" }}>{gerando ? "Gerando PDF..." : "Baixar PDF"}</button>
      </div>

      {/* Layout */}
      <div style={{ display: "flex", maxWidth: "1300px", margin: "0 auto", padding: "24px 16px" }}>

        {/* Painel lateral */}
        <div style={{ width: "260px", flexShrink: 0, marginRight: "24px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ background: "#fff", borderRadius: "8px", border: "1px solid #DDE3EC", padding: "14px" }}>
            <h3 style={{ fontSize: "11px", fontWeight: "700", color: "#0D3B7A", fontFamily: "Arial, sans-serif", textTransform: "uppercase", letterSpacing: "0.5px", margin: "0 0 10px" }}>Configurações</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div>
                <label style={{ display: "block", fontSize: "11px", fontWeight: "600", color: "#555", fontFamily: "Arial, sans-serif", marginBottom: "3px" }}>Modelo</label>
                <select value={templateId} onChange={(e) => handleTemplateChange(e.target.value)} style={{ width: "100%", border: "1.5px solid #DDE3EC", borderRadius: "6px", padding: "6px 8px", fontSize: "12px", outline: "none" }}>
                  <option value="">-- Selecione --</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11px", fontWeight: "600", color: "#555", fontFamily: "Arial, sans-serif", marginBottom: "3px" }}>Destinatário</label>
                <select value={destinatarioId} onChange={(e) => setDestinatarioId(e.target.value)} style={{ width: "100%", border: "1.5px solid #DDE3EC", borderRadius: "6px", padding: "6px 8px", fontSize: "12px", outline: "none" }}>
                  <option value="">-- Selecione --</option>
                  {destinatarios.map((d) => <option key={d.id} value={d.id}>{d.codigo} - {d.nome}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: "11px", fontWeight: "600", color: "#555", fontFamily: "Arial, sans-serif", marginBottom: "3px" }}>Assunto *</label>
                <input type="text" value={assunto} onChange={(e) => setAssunto(e.target.value)} placeholder="Assunto do ofício" style={{ width: "100%", border: "1.5px solid #DDE3EC", borderRadius: "6px", padding: "6px 8px", fontSize: "12px", outline: "none", boxSizing: "border-box" }} />
              </div>
            </div>
          </div>

          {usaClassificacao && (
            <div style={{ background: "#EBF5FF", borderRadius: "8px", border: "1px solid #BBDEFB", padding: "14px" }}>
              <h3 style={{ fontSize: "11px", fontWeight: "700", color: "#0D3B7A", fontFamily: "Arial, sans-serif", textTransform: "uppercase", letterSpacing: "0.5px", margin: "0 0 10px" }}>Classificação Orçamentária</h3>
              <div style={{ display: "flex", gap: "6px", marginBottom: "6px" }}>
                <input type="text" value={reduzido} onChange={(e) => { setReduzido(e.target.value); setErroClassificacao(""); setClassificacao(null); }} onKeyDown={(e) => e.key === "Enter" && buscarClassificacao()} placeholder="Nº Reduzido" style={{ flex: 1, border: "1.5px solid #90CAF9", borderRadius: "6px", padding: "6px 8px", fontSize: "12px", outline: "none" }} />
                <button onClick={buscarClassificacao} disabled={buscandoClassificacao} style={{ background: "#1565C0", color: "#fff", border: "none", borderRadius: "6px", padding: "6px 10px", fontSize: "11px", fontWeight: "700", cursor: "pointer", whiteSpace: "nowrap" }}>{buscandoClassificacao ? "..." : "Buscar"}</button>
              </div>
              {erroClassificacao && <p style={{ fontSize: "11px", color: "#C62828", margin: "0 0 6px" }}>{erroClassificacao}</p>}
              {classificacao && (
                <>
                  <div style={{ background: "#fff", borderRadius: "6px", padding: "8px", fontSize: "11px", marginBottom: "6px", lineHeight: "1.6" }}>
                    <div><strong>Funcional:</strong> {classificacao.funcional}</div>
                    <div><strong>Elemento:</strong> {classificacao.elemento}/{classificacao.subelemento}</div>
                    <div><strong>Fonte:</strong> {classificacao.fonte}</div>
                    <div><strong>Natureza:</strong> {classificacao.naturezaDespesa}</div>
                  </div>
                  <input type="text" value={valorEstimado} onChange={(e) => setValorEstimado(e.target.value)} placeholder="Valor estimado" style={{ width: "100%", border: "1.5px solid #90CAF9", borderRadius: "6px", padding: "6px 8px", fontSize: "12px", outline: "none", boxSizing: "border-box", marginBottom: "6px" }} />
                  <button onClick={inserirQuadro} style={{ width: "100%", background: "#2E7D32", color: "#fff", border: "none", borderRadius: "6px", padding: "7px", fontSize: "12px", fontWeight: "700", cursor: "pointer" }}>↓ Inserir Quadro</button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Documento */}
        <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
          <div style={{ width: `${PAGE_W}px`, background: "#fff", boxShadow: "0 2px 16px rgba(0,0,0,0.18)", minHeight: "1123px" }}>

            {/* Cabeçalho */}
            <div style={{ padding: `${M_TOP}px ${M_RIGHT}px 12px ${M_LEFT}px`, borderBottom: "1px solid #e0e0e0" }}>
              <div style={{ textAlign: "center" }}>
                <img src={CABECALHO_URL} alt="Cabeçalho" crossOrigin="anonymous" style={{ maxWidth: "100%", maxHeight: "130px", objectFit: "contain" }} />
              </div>
            </div>

            {/* Metadados */}
            <div style={{ padding: `16px ${M_RIGHT}px 0 ${M_LEFT}px`, fontFamily: "Arial, sans-serif", fontSize: "12pt", lineHeight: "1.5" }}>
              <div style={{ fontWeight: "bold", marginBottom: "10px" }}>OFÍCIO Nº {numero}</div>
              <div style={{ textAlign: "right", marginBottom: "14px" }}>Rondonópolis, {dataHoje}.</div>
              {dest && (
                <div style={{ marginBottom: "14px", lineHeight: "1.6" }}>
                  {dest.responsavel ? (
                    <>
                      <div>Ao Senhor</div>
                      <div><strong>{dest.responsavel}</strong></div>
                      {dest.cargo && <div>{dest.cargo}</div>}
                    </>
                  ) : (
                    <div><strong>{dest.nome}</strong></div>
                  )}
                  {dest.endereco && <div>{dest.endereco}{dest.cidade ? `, ${dest.cidade}` : ""}</div>}
                </div>
              )}
              {assunto && <div style={{ marginBottom: "18px", fontWeight: "bold" }}>Assunto: {assunto}.</div>}
            </div>

            {/* Área editável */}
            <div
              id="editor-conteudo"
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onKeyDown={aoTeclarNoEditor}
              onPaste={aoColar}
              style={{
                padding: `0 ${M_RIGHT}px ${M_BOTTOM}px ${M_LEFT}px`,
                fontFamily: "Arial, sans-serif",
                fontSize: "12pt",
                lineHeight: "1.5",
                color: "#000",
                minHeight: "400px",
                outline: "none",
              }}
            />

            {/* Rodapé */}
            <div style={{ padding: `8px ${M_RIGHT}px 20px ${M_LEFT}px`, borderTop: "1px solid #ccc", fontSize: "8pt", color: "#555", textAlign: "center", fontFamily: "Arial, sans-serif" }}>
              Prefeitura Municipal de Rondonópolis – MT | Av. Duque de Caxias, 1000 | CEP: 78.800-000 | (66) 3411-7000
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
