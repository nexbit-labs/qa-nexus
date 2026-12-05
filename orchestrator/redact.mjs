// Mask secrets before any evidence text is written. Strings are scanned; objects are walked, and values under
// sensitive keys (password, token, cookie, secret, authorization, apiKey...) are masked whole.
const M = '[REDACTED]';
const SENSITIVE_KEY = /pass(word|wd)?|secret|token|cookie|authori[sz]ation|api[-_]?key|private[-_]?key|session|credential/i;
const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, M],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, M], // JWT
  [/\b(Bearer|Basic)\s+[\w\-.~+/=]{8,}/gi, `$1 ${M}`],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, M], // AWS key id
  [/\b(sk|pk|rk)_(live|test)_[\w]{10,}/g, M], // Stripe-style
  [/\bsk-[\w-]{20,}/g, M], // OpenAI/Anthropic-style
  [/\b(ghp|gho|ghu|ghs|github_pat)_[\w]{20,}/g, M],
  [/\bxox[abposr]-[\w-]{10,}/g, M], // Slack
  [/\bAIza[\w-]{35}\b/g, M], // Google API key
  [/\b(rzp_(live|test)_)[\w]{8,}/g, `$1${M}`],
  [/((?:set-)?cookie:\s*)[^\r\n]+/gi, `$1${M}`],
  [/(["']?(?:password|passwd|pwd|secret|token|api[-_]?key|access[-_]?key|client[-_]?secret)["']?\s*[:=]\s*)(["']?)[^\s"'&,;}]+\2/gi, `$1$2${M}$2`],
  [/([?&](?:token|key|api_key|apikey|access_token|password|secret|sig|signature)=)[^&\s"']+/gi, `$1${M}`],
  [/(\/\/[^/\s:@]+:)[^@\s/]+@/g, `$1${M}@`], // user:pass@host
  [/[\w.+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, '[EMAIL]'],   // the TLD has letters: pkg@1.2.3 stays
];

export function redact(value, key = '') {
  if (typeof value === 'string') {
    if (SENSITIVE_KEY.test(key) && value) return M;
    return PATTERNS.reduce((s, [re, rep]) => s.replace(re, rep), value);
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  }
  return value;
}
