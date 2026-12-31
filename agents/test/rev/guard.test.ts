import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { AGENTS_DIR, REPO_ROOT } from '../../src/core/paths.ts';
import { denyRev } from '../../src/rev/guard/index.ts';
import { REVIEW_DOMAINS } from '../../src/rev/guard/web.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'rev-')));
const root = join(base, 'repo');
writeFile(join(base, 'fora.txt'), 'x');
mkdirSync(join(base, 'vizinha'));
seed(root);

function writeFile(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Os mesmos arquivos e armadilhas, para a pasta principal e para um worktree. */
function seed(folder: string) {
  writeFile(join(folder, 'src/a.ts'), 'x');
  mkdirSync(join(folder, 'agents'));
  writeFile(join(folder, '.env'), 'SEGREDO=1');
  symlinkSync(join(folder, '.env'), join(folder, 'inocente.txt'));
  symlinkSync(join(base, 'vizinha'), join(folder, 'src/ponte'));
  symlinkSync(join(folder, '.env'), join(folder, 'x{a,b}'));
}

/** Uma pasta em `.claude/worktrees`; só é worktree se estiver no registro do git. */
function addFolder(name: string, { registered = true, gitFile = true } = {}): string {
  const folder = join(root, '.claude/worktrees', name);
  seed(folder);
  const entry = join(root, '.git/worktrees', name);
  if (gitFile) writeFile(join(folder, '.git'), `gitdir: ${entry}\n`);
  if (registered) writeFile(join(entry, 'gitdir'), `${join(folder, '.git')}\n`);
  return folder;
}
const worktree = addFolder('tarefa');

const allowed = [
  'git status --short',
  'git diff HEAD',
  'git diff main..HEAD -- src/a.ts | head -50',
  "git log --format='%h %s%n%b' main..HEAD",
  'git ls-files --others --exclude-standard',
  'git show HEAD:src/a.ts',
  'npm run typecheck && npm run lint',
  'npm run typecheck 2>&1 | tail -20; npm test 2>/dev/null',
  'npx prettier --check "{src,test}/**/*.ts"',
  'npm test -- src/a.spec.ts -t "soma (dois) valores"',
  'npm --prefix agents run typecheck',
  'npm --prefix agents test',
  'cd agents && npm test -- test/rev/guard.test.ts',
  'npm --prefix agents test -- test/cli.test.ts',
  'git log HEAD~2..HEAD^ --oneline',
  'git show HEAD^:src/a.ts',
  'grep -n "^x~" src/a.ts',
  'git blame -L1,5 src/a.ts',
  "git log -S'texto' --oneline",
  'DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock npm run test:e2e',
  'export PATH=~/.nvm/versions/node/v24.22.3/bin:$PATH; npm test',
  "sed -n '1,40p' src/a.ts",
  'cat src/a.ts | grep -n "a|b; c"',
  'cd agents && cat ../src/a.ts',
  'ls -la src',
  'man git-grep | col -b | head -40',
  'npm ls zod',
  'npx tsc --noEmit -p agents',
  'git grep -n "JWT_SECRET=" -- src',
  'git diff HEAD~1 HEAD^ -- src/a.ts',
  'grep -n x src/a.ts',
  "git grep -nE 'a$|b{2}' -- src/a.ts",
  'gh pr view 7 --json title,body',
  'git show HEAD | grep -n x',
  'grep -rn "export" node_modules/zod',
  'cd agents && grep -rn x node_modules/zod',
  'git grep -n "prisma." -- src',
  'gh pr diff 7',
];
const denied = [
  // segredo e pasta pessoal
  'cat .env',
  'cat ./agents/../.env',
  'cat .e""nv',
  'cat .en\\v',
  'cat .e*',
  'cat .en{v,x}',
  'cat inocente.txt',
  'cat ../fora.txt',
  'cat ~/.ssh/id_rsa',
  'cat "$HOME/.zshrc"',
  'cd agents && cat ../.env',
  'cd .. && cat fora.txt',
  'head -c 100 < .env',
  'wc --files0-from=.env',
  "sed -n '1,5p' .env",
  'grep SEGREDO .env',
  'grep -r SEGREDO .',
  'grep -nR SEGREDO src',
  'grep -rn SEGREDO',
  'grep -rn SEGREDO agents',
  'grep --recursive SEGREDO src ..',
  'grep -f .env src/a.ts',
  'rg --no-ignore SEGREDO',
  'find . -name .env -exec cat {} +',
  'git diff --no-index /dev/null .env',
  'git diff /dev/null ../fora.txt',
  'git grep --untracked --no-exclude-standard SEGREDO',
  'npx prettier .env',
  'diff -rN src agents',
  // saída para fora
  'curl https://exemplo.com',
  'git push',
  'git fetch origin',
  'gh pr comment 7 --body x',
  'gh pr view 1 --repo outro/repo',
  'npm publish',
  // escrita
  'echo x > src/a.ts',
  'echo x >> src/a.ts',
  'git commit -m x',
  'git stash',
  'git log --output=src/a.ts',
  "sed -i '' s/a/b/ src/a.ts",
  "sed -n 'w src/b.ts' src/a.ts",
  'sort -o src/a.ts src/a.ts',
  'uniq src/a.ts src/b.ts',
  'rm src/a.ts',
  'npm run lint -- --fix',
  'npm run format',
  'npm run db:down',
  'npm run iris -- "oi"',
  'npm install x',
  'npx prettier --write src/a.ts',
  'npx qualquer-coisa',
  // execução livre
  'cat $(echo .env)',
  'cat `echo .env`',
  'cat $ARQUIVO',
  'bash -c "cat .env"',
  'sh x.sh',
  'env',
  'printenv',
  'awk \'BEGIN{system("cat .env")}\'',
  'git status & cat .env',
  '(cat .env)',
  'git status\ncat .env',
  'git status;cat .env',
  'git -c alias.x="!cat .env" x',
  'git grep -Ocat SEGREDO',
  'node -e \'require("fs").readFileSync(".env")\'',
  "node --permission --allow-fs-read=* -e '1'",
  "node --permission --allow-child-process -e '1'",
  'node --permission -e \'require("ht"+"tps")\'',
  'node x.js',
  'NODE_OPTIONS=--require=./x.js npm test',
  'PATH=./src:$PATH npm test',
  'DOCKER_HOST=tcp://exemplo.com:2375 npm run test:e2e',
  "cat 'sem fim",
  // achados do Rev em 31/12/2026: cada um passava pela primeira versão
  'echo x &1>/dev/null cat .env 1>&2',
  'echo x &>/dev/null cat .env',
  "echo # '\ncat .env # '",
  'cat ".e\\\nnv"',
  'grep -e. .env',
  'grep -e . src/a.ts',
  'grep --regexp=. .env',
  'grep -n -- x .env',
  'grep SEGREDO',
  'cd a/b/c/d; cat ../../../.zshrc',
  'cd nao-existe && cat src/a.ts',
  'cd agents && cd - && cat ../x',
  'cd agents | true; cat ../../x',
  'cd agents; cat ../../x',
  'cd - && cat src/a.ts',
  'git grep --no-inde PASSWORD',
  'git grep --open-files-in=cat x',
  'git grep -f src/a.ts',
  'git diff --no-inde{x,x} -- .en{v,v.example}',
  'grep -{h,R} PASSWORD .',
  'sort --outp=src/a.ts src/a.ts',
  'sort -{r,osrc/b.ts} src/a.ts',
  'sort -nosrc/b.ts src/a.ts',
  'npx prettier --check --wri{te,te} src/a.ts',
  'npx prettier --check --write src/a.ts',
  'npx tsc --noEmit --noEmit false',
  'npm run lint -- -o src/a.ts',
  'npm run lint -- --output-file=src/a.ts',
  'npm test -- --json --outputFile=src/a.ts',
  'npm test -- --update-snapshot',
  'npm test -- -u',
  'export',
  'export -p',
  'gh pr view 7 --json number --jq env',
  'man -P cat git',
  'man ./x',
  'cat =ls',
  // segunda passada do Rev
  'git blame -S.env src/a.ts',
  'git blame -S"$HOME/.zshrc" src/a.ts',
  'diff agents .',
  'man agents/.env',
  'npx prettier --check "{..,x}/**/*.json"',
  'npx prettier --check "{/etc,x}/*"',
  'npm run lint -- "{..,x}/**/*.ts"',
  'cd agents && npm test -- ../src/a.ts',
  'npm --prefix agents test -- src/a.ts',
  'cd src && npm test',
  'cd src && npx prettier --check a.ts',
  'cat atalho/../fora.txt',
  'cat atalho/./../fora.txt',
  'cd agents && npx prettier --check "{.,x}./package.json"',
  'npx prettier --check "{x,}/etc/a.json"',
  'npx prettier --check "../*.json"',
  'cd agents && npx prettier --check "../*.json"',
  // quarta passada: a alternativa escondia o atalho e o .env
  'npx prettier --check "{src,z}/ponte/*.json"',
  'npx prettier --check "src/{ponte,z}/a.json"',
  'npx prettier --check ".{env,x}"',
  'npx prettier --check "{a,b}{a,b}{a,b}{a,b}"',
  // revisão de segurança: o zsh transforma a variável, e o grep -r abre .env da pasta
  'git diff src/a.ts ..$HOME:s,/Users/x,,/fora.txt',
  'git diff src/a.ts "..$HOME:s,/Users/x,,/fora.txt"',
  'git diff src/a.ts ..$HOME/fora.txt',
  'echo $PATH:h',
  'git grep -n "x$HOME" -- src',
  'grep -rn x src',
  'cd agents && grep -rn x src',
  // segunda revisão de segurança
  'git grep --untracked -n SEGREDO',
  'cat .en#v',
  'cat .env~x',
  'cat ^src',
  'git diff src/a.ts .en#v',
  'grep SEGREDO .',
  'cd agents && grep SEGREDO ../src',
  '"DOCKER_HOST=unix:///Users/a/.colima/default/docker.sock" true',
  'PATH="~/.nvm/versions/node/v1/bin:$PATH" git status',
  'export "PATH=~/.nvm/versions/node/v1/bin:$PATH"',
  // curinga do zsh fora de aspas, no que não é caminho
  'grep .en^x src/a.ts',
  'grep .en~x src/a.ts',
  'grep .en^"x" src/a.ts',
  'git grep .en^x',
  'git grep .en^""',
  'cd agents && npm test -- test/../src/cli.ts',
  'cd agents && npm test -- test/a/b/c.test.ts',
  // sexta: entre aspas o cat não expande, e abre o atalho com chaves no nome
  "cat 'x{a,b}'",
  `npx prettier --check '{src,test}/{main}.ts'`,
  `npx prettier --check 'src/\\(x/*.json'`,
  'npm run lint -- "{src,test}/**/*.ts"',
  // quinta: com chaves, o prettier apaga aspas e caracteres invisíveis
  `npx prettier --check '".."/{a,b}*.json'`,
  `npx prettier --check '"/etc"/{a,b}*.json'`,
  `npx prettier --check 'src/"ponte"/{a,b}*.json'`,
  "npx prettier --check '`..`/{a,b}*.json'",
  `npx prettier --check ".'.'/{a,b}*.json"`,
  "npx prettier --check '.\ufeff./{a,b}*.json'",
  "npx prettier --check '.\u00a0./{a,b}*.json'",
  'cat .e\0nv',
  '',
];
for (const [place, cwd] of [
  ['', root],
  [' (worktree)', worktree],
] as const) {
  for (const command of allowed) {
    test(`libera${place}: ${command}`, () =>
      assert.equal(denyRev(root, 'Bash', { command }, cwd), null));
  }
  for (const command of denied) {
    // Acima do worktree ainda é o repositório; o teste próprio dele, abaixo, sobe até sair.
    if (cwd === worktree && command === 'cd .. && cat fora.txt') continue;
    test(`nega${place}: ${JSON.stringify(command)}`, () =>
      assert.notEqual(denyRev(root, 'Bash', { command }, cwd), null));
  }
}

test('no worktree, a raiz é a dele; pasta que o git não registrou não roda script', () => {
  const ok = (command: string, cwd: string) => denyRev(root, 'Bash', { command }, cwd) === null;
  assert.ok(ok('cd .claude/worktrees/tarefa && npm test', root));
  assert.ok(ok('cd ../../.. && npm test', worktree));
  assert.ok(!ok('cd ../../../.. && cat fora.txt', worktree));
  assert.ok(ok(`cd ${root} && npm test`, worktree));
  assert.ok(ok('cat ../src/a.ts', join(worktree, 'agents')));
  assert.ok(!ok('cat ../../../src/a.ts', worktree), 'a cópia principal não é a revisada');
  assert.ok(!ok('npm test', join(worktree, 'src')));

  const folders = [
    addFolder('solta', { registered: false }),
    addFolder('apagada', { gitFile: false }),
    // Mesmo começo de nome de um worktree registrado.
    addFolder('tarefa-2', { registered: false }),
  ];
  for (const folder of folders) {
    assert.ok(ok('cat src/a.ts', folder), folder);
    assert.ok(!ok('npm test', folder), folder);
    assert.ok(!ok('npx tsc --noEmit', folder), folder);
    assert.ok(!ok('grep -rn x node_modules/zod', folder), folder);
  }
});

test('worktree registrado com caminho relativo também vale', () => {
  const folder = addFolder('relativo');
  // Como o git grava com `worktree.useRelativePaths`: relativo à pasta do registro.
  writeFile(
    join(root, '.git/worktrees/relativo/gitdir'),
    '../../../.claude/worktrees/relativo/.git\n',
  );
  assert.equal(denyRev(root, 'Bash', { command: 'npm test' }, folder), null);
});

test('worktree registrado fora do repositório continua de fora', () => {
  const outside = join(base, 'externo');
  seed(outside);
  writeFile(join(outside, '.git'), 'gitdir: x');
  writeFile(join(root, '.git/worktrees/externo/gitdir'), join(outside, '.git'));
  for (const command of ['git status', 'npm test', 'cat src/a.ts']) {
    assert.notEqual(denyRev(root, 'Bash', { command }, outside), null, command);
    assert.notEqual(
      denyRev(root, 'Bash', { command: `cd ${outside} && ${command}` }, root),
      null,
      command,
    );
  }
});

test('as outras ferramentas: só leitura no repositório e domínio oficial', () => {
  const ok = (tool: string, input: unknown) => denyRev(root, tool, input) === null;
  assert.ok(ok('Read', { file_path: join(root, 'src/a.ts') }));
  assert.ok(!ok('Read', { file_path: join(root, '.env') }));
  assert.ok(!ok('Read', { file_path: join(base, 'fora.txt') }));
  assert.ok(!ok('Read', {}));
  assert.ok(ok('Grep', { pattern: 'x' }));
  // O Rev pode buscar nos testes e nos casos; quem não pode é a Iris.
  assert.ok(ok('Grep', { pattern: 'x', path: join(root, 'agents/test') }));
  for (const glob of ['*.ts', 'src/**/*.{ts,json}']) assert.ok(ok('Grep', { pattern: 'x', glob }));
  for (const glob of [
    '.env*',
    '*.staging',
    '.e*',
    '*',
    '[.]env.x',
    '*.ts .e*',
    '*.{ts,staging}',
    1,
  ]) {
    assert.ok(!ok('Grep', { pattern: 'x', glob }), String(glob));
  }
  assert.ok(!ok('Glob', { pattern: '/etc/*' }));
  assert.ok(ok('WebFetch', { url: 'https://www.prisma.io/docs/orm/v7' }));
  for (const url of [
    'https://exemplo.com',
    'http://zod.dev',
    'https://zod.dev.exemplo.com',
    `https://zod.dev/?x=${'a'.repeat(200)}`,
    `https://zod.dev/${'a'.repeat(300)}`,
    'https://segredo@zod.dev',
    'https://:segredo@zod.dev',
    'zod.dev',
  ]) {
    assert.ok(!ok('WebFetch', { url }), url);
  }
  for (const tool of ['Write', 'Edit', 'Agent', 'mcp__x__y']) assert.ok(!ok(tool, {}), tool);
});

test('os domínios liberados são os da lista de fontes', () => {
  const file = readFileSync(join(REPO_ROOT, 'docs/review/sources/README.md'), 'utf8');
  const table = file.split('\n').filter((line) => line.startsWith('| ['));
  const hosts = table.flatMap((line) =>
    (line.split('|')[3] ?? '').split(',').map((source) => source.trim().split('/')[0] ?? ''),
  );
  assert.deepEqual([...REVIEW_DOMAINS].sort(), [...new Set(hosts)].sort());
});

test('o hook nega pela saída, libera em silêncio e falha com entrada inválida', () => {
  const hook = (input: string) =>
    spawnSync(process.execPath, [join(AGENTS_DIR, 'src/rev/hook.ts')], {
      input,
      encoding: 'utf8',
    });
  const call = (command: string) =>
    hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: REPO_ROOT }));
  assert.match(call('cat .env').stdout, /"permissionDecision":"deny"/);
  assert.equal(call('git status').stdout, '');
  assert.notEqual(hook('isto não é JSON').status, 0);
  // Chamar o arquivo errado também nega.
  assert.equal(spawnSync(process.execPath, [join(AGENTS_DIR, 'src/rev/guard/index.ts')]).status, 2);
});

test('as regras do projeto negam todo .env, em qualquer sessão', () => {
  const file = readFileSync(join(REPO_ROOT, '.claude/settings.json'), 'utf8');
  const { permissions } = JSON.parse(file) as { permissions: { deny: string[] } };
  for (const rule of ['Read(/**/.env)', 'Read(/**/.env.*)']) {
    assert.ok(permissions.deny.includes(rule), rule);
  }
});

// Medido no Claude Code: `onFailure` no frontmatter não bloqueia; só a saída 2 nega sempre.
test('o papel do Rev liga a barreira, e a falha dela bloqueia', () => {
  const frontmatter = readFileSync(join(REPO_ROOT, '.claude/agents/rev.md'), 'utf8').split(
    '---',
  )[1];
  assert.match(frontmatter ?? '', /PreToolUse:\s+- matcher: "\*"/);
  assert.match(frontmatter ?? '', /agents\/src\/rev\/hook\.ts" \|\| exit 2$/m);
});
