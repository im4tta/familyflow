import { ageOn, formatAge } from '@shared/age';
import { todayISO } from '@shared/dates';
import { similarCaregivers } from '@shared/duplicates';
import type { Caregiver, TranslateFn, User } from '@shared/types';
import { Activity, Camera, Eye, HeartPulse, Lock, Mail, Phone, Plus, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useDeleteCaregiver, useSaveCaregiver } from '../../hooks';
import { newId } from '../../services/id';
import { processImageUpload } from '../../services/imageUpload';
import { confirmNotDuplicate, deleteWithUndo, useDiscardGuard } from '../safety';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Badge, Button, Combobox, DatePicker, IconTile, InfoList, Input, List, ListRow, Modal, PageHero, RadioGroup, SheetActions, uniqueStrings } from '../UI';

interface Props {
  caregivers: Caregiver[];
  user?: User;
  t: TranslateFn;
  onNavigate: (category: any) => void;
}

/** The translation key of each access level (the stored values are PascalCase, the keys are camelCase). */
const ACCESS_KEY: Record<Caregiver['accessLevel'], string> = { Full: 'full', Limited: 'limited', ViewOnly: 'viewOnly' };

export const CaregiversView: React.FC<Props> = ({ caregivers, user, t, onNavigate }) => {
  const saveCaregiverMutation = useSaveCaregiver();
  const deleteCaregiverMutation = useDeleteCaregiver();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [viewingMember, setViewingMember] = useState<Caregiver | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Partial<Caregiver>>({
    role: 'Parent',
    accessLevel: 'ViewOnly',
  });
  const [formErrors, setFormErrors] = useState<{ name?: string; email?: string }>({});
  const { guard: formGuard, markSaved } = useDiscardGuard(t, isModalOpen, formData);
  useEffect(() => {
    if (isModalOpen) setFormErrors({});
  }, [isModalOpen]);

  // Same doctor tends to be entered for multiple family members — offer past entries
  // instead of retyping so "Dr. Sok" and "dr sok" don't end up as two different names.
  const doctorSuggestions = useMemo(() => uniqueStrings(caregivers.map((c) => c.doctorName)), [caregivers]);

  const handleEdit = (c: Caregiver) => {
    setEditingId(c.id);
    setFormData(c);
    setIsModalOpen(true);
  };

  const handleViewProfile = (c: Caregiver) => {
    setViewingMember(c);
    setIsProfileModalOpen(true);
  };

  const handleSave = async () => {
    const errors: typeof formErrors = {};
    if (!formData.name?.trim()) errors.name = t('fieldRequired');
    if (formData.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) errors.email = t('emailInvalid');
    setFormErrors(errors);
    if (errors.name || errors.email || !formData.name) return;
    const member: Caregiver = {
      id: editingId || newId(),
      name: formData.name,
      role: (formData.role as Caregiver['role']) || 'Parent',
      phone: formData.phone || '',
      email: formData.email || '',
      accessLevel: (formData.accessLevel as Caregiver['accessLevel']) || 'ViewOnly',
      lastActive: editingId ? formData.lastActive || 'Today' : 'Invited',
      photoUrl: formData.photoUrl,
      dateOfBirth: formData.dateOfBirth || '',
      bloodType: formData.bloodType || '',
      allergies: formData.allergies || '',
      doctorName: formData.doctorName || '',
    };
    const similar = similarCaregivers(member, caregivers).map((c) => c.name);
    if (!(await confirmNotDuplicate(t, similar))) return;
    markSaved();
    saveCaregiverMutation.mutate(member);
    toast(t('saved'));
    setIsModalOpen(false);
    setFormData({ role: 'Parent', accessLevel: 'ViewOnly' });
    setEditingId(null);
  };

  const handleDelete = async (id: string) => {
    const member = caregivers.find((c) => c.id === id);
    if (!member) return;
    await deleteWithUndo(
      t,
      member.name,
      () => {
        setIsProfileModalOpen(false);
        return deleteCaregiverMutation.mutateAsync(id);
      },
      () => saveCaregiverMutation.mutateAsync(member),
    );
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressedDataUrl = await processImageUpload(file, { maxDimension: 600, quality: 0.7 });
      setFormData((prev) => ({ ...prev, photoUrl: compressedDataUrl }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process that image.', 'error');
    }
  };

  const calculateAge = (dob?: string) => {
    const age = ageOn(dob, todayISO());
    return age ? formatAge(age, t) : null;
  };

  const isAdmin = user?.role === 'Admin';
  return (
    <div className="space-y-5">
      <PageHero
        title={t('caregivers')}
        subtitle={t('manageAccess')}
        action={
          isAdmin ? (
            <Button
              size="sm"
              icon={<Plus />}
              onClick={() => {
                setEditingId(null);
                setFormData({});
                setIsModalOpen(true);
              }}
            >
              {t('invite')}
            </Button>
          ) : undefined
        }
      />

      <List>
        {caregivers.map((person) => (
          <ListRow
            key={person.id}
            onClick={() => handleViewProfile(person)}
            leading={<Avatar name={person.name} src={person.photoUrl} size={44} />}
            title={person.name}
            subtitle={[t((person.role ?? 'Parent').toLowerCase()), person.dateOfBirth && calculateAge(person.dateOfBirth), person.bloodType]
              .filter(Boolean)
              .join(' · ')}
            trailing={<Badge color={person.accessLevel === 'Full' ? 'green' : 'gray'}>{t(ACCESS_KEY[person.accessLevel ?? 'ViewOnly'])}</Badge>}
          />
        ))}
      </List>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        guard={formGuard}
        title={editingId ? t('edit') : t('invite')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSave}>
            {editingId ? t('update') : t('invite')}
          </Button>
        }
      >
        <div>
          <div className="flex flex-col items-center mb-4">
            <label className="relative cursor-pointer">
              <Avatar name={formData.name || '?'} src={formData.photoUrl} size={88} />
              <span className="absolute bottom-0 right-0 size-8 rounded-full bg-primary text-on-primary flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                <Camera size={16} />
              </span>
              <input type="file" className="sr-only" onChange={handleAvatarUpload} accept="image/*" />
            </label>
            <p className="text-footnote text-slate-500 dark:text-slate-400 mt-2">{t('selectAvatar')}</p>
          </div>

          <Input
            label={t('name')}
            value={formData.name || ''}
            error={formErrors.name}
            onChange={(e) => {
              setFormData({ ...formData, name: e.target.value });
              if (formErrors.name) setFormErrors({ ...formErrors, name: undefined });
            }}
          />

          <RadioGroup
            label={t('role')}
            options={[
              { value: 'Parent', label: t('parent') },
              { value: 'Child', label: t('child') },
              { value: 'Nanny', label: t('nanny') },
              { value: 'Grandparent', label: t('grandparent') },
            ]}
            value={formData.role || 'Parent'}
            onChange={(v) => setFormData({ ...formData, role: v })}
            gridCols={2}
          />

          <DatePicker label={t('birthday')} value={formData.dateOfBirth || ''} onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })} />
          <RadioGroup
            label={t('bloodType')}
            options={['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((b) => ({ value: b, label: b }))}
            value={formData.bloodType || ''}
            onChange={(v) => setFormData({ ...formData, bloodType: v })}
            gridCols={4}
          />
          <Input label={t('allergies')} value={formData.allergies || ''} onChange={(e) => setFormData({ ...formData, allergies: e.target.value })} />
          <Combobox
            label={t('provider')}
            value={formData.doctorName || ''}
            onChange={(v) => setFormData({ ...formData, doctorName: v })}
            suggestions={doctorSuggestions}
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('phone')}
              type="tel"
              inputMode="tel"
              value={formData.phone || ''}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            />
            <Input
              label={t('email')}
              type="email"
              inputMode="email"
              value={formData.email || ''}
              error={formErrors.email}
              onChange={(e) => {
                setFormData({ ...formData, email: e.target.value });
                if (formErrors.email) setFormErrors({ ...formErrors, email: undefined });
              }}
            />
          </div>

          <RadioGroup
            label={t('accessLevel')}
            options={[
              { value: 'Full', label: t('full'), icon: <ShieldCheck size={14} /> },
              { value: 'Limited', label: t('limited'), icon: <Eye size={14} /> },
              { value: 'ViewOnly', label: t('viewOnly'), icon: <Lock size={14} /> },
            ]}
            value={formData.accessLevel || 'ViewOnly'}
            onChange={(v) => setFormData({ ...formData, accessLevel: v })}
          />
        </div>
      </Modal>

      {viewingMember && (
        <Modal isOpen={isProfileModalOpen} onClose={() => setIsProfileModalOpen(false)} title={t('profile')}>
          <div className="flex flex-col items-center text-center mb-4">
            <Avatar name={viewingMember.name} src={viewingMember.photoUrl} size={88} />
            <h2 className="mt-3 text-title text-slate-900 dark:text-white">{viewingMember.name}</h2>
            <p className="text-footnote text-slate-500 dark:text-slate-400">
              {[t(viewingMember.role.toLowerCase()), viewingMember.dateOfBirth && calculateAge(viewingMember.dateOfBirth)].filter(Boolean).join(' · ')}
            </p>
          </div>
          {(viewingMember.phone || viewingMember.email) && (
            <div className="grid grid-cols-2 gap-2 mb-4">
              <a
                href={viewingMember.phone ? `tel:${viewingMember.phone}` : undefined}
                aria-disabled={!viewingMember.phone}
                className={`h-12 rounded-full flex items-center justify-center gap-2 text-body font-semibold bg-primary/10 text-primary dark:bg-primary/20 ${viewingMember.phone ? '' : 'opacity-40 pointer-events-none'}`}
              >
                <Phone size={18} /> {t('call')}
              </a>
              <a
                href={viewingMember.email ? `mailto:${viewingMember.email}` : undefined}
                aria-disabled={!viewingMember.email}
                className={`h-12 rounded-full flex items-center justify-center gap-2 text-body font-semibold bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-white ${viewingMember.email ? '' : 'opacity-40 pointer-events-none'}`}
              >
                <Mail size={18} /> {t('email')}
              </a>
            </div>
          )}
          <InfoList
            items={[
              { label: t('bloodType'), value: viewingMember.bloodType || '—' },
              { label: t('provider'), value: viewingMember.doctorName || '—' },
              {
                label: t('allergies'),
                value: viewingMember.allergies ? (
                  <span className="inline-flex flex-wrap justify-end gap-1">
                    {viewingMember.allergies.split(',').map((a) => (
                      <Badge key={a.trim()} color="red">
                        {a.trim()}
                      </Badge>
                    ))}
                  </span>
                ) : (
                  t('noAllergies')
                ),
              },
              { label: t('phone'), value: viewingMember.phone },
              { label: t('email'), value: viewingMember.email },
              { label: t('accessLevel'), value: t(ACCESS_KEY[viewingMember.accessLevel ?? 'ViewOnly']) },
            ]}
          />
          {viewingMember.role === 'Child' && (
            <List className="mt-4 !bg-slate-50 dark:!bg-white/[0.04] !shadow-none !border-0">
              <ListRow
                onClick={() => {
                  setIsProfileModalOpen(false);
                  onNavigate('Development');
                }}
                leading={<IconTile icon={<Activity />} tone="teal" size="sm" />}
                title={t('growthCharts')}
              />
              <ListRow
                onClick={() => {
                  setIsProfileModalOpen(false);
                  onNavigate('Health');
                }}
                leading={<IconTile icon={<HeartPulse />} tone="red" size="sm" />}
                title={t('medicalHistory')}
              />
            </List>
          )}
          {isAdmin && (
            <SheetActions
              editLabel={t('edit')}
              deleteLabel={t('delete')}
              onEdit={() => {
                setIsProfileModalOpen(false);
                handleEdit(viewingMember);
              }}
              onDelete={() => {
                setIsProfileModalOpen(false);
                handleDelete(viewingMember.id);
              }}
            />
          )}
        </Modal>
      )}
    </div>
  );
};
