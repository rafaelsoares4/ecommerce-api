/** Um comando simples e o que o separa do anterior (`''` no primeiro). */
export interface Part {
  after: string;
  words: string[];
  /** Posição das palavras que têm aspas: `"A=b"` é nome de comando, e não variável. */
  quoted: Set<number>;
  /** O que cada palavra tem fora de aspas: só aí o shell procura curinga. */
  bare: string[];
}

export class ShellError extends Error {}

const newPart = (after: string): Part => ({ after, words: [], quoted: new Set(), bare: [] });

const SAFE_REDIRECT = /^(?:[12]>&[12]|[12]?>\s*\/dev\/null)(?=[\s;|]|$)/;
/** O `#` abre comentário no começo da palavra e, no meio, pode ser curinga no zsh. */
const WORD = /^[^\s'"\\<>&(){}!;|*?[\]`#]+/;
/** No zsh, o `=` no começo da palavra vira caminho de programa. */
const WORD_START = /^(?!=)[^\s'"\\<>&(){}!;|*?[\]`#]+/;
const SEPARATOR = /^(?:&&|\|\||[;|])/;

/**
 * Divide o comando em partes e em palavras. Só entende um pedaço pequeno do shell, e recusa o resto
 * em vez de adivinhar: qualquer diferença entre o que se lê aqui e o que o shell faz é um furo.
 * Ficam de fora curinga, chaves, barra invertida, comentário, quebra de linha fora de aspas,
 * substituição, segundo plano e escrita em arquivo.
 */
export function parseShell(command: string): Part[] {
  // O bash descarta o caractere nulo, e o texto conferido deixaria de ser o executado.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(command)) {
    throw new ShellError('caractere de controle não é permitido');
  }
  const parts: Part[] = [newPart('')];
  let word: string | null = null;
  let bare = '';
  let rest: string = command.trim();
  const endWord = () => {
    if (word !== null) {
      parts.at(-1)?.words.push(word);
      parts.at(-1)?.bare.push(bare);
    }
    word = null;
    bare = '';
  };

  while (rest) {
    const redirect = word === null ? SAFE_REDIRECT.exec(rest)?.[0] : undefined;
    const separator = SEPARATOR.exec(rest)?.[0];
    const space = /^[ \t]+/.exec(rest)?.[0];
    const quoted = /^'[^']*'|^"(?:[^"\\]|\\["\\])*"/.exec(rest)?.[0];
    const plain: string | undefined = (word === null ? WORD_START : WORD).exec(rest)?.[0];
    if (redirect) {
      rest = rest.slice(redirect.length);
    } else if (separator) {
      endWord();
      parts.push(newPart(separator));
      rest = rest.slice(separator.length);
    } else if (space) {
      endWord();
      rest = rest.slice(space.length);
    } else if (quoted) {
      const text = quoted.slice(1, -1);
      const part = parts.at(-1);
      part?.quoted.add(part.words.length);
      word = (word ?? '') + (quoted[0] === '"' ? expand(text).replace(/\\(["\\])/g, '$1') : text);
      rest = rest.slice(quoted.length);
    } else if (plain) {
      word = (word ?? '') + expand(plain);
      bare += plain;
      rest = rest.slice(plain.length);
    } else {
      throw new ShellError(`${JSON.stringify(rest[0])} não é permitido fora de aspas simples`);
    }
  }
  endWord();
  if (parts.some((part) => part.words.length === 0)) throw new ShellError('comando vazio');
  return parts;
}

/**
 * Só `$HOME`, `$PWD` e `$PATH` passam, e sem trocar: quem confere o valor é a regra do comando.
 * Depois do nome, só `/` ou o fim: no zsh, `$HOME:s,a,b,` e `$HOME[1]` viram outro texto.
 */
function expand(text: string): string {
  if (text.includes('`') || /\$(?!(?:HOME|PWD|PATH)(?:\/|$))/.test(text)) {
    throw new ShellError('variável e substituição de comando não são permitidas');
  }
  return text;
}
