// Confere a sintaxe do JavaScript do frontend: scripts inline de cada .html e arquivos .js.
// Uso: node scripts/checar-sintaxe.js            (confere todo o public/)
//      node scripts/checar-sintaxe.js a.html b.js (confere só os arquivos informados)
// Não executa nada: só faz o parse. Sai com código 1 se houver erro.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.resolve(__dirname, '..', 'public');

function listar(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const caminho = path.join(dir, e.name);
    if (e.isDirectory()) return listar(caminho);
    return /\.(html|js)$/.test(e.name) ? [caminho] : [];
  });
}

const arquivos = process.argv.length > 2 ? process.argv.slice(2) : listar(RAIZ);
let falhas = 0;
let trechos = 0;

for (const arquivo of arquivos) {
  const texto = fs.readFileSync(arquivo, 'utf8');
  const codigos = arquivo.endsWith('.html')
    ? [...texto.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    : [texto];
  codigos.forEach((codigo, i) => {
    trechos++;
    try {
      new vm.Script(codigo, { filename: arquivo + '#' + i });
    } catch (e) {
      falhas++;
      console.error('ERRO de sintaxe em ' + path.relative(process.cwd(), arquivo) + ' (trecho ' + i + '): ' + e.message);
    }
  });
}

if (falhas) {
  console.error('Frontend: ' + falhas + ' erro(s) de sintaxe.');
  process.exit(1);
}
console.log('Frontend: sintaxe OK em ' + arquivos.length + ' arquivo(s), ' + trechos + ' trecho(s) de script.');
