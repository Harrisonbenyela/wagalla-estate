// Tiny input-validation helpers. They throw ValidationError (-> HTTP 400).
class ValidationError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

function text(v, name, { min = 1, max = 200, required = true } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (!s) { if (required) throw new ValidationError(`${name} is required.`); return null; }
  if (s.length < min) throw new ValidationError(`${name} is too short.`);
  if (s.length > max) throw new ValidationError(`${name} is too long (max ${max} characters).`);
  return s;
}

function int(v, name, { min = 0, max = 1e12, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ValidationError(`${name} is required.`);
    return null;
  }
  const n = Number(String(v).replace(/[\s,]/g, ''));
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new ValidationError(`${name} must be a whole number.`);
  if (n < min || n > max) throw new ValidationError(`${name} must be between ${min} and ${max}.`);
  return n;
}

function num(v, name, { min = 0, max = 1e12, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ValidationError(`${name} is required.`);
    return null;
  }
  const n = Number(String(v).replace(/[\s,]/g, ''));
  if (!Number.isFinite(n)) throw new ValidationError(`${name} must be a number.`);
  if (n < min || n > max) throw new ValidationError(`${name} must be between ${min} and ${max}.`);
  return n;
}

function oneOf(v, name, allowed, { required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ValidationError(`${name} is required.`);
    return null;
  }
  if (!allowed.includes(v)) throw new ValidationError(`${name} must be one of: ${allowed.join(', ')}.`);
  return v;
}

const email = (v, name = 'Email') => {
  const s = text(v, name, { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new ValidationError(`${name} is not a valid email address.`);
  return s;
};

const uuid = (v, name = 'id') => {
  if (typeof v !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))
    throw new ValidationError(`${name} is not valid.`);
  return v.toLowerCase();
};

const bool = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'on';

// 'Bastos, Mvan' -> ['bastos','mvan']
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

module.exports = { ValidationError, text, int, num, oneOf, email, uuid, bool, list };
