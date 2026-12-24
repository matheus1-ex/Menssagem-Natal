// Função serverless da Vercel: recebe a foto do cartão e hospeda a imagem,
// devolvendo a URL pública para ela aparecer para quem recebe o link.
//
// Contrato:
//   POST /api/foto   { "image": "data:image/jpeg;base64,..." }
//   -> 200           { "url": "https://..." }
//
// Hospedeiro principal: Vercel Blob do próprio projeto, quando a variável
// BLOB_READ_WRITE_TOKEN existe no ambiente (criada ao conectar um Blob
// store ao projeto no painel da Vercel). Sem token, ou se o Blob falhar,
// cai para a hospedagem anônima de reserva: Pomf e Catbox em PARALELO
// (timeout de 5s cada), primeira URL válida vence — em sequência, um
// hospedeiro lento estourava o tempo da função. O tmpfiles entra atrasado
// (~3s, ou antes se os dois já tiverem falhado), só se ninguém tiver
// vencido, como último recurso (expira em ~60 minutos): a URL
// /dl/<id>/foto.jpg devolve a página de download, não a imagem, então a
// URL direta real, /dl/<token>/<id>/foto.jpg, é extraída do HTML da página
// do arquivo. Teto da corrida de reserva abaixo de ~9s.
// Nem o token nem a imagem são registrados em log.

const MAX_BYTES = Math.floor(1.5 * 1024 * 1024); // ~1,5 MB já decodificado
const TIMEOUT_BLOB_MS = 6000; // Vercel Blob, hospedeiro principal
const TIMEOUT_PRINCIPAL_MS = 5000; // Pomf e Catbox, em paralelo
const ATRASO_TMPFILES_MS = 3000; // tmpfiles só entra se ninguém venceu
const TIMEOUT_TMPFILES_UPLOAD_MS = 3500;
const TIMEOUT_TMPFILES_PAGINA_MS = 2000;

const EXTENSOES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function dormir(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// fetch com timeout próprio e cancelamento externo (quando outro
// hospedeiro vence a corrida, os demais são abortados).
async function fetchComTimeout(url, opcoes, timeoutMs, sinalExterno) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const aoAbortar = () => controller.abort();
  if (sinalExterno) {
    if (sinalExterno.aborted) controller.abort();
    else sinalExterno.addEventListener("abort", aoAbortar, { once: true });
  }
  try {
    return await fetch(url, { ...opcoes, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (sinalExterno) sinalExterno.removeEventListener("abort", aoAbortar);
  }
}

async function tentarVercelBlob(buffer, mime, extensao, token) {
  const sufixo =
    Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const pathname = "fotos/foto-" + sufixo + "." + extensao;

  const resposta = await fetchComTimeout(
    "https://blob.vercel-storage.com/?pathname=" +
      encodeURIComponent(pathname),
    {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + token,
        "x-api-version": "10",
        "x-vercel-blob-access": "public",
        "x-content-type": mime,
        "x-add-random-suffix": "1",
      },
      body: buffer,
    },
    TIMEOUT_BLOB_MS
  );
  if (!resposta.ok) throw new Error("blob " + resposta.status);

  const dados = await resposta.json();
  const endereco =
    dados && typeof dados.url === "string" ? dados.url : "";
  const url = new URL(endereco); // lança se não vier URL no JSON
  if (url.protocol !== "https:") throw new Error("blob url inválida");
  return url.href;
}

async function tentarPomf(buffer, mime, nomeArquivo, sinal) {
  const form = new FormData();
  form.append("files[]", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout(
    "https://pomf.lain.la/upload.php",
    { method: "POST", body: form },
    TIMEOUT_PRINCIPAL_MS,
    sinal
  );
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

async function tentarCatbox(buffer, mime, nomeArquivo, sinal) {
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout(
    "https://catbox.moe/user/api.php",
    { method: "POST", body: form },
    TIMEOUT_PRINCIPAL_MS,
    sinal
  );
  if (!resposta.ok) throw new Error("catbox " + resposta.status);

  const texto = (await resposta.text()).trim();
  const url = new URL(texto); // lança se a resposta não for uma URL
  if (url.protocol !== "https:") throw new Error("catbox url inválida");
  return url.href;
}

async function tentarTmpfiles(buffer, mime, nomeArquivo, sinal) {
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mime }), nomeArquivo);

  const resposta = await fetchComTimeout(
    "https://tmpfiles.org/api/v1/upload",
    { method: "POST", body: form },
    TIMEOUT_TMPFILES_UPLOAD_MS,
    sinal
  );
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
  const htmlResposta = await fetchComTimeout(
    pagina.href,
    { method: "GET" },
    TIMEOUT_TMPFILES_PAGINA_MS,
    sinal
  );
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

// Corrida de reserva entre hospedeiros anônimos: Pomf e Catbox já,
// tmpfiles atrasado. A primeira URL válida vence e cancela o resto.
async function hospedarFotoReserva(buffer, mime, nomeArquivo) {
  const vencedor = new AbortController();
  let jaVenceu = false;
  let falhasPrincipais = 0;
  let avisarAmbosFalharam;
  const ambosFalharam = new Promise((resolve) => {
    avisarAmbosFalharam = resolve;
  });

  const registrarVitoria = (url) => {
    jaVenceu = true;
    vencedor.abort(); // cancela os uploads perdedores ainda em andamento
    return url;
  };

  const principal = (tentar) =>
    tentar(buffer, mime, nomeArquivo, vencedor.signal).then(
      registrarVitoria,
      (erro) => {
        falhasPrincipais += 1;
        if (falhasPrincipais >= 2) avisarAmbosFalharam();
        throw erro;
      }
    );

  const tmpfilesAtrasado = (async () => {
    // Entra depois de ~3s, ou antes se Pomf e Catbox já falharam.
    await Promise.race([dormir(ATRASO_TMPFILES_MS), ambosFalharam]);
    if (jaVenceu) throw new Error("tmpfiles dispensado");
    return registrarVitoria(
      await tentarTmpfiles(buffer, mime, nomeArquivo, vencedor.signal)
    );
  })();

  return Promise.any([
    principal(tentarPomf),
    principal(tentarCatbox),
    tmpfilesAtrasado,
  ]);
}

// Vercel Blob primeiro, se o projeto tiver o token; qualquer falha dele
// (ou a ausência do token) cai para a corrida de reserva.
async function hospedarFoto(buffer, mime, nomeArquivo, extensao) {
  const token = (process.env.BLOB_READ_WRITE_TOKEN || "").trim();
  if (token) {
    try {
      return await tentarVercelBlob(buffer, mime, extensao, token);
    } catch {
      // Segue para a reserva, sem registrar token nem imagem.
    }
  }
  return hospedarFotoReserva(buffer, mime, nomeArquivo);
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
    const url = await hospedarFoto(buffer, mime, nomeArquivo, EXTENSOES[mime]);
    return res.status(200).json({ url });
  } catch {
    return res
      .status(502)
      .json({ error: "Não foi possível hospedar a foto agora." });
  }
}
