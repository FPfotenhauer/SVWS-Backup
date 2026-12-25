<script setup lang="ts">
import { computed, watch } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import ProgressBar from 'primevue/progressbar';
import RadioButton from 'primevue/radiobutton';
import Select from 'primevue/select';
import { useMehrfachRestoreStore, type Ausgang, type Zeile } from '@/stores/mehrfachRestore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSitzungStore } from '@/stores/sitzung';
import { zeitpunktVon } from '@/stores/sicherungen';
import { formatDatumZeit, formatFormat, istSqliteFormat } from '@/utils/format';
import { phasenProzent, phasenText } from '@/utils/phasen';
import type { SicherungsDatei } from '@/types/bridge';

const mehrfach = useMehrfachRestoreStore();
const sicherung = useSicherungStore();
const sitzung = useSitzungStore();

const sichtbar = computed({
  get: () => mehrfach.offen,
  set: (wert: boolean) => {
    if (!wert) mehrfach.schliessen();
  },
});

const anzahl = computed(() => mehrfach.geplant.length);
const uebersprungen = computed(() => mehrfach.zeilen.length - anzahl.value);
const aktuelleDatei = computed(() => mehrfach.zeilen.find((z) => z.schema === mehrfach.aktuell)?.datei ?? null);
const phase = computed(() => phasenText(mehrfach.fortschritt, aktuelleDatei.value !== null && istSqliteFormat(aktuelleDatei.value.format)));
const prozent = computed(() => phasenProzent(mehrfach.fortschritt));
const hatSqliteAelter = computed(() => mehrfach.geplant.some((z) => istSqliteFormat(z.datei?.format ?? '') && z.revision !== null && z.serverRevision !== null && z.revision < z.serverRevision));

/** Stand geändert: Sicherungen neu wählen und prüfen. */
watch(
  () => [mehrfach.modus, mehrfach.zeitpunkt] as const,
  () => {
    if (mehrfach.offen && !mehrfach.laeuft && !mehrfach.fertig) void mehrfach.planen();
  },
);

/** Nach dem Lauf: Schemaliste aktualisieren. */
watch(
  () => mehrfach.fertig,
  (fertig) => {
    if (fertig) void sitzung.schemataLaden();
  },
);

const AUSGANG: Record<Ausgang, string> = { ok: 'wiederhergestellt', fehler: 'fehlgeschlagen', abgebrochen: 'abgebrochen', 'nicht-gestartet': 'nicht ausgeführt', uebersprungen: 'übersprungen' };

function optionText(d: SicherungsDatei): string {
  return `${formatDatumZeit(zeitpunktVon(d))} · ${formatFormat(d.format)}`;
}

function statusText(z: Zeile): string {
  if (z.ausgang) {
    const grund = z.meldung ?? (z.ausgang === 'uebersprungen' ? z.fehler : null);
    return grund ? `${AUSGANG[z.ausgang]}: ${grund}` : AUSGANG[z.ausgang];
  }
  if (z.status === 'pruefe' || z.status === 'offen') return 'wird geprüft …';
  if (z.status === 'ok') return 'bereit';
  return `wird übersprungen: ${z.fehler}`;
}

function statusKlasse(z: Zeile): string {
  if (z.ausgang) return z.ausgang === 'ok' ? 'erfolg' : z.ausgang === 'fehler' || z.ausgang === 'abgebrochen' ? 'fehlt' : 'gedaempft';
  return z.status === 'ok' || z.status === 'pruefe' || z.status === 'offen' ? 'gedaempft' : 'fehlt';
}
</script>

<template>
  <Dialog
    v-model:visible="sichtbar"
    modal
    :header="`${mehrfach.zeilen.length} Schemas wiederherstellen`"
    :closable="!mehrfach.laeuft"
    :close-on-escape="!mehrfach.laeuft"
    :style="{ width: '60rem' }"
    :breakpoints="{ '960px': '94vw' }"
  >
    <div class="restore">
      <section v-if="!mehrfach.laeuft && !mehrfach.fertig" class="restore-abschnitt">
        <h3>1. Stand wählen</h3>
        <p class="gedaempft">
          Jedes Schema wird aus seinem eigenen Ordner in
          <span class="auswaehlbar">{{ sicherung.zielordner ?? '(noch nicht gewählt – siehe Einstellungen)' }}</span>
          wiederhergestellt.
        </p>
        <div class="ziel">
          <div class="haken">
            <RadioButton v-model="mehrfach.modus" input-id="stand-neueste" name="stand" value="neueste" />
            <label for="stand-neueste"><strong>Jeweils die neueste Sicherung</strong></label>
          </div>
          <div class="haken">
            <RadioButton v-model="mehrfach.modus" input-id="stand-zeit" name="stand" value="zeitpunkt" />
            <label for="stand-zeit"><strong>Stand zu einem Zeitpunkt</strong>: die letzte Sicherung bis dahin</label>
          </div>
          <div v-if="mehrfach.modus === 'zeitpunkt'" class="ziel-details">
            <label for="stand-zeitpunkt">Datum und Uhrzeit</label>
            <InputText id="stand-zeitpunkt" v-model="mehrfach.zeitpunkt" type="datetime-local" :invalid="mehrfach.zeitpunktFehler !== null" />
            <small v-if="mehrfach.zeitpunktFehler" class="fehlt">{{ mehrfach.zeitpunktFehler }}</small>
          </div>
        </div>
      </section>

      <section class="restore-abschnitt">
        <h3>{{ mehrfach.laeuft || mehrfach.fertig ? 'Wiederherstellung' : '2. Sicherungen' }}</h3>
        <DataTable :value="mehrfach.zeilen" data-key="schema" size="small" scrollable scroll-height="18rem">
          <Column header="Schema" field="schema" />
          <Column header="Sicherung">
            <template #body="{ data }">
              <Select
                v-if="!mehrfach.laeuft && !mehrfach.fertig && mehrfach.angebote(data.schema).length > 0"
                :model-value="data.datei?.pfad ?? null"
                :options="mehrfach.angebote(data.schema)"
                option-value="pfad"
                :option-label="optionText"
                placeholder="Keine gewählt"
                size="small"
                fluid
                @update:model-value="(pfad: string) => mehrfach.waehle(data.schema, mehrfach.angebote(data.schema).find((d) => d.pfad === pfad)!)"
              />
              <span v-else-if="data.datei">{{ optionText(data.datei) }}</span>
              <span v-else class="gedaempft">–</span>
            </template>
          </Column>
          <Column header="Rev." body-class="zahl" header-class="zahl">
            <template #body="{ data }">{{ data.revision ?? '–' }}</template>
          </Column>
          <Column header="Status">
            <template #body="{ data }">
              <span :class="statusKlasse(data)">{{ statusText(data) }}</span>
            </template>
          </Column>
        </DataTable>
        <Message v-if="uebersprungen > 0 && !mehrfach.laeuft && !mehrfach.fertig" severity="warn" :closable="false">
          {{ uebersprungen }} von {{ mehrfach.zeilen.length }} Schemas werden übersprungen und bleiben unverändert.
        </Message>
        <Message v-if="hatSqliteAelter && !mehrfach.laeuft && !mehrfach.fertig" severity="info" :closable="false">
          SQLite-Sicherungen mit älterer Revision hebt der SVWS-Server beim Einspielen automatisch an. Bei SQL-Dumps bleibt die
          Revision erhalten; das Anheben bietet die Statusmeldung danach an.
        </Message>
        <Message v-if="mehrfach.voraussetzung && !mehrfach.laeuft && !mehrfach.fertig" severity="warn" :closable="false">{{ mehrfach.voraussetzung }}</Message>
      </section>

      <section v-if="mehrfach.laeuft" class="restore-abschnitt" role="status">
        <p>
          <strong>{{ mehrfach.aktuell }}</strong>: {{ phase }}
        </p>
        <ProgressBar v-if="prozent !== null" :value="prozent" />
        <ProgressBar v-else mode="indeterminate" style="height: 0.6rem" />
        <p class="gedaempft">Die Schemas werden nacheinander eingespielt. Beim Abbrechen bleibt das aktuelle Schema unvollständig, die übrigen bleiben unverändert.</p>
      </section>

      <section v-else-if="!mehrfach.fertig" class="restore-abschnitt">
        <h3>3. Bestätigen</h3>
        <Message severity="warn" :closable="false">
          {{ anzahl }} vorhandene {{ anzahl === 1 ? 'Schema wird' : 'Schemas werden' }} ersetzt. Alle Daten darin werden gelöscht und
          durch die Sicherung ersetzt. Der SVWS-Server sollte diese Schemas dabei nicht verwenden.
        </Message>
        <div class="haken">
          <Checkbox v-model="mehrfach.sicherheitssicherung" input-id="mehrfach-vorsicherung" binary />
          <label for="mehrfach-vorsicherung">Vorher je Schema eine Sicherheitssicherung des aktuellen Stands anlegen (empfohlen)</label>
        </div>
        <div class="ziel-details" style="margin-left: 0">
          <label for="mehrfach-bestaetigung">Zur Bestätigung die Anzahl der Schemas eingeben: <strong>{{ anzahl }}</strong></label>
          <InputText
            id="mehrfach-bestaetigung"
            v-model="mehrfach.bestaetigung"
            inputmode="numeric"
            autocomplete="off"
            :invalid="mehrfach.bestaetigung !== '' && !mehrfach.bestaetigungOk"
            :disabled="anzahl === 0"
          />
        </div>
      </section>
    </div>

    <template #footer>
      <template v-if="mehrfach.laeuft">
        <Button label="Abbrechen" icon="pi pi-times" severity="danger" outlined @click="mehrfach.abbrechen()" />
      </template>
      <template v-else>
        <Button :label="mehrfach.fertig ? 'Schließen' : 'Abbrechen'" severity="secondary" text @click="mehrfach.schliessen()" />
        <Button
          v-if="!mehrfach.fertig"
          :label="anzahl === 1 ? '1 Schema ersetzen' : `${anzahl} Schemas ersetzen`"
          icon="pi pi-exclamation-triangle"
          severity="danger"
          :disabled="!mehrfach.startbar"
          @click="mehrfach.starten()"
        />
      </template>
    </template>
  </Dialog>
</template>
