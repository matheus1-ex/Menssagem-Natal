  // abriu pelo link do cartão? já entra direto na carta, sem piscar a tela principal
  // (vale mesmo se o nome vier vazio no link: o cliente vê o card, nunca o formulário)
  try{
    if(new URLSearchParams(location.search).has("card") || /#c=/.test(location.hash)){
      document.body.classList.add("viewer");
    }
  }catch(e){}
(function(){
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================= estado ================= */
  var state = { name:"", who:"pessoa", audience:"cliente", photoURL:null, photoPublicUrl:"",
                photoUploadFailed:false, photoObjectUrl:null, photoReadyPromise:null,
                photoSeq:0, photoUploadPromise:null, photoUploadController:null,
                photoUploadWanted:false,
                messageText:"", templateIndex:0, lastTemplate:-1 };

  /* ================= luzinhas do topo (poucas, só brilho) ================= */
  (function lights(){
    var svg = document.getElementById("lightsSvg");
    var colors = ["#e05244","#e8c476","#57b87a","#6db3e8","#e88ac0"];
    var ns = "http://www.w3.org/2000/svg";
    var wire = document.createElementNS(ns,"path");
    var d = "M0,6 ";
    for(var x=0;x<1200;x+=200){ d += "Q "+(x+100)+",34 "+(x+200)+",6 "; }
    wire.setAttribute("d",d); wire.setAttribute("fill","none");
    wire.setAttribute("stroke","rgba(0,0,0,.55)"); wire.setAttribute("stroke-width","2");
    svg.appendChild(wire);
    for(var i=0;i<12;i++){
      var bx = 50 + i*100;
      var by = 8 + 12*Math.sin((bx%200)/200*Math.PI);
      var stem = document.createElementNS(ns,"line");
      stem.setAttribute("x1",bx); stem.setAttribute("y1",by);
      stem.setAttribute("x2",bx); stem.setAttribute("y2",by+7);
      stem.setAttribute("stroke","rgba(0,0,0,.6)"); stem.setAttribute("stroke-width","2");
      var bulb = document.createElementNS(ns,"circle");
      bulb.setAttribute("cx",bx); bulb.setAttribute("cy",by+13); bulb.setAttribute("r","5.5");
      bulb.setAttribute("fill",colors[i%colors.length]);
      bulb.setAttribute("class","glow");
      bulb.style.animationDelay = (i%4*0.8)+"s";
      svg.appendChild(stem); svg.appendChild(bulb);
    }
  })();

  /* ================= neve bem leve ================= */
  var snow = document.getElementById("snow"), sctx = snow.getContext("2d");
  var flakes = [];
  function sizeSnow(){
    snow.width = window.innerWidth; snow.height = window.innerHeight;
    var count = reduced ? 0 : Math.min(24, Math.floor(window.innerWidth/34));
    flakes = [];
    for(var i=0;i<count;i++){
      flakes.push({
        x:Math.random()*snow.width, y:Math.random()*snow.height,
        r:0.8+Math.random()*1.7, speed:0.2+Math.random()*0.45,
        drift:Math.random()*Math.PI*2, driftSpeed:0.003+Math.random()*0.006,
        alpha:0.3+Math.random()*0.5
      });
    }
  }
  sizeSnow(); window.addEventListener("resize", sizeSnow);
  var lastSnow = 0;
  (function snowLoop(now){
    requestAnimationFrame(snowLoop);
    if(document.hidden || !flakes.length) return;
    if(now - lastSnow < 33) return; // ~30fps: metade do esforço, mesmo visual
    lastSnow = now;
    sctx.clearRect(0,0,snow.width,snow.height);
    for(var i=0;i<flakes.length;i++){
      var f = flakes[i];
      f.y += f.speed; f.drift += f.driftSpeed;
      f.x += Math.sin(f.drift)*0.4;
      if(f.y > snow.height+6){ f.y = -6; f.x = Math.random()*snow.width; }
      if(f.x > snow.width+6) f.x = -6; if(f.x < -6) f.x = snow.width+6;
      sctx.beginPath();
      sctx.arc(f.x,f.y,f.r,0,Math.PI*2);
      sctx.fillStyle = "rgba(255,252,240,"+f.alpha+")";
      sctx.fill();
    }
  })(0);

  /* ================= foto: só importar do aparelho =================
     A pessoa escolhe a foto e pronto, sem campo de link. Ao gerar
     o cartão, a foto (já reduzida pra no máximo 512px, JPEG leve)
     é enviada nos bastidores para POST /api/foto do próprio site,
     que devolve {url} pública; esse endereço entra no link do
     WhatsApp como &foto= pra quem recebe ver a foto no círculo.
     Se o envio falhar, o cartão sai normalmente com a inicial. */
  var photoInput = document.getElementById("photoInput");
  var photoPick = document.getElementById("photoPick");
  var photoPreview = document.getElementById("photoPreview");
  var photoActions = document.getElementById("photoActions");
  var photoHint = document.getElementById("photoHint");
  var PHOTO_HINT_DEFAULT = photoHint.textContent;

  function delay(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  // só aceita endereço público de imagem: http(s):// ou caminho do
  // próprio site (/api/foto/...) resolvido para endereço completo
  function validPhotoLink(value){
    if(!value) return false;
    try{
      var u = new URL(value);
      return u.protocol === "http:" || u.protocol === "https:";
    }catch(e){ return false; }
  }
  function normalizePhotoLink(value){
    var v = (value || "").trim();
    if(!v) return "";
    if(v.charAt(0) === "/" && v.charAt(1) !== "/"){
      var origin = /^https?:$/.test(location.protocol) ? location.origin : CARD_BASE;
      return origin + v;
    }
    return validPhotoLink(v) ? v : "";
  }
  function setPhotoHintError(msg){
    photoHint.textContent = msg || PHOTO_HINT_DEFAULT;
    photoHint.classList.toggle("error", !!msg);
  }
  function showPreview(src){
    photoPreview.src = src;
    photoPick.classList.add("has-photo");
    photoActions.classList.add("show");
  }
  function hidePreview(){
    photoPreview.removeAttribute("src");
    photoPick.classList.remove("has-photo");
    photoActions.classList.remove("show");
  }
  function revokeObjectUrl(){
    if(state.photoObjectUrl){
      try{ URL.revokeObjectURL(state.photoObjectUrl); }catch(e){}
      state.photoObjectUrl = null;
    }
  }
  // cancela o envio em andamento: trocar/remover a foto invalida
  // qualquer envio antigo, que nunca pode colar a foto velha no
  // cartão novo (o resultado tardio é ignorado pelo photoSeq)
  function cancelPhotoUpload(){
    if(state.photoUploadController){
      try{ state.photoUploadController.abort(); }catch(e){}
      state.photoUploadController = null;
    }
    state.photoUploadPromise = null;
    state.photoUploadWanted = false;
  }
  function clearPhoto(){
    state.photoSeq++;
    cancelPhotoUpload();
    revokeObjectUrl();
    state.photoURL = null;
    state.photoPublicUrl = "";
    state.photoUploadFailed = false;
    state.photoReadyPromise = null;
    hidePreview();
    setPhotoHintError(null);
    try{ photoInput.value = ""; }catch(e){}
  }
  function openPicker(){
    // limpa antes de abrir: assim escolher a MESMA foto de novo
    // também dispara o evento de troca, no celular e no PC
    try{ photoInput.value = ""; }catch(e){}
    photoInput.click();
  }
  photoPick.addEventListener("click", openPicker);
  document.getElementById("photoChange").addEventListener("click", openPicker);
  document.getElementById("photoRemove").addEventListener("click", clearPhoto);

  // cor de fundo para logo larga/transparente: amostra os cantos da
  // imagem (logo branca continua branca); se os cantos forem
  // transparentes, escolhe fundo claro ou escuro pelo brilho da arte
  function backgroundFor(source, w, h){
    try{
      var t = document.createElement("canvas"); t.width = 16; t.height = 16;
      var g = t.getContext("2d", { willReadFrequently:true });
      g.drawImage(source, 0, 0, 16, 16);
      var d = g.getImageData(0, 0, 16, 16).data;
      function px(x, y){ var i = (y*16 + x)*4; return [d[i], d[i+1], d[i+2], d[i+3]]; }
      var corners = [px(0,0), px(15,0), px(0,15), px(15,15)];
      var opaque = corners.filter(function(c){ return c[3] > 128; });
      if(opaque.length >= 3){
        var r=0, gg=0, b=0;
        opaque.forEach(function(c){ r+=c[0]; gg+=c[1]; b+=c[2]; });
        return "rgb(" + Math.round(r/opaque.length) + "," +
                        Math.round(gg/opaque.length) + "," +
                        Math.round(b/opaque.length) + ")";
      }
      var lum = 0, count = 0;
      for(var i=0;i<d.length;i+=4){
        if(d[i+3] > 128){ lum += (d[i]*.3 + d[i+1]*.59 + d[i+2]*.11); count++; }
      }
      return (count && lum/count < 115) ? "#ffffff" : "#0b2a22";
    }catch(e){ return "#0b2a22"; }
  }

  // reduz para um quadrado leve (512px): foto de pessoa preenche o
  // círculo; logo larga/alta entra inteira, sem cortar as bordas
  function processedDataUrl(source, w, h){
    var SIZE = 512;
    var c = document.createElement("canvas");
    c.width = SIZE; c.height = SIZE;
    var g = c.getContext("2d");
    g.fillStyle = backgroundFor(source, w, h);
    g.fillRect(0, 0, SIZE, SIZE);
    var aspect = w / h, dw, dh, dx, dy;
    if(aspect >= 0.72 && aspect <= 1.4){
      var scale = Math.max(SIZE/w, SIZE/h);
      dw = w*scale; dh = h*scale;
      dx = (SIZE - dw)/2;
      dy = dh > SIZE ? (SIZE - dh)*0.28 : (SIZE - dh)/2; // retrato: favorece o rosto
    } else {
      var pad = 22;
      var fit = Math.min((SIZE - pad*2)/w, (SIZE - pad*2)/h);
      dw = w*fit; dh = h*fit;
      dx = (SIZE - dw)/2; dy = (SIZE - dh)/2;
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(source, dx, dy, dw, dh);
    var url = c.toDataURL("image/jpeg", 0.85);
    if(url.length > 420000) url = c.toDataURL("image/jpeg", 0.68);
    return url;
  }

  function decodeViaBitmap(file){
    if(!window.createImageBitmap) return Promise.reject(new Error("sem bitmap"));
    var attempt;
    try{ attempt = createImageBitmap(file, { imageOrientation:"from-image" }); }
    catch(e){ attempt = createImageBitmap(file); }
    return Promise.resolve(attempt).then(function(bmp){
      return { source:bmp, w:bmp.width, h:bmp.height };
    });
  }
  function decodeViaImage(src){
    return new Promise(function(resolve, reject){
      var img = new Image();
      img.onload = function(){
        if(img.naturalWidth > 0) resolve({ source:img, w:img.naturalWidth, h:img.naturalHeight });
        else reject(new Error("imagem vazia"));
      };
      img.onerror = function(){ reject(new Error("não abriu")); };
      img.src = src;
    });
  }
  function decodeViaReader(file){
    return new Promise(function(resolve, reject){
      var reader = new FileReader();
      reader.onload = function(){ decodeViaImage(reader.result).then(resolve, reject); };
      reader.onerror = function(){ reject(new Error("leitura falhou")); };
      reader.readAsDataURL(file);
    });
  }

  function processPhoto(file){
    var name = (file.name || "").toLowerCase();
    var looksImage = !file.type || file.type.indexOf("image/") === 0 ||
      /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/.test(name);
    if(!looksImage){
      setPhotoHintError("Esse arquivo não é uma foto. Escolha uma imagem JPG ou PNG.");
      return Promise.resolve();
    }
    state.photoSeq++;
    var seq = state.photoSeq;
    cancelPhotoUpload();
    revokeObjectUrl();
    state.photoPublicUrl = "";
    state.photoUploadFailed = false;
    setPhotoHintError(null);

    // prévia imediata no círculo, antes de qualquer processamento
    var objectUrl = null;
    try{ objectUrl = URL.createObjectURL(file); }catch(e){}
    if(objectUrl){
      state.photoObjectUrl = objectUrl;
      state.photoURL = objectUrl;
      showPreview(objectUrl);
    }

    var decode = decodeViaBitmap(file)
      .catch(function(){ return objectUrl ? decodeViaImage(objectUrl) : Promise.reject(new Error("sem url")); })
      .catch(function(){ return decodeViaReader(file); });

    var done = decode.then(function(decoded){
      var url = processedDataUrl(decoded.source, decoded.w, decoded.h);
      if(decoded.source && decoded.source.close) decoded.source.close();
      if(seq !== state.photoSeq) return; // trocou/removeu no meio: ignora
      if(url && url.indexOf("data:image/") === 0){
        state.photoURL = url;
        showPreview(url);
        revokeObjectUrl();
        // o cartão já pode estar aberto com a prévia temporária:
        // troca pela foto processada pra ela não sumir do círculo
        if(state.name) showCardFace();
        // se o cartão foi gerado enquanto processava, o envio em
        // segundo plano começa (ou recomeça) agora que há foto pronta
        if(state.photoUploadWanted && !state.photoPublicUrl){
          if(state.photoUploadPromise){
            state.photoUploadPromise.then(function(){
              if(seq === state.photoSeq && state.photoUploadWanted &&
                 !state.photoPublicUrl) startPhotoUpload();
            });
          } else {
            startPhotoUpload();
          }
        }
      }
    }).catch(function(){
      if(seq !== state.photoSeq) return; // trocou/removeu no meio: ignora
      // o navegador não conseguiu processar: se ele ao menos exibe a
      // foto, ela fica no cartão de quem gerou; senão, avisa no campo
      if(objectUrl){
        return decodeViaImage(objectUrl).then(function(){
          if(seq !== state.photoSeq) return;
          state.photoURL = objectUrl;
          showPreview(objectUrl);
        }).catch(function(){
          if(seq !== state.photoSeq) return;
          clearPhoto();
          if(state.name) showCardFace();
          setPhotoHintError("Não consegui abrir essa foto. Tente outra imagem JPG ou PNG.");
        });
      }
      clearPhoto();
      if(state.name) showCardFace();
      setPhotoHintError("Não consegui abrir essa foto. Tente outra imagem JPG ou PNG.");
    });
    // o botão Gerar não espera isto (o cartão abre na hora com a
    // prévia); quem espera, com teto, é o envio em segundo plano e
    // o clique no WhatsApp
    state.photoReadyPromise = Promise.race([done, delay(8000)]);
    return state.photoReadyPromise;
  }

  photoInput.addEventListener("change", function(){
    var file = photoInput.files && photoInput.files[0];
    try{ photoInput.value = ""; }catch(e){} // mesma foto de novo também funciona
    if(file) processPhoto(file);
  });

  // Envia a foto importada pro endpoint do site em segundo plano e
  // guarda a URL pública devolvida. O servidor pode demorar (tenta
  // um hospedeiro, depois outro reserva), então nada aqui trava a
  // tela: o cartão abre na hora com a foto importada e quem espera
  // o envio é o clique no WhatsApp (teto de ~12s). Qualquer falha
  // só marca photoUploadFailed, sem notificação: o link sai sem
  // foto e quem recebe vê a inicial do nome.
  // Trocar/remover a foto cancela o envio e o resultado tardio é
  // ignorado (photoSeq). Gerar de novo com a mesma foto reaproveita
  // o envio em andamento; se ele já falhou, tenta de novo.
  function startPhotoUpload(){
    if(state.photoPublicUrl) return Promise.resolve();
    if(state.photoUploadPromise) return state.photoUploadPromise;
    if(!state.photoURL) return Promise.resolve();
    state.photoUploadWanted = true;
    var seq = state.photoSeq;
    var ready = state.photoReadyPromise || Promise.resolve();
    var promise = ready.then(function(){
      if(seq !== state.photoSeq) return null; // foto trocada: ignora
      var image = state.photoURL;
      if(!image || image.indexOf("data:image/") !== 0 ||
         !window.fetch || location.protocol === "file:"){
        state.photoUploadFailed = true;
        return null;
      }
      var controller = ("AbortController" in window) ? new AbortController() : null;
      if(controller) state.photoUploadController = controller;
      // teto generoso só pra não pendurar pra sempre: quem limita
      // a espera da pessoa é o clique no WhatsApp (~12s)
      var timeout = controller
        ? setTimeout(function(){ controller.abort(); }, 20000) : null;
      return fetch("/api/foto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: image }),
        signal: controller ? controller.signal : undefined
      }).then(function(res){
        if(!res.ok) throw new Error("upload " + res.status);
        return res.text();
      }).then(function(text){
        var data = null;
        try{ data = JSON.parse(text); }catch(e){}
        var url = normalizePhotoLink(data && typeof data.url === "string" ? data.url : "");
        if(!url) throw new Error("sem url");
        if(seq !== state.photoSeq) return; // foto trocada: ignora
        state.photoPublicUrl = url;
        state.photoUploadFailed = false;
        // link do WhatsApp já montado passa a levar a foto junto
        if(state.messageText){
          document.getElementById("whatsBtn").href = buildWhatsHref();
        }
      }).catch(function(){
        if(seq !== state.photoSeq) return; // foto trocada: ignora
        state.photoPublicUrl = "";
        state.photoUploadFailed = true;
      }).then(function(){
        if(timeout) clearTimeout(timeout);
        if(state.photoUploadController === controller){
          state.photoUploadController = null;
        }
      });
    }).then(function(){
      if(state.photoUploadPromise === promise) state.photoUploadPromise = null;
    });
    state.photoUploadPromise = promise;
    return promise;
  }

  // espera o envio terminar até o teto (clique no WhatsApp). Se o
  // envio falhar rápido, tenta mais uma vez dentro do mesmo teto.
  // Nunca rejeita: no pior caso resolve sem foto, em silêncio.
  function waitForPhotoUpload(maxMs){
    var seq = state.photoSeq;
    var deadline = Date.now() + maxMs;
    var attempts = 0;
    function attempt(){
      if(state.photoPublicUrl || seq !== state.photoSeq) return Promise.resolve();
      var remaining = deadline - Date.now();
      if(remaining <= 0) return Promise.resolve();
      attempts++;
      return Promise.race([startPhotoUpload(), delay(remaining)])
        .then(function(){
          if(state.photoPublicUrl || seq !== state.photoSeq) return;
          // falhou rápido e ainda há tempo: mais uma tentativa
          if(attempts < 2 && !state.photoUploadPromise &&
             state.photoURL && state.photoURL.indexOf("data:image/") === 0 &&
             window.fetch && location.protocol !== "file:"){
            return attempt();
          }
        });
    }
    return attempt();
  }

  /* ================= seletores ================= */
  function segmented(id, key){
    var box = document.getElementById(id);
    box.addEventListener("click", function(e){
      var btn = e.target.closest("button"); if(!btn) return;
      var btns = box.querySelectorAll("button");
      for(var i=0;i<btns.length;i++) btns[i].setAttribute("aria-pressed","false");
      btn.setAttribute("aria-pressed","true");
      state[key] = btn.getAttribute("data-value");
    });
  }
  segmented("whoSeg","who");
  segmented("forSeg","audience");

  /* ================= mensagens ================= */
  var TEMPLATES = {
    cliente: [
      function(n,emp){ return emp
        ? ["A equipe da "+n+" deseja a você e à sua família um Natal cheio de luz, saúde e momentos inesquecíveis.",
           "Obrigado por fazer parte da nossa história neste ano. Que o ano que vem traga ainda mais motivos para celebrarmos juntos!"]
        : [n+" deseja a você e à sua família um Natal cheio de luz, saúde e momentos inesquecíveis.",
           "Obrigado pela confiança neste ano. Que o próximo ano traga ainda mais motivos para celebrarmos juntos!"]; },
      function(n,emp){ return emp
        ? ["Neste Natal, a "+n+" quer agradecer de coração pela sua preferência e confiança.",
           "Que a sua ceia seja farta, a sua casa cheia de alegria e o seu coração transbordando de paz. Feliz Natal!"]
        : ["Neste Natal, "+n+" quer agradecer de coração pela sua confiança.",
           "Que a sua ceia seja farta, a sua casa cheia de alegria e o seu coração transbordando de paz. Feliz Natal!"]; },
      function(n,emp){ return emp
        ? ["A "+n+" deseja que a magia do Natal ilumine o seu caminho e renove as suas esperanças.",
           "Que venha um ano novo de conquistas, prosperidade e muitas realizações. Boas festas!"]
        : [n+" deseja que a magia do Natal ilumine o seu caminho e renove as suas esperanças.",
           "Que venha um ano novo de conquistas, prosperidade e muitas realizações. Boas festas!"]; },
      function(n,emp){ return emp
        ? ["É tempo de celebrar, agradecer e estar perto de quem amamos. A "+n+" deseja a você um Natal abençoado,",
           "com saúde, amor e mesa farta — e um ano novo cheio de novas oportunidades!"]
        : ["É tempo de celebrar, agradecer e estar perto de quem amamos. "+n+" deseja a você um Natal abençoado,",
           "com saúde, amor e mesa farta — e um ano novo cheio de novas oportunidades!"]; }
    ],
    familia: [
      function(n){ return [
        n+" deseja a toda a família um Natal repleto de amor, abraços apertados e aquela ceia que só a gente sabe fazer.",
        "Que a gente continue juntinho, com saúde e muita alegria, neste Natal e em todos os que virão!"]; },
      function(n){ return [
        "Que neste Natal o nosso lar se encha de risadas, boas histórias e o calor de quem a gente ama.",
        n+" deseja saúde, paz e união para toda a família. Amo vocês!"]; },
      function(n){ return [
        n+" passa para desejar um Natal abençoado para essa família linda que é o maior presente da vida.",
        "Que Deus abençoe cada um de vocês com saúde, amor e muitos motivos para sorrir."]; },
      function(n){ return [
        "Natal é tempo de agradecer — e "+n+" agradece por ter uma família tão especial.",
        "Que a noite seja de luz, a ceia seja farta e o ano novo venha cheio de conquistas para todos nós!"]; }
    ],
    amigos: [
      function(n){ return [
        n+" deseja a você, meu amigo, um Natal daqueles: mesa farta, risada solta e gente boa por perto.",
        "Que o ano novo traga saúde, sucesso e muitas histórias boas pra gente contar!"]; },
      function(n){ return [
        "Passando para desejar um Feliz Natal cheio de luz, paz e aquele churrasco caprichado depois da ceia.",
        n+" agradece pela amizade de sempre. Tamo junto no ano que vem!"]; },
      function(n){ return [
        n+" deseja que a magia do Natal renove suas energias e encha seu coração de esperança.",
        "Saúde, amor e prosperidade pra você e pra sua família. Boas festas!"]; },
      function(n){ return [
        "Que seu Natal seja tão bom quanto a sua amizade: generoso, alegre e inesquecível.",
        n+" deseja tudo de melhor pra você neste fim de ano e no ano que está chegando!"]; }
    ]
  };

  /* ================= link do cartão =================
     Base pública: https://menssagem-natal.vercel.app (a página
     publicada na Vercel). O link é curto e legível:
       ?card=Nome
     Só entram parâmetros extras quando fogem do padrão, para
     preservar exatamente o cartão gerado:
       &de=empresa        (padrão: pessoa)
       &para=familia      (padrão: cliente; ou amigos)
       &m=2               (variante da mensagem; padrão: 0)
       &foto=<URL>        (endereço público da foto importada,
                           enviado automaticamente ao gerar)
     Quem abre vê o cartão pronto e pode criar o dele. A foto não
     entra crua no link, senão ele ficaria gigante e pesado: ela é
     enviada pro /api/foto do site e só o endereço público dela
     viaja no &foto=. Sem foto (ou se o envio falhar), o link fica
     curto e aparece a inicial do nome.
     Links antigos com #c=<código> continuam funcionando. */
  var CARD_BASE = "https://menssagem-natal.vercel.app";

  // nome de quem envia, limpo: espaços normalizados e nunca
  // reticências no lugar do nome (nome só de pontinhos = vazio)
  function cleanName(value){
    var name = (value || "").trim().replace(/\s+/g, " ");
    if(!name || /^[.…\s]+$/.test(name)) return "";
    return name.replace(/^(?:\.{3}|…)\s*/, "").replace(/\s*(?:\.{3}|…)$/, "").trim();
  }
  // sem nome no link, o cliente ainda vê o card completo, com uma
  // frase genérica inteira — nunca "..." no começo nem na assinatura
  var GENERIC_LINES = {
    cliente: ["Desejamos a você e à sua família um Natal cheio de luz, saúde e momentos inesquecíveis.",
              "Obrigado pela confiança neste ano. Que o próximo ano traga ainda mais motivos para celebrarmos juntos!"],
    familia: ["Desejamos a toda a família um Natal repleto de amor, abraços apertados e muita alegria.",
              "Que a gente continue juntinho, com saúde e muita alegria, neste Natal e em todos os que virão!"],
    amigos:  ["Desejamos a você um Natal daqueles: mesa farta, risada solta e gente boa por perto.",
              "Que o ano novo traga saúde, sucesso e muitas histórias boas pra gente contar!"]
  };

  function cardLink(){
    // o nome vai no link (?card=Nome) com acentos codificados, e
    // volta exatamente igual pra quem recebe abrir o card
    var link = CARD_BASE + "/?card=" +
      encodeURIComponent(cleanName(state.name)).replace(/%20/g, "+");
    if(state.who === "empresa") link += "&de=empresa";
    if(state.audience !== "cliente") link += "&para=" + state.audience;
    if(state.templateIndex) link += "&m=" + state.templateIndex;
    var foto = normalizePhotoLink(state.photoPublicUrl);
    if(foto) link += "&foto=" + encodeURIComponent(foto);
    return link;
  }
  function readCardLink(){
    // formato novo: ?card=Nome
    try{
      var params = new URLSearchParams(location.search);
      if(params.has("card")){
        var audience = params.get("para");
        if(!TEMPLATES[audience]) audience = "cliente";
        var variant = parseInt(params.get("m"), 10);
        var foto = (params.get("foto") || "").trim();
        return {
          // nome vazio ou só reticências vira "" e o card mostra
          // a frase genérica completa, sem "..." em lugar nenhum
          name: cleanName(params.get("card")).slice(0,48),
          who: params.get("de") === "empresa" ? "empresa" : "pessoa",
          audience: audience,
          templateIndex: TEMPLATES[audience][variant] ? variant : 0,
          photoPublicUrl: normalizePhotoLink(foto)
        };
      }
    }catch(e){ /* cai para o formato antigo abaixo */ }
    // formato antigo: #c=<código>
    var m = location.hash.match(/#c=([A-Za-z0-9\-_]+)/);
    if(!m) return null;
    try{
      var b64 = m[1].replace(/-/g,"+").replace(/_/g,"/");
      while(b64.length % 4) b64 += "=";
      var data = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if(!data || !TEMPLATES[data.a]) throw new Error("código inválido");
      return {
        name: cleanName(typeof data.n === "string" ? data.n : "").slice(0,48),
        who: data.w === "empresa" ? "empresa" : "pessoa",
        audience: data.a,
        templateIndex: (typeof data.t === "number" && TEMPLATES[data.a][data.t]) ? data.t : 0
      };
    }catch(e){
      // link de cartão mesmo assim: o cliente vê o card genérico
      // completo, nunca a tela principal nem um card com "..."
      return { name:"", who:"pessoa", audience:"cliente", templateIndex:0, photoPublicUrl:"" };
    }
  }

  function renderMessage(fixedIndex){
    var list = TEMPLATES[state.audience];
    var idx;
    if(typeof fixedIndex === "number" && list[fixedIndex]){
      idx = fixedIndex;
    } else {
      do { idx = Math.floor(Math.random()*list.length); }
      while(list.length > 1 && idx === state.lastTemplate);
    }
    state.templateIndex = idx;
    state.lastTemplate = idx;
    // o nome digitado (ou vindo do link) abre a mensagem — ex.:
    // "Estilo Nevou deseja a você..." — e assina o card embaixo.
    // Sem nome, entra a frase genérica completa, sem reticências.
    state.name = cleanName(state.name);
    var lines = state.name
      ? list[idx](state.name, state.who === "empresa")
      : GENERIC_LINES[state.audience].slice();

    var box = document.getElementById("message");
    box.innerHTML = "";
    lines.forEach(function(line, i){
      var span = document.createElement("span");
      span.className = "line";
      span.textContent = line;
      span.style.animationDelay = (0.15 + i*0.35) + "s";
      box.appendChild(span);
    });
    var withText = state.audience === "cliente" ? "Com gratidão," :
                   state.audience === "familia" ? "Com todo o amor," : "Um grande abraço,";
    document.getElementById("signatureWith").textContent = withText;
    var signature = state.name || "Boas festas!";
    document.getElementById("signatureWho").textContent = signature;
    state.messageText = "Feliz Natal! 🎄✨\n\n" + lines.join(" ") + "\n\n" + withText + "\n" + signature + " ❤️";

    document.getElementById("whatsBtn").href = buildWhatsHref();
    // mensagem nova = imagem nova: pré-gera o PNG em segundo plano
    // pra o clique em "Baixar" baixar na hora, já no primeiro toque
    scheduleCardImage();
  }
  // montado na hora do clique (e também ao desenhar o cartão):
  // nunca fica href="#" nem link velho. Emojis clássicos na
  // mensagem do WhatsApp (🎄✨ no título, ❤️ na assinatura e 🎁
  // antes do link): no celular aparecem certinhos; só no PC o
  // WhatsApp Web pode mostrar losango, e mesmo assim ficam.
  function buildWhatsHref(){
    var shareText = state.messageText +
      "\n\nveja o cartão que eu preparei para você 🎁\n" + cardLink() +
      "\n\nQuer mandar um também? No mesmo link você cria o seu cartão, é rapidinho!";
    return "https://wa.me/?text=" + encodeURIComponent(shareText);
  }

  /* ================= música suave (caixinha de música) =================
     Melodia de "Jingle Bells" sintetizada com sininhos, volume baixo,
     compressor/limitador para nunca estourar. Só na segunda tela,
     em loop, sem nenhum controle. */
  var Music = (function(){
    var ctx = null, master = null, timer = null;
    var playing = false, nextTime = 0, beatIndex = 0;
    var BEAT = 0.56; // andamento calmo
    // [nota MIDI, duração em tempos] — refrão, 64 tempos no total
    var MELODY = [
      [64,1],[64,1],[64,2],[64,1],[64,1],[64,2],
      [64,1],[67,1],[60,1.5],[62,.5],[64,4],
      [65,1],[65,1],[65,1.5],[65,.5],[65,1],[64,1],[64,1],[64,.5],[64,.5],
      [62,1],[62,1],[64,1],[62,1],[67,4],
      [64,1],[64,1],[64,2],[64,1],[64,1],[64,2],
      [64,1],[67,1],[60,1.5],[62,.5],[64,4],
      [65,1],[65,1],[65,1.5],[65,.5],[65,1],[64,1],[64,1],[64,.5],[64,.5],
      [67,1],[67,1],[65,1],[62,1],[60,4]
    ];
    // acorde de acompanhamento por compasso (4 tempos): Dó, Fá, Sol
    var CHORDS = [
      [48,52,55],[48,52,55],[48,52,55],[48,52,55],
      [53,57,60],[48,52,55],[43,47,50],[43,47,50],
      [48,52,55],[48,52,55],[48,52,55],[48,52,55],
      [53,57,60],[48,52,55],[43,47,50],[48,52,55]
    ];
    var events = [], totalBeats = 0;
    MELODY.forEach(function(n){ events.push({beat:totalBeats, midi:n[0], dur:n[1]}); totalBeats += n[1]; });

    function freq(midi){ return 440*Math.pow(2,(midi-69)/12); }

    function bell(midi, time, durBeats){
      var f = freq(midi);
      var dur = Math.max(1.1, durBeats*BEAT*1.6);
      [[1,0.5],[2,0.14]].forEach(function(part){
        var osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = "sine"; osc.frequency.value = f*part[0];
        g.gain.setValueAtTime(0, time);
        g.gain.linearRampToValueAtTime(part[1], time+0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, time+dur);
        osc.connect(g); g.connect(master);
        osc.start(time); osc.stop(time+dur+0.05);
      });
    }
    function pad(chord, time){
      chord.forEach(function(midi){
        var osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = "triangle"; osc.frequency.value = freq(midi);
        osc.detune.value = (Math.random()-0.5)*6;
        var dur = BEAT*4;
        g.gain.setValueAtTime(0, time);
        g.gain.linearRampToValueAtTime(0.045, time+0.7);
        g.gain.setValueAtTime(0.045, time+dur-0.7);
        g.gain.linearRampToValueAtTime(0, time+dur+0.15);
        osc.connect(g); g.connect(master);
        osc.start(time); osc.stop(time+dur+0.2);
      });
      // baixo suave
      var osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = freq(chord[0]-12);
      g.gain.setValueAtTime(0, time);
      g.gain.linearRampToValueAtTime(0.09, time+0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, time+BEAT*3.6);
      osc.connect(g); g.connect(master);
      osc.start(time); osc.stop(time+BEAT*4);
    }
    function schedule(){
      if(nextTime < ctx.currentTime - 0.1) nextTime = ctx.currentTime + 0.1;
      while(nextTime < ctx.currentTime + 0.6){
        var beat = beatIndex % totalBeats;
        for(var i=0;i<events.length;i++){
          if(events[i].beat === beat) bell(events[i].midi, nextTime, events[i].dur);
        }
        if(beat % 4 === 0) pad(CHORDS[(beat/4) % CHORDS.length], nextTime);
        nextTime += BEAT*0.5; // agenda de meio em meio tempo
        beatIndex += 0.5;
      }
    }
    function ensureCtx(){
      if(ctx) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if(!AC) return;
      ctx = new AC();
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 18;
      comp.ratio.value = 8; comp.attack.value = 0.01; comp.release.value = 0.3;
      var filter = ctx.createBiquadFilter();
      filter.type = "lowpass"; filter.frequency.value = 4200;
      master = ctx.createGain();
      master.gain.value = 0.04; // baixo de propósito: só um fundo suave, nunca alto
      master.connect(filter); filter.connect(comp); comp.connect(ctx.destination);
    }
    return {
      // toca só na segunda tela (cartão), em loop, sem nenhum controle
      start: function(){
        ensureCtx(); if(!ctx) return;
        if(ctx.state === "suspended") ctx.resume();
        if(!playing){
          playing = true;
          beatIndex = 0; nextTime = ctx.currentTime + 0.15;
          timer = setInterval(schedule, 220); schedule();
        }
      },
      stop: function(){
        playing = false;
        if(timer) clearInterval(timer);
        if(ctx) ctx.suspend();
      }
    };
  })();

  /* ================= navegação entre telas ================= */
  var whatsBtn = document.getElementById("whatsBtn");
  var whatsBtnHTML = whatsBtn.innerHTML;
  var whatsPreparing = false;
  var whatsClickSeq = 0;
  function resetWhatsBtn(){
    whatsPreparing = false;
    whatsBtn.removeAttribute("aria-disabled");
    whatsBtn.style.pointerEvents = "";
    whatsBtn.style.opacity = "";
    whatsBtn.innerHTML = whatsBtnHTML;
  }
  whatsBtn.addEventListener("click", function(e){
    if(whatsPreparing){ e.preventDefault(); return; }
    // sem foto importada, foto já enviada ou foto do link recebido:
    // monta o link na hora e deixa o clique abrir o WhatsApp
    var needsWait = state.photoURL && !state.photoPublicUrl &&
      window.fetch && location.protocol !== "file:" &&
      !(state.photoUploadFailed &&
        state.photoURL.indexOf("data:image/") !== 0);
    if(!needsWait){
      whatsBtn.href = buildWhatsHref();
      return;
    }
    // a foto ainda está sendo enviada em segundo plano: espera ela
    // terminar (teto de ~12s) antes de montar o link com &foto=.
    // Se mesmo assim falhar, envia sem foto, sem notificação.
    e.preventDefault();
    var seq = state.photoSeq;
    var token = ++whatsClickSeq;
    whatsPreparing = true;
    whatsBtn.setAttribute("aria-disabled", "true");
    whatsBtn.style.pointerEvents = "none";
    whatsBtn.style.opacity = ".85";
    whatsBtn.innerHTML =
      '<span class="spinner" aria-hidden="true"></span>Preparando envio...';
    waitForPhotoUpload(12000).then(function(){
      // voltou pra editar enquanto esperava: o botão já foi
      // restaurado e o WhatsApp não abre por cima da outra tela
      if(token !== whatsClickSeq) return;
      resetWhatsBtn();
      if(seq !== state.photoSeq ||
         !screenCard.classList.contains("active")) return;
      var href = buildWhatsHref();
      whatsBtn.href = href;
      var win = null;
      try{ win = window.open(href, "_blank"); }catch(err){}
      if(win){ try{ win.opener = null; }catch(err){} }
      else window.location.href = href; // bloqueou a aba nova: vai nesta
    });
  });
  var screenForm = document.getElementById("screenForm");
  var screenCard = document.getElementById("screenCard");
  var nameInput = document.getElementById("nameInput");
  var musicHint = document.getElementById("musicHint");

  function showCardFace(){
    var cardPhoto = document.getElementById("cardPhoto");
    var monogram = document.getElementById("cardMonogram");
    monogram.textContent = (cleanName(state.name).charAt(0) || "N").toUpperCase();
    // quem gerou vê sempre a foto importada do aparelho (prévia
    // local), mesmo se o envio automático falhar — o envio só
    // serve pra quem recebe pelo link do WhatsApp ver a foto.
    // Quem abre o link não tem foto local, então usa a pública.
    // A inicial só aparece sem foto importada e sem foto do link.
    var src = state.photoURL
            || normalizePhotoLink(state.photoPublicUrl) || null;
    if(src){
      // se a imagem falhar, volta pra inicial sem quebrar o cartão
      cardPhoto.onerror = function(){
        cardPhoto.style.display = "none";
        monogram.style.display = "flex";
      };
      cardPhoto.src = src;
      cardPhoto.style.display = "block";
      monogram.style.display = "none";
    } else {
      cardPhoto.onerror = null;
      cardPhoto.style.display = "none";
      monogram.style.display = "flex";
    }
    // foto nova (importada, processada ou do link) = imagem nova
    scheduleCardImage();
  }
  function goToCard(){
    screenForm.classList.add("leaving");
    setTimeout(function(){
      screenForm.classList.remove("active","leaving");
      screenCard.classList.add("active");
      scheduleCardImage(); // card abriu: fontes e foto já vão pré-carregando
      window.scrollTo({top:0, behavior: reduced ? "auto" : "smooth"});
    }, reduced ? 30 : 240);
  }
  function goToForm(){
    invalidatePreparedImage(); // imagem pré-gerada é do cartão anterior
    whatsClickSeq++; // cancela uma espera do WhatsApp em andamento
    if(whatsPreparing) resetWhatsBtn();
    Music.stop(); // sem música na primeira tela
    musicHint.classList.remove("show");
    document.body.classList.remove("viewer");
    if(location.hash || location.search) history.replaceState(null, "", location.pathname);
    screenCard.classList.remove("active");
    screenForm.classList.add("active");
    window.scrollTo({top:0, behavior: reduced ? "auto" : "smooth"});
  }

  var generateBtn = document.getElementById("generateBtn");
  generateBtn.addEventListener("click", function(){
    // sem nome (ou só reticências) não gera: mostra o erro no
    // campo e foca nele, pra nunca sair card com "..." no nome
    var name = cleanName(nameInput.value);
    if(!name){
      nameInput.classList.remove("error");
      void nameInput.offsetWidth;
      nameInput.classList.add("error");
      document.getElementById("nameError").classList.add("show");
      nameInput.focus();
      return;
    }
    document.getElementById("nameError").classList.remove("show");
    nameInput.classList.remove("error");
    nameInput.value = name;
    state.name = name;
    state.lastTemplate = -1;

    // o cartão abre na hora, com a foto importada (pessoa ou logo)
    // no círculo, e o envio da foto continua em segundo plano:
    // o botão Gerar nunca trava esperando o servidor. Quem espera
    // o envio terminar é o clique no WhatsApp (teto de ~12s).
    // Sem notificação sobre a foto: se o envio falhar, segue
    // silencioso e quem recebe vê a inicial do nome.
    if(state.photoURL) startPhotoUpload();
    try{
      showCardFace();
      renderMessage();
      goToCard();
    }catch(e){}
    try{ Music.start(); }catch(e){} // só na segunda tela, em loop e baixinha
  });
  nameInput.addEventListener("keydown", function(e){
    if(e.key === "Enter") document.getElementById("generateBtn").click();
  });
  nameInput.addEventListener("input", function(){
    nameInput.classList.remove("error");
    document.getElementById("nameError").classList.remove("show");
  });

  document.getElementById("backBtn").addEventListener("click", goToForm);
  document.getElementById("newMsgBtn").addEventListener("click", function(){
    renderMessage();
  });
  // quem recebeu o cartão cria o dele do zero: o botão abaixo do
  // cartão leva à tela principal (formulário) limpa
  document.getElementById("createOwnBtn").addEventListener("click", function(){
    nameInput.value = "";
    nameInput.classList.remove("error");
    document.getElementById("nameError").classList.remove("show");
    clearPhoto();
    state.name = "";
    state.who = "pessoa";
    state.audience = "cliente";
    state.messageText = "";
    state.lastTemplate = -1;
    [["whoSeg","pessoa"],["forSeg","cliente"]].forEach(function(pair){
      var btns = document.getElementById(pair[0]).querySelectorAll("button");
      for(var i=0;i<btns.length;i++){
        btns[i].setAttribute("aria-pressed",
          btns[i].getAttribute("data-value") === pair[1] ? "true" : "false");
      }
    });
    goToForm(); // sem focar o campo: no celular isso abriria o teclado por cima da tela
  });


  /* ================= baixar imagem do cartão (PNG) =================
     Desenha um cartaz simples e elegante em canvas (1080x1350):
     fundo verde escuro liso, neve discreta, moldura dourada fina,
     arvorezinha minimalista, foto/logo em destaque no círculo
     dourado (ou a inicial), "Feliz Natal!", a mesma mensagem do
     card, assinatura e o endereço do site no rodapé. Serve pra
     quem gerou e pra quem recebeu pelo link compartilhar onde
     quiser. Se a foto não carregar (rede/CORS), baixa mesmo
     assim com a inicial, sem travar e sem aviso de erro. */
  var downloadBtn = document.getElementById("downloadBtn");
  var downloadBtnHTML = downloadBtn.innerHTML;

  function loadImage(src, useCors){
    return new Promise(function(resolve){
      if(!src){ resolve(null); return; }
      var img = new Image();
      var done = false;
      var timer = setTimeout(function(){ finish(null); }, 6000);
      function finish(v){
        if(done) return; done = true; clearTimeout(timer); resolve(v);
      }
      if(useCors) img.crossOrigin = "anonymous";
      img.onload = function(){ finish(img.naturalWidth ? img : null); };
      img.onerror = function(){ finish(null); };
      img.src = src;
    });
  }
  function roundedRectPath(g, x, y, w, h, r){
    g.beginPath();
    g.moveTo(x+r, y);
    g.arcTo(x+w, y, x+w, y+h, r);
    g.arcTo(x+w, y+h, x, y+h, r);
    g.arcTo(x, y+h, x, y, r);
    g.arcTo(x, y, x+w, y, r);
    g.closePath();
  }
  function drawStar(g, cx, cy, r, fill){
    g.beginPath();
    for(var i=0;i<10;i++){
      var rad = i % 2 ? r*0.45 : r;
      var ang = -Math.PI/2 + i*Math.PI/5;
      var px = cx + Math.cos(ang)*rad, py = cy + Math.sin(ang)*rad;
      if(i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); g.fillStyle = fill; g.fill();
  }
  function wrapLines(g, text, maxWidth){
    var words = text.split(/\s+/), lines = [], line = "";
    words.forEach(function(word){
      var test = line ? line + " " + word : word;
      if(g.measureText(test).width > maxWidth && line){
        lines.push(line); line = word;
      } else line = test;
    });
    if(line) lines.push(line);
    return lines;
  }
  function fileSlug(name){
    var slug = (name || "").toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return slug ? "cartao-natal-" + slug + ".png" : "cartao-natal.png";
  }

  // retrato do cartão no momento de gerar a imagem: nome, foto,
  // mensagem e assinatura congelados juntos, pra imagem pré-gerada
  // nunca misturar foto nova com mensagem velha (ou o contrário).
  // As linhas da mensagem são unidas COM espaço: sem isso o texto
  // colava na quebra ("abençoado,com saúde"). O espaço depois de
  // pontuação também é garantido aqui, por segurança.
  function cardSnapshot(){
    var messageEl = document.getElementById("message");
    var lineEls = messageEl.querySelectorAll(".line");
    var parts = [];
    for(var i=0;i<lineEls.length;i++) parts.push(lineEls[i].textContent);
    var message = (parts.length ? parts.join(" ") : messageEl.textContent)
      .replace(/\s+/g, " ")
      .replace(/([,.;:!?])(?=[A-Za-zÀ-ÖØ-öø-ÿ])/g, "$1 ")
      .trim();
    return {
      name: cleanName(state.name),
      photoSrc: state.photoURL ||
        normalizePhotoLink(state.photoPublicUrl) || null,
      message: message,
      withText: document.getElementById("signatureWith").textContent,
      whoText: document.getElementById("signatureWho").textContent
    };
  }
  // chave do retrato: mudou nome, foto ou mensagem, a imagem
  // pré-gerada é descartada e outra é gerada em segundo plano
  function snapshotKey(snap){
    var photoKey = "";
    if(snap.photoSrc){
      photoKey = /^(data:|blob:)/.test(snap.photoSrc)
        ? "local:" + state.photoSeq + ":" + snap.photoSrc.length
        : snap.photoSrc;
    }
    return JSON.stringify([snap.name, photoKey, snap.message,
                           snap.withText, snap.whoText]);
  }

  // arvorezinha minimalista em traço dourado: três camadas com a
  // borda ondulada, meia dúzia de bolinhas e a estrela no topo.
  // Nada de presentes nem guirlanda — respiro é o enfeite.
  function drawMinimalTree(g, cx, topY, w){
    var h = w*1.08;
    var gold = "#e8c476";
    // estrela
    g.save();
    g.shadowColor = "rgba(232,196,118,.55)"; g.shadowBlur = 18;
    drawStar(g, cx, topY + h*0.055, w*0.085, "#f2d894");
    g.restore();
    // camadas (da menor, no topo, para a maior, na base)
    var tiers = [
      { y:0.10, half:0.20, drop:0.30 },
      { y:0.32, half:0.32, drop:0.34 },
      { y:0.56, half:0.45, drop:0.38 }
    ];
    tiers.forEach(function(t){
      var apexY = topY + h*t.y;
      var baseY = topY + h*(t.y + t.drop);
      var half = w*t.half;
      g.beginPath();
      g.moveTo(cx, apexY);
      g.quadraticCurveTo(cx + half*0.55, apexY + (baseY-apexY)*0.55,
                         cx + half, baseY);
      // borda de baixo ondulada, como galhos
      var scallops = 4, sw = (half*2)/scallops;
      for(var i=0;i<scallops;i++){
        var x0 = cx + half - i*sw;
        g.quadraticCurveTo(x0 - sw/2, baseY + h*0.045, x0 - sw, baseY);
      }
      g.quadraticCurveTo(cx - half*0.55, apexY + (baseY-apexY)*0.55,
                         cx, apexY);
      g.closePath();
      g.fillStyle = "rgba(232,196,118,.07)";
      g.fill();
      g.strokeStyle = "rgba(232,196,118,.85)";
      g.lineWidth = 4;
      g.lineJoin = "round";
      g.stroke();
    });
    // tronco curto
    g.strokeStyle = "rgba(232,196,118,.85)";
    g.lineWidth = 5; g.lineCap = "round";
    g.beginPath();
    g.moveTo(cx, topY + h*0.95);
    g.lineTo(cx, topY + h*1.02);
    g.stroke();
    // poucas bolinhas, só dourado e creme
    var dots = [
      [0,0.30,6,"#f2d894"],[-0.16,0.50,5,"#fdf6e3"],[0.17,0.52,5,"#e8c476"],
      [-0.26,0.76,6,"#e8c476"],[0.05,0.72,5,"#fdf6e3"],[0.28,0.78,6,"#f2d894"]
    ];
    dots.forEach(function(d){
      g.beginPath();
      g.arc(cx + w*d[0], topY + h*d[1], d[2], 0, Math.PI*2);
      g.fillStyle = d[3]; g.fill();
    });
    return h;
  }

  function drawCardImage(photoImg, snap){
    snap = snap || cardSnapshot();
    var W = 1080, H = 1350, cx = W/2;
    var canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    var g = canvas.getContext("2d");

    // fundo verde natalino escuro e liso, com um respiro de luz
    // bem suave atrás da foto — sem brilho vermelho, sem excesso
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0c3026");
    bg.addColorStop(.55, "#08231b");
    bg.addColorStop(1, "#051711");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    var halo = g.createRadialGradient(cx, 440, 40, cx, 440, 560);
    halo.addColorStop(0, "rgba(232,196,118,.13)");
    halo.addColorStop(1, "rgba(232,196,118,0)");
    g.fillStyle = halo; g.fillRect(0, 0, W, H);

    // neve bem discreta (posições fixas: sai sempre igual)
    var seed = 42;
    function rand(){ seed = (seed*16807) % 2147483647; return seed/2147483647; }
    for(var i=0;i<55;i++){
      g.beginPath();
      g.arc(rand()*W, rand()*H, 0.9 + rand()*1.7, 0, Math.PI*2);
      g.fillStyle = "rgba(255,252,240," + (0.10 + rand()*0.22) + ")";
      g.fill();
    }

    // moldura dourada fina, dupla e discreta
    roundedRectPath(g, 38, 38, W-76, H-76, 30);
    g.strokeStyle = "rgba(232,196,118,.55)"; g.lineWidth = 2; g.stroke();
    roundedRectPath(g, 52, 52, W-104, H-104, 24);
    g.strokeStyle = "rgba(232,196,118,.20)"; g.lineWidth = 1.5; g.stroke();

    // arvorezinha dourada minimalista, pequena, acima da foto
    drawMinimalTree(g, cx, 88, 168);

    // foto da pessoa ou logo da empresa em destaque, no círculo
    // dourado. Logo larga/alta entra inteira, sem cortar; foto
    // comum preenche o círculo favorecendo o rosto. Sem foto,
    // a inicial elegante do nome.
    var cy = 448, r = 142;
    g.beginPath(); g.arc(cx, cy, r+16, 0, Math.PI*2);
    g.strokeStyle = "rgba(232,196,118,.30)"; g.lineWidth = 1.5; g.stroke();
    g.save();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI*2); g.clip();
    if(photoImg){
      var iw = photoImg.naturalWidth, ih = photoImg.naturalHeight;
      var aspect = iw/ih, dw, dh, dx, dy;
      g.fillStyle = backgroundFor(photoImg, iw, ih);
      g.fillRect(cx-r, cy-r, r*2, r*2);
      if(aspect > 1.35 || aspect < 0.72){
        // logo larga ou alta: inteira dentro do círculo, no maior
        // tamanho que cabe sem os cantos saírem dele
        var fit = (r*2*0.97)/Math.sqrt(iw*iw + ih*ih);
        dw = iw*fit; dh = ih*fit;
        dx = cx - dw/2; dy = cy - dh/2;
      } else {
        var scale = Math.max((r*2)/iw, (r*2)/ih);
        dw = iw*scale; dh = ih*scale;
        dx = cx - dw/2;
        dy = dh > r*2 ? cy - r - (dh - r*2)*0.22 : cy - dh/2;
      }
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.drawImage(photoImg, dx, dy, dw, dh);
    } else {
      var mono = g.createRadialGradient(cx, cy-r*0.45, 10, cx, cy, r*1.35);
      mono.addColorStop(0, "#17503c"); mono.addColorStop(1, "#0a2a21");
      g.fillStyle = mono; g.fillRect(cx-r, cy-r, r*2, r*2);
      g.fillStyle = "#e8c476";
      g.font = "600 148px 'Cormorant Garamond', serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText((snap.name.charAt(0) || "N").toUpperCase(), cx, cy+8);
    }
    g.restore();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI*2);
    g.strokeStyle = "#e8c476"; g.lineWidth = 5; g.stroke();

    // "Feliz Natal!" grande, na mesma fonte elegante do cartão
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    var titleGrad = g.createLinearGradient(0, 632, 0, 742);
    titleGrad.addColorStop(0, "#fff6da");
    titleGrad.addColorStop(.55, "#e8c476");
    titleGrad.addColorStop(1, "#c99b45");
    g.font = "130px 'Great Vibes', cursive";
    g.fillStyle = titleGrad;
    g.fillText("Feliz Natal!", cx, 728);

    // divisor curto com uma estrelinha só
    var divGrad = g.createLinearGradient(cx-150, 0, cx+150, 0);
    divGrad.addColorStop(0, "rgba(201,155,69,0)");
    divGrad.addColorStop(.5, "rgba(201,155,69,.9)");
    divGrad.addColorStop(1, "rgba(201,155,69,0)");
    g.fillStyle = divGrad;
    g.fillRect(cx-150, 762, 122, 2);
    g.fillRect(cx+28, 762, 122, 2);
    drawStar(g, cx, 763, 13, "#e8c476");

    // a mesma mensagem gerada no card, completa e legível:
    // encolhe a fonte só o necessário pra caber com respiro
    var messageText = snap.message;
    var fontSize = 47, lines = [], lineHeight = 64;
    while(fontSize >= 36){
      g.font = "500 " + fontSize + "px 'Cormorant Garamond', serif";
      lineHeight = Math.round(fontSize*1.36);
      lines = wrapLines(g, messageText, W-260);
      if(lines.length*lineHeight <= 318) break;
      fontSize -= 2;
    }
    g.fillStyle = "#fdf6e3";
    var y = 836;
    lines.forEach(function(line){ g.fillText(line, cx, y); y += lineHeight; });

    // assinatura igual à do card
    var withText = snap.withText;
    var whoText = snap.whoText;
    g.font = "500 26px system-ui, sans-serif";
    try{ g.letterSpacing = "6px"; }catch(e){}
    g.fillStyle = "rgba(233,223,198,.70)";
    g.fillText(withText.toUpperCase(), cx+3, 1148);
    try{ g.letterSpacing = "0px"; }catch(e){}
    var whoSize = 78;
    g.font = whoSize + "px 'Great Vibes', cursive";
    while(g.measureText(whoText).width > W-240 && whoSize > 40){
      whoSize -= 4;
      g.font = whoSize + "px 'Great Vibes', cursive";
    }
    g.fillStyle = "#fff3cf";
    g.shadowColor = "rgba(232,196,118,.35)"; g.shadowBlur = 20;
    g.fillText(whoText, cx, 1226);
    g.shadowBlur = 0;

    // rodapé discreto com o endereço do site
    g.font = "400 25px system-ui, sans-serif";
    try{ g.letterSpacing = "3px"; }catch(e){}
    g.fillStyle = "rgba(233,223,198,.55)";
    g.fillText("menssagem-natal.vercel.app", cx+2, 1282);
    try{ g.letterSpacing = "0px"; }catch(e){}

    return canvas;
  }

  /* A imagem é pré-gerada em segundo plano assim que o cartão
     abre (e de novo se nome, foto ou mensagem mudarem): fontes e
     foto pré-carregam e o PNG fica pronto antes do toque.
     O controle de baixar é um <a> de verdade, com o atributo
     download="cartao-natal-<nome>.png": quando a pré-geração
     termina, o href do link recebe o endereço (object URL) do
     PNG pronto, e o toque da pessoa é o download nativo do
     navegador — sem clique programático em âncora temporária e
     sem nenhum JavaScript assíncrono no caminho do clique, que
     é onde o download era ignorado e o primeiro toque "não
     fazia nada". Enquanto gera, o link fica sem href, com
     aria-disabled e o texto "Gerando imagem..."; pronto, ganha
     o href e volta o texto "Baixar imagem do cartão". Se nome,
     foto ou mensagem mudarem, o endereço antigo é revogado, o
     link volta ao estado gerando e outra imagem é gerada. */
  var preparedImage = null;   // {key, url, isObjectUrl, filename}
  var preparingKey = null;
  var preparingPromise = null;
  var prepareSeq = 0;
  var prepareTimer = null;

  // estado "gerando": sem href (não baixa nada velho), sem toque
  function setDownloadGenerating(){
    downloadBtn.removeAttribute("href");
    downloadBtn.setAttribute("aria-disabled", "true");
    downloadBtn.innerHTML =
      '<span class="spinner" aria-hidden="true"></span>Gerando imagem...';
  }
  // estado "pronto": href no PNG já gerado + nome do arquivo;
  // o toque baixa nativamente, sem passar por JavaScript
  function setDownloadReady(prepared){
    downloadBtn.href = prepared.url;
    downloadBtn.setAttribute("download", prepared.filename);
    downloadBtn.removeAttribute("aria-disabled");
    downloadBtn.innerHTML = downloadBtnHTML;
  }
  // pré-geração falhou: sem href, mas tocável — o toque tenta
  // gerar na hora (fallback) em vez de deixar a pessoa sem saída
  function setDownloadRetry(){
    downloadBtn.removeAttribute("href");
    downloadBtn.removeAttribute("aria-disabled");
    downloadBtn.innerHTML = downloadBtnHTML;
  }
  function revokePrepared(){
    if(preparedImage && preparedImage.isObjectUrl){
      try{ URL.revokeObjectURL(preparedImage.url); }catch(e){}
    }
    preparedImage = null;
  }
  function invalidatePreparedImage(){
    prepareSeq++; // resultado de geração antiga é ignorado
    preparingKey = null;
    preparingPromise = null;
    if(prepareTimer){ clearTimeout(prepareTimer); prepareTimer = null; }
    revokePrepared();
    downloadBtn.removeAttribute("href");
    downloadBtn.setAttribute("aria-disabled", "true");
    downloadBtn.innerHTML = downloadBtnHTML;
  }
  // agenda sem duplicar: várias mudanças seguidas (foto + mensagem
  // ao gerar o cartão) viram uma geração só, com o retrato final.
  // Se já havia imagem pronta e o cartão mudou, o endereço antigo
  // é revogado na hora e o link volta ao estado gerando — nunca
  // dá pra baixar a imagem do cartão anterior.
  function scheduleCardImage(){
    if(preparedImage &&
       preparedImage.key !== snapshotKey(cardSnapshot())){
      revokePrepared();
      setDownloadGenerating();
    }
    if(prepareTimer) return;
    prepareTimer = setTimeout(function(){
      prepareTimer = null;
      prepareCardImage();
    }, 0);
  }

  function generateCardImageUrl(snap){
    var fontsReady = (document.fonts && document.fonts.load)
      ? Promise.race([
          Promise.all([
            document.fonts.load("130px 'Great Vibes'"),
            document.fonts.load("500 47px 'Cormorant Garamond'"),
            document.fonts.load("600 148px 'Cormorant Garamond'")
          ]).catch(function(){}),
          delay(2500) // fonte lenta não segura a imagem pra sempre
        ])
      : Promise.resolve();
    return Promise.all([
      fontsReady,
      loadImage(snap.photoSrc, /^https?:/i.test(snap.photoSrc || ""))
    ]).then(function(results){
      var canvas = drawCardImage(results[1], snap);
      return new Promise(function(resolve){
        function fallback(){
          try{ resolve({ url:canvas.toDataURL("image/png"),
                         isObjectUrl:false }); }
          catch(e){ resolve(null); }
        }
        if(canvas.toBlob){
          try{
            canvas.toBlob(function(blob){
              if(blob){
                try{
                  resolve({ url:URL.createObjectURL(blob),
                            isObjectUrl:true });
                  return;
                }catch(e){}
              }
              fallback();
            }, "image/png");
          }catch(e){ fallback(); }
        } else fallback();
      });
    });
  }

  function prepareCardImage(){
    var snap = cardSnapshot();
    if(!snap.message) return Promise.resolve(null); // cartão ainda não montado
    var key = snapshotKey(snap);
    if(preparedImage && preparedImage.key === key){
      setDownloadReady(preparedImage); // garante href/download no link
      return Promise.resolve(preparedImage);
    }
    if(preparingKey === key && preparingPromise) return preparingPromise;
    var seq = ++prepareSeq;
    preparingKey = key;
    // cartão mudou: revoga o endereço da imagem antiga e volta
    // ao estado gerando antes de gerar a nova
    revokePrepared();
    setDownloadGenerating();
    var promise = generateCardImageUrl(snap).then(function(result){
      if(seq !== prepareSeq){
        // outra geração assumiu: descarta este resultado
        if(result && result.isObjectUrl){
          try{ URL.revokeObjectURL(result.url); }catch(e){}
        }
        return null;
      }
      preparingKey = null;
      preparingPromise = null;
      if(result){
        preparedImage = { key:key, url:result.url,
                          isObjectUrl:result.isObjectUrl,
                          filename:fileSlug(snap.name) };
        // link pronto: href no PNG + download com o nome da
        // pessoa/empresa; o toque baixa nativamente
        setDownloadReady(preparedImage);
        return preparedImage;
      }
      setDownloadRetry(); // falhou: o toque tenta gerar de novo
      return null;
    }).catch(function(){
      // sem aviso de erro: o link volta ao normal (tocável) e o
      // toque tenta gerar de novo; o cartão continua igual
      if(seq === prepareSeq){
        preparingKey = null;
        preparingPromise = null;
        setDownloadRetry();
      }
      return null;
    });
    preparingPromise = promise;
    return promise;
  }

  downloadBtn.addEventListener("click", function(e){
    // caminho principal: imagem já pré-gerada e href presente —
    // não interfere em nada; o navegador baixa nativamente pelo
    // atributo download, já no primeiro toque
    if(downloadBtn.getAttribute("href")) return;
    // fallback (pré-geração falhou ou ainda não rodou): gera agora
    // e, assim que o link ficar pronto, dispara o download dele
    e.preventDefault();
    if(prepareTimer){ clearTimeout(prepareTimer); prepareTimer = null; }
    prepareCardImage().then(function(prepared){
      if(prepared && downloadBtn.getAttribute("href")){
        downloadBtn.click(); // agora com href: download nativo
      }
    });
  });

  /* ================= abriu pelo link: mostra o cartão recebido ================= */
  var received = readCardLink();
  if(received){
    state.name = received.name;
    state.who = received.who;
    state.audience = received.audience;
    state.photoURL = null;
    // foto no &foto=: quem recebe vê a foto importada no círculo;
    // sem ela (ou se falhar), aparece a inicial do nome
    state.photoPublicUrl = received.photoPublicUrl || "";
    document.body.classList.add("viewer");
    showCardFace();
    renderMessage(received.templateIndex);
    screenForm.classList.remove("active");
    screenCard.classList.add("active");
    // o navegador só libera som depois de um toque: a musiquinha
    // entra no primeiro toque na tela do cartão, em loop e baixinha
    musicHint.classList.add("show");
    var armMusic = function(){
      document.removeEventListener("pointerdown", armMusic);
      musicHint.classList.remove("show");
      if(document.body.classList.contains("viewer")) Music.start();
    };
    document.addEventListener("pointerdown", armMusic);
  }
})();
