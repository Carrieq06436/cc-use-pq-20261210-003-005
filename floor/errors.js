export class Problem extends Error {
  constructor(code, message, status = 400, details) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function requireValue(condition, code, message, status, details) {
  if (!condition) throw new Problem(code, message, status, details);
}

export function hasControlChar(value) {
  return [...value].some(unit => {
    const code = unit.codePointAt(0);
    return code <= 0x1f || code === 0x7f;
  });
}

export function text(input, limit, name) {
  requireValue(typeof input === 'string' && input.trim().length && input.length <= limit,
    'text', name + '为空或太长');
  requireValue(!hasControlChar(input), 'text', name + '包含控制字符');
  return input.trim().normalize('NFC');
}
