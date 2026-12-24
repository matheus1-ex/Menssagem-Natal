// Função serverless da Vercel: recebe a foto do cartão e hospeda a imagem,
// devolvendo a URL pública para ela aparecer para quem recebe o link.
//
// Contrato:
//   POST /api/foto   { "image": "data:image/jpeg;base64,..." }
//   -> 200           { "url": "https://..." }
//
// Hospedagem anônima, sem conta e sem chave, nesta ordem:
//   1. Pomf (https://pomf.lain.la/upload.php) — URL de imagem direta;
//   2. Catbox (https://catbox.moe/user/api.php);
//   3. tmpfiles.org, só como último recurso (expira em ~60 minutos):
//      a URL /dl/<id>/foto.jpg devolve a página de download, não a imagem,
//      então a URL direta real, /dl/<token>/<id>/foto.jpg, é extraída
//      do HTML da página do arquivo.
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

async function tentarPomf(buffer, mime, nomeArquivo) {
  const form = new FormData();
  form.append("files[]", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout("https://pomf.lain.la/upload.php", {
    method: "POST",
    body: form,
  });
  if (!resposta.ok) throw new Error("pomf " + resposta.status);

  const dados = await resposta.json();
  const endereco =
    dados &&
    dados.success === true &&
    Array.isArray(dados.files) &&
    dados.files[0] &&
    typeof dados.files[0].url === "string"
      ? dados.files[0].url
      : "";
  const url = new URL(endereco); // lança se não vier URL no JSON
  if (
    url.protocol !== "https:" ||
    (url.hostname !== "lain.la" && !url.hostname.endsWith(".lain.la")) ||
    !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)
  ) {
    throw new Error("pomf url inválida");
  }
  return url.href;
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
  const pagina = new URL(endereco); // lança se não vier URL no JSON
  if (
    pagina.protocol !== "https:" ||
    (pagina.hostname !== "tmpfiles.org" &&
      !pagina.hostname.endsWith(".tmpfiles.org"))
  ) {
    throw new Error("tmpfiles url inválida");
  }

  // A página do arquivo é /<id>/foto.jpg e /dl/<id>/foto.jpg devolve essa
  // mesma página em HTML. A imagem direta é /dl/<token>/<id>/foto.jpg e só
  // aparece dentro do HTML da página — extrai de lá.
  const id = pagina.pathname.split("/").filter(Boolean)[0] || "";
  const htmlResposta = await fetchComTimeout(pagina.href, { method: "GET" });
  if (!htmlResposta.ok) throw new Error("tmpfiles página " + htmlResposta.status);

  const html = (await htmlResposta.text()).replace(/&amp;/g, "&");
  const achado = html.match(
    /(?:https:\/\/tmpfiles\.org)?(\/dl\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/foto\.(?:jpe?g|png|webp))/i
  );
  if (!achado) throw new Error("tmpfiles sem url direta");
  // Confere que a URL direta é deste arquivo, não de outro qualquer da página.
  if (id && achado[1].split("/")[3] !== id) {
    throw new Error("tmpfiles url direta de outro arquivo");
  }
  return "https://tmpfiles.org" + achado[1];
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

  for (const hospedeiro of [tentarPomf, tentarCatbox, tentarTmpfiles]) {
    try {
      const url = await hospedeiro(buffer, mime, nomeArquivo);
      return res.status(200).json({ url });
    } catch {
      // Hospedeiro fora do ar ou recusando: tenta o próximo da lista.
    }
  }

  return res
    .status(502)
    .json({ error: "Não foi possível hospedar a foto agora." });
}
