/*
 * Núcleo comum dos painéis de operador (recepção, triagem e médico).
 * Cada página define `iniciar(ctx)` e recebe: api(), aviso(), nome(), atualizarFilas().
 */
(function () {
  const PRIORIDADES = [
    { valor: 'EMERGENCIA', rotulo: 'Emergência', cor: '#b42318' },
    { valor: 'MUITO_URGENTE', rotulo: 'Muito urgente', cor: '#e8590c' },
    { valor: 'URGENTE', rotulo: 'Urgente', cor: '#f2a900' },
    { valor: 'POUCO_URGENTE', rotulo: 'Pouco urgente', cor: '#2f9e44' },
    { valor: 'NAO_URGENTE', rotulo: 'Não urgente', cor: '#1c7ed6' },
  ];
  const ROTULO_PRIORIDADE = Object.fromEntries(PRIORIDADES.map((p) => [p.valor, p]));
  const ROTULO_STATUS = {
    AGUARDANDO_RECEPCAO: 'Aguardando recepção',
    EM_RECEPCAO: 'No guichê',
    AGUARDANDO_TRIAGEM: 'Aguardando triagem',
    EM_TRIAGEM: 'Em triagem',
    AGUARDANDO_MEDICO: 'Aguardando médico',
    EM_ATENDIMENTO: 'Em atendimento',
    AGUARDANDO_EMERGENCIA: 'Aguardando sala de emergência',
    EM_EMERGENCIA: 'Na sala de emergência',
    FINALIZADO: 'Finalizado',
    CANCELADO: 'Cancelado',
  };

  const $ = (id) => document.getElementById(id);

  // --- operador (sessão do servidor) ----------------------------------------
  const DESTINO = {
    RECEPCAO: '/operador/recepcao.html',
    TRIAGEM: '/operador/triagem.html',
    MEDICO: '/operador/medico.html',
    ADMIN: '/dashboard/',
  };
  const ROTULO_PAPEL = { RECEPCAO: 'Recepção', TRIAGEM: 'Triagem', MEDICO: 'Médico', ADMIN: 'Administrador' };
  let sessao = null;

  function nome() {
    return sessao ? sessao.nome : '';
  }

  /** Confere o login; se não houver sessão, ou o perfil não for o da tela, redireciona. */
  async function carregarSessao(papeis) {
    const r = await fetch('/api/auth/eu');
    if (!r.ok) {
      location.replace('/login/');
      throw new Error('sem sessão');
    }
    sessao = await r.json();
    if (papeis && !papeis.includes(sessao.papel)) {
      location.replace(DESTINO[sessao.papel] || '/login/');
      throw new Error('perfil sem acesso a esta tela');
    }
    mostrarIdentidade();
    return sessao;
  }

  // Nome, links e "Sair" ficam com o menu (/assets/menu.js), que usa a sessão já confirmada.
  function mostrarIdentidade() {
    if (window.Menu) window.Menu.montar(sessao);
  }

  /** Roda `fn` só depois de confirmar o login e o perfil. */
  function pronto(papeis, fn) {
    carregarSessao(papeis).then(() => fn()).catch(() => {});
  }

  // --- avisos ----------------------------------------------------------------
  let timerAviso = null;
  function aviso(msg, tipo) {
    const a = $('aviso');
    a.textContent = msg;
    a.id = 'aviso';
    a.className = tipo || 'info';
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => { a.className = ''; a.style.display = 'none'; a.textContent = ''; }, 6000);
    a.style.display = '';
  }

  // --- API -------------------------------------------------------------------
  async function api(metodo, caminho, corpo) {
    const r = await fetch(caminho, {
      method: metodo,
      headers: { 'content-type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const dados = await r.json().catch(() => ({}));
    if (r.status === 401) {
      // sessão expirou ou o operador foi desativado
      location.replace('/login/');
      throw new Error('Sua sessão expirou. Entre novamente.');
    }
    if (!r.ok) throw new Error((dados.error && dados.error.message) || 'Não foi possível concluir a ação.');
    return dados;
  }

  // --- tempo real: atualiza as listas quando algo muda ------------------------
  const ouvintesFilas = [];
  function aoAtualizarFilas(fn) {
    ouvintesFilas.push(fn);
  }

  function conectarTempoReal() {
    if (typeof io !== 'function') return;
    const socket = io({ transports: ['websocket', 'polling'] });
    const status = $('conexao');
    socket.on('connect', () => { status.textContent = 'Conectado'; status.classList.add('online'); });
    socket.on('disconnect', () => { status.textContent = 'Sem conexão'; status.classList.remove('online'); });
    socket.on('atualizar_filas', (snap) => ouvintesFilas.forEach((fn) => fn(snap)));
    socket.on('alerta_emergencia', (d) => {
      tocarAlerta();
      mostrarBannerEmergencia(d);
      ouvintesAlerta.forEach((fn) => fn(d));
    });
  }

  // --- alerta de emergência (vermelho): banner e aviso sonoro ----------------
  const ouvintesAlerta = [];
  function aoAlertaEmergencia(fn) {
    ouvintesAlerta.push(fn);
  }

  function tocarAlerta() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [0, 0.45, 0.9].forEach((t) => {
        const osc = ctx.createOscillator();
        const ganho = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = 880;
        ganho.gain.value = 0.15;
        osc.connect(ganho).connect(ctx.destination);
        osc.start(ctx.currentTime + t);
        osc.stop(ctx.currentTime + t + 0.3);
      });
      setTimeout(() => ctx.close().catch(() => {}), 1500);
    } catch (e) { /* sem áudio: o banner continua visível */ }
  }

  function mostrarBannerEmergencia(d) {
    let b = $('alerta-emergencia');
    if (!b) {
      b = document.createElement('div');
      b.id = 'alerta-emergencia';
      b.setAttribute('role', 'alert');
      b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:999;background:#b42318;color:#fff;' +
        'padding:14px 18px;font-size:18px;font-weight:700;display:flex;justify-content:space-between;' +
        'align-items:center;gap:12px;box-shadow:0 4px 16px rgba(0,0,0,.3)';
      const texto = document.createElement('span');
      texto.id = 'alerta-emergencia-texto';
      const ciente = document.createElement('button');
      ciente.type = 'button';
      ciente.textContent = 'Ciente';
      ciente.style.cssText = 'background:#fff;color:#b42318;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer';
      ciente.addEventListener('click', () => { b.style.display = 'none'; });
      b.append(texto, ciente);
      document.body.appendChild(b);
    }
    $('alerta-emergencia-texto').textContent =
      'EMERGÊNCIA: senha ' + d.ticket + ' classificada como vermelho. Encaminhar à sala de emergência.';
    b.style.display = '';
  }

  // --- lista de uma fila -----------------------------------------------------
  // Desde quando a senha espera na fila atual (o que existir no item, do mais específico ao mais geral)
  const esperaDesde = (t) => t.medicalQueueEnteredAt || t.registeredAt || t.issuedAt || null;

  /** "agora", "há 7 min" ou "há 1 h 05 min", a partir de um instante ISO. */
  function textoEspera(iso) {
    if (!iso) return '';
    const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (min < 1) return 'agora';
    if (min < 60) return 'há ' + min + ' min';
    return 'há ' + Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0') + ' min';
  }

  // Mantém os tempos de espera das listas atualizados sem pedir nada ao servidor
  setInterval(() => {
    document.querySelectorAll('.fila-espera[data-desde]').forEach((el) => {
      el.textContent = textoEspera(el.dataset.desde);
    });
  }, 30000);

  /**
   * Lista de senhas de uma fila. Cada item mostra a senha, a marca de preferencial, a prioridade (ou o
   * estado), o aviso de atraso e há quanto tempo espera. O primeiro da lista é o próximo a ser chamado.
   */
  function renderFila(ul, itens, comPrioridade) {
    ul.innerHTML = '';
    itens.forEach((t) => {
      const li = document.createElement('li');

      const esquerda = document.createElement('div');
      esquerda.className = 'fila-esq';
      const senha = document.createElement('strong');
      senha.className = 'fila-senha';
      senha.textContent = t.label;
      esquerda.appendChild(senha);
      if (t.preferencial) {
        const pref = document.createElement('span');
        pref.className = 'tag pref';
        pref.textContent = '★ Preferencial';
        esquerda.appendChild(pref);
      }
      li.appendChild(esquerda);

      const direita = document.createElement('div');
      direita.className = 'fila-dir';
      if (comPrioridade && t.priority) {
        const p = ROTULO_PRIORIDADE[t.priority];
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.style.background = p.cor;
        if (t.priority === 'URGENTE') tag.style.color = '#1d1d1d';
        tag.textContent = p.rotulo;
        direita.appendChild(tag);
      }
      // (o estado não aparece por item: a lista inteira já está nesse estado)
      // tempo de espera acima do máximo da cor: pede reavaliação
      if (t.atrasado) {
        const atraso = document.createElement('span');
        atraso.className = 'tag';
        atraso.style.background = '#b42318';
        atraso.textContent = 'Atrasado · ' + Math.round(t.esperaMin) + ' min';
        direita.appendChild(atraso);
      }
      const desde = esperaDesde(t);
      if (desde) {
        const espera = document.createElement('span');
        espera.className = 'fila-espera';
        espera.dataset.desde = desde;
        espera.textContent = textoEspera(desde);
        direita.appendChild(espera);
      }
      li.appendChild(direita);
      ul.appendChild(li);
    });
    return itens.length;
  }

  // --- confirmação em modal (no lugar do confirm() nativo) ---------------------------
  /**
   * Pergunta antes de uma ação. Devolve uma Promise: true se a pessoa confirmou, false se cancelou
   * (botão, Escape ou clique fora). Opções: titulo, texto, rotulo (do botão) e perigo (botão vermelho).
   * Exemplo: if (!(await Operador.confirmar({ titulo: 'Devolver a senha?', rotulo: 'Devolver' }))) return;
   */
  function confirmar(opcoes) {
    return new Promise((resolver) => {
      const anterior = document.activeElement;
      const fundo = document.createElement('div');
      fundo.className = 'modal-fundo';
      fundo.innerHTML =
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="cf-titulo" aria-describedby="cf-texto">' +
        '<h2 id="cf-titulo"></h2><p id="cf-texto"></p>' +
        '<div class="modal-acoes"><button type="button" class="cancelar">Cancelar</button>' +
        '<button type="button" class="confirmar"></button></div></div>';
      fundo.querySelector('#cf-titulo').textContent = opcoes.titulo || 'Confirmar';
      fundo.querySelector('#cf-texto').textContent = opcoes.texto || '';
      const ok = fundo.querySelector('.confirmar');
      ok.textContent = opcoes.rotulo || 'Confirmar';
      ok.classList.add(opcoes.perigo ? 'perigo' : 'primario');
      const cancelar = fundo.querySelector('.cancelar');

      function fechar(resposta) {
        document.removeEventListener('keydown', aoTeclar);
        fundo.remove();
        if (anterior && typeof anterior.focus === 'function') anterior.focus();
        resolver(resposta);
      }
      function aoTeclar(ev) {
        if (ev.key === 'Escape') { ev.preventDefault(); fechar(false); return; }
        if (ev.key === 'Tab') {
          // mantém o foco dentro do modal
          if (ev.shiftKey && document.activeElement === cancelar) { ev.preventDefault(); ok.focus(); }
          else if (!ev.shiftKey && document.activeElement === ok) { ev.preventDefault(); cancelar.focus(); }
        }
      }
      cancelar.addEventListener('click', () => fechar(false));
      ok.addEventListener('click', () => fechar(true));
      fundo.addEventListener('click', (ev) => { if (ev.target === fundo) fechar(false); });
      document.addEventListener('keydown', aoTeclar);
      document.body.appendChild(fundo);
      // ação destrutiva: o foco começa em Cancelar, para não confirmar sem querer com Enter
      (opcoes.perigo ? cancelar : ok).focus();
    });
  }

  // --- formatação -------------------------------------------------------------
  const rotuloPrioridade = (v) => (ROTULO_PRIORIDADE[v] ? ROTULO_PRIORIDADE[v].rotulo : '');
  const rotuloStatus = (v) => ROTULO_STATUS[v] || v;

  window.Operador = {
    PRIORIDADES,
    rotuloPrioridade,
    rotuloStatus,
    api,
    aviso,
    nome,
    sessaoAtual: () => sessao,
    pronto,
    carregarSessao,
    conectarTempoReal,
    aoAtualizarFilas,
    aoAlertaEmergencia,
    renderFila,
    confirmar,
    $,
  };
})();
