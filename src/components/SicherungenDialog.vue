<script setup lang="ts">
import { computed, ref } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSicherungenStore, zeitpunktVon } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { formatBytes, formatDatumZeit, formatFormat } from '@/utils/format';
import type { SicherungsDatei } from '@/types/bridge';

const store = useSicherungenStore();
const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sitzung = useSitzungStore();

const sichtbar = computed({
  get: () => store.offen,
  set: (wert: boolean) => {
    if (!wert) store.schliessen();
  },
});
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);
const filterOptionen = computed(() => [{ label: 'Alle Schemas', wert: null }, ...store.schemas.map((s) => ({ label: s, wert: s }))]);

/** Sicherung, deren Löschen gerade bestätigt werden soll. */
const zuLoeschen = ref<SicherungsDatei | null>(null);
const loeschFehler = ref<string | null>(null);

async function loeschenBestaetigt(): Promise<void> {
  if (zuLoeschen.value === null) return;
  loeschFehler.value = await store.loeschen(zuLoeschen.value);
  if (loeschFehler.value === null) zuLoeschen.value = null;
}

function wiederherstellen(datei: SicherungsDatei): void {
  store.schliessen();
  void restore.oeffnenMit(
    sitzung.schemata.map((s) => s.name),
    datei,
  );
}
</script>

<template>
  <Dialog v-model:visible="sichtbar" modal header="Sicherungen" :style="{ width: '64rem' }" :breakpoints="{ '1100px': '96vw' }">
    <div class="restore">
      <p class="gedaempft">
        Ordner: <span class="auswaehlbar">{{ sicherung.zielordner ?? '(noch nicht gewählt – siehe Einstellungen)' }}</span>
        · je Schema ein Unterordner, daneben die Metadaten (<code>.meta.json</code>).
      </p>
      <div class="zeile">
        <Select
          v-model="store.filterSchema"
          :options="filterOptionen"
          option-label="label"
          option-value="wert"
          input-id="sicherungen-filter"
          aria-label="Schema filtern"
          style="min-width: 16rem"
        />
        <span class="gedaempft">{{ store.gefiltert.length }} Sicherungen · {{ formatBytes(store.gesamtBytes) }}</span>
      </div>
      <Message v-if="store.fehler" severity="error" :closable="false" role="alert">{{ store.fehler }}</Message>

      <DataTable :value="store.gefiltert" data-key="pfad" size="small" scrollable scroll-height="26rem" :loading="store.laedt">
        <template #empty>Keine Sicherungen gefunden.</template>
        <Column header="Zeitpunkt">
          <template #body="{ data }">
            {{ formatDatumZeit(zeitpunktVon(data)) }}
            <Tag v-if="data.meta?.art === 'sicherheitssicherung'" value="vor Ersetzen" severity="secondary" />
          </template>
        </Column>
        <Column header="Schema">
          <template #body="{ data }">{{ data.schema ?? data.name }}</template>
        </Column>
        <Column header="Revision" body-class="zahl" header-class="zahl">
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
        <Column header="" body-style="text-align: right; white-space: nowrap">
          <template #body="{ data }">
            <Button
              icon="pi pi-upload"
              severity="secondary"
              text
              rounded
              aria-label="Wiederherstellen"
              v-tooltip.top="'Wiederherstellen …'"
              :disabled="beschaeftigt"
              @click="wiederherstellen(data)"
            />
            <Button
              icon="pi pi-folder-open"
              severity="secondary"
              text
              rounded
              aria-label="Im Ordner anzeigen"
              v-tooltip.top="'Im Ordner anzeigen'"
              @click="store.anzeigen(data)"
            />
            <Button
              icon="pi pi-trash"
              severity="danger"
              text
              rounded
              aria-label="Löschen"
              v-tooltip.top="'Löschen …'"
              :disabled="beschaeftigt"
              @click="(loeschFehler = null), (zuLoeschen = data)"
            />
          </template>
        </Column>
      </DataTable>
    </div>

    <template #footer>
      <Button label="Aktualisieren" icon="pi pi-refresh" severity="secondary" text :disabled="store.laedt" @click="store.laden()" />
      <Button label="Schließen" icon="pi pi-check" @click="store.schliessen()" />
    </template>
  </Dialog>

  <Dialog
    :visible="zuLoeschen !== null"
    modal
    header="Sicherung löschen?"
    :style="{ width: '34rem' }"
    @update:visible="(v: boolean) => !v && (zuLoeschen = null)"
  >
    <div v-if="zuLoeschen" class="restore">
      <p>
        Die Sicherung <strong class="auswaehlbar">{{ zuLoeschen.name }}</strong> ({{ formatBytes(zuLoeschen.bytes) }}) wird
        samt Metadaten endgültig gelöscht.
      </p>
      <Message v-if="loeschFehler" severity="error" :closable="false" role="alert">{{ loeschFehler }}</Message>
    </div>
    <template #footer>
      <Button label="Abbrechen" severity="secondary" text @click="zuLoeschen = null" />
      <Button label="Löschen" icon="pi pi-trash" severity="danger" @click="loeschenBestaetigt" />
    </template>
  </Dialog>
</template>
