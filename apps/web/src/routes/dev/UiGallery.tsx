/**
 * Component gallery, development only (see router.tsx): not part of the
 * production bundle. Copy here is demo content, so it is not translated.
 */
import { useState } from 'react';
import {
  IconAbc,
  IconCalendar,
  IconFilter,
  IconInbox,
  IconLayoutDashboard,
  IconMapPin,
  IconPlus,
  IconSortDescending,
  IconTrash,
} from '@tabler/icons-react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Checkbox,
  Chip,
  Dialog,
  Drawer,
  EmptyState,
  Field,
  FormRow,
  FormStack,
  IconButton,
  Input,
  Menu,
  PageHeader,
  Panel,
  Select,
  Sidebar,
  SidebarItemContent,
  SidebarSection,
  StatusChip,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Toolbar,
  Tr,
  sidebarItemClass,
  type LeadStatusTone,
} from '@showflow/ui';

import { formatCurrency, formatDateTime } from '../../i18n/format';
import styles from './UiGallery.module.css';

const STATUSES: Array<[LeadStatusTone, string]> = [
  ['new', 'Neu'],
  ['contacted', 'Kontaktiert'],
  ['appointment', 'Termin'],
  ['visited', 'Besucht'],
  ['sale', 'Verkauf'],
  ['cancelled', 'Storniert'],
];

const ROWS = [
  { id: '1', name: 'Hamburg', city: '20095 Hamburg', status: 'new' as const, value: 0 },
  { id: '2', name: 'Berlin', city: '10115 Berlin', status: 'appointment' as const, value: 0 },
  { id: '3', name: 'München', city: '80331 München', status: 'sale' as const, value: 18450.5 },
  { id: '4', name: 'Köln', city: '50667 Köln', status: 'cancelled' as const, value: 0 },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel padded className={styles.section}>
      <h2 className={styles.heading}>{title}</h2>
      {children}
    </Panel>
  );
}

export function UiGallery() {
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>UI components</h1>

      <Section title="Colours">
        <div className={styles.swatches}>
          {[
            'bg-app',
            'bg-surface',
            'border',
            'border-light',
            'text',
            'text-secondary',
            'accent',
            'accent-tint',
            'channel-paid',
            'channel-organic',
            'channel-direct',
            'warning-bg',
          ].map((name) => (
            <div key={name} className={styles.swatch}>
              <span style={{ background: `var(--color-${name})` }} />
              <code>--color-{name}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Buttons">
        <div className={styles.row}>
          <Button variant="primary" icon={<IconPlus size={14} />}>
            Primary
          </Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" icon={<IconTrash size={14} />}>
            Danger
          </Button>
          <Button loading>Loading</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <IconButton icon={<IconFilter size={16} />} label="Filter" />
        </div>
      </Section>

      <Section title="Form controls">
        <FormStack>
          <FormRow>
            <Field label="Name" required hint="As shown to customers">
              <Input placeholder="Küchenstudio Weber" />
            </Field>
            <Field label="E-Mail" error="Bitte eine gültige E-Mail-Adresse eingeben.">
              <Input type="email" defaultValue="kontakt@" />
            </Field>
          </FormRow>
          <FormRow>
            <Field label="Standort">
              <Select
                placeholder="Bitte wählen"
                options={ROWS.map((r) => ({ value: r.id, label: r.name }))}
              />
            </Field>
            <Field label="Suche">
              <Input icon={<IconMapPin size={14} />} placeholder="PLZ oder Ort" />
            </Field>
          </FormRow>
          <Checkbox label="SMS-Benachrichtigung" description="Separate consent is stored." />
          <Input disabled value="Disabled" readOnly />
        </FormStack>
      </Section>

      <Section title="Chips, badges, status">
        <div className={styles.row}>
          <Chip icon={<IconFilter size={12} />}>Filter</Chip>
          <Chip active onRemove={() => {}} removeLabel="Remove filter">
            Kanal: Paid
          </Chip>
          <Chip icon={<IconSortDescending size={12} />}>Neueste zuerst</Chip>
          <Badge>Neutral</Badge>
          <Badge tone="accent">Accent</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="danger">Danger</Badge>
        </div>
        <div className={styles.row}>
          {STATUSES.map(([status, label]) => (
            <StatusChip key={status} status={status} label={label} />
          ))}
        </div>
      </Section>

      <Section title="Alerts">
        <FormStack>
          <Alert tone="info">Info message.</Alert>
          <Alert tone="success">Changes saved.</Alert>
          <Alert tone="warning" title="Escalation pending">
            No acknowledgement for 12 minutes.
          </Alert>
          <Alert tone="error">Something went wrong.</Alert>
        </FormStack>
      </Section>

      <Section title="Page panel with header, toolbar and table">
        <Panel>
          <PageHeader
            title="Anfragen"
            icon={<IconInbox size={16} />}
            actions={
              <Button variant="primary" size="sm" icon={<IconPlus size={14} />}>
                Neu
              </Button>
            }
          />
          <Toolbar
            label="View"
            end={<Chip icon={<IconSortDescending size={12} />}>Sortieren</Chip>}
          >
            <Chip icon={<IconFilter size={12} />}>Filter</Chip>
            <Chip active onRemove={() => {}}>
              Standort: Hamburg
            </Chip>
          </Toolbar>
          <Table label="Demo">
            <THead>
              <Tr>
                <Th icon={<IconAbc size={14} />}>Standort</Th>
                <Th icon={<IconMapPin size={14} />}>Ort</Th>
                <Th>Status</Th>
                <Th icon={<IconCalendar size={14} />}>Erstellt</Th>
                <Th align="end">Umsatz</Th>
              </Tr>
            </THead>
            <TBody>
              {ROWS.map((row) => (
                <Tr
                  key={row.id}
                  selected={selected === row.id}
                  onActivate={() => {
                    setSelected(row.id);
                    setDrawer(true);
                  }}
                >
                  <Td>{row.name}</Td>
                  <Td muted>{row.city}</Td>
                  <Td>
                    <StatusChip
                      status={row.status}
                      label={STATUSES.find(([s]) => s === row.status)?.[1] ?? ''}
                    />
                  </Td>
                  <Td>{formatDateTime('2026-12-21T13:30:00Z')}</Td>
                  <Td align="end">{formatCurrency(row.value)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Panel>
      </Section>

      <Section title="Overlays and menus">
        <div className={styles.row}>
          <Button onClick={() => setDrawer(true)}>Open drawer</Button>
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
          <Menu
            label="Actions"
            items={[
              { id: 'a', label: 'Edit', onSelect: () => {} },
              { id: 'b', label: 'Duplicate', onSelect: () => {} },
              { id: 'c', label: 'Delete', danger: true, onSelect: () => {} },
            ]}
            trigger={(props) => <Button {...props}>Open menu</Button>}
          />
          <Avatar name="Jonas Weber" />
          <Avatar name="Küchenstudio Weber" shape="square" />
        </div>
      </Section>

      <Section title="Sidebar and empty state">
        <div className={styles.sidebarDemo}>
          <Sidebar label="Demo navigation">
            <SidebarSection title="Arbeitsbereich">
              <li>
                <a href="#overview" className={sidebarItemClass(true)}>
                  <SidebarItemContent icon={<IconLayoutDashboard size={16} />} label="Übersicht" />
                </a>
              </li>
              <li>
                <a href="#leads" className={sidebarItemClass(false)}>
                  <SidebarItemContent icon={<IconInbox size={16} />} label="Anfragen" end="12" />
                </a>
              </li>
            </SidebarSection>
          </Sidebar>
          <Panel className={styles.grow}>
            <EmptyState
              icon={<IconInbox size={18} />}
              title="Noch keine Anfragen"
              description="Requests from the website widget appear here."
              action={<Button size="sm">Widget einrichten</Button>}
            />
          </Panel>
        </div>
      </Section>

      <Drawer
        open={drawer}
        onClose={() => setDrawer(false)}
        title="Hamburg"
        closeLabel="Close"
        footer={
          <>
            <Button onClick={() => setDrawer(false)}>Cancel</Button>
            <Button variant="primary">Save</Button>
          </>
        }
      >
        <FormStack>
          <Field label="Name">
            <Input defaultValue="Hamburg" />
          </Field>
          <Field label="Escalation (minutes)">
            <Input type="number" defaultValue={15} />
          </Field>
        </FormStack>
      </Drawer>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        role="alertdialog"
        title="Standort löschen?"
        description="„Hamburg“ wird dauerhaft gelöscht."
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Abbrechen</Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Löschen
            </Button>
          </>
        }
      />
    </div>
  );
}
