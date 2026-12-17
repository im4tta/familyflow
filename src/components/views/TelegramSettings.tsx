import type { AppSettings, TranslateFn } from '@shared/types';
import { Bot, Link2, MessageCircle, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  createTelegramLink,
  disconnectTelegramChat,
  fetchTelegramStatus,
  saveSettings,
  setupTelegramWebhook,
  type TelegramStatus,
  testTelegramAi,
} from '../../services/api';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Badge, IconButton, IconTile, List, ListRow, Switch, uiLocale } from '../UI';

/** Settings → Telegram: connect this account's Telegram chat to the family bot, and (admins) point Telegram at this app. */
export const TelegramSettings: React.FC<{ isAdmin: boolean; t: TranslateFn; settings: AppSettings; onSettingsChange: (s: AppSettings) => void }> = ({
  isAdmin,
  t,
  settings,
  onSettingsChange,
}) => {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [busy, setBusy] = useState<'link' | 'setup' | 'ai' | null>(null);
  const [aiNote, setAiNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => fetchTelegramStatus().then(setStatus, () => setStatus(null)), []);
  useEffect(() => {
    load();
    // Connecting finishes in Telegram; refresh when the person comes back to the app.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : t('networkError'), 'error');

  const connect = async () => {
    // Open the tab inside the tap (before any await) or the browser treats it as a blocked pop-up.
    const win = window.open('', '_blank');
    setBusy('link');
    try {
      const { url } = await createTelegramLink();
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch (e) {
      win?.close();
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const setup = async () => {
    setBusy('setup');
    try {
      await setupTelegramWebhook();
      toast(t('telegramWebhookDone'));
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  /** One word to the AI: which model answered, or Google's own reason it did not. */
  const testAi = async () => {
    setBusy('ai');
    setAiNote(null);
    try {
      const r = await testTelegramAi();
      const detail = r.detail ? ` (${r.detail})` : '';
      setAiNote(
        r.ok
          ? {
              ok: true,
              text: t('aiTestOk')
                .replace('{model}', r.model ?? '')
                .replace('{s}', ((r.ms ?? 0) / 1000).toFixed(1)),
            }
          : {
              ok: false,
              text:
                (r.problem === 'no_ai'
                  ? t('wbScanNoAi')
                  : r.problem === 'busy'
                    ? t('wbScanBusy')
                    : r.problem === 'unavailable'
                      ? t('wbScanUnavailable')
                      : t('aiTestFailed')) + detail,
            },
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (chatId: number) => {
    const ok = await ask({
      title: t('telegramDisconnectTitle'),
      message: t('telegramDisconnectMessage'),
      confirm: t('telegramDisconnect'),
      cancel: t('cancel'),
      tone: 'destructive',
    });
    if (!ok) return;
    try {
      await disconnectTelegramChat(chatId);
      await load();
    } catch (e) {
      fail(e);
    }
  };

  const when = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { year: 'numeric', month: 'short', day: 'numeric' });

  return (
    <>
      <List>
        {!status ? (
          <ListRow leading={<IconTile icon={<Bot />} tone="blue" />} title="Telegram" subtitle={t('loading')} />
        ) : !status.configured ? (
          <ListRow leading={<IconTile icon={<Bot />} tone="gray" />} title="Telegram" subtitle={t('telegramNotConfigured')} />
        ) : (
          <>
            {status.chats.map((c) => (
              <ListRow
                key={c.chatId}
                leading={<IconTile icon={<MessageCircle />} tone="blue" />}
                title={c.title || 'Telegram'}
                subtitle={t('telegramConnected').replace('{date}', when(c.linkedAt))}
                trailing={
                  <IconButton
                    label={t('telegramDisconnect')}
                    icon={<Trash2 />}
                    size="sm"
                    className="hover:!text-rose-500"
                    onClick={() => disconnect(c.chatId)}
                  />
                }
              />
            ))}
            <ListRow
              onClick={busy ? undefined : connect}
              chevron={false}
              leading={<IconTile icon={busy === 'link' ? <RefreshCw className="animate-spin" /> : status.chats.length ? <Plus /> : <Link2 />} tone="blue" />}
              title={<span className="text-primary">{t('telegramConnect')}</span>}
              subtitle={status.bot ? `@${status.bot} · ${t('telegramConnectDesc')}` : t('telegramConnectDesc')}
            />
            <ListRow
              onClick={busy || !status.ai || !isAdmin ? undefined : testAi}
              chevron={false}
              leading={<IconTile icon={busy === 'ai' ? <RefreshCw className="animate-spin" /> : <Sparkles />} tone="purple" />}
              title={t('telegramAi')}
              subtitle={
                status.ai === 'gemini'
                  ? `${t('telegramAiGemini')}${isAdmin ? ` · ${t('aiTestHint')}` : ''}`
                  : status.ai === 'claude' || status.ai === 'neon'
                    ? `${status.ai === 'claude' ? 'Claude' : 'Neon AI Gateway'}${isAdmin ? ` · ${t('aiTestHint')}` : ''}`
                    : t('telegramAiMissing')
              }
              trailing={
                status.ai ? <Badge color={aiNote && !aiNote.ok ? 'orange' : 'green'}>{aiNote && !aiNote.ok ? t('aiTestProblem') : t('on')}</Badge> : undefined
              }
            />
            {status.ai && (
              <ListRow
                chevron={false}
                leading={<IconTile icon={<ShieldCheck />} tone={settings.aiSharePersonal ? 'amber' : 'green'} />}
                title={t('aiPrivacy')}
                subtitle={`${settings.aiSharePersonal ? t('aiPrivacyOn') : t('aiPrivacyOff')}${isAdmin ? '' : ` ${t('aiPrivacyAdminOnly')}`}`}
                trailing={
                  <Switch
                    label={t('aiPrivacy')}
                    checked={!!settings.aiSharePersonal}
                    disabled={!isAdmin}
                    onChange={(on) => {
                      const next = { ...settings, aiSharePersonal: on };
                      onSettingsChange(next);
                      saveSettings(next).catch(() => {
                        onSettingsChange(settings);
                        toast(t('networkError'), 'error');
                      });
                    }}
                  />
                }
              />
            )}
            {isAdmin && status.webhook && (
              <ListRow
                onClick={busy ? undefined : setup}
                chevron={false}
                leading={
                  <IconTile icon={busy === 'setup' ? <RefreshCw className="animate-spin" /> : <Bot />} tone={status.webhook.connected ? 'green' : 'amber'} />
                }
                title={t('telegramWebhook')}
                subtitle={status.webhook.error ?? (status.webhook.elsewhere ? `→ ${status.webhook.elsewhere}` : undefined)}
                trailing={
                  status.webhook.connected && !status.webhook.error ? (
                    <Badge color="green">{t('connected')}</Badge>
                  ) : (
                    <Badge color="orange">{t('telegramWebhookSetup')}</Badge>
                  )
                }
              />
            )}
          </>
        )}
      </List>
      {aiNote && (
        <p
          role="status"
          className={`mx-4 mt-2 break-words rounded-xl p-3 text-footnote ${aiNote.ok ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'}`}
        >
          {aiNote.text}
        </p>
      )}
      <p className="px-4 mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('telegramDesc')}</p>
    </>
  );
};
