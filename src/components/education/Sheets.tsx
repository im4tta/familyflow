import { assessmentPercent, gradeFor, STANDARD_GRADING_SCALE } from '@shared/education';
import {
  ASSIGNMENT_STATUSES,
  type Assessment,
  type Assignment,
  type Attendance,
  type AttendanceStatus,
  SCHOOL_EVENT_KINDS,
  type SchoolEvent,
  type SchoolEventKind,
  type SchoolProfile,
  type Subject,
} from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { Education } from '../../hooks/useEducation';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { RecordFiles } from '../RecordFiles';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, Select, TextArea } from '../UI';
import { ATTENDANCE_KEY, EVENT_KEY, num, pct, STATUS_KEY, subjectName } from './shared';

type Common = { childId: string; t: TranslateFn; lang: string; onClose: () => void };

const useRemove = (t: TranslateFn, onClose: () => void) => {
  const actions = useRecordActions();
  return async (collection: Parameters<typeof actions.remove>[0], id: string, name: string) => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', name),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove(collection, id);
    onClose();
  };
};

const Footer: React.FC<{ isNew: boolean; onSave: () => void; onDelete: () => void; busy?: boolean; t: TranslateFn }> = ({
  isNew,
  onSave,
  onDelete,
  busy,
  t,
}) => (
  <div className="flex gap-2">
    {!isNew && (
      <Button variant="danger" onClick={onDelete}>
        {t('delete')}
      </Button>
    )}
    <Button className="flex-1" onClick={onSave} disabled={busy}>
      {t('save')}
    </Button>
  </div>
);

// ---------- a grade ----------

export const AssessmentSheet: React.FC<Common & { initial: Assessment; isNew: boolean; edu: Education }> = ({
  initial,
  isNew,
  edu,
  childId,
  t,
  lang,
  onClose,
}) => {
  const actions = useRecordActions();
  const remove = useRemove(t, onClose);
  const [d, setD] = useState({ ...initial, score: String(initial.score ?? ''), maxScore: String(initial.maxScore) });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const scale = edu.profile?.gradingScale ?? [];
  const score = num(d.score);
  const max = num(d.maxScore);
  const percent = score !== undefined && max ? assessmentPercent({ score, maxScore: max }) : null;

  const errors = {
    subject: touched && !d.subjectId ? t('fieldRequired') : undefined,
    title: touched && !d.title.trim() ? t('fieldRequired') : undefined,
    score: touched ? (score === undefined || score < 0 ? t('fieldRequired') : max !== undefined && score > max ? t('eduScoreTooHigh') : undefined) : undefined,
    max: touched && (max === undefined || max <= 0) ? t('fieldRequired') : undefined,
  };
  const save = () => {
    setTouched(true);
    if (!d.subjectId || !d.title.trim() || score === undefined || score < 0 || !max || max <= 0 || score > max || !d.date) return;
    const record: Assessment = {
      id: d.id,
      childId,
      subjectId: d.subjectId,
      academicYear: d.academicYear,
      term: d.term,
      title: d.title.trim(),
      date: d.date,
      score,
      maxScore: max,
      grade: d.grade?.trim() || null,
      teacherComment: d.teacherComment?.trim() || null,
      parentNote: d.parentNote?.trim() || null,
    };
    markSaved();
    actions.save('assessment', record);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('eduAddGrade') : t('eduEditGrade')}
      footer={<Footer isNew={isNew} onSave={save} onDelete={() => remove('assessment', d.id, d.title)} t={t} />}
    >
      <Select
        label={t('eduSubject')}
        value={d.subjectId}
        onChange={(e) => setD({ ...d, subjectId: e.target.value })}
        options={[{ value: '', label: '—' }, ...edu.subjects.map((s) => ({ value: s.id, label: subjectName(s, lang) }))]}
      />
      {errors.subject && <p className="-mt-3 mb-4 text-footnote font-medium text-rose-700 dark:text-rose-400">{errors.subject}</p>}
      <Input
        label={t('eduTitle')}
        value={d.title}
        placeholder={t('eduGradeTitleHint')}
        error={errors.title}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('eduTerm')}
          value={d.term}
          onChange={(e) => setD({ ...d, term: e.target.value })}
          options={(edu.profile?.terms ?? [d.term]).map((x) => ({ value: x, label: x }))}
        />
        <DatePicker label={t('eduDate')} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('eduScore')} inputMode="decimal" value={d.score} error={errors.score} onChange={(e) => setD({ ...d, score: e.target.value })} />
        <Input label={t('eduOutOf')} inputMode="decimal" value={d.maxScore} error={errors.max} onChange={(e) => setD({ ...d, maxScore: e.target.value })} />
      </div>
      <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300" aria-live="polite">
        {percent === null ? '' : `${pct(Math.round(percent * 10) / 10)}${gradeFor(percent, scale) ? ` · ${gradeFor(percent, scale)}` : ''}`}
      </p>
      <Input label={t('eduGradeOnPaper')} value={d.grade ?? ''} maxLength={12} onChange={(e) => setD({ ...d, grade: e.target.value })} />
      <TextArea label={t('eduTeacherComment')} value={d.teacherComment ?? ''} onChange={(e) => setD({ ...d, teacherComment: e.target.value })} />
      <TextArea label={t('eduParentNote')} value={d.parentNote ?? ''} onChange={(e) => setD({ ...d, parentNote: e.target.value })} />
    </Modal>
  );
};

// ---------- homework ----------

export const AssignmentSheet: React.FC<Common & { initial: Assignment; isNew: boolean; edu: Education }> = ({
  initial,
  isNew,
  edu,
  childId,
  t,
  lang,
  onClose,
}) => {
  const actions = useRecordActions();
  const remove = useRemove(t, onClose);
  const [d, setD] = useState({
    ...initial,
    score: initial.score === null || initial.score === undefined ? '' : String(initial.score),
    maxScore: initial.maxScore ? String(initial.maxScore) : '',
  });
  const [saved, setSaved] = useState(!isNew);
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  // Files are attached to the saved record, so the list comes from there rather than from this form's copy.
  const fileIds = edu.assignments.find((a) => a.id === d.id)?.fileIds ?? d.fileIds ?? [];

  const build = (): Assignment | null => {
    if (!d.title.trim() || !d.dueDate) return null;
    const score = num(d.score);
    const maxScore = num(d.maxScore);
    return {
      id: d.id,
      childId,
      subjectId: d.subjectId || null,
      title: d.title.trim(),
      assignedDate: d.assignedDate || null,
      dueDate: d.dueDate,
      status: d.status,
      priority: d.priority,
      score: score ?? null,
      maxScore: maxScore && maxScore > 0 ? maxScore : null,
      notes: d.notes?.trim() || null,
      completedDate: d.status === 'completed' ? d.completedDate || d.dueDate : null,
      fileIds,
    };
  };
  /** Files go to a record that exists: a new assignment is saved first (and the sheet then edits it). */
  const ensureSaved = () =>
    new Promise<boolean>((resolve) => {
      if (saved) return resolve(true);
      setTouched(true);
      const record = build();
      if (!record) return resolve(false);
      actions.save(
        'assignment',
        record,
        () => {
          setSaved(true);
          resolve(true);
        },
        () => resolve(false),
      );
    });
  const save = () => {
    setTouched(true);
    const record = build();
    if (!record) return;
    markSaved();
    actions.save('assignment', record);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew && !saved ? t('eduAddHomework') : t('eduEditHomework')}
      footer={<Footer isNew={isNew && !saved} onSave={save} onDelete={() => remove('assignment', d.id, d.title)} t={t} />}
    >
      <Input
        label={t('eduTitle')}
        value={d.title}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <Select
        label={t('eduSubject')}
        value={d.subjectId ?? ''}
        onChange={(e) => setD({ ...d, subjectId: e.target.value })}
        options={[{ value: '', label: '—' }, ...edu.subjects.map((s) => ({ value: s.id, label: subjectName(s, lang) }))]}
      />
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('eduAssigned')} value={d.assignedDate ?? ''} onChange={(e) => setD({ ...d, assignedDate: e.target.value })} />
        <DatePicker
          label={t('eduDue')}
          value={d.dueDate}
          error={touched && !d.dueDate ? t('fieldRequired') : undefined}
          onChange={(e) => setD({ ...d, dueDate: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('eduStatus')}
          value={d.status}
          onChange={(e) => setD({ ...d, status: e.target.value as Assignment['status'] })}
          options={ASSIGNMENT_STATUSES.map((s) => ({ value: s, label: t(STATUS_KEY[s]) }))}
        />
        <Select
          label={t('eduPriority')}
          value={d.priority}
          onChange={(e) => setD({ ...d, priority: e.target.value as Assignment['priority'] })}
          options={(['low', 'normal', 'high'] as const).map((p) => ({ value: p, label: t(`eduPr${p[0].toUpperCase()}${p.slice(1)}`) }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('eduScore')} inputMode="decimal" value={d.score} onChange={(e) => setD({ ...d, score: e.target.value })} />
        <Input label={t('eduOutOf')} inputMode="decimal" value={d.maxScore} onChange={(e) => setD({ ...d, maxScore: e.target.value })} />
      </div>
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
      <RecordFiles collection="assignment" recordId={d.id} fileIds={fileIds} isNew={!saved} ensureSaved={ensureSaved} t={t} />
    </Modal>
  );
};

// ---------- school events ----------

const REMIND_CHOICES = [7, 3, 1, 0];

export const EventSheet: React.FC<Common & { initial: SchoolEvent; isNew: boolean }> = ({ initial, isNew, childId, t, onClose }) => {
  const actions = useRecordActions();
  const remove = useRemove(t, onClose);
  const [d, setD] = useState(initial);
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const endError = d.endDate && d.endDate < d.date ? t('eduEndBeforeStart') : undefined;

  const save = () => {
    setTouched(true);
    if (!d.title.trim() || !d.date || endError) return;
    markSaved();
    actions.save('schoolEvent', { ...d, childId, title: d.title.trim(), endDate: d.endDate || null, time: d.time || null, notes: d.notes?.trim() || null });
    onClose();
  };
  const toggle = (n: number) =>
    setD({ ...d, remindDays: d.remindDays.includes(n) ? d.remindDays.filter((x) => x !== n) : [...d.remindDays, n].sort((a, b) => b - a) });

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('eduAddEvent') : t('eduEditEvent')}
      footer={<Footer isNew={isNew} onSave={save} onDelete={() => remove('schoolEvent', d.id, d.title)} t={t} />}
    >
      <Select
        label={t('eduKind')}
        value={d.kind}
        onChange={(e) => setD({ ...d, kind: e.target.value as SchoolEventKind })}
        options={SCHOOL_EVENT_KINDS.map((k) => ({ value: k, label: t(EVENT_KEY[k]) }))}
      />
      <Input
        label={t('eduTitle')}
        value={d.title}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('eduDate')} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <DatePicker label={t('eduEndDate')} value={d.endDate ?? ''} error={endError} onChange={(e) => setD({ ...d, endDate: e.target.value })} />
      </div>
      <Input label={t('eduTime')} type="time" value={d.time ?? ''} onChange={(e) => setD({ ...d, time: e.target.value })} />
      <div className="mb-4">
        <p className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('eduRemind')}</p>
        <div className="flex flex-wrap gap-2">
          {REMIND_CHOICES.map((n) => (
            <Chip key={n} selected={d.remindDays.includes(n)} onClick={() => toggle(n)}>
              {n === 0 ? t('eduRemindOnDay') : t('eduRemindBefore').replace('{n}', String(n))}
            </Chip>
          ))}
        </div>
      </div>
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
    </Modal>
  );
};

// ---------- subjects ----------

export const SubjectSheet: React.FC<Common & { initial: Subject; isNew: boolean }> = ({ initial, isNew, childId, t, onClose }) => {
  const actions = useRecordActions();
  const remove = useRemove(t, onClose);
  const [d, setD] = useState({ ...initial, target: initial.target === null || initial.target === undefined ? '' : String(initial.target) });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const target = num(d.target);

  const save = () => {
    setTouched(true);
    if (!d.name.trim() || (target !== undefined && (target < 0 || target > 100))) return;
    markSaved();
    actions.save('subject', {
      id: d.id,
      childId,
      name: d.name.trim(),
      nameKm: d.nameKm?.trim() || null,
      nameEn: d.nameEn?.trim() || null,
      teacher: d.teacher?.trim() || null,
      target: target ?? null,
      notes: d.notes?.trim() || null,
      archived: d.archived,
    });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      title={isNew ? t('eduAddSubject') : t('eduEditSubject')}
      footer={<Footer isNew={isNew} onSave={save} onDelete={() => remove('subject', d.id, d.name)} t={t} />}
    >
      <Input
        label={t('eduSubjectName')}
        value={d.name}
        error={touched && !d.name.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, name: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('eduNameKm')} value={d.nameKm ?? ''} onChange={(e) => setD({ ...d, nameKm: e.target.value })} />
        <Input label={t('eduNameEn')} value={d.nameEn ?? ''} onChange={(e) => setD({ ...d, nameEn: e.target.value })} />
      </div>
      <Input label={t('eduTeacher')} value={d.teacher ?? ''} onChange={(e) => setD({ ...d, teacher: e.target.value })} />
      <Input
        label={t('eduTarget')}
        inputMode="decimal"
        value={d.target}
        error={touched && target !== undefined && (target < 0 || target > 100) ? t('eduPercentRange') : undefined}
        onChange={(e) => setD({ ...d, target: e.target.value })}
      />
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
    </Modal>
  );
};

// ---------- the school ----------

export const ProfileSheet: React.FC<Common & { initial: SchoolProfile; isNew: boolean }> = ({ initial, isNew, childId, t, onClose }) => {
  const actions = useRecordActions();
  const [d, setD] = useState({ ...initial, terms: initial.terms.join(', '), scale: initial.gradingScale.map((b) => ({ label: b.label, min: String(b.min) })) });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const terms = [
    ...new Set(
      d.terms
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];

  const save = () => {
    setTouched(true);
    const bands = d.scale
      .filter((b) => b.label.trim() && num(b.min) !== undefined)
      .map((b) => ({ label: b.label.trim(), min: Math.min(100, Math.max(0, num(b.min) as number)) }));
    if (!d.schoolName.trim() || !d.academicYear.trim() || !terms.length) return;
    markSaved();
    actions.save('schoolProfile', {
      id: d.id,
      childId,
      schoolName: d.schoolName.trim(),
      grade: d.grade?.trim() || null,
      className: d.className?.trim() || null,
      academicYear: d.academicYear.trim(),
      terms,
      currentTerm: d.currentTerm && terms.includes(d.currentTerm) ? d.currentTerm : terms[0],
      studentId: d.studentId?.trim() || null,
      teacher: d.teacher?.trim() || null,
      teacherContact: d.teacherContact?.trim() || null,
      address: d.address?.trim() || null,
      contact: d.contact?.trim() || null,
      enrolledOn: d.enrolledOn || null,
      notes: d.notes?.trim() || null,
      gradingScale: bands,
    });
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('eduSetupSchool') : t('eduEditSchool')}
      footer={
        <Button className="w-full" onClick={save}>
          {t('save')}
        </Button>
      }
    >
      <Input
        label={t('eduSchoolName')}
        value={d.schoolName}
        error={touched && !d.schoolName.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, schoolName: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('eduGrade')} value={d.grade ?? ''} onChange={(e) => setD({ ...d, grade: e.target.value })} />
        <Input label={t('eduClass')} value={d.className ?? ''} onChange={(e) => setD({ ...d, className: e.target.value })} />
      </div>
      <Input
        label={t('eduYear')}
        value={d.academicYear}
        placeholder="2026-2027"
        error={touched && !d.academicYear.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, academicYear: e.target.value })}
      />
      <Input
        label={t('eduTerms')}
        value={d.terms}
        placeholder={t('eduTermsHint')}
        error={touched && !terms.length ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, terms: e.target.value })}
      />
      <Select
        label={t('eduCurrentTerm')}
        value={d.currentTerm && terms.includes(d.currentTerm) ? d.currentTerm : (terms[0] ?? '')}
        onChange={(e) => setD({ ...d, currentTerm: e.target.value })}
        options={terms.map((x) => ({ value: x, label: x }))}
      />
      <Input label={t('eduStudentId')} value={d.studentId ?? ''} onChange={(e) => setD({ ...d, studentId: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('eduTeacher')} value={d.teacher ?? ''} onChange={(e) => setD({ ...d, teacher: e.target.value })} />
        <Input label={t('eduTeacherContact')} value={d.teacherContact ?? ''} onChange={(e) => setD({ ...d, teacherContact: e.target.value })} />
      </div>
      <Input label={t('eduSchoolContact')} value={d.contact ?? ''} onChange={(e) => setD({ ...d, contact: e.target.value })} />
      <Input label={t('eduSchoolAddress')} value={d.address ?? ''} onChange={(e) => setD({ ...d, address: e.target.value })} />
      <DatePicker label={t('eduEnrolled')} value={d.enrolledOn ?? ''} onChange={(e) => setD({ ...d, enrolledOn: e.target.value })} />

      <fieldset className="mb-4">
        <legend className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('eduScale')}</legend>
        <p className="mb-2 text-footnote text-slate-500 dark:text-slate-400">{t('eduScaleHint')}</p>
        <div className="space-y-2">
          {d.scale.map((b, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place and have no id
            <div key={i} className="flex items-center gap-2">
              <input
                aria-label={t('eduGradeLabel')}
                value={b.label}
                maxLength={12}
                onChange={(e) => setD({ ...d, scale: d.scale.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                className="min-h-[44px] w-20 rounded-xl border border-edge bg-white px-3 text-base dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              <span className="text-footnote text-slate-500">≥</span>
              <input
                aria-label={t('eduFromPercent')}
                inputMode="decimal"
                value={b.min}
                onChange={(e) => setD({ ...d, scale: d.scale.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)) })}
                className="min-h-[44px] w-24 rounded-xl border border-edge bg-white px-3 text-base dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              <span className="text-footnote text-slate-500">%</span>
              <button
                type="button"
                aria-label={t('delete')}
                onClick={() => setD({ ...d, scale: d.scale.filter((_, j) => j !== i) })}
                className="ml-auto inline-flex size-11 items-center justify-center rounded-full text-slate-500 hover:text-rose-600"
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" icon={<Plus />} onClick={() => setD({ ...d, scale: [...d.scale, { label: '', min: '' }] })}>
            {t('eduAddBand')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setD({ ...d, scale: STANDARD_GRADING_SCALE.map((b) => ({ label: b.label, min: String(b.min) })) })}>
            {t('eduUseStandard')}
          </Button>
        </div>
      </fieldset>
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
    </Modal>
  );
};

// ---------- attendance ----------

const MARKS: AttendanceStatus[] = ['present', 'late', 'absent', 'excused', 'holiday'];

/** One school day: choose how it went, say why if it needs saying, or clear the mark. */
export const AttendanceSheet: React.FC<Common & { date: string; current?: Attendance; title: string }> = ({ date, current, title, childId, t, onClose }) => {
  const actions = useRecordActions();
  const [status, setStatus] = useState<AttendanceStatus | null>(current?.status ?? null);
  const [reason, setReason] = useState(current?.reason ?? '');
  const id = current?.id ?? `att-${childId}-${date}`;

  const save = () => {
    if (!status) return;
    actions.save('attendance', {
      id,
      childId,
      date,
      status,
      reason: status === 'present' || status === 'holiday' ? null : reason.trim() || null,
      note: current?.note ?? null,
    });
    onClose();
  };
  const clear = () => {
    actions.remove('attendance', id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <div className="flex gap-2">
          {current && (
            <Button variant="outline" onClick={clear}>
              {t('eduClearMark')}
            </Button>
          )}
          <Button className="flex-1" onClick={save} disabled={!status}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <div role="radiogroup" aria-label={t('eduAttendance')} className="mb-4 flex flex-wrap gap-2">
        {MARKS.map((m) => (
          <Chip key={m} selected={status === m} onClick={() => setStatus(m)}>
            {t(ATTENDANCE_KEY[m])}
          </Chip>
        ))}
      </div>
      {status && status !== 'present' && status !== 'holiday' && (
        <Input label={t('eduReason')} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      )}
    </Modal>
  );
};

// ---------- blanks ----------

export const blankAssessment = (childId: string, edu: Education, today: string, subjectId = ''): Assessment => ({
  id: newId(),
  childId,
  subjectId,
  academicYear: edu.profile?.academicYear ?? '',
  term: edu.profile?.currentTerm ?? edu.profile?.terms[0] ?? '',
  title: '',
  date: today,
  score: undefined as unknown as number,
  maxScore: 100,
});

export const blankAssignment = (childId: string, today: string): Assignment => ({
  id: newId(),
  childId,
  title: '',
  assignedDate: today,
  dueDate: today,
  status: 'not_started',
  priority: 'normal',
  fileIds: [],
});

export const blankEvent = (childId: string, today: string): SchoolEvent => ({ id: newId(), childId, kind: 'exam', title: '', date: today, remindDays: [7, 1] });

export const blankSubject = (childId: string, name = ''): Subject => ({ id: newId(), childId, name });

export const blankProfile = (childId: string, year: string): SchoolProfile => ({
  id: newId(),
  childId,
  schoolName: '',
  academicYear: year,
  terms: ['Term 1', 'Term 2'],
  gradingScale: [...STANDARD_GRADING_SCALE],
});
