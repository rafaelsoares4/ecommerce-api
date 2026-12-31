import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { AGENTS_DIR } from '../src/core/paths.ts';

/** Só caminhos que param antes de chamar o modelo ou gravar arquivo. */
const cli = (...args: string[]) => run('src/cli.ts', args);
const rev = (...args: string[]) => run('src/rev/cli.ts', args);

function run(entry: string, args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [join(AGENTS_DIR, entry), ...args],
    {
      encoding: 'utf8',
      // Se uma recusa quebrar, a chamada morre numa porta fechada em vez de gastar o plano.
      env: {
        ...process.env,
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
        ANTHROPIC_AUTH_TOKEN: 'falso',
        IRIS_MODEL: 'falso',
        IRIS_ENV_FILE: '/dev/null',
      },
      timeout: 20_000,
    },
  );
  return { status, stdout, stderr };
}

const errors: [string, string[], RegExp][] = [
  ['comando digitado errado não vira pergunta', ['avalia', 'all'], /Comando desconhecido: avalia/],
  ['palavra única não vira pergunta', ['all'], /Comando desconhecido/],
  ['nome herdado de objeto não é comando', ['constructor'], /Comando desconhecido/],
  ['decide exige um veredito conhecido', ['decide', 'x#1', 'talvez', 'm'], /accepted, rejected/],
  ['decide exige motivo', ['decide', 'x#1', 'accepted'], /motivo/],
  ['show recusa caminho', ['show', '../../package'], /Execução inválida/],
  ['show diz que não achou', ['show', '20000101-000000-abcd'], /Execução não encontrada/],
  ['eval recusa caso desconhecido', ['eval', 'nada'], /Caso não encontrado/],
  ['eval recusa repetição absurda', ['eval', 'all', '--times', '99'], /de 1 a 10/],
  ['grade recusa caso desconhecido', ['grade', 'nada', 'x', 'pass', 'm'], /Caso não encontrado/],
];
for (const [name, args, message] of errors) {
  test(name, () => {
    const result = cli(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  });
}

test('o erro sai sem caracteres de controle', () => {
  const result = cli('show', '\u001b]52;c;x\u0007');
  assert.equal(result.status, 1);
  assert.ok(!result.stderr.includes('\u001b') && !result.stderr.includes('\u0007'));
});

test('sem argumento mostra a ajuda; eval sem caso só lista', () => {
  assert.match(cli().stdout, /npm run iris/);
  assert.equal(cli('eval').stdout.trim().split('\n').length, 22);
});

test('os comandos do Rev: ajuda, lista, placar e recusas', () => {
  assert.match(rev().stdout, /eval/);
  assert.equal(rev('eval').stdout.trim().split('\n').length, 19);
  assert.match(rev('scoreboard').stdout, /Modelo: falso · versão do papel: [0-9a-f]{8}/);
  for (const [args, message] of [
    [['all'], /Comando desconhecido/],
    [['eval', 'nada'], /Caso não encontrado/],
  ] as const) {
    const result = rev(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});
