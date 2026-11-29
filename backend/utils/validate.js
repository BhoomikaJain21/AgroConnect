class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = (msg) => new HttpError(400, msg);

const isId = (v) => typeof v === 'string' && /^[0-9a-fA-F]{24}$/.test(v);

function needId(v, label = 'id') {
  const s = String(v || '').trim();
  if (!isId(s)) throw bad(`Invalid ${label}.`);
  return s;
}

// Reads a trimmed string; throws when required and empty or out of length bounds
function str(v, { label = 'Value', required = false, max = 500, min = 0 } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (required && !s) throw bad(`${label} is required.`);
  if (s && s.length < min) throw bad(`${label} must be at least ${min} characters.`);
  if (s.length > max) throw bad(`${label} must be at most ${max} characters.`);
  return s;
}

function num(v, { label = 'Value', min = -Infinity, max = Infinity, required = true, gt } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} is required.`);
    return undefined;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${label} must be a valid number.`);
  if (n < min) throw bad(`${label} must be at least ${min}.`);
  if (n > max) throw bad(`${label} must be at most ${max}.`);
  if (gt !== undefined && !(n > gt)) throw bad(`${label} must be greater than ${gt}.`);
  return n;
}

function oneOf(v, list, label = 'Value', { required = true } = {}) {
  if ((v === undefined || v === null || v === '') && !required) return undefined;
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (!list.includes(s)) throw bad(`${label} must be one of: ${list.join(', ')}.`);
  return s;
}

function date(v, { label = 'Date', required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} is required.`);
    return null;
  }
  const raw = String(v).trim();
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00.000Z` : raw);
  if (Number.isNaN(d.getTime())) throw bad(`${label} is not a valid date.`);
  return d;
}

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (n) => Math.round(Number(n) * 100) / 100;
// Works for ObjectId, populated document, or plain string
const idOf = (x) => String((x && x._id) || x || '');
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
const strongPassword = (p) => {
  const s = String(p || '');
  return s.length >= 8 && /[A-Za-z]/.test(s) && /[0-9]/.test(s);
};

module.exports = {
  HttpError, bad, isId, needId, str, num, oneOf, date, escapeRegex, round2, idOf, isEmail, strongPassword,
};
