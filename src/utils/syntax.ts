export interface SyntaxToken {
  text: string;
  kind: 'plain' | 'comment' | 'string' | 'keyword' | 'number' | 'fn' | 'type' | 'tag';
}

export function detectLanguage(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx')) return 'TypeScript React';
  if (lower.endsWith('.ts')) return 'TypeScript';
  if (lower.endsWith('.jsx')) return 'JavaScript React';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'JavaScript';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'HTML';
  if (lower.endsWith('.css')) return 'CSS';
  if (lower.endsWith('.py')) return 'Python';
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'Markdown';
  if (lower.endsWith('.sql')) return 'SQL';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'YAML';
  return 'Plain text';
}

export function getFileIconColor(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx') || lower.endsWith('.ts')) return '#2B5FA8';
  if (lower.endsWith('.jsx') || lower.endsWith('.js')) return '#A8641B';
  if (lower.endsWith('.html')) return '#C2511F';
  if (lower.endsWith('.css')) return '#7A4FA3';
  if (lower.endsWith('.py')) return '#2F7D57';
  if (lower.endsWith('.json')) return '#A8641B';
  if (lower.endsWith('.md')) return '#6B5444';
  return '#7A6455';
}

const JS_KEYWORDS =
  /\b(import|from|export|function|const|let|var|return|type|interface|new|default|await|async|true|false|null|undefined|if|else|for|while|switch|case|break|try|catch|finally|throw|class|extends|implements)\b/;

const PY_KEYWORDS =
  /\b(def|class|import|from|as|return|if|elif|else|for|while|in|not|and|or|True|False|None|try|except|finally|with|async|await|lambda|yield|pass)\b/;

export function tokenizeLine(line: string, language: string): SyntaxToken[] {
  if (!line) return [{ text: ' ', kind: 'plain' }];

  if (language === 'Markdown') {
    if (/^\s*#{1,6}\s/.test(line)) return [{ text: line, kind: 'keyword' }];
    if (/^\s*>\s/.test(line)) return [{ text: line, kind: 'comment' }];
    if (/^\s*```/.test(line)) return [{ text: line, kind: 'type' }];
    return tokenizeInlineMarkdownCode(line);
  }

  if (language === 'Python') {
    return tokenizeWithRegex(
      line,
      /(#.*$)|("""[\s\S]*?"""|'''[\s\S]*?'''|"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*')|\b(def|class|import|from|as|return|if|elif|else|for|while|in|not|and|or|True|False|None|try|except|finally|with|async|await|lambda|yield|pass)\b|(\b\d+(?:\.\d+)?\b)|\b([A-Za-z_][\w]*)(?=\()|\b([A-Z][A-Za-z0-9_]*)\b/g,
      (m) => {
        if (m[1]) return 'comment';
        if (m[2]) return 'string';
        if (m[3] && PY_KEYWORDS.test(m[3])) return 'keyword';
        if (m[4]) return 'number';
        if (m[5]) return 'fn';
        if (m[6]) return 'type';
        return 'plain';
      },
    );
  }

  if (language === 'CSS') {
    return tokenizeWithRegex(
      line,
      /(\/\*.*?\*\/)|("[^"]*"|'[^']*')|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|deg)?\b)|([.#][A-Za-z_-][\w-]*)|(\b[a-z-]+(?=\s*:))/g,
      (m) => {
        if (m[1]) return 'comment';
        if (m[2]) return 'string';
        if (m[3]) return 'number';
        if (m[4]) return 'type';
        if (m[5]) return 'keyword';
        return 'plain';
      },
    );
  }

  if (language === 'JSON') {
    return tokenizeWithRegex(
      line,
      /("[^"\\]*(?:\\.[^"\\]*)*")(?=\s*:)|("[^"\\]*(?:\\.[^"\\]*)*")|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g,
      (m) => {
        if (m[1]) return 'keyword';
        if (m[2]) return 'string';
        if (m[3]) return 'type';
        if (m[4]) return 'number';
        return 'plain';
      },
    );
  }

  if (language === 'HTML') {
    return tokenizeWithRegex(
      line,
      /(<!--[\s\S]*?-->)|("[^"]*"|'[^']*')|(<\/?[A-Za-z][\w-]*|\/?>)|\b([a-zA-Z-]+)(?==)/g,
      (m) => {
        if (m[1]) return 'comment';
        if (m[2]) return 'string';
        if (m[3]) return 'tag';
        if (m[4]) return 'fn';
        return 'plain';
      },
    );
  }

  // Default: JS / TS / TSX / JSX / Plain
  return tokenizeWithRegex(
    line,
    /(\/\/.*$|\/\*.*?\*\/)|("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`)|\b(import|from|export|function|const|let|var|return|type|interface|new|default|await|async|true|false|null|undefined|if|else|for|while|switch|case|break|try|catch|finally|throw|class|extends|implements)\b|(\b\d+(?:\.\d+)?\b)|\b([A-Za-z_$][\w$]*)(?=\()|\b([A-Z][A-Za-z0-9]*)\b|(<\/?[a-z][\w-]*)/g,
    (m) => {
      if (m[1]) return 'comment';
      if (m[2]) return 'string';
      if (m[3] && JS_KEYWORDS.test(m[3])) return 'keyword';
      if (m[4]) return 'number';
      if (m[5]) return 'fn';
      if (m[6]) return 'type';
      if (m[7]) return 'tag';
      return 'plain';
    },
  );
}

function tokenizeInlineMarkdownCode(line: string): SyntaxToken[] {
  return tokenizeWithRegex(line, /(`[^`]+`)|(\*\*[^*]+\*\*)/g, (m) => {
    if (m[1]) return 'string';
    if (m[2]) return 'type';
    return 'plain';
  });
}

function tokenizeWithRegex(
  line: string,
  re: RegExp,
  classify: (m: RegExpExecArray) => SyntaxToken['kind'],
): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(line)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), kind: 'plain' });
    }
    tokens.push({ text: match[0], kind: classify(match) });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: 'plain' });
  }
  return tokens.length > 0 ? tokens : [{ text: ' ', kind: 'plain' }];
}

export function computeLineDiffStats(
  original: string,
  proposed: string,
): { additions: number; deletions: number } {
  const a = original.split('\n');
  const b = proposed.split('\n');
  const aCounts = new Map<string, number>();
  for (const line of a) aCounts.set(line, (aCounts.get(line) ?? 0) + 1);
  let shared = 0;
  for (const line of b) {
    const count = aCounts.get(line) ?? 0;
    if (count > 0) {
      shared += 1;
      aCounts.set(line, count - 1);
    }
  }
  return {
    additions: Math.max(0, b.length - shared),
    deletions: Math.max(0, a.length - shared),
  };
}
