import type { Attribution, TimeWindow } from '@showflow/shared/constants';

import { el } from './dom';
import type { Messages } from './i18n';
import type { FieldName, FormConfig, FormValues, LeadRequest, SubmitResult } from './types';
import { validate } from './validate';

export interface FormDeps {
  config: FormConfig;
  t: Messages;
  parentOrigin: string;
  attribution: () => Attribution;
  submit: (request: LeadRequest) => Promise<SubmitResult>;
  /** Fetches a fresh load token after the form expired. */
  refreshToken: () => Promise<string>;
  onSubmitted: () => void;
}

const fill = (text: string, company: string) => text.replaceAll('{company}', company);

/** Maps an API error path (e.g. "consents.privacy") to a form field. */
function fieldOfPath(path: string): FieldName | null {
  const [head, tail] = path.split('.');
  if (head === 'consents' && (tail === 'privacy' || tail === 'marketing' || tail === 'sms')) {
    return tail;
  }
  const known: FieldName[] = [
    'locationId',
    'preferredDate',
    'timeWindow',
    'interest',
    'name',
    'email',
    'phone',
  ];
  return known.includes(head as FieldName) ? (head as FieldName) : null;
}

function messageFor(field: FieldName, t: Messages): string {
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
    case 'interest':
    case 'timeWindow':
      return t.requiredChoice;
    default:
      return t.required;
  }
}

export function renderForm(root: HTMLElement, deps: FormDeps): void {
  const { config, t } = deps;
  let token = config.token;
  const errorNodes = new Map<FieldName, HTMLElement>();
  const controls = new Map<FieldName, HTMLElement[]>();

  const register = (name: FieldName, ...nodes: HTMLElement[]) => {
    controls.set(name, [...(controls.get(name) ?? []), ...nodes]);
  };

  const errorSlot = (name: FieldName) => {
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

  function field(name: FieldName, label: string, control: HTMLElement, required: boolean) {
    control.id = name;
    control.setAttribute('name', name);
    control.setAttribute('aria-describedby', `${name}-error`);
    if (required) control.setAttribute('aria-required', 'true');
    register(name, control);
    return el(
      'div',
      { class: 'field' },
      el('label', { for: name }, labelText(label, required)),
      control,
      errorSlot(name),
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

  const alert = el('div', { class: 'alert', role: 'alert', hidden: true });
  const form = el('form', { class: 'form', novalidate: true });

  form.append(
    el('h1', { class: 'title', text: t.title }),
    el('p', { class: 'intro', text: fill(t.intro, config.company) }),
    alert,
  );

  const singleLocation = config.locations.length === 1 ? config.locations[0]!.id : '';
  form.append(
    field(
      'locationId',
      t.location,
      select(
        t.chooseLocation,
        config.locations.map((l) => [
          l.id,
          l.city && l.city !== l.name ? `${l.name} (${l.city})` : l.name,
        ]),
        singleLocation,
      ),
      true,
    ),
  );

  if (config.fields.preferredDate.enabled) {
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
    form.append(
      el(
        'div',
        { class: 'row' },
        field('preferredDate', t.preferredDate, date, config.fields.preferredDate.required),
        el(
          'fieldset',
          { class: 'field', 'aria-describedby': 'timeWindow-error' },
          el('legend', {}, labelText(t.timeWindow, false)),
          windows,
          errorSlot('timeWindow'),
        ),
      ),
    );
  }

  if (config.fields.interest.enabled) {
    form.append(
      field(
        'interest',
        t.interest,
        select(
          t.chooseInterest,
          config.interestOptions.map((o) => [o, o]),
        ),
        config.fields.interest.required,
      ),
    );
  }

  form.append(
    field(
      'name',
      t.name,
      el('input', { type: 'text', autocomplete: 'name', maxlength: '200' }),
      true,
    ),
    el(
      'div',
      { class: 'row' },
      field(
        'email',
        t.email,
        el('input', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '254' }),
        true,
      ),
      field(
        'phone',
        t.phone,
        el('input', { type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: '30' }),
        true,
      ),
    ),
  );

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

  const button = el('button', { type: 'submit', class: 'submit', text: t.submit });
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

  const showAlert = (message: string | null) => {
    alert.textContent = message ?? '';
    alert.hidden = !message;
  };

  const showErrors = (errors: Partial<Record<FieldName, string>>) => {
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

  const values = (): FormValues => {
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '');
    return {
      locationId: text('locationId'),
      preferredDate: text('preferredDate'),
      timeWindow: text('timeWindow'),
      interest: text('interest'),
      name: text('name'),
      email: text('email'),
      phone: text('phone'),
      website: text('website'),
      privacy: data.has('privacy'),
      marketing: data.has('marketing'),
      sms: data.has('sms'),
    };
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const v = values();
    const errors = validate(v, config, t);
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
      locale: config.locale,
      locationId: v.locationId,
      preferredDate: v.preferredDate || null,
      timeWindow: (v.timeWindow || null) as TimeWindow | null,
      interest: v.interest || null,
      name: v.name.trim(),
      email: v.email.trim(),
      phone: v.phone.trim(),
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
        root.replaceChildren(
          el(
            'div',
            { class: 'success', role: 'status' },
            el('h1', { class: 'title', text: t.successTitle }),
            el('p', { text: t.successText }),
          ),
        );
        deps.onSubmitted();
        return;
      }
      if (result.code === 'validation_error' && result.fields?.length) {
        const fieldErrors: Partial<Record<FieldName, string>> = {};
        for (const { path } of result.fields) {
          const name = fieldOfPath(path);
          if (name) fieldErrors[name] = messageFor(name, t);
        }
        if (Object.keys(fieldErrors).length > 0) {
          showErrors(fieldErrors);
          showAlert(t.fixErrors);
          return;
        }
      }
      if (result.code === 'form_expired' || result.code === 'invalid_token') {
        token = await deps.refreshToken();
        showAlert(t.expired);
      } else if (result.status === 429) showAlert(t.rateLimited);
      else if (result.status === 403) showAlert(t.notAllowed);
      else showAlert(t.failed);
    } catch {
      showAlert(t.failed);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = t.submit;
      }
    }
  });
}
