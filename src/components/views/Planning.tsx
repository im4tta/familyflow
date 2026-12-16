import { todayISO } from '@shared/dates';
import { similarTrips } from '@shared/duplicates';
import type { TranslateFn, Trip } from '@shared/types';
import { Briefcase, Calendar, Check, Clock, Copy, Lightbulb, MapPin, Navigation, Plus, RotateCcw, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { deleteTrip, saveTrip } from '../../services/api';
import { newId } from '../../services/id';
import { directionsLink, mapEmbed, mapsLink } from '../../services/places';
import { PlacePicker } from '../PlacePicker';
import { confirmNotDuplicate, deleteWithUndo, useDiscardGuard } from '../safety';
import { toast } from '../Toast';
import {
  AddButton,
  Badge,
  Button,
  Card,
  DatePicker,
  DetailHeader,
  EmptyState,
  IconButton,
  IconTile,
  InfoList,
  Input,
  List,
  ListRow,
  Modal,
  PageHero,
  RadioGroup,
  Segmented,
  SheetActions,
  uiLocale,
} from '../UI';

interface Props {
  trips: Trip[];
  onAddTrip?: (trip: Trip) => void;
  onRefresh: () => void;
  isDark: boolean;
  t: TranslateFn;
}

export const PlanningView: React.FC<Props> = ({ trips, onRefresh, isDark, t }) => {
  const [activeTab, setActiveTab] = useState<'trips' | 'ideas'>('trips');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewingTrip, setViewingTrip] = useState<Trip | null>(null);
  const [formData, setFormData] = useState<Partial<Trip>>({
    status: 'Planning',
    todos: [],
    startDate: '',
    endDate: '',
  });

  // Local state for adding todos in modal
  const [newTodo, setNewTodo] = useState('');
  const [formErrors, setFormErrors] = useState<{ title?: string; endDate?: string }>({});
  const { guard: formGuard, markSaved } = useDiscardGuard(t, isModalOpen, formData);
  useEffect(() => {
    if (isModalOpen) setFormErrors({});
  }, [isModalOpen]);

  // Trips still to do first (soonest first); trips marked done go to their own list below.
  const upcomingTrips = trips.filter((t) => t.status !== 'Idea' && t.status !== 'Completed').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const doneTrips = trips.filter((t) => t.status === 'Completed').sort((a, b) => b.endDate.localeCompare(a.endDate));
  // Places from earlier trips, newest first, one per name: picking one again keeps its address and map point.
  const recentPlaces = useMemo(() => {
    const seen = new Set<string>();
    return [...trips]
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .filter((x) => x.location && !seen.has(x.location.toLowerCase()) && seen.add(x.location.toLowerCase()))
      .map((x) => ({ location: x.location, address: x.address, lat: x.lat, lng: x.lng }));
  }, [trips]);
  const ideas = trips.filter((t) => t.status === 'Idea');

  const handleEdit = (t: Trip) => {
    setEditingId(t.id);
    setFormData(t);
    setIsModalOpen(true);
  };

  const handleView = (t: Trip) => {
    setViewingTrip(t);
    setIsViewModalOpen(true);
  };

  const handleDuplicate = (t: Trip) => {
    setFormData({
      ...t,
      title: `${t.title} (Copy)`,
      status: 'Planning',
      startDate: todayISO(),
      endDate: todayISO(),
      todos: t.todos.map((todo) => ({ ...todo, done: false })),
    });
    setEditingId(null);
    setIsModalOpen(true);
  };

  const handleToggleTodo = async (trip: Trip, todoId: string) => {
    const updatedTodos = trip.todos.map((todo) => (todo.id === todoId ? { ...todo, done: !todo.done } : todo));
    const updatedTrip = { ...trip, todos: updatedTodos };

    // Update viewing state for immediate UI response
    if (viewingTrip?.id === trip.id) {
      setViewingTrip(updatedTrip);
    }

    await saveTrip(updatedTrip);
    onRefresh();
  };

  /** Mark a trip as done (it leaves the reminders and moves to Completed), or reopen it. */
  const handleSetDone = async (trip: Trip, done: boolean) => {
    const next: Trip = { ...trip, status: done ? 'Completed' : 'Planning' };
    try {
      await saveTrip(next);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
      return;
    }
    if (viewingTrip?.id === trip.id) setViewingTrip(next);
    toast(done ? t('planDoneToast') : t('planReopenToast'));
    onRefresh();
  };

  const handleSave = async () => {
    const errors: typeof formErrors = {};
    if (!formData.title?.trim()) errors.title = t('fieldRequired');
    if (formData.startDate && formData.endDate && formData.endDate < formData.startDate) errors.endDate = t('endBeforeStart');
    setFormErrors(errors);
    if (errors.title || errors.endDate || !formData.title) return;
    const trip: Trip = {
      id: editingId || newId(),
      title: formData.title,
      location: formData.location || '',
      startDate: formData.startDate || todayISO(),
      startTime: formData.startTime || '',
      endDate: formData.endDate || todayISO(),
      endTime: formData.endTime || '',
      status: (formData.status as any) || 'Planning',
      todos: formData.todos || [],
      address: formData.address,
      lat: formData.lat,
      lng: formData.lng,
    };
    const similar = similarTrips(trip, trips).map((x) => `${x.title} · ${x.startDate}`);
    if (!(await confirmNotDuplicate(t, similar))) return;
    try {
      await saveTrip(trip);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
      return;
    }
    toast(t('saved'));
    onRefresh();
    markSaved();
    setIsModalOpen(false);
    setFormData({ status: 'Planning', todos: [], startDate: '', endDate: '' });
    setEditingId(null);
  };

  const handleDelete = async (id: string) => {
    const trip = trips.find((x) => x.id === id);
    if (!trip) return;
    await deleteWithUndo(
      t,
      trip.title,
      async () => {
        setIsViewModalOpen(false);
        try {
          await deleteTrip(id);
        } catch (err) {
          toast(err instanceof Error ? err.message : t('networkError'), 'error');
          throw err;
        } finally {
          onRefresh();
        }
      },
      async () => {
        await saveTrip(trip);
        onRefresh();
      },
    );
  };

  const handlePromoteIdea = async (trip: Trip) => {
    await saveTrip({ ...trip, status: 'Planning', startDate: todayISO() });
    onRefresh();
    setActiveTab('trips');
  };

  const handleAddTodo = () => {
    if (!newTodo.trim()) return;
    const todo = {
      id: newId(),
      task: newTodo,
      done: false,
    };
    setFormData({
      ...formData,
      todos: [...(formData.todos || []), todo],
    });
    setNewTodo('');
  };

  const handleRemoveTodo = (todoId: string) => {
    setFormData({
      ...formData,
      todos: (formData.todos || []).filter((t) => t.id !== todoId),
    });
  };

  const openNew = (status: 'Planning' | 'Idea') => {
    setEditingId(null);
    setFormData({ todos: [], status, startDate: todayISO() });
    setIsModalOpen(true);
  };
  const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), opts);
  const statusColor = (s: string) => (s === 'Planning' ? 'yellow' : s === 'Upcoming' ? 'blue' : 'green');

  const renderTrip = (trip: Trip) => {
    const done = trip.todos.filter((x) => x.done).length;
    const finished = trip.status === 'Completed';
    return (
      <Card key={trip.id} onClick={() => handleView(trip)} className={finished ? 'opacity-70' : ''}>
        <div className="flex items-start gap-3">
          <div className="shrink-0 w-12 rounded-xl overflow-hidden text-center bg-slate-100 dark:bg-white/[0.07]">
            <div className="bg-primary text-on-primary text-caption font-semibold py-0.5">{day(trip.startDate, { month: 'short' })}</div>
            <div className="text-title tabular-nums text-slate-900 dark:text-white py-0.5">{day(trip.startDate, { day: 'numeric' })}</div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-headline text-slate-900 dark:text-white truncate">{trip.title}</p>
              <div className="flex shrink-0 items-center gap-1.5">
                <Badge color={statusColor(trip.status)}>{t(trip.status.toLowerCase())}</Badge>
                <button
                  type="button"
                  aria-label={finished ? t('planReopen') : t('planMarkDone')}
                  title={finished ? t('planReopen') : t('planMarkDone')}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSetDone(trip, !finished);
                  }}
                  className="size-7 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300 flex items-center justify-center transition active:scale-90 hover:text-emerald-600"
                >
                  {finished ? <RotateCcw size={14} /> : <Check size={15} strokeWidth={2.5} />}
                </button>
              </div>
            </div>
            <p className="text-footnote text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
              <MapPin size={14} className="shrink-0" /> {trip.location}
            </p>
            <p className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
              {day(trip.startDate, { weekday: 'short', day: 'numeric', month: 'short' })}
              {trip.startTime ? ` ${trip.startTime}` : ''} – {day(trip.endDate, { weekday: 'short', day: 'numeric', month: 'short' })}
            </p>
          </div>
        </div>
        {trip.todos.length > 0 && (
          <div className="mt-3 flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / trip.todos.length) * 100}%` }} />
            </div>
            <span className="text-caption text-slate-500 dark:text-slate-400 tabular-nums">
              {t('itinerary')} {done}/{trip.todos.length}
            </span>
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="space-y-5">
      <PageHero
        title={t('planning')}
        action={
          <AddButton
            text={t('add')}
            label={activeTab === 'trips' ? t('planTrip') : t('newIdea')}
            onClick={() => openNew(activeTab === 'trips' ? 'Planning' : 'Idea')}
          />
        }
      />
      <Segmented
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'trips' as const, label: t('trips') },
          { value: 'ideas' as const, label: t('ideas') },
        ]}
      />

      {activeTab === 'trips' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {upcomingTrips.map((trip) => renderTrip(trip))}
            {upcomingTrips.length === 0 && doneTrips.length === 0 && (
              <List className="md:col-span-2">
                <EmptyState
                  icon={<MapPin />}
                  title={t('noTrips')}
                  action={
                    <Button size="sm" icon={<Plus />} onClick={() => openNew('Planning')}>
                      {t('planTrip')}
                    </Button>
                  }
                />
              </List>
            )}
          </div>
          {doneTrips.length > 0 && (
            <section>
              <h2 className="px-1 mb-2 text-footnote font-medium text-slate-500 dark:text-slate-400">
                {t('completed')} · {doneTrips.length}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{doneTrips.map((trip) => renderTrip(trip))}</div>
            </section>
          )}
        </div>
      )}

      {activeTab === 'ideas' && (
        <List>
          {ideas.length === 0 && (
            <EmptyState
              icon={<Lightbulb />}
              title={t('ideas')}
              action={
                <Button size="sm" icon={<Plus />} onClick={() => openNew('Idea')}>
                  {t('newIdea')}
                </Button>
              }
            />
          )}
          {ideas.map((idea) => (
            <ListRow
              key={idea.id}
              onClick={() => handleEdit(idea)}
              chevron={false}
              leading={<IconTile icon={<Lightbulb />} tone="amber" />}
              title={idea.title}
              subtitle={idea.location}
              trailing={
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Sparkles />}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePromoteIdea(idea);
                  }}
                >
                  {t('makeItHappen')}
                </Button>
              }
            />
          ))}
        </List>
      )}

      {viewingTrip && (
        <Modal isOpen={isViewModalOpen} onClose={() => setIsViewModalOpen(false)} title={t('recordDetails')}>
          <DetailHeader
            icon={<MapPin />}
            tone="indigo"
            title={viewingTrip.title}
            subtitle={viewingTrip.location}
            badges={<Badge color={statusColor(viewingTrip.status)}>{t(viewingTrip.status.toLowerCase())}</Badge>}
          />
          <InfoList
            className="mb-4"
            items={[
              {
                label: t('start'),
                value: `${day(viewingTrip.startDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}${viewingTrip.startTime ? ` · ${viewingTrip.startTime}` : ''}`,
              },
              {
                label: t('end'),
                value: `${day(viewingTrip.endDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}${viewingTrip.endTime ? ` · ${viewingTrip.endTime}` : ''}`,
              },
            ]}
          />
          {viewingTrip.location && (
            <div className="mb-4 rounded-2xl overflow-hidden bg-slate-100 dark:bg-white/5">
              <iframe
                title={viewingTrip.location}
                width="100%"
                className="h-48 block"
                style={{ border: 0, filter: isDark ? 'invert(90%) hue-rotate(180deg) brightness(0.85)' : 'none' }}
                loading="lazy"
                allowFullScreen
                src={mapEmbed(viewingTrip)}
              />
              {viewingTrip.address && <p className="px-3.5 pt-3 text-footnote text-slate-600 dark:text-slate-300">{viewingTrip.address}</p>}
              <div className="grid grid-cols-2 gap-2 p-3">
                <a
                  href={mapsLink(viewingTrip)}
                  target="_blank"
                  rel="noreferrer"
                  className="pop inline-flex items-center justify-center gap-2 h-11 rounded-full bg-raised text-ink dark:text-white text-body font-semibold"
                >
                  <MapPin size={18} /> {t('openInMaps')}
                </a>
                <a
                  href={directionsLink(viewingTrip)}
                  target="_blank"
                  rel="noreferrer"
                  className="pop inline-flex items-center justify-center gap-2 h-11 rounded-full bg-fill text-on-fill text-body font-semibold"
                >
                  <Navigation size={18} /> {t('directions')}
                </a>
              </div>
            </div>
          )}
          <p className="text-footnote font-medium text-slate-500 dark:text-slate-400 mb-2 px-1">{t('tasks')}</p>
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.04] divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            {viewingTrip.todos.map((task) => (
              <button
                type="button"
                key={task.id}
                aria-pressed={task.done}
                onClick={() => handleToggleTodo(viewingTrip, task.id)}
                className="w-full text-left flex items-center gap-3 px-4 min-h-[48px] active:bg-slate-100 dark:active:bg-white/5"
              >
                <span
                  className={`size-[22px] shrink-0 rounded-full border-2 flex items-center justify-center transition ${task.done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-edge dark:border-edge-dark'}`}
                >
                  {task.done && <Check size={13} strokeWidth={3} />}
                </span>
                <span className={`text-body ${task.done ? 'text-slate-500 dark:text-slate-400 line-through' : 'text-slate-900 dark:text-white'}`}>
                  {task.task}
                </span>
              </button>
            ))}
            {viewingTrip.todos.length === 0 && <p className="text-footnote text-slate-500 dark:text-slate-400 text-center py-4">{t('noTasks')}</p>}
          </div>
          {viewingTrip.status !== 'Idea' && (
            <Button
              variant={viewingTrip.status === 'Completed' ? 'outline' : 'primary'}
              size="lg"
              className="mt-4 w-full"
              icon={viewingTrip.status === 'Completed' ? <RotateCcw /> : <Check />}
              onClick={() => {
                handleSetDone(viewingTrip, viewingTrip.status !== 'Completed');
                setIsViewModalOpen(false);
              }}
            >
              {viewingTrip.status === 'Completed' ? t('planReopen') : t('planMarkDone')}
            </Button>
          )}
          <SheetActions
            editLabel={t('edit')}
            deleteLabel={t('delete')}
            onEdit={() => {
              setIsViewModalOpen(false);
              handleEdit(viewingTrip);
            }}
            onDelete={() => {
              setIsViewModalOpen(false);
              handleDelete(viewingTrip.id);
            }}
          >
            <Button
              variant="outline"
              size="lg"
              className="col-span-2"
              icon={<Copy />}
              onClick={() => {
                setIsViewModalOpen(false);
                handleDuplicate(viewingTrip);
              }}
            >
              {t('duplicate')}
            </Button>
          </SheetActions>
        </Modal>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        guard={formGuard}
        title={editingId ? t('editPlan') : activeTab === 'trips' ? t('planTrip') : t('newIdea')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSave}>
            {editingId ? t('update') : t('create')}
          </Button>
        }
      >
        <div>
          <Input
            label={t('title')}
            icon={<Lightbulb size={16} />}
            value={formData.title || ''}
            error={formErrors.title}
            onChange={(e) => {
              setFormData({ ...formData, title: e.target.value });
              if (formErrors.title) setFormErrors({ ...formErrors, title: undefined });
            }}
            autoFocus
          />
          <PlacePicker
            label={t('location')}
            value={{ location: formData.location || '', address: formData.address, lat: formData.lat, lng: formData.lng }}
            onChange={(place) => setFormData((prev) => ({ ...prev, ...place }))}
            recent={recentPlaces}
            t={t}
          />

          {activeTab === 'trips' && (
            <div>
              <div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <DatePicker
                      label={t('start')}
                      icon={<Calendar size={16} />}
                      value={formData.startDate || ''}
                      onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    />
                    <Input
                      label={t('time')}
                      type="time"
                      icon={<Clock size={16} />}
                      value={formData.startTime || ''}
                      onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                    />
                  </div>
                  <div>
                    <DatePicker
                      label={t('end')}
                      icon={<Calendar size={16} />}
                      error={formErrors.endDate}
                      value={formData.endDate || ''}
                      onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    />
                    <Input
                      label={t('time')}
                      type="time"
                      icon={<Clock size={16} />}
                      value={formData.endTime || ''}
                      onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="mb-4">
                <span className="block text-footnote font-medium text-slate-600 dark:text-slate-300 mb-1.5">{t('tasks')}</span>
                <div className="flex gap-2 mb-2">
                  <input
                    className="flex-1 min-w-0 px-3.5 min-h-[44px] rounded-xl bg-slate-100 dark:bg-white/[0.07] border border-transparent text-base focus:outline-none focus:bg-white dark:focus:bg-white/10 focus:border-primary"
                    placeholder={t('addTask')}
                    aria-label={t('tasks')}
                    value={newTodo}
                    onChange={(e) => setNewTodo(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddTodo()}
                  />
                  <IconButton label={t('addTask')} icon={<Plus />} variant="tinted" onClick={handleAddTodo} />
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-white/[0.04] divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {formData.todos?.map((todo) => (
                    <div key={todo.id} className="flex justify-between items-center pl-4 pr-1 min-h-[44px]">
                      <span className="text-body text-slate-900 dark:text-white">{todo.task}</span>
                      <IconButton label={t('delete')} icon={<X />} size="sm" onClick={() => handleRemoveTodo(todo.id)} />
                    </div>
                  ))}
                  {(!formData.todos || formData.todos.length === 0) && (
                    <p className="text-footnote text-slate-500 dark:text-slate-400 text-center py-3">{t('noTasks')}</p>
                  )}
                </div>
              </div>

              <RadioGroup
                label={t('status')}
                options={[
                  { value: 'Planning', label: t('planning'), icon: <Briefcase size={14} /> },
                  { value: 'Upcoming', label: t('upcoming'), icon: <Clock size={14} /> },
                  { value: 'Completed', label: t('completed'), icon: <Check size={14} /> },
                ]}
                value={formData.status || 'Planning'}
                onChange={(v) => setFormData({ ...formData, status: v })}
              />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
