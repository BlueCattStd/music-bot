// Configuração por servidor, salva em data/config.json (sobrevive a reinícios).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const PASTA = new URL('../data/', import.meta.url);
const ARQUIVO = new URL('config.json', PASTA);

let dados = {};
try { dados = JSON.parse(readFileSync(ARQUIVO, 'utf8')); } catch { /* primeira execução */ }

function salvar() {
  try {
    mkdirSync(PASTA, { recursive: true });
    writeFileSync(ARQUIVO, JSON.stringify(dados, null, 2));
  } catch (e) { console.error('config: não consegui salvar', e.message); }
}

export const canalDeMusica = (guild) => dados[guild]?.canal ?? null;

export function definirCanalDeMusica(guild, canal) {
  dados[guild] = { ...dados[guild], canal };
  salvar();
}
