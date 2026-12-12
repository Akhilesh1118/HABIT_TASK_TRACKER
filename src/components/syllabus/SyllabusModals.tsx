import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Plus,
  Calendar,
  BookOpen,
  Sparkles,
  Layers,
  FileText,
  Upload,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { SYLLABUS_TEMPLATES } from '../../utils/syllabusTemplates';
import type {
  SyllabusPlan,
  SyllabusSubject,
  SyllabusChapter,
  SyllabusTopic,
  TopicStatus,
  TopicDifficulty,
} from '../../types';
import {
  isValidDateKey,
  type ScheduleTopicTaskPayload,
  type ScheduleTopicResult,
} from '../../utils/scheduleTopicTask';

const PRESET_ICONS = ['📐', '🧩', '📖', '🌍', '💻', '🔬', '⚡', '⚖️', '🏛️', '📊', '🧪', '🎯', '📚', '🧠'];
const PRESET_COLORS = [
  '#10b981', // Emerald
  '#3b82f6', // Blue
  '#8b5cf6', // Violet
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#6366f1', // Indigo
  '#ef4444', // Red
  '#14b8a6', // Teal
  '#f97316', // Orange
];

// ==========================================
// 1. PLAN MODAL (Create / Edit Plan)
// ==========================================
interface PlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    title: string;
    description?: string;
    targetExam?: string;
    examDate?: string;
    isDefault?: boolean;
  }) => void;
  editingPlan?: SyllabusPlan | null;
}

export const PlanModal: React.FC<PlanModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingPlan,
}) => {
  const [title, setTitle] = useState(editingPlan?.title || '');
  const [description, setDescription] = useState(editingPlan?.description || '');
  const [targetExam, setTargetExam] = useState(editingPlan?.targetExam || '');
  const [examDate, setExamDate] = useState(editingPlan?.examDate || '');
  const [isDefault, setIsDefault] = useState(editingPlan?.isDefault ?? true);
  const [error, setError] = useState('');

  React.useEffect(() => {
    if (isOpen) {
      setTitle(editingPlan?.title || '');
      setDescription(editingPlan?.description || '');
      setTargetExam(editingPlan?.targetExam || '');
      setExamDate(editingPlan?.examDate || '');
      setIsDefault(editingPlan?.isDefault ?? true);
      setError('');
    }
  }, [isOpen, editingPlan]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Syllabus title is required');
      return;
    }
    setError('');
    onSave({
      id: editingPlan?.id,
      title: title.trim(),
      description: description.trim(),
      targetExam: targetExam.trim(),
      examDate: examDate || undefined,
      isDefault,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100 overflow-hidden">
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {editingPlan ? 'Edit Syllabus Plan' : 'Create New Syllabus Plan'}
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Organize competitive exams, university degrees or self-study
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Plan Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. SSC CGL 2026, UPSC CSE, B.Tech Sem 6..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Target Exam / Field
              </label>
              <input
                type="text"
                value={targetExam}
                onChange={(e) => setTargetExam(e.target.value)}
                placeholder="e.g. SSC, UPSC, GATE, University"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Exam / Target Date
              </label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Description / Notes
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key notes, target score or exam strategy..."
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm resize-none"
            />
          </div>

          <div className="flex items-center space-x-2 pt-1">
            <input
              type="checkbox"
              id="plan-is-default-checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="w-4 h-4 rounded-md text-emerald-600 focus:ring-emerald-500 border-stone-300 dark:border-stone-700"
            />
            <label htmlFor="plan-is-default-checkbox" className="font-medium text-stone-700 dark:text-stone-300 cursor-pointer">
              Set as primary default syllabus plan
            </label>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer"
            >
              {editingPlan ? 'Save Changes' : 'Create Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==========================================
// 2. SUBJECT MODAL (Create / Edit Subject)
// ==========================================
interface SubjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    description?: string;
    icon?: string;
    color?: string;
  }) => void;
  editingSubject?: SyllabusSubject | null;
}

export const SubjectModal: React.FC<SubjectModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingSubject,
}) => {
  const [name, setName] = useState(editingSubject?.name || '');
  const [description, setDescription] = useState(editingSubject?.description || '');
  const [icon, setIcon] = useState(editingSubject?.icon || '📚');
  const [color, setColor] = useState(editingSubject?.color || '#10b981');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(editingSubject?.name || '');
      setDescription(editingSubject?.description || '');
      setIcon(editingSubject?.icon || '📚');
      setColor(editingSubject?.color || '#10b981');
      setError('');
    } else {
      setName('');
      setDescription('');
      setIcon('📚');
      setColor('#10b981');
      setError('');
    }
  }, [isOpen, editingSubject]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Subject name is required');
      return;
    }
    setError('');
    onSave({
      id: editingSubject?.id,
      name: name.trim(),
      description: description.trim(),
      icon,
      color,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100">
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-2.5">
            <span className="text-2xl p-2 rounded-2xl bg-stone-100 dark:bg-stone-800">{icon}</span>
            <div>
              <h3 className="font-bold text-base">
                {editingSubject ? 'Edit Subject' : 'Add New Subject'}
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Customizable for any exam or course
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Subject Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Quantitative Aptitude, English, Data Structures..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              required
            />
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Description / Syllabus Scope
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Arithmetic, Advanced Math, Tier 1 & Tier 2"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1.5 text-stone-700 dark:text-stone-300">
              Choose Icon
            </label>
            <div className="flex flex-wrap gap-2">
              {PRESET_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setIcon(emoji)}
                  className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center border transition-all cursor-pointer ${
                    icon === emoji
                      ? 'border-emerald-500 bg-emerald-500/10 scale-110 shadow-xs'
                      : 'border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1.5 text-stone-700 dark:text-stone-300">
              Theme Color
            </label>
            <div className="flex flex-wrap gap-2.5 items-center">
              {PRESET_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  className={`w-7 h-7 rounded-full transition-all cursor-pointer ${
                    color === hex ? 'ring-3 ring-offset-2 ring-emerald-500 scale-110' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer"
            >
              {editingSubject ? 'Save Changes' : 'Add Subject'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==========================================
// 3. CHAPTER MODAL (Create / Edit Chapter)
// ==========================================
interface ChapterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: { id?: string; name: string; description?: string }) => void;
  editingChapter?: SyllabusChapter | null;
  subjectName?: string;
}

export const ChapterModal: React.FC<ChapterModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingChapter,
  subjectName,
}) => {
  const [name, setName] = useState(editingChapter?.name || '');
  const [description, setDescription] = useState(editingChapter?.description || '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(editingChapter?.name || '');
      setDescription(editingChapter?.description || '');
      setError('');
    } else {
      setName('');
      setDescription('');
      setError('');
    }
  }, [isOpen, editingChapter]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Chapter name is required');
      return;
    }
    setError('');
    onSave({
      id: editingChapter?.id,
      name: name.trim(),
      description: description.trim(),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100">
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-2.5">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {editingChapter ? 'Edit Chapter' : 'Add Chapter'}
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {subjectName ? `Under ${subjectName}` : 'Module unit'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Chapter Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Percentage, Syllogism, Modern History..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              required
            />
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Description / Notes
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key concepts, formula sheets or scope..."
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm resize-none"
            />
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer"
            >
              {editingChapter ? 'Save Changes' : 'Add Chapter'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==========================================
// 4. TOPIC MODAL (Create / Edit Topic)
// ==========================================
export interface TopicFormState {
  name: string;
  status: TopicStatus;
  difficulty: TopicDifficulty;
  notes: string;
  targetDate: string;
  subtopicsText: string;
}

export function getInitialTopicFormState(editingTopic?: SyllabusTopic | null): TopicFormState {
  if (!editingTopic) {
    return {
      name: '',
      status: 'not_started',
      difficulty: 'medium',
      notes: '',
      targetDate: '',
      subtopicsText: '',
    };
  }
  return {
    name: editingTopic.name || '',
    status: editingTopic.status || 'not_started',
    difficulty: editingTopic.difficulty || 'medium',
    notes: editingTopic.notes || '',
    targetDate: editingTopic.targetDate || '',
    subtopicsText: (editingTopic.subtopics || []).join('\n'),
  };
}

export type TopicSaveResult = { success: boolean; error?: string | null } | void;

interface TopicModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    status: TopicStatus;
    difficulty: TopicDifficulty;
    notes?: string;
    targetDate?: string;
    subtopics?: string[];
  }) => TopicSaveResult | Promise<TopicSaveResult>;
  editingTopic?: SyllabusTopic | null;
  chapterName?: string;
}

export const TopicModal: React.FC<TopicModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingTopic,
  chapterName,
}) => {
  const initial = getInitialTopicFormState(editingTopic);
  const [name, setName] = useState(initial.name);
  const [status, setStatus] = useState<TopicStatus>(initial.status);
  const [difficulty, setDifficulty] = useState<TopicDifficulty>(initial.difficulty);
  const [notes, setNotes] = useState(initial.notes);
  const [targetDate, setTargetDate] = useState(initial.targetDate);
  const [subtopicsText, setSubtopicsText] = useState(initial.subtopicsText);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetFormTo = (topic?: SyllabusTopic | null) => {
    const next = getInitialTopicFormState(topic);
    setName(next.name);
    setStatus(next.status);
    setDifficulty(next.difficulty);
    setNotes(next.notes);
    setTargetDate(next.targetDate);
    setSubtopicsText(next.subtopicsText);
    setError('');
    setIsSubmitting(false);
  };

  useEffect(() => {
    if (isOpen) {
      resetFormTo(editingTopic);
    } else {
      resetFormTo(null);
    }
  }, [isOpen, editingTopic]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isSubmitting) return;
    resetFormTo(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!name.trim()) {
      setError('Topic name is required');
      return;
    }
    setError('');
    setIsSubmitting(true);

    const subtopics = subtopicsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const result = await onSave({
        id: editingTopic?.id,
        name: name.trim(),
        status,
        difficulty,
        notes: notes.trim(),
        targetDate: targetDate || undefined,
        subtopics,
      });

      if (result && result.success === false) {
        // Preserve all typed user input on failed submission so nothing is silently discarded
        setError(result.error || 'Could not save topic. Please review your entries and retry.');
        setIsSubmitting(false);
        return;
      }

      // Only reset and close AFTER confirmed successful save
      resetFormTo(null);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not save topic. Please retry.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">
                {editingTopic ? 'Edit Topic' : 'Add New Topic'}
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {chapterName ? `In ${chapterName}` : 'Granular learning objective'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Topic Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fraction Conversions, Articles 12-35, Syllogisms..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TopicStatus)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              >
                <option value="not_started">⚪ Not Started</option>
                <option value="in_progress">🟡 In Progress</option>
                <option value="completed">🟢 Completed</option>
                <option value="needs_revision">🔴 Needs Revision</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Difficulty Level
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as TopicDifficulty)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              >
                <option value="easy">🟢 Easy (Foundational)</option>
                <option value="medium">🟡 Medium (Standard)</option>
                <option value="hard">🔴 Hard (Advanced / High Weightage)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Optional Target Completion Date
            </label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Subtopics / Checkpoints (one per line)
            </label>
            <textarea
              value={subtopicsText}
              onChange={(e) => setSubtopicsText(e.target.value)}
              placeholder="e.g.&#10;Key definition&#10;Sample problem set&#10;Previous year question"
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm font-mono resize-none"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Personal Study Notes &amp; Formulas
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Short formulas, memory tricks, or textbook references..."
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm resize-none"
            />
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : editingTopic ? 'Save Changes' : 'Add Topic'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==========================================
// 5. SCHEDULE TOPIC MODAL (Phase 5: Connect with Tasks)
// ==========================================
interface ScheduleTopicModalProps {
  isOpen: boolean;
  onClose: () => void;
  topic: SyllabusTopic | null;
  subjectName: string;
  planId: string;
  todayDate: string;
  onSchedule: (
    taskData: ScheduleTopicTaskPayload
  ) => ScheduleTopicResult | Promise<ScheduleTopicResult> | void;
}

export const ScheduleTopicModal: React.FC<ScheduleTopicModalProps> = ({
  isOpen,
  onClose,
  topic,
  subjectName,
  planId,
  todayDate,
  onSchedule,
}) => {
  const defaultTaskTitle = topic ? `Study ${topic.name} (${subjectName})` : '';
  const [date, setDate] = useState(todayDate);
  const [duration, setDuration] = useState(45);
  const [customTitle, setCustomTitle] = useState(defaultTaskTitle);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && topic) {
      const initialDate =
        topic.targetDate && isValidDateKey(topic.targetDate) ? topic.targetDate : todayDate;
      setDate(initialDate);
      setDuration(45);
      setCustomTitle(`Study ${topic.name} (${subjectName})`);
      setIsSubmitting(false);
      setSubmitError(null);
    }
  }, [isOpen, topic, subjectName, todayDate]);

  if (!isOpen || !topic) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedDate = date.trim();
    if (!isValidDateKey(trimmedDate)) {
      setSubmitError('Please select a valid schedule date.');
      return;
    }

    if (!Number.isFinite(duration) || duration <= 0) {
      setSubmitError('Please choose a valid target study duration.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await onSchedule({
        title: customTitle.trim() || defaultTaskTitle,
        category: subjectName || 'SSC CGL',
        date: trimmedDate,
        durationMinutes: duration,
        description: topic.notes || `Targeted study for syllabus topic: ${topic.name}`,
        isStudySession: true,
        studySubject: subjectName,
        studyTopic: topic.name,
        syllabusTopicId: topic.id,
        syllabusPlanId: planId,
      });

      if (result && result.ok === false) {
        setSubmitError(result.error || 'Could not schedule this topic. Please try again.');
        setIsSubmitting(false);
        return;
      }

      setIsSubmitting(false);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not schedule this topic. Please try again.'
      );
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl p-6 text-stone-900 dark:text-stone-100">
        <div className="flex items-center justify-between pb-4 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center space-x-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Schedule Topic as Daily Task</h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Connects directly to your daily execution plan
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-600 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {submitError && (
            <div
              role="alert"
              className="flex items-start space-x-2 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span className="text-xs leading-relaxed">{submitError}</span>
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
              Task Title
            </label>
            <input
              type="text"
              value={customTitle}
              onChange={(e) => {
                setCustomTitle(e.target.value);
                if (submitError) setSubmitError(null);
              }}
              placeholder={defaultTaskTitle}
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Schedule Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
                required
              />
            </div>
            <div>
              <label className="block font-semibold mb-1 text-stone-700 dark:text-stone-300">
                Target Study Duration
              </label>
              <select
                value={duration}
                onChange={(e) => {
                  setDuration(parseInt(e.target.value, 10));
                  if (submitError) setSubmitError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:ring-2 focus:ring-emerald-500 focus:outline-hidden text-sm"
              >
                <option value={25}>25 min (Quick sprint)</option>
                <option value={45}>45 min (Standard session)</option>
                <option value={60}>60 min (1 hour)</option>
                <option value={90}>90 min (Deep work block)</option>
                <option value={120}>120 min (2 hours)</option>
              </select>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 space-y-1">
            <div className="flex items-center space-x-1.5 font-bold">
              <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Automatic Focus Mode Synchronization</span>
            </div>
            <p className="text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-400">
              Completing this task or running a Focus session on it will automatically record study time
              against <strong>{topic.name}</strong> in your syllabus.
            </p>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center space-x-1.5"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{isSubmitting ? 'Scheduling...' : 'Add to Schedule'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ==========================================
// 6. TEMPLATE PICKER MODAL
// ==========================================
interface TemplatePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (
    templateId: string,
    customTitle?: string,
    options?: { clientRequestId: string }
  ) => Promise<{ success: boolean; error?: string | null } | void> | void;
}

function createTemplateRequestId(templateId: string): string {
  return `req_tpl_${templateId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const TemplatePickerModal: React.FC<TemplatePickerModalProps> = ({
  isOpen,
  onClose,
  onSelectTemplate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(SYLLABUS_TEMPLATES[0]?.id || '');
  const [customTitle, setCustomTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const requestIdRef = useRef<string>(createTemplateRequestId(SYLLABUS_TEMPLATES[0]?.id || 'default'));

  useEffect(() => {
    if (isOpen) {
      setIsSubmitting(false);
      setSubmitError(null);
      requestIdRef.current = createTemplateRequestId(selectedTemplateId || SYLLABUS_TEMPLATES[0]?.id || 'default');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const activeTemplate = SYLLABUS_TEMPLATES.find((t) => t.id === selectedTemplateId) || SYLLABUS_TEMPLATES[0];

  const handleTemplateSelect = (tplId: string, tplTitle: string) => {
    if (isSubmitting) return;
    setSelectedTemplateId(tplId);
    setCustomTitle(tplTitle);
    setSubmitError(null);
    requestIdRef.current = createTemplateRequestId(tplId);
  };

  const handleTitleChange = (value: string) => {
    setCustomTitle(value);
    setSubmitError(null);
    requestIdRef.current = createTemplateRequestId(activeTemplate?.id || 'default');
  };

  const handleApply = async () => {
    if (!activeTemplate || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const result = await onSelectTemplate(
        activeTemplate.id,
        customTitle.trim() || undefined,
        { clientRequestId: requestIdRef.current }
      );
      if (result && typeof result === 'object' && 'success' in result) {
        if (result.success) {
          onClose();
        } else {
          // Keep modal open and preserve requestIdRef so retrying deduplicates safely on the server
          setSubmitError(
            result.error || 'Unable to save this syllabus template right now. Please try again.'
          );
        }
      } else {
        onClose();
      }
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to save this syllabus template right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
                Choose a Syllabus Template
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Instantly import a pre-structured, zero-progress syllabus plan for your exam
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Templates Grid */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {SYLLABUS_TEMPLATES.map((tpl) => {
              const isSelected = tpl.id === selectedTemplateId;
              return (
                <div
                  key={tpl.id}
                  onClick={() => handleTemplateSelect(tpl.id, tpl.title)}
                  className={`p-4 rounded-2xl border text-left cursor-pointer transition-all duration-150 ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'border-stone-200/90 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 bg-stone-50/50 dark:bg-stone-850/50'
                  } ${isSubmitting ? 'pointer-events-none opacity-75' : ''}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-2xl">{tpl.icon}</span>
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                      {tpl.targetExam}
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-stone-900 dark:text-stone-100">
                    {tpl.title}
                  </h4>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 line-clamp-2 leading-relaxed">
                    {tpl.description}
                  </p>
                  <div className="flex items-center space-x-3 mt-3 pt-2.5 border-t border-stone-200/60 dark:border-stone-800 text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                    <span>{tpl.subjectsCount} Subjects</span>
                    <span>•</span>
                    <span>{tpl.topicsCount}+ Core Topics</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Template Details & Custom Title */}
          {activeTemplate && (
            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-850 border border-stone-200/80 dark:border-stone-800 space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                  Plan Title (Optional custom title):
                </label>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={customTitle || activeTemplate.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder={activeTemplate.title}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 text-sm font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500 disabled:opacity-60"
                />
              </div>

              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block mb-1.5">
                  Subjects Included in this Template:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeTemplate.subjects.map((sub, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200"
                    >
                      <span>{sub.icon}</span>
                      <span>{sub.name}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-stone-500 dark:text-stone-400 bg-emerald-500/10 p-2.5 rounded-xl border border-emerald-500/20 text-emerald-800 dark:text-emerald-300">
                ✨ <strong>Zero-State Guarantee:</strong> All topics will be initialized as <em>Not Started</em> with 0 focus study minutes and 0 revisions recorded.
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800 shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleApply()}
            className="px-5 py-2.5 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center space-x-1.5 text-xs"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Template...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Use This Template</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 7. IMPORT SYLLABUS MODAL
// ==========================================
interface ImportSyllabusModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (data: Partial<SyllabusPlan>) => void;
}

export const ImportSyllabusModal: React.FC<ImportSyllabusModalProps> = ({
  isOpen,
  onClose,
  onImport,
}) => {
  const [importText, setImportText] = useState('');
  const [importFormat, setImportFormat] = useState<'json' | 'outline'>('json');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const sampleJson = JSON.stringify(
    {
      title: 'Competitive Exam Syllabus 2026',
      targetExam: 'Competitive Exam',
      description: 'Imported personalized syllabus plan',
      subjects: [
        {
          name: 'Core Concepts',
          description: 'Fundamental subject modules',
          icon: '📐',
          color: '#10b981',
          chapters: [
            {
              name: 'Chapter 1: Foundations',
              description: 'Basics and introduction',
              topics: [
                { name: 'Introduction to Theory', difficulty: 'easy' },
                { name: 'Practical Applications', difficulty: 'medium' },
              ],
            },
          ],
        },
      ],
    },
    null,
    2
  );

  const handleLoadSample = () => {
    setImportFormat('json');
    setImportText(sampleJson);
    setErrorMsg(null);
  };

  const handleParseAndImport = () => {
    setErrorMsg(null);
    if (!importText.trim()) {
      setErrorMsg('Please paste JSON or outline content to import.');
      return;
    }

    try {
      if (importFormat === 'json') {
        const parsed = JSON.parse(importText);
        if (!parsed.title || !parsed.title.trim()) {
          setErrorMsg('Invalid syllabus format: missing "title" property.');
          return;
        }
        onImport(parsed);
        onClose();
      } else {
        // Outline Parser (Format: Subject:, Chapter:, - Topic)
        const lines = importText.split('\n');
        let title = 'Imported Custom Syllabus';
        let targetExam = 'Custom Exam';
        const subjects: any[] = [];
        let currentSubject: any = null;
        let currentChapter: any = null;

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          if (line.toLowerCase().startsWith('title:')) {
            title = line.replace(/^title:/i, '').trim();
          } else if (line.toLowerCase().startsWith('exam:')) {
            targetExam = line.replace(/^exam:/i, '').trim();
          } else if (line.toLowerCase().startsWith('subject:')) {
            const subName = line.replace(/^subject:/i, '').trim();
            currentSubject = {
              name: subName,
              icon: '📚',
              color: '#10b981',
              chapters: [],
            };
            subjects.push(currentSubject);
            currentChapter = null;
          } else if (line.toLowerCase().startsWith('chapter:')) {
            const chapName = line.replace(/^chapter:/i, '').trim();
            if (!currentSubject) {
              currentSubject = { name: 'General Subject', icon: '📚', color: '#10b981', chapters: [] };
              subjects.push(currentSubject);
            }
            currentChapter = { name: chapName, topics: [] };
            currentSubject.chapters.push(currentChapter);
          } else if (line.startsWith('-') || line.startsWith('*')) {
            const topicName = line.replace(/^[-*]\s*/, '').trim();
            if (!currentSubject) {
              currentSubject = { name: 'General Subject', icon: '📚', color: '#10b981', chapters: [] };
              subjects.push(currentSubject);
            }
            if (!currentChapter) {
              currentChapter = { name: 'Core Topics', topics: [] };
              currentSubject.chapters.push(currentChapter);
            }
            currentChapter.topics.push({ name: topicName, difficulty: 'medium' });
          }
        }

        if (subjects.length === 0) {
          setErrorMsg('No subjects found in outline. Format with "Subject: Name", "Chapter: Name", and "- Topic".');
          return;
        }

        onImport({ title, targetExam, subjects });
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(`JSON Parse Error: ${err.message || 'Invalid format'}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl max-w-xl w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
                Import Syllabus
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Import from structured JSON or text outline with zero initial progress
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Selector */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-1.5 bg-stone-100 dark:bg-stone-800 p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setImportFormat('json')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                importFormat === 'json'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 dark:text-stone-400'
              }`}
            >
              JSON Format
            </button>
            <button
              type="button"
              onClick={() => setImportFormat('outline')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                importFormat === 'outline'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-500 dark:text-stone-400'
              }`}
            >
              Outline Format
            </button>
          </div>

          <button
            type="button"
            onClick={handleLoadSample}
            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            Load Sample
          </button>
        </div>

        {/* Text Area */}
        <div className="flex-1 space-y-2">
          <textarea
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setErrorMsg(null);
            }}
            rows={10}
            placeholder={
              importFormat === 'json'
                ? '{\n  "title": "My Syllabus",\n  "subjects": [...]\n}'
                : 'Title: Computer Science 2026\nExam: GATE\n\nSubject: Algorithms\nChapter: Sorting\n- Quick Sort\n- Merge Sort\n\nSubject: Operating Systems\nChapter: Processes\n- Threads\n- Semaphores'
            }
            className="w-full px-3.5 py-2.5 rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-850 font-mono text-xs text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 resize-none h-60"
          />

          {errorMsg && (
            <p className="text-xs text-red-500 font-semibold bg-red-500/10 p-2.5 rounded-xl border border-red-500/20">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-2 pt-3 border-t border-stone-100 dark:border-stone-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleParseAndImport}
            className="px-5 py-2.5 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/20 active:scale-95 transition-all cursor-pointer flex items-center space-x-1.5 text-xs"
          >
            <Upload className="w-4 h-4" />
            <span>Import & Initialize</span>
          </button>
        </div>
      </div>
    </div>
  );
};

