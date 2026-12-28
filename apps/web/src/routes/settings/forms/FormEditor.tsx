import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { canManageWebhooks, type FormFieldType, type Locale } from '@showflow/shared';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowLeft,
  IconEye,
  IconForms,
  IconPlus,
} from '@tabler/icons-react';
import { Alert, Button, cx, Drawer, IconButton, Menu, Spinner } from '@showflow/ui';
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useBlocker, useParams } from 'react-router';

import { isApiError } from '../../../api/client';
import {
  useFormCode,
  useFormNotifications,
  useForms,
  useSaveForm,
  useSaveFormCode,
  useSaveFormRecipients,
} from '../../../api/hooks';
import type { WidgetForm } from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import {
  addField,
  canAdd,
  changedBody,
  draftErrors,
  moveField,
  patchField,
  rebase,
  removeField,
  toDraft,
  type Draft,
} from './draft';
import { CodeTab } from './CodeTab';
import { DesignSettings } from './DesignTab';
import styles from './editor.module.css';
import { EmbedTab } from './EmbedTab';
import { FieldPalette } from './FieldPalette';
import { FieldSettings, FormTextSettings } from './FieldSettings';
import { FIELD_ICONS, PALETTE_GROUPS, shownLabel } from './fieldTypes';
import { END, FORM_SETTINGS, FormCanvas } from './FormCanvas';
import { record, redo, startEditing, undo } from './history';
import { LanguageToggle } from './LanguageToggle';
import { NotificationsTab } from './NotificationsTab';
import { PreviewDialog } from './PreviewDialog';
import { PreviewFrame } from './PreviewFrame';
import { ThanksSettings } from './ThanksTab';
import { WebhooksTab } from './WebhooksTab';

const STANDARD_TABS = ['edit', 'design', 'notifications', 'thanks', 'webhooks', 'embed'] as const;
/** Own code has its own design and its own thank-you page. */
const CUSTOM_TABS = ['code', 'edit', 'notifications', 'webhooks', 'embed'] as const;
type Tab = (typeof STANDARD_TABS | typeof CUSTOM_TABS)[number];
const EMBED_SETTINGS = ['name', 'origins', 'privacyPolicyUrl'];

/** Room for palette, preview and settings side by side; same value in editor.module.css. */
const wideQuery = () => window.matchMedia?.('(min-width: 1100px)');
const useWide = () =>
  useSyncExternalStore(
    (onChange) => {
      const query = wideQuery();
      query?.addEventListener('change', onChange);
      return () => query?.removeEventListener('change', onChange);
    },
    () => wideQuery()?.matches ?? true,
  );

/** Where Ctrl+Z belongs to the browser or to something on top of the editor. */
const hasOwnUndo = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    'input:not([type="range"], [type="checkbox"], [type="color"]), textarea, [aria-modal="true"]',
  ) !== null;

export function FormEditor() {
  const { t } = useTranslation();
  const { id } = useParams();
  const query = useForms();
  const form = query.data?.forms?.find((f) => f.id === id);
  if (form) {
    return <Editor key={form.id} form={form} scriptUrl={query.data?.embed.scriptUrl ?? ''} />;
  }
  return (
    <Page title={t('forms.title')} icon={<IconForms size={16} stroke={1.75} />}>
      <QueryState query={query}>
        {() =>
          // Deleted, or an old link.
          query.isFetching ? (
            <Spinner size={18} label={t('common.loading')} />
          ) : (
            <Navigate to="/settings/forms" replace />
          )
        }
      </QueryState>
    </Page>
  );
}

function Editor({ form, scriptUrl }: { form: WidgetForm; scriptUrl: string }) {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['forms', 'edit']);
  const wide = useWide();
  const save = useSaveForm();
  const saveRecipients = useSaveFormRecipients(form.id);
  const saveCode = useSaveFormCode(form.id);
  const tabs: readonly Tab[] = form.custom ? CUSTOM_TABS : STANDARD_TABS;

  // Compared with what was loaded or saved here: a refetch must not touch the draft.
  const [saved, setSaved] = useState(() => toDraft(form));
  const [editing, setEditing] = useState(() => startEditing(saved));
  const { draft } = editing;
  const setDraft = (next: (draft: Draft) => Draft) =>
    setEditing((e) => ({ ...e, draft: next(e.draft) }));
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState<Tab>(tabs[0]!);
  const notifications = useFormNotifications(form.id, tab === 'notifications');
  if (notifications.data && saved.recipients === null) {
    // Loaded with the tab; from here on they are part of the draft like everything else.
    const { recipients } = notifications.data;
    setSaved((s) => ({ ...s, recipients }));
    setDraft((d) => ({ ...d, recipients }));
  }
  const canSeeCode = me.role !== null && canManageWebhooks(me.role);
  const code = useFormCode(form.id, form.custom && canSeeCode);
  if (code.data !== undefined && saved.code === null) {
    setSaved((s) => ({ ...s, code: code.data }));
    setDraft((d) => ({ ...d, code: code.data }));
  }
  const [locale, setLocale] = useState<Locale>(i18n.language === 'en' ? 'en' : 'de');
  const [selected, setSelected] = useState(FORM_SETTINGS);
  const [newId, setNewId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);

  const { fields } = draft;
  const dirty = canEdit && JSON.stringify(draft) !== JSON.stringify(saved);
  const errors = submitted ? draftErrors(draft) : new Map<string, string>();
  const nameTaken = isApiError(save.error, 409, 'name_taken');
  const codeIncomplete = isApiError(save.error, 409, 'code_incomplete');

  /** What no field or switch explains. */
  const saveFailed = save.isError && !nameTaken && !codeIncomplete;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  useEffect(() => {
    if (!canEdit) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || hasOwnUndo(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      setEditing(key === 'y' || event.shiftKey ? redo : undo);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit]);

  /** Changes with the same key in quick succession are one undo step. */
  const change = (patch: Partial<Draft>, key: string | null = null) =>
    setEditing((e) => record(e, patch, key));
  const select = (id: string) => {
    setSelected(id);
    setNewId(null);
    setDrawerOpen(true);
  };
  const add = (type: FormFieldType, index?: number) => {
    const after = fields.findIndex((f) => f.id === selected);
    const at = index ?? (after === -1 ? fields.length : after + 1);
    const next = addField(fields, type, at);
    if (next === fields) return;
    change({ fields: next });
    select(next[at]!.id);
    setNewId(next[at]!.id);
  };
  const remove = (id: string) => {
    change({ fields: removeField(fields, id) });
    setSelected(FORM_SETTINGS);
  };

  const recipientsChanged = JSON.stringify(draft.recipients) !== JSON.stringify(saved.recipients);
  const onSaveRecipients = () => {
    const sent = draft.recipients;
    if (!sent || !recipientsChanged) return;
    // Someone who lost access since the list was loaded is not on it any more.
    const eligible = notifications.data?.eligible.map((m) => m.membershipId) ?? sent;
    saveRecipients.mutate(
      sent.filter((id) => eligible.includes(id)),
      {
        onSuccess: ({ recipients }) => {
          setSaved((s) => ({ ...s, recipients }));
          setDraft((d) => (d.recipients === sent ? { ...d, recipients } : d));
        },
        onError: () => setTab('notifications'),
      },
    );
  };

  const onSaveCode = (then: () => void) => {
    const sent = draft.code;
    if (sent === null || sent === saved.code) {
      then();
      return;
    }
    saveCode.mutate(sent, {
      onSuccess: (stored) => {
        setSaved((s) => ({ ...s, code: stored }));
        setDraft((d) => (d.code === sent ? { ...d, code: stored } : d));
        then();
      },
      onError: () => setTab('code'),
    });
  };

  const onSaveForm = (then: () => void) => {
    if (Object.keys(changedBody(draft, saved)).length === 0) {
      // The code may just have been uploaded, and more was typed meanwhile.
      setDraft((current) => ({
        ...rebase(current, draft, saved),
        recipients: current.recipients,
        code: current.code,
      }));
      setSubmitted(false);
      then();
      return;
    }
    save.mutate(
      { id: form.id, body: changedBody(draft, saved) },
      {
        onSuccess: (data) => {
          if (!data.form) return;
          const next = toDraft(data.form);
          setSaved((s) => ({ ...next, recipients: s.recipients, code: s.code }));
          setDraft((current) => ({
            ...rebase(current, draft, next),
            recipients: current.recipients,
            code: current.code,
          }));
          setSubmitted(false);
          then();
        },
        onError: (error) => {
          if (isApiError(error, 409)) setTab('embed');
        },
      },
    );
  };

  const onSave = () => {
    setSubmitted(true);
    save.reset();
    saveRecipients.reset();
    saveCode.reset();
    const first = draftErrors(draft).keys().next().value;
    if (first !== undefined) {
      if (EMBED_SETTINGS.includes(first)) setTab('embed');
      else if (first === 'code') setTab('code');
      else if (first === 'accentColor' || first.startsWith('design.')) setTab('design');
      else if (first.startsWith('thanks.')) setTab('thanks');
      else {
        setTab('edit');
        select(first);
      }
      return;
    }
    // An active form needs complete code: the code goes first, except when the form is switched off.
    if (saved.active && !draft.active) onSaveForm(() => onSaveCode(onSaveRecipients));
    else onSaveCode(() => onSaveForm(onSaveRecipients));
  };

  const sensors = useSensors(
    // A small distance keeps a click a click. Keyboard users have buttons for the order.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (!over) return;
    const to = over.id === END ? fields.length : fields.findIndex((f) => f.id === over.id);
    const type = active.data.current?.type as FormFieldType | undefined;
    if (type) add(type, to);
    else change({ fields: moveField(fields, String(active.id), to) });
  };
  const draggedType = dragged?.startsWith('new:') ? (dragged.slice(4) as FormFieldType) : null;
  const draggedField = fields.find((f) => f.id === dragged);
  const draggedName =
    (draggedField && shownLabel(draggedField, locale)) ||
    t(`forms.types.${draggedType ?? draggedField?.type ?? 'text'}`);

  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length]!;
    setTab(next);
    document.getElementById(`form-tab-${next}`)?.focus();
  };

  const field = fields.find((f) => f.id === selected);
  const settingsContent = (
    <fieldset disabled={!canEdit} className={styles.settingsBody}>
      {field ? (
        <FieldSettings
          key={field.id}
          field={field}
          fields={fields}
          error={errors.get(field.id)}
          isNew={field.id === newId}
          custom={form.custom}
          onChange={(patch) =>
            change(
              { fields: patchField(fields, field.id, patch) },
              `${field.id}.${Object.keys(patch)[0]}`,
            )
          }
        />
      ) : form.custom ? (
        <p className={styles.hint}>{t('forms.code.textsInCode')}</p>
      ) : (
        <FormTextSettings
          texts={draft.texts}
          onChange={(key, value) =>
            change({ texts: { ...draft.texts, [key]: value } }, `texts.${key}`)
          }
        />
      )}
    </fieldset>
  );

  return (
    <Page
      title={form.name}
      icon={<IconForms size={16} stroke={1.75} />}
      actions={
        <>
          {canEdit && (
            <>
              <span role="status" className={styles.saveState}>
                {dirty
                  ? t('forms.editor.unsaved')
                  : save.isSuccess || saveRecipients.isSuccess || saveCode.isSuccess
                    ? t('common.saved')
                    : ''}
              </span>
              <IconButton
                size="sm"
                icon={<IconArrowBackUp size={16} />}
                label={t('forms.editor.undo')}
                disabled={editing.past.length === 0}
                onClick={() => setEditing(undo)}
              />
              <IconButton
                size="sm"
                icon={<IconArrowForwardUp size={16} />}
                label={t('forms.editor.redo')}
                disabled={editing.future.length === 0}
                onClick={() => setEditing(redo)}
              />
            </>
          )}
          {(!form.custom || draft.code !== null) && (
            <Button size="sm" icon={<IconEye size={14} />} onClick={() => setPreviewing(true)}>
              {t('forms.editor.preview')}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="primary"
              size="sm"
              loading={save.isPending || saveRecipients.isPending || saveCode.isPending}
              onClick={onSave}
            >
              {t('common.save')}
            </Button>
          )}
        </>
      }
      toolbar={
        <>
          <Link to="/settings/forms" className={styles.back}>
            <IconArrowLeft size={14} aria-hidden />
            {t('forms.editor.all')}
          </Link>
          <div role="tablist" aria-label={form.name} className={styles.tabs} onKeyDown={onTabKey}>
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`form-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="form-tab-panel"
                tabIndex={tab === id ? 0 : -1}
                className={cx(styles.tab, tab === id && styles.tabActive)}
                onClick={() => setTab(id)}
              >
                {t(`forms.editor.tabs.${id}`)}
              </button>
            ))}
          </div>
        </>
      }
    >
      <div
        role="tabpanel"
        id="form-tab-panel"
        aria-labelledby={`form-tab-${tab}`}
        className={styles.panel}
      >
        {(!canEdit || saveFailed || saveRecipients.isError || saveCode.isError) && (
          <div className={styles.notice}>
            {!canEdit && <Alert tone="info">{t('common.readOnly')}</Alert>}
            {saveFailed && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
            {saveCode.isError && (
              <Alert tone="error">
                {errorMessage(t, saveCode.error, { code_incomplete: t('forms.code.incomplete') })}
              </Alert>
            )}
            {saveRecipients.isError && (
              <Alert tone="error">
                {errorMessage(t, saveRecipients.error, {
                  invalid_recipient: t('forms.notifications.invalidRecipient'),
                })}
              </Alert>
            )}
          </div>
        )}
        {tab === 'code' ? (
          <CodeTab
            query={code}
            allowed={canSeeCode}
            draft={draft}
            error={errors.get('code')}
            scriptUrl={scriptUrl}
            locale={locale}
            onLocale={setLocale}
            onChange={change}
          />
        ) : tab === 'notifications' ? (
          <NotificationsTab
            query={notifications}
            draft={draft}
            canEdit={canEdit}
            onChange={change}
          />
        ) : tab === 'webhooks' ? (
          <WebhooksTab formId={form.id} />
        ) : tab === 'embed' ? (
          <EmbedTab
            form={form}
            scriptUrl={scriptUrl}
            draft={draft}
            errors={errors}
            nameTaken={nameTaken}
            codeIncomplete={codeIncomplete}
            canEdit={canEdit}
            onChange={(patch) => change(patch, Object.keys(patch)[0])}
          />
        ) : tab === 'design' || tab === 'thanks' ? (
          <div className={styles.columns}>
            {wide && (
              <div className={styles.canvas}>
                <div className={styles.canvasBar}>
                  <LanguageToggle value={locale} onChange={setLocale} />
                </div>
                <PreviewFrame
                  // The scroll position and typed text of one must not show in the other.
                  key={tab}
                  draft={draft}
                  scriptUrl={scriptUrl}
                  locale={locale}
                  thanks={tab === 'thanks'}
                />
              </div>
            )}
            <section className={styles.settings} aria-label={t('forms.editor.settings')}>
              <fieldset disabled={!canEdit} className={styles.settingsBody}>
                {tab === 'design' ? (
                  <DesignSettings draft={draft} errors={errors} onChange={change} />
                ) : (
                  <ThanksSettings draft={draft} errors={errors} onChange={change} />
                )}
              </fieldset>
            </section>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            onDragStart={({ active }) => setDragged(String(active.id))}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragged(null)}
            accessibility={{
              // Dragging is for the pointer only, so there is nothing to announce.
              announcements: {
                onDragStart: () => undefined,
                onDragOver: () => undefined,
                onDragEnd: () => undefined,
                onDragCancel: () => undefined,
              },
              screenReaderInstructions: { draggable: '' },
            }}
          >
            <div className={cx(styles.columns, canEdit && styles.withPalette)}>
              {canEdit && wide && <FieldPalette fields={fields} onAdd={add} />}
              <div className={styles.canvas}>
                <div className={styles.canvasBar}>
                  {canEdit && !wide && (
                    <Menu
                      label={t('forms.editor.addField')}
                      trigger={(props) => (
                        <Button {...props} size="sm" icon={<IconPlus size={14} />}>
                          {t('forms.editor.addField')}
                        </Button>
                      )}
                      items={PALETTE_GROUPS.flatMap((group) => group.types).map((type) => {
                        const Icon = FIELD_ICONS[type];
                        return {
                          id: type,
                          label: t(`forms.types.${type}`),
                          icon: <Icon size={16} stroke={1.75} />,
                          disabled: !canAdd(fields, type),
                          onSelect: () => add(type),
                        };
                      })}
                    />
                  )}
                  <LanguageToggle value={locale} onChange={setLocale} />
                </div>
                <FormCanvas
                  draft={draft}
                  company={me.tenant?.name ?? ''}
                  locale={locale}
                  selected={selected}
                  errors={errors}
                  canEdit={canEdit}
                  dragging={dragged === null ? null : fields.findIndex((f) => f.id === dragged)}
                  onSelect={select}
                  onMove={(id, to) => change({ fields: moveField(fields, id, to) })}
                  onRemove={remove}
                />
              </div>
              {wide ? (
                <section className={styles.settings} aria-label={t('forms.editor.settings')}>
                  <h2 className={styles.columnTitle}>
                    {t(field ? 'forms.editor.settings' : 'forms.editor.formTexts')}
                  </h2>
                  {settingsContent}
                </section>
              ) : (
                <Drawer
                  open={drawerOpen}
                  onClose={() => setDrawerOpen(false)}
                  title={t(field ? 'forms.editor.settings' : 'forms.editor.formTexts')}
                  closeLabel={t('common.close')}
                >
                  {settingsContent}
                </Drawer>
              )}
            </div>
            <DragOverlay dropAnimation={null}>
              {dragged && <div className={styles.dragged}>{draggedName}</div>}
            </DragOverlay>
          </DndContext>
        )}
      </div>
      {previewing && (
        <PreviewDialog
          draft={draft}
          scriptUrl={scriptUrl}
          locale={locale}
          onLocale={setLocale}
          onClose={() => setPreviewing(false)}
        />
      )}
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </Page>
  );
}
