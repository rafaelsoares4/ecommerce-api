/**
 * Guard-rails de conteúdo: o que não pode ir para o provedor do modelo. É filtro por formato, então
 * reduz acidente e não segura quem quer burlar. Quem limita o estrago é a lista de ferramentas.
 *
 * O trace chega aqui já como JSON: a quebra de linha é `\n`, e o `n` cola no texto seguinte. Por
 * isso o começo aceita também o que vem depois de um escape, e não só a fronteira de palavra.
 */
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?:\b|(?<=\\[nrt]))(?:sk|pk|rk)[-_](?:[a-z0-9]+[-_])*[A-Za-z0-9]{20,}/g,
  /(?:\b|(?<=\\[nrt]))gh[pousr]_[A-Za-z0-9]{30,}|(?:\b|(?<=\\[nrt]))github_pat_\w{30,}/g,
  /(?:\b|(?<=\\[nrt]))A(?:KIA|SIA)[A-Z0-9]{16}\b/g,
  /(?:\b|(?<=\\[nrt]))xox[abprs]-[\w-]{10,}/g,
  /(?:\b|(?<=\\[nrt]))eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/g,
  // Senha dentro de um endereço de banco ou fila. Os limites evitam tempo ao quadrado.
  /(?:\b|(?<=\\[nrt]))(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:@/]{0,300}:[^\s@"]{1,300}@/g,
  // Linha de .env colada. O nome é conferido antes, sem consumir: senão o tempo cresce ao quadrado.
  /(?:\b|(?<=\\[nrt]))(?=[A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN|API_KEY))[A-Z0-9_]+=(?:\\*["'])?(?![$<{]|\[segredo )(?:[^\s"'\\]|\\+(?![nrt"'\\])){8,}/g,
  // YAML, JSON, espaço em volta do `=` ou nome em minúsculas. Isso também é cara de código, então só
  // conta valor longo e com algum número; sem aspas, também não pode ser uma chamada de função.
  /(?:\b|(?<=\\[nrt]))(?=\w*(?:secret|password|token|api_?key))\w+(?:\\*["'])?[ \t]*[:=][ \t]*(?:\\*["'](?![$<{])(?=[^\s"'\\]{0,200}\d)[^\s"'\\]{16,}|(?![$<{])(?=[^\s"'\\(),;]{0,200}\d)[^\s"'\\(),;]{16,}(?![^\s"'\\),;]))/gi,
];

export const REMOVED = '[segredo removido]';
export const MAX_REQUEST = 8_000;

export const redact = (text: string) =>
  SECRETS.reduce((current, pattern) => current.replace(pattern, REMOVED), text);

/** O resultado de uma ferramenta muda de formato conforme a ferramenta: troca só os textos. */
export function redactDeep(value: unknown): unknown {
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactDeep(item)]));
}

/** Para antes de gastar uma chamada e antes de o dado sair da máquina. Não repete o valor. */
export function assertSafeToSend(request: string, prompt = request): void {
  if (request.length > MAX_REQUEST) {
    throw new Error(`Pedido com ${request.length} caracteres; o máximo é ${MAX_REQUEST}`);
  }
  if (redact(prompt) !== prompt)
    throw new Error('Não enviado: o pedido parece ter uma senha ou chave');
  if (digits(prompt, /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g).some(isCpf)) {
    throw new Error('Não enviado: o pedido parece ter um CPF');
  }
  // O número de uma execução tem 14 dígitos e às vezes fecha a conta do cartão.
  const noRunIds = prompt.replace(/\b\d{8}-\d{6}-[0-9a-f]{4}\b/g, '');
  if (digits(noRunIds, /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g).some(isCard)) {
    throw new Error('Não enviado: o pedido parece ter um número de cartão');
  }
}

const digits = (text: string, pattern: RegExp): number[][] =>
  (text.match(pattern) ?? []).map((found) => found.replace(/\D/g, '').split('').map(Number));

/** Os dígitos verificadores evitam barrar qualquer número de 11 algarismos. */
function isCpf(cpf: number[]): boolean {
  if (new Set(cpf).size === 1) return false;
  return [9, 10].every((size) => {
    const sum = cpf.slice(0, size).reduce((total, digit, i) => total + digit * (size + 1 - i), 0);
    return ((sum * 10) % 11) % 10 === cpf[size];
  });
}

/** Conta de Luhn, a mesma que os cartões usam. */
function isCard(card: number[]): boolean {
  const sum = card.toReversed().reduce((total, digit, i) => {
    const value = i % 2 ? digit * 2 : digit;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0 && new Set(card).size > 1;
}
