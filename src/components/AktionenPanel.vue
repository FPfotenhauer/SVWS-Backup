<script setup lang="ts">
import { computed, onMounted } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import ProgressBar from 'primevue/progressbar';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { useUmgebungStore } from '@/stores/umgebung';
import { formatBytes } from '@/utils/format';

/** Namen der links ausgewählten Schemas. */
const props = defineProps<{ auswahl: string[] }>();

const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sicherungen = useSicherungenStore();
const sitzung = useSitzungStore();
const umgebung = useUmgebungStore();
onMounted(() => void sicherung.laden());

const anzahl = computed(() => props.auswahl.length);
const sekunden = computed(() => ((sicherung.fortschritt?.dauerMs ?? 0) / 1000).toFixed(0));
const sichernText = computed(() => (anzahl.value > 1 ? `${anzahl.value} Schemas sichern` : 'Schema sichern'));
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);
const sichernGesperrt = computed(
  () => anzahl.value === 0 || beschaeftigt.value || !umgebung.dumpVerfuegbar || sicherung.zielordner === null,
);
const wiederherstellenGesperrt = computed(() => beschaeftigt.value);
const wiederherstellenHinweis = computed(() => '');

function wiederherstellen(): void {
  void restore.oeffnen(
    sitzung.schemata.map((s) => s.name),
    props.auswahl,
  );
}
const sqliteGesperrt = computed(
  () => anzahl.value === 0 || beschaeftigt.value || sicherung.zielordner === null || !sicherung.serverUrl,
);
const sqliteHinweis = computed(() => {
  if (!sicherung.serverUrl) return 'Bitte zuerst in den Einstellungen die Adresse des SVWS-Servers eintragen.';
  if (sicherung.zielordner === null) return 'Bitte zuerst in den Einstellungen einen Sicherungsordner wählen.';
  if (anzahl.value === 0) return 'Bitte links mindestens ein Schema auswählen.';
  return '';
});
const sqliteText = computed(() => (anzahl.value > 1 ? `${anzahl.value} Schemas als SQLite sichern` : 'Als SQLite sichern'));
const sichernHinweis = computed(() => {
  if (!umgebung.dumpVerfuegbar) return 'mariadb-dump wurde nicht gefunden.';
  if (sicherung.zielordner === null) return 'Bitte zuerst in den Einstellungen einen Sicherungsordner wählen.';
  if (anzahl.value === 0) return 'Bitte links mindestens ein Schema auswählen.';
  return '';
});
const gelungen = computed(() => sicherung.ergebnisse.filter((e) => e.ok).length);
</script>

<template>
  <aside class="karte aktionen-panel" aria-label="Aktionen">
    <header>
      <h2>Aktionen</h2>
      <p class="gedaempft">
        <template v-if="anzahl === 0">Wählen Sie links ein oder mehrere Schemas aus.</template>
        <template v-else>{{ anzahl }} {{ anzahl === 1 ? 'Schema' : 'Schemas' }} ausgewählt</template>
      </p>
    </header>

    <section class="aktion">
      <h3>SQL-Dump (MariaDB)</h3>
      <p class="gedaempft">Vollständige Sicherung als SQL-Datei, einzeln je Schema (benötigt <code>mariadb-dump</code>).</p>

      <div class="zeile">
        <span class="ordner auswaehlbar" :title="sicherung.zielordner ?? ''">
          <i class="pi pi-folder" aria-hidden="true" />
          {{ sicherung.zielordner ?? 'Kein Sicherungsordner gewählt' }}
        </span>
        <Button
          label="Einstellungen"
          icon="pi pi-cog"
          severity="secondary"
          text
          size="small"
          :disabled="beschaeftigt"
          @click="umgebung.einstellungenOffen = true"
        />
      </div>

      <div class="haken">
        <Checkbox v-model="sicherung.komprimieren" input-id="gzip" binary :disabled="beschaeftigt" />
        <label for="gzip">Komprimieren (gzip)</label>
      </div>

      <Button
        :label="sichernText"
        class="aktion-knopf"
        icon="pi pi-download"
        :disabled="sichernGesperrt"
        v-tooltip.left="sichernHinweis"
        @click="sicherung.sichern(auswahl)"
      />
    </section>

    <section class="aktion">
      <h3>SQLite-Backup (SVWS-Server)</h3>
      <p class="gedaempft">
        Sicherung über die API des SVWS-Servers, einzeln je Schema. Das Format lässt sich später mit dem SVWS-Server
        wieder einspielen.
      </p>
      <div class="zeile">
        <span class="ordner auswaehlbar" :title="sicherung.serverUrl ?? ''">
          <i class="pi pi-server" aria-hidden="true" />
          {{ sicherung.serverUrl ?? 'Keine Serveradresse eingetragen' }}
        </span>
        <Button
          label="Einstellungen"
          icon="pi pi-cog"
          severity="secondary"
          text
          size="small"
          :disabled="beschaeftigt"
          @click="umgebung.einstellungenOffen = true"
        />
      </div>
      <div class="haken">
        <Checkbox v-model="sicherung.zipArchiv" input-id="zip" binary :disabled="beschaeftigt" />
        <label for="zip">Als ZIP-Archiv speichern</label>
      </div>
      <Button
        :label="sqliteText"
        class="aktion-knopf"
        icon="pi pi-database"
        :disabled="sqliteGesperrt"
        v-tooltip.left="sqliteHinweis"
        @click="sicherung.sichern(auswahl, 'SQLite')"
      />
    </section>

    <section class="aktion">
      <h3>Wiederherstellen</h3>
      <p class="gedaempft">Eine SQL- oder SQLite-Sicherung in ein neues oder ein vorhandenes Schema einspielen.</p>
      <Button
        label="Wiederherstellen …"
        class="aktion-knopf"
        icon="pi pi-upload"
        severity="secondary"
        outlined
        :disabled="wiederherstellenGesperrt"
        v-tooltip.left="wiederherstellenHinweis"
        @click="wiederherstellen"
      />
    </section>

    <section class="aktion">
      <h3>Sicherungen</h3>
      <p class="gedaempft">Vorhandene Sicherungen ansehen (Zeitpunkt, Revision, Benutzer), wiederherstellen oder löschen.</p>
      <Button
        label="Sicherungen verwalten …"
        icon="pi pi-folder-open"
        severity="secondary"
        outlined
        class="aktion-knopf"
        :disabled="sicherung.zielordner === null"
        v-tooltip.left="sicherung.zielordner === null ? 'Bitte zuerst in den Einstellungen einen Sicherungsordner wählen.' : ''"
        @click="sicherungen.oeffnen(auswahl.length === 1 ? auswahl[0] : null)"
      />
    </section>

    <section v-if="sicherung.laufend" class="aktion laeuft" role="status">
      <div class="zeile">
        <span>
          {{ sicherung.format }} {{ sicherung.position }} von {{ sicherung.gesamt }}: „{{ sicherung.schema }}“ ·
          {{ formatBytes(sicherung.fortschritt?.bytesGelesen ?? 0) }}
          <template v-if="sicherung.fortschritt?.bytesGesamt">von {{ formatBytes(sicherung.fortschritt.bytesGesamt) }}</template>
          {{ sicherung.format === 'SQLite' ? 'geladen' : 'gelesen' }} · {{ sekunden }} s
        </span>
        <Button label="Abbrechen" icon="pi pi-times" severity="danger" outlined size="small" @click="sicherung.abbrechen()" />
      </div>
      <ProgressBar
        v-if="sicherung.fortschritt?.bytesGesamt"
        :value="Math.min(100, Math.round((sicherung.fortschritt.bytesGelesen / sicherung.fortschritt.bytesGesamt) * 100))"
        :show-value="false"
        style="height: 0.4rem"
      />
      <ProgressBar v-else mode="indeterminate" style="height: 0.4rem" />
    </section>

    <section v-if="sicherung.ergebnisse.length > 0 && !sicherung.laufend" class="aktion">
      <h3>Ergebnis ({{ sicherung.format }})</h3>
      <p class="gedaempft">{{ gelungen }} von {{ sicherung.ergebnisse.length }} erfolgreich</p>
      <Message
        v-for="e in sicherung.ergebnisse"
        :key="e.schema"
        :severity="e.ok ? 'success' : e.abgebrochen ? 'warn' : 'error'"
        :closable="false"
      >
        <div class="ergebnis">
          <strong>{{ e.schema }}</strong>
          <template v-if="e.ok && e.daten">
            <dl>
              <dt>Datei</dt>
              <dd class="auswaehlbar">{{ e.daten.datei }}</dd>
              <dt>Größe</dt>
              <dd>
                {{ formatBytes(e.daten.bytes) }}
                <template v-if="'komprimiert' in e.daten && e.daten.komprimiert">(unkomprimiert {{ formatBytes(e.daten.bytesUnkomprimiert) }})</template>
              </dd>
              <dt>SHA-256</dt>
              <dd class="mono auswaehlbar">{{ e.daten.sha256 }}</dd>
            </dl>
            <p v-if="e.daten.warnung" class="fehlt">{{ e.daten.warnung }}</p>
          </template>
          <span v-else>{{ e.fehler }}</span>
        </div>
      </Message>
    </section>

    <details v-if="sicherung.verlauf.length > 0" class="verlauf">
      <summary>Verlauf ({{ sicherung.verlauf.length }})</summary>
      <DataTable :value="sicherung.verlauf" size="small">
        <Column header="Zeit">
          <template #body="{ data }">{{ data.zeit.toLocaleTimeString('de-DE') }}</template>
        </Column>
        <Column field="schema" header="Schema" />
        <Column header="Ergebnis">
          <template #body="{ data }">
            <span :class="data.ok ? 'ok' : 'fehlt'">{{ data.ergebnis }}</span>
          </template>
        </Column>
      </DataTable>
    </details>
  </aside>
</template>
