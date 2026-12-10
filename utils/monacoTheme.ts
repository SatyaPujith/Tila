// Shared Monaco editor themes. The stock "vs" light theme paints keywords
// blue, which clashes with the app's monochrome light palette, so light mode
// uses a custom theme: dark ink for code, green strings, amber numbers, gray
// comments. Dark mode keeps the stock vs-dark theme untouched.
export const MONACO_LIGHT_THEME = 'tila-light';

let defined = false;

// Pass to the Editor's beforeMount prop. defineTheme must run before the
// editor mounts; the flag makes repeated calls (two editors) cheap.
export function monacoBeforeMount(monaco: any) {
  if (defined) return;
  defined = true;
  monaco.editor.defineTheme(MONACO_LIGHT_THEME, {
    base: 'vs',
    inherit: true,
    rules: [
      { token: '', foreground: '27272a' },
      { token: 'keyword', foreground: '09090b', fontStyle: 'bold' },
      { token: 'storage', foreground: '09090b', fontStyle: 'bold' },
      { token: 'string', foreground: '15803d' },
      { token: 'string.escape', foreground: '15803d' },
      { token: 'number', foreground: 'b45309' },
      { token: 'number.hex', foreground: 'b45309' },
      { token: 'comment', foreground: 'a1a1aa', fontStyle: 'italic' },
      { token: 'type', foreground: '18181b' },
      { token: 'class', foreground: '18181b' },
      { token: 'identifier', foreground: '27272a' },
      { token: 'delimiter', foreground: '71717a' },
      { token: 'operator', foreground: '52525b' },
      { token: 'regexp', foreground: 'b91c1c' },
      { token: 'annotation', foreground: '71717a' },
      { token: 'tag', foreground: '18181b' },
      { token: 'attribute.name', foreground: '52525b' },
      { token: 'attribute.value', foreground: '15803d' },
      { token: 'metatag', foreground: '52525b' }
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#27272a',
      'editor.lineHighlightBackground': '#f4f4f5',
      'editorLineNumber.foreground': '#a1a1aa',
      'editorLineNumber.activeForeground': '#52525b',
      'editorCursor.foreground': '#18181b',
      'editor.selectionBackground': '#d4d4d880',
      'editor.inactiveSelectionBackground': '#e4e4e780',
      'editorIndentGuide.background1': '#e4e4e7',
      'editorIndentGuide.activeBackground1': '#d4d4d8',
      'editorBracketMatch.background': '#e4e4e7',
      'editorBracketMatch.border': '#a1a1aa'
    }
  });
}
