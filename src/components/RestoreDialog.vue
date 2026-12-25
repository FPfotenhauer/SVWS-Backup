<script setup lang="ts">
import { computed, watch } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import ProgressBar from 'primevue/progressbar';
import RadioButton from 'primevue/radiobutton';
import Select from 'primevue/select';
import { phasenProzent, phasenText } from '@/utils/phasen';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSitzungStore } from '@/stores/sitzung';
import { formatBytes, formatDatumZeit, formatFormat } from '@/utils/format';
import { zeitpunktVon } from '@/stores/sicherungen';

const restore = useRestoreStore();
const sicherung = useSicherungStore();
const sitzung = useSitzungStore();

const sichtbar = computed({
  get: () => restore.offen,
  set: (wert: boolean) => {
    if (!wert) restore.schliessen();
  },
});

const phase = computed(() => phasenText(restore.fortschritt, restore.istSqlite));
const prozent = computed(() => phasenProzent(restore.fortschritt));

/** Was mit der Revision geschieht. Bei SQLite hebt der SVWS-Server beim Import immer selbst an (ADR 0008). */
const revisionsText = computed(() => {
  const { quellRevision: quelle, serverRevision: server, istSqlite } = restore;
  const teile = [`Revision der Sicherung: ${quelle ?? 'nicht bekannt'}`, `SVWS-Server: ${server ?? 'nicht bekannt'}.`].join(', ');
  if (quelle !== null && quelle === server) return `${teile} Das Schema ist damit aktuell.`;
  if (istSqlite) return `${teile} Der SVWS-Server hebt SQLite-Sicherungen beim Einspielen automatisch auf seine Revision an. Soll die alte Revision erhalten bleiben, bitte einen SQL-Dump verwenden.`;
  if (server === null) return `${teile} Ob das Schema angehoben werden muss, lässt sich ohne SVWS-Server nicht feststellen.`;
  return `${teile} Das Schema wird in seiner Revision eingespielt. Ist sie älter als die des Servers, werden Sie danach gefragt, ob es angehoben werden soll.`;
});

/** Vorhandenes Schema ersetzen: Zielinformationen für die Bestätigung nachladen. */
watch(
  () => [restore.art, restore.ersetzenSchema] as const,
  ([art, schema]) => {
    if (art === 'ersetzen' && schema !== null) void restore.zielInfoLaden();
  },
);

/** Nach Erfolg oder einem Fehler, der das Zielschema verändert hat, die Schemaliste aktualisieren. */
watch(
  () => [restore.ergebnis, restore.fehler?.schemaUnvollstaendig] as const,
  ([ergebnis, unvollstaendig]) => {
    if (ergebnis || unvollstaendig) void sitzung.schemataLaden();
  },
);

const auswahlDatei = computed({
  get: () => restore.angeboteneDateien.find((d) => d.pfad === restore.quelle?.pfad) ?? null,
  set: () => undefined,
});
const quelleAusserhalb = computed(() => restore.quelle !== null && !restore.angeboteneDateien.some((d) => d.pfad === restore.quelle?.pfad));
const ersetzen = computed(() => restore.art === 'ersetzen');
const startText = computed(() => (ersetzen.value ? 'Schema ersetzen' : 'Wiederherstellen'));

async function neuesSchemaLoeschen(): Promise<void> {
  if (await restore.neuesSchemaLoeschen()) await sitzung.schemataLaden();
}
</script>

<template>
  <Dialog
    v-model:visible="sichtbar"
    modal
    :header="restore.geloeschtes ? `Gelöschtes Schema „${restore.geloeschtes}“ wiederherstellen` : 'Wiederherstellen'"
    :closable="!restore.laeuft"
    :close-on-escape="!restore.laeuft"
    :style="{ width: '50rem' }"
    :breakpoints="{ '960px': '94vw' }"
  >
    <!-- Läuft -->
    <div v-if="restore.laeuft" class="restore" role="status">
      <p>{{ phase }}</p>
      <ProgressBar v-if="prozent !== null" :value="prozent" />
      <ProgressBar v-else mode="indeterminate" style="height: 0.6rem" />
      <p class="gedaempft">
        Der Vorgang kann einige Minuten dauern. Beim Abbrechen bleibt das Zielschema unvollständig.
      </p>
    </div>

    <!-- Eingabe -->
    <div v-else class="restore">
      <Message v-if="restore.fehler" severity="error" :closable="false" role="alert">
        <div class="ergebnis">
          <strong>{{ restore.fehler.abgebrochen ? 'Abgebrochen' : 'Wiederherstellung fehlgeschlagen' }}</strong>
          <p>{{ restore.fehler.fehler }}</p>
          <p v-if="restore.fehler.schemaUnvollstaendig">
            Das Zielschema „{{ restore.fehler.schema }}“ ist unvollständig und sollte nicht verwendet werden.
          </p>
          <p v-if="restore.fehler.sicherung">
            Der vorherige Stand liegt als Sicherung unter: <span class="auswaehlbar">{{ restore.fehler.sicherung }}</span>
          </p>
          <div v-if="restore.fehler.schemaUnvollstaendig && restore.fehler.neuAngelegt">
            <Button
              label="Neu angelegtes Schema löschen"
              icon="pi pi-trash"
              severity="danger"
              outlined
              size="small"
              @click="neuesSchemaLoeschen"
            />
            <p v-if="restore.loescheFehler" class="fehlt">{{ restore.loescheFehler }}</p>
          </div>
        </div>
      </Message>

      <section class="restore-abschnitt">
        <h3>1. Sicherung auswählen</h3>
        <p class="gedaempft">
          <template v-if="restore.geloeschtes ?? restore.filterSchema">
            Sicherungen von „{{ restore.geloeschtes ?? restore.filterSchema }}“ im Ordner
          </template>
          <template v-else>Sicherungen im Ordner</template>
          <span class="auswaehlbar">{{ sicherung.zielordner ?? '(noch nicht gewählt – siehe Einstellungen)' }}</span>
          <template v-if="restore.geloeschtes ?? restore.filterSchema">. Andere Sicherungen über „Andere Datei …“.</template>
        </p>
        <DataTable
          :value="restore.angeboteneDateien"
          :selection="auswahlDatei"
          selection-mode="single"
          :meta-key-selection="false"
          data-key="pfad"
          size="small"
          scrollable
          scroll-height="11rem"
          @row-select="(e) => restore.quelleWaehlen(e.data)"
        >
          <template #empty>
            {{ restore.geloeschtes ?? restore.filterSchema ? 'Für dieses Schema liegen keine Sicherungen vor. Über „Andere Datei …“ lässt sich eine andere wählen.' : 'Im Sicherungsordner liegen keine Sicherungen (.sql, .sql.gz, .sqlite, .zip).' }}
          </template>
          <Column header="Schema">
            <template #body="{ data }">
              <span :title="data.name">{{ data.schema ?? data.name }}</span>
            </template>
          </Column>
          <Column header="Zeitpunkt">
            <template #body="{ data }">{{ formatDatumZeit(zeitpunktVon(data)) }}</template>
          </Column>
          <Column header="Rev." body-class="zahl" header-class="zahl">
            <template #body="{ data }">{{ data.meta?.revision ?? '–' }}</template>
          </Column>
          <Column header="Benutzer">
            <template #body="{ data }">{{ data.meta?.benutzer ?? '–' }}</template>
          </Column>
          <Column header="Format">
            <template #body="{ data }">{{ formatFormat(data.format) }}</template>
          </Column>
          <Column header="Größe" body-class="zahl" header-class="zahl">
            <template #body="{ data }">{{ formatBytes(data.bytes) }}</template>
          </Column>
        </DataTable>
        <div class="zeile">
          <span v-if="quelleAusserhalb" class="ordner auswaehlbar" :title="restore.quelle?.pfad">
            <i class="pi pi-file" aria-hidden="true" /> {{ restore.quelle?.pfad }}
          </span>
          <span v-else />
          <Button label="Andere Datei …" icon="pi pi-folder-open" severity="secondary" outlined size="small" @click="restore.dateiDialog()" />
        </div>
        <Message v-if="restore.pruefStatus === 'laeuft'" severity="info" :closable="false">Sicherung wird geprüft …</Message>
        <Message v-else-if="restore.pruefStatus === 'ok'" severity="success" :closable="false">
          Die Sicherung ist vollständig und kann eingespielt werden.
        </Message>
        <Message v-else-if="restore.pruefStatus === 'fehler'" severity="error" :closable="false">{{ restore.pruefFehler }}</Message>
        <template v-if="restore.pruefStatus === 'ok'">
          <Message v-if="restore.zuNeu && !restore.istSqlite" severity="warn" :closable="false">
            Die Sicherung hat Revision {{ restore.quellRevision }}, der SVWS-Server kennt nur Revision
            {{ restore.serverRevision }}. Einspielen ist möglich, der Server kann das Schema aber erst nach einem Update nutzen.
          </Message>
          <Message v-else-if="!restore.zuNeu" severity="info" :closable="false">{{ revisionsText }}</Message>
        </template>
        <Message v-if="restore.voraussetzung" severity="warn" :closable="false">{{ restore.voraussetzung }}</Message>
        <Message v-else-if="restore.istSqlite && restore.pruefStatus === 'ok'" severity="info" :closable="false">
          Diese SQLite-Sicherung wird über die API des SVWS-Servers eingespielt ({{ sicherung.serverUrl }}). Der Server legt das
          Schema und seinen Administrator-Benutzer neu an. Dafür sind MariaDB-Administratorrechte nötig (root).
        </Message>
      </section>

      <section class="restore-abschnitt">
        <h3>2. Ziel</h3>
        <div class="ziel">
          <div class="haken">
            <RadioButton v-model="restore.art" input-id="art-neu" name="art" value="neu" />
            <label for="art-neu"><strong>Neues Schema anlegen</strong> (empfohlen)</label>
          </div>
          <div v-if="restore.art === 'neu'" class="ziel-details">
            <label for="neuer-name">Name des neuen Schemas</label>
            <InputText id="neuer-name" v-model="restore.neuerName" spellcheck="false" :invalid="restore.neuerNameFehler !== null" fluid />
            <small v-if="restore.neuerNameFehler" class="fehlt">{{ restore.neuerNameFehler }}</small>
            <small v-else class="gedaempft">Die vorhandenen Schemas bleiben unverändert.</small>
          </div>

          <div class="haken">
            <RadioButton v-model="restore.art" input-id="art-ersetzen" name="art" value="ersetzen" />
            <label for="art-ersetzen"><strong>Vorhandenes Schema ersetzen</strong></label>
          </div>
          <div v-if="restore.art === 'ersetzen'" class="ziel-details">
            <label for="ersetzen-schema">Zu ersetzendes Schema</label>
            <Select
              v-model="restore.ersetzenSchema"
              input-id="ersetzen-schema"
              :options="restore.vorhandeneSchemas"
              placeholder="Schema wählen"
              fluid
            />
            <template v-if="restore.ersetzenSchema">
              <Message severity="warn" :closable="false">
                Alle Daten in „{{ restore.ersetzenSchema }}“ werden gelöscht und durch die Sicherung ersetzt.
                <template v-if="restore.zielInfo">
                  Aktuell: {{ restore.zielInfo.tabellen }} Tabellen, {{ formatBytes(restore.zielInfo.bytes) }}, zuletzt
                  geändert {{ formatDatumZeit(restore.zielInfo.geaendert) }}.
                </template>
                Der SVWS-Server sollte das Schema dabei nicht verwenden.
              </Message>
              <div class="haken">
                <Checkbox v-model="restore.sicherheitssicherung" input-id="vorsicherung" binary />
                <label for="vorsicherung">Vorher eine Sicherheitssicherung des aktuellen Stands anlegen (empfohlen)</label>
              </div>
              <label for="bestaetigung">Zur Bestätigung den Namen des Schemas eingeben: <strong>{{ restore.ersetzenSchema }}</strong></label>
              <InputText
                id="bestaetigung"
                v-model="restore.bestaetigung"
                spellcheck="false"
                autocomplete="off"
                :invalid="restore.bestaetigung !== '' && !restore.bestaetigungOk"
                fluid
              />
            </template>
          </div>
        </div>
      </section>

      <section v-if="restore.istSqlite" class="restore-abschnitt">
        <h3>3. Administrator des Schemas</h3>
        <p class="gedaempft">
          Diesen Datenbankbenutzer legt der SVWS-Server für das Schema an (Administrator des Schemas, nicht „root“). Das
          Kennwort wird nur an den Server gesendet und nicht gespeichert. Beim Ersetzen ist das üblicherweise der bisherige
          Administrator des Schemas.
        </p>
        <div class="ziel-details" style="margin-left: 0">
          <label for="schema-benutzer">Benutzername</label>
          <InputText id="schema-benutzer" v-model="restore.schemaBenutzer" spellcheck="false" autocomplete="off" placeholder="z. B. SVWSAdmin" fluid />
          <label for="schema-kennwort">Kennwort</label>
          <Password
            v-model="restore.schemaKennwort"
            input-id="schema-kennwort"
            :feedback="false"
            toggle-mask
            autocomplete="new-password"
            fluid
          />
        </div>
      </section>
    </div>

    <template #footer>
      <template v-if="restore.laeuft">
        <Button label="Abbrechen" icon="pi pi-times" severity="danger" outlined @click="restore.abbrechen()" />
      </template>
      <template v-else>
        <Button label="Schließen" severity="secondary" text @click="restore.schliessen()" />
        <Button
          :label="startText"
          :icon="ersetzen ? 'pi pi-exclamation-triangle' : 'pi pi-upload'"
          :severity="ersetzen ? 'danger' : undefined"
          :disabled="!restore.startbar"
          @click="restore.starten()"
        />
      </template>
    </template>
  </Dialog>
</template>
