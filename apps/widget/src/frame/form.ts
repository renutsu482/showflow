import { branchDate } from '@showflow/shared/branch';
import {
  fillText,
  visibleFields,
  type AnswerValue,
  type Attribution,
  type FormField,
  type TimeWindow,
} from '@showflow/shared/constants';

import { applyDesign } from './design';
import { el } from './dom';
import { localText, type Messages } from './i18n';
import { renderThanks } from './thanks';
import type { FormConfig, FormValues, LeadRequest, SubmitResult } from './types';
import { dateRangeOf, validate } from './validate';

export interface FormDeps {
  config: FormConfig;
  t: Messages;
  parentOrigin: string;
  attribution: () => Attribution;
  /** Values from the address of the page around the form, by parameter. */
  params: () => Record<string, string>;
  submit: (request: LeadRequest) => Promise<SubmitResult>;
  /** Exchanges the load token for a fresh one after the form expired. */
  refreshToken: (old: string) => Promise<string>;
  onSubmitted: () => void;
  /** Shows the form as it is now, after the business changed it, with what was typed. */
  reload: (typed: FormData) => Promise<void>;
  /** Input to start with, by control name. */
  typed?: FormData;
}

/** Name of the form field for an API error path (e.g. "consents.privacy"). */
const fieldOfPath = (path: string) => path.replace(/^(consents|answers)\./, '');

/**
 * The browser checked choices and own questions against the same field list. If the API
 * still refuses them, the business changed the form after it was opened.
 */
const isOutdated = (path: string) => path.startsWith('answers.') || path === 'interest';

function messageFor(field: string, t: Messages): string {
  switch (field) {
    case 'email':
      return t.invalidEmail;
    case 'phone':
      return t.invalidPhone;
    case 'preferredDate':
      return t.invalidDate;
    case 'privacy':
      return t.privacyRequired;
    case 'locationId':
    case 'timeWindow':
      return t.requiredChoice;
    default:
      return t.required;
  }
}

export function renderForm(root: HTMLElement, deps: FormDeps): void {
  const { config, t } = deps;
  const { texts, locale } = config;
  let token = config.token;
  const errorNodes = new Map<string, HTMLElement>();
  const controls = new Map<string, HTMLElement[]>();
  /** Reads the answers to own questions, by field id. */
  const answerReaders = new Map<string, () => AnswerValue | null>();

  applyDesign(config.design, config.accentColor);

  const register = (name: string, ...nodes: HTMLElement[]) => {
    controls.set(name, [...(controls.get(name) ?? []), ...nodes]);
  };

  const errorSlot = (name: string) => {
    const node = el('p', { class: 'error', id: `${name}-error`, hidden: true });
    errorNodes.set(name, node);
    return node;
  };

  const labelText = (text: string, required: boolean) =>
    el(
      'span',
      { class: 'label-text' },
      text,
      required ? null : el('span', { class: 'optional', text: ` (${t.optional})` }),
    );

  const helpNode = (field: FormField) => {
    const text = localText(field.help, locale, '');
    return text ? el('p', { class: 'help', id: `${field.id}-help`, text }) : null;
  };
  const describedBy = (field: FormField) =>
    localText(field.help, locale, '') ? `${field.id}-help ${field.id}-error` : `${field.id}-error`;

  /** Label, help and error around one control. */
  function wrap(field: FormField, standardLabel: string, control: HTMLElement) {
    control.id = field.id;
    control.setAttribute('name', field.id);
    control.setAttribute('aria-describedby', describedBy(field));
    const placeholder = localText(field.placeholder, locale, '');
    if (placeholder) control.setAttribute('placeholder', placeholder);
    if (field.required) control.setAttribute('aria-required', 'true');
    register(field.id, control);
    return el(
      'div',
      { class: 'field' },
      el(
        'label',
        { for: field.id },
        labelText(localText(field.label, locale, standardLabel), field.required),
      ),
      helpNode(field),
      control,
      errorSlot(field.id),
    );
  }

  function select(placeholder: string, options: Array<[string, string]>, value = '') {
    const node = el('select', {}, el('option', { value: '', text: placeholder }));
    for (const [optionValue, label] of options) {
      node.append(el('option', { value: optionValue, text: label }));
    }
    node.value = value;
    return node;
  }

  /** The German text is the stored value, whatever language is shown. */
  const optionsOf = (field: FormField) =>
    field.options.map((o): [string, string] => [o.de, localText(o, locale, o.de)]);

  function preferredDate(field: FormField) {
    const date = el('input', {
      type: 'date',
      min: config.dateRange.min,
      max: config.dateRange.max,
    });
    const windows = el('div', { class: 'choices' });
    for (const window of config.timeWindows) {
      const input = el('input', { type: 'radio', name: 'timeWindow', value: window });
      register('timeWindow', input);
      windows.append(
        el('label', { class: 'choice' }, input, el('span', { text: t.timeWindows[window] })),
      );
    }
    const cell = wrap(field, t.preferredDate, date);
    // The browser writes the date in the visitor's own format.
    cell.insertBefore(el('p', { class: 'help date-shown', hidden: true }), cell.lastChild);
    return el(
      'div',
      { class: 'row' },
      cell,
      el(
        'fieldset',
        { class: 'field', 'aria-describedby': 'timeWindow-error' },
        el('legend', {}, labelText(t.timeWindow, false)),
        windows,
        errorSlot('timeWindow'),
      ),
    );
  }

  function multiselect(field: FormField) {
    const boxes = optionsOf(field).map(([value, label]) => {
      const input = el('input', { type: 'checkbox', name: field.id, value });
      return { input, node: el('label', { class: 'check' }, input, el('span', { text: label })) };
    });
    register(field.id, ...boxes.map((b) => b.input));
    answerReaders.set(field.id, () => {
      const chosen = boxes.filter((b) => b.input.checked).map((b) => b.input.value);
      return chosen.length > 0 ? chosen : null;
    });
    return el(
      'fieldset',
      { class: 'field', id: field.id, 'aria-describedby': describedBy(field) },
      el('legend', {}, labelText(localText(field.label, locale, ''), field.required)),
      helpNode(field),
      el('div', { class: 'checks' }, ...boxes.map((b) => b.node)),
      errorSlot(field.id),
    );
  }

  function checkbox(field: FormField) {
    const input = el('input', {
      type: 'checkbox',
      id: field.id,
      name: field.id,
      'aria-describedby': describedBy(field),
    });
    if (field.required) input.setAttribute('aria-required', 'true');
    register(field.id, input);
    answerReaders.set(field.id, () => input.checked);
    const label = labelText(localText(field.label, locale, ''), field.required);
    return el(
      'div',
      { class: 'field' },
      el('label', { class: 'check', for: field.id }, input, label),
      helpNode(field),
      errorSlot(field.id),
    );
  }

  /** An own question with a single control. */
  function question(
    field: FormField,
    control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  ) {
    answerReaders.set(field.id, () => {
      const value = control.value.trim();
      if (!value) return null;
      return field.type === 'number' ? Number(value) : value;
    });
    return wrap(field, '', control);
  }

  function render(field: FormField): HTMLElement | null {
    const content = localText(field.label, locale, '');
    switch (field.type) {
      case 'locationId': {
        const { locations } = config;
        return wrap(
          field,
          t.location,
          select(
            t.chooseLocation,
            locations.map((l) => [
              l.id,
              l.city && l.city !== l.name ? `${l.name} (${l.city})` : l.name,
            ]),
            locations.length === 1 ? locations[0]!.id : '',
          ),
        );
      }
      case 'preferredDate':
        return preferredDate(field);
      case 'interest':
        return wrap(field, t.interest, select(t.chooseInterest, optionsOf(field)));
      case 'name':
        return wrap(
          field,
          t.name,
          el('input', { type: 'text', autocomplete: 'name', maxlength: '200' }),
        );
      case 'email':
        return wrap(
          field,
          t.email,
          el('input', {
            type: 'email',
            autocomplete: 'email',
            inputmode: 'email',
            maxlength: '254',
          }),
        );
      case 'phone':
        return wrap(
          field,
          t.phone,
          el('input', { type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: '30' }),
        );
      case 'heading':
        return el('h2', { class: 'heading', text: content });
      case 'paragraph':
        return el('p', { class: 'paragraph', text: content });
      case 'text':
        return question(field, el('input', { type: 'text', maxlength: '200' }));
      case 'textarea':
        return question(field, el('textarea', { rows: '4', maxlength: '2000' }));
      case 'number':
        return question(field, el('input', { type: 'number', inputmode: 'decimal', step: 'any' }));
      case 'date':
        return question(field, el('input', { type: 'date', max: '9999-12-31' }));
      case 'select':
        return question(field, select(t.chooseInterest, optionsOf(field)));
      case 'multiselect':
        return multiselect(field);
      case 'checkbox':
        return checkbox(field);
      case 'hidden':
        return null;
    }
  }

  const alert = el('div', { class: 'alert', role: 'alert', hidden: true });
  const form = el('form', { class: 'form', novalidate: true });

  form.append(
    el('h1', { class: 'title', text: localText(texts.title, locale, t.title) }),
    el('p', {
      class: 'intro',
      text: fillText(localText(texts.intro, locale, t.intro), { company: config.company }),
    }),
    alert,
  );

  const fields = el('div', { class: 'fields' });
  const cells = new Map<string, HTMLElement>();
  for (const field of config.fields) {
    const cell = render(field);
    if (!cell) continue;
    cell.classList.add(`w-${field.width}`);
    fields.append(cell);
    cells.set(field.id, cell);
  }
  form.append(fields);

  // Honeypot: invisible to people and screen readers, tempting for bots.
  form.append(
    el(
      'div',
      { class: 'hp', 'aria-hidden': 'true' },
      el(
        'label',
        {},
        'Website',
        el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' }),
      ),
    ),
  );

  const consentBox = (name: 'privacy' | 'marketing' | 'sms', required: boolean) => {
    const input = el('input', {
      type: 'checkbox',
      id: name,
      name,
      'aria-describedby': `${name}-error`,
    });
    if (required) input.setAttribute('aria-required', 'true');
    register(name, input);
    const text = el('span', { text: config.consents[name].text });
    if (name === 'privacy') {
      text.append(
        ' ',
        el('a', {
          href: config.privacyPolicyUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t.privacyLink,
        }),
      );
    }
    return el(
      'div',
      { class: 'consent' },
      el('label', { class: 'check' }, input, text),
      errorSlot(name),
    );
  };

  const submitLabel = localText(texts.button, locale, t.submit);
  const button = el('button', { type: 'submit', class: 'submit', text: submitLabel });
  form.append(
    el(
      'div',
      { class: 'consents' },
      consentBox('privacy', true),
      consentBox('marketing', false),
      consentBox('sms', false),
    ),
    button,
  );

  root.replaceChildren(form);

  if (deps.typed) {
    for (const [name, nodes] of controls) {
      // Consent is given anew: its text may have changed as well.
      if (Object.hasOwn(config.consents, name)) continue;
      const typed = deps.typed.getAll(name).map(String);
      for (const node of nodes) {
        if (node instanceof HTMLInputElement && /^(checkbox|radio)$/.test(node.type)) {
          node.checked = typed.includes(node.value);
        } else if (node instanceof HTMLSelectElement) {
          const option = [...node.options].find((o) => typed.includes(o.value));
          if (option) node.value = option.value;
        } else if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
          node.value = typed[0] ?? '';
        }
      }
    }
  }

  /** Date limits and format of the chosen branch. */
  function followBranch() {
    const date = form.querySelector<HTMLInputElement>('[name=preferredDate]');
    const shown = form.querySelector<HTMLElement>('.date-shown');
    const error = errorNodes.get('preferredDate');
    if (!date || !shown || !error) return;
    const id = String(new FormData(form).get('locationId') ?? '');
    const country = config.locations.find((l) => l.id === id)?.country;
    const { min, max } = dateRangeOf(config, id);
    date.min = min;
    date.max = max;
    shown.hidden = !date.value || !country;
    shown.textContent = date.value && country ? branchDate(date.value, country) : '';
    const outside = date.value !== '' && (date.value < min || date.value > max);
    error.hidden = !outside;
    error.textContent = outside ? t.invalidDate : '';
    if (outside) date.setAttribute('aria-invalid', 'true');
    else date.removeAttribute('aria-invalid');
  }

  /** Fields to show for the current answers. */
  const shownFields = () => {
    const answers = Object.fromEntries([...answerReaders].map(([id, read]) => [id, read()]));
    const interest = String(new FormData(form).get('interest') ?? '');
    return visibleFields(config.fields, { ...answers, interest });
  };
  // Only out of sight: what was typed is there again when the field comes back.
  const showFields = () => {
    const shown = shownFields();
    for (const [id, cell] of cells) cell.hidden = !shown.has(id);
  };
  form.addEventListener('change', showFields);
  form.addEventListener('change', (event) => {
    const { name } = event.target as HTMLInputElement;
    if (name === 'locationId' || name === 'preferredDate') followBranch();
  });
  showFields();
  followBranch();

  const showAlert = (message: string | null) => {
    alert.textContent = message ?? '';
    alert.hidden = !message;
    // The button is far below on long forms. With field errors the first field has the focus.
    if (message && message !== t.fixErrors) alert.scrollIntoView({ block: 'center' });
  };

  const showChanged = () => {
    const again = el('button', { type: 'button', class: 'reload', text: t.reload });
    again.addEventListener('click', () => {
      deps.reload(new FormData(form)).catch(() => showAlert(t.failed));
    });
    showAlert(t.formChanged);
    alert.append(' ', again);
  };

  const showErrors = (errors: Record<string, string>) => {
    for (const [name, node] of errorNodes) {
      const message = errors[name];
      node.textContent = message ?? '';
      node.hidden = !message;
      for (const control of controls.get(name) ?? []) {
        if (message) control.setAttribute('aria-invalid', 'true');
        else control.removeAttribute('aria-invalid');
      }
    }
    const first = [...errorNodes.keys()].find((name) => errors[name]);
    if (first) controls.get(first)?.[0]?.focus();
  };

  /** Input of the fields on screen. */
  const values = (shown: Set<string>): FormValues => {
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    const showsDate = shown.has('preferredDate');
    const answers: FormValues['answers'] = {};
    for (const [id, read] of answerReaders) {
      if (!shown.has(id)) continue;
      const value = read();
      if (value !== null) answers[id] = value;
    }
    return {
      locationId: text('locationId'),
      preferredDate: showsDate ? text('preferredDate') : '',
      timeWindow: showsDate ? text('timeWindow') : '',
      interest: shown.has('interest') ? text('interest') : '',
      name: text('name'),
      email: text('email'),
      phone: text('phone'),
      website: text('website'),
      answers,
      privacy: data.has('privacy'),
      marketing: data.has('marketing'),
      sms: data.has('sms'),
    };
  };

  const hiddenValues = (): Record<string, string> => {
    const params = deps.params();
    return Object.fromEntries(
      config.fields.flatMap(({ id, param }) =>
        param !== undefined && Object.hasOwn(params, param) ? [[id, params[param]!]] : [],
      ),
    );
  };

  /** Controls with input the browser cannot read, such as letters in a number field. */
  const unreadable = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    for (const [name, nodes] of controls) {
      if (cells.get(name)?.hidden) continue;
      if (nodes.some((node) => node instanceof HTMLInputElement && node.validity.badInput)) {
        errors[name] = t.invalidValue;
      }
    }
    return errors;
  };

  /** Whether the visitor can see and correct the field of an API error. */
  const isOnScreen = (name: string) => {
    const field = errorNodes.get(name)?.parentElement;
    return !!field && !field.closest('[hidden]');
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    // Some browsers fill in a form without a change event.
    showFields();
    followBranch();
    const shown = shownFields();
    const v = values(shown);
    const errors = { ...validate(v, config, t, shown), ...unreadable() };
    showErrors(errors);
    if (Object.keys(errors).length > 0) {
      showAlert(t.fixErrors);
      return;
    }
    showAlert(null);

    const request: LeadRequest = {
      token,
      website: v.website,
      parentOrigin: deps.parentOrigin,
      locale,
      locationId: v.locationId,
      preferredDate: v.preferredDate || null,
      timeWindow: (v.timeWindow || null) as TimeWindow | null,
      interest: v.interest || null,
      name: v.name.trim(),
      email: v.email.trim(),
      phone: v.phone.trim(),
      answers: v.answers,
      hidden: hiddenValues(),
      consents: { privacy: v.privacy, marketing: v.marketing, sms: v.sms },
      consentTextIds: {
        privacy: config.consents.privacy.id,
        marketing: config.consents.marketing.id,
        sms: config.consents.sms.id,
      },
      attribution: deps.attribution(),
    };

    button.disabled = true;
    button.textContent = t.sending;
    try {
      const result = await deps.submit(request);
      if (result.ok) {
        renderThanks(root, config, t, request);
        deps.onSubmitted();
        return;
      }
      if (result.code === 'validation_error' && result.fields?.length) {
        const paths = result.fields.map((f) => f.path);
        if (paths.some((path) => isOutdated(path) || !isOnScreen(fieldOfPath(path)))) {
          showChanged();
          return;
        }
        const names = paths.map(fieldOfPath);
        showErrors(Object.fromEntries(names.map((name) => [name, messageFor(name, t)])));
        showAlert(t.fixErrors);
        return;
      }
      if (result.code === 'form_expired' || result.code === 'invalid_token') {
        token = await deps.refreshToken(token);
        showAlert(t.expired);
      } else if (result.status === 429) showAlert(t.rateLimited);
      else if (result.status === 403) showAlert(t.notAllowed);
      else showAlert(t.failed);
    } catch {
      showAlert(t.failed);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = submitLabel;
      }
    }
  });
}
