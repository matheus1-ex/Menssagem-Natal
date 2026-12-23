(function(){
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================= estado ================= */
  var state = { name:"", who:"pessoa", audience:"cliente", photoURL:null,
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

  /* ================= foto (reduzida na hora, pra não pesar) ================= */
  var photoInput = document.getElementById("photoInput");
  var photoPick = document.getElementById("photoPick");
  var photoPreview = document.getElementById("photoPreview");
  var photoActions = document.getElementById("photoActions");

  function openPicker(){ photoInput.click(); }
  photoPick.addEventListener("click", openPicker);
  document.getElementById("photoChange").addEventListener("click", openPicker);
  function clearPhoto(){
    state.photoURL = null;
    photoPreview.removeAttribute("src");
    photoPick.classList.remove("has-photo");
    photoActions.classList.remove("show");
    photoInput.value = "";
  }
  document.getElementById("photoRemove").addEventListener("click", clearPhoto);
  photoInput.addEventListener("change", function(){
    var file = photoInput.files && photoInput.files[0];
    if(!file) return;
    var reader = new FileReader();
    reader.onload = function(){
      var img = new Image();
      img.onload = function(){
        var max = 512, scale = Math.min(1, max/Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width*scale); c.height = Math.round(img.height*scale);
        var g = c.getContext("2d");
        g.fillStyle = "#0b2a22"; g.fillRect(0,0,c.width,c.height);
        g.drawImage(img,0,0,c.width,c.height);
        state.photoURL = c.toDataURL("image/jpeg", 0.86);
        photoPreview.src = state.photoURL;
        photoPick.classList.add("has-photo");
        photoActions.classList.add("show");
        showToast("Foto adicionada ao cartão");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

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
     Base curta: https://is.gd/mensagem_de_natal (redireciona para
     esta página). O nome, o tipo de mensagem e o texto escolhido
     vão codificados depois do #c=, e o navegador mantém esse código
     no redirecionamento. Quem abre vê o cartão pronto e pode criar
     o dele. A foto não entra no link, senão ele ficaria gigante e
     pesado: no lugar dela aparece a inicial do nome. */
  var CARD_BASE = "https://is.gd/mensagem_de_natal";
  function cardLink(){
    var data = { n:state.name, w:state.who, a:state.audience, t:state.templateIndex };
    var code = btoa(unescape(encodeURIComponent(JSON.stringify(data))))
      .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    return CARD_BASE + "#c=" + code;
  }
  function readCardLink(){
    var m = location.hash.match(/#c=([A-Za-z0-9\-_]+)/);
    if(!m) return null;
    try{
      var b64 = m[1].replace(/-/g,"+").replace(/_/g,"/");
      while(b64.length % 4) b64 += "=";
      var data = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if(!data || typeof data.n !== "string" || !data.n.trim()) return null;
      if(!TEMPLATES[data.a]) return null;
      return {
        name: data.n.trim().slice(0,48),
        who: data.w === "empresa" ? "empresa" : "pessoa",
        audience: data.a,
        templateIndex: (typeof data.t === "number" && TEMPLATES[data.a][data.t]) ? data.t : 0
      };
    }catch(e){ return null; }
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
    var lines = list[idx](state.name, state.who === "empresa");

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
    document.getElementById("signatureWho").textContent = state.name;
    state.messageText = "Feliz Natal!\n\n" + lines.join(" ") + "\n\n" + withText + "\n" + state.name;

    var shareText = state.messageText +
      "\n\n🎄 Veja seu cartão de Natal aqui:\n" + cardLink() +
      "\n\nQuer mandar um também? No mesmo link você cria o seu cartão, é rapidinho!";
    document.getElementById("whatsBtn").href =
      "https://wa.me/?text=" + encodeURIComponent(shareText);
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
      master.gain.value = 0.02; // bem baixo de propósito: só um fundo suave, nunca alto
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
  var screenForm = document.getElementById("screenForm");
  var screenCard = document.getElementById("screenCard");
  var nameInput = document.getElementById("nameInput");
  var musicHint = document.getElementById("musicHint");

  function showCardFace(){
    var cardPhoto = document.getElementById("cardPhoto");
    var monogram = document.getElementById("cardMonogram");
    if(state.photoURL){
      cardPhoto.src = state.photoURL;
      cardPhoto.style.display = "block";
      monogram.style.display = "none";
    } else {
      cardPhoto.style.display = "none";
      monogram.style.display = "flex";
      monogram.textContent = state.name.charAt(0).toUpperCase();
    }
  }
  function goToCard(){
    screenForm.classList.add("leaving");
    setTimeout(function(){
      screenForm.classList.remove("active","leaving");
      screenCard.classList.add("active");
      window.scrollTo({top:0, behavior: reduced ? "auto" : "smooth"});
    }, reduced ? 30 : 240);
  }
  function goToForm(){
    Music.stop(); // sem música na primeira tela
    musicHint.classList.remove("show");
    document.body.classList.remove("viewer");
    if(location.hash) history.replaceState(null, "", location.pathname + location.search);
    screenCard.classList.remove("active");
    screenForm.classList.add("active");
    window.scrollTo({top:0, behavior: reduced ? "auto" : "smooth"});
  }

  document.getElementById("generateBtn").addEventListener("click", function(){
    var name = nameInput.value.trim().replace(/\s+/g," ");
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
    state.name = name;
    state.lastTemplate = -1;
    showCardFace();
    renderMessage();
    goToCard();
    Music.start(); // a música só começa aqui, na segunda tela, em loop e bem baixinha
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
    showToast("Nova mensagem gerada");
  });
  // quem recebeu o cartão cria o dele do zero
  document.getElementById("createOwnBtn").addEventListener("click", function(){
    nameInput.value = "";
    clearPhoto();
    state.name = "";
    goToForm();
    nameInput.focus();
  });

  /* ================= avisos ================= */
  var toastTimer = null;
  function showToast(msg){
    var toast = document.getElementById("toast");
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.classList.remove("show"); }, 2600);
  }

  /* ================= abriu pelo link: mostra o cartão recebido ================= */
  var received = readCardLink();
  if(received){
    state.name = received.name;
    state.who = received.who;
    state.audience = received.audience;
    state.photoURL = null; // foto não viaja no link: aparece a inicial do nome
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
