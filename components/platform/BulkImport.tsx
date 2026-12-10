// Bulk question import for lecturers / the super admin.
// Choose a Word, Excel or text file (or paste text) -> check the preview -> Import.
// Images inside a Word file stay exactly where they are; they're uploaded on Import.
import React, { useRef, useState } from 'react';
import { zipSync, strToU8 } from 'fflate';
import { FileUp, FileText, FileSpreadsheet, ChevronDown, ChevronRight, AlertTriangle, XCircle, CheckCircle2, ClipboardPaste, Image as ImageIcon } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { parseImportFile, parseText, ParseResult, ParsedItem, TEXT_TEMPLATE, SHEET_COLUMNS, SHEET_EXAMPLE } from '../../services/questionImport';
import { findDataImages, uploadDataImages, replaceDataImages } from '../../services/media';
import { downloadXlsx } from '../../utils/xlsx';
import { Badge, Btn, Markdown, Modal, Notify, TextArea, cx } from './ui';

const CHUNK = 100;

const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Word template generated from the text template: labels in bold, one paragraph per line.
const wordTemplate = () => {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const intro = [
    'NextGen Scholars question import template. Write one block per question; start each with "Title:" (a line with --- between questions is optional).',
    'Insert pictures exactly where they belong (Insert > Pictures, or paste). Test inputs/outputs must be plain text.',
    ''
  ];
  const para = (line: string) => {
    const m = line.match(/^([A-Za-z][A-Za-z ]*?(?:\s\d+)?(?:\s\([^)]*\))?:)(.*)$/);
    const run = (t: string, bold = false) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    return `<w:p>${m ? run(m[1], true) + (m[2] ? run(m[2]) : '') : line ? run(line) : ''}</w:p>`;
  };
  const body = [...intro.map((l) => `<w:p><w:r><w:rPr><w:i/><w:color w:val="666666"/></w:rPr><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`), ...TEXT_TEMPLATE.split('\n').map(para)].join('');
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`)
  };
  saveBlob(new Blob([zipSync(files) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'nextgen-questions-template.docx');
};

const imageCount = (it: ParsedItem) => {
  const q = it.question;
  return findDataImages([q.statement, q.inputFormat, q.outputFormat, q.constraints, q.editorial, ...q.samples.map((s) => s.explanation)]).length;
};

const Preview: React.FC<{ item: ParsedItem }> = ({ item }) => {
  const q = item.question;
  const block = (label: string, text: string) => text?.trim() ? (
    <div><div className="text-[11px] font-semibold text-zinc-500 mt-3 mb-1">{label}</div><Markdown text={text} /></div>
  ) : null;
  return (
    <div className="px-4 pb-4 pt-1 bg-zinc-950/60 border-t border-zinc-800/60">
      {block('Statement', q.statement)}
      {block('Input format', q.inputFormat)}
      {block('Output format', q.outputFormat)}
      {block('Constraints', q.constraints)}
      {q.samples.map((s, i) => (
        <div key={i} className="mt-3">
          <div className="text-[11px] font-semibold text-zinc-500 mb-1">Sample {i + 1}</div>
          <div className="grid grid-cols-2 gap-2">
            <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-xs font-mono text-zinc-200 whitespace-pre-wrap">{s.input || ' '}</pre>
            <pre className="bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-xs font-mono text-zinc-200 whitespace-pre-wrap">{s.output || ' '}</pre>
          </div>
          {s.explanation && <Markdown text={s.explanation} className="mt-1 !text-xs" />}
        </div>
      ))}
      <div className="mt-3 text-[11px] text-zinc-500">
        {q.tests.filter((t) => t.hidden).length} hidden test(s), {q.tests.filter((t) => !t.hidden).length} visible
        {q.referenceSolution ? ` · reference solution (${q.referenceLanguage})` : ''}
        {q.hints.length ? ` · ${q.hints.length} hint(s)` : ''}
        {q.companyTags.length ? ` · tags: ${q.companyTags.join(', ')}` : ''}
      </div>
    </div>
  );
};

type Outcome = { created: { index: number; id: string; title: string; testCount: number }[]; failed: { index: number; title: string; error: string }[] };

export const BulkImportModal: React.FC<{ notify: Notify; onClose: (createdIds: string[]) => void }> = ({ notify, onClose }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [parsing, setParsing] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  const accept = (r: ParseResult, name: string) => {
    setParsed(r);
    setFileName(name);
    setSelected(new Set(r.items.map((it, i) => (it.errors.length ? -1 : i)).filter((i) => i >= 0)));
    setOpen(null);
  };

  const readFile = async (file: File) => {
    setParsing(true);
    try {
      accept(await parseImportFile(file), file.name);
    } catch (e: any) {
      notify(e?.message || 'Could not read the file', 'error');
    } finally {
      setParsing(false);
    }
  };

  const importNow = async () => {
    if (!parsed) return;
    const chosen = parsed.items.map((it, i) => ({ it, i })).filter(({ i }) => selected.has(i));
    if (!chosen.length) return;
    try {
      // 1. Upload every distinct image once and swap the data: URLs for /api/media URLs.
      const texts = chosen.flatMap(({ it }) => [it.question.statement, it.question.inputFormat, it.question.outputFormat, it.question.constraints, it.question.editorial, ...it.question.samples.map((s) => s.explanation)]);
      const images = findDataImages(texts);
      let map = new Map<string, string>();
      if (images.length) {
        setProgress(`Uploading images 0/${images.length}...`);
        map = await uploadDataImages(images, (d, t) => setProgress(`Uploading images ${d}/${t}...`));
      }
      const fix = (s: string) => replaceDataImages(s, map);
      const payload = chosen.map(({ it }) => {
        const q = it.question;
        return {
          ...q,
          statement: fix(q.statement), inputFormat: fix(q.inputFormat), outputFormat: fix(q.outputFormat),
          constraints: fix(q.constraints), editorial: fix(q.editorial),
          samples: q.samples.map((s) => ({ ...s, explanation: fix(s.explanation) }))
        };
      });
      // 2. Create the drafts (the server accepts 100 per request).
      const result: Outcome = { created: [], failed: [] };
      for (let start = 0; start < payload.length; start += CHUNK) {
        setProgress(`Creating questions ${Math.min(start + CHUNK, payload.length)}/${payload.length}...`);
        let r: Outcome;
        try {
          r = await platformApi.questions.bulk(payload.slice(start, start + CHUNK));
        } catch (e: any) {
          // A 400 still means "nothing in this chunk was valid"; report each item.
          r = { created: [], failed: payload.slice(start, start + CHUNK).map((q, j) => ({ index: j, title: q.title, error: e?.message || 'Failed' })) };
        }
        result.created.push(...r.created.map((c) => ({ ...c, index: c.index + start })));
        result.failed.push(...r.failed.map((f) => ({ ...f, index: f.index + start })));
      }
      setOutcome(result);
      if (result.created.length) notify(`Imported ${result.created.length} question(s) as drafts`, result.failed.length ? 'warning' : 'success');
    } catch (e: any) {
      notify(e?.message || 'Import failed', 'error');
    } finally {
      setProgress('');
    }
  };

  const items = parsed?.items || [];
  const okCount = items.filter((it) => !it.errors.length).length;
  const close = () => onClose(outcome?.created.map((c) => c.id) || []);

  // ---------- Result ----------
  if (outcome) {
    return (
      <Modal title="Import finished" onClose={close} footer={<Btn onClick={close}>Done</Btn>}>
        <div className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 className="w-4 h-4" />{outcome.created.length} question(s) created as drafts</div>
        {outcome.failed.length > 0 && (
          <div className="mt-3">
            <div className="flex items-center gap-2 text-sm text-red-300"><XCircle className="w-4 h-4" />{outcome.failed.length} not imported</div>
            <ul className="mt-1 text-xs text-zinc-400 list-disc pl-5">{outcome.failed.map((f, i) => <li key={i}><span className="text-zinc-200">{f.title || `Question ${f.index + 1}`}</span>: {f.error}</li>)}</ul>
          </div>
        )}
        <p className="text-xs text-zinc-500 mt-4">The new drafts are selected in the list: check them, then use <b>Approve</b> and <b>Publish</b> on the selection.</p>
      </Modal>
    );
  }

  // ---------- Choose a file ----------
  if (!parsed) {
    return (
      <Modal title="Bulk import questions" wide onClose={() => onClose([])}>
        {!pasting ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) readFile(f); }}
            onClick={() => fileRef.current?.click()}
            className={cx('rounded-xl border-2 border-dashed p-10 text-center cursor-pointer transition-colors', dragOver ? 'border-violet-500 bg-violet-500/5' : 'border-zinc-800 hover:border-zinc-600')}>
            <FileUp className="w-8 h-8 mx-auto text-zinc-500" />
            <div className="mt-2 text-sm text-white font-semibold">{parsing ? 'Reading file...' : 'Drop a file here or click to choose'}</div>
            <div className="mt-1 text-xs text-zinc-500">Word (.docx) with pictures, Excel (.xlsx / .csv), or text (.txt / .md)</div>
            <input ref={fileRef} type="file" className="hidden" accept=".docx,.xlsx,.csv,.txt,.md,.markdown"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readFile(f); }} />
          </div>
        ) : (
          <div>
            <TextArea rows={14} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={TEXT_TEMPLATE.split('\n').slice(0, 12).join('\n') + '\n...'} />
            <div className="flex justify-end gap-2 mt-2">
              <Btn variant="ghost" onClick={() => setPasting(false)}>Back</Btn>
              <Btn disabled={!pasted.trim()} onClick={() => accept(parseText(pasted), 'pasted text')}>Read questions</Btn>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-4 text-xs">
          {!pasting && <Btn size="sm" variant="ghost" onClick={() => setPasting(true)}><ClipboardPaste className="w-3.5 h-3.5" />Paste text instead</Btn>}
          <div className="flex-1" />
          <span className="text-zinc-500">Templates:</span>
          <Btn size="sm" variant="outline" onClick={wordTemplate}><FileText className="w-3.5 h-3.5" />Word</Btn>
          <Btn size="sm" variant="outline" onClick={() => downloadXlsx('nextgen-questions-template.xlsx', [SHEET_COLUMNS, SHEET_EXAMPLE], { sheetName: 'Questions' })}><FileSpreadsheet className="w-3.5 h-3.5" />Excel</Btn>
          <Btn size="sm" variant="outline" onClick={() => saveBlob(new Blob([TEXT_TEMPLATE], { type: 'text/plain' }), 'nextgen-questions-template.txt')}><FileText className="w-3.5 h-3.5" />Text</Btn>
        </div>
        <button onClick={() => setShowHelp(!showHelp)} className="mt-3 flex items-center gap-1 text-xs text-zinc-400 hover:text-white">
          {showHelp ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}How to format the file
        </button>
        {showHelp && (
          <div className="mt-2 text-xs text-zinc-400 space-y-1.5 bg-zinc-900/50 border border-zinc-800 rounded-lg p-3">
            <p>Write each part after its label. <b className="text-zinc-200">Title</b> and <b className="text-zinc-200">Statement</b> are required; everything else is optional. A new <b className="text-zinc-200">Title:</b> starts the next question.</p>
            <p className="font-mono text-[11px] text-zinc-300">Title · Topic · Difficulty · Statement · Input Format · Output Format · Constraints · Sample Input 1 · Sample Output 1 · Explanation 1 · Test Input 1 · Test Output 1 · Hints · Editorial · Solution (python) · Tags · Languages</p>
            <p><b className="text-zinc-200">Pictures:</b> in Word, insert or paste them exactly where they belong (statement, formats, constraints, explanations, editorial). They appear in the same place for students.</p>
            <p><b className="text-zinc-200">Test cases</b> are plain text given to the program, so they can't contain pictures. Use "Test Input N / Test Output N" for hidden tests; if there are none, the samples are used.</p>
            <p><b className="text-zinc-200">Excel:</b> one question per row, column names as in the template. Excel cells can't hold inline pictures; add them later in the editor.</p>
          </div>
        )}
      </Modal>
    );
  }

  // ---------- Preview ----------
  return (
    <Modal title={`Import from ${fileName}`} wide onClose={() => onClose([])} footer={<>
      <span className="mr-auto text-xs text-zinc-500">{progress || `${selected.size} of ${items.length} selected`}</span>
      <Btn variant="ghost" disabled={!!progress} onClick={() => { setParsed(null); setOutcome(null); setPasting(false); }}>Choose another file</Btn>
      <Btn loading={!!progress} disabled={!selected.size} onClick={importNow}>Import {selected.size} as drafts</Btn>
    </>}>
      {parsed.notes.map((n, i) => <div key={i} className="mb-2 flex gap-2 text-xs text-amber-300 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />{n}</div>)}
      {items.length > 0 && (
        <>
          <div className="flex items-center gap-3 mb-2 text-xs text-zinc-400">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={selected.size === okCount && okCount > 0}
                onChange={(e) => setSelected(new Set(e.target.checked ? items.map((it, i) => (it.errors.length ? -1 : i)).filter((i) => i >= 0) : []))} />
              Select all
            </label>
            <span>{items.length} found{items.length - okCount ? `, ${items.length - okCount} need fixing in the file` : ''}</span>
          </div>
          <div className="border border-zinc-800 rounded-xl divide-y divide-zinc-800/60 overflow-hidden">
            {items.map((it, i) => {
              const q = it.question;
              const imgs = imageCount(it);
              const bad = it.errors.length > 0;
              return (
                <div key={i} className={bad ? 'bg-red-500/[0.03]' : ''}>
                  <div className="flex items-start gap-3 px-3 py-2.5">
                    <input type="checkbox" className="mt-1" disabled={bad} checked={selected.has(i)}
                      onChange={(e) => { const s = new Set(selected); if (e.target.checked) s.add(i); else s.delete(i); setSelected(s); }} />
                    <button className="flex-1 text-left min-w-0" onClick={() => setOpen(open === i ? null : i)}>
                      <div className="flex flex-wrap items-center gap-2">
                        {open === i ? <ChevronDown className="w-3.5 h-3.5 text-zinc-500" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />}
                        <span className="text-sm text-white font-medium truncate">{q.title || <i className="text-zinc-500">No title</i>}</span>
                        <Badge>{q.difficulty}</Badge>
                        <span className="text-[11px] text-zinc-500">{q.topic}</span>
                        <span className="text-[11px] text-zinc-500">· {q.tests.length} test(s) · {q.samples.length} sample(s)</span>
                        {imgs > 0 && <span className="flex items-center gap-1 text-[11px] text-sky-300"><ImageIcon className="w-3 h-3" />{imgs}</span>}
                      </div>
                      {it.errors.map((e, j) => <div key={j} className="mt-1 text-[11px] text-red-400 flex gap-1"><XCircle className="w-3 h-3 mt-0.5 shrink-0" />{e}</div>)}
                      {it.warnings.map((w, j) => <div key={j} className="mt-1 text-[11px] text-amber-300/90 flex gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{w}</div>)}
                    </button>
                  </div>
                  {open === i && <Preview item={it} />}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Modal>
  );
};
