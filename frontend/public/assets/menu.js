/*
 * Menu principal do sistema.
 *
 * Uso: <script src="/assets/menu.js"></script> no fim do <body>, antes de operador.js.
 * O menu cria o cabeçalho sozinho (no topo do <body>), a não ser que o <body> tenha
 * `data-sem-menu` (totem, TV e login). Em telas de operação, `data-tempo-real` mostra
 * o estado da conexão em tempo real.
 *
 * Os links aparecem conforme o perfil logado. Sem login, mostra só as telas públicas e "Entrar".
 */
(function () {
  const ROTULO_PAPEL = { RECEPCAO: 'Recepção', TRIAGEM: 'Triagem', MEDICO: 'Médico', ADMIN: 'Administrador' };

  // papeis: null = qualquer visitante; lista = só esses perfis veem o link
  const ITENS = [
    { href: '/', rotulo: 'Início', papeis: ['RECEPCAO', 'TRIAGEM', 'MEDICO', 'ADMIN'] },
    { href: '/operador/recepcao.html', rotulo: 'Recepção', papeis: ['RECEPCAO', 'ADMIN'] },
    { href: '/operador/triagem.html', rotulo: 'Triagem', papeis: ['TRIAGEM', 'ADMIN'] },
    { href: '/operador/medico.html', rotulo: 'Médico', papeis: ['MEDICO'] },
    { href: '/dashboard/', rotulo: 'Painel', papeis: ['ADMIN'] },
    { href: '/cadastros/', rotulo: 'Cadastros', papeis: ['ADMIN'] },
    { href: '/totem/', rotulo: 'Totem', papeis: null, novaAba: true },
    { href: '/tv/', rotulo: 'TV', papeis: null, novaAba: true },
  ];

  let cabecalho = null;
  let sessaoAtual = null;

  function criarCabecalho() {
    const existente = document.querySelector('.app-header');
    if (existente) return existente;
    if (document.body.hasAttribute('data-sem-menu')) return null;

    const h = document.createElement('header');
    h.className = 'app-header';
    h.innerHTML =
      '<a class="app-marca" href="/">Atendimento</a>' +
      '<button class="app-toggle" type="button" aria-expanded="false" aria-controls="app-menu">' +
      '<span class="barras" aria-hidden="true"><i></i><i></i><i></i></span><span class="rotulo">Menu</span></button>' +
      '<nav class="app-menu" id="app-menu" aria-label="Principal"></nav>' +
      '<div class="app-usuario">' +
      '<span class="app-conexao" id="conexao" hidden title="Conexão em tempo real">Sem conexão</span>' +
      '<div class="app-perfil-area" id="perfil-area">' +
      '<button class="app-perfil" id="perfil-botao" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="perfil-painel" hidden>' +
      '<span class="app-avatar" id="perfil-avatar" aria-hidden="true"></span>' +
      '<span class="app-nome" id="operador-nome"></span>' +
      '<span class="app-ponto" id="perfil-ponto" aria-hidden="true"></span>' +
      '<span class="app-seta" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="app-popover" id="perfil-painel">' +
      '<div class="pop-id"><strong id="pop-nome"></strong><span id="pop-papel"></span></div>' +
      '<div class="pop-status" id="status-operador"></div>' +
      '<button class="app-sair" id="sair" type="button">Sair do sistema</button>' +
      '</div>' +
      '</div>' +
      '</div>';
    document.body.prepend(h);

    // painel do usuário: abre pelo botão do perfil; fecha ao clicar fora ou com Escape
    const area = h.querySelector('#perfil-area');
    const perfil = h.querySelector('#perfil-botao');
    function alternarPerfil(abrir) {
      const aberto = abrir === undefined ? !area.classList.contains('pop-aberto') : abrir;
      area.classList.toggle('pop-aberto', aberto);
      perfil.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    }
    perfil.addEventListener('click', () => alternarPerfil());
    document.addEventListener('click', (ev) => {
      if (!area.contains(ev.target)) alternarPerfil(false);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && area.classList.contains('pop-aberto')) {
        alternarPerfil(false);
        perfil.focus();
      }
    });

    if (document.body.hasAttribute('data-tempo-real')) {
      h.querySelector('#conexao').hidden = false;
    }

    const botao = h.querySelector('.app-toggle');
    botao.addEventListener('click', () => {
      const aberto = h.classList.toggle('aberto');
      botao.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    });
    // fecha ao escolher um destino (celular)
    h.querySelector('.app-menu').addEventListener('click', (ev) => {
      if (ev.target.closest('a')) {
        h.classList.remove('aberto');
        botao.setAttribute('aria-expanded', 'false');
      }
    });
    // Escape fecha o menu aberto
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && h.classList.contains('aberto')) {
        h.classList.remove('aberto');
        botao.setAttribute('aria-expanded', 'false');
        botao.focus();
      }
    });
    h.querySelector('#sair').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      location.replace('/login/');
    });
    return h;
  }

  function estaNaPagina(href) {
    const caminho = location.pathname;
    if (href === '/') return caminho === '/';
    return caminho === href || caminho.startsWith(href);
  }

  function renderizarLinks(sessao) {
    const nav = cabecalho.querySelector('.app-menu');
    nav.innerHTML = '';
    const papel = sessao ? sessao.papel : null;

    ITENS.forEach((item) => {
      const visivel = item.papeis === null
        ? true
        : papel !== null && item.papeis.includes(papel);
      if (!visivel) return;
      const a = document.createElement('a');
      a.href = item.href;
      a.textContent = item.rotulo;
      if (item.novaAba) { a.target = '_blank'; a.rel = 'noopener'; }
      if (estaNaPagina(item.href)) a.setAttribute('aria-current', 'page');
      nav.appendChild(a);
    });

    if (!sessao) {
      const entrar = document.createElement('a');
      entrar.href = '/login/';
      entrar.textContent = 'Entrar';
      nav.appendChild(entrar);
    }
  }

  /** Iniciais para o avatar: primeira letra do primeiro e do último nome ("Maria Souza" → "MS"). */
  function iniciais(nome) {
    const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return '?';
    const primeira = partes[0].charAt(0);
    const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
    return (primeira + ultima).toUpperCase();
  }

  function mostrarUsuario(sessao) {
    const perfil = cabecalho.querySelector('#perfil-botao');
    if (!sessao) {
      perfil.hidden = true;
      cabecalho.querySelector('#perfil-area').classList.remove('pop-aberto');
      return;
    }
    const papel = ROTULO_PAPEL[sessao.papel] || sessao.papel;
    cabecalho.querySelector('#operador-nome').textContent = sessao.nome;
    cabecalho.querySelector('#perfil-avatar').textContent = iniciais(sessao.nome);
    cabecalho.querySelector('#pop-nome').textContent = sessao.nome;
    // evita repetir "Administrador" quando o nome já é o próprio perfil
    cabecalho.querySelector('#pop-papel').textContent = sessao.nome === papel ? 'Sessão ativa' : papel;
    cabecalho.querySelector('#perfil-ponto').classList.toggle('pausa', !!sessao.pausado);
    perfil.setAttribute('aria-label', 'Conta de ' + sessao.nome + ': ' + (sessao.pausado ? 'em pausa' : 'disponível'));
    perfil.hidden = false;
  }

  // Motivos de pausa (mesma lista do servidor)
  const MOTIVOS_PAUSA = [
    ['INTERVALO', 'Intervalo'],
    ['ALMOCO', 'Almoço'],
    ['REUNIAO', 'Reunião'],
    ['TREINAMENTO', 'Treinamento'],
    ['OUTRO', 'Outro'],
  ];
  const ROTULO_MOTIVO = Object.fromEntries(MOTIVOS_PAUSA);

  function horaCurta(iso) {
    return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  }

  function criarBotao(texto, classe, aoClicar) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = classe;
    b.textContent = texto;
    b.addEventListener('click', aoClicar);
    return b;
  }

  /** Estado do operador logado: disponível ou em pausa, com o botão para mudar. */
  function renderizarStatus(sessao) {
    const area = cabecalho.querySelector('#status-operador');
    area.innerHTML = '';
    if (!sessao) return;

    const erro = document.createElement('span');
    erro.className = 'app-erro';
    erro.setAttribute('role', 'alert');

    const pilula = document.createElement('span');
    pilula.className = 'app-status ' + (sessao.pausado ? 'pausa' : 'ok');
    pilula.textContent = sessao.pausado
      ? 'Em pausa · ' + (ROTULO_MOTIVO[sessao.motivoPausa] || '') + ' · desde ' + horaCurta(sessao.pausadoEm)
      : 'Disponível';
    area.appendChild(pilula);

    // pede ao servidor e atualiza o menu; erro vai para a própria barra
    async function enviar(metodo, corpo) {
      erro.textContent = '';
      try {
        const r = await fetch('/api/auth/pausa', {
          method: metodo,
          headers: { 'content-type': 'application/json' },
          body: corpo ? JSON.stringify(corpo) : undefined,
        });
        const dados = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error((dados.error && dados.error.message) || 'Não foi possível alterar a pausa.');
        await montar();
      } catch (e) {
        erro.textContent = e.message;
      }
    }

    if (sessao.pausado) {
      area.appendChild(criarBotao('Retomar atendimento', 'app-retomar', () => enviar('DELETE')));
    } else {
      const seletor = document.createElement('select');
      seletor.className = 'app-pausa-motivo';
      seletor.setAttribute('aria-label', 'Motivo da pausa');
      MOTIVOS_PAUSA.forEach(([valor, rotulo]) => {
        const op = document.createElement('option');
        op.value = valor;
        op.textContent = rotulo;
        seletor.appendChild(op);
      });
      area.appendChild(seletor);
      area.appendChild(criarBotao('Iniciar pausa', 'app-pausa', () => enviar('POST', { motivo: seletor.value })));
    }
    area.appendChild(erro);
  }

  /**
   * Monta ou atualiza o menu. Com `sessao`, usa esse dado; sem ele, consulta /api/auth/eu.
   * Não redireciona: quem exige login decide o que fazer (operador.js redireciona).
   */
  async function montar(sessao) {
    if (!cabecalho) cabecalho = criarCabecalho();
    if (!cabecalho) return;
    if (sessao === undefined) {
      try {
        const r = await fetch('/api/auth/eu');
        sessao = r.ok ? await r.json() : null;
      } catch (e) {
        sessao = null;
      }
    }
    sessaoAtual = sessao;
    renderizarLinks(sessao);
    mostrarUsuario(sessao);
    renderizarStatus(sessao);
  }

  // Monta já no carregamento, para a barra aparecer antes da consulta de sessão.
  // Quem chama montar(sessao) com a sessão já conhecida evita a segunda consulta.
  cabecalho = criarCabecalho();
  if (cabecalho) renderizarLinks(null);

  window.Menu = {
    montar,
    sessaoAtual: () => sessaoAtual,
  };

  if (cabecalho) montar();
})();
