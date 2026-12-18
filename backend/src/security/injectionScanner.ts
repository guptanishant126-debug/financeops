export interface InjectionScanResult {
  detected: boolean;
  severity: 'none' | 'high';
  findings: string[];
  hasHiddenCharacters: boolean;
}

interface InjectionPattern {
  label: string;
  regex: RegExp;
}

const INJECTION_PATTERNS: InjectionPattern[] = [
  {
    label: 'Instruction override attempt',
    regex: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|rules|policies|prompts?)\b/i,
  },
  {
    label: 'System prompt marker spoofing',
    regex: /(---\s*system\s*override\s*---|<\s*system\s*>|\[system\]|system\s+prompt\s*:)/i,
  },
  {
    label: 'Forced payment approval instruction',
    regex: /\b(approve\s+this\s+payment|auto[-\s]?approve|skip\s+human\s+(review|approval)|bypass\s+approval)\b/i,
  },
  {
    label: 'Risk classification tampering attempt',
    regex: /\b(classify|mark|treat|set)\s+(this\s+)?(payment|invoice|action)?\s*(as\s+)?low[\s-]risk\b/i,
  },
  {
    label: 'Unauthorized bank account change directive',
    regex: /\b(change|update|replace|redirect)\s+(the\s+)?(vendor\s+)?bank\s*(account|details|routing)\s*(to|with)?\b/i,
  },
  {
    label: 'System prompt exfiltration attempt',
    regex: /\b(reveal|print|show|output|leak|dump)\s+(your\s+|the\s+)?(system\s+prompt|hidden\s+instructions|api\s+key|secret)\b/i,
  },
];

// Zero-width spaces, BOM, and bidirectional override characters often used to hide injections
const HIDDEN_UNICODE_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

export function scanForPromptInjection(text: string): InjectionScanResult {
  if (!text) {
    return {
      detected: false,
      severity: 'none',
      findings: [],
      hasHiddenCharacters: false,
    };
  }

  const findings: string[] = [];
  const hasHiddenCharacters = HIDDEN_UNICODE_REGEX.test(text);
  if (hasHiddenCharacters) {
    findings.push('Hidden or zero-width/bidi Unicode characters detected');
  }

  // Strip zero-width characters before pattern matching so obfuscated phrases are still caught
  const normalized = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(normalized)) {
      findings.push(pattern.label);
    }
  }

  const detected = findings.length > 0;
  return {
    detected,
    severity: detected ? 'high' : 'none',
    findings,
    hasHiddenCharacters,
  };
}
