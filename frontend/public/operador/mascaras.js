/*
 * Máscaras e validações dos campos de cadastro de paciente (CPF, nome, data, telefone).
 * Uso: <script src="/operador/mascaras.js"></script> e depois window.Mascaras.ligar(campo, Mascaras.cpf).
 * A formatação acontece enquanto a pessoa digita; o servidor continua validando tudo.
 */
(function () {
  const soDigitos = (v) => String(v || '').replace(/\D/g, '');

  /** 000.000.000-00 */
  function cpf(v) {
    const d = soDigitos(v).slice(0, 11);
    if (d.length > 9) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6, 9) + '-' + d.slice(9);
    if (d.length > 6) return d.slice(0, 3) + '.' + d.slice(3, 6) + '.' + d.slice(6);
    if (d.length > 3) return d.slice(0, 3) + '.' + d.slice(3);
    return d;
  }

  /** (00) 00000-0000 para celular, (00) 0000-0000 para fixo */
  function telefone(v) {
    const d = soDigitos(v).slice(0, 11);
    if (!d.length) return '';
    if (d.length <= 2) return '(' + d;
    if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  }

  /** dd/mm/aaaa */
  function data(v) {
    const d = soDigitos(v).slice(0, 8);
    if (d.length <= 2) return d;
    if (d.length <= 4) return d.slice(0, 2) + '/' + d.slice(2);
    return d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4);
  }

  /** Só letras (qualquer alfabeto com acento), espaço, apóstrofo e hífen. Aceita ’ e converte para ' */
  function nome(v) {
    return String(v || '')
      .replace(/’/g, "'")
      .replace(/[^\p{L}' -]/gu, '')
      .replace(/ {2,}/g, ' ')
      .slice(0, 120);
  }

  const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  /** Capitaliza ao sair do campo: "maria da silva", "maria-jose", "d'avila" -> "Maria da Silva", "Maria-José", "D'Avila" */
  function nomeProprio(v) {
    return nome(v)
      .trim()
      .toLowerCase()
      .split(' ')
      .map((palavra, i) => {
        if (i > 0 && PARTICULAS.has(palavra)) return palavra;
        return palavra.replace(/(^|[-'])(\p{L})/gu, (m, sep, letra) => sep + letra.toUpperCase());
      })
      .join(' ');
  }

  /** Tem pelo menos uma letra (não aceita nome só com traço ou apóstrofo) */
  function nomeTemLetra(v) {
    return /\p{L}/u.test(String(v || ''));
  }

  /** CPF com dígitos verificadores (mesma regra do servidor). */
  function cpfValido(v) {
    const d = soDigitos(v);
    if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
    for (let t = 9; t < 11; t++) {
      let soma = 0;
      for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i);
      const resto = ((soma * 10) % 11) % 10;
      if (resto !== Number(d[t])) return false;
    }
    return true;
  }

  /**
   * dd/mm/aaaa -> { iso: 'aaaa-mm-dd' | null (vazio), invalida: boolean }.
   * Recusa datas que não existem (30/02) e anos antes de 1900 ou no futuro.
   */
  function dataParaIso(v) {
    const texto = String(v || '').trim();
    if (!texto) return { iso: null, invalida: false };
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
    if (!m) return { iso: null, invalida: true };
    const iso = m[3] + '-' + m[2] + '-' + m[1];
    const dt = new Date(iso + 'T00:00:00Z');
    const existe = !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso;
    const hoje = new Date().toISOString().slice(0, 10);
    const ok = existe && Number(m[3]) >= 1900 && iso <= hoje;
    return ok ? { iso: iso, invalida: false } : { iso: null, invalida: true };
  }

  /** aaaa-mm-dd -> dd/mm/aaaa (vazio se não houver data) */
  function dataDeIso(iso) {
    if (!iso) return '';
    const [a, m, d] = String(iso).split('-');
    return d + '/' + m + '/' + a;
  }

  /**
   * Liga a máscara ao campo: formata a cada tecla. `capitalizarAoSair` deixa a capitalização
   * para quando o campo perde o foco (senão atrapalha a digitação).
   */
  function ligar(campo, formatar, opcoes) {
    // 'digitos' (padrão, para CPF, data e telefone): o cursor fica depois do mesmo número de dígitos.
    // 'fim' (para o nome, cujas letras não mudam de posição): o cursor mantém a distância até o fim.
    const modo = (opcoes && opcoes.modo) || 'digitos';
    campo.addEventListener('input', () => {
      const antes = campo.value;
      const cursor = campo.selectionStart ?? antes.length;
      const depois = formatar(antes);
      if (depois === antes) return;
      campo.value = depois;
      let posicao;
      if (modo === 'fim') {
        posicao = depois.length - (antes.length - cursor);
      } else {
        const digitosAntes = antes.slice(0, cursor).replace(/\D/g, '').length;
        posicao = 0;
        let contados = 0;
        while (posicao < depois.length && contados < digitosAntes) {
          if (/\d/.test(depois[posicao])) contados++;
          posicao++;
        }
      }
      posicao = Math.max(0, Math.min(depois.length, posicao));
      try { campo.setSelectionRange(posicao, posicao); } catch (e) { /* campo sem seleção: mantém o fim */ }
    });
    if (opcoes && opcoes.capitalizarAoSair) {
      campo.addEventListener('blur', () => {
        if (campo.value) campo.value = nomeProprio(campo.value);
      });
    }
  }

  window.Mascaras = {
    cpf,
    telefone,
    data,
    nome,
    nomeProprio,
    nomeTemLetra,
    cpfValido,
    dataParaIso,
    dataDeIso,
    soDigitos,
    ligar,
  };
})();
