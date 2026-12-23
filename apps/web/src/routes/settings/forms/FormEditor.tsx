import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import type { FormFieldType, Locale } from '@showflow/shared';
import { IconArrowLeft, IconForms, IconPlus } from '@tabler/icons-react';
import { Alert, Button, cx, Drawer, Menu, Spinner } from '@showflow/ui';
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useBlocker, useParams } from 'react-router';

import { isApiError } from '../../../api/client';
import { useForms, useSaveForm } from '../../../api/hooks';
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
import styles from './editor.module.css';
import { EmbedTab } from './EmbedTab';
import { FieldPalette } from './FieldPalette';
import { FieldSettings, FormTextSettings } from './FieldSettings';
import { FIELD_ICONS, PALETTE_GROUPS, shownLabel } from './fieldTypes';
import { END, FORM_SETTINGS, FormCanvas } from './FormCanvas';
import { WebhooksTab } from './WebhooksTab';

const TABS = ['edit', 'webhooks', 'embed'] as const;
type Tab = (typeof TABS)[number];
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

  // Compared with what was loaded or saved here: a refetch must not touch the draft.
  const [saved, setSaved] = useState(() => toDraft(form));
  const [draft, setDraft] = useState(saved);
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState<Tab>('edit');
  const [locale, setLocale] = useState<Locale>(i18n.language === 'en' ? 'en' : 'de');
  const [selected, setSelected] = useState(FORM_SETTINGS);
  const [newId, setNewId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);

  const { fields } = draft;
  const dirty = canEdit && JSON.stringify(draft) !== JSON.stringify(saved);
  const errors = submitted ? draftErrors(draft) : new Map<string, string>();
  const nameTaken = isApiError(save.error, 409, 'name_taken');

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

  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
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

  const onSave = () => {
    setSubmitted(true);
    const first = draftErrors(draft).keys().next().value;
    if (first !== undefined) {
      if (EMBED_SETTINGS.includes(first)) setTab('embed');
      else {
        setTab('edit');
        select(first === 'accentColor' ? FORM_SETTINGS : first);
      }
      return;
    }
    if (Object.keys(changedBody(draft, saved)).length === 0) {
      setDraft(saved);
      setSubmitted(false);
      return;
    }
    save.mutate(
      { id: form.id, body: changedBody(draft, saved) },
      {
        onSuccess: (data) => {
          if (!data.form) return;
          const next = toDraft(data.form);
          setSaved(next);
          setDraft((current) => rebase(current, draft, next));
          setSubmitted(false);
        },
        onError: (error) => {
          if (isApiError(error, 409, 'name_taken')) setTab('embed');
        },
      },
    );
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
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length]!;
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
          error={errors.get(field.id)}
          isNew={field.id === newId}
          onChange={(patch) => change({ fields: patchField(fields, field.id, patch) })}
        />
      ) : (
        <FormTextSettings
          texts={draft.texts}
          accentColor={draft.accentColor}
          colorError={errors.has('accentColor') ? t(errors.get('accentColor')!) : undefined}
          onTexts={(texts) => change({ texts })}
          onColor={(accentColor) => change({ accentColor })}
        />
      )}
    </fieldset>
  );

  return (
    <Page
      title={form.name}
      icon={<IconForms size={16} stroke={1.75} />}
      actions={
        canEdit && (
          <>
            <span role="status" className={styles.saveState}>
              {dirty ? t('forms.editor.unsaved') : save.isSuccess ? t('common.saved') : ''}
            </span>
            <Button variant="primary" size="sm" loading={save.isPending} onClick={onSave}>
              {t('common.save')}
            </Button>
          </>
        )
      }
      toolbar={
        <>
          <Link to="/settings/forms" className={styles.back}>
            <IconArrowLeft size={14} aria-hidden />
            {t('forms.editor.all')}
          </Link>
          <div role="tablist" aria-label={form.name} className={styles.tabs} onKeyDown={onTabKey}>
            {TABS.map((id) => (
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
        {(!canEdit || (save.isError && !nameTaken)) && (
          <div className={styles.notice}>
            {!canEdit && <Alert tone="info">{t('common.readOnly')}</Alert>}
            {save.isError && !nameTaken && (
              <Alert tone="error">{errorMessage(t, save.error)}</Alert>
            )}
          </div>
        )}
        {tab === 'webhooks' ? (
          <WebhooksTab formId={form.id} />
        ) : tab === 'embed' ? (
          <EmbedTab
            form={form}
            scriptUrl={scriptUrl}
            draft={draft}
            errors={errors}
            nameTaken={nameTaken}
            canEdit={canEdit}
            onChange={change}
          />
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
                  <div
                    role="group"
                    aria-label={t('forms.editor.previewLanguage')}
                    className={styles.languages}
                  >
                    {(['de', 'en'] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        lang={value}
                        aria-pressed={locale === value}
                        className={cx(styles.language, locale === value && styles.languageActive)}
                        onClick={() => setLocale(value)}
                      >
                        {value === 'de' ? 'Deutsch' : 'English'}
                      </button>
                    ))}
                  </div>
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
                    {t(field ? 'forms.editor.settings' : 'forms.editor.textsAndColor')}
                  </h2>
                  {settingsContent}
                </section>
              ) : (
                <Drawer
                  open={drawerOpen}
                  onClose={() => setDrawerOpen(false)}
                  title={t(field ? 'forms.editor.settings' : 'forms.editor.textsAndColor')}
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
