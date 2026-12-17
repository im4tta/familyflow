import type { AppSettings, TranslateFn, User } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Bell, BellRing, Camera, Check, DollarSign, Fingerprint, LogOut, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BOOTSTRAP_KEY } from '../../hooks';
import { getLiquidLevel, type LiquidLevel, setLiquidLevel } from '../../liquid';
import { ApiError, saveSettings, saveUserAvatar, sendTestPush, wipeFamilyData } from '../../services/api';
import { backgroundPaused, resumeBackground } from '../../services/backgroundGuard';
import { loadOptionalFont } from '../../services/fonts';
import { processImageUpload } from '../../services/imageUpload';
import { isPasskeySupported, listPasskeys, type PasskeyInfo, registerPasskey, removePasskey } from '../../services/passkey';
import { disablePush, enablePush, getPushState, type PushState } from '../../services/push';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, IconButton, IconTile, Input, List, ListRow, Modal, PageHero, Section, Segmented, Select, Switch, uiLocale } from '../UI';
import { AccountSecurity } from './AccountSecurity';
import { BackupSettings } from './BackupSettings';
import { MembersSettings } from './Members';
import { ServerStatus } from './ServerStatus';
import { TelegramSettings } from './TelegramSettings';

interface Props {
  user: User;
  avatar?: string | null;
  settings: AppSettings;
  onSettingsChange: (s: AppSettings) => void;
  onSignOut: () => void;
  t: TranslateFn;
}

const ACCENT_COLORS = [
  { value: 'lavender', hex: '#7C4DDB' },
  { value: 'periwinkle', hex: '#5753B0' },
  { value: 'rust', hex: '#C1502E' },
  { value: 'gilt', hex: '#C99A4A' },
  { value: 'moss', hex: '#57705A' },
  { value: 'indigo', hex: '#4F46E5' },
  { value: 'rose', hex: '#E11D48' },
  { value: 'blue', hex: '#2563EB' },
  { value: 'emerald', hex: '#059669' },
  { value: 'orange', hex: '#F97316' },
  { value: 'violet', hex: '#8B5CF6' },
  { value: 'cyan', hex: '#06b6d4' },
  { value: 'fuchsia', hex: '#d946ef' },
  { value: 'lime', hex: '#84cc16' },
  { value: 'christmas', hex: '#D42426' },
] as const;

const THEMES = [
  { value: 'playful', label: 'themePlayful', accent: 'lavender' },
  { value: 'calm', label: 'themeCalm', accent: 'blue' },
  { value: 'mono', label: 'themeMono', accent: 'periwinkle' },
] as const;

/** A thumbnail of each bottom bar: the docked bar with its raised Home, or the floating pill. */
const NavPreview: React.FC<{ style: 'docked' | 'floating' }> = ({ style }) => (
  <div className="relative h-16 rounded-xl bg-canvas overflow-hidden" aria-hidden="true">
    {style === 'docked' ? (
      <div className="absolute inset-x-0 bottom-0 h-6 bg-raised rounded-t-xl shadow-[0_-4px_10px_rgba(17,17,19,0.08)] flex items-center justify-around px-2">
        <span className="size-1.5 rounded-full bg-slate-400" />
        <span className="size-1.5 rounded-full bg-slate-400" />
        <span className="-mt-5 size-7 rounded-full bg-fill ring-2 ring-raised" />
        <span className="size-1.5 rounded-full bg-slate-400" />
        <span className="size-1.5 rounded-full bg-slate-400" />
      </div>
    ) : (
      <div className="absolute left-1/2 bottom-2 -translate-x-1/2 h-6 px-1 rounded-full bg-raised shadow-md flex items-center gap-1.5">
        <span className="size-4 rounded-full bg-fill" />
        <span className="size-1.5 rounded-full bg-slate-400 mx-0.5" />
        <span className="size-1.5 rounded-full bg-slate-400 mx-0.5" />
        <span className="size-1.5 rounded-full bg-slate-400 mx-0.5" />
      </div>
    )}
  </div>
);

/** A thumbnail of each theme, drawn with its own colours (not the current theme's). */
const ThemePreview: React.FC<{ theme: 'playful' | 'calm' | 'mono' }> = ({ theme }) => {
  const look = {
    playful: {
      bg: '#F4F2F8',
      hero: 'linear-gradient(135deg,#C7B3F2,#9D7BE3)',
      card: '#EEE5FA',
      card2: '#E2E8F6',
      fill: '#C4AFEF',
      edge: '1.5px solid #1B1730',
      shadow: '0 2px 0 #1B1730',
    },
    calm: {
      bg: 'linear-gradient(160deg,#C9DCFF,#EEF3FB)',
      hero: 'linear-gradient(135deg,#8AB8FF,#3D5FD6)',
      card: 'rgba(255,255,255,.75)',
      card2: 'rgba(255,255,255,.75)',
      fill: '#1B2559',
      edge: '1px solid rgba(255,255,255,.9)',
      shadow: '0 3px 8px rgba(37,99,235,.2)',
    },
    mono: { bg: '#FFFFFF', hero: '#111113', card: '#F4F4F6', card2: '#5753B0', fill: '#111113', edge: '1px solid rgba(0,0,0,.06)', shadow: 'none' },
  }[theme];
  return (
    <span aria-hidden="true" className="block h-24 rounded-xl overflow-hidden p-1.5 space-y-1" style={{ background: look.bg }}>
      <span className="block h-8 rounded-lg" style={{ background: look.hero }} />
      <span className="flex gap-1">
        <span className="block h-6 flex-1 rounded-md" style={{ background: look.card }} />
        <span className="block h-6 flex-1 rounded-md" style={{ background: look.card2 }} />
      </span>
      <span className="mx-auto block h-3.5 w-12 rounded-full" style={{ background: look.fill, border: look.edge, boxShadow: look.shadow }} />
    </span>
  );
};

const PUSH_HINT: Partial<Record<PushState, string>> = {
  blocked: 'pushBlocked',
  'needs-install': 'pushNeedsInstall',
  unsupported: 'pushUnsupported',
  unconfigured: 'pushUnconfigured',
};

export const SettingsView: React.FC<Props> = ({ user, avatar, settings, onSettingsChange, onSignOut, t }) => {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [liquidLevel, setLiquidLevelState] = useState<LiquidLevel>(getLiquidLevel);

  // ----- passkeys -----
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [addingPasskey, setAddingPasskey] = useState(false);
  const supportsPasskeys = isPasskeySupported();
  // The font picker previews each choice in its own typeface.
  useEffect(() => {
    loadOptionalFont('quicksand');
    loadOptionalFont('newsreader');
  }, []);
  const loadPasskeys = useCallback(() => listPasskeys().then(setPasskeys, () => setPasskeys([])), []);
  useEffect(() => {
    if (supportsPasskeys) loadPasskeys();
  }, [supportsPasskeys, loadPasskeys]);

  const addPasskey = async () => {
    setAddingPasskey(true);
    const result = await registerPasskey();
    setAddingPasskey(false);
    if (result.ok) {
      toast(t('passkeyRegistered'));
      loadPasskeys();
    } else if (!result.canceled) toast(t(result.error), 'error');
  };

  const dropPasskey = async (id: string) => {
    await removePasskey(id).catch(() => toast(t('passkeyError'), 'error'));
    toast(t('passkeyDeleted'));
    loadPasskeys();
  };

  // ----- push -----
  const [push, setPush] = useState<PushState | 'checking'>('checking');
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    getPushState().then(setPush, () => setPush('unsupported'));
  }, []);

  const togglePush = async () => {
    setPushBusy(true);
    try {
      const next = push === 'on' ? await disablePush() : await enablePush();
      setPush(next);
      if (next === 'on') toast(t('pushEnabledToast'));
    } catch {
      toast(t('networkError'), 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const testPush = async () => {
    try {
      await sendTestPush();
      toast(t('pushTestSent'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    }
  };

  // ----- appearance / budget -----
  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    const next = { ...settings, [key]: value };
    onSettingsChange(next);
    saveSettings(next).catch(() => toast(t('networkError'), 'error'));
  };

  // ----- avatar -----
  const onAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await saveUserAvatar(await processImageUpload(file, { maxDimension: 400, quality: 0.8 }));
      await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // ----- admin -----
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipePassword, setWipePassword] = useState('');
  const [wipeConfirm, setWipeConfirm] = useState('');
  const [wiping, setWiping] = useState(false);

  const wipe = async () => {
    setWiping(true);
    try {
      await wipeFamilyData(wipePassword);
      await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
      setWipeOpen(false);
      setWipePassword('');
      setWipeConfirm('');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    } finally {
      setWiping(false);
    }
  };

  const pushHint = PUSH_HINT[push as PushState];
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(uiLocale(), { year: 'numeric', month: 'short', day: 'numeric' }) : null);

  const block = 'px-4 py-3.5 space-y-2.5';

  return (
    <div className="space-y-6 max-w-2xl mx-auto pb-6">
      <PageHero title={t('settings')} />

      {/* Profile */}
      <List>
        <div className="flex items-center gap-4 px-4 py-4">
          <div className="relative shrink-0">
            <Avatar name={user.name} src={avatar} size={60} />
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onAvatar} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              aria-label={t('changePhoto')}
              className="absolute -bottom-0.5 -right-0.5 size-7 rounded-full bg-primary text-on-primary flex items-center justify-center ring-2 ring-white dark:ring-slate-900 disabled:opacity-60 [&_svg]:size-3.5"
            >
              {uploading ? <RefreshCw className="animate-spin" /> : <Camera />}
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-title text-slate-900 dark:text-white truncate">{user.name}</p>
            <p className="text-footnote text-slate-500 dark:text-slate-400 truncate">
              @{user.username} · {t(`role${user.role}`)}
            </p>
          </div>
        </div>
      </List>

      {/* Notifications */}
      <Section title={t('pushNotifications')}>
        <List>
          <ListRow
            leading={<IconTile icon={<BellRing />} tone={push === 'on' ? 'primary' : 'gray'} />}
            title={push === 'on' ? t('pushStatusOn') : t('pushNotifications')}
            subtitle={pushHint ? undefined : t('pushDesc')}
            trailing={
              !pushHint && <Switch label={t('pushNotifications')} checked={push === 'on'} disabled={pushBusy || push === 'checking'} onChange={togglePush} />
            }
          />
          {pushHint && (
            <p className="flex gap-2.5 px-4 py-3 text-footnote text-amber-700 dark:text-amber-300">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> {t(pushHint)}
            </p>
          )}
          {push === 'on' && <ListRow onClick={testPush} leading={<IconTile icon={<Bell />} tone="blue" />} title={t('pushTest')} />}
        </List>
      </Section>

      {/* Passkeys */}
      <Section title={t('passkeys')}>
        {supportsPasskeys ? (
          <List>
            {passkeys.map((pk) => (
              <ListRow
                key={pk.id}
                leading={<IconTile icon={<Fingerprint />} tone="primary" />}
                title={pk.label}
                subtitle={[
                  `${t('passkeyAdded')} ${when(pk.createdAt)}`,
                  when(pk.lastUsedAt) ? `${t('passkeyLastUsed')} ${when(pk.lastUsedAt)}` : t('passkeyNever'),
                  pk.backedUp ? t('passkeySynced') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trailing={
                  <IconButton label={t('removePasskey')} icon={<Trash2 />} size="sm" className="hover:!text-rose-500" onClick={() => dropPasskey(pk.id)} />
                }
              />
            ))}
            <ListRow
              onClick={addingPasskey ? undefined : addPasskey}
              chevron={false}
              leading={<IconTile icon={addingPasskey ? <RefreshCw className="animate-spin" /> : <Plus />} tone="green" />}
              title={<span className="text-primary">{t('setupPasskey')}</span>}
              subtitle={passkeys.length === 0 ? t('noPasskeys') : undefined}
            />
          </List>
        ) : (
          <List>
            <p className="flex gap-2.5 px-4 py-3 text-footnote text-rose-600 dark:text-rose-400">
              <AlertCircle size={16} className="shrink-0 mt-0.5" /> {t('passkeyUnsupported')}
            </p>
          </List>
        )}
        <p className="px-4 mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('passkeySetupDesc')}</p>
      </Section>

      <AccountSecurity t={t} username={user.username} name={user.name} />

      {/* Appearance */}
      <Section title={t('appearance')}>
        <List>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('theme')}</p>
            <div className="grid grid-cols-3 gap-2.5">
              {THEMES.map((th) => {
                const on = (settings.theme ?? 'playful') === th.value;
                return (
                  <button
                    key={th.value}
                    type="button"
                    aria-pressed={on}
                    // A theme comes with the accent it was designed around; the accent can still be changed below.
                    onClick={() => {
                      const next = { ...settings, theme: th.value, accentColor: th.accent };
                      onSettingsChange(next);
                      saveSettings(next).catch(() => toast(t('networkError'), 'error'));
                    }}
                    className={`rounded-2xl p-1.5 text-left transition active:scale-[0.97] ${on ? 'ring-2 ring-primary' : 'ring-1 ring-slate-200 dark:ring-white/10'}`}
                  >
                    <ThemePreview theme={th.value} />
                    <span className="mt-1.5 flex items-center justify-between gap-1 px-1">
                      <span className="text-footnote font-semibold text-slate-900 dark:text-white truncate">{t(th.label)}</span>
                      {on && <Check size={14} strokeWidth={3} className="shrink-0 text-primary" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('navStyle')}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {(['docked', 'floating'] as const).map((style) => {
                const on = (settings.navStyle ?? 'docked') === style;
                return (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update('navStyle', style)}
                    className={`rounded-2xl p-1.5 text-left transition active:scale-[0.97] ${on ? 'ring-2 ring-primary' : 'ring-1 ring-slate-200 dark:ring-white/10'}`}
                  >
                    <NavPreview style={style} />
                    <span className="mt-1.5 flex items-center justify-between gap-1 px-1">
                      <span className="text-footnote font-semibold text-slate-900 dark:text-white truncate">
                        {t(style === 'docked' ? 'navDocked' : 'navFloating')}
                      </span>
                      {on && <Check size={14} strokeWidth={3} className="shrink-0 text-primary" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('accentColor')}</p>
            <div className="flex flex-wrap gap-3">
              {ACCENT_COLORS.map((c) => {
                const on = settings.accentColor === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => update('accentColor', c.value)}
                    aria-label={c.value}
                    aria-pressed={on}
                    className={`size-9 rounded-full flex items-center justify-center transition ${on ? 'ring-2 ring-offset-2 ring-slate-900/30 dark:ring-white/50 ring-offset-white dark:ring-offset-slate-900' : ''}`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {on && <Check size={16} strokeWidth={3} className="text-white" />}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('appStyle')}</p>
            <Segmented
              value={settings.appStyle}
              onChange={(v) => update('appStyle', v)}
              options={[
                { value: 'liquid' as const, label: t('liquidGlass') },
                { value: 'glass' as const, label: t('glassClassic') },
                { value: 'minimal' as const, label: t('minimal') },
                { value: 'neumorphic' as const, label: t('neumorphic') },
              ]}
            />
          </div>
          {settings.appStyle === 'liquid' && (
            <div className={block}>
              <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('liquidEffects')}</p>
              <Segmented
                value={liquidLevel}
                onChange={(v) => {
                  setLiquidLevel(v);
                  setLiquidLevelState(v);
                }}
                options={[
                  { value: 'auto' as const, label: t('liquidAuto') },
                  { value: 'full' as const, label: t('full') },
                  { value: 'light' as const, label: t('liquidLight') },
                  { value: 'off' as const, label: t('liquidOff') },
                ]}
              />
              <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('liquidEffectsHint')}</p>
            </div>
          )}
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('cornerRadius')}</p>
            <Segmented
              value={settings.cornerRadius}
              onChange={(v) => update('cornerRadius', v)}
              options={[
                { value: 'medium' as const, label: t('small') },
                { value: 'large' as const, label: t('medium') },
                { value: 'full' as const, label: t('round') },
              ]}
            />
          </div>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('glassIntensity')}</p>
            <Segmented
              value={settings.glassIntensity}
              onChange={(v) => update('glassIntensity', v)}
              options={[
                { value: 'low' as const, label: t('low') },
                { value: 'medium' as const, label: t('medium') },
                { value: 'high' as const, label: t('high') },
              ]}
            />
          </div>
          <div className="px-4 pt-3.5">
            <Select
              label={t('liveBackground')}
              value={settings.liveBackground}
              onChange={(e) => {
                resumeBackground();
                update('liveBackground', e.target.value as AppSettings['liveBackground']);
              }}
              options={[
                { value: 'none', label: t('none') },
                { value: 'floating-lines', label: 'Floating Lines' },
                { value: 'pixel-snow', label: 'Pixel Snow' },
                { value: 'dot-grid', label: 'Dot Grid' },
                { value: 'color-bends', label: 'Color Bends' },
                { value: 'prism', label: 'Prism' },
              ]}
            />
            {backgroundPaused() && settings.liveBackground !== 'none' && (
              <p className="-mt-2 mb-3 text-caption text-amber-700 dark:text-amber-400">{t('liveBackgroundPaused')}</p>
            )}
          </div>
        </List>
      </Section>

      {/* Language */}
      <Section title={t('language')}>
        <List>
          <div className={block}>
            <Segmented
              value={settings.language}
              onChange={(v) => update('language', v)}
              options={[
                { value: 'en' as const, label: 'English' },
                { value: 'km' as const, label: 'ភាសាខ្មែរ' },
              ]}
            />
          </div>
          <div className={block}>
            <p className="text-footnote font-medium text-slate-500 dark:text-slate-400">{t('font')}</p>
            <Segmented
              value={settings.font}
              onChange={(v) => update('font', v)}
              options={(['sans', 'inter', 'quicksand', 'newsreader'] as const).map((f) => ({
                value: f,
                label: (
                  <span
                    style={{
                      fontFamily:
                        f === 'sans' ? undefined : f === 'inter' ? '"Inter Variable"' : f === 'newsreader' ? '"Newsreader Variable"' : '"Quicksand Variable"',
                    }}
                  >
                    {f === 'sans' ? 'System' : f.charAt(0).toUpperCase() + f.slice(1)}
                  </span>
                ),
              }))}
            />
          </div>
        </List>
      </Section>

      {/* Budget */}
      <Section title={t('finance')}>
        <List>
          <div className="px-4 pt-3.5">
            <Input
              label={t('setBudgetDesc')}
              icon={<DollarSign />}
              type="number"
              inputMode="decimal"
              min={0}
              value={settings.monthlyBudget || ''}
              onChange={(e) => update('monthlyBudget', Math.max(0, Number.parseFloat(e.target.value) || 0))}
            />
          </div>
        </List>
      </Section>

      {user.role === 'Admin' && (
        <Section title={t('mbTitle')}>
          <MembersSettings t={t} language={settings.language} />
        </Section>
      )}

      {user.role === 'Admin' && (
        <Section title={t('bkSection')}>
          <BackupSettings t={t} />
        </Section>
      )}

      <Section title="Telegram">
        <TelegramSettings isAdmin={user.role === 'Admin'} t={t} settings={settings} onSettingsChange={onSettingsChange} />
      </Section>

      {/* Server, danger zone, sign out */}
      <Section title={t('serverStatus')}>
        <ServerStatus isAdmin={user.role === 'Admin'} t={t} />
      </Section>

      {user.role === 'Admin' && (
        <Section title={t('dangerZone')}>
          <List>
            <ListRow
              onClick={() => setWipeOpen(true)}
              chevron={false}
              leading={<IconTile icon={<ShieldAlert />} tone="red" />}
              title={<span className="text-rose-600 dark:text-rose-400">{t('wipeData')}</span>}
            />
          </List>
        </Section>
      )}

      <List>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[52px] flex items-center justify-center gap-2 text-body font-semibold text-rose-600 dark:text-rose-400 active:bg-slate-100 dark:active:bg-white/5"
        >
          <LogOut size={18} /> {t('signOut')}
        </button>
      </List>

      <Modal
        isOpen={wipeOpen}
        onClose={() => setWipeOpen(false)}
        title={t('wipeData')}
        footer={
          <Button variant="danger" size="lg" className="w-full" icon={<Trash2 />} disabled={wiping || wipeConfirm !== 'DELETE' || !wipePassword} onClick={wipe}>
            {t('wipeData')}
          </Button>
        }
      >
        <p className="mb-4 text-body text-slate-600 dark:text-slate-300">{t('wipeDataDesc')}</p>
        <Input
          label={t('confirmPassword')}
          type="password"
          autoComplete="current-password"
          value={wipePassword}
          onChange={(e) => setWipePassword(e.target.value)}
        />
        <Input label={t('typeDelete')} value={wipeConfirm} onChange={(e) => setWipeConfirm(e.target.value)} autoCapitalize="characters" />
      </Modal>
    </div>
  );
};
