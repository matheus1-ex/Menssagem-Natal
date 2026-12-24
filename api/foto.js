// Função serverless da Vercel: recebe a foto do cartão e hospeda a imagem,
// devolvendo a URL pública para ela aparecer para quem recebe o link.
//
// Contrato:
//   POST /api/foto   { "image": "data:image/jpeg;base64,..." }
//   -> 200           { "url": "https://..." }
//
// Hospedagem anônima, sem conta e sem chave, com reserva:
//   1. Catbox (https://catbox.moe/user/api.php), com timeout curto;
//   2. se o Catbox falhar, tmpfiles.org, devolvendo a URL direta
//      https://tmpfiles.org/dl/<id>/foto.jpg
// Nada da imagem é registrado em log.

const MAX_BYTES = Math.floor(1.5 * 1024 * 1024); // ~1,5 MB já decodificado
const TIMEOUT_MS = 8000; // teto por hospedeiro, para não travar o cartão

const EXTENSOES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function fetchComTimeout(url, opcoes) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...opcoes, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tentarCatbox(buffer, mime, nomeArquivo) {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout("https://catbox.moe/user/api.php", {
    method: "POST",
    body: form,
  });
  if (!resposta.ok) throw new Error("catbox " + resposta.status);

  const texto = (await resposta.text()).trim();
  const url = new URL(texto); // lança se a resposta não for uma URL
  if (url.protocol !== "https:") throw new Error("catbox url inválida");
  return url.href;
}

async function tentarTmpfiles(buffer, mime, nomeArquivo) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout("https://tmpfiles.org/api/v1/upload", {
    method: "POST",
    body: form,
  });
  if (!resposta.ok) throw new Error("tmpfiles " + resposta.status);

  const dados = await resposta.json();
  const endereco =
    dados && dados.data && typeof dados.data.url === "string"
      ? dados.data.url
      : "";
  const url = new URL(endereco); // lança se não vier URL no JSON
  if (
    url.protocol !== "https:" ||
    (url.hostname !== "tmpfiles.org" && !url.hostname.endsWith(".tmpfiles.org"))
  ) {
    throw new Error("tmpfiles url inválida");
  }
  // A página do arquivo é /<id>/foto.jpg; a imagem direta é /dl/<id>/foto.jpg
  const caminho = url.pathname.startsWith("/dl/")
    ? url.pathname
    : "/dl" + url.pathname;
  return "https://tmpfiles.org" + caminho;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  // O corpo pode vir já interpretado como objeto ou como texto JSON.
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Pedido inválido." });
    }
  }

  const image = body && typeof body.image === "string" ? body.image : "";
  const match = image.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/
  );
  if (!match) {
    return res.status(400).json({ error: "Imagem inválida." });
  }

  const mime = match[1];
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!buffer.length) {
    return res.status(400).json({ error: "Imagem inválida." });
  }
  if (buffer.length > MAX_BYTES) {
    return res.status(413).json({ error: "Imagem muito grande." });
  }

  const nomeArquivo = "foto." + EXTENSOES[mime];

  try {
    const url = await tentarCatbox(buffer, mime, nomeArquivo);
    return res.status(200).json({ url });
  } catch {
    // Catbox fora do ar ou recusando: tenta o hospedeiro de reserva.
  }

  try {
    const url = await tentarTmpfiles(buffer, mime, nomeArquivo);
    return res.status(200).json({ url });
  } catch {
    return res
      .status(502)
      .json({ error: "Não foi possível hospedar a foto agora." });
  }
}
