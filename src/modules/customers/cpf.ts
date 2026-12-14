/** CPF: 11 dígitos com os dois dígitos verificadores certos. Recebe só dígitos. */
export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  // Sequências repetidas (000…, 111…) passam na conta, mas não são CPFs válidos.
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const nums = [...digits].map(Number);
  const check = (length: number) => {
    const sum = nums.slice(0, length).reduce((acc, n, i) => acc + n * (length + 1 - i), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === nums[9] && check(10) === nums[10];
}

export const onlyDigits = (value: string) => value.replace(/\D/g, '');
