<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import ProgressBar from 'primevue/progressbar';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { datumFeld, datumVorTagen, leseDatum, planeAufraeumen, ueberblick, zaehleJeSchema, zeitVon } from '@/utils/aufraeumen';
import { formatBytes, formatDatumZeit, formatFormat, istSqliteFormat } from '@/utils/format';
import type { SicherungsDatei } from '@/types/bridge';

/** Namen der links ausgewählten Schemas; ohne Auswahl zeigt die Verwaltung alle Sicherungen. */
const props = defineProps<{ auswahl: string[] }>();

const store = useSicherungenStore();
const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sitzung = useSitzungStore();

type Zeile = SicherungsDatei & { zeit: number };

const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);

/** Sicherungen der gewählten Schemas (alle, wenn keines gewählt ist). */
const imBereich = computed<SicherungsDatei[]>(() => {
  const namen = new Set(props.auswahl);
  return namen.size === 0 ? store.liste : store.liste.filter((d) => d.schema !== null && namen.has(d.schema));
});
const uebersicht = computed(() => ueberblick(imBereich.value));
const gesamtBytes = computed(() => imBereich.value.reduce((s, d) => s + d.bytes, 0));
const ohneSicherung = computed(() => props.auswahl.filter((n) => !imBereich.value.some((d) => d.schema === n)));

/* ── Tabelle ───────────────────────────────────────────── */
const formatFilter = ref<'alle' | 'sql' | 'sqlite'>('alle');
const FORMATE = [
  { label: 'Alle Formate', wert: 'alle' },
  { label: 'Nur SQL-Dumps', wert: 'sql' },
  { label: 'Nur SQLite', wert: 'sqlite' },
];
const zeilen = computed<Zeile[]>(() =>
  imBereich.value
    .filter((d) => formatFilter.value === 'alle' || (formatFilter.value === 'sqlite') === istSqliteFormat(d.format))
    .map((d) => ({ ...d, zeit: zeitVon(d) })),
);
const markiert = ref<Zeile[]>([]);

/* ── Aufräumen ─────────────────────────────────────────── */
const datum = ref('');
const behalten = ref(1);
const VORGABEN = [
  { label: '1 Monat', tage: 30 },
  { label: '3 Monate', tage: 90 },
  { label: '6 Monate', tage: 180 },
  { label: '1 Jahr', tage: 365 },
];
const grenze = computed(() => leseDatum(datum.value));
const plan = computed(() => planeAufraeumen(imBereich.value, grenze.value, behalten.value ?? 0));
const loeschPfade = computed(() => new Set(plan.value.loeschen.map((d) => d.pfad)));
const geschuetztePfade = computed(() => new Set(plan.value.geschuetzt.map((d) => d.pfad)));

function vorgabe(tage: number): void {
  datum.value = datumFeld(datumVorTagen(tage));
}
const vorgabeAktiv = (tage: number) => datum.value === datumFeld(datumVorTagen(tage));

/** Dateien, die tatsächlich in der Tabelle sichtbar und markiert sind. */
watch(
  () => zeilen.value,
  (z) => {
    const pfade = new Set(z.map((d) => d.pfad));
    markiert.value = markiert.value.filter((d) => pfade.has(d.pfad));
  },
);

const rowClass = (z: Zeile) => (loeschPfade.value.has(z.pfad) ? 'wird-geloescht' : '');

/* ── Löschen ───────────────────────────────────────────── */
interface Anfrage {
  titel: string;
  dateien: SicherungsDatei[];
  /** Schemas, von denen danach keine Sicherung mehr übrig bliebe. */
  ohneRest: string[];
}
const anfrage = ref<Anfrage | null>(null);
const laeuft = ref(false);
const erledigt = ref(0);
const gesamt = ref(0);
const ergebnis = ref<{ geloescht: number; bytes: number; fehler: { name: string; fehler: string }[] } | null>(null);

function fragen(titel: string, dateien: SicherungsDatei[]): void {
  if (dateien.length === 0) return;
  const weg = new Set(dateien.map((d) => d.pfad));
  const betroffen = new Set(dateien.map((d) => d.schema).filter((s): s is string => s !== null));
  const ohneRest = [...betroffen].filter((s) => store.liste.filter((d) => d.schema === s).every((d) => weg.has(d.pfad))).sort();
  ergebnis.value = null;
  anfrage.value = { titel, dateien, ohneRest };
}

async function loeschen(): Promise<void> {
  const a = anfrage.value;
  if (a === null || laeuft.value) return;
  laeuft.value = true;
  erledigt.value = 0;
  gesamt.value = a.dateien.length;
  anfrage.value = null;
  try {
    ergebnis.value = await store.loeschenMehrere(a.dateien, (n) => (erledigt.value = n));
    markiert.value = [];
  } finally {
    laeuft.value = false;
  }
}

const zusammenfassung = computed(() => (anfrage.value ? zaehleJeSchema(anfrage.value.dateien) : []));
const anfrageBytes = computed(() => anfrage.value?.dateien.reduce((s, d) => s + d.bytes, 0) ?? 0);

function wiederherstellen(datei: SicherungsDatei): void {
  void restore.oeffnenMit(
    sitzung.schemata.map((s) => s.name),
    datei,
  );
}

const bereichText = computed(() => {
  if (props.auswahl.length === 0) return 'Alle Schemas';
  return props.auswahl.length <= 3 ? props.auswahl.join(', ') : `${props.auswahl.length} Schemas`;
});
const tag = (d: number) => formatDatumZeit(d).split(',')[0];
</script>

<template>
  <section class="karte verwaltung" aria-label="Sicherungen verwalten">
    <header class="verwaltung-kopf">
      <Button label="Aktionen" icon="pi pi-arrow-left" severity="secondary" text size="small" :disabled="laeuft" @click="store.schliessen()" />
      <h2>Sicherungen verwalten</h2>
      <Button
        icon="pi pi-refresh"
        severity="secondary"
        text
        rounded
        aria-label="Aktualisieren"
        v-tooltip.bottom="'Ordner neu lesen'"
        :loading="store.laedt"
        :disabled="laeuft"
        @click="store.laden()"
      />
    </header>

    <p class="gedaempft verwaltung-bereich">
      <i class="pi pi-filter" aria-hidden="true" />
      <strong>{{ bereichText }}</strong>
      <template v-if="auswahl.length === 0"> · Links Schemas auswählen, um die Ansicht einzugrenzen.</template>
      <template v-else> · folgt der Auswahl links.</template>
      <br />
      Ordner: <span class="auswaehlbar">{{ sicherung.zielordner ?? '(noch nicht gewählt – siehe Einstellungen)' }}</span>
    </p>

    <Message v-if="store.fehler" severity="error" :closable="false" role="alert">{{ store.fehler }}</Message>
    <Message v-if="ohneSicherung.length > 0" severity="info" :closable="false">
      Keine Sicherungen für: {{ ohneSicherung.join(', ') }}.
    </Message>

    <!-- Überblick -->
    <div v-if="uebersicht.length > 0" class="verwaltung-ueberblick">
      <div class="verwaltung-summe">
        <strong>{{ imBereich.length }}</strong> Sicherungen · <strong>{{ formatBytes(gesamtBytes) }}</strong>
      </div>
      <DataTable v-if="uebersicht.length > 1" :value="uebersicht" size="small" data-key="schema">
        <Column field="schema" header="Schema" />
        <Column header="Anzahl" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ data.anzahl }}</template>
        </Column>
        <Column header="Größe" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ formatBytes(data.bytes) }}</template>
        </Column>
        <Column header="Älteste">
          <template #body="{ data }">{{ tag(data.aelteste) }}</template>
        </Column>
        <Column header="Neueste">
          <template #body="{ data }">{{ tag(data.neueste) }}</template>
        </Column>
      </DataTable>
      <p v-else class="gedaempft">
        {{ uebersicht[0].schema }}: älteste vom {{ tag(uebersicht[0].aelteste) }}, neueste vom {{ tag(uebersicht[0].neueste) }}.
      </p>
    </div>

    <!-- Aufräumen -->
    <section class="aufraeumen" aria-labelledby="aufraeumen-titel">
      <h3 id="aufraeumen-titel"><i class="pi pi-eraser" aria-hidden="true" /> Aufräumen</h3>
      <p class="gedaempft">Alte Sicherungen der ausgewählten Schemas löschen. Die Vorschau zeigt in der Tabelle, was entfiele.</p>
      <div class="aufraeumen-zeile">
        <label for="aufraeumen-datum">Älter als</label>
        <InputText id="aufraeumen-datum" v-model="datum" type="date" :disabled="beschaeftigt || laeuft" />
        <div class="aufraeumen-vorgaben" role="group" aria-label="Schnellauswahl">
          <Button
            v-for="v in VORGABEN"
            :key="v.tage"
            :label="v.label"
            size="small"
            :severity="vorgabeAktiv(v.tage) ? undefined : 'secondary'"
            :outlined="!vorgabeAktiv(v.tage)"
            :disabled="beschaeftigt || laeuft"
            @click="vorgabe(v.tage)"
          />
        </div>
      </div>
      <div class="aufraeumen-zeile">
        <label for="aufraeumen-behalten">Je Schema mindestens die neuesten</label>
        <InputNumber v-model="behalten" input-id="aufraeumen-behalten" :min="0" :max="99" show-buttons button-layout="horizontal" :allow-empty="false" fluid style="max-width: 9rem" :disabled="beschaeftigt || laeuft" />
        <span class="gedaempft">behalten</span>
      </div>

      <Message v-if="datum === '' || grenze === null" severity="secondary" :closable="false">
        {{ datum === '' ? 'Wählen Sie ein Datum oder eine Schnellauswahl. Danach sehen Sie hier, was gelöscht würde.' : 'Bitte ein gültiges Datum angeben.' }}
      </Message>
      <Message v-else-if="plan.loeschen.length === 0" severity="success" :closable="false">
        Vor dem {{ tag(grenze) }} gibt es nichts zu löschen<template v-if="plan.geschuetzt.length > 0">
          ({{ plan.geschuetzt.length }} {{ plan.geschuetzt.length === 1 ? 'Sicherung bleibt' : 'Sicherungen bleiben' }} wegen „mindestens {{ behalten }} behalten“)</template>.
      </Message>
      <Message v-else severity="warn" :closable="false">
        <strong>{{ plan.loeschen.length }} {{ plan.loeschen.length === 1 ? 'Sicherung' : 'Sicherungen' }}</strong>
        ({{ formatBytes(plan.bytes) }}) vor dem {{ tag(grenze) }} würden gelöscht, <strong>{{ plan.bleiben.length + plan.geschuetzt.length }}</strong> bleiben.
        <template v-if="plan.geschuetzt.length > 0"> Davon {{ plan.geschuetzt.length }} nur wegen „mindestens {{ behalten }} behalten“.</template>
      </Message>
      <div class="aufraeumen-fuss">
        <Button
          :label="plan.loeschen.length > 0 ? `${plan.loeschen.length} Sicherungen löschen …` : 'Aufräumen …'"
          icon="pi pi-trash"
          severity="danger"
          :disabled="plan.loeschen.length === 0 || beschaeftigt || laeuft"
          @click="fragen('Alte Sicherungen löschen', plan.loeschen)"
        />
      </div>
    </section>

    <!-- Fortschritt und Ergebnis -->
    <div v-if="laeuft" class="verwaltung-lauf" role="status">
      <p>Sicherungen werden gelöscht … {{ erledigt }} von {{ gesamt }}</p>
      <ProgressBar :value="gesamt ? Math.round((erledigt / gesamt) * 100) : 0" />
    </div>
    <Message v-else-if="ergebnis" :severity="ergebnis.fehler.length > 0 ? 'warn' : 'success'" role="status" @close="ergebnis = null">
      <strong>{{ ergebnis.geloescht }} {{ ergebnis.geloescht === 1 ? 'Sicherung' : 'Sicherungen' }} gelöscht</strong>, {{ formatBytes(ergebnis.bytes) }} frei.
      <ul v-if="ergebnis.fehler.length > 0" class="verwaltung-fehler">
        <li v-for="f in ergebnis.fehler" :key="f.name"><span class="mono">{{ f.name }}</span>: {{ f.fehler }}</li>
      </ul>
    </Message>

    <!-- Sicherungen -->
    <div class="verwaltung-werkzeuge">
      <Select v-model="formatFilter" :options="FORMATE" option-label="label" option-value="wert" aria-label="Format filtern" size="small" />
      <span class="gedaempft">{{ zeilen.length }} angezeigt</span>
      <span class="verwaltung-abstand" />
      <Button
        v-if="markiert.length > 0"
        :label="`${markiert.length} ausgewählte löschen …`"
        icon="pi pi-trash"
        severity="danger"
        outlined
        size="small"
        :disabled="beschaeftigt || laeuft"
        @click="fragen('Ausgewählte Sicherungen löschen', markiert)"
      />
    </div>
    <DataTable
      v-model:selection="markiert"
      :value="zeilen"
      data-key="pfad"
      size="small"
      scrollable
      scroll-height="28rem"
      :loading="store.laedt"
      sort-field="zeit"
      :sort-order="-1"
      removable-sort
      :row-class="rowClass"
    >
      <template #empty>{{ store.laedt ? 'Wird gelesen …' : 'Keine Sicherungen gefunden.' }}</template>
      <Column selection-mode="multiple" header-style="width: 3rem" />
      <Column field="zeit" header="Zeitpunkt" sortable>
        <template #body="{ data }">
          {{ formatDatumZeit(data.zeit) }}
          <Tag v-if="loeschPfade.has(data.pfad)" value="wird gelöscht" severity="danger" />
          <Tag v-else-if="geschuetztePfade.has(data.pfad)" value="bleibt" severity="success" v-tooltip.top="'Wegen „mindestens n behalten“'" />
          <Tag v-if="data.meta?.art === 'sicherheitssicherung'" value="vor Ersetzen" severity="secondary" />
        </template>
      </Column>
      <Column v-if="auswahl.length !== 1" field="schema" header="Schema" sortable>
        <template #body="{ data }">{{ data.schema ?? data.name }}</template>
      </Column>
      <Column header="Rev." body-class="zahl" header-class="zahl">
        <template #body="{ data }">{{ data.meta?.revision ?? '–' }}</template>
      </Column>
      <Column header="Format">
        <template #body="{ data }">{{ formatFormat(data.format) }}</template>
      </Column>
      <Column field="bytes" header="Größe" body-class="zahl" header-class="zahl" sortable>
        <template #body="{ data }">{{ formatBytes(data.bytes) }}</template>
      </Column>
      <Column header="" body-style="text-align: right; white-space: nowrap">
        <template #body="{ data }">
          <Button icon="pi pi-upload" severity="secondary" text rounded aria-label="Wiederherstellen" v-tooltip.top="'Wiederherstellen …'" :disabled="beschaeftigt || laeuft" @click="wiederherstellen(data)" />
          <Button icon="pi pi-folder-open" severity="secondary" text rounded aria-label="Im Ordner anzeigen" v-tooltip.top="'Im Ordner anzeigen'" @click="store.anzeigen(data)" />
          <Button icon="pi pi-trash" severity="danger" text rounded aria-label="Löschen" v-tooltip.top="'Löschen …'" :disabled="beschaeftigt || laeuft" @click="fragen('Sicherung löschen', [data])" />
        </template>
      </Column>
    </DataTable>
  </section>

  <Dialog
    :visible="anfrage !== null"
    modal
    :header="anfrage?.titel"
    :style="{ width: '36rem' }"
    @update:visible="(v: boolean) => !v && (anfrage = null)"
  >
    <div v-if="anfrage" class="restore">
      <p>
        <strong>{{ anfrage.dateien.length }} {{ anfrage.dateien.length === 1 ? 'Sicherung' : 'Sicherungen' }}</strong>
        ({{ formatBytes(anfrageBytes) }}) werden samt Metadaten <strong>endgültig</strong> gelöscht.
      </p>
      <ul v-if="zusammenfassung.length > 1" class="verwaltung-liste">
        <li v-for="z in zusammenfassung" :key="z.schema">{{ z.schema }}: {{ z.anzahl }} ({{ formatBytes(z.bytes) }})</li>
      </ul>
      <p v-else-if="anfrage.dateien.length === 1" class="auswaehlbar mono">{{ anfrage.dateien[0].name }}</p>
      <Message v-if="anfrage.ohneRest.length > 0" severity="warn" :closable="false">
        Danach bleibt für {{ anfrage.ohneRest.join(', ') }} keine Sicherung mehr übrig.
      </Message>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" text @click="anfrage = null" />
      <Button label="Endgültig löschen" icon="pi pi-trash" severity="danger" @click="loeschen" />
    </template>
  </Dialog>
</template>
