<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Message from 'primevue/message';
import { useSitzungStore } from '@/stores/sitzung';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import AktionenPanel from '@/components/AktionenPanel.vue';
import { formatBytes } from '@/utils/format';
import type { SchemaEintrag } from '@/types/bridge';

const sitzung = useSitzungStore();
const sicherung = useSicherungStore();
const restore = useRestoreStore();
const beschaeftigt = computed(() => sicherung.laufend || restore.laeuft);
const info = computed(() => sitzung.verbindung);

/** Ausgewählte Zeilen; die Aktionen rechts beziehen sich auf sie. */
const auswahl = ref<SchemaEintrag[]>([]);

// Nach dem Aktualisieren der Liste nur Schemas behalten, die es noch gibt.
watch(
  () => sitzung.schemata,
  (liste) => {
    const namen = new Set(liste.map((s) => s.name));
    auswahl.value = auswahl.value.filter((s) => namen.has(s.name));
  },
);

const ausgewaehlteNamen = computed(() => auswahl.value.map((s) => s.name));

async function abmelden(): Promise<void> {
  sicherung.zuruecksetzen();
  restore.schliessen();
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

      <DataTable
        v-model:selection="auswahl"
        :value="sitzung.schemata"
        data-key="name"
        size="small"
        striped-rows
        scrollable
        scroll-height="calc(100vh - 13rem)"
      >
        <template #empty>Für diesen Benutzer sind keine Schemas sichtbar.</template>
        <Column selection-mode="multiple" header-style="width: 3rem" />
        <Column field="name" header="Schema" />
        <Column field="tabellen" header="Tabellen" body-class="zahl" header-class="zahl" />
        <Column header="Größe" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ formatBytes(data.bytes) }}</template>
        </Column>
      </DataTable>
    </section>

    <AktionenPanel :auswahl="ausgewaehlteNamen" />
  </div>
</template>
