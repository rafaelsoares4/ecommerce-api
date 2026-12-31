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
  [
    'comando digitado errado não vira pergunta',
    ['avalia', 'todos'],
    /Comando desconhecido: avalia/,
  ],
  ['palavra única não vira pergunta', ['todos'], /Comando desconhecido/],
  ['nome herdado de objeto não é comando', ['constructor'], /Comando desconhecido/],
  ['decidir exige um veredito conhecido', ['decidir', 'x#1', 'talvez', 'm'], /aceita, recusada/],
  ['decidir exige motivo', ['decidir', 'x#1', 'aceita'], /motivo/],
  ['ver recusa caminho', ['ver', '../../package'], /Execução inválida/],
  ['ver diz que não achou', ['ver', '20000101-000000-abcd'], /Execução não encontrada/],
  ['avaliar recusa caso desconhecido', ['avaliar', 'nada'], /Caso não encontrado/],
  ['avaliar recusa repetição absurda', ['avaliar', 'todos', '--vezes', '99'], /de 1 a 10/],
  ['nota recusa caso desconhecido', ['nota', 'nada', 'x', 'passa', 'm'], /Caso não encontrado/],
];
for (const [name, args, message] of errors) {
  test(name, () => {
    const result = cli(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  });
}

test('o erro sai sem caracteres de controle', () => {
  const result = cli('ver', '\u001b]52;c;x\u0007');
  assert.equal(result.status, 1);
  assert.ok(!result.stderr.includes('\u001b') && !result.stderr.includes('\u0007'));
});

test('sem argumento mostra a ajuda; avaliar sem caso só lista', () => {
  assert.match(cli().stdout, /npm run iris/);
  assert.equal(cli('avaliar').stdout.trim().split('\n').length, 22);
});

test('os comandos do Rev: ajuda, lista, placar e recusas', () => {
  assert.match(rev().stdout, /avaliar/);
  assert.equal(rev('avaliar').stdout.trim().split('\n').length, 13);
  assert.match(rev('placar').stdout, /Modelo: falso · versão do papel: [0-9a-f]{8}/);
  for (const [args, message] of [
    [['todos'], /Comando desconhecido/],
    [['avaliar', 'nada'], /Caso não encontrado/],
  ] as const) {
    const result = rev(...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});
