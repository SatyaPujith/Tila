// Question bank management: create/edit, AI drafts, validate, approve, publish.
// Used by lecturers (college bank) and the super admin (global TILA bank).
import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, Trash2, Eye, CheckCircle2, Upload, Archive, EyeOff, FlaskConical, Pencil, FileUp } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Badge, Btn, Card, CheckList, DateTimeInput, Empty, Field, ListInput, Modal, Notify, RichTextArea, Select, Spinner, Table, Td, Tabs, TextArea, TextInput, fmtDate, useLoad } from './ui';
import { BulkImportModal } from './BulkImport';
import { GlobalBank } from './GlobalBank';
import { AudiencePicker } from './shared';
import { PracticeSolver, LANGUAGE_LABELS, RunResults } from './coding';

const ALL_LANGS = ['python', 'javascript', 'java', 'cpp', 'c'];

const emptyQuestion = () => ({
  type: 'coding', // 'coding' or 'mcq'
  title: '', statement: '', inputFormat: '', outputFormat: '', constraints: '', topic: 'Arrays', subtopic: '', difficulty: 'Easy',
  languages: [...ALL_LANGS], companyTags: [] as string[], hints: [] as string[], editorial: '', referenceSolution: '', referenceLanguage: 'python',
  timeComplexity: '', spaceComplexity: '', samples: [{ input: '', output: '', explanation: '' }], tests: [{ input: '', expectedOutput: '', hidden: true }],
  // MCQ fields
  options: ['', '', '', ''], correctOption: null, explanation: ''
});

// MCQ Editor Component
export const MCQEditor: React.FC<{
  id: string | null;
  topics: string[];
  notify: Notify;
  onClose: (changed: boolean, saved?: { id: string; title: string; topic: string; difficulty: string; status: string; type: string } | null) => void;
  forAssessment?: boolean;
}> = ({ id, topics, notify, onClose, forAssessment }) => {
  const [q, setQ] = useState<any>(id ? null : { ...emptyQuestion(), type: 'mcq', options: ['', '', '', ''] });
  const [saving, setSaving] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(id);
  const [customTopic, setCustomTopic] = useState('');
  const [showCustomTopic, setShowCustomTopic] = useState(false);

  useEffect(() => {
    if (!id) return;
    platformApi.questions.get(id).then((d) => {
      const isCustomTopic = d.topic && !topics.includes(d.topic);
      setQ({
        ...emptyQuestion(), ...d, type: 'mcq',
        options: d.options?.length ? d.options : ['', '', '', ''],
        topic: isCustomTopic ? 'Other' : d.topic
      });
      if (isCustomTopic) {
        setCustomTopic(d.topic);
        setShowCustomTopic(true);
      }
    }).catch((e) => { notify(e.message, 'error'); onClose(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!q) return <Modal title="Edit MCQ" wide onClose={() => onClose(false)}><Spinner /></Modal>;
  const set = (patch: any) => setQ({ ...q, ...patch });

  const save = async () => {
    if (!q.title.trim()) {
      notify('Title is required', 'error');
      return null;
    }
    if (!q.statement.trim()) {
      notify('Question statement is required', 'error');
      return null;
    }
    if (q.options.filter((o: string) => o.trim()).length < 2) {
      notify('At least 2 options are required', 'error');
      return null;
    }
    if (q.correctOption === null) {
      notify('Please select the correct answer', 'error');
      return null;
    }
    if (showCustomTopic && !customTopic.trim()) {
      notify('Please enter a custom topic or select from the dropdown', 'error');
      return null;
    }
    
    setSaving(true);
    try {
      const finalTopic = showCustomTopic ? customTopic.trim() : q.topic;
      const body = {
        type: 'mcq',
        title: q.title,
        statement: q.statement,
        topic: finalTopic,
        subtopic: q.subtopic,
        difficulty: q.difficulty,
        companyTags: q.companyTags,
        hints: q.hints,
        options: q.options.filter((o: string) => o.trim()),
        correctOption: q.correctOption,
        explanation: q.explanation,
        editorial: q.editorial
      };
      let savedId = currentId;
      if (savedId) await platformApi.questions.update(savedId, body);
      else {
        const created = await platformApi.questions.create(body);
        savedId = String(created._id);
        setCurrentId(savedId);
      }
      if (!forAssessment) notify('MCQ saved as draft', 'success');
      return savedId;
    } catch (e: any) {
      notify(e.message, 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveForAssessment = async () => {
    const savedId = await save();
    if (!savedId) return;
    setSaving(true);
    try {
      const current = await platformApi.questions.get(savedId);
      if (current.status === 'draft') await platformApi.questions.approve(savedId);
      notify('MCQ created and added to the assessment', 'success');
      onClose(true, { id: savedId, title: q.title, topic: showCustomTopic ? customTopic.trim() : q.topic, difficulty: q.difficulty, status: 'approved', type: 'mcq' });
    } catch (e: any) {
      notify(`Saved as a draft, but it could not be approved: ${e.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const setOption = (i: number, value: string) => {
    const opts = [...q.options];
    opts[i] = value;
    set({ options: opts });
  };

  const addOption = () => {
    if (q.options.length < 10) {
      set({ options: [...q.options, ''] });
    }
  };

  const removeOption = (i: number) => {
    if (q.options.length > 2) {
      const opts = q.options.filter((_: string, j: number) => j !== i);
      set({ 
        options: opts,
        correctOption: q.correctOption === i ? null : q.correctOption > i ? q.correctOption - 1 : q.correctOption
      });
    }
  };

  return (
    <Modal 
      title={forAssessment ? 'New MCQ for this assessment' : currentId ? `Edit: ${q.title || 'MCQ'}` : 'New MCQ'} 
      wide 
      onClose={() => onClose(true)} 
      footer={<>
        {forAssessment && <span className="text-xs text-zinc-500 mr-auto">Saved to your college bank and approved, so you can reuse it later.</span>}
        {forAssessment
          ? <Btn variant="success" loading={saving} onClick={saveForAssessment}><Plus className="w-3.5 h-3.5" />Save & add to assessment</Btn>
          : <Btn loading={saving} onClick={async () => { if (await save()) onClose(true); }}>Save draft</Btn>}
      </>}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <Field label="Title"><TextInput value={q.title} onChange={(e) => set({ title: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Topic">
                <Select value={q.topic} onChange={(e) => {
                  const val = e.target.value;
                  set({ topic: val });
                  setShowCustomTopic(val === 'Other');
                  if (val !== 'Other') setCustomTopic('');
                }}>
                  <option value="Other">Other</option>
                  {[...new Set([...topics, q.topic])].filter(t => t !== 'Other').map((t) => <option key={t}>{t}</option>)}
                </Select>
              </Field>
              {showCustomTopic && (
                <Field label="Custom Topic" className="col-span-2">
                  <TextInput 
                    value={customTopic} 
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="Enter custom topic..."
                  />
                </Field>
              )}
              {!showCustomTopic && (
                <>
                  <Field label="Subtopic"><TextInput value={q.subtopic} onChange={(e) => set({ subtopic: e.target.value })} /></Field>
                  <Field label="Difficulty">
                    <Select value={q.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
                      <option>Easy</option><option>Medium</option><option>Hard</option>
                    </Select>
                  </Field>
                </>
              )}
            </div>
            {showCustomTopic && (
              <div className="grid grid-cols-2 gap-2">
                <Field label="Subtopic"><TextInput value={q.subtopic} onChange={(e) => set({ subtopic: e.target.value })} /></Field>
                <Field label="Difficulty">
                  <Select value={q.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
                    <option>Easy</option><option>Medium</option><option>Hard</option>
                  </Select>
                </Field>
              </div>
            )}
            <Field label="Question statement" hint="Markdown. Paste, drop or insert images right where they belong.">
              <RichTextArea rows={8} value={q.statement} onChange={(statement) => set({ statement })} />
            </Field>
            <Field label="Company tags" hint="Comma separated">
              <ListInput value={q.companyTags} onChange={(companyTags) => set({ companyTags })} />
            </Field>
            <Field label="Hints" hint="Comma separated">
              <ListInput value={q.hints} onChange={(hints) => set({ hints })} />
            </Field>
          </div>
          
          <div className="space-y-3">
            <Card 
              title={`Options (${q.options.length})`} 
              actions={q.options.length < 10 && (
                <Btn size="sm" variant="ghost" onClick={addOption}>
                  <Plus className="w-3 h-3" />Add option
                </Btn>
              )}
            >
              <div className="space-y-2">
                {q.options.map((opt: string, i: number) => (
                  <div key={i} className="flex items-start gap-2">
                    <label className="flex items-center gap-2 flex-1 p-3 border border-zinc-800 rounded-lg hover:border-zinc-700 cursor-pointer">
                      <input
                        type="radio"
                        name="correctOption"
                        checked={q.correctOption === i}
                        onChange={() => set({ correctOption: i })}
                        className="flex-shrink-0"
                      />
                      <div className="flex-1">
                        <div className="text-xs text-zinc-500 mb-1">Option {String.fromCharCode(65 + i)}</div>
                        <TextArea
                          rows={2}
                          value={opt}
                          onChange={(e) => setOption(i, e.target.value)}
                          placeholder="Enter option text..."
                          className="!bg-transparent"
                        />
                      </div>
                    </label>
                    {q.options.length > 2 && (
                      <button
                        onClick={() => removeOption(i)}
                        className="text-zinc-600 hover:text-red-400 mt-3"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-zinc-600 mt-2">
                Select the radio button next to the correct answer
              </p>
            </Card>

            <Field label="Explanation for the correct answer" hint="Shown to students after submission">
              <RichTextArea rows={4} value={q.explanation} onChange={(explanation) => set({ explanation })} />
            </Field>

            <Field label="Editorial (optional)" hint="Additional learning material">
              <RichTextArea rows={4} value={q.editorial} onChange={(editorial) => set({ editorial })} />
            </Field>
          </div>
        </div>
      </div>
    </Modal>
  );
};

// `forAssessment`: opened from the assessment builder. The main button then saves,
// approves and hands the question back so it can be added to the test straight away.
export const QuestionEditor: React.FC<{
  id: string | null;
  topics: string[];
  notify: Notify;
  onClose: (changed: boolean, saved?: { id: string; title: string; topic: string; difficulty: string; status: string } | null) => void;
  forAssessment?: boolean;
}> = ({ id, topics, notify, onClose, forAssessment }) => {
  const [q, setQ] = useState<any>(id ? null : emptyQuestion());
  const [saving, setSaving] = useState(false);
  const [validation, setValidation] = useState<any>(null);
  const [validating, setValidating] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(id);
  const [customTopic, setCustomTopic] = useState('');
  const [showCustomTopic, setShowCustomTopic] = useState(false);

  useEffect(() => {
    if (!id) return;
    platformApi.questions.get(id).then((d) => {
      const isCustomTopic = d.topic && !topics.includes(d.topic);
      setQ({
        ...emptyQuestion(), ...d,
        samples: d.samples?.length ? d.samples : [{ input: '', output: '', explanation: '' }],
        tests: (d.tests || []).map((t: any) => ({ input: t.input, expectedOutput: t.expectedOutput, hidden: t.hidden })),
        topic: isCustomTopic ? 'Other' : d.topic
      });
      if (isCustomTopic) {
        setCustomTopic(d.topic);
        setShowCustomTopic(true);
      }
    }).catch((e) => { notify(e.message, 'error'); onClose(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!q) return <Modal title="Edit question" wide onClose={() => onClose(false)}><Spinner /></Modal>;
  const set = (patch: any) => setQ({ ...q, ...patch });
  const setRow = (key: 'samples' | 'tests', i: number, patch: any) => set({ [key]: q[key].map((r: any, j: number) => (j === i ? { ...r, ...patch } : r)) });

  const save = async () => {
    if (showCustomTopic && !customTopic.trim()) {
      notify('Please enter a custom topic or select from the dropdown', 'error');
      return null;
    }
    setSaving(true);
    try {
      const finalTopic = showCustomTopic ? customTopic.trim() : q.topic;
      const body = {
        type: 'coding',
        title: q.title, statement: q.statement, inputFormat: q.inputFormat, outputFormat: q.outputFormat, constraints: q.constraints,
        topic: finalTopic, subtopic: q.subtopic, difficulty: q.difficulty, languages: q.languages, companyTags: q.companyTags, hints: q.hints,
        editorial: q.editorial, referenceSolution: q.referenceSolution, referenceLanguage: q.referenceLanguage,
        timeComplexity: q.timeComplexity, spaceComplexity: q.spaceComplexity,
        samples: q.samples.filter((s: any) => s.input || s.output),
        tests: q.tests.filter((t: any) => t.input || t.expectedOutput)
      };
      let savedId = currentId;
      if (savedId) await platformApi.questions.update(savedId, body);
      else {
        const created = await platformApi.questions.create(body);
        savedId = String(created._id);
        setCurrentId(savedId);
      }
      if (!forAssessment) notify('Question saved as draft', 'success');
      return savedId;
    } catch (e: any) {
      notify(e.message, 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Assessments only accept approved questions: save, approve, then return it.
  const saveForAssessment = async () => {
    if (!q.tests.some((t: any) => t.input || t.expectedOutput)) {
      notify('Add at least one test case: students are graded on them.', 'error');
      return;
    }
    const savedId = await save();
    if (!savedId) return;
    setSaving(true);
    try {
      const current = await platformApi.questions.get(savedId);
      if (current.status === 'draft') await platformApi.questions.approve(savedId);
      notify('Question created and added to the assessment', 'success');
      onClose(true, { id: savedId, title: q.title, topic: showCustomTopic ? customTopic.trim() : q.topic, difficulty: q.difficulty, status: 'approved', type: 'coding' });
    } catch (e: any) {
      notify(`Saved as a draft, but it could not be approved: ${e.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const validate = async () => {
    const savedId = await save();
    if (!savedId) return;
    setValidating(true);
    try {
      setValidation(await platformApi.questions.validate(savedId));
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setValidating(false);
    }
  };

  return (
    <Modal title={forAssessment ? 'New question for this assessment' : currentId ? `Edit: ${q.title || 'question'}` : 'New question'} wide onClose={() => onClose(true)} footer={<>
      {q.aiGenerated && <span className="text-xs text-fuchsia-300 mr-auto">AI-generated draft: check the statement and every expected output before approving.</span>}
      {forAssessment && <span className="text-xs text-zinc-500 mr-auto">Saved to your college bank and approved, so you can reuse it later.</span>}
      <Btn variant="outline" loading={validating} onClick={validate} disabled={!q.referenceSolution?.trim()}><FlaskConical className="w-3.5 h-3.5" />Save & validate reference</Btn>
      {forAssessment
        ? <Btn variant="success" loading={saving} onClick={saveForAssessment}><Plus className="w-3.5 h-3.5" />Save & add to assessment</Btn>
        : <Btn loading={saving} onClick={async () => { if (await save()) onClose(true); }}>Save draft</Btn>}
    </>}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          <Field label="Title"><TextInput value={q.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Topic">
              <Select value={q.topic} onChange={(e) => {
                const val = e.target.value;
                set({ topic: val });
                setShowCustomTopic(val === 'Other');
                if (val !== 'Other') setCustomTopic('');
              }}>
                <option value="Other">Other</option>
                {[...new Set([...topics, q.topic])].filter(t => t !== 'Other').map((t) => <option key={t}>{t}</option>)}
              </Select>
            </Field>
            {showCustomTopic && (
              <Field label="Custom Topic" className="col-span-2">
                <TextInput 
                  value={customTopic} 
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="Enter custom topic..."
                />
              </Field>
            )}
            {!showCustomTopic && (
              <>
                <Field label="Subtopic"><TextInput value={q.subtopic} onChange={(e) => set({ subtopic: e.target.value })} /></Field>
                <Field label="Difficulty"><Select value={q.difficulty} onChange={(e) => set({ difficulty: e.target.value })}><option>Easy</option><option>Medium</option><option>Hard</option></Select></Field>
              </>
            )}
          </div>
          {showCustomTopic && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Subtopic"><TextInput value={q.subtopic} onChange={(e) => set({ subtopic: e.target.value })} /></Field>
              <Field label="Difficulty"><Select value={q.difficulty} onChange={(e) => set({ difficulty: e.target.value })}><option>Easy</option><option>Medium</option><option>Hard</option></Select></Field>
            </div>
          )}
          <Field label="Problem statement" hint="Markdown. Paste, drop or insert images right where they belong."><RichTextArea rows={7} value={q.statement} onChange={(statement) => set({ statement })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Input format"><RichTextArea rows={3} value={q.inputFormat} onChange={(inputFormat) => set({ inputFormat })} /></Field>
            <Field label="Output format"><RichTextArea rows={3} value={q.outputFormat} onChange={(outputFormat) => set({ outputFormat })} /></Field>
          </div>
          <Field label="Constraints"><RichTextArea rows={2} value={q.constraints} onChange={(constraints) => set({ constraints })} /></Field>
          <Field label="Supported languages"><CheckList options={ALL_LANGS} value={q.languages} onChange={(languages) => set({ languages })} /></Field>
          <Field label="Company tags" hint="Comma separated"><ListInput value={q.companyTags} onChange={(companyTags) => set({ companyTags })} /></Field>
          <Field label="Hints" hint="Comma separated"><ListInput value={q.hints} onChange={(hints) => set({ hints })} /></Field>
          <Field label="Editorial (shown to students after they solve)"><RichTextArea rows={4} value={q.editorial} onChange={(editorial) => set({ editorial })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Expected time complexity"><TextInput value={q.timeComplexity} onChange={(e) => set({ timeComplexity: e.target.value })} /></Field>
            <Field label="Expected space complexity"><TextInput value={q.spaceComplexity} onChange={(e) => set({ spaceComplexity: e.target.value })} /></Field>
          </div>
        </div>
        <div className="space-y-3">
          <Card title="Samples (visible to students)" actions={<Btn size="sm" variant="ghost" onClick={() => set({ samples: [...q.samples, { input: '', output: '', explanation: '' }] })}><Plus className="w-3 h-3" />Add</Btn>}>
            <div className="space-y-2">
              {q.samples.map((s: any, i: number) => (
                <div key={i} className="grid grid-cols-2 gap-2 border-b border-zinc-900 pb-2">
                  <TextArea rows={2} placeholder="Input" value={s.input} onChange={(e) => setRow('samples', i, { input: e.target.value })} />
                  <TextArea rows={2} placeholder="Output" value={s.output} onChange={(e) => setRow('samples', i, { output: e.target.value })} />
                  <RichTextArea className="col-span-2" rows={1} placeholder="Explanation (optional, images allowed)" value={s.explanation} onChange={(explanation) => setRow('samples', i, { explanation })} />
                  {q.samples.length > 1 && <button className="col-span-2 justify-self-end text-[10px] text-zinc-600 hover:text-red-400" onClick={() => set({ samples: q.samples.filter((_: any, j: number) => j !== i) })}>Remove sample</button>}
                </div>
              ))}
            </div>
          </Card>
          <Card title={`Test cases (${q.tests.length})`} actions={<Btn size="sm" variant="ghost" onClick={() => set({ tests: [...q.tests, { input: '', expectedOutput: '', hidden: true }] })}><Plus className="w-3 h-3" />Add</Btn>}>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {q.tests.map((t: any, i: number) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start border-b border-zinc-900 pb-2">
                  <TextArea rows={2} placeholder="stdin" value={t.input} onChange={(e) => setRow('tests', i, { input: e.target.value })} />
                  <TextArea rows={2} placeholder="expected stdout" value={t.expectedOutput} onChange={(e) => setRow('tests', i, { expectedOutput: e.target.value })} />
                  <div className="flex flex-col gap-1">
                    <label className="flex items-center gap-1 text-[10px] text-zinc-400"><input type="checkbox" checked={t.hidden} onChange={(e) => setRow('tests', i, { hidden: e.target.checked })} />hidden</label>
                    <button className="text-zinc-600 hover:text-red-400" onClick={() => set({ tests: q.tests.filter((_: any, j: number) => j !== i) })}><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-zinc-600 mt-2">Hidden tests are never sent to students. Visible tests are used for "Run". Test data is plain text fed to the program; put diagrams in the statement or a sample explanation.</p>
          </Card>
          <Card title="Reference solution (never shown to students)">
            <Select value={q.referenceLanguage} onChange={(e) => set({ referenceLanguage: e.target.value })} className="!w-44 mb-2">
              {ALL_LANGS.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
            </Select>
            <TextArea rows={8} value={q.referenceSolution} onChange={(e) => set({ referenceSolution: e.target.value })} placeholder="Complete program that reads stdin and prints the answer" />
          </Card>
          {validation && (
            <Card title="Reference solution check">
              <RunResults result={{ ...validation, results: validation.results.map((r: any, i: number) => ({ ...r, index: i + 1, hidden: false })) }} kind="submit" />
            </Card>
          )}
        </div>
      </div>
    </Modal>
  );
};

// Skipped items from a bulk action, as one readable line.
const skippedText = (skipped: { title: string; reason: string }[]) =>
  skipped.slice(0, 4).map((s) => `${s.title} (${s.reason})`).join('; ') + (skipped.length > 4 ? `; +${skipped.length - 4} more` : '');

// Publishes one question, or several at once when `bulkIds` is given.
const PublishModal: React.FC<{ question: any; bulkIds?: string[]; user: any; notify: Notify; onClose: (changed: boolean) => void }> = ({ question, bulkIds, user, notify, onClose }) => {
  const [audience, setAudience] = useState({ departments: question.audience?.departments || [], batches: question.audience?.batches || [] });
  const [publishAt, setPublishAt] = useState('');
  const [publishUntil, setPublishUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const isGlobal = question.scope === 'global';
  const publish = async () => {
    setBusy(true);
    try {
      const body = {
        audience: isGlobal ? undefined : audience,
        publishAt: publishAt ? new Date(publishAt).toISOString() : null,
        publishUntil: publishUntil ? new Date(publishUntil).toISOString() : null
      };
      if (bulkIds) {
        const r = await platformApi.questions.bulkAction({ ids: bulkIds, action: 'publish', ...body });
        if (r.skipped?.length) notify(`Published ${r.done.length}. Skipped ${r.skipped.length}: ${skippedText(r.skipped)}`, r.done.length ? 'warning' : 'error');
        else notify(`Published ${r.done.length} question(s)`, 'success');
      } else {
        await platformApi.questions.publish(question.id, body);
        notify(isGlobal ? 'Published to the global bank' : 'Published to the selected students', 'success');
      }
      onClose(true);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={bulkIds ? `Publish ${bulkIds.length} question(s)` : `Publish "${question.title}"`} onClose={() => onClose(false)} footer={<><Btn variant="ghost" onClick={() => onClose(false)}>Cancel</Btn><Btn variant="success" loading={busy} onClick={publish}>Publish</Btn></>}>
      {isGlobal ? <p className="text-sm text-zinc-400">This question will be visible to every student on the platform.</p> : <AudiencePicker value={audience} onChange={setAudience} college={user.college} user={user} />}
      <div className="grid grid-cols-2 gap-2 mt-4">
        <Field label="Visible from (optional)"><DateTimeInput value={publishAt} onChange={(v) => setPublishAt(v)} /></Field>
        <Field label="Visible until (optional)"><DateTimeInput value={publishUntil} onChange={(v) => setPublishUntil(v)} /></Field>
      </div>
    </Modal>
  );
};

const GenerateModal: React.FC<{ topics: string[]; notify: Notify; onClose: (createdId?: string) => void }> = ({ topics, notify, onClose }) => {
  const [topic, setTopic] = useState(topics[0] || 'Arrays');
  const [difficulty, setDifficulty] = useState('Medium');
  const [count, setCount] = useState(1);
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await platformApi.questions.generate({ topic, difficulty, count, instructions });
      notify(`${r.created.length} draft question(s) generated. Review them before publishing.`, 'success');
      onClose(r.created[0]?.id);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Generate questions with AI" onClose={() => onClose()} footer={<><Btn variant="ghost" onClick={() => onClose()}>Cancel</Btn><Btn loading={busy} onClick={go}><Sparkles className="w-3.5 h-3.5" />Generate drafts</Btn></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <Field label="Topic" className="col-span-2"><Select value={topic} onChange={(e) => setTopic(e.target.value)}>{topics.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Difficulty"><Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}><option>Easy</option><option>Medium</option><option>Hard</option></Select></Field>
        </div>
        <Field label="How many (1-3)"><TextInput type="number" min={1} max={3} value={count} onChange={(e) => setCount(Number(e.target.value))} /></Field>
        <Field label="Instructions (optional)" hint="e.g. 'based on prefix sums, story about train tickets, avoid recursion'"><TextArea rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></Field>
        <p className="text-xs text-zinc-500">Generated questions, tests and solutions are saved as private drafts. Students never see them until you review, approve and publish.</p>
      </div>
    </Modal>
  );
};

export const QuestionManager: React.FC<{ user: any; notify: Notify; readOnly?: boolean }> = ({ user, notify, readOnly }) => {
  const isSuper = user.role === 'super_admin';
  const [scope, setScope] = useState(isSuper ? 'global' : readOnly ? 'college' : 'mine');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [publishing, setPublishing] = useState<any>(null);
  const [generating, setGenerating] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState('');
  const [bulkPublish, setBulkPublish] = useState(false);
  const { data: topicData } = useLoad(() => platformApi.questions.topics(), [], 'questions:topics');
  const topics: string[] = (topicData as any)?.topics?.map((t: any) => t.topic) || [];
  const { data, loading, reload } = useLoad(
    () => (scope === 'full' ? Promise.resolve([]) : isSuper || scope !== 'global' ? platformApi.questions.manage({ scope: isSuper ? undefined : scope, status, search }) : platformApi.questions.manage({ scope: 'global', search })),
    [scope, status, search]
  );
  const list = (data as any[]) || [];
  const canChange = (q: any) => !readOnly && (isSuper ? q.scope === 'global' : scope === 'mine' || String(q.createdBy?._id || q.createdBy) === user.id);

  const act = async (fn: () => Promise<any>, msg: string) => {
    try { await fn(); notify(msg, 'success'); reload(); } catch (e: any) { notify(e.message, 'error'); }
  };

  // Multi-select only covers questions this user can change and that are on screen.
  const selectable = list.filter(canChange);
  const chosen = selectable.filter((q) => selected.has(q.id));
  const toggle = (id: string, on: boolean) => { const s = new Set(selected); if (on) s.add(id); else s.delete(id); setSelected(s); };
  const allOn = selectable.length > 0 && chosen.length === selectable.length;

  const bulk = async (action: 'approve' | 'unpublish' | 'archive' | 'delete', verb: string) => {
    if (action === 'delete' && !confirm(`Delete ${chosen.length} selected question(s)? Only drafts are deleted.`)) return;
    if (action === 'archive' && !confirm(`Archive ${chosen.length} selected question(s)? Students will no longer see them.`)) return;
    setBulkBusy(action);
    try {
      const r = await platformApi.questions.bulkAction({ ids: chosen.map((q) => q.id), action });
      if (r.skipped?.length) notify(`${verb} ${r.done.length}. Skipped ${r.skipped.length}: ${skippedText(r.skipped)}`, r.done.length ? 'warning' : 'error');
      else notify(`${verb} ${r.done.length} question(s)`, 'success');
      setSelected(new Set());
      reload();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBulkBusy('');
    }
  };

  if (preview) return <div className="h-[calc(100vh-7rem)] -m-6"><PracticeSolver questionId={preview} notify={notify} onBack={() => setPreview(null)} /></div>;
  const tabList = isSuper
    ? [{ id: 'global', label: 'NextGen questions (manage)' }, { id: 'full', label: 'Full global bank (NextGen + Codeforces)' }]
    : [...(readOnly ? [] : [{ id: 'mine', label: 'My questions' }]), { id: 'college', label: 'College bank' }, { id: 'global', label: 'NextGen global bank' }, { id: 'full', label: 'Full global bank (NextGen + Codeforces)' }];
  // Codeforces problems are read live from Codeforces (no statements or tests), so this view is browse-only.
  if (scope === 'full') return (
    <div>
      <Tabs active={scope} onChange={(s) => { setScope(s); setSelected(new Set()); }} tabs={tabList} />
      <p className="text-xs text-zinc-500 mb-3">This is what students see in DSA Practice. Manage NextGen questions in the other tab; Codeforces problems come live from Codeforces and open on codeforces.com.</p>
      <GlobalBank notify={notify} onOpen={setPreview} showHandle={false} />
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Tabs active={scope} onChange={(s) => { setScope(s); setSelected(new Set()); }} tabs={tabList} />
        <div className="flex-1" />
        {!readOnly && <>
          <Btn variant="outline" onClick={() => setImporting(true)}><FileUp className="w-3.5 h-3.5" />Bulk import</Btn>
          <Btn variant="outline" onClick={() => setGenerating(true)}><Sparkles className="w-3.5 h-3.5" />AI generate</Btn>
          <Btn onClick={() => setEditing(null)}><Plus className="w-3.5 h-3.5" />New question</Btn>
        </>}
      </div>
      <div className="flex gap-2 mb-3">
        <TextInput placeholder="Search by title..." value={search} onChange={(e) => setSearch(e.target.value)} />
        {(isSuper || scope !== 'global') && (
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-40">
            <option value="">Any status</option><option value="draft">Draft</option><option value="approved">Approved</option><option value="published">Published</option><option value="archived">Archived</option>
          </Select>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 mb-3 px-3 py-2 rounded-xl bg-violet-950/60 border border-violet-800/50 backdrop-blur">
          <span className="text-xs font-semibold text-white">{chosen.length} selected</span>
          <div className="flex-1" />
          <Btn size="sm" variant="outline" loading={bulkBusy === 'approve'} onClick={() => bulk('approve', 'Approved')}><CheckCircle2 className="w-3.5 h-3.5" />Approve</Btn>
          <Btn size="sm" variant="success" onClick={() => setBulkPublish(true)}><Upload className="w-3.5 h-3.5" />Publish</Btn>
          <Btn size="sm" variant="ghost" loading={bulkBusy === 'unpublish'} onClick={() => bulk('unpublish', 'Unpublished')}><EyeOff className="w-3.5 h-3.5" />Unpublish</Btn>
          <Btn size="sm" variant="ghost" loading={bulkBusy === 'archive'} onClick={() => bulk('archive', 'Archived')}><Archive className="w-3.5 h-3.5" />Archive</Btn>
          <Btn size="sm" variant="ghost" loading={bulkBusy === 'delete'} onClick={() => bulk('delete', 'Deleted')}><Trash2 className="w-3.5 h-3.5" />Delete drafts</Btn>
          <Btn size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Btn>
        </div>
      )}
      {loading ? <Spinner /> : list.length === 0 ? <Empty>No questions here yet.</Empty> : (
        <Table head={[
          ...(readOnly || !selectable.length ? [] : [<input key="all" type="checkbox" title="Select all" checked={allOn} onChange={(e) => setSelected(new Set(e.target.checked ? selectable.map((q) => q.id) : []))} />]),
          'Title', 'Topic', 'Level', 'Status', 'Audience', 'Author', 'Updated', '']}>
          {list.map((q) => (
            <tr key={q.id} className={selected.has(q.id) && canChange(q) ? 'bg-violet-950/20' : 'hover:bg-zinc-900/40'}>
              {!readOnly && selectable.length > 0 && <Td className="w-8">{canChange(q) && <input type="checkbox" checked={selected.has(q.id)} onChange={(e) => toggle(q.id, e.target.checked)} />}</Td>}
              <Td className="text-white">{q.title} {q.aiGenerated && <Badge tone="ai">AI</Badge>}</Td>
              <Td>{q.topic}</Td>
              <Td><Badge>{q.difficulty}</Badge></Td>
              <Td><Badge>{q.status}</Badge></Td>
              <Td className="text-xs">{q.scope === 'global' ? 'Everyone' : [...(q.audience?.departments || []), ...(q.audience?.batches || [])].join(', ') || 'Whole college'}</Td>
              <Td className="text-xs">{q.createdByName}</Td>
              <Td className="text-xs">{fmtDate(q.updatedAt)}</Td>
              <Td>
                <div className="flex gap-1 justify-end">
                  <Btn size="sm" variant="ghost" title="Preview as student" onClick={() => setPreview(q.id)}><Eye className="w-3.5 h-3.5" /></Btn>
                  {canChange(q) && <>
                    <Btn size="sm" variant="ghost" title="Edit" onClick={() => setEditing(q.id)}><Pencil className="w-3.5 h-3.5" /></Btn>
                    {q.status === 'draft' && <Btn size="sm" variant="outline" onClick={() => act(() => platformApi.questions.approve(q.id), 'Approved')}><CheckCircle2 className="w-3.5 h-3.5" />Approve</Btn>}
                    {(q.status === 'approved' || q.status === 'published') && <Btn size="sm" variant="success" onClick={() => setPublishing(q)}><Upload className="w-3.5 h-3.5" />{q.status === 'published' ? 'Audience' : 'Publish'}</Btn>}
                    {q.status === 'published' && <Btn size="sm" variant="ghost" title="Unpublish" onClick={() => act(() => platformApi.questions.unpublish(q.id), 'Unpublished')}><EyeOff className="w-3.5 h-3.5" /></Btn>}
                    {q.status !== 'archived' && q.status !== 'draft' && <Btn size="sm" variant="ghost" title="Archive" onClick={() => act(() => platformApi.questions.archive(q.id), 'Archived')}><Archive className="w-3.5 h-3.5" /></Btn>}
                    {q.status === 'draft' && <Btn size="sm" variant="ghost" title="Delete draft" onClick={() => { if (confirm('Delete this draft?')) act(() => platformApi.questions.remove(q.id), 'Deleted'); }}><Trash2 className="w-3.5 h-3.5" /></Btn>}
                  </>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {editing !== undefined && <QuestionEditor id={editing} topics={topics.length ? topics : ['Arrays']} notify={notify} onClose={(changed) => { setEditing(undefined); if (changed) reload(); }} />}
      {publishing && <PublishModal question={publishing} user={user} notify={notify} onClose={(changed) => { setPublishing(null); if (changed) reload(); }} />}
      {bulkPublish && <PublishModal question={{ title: '', scope: isSuper ? 'global' : 'college', audience: chosen[0]?.audience }} bulkIds={chosen.map((q) => q.id)} user={user} notify={notify}
        onClose={(changed) => { setBulkPublish(false); if (changed) { setSelected(new Set()); reload(); } }} />}
      {importing && <BulkImportModal notify={notify} onClose={(ids) => {
        setImporting(false);
        if (ids.length) { setScope(isSuper ? 'global' : 'mine'); setStatus('draft'); setSearch(''); setSelected(new Set(ids.map(String))); reload(); }
      }} />}
      {generating && <GenerateModal topics={topics.length ? topics : ['Arrays']} notify={notify} onClose={(id) => { setGenerating(false); reload(); if (id) { setScope(isSuper ? 'global' : 'mine'); setEditing(id); } }} />}
    </div>
  );
};
