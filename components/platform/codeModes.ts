// Script / Function modes for the coding editor.
//
// Script: the student writes the whole program (reads stdin, prints stdout).
// Function: the student writes only solve(...). TILA wraps it with a small driver
// that reads the whole input, calls solve(input) and prints what it returns.
//
// The program sent to the judge (and saved as the answer) is always a complete
// program. In Function mode it contains marker comments, so the editor can show
// just the student's part again when the code is loaded later.

export type CodeMode = 'script' | 'function';

const BEGIN = 'TILA function mode: your code';
const END = 'TILA function mode: end';
const IMPORTS = 'TILA function mode: imports';

const comment = (lang: string) => (lang === 'python' ? '#' : '//');

export const FUNCTION_TEMPLATE: Record<string, string> = {
  python: `# Write only the function. TILA reads the input, calls solve(data) and prints what it returns.
def solve(data: str):
    lines = data.splitlines()
    # write your solution here
    return ""
`,
  javascript: `// Write only the function. TILA reads the input, calls solve(input) and prints what it returns.
function solve(input) {
  const lines = input.trim().split('\\n');
  // write your solution here
  return '';
}
`,
  java: `// Write only the method. TILA reads the input, calls solve(input) and prints what it returns.
// java.util.* and java.io.* are already imported.
static String solve(String input) {
    Scanner in = new Scanner(input);
    // write your solution here
    return "";
}
`,
  cpp: `// Write only the function. TILA reads the input, calls solve(input) and prints what it returns.
// <bits/stdc++.h> and "using namespace std" are already included.
string solve(const string &input) {
    istringstream in(input);
    // write your solution here
    return "";
}
`,
  c: `// Write only the function. TILA reads the input and calls solve(input). Print the answer with printf.
// <stdio.h>, <stdlib.h> and <string.h> are already included.
void solve(const char *input) {
    // write your solution here
}
`
};

// Code placed before / after the student's part.
const HEADER: Record<string, string> = {
  python: '',
  javascript: '',
  java: 'import java.util.*;\nimport java.io.*;\n',
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n',
  c: '#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n'
};

const FOOTER: Record<string, string> = {
  python: `import sys as _tila_sys
_tila_out = solve(_tila_sys.stdin.read())
if _tila_out is not None:
    print(" ".join(map(str, _tila_out)) if isinstance(_tila_out, (list, tuple)) else _tila_out)
`,
  javascript: `const __tilaOut = solve(require('fs').readFileSync(0, 'utf8'));
if (__tilaOut !== undefined && __tilaOut !== null) console.log(Array.isArray(__tilaOut) ? __tilaOut.join(' ') : String(__tilaOut));
`,
  java: `    public static void main(String[] args) throws IOException {
        String out = solve(new String(System.in.readAllBytes()));
        if (out != null && !out.isEmpty()) System.out.println(out);
    }
}
`,
  cpp: `int main() {
    string input((istreambuf_iterator<char>(cin)), istreambuf_iterator<char>());
    string out = solve(input);
    if (!out.empty()) cout << out << '\\n';
    return 0;
}
`,
  c: `int main(void) {
    size_t cap = 1 << 16, len = 0;
    char *buf = malloc(cap);
    int ch;
    while ((ch = getchar()) != EOF) {
        if (len + 1 >= cap) { cap *= 2; buf = realloc(buf, cap); }
        buf[len++] = (char)ch;
    }
    buf[len] = 0;
    solve(buf);
    free(buf);
    return 0;
}
`
};

const JAVA_IMPORT = /^\s*import\s+(static\s+)?[\w.]+(\.\*)?\s*;\s*$/;

/** Builds the full program from the student's function code. */
export const composeFunction = (lang: string, user: string): string => {
  const c = comment(lang);
  const body = String(user ?? '').replace(/\s+$/, '');
  if (lang === 'java') {
    const lines = body.split('\n');
    const imports = lines.filter((l) => JAVA_IMPORT.test(l));
    const rest = lines.filter((l) => !JAVA_IMPORT.test(l)).join('\n');
    return `${HEADER.java}${c} ---- ${IMPORTS} ----\n${imports.join('\n')}\n${c} ---- end imports ----\npublic class Main {\n${c} ---- ${BEGIN} ----\n${rest}\n${c} ---- ${END} ----\n${FOOTER.java}`;
  }
  return `${HEADER[lang] || ''}${c} ---- ${BEGIN} ----\n${body}\n${c} ---- ${END} ----\n\n${FOOTER[lang] || ''}`;
};

const lineOf = (lang: string, label: string) => `${comment(lang)} ---- ${label} ----`;

/** The student's part of a Function-mode program, or null for a normal script. */
export const functionPart = (lang: string, program: string): string | null => {
  const text = String(program ?? '').replace(/\r\n/g, '\n');
  const b = text.indexOf(`${lineOf(lang, BEGIN)}\n`);
  const e = text.indexOf(`\n${lineOf(lang, END)}`, b);
  if (b < 0 || e < 0) return null;
  let body = text.slice(b + lineOf(lang, BEGIN).length + 1, e);
  if (lang === 'java') {
    const ib = text.indexOf(`${lineOf(lang, IMPORTS)}\n`);
    const ie = text.indexOf(`\n${comment(lang)} ---- end imports ----`, ib);
    if (ib >= 0 && ie >= 0 && ie < b) {
      const imports = text.slice(ib + lineOf(lang, IMPORTS).length + 1, ie).trim();
      if (imports) body = `${imports}\n${body}`;
    }
  }
  return `${body}\n`;
};

export const modeOf = (lang: string, program: string): CodeMode => (functionPart(lang, program) !== null ? 'function' : 'script');

/** What the driver adds around the student's function (shown on request). */
export const driverPreview = (lang: string) => composeFunction(lang, '    ... your code ...');

/** Fresh code for a language and mode. */
export const templateFor = (lang: string, mode: CodeMode, scriptStarter: string) =>
  mode === 'function' ? composeFunction(lang, FUNCTION_TEMPLATE[lang] || '') : scriptStarter;

const norm = (s: string) => String(s ?? '').replace(/\r\n/g, '\n').replace(/\s+$/g, '').trim();

/** True when the code is more than an untouched template. */
export const isTouched = (lang: string, program: string, scriptStarter: string) => {
  const part = functionPart(lang, program);
  const visible = part ?? program;
  if (!norm(visible)) return false;
  return norm(visible) !== norm(FUNCTION_TEMPLATE[lang] || '') && norm(visible) !== norm(scriptStarter);
};
