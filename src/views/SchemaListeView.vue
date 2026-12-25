<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import Tag from 'primevue/tag';
import ToggleSwitch from 'primevue/toggleswitch';
import { useSitzungStore } from '@/stores/sitzung';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import AktionenPanel from '@/components/AktionenPanel.vue';
import SchemaKarte from '@/components/SchemaKarte.vue';
import SicherungenVerwaltung from '@/components/SicherungenVerwaltung.vue';
import StatusKarte from '@/components/StatusKarte.vue';
import { useSicherungenStore } from '@/stores/sicherungen';
import { formatBytes } from '@/utils/format';
import type { SchemaEintrag } from '@/types/bridge';

const sitzung = useSitzungStore();
const sicherung = useSicherungStore();
const restore = useRestoreStore();
const sicherungen = useSicherungenStore();
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);
const info = computed(() => sitzung.verbindung);

/** Ausgewählte Zeilen; die Aktionen rechts beziehen sich auf sie. */
const auswahl = ref<SchemaEintrag[]>([]);

// Nach dem Aktualisieren der Liste nur Schemas behalten, die es noch gibt.
watch(
  () => sitzung.sichtbareSchemata,
  (liste) => {
    const namen = new Set(liste.map((s) => s.name));
    auswahl.value = auswahl.value.filter((s) => namen.has(s.name));
  },
);

const hinweisOhneSvws = computed(() => {
  if (sitzung.svwsStatus === 'ohneAdresse') {
    return 'Welche Schemas SVWS-Schemas sind, ermittelt der SVWS-Server. Dafür die Serveradresse in den Einstellungen eintragen.';
  }
  if (sitzung.svwsStatus === 'fehler') return `Die SVWS-Schemas konnten nicht ermittelt werden: ${(sitzung.svwsFehler ?? '').replace(/\.$/, '')}.`;
  return null;
});
const zaehler = computed(() => `${sitzung.sichtbareSchemata.length} von ${sitzung.schemata.length}`);

const ausgewaehlteNamen = computed(() => auswahl.value.map((s) => s.name));

async function abmelden(): Promise<void> {
  sicherung.zuruecksetzen();
  restore.schliessen();
  restore.rueckfragenVerwerfen();
  sicherungen.schliessen();
  await sitzung.abmelden();
}
</script>

<template>
  <div class="arbeitsbereich">
    <section class="karte">
      <header class="kartenkopf">
        <div>
          <h2>Schemas</h2>
          <p v-if="info" class="gedaempft">
            {{ info.benutzer }}@{{ info.host }}:{{ info.port }} · MariaDB {{ info.serverVersion }}
          </p>
        </div>
        <div class="aktionen">
          <Button
            label="Aktualisieren"
            icon="pi pi-refresh"
            severity="secondary"
            outlined
            :disabled="beschaeftigt"
            @click="sitzung.schemataLaden()"
          />
          <Button
            label="Abmelden"
            icon="pi pi-sign-out"
            severity="secondary"
            outlined
            :disabled="beschaeftigt"
            @click="abmelden"
          />
        </div>
      </header>

      <Message v-if="info?.unverschluesselt" severity="warn" :closable="false">
        Diese Verbindung ist nicht verschlüsselt.
      </Message>
      <Message v-if="sitzung.fehler" severity="error" :closable="false" role="alert">{{ sitzung.fehler }}</Message>

      <div class="schema-filter">
        <label class="haken" for="nur-svws">
          <ToggleSwitch v-model="sitzung.nurSvws" input-id="nur-svws" :disabled="sitzung.svwsStatus !== 'ok'" />
          Nur SVWS-Schemas
        </label>
        <span class="gedaempft">{{ zaehler }} Schemas</span>
      </div>
      <Message v-if="hinweisOhneSvws" severity="warn" :closable="false">
        {{ hinweisOhneSvws }} Es werden alle Schemas angezeigt.
      </Message>

      <DataTable
        v-model:selection="auswahl"
        :value="sitzung.sichtbareSchemata"
        data-key="name"
        size="small"
        striped-rows
        scrollable
        scroll-height="calc(100vh - 17rem)"
      >
        <template #empty>
          <template v-if="sitzung.filterAktiv && sitzung.schemata.length > 0">
            Keine SVWS-Schemas gefunden. Mit „Nur SVWS-Schemas“ lassen sich alle Schemas anzeigen.
          </template>
          <template v-else>Für diesen Benutzer sind keine Schemas sichtbar.</template>
        </template>
        <Column selection-mode="multiple" header-style="width: 3rem" />
        <Column field="name" header="Schema">
          <template #body="{ data }">
            {{ data.name }}
            <Tag v-if="sitzung.svwsInfo(data.name)?.verdorben" value="verdorben" severity="danger" />
            <Tag v-if="sitzung.svwsInfo(data.name)?.deaktiviert" value="deaktiviert" severity="warn" />
          </template>
        </Column>
        <Column v-if="sitzung.svwsStatus === 'ok'" header="Revision" body-class="zahl" header-class="zahl">
          <template #body="{ data }">
            <template v-if="sitzung.svwsInfo(data.name)">{{ sitzung.svwsInfo(data.name)?.revision ?? '?' }}</template>
            <span v-else class="gedaempft" title="Kein SVWS-Schema">–</span>
          </template>
        </Column>
        <Column field="tabellen" header="Tabellen" body-class="zahl" header-class="zahl" />
        <Column header="Größe" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ formatBytes(data.bytes) }}</template>
        </Column>
      </DataTable>
    </section>

    <aside class="seitenspalte">
      <SicherungenVerwaltung v-if="sicherungen.offen" :auswahl="ausgewaehlteNamen" />
      <template v-else>
        <SchemaKarte :auswahl="ausgewaehlteNamen" />
        <AktionenPanel :auswahl="ausgewaehlteNamen" />
      </template>
      <StatusKarte />
    </aside>
  </div>
</template>
